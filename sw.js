// Guarda os arquivos do app para abrir sem internet.
const VERSAO = 'expmnd-app-v21';
const ARQUIVOS = [
  './', './index.html', './manifest.webmanifest', './css/app.css', './css/agencia.css',
  './js/app.js', './js/db.js', './js/mapa.js', './js/gravacao.js', './js/itens.js', './js/radares.js', './dados/radares.json', './js/rota.js', './js/rotas.js', './js/entrega.js', './dados/rotas.json', './js/exportar.js', './js/ui.js', './js/sincronia.js', './js/config.js', './js/agencia.js', './js/conteudo.js', './vendor/supabase.js',
  './vendor/maplibre-gl.js', './vendor/maplibre-gl.css',
  './icons/logo.png', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('expmnd-app-') && k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  // rede primeiro (pega atualizações), cache se estiver sem internet
  e.respondWith(
    fetch(e.request).then((r) => {
      const copia = r.clone();
      caches.open(VERSAO).then((c) => c.put(e.request, copia));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});
