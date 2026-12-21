// Service worker: guarda o app no aparelho para abrir sem internet.
// Ao publicar mudanças nos arquivos, aumente a VERSAO para os aparelhos baixarem a nova.
const VERSAO = 'repertorio-v12';
// Leitor de prints (cerca de 5 MB): baixado só no primeiro uso e mantido entre versões do app.
// Só mudar o número se os arquivos de /vendor/leitor mudarem.
const LEITOR = 'leitor-v1';
const ARQUIVOS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/vidro.css',
  './css/app.css',
  './js/app.js',
  './js/api.js',
  './js/cifra.js',
  './js/config.js',
  './js/favorito.js',
  './js/lista.js',
  './js/menus.js',
  './js/scanner.js',
  './js/tutorial.js',
  './js/util.js',
  './icons/favicon-64.png',
  './img/logo-shamah.webp',
  './img/logo-shamah-p.webp',
  './fonts/archivo-black.woff2',
  './fonts/outfit.woff2',
  './icons/icone-192.png',
  './icons/icone-512.png',
  './icons/icone-180.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((chaves) => Promise.all(chaves.filter((k) => k !== VERSAO && k !== LEITOR).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // Só cuida dos arquivos do próprio app; os dados do Supabase o app guarda sozinho.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((r) => {
          const copia = r.clone();
          caches.open(VERSAO).then((c) => c.put('./index.html', copia));
          return r;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  if (url.pathname.includes('/vendor/leitor/')) {
    e.respondWith(
      caches.open(LEITOR).then(async (c) => {
        const guardado = await c.match(req);
        if (guardado) return guardado;
        const r = await fetch(req);
        if (r.ok) await c.put(req, r.clone());
        return r;
      })
    );
    return;
  }

  // Com internet, busca a versão nova (para atualizações chegarem na hora).
  // Sem internet, ou se a rede demorar mais de 3 s (internet fraca), usa a guardada.
  const daRede = fetch(req, { cache: 'no-cache' }).then((r) => {
    if (r.ok) {
      const copia = r.clone();
      caches.open(VERSAO).then((c) => c.put(req, copia));
    }
    return r;
  });
  const doCache = () => caches.match(req).then((c) => c || daRede);
  const limite = new Promise((ok) => setTimeout(ok, 3000)).then(doCache);
  e.respondWith(Promise.race([daRede.catch(doCache), limite]));
});
