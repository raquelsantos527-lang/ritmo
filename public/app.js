// Arquivo gerado por scripts/build-app.js a partir de src/app/. Não edite aqui: edite src/app/ e rode `npm run build`.
const STORAGE_KEY = "ritmo-tasks-v2";
const FINANCE_CATEGORIES = ["Mercado", "Alimentação fora", "Transporte", "Casa", "Saúde", "Beleza", "Lazer", "Compras", "Educação", "Outros"];
const BUDGET_THRESHOLDS = [80, 100];
const DEBT_KINDS = ["Cartão de crédito", "Empréstimo", "Financiamento", "Cheque especial", "Parcelamento", "Pessoa conhecida", "Outro"];
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const makeId = () => globalThis.crypto?.randomUUID?.() || ("ritmo-" + Date.now() + "-" + Math.random().toString(16).slice(2));
// Data local (não UTC): toISOString() dava o dia anterior em fusos a leste de Greenwich.
const toIsoDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const today = () => toIsoDate(new Date());
const inDays = (amount) => {
  const value = new Date();
  value.setDate(value.getDate() + amount);
  return toIsoDate(value);
};
const DEFAULT_BUCKETS = [
  { name: "Amanhã", icon: "🌅" },
  { name: "Depois de Amanhã", icon: "🗓️" },
  { name: "Aguardando", icon: "⏳" },
  { name: "Revisão", icon: "🔄" },
  { name: "Mente e Corpo", icon: "🌿" },
  { name: "Referências", icon: "🔖" },
  { name: "Provas", icon: "🎯" },
  { name: "Casa", icon: "🏠" },
  { name: "Maisa", icon: "👤" },
  { name: "Milena", icon: "👤" },
  { name: "Feito!", icon: "✅", fixed: true }
];

const BUCKETS_STORAGE_KEY = "ritmo-custom-buckets-v2";

// Corrige nomes que sofreram dupla codificação UTF-8 (ex: "Amanhã" -> "Amanhã")
// e ícones inválidos/corrompidos, restaurando um valor padrão seguro.
function fixDoubleEncoded(str) {
  if (typeof str !== "string" || !str) return str;
  try {
    const reEncoded = decodeURIComponent(escape(str));
    // Se o resultado contém apenas caracteres válidos de texto/emoji, usar o corrigido
    if (reEncoded && reEncoded !== str && /^[\s\S]*$/.test(reEncoded)) {
      return reEncoded;
    }
  } catch {}
  return str;
}

function sanitizeBuckets(arr) {
  if (!Array.isArray(arr)) return arr;
  return arr
    .map((b) => {
      if (!b || typeof b !== "object") return b;
      let name = typeof b.name === "string" ? fixDoubleEncoded(b.name) : b.name;
      if (typeof name === "string") name = name.trim();
      let icon = typeof b.icon === "string" ? b.icon : "";
      // Ícones quebrados/enormes (resultado de bytes inválidos) viram um símbolo neutro
      if (icon.length > 8 || /^[\uFFFD\uFFFE\uFFFF]/.test(icon) || !icon) {
        icon = "📁";
      }
      return { ...b, name, icon };
    })
    .filter((b) => b && typeof b.name === "string" && b.name.length > 0);
}

let userBuckets = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(BUCKETS_STORAGE_KEY) || "null");
    if (Array.isArray(stored) && stored.length > 0) return sanitizeBuckets(stored);
  } catch {}
  return sanitizeBuckets(structuredClone(DEFAULT_BUCKETS));
})();

// Preferências da conta (resumo da manhã, revisão da semana). Vão no mesmo
// documento das tarefas (STATE_ROW_ID), no campo `preferences`.
const PREFERENCES_STORAGE_KEY = "ritmo-preferences-v1";
function normalizePreferences(raw) {
  const p = raw && typeof raw === "object" ? raw : {};
  const time = (v, fallback) => (v === "" ? "" : /^\d{2}:\d{2}$/.test(String(v || "")) ? String(v) : fallback);
  const day = Number(p.weeklyReviewDay);
  return {
    morningSummary: time(p.morningSummary, "07:00"),
    weeklyReviewTime: time(p.weeklyReviewTime, "18:00"),
    weeklyReviewDay: Number.isInteger(day) && day >= 0 && day <= 6 ? day : 0,
    lastWeeklyReview: /^\d{4}-\d{2}-\d{2}$/.test(String(p.lastWeeklyReview || "")) ? String(p.lastWeeklyReview) : "",
    // Nome, ícone e horário dos blocos do Hoje (ver 18-rotina-hoje.js).
    routineBlocks: p.routineBlocks && typeof p.routineBlocks === "object" ? p.routineBlocks : {}
  };
}
let userPreferences = (() => {
  try { return normalizePreferences(JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) || "null")); }
  catch { return normalizePreferences(null); }
})();

let fsDb = null;
let fbAuth = null;
let authUser = null;
const ADMIN_EMAILS = new Set(["raquelsantos527@gmail.com"]);
const AUTH_LOCAL_UID_KEY = "ritmo-active-user-v1";
let unsubscribeFirestore = [];
let isSyncingFromCloud = false;
let isSyncingFinanceFromCloud = false;
let passwordReady = false;
// "Hidratação" — true só depois que o primeiro snapshot/pull real da nuvem
// chega (com dados OU confirmando que não há dados ainda). Enquanto false,
// bloqueamos writes: sem isso, um save() disparado por interação do usuário
// no instante entre o login e a chegada dos dados reais sobrescreveria a
// nuvem com o estado local (vazio/desatualizado) antes da sincronização
// completar — foi exatamente isso que apagou as tarefas de estudo.
let stateHydrated = false;
let financeHydrated = false;
let beautyHydrated = false;
let bibHydrated = false;
let vaultHydrated = false;

// Assinatura do último conteúdo que NÓS gravamos em cada documento, usada para
// reconhecer e ignorar o "eco" da própria escrita quando ele volta pelo listener
// de tempo real (ver fsSet/fsWatch).
const fsLastWritten = new Map();
// Último conteúdo de cada documento já entregue à tela pelo listener (para
// ignorar eventos que só mudam a metadata, sem reaplicar nem redesenhar).
const fsLastApplied = new Map();

// Atualizações vindas de outro navegador não podem ser aplicadas enquanto a
// pessoa digita (sobrescreveriam o que ela está escrevendo). Antes elas eram
// simplesmente DESCARTADAS — ou seja, a alteração feita no outro aparelho se
// perdia. Agora ficam agendadas e entram assim que o campo perde o foco.
const deferredRemoteApplies = new Map();

// Só conta como "digitando" um campo de texto. Caixas de seleção, botões de
// opção, controles deslizantes e listas de escolha ficam com o foco depois do
// clique (no celular também): antes isso contava como digitação e a mudança
// vinda do outro aparelho ficava esperando até tocar em outro lugar da tela.
const NON_TYPING_INPUTS = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);
function isTypingNow() {
  const active = document.activeElement;
  if (!active) return false;
  if (active.isContentEditable || active.tagName === "TEXTAREA") return true;
  if (active.tagName !== "INPUT") return false;
  return !NON_TYPING_INPUTS.has(String(active.type || "text").toLowerCase());
}

// Qual documento da nuvem cada atualização adiada representa.
const DEFERRED_APPLY_DOC = { finance: 2, studies: 4, beauty: 5, studyLib: 6, vault: 7, bib: 10 };

function retryRemoteApplyLater(key, apply) {
  // Enquanto a mudança do outro aparelho espera, a tela daqui ainda não a tem.
  // A "base" da sincronização, porém, já tinha avançado para a versão nova; se
  // este aparelho gravasse nesse meio-tempo, a gravação parecia "só daqui" e
  // apagava da nuvem o que o outro aparelho tinha feito. Voltar a base para a
  // versão que esta tela de fato tem faz a gravação juntar as duas.
  const docId = DEFERRED_APPLY_DOC[key];
  if (docId) restoreSyncBaseBeforeApply(docId);
  clearTimeout(deferredRemoteApplies.get(key));
  deferredRemoteApplies.set(key, setTimeout(apply, 1200));
}

// Chamado ao sair ou ao trocar de conta: as travas de hidratação, o cache de eco
// e as atualizações adiadas valem só para a sessão/conta atual. Mantê-los ao
// trocar de conta permitiria gravar o estado local da conta anterior por cima
// dos dados da nova.
function resetSyncGuards() {
  stateHydrated = false;
  financeHydrated = false;
  beautyHydrated = false;
  bibHydrated = false;
  vaultHydrated = false;
  resetVaultForAccount();
  fsLastWritten.clear();
  fsLastApplied.clear();
  sessionSyncedDocs.clear();
  deferredRemoteApplies.forEach((timer) => clearTimeout(timer));
  deferredRemoteApplies.clear();
}

// Configuração do Firebase (Firestore). Carregado por firebase-config.js antes do app.js.
// Usa o SDK modular (via import() em index.html, ver window.__fbReady) em vez do
// bundle "compat", porque o banco deste projeto se chama "default" (não o
// "(default)" clássico) — só o SDK modular permite escolher qual banco usar.
// O "(default)" clássico exigiria plano pago (Blaze) para ser provisionado aqui.
let fsReady = Promise.resolve();
if (window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.projectId) {
  fsReady = (window.__fbReady || Promise.resolve()).then(() => {
    try {
      const fb = window.__fbModular;
      if (!fb) return;
      const initOptions = {
        apiKey: window.FIREBASE_CONFIG.apiKey,
        authDomain: window.FIREBASE_CONFIG.authDomain,
        projectId: window.FIREBASE_CONFIG.projectId,
        storageBucket: window.FIREBASE_CONFIG.storageBucket,
        messagingSenderId: window.FIREBASE_CONFIG.messagingSenderId,
        appId: window.FIREBASE_CONFIG.appId
      };
      if (!initOptions.apiKey) return;
      const app = fb.getApps().length ? fb.getApp() : fb.initializeApp(initOptions);
      // ignoreUndefinedProperties: o SDK modular (ao contrário do "compat" antigo)
      // rejeita gravações com qualquer campo "undefined" em vez de simplesmente
      // ignorá-lo — isso travava toda a sincronização silenciosamente.
      // Cache persistente (IndexedDB): os dados da nuvem continuam disponíveis ao
      // abrir o app sem internet. Se o navegador não permitir (aba anônima, por
      // exemplo), cai para o cache em memória, como era antes.
      // experimentalAutoDetectLongPolling: o Firestore fala com o servidor por
      // uma conexão contínua (WebChannel). Alguns navegadores, redes e
      // extensões de privacidade bloqueiam esse tipo de conexão — nesses casos
      // o app só lia o cache e NADA subia para a nuvem, sem erro nenhum na
      // tela. Com esta opção o SDK detecta o bloqueio e troca para requisições
      // comuns (long polling), que passam em qualquer rede.
      const firestoreSettings = { ignoreUndefinedProperties: true, experimentalAutoDetectLongPolling: true };
      try {
        if (fb.persistentLocalCache && fb.persistentMultipleTabManager) {
          firestoreSettings.localCache = fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() });
        }
      } catch (cacheError) {
        console.warn("Cache offline do Firestore indisponível:", cacheError);
      }
      fsDb = fb.initializeFirestore(app, firestoreSettings, "default");
      fbAuth = fb.getAuth(app);
    } catch (e) {
      console.error("Firebase init error:", e);
    }
  });
}

// URL das funções de IA. No plano Spark do Firebase não há Cloud Functions,
// então a IA segue no Supabase (Edge Functions) — modo híbrido.
function aiFunctionUrl(name) {
  const cfg = window.FIREBASE_CONFIG || {};
  const base = (cfg.ai && cfg.ai.url) || "";
  return base.replace(/\/$/, "") + "/functions/v1/" + name;
}

// Cabeçalhos das chamadas às funções do Supabase. Em vez de um segredo fixo
// escrito aqui (qualquer um leria no código do site), mandamos o ID token do
// usuário logado; a função confere a assinatura no servidor. O SDK renova o
// token sozinho quando ele está perto de expirar (dura 1 hora).
async function aiRequestHeaders() {
  if (!authUser || typeof authUser.getIdToken !== "function") {
    throw new Error("Faça login no Ritmo para usar este recurso.");
  }
  const token = await authUser.getIdToken();
  return { "Content-Type": "application/json", "x-firebase-token": token };
}

function saveBuckets() {
  localStorage.setItem(BUCKETS_STORAGE_KEY, JSON.stringify(userBuckets));
  updateBucketOptions();
  syncStateToCloud();
}

function getBucketOrder() {
  return ["Hoje", "Esta Semana", ...userBuckets.map((b) => b.name)];
}

let currentView = "today";
let currentFilter = "all";
let draftSteps = [];
let calCurrentDate = new Date();
let calSelectedDate = today();

const FINANCE_STORAGE_KEY = "ritmo-finance-v1";
const FINANCE_ROW_ID = 2;
let financeActiveMonthIndex = 0;
// Mês antigo destravado de propósito para correção; volta a travar ao trocar de mês.
let financeUnlockedMonthKey = null;
let financeState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(FINANCE_STORAGE_KEY) || "null");
    if (stored && Array.isArray(stored.months) && stored.months.length) return normalizeFinance(stored);
  } catch {}
  return defaultFinanceState();
})();

// ==================== Estudos · Biblioteca · Dados ====================
// Núcleo novo dos estudos: Disciplina > Matéria > Tópico > Fontes, mais o
// cronograma de blocos e os registros de estudo. Tudo vive num documento só do
// Firestore (doc 10, "Biblioteca de estudos"), separado do doc 4 (Estudos antigos,
// hoje arquivado).
//
// Por que um documento e não uma subcoleção por tópico? Todo o app sincroniza,
// faz backup e junta alterações feitas offline por documento (27-offline-merge.js).
// A biblioteca inicial tem ~70 KB e o limite do Firestore é 1 MB; avisamos aos
// 900 KB. Se um dia crescer, o caminho é um documento por disciplina.
//
// Listas planas (nada de lista dentro de lista, que o Firestore recusa) e
// todo item com `id`: é assim que a junção de dois aparelhos acha cada item.
//
// ATENÇÃO À ORDEM: bibState é montado ao carregar (abaixo), então tudo o que o
// normalizador usa (constantes) precisa estar declarado ANTES dele.
const BIB_STORAGE_KEY = "ritmo-biblioteca-v1";
const BIB_ROW_ID = 10;
const BIB_SOURCE_TYPES = {
  lei: "Lei", artigos: "Artigos", decreto: "Decreto", resolucao: "Resolução", constituicao: "Constituição",
  enunciado: "Enunciado", sumula: "Súmula", jurisprudencia: "Jurisprudência / informativo", guia_oficial: "Guia oficial",
  apostila: "Apostila", artigo: "Artigo", video: "Vídeo", curso: "Curso", site: "Site", questoes: "Questões",
  estudo_com_claude: "Estudo com o Claude"
};
const BIB_TOPIC_STATUS = { nao_iniciado: "Não iniciado", em_estudo: "Em estudo", revisado: "Revisado", dominado: "Dominado" };
const BIB_BLOCK_STATUS = { pendente: "Pendente", feito: "Feito", adiado: "Adiado" };
const BIB_BLOCK_TYPES = { teoria: "Teoria", aula: "Aula", questoes: "Questões", revisao: "Revisão", outro: "Outro" };
// Intervalos das revisões (R1, 7, 15, 30, 60).
const BIB_REVIEW_DAYS = [1, 7, 15, 30, 60];
const BIB_WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];
const BIB_WEEKDAY_NAMES = { dom: "Domingo", seg: "Segunda", ter: "Terça", qua: "Quarta", qui: "Quinta", sex: "Sexta", sab: "Sábado" };
const BIB_PALETTE = ["#2563EB", "#7C3AED", "#059669", "#BE185D", "#DC2626", "#D97706", "#0891B2", "#4B5563"];
const BIB_LIMITS = { topics: 4000, logs: 4000, blocks: 4000 };

function bibEmpty() {
  return { version: 1, concurso: null, disciplines: [], matters: [], topics: [], blocks: [], logs: [], template: [], trail: [] };
}

function normalizeBib(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const list = (v) => (Array.isArray(v) ? v : []);
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const num = (v, min, max, dflt) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const hhmm = (v) => (/^\d{2}:\d{2}$/.test(String(v || "")) ? String(v) : "");
  const url = (v) => (/^https?:\/\//i.test(String(v || "").trim()) ? str(String(v).trim(), 600) : "");
  const pick = (v, map, dflt) => (Object.prototype.hasOwnProperty.call(map, v) ? v : dflt);
  const uniq = (arr) => { const seen = new Set(); return arr.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))); };

  const disciplines = uniq(list(r.disciplines).map((d, i) => ({
    id: str(d && d.id, 80) || makeId(),
    name: str(d && d.name, 80).trim(),
    color: /^#[0-9a-fA-F]{6}$/.test(String((d && d.color) || "")) ? d.color : BIB_PALETTE[i % BIB_PALETTE.length],
    weight: str(d && d.weight, 20),
    contest: str(d && d.contest, 80),
    note: str(d && d.note, 600),
    archived: Boolean(d && d.archived),
    order: num(d && d.order, 0, 100000, i)
  })).filter((d) => d.name));

  const matters = uniq(list(r.matters).map((m, i) => ({
    id: str(m && m.id, 80) || makeId(),
    disciplineId: str(m && m.disciplineId, 80),
    name: str(m && m.name, 160).trim(),
    order: num(m && m.order, 0, 100000, i)
  })).filter((m) => m.name));

  const topics = uniq(list(r.topics).slice(0, BIB_LIMITS.topics).map((t, i) => {
    const id = str(t && t.id, 80) || makeId();
    return {
      id,
      matterId: str(t && t.matterId, 80),
      order: num(t && t.order, 0, 100000, i),
      name: str(t && t.name, 240).trim(),
      sessions: num(t && t.sessions, 0, 100, 1),
      focus: str(t && t.focus, 1200),
      status: pick(t && t.status, BIB_TOPIC_STATUS, "nao_iniciado"),
      lastReview: iso(t && t.lastReview),
      lastStudied: iso(t && t.lastStudied),
      sources: uniq(list(t && t.sources).slice(0, 40).map((s, j) => ({
        id: str(s && s.id, 100) || id + "-f" + (j + 1) + "-" + Math.random().toString(36).slice(2, 6),
        type: pick(s && s.type, BIB_SOURCE_TYPES, "site"),
        name: str(s && s.name, 300).trim(),
        provisions: str(s && s.provisions, 300).trim(),
        url: url(s && s.url),
        // "a_verificar" = conferir antes de confiar (selo visual na tela).
        verify: s && (s.verify === true || s.status === "a_verificar"),
        note: str(s && s.note, 600)
      })).filter((s) => s.name)),
      // Revisões espaçadas: { id, days, due, done }.
      reviews: list(t && t.reviews).slice(0, 10).map((rv) => ({
        id: str(rv && rv.id, 40) || "r" + num(rv && rv.days, 0, 999, 0),
        days: num(rv && rv.days, 0, 999, 0),
        due: iso(rv && rv.due),
        done: iso(rv && rv.done)
      })).filter((rv) => rv.due)
    };
  }).filter((t) => t.name));

  const blocks = uniq(list(r.blocks).slice(0, BIB_LIMITS.blocks).map((b) => ({
    id: str(b && b.id, 80) || makeId(),
    date: iso(b && b.date),
    time: hhmm(b && b.time),
    duration: num(b && b.duration, 5, 600, 60),
    disciplineId: str(b && b.disciplineId, 80),
    topicId: str(b && b.topicId, 80),
    // Texto livre quando o bloco não aponta para um tópico da biblioteca.
    freeText: str(b && b.freeText, 240),
    type: pick(b && b.type, BIB_BLOCK_TYPES, "teoria"),
    status: pick(b && b.status, BIB_BLOCK_STATUS, "pendente"),
    note: str(b && b.note, 1200),
    logId: str(b && b.logId, 80),
    // Bloco gerado pelo modelo semanal (evita gerar a mesma semana duas vezes).
    tplId: str(b && b.tplId, 80)
  })).filter((b) => b.date));

  const logs = uniq(list(r.logs).slice(-BIB_LIMITS.logs).map((l) => {
    const questions = Math.round(num(l && l.questions, 0, 100000, 0));
    return {
      id: str(l && l.id, 80) || makeId(),
      date: iso(l && l.date) || today(),
      blockId: str(l && l.blockId, 80),
      disciplineId: str(l && l.disciplineId, 80),
      topicId: str(l && l.topicId, 80),
      freeText: str(l && l.freeText, 240),
      minutes: Math.round(num(l && l.minutes, 0, 1440, 0)),
      questions,
      correct: Math.min(questions, Math.round(num(l && l.correct, 0, 100000, 0))),
      note: str(l && l.note, 2000),
      createdAt: num(l && l.createdAt, 0, 9e15, Date.now())
    };
  }));

  const template = uniq(list(r.template).map((b) => ({
    id: str(b && b.id, 80) || makeId(),
    day: pick(b && b.day, BIB_WEEKDAY_NAMES, "seg"),
    time: hhmm(b && (b.time || b.start)) || "19:00",
    duration: num(b && b.duration, 5, 600, 60),
    disciplineId: str(b && b.disciplineId, 80),
    type: pick(b && b.type, BIB_BLOCK_TYPES, "teoria"),
    // "proximo" = próximo tópico não estudado da disciplina; "livre" = escolho depois.
    topic: ["proximo", "livre", "semana", "revisoes"].includes(b && b.topic) ? b.topic : "livre"
  })));

  const trail = uniq(list(r.trail).map((w, i) => ({
    id: str(w && w.id, 40) || "s" + (i + 1),
    week: num(w && w.week, 1, 999, i + 1),
    start: iso(w && w.start),
    mark: str(w && w.mark, 400),
    topicIds: list(w && w.topicIds).map((x) => str(x, 80)).filter(Boolean).slice(0, 60)
  })));

  const c = r.concurso && typeof r.concurso === "object" ? r.concurso : null;
  return {
    version: 1,
    concurso: c ? { name: str(c.name, 200), organ: str(c.organ, 200), board: str(c.board, 80), style: str(c.style, 300), note: str(c.note, 1000), editalDate: iso(c.editalDate) } : null,
    disciplines, matters, topics, blocks, logs, template, trail
  };
}

let bibState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(BIB_STORAGE_KEY) || "null");
    if (stored) return normalizeBib(stored);
  } catch {}
  return bibEmpty();
})();

function saveBib() {
  bibState = normalizeBib(bibState);
  try { localStorage.setItem(BIB_STORAGE_KEY, JSON.stringify(bibState)); }
  catch (e) { console.warn("localStorage da biblioteca cheio:", e); }
  syncBibToCloud();
}
function syncBibToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!bibHydrated) return deferCloudWrite(BIB_ROW_ID);
  // O Firestore recusa documentos acima de 1 MB: avisa antes de chegar lá.
  try {
    const size = new Blob([JSON.stringify(bibState)]).size;
    if (size > 900000) showToast("A biblioteca de estudos está perto do limite de espaço. Apague registros antigos ou exporte e limpe.");
  } catch {}
  fsSet(BIB_ROW_ID, bibState).catch((error) => console.warn("Biblioteca sync error:", error));
}
function applyBibRemote(data) {
  bibHydrated = true;
  if (!data) return;
  if (isTypingNow()) { retryRemoteApplyLater("bib", () => applyBibRemote(data)); return; }
  bibState = normalizeBib(data);
  try { localStorage.setItem(BIB_STORAGE_KEY, JSON.stringify(bibState)); } catch {}
  bibAfterChange();
}
function listenToBib() {
  if (!fsDb) return;
  return fsWatch(BIB_ROW_ID, (data) => {
    if (data) applyBibRemote(data);
    else bibHydrated = true;
  });
}
/* ============================= SENHAS (cofre) ============================= */
// Criptografia de ponta a ponta. Cada senha é cifrada NESTE aparelho com uma
// chave derivada da senha mestra (PBKDF2-SHA256, 600 mil iterações → AES-GCM
// de 256 bits). Firestore, localStorage e backups diários só recebem texto
// cifrado. A senha mestra e a chave ficam só na memória enquanto o cofre está
// aberto; sem a senha mestra ninguém — nem o Ritmo, nem o Google — abre o
// cofre, e por isso ela também não pode ser recuperada.
const VAULT_ROW_ID = 7;
const VAULT_ITERATIONS = 600000;
const VAULT_AUTOLOCK_MS = 5 * 60 * 1000;
const VAULT_HIDDEN_LOCK_MS = 60 * 1000;
const VAULT_CHECK_TEXT = "ritmo-cofre-ok";
let vaultState = null;      // { v, salt, iterations, check, items: [{ id, iv, ct, updatedAt }] } ou null
let vaultKey = null;        // CryptoKey (não exportável) enquanto o cofre está aberto
let vaultItems = [];        // itens decifrados, só em memória
let vaultLockTimer = null;
let vaultHiddenAt = 0;
let vaultQuery = "";
let vaultEditingId = null;
let vaultBusy = false;
let vaultRevealed = new Set();
let vaultClipboardTimer = null;

function vaultStorageKey() {
  return "ritmo-vault-v1:" + (authUser ? authUser.uid : "anon");
}
function normalizeVault(raw) {
  if (!raw || typeof raw !== "object") return null;
  const b64ok = (v) => typeof v === "string" && /^[A-Za-z0-9+/=]+$/.test(v) && v.length <= 200000;
  const box = (b) => (b && b64ok(b.iv) && b64ok(b.ct) ? { iv: b.iv, ct: b.ct } : null);
  const check = box(raw.check);
  if (!b64ok(raw.salt) || !check) return null;
  return {
    v: 1,
    salt: raw.salt,
    iterations: Math.max(100000, Math.min(5000000, Math.round(Number(raw.iterations) || VAULT_ITERATIONS))),
    check,
    items: (Array.isArray(raw.items) ? raw.items : []).map((i) => {
      const b = box(i);
      return b && i.id ? { id: String(i.id).slice(0, 80), ...b, updatedAt: Number(i.updatedAt) || 0 } : null;
    }).filter(Boolean),
    createdAt: Number(raw.createdAt) || 0
  };
}
function loadLocalVault() {
  try { return normalizeVault(JSON.parse(localStorage.getItem(vaultStorageKey()) || "null")); } catch { return null; }
}

// ---- Criptografia (Web Crypto) ----
const vaultB64 = (bytes) => { let s = ""; new Uint8Array(bytes).forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };
const vaultUnB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
async function vaultDeriveKey(password, saltB64, iterations) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: vaultUnB64(saltB64), iterations, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
  );
}
// `bind` amarra o texto cifrado ao id do item: não dá para trocar um item
// cifrado de lugar com outro sem a decifragem falhar.
async function vaultEncrypt(key, value, bind) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(bind) }, key, new TextEncoder().encode(JSON.stringify(value)));
  return { iv: vaultB64(iv), ct: vaultB64(ct) };
}
async function vaultDecrypt(key, box, bind) {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: vaultUnB64(box.iv), additionalData: new TextEncoder().encode(bind) }, key, vaultUnB64(box.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
function vaultCryptoAvailable() {
  return Boolean(window.crypto && crypto.subtle && window.isSecureContext !== false);
}

// ---- Estado / sincronização ----
function saveVault() {
  if (!vaultState) return;
  try { localStorage.setItem(vaultStorageKey(), JSON.stringify(vaultState)); } catch (e) { console.warn("localStorage cofre:", e); }
  syncVaultToCloud();
}
function syncVaultToCloud() {
  if (!passwordReady || !fsDb || !vaultState) return;
  if (!vaultHydrated) return deferCloudWrite(VAULT_ROW_ID);
  fsSet(VAULT_ROW_ID, vaultState).catch((error) => console.warn("Vault sync error:", error));
}
async function applyVaultRemote(data) {
  vaultHydrated = true;
  const incoming = normalizeVault(data);
  if (!incoming) { if (currentView === "vault") renderVault(); return; }
  if (isTypingNow() && vaultKey) { retryRemoteApplyLater("vault", () => applyVaultRemote(data)); return; }
  const saltChanged = vaultState && vaultState.salt !== incoming.salt;
  vaultState = incoming;
  try { localStorage.setItem(vaultStorageKey(), JSON.stringify(vaultState)); } catch {}
  if (vaultKey && saltChanged) {
    lockVault("A senha mestra foi trocada em outro aparelho. Abra o cofre com a senha nova.");
    return;
  }
  if (vaultKey) await vaultDecryptAll();
  if (currentView === "vault") renderVault();
}
function listenToVault() {
  if (!fsDb) return;
  vaultState = loadLocalVault();
  return fsWatch(VAULT_ROW_ID, (data) => {
    if (data) applyVaultRemote(data);
    else vaultHydrated = true;
  });
}

// ---- Abrir / trancar ----
async function vaultDecryptAll() {
  const out = [];
  for (const box of vaultState ? vaultState.items : []) {
    try {
      const plain = await vaultDecrypt(vaultKey, box, box.id);
      out.push({ ...plain, id: box.id, updatedAt: box.updatedAt });
    } catch {
      out.push({ id: box.id, broken: true, updatedAt: box.updatedAt });
    }
  }
  vaultItems = out;
}
async function vaultCheckPassword(master) {
  const key = await vaultDeriveKey(master, vaultState.salt, vaultState.iterations);
  try {
    return (await vaultDecrypt(key, vaultState.check, "check")) === VAULT_CHECK_TEXT ? key : null;
  } catch {
    return null;
  }
}
function armVaultAutolock() {
  clearTimeout(vaultLockTimer);
  if (vaultKey) vaultLockTimer = setTimeout(() => lockVault("O cofre foi trancado por inatividade."), VAULT_AUTOLOCK_MS);
}
function lockVault(message) {
  const wasOpen = Boolean(vaultKey);
  vaultKey = null;
  vaultItems = [];
  vaultRevealed = new Set();
  vaultQuery = "";
  clearTimeout(vaultLockTimer);
  closeVaultItemModal();
  closeVaultMasterModal();
  if (currentView === "vault") renderVault();
  if (wasOpen && message) showToast(message);
}
// Chamado ao sair da conta ou trocar de conta.
function resetVaultForAccount() {
  lockVault();
  vaultState = null;
}
document.addEventListener("visibilitychange", () => {
  if (!vaultKey) return;
  if (document.visibilityState === "hidden") vaultHiddenAt = Date.now();
  else if (vaultHiddenAt && Date.now() - vaultHiddenAt > VAULT_HIDDEN_LOCK_MS) lockVault("O cofre foi trancado enquanto o app estava em segundo plano.");
});

// ---- Senhas: geração e força ----
function generateVaultPassword(length = 20) {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%&*-_=+?"];
  const all = sets.join("");
  const pick = (chars) => {
    // Amostragem por rejeição: sem viés para nenhum caractere.
    const limit = 256 - (256 % chars.length);
    const buf = new Uint8Array(1);
    do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
    return chars[buf[0] % chars.length];
  };
  const out = sets.map(pick);
  while (out.length < length) out.push(pick(all));
  for (let i = out.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join("");
}
function vaultStrength(password) {
  const p = String(password || "");
  if (!p) return { score: 0, label: "" };
  let pool = 0;
  if (/[a-z]/.test(p)) pool += 26;
  if (/[A-Z]/.test(p)) pool += 26;
  if (/\d/.test(p)) pool += 10;
  if (/[^A-Za-z0-9]/.test(p)) pool += 20;
  const bits = p.length * Math.log2(Math.max(pool, 1));
  if (bits < 40) return { score: 1, label: "Fraca" };
  if (bits < 60) return { score: 2, label: "Razoável" };
  if (bits < 80) return { score: 3, label: "Boa" };
  return { score: 4, label: "Forte" };
}

// ---- Tela ----
function vaultHost(url) {
  try { return new URL(/^https?:\/\//i.test(url) ? url : "https://" + url).hostname.replace(/^www\./, ""); } catch { return ""; }
}
function renderVault() {
  const wrap = $("#vaultSection");
  if (!wrap) return;
  if (!vaultCryptoAvailable()) {
    wrap.innerHTML = `<div class="vault-card vault-center"><h2>Senhas</h2><p>Este navegador não oferece a criptografia necessária para o cofre. Abra o Ritmo pelo endereço https://meuritmo.web.app.</p></div>`;
    return;
  }
  if (!vaultState && !vaultHydrated) {
    wrap.innerHTML = `<div class="vault-card vault-center"><p class="vault-muted">Carregando o cofre…</p></div>`;
    return;
  }
  if (!vaultState) {
    wrap.innerHTML = `
      <div class="vault-card vault-center">
        <div class="vault-lock-icon" aria-hidden="true">🔐</div>
        <h2>Crie seu cofre de senhas</h2>
        <ul class="vault-facts">
          <li>As senhas são <b>cifradas neste aparelho</b> antes de ir para a nuvem. Nos servidores e nos backups só fica texto embaralhado.</li>
          <li>Para abrir o cofre você usa uma <b>senha mestra</b>, diferente da senha de entrar no Ritmo.</li>
          <li><b>A senha mestra não pode ser recuperada.</b> Se você esquecer, as senhas guardadas se perdem. Anote-a num lugar seguro, fora do celular.</li>
        </ul>
        <form id="vaultSetupForm" class="vault-form" autocomplete="off">
          <label>Senha mestra<input type="password" name="master" minlength="10" required autocomplete="new-password" placeholder="Pelo menos 10 caracteres" /></label>
          <p class="vault-strength" id="vaultSetupStrength" aria-live="polite"></p>
          <label>Repita a senha mestra<input type="password" name="confirm" minlength="10" required autocomplete="new-password" /></label>
          <label class="vault-ack"><input type="checkbox" name="ack" required /> <span>Entendo que, se eu esquecer a senha mestra, ninguém consegue recuperar as senhas guardadas.</span></label>
          <button type="submit" class="primary-button vault-primary">Criar cofre</button>
        </form>
      </div>`;
    return;
  }
  if (!vaultKey) {
    wrap.innerHTML = `
      <div class="vault-card vault-center">
        <div class="vault-lock-icon" aria-hidden="true">🔒</div>
        <h2>Cofre trancado</h2>
        <p class="vault-muted">${vaultState.items.length} ${vaultState.items.length === 1 ? "senha guardada" : "senhas guardadas"}. Digite a senha mestra para abrir.</p>
        <form id="vaultUnlockForm" class="vault-form" autocomplete="off">
          <label>Senha mestra<input type="password" name="master" required autocomplete="current-password" /></label>
          <button type="submit" class="primary-button vault-primary">${vaultBusy ? "Abrindo…" : "Abrir cofre"}</button>
          <p class="vault-error" id="vaultUnlockError" role="alert"></p>
        </form>
        <button type="button" class="vault-link" data-vault="forgot">Esqueci a senha mestra</button>
      </div>`;
    setTimeout(() => $("#vaultUnlockForm input[name='master']")?.focus(), 30);
    return;
  }

  const q = vaultQuery.trim().toLowerCase();
  const items = vaultItems
    .filter((i) => !q || i.broken || [i.title, i.username, i.url, i.notes].some((v) => String(v || "").toLowerCase().includes(q)))
    .sort((a, b) => String(a.title || "~").localeCompare(String(b.title || "~"), "pt-BR"));
  const row = (i) => {
    if (i.broken) {
      return `<li class="vault-item broken"><div class="vault-item-main"><strong>Item que não abre</strong><small>Cifrado com outra senha mestra (provavelmente trocada em outro aparelho).</small></div>
        <div class="vault-item-tools"><button type="button" class="vault-link danger" data-vault="delete-broken" data-id="${escapeHtml(i.id)}">Excluir</button></div></li>`;
    }
    const host = vaultHost(i.url || "");
    const shown = vaultRevealed.has(i.id);
    return `<li class="vault-item">
      <div class="vault-avatar" aria-hidden="true">${escapeHtml((i.title || "?").trim().charAt(0).toUpperCase() || "?")}</div>
      <div class="vault-item-main">
        <strong>${escapeHtml(i.title || "Sem nome")}</strong>
        <small>${[i.username, host].filter(Boolean).map(escapeHtml).join(" · ") || "&nbsp;"}</small>
        ${shown ? `<code class="vault-reveal">${escapeHtml(i.password || "")}</code>` : ""}
      </div>
      <div class="vault-item-tools">
        ${i.username ? `<button type="button" class="vault-chip" data-vault="copy-user" data-id="${escapeHtml(i.id)}">Copiar usuário</button>` : ""}
        ${i.password ? `<button type="button" class="vault-chip strong" data-vault="copy-pass" data-id="${escapeHtml(i.id)}">Copiar senha</button>
        <button type="button" class="vault-chip" data-vault="reveal" data-id="${escapeHtml(i.id)}" aria-pressed="${shown}">${shown ? "Ocultar" : "Mostrar"}</button>` : ""}
        ${i.url && host ? `<a class="vault-chip" href="${escapeHtml(/^https?:\/\//i.test(i.url) ? i.url : "https://" + i.url)}" target="_blank" rel="noopener noreferrer">Abrir site</a>` : ""}
        <button type="button" class="vault-chip" data-vault="edit" data-id="${escapeHtml(i.id)}">Editar</button>
      </div>
    </li>`;
  };
  wrap.innerHTML = `
    <div class="vault-head">
      <div><h2>Senhas</h2><p class="vault-muted">🔓 Cofre aberto · tranca sozinho após 5 min sem uso</p></div>
      <div class="vault-head-actions">
        <button type="button" class="secondary-button" data-vault="master">Trocar senha mestra</button>
        <button type="button" class="secondary-button" data-vault="lock">🔒 Trancar</button>
        <button type="button" class="primary-button vault-primary" data-vault="new">+ Nova senha</button>
      </div>
    </div>
    <div class="vault-search"><span aria-hidden="true">🔎</span><input type="search" id="vaultSearch" placeholder="Buscar por nome, usuário ou site" value="${escapeHtml(vaultQuery)}" autocomplete="off" /></div>
    ${vaultItems.length
      ? (items.length ? `<ul class="vault-list">${items.map(row).join("")}</ul>` : `<p class="vault-muted vault-empty">Nada encontrado para "${escapeHtml(vaultQuery)}".</p>`)
      : `<div class="vault-card vault-center"><p><b>Nenhuma senha guardada ainda.</b></p><p class="vault-muted">Toque em "+ Nova senha". Se quiser, o Ritmo gera uma senha forte para você.</p></div>`}`;
}

// ---- Itens ----
function openVaultItemModal(item) {
  const f = $("#vaultItemForm");
  if (!f || !vaultKey) return;
  vaultEditingId = item ? item.id : null;
  $("#vaultItemTitle").textContent = item ? "Editar senha" : "Nova senha";
  f.elements.namedItem("title").value = item ? item.title || "" : "";
  f.elements.namedItem("username").value = item ? item.username || "" : "";
  f.elements.namedItem("password").value = item ? item.password || "" : "";
  f.elements.namedItem("password").type = "password";
  $("#vaultTogglePass").textContent = "Mostrar";
  f.elements.namedItem("url").value = item ? item.url || "" : "";
  f.elements.namedItem("notes").value = item ? item.notes || "" : "";
  $("#vaultItemDelete").classList.toggle("hidden", !item);
  updateVaultItemStrength();
  $("#vaultItemBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("title").focus(), 30);
}
function closeVaultItemModal() {
  $("#vaultItemBackdrop")?.classList.add("hidden");
  const f = $("#vaultItemForm");
  if (f) f.reset();
  vaultEditingId = null;
}
function updateVaultItemStrength() {
  const f = $("#vaultItemForm");
  const s = vaultStrength(f ? f.elements.namedItem("password").value : "");
  const el = $("#vaultItemStrength");
  if (el) { el.textContent = s.label ? "Força: " + s.label : ""; el.dataset.score = s.score; }
}
async function submitVaultItem(event) {
  event.preventDefault();
  if (!vaultKey || !vaultState) return;
  const f = event.currentTarget;
  const get = (n) => f.elements.namedItem(n).value;
  const plain = {
    title: get("title").trim().slice(0, 120),
    username: get("username").trim().slice(0, 200),
    password: get("password").slice(0, 500),
    url: get("url").trim().slice(0, 500),
    notes: get("notes").slice(0, 2000)
  };
  if (!plain.title) return;
  const id = vaultEditingId || makeId();
  const box = await vaultEncrypt(vaultKey, plain, id);
  const entry = { id, ...box, updatedAt: Date.now() };
  vaultState.items = vaultState.items.filter((i) => i.id !== id).concat(entry);
  vaultItems = vaultItems.filter((i) => i.id !== id).concat({ ...plain, id, updatedAt: entry.updatedAt });
  saveVault();
  closeVaultItemModal();
  renderVault();
  showToast("Senha guardada no cofre.");
}
function deleteVaultItem(id) {
  const item = vaultItems.find((i) => i.id === id);
  if (!confirm(`Excluir "${(item && item.title) || "este item"}" do cofre? Não dá para desfazer.`)) return;
  vaultState.items = vaultState.items.filter((i) => i.id !== id);
  vaultItems = vaultItems.filter((i) => i.id !== id);
  saveVault();
  closeVaultItemModal();
  renderVault();
}
async function copyVaultValue(text, what) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    showToast("Não foi possível copiar neste navegador.");
    return;
  }
  clearTimeout(vaultClipboardTimer);
  if (what === "senha") {
    // Limpa a área de transferência depois de 30 s (se o app ainda estiver em primeiro plano).
    vaultClipboardTimer = setTimeout(() => { navigator.clipboard.writeText("").catch(() => {}); }, 30000);
    showToast("Senha copiada. A área de transferência é limpa em 30 segundos.");
  } else {
    showToast("Usuário copiado.");
  }
}

// ---- Senha mestra ----
function openVaultMasterModal() {
  const f = $("#vaultMasterForm");
  if (!f || !vaultKey) return;
  f.reset();
  $("#vaultMasterError").textContent = "";
  $("#vaultMasterBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("current").focus(), 30);
}
function closeVaultMasterModal() {
  $("#vaultMasterBackdrop")?.classList.add("hidden");
  $("#vaultMasterForm")?.reset();
}
async function submitVaultMaster(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const current = f.elements.namedItem("current").value;
  const next = f.elements.namedItem("next").value;
  const confirmNext = f.elements.namedItem("confirm").value;
  const error = $("#vaultMasterError");
  if (next.length < 10) { error.textContent = "A senha mestra nova precisa ter pelo menos 10 caracteres."; return; }
  if (next !== confirmNext) { error.textContent = "A confirmação não bate com a senha nova."; return; }
  const button = f.querySelector("button[type='submit']");
  button.disabled = true;
  error.textContent = "Conferindo…";
  try {
    if (!(await vaultCheckPassword(current))) { error.textContent = "A senha mestra atual está errada."; return; }
    const salt = vaultB64(crypto.getRandomValues(new Uint8Array(16)));
    const key = await vaultDeriveKey(next, salt, VAULT_ITERATIONS);
    const items = [];
    for (const item of vaultItems) {
      if (item.broken) { const old = vaultState.items.find((b) => b.id === item.id); if (old) items.push(old); continue; }
      const { id, updatedAt, broken, ...plain } = item;
      items.push({ id, ...(await vaultEncrypt(key, plain, id)), updatedAt: Date.now() });
    }
    vaultState = { ...vaultState, salt, iterations: VAULT_ITERATIONS, check: await vaultEncrypt(key, VAULT_CHECK_TEXT, "check"), items };
    vaultKey = key;
    await vaultDecryptAll();
    saveVault();
    closeVaultMasterModal();
    renderVault();
    showToast("Senha mestra trocada. Use a nova para abrir o cofre nos outros aparelhos.");
  } finally {
    button.disabled = false;
  }
}

function initVault() {
  const wrap = $("#vaultSection");
  if (!wrap) return;
  wrap.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.id === "vaultSetupForm") {
      event.preventDefault();
      const master = form.elements.namedItem("master").value;
      if (master.length < 10) return showToast("A senha mestra precisa ter pelo menos 10 caracteres.");
      if (master !== form.elements.namedItem("confirm").value) return showToast("As duas senhas mestras não são iguais.");
      if (!vaultHydrated || vaultState) return renderVault(); // não cria por cima de um cofre que já existe na nuvem
      const button = form.querySelector("button[type='submit']");
      button.disabled = true;
      button.textContent = "Criando…";
      const salt = vaultB64(crypto.getRandomValues(new Uint8Array(16)));
      const key = await vaultDeriveKey(master, salt, VAULT_ITERATIONS);
      vaultState = { v: 1, salt, iterations: VAULT_ITERATIONS, check: await vaultEncrypt(key, VAULT_CHECK_TEXT, "check"), items: [], createdAt: Date.now() };
      vaultKey = key;
      vaultItems = [];
      saveVault();
      armVaultAutolock();
      renderVault();
      showToast("Cofre criado. Guarde a senha mestra em um lugar seguro.");
      return;
    }
    if (form.id === "vaultUnlockForm") {
      event.preventDefault();
      if (vaultBusy) return;
      const master = form.elements.namedItem("master").value;
      vaultBusy = true;
      const button = form.querySelector("button[type='submit']");
      button.disabled = true;
      button.textContent = "Abrindo…";
      try {
        const key = await vaultCheckPassword(master);
        if (!key) {
          $("#vaultUnlockError").textContent = "Senha mestra incorreta.";
          form.elements.namedItem("master").select();
          return;
        }
        vaultKey = key;
        await vaultDecryptAll();
        armVaultAutolock();
        renderVault();
      } finally {
        vaultBusy = false;
        if (!vaultKey) { button.disabled = false; button.textContent = "Abrir cofre"; }
      }
    }
  });
  wrap.addEventListener("input", (event) => {
    if (event.target.id === "vaultSearch") {
      vaultQuery = event.target.value;
      const pos = event.target.selectionStart;
      renderVault();
      const input = $("#vaultSearch");
      if (input) { input.focus(); input.setSelectionRange(pos, pos); }
    }
    if (event.target.closest("#vaultSetupForm") && event.target.name === "master") {
      const s = vaultStrength(event.target.value);
      const el = $("#vaultSetupStrength");
      if (el) { el.textContent = s.label ? "Força: " + s.label : ""; el.dataset.score = s.score; }
    }
  });
  wrap.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-vault]");
    if (!btn) return;
    const action = btn.dataset.vault;
    const item = vaultItems.find((i) => i.id === btn.dataset.id);
    if (action === "lock") return lockVault("Cofre trancado.");
    if (action === "new") return openVaultItemModal(null);
    if (action === "master") return openVaultMasterModal();
    if (action === "edit" && item) return openVaultItemModal(item);
    if (action === "copy-user" && item) return copyVaultValue(item.username, "usuário");
    if (action === "copy-pass" && item) return copyVaultValue(item.password, "senha");
    if (action === "reveal" && item) {
      if (vaultRevealed.has(item.id)) vaultRevealed.delete(item.id); else vaultRevealed.add(item.id);
      renderVault();
      if (vaultRevealed.has(item.id)) setTimeout(() => { if (vaultRevealed.delete(item.id) && currentView === "vault") renderVault(); }, 20000);
      return;
    }
    if (action === "delete-broken") return deleteVaultItem(btn.dataset.id);
    if (action === "forgot") {
      const typed = prompt("Sem a senha mestra não existe forma de abrir o cofre — nem pelo Ritmo.\n\nSe quiser APAGAR o cofre inteiro e criar outro do zero, digite APAGAR:");
      if (typed !== "APAGAR") return;
      vaultState = null;
      vaultItems = [];
      try { localStorage.removeItem(vaultStorageKey()); } catch {}
      if (fsDb && authUser && vaultHydrated) fsSet(VAULT_ROW_ID, null).catch((e) => console.warn("Vault reset:", e));
      renderVault();
      showToast("Cofre apagado. Crie uma senha mestra nova.");
    }
  });
  // Qualquer uso da tela adia o trancamento automático.
  ["pointerdown", "keydown"].forEach((type) => document.addEventListener(type, () => { if (vaultKey && currentView === "vault") armVaultAutolock(); }, true));

  $("#vaultItemForm")?.addEventListener("submit", submitVaultItem);
  $("#vaultItemForm")?.addEventListener("input", (event) => { if (event.target.name === "password") updateVaultItemStrength(); });
  $("#vaultItemClose")?.addEventListener("click", closeVaultItemModal);
  $("#vaultItemCancel")?.addEventListener("click", closeVaultItemModal);
  $("#vaultItemDelete")?.addEventListener("click", () => { if (vaultEditingId) deleteVaultItem(vaultEditingId); });
  $("#vaultItemBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeVaultItemModal(); });
  $("#vaultTogglePass")?.addEventListener("click", () => {
    const input = $("#vaultItemForm").elements.namedItem("password");
    input.type = input.type === "password" ? "text" : "password";
    $("#vaultTogglePass").textContent = input.type === "password" ? "Mostrar" : "Ocultar";
  });
  $("#vaultGenerate")?.addEventListener("click", () => {
    const input = $("#vaultItemForm").elements.namedItem("password");
    if (input.value && !confirm("Substituir a senha atual por uma nova gerada?")) return;
    input.value = generateVaultPassword(20);
    input.type = "text";
    $("#vaultTogglePass").textContent = "Ocultar";
    updateVaultItemStrength();
  });
  $("#vaultMasterForm")?.addEventListener("submit", submitVaultMaster);
  $("#vaultMasterClose")?.addEventListener("click", closeVaultMasterModal);
  $("#vaultMasterCancel")?.addEventListener("click", closeVaultMasterModal);
  $("#vaultMasterBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeVaultMasterModal(); });
}

/* ============================= BELEZA ============================= */
// Skin care (rotina, armário, testes) e perfumes (coleção, desejos/amostras).
// Um documento só no Firestore (BEAUTY_ROW_ID), sincronizado como Estudos e
// incluído no backup diário. Nada aqui depende de IA.
const BEAUTY_STORAGE_KEY = "ritmo-beauty-v1";
const BEAUTY_ROW_ID = 5;
const BEAUTY_WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];
const BEAUTY_WEEKDAY_NAMES = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const BEAUTY_CATEGORIES = ["Limpeza", "Tônico", "Sérum", "Hidratante", "Protetor solar", "Esfoliante", "Máscara", "Área dos olhos", "Demaquilante", "Cabelo", "Outro"];
const BEAUTY_LEVELS = [["cheio", "Cheio"], ["metade", "Metade"], ["fim", "No fim"]];
const BEAUTY_HAIR_ACTIONS = ["Lavar cabelo", "Hidratação", "Nutrição", "Reconstrução", "Umectação", "Finalização"];
const PERFUME_FAMILIES = ["Cítrico", "Aquático", "Verde", "Floral", "Frutado", "Fougère", "Chipre", "Amadeirado", "Oriental / Âmbar", "Gourmand", "Couro", "Especiado"];
const PERFUME_CONCENTRATIONS = ["Body splash", "Colônia", "EDT", "EDP", "Parfum", "Extrait"];
const PERFUME_FORMATS = [["frasco", "Frasco"], ["decant", "Decant"], ["amostra", "Amostra"]];
const TRIAL_DAYS = 28;
const SHOPPING_CATEGORIES = ["Skin care", "Cabelo", "Corpo", "Maquiagem", "Perfume", "Unhas", "Outro"];
const TRIAL_METRICS = [["oil", "Oleosidade"], ["irritation", "Irritação"], ["breakouts", "Espinhas"]];
// Teste de cabelo: registro por lavagem. O terceiro valor diz se nota alta é
// boa (1) ou ruim (-1), para a comparação com o "antes".
const HAIR_TRIAL_METRICS = [["shine", "Brilho", 1], ["softness", "Maciez", 1], ["definition", "Definição", 1], ["frizz", "Frizz", -1], ["rootOil", "Oleosidade na raiz", -1]];
const HAIR_TRIAL_WASHES = 8;
let beautyTab = "routine";
let beautyEditingRoutine = false;
let beautyEditingProductId = null;
let beautyEditingPerfumeId = null;

function defaultBeautyState() {
  return {
    steps: [
      { id: "am-limpeza", name: "Limpeza", period: "am", days: [] },
      { id: "am-hidratante", name: "Hidratante", period: "am", days: [] },
      { id: "am-protetor", name: "Protetor solar", period: "am", days: [] },
      { id: "pm-limpeza", name: "Limpeza", period: "pm", days: [] },
      { id: "pm-hidratante", name: "Hidratante", period: "pm", days: [] }
    ],
    routineLog: {},
    nightReminder: "",
    hairLog: {},
    depilation: { lastDate: "", intervalDays: 30, method: "", notes: "" },
    products: [],
    trials: [],
    perfumes: [],
    wishlist: [],
    shopping: [],
    shoppingSkip: [],
    priceHistory: []
  };
}

function normalizeBeauty(raw) {
  const base = defaultBeautyState();
  if (!raw || typeof raw !== "object") return base;
  const str = (v, max = 200) => String(v == null ? "" : v).slice(0, max);
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
  const levelKeys = BEAUTY_LEVELS.map((l) => l[0]);

  const steps = Array.isArray(raw.steps)
    ? raw.steps.map((s) => ({
        id: str(s && s.id, 80) || makeId(),
        name: str(s && s.name, 80).trim(),
        period: s && s.period === "pm" ? "pm" : "am",
        days: (Array.isArray(s && s.days) ? s.days : []).map(Number).filter((d) => d >= 0 && d <= 6)
      })).filter((s) => s.name)
    : base.steps;

  // Guarda só os últimos 120 dias de marcações da rotina.
  const cutoff = toIsoDate(new Date(Date.now() - 120 * 86400000));
  const routineLog = {};
  Object.entries(raw.routineLog && typeof raw.routineLog === "object" ? raw.routineLog : {}).forEach(([date, ids]) => {
    if (isoDate(date) && date >= cutoff && Array.isArray(ids)) routineLog[date] = ids.map((id) => str(id, 80)).filter(Boolean);
  });

  const hairLog = {};
  Object.entries(raw.hairLog && typeof raw.hairLog === "object" ? raw.hairLog : {}).forEach(([date, actions]) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Array.isArray(actions)) {
      hairLog[date] = actions.filter((action) => BEAUTY_HAIR_ACTIONS.includes(action));
    }
  });
  const depilation = raw.depilation && typeof raw.depilation === "object" ? raw.depilation : {};
  return {
    steps,
    routineLog,
    nightReminder: /^\d{2}:\d{2}$/.test(String(raw.nightReminder || "")) ? raw.nightReminder : "",
    hairLog,
    depilation: {
      lastDate: isoDate(depilation.lastDate),
      intervalDays: Math.max(1, Math.min(365, Math.round(num(depilation.intervalDays) || 30))),
      method: str(depilation.method, 80),
      notes: str(depilation.notes, 300)
    },
    products: (Array.isArray(raw.products) ? raw.products : []).map((p) => ({
      id: str(p && p.id, 80) || makeId(),
      name: str(p && p.name, 120).trim(),
      brand: str(p && p.brand, 80),
      category: oneOf(p && p.category, BEAUTY_CATEGORIES, "Outro"),
      active: str(p && p.active, 120),
      openedAt: isoDate(p && p.openedAt),
      paoMonths: Math.max(0, Math.min(60, Math.round(num(p && p.paoMonths)))),
      level: oneOf(p && p.level, levelKeys, "cheio"),
      price: Math.max(0, num(p && p.price)),
      store: str(p && p.store, 120),
      createdAt: num(p && p.createdAt) || Date.now()
    })).filter((p) => p.name),
    trials: (Array.isArray(raw.trials) ? raw.trials : []).map((t) => {
      // kind: "skin" (diário, 28 dias) ou "hair" (por lavagem). Testes antigos
      // não tinham o campo e eram todos de pele.
      const kind = t && t.kind === "hair" ? "hair" : "skin";
      const metrics = kind === "hair" ? HAIR_TRIAL_METRICS : TRIAL_METRICS;
      const scores = (e) => {
        const out = {};
        metrics.forEach(([key]) => { const v = Math.round(num(e && e[key])); if (v >= 1 && v <= 5) out[key] = v; });
        return out;
      };
      const entries = {};
      Object.entries(t && t.entries && typeof t.entries === "object" ? t.entries : {}).forEach(([date, e]) => {
        if (!isoDate(date) || !e) return;
        entries[date] = scores(e);
        if (kind === "hair") {
          const lasted = Math.round(num(e.lasted));
          if (lasted >= 1 && lasted <= 7) entries[date].lasted = lasted;
          if (e.note) entries[date].note = str(e.note, 200);
        }
      });
      return {
        id: str(t && t.id, 80) || makeId(),
        productId: str(t && t.productId, 80),
        kind,
        startDate: isoDate(t && t.startDate) || today(),
        baseline: kind === "hair" ? scores(t && t.baseline) : {},
        entries,
        decision: oneOf(t && t.decision, ["", "fica", "sai"], ""),
        verdict: str(t && t.verdict, 300)
      };
    }).filter((t) => t.productId),
    perfumes: (Array.isArray(raw.perfumes) ? raw.perfumes : []).map((p) => ({
      id: str(p && p.id, 80) || makeId(),
      name: str(p && p.name, 120).trim(),
      brand: str(p && p.brand, 80),
      concentration: oneOf(p && p.concentration, PERFUME_CONCENTRATIONS, ""),
      family: oneOf(p && p.family, PERFUME_FAMILIES, ""),
      notesTop: str(p && p.notesTop, 200),
      notesHeart: str(p && p.notesHeart, 200),
      notesBase: str(p && p.notesBase, 200),
      format: oneOf(p && p.format, PERFUME_FORMATS.map((f) => f[0]), "frasco"),
      level: oneOf(p && p.level, levelKeys, "cheio"),
      price: Math.max(0, num(p && p.price)),
      wears: [...new Set((Array.isArray(p && p.wears) ? p.wears : []).filter(isoDate))].sort().slice(-400),
      createdAt: num(p && p.createdAt) || Date.now()
    })).filter((p) => p.name),
    wishlist: (Array.isArray(raw.wishlist) ? raw.wishlist : []).map((w) => ({
      id: str(w && w.id, 80) || makeId(),
      name: str(w && w.name, 120).trim(),
      brand: str(w && w.brand, 80),
      kind: w && w.kind === "amostra" ? "amostra" : "desejo",
      tested: Boolean(w && w.tested),
      rating: Math.max(0, Math.min(5, Math.round(num(w && w.rating)))),
      notes: str(w && w.notes, 300)
    })).filter((w) => w.name),
    // Lista de compras. productId/perfumeId ligam o item ao armário/coleção:
    // ao marcar como comprado, o produto volta a "Cheio".
    shopping: (Array.isArray(raw.shopping) ? raw.shopping : []).map((i) => ({
      id: str(i && i.id, 80) || makeId(),
      name: str(i && i.name, 120).trim(),
      brand: str(i && i.brand, 80),
      category: oneOf(i && i.category, SHOPPING_CATEGORIES, "Outro"),
      qty: Math.max(1, Math.min(99, Math.round(num(i && i.qty)) || 1)),
      price: Math.max(0, num(i && i.price)),
      store: str(i && i.store, 80).trim(),
      productId: str(i && i.productId, 80),
      perfumeId: str(i && i.perfumeId, 80),
      done: Boolean(i && i.done),
      doneAt: isoDate(i && i.doneAt),
      launched: Boolean(i && i.launched),
      createdAt: num(i && i.createdAt) || Date.now()
    })).filter((i) => i.name),
    // Sugestões que a pessoa dispensou ("não vou recomprar"). A chave inclui o
    // motivo, então a sugestão volta se o produto acabar de novo no futuro.
    shoppingSkip: [...new Set((Array.isArray(raw.shoppingSkip) ? raw.shoppingSkip : []).map((k) => str(k, 200)).filter(Boolean))].slice(-200),
    // Histórico de preços: uma linha por compra marcada (preço por unidade).
    priceHistory: (Array.isArray(raw.priceHistory) ? raw.priceHistory : []).map((h) => ({
      id: str(h && h.id, 80) || makeId(),
      name: str(h && h.name, 120).trim(),
      brand: str(h && h.brand, 80),
      price: Math.max(0, num(h && h.price)),
      store: str(h && h.store, 80).trim(),
      date: isoDate(h && h.date)
    })).filter((h) => h.name && h.price > 0).slice(-400)
  };
}

let beautyState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(BEAUTY_STORAGE_KEY) || "null");
    if (stored) return normalizeBeauty(stored);
  } catch {}
  return defaultBeautyState();
})();

function saveBeauty() {
  try { localStorage.setItem(BEAUTY_STORAGE_KEY, JSON.stringify(beautyState)); }
  catch (e) { console.warn("localStorage beleza cheio/quota:", e); }
  syncBeautyToCloud();
  updateBeautyNavCount();
  syncPushRemindersSoon();
}

function syncBeautyToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!beautyHydrated) return deferCloudWrite(BEAUTY_ROW_ID);
  fsSet(BEAUTY_ROW_ID, beautyState).catch((error) => console.warn("Beauty sync error:", error));
}

function applyBeautyRemote(data) {
  beautyHydrated = true;
  if (!data) return;
  if (isTypingNow()) { retryRemoteApplyLater("beauty", () => applyBeautyRemote(data)); return; }
  beautyState = normalizeBeauty(data);
  localStorage.setItem(BEAUTY_STORAGE_KEY, JSON.stringify(beautyState));
  updateBeautyNavCount();
  if (currentView === "beauty") {
    const scrollBefore = window.scrollY;
    renderBeauty();
    if (scrollBefore > 0) window.scrollTo({ top: scrollBefore });
  }
  syncPushRemindersSoon();
}

function listenToBeauty() {
  if (!fsDb) return;
  return fsWatch(BEAUTY_ROW_ID, (data) => {
    if (data) applyBeautyRemote(data);
    else beautyHydrated = true;
  });
}

// ---- Rotina ----
function beautyIsoDay(date) { return toIsoDate(date); }
function beautyDateFromIso(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function beautyStepsFor(period, date) {
  const weekday = date.getDay();
  return beautyState.steps.filter((s) => s.period === period && (!s.days.length || s.days.includes(weekday)));
}
function beautyDoneIds(iso) { return beautyState.routineLog[iso] || []; }
function beautyPeriodComplete(period, iso) {
  const steps = beautyStepsFor(period, beautyDateFromIso(iso));
  if (!steps.length) return false;
  const done = beautyDoneIds(iso);
  return steps.every((s) => done.includes(s.id));
}
function beautyStreak(period) {
  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);
  // Se hoje ainda não está completo, a sequência conta até ontem.
  if (!beautyPeriodComplete(period, beautyIsoDay(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  for (let i = 0; i < 120; i++) {
    const iso = beautyIsoDay(cursor);
    const steps = beautyStepsFor(period, cursor);
    if (steps.length) {
      if (!beautyPeriodComplete(period, iso)) break;
      streak++;
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}
function beautyPendingToday() {
  const iso = today();
  const done = beautyDoneIds(iso);
  return ["am", "pm"].reduce((n, p) => n + beautyStepsFor(p, new Date()).filter((s) => !done.includes(s.id)).length, 0);
}
function updateBeautyNavCount() {
  const el = $("#beautyCount");
  if (!el) return;
  const pending = beautyPendingToday();
  el.textContent = pending;
  el.dataset.empty = pending === 0 ? "true" : "false";
}
function beautyDaysLabel(days) {
  if (!days.length || days.length === 7) return "todos os dias";
  return [...days].sort((a, b) => a - b).map((d) => BEAUTY_WEEKDAY_NAMES[d]).join(" · ");
}

// ---- Armário ----
function beautyAddMonths(iso, months) {
  const d = beautyDateFromIso(iso);
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() < day) d.setDate(0); // 31/jan + 1 mês = 28/fev
  return beautyIsoDay(d);
}
function beautyProductExpiry(p) {
  if (!p.openedAt || !p.paoMonths) return null;
  const expiresAt = beautyAddMonths(p.openedAt, p.paoMonths);
  const days = Math.round((beautyDateFromIso(expiresAt) - beautyDateFromIso(today())) / 86400000);
  return { expiresAt, days };
}
function beautyExpiryChip(p) {
  if (!p.openedAt) return `<span class="beauty-chip">Fechado</span>`;
  const exp = beautyProductExpiry(p);
  if (!exp) return `<span class="beauty-chip">Aberto em ${escapeHtml(formatDateWithYear(p.openedAt))}</span>`;
  if (exp.days < 0) return `<span class="beauty-chip danger">Venceu há ${Math.abs(exp.days)} ${Math.abs(exp.days) === 1 ? "dia" : "dias"}</span>`;
  if (exp.days <= 30) return `<span class="beauty-chip warn">Vence em ${exp.days} ${exp.days === 1 ? "dia" : "dias"}</span>`;
  return `<span class="beauty-chip ok">Válido até ${escapeHtml(formatDateWithYear(exp.expiresAt))}</span>`;
}
// Com o ano: validades, testes de produto e quitações podem cruzar o ano.
function formatDateWithYear(iso) {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" }).format(beautyDateFromIso(iso));
}
function formatMoneyBRL(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value || 0);
}
function beautyProductName(id) {
  const p = beautyState.products.find((x) => x.id === id);
  return p ? p.name + (p.brand ? " · " + p.brand : "") : "Produto removido";
}

// ---- Perfumes ----
function perfumeLastWorn(p) { return p.wears.length ? p.wears[p.wears.length - 1] : ""; }
function perfumeDaysSinceWorn(p) {
  const last = perfumeLastWorn(p);
  if (!last) return null;
  return Math.round((beautyDateFromIso(today()) - beautyDateFromIso(last)) / 86400000);
}
function perfumeWeatherBand(temp) {
  if (temp >= 26) return { label: "calor", families: ["Cítrico", "Aquático", "Verde", "Frutado", "Floral"] };
  if (temp >= 18) return { label: "temperatura amena", families: ["Floral", "Frutado", "Fougère", "Chipre", "Verde", "Amadeirado"] };
  return { label: "frio", families: ["Oriental / Âmbar", "Gourmand", "Amadeirado", "Couro", "Especiado"] };
}
// Temperatura usada para escolher o perfume: a média do dia de hoje, não a da
// hora (de manhã cedo estaria sempre "frio", à tarde sempre "calor"). Ordem:
// média informada pela previsão → média entre mínima e máxima → a de agora.
function perfumeDayTemperature() {
  if (!weatherData) return null;
  const finite = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
  const days = Array.isArray(weatherData.forecast) ? weatherData.forecast : [];
  const day = days.find((f) => String(f.date || "").slice(0, 10) === today());
  if (day) {
    const min = finite(day.min);
    const max = finite(day.max);
    const mean = finite(day.mean);
    if (mean !== null) return { temp: mean, min, max, fromDay: true };
    if (min !== null && max !== null) return { temp: (min + max) / 2, min, max, fromDay: true };
  }
  const now = finite(weatherData.current && weatherData.current.temperature);
  return now === null ? null : { temp: now, min: null, max: null, fromDay: false };
}
function perfumeSuggestions() {
  const day = perfumeDayTemperature();
  if (!day) return { temp: null, band: null, list: [] };
  const band = perfumeWeatherBand(day.temp);
  const list = beautyState.perfumes
    .filter((p) => band.families.includes(p.family))
    .sort((a, b) => (perfumeLastWorn(a) || "0").localeCompare(perfumeLastWorn(b) || "0"))
    .slice(0, 3);
  return { temp: day.temp, min: day.min, max: day.max, fromDay: day.fromDay, band, list };
}

// ---- Render ----
function renderBeauty() {
  if (currentView !== "beauty") return;
  updateBeautyNavCount();
  $$("#beautyTabs .beauty-tab").forEach((t) => {
    const active = t.dataset.beautyTab === beautyTab;
    t.classList.toggle("active", active);
    t.setAttribute("aria-selected", active ? "true" : "false");
  });
  const shopTab = $("#beautyTabs [data-beauty-tab='shopping']");
  if (shopTab) {
    const n = beautyShoppingPendingCount();
    shopTab.innerHTML = "Compras" + (n ? ` <span class="beauty-tab-count">${n}</span>` : "");
  }
  const panel = $("#beautyPanel");
  if (!panel) return;
  const renderers = {
    routine: renderBeautyRoutine,
    hair: renderBeautyHair,
    closet: renderBeautyCloset,
    trials: renderBeautyTrials,
    perfumes: renderBeautyPerfumes,
    wishlist: renderBeautyWishlist,
    shopping: renderBeautyShopping
  };
  panel.innerHTML = (renderers[beautyTab] || renderBeautyRoutine)();
}

function beautyAddDays(iso, days) {
  const date = beautyDateFromIso(iso);
  date.setDate(date.getDate() + Number(days || 0));
  return beautyIsoDay(date);
}

function renderBeautyHair() {
  const iso = today();
  const done = new Set(beautyState.hairLog[iso] || []);
  const depilation = beautyState.depilation || {};
  const nextDate = depilation.lastDate ? beautyAddDays(depilation.lastDate, depilation.intervalDays || 30) : "";
  const daysToNext = nextDate ? Math.round((beautyDateFromIso(nextDate) - beautyDateFromIso(iso)) / 86400000) : null;
  const hairProducts = beautyState.products.filter((p) => p.category === "Cabelo");
  const depilationStatus = !nextDate ? "Ainda não há uma data registrada." : daysToNext < 0 ? `Atrasada há ${Math.abs(daysToNext)} dias.` : daysToNext === 0 ? "Está prevista para hoje." : `Próxima em ${daysToNext} dias.`;

  return `
    <div class="beauty-panel-head">
      <div><h2>Cabelo &amp; corpo</h2><p>Cuidados capilares e acompanhamento da depilação em um só lugar.</p></div>
    </div>
    <div class="beauty-grid-2">
      <article class="beauty-card beauty-hair-care">
        <header class="beauty-card-head"><h3>💆 Cuidados com o cabelo</h3><span class="beauty-progress">${done.size}/${BEAUTY_HAIR_ACTIONS.length}</span></header>
        <p class="beauty-muted">Marque o que você fez hoje para acompanhar sua rotina.</p>
        <ul class="beauty-checklist">${BEAUTY_HAIR_ACTIONS.map((action) => `
          <li><label class="beauty-check${done.has(action) ? " done" : ""}">
            <input type="checkbox" data-beauty-hair-care="${escapeHtml(action)}" ${done.has(action) ? "checked" : ""} />
            <span>${escapeHtml(action)}</span>
          </label></li>`).join("")}</ul>
      </article>
      <form class="beauty-card beauty-depilation" id="beautyDepilationForm">
        <header class="beauty-card-head"><h3>✨ Depilação</h3><span class="beauty-progress">${nextDate ? formatShortDate(nextDate) : "Sem data"}</span></header>
        <p class="beauty-muted">${depilationStatus}</p>
        <div class="beauty-inline-fields">
          <label>Última depilação<input name="lastDate" type="date" value="${escapeHtml(depilation.lastDate || "")}" /></label>
          <label>Intervalo em dias<input name="intervalDays" type="number" min="1" max="365" value="${depilation.intervalDays || 30}" /></label>
        </div>
        <label>Método
          <select name="method"><option value="">Não informado</option>${["Cera", "Lâmina", "Creme depilatório", "Laser", "Linha", "Outro"].map((method) => `<option${depilation.method === method ? " selected" : ""}>${method}</option>`).join("")}</select>
        </label>
        <label>Observações<textarea name="notes" maxlength="300" placeholder="Ex.: pernas, axilas, próxima sessão...">${escapeHtml(depilation.notes || "")}</textarea></label>
        <button type="submit" class="primary-button beauty-primary">Salvar depilação</button>
      </form>
    </div>
    ${beautyState.trials.filter((t) => t.kind === "hair" && !t.decision).map((t) => {
      const washes = hairTrialWashes(t);
      const washedToday = washes.includes(iso);
      return `<article class="beauty-card hair-trial-mini">
        <div><strong>🧪 Em teste: ${escapeHtml(beautyProductName(t.productId))}</strong><small>${washes.length ? `Lavagem ${Math.min(washes.length, HAIR_TRIAL_WASHES)} de ${HAIR_TRIAL_WASHES}` : "Ainda sem lavagem"}${washedToday ? " · a de hoje já foi registrada" : ""}</small></div>
        <button type="button" class="${washedToday ? "secondary-button" : "primary-button beauty-primary"}" data-beauty-goto="trials">${washedToday ? "Ver teste" : "Registrar lavagem"}</button>
      </article>`;
    }).join("")}
    <section class="beauty-group beauty-hair-products">
      <div class="beauty-panel-head"><div><h3 class="beauty-group-title">Produtos de cabelo no armário</h3><p class="beauty-muted">Shampoos, máscaras, óleos e finalizadores ficam junto dos demais produtos.</p></div><button type="button" class="primary-button beauty-primary" data-beauty-action="new-hair-product">+ Produto de cabelo</button></div>
      ${hairProducts.length ? `<div class="beauty-cards">${hairProducts.map((p) => `<article class="beauty-card beauty-item"><div class="beauty-item-top"><div class="beauty-item-name"><strong>${escapeHtml(p.name)}</strong>${p.brand ? `<small>${escapeHtml(p.brand)}</small>` : ""}</div><button type="button" class="beauty-link" data-beauty-edit-product="${escapeHtml(p.id)}">Editar</button></div><div class="beauty-chips">${beautyExpiryChip(p)}${p.active ? `<span class="beauty-chip">${escapeHtml(p.active)}</span>` : ""}</div><div class="beauty-item-foot"><div class="beauty-seg" role="group" aria-label="Quanto resta de ${escapeHtml(p.name)}">${BEAUTY_LEVELS.map(([key, label]) => `<button type="button" data-beauty-level="${key}" data-product-id="${escapeHtml(p.id)}" aria-pressed="${p.level === key}">${label}</button>`).join("")}</div>${p.openedAt ? "" : `<button type="button" class="beauty-link" data-beauty-opened="${escapeHtml(p.id)}">Abri hoje</button>`}</div></article>`).join("")}</div>` : `<div class="beauty-empty"><strong>Nenhum produto de cabelo cadastrado</strong><p>Adicione shampoo, máscara, óleo, creme ou outro produto pela opção acima.</p></div>`}
    </section>`;
}

function renderBeautyRoutine() {
  const now = new Date();
  const iso = today();
  const done = beautyDoneIds(iso);
  const weekdayName = new Intl.DateTimeFormat("pt-BR", { weekday: "long" }).format(now);
  const periodCard = (period, title, icon) => {
    const steps = beautyStepsFor(period, now);
    const doneCount = steps.filter((s) => done.includes(s.id)).length;
    const streak = beautyStreak(period);
    return `<article class="beauty-card beauty-routine-card">
      <header class="beauty-card-head">
        <h3>${icon} ${title}</h3>
        <span class="beauty-progress">${doneCount}/${steps.length}</span>
      </header>
      ${steps.length ? `<ul class="beauty-checklist">${steps.map((s) => `
        <li><label class="beauty-check${done.includes(s.id) ? " done" : ""}">
          <input type="checkbox" data-beauty-step="${escapeHtml(s.id)}" ${done.includes(s.id) ? "checked" : ""} />
          <span>${escapeHtml(s.name)}</span>
          ${s.days.length && s.days.length < 7 ? `<small>${escapeHtml(beautyDaysLabel(s.days))}</small>` : ""}
        </label></li>`).join("")}</ul>`
        : `<p class="beauty-muted">Nenhum passo para ${escapeHtml(weekdayName)}.</p>`}
      <p class="beauty-streak">${streak > 0 ? `🔥 ${streak} ${streak === 1 ? "dia seguido" : "dias seguidos"} completos` : "Complete hoje para começar uma sequência"}</p>
    </article>`;
  };

  const editor = beautyEditingRoutine ? `
    <article class="beauty-card beauty-editor">
      <header class="beauty-card-head"><h3>Passos da rotina</h3><button type="button" class="secondary-button" data-beauty-action="close-routine-editor">Concluir edição</button></header>
      <p class="beauty-muted">Deixe os dias em branco para usar todos os dias. Ex.: retinol só em S, Q, S à noite; esfoliação só no sábado.</p>
      ${["am", "pm"].map((period) => `
        <h4>${period === "am" ? "☀ Manhã" : "🌙 Noite"}</h4>
        <div class="beauty-step-rows">
          ${beautyState.steps.filter((s) => s.period === period).map((s) => `
            <div class="beauty-step-row">
              <input type="text" value="${escapeHtml(s.name)}" maxlength="80" data-beauty-step-name="${escapeHtml(s.id)}" aria-label="Nome do passo" />
              <div class="beauty-weekdays" role="group" aria-label="Dias de ${escapeHtml(s.name)}">
                ${BEAUTY_WEEKDAYS.map((letter, d) => `<button type="button" class="beauty-day${s.days.includes(d) ? " on" : ""}" data-beauty-day="${d}" data-step-id="${escapeHtml(s.id)}" aria-pressed="${s.days.includes(d)}" title="${BEAUTY_WEEKDAY_NAMES[d]}">${letter}</button>`).join("")}
              </div>
              <div class="beauty-step-tools">
                <button type="button" class="icon-button" data-beauty-move="${escapeHtml(s.id)}" data-dir="-1" aria-label="Subir">↑</button>
                <button type="button" class="icon-button" data-beauty-move="${escapeHtml(s.id)}" data-dir="1" aria-label="Descer">↓</button>
                <button type="button" class="icon-button" data-beauty-remove-step="${escapeHtml(s.id)}" aria-label="Remover passo">×</button>
              </div>
            </div>`).join("")}
        </div>
        <button type="button" class="beauty-link" data-beauty-add-step="${period}">+ Adicionar passo ${period === "am" ? "da manhã" : "da noite"}</button>`).join("")}
      <label class="beauty-reminder-field">Lembrete da rotina da noite
        <input type="time" value="${escapeHtml(beautyState.nightReminder)}" data-beauty-night-reminder />
        <small>${isPushEnabledHere() ? "Chega por notificação só se a rotina da noite ainda não estiver marcada." : "Para receber com o app fechado, ative \"Lembretes no aparelho\" no menu."}</small>
      </label>
    </article>` : "";

  return `
    <div class="beauty-panel-head">
      <div><h2>Rotina de hoje</h2><p>${escapeHtml(weekdayName.charAt(0).toUpperCase() + weekdayName.slice(1))} · os passos mudam conforme o dia da semana</p></div>
      ${beautyEditingRoutine ? "" : `<button type="button" class="secondary-button" data-beauty-action="open-routine-editor">Editar rotina</button>`}
    </div>
    <div class="beauty-grid-2">
      ${periodCard("am", "Manhã", "☀")}
      ${periodCard("pm", "Noite", "🌙")}
    </div>
    ${editor}`;
}

function renderBeautyCloset() {
  const products = [...beautyState.products];
  const restock = products.filter((p) => p.level === "fim");
  const expiring = products.filter((p) => { const e = beautyProductExpiry(p); return e && e.days <= 30; });
  products.sort((a, b) => BEAUTY_CATEGORIES.indexOf(a.category) - BEAUTY_CATEGORIES.indexOf(b.category) || a.name.localeCompare(b.name));
  const byCategory = {};
  products.forEach((p) => { (byCategory[p.category] = byCategory[p.category] || []).push(p); });

  return `
    <div class="beauty-panel-head">
      <div><h2>Armário</h2><p>${products.length} ${products.length === 1 ? "produto" : "produtos"}${expiring.length ? ` · ${expiring.length} perto de vencer ou vencido${expiring.length === 1 ? "" : "s"}` : ""}</p></div>
      <button type="button" class="primary-button beauty-primary" data-beauty-action="new-product">+ Produto</button>
    </div>
    ${restock.length ? `
      <article class="beauty-card beauty-restock">
        <header class="beauty-card-head"><h3>🛒 Lista de recompra</h3><button type="button" class="beauty-link" data-beauty-goto="shopping">Ver lista de compras →</button></header>
        <ul class="beauty-list">${restock.map((p) => `
          <li class="beauty-list-row">
            <div><strong>${escapeHtml(p.name)}</strong><small>${[p.brand, p.price ? formatMoneyBRL(p.price) : "", p.store].filter(Boolean).map(escapeHtml).join(" · ") || "Sem preço ou loja anotados"}</small></div>
            <button type="button" class="secondary-button" data-beauty-bought="${escapeHtml(p.id)}">Comprei</button>
          </li>`).join("")}</ul>
      </article>` : ""}
    ${products.length ? Object.entries(byCategory).map(([category, items]) => `
      <section class="beauty-group">
        <h3 class="beauty-group-title">${escapeHtml(category)}</h3>
        <div class="beauty-cards">${items.map((p) => `
          <article class="beauty-card beauty-item">
            <div class="beauty-item-top">
              <div class="beauty-item-name"><strong>${escapeHtml(p.name)}</strong>${p.brand ? `<small>${escapeHtml(p.brand)}</small>` : ""}</div>
              <button type="button" class="beauty-link" data-beauty-edit-product="${escapeHtml(p.id)}">Editar</button>
            </div>
            <div class="beauty-chips">
              ${beautyExpiryChip(p)}
              ${p.active ? `<span class="beauty-chip">${escapeHtml(p.active)}</span>` : ""}
              ${p.paoMonths ? `<span class="beauty-chip pao" title="Validade depois de aberto">${p.paoMonths}M</span>` : ""}
            </div>
            <div class="beauty-item-foot">
              <div class="beauty-seg" role="group" aria-label="Quanto resta de ${escapeHtml(p.name)}">
                ${BEAUTY_LEVELS.map(([key, label]) => `<button type="button" data-beauty-level="${key}" data-product-id="${escapeHtml(p.id)}" aria-pressed="${p.level === key}">${label}</button>`).join("")}
              </div>
              ${p.openedAt ? "" : `<button type="button" class="beauty-link" data-beauty-opened="${escapeHtml(p.id)}">Abri hoje</button>`}
            </div>
          </article>`).join("")}</div>
      </section>`).join("")
    : `<div class="beauty-empty"><strong>Seu armário está vazio</strong><p>Cadastre os produtos com a data em que abriu e a validade depois de aberto (o potinho "6M" ou "12M" no rótulo). O Ritmo avisa quando estiverem perto de vencer.</p></div>`}`;
}

function renderBeautyTrials() {
  const iso = today();
  const active = beautyState.trials.filter((t) => !t.decision);
  const finished = beautyState.trials.filter((t) => t.decision);
  const testable = beautyState.products.filter((p) => !active.some((t) => t.productId === p.id));

  const trialCard = (t) => {
    if (t.kind === "hair") return hairTrialCard(t);
    const day = Math.floor((beautyDateFromIso(iso) - beautyDateFromIso(t.startDate)) / 86400000) + 1;
    const entry = t.entries[iso] || {};
    const weeks = [0, 1, 2, 3].map((w) => {
      const dates = Object.keys(t.entries).filter((d) => {
        const idx = Math.floor((beautyDateFromIso(d) - beautyDateFromIso(t.startDate)) / 86400000);
        return idx >= w * 7 && idx < (w + 1) * 7;
      });
      const avg = {};
      TRIAL_METRICS.forEach(([key]) => {
        const values = dates.map((d) => t.entries[d][key]).filter(Boolean);
        avg[key] = values.length ? (values.reduce((a, b) => a + b, 0) / values.length) : null;
      });
      return avg;
    });
    return `<article class="beauty-card beauty-trial">
      <header class="beauty-card-head">
        <h3>${escapeHtml(beautyProductName(t.productId))}</h3>
        <span class="beauty-progress">Dia ${Math.max(1, Math.min(day, TRIAL_DAYS))} de ${TRIAL_DAYS}</span>
      </header>
      <div class="beauty-trial-today">
        <p class="beauty-muted">Como está a pele hoje? 1 = nada, 5 = muito</p>
        ${TRIAL_METRICS.map(([key, label]) => `
          <div class="beauty-scale-row">
            <span>${label}</span>
            <div class="beauty-scale" role="group" aria-label="${label} hoje">
              ${[1, 2, 3, 4, 5].map((v) => `<button type="button" data-trial="${escapeHtml(t.id)}" data-metric="${key}" data-value="${v}" aria-pressed="${entry[key] === v}">${v}</button>`).join("")}
            </div>
          </div>`).join("")}
      </div>
      <div class="beauty-table-wrap">
        <table class="beauty-table">
          <thead><tr><th scope="col">Média</th>${weeks.map((_, i) => `<th scope="col">Sem. ${i + 1}</th>`).join("")}</tr></thead>
          <tbody>${TRIAL_METRICS.map(([key, label]) => `<tr><th scope="row">${label}</th>${weeks.map((w) => `<td>${w[key] == null ? "–" : w[key].toFixed(1).replace(".", ",")}</td>`).join("")}</tr>`).join("")}</tbody>
        </table>
      </div>
      <div class="beauty-trial-actions">
        ${day >= TRIAL_DAYS ? `<p class="beauty-muted">As 4 semanas terminaram. O produto fica?</p>` : ""}
        <button type="button" class="secondary-button" data-trial-decide="${escapeHtml(t.id)}" data-decision="fica">Fica na rotina</button>
        <button type="button" class="secondary-button" data-trial-decide="${escapeHtml(t.id)}" data-decision="sai">Não ficou</button>
        <button type="button" class="beauty-link danger" data-trial-remove="${escapeHtml(t.id)}">Cancelar teste</button>
      </div>
    </article>`;
  };

  return `
    <div class="beauty-panel-head">
      <div><h2>Teste de produto novo</h2><p>Decida com base no que aconteceu, e não na memória. Pele: registro diário por 4 semanas. Cabelo: notas a cada lavagem, comparadas com o antes.</p></div>
    </div>
    <article class="beauty-card beauty-inline-form">
      ${testable.length ? `
        <label>Produto
          <select id="beautyTrialProduct">${testable.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml((p.category === "Cabelo" ? "💇 " : "") + p.name + (p.brand ? " · " + p.brand : ""))}</option>`).join("")}</select>
        </label>
        <button type="button" class="primary-button beauty-primary" data-beauty-action="start-trial">Começar teste hoje</button>
        <p class="beauty-muted beauty-trial-kinds">Pele: registro diário por 4 semanas. Cabelo (💇, categoria Cabelo no Armário): registro a cada lavagem, por ${HAIR_TRIAL_WASHES} lavagens, comparando com o cabelo antes do produto.</p>`
        : `<p class="beauty-muted">Cadastre o produto no Armário para começar um teste.</p>`}
      <button type="button" class="beauty-link" data-beauty-action="new-hair-product">+ Cadastrar produto de cabelo</button>
    </article>
    ${active.map(trialCard).join("")}
    ${finished.length ? `
      <section class="beauty-group">
        <h3 class="beauty-group-title">Testes concluídos</h3>
        <ul class="beauty-list">${finished.map((t) => `
          <li class="beauty-list-row">
            <div><strong>${t.kind === "hair" ? "💇 " : ""}${escapeHtml(beautyProductName(t.productId))}</strong><small>Começou em ${escapeHtml(formatDateWithYear(t.startDate))} · ${t.kind === "hair" ? hairTrialWashes(t).length + (hairTrialWashes(t).length === 1 ? " lavagem" : " lavagens") + escapeHtml(hairTrialSummary(t)) : Object.keys(t.entries).length + " registros"}</small>${t.verdict ? `<small class="beauty-trial-verdict">“${escapeHtml(t.verdict)}”</small>` : ""}</div>
            <span class="beauty-chip ${t.decision === "fica" ? "ok" : "danger"}">${t.decision === "fica" ? "Ficou" : "Não ficou"}</span>
          </li>`).join("")}</ul>
      </section>` : ""}`;
}

// ---- Teste de produto de cabelo ----
function hairTrialWashes(t) {
  return Object.keys(t.entries).filter((d) => HAIR_TRIAL_METRICS.some(([k]) => t.entries[d][k])).sort();
}
function hairTrialAverage(t, dates, key) {
  const values = dates.map((d) => t.entries[d][key]).filter(Boolean);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}
// Comparação com o "antes": positivo = melhorou, negativo = piorou (já
// considerando se nota alta é boa ou ruim no critério).
function hairTrialDelta(t, key, dir) {
  const before = t.baseline[key];
  const after = hairTrialAverage(t, hairTrialWashes(t), key);
  if (!before || after == null) return null;
  return (after - before) * dir;
}
function hairTrialSummary(t) {
  const better = HAIR_TRIAL_METRICS.filter(([k, , dir]) => (hairTrialDelta(t, k, dir) || 0) >= 0.5).map(([, label]) => label.toLowerCase());
  const worse = HAIR_TRIAL_METRICS.filter(([k, , dir]) => (hairTrialDelta(t, k, dir) || 0) <= -0.5).map(([, label]) => label.toLowerCase());
  const parts = [];
  if (better.length) parts.push("melhorou " + better.join(", "));
  if (worse.length) parts.push("piorou " + worse.join(", "));
  return parts.length ? " · " + parts.join("; ") : "";
}
function hairTrialCard(t) {
  const iso = today();
  const washes = hairTrialWashes(t);
  const washedToday = washes.includes(iso);
  const count = washes.length;
  const entry = t.entries[iso] || {};
  const hasBaseline = HAIR_TRIAL_METRICS.some(([k]) => t.baseline[k]);
  const lastPast = [...washes].reverse().find((d) => d < iso) || "";
  const firstHalf = washes.slice(0, HAIR_TRIAL_WASHES / 2);
  const secondHalf = washes.slice(HAIR_TRIAL_WASHES / 2);
  const fmt = (v) => (v == null ? "–" : v.toFixed(1).replace(".", ","));
  const scaleRow = (key, label, attr, current) => `
    <div class="beauty-scale-row">
      <span>${label}</span>
      <div class="beauty-scale" role="group" aria-label="${label}">
        ${[1, 2, 3, 4, 5].map((v) => `<button type="button" ${attr} data-metric="${key}" data-value="${v}" aria-pressed="${current[key] === v}">${v}</button>`).join("")}
      </div>
    </div>`;
  const lastedAvg = hairTrialAverage(t, washes, "lasted");
  const trend = (key, dir) => {
    const delta = hairTrialDelta(t, key, dir);
    if (delta == null) return "–";
    return delta >= 0.5 ? `<span class="hair-trend up">▲ melhor</span>` : delta <= -0.5 ? `<span class="hair-trend down">▼ pior</span>` : `<span class="hair-trend same">= igual</span>`;
  };
  const summary = hairTrialSummary(t);
  return `<article class="beauty-card beauty-trial hair-trial">
    <header class="beauty-card-head">
      <h3>💇 ${escapeHtml(beautyProductName(t.productId))}</h3>
      <span class="beauty-progress">${count ? `Lavagem ${Math.min(count, HAIR_TRIAL_WASHES)} de ${HAIR_TRIAL_WASHES}` : "Ainda sem lavagem"}</span>
    </header>
    ${!count ? `
      <div class="beauty-trial-today hair-baseline">
        <p class="beauty-muted"><strong>Antes de começar:</strong> como está seu cabelo sem o produto? (1 = pouco, 5 = muito)</p>
        ${HAIR_TRIAL_METRICS.map(([key, label]) => scaleRow(key, label, `data-trial-baseline="${escapeHtml(t.id)}"`, t.baseline)).join("")}
      </div>` : ""}
    <div class="beauty-trial-today">
      <p class="beauty-muted">${washedToday ? "Lavagem de hoje registrada. Ajuste se quiser." : hasBaseline || count ? "Lavou com o produto hoje? Dê as notas depois de secar (1 = pouco, 5 = muito)." : "Depois da primeira lavagem com o produto, dê as notas aqui (1 = pouco, 5 = muito)."}</p>
      ${HAIR_TRIAL_METRICS.map(([key, label]) => scaleRow(key, label, `data-trial="${escapeHtml(t.id)}"`, entry)).join("")}
      ${washedToday ? `<label class="hair-trial-field">Como usou (opcional)
        <input type="text" maxlength="200" data-trial-note="${escapeHtml(t.id)}" value="${escapeHtml(entry.note || "")}" placeholder="Ex.: com leave-in, secagem natural, fitagem" />
      </label>` : ""}
    </div>
    ${lastPast ? `
      <div class="beauty-scale-row hair-lasted">
        <span>Quantos dias o cabelo ficou bom depois da lavagem de ${escapeHtml(formatShortDate(lastPast))}?</span>
        <div class="beauty-scale" role="group" aria-label="Dias que durou">
          ${[1, 2, 3, 4, 5, 6, 7].map((v) => `<button type="button" data-trial-lasted="${escapeHtml(t.id)}" data-date="${lastPast}" data-value="${v}" aria-pressed="${t.entries[lastPast].lasted === v}">${v === 7 ? "7+" : v}</button>`).join("")}
        </div>
      </div>` : ""}
    <div class="beauty-table-wrap">
      <table class="beauty-table">
        <thead><tr><th scope="col">Média</th><th scope="col">Antes</th><th scope="col">Lav. 1–4</th><th scope="col">Lav. 5–8</th><th scope="col">Resultado</th></tr></thead>
        <tbody>${HAIR_TRIAL_METRICS.map(([key, label, dir]) => `<tr><th scope="row">${label}${dir < 0 ? " <small>(menos é melhor)</small>" : ""}</th><td>${t.baseline[key] || "–"}</td><td>${fmt(hairTrialAverage(t, firstHalf, key))}</td><td>${fmt(hairTrialAverage(t, secondHalf, key))}</td><td>${trend(key, dir)}</td></tr>`).join("")}
        <tr><th scope="row">Dias bom depois de lavar</th><td>–</td><td>${fmt(hairTrialAverage(t, firstHalf, "lasted"))}</td><td>${fmt(hairTrialAverage(t, secondHalf, "lasted"))}</td><td>${lastedAvg == null ? "–" : fmt(lastedAvg) + " em média"}</td></tr></tbody>
      </table>
    </div>
    ${count ? `<details class="hair-trial-history"><summary>Lavagens registradas (${count})</summary><ul>${[...washes].reverse().map((d) => {
      const e = t.entries[d];
      return `<li><strong>${escapeHtml(formatShortDate(d))}</strong> ${HAIR_TRIAL_METRICS.filter(([k]) => e[k]).map(([k, label]) => `${escapeHtml(label.split(" ")[0])} ${e[k]}`).join(" · ")}${e.lasted ? ` · durou ${e.lasted === 7 ? "7+" : e.lasted} ${e.lasted === 1 ? "dia" : "dias"}` : ""}${e.note ? `<small>${escapeHtml(e.note)}</small>` : ""}</li>`;
    }).join("")}</ul></details>` : ""}
    <div class="beauty-trial-actions">
      ${count >= HAIR_TRIAL_WASHES ? `<p class="beauty-muted">As ${HAIR_TRIAL_WASHES} lavagens terminaram${summary ? ": " + escapeHtml(summary.slice(3)) : ""}. O produto fica?</p>` : ""}
      <label class="hair-trial-field">Veredito (opcional)
        <input type="text" maxlength="300" data-trial-verdict="${escapeHtml(t.id)}" value="${escapeHtml(t.verdict)}" placeholder="Ex.: ótimo no day-after, pesa na raiz" />
      </label>
      <button type="button" class="secondary-button" data-trial-decide="${escapeHtml(t.id)}" data-decision="fica">Fica na rotina</button>
      <button type="button" class="secondary-button" data-trial-decide="${escapeHtml(t.id)}" data-decision="sai">Não ficou</button>
      <button type="button" class="beauty-link danger" data-trial-remove="${escapeHtml(t.id)}">Cancelar teste</button>
    </div>
  </article>`;
}

function renderBeautyPerfumes() {
  const suggestion = perfumeSuggestions();
  const perfumes = [...beautyState.perfumes].sort((a, b) => a.name.localeCompare(b.name));
  const forgotten = perfumes
    .map((p) => ({ p, days: perfumeDaysSinceWorn(p) }))
    .filter(({ days }) => days === null || days >= 45)
    .sort((a, b) => (b.days === null ? 99999 : b.days) - (a.days === null ? 99999 : a.days))
    .slice(0, 5);
  const iso = today();
  const wornToday = (p) => p.wears.includes(iso);
  const wearButton = (p) => `<button type="button" class="beauty-wear${wornToday(p) ? " on" : ""}" data-perfume-wear="${escapeHtml(p.id)}" aria-pressed="${wornToday(p)}">${wornToday(p) ? "✓ Usei hoje" : "Usei hoje"}</button>`;

  const suggestionCard = suggestion.temp === null
    ? `<article class="beauty-card beauty-suggest"><h3>Sugestão pelo clima</h3><p class="beauty-muted">Busque sua cidade na previsão do tempo, na tela Hoje, para receber sugestões da sua coleção.</p></article>`
    : `<article class="beauty-card beauty-suggest">
        <header class="beauty-card-head"><h3>Para hoje: ${suggestion.fromDay ? "média de " : ""}${Math.round(suggestion.temp)} °C, ${escapeHtml(suggestion.band.label)}</h3></header>
        <p class="beauty-muted">${suggestion.fromDay && suggestion.min !== null && suggestion.max !== null
          ? `Mínima de ${Math.round(suggestion.min)}° e máxima de ${Math.round(suggestion.max)}°. `
          : suggestion.fromDay ? "" : "Temperatura de agora (a previsão do dia não está disponível). "}Famílias que costumam funcionar: ${escapeHtml(suggestion.band.families.join(", "))}.</p>
        ${suggestion.list.length ? `<ul class="beauty-list">${suggestion.list.map((p) => {
          const days = perfumeDaysSinceWorn(p);
          return `<li class="beauty-list-row"><div><strong>${escapeHtml(p.name)}</strong><small>${[p.brand, p.family, days === null ? "ainda não usado" : days === 0 ? "usado hoje" : `usado há ${days} ${days === 1 ? "dia" : "dias"}`].filter(Boolean).map(escapeHtml).join(" · ")}</small></div>${wearButton(p)}</li>`;
        }).join("")}</ul>` : `<p class="beauty-muted">Nenhum perfume da coleção nessas famílias. Informe a família olfativa de cada perfume para receber sugestões.</p>`}
      </article>`;

  return `
    <div class="beauty-panel-head">
      <div><h2>Perfumes</h2><p>${perfumes.length} na coleção</p></div>
      <button type="button" class="primary-button beauty-primary" data-beauty-action="new-perfume">+ Perfume</button>
    </div>
    <div class="beauty-grid-2">
      ${suggestionCard}
      <article class="beauty-card">
        <header class="beauty-card-head"><h3>Esquecidos na prateleira</h3></header>
        ${forgotten.length ? `<ul class="beauty-list">${forgotten.map(({ p, days }) => `
          <li class="beauty-list-row"><div><strong>${escapeHtml(p.name)}</strong><small>${days === null ? "Nunca marcado como usado" : `Faz ${days} dias que você não usa`}</small></div>${wearButton(p)}</li>`).join("")}</ul>`
          : `<p class="beauty-muted">${perfumes.length ? "Todos os perfumes foram usados nos últimos 45 dias." : "Cadastre sua coleção para ver aqui o que está parado."}</p>`}
      </article>
    </div>
    ${perfumes.length ? `<div class="beauty-cards">${perfumes.map((p) => {
      const days = perfumeDaysSinceWorn(p);
      const costPerUse = p.price && p.wears.length ? p.price / p.wears.length : 0;
      return `<article class="beauty-card beauty-item beauty-perfume">
        <div class="beauty-item-top">
          <div class="beauty-item-name"><strong>${escapeHtml(p.name)}</strong>${p.brand ? `<small>${escapeHtml(p.brand)}</small>` : ""}</div>
          <button type="button" class="beauty-link" data-beauty-edit-perfume="${escapeHtml(p.id)}">Editar</button>
        </div>
        <div class="beauty-chips">
          ${p.concentration ? `<span class="beauty-chip">${escapeHtml(p.concentration)}</span>` : ""}
          ${p.family ? `<span class="beauty-chip family">${escapeHtml(p.family)}</span>` : ""}
          ${p.format !== "frasco" ? `<span class="beauty-chip">${escapeHtml(PERFUME_FORMATS.find((f) => f[0] === p.format)[1])}</span>` : ""}
        </div>
        ${p.notesTop || p.notesHeart || p.notesBase ? `<dl class="perfume-notes">
          ${p.notesTop ? `<div><dt>Saída</dt><dd>${escapeHtml(p.notesTop)}</dd></div>` : ""}
          ${p.notesHeart ? `<div><dt>Coração</dt><dd>${escapeHtml(p.notesHeart)}</dd></div>` : ""}
          ${p.notesBase ? `<div><dt>Fundo</dt><dd>${escapeHtml(p.notesBase)}</dd></div>` : ""}
        </dl>` : ""}
        <p class="beauty-muted perfume-usage">${p.wears.length} ${p.wears.length === 1 ? "uso" : "usos"}${days === 0 ? " · usado hoje" : days !== null ? ` · último há ${days} ${days === 1 ? "dia" : "dias"}` : ""}${costPerUse ? ` · ${escapeHtml(formatMoneyBRL(costPerUse))} por uso` : ""}</p>
        <div class="beauty-item-foot">
          <div class="beauty-seg" role="group" aria-label="Quanto resta de ${escapeHtml(p.name)}">
            ${BEAUTY_LEVELS.map(([key, label]) => `<button type="button" data-perfume-level="${key}" data-perfume-id="${escapeHtml(p.id)}" aria-pressed="${p.level === key}">${label}</button>`).join("")}
          </div>
          ${wearButton(p)}
        </div>
      </article>`;
    }).join("")}</div>`
    : `<div class="beauty-empty"><strong>Nenhum perfume cadastrado</strong><p>Adicione cada perfume com a família olfativa: é ela que alimenta a sugestão pelo clima.</p></div>`}`;
}

function renderBeautyWishlist() {
  const samples = beautyState.wishlist.filter((w) => w.kind === "amostra");
  const wishes = beautyState.wishlist.filter((w) => w.kind === "desejo");
  const row = (w) => `
    <li class="beauty-list-row beauty-wish">
      <div>
        <strong>${escapeHtml(w.name)}</strong>
        <small>${[w.brand, w.kind === "desejo" ? (w.tested ? "já testei" : "nunca testei") : ""].filter(Boolean).map(escapeHtml).join(" · ")}</small>
        ${w.kind === "amostra" ? `<div class="beauty-stars" role="group" aria-label="Nota de ${escapeHtml(w.name)}">${[1, 2, 3, 4, 5].map((v) => `<button type="button" data-wish-rate="${escapeHtml(w.id)}" data-value="${v}" aria-pressed="${w.rating >= v}" aria-label="${v} de 5">★</button>`).join("")}</div>` : ""}
      </div>
      <div class="beauty-wish-tools">
        ${w.kind === "desejo" ? `<button type="button" class="beauty-link" data-wish-tested="${escapeHtml(w.id)}">${w.tested ? "Marcar como não testado" : "Já testei"}</button>` : ""}
        <button type="button" class="secondary-button" data-wish-to-collection="${escapeHtml(w.id)}">Comprei</button>
        <button type="button" class="icon-button" data-wish-remove="${escapeHtml(w.id)}" aria-label="Remover ${escapeHtml(w.name)}">×</button>
      </div>
    </li>`;
  return `
    <div class="beauty-panel-head">
      <div><h2>Desejos e amostras</h2><p>O que quer testar, as amostras que recebeu e o que compraria.</p></div>
    </div>
    <form class="beauty-card beauty-inline-form" id="beautyWishForm">
      <label>Perfume<input name="name" maxlength="120" required placeholder="Ex.: Libre" /></label>
      <label>Marca<input name="brand" maxlength="80" placeholder="Ex.: YSL" /></label>
      <label>Tipo<select name="kind"><option value="desejo">Desejo</option><option value="amostra">Amostra que tenho</option></select></label>
      <button type="submit" class="primary-button beauty-primary">Adicionar</button>
    </form>
    <div class="beauty-grid-2">
      <article class="beauty-card">
        <header class="beauty-card-head"><h3>Amostras</h3><span class="beauty-progress">${samples.length}</span></header>
        ${samples.length ? `<ul class="beauty-list">${samples.map(row).join("")}</ul>` : `<p class="beauty-muted">Anote as amostras e dê uma nota depois de usar.</p>`}
      </article>
      <article class="beauty-card">
        <header class="beauty-card-head"><h3>Desejos</h3><span class="beauty-progress">${wishes.length}</span></header>
        ${wishes.length ? `<ul class="beauty-list">${wishes.map(row).join("")}</ul>` : `<p class="beauty-muted">Perfumes que você quer conhecer ou comprar.</p>`}
      </article>
    </div>`;
}

// ---- Modais ----
function openBeautyProductModal(product) {
  beautyEditingProductId = product ? product.id : null;
  const f = $("#beautyProductForm");
  if (!f) return;
  $("#beautyProductTitle").textContent = product ? "Editar produto" : "Novo produto";
  f.elements.namedItem("name").value = product ? product.name : "";
  f.elements.namedItem("brand").value = product ? product.brand : "";
  f.elements.namedItem("category").value = product ? product.category : "Hidratante";
  f.elements.namedItem("active").value = product ? product.active : "";
  f.elements.namedItem("openedAt").value = product ? product.openedAt : "";
  f.elements.namedItem("paoMonths").value = product ? String(product.paoMonths || "") : "";
  f.elements.namedItem("price").value = product && product.price ? String(product.price) : "";
  f.elements.namedItem("store").value = product ? product.store : "";
  $("#beautyProductDelete").classList.toggle("hidden", !product);
  $("#beautyProductBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("name").focus(), 30);
}
function closeBeautyProductModal() {
  $("#beautyProductBackdrop")?.classList.add("hidden");
  beautyEditingProductId = null;
}
function submitBeautyProduct(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const data = {
    name: f.elements.namedItem("name").value.trim(), brand: f.elements.namedItem("brand").value.trim(), category: f.elements.namedItem("category").value,
    active: f.elements.namedItem("active").value.trim(), openedAt: f.elements.namedItem("openedAt").value, paoMonths: Number(f.elements.namedItem("paoMonths").value) || 0,
    price: Number(String(f.elements.namedItem("price").value).replace(",", ".")) || 0, store: f.elements.namedItem("store").value.trim()
  };
  if (!data.name) return;
  const existing = beautyState.products.find((p) => p.id === beautyEditingProductId);
  if (existing) Object.assign(existing, data);
  else beautyState.products.push({ id: makeId(), level: "cheio", createdAt: Date.now(), ...data });
  beautyState = normalizeBeauty(beautyState);
  saveBeauty();
  closeBeautyProductModal();
  renderBeauty();
  showToast(existing ? "Produto atualizado" : "Produto adicionado ao armário");
}
function deleteBeautyProduct() {
  const p = beautyState.products.find((x) => x.id === beautyEditingProductId);
  if (!p || !confirm(`Excluir "${p.name}" do armário?`)) return;
  beautyState.products = beautyState.products.filter((x) => x.id !== p.id);
  beautyState.trials = beautyState.trials.filter((t) => t.productId !== p.id);
  saveBeauty();
  closeBeautyProductModal();
  renderBeauty();
}

function openBeautyPerfumeModal(perfume) {
  beautyEditingPerfumeId = perfume ? perfume.id : null;
  const f = $("#beautyPerfumeForm");
  if (!f) return;
  $("#beautyPerfumeTitle").textContent = perfume ? "Editar perfume" : "Novo perfume";
  f.elements.namedItem("name").value = perfume ? perfume.name : "";
  f.elements.namedItem("brand").value = perfume ? perfume.brand : "";
  f.elements.namedItem("concentration").value = perfume ? perfume.concentration : "";
  f.elements.namedItem("family").value = perfume ? perfume.family : "";
  f.elements.namedItem("format").value = perfume ? perfume.format : "frasco";
  f.elements.namedItem("price").value = perfume && perfume.price ? String(perfume.price) : "";
  f.elements.namedItem("notesTop").value = perfume ? perfume.notesTop : "";
  f.elements.namedItem("notesHeart").value = perfume ? perfume.notesHeart : "";
  f.elements.namedItem("notesBase").value = perfume ? perfume.notesBase : "";
  $("#beautyPerfumeDelete").classList.toggle("hidden", !perfume);
  $("#beautyPerfumeBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("name").focus(), 30);
}
function closeBeautyPerfumeModal() {
  $("#beautyPerfumeBackdrop")?.classList.add("hidden");
  beautyEditingPerfumeId = null;
}
function submitBeautyPerfume(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const data = {
    name: f.elements.namedItem("name").value.trim(), brand: f.elements.namedItem("brand").value.trim(), concentration: f.elements.namedItem("concentration").value,
    family: f.elements.namedItem("family").value, format: f.elements.namedItem("format").value, price: Number(String(f.elements.namedItem("price").value).replace(",", ".")) || 0,
    notesTop: f.elements.namedItem("notesTop").value.trim(), notesHeart: f.elements.namedItem("notesHeart").value.trim(), notesBase: f.elements.namedItem("notesBase").value.trim()
  };
  if (!data.name) return;
  const existing = beautyState.perfumes.find((p) => p.id === beautyEditingPerfumeId);
  if (existing) Object.assign(existing, data);
  else beautyState.perfumes.push({ id: makeId(), level: "cheio", wears: [], createdAt: Date.now(), ...data });
  beautyState = normalizeBeauty(beautyState);
  saveBeauty();
  closeBeautyPerfumeModal();
  renderBeauty();
  showToast(existing ? "Perfume atualizado" : "Perfume adicionado à coleção");
}
function deleteBeautyPerfume() {
  const p = beautyState.perfumes.find((x) => x.id === beautyEditingPerfumeId);
  if (!p || !confirm(`Excluir "${p.name}" da coleção?`)) return;
  beautyState.perfumes = beautyState.perfumes.filter((x) => x.id !== p.id);
  saveBeauty();
  closeBeautyPerfumeModal();
  renderBeauty();
}

// ---- Lista de compras ----
// Sugestões automáticas: produtos do armário no fim, vencidos ou perto de
// vencer, e perfumes (frasco) no fim — que ainda não estejam na lista.
function beautyShoppingSuggestions() {
  const pending = beautyState.shopping.filter((i) => !i.done);
  const listed = (key, id) => pending.some((i) => i[key] === id);
  const skip = new Set(beautyState.shoppingSkip);
  const out = [];
  beautyState.products.forEach((p) => {
    if (listed("productId", p.id)) return;
    const exp = beautyProductExpiry(p);
    let key = "";
    let reason = "";
    if (p.level === "fim") { key = `p:${p.id}:fim`; reason = "No fim"; }
    else if (exp && exp.days < 0) { key = `p:${p.id}:${exp.expiresAt}`; reason = "Vencido"; }
    else if (exp && exp.days <= 30) { key = `p:${p.id}:${exp.expiresAt}`; reason = exp.days === 0 ? "Vence hoje" : `Vence em ${exp.days} ${exp.days === 1 ? "dia" : "dias"}`; }
    if (!key || skip.has(key)) return;
    out.push({ key, reason, name: p.name, brand: p.brand, category: p.category === "Cabelo" ? "Cabelo" : "Skin care", price: p.price, store: p.store, productId: p.id, perfumeId: "" });
  });
  beautyState.perfumes.forEach((p) => {
    const key = `f:${p.id}:fim`;
    if (p.level !== "fim" || p.format !== "frasco" || listed("perfumeId", p.id) || skip.has(key)) return;
    out.push({ key, reason: "Perfume no fim", name: p.name, brand: p.brand, category: "Perfume", price: p.price, store: "", productId: "", perfumeId: p.id });
  });
  return out;
}
function beautyShoppingPendingCount() {
  return beautyState.shopping.filter((i) => !i.done).length;
}
function beautyShoppingItemFrom(src) {
  return {
    id: makeId(), name: src.name, brand: src.brand || "", category: src.category || "Outro", qty: 1,
    price: src.price || 0, store: src.store || "", productId: src.productId || "", perfumeId: src.perfumeId || "",
    done: false, doneAt: "", launched: false, createdAt: Date.now()
  };
}
// ---- Histórico de preços ----
// O mesmo produto é reconhecido pelo nome + marca, sem diferenciar
// maiúsculas nem acentos.
function beautyPriceKey(item) {
  return normalizeSearchText(item.name) + "|" + normalizeSearchText(item.brand);
}
function beautyPriceInfo(item) {
  const key = beautyPriceKey(item);
  const list = beautyState.priceHistory.filter((h) => beautyPriceKey(h) === key);
  if (!list.length) return null;
  const last = list.reduce((a, b) => ((b.date || "") >= (a.date || "") ? b : a));
  const cheapest = list.reduce((a, b) => (b.price < a.price ? b : a));
  return { last, cheapest, count: list.length };
}
function beautyPriceHint(item) {
  const info = beautyPriceInfo(item);
  if (!info) return "";
  const where = (h) => (h.store ? " na " + h.store : "");
  let text = `Última: ${formatMoneyBRL(info.last.price)}${where(info.last)}`;
  if (info.cheapest !== info.last && info.cheapest.price < info.last.price) text += ` · mais barato: ${formatMoneyBRL(info.cheapest.price)}${where(info.cheapest)}`;
  return text;
}
function beautyRecordPrice(item) {
  if (!(item.price > 0)) return;
  beautyState.priceHistory.push({ id: makeId(), name: item.name, brand: item.brand || "", price: item.price, store: item.store || "", date: today() });
  if (beautyState.priceHistory.length > 400) beautyState.priceHistory = beautyState.priceHistory.slice(-400);
}

function renderBeautyShopping() {
  const items = beautyState.shopping;
  const pending = items.filter((i) => !i.done);
  const bought = items.filter((i) => i.done).sort((a, b) => (b.doneAt || "").localeCompare(a.doneAt || ""));
  const total = (list) => list.reduce((n, i) => n + i.price * i.qty, 0);
  const suggestions = beautyShoppingSuggestions();
  const toLaunch = bought.filter((i) => i.price > 0 && !i.launched);
  const byStore = {};
  pending.forEach((i) => { (byStore[i.store] = byStore[i.store] || []).push(i); });
  const stores = Object.keys(byStore).sort((a, b) => (a === "") - (b === "") || a.localeCompare(b));
  const storeNames = [...new Set([...items.map((i) => i.store), ...beautyState.products.map((x) => x.store)].filter(Boolean))].sort();

  const row = (i) => `
    <li class="shop-row">
      <label class="beauty-check${i.done ? " done" : ""}">
        <input type="checkbox" data-shop-check="${escapeHtml(i.id)}" ${i.done ? "checked" : ""} />
        <span>${i.qty > 1 ? `<b class="shop-qty">${i.qty}×</b> ` : ""}${escapeHtml(i.name)}
          <small class="shop-meta">${[i.brand, i.category, i.price ? formatMoneyBRL(i.price * i.qty) : ""].filter(Boolean).map(escapeHtml).join(" · ")}</small>
          ${!i.done && beautyPriceHint(i) ? `<small class="shop-price-hint">${escapeHtml(beautyPriceHint(i))}</small>` : ""}
        </span>
      </label>
      <button type="button" class="icon-button" data-shop-remove="${escapeHtml(i.id)}" aria-label="Remover ${escapeHtml(i.name)}">×</button>
    </li>`;

  return `
    <div class="beauty-panel-head">
      <div><h2>Lista de compras</h2><p>${pending.length ? `${pending.length} ${pending.length === 1 ? "item" : "itens"} para comprar${total(pending) ? ` · cerca de ${formatMoneyBRL(total(pending))}` : ""}` : "Nada pendente por aqui."}</p></div>
    </div>
    <form class="beauty-card beauty-inline-form shop-form" id="beautyShopForm">
      <label class="shop-name">Item<input name="name" maxlength="120" required placeholder="Ex.: Protetor solar FPS 50" /></label>
      <label>Marca<input name="brand" maxlength="80" placeholder="Ex.: La Roche-Posay" /></label>
      <label>Categoria<select name="category">${SHOPPING_CATEGORIES.map((c) => `<option>${escapeHtml(c)}</option>`).join("")}</select></label>
      <label class="shop-small">Qtd.<input name="qty" type="number" min="1" max="99" value="1" inputmode="numeric" /></label>
      <label class="shop-small">Preço (R$)<input name="price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0,00" /></label>
      <label>Loja<input name="store" maxlength="80" list="shopStoreList" placeholder="Ex.: farmácia" /></label>
      <datalist id="shopStoreList">${storeNames.map((n) => `<option value="${escapeHtml(n)}"></option>`).join("")}</datalist>
      <button type="submit" class="primary-button beauty-primary">Adicionar</button>
    </form>
    ${suggestions.length ? `
      <article class="beauty-card beauty-restock">
        <header class="beauty-card-head"><h3>💡 Sugestões do armário</h3>${suggestions.length > 1 ? `<button type="button" class="beauty-link" data-shop-add-all>Adicionar todas</button>` : ""}</header>
        <ul class="beauty-list">${suggestions.map((sg) => `
          <li class="beauty-list-row">
            <div><strong>${escapeHtml(sg.name)}</strong><small>${[sg.reason, sg.brand, sg.price ? formatMoneyBRL(sg.price) : ""].filter(Boolean).map(escapeHtml).join(" · ")}</small></div>
            <div class="beauty-wish-tools">
              <button type="button" class="beauty-link" data-shop-skip="${escapeHtml(sg.key)}">Não recomprar</button>
              <button type="button" class="secondary-button" data-shop-suggest="${escapeHtml(sg.key)}">+ Lista</button>
            </div>
          </li>`).join("")}</ul>
      </article>` : ""}
    ${pending.length ? stores.map((store) => `
      <article class="beauty-card">
        <header class="beauty-card-head"><h3>${store ? "🏬 " + escapeHtml(store) : "🛒 Sem loja definida"}</h3><span class="beauty-progress">${byStore[store].length}</span></header>
        <ul class="beauty-checklist">${byStore[store].sort((a, b) => SHOPPING_CATEGORIES.indexOf(a.category) - SHOPPING_CATEGORIES.indexOf(b.category) || a.name.localeCompare(b.name)).map(row).join("")}</ul>
      </article>`).join("")
    : `<div class="beauty-empty"><strong>Lista vazia</strong><p>Anote o que precisa comprar — skin care, cabelo, maquiagem, perfume. Os produtos do armário que estão no fim ou perto de vencer aparecem como sugestão.</p></div>`}
    ${bought.length ? `
      <article class="beauty-card shop-bought">
        <header class="beauty-card-head"><h3>✓ Comprados</h3><span class="beauty-progress">${bought.length}</span></header>
        <ul class="beauty-checklist">${bought.map(row).join("")}</ul>
        <div class="shop-bought-tools">
          ${toLaunch.length ? `<button type="button" class="secondary-button" data-shop-launch>Lançar ${formatMoneyBRL(total(toLaunch))} em Finanças</button>` : ""}
          <button type="button" class="beauty-link" data-shop-clear>Limpar comprados</button>
        </div>
      </article>` : ""}`;
}
function beautyShoppingToggle(id, done) {
  const item = beautyState.shopping.find((i) => i.id === id);
  if (!item) return;
  if (done && !(item.price > 0)) {
    const info = beautyPriceInfo(item);
    const answer = prompt(`Quanto custou "${item.name}" (por unidade)? Fica no histórico de preços. Deixe vazio para pular.`, info ? String(info.last.price).replace(".", ",") : "");
    const value = answer == null ? 0 : Number(String(answer).replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
    if (value > 0) item.price = Math.round(value * 100) / 100;
  }
  item.done = done;
  item.doneAt = done ? today() : "";
  if (done) beautyRecordPrice(item);
  else {
    // Desmarcou: tira a compra de hoje desse item do histórico.
    const key = beautyPriceKey(item);
    const idx = beautyState.priceHistory.map((h) => beautyPriceKey(h) === key && h.date === today()).lastIndexOf(true);
    if (idx >= 0) beautyState.priceHistory.splice(idx, 1);
  }
  let note = "";
  if (done && item.productId) {
    const product = beautyState.products.find((x) => x.id === item.productId);
    if (product) { product.level = "cheio"; product.openedAt = ""; note = " No armário ele voltou para \"Cheio\"."; }
  }
  if (done && item.perfumeId) {
    const perfume = beautyState.perfumes.find((x) => x.id === item.perfumeId);
    if (perfume) { perfume.level = "cheio"; note = " Na coleção ele voltou para \"Cheio\"."; }
  }
  saveBeauty();
  renderBeauty();
  if (done) showToast(`"${item.name}" comprado.${note}`);
}
function beautyShoppingLaunch() {
  const list = beautyState.shopping.filter((i) => i.done && i.price > 0 && !i.launched);
  if (!list.length) return;
  const sum = list.reduce((n, i) => n + i.price * i.qty, 0);
  const month = financeActiveMonth();
  if (!isMonthEditable(month)) { showToast("O mês atual de Finanças não está editável; nada foi lançado."); return; }
  if (!confirm(`Lançar ${list.length} ${list.length === 1 ? "compra" : "compras"} (${formatMoneyBRL(sum)}) nos gastos variáveis deste mês, na categoria Beleza?`)) return;
  list.forEach((i) => {
    month.variable.push({ id: makeId(), name: "Beleza · " + (i.qty > 1 ? i.qty + "× " : "") + i.name, value: Math.round(i.price * i.qty * 100) / 100, paid: true, category: "Beleza" });
    i.launched = true;
  });
  saveFinance();
  saveBeauty();
  renderBeauty();
  showToast("Compras lançadas em Finanças.");
}

// ---- Ações ----
function beautyMarkBought(product) {
  if (product.price > 0 && confirm(`Lançar ${formatMoneyBRL(product.price)} em Finanças, nos gastos variáveis deste mês?`)) {
    const month = financeActiveMonth();
    if (isMonthEditable(month)) {
      month.variable.push({ id: makeId(), name: "Skin care · " + product.name, value: product.price, paid: true, category: "Beleza" });
      saveFinance();
    } else {
      showToast("O mês atual de Finanças não está editável; o gasto não foi lançado.");
    }
  }
  product.level = "cheio";
  product.openedAt = "";
  saveBeauty();
  renderBeauty();
  showToast(`"${product.name}" saiu da lista de recompra. Toque em "Abri hoje" quando abrir.`);
}

function initBeautyEvents() {
  $("#beautyTabs")?.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-beauty-tab]");
    if (!tab) return;
    beautyTab = tab.dataset.beautyTab;
    renderBeauty();
  });

  const panel = $("#beautyPanel");
  if (!panel) return;

  panel.addEventListener("click", (event) => {
    const el = event.target.closest("button");
    if (!el) return;
    const d = el.dataset;
    const findStep = (id) => beautyState.steps.find((s) => s.id === id);

    if (d.beautyAction === "open-routine-editor") { beautyEditingRoutine = true; return renderBeauty(); }
    if (d.beautyAction === "close-routine-editor") { beautyEditingRoutine = false; return renderBeauty(); }
    if (d.beautyAction === "new-product") return openBeautyProductModal(null);
    if (d.beautyAction === "new-hair-product") {
      openBeautyProductModal(null);
      $("#beautyProductForm")?.elements.namedItem("category") && ($("#beautyProductForm").elements.namedItem("category").value = "Cabelo");
      return;
    }
    if (d.beautyAction === "new-perfume") return openBeautyPerfumeModal(null);
    if (d.beautyAction === "start-trial") {
      const productId = $("#beautyTrialProduct")?.value;
      if (!productId) return;
      const product = beautyState.products.find((p) => p.id === productId);
      const kind = product && product.category === "Cabelo" ? "hair" : "skin";
      beautyState.trials.push({ id: makeId(), productId, kind, startDate: today(), baseline: {}, entries: {}, decision: "", verdict: "" });
      if (kind === "hair") showToast("Teste de cabelo criado. Antes de usar, dê as notas de como o cabelo está hoje.");
      saveBeauty();
      return renderBeauty();
    }

    if (d.beautyDay !== undefined) {
      const step = findStep(d.stepId);
      if (!step) return;
      const day = Number(d.beautyDay);
      step.days = step.days.includes(day) ? step.days.filter((x) => x !== day) : [...step.days, day].sort((a, b) => a - b);
      saveBeauty();
      return renderBeauty();
    }
    if (d.beautyMove) {
      const step = findStep(d.beautyMove);
      if (!step) return;
      const same = beautyState.steps.filter((s) => s.period === step.period);
      const idx = same.indexOf(step);
      const target = same[idx + Number(d.dir)];
      if (!target) return;
      const a = beautyState.steps.indexOf(step);
      const b = beautyState.steps.indexOf(target);
      [beautyState.steps[a], beautyState.steps[b]] = [beautyState.steps[b], beautyState.steps[a]];
      saveBeauty();
      return renderBeauty();
    }
    if (d.beautyRemoveStep) {
      const step = findStep(d.beautyRemoveStep);
      if (!step || !confirm(`Remover o passo "${step.name}"?`)) return;
      beautyState.steps = beautyState.steps.filter((s) => s.id !== step.id);
      saveBeauty();
      return renderBeauty();
    }
    if (d.beautyAddStep) {
      beautyState.steps.push({ id: makeId(), name: "Novo passo", period: d.beautyAddStep, days: [] });
      saveBeauty();
      renderBeauty();
      const inputs = panel.querySelectorAll("[data-beauty-step-name]");
      const last = [...inputs].filter((i) => findStep(i.dataset.beautyStepName)?.period === d.beautyAddStep).pop();
      if (last) { last.focus(); last.select(); }
      return;
    }

    if (d.beautyEditProduct) return openBeautyProductModal(beautyState.products.find((p) => p.id === d.beautyEditProduct));
    if (d.beautyLevel) {
      const p = beautyState.products.find((x) => x.id === d.productId);
      if (!p) return;
      p.level = d.beautyLevel;
      saveBeauty();
      return renderBeauty();
    }
    if (d.beautyOpened) {
      const p = beautyState.products.find((x) => x.id === d.beautyOpened);
      if (!p) return;
      p.openedAt = today();
      saveBeauty();
      renderBeauty();
      return showToast(p.paoMonths ? `Validade depois de aberto: até ${formatDateWithYear(beautyAddMonths(p.openedAt, p.paoMonths))}` : "Data de abertura anotada");
    }
    if (d.beautyBought) {
      const p = beautyState.products.find((x) => x.id === d.beautyBought);
      if (p) beautyMarkBought(p);
      return;
    }

    if (d.beautyGoto) { beautyTab = d.beautyGoto; return renderBeauty(); }
    if (d.trial) {
      const t = beautyState.trials.find((x) => x.id === d.trial);
      if (!t) return;
      const iso = today();
      const entry = t.entries[iso] = { ...(t.entries[iso] || {}) };
      const value = Number(d.value);
      if (entry[d.metric] === value) delete entry[d.metric]; else entry[d.metric] = value;
      if (t.kind === "hair") {
        // Registrar a lavagem também marca "Lavar cabelo" no dia.
        if (HAIR_TRIAL_METRICS.some(([k]) => entry[k])) {
          const done = new Set(beautyState.hairLog[iso] || []);
          done.add("Lavar cabelo");
          beautyState.hairLog[iso] = [...done];
        } else if (!entry.note && !entry.lasted) {
          delete t.entries[iso];
        }
      }
      saveBeauty();
      return renderBeauty();
    }
    if (d.trialBaseline) {
      const t = beautyState.trials.find((x) => x.id === d.trialBaseline);
      if (!t) return;
      const value = Number(d.value);
      t.baseline = { ...t.baseline };
      if (t.baseline[d.metric] === value) delete t.baseline[d.metric]; else t.baseline[d.metric] = value;
      saveBeauty();
      return renderBeauty();
    }
    if (d.trialLasted) {
      const t = beautyState.trials.find((x) => x.id === d.trialLasted);
      const entry = t && t.entries[d.date];
      if (!entry) return;
      const value = Number(d.value);
      if (entry.lasted === value) delete entry.lasted; else entry.lasted = value;
      saveBeauty();
      return renderBeauty();
    }
    if (d.trialDecide) {
      const t = beautyState.trials.find((x) => x.id === d.trialDecide);
      if (!t) return;
      t.decision = d.decision;
      saveBeauty();
      renderBeauty();
      return showToast(d.decision === "fica" ? "Anotado: o produto fica na rotina" : "Anotado: o produto não ficou");
    }
    if (d.trialRemove) {
      if (!confirm("Cancelar este teste e apagar os registros dele?")) return;
      beautyState.trials = beautyState.trials.filter((x) => x.id !== d.trialRemove);
      saveBeauty();
      return renderBeauty();
    }

    if (d.beautyEditPerfume) return openBeautyPerfumeModal(beautyState.perfumes.find((p) => p.id === d.beautyEditPerfume));
    if (d.perfumeLevel) {
      const p = beautyState.perfumes.find((x) => x.id === d.perfumeId);
      if (!p) return;
      p.level = d.perfumeLevel;
      saveBeauty();
      return renderBeauty();
    }
    if (d.perfumeWear) {
      const p = beautyState.perfumes.find((x) => x.id === d.perfumeWear);
      if (!p) return;
      const iso = today();
      p.wears = p.wears.includes(iso) ? p.wears.filter((w) => w !== iso) : [...p.wears, iso].sort();
      saveBeauty();
      return renderBeauty();
    }

    if (d.wishRate) {
      const w = beautyState.wishlist.find((x) => x.id === d.wishRate);
      if (!w) return;
      const value = Number(d.value);
      w.rating = w.rating === value ? 0 : value;
      saveBeauty();
      return renderBeauty();
    }
    if (d.wishTested) {
      const w = beautyState.wishlist.find((x) => x.id === d.wishTested);
      if (!w) return;
      w.tested = !w.tested;
      saveBeauty();
      return renderBeauty();
    }
    if (d.wishToCollection) {
      const w = beautyState.wishlist.find((x) => x.id === d.wishToCollection);
      if (!w) return;
      beautyState.wishlist = beautyState.wishlist.filter((x) => x.id !== w.id);
      const perfume = { id: makeId(), name: w.name, brand: w.brand, level: "cheio", wears: [], createdAt: Date.now(), format: "frasco" };
      beautyState.perfumes.push(perfume);
      beautyState = normalizeBeauty(beautyState);
      saveBeauty();
      beautyTab = "perfumes";
      renderBeauty();
      openBeautyPerfumeModal(beautyState.perfumes.find((p) => p.id === perfume.id));
      return showToast("Foi para a coleção. Complete família e notas.");
    }
    if (d.shopSuggest !== undefined || d.shopAddAll !== undefined) {
      const all = beautyShoppingSuggestions();
      const chosen = d.shopAddAll !== undefined ? all : all.filter((sg) => sg.key === d.shopSuggest);
      if (!chosen.length) return;
      chosen.forEach((sg) => beautyState.shopping.push(beautyShoppingItemFrom(sg)));
      saveBeauty();
      renderBeauty();
      return showToast(chosen.length === 1 ? `"${chosen[0].name}" foi para a lista.` : `${chosen.length} itens foram para a lista.`);
    }
    if (d.shopSkip) {
      beautyState.shoppingSkip.push(d.shopSkip);
      saveBeauty();
      return renderBeauty();
    }
    if (d.shopRemove) {
      beautyState.shopping = beautyState.shopping.filter((i) => i.id !== d.shopRemove);
      saveBeauty();
      return renderBeauty();
    }
    if (d.shopClear !== undefined) {
      const pendingLaunch = beautyState.shopping.some((i) => i.done && i.price > 0 && !i.launched);
      if (pendingLaunch && !confirm("Alguns comprados ainda não foram lançados em Finanças. Limpar mesmo assim?")) return;
      beautyState.shopping = beautyState.shopping.filter((i) => !i.done);
      saveBeauty();
      return renderBeauty();
    }
    if (d.shopLaunch !== undefined) return beautyShoppingLaunch();
    if (d.beautyGoto) { beautyTab = d.beautyGoto; return renderBeauty(); }
    if (d.wishRemove) {
      beautyState.wishlist = beautyState.wishlist.filter((x) => x.id !== d.wishRemove);
      saveBeauty();
      return renderBeauty();
    }
  });

  panel.addEventListener("change", (event) => {
    const el = event.target;
    if (el.dataset.shopCheck) return beautyShoppingToggle(el.dataset.shopCheck, el.checked);
    if (el.dataset.trialNote || el.dataset.trialVerdict) {
      const t = beautyState.trials.find((x) => x.id === (el.dataset.trialNote || el.dataset.trialVerdict));
      if (!t) return;
      const value = el.value.trim();
      if (el.dataset.trialVerdict) t.verdict = value.slice(0, 300);
      else if (t.entries[today()]) {
        if (value) t.entries[today()].note = value.slice(0, 200); else delete t.entries[today()].note;
      }
      saveBeauty();
      return showToast(el.dataset.trialVerdict ? "Veredito salvo" : "Anotação da lavagem salva");
    }
    if (el.dataset.beautyHairCare) {
      const iso = today();
      const done = new Set(beautyState.hairLog[iso] || []);
      if (el.checked) done.add(el.dataset.beautyHairCare); else done.delete(el.dataset.beautyHairCare);
      beautyState.hairLog[iso] = [...done];
      saveBeauty();
      return renderBeauty();
    }
    if (el.dataset.beautyStep) {
      const iso = today();
      const done = new Set(beautyDoneIds(iso));
      if (el.checked) done.add(el.dataset.beautyStep); else done.delete(el.dataset.beautyStep);
      beautyState.routineLog[iso] = [...done];
      saveBeauty();
      renderBeauty();
      if (el.checked && ["am", "pm"].some((p) => beautyPeriodComplete(p, iso) && beautyStepsFor(p, new Date()).some((s) => s.id === el.dataset.beautyStep))) {
        showToast("Rotina completa ✨");
      }
      return;
    }
    if (el.dataset.beautyStepName) {
      const step = beautyState.steps.find((s) => s.id === el.dataset.beautyStepName);
      const name = el.value.trim();
      if (step && name) { step.name = name; saveBeauty(); }
      return;
    }
    if (el.dataset.beautyNightReminder !== undefined) {
      beautyState.nightReminder = el.value || "";
      saveBeauty();
      showToast(beautyState.nightReminder ? `Lembrete da noite às ${beautyState.nightReminder}` : "Lembrete da noite desligado");
    }
  });

  panel.addEventListener("submit", (event) => {
    if (event.target.id === "beautyDepilationForm") {
      event.preventDefault();
      const form = event.target;
      beautyState.depilation = {
        lastDate: form.elements.namedItem("lastDate").value,
        intervalDays: Math.max(1, Math.min(365, Number(form.elements.namedItem("intervalDays").value) || 30)),
        method: form.elements.namedItem("method").value,
        notes: form.elements.namedItem("notes").value.trim()
      };
      beautyState = normalizeBeauty(beautyState);
      saveBeauty();
      renderBeauty();
      showToast("Data de depilação salva.");
      return;
    }
    if (event.target.id === "beautyShopForm") {
      event.preventDefault();
      const f = event.target;
      const name = f.elements.namedItem("name").value.trim();
      if (!name) return;
      const item = beautyShoppingItemFrom({
        name,
        brand: f.elements.namedItem("brand").value.trim(),
        category: f.elements.namedItem("category").value,
        price: Math.max(0, Number(f.elements.namedItem("price").value) || 0),
        store: f.elements.namedItem("store").value.trim()
      });
      item.qty = Math.max(1, Math.min(99, Math.round(Number(f.elements.namedItem("qty").value)) || 1));
      const known = beautyPriceInfo(item);
      if (known && !item.price) item.price = known.last.price;
      if (known && !item.store) item.store = known.cheapest.store;
      const category = item.category;
      beautyState.shopping.push(item);
      beautyState = normalizeBeauty(beautyState);
      saveBeauty();
      renderBeauty();
      const form = $("#beautyShopForm");
      if (form) { form.elements.namedItem("category").value = category; form.elements.namedItem("name").focus(); }
      return;
    }
    if (event.target.id !== "beautyWishForm") return;
    event.preventDefault();
    const f = event.target;
    const name = f.elements.namedItem("name").value.trim();
    if (!name) return;
    beautyState.wishlist.push({ id: makeId(), name, brand: f.elements.namedItem("brand").value.trim(), kind: f.elements.namedItem("kind").value, tested: false, rating: 0, notes: "" });
    saveBeauty();
    renderBeauty();
    $("#beautyWishForm input[name='name']")?.focus();
  });

  $("#beautyProductForm")?.addEventListener("submit", submitBeautyProduct);
  $("#beautyProductClose")?.addEventListener("click", closeBeautyProductModal);
  $("#beautyProductCancel")?.addEventListener("click", closeBeautyProductModal);
  $("#beautyProductDelete")?.addEventListener("click", deleteBeautyProduct);
  $("#beautyProductBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeBeautyProductModal(); });
  $("#beautyPerfumeForm")?.addEventListener("submit", submitBeautyPerfume);
  $("#beautyPerfumeClose")?.addEventListener("click", closeBeautyPerfumeModal);
  $("#beautyPerfumeCancel")?.addEventListener("click", closeBeautyPerfumeModal);
  $("#beautyPerfumeDelete")?.addEventListener("click", deleteBeautyPerfume);
  $("#beautyPerfumeBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeBeautyPerfumeModal(); });
}

// Lembretes push do módulo (entram na mesma lista das tarefas).
function buildBeautyPushReminders(now) {
  const items = [];
  if (beautyState.nightReminder) {
    const [hh, mm] = beautyState.nightReminder.split(":").map(Number);
    for (let i = 0; i < 7; i++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh, mm);
      const iso = beautyIsoDay(day);
      const steps = beautyStepsFor("pm", day);
      if (!steps.length || day.getTime() <= now.getTime()) continue;
      const done = beautyDoneIds(iso);
      const pending = steps.filter((s) => !done.includes(s.id));
      if (!pending.length) continue; // já fez a rotina desse dia
      items.push({
        taskId: "beauty-pm-" + iso,
        title: "🌙 Rotina da noite",
        body: pending.map((s) => s.name).join(" · "),
        fireAt: day
      });
    }
  }
  beautyState.products.forEach((p) => {
    const exp = beautyProductExpiry(p);
    if (!exp || exp.days < 7) return;
    const at = beautyDateFromIso(exp.expiresAt);
    at.setDate(at.getDate() - 7);
    at.setHours(9, 0, 0, 0);
    items.push({
      taskId: "beauty-exp-" + p.id,
      title: "🧴 Produto perto de vencer",
      body: `${p.name} vence em 7 dias (${formatDateWithYear(exp.expiresAt)})`,
      fireAt: at
    });
  });
  return items;
}

// Blocos da rotina que uma tarefa pode guardar (ver 18-rotina-hoje.js).
const TASK_SLOTS = ["livre", "manha", "trabalho", "tarde", "noite"];

function normalizeTask(raw) {
  return {
    id: raw.id || makeId(),
    sourceId: raw.sourceId || "",
    title: String(raw.title || "").trim(),
    date: raw.date || raw.due || "",
    time: raw.time || "",
    priority: raw.priority || "medium",
    reminder: raw.reminder || "none",
    bucket: raw.bucket || raw.category || "Caixa de entrada",
    repeat: raw.repeat || "none",
    // Bloco da rotina na tela Hoje ("" = automático; ver 18-rotina-hoje.js).
    slot: raw.slot === "trabalho" ? "tarde" : TASK_SLOTS.includes(raw.slot) ? raw.slot : "",
    done: Boolean(raw.done),
    notes: raw.notes || "",
    steps: Array.isArray(raw.steps) ? raw.steps.filter(Boolean).map((step) => ({
      id: step.id || makeId(),
      title: String(step.title || "").trim(),
      done: Boolean(step.done),
      group: step.group || ""
    })).filter((step) => step.title) : [],
    lastBucket: raw.lastBucket || "",
    // Id da próxima ocorrência criada ao concluir uma tarefa repetida (evita
    // criar duas vezes se a tarefa for desmarcada e marcada de novo).
    recurrenceNextId: raw.recurrenceNextId || "",
    completedAt: raw.done && Number(raw.completedAt) > 0 ? Number(raw.completedAt) : undefined,
    order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : undefined,
    // Posição dentro do bloco da rotina na tela Hoje (arrastar; ver 18-rotina-hoje.js).
    // Passa para a próxima ocorrência de uma tarefa repetida.
    routineOrder: Number.isFinite(Number(raw.routineOrder)) && raw.routineOrder !== null && raw.routineOrder !== "" ? Number(raw.routineOrder) : undefined
  };
}

// ---- Tarefas repetidas ----
// Antes o "repetir" só aparecia como texto. Agora, ao concluir uma tarefa com
// data e repetição, nasce a próxima ocorrência (com o mesmo horário, lembrete e
// etapas desmarcadas); o lembrete push dela é agendado pela sincronização normal.
function nextRecurrenceDate(iso, repeat) {
  const [y, m, d] = iso.split("-").map(Number);
  if (repeat === "daily") return toIsoDate(new Date(y, m - 1, d + 1));
  if (repeat === "weekly") return toIsoDate(new Date(y, m - 1, d + 7));
  if (repeat === "monthly") {
    const next = new Date(y, m, 1); // 1º dia do mês seguinte
    const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    next.setDate(Math.min(d, lastDay)); // 31/jan → 28/fev
    return toIsoDate(next);
  }
  return "";
}

function spawnNextRecurrence(task) {
  if (!task || !task.date || !["daily", "weekly", "monthly"].includes(task.repeat)) return null;
  if (task.recurrenceNextId && tasks.some((t) => t.id === task.recurrenceNextId)) return null;
  let nextDate = nextRecurrenceDate(task.date, task.repeat);
  // Tarefa concluída com atraso: concluir hoje vale pela ocorrência de hoje,
  // então a próxima é a primeira data DEPOIS de hoje.
  const todayIso = today();
  const overdue = task.date < todayIso;
  for (let guard = 0; nextDate && (overdue ? nextDate <= todayIso : nextDate < todayIso) && guard < 400; guard++) {
    nextDate = nextRecurrenceDate(nextDate, task.repeat);
  }
  if (!nextDate) return null;
  const previousBucket = task.bucket === "Feito!" ? task.lastBucket : task.bucket;
  const bucket = !previousBucket || ["Hoje", "Amanhã", "Depois de Amanhã", "Feito!"].includes(previousBucket) ? "Caixa de entrada" : previousBucket;
  const next = normalizeTask({
    ...task,
    id: makeId(),
    sourceId: "",
    date: nextDate,
    done: false,
    bucket,
    lastBucket: "",
    recurrenceNextId: "",
    order: undefined,
    steps: task.steps.map((s) => ({ ...s, id: makeId(), done: false }))
  });
  task.recurrenceNextId = next.id;
  tasks.push(next);
  return next;
}

// Desmarcou por engano logo depois: se a próxima ocorrência ainda não foi
// mexida, ela é removida para não ficar duplicada.
function undoNextRecurrence(task) {
  if (!task || !task.recurrenceNextId) return;
  const next = tasks.find((t) => t.id === task.recurrenceNextId);
  const untouched = next && !next.done && next.title === task.title && next.steps.every((s) => !s.done);
  if (untouched) tasks = tasks.filter((t) => t.id !== next.id);
  task.recurrenceNextId = "";
}

function onTaskCompleted(task) {
  task.completedAt = Date.now(); // usado na contagem da revisão da semana
  const next = spawnNextRecurrence(task);
  if (next) showToast(`Próxima ocorrência criada para ${formatFullDate(next.date)}`);
}

// (A importação única das tarefas do painel antigo — imported-data.js — já foi
// feita e as tarefas estão na nuvem; o arquivo saiu do site por conter dados
// pessoais que ficavam abertos a quem acessasse o endereço.)
let tasks = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(stored) ? stored.map(normalizeTask) : [];
  } catch {
    return [];
  }
})();

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  syncStateToCloud();
  syncPushRemindersSoon();
  gcalSyncSoon();
}

const DAY_ROLLOVER_KEY = "ritmo-last-day-rollover";

function performRollover() {
  const steps = [
    ["Amanhã", "Hoje"],
    ["Depois de Amanhã", "Amanhã"]
  ];
  let changed = false;

  steps.forEach(([source, target]) => {
    tasks.forEach((task) => {
      if (!task.done && task.bucket === source) {
        task.bucket = target;
        changed = true;
      }
    });
  });

  if (changed) save();
}

function runDayRollover() {
  const lastCheck = localStorage.getItem(DAY_ROLLOVER_KEY);
  const now = today();
  localStorage.setItem(DAY_ROLLOVER_KEY, now);
  if (lastCheck === null) return; // primeira vez: não move nada, só registra o dia
  if (lastCheck === now) return;  // já virou hoje: não repete
  performRollover();
  ensureCurrentMonth();
}

save();
runDayRollover();

// Precisa ser declarada cedo: renderFinance() lê esta variável, e ela só era
// criada ao clicar em "Finanças" no menu (ReferenceError se a nuvem chegasse antes).
let financeJustEntered = false;
/* ============================= ABA FINANCEIRA ============================= */
function monthKeyOf(date) {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}
function monthLabelFor(key) {
  const parts = key.split("-").map(Number);
  const d = new Date(parts[0], parts[1] - 1, 1);
  const label = d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}
function currentMonthKey() {
  return monthKeyOf(new Date());
}
function latestFinanceMonthKey() {
  return financeState.months.reduce((mx, m) => (String(m.key) > mx ? String(m.key) : mx), "");
}
function isMonthEditable(m) {
  const latest = latestFinanceMonthKey();
  if (m && financeUnlockedMonthKey && m.key === financeUnlockedMonthKey) return true;
  return latest ? m.key === latest : true;
}
// Aceita "1.234,56", "1234,56", "12.90" e "1,234.56". O teclado numérico do
// celular muitas vezes só tem ponto: um único ponto seguido de 1 ou 2 dígitos
// é o separador dos centavos ("12.90" = 12,90); com 3 dígitos é milhar ("1.500").
function parseMoney(text) {
  if (text == null) return 0;
  const s = String(text).replace(/[^\d,.-]/g, "");
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let sep = -1;
  if (lastComma >= 0 && lastDot >= 0) sep = Math.max(lastComma, lastDot);
  else if (lastComma >= 0 && s.indexOf(",") === lastComma) sep = lastComma;
  else if (lastDot >= 0 && s.indexOf(".") === lastDot && /\.\d{1,2}$/.test(s)) sep = lastDot;
  const digits = (str) => str.replace(/[.,]/g, "");
  const v = parseFloat(sep >= 0 ? digits(s.slice(0, sep)) + "." + digits(s.slice(sep + 1)) : digits(s));
  return isNaN(v) ? 0 : Math.round(v * 100) / 100;
}
function formatMoney(value) {
  const v = Number(value) || 0;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function moneyInputDisplay(value) {
  if (value == null || value === 0) return "";
  return formatMoney(value).replace(/^R\$\s*/, "");
}
function sumEntries(entries) {
  return (entries || []).reduce((acc, e) => acc + (Number(e.value) || 0), 0);
}
// ---- Finanças: vencimentos, categorias e orçamento ----
// (FINANCE_CATEGORIES e BUDGET_THRESHOLDS ficam no topo do arquivo: o estado
// de Finanças é lido do aparelho logo no início, antes deste trecho.)

function normalizeDueDay(value) {
  const day = Math.round(Number(value));
  return day >= 1 && day <= 31 ? day : 0;
}
function normalizeBudgets(raw) {
  const budgets = {};
  Object.entries(raw && typeof raw === "object" ? raw : {}).forEach(([cat, limit]) => {
    if (FINANCE_CATEGORIES.includes(cat) && Number(limit) > 0) budgets[cat] = Math.round(Number(limit) * 100) / 100;
  });
  return budgets;
}
// Alertas já disparados: "AAAA-MM|Categoria|80" → quando. Guarda só o mês atual
// e o anterior, para não crescer para sempre.
function normalizeBudgetAlerts(raw) {
  const keep = new Set([currentMonthKey(), previousMonthKeyOf(currentMonthKey())]);
  const alerts = {};
  Object.entries(raw && typeof raw === "object" ? raw : {}).forEach(([key, at]) => {
    if (keep.has(key.split("|")[0]) && !Number.isNaN(Date.parse(at))) alerts[key] = String(at);
  });
  return alerts;
}
function previousMonthKeyOf(key) {
  const [y, m] = String(key).split("-").map(Number);
  return monthKeyOf(new Date(y, m - 2, 1));
}
function dueDateFor(monthKey, dueDay) {
  const [y, m] = monthKey.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return new Date(y, m - 1, Math.min(dueDay, lastDay));
}
// ---- Finanças · Duas entradas (só na conta da Raquel) ----
// O mês financeiro vai do 5º dia útil até a véspera do 5º dia útil do mês
// seguinte e se divide em dois períodos: a 1ª entrada (5º dia útil) paga o que
// vence até o dia 19; a 2ª (dia 20) paga o resto, inclusive as contas dos
// primeiros dias do mês seguinte. A renda extra (income3, entrada 3) é um
// terceiro bolso, sem data. A sobra de cada uma fica nela (não passa para outra).
// Nas outras contas tudo segue pelo mês do calendário, com uma renda só.
function financeSplitOn() {
  return Boolean(authUser && ADMIN_EMAILS.has(String(authUser.email || "").toLowerCase()));
}
function easterSunday(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return new Date(year, month - 1, ((h + l - 7 * m + 114) % 31) + 1);
}
// Feriados nacionais (Sexta-feira Santa incluída; Carnaval e Corpus Christi são ponto facultativo).
function isNationalHoliday(date) {
  const md = (date.getMonth() + 1) * 100 + date.getDate();
  if ([101, 421, 501, 907, 1012, 1102, 1115, 1120, 1225].includes(md)) return true;
  const easter = easterSunday(date.getFullYear());
  const goodFriday = new Date(easter.getFullYear(), easter.getMonth(), easter.getDate() - 2);
  return date.getMonth() === goodFriday.getMonth() && date.getDate() === goodFriday.getDate();
}
// 5º dia útil do mês: segunda a sexta, sem feriados nacionais.
function fifthBusinessDay(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  let count = 0;
  for (let day = 1; day <= 31; day++) {
    const d = new Date(y, m - 1, day);
    if (d.getDay() === 0 || d.getDay() === 6 || isNationalHoliday(d)) continue;
    if (++count === 5) return d;
  }
  return new Date(y, m - 1, 7);
}
function financeCycleBounds(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const nextStart = fifthBusinessDay(nextMonthKeyOf(monthKey));
  return {
    start1: fifthBusinessDay(monthKey),
    end1: new Date(y, m - 1, 19),
    start2: new Date(y, m - 1, 20),
    end2: new Date(nextStart.getFullYear(), nextStart.getMonth(), nextStart.getDate() - 1)
  };
}
// Mês financeiro de uma data: antes do 5º dia útil ainda é o mês anterior.
function financeCycleKeyOf(date) {
  const key = monthKeyOf(date);
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return day < fifthBusinessDay(key) ? previousMonthKeyOf(key) : key;
}
function financeMonthKeyNow() {
  return financeSplitOn() ? financeCycleKeyOf(new Date()) : currentMonthKey();
}
function financeMonthKeyOfIso(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return financeSplitOn() && d ? financeCycleKeyOf(new Date(y, m - 1, d)) : String(iso).slice(0, 7);
}
// Vencimento de uma conta do mês. Nas duas entradas, um dia antes do 5º dia
// útil é o do mês seguinte (a conta do dia 5 de outubro é a de 05/11).
function financeDueDate(monthKey, dueDay) {
  if (financeSplitOn() && dueDay < fifthBusinessDay(monthKey).getDate()) return dueDateFor(nextMonthKeyOf(monthKey), dueDay);
  return dueDateFor(monthKey, dueDay);
}
function autoEntrada(monthKey, dueDay) {
  if (!dueDay) return 1;
  return financeDueDate(monthKey, dueDay) < financeCycleBounds(monthKey).start2 ? 1 : 2;
}
// De qual entrada sai um gasto: a escolhida à mão ou, nos fixos, a do vencimento.
function entryEntrada(entry, monthKey, kind) {
  if (entry.entrada === 1 || entry.entrada === 2 || entry.entrada === 3) return entry.entrada;
  return kind === "fixed" ? autoEntrada(monthKey, entry.dueDay) : 1;
}
function normalizeEntrada(value) {
  return value === 1 || value === 2 || value === 3 ? value : 0;
}
function financeDayDiff(from, to) {
  return Math.round((new Date(to.getFullYear(), to.getMonth(), to.getDate()) - new Date(from.getFullYear(), from.getMonth(), from.getDate())) / 86400000);
}
function financeSplitTotals(m, now = new Date()) {
  const bounds = financeCycleBounds(m.key);
  const period = (income) => ({ income: Number(income) || 0, fixed: 0, fixedCount: 0, fixedPaid: 0, variable: 0, debts: 0 });
  const p = { 1: period(m.income), 2: period(m.income2), 3: period(m.income3) };
  m.fixed.forEach((e) => {
    const n = entryEntrada(e, m.key, "fixed");
    p[n].fixed += Number(e.value) || 0;
    p[n].fixedCount++;
    if (e.paid) p[n].fixedPaid++;
  });
  m.variable.forEach((e) => { p[entryEntrada(e, m.key, "variable")].variable += Number(e.value) || 0; });
  const isCurrent = m.key === financeMonthKeyNow();
  // Parcelas de dívidas que ainda vão sair (como no "por dia" de um mês só).
  if (isCurrent) {
    (financeState.debts || [])
      .filter((d) => !d.closedAt && d.installment > 0 && !debtPaidThisMonth(d) && !debtMatchingFixed(d, m))
      .forEach((d) => { p[autoEntrada(m.key, d.dueDay)].debts += d.installment; });
  }
  const spent = (x) => x.fixed + x.variable + x.debts;
  // Cada entrada tem a sua sobra: o que sobra de uma não passa sozinho para a outra.
  [1, 2, 3].forEach((n) => { p[n].remain = p[n].income - spent(p[n]); });
  const active = !isCurrent ? 0 : financeDayDiff(bounds.start2, now) < 0 ? 1 : 2;
  p[1].daysLeft = active === 1 ? financeDayDiff(now, bounds.end1) + 1 : 0;
  p[2].daysLeft = active === 2 ? financeDayDiff(now, bounds.end2) + 1 : financeDayDiff(bounds.start2, bounds.end2) + 1;
  p[3].daysLeft = 0;
  return { bounds, active, p1: p[1], p2: p[2], p3: p[3] };
}

// Situação de um gasto fixo no mês corrente: dias até vencer (negativo = atrasado).
function fixedDueInfo(entry, month) {
  if (!entry.dueDay || entry.paid || month.key !== financeMonthKeyNow()) return null;
  const due = financeDueDate(month.key, entry.dueDay);
  const now = new Date();
  const days = Math.round((due - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  return { due, days };
}
function fixedDueLabel(info) {
  if (!info) return "";
  if (info.days < 0) return info.days === -1 ? "venceu ontem" : `venceu há ${-info.days} dias`;
  if (info.days === 0) return "vence hoje";
  if (info.days === 1) return "vence amanhã";
  if (info.days <= 5) return `vence em ${info.days} dias`;
  return "";
}
function categorySpending(month) {
  const totals = {};
  month.variable.forEach((e) => {
    if (e.category) totals[e.category] = (totals[e.category] || 0) + (Number(e.value) || 0);
  });
  return totals;
}
// Confere se alguma categoria cruzou 80% ou 100% do orçamento no mês atual.
// Cada alerta dispara uma vez por mês: aviso na tela aqui e push pelo servidor.
// Garante os campos de orçamento mesmo em um estado de Finanças criado por
// outro caminho (conta nova, estado padrão, versão antiga do app).
function ensureFinanceExtras() {
  if (!financeState.budgets || typeof financeState.budgets !== "object") financeState.budgets = {};
  if (!financeState.budgetAlerts || typeof financeState.budgetAlerts !== "object") financeState.budgetAlerts = {};
  if (!Array.isArray(financeState.debts)) financeState.debts = [];
  if (!Array.isArray(financeState.recurring)) financeState.recurring = [];
}
function checkBudgetAlerts() {
  ensureFinanceExtras();
  const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
  if (!month) return;
  const spent = categorySpending(month);
  const fresh = [];
  Object.entries(financeState.budgets).forEach(([cat, limit]) => {
    const pct = ((spent[cat] || 0) / limit) * 100;
    BUDGET_THRESHOLDS.forEach((th) => {
      const key = `${month.key}|${cat}|${th}`;
      if (pct >= th && !financeState.budgetAlerts[key]) {
        financeState.budgetAlerts[key] = new Date().toISOString();
        fresh.push({ cat, th, spent: spent[cat] || 0, limit });
      }
    });
  });
  if (!fresh.length) return;
  const top = fresh.sort((a, b) => b.th - a.th)[0];
  showToast(top.th >= 100
    ? `${top.cat} passou do orçamento: ${formatMoney(top.spent)} de ${formatMoney(top.limit)}`
    : `${top.cat} chegou a 80% do orçamento: ${formatMoney(top.spent)} de ${formatMoney(top.limit)}`);
}

function buildFinancePushReminders(now) {
  ensureFinanceExtras();
  const items = [];
  const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
  if (!month) return items;
  // Duas entradas: aviso às 9h no dia da 2ª entrada deste mês e no da 1ª do
  // próximo, com o total das contas do período (o próximo mês, se ainda não
  // existe, é estimado pelos fixos deste).
  if (financeSplitOn()) {
    const at9 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0);
    const day = (d) => String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0");
    const t = financeSplitTotals(month, now);
    items.push({
      taskId: `fin-income-${month.key}-2`,
      title: "💰 Caiu a 2ª entrada",
      body: `Contas até ${day(t.bounds.end2)}: ${formatMoney(t.p2.fixed + t.p2.debts)}`,
      fireAt: at9(t.bounds.start2)
    });
    const nextKey = nextMonthKeyOf(month.key);
    const next = financeState.months.find((m) => m.key === nextKey) || month;
    const tn = financeSplitTotals({ ...next, key: nextKey }, now);
    items.push({
      taskId: `fin-income-${nextKey}-1`,
      title: "💰 Caiu a 1ª entrada",
      body: `Contas até ${day(tn.bounds.end1)}: ${formatMoney(tn.p1.fixed)}`,
      fireAt: at9(tn.bounds.start1)
    });
  }
  month.fixed.forEach((entry) => {
    if (!entry.dueDay || entry.paid) return;
    const due = financeDueDate(month.key, entry.dueDay);
    const label = (entry.name || "Conta") + (entry.value ? ` (${formatMoney(entry.value)})` : "");
    const dayBefore = new Date(due.getFullYear(), due.getMonth(), due.getDate() - 1, 9, 0);
    const onDay = new Date(due.getFullYear(), due.getMonth(), due.getDate(), 9, 0);
    items.push({ taskId: `fin-due-${entry.id}-${month.key}-1`, title: "💸 Conta vence amanhã", body: label, fireAt: dayBefore });
    items.push({ taskId: `fin-due-${entry.id}-${month.key}-0`, title: "💸 Conta vence hoje", body: label + " — marque como paga no Ritmo", fireAt: onDay });
  });
  // Parcelas de dívidas. Se a dívida já tem um gasto fixo com vencimento no
  // mês (mesmo nome), o aviso daquele gasto basta.
  financeState.debts.forEach((d) => {
    if (d.closedAt || !d.dueDay || debtPaidThisMonth(d)) return;
    const match = debtMatchingFixed(d, month);
    if (match && match.dueDay) return;
    const due = financeDueDate(month.key, d.dueDay);
    const label = d.name + (d.installment ? ` (${formatMoney(d.installment)})` : "");
    items.push({ taskId: `fin-debt-${d.id}-${month.key}-1`, title: "💳 Parcela vence amanhã", body: label, fireAt: new Date(due.getFullYear(), due.getMonth(), due.getDate() - 1, 9, 0) });
    items.push({ taskId: `fin-debt-${d.id}-${month.key}-0`, title: "💳 Parcela vence hoje", body: label + " — registre o pagamento no Ritmo", fireAt: new Date(due.getFullYear(), due.getMonth(), due.getDate(), 9, 0) });
  });
  // Alertas de orçamento recém-disparados: saem no próximo minuto.
  Object.entries(financeState.budgetAlerts).forEach(([key, at]) => {
    const [monthKey, cat, th] = key.split("|");
    if (monthKey !== month.key) return;
    // Se o limite já foi estourado, o aviso de 80% não precisa sair também.
    if (Number(th) < 100 && financeState.budgetAlerts[`${monthKey}|${cat}|100`]) return;
    const fireAt = new Date(Date.parse(at) + 60000);
    if (fireAt.getTime() < now.getTime()) return;
    const limit = financeState.budgets[cat] || 0;
    const spent = categorySpending(month)[cat] || 0;
    items.push({
      taskId: "fin-budget-" + key,
      title: Number(th) >= 100 ? `🚨 ${cat} passou do orçamento` : `⚠️ ${cat} chegou a 80% do orçamento`,
      body: `${formatMoney(spent)} de ${formatMoney(limit)} neste mês`,
      fireAt
    });
  });
  return items;
}

function normalizeFinance(raw) {
  const months = Array.isArray(raw.months)
    ? raw.months.map((m) => ({
        key: m.key,
        label: m.label || monthLabelFor(m.key),
        income: Number(m.income) || 0,
        income2: Number(m.income2) || 0,
        // Renda extra só é gravada quando tem valor: os meses sem ela ficam
        // iguais aos já sincronizados (senão todo aparelho acharia que mudou).
        ...(Number(m.income3) > 0 ? { income3: Number(m.income3) } : {}),
        fixed: (Array.isArray(m.fixed) ? m.fixed : []).map((e) => ({ id: e.id || makeId(), name: String(e.name || ""), value: Number(e.value) || 0, paid: Boolean(e.paid), dueDay: normalizeDueDay(e.dueDay), seriesId: String(e.seriesId || ""), entrada: normalizeEntrada(e.entrada) })),
        variable: (Array.isArray(m.variable) ? m.variable : []).map((e) => ({ id: e.id || makeId(), name: String(e.name || ""), value: Number(e.value) || 0, paid: Boolean(e.paid), category: FINANCE_CATEGORIES.includes(e.category) ? e.category : "", seriesId: String(e.seriesId || ""), entrada: normalizeEntrada(e.entrada) })),
        goals: (Array.isArray(m.goals) ? m.goals : []).filter(Boolean),
        checklist: (Array.isArray(m.checklist) ? m.checklist : []).map((c) => ({ id: c.id || makeId(), title: String(c.title || ""), done: Boolean(c.done) })).filter((c) => c.title),
        description: String(m.description || "")
      }))
    : [];
  const inv = raw.investments || {};
  return {
    months,
    budgets: normalizeBudgets(raw.budgets),
    budgetAlerts: normalizeBudgetAlerts(raw.budgetAlerts),
    investments: {
      emergency: normalizeInvestmentItem(inv.emergency, "Reserva de emergência", "emergency"),
      challenge: normalizeInvestmentItem(inv.challenge, "Desafio Itaú", "challenge"),
      reserves: (Array.isArray(inv.reserves) ? inv.reserves : []).map((r) => normalizeInvestmentItem(r)),
      goals: normalizeFinanceGoals(inv.goals)
    },
    debts: normalizeDebts(raw.debts),
    recurring: normalizeRecurring(raw.recurring)
  };
}
function defaultFinanceState() {
  const state = {
    months: [{
      key: currentMonthKey(),
      label: monthLabelFor(currentMonthKey()),
      income: 0,
      income2: 0,
      fixed: [],
      variable: [],
      goals: [],
      checklist: [],
      description: ""
    }],
    budgets: {},
    budgetAlerts: {},
    investments: {
      emergency: normalizeInvestmentItem(null, "Reserva de emergência", "emergency"),
      challenge: normalizeInvestmentItem(null, "Desafio Itaú", "challenge"),
      reserves: [],
      goals: []
    },
    debts: [],
    recurring: []
  };
  return state;
}
function saveFinance() {
  checkBudgetAlerts();
  localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(financeState));
  syncFinanceToCloud();
  syncPushRemindersSoon();
}
function syncFinanceToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!financeHydrated) return deferCloudWrite(FINANCE_ROW_ID);
  fsSet(FINANCE_ROW_ID, financeState).catch((error) => console.error("Finance sync error:", error));
}
// `previousBase`: a última versão que este aparelho tinha sincronizado antes
// desta (texto JSON). Só vem quando `data` é resposta do servidor (listener ou
// pergunta direta); sem ela, nenhum mês daqui é retirado.
// `merged`: os dados já são o resultado da junção com o que havia aqui
// (reconcileDoc/writeDocMerged), então valem como estão.
function applyFinanceRemote(data, { previousBase = null, merged = false } = {}) {
  financeHydrated = true;
  if (!data || !Array.isArray(data.months) || !data.months.length) return;
  // Adiado porque a pessoa está digitando: quando for aplicado, o que há aqui
  // pode ter mudado, então volta a valer a regra cuidadosa (sem `merged`).
  if (isTypingNow()) { retryRemoteApplyLater("finance", () => applyFinanceRemote(data, { previousBase })); return; }
  const incoming = normalizeFinance(data);
  isSyncingFinanceFromCloud = true;
  try {
    const byKey = new Map();
    incoming.months.forEach((m) => byKey.set(m.key, m));
    // Mês que existe aqui e não veio da nuvem: se é novo ou foi mexido neste
    // aparelho, fica. Se está igualzinho ao que já tinha sido sincronizado, é
    // porque foi excluído em outro aparelho — e sai daqui também. (Antes ele
    // ficava e subia de novo na gravação seguinte: o mês excluído "voltava".)
    let syncedMonths = null;
    const deletedElsewhere = (m) => {
      if (typeof previousBase !== "string") return false;
      try {
        if (!syncedMonths) {
          const base = JSON.parse(previousBase);
          syncedMonths = new Map((base && Array.isArray(base.months) ? base.months : []).map((x) => [x.key, x]));
        }
        const synced = syncedMonths.get(m.key);
        const normalized = (month) => stableStringify(normalizeFinance({ months: [month] }).months[0]);
        return Boolean(synced) && normalized(synced) === normalized(m);
      } catch { return false; }
    };
    if (!merged) financeState.months.forEach((m) => {
      if (!byKey.has(m.key)) {
        const hasContent =
          Number(m.income) > 0 ||
          Number(m.income2) > 0 ||
          Number(m.income3) > 0 ||
          m.fixed.length > 0 ||
          m.variable.length > 0 ||
          (m.goals && m.goals.length > 0) ||
          (m.checklist && m.checklist.length > 0) ||
          (m.description && m.description.length > 0);
        if (hasContent && !deletedElsewhere(m)) byKey.set(m.key, m);
      }
    });
    financeState = normalizeFinance({
      months: [...byKey.values()],
      investments: incoming.investments,
      budgets: incoming.budgets,
      debts: incoming.debts,
      recurring: incoming.recurring,
      // Junta os alertas já disparados nos dois lados, para nenhum repetir.
      budgetAlerts: { ...(financeState.budgetAlerts || {}), ...incoming.budgetAlerts }
    });
  } finally {
    isSyncingFinanceFromCloud = false;
  }
localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(financeState));
  // Redesenhar a aba recria a tabela inteira e a página encolhe por um instante,
  // o que joga a rolagem para o topo. Guarda e devolve a posição para quem está
  // no meio do preenchimento não perder o lugar.
  const scrollBefore = window.scrollY;
  renderFinance();
  if (scrollBefore > 0) window.scrollTo({ top: scrollBefore });
  updateFinanceNavCount();
}

// Sync finance when window gains focus (catches up if realtime missed)
window.addEventListener("focus", () => {
  if (passwordReady) syncFinanceToCloud();
});
// Also sync on visibility change (mobile tab switch)
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && passwordReady) syncFinanceToCloud();
});

function ensureCurrentMonth() {
  const key = financeMonthKeyNow();
  // Nas duas entradas o mês é o ciclo: do dia 1 ao 5º dia útil ainda vale o
  // mês anterior. O mês do calendário criado vazio nesses dias (estado novo,
  // antes de saber da conta) ficava como o mais recente e travava o do ciclo.
  const early = financeSplitOn() && currentMonthKey() > key
    ? financeState.months.find((m) => m.key === currentMonthKey() && !m.income && !m.income2 && !m.income3 && !m.fixed.length && !m.variable.length && !(m.goals || []).length && !(m.checklist || []).length && !m.description)
    : null;
  if (early) {
    financeState.months = financeState.months.filter((m) => m !== early);
    financeActiveMonthIndex = 0;
    if (financeState.months.some((m) => m.key === key)) {
      financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === key);
      saveFinance();
      return;
    }
  }
  if (financeState.months.some((m) => m.key === key)) return;
  financeState.months.unshift({
    key: key,
    label: monthLabelFor(key),
    income: 0,
    income2: 0,
    fixed: [],
    variable: [],
    goals: [],
    checklist: [],
    description: ""
  });
  materializeRecurring(financeState.months[0]);
  saveFinance();
}
function nextMonthKeyOf(key) {
  const parts = key.split("-").map(Number);
  return monthKeyOf(new Date(parts[0], parts[1], 1));
}
function addNextMonth() {
  const maxKey = financeState.months.reduce((mx, m) => (String(m.key) > mx ? String(m.key) : mx), "");
  const baseKey = maxKey || financeMonthKeyNow();
  let nextKey = nextMonthKeyOf(baseKey);
  let guard = 0;
  while (financeState.months.some((m) => m.key === nextKey) && guard < 60) {
    nextKey = nextMonthKeyOf(nextKey);
    guard++;
  }
  financeState.months.push({
    key: nextKey,
    label: monthLabelFor(nextKey),
    income: 0,
    income2: 0,
    fixed: [],
    variable: [],
    goals: [],
    checklist: [],
    description: ""
  });
  financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === nextKey);
  const repeated = materializeRecurring(financeState.months[financeActiveMonthIndex]);
  saveFinance();
  renderFinance();
  showToast(monthLabelFor(nextKey) + " adicionado." + (repeated ? ` ${repeated} ${repeated === 1 ? "gasto repetido entrou" : "gastos repetidos entraram"} sozinho${repeated === 1 ? "" : "s"}.` : ""));
}

let boardMonthKey = null;

function boardMonth() {
  return financeState.months.find((m) => m.key === boardMonthKey) || financeActiveMonth();
}

function openFinanceBoard() {
  boardMonthKey = financeActiveMonth().key;
  renderFinanceBoard();
  $("#financeBoardBackdrop")?.classList.remove("hidden");
}
function closeFinanceBoard() {
  $("#financeBoardBackdrop")?.classList.add("hidden");
  boardMonthKey = null;
}
function renderFinanceBoard() {
  const m = boardMonth();
  if (!m) return;
  const goals = m.goals || (m.goals = []);
  const checklist = m.checklist || (m.checklist = []);
  $("#boardModalTitle").textContent = "Quadro de " + m.label;

  const goalsWrap = $("#boardGoalsList");
  goalsWrap.innerHTML = "";
  goals.forEach((g, i) => {
    const row = document.createElement("div");
    row.className = "board-item";
    const input = document.createElement("input");
    input.className = "board-text-input";
    input.value = g;
    input.addEventListener("input", () => { goals[i] = input.value; saveFinanceSoon(); });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "board-del";
    del.title = "Remover";
    del.innerHTML = "&times;";
    del.addEventListener("click", () => { goals.splice(i, 1); saveFinance(); renderFinanceBoard(); });
    row.appendChild(input);
    row.appendChild(del);
    goalsWrap.appendChild(row);
  });

  const checkWrap = $("#boardCheckList");
  checkWrap.innerHTML = "";
  checklist.forEach((item, i) => {
    const row = document.createElement("div");
    row.className = "board-item" + (item.done ? " done" : "");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "board-check";
    check.checked = item.done;
    check.addEventListener("change", () => { item.done = check.checked; saveFinanceSoon(); });
    const input = document.createElement("input");
    input.className = "board-text-input";
    input.value = item.title;
    input.addEventListener("input", () => { item.title = input.value; saveFinanceSoon(); });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "board-del";
    del.title = "Remover";
    del.innerHTML = "&times;";
    del.addEventListener("click", () => { checklist.splice(i, 1); saveFinance(); renderFinanceBoard(); });
    row.appendChild(check);
    row.appendChild(input);
    row.appendChild(del);
    checkWrap.appendChild(row);
  });

  const desc = $("#boardDescText");
  desc.value = m.description || "";
  $("#boardDescMeta").textContent = (m.description || "").length + " caracteres";
}
function addBoardGoal() {
  const m = boardMonth();
  const inp = $("#boardGoalInput");
  const val = inp.value.trim();
  if (!val) return inp.focus();
  (m.goals || (m.goals = [])).push(val);
  inp.value = "";
  saveFinance();
  renderFinanceBoard();
}
function addBoardCheck() {
  const m = boardMonth();
  const inp = $("#boardCheckInput");
  const val = inp.value.trim();
  if (!val) return inp.focus();
  (m.checklist || (m.checklist = [])).push({ id: makeId(), title: val, done: false });
  inp.value = "";
  saveFinance();
  renderFinanceBoard();
}
function deleteFinanceMonth(key) {
  const m = financeState.months.find((x) => x.key === key);
  if (!m) return;
  const count = m.fixed.length + m.variable.length;
  let msg = "Excluir " + m.label + "?";
  if (count > 0) msg = "Excluir " + m.label + " e todos os seus " + count + " gastos registrados?";
  if (!confirm(msg)) return;
  financeState.months = financeState.months.filter((x) => x.key !== key);
  financeActiveMonthIndex = Math.max(0, financeActiveMonthIndex - 1);
  if (boardMonthKey === key) closeFinanceBoard();
  saveFinance();
  renderFinance();
  showToast(m.label + " excluído.");
}

function financeActiveMonth() {
  ensureCurrentMonth();
  const idx = Math.min(Math.max(0, financeActiveMonthIndex), financeState.months.length - 1);
  return financeState.months[idx] || financeState.months[0];
}
function financeArchivedMonths() {
  const latest = latestFinanceMonthKey();
  return financeState.months.filter((m) => m.key !== latest);
}
function activeMonthTotals() {
  const m = financeActiveMonth();
  const fixed = sumEntries(m.fixed);
  const variable = sumEntries(m.variable);
  const total = fixed + variable;
  return { fixed, variable, total, income: monthIncome(m), remain: monthIncome(m) - total };
}
function monthIncome(m) {
  return (Number(m && m.income) || 0) + (Number(m && m.income2) || 0) + (Number(m && m.income3) || 0);
}
function financeTotalCount() {
  const m = financeActiveMonth();
  return (m.fixed || []).length + (m.variable || []).length;
}

function financeNavCountEl() {
  return $("#financeCount");
}
function updateFinanceNavCount() {
  const el = financeNavCountEl();
  if (el) {
    el.textContent = financeTotalCount();
    el.dataset.empty = String(financeTotalCount() === 0);
  }
}

function renderFinance() {
  if (!passwordReady) return;
  if (currentView !== "finance") return;
  const section = $("#financeSection");
  if (!section) return;
  section.classList.remove("hidden");
  updateFinanceNavCount();

  if (financeJustEntered) {
    financeJustEntered = false;
    financeUnlockedMonthKey = null;
    financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === latestFinanceMonthKey());
    if (financeActiveMonthIndex < 0) financeActiveMonthIndex = 0;
    pullFinanceFromCloud();
  }

  const m = financeActiveMonth();
  if (financeUnlockedMonthKey && financeUnlockedMonthKey !== m.key) financeUnlockedMonthKey = null;
  document.getElementById("financeMonthTitle").textContent = m.label;
  const subtitle = document.getElementById("financeMonthSubtitle");
  const isLatest = m.key === latestFinanceMonthKey();
  if (isLatest) {
    subtitle.textContent = "Ritmo das suas finanças.";
  } else if (financeUnlockedMonthKey === m.key) {
    subtitle.innerHTML = 'Mês anterior — <strong>destravado para correção</strong>. <button type="button" class="link-btn" data-fin-lock>Travar de novo</button>';
  } else {
    subtitle.innerHTML = 'Mês anterior — arquivado. <button type="button" class="link-btn" data-fin-unlock>Destravar para corrigir</button>';
  }

  renderMonthChips();
  renderFinanceSummary();
  renderFinanceRows("fixed");
  renderFinanceRows("variable");
  renderFinanceChart();
  renderBudgets();
  renderDebts();
  renderInvestments();
  renderArchive();
}

// ==================== Utilitários de data e arquivo ====================
function formatShortDate(dateStr) {
  const d = new Date(dateStr + "T12:00:00");
  if (isNaN(d)) return dateStr;
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(d).replace(".", "");
}
function formatMinutes(total) {
  const h = Math.floor(total / 60);
  const m = Math.round(total % 60);
  return h ? `${h}h${m ? String(m).padStart(2, "0") : ""}` : `${m} min`;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---- Datas e busca (vieram dos Estudos antigos) ----
// Ignora maiúsculas e acentos ("revisao" encontra "Revisão").
function normalizeSearchText(text) {
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
// Destaca as palavras buscadas no texto (já escapado).
function highlightSearch(text, query) {
  const original = String(text || "");
  const words = String(query || "").split(/\s+/).filter(Boolean);
  if (!words.length) return escapeHtml(original);
  const plain = normalizeSearchText(original);
  // Normalizar pode mudar o tamanho da string (ex.: "ﬁ"); nesse caso não destaca.
  if (plain.length !== original.length) return escapeHtml(original);
  const marks = new Array(original.length).fill(false);
  words.forEach((word) => {
    let from = 0;
    for (let at = plain.indexOf(word, from); at !== -1; at = plain.indexOf(word, from)) {
      for (let i = at; i < at + word.length; i++) marks[i] = true;
      from = at + word.length;
    }
  });
  let html = "";
  let open = false;
  for (let i = 0; i < original.length; i++) {
    if (marks[i] && !open) { html += "<mark>"; open = true; }
    if (!marks[i] && open) { html += "</mark>"; open = false; }
    html += escapeHtml(original[i]);
  }
  return html + (open ? "</mark>" : "");
}
function dateOfIsoSafe(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
function addDaysIso(iso, days) {
  const d = dateOfIsoSafe(iso);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}
// ==================== Estudos · Tela ====================
// Estudos é a Biblioteca (16-biblioteca-*.js): Hoje · Semana · Biblioteca ·
// Registros · Painel. O sistema anterior (assuntos com etapas, cronograma de
// 3 h, preparação ANPD, Provas e Caderno) saiu em dez/2026: os documentos 4 e 6
// continuam na nuvem, intactos, e seguem nos backups diários como arquivados.
const HEALTH_ROW_ID = 3;      // Saúde (arquivada)
const STUDIES_ROW_ID = 4;     // Estudos antigos (arquivado)
const STUDY_LIB_ROW_ID = 6;   // Jurisprudência e provas (arquivado)
const WORKOUT_ROW_ID = 8;     // Treinos (arquivado)
// Cópias locais dos Estudos antigos: só a nuvem e os backups guardam esses dados agora.
try { ["ritmo-studies-v1", "ritmo-study-lib-v1"].forEach((k) => localStorage.removeItem(k)); } catch {}

let studiesTab = "bhoje";

// O contador do menu mostra os blocos de hoje que faltam.
function studiesCountBadge() {
  return bibState.blocks.filter((b) => b.date === today() && b.status !== "feito").length;
}

function updateStudiesNavCount() {
  const el = $("#studiesCount");
  if (el) el.textContent = studiesCountBadge();
}

function renderStudies() {
  if (currentView !== "studies") return;
  updateStudiesNavCount();
  $$("#studiesTabs .studies-tab").forEach((t) => t.classList.toggle("active", t.dataset.studiesTab === studiesTab));
  renderBibTab();
}

function setStudiesTab(tab) {
  studiesTab = BIB_TABS.includes(tab) ? tab : "bhoje";
  renderStudies();
}

function initStudiesScreen() {
  $("#studiesTabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-studies-tab]");
    if (btn) setStudiesTab(btn.dataset.studiesTab);
  });
}
// ==================== Estudos · Biblioteca · Janela genérica ====================
// Uma janela só (#anpdDialog, nome herdado da antiga preparação ANPD) serve a
// todos os formulários da Biblioteca: título, corpo em HTML e o que fazer ao
// salvar. onSubmit devolve algo verdadeiro para fechar ("saved" redesenha Estudos).
let appDialogSubmit = null;
function appOpenDialog(title, body, onSubmit, { submit = "Salvar", extra = "" } = {}) {
  const backdrop = $("#anpdDialogBackdrop");
  const box = $("#anpdDialog");
  if (!backdrop || !box) return;
  appDialogSubmit = onSubmit;
  box.innerHTML = `<div class="modal-header"><h2>${escapeHtml(title)}</h2><button class="icon-button" type="button" data-an-close aria-label="Fechar">×</button></div>
    <form id="anpdDialogForm" class="an-form">${body}<div class="modal-actions an-modal-actions">${extra}<span class="an-spacer"></span><button class="secondary-button" type="button" data-an-close>Cancelar</button><button class="primary-button" type="submit">${escapeHtml(submit)}</button></div></form>`;
  backdrop.classList.remove("hidden");
  setTimeout(() => box.querySelector("input, select, textarea")?.focus(), 30);
}
function appCloseDialog() {
  $("#anpdDialogBackdrop")?.classList.add("hidden");
  appDialogSubmit = null;
}
const appField = (label, control, hint) => `<label class="an-field">${label}${control}${hint ? `<small>${hint}</small>` : ""}</label>`;
const appOptions = (list, current) => list.map(([v, l]) => `<option value="${escapeHtml(v)}"${String(v) === String(current) ? " selected" : ""}>${escapeHtml(l)}</option>`).join("");
const appVal = (form, name) => (form.elements[name] ? form.elements[name].value : "");

function initAppDialog() {
  const backdrop = $("#anpdDialogBackdrop");
  backdrop?.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-an-close]")) appCloseDialog();
  });
  $("#anpdDialog")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!appDialogSubmit) return;
    const result = appDialogSubmit(e.target);
    if (!result) return;
    appCloseDialog();
    renderStudies();
  });
}
initAppDialog();
// ==================== Estudos · Biblioteca · Lógica ====================
// Funções que mexem nos dados (sem HTML). A tela fica em 16-biblioteca-tela.js
// e os indicadores em 16-biblioteca-painel.js. Toda alteração termina em
// saveBib() (grava no aparelho e na nuvem) e bibAfterChange() (redesenha).

// ---- Desfazer (só a última ação destrutiva, na memória) ----
let bibUndoSnap = null;
function bibSnapshot(label) { bibUndoSnap = { label, json: JSON.stringify(bibState), ts: Date.now() }; }
// O desfazer vale por 2 minutos: depois disso voltar a cópia apagaria o que veio depois.
const bibUndoAvailable = () => Boolean(bibUndoSnap) && Date.now() - bibUndoSnap.ts < 120000;
function bibUndo() {
  if (!bibUndoAvailable()) { bibUndoSnap = null; return false; }
  bibState = normalizeBib(JSON.parse(bibUndoSnap.json));
  bibUndoSnap = null;
  saveBib();
  bibAfterChange();
  return true;
}

// Redesenha o que depende da biblioteca (só se a tela estiver aberta).
function bibAfterChange() {
  try {
    if (currentView === "studies" && typeof renderStudies === "function") {
      const scrollBefore = window.scrollY;
      renderStudies();
      if (scrollBefore > 0) window.scrollTo({ top: scrollBefore });
    }
    if (typeof renderBibToday === "function") renderBibToday();
  } catch (e) { console.warn("bibAfterChange:", e); }
}
function bibCommit() { saveBib(); bibAfterChange(); }

// ---- Consultas ----
const bibDiscipline = (id) => bibState.disciplines.find((d) => d.id === id) || null;
const bibMatter = (id) => bibState.matters.find((m) => m.id === id) || null;
const bibTopic = (id) => bibState.topics.find((t) => t.id === id) || null;
function bibDisciplineOfTopic(topic) {
  const m = topic && bibMatter(topic.matterId);
  return m ? bibDiscipline(m.disciplineId) : null;
}
function bibActiveDisciplines() { return bibState.disciplines.filter((d) => !d.archived).sort((a, b) => a.order - b.order); }
function bibMattersOf(disciplineId) { return bibState.matters.filter((m) => m.disciplineId === disciplineId).sort((a, b) => a.order - b.order); }
function bibTopicsOf(matterId) { return bibState.topics.filter((t) => t.matterId === matterId).sort((a, b) => a.order - b.order); }
function bibTopicsOfDiscipline(disciplineId) {
  const ids = new Set(bibMattersOf(disciplineId).map((m) => m.id));
  const matterOrder = new Map(bibState.matters.map((m) => [m.id, m.order]));
  return bibState.topics.filter((t) => ids.has(t.matterId))
    .sort((a, b) => (matterOrder.get(a.matterId) - matterOrder.get(b.matterId)) || (a.order - b.order));
}
function bibTopicLabel(topic) {
  const m = topic && bibMatter(topic.matterId);
  return topic ? (m ? m.name + " › " : "") + topic.name : "";
}
// Nome do bloco: tópico da biblioteca OU texto livre.
function bibBlockTitle(block) {
  const t = block.topicId && bibTopic(block.topicId);
  if (t) return t.name;
  return block.freeText || BIB_BLOCK_TYPES[block.type] || "Estudo";
}

// ---- Importar / exportar ----
const BIB_SEED_TYPE_MAP = {
  lei: "lei", artigos: "artigos", decreto: "decreto", resolucao: "resolucao", enunciado: "enunciado", guia_oficial: "guia_oficial",
  jurisprudencia: "jurisprudencia", constituicao: "constituicao", site: "site", questoes: "questoes", estudo_com_claude: "estudo_com_claude", curso: "curso"
};
const BIB_SEED_TOPIC_MAP = { proximo_da_trilha: "proximo", livre: "livre", topicos_da_semana: "semana", revisoes_pendentes: "revisoes" };

// Converte o formato do arquivo seed (disciplinas > materias > topicos > fontes)
// no formato plano da biblioteca.
function bibFromSeed(seed) {
  const out = bibEmpty();
  const c = seed.concurso;
  if (c) out.concurso = { name: c.nome, organ: c.orgao, board: c.banca, style: c.estilo_prova, note: c.observacao, editalDate: c.edital_previsto };
  (seed.disciplinas || []).forEach((d, di) => {
    out.disciplines.push({ id: d.id, name: d.nome, color: d.cor, weight: d.peso, contest: d.concurso, note: d.observacao || "", order: di });
    (d.materias || []).forEach((m, mi) => {
      out.matters.push({ id: m.id, disciplineId: d.id, name: m.nome, order: mi });
      (m.topicos || []).forEach((t, ti) => {
        out.topics.push({
          id: t.id, matterId: m.id, order: t.ordem != null ? t.ordem : ti, name: t.nome, sessions: t.sessoes_estimadas, focus: t.foco_cebraspe || "",
          sources: (t.fontes || []).map((f, fi) => ({
            id: t.id + "-f" + (fi + 1), type: BIB_SEED_TYPE_MAP[f.tipo] || "site", name: f.nome, provisions: f.dispositivos || "",
            url: f.url || "", verify: f.status === "a_verificar", note: f.obs || ""
          }))
        });
      });
    });
  });
  (seed.trilha && seed.trilha.semanas || []).forEach((w) => out.trail.push({ id: "s" + w.semana, week: w.semana, start: w.inicio, mark: w.marco || "", topicIds: w.topicos || [] }));
  ((seed.modelo_semanal && seed.modelo_semanal.blocos) || []).forEach((b, i) => out.template.push({
    id: "t" + (i + 1), day: b.dia, time: b.inicio, duration: b.duracao_min, disciplineId: b.disciplina,
    type: b.tipo, topic: BIB_SEED_TOPIC_MAP[b.topico] || "livre"
  }));
  return out;
}

// Junta `incoming` (já no formato da biblioteca) com o que existe, SEM apagar
// nem sobrescrever nada: só entra o que ainda não existe (pelo id). Assim dá
// para importar o mesmo arquivo de novo sem duplicar e sem perder o que você
// editou ou o progresso dos tópicos.
function bibMergeIn(incoming) {
  const inc = normalizeBib(incoming);
  const added = { disciplines: 0, matters: 0, topics: 0, sources: 0 };
  const addMissing = (key, counter) => {
    const have = new Set(bibState[key].map((x) => x.id));
    inc[key].forEach((x) => { if (!have.has(x.id)) { bibState[key].push(x); if (counter) added[counter]++; } });
  };
  addMissing("disciplines", "disciplines");
  addMissing("matters", "matters");
  const haveTopics = new Map(bibState.topics.map((t) => [t.id, t]));
  inc.topics.forEach((t) => {
    const cur = haveTopics.get(t.id);
    if (!cur) { bibState.topics.push(t); added.topics++; added.sources += t.sources.length; return; }
    const haveSrc = new Set(cur.sources.map((s) => s.id));
    t.sources.forEach((s) => { if (!haveSrc.has(s.id)) { cur.sources.push(s); added.sources++; } });
  });
  addMissing("trail");
  addMissing("template");
  if (!bibState.concurso && inc.concurso) bibState.concurso = inc.concurso;
  return added;
}

// Recebe o texto de um arquivo .json (seed ou exportação da própria biblioteca).
function bibImportText(text) {
  let data;
  try { data = JSON.parse(text); } catch { return { ok: false, error: "O arquivo não é um JSON válido." }; }
  let incoming;
  if (data && Array.isArray(data.disciplinas)) incoming = bibFromSeed(data);
  else if (data && Array.isArray(data.disciplines)) incoming = data;
  else if (data && data.biblioteca && Array.isArray(data.biblioteca.disciplines)) incoming = data.biblioteca;
  else return { ok: false, error: "Não reconheci este arquivo. Use o seed da biblioteca ou uma exportação do Ritmo." };
  bibSnapshot("importação");
  const added = bibMergeIn(incoming);
  bibCommit();
  return { ok: true, added };
}

function bibExportObject() {
  return { app: "Ritmo", tipo: "biblioteca", versao: 1, exportedAt: new Date().toISOString(), biblioteca: JSON.parse(JSON.stringify(normalizeBib(bibState))) };
}

// ---- Disciplinas, matérias, tópicos, fontes ----
function bibSaveDiscipline(data) {
  const d = data.id && bibDiscipline(data.id);
  if (d) Object.assign(d, data);
  else bibState.disciplines.push({ id: makeId(), order: bibState.disciplines.length, ...data });
  bibCommit();
}
function bibDeleteDiscipline(id) {
  const d = bibDiscipline(id);
  if (!d) return;
  bibSnapshot("exclusão de “" + d.name + "”");
  const mIds = new Set(bibMattersOf(id).map((m) => m.id));
  bibState.topics = bibState.topics.filter((t) => !mIds.has(t.matterId));
  bibState.matters = bibState.matters.filter((m) => m.disciplineId !== id);
  bibState.disciplines = bibState.disciplines.filter((x) => x.id !== id);
  // Blocos e registros antigos ficam (viram texto livre) para não perder histórico.
  bibState.blocks.forEach((b) => { if (b.disciplineId === id) { b.disciplineId = ""; } });
  bibState.logs.forEach((l) => { if (l.disciplineId === id) { l.disciplineId = ""; } });
  bibCommit();
}
function bibSaveMatter(data) {
  const m = data.id && bibMatter(data.id);
  if (m) Object.assign(m, data);
  else bibState.matters.push({ id: makeId(), order: bibMattersOf(data.disciplineId).length, ...data });
  bibCommit();
}
function bibDeleteMatter(id) {
  const m = bibMatter(id);
  if (!m) return;
  bibSnapshot("exclusão de “" + m.name + "”");
  bibState.topics = bibState.topics.filter((t) => t.matterId !== id);
  bibState.matters = bibState.matters.filter((x) => x.id !== id);
  bibCommit();
}
function bibSaveTopic(data) {
  const t = data.id && bibTopic(data.id);
  if (t) Object.assign(t, data);
  else bibState.topics.push({ id: makeId(), order: bibTopicsOf(data.matterId).length, status: "nao_iniciado", sources: [], reviews: [], ...data });
  bibCommit();
}
function bibDeleteTopic(id) {
  const t = bibTopic(id);
  if (!t) return;
  bibSnapshot("exclusão de “" + t.name + "”");
  bibState.topics = bibState.topics.filter((x) => x.id !== id);
  // Blocos que apontavam para ele passam a texto livre.
  bibState.blocks.forEach((b) => { if (b.topicId === id) { b.freeText = b.freeText || t.name; b.topicId = ""; } });
  bibCommit();
}
function bibSetTopicStatus(id, status) {
  const t = bibTopic(id);
  if (!t || !BIB_TOPIC_STATUS[status]) return;
  t.status = status;
  if (status === "revisado" || status === "dominado") t.lastReview = today();
  bibCommit();
}
function bibSaveSource(topicId, data) {
  const t = bibTopic(topicId);
  if (!t) return;
  const s = data.id && t.sources.find((x) => x.id === data.id);
  if (s) Object.assign(s, data);
  else t.sources.push({ id: topicId + "-f" + Date.now().toString(36), ...data });
  bibCommit();
}
function bibDeleteSource(topicId, sourceId) {
  const t = bibTopic(topicId);
  if (!t) return;
  bibSnapshot("exclusão de uma fonte");
  t.sources = t.sources.filter((s) => s.id !== sourceId);
  bibCommit();
}

// ---- Busca (lei, artigo, palavra) ----
function bibSearch(query) {
  const q = normalizeSearchText(query);
  if (!q) return [];
  const words = q.split(/\s+/).filter(Boolean);
  const hits = [];
  bibState.topics.forEach((t) => {
    const m = bibMatter(t.matterId);
    const d = m && bibDiscipline(m.disciplineId);
    const hay = normalizeSearchText([
      t.name, t.focus, m && m.name, d && d.name,
      ...t.sources.map((s) => [s.name, s.provisions, s.note, BIB_SOURCE_TYPES[s.type]].join(" "))
    ].join(" "));
    if (words.every((w) => hay.includes(w))) hits.push(t);
  });
  return hits.slice(0, 80);
}

// ---- Blocos do cronograma ----
function bibWeekStart(iso) {
  const d = dateOfIsoSafe(iso);
  const back = (d.getDay() + 6) % 7; // segunda = 0
  return addDaysIso(iso, -back);
}
// Próximo tópico ainda não estudado da disciplina: segue a trilha e depois a
// ordem da biblioteca; ignora os que já estão em outro bloco pendente.
function bibNextTopic(disciplineId, skipIds) {
  const skip = new Set(skipIds || []);
  bibState.blocks.forEach((b) => { if (b.status !== "feito" && b.topicId) skip.add(b.topicId); });
  const all = bibTopicsOfDiscipline(disciplineId);
  const trailOrder = [];
  bibState.trail.slice().sort((a, b) => a.week - b.week).forEach((w) => w.topicIds.forEach((id) => trailOrder.push(id)));
  const rank = new Map(trailOrder.map((id, i) => [id, i]));
  const sorted = all.slice().sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 1e6) - (rank.has(b.id) ? rank.get(b.id) : 1e6));
  return sorted.find((t) => t.status === "nao_iniciado" && !skip.has(t.id)) || null;
}
function bibSaveBlock(data) {
  const b = data.id && bibState.blocks.find((x) => x.id === data.id);
  if (b) Object.assign(b, data);
  else bibState.blocks.push({ id: makeId(), status: "pendente", type: "teoria", duration: 60, ...data });
  bibCommit();
}
function bibDeleteBlock(id) {
  const b = bibState.blocks.find((x) => x.id === id);
  if (!b) return;
  bibSnapshot("exclusão do bloco");
  bibState.blocks = bibState.blocks.filter((x) => x.id !== id);
  // Registro gerado por este bloco continua (é histórico), só perde o vínculo.
  bibState.logs.forEach((l) => { if (l.blockId === id) l.blockId = ""; });
  bibCommit();
}
function bibDuplicateBlock(id, date) {
  const b = bibState.blocks.find((x) => x.id === id);
  if (!b) return;
  bibState.blocks.push({ ...b, id: makeId(), date: date || b.date, status: "pendente", logId: "", tplId: "" });
  bibCommit();
}
function bibPostponeBlock(id, date) {
  const b = bibState.blocks.find((x) => x.id === id);
  if (!b) return;
  b.status = "adiado";
  if (date) { b.date = date; b.status = "pendente"; }
  bibCommit();
}
// Cria os blocos de uma semana (segunda a domingo) a partir do modelo semanal.
// Não repete blocos já gerados. Devolve quantos criou.
function bibGenerateWeek(weekStartIso) {
  const start = bibWeekStart(weekStartIso);
  const used = [];
  let n = 0;
  bibState.template.forEach((tpl) => {
    const date = addDaysIso(start, BIB_WEEKDAYS.indexOf(tpl.day) === 0 ? 6 : BIB_WEEKDAYS.indexOf(tpl.day) - 1);
    if (bibState.blocks.some((b) => b.tplId === tpl.id && b.date === date)) return;
    const block = { id: makeId(), date, time: tpl.time, duration: tpl.duration, disciplineId: tpl.disciplineId, type: tpl.type, status: "pendente", topicId: "", freeText: "", note: "", tplId: tpl.id };
    if (tpl.topic === "proximo") {
      const t = bibNextTopic(tpl.disciplineId, used);
      if (t) { block.topicId = t.id; used.push(t.id); }
    } else if (tpl.topic === "semana") block.freeText = "Questões dos tópicos da semana";
    else if (tpl.topic === "revisoes") block.freeText = "Revisões pendentes";
    bibState.blocks.push(block);
    n++;
  });
  if (n) bibCommit();
  return n;
}

// ---- Concluir bloco → registro + progresso do tópico ----
function bibScheduleReviews(topic, fromIso) {
  if (topic.reviews.length) return;
  topic.reviews = BIB_REVIEW_DAYS.map((d) => ({ id: "r" + d, days: d, due: addDaysIso(fromIso, d), done: "" }));
}
// opts: { minutes, questions, correct, note, topicStatus }
function bibCompleteBlock(blockId, opts) {
  const b = bibState.blocks.find((x) => x.id === blockId);
  if (!b) return null;
  const o = opts || {};
  const log = {
    id: b.logId && bibState.logs.some((l) => l.id === b.logId) ? b.logId : makeId(),
    date: b.date <= today() ? b.date : today(),
    blockId: b.id, disciplineId: b.disciplineId, topicId: b.topicId, freeText: b.topicId ? "" : bibBlockTitle(b),
    minutes: o.minutes != null ? o.minutes : b.duration,
    questions: o.questions || 0, correct: o.correct || 0, note: o.note || "", createdAt: Date.now()
  };
  const existing = bibState.logs.findIndex((l) => l.id === log.id);
  if (existing >= 0) bibState.logs[existing] = { ...bibState.logs[existing], ...log, createdAt: bibState.logs[existing].createdAt };
  else bibState.logs.push(log);
  b.status = "feito";
  b.logId = log.id;
  const t = b.topicId && bibTopic(b.topicId);
  if (t) {
    t.lastStudied = log.date;
    if (o.topicStatus && BIB_TOPIC_STATUS[o.topicStatus]) t.status = o.topicStatus;
    else if (t.status === "nao_iniciado") t.status = "em_estudo";
    if (t.status === "revisado" || t.status === "dominado") t.lastReview = log.date;
    if (b.type !== "revisao") bibScheduleReviews(t, log.date);
  }
  bibCommit();
  return log;
}
// Desmarcar um bloco feito: tira o registro gerado por ele e volta para pendente.
function bibReopenBlock(blockId) {
  const b = bibState.blocks.find((x) => x.id === blockId);
  if (!b) return;
  bibSnapshot("desmarcar bloco");
  bibState.logs = bibState.logs.filter((l) => l.id !== b.logId);
  b.logId = "";
  b.status = "pendente";
  bibCommit();
}
function bibSaveLog(data) {
  const l = data.id && bibState.logs.find((x) => x.id === data.id);
  if (l) Object.assign(l, data);
  else bibState.logs.push({ id: makeId(), createdAt: Date.now(), date: today(), ...data });
  bibCommit();
}
function bibDeleteLog(id) {
  const l = bibState.logs.find((x) => x.id === id);
  if (!l) return;
  bibSnapshot("exclusão do registro");
  bibState.logs = bibState.logs.filter((x) => x.id !== id);
  bibState.blocks.forEach((b) => { if (b.logId === id) { b.logId = ""; b.status = "pendente"; } });
  bibCommit();
}

// ---- Revisões espaçadas dos tópicos ----
function bibDueReviews(iso) {
  const now = iso || today();
  const out = [];
  bibState.topics.forEach((t) => t.reviews.forEach((rv) => { if (!rv.done && rv.due <= now) out.push({ topic: t, review: rv }); }));
  return out.sort((a, b) => a.review.due.localeCompare(b.review.due));
}
// Contagens das revisões para o Hoje, o resumo da manhã e o fechamento do dia.
function bibReviewCount(test) {
  let n = 0;
  bibState.topics.forEach((t) => t.reviews.forEach((rv) => { if (test(rv)) n++; }));
  return n;
}
const bibReviewsDueOn = (iso) => bibReviewCount((rv) => !rv.done && rv.due === iso);
const bibReviewsLateOn = (iso) => bibReviewCount((rv) => !rv.done && rv.due && rv.due < iso);
const bibReviewsDoneOn = (iso) => bibReviewCount((rv) => rv.done === iso);
function bibDoReview(topicId, reviewId) {
  const t = bibTopic(topicId);
  const rv = t && t.reviews.find((x) => x.id === reviewId);
  if (!rv) return;
  rv.done = today();
  t.lastReview = today();
  if (t.status === "em_estudo" || t.status === "nao_iniciado") t.status = "revisado";
  bibCommit();
}
// ==================== Estudos · Biblioteca · Painel e indicadores ====================
// Tudo aqui é CALCULADO na hora a partir da biblioteca, dos blocos e dos
// registros (doc 10). Não existe contador próprio guardado: assim nada pode
// divergir. O Firestore em tempo real (fsWatch) já redesenha a tela quando
// outro aparelho muda algo.

function bibMetrics(iso) {
  const now = iso || today();
  const ws = bibWeekStart(now), we = addDaysIso(ws, 6);
  const logsWeek = bibState.logs.filter((l) => l.date >= ws && l.date <= we);
  const minutesByDisc = new Map();
  logsWeek.forEach((l) => minutesByDisc.set(l.disciplineId, (minutesByDisc.get(l.disciplineId) || 0) + l.minutes));
  const blocksWeek = bibState.blocks.filter((b) => b.date >= ws && b.date <= we);

  // Sequência: dias seguidos com algum registro, contando até hoje (ou até ontem,
  // se hoje ainda não tem registro, para não "zerar" de manhã).
  const days = new Set(bibState.logs.map((l) => l.date));
  let cursor = days.has(now) ? now : addDaysIso(now, -1);
  let streak = 0;
  while (days.has(cursor)) { streak++; cursor = addDaysIso(cursor, -1); }

  const nowTime = new Date().toTimeString().slice(0, 5);
  const pendingToday = bibState.blocks.filter((b) => b.date === now && b.status !== "feito").sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));
  const nextBlock = pendingToday.find((b) => (b.time || "99:99") >= nowTime) || pendingToday[0] || null;

  const matters = bibState.matters.map((m) => {
    const t = bibTopicsOf(m.id);
    const reviewed = t.filter((x) => x.status === "revisado" || x.status === "dominado").length;
    const d = bibDiscipline(m.disciplineId);
    return { matter: m, discipline: d, total: t.length, reviewed, pct: t.length ? Math.round((reviewed / t.length) * 100) : null };
  }).filter((x) => x.total && x.discipline && !x.discipline.archived);

  // Parados: já começados (em estudo ou revisados) e sem mexer há mais tempo.
  const daysSince = (a, b) => Math.round((dateOfIsoSafe(a) - dateOfIsoSafe(b)) / 86400000);
  const stale = bibState.topics.filter((t) => t.status === "em_estudo" || t.status === "revisado").map((t) => {
    const last = [t.lastReview, t.lastStudied].filter(Boolean).sort().pop() || "";
    return { topic: t, last, days: last ? daysSince(now, last) : null };
  }).filter((x) => x.days === null || x.days >= 7).sort((a, b) => (b.days === null ? 1e6 : b.days) - (a.days === null ? 1e6 : a.days)).slice(0, 6);

  return {
    weekStart: ws, weekEnd: we, minutesByDisc, totalMinutes: logsWeek.reduce((n, l) => n + l.minutes, 0),
    planned: blocksWeek.length, done: blocksWeek.filter((b) => b.status === "feito").length,
    streak, nextBlock, matters, stale, dueReviews: bibDueReviews(now).length
  };
}

function bibPanelHtml() {
  let html = bibHead("Painel de estudos", "Calculado ao vivo da biblioteca, dos blocos e dos registros.") + bibUndoBar();
  if (!bibState.disciplines.length) return html + bibEmptyLibraryHtml();
  const m = bibMetrics(today());
  const go = (tab, label) => bibBtn("goto", label, `data-tab="${tab}"`);
  // Próximo bloco, com o material para abrir.
  let next = `<p class="bib-muted">Nada pendente para hoje.</p>`;
  if (m.nextBlock) {
    const t = m.nextBlock.topicId && bibTopic(m.nextBlock.topicId);
    const links = t ? t.sources.filter((s) => s.url).slice(0, 3).map((s) => `<a class="hj-btn" href="${bibEsc(s.url)}" target="_blank" rel="noopener noreferrer">${bibEsc(s.provisions || s.name).slice(0, 40)} ↗</a>`).join("") : "";
    next = `<div class="bib-next"><b>${bibEsc(m.nextBlock.time || "")} · ${bibEsc(bibBlockTitle(m.nextBlock))}</b>
      <div class="bib-row">${links}${bibBtn("block-edit", "Abrir bloco", `data-id="${bibEsc(m.nextBlock.id)}"`)}${go("bhoje", "Ir para Hoje")}</div></div>`;
  }
  const maxMin = Math.max(1, ...m.minutesByDisc.values());
  const hours = [...m.minutesByDisc.entries()].sort((a, b) => b[1] - a[1]).map(([id, min]) => {
    const d = bibDiscipline(id);
    return `<li><span>${d ? bibDot(d.color) + bibEsc(d.name) : "Sem disciplina"}</span><span class="an-bar"><i style="width:${(min / maxMin) * 100}%;background:${bibEsc(d ? d.color : "#c58a3a")}"></i></span><small>${bibEsc(formatMinutes(min))}</small></li>`;
  }).join("");
  const pctDone = m.planned ? Math.round((m.done / m.planned) * 100) : 0;
  html += `<div class="hj-grid">
    <section class="hj-card"><div class="hj-card-head"><h3>Próximo bloco</h3></div>${next}</section>
    <section class="hj-card"><div class="hj-card-head"><h3>Semana</h3><span>${bibEsc(bibDayLabel(m.weekStart))} a ${bibEsc(bibDayLabel(m.weekEnd))}</span></div>
      <p class="bib-big"><b>${m.done}</b> de ${m.planned} blocos feitos${m.planned ? ` <small>(${pctDone}%)</small>` : ""}</p>
      <p class="bib-big"><b>${m.streak}</b> ${m.streak === 1 ? "dia seguido" : "dias seguidos"} estudando</p>
      <p class="bib-big"><b>${m.dueReviews}</b> ${m.dueReviews === 1 ? "revisão vencida" : "revisões vencidas"}</p>
      <div class="bib-row">${go("bsemana", "Ver semana")}</div></section></div>
    <section class="hj-card"><div class="hj-card-head"><h3>Horas na semana por disciplina</h3><span>${bibEsc(formatMinutes(m.totalMinutes))} no total</span></div>
      ${hours ? `<ul class="bib-bars">${hours}</ul>` : `<p class="bib-muted">Nenhum registro nesta semana ainda. Conclua um bloco para aparecer aqui.</p>`}
      <div class="bib-row">${go("blog", "Ver registros")}</div></section>
    <section class="hj-card"><div class="hj-card-head"><h3>Tópicos revisados por matéria</h3></div>
      ${m.matters.length ? `<ul class="bib-bars">${m.matters.map((x) => `<li><span>${bibDot(x.discipline.color)}${bibEsc(x.matter.name)}</span><span class="an-bar"><i style="width:${x.pct || 0}%;background:${bibEsc(x.discipline.color)}"></i></span><small>${x.reviewed}/${x.total}</small></li>`).join("")}</ul>` : `<p class="bib-muted">Sem tópicos na biblioteca.</p>`}</section>
    <section class="hj-card"><div class="hj-card-head"><h3>Parados há mais tempo</h3><span>para revisar</span></div>
      ${m.stale.length ? `<ul class="an-list">${m.stale.map((x) => `<li class="an-item"><div class="an-item-main"><b>${bibEsc(x.topic.name)}</b><small>${x.days === null ? "sem data de estudo" : "parado há " + x.days + " dias"} · ${bibEsc(BIB_TOPIC_STATUS[x.topic.status])}</small></div><div class="an-actions">${bibBtn("topic-open", "Abrir", `data-id="${bibEsc(x.topic.id)}"`)}</div></li>`).join("")}</ul>` : `<p class="bib-muted">Nada parado. Os tópicos em estudo foram mexidos há menos de 7 dias.</p>`}</section>`;
  return html;
}

function onBibPanelClick(d) {
  if (d.bibAct === "goto") setStudiesTab(d.tab);
}

// ---------------- Cartão na tela Hoje ----------------
// Mesma fonte dos Estudos: lê os blocos de hoje direto da biblioteca.
function bibRoutineHtml() {
  const iso = today();
  const blocks = bibBlocksOn(iso);
  if (!blocks.length) return `<div class="cr-today crt-routine"><div class="day-studies-head"><span aria-hidden="true">🗓</span> <strong>Blocos de hoje</strong></div><p class="rt-empty">Nenhum bloco de estudo hoje.</p></div>`;
  const done = blocks.filter((b) => b.status === "feito").length;
  return `<div class="cr-today crt-routine"><div class="day-studies-head"><span aria-hidden="true">🗓</span> <strong>Blocos de hoje</strong><span class="crt-count">${done} de ${plural(blocks.length, "bloco", "blocos")}</span></div>
    <ol class="crt-list">${blocks.map((b) => {
      const t = b.topicId && bibTopic(b.topicId);
      const link = t ? (t.sources.find((s) => s.url) || null) : null;
      return `<li class="bib-rt${b.status === "feito" ? " done" : ""}"><span>${bibEsc(b.time || "")}</span><b>${bibEsc(bibBlockTitle(b))}</b>
        ${link && b.status !== "feito" ? `<a class="hj-btn" href="${bibEsc(link.url)}" target="_blank" rel="noopener noreferrer">Material ↗</a>` : ""}
        ${b.status === "feito" ? `<span class="an-check">✓</span>` : `<button type="button" class="hj-btn primary" data-bib-rt="${bibEsc(b.id)}">Concluir</button>`}</li>`;
    }).join("")}</ol></div>`;
}
// Atualiza o cartão do Hoje quando a biblioteca muda (sem redesenhar a tela toda).
function renderBibToday() {
  if (currentView === "today" && typeof render === "function") { try { render(); } catch {} }
  updateStudiesNavCount();
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-bib-rt]");
  if (!btn) return;
  // Abre a janela de conclusão (tempo e tópico já preenchidos, editáveis).
  bibOpenComplete(btn.dataset.bibRt);
});
// ==================== Estudos · Biblioteca · Telas ====================
// Abas novas dos Estudos: Hoje · Semana · Biblioteca · Registros · Painel.
// Aqui só se monta HTML e se tratam cliques; os dados e as regras ficam em
// 16-biblioteca-logica.js. As janelas (formulários) reaproveitam a janela
// genérica da preparação ANPD (appOpenDialog).
const BIB_TABS = ["bhoje", "bsemana", "bbib", "blog", "bpainel"];
const bibOpen = new Set();          // o que está aberto na Biblioteca (d:, m:, t:)
let bibWeek = "";                   // segunda-feira da semana mostrada em "Semana"
let bibShowArchived = false;
let bibDialogHandler = null;        // reação a botões extras dentro da janela atual
const bibEsc = (v) => escapeHtml(String(v == null ? "" : v));
const BIB_DAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function bibDayLabel(iso) {
  const d = dateOfIsoSafe(iso);
  return `${BIB_DAY_SHORT[d.getDay()]} ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}
const bibDot = (color) => `<i class="bib-dot" style="background:${bibEsc(color || "#9a98ac")}" aria-hidden="true"></i>`;
const bibBtn = (act, label, attrs = "", cls = "") => `<button type="button" class="hj-btn ${cls}" data-bib-act="${act}" ${attrs}>${label}</button>`;
function bibUndoBar() {
  return bibUndoAvailable() ? `<div class="bib-undo"><span>Feito: ${bibEsc(bibUndoSnap.label)}.</span>${bibBtn("undo", "↶ Desfazer")}</div>` : "";
}
function bibHead(title, sub) {
  return `<div class="studies-top"><div class="studies-brand"><span class="studies-r lg">r</span><div><h2>${bibEsc(title)}</h2><p>${bibEsc(sub)}</p></div></div></div>`;
}
function bibEmptyLibraryHtml() {
  return `<section class="hj-card bib-empty"><h3>Sua biblioteca está vazia</h3>
    <p>Importe o arquivo <b>seed-biblioteca-anpd.json</b> para começar (disciplinas, matérias, tópicos, fontes com link e o modelo da semana). Depois tudo pode ser editado aqui.</p>
    <div class="bib-row">${bibBtn("import", "⬆ Importar JSON", "", "primary")}${bibBtn("disc-new", "+ Criar disciplina")}</div></section>`;
}

// ---------------- Fontes (o que ler e onde) ----------------
function bibSourceHtml(s, topicId, editable) {
  const link = s.url
    ? `<a class="hj-btn" href="${bibEsc(s.url)}" target="_blank" rel="noopener noreferrer">Abrir ↗</a>`
    : `<span class="bib-nolink">sem link</span>`;
  return `<li class="bib-src"><div class="bib-src-main">
      <span class="bib-type">${bibEsc(BIB_SOURCE_TYPES[s.type] || s.type)}</span> <b>${bibEsc(s.name)}</b>
      ${s.provisions ? `<span class="bib-prov">${bibEsc(s.provisions)}</span>` : ""}
      ${s.verify ? `<span class="bib-verify" title="Conferir antes de confiar">a verificar</span>` : ""}
      ${s.note ? `<small>${bibEsc(s.note)}</small>` : ""}</div>
    <div class="bib-src-act">${link}${editable ? bibBtn("src-edit", "✎", `data-topic="${bibEsc(topicId)}" data-id="${bibEsc(s.id)}" aria-label="Editar fonte"`) : ""}</div></li>`;
}
// Painel "O que estudar hoje" de um bloco.
function bibStudyPanelHtml(b) {
  const t = b.topicId && bibTopic(b.topicId);
  if (!t) {
    return `<div class="bib-study"><p class="bib-muted">${b.freeText ? "Bloco em texto livre." : "Sem tópico."} Escolha um tópico da biblioteca para ver aqui o que ler.</p>${bibBtn("block-swap", "Escolher tópico", `data-id="${bibEsc(b.id)}"`)}</div>`;
  }
  const sources = t.sources.length
    ? `<ul class="bib-srcs">${t.sources.map((s) => bibSourceHtml(s, t.id, false)).join("")}</ul>`
    : `<p class="bib-muted">Este tópico ainda não tem fontes. ${bibBtn("src-new", "+ Adicionar fonte", `data-topic="${bibEsc(t.id)}"`)}</p>`;
  return `<div class="bib-study"><h4>O que estudar hoje</h4>
    ${t.focus ? `<p class="bib-focus">🎯 ${bibEsc(t.focus)}</p>` : ""}${sources}
    <div class="bib-row">${bibBtn("topic-open", "Abrir na biblioteca", `data-id="${bibEsc(t.id)}"`)}</div></div>`;
}

// ---------------- Blocos ----------------
function bibBlockHtml(b, opts = {}) {
  const d = bibDiscipline(b.disciplineId);
  const t = b.topicId && bibTopic(b.topicId);
  const m = t && bibMatter(t.matterId);
  const sub = [d ? bibDot(d.color) + bibEsc(d.name) : "", bibEsc(BIB_BLOCK_TYPES[b.type] || ""), m ? bibEsc(m.name) : ""].filter(Boolean).join(" · ");
  const id = `data-id="${bibEsc(b.id)}"`;
  const actions = b.status === "feito"
    ? `<span class="an-check" title="Feito">✓</span>${bibBtn("block-reopen", "Desmarcar", id)}`
    : `${bibBtn("block-done", "Concluir", id, "primary")}${bibBtn("block-swap", "Trocar tópico", id)}${bibBtn("block-postpone", "Adiar", id)}`;
  return `<li class="bib-block ${bibEsc(b.status)}">
    <div class="bib-block-time"><b>${bibEsc(b.time || "—")}</b><small>${b.duration} min</small></div>
    <div class="bib-block-main"><b>${bibEsc(bibBlockTitle(b))}</b><small>${sub}${b.status === "adiado" ? " · adiado" : ""}</small>
      ${b.note ? `<small>📝 ${bibEsc(b.note)}</small>` : ""}${opts.detail && b.status !== "feito" ? bibStudyPanelHtml(b) : ""}</div>
    <div class="bib-block-act">${actions}${bibBtn("block-edit", "✎", `${id} aria-label="Editar bloco"`)}</div></li>`;
}
const bibBlocksOn = (iso) => bibState.blocks.filter((b) => b.date === iso).sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));

// ---------------- Aba Hoje ----------------
function bibTodayHtml() {
  const iso = today();
  let html = bibHead("Estudos de hoje", bibDayLabel(iso)) + bibUndoBar();
  if (!bibState.disciplines.length) return html + bibEmptyLibraryHtml();
  const blocks = bibBlocksOn(iso);
  const firstPending = blocks.find((b) => b.status !== "feito");
  const due = bibDueReviews(iso);
  html += `<section class="hj-card"><div class="hj-card-head"><h3>Blocos de hoje</h3><span>${blocks.filter((b) => b.status === "feito").length}/${blocks.length} feitos</span></div>`;
  html += blocks.length
    ? `<ul class="bib-blocks">${blocks.map((b) => bibBlockHtml(b, { detail: b === firstPending })).join("")}</ul>`
    : `<p class="bib-muted">Nenhum bloco hoje.</p>`;
  const weekEmpty = !bibState.blocks.some((b) => b.date >= bibWeekStart(iso) && b.date <= addDaysIso(bibWeekStart(iso), 6));
  html += `<div class="bib-row">${bibBtn("block-new", "+ Novo bloco", `data-date="${iso}"`, "primary")}${weekEmpty && bibState.template.length ? bibBtn("week-gen", "Gerar a semana pelo modelo", `data-date="${iso}"`) : ""}</div></section>`;
  if (due.length) {
    html += `<section class="hj-card"><div class="hj-card-head"><h3>Revisões</h3><span>${due.length} para fazer</span></div><ul class="an-list">${due.slice(0, 12).map(({ topic, review }) => {
      const disc = bibDisciplineOfTopic(topic);
      return `<li class="an-item"><div class="an-item-main"><b>${bibEsc(topic.name)}</b><small>${disc ? bibEsc(disc.name) + " · " : ""}revisão de ${review.days} dia${review.days > 1 ? "s" : ""} · venceu em ${bibEsc(bibDayLabel(review.due))}</small></div>
        <div class="an-actions">${bibBtn("topic-open", "Ver fontes", `data-id="${bibEsc(topic.id)}"`)}${bibBtn("review-done", "Revisei", `data-topic="${bibEsc(topic.id)}" data-id="${bibEsc(review.id)}"`, "primary")}</div></li>`;
    }).join("")}</ul></section>`;
  }
  return html;
}

// ---------------- Aba Semana ----------------
function bibWeekHtml() {
  if (!bibWeek) bibWeek = bibWeekStart(today());
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(bibWeek, i));
  let html = bibHead("Cronograma da semana", bibDayLabel(days[0]) + " a " + bibDayLabel(days[6])) + bibUndoBar();
  if (!bibState.disciplines.length) return html + bibEmptyLibraryHtml();
  const planned = bibState.blocks.filter((b) => days.includes(b.date));
  html += `<div class="bib-row bib-weeknav">${bibBtn("week-prev", "‹ Anterior")}${bibBtn("week-now", "Esta semana")}${bibBtn("week-next", "Próxima ›")}
    ${bibState.template.length ? bibBtn("week-gen", "Gerar pelo modelo", `data-date="${bibWeek}"`) : ""}</div>`;
  days.forEach((iso) => {
    const blocks = bibBlocksOn(iso);
    html += `<section class="hj-card${iso === today() ? " bib-today" : ""}"><div class="hj-card-head"><h3>${bibEsc(bibDayLabel(iso))}</h3>${bibBtn("block-new", "+ Bloco", `data-date="${iso}"`)}</div>
      ${blocks.length ? `<ul class="bib-blocks">${blocks.map((b) => bibBlockHtml(b)).join("")}</ul>` : `<p class="bib-muted">Livre.</p>`}</section>`;
  });
  if (!planned.length) html += `<p class="bib-muted">Nenhum bloco nesta semana. Use “Gerar pelo modelo” ou crie blocos nos dias.</p>`;
  // Modelo semanal (editável)
  html += `<details class="hj-card bib-tpl"${bibOpen.has("tpl") ? " open" : ""} data-bib-open="tpl"><summary><b>Modelo semanal</b> <small>${bibState.template.length} blocos · base para “Gerar pelo modelo”</small></summary>
    <ul class="bib-blocks">${BIB_WEEKDAYS.slice(1).concat(["dom"]).flatMap((day) => bibState.template.filter((x) => x.day === day).sort((a, b) => a.time.localeCompare(b.time)).map((x) => {
      const d = bibDiscipline(x.disciplineId);
      return `<li class="bib-block"><div class="bib-block-time"><b>${bibEsc(x.time)}</b><small>${x.duration} min</small></div><div class="bib-block-main"><b>${bibEsc(BIB_WEEKDAY_NAMES[x.day])} · ${d ? bibEsc(d.name) : "—"}</b><small>${bibEsc(BIB_BLOCK_TYPES[x.type])} · ${bibEsc(bibTplTopicLabel(x.topic))}</small></div><div class="bib-block-act">${bibBtn("tpl-edit", "✎", `data-id="${bibEsc(x.id)}"`)}</div></li>`;
    })).join("")}</ul><div class="bib-row">${bibBtn("tpl-new", "+ Bloco no modelo")}</div></details>`;
  return html;
}
const bibTplTopicLabel = (v) => ({ proximo: "próximo tópico não estudado", livre: "tópico livre", semana: "questões dos tópicos da semana", revisoes: "revisões pendentes" })[v] || v;

// ---------------- Aba Biblioteca ----------------
function bibTopicRowHtml(t) {
  const open = bibOpen.has("t:" + t.id);
  const due = t.reviews.filter((r) => !r.done && r.due <= today()).length;
  const statusSel = `<select data-bib-status="${bibEsc(t.id)}" class="bib-status ${bibEsc(t.status)}" aria-label="Status do tópico">${Object.entries(BIB_TOPIC_STATUS).map(([k, v]) => `<option value="${k}"${k === t.status ? " selected" : ""}>${v}</option>`).join("")}</select>`;
  return `<details class="bib-topic"${open ? " open" : ""} data-bib-open="t:${bibEsc(t.id)}" id="bib-t-${bibEsc(t.id)}">
    <summary><span class="bib-topic-name">${bibEsc(t.name)}</span>
      <span class="bib-chips">${t.sessions ? `<small>${t.sessions} sessão${t.sessions > 1 ? "ões" : ""}</small>` : ""}${t.sources.some((s) => s.verify) ? `<span class="bib-verify">a verificar</span>` : ""}${due ? `<span class="bib-due">${due} revisão</span>` : ""}</span></summary>
    <div class="bib-topic-body">
      <div class="bib-row">${statusSel}<small class="bib-muted">${t.lastReview ? "revisado em " + bibEsc(bibDayLabel(t.lastReview)) : "nunca revisado"}${t.lastStudied ? " · estudado em " + bibEsc(bibDayLabel(t.lastStudied)) : ""}</small></div>
      ${t.focus ? `<p class="bib-focus">🎯 ${bibEsc(t.focus)}</p>` : ""}
      ${t.sources.length ? `<ul class="bib-srcs">${t.sources.map((s) => bibSourceHtml(s, t.id, true)).join("")}</ul>` : `<p class="bib-muted">Sem fontes ainda.</p>`}
      <div class="bib-row">${bibBtn("src-new", "+ Fonte", `data-topic="${bibEsc(t.id)}"`)}${bibBtn("block-new", "Criar bloco", `data-topic="${bibEsc(t.id)}" data-date="${today()}"`)}${bibBtn("topic-edit", "✎ Editar tópico", `data-id="${bibEsc(t.id)}"`)}</div>
    </div></details>`;
}
function bibLibraryHtml() {
  let html = bibHead("Biblioteca de estudos", "Disciplina › matéria › tópico › fontes. Tudo editável.") + bibUndoBar();
  html += `<div class="bib-row bib-toolbar">${bibBtn("disc-new", "+ Disciplina", "", "primary")}${bibBtn("import", "⬆ Importar JSON")}${bibBtn("export", "⬇ Exportar JSON")}
    <label class="bib-check"><input type="checkbox" data-bib-archived ${bibShowArchived ? "checked" : ""}/> mostrar arquivadas</label></div>
    <div class="bib-search"><input type="search" id="bibSearchInput" placeholder="Buscar lei, artigo, palavra…" autocomplete="off" aria-label="Buscar na biblioteca" /></div><div id="bibSearchResults"></div>`;
  if (!bibState.disciplines.length) return html + bibEmptyLibraryHtml();
  const discs = bibState.disciplines.slice().sort((a, b) => a.order - b.order).filter((d) => bibShowArchived || !d.archived);
  html += discs.map((d) => {
    const matters = bibMattersOf(d.id);
    const topics = bibTopicsOfDiscipline(d.id);
    const reviewed = topics.filter((t) => t.status === "revisado" || t.status === "dominado").length;
    return `<details class="hj-card bib-disc"${bibOpen.has("d:" + d.id) ? " open" : ""} data-bib-open="d:${bibEsc(d.id)}">
      <summary>${bibDot(d.color)}<b>${bibEsc(d.name)}</b>${d.archived ? ` <span class="bib-verify">arquivada</span>` : ""}<small>${topics.length} tópicos · ${reviewed} revisados</small></summary>
      ${d.note ? `<p class="bib-muted">${bibEsc(d.note)}</p>` : ""}
      <div class="bib-row">${bibBtn("matter-new", "+ Matéria", `data-disc="${bibEsc(d.id)}"`)}${bibBtn("disc-edit", "✎ Editar disciplina", `data-id="${bibEsc(d.id)}"`)}</div>
      ${matters.map((m) => {
        const mt = bibTopicsOf(m.id);
        const rev = mt.filter((t) => t.status === "revisado" || t.status === "dominado").length;
        return `<details class="bib-matter"${bibOpen.has("m:" + m.id) ? " open" : ""} data-bib-open="m:${bibEsc(m.id)}"><summary><b>${bibEsc(m.name)}</b><small>${rev}/${mt.length} revisados</small></summary>
          <div class="bib-row">${bibBtn("topic-new", "+ Tópico", `data-matter="${bibEsc(m.id)}"`)}${bibBtn("matter-edit", "✎ Editar matéria", `data-id="${bibEsc(m.id)}"`)}</div>
          ${mt.map(bibTopicRowHtml).join("") || `<p class="bib-muted">Sem tópicos.</p>`}</details>`;
      }).join("") || `<p class="bib-muted">Sem matérias.</p>`}</details>`;
  }).join("");
  return html;
}
function bibSearchHtml(query) {
  const hits = bibSearch(query);
  if (!normalizeSearchText(query)) return "";
  if (!hits.length) return `<p class="bib-muted">Nada encontrado para “${bibEsc(query)}”.</p>`;
  return `<ul class="an-list bib-hits">${hits.map((t) => {
    const d = bibDisciplineOfTopic(t);
    const src = t.sources.filter((s) => normalizeSearchText([s.name, s.provisions].join(" ")).includes(normalizeSearchText(query).split(/\s+/)[0])).slice(0, 2);
    return `<li class="an-item"><div class="an-item-main"><b>${bibEsc(t.name)}</b><small>${d ? bibEsc(d.name) + " › " : ""}${bibEsc((bibMatter(t.matterId) || {}).name || "")}${src.length ? " · " + src.map((s) => bibEsc(s.name + (s.provisions ? " (" + s.provisions + ")" : ""))).join("; ") : ""}</small></div>
      <div class="an-actions">${bibBtn("topic-open", "Abrir", `data-id="${bibEsc(t.id)}"`)}</div></li>`;
  }).join("")}</ul>`;
}

// ---------------- Aba Registros ----------------
function bibLogRowHtml(l) {
  const d = bibDiscipline(l.disciplineId);
  const t = l.topicId && bibTopic(l.topicId);
  const q = l.questions ? ` · ${l.correct}/${l.questions} questões` : "";
  return `<li class="an-item"><div class="an-item-main"><b>${bibEsc(t ? t.name : l.freeText || "Estudo avulso")}</b>
    <small>${bibEsc(bibDayLabel(l.date))} · ${d ? bibEsc(d.name) + " · " : ""}${bibEsc(formatMinutes(l.minutes))}${q}</small>${l.note ? `<small>📝 ${bibEsc(l.note)}</small>` : ""}</div>
    <div class="an-actions">${bibBtn("log-edit", "✎ Editar", `data-id="${bibEsc(l.id)}"`)}</div></li>`;
}
function bibLogsHtml() {
  const logs = bibState.logs.slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  return bibHead("Registros de estudo", "Gerados ao concluir um bloco ou criados avulsos. Dá para editar e excluir.") + bibUndoBar() +
    `<div class="bib-row">${bibBtn("log-new", "+ Registro avulso", "", "primary")}</div>
    <section class="hj-card">${logs.length ? `<ul class="an-list">${logs.slice(0, 120).map(bibLogRowHtml).join("")}</ul>` : `<p class="bib-muted">Nenhum registro ainda. Conclua um bloco ou crie um registro avulso.</p>`}</section>`;
}

// ---------------- Desenho da área ----------------
function renderBibTab() {
  const el = $("#studiesPanelBib");
  if (!el) return;
  // Não troca o texto da busca enquanto a pessoa digita nela.
  const html = studiesTab === "bhoje" ? bibTodayHtml()
    : studiesTab === "bsemana" ? bibWeekHtml()
    : studiesTab === "bbib" ? bibLibraryHtml()
    : studiesTab === "blog" ? bibLogsHtml()
    : bibPanelHtml();
  const search = $("#bibSearchInput");
  const q = search ? search.value : "";
  el.innerHTML = html;
  const again = $("#bibSearchInput");
  if (again && q) { again.value = q; $("#bibSearchResults").innerHTML = bibSearchHtml(q); }
}

// ---------------- Janelas (formulários) ----------------
const bibTopicOptions = (disciplineId, current) => {
  const groups = bibMattersOf(disciplineId).map((m) => {
    const opts = bibTopicsOf(m.id).map((t) => `<option value="${bibEsc(t.id)}"${t.id === current ? " selected" : ""}>${bibEsc(t.name)}${t.status === "nao_iniciado" ? "" : " (" + BIB_TOPIC_STATUS[t.status].toLowerCase() + ")"}</option>`).join("");
    return opts ? `<optgroup label="${bibEsc(m.name)}">${opts}</optgroup>` : "";
  }).join("");
  return `<option value="">— texto livre —</option>` + groups;
};
const bibDiscOptions = (current, allowNone) => (allowNone ? `<option value="">(nenhuma)</option>` : "") + bibState.disciplines.filter((d) => !d.archived || d.id === current)
  .map((d) => `<option value="${bibEsc(d.id)}"${d.id === current ? " selected" : ""}>${bibEsc(d.name)}</option>`).join("");
const bibDeleteBtn = (act, attrs) => `<button type="button" class="secondary-button bib-danger" data-bib-dlg="${act}" ${attrs || ""}>Excluir</button>`;
const bibNum = (form, name) => Math.max(0, Math.round(Number(appVal(form, name)) || 0));

function bibOpenDialog(title, body, onSubmit, opts) {
  bibDialogHandler = (opts && opts.onExtra) || null;
  appOpenDialog(title, body, (form) => { const r = onSubmit(form); return r === false ? false : "saved"; }, opts);
}
function bibCloseDialog() { appCloseDialog(); bibDialogHandler = null; }

function bibDisciplineDialog(id) {
  const d = id ? bibDiscipline(id) : null;
  bibOpenDialog(d ? "Editar disciplina" : "Nova disciplina",
    appField("Nome", `<input name="name" required maxlength="80" value="${bibEsc(d ? d.name : "")}" />`) +
    appField("Cor", `<input name="color" type="color" value="${bibEsc(d ? d.color : BIB_PALETTE[bibState.disciplines.length % BIB_PALETTE.length])}" />`) +
    appField("Peso", `<select name="weight">${appOptions([["", "—"], ["alto", "Alto"], ["medio", "Médio"], ["pessoal", "Pessoal"]], d ? d.weight : "")}</select>`) +
    appField("Concurso / curso", `<input name="contest" maxlength="80" value="${bibEsc(d ? d.contest : "")}" />`) +
    appField("Observação", `<textarea name="note" rows="2" maxlength="600">${bibEsc(d ? d.note : "")}</textarea>`) +
    (d ? `<label class="bib-check"><input type="checkbox" name="archived" ${d.archived ? "checked" : ""}/> Arquivada (some das listas, sem apagar nada)</label>` : ""),
    (form) => {
      const name = appVal(form, "name").trim();
      if (!name) return false;
      bibSaveDiscipline({ id: d ? d.id : undefined, name, color: appVal(form, "color"), weight: appVal(form, "weight"), contest: appVal(form, "contest"), note: appVal(form, "note"), archived: form.elements.archived ? form.elements.archived.checked : false });
    },
    { extra: d ? bibDeleteBtn("disc-del") : "", onExtra: (act) => {
      if (act !== "disc-del") return;
      const n = bibTopicsOfDiscipline(d.id).length;
      if (!confirm(`Excluir a disciplina “${d.name}”, com ${bibMattersOf(d.id).length} matérias e ${n} tópicos? Os blocos e registros antigos ficam, sem a disciplina. Dá para desfazer logo depois.`)) return;
      bibCloseDialog(); bibDeleteDiscipline(d.id);
    } });
}
function bibMatterDialog(id, disciplineId) {
  const m = id ? bibMatter(id) : null;
  bibOpenDialog(m ? "Editar matéria" : "Nova matéria",
    appField("Nome", `<input name="name" required maxlength="160" value="${bibEsc(m ? m.name : "")}" />`),
    (form) => { const name = appVal(form, "name").trim(); if (!name) return false; bibSaveMatter({ id: m ? m.id : undefined, disciplineId: m ? m.disciplineId : disciplineId, name }); bibOpen.add("d:" + (m ? m.disciplineId : disciplineId)); },
    { extra: m ? bibDeleteBtn("matter-del") : "", onExtra: (act) => {
      if (act !== "matter-del") return;
      if (!confirm(`Excluir a matéria “${m.name}” e seus ${bibTopicsOf(m.id).length} tópicos? Dá para desfazer logo depois.`)) return;
      bibCloseDialog(); bibDeleteMatter(m.id);
    } });
}
function bibTopicDialog(id, matterId) {
  const t = id ? bibTopic(id) : null;
  bibOpenDialog(t ? "Editar tópico" : "Novo tópico",
    appField("Nome", `<input name="name" required maxlength="240" value="${bibEsc(t ? t.name : "")}" />`) +
    appField("Sessões estimadas (blocos de ~1h)", `<input name="sessions" type="number" min="0" max="100" value="${t ? t.sessions : 1}" />`) +
    appField("O que cai / como estudar", `<textarea name="focus" rows="3" maxlength="1200">${bibEsc(t ? t.focus : "")}</textarea>`) +
    appField("Status", `<select name="status">${appOptions(Object.entries(BIB_TOPIC_STATUS), t ? t.status : "nao_iniciado")}</select>`),
    (form) => {
      const name = appVal(form, "name").trim();
      if (!name) return false;
      bibSaveTopic({ id: t ? t.id : undefined, matterId: t ? t.matterId : matterId, name, sessions: bibNum(form, "sessions"), focus: appVal(form, "focus"), status: appVal(form, "status") });
      bibOpen.add("m:" + (t ? t.matterId : matterId));
    },
    { extra: t ? bibDeleteBtn("topic-del") : "", onExtra: (act) => {
      if (act !== "topic-del") return;
      if (!confirm(`Excluir o tópico “${t.name}” com ${t.sources.length} fontes? Os blocos dele viram texto livre. Dá para desfazer logo depois.`)) return;
      bibCloseDialog(); bibDeleteTopic(t.id);
    } });
}
function bibSourceDialog(topicId, id) {
  const t = bibTopic(topicId);
  const s = t && id ? t.sources.find((x) => x.id === id) : null;
  if (!t) return;
  bibOpenDialog(s ? "Editar fonte" : "Nova fonte",
    appField("Tipo", `<select name="type">${appOptions(Object.entries(BIB_SOURCE_TYPES), s ? s.type : "artigos")}</select>`) +
    appField("Nome", `<input name="name" required maxlength="300" value="${bibEsc(s ? s.name : "")}" placeholder="Ex.: LGPD (Lei 13.709/2018)" />`) +
    appField("Dispositivos / trechos", `<input name="provisions" maxlength="300" value="${bibEsc(s ? s.provisions : "")}" placeholder="Ex.: arts. 7º e 11" />`) +
    appField("Link", `<input name="url" type="url" maxlength="600" value="${bibEsc(s ? s.url : "")}" placeholder="https://…" />`, "Prefira fonte oficial. Se não tiver certeza, deixe vazio e marque “a verificar”.") +
    appField("Observação", `<textarea name="note" rows="2" maxlength="600">${bibEsc(s ? s.note : "")}</textarea>`) +
    `<label class="bib-check"><input type="checkbox" name="verify" ${s && s.verify ? "checked" : ""}/> A verificar (conferir antes de confiar)</label>`,
    (form) => {
      const name = appVal(form, "name").trim();
      if (!name) return false;
      bibSaveSource(topicId, { id: s ? s.id : undefined, type: appVal(form, "type"), name, provisions: appVal(form, "provisions"), url: appVal(form, "url").trim(), note: appVal(form, "note"), verify: form.elements.verify.checked });
    },
    { extra: s ? bibDeleteBtn("src-del") : "", onExtra: (act) => {
      if (act !== "src-del") return;
      if (!confirm(`Excluir a fonte “${s.name}”? Dá para desfazer logo depois.`)) return;
      bibCloseDialog(); bibDeleteSource(topicId, s.id);
    } });
}

function bibBlockDialog(id, preset) {
  const b = id ? bibState.blocks.find((x) => x.id === id) : null;
  const p = preset || {};
  const disciplineId = b ? b.disciplineId : (p.topicId && (bibDisciplineOfTopic(bibTopic(p.topicId)) || {}).id) || p.disciplineId || (bibActiveDisciplines()[0] || {}).id || "";
  // Ao criar, já sugere o próximo tópico não estudado da disciplina.
  const topicId = b ? b.topicId : p.topicId || ((bibNextTopic(disciplineId) || {}).id || "");
  bibOpenDialog(b ? "Editar bloco" : "Novo bloco",
    `<div class="an-grid2">${appField("Dia", `<input name="date" type="date" required value="${bibEsc(b ? b.date : p.date || today())}" />`)}${appField("Horário", `<input name="time" type="time" value="${bibEsc(b ? b.time : "19:00")}" />`)}</div>
    <div class="an-grid2">${appField("Duração (min)", `<input name="duration" type="number" min="5" max="600" step="5" value="${b ? b.duration : 60}" />`)}${appField("Tipo", `<select name="type">${appOptions(Object.entries(BIB_BLOCK_TYPES), b ? b.type : "teoria")}</select>`)}</div>` +
    appField("Disciplina", `<select name="disciplineId" data-bib-disc-change>${bibDiscOptions(disciplineId, true)}</select>`) +
    appField("Tópico da biblioteca", `<select name="topicId">${bibTopicOptions(disciplineId, topicId)}</select>`, "Ao criar, sugerimos o próximo tópico ainda não estudado.") +
    appField("Ou texto livre", `<input name="freeText" maxlength="240" value="${bibEsc(b ? b.freeText : "")}" placeholder="Ex.: Crase – exercícios" />`) +
    (b ? appField("Status", `<select name="status">${appOptions(Object.entries(BIB_BLOCK_STATUS), b.status)}</select>`) : "") +
    appField("Observações", `<textarea name="note" rows="2" maxlength="1200">${bibEsc(b ? b.note : "")}</textarea>`),
    (form) => {
      const date = appVal(form, "date");
      if (!date) return false;
      const tId = appVal(form, "topicId");
      const t = tId && bibTopic(tId);
      const data = { id: b ? b.id : undefined, date, time: appVal(form, "time"), duration: bibNum(form, "duration") || 60, type: appVal(form, "type"),
        topicId: tId, disciplineId: t ? (bibDisciplineOfTopic(t) || {}).id || appVal(form, "disciplineId") : appVal(form, "disciplineId"),
        freeText: appVal(form, "freeText"), note: appVal(form, "note") };
      if (form.elements.status) data.status = appVal(form, "status");
      if (b && data.status === "feito" && b.status !== "feito") { bibSaveBlock(data); bibOpenComplete(b.id); return; }
      bibSaveBlock(data);
    },
    { extra: b ? `<button type="button" class="secondary-button" data-bib-dlg="block-dup">Duplicar</button>${bibDeleteBtn("block-del")}` : "", onExtra: (act, form) => {
      if (act === "block-dup") { bibCloseDialog(); bibDuplicateBlock(b.id, addDaysIso(b.date, 7)); showToast("Bloco duplicado para daqui a 7 dias."); return; }
      if (act === "block-del") { if (!confirm("Excluir este bloco? Dá para desfazer logo depois.")) return; bibCloseDialog(); bibDeleteBlock(b.id); }
    } });
}
// Trocar o tópico de um bloco em poucos toques: sugestões + busca.
function bibSwapDialog(blockId) {
  const b = bibState.blocks.find((x) => x.id === blockId);
  if (!b) return;
  const suggestions = [];
  const skip = [];
  for (let i = 0; i < 5; i++) { const t = bibNextTopic(b.disciplineId, skip); if (!t) break; suggestions.push(t); skip.push(t.id); }
  const row = (t) => `<button type="button" class="bib-pick" data-bib-pick="${bibEsc(t.id)}"><b>${bibEsc(t.name)}</b><small>${bibEsc(bibTopicLabel(t).split(" › ")[0])} · ${bibEsc(BIB_TOPIC_STATUS[t.status])}</small></button>`;
  bibOpenDialog("Trocar tópico",
    `<input type="search" id="bibSwapSearch" placeholder="Buscar tópico, lei, artigo…" autocomplete="off" />
     <div id="bibSwapList" class="bib-picks">${suggestions.length ? `<small class="bib-muted">Próximos não estudados</small>` + suggestions.map(row).join("") : `<small class="bib-muted">Digite para buscar.</small>`}</div>
     <small class="bib-muted">Ou deixe em texto livre:</small><input name="freeText" maxlength="240" value="${bibEsc(b.freeText)}" placeholder="Ex.: Crase – exercícios" />`,
    (form) => { const text = appVal(form, "freeText").trim(); if (!text) return false; bibSaveBlock({ id: b.id, topicId: "", freeText: text }); },
    { submit: "Usar texto livre", onExtra: null });
  bibDialogHandler = (act, form, ev) => {
    if (act !== "pick") return;
    const t = bibTopic(ev.target.closest("[data-bib-pick]").dataset.bibPick);
    if (!t) return;
    bibCloseDialog();
    bibSaveBlock({ id: b.id, topicId: t.id, freeText: "", disciplineId: (bibDisciplineOfTopic(t) || {}).id || b.disciplineId });
  };
  const box = $("#anpdDialog");
  const search = $("#bibSwapSearch");
  if (search) search.addEventListener("input", () => {
    const hits = search.value.trim() ? bibSearch(search.value) : suggestions;
    $("#bibSwapList").innerHTML = hits.length ? hits.slice(0, 20).map(row).join("") : `<small class="bib-muted">Nada encontrado.</small>`;
  });
  void box;
}

// Concluir bloco → registro com tempo e tópico já preenchidos (editáveis).
function bibOpenComplete(blockId) {
  const b = bibState.blocks.find((x) => x.id === blockId);
  if (!b) return;
  const t = b.topicId && bibTopic(b.topicId);
  const suggested = t ? (t.status === "nao_iniciado" ? "em_estudo" : t.status) : "";
  bibOpenDialog("Concluir: " + bibBlockTitle(b),
    `<div class="an-grid2">${appField("Tempo (min)", `<input name="minutes" type="number" min="0" max="1440" value="${b.duration}" />`)}${appField("Questões feitas", `<input name="questions" type="number" min="0" value="0" />`)}</div>
     ${appField("Acertos", `<input name="correct" type="number" min="0" value="0" />`)}` +
    (t ? appField("Status do tópico", `<select name="topicStatus">${appOptions(Object.entries(BIB_TOPIC_STATUS), suggested)}</select>`, "Ao concluir, as revisões (1, 7, 15, 30 e 60 dias) são agendadas no tópico.") : "") +
    appField("Anotações", `<textarea name="note" rows="3" maxlength="2000"></textarea>`),
    (form) => {
      bibCompleteBlock(b.id, { minutes: bibNum(form, "minutes"), questions: bibNum(form, "questions"), correct: bibNum(form, "correct"), note: appVal(form, "note"), topicStatus: form.elements.topicStatus ? appVal(form, "topicStatus") : "" });
      showToast("Bloco concluído e registro criado.");
    }, { submit: "Concluir" });
}

function bibLogDialog(id) {
  const l = id ? bibState.logs.find((x) => x.id === id) : null;
  const disciplineId = l ? l.disciplineId : (bibActiveDisciplines()[0] || {}).id || "";
  bibOpenDialog(l ? "Editar registro" : "Registro avulso",
    `<div class="an-grid2">${appField("Dia", `<input name="date" type="date" required value="${bibEsc(l ? l.date : today())}" />`)}${appField("Tempo (min)", `<input name="minutes" type="number" min="0" max="1440" value="${l ? l.minutes : 60}" />`)}</div>` +
    appField("Disciplina", `<select name="disciplineId" data-bib-disc-change>${bibDiscOptions(disciplineId, true)}</select>`) +
    appField("Tópico", `<select name="topicId">${bibTopicOptions(disciplineId, l ? l.topicId : "")}</select>`) +
    appField("Ou texto livre", `<input name="freeText" maxlength="240" value="${bibEsc(l ? l.freeText : "")}" />`) +
    `<div class="an-grid2">${appField("Questões feitas", `<input name="questions" type="number" min="0" value="${l ? l.questions : 0}" />`)}${appField("Acertos", `<input name="correct" type="number" min="0" value="${l ? l.correct : 0}" />`)}</div>` +
    appField("Anotações", `<textarea name="note" rows="3" maxlength="2000">${bibEsc(l ? l.note : "")}</textarea>`),
    (form) => {
      const tId = appVal(form, "topicId");
      const t = tId && bibTopic(tId);
      bibSaveLog({ id: l ? l.id : undefined, date: appVal(form, "date") || today(), minutes: bibNum(form, "minutes"), topicId: tId, freeText: appVal(form, "freeText"),
        disciplineId: t ? (bibDisciplineOfTopic(t) || {}).id || "" : appVal(form, "disciplineId"), questions: bibNum(form, "questions"), correct: bibNum(form, "correct"), note: appVal(form, "note") });
      if (t && !l) { t.lastStudied = appVal(form, "date") || today(); if (t.status === "nao_iniciado") t.status = "em_estudo"; saveBib(); }
    },
    { extra: l ? bibDeleteBtn("log-del") : "", onExtra: (act) => {
      if (act !== "log-del") return;
      if (!confirm("Excluir este registro? Dá para desfazer logo depois.")) return;
      bibCloseDialog(); bibDeleteLog(l.id);
    } });
}

function bibTemplateDialog(id) {
  const x = id ? bibState.template.find((t) => t.id === id) : null;
  bibOpenDialog(x ? "Editar bloco do modelo" : "Novo bloco no modelo",
    appField("Dia da semana", `<select name="day">${appOptions(BIB_WEEKDAYS.slice(1).concat(["dom"]).map((d) => [d, BIB_WEEKDAY_NAMES[d]]), x ? x.day : "seg")}</select>`) +
    `<div class="an-grid2">${appField("Horário", `<input name="time" type="time" value="${bibEsc(x ? x.time : "19:00")}" />`)}${appField("Duração (min)", `<input name="duration" type="number" min="5" max="600" step="5" value="${x ? x.duration : 60}" />`)}</div>` +
    appField("Disciplina", `<select name="disciplineId">${bibDiscOptions(x ? x.disciplineId : "", true)}</select>`) +
    appField("Tipo", `<select name="type">${appOptions(Object.entries(BIB_BLOCK_TYPES), x ? x.type : "teoria")}</select>`) +
    appField("Tópico", `<select name="topic">${appOptions([["proximo", "Próximo não estudado da disciplina"], ["livre", "Livre (escolho depois)"], ["semana", "Questões dos tópicos da semana"], ["revisoes", "Revisões pendentes"]], x ? x.topic : "proximo")}</select>`),
    (form) => {
      const data = { day: appVal(form, "day"), time: appVal(form, "time") || "19:00", duration: bibNum(form, "duration") || 60, disciplineId: appVal(form, "disciplineId"), type: appVal(form, "type"), topic: appVal(form, "topic") };
      if (x) Object.assign(x, data); else bibState.template.push({ id: makeId(), ...data });
      bibCommit();
    },
    { extra: x ? bibDeleteBtn("tpl-del") : "", onExtra: (act) => {
      if (act !== "tpl-del") return;
      if (!confirm("Tirar este bloco do modelo semanal? Os blocos já criados na agenda não mudam.")) return;
      bibSnapshot("exclusão de bloco do modelo");
      bibState.template = bibState.template.filter((t) => t.id !== x.id);
      bibCloseDialog(); bibCommit();
    } });
}

// ---------------- Importar / exportar ----------------
function bibPickFile() {
  let input = $("#bibFileInput");
  if (!input) {
    input = document.createElement("input");
    input.type = "file"; input.id = "bibFileInput"; input.accept = ".json,application/json"; input.className = "hidden";
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      input.value = "";
      if (!file) return;
      try {
        const res = bibImportText(await file.text());
        if (!res.ok) { showToast(res.error); return; }
        const a = res.added;
        showToast(`Importado: ${a.disciplines} disciplinas, ${a.matters} matérias, ${a.topics} tópicos, ${a.sources} fontes novas.`);
      } catch (e) { showToast("Não consegui ler o arquivo."); }
    });
    document.body.appendChild(input);
  }
  input.click();
}
function bibDownloadExport() {
  const blob = new Blob([JSON.stringify(bibExportObject(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `ritmo-biblioteca-${today()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------------- Cliques ----------------
function bibGoTopic(id) {
  const t = bibTopic(id);
  if (!t) return;
  const m = bibMatter(t.matterId);
  if (m) { bibOpen.add("d:" + m.disciplineId); bibOpen.add("m:" + m.id); }
  bibOpen.add("t:" + id);
  setStudiesTab("bbib");
  setTimeout(() => { const el = document.getElementById("bib-t-" + id); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); }, 30);
}

function onBibClick(e) {
  const btn = e.target.closest("[data-bib-act]");
  if (!btn) return;
  const d = btn.dataset;
  switch (d.bibAct) {
    case "import": return bibPickFile();
    case "export": return bibDownloadExport();
    case "undo": if (!bibUndo()) showToast("O desfazer expirou."); return;
    case "disc-new": return bibDisciplineDialog(null);
    case "disc-edit": return bibDisciplineDialog(d.id);
    case "matter-new": return bibMatterDialog(null, d.disc);
    case "matter-edit": return bibMatterDialog(d.id);
    case "topic-new": return bibTopicDialog(null, d.matter);
    case "topic-edit": return bibTopicDialog(d.id);
    case "topic-open": return bibGoTopic(d.id);
    case "src-new": return bibSourceDialog(d.topic, null);
    case "src-edit": return bibSourceDialog(d.topic, d.id);
    case "block-new": return bibBlockDialog(null, { date: d.date, topicId: d.topic });
    case "block-edit": return bibBlockDialog(d.id);
    case "block-swap": return bibSwapDialog(d.id);
    case "block-done": return bibOpenComplete(d.id);
    case "block-reopen": if (confirm("Desmarcar este bloco? O registro gerado por ele será apagado (dá para desfazer).")) bibReopenBlock(d.id); return;
    case "block-postpone": { bibPostponeBlock(d.id, addDaysIso(bibState.blocks.find((b) => b.id === d.id).date, 1)); showToast("Bloco adiado para amanhã."); return; }
    case "review-done": return bibDoReview(d.topic, d.id);
    case "week-prev": bibWeek = addDaysIso(bibWeek || bibWeekStart(today()), -7); return renderStudies();
    case "week-next": bibWeek = addDaysIso(bibWeek || bibWeekStart(today()), 7); return renderStudies();
    case "week-now": bibWeek = bibWeekStart(today()); return renderStudies();
    case "week-gen": { const n = bibGenerateWeek(d.date || bibWeek); showToast(n ? `${n} blocos criados.` : "Nada novo para criar: a semana já tem os blocos do modelo."); return; }
    case "tpl-new": return bibTemplateDialog(null);
    case "tpl-edit": return bibTemplateDialog(d.id);
    case "log-new": return bibLogDialog(null);
    case "log-edit": return bibLogDialog(d.id);
    default: if (typeof onBibPanelClick === "function") onBibPanelClick(d);
  }
}

function initBibScreen() {
  const panel = $("#studiesPanelBib");
  if (!panel) return;
  panel.addEventListener("click", onBibClick);
  panel.addEventListener("toggle", (e) => {
    const key = e.target.dataset && e.target.dataset.bibOpen;
    if (!key) return;
    if (e.target.open) bibOpen.add(key); else bibOpen.delete(key);
  }, true);
  panel.addEventListener("change", (e) => {
    const sel = e.target.closest("[data-bib-status]");
    if (sel) bibSetTopicStatus(sel.dataset.bibStatus, sel.value);
    if (e.target.matches("[data-bib-archived]")) { bibShowArchived = e.target.checked; renderStudies(); }
  });
  panel.addEventListener("input", (e) => {
    if (e.target.id === "bibSearchInput") $("#bibSearchResults").innerHTML = bibSearchHtml(e.target.value);
  });
  // Botões extras e escolhas dentro das janelas (a janela é a da preparação ANPD).
  const box = $("#anpdDialog");
  box?.addEventListener("click", (e) => {
    const extra = e.target.closest("[data-bib-dlg]");
    if (extra && bibDialogHandler) return bibDialogHandler(extra.dataset.bibDlg, box.querySelector("form"), e);
    if (e.target.closest("[data-bib-pick]") && bibDialogHandler) bibDialogHandler("pick", box.querySelector("form"), e);
  });
  // Trocar a disciplina no formulário refaz a lista de tópicos e sugere o próximo.
  box?.addEventListener("change", (e) => {
    if (!e.target.matches("[data-bib-disc-change]")) return;
    const form = e.target.form;
    const topicSel = form && form.elements.topicId;
    if (!topicSel) return;
    const next = form.elements.status === undefined && form.elements.duration ? (bibNextTopic(e.target.value) || {}).id || "" : "";
    topicSel.innerHTML = bibTopicOptions(e.target.value, next);
  });
}
initBibScreen();
// ---- Finanças · Investimentos & Metas ----
// Investimentos (reserva de emergência, desafio e os criados) ficam fora dos
// meses, como as dívidas: cada um guarda quanto já tem, a meta, quanto pretende
// guardar por mês, até quando quer chegar lá, o rendimento estimado e o
// histórico de movimentos (aporte, resgate e rendimento). Com isso o Ritmo
// projeta quando a meta é atingida e quanto precisa guardar por mês para
// cumprir o prazo.
//
// Metas são objetivos com valor e prazo opcionais. Podem estar ligadas a um
// investimento (o progresso vem do que ele tem guardado) ou guardar o próprio
// valor. As metas antigas eram só textos; viram metas sem valor nem prazo.
//
// Atenção: normalizeInvestmentItem/normalizeFinanceGoals rodam no carregamento
// (01-base lê as Finanças do aparelho), antes deste arquivo; por isso aqui só há
// declarações de função, sem `const` de topo usado por elas.

function normalizeMonthKey(value) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || "")) ? String(value) : "";
}
function roundMoney(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
function normalizeInvestmentItem(item, fallbackName = "", fallbackId = "") {
  const it = item && typeof item === "object" ? item : {};
  const rate = Number(String(it.rate ?? "").replace(",", "."));
  return {
    id: String(it.id || fallbackId || makeId()),
    name: String(it.name || fallbackName).trim().slice(0, 120),
    enabled: it.enabled !== false,
    target: Math.max(0, roundMoney(it.target)),
    saved: Math.max(0, roundMoney(it.saved)),
    monthly: Math.max(0, roundMoney(it.monthly)),
    deadline: normalizeMonthKey(it.deadline),
    rate: Number.isFinite(rate) ? Math.max(0, Math.min(100, Math.round(rate * 100) / 100)) : 0,
    institution: String(it.institution || ""),
    modality: String(it.modality || ""),
    profitability: String(it.profitability || ""),
    startDate: String(it.startDate || ""),
    liquidity: String(it.liquidity || ""),
    notes: String(it.notes || ""),
    contributions: (Array.isArray(it.contributions) ? it.contributions : []).map((c) => ({
      id: String((c && c.id) || makeId()),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String((c && c.date) || "")) ? String(c.date) : "",
      kind: ["in", "out", "yield"].includes(c && c.kind) ? c.kind : "in",
      value: Math.max(0, roundMoney(c && c.value)),
      launched: Boolean(c && c.launched)
    })).filter((c) => c.date && c.value > 0).slice(-240)
  };
}
// Id estável para as metas antigas (texto puro): os dois aparelhos migram o
// mesmo texto para o mesmo id, e o merge não duplica a meta.
function legacyGoalId(text, index) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return "meta-" + (h >>> 0).toString(36) + "-" + index;
}
function normalizeFinanceGoals(raw) {
  return (Array.isArray(raw) ? raw : []).map((g, i) => {
    if (typeof g === "string") g = { id: legacyGoalId(g, i), title: g };
    if (!g || typeof g !== "object") return null;
    return {
      id: String(g.id || makeId()),
      title: String(g.title || "").trim().slice(0, 160),
      value: Math.max(0, roundMoney(g.value)),
      saved: Math.max(0, roundMoney(g.saved)),
      deadline: normalizeMonthKey(g.deadline),
      investmentId: String(g.investmentId || ""),
      done: Boolean(g.done),
      doneAt: /^\d{4}-\d{2}-\d{2}$/.test(String(g.doneAt || "")) ? String(g.doneAt) : "",
      createdAt: Number(g.createdAt) || 0
    };
  }).filter((g) => g && g.title);
}

// ---- Contas com meses ----
function monthsBetweenKeys(from, to) {
  const [ya, ma] = String(from).split("-").map(Number);
  const [yb, mb] = String(to).split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
}
function addMonthsToKey(key, n) {
  const [y, m] = String(key).split("-").map(Number);
  return monthKeyOf(new Date(y, m - 1 + n, 1));
}
function shortMonthLabel(key) {
  if (!key) return "";
  const names = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const [y, m] = key.split("-").map(Number);
  return names[m - 1] + "/" + y;
}
function monthsText(n) {
  if (n < 12) return n + (n === 1 ? " mês" : " meses");
  const years = Math.floor(n / 12);
  const rest = n % 12;
  return years + (years === 1 ? " ano" : " anos") + (rest ? " e " + rest + (rest === 1 ? " mês" : " meses") : "");
}

// ---- Investimentos: cálculos ----
function allInvestments() {
  const inv = financeState.investments;
  return [inv.emergency, inv.challenge, ...(inv.reserves || [])].filter(Boolean);
}
function activeInvestments() {
  return allInvestments().filter((i) => i.enabled !== false);
}
function findInvestment(id) {
  return allInvestments().find((i) => i.id === id) || null;
}
function investmentLabel(item) {
  if (item.name) return item.name;
  return item.id === "emergency" ? "Reserva de emergência" : item.id === "challenge" ? "Desafio Itaú" : "Investimento";
}
// Aportes líquidos (aportes − resgates) num mês; rendimento não conta, porque
// não saiu da renda.
function investmentNetIn(item, monthKey) {
  return (item.contributions || []).reduce((n, c) => {
    if (financeMonthKeyOfIso(c.date) !== monthKey) return n;
    return c.kind === "in" ? n + c.value : c.kind === "out" ? n - c.value : n;
  }, 0);
}
function investmentDepositedIn(item, monthKey) {
  return (item.contributions || []).some((c) => c.kind === "in" && financeMonthKeyOfIso(c.date) === monthKey);
}
// Projeção de uma meta de investimento a partir de hoje:
//  - quando chega à meta no ritmo atual (aporte mensal + rendimento);
//  - com prazo, quanto precisa guardar por mês e se está no ritmo.
// Se o aporte deste mês ainda não foi feito, ele conta como o primeiro.
function investmentProjection(item, nowKey = financeMonthKeyNow()) {
  const target = Number(item.target) || 0;
  const saved = Number(item.saved) || 0;
  const monthly = Number(item.monthly) || 0;
  const r = item.rate > 0 ? Math.pow(1 + item.rate / 100, 1 / 12) - 1 : 0;
  const depositedNow = investmentDepositedIn(item, nowKey);
  const out = {
    progress: target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0,
    remaining: Math.max(0, roundMoney(target - saved)),
    reached: target > 0 && saved >= target,
    reachKey: "",
    monthsToTarget: null,
    requiredMonthly: null,
    monthsLeft: null,
    status: target > 0 ? "" : "no-target",
    yearlyYield: r > 0 ? roundMoney(saved * item.rate / 100) : 0
  };
  if (!(target > 0)) return out;
  if (out.reached) { out.status = "reached"; return out; }

  if (monthly > 0 || (r > 0 && saved > 0)) {
    let balance = saved;
    let n = 0;
    while (balance < target - 0.004 && n < 600) { n++; balance = balance * (1 + r) + monthly; }
    if (balance >= target - 0.004) {
      out.monthsToTarget = n;
      out.reachKey = addMonthsToKey(nowKey, depositedNow ? n : n - 1);
    }
  }
  if (item.deadline) {
    const diff = monthsBetweenKeys(nowKey, item.deadline);
    out.monthsLeft = diff;
    if (diff < 0) {
      out.status = "overdue";
    } else {
      const n = Math.max(1, diff + (depositedNow ? 0 : 1));
      const growth = Math.pow(1 + r, n);
      const need = r > 0 ? ((target - saved * growth) * r) / (growth - 1) : (target - saved) / n;
      out.requiredMonthly = Math.max(0, roundMoney(need));
      out.status = monthly + 0.5 >= out.requiredMonthly ? "on-track" : "behind";
    }
  } else {
    out.status = out.reachKey ? "projected" : "no-plan";
  }
  return out;
}
// Média dos gastos dos últimos meses com lançamentos (até 3) — base da
// sugestão de 6 meses para a reserva de emergência.
function averageMonthlySpending() {
  const months = [...financeState.months]
    .sort((a, b) => b.key.localeCompare(a.key))
    .map((m) => sumEntries(m.fixed) + sumEntries(m.variable))
    .filter((v) => v > 0)
    .slice(0, 3);
  return months.length ? months.reduce((a, b) => a + b, 0) / months.length : 0;
}
function investmentsSummary(nowKey = financeMonthKeyNow()) {
  const list = activeInvestments();
  const month = financeState.months.find((m) => m.key === nowKey);
  const income = month ? monthIncome(month) : 0;
  const savedThisMonth = roundMoney(list.reduce((n, i) => n + investmentNetIn(i, nowKey), 0));
  const planned = roundMoney(list.reduce((n, i) => n + (Number(i.monthly) || 0), 0));
  return {
    total: roundMoney(list.reduce((n, i) => n + (Number(i.saved) || 0), 0)),
    targets: roundMoney(list.reduce((n, i) => n + (Number(i.target) || 0), 0)),
    planned,
    savedThisMonth,
    income,
    savingsRate: income > 0 ? savedThisMonth / income : null,
    pendingThisMonth: list.filter((i) => i.monthly > 0 && !investmentDepositedIn(i, nowKey) && !(i.target > 0 && i.saved >= i.target))
  };
}

// Quanto há em cada banco (os sem banco ficam juntos, por último).
function investmentsByBank() {
  const map = new Map();
  activeInvestments().forEach((i) => {
    const bank = String(i.institution || "").trim();
    const k = bank.toLowerCase();
    const row = map.get(k) || { bank, total: 0 };
    row.total = roundMoney(row.total + (Number(i.saved) || 0));
    map.set(k, row);
  });
  return [...map.values()].filter((b) => b.total > 0).sort((a, b) => (!a.bank) - (!b.bank) || b.total - a.total);
}

// ---- Metas: cálculos ----
function goalStatus(goal, nowKey = financeMonthKeyNow()) {
  const inv = goal.investmentId ? findInvestment(goal.investmentId) : null;
  const current = inv ? Number(inv.saved) || 0 : Number(goal.saved) || 0;
  const target = goal.value || (inv ? Number(inv.target) || 0 : 0);
  const monthsLeft = goal.deadline ? monthsBetweenKeys(nowKey, goal.deadline) : null;
  let horizon = "";
  if (monthsLeft !== null) horizon = monthsLeft <= 12 ? "Curto prazo" : monthsLeft <= 60 ? "Médio prazo" : "Longo prazo";
  const remaining = Math.max(0, roundMoney(target - current));
  return {
    investment: inv,
    current,
    target,
    progress: target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0,
    remaining,
    monthsLeft,
    horizon,
    overdue: !goal.done && monthsLeft !== null && monthsLeft < 0,
    perMonth: !goal.done && target > 0 && remaining > 0 && monthsLeft !== null && monthsLeft >= 0 ? roundMoney(remaining / (monthsLeft + 1)) : null
  };
}

// ---- Investimentos: tela ----
function renderInvestments() {
  const grid = document.getElementById("investGrid");
  if (!grid) return;
  const list = activeInvestments();
  grid.innerHTML = list.map(investmentCardHtml).join("") || `<p class="budget-hint">Nenhum investimento ainda. Use “+ Investimento” para começar.</p>`;
  const hidden = allInvestments().filter((i) => i.enabled === false);
  const hiddenWrap = document.getElementById("investHidden");
  if (hiddenWrap) {
    hiddenWrap.innerHTML = hidden.length
      ? `Ocultos: ${hidden.map((i) => `<button type="button" class="debt-edit" data-inv-restore="${escapeHtml(i.id)}">mostrar ${escapeHtml(investmentLabel(i))}</button>`).join(" · ")}`
      : "";
  }
  renderInvestmentsSummary();
  renderGoals();
}
function investmentCardHtml(item) {
  const id = escapeHtml(item.id);
  const field = (label, key) => `
    <label class="invest-row"><span>${label}</span>
      <input class="invest-num" inputmode="decimal" data-inv-field="${key}" data-inv-id="${id}" value="${escapeHtml(moneyInputDisplay(item[key]))}" placeholder="0,00" />
    </label>`;
  const modality = modalityLabel(item.modality);
  const where = item.institution || modality
    ? `<span class="invest-where">🏦 ${[item.institution, modality].filter(Boolean).map(escapeHtml).join(" · ")}</span>`
    : `<button type="button" class="link-btn invest-where missing" data-inv-edit="${id}">+ Informar banco e tipo</button>`;
  return `
    <article class="invest-card" data-inv-card="${id}">
      <div class="invest-head">
        <div class="invest-title"><strong>${escapeHtml(investmentLabel(item))}</strong>${where}</div>
        <button type="button" class="debt-edit" data-inv-edit="${id}">Detalhes</button>
      </div>
      ${field("Já tenho", "saved")}
      ${field("Quero juntar", "target")}
      ${field("Guardo por mês", "monthly")}
      <div class="invest-dyn" data-inv-dyn="${id}">${investmentDynamicHtml(item)}</div>
      <div class="debt-actions">
        ${item.contributions.length ? `<button type="button" class="debt-edit" data-inv-history="${id}">Histórico (${item.contributions.length})</button>` : "<span></span>"}
        <button type="button" class="add-row-btn" data-inv-contrib="${id}">+ Guardar / tirar</button>
      </div>
    </article>`;
}
// Parte do cartão que muda enquanto se digita (barra, projeção, aviso do mês).
// Fica separada dos campos para não recriar o campo em foco.
function investmentDynamicHtml(item) {
  const p = investmentProjection(item);
  const nowKey = financeMonthKeyNow();
  const lines = [];
  let state = "";
  if (p.status === "reached") {
    state = "reached";
    lines.push(`🎉 Chegou lá${item.saved > item.target ? ` — ${escapeHtml(formatMoney(item.saved - item.target))} acima` : ""}.`);
  } else if (p.status === "no-target") {
    if (item.monthly > 0) lines.push(`Guardando <b>${escapeHtml(formatMoney(item.monthly))}</b> por mês. Diga quanto quer juntar para ver quando chega lá.`);
    else lines.push("Diga quanto quer juntar e quanto guarda por mês para ver quando chega lá.");
  } else {
    lines.push(`Faltam <b>${escapeHtml(formatMoney(p.remaining))}</b>.`);
    if (p.status === "overdue") {
      state = "behind";
      lines.push(`O prazo (${escapeHtml(shortMonthLabel(item.deadline))}) já passou. Você pode mudar a data em Detalhes.`);
    } else if (p.requiredMonthly !== null) {
      const when = p.monthsLeft === 0 ? "ainda este mês" : `até ${escapeHtml(shortMonthLabel(item.deadline))}`;
      if (p.status === "on-track") {
        state = "ok";
        lines.push(`✓ Do jeito que está, você chega ${when}${p.reachKey ? ` (lá por ${escapeHtml(shortMonthLabel(p.reachKey))})` : ""}.`);
      } else {
        state = "behind";
        lines.push(`Para chegar ${when}, guarde <b>${escapeHtml(formatMoney(p.requiredMonthly))}/mês</b>${item.monthly > 0 ? ` (hoje: ${escapeHtml(formatMoney(item.monthly))})` : ""}.`);
        if (p.reachKey) lines.push(`Guardando o que guarda hoje, chega em ${escapeHtml(shortMonthLabel(p.reachKey))}.`);
      }
    } else if (p.reachKey) {
      lines.push(`Guardando o que guarda hoje, chega lá em <b>${escapeHtml(shortMonthLabel(p.reachKey))}</b> (${monthsText(p.monthsToTarget)}).`);
    } else {
      lines.push("Diga quanto guarda por mês para ver quando chega lá.");
    }
  }
  if (p.yearlyYield > 0) lines.push(`Rende cerca de ${escapeHtml(formatMoney(p.yearlyYield / 12))} por mês (${String(item.rate).replace(".", ",")}% ao ano).`);
  if (item.id === "emergency") {
    const avg = averageMonthlySpending();
    const suggestion = Math.round(avg * 6 / 100) * 100;
    if (suggestion > 0 && Math.abs(suggestion - item.target) > suggestion * 0.1) {
      lines.push(`💡 6 meses dos seus gastos ≈ <b>${escapeHtml(formatMoney(suggestion))}</b>. <button type="button" class="link-btn" data-inv-suggest="${escapeHtml(item.id)}" data-value="${suggestion}">Usar esse valor</button>`);
    }
  }
  const net = investmentNetIn(item, nowKey);
  let monthChip = "";
  if (investmentDepositedIn(item, nowKey)) monthChip = `<span class="debt-chip">✓ ${escapeHtml(formatMoney(net))} este mês</span>`;
  else if (item.monthly > 0 && p.status !== "reached") monthChip = `<span class="debt-chip pending">Falta guardar este mês</span>`;
  return `
    <div class="invest-track" role="progressbar" aria-valuenow="${p.progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto já juntou"><div class="invest-fill ${state}" style="width:${p.progress}%"></div></div>
    <div class="invest-pct-row"><small class="invest-pct">${item.target > 0 ? p.progress + "%" : ""}</small>${monthChip}</div>
    <p class="invest-proj ${state}">${lines.join("<br>")}</p>`;
}
function renderInvestmentsSummary() {
  const wrap = document.getElementById("investSummary");
  if (!wrap) return;
  const s = investmentsSummary();
  if (!activeInvestments().length) { wrap.innerHTML = ""; return; }
  const monthName = monthLabelFor(financeMonthKeyNow()).split(" ")[0].toLowerCase();
  const rate = s.savingsRate !== null ? `<small>${Math.round(s.savingsRate * 100)}% da renda de ${escapeHtml(monthName)}</small>` : "";
  const plannedHint = s.planned > 0 ? `<small>de ${escapeHtml(formatMoney(s.planned))} combinados</small>` : "";
  const banks = investmentsByBank();
  const byBank = banks.some((b) => b.bank)
    ? `<p class="invest-banks"><span>Onde está:</span> ${banks.map((b) => `${escapeHtml(b.bank || "sem banco informado")} <b>${escapeHtml(formatMoney(b.total))}</b>`).join(" · ")}</p>`
    : "";
  wrap.innerHTML = `
    <div class="debt-summary invest-summary-grid">
      <div><span>Total guardado</span><strong>${escapeHtml(formatMoney(s.total))}</strong>${s.targets > 0 ? `<small>${Math.min(100, Math.round((s.total / s.targets) * 100))}% do que quer juntar</small>` : ""}</div>
      <div><span>Guardado em ${escapeHtml(monthName)}</span><strong>${escapeHtml(formatMoney(s.savedThisMonth))}</strong>${plannedHint}${rate}</div>
      <div><span>Falta guardar este mês</span><strong>${s.pendingThisMonth.length || "—"}</strong><small>${s.pendingThisMonth.length ? escapeHtml(s.pendingThisMonth.map(investmentLabel).join(", ")) : "tudo em dia este mês"}</small></div>
    </div>${byBank}`;
}
function refreshInvestmentCard(item) {
  const dyn = [...document.querySelectorAll("[data-inv-dyn]")].find((el) => el.dataset.invDyn === item.id);
  if (dyn) dyn.innerHTML = investmentDynamicHtml(item);
  renderInvestmentsSummary();
}

// ---- Detalhes (criar/editar) ----
// Tipos salvos com os nomes antigos (ou fora da lista) continuam aparecendo.
const OLD_MODALITY_NAMES = { "Conta remunerada": "Caixinha / conta que rende", "FII": "Fundo imobiliário", "Outra": "Outro" };
function modalityLabel(value) {
  return OLD_MODALITY_NAMES[value] || value || "";
}
function setModalityOption(value) {
  const select = $("#investmentModalityInput");
  const v = modalityLabel(value);
  if (v && ![...select.options].some((o) => o.value === v)) select.add(new Option(v, v));
  select.value = v;
}
let investmentEditing = null; // { item, isNew }
function openInvestmentDetails(item, isNew = false) {
  investmentEditing = { item, isNew };
  $("#investmentDetailsEyebrow").textContent = isNew ? "Novo investimento" : "Investimento";
  $("#investmentDetailsTitle").textContent = isNew ? "Para onde vai o dinheiro?" : investmentLabel(item);
  $("#investmentNameInput").value = isNew ? "" : investmentLabel(item);
  $("#investmentSavedInput").value = moneyInputDisplay(item.saved);
  $("#investmentTargetInput").value = moneyInputDisplay(item.target);
  $("#investmentMonthlyInput").value = moneyInputDisplay(item.monthly);
  $("#investmentDeadlineInput").value = item.deadline || "";
  $("#investmentRateInput").value = item.rate ? String(item.rate).replace(".", ",") : "";
  $("#investmentInstitutionInput").value = item.institution || "";
  setModalityOption(item.modality);
  $("#investmentNotesInput").value = item.notes || "";
  $("#deleteInvestmentDetailsBtn").classList.toggle("hidden", isNew);
  $("#deleteInvestmentDetailsBtn").textContent = item.id === "emergency" || item.id === "challenge" ? "Ocultar" : "Excluir";
  renderInvestmentHistory(item);
  $("#investmentDetailsBackdrop").classList.remove("hidden");
  setTimeout(() => $(isNew ? "#investmentNameInput" : "#investmentInstitutionInput")?.focus(), 30);
}
function renderInvestmentHistory(item) {
  const box = $("#investmentHistory");
  if (!box) return;
  const kinds = { in: "Guardei", out: "Tirei", yield: "Rendeu" };
  const rows = (item.contributions || []).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 24);
  box.classList.toggle("hidden", !rows.length);
  box.innerHTML = rows.length ? `<h4>Histórico</h4><ul>${rows.map((c) => `
    <li><span>${escapeHtml(formatDateWithYear(c.date))} · ${kinds[c.kind]}</span><b class="${c.kind === "out" ? "neg" : ""}">${c.kind === "out" ? "−" : "+"}${escapeHtml(formatMoney(c.value))}</b><button type="button" class="debt-edit" data-inv-undo="${escapeHtml(c.id)}">Desfazer</button></li>`).join("")}</ul>` : "";
}
function closeInvestmentDetails() {
  $("#investmentDetailsBackdrop").classList.add("hidden");
  investmentEditing = null;
}
function saveInvestmentDetails(event) {
  event.preventDefault();
  if (!investmentEditing) return;
  const { item, isNew } = investmentEditing;
  const name = $("#investmentNameInput").value.trim();
  if (!name) return;
  Object.assign(item, normalizeInvestmentItem({
    ...item,
    name,
    saved: parseMoney($("#investmentSavedInput").value),
    target: parseMoney($("#investmentTargetInput").value),
    monthly: parseMoney($("#investmentMonthlyInput").value),
    deadline: $("#investmentDeadlineInput").value,
    rate: $("#investmentRateInput").value,
    institution: $("#investmentInstitutionInput").value.trim(),
    modality: $("#investmentModalityInput").value,
    notes: $("#investmentNotesInput").value.trim()
  }));
  if (isNew) financeState.investments.reserves.push(item);
  saveFinance();
  closeInvestmentDetails();
  renderInvestments();
  showToast(isNew ? `"${name}" criado.` : "Investimento salvo.");
}
function deleteActiveInvestment() {
  if (!investmentEditing || investmentEditing.isNew) return;
  const { item } = investmentEditing;
  const inv = financeState.investments;
  if (item.id === "emergency" || item.id === "challenge") {
    if (!confirm(`Ocultar "${investmentLabel(item)}"? Os valores ficam guardados e você pode mostrar de novo.`)) return;
    item.enabled = false;
  } else {
    if (!confirm(`Excluir "${investmentLabel(item)}" e o histórico de movimentos? Gastos já lançados nos meses continuam.`)) return;
    inv.reserves = inv.reserves.filter((r) => r.id !== item.id);
  }
  inv.goals.forEach((g) => { if (g.investmentId === item.id) g.investmentId = ""; });
  saveFinance();
  closeInvestmentDetails();
  renderInvestments();
}
function undoInvestmentMovement(movementId) {
  const item = investmentEditing && investmentEditing.item;
  const c = item && item.contributions.find((x) => x.id === movementId);
  if (!c) return;
  const extra = c.launched ? " O gasto lançado no mês continua lá." : "";
  if (!confirm(`Desfazer o movimento de ${formatMoney(c.value)} em ${formatDateWithYear(c.date)}?${extra}`)) return;
  item.contributions = item.contributions.filter((x) => x.id !== movementId);
  item.saved = Math.max(0, roundMoney(item.saved + (c.kind === "out" ? c.value : -c.value)));
  $("#investmentSavedInput").value = moneyInputDisplay(item.saved);
  saveFinance();
  renderInvestments();
  renderInvestmentHistory(item);
}

// ---- Aporte / resgate / rendimento ----
let investContribId = null;
function investContribMonth(iso) {
  const month = financeState.months.find((m) => m.key === financeMonthKeyOfIso(iso));
  return month && isMonthEditable(month) ? month : null;
}
function updateInvestContribForm() {
  const f = $("#investContribForm");
  const item = findInvestment(investContribId);
  if (!f || !item) return;
  const kind = f.elements.namedItem("kind").value;
  const month = investContribMonth(f.elements.namedItem("date").value);
  const canLaunch = kind === "in" && Boolean(month);
  $("#investContribFixedRow").classList.toggle("hidden", !canLaunch);
  if (month) $("#investContribFixedLabel").textContent = `Contar como gasto de ${debtMonthLabel(month.key)} (sai do que sobra no mês)`;
  const hints = {
    in: "Soma ao que você já tem e conta como dinheiro guardado no mês.",
    out: "Diminui o que você tem. Use quando tirar o dinheiro para usar.",
    yield: "O banco pagou juros: soma ao que você tem, mas não conta como guardado do seu salário."
  };
  $("#investContribHint").textContent = hints[kind];
}
function openInvestContribModal(item) {
  const f = $("#investContribForm");
  if (!f) return;
  investContribId = item.id;
  $("#investContribTitle").textContent = investmentLabel(item);
  const p = investmentProjection(item);
  const suggested = p.status === "behind" && p.requiredMonthly ? p.requiredMonthly : item.monthly;
  f.elements.namedItem("kind").value = "in";
  f.querySelector('input[name="kind"][value="in"]').checked = true;
  f.elements.namedItem("value").value = suggested ? moneyInputDisplay(suggested) : "";
  f.elements.namedItem("date").value = today();
  f.elements.namedItem("fixed").checked = false;
  updateInvestContribForm();
  $("#investContribBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("value").focus(), 30);
}
function closeInvestContribModal() {
  $("#investContribBackdrop")?.classList.add("hidden");
  investContribId = null;
}
function submitInvestContrib(event) {
  event.preventDefault();
  const item = findInvestment(investContribId);
  if (!item) return closeInvestContribModal();
  const f = event.currentTarget;
  const kind = f.elements.namedItem("kind").value || "in";
  const value = parseMoney(f.elements.namedItem("value").value);
  const date = f.elements.namedItem("date").value || today();
  if (!(value > 0)) { alert("Informe o valor."); return; }
  if (kind === "out" && value > item.saved + 0.004 && !confirm(`Você está tirando ${formatMoney(value)}, mas só tem ${formatMoney(item.saved)} aqui. Registrar mesmo assim?`)) return;
  const month = investContribMonth(date);
  const launch = kind === "in" && month && f.elements.namedItem("fixed").checked;
  const wasReached = item.target > 0 && item.saved >= item.target;
  item.contributions.push({ id: makeId(), date, kind, value, launched: Boolean(launch) });
  item.saved = Math.max(0, roundMoney(item.saved + (kind === "out" ? -value : value)));
  if (launch) month.fixed.push({ id: makeId(), name: "Investimento · " + investmentLabel(item), value, paid: true, dueDay: 0, seriesId: "" });
  const reachedNow = !wasReached && item.target > 0 && item.saved >= item.target;
  saveFinance();
  closeInvestContribModal();
  renderFinance();
  const verb = { in: "Guardado", out: "Retirado", yield: "Rendeu" }[kind];
  showToast(reachedNow ? `🎉 "${investmentLabel(item)}" chegou lá!` : `${verb}: ${formatMoney(value)}.${launch ? " Também entrou nos gastos do mês." : ""}`);
}

// ---- Metas: tela ----
function renderGoals() {
  const wrap = document.getElementById("goalsCard");
  if (!wrap) return;
  const goals = financeState.investments.goals || [];
  const nowKey = financeMonthKeyNow();
  const open = goals.filter((g) => !g.done).sort((a, b) =>
    (!a.deadline) - (!b.deadline) || String(a.deadline).localeCompare(String(b.deadline)) || (a.createdAt || 0) - (b.createdAt || 0));
  const done = goals.filter((g) => g.done).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
  const perMonthTotal = roundMoney(open.reduce((n, g) => n + (goalStatus(g, nowKey).perMonth || 0), 0));

  const item = (g) => {
    const s = goalStatus(g, nowKey);
    const chips = [];
    if (s.horizon && !g.done && !s.overdue) chips.push(`<span class="goal-chip">${s.horizon}</span>`);
    if (g.deadline) {
      let when = "até " + shortMonthLabel(g.deadline);
      if (!g.done) {
        if (s.overdue) when = `prazo passou (${shortMonthLabel(g.deadline)})`;
        else if (s.monthsLeft === 0) when = "vence este mês";
        else when += ` · faltam ${monthsText(s.monthsLeft)}`;
      }
      chips.push(`<span class="goal-chip ${s.overdue ? "late" : ""}">${escapeHtml(when)}</span>`);
    }
    if (s.investment) chips.push(`<span class="goal-chip link">💰 ${[investmentLabel(s.investment), s.investment.institution].filter(Boolean).map(escapeHtml).join(" · ")}</span>`);
    const money = s.target > 0 ? `
      <div class="budget-bar goal-bar" role="progressbar" aria-valuenow="${s.progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto já juntou"><span style="width:${s.progress}%"></span></div>
      <p class="goal-money"><b>${escapeHtml(formatMoney(s.current))}</b> de ${escapeHtml(formatMoney(s.target))} · ${s.progress}%${s.perMonth ? ` · guardar <b>${escapeHtml(formatMoney(s.perMonth))}/mês</b>` : ""}${!g.done && s.target > 0 && s.remaining === 0 ? " · ✓ o dinheiro já está guardado" : ""}</p>` : "";
    return `
      <li class="goal-row ${g.done ? "done" : ""} ${s.overdue ? "late" : ""}">
        <input type="checkbox" class="goal-check" data-goal-done="${escapeHtml(g.id)}" ${g.done ? "checked" : ""} aria-label="Meta conquistada" />
        <div class="goal-body">
          <button type="button" class="goal-title" data-goal-edit="${escapeHtml(g.id)}">${escapeHtml(g.title)}</button>
          ${chips.length ? `<div class="goal-chips">${chips.join("")}</div>` : ""}
          ${g.done ? `<p class="goal-money">Conquistada${g.doneAt ? " em " + escapeHtml(formatDateWithYear(g.doneAt)) : ""} 🎉</p>` : money}
        </div>
      </li>`;
  };

  wrap.innerHTML = `
    <div class="sheet-head">
      <h3>Metas</h3>
      <button type="button" class="add-row-btn" data-goal-new>+ Meta</button>
    </div>
    ${open.length ? `
      ${perMonthTotal > 0 ? `<p class="goal-summary">Para chegar em todas no prazo, guarde cerca de <b>${escapeHtml(formatMoney(perMonthTotal))}</b> por mês no total.</p>` : ""}
      <ul class="goal-list">${open.map(item).join("")}</ul>`
    : `<p class="budget-hint goal-empty">${done.length ? "Todas as metas conquistadas. 🎉 Que tal a próxima?" : "Anote o que quer conquistar — viagem, troca do carro, quitar uma dívida — com valor e prazo, e o Ritmo mostra quanto guardar por mês."}</p>`}
    ${done.length ? `
      <details class="debt-closed goal-done-list">
        <summary>Conquistadas (${done.length})</summary>
        <ul class="goal-list">${done.map(item).join("")}</ul>
      </details>` : ""}`;
}

let goalEditingId = null;
function openGoalModal(goal) {
  const f = $("#goalForm");
  if (!f) return;
  goalEditingId = goal ? goal.id : null;
  $("#goalTitle").textContent = goal ? "Editar meta" : "Nova meta";
  const select = f.elements.namedItem("investmentId");
  select.innerHTML = `<option value="">Em nenhum investimento (eu digo quanto tenho)</option>` +
    activeInvestments().map((i) => `<option value="${escapeHtml(i.id)}">${[investmentLabel(i), i.institution].filter(Boolean).map(escapeHtml).join(" · ")} · ${escapeHtml(formatMoney(i.saved))}</option>`).join("");
  f.elements.namedItem("title").value = goal ? goal.title : "";
  f.elements.namedItem("value").value = goal ? moneyInputDisplay(goal.value) : "";
  f.elements.namedItem("deadline").value = goal ? goal.deadline : "";
  select.value = goal && findInvestment(goal.investmentId) ? goal.investmentId : "";
  f.elements.namedItem("saved").value = goal ? moneyInputDisplay(goal.saved) : "";
  updateGoalSavedRow();
  $("#goalDelete").classList.toggle("hidden", !goal);
  $("#goalBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("title").focus(), 30);
}
function updateGoalSavedRow() {
  const f = $("#goalForm");
  if (f) $("#goalSavedRow").classList.toggle("hidden", Boolean(f.elements.namedItem("investmentId").value));
}
function closeGoalModal() {
  $("#goalBackdrop")?.classList.add("hidden");
  goalEditingId = null;
}
function submitGoal(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const get = (name) => f.elements.namedItem(name).value;
  const title = get("title").trim();
  if (!title) return;
  const goals = financeState.investments.goals;
  let goal = goals.find((g) => g.id === goalEditingId);
  if (!goal) {
    goal = { id: makeId(), done: false, doneAt: "", createdAt: Date.now() };
    goals.push(goal);
  }
  Object.assign(goal, normalizeFinanceGoals([{
    ...goal, title, value: parseMoney(get("value")), deadline: get("deadline"),
    investmentId: get("investmentId"), saved: get("investmentId") ? 0 : parseMoney(get("saved"))
  }])[0]);
  saveFinance();
  closeGoalModal();
  renderGoals();
  showToast("Meta salva.");
}
function deleteGoal() {
  const goals = financeState.investments.goals;
  const goal = goals.find((g) => g.id === goalEditingId);
  if (!goal || !confirm(`Excluir a meta "${goal.title}"?`)) return;
  financeState.investments.goals = goals.filter((g) => g.id !== goal.id);
  saveFinance();
  closeGoalModal();
  renderGoals();
}
function toggleGoalDone(id, done) {
  const goal = financeState.investments.goals.find((g) => g.id === id);
  if (!goal) return;
  goal.done = done;
  goal.doneAt = done ? today() : "";
  saveFinance();
  renderGoals();
  if (done) showToast(`🎉 Meta conquistada: ${goal.title}`);
}

// ---- Ligações ----
function initInvestments() {
  const card = $("#investmentsCard");
  card?.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (btn) {
      if (btn.dataset.invNew !== undefined) return openInvestmentDetails(normalizeInvestmentItem({}, ""), true);
      if (btn.dataset.invRestore) {
        const item = findInvestment(btn.dataset.invRestore);
        if (item) { item.enabled = true; saveFinance(); renderInvestments(); }
        return;
      }
      if (btn.dataset.invSuggest) {
        const item = findInvestment(btn.dataset.invSuggest);
        if (!item) return;
        item.target = Number(btn.dataset.value) || item.target;
        saveFinance();
        renderInvestments();
        return;
      }
      const id = btn.dataset.invEdit || btn.dataset.invHistory || btn.dataset.invContrib;
      const item = id && findInvestment(id);
      if (!item) return;
      if (btn.dataset.invContrib) return openInvestContribModal(item);
      return openInvestmentDetails(item);
    }
    // Clicar no cartão (fora dos campos) abre os detalhes, como antes.
    const art = event.target.closest("[data-inv-card]");
    if (art && !event.target.closest("input, label")) {
      const item = findInvestment(art.dataset.invCard);
      if (item) openInvestmentDetails(item);
    }
  });
  // Os campos do cartão escrevem direto no investimento e só atualizam a parte
  // dinâmica: redesenhar o cartão a cada tecla apagaria o campo em foco.
  card?.addEventListener("input", (event) => {
    const input = event.target.closest("[data-inv-field]");
    if (!input) return;
    const item = findInvestment(input.dataset.invId);
    if (!item) return;
    item[input.dataset.invField] = Math.max(0, parseMoney(input.value));
    refreshInvestmentCard(item);
    saveFinanceSoon();
  });
  card?.addEventListener("focusout", (event) => {
    const input = event.target.closest("[data-inv-field]");
    if (!input) return;
    const item = findInvestment(input.dataset.invId);
    if (item) input.value = moneyInputDisplay(item[input.dataset.invField]);
  });

  $("#closeInvestmentDetailsBtn")?.addEventListener("click", closeInvestmentDetails);
  $("#cancelInvestmentDetailsBtn")?.addEventListener("click", closeInvestmentDetails);
  $("#deleteInvestmentDetailsBtn")?.addEventListener("click", deleteActiveInvestment);
  $("#investmentDetailsForm")?.addEventListener("submit", saveInvestmentDetails);
  $("#investmentDetailsBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeInvestmentDetails(); });
  $("#investmentHistory")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-inv-undo]");
    if (btn) undoInvestmentMovement(btn.dataset.invUndo);
  });

  $("#investContribForm")?.addEventListener("submit", submitInvestContrib);
  $("#investContribForm")?.addEventListener("change", updateInvestContribForm);
  $("#investContribClose")?.addEventListener("click", closeInvestContribModal);
  $("#investContribCancel")?.addEventListener("click", closeInvestContribModal);
  $("#investContribBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeInvestContribModal(); });

  $("#goalsCard")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn.dataset.goalNew !== undefined) return openGoalModal(null);
    if (btn.dataset.goalEdit) {
      const goal = financeState.investments.goals.find((g) => g.id === btn.dataset.goalEdit);
      if (goal) openGoalModal(goal);
    }
  });
  $("#goalsCard")?.addEventListener("change", (event) => {
    const box = event.target.closest("[data-goal-done]");
    if (box) toggleGoalDone(box.dataset.goalDone, box.checked);
  });
  $("#goalForm")?.addEventListener("submit", submitGoal);
  $("#goalForm")?.elements.namedItem("investmentId")?.addEventListener("change", updateGoalSavedRow);
  $("#goalClose")?.addEventListener("click", closeGoalModal);
  $("#goalCancel")?.addEventListener("click", closeGoalModal);
  $("#goalDelete")?.addEventListener("click", deleteGoal);
  $("#goalBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeGoalModal(); });
}
function renderFinanceSummary() {
  const m = financeActiveMonth();
  const t = activeMonthTotals();
  const incomeInput = document.getElementById("finIncomeInput");
  if (incomeInput && document.activeElement !== incomeInput) {
    incomeInput.value = moneyInputDisplay(m.income);
  }
  document.getElementById("finFixedTotal").textContent = formatMoney(t.fixed);
  document.getElementById("finVariableTotal").textContent = formatMoney(t.variable);
  document.getElementById("finTotal").textContent = formatMoney(t.total);
  const remainEl = document.getElementById("finRemain");
  remainEl.textContent = formatMoney(t.remain);
  remainEl.classList.toggle("negative", t.remain < 0);
  renderFinanceSplit(m);
  if (financeSplitOn()) document.getElementById("finPerDay")?.classList.add("hidden");
  else renderFinancePerDay(m, t);
}
// ---- Duas entradas: cartões dos períodos e selo de entrada nos gastos ----
function financeShortDate(d) {
  return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0");
}
function financeWeekdayDate(d) {
  return d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "") + " " + financeShortDate(d);
}
// As três colunas: 1ª entrada (5º dia útil), 2ª entrada (dia 20) e renda
// extra (sem data). Cada uma tem a sua sobra; nada passa de uma para outra.
const FINANCE_POTS = [1, 2, 3];
const FINANCE_POT_INCOME_FIELD = { 1: "income", 2: "income2", 3: "income3" };
function financePotName(n) {
  return n === 3 ? "Renda extra" : `${n}ª entrada`;
}
function ensureSplitCards() {
  const wrap = document.getElementById("finSplit");
  if (!wrap || wrap.children.length) return wrap;
  wrap.innerHTML = FINANCE_POTS.map((n) => `
    <div class="fin-period p${n}" data-period="${n}">
      <div class="fin-period-top"><span class="fin-label" data-f="title"></span><span class="fin-period-pill" data-f="pill"></span></div>
      <input type="text" class="fin-money-input" id="finIncome${n}Input" inputmode="decimal" placeholder="0,00" aria-label="Valor da ${financePotName(n).toLowerCase()}" />
      <div class="fin-period-lines">
        <div><span data-f="fixedLabel"></span><span data-f="fixed"></span></div>
        <div class="fin-period-sub" data-f="fixedNote"></div>
        <div><span>Gastos variáveis</span><span data-f="variable"></span></div>
        <div data-f="debtsRow"><span>Parcelas a pagar</span><span data-f="debts"></span></div>
      </div>
      <div class="fin-period-remain"><span class="fin-label" data-f="remainLabel"></span><strong data-f="remain"></strong><small data-f="perDay"></small></div>
    </div>`).join("");
  FINANCE_POTS.forEach((n) => {
    const input = document.getElementById(`finIncome${n}Input`);
    const field = FINANCE_POT_INCOME_FIELD[n];
    input.addEventListener("input", () => {
      const m = financeActiveMonth();
      if (!isMonthEditable(m)) return;
      m[field] = parseMoney(input.value);
      saveFinanceSoon();
    });
    input.addEventListener("blur", () => {
      input.value = moneyInputDisplay(financeActiveMonth()[field]);
      renderFinanceSummary();
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
  });
  return wrap;
}
function renderFinanceSplit(m) {
  const on = financeSplitOn();
  document.querySelector(".finance-summary")?.classList.toggle("split", on);
  const wrap = on ? ensureSplitCards() : document.getElementById("finSplit");
  if (!wrap) return;
  wrap.classList.toggle("hidden", !on);
  if (!on) return;
  const totalEl = document.getElementById("finIncomeTotal");
  if (totalEl) totalEl.textContent = formatMoney(monthIncome(m));
  const t = financeSplitTotals(m);
  const b = t.bounds;
  const editable = isMonthEditable(m);
  FINANCE_POTS.forEach((n) => {
    const card = wrap.querySelector(`[data-period="${n}"]`);
    const p = t["p" + n];
    const f = (name) => card.querySelector(`[data-f="${name}"]`);
    const extra = n === 3;
    const start = n === 1 ? b.start1 : b.start2;
    const end = n === 1 ? b.end1 : b.end2;
    card.classList.toggle("now", t.active === n);
    f("title").textContent = extra ? "Renda extra" : `${n}ª entrada · ${financeWeekdayDate(start)}`;
    const pill = f("pill");
    const until = financeDayDiff(new Date(), start);
    pill.textContent = extra ? "" : t.active === n ? "Agora" : t.active === 2 && n === 1 ? "Encerrado" : t.active === 1 && n === 2 ? (until === 1 ? "amanhã" : `em ${until} dias`) : "";
    pill.className = "fin-period-pill" + (t.active === n ? " now" : pill.textContent ? " other" : "");
    const input = document.getElementById(`finIncome${n}Input`);
    input.disabled = !editable;
    if (document.activeElement !== input) input.value = moneyInputDisplay(m[FINANCE_POT_INCOME_FIELD[n]]);
    f("fixedLabel").textContent = `Gastos fixos (${p.fixedCount})`;
    f("fixed").textContent = p.fixed ? "− " + formatMoney(p.fixed) : formatMoney(0);
    f("fixedNote").textContent = !p.fixedCount ? "" : p.fixedPaid === p.fixedCount ? "todas pagas" : p.fixedPaid ? `${p.fixedPaid} paga${p.fixedPaid === 1 ? "" : "s"} de ${p.fixedCount}` : "nenhuma paga ainda";
    f("variable").textContent = p.variable ? "− " + formatMoney(p.variable) : formatMoney(0);
    f("debtsRow").classList.toggle("hidden", !p.debts);
    f("debts").textContent = "− " + formatMoney(p.debts);
    const preview = n === 2 && t.active === 1;
    f("remainLabel").textContent = extra ? "Sobra da renda extra" : preview ? `Previsto para ${financeShortDate(start)} a ${financeShortDate(end)}` : `Sobra até ${financeShortDate(end)}`;
    const remain = f("remain");
    remain.textContent = formatMoney(p.remain);
    remain.classList.toggle("negative", p.remain < 0);
    const perDay = f("perDay");
    const days = p.daysLeft;
    const show = !extra && days > 0 && (t.active === n || preview);
    perDay.classList.toggle("hidden", !show && !(extra && p.remain < 0));
    perDay.classList.toggle("negative", p.remain < 0);
    if (extra) {
      perDay.textContent = p.remain < 0 ? `Faltam ${formatMoney(-p.remain)} para os gastos daqui` : "";
    } else if (show) {
      const value = formatMoney(Math.floor((p.remain / days) * 100) / 100);
      perDay.textContent = p.remain < 0
        ? `Passou ${formatMoney(-p.remain)} do que tinha para o período`
        : preview ? `≈ ${value} por dia nos ${days} dias`
        : days === 1 ? `${value} hoje, último dia do período` : `${value} por dia nos ${days} dias que faltam`;
    }
  });
}
// Passa um gasto para outra coluna (a escolha vale nos próximos meses, se o
// gasto se repete).
function moveFinanceEntry(entry, kind, n) {
  const m = financeActiveMonth();
  if (!isMonthEditable(m) || !FINANCE_POTS.includes(n) || entryEntrada(entry, m.key, kind) === n) return false;
  entry.entrada = n;
  syncRecurringFromEntry(entry);
  saveFinance();
  renderFinanceRows(kind);
  renderFinanceSummary();
  showToast(`${entry.name || "Gasto"} foi para ${financePotName(n).toLowerCase()}`);
  return true;
}
// Alça de arrastar do gasto. Funciona com mouse e com o dedo (pointer events,
// não o arrastar nativo do navegador, que não existe no celular). Pelo
// teclado, Enter ou espaço leva o gasto para a próxima coluna.
function financeDragHandle(entry, kind, tr) {
  const handle = document.createElement("button");
  handle.type = "button";
  handle.className = "fin-drag-handle";
  handle.innerHTML = "<span aria-hidden='true'>⠿</span>";
  handle.title = "Arraste para outra coluna";
  handle.setAttribute("aria-label", `Mover ${entry.name || "gasto"} para outra coluna`);
  handle.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    ev.preventDefault();
    const n = entryEntrada(entry, financeActiveMonth().key, kind);
    moveFinanceEntry(entry, kind, (n % 3) + 1);
  });
  handle.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    try { handle.setPointerCapture(ev.pointerId); } catch {}
    const ghost = document.createElement("div");
    ghost.className = "fin-drag-ghost";
    ghost.textContent = (entry.name || "Gasto") + (entry.value ? " · " + formatMoney(entry.value) : "");
    document.body.appendChild(ghost);
    tr.classList.add("dragging");
    document.body.classList.add("fin-dragging");
    let x = ev.clientX, y = ev.clientY, target = null, frame = 0;
    const place = () => {
      ghost.style.left = x + 12 + "px";
      ghost.style.top = y + 12 + "px";
      const under = document.elementFromPoint ? document.elementFromPoint(x, y) : null;
      const zone = under && under.closest ? under.closest(".quinzena[data-q]") : null;
      if (zone !== target) {
        target?.classList.remove("drop-target");
        target = zone;
        target?.classList.add("drop-target");
      }
    };
    // Perto da borda da tela a página rola sozinha (no celular as colunas
    // ficam uma embaixo da outra).
    const autoScroll = () => {
      const edge = 70;
      const dy = y < edge ? -12 : y > window.innerHeight - edge ? 12 : 0;
      if (dy) { window.scrollBy(0, dy); place(); }
      frame = requestAnimationFrame(autoScroll);
    };
    const move = (e) => { x = e.clientX; y = e.clientY; place(); };
    const end = (e) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      cancelAnimationFrame(frame);
      ghost.remove();
      tr.classList.remove("dragging");
      document.body.classList.remove("fin-dragging");
      target?.classList.remove("drop-target");
      if (e.type === "pointerup" && target) moveFinanceEntry(entry, kind, Number(target.dataset.q));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    place();
    frame = requestAnimationFrame(autoScroll);
  });
  return handle;
}
// Duas entradas: os gastos ficam em três tabelas (1ª entrada, 2ª entrada e
// renda extra) em vez de fixos e variáveis. Cada linha continua sendo um fixo
// (com vencimento) ou um variável (com categoria); o rótulo pequeno diz qual.
function renderFinanceQuinzenas() {
  const m = financeActiveMonth();
  document.getElementById("finKindGrid")?.classList.add("hidden");
  const grid = document.getElementById("finQuinzenaGrid");
  if (!grid) return;
  grid.classList.remove("hidden");
  const b = financeCycleBounds(m.key);
  const editable = isMonthEditable(m);
  grid.classList.toggle("editable", editable);
  FINANCE_POTS.forEach((n) => {
    const rows = [
      ...m.fixed.filter((e) => entryEntrada(e, m.key, "fixed") === n).map((e) => [e, "fixed"]),
      ...m.variable.filter((e) => entryEntrada(e, m.key, "variable") === n).map((e) => [e, "variable"])
    ];
    const total = rows.reduce((acc, [e]) => acc + (Number(e.value) || 0), 0);
    grid.querySelector(`[data-q-total="${n}"]`).textContent = (n === 3 ? "sem data" : `entrada de ${financeShortDate(n === 1 ? b.start1 : b.start2)}`) + ` · ${formatMoney(total)} em gastos`;
    grid.querySelectorAll(`[data-q-add^="${n}|"]`).forEach((btn) => btn.classList.toggle("hidden", !editable));
    const tbody = document.getElementById(`quinzenaRows${n}`);
    tbody.innerHTML = "";
    if (!rows.length) {
      const tr = document.createElement("tr");
      tr.className = "fin-empty";
      const td = document.createElement("td");
      td.colSpan = 5;
      td.textContent = editable ? "Nenhum gasto aqui. Arraste um gasto para cá." : "Nenhum gasto aqui.";
      const copyBtn = n === 1 && !m.fixed.length ? copyFixedButton(m) : null;
      if (copyBtn) {
        td.appendChild(document.createElement("br"));
        td.appendChild(copyBtn);
      }
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }
    rows.forEach(([entry, kind]) => tbody.appendChild(buildFinanceRow(entry, kind, m)));
  });
}
// Mês novo começa vazio: oferece trazer os fixos (com dia de vencimento)
// do mês anterior, já desmarcados como pagos.
function copyFixedButton(m) {
  const previous = isMonthEditable(m)
    ? financeState.months.filter((x) => x.key < m.key && x.fixed.length).sort((a, b) => b.key.localeCompare(a.key))[0]
    : null;
  if (!previous) return null;
  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "fin-copy-fixed-btn";
  copyBtn.textContent = `Trazer os ${previous.fixed.length} gastos fixos de ${previous.label}`;
  copyBtn.addEventListener("click", () => {
    m.fixed = previous.fixed.map((e) => ({ id: makeId(), name: e.name, value: e.value, paid: false, dueDay: e.dueDay || 0, entrada: e.entrada || 0 }));
    saveFinance();
    renderFinance();
    showToast(`${m.fixed.length} gastos fixos copiados de ${previous.label}`);
  });
  return copyBtn;
}

// "Quanto posso gastar por dia": o que sobra no mês, menos as parcelas de
// dívidas que ainda vão sair este mês (as que não estão nos fixos nem foram
// pagas), dividido pelos dias que faltam contando hoje. Só no mês corrente.
function financePerDay(m, t = activeMonthTotals()) {
  if (!m || m.key !== currentMonthKey() || !(Number(m.income) > 0)) return null;
  const pendingDebts = (financeState.debts || [])
    .filter((d) => !d.closedAt && d.installment > 0 && !debtPaidThisMonth(d) && !debtMatchingFixed(d, m))
    .reduce((n, d) => n + d.installment, 0);
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - now.getDate() + 1;
  const available = t.remain - pendingDebts;
  return { available, pendingDebts, daysLeft, perDay: available / daysLeft };
}
function renderFinancePerDay(m, t) {
  const el = document.getElementById("finPerDay");
  if (!el) return;
  const r = financePerDay(m, t);
  el.classList.toggle("hidden", !r);
  if (!r) return;
  el.classList.toggle("negative", r.perDay < 0);
  const days = r.daysLeft === 1 ? "hoje, último dia do mês" : `por dia nos ${r.daysLeft} dias que faltam`;
  el.textContent = r.perDay < 0
    ? `Passou ${formatMoney(-r.available)} do orçamento do mês`
    : `${formatMoney(Math.floor(r.perDay * 100) / 100)} ${days}`;
  el.title = r.pendingDebts > 0 ? `Já desconta ${formatMoney(r.pendingDebts)} de parcelas que ainda vão sair este mês.` : "";
}
function renderMonthChips() {
  const wrap = document.getElementById("monthChips");
  const chips = [...financeState.months].sort((a, b) => b.key.localeCompare(a.key));
  wrap.innerHTML = "";
  const latest = latestFinanceMonthKey();
  chips.forEach((m) => {
    const chip = document.createElement("div");
    chip.className = "month-chip" + (m.key === latest ? " active" : "");
    const label = document.createElement("button");
    label.type = "button";
    label.className = "month-chip-label";
    label.textContent = m.label;
    label.addEventListener("click", () => {
      if (m.key === latest) return;
      const idx = financeState.months.findIndex((x) => x.key === m.key);
      if (idx >= 0) {
        financeActiveMonthIndex = idx;
        renderFinance();
      }
    });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "month-chip-del";
    del.title = "Excluir " + m.label;
    del.innerHTML = "&times;";
    del.addEventListener("click", (ev) => {
      ev.stopPropagation();
      deleteFinanceMonth(m.key);
    });
    chip.appendChild(label);
    chip.appendChild(del);
    wrap.appendChild(chip);
  });
  for (const chip of wrap.children) {
    if (chip.classList.contains("active")) {
      chip.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  }
}
function renderFinanceRows(kind) {
  if (financeSplitOn()) return renderFinanceQuinzenas();
  document.getElementById("finQuinzenaGrid")?.classList.add("hidden");
  document.getElementById("finKindGrid")?.classList.remove("hidden");
  const m = financeActiveMonth();
  const entries = m[kind];
  const tbody = document.getElementById(kind === "fixed" ? "fixedRows" : "variableRows");
  tbody.innerHTML = "";
  if (!entries.length) {
    const tr = document.createElement("tr");
    tr.className = "fin-empty";
    const td = document.createElement("td");
    td.colSpan = 5;
    td.textContent = "Nenhum gasto adicionado neste mês.";
    const copyBtn = kind === "fixed" ? copyFixedButton(m) : null;
    if (copyBtn) {
      td.appendChild(document.createElement("br"));
      td.appendChild(copyBtn);
    }
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }
  entries.forEach((entry) => tbody.appendChild(buildFinanceRow(entry, kind, m)));
}
function buildFinanceRow(entry, kind, m) {
  {
    const tr = document.createElement("tr");
    tr.dataset.id = entry.id;
    tr.dataset.kind = kind;
    tr.classList.toggle("paid", entry.paid);
    const dueInfo = kind === "fixed" ? fixedDueInfo(entry, m) : null;
    tr.classList.toggle("due-soon", Boolean(dueInfo && dueInfo.days >= 0 && dueInfo.days <= 3));
    tr.classList.toggle("overdue", Boolean(dueInfo && dueInfo.days < 0));

    const nameTd = document.createElement("td");
    const badge = recurringBadge(entry, m);
    if (isMonthEditable(m)) {
      nameTd.innerHTML = "<div class='fin-name-wrap'><input class='fin-name-input' value='" + escapeHtml(entry.name) + "' placeholder='Descrição' />" +
        "<button type='button' class='fin-repeat-btn" + (badge ? " on" : "") + "' title='Repetir nos próximos meses' aria-label='Repetir " + escapeHtml(entry.name || "gasto") + " nos próximos meses'>" +
        (badge ? "↻ " + escapeHtml(badge) : "↻") + "</button></div>";
      nameTd.querySelector(".fin-repeat-btn").addEventListener("click", () => openRepeatModal(kind, entry, m));
    } else {
      nameTd.textContent = entry.name || "—";
      if (badge) {
        const tag = document.createElement("span");
        tag.className = "fin-repeat-tag";
        tag.textContent = "↻ " + badge;
        nameTd.appendChild(tag);
      }
    }

    const valueTd = document.createElement("td");
    if (isMonthEditable(m)) {
      valueTd.innerHTML = "<input class='fin-money-input' inputmode='decimal' value='" + moneyInputDisplay(entry.value) + "' placeholder='0,00' />";
    } else {
      valueTd.textContent = formatMoney(entry.value);
    }

    // Fixos: dia de vencimento. Variáveis: categoria (para o orçamento).
    const extraTd = document.createElement("td");
    extraTd.className = "col-extra";
    if (kind === "fixed") {
      if (isMonthEditable(m)) {
        const dueInput = document.createElement("input");
        dueInput.className = "fin-due-input";
        dueInput.type = "number";
        dueInput.min = "1";
        dueInput.max = "31";
        dueInput.inputMode = "numeric";
        dueInput.placeholder = "dia";
        dueInput.setAttribute("aria-label", "Dia de vencimento");
        dueInput.value = entry.dueDay || "";
        dueInput.addEventListener("change", () => {
          // Nas quinzenas, mudar o vencimento não tira a conta da tabela onde está.
          if (financeSplitOn() && !entry.entrada) entry.entrada = entryEntrada(entry, m.key, "fixed");
          entry.dueDay = normalizeDueDay(dueInput.value);
          dueInput.value = entry.dueDay || "";
          syncRecurringFromEntry(entry);
          saveFinance();
          renderFinanceRows("fixed");
        });
        extraTd.appendChild(dueInput);
      } else {
        extraTd.textContent = entry.dueDay ? "dia " + entry.dueDay : "—";
      }
      const label = fixedDueLabel(dueInfo);
      if (label) {
        const small = document.createElement("small");
        small.className = "fin-due-status";
        small.textContent = label;
        extraTd.appendChild(small);
      }
    } else if (isMonthEditable(m)) {
      const select = document.createElement("select");
      select.className = "fin-cat-select";
      select.setAttribute("aria-label", "Categoria");
      select.innerHTML = "<option value=''>Sem categoria</option>" + FINANCE_CATEGORIES.map((c) => `<option${entry.category === c ? " selected" : ""}>${escapeHtml(c)}</option>`).join("");
      select.addEventListener("change", () => {
        entry.category = select.value;
        syncRecurringFromEntry(entry);
        saveFinance();
        renderBudgets();
      });
      extraTd.appendChild(select);
    } else {
      extraTd.textContent = entry.category || "—";
    }
    if (financeSplitOn()) {
      const tag = document.createElement("small");
      tag.className = "fin-kind-tag";
      tag.textContent = kind === "fixed" ? "fixo" : "variável";
      extraTd.prepend(tag);
      if (isMonthEditable(m)) (nameTd.querySelector(".fin-name-wrap") || nameTd).prepend(financeDragHandle(entry, kind, tr));
    }

    const paidTd = document.createElement("td");
    if (isMonthEditable(m)) {
      const check = document.createElement("input");
      check.type = "checkbox";
      check.className = "fin-paid-check";
      check.checked = entry.paid;
      check.addEventListener("change", () => {
        entry.paid = check.checked;
        tr.classList.toggle("paid", entry.paid);
        saveFinance();
        renderFinanceSummary();
        updateFinanceNavCount();
        if (kind === "fixed") renderFinanceRows("fixed");
      });
      paidTd.appendChild(check);
    } else {
      paidTd.textContent = entry.paid ? "Pago ✓" : "—";
      paidTd.style.color = entry.paid ? "#1f9d55" : "#c15d5d";
    }

    const delTd = document.createElement("td");
    if (isMonthEditable(m)) {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "fin-del-btn";
      del.title = "Excluir";
      del.innerHTML = "&times;";
      del.addEventListener("click", () => {
        const rule = recurringRule(entry.seriesId);
        if (rule && (!rule.endKey || rule.endKey > m.key)) {
          // Gasto que se repete: pergunta se é só deste mês ou se para de vez.
          if (confirm(`"${entry.name || "Este gasto"}" se repete nos próximos meses.\n\nOK: parar de repetir e tirar deste mês.\nCancelar: tirar só deste mês (continua nos próximos).`)) {
            rule.endKey = previousMonthKeyOf(m.key);
          } else {
            rule.skip.push(m.key);
          }
        }
        m[kind] = m[kind].filter((e) => e.id !== entry.id);
        pruneRecurring();
        saveFinance();
        renderFinance();
      });
      delTd.appendChild(del);
    }

    if (isMonthEditable(m)) {
      const inputs = [nameTd.querySelector("input"), valueTd.querySelector("input")];
      inputs[0].addEventListener("input", () => { entry.name = inputs[0].value; syncRecurringFromEntry(entry); saveFinanceSoon(); });
      inputs[1].addEventListener("input", () => { entry.value = parseMoney(inputs[1].value); syncRecurringFromEntry(entry); saveFinanceSoon(); });
      inputs[1].addEventListener("blur", () => { inputs[1].value = moneyInputDisplay(entry.value); renderFinanceSummary(); });
    }

    tr.appendChild(nameTd);
    tr.appendChild(valueTd);
    tr.appendChild(extraTd);
    tr.appendChild(paidTd);
    tr.appendChild(delTd);
    return tr;
  }
}
let financeSaveTimer = null;
function saveFinanceSoon() {
  clearTimeout(financeSaveTimer);
  financeSaveTimer = setTimeout(() => {
    financeSaveTimer = null;
    saveFinance();
    renderFinanceSummary();
    updateFinanceNavCount();
    renderBudgets();
  }, 250);
}

// Cartão "Orçamento por categoria" (mês atual). Atualiza as barras no lugar,
// sem recriar os campos de limite enquanto alguém digita neles.
function renderBudgets() {
  const wrap = document.getElementById("budgetRows");
  if (!wrap) return;
  ensureFinanceExtras();
  const month = financeState.months.find((m) => m.key === financeMonthKeyNow()) || financeActiveMonth();
  const spent = categorySpending(month);
  const note = document.getElementById("budgetMonthNote");
  if (note) note.textContent = month.label;
  const uncategorized = month.variable.filter((e) => !e.category && Number(e.value) > 0).length;
  const hint = document.getElementById("budgetHint");
  if (hint) hint.textContent = uncategorized
    ? `${uncategorized} gasto${uncategorized === 1 ? "" : "s"} variáve${uncategorized === 1 ? "l" : "is"} sem categoria não entra${uncategorized === 1 ? "" : "m"} na conta.`
    : "Escolha a categoria de cada gasto variável. Ao chegar em 80% e ao passar do limite, o Ritmo avisa.";

  if (!wrap.children.length) {
    wrap.innerHTML = FINANCE_CATEGORIES.map((cat) => `
      <div class="budget-row" data-cat="${escapeHtml(cat)}">
        <span class="budget-name">${escapeHtml(cat)}</span>
        <div class="budget-bar" aria-hidden="true"><span></span></div>
        <span class="budget-spent"></span>
        <input class="budget-limit" inputmode="decimal" placeholder="Sem limite" aria-label="Limite de ${escapeHtml(cat)}" />
      </div>`).join("");
    wrap.querySelectorAll(".budget-limit").forEach((input) => {
      const cat = input.closest(".budget-row").dataset.cat;
      input.addEventListener("change", () => {
        const limit = parseMoney(input.value);
        if (limit > 0) financeState.budgets[cat] = limit;
        else delete financeState.budgets[cat];
        saveFinance();
        renderBudgets();
      });
    });
  }
  wrap.querySelectorAll(".budget-row").forEach((row) => {
    const cat = row.dataset.cat;
    const limit = financeState.budgets[cat] || 0;
    const value = spent[cat] || 0;
    const pct = limit ? (value / limit) * 100 : 0;
    const input = row.querySelector(".budget-limit");
    if (document.activeElement !== input) input.value = limit ? moneyInputDisplay(limit) : "";
    row.classList.toggle("has-limit", limit > 0);
    row.classList.toggle("warn", limit > 0 && pct >= 80 && pct < 100);
    row.classList.toggle("over", limit > 0 && pct >= 100);
    row.classList.toggle("idle", !limit && !value);
    row.querySelector(".budget-bar span").style.width = Math.min(100, pct) + "%";
    row.querySelector(".budget-spent").textContent = limit
      ? `${formatMoney(value)} · ${Math.round(pct)}%`
      : (value ? formatMoney(value) : "—");
  });
}
function addFinanceEntry(kind, quinzena) {
  const m = financeActiveMonth();
  if (!isMonthEditable(m)) return;
  const entry = { id: makeId(), name: "", value: 0, paid: false };
  // Duas entradas: entra na quinzena do botão ou, sem botão, na de agora.
  if (financeSplitOn()) entry.entrada = quinzena || (financeSplitTotals(m).active === 2 ? 2 : 1);
  m[kind].push(entry);
  saveFinance();
  renderFinanceRows(kind);
  const input = document.querySelector('tr[data-id="' + entry.id + '"] input');
  if (input) input.focus();
}
function renderFinanceChart() {
  const m = financeActiveMonth();
  const t = activeMonthTotals();
  const segments = [
    { label: "Fixos", value: t.fixed, color: "#3f7d4e" },
    { label: "Variáveis", value: t.variable, color: "#8fbf8b" }
  ];
  const max = Math.max(t.fixed, t.variable, 1);
  const bars = document.getElementById("finBarChart");
  bars.innerHTML = "";
  segments.forEach((seg) => {
    const barCol = document.createElement("div");
    barCol.className = "bar-col";
    const barTrack = document.createElement("div");
    barTrack.className = "bar-track";
    const bar = document.createElement("div");
    bar.className = "bar";
    bar.style.height = Math.max(4, Math.round((seg.value / max) * 100)) + "%";
    bar.style.background = seg.color;
    const val = document.createElement("span");
    val.className = "bar-value";
    val.textContent = formatMoney(seg.value);
    const lab = document.createElement("span");
    lab.className = "bar-label";
    lab.textContent = seg.label;
    barTrack.appendChild(bar);
    barCol.appendChild(val);
    barCol.appendChild(barTrack);
    barCol.appendChild(lab);
    bars.appendChild(barCol);
  });

  const legend = document.getElementById("chartLegend");
  legend.innerHTML = "";
  segments.forEach((seg) => {
    const dot = document.createElement("span");
    dot.className = "legend-item";
    dot.innerHTML = "<i style='background:" + seg.color + "'></i> " + seg.label + " " + formatMoney(seg.value);
    legend.appendChild(dot);
  });

  const donut = document.getElementById("finDonut");
  const total = t.total || 1;
  const fixedPct = (t.fixed / total) * 100;
  const variablePct = (t.variable / total) * 100;
  donut.style.background =
    "conic-gradient(#3f7d4e 0 " + fixedPct + "%, #8fbf8b " + fixedPct + "% " + (fixedPct + variablePct) + "%)";
  document.getElementById("donutTotalLabel").textContent = formatMoney(t.total).replace(/^R\$\s*/, "");
}
// ---- Finanças · Gastos que se repetem ----
// Cada gasto repetido tem uma regra em financeState.recurring. Quando um mês
// novo é criado (virada do mês ou "+ Novo mês"), as regras que cobrem aquele
// mês viram gastos nele, já desmarcados como pagos. O id do gasto gerado é
// "<regra>-<AAAA-MM>", então dois aparelhos criando o mesmo mês não duplicam.
//   total = 0  → todo mês, até alguém parar;
//   total = N  → parcelado: N meses a partir de startKey (parcela 1).
function normalizeRecurring(raw) {
  const key = (v) => (/^\d{4}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  return (Array.isArray(raw) ? raw : []).map((r) => ({
    id: String((r && r.id) || makeId()),
    kind: r && r.kind === "variable" ? "variable" : "fixed",
    name: String((r && r.name) || "").slice(0, 160),
    value: Math.max(0, Math.round((Number(r && r.value) || 0) * 100) / 100),
    dueDay: normalizeDueDay(r && r.dueDay),
    category: FINANCE_CATEGORIES.includes(r && r.category) ? r.category : "",
    entrada: normalizeEntrada(r && r.entrada),
    startKey: key(r && r.startKey),
    fromKey: key(r && r.fromKey),
    endKey: key(r && r.endKey),
    total: Math.max(0, Math.min(120, Math.round(Number(r && r.total) || 0))),
    skip: [...new Set((Array.isArray(r && r.skip) ? r.skip : []).map(key).filter(Boolean))].slice(-60)
  })).filter((r) => r.startKey && r.fromKey);
}
function monthDiff(fromKey, toKey) {
  const [ya, ma] = fromKey.split("-").map(Number);
  const [yb, mb] = toKey.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
}
// (addMonthsToKey fica em 17-financas-investimentos.js.)
function recurringRule(id) {
  ensureFinanceExtras();
  return id ? financeState.recurring.find((r) => r.id === id) || null : null;
}
function recurringCovers(rule, key) {
  if (key < rule.fromKey || key < rule.startKey) return false;
  if (rule.endKey && key > rule.endKey) return false;
  if (rule.total && monthDiff(rule.startKey, key) >= rule.total) return false;
  return !rule.skip.includes(key);
}
function recurringLastKey(rule) {
  const byTotal = rule.total ? addMonthsToKey(rule.startKey, rule.total - 1) : "";
  if (byTotal && rule.endKey) return byTotal < rule.endKey ? byTotal : rule.endKey;
  return byTotal || rule.endKey;
}
// Rótulo mostrado ao lado do gasto: "3/10" (parcelado) ou "todo mês".
function recurringBadge(entry, month) {
  const rule = recurringRule(entry.seriesId);
  if (!rule) return "";
  if (rule.total) return `${monthDiff(rule.startKey, month.key) + 1}/${rule.total}`;
  if (rule.endKey && month.key >= rule.endKey) return "";
  return "todo mês";
}
// Cria no mês os gastos das regras que o cobrem. Devolve quantos criou.
function materializeRecurring(month) {
  ensureFinanceExtras();
  if (!month) return 0;
  let added = 0;
  financeState.recurring.forEach((rule) => {
    if (!recurringCovers(rule, month.key)) return;
    const list = month[rule.kind];
    if (list.some((e) => e.seriesId === rule.id)) return;
    const entry = { id: rule.id + "-" + month.key, name: rule.name, value: rule.value, paid: false, seriesId: rule.id };
    if (rule.kind === "fixed") entry.dueDay = rule.dueDay; else entry.category = rule.category;
    entry.entrada = rule.entrada || 0;
    list.push(entry);
    added++;
  });
  return added;
}
// O gasto do mês mais recente foi editado: o próximo mês repete o valor novo.
function syncRecurringFromEntry(entry) {
  const rule = recurringRule(entry.seriesId);
  if (!rule) return;
  rule.name = entry.name;
  rule.value = Number(entry.value) || 0;
  if (rule.kind === "fixed") rule.dueDay = entry.dueDay || 0; else rule.category = entry.category || "";
  rule.entrada = entry.entrada || 0;
}
// Tira regras que já terminaram e que nenhum gasto usa mais (mantém o estado enxuto).
function pruneRecurring() {
  const used = new Set();
  financeState.months.forEach((m) => [...m.fixed, ...m.variable].forEach((e) => { if (e.seriesId) used.add(e.seriesId); }));
  const latest = latestFinanceMonthKey();
  financeState.recurring = financeState.recurring.filter((r) => {
    const last = recurringLastKey(r);
    return used.has(r.id) || !last || last > latest;
  });
}

let repeatEditing = null; // { kind, entryId, monthKey }
function openRepeatModal(kind, entry, month) {
  const f = $("#finRepeatForm");
  if (!f) return;
  repeatEditing = { kind, entryId: entry.id, monthKey: month.key };
  const rule = recurringRule(entry.seriesId);
  const active = rule && (!rule.endKey || rule.endKey > month.key) && (!rule.total || monthDiff(rule.startKey, month.key) + 1 < rule.total);
  $("#finRepeatName").textContent = entry.name || (kind === "fixed" ? "Gasto fixo" : "Gasto variável");
  const mode = !rule ? "none" : rule.total ? "installments" : (active ? "monthly" : "none");
  f.elements.namedItem("mode").value = mode;
  f.elements.namedItem("total").value = rule && rule.total ? rule.total : 10;
  f.elements.namedItem("current").value = rule && rule.total ? Math.max(1, monthDiff(rule.startKey, month.key) + 1) : 1;
  updateRepeatPreview();
  $("#finRepeatBackdrop").classList.remove("hidden");
}
function closeRepeatModal() {
  $("#finRepeatBackdrop")?.classList.add("hidden");
  repeatEditing = null;
}
function updateRepeatPreview() {
  const f = $("#finRepeatForm");
  if (!f || !repeatEditing) return;
  const mode = f.elements.namedItem("mode").value;
  const total = Math.max(2, Math.min(120, Math.round(Number(f.elements.namedItem("total").value) || 0)));
  const current = Math.max(1, Math.min(total, Math.round(Number(f.elements.namedItem("current").value) || 1)));
  $("#finRepeatInstallments").classList.toggle("hidden", mode !== "installments");
  const key = repeatEditing.monthKey;
  const label = (k) => monthLabelFor(k).replace(/^./, (c) => c.toLowerCase());
  $("#finRepeatPreview").textContent = mode === "monthly"
    ? `Entra sozinho em cada mês novo a partir de ${label(addMonthsToKey(key, 1))}, desmarcado como pago. Se o valor mudar, edite no mês mais recente: o seguinte repete o valor novo.`
    : mode === "installments"
      ? (current >= total
        ? "Esta é a última parcela: nada se repete depois deste mês."
        : `Parcela ${current} de ${total} neste mês. As outras ${total - current} entram sozinhas até ${label(addMonthsToKey(key, total - current))}.`)
      : "Fica só neste mês.";
}
function submitRepeat(event) {
  event.preventDefault();
  if (!repeatEditing) return;
  const f = event.currentTarget;
  const month = financeState.months.find((m) => m.key === repeatEditing.monthKey);
  const entry = month && month[repeatEditing.kind].find((e) => e.id === repeatEditing.entryId);
  if (!entry || !isMonthEditable(month)) return closeRepeatModal();
  ensureFinanceExtras();
  const mode = f.elements.namedItem("mode").value;
  let rule = recurringRule(entry.seriesId);
  if (mode === "none") {
    // Para de repetir depois deste mês; os meses anteriores ficam como estão.
    if (rule) rule.endKey = month.key;
    closeRepeatModal();
    saveFinance();
    renderFinance();
    showToast("Este gasto não se repete mais nos próximos meses.");
    return;
  }
  const total = mode === "installments" ? Math.max(2, Math.min(120, Math.round(Number(f.elements.namedItem("total").value) || 0))) : 0;
  const current = mode === "installments" ? Math.max(1, Math.min(total, Math.round(Number(f.elements.namedItem("current").value) || 1))) : 1;
  if (!rule) {
    rule = { id: makeId(), kind: repeatEditing.kind, skip: [] };
    financeState.recurring.push(rule);
    entry.seriesId = rule.id;
  }
  Object.assign(rule, {
    startKey: addMonthsToKey(month.key, -(current - 1)),
    fromKey: rule.fromKey && rule.fromKey < month.key ? rule.fromKey : month.key,
    endKey: "",
    total
  });
  syncRecurringFromEntry(entry);
  financeState.recurring = normalizeRecurring(financeState.recurring);
  closeRepeatModal();
  saveFinance();
  renderFinance();
  showToast(total ? `Parcelado: ${current}/${total} neste mês.` : "Vai se repetir todo mês.");
}
function initRepeatModal() {
  const f = $("#finRepeatForm");
  if (!f) return;
  f.addEventListener("submit", submitRepeat);
  f.addEventListener("change", updateRepeatPreview);
  f.addEventListener("input", updateRepeatPreview);
  $("#finRepeatClose")?.addEventListener("click", closeRepeatModal);
  $("#finRepeatCancel")?.addEventListener("click", closeRepeatModal);
  $("#finRepeatBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeRepeatModal(); });
}

// ---- Finanças · Dívidas ----
// Ficam fora dos meses (como os investimentos): cada dívida guarda quanto falta
// pagar, as parcelas e o histórico de pagamentos. Pagar uma parcela pode marcar
// como pago o gasto fixo de mesmo nome no mês, ou lançá-lo lá.
function normalizeDebts(raw) {
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const money = (v) => Math.max(0, Math.round(num(v) * 100) / 100);
  const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  return (Array.isArray(raw) ? raw : []).map((d) => ({
    id: String((d && d.id) || makeId()),
    name: String((d && d.name) || "").trim().slice(0, 120),
    creditor: String((d && d.creditor) || "").trim().slice(0, 80),
    kind: DEBT_KINDS.includes(d && d.kind) ? d.kind : "Outro",
    original: money(d && d.original),
    balance: money(d && d.balance),
    installment: money(d && d.installment),
    installmentsTotal: Math.max(0, Math.min(600, Math.round(num(d && d.installmentsTotal)))),
    installmentsPaid: Math.max(0, Math.min(600, Math.round(num(d && d.installmentsPaid)))),
    dueDay: normalizeDueDay(d && d.dueDay),
    rate: Math.max(0, Math.min(100, Math.round(num(d && d.rate) * 100) / 100)),
    notes: String((d && d.notes) || "").slice(0, 500),
    payments: (Array.isArray(d && d.payments) ? d.payments : []).map((p) => ({
      id: String((p && p.id) || makeId()),
      date: isoDate(p && p.date),
      value: money(p && p.value),
      counted: Boolean(p && p.counted)
    })).filter((p) => p.date && p.value > 0).slice(-120),
    createdAt: num(d && d.createdAt) || Date.now(),
    closedAt: isoDate(d && d.closedAt)
  })).filter((d) => d.name);
}
function debtRemainingInstallments(d) {
  if (d.closedAt) return 0;
  if (d.installmentsTotal) return Math.max(0, d.installmentsTotal - d.installmentsPaid);
  return d.installment > 0 ? Math.ceil(d.balance / d.installment - 1e-9) : 0;
}
function debtProgress(d) {
  if (d.closedAt) return 100;
  if (d.installmentsTotal) return Math.min(100, Math.round((d.installmentsPaid / d.installmentsTotal) * 100));
  const paid = d.payments.reduce((n, p) => n + p.value, 0);
  const base = d.original || d.balance + paid;
  return base > 0 ? Math.max(0, Math.min(100, Math.round(((base - d.balance) / base) * 100))) : 0;
}
function debtPaidThisMonth(d) {
  const key = financeMonthKeyNow();
  return d.payments.some((p) => financeMonthKeyOfIso(p.date) === key);
}
// Mês da última parcela (conta a deste mês se ainda não foi paga).
function debtPayoffKey(d) {
  const n = debtRemainingInstallments(d);
  if (!n) return "";
  const now = new Date();
  return monthKeyOf(new Date(now.getFullYear(), now.getMonth() + (debtPaidThisMonth(d) ? n : n - 1), 1));
}
// Dias até o vencimento deste mês (negativo = atrasada); null se não se aplica.
function debtDueDays(d) {
  if (!d.dueDay || d.closedAt || debtPaidThisMonth(d)) return null;
  const due = financeDueDate(financeMonthKeyNow(), d.dueDay);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.round((due - now) / 86400000);
}
function debtMatchingFixed(d, month) {
  if (!month) return null;
  const name = d.name.trim().toLowerCase();
  return month.fixed.find((e) => {
    const n = e.name.trim().toLowerCase();
    return n.length >= 4 && (n.includes(name) || name.includes(n));
  }) || null;
}
function debtMonthLabel(key) {
  return key ? monthLabelFor(key).replace(/^./, (c) => c.toLowerCase()) : "";
}
function renderDebts() {
  const wrap = document.getElementById("debtsCard");
  if (!wrap) return;
  ensureFinanceExtras();
  const active = financeState.debts.filter((d) => !d.closedAt);
  const closed = financeState.debts.filter((d) => d.closedAt).sort((a, b) => b.closedAt.localeCompare(a.closedAt));
  const totalBalance = active.reduce((n, d) => n + d.balance, 0);
  const monthly = active.reduce((n, d) => n + d.installment, 0);
  const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
  const income = month ? monthIncome(month) : 0;
  const payoffKeys = active.map(debtPayoffKey);
  const lastPayoff = active.length && payoffKeys.every(Boolean) ? payoffKeys.sort().slice(-1)[0] : "";
  const priority = active.filter((d) => d.rate > 0).sort((a, b) => b.rate - a.rate || b.balance - a.balance)[0];
  // Dívidas que atrasam primeiro, depois as que vencem antes.
  active.sort((a, b) => {
    const da = debtDueDays(a), db = debtDueDays(b);
    return (da === null) - (db === null) || (da ?? 0) - (db ?? 0) || a.name.localeCompare(b.name);
  });

  const item = (d) => {
    const days = debtDueDays(d);
    const paid = debtPaidThisMonth(d);
    let chip = "";
    let state = "";
    if (paid) { chip = "✓ Paga este mês"; state = "paid"; }
    else if (days !== null && days < 0) { chip = `Atrasada há ${-days} ${days === -1 ? "dia" : "dias"}`; state = "late"; }
    else if (days === 0) { chip = "Vence hoje"; state = "soon"; }
    else if (days !== null && days <= 5) { chip = `Vence em ${days} ${days === 1 ? "dia" : "dias"}`; state = "soon"; }
    const progress = debtProgress(d);
    const meta = [
      d.installment ? `Parcela <b>${escapeHtml(formatMoney(d.installment))}</b>` : "",
      d.installmentsTotal ? `${d.installmentsPaid} de ${d.installmentsTotal} pagas` : "",
      d.dueDay ? `vence dia ${d.dueDay}` : "",
      d.rate ? `${String(d.rate).replace(".", ",")}% a.m.` : "",
      debtPayoffKey(d) ? `termina em ${escapeHtml(debtMonthLabel(debtPayoffKey(d)))}` : ""
    ].filter(Boolean);
    return `
      <article class="debt-item ${state}">
        <div class="debt-top">
          <div class="debt-name"><strong>${escapeHtml(d.name)}</strong><small>${[d.kind, d.creditor].filter(Boolean).map(escapeHtml).join(" · ")}</small></div>
          ${chip ? `<span class="debt-chip">${chip}</span>` : ""}
        </div>
        <div class="debt-balance"><span>Falta pagar</span><strong>${escapeHtml(formatMoney(d.balance))}</strong></div>
        <div class="budget-bar debt-bar" role="progressbar" aria-valuenow="${progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto já foi pago"><span style="width:${progress}%"></span></div>
        ${meta.length ? `<p class="debt-meta">${meta.join(" · ")}</p>` : ""}
        <div class="debt-actions">
          <button type="button" class="debt-edit" data-debt-edit="${escapeHtml(d.id)}">Editar</button>
          <button type="button" class="add-row-btn" data-debt-pay="${escapeHtml(d.id)}">${d.installment ? "Pagar parcela" : "Registrar pagamento"}</button>
        </div>
      </article>`;
  };

  wrap.innerHTML = `
    <div class="sheet-head">
      <h3>Dívidas</h3>
      <button type="button" class="add-row-btn" data-debt-new>+ Adicionar</button>
    </div>
    ${active.length ? `
      <div class="debt-summary">
        <div><span>Falta pagar</span><strong>${escapeHtml(formatMoney(totalBalance))}</strong></div>
        <div><span>Parcelas por mês</span><strong>${escapeHtml(formatMoney(monthly))}</strong>${income > 0 && monthly > 0 ? `<small>${Math.round((monthly / income) * 100)}% da renda do mês</small>` : ""}</div>
        <div><span>Livre das dívidas</span><strong>${lastPayoff ? escapeHtml(debtMonthLabel(lastPayoff)) : "—"}</strong>${lastPayoff ? "" : `<small>informe as parcelas para calcular</small>`}</div>
      </div>
      ${priority && active.length > 1 ? `<p class="debt-tip">💡 Se sobrar dinheiro, adiante primeiro <b>${escapeHtml(priority.name)}</b>: com ${String(priority.rate).replace(".", ",")}% ao mês, é a que mais cresce.</p>` : ""}
      <div class="debt-list">${active.map(item).join("")}</div>`
    : `<p class="budget-hint debt-empty">${closed.length ? "Nenhuma dívida em aberto. 🎉" : "Cadastre empréstimos, financiamentos, parcelamentos e cartão para ver quanto falta, o peso das parcelas na renda e quando você fica livre de cada um."}</p>`}
    ${closed.length ? `
      <details class="debt-closed">
        <summary>Quitadas (${closed.length})</summary>
        <ul>${closed.map((d) => `<li><button type="button" class="debt-edit" data-debt-edit="${escapeHtml(d.id)}">${escapeHtml(d.name)}</button><small>quitada em ${escapeHtml(formatDateWithYear(d.closedAt))}</small></li>`).join("")}</ul>
      </details>` : ""}`;
}

let debtEditingId = null;
let debtPayingId = null;
const debtMoneyValue = (value) => (value ? moneyInputDisplay(value).replace(/^R\$\s*/, "") : "");
const debtNumber = (text) => { const v = parseFloat(String(text || "").replace(",", ".")); return Number.isFinite(v) ? v : 0; };

function openDebtModal(debt) {
  const f = $("#debtForm");
  if (!f) return;
  debtEditingId = debt ? debt.id : null;
  $("#debtTitle").textContent = debt ? "Editar dívida" : "Nova dívida";
  const set = (name, value) => { f.elements.namedItem(name).value = value; };
  set("name", debt ? debt.name : "");
  set("kind", debt ? debt.kind : "Empréstimo");
  set("creditor", debt ? debt.creditor : "");
  set("original", debt ? debtMoneyValue(debt.original) : "");
  set("installment", debt ? debtMoneyValue(debt.installment) : "");
  set("installmentsTotal", debt && debt.installmentsTotal ? debt.installmentsTotal : "");
  set("installmentsPaid", debt && debt.installmentsPaid ? debt.installmentsPaid : "");
  set("balance", debt ? debtMoneyValue(debt.balance) : "");
  set("dueDay", debt && debt.dueDay ? debt.dueDay : "");
  set("rate", debt && debt.rate ? String(debt.rate).replace(".", ",") : "");
  set("notes", debt ? debt.notes : "");
  const history = $("#debtPayments");
  const payments = debt ? debt.payments.slice().reverse().slice(0, 12) : [];
  history.classList.toggle("hidden", !payments.length);
  history.innerHTML = payments.length ? `<h4>Pagamentos</h4><ul>${payments.map((p) => `
    <li><span>${escapeHtml(formatDateWithYear(p.date))}</span><b>${escapeHtml(formatMoney(p.value))}</b><button type="button" class="debt-edit" data-debt-undo="${escapeHtml(p.id)}">Desfazer</button></li>`).join("")}</ul>` : "";
  $("#debtDelete").classList.toggle("hidden", !debt);
  $("#debtBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("name").focus(), 30);
}
function closeDebtModal() {
  $("#debtBackdrop")?.classList.add("hidden");
  debtEditingId = null;
}
function debtCheckClosed(d) {
  const done = d.balance <= 0.004 || (d.installmentsTotal > 0 && d.installmentsPaid >= d.installmentsTotal);
  if (done && !d.closedAt) {
    d.balance = 0;
    d.closedAt = today();
    return true;
  }
  if (!done && d.closedAt) d.closedAt = "";
  return false;
}
function submitDebt(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const get = (name) => f.elements.namedItem(name).value;
  const name = get("name").trim();
  if (!name) return;
  const installment = parseMoney(get("installment"));
  const installmentsTotal = Math.max(0, Math.round(debtNumber(get("installmentsTotal"))));
  const installmentsPaid = Math.min(installmentsTotal || 600, Math.max(0, Math.round(debtNumber(get("installmentsPaid")))));
  const original = parseMoney(get("original"));
  let balance = parseMoney(get("balance"));
  if (!get("balance").trim()) {
    balance = installment && installmentsTotal ? installment * (installmentsTotal - installmentsPaid) : original;
  }
  if (!balance && !installment && !(installmentsTotal && installmentsPaid >= installmentsTotal)) {
    alert("Informe quanto falta pagar ou o valor e o número das parcelas.");
    return;
  }
  ensureFinanceExtras();
  let debt = financeState.debts.find((d) => d.id === debtEditingId);
  if (!debt) {
    debt = { id: makeId(), payments: [], createdAt: Date.now(), closedAt: "" };
    financeState.debts.push(debt);
  }
  Object.assign(debt, {
    name, kind: get("kind"), creditor: get("creditor").trim(), original, installment, installmentsTotal, installmentsPaid,
    balance: Math.round(balance * 100) / 100, dueDay: normalizeDueDay(get("dueDay")), rate: debtNumber(get("rate")), notes: get("notes").trim()
  });
  const justClosed = debtCheckClosed(debt);
  financeState.debts = normalizeDebts(financeState.debts);
  saveFinance();
  closeDebtModal();
  renderDebts();
  showToast(justClosed ? `"${name}" está quitada. 🎉` : "Dívida salva.");
}
function deleteDebt() {
  const debt = financeState.debts.find((d) => d.id === debtEditingId);
  if (!debt || !confirm(`Excluir a dívida "${debt.name}" e o histórico de pagamentos? Os gastos já lançados nos meses continuam.`)) return;
  financeState.debts = financeState.debts.filter((d) => d.id !== debt.id);
  saveFinance();
  closeDebtModal();
  renderDebts();
}
function undoDebtPayment(paymentId) {
  const debt = financeState.debts.find((d) => d.id === debtEditingId);
  const payment = debt && debt.payments.find((p) => p.id === paymentId);
  if (!payment || !confirm(`Desfazer o pagamento de ${formatMoney(payment.value)} em ${formatDateWithYear(payment.date)}? Se ele foi lançado em um mês, o gasto continua lá.`)) return;
  debt.payments = debt.payments.filter((p) => p.id !== paymentId);
  debt.balance = Math.round((debt.balance + payment.value) * 100) / 100;
  if (payment.counted) debt.installmentsPaid = Math.max(0, debt.installmentsPaid - 1);
  debtCheckClosed(debt);
  saveFinance();
  renderDebts();
  openDebtModal(debt);
}

// Mês de Finanças onde lançar um pagamento feito em `iso` (se ele existir e
// estiver editável).
function debtMonthFor(iso) {
  const month = financeState.months.find((m) => m.key === financeMonthKeyOfIso(iso));
  return month && isMonthEditable(month) ? month : null;
}
function updateDebtPayFixedOption() {
  const debt = financeState.debts.find((d) => d.id === debtPayingId);
  const f = $("#debtPayForm");
  if (!debt || !f) return;
  const month = debtMonthFor(f.elements.namedItem("date").value);
  const match = debtMatchingFixed(debt, month);
  const row = $("#debtPayFixedRow");
  row.classList.toggle("hidden", !month);
  $("#debtPayFixedLabel").textContent = match
    ? `Marcar "${match.name}" como pago nos gastos fixos de ${debtMonthLabel(month.key)}`
    : `Lançar nos gastos fixos de ${month ? debtMonthLabel(month.key) : "do mês"}`;
}
function openDebtPayModal(debt) {
  const f = $("#debtPayForm");
  if (!f) return;
  debtPayingId = debt.id;
  $("#debtPayTitle").textContent = debt.name;
  const suggested = debt.installment ? Math.min(debt.installment, debt.balance || debt.installment) : debt.balance;
  f.elements.namedItem("value").value = debtMoneyValue(suggested);
  f.elements.namedItem("date").value = today();
  const countRow = $("#debtPayCountRow");
  const counts = Boolean(debt.installment || debt.installmentsTotal);
  countRow.classList.toggle("hidden", !counts);
  f.elements.namedItem("counted").checked = counts;
  $("#debtPayCountLabel").textContent = debt.installmentsTotal
    ? `Conta como parcela (${Math.min(debt.installmentsTotal, debt.installmentsPaid + 1)}ª de ${debt.installmentsTotal})`
    : "Conta como uma parcela";
  f.elements.namedItem("fixed").checked = true;
  updateDebtPayFixedOption();
  $("#debtPayBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("value").focus(), 30);
}
function closeDebtPayModal() {
  $("#debtPayBackdrop")?.classList.add("hidden");
  debtPayingId = null;
}
function submitDebtPay(event) {
  event.preventDefault();
  const debt = financeState.debts.find((d) => d.id === debtPayingId);
  if (!debt) return closeDebtPayModal();
  const f = event.currentTarget;
  const value = parseMoney(f.elements.namedItem("value").value);
  const date = f.elements.namedItem("date").value || today();
  if (!(value > 0)) { alert("Informe o valor pago."); return; }
  const counted = !$("#debtPayCountRow").classList.contains("hidden") && f.elements.namedItem("counted").checked;
  debt.payments.push({ id: makeId(), date, value, counted });
  debt.balance = Math.max(0, Math.round((debt.balance - value) * 100) / 100);
  if (counted) debt.installmentsPaid = Math.min(debt.installmentsTotal || 600, debt.installmentsPaid + 1);
  const month = debtMonthFor(date);
  let launched = "";
  if (month && f.elements.namedItem("fixed").checked) {
    const match = debtMatchingFixed(debt, month);
    if (match) {
      match.paid = true;
      if (!match.value) match.value = value;
      launched = ` "${match.name}" marcado como pago.`;
    } else {
      month.fixed.push({ id: makeId(), name: "Dívida · " + debt.name, value, paid: true, dueDay: debt.dueDay });
      launched = " Lançado nos gastos fixos.";
    }
  }
  const justClosed = debtCheckClosed(debt);
  saveFinance();
  closeDebtPayModal();
  renderFinance();
  showToast(justClosed ? `🎉 "${debt.name}" quitada!${launched}` : `Pagamento de ${formatMoney(value)} registrado.${launched}`);
}

function initDebts() {
  $("#financeMonthSubtitle")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn) return;
    const m = financeActiveMonth();
    if (btn.dataset.finUnlock !== undefined) {
      if (!confirm(`Destravar ${m.label} para corrigir lançamentos? Ele volta a travar quando você trocar de mês ou sair de Finanças.`)) return;
      financeUnlockedMonthKey = m.key;
    } else if (btn.dataset.finLock !== undefined) {
      financeUnlockedMonthKey = null;
    } else return;
    renderFinance();
  });
  $("#debtsCard")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn.dataset.debtNew !== undefined) return openDebtModal(null);
    const find = (id) => financeState.debts.find((d) => d.id === id);
    if (btn.dataset.debtEdit) { const d = find(btn.dataset.debtEdit); if (d) openDebtModal(d); return; }
    if (btn.dataset.debtPay) { const d = find(btn.dataset.debtPay); if (d) openDebtPayModal(d); }
  });
  $("#debtForm")?.addEventListener("submit", submitDebt);
  $("#debtClose")?.addEventListener("click", closeDebtModal);
  $("#debtCancel")?.addEventListener("click", closeDebtModal);
  $("#debtDelete")?.addEventListener("click", deleteDebt);
  $("#debtBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeDebtModal(); });
  $("#debtPayments")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-debt-undo]");
    if (btn) undoDebtPayment(btn.dataset.debtUndo);
  });
  $("#debtPayForm")?.addEventListener("submit", submitDebtPay);
  $("#debtPayForm")?.elements.namedItem("date")?.addEventListener("change", updateDebtPayFixedOption);
  $("#debtPayClose")?.addEventListener("click", closeDebtPayModal);
  $("#debtPayCancel")?.addEventListener("click", closeDebtPayModal);
  $("#debtPayBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeDebtPayModal(); });
}

function renderArchive() {
  const archived = financeArchivedMonths();
  const list = document.getElementById("archiveList");
  list.innerHTML = "";
  if (!archived.length) {
    list.innerHTML = "<p class='archive-empty'>Ainda não há meses arquivados. Eles aparecem aqui quando você iniciar um novo mês.</p>";
    return;
  }
  const sorted = [...archived].sort((a, b) => b.key.localeCompare(a.key));
  sorted.forEach((m) => {
    const fixed = sumEntries(m.fixed);
    const variable = sumEntries(m.variable);
    const item = document.createElement("div");
    item.className = "archive-item";
    const main = document.createElement("button");
    main.type = "button";
    main.className = "archive-main";
    main.innerHTML =
      "<span class='archive-month'>" + escapeHtml(m.label) + "</span>" +
      "<span class='archive-nums'>Fixos " + formatMoney(fixed) + " · Variáveis " + formatMoney(variable) + "</span>" +
      "<span class='archive-total'>" + formatMoney(fixed + variable) + "</span>";
    main.addEventListener("click", () => {
      const idx = financeState.months.findIndex((x) => x.key === m.key);
      if (idx >= 0) { financeActiveMonthIndex = idx; renderFinance(); }
    });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "archive-del";
    del.title = "Excluir " + m.label;
    del.innerHTML = "&times;";
    del.addEventListener("click", () => deleteFinanceMonth(m.key));
    item.appendChild(main);
    item.appendChild(del);
    list.appendChild(item);
  });
}
/* ========================= FIM ABA FINANCEIRA ========================= */
// ===== Hoje em rotina =====
// A tela Hoje mostra o dia em três blocos (começo, meio e fim do dia). Nos
// dias úteis cada bloco tem horário; no fim de semana os mesmos blocos
// aparecem sem horário. Cada tarefa do dia entra num bloco; as livres ficam em
// "Para encaixar". O estudo fica num quadro à parte.
//
// Nome, ícone e horário dos blocos são da pessoa (botão "Ajustar blocos",
// guardado em userPreferences.routineBlocks). Não existe mais bloco fixo de
// Trabalho: o antigo "trabalho" (dez/2026) conta como o bloco do meio.
//
// A tarefa guarda o bloco em `slot`: "" = automático (pelo horário),
// "livre" = Para encaixar, ou o id do bloco escolhido.
const ROUTINE_DEFAULT_BLOCKS = [
  { id: "manha", name: "Começo do dia", short: "Começo", icon: "☀", start: "04:00", end: "09:00", beauty: "am" },
  { id: "tarde", name: "Meio do dia", short: "Meio", icon: "◐", start: "09:00", end: "18:00" },
  { id: "noite", name: "Fim do dia", short: "Fim", icon: "☾", start: "18:00", end: "22:30", beauty: "pm" }
];
// Fim de semana não tem horário definido: as faixas só servem para sugerir o
// bloco pelo horário da tarefa e não aparecem na tela.
const ROUTINE_WEEKEND_RANGES = { manha: ["00:00", "12:00"], tarde: ["12:00", "18:00"], noite: ["18:00", "24:00"] };
const REPEAT_ROUTINE_TEXT = { daily: "todos os dias", weekly: "toda semana", monthly: "todo mês" };

// O que a pessoa mudou em cada bloco (nome, ícone, início, fim), por id.
function normalizeRoutineBlocks(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = {};
  const hhmm = (v) => (/^\d{2}:\d{2}$/.test(String(v || "")) ? String(v) : "");
  ROUTINE_DEFAULT_BLOCKS.forEach((b) => {
    const r = src[b.id] && typeof src[b.id] === "object" ? src[b.id] : null;
    if (!r) return;
    const item = {};
    const name = String(r.name || "").trim().slice(0, 40);
    const short = String(r.short || "").trim().slice(0, 14);
    const icon = String(r.icon || "").trim().slice(0, 4);
    if (name) item.name = name;
    if (short) item.short = short;
    if (icon) item.icon = icon;
    if (hhmm(r.start)) item.start = hhmm(r.start);
    if (hhmm(r.end)) item.end = hhmm(r.end);
    if (Object.keys(item).length) out[b.id] = item;
  });
  return out;
}
function routineWeekdayBlocks() {
  const custom = normalizeRoutineBlocks(userPreferences && userPreferences.routineBlocks);
  return ROUTINE_DEFAULT_BLOCKS.map((b) => {
    const c = custom[b.id] || {};
    const block = { ...b, ...c };
    if (c.name && !c.short) block.short = c.name.split(/\s+/)[0];
    if (routineMinutes(block.end) <= routineMinutes(block.start)) { block.start = b.start; block.end = b.end; }
    return block;
  });
}

function routineIsWeekend(iso) {
  const day = dateOfIsoSafe(iso || today()).getDay();
  return day === 0 || day === 6;
}
function routineBlocksFor(iso) {
  const blocks = routineWeekdayBlocks();
  if (!routineIsWeekend(iso)) return blocks;
  return blocks.map((b) => ({ ...b, start: ROUTINE_WEEKEND_RANGES[b.id][0], end: ROUTINE_WEEKEND_RANGES[b.id][1], untimed: true }));
}
// O antigo bloco Trabalho virou o bloco do meio do dia.
function routineSlotId(slot) {
  return slot === "trabalho" ? "tarde" : slot;
}
function routineMinutes(hhmm) {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}
function routineBlockRange(block) {
  return block.untimed ? "sem horário" : `${block.start}–${block.end}`;
}

// Sugestão automática: horário dentro de um bloco → esse bloco; o resto fica
// livre.
function suggestTaskSlot({ time, date } = {}) {
  const iso = date || today();
  const blocks = routineBlocksFor(iso);
  if (/^\d{2}:\d{2}$/.test(time || "")) {
    const t = routineMinutes(time);
    const block = blocks.find((b) => t >= routineMinutes(b.start) && t < routineMinutes(b.end));
    if (block) return { id: block.id, why: "pelo horário " + time };
    return { id: "livre", why: `o horário ${time} fica fora dos blocos` };
  }
  return { id: "livre", why: "" };
}
// Bloco em que a tarefa aparece no dia `iso`. Um bloco desconhecido manda a
// tarefa para Para encaixar.
function resolveTaskSlot(task, iso) {
  const day = iso || task.date || today();
  if (task.slot === "livre") return "livre";
  const slot = routineSlotId(task.slot);
  if (slot) return routineBlocksFor(day).some((b) => b.id === slot) ? slot : "livre";
  return suggestTaskSlot({ time: task.time, date: day }).id;
}

function routineStartOfToday() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
// Concluída hoje e era do dia: continua no bloco, riscada.
function routineDoneToday(task) {
  if (!task.done || !(task.completedAt >= routineStartOfToday())) return false;
  return task.date === today() || task.lastBucket === "Hoje";
}
// Concluídas no fim; depois a ordem arrastada; o que nunca foi arrastado vai
// depois, pelo horário.
function routineTaskSort(a, b) {
  const pos = (t) => (Number.isFinite(t.routineOrder) ? t.routineOrder : Infinity);
  return Number(a.done) - Number(b.done) || (pos(a) - pos(b) || 0) || (a.time || "99:99").localeCompare(b.time || "99:99");
}

function routineUsesLayout() {
  return currentView === "today" && currentFilter === "all";
}

// Bloco da hora atual (ou o próximo). Só nos dias úteis, que têm horário.
function routineCurrentBlock(blocks) {
  if (blocks.some((b) => b.untimed)) return null;
  const now = new Date();
  const n = now.getHours() * 60 + now.getMinutes();
  const hit = blocks.find((b) => n >= routineMinutes(b.start) && n < routineMinutes(b.end));
  if (hit) return { id: hit.id, label: "agora" };
  const next = blocks.find((b) => routineMinutes(b.start) > n);
  return next ? { id: next.id, label: "a seguir" } : null;
}

function renderRoutineToday(container) {
  const iso = today();
  const blocks = routineBlocksFor(iso);
  const current = routineCurrentBlock(blocks);
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const dayTasks = tasks.filter((t) => isTodayTask(t) || routineDoneToday(t));
  const bySlot = new Map([["livre", []]].concat(blocks.map((b) => [b.id, []])));
  dayTasks.forEach((t) => bySlot.get(resolveTaskSlot(t, iso)).push(t));
  const beautyDone = beautyDoneIds(iso);

  const grid = document.createElement("div");
  grid.className = "rt-grid";
  const timeline = document.createElement("div");
  timeline.className = "rt-timeline";
  const side = document.createElement("div");
  side.className = "rt-side";
  grid.append(timeline, side);

  blocks.forEach((block) => {
    const blockTasks = bySlot.get(block.id).sort(routineTaskSort);
    const steps = block.beauty ? beautyStepsFor(block.beauty, new Date()) : [];
    const total = blockTasks.length + steps.length;
    const done = blockTasks.filter((t) => t.done).length + steps.filter((s) => beautyDone.includes(s.id)).length;
    const isNow = current && current.id === block.id;
    const past = !block.untimed && nowMin >= routineMinutes(block.end);

    const el = document.createElement("section");
    el.className = `rt-block rt-${block.id}${isNow ? " is-now" : ""}${past ? " is-past" : ""}`;
    el.dataset.block = block.id;
    el.innerHTML = `
      <div class="rt-when">${block.untimed ? "" : `${block.start}<small>${block.end}</small>`}</div>
      <div class="rt-card">
        <header class="rt-head">
          <span class="rt-dot" aria-hidden="true">${block.icon}</span>
          <div class="rt-title"><h3>${escapeHtml(block.name)}${isNow ? `<span class="rt-pill">${current.label}</span>` : ""}</h3>
            <small>${block.untimed ? "Fim de semana" : escapeHtml(routineBlockRange(block))}</small></div>
          <span class="rt-count">${done}/${total}</span>
        </header>
        <div class="rt-body"></div>
        <button type="button" class="rt-add" data-rt-add="${block.id}">+ Adicionar em ${escapeHtml(block.short)}</button>
      </div>`;
    const body = el.querySelector(".rt-body");

    if (block.beauty) {
      const perfume = routinePerfumeHtml(iso);
      if (perfume) body.insertAdjacentHTML("beforeend", perfume);
      if (steps.length) {
        body.insertAdjacentHTML("beforeend", `<ul class="rt-steps">${steps.map((s) => `
          <li draggable="true" data-rt-steprow="${escapeHtml(s.id)}"><label class="${beautyDone.includes(s.id) ? "done" : ""}"><input type="checkbox" data-rt-step="${escapeHtml(s.id)}" ${beautyDone.includes(s.id) ? "checked" : ""}> <span>${escapeHtml(s.name)}</span></label></li>`).join("")}</ul>`);
      }
    }
    // Tarefas marcadas neste bloco, na ordem combinada.
    blockTasks.map((task) => ({ task })).sort(routineMixedSort).forEach((e) => body.appendChild(buildTaskNode(e.task)));
    if (!total && !body.children.length) body.insertAdjacentHTML("beforeend", `<p class="rt-empty">Nada neste bloco hoje.</p>`);
    timeline.appendChild(el);
  });

  timeline.insertAdjacentHTML("beforeend", `<p class="rt-config"><button type="button" class="rt-mini" data-rt-config>⚙ Ajustar blocos do dia</button></p>`);
  side.appendChild(routineStudyPanel());
  side.appendChild(routineLoosePanel(bySlot.get("livre").sort(routineTaskSort), blocks));
  container.appendChild(grid);
}

// ---- Ajustar blocos: nome, ícone e horário (dias úteis) ----
function openRoutineBlocksDialog() {
  const blocks = routineWeekdayBlocks();
  const body = blocks.map((b, i) => `
    <fieldset class="rt-config-row">
      <legend>Bloco ${i + 1}</legend>
      ${appField("Nome", `<input name="name_${b.id}" maxlength="40" required value="${escapeHtml(b.name)}">`)}
      ${appField("Ícone", `<input name="icon_${b.id}" maxlength="4" value="${escapeHtml(b.icon)}">`)}
      ${appField("Começa", `<input type="time" name="start_${b.id}" required value="${escapeHtml(b.start)}">`)}
      ${appField("Termina", `<input type="time" name="end_${b.id}" required value="${escapeHtml(b.end)}">`)}
    </fieldset>`).join("") +
    `<p class="an-hint">Os horários valem para os dias úteis. No fim de semana os mesmos blocos aparecem sem horário.</p>`;
  appOpenDialog("Blocos do dia", body, (form) => {
    const next = {};
    for (const b of ROUTINE_DEFAULT_BLOCKS) {
      const start = appVal(form, "start_" + b.id), end = appVal(form, "end_" + b.id);
      if (routineMinutes(end) <= routineMinutes(start)) { showToast(`O bloco "${appVal(form, "name_" + b.id)}" precisa terminar depois de começar.`); return false; }
      next[b.id] = { name: appVal(form, "name_" + b.id), icon: appVal(form, "icon_" + b.id), start, end };
    }
    userPreferences.routineBlocks = normalizeRoutineBlocks(next);
    savePreferences();
    render();
    showToast("Blocos do dia atualizados");
    return true;
  }, { extra: `<button type="button" class="secondary-button" data-rt-config-reset>Voltar ao padrão</button>` });
}

// ---- Ordem dentro do bloco (Hoje e Próximos dias) ----
// Uma entrada é `{ task }`; a referência "t:id" serve para achá-la de novo
// depois de mudar o dia ou o bloco. A ordem fica em `routineOrder`.
function routineMixedSort(a, b) {
  const pos = (e) => (Number.isFinite(e.task.routineOrder) ? e.task.routineOrder : Infinity);
  return Number(a.task.done) - Number(b.task.done) || (pos(a) - pos(b) || 0) || (a.task.time || "99:99").localeCompare(b.task.time || "99:99");
}
// Tudo o que está no bloco `slot` do dia `iso`, na ordem da tela.
function routineEntriesIn(iso, slot) {
  const isToday = iso === today();
  return tasks.filter((t) => (isToday ? isTodayTask(t) || routineDoneToday(t) : weekPlanTaskDay(t) === iso) && resolveTaskSlot(t, iso) === slot)
    .map((task) => ({ task })).sort(routineMixedSort);
}
// Põe a tarefa `ref` antes/depois de `targetRef` (sem alvo: no fim das que
// faltam) e numera o bloco de novo.
function renumberRoutineEntries(iso, slot, ref, targetRef, after) {
  const all = routineEntriesIn(iso, slot);
  const dragged = all.find((e) => "t:" + e.task.id === ref);
  if (!dragged) return;
  const scope = all.filter((e) => e !== dragged);
  const target = targetRef ? scope.findIndex((e) => "t:" + e.task.id === targetRef) : -1;
  const at = target >= 0 ? target + (after ? 1 : 0) : scope.filter((e) => !e.task.done).length;
  scope.splice(at, 0, dragged);
  scope.forEach((e, i) => { e.task.routineOrder = i + 1; });
}

function routinePerfumeHtml(iso) {
  if (!beautyState.perfumes.length) return "";
  const worn = beautyState.perfumes.find((p) => p.wears.includes(iso));
  if (worn) return `<p class="rt-extra">🌸 Perfume de hoje: <b>${escapeHtml(worn.name)}</b></p>`;
  const suggestion = perfumeSuggestions();
  const pick = suggestion.list[0];
  if (!pick) return "";
  return `<p class="rt-extra">🌸 Perfume: <b>${escapeHtml(pick.name)}</b> · dia de ${escapeHtml(suggestion.band.label)}
    <button type="button" class="rt-mini" data-rt-perfume="${escapeHtml(pick.id)}">Usei hoje</button></p>`;
}

function routineStudyPanel() {
  const panel = document.createElement("section");
  panel.className = "rt-study";
  panel.setAttribute("aria-label", "Estudo de hoje");
  panel.innerHTML = `
    <header class="rt-head">
      <span class="rt-dot" aria-hidden="true">✎</span>
      <div class="rt-title"><h3>Estudo de hoje</h3><small>Blocos da sua biblioteca de estudos</small></div>
    </header>
    <div class="rt-study-body"></div>
    <footer class="rt-study-foot"><span></span><button type="button" class="rt-mini" data-rt-studies>Abrir Estudos ›</button></footer>`;
  const body = panel.querySelector(".rt-study-body");
  body.insertAdjacentHTML("beforeend", bibRoutineHtml());
  if (!body.children.length) body.innerHTML = `<p class="rt-empty">Nada de estudo marcado para hoje.</p>`;
  return panel;
}

function routineLoosePanel(list, blocks) {
  const panel = document.createElement("section");
  panel.className = "rt-loose";
  panel.innerHTML = `
    <header><h3>Para encaixar</h3><small>Tarefas livres, sem momento certo no dia. Um toque manda para um bloco.</small></header>
    <div class="rt-loose-list"></div>`;
  const box = panel.querySelector(".rt-loose-list");
  if (!list.length) box.innerHTML = `<p class="rt-empty">Tudo no seu lugar.</p>`;
  list.forEach((t) => {
    const row = document.createElement("div");
    row.className = "rt-loose-item";
    row.appendChild(buildTaskNode(t));
    if (!t.done) {
      row.insertAdjacentHTML("beforeend", `<div class="rt-chips">${blocks.map((b) =>
        `<button type="button" class="rt-${b.id}" data-rt-move="${escapeHtml(t.id)}" data-rt-to="${b.id}" aria-label="Mover para ${escapeHtml(b.name)}">${escapeHtml(b.short)}</button>`).join("")}</div>`);
    }
    box.appendChild(row);
  });
  return panel;
}

// ---- Arrastar para mudar a ordem ----
// Tarefa solta sobre outra tarefa: entra antes/depois dela (no bloco dela, se
// vier de outro). Solta no espaço vazio de um bloco (ou em Para encaixar): vai
// para o fim dele. A ordem fica em `routineOrder`, numerada de novo no bloco
// junto com o estudo marcado nele (ver renumberRoutineEntries).
function reorderRoutineTask(draggedId, targetId, after, toSlot) {
  const iso = today();
  const dragged = tasks.find((t) => t.id === draggedId);
  const target = targetId ? tasks.find((t) => t.id === targetId) : null;
  if (!dragged || (targetId && !target) || dragged === target) return;
  const slot = target ? resolveTaskSlot(target, iso) : toSlot;
  if (!slot) return;
  const moved = resolveTaskSlot(dragged, iso) !== slot;
  if (moved) dragged.slot = slot;
  renumberRoutineEntries(iso, slot, "t:" + draggedId, target ? "t:" + targetId : null, after);
  save();
  render();
  if (moved) {
    const block = routineBlocksFor(iso).find((b) => b.id === slot);
    showToast(`"${dragged.title}" foi para ${block ? block.name : "Para encaixar"}`);
  }
}

// Passos de beleza: só mudam de ordem dentro do mesmo período (manhã/noite);
// a ordem é a mesma da lista em Beleza.
function reorderRoutineStep(draggedId, targetId, after) {
  const dragged = beautyState.steps.find((s) => s.id === draggedId);
  const target = beautyState.steps.find((s) => s.id === targetId);
  if (!dragged || !target || dragged === target || dragged.period !== target.period) return;
  const rest = beautyState.steps.filter((s) => s !== dragged);
  rest.splice(rest.indexOf(target) + (after ? 1 : 0), 0, dragged);
  beautyState.steps = rest;
  saveBeauty();
  render();
}

// Área de soltar (bloco ou Para encaixar) sob um elemento, para a tarefa.
function routineDropZone(el) {
  const zone = el && el.closest && el.closest(".rt-block, .rt-loose");
  if (!zone) return null;
  return { el: zone, slot: zone.classList.contains("rt-loose") ? "livre" : zone.dataset.block };
}
function clearRoutineDropMarks() {
  $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
  $$("[data-rt-steprow].drop-before, [data-rt-steprow].drop-after").forEach((n) => n.classList.remove("drop-before", "drop-after"));
}
function markRoutineStepDrop(row, clientY) {
  clearRoutineDropMarks();
  const rect = row.getBoundingClientRect();
  const after = clientY - rect.top > rect.height / 2;
  row.classList.add(after ? "drop-after" : "drop-before");
  return after;
}
function routineStepRowUnder(el, draggedId) {
  const row = el && el.closest && el.closest("[data-rt-steprow]");
  if (!row || row.dataset.rtSteprow === draggedId) return null;
  const from = beautyState.steps.find((s) => s.id === draggedId);
  const to = beautyState.steps.find((s) => s.id === row.dataset.rtSteprow);
  return from && to && from.period === to.period ? row : null;
}

let routineStepDragId = null;

function initRoutineDrag(list) {
  // Tarefas: o soltar sobre outra tarefa é tratado em buildTaskNode; aqui só o
  // espaço vazio dos blocos.
  list.addEventListener("dragover", (event) => {
    if (!routineUsesLayout()) return;
    if (routineStepDragId) {
      const row = routineStepRowUnder(event.target, routineStepDragId);
      if (!row) return;
      event.preventDefault();
      markRoutineStepDrop(row, event.clientY);
      return;
    }
    if (!listDragTaskId) return;
    if (event.target.closest(".task-item")) {
      $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
      return;
    }
    const zone = routineDropZone(event.target);
    if (!zone) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    clearRoutineDropMarks();
    zone.el.classList.add("rt-drop-zone");
  });
  list.addEventListener("dragleave", (event) => {
    if (!list.contains(event.relatedTarget)) clearRoutineDropMarks();
  });
  list.addEventListener("drop", (event) => {
    if (!routineUsesLayout()) return;
    if (routineStepDragId) {
      const row = routineStepRowUnder(event.target, routineStepDragId);
      const after = row && row.classList.contains("drop-after");
      clearRoutineDropMarks();
      if (!row) return;
      event.preventDefault();
      reorderRoutineStep(routineStepDragId, row.dataset.rtSteprow, after);
      return;
    }
    if (event.target.closest(".task-item")) return;
    const zone = routineDropZone(event.target);
    clearRoutineDropMarks();
    const id = listDragTaskId || event.dataTransfer.getData("text/plain");
    if (!zone || !id) return;
    event.preventDefault();
    reorderRoutineTask(id, null, false, zone.slot);
  });

  // Passos de beleza: mouse (arrastar nativo) e toque.
  list.addEventListener("dragstart", (event) => {
    const row = event.target.closest && event.target.closest("[data-rt-steprow]");
    if (!row) return;
    routineStepDragId = row.dataset.rtSteprow;
    row.classList.add("dragging");
    event.dataTransfer.setData("application/x-ritmo-step", routineStepDragId);
    event.dataTransfer.effectAllowed = "move";
  });
  list.addEventListener("dragend", (event) => {
    const row = event.target.closest && event.target.closest("[data-rt-steprow]");
    if (row) row.classList.remove("dragging");
    routineStepDragId = null;
    clearRoutineDropMarks();
  });

  let touch = null;
  list.addEventListener("touchstart", (event) => {
    const row = event.touches.length === 1 && event.target.closest("[data-rt-steprow]");
    touch = row ? { row, id: row.dataset.rtSteprow, x: event.touches[0].clientX, y: event.touches[0].clientY, dragging: false, ghost: null, target: null } : null;
  }, { passive: true });
  list.addEventListener("touchmove", (event) => {
    if (!touch || event.touches.length !== 1) return;
    const p = event.touches[0];
    if (!touch.dragging) {
      if (Math.abs(p.clientX - touch.x) < 12 && Math.abs(p.clientY - touch.y) < 12) return;
      touch.dragging = true;
      touch.row.classList.add("dragging");
      touch.ghost = document.createElement("div");
      touch.ghost.className = "touch-drag-ghost";
      touch.ghost.textContent = touch.row.textContent.trim();
      document.body.appendChild(touch.ghost);
    }
    touch.ghost.style.left = p.clientX + "px";
    touch.ghost.style.top = p.clientY + "px";
    const row = routineStepRowUnder(document.elementFromPoint(p.clientX, p.clientY), touch.id);
    touch.target = row ? { row, after: markRoutineStepDrop(row, p.clientY) } : null;
    if (!row) clearRoutineDropMarks();
  }, { passive: true });
  const endTouch = (commit) => {
    if (!touch) return;
    const t = touch;
    touch = null;
    if (!t.dragging) return;
    t.row.classList.remove("dragging");
    t.ghost?.remove();
    clearRoutineDropMarks();
    if (commit && t.target) reorderRoutineStep(t.id, t.target.row.dataset.rtSteprow, t.target.after);
  };
  list.addEventListener("touchend", () => endTouch(true));
  list.addEventListener("touchcancel", () => endTouch(false));
}

function initRoutineToday() {
  $("#anpdDialog")?.addEventListener("click", (event) => {
    if (!event.target.closest("[data-rt-config-reset]")) return;
    userPreferences.routineBlocks = {};
    savePreferences();
    appCloseDialog();
    render();
    showToast("Blocos do dia de volta ao padrão");
  });
  const list = $("#taskList");
  if (!list) return;
  initRoutineDrag(list);
  initWeekPlan(list);
  list.addEventListener("change", (event) => {
    const el = event.target;
    if (!el.dataset || !el.dataset.rtStep) return;
    const iso = today();
    const done = new Set(beautyDoneIds(iso));
    if (el.checked) done.add(el.dataset.rtStep); else done.delete(el.dataset.rtStep);
    beautyState.routineLog[iso] = [...done];
    saveBeauty();
    updateBeautyNavCount();
    if (el.checked && ["am", "pm"].some((p) => beautyPeriodComplete(p, iso) && beautyStepsFor(p, new Date()).some((s) => s.id === el.dataset.rtStep))) {
      showToast("Rotina completa ✨");
    }
    render();
  });
  list.addEventListener("click", (event) => {
    const move = event.target.closest("[data-rt-move]");
    if (move) {
      const task = tasks.find((t) => t.id === move.dataset.rtMove);
      if (!task) return;
      task.slot = move.dataset.rtTo;
      save();
      render();
      const block = routineBlocksFor(today()).find((b) => b.id === task.slot);
      showToast(`"${task.title}" foi para ${block ? block.name : "o bloco"}`);
      return;
    }
    if (event.target.closest("[data-rt-config]")) { openRoutineBlocksDialog(); return; }
    const add = event.target.closest("[data-rt-add]");
    if (add) { openTaskModal(null, { slot: add.dataset.rtAdd }); return; }
    const perfume = event.target.closest("[data-rt-perfume]");
    if (perfume) {
      const p = beautyState.perfumes.find((x) => x.id === perfume.dataset.rtPerfume);
      if (!p) return;
      if (!p.wears.includes(today())) p.wears = [...p.wears, today()].sort();
      saveBeauty();
      showToast(`Marcado: ${p.name} hoje`);
      render();
      return;
    }
    if (event.target.closest("[data-rt-studies]")) {
      currentView = "studies";
      render();
    }
  });
}

// ---- "Onde entra no seu dia?" no modal de tarefa ----
let taskSlotTouched = false;
let taskSlotChoice = "";

function paintTaskSlotPicker() {
  const box = $("#taskSlotOptions");
  if (!box) return;
  const date = $("#taskDate").value || today();
  const blocks = routineBlocksFor(date);
  const suggestion = suggestTaskSlot({ time: $("#taskTime").value, date });
  const options = blocks.map((b) => b.id).concat("livre");
  if (!taskSlotTouched || !options.includes(taskSlotChoice)) taskSlotChoice = suggestion.id;
  box.innerHTML = blocks.map((b) => ({ id: b.id, name: b.short, icon: b.icon, range: routineBlockRange(b) }))
    .concat([{ id: "livre", name: "Livre", icon: "◌", range: "Para encaixar" }])
    .map((o) => `
      <label class="slot-option rt-${o.id}">
        <input type="radio" name="taskSlot" value="${o.id}" ${o.id === taskSlotChoice ? "checked" : ""}>
        <span><i aria-hidden="true">${o.icon}</i>${escapeHtml(o.name)}<small>${escapeHtml(o.range)}</small></span>
      </label>`).join("");
  const block = blocks.find((b) => b.id === taskSlotChoice);
  const repeat = REPEAT_ROUTINE_TEXT[$("#taskRepeat").value];
  const text = block
    ? `Entra no bloco <b>${escapeHtml(block.name)}</b>${block.untimed ? "" : ` (${escapeHtml(routineBlockRange(block))})`}${repeat ? ` e passa a fazer parte dessa rotina ${repeat}` : ""}.`
    : `Fica em <b>Para encaixar</b>, sem momento certo. Quando quiser, um toque manda para um bloco.`;
  const why = !taskSlotTouched && suggestion.why ? `<span class="slot-why">✦ Sugerido ${escapeHtml(suggestion.why)}.</span> ` : "";
  $("#taskSlotHint").innerHTML = why + text;
}
function resetTaskSlotPicker(task, preset) {
  taskSlotTouched = Boolean((task && task.slot) || (preset && preset.slot));
  taskSlotChoice = routineSlotId((preset && preset.slot) || (task && task.slot) || "");
  paintTaskSlotPicker();
}
// Valor gravado na tarefa: automático enquanto a pessoa não escolher.
function taskSlotValue() {
  return taskSlotTouched ? taskSlotChoice : "";
}
function initTaskSlotPicker() {
  $("#taskSlotOptions")?.addEventListener("change", (event) => {
    if (event.target.name !== "taskSlot") return;
    taskSlotChoice = event.target.value;
    taskSlotTouched = true;
    paintTaskSlotPicker();
  });
  ["#taskDate", "#taskTime", "#taskBucket", "#taskRepeat"].forEach((sel) => {
    $(sel)?.addEventListener("input", paintTaskSlotPicker);
    $(sel)?.addEventListener("change", paintTaskSlotPicker);
  });
}
// ===== Esta semana: planejar os próximos dias pela rotina =====
// A tela "Esta semana" mostra amanhã e os 6 dias seguintes, cada um com os
// blocos da rotina (os mesmos da tela Hoje). Em cada dia aparecem as tarefas
// marcadas, as repetidas que ainda vão nascer (só para ver), os passos de
// beleza e o estudo/revisões. Em cima, o termômetro de cada dia e a bandeja
// "Para planejar" (tarefas sem data e atrasadas). Arrastar uma tarefa para um
// bloco de um dia grava a data e o bloco; de volta para a bandeja, tira a data.
// Soltar sobre outra tarefa (ou estudo) do bloco muda a ordem.
const WEEK_PLAN_DAYS = 7;
// Listas que só dizem "quando": ao ganhar uma data viram "Esta Semana" (a data
// passa a mandar); as listas da pessoa (Trabalho, Casa…) ficam como estão.
const WEEK_PLAN_TIME_BUCKETS = ["Hoje", "Amanhã", "Depois de Amanhã"];
let weekPlanTrayFilter = "";

function weekPlanUsesLayout() {
  return currentView === "week" && currentFilter === "all";
}
function weekPlanDays() {
  return Array.from({ length: WEEK_PLAN_DAYS }, (_, i) => inDays(i + 1));
}

// Dia em que a tarefa aparece no plano ("" = bandeja, null = fora do plano).
// "Amanhã"/"Depois de Amanhã" sem data contam como esses dias.
function weekPlanTaskDay(task) {
  if (task.done) return null;
  if (task.date) {
    if (task.date < today()) return "";
    return task.date > today() ? task.date : null;
  }
  if (task.bucket === "Amanhã") return inDays(1);
  if (task.bucket === "Depois de Amanhã") return inDays(2);
  return task.bucket === "Hoje" || task.bucket === "Feito!" ? null : "";
}

// Ocorrências futuras de tarefas repetidas (a próxima só nasce ao concluir a
// atual), para a semana mostrar a rotina completa.
function weekPlanRepeats(days) {
  const first = days[0];
  const last = days[days.length - 1];
  const out = [];
  tasks.forEach((task) => {
    if (task.done || !task.date || !["daily", "weekly", "monthly"].includes(task.repeat)) return;
    let d = task.date;
    for (let guard = 0; guard < 400; guard++) {
      d = nextRecurrenceDate(d, task.repeat);
      if (!d || d > last) break;
      if (d >= first) out.push({ task, date: d });
    }
  });
  return out;
}

function weekPlanLoadLabel(n) {
  if (!n) return "livre";
  if (n <= 3) return "leve";
  if (n <= 6) return "equilibrado";
  return "cheio";
}

// Tudo o que cada dia tem, por bloco ("livre" = Qualquer hora). Usado pela tela
// e pelos números. Cada bloco guarda as tarefas (`{ task }`), já na ordem.
function weekPlanData() {
  const days = weekPlanDays();
  const plan = new Map(days.map((iso) => [iso, {
    iso,
    blocks: routineBlocksFor(iso),
    bySlot: new Map([["livre", []]].concat(routineBlocksFor(iso).map((b) => [b.id, []]))),
    repeats: new Map()
  }]));
  const tray = [];
  tasks.forEach((task) => {
    const day = weekPlanTaskDay(task);
    if (day === "") tray.push(task);
    else if (day && plan.has(day)) plan.get(day).bySlot.get(resolveTaskSlot(task, day)).push({ task });
  });
  weekPlanRepeats(days).forEach(({ task, date }) => {
    const slot = resolveTaskSlot(task, date);
    const day = plan.get(date);
    if (!day.repeats.has(slot)) day.repeats.set(slot, []);
    day.repeats.get(slot).push(task);
  });
  plan.forEach((day) => {
    day.bySlot.forEach((list) => list.sort(routineMixedSort));
    day.load = [...day.bySlot.values()].reduce((n, l) => n + l.length, 0)
      + [...day.repeats.values()].reduce((n, l) => n + l.length, 0);
  });
  tray.sort((a, b) => Number(Boolean(b.date)) - Number(Boolean(a.date)) || (a.date || "").localeCompare(b.date || "") || (a.createdAt || 0) - (b.createdAt || 0));
  return { days, plan, tray };
}

function weekPlanDayName(iso) {
  if (iso === inDays(1)) return "Amanhã";
  return new Intl.DateTimeFormat("pt-BR", { weekday: "long" }).format(dateOfIsoSafe(iso)).replace("-feira", "");
}
// "qua 30": dia da semana curto e o número do dia.
function weekPlanMeterName(iso) {
  const d = dateOfIsoSafe(iso);
  return new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(d).replace(".", "") + " " + d.getDate();
}
function weekPlanDayDate(iso) {
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" }).format(dateOfIsoSafe(iso)).replace(".", "");
}

function weekPlanTaskHtml(task) {
  const list = task.bucket && !["Esta Semana", "Caixa de entrada", ...WEEK_PLAN_TIME_BUCKETS].includes(task.bucket) ? task.bucket : "";
  const late = task.date && task.date < today() ? `<small class="wp-late">atrasada · ${escapeHtml(formatDate(task.date))}</small>` : "";
  return `<div class="wp-task${task.priority === "high" ? " is-high" : ""}" draggable="true" data-wp-task="${escapeHtml(task.id)}">
    <button type="button" class="wp-check" data-wp-check="${escapeHtml(task.id)}" aria-label="Concluir tarefa"></button>
    <button type="button" class="wp-name" data-wp-open="${escapeHtml(task.id)}">${task.time ? `<span class="sp-time">${escapeHtml(task.time)}</span>` : ""}${escapeHtml(task.title)}</button>
    ${list ? `<small>${escapeHtml(list)}</small>` : ""}${late}
  </div>`;
}

// Um bloco do dia. Vazio, vira uma linha só ("livre"), para o dia ficar curto.
function weekPlanBlockHtml(iso, id, icon, name, entries, repeats, extra = "") {
  const n = entries.length + repeats.length + (extra ? 1 : 0);
  const rows = entries.map((e) => weekPlanTaskHtml(e.task)).join("");
  const reps = repeats.length ? `<p class="wp-reps" title="Repetidas: a de cada dia nasce quando você conclui a anterior">↻ ${repeats.map((t) => escapeHtml((t.time ? t.time + " " : "") + t.title)).join(" · ")}</p>` : "";
  return `<div class="wp-block rt-${id}${n ? "" : " is-empty"}" data-wp-zone="${iso}|${id}">
    <div class="wp-block-head"><span aria-hidden="true">${icon}</span> <b>${escapeHtml(name)}</b><span class="wp-block-n">${n ? n : "livre"}</span></div>
    ${rows}${extra}${reps}
  </div>`;
}

function renderWeekPlan(container) {
  const { days, plan, tray } = weekPlanData();
  const max = Math.max(7, ...days.map((iso) => plan.get(iso).load));
  const root = document.createElement("div");
  root.className = "wp";

  // Termômetro: um olhar para achar os dias com espaço.
  root.insertAdjacentHTML("beforeend", `<nav class="wp-meter" aria-label="Quanto cada dia está cheio">${days.map((iso) => {
    const day = plan.get(iso);
    const label = weekPlanLoadLabel(day.load);
    return `<button type="button" class="wp-meter-day is-${label}" data-wp-jump="${iso}" aria-label="${escapeHtml(weekPlanDayName(iso))}: ${plural(day.load, "item", "itens")}, ${label}">
      <span class="wp-meter-name">${escapeHtml(weekPlanMeterName(iso))}</span>
      <span class="wp-meter-bar"><i style="height:${Math.round((day.load / max) * 100)}%"></i></span>
      <b>${day.load}</b><small>${label}</small>
    </button>`;
  }).join("")}</nav>`);

  // Bandeja: o que ainda não tem dia.
  const lists = [...new Set(tray.map((t) => (t.date ? "Atrasadas" : t.bucket)))];
  if (weekPlanTrayFilter && !lists.includes(weekPlanTrayFilter)) weekPlanTrayFilter = "";
  const shown = tray.filter((t) => !weekPlanTrayFilter || (t.date ? "Atrasadas" : t.bucket) === weekPlanTrayFilter);
  root.insertAdjacentHTML("beforeend", `
    <section class="wp-tray" data-wp-zone="tray">
      <header><h3>Para planejar <span class="wp-tray-count">${tray.length}</span></h3><small>Sem dia ainda. Arraste para um dia.</small></header>
      ${lists.length > 1 ? `<div class="wp-filters">${["", ...lists].map((name) => `<button type="button" class="${name === weekPlanTrayFilter ? "active" : ""}" data-wp-filter="${escapeHtml(name)}">${escapeHtml(name || "Todas")}</button>`).join("")}</div>` : ""}
      <div class="wp-tray-list">${shown.length ? shown.map((t) => weekPlanTaskHtml(t)).join("") : `<p class="rt-empty">Nada esperando um dia. 👌</p>`}</div>
    </section>`);

  const grid = document.createElement("div");
  grid.className = "wp-days";
  days.forEach((iso) => {
    const day = plan.get(iso);
    const weekend = routineIsWeekend(iso);
    const label = weekPlanLoadLabel(day.load);
    grid.insertAdjacentHTML("beforeend", `
      <section class="wp-day is-${label}${weekend ? " is-weekend" : ""}" id="wp-${iso}" data-wp-day="${iso}">
        <header class="wp-day-head">
          <div class="wp-day-title"><h3>${escapeHtml(weekPlanDayName(iso))}</h3><small>${escapeHtml(weekPlanDayDate(iso))}</small></div>
          <span class="wp-load">${label}</span>
          <button type="button" class="wp-add" data-wp-add="${iso}" aria-label="Nova tarefa para ${escapeHtml(weekPlanDayName(iso))}" title="Nova tarefa neste dia">+</button>
        </header>
        ${day.blocks.map((b) => weekPlanBlockHtml(iso, b.id, b.icon, b.short, day.bySlot.get(b.id), day.repeats.get(b.id) || [])).join("")}
        ${weekPlanBlockHtml(iso, "livre", "◌", "Qualquer hora", day.bySlot.get("livre"), day.repeats.get("livre") || [])}
      </section>`);
  });
  root.appendChild(grid);
  container.appendChild(root);
}

// Soltar a tarefa: num bloco de um dia (data + bloco) ou na bandeja (sem data).
function planTaskTo(taskId, zone) {
  if (zone === "tray") {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || (!task.date && !WEEK_PLAN_TIME_BUCKETS.includes(task.bucket))) return;
    task.date = "";
    task.slot = "";
    task.routineOrder = undefined;
    if (WEEK_PLAN_TIME_BUCKETS.includes(task.bucket)) task.bucket = "Esta Semana";
    save();
    render();
    showToast(`"${task.title}" voltou para Para planejar`);
    return;
  }
  placeInWeekPlan("t:" + taskId, zone);
}

// Soltar no plano uma tarefa (`ref` "t:id") no bloco `zone` ("dia|bloco").
// Sobre outra tarefa (`targetRef`), entra antes/depois dela; no espaço vazio do
// bloco, vai para o fim. A ordem vale para o bloco daquele dia e continua
// quando o dia vira Hoje.
function placeInWeekPlan(ref, zone, targetRef = null, after = false) {
  const [iso, slot] = String(zone || "").split("|");
  if (!iso || !slot || ref === targetRef || !ref.startsWith("t:")) return;
  const task = tasks.find((t) => t.id === ref.slice(2));
  if (!task) return;
  const moved = weekPlanTaskDay(task) !== iso || resolveTaskSlot(task, iso) !== slot;
  if (moved) {
    task.date = iso;
    if (WEEK_PLAN_TIME_BUCKETS.includes(task.bucket)) task.bucket = "Esta Semana";
    // Guarda o bloco só quando a sugestão automática não daria o mesmo.
    task.slot = "";
    if (resolveTaskSlot(task, iso) !== slot) task.slot = slot;
  }
  if (!moved && !targetRef) return;
  renumberRoutineEntries(iso, slot, ref, targetRef, after);
  save();
  render();
  if (moved) {
    const block = routineBlocksFor(iso).find((b) => b.id === slot);
    showToast(`"${task.title}" → ${weekPlanDayName(iso)}, ${block ? block.short : "qualquer hora"}`);
  }
}

function initWeekPlan(list) {
  // O que está sendo arrastado: "t:id" (tarefa).
  let dragRef = null;
  const ROW = "[data-wp-task]";
  const rowRef = (row) => "t:" + row.dataset.wpTask;
  const zoneOf = (el) => (el && el.closest ? el.closest("[data-wp-zone]") : null);
  const clearMarks = () => {
    $$(".wp-drop").forEach((n) => n.classList.remove("wp-drop"));
    $$(".wp .drop-before, .wp .drop-after").forEach((n) => n.classList.remove("drop-before", "drop-after"));
  };
  // Onde a entrada cairia: o bloco (ou a bandeja, só para tarefas) e, sobre
  // outra entrada do bloco, antes ou depois dela (pela metade da linha).
  const dropAt = (el, clientY, ref) => {
    const zone = zoneOf(el);
    if (!zone) return null;
    const tray = zone.dataset.wpZone === "tray";
    if (tray && !ref.startsWith("t:")) return null;
    const row = !tray && el.closest(ROW);
    if (!row || rowRef(row) === ref) return { zone, row: null, after: false };
    const rect = row.getBoundingClientRect();
    return { zone, row, after: clientY - rect.top > rect.height / 2 };
  };
  const mark = (d) => {
    clearMarks();
    if (!d) return;
    d.zone.classList.add("wp-drop");
    if (d.row) d.row.classList.add(d.after ? "drop-after" : "drop-before");
  };
  const commit = (ref, d) => {
    if (!d) return;
    const zone = d.zone.dataset.wpZone;
    if (zone === "tray") planTaskTo(ref.slice(2), "tray");
    else placeInWeekPlan(ref, zone, d.row ? rowRef(d.row) : null, d.after);
  };

  list.addEventListener("click", (event) => {
    if (!weekPlanUsesLayout()) return;
    const check = event.target.closest("[data-wp-check]");
    if (check) { toggleTask(check.dataset.wpCheck); return; }
    const open = event.target.closest("[data-wp-open]");
    if (open) { const task = tasks.find((t) => t.id === open.dataset.wpOpen); if (task) openTaskModal(task); return; }
    const add = event.target.closest("[data-wp-add]");
    if (add) { openTaskModal(null, { date: add.dataset.wpAdd }); return; }
    const filter = event.target.closest("[data-wp-filter]");
    if (filter) { weekPlanTrayFilter = filter.dataset.wpFilter; render(); return; }
    const jump = event.target.closest("[data-wp-jump]");
    if (jump) document.getElementById("wp-" + jump.dataset.wpJump)?.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  list.addEventListener("dragstart", (event) => {
    const row = event.target.closest && event.target.closest(ROW);
    if (!row || !weekPlanUsesLayout()) return;
    dragRef = rowRef(row);
    row.classList.add("dragging");
    event.dataTransfer.setData("application/x-ritmo-plan", dragRef);
    event.dataTransfer.effectAllowed = "move";
  });
  list.addEventListener("dragover", (event) => {
    if (!dragRef) return;
    const d = dropAt(event.target, event.clientY, dragRef);
    if (!d) { clearMarks(); return; }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    mark(d);
  });
  list.addEventListener("drop", (event) => {
    if (!dragRef) return;
    const d = dropAt(event.target, event.clientY, dragRef);
    const ref = dragRef;
    dragRef = null;
    clearMarks();
    if (!d) return;
    event.preventDefault();
    commit(ref, d);
  });
  list.addEventListener("dragend", () => {
    $$(".wp .dragging").forEach((n) => n.classList.remove("dragging"));
    dragRef = null;
    clearMarks();
  });

  // Toque (celular/tablet).
  let touch = null;
  list.addEventListener("touchstart", (event) => {
    const row = weekPlanUsesLayout() && event.touches.length === 1 && event.target.closest(ROW);
    touch = row ? { row, ref: rowRef(row), x: event.touches[0].clientX, y: event.touches[0].clientY, dragging: false, ghost: null, drop: null } : null;
  }, { passive: true });
  list.addEventListener("touchmove", (event) => {
    if (!touch || event.touches.length !== 1) return;
    const p = event.touches[0];
    if (!touch.dragging) {
      if (Math.abs(p.clientX - touch.x) < 12 && Math.abs(p.clientY - touch.y) < 12) return;
      touch.dragging = true;
      touch.row.classList.add("dragging");
      touch.ghost = document.createElement("div");
      touch.ghost.className = "touch-drag-ghost";
      touch.ghost.textContent = (touch.row.querySelector(".wp-name, .sp-title") || touch.row).textContent.trim();
      document.body.appendChild(touch.ghost);
    }
    touch.ghost.style.left = p.clientX + "px";
    touch.ghost.style.top = p.clientY + "px";
    touch.drop = dropAt(document.elementFromPoint(p.clientX, p.clientY), p.clientY, touch.ref);
    mark(touch.drop);
  }, { passive: true });
  const endTouch = (ok) => {
    if (!touch) return;
    const t = touch;
    touch = null;
    if (!t.dragging) return;
    t.row.classList.remove("dragging");
    t.ghost?.remove();
    clearMarks();
    if (ok) commit(t.ref, t.drop);
  };
  list.addEventListener("touchend", () => endTouch(true));
  list.addEventListener("touchcancel", () => endTouch(false));
}

function formatFullDate(isoStr) {
  if (!isoStr) return "";
  const parts = isoStr.split("-").map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" }).format(d);
}

function formatDate(value) {
  if (!value) return "";
  if (value === today()) return "Hoje";
  if (value === inDays(1)) return "Amanhã";
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" }).format(new Date(value + "T12:00:00"));
}

function formatRepeat(value) {
  return ({ daily: "Repete diariamente", weekly: "Repete semanalmente", monthly: "Repete mensalmente" })[value] || "";
}

// Quando a tarefa tem uma data explícita (ex.: agendada pelo calendário),
// a data manda — mesmo que o campo "bucket" ainda diga "Hoje" por padrão.
function isTodayTask(task) {
  if (task.done) return false;
  if (task.date) return task.date === today();
  return task.bucket === "Hoje";
}

// ---- Atrasadas em Hoje ----
// Tarefa com data que passou sem ser feita não muda de dia sozinha: aparece
// no topo de Hoje, em "Atrasadas", até ser feita ou trazida para hoje (ou
// mandada para outro dia no "Fechar o dia"). Respeita o filtro "Alta
// prioridade" da tela; a lista completa (revisão da semana, avisos) é
// overdueTasks(), em 22-preferencias-resumos.js.
function overdueTasksInView() {
  return overdueTasks().filter((t) => currentFilter !== "high" || t.priority === "high");
}
function bringTasksToToday(ids) {
  const now = today();
  let moved = 0;
  tasks.forEach((t) => {
    if (!ids.includes(t.id) || t.done || !t.date || t.date >= now) return;
    t.date = now;
    moved++;
  });
  if (!moved) return 0;
  save();
  render();
  showToast(moved === 1 ? "Tarefa trazida para hoje." : `${moved} tarefas trazidas para hoje.`);
  return moved;
}
function renderOverdueTasks(container) {
  if (currentView !== "today" || currentFilter === "done") return;
  const list = overdueTasksInView();
  if (!list.length) return;
  const section = document.createElement("div");
  section.className = "day-studies-block overdue-block";
  section.innerHTML = `<div class="day-studies-head"><span aria-hidden="true">⏰</span> <strong>Atrasadas</strong><span class="overdue-count">${list.length}</span>
    ${list.length > 1 ? `<button type="button" class="day-reviews-link overdue-all">Trazer todas para hoje</button>` : ""}</div>`;
  section.querySelector(".overdue-all")?.addEventListener("click", () => bringTasksToToday(list.map((t) => t.id)));
  list.forEach((task) => {
    const node = buildTaskNode(task);
    const item = node.querySelector(".task-item");
    item.classList.add("is-overdue");
    const bring = document.createElement("button");
    bring.type = "button";
    bring.className = "overdue-bring";
    bring.textContent = `Atrasada desde ${formatDate(task.date)} · Trazer para hoje`;
    bring.addEventListener("click", () => bringTasksToToday([task.id]));
    (item.querySelector(".task-main") || item).appendChild(bring);
    section.appendChild(node);
  });
  container.appendChild(section);
}

function isThisWeekTask(task) {
  if (task.done) return false;
  const endOfWeek = inDays(6);
  if (task.date) return task.date >= today() && task.date <= endOfWeek;
  return ["Hoje", "Amanhã", "Depois de Amanhã", "Esta Semana"].includes(task.bucket);
}

function sortTasks(items) {
  const order = getBucketOrder();
  return items.sort((a, b) => {
    const doneSort = Number(a.done) - Number(b.done);
    if (doneSort) return doneSort;
    const aBucket = order.indexOf(a.bucket);
    const bBucket = order.indexOf(b.bucket);
    const bucketSort = (aBucket < 0 ? 90 : aBucket) - (bBucket < 0 ? 90 : bBucket);
    if (bucketSort) return bucketSort;
    if (a.bucket === b.bucket) {
      const oa = Number.isFinite(a.order) ? a.order : Infinity;
      const ob = Number.isFinite(b.order) ? b.order : Infinity;
      if (oa !== ob) return oa - ob;
    }
    return (a.date || "9999-12-31").localeCompare(b.date || "9999-12-31");
  });
}

function viewTasks() {
  let list = [...tasks];
  if (currentView === "today") list = list.filter((task) => isTodayTask(task) || (currentFilter === "done" && task.done && (task.lastBucket === "Hoje" || task.bucket === "Hoje")));
  else if (currentView === "week") list = list.filter((task) => isThisWeekTask(task) || (currentFilter === "done" && task.done));
  else if (currentView === "calendar") list = list.filter((task) => task.date === calSelectedDate);
  
  if (currentFilter === "high") list = list.filter((task) => task.priority === "high" && !task.done);
  if (currentFilter === "done") list = list.filter((task) => task.done);
  return sortTasks(list);
}

function updateLabels() {
  const labels = {
    today: ["Seu foco de hoje", "Hoje", "O que merece sua atenção agora."],
    week: ["Planejar os próximos dias", "Próximos 7 dias", "Veja como está a rotina de cada dia e arraste as tarefas para onde houver espaço."],
    calendar: ["Seu calendário", "Tarefas de " + (calSelectedDate === today() ? "Hoje" : formatFullDate(calSelectedDate)), "Clique em um dia do calendário para ver ou planejar tarefas."],
    finance: ["Suas finanças", "Finanças", "Controle seus gastos e acompanhe seus aportes."],
    studies: ["Seus estudos", "Estudos", "Biblioteca, blocos da semana, registros e revisões."],
    beauty: ["Seus cuidados", "Beleza", "Rotina de skin care, armário de produtos e perfumes."],
    vault: ["Seu cofre", "Senhas", "Cifradas no seu aparelho: só a senha mestra abre."]
  };

  const [title, listTitle, subtitle] = labels[currentView] || labels.today;
  $("#pageTitle").textContent = title;
  const art = $("#areaArt");
  if (art) {
    const key = { today: "hoje", week: "proximos", calendar: "calendario", finance: "financas", studies: "estudos", beauty: "beleza", vault: "senhas" }[currentView] || "hoje";
    const src = "img/area-" + key + ".svg";
    if (art.getAttribute("src") !== src) art.setAttribute("src", src);
  }
  const pageSub = $("#pageSub");
  if (pageSub) pageSub.hidden = currentView !== "today";
  $("#listTitle").textContent = listTitle;
  $("#listSubtitle").textContent = subtitle;
}

function updateProgress() {
  let planned, completedCount, total, percent, encouragementText;

if (currentView === "today") {
    planned = tasks.filter(isTodayTask);
    const completedToday = tasks.filter((task) => task.done && (
      task.date === today() || task.lastBucket === "Hoje" || task.bucket === "Hoje"
    ));
    total = planned.length + completedToday.length;
    completedCount = completedToday.length;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = percent === 100 && total
      ? "Dia concluído! Aproveite essa sensação e cuide do seu descanso."
      : percent >= 50 ? "Você já ganhou embalo. Continue com a próxima ação."
      : "Escolha uma tarefa importante e comece com poucos minutos.";
  } else if (currentView === "week") {
    planned = tasks.filter(isThisWeekTask);
    const completedWeek = tasks.filter((task) => task.done);
    total = planned.length + completedWeek.length;
    completedCount = completedWeek.length;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = "Acompanhando o ritmo da sua semana.";
  } else if (currentView === "calendar") {
    const dayTasks = tasks.filter((t) => t.date === calSelectedDate);
    const dayDone = dayTasks.filter((t) => t.done).length;
    total = dayTasks.length;
    completedCount = dayDone;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = total ? `Progresso do dia selecionado: ${completedCount}/${total} tarefas.` : "Nenhuma tarefa agendada para este dia.";
  } else {
    const pendingAll = tasks.filter((t) => !t.done);
    const doneAll = tasks.filter((t) => t.done);
    total = pendingAll.length + doneAll.length;
    completedCount = doneAll.length;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = "Visão geral de todas as suas tarefas e projetos.";
  }

  $("#plannedToday").textContent = total;
  $("#completedToday").textContent = completedCount;
  $("#progressPercent").textContent = percent + "%";
  $("#progressRing").style.setProperty("--progress", percent);
  $("#encouragement").textContent = encouragementText;

  if ($("#todayCount")) $("#todayCount").textContent = tasks.filter(isTodayTask).length;
  if ($("#weekCount")) $("#weekCount").textContent = tasks.filter(isThisWeekTask).length;
  if ($("#calendarCount")) $("#calendarCount").textContent = tasks.filter((t) => !t.done && t.date).length;
}

// A lista (bucket) não aparece mais: o campo saiu do modal da tarefa.
function displayMeta(task) {
  const details = [];
  if (task.date) {
    const due = formatDate(task.date);
    if (due && !details.includes(due)) details.push(due);
  }
  if (task.time) details.push(task.time);
  if (formatRepeat(task.repeat)) details.push(formatRepeat(task.repeat));
  return details.join(" · ");
}










function renderCalendar() {
  const monthLabel = $("#calendarMonthLabel");
  const grid = $("#calendarGrid");
  if (!monthLabel || !grid) return;

  const year = calCurrentDate.getFullYear();
  const month = calCurrentDate.getMonth();

  const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(calCurrentDate);
  monthLabel.textContent = monthName.charAt(0).toUpperCase() + monthName.slice(1);

  grid.innerHTML = "";

  const firstDay = new Date(year, month, 1).getDay();
  const totalDays = new Date(year, month + 1, 0).getDate();
  const prevMonthTotalDays = new Date(year, month, 0).getDate();

  for (let i = firstDay - 1; i >= 0; i--) {
    const dayNum = prevMonthTotalDays - i;
    const prevDate = new Date(year, month - 1, dayNum);
    const iso = toIsoDate(prevDate);
    grid.appendChild(createDayCell(dayNum, iso, true));
  }

  for (let d = 1; d <= totalDays; d++) {
    const currDate = new Date(year, month, d);
    const iso = toIsoDate(currDate);
    grid.appendChild(createDayCell(d, iso, false));
  }

  const currentTotalCells = firstDay + totalDays;
  const targetTotalCells = currentTotalCells > 35 ? 42 : 35;
  const remainingDays = targetTotalCells - currentTotalCells;
  for (let n = 1; n <= remainingDays; n++) {
    const nextDate = new Date(year, month + 1, n);
    const iso = toIsoDate(nextDate);
    grid.appendChild(createDayCell(n, iso, true));
  }
  renderGoogleCalendarBar();
}

function createDayCell(dayNum, isoString, isOtherMonth) {
  const cell = document.createElement("div");
  cell.className = "cal-day-cell";
  if (isOtherMonth) cell.classList.add("other-month");
  if (isoString === today()) cell.classList.add("is-today");
  if (isoString === calSelectedDate) cell.classList.add("is-selected");

  const pendingTasksOnDay = tasks.filter((t) => !t.done && t.date === isoString);
  const doneTasksOnDay = tasks.filter((t) => t.done && t.date === isoString);
  // Blocos da Biblioteca de estudos.
  const studyBlocksOnDay = bibBlocksOn(isoString);
  const pendingStudyOnDay = studyBlocksOnDay.filter((b) => b.status !== "feito").length;
  const doneStudyOnDay = studyBlocksOnDay.length - pendingStudyOnDay;

  let tasksMarkup = "";
  const googleEventsOnDay = gcalEventsOn(isoString).length;
  if (pendingTasksOnDay.length > 0) {
    tasksMarkup = `<span class="cal-tasks-count">${pendingTasksOnDay.length}</span>`;
  } else if (doneTasksOnDay.length > 0) {
    tasksMarkup = `<span class="cal-tasks-dot" style="background: #5eb385;" title="Concluídas"></span>`;
  }
  if (pendingStudyOnDay > 0) {
    tasksMarkup += `<span class="cal-studies-count" title="Blocos de estudo pendentes">r ${pendingStudyOnDay}</span>`;
  } else if (doneStudyOnDay > 0) {
    tasksMarkup += `<span class="cal-studies-dot study" title="Estudos concluídos"></span>`;
  }
  const pendingReviewsOnDay = bibReviewsDueOn(isoString);
  if (pendingReviewsOnDay > 0) {
    tasksMarkup += `<span class="cal-reviews-count${isoString < today() ? " overdue" : ""}" title="Revisões pendentes">🔁 ${pendingReviewsOnDay}</span>`;
  }
  if (googleEventsOnDay > 0) {
    tasksMarkup += `<span class="cal-gcal-count" title="Eventos do Google Agenda">G ${googleEventsOnDay}</span>`;
  }

  cell.innerHTML = `
    <span class="cal-day-num">${dayNum}</span>
    <div class="cal-day-tasks">${tasksMarkup}</div>
  `;

  cell.addEventListener("click", () => {
    calSelectedDate = isoString;
    const parts = isoString.split("-").map(Number);
    if (parts[1] - 1 !== calCurrentDate.getMonth()) {
      calCurrentDate = new Date(parts[0], parts[1] - 1, 1);
    }
    render();
  });

  cell.addEventListener("dragover", (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    cell.classList.add("drag-over");
  });

  cell.addEventListener("dragleave", () => {
    cell.classList.remove("drag-over");
  });

  cell.addEventListener("drop", (event) => {
    event.preventDefault();
    cell.classList.remove("drag-over");
    const taskId = event.dataTransfer.getData("text/plain");
    if (taskId) {
      const task = tasks.find((t) => t.id === taskId);
      if (task) {
        task.date = isoString;
        save();
        calSelectedDate = isoString;
        render();
        showToast(`Tarefa agendada para ${formatDate(isoString)}`);
      }
    }
  });

  return cell;
}

// ==================== Previsão do tempo ====================
const WEATHER_ENDPOINT = aiFunctionUrl("previsao-tempo");
const WEATHER_STORAGE_KEY = "ritmo-weather-location-v1";
let weatherLoading = false;
// A previsão exige login (a função confere o token). A cidade salva é pedida
// logo na abertura, antes do login terminar — então guardamos o pedido e ele
// é feito assim que o usuário entra (completeUnlock).
let pendingWeatherPayload = null;
function flushPendingWeather() {
  if (!pendingWeatherPayload) return;
  const payload = pendingWeatherPayload;
  pendingWeatherPayload = null;
  loadWeather(payload);
}
let weatherData = null;

function weatherIcon(code, text = "") {
  const phrase = text.toLowerCase();
  if (phrase.includes("trovo") || phrase.includes("tempest")) return "⛈️";
  if (phrase.includes("neve") || phrase.includes("gelad")) return "❄️";
  if (phrase.includes("chuva") || phrase.includes("pancada")) return "🌧️";
  if (code >= 33 && code <= 44) return "🌙";
  if (code >= 1 && code <= 5) return "☀️";
  if (code >= 6 && code <= 11) return "🌤️";
  if (code >= 12 && code <= 18) return "🌧️";
  return "☁️";
}

function setWeatherStatus(message, isError = false) {
  const status = $("#weatherStatus");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function renderWeather(data) {
  weatherData = data;
  const current = data.current || {};
  const location = data.location || {};
  const currentBox = $("#weatherCurrent");
  const forecastBox = $("#weatherForecast");
  $("#weatherLocationLabel").textContent = [location.name, location.region].filter(Boolean).join(" · ") || "Localização atual";
  $("#weatherCurrentIcon").textContent = weatherIcon(current.icon, current.text);
  $("#weatherTemperature").textContent = current.temperature == null ? "--" : Math.round(current.temperature);
  $("#weatherCondition").textContent = current.text || "Condição indisponível";
  $("#weatherFeelsLike").textContent = current.feelsLike == null ? "--" : Math.round(current.feelsLike);
  $("#weatherHumidity").textContent = current.humidity == null ? "--" : current.humidity;
  $("#weatherRainProbability").textContent = current.rainProbability == null ? "--" : current.rainProbability;
  currentBox?.classList.remove("hidden");
  forecastBox.replaceChildren();
  (data.forecast || []).forEach((day, index) => {
    const card = document.createElement("div");
    card.className = "weather-day";
    // "AAAA-MM-DD" com new Date() vira meia-noite UTC, que no Brasil ainda é o
    // dia anterior: o dia da semana saía um dia atrasado.
    // A função do servidor manda "AAAA-MM-DDT12:00:00": só os 10 primeiros
    // caracteres são a data (com a hora, o dia virava 1 e todo card dizia "dom").
    const date = dateOfIsoSafe(String(day.date || "").slice(0, 10));
    const label = index === 0 ? "Hoje" : new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(date).replace(".", "");
    card.innerHTML = '<strong></strong><span class="weather-day-icon"></span><div class="weather-day-temp"><b></b> / <span></span>°</div><small class="weather-day-rain"></small>';
    card.querySelector("strong").textContent = label;
    card.querySelector(".weather-day-icon").textContent = weatherIcon(day.icon, day.text);
    card.querySelector(".weather-day-temp b").textContent = day.max == null ? "--" : Math.round(day.max) + "°";
    card.querySelector(".weather-day-temp span").textContent = day.min == null ? "--" : Math.round(day.min);
    card.querySelector(".weather-day-rain").textContent = day.rainProbability == null ? "" : "💧 " + day.rainProbability + "%";
    forecastBox.appendChild(card);
  });
  forecastBox.classList.toggle("hidden", !(data.forecast || []).length);
}

async function loadWeather(payload) {
  if (!authUser) { pendingWeatherPayload = payload; return; }
  if (weatherLoading) return;
  weatherLoading = true;
  const searchButton = $("#weatherSearchBtn");
  if (searchButton) searchButton.disabled = true;
  setWeatherStatus("Buscando previsão...");
  try {
    const response = await fetch(WEATHER_ENDPOINT, {
      method: "POST",
      headers: await aiRequestHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Não foi possível consultar o tempo.");
    renderWeather(data);
    setWeatherStatus("Atualizado agora.");
    if (payload.city) localStorage.setItem(WEATHER_STORAGE_KEY, JSON.stringify({ city: payload.city }));
  } catch (error) {
    console.error("Weather error:", error);
    setWeatherStatus(error.message || "Não foi possível carregar a previsão.", true);
  } finally {
    weatherLoading = false;
    if (searchButton) searchButton.disabled = false;
  }
}

function useWeatherLocation() {
  if (!navigator.geolocation) {
    setWeatherStatus("Seu navegador não permite obter a localização.", true);
    return;
  }
  setWeatherStatus("Obtendo sua localização...");
  navigator.geolocation.getCurrentPosition(
    (position) => loadWeather({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
    () => setWeatherStatus("Não foi possível obter sua localização. Digite uma cidade.", true),
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
  );
}

function initWeatherEvents() {
  const input = $("#weatherCityInput");
  $("#weatherSearchBtn")?.addEventListener("click", () => {
    const city = input?.value.trim();
    if (!city) return setWeatherStatus("Digite uma cidade para buscar.", true);
    loadWeather({ city });
  });
  input?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") $("#weatherSearchBtn")?.click();
  });
  $("#weatherLocationBtn")?.addEventListener("click", useWeatherLocation);
  try {
    const saved = JSON.parse(localStorage.getItem(WEATHER_STORAGE_KEY) || "null");
    if (saved?.city && input) {
      input.value = saved.city;
      loadWeather({ city: saved.city });
    }
  } catch {}
}

function render() {
  if (!passwordReady) return;
  updateLabels();
  updateProgress();

  const financeSection = $("#financeSection");
  if (financeSection) {
    financeSection.classList.toggle("hidden", currentView !== "finance");
  }
  const studiesSection = $("#studiesSection");
  if (studiesSection) {
    studiesSection.classList.toggle("hidden", currentView !== "studies");
  }
  $("#beautySection")?.classList.toggle("hidden", currentView !== "beauty");
  $("#vaultSection")?.classList.toggle("hidden", currentView !== "vault");

  // Saiu da tela de senhas: nada decifrado fica visível na tela.
  if (currentView !== "vault") { vaultRevealed = new Set(); closeVaultItemModal(); }

  const weatherCard = $("#weatherCard");
  if (weatherCard) {
    weatherCard.classList.toggle("hidden", currentView !== "today");
  }
  renderYourDay();
  const inModule = currentView === "finance" || currentView === "studies" || currentView === "beauty" || currentView === "vault";
  const focusCard = $(".focus-card");
  const quickAdd = $(".quick-add");
  const taskArea = $(".task-area");
  const newTaskTrigger = $(".new-task-trigger");
  if (focusCard) focusCard.classList.toggle("hidden", inModule);
  if (quickAdd) quickAdd.classList.toggle("hidden", inModule);
  if (taskArea) taskArea.classList.toggle("hidden", inModule);
  if (newTaskTrigger) newTaskTrigger.classList.toggle("hidden", inModule);
  document.body.classList.toggle("finance-body", currentView === "finance");
  document.body.classList.toggle("studies-body", currentView === "studies");
  document.body.classList.toggle("beauty-body", currentView === "beauty");
  updateBeautyNavCount();
  updateNavActive();
  renderWeeklyBanner();
  updateCloseDayButton();
  if (currentView === "beauty") {
    renderBeauty();
    return;
  }
  if (currentView === "vault") {
    renderVault();
    return;
  }

  if (currentView === "finance") {
    renderFinance();
    return;
  }
  if (currentView === "studies") {
    renderStudies();
    return;
  }

  const calSection = $("#calendarSection");
  if (calSection) {
    calSection.classList.toggle("hidden", currentView !== "calendar");
    if (currentView === "calendar") {
      renderCalendar();
    }
  }

const list = viewTasks();
  const container = $("#taskList");
  container.innerHTML = "";
  renderOverdueTasks(container);
  const hasOverdue = Boolean(container.firstChild);
  if (routineUsesLayout()) {
    $("#emptyState").classList.add("hidden");
    renderRoutineToday(container);
    updateNavActive();
    $$(".filter").forEach((button) => button.classList.toggle("active", button.dataset.filter === currentFilter));
    return;
  }
  if (weekPlanUsesLayout()) {
    $("#emptyState").classList.add("hidden");
    renderWeekPlan(container);
    updateNavActive();
    $$(".filter").forEach((button) => button.classList.toggle("active", button.dataset.filter === currentFilter));
    return;
  }
  // Blocos de estudo de hoje (Biblioteca) entram no fim da lista do Hoje.
  const hasStudies = currentView === "today" && bibBlocksOn(today()).length > 0;
  $("#emptyState").classList.toggle("hidden", list.length > 0 || hasStudies || hasOverdue);

  list.forEach((task) => container.append(buildTaskNode(task)));

  if (hasStudies) container.insertAdjacentHTML("beforeend", bibRoutineHtml());

  updateNavActive();
  $$(".filter").forEach((button) => button.classList.toggle("active", button.dataset.filter === currentFilter));
}

// Etapas marcáveis direto no cartão, sem abrir a tarefa. O botão "x/y etapas"
// recolhe a lista (vale até recarregar o app).
const collapsedTaskSteps = new Set();

function buildTaskStepsList(task) {
  const list = document.createElement("ul");
  list.className = "task-steps";
  task.steps.forEach((step, index) => {
    const li = document.createElement("li");
    li.innerHTML = `<label class="${step.done ? "done" : ""}"><input type="checkbox" ${step.done ? "checked" : ""}><span></span></label>`;
    li.querySelector("span").textContent = step.title;
    li.querySelector("input").addEventListener("change", (event) => toggleTaskStep(task.id, index, event.target.checked));
    list.appendChild(li);
  });
  return list;
}

function toggleTaskStep(taskId, index, done) {
  const task = tasks.find((item) => item.id === taskId);
  if (!task || !task.steps[index]) return;
  task.steps[index].done = done;
  save();
  render();
}

// Cartão de uma tarefa (lista comum e blocos da tela Hoje).
function buildTaskNode(task) {
  const node = $("#taskTemplate").content.cloneNode(true);
  const item = node.querySelector(".task-item");
  item.dataset.taskid = task.id;
  item.classList.toggle("done", task.done);
  const check = node.querySelector(".check-button");
  check.setAttribute("aria-label", task.done ? "Reabrir tarefa" : "Concluir tarefa");
  check.addEventListener("click", () => toggleTask(task.id));
  node.querySelector(".task-name").textContent = task.title;

  const badge = node.querySelector(".priority-badge");
  if (task.priority !== "medium") {
    badge.textContent = task.priority === "high" ? "alta" : "baixa";
    badge.classList.add(task.priority);
  } else {
    badge.remove();
  }

  const meta = node.querySelector(".task-meta");
  meta.textContent = displayMeta(task);
  if (!meta.textContent) meta.remove();
  const checklist = node.querySelector(".task-checklist");
  if (task.steps.length) {
    const completed = task.steps.filter((step) => step.done).length;
    const open = !task.done && !collapsedTaskSteps.has(task.id);
    checklist.textContent = completed + "/" + task.steps.length + " etapas " + (open ? "▴" : "▾");
    checklist.setAttribute("aria-expanded", String(open));
    checklist.addEventListener("click", () => {
      if (collapsedTaskSteps.has(task.id)) collapsedTaskSteps.delete(task.id); else collapsedTaskSteps.add(task.id);
      render();
    });
    if (open) checklist.after(buildTaskStepsList(task));
  } else {
    checklist.remove();
  }
  node.querySelector(".more-button").addEventListener("click", () => openTaskModal(task));

  item.addEventListener("dragstart", (event) => {
    listDragTaskId = task.id;
    item.classList.add("dragging");
    event.dataTransfer.setData("text/plain", task.id);
    event.dataTransfer.effectAllowed = "move";
  });

  item.addEventListener("dragover", (event) => {
    if (task.id === listDragTaskId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const rect = item.getBoundingClientRect();
    const after = event.clientY - rect.top > rect.height / 2;
    $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
    item.classList.toggle("drop-after", after);
    item.classList.toggle("drop-before", !after);
  });

  item.addEventListener("drop", (event) => {
    event.preventDefault();
    $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
    const draggedId = listDragTaskId || event.dataTransfer.getData("text/plain");
    if (!draggedId || draggedId === task.id) return;
    const rect = item.getBoundingClientRect();
    const after = event.clientY - rect.top > rect.height / 2;
    reorderTaskInList(draggedId, task.id, after);
  });

  item.addEventListener("dragend", () => {
    listDragTaskId = null;
    item.classList.remove("dragging");
    $$(".nav-item").forEach((btn) => btn.classList.remove("drag-over"));
    $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
  });

  setupTouchDrag(item, task);

  return node;
}

// Chamado também no começo de render(): as telas de módulo (Finanças, Estudos,
// Beleza) saem de render() antes do fim, e o menu continuava marcando a tela
// anterior.
function updateNavActive() {
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === currentView));
}

function toggleTask(id) {
  const task = tasks.find((item) => item.id === id);
  if (!task) return;
  if (task.done) {
    task.done = false;
    task.bucket = task.lastBucket || "Hoje";
    task.lastBucket = "";
    undoNextRecurrence(task);
  } else {
    task.done = true;
    task.lastBucket = task.bucket;
    task.bucket = "Feito!";
    onTaskCompleted(task);
  }
  save();
  render();
}

function addQuickTask() {
  const input = $("#quickTaskInput");
  const title = input.value.trim();
  if (!title) return input.focus();
  let targetBucket = "Hoje";
  let targetDate = "";
  if (currentView === "week") {
    targetBucket = "Esta Semana";
  } else if (currentView === "calendar") {
    targetBucket = "";
    targetDate = calSelectedDate;
  }
  if (targetBucket === "Amanhã") targetDate = inDays(1);
  tasks.unshift(normalizeTask({ id: makeId(), title, date: targetDate, bucket: targetBucket, priority: "medium", repeat: "none", done: false }));
  input.value = "";
  save();
  render();
}

function renderStepEditor() {
  const container = $("#taskStepsEditor");
  container.innerHTML = "";
  draftSteps.forEach((step, index) => {
    const row = document.createElement("div");
    row.className = "step-row";
    const group = step.group ? '<span class="step-group">' + escapeHtml(step.group) + "</span>" : "";
    row.innerHTML = '<label><input type="checkbox" ' + (step.done ? "checked" : "") + ' aria-label="Concluir etapa"><input class="step-title-input" value="' + escapeHtml(step.title) + '" maxlength="120" aria-label="Nome da etapa"></label>' + group + '<button type="button" class="remove-step" aria-label="Remover etapa">✕</button>';
    row.querySelector('input[type="checkbox"]').addEventListener("change", (event) => { draftSteps[index].done = event.target.checked; updateStepProgress(); });
    row.querySelector(".step-title-input").addEventListener("input", (event) => { draftSteps[index].title = event.target.value; });
    row.querySelector(".remove-step").addEventListener("click", () => { draftSteps.splice(index, 1); renderStepEditor(); });
    container.append(row);
  });
  updateStepProgress();
}

function updateStepProgress() {
  const done = draftSteps.filter((step) => step.done).length;
  $("#stepsProgress").textContent = draftSteps.length ? done + "/" + draftSteps.length : "";
}

// O apóstrofo também é trocado: alguns trechos montam atributos com aspas
// simples (value='...'), e um nome como "Sam's Club" cortava o campo no meio.
function escapeHtml(value) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/* ============================= GOOGLE AGENDA & ALARMES ============================= */
function generateGoogleCalendarUrl({ title, date, time, reminder, notes, durationMinutes = 45 }) {
  let datesParam = "";
  if (date && time) {
    const parts = date.split("-").map(Number);
    const timeParts = time.split(":").map(Number);
    const startDt = new Date(parts[0], parts[1] - 1, parts[2], timeParts[0], timeParts[1]);
    const endDt = new Date(startDt.getTime() + durationMinutes * 60 * 1000);
    const pad = (n) => String(n).padStart(2, "0");
    const fmt = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
    datesParam = `${fmt(startDt)}/${fmt(endDt)}`;
  } else if (date) {
    const parts = date.split("-").map(Number);
    const startDt = new Date(parts[0], parts[1] - 1, parts[2]);
    const endDt = new Date(parts[0], parts[1] - 1, parts[2] + 1);
    const pad = (n) => String(n).padStart(2, "0");
    const fmt = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    datesParam = `${fmt(startDt)}/${fmt(endDt)}`;
  }

  let details = notes || "";
  if (reminder && reminder !== "none") {
    details += (details ? "\n\n" : "") + `⏰ Lembrete Ritmo: ${reminder === "0" ? "No horário do evento" : reminder + " minutos antes"}`;
  }

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title || "Tarefa — Ritmo",
    ...(datesParam ? { dates: datesParam } : {}),
    ...(details ? { details } : {})
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function openGoogleCalendarForCurrentTask() {
  const title = $("#taskName")?.value.trim() || "Nova Tarefa";
  const date = $("#taskDate")?.value || today();
  const time = $("#taskTime")?.value || "";
  const reminder = $("#taskReminder")?.value || "none";
  const notes = $("#taskNotes")?.value.trim() || "";

  const url = generateGoogleCalendarUrl({ title, date, time, reminder, notes });
  window.open(url, "_blank");
}

function playAlarmChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(587.33, now);
    gain1.gain.setValueAtTime(0.25, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.6);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(880, now + 0.15);
    gain2.gain.setValueAtTime(0.25, now + 0.15);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.15);
    osc2.stop(now + 0.85);
  } catch (e) {
    console.warn("Audio chime error:", e);
  }
}

let triggeredAlarms = new Set();
function checkAlarmsAndReminders() {
  const now = new Date();
  const currentIsoDate = today();
  const nowMs = now.getTime();

  tasks.forEach((task) => {
    if (task.done || !task.date || !task.time) return;
    if (task.date !== currentIsoDate) return;

    const alarmKey = `task-${task.id}-${task.date}-${task.time}`;
    if (triggeredAlarms.has(alarmKey)) return;

    const [th, tm] = task.time.split(":").map(Number);
    const taskTimeMs = new Date(now.getFullYear(), now.getMonth(), now.getDate(), th, tm).getTime();

    let reminderMinutes = 0;
    if (task.reminder && task.reminder !== "none") {
      reminderMinutes = Number(task.reminder) || 0;
    }

    const triggerTimeMs = taskTimeMs - reminderMinutes * 60 * 1000;

    if (Math.abs(nowMs - triggerTimeMs) <= 45000 || (nowMs >= triggerTimeMs && nowMs <= taskTimeMs + 45000)) {
      triggeredAlarms.add(alarmKey);
      playAlarmChime();
      showToast(`⏰ Lembrete: ${task.title} (${task.time})`);
      // Com push ativo neste aparelho a notificação já vem do servidor; mostrar
      // outra aqui duplicaria.
      if (!isPushEnabledHere() && "Notification" in window && Notification.permission === "granted") {
        try {
          new Notification("Ritmo — Lembrete de Tarefa", {
            body: `${task.title} às ${task.time}`,
            icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 192 192'><rect fill='%23ec4899' width='192' height='192'/><text x='96' y='120' font-size='100' font-weight='bold' fill='white' text-anchor='middle' font-family='Fraunces'>r</text></svg>"
          });
        } catch (e) {}
      }
    }
  });
}

// ===== Lembretes push (funcionam com o app fechado) =====
// O app manda para o servidor (função "lembretes-push") a lista dos próximos
// lembretes das tarefas com data e horário; o Supabase confere a cada minuto o
// que venceu e envia um Web Push para os aparelhos em que os lembretes foram
// ativados. No iPhone isso só existe com o Ritmo instalado na Tela de Início.
const PUSH_ENDPOINT = aiFunctionUrl("lembretes-push");
const PUSH_HORIZON_DAYS = 60;
let pushSyncTimer = null;

function pushEnabledKey() {
  return authUser ? "ritmo-push-endpoint:" + authUser.uid : "";
}

function isPushEnabledHere() {
  try { return Boolean(authUser && localStorage.getItem(pushEnabledKey())); } catch { return false; }
}

function pushSupportedHere() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function isIosDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

async function callPushFunction(body) {
  const response = await fetch(PUSH_ENDPOINT, {
    method: "POST",
    headers: await aiRequestHeaders(),
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data.error || "Erro no servidor de lembretes.") + (data.detail ? " — " + data.detail : ""));
  return data;
}

function base64UrlToUint8Array(value) {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

// Mesma regra do alarme dentro do app: tarefa não concluída com data e horário;
// dispara no horário menos a antecedência escolhida em "Lembrete".
function buildPushReminders() {
  const now = Date.now();
  const horizon = now + PUSH_HORIZON_DAYS * 86400000;
  return tasks
    .filter((task) => !task.done && task.date && task.time)
    .map((task) => {
      const [y, m, d] = task.date.split("-").map(Number);
      const [hh, mm] = task.time.split(":").map(Number);
      const taskTime = new Date(y, m - 1, d, hh, mm);
      const minutesBefore = task.reminder && task.reminder !== "none" ? Number(task.reminder) || 0 : 0;
      const fireAt = new Date(taskTime.getTime() - minutesBefore * 60000);
      const when = minutesBefore ? `às ${task.time} (em ${minutesBefore} min)` : `agora, às ${task.time}`;
      return { taskId: task.id, title: "⏰ " + task.title, body: "Tarefa " + when, fireAt };
    })
    .concat(buildBeautyPushReminders(new Date()), buildFinancePushReminders(new Date()), buildMorningSummaryReminders(new Date()), buildWeeklyReviewReminders(new Date()))
    .filter((r) => !Number.isNaN(r.fireAt.getTime()) && r.fireAt.getTime() > now && r.fireAt.getTime() < horizon)
    .sort((a, b) => a.fireAt - b.fireAt)
    .slice(0, 500)
    .map((r) => ({ ...r, fireAt: r.fireAt.toISOString() }));
}

// Chamado quando as tarefas mudam. Só envia se a lista realmente mudou desde o
// último envio deste aparelho.
function syncPushRemindersSoon(delay = 4000) {
  if (!authUser) return;
  clearTimeout(pushSyncTimer);
  pushSyncTimer = setTimeout(syncPushReminders, delay);
}

async function syncPushReminders() {
  if (!authUser || !stateHydrated) return;
  const uid = authUser.uid;
  const reminders = buildPushReminders();
  const signatureKey = "ritmo-push-sync-sig:" + uid;
  const signature = stableStringify(reminders);
  if (localStorage.getItem(signatureKey) === signature) return;
  try {
    await callPushFunction({ action: "sync", reminders });
    if (authUser && authUser.uid === uid) localStorage.setItem(signatureKey, signature);
  } catch (error) {
    console.warn("Não foi possível agendar os lembretes push:", error);
  }
}

async function enablePushReminders() {
  if (!authUser) { showToast("Entre na sua conta primeiro."); return; }
  if (!pushSupportedHere()) {
    if (isIosDevice()) {
      alert("No iPhone, os lembretes com o app fechado só funcionam com o Ritmo instalado:\n\n1. Abra o Ritmo no Safari\n2. Toque em Compartilhar (quadrado com seta)\n3. Escolha \"Adicionar à Tela de Início\"\n4. Abra o Ritmo pelo ícone novo e ative os lembretes por lá.");
    } else {
      alert("Este navegador não suporta notificações push.");
    }
    return;
  }
  const button = $("#pushBtn");
  if (button) button.disabled = true;
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      alert("As notificações estão bloqueadas para o Ritmo. Libere nas configurações do navegador/aparelho e tente de novo.");
      return;
    }
    const registration = await navigator.serviceWorker.ready;
    const { publicKey } = await callPushFunction({ action: "config" });
    if (!publicKey) throw new Error("Servidor sem chave de push configurada.");
    let subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      // Inscrição criada com outra chave (ex.: versão antiga) não serve.
      const currentKey = subscription.options && subscription.options.applicationServerKey;
      const expected = base64UrlToUint8Array(publicKey);
      const same = currentKey && new Uint8Array(currentKey).every((b, i) => b === expected[i]);
      if (!same) { await subscription.unsubscribe(); subscription = null; }
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToUint8Array(publicKey)
      });
    }
    await callPushFunction({ action: "subscribe", subscription: subscription.toJSON() });
    localStorage.setItem(pushEnabledKey(), subscription.endpoint);
    localStorage.removeItem("ritmo-push-sync-sig:" + authUser.uid);
    await syncPushReminders();
    updatePushButton();
    const test = await callPushFunction({ action: "test" }).catch(() => null);
    showToast(test && test.sent ? "Lembretes ativados — enviamos uma notificação de teste" : "Lembretes ativados neste aparelho");
  } catch (error) {
    console.error("Erro ao ativar lembretes push:", error);
    alert("Não foi possível ativar os lembretes: " + (error.message || error));
  } finally {
    if (button) button.disabled = false;
    updatePushButton();
  }
}

async function disablePushReminders() {
  if (!confirm("Desativar os lembretes com o app fechado neste aparelho?")) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    const endpoint = (subscription && subscription.endpoint) || localStorage.getItem(pushEnabledKey());
    if (endpoint) await callPushFunction({ action: "unsubscribe", endpoint }).catch(() => {});
    if (subscription) await subscription.unsubscribe();
  } catch (error) {
    console.warn("Erro ao desativar lembretes push:", error);
  }
  localStorage.removeItem(pushEnabledKey());
  updatePushButton();
  showToast("Lembretes push desativados neste aparelho");
}

function updatePushButton() {
  const button = $("#pushBtn");
  if (!button) return;
  button.textContent = isPushEnabledHere() ? "🔔 Lembretes · ativos aqui" : "🔕 Lembretes · desativados aqui";
}

// ===== Preferências, resumo da manhã e revisão da semana =====
function savePreferences() {
  localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(userPreferences));
  syncStateToCloud();
  syncPushRemindersSoon();
}

// Todas as tarefas com data vencida, da mais antiga para a mais nova (sem
// horário por último no dia).
function overdueTasks() {
  const todayIso = today();
  return tasks.filter((t) => !t.done && t.date && t.date < todayIso)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || "99").localeCompare(b.time || "99"));
}

// Resumo da manhã: para cada um dos próximos 7 dias com algo marcado, uma
// notificação no horário escolhido com tarefas, revisões, contas e chuva.
function buildMorningSummaryReminders(now) {
  const time = userPreferences.morningSummary;
  if (!time) return [];
  const [hh, mm] = time.split(":").map(Number);
  const items = [];
  const relativeBuckets = ["Hoje", "Amanhã", "Depois de Amanhã"];
  for (let i = 0; i < 7; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh, mm);
    if (at.getTime() <= now.getTime()) continue;
    const iso = toIsoDate(at);
    const dayTasks = tasks.filter((t) => !t.done && (t.date ? t.date === iso : relativeBuckets[i] && t.bucket === relativeBuckets[i]))
      .sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
    const reviews = bibReviewsDueOn(iso) + (i === 0 ? bibReviewsLateOn(iso) : 0);
    const monthKey = iso.slice(0, 7);
    const month = financeState.months.find((m) => m.key === monthKey);
    const bills = month ? month.fixed.filter((e) => e.dueDay && !e.paid && toIsoDate(dueDateFor(monthKey, e.dueDay)) === iso) : [];
    const forecast = weatherData && Array.isArray(weatherData.forecast)
      ? weatherData.forecast.find((f) => String(f.date || "").slice(0, 10) === iso)
      : null;
    const rain = forecast && Number(forecast.rainProbability) >= 40 ? Number(forecast.rainProbability) : 0;
    // Eventos da agenda Google que não vieram de tarefas do Ritmo.
    const googleEvents = gcalEventsOn(iso);
    if (!dayTasks.length && !reviews && !bills.length && !rain && !googleEvents.length) continue;

    const lines = [];
    if (googleEvents.length) {
      lines.push("📅 " + googleEvents.slice(0, 3).map((ev) => (ev.allDay ? "" : ev.time + " ") + ev.title).join(" · ") + (googleEvents.length > 3 ? ` e mais ${googleEvents.length - 3}` : ""));
    }
    if (dayTasks.length) {
      const names = dayTasks.slice(0, 3).map((t) => (t.time ? t.time + " " : "") + t.title);
      lines.push(names.join(" · ") + (dayTasks.length > 3 ? ` e mais ${dayTasks.length - 3}` : ""));
    }
    if (reviews) lines.push(`🔁 ${reviews === 1 ? "1 revisão" : reviews + " revisões"}`);
    if (bills.length) lines.push("💸 Vence hoje: " + bills.map((b) => b.name || "conta").join(", "));
    if (rain) lines.push(`🌧 ${rain}% de chuva${forecast.max != null ? `, máx. ${Math.round(forecast.max)}°` : ""}`);
    const title = dayTasks.length
      ? `☀️ Bom dia! ${dayTasks.length === 1 ? "1 tarefa" : dayTasks.length + " tarefas"} para hoje`
      : "☀️ Bom dia! Seu dia";
    items.push({ taskId: "morning-summary-" + iso, title, body: lines.join("\n"), fireAt: at });
  }
  return items;
}

function buildWeeklyReviewReminders(now) {
  const time = userPreferences.weeklyReviewTime;
  if (!time) return [];
  const [hh, mm] = time.split(":").map(Number);
  for (let i = 0; i < 8; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh, mm);
    if (at.getDay() !== userPreferences.weeklyReviewDay || at.getTime() <= now.getTime()) continue;
    const iso = toIsoDate(at);
    if (userPreferences.lastWeeklyReview === iso) continue; // já revisou nesse dia
    const overdue = overdueTasks().length;
    const end = toIsoDate(new Date(at.getFullYear(), at.getMonth(), at.getDate() + 7));
    const nextWeek = tasks.filter((t) => !t.done && t.date && t.date > iso && t.date <= end).length;
    return [{
      taskId: "weekly-review-" + iso,
      title: "🗓 Hora da revisão da semana",
      body: [overdue ? `${overdue} ${overdue === 1 ? "tarefa atrasada" : "tarefas atrasadas"}` : "Nada atrasado", `${nextWeek} ${nextWeek === 1 ? "tarefa" : "tarefas"} na próxima semana`].join(" · ") + "\nToque para revisar e reagendar.",
      fireAt: at
    }];
  }
  return [];
}

// ---- Painel de lembretes ----
function openRemindersPanel() {
  renderRemindersPanel();
  $("#remindersBackdrop")?.classList.remove("hidden");
  $(".sidebar")?.classList.remove("open");
}
function closeRemindersPanel() {
  $("#remindersBackdrop")?.classList.add("hidden");
}
function renderRemindersPanel() {
  const panel = $("#remindersBackdrop");
  if (!panel) return;
  const enabled = isPushEnabledHere();
  $("#remindersDeviceState").textContent = enabled
    ? "Ativados neste aparelho. Chegam mesmo com o app fechado."
    : pushSupportedHere()
      ? "Desativados neste aparelho. Os avisos só aparecem com o app aberto."
      : (isIosDevice() ? "No iPhone, instale o Ritmo na Tela de Início para ativar." : "Este navegador não recebe notificações push.");
  $("#remindersDeviceState").classList.toggle("on", enabled);
  $("#remindersToggleDevice").textContent = enabled ? "Desativar neste aparelho" : "Ativar neste aparelho";
  $("#remindersTestBtn").classList.toggle("hidden", !enabled);
  const morningOn = Boolean(userPreferences.morningSummary);
  $("#morningSummaryOn").checked = morningOn;
  $("#morningSummaryTime").value = userPreferences.morningSummary || "07:00";
  $("#morningSummaryTime").disabled = !morningOn;

  const weeklyOn = Boolean(userPreferences.weeklyReviewTime);
  $("#weeklyReviewOn").checked = weeklyOn;
  $("#weeklyReviewDay").value = String(userPreferences.weeklyReviewDay);
  $("#weeklyReviewTime").value = userPreferences.weeklyReviewTime || "18:00";
  $("#weeklyReviewDay").disabled = !weeklyOn;
  $("#weeklyReviewTime").disabled = !weeklyOn;
  updatePushButton();
}
function initRemindersPanel() {
  $("#pushBtn")?.addEventListener("click", openRemindersPanel);
  $("#remindersClose")?.addEventListener("click", closeRemindersPanel);
  $("#remindersBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeRemindersPanel(); });
  $("#remindersToggleDevice")?.addEventListener("click", async () => {
    if (isPushEnabledHere()) await disablePushReminders();
    else await enablePushReminders();
    renderRemindersPanel();
  });
  $("#remindersTestBtn")?.addEventListener("click", async () => {
    try {
      const result = await callPushFunction({ action: "test" });
      showToast(result.sent ? "Notificação de teste enviada" : "Nenhum aparelho recebeu o teste");
    } catch (error) {
      alert("Não foi possível enviar o teste: " + (error.message || error));
    }
  });
  $("#morningSummaryOn")?.addEventListener("change", (e) => {
    userPreferences.morningSummary = e.target.checked ? ($("#morningSummaryTime").value || "07:00") : "";
    savePreferences(); renderRemindersPanel();
  });
  $("#morningSummaryTime")?.addEventListener("change", (e) => {
    if (!e.target.value) return;
    userPreferences.morningSummary = e.target.value;
    savePreferences();
    showToast(`Resumo da manhã às ${e.target.value}`);
  });
  $("#weeklyReviewOn")?.addEventListener("change", (e) => {
    userPreferences.weeklyReviewTime = e.target.checked ? ($("#weeklyReviewTime").value || "18:00") : "";
    savePreferences(); renderRemindersPanel();
  });
  $("#weeklyReviewDay")?.addEventListener("change", (e) => {
    userPreferences.weeklyReviewDay = Number(e.target.value);
    savePreferences(); render();
  });
  $("#weeklyReviewTime")?.addEventListener("change", (e) => {
    if (!e.target.value) return;
    userPreferences.weeklyReviewTime = e.target.value;
    savePreferences();
  });
  $("#remindersOpenWeekly")?.addEventListener("click", () => { closeRemindersPanel(); openWeeklyReview(); });

}

// ---- Revisão da semana ----
let weeklySelected = new Set();

function openWeeklyReview() {
  weeklySelected = new Set();
  renderWeeklyReview();
  $("#weeklyReviewBackdrop")?.classList.remove("hidden");
  $(".sidebar")?.classList.remove("open");
}
function closeWeeklyReview() {
  $("#weeklyReviewBackdrop")?.classList.add("hidden");
}
function nextWeekdayIso(weekday) {
  const d = new Date();
  const delta = ((weekday - d.getDay() + 7) % 7) || 7;
  return toIsoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta));
}
function renderWeeklyReview() {
  const body = $("#weeklyReviewBody");
  if (!body) return;
  const todayIso = today();
  const weekAgo = Date.now() - 7 * 86400000;
  const doneWeek = tasks.filter((t) => t.done && t.completedAt && t.completedAt >= weekAgo).length;
  const overdue = overdueTasks();
  weeklySelected = new Set([...weeklySelected].filter((id) => overdue.some((t) => t.id === id)));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() + i + 1);
    const iso = toIsoDate(d);
    return { iso, label: new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric" }).format(d).replace(".", ""), items: tasks.filter((t) => !t.done && t.date === iso) };
  });
  const nextWeekCount = days.reduce((n, d) => n + d.items.length, 0);
  const maxDay = Math.max(1, ...days.map((d) => d.items.length));
  const allSelected = overdue.length > 0 && weeklySelected.size === overdue.length;

  body.innerHTML = `
    <div class="weekly-stats">
      <div><b>${doneWeek}</b><span>${doneWeek === 1 ? "concluída" : "concluídas"} nos últimos 7 dias</span></div>
      <div class="${overdue.length ? "alert" : ""}"><b>${overdue.length}</b><span>${overdue.length === 1 ? "atrasada" : "atrasadas"}</span></div>
      <div><b>${nextWeekCount}</b><span>nos próximos 7 dias</span></div>
    </div>

    <section class="weekly-section">
      <div class="weekly-section-head">
        <h3>Atrasadas</h3>
        ${overdue.length ? `<button type="button" class="weekly-link" data-weekly="select-all">${allSelected ? "Desmarcar todas" : "Selecionar todas"}</button>` : ""}
      </div>
      ${overdue.length ? `
        <ul class="weekly-list">${overdue.map((t) => `
          <li><label class="weekly-item">
            <input type="checkbox" data-weekly-task="${escapeHtml(t.id)}" ${weeklySelected.has(t.id) ? "checked" : ""} />
            <span class="weekly-title">${escapeHtml(t.title)}</span>
            <small>${escapeHtml(formatFullDate(t.date))}${t.time ? " · " + escapeHtml(t.time) : ""}${t.bucket && t.bucket !== "Feito!" ? " · " + escapeHtml(t.bucket) : ""}</small>
          </label></li>`).join("")}</ul>
        <div class="weekly-actions${weeklySelected.size ? "" : " is-idle"}">
          <span>${weeklySelected.size ? `${weeklySelected.size} selecionada${weeklySelected.size === 1 ? "" : "s"}` : "Selecione para agir em lote"}</span>
          <button type="button" class="secondary-button" data-weekly="today" ${weeklySelected.size ? "" : "disabled"}>Para hoje</button>
          <button type="button" class="secondary-button" data-weekly="tomorrow" ${weeklySelected.size ? "" : "disabled"}>Amanhã</button>
          <button type="button" class="secondary-button" data-weekly="monday" ${weeklySelected.size ? "" : "disabled"}>Segunda</button>
          <label class="weekly-date">Outra data <input type="date" id="weeklyDateInput" min="${todayIso}" ${weeklySelected.size ? "" : "disabled"} /></label>
          <button type="button" class="secondary-button" data-weekly="done" ${weeklySelected.size ? "" : "disabled"}>Concluir</button>
          <button type="button" class="delete-button" data-weekly="delete" ${weeklySelected.size ? "" : "disabled"}>Excluir</button>
        </div>`
        : `<p class="weekly-empty">Nada atrasado. 🎉</p>`}
    </section>

    <section class="weekly-section">
      <div class="weekly-section-head"><h3>Próximos 7 dias</h3></div>
      <div class="weekly-days">${days.map((d) => `
        <div class="weekly-day">
          <span class="weekly-day-label">${escapeHtml(d.label)}</span>
          <div class="weekly-day-bar"><span style="width:${(d.items.length / maxDay) * 100}%"></span></div>
          <span class="weekly-day-count">${d.items.length}</span>
          <small>${d.items.slice(0, 2).map((t) => escapeHtml((t.time ? t.time + " " : "") + t.title)).join(" · ")}${d.items.length > 2 ? ` e mais ${d.items.length - 2}` : ""}</small>
        </div>`).join("")}</div>
    </section>`;
}
function applyWeeklyAction(action, dateIso) {
  const selected = tasks.filter((t) => weeklySelected.has(t.id));
  if (!selected.length) return;
  if (action === "delete") {
    if (!confirm(`Excluir ${selected.length} ${selected.length === 1 ? "tarefa" : "tarefas"}?`)) return;
    tasks = tasks.filter((t) => !weeklySelected.has(t.id));
    showToast(`${selected.length} excluída${selected.length === 1 ? "" : "s"}`);
  } else if (action === "done") {
    selected.forEach((t) => {
      t.done = true;
      t.lastBucket = t.bucket;
      t.bucket = "Feito!";
      onTaskCompleted(t);
    });
    showToast(`${selected.length} concluída${selected.length === 1 ? "" : "s"}`);
  } else {
    const target = dateIso || (action === "today" ? today() : action === "tomorrow" ? inDays(1) : nextWeekdayIso(1));
    selected.forEach((t) => {
      t.date = target;
      if (["Amanhã", "Depois de Amanhã"].includes(t.bucket)) t.bucket = "Caixa de entrada";
    });
    showToast(`${selected.length} reagendada${selected.length === 1 ? "" : "s"} para ${formatFullDate(target)}`);
  }
  weeklySelected = new Set();
  save();
  render();
  renderWeeklyReview();
}
function initWeeklyReview() {
  $("#weeklyReviewClose")?.addEventListener("click", closeWeeklyReview);
  $("#weeklyReviewBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeWeeklyReview(); });
  $("#weeklyReviewFinish")?.addEventListener("click", () => {
    userPreferences.lastWeeklyReview = today();
    savePreferences();
    closeWeeklyReview();
    render();
    showToast("Revisão da semana concluída ✨");
  });
  const body = $("#weeklyReviewBody");
  body?.addEventListener("change", (e) => {
    if (e.target.dataset.weeklyTask) {
      if (e.target.checked) weeklySelected.add(e.target.dataset.weeklyTask);
      else weeklySelected.delete(e.target.dataset.weeklyTask);
      renderWeeklyReview();
    } else if (e.target.id === "weeklyDateInput" && e.target.value) {
      applyWeeklyAction("date", e.target.value);
    }
  });
  body?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-weekly]");
    if (!btn) return;
    if (btn.dataset.weekly === "select-all") {
      const overdue = overdueTasks();
      weeklySelected = weeklySelected.size === overdue.length ? new Set() : new Set(overdue.map((t) => t.id));
      renderWeeklyReview();
      return;
    }
    applyWeeklyAction(btn.dataset.weekly);
  });
  $("#weeklyBannerOpen")?.addEventListener("click", openWeeklyReview);
}
// Chamada no render da tela Hoje: aparece no dia da revisão (se ainda não
// foi feita) ou quando há muitas tarefas atrasadas escondidas.
function renderWeeklyBanner() {
  const banner = $("#weeklyBanner");
  if (!banner) return;
  const overdue = overdueTasks().length;
  const isReviewDay = Boolean(userPreferences.weeklyReviewTime) && new Date().getDay() === userPreferences.weeklyReviewDay && userPreferences.lastWeeklyReview !== today();
  const show = currentView === "today" && (isReviewDay || overdue >= 3);
  banner.classList.toggle("hidden", !show);
  if (!show) return;
  $("#weeklyBannerText").textContent = isReviewDay
    ? `Hoje é dia da revisão da semana${overdue ? ` · ${overdue} ${overdue === 1 ? "tarefa atrasada" : "tarefas atrasadas"}` : ""}.`
    : `${overdue} tarefas atrasadas. Dá para reagendar todas de uma vez.`;
}

// ===== Busca geral =====
// Uma busca só para o app inteiro: tarefas, tópicos da Biblioteca de estudos
// (pelas fontes também), gastos de todos os meses e Beleza (produtos, perfumes, compras). Abre pelo 🔍 do topo, por "/"
// ou Ctrl+K. Senhas ficam de fora de propósito: o cofre é cifrado e nada dele
// deve ser lido fora da tela de Senhas.
const GLOBAL_SEARCH_PER_GROUP = 6;
let globalSearchQuery = "";

function globalSearchMatches(query, parts) {
  const hay = parts.map(normalizeSearchText).join("\n");
  return query.split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

// Grupos de resultados: { label, items: [{ title, sub, open }] }.
function globalSearchResults(raw) {
  const query = normalizeSearchText(raw);
  if (query.length < 2) return [];
  const groups = [];
  const add = (label, items) => { if (items.length) groups.push({ label, items }); };

  add("Tarefas", tasks.filter((t) => globalSearchMatches(query, [t.title, t.notes, t.bucket, ...t.steps.map((s) => s.title)]))
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.date || "9999").localeCompare(b.date || "9999"))
    .map((t) => ({
      title: t.title,
      sub: [t.done ? "concluída" : "", t.date ? formatDate(t.date) : "sem data", t.bucket].filter(Boolean).join(" · "),
      open: () => openTaskModal(t)
    })));

  add("Estudos", bibSearch(query).map((t) => {
    const m = bibMatter(t.matterId);
    const d = m && bibDiscipline(m.disciplineId);
    return {
      title: "📚 " + t.name,
      sub: [d && d.name, m && m.name, BIB_TOPIC_STATUS[t.status]].filter(Boolean).join(" · "),
      open: () => { currentView = "studies"; render(); bibGoTopic(t.id); }
    };
  }));

  const money = [];
  financeState.months.forEach((m, monthIndex) => {
    [["fixed", "Fixo"], ["variable", "Variável"]].forEach(([kind, label]) => m[kind].forEach((e) => {
      if (!globalSearchMatches(query, [e.name, e.category])) return;
      money.push({
        key: m.key,
        title: e.name || "(sem nome)",
        sub: [formatMoney(e.value), label + (e.category ? " · " + e.category : ""), monthLabelFor(m.key)].join(" · "),
        open: () => {
          currentView = "finance";
          financeJustEntered = false;
          financeActiveMonthIndex = monthIndex;
          render();
          showToast(`"${e.name}" está em ${monthLabelFor(m.key)} (${label.toLowerCase()}).`);
        }
      });
    }));
  });
  add("Finanças", money.sort((a, b) => b.key.localeCompare(a.key)));

  const openBeauty = (tab, then) => () => { currentView = "beauty"; beautyTab = tab; render(); if (then) then(); };
  add("Beleza", [
    ...beautyState.products.filter((p) => globalSearchMatches(query, [p.name, p.brand, p.category, p.active])).map((p) => ({
      title: p.name, sub: ["Produto", p.brand, p.category].filter(Boolean).join(" · "), open: openBeauty("closet", () => openBeautyProductModal(p))
    })),
    ...beautyState.perfumes.filter((p) => globalSearchMatches(query, [p.name, p.brand, p.family])).map((p) => ({
      title: p.name, sub: ["Perfume", p.brand, p.family].filter(Boolean).join(" · "), open: openBeauty("perfumes", () => openBeautyPerfumeModal(p))
    })),
    ...beautyState.shopping.filter((i) => globalSearchMatches(query, [i.name, i.brand, i.category])).map((i) => ({
      title: i.name, sub: ["Lista de compras", i.brand, i.category].filter(Boolean).join(" · "), open: openBeauty("shopping")
    }))
  ]);
  return groups;
}

function ensureGlobalSearchModal() {
  let backdrop = $("#globalSearchBackdrop");
  if (backdrop) return backdrop;
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-backdrop hidden" id="globalSearchBackdrop">
      <section class="task-modal global-search-modal" role="dialog" aria-modal="true" aria-label="Buscar no Ritmo">
        <label class="studies-search gs-input" for="globalSearchInput">
          <svg class="studies-search-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M13 13l4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          <input id="globalSearchInput" type="search" placeholder="Buscar tarefas, estudos, julgados, gastos, produtos…" autocomplete="off" aria-label="Buscar no Ritmo" />
          <button type="button" class="icon-button" data-gs-close aria-label="Fechar">×</button>
        </label>
        <div class="gs-results" id="globalSearchResults" aria-live="polite"></div>
      </section>
    </div>`);
  backdrop = $("#globalSearchBackdrop");
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-gs-close]")) return closeGlobalSearch();
    const btn = e.target.closest("[data-gs]");
    if (!btn) return;
    const [g, i] = btn.dataset.gs.split("|").map(Number);
    const item = globalSearchLast[g] && globalSearchLast[g].items[i];
    closeGlobalSearch();
    if (item) item.open();
  });
  $("#globalSearchInput").addEventListener("input", (e) => { globalSearchQuery = e.target.value; renderGlobalSearch(); });
  $("#globalSearchInput").addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); closeGlobalSearch(); }
    if (e.key === "Enter") { e.preventDefault(); backdrop.querySelector("[data-gs]")?.click(); }
  });
  return backdrop;
}

let globalSearchLast = [];
function renderGlobalSearch() {
  const out = $("#globalSearchResults");
  if (!out) return;
  const q = globalSearchQuery.trim();
  if (normalizeSearchText(q).length < 2) {
    globalSearchLast = [];
    out.innerHTML = `<p class="gs-hint">Digite pelo menos 2 letras. Dica: aperte <kbd>/</kbd> em qualquer tela para buscar. As senhas não entram na busca.</p>`;
    return;
  }
  globalSearchLast = globalSearchResults(q);
  const query = normalizeSearchText(q);
  out.innerHTML = globalSearchLast.length ? globalSearchLast.map((g, gi) => `
    <section class="gs-group">
      <h3>${escapeHtml(g.label)} <span>${g.items.length}</span></h3>
      <ul>${g.items.slice(0, GLOBAL_SEARCH_PER_GROUP).map((it, i) => `
        <li><button type="button" data-gs="${gi}|${i}"><b>${highlightSearch(it.title, query)}</b><small>${escapeHtml(it.sub)}</small></button></li>`).join("")}
      </ul>
      ${g.items.length > GLOBAL_SEARCH_PER_GROUP ? `<p class="gs-more">e mais ${g.items.length - GLOBAL_SEARCH_PER_GROUP}. Refine a busca para ver.</p>` : ""}
    </section>`).join("") : `<p class="gs-hint">Nada encontrado para "${escapeHtml(q)}".</p>`;
}

function openGlobalSearch() {
  if (!passwordReady) return;
  ensureGlobalSearchModal().classList.remove("hidden");
  const input = $("#globalSearchInput");
  input.value = globalSearchQuery;
  renderGlobalSearch();
  setTimeout(() => { input.focus(); input.select(); }, 30);
}
function closeGlobalSearch() {
  $("#globalSearchBackdrop")?.classList.add("hidden");
}

function initGlobalSearch() {
  $("#globalSearchBtn")?.addEventListener("click", openGlobalSearch);
  document.addEventListener("keydown", (e) => {
    const typing = e.target.closest && e.target.closest("input, textarea, select, [contenteditable='true']");
    if ((e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
      if ($(".modal-backdrop:not(.hidden)") && !$("#globalSearchBackdrop:not(.hidden)")) return;
      e.preventDefault();
      openGlobalSearch();
    }
  });
}
// ===== Fechar o dia =====
// Botão na tela Hoje (fica em destaque a partir das 18h). Abre uma janela com
// as tarefas que ficaram pendentes hoje (e as que já estavam atrasadas). Cada item vai, num toque, para amanhã,
// para outro dia ou para "sem data"; tarefa repetida pode "pular" para a
// próxima vez. Em cima, o que foi feito hoje.
const CLOSE_DAY_HOUR = 18;

// Tudo o que está pendente até hoje (os blocos de estudo se adiam na Biblioteca).
function closeDayItems() {
  const now = today();
  const items = [];
  tasks.filter((t) => !t.done && ((t.date && t.date <= now) || (!t.date && t.bucket === "Hoje")))
    .sort((a, b) => (a.date || now).localeCompare(b.date || now) || (a.time || "").localeCompare(b.time || ""))
    .forEach((t) => items.push({ kind: "task", id: t.id, title: t.title, late: Boolean(t.date && t.date < now), repeat: ["daily", "weekly", "monthly"].includes(t.repeat), sub: [t.date && t.date < now ? "atrasada desde " + formatDate(t.date) : "", t.time, t.bucket && !["Hoje", "Caixa de entrada"].includes(t.bucket) ? t.bucket : ""].filter(Boolean).join(" · ") }));
  return items;
}

function closeDayDoneToday() {
  const now = today();
  const isToday = (ms) => ms && toIsoDate(new Date(ms)) === now;
  const doneTasks = tasks.filter((t) => t.done && isToday(t.completedAt)).length;
  return { doneTasks, reviews: bibReviewsDoneOn(now) };
}

function updateCloseDayButton() {
  const btn = $("#closeDayBtn");
  if (!btn) return;
  const show = currentView === "today" && passwordReady;
  btn.classList.toggle("hidden", !show);
  if (!show) return;
  const n = closeDayItems().length;
  btn.classList.toggle("evening", new Date().getHours() >= CLOSE_DAY_HOUR);
  btn.textContent = n ? `🌙 Fechar o dia · ${plural(n, "pendente", "pendentes")}` : "🌙 Fechar o dia";
}

function ensureCloseDayModal() {
  let backdrop = $("#closeDayBackdrop");
  if (backdrop) return backdrop;
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-backdrop hidden" id="closeDayBackdrop">
      <section class="task-modal close-day-modal" role="dialog" aria-modal="true" aria-labelledby="closeDayTitle">
        <div class="modal-header">
          <div><p class="debt-pay-eyebrow" id="closeDayDate"></p><h2 id="closeDayTitle">Fechar o dia</h2></div>
          <button type="button" class="icon-button" data-cd-close aria-label="Fechar">×</button>
        </div>
        <p class="cd-summary" id="closeDaySummary"></p>
        <div id="closeDayList"></div>
        <div class="modal-actions" style="display: flex; justify-content: flex-end; gap: 8px;">
          <button type="button" class="secondary-button" data-cd-close>Fechar</button>
          <button type="button" class="primary-button" data-cd-all>Tudo para amanhã</button>
        </div>
      </section>
    </div>`);
  backdrop = $("#closeDayBackdrop");
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-cd-close]")) return closeCloseDay();
    if (e.target.closest("[data-cd-all]")) return closeDayMoveAll();
    // O campo de data fica invisível sobre o 📅: abre o calendário do aparelho.
    if (e.target.matches("[data-cd-date]")) { try { e.target.showPicker(); } catch {} return; }
    const btn = e.target.closest("[data-cd]");
    if (!btn) return;
    const row = btn.closest("[data-cd-item]");
    const [kind, ...rest] = row.dataset.cdItem.split(":");
    closeDayAct(kind, rest.join(":"), btn.dataset.cd);
  });
  backdrop.addEventListener("change", (e) => {
    const input = e.target.closest("[data-cd-date]");
    if (!input || !input.value) return;
    const row = input.closest("[data-cd-item]");
    const [kind, ...rest] = row.dataset.cdItem.split(":");
    closeDayAct(kind, rest.join(":"), "date", input.value);
  });
  return backdrop;
}

function openCloseDay() {
  ensureCloseDayModal().classList.remove("hidden");
  renderCloseDay();
}
function closeCloseDay() {
  $("#closeDayBackdrop")?.classList.add("hidden");
  render();
}

function renderCloseDay() {
  const backdrop = $("#closeDayBackdrop");
  if (!backdrop || backdrop.classList.contains("hidden")) return;
  const items = closeDayItems();
  const done = closeDayDoneToday();
  const dateLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  $("#closeDayDate").textContent = dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1);
  const doneParts = [done.doneTasks ? plural(done.doneTasks, "tarefa concluída", "tarefas concluídas") : "", done.reviews ? plural(done.reviews, "revisão feita", "revisões feitas") : ""].filter(Boolean);
  $("#closeDaySummary").textContent = (doneParts.length ? `Hoje: ${doneParts.join(" e ")}. ` : "") +
    (items.length ? `${items.length === 1 ? "Ficou 1 item" : `Ficaram ${items.length} itens`} para decidir:` : "Nada pendente. Bom descanso! 🌙");
  const tomorrow = addDaysIso(today(), 1);
  $("#closeDayList").innerHTML = items.length ? `<ul class="cd-list">${items.map((it) => `
    <li data-cd-item="${it.kind}:${escapeHtml(it.id)}" class="${it.late ? "late" : ""}">
      <div class="cd-what"><b>${escapeHtml(it.title)}</b>${it.sub ? `<small>${escapeHtml(it.sub)}</small>` : ""}</div>
      <div class="cd-actions">
        <button type="button" class="hj-btn" data-cd="done" title="Marcar como feita">✓ Feita</button>
        <button type="button" class="hj-btn primary" data-cd="tomorrow">Amanhã</button>
        <label class="cd-date" title="Outro dia"><span>📅</span><input type="date" data-cd-date min="${tomorrow}" aria-label="Outro dia para ${escapeHtml(it.title)}" /></label>
        ${it.repeat ? `<button type="button" class="hj-btn" data-cd="skip">Pular</button>` : ""}
        <button type="button" class="hj-btn" data-cd="nodate">Sem data</button>
      </div>
    </li>`).join("")}</ul>` : "";
  backdrop.querySelector("[data-cd-all]").classList.toggle("hidden", !items.length);
}

// Muda o dia de um item sem salvar nem redesenhar (closeDayAct e "Tudo para
// amanhã" salvam uma vez no fim).
function closeDaySetDate(kind, id, iso) {
  const t = tasks.find((x) => x.id === id);
  if (!t) return false;
  t.date = iso;
  t.slot = "";
  t.routineOrder = undefined;
  if (WEEK_PLAN_TIME_BUCKETS.includes(t.bucket)) t.bucket = iso ? "Esta Semana" : "Caixa de entrada";
  return true;
}

function closeDayAct(kind, id, action, value) {
  const tomorrow = addDaysIso(today(), 1);
  if (action === "done") {
    toggleTask(id);
  } else {
    let iso = action === "tomorrow" ? tomorrow : action === "date" ? value : "";
    if (action === "skip") {
      const t = tasks.find((x) => x.id === id);
      iso = t ? nextRecurrenceDate(t.date || today(), t.repeat) : "";
      for (let guard = 0; iso && iso <= today() && guard < 400; guard++) iso = nextRecurrenceDate(iso, t.repeat);
    }
    if (!closeDaySetDate(kind, id, iso)) return;
    save();
  }
  render();
  renderCalendar();
  renderCloseDay();
}

function closeDayMoveAll() {
  const tomorrow = addDaysIso(today(), 1);
  const items = closeDayItems();
  let changed = false;
  items.forEach((it) => { if (closeDaySetDate(it.kind, it.id, tomorrow)) changed = true; });
  if (changed) save();
  render();
  renderCalendar();
  renderCloseDay();
  showToast(`${plural(items.length, "item foi", "itens foram")} para amanhã. Bom descanso! 🌙`);
}

function initCloseDay() {
  $("#closeDayBtn")?.addEventListener("click", openCloseDay);
}
// ===== Cartão "Seu dia" (tela Hoje) =====
// Junta num lugar só o que está espalhado por várias telas: rotina de skin
// care, perfume sugerido, revisões que vencem e contas
// e parcelas do dia, com os botões para resolver ali mesmo.
function yourDayItems() {
  const iso = today();
  const now = new Date();
  const items = [];

  [["am", "☀️", "Rotina da manhã"], ["pm", "🌙", "Rotina da noite"]].forEach(([period, icon, label]) => {
    const steps = beautyStepsFor(period, now);
    if (!steps.length) return;
    const done = beautyDoneIds(iso);
    const count = steps.filter((s) => done.includes(s.id)).length;
    const complete = count === steps.length;
    items.push({
      icon,
      text: `${label} · ${count}/${steps.length}`,
      done: complete,
      kind: "routine",
      doneText: label + " completa",
      action: complete ? null : { label: "Marquei a rotina", yd: "routine", id: period }
    });
  });

  const wornToday = beautyState.perfumes.find((p) => p.wears.includes(iso));
  if (wornToday) {
    items.push({ icon: "🌸", kind: "perfume", done: true, doneText: "Perfume de hoje: " + wornToday.name });
  } else {
    const suggestion = perfumeSuggestions();
    const pick = suggestion.list[0];
    if (pick) {
      items.push({
        icon: "🌸",
        kind: "perfume",
        text: `Perfume: ${pick.name} · dia de ${suggestion.band.label}, ${Math.round(suggestion.temp)}°${suggestion.fromDay ? " de média" : ""}`,
        action: { label: "Usei hoje", yd: "perfume", id: pick.id }
      });
    }
  }


  const dueToday = bibReviewsDueOn(iso);
  const overdue = bibReviewsLateOn(iso);
  if (dueToday || overdue) {
    items.push({
      icon: "🔁",
      kind: "reviews",
      text: plural(dueToday + overdue, "revisão", "revisões") + (overdue ? ` (${plural(overdue, "atrasada", "atrasadas")})` : ""),
      action: { label: "Revisar", yd: "reviews" }
    });
  }

  const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
  if (month) {
    month.fixed.forEach((e) => {
      if (!e.dueDay || e.paid) return;
      const due = toIsoDate(financeDueDate(month.key, e.dueDay));
      if (due > iso) return;
      items.push({
        icon: "💸",
        text: `${e.name || "Conta"} · ${formatMoney(e.value)} ${due === iso ? "vence hoje" : "venceu " + formatShortDate(due)}`,
        alert: due < iso,
        action: { label: "Paguei", yd: "bill", id: e.id }
      });
    });
  }
  (financeState.debts || []).forEach((d) => {
    const days = debtDueDays(d);
    if (days === null || days > 0 || !d.installment || debtMatchingFixed(d, month)) return;
    items.push({
      icon: "🧾",
      text: `Parcela ${d.name} · ${formatMoney(d.installment)} ${days === 0 ? "vence hoje" : "atrasada"}`,
      alert: days < 0,
      action: { label: "Paguei", yd: "debt", id: d.id }
    });
  });

  return items;
}

function renderYourDay() {
  const card = $("#yourDayCard");
  if (!card) return;
  let items = currentView === "today" && passwordReady ? yourDayItems() : [];
  // Na tela Hoje em blocos, rotina e perfume estão nos blocos e o estudo no
  // quadro à parte: aqui ficam contas e parcelas.
  if (routineUsesLayout()) items = items.filter((i) => !["routine", "perfume", "reviews"].includes(i.kind));
  card.classList.toggle("hidden", !items.length);
  if (!items.length) { card.innerHTML = ""; return; }
  const pending = items.filter((i) => !i.done).length;
  card.innerHTML = `
    <header class="yd-head">
      <span class="focus-label">SEU DIA</span>
      <small>${pending ? plural(pending, "coisa para resolver", "coisas para resolver") : "Tudo em dia ✨"}</small>
    </header>
    <ul class="yd-list">${items.map((i) => `
      <li class="yd-item${i.done ? " done" : ""}${i.alert ? " alert" : ""}">
        <span class="yd-icon" aria-hidden="true">${i.done ? "✓" : i.icon}</span>
        <span class="yd-text">${escapeHtml(i.done ? i.doneText : i.text)}</span>
        ${i.action ? `<button type="button" class="yd-btn" data-yd="${i.action.yd}"${i.action.id ? ` data-id="${escapeHtml(i.action.id)}"` : ""}>${escapeHtml(i.action.label)}</button>` : ""}
      </li>`).join("")}</ul>`;
}

function initYourDay() {
  $("#yourDayCard")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-yd]");
    if (!btn) return;
    const id = btn.dataset.id || "";
    const iso = today();
    switch (btn.dataset.yd) {
      case "routine": {
        const done = new Set(beautyDoneIds(iso));
        beautyStepsFor(id, new Date()).forEach((s) => done.add(s.id));
        beautyState.routineLog[iso] = [...done];
        saveBeauty();
        updateBeautyNavCount();
        showToast("Rotina completa ✨");
        break;
      }
      case "perfume": {
        const p = beautyState.perfumes.find((x) => x.id === id);
        if (!p) return;
        if (!p.wears.includes(iso)) p.wears = [...p.wears, iso].sort();
        saveBeauty();
        showToast(`Marcado: ${p.name} hoje`);
        break;
      }

      case "reviews":
        currentView = "studies";
        studiesTab = "bhoje";
        render();
        return;
      case "bill": {
        const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
        const entry = month && month.fixed.find((e) => e.id === id);
        if (!entry) return;
        entry.paid = true;
        saveFinance();
        showToast(`"${entry.name || "Conta"}" marcada como paga`);
        break;
      }
      case "debt": {
        const debt = (financeState.debts || []).find((d) => d.id === id);
        if (debt) openDebtPayModal(debt);
        return;
      }
      default:
        return;
    }
    renderYourDay();
  });
}
// ===== Google Agenda =====
// A conexão (refresh token) fica no servidor (função "google-agenda"). O app
// manda as tarefas com data e horário; o servidor cria/atualiza/apaga os eventos,
// devolve os outros eventos da agenda e as edições feitas no Google.
const GCAL_ENDPOINT = aiFunctionUrl("google-agenda");
let gcalSyncTimer = null;
let gcalSyncing = false;
const pendingGoogleStatus = new URLSearchParams(location.search).get("google") || "";

function gcalKey() { return "ritmo-gcal-v1:" + (authUser ? authUser.uid : "anon"); }
function gcalState() {
  try { return JSON.parse(localStorage.getItem(gcalKey()) || "null") || { connected: false, events: [] }; }
  catch { return { connected: false, events: [] }; }
}
function gcalSave(patch) {
  const next = { ...gcalState(), ...patch };
  try { localStorage.setItem(gcalKey(), JSON.stringify(next)); } catch {}
  return next;
}
async function gcalCall(body) {
  const response = await fetch(GCAL_ENDPOINT, { method: "POST", headers: await aiRequestHeaders(), body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || "Erro no Google Agenda."), { code: data.code });
  return data;
}
function gcalEventsOn(iso) {
  const state = gcalState();
  if (!state.connected) return [];
  return (state.events || [])
    .filter((ev) => ev.allDay ? (iso >= ev.date && iso < (ev.endDate || ev.date) || iso === ev.date) : ev.date === iso)
    .sort((a, b) => (a.time || "").localeCompare(b.time || ""));
}

async function gcalRefreshStatus() {
  if (!authUser || isOffline()) return;
  try {
    const status = await gcalCall({ action: "status" });
    gcalSave({ connected: status.connected, email: status.email, lastSync: status.lastSync, error: "" });
    if (status.connected) gcalSyncSoon(3000);
  } catch (error) {
    gcalSave({ error: error.code === "not-configured" ? "not-configured" : "" });
  }
  if (currentView === "calendar") renderGoogleCalendarBar();
}

function gcalSyncSoon(delay = 20000) {
  if (!authUser || !gcalState().connected) return;
  clearTimeout(gcalSyncTimer);
  gcalSyncTimer = setTimeout(gcalSync, delay);
}

async function gcalSync(manual = false) {
  if (gcalSyncing || !authUser || !stateHydrated || isOffline() || !gcalState().connected) return;
  gcalSyncing = true;
  if (currentView === "calendar") renderGoogleCalendarBar();
  try {
    const payload = tasks
      .filter((t) => t.date && t.time && t.title)
      .map((t) => ({ id: t.id, title: t.title, date: t.date, time: t.time, notes: t.notes || "" }));
    const result = await gcalCall({ action: "sync", tasks: payload, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo" });
    if (!result.connected) {
      gcalSave({ connected: false, events: [], error: "revoked" });
      if (manual) showToast("A permissão do Google Agenda foi removida. Conecte de novo.");
      return;
    }
    let changed = 0;
    (result.taskUpdates || []).forEach((u) => {
      const task = tasks.find((t) => t.id === u.id);
      if (!task) return;
      task.title = u.title;
      task.date = u.date;
      task.time = u.time;
      changed++;
    });
    gcalSave({ connected: true, email: result.email, events: result.events || [], lastSync: new Date().toISOString(), error: "" });
    if (changed) {
      save();
      showToast(`${changed === 1 ? "1 tarefa atualizada" : changed + " tarefas atualizadas"} a partir do Google Agenda`);
    } else if (manual) {
      showToast("Google Agenda sincronizado");
    }
    if (result.more) gcalSyncSoon(5000);
    render();
  } catch (error) {
    console.warn("Sincronização com o Google Agenda falhou:", error);
    gcalSave({ error: error.code === "not-configured" ? "not-configured" : "sync" });
    if (manual) alert("Não foi possível sincronizar com o Google Agenda: " + error.message);
  } finally {
    gcalSyncing = false;
    if (currentView === "calendar") renderGoogleCalendarBar();
  }
}

async function gcalConnect() {
  try {
    const { url } = await gcalCall({ action: "auth-url", returnTo: location.origin });
    location.href = url;
  } catch (error) {
    alert(error.code === "not-configured"
      ? "A conexão com o Google Agenda ainda não foi configurada no servidor. Falta cadastrar o app no Google Cloud (passo a passo enviado no chat)."
      : "Não foi possível abrir a conexão com o Google: " + error.message);
  }
}

async function gcalDisconnect() {
  if (!confirm("Desconectar o Google Agenda? Os eventos já criados continuam na sua agenda, mas deixam de ser atualizados pelo Ritmo.")) return;
  try {
    await gcalCall({ action: "disconnect" });
    gcalSave({ connected: false, events: [], email: "", lastSync: null, error: "" });
    render();
    showToast("Google Agenda desconectado");
  } catch (error) {
    alert("Não foi possível desconectar: " + error.message);
  }
}

// Enquanto o app não estiver cadastrado no Google Cloud (segredos no servidor),
// a barra fica escondida em vez de oferecer um "Conectar" que só dá erro.
// A checagem é feita uma vez por sessão.
let gcalServerConfigured = (() => {
  try { const v = sessionStorage.getItem("ritmo-gcal-configured"); return v === null ? null : v === "1"; } catch (e) { return null; }
})();
let gcalProbeTried = false;
async function gcalProbeServer() {
  if (gcalServerConfigured !== null || gcalProbeTried || !authUser || isOffline()) return;
  gcalProbeTried = true;
  try {
    await gcalCall({ action: "status" });
    gcalServerConfigured = true;
  } catch (error) {
    if (error && error.code === "not-configured") gcalServerConfigured = false;
  }
  if (gcalServerConfigured !== null) {
    try { sessionStorage.setItem("ritmo-gcal-configured", gcalServerConfigured ? "1" : "0"); } catch (e) {}
    if (currentView === "calendar") renderGoogleCalendarBar();
  }
}

function renderGoogleCalendarBar() {
  const bar = $("#gcalBar");
  if (!bar) return;
  const state = gcalState();
  const hideBar = !state.connected && gcalServerConfigured !== true;
  bar.classList.toggle("hidden", hideBar);
  if (!state.connected && gcalServerConfigured === null) gcalProbeServer();
  const ago = state.lastSync ? Math.round((Date.now() - Date.parse(state.lastSync)) / 60000) : null;
  const agoText = ago === null ? "" : ago < 1 ? "agora" : ago < 60 ? `há ${ago} min` : `há ${Math.round(ago / 60)} h`;
  if (!state.connected) {
    bar.innerHTML = `
      <span class="gcal-logo" aria-hidden="true">G</span>
      <div class="gcal-text"><strong>Google Agenda</strong><small>${state.error === "revoked" ? "A permissão foi removida na conta Google. Conecte de novo." : "Tarefas com horário viram eventos, e sua agenda aparece aqui."}</small></div>
      <button type="button" class="primary-button gcal-btn" data-gcal="connect">Conectar</button>`;
  } else {
    bar.innerHTML = `
      <span class="gcal-logo on" aria-hidden="true">G</span>
      <div class="gcal-text"><strong>Google Agenda${state.email ? " · " + escapeHtml(state.email) : ""}</strong><small>${gcalSyncing ? "Sincronizando…" : state.error === "sync" ? "Última sincronização falhou." : agoText ? "Sincronizado " + agoText : "Conectado"}</small></div>
      <button type="button" class="secondary-button gcal-btn" data-gcal="sync" ${gcalSyncing ? "disabled" : ""}>Sincronizar</button>
      <button type="button" class="gcal-link" data-gcal="disconnect">Desconectar</button>`;
  }
  const dayWrap = $("#gcalDayEvents");
  if (dayWrap) {
    const events = gcalEventsOn(calSelectedDate);
    dayWrap.classList.toggle("hidden", !events.length);
    dayWrap.innerHTML = events.length ? `
      <h3>Na sua agenda Google · ${escapeHtml(formatFullDate(calSelectedDate))}</h3>
      <ul>${events.map((ev) => `
        <li>
          <span class="gcal-time">${ev.allDay ? "Dia todo" : escapeHtml(ev.time + (ev.endTime && ev.endDate === ev.date ? "–" + ev.endTime : ""))}</span>
          <span class="gcal-title">${escapeHtml(ev.title)}${ev.location ? `<small>${escapeHtml(ev.location)}</small>` : ""}</span>
          ${ev.link ? `<a href="${escapeHtml(ev.link)}" target="_blank" rel="noopener" class="gcal-open">Abrir</a>` : ""}
        </li>`).join("")}</ul>` : "";
  }
}

function initGoogleCalendar() {
  $("#gcalBar")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-gcal]");
    if (!btn) return;
    if (btn.dataset.gcal === "connect") gcalConnect();
    if (btn.dataset.gcal === "sync") gcalSync(true);
    if (btn.dataset.gcal === "disconnect") gcalDisconnect();
  });
  setInterval(() => gcalSyncSoon(1000), 15 * 60 * 1000);
  window.addEventListener("online", () => gcalSyncSoon(4000));
}

// ---- Abrir a tela certa ao tocar numa notificação ----
let pendingDeepLink = new URLSearchParams(location.search).get("abrir") || "";
function openDeepLink(target) {
  if (!target) return;
  if (!passwordReady) { pendingDeepLink = target; return; }
  pendingDeepLink = "";
  if (location.search.includes("abrir=")) history.replaceState(null, "", location.pathname);
  const views = { financas: "finance", beleza: "beauty", revisoes: "studies", hoje: "today", senhas: "vault" };
  // Atalhos do ícone do app (manifest.json → shortcuts).
  if (target === "nova-tarefa") { currentView = "today"; render(); openTaskModal(); return; }
  if (target === "novo-gasto") {
    currentView = "finance";
    financeJustEntered = true;
    render();
    addFinanceEntry("variable");
    return;
  }
  if (target === "compras") { currentView = "beauty"; beautyTab = "shopping"; render(); return; }
  if (target === "revisao-semanal") { currentView = "today"; render(); openWeeklyReview(); return; }

  if (target === "agenda") {
    currentView = "calendar";
    render();
    const messages = {
      ok: "Google Agenda conectado. Sincronizando suas tarefas…",
      negado: "A conexão com o Google Agenda foi cancelada.",
      expirado: "O pedido de conexão expirou. Tente conectar de novo.",
      "sem-permissao-offline": "O Google não liberou o acesso contínuo. Remova o Ritmo em myaccount.google.com/permissions e conecte de novo.",
      erro: "Não foi possível concluir a conexão com o Google Agenda."
    };
    if (pendingGoogleStatus === "ok") { gcalSave({ connected: true, error: "" }); gcalRefreshStatus(); gcalSync(); }
    if (messages[pendingGoogleStatus]) showToast(messages[pendingGoogleStatus]);
    return;
  }
  if (views[target]) {
    currentView = views[target];
    if (target === "revisoes") studiesTab = "bhoje";
    if (target === "financas") financeJustEntered = true;
    render();
  }
}
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data && event.data.type === "OPEN_TARGET") openDeepLink(event.data.target);
  });
}

// Ao entrar: confere se a inscrição deste aparelho ainda existe (o navegador
// pode tê-la descartado) e reenvia ao servidor para mantê-la associada à conta.
async function refreshPushSubscription() {
  updatePushButton();
  if (!authUser || !pushSupportedHere() || !isPushEnabledHere()) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription || Notification.permission !== "granted") {
      localStorage.removeItem(pushEnabledKey());
      updatePushButton();
      return;
    }
    await callPushFunction({ action: "subscribe", subscription: subscription.toJSON() });
    localStorage.setItem(pushEnabledKey(), subscription.endpoint);
  } catch (error) {
    console.warn("Não foi possível atualizar a inscrição de push:", error);
  }
}

function openTaskModal(task, preset) {
  const isEditing = Boolean(task);
  $("#modalTitle").textContent = isEditing ? "Editar tarefa" : "Nova tarefa";
  $("#taskId").value = task?.id || "";
  $("#taskName").value = task?.title || "";
  
  let defaultDate = "";
  if (currentView === "calendar") {
    defaultDate = calSelectedDate;
  } else if (currentView === "today") {
    defaultDate = today();
  }
  
  if (preset && preset.date) defaultDate = preset.date;
  $("#taskDate").value = task?.date || defaultDate;
  $("#taskTime").value = task?.time || "";
  $("#taskPriority").value = task?.priority || "medium";
  $("#taskReminder").value = task?.reminder || "none";

  let defaultBucket = "Hoje";
  if (currentView === "week") {
    defaultBucket = "Esta Semana";
  } else if (currentView === "calendar") {
    defaultBucket = "";
  }

$("#taskBucket").value = task?.bucket || defaultBucket;
  const bucketEl = $("#taskBucket");
  bucketEl.onchange = () => { if (bucketEl.value === "Amanhã") $("#taskDate").value = inDays(1); };
  $("#taskNotes").value = task?.notes || "";
  $("#taskRepeat").value = task?.repeat || "none";
  draftSteps = task ? structuredClone(task.steps) : [];
  renderStepEditor();
  resetTaskSlotPicker(task, preset);
  $("#deleteTaskBtn").classList.toggle("hidden", !isEditing);
  $("#modalBackdrop").classList.remove("hidden");
  setTimeout(() => $("#taskName").focus(), 50);
}

function closeTaskModal() {
  $("#modalBackdrop").classList.add("hidden");
  $("#taskForm").reset();
  draftSteps = [];
}

function addStep() {
  const input = $("#newStepInput");
  const title = input.value.trim();
  if (!title) return input.focus();
  draftSteps.push({ id: makeId(), title, done: false, group: "" });
  input.value = "";
  renderStepEditor();
  input.focus();
}

function submitTask(event) {
  event.preventDefault();
  const id = $("#taskId").value;
  const data = {
    title: $("#taskName").value.trim(),
    date: $("#taskDate").value,
    time: $("#taskTime").value,
    priority: $("#taskPriority").value,
    reminder: $("#taskReminder").value,
    bucket: $("#taskBucket").value.trim() || "Caixa de entrada",
    notes: $("#taskNotes").value.trim(),
    repeat: $("#taskRepeat").value,
    slot: taskSlotValue(),
    steps: draftSteps.map((step) => ({ ...step, title: step.title.trim() })).filter((step) => step.title)
  };
  if (!data.title) return;
  if (data.bucket === "Amanhã" && !data.date) data.date = inDays(1);
  const oldTask = id ? tasks.find((task) => task.id === id) : null;
  if (oldTask) {
    Object.assign(oldTask, data);
  } else if (id) {
    // A tarefa foi excluída em outro aparelho com a janela aberta: o que a
    // pessoa acabou de salvar não se perde (antes dava erro e a janela travava).
    tasks.unshift(normalizeTask({ id, ...data, done: false }));
  } else {
    tasks.unshift(normalizeTask({ id: makeId(), ...data, done: false }));
  }
  save();
  closeTaskModal();
  render();
}

function deleteTask() {
  const id = $("#taskId").value;
  if (!id) return;
  tasks = tasks.filter((task) => task.id !== id);
  save();
  closeTaskModal();
  render();
}

// "Baixar meus dados": um arquivo com todas as seções da conta. Usa a versão
// deste aparelho quando ela já está sincronizada (inclui o que ainda não
// subiu) e busca na nuvem as seções que o app não carrega, como a Saúde
// arquivada. As senhas vão como estão guardadas: cifradas, só abrem com a
// senha mestra.
async function exportAllData() {
  const button = $("#exportBtn");
  if (button) button.disabled = true;
  try {
    const sections = {};
    for (const { id, label } of BACKUP_SECTIONS) {
      let data = SYNCED_DOC_IDS.includes(id) && docHydrated(id) ? localDocData(id) : null;
      if (data == null) data = await fsPull(id).catch(() => null);
      if (data == null && SYNCED_DOC_IDS.includes(id)) data = localDocData(id);
      if (data != null) sections[id] = { label, data };
    }
    const file = {
      app: "Ritmo",
      version: 4,
      exportedAt: new Date().toISOString(),
      note: "Seção 7 (Senhas): conteúdo cifrado; só abre com a senha mestra.",
      sections
    };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
    link.download = "ritmo-meus-dados-" + today() + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    showToast(Object.keys(sections).length + " seções salvas no arquivo");
    return file;
  } finally {
    if (button) button.disabled = false;
  }
}

let toastTimeout;
function showToast(message) {
  const toast = $("#toastNotification");
  if (!toast) return;
  toast.innerHTML = `<span>✅</span> <span>${escapeHtml(message)}</span>`;
  toast.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toast.classList.remove("show");
  }, 2400);
}

function moveTaskToBucket(taskId, targetBucket) {
  const task = tasks.find((item) => item.id === taskId);
  if (!task) return;
  
  const wasDone = task.done;
  if (targetBucket === "Feito!") {
    task.done = true;
    task.lastBucket = task.bucket !== "Feito!" ? task.bucket : (task.lastBucket || "Hoje");
    task.bucket = "Feito!";
  } else {
    task.done = false;
    task.bucket = targetBucket;
  }

  showToast(`Tarefa movida para "${targetBucket}"`);
  if (!wasDone && task.done) onTaskCompleted(task);
  save();
  render();
}

let listDragTaskId = null;

function reorderTaskInList(draggedId, targetId, after) {
  const d = tasks.find((x) => x.id === draggedId);
  const t = tasks.find((x) => x.id === targetId);
  if (!d || !t || d.id === t.id) return;
  // Na tela Hoje em blocos a ordem é a da rotina, sem mexer na lista da tarefa.
  if (routineUsesLayout()) {
    reorderRoutineTask(draggedId, targetId, after);
    return;
  }

  const targetDone = Boolean(t.done);
  const bucket = t.bucket === "Feito!" ? t.bucket : t.bucket;
  const wasDone = Boolean(d.done);
  d.bucket = bucket;
  d.done = t.done;
  if (bucket === "Feito!") d.done = true;
  if (!wasDone && d.done) onTaskCompleted(d);
  if (d.done) d.lastBucket = d.lastBucket || d.bucket;
  else d.lastBucket = "";

  const scope = tasks.filter((x) => x.bucket === bucket && Boolean(x.done) === targetDone);
  scope.sort((a, b) => (Number.isFinite(a.order) ? a.order : Infinity) - (Number.isFinite(b.order) ? b.order : Infinity));
  const idx = scope.findIndex((x) => x.id === draggedId);
  if (idx >= 0) scope.splice(idx, 1);
  const tIdx = scope.findIndex((x) => x.id === targetId);
  if (tIdx < 0) return;
  scope.splice(tIdx + (after ? 1 : 0), 0, d);
  scope.forEach((x, i) => { x.order = i + 1; });

  save();
  render();
}

function setupSidebarDropTargets() {
  $$(".nav-item").forEach((button) => {
    const view = button.dataset.view;
    let targetBucketName = null;
    if (view === "today") targetBucketName = "Hoje";
    else if (view === "week") targetBucketName = "Esta Semana";

    if (!targetBucketName) return;

    button.addEventListener("dragover", (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      button.classList.add("drag-over");
    });

    button.addEventListener("dragleave", (event) => {
      if (!button.contains(event.relatedTarget)) {
        button.classList.remove("drag-over");
      }
    });

    button.addEventListener("drop", (event) => {
      event.preventDefault();
      button.classList.remove("drag-over");
      const taskId = event.dataTransfer.getData("text/plain");
      if (taskId) {
        moveTaskToBucket(taskId, targetBucketName);
      }
    });
  });
}

let touchDragTaskId = null;
let touchGhostEl = null;
let currentTouchTargetBtn = null;
let currentTouchTargetItem = null;
let currentTouchZone = null; // bloco da rotina (tela Hoje) sob o dedo

function setupTouchDrag(item, task) {
  let startX = 0, startY = 0, isDragging = false;

  item.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    startX = touch.clientX;
    startY = touch.clientY;
    isDragging = false;
  }, { passive: true });

  item.addEventListener("touchmove", (event) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;

    if (!isDragging && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
      isDragging = true;
      touchDragTaskId = task.id;
      item.classList.add("dragging");

      touchGhostEl = document.createElement("div");
      touchGhostEl.className = "touch-drag-ghost";
      touchGhostEl.textContent = task.title;
      document.body.appendChild(touchGhostEl);
    }

    if (isDragging && touchGhostEl) {
      touchGhostEl.style.left = touch.clientX + "px";
      touchGhostEl.style.top = touch.clientY + "px";

      const elemBelow = document.elementFromPoint(touch.clientX, touch.clientY);
      const navBtn = elemBelow?.closest(".nav-item");

      if (currentTouchTargetBtn && currentTouchTargetBtn !== navBtn) {
        currentTouchTargetBtn.classList.remove("drag-over");
      }

      if (navBtn && (navBtn.dataset.view === "today" || navBtn.dataset.view === "week" || navBtn.dataset.bucket)) {
        navBtn.classList.add("drag-over");
        currentTouchTargetBtn = navBtn;
      } else {
        currentTouchTargetBtn = null;
      }

      const taskItem = elemBelow?.closest(".task-item");
      if (taskItem && taskItem.dataset.taskid && taskItem.dataset.taskid !== touchDragTaskId) {
        $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
        currentTouchTargetItem = taskItem;
        const rect = taskItem.getBoundingClientRect();
        const after = touch.clientY - rect.top > rect.height / 2;
        taskItem.classList.toggle("drop-after", after);
        taskItem.classList.toggle("drop-before", !after);
      } else if (taskItem && taskItem.dataset.taskid === touchDragTaskId) {
        currentTouchTargetItem = null;
        $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
      }

      currentTouchZone = !taskItem && routineUsesLayout() ? routineDropZone(elemBelow) : null;
      $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
      if (currentTouchZone) {
        currentTouchTargetItem = null;
        $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
        currentTouchZone.el.classList.add("rt-drop-zone");
      }
    }
  }, { passive: true });

  item.addEventListener("touchend", () => {
    if (isDragging) {
      item.classList.remove("dragging");
      if (touchGhostEl) {
        touchGhostEl.remove();
        touchGhostEl = null;
      }
      if (currentTouchTargetItem && touchDragTaskId) {
        const after = currentTouchTargetItem.classList.contains("drop-after");
        reorderTaskInList(touchDragTaskId, currentTouchTargetItem.dataset.taskid, after);
      } else if (currentTouchZone && touchDragTaskId) {
        reorderRoutineTask(touchDragTaskId, null, false, currentTouchZone.slot);
      }
      $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
      $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
      currentTouchTargetItem = null;
      currentTouchZone = null;
      if (currentTouchTargetBtn) {
        currentTouchTargetBtn.classList.remove("drag-over");
        const view = currentTouchTargetBtn.dataset.view;
        let targetBucketName = null;
        if (view === "today") targetBucketName = "Hoje";
        else if (view === "week") targetBucketName = "Esta Semana";

        if (targetBucketName && touchDragTaskId) {
          moveTaskToBucket(touchDragTaskId, targetBucketName);
        }
        currentTouchTargetBtn = null;
      }
      touchDragTaskId = null;
      isDragging = false;
    }
  });

  item.addEventListener("touchcancel", () => {
    if (isDragging) {
      item.classList.remove("dragging");
      if (touchGhostEl) touchGhostEl.remove();
      if (currentTouchTargetBtn) currentTouchTargetBtn.classList.remove("drag-over");
      $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
      touchDragTaskId = null;
      touchGhostEl = null;
      currentTouchTargetBtn = null;
      currentTouchTargetItem = null;
      currentTouchZone = null;
      $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
      isDragging = false;
    }
  });
}

function syncBucketsWithTasks() {
  const existingNames = new Set(userBuckets.map((b) => b.name));
  const ignored = new Set(["Hoje", "Esta Semana", "Caixa de entrada"]);
  let changed = false;
  tasks.forEach((t) => {
    if (t.bucket && !ignored.has(t.bucket) && !existingNames.has(t.bucket)) {
      const feitoIndex = userBuckets.findIndex((b) => b.name === "Feito!");
      if (feitoIndex !== -1) {
        userBuckets.splice(feitoIndex, 0, { name: t.bucket, icon: "📁" });
      } else {
        userBuckets.push({ name: t.bucket, icon: "📁" });
      }
      existingNames.add(t.bucket);
      changed = true;
    }
  });
  if (changed) saveBuckets();
}

function updateBucketOptions() {
  const datalist = $("#taskBucketOptions");
  if (!datalist) return;
  datalist.innerHTML = "";
  const allNames = ["Hoje", "Esta Semana", ...userBuckets.map((b) => b.name)];
  const unique = [...new Set(allNames)];
  unique.forEach((name) => {
    const opt = document.createElement("option");
    opt.value = name;
    datalist.appendChild(opt);
  });
}

// A lista continua gravada na tarefa (campo oculto no modal, ainda usado para
// sugerir o bloco), mas não aparece mais para editar nem tem telas no menu.
function refreshListOptions() {
  updateBucketOptions();
}
function updateSyncIndicator(isOnline, text) {
  const syncStatus = $("#syncStatus");
  if (!syncStatus) return;
  // Sem internet nada é "sincronizado", mesmo que uma gravação tenha "terminado"
  // (ela só ficou guardada no aparelho).
  if (isOnline && isOffline()) {
    isOnline = false;
    text = pendingDocs().size ? "Sem internet · alterações guardadas aqui" : "Sem internet";
  }
  syncStatus.innerHTML = `<span class="sync-dot ${isOnline ? '' : 'offline'}"></span> ${escapeHtml(text)}`;
}

let cloudSyncTimeout = null;
const STATE_ROW_ID = 1;

// ---- Helpers Firestore (SDK modular) ----
function fsDoc(id) {
  if (!fsDb || !window.__fbModular || !authUser) return null;
  return window.__fbModular.doc(fsDb, "users", authUser.uid, "ritmo_state", String(id));
}

// A assinatura da última escrita (fsLastWritten) é declarada junto das travas de
// sincronização, no topo do arquivo, porque também precisa ser limpa ao trocar
// de conta. Serve para ignorar o "eco" da própria gravação: sem isso, cada campo
// preenchido disparava uma escrita, o eco voltava e o app redesenhava a aba
// inteira — fazendo a rolagem pular para o topo no meio do preenchimento.

// JSON com chaves ordenadas (para comparar dois objetos independente da ordem em
// que o Firestore devolve os campos). Ignora chaves com valor undefined, que é o
// que o Firestore faz ao gravar (ignoreUndefinedProperties).
function stableStringify(value) {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  return "{" + Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort()
    .map((k) => JSON.stringify(k) + ":" + stableStringify(value[k]))
    .join(",") + "}";
}

// ===== Funcionar sem internet =====
// Sem conexão, as gravações NÃO vão para a fila do Firestore: essa fila
// regravaria o documento inteiro ao voltar a rede, apagando o que tivesse sido
// feito em outro aparelho nesse meio-tempo. Em vez disso:
//   1. a alteração fica no aparelho (localStorage, como já acontecia) e o
//      documento é marcado como "pendente";
//   2. guardamos a "base": a última versão que este aparelho sincronizou;
//   3. quando a conexão volta, juntamos base + versão local + versão da nuvem
//      (merge de três vias, item por item nas listas com id) e gravamos o
//      resultado — as mudanças dos dois lados ficam.
const SYNCED_DOC_IDS = [1, 2, 5, 7, 10];
const reconcilingDocs = new Set();
const syncErrors = new Map();
const syncSuccessAt = new Map();
const SYNC_DOC_LABELS = { 1: "Tarefas e listas", 2: "Finanças", 5: "Beleza", 7: "Senhas (cifradas)", 10: "Biblioteca de estudos" };

function docHydrated(id) {
  return ({ 1: stateHydrated, 2: financeHydrated, 5: beautyHydrated, 7: vaultHydrated, 10: bibHydrated })[Number(id)] === true;
}

// Usado pelo painel "Estado da sincronização" (dentro de Backups).
function syncDiagnostics() {
  return SYNCED_DOC_IDS.map((id) => {
    const error = syncErrors.get(String(id));
    const okAt = syncSuccessAt.get(String(id));
    let status = "ok";
    let detail = okAt ? "Enviado nesta sessão" : "Sem alterações nesta sessão";
    if (error) { status = "error"; detail = "Erro ao salvar: " + error.message; }
    else if (isDocPending(id)) { status = "pending"; detail = isOffline() ? "Alterações guardadas aqui (sem internet)" : "Alterações guardadas aqui, aguardando envio"; }
    else if (!docHydrated(id)) { status = "waiting"; detail = "Aguardando a resposta da nuvem"; }
    return { id, label: SYNC_DOC_LABELS[id] || ("Documento " + id), status, detail };
  });
}

// "Forçar envio agora": junta o que está neste aparelho com o que está na
// nuvem e grava, mesmo que o documento ainda não tenha sido liberado.
async function forceSyncAllDocs() {
  if (!authUser || !fsDb) { showToast("Entre na sua conta para sincronizar."); return; }
  if (isOffline()) { showToast("Sem internet: as alterações sobem sozinhas quando a conexão voltar."); return; }
  updateSyncIndicator(true, "Enviando alterações…");
  for (const id of SYNCED_DOC_IDS) {
    try { await reconcileDoc(id); } catch (error) { console.warn("Força de envio falhou no doc " + id + ":", error); }
  }
  renderSyncDiagnostics();
  const failed = syncDiagnostics().filter((d) => d.status === "error");
  showToast(failed.length ? `Não foi possível enviar: ${failed.map((d) => d.label).join(", ")}` : "Tudo enviado para a nuvem");
  if (!failed.length) updateSyncIndicator(true, "Sincronizado");
}

// Rede de segurança contra o pior defeito possível aqui: um documento que
// nunca recebe a resposta do servidor nunca é liberado para gravar, então
// tudo o que é feito neste aparelho fica só nele — em silêncio. Se depois de
// alguns segundos ainda faltar resposta, perguntamos direto ao servidor. Se a
// pergunta funcionar, o documento é liberado; se falhar, o motivo aparece no
// painel "Estado da sincronização" em vez de sumir no console.
let hydrationWatchdogTimer = null;
async function ensureDocsHydrated() {
  if (!authUser || !fsDb || !window.__fbModular || isOffline()) return;
  const missing = SYNCED_DOC_IDS.filter((id) => !docHydrated(id));
  if (!missing.length) return;
  for (const id of missing) {
    const ref = fsDoc(id);
    if (!ref) continue;
    try {
      const snap = await window.__fbModular.getDocFromServer(ref);
      const data = snap.exists() ? snap.data() && snap.data().data : null;
      syncErrors.delete(String(id));
      if (isDocPending(id)) { markDocHydrated(id); reconcileDoc(id, data); continue; }
      if (data) {
        let serialized = "";
        try { serialized = stableStringify(data); } catch (e) {}
        if (serialized && hasUnsyncedLocalChanges(id, serialized)) {
          markDocHydrated(id);
          fsLastApplied.set(String(id), serialized);
          reconcileDoc(id, data);
          continue;
        }
        let previousBase = null;
        if (serialized) {
          try { previousBase = localStorage.getItem(syncKey("base", id)); } catch (e) {}
          saveSyncBase(id, serialized);
          fsLastApplied.set(String(id), serialized);
        }
        applyDocLocally(id, data, { previousBase });
      }
      markDocHydrated(id);
    } catch (error) {
      syncErrors.set(String(id), { message: (error && error.message) || String(error), at: Date.now() });
      updateSyncIndicator(false, "Erro de sincronização");
    }
  }
  renderSyncDiagnostics();
}
// Alteração feita antes de a nuvem responder (os primeiros segundos depois de
// abrir o app, ou uma conexão lenta): antes a gravação era simplesmente
// descartada em silêncio e só subia se houvesse OUTRA alteração depois. Agora
// a seção fica marcada como pendente — quando a resposta chega, o conteúdo é
// juntado com o da nuvem e enviado.
function deferCloudWrite(id) {
  if (!passwordReady || !fsDb || !authUser) return;
  setDocPending(id, true);
  scheduleHydrationWatchdog(3000);
}
function scheduleHydrationWatchdog(delay) {
  clearTimeout(hydrationWatchdogTimer);
  hydrationWatchdogTimer = setTimeout(() => { ensureDocsHydrated(); }, delay || 10000);
}
// Voltar para o app depois de um tempo com ele em segundo plano é quando a
// conexão em tempo real costuma ter morrido sem aviso.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !passwordReady) return;
  scheduleHydrationWatchdog(3000);
  reconcileAllPending();
});

function syncKey(kind, id) {
  return `ritmo-sync-${kind}:${authUser ? authUser.uid : "anon"}${id === undefined ? "" : ":" + id}`;
}
function pendingDocs() {
  try { return new Set(JSON.parse(localStorage.getItem(syncKey("pending")) || "[]").map(Number)); } catch { return new Set(); }
}
function isDocPending(id) { return pendingDocs().has(Number(id)); }
function setDocPending(id, pending) {
  const set = pendingDocs();
  if (pending) set.add(Number(id)); else set.delete(Number(id));
  try { localStorage.setItem(syncKey("pending"), JSON.stringify([...set])); } catch {}
  updateOfflineIndicator();
}
// Base anterior de cada documento, guardada a cada avanço da base: é a versão
// que a tela tinha antes de receber a nova (ver retryRemoteApplyLater).
const syncBaseBeforeApply = new Map();
function saveSyncBase(id, serialized) {
  let previous = null;
  try { previous = localStorage.getItem(syncKey("base", id)); } catch {}
  if (previous !== serialized) syncBaseBeforeApply.set(syncKey("base", id), previous);
  try { localStorage.setItem(syncKey("base", id), serialized); }
  catch { try { localStorage.removeItem(syncKey("base", id)); } catch {} }
}
// A atualização vinda da nuvem não entrou na tela (adiada): a base volta para a
// versão anterior, que é a que esta tela tem. A próxima gravação daqui então
// vê que a nuvem mudou e junta as duas versões em vez de sobrescrever.
function restoreSyncBaseBeforeApply(id) {
  const key = syncKey("base", Number(id)); // por conta e por documento
  if (!syncBaseBeforeApply.has(key)) return;
  const previous = syncBaseBeforeApply.get(key);
  try {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
  } catch {}
}
function loadSyncBase(id) {
  try { return JSON.parse(localStorage.getItem(syncKey("base", id)) || "null"); } catch { return null; }
}

function isOffline() { return typeof navigator !== "undefined" && navigator.onLine === false; }

function updateOfflineIndicator() {
  if (!passwordReady) return;
  const pending = pendingDocs().size;
  if (isOffline()) updateSyncIndicator(false, pending ? "Sem internet · alterações guardadas aqui" : "Sem internet");
  else if (pending) updateSyncIndicator(false, "Sincronizando alterações…");
}

function localDocData(id) {
  const clone = (v) => JSON.parse(JSON.stringify(v));
  if (id === STATE_ROW_ID) return clone(stateDocData());
  if (id === FINANCE_ROW_ID) return clone(financeState);
  if (id === BEAUTY_ROW_ID) return clone(beautyState);
  if (id === BIB_ROW_ID) return clone(bibState);
  if (id === VAULT_ROW_ID) return vaultState ? clone(vaultState) : null;
  return null;
}
function applyDocLocally(id, data, options) {
  if (id === STATE_ROW_ID) applyRemoteState(data);
  else if (id === FINANCE_ROW_ID) applyFinanceRemote(data, options);
  else if (id === BEAUTY_ROW_ID) applyBeautyRemote(data);
  else if (id === BIB_ROW_ID) applyBibRemote(data);
  else if (id === VAULT_ROW_ID) applyVaultRemote(data);
}
function markDocHydrated(id) {
  if (id === STATE_ROW_ID) stateHydrated = true;
  else if (id === FINANCE_ROW_ID) financeHydrated = true;
  else if (id === BEAUTY_ROW_ID) beautyHydrated = true;
  else if (id === BIB_ROW_ID) bibHydrated = true;
  else if (id === VAULT_ROW_ID) vaultHydrated = true;
}

// ---- Merge de três vias ----
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const sameValue = (a, b) => stableStringify(a) === stableStringify(b);
function itemIdentity(item) {
  if (!isPlainObject(item)) return null;
  // `stage` cobre as etapas de revisão (R1, R7, R15...), que não têm id: sem
  // isso, concluir uma revisão em um aparelho criava uma etapa repetida ao
  // juntar com a nuvem, em vez de atualizar a que já existia.
  const key = item.id ?? item.key ?? item.name ?? item.stage;
  return key === undefined || key === null || key === "" ? null : String(key);
}
function mergeValue(base, local, remote) {
  if (sameValue(local, remote)) return local;
  if (sameValue(local, base)) return remote;   // só a nuvem mudou
  if (sameValue(remote, base)) return local;   // só este aparelho mudou
  if (Array.isArray(local) && Array.isArray(remote)) return mergeArrays(Array.isArray(base) ? base : [], local, remote);
  if (isPlainObject(local) && isPlainObject(remote)) {
    const b = isPlainObject(base) ? base : {};
    const out = {};
    new Set([...Object.keys(remote), ...Object.keys(local)]).forEach((key) => {
      const value = mergeValue(b[key], local[key], remote[key]);
      if (value !== undefined) out[key] = value;
    });
    return out;
  }
  return local; // os dois mudaram o mesmo valor simples: vale o deste aparelho
}
function mergeArrays(base, local, remote) {
  const all = [...base, ...local, ...remote];
  const byId = all.length > 0 && all.every((item) => itemIdentity(item) !== null);
  // Itens das etapas de estudo ({ text, done, date... }) não têm id: o item é o
  // texto dele (o 2º com o mesmo texto é "texto#1"). Antes valia o conteúdo
  // inteiro, então o mesmo item marcado ou com outro dia em cada aparelho
  // virava dois — e "Resolver questões" aparecia repetido.
  const byText = !byId && all.length > 0 && all.every((item) => isPlainObject(item) && typeof item.text === "string" && item.text);
  const keyed = byId || byText;
  // Outras listas sem id (datas de uso...): o item é o próprio valor.
  const index = (arr) => {
    const map = new Map(), seen = new Map();
    arr.forEach((item) => {
      let key;
      if (byId) key = itemIdentity(item);
      else if (byText) { const n = seen.get(item.text) || 0; seen.set(item.text, n + 1); key = item.text + "#" + n; }
      else key = stableStringify(item);
      map.set(key, item);
    });
    return map;
  };
  const B = index(base), L = index(local), R = index(remote);
  const order = [...R.keys()];
  L.forEach((_, key) => { if (!R.has(key)) order.push(key); });
  const out = [];
  order.forEach((key) => {
    const b = B.get(key), l = L.get(key), r = R.get(key);
    if (l !== undefined && r !== undefined) out.push(keyed ? mergeValue(b, l, r) : l);
    else if (l !== undefined) { if (b === undefined || !sameValue(l, b)) out.push(l); }      // novo aqui, ou removido lá mas alterado aqui
    else if (r !== undefined) { if (b === undefined || !sameValue(r, b)) out.push(r); }      // novo lá, ou removido aqui mas alterado lá
  });
  return out;
}

async function reconcileDoc(id, remote) {
  if (reconcilingDocs.has(id) || isOffline() || !authUser) return;
  reconcilingDocs.add(id);
  try {
    let serverData = remote;
    if (serverData === undefined) {
      const snap = await window.__fbModular.getDocFromServer(fsDoc(id));
      serverData = snap.exists() ? snap.data() && snap.data().data : null;
    }
    const local = localDocData(id);
    const merged = serverData == null ? local : mergeValue(loadSyncBase(id), local, serverData);
    setDocPending(id, false);
    markDocHydrated(id);
    if (merged == null) return;
    await fsSet(id, merged);
    if (!sameValue(merged, local)) applyDocLocally(id, merged, { merged: true });
    updateSyncIndicator(true, "Sincronizado");
    showToast("Alterações deste aparelho foram sincronizadas com a nuvem");
  } catch (error) {
    console.warn("Não foi possível sincronizar as alterações do doc " + id + ":", error);
    setDocPending(id, true);
  } finally {
    reconcilingDocs.delete(id);
  }
}
function reconcileAllPending() {
  if (isOffline() || !authUser || !fsDb) return;
  pendingDocs().forEach((id) => reconcileDoc(id));
}
window.addEventListener("offline", updateOfflineIndicator);
window.addEventListener("online", () => {
  if (!passwordReady) return;
  updateSyncIndicator(true, "Reconectando…");
  setTimeout(() => {
    reconcileAllPending();
    syncPushRemindersSoon(2000);
    scheduleHydrationWatchdog(4000);
    if (!pendingDocs().size) updateSyncIndicator(true, "Sincronizado");
  }, 1500);
});

// Escreve {data, updated_at} no documento. `data` pode ser objeto ou array.
// Gravações de um mesmo documento saem em fila, uma de cada vez, e as que se
// acumulam enquanto uma está em andamento viram uma só (com o dado mais novo).
const docWriteChains = new Map();
const docLatestData = new Map();

function fsSet(id, data) {
  if (!fsDb || !window.__fbModular) return Promise.resolve();
  const ref = fsDoc(id);
  if (!ref) return Promise.resolve();
  const numericId = Number(id);
  const tracked = SYNCED_DOC_IDS.includes(numericId);
  if (tracked && !reconcilingDocs.has(numericId)) {
    if (isOffline()) { setDocPending(numericId, true); return Promise.resolve(); }
    // Voltou a internet mas ainda há alterações pendentes: junta antes de gravar.
    if (isDocPending(numericId)) { reconcileDoc(numericId); return Promise.resolve(); }
  }
  const key = String(id);
  docLatestData.set(key, data);
  const run = () => {
    if (!docLatestData.has(key)) return undefined; // já gravado junto com uma chamada anterior
    const latest = docLatestData.get(key);
    docLatestData.delete(key);
    return writeDocMerged(id, latest);
  };
  const chain = (docWriteChains.get(key) || Promise.resolve()).catch(() => {}).then(run);
  docWriteChains.set(key, chain);
  return chain;
}

// Grava a seção inteira numa transação: lê a versão da nuvem e, se outro
// aparelho gravou depois da última sincronização deste (a "base"), junta as
// duas versões (merge de três vias) antes de gravar. Antes a última gravação
// simplesmente vencia: mexer na mesma seção no celular e no computador no
// mesmo minuto podia apagar a alteração de um deles.
// Sem { merge: true }: todas as gravações mandam a seção inteira, e o merge
// do Firestore junta mapa por mapa — ou seja, uma chave APAGADA aqui (um
// orçamento excluído, um dia antigo do diário de rotina, um retrato do mês)
// continuava existindo na nuvem e voltava para os outros aparelhos.
async function writeDocMerged(id, data) {
  const fb = window.__fbModular;
  const ref = fsDoc(id);
  if (!ref) return;
  const key = String(id);
  const numericId = Number(id);
  const tracked = SYNCED_DOC_IDS.includes(numericId);
  try { fsLastWritten.set(key, stableStringify(data)); } catch (e) {}
  let finalData = data;
  try {
    if (tracked && typeof fb.runTransaction === "function") {
      const base = loadSyncBase(numericId);
      finalData = await fb.runTransaction(fsDb, async (tx) => {
        const snap = await tx.get(ref);
        const server = snap.exists() ? snap.data() && snap.data().data : null;
        let out = data;
        if (server != null && base != null && data != null && !sameValue(server, base) && !sameValue(server, data)) {
          out = mergeValue(base, data, server);
        }
        tx.set(ref, { data: out, updated_at: new Date().toISOString() });
        return out;
      });
    } else {
      await fb.setDoc(ref, { data, updated_at: new Date().toISOString() });
    }
  } catch (error) {
    // Erros de gravação aparecem no painel "Estado da sincronização" (dentro
    // de Backups) e no indicador do menu. Se foi a conexão (e não permissão),
    // a seção fica pendente e sobe sozinha na próxima oportunidade.
    syncErrors.set(key, { message: (error && error.message) || String(error), at: Date.now() });
    updateSyncIndicator(false, "Erro ao salvar na nuvem");
    if (tracked && !/permission/i.test(String((error && error.code) || ""))) {
      setDocPending(numericId, true);
      setTimeout(reconcileAllPending, 15000);
    }
    throw error;
  }
  let serialized = "";
  try { serialized = stableStringify(finalData); fsLastWritten.set(key, serialized); } catch (e) {}
  if (tracked && serialized) saveSyncBase(numericId, serialized);
  syncErrors.delete(key);
  syncSuccessAt.set(key, Date.now());
  // Houve junção com o que outro aparelho gravou: a tela passa a mostrar o resultado.
  if (tracked && finalData !== data && !sameValue(finalData, localDocData(numericId))) applyDocLocally(numericId, finalData, { merged: true });
}

function fsPull(id) {
  if (!fsDb || !window.__fbModular) return Promise.resolve(null);
  const ref = fsDoc(id);
  if (!ref) return Promise.resolve(null);
  return window.__fbModular.getDoc(ref).then((snap) => (snap.exists() ? snap.data() && snap.data().data : null));
}

// Leitura usada para APLICAR os dados na tela ao entrar. Se este aparelho tem
// alterações pendentes nesse documento, não sobrescreve: devolve null (os
// chamadores só marcam como carregado) e agenda a junção.
function fsPullForApply(id) {
  if (isDocPending(id)) {
    markDocHydrated(Number(id));
    reconcileDoc(Number(id));
    return Promise.resolve(null);
  }
  if (!fsDb || !window.__fbModular) return Promise.resolve(null);
  const ref = fsDoc(id);
  if (!ref) return Promise.resolve(null);
  return window.__fbModular.getDoc(ref).then((snap) => {
    const data = snap.exists() ? snap.data() && snap.data().data : null;
    if (data && !snap.metadata.fromCache) {
      let serialized = "";
      try { serialized = stableStringify(data); } catch (e) {}
      if (serialized && hasUnsyncedLocalChanges(Number(id), serialized)) {
        markDocHydrated(Number(id));
        reconcileDoc(Number(id), data);
        return null;
      }
    }
    return data;
  });
}

// Mudanças locais que nunca subiram: o estado local difere da última versão
// sincronizada ("base") e da nuvem. Checado uma vez por documento por sessão,
// na primeira resposta do servidor. Sem base (navegador que nunca sincronizou
// esse documento), vale a nuvem, como antes.
const sessionSyncedDocs = new Set();
function hasUnsyncedLocalChanges(id, serverSerialized) {
  if (sessionSyncedDocs.has(id)) return false;
  sessionSyncedDocs.add(id);
  let baseStr = null;
  try { baseStr = localStorage.getItem(syncKey("base", id)); } catch (e) {}
  if (baseStr === null) return false;
  let localStr = "";
  try { localStr = stableStringify(localDocData(id)); } catch (e) { return false; }
  return localStr !== baseStr && localStr !== serverSerialized;
}

// Assina resposta em tempo real de um documento. Retorna função de desinscrição.
function fsWatch(id, onData) {
  if (!fsDb || !window.__fbModular) return null;
  const ref = fsDoc(id);
  if (!ref) return null;
  const numericId = Number(id);
  const tracked = SYNCED_DOC_IDS.includes(numericId);
  return window.__fbModular.onSnapshot(
    ref,
    // includeMetadataChanges: true é essencial. Com o cache persistente, o
    // primeiro retrato vem do cache; se o servidor confirma o MESMO conteúdo,
    // só a metadata muda (fromCache: true → false). Sem esta opção esse aviso
    // nunca chegava: o documento não era marcado como carregado e as
    // alterações deste navegador não subiam para a nuvem (bug v80–v85, só nos
    // navegadores que conseguiam guardar o cache).
    { includeMetadataChanges: true },
    (snap) => {
      const fromServer = !snap.metadata.fromCache;
      if (!snap.exists()) {
        if (!fromServer && !isOffline()) return;
        if (tracked && isDocPending(numericId)) {
          if (fromServer) reconcileDoc(numericId, null);
          return;
        }
        // O servidor confirmou que o documento ainda não existe: libera as
        // gravações (a primeira gravação cria o documento).
        if (tracked) markDocHydrated(numericId);
        return;
      }
      // Com internet, espera a versão do servidor: o cache pode estar atrás do
      // que outro aparelho gravou, e aplicá-lo liberaria gravações por cima.
      // Sem internet, o cache é o que temos — e permite usar o app offline.
      if (!fromServer && !isOffline()) return;
      const incoming = snap.data() && snap.data().data;
      let serialized = "";
      try { serialized = stableStringify(incoming); } catch (e) {}
      // Alterações deste aparelho ainda não enviadas: não deixa a versão da
      // nuvem (ou do cache) apagá-las — junta quando houver resposta do servidor.
      if (tracked && isDocPending(numericId)) {
        markDocHydrated(numericId);
        if (fromServer) reconcileDoc(numericId, incoming);
        return;
      }
      // Primeira resposta do servidor nesta sessão: se este navegador tem
      // mudanças que nunca subiram (ex.: feitas durante o bug v80–v85), junta
      // em vez de sobrescrever.
      if (tracked && fromServer && hasUnsyncedLocalChanges(numericId, serialized)) {
        markDocHydrated(numericId);
        fsLastApplied.set(String(id), serialized);
        reconcileDoc(numericId, incoming);
        return;
      }
      // A base anterior (o que este aparelho tinha sincronizado até aqui) segue
      // para quem aplica os dados: é o que permite distinguir "foi excluído em
      // outro aparelho" de "é novo aqui" (ver applyFinanceRemote).
      let previousBase = null;
      if (tracked && serialized && fromServer && !snap.metadata.hasPendingWrites) {
        try { previousBase = localStorage.getItem(syncKey("base", numericId)); } catch (e) {}
        saveSyncBase(numericId, serialized);
      }
      // Eventos só de metadata (ex.: confirmação de gravação, ou o servidor
      // confirmando o que já estava no cache) repetem um conteúdo já tratado:
      // basta garantir que o documento está liberado para gravar.
      if (serialized && serialized === fsLastApplied.get(String(id))) {
        if (tracked) markDocHydrated(numericId);
        return;
      }
      fsLastApplied.set(String(id), serialized);
      // Eco da nossa própria gravação: o conteúdo é idêntico ao que acabamos de
      // enviar, então não há nada novo para aplicar — e redesenhar aqui só
      // atrapalharia quem está preenchendo a tela.
      if (serialized && serialized === fsLastWritten.get(String(id))) return;
      onData(incoming, previousBase);
    },
    (err) => {
      console.warn("Firestore watch error (doc " + id + "):", err.message || err);
      // O erro do listener também deixa de ser invisível: aparece no painel
      // "Estado da sincronização" e dispara a pergunta direta ao servidor.
      if (tracked) {
        syncErrors.set(String(id), { message: (err && err.message) || String(err), at: Date.now() });
        updateSyncIndicator(false, "Erro de sincronização");
        scheduleHydrationWatchdog(2000);
      }
    }
  );
}

function fsUnsubscribeAll() {
  unsubscribeFirestore.forEach((unsub) => { try { if (unsub) unsub(); } catch (e) {} });
  unsubscribeFirestore = [];
  fsLastApplied.clear();
}

// ===== Backup diário na nuvem =====
// O Firestore do plano gratuito (Spark) não tem backup gerenciado nem "voltar no
// tempo" (PITR). Então o próprio app guarda uma cópia por dia de cada seção em
// users/{uid}/ritmo_backups. As regras do Firestore só deixam CRIAR cópias,
// nunca alterar: se um dia os dados forem apagados por engano, a cópia daquele
// dia fica vazia/menor, mas as dos dias anteriores continuam intactas.
//   - "{AAAA-MM-DD}"           → índice do backup (kind: "manifest")
//   - "{AAAA-MM-DD}__{seção}"  → conteúdo de uma seção (kind: "section")
// Tudo é gravado num único lote (writeBatch): ou entra o backup inteiro, ou nada.
const BACKUP_SECTIONS = [
  { id: STATE_ROW_ID, label: "Tarefas e listas" },
  { id: FINANCE_ROW_ID, label: "Finanças" },
  { id: HEALTH_ROW_ID, label: "Saúde (arquivada)" },
  { id: STUDIES_ROW_ID, label: "Estudos antigos (arquivado)" },
  { id: BEAUTY_ROW_ID, label: "Beleza" },
  { id: STUDY_LIB_ROW_ID, label: "Jurisprudência e provas (arquivado)" },
  { id: BIB_ROW_ID, label: "Biblioteca de estudos" },
  { id: VAULT_ROW_ID, label: "Senhas (cifradas)" },
  { id: WORKOUT_ROW_ID, label: "Treinos (arquivado)" }
];
const BACKUP_KEEP_DAYS = 30;
const BACKUP_KEEP_MIN = 7;
let backupRunning = false;

function backupsCollection() {
  if (!fsDb || !window.__fbModular || !authUser) return null;
  return window.__fbModular.collection(fsDb, "users", authUser.uid, "ritmo_backups");
}

function backupSectionSummary(id, data) {
  if (!data) return "vazio";
  if (id === STATE_ROW_ID) return (Array.isArray(data.tasks) ? data.tasks.length : 0) + " tarefas";
  if (id === FINANCE_ROW_ID) return (Array.isArray(data.months) ? data.months.length : 0) + " meses";
  if (id === STUDIES_ROW_ID) return (Array.isArray(data.tasks) ? data.tasks.length : 0) + " atividades de estudo";
  if (id === STUDY_LIB_ROW_ID) return (Array.isArray(data.jurisprudence) ? data.jurisprudence.length : 0) + " julgados, " + (Array.isArray(data.exams) ? data.exams.length : 0) + " provas";
  if (id === BIB_ROW_ID) return (Array.isArray(data.topics) ? data.topics.length : 0) + " tópicos, " + (Array.isArray(data.blocks) ? data.blocks.length : 0) + " blocos, " + (Array.isArray(data.logs) ? data.logs.length : 0) + " registros";
  if (id === WORKOUT_ROW_ID) return (Array.isArray(data.plans) ? data.plans.length : 0) + " treinos no cronograma, " + (Array.isArray(data.logs) ? data.logs.length : 0) + " registros";
  if (id === VAULT_ROW_ID) return (Array.isArray(data.items) ? data.items.length : 0) + " senhas cifradas";
  if (id === BEAUTY_ROW_ID) return (Array.isArray(data.products) ? data.products.length : 0) + " produtos, " + (Array.isArray(data.perfumes) ? data.perfumes.length : 0) + " perfumes";
  return "salvo";
}

async function createCloudBackup(backupId, reason) {
  const fb = window.__fbModular;
  const col = backupsCollection();
  if (!col) return false;
  // Lê direto do servidor (fonte da verdade), não do estado em memória.
  const sections = await Promise.all(BACKUP_SECTIONS.map(async (s) => ({ ...s, data: await fsPull(s.id) })));
  const filled = sections.filter((s) => s.data);
  if (!filled.length) return false; // conta sem dados: nada a guardar
  const createdAt = new Date().toISOString();
  const batch = fb.writeBatch(fsDb);
  filled.forEach((s) => {
    batch.set(fb.doc(col, backupId + "__" + s.id), { kind: "section", backupId, rowId: s.id, data: s.data, createdAt });
  });
  batch.set(fb.doc(col, backupId), {
    kind: "manifest",
    reason,
    createdAt,
    sections: filled.map((s) => ({ rowId: s.id, label: s.label, summary: backupSectionSummary(s.id, s.data) }))
  });
  await batch.commit();
  return true;
}

async function listCloudBackups() {
  const fb = window.__fbModular;
  const col = backupsCollection();
  if (!col) return [];
  const snap = await fb.getDocs(fb.query(col, fb.where("kind", "==", "manifest")));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

async function pruneCloudBackups(manifests) {
  const fb = window.__fbModular;
  const col = backupsCollection();
  if (!col) return;
  const limit = Date.now() - BACKUP_KEEP_DAYS * 86400000;
  const old = manifests.slice(BACKUP_KEEP_MIN).filter((m) => Date.parse(m.createdAt) < limit);
  for (const m of old) {
    const batch = fb.writeBatch(fsDb);
    (m.sections || []).forEach((s) => batch.delete(fb.doc(col, m.id + "__" + s.rowId)));
    batch.delete(fb.doc(col, m.id));
    await batch.commit();
  }
}

// Roda ao entrar e de hora em hora (para quem deixa o app aberto de um dia para
// o outro). Uma leitura por dia por aparelho: o marcador local evita repetir.
async function runDailyCloudBackup() {
  if (backupRunning || !authUser || !fsDb || !window.__fbModular) return;
  // Sem internet ou com alterações ainda não sincronizadas, a cópia sairia com
  // dados desatualizados: fica para a próxima rodada (de hora em hora).
  if (isOffline() || pendingDocs().size) return;
  const uid = authUser.uid;
  const day = today();
  const markerKey = "ritmo-cloud-backup-day:" + uid;
  if (localStorage.getItem(markerKey) === day) return;
  backupRunning = true;
  try {
    const col = backupsCollection();
    const existing = await window.__fbModular.getDoc(window.__fbModular.doc(col, day));
    if (!existing.exists()) await createCloudBackup(day, "daily");
    if (!authUser || authUser.uid !== uid) return; // trocou de conta no meio
    localStorage.setItem(markerKey, day);
    await pruneCloudBackups(await listCloudBackups());
  } catch (error) {
    console.warn("Backup diário não concluído:", error);
  } finally {
    backupRunning = false;
  }
}

function formatBackupDate(manifest) {
  const date = new Date(manifest.createdAt);
  if (Number.isNaN(date.getTime())) return manifest.id;
  return new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

function renderSyncDiagnostics() {
  const wrap = $("#syncDiagnostics");
  if (!wrap) return;
  const icons = { ok: "✓", waiting: "…", pending: "↑", error: "!" };
  wrap.innerHTML = syncDiagnostics().map((d) => `
    <li class="sync-diag-row is-${d.status}">
      <span class="sync-diag-mark" aria-hidden="true">${icons[d.status]}</span>
      <span class="sync-diag-label">${escapeHtml(d.label)}</span>
      <span class="sync-diag-detail">${escapeHtml(d.detail)}</span>
    </li>`).join("");
}

async function openBackupsModal() {
  const backdrop = $("#backupsBackdrop");
  const list = $("#backupsList");
  if (!backdrop || !list) return;
  renderSyncDiagnostics();
  backdrop.classList.remove("hidden");
  $(".sidebar")?.classList.remove("open");
  if (!authUser) { list.innerHTML = `<p class="backup-empty">Entre na sua conta para ver os backups.</p>`; return; }
  list.innerHTML = `<p class="backup-empty">Carregando backups...</p>`;
  try {
    const manifests = await listCloudBackups();
    if (!manifests.length) {
      list.innerHTML = `<p class="backup-empty">Ainda não há backups. O primeiro é feito automaticamente hoje, alguns segundos depois de entrar.</p>`;
      return;
    }
    list.innerHTML = manifests.map((m) => `
      <div class="backup-row">
        <div class="backup-info">
          <strong>${escapeHtml(formatBackupDate(m))}${m.reason === "pre-restore" ? ` <span class="backup-tag">antes de restaurar</span>` : ""}</strong>
          <small>${(m.sections || []).map((s) => escapeHtml(s.label + ": " + s.summary)).join(" · ")}</small>
        </div>
        <button type="button" class="secondary-button" data-restore-backup="${escapeHtml(m.id)}">Restaurar</button>
      </div>`).join("");
    list.querySelectorAll("[data-restore-backup]").forEach((btn) => {
      btn.addEventListener("click", () => restoreCloudBackup(manifests.find((m) => m.id === btn.dataset.restoreBackup)));
    });
  } catch (error) {
    console.warn("Erro ao listar backups:", error);
    list.innerHTML = `<p class="backup-empty">Não foi possível carregar os backups. Verifique a conexão e tente de novo.</p>`;
  }
}

function closeBackupsModal() {
  $("#backupsBackdrop")?.classList.add("hidden");
}

async function restoreCloudBackup(manifest) {
  if (!manifest || !authUser) return;
  const labels = (manifest.sections || []).map((s) => s.label).join(", ");
  if (!confirm(`Restaurar o backup de ${formatBackupDate(manifest)}?\n\nSeções: ${labels}.\nOs dados atuais dessas seções serão substituídos em todos os aparelhos. Antes disso, uma cópia do estado atual é guardada nesta lista.`)) return;
  const fb = window.__fbModular;
  const col = backupsCollection();
  try {
    updateSyncIndicator(true, "Restaurando...");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await createCloudBackup("antes-restauracao-" + stamp, "pre-restore");
    const appliers = {
      [STATE_ROW_ID]: applyRemoteState,
      [FINANCE_ROW_ID]: applyFinanceRemote,
      [BEAUTY_ROW_ID]: applyBeautyRemote,
      [BIB_ROW_ID]: applyBibRemote,
      [VAULT_ROW_ID]: applyVaultRemote
    };
    for (const s of manifest.sections || []) {
      const snap = await fb.getDoc(fb.doc(col, manifest.id + "__" + s.rowId));
      const data = snap.exists() ? snap.data().data : null;
      if (!data) continue;
      await fsSet(s.rowId, data);
      // O listener ignora o "eco" da própria gravação, então aplicamos aqui.
      if (appliers[s.rowId]) appliers[s.rowId](data);
    }
    updateSyncIndicator(true, "Sincronizado");
    closeBackupsModal();
    render();
    showToast("Backup restaurado");
  } catch (error) {
    console.error("Erro ao restaurar backup:", error);
    updateSyncIndicator(false, "Erro ao restaurar");
    alert("Não foi possível restaurar o backup: " + (error.message || error));
  }
}

// Manda na hora o que ainda está esperando o intervalo de agrupamento (as
// gravações esperam alguns milissegundos para juntar várias edições) e espera
// as gravações em andamento terminarem. Usado antes de sair da conta: sem
// isso, editar e tocar em "Sair" logo em seguida perdia a última alteração.
async function flushCloudWrites() {
  if (financeSaveTimer) {
    clearTimeout(financeSaveTimer);
    financeSaveTimer = null;
    saveFinance();
  }
  if (cloudSyncTimeout) {
    clearTimeout(cloudSyncTimeout);
    cloudSyncTimeout = null;
    if (stateHydrated && !isSyncingFromCloud && fsDb) {
      fsSet(STATE_ROW_ID, stateDocData()).catch(() => {});
    }
  }
  await Promise.allSettled([...docWriteChains.values()]);
}

// Conteúdo do documento das tarefas (STATE_ROW_ID).
function stateDocData() {
  return { tasks, user_buckets: userBuckets, preferences: userPreferences };
}

function syncStateToCloud() {
  if (isSyncingFromCloud || !passwordReady || !fsDb) return;
  if (!stateHydrated) return deferCloudWrite(STATE_ROW_ID);
  updateSyncIndicator(true, "Salvando...");

  clearTimeout(cloudSyncTimeout);
  cloudSyncTimeout = setTimeout(() => {
    cloudSyncTimeout = null;
    fsSet(STATE_ROW_ID, stateDocData()).then(() => {
      updateSyncIndicator(true, "Sincronizado");
    }).catch(() => {
      console.error("Sync error");
      updateSyncIndicator(false, "Offline");
    });
  }, 300);
}

function applyRemoteState(data) {
  stateHydrated = true;
  if (!data) return;
  try {
    if (Array.isArray(data.tasks)) {
      isSyncingFromCloud = true;
      tasks = data.tasks.map(normalizeTask);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    }
    if (Array.isArray(data.user_buckets) && data.user_buckets.length > 0) {
      userBuckets = sanitizeBuckets(data.user_buckets);
      localStorage.setItem(BUCKETS_STORAGE_KEY, JSON.stringify(userBuckets));
      refreshListOptions();
    }
    if (data.preferences && typeof data.preferences === "object") {
      userPreferences = normalizePreferences(data.preferences);
      localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(userPreferences));
      renderRemindersPanel();
    }

  } finally {
    isSyncingFromCloud = false;
  }
  render();
  updateSyncIndicator(true, "Sincronizado");
  syncPushRemindersSoon();
}

function listenToFinance() {
  if (!fsDb) return;
  return fsWatch(FINANCE_ROW_ID, (data, previousBase) => {
    if (data) applyFinanceRemote(data, { previousBase });
    else financeHydrated = true;
  });
}

function pullFinanceFromCloud() {
  if (!fsDb || isSyncingFinanceFromCloud) return;
  fsPullForApply(FINANCE_ROW_ID).then((data) => {
    if (data) applyFinanceRemote(data);
    financeHydrated = true;
  }).catch((error) => console.warn("Finance pull error:", error));
}

function listenToFirestore() {
  if (!fsDb) return;

  // Desinscreve listeners anteriores (ex.: novo unlock sem reload)
  fsUnsubscribeAll();

  // 1) Pull inicial do estado salvo
  fsPullForApply(STATE_ROW_ID).then((data) => {
    if (data) applyRemoteState(data);
    else { stateHydrated = true; updateSyncIndicator(true, "Pronto para sincronizar"); }
  }).catch(() => {
    // Falhou o pull: libera os writes assim mesmo (evita ficar travado pra
    // sempre por causa de um erro de rede pontual), mas não some com dados —
    // o pior caso aqui é sobrescrever com o que já estava local.
    stateHydrated = true;
    updateSyncIndicator(false, "Erro de sincronização");
  });

  // 2) Tempo real: recebe mudanças vindas de outros dispositivos
  unsubscribeFirestore.push(fsWatch(STATE_ROW_ID, (data) => {
    if (data) applyRemoteState(data);
    else stateHydrated = true;
  }));
  const unFin = listenToFinance();
  if (unFin) unsubscribeFirestore.push(unFin);
  const unBeauty = listenToBeauty();
  if (unBeauty) unsubscribeFirestore.push(unBeauty);
  const unBib = listenToBib();
  if (unBib) unsubscribeFirestore.push(unBib);
  const unVault = listenToVault();
  if (unVault) unsubscribeFirestore.push(unVault);

  // Se em 10 s alguma seção ainda não tiver recebido resposta do servidor,
  // pergunta direto (ver ensureDocsHydrated).
  scheduleHydrationWatchdog(10000);
}

function setAuthMessage(message, isError = true) {
  const el = $("#authMessage");
  if (!el) return;
  el.textContent = message || "";
  el.style.color = isError ? "#e9a7a7" : "#9bd6b5";
}

function authErrorMessage(error) {
  const messages = {
    "auth/email-already-in-use": "Este e-mail já possui uma conta.",
    "auth/invalid-email": "Digite um e-mail válido.",
    "auth/weak-password": "A senha precisa ter pelo menos 6 caracteres.",
    "auth/invalid-credential": "E-mail ou senha incorretos.",
    "auth/user-not-found": "E-mail ou senha incorretos.",
    "auth/wrong-password": "E-mail ou senha incorretos.",
    "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos."
  };
  return messages[error?.code] || "Não foi possível acessar sua conta. Tente novamente.";
}

async function submitAuth(event) {
  event.preventDefault();
  await fsReady;
  const email = $("#authEmail").value.trim();
  const password = $("#appPassword").value;
  const button = $("#passwordUnlockBtn");
  if (!fbAuth || !window.__fbModular) {
    setAuthMessage("O serviço de contas ainda não está disponível.", true);
    return;
  }
  button.disabled = true;
  button.querySelector("span").textContent = "Entrando...";
  setAuthMessage("", false);
  try {
    await window.__fbModular.signInWithEmailAndPassword(fbAuth, email, password);
  } catch (error) {
    console.error("Auth error:", error);
    setAuthMessage(authErrorMessage(error), true);
    button.disabled = false;
    button.querySelector("span").textContent = "Entrar";
  }
}

async function completeUnlock(user) {
  if (!user || (authUser && authUser.uid === user.uid && passwordReady)) return;
  // Troca de conta (ou primeiro login): zera os travas de hidratação e o cache
  // de eco, que são por sessão. Sem isso, o estado local vazio da conta nova
  // podia ser gravado por cima dos dados dela na nuvem antes de eles chegarem.
  if (!authUser || authUser.uid !== user.uid) resetSyncGuards();

  prepareLocalStateForUser(user.uid);
  authUser = user;
  passwordReady = true;
  flushPendingWeather();
  await fsReady;
  // (A limpeza única da conta que começou vazia foi feita em set/2026 e ficou
  // registrada na nuvem; o código e o e-mail da conta saíram do app.)
  const isAdmin = ADMIN_EMAILS.has((user.email || "").toLowerCase());
  document.body.dataset.role = isAdmin ? "admin" : "user";
  $("#authOverlay")?.classList.add("hidden");
  $("#userName").textContent = user.email || "Ritmo";
  render();
  listenToFirestore();
  seedFirestoreFromLocal();
  updateSyncIndicator(true, "Conectado");
  updateOfflineIndicator();
  // Espera a sincronização inicial (e uma eventual migração) assentar antes
  // de copiar o estado do servidor para o backup do dia.
  setTimeout(runDailyCloudBackup, 20000);

  setTimeout(gcalRefreshStatus, 8000);
  openDeepLink(pendingDeepLink);
  refreshPushSubscription();
  syncPushRemindersSoon(10000);
}

// Seções cujo armazenamento local não tem dono na chave (vêm de antes de o app
// ter contas). Senhas já guarda por conta e não entra aqui.
function sharedLocalSectionKeys() {
  return [STORAGE_KEY, BUCKETS_STORAGE_KEY, PREFERENCES_STORAGE_KEY, FINANCE_STORAGE_KEY,
    BIB_STORAGE_KEY, BEAUTY_STORAGE_KEY];
}
// Tira deste navegador os dados das seções (na memória e no localStorage) e
// esquece a sincronização da conta `uid`: a "base" (última versão sincronizada),
// as pendências e a marca de "conta já preparada". Sem apagar a base junto, a
// próxima entrada dessa conta compararia a lista vazia com a base e entenderia
// que tudo foi apagado — e apagaria a nuvem.
function clearLocalSectionData(uid) {
  sharedLocalSectionKeys().forEach((key) => { try { localStorage.removeItem(key); } catch {} });
  tasks = [];
  userBuckets = sanitizeBuckets(structuredClone(DEFAULT_BUCKETS));
  userPreferences = normalizePreferences(null);

  financeState = defaultFinanceState();
  beautyState = defaultBeautyState();
  bibState = bibEmpty();
  if (!uid) return;
  try {
    const prefixes = [`ritmo-sync-base:${uid}`, `ritmo-sync-pending:${uid}`, `ritmo-user-ready-v1:${uid}`];
    Object.keys(localStorage).filter((key) => prefixes.some((p) => key.startsWith(p))).forEach((key) => localStorage.removeItem(key));
  } catch {}
}

function prepareLocalStateForUser(uid) {
  // Os dados guardados neste navegador são de outra conta (duas pessoas no
  // mesmo aparelho): saem antes de qualquer coisa. Antes eles ficavam na tela
  // da conta nova e, desde a v86, podiam ser juntados à nuvem dela.
  const previousUid = localStorage.getItem(AUTH_LOCAL_UID_KEY);
  if (previousUid && previousUid !== uid) clearLocalSectionData(previousUid);
  const userReadyKey = "ritmo-user-ready-v1:" + uid;
  let isNewUser = false;
  if (!localStorage.getItem(userReadyKey)) {
    isNewUser = true;
    tasks = [];
    userBuckets = sanitizeBuckets(structuredClone(DEFAULT_BUCKETS));
    financeState = defaultFinanceState();
    beautyState = defaultBeautyState();
    bibState = bibEmpty();
    localStorage.removeItem(BIB_STORAGE_KEY);
    userPreferences = normalizePreferences(null);
    localStorage.removeItem(PREFERENCES_STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(BUCKETS_STORAGE_KEY);
    localStorage.removeItem(FINANCE_STORAGE_KEY);
    localStorage.removeItem(BEAUTY_STORAGE_KEY);
    localStorage.setItem(userReadyKey, "true");
  }
  localStorage.setItem(AUTH_LOCAL_UID_KEY, uid);
  return isNewUser;
}



async function initFirebaseAuth() {
  await fsReady;
  if (!fbAuth || !window.__fbModular) {
    setAuthMessage("Não foi possível iniciar o serviço de contas.", true);
    return;
  }
  window.__fbModular.onAuthStateChanged(fbAuth, (user) => {
    if (user) {
      completeUnlock(user);
    } else {
      authUser = null;
      passwordReady = false;
      fsUnsubscribeAll();
      resetSyncGuards();
      $("#authOverlay")?.classList.remove("hidden");
      updateSyncIndicator(false, "Entre para sincronizar");
    }
  });
}

// Migração única: quando um documento do Firestore ainda não existe (backend
// novo), copia os dados que já estavam salvos localmente (localStorage) para
// ele. Isso transporta o que estava no Supabase por meio do cache local.
function seedFirestoreFromLocal() {
  if (!fsDb) return;
  const seeds = [
    { id: STATE_ROW_ID, data: stateDocData() },
    { id: FINANCE_ROW_ID, data: financeState },
    { id: BEAUTY_ROW_ID, data: beautyState },
    { id: BIB_ROW_ID, data: bibState }
  ];
  seeds.forEach((s) => {
    window.__fbModular.getDoc(fsDoc(s.id)).then((snap) => {
      // Só migra se o servidor CONFIRMOU que o documento não existe. Se a leitura
      // veio do cache (offline/conexão instável), "não existe" pode ser mentira —
      // e gravar aqui apagaria os dados reais da conta assim que voltasse a rede.
      if (snap.metadata && snap.metadata.fromCache) return;
      if (!snap.exists()) {
        fsSet(s.id, s.data).catch((e) => console.warn("Seed doc " + s.id + " falhou:", e));
        updateSyncIndicator(true, "Migrando dados...");
      }
    }).catch(() => {});
  });
}

initWeatherEvents();
initYourDay();
initRoutineToday();
initTaskSlotPicker();
initStudiesScreen();
initBeautyEvents();
initDebts();
initRepeatModal();
initVault();
initCloseDay();
initGlobalSearch();
$("#dateLabel").textContent = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
$$(".nav-item").forEach((button) => button.addEventListener("click", () => {
  currentView = button.dataset.view;
  currentFilter = "all";
  if (button.dataset.view === "finance") financeJustEntered = true;
  render();
  $(".sidebar").classList.remove("open");
}));
$$(".filter").forEach((button) => button.addEventListener("click", () => { currentFilter = button.dataset.filter; render(); }));
$$(".new-task-trigger").forEach((button) => button.addEventListener("click", () => openTaskModal()));
$("#quickAddBtn").addEventListener("click", addQuickTask);
$("#quickTaskInput").addEventListener("keydown", (event) => { if (event.key === "Enter") addQuickTask(); });
$("#taskForm").addEventListener("submit", submitTask);
$("#closeModalBtn").addEventListener("click", closeTaskModal);
$("#cancelBtn").addEventListener("click", closeTaskModal);
$("#deleteTaskBtn").addEventListener("click", deleteTask);
$("#taskGoogleCalBtn")?.addEventListener("click", openGoogleCalendarForCurrentTask);
$("#addStepBtn").addEventListener("click", addStep);
$("#newStepInput").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); addStep(); } });
$("#modalBackdrop").addEventListener("click", (event) => { if (event.target === event.currentTarget) closeTaskModal(); });
$("#menuBtn").addEventListener("click", () => $(".sidebar").classList.toggle("open"));
$("#exportBtn").addEventListener("click", () => exportAllData().catch((error) => alert("Não foi possível gerar o arquivo: " + (error.message || error))));
$("#backupsBtn")?.addEventListener("click", openBackupsModal);
$("#forceSyncBtn")?.addEventListener("click", forceSyncAllDocs);
initRemindersPanel();
initWeeklyReview();

initGoogleCalendar();
updatePushButton();
$("#closeBackupsBtn")?.addEventListener("click", closeBackupsModal);
$("#backupsBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeBackupsModal(); });

$("#addFixedBtn")?.addEventListener("click", () => addFinanceEntry("fixed"));
$("#addVariableBtn")?.addEventListener("click", () => addFinanceEntry("variable"));
document.querySelectorAll("[data-q-add]").forEach((btn) => btn.addEventListener("click", () => {
  const [n, kind] = btn.dataset.qAdd.split("|");
  addFinanceEntry(kind, Number(n));
}));
$("#newMonthBtn")?.addEventListener("click", addNextMonth);
$("#openBoardBtn")?.addEventListener("click", openFinanceBoard);
$("#closeBoardBtn")?.addEventListener("click", closeFinanceBoard);
$("#financeBoardBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeFinanceBoard(); });
initInvestments();
$("#boardDeleteBtn")?.addEventListener("click", () => { if (boardMonthKey) deleteFinanceMonth(boardMonthKey); });
$("#boardGoalInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addBoardGoal(); } });
const boardAddBtns = document.querySelectorAll(".board-add-btn");
if (boardAddBtns[0]) boardAddBtns[0].addEventListener("click", addBoardGoal);
if (boardAddBtns[1]) boardAddBtns[1].addEventListener("click", addBoardCheck);
$("#boardCheckInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addBoardCheck(); } });
$("#boardDescText")?.addEventListener("input", () => {
  const m = boardMonth();
  if (!m) return;
  m.description = $("#boardDescText").value;
  $("#boardDescMeta").textContent = m.description.length + " caracteres";
  saveFinanceSoon();
});
$("#finIncomeInput")?.addEventListener("input", () => {
  const m = financeActiveMonth();
  if (!isMonthEditable(m)) return;
  m.income = parseMoney($("#finIncomeInput").value);
  saveFinanceSoon();
});
$("#finIncomeInput")?.addEventListener("blur", () => {
  $("#finIncomeInput").value = moneyInputDisplay(financeActiveMonth().income);
  renderFinanceSummary();
});
$("#finIncomeInput")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("#finIncomeInput").blur();
});

// Sempre a partir do dia 1: com setMonth() num dia 29, 30 ou 31 o mês
// "transbordava" (31/out + 1 mês = 1/dez) e o calendário pulava ou repetia um mês.
$("#calPrevMonthBtn")?.addEventListener("click", () => {
  calCurrentDate = new Date(calCurrentDate.getFullYear(), calCurrentDate.getMonth() - 1, 1);
  renderCalendar();
});
$("#calNextMonthBtn")?.addEventListener("click", () => {
  calCurrentDate = new Date(calCurrentDate.getFullYear(), calCurrentDate.getMonth() + 1, 1);
  renderCalendar();
});
$("#calTodayBtn")?.addEventListener("click", () => {
  calCurrentDate = new Date();
  calSelectedDate = today();
  render();
});

$("#passwordForm")?.addEventListener("submit", submitAuth);
$("#logoutBtn")?.addEventListener("click", async () => {
  await flushCloudWrites();
  const pending = pendingDocs();
  if (pending.size) {
    const names = [...pending].map((id) => SYNC_DOC_LABELS[id] || "Documento " + id).join(", ");
    if (!confirm(`Ainda há alterações que não chegaram à nuvem (${names}). Se sair agora, elas se perdem.\n\nSair mesmo assim?`)) return;
  }
  const uid = authUser ? authUser.uid : null;
  if (fbAuth && window.__fbModular) await window.__fbModular.signOut(fbAuth);
  // Ao sair, os dados não ficam neste navegador para a próxima pessoa.
  clearLocalSectionData(uid);
  try { localStorage.removeItem(AUTH_LOCAL_UID_KEY); } catch {}
  render();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!$("#modalBackdrop").classList.contains("hidden")) closeTaskModal();
  }
});

syncBucketsWithTasks();
setupSidebarDropTargets();
refreshListOptions();
ensureCurrentMonth();
updateFinanceNavCount();
updateStudiesNavCount();
render();
initFirebaseAuth();

// Pedir permissão para lembretes/alarmes do navegador
if ("Notification" in window && Notification.permission === "default") {
  setTimeout(() => {
    try { Notification.requestPermission(); } catch (e) {}
  }, 3000);
}

// Iniciar verificação de alarmes e lembretes em segundo plano
setInterval(checkAlarmsAndReminders, 30000);
setInterval(runDailyCloudBackup, 60 * 60 * 1000);
checkAlarmsAndReminders();

function scheduleNextMidnight() {
  const nowDate = new Date();
  const next = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 1, 0, 0, 1);
  const delay = next.getTime() - nowDate.getTime();
  setTimeout(() => {
    runDayRollover();
    render();
    scheduleNextMidnight();
  }, delay);
}
scheduleNextMidnight();
