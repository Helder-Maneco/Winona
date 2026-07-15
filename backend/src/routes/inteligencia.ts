import { Response, Router } from 'express';
import pool from '../config/dataconnection';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
router.use(authenticate);

//=====================
// GET /api/v1/inteligencia/resumo
//=====================

router.get('/resumo', async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const [produtos, movimentacoes, alertas] = await Promise.all([

            // Produtos activos com valor de stock
            pool.query(`
                SELECT
                    p.id, p.nome, p.ume, p.categoria_id,
                    c.nome AS categoria_nome,
                    p.quantidade_atual, p.estoque_minimo,
                    p.estoque_maximo, p.preco_venda, p.preco_compra,
                    COALESCE(p.quantidade_atual * p.preco_venda, 0) AS valor_stock
                FROM produtos p
                LEFT JOIN categorias c ON c.id = p.categoria_id
                WHERE p.ativo = true
                ORDER BY valor_stock DESC
            `),

            // Movimentações dos últimos 90 dias
            pool.query(`
                SELECT
                    m.produto_id, m.tipo,
                    m.quantidade_movimentada, m.data,
                    DATE_TRUNC('day', m.data) AS dia
                FROM movimentacoes m
                WHERE m.data >= NOW() - INTERVAL '90 days'
                ORDER BY m.data ASC
            `),

            // Alertas actuais
            pool.query(`
                SELECT id, nome, ume, quantidade_atual,
                       estoque_minimo, estoque_maximo,
                       CASE
                           WHEN quantidade_atual = 0              THEN 'ruptura'
                           WHEN quantidade_atual < estoque_minimo THEN 'estoque_baixo'
                           WHEN quantidade_atual > estoque_maximo THEN 'excesso'
                       END AS tipo_alerta
                FROM produtos
                WHERE ativo = true
                  AND (quantidade_atual < estoque_minimo OR quantidade_atual > estoque_maximo)
            `)
        ]);

        const prods = produtos.rows;
        const movs  = movimentacoes.rows;
        const alrts = alertas.rows;

        // --- Valor total do stock ---
        const valorTotal = prods.reduce((acc, p) => acc + Number(p.valor_stock), 0);

        // --- Análise ABC ---
        let acumulado = 0;
        const abc = prods.map(p => {
            const percentual = valorTotal > 0 ? (Number(p.valor_stock) / valorTotal) * 100 : 0;
            acumulado += percentual;
            return {
                ...p,
                percentual_valor: percentual.toFixed(2),
                acumulado: acumulado.toFixed(2),
                classe: acumulado <= 70 ? 'A' : acumulado <= 90 ? 'B' : 'C'
            };
        });

        const classeA = abc.filter(p => p.classe === 'A');
        const classeB = abc.filter(p => p.classe === 'B');
        const classeC = abc.filter(p => p.classe === 'C');

        // --- Demanda diária por produto ---
        const demandaPorProduto: Record<number, number> = {};
        movs.filter(m => m.tipo === 'saida').forEach(m => {
            if (!demandaPorProduto[m.produto_id]) demandaPorProduto[m.produto_id] = 0;
            demandaPorProduto[m.produto_id] += m.quantidade_movimentada;
        });

        // Demanda diária média (últimos 90 dias)
        Object.keys(demandaPorProduto).forEach(id => {
            demandaPorProduto[Number(id)] = demandaPorProduto[Number(id)] / 90;
        });

        // --- Cobertura em dias ---
        const produtosComCobertura = prods.map(p => {
            const demandaDiaria = demandaPorProduto[p.id] || 0;
            const cobertura = demandaDiaria > 0
                ? Math.floor(p.quantidade_atual / demandaDiaria)
                : p.quantidade_atual > 0 ? 999 : 0;

            return { ...p, demanda_diaria: demandaDiaria.toFixed(2), cobertura_dias: cobertura };
        });

        // Cobertura média
        const coberturaMedia = produtosComCobertura.length > 0
            ? Math.round(produtosComCobertura.reduce((acc, p) =>
                acc + (p.cobertura_dias === 999 ? 0 : p.cobertura_dias), 0
              ) / produtosComCobertura.filter(p => p.cobertura_dias !== 999).length)
            : 0;

        // --- Giro médio ---
        const totalSaidas = movs.filter(m => m.tipo === 'saida')
            .reduce((acc, m) => acc + m.quantidade_movimentada, 0);
        const giroMedio = valorTotal > 0
            ? (totalSaidas / 90 * 30).toFixed(2)
            : '0';

        // --- Curva de demanda (últimos 30 dias) ---
        const ultimos30: Record<string, { entradas: number; saidas: number }> = {};
        for (let i = 29; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const key = d.toISOString().split('T')[0];
            ultimos30[key] = { entradas: 0, saidas: 0 };
        }

        movs.filter(m => {
            const dia = new Date(m.data).toISOString().split('T')[0];
            return dia in ultimos30;
        }).forEach(m => {
            const dia = new Date(m.data).toISOString().split('T')[0];
            if (m.tipo === 'entrada') ultimos30[dia].entradas += m.quantidade_movimentada;
            if (m.tipo === 'saida')   ultimos30[dia].saidas   += m.quantidade_movimentada;
        });

        // --- Saúde por categoria ---
        const saudePorCategoria: Record<string, {
            nome: string; produtos: number; cobertura: number[];
            nivel_servico: number; em_ruptura: number;
        }> = {};

        produtosComCobertura.forEach(p => {
            const cat = p.categoria_nome || 'Sem categoria';
            if (!saudePorCategoria[cat]) {
                saudePorCategoria[cat] = { nome: cat, produtos: 0, cobertura: [], nivel_servico: 0, em_ruptura: 0 };
            }
            saudePorCategoria[cat].produtos++;
            if (p.cobertura_dias !== 999) saudePorCategoria[cat].cobertura.push(p.cobertura_dias);
            if (p.quantidade_atual === 0) saudePorCategoria[cat].em_ruptura++;
        });

        const saudeArray = Object.values(saudePorCategoria).map(cat => {
            const cobMedia = cat.cobertura.length > 0
                ? Math.round(cat.cobertura.reduce((a, b) => a + b, 0) / cat.cobertura.length)
                : 0;
            const nivelServico = cat.produtos > 0
                ? (((cat.produtos - cat.em_ruptura) / cat.produtos) * 100).toFixed(1)
                : '100.0';
            const situacao = Number(nivelServico) >= 95 ? 'Excelente'
                : Number(nivelServico) >= 85 ? 'Bom'
                : Number(nivelServico) >= 70 ? 'Atenção'
                : 'Crítico';

            return { ...cat, cobertura_media: cobMedia, nivel_servico: nivelServico, situacao };
        });

        // --- Recomendações ---
        const recomendacoes = [];

        const emRuptura = alrts.filter(a => a.tipo_alerta === 'ruptura');
        if (emRuptura.length > 0) recomendacoes.push({
            tipo: 'ruptura', cor: 'red',
            titulo: 'Risco de ruptura',
            descricao: `${emRuptura.length} produto(s) sem estoque. Considere reposição imediata.`,
            total: emRuptura.length
        });

        const emExcesso = alrts.filter(a => a.tipo_alerta === 'excesso');
        if (emExcesso.length > 0) recomendacoes.push({
            tipo: 'excesso', cor: 'orange',
            titulo: 'Excesso de estoque',
            descricao: `${emExcesso.length} produto(s) acima do máximo. Considere promoções.`,
            total: emExcesso.length
        });

        const baixoGiro = produtosComCobertura.filter(p =>
            p.cobertura_dias !== 999 && p.cobertura_dias > 60 && p.quantidade_atual > 0
        );
        if (baixoGiro.length > 0) recomendacoes.push({
            tipo: 'baixo_giro', cor: 'blue',
            titulo: 'Baixo giro',
            descricao: `${baixoGiro.length} produto(s) com cobertura acima de 60 dias. Avalie estratégias de movimentação.`,
            total: baixoGiro.length
        });

        res.json({
            metricas: {
                cobertura_media: coberturaMedia,
                produtos_em_risco: alrts.filter(a => a.tipo_alerta === 'estoque_baixo').length,
                ruptura_prevista: emRuptura.length,
                excesso_estoque: emExcesso.length,
                giro_medio: giroMedio,
                valor_total_stock: valorTotal
            },
            abc: { A: classeA, B: classeB, C: classeC },
            curva_demanda: ultimos30,
            saude_categorias: saudeArray,
            produtos_risco: produtosComCobertura
                .filter(p => p.cobertura_dias < 15 && p.cobertura_dias !== 999)
                .sort((a, b) => a.cobertura_dias - b.cobertura_dias)
                .slice(0, 10),
            recomendacoes
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

export default router;
