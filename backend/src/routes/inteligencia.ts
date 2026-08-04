import { Response, Router } from 'express';
import pool from '../config/dataconnection';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
router.use(authenticate);

// Mapa de ação recomendada por cruzamento Classe ABC (valor) x Classe XYZ (previsibilidade)
const ACAO_RECOMENDADA: Record<string, string> = {
    'A-X': 'Manter Estoque',
    'A-Y': 'Acompanhar',
    'A-Z': 'Acompanhar',
    'B-X': 'Otimizar',
    'B-Y': 'Otimizar',
    'B-Z': 'Reduzir Estoque',
    'C-X': 'Otimizar',
    'C-Y': 'Reduzir Estoque',
    'C-Z': 'Descontinuar?'
};

const DIAS_VALIDADE_CLASSIFICACAO = 90;

//=====================
// GET /api/v1/inteligencia/resumo
//=====================

router.get('/resumo', async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const [produtos, movimentacoes, alertas, ultimoInventario, ultimasVendas, configRes] = await Promise.all([
            pool.query(`
                SELECT
                    p.id, p.ume, p.nome, p.categoria_id,
                    c.nome AS categoria_nome,
                    p.quantidade_atual, p.estoque_minimo,
                    p.estoque_maximo, p.estoque_seguranca, p.lead_time_dias,
                    p.preco_venda, p.preco_compra,
                    p.classe_abc AS classe_abc_salva, p.classe_xyz AS classe_xyz_salva,
                    COALESCE(p.quantidade_atual * p.preco_venda, 0) AS valor_stock,
                    COALESCE(p.quantidade_atual * p.preco_compra, 0) AS custo_stock
                FROM produtos p
                LEFT JOIN categorias c ON c.id = p.categoria_id
                WHERE p.ativo = true
                ORDER BY valor_stock DESC
            `),

            pool.query(`
                SELECT
                    m.produto_id, m.tipo,
                    m.quantidade_movimentada, m.data,
                    DATE_TRUNC('day', m.data) AS dia
                FROM movimentacoes m
                WHERE m.data >= NOW() - INTERVAL '90 days'
                ORDER BY m.data ASC
            `),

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
            `),

            pool.query(`
                SELECT acuracia_percentual
                FROM inventarios
                WHERE status = 'finalizado' AND acuracia_percentual IS NOT NULL
                ORDER BY data_finalizacao DESC NULLS LAST
                LIMIT 1
            `),

            // Última venda de cada produto, sem limite de 90 dias — usado para
            // as regras de "sem venda há X dias" (Revisar/Liquidar/Descontinuar).
            pool.query(`
                SELECT produto_id, MAX(data) AS ultima_venda
                FROM movimentacoes
                WHERE tipo = 'saida'
                GROUP BY produto_id
            `),

            // Quando foi a última reclassificação ABC/XYZ geral
            pool.query(`SELECT ultima_classificacao FROM classificacao_config WHERE id = 1`)
        ]);

        const prods = produtos.rows;
        const movs  = movimentacoes.rows;
        const alrts = alertas.rows;

        // --- A classificação ABC/XYZ só é recalculada a cada 90 dias, nunca em
        // tempo real — evita que a classe de um produto "salte" só porque
        // alguém acabou de o cadastrar ou de fazer uma venda. ---
        const ultimaClassificacao: Date | null = configRes.rows[0]?.ultima_classificacao ?? null;
        const proximaClassificacao = ultimaClassificacao
            ? new Date(ultimaClassificacao.getTime() + DIAS_VALIDADE_CLASSIFICACAO * 24 * 60 * 60 * 1000)
            : null;
        const precisaReclassificar = !ultimaClassificacao || Date.now() >= (proximaClassificacao as Date).getTime();

        // --- Dias sem venda por produto (histórico completo, não só 90 dias) ---
        const diasSemVendaPorProduto: Record<number, number | null> = {};
        prods.forEach(p => { diasSemVendaPorProduto[p.id] = null; }); // null = nunca vendeu (sem dado suficiente p/ julgar)
        ultimasVendas.rows.forEach(v => {
            const diff = Math.floor((Date.now() - new Date(v.ultima_venda).getTime()) / 86400000);
            diasSemVendaPorProduto[v.produto_id] = diff;
        });

        const valorTotal = prods.reduce((acc, p) => acc + Number(p.valor_stock), 0);
        const custoTotalStock = prods.reduce((acc, p) => acc + Number(p.custo_stock), 0);

        // --- Análise ABC (classificação por valor de stock) ---
        // Só recalcula o acumulado/classe quando precisaReclassificar; caso
        // contrário reaproveita a classe já gravada em produtos.classe_abc.
        // A classe é decidida pelo acumulado ANTES de somar este item (não depois),
        // senão um item muito concentrado em valor "puxa" o acumulado sozinho e
        // acaba classificado como C mesmo sendo o mais valioso do stock.
        let acumulado = 0;
        const abc = prods.map(p => {
            const percentual = valorTotal > 0 ? (Number(p.valor_stock) / valorTotal) * 100 : 0;
            const classeCalculadaAgora = acumulado <= 70 ? 'A' : acumulado <= 90 ? 'B' : 'C';
            acumulado += percentual;

            const classe_abc = precisaReclassificar
                ? classeCalculadaAgora
                : (p.classe_abc_salva || classeCalculadaAgora); // produto novo sem classe salva ainda: usa a calculada até à próxima reclassificação

            return {
                ...p,
                percentual_valor: percentual.toFixed(2),
                acumulado: acumulado.toFixed(2),
                classe_abc
            };
        });

        const classeA = abc.filter(p => p.classe_abc === 'A');
        const classeB = abc.filter(p => p.classe_abc === 'B');
        const classeC = abc.filter(p => p.classe_abc === 'C');

        const valorA = classeA.reduce((acc, p) => acc + Number(p.valor_stock), 0);
        const valorB = classeB.reduce((acc, p) => acc + Number(p.valor_stock), 0);
        const valorC = classeC.reduce((acc, p) => acc + Number(p.valor_stock), 0);

        // --- Demanda total e diária por produto (90 dias) ---
        const unidadesVendidas90Dias: Record<number, number> = {};
        movs.filter(m => m.tipo === 'saida').forEach(m => {
            if (!unidadesVendidas90Dias[m.produto_id]) unidadesVendidas90Dias[m.produto_id] = 0;
            unidadesVendidas90Dias[m.produto_id] += m.quantidade_movimentada;
        });

        const demandaDiariaPorProduto: Record<number, number> = {};
        Object.keys(unidadesVendidas90Dias).forEach(id => {
            demandaDiariaPorProduto[Number(id)] = unidadesVendidas90Dias[Number(id)] / 90;
        });

        // --- Matriz XYZ (previsibilidade da demanda via Coeficiente de Variação) ---
        // Mesma regra: só recalcula se precisaReclassificar; senão usa classe_xyz_salva.
        const NUM_DIAS_XYZ = 90;
        const inicioPeriodo = new Date();
        inicioPeriodo.setDate(inicioPeriodo.getDate() - NUM_DIAS_XYZ);
        inicioPeriodo.setHours(0, 0, 0, 0);

        const seriesDiarias: Record<number, number[]> = {};
        prods.forEach(p => { seriesDiarias[p.id] = new Array(NUM_DIAS_XYZ).fill(0); });

        movs.filter(m => m.tipo === 'saida').forEach(m => {
            const diffDias = Math.floor((new Date(m.data).getTime() - inicioPeriodo.getTime()) / 86400000);
            if (diffDias >= 0 && diffDias < NUM_DIAS_XYZ && seriesDiarias[m.produto_id]) {
                seriesDiarias[m.produto_id][diffDias] += Number(m.quantidade_movimentada);
            }
        });

        function classificarXYZ(serie: number[]): string {
            const soma = serie.reduce((a, b) => a + b, 0);
            if (soma === 0) return 'Z';
            const media = soma / serie.length;
            const variancia = serie.reduce((acc, v) => acc + Math.pow(v - media, 2), 0) / serie.length;
            const desvio = Math.sqrt(variancia);
            const cv = media > 0 ? desvio / media : 0;
            return cv <= 0.5 ? 'X' : cv <= 1.0 ? 'Y' : 'Z';
        }

        const classeXYZPorProduto: Record<number, string> = {};
        prods.forEach(p => {
            const calculadaAgora = classificarXYZ(seriesDiarias[p.id]);
            classeXYZPorProduto[p.id] = precisaReclassificar
                ? calculadaAgora
                : (p.classe_xyz_salva || calculadaAgora);
        });

        // --- Persiste a nova classificação, só quando de facto precisou de recalcular desta vez ---
        if (precisaReclassificar) {
            await Promise.all(
                abc.map(p => pool.query(
                    'UPDATE produtos SET classe_abc = $1, classe_xyz = $2 WHERE id = $3',
                    [p.classe_abc, classeXYZPorProduto[p.id], p.id]
                ))
            );
            await pool.query(`
                INSERT INTO classificacao_config (id, ultima_classificacao) VALUES (1, NOW())
                ON CONFLICT (id) DO UPDATE SET ultima_classificacao = NOW()
            `);
        }

        const matrizXYZ = { X: 0, Y: 0, Z: 0 };
        Object.values(classeXYZPorProduto).forEach(c => { matrizXYZ[c as 'X' | 'Y' | 'Z']++; });

        // --- Matriz Combinada ABC x XYZ ---
        const matrizCombinada: Record<string, number> = {
            'A-X': 0, 'A-Y': 0, 'A-Z': 0,
            'B-X': 0, 'B-Y': 0, 'B-Z': 0,
            'C-X': 0, 'C-Y': 0, 'C-Z': 0
        };
        abc.forEach(p => {
            const chave = `${p.classe_abc}-${classeXYZPorProduto[p.id]}`;
            matrizCombinada[chave]++;
        });

        // --- GMROI por Produto e Lucro Bruto / Receita / CMV Totais ---
        let lucroBrutoTotalGeral = 0;
        let receitaTotal90 = 0;
        let custoVendido90 = 0;

        const produtosComGMROI = abc.map(p => {
            const qtdVendida = unidadesVendidas90Dias[p.id] || 0;
            const precoVenda = Number(p.preco_venda);
            const precoCompra = Number(p.preco_compra);
            const lucroUnitario = precoVenda - precoCompra;
            const lucroBruto90Dias = qtdVendida * lucroUnitario;
            const cmv = qtdVendida * precoCompra;

            lucroBrutoTotalGeral += lucroBruto90Dias;
            receitaTotal90 += qtdVendida * precoVenda;
            custoVendido90 += cmv;

            const custoStockAtual = Number(p.custo_stock);
            const gmroi = custoStockAtual > 0 ? (lucroBruto90Dias / custoStockAtual) : 0;
            const giroItem = custoStockAtual > 0 ? (cmv / custoStockAtual) : 0;
            const margemPct = precoVenda > 0 ? ((precoVenda - precoCompra) / precoVenda) * 100 : 0;
            const classeXyz = classeXYZPorProduto[p.id];

            return {
                ...p,
                lucro_bruto_90_dias: lucroBruto90Dias.toFixed(2),
                gmroi: gmroi.toFixed(2),
                cmv: cmv.toFixed(2),
                giro_item: giroItem.toFixed(2),
                margem_pct: margemPct.toFixed(1),
                classe_xyz: classeXyz,
                acao_recomendada: ACAO_RECOMENDADA[`${p.classe_abc}-${classeXyz}`] || 'Acompanhar'
            };
        });

        const gmroiMedioLoja = custoTotalStock > 0 ? (lucroBrutoTotalGeral / custoTotalStock) : 0;

        // --- Cobertura em dias ---
        const produtosComCobertura = produtosComGMROI.map(p => {
            const demandaDiaria = demandaDiariaPorProduto[p.id] || 0;
            const cobertura = demandaDiaria > 0
                ? Math.floor(p.quantidade_atual / demandaDiaria)
                : p.quantidade_atual > 0 ? 999 : 0;

            return { ...p, demanda_diaria: demandaDiaria.toFixed(2), cobertura_dias: cobertura };
        });

        // --- Classificação de excesso de estoque (2 níveis) ---
        // estoque_seguranca é um campo dedicado (não reaproveita estoque_maximo,
        // que continua a significar "capacidade máxima" no resto do sistema).
        // Capital Imobilizado: Cobertura > 2,5 × (Lead Time + Estoque de Segurança)
        // Excesso Crítico:     Cobertura > 4   × (Lead Time + Estoque de Segurança)
        function classificarExcesso(p: typeof produtosComCobertura[number]): string | null {
            if (p.cobertura_dias === 999 || p.cobertura_dias === 0) return null;

            const leadTime = Number(p.lead_time_dias) || 0;
            const estoqueSeguranca = Number(p.estoque_seguranca) || 0;
            const base = leadTime + estoqueSeguranca;

            if (base <= 0) return null;

            if (p.cobertura_dias > 4 * base) return 'excesso_critico';
            if (p.cobertura_dias > 2.5 * base) return 'capital_imobilizado';
            return null;
        }

        const produtosComExcesso = produtosComCobertura.map(p => ({
            ...p,
            situacao_excesso: classificarExcesso(p)
        }));

        // --- Ação recomendada final: regras de "sem venda"/"alto estoque" têm
        // prioridade sobre a ação genérica da matriz ABC×XYZ, por serem mais
        // específicas ao comportamento real do produto. ---
        const produtosComAcaoFinal = produtosComExcesso.map(p => {
            const diasSemVenda = diasSemVendaPorProduto[p.id];
            let acao_recomendada = p.acao_recomendada; // fallback: ação da matriz ABC×XYZ

            if (diasSemVenda !== null && diasSemVenda >= 365) {
                acao_recomendada = 'Descontinuar';
            } else if (diasSemVenda !== null && diasSemVenda >= 180) {
                acao_recomendada = 'Liquidar';
            } else if (diasSemVenda !== null && diasSemVenda >= 90) {
                acao_recomendada = 'Revisar';
            } else if (p.situacao_excesso === 'capital_imobilizado' || p.situacao_excesso === 'excesso_critico') {
                acao_recomendada = 'Promoção';
            }

            return { ...p, dias_sem_venda: diasSemVenda, acao_recomendada };
        });

        const capitalImobilizadoLista = produtosComExcesso.filter(p => p.situacao_excesso === 'capital_imobilizado');
        const excessoCriticoLista     = produtosComExcesso.filter(p => p.situacao_excesso === 'excesso_critico');

        const coberturaMedia = produtosComExcesso.length > 0
            ? Math.round(produtosComExcesso.reduce((acc, p) =>
                acc + (p.cobertura_dias === 999 ? 0 : p.cobertura_dias), 0
              ) / Math.max(produtosComExcesso.filter(p => p.cobertura_dias !== 999).length, 1))
            : 0;

        // --- Giro de estoque, margem média (indicadores gerais) ---
        const totalSaidas = movs.filter(m => m.tipo === 'saida')
            .reduce((acc, m) => acc + m.quantidade_movimentada, 0);
        const giroMedio = valorTotal > 0 ? (totalSaidas / 90 * 30).toFixed(2) : '0';
        const giroEstoqueVezes = custoTotalStock > 0 ? (custoVendido90 / custoTotalStock) : 0;
        const margemMedia = receitaTotal90 > 0 ? (lucroBrutoTotalGeral / receitaTotal90) * 100 : 0;

        // Demanda diária = quantidade de saída de produtos nos últimos 90 dias / 90
        const demandaDiariaMedia = totalSaidas / 90;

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

        produtosComExcesso.forEach(p => {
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

        // --- Indicadores de desempenho ---
        const emRuptura  = alrts.filter(a => a.tipo_alerta === 'ruptura');
        const emBaixo    = alrts.filter(a => a.tipo_alerta === 'estoque_baixo');

        const itensObsoletosLista = prods.filter(p =>
            Number(p.quantidade_atual) > 0 && !(unidadesVendidas90Dias[p.id] > 0)
        );
        const capitalParado = itensObsoletosLista.reduce((acc, p) => acc + Number(p.custo_stock), 0);
        const taxaRuptura = prods.length > 0 ? (emRuptura.length / prods.length) * 100 : 0;
        const acuracidadeEstoque = ultimoInventario.rows[0]?.acuracia_percentual ?? null;

        // --- Recomendações ---
        const recomendacoes = [];

        if (emRuptura.length > 0) recomendacoes.push({
            tipo: 'ruptura', cor: 'red',
            titulo: 'Risco de ruptura',
            descricao: `${emRuptura.length} produto(s) sem estoque. Considere reposição imediata.`,
            total: emRuptura.length
        });

        if (capitalImobilizadoLista.length > 0) recomendacoes.push({
            tipo: 'capital_imobilizado', cor: 'orange',
            titulo: 'Capital imobilizado',
            descricao: `${capitalImobilizadoLista.length} produto(s) com cobertura acima de 2,5x (Lead Time + Estoque de Segurança). Capital parado em excesso.`,
            total: capitalImobilizadoLista.length
        });

        if (excessoCriticoLista.length > 0) recomendacoes.push({
            tipo: 'excesso_critico', cor: 'red',
            titulo: 'Excesso crítico de estoque',
            descricao: `${excessoCriticoLista.length} produto(s) com cobertura acima de 4x (Lead Time + Estoque de Segurança). Considere promoções ou devolução ao fornecedor.`,
            total: excessoCriticoLista.length
        });

        const baixoGiro = produtosComExcesso.filter(p =>
            p.cobertura_dias !== 999 && p.cobertura_dias > 60 && p.quantidade_atual > 0
        );
        if (baixoGiro.length > 0) recomendacoes.push({
            tipo: 'baixo_giro', cor: 'blue',
            titulo: 'Baixo giro',
            descricao: `${baixoGiro.length} produto(s) com cobertura acima de 60 dias. Avalie estratégias de movimentação.`,
            total: baixoGiro.length
        });

        const baixoGMROI = produtosComExcesso.filter(p =>
            Number(p.gmroi) < 0.5 && Number(p.quantidade_atual) > 0 && (unidadesVendidas90Dias[p.id] || 0) > 0
        );
        if (baixoGMROI.length > 0) {
            recomendacoes.push({
                tipo: 'baixo_gmroi', cor: 'purple',
                titulo: 'Baixo retorno (GMROI)',
                descricao: `${baixoGMROI.length} produto(s) gerando retorno menor que 0.50 Kz por Kwanza investido. Avalie reduzir preço de custo ou queimar stock.`,
                total: baixoGMROI.length
            });
        }

        res.json({
            classificacao: {
                ultima_classificacao: precisaReclassificar ? new Date().toISOString() : ultimaClassificacao,
                proxima_classificacao: precisaReclassificar
                    ? new Date(Date.now() + DIAS_VALIDADE_CLASSIFICACAO * 24 * 60 * 60 * 1000).toISOString()
                    : (proximaClassificacao as Date).toISOString(),
                recalculada_agora: precisaReclassificar
            },
            metricas: {
                valor_total_stock: valorTotal,
                giro_estoque_vezes: giroEstoqueVezes.toFixed(2),
                cobertura_media: coberturaMedia,
                margem_media: margemMedia.toFixed(1),
                gmroi_medio_loja: gmroiMedioLoja.toFixed(2),
                itens_em_risco: emRuptura.length + emBaixo.length,
                produtos_em_risco: emBaixo.length,
                ruptura_prevista: emRuptura.length,
                excesso_estoque: capitalImobilizadoLista.length + excessoCriticoLista.length,
                giro_medio: giroMedio
            },
            indicadores: {
                capital_parado: capitalParado,
                taxa_ruptura: taxaRuptura.toFixed(1),
                acuracidade_estoque: acuracidadeEstoque !== null ? Number(acuracidadeEstoque).toFixed(1) : null,
                itens_obsoletos: itensObsoletosLista.length,
                capital_imobilizado: capitalImobilizadoLista.length,
                excesso_critico: excessoCriticoLista.length,
                demanda_diaria_media: demandaDiariaMedia.toFixed(2)
            },
            abc: { A: classeA, B: classeB, C: classeC },
            distribuicao_abc: {
                A: { percentual: valorTotal > 0 ? (valorA / valorTotal * 100) : 0, valor: valorA, itens: classeA.length },
                B: { percentual: valorTotal > 0 ? (valorB / valorTotal * 100) : 0, valor: valorB, itens: classeB.length },
                C: { percentual: valorTotal > 0 ? (valorC / valorTotal * 100) : 0, valor: valorC, itens: classeC.length }
            },
            matriz_xyz: matrizXYZ,
            matriz_combinada: matrizCombinada,
            curva_demanda: ultimos30,
            saude_categorias: saudeArray,
            produtos_risco: produtosComAcaoFinal
                .filter(p => p.cobertura_dias < 15 && p.cobertura_dias !== 999)
                .sort((a, b) => a.cobertura_dias - b.cobertura_dias)
                .slice(0, 10),
            produtos_detalhe: produtosComAcaoFinal,
            recomendacoes
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

//=====================
// POST /api/v1/inteligencia/reclassificar
// Força uma reclassificação ABC/XYZ imediata, ignorando o prazo de 90 dias.
// Uso manual (ex: o chefe quer forçar um recálculo antes do prazo).
//=====================

router.post('/reclassificar', async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        await pool.query(`
            INSERT INTO classificacao_config (id, ultima_classificacao) VALUES (1, NULL)
            ON CONFLICT (id) DO UPDATE SET ultima_classificacao = NULL
        `);
        res.json({ mensagem: 'Reclassificação forçada. Será recalculada no próximo pedido a /resumo.' });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

export default router;
