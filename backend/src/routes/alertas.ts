import { Router, Request, Response } from 'express';
import pool from '../config/dataconnection'; 

const router = Router();

/**
 * @route GET /api/alertas
 * @desc Retorna todos os alertas do estoque:
 *       1. Produtos a vencer nos próximos 60 dias
 *       2. Produtos já vencidos
 *       3. Produtos sem movimentação há mais de 90 dias
 */
router.get('/', async (req: Request, res: Response) => {
  try {
    // 1. Produtos próximos da data de validade (próximos 60 dias)
    const queryVencendo60Dias = `
      SELECT 
        id, 
        nome, 
        data_validade, 
        quantidade, 
        preco,
        (data_validade - CURRENT_DATE) AS dias_para_vencer
      FROM produtos 
      WHERE data_validade IS NOT NULL 
        AND data_validade <= CURRENT_DATE + INTERVAL '60 days'
        AND data_validade >= CURRENT_DATE
      ORDER BY data_validade ASC;
    `;

    // 2. Produtos com data de validade ultrapassada
    const queryVencidos = `
      SELECT 
        id, 
        nome, 
        data_validade, 
        quantidade,
        (CURRENT_DATE - data_validade) AS dias_vencido
      FROM produtos 
      WHERE data_validade IS NOT NULL 
        AND data_validade < CURRENT_DATE
      ORDER BY data_validade DESC;
    `;

    // 3. Produtos sem movimentação nos últimos 90 dias (tabela 'movimentacoes' e coluna 'data')
    const queryParados90Dias = `
      SELECT 
        p.id, 
        p.nome, 
        p.quantidade, 
        p.preco,
        MAX(m.data) AS ultima_movimentacao,
        COALESCE(
          CURRENT_DATE - MAX(m.data)::date, 
          CURRENT_DATE - p.created_at::date
        ) AS dias_sem_movimento
      FROM produtos p
      LEFT JOIN movimentacoes m ON p.id = m.produto_id
      GROUP BY p.id
      HAVING MAX(m.data) IS NULL OR MAX(m.data) < CURRENT_DATE - INTERVAL '90 days'
      ORDER BY dias_sem_movimento DESC;
    `;

    // Executa as 3 consultas no PostgreSQL ao mesmo tempo
    const [resVencendo, resVencidos, resParados] = await Promise.all([
      pool.query(queryVencendo60Dias),
      pool.query(queryVencidos),
      pool.query(queryParados90Dias)
    ]);

    return res.status(200).json({
      sucesso: true,
      resumo: {
        total_vencendo_60d: resVencendo.rowCount,
        total_vencidos: resVencidos.rowCount,
        total_sem_movimento_90d: resParados.rowCount,
      },
      alertas: {
        vencendo_em_breve: resVencendo.rows,
        vencidos: resVencidos.rows,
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
