// ==============================
// WINONA STOCK — TELA DE CARREGAMENTO ENTRE PÁGINAS
// ==============================
// Script CLÁSSICO (não é module) e fica em /public, para correr logo no
// <head>, antes da primeira pintura. Assim a página nova já nasce coberta
// pelo overlay e não há "piscar" de conteúdo.
//
// Uso:
//   Transicao.ir('/dashboard.html')   → fade-in, navega
//   Transicao.recarregar()            → fade-in, recarrega a página actual
//   Transicao.mostrar() / .esconder() → controlo manual
//
// Os cliques em <a> internos são interceptados automaticamente, por isso
// as abas da sidebar funcionam sem mexer no sidebar.js.

(() => {
    'use strict';

    const CHAVE = 'winona:transicao';   // flag em sessionStorage: "vim de uma transição"
    const CLASSE = 'a-carregar';        // classe no <html> que mostra o overlay (ver CSS)
    const FADE_MS = 250;                // tem de bater com o transition do CSS
    const MIN_MS = 350;                 // tempo mínimo que o overlay fica visível ao chegar
    const LIMITE_MS = 8000;             // segurança: nunca deixar o overlay preso

    const html = document.documentElement;
    const reduzMovimento = window.matchMedia(
        '(prefers-reduced-motion: reduce)'
    ).matches;
    const atrasoSaida = reduzMovimento ? 0 : FADE_MS;

    const lerFlag = () => {
        try { return sessionStorage.getItem(CHAVE) === '1'; } catch { return false; }
    };
    const porFlag = () => {
        try { sessionStorage.setItem(CHAVE, '1'); } catch { /* modo privado, etc. */ }
    };
    const limparFlag = () => {
        try { sessionStorage.removeItem(CHAVE); } catch { /* ignora */ }
    };

    const mostrar = () => html.classList.add(CLASSE);
    const esconder = () => html.classList.remove(CLASSE);

    // --- Saída: fade-in do overlay e só depois muda de página ---
    const sair = (accao) => {
        porFlag();
        mostrar();
        setTimeout(accao, atrasoSaida);
        // Se a navegação falhar/for cancelada, esta página continua viva
        // e o timer abaixo liberta o utilizador. Se navegar, morre com a página.
        setTimeout(() => {
            limparFlag();
            esconder();
        }, LIMITE_MS);
    };

    const ir = (url) => sair(() => { window.location.href = url; });
    const recarregar = () => sair(() => { window.location.reload(); });

    // --- Chegada: se viemos de uma transição, o overlay já está visível ---
    if (lerFlag()) {
        limparFlag();
        mostrar(); // síncrono, antes da primeira pintura (estamos no <head>)

        const inicio = Date.now();
        const escondeQuandoPronto = () => {
            const falta = Math.max(0, MIN_MS - (Date.now() - inicio));
            setTimeout(esconder, falta);
        };

        if (document.readyState === 'complete') escondeQuandoPronto();
        else window.addEventListener('load', escondeQuandoPronto);

        setTimeout(esconder, LIMITE_MS); // segurança
    }

    // Botão "voltar" do browser: a página pode vir da cache (bfcache)
    // com o overlay ainda ligado.
    window.addEventListener('pageshow', (e) => {
        if (e.persisted) {
            limparFlag();
            esconder();
        }
    });

    // --- Interceptar links internos ---
    document.addEventListener('click', (e) => {
        if (e.defaultPrevented || e.button !== 0) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

        const a = e.target.closest?.('a');
        if (!a || !a.href) return;
        if (a.target && a.target !== '_self') return;
        if (a.hasAttribute('download')) return;

        const destino = new URL(a.href, window.location.href);
        if (destino.origin !== window.location.origin) return;
        // mesma página (clicar na aba activa, âncoras #): não recarrega, não mostra overlay
        if (destino.pathname === window.location.pathname &&
            destino.search === window.location.search) return;

        e.preventDefault();
        ir(destino.href);
    });

    window.Transicao = { ir, recarregar, mostrar, esconder };
})();
