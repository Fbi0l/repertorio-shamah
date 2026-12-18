// Service worker: guarda o app no aparelho para abrir sem internet.
// Ao publicar mudanças nos arquivos, aumente a VERSAO para os aparelhos baixarem a nova.
const VERSAO = 'repertorio-v7';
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
  './js/menus.js',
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
      .then((chaves) => Promise.all(chaves.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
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
