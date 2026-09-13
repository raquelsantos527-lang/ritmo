// Service Worker para Ritmo - PWA
// IMPORTANTE: sempre que fizer deploy de mudanças em app.js/index.html/etc,
// mude o número da versão abaixo. Isso força todo mundo a baixar os arquivos novos.
const CACHE_VERSION = 'v79'; // <-- Mude este número a cada novo deploy
const CACHE_NAME = `ritmo-${CACHE_VERSION}`;

const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/firebase-config.js',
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

  // Qualquer coisa fora deste domínio (Firestore, Firebase Auth, gstatic,
  // Supabase...) passa direto, SEM interceptação. O Firestore em tempo real e
  // a renovação de token do Auth usam conexões longas/streaming: embrulhá-las
  // em respondWith() atrapalhava a conexão e derrubava a sessão.
  if (url.origin !== self.location.origin) return;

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

// Lembretes push: chegam do servidor (Supabase) mesmo com o app fechado.
// Sempre mostramos a notificação — iPhone e Chrome exigem isso para cada push.
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (e) {
    payload = { body: event.data ? event.data.text() : '' };
  }
  const title = payload.title || 'Ritmo';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || '',
      tag: payload.tag || undefined,
      renotify: Boolean(payload.tag),
      data: { url: payload.url || '/' }
    })
  );
});

// Tela que cada tipo de lembrete abre (pela etiqueta "ritmo-<id do lembrete>").
function deepLinkForTag(tag) {
  const id = String(tag || '').replace(/^ritmo-/, '');
  if (id.startsWith('weekly-review-')) return 'revisao-semanal';
  if (id.startsWith('month-portrait-')) return 'retrato';
  if (id.startsWith('studies-reviews-')) return 'revisoes';
  if (id.startsWith('fin-')) return 'financas';
  if (id.startsWith('beauty-')) return 'beleza';
  return '';
}

// Tocar na notificação abre (ou traz para frente) o Ritmo na tela certa.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const deepLink = deepLinkForTag(event.notification.tag);
  const base = (event.notification.data && event.notification.data.url) || '/';
  const target = new URL(deepLink ? base + '?abrir=' + deepLink : base, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const existing = windows.find((w) => w.url.startsWith(self.location.origin));
      if (existing) {
        if (deepLink) existing.postMessage({ type: 'OPEN_TARGET', target: deepLink });
        return existing.focus();
      }
      return self.clients.openWindow(target);
    })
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
