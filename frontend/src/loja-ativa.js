// ==============================
// WINONA STOCK — LOJA ABERTA (só admin)
// ==============================
// O admin pode "abrir" a loja de um gestor e trabalhar lá dentro. A escolha
// fica guardada aqui, e cada pedido à API leva o id no header X-Armazem-Id.
// O backend só obedece a este header se o utilizador for admin — para
// gestor/operador é ignorado, por isso não dá para usar isto para espreitar
// outras lojas.

const CHAVE = 'armazemSelecionado';

function IsAdmin() {
    const utilizador = JSON.parse(localStorage.getItem('utilizador') || '{}');
    return utilizador.perfil === 'admin';
}

// id da loja aberta, ou null (= admin a ver todas as lojas / não é admin)
export function getArmazemSelecionado() {
    if (!IsAdmin()) return null;
    const id = Number(localStorage.getItem(CHAVE));
    return Number.isInteger(id) && id > 0 ? id : null;
}

export function setArmazemSelecionado(id) {
    localStorage.setItem(CHAVE, String(id));
}

export function limparArmazemSelecionado() {
    localStorage.removeItem(CHAVE);
}

// Para espalhar nos headers de cada fetch: headers: { ...headersLoja() }
export function headersLoja() {
    const id = getArmazemSelecionado();
    return id ? { 'X-Armazem-Id': String(id) } : {};
}
