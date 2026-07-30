import { Response, Router } from 'express';
import pool from '../config/dataconnection';
import { authenticate, authorize, AuthRequest } from '../middleware/auth';

const router = Router();

router.use(authenticate);

//=====================
// GET /api/v1/produtos
//=====================

router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
    const { categoria_id, fornecedor, ativo, search } = req.query;

    try {
        let query = `
            SELECT p.id, p.ume, p.nome, p.categoria_id, p.armazem_id,
                   c.nome AS categoria_nome,
                   p.fornecedor, p.preco_compra, p.preco_venda,
                   p.estoque_minimo, p.estoque_maximo, p.lead_time_dias,
                   p.quantidade_atual, p.possui_validade, p.dias_validade, p.ativo
            FROM produtos p
            LEFT JOIN categorias c ON c.id = p.categoria_id
            WHERE 1=1
        `;
        const params: unknown[] = [];
        let i = 1;

        if (categoria_id) {
            query += ` AND p.categoria_id = $${i++}`;
            params.push(categoria_id);
        }
        if (fornecedor) {
            query += ` AND p.fornecedor = $${i++}`;
            params.push(fornecedor);
        }
        if (ativo !== undefined) {
            query += ` AND p.ativo = $${i++}`;
            params.push(ativo === 'true');
        }
        if (search) {
            query += ` AND (p.nome ILIKE $${i} OR p.ume ILIKE $${i++})`;
            params.push(`%${search}%`);
        }

        query += ' ORDER BY p.nome ASC';

        const resultado = await pool.query(query, params);
        res.json(resultado.rows);

    } catch (error) {
        console.error('Erro ao listar produtos:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

//=====================
// GET /api/v1/produtos/alertas
//=====================

router.get('/alertas', async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const resultado = await pool.query(`
            SELECT id, ume, nome, quantidade_atual,
                   estoque_minimo, estoque_maximo,
                   CASE
                       WHEN quantidade_atual = 0              THEN 'ruptura'
                       WHEN quantidade_atual < estoque_minimo THEN 'estoque_baixo'
                       WHEN quantidade_atual > estoque_maximo THEN 'excesso'
                   END AS tipo_alerta
            FROM produtos
            WHERE ativo = true
              AND (
                  quantidade_atual < estoque_minimo OR
                  quantidade_atual > estoque_maximo
              )
            ORDER BY quantidade_atual ASC
        `);

        res.json(resultado.rows);

    } catch (error) {
        console.error('Erro ao buscar alertas:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

//=====================
// GET /api/v1/produtos/:id
//=====================

router.get('/:id', async (req: AuthRequest, res: Response): Promise<void> => {
    const { id } = req.params;

    try {
        const resultado = await pool.query(
            `SELECT p.*, c.nome AS categoria_nome
             FROM produtos p
             LEFT JOIN categorias c ON c.id = p.categoria_id
             WHERE p.id = $1`,
            [id]
        );

        if (resultado.rows.length === 0) {
            res.status(404).json({ error: 'Produto não encontrado' });
            return;
        }

        res.json(resultado.rows[0]);

    } catch (error) {
        console.error('Erro ao buscar produto:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

//=====================
// POST /api/v1/produtos
//=====================

router.post('/', authorize('admin', 'gestor'), async (req: AuthRequest, res: Response): Promise<void> => {
    const {
        ume, nome, categoria_id, fornecedor,
        preco_compra, preco_venda,
        estoque_minimo, estoque_maximo,
        lead_time_dias, possui_validade, dias_validade
    } = req.body;

    if (!ume || !nome) {
        res.status(400).json({ error: 'UME e nome são obrigatórios' });
        return;
    }

    try {
        const existente = await pool.query(
            'SELECT id FROM produtos WHERE ume = $1',
            [ume]
        );

        if (existente.rows.length > 0) {
            res.status(409).json({ error: 'UME já existe' });
            return;
        }

        const resultado = await pool.query(`
            INSERT INTO produtos (
                ume, nome, categoria_id, fornecedor,
                preco_compra, preco_venda,
                estoque_minimo, estoque_maximo,
                lead_time_dias, possui_validade, dias_validade
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
            RETURNING *`,
            [
                ume, nome, categoria_id ?? null, fornecedor,
                preco_compra, preco_venda,
                estoque_minimo ?? 0, estoque_maximo ?? 0,
                lead_time_dias ?? 0, possui_validade ?? false,
                possui_validade ? dias_validade : null
            ]
        );

        res.status(201).json(resultado.rows[0]);

    } catch (error) {
        console.error('Erro ao criar produto:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

//=====================
// PUT /api/v1/produtos/:id
//=====================

router.put('/:id', authorize('admin', 'gestor'), async (req: AuthRequest, res: Response): Promise<void> => {
    const { id } = req.params;
    const {
        nome, categoria_id, fornecedor,
        preco_compra, preco_venda,
        estoque_minimo, estoque_maximo,
        lead_time_dias, possui_validade, dias_validade, ativo
    } = req.body;

    try {
        const resultado = await pool.query(`
            UPDATE produtos SET
                nome            = COALESCE($1, nome),
                categoria_id    = COALESCE($2, categoria_id),
                fornecedor      = COALESCE($3, fornecedor),
                preco_compra    = COALESCE($4, preco_compra),
                preco_venda     = COALESCE($5, preco_venda),
                estoque_minimo  = COALESCE($6, estoque_minimo),
                estoque_maximo  = COALESCE($7, estoque_maximo),
                lead_time_dias  = COALESCE($8, lead_time_dias),
                possui_validade = COALESCE($9, possui_validade),
                dias_validade   = COALESCE($10, dias_validade),
                ativo           = COALESCE($11, ativo)
            WHERE id = $12
            RETURNING *`,
            [
                nome, categoria_id ?? null, fornecedor,
                preco_compra, preco_venda,
                estoque_minimo, estoque_maximo,
                lead_time_dias, possui_validade, dias_validade,
                ativo, id
            ]
        );

        if (resultado.rows.length === 0) {
            res.status(404).json({ error: 'Produto não encontrado' });
            return;
        }

        res.json(resultado.rows[0]);

    } catch (error) {
        console.error('Erro ao actualizar produto:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

//=====================
// DELETE /api/v1/produtos/:id
//=====================

router.delete('/:id', authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
    const { id } = req.params;

    try {
        const produto = await pool.query('SELECT id, nome, ativo FROM produtos WHERE id = $1', [id]);

        if (produto.rows.length === 0) {
            res.status(404).json({ error: 'Produto não encontrado' });
            return;
        }

        // Produto ainda activo -> soft-delete (só desactiva, preserva tudo)
        if (produto.rows[0].ativo) {
            const resultado = await pool.query(
                'UPDATE produtos SET ativo = false WHERE id = $1 RETURNING id, nome',
                [id]
            );
            res.json({ message: 'Produto desactivado', produto: resultado.rows[0] });
            return;
        }

        // Produto já inactivo -> só apaga de vez se não tiver nenhum histórico associado
        const [movs, itensInv] = await Promise.all([
            pool.query('SELECT 1 FROM movimentacoes WHERE produto_id = $1 LIMIT 1', [id]),
            pool.query('SELECT 1 FROM itens_inventario WHERE produto_id = $1 LIMIT 1', [id])
        ]);

        if (movs.rows.length > 0 || itensInv.rows.length > 0) {
            res.status(409).json({
                error: 'Este produto tem histórico de movimentações ou inventário associado e não pode ser apagado em definitivo — permanece inactivo.'
            });
            return;
        }

        await pool.query('DELETE FROM produtos WHERE id = $1', [id]);
        res.json({ message: 'Produto apagado em definitivo', produto: produto.rows[0] });

    } catch (error) {
        console.error('Erro ao apagar/desactivar produto:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

export default router;
