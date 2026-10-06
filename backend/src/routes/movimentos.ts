import { Response, Router } from 'express';
import pool from '../config/dataconnection';
import { authenticate, authorize, AuthRequest } from '../middleware/auth';
import { filtroLoja, BloquearSemLoja } from '../middleware/tentant';

const router = Router();

router.use(authenticate);

//=====================
// GET /api/v1/movimentacoes
// Lista movimentações (com filtros opcionais)
//=====================

router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
    const { produto_id, tipo, data } = req.query;
    const filtro = filtroLoja(req);
    if (BloquearSemLoja(filtro, res)) return;

    try {
        let query = `
            SELECT m.id, m.tipo, m.quantidade_movimentada,
                   m.custo_unitario, m.data, m.data_validade, m.observacao,
                   p.nome AS produto_nome, p.ume,
                   u.nome AS usuario_nome
            FROM movimentacoes m
            JOIN produtos p ON p.id = m.produto_id
            JOIN usuarios u ON u.id = m.usuario_id
            WHERE 1=1
        `;
        const params: unknown[] = [];
        let i = 1;

        if (filtro.tipo === 'loja') {
            query += ` AND p.armazem_id = $${i++}`;
            params.push(filtro.armazem_id);
        }
        if (produto_id) {
            query += ` AND m.produto_id = $${i++}`;
            params.push(produto_id);
        }
        if (tipo) {
            query += ` AND m.tipo = $${i++}`;
            params.push(tipo);
        }
        if (data) {
            query += ` AND m.data::date = $${i++}::date`;
            params.push(data);
        }

        query += ' ORDER BY m.data DESC LIMIT 500';

        const resultado = await pool.query(query, params);
        res.json(resultado.rows);

    } catch (error) {
        console.error('Erro ao listar movimentações:', error);
        res.status(500).json({ error: 'Error' });
    }
});

//=====================
// GET /api/v1/movimentacoes/produto/:id
// Histórico completo de um produto específico
//=====================

router.get('/produto/:id', async (req: AuthRequest, res: Response): Promise<void> => {
    const { id } = req.params;
    const filtro = filtroLoja(req);
    if (BloquearSemLoja(filtro, res)) return;

    try {
        if (filtro.tipo === 'loja') {
            const produto = await pool.query('SELECT armazem_id FROM produtos WHERE id = $1', [id]);
            if (produto.rows.length === 0 || produto.rows[0].armazem_id !== filtro.armazem_id) {
                res.status(404).json({ error: 'Produto não encontrado' });
                return;
            }
        }

        const resultado = await pool.query(`
            SELECT m.id, m.tipo, m.quantidade_movimentada,
                   m.custo_unitario, m.data, m.observacao,
                   u.nome AS usuario_nome
            FROM movimentacoes m
            JOIN usuarios u ON u.id = m.usuario_id
            WHERE m.produto_id = $1
            ORDER BY m.data DESC
        `, [id]);

        res.json(resultado.rows);

    } catch (error) {
        console.error('Erro ao buscar histórico do produto:', error);
        res.status(500).json({ error: 'Error' });
    }
});

//=====================
// POST /api/v1/movimentacoes
// Regista entrada, saída ou ajuste (admin, gestor, operador)
//=====================

router.post('/', authorize('admin', 'gestor', 'operador'), async (req: AuthRequest, res: Response): Promise<void> => {
    const { produto_id, tipo, quantidade_movimentada, custo_unitario, data_validade, observacao } = req.body;

    if (!produto_id || !tipo || !quantidade_movimentada) {
        res.status(400).json({ error: 'produto do id, tipo e quantidade movimentada são obrigatórios' });
        return;
    }

    const tiposValidos = ['entrada', 'saida', 'ajuste'];
    if (!tiposValidos.includes(tipo)) {
        res.status(400).json({ error: 'Tipo inválido. Use: entrada, saida ou ajuste' });
        return;
    }

    if (quantidade_movimentada <= 0) {
        res.status(400).json({ error: 'Quantidade deve ser maior que zero' });
        return;
    }

    const filtro = filtroLoja(req);
    if (BloquearSemLoja(filtro, res)) return;

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Busca stock actual com lock para evitar race conditions
        const produtoRes = await client.query(
            'SELECT id, nome, quantidade_atual, ativo, armazem_id FROM produtos WHERE id = $1 FOR UPDATE',
            [produto_id]
        );

        if (produtoRes.rows.length === 0) {
            await client.query('ROLLBACK');
            res.status(404).json({ error: 'Produto não encontrado' });
            return;
        }

        const produto = produtoRes.rows[0];

        // Um gestor/operador não pode mexer no stock de um produto de
        // outra loja — 404, não 403, para não confirmar que o id existe.
        if (filtro.tipo === 'loja' && produto.armazem_id !== filtro.armazem_id) {
            await client.query('ROLLBACK');
            res.status(404).json({ error: 'Produto não encontrado' });
            return;
        }

        if (!produto.ativo) {
            await client.query('ROLLBACK');
            res.status(400).json({ error: 'Produto inactivo' });
            return;
        }

        // Calcula nova quantidade
        let novaQuantidade: number = produto.quantidade_atual;

        if (tipo === 'entrada') {
            novaQuantidade += quantidade_movimentada;
        } else if (tipo === 'saida') {
            if (produto.quantidade_atual < quantidade_movimentada) {
                await client.query('ROLLBACK');
                res.status(400).json({
                    error: 'Stock insuficiente',
                    disponivel: produto.quantidade_atual
                });
                return;
            }
            novaQuantidade -= quantidade_movimentada;
        } else {
            // ajuste — define directamente o valor absoluto
            novaQuantidade = quantidade_movimentada;
        }

        // Regista a movimentação
        const movRes = await client.query(`
            INSERT INTO movimentacoes (produto_id, tipo, quantidade_movimentada, custo_unitario, data_validade, usuario_id, observacao)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING *`,
            [produto_id, tipo, quantidade_movimentada, custo_unitario ?? null, data_validade ?? null, req.user!.id, observacao ?? null]
        );

        // Actualiza stock do produto
        await client.query(
            'UPDATE produtos SET quantidade_atual = $1 WHERE id = $2',
            [novaQuantidade, produto_id]
        );

        await client.query('COMMIT');

        res.status(201).json({
            movimentacao: movRes.rows[0],
            stock_anterior: produto.quantidade_atual,
            stock_actual: novaQuantidade
        });

    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Erro ao registar movimentação:', error);
        res.status(500).json({ error: 'Error' });
    } finally {
        client.release();
    }
});

//=====================
// GET /api/v1/movimentacoes/resumo
// Totais de entradas e saídas por período
//=====================

router.get('/resumo', authorize('admin', 'gestor'), async (req: AuthRequest, res: Response): Promise<void> => {
    const { data_inicio, data_fim } = req.query;
    const filtro = filtroLoja(req);
    if (BloquearSemLoja(filtro, res)) return;

    try {
        const params: unknown[] = [data_inicio ?? null, data_fim ?? null];
        let query = `
            SELECT
                m.tipo,
                COUNT(*)                        AS total_movimentacoes,
                SUM(m.quantidade_movimentada)     AS total_quantidade,
                SUM(m.quantidade_movimentada * COALESCE(m.custo_unitario, 0)) AS valor_total
            FROM movimentacoes m
        `;
        if (filtro.tipo === 'loja') {
            query += ' JOIN produtos p ON p.id = m.produto_id AND p.armazem_id = $3';
            params.push(filtro.armazem_id);
        }
        query += `
            WHERE ($1::timestamp IS NULL OR m.data >= $1)
              AND ($2::timestamp IS NULL OR m.data <= $2)
            GROUP BY m.tipo
        `;

        const resultado = await pool.query(query, params);
        res.json(resultado.rows);

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Erro' });
    }
});

//=====================
// GET /api/v1/movimentacoes/alertas/validade
// Produtos com validade a expirar nos próximos 60 dias
//=====================

router.get('/alertas/validade', async (req: AuthRequest, res: Response): Promise<void> => {
    const filtro = filtroLoja(req);
    if (BloquearSemLoja(filtro, res)) return;

    try {
        const params: unknown[] = [];
        let query = `
            SELECT DISTINCT ON (m.produto_id)
                p.id, p.nome, p.ume, p.quantidade_atual,
                m.data_validade,
                m.data AS data_entrada,
                (m.data_validade - CURRENT_DATE) AS dias_restantes,
                CASE
                    WHEN m.data_validade < CURRENT_DATE              THEN 'vencido'
                    WHEN m.data_validade <= CURRENT_DATE + INTERVAL '60 days' THEN 'a_vencer'
                END AS status_validade
            FROM movimentacoes m
            JOIN produtos p ON p.id = m.produto_id
            WHERE m.tipo = 'entrada'
              AND m.data_validade IS NOT NULL
              AND m.data_validade <= CURRENT_DATE + INTERVAL '60 days'
              AND p.ativo = true
              AND p.quantidade_atual > 0
        `;
        if (filtro.tipo === 'loja') {
            query += ` AND p.armazem_id = $1`;
            params.push(filtro.armazem_id);
        }
        query += ' ORDER BY m.produto_id, m.data_validade ASC';

        const resultado = await pool.query(query, params);
        res.json(resultado.rows);

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Erro' });
    }
});

//=====================
// GET /api/v1/movimentacoes/alertas/sem-movimentacao
// Produtos sem movimentação há mais de 90 dias
//=====================

router.get('/alertas/sem-movimentacao', async (req: AuthRequest, res: Response): Promise<void> => {
    const filtro = filtroLoja(req);
    if (BloquearSemLoja(filtro, res)) return;

    try {
        const params: unknown[] = [];
        let query = `
            SELECT
                p.id, p.nome, p.ume, p.quantidade_atual,
                p.preco_venda,
                MAX(m.data) AS ultima_movimentacao,
                (CURRENT_DATE - MAX(m.data)::date) AS dias_parado
            FROM produtos p
            LEFT JOIN movimentacoes m ON m.produto_id = p.id
            WHERE p.ativo = true
              AND p.quantidade_atual > 0
        `;
        if (filtro.tipo === 'loja') {
            query += ` AND p.armazem_id = $1`;
            params.push(filtro.armazem_id);
        }
        query += `
            GROUP BY p.id, p.nome, p.ume, p.quantidade_atual, p.preco_venda
            HAVING MAX(m.data) < NOW() - INTERVAL '90 days'
                OR MAX(m.data) IS NULL
            ORDER BY dias_parado DESC NULLS FIRST
        `;

        const resultado = await pool.query(query, params);
        res.json(resultado.rows);

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Erro' });
    }
});


//=====================
// DELETE /api/v1/movimentacoes/todas
// Apaga TODO o histórico de movimentações (irreversível). Apenas admin.
//=====================

router.delete('/todas', authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const resultado = await pool.query('DELETE FROM movimentacoes');
        res.json({
            mensagem: 'Histórico de movimentações apagado.',
            total_apagado: resultado.rowCount
        });
    } catch (error) {
        console.error('Erro ao apagar movimentações:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

export default router;
