import { Request, Response, Router } from 'express';
import pool from '../config/dataconnection';
import { authenticate, authorize, AuthRequest } from '../middleware/auth';

const router = Router();

router.use(authenticate);

//=====================
// GET /api/v1/armazens
// Admin-only — é a listagem de TODAS as lojas (nome, gestor, produtos de
// cada uma). Um gestor não tem "Lojas" no menu e não deve conseguir obter
// isto directamente da API.
//=====================

router.get('/', authorize('admin'), async (_req: Request, res: Response): Promise<void> => {
    try {
        const resultado = await pool.query(`
            SELECT a.*, COUNT(p.id) AS total_produtos,
                   g.id AS gestor_id, g.nome AS gestor_nome, g.email AS gestor_email
            FROM armazens a
            LEFT JOIN produtos p ON p.armazem_id = a.id AND p.ativo = true
            LEFT JOIN usuarios g ON g.armazem_id = a.id AND g.perfil = 'gestor'
            WHERE a.ativo = true
            GROUP BY a.id, g.id, g.nome, g.email
            ORDER BY a.nome ASC
        `);
        res.json(resultado.rows);
    } catch (error) {
        console.error('Erro ao listar armazéns:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

//=====================
// GET /api/v1/armazens/:id
// Admin-only, pelo mesmo motivo do GET /.
//=====================

router.get('/:id', authorize('admin'), async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    try {
        const armazem = await pool.query(
            'SELECT * FROM armazens WHERE id = $1',
            [id]
        );

        if (armazem.rows.length === 0) {
            res.status(404).json({ error: 'Armazém não encontrado' });
            return;
        }

        const produtos = await pool.query(`
            SELECT p.id, p.ume, p.nome, p.quantidade_atual,
                   p.estoque_minimo, p.preco_venda, p.ativo,
                   c.nome AS categoria_nome,
                   CASE
                       WHEN p.quantidade_atual = 0              THEN 'ruptura'
                       WHEN p.quantidade_atual < p.estoque_minimo THEN 'estoque_baixo'
                       ELSE 'ok'
                   END AS status_stock
            FROM produtos p
            LEFT JOIN categorias c ON c.id = p.categoria_id
            WHERE p.armazem_id = $1 AND p.ativo = true
            ORDER BY p.nome ASC
        `, [id]);

        res.json({
            armazem: armazem.rows[0],
            produtos: produtos.rows,
            total_produtos: produtos.rows.length,
            rupturas: produtos.rows.filter(p => p.status_stock === 'ruptura').length,
            estoque_baixo: produtos.rows.filter(p => p.status_stock === 'estoque_baixo').length,
            valor_total: produtos.rows.reduce((acc, p) => {
                return acc + (Number(p.preco_venda) * p.quantidade_atual);
            }, 0)
        });

    } catch (error) {
        console.error('Erro ao buscar armazém:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

//=====================
// POST /api/v1/armazens
// Só o admin cria lojas. Pode vir acompanhado de gestor_id (id de um
// utilizador 'pendente') para já atribuir o gestor na criação.
//=====================

router.post('/', authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
    const { nome, localizacao, endereco, tipo_loja, nif, nome_dono, gestor_id } = req.body;

    if (!nome) {
        res.status(400).json({ error: 'Nome é obrigatório' });
        return;
    }

    const cliente = await pool.connect();

    try {
        const existente = await cliente.query(
            'SELECT id FROM armazens WHERE nome ILIKE $1',
            [nome]
        );

        if (existente.rows.length > 0) {
            res.status(409).json({ error: 'Armazém já existe' });
            return;
        }

        let gestorId: number | null = null;
        if (gestor_id) {
            const resultadoGestor = await cliente.query(
                `SELECT id FROM usuarios WHERE id = $1 AND perfil = 'pendente'`,
                [gestor_id]
            );
            if (resultadoGestor.rows.length === 0) {
                res.status(400).json({ error: 'Utilizador escolhido não está pendente ou não existe' });
                return;
            }
            gestorId = resultadoGestor.rows[0].id;
        }

        await cliente.query('BEGIN');

        const resultado = await cliente.query(
            `INSERT INTO armazens (nome, localizacao, endereco, tipo_loja, nif, nome_dono)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
            [nome, localizacao ?? null, endereco ?? null, tipo_loja ?? null, nif ?? null, nome_dono ?? null]
        );
        const loja = resultado.rows[0];

        if (gestorId) {
            await cliente.query(
                `UPDATE usuarios SET perfil = 'gestor', armazem_id = $1 WHERE id = $2`,
                [loja.id, gestorId]
            );
        }

        await cliente.query('COMMIT');
        res.status(201).json(loja);
    } catch (error) {
        await cliente.query('ROLLBACK');
        console.error('Erro ao criar armazém:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    } finally {
        cliente.release();
    }
});

//=====================
// PUT /api/v1/armazens/:id
// Só o admin edita lojas. gestor_id (opcional):
//   - omitido  → não mexe no gestor actual
//   - null     → desassocia o gestor actual (volta a 'pendente')
//   - id válido → troca o gestor (o anterior volta a 'pendente')
//=====================

router.put('/:id', authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
    const { id } = req.params;
    const { nome, localizacao, endereco, tipo_loja, nif, nome_dono } = req.body;
    const gestorIdFornecido = Object.prototype.hasOwnProperty.call(req.body, 'gestor_id');
    const gestorIdBody = req.body.gestor_id;

    const cliente = await pool.connect();

    try {
        let novoGestorId: number | null = null;
        if (gestorIdFornecido && gestorIdBody !== null) {
            const resultadoGestor = await cliente.query(
                `SELECT id FROM usuarios WHERE id = $1 AND perfil = 'pendente'`,
                [gestorIdBody]
            );
            if (resultadoGestor.rows.length === 0) {
                res.status(400).json({ error: 'Utilizador escolhido não está pendente ou não existe' });
                return;
            }
            novoGestorId = resultadoGestor.rows[0].id;
        }

        await cliente.query('BEGIN');

        const resultado = await cliente.query(`
            UPDATE armazens SET
                nome        = COALESCE($1, nome),
                localizacao = COALESCE($2, localizacao),
                endereco    = COALESCE($3, endereco),
                tipo_loja   = COALESCE($4, tipo_loja),
                nif         = COALESCE($5, nif),
                nome_dono   = COALESCE($6, nome_dono)
            WHERE id = $7
            RETURNING *`,
            [nome, localizacao, endereco, tipo_loja, nif, nome_dono, id]
        );

        if (resultado.rows.length === 0) {
            await cliente.query('ROLLBACK');
            res.status(404).json({ error: 'Armazém não encontrado' });
            return;
        }

        if (gestorIdFornecido) {
            // Liberta o gestor actual desta loja (se houver) — volta a 'pendente'
            await cliente.query(
                `UPDATE usuarios SET perfil = 'pendente', armazem_id = NULL
                 WHERE armazem_id = $1 AND perfil = 'gestor'`,
                [id]
            );

            if (novoGestorId) {
                await cliente.query(
                    `UPDATE usuarios SET perfil = 'gestor', armazem_id = $1 WHERE id = $2`,
                    [id, novoGestorId]
                );
            }
        }

        await cliente.query('COMMIT');
        res.json(resultado.rows[0]);
    } catch (error) {
        await cliente.query('ROLLBACK');
        console.error('Erro ao actualizar armazém:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    } finally {
        cliente.release();
    }
});

//=====================
// DELETE /api/v1/armazens/:id
//=====================

router.delete('/:id', authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
    const { id } = req.params;

    try {
        await pool.query(
            'UPDATE armazens SET ativo = false WHERE id = $1',
            [id]
        );
        res.json({ message: 'Armazém desactivado' });
    } catch (error) {
        console.error('Erro ao desactivar armazém:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

export default router;
