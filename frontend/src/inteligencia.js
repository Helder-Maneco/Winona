// ==============================
// WINONA STOCK — INTELIGÊNCIA
// ==============================

import { Chart, registerables } from 'chart.js';
Chart.register(...registerables);

import { headersLoja } from './loja-ativa.js';
const API_URL = 'http://localhost:3000';
const token = localStorage.getItem('token');

if (!token) window.location.href = '/index.html';

const PAGE_SIZE = 5;

let produtosDetalhe = [];
let produtosFiltrados = [];
let paginaAtual = 1;

async function apiFetch(path) {
    const res = await fetch(`${API_URL}${path}`, {
        headers: { 'Authorization': `Bearer ${token}`, ...headersLoja() }
    });

    if (res.status === 401) {
        localStorage.removeItem('token');
        localStorage.removeItem('utilizador');
        window.location.href = '/index.html';
        return null;
    }

    return res.json();
}

function formatKz(valor) {
    // toLocaleString('pt-AO', {currency}) usa espaço não-quebrável (\u00A0) como
    // separador — troca por espaço normal pra permitir quebra de linha em cards estreitos.
    return Number(valor).toLocaleString('pt-AO', { style: 'currency', currency: 'AOA' }).replace(/\u00A0/g, ' ');
}

async function init() {
    const data = await apiFetch('/api/v1/inteligencia/resumo');
    if (!data) return;

    renderMetricas(data.metricas);
    renderIndicadores(data.indicadores);
    renderMatrizABC(data.distribuicao_abc);
    renderMatrizXYZ(data.matriz_xyz);
    renderMatrizCombinada(data.matriz_combinada);
    renderDistribuicao(data.distribuicao_abc);

    produtosDetalhe = data.produtos_detalhe || [];
    produtosFiltrados = produtosDetalhe;
    renderTabela();
    renderDemandaLista(produtosDetalhe);

    ligarEventosTabela();
}

// --- Métricas topo ---
function renderMetricas(m) {
    document.getElementById('mValorTotal').textContent = formatKz(m.valor_total_stock);
    document.getElementById('mGiroEstoque').textContent = `${m.giro_estoque_vezes} vezes`;
    document.getElementById('mCobertura').textContent = `${m.cobertura_media} dias`;
    document.getElementById('mMargem').textContent = `${m.margem_media}%`;
    document.getElementById('mGmroi').textContent = m.gmroi_medio_loja;
    document.getElementById('mRisco').textContent = m.itens_em_risco;
}

// --- Indicadores de desempenho ---
function renderIndicadores(ind) {
    document.getElementById('iCapitalParado').textContent = formatKz(ind.capital_parado);
    document.getElementById('iCapitalParadoSub').textContent = `${ind.itens_obsoletos} produto(s) sem saída em 90 dias`;

    const taxaRupturaEl = document.getElementById('iTaxaRuptura');
    taxaRupturaEl.textContent = `${ind.taxa_ruptura}%`;
    taxaRupturaEl.className = 'mini-stat-value' +
        (Number(ind.taxa_ruptura) >= 10 ? ' critico' : Number(ind.taxa_ruptura) > 0 ? ' atencao' : '');

    const acuracidadeEl = document.getElementById('iAcuracidade');
    if (ind.acuracidade_estoque !== null) {
        acuracidadeEl.textContent = `${ind.acuracidade_estoque}%`;
        acuracidadeEl.className = 'mini-stat-value' + (Number(ind.acuracidade_estoque) < 90 ? ' atencao' : '');
    } else {
        acuracidadeEl.textContent = 'Sem inventário';
        acuracidadeEl.className = 'mini-stat-value';
    }

    document.getElementById('iObsoletos').textContent = ind.itens_obsoletos;
}

// --- Matriz ABC ---
function renderMatrizABC(dist) {
    const ctx = document.getElementById('chartABC');
    if (!ctx) return;

    new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: ['Classe A', 'Classe B', 'Classe C'],
            datasets: [{
                data: [dist.A.itens, dist.B.itens, dist.C.itens],
                backgroundColor: ['#F97316', '#EAB308', '#22C55E'],
                borderWidth: 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '60%',
            plugins: { legend: { display: false } }
        }
    });

    const total = dist.A.itens + dist.B.itens + dist.C.itens;
    document.getElementById('tabelaABC').innerHTML = `
        <table class="matriz-mini-table">
            <thead><tr><th>Classe</th><th>% Itens</th><th>% Valor</th><th>Itens</th></tr></thead>
            <tbody>
                ${['A', 'B', 'C'].map(c => `
                    <tr>
                        <td><span class="matriz-legenda-dot" style="background:${corABC(c)}"></span> ${c}</td>
                        <td>${total > 0 ? (dist[c].itens / total * 100).toFixed(0) : 0}%</td>
                        <td>${dist[c].percentual.toFixed(1)}%</td>
                        <td>${dist[c].itens}</td>
                    </tr>
                `).join('')}
                <tr class="total-row"><td>Total</td><td>100%</td><td>100%</td><td>${total}</td></tr>
            </tbody>
        </table>
    `;
}

// --- Matriz XYZ ---
function renderMatrizXYZ(xyz) {
    const ctx = document.getElementById('chartXYZ');
    if (!ctx) return;

    new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: ['X', 'Y', 'Z'],
            datasets: [{
                data: [xyz.X, xyz.Y, xyz.Z],
                backgroundColor: ['#2563EB', '#EAB308', '#7C3AED'],
                borderWidth: 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '60%',
            plugins: { legend: { display: false } }
        }
    });

    const total = xyz.X + xyz.Y + xyz.Z;
    document.getElementById('tabelaXYZ').innerHTML = `
        <table class="matriz-mini-table">
            <thead><tr><th>Classe</th><th>% Itens</th><th>Itens</th></tr></thead>
            <tbody>
                ${['X', 'Y', 'Z'].map(c => `
                    <tr>
                        <td><span class="matriz-legenda-dot" style="background:${corXYZDot(c)}"></span> ${c}</td>
                        <td>${total > 0 ? (xyz[c] / total * 100).toFixed(0) : 0}%</td>
                        <td>${xyz[c]}</td>
                    </tr>
                `).join('')}
                <tr class="total-row"><td>Total</td><td>100%</td><td>${total}</td></tr>
            </tbody>
        </table>
    `;
}

// --- Matriz Combinada ABC x XYZ ---
function renderMatrizCombinada(comb) {
    const linhas = [
        { classe: 'A', titulo: 'Alto Valor', sub: '(A)' },
        { classe: 'B', titulo: 'Médio Valor', sub: '(B)' },
        { classe: 'C', titulo: 'Baixo Valor', sub: '(C)' }
    ];
    const colunas = [
        { classe: 'X', titulo: 'X', sub: 'Baixa Variabilidade' },
        { classe: 'Y', titulo: 'Y', sub: 'Média Variabilidade' },
        { classe: 'Z', titulo: 'Z', sub: 'Alta Variabilidade' }
    ];

    document.getElementById('matrizCombinada').innerHTML = `
        <table class="combinada-table">
            <thead>
                <tr>
                    <th class="linha-label"></th>
                    ${colunas.map(c => `<th>${c.titulo}<br><span style="font-weight:400">${c.sub}</span></th>`).join('')}
                </tr>
            </thead>
            <tbody>
                ${linhas.map(l => `
                    <tr>
                        <td class="combinada-linha-titulo">${l.titulo}<span class="combinada-linha-sub">${l.sub}</span></td>
                        ${colunas.map(c => `
                            <td>
                                <div class="combinada-cell classe-${c.classe}">
                                    <span class="valor">${comb[`${l.classe}-${c.classe}`] ?? 0}</span>
                                    <span class="rotulo">itens</span>
                                </div>
                            </td>
                        `).join('')}
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
}

// --- Distribuição do valor por classe ABC ---
function renderDistribuicao(dist) {
    const ctx = document.getElementById('chartDistribuicao');
    if (!ctx) return;

    const valoresReais = [dist.A.percentual, dist.B.percentual, dist.C.percentual];
    // Clampa só quem é > 0 pra um mínimo visível na barra — B fica em 0 de verdade
    // (não teve nenhum item), mas C (ex: 0.1%) fica visível em vez de sumir na escala.
    const valoresExibidos = valoresReais.map(v => v > 0 ? Math.max(v, 1.5) : 0);

    new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['A', 'B', 'C'],
            datasets: [{
                data: valoresExibidos,
                backgroundColor: ['#F97316', '#EAB308', '#22C55E'],
                borderRadius: 4,
                barThickness: 18
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: (ctx) => `${valoresReais[ctx.dataIndex].toFixed(1)}%` } }
            },
            scales: {
                x: { min: 0, max: 100, grid: { color: '#F3F4F6' }, ticks: { callback: (v) => `${v}%`, font: { size: 10 } } },
                y: { grid: { display: false } }
            }
        }
    });
}

// --- Helpers de cor ---
function corABC(c) {
    return { A: '#F97316', B: '#EAB308', C: '#22C55E' }[c];
}
function corXYZDot(c) {
    return { X: '#2563EB', Y: '#EAB308', Z: '#7C3AED' }[c];
}
function badgeABC(c) {
    const cores = { A: 'badge-orange', B: '', C: 'badge-green' };
    return `<span class="badge ${cores[c] || 'badge-gray'}" ${c === 'B' ? 'style="background:#FEFCE8;color:#B45309"' : ''}>${c}</span>`;
}
function badgeXYZ(c) {
    const cores = { X: 'badge-green', Y: '', Z: 'badge-purple' };
    return `<span class="badge ${cores[c] || 'badge-gray'}" ${c === 'Y' ? 'style="background:#FEFCE8;color:#B45309"' : ''}>${c}</span>`;
}
function formatCobertura(dias) {
    if (dias === 999) return 'Sem consumo';
    if (dias > 1095) return '> 3 anos';
    if (dias > 365) return '> 1 ano';
    return dias;
}
function badgeAcao(acao) {
    const mapa = {
        'Manter Estoque': 'badge-green',
        'Acompanhar': '',
        'Otimizar': 'badge-blue',
        'Reduzir Estoque': 'badge-red',
        'Descontinuar?': 'badge-gray',
        'Promoção': 'badge-purple',
        'Revisar': 'badge-blue',
        'Liquidar': 'badge-red',
        'Descontinuar': 'badge-gray'
    };
    const extra = acao === 'Acompanhar' ? 'style="background:#FEFCE8;color:#B45309"' : '';
    return `<span class="badge ${mapa[acao] || 'badge-gray'}" ${extra}>${acao}</span>`;
}

// --- Percentagem de variação da demanda (últimos 30 dias) ---
// Compara a 2ª metade do período com a 1ª metade: se a demanda está a subir
// ou a descer nos últimos 15 dias em relação aos 15 anteriores.
function demandaPercentual(serie) {
    if (!serie || serie.length < 2) {
        return { texto: '—', classe: '' };
    }

    const meio = Math.floor(serie.length / 2);
    const primeiraMetade = serie.slice(0, meio);
    const segundaMetade = serie.slice(meio);

    const somaPrimeira = primeiraMetade.reduce((a, b) => a + b, 0);
    const somaSegunda = segundaMetade.reduce((a, b) => a + b, 0);

    if (somaPrimeira === 0 && somaSegunda === 0) {
        return { texto: '0%', classe: '' };
    }
    if (somaPrimeira === 0) {
        return { texto: '+100%', classe: 'demanda-subida' };
    }

    const variacao = ((somaSegunda - somaPrimeira) / somaPrimeira) * 100;
    const sinal = variacao > 0 ? '+' : '';
    const classe = variacao > 0 ? 'demanda-subida' : variacao < 0 ? 'demanda-descida' : '';

    return { texto: `${sinal}${variacao.toFixed(0)}%`, classe };
}

// --- Card horizontal de Tendência de Demanda por Produto ---
function renderDemandaLista(produtos) {
    const container = document.getElementById('demandaLista');

    if (!produtos || produtos.length === 0) {
        container.innerHTML = `<div class="demanda-linha"><span class="demanda-nome">Nenhum produto.</span></div>`;
        return;
    }

    container.innerHTML = produtos.map(p => {
        const demanda = demandaPercentual(p.serie_demanda_30d);
        return `
            <div class="demanda-linha">
                <span class="demanda-nome">${p.nome}</span>
                <span class="demanda-pct ${demanda.classe}">${demanda.texto}</span>
            </div>
        `;
    }).join('');
}

// --- Tabela detalhada (busca + filtros + paginação + export) ---
function renderTabela() {
    const tbody = document.getElementById('detalheTableBody');
    const total = produtosFiltrados.length;
    const totalPaginas = Math.max(Math.ceil(total / PAGE_SIZE), 1);
    if (paginaAtual > totalPaginas) paginaAtual = totalPaginas;

    if (total === 0) {
        tbody.innerHTML = `<tr><td colspan="9" class="table-empty">Nenhum produto encontrado.</td></tr>`;
        renderPaginacao(0, 0, 0);
        return;
    }

    const inicio = (paginaAtual - 1) * PAGE_SIZE;
    const pagina = produtosFiltrados.slice(inicio, inicio + PAGE_SIZE);

    tbody.innerHTML = pagina.map(p => `
        <tr>
            <td>${p.nome}<br><span style="color:var(--gray-400);font-size:11px">Ref ${p.ume}</span></td>
            <td>${badgeABC(p.classe_abc)}</td>
            <td>${badgeXYZ(p.classe_xyz)}</td>
            <td class="mono">${formatKz(p.valor_stock)}</td>
            <td class="mono">${formatKz(p.cmv)}</td>
            <td class="mono">${p.giro_item}</td>
            <td class="mono">${formatCobertura(p.cobertura_dias)}</td>
            <td class="mono">${p.margem_pct}%</td>
            <td>${badgeAcao(p.acao_recomendada)}</td>
        </tr>
    `).join('');

    renderPaginacao(inicio + 1, Math.min(inicio + PAGE_SIZE, total), total);
}

function renderPaginacao(de, ate, total) {
    const totalPaginas = Math.max(Math.ceil(total / PAGE_SIZE), 1);
    const el = document.getElementById('paginacao');

    let botoes = '';
    const maxBotoes = 5;
    let paginas = [];

    if (totalPaginas <= maxBotoes + 1) {
        paginas = Array.from({ length: totalPaginas }, (_, i) => i + 1);
    } else {
        paginas = [1, 2, 3, '...', totalPaginas];
    }

    botoes = paginas.map(p => p === '...'
        ? `<span style="padding:0 4px;color:var(--gray-400)">...</span>`
        : `<button class="page-btn ${p === paginaAtual ? 'active' : ''}" data-page="${p}">${p}</button>`
    ).join('');

    el.innerHTML = `
        <span class="pagination-info">${total > 0 ? `Mostrando ${de} a ${ate} de ${total} itens` : 'Sem itens'}</span>
        <button class="page-btn" id="pagPrev" ${paginaAtual <= 1 ? 'disabled' : ''}>‹</button>
        ${botoes}
        <button class="page-btn" id="pagNext" ${paginaAtual >= totalPaginas ? 'disabled' : ''}>›</button>
    `;

    el.querySelectorAll('[data-page]').forEach(btn => {
        btn.addEventListener('click', () => { paginaAtual = Number(btn.dataset.page); renderTabela(); });
    });
    document.getElementById('pagPrev')?.addEventListener('click', () => { paginaAtual--; renderTabela(); });
    document.getElementById('pagNext')?.addEventListener('click', () => { paginaAtual++; renderTabela(); });
}

function aplicarFiltros() {
    const busca = document.getElementById('buscaProduto').value.trim().toLowerCase();
    const abc = document.getElementById('filtroABC').value;
    const xyz = document.getElementById('filtroXYZ').value;

    produtosFiltrados = produtosDetalhe.filter(p => {
        const bateBusca = !busca || p.nome.toLowerCase().includes(busca) || p.ume.toLowerCase().includes(busca);
        const bateABC = !abc || p.classe_abc === abc;
        const bateXYZ = !xyz || p.classe_xyz === xyz;
        return bateBusca && bateABC && bateXYZ;
    });

    paginaAtual = 1;
    renderTabela();
}

function exportarCSV() {
    const cabecalho = ['Produto', 'Ref', 'Classe ABC', 'Classe XYZ', 'Valor (Kz)', 'CMV (Kz)', 'Giro', 'Cobertura (dias)', 'Margem %', 'Ação Recomendada'];
    const linhas = produtosFiltrados.map(p => [
        p.nome, p.ume, p.classe_abc, p.classe_xyz, p.valor_stock, p.cmv,
        p.giro_item, p.cobertura_dias === 999 ? '' : p.cobertura_dias, p.margem_pct, p.acao_recomendada
    ]);

    const csv = [cabecalho, ...linhas]
        .map(linha => linha.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';'))
        .join('\n');

    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `analise-detalhada-estoque-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
}

function ligarEventosTabela() {
    document.getElementById('buscaProduto').addEventListener('input', aplicarFiltros);
    document.getElementById('filtroABC').addEventListener('change', aplicarFiltros);
    document.getElementById('filtroXYZ').addEventListener('change', aplicarFiltros);
    document.getElementById('btnExportar').addEventListener('click', exportarCSV);
    document.getElementById('btnFiltros').addEventListener('click', () => {
        const painel = document.getElementById('painelFiltros');
        const aberto = painel.style.display === 'flex';
        painel.style.display = aberto ? 'none' : 'flex';
    });
}

// --- Inicia ---
init();
