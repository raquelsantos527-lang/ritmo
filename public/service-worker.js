// Service Worker para Ritmo - PWA
// IMPORTANTE: sempre que fizer deploy de mudanças em app.js/index.html/etc,
// mude o número da versão abaixo. Isso força todo mundo a baixar os arquivos novos.
const CACHE_VERSION = 'v146'; // <-- Mude este número a cada novo deploy
const CACHE_NAME = `ritmo-${CACHE_VERSION}`;
// Cache separado para o SDK do Firebase: não muda a cada deploy do app, só
// quando a versão do SDK (no index.html) mudar.
const FIREBASE_SDK_VERSION = '10.7.1';
const SDK_CACHE = `ritmo-firebase-sdk-${FIREBASE_SDK_VERSION}`;
const SDK_ASSETS = ['firebase-app.js', 'firebase-firestore.js', 'firebase-auth.js']
  .map((file) => `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/${file}`);

const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/firebase-config.js',
  '/manifest.json',
  '/fonts/WorkSans.woff2',
  '/fonts/SourceSerif.woff2',
  '/img/area-hoje.svg',
  '/img/area-painel.svg',
  '/img/area-proximos.svg',
  '/img/area-calendario.svg',
  '/img/area-financas.svg',
  '/img/area-estudos.svg',
  '/img/area-beleza.svg',
  '/img/area-senhas.svg'
];

// Instalar service worker
self.addEventListener('install', (event) => {
  console.log('🔧 Service Worker instalado:', CACHE_NAME);
  event.waitUntil(
    Promise.all([
      caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE)),
      // Se o gstatic falhar agora, o SDK é guardado no primeiro carregamento.
      caches.open(SDK_CACHE).then((cache) => cache.addAll(SDK_ASSETS)).catch(() => {})
    ])
  );
  self.skipWaiting(); // ativa a nova versão imediatamente
});

// Ativar service worker: apaga QUALQUER cache que não seja da versão atual
self.addEventListener('activate', (event) => {
  console.log('✅ Service Worker ativado:', CACHE_NAME);
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME && name !== SDK_CACHE)
          .map((name) => {
            console.log('🗑️ Removendo cache antigo:', name);
            return caches.delete(name);
          })
      );
    }).then(() => self.clients.claim())
  );
});

// Interceptar requisições
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== 'GET') return;

  // SDK do Firebase (arquivos versionados e imutáveis no gstatic): guardado no
  // cache para o app conseguir abrir sem internet.
  if (url.origin === 'https://www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    event.respondWith(
      caches.open(SDK_CACHE).then((cache) =>
        cache.match(request).then((hit) => hit || fetch(request).then((response) => {
          if (response && response.ok) cache.put(request, response.clone());
          return response;
        }))
      )
    );
    return;
  }

  // Qualquer coisa fora deste domínio (Firestore, Firebase Auth, gstatic,
  // Supabase...) passa direto, SEM interceptação. O Firestore em tempo real e
  // a renovação de token do Auth usam conexões longas/streaming: embrulhá-las
  // em respondWith() atrapalhava a conexão e derrubava a sessão.
  if (url.origin !== self.location.origin) return;

  // Arquivos do próprio app (HTML/JS/CSS): rede primeiro, cache só como
  // reserva se estiver offline. Isso garante que deploys novos sejam
  // sempre carregados quando há internet.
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

  if (id.startsWith('exam-')) return 'provas';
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

console.log('🚀 Service Worker carregado:', CACHE_NAME);
