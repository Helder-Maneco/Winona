import { Router, Response } from 'express';
import pool from '../config/dataconnection';
import { authenticate, AuthRequest } from '../middleware/auth';
import { filtroLoja, BloquearSemLoja } from '../middleware/tentant';

const router = Router();
router.use(authenticate);

/**
 * @route GET /api/alertas
 * @desc Retorna todos os alertas do estoque:
 *       1. Produtos a vencer nos próximos 60 dias
 *       2. Produtos já vencidos
 *       3. Produtos sem movimentação há mais de 90 dias
 */
router.get('/', async (req: AuthRequest, res: Response) => {
  const filtro = filtroLoja(req);
  if (BloquearSemLoja(filtro, res)) return;

  try {
    // 1 e 2. Validade — a data de validade é por LOTE (movimentacoes.data_validade,
    // preenchida nas entradas), não existe coluna de validade na tabela produtos.
    const paramsValidade: unknown[] = [];
    let queryValidade = `
      SELECT DISTINCT ON (m.produto_id)
        p.id,
        p.nome,
        p.quantidade_atual,
        p.preco_venda,
        m.data_validade,
        (m.data_validade - CURRENT_DATE) AS dias_para_vencer
      FROM movimentacoes m
      JOIN produtos p ON p.id = m.produto_id
      WHERE m.tipo = 'entrada'
        AND m.data_validade IS NOT NULL
        AND m.data_validade <= CURRENT_DATE + INTERVAL '60 days'
        AND p.ativo = true
        AND p.quantidade_atual > 0
    `;
    if (filtro.tipo === 'loja') {
      queryValidade += ` AND p.armazem_id = $1`;
      paramsValidade.push(filtro.armazem_id);
    }
    queryValidade += ' ORDER BY m.produto_id, m.data_validade ASC';

    // 3. Produtos sem movimentação nos últimos 90 dias
    const paramsParados: unknown[] = [];
    let queryParados90Dias = `
      SELECT
        p.id,
        p.nome,
        p.quantidade_atual,
        p.preco_venda,
        MAX(m.data) AS ultima_movimentacao,
        (CURRENT_DATE - MAX(m.data)::date) AS dias_sem_movimento
      FROM produtos p
      LEFT JOIN movimentacoes m ON p.id = m.produto_id
      WHERE p.ativo = true
    `;
    if (filtro.tipo === 'loja') {
      queryParados90Dias += ` AND p.armazem_id = $1`;
      paramsParados.push(filtro.armazem_id);
    }
    queryParados90Dias += `
      GROUP BY p.id
      HAVING MAX(m.data) IS NULL OR MAX(m.data) < CURRENT_DATE - INTERVAL '90 days'
      ORDER BY dias_sem_movimento DESC NULLS FIRST;
    `;

    const [resValidade, resParados] = await Promise.all([
      pool.query(queryValidade, paramsValidade),
      pool.query(queryParados90Dias, paramsParados)
    ]);

    const vencendo = resValidade.rows.filter(r => r.dias_para_vencer >= 0);
    const vencidos = resValidade.rows.filter(r => r.dias_para_vencer < 0);

    return res.status(200).json({
      sucesso: true,
      resumo: {
        total_vencendo_60d: vencendo.length,
        total_vencidos: vencidos.length,
        total_sem_movimento_90d: resParados.rowCount,
      },
      alertas: {
        vencendo_em_breve: vencendo,
        vencidos: vencidos,
        sem_movimentacao: resParados.rows,
      }
    });

  } catch (error) {
    console.error('Erro ao consultar alertas do sistema:', error);
    return res.status(500).json({
      sucesso: false,
      mensagem: 'Erro interno ao carregar os alertas do estoque.'
    });
  }
});

export default router;
