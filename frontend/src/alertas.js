// ==============================
// WINONA STOCK — ALERTAS
// ==============================

const API_URL = 'http://localhost:3000';

const token = localStorage.getItem('token');
const utilizador = JSON.parse(localStorage.getItem('utilizador') || '{}');

if (!token) window.location.href = '/index.html';

document.getElementById('userName').textContent = utilizador.nome || 'Utilizador';
document.getElementById('userRole').textContent = utilizador.perfil || '';
document.getElementById('userAvatar').textContent = (utilizador.nome || 'U')[0].toUpperCase();

document.getElementById('logoutBtn').addEventListener('click', () => {
    localStorage.removeItem('token');
    localStorage.removeItem('utilizador');
    window.location.href = '/index.html';
});

async function apiFetch(path) {
    const res = await fetch(`${API_URL}${path}`, {
        headers: { 'Authorization': `Bearer ${token}` }
    });
    if (res.status === 401) {
        localStorage.removeItem('token');
        window.location.href = '/index.html';
        return null;
    }
    return res.json();
}

let todosAlertas = [];

async function carregarAlertas() {
    const tbody = document.getElementById('alertasTableBody');
    tbody.innerHTML = `<tr><td colspan="7" class="table-empty">A carregar...</td></tr>`;

    todosAlertas = await apiFetch('/api/v1/produtos/alertas') || [];

    document.getElementById('totalRupturas').textContent =
        todosAlertas.filter(a => a.tipo_alerta === 'ruptura').length;
    document.getElementById('totalBaixo').textContent =
        todosAlertas.filter(a => a.tipo_alerta === 'estoque_baixo').length;
    document.getElementById('totalExcesso').textContent =
        todosAlertas.filter(a => a.tipo_alerta === 'excesso').length;

    renderTabela(todosAlertas);
}

function renderTabela(alertas) {
    const tbody = document.getElementById('alertasTableBody');

    if (alertas.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="table-empty">Nenhum alerta activo. Estoque em ordem.</td></tr>`;
        return;
    }

    tbody.innerHTML = alertas.map(a => {
        const badge = a.tipo_alerta === 'ruptura'
            ? '<span class="badge badge-red">Ruptura</span>'
            : a.tipo_alerta === 'estoque_baixo'
            ? '<span class="badge badge-orange">Stock Baixo</span>'
            : '<span class="badge badge-green">Excesso</span>';

        return `
            <tr>
                <td>${a.nome}</td>
                <td class="mono">${a.ume}</td>
                <td class="mono">${a.quantidade_atual}</td>
                <td class="mono">${a.estoque_minimo}</td>
                <td class="mono">${a.estoque_maximo}</td>
                <td>${badge}</td>
                <td>
                    <a href="/movimentacoes.html" class="btn-link" style="font-size:12px">
                        Registar entrada →
                    </a>
                </td>
            </tr>
        `;
    }).join('');
}

document.getElementById('filterTipo').addEventListener('change', (e) => {
    const tipo = e.target.value;
    const filtrados = tipo
        ? todosAlertas.filter(a => a.tipo_alerta === tipo)
        : todosAlertas;
    renderTabela(filtrados);
});

carregarAlertas();
