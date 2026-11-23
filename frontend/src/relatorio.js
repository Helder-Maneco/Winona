// ==============================
// WINONA STOCK — RELATÓRIO GERAL
// ==============================

import { Chart, registerables } from 'chart.js';
Chart.register(...registerables);

import { headersLoja, getArmazemSelecionado } from './loja-ativa.js';
const API_URL = 'http://localhost:3000';
const token = localStorage.getItem('token');

if (!token) window.location.href = '/index.html';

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
    return Number(valor).toLocaleString('pt-AO', { style: 'currency', currency: 'AOA' }).replace(/\u00A0/g, ' ');
}

// --- Formata a linha de variação (seta + valor + cor) ---
function formatVariacao(valor, unidade = '%') {
    if (valor === null || valor === undefined) return '<span style="color:var(--gray-400)">Sem dados no período anterior</span>';

    const arredondado = Number(valor.toFixed(1));
    if (arredondado === 0) return '<span style="color:var(--gray-400)">= 0.0% vs período anterior</span>';

    const seta = arredondado > 0 ? '↑' : '↓';
    const cor = arredondado > 0 ? 'var(--green-500)' : 'var(--red-500)';
    return `<span style="color:${cor}">${seta} ${Math.abs(arredondado)}${unidade} vs período anterior</span>`;
}
async function init() {
    // "Desempenho por Loja" compara lojas entre si — só faz sentido para o
    // admin a ver todas as lojas. Gestor (e admin com uma loja aberta) não o vê.
    const utilizador = JSON.parse(localStorage.getItem('utilizador') || '{}');
    const verTodas = utilizador.perfil === 'admin' && !getArmazemSelecionado();
    if (!verTodas) {
        const cartaoLoja = document.getElementById('cardDesempenhoLoja');
        cartaoLoja?.classList.add('hidden');
        // sobram 2 cartões na grelha de 3 colunas: passa a 2 para não deixar buraco
        cartaoLoja?.parentElement?.classList.add('duas-colunas');
    }

    const data = await apiFetch('/api/v1/relatorios/geral');
    if (!data) return;

    renderMetricas(data.metricas);
    renderMatrizABC(data.distribuicao_abc);
    renderMatrizXYZ(data.matriz_xyz);
    renderCategoria(data.desempenho_categoria);
    renderTop5(data.top5_produtos);
}
function renderMetricas(m) {
    document.getElementById('mReceita').textContent = formatKz(m.receita_total.valor);
    document.getElementById('mReceitaVar').innerHTML = formatVariacao(m.receita_total.variacao_pct);

    document.getElementById('mCmv').textContent = formatKz(m.cmv.valor);
    document.getElementById('mCmvVar').innerHTML = formatVariacao(m.cmv.variacao_pct);

    document.getElementById('mMargemBruta').textContent = formatKz(m.margem_bruta.valor);
    document.getElementById('mMargemBrutaVar').innerHTML = formatVariacao(m.margem_bruta.variacao_pct);

    document.getElementById('mMargemPct').textContent = `${m.margem_bruta_pct.valor.toFixed(1)}%`;
    document.getElementById('mMargemPctVar').innerHTML = formatVariacao(m.margem_bruta_pct.variacao_pp, ' p.p.');

    document.getElementById('mGiro').textContent = `${m.giro_estoque.valor.toFixed(2)} vezes`;
    document.getElementById('mGiroVar').innerHTML = formatVariacao(m.giro_estoque.variacao_pp, ' p.p.');

    document.getElementById('mCobertura').textContent = `${m.cobertura_media.valor} dias`;
    document.getElementById('mCoberturaVar').innerHTML = formatVariacao(m.cobertura_media.variacao_dias, ' dias');

    document.getElementById('mRisco').textContent = m.itens_em_risco.valor;
}

function corABC(c) {
    return { A: '#F97316', B: '#EAB308', C: '#22C55E' }[c];
}
function corXYZDot(c) {
    return { X: '#2563EB', Y: '#EAB308', Z: '#7C3AED' }[c];
}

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
            <thead><tr><th>Classe</th><th>% Valor</th><th>Itens</th></tr></thead>
            <tbody>
                ${['A', 'B', 'C'].map(c => `
                    <tr>
                        <td><span class="matriz-legenda-dot" style="background:${corABC(c)}"></span> ${c}</td>
                        <td>${dist[c].percentual.toFixed(1)}%</td>
                        <td>${dist[c].itens}</td>
                    </tr>
                `).join('')}
                <tr class="total-row"><td>Total</td><td>100%</td><td>${total}</td></tr>
            </tbody>
        </table>
    `;
}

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
// --- Desempenho por Categoria ---
function renderCategoria(lista) {
    const el = document.getElementById('categoriaLista');
    if (!el) return;

    if (!lista || lista.length === 0) {
        el.innerHTML = `<p class="table-empty">Sem vendas no período.</p>`;
        return;
    }

    const cores = ['#2563EB', '#22C55E', '#F97316', '#EF4444', '#7C3AED', '#EAB308', '#94A3B8'];

    el.innerHTML = lista.map((c, i) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--gray-100)">
            <div style="display:flex;align-items:center;gap:8px">
                <span class="matriz-legenda-dot" style="background:${cores[i % cores.length]}"></span>
                <span style="font-size:13px">${c.nome}</span>
            </div>
            <div style="text-align:right">
                <div style="font-size:13px;font-weight:500">${c.percentual.toFixed(1)}%</div>
                <div style="font-size:11px;color:var(--gray-400)" class="mono">${formatKz(c.receita)}</div>
            </div>
        </div>
    `).join('');
}

// --- Top 5 produtos por receita ---
function badgeABC(c) {
    const cores = { A: 'badge-orange', B: '', C: 'badge-green' };
    return `<span class="badge ${cores[c] || 'badge-gray'}" ${c === 'B' ? 'style="background:#FEFCE8;color:#B45309"' : ''}>${c}</span>`;
}
function badgeXYZ(c) {
    const cores = { X: 'badge-green', Y: '', Z: 'badge-purple' };
    return `<span class="badge ${cores[c] || 'badge-gray'}" ${c === 'Y' ? 'style="background:#FEFCE8;color:#B45309"' : ''}>${c}</span>`;
}

function renderTop5(lista) {
    const tbody = document.getElementById('top5TableBody');
    if (!tbody) return;

    if (!lista || lista.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="table-empty">Sem vendas no período.</td></tr>`;
        return;
    }

    tbody.innerHTML = lista.map(p => `
        <tr>
            <td>${p.nome}<br><span style="color:var(--gray-400);font-size:11px">Ref ${p.ume}</span></td>
            <td class="mono">${formatKz(p.receita)}</td>
            <td class="mono">${p.percentual_receita.toFixed(1)}%</td>
            <td>${badgeABC(p.classe_abc)}</td>
            <td>${badgeXYZ(p.classe_xyz)}</td>
        </tr>
    `).join('');
}
init();
