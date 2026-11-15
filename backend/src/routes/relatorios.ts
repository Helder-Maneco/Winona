import { Response, Router } from 'express';
import pool from '../config/dataconnection';
import { authenticate, AuthRequest } from '../middleware/auth';
import { filtroLoja, BloquearSemLoja } from '../middleware/tentant';

const router = Router();
router.use(authenticate);

//=====================
// GET /api/v1/relatorios/geral
// Métricas do período actual (últimos 30 dias) vs período anterior (30 dias antes disso)
//=====================

router.get('/geral', async (req: AuthRequest, res: Response): Promise<void> => {
    const filtro = filtroLoja(req);
    if (BloquearSemLoja(filtro, res)) return;

    try {
        const agora = new Date();

        const fimAtual = new Date(agora);
        const inicioAtual = new Date(agora);
        inicioAtual.setDate(inicioAtual.getDate() - 30);

        const fimAnterior = new Date(inicioAtual);
        const inicioAnterior = new Date(inicioAtual);
        inicioAnterior.setDate(inicioAnterior.getDate() - 30);

        const paramsLoja = filtro.tipo === 'loja' ? [filtro.armazem_id] : [];

        const [produtos, movsAtual, movsAnterior, alertas] = await Promise.all([
            pool.query(`
                SELECT
                    p.id, p.ume, p.nome, p.categoria_id,
                    c.nome AS categoria_nome,
                    p.quantidade_atual, p.estoque_minimo, p.estoque_maximo,
                    p.preco_venda, p.preco_compra,
                    COALESCE(p.quantidade_atual * p.preco_venda, 0)  AS valor_stock,
                    COALESCE(p.quantidade_atual * p.preco_compra, 0) AS custo_stock
                FROM produtos p
                LEFT JOIN categorias c ON c.id = p.categoria_id
                WHERE p.ativo = true ${filtro.tipo === 'loja' ? 'AND p.armazem_id = $1' : ''}
                ORDER BY valor_stock DESC
            `, paramsLoja),

            // Vendas do período actual (últimos 30 dias) — inclui dados do produto
            // já aqui (categoria, preços) para não repetir joins nos blocos abaixo.
            pool.query(`
                SELECT m.produto_id, m.quantidade_movimentada,
                       p.nome AS produto_nome, p.ume, p.categoria_id, c.nome AS categoria_nome,
                       p.preco_venda, p.preco_compra
                FROM movimentacoes m
                JOIN produtos p ON p.id = m.produto_id
                LEFT JOIN categorias c ON c.id = p.categoria_id
                WHERE m.tipo = 'saida' AND m.data >= $1 AND m.data <= $2
                ${filtro.tipo === 'loja' ? 'AND p.armazem_id = $3' : ''}
            `, filtro.tipo === 'loja'
                ? [inicioAtual.toISOString(), fimAtual.toISOString(), filtro.armazem_id]
                : [inicioAtual.toISOString(), fimAtual.toISOString()]),

            // Vendas do período anterior (30 dias antes do actual), p/ comparação
            pool.query(`
                SELECT m.produto_id, m.quantidade_movimentada, p.preco_venda, p.preco_compra
                FROM movimentacoes m
                JOIN produtos p ON p.id = m.produto_id
                WHERE m.tipo = 'saida' AND m.data >= $1 AND m.data < $2
                ${filtro.tipo === 'loja' ? 'AND p.armazem_id = $3' : ''}
            `, filtro.tipo === 'loja'
                ? [inicioAnterior.toISOString(), fimAnterior.toISOString(), filtro.armazem_id]
                : [inicioAnterior.toISOString(), fimAnterior.toISOString()]),

            pool.query(`
                SELECT id,
                       CASE
                           WHEN quantidade_atual = 0              THEN 'ruptura'
                           WHEN quantidade_atual < estoque_minimo THEN 'estoque_baixo'
                       END AS tipo_alerta
                FROM produtos
                WHERE ativo = true
                  AND (quantidade_atual = 0 OR quantidade_atual < estoque_minimo)
                  ${filtro.tipo === 'loja' ? 'AND armazem_id = $1' : ''}
            `, paramsLoja)
        ]);

        const prods = produtos.rows;
        const valorTotalStock = prods.reduce((acc, p) => acc + Number(p.valor_stock), 0);
        const custoTotalStock = prods.reduce((acc, p) => acc + Number(p.custo_stock), 0);

        // --- Soma de receita/CMV/margem de um conjunto de movimentações ---
        function somarPeriodo(movs: { quantidade_movimentada: number; preco_venda: number; preco_compra: number }[]) {
            let receita = 0;
            let cmv = 0;
            movs.forEach(m => {
                receita += m.quantidade_movimentada * Number(m.preco_venda);
                cmv     += m.quantidade_movimentada * Number(m.preco_compra);
            });
            const margemBruta = receita - cmv;
            const margemPct = receita > 0 ? (margemBruta / receita) * 100 : 0;
            const giro = custoTotalStock > 0 ? (cmv / custoTotalStock) : 0;

            return { receita, cmv, margemBruta, margemPct, giro };
        }

        const atual    = somarPeriodo(movsAtual.rows);
        const anterior = somarPeriodo(movsAnterior.rows);

        // --- Variação percentual vs período anterior (null se não houver base de comparação) ---
        function variacao(valorAtual: number, valorAnterior: number): number | null {
            if (valorAnterior === 0) return valorAtual === 0 ? 0 : null;
            return ((valorAtual - valorAnterior) / valorAnterior) * 100;
        }

        // --- Cobertura média (baseada na demanda diária do período actual, 30 dias) ---
        const unidadesVendidasPorProduto: Record<number, number> = {};
        movsAtual.rows.forEach(m => {
            unidadesVendidasPorProduto[m.produto_id] = (unidadesVendidasPorProduto[m.produto_id] || 0) + m.quantidade_movimentada;
        });

        const coberturas: number[] = [];
        prods.forEach(p => {
            const demandaDiaria = (unidadesVendidasPorProduto[p.id] || 0) / 30;
            if (demandaDiaria > 0) {
                coberturas.push(Math.floor(p.quantidade_atual / demandaDiaria));
            }
        });
        const coberturaMediaAtual = coberturas.length > 0
            ? Math.round(coberturas.reduce((a, b) => a + b, 0) / coberturas.length)
            : 0;

        // Cobertura do período anterior, para a seta de variação
        const unidadesVendidasAnteriorPorProduto: Record<number, number> = {};
        movsAnterior.rows.forEach(m => {
            unidadesVendidasAnteriorPorProduto[m.produto_id] = (unidadesVendidasAnteriorPorProduto[m.produto_id] || 0) + m.quantidade_movimentada;
        });
        const coberturasAnterior: number[] = [];
        prods.forEach(p => {
            const demandaDiaria = (unidadesVendidasAnteriorPorProduto[p.id] || 0) / 30;
            if (demandaDiaria > 0) {
                coberturasAnterior.push(Math.floor(p.quantidade_atual / demandaDiaria));
            }
        });
        const coberturaMediaAnterior = coberturasAnterior.length > 0
            ? Math.round(coberturasAnterior.reduce((a, b) => a + b, 0) / coberturasAnterior.length)
            : 0;

        // --- Itens em risco (situação actual, não é comparativo de período) ---
        const itensEmRisco = alertas.rows.length;

        // --- Matriz ABC (classificação por valor de stock actual) ---
        let acumulado = 0;
        const abc = prods.map(p => {
            const percentual = valorTotalStock > 0 ? (Number(p.valor_stock) / valorTotalStock) * 100 : 0;
            const classe_abc = acumulado <= 70 ? 'A' : acumulado <= 90 ? 'B' : 'C';
            acumulado += percentual;
            return { ...p, classe_abc };
        });

        const classeAbcPorProduto: Record<number, string> = {};
        abc.forEach(p => { classeAbcPorProduto[p.id] = p.classe_abc; });

        const classeA = abc.filter(p => p.classe_abc === 'A');
        const classeB = abc.filter(p => p.classe_abc === 'B');
        const classeC = abc.filter(p => p.classe_abc === 'C');
        const valorA = classeA.reduce((acc, p) => acc + Number(p.valor_stock), 0);
        const valorB = classeB.reduce((acc, p) => acc + Number(p.valor_stock), 0);
        const valorC = classeC.reduce((acc, p) => acc + Number(p.valor_stock), 0);

        // --- Matriz XYZ (Coeficiente de Variação sobre 90 dias, igual à Inteligência,
        // por ser uma classificação mais estável — não faz sentido reclassificar com
        // apenas 30 dias de amostra) ---
        const NUM_DIAS_XYZ = 90;
        const inicioXYZ = new Date();
        inicioXYZ.setDate(inicioXYZ.getDate() - NUM_DIAS_XYZ);
        inicioXYZ.setHours(0, 0, 0, 0);

        const movsXYZ = await pool.query(`
            SELECT m.produto_id, m.quantidade_movimentada, m.data
            FROM movimentacoes m
            ${filtro.tipo === 'loja' ? 'JOIN produtos p ON p.id = m.produto_id AND p.armazem_id = $2' : ''}
            WHERE m.tipo = 'saida' AND m.data >= $1
        `, filtro.tipo === 'loja' ? [inicioXYZ.toISOString(), filtro.armazem_id] : [inicioXYZ.toISOString()]);

        const seriesDiarias: Record<number, number[]> = {};
        prods.forEach(p => { seriesDiarias[p.id] = new Array(NUM_DIAS_XYZ).fill(0); });

        movsXYZ.rows.forEach(m => {
            const diffDias = Math.floor((new Date(m.data).getTime() - inicioXYZ.getTime()) / 86400000);
            if (diffDias >= 0 && diffDias < NUM_DIAS_XYZ && seriesDiarias[m.produto_id]) {
                seriesDiarias[m.produto_id][diffDias] += Number(m.quantidade_movimentada);
            }
        });

        function classificarXYZ(serie: number[]): 'X' | 'Y' | 'Z' {
            const soma = serie.reduce((a, b) => a + b, 0);
            if (soma === 0) return 'Z';
            const media = soma / serie.length;
            const variancia = serie.reduce((acc, v) => acc + Math.pow(v - media, 2), 0) / serie.length;
            const desvio = Math.sqrt(variancia);
            const cv = media > 0 ? desvio / media : 0;
            return cv <= 0.5 ? 'X' : cv <= 1.0 ? 'Y' : 'Z';
        }

        const classeXyzPorProduto: Record<number, 'X' | 'Y' | 'Z'> = {};
        const matrizXYZ = { X: 0, Y: 0, Z: 0 };
        prods.forEach(p => {
            const classe = classificarXYZ(seriesDiarias[p.id]);
            classeXyzPorProduto[p.id] = classe;
            matrizXYZ[classe]++;
        });

        // --- Desempenho por Categoria (receita do período actual) ---
        const receitaPorCategoria: Record<string, number> = {};
        movsAtual.rows.forEach(m => {
            const cat = m.categoria_nome || 'Sem categoria';
            receitaPorCategoria[cat] = (receitaPorCategoria[cat] || 0) + m.quantidade_movimentada * Number(m.preco_venda);
        });

        const desempenhoCategoria = Object.entries(receitaPorCategoria)
            .map(([nome, receita]) => ({
                nome,
                receita,
                percentual: atual.receita > 0 ? (receita / atual.receita) * 100 : 0
            }))
            .sort((a, b) => b.receita - a.receita);

        // --- Top 5 produtos por receita (período actual) ---
        const receitaPorProduto: Record<number, { nome: string; ume: string; receita: number }> = {};
        movsAtual.rows.forEach(m => {
            if (!receitaPorProduto[m.produto_id]) {
                receitaPorProduto[m.produto_id] = { nome: m.produto_nome, ume: m.ume, receita: 0 };
            }
            receitaPorProduto[m.produto_id].receita += m.quantidade_movimentada * Number(m.preco_venda);
        });

        const top5Produtos = Object.entries(receitaPorProduto)
            .map(([produtoId, dados]) => ({
                produto_id: Number(produtoId),
                nome: dados.nome,
                ume: dados.ume,
                receita: dados.receita,
                percentual_receita: atual.receita > 0 ? (dados.receita / atual.receita) * 100 : 0,
                classe_abc: classeAbcPorProduto[Number(produtoId)] || '—',
                classe_xyz: classeXyzPorProduto[Number(produtoId)] || '—'
            }))
            .sort((a, b) => b.receita - a.receita)
            .slice(0, 5);

        res.json({
            periodo: {
                inicio_atual: inicioAtual.toISOString(),
                fim_atual: fimAtual.toISOString(),
                inicio_anterior: inicioAnterior.toISOString(),
                fim_anterior: fimAnterior.toISOString()
            },
            metricas: {
                receita_total:     { valor: atual.receita,     variacao_pct: variacao(atual.receita, anterior.receita) },
                cmv:                { valor: atual.cmv,         variacao_pct: variacao(atual.cmv, anterior.cmv) },
                margem_bruta:       { valor: atual.margemBruta, variacao_pct: variacao(atual.margemBruta, anterior.margemBruta) },
                margem_bruta_pct:   { valor: atual.margemPct,   variacao_pp: atual.margemPct - anterior.margemPct },
                giro_estoque:       { valor: atual.giro,        variacao_pp: atual.giro - anterior.giro },
                cobertura_media:    { valor: coberturaMediaAtual, variacao_dias: coberturaMediaAtual - coberturaMediaAnterior },
                itens_em_risco:     { valor: itensEmRisco }
            },
            distribuicao_abc: {
                A: { percentual: valorTotalStock > 0 ? (valorA / valorTotalStock * 100) : 0, itens: classeA.length },
                B: { percentual: valorTotalStock > 0 ? (valorB / valorTotalStock * 100) : 0, itens: classeB.length },
                C: { percentual: valorTotalStock > 0 ? (valorC / valorTotalStock * 100) : 0, itens: classeC.length }
            },
            matriz_xyz: matrizXYZ,
            desempenho_categoria: desempenhoCategoria,
            // Desempenho por loja fica por implementar — depende da área de gestão
            // multi-loja ainda a desenhar. Estrutura já prevista para o frontend.
            desempenho_loja: null,
            top5_produtos: top5Produtos
        });

    } catch (error) {
        console.error('Erro ao gerar relatório geral:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

export default router;
