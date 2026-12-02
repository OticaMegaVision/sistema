// ═══════════════════════════════════════════════════════════════════════
//  sw.js — Service Worker do ÓticaMegaVision Pro
//  Funções:
//   1) Guarda a "casca" do sistema (a página) no aparelho, para abrir
//      mesmo sem internet. Com internet, sempre busca a versão nova.
//   2) Guarda no aparelho as bibliotecas de visual e de PDF (CDN).
//   3) Background Sync: sincroniza sozinho quando a internet volta.
//  NUNCA guarda nem intercepta: nuvem (Supabase, Appwrite, Google Drive,
//  OneDrive, Microsoft, WhatsApp) nem requisições que não sejam GET.
//  Os dados continuam no IndexedDB do aparelho (não passam por aqui).
// ═══════════════════════════════════════════════════════════════════════

const VERSAO = 'v021220261648';                       // troque ao publicar (ou use o carimbo)
const CACHE_CASCA = 'omv-casca-' + VERSAO;
const CACHE_CDN   = 'omv-cdn-' + VERSAO;
const TEMPO_REDE_MS = 4000;                // sem resposta em 4 s → usa a cópia
const HOSTS_CDN = ['cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
    // Ativa sozinho: a nova versão entra logo; o app recarrega com aviso de atualização.
    self.skipWaiting();
    // Tenta guardar a casca já na instalação; se estiver offline, guarda na primeira abertura.
    event.waitUntil(
        caches.open(CACHE_CASCA)
            .then((c) => c.add(self.registration.scope))
            .catch(() => {})
    );
});

// O app envia SKIP_WAITING quando o usuário toca em "Atualizar"
self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const nomes = await caches.keys();
        await Promise.all(nomes
            .filter((n) => (n.startsWith('omv-casca-') && n !== CACHE_CASCA) ||
                           (n.startsWith('omv-cdn-') && n !== CACHE_CDN))
            .map((n) => caches.delete(n)));
        await self.clients.claim();
    })());
});

function comTempo(promessa, ms) {
    return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('tempo esgotado')), ms);
        promessa.then((r) => { clearTimeout(t); resolve(r); }, (e) => { clearTimeout(t); reject(e); });
    });
}

// Página do sistema: com internet, busca a versão nova e guarda; sem internet, usa a guardada.
async function paginaRedePrimeiro(req) {
    const cache = await caches.open(CACHE_CASCA);
    const chave = self.registration.scope;
    try {
        const res = await comTempo(fetch(req), TEMPO_REDE_MS);
        if (res && res.ok && res.type === 'basic') {
            cache.put(chave, res.clone()).catch(() => {});
        }
        return res;
    } catch (e) {
        const guardada = await cache.match(chave, { ignoreSearch: true });
        if (guardada) return guardada;
        return new Response(
            '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
            '<body style="font-family:sans-serif;background:#1e1e2e;color:#fff;text-align:center;padding:40px">' +
            '<h2>ÓticaMegaVision Pro</h2><p>Sem internet e ainda não há uma cópia do sistema neste aparelho.</p>' +
            '<p>Conecte à internet e abra o sistema uma vez. Depois ele funciona sem internet.</p></body>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
    }
}

// Bibliotecas de visual/PDF: usa a guardada na hora e atualiza em segundo plano.
async function cdnRapido(req) {
    const cache = await caches.open(CACHE_CDN);
    const guardada = await cache.match(req);
    const rede = fetch(req).then((res) => {
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(() => {});
        return res;
    }).catch(() => null);
    return guardada || (await rede) || Response.error();
}

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;                 // POST/PUT/DELETE: nunca tocar
    const url = new URL(req.url);

    // Página do próprio sistema (navegação) → rede primeiro, cópia se não houver rede
    if (req.mode === 'navigate' && url.origin === self.location.origin) {
        event.respondWith(paginaRedePrimeiro(req));
        return;
    }
    // Bibliotecas externas de visual/PDF
    if (HOSTS_CDN.includes(url.host)) {
        event.respondWith(cdnRapido(req));
        return;
    }
    // Todo o resto (nuvem, APIs, WhatsApp, imagens do sistema): não intercepta
});

// ── Background Sync ───────────────────────────────────────────────────
self.addEventListener('sync', (event) => {
    if (event.tag === 'sync-data') {
        event.waitUntil(
            self.clients.matchAll({ includeUncontrolled: true }).then((clientList) => {
                clientList.forEach((client) => client.postMessage({ type: 'BACKGROUND_SYNC' }));
            })
        );
    }
});
