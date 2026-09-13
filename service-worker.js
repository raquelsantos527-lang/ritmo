// Service Worker para Ritmo - PWA
// IMPORTANTE: sempre que fizer deploy de mudanÃ§as em app.js/index.html/etc,
// mude o nÃºmero da versÃ£o abaixo. Isso forÃ§a todo mundo a baixar os arquivos novos.
const CACHE_VERSION = 'v14'; // <-- Mude este nÃºmero a cada novo deploy
const CACHE_NAME = `ritmo-${CACHE_VERSION}`;

const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/supabase-config.js',
  '/imported-data.js',
  '/manifest.json',
  '/fonts/DMSans.woff2',
  '/fonts/Fraunces.woff2'
];

// Instalar service worker
self.addEventListener('install', (event) => {
  console.log('ðŸ”§ Service Worker instalado:', CACHE_NAME);
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    })
  );
  self.skipWaiting(); // ativa a nova versÃ£o imediatamente
});

// Ativar service worker: apaga QUALQUER cache que nÃ£o seja da versÃ£o atual
self.addEventListener('activate', (event) => {
  console.log('âœ… Service Worker ativado:', CACHE_NAME);
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => {
            console.log('ðŸ—‘ï¸ Removendo cache antigo:', name);
            return caches.delete(name);
          })
      );
    }).then(() => self.clients.claim())
  );
});

// Interceptar requisiÃ§Ãµes
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== 'GET') return;

  // APIs externas (Supabase/Realtime, etc.): sempre tenta a rede primeiro
  if (url.hostname.includes('supabase') || url.hostname.includes('firebase') || url.hostname.includes('google') || url.hostname.includes('firestore')) {
    event.respondWith(
      fetch(request).catch(() => caches.match(request))
    );
    return;
  }

  // Arquivos do prÃ³prio app (HTML/JS/CSS): rede primeiro, cache sÃ³ como
  // reserva se estiver offline. Isso garante que deploys novos sejam
  // sempre carregados quando hÃ¡ internet.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, responseClone));
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match('/index.html')))
  );
});

// Sincronizar dados quando voltar online
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-tasks') {
    event.waitUntil(
      self.clients.matchAll().then((clients) => {
        clients.forEach((client) => client.postMessage({ type: 'SYNC_TASKS' }));
      })
    );
  }
});

console.log('ðŸš€ Service Worker carregado:', CACHE_NAME);


