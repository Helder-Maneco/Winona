// ==============================
// WINONA STOCK — INTELIGÊNCIA
// ==============================

import { Chart, registerables } from 'chart.js';
Chart.register(...registerables);

const API_URL = 'http://localhost:3000';
const token = localStorage.getItem('token');

if (!token) window.location.href = '/index.html';

async function apiFetch(path) {
    const res = await fetch(`${API_URL}${path}`, {
        headers: { 'Authorization': `Bearer ${token}` }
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
    return Number(valor).toLocaleString('pt-AO', { style: 'currency', currency: 'AOA' });
}

async function init() {
    const data = await apiFetch('/api/v1/inteligencia/resumo');
    if (!data) return;

    renderMetricas(data.metricas);
    renderABC(data.abc);
    renderDemanda(data.curva_demanda);
    renderRecomendacoes(data.recomendacoes);
    renderRisco(data.produtos_risco);
    renderSaude(data.saude_categorias);
}

// --- Métricas ---
function renderMetricas(m) {
    document.getElementById('mCobertura').textContent = m.cobertura_media ?? '—';
    document.getElementById('mRisco').textContent     = m.produtos_em_risco ?? '—';
    document.getElementById('mRuptura').textContent   = m.ruptura_prevista ?? '—';
    document.getElementById('mExcesso').textContent   = m.excesso_estoque ?? '—';
    document.getElementById('mGiro').textContent      = m.giro_medio ?? '—';
}

// --- Análise ABC ---
function renderABC(abc) {
    const ctx = document.getElementById('chartABC');
    if (!ctx) return;

    const totalA = abc.A.length;
    const totalB = abc.B.length;
    const totalC = abc.C.length;

    if (totalA + totalB + totalC === 0) {
        ctx.parentElement.innerHTML = '<p class="table-empty">Sem dados suficientes.</p>';
        return;
    }

    new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: ['Classe A', 'Classe B', 'Classe C'],
            datasets: [{
                data: [totalA, totalB, totalC],
                backgroundColor: ['#2563EB', '#F97316', '#9CA3AF'],
                borderWidth: 0,
                hoverOffset: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '65%',
            plugins: { legend: { display: false } }
        }
    });

    const valorA = abc.A.reduce((acc, p) => acc + Number(p.valor_stock), 0);
    const valorB = abc.B.reduce((acc, p) => acc + Number(p.valor_stock), 0);
    const valorC = abc.C.reduce((acc, p) => acc + Number(p.valor_stock), 0);

    document.getElementById('abcLegenda').innerHTML = `
        <div style="display:flex;flex-direction:column;gap:12px">
            <div>
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
                    <span style="width:12px;height:12px;border-radius:3px;background:#2563EB;flex-shrink:0"></span>
                    <span style="font-size:13px;font-weight:600;color:var(--gray-900)">Classe A</span>
                    <span class="badge badge-blue" style="margin-left:auto">${totalA} produtos</span>
                </div>
                <p style="font-size:12px;color:var(--gray-500);margin-left:20px">Responsáveis por 70% do valor — ${formatKz(valorA)}</p>
            </div>
            <div>
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
                    <span style="width:12px;height:12px;border-radius:3px;background:#F97316;flex-shrink:0"></span>
                    <span style="font-size:13px;font-weight:600;color:var(--gray-900)">Classe B</span>
                    <span class="badge badge-orange" style="margin-left:auto">${totalB} produtos</span>
                </div>
                <p style="font-size:12px;color:var(--gray-500);margin-left:20px">Responsáveis por 20% do valor — ${formatKz(valorB)}</p>
            </div>
            <div>
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
                    <span style="width:12px;height:12px;border-radius:3px;background:#9CA3AF;flex-shrink:0"></span>
                    <span style="font-size:13px;font-weight:600;color:var(--gray-900)">Classe C</span>
                    <span class="badge" style="background:var(--gray-100);color:var(--gray-500);margin-left:auto">${totalC} produtos</span>
                </div>
                <p style="font-size:12px;color:var(--gray-500);margin-left:20px">Responsáveis por 10% do valor — ${formatKz(valorC)}</p>
            </div>
        </div>
    `;
}

// --- Curva de Demanda ---
function renderDemanda(curva) {
    const ctx = document.getElementById('chartDemanda');
    if (!ctx) return;

    const dias    = Object.keys(curva).map(d => {
        const date = new Date(d);
        return date.toLocaleDateString('pt-AO', { day: '2-digit', month: '2-digit' });
    });
    const entradas = Object.values(curva).map(v => v.entradas);
    const saidas   = Object.values(curva).map(v => v.saidas);

    new Chart(ctx, {
        type: 'line',
        data: {
            labels: dias,
            datasets: [
                {
                    label: 'Entradas',
                    data: entradas,
                    borderColor: '#2563EB',
                    backgroundColor: 'rgba(37,99,235,.08)',
                    borderWidth: 2,
                    pointRadius: 2,
                    fill: true,
                    tension: 0.4
                },
                {
                    label: 'Saídas',
                    data: saidas,
                    borderColor: '#22C55E',
                    backgroundColor: 'rgba(34,197,94,.08)',
                    borderWidth: 2,
                    pointRadius: 2,
                    fill: true,
                    tension: 0.4
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'top',
                    labels: { font: { family: 'Geist', size: 11 }, usePointStyle: true, padding: 12 }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { font: { family: 'JetBrains Mono', size: 10 }, maxTicksLimit: 10 }
                },
                y: {
                    beginAtZero: true,
                    grid: { color: '#F3F4F6' },
                    ticks: { font: { family: 'JetBrains Mono', size: 10 } }
                }
            }
        }
    });
}

// --- Recomendações ---
function renderRecomendacoes(recomendacoes) {
    const list = document.getElementById('recomendacoesList');

    if (!recomendacoes || recomendacoes.length === 0) {
        list.innerHTML = '<p class="table-empty">Nenhuma recomendação activa.</p>';
        return;
    }

    const cores = {
        red:    { dot: 'var(--red-500)',    bg: 'var(--red-50)' },
        orange: { dot: 'var(--orange-500)', bg: '#FFF7ED' },
        blue:   { dot: 'var(--blue-600)',   bg: 'var(--blue-50)' },
        green:  { dot: 'var(--green-500)',  bg: '#F0FDF4' }
    };

    list.innerHTML = recomendacoes.map(r => {
        const cor = cores[r.cor] || cores.blue;
        return `
            <div class="alerta-item">
                <div class="alerta-dot" style="background:${cor.dot}"></div>
                <div class="alerta-texto">
                    <div class="alerta-titulo">${r.titulo}</div>
                    <div class="alerta-desc">${r.descricao}</div>
                </div>
                <span class="badge" style="background:${cor.bg};color:${cor.dot};flex-shrink:0">
                    ${r.total}
                </span>
            </div>
        `;
    }).join('');
}

// --- Produtos em Risco ---
function renderRisco(produtos) {
    const tbody = document.getElementById('riscoTableBody');

    if (!produtos || produtos.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="table-empty">Nenhum produto em risco imediato.</td></tr>`;
        return;
    }

    tbody.innerHTML = produtos.map(p => {
        const riscoBadge = p.cobertura_dias === 0
            ? '<span class="badge badge-red">Crítico</span>'
            : p.cobertura_dias <= 7
            ? '<span class="badge badge-red">Alto risco</span>'
            : '<span class="badge badge-orange">Médio risco</span>';

        return `
            <tr>
                <td>${p.nome}</td>
                <td class="mono">${p.ume}</td>
                <td class="mono">${p.quantidade_atual}</td>
                <td class="mono">${p.cobertura_dias} dias</td>
                <td class="mono">${p.demanda_diaria} un/dia</td>
                <td>${riscoBadge}</td>
            </tr>
        `;
    }).join('');
}

// --- Saúde por Categoria ---
function renderSaude(categorias) {
    const tbody = document.getElementById('saudeTableBody');

    if (!categorias || categorias.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="table-empty">Sem categorias para analisar.</td></tr>`;
        return;
    }

    tbody.innerHTML = categorias.map(c => {
        const situacaoBadge =
            c.situacao === 'Excelente' ? '<span class="badge badge-green">Excelente</span>' :
            c.situacao === 'Bom'       ? '<span class="badge" style="background:#EFF6FF;color:#2563EB">Bom</span>' :
            c.situacao === 'Atenção'   ? '<span class="badge badge-orange">Atenção</span>' :
                                         '<span class="badge badge-red">Crítico</span>';

        return `
            <tr>
                <td>${c.nome}</td>
                <td class="mono">${c.produtos}</td>
                <td class="mono">${c.cobertura_media}</td>
                <td class="mono">${c.nivel_servico}%</td>
                <td>${situacaoBadge}</td>
            </tr>
        `;
    }).join('');
}

// --- Inicia ---
init();
