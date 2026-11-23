// ==============================
// WINONA STOCK — LOJAS (admin)
// ==============================

import { API_URL } from './config.js';
import { setArmazemSelecionado } from './loja-ativa.js';

// --- Auth guard ---
const token = localStorage.getItem('token');
const utilizador = JSON.parse(localStorage.getItem('utilizador') || '{}');

if (!token) window.location.href = '/index.html';
if (utilizador.perfil !== 'admin') window.location.href = '/dashboard.html';

// --- Estado ---
let lojas = [];
let pendentes = [];
let editandoId = null;

// --- Helper fetch ---
async function apiFetch(path, options = {}) {
    const res = await fetch(`${API_URL}${path}`, {
        ...options,
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
            ...options.headers
        }
    });

    if (res.status === 401) {
        localStorage.removeItem('token');
        localStorage.removeItem('utilizador');
        window.location.href = '/index.html';
        return null;
    }

    const dados = await res.json();
    if (!res.ok) throw new Error(dados.error || 'Erro no pedido');
    return dados;
}

// --- Carregar lojas ---
async function carregarLojas() {
    const tbody = document.getElementById('lojasTableBody');
    try {
        lojas = await apiFetch('/api/v1/armazens') || [];
        renderLojas();
    } catch (err) {
        tbody.innerHTML = `<tr><td colspan="6" class="table-empty">Erro ao carregar lojas.</td></tr>`;
        console.error(err);
    }
}

function renderLojas() {
    const tbody = document.getElementById('lojasTableBody');

    if (lojas.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="table-empty">Nenhuma loja criada ainda.</td></tr>`;
        return;
    }

    tbody.innerHTML = lojas.map(loja => `
        <tr>
            <td>${loja.nome}</td>
            <td>${loja.tipo_loja || '—'}</td>
            <td>${loja.endereco || loja.localizacao || '—'}</td>
            <td>${loja.gestor_nome ? `${loja.gestor_nome} <span class="text-muted">(${loja.gestor_email})</span>` : '<span class="text-muted">sem gestor</span>'}</td>
            <td>${loja.total_produtos ?? 0}</td>
            <td>
                <button class="btn-link" data-abrir="${loja.id}">Abrir</button>
                <button class="btn-link" data-editar="${loja.id}">Editar</button>
            </td>
        </tr>
    `).join('');

    // "Abrir" = entrar na loja: o admin passa a ver e alterar os dados dessa loja
    tbody.querySelectorAll('[data-abrir]').forEach(btn => {
        btn.addEventListener('click', () => {
            setArmazemSelecionado(btn.dataset.abrir);
            window.location.href = '/dashboard.html';
        });
    });

    tbody.querySelectorAll('[data-editar]').forEach(btn => {
        btn.addEventListener('click', () => abrirModalEdicao(Number(btn.dataset.editar)));
    });
}

// --- Carregar utilizadores pendentes (para o dropdown) ---
async function carregarPendentes(gestorActualId = null, gestorActualNome = null) {
    const select = document.getElementById('fGestor');

    try {
        pendentes = await apiFetch('/api/v1/usuarios/pendentes') || [];
    } catch (err) {
        pendentes = [];
        console.error(err);
    }

    select.innerHTML = '<option value="">— nenhum —</option>';

    // Se estamos a editar uma loja que já tem gestor, mantém a opção dele
    // no topo (não está em "pendentes" porque já é 'gestor', não 'pendente').
    if (gestorActualId) {
        const opt = document.createElement('option');
        opt.value = gestorActualId;
        opt.textContent = `${gestorActualNome} (actual)`;
        opt.selected = true;
        select.appendChild(opt);
    }

    pendentes.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = `${p.nome} (${p.email})`;
        select.appendChild(opt);
    });

    document.getElementById('fGestorHint').textContent = pendentes.length === 0
        ? 'Não há utilizadores pendentes de momento.'
        : '';
}

// --- Modal ---
const modalOverlay = document.getElementById('modalOverlay');
const modalTitle = document.getElementById('modalTitle');
const form = document.getElementById('lojaForm');
const formError = document.getElementById('formError');

function abrirModal(titulo) {
    modalTitle.textContent = titulo;
    formError.classList.add('hidden');
    modalOverlay.classList.remove('hidden');
}

function fecharModal() {
    modalOverlay.classList.add('hidden');
    form.reset();
    editandoId = null;
}

async function abrirModalNovaLoja() {
    editandoId = null;
    form.reset();
    document.getElementById('lojaId').value = '';
    await carregarPendentes();
    abrirModal('Nova Loja');
}

async function abrirModalEdicao(id) {
    const loja = lojas.find(l => l.id === id);
    if (!loja) return;

    editandoId = id;
    document.getElementById('lojaId').value = loja.id;
    document.getElementById('fNome').value = loja.nome || '';
    document.getElementById('fTipoLoja').value = loja.tipo_loja || '';
    document.getElementById('fNif').value = loja.nif || '';
    document.getElementById('fNomeDono').value = loja.nome_dono || '';
    document.getElementById('fLocalizacao').value = loja.localizacao || '';
    document.getElementById('fEndereco').value = loja.endereco || '';

    await carregarPendentes(loja.gestor_id, loja.gestor_nome);

    abrirModal('Editar Loja');
}

document.getElementById('btnNovaLoja').addEventListener('click', abrirModalNovaLoja);
document.getElementById('btnCancelar').addEventListener('click', fecharModal);
document.getElementById('modalClose').addEventListener('click', fecharModal);
modalOverlay.addEventListener('click', (e) => {
    if (e.target === modalOverlay) fecharModal();
});

// --- Submeter formulário ---
form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError.classList.add('hidden');

    const nome = document.getElementById('fNome').value.trim();
    if (!nome) {
        formError.textContent = 'Nome é obrigatório.';
        formError.classList.remove('hidden');
        return;
    }

    const gestorSelecionado = document.getElementById('fGestor').value;

    const payload = {
        nome,
        tipo_loja: document.getElementById('fTipoLoja').value.trim() || null,
        nif: document.getElementById('fNif').value.trim() || null,
        nome_dono: document.getElementById('fNomeDono').value.trim() || null,
        localizacao: document.getElementById('fLocalizacao').value.trim() || null,
        endereco: document.getElementById('fEndereco').value.trim() || null,
    };

    try {
        if (editandoId) {
            // Só manda gestor_id se o utilizador mexeu no dropdown
            // (comparado com o gestor actual da loja) — evita reatribuir
            // sem querer sempre que se edita só o nome/endereço.
            const loja = lojas.find(l => l.id === editandoId);
            const gestorAnteriorId = loja.gestor_id ? String(loja.gestor_id) : '';
            if (gestorSelecionado !== gestorAnteriorId) {
                payload.gestor_id = gestorSelecionado ? Number(gestorSelecionado) : null;
            }

            await apiFetch(`/api/v1/armazens/${editandoId}`, {
                method: 'PUT',
                body: JSON.stringify(payload)
            });
        } else {
            if (gestorSelecionado) payload.gestor_id = Number(gestorSelecionado);

            await apiFetch('/api/v1/armazens', {
                method: 'POST',
                body: JSON.stringify(payload)
            });
        }

        fecharModal();
        await carregarLojas();

    } catch (err) {
        formError.textContent = err.message || 'Erro ao guardar a loja.';
        formError.classList.remove('hidden');
    }
});

carregarLojas();
