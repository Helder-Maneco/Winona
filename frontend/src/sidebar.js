// ==============================
// WINONA STOCK — SIDEBAR
// ==============================
import { API_URL } from './config.js';
import { getArmazemSelecionado, setArmazemSelecionado, limparArmazemSelecionado } from './loja-ativa.js';

const token = localStorage.getItem('token');
const utilizador = JSON.parse(localStorage.getItem('utilizador') || '{}');
if (!token) window.location.href = '/index.html';
if (utilizador.perfil === 'pendente') window.location.href = '/aguardando.html';
const paginaActual = window.location.pathname.split('/').pop();
const links = [
    {
        href: 'dashboard.html',
        label: 'Dashboard',
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>`
    },
    {
        href: 'produtos.html',
        label: 'Produtos',
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/></svg>`
    },
    {
        href: 'movimentacoes.html',
        label: 'Movimentações',
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20M2 12h20"/></svg>`
    },
    {
        href: 'alertas.html',
        label: 'Alertas',
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
    },
    {
        href: 'inteligencia.html',
        label: 'Inteligência',
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>`
    },
    {
        href: 'relatorio.html',
        label: 'Relatório',
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>`
    }
];
if (utilizador.perfil === 'admin' && !getArmazemSelecionado()) {
    links.splice(1, 0, {
        href: 'lojas.html',
        label: 'Lojas',
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/></svg>`
    });
}
const sidebar = document.getElementById('sidebar');
sidebar.innerHTML = `
    <div class="sidebar-logo">
        <svg width="32" height="32" viewBox="0 0 40 40" fill="none">
            <rect width="40" height="40" rx="10" fill="#2563EB"/>
            <path d="M10 28L20 12L30 28H10Z" fill="white" fill-opacity="0.9"/>
            <rect x="15" y="22" width="10" height="6" fill="#2563EB"/>
        </svg>
        <span>Winona Stock</span>
    </div>
    ${utilizador.perfil === 'admin' ? '<div class="sidebar-loja" id="sidebarLoja"></div>' : ''}
    <nav class="sidebar-nav">
        ${links.map(l => `
            <a href="/${l.href}" class="nav-item ${paginaActual === l.href ? 'active' : ''}">
                ${l.icon}
                ${l.label}
            </a>
        `).join('')}
    </nav>
    <div class="sidebar-footer">
        <div class="user-info">
            <div class="user-avatar" id="userAvatar">
                ${(utilizador.nome || 'U')[0].toUpperCase()}
            </div>
            <div class="user-details">
                <span class="user-name">${utilizador.nome || 'Utilizador'}</span>
                <span class="user-role">${utilizador.perfil || ''}</span>
            </div>
        </div>
        <button class="btn-logout" id="logoutBtn" title="Sair">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
        </button>
    </div>
`;
document.getElementById('logoutBtn').addEventListener('click', () => {
    localStorage.removeItem('token');
    localStorage.removeItem('utilizador');
    limparArmazemSelecionado();
    window.location.href = '/index.html';
});

// --- Admin: escolher que loja "abrir" (ou ver todas) ---
async function montarSeletorLoja() {
    const caixa = document.getElementById('sidebarLoja');
    if (!caixa) return;

    try {
        const res = await fetch(`${API_URL}/api/v1/armazens`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!res.ok) return;
        const lojas = await res.json();

        const aberta = getArmazemSelecionado();
        if (aberta && !lojas.some(l => l.id === aberta)) {
            // a loja que estava aberta já não existe
            limparArmazemSelecionado();
            window.location.reload();
            return;
        }

        const label = document.createElement('label');
        label.htmlFor = 'lojaSelect';
        label.textContent = 'A ver';

        const select = document.createElement('select');
        select.id = 'lojaSelect';
        select.add(new Option('Todas as lojas', ''));
        // Option usa textContent: o nome da loja nunca é interpretado como HTML
        lojas.forEach(l => select.add(new Option(l.nome, String(l.id))));
        select.value = aberta ? String(aberta) : '';

        caixa.classList.toggle('loja-aberta', Boolean(aberta));

        select.addEventListener('change', () => {
            if (select.value) setArmazemSelecionado(select.value);
            else limparArmazemSelecionado();
            window.location.reload();
        });

        caixa.append(label, select);
    } catch (erro) {
        console.error('Erro ao carregar lojas para o selector:', erro);
    }
}

montarSeletorLoja();
