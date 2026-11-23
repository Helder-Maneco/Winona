import { Response, Router } from 'express';
import pool from '../config/dataconnection';
import { authenticate, authorize, AuthRequest } from '../middleware/auth';
import { filtroLoja, BloquearSemLoja } from '../middleware/tentant';

const router = Router();

router.use(authenticate);

//=====================
// GET /api/v1/produtos
//=====================

router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
    const { categoria_id, fornecedor, ativo, search } = req.query;
    const filtro = filtroLoja(req);
    if (BloquearSemLoja(filtro, res)) return;

    try {
        let query = `
            SELECT p.id, p.ume, p.nome, p.categoria_id, p.armazem_id,
                   c.nome AS categoria_nome,
                   p.fornecedor, p.preco_compra, p.preco_venda,
                   p.estoque_minimo, p.estoque_maximo, p.estoque_seguranca, p.estoque_ciclico, p.lead_time_dias,
                   p.quantidade_atual, p.possui_validade, p.dias_validade, p.ativo
            FROM produtos p
            LEFT JOIN categorias c ON c.id = p.categoria_id
            WHERE 1=1
        `;
        const params: unknown[] = [];
        let i = 1;

        if (filtro.tipo === 'loja') {
            query += ` AND p.armazem_id = $${i++}`;
            params.push(filtro.armazem_id);
        }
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

router.get('/alertas', async (req: AuthRequest, res: Response): Promise<void> => {
    const filtro = filtroLoja(req);
    if (BloquearSemLoja(filtro, res)) return;

    try {
        const paramsProdutos: unknown[] = [];
        let queryProdutos = `
            SELECT id, ume, nome, quantidade_atual,
                   estoque_minimo, estoque_maximo, estoque_seguranca, lead_time_dias
            FROM produtos
            WHERE ativo = true
        `;
        if (filtro.tipo === 'loja') {
            queryProdutos += ' AND armazem_id = $1';
            paramsProdutos.push(filtro.armazem_id);
        }

        let queryVendas = `
            SELECT m.produto_id, SUM(m.quantidade_movimentada) AS total_saida_90d
            FROM movimentacoes m
        `;
        const paramsVendas: unknown[] = [];
        if (filtro.tipo === 'loja') {
            queryVendas += ' JOIN produtos p ON p.id = m.produto_id AND p.armazem_id = $1';
            paramsVendas.push(filtro.armazem_id);
        }
        queryVendas += ` WHERE m.tipo = 'saida' AND m.data >= NOW() - INTERVAL '90 days' GROUP BY m.produto_id`;

        const [produtosRes, vendasRes] = await Promise.all([
            pool.query(queryProdutos, paramsProdutos),
            pool.query(queryVendas, paramsVendas)
        ]);

        const vendasPorProduto: Record<number, number> = {};
        vendasRes.rows.forEach(v => {
            vendasPorProduto[v.produto_id] = Number(v.total_saida_90d);
        });

        // Mesma fórmula usada em /api/v1/inteligencia/resumo (agora com campo dedicado):
        // Capital Imobilizado: Cobertura > 2,5 × (Lead Time + Estoque de Segurança)
        // Excesso Crítico:     Cobertura > 4   × (Lead Time + Estoque de Segurança)
        const alertas = produtosRes.rows
            .map(p => {
                const demandaDiaria = (vendasPorProduto[p.id] || 0) / 90;
                const coberturaDias = demandaDiaria > 0
                    ? Math.floor(p.quantidade_atual / demandaDiaria)
                    : (p.quantidade_atual > 0 ? 999 : 0);

                const leadTime = Number(p.lead_time_dias) || 0;
                const estoqueSeguranca = Number(p.estoque_seguranca) || 0;
                const base = leadTime + estoqueSeguranca;

                let tipo_alerta: string | null = null;

                if (p.quantidade_atual === 0) {
                    tipo_alerta = 'ruptura';
                } else if (p.quantidade_atual < p.estoque_minimo) {
                    tipo_alerta = 'estoque_baixo';
                } else if (base > 0 && coberturaDias !== 999) {
                    if (coberturaDias > 4 * base) tipo_alerta = 'excesso_critico';
                    else if (coberturaDias > 2.5 * base) tipo_alerta = 'capital_imobilizado';
                }

                return { ...p, cobertura_dias: coberturaDias, tipo_alerta };
            })
            .filter(p => p.tipo_alerta !== null)
            .sort((a, b) => a.quantidade_atual - b.quantidade_atual);

        res.json(alertas);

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
    const filtro = filtroLoja(req);
    if (BloquearSemLoja(filtro, res)) return;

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

        const produto = resultado.rows[0];

        // 404 em vez de 403 para não confirmar a um utilizador de fora que
        // o id existe noutra loja (evita enumeração).
        if (filtro.tipo === 'loja' && produto.armazem_id !== filtro.armazem_id) {
            res.status(404).json({ error: 'Produto não encontrado' });
            return;
        }

        res.json(produto);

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
        estoque_seguranca, estoque_ciclico,
        lead_time_dias, possui_validade, dias_validade
    } = req.body;

    if (!ume || !nome) {
        res.status(400).json({ error: 'UME e nome são obrigatórios' });
        return;
    }

    const filtro = filtroLoja(req);
    if (BloquearSemLoja(filtro, res)) return;

    // Gestor/operador: o produto fica sempre na sua própria loja, ignora
    // qualquer armazem_id que venha no corpo (não dá para "criar para
    // outra loja"). Admin tem de escolher explicitamente a loja.
    let armazemId: number;
    if (filtro.tipo === 'loja') {
        armazemId = filtro.armazem_id;
    } else {
        if (!req.body.armazem_id) {
            res.status(400).json({ error: 'Escolhe primeiro uma loja no menu lateral para criar produtos nela' });
            return;
        }
        armazemId = req.body.armazem_id;
    }

    try {
        // O admin pode apontar para qualquer id (header ou corpo) — confirma
        // que a loja existe, senão o INSERT rebentava com erro 500 de FK.
        const loja = await pool.query('SELECT id FROM armazens WHERE id = $1 AND ativo = true', [armazemId]);
        if (loja.rows.length === 0) {
            res.status(400).json({ error: 'Loja não encontrada' });
            return;
        }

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
                ume, nome, categoria_id, armazem_id, fornecedor,
                preco_compra, preco_venda,
                estoque_minimo, estoque_maximo,
                estoque_seguranca, estoque_ciclico,
                lead_time_dias, possui_validade, dias_validade
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
            RETURNING *`,
            [
                ume, nome, categoria_id ?? null, armazemId, fornecedor,
                preco_compra, preco_venda,
                estoque_minimo ?? 0, estoque_maximo ?? 0,
                estoque_seguranca ?? 0, estoque_ciclico ?? 0,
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
        estoque_seguranca, estoque_ciclico,
        lead_time_dias, possui_validade, dias_validade, ativo
    } = req.body;

    const filtro = filtroLoja(req);
    if (BloquearSemLoja(filtro, res)) return;

    try {
        if (filtro.tipo === 'loja') {
            const actual = await pool.query('SELECT armazem_id FROM produtos WHERE id = $1', [id]);
            if (actual.rows.length === 0) {
                res.status(404).json({ error: 'Produto não encontrado' });
                return;
            }
            if (actual.rows[0].armazem_id !== filtro.armazem_id) {
                res.status(404).json({ error: 'Produto não encontrado' });
                return;
            }
        }

        const resultado = await pool.query(`
            UPDATE produtos SET
                nome              = COALESCE($1, nome),
                categoria_id      = COALESCE($2, categoria_id),
                fornecedor        = COALESCE($3, fornecedor),
                preco_compra      = COALESCE($4, preco_compra),
                preco_venda       = COALESCE($5, preco_venda),
                estoque_minimo    = COALESCE($6, estoque_minimo),
                estoque_maximo    = COALESCE($7, estoque_maximo),
                estoque_seguranca = COALESCE($8, estoque_seguranca),
                estoque_ciclico   = COALESCE($9, estoque_ciclico),
                lead_time_dias    = COALESCE($10, lead_time_dias),
                possui_validade   = COALESCE($11, possui_validade),
                dias_validade     = COALESCE($12, dias_validade),
                ativo             = COALESCE($13, ativo)
            WHERE id = $14
            RETURNING *`,
            [
                nome, categoria_id ?? null, fornecedor,
                preco_compra, preco_venda,
                estoque_minimo, estoque_maximo,
                estoque_seguranca, estoque_ciclico,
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
// Admin-only — vê e gere todas as lojas, não precisa de filtro.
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
