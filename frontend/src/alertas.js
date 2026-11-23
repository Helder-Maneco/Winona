// ==============================
// WINONA STOCK — ALERTAS
// ==============================

import { headersLoja } from './loja-ativa.js';
const API_URL = 'http://localhost:3000';
const token = localStorage.getItem('token');
const utilizador = JSON.parse(localStorage.getItem('utilizador') || '{}');

if (!token) {
    window.location.href = '/index.html';
}

async function apiFetch(path, options = {}) {
    try {
        const res = await fetch(`${API_URL}${path}`, {
            ...options,
            headers: {
                'Authorization': `Bearer ${token}`, ...headersLoja(),
                'Content-Type': 'application/json',
                ...options.headers
            }
        });

        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        
        if (res.status === 401) {
            localStorage.removeItem('token');
            localStorage.removeItem('utilizador');
            window.location.href = '/index.html';
            return null;
        }

        return await res.json();
    } catch (error) {
        console.error('Erro na fetch:', error);
        return null;
    }
}

let todosAlertas = {};

async function carregarAlertas() {
    const [stock, validade, semMov] = await Promise.all([
        apiFetch('/api/v1/produtos/alertas'),
        apiFetch('/api/v1/movimentacoes/alertas/validade'),
        apiFetch('/api/v1/movimentacoes/alertas/sem-movimentacao')
    ]);

    // Métricas de stock
    const totalRupturasEl = document.getElementById('totalRupturas');
    const totalBaixoEl = document.getElementById('totalBaixo');
    const totalExcessoEl = document.getElementById('totalExcesso');
    
    if (totalRupturasEl) totalRupturasEl.textContent = stock?.filter(a => a.tipo_alerta === 'ruptura').length || 0;
    if (totalBaixoEl) totalBaixoEl.textContent = stock?.filter(a => a.tipo_alerta === 'estoque_baixo').length || 0;
    if (totalExcessoEl) totalExcessoEl.textContent = stock?.filter(a => a.tipo_alerta === 'capital_imobilizado' || a.tipo_alerta === 'excesso_critico').length || 0;

    // Métricas de validade e movimentação
    const totalValidadeEl = document.getElementById('totalValidade');
    const totalSemMovEl = document.getElementById('totalSemMov');
    
    if (totalValidadeEl) totalValidadeEl.textContent = Array.isArray(validade) ? validade.length : 0;
    if (totalSemMovEl) totalSemMovEl.textContent = Array.isArray(semMov) ? semMov.length : 0;

    // Guarda para filtro
    todosAlertas = { 
        stock: Array.isArray(stock) ? stock : [], 
        validade: Array.isArray(validade) ? validade : [], 
        semMov: Array.isArray(semMov) ? semMov : [] 
    };

    renderSecaoStock(todosAlertas.stock);
    renderSecaoValidade(todosAlertas.validade);
    renderSecaoSemMov(todosAlertas.semMov);
}

function renderSecaoStock(alertas) {
    const tbody = document.getElementById('stockTableBody');
    
    if (!tbody) {
        console.error('stockTableBody não encontrado!');
        return;
    }

    if (alertas.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="table-empty">Nenhum alerta de stock.</td></tr>`;
        return;
    }

    tbody.innerHTML = alertas.map(a => {
        const badge = a.tipo_alerta === 'ruptura'
            ? '<span class="badge badge-red">Ruptura</span>'
            : a.tipo_alerta === 'estoque_baixo'
            ? '<span class="badge badge-orange">Stock Baixo</span>'
            : a.tipo_alerta === 'excesso_critico'
            ? '<span class="badge badge-red">Excesso Crítico</span>'
            : '<span class="badge badge-orange">Capital Imobilizado</span>';

        return `
            <tr>
                <td>${a.nome}</td>
                <td class="mono">${a.ume}</td>
                <td class="mono">${a.quantidade_atual}</td>
                <td class="mono">${a.estoque_minimo}</td>
                <td>${badge}</td>
                <td><a href="/movimentacoes.html" class="btn-link" style="font-size:12px">Registar entrada →</a></td>
            </tr>
        `;
    }).join('');
}

function renderSecaoValidade(alertas) {
    const tbody = document.getElementById('validadeTableBody');
    
    if (!tbody) {
        console.error('validadeTableBody não encontrado!');
        return;
    }

    if (alertas.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="table-empty">Nenhum produto a vencer nos próximos 60 dias.</td></tr>`;
        return;
    }

    tbody.innerHTML = alertas.map(a => {
        const dataValidade = new Date(a.data_validade).toLocaleDateString('pt-AO', {
            day: '2-digit', month: '2-digit', year: 'numeric'
        });

        const badge = a.status_validade === 'vencido'
            ? '<span class="badge badge-red">Vencido</span>'
            : '<span class="badge badge-orange">A vencer</span>';

        const diasRestantes = a.status_validade === 'vencido'
            ? `<span style="color:var(--red-500)">${Math.abs(a.dias_restantes)} dias atrás</span>`
            : `<span style="color:var(--orange-500)">${a.dias_restantes} dias</span>`;

        return `
            <tr>
                <td>${a.nome}</td>
                <td class="mono">${a.ume}</td>
                <td class="mono">${dataValidade}</td>
                <td>${diasRestantes}</td>
                <td>${badge}</td>
            </tr>
        `;
    }).join('');
}

function renderSecaoSemMov(alertas) {
    const tbody = document.getElementById('semMovTableBody');
    
    if (!tbody) {
        console.error('semMovTableBody não encontrado!');
        return;
    }

    if (alertas.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="table-empty">Todos os produtos têm movimentação recente.</td></tr>`;
        return;
    }

    tbody.innerHTML = alertas.map(a => {
        const ultimaMov = a.ultima_movimentacao
            ? new Date(a.ultima_movimentacao).toLocaleDateString('pt-AO', {
                day: '2-digit', month: '2-digit', year: 'numeric'
              })
            : 'Nunca';

        const preco = a.preco_venda
            ? Number(a.preco_venda).toLocaleString('pt-AO', { style: 'currency', currency: 'AOA' })
            : '—';

        return `
            <tr>
                <td>${a.nome}</td>
                <td class="mono">${a.ume}</td>
                <td class="mono">${a.quantidade_atual}</td>
                <td class="mono">${ultimaMov}</td>
                <td class="mono">${preco}</td>
            </tr>
        `;
    }).join('');
}

// --- Inicialização Protegida ---
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', carregarAlertas);
} else {
    carregarAlertas();
}
