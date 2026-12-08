// Arquivo gerado por scripts/build-app.js a partir de src/app/. Não edite aqui: edite src/app/ e rode `npm run build`.
const STORAGE_KEY = "ritmo-tasks-v2";
const FINANCE_CATEGORIES = ["Mercado", "Alimentação fora", "Transporte", "Casa", "Saúde", "Beleza", "Lazer", "Compras", "Educação", "Outros"];
const BUDGET_THRESHOLDS = [80, 100];
const DEBT_KINDS = ["Cartão de crédito", "Empréstimo", "Financiamento", "Cheque especial", "Parcelamento", "Pessoa conhecida", "Outro"];
// Constantes usadas pelas funções que leem o estado salvo no aparelho. Precisam
// vir antes de `let financeState/studiesState = (() => ...)()`, que rodam no
// carregamento: uma `const` declarada depois ainda não existe nesse momento.
const EDITAL_HISTORY_MAX = 40;
// Estudos · Jurisprudência e Provas (também lidos no carregamento).
const JURIS_COURTS = ["STF", "STJ", "TST", "TSE", "STM", "TCU", "TNU", "TRF", "TJ", "TRT", "TCE"];
const JURIS_TYPES = ["Súmula", "Súmula vinculante", "Repercussão geral (tema)", "Recurso repetitivo (tema)", "Informativo", "Acórdão", "IRDR / IAC", "Orientação jurisprudencial", "Enunciado", "Outro"];
const JURIS_STATUSES = [["estudar", "Para estudar"], ["revisar", "Revisar"], ["dominado", "Dominado"]];
const EXAM_KINDS = ["Prova oficial", "Prova anterior", "Simulado", "Lista de questões"];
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
    lastWeeklyReview: /^\d{4}-\d{2}-\d{2}$/.test(String(p.lastWeeklyReview || "")) ? String(p.lastWeeklyReview) : ""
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
let studiesHydrated = false;
let beautyHydrated = false;
let studyLibHydrated = false;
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
  studiesHydrated = false;
  beautyHydrated = false;
  studyLibHydrated = false;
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
// Firestore (doc 10, "Biblioteca de estudos"), separado do doc 4 (Estudos) para
// que um aparelho com versão antiga do app não apague estes dados ao salvar.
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
// Mesmos intervalos das revisões que já existem em Estudos (R1, 7, 15, 30, 60).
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
// ===== Saúde e Treinos (removidos) =====
// Os documentos 3 (Saúde) e 8 (Treinos) continuam na nuvem, intactos, e seguem
// nos backups diários como arquivados; o app só não lê nem grava mais.
const HEALTH_ROW_ID = 3;
const WORKOUT_ROW_ID = 8;
function studiesIAEndpoint() {
  return aiFunctionUrl("assistente-estudos");
}
const STUDIES_IA_ENDPOINT = studiesIAEndpoint();
// Precisa ser declarada aqui: renderFinance() lê esta variável, e ela só era
// criada ao clicar em "Finanças" no menu. Quando renderFinance() rodava antes
// disso (ex.: atualização vinda da nuvem), dava ReferenceError e a função
// abortava no meio, deixando a aba sem atualizar.
let financeJustEntered = false;

/* ============================= ESTUDOS ============================= */
const STUDIES_STORAGE_KEY = "ritmo-studies-v1";
const STUDIES_ROW_ID = 4;
// Blocos da rotina de um item/revisão de estudo (ver studyPieceWhen). Fica acima
// de studiesState: o normalizador roda ao carregar.
const STUDY_PIECE_SLOTS = ["manha", "trabalho", "tarde", "noite"];
let studiesState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(STUDIES_STORAGE_KEY) || "null");
    if (stored) return normalizeStudies(stored);
  } catch {}
  return defaultStudiesState();
})();

// ---- Estudos · Jurisprudência e Provas ----
// Documento próprio no Firestore (não dentro de Estudos): teses e julgados
// podem ocupar bastante espaço (limite de 1 MB por documento) e, separado, um
// aparelho com versão antiga do app não apaga esses dados ao salvar Estudos.
const STUDY_LIB_STORAGE_KEY = "ritmo-study-lib-v1";
const STUDY_LIB_ROW_ID = 6;

function defaultStudyLibState() {
  return { jurisprudence: [], exams: [] };
}
function normalizeStudyLib(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const int = (v) => Math.max(0, Math.round(num(v)));
  const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const statusKeys = JURIS_STATUSES.map((s) => s[0]);
  return {
    jurisprudence: (Array.isArray(r.jurisprudence) ? r.jurisprudence : []).map((j) => ({
      id: str(j && j.id, 80) || makeId(),
      court: str(j && j.court, 40).trim(),
      type: JURIS_TYPES.includes(j && j.type) ? j.type : "Outro",
      reference: str(j && j.reference, 160).trim(),
      organ: str(j && j.organ, 80),
      date: isoDate(j && j.date),
      subject: str(j && j.subject, 120).trim(),
      thesis: str(j && j.thesis, 6000),
      keywords: (Array.isArray(j && j.keywords) ? j.keywords : []).map((k) => str(k, 40).trim()).filter(Boolean).slice(0, 20),
      link: /^https?:\/\//i.test(String((j && j.link) || "")) ? str(j.link, 500) : "",
      notes: str(j && j.notes, 3000),
      status: statusKeys.includes(j && j.status) ? j.status : "estudar",
      favorite: Boolean(j && j.favorite),
      reviewTopicId: str(j && j.reviewTopicId, 80),
      createdAt: num(j && j.createdAt) || Date.now()
    })).filter((j) => j.reference || j.thesis),
    exams: (Array.isArray(r.exams) ? r.exams : []).map((e) => {
      const total = int(e && e.total);
      const correct = Math.min(total || Infinity, int(e && e.correct));
      const wrong = Math.min(Math.max(0, (total || Infinity) - correct), int(e && e.wrong));
      return {
        id: str(e && e.id, 80) || makeId(),
        status: e && e.status === "agendada" ? "agendada" : "realizada",
        kind: EXAM_KINDS.includes(e && e.kind) ? e.kind : "Simulado",
        name: str(e && e.name, 160).trim(),
        board: str(e && e.board, 80).trim(),
        date: isoDate(e && e.date),
        time: /^\d{2}:\d{2}$/.test(String((e && e.time) || "")) ? e.time : "",
        place: str(e && e.place, 160),
        editalId: str(e && e.editalId, 80),
        total, correct, wrong,
        minutes: int(e && e.minutes),
        cutoff: Math.min(100, Math.max(0, num(e && e.cutoff))),
        cebraspe: Boolean(e && e.cebraspe),
        subjects: (Array.isArray(e && e.subjects) ? e.subjects : []).map((s) => {
          const sTotal = int(s && s.total);
          return { id: str(s && s.id, 80) || makeId(), name: str(s && s.name, 120).trim(), total: sTotal, correct: Math.min(sTotal, int(s && s.correct)) };
        }).filter((s) => s.name && s.total > 0),
        notes: str(e && e.notes, 3000),
        createdAt: num(e && e.createdAt) || Date.now()
      };
    }).filter((e) => e.name)
  };
}
let studyLibState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(STUDY_LIB_STORAGE_KEY) || "null");
    if (stored) return normalizeStudyLib(stored);
  } catch {}
  return defaultStudyLibState();
})();

function saveStudyLib() {
  try { localStorage.setItem(STUDY_LIB_STORAGE_KEY, JSON.stringify(studyLibState)); }
  catch (e) { console.warn("localStorage jurisprudência/provas cheio:", e); }
  syncStudyLibToCloud();
  syncPushRemindersSoon();
}
function syncStudyLibToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!studyLibHydrated) return deferCloudWrite(STUDY_LIB_ROW_ID);
  // O Firestore recusa documentos acima de 1 MB: avisa antes de chegar lá.
  try {
    const size = new Blob([JSON.stringify(studyLibState)]).size;
    if (size > 900000) showToast("Jurisprudência e provas estão perto do limite de espaço. Resuma teses longas.");
  } catch {}
  fsSet(STUDY_LIB_ROW_ID, studyLibState).catch((error) => console.warn("Study lib sync error:", error));
}
function applyStudyLibRemote(data) {
  studyLibHydrated = true;
  if (!data) return;
  if (isTypingNow()) { retryRemoteApplyLater("studyLib", () => applyStudyLibRemote(data)); return; }
  studyLibState = normalizeStudyLib(data);
  localStorage.setItem(STUDY_LIB_STORAGE_KEY, JSON.stringify(studyLibState));
  if (currentView === "studies") {
    const scrollBefore = window.scrollY;
    renderStudies();
    if (scrollBefore > 0) window.scrollTo({ top: scrollBefore });
  }
  syncPushRemindersSoon();
}
function listenToStudyLib() {
  if (!fsDb) return;
  return fsWatch(STUDY_LIB_ROW_ID, (data) => {
    if (data) applyStudyLibRemote(data);
    else studyLibHydrated = true;
  });
}

function defaultStudiesState() {
  return {
    subjects: [],
    tasks: [],
    notes: [],
    editalAnalysis: null,
    editalHistory: [],
    editalActiveId: "",
    reviewTopics: [],
    studyPlans: [],
    schedule: null,
    reviewReminderTime: "08:00",
    anpd: normalizeAnpd(null)
  };
}

const STUDY_STAGE_KEYS = ["conhecimento", "reconhecimento", "solidificacao"];

// Itens dos temas de edital e do cronograma (os blocos do cronograma usam as etapas).
function defaultStudyStages() {
  return {
    conhecimento: [{ text: "Assistir videoaula / leitura", done: false }],
    reconhecimento: [{ text: "Fazer resumo ou flashcards", done: false }],
    solidificacao: [{ text: "Resolver questões", done: false }]
  };
}
// Assunto criado à mão nasce sem etapas: é só estudar, marcar e ele vai para as revisões.
function emptyStudyStages() {
  return { conhecimento: [], reconhecimento: [], solidificacao: [] };
}

// Onde o item/revisão fica na rotina (ver 18-rotina-estudo.js): dia, bloco e
// horário (e a posição no bloco). Só entram quando preenchidos, para não mudar os itens antigos.
// Blocos: STUDY_PIECE_SLOTS, no topo do arquivo.
function studyPieceWhen(src) {
  const out = {};
  if (src && /^\d{4}-\d{2}-\d{2}$/.test(String(src.date || ""))) out.date = src.date;
  if (src && STUDY_PIECE_SLOTS.includes(src.slot)) out.slot = src.slot;
  if (src && /^\d{2}:\d{2}$/.test(String(src.time || ""))) out.time = src.time;
  // Posição no bloco, quando a pessoa arrastou (ver renumberRoutineEntries).
  if (src && typeof src.order === "number" && Number.isFinite(src.order)) out.order = src.order;
  return out;
}

// Itens com o mesmo texto na mesma etapa viram um só (feito, se algum estava
// feito): eram cópias criadas ao juntar as versões de dois aparelhos.
function normalizeStageItems(arr) {
  const out = [];
  (Array.isArray(arr) ? arr : [])
    .map((it) => ({ text: String((it && it.text) || "").trim(), done: Boolean(it && it.done), ...studyPieceWhen(it) }))
    .filter((it) => it.text)
    .forEach((it) => {
      const same = out.find((x) => x.text === it.text);
      if (!same) { out.push(it); return; }
      if (it.done && !same.done) Object.assign(same, it);
    });
  return out;
}

function normalizeStudies(raw) {
  return anpdPurgeLegacy({
    subjects: (Array.isArray(raw.subjects) ? raw.subjects : []).map((s) => ({
      id: String((s && s.id) || makeId()),
      name: String((s && s.name) || ""),
      color: String((s && s.color) || "amber")
    })).filter((s) => s.name),
    tasks: (Array.isArray(raw.tasks) ? raw.tasks : []).map((t) => ({
      id: String((t && t.id) || makeId()),
      title: String((t && t.title) || ""),
      subject: String((t && t.subject) || ""),
      date: String((t && t.date) || ""),
      done: Boolean(t && t.done),
      createdAt: Number((t && t.createdAt) || 0),
      planId: String((t && t.planId) || ""),
      // Prova do assunto escolhida na mão ("" = automática, "none" = nenhuma;
      // ver 16-estudos-por-prova.js).
      examId: String((t && t.examId) || "").slice(0, 80),
      reviewTopicId: String((t && t.reviewTopicId) || ""),
      // Tipo da atividade: "" = assunto (3 etapas), "juris" = julgado (etapa
      // Leitura; tese e dados do julgado em studyLibState.jurisprudence, pelo
      // jurisId, para não pesar neste documento).
      kind: t && t.kind === "juris" ? "juris" : "",
      jurisId: String((t && t.jurisId) || "").slice(0, 80),
      notes: String((t && t.notes) || "").slice(0, 3000),
      // Assunto da matriz de preparação ANPD a que esta atividade pertence
      // (03-estudos-trilhas-dados.js) e as recuperações ativas registradas
      // nele: { date, total, correct, note }.
      anpdSubject: String((t && t.anpdSubject) || "").slice(0, 60),
      recalls: (Array.isArray(t && t.recalls) ? t.recalls : []).map((q) => {
        const total = Math.max(0, Math.round(Number(q && q.total) || 0));
        return {
          date: /^\d{4}-\d{2}-\d{2}$/.test(String((q && q.date) || "")) ? q.date : today(),
          total,
          correct: Math.min(total, Math.max(0, Math.round(Number(q && q.correct) || 0))),
          note: String((q && q.note) || "").slice(0, 400)
        };
      }).filter((q) => q.total > 0).slice(-200),
      // Erros que o recomeço das revisões apagaria (julgado "não lembrei"):
      // { date, tag, note }, para o caderno de erros.
      errors: (Array.isArray(t && t.errors) ? t.errors : []).map((e) => ({
        date: /^\d{4}-\d{2}-\d{2}$/.test(String((e && e.date) || "")) ? e.date : today(),
        tag: String((e && e.tag) || "").slice(0, 60),
        note: String((e && e.note) || "").slice(0, 400)
      })).filter((e) => e.note).slice(-50),
      // Questões resolvidas no assunto: { date, total, correct, note }.
      questions: (Array.isArray(t && t.questions) ? t.questions : []).map((q) => {
        const total = Math.max(0, Math.round(Number(q && q.total) || 0));
        return {
          date: /^\d{4}-\d{2}-\d{2}$/.test(String((q && q.date) || "")) ? q.date : today(),
          total,
          correct: Math.min(total, Math.max(0, Math.round(Number(q && q.correct) || 0))),
          note: String((q && q.note) || "").slice(0, 400)
        };
      }).filter((q) => q.total > 0).slice(-200),
      stages: {
        conhecimento: normalizeStageItems(t && t.stages && t.stages.conhecimento),
        reconhecimento: normalizeStageItems(t && t.stages && t.stages.reconhecimento),
        solidificacao: normalizeStageItems(t && t.stages && t.stages.solidificacao)
      }
    })).filter((t) => t.title),
    notes: (Array.isArray(raw.notes) ? raw.notes : []).map((n) => ({
      id: String((n && n.id) || makeId()),
      subject: String((n && n.subject) || ""),
      text: String((n && n.text) || ""),
      updatedAt: Number((n && n.updatedAt) || 0)
    })).filter((n) => n.text),
    ...normalizeEditalHistory(raw),
    reviewTopics: normalizeReviewTopics(raw.reviewTopics),
    studyPlans: (Array.isArray(raw.studyPlans) ? raw.studyPlans : []).map((p) => ({
      id: String((p && p.id) || makeId()),
      examId: String((p && p.examId) || ""),
      editalId: String((p && p.editalId) || ""),
      weekdays: (Array.isArray(p && p.weekdays) ? p.weekdays : [1, 2, 3, 4, 5, 6]).map(Number).filter((d) => d >= 0 && d <= 6),
      reserve: Boolean(p && p.reserve),
      includeLow: p && p.includeLow === false ? false : true,
      // Plano criado pelo cronograma (16-estudos-cronograma.js).
      scheduleId: String((p && p.scheduleId) || ""),
      createdAt: Number((p && p.createdAt) || Date.now())
    })).filter((p) => p.examId),
    schedule: normalizeStudySchedule(raw.schedule),
    // Horário do aviso diário das revisões ("" = desligado). Contas antigas,
    // sem o campo, começam com 08:00.
    reviewReminderTime: raw.reviewReminderTime === undefined ? "08:00"
      : (/^\d{2}:\d{2}$/.test(String(raw.reviewReminderTime)) ? String(raw.reviewReminderTime) : ""),
    anpd: normalizeAnpd(raw.anpd)
  });
}

// Aviso push das revisões espaçadas: um por dia (nos próximos 7 dias) que tenha
// revisão marcada, no horário escolhido; o de hoje também conta as atrasadas.
// Some da fila quando as revisões do dia são concluídas.
function buildStudiesPushReminders(now) {
  const time = studiesState.reviewReminderTime;
  if (!time) return [];
  const [hh, mm] = time.split(":").map(Number);
  const todayIso = today();
  const pending = [];
  studiesState.reviewTopics.forEach((topic) => {
    topic.reviews.forEach((r) => { if (!r.done && r.dueDate) pending.push({ topic, review: r }); });
  });
  const items = [];
  for (let i = 0; i < 7; i++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh, mm);
    if (day.getTime() <= now.getTime()) continue;
    const iso = toIsoDate(day);
    const due = pending.filter((p) => p.review.dueDate === iso);
    const overdue = i === 0 ? pending.filter((p) => p.review.dueDate < todayIso).length : 0;
    if (!due.length && !overdue) continue;
    const names = due.slice(0, 3).map((p) => p.topic.title + " " + p.review.stage);
    const extra = due.length > 3 ? ` e mais ${due.length - 3}` : "";
    const parts = [];
    if (due.length) parts.push(names.join(" · ") + extra);
    if (overdue) parts.push(overdue === 1 ? "1 atrasada" : `${overdue} atrasadas`);
    items.push({
      taskId: "studies-reviews-" + iso,
      title: due.length ? `🔁 ${due.length === 1 ? "1 revisão" : due.length + " revisões"} para hoje` : "🔁 Revisões atrasadas",
      body: parts.join(" — "),
      fireAt: day
    });
  }
  return items;
}

// Editais salvos. Antes só existia `editalAnalysis` (uma análise por vez, que a
// próxima apagava). Agora cada análise fica em `editalHistory` para consulta, e
// `editalAnalysis` continua espelhando a que está aberta — assim um aparelho
// ainda com a versão antiga do app segue mostrando o edital atual.
function normalizeEditalHistory(raw) {
  const history = (Array.isArray(raw.editalHistory) ? raw.editalHistory : [])
    .map((item) => {
      const analysis = normalizeEditalAnalysis(item);
      return analysis ? { ...analysis, id: String(item.id || makeId()) } : null;
    })
    .filter(Boolean);
  const legacy = normalizeEditalAnalysis(raw.editalAnalysis);
  // Migração: a análise única antiga entra no histórico uma vez só.
  if (legacy && !history.some((h) => h.analyzedAt === legacy.analyzedAt)) {
    history.unshift({ ...legacy, id: "edital-" + legacy.analyzedAt });
  }
  history.sort((a, b) => b.analyzedAt - a.analyzedAt);
  const trimmed = history.slice(0, EDITAL_HISTORY_MAX);
  let activeId = String(raw.editalActiveId || "");
  if (!trimmed.some((h) => h.id === activeId)) {
    const match = legacy && trimmed.find((h) => h.analyzedAt === legacy.analyzedAt);
    activeId = match ? match.id : "";
  }
  const active = trimmed.find((h) => h.id === activeId) || null;
  return { editalHistory: trimmed, editalActiveId: activeId, editalAnalysis: active ? stripEditalId(active) : null };
}
function stripEditalId(item) {
  const { id, ...analysis } = item;
  return analysis;
}
function activeEdital() {
  return studiesState.editalHistory.find((h) => h.id === studiesState.editalActiveId) || null;
}
function setActiveEdital(id) {
  studiesState.editalActiveId = id || "";
  const active = activeEdital();
  studiesState.editalAnalysis = active ? stripEditalId(active) : null;
}

function normalizeReviewTopics(raw) {
  return (Array.isArray(raw) ? raw : []).map((t) => ({
    id: (t && t.id) || makeId(),
    subject: String((t && t.subject) || "Geral").trim(),
    title: String((t && t.title) || "").trim(),
    studyDate: String((t && t.studyDate) || today()),
    cycleModel: String((t && t.cycleModel) || "classic"),
    customIntervals: Array.isArray(t && t.customIntervals) ? t.customIntervals.filter((d) => Number(d) !== 1) : [7, 15, 30, 60],
    // O ciclo não tem mais o R1 (dia seguinte): a R1 ainda pendente sai e o
    // tema segue para a R7. A R1 já feita fica no histórico.
    reviews: Array.isArray(t && t.reviews) ? t.reviews.filter((r, i, all) => !(r && r.stage === "R1" && !r.done && all.length > 1)).map((r, i) => ({
      stage: (r && r.stage) || ("R" + ((r && r.dayOffset) || (i + 1))),
      dayOffset: Number(r && r.dayOffset) || 1,
      dueDate: String((r && r.dueDate) || ""),
      done: Boolean(r && r.done),
      completedAt: (r && r.completedAt) || null,
      score: String((r && r.score) || ""),
      notes: String((r && r.notes) || ""),
      // Como foi a revisão: "bem", "medio", "mal" ou "" (não informado).
      grade: ["bem", "medio", "mal"].includes(r && r.grade) ? r.grade : "",
      ...(() => { const w = studyPieceWhen(r); delete w.date; return w; })()
    })) : [],
    notes: String((t && t.notes) || ""),
    difficulty: String((t && t.difficulty) || "medium"),
    createdAt: (t && t.createdAt) || new Date().toISOString()
  })).filter((t) => t.title);
}

function normalizeEditalAnalysis(raw) {
  if (!raw || !Array.isArray(raw.topics)) return null;
  return {
    banca: raw.banca ? String(raw.banca) : null,
    examName: raw.examName ? String(raw.examName) : null,
    // Nome curto para os selos (ex.: "TCE-SP"); vem nos editais prontos.
    short: raw.short ? String(raw.short).slice(0, 20) : "",
    summary: String(raw.summary || ""),
    analyzedAt: Number(raw.analyzedAt) || Date.now(),
    topics: raw.topics.map((t) => ({
      subject: String((t && t.subject) || ""),
      title: String((t && t.title) || ""),
      priority: ["alta", "media", "baixa"].includes(t && t.priority) ? t.priority : "media",
      reason: String((t && t.reason) || ""),
      added: Boolean(t && t.added),
      // Título do assunto quando o tema veio de outro edital com outro nome
      // (troca do simulado pelo oficial, 16-estudos-cronograma-edital.js).
      ...(t && t.aka ? { aka: String(t.aka).slice(0, 300) } : {})
    })).filter((t) => t.title && t.subject)
  };
}

function studyStageTitle(key) {
  return key === "conhecimento" ? "1. Conhecimento"
    : key === "reconhecimento" ? "2. Reconhecimento"
    : "3. Solidificação";
}

function studyStageIcon(key) {
  return key === "conhecimento" ? "📘"
    : key === "reconhecimento" ? "🔎"
    : "🎯";
}

function studyStageProgress(t, key) {
  const items = t.stages[key] || [];
  return items.filter((i) => i.done).length + "/" + items.length;
}

function saveStudies() {
  try { localStorage.setItem(STUDIES_STORAGE_KEY, JSON.stringify(studiesState)); }
  catch (e) { console.warn("localStorage estudos cheio/quota:", e); }
  syncStudiesToCloud();
  syncPushRemindersSoon();
  // O cartão de progresso do topo também conta tarefas de Estudos.
  if (passwordReady) updateProgress();
}

function syncStudiesToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!studiesHydrated) return deferCloudWrite(STUDIES_ROW_ID);
  fsSet(STUDIES_ROW_ID, studiesState).catch((error) => console.error("Studies sync error:", error));
}

function applyStudiesRemote(data) {
  studiesHydrated = true;
  if (!data || !Array.isArray(data.tasks)) return;
  if (isTypingNow()) { retryRemoteApplyLater("studies", () => applyStudiesRemote(data)); return; }
  const incoming = normalizeStudies(data);
  // soma assinatura simples: mantem apenas se o remoto for maior (simplificado p/ multi-device)
  studiesState = incoming;
  localStorage.setItem(STUDIES_STORAGE_KEY, JSON.stringify(studiesState));
  if (currentView === "studies") renderStudies();
  updateProgress();
  renderCalendar();
  syncPushRemindersSoon();
}

function listenToStudies() {
  if (!fsDb) return;
  return fsWatch(STUDIES_ROW_ID, (data) => {
    if (data) applyStudiesRemote(data);
    else studiesHydrated = true;
  });
}

// "Recomeçar Estudos do zero": apaga assuntos, julgados, revisões, provas,
// editais, planos e notas (os dois documentos, 4 e 6). Os editais prontos
// continuam no app; o backup diário guarda a cópia anterior por 30 dias.
function resetStudies() {
  const reminder = studiesState.reviewReminderTime;
  // A matriz da preparação ANPD (módulos, assuntos, pesos e ajustes) fica: só o
  // histórico ligado a ela (tarefas, plano e registros) é apagado com o resto.
  const anpd = studiesState.anpd;
  studiesState = { ...defaultStudiesState(), reviewReminderTime: reminder };
  if (anpd) {
    studiesState.anpd = { ...anpd, plan: {}, log: [] };
  }
  studyLibState = defaultStudyLibState();
  saveStudies();
  saveStudyLib();
}
// ==================== Estudos · Preparação ANPD · Dados ====================
// Plataforma de preparação para o concurso da ANPD: três trilhas independentes
// (Proteção de Dados e Direito Digital; Regulação, Administração e Direito
// Público; Conhecimentos Gerais) num cronograma único. Tudo fica em
// studiesState.anpd (mesmo documento de Estudos, então autenticação, nuvem,
// sincronização e backups continuam os mesmos). Os assuntos da matriz viram
// tarefas de Estudos (task.anpdSubject = id do assunto) só quando a pessoa começa a estudar,
// e é nelas que ficam as etapas, as questões, as recuperações ativas e as
// revisões espaçadas já existentes — nada é duplicado.
//
// ATENÇÃO À ORDEM DE CARREGAMENTO: normalizeStudies() roda ao carregar, antes
// dos arquivos seguintes. Este arquivo só pode usar funções (que sobem para o
// topo), nunca constantes declaradas em arquivos posteriores.

function anpdTrackDefs() {
  return [
    { id: "t1", name: "Proteção de Dados e Direito Digital", short: "Proteção de Dados" },
    { id: "t2", name: "Regulação, Administração e Direito Público", short: "Regulação e Administração" },
    { id: "t3", name: "Conhecimentos Gerais e Complementares", short: "Conhecimentos Gerais" }
  ];
}
function anpdDefaultConfig() {
  return {
    // % do tempo diário de cada trilha (cronograma) e % de cada trilha no indicador geral.
    timeShare: { t1: 60, t2: 30, t3: 10 },
    readyWeight: { t1: 60, t2: 30, t3: 10 },
    // Minutos disponíveis por dia da semana (0 = domingo).
    minutesByWeekday: [60, 180, 180, 180, 180, 180, 180],
    // Teto do tempo do dia reservado às revisões (sobe para o dobro se houver muitas atrasadas).
    reviewCapPct: 30,
    // Para o domínio de uma trilha valer: % mínima de assuntos (por peso) e nº mínimo de assuntos com dados.
    minCoveragePct: 25,
    minSubjects: 5
  };
}

function anpdStatuses() { return ["confirmado", "previsto", "complementar"]; }
function anpdPriorities() { return ["alta", "media", "baixa"]; }

function normalizeAnpd(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const num = (v, min, max, dflt) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const dflt = anpdDefaultConfig();
  const trackIds = anpdTrackDefs().map((t) => t.id);
  const pct = (src, fallback) => {
    const out = {};
    trackIds.forEach((id) => { out[id] = num(src && src[id], 0, 100, fallback[id]); });
    return out;
  };
  const tracks = anpdTrackDefs().map((t) => {
    const saved = (Array.isArray(r.tracks) ? r.tracks : []).find((x) => x && x.id === t.id);
    return { id: t.id, name: str(saved && saved.name, 80).trim() || t.name, short: str(saved && saved.short, 40).trim() || t.short };
  });
  const modules = (Array.isArray(r.modules) ? r.modules : []).map((m, i) => ({
    id: str(m && m.id, 60) || makeId(),
    track: trackIds.includes(m && m.track) ? m.track : "t1",
    name: str(m && m.name, 120).trim(),
    discipline: str(m && m.discipline, 80).trim(),
    weight: num(m && m.weight, 1, 5, 3),
    order: Number.isFinite(Number(m && m.order)) ? Number(m.order) : i,
    active: !(m && m.active === false)
  })).filter((m) => m.name);
  const moduleIds = new Set(modules.map((m) => m.id));
  const subjects = (Array.isArray(r.subjects) ? r.subjects : []).map((s, i) => ({
    id: str(s && s.id, 60) || makeId(),
    module: str(s && s.module, 60),
    title: str(s && s.title, 200).trim(),
    // Referência normativa e alterações registradas (nada é preenchido por inferência).
    ref: str(s && s.ref, 300).trim(),
    norm: (Array.isArray(s && s.norm) ? s.norm : []).map((n) => ({ date: iso(n && n.date) || today(), note: str(n && n.note, 400).trim() })).filter((n) => n.note).slice(-30),
    status: anpdStatuses().includes(s && s.status) ? s.status : "previsto",
    priority: anpdPriorities().includes(s && s.priority) ? s.priority : "media",
    difficulty: Math.round(num(s && s.difficulty, 1, 3, 2)),
    minutes: Math.round(num(s && s.minutes, 0, 240, 0)),
    // Frequência de cobrança: questões em provas anteriores. Só vale se a pessoa preencher.
    freq: s && s.freq !== undefined && s.freq !== null && s.freq !== "" && Number.isFinite(Number(s.freq)) ? Math.max(0, Math.round(Number(s.freq))) : null,
    order: Number.isFinite(Number(s && s.order)) ? Number(s.order) : i,
    active: !(s && s.active === false)
  })).filter((s) => s.title && moduleIds.has(s.module));
  // Plano de cada dia: { "aaaa-mm-dd": { items: [...], minutes, createdAt } }
  const plan = {};
  const keepFrom = addDaysIso(today(), -150);
  Object.entries(r.plan && typeof r.plan === "object" ? r.plan : {}).forEach(([day, p]) => {
    if (!iso(day) || day < keepFrom || !p || !Array.isArray(p.items)) return;
    const items = p.items.map((it) => ({
      id: str(it && it.id, 120),
      kind: ["estudo", "recuperacao", "questoes", "revisao"].includes(it && it.kind) ? it.kind : "estudo",
      track: trackIds.includes(it && it.track) ? it.track : "t1",
      module: str(it && it.module, 60),
      subject: str(it && it.subject, 60),
      title: str(it && it.title, 200),
      stage: str(it && it.stage, 20),
      reason: str(it && it.reason, 160),
      minutes: Math.round(num(it && it.minutes, 0, 480, 15)),
      topicId: str(it && it.topicId, 80),
      reviewIdx: Math.round(num(it && it.reviewIdx, 0, 20, 0)),
      done: Boolean(it && it.done),
      doneAt: iso(it && it.doneAt),
      perf: it && it.perf && Number(it.perf.total) > 0 ? { total: Math.round(Number(it.perf.total)), correct: Math.min(Math.round(Number(it.perf.total)), Math.max(0, Math.round(Number(it.perf.correct) || 0))) } : null,
      pinned: Boolean(it && it.pinned),
      // Parte do dia escolhida na tela Hoje (manhã, trabalho, tarde, noite); "" = sem bloco.
      slot: ["manha", "trabalho", "tarde", "noite"].includes(it && it.slot) ? it.slot : "",
      // Horário livre escolhido na tela Hoje (HH:MM); "" = sem horário.
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(it && it.time) ? it.time : ""
    })).filter((it) => it.id);
    // `carry`: dia que só tem atividades adiadas de outro dia; o resto do plano é montado quando o dia chegar.
    plan[day] = { minutes: Math.round(num(p.minutes, 0, 1440, 0)), createdAt: Number(p.createdAt) || Date.now(), items, ...(p.carry ? { carry: true } : {}) };
  });
  // Estudo feito fora do plano (registro avulso de desempenho): { date, subject, track, minutes, kind }.
  const log = (Array.isArray(r.log) ? r.log : []).map((l) => ({
    id: str(l && l.id, 60) || makeId(),
    date: iso(l && l.date) || today(),
    track: trackIds.includes(l && l.track) ? l.track : "t1",
    subject: str(l && l.subject, 60),
    kind: str(l && l.kind, 20),
    minutes: Math.round(num(l && l.minutes, 0, 480, 0))
  })).filter((l) => l.date >= keepFrom).slice(-500);
  return {
    v: 1,
    legacyPurged: Boolean(r.legacyPurged),
    seed: Math.round(num(r.seed, 0, 1000, 0)),
    // ids da matriz inicial que a pessoa excluiu: uma atualização da matriz não os traz de volta.
    removed: (Array.isArray(r.removed) ? r.removed : []).map((x) => str(x, 60)).filter(Boolean).slice(0, 600),
    tracks,
    config: {
      timeShare: pct(r.config && r.config.timeShare, dflt.timeShare),
      readyWeight: pct(r.config && r.config.readyWeight, dflt.readyWeight),
      minutesByWeekday: Array.from({ length: 7 }, (_, d) => Math.round(num(r.config && Array.isArray(r.config.minutesByWeekday) ? r.config.minutesByWeekday[d] : undefined, 0, 720, dflt.minutesByWeekday[d]))),
      reviewCapPct: Math.round(num(r.config && r.config.reviewCapPct, 5, 70, dflt.reviewCapPct)),
      minCoveragePct: Math.round(num(r.config && r.config.minCoveragePct, 5, 100, dflt.minCoveragePct)),
      minSubjects: Math.round(num(r.config && r.config.minSubjects, 1, 50, dflt.minSubjects))
    },
    modules,
    subjects,
    plan,
    log
  };
}

// ---- Matriz inicial (preliminar, a confirmar pelo edital) ----
// Cada módulo: [id curto, nome, disciplina, referência comum, [assuntos]].
// Um assunto é um texto, ou [texto, referência] quando a referência é só dele.
// Só entram referências que a própria usuária citou ou dispositivos básicos e
// conhecidos da LGPD; normas da ANPD ficam SEM referência (a conferir): nada
// de resolução, número ou artigo inventado.
function anpdSeedMatrix() {
  const LGPD = "Lei nº 13.709/2018 (LGPD)";
  return [
    { track: "t1", modules: [
      ["m1", "Fundamentos da LGPD", "Proteção de Dados", LGPD, [
        ["Lei nº 13.709/2018: estrutura e fundamentos", LGPD + ", arts. 1º e 2º"], ["Conceitos fundamentais", LGPD + ", art. 5º"],
        ["Princípios", LGPD + ", art. 6º"], ["Âmbito de aplicação", LGPD + ", arts. 3º e 4º"],
        ["Bases legais", LGPD + ", art. 7º"], ["Direitos dos titulares", LGPD + ", arts. 17 a 22"]] ],
      ["m2", "Tratamento de dados pessoais", "Proteção de Dados", LGPD, [
        ["Hipóteses legais de tratamento", LGPD + ", arts. 7º e 11"], ["Consentimento", LGPD + ", art. 8º"],
        ["Legítimo interesse", LGPD + ", art. 10"], ["Dados pessoais sensíveis", LGPD + ", arts. 11 a 13"],
        ["Dados de crianças e adolescentes", LGPD + ", art. 14"], ["Tratamento pelo Poder Público", LGPD + ", arts. 23 a 32"],
        ["Término do tratamento", LGPD + ", arts. 15 e 16"]] ],
      ["m3", "Agentes de tratamento e responsabilidade", "Proteção de Dados", LGPD, [
        "Controlador", "Operador", "Encarregado", ["Responsabilidade civil", LGPD + ", arts. 42 a 45"],
        ["Reparação de danos", LGPD + ", arts. 42 a 45"], ["Governança e boas práticas", LGPD + ", arts. 50 e 51"]] ],
      ["m4", "Regulamentação da ANPD", "Proteção de Dados", "", [
        "Estrutura e competências da ANPD", "Poder normativo da ANPD", "Fiscalização", "Processo administrativo sancionador",
        "Regulamentação sobre incidentes de segurança", "Regulamentação sobre transferência internacional",
        "Regulamentação sobre o encarregado", "Regulamentos e guias orientativos", "Dosimetria e aplicação de sanções"] ],
      ["m5", "ECA Digital", "Direito Digital", "Lei nº 15.211/2025 (ECA Digital)", [
        "Lei nº 15.211/2025: visão geral", "Proteção de crianças e adolescentes no ambiente digital", "Deveres dos fornecedores",
        "Verificação de idade", "Supervisão parental", "Proteção de dados de crianças e adolescentes",
        "Responsabilidade das plataformas", "Fiscalização e regulamentação do ECA Digital", "Relação entre ECA Digital, LGPD e ECA"] ],
      ["m6", "Segurança da informação e governança", "Segurança da Informação", "", [
        "Segurança da informação", ["Incidentes de segurança", LGPD + ", art. 48"], "Relatório de impacto à proteção de dados",
        "Gestão de riscos", "Governança de dados", "Privacidade desde a concepção", ["Transferência internacional de dados", LGPD + ", arts. 33 a 36"],
        "Segurança cibernética"] ],
      ["m7", "Direito Digital e novas tecnologias", "Direito Digital", "", [
        ["Marco Civil da Internet", "Lei nº 12.965/2014 (Marco Civil da Internet)"], "Direitos digitais", "Responsabilidade das plataformas",
        "Inteligência Artificial", ["Decisões automatizadas", LGPD + ", art. 20"], "Vieses algorítmicos", "Governança de IA",
        "Proteção de dados na economia digital"] ]
    ] },
    { track: "t2", modules: [
      ["m1", "Teoria da Regulação", "Regulação", "", [
        "Conceito de regulação", "Estado regulador", "Falhas de mercado", "Assimetria informacional", "Externalidades",
        "Captura regulatória", "Regulação econômica e social", "Poder normativo"] ],
      ["m2", "Agências Reguladoras", "Regulação", "Lei nº 13.848/2019", [
        "Regime jurídico das agências", "Autonomia e independência", "Competências", "Poder normativo das agências",
        "Poder fiscalizatório", "Processo decisório", ["Lei nº 13.848/2019", "Lei nº 13.848/2019"],
        ["Lei nº 10.871/2004 (atribuições e carreira, quando pertinente)", "Lei nº 10.871/2004"]] ],
      ["m3", "Direito Administrativo", "Direito Administrativo", "", [
        "Organização administrativa", "Administração direta e indireta", "Atos administrativos", "Poderes administrativos",
        "Poder de polícia", "Serviços públicos", "Responsabilidade civil do Estado", "Controle da Administração Pública"] ],
      ["m4", "Processo Administrativo", "Direito Administrativo", "Lei nº 9.784/1999", [
        ["Lei nº 9.784/1999", "Lei nº 9.784/1999"], "Princípios do processo administrativo", "Competência", "Instrução processual",
        "Decisão administrativa", "Recursos administrativos", "Anulação e revogação", "Contraditório e ampla defesa"] ],
      ["m5", "Direito Administrativo Sancionador", "Direito Administrativo", "", [
        "Princípios do direito sancionador", "Tipicidade", "Culpabilidade", "Proporcionalidade", "Dosimetria",
        "Sanções administrativas", "Processo sancionador", "Prescrição", "Segurança jurídica"] ],
      ["m6", "Direito Constitucional", "Direito Constitucional", "", [
        "Direitos e garantias fundamentais", "Privacidade e intimidade", ["Proteção de dados pessoais como direito fundamental", "CF/1988, art. 5º, LXXIX (EC 115/2022)"],
        ["Art. 5º da Constituição Federal", "CF/1988, art. 5º"], ["Art. 21, XXVI, e art. 22, XXX, da Constituição", "CF/1988, art. 21, XXVI, e art. 22, XXX"],
        "Competências legislativas", "Administração Pública", "Direitos fundamentais na sociedade digital"] ],
      ["m7", "Transparência e Administração Pública", "Direito Administrativo", "", [
        ["Lei de Acesso à Informação", "Lei nº 12.527/2011 (LAI)"], "Transparência pública", "Sigilo", "Relação entre LAI e LGPD",
        "Ética pública", "Integridade", "Governança pública", ["Lei nº 8.112/1990, conforme pertinência ao edital", "Lei nº 8.112/1990"]] ],
      ["m8", "Legislação institucional da ANPD", "Regulação", "Lei nº 15.352/2026", [
        "Natureza jurídica da ANPD", "Estrutura institucional", "Competências da ANPD", "Autonomia",
        "Organização e funcionamento", "Regime jurídico da Agência"] ]
    ] },
    { track: "t3", modules: [
      ["m1", "Língua Portuguesa", "Língua Portuguesa", "", [
        "Interpretação de textos", "Gramática", "Sintaxe", "Concordância", "Regência", "Pontuação", "Coesão e coerência"] ],
      ["m2", "Redação Oficial", "Língua Portuguesa", "", [
        "Comunicação oficial", "Documentos administrativos", "Padrão ofício", "Clareza, objetividade e impessoalidade"] ],
      ["m3", "Ética e Integridade", "Ética", "", [
        "Ética no serviço público", "Conduta do servidor", "Conflito de interesses", "Integridade pública", "Responsabilidade funcional"] ],
      ["m4", "Administração Pública e Políticas Públicas", "Administração Pública", "", [
        "Modelos de Administração Pública", "Governança", "Planejamento", "Ciclo de políticas públicas", "Avaliação de políticas públicas"] ],
      ["m5", "Economia da Regulação", "Economia", "", [
        "Microeconomia básica", "Oferta e demanda", "Monopólios", "Concorrência", "Externalidades", "Assimetria informacional", "Falhas de mercado"] ],
      ["m6", "Tecnologia e Dados", "Tecnologia da Informação", "", [
        "Fundamentos de tecnologia da informação", "Banco de dados", "Computação em nuvem", "Conceitos de redes", "Segurança digital",
        "Análise de dados", "Estatística básica"] ],
      ["m7", "Inglês Instrumental", "Língua Inglesa", "", [
        "Interpretação de textos em inglês", "Vocabulário técnico", "Textos sobre tecnologia, privacidade e regulação"] ]
    ] }
  ];
}
function anpdSeedVersion() { return 1; }

// Acrescenta à matriz o que falta da matriz inicial (por id estável), sem mexer
// no que a pessoa editou e sem trazer de volta o que ela excluiu. Devolve true
// se mudou algo (para salvar).
function anpdEnsureSeed() {
  let a = studiesState.anpd;
  let changed = false;
  if (!a) { a = studiesState.anpd = normalizeAnpd(null); changed = true; }
  const removed = new Set(a.removed);
  const modIds = new Set(a.modules.map((m) => m.id));
  const subIds = new Set(a.subjects.map((s) => s.id));
  anpdSeedMatrix().forEach((t) => {
    t.modules.forEach(([short, name, discipline, ref, subjects], mi) => {
      const mid = `${t.track}.${short}`;
      if (!modIds.has(mid) && !removed.has(mid)) {
        a.modules.push({ id: mid, track: t.track, name, discipline, weight: 3, order: mi, active: true });
        modIds.add(mid);
        changed = true;
      }
      if (!modIds.has(mid)) return;
      subjects.forEach((entry, si) => {
        const sid = `${mid}.s${si + 1}`;
        if (subIds.has(sid) || removed.has(sid)) return;
        const [title, own] = Array.isArray(entry) ? entry : [entry, ""];
        a.subjects.push({
          id: sid, module: mid, title, ref: own || ref || "", norm: [], status: "previsto", priority: "media",
          difficulty: 2, minutes: 0, freq: null, order: si, active: true
        });
        subIds.add(sid);
        changed = true;
      });
    });
  });
  if (a.seed !== anpdSeedVersion()) { a.seed = anpdSeedVersion(); changed = true; }
  return changed;
}

// Limpeza única do conteúdo anterior (AGU, Transpetro e cronogramas antigos):
// some tudo o que não está ligado a um assunto da matriz da ANPD. Provas,
// jurisprudência e caderno ficam. Roda dentro de normalizeStudies, então vale
// para dados locais e para os que chegam da nuvem; função declarada (hoistada)
// porque normalizeStudies roda no carregamento.
function anpdPurgeLegacy(state) {
  if (!state.anpd || state.anpd.legacyPurged) return state;
  state.tasks = state.tasks.filter((t) => t.anpdSubject || t.kind === "juris");
  const topicIds = new Set(state.tasks.map((t) => t.reviewTopicId).filter(Boolean));
  state.reviewTopics = state.reviewTopics.filter((t) => topicIds.has(t.id));
  const subjectIds = new Set(state.tasks.map((t) => t.subject));
  state.subjects = state.subjects.filter((s) => subjectIds.has(s.id));
  state.studyPlans = [];
  state.schedule = null;
  state.editalAnalysis = null;
  state.editalHistory = [];
  state.editalActiveId = "";
  state.anpd.legacyPurged = true;
  return state;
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
    slot: TASK_SLOTS.includes(raw.slot) ? raw.slot : "",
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
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
/* ============================= ESTUDOS ============================= */
let studiesSearchQuery = "";

// ---- Busca nas atividades de estudo ----
// Ignora maiúsculas e acentos ("revisao" encontra "Revisão").
function normalizeSearchText(text) {
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
function studyTaskMatches(task, query) {
  const j = task.kind === "juris" ? jurisOf(task) : null;
  const haystack = [
    task.title,
    task.subject ? studiesSubjectName(task.subject) : "",
    task.notes,
    ...STUDY_STAGE_KEYS.flatMap((k) => (task.stages[k] || []).map((i) => i.text)),
    ...(j ? [j.type, j.organ, j.thesis, j.notes, ...j.keywords] : [])
  ].map(normalizeSearchText).join("\n");
  // Todas as palavras precisam aparecer (em qualquer ordem).
  return query.split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}
// Marca os trechos encontrados sem perder os acentos do texto original.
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

// ---- Excluir um assunto (e as revisões dele) ----
function deleteStudyTask(id) {
  const task = studiesState.tasks.find((t) => t.id === id);
  if (!task) return false;
  if (task.kind === "juris") return deleteJurisTask(task);
  if (!confirm(`Excluir o assunto "${task.title}" e as revisões dele? Não dá para desfazer.`)) return false;
  studiesState.tasks = studiesState.tasks.filter((t) => t.id !== id);
  if (task.reviewTopicId) studiesState.reviewTopics = studiesState.reviewTopics.filter((r) => r.id !== task.reviewTopicId);
  saveStudies();
  studyRerender();
  showToast("Assunto excluído");
  return true;
}
// ==================== Estudos · Julgados ====================
// Um julgado é uma atividade de estudo como o assunto: fica em
// studiesState.tasks com kind "juris", tem uma etapa só (Leitura: ler e
// escrever a tese com suas palavras) e, ao concluir, as revisões de 7, 15,
// 30 e 60 dias. Os dados do julgado (tribunal, número, tese, notas...) ficam
// em studyLibState.jurisprudence, ligados pelo jurisId: teses longas não
// pesam no documento de Estudos (limite de 1 MB por documento).
//
// A revisão do julgado é em modo cartão: aparece a referência, a pessoa tenta
// lembrar a tese, vira o cartão e diz como foi. "Não lembrei" recomeça as
// revisões do R7.
const JURIS_READ_ITEM = "Ler o julgado e escrever a tese com suas palavras";
let jurisEditingTaskId = null;
let jurisCard = null; // { taskId, topicId, stageIndex }

function jurisOf(task) {
  return task && task.jurisId ? studyLibState.jurisprudence.find((j) => j.id === task.jurisId) || null : null;
}
function jurisRef(j) {
  return [j.court, j.reference].filter(Boolean).join(" · ") || j.type || "Julgado";
}
function jurisSubjects() {
  const names = new Set(studiesState.subjects.map((s) => s.name));
  studyLibState.jurisprudence.forEach((j) => { if (j.subject) names.add(j.subject); });
  return [...names].sort((a, b) => a.localeCompare(b, "pt-BR"));
}
function jurisCourts() {
  const courts = new Set(JURIS_COURTS);
  studyLibState.jurisprudence.forEach((j) => { if (j.court) courts.add(j.court); });
  return [...courts];
}
function dateOfIsoSafe(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

// ---- Cadastro ----
function openJurisModal(task, preset = {}) {
  const f = $("#jurisForm");
  if (!f) return;
  const item = jurisOf(task);
  jurisEditingTaskId = task ? task.id : null;
  const field = (name) => f.elements.namedItem(name);
  $("#jurisModalTitle").textContent = task ? "Editar julgado" : "Novo julgado";
  $("#jurisCourtOptions").innerHTML = jurisCourts().map((c) => `<option value="${escapeHtml(c)}"></option>`).join("");
  $("#jurisSubjectOptions").innerHTML = jurisSubjects().map((s) => `<option value="${escapeHtml(s)}"></option>`).join("");
  field("court").value = item ? item.court : "";
  field("type").value = item ? item.type : "Súmula";
  field("reference").value = item ? item.reference : "";
  field("organ").value = item ? item.organ : "";
  field("date").value = item ? item.date : "";
  field("subject").value = item ? item.subject : (preset.subject || "");
  field("thesis").value = item ? item.thesis : "";
  field("keywords").value = item ? item.keywords.join(", ") : "";
  field("link").value = item ? item.link : "";
  field("notes").value = item ? item.notes : "";
  fillJurisExamSelect(task, preset.examId);
  $("#jurisDeleteBtn").classList.toggle("hidden", !task);
  $("#jurisBackdrop").classList.remove("hidden");
  setTimeout(() => field("court").focus(), 30);
}
function fillJurisExamSelect(task, presetExamId) {
  const select = $("#jurisExamSelect");
  if (!select) return;
  const exams = studyGroupExams();
  select.innerHTML = `<option value="">Nenhuma</option>` + exams.map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(studyExamFullName(e))}</option>`).join("");
  const current = task ? task.examId : presetExamId || "";
  select.value = current && exams.some((e) => e.id === current) ? current : "";
}
function closeJurisModal() {
  $("#jurisBackdrop")?.classList.add("hidden");
  jurisEditingTaskId = null;
}
function submitJuris(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const value = (name) => String(f.elements.namedItem(name).value || "").trim();
  const court = value("court");
  const data = {
    court: court.length <= 5 ? court.toUpperCase() : court,
    type: value("type"), reference: value("reference"), organ: value("organ"), date: value("date"),
    subject: value("subject"), thesis: value("thesis"),
    keywords: value("keywords").split(/[,;\n]+/).map((k) => k.trim().replace(/^#/, "")).filter(Boolean),
    link: value("link"), notes: value("notes")
  };
  if (!data.reference && !data.thesis) { alert("Informe ao menos a identificação ou a tese."); return; }
  const examId = value("examId") || "none";
  const task = studiesState.tasks.find((t) => t.id === jurisEditingTaskId);
  let item = jurisOf(task);
  if (item) Object.assign(item, data);
  else {
    item = { id: makeId(), favorite: false, status: "estudar", reviewTopicId: "", createdAt: Date.now(), ...data };
    studyLibState.jurisprudence.unshift(item);
  }
  const subjectId = data.subject ? ensureStudySubject(data.subject) : "";
  if (task) {
    task.title = jurisRef(item);
    task.subject = subjectId;
    task.examId = examId;
    task.jurisId = item.id;
    const topic = studyTaskReviewTopic(task);
    if (topic) { topic.title = task.title; topic.subject = data.subject || "Jurisprudência"; }
  } else {
    studiesState.tasks.push({
      id: makeId(), kind: "juris", jurisId: item.id, title: jurisRef(item), subject: subjectId, examId,
      date: today(), done: false, createdAt: Date.now(), planId: "", reviewTopicId: "", notes: "", questions: [], errors: [],
      stages: { conhecimento: [{ text: JURIS_READ_ITEM, done: false }], reconhecimento: [], solidificacao: [] }
    });
  }
  studyLibState = normalizeStudyLib(studyLibState);
  saveStudyLib();
  saveStudies();
  closeJurisModal();
  studyRerender();
  showToast(task ? "Julgado atualizado" : "Julgado cadastrado. Marque a Leitura para começar as revisões.");
}
// Excluir o julgado tira a atividade, os dados dele e as revisões.
function deleteJurisTask(task) {
  if (!task || !confirm(`Excluir o julgado "${task.title}" e as revisões dele? Não dá para desfazer.`)) return false;
  studiesState.tasks = studiesState.tasks.filter((t) => t.id !== task.id);
  if (task.reviewTopicId) studiesState.reviewTopics = studiesState.reviewTopics.filter((r) => r.id !== task.reviewTopicId);
  studyLibState.jurisprudence = studyLibState.jurisprudence.filter((j) => j.id !== task.jurisId);
  saveStudyLib();
  saveStudies();
  studyRerender();
  showToast("Julgado excluído");
  return true;
}

// ---- Revisão em modo cartão ----
function openJurisCard(task, topic, stageIndex) {
  const review = topic && topic.reviews[stageIndex];
  if (!review) return;
  const item = jurisOf(task);
  jurisCard = { taskId: task.id, topicId: topic.id, stageIndex };
  $("#jurisCardEyebrow").textContent = `Revisão ${review.stage} · ${studiesSubjectName(task.subject) || "Julgado"}`;
  $("#jurisCardRef").textContent = item ? jurisRef(item) : task.title;
  $("#jurisCardMeta").textContent = item ? [item.type, item.organ, item.date ? formatDate(item.date) : ""].filter(Boolean).join(" · ") : "";
  $("#jurisCardThesis").textContent = (item && item.thesis) || "Sem tese cadastrada. Edite o julgado para escrever a tese.";
  // Anotação do julgado e o que ficou marcado na última revisão difícil.
  const flagged = topic.reviews.slice(0, stageIndex).reverse().find((r) => r.done && (r.grade === "medio" || r.grade === "mal") && r.notes);
  const notes = [item && item.notes ? "Minhas notas: " + item.notes : "", flagged ? `Na ${flagged.stage}: ${flagged.notes}` : ""].filter(Boolean).join("\n");
  const notesEl = $("#jurisCardNotes");
  notesEl.textContent = notes;
  notesEl.classList.toggle("hidden", !notes);
  $("#jurisCardNote").value = "";
  $$("#jurisCardBack input[name='jurisGrade']").forEach((r) => { r.checked = false; });
  $("#jurisCardFront").classList.remove("hidden");
  $("#jurisCardBack").classList.add("hidden");
  $("#jurisCardBackdrop").classList.remove("hidden");
  setTimeout(() => $("#jurisCardReveal")?.focus(), 30);
}
function closeJurisCard() {
  $("#jurisCardBackdrop")?.classList.add("hidden");
  jurisCard = null;
}
function revealJurisCard() {
  $("#jurisCardFront").classList.add("hidden");
  $("#jurisCardBack").classList.remove("hidden");
}
function saveJurisCard() {
  if (!jurisCard) return;
  const task = studiesState.tasks.find((t) => t.id === jurisCard.taskId);
  const topic = studiesState.reviewTopics.find((t) => t.id === jurisCard.topicId);
  const review = topic && topic.reviews[jurisCard.stageIndex];
  if (!task || !review) return closeJurisCard();
  const grade = $("#jurisCardBack input[name='jurisGrade']:checked")?.value || "";
  if (!grade) { showToast("Escolha como foi: lembrei bem, mais ou menos ou não lembrei."); return; }
  const note = $("#jurisCardNote").value.trim().slice(0, 400);
  review.done = true;
  review.completedAt = new Date().toISOString();
  review.grade = grade;
  review.notes = note;
  if (grade === "mal") {
    // Recomeça do R7 a partir de hoje. O que foi anotado vai para o caderno
    // de erros do julgado (as revisões antigas somem com o novo ciclo).
    if (note) task.errors = [...(task.errors || []), { date: today(), tag: `${review.stage} · não lembrei`, note }].slice(-50);
    topic.studyDate = today();
    topic.reviews = generateReviewSchedule(today(), STUDY_REVIEW_INTERVALS);
    task.done = true;
  }
  saveStudies();
  closeJurisCard();
  studyRerender();
  const next = topic.reviews.find((r) => !r.done);
  showToast(grade === "mal"
    ? "As revisões recomeçaram: R7 daqui a 7 dias."
    : next ? `Revisão concluída. Próxima: ${next.stage} em ${formatDate(next.dueDate)}.` : "Última revisão feita: julgado dominado! 🎉");
}

function initJurisPanel() {
  $("#addJurisBtn")?.addEventListener("click", () => openJurisModal(null));
  $("#jurisForm")?.addEventListener("submit", submitJuris);
  $("#jurisClose")?.addEventListener("click", closeJurisModal);
  $("#jurisCancel")?.addEventListener("click", closeJurisModal);
  $("#jurisDeleteBtn")?.addEventListener("click", () => {
    const task = studiesState.tasks.find((t) => t.id === jurisEditingTaskId);
    if (task && deleteJurisTask(task)) closeJurisModal();
  });
  $("#jurisBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeJurisModal(); });
  $("#jurisCardReveal")?.addEventListener("click", revealJurisCard);
  $("#jurisCardSave")?.addEventListener("click", saveJurisCard);
  $("#jurisCardBack")?.addEventListener("submit", (e) => { e.preventDefault(); saveJurisCard(); });
  $("#jurisCardClose")?.addEventListener("click", closeJurisCard);
  $("#jurisCardEdit")?.addEventListener("click", () => {
    const task = jurisCard && studiesState.tasks.find((t) => t.id === jurisCard.taskId);
    closeJurisCard();
    if (task) openJurisModal(task);
  });
  $("#jurisCardBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeJurisCard(); });
}
// ==================== Estudos · Plano até a prova ====================
// A partir de uma prova agendada com edital ligado, distribui os tópicos do
// edital pelos dias de estudo que faltam (as tarefas ganham data e aparecem no
// calendário; as revisões ao concluir ficam em 16-estudos-trilha.js) e
// mostra se o plano está em dia. Os planos ficam em studiesState.studyPlans;
// as tarefas do plano levam o campo planId.
const STUDY_PLAN_PRIORITY = { alta: 0, media: 1, baixa: 2 };
let studyPlanExamId = null;

function addDaysIso(iso, days) {
  const d = dateOfIsoSafe(iso);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}
function studyPlanFor(examId) {
  return (studiesState.studyPlans || []).find((p) => p.examId === examId) || null;
}
function studyPlanEdital(exam) {
  return exam && exam.editalId ? studiesState.editalHistory.find((h) => h.id === exam.editalId) || null : null;
}
// Dias de estudo entre start e end (inclusive) nos dias da semana escolhidos.
function studyPlanDays(startIso, endIso, weekdays) {
  const out = [];
  for (let iso = startIso; iso <= endIso && out.length < 1000; iso = addDaysIso(iso, 1)) {
    if (weekdays.includes(dateOfIsoSafe(iso).getDay())) out.push(iso);
  }
  return out;
}
function studyPlanWindow(exam, options) {
  const start = today();
  const lastDay = addDaysIso(exam.date, -1);
  const end = options.reserve ? addDaysIso(exam.date, -8) : lastDay;
  return { start, end: end < start ? lastDay : end, days: studyPlanDays(start, end < start ? lastDay : end, options.weekdays) };
}
function studyPlanTopics(edital, includeLow) {
  return edital.topics
    .map((t, index) => ({ ...t, index }))
    .filter((t) => includeLow || t.priority !== "baixa")
    .sort((a, b) => STUDY_PLAN_PRIORITY[a.priority] - STUDY_PLAN_PRIORITY[b.priority] || a.index - b.index);
}
// Espalha os itens por igual: com menos tópicos que dias, sobram dias livres
// no meio; com mais, alguns dias recebem dois ou mais.
function studyPlanSpread(count, days) {
  return Array.from({ length: count }, (_, i) => days[Math.floor((i * days.length) / count)]);
}

function studyPlanTasks(plan) {
  return studiesState.tasks.filter((t) => t.planId === plan.id);
}
function studyPlanStatus(plan) {
  const list = studyPlanTasks(plan);
  const iso = today();
  const done = list.filter((t) => t.done).length;
  const behind = list.filter((t) => !t.done && t.date && t.date < iso).length;
  const todayTasks = list.filter((t) => !t.done && t.date === iso);
  return { total: list.length, done, behind, todayTasks };
}

function createStudyPlan(exam, options) {
  const edital = studyPlanEdital(exam);
  if (!edital) throw new Error("Ligue um edital a esta prova para montar o plano.");
  if (!exam.date || exam.date <= today()) throw new Error("A prova precisa ter uma data futura.");
  const topics = studyPlanTopics(edital, options.includeLow);
  if (!topics.length) throw new Error("O edital não tem tópicos para distribuir.");
  const { days } = studyPlanWindow(exam, options);
  if (!days.length) throw new Error("Não há dias de estudo até a prova com os dias da semana escolhidos.");
  const old = studyPlanFor(exam.id);
  if (old) removeStudyPlan(old, { keepPlanRecord: false });

  const plan = { id: makeId(), examId: exam.id, editalId: edital.id, weekdays: [...options.weekdays], reserve: Boolean(options.reserve), includeLow: Boolean(options.includeLow), createdAt: Date.now() };
  const dates = studyPlanSpread(topics.length, days);
  topics.forEach((topic, i) => {
    const subjectId = ensureStudySubject(topic.subject);
    // Tópico que já tinha virado tarefa (e não foi concluído) entra no plano
    // em vez de ser duplicado.
    const same = (t) => t.subject === subjectId && normalizeSearchText(t.title) === normalizeSearchText(topic.title);
    if (studiesState.tasks.some((t) => t.done && same(t))) { edital.topics[topic.index].added = true; return; }
    const existing = studiesState.tasks.find((t) => !t.done && !t.planId && same(t));
    if (existing) {
      existing.date = dates[i];
      existing.planId = plan.id;
    } else {
      studiesState.tasks.push({
        id: makeId(), title: topic.title, subject: subjectId, date: dates[i], done: false, createdAt: Date.now(),
        planId: plan.id, reviewTopicId: "",
        stages: editalTopicStages(topic.title)
      });
    }
    edital.topics[topic.index].added = true;
  });
  studiesState.studyPlans = [...(studiesState.studyPlans || []), plan];
  setActiveEdital(studiesState.editalActiveId);
  saveStudies();
  return { plan, topics: topics.length, days: days.length, first: days[0], last: days[days.length - 1] };
}

// Replaneja: o que não foi feito é redistribuído de hoje até a prova.
function replanStudyPlan(plan) {
  const exam = studyLibState.exams.find((e) => e.id === plan.examId);
  if (!exam || !exam.date || exam.date <= today()) throw new Error("A prova já passou ou não tem data.");
  const pending = studyPlanTasks(plan).filter((t) => !t.done).sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  if (!pending.length) return { moved: 0 };
  const { days } = studyPlanWindow(exam, plan);
  if (!days.length) throw new Error("Não há mais dias de estudo até a prova com os dias da semana do plano.");
  const dates = studyPlanSpread(pending.length, days);
  pending.forEach((t, i) => { t.date = dates[i]; });
  saveStudies();
  return { moved: pending.length, last: days[days.length - 1] };
}

function removeStudyPlan(plan, { keepPlanRecord = false } = {}) {
  // Tarefas feitas continuam (com as revisões); as pendentes do plano saem.
  studiesState.tasks = studiesState.tasks.filter((t) => t.planId !== plan.id || t.done);
  if (!keepPlanRecord) studiesState.studyPlans = (studiesState.studyPlans || []).filter((p) => p.id !== plan.id);
}

// ---- Cartão da prova ----
function studyPlanExamHtml(exam) {
  if (!exam.date || daysUntil(exam.date) <= 0) return "";
  const plan = studyPlanFor(exam.id);
  if (!plan) {
    return studyPlanEdital(exam)
      ? `<div class="exam-plan"><button type="button" class="secondary-button" data-exam="plan">📅 Montar plano de estudos</button></div>`
      : `<div class="exam-plan muted">Ligue um edital a esta prova (em Editar) para montar um plano de estudos até a data.</div>`;
  }
  const s = studyPlanStatus(plan);
  if (plan.scheduleId) {
    return `
    <div class="exam-plan">
      <div class="exam-plan-line">
        <span>🗓 Cronograma: <b>${s.done}/${s.total}</b> assuntos</span>
        <span class="exam-plan-state ${s.behind ? "behind" : "ok"}">${s.behind ? plural(s.behind, "tópico atrasado", "tópicos atrasados") : "em dia"}</span>
      </div>
      <div class="exam-plan-bar"><span style="width:${s.total ? Math.round((s.done / s.total) * 100) : 0}%"></span></div>
      <div class="exam-plan-actions">
        <button type="button" class="exam-link" data-exam="plan-tasks">Ver assuntos</button>
        <button type="button" class="secondary-button" data-exam="plan-schedule">Abrir cronograma</button>
      </div>
    </div>`;
  }
  const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
  return `
    <div class="exam-plan">
      <div class="exam-plan-line">
        <span>📚 Plano: <b>${s.done}/${s.total}</b> tópicos</span>
        <span class="exam-plan-state ${s.behind ? "behind" : "ok"}">${s.behind ? plural(s.behind, "tópico atrasado", "tópicos atrasados") : "em dia"}</span>
      </div>
      <div class="exam-plan-bar"><span style="width:${pct}%"></span></div>
      <div class="exam-plan-actions">
        <button type="button" class="exam-link" data-exam="plan-tasks">Ver assuntos do plano</button>
        ${s.behind ? `<button type="button" class="secondary-button" data-exam="plan-redo">Replanejar o que falta</button>` : `<button type="button" class="exam-link" data-exam="plan-redo">Replanejar</button>`}
        <button type="button" class="exam-link" data-exam="plan-remove">Desfazer plano</button>
      </div>
    </div>`;
}

// ---- Janela de montar o plano ----
function studyPlanFormOptions() {
  const f = $("#studyPlanForm");
  return {
    weekdays: [...f.querySelectorAll("input[name=wd]:checked")].map((i) => Number(i.value)),
    reserve: f.elements.namedItem("reserve").checked,
    includeLow: f.elements.namedItem("includeLow").checked
  };
}
function updateStudyPlanPreview() {
  const exam = studyLibState.exams.find((e) => e.id === studyPlanExamId);
  const edital = studyPlanEdital(exam);
  const out = $("#studyPlanPreview");
  if (!exam || !edital || !out) return;
  const options = studyPlanFormOptions();
  const topics = studyPlanTopics(edital, options.includeLow).length;
  const { days } = studyPlanWindow(exam, options);
  const perDay = days.length ? topics / days.length : 0;
  out.textContent = !days.length
    ? "Nenhum dia de estudo até a prova com esses dias da semana."
    : `${plural(topics, "tópico", "tópicos")} em ${plural(days.length, "dia de estudo", "dias de estudo")} (${formatShortDate(days[0])} a ${formatShortDate(days[days.length - 1])}): ` +
      (perDay <= 1 ? `1 tópico a cada ${Math.round(1 / perDay * 10) / 10} dia(s).` : `cerca de ${Math.ceil(perDay)} por dia.`) +
      (options.reserve ? " A última semana fica para revisão geral." : "");
  $("#studyPlanSubmit").disabled = !days.length || !topics;
}
function openStudyPlanModal(exam) {
  const edital = studyPlanEdital(exam);
  if (!edital) return;
  studyPlanExamId = exam.id;
  const f = $("#studyPlanForm");
  f.reset();
  [...f.querySelectorAll("input[name=wd]")].forEach((i) => { i.checked = i.value !== "0"; });
  f.elements.namedItem("reserve").checked = daysUntil(exam.date) >= 21;
  f.elements.namedItem("includeLow").checked = true;
  $("#studyPlanInfo").textContent = `${exam.name} · ${formatShortDateBR(exam.date)} · edital: ${edital.examName || edital.banca || "sem nome"}`;
  updateStudyPlanPreview();
  $("#studyPlanBackdrop").classList.remove("hidden");
}
function closeStudyPlanModal() {
  $("#studyPlanBackdrop")?.classList.add("hidden");
  studyPlanExamId = null;
}
function submitStudyPlan(event) {
  event.preventDefault();
  const exam = studyLibState.exams.find((e) => e.id === studyPlanExamId);
  if (!exam) return closeStudyPlanModal();
  if (studyPlanFor(exam.id) && !confirm("Esta prova já tem um plano. Montar de novo tira as tarefas pendentes do plano atual (as concluídas ficam). Continuar?")) return;
  try {
    const r = createStudyPlan(exam, studyPlanFormOptions());
    closeStudyPlanModal();
    renderStudies();
    renderCalendar();
    showToast(`Plano criado: ${plural(r.topics, "tópico", "tópicos")} de ${formatShortDate(r.first)} a ${formatShortDate(r.last)}.`);
  } catch (error) {
    alert(error.message);
  }
}

function handleStudyPlanExamAction(action, exam) {
  const plan = studyPlanFor(exam.id);
  if (action === "plan") return openStudyPlanModal(exam);
  if (!plan) return;
  if (action === "plan-schedule") return setStudiesTab("schedule");
  if (plan.scheduleId && action !== "plan-tasks") return setStudiesTab("schedule");
  if (action === "plan-tasks") { actFilters.exam = exam.id; return setStudiesTab("activities"); }
  if (action === "plan-redo") {
    try {
      const r = replanStudyPlan(plan);
      renderStudies();
      renderCalendar();
      showToast(r.moved ? `${plural(r.moved, "tópico redistribuído", "tópicos redistribuídos")} até ${formatShortDate(r.last)}.` : "Não há tópicos pendentes no plano.");
    } catch (error) {
      alert(error.message);
    }
    return;
  }
  if (action === "plan-remove") {
    const pending = studyPlanTasks(plan).filter((t) => !t.done).length;
    if (!confirm(`Desfazer o plano? ${plural(pending, "tarefa pendente sai", "tarefas pendentes saem")}; as concluídas e as revisões ficam.`)) return;
    removeStudyPlan(plan);
    saveStudies();
    renderStudies();
    renderCalendar();
    showToast("Plano desfeito.");
  }
}

function initStudyPlan() {
  const f = $("#studyPlanForm");
  f?.addEventListener("submit", submitStudyPlan);
  f?.addEventListener("change", updateStudyPlanPreview);
  $("#studyPlanCancel")?.addEventListener("click", closeStudyPlanModal);
  $("#studyPlanClose")?.addEventListener("click", closeStudyPlanModal);
  $("#studyPlanBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeStudyPlanModal(); });
}
// ==================== Estudos · Provas ====================
let examEditingId = null;

function examScore(e) {
  if (!e.total) return null;
  const net = e.cebraspe ? Math.max(0, e.correct - e.wrong) : e.correct;
  return (net / e.total) * 100;
}
function examBlank(e) { return Math.max(0, e.total - e.correct - e.wrong); }
function daysUntil(iso) {
  const now = new Date();
  return Math.round((dateOfIsoSafe(iso) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
function formatPct(value) { return value == null ? "–" : value.toFixed(1).replace(".", ",") + "%"; }

function examEvolutionChart(done) {
  const points = done.filter((e) => e.date && examScore(e) != null).sort((a, b) => a.date.localeCompare(b.date)).slice(-12);
  if (points.length < 2) return `<p class="exam-muted">O gráfico aparece a partir de duas provas com data e questões registradas.</p>`;
  const W = 600, H = 190, left = 36, right = 12, top = 14, bottom = 30;
  const x = (i) => left + (i * (W - left - right)) / (points.length - 1);
  const y = (v) => top + ((100 - v) * (H - top - bottom)) / 100;
  const grid = [0, 25, 50, 75, 100].map((v) => `<line x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}" class="exam-grid"/><text x="${left - 6}" y="${y(v) + 4}" class="exam-axis" text-anchor="end">${v}%</text>`).join("");
  const line = points.map((e, i) => `${x(i)},${y(examScore(e))}`).join(" ");
  const cutoffs = points.map((e, i) => (e.cutoff ? `<line x1="${x(i) - 7}" x2="${x(i) + 7}" y1="${y(e.cutoff)}" y2="${y(e.cutoff)}" class="exam-cutoff-mark"><title>Nota de corte: ${formatPct(e.cutoff)}</title></line>` : "")).join("");
  const dots = points.map((e, i) => {
    const s = examScore(e);
    const passed = e.cutoff ? s >= e.cutoff : null;
    return `<circle cx="${x(i)}" cy="${y(s)}" r="4.5" class="exam-dot${passed === false ? " below" : ""}"><title>${escapeHtml(e.name)} (${escapeHtml(formatShortDateBR(e.date))}): ${formatPct(s)}</title></circle>`;
  }).join("");
  const labels = points.map((e, i) => (points.length <= 6 || i % 2 === 0 || i === points.length - 1) ? `<text x="${x(i)}" y="${H - 10}" class="exam-axis" text-anchor="middle">${escapeHtml(formatShortDateBR(e.date).slice(0, 5))}</text>` : "").join("");
  return `<svg class="exam-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução do aproveitamento nas últimas provas">${grid}<polyline points="${line}" class="exam-line"/>${cutoffs}${dots}${labels}</svg>
    <p class="exam-legend"><span class="exam-legend-dot"></span> aproveitamento <span class="exam-legend-cut"></span> nota de corte (quando informada)</p>`;
}
function formatShortDateBR(iso) {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }).format(dateOfIsoSafe(iso));
}

// ---- Limpar as tarefas de uma prova que já passou ----
// Tarefas da prova: escolhidas nela, do plano dela ou do edital dela. Assunto
// que também cai em outra prova ainda por vir fica.
function examPassed(exam) {
  return exam.status === "realizada" || Boolean(exam.date && daysUntil(exam.date) < 0);
}
function examLinkedTasks(exam) {
  const exams = studyGroupExams();
  const upcoming = new Set(exams.filter((e) => e.id !== exam.id && !examPassed(e)).map((e) => e.id));
  const planIds = new Set((studiesState.studyPlans || []).filter((p) => p.examId === exam.id).map((p) => p.id));
  return studiesState.tasks.filter((t) => {
    const ids = studyTaskExamIds(t, exams);
    const linked = t.examId === exam.id || (t.planId && planIds.has(t.planId)) || (t.examId !== "none" && ids.includes(exam.id));
    return linked && !ids.some((id) => upcoming.has(id));
  });
}
function examTasksCleanupHtml(exam) {
  if (!examPassed(exam)) return "";
  const count = examLinkedTasks(exam).length;
  return count ? `<button type="button" class="exam-link" data-exam="clear-tasks">Excluir tarefas desta prova (${count})</button>` : "";
}
function clearExamTasks(exam) {
  const tasks = examLinkedTasks(exam);
  if (!tasks.length) return false;
  const done = tasks.filter((t) => t.done).length;
  const detail = done ? ` (${done} ${done === 1 ? "concluída" : "concluídas"})` : "";
  if (!confirm(`Excluir ${plural(tasks.length, "tarefa de estudo", "tarefas de estudo")}${detail} de "${exam.name}"? As revisões agendadas e o resultado da prova continuam. Não dá para desfazer.`)) return false;
  const ids = new Set(tasks.map((t) => t.id));
  studiesState.tasks = studiesState.tasks.filter((t) => !ids.has(t.id));
  studiesState.studyPlans = (studiesState.studyPlans || []).filter((p) => p.examId !== exam.id);
  saveStudies();
  renderExamsPanel();
  renderCalendar();
  showToast(tasks.length === 1 ? "1 tarefa excluída" : `${tasks.length} tarefas excluídas`);
  return true;
}

// Atividades ligadas à prova, por fase da trilha.
function examProgressHtml(exam) {
  const rows = studiesState.tasks.filter((t) => studyTaskExamIds(t).includes(exam.id)).map((t) => {
    const trail = studyTrail(t, studyTaskReviewTopic(t));
    return studyActivityPhase(t, trail);
  });
  if (!rows.length) return "";
  const count = (p) => rows.filter((x) => x === p).length;
  const parts = [[count("start"), "a começar"], [count("stage"), "em etapas"], [count("review") + count("late"), "em revisão"], [count("mastered"), "concluídas"]].filter(([n]) => n);
  const late = count("late");
  return `<div class="exam-activities">
      <span>📚 ${plural(rows.length, "atividade", "atividades")}: ${parts.map(([n, l]) => `${n} ${l}`).join(" · ")}${late ? ` · <b class="late">${plural(late, "revisão atrasada", "revisões atrasadas")}</b>` : ""}</span>
      <button type="button" class="exam-link" data-exam="activities">Ver atividades</button>
    </div>`;
}

function examDeleteButtonHtml(label) {
  return `<button type="button" class="study-delete-button" data-exam="delete" aria-label="${label}" title="Excluir"><svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
}

function renderExamsPanel() {
  const panel = $("#examsArea");
  if (!panel) return;
  const exams = studyLibState.exams;
  const upcoming = exams.filter((e) => e.status === "agendada").sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
  const done = exams.filter((e) => e.status === "realizada").sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.createdAt - a.createdAt);
  const scored = done.filter((e) => examScore(e) != null);
  const lastFive = [...scored].sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, 5);
  const avgLast = lastFive.length ? lastFive.reduce((n, e) => n + examScore(e), 0) / lastFive.length : null;
  const best = scored.length ? Math.max(...scored.map(examScore)) : null;
  const questions = done.reduce((n, e) => n + e.total, 0);

  const bySubject = {};
  done.forEach((e) => e.subjects.forEach((s) => {
    const key = normalizeSearchText(s.name);
    bySubject[key] = bySubject[key] || { name: s.name, total: 0, correct: 0 };
    bySubject[key].total += s.total;
    bySubject[key].correct += s.correct;
  }));
  const subjectRows = Object.values(bySubject).map((s) => ({ ...s, pct: (s.correct / s.total) * 100 })).sort((a, b) => a.pct - b.pct);
  const editalName = (id) => { const ed = studiesState.editalHistory.find((h) => h.id === id); return ed ? editalDisplayName(ed) : ""; };

  panel.innerHTML = `
    <div class="studies-top">
      <div class="studies-brand">
        <span class="studies-r lg">✎</span>
        <div>
          <h2>Provas</h2>
          <p>Agende as provas, ligue o edital, monte o plano até a data e registre simulados para ver onde estão os pontos fracos.</p>
        </div>
      </div>
      <div class="studies-top-actions">
        <button type="button" class="new-month-btn secondary" data-exam="new-scheduled">＋ Agendar prova</button>
        <button type="button" class="new-month-btn" data-exam="new-result">＋ Resultado</button>
      </div>
    </div>

    ${upcoming.length ? `
      <section class="exam-section">
        <h3 class="exam-section-title">Próximas provas</h3>
        <div class="exam-upcoming">${upcoming.map((e) => {
          const d = e.date ? daysUntil(e.date) : null;
          const when = d === null ? "Sem data" : d > 1 ? `Faltam ${d} dias` : d === 1 ? "É amanhã" : d === 0 ? "É hoje" : `Foi há ${-d} ${d === -1 ? "dia" : "dias"}`;
          return `
          <article class="exam-upcoming-card${d !== null && d < 0 ? " past" : d !== null && d <= 7 ? " soon" : ""}" data-exam-id="${escapeHtml(e.id)}">
            <div class="exam-countdown"><b>${d !== null && d >= 0 ? d : "–"}</b><span>${d === null || d < 0 ? "" : d === 1 ? "dia" : "dias"}</span></div>
            <div class="exam-upcoming-body">
              <strong>${escapeHtml(e.name)}</strong>
              <small>${[e.board, e.date ? formatShortDateBR(e.date) + (e.time ? " às " + e.time : "") : "", e.place].filter(Boolean).map(escapeHtml).join(" · ")}</small>
              <span class="exam-when">${when}${e.editalId && editalName(e.editalId) ? ` · edital: <button type="button" class="exam-link" data-exam="open-edital">${escapeHtml(editalName(e.editalId))}</button>` : ""}</span>
              ${studyPlanExamHtml(e)}
              ${examProgressHtml(e)}
            </div>
            <div class="exam-upcoming-actions">
              ${d !== null && d <= 0 ? `<button type="button" class="secondary-button" data-exam="register">Registrar resultado</button>` : ""}
              ${d !== null && d < 0 ? examTasksCleanupHtml(e) : ""}
              <button type="button" class="exam-link" data-exam="edit">Editar</button>
              ${examDeleteButtonHtml("Excluir prova")}
            </div>
          </article>`;
        }).join("")}</div>
      </section>` : ""}

    <div class="stats-grid exam-stats">
      <div class="stat-card"><span class="stat-label">Provas e simulados</span><b>${done.length}</b><span class="stat-sub">${questions} questões resolvidas</span></div>
      <div class="stat-card"><span class="stat-label">Média das últimas 5</span><b>${formatPct(avgLast)}</b><span class="stat-sub">aproveitamento</span></div>
      <div class="stat-card"><span class="stat-label">Melhor resultado</span><b>${formatPct(best)}</b><span class="stat-sub">até agora</span></div>
      <div class="stat-card"><span class="stat-label">Agendadas</span><b>${upcoming.filter((e) => !e.date || daysUntil(e.date) >= 0).length}</b><span class="stat-sub">${upcoming.length && upcoming[0].date && daysUntil(upcoming[0].date) >= 0 ? `próxima em ${daysUntil(upcoming[0].date)} dias` : "nenhuma próxima"}</span></div>
    </div>

    ${done.length ? `
      <div class="exam-grid-2">
        <section class="exam-card">
          <h3 class="exam-section-title">Evolução</h3>
          ${examEvolutionChart(done)}
        </section>
        <section class="exam-card">
          <h3 class="exam-section-title">Matérias com menor aproveitamento</h3>
          ${subjectRows.length ? `<ul class="exam-subjects">${subjectRows.slice(0, 8).map((s) => `
            <li>
              <span class="exam-subject-name">${escapeHtml(s.name)}</span>
              <div class="exam-subject-bar ${s.pct < 50 ? "low" : s.pct < 70 ? "mid" : "high"}"><span style="width:${Math.max(2, s.pct)}%"></span></div>
              <span class="exam-subject-pct">${formatPct(s.pct)} <small>${s.correct}/${s.total}</small></span>
            </li>`).join("")}</ul>`
            : `<p class="exam-muted">Informe o desempenho por matéria ao registrar um resultado para ver aqui onde focar.</p>`}
        </section>
      </div>

      <section class="exam-section">
        <h3 class="exam-section-title">Resultados</h3>
        <div class="exam-results">${done.map((e) => {
          const s = examScore(e);
          const passed = e.cutoff && s != null ? s >= e.cutoff : null;
          return `
          <article class="exam-result" data-exam-id="${escapeHtml(e.id)}">
            <div class="exam-result-score ${passed === true ? "pass" : passed === false ? "fail" : ""}">
              <b>${formatPct(s)}</b>
              <small>${e.cutoff ? `corte ${formatPct(e.cutoff)}` : e.cebraspe ? "líquido" : "acertos"}</small>
            </div>
            <div class="exam-result-body">
              <strong>${escapeHtml(e.name)}</strong>
              <small>${[e.kind, e.board, e.date ? formatShortDateBR(e.date) : ""].filter(Boolean).map(escapeHtml).join(" · ")}</small>
              ${e.total ? `<span class="exam-result-counts">✓ ${e.correct} · ✗ ${e.wrong} · em branco ${examBlank(e)} de ${e.total}${e.cebraspe ? ` · nota líquida ${Math.max(0, e.correct - e.wrong)}` : ""}${e.minutes ? ` · ${formatMinutes(e.minutes)}` : ""}</span>` : ""}
              ${passed !== null ? `<span class="exam-verdict ${passed ? "pass" : "fail"}">${passed ? "Acima da nota de corte" : `Faltaram ${formatPct(e.cutoff - s)} para o corte`}</span>` : ""}
              ${e.notes ? `<p class="exam-notes">${escapeHtml(e.notes)}</p>` : ""}
            </div>
            <div class="exam-result-actions">
              ${examTasksCleanupHtml(e)}
              <button type="button" class="exam-link" data-exam="edit">Editar</button>
              ${examDeleteButtonHtml("Excluir resultado")}
            </div>
          </article>`;
        }).join("")}</div>
      </section>`
      : `<div class="empty-state"><span>✎</span><h3>Nenhum resultado registrado</h3><p>Registre provas anteriores, simulados ou listas de questões para acompanhar sua evolução.</p></div>`}`;
}

function examSubjectRow(s = {}) {
  return `<div class="exam-subject-row">
    <input type="text" class="exam-sub-name" list="examSubjectOptions" placeholder="Matéria" value="${escapeHtml(s.name || "")}" aria-label="Matéria" />
    <input type="number" class="exam-sub-total" min="0" placeholder="Questões" value="${s.total || ""}" aria-label="Questões" />
    <input type="number" class="exam-sub-correct" min="0" placeholder="Acertos" value="${s.total ? s.correct : ""}" aria-label="Acertos" />
    <button type="button" class="study-stage-remove" data-exam-form="remove-subject" aria-label="Remover matéria">×</button>
  </div>`;
}
function syncExamFormMode() {
  const f = $("#examForm");
  if (!f) return;
  const status = f.elements.namedItem("status").value;
  $("#examResultFields").classList.toggle("hidden", status !== "realizada");
  $("#examScheduleFields").classList.toggle("hidden", status !== "agendada");
  const total = Number(f.elements.namedItem("total").value) || 0;
  const correct = Number(f.elements.namedItem("correct").value) || 0;
  const wrong = Number(f.elements.namedItem("wrong").value) || 0;
  const cebraspe = f.elements.namedItem("cebraspe").checked;
  const summary = $("#examFormSummary");
  if (summary) {
    if (!total) summary.textContent = "";
    else if (correct + wrong > total) summary.textContent = "Acertos + erros passam do total de questões.";
    else {
      const net = cebraspe ? Math.max(0, correct - wrong) : correct;
      summary.textContent = `Em branco: ${total - correct - wrong} · aproveitamento ${formatPct((net / total) * 100)}${cebraspe ? ` (nota líquida ${correct - wrong})` : ""}`;
    }
  }
}
function openExamModal(exam, preset = {}) {
  examEditingId = exam ? exam.id : null;
  const f = $("#examForm");
  if (!f) return;
  const e = { status: "realizada", kind: "Simulado", subjects: [], ...(exam || {}), ...preset };
  const field = (name) => f.elements.namedItem(name);
  $("#examModalTitle").textContent = exam ? (preset.status === "realizada" && exam.status === "agendada" ? "Registrar resultado" : "Editar prova") : (e.status === "agendada" ? "Agendar prova" : "Registrar resultado");
  $("#examSubjectOptions").innerHTML = jurisSubjects().map((s) => `<option value="${escapeHtml(s)}"></option>`).join("");
  $("#examEditalSelect").innerHTML = `<option value="">Nenhum</option>` + studiesState.editalHistory.map((h) => `<option value="${escapeHtml(h.id)}">${escapeHtml(editalDisplayName(h))}</option>`).join("");
  field("status").value = e.status;
  field("kind").value = e.kind;
  field("name").value = e.name || "";
  field("board").value = e.board || "";
  field("date").value = e.date || (e.status === "realizada" && !exam ? today() : "");
  field("time").value = e.time || "";
  field("place").value = e.place || "";
  field("editalId").value = e.editalId || "";
  field("total").value = e.total || "";
  field("correct").value = e.total ? e.correct : "";
  field("wrong").value = e.total ? e.wrong : "";
  field("minutes").value = e.minutes || "";
  field("cutoff").value = e.cutoff || "";
  field("cebraspe").checked = Boolean(e.cebraspe || /cebraspe|cespe/i.test(e.board || ""));
  field("notes").value = e.notes || "";
  $("#examSubjectRows").innerHTML = (e.subjects.length ? e.subjects : [{}]).map(examSubjectRow).join("");
  $("#examDeleteBtn").classList.toggle("hidden", !exam);
  syncExamFormMode();
  $("#examBackdrop").classList.remove("hidden");
  setTimeout(() => field("name").focus(), 30);
}
function closeExamModal() {
  $("#examBackdrop")?.classList.add("hidden");
  examEditingId = null;
}
function submitExam(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const value = (name) => String(f.elements.namedItem(name).value || "").trim();
  const data = {
    status: value("status"), kind: value("kind"), name: value("name"), board: value("board"),
    date: value("date"), time: value("time"), place: value("place"), editalId: value("editalId"),
    total: Number(value("total")) || 0, correct: Number(value("correct")) || 0, wrong: Number(value("wrong")) || 0,
    minutes: Number(value("minutes")) || 0, cutoff: Number(value("cutoff").replace(",", ".")) || 0,
    cebraspe: f.elements.namedItem("cebraspe").checked, notes: value("notes"),
    subjects: [...f.querySelectorAll(".exam-subject-row")].map((row) => ({
      name: row.querySelector(".exam-sub-name").value.trim(),
      total: Number(row.querySelector(".exam-sub-total").value) || 0,
      correct: Number(row.querySelector(".exam-sub-correct").value) || 0
    })).filter((s) => s.name && s.total > 0)
  };
  if (!data.name) { alert("Dê um nome à prova ou simulado."); return; }
  if (data.status === "realizada" && data.correct + data.wrong > data.total && data.total) { alert("Acertos + erros não podem passar do total de questões."); return; }
  const bad = data.subjects.find((s) => s.correct > s.total);
  if (bad) { alert(`Em "${bad.name}", os acertos passam do número de questões.`); return; }
  const existing = studyLibState.exams.find((e) => e.id === examEditingId);
  if (existing) Object.assign(existing, data);
  else studyLibState.exams.unshift({ id: makeId(), createdAt: Date.now(), ...data });
  studyLibState = normalizeStudyLib(studyLibState);
  saveStudyLib();
  closeExamModal();
  renderExamsPanel();
  showToast(data.status === "agendada" ? "Prova agendada" : "Resultado registrado");
}
// Excluir a prova também desfaz o plano de estudos dela (as tarefas pendentes
// saem; as concluídas e as revisões ficam) e solta os assuntos ligados a ela.
function deleteExam(id) {
  const exam = studyLibState.exams.find((e) => e.id === id);
  if (!exam) return false;
  const plan = studyPlanFor(exam.id);
  const pending = plan ? studyPlanTasks(plan).filter((t) => !t.done).length : 0;
  const planNote = plan ? ` O plano de estudos dela também sai${pending ? ` (${plural(pending, "tarefa pendente", "tarefas pendentes")})` : ""}; as tarefas concluídas ficam.` : "";
  const track = scheduleTrackOfExam(exam.id);
  const schedNote = track ? " Ela também sai do cronograma." : "";
  if (!confirm(`Excluir "${exam.name}"?${planNote}${schedNote} Não dá para desfazer.`)) return false;
  studyLibState.exams = studyLibState.exams.filter((e) => e.id !== id);
  const linked = studiesState.tasks.some((t) => t.examId === id);
  if (track) removeScheduleTrack(track.planId);
  else if (plan) removeStudyPlan(plan);
  studiesState.tasks.forEach((t) => { if (t.examId === id) t.examId = ""; });
  saveStudyLib();
  if (plan || linked) { saveStudies(); renderCalendar(); }
  renderExamsPanel();
  showToast(exam.status === "agendada" ? "Prova excluída" : "Resultado excluído");
  return true;
}
function initExamsPanel() {
  const panel = $("#examsArea");
  panel?.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const card = btn.closest("[data-exam-id]");
    const exam = card ? studyLibState.exams.find((x) => x.id === card.dataset.examId) : null;
    const action = btn.dataset.exam;
    if (action === "new-scheduled") return openExamModal(null, { status: "agendada", kind: "Prova oficial" });
    if (action === "new-result") return openExamModal(null, { status: "realizada" });
    if (!exam) return;
    if (action === "edit") return openExamModal(exam);
    if (action === "register") return openExamModal(exam, { status: "realizada" });
    if (action === "delete") return deleteExam(exam.id);
    if (action === "clear-tasks") return clearExamTasks(exam);
    if (action && action.startsWith("plan")) return handleStudyPlanExamAction(action, exam);
    if (action === "open-edital") {
      setActiveEdital(exam.editalId);
      saveStudies();
      return setStudiesTab("exams", "edital");
    }
    if (action === "activities") {
      actFilters.exam = exam.id;
      return setStudiesTab("activities");
    }
  });
  const form = $("#examForm");
  form?.addEventListener("submit", submitExam);
  form?.addEventListener("input", syncExamFormMode);
  form?.addEventListener("change", syncExamFormMode);
  form?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-exam-form]");
    if (!btn) return;
    if (btn.dataset.examForm === "add-subject") {
      $("#examSubjectRows").insertAdjacentHTML("beforeend", examSubjectRow());
      $("#examSubjectRows .exam-subject-row:last-child .exam-sub-name")?.focus();
    }
    if (btn.dataset.examForm === "remove-subject") btn.closest(".exam-subject-row")?.remove();
  });
  $("#examClose")?.addEventListener("click", closeExamModal);
  $("#examCancel")?.addEventListener("click", closeExamModal);
  $("#examDeleteBtn")?.addEventListener("click", () => { if (examEditingId && deleteExam(examEditingId)) closeExamModal(); });
  $("#examBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeExamModal(); });
}

// Aviso push 7 dias antes (9h) e na véspera (19h) de cada prova agendada.
function buildExamReminders(now) {
  const items = [];
  studyLibState.exams.forEach((e) => {
    if (e.status !== "agendada" || !e.date) return;
    const day = dateOfIsoSafe(e.date);
    const detail = [e.time ? "às " + e.time : "", e.place].filter(Boolean).join(" · ");
    items.push({ taskId: `exam-${e.id}-7`, title: `📝 Faltam 7 dias: ${e.name}`, body: [e.board, detail].filter(Boolean).join(" · ") || "Hora de apertar as revisões.", fireAt: new Date(day.getFullYear(), day.getMonth(), day.getDate() - 7, 9, 0) });
    items.push({ taskId: `exam-${e.id}-1`, title: `📝 Amanhã: ${e.name}`, body: detail || "Separe documento, caneta e descanse.", fireAt: new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1, 19, 0) });
  });
  return items.filter((r) => r.fireAt.getTime() > now.getTime());
}

// ==================== Estudos · Tela ====================
// Preparação para a ANPD (16-estudos-trilhas-*.js): Painel geral, três trilhas,
// Mapas de Domínio e Revisões e Desempenho. As cinco abas anteriores seguem
// disponíveis em "Anteriores": Hoje (estudar), Cronograma (3 h por dia,
// 16-estudos-cronograma.js), Atividades (organizar assuntos e julgados), Provas
// (provas, progresso por matéria e editais) e Caderno (consultar teses, erros e
// notas soltas). Os nomes antigos das abas ainda funcionam em setStudiesTab
// (atalhos do ícone, botões antigos).
let studiesTab = "bhoje";
let examsSub = "exams";
let notebookSub = "theses";
const actFilters = { kind: "", phase: "", exam: "" };
const actClosedGroups = new Set();
const STUDIES_TAB_ALIASES = {
  tasks: ["panel"], juris: ["panel"], reviews: ["anpdrev"],
  subjects: ["exams", "progress"], edital: ["exams", "edital"], notes: ["notebook", "notes"]
};


function studiesCountBadge() {
  // Com blocos na biblioteca, o contador mostra os blocos de hoje que faltam.
  if (bibState.blocks.length) return bibState.blocks.filter((b) => b.date === today() && b.status !== "feito").length;
  // Com o plano de hoje da preparação ANPD, o contador mostra o que falta fazer hoje.
  const plan = studiesState.anpd && studiesState.anpd.plan[today()];
  if (plan) return plan.items.filter((it) => !it.done).length;
  return studiesState.tasks.filter((t) => !t.done).length;
}

function updateStudiesNavCount() {
  const el = $("#studiesCount");
  if (el) el.textContent = studiesCountBadge();
}

function studiesSubjectName(id) {
  const s = studiesState.subjects.find((x) => x.id === id);
  return s ? s.name : "";
}

// Selects de matéria (janela do assunto e campo rápido).
function renderStudiesSubjects() {
  const subjects = studiesState.subjects.slice().sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const options = `<option value="">Sem matéria</option>` + subjects.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join("");
  ["#studiesTaskSubject", "#studiesQuickSubject"].forEach((sel) => {
    const select = $(sel);
    if (!select) return;
    const current = select.value;
    select.innerHTML = options;
    if (subjects.some((s) => s.id === current)) select.value = current;
  });
}

function renderStudies() {
  if (currentView !== "studies") return;
  updateStudiesNavCount();
  updateReviewTabBadge();
  const isBib = BIB_TABS.includes(studiesTab);
  const legacy = ["exams", "notebook"].includes(studiesTab);
  const mainTab = legacy ? "legacy" : studiesTab;
  // Abas novas (biblioteca) sempre à vista; as antigas da ANPD só aparecem quando
  // se está nelas, e "Anteriores" leva até elas.
  $$("#studiesTabs .studies-tab").forEach((t) => {
    const isNew = t.dataset.bib === "1", isOld = t.id === "studiesOldTab";
    t.classList.toggle("hidden", isNew ? false : isOld ? !isBib : isBib);
    t.classList.toggle("active", !isOld && t.dataset.studiesTab === mainTab);
  });
  $("#studiesPanelBib")?.classList.toggle("hidden", !isBib);
  if (isBib) {
    $("#studiesLegacyTabs")?.classList.add("hidden");
    $("#studiesPanelAnpd")?.classList.add("hidden");
    ["Today", "Schedule", "Activities", "Exams", "Notebook"].forEach((n) => $("#studiesPanel" + n)?.classList.add("hidden"));
    return renderBibTab();
  }
  $("#studiesLegacyTabs")?.classList.toggle("hidden", !legacy);
  $$("#studiesLegacyTabs [data-studies-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.studiesTab === studiesTab)));
  $("#studiesPanelAnpd")?.classList.toggle("hidden", legacy);
  if (!legacy) {
    ["Today", "Schedule", "Activities", "Exams", "Notebook"].forEach((n) => $("#studiesPanel" + n)?.classList.add("hidden"));
    return renderAnpd();
  }
  $("#studiesPanelToday")?.classList.toggle("hidden", studiesTab !== "today");
  $("#studiesPanelSchedule")?.classList.toggle("hidden", studiesTab !== "schedule");
  $("#studiesPanelActivities")?.classList.toggle("hidden", studiesTab !== "activities");
  $("#studiesPanelExams")?.classList.toggle("hidden", studiesTab !== "exams");
  $("#studiesPanelNotebook")?.classList.toggle("hidden", studiesTab !== "notebook");
  if (studiesTab === "today") return renderStudiesToday();
  if (studiesTab === "schedule") return renderStudySchedule();
  if (studiesTab === "exams") return renderExamsTab();
  if (studiesTab === "notebook") return renderNotebook();
  renderActivities();
}

function renderExamsTab() {
  $$("#examsSubtabs [data-exams-sub]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.examsSub === examsSub)));
  $("#examsArea")?.classList.toggle("hidden", examsSub !== "exams");
  $("#studiesPanelSubjects")?.classList.toggle("hidden", examsSub !== "progress");
  $("#studiesPanelEdital")?.classList.toggle("hidden", examsSub !== "edital");
  if (examsSub === "progress") return renderSubjectsPanel();
  if (examsSub === "edital") return renderEditalPanel();
  renderExamsPanel();
}

// ---- Atividades ----
// Fase de uma atividade, para o filtro e a ordem da lista.
function studyActivityPhase(task, trail) {
  if (trail.kind === "stage") return studyTaskStarted(task) ? "stage" : "start";
  if (trail.kind === "review") return trail.next && trail.next.dueDate < today() ? "late" : "review";
  return "mastered";
}
const STUDY_PHASE_ORDER = { late: 0, stage: 1, start: 2, review: 3, mastered: 4 };

function studyTaskMatchesFilters(task, phase) {
  if (actFilters.kind === "juris" && task.kind !== "juris") return false;
  if (actFilters.kind === "task" && task.kind === "juris") return false;
  if (actFilters.phase && actFilters.phase !== phase && !(actFilters.phase === "review" && phase === "late")) return false;
  if (actFilters.exam) {
    const ids = studyTaskExamIds(task);
    if (actFilters.exam === "none" ? ids.length : !ids.includes(actFilters.exam)) return false;
  }
  return true;
}

function renderActExamFilter() {
  const select = $("#actExamFilter");
  if (!select) return;
  const exams = studyGroupExams();
  if (actFilters.exam && actFilters.exam !== "none" && !exams.some((e) => e.id === actFilters.exam)) actFilters.exam = "";
  select.innerHTML = `<option value="">Todas as provas</option>` + exams.map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(studyExamLabel(e))}</option>`).join("") + `<option value="none">Sem prova</option>`;
  select.value = actFilters.exam;
}

function renderActivities() {
  renderStudiesSubjects();
  renderActExamFilter();
  $$("#actKindFilter [data-act-kind]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.actKind === actFilters.kind)));
  const phaseSel = $("#actPhaseFilter");
  if (phaseSel) phaseSel.value = actFilters.phase;

  const query = normalizeSearchText(studiesSearchQuery);
  const rows = studiesState.tasks.map((task) => {
    const trail = studyTrail(task, studyTaskReviewTopic(task));
    return { task, trail, phase: studyActivityPhase(task, trail) };
  });
  const filtered = rows.filter((r) => studyTaskMatchesFilters(r.task, r.phase));
  const list = query ? filtered.filter((r) => studyTaskMatches(r.task, query)) : filtered;
  list.sort((a, b) => STUDY_PHASE_ORDER[a.phase] - STUDY_PHASE_ORDER[b.phase] || (a.task.date || "9999").localeCompare(b.task.date || "9999") || (a.task.createdAt || 0) - (b.task.createdAt || 0));

  const container = $("#studiesTaskList");
  const empty = $("#studiesEmptyState");
  if (!container) return;
  container.innerHTML = "";
  empty.classList.toggle("hidden", list.length > 0);
  const anyFilter = actFilters.kind || actFilters.phase || actFilters.exam;
  empty.querySelector("h3").textContent = query ? "Nada encontrado" : rows.length ? "Nenhuma atividade neste filtro" : "Nenhuma atividade ainda";
  empty.querySelector("p").textContent = query
    ? `Nada com "${studiesSearchQuery.trim()}"${anyFilter ? " neste filtro" : ""}. Confira a grafia ou limpe a busca.`
    : rows.length ? "Mude os filtros acima para ver as outras atividades."
    : "Crie um assunto pelo campo acima, cadastre um julgado ou adicione os temas de um edital (Provas › Editais).";
  const countEl = $("#studiesSearchCount");
  if (countEl) countEl.textContent = query ? (list.length === 1 ? "1 resultado" : `${list.length} resultados`) : "";
  $("#studiesSearchClear")?.classList.toggle("hidden", !studiesSearchQuery);

  const tagIndex = editalTagIndex();
  const holders = prepareStudiesGroups(container, list.map((r) => r.task)) || prepareSubjectGroups(container, list);
  list.forEach((row) => {
    const holder = holders.get(row.task.id);
    holder.box.appendChild(studyActivityCard(row, query, tagIndex, holder));
  });
}

// Grupos por matéria (o "por prova" fica em 16-estudos-por-prova.js).
function prepareSubjectGroups(container, list) {
  const groups = new Map();
  list.forEach((row) => {
    const name = studiesSubjectName(row.task.subject) || "Sem matéria";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(row);
  });
  const names = [...groups.keys()].sort((a, b) => (a === "Sem matéria") - (b === "Sem matéria") || a.localeCompare(b, "pt-BR"));
  const holders = new Map();
  names.forEach((name) => {
    const rows = groups.get(name);
    const late = rows.filter((r) => r.phase === "late").length;
    const mastered = rows.filter((r) => r.phase === "mastered").length;
    const section = document.createElement("details");
    section.className = "st-exam-group act-group";
    section.open = !actClosedGroups.has(name);
    section.innerHTML = `<summary class="st-exam-head">
        <span class="st-exam-title"><b>${escapeHtml(name)}</b><small>${[plural(rows.length, "atividade", "atividades"), late ? plural(late, "revisão atrasada", "revisões atrasadas") : "", mastered ? `${mastered} ${mastered === 1 ? "concluída" : "concluídas"}` : ""].filter(Boolean).join(" · ")}</small></span>
        <span class="st-exam-progress" aria-hidden="true"><i style="width:${Math.round((mastered / rows.length) * 100)}%"></i></span>
      </summary><div class="st-exam-list"></div>`;
    section.addEventListener("toggle", () => { if (section.open) actClosedGroups.delete(name); else actClosedGroups.add(name); });
    container.appendChild(section);
    const box = section.querySelector(".st-exam-list");
    rows.forEach((r) => holders.set(r.task.id, { box, also: [], bySubject: true }));
  });
  return holders;
}

const STUDY_TRASH_SVG = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function studyActivityCard({ task: t, trail, phase }, query, tagIndex, holder) {
  const juris = t.kind === "juris";
  const item = document.createElement("div");
  item.className = "task-item study-task act-card" + (juris ? " is-juris" : "") + (phase === "mastered" ? " done" : "");
  item.dataset.studytaskid = t.id;
  const j = juris ? jurisOf(t) : null;
  const badges = [
    juris ? `<span class="act-kind juris">⚖️ Julgado</span>` : `<span class="act-kind">📘 Assunto</span>`,

    t.date && trail.kind === "stage" ? `<span class="study-date-badge">📅 ${escapeHtml(formatDate(t.date))}</span>` : "",
    // Dividido por prova, o selo da prova do grupo sobra: fica só "também em".
    holder.bySubject ? editalTagsHtml(tagIndex, t.title) : studyAlsoExamsHtml(holder.also),
    studyAccuracyChip(t),
    t.notes ? `<span class="act-note-flag" title="Tem anotações">📝</span>` : ""
  ].join("");
  const due = trail.kind === "review" && trail.next && trail.next.dueDate <= today();
  item.innerHTML = `
    <div class="study-task-top">
      <button type="button" class="check-button" data-act="check" aria-label="${t.done ? "Reabrir" : "Concluir"} ${escapeHtml(t.title)}">${t.done ? "✓" : ""}</button>
      <div class="study-task-title-wrap">
        <h4 class="task-name">${highlightSearch(t.title, query)}</h4>
        <div class="act-badges">${badges}</div>
      </div>
      <button type="button" class="study-delete-button" data-act="delete" aria-label="Excluir ${escapeHtml(t.title)}" title="Excluir">${STUDY_TRASH_SVG}</button>
      <button type="button" class="more-button" data-act="edit" aria-label="Abrir ${escapeHtml(t.title)}">⋯</button>
    </div>
    ${j && j.thesis ? `<p class="act-thesis">${highlightSearch(j.thesis, query)}</p>` : ""}
    ${studyTrailHtml(trail)}`;
  // Itens da etapa em que a atividade está (as outras etapas ficam na janela).
  if (trail.kind === "stage") {
    const key = studyTaskStageKeys(t)[trail.stageIndex] || "conhecimento";
    const items = t.stages[key] || [];
    if (items.length) {
      const block = document.createElement("div");
      block.className = "study-stages-view act-stage";
      block.innerHTML = juris ? "" : `<div class="study-stage-view-head"><span class="study-stage-view-label">${studyStageIcon(key)} ${studyStageTitle(key)} <small>(${studyStageProgress(t, key)})</small></span></div>`;
      items.forEach((it) => {
        const row = document.createElement("label");
        row.className = "study-stage-item-row";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = it.done;
        cb.addEventListener("change", () => { it.done = cb.checked; onStudyStageItemChanged(t); });
        const txt = document.createElement("span");
        txt.innerHTML = highlightSearch(it.text, query);
        txt.classList.toggle("struck", it.done);
        row.append(cb, txt);
        block.appendChild(row);
      });
      item.appendChild(block);
    }
  }
  const actions = [];
  if (due) actions.push(`<button type="button" class="study-send-review primary" data-act="review">🔁 Revisar ${escapeHtml(trail.next.stage)}${juris ? " (cartão)" : ""}</button>`);
  if (!juris && trail.kind === "stage" && trail.stageIndex === 2) actions.push(`<button type="button" class="study-send-review study-add-questions" data-act="questions">＋ Registrar questões</button>`);
  if (trail.kind === "ready") actions.push(`<button type="button" class="study-send-review" data-act="send-review">🔁 Agendar revisões</button>`);
  if (actions.length) item.insertAdjacentHTML("beforeend", `<div class="act-actions">${actions.join("")}</div>`);
  item.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const a = btn.dataset.act;
    if (a === "check") return onStudyTaskCheck(t);
    if (a === "edit") return juris ? openJurisModal(t) : openStudiesModal(t);
    if (a === "delete") return juris ? deleteJurisTask(t) : deleteStudyTask(t.id);
    if (a === "review") {
      const topic = studyTaskReviewTopic(t);
      return topic && openCompleteReviewModal(topic.id, topic.reviews.indexOf(trail.next));
    }
    if (a === "questions") return openStudyQuestionsModal(t);
    if (a === "send-review") return sendDoneTaskToReview(t);
  });
  return item;
}

// ---- Janela do assunto ----
function openStudiesModal(task) {
  if (task && task.kind === "juris") return openJurisModal(task);
  const backdrop = $("#studiesModalBackdrop");
  if (!backdrop) return;
  $("#studiesModalTitle").textContent = task ? "Editar assunto" : "Novo assunto";
  $("#studiesTaskId").value = task ? task.id : "";
  $("#studiesTaskTitle").value = task ? task.title : "";
  $("#studiesTaskDate").value = task ? task.date || "" : "";
  $("#studiesTaskNotes").value = task ? task.notes || "" : "";
  fillStudiesExamSelect(task);
  $("#deleteStudiesTaskBtn")?.classList.toggle("hidden", !task);
  renderStudiesSubjects();
  const subSelect = $("#studiesTaskSubject");
  if (subSelect) subSelect.value = task && task.subject ? task.subject : "";
  // Trilha e histórico (revisões feitas, questões) de um assunto que já existe.
  const extra = $("#studiesTaskExtra");
  if (extra) extra.innerHTML = task ? studyTaskHistoryHtml(task) : "";

  backdrop.classList.remove("hidden");
}

function studyTaskHistoryHtml(task) {
  const topic = studyTaskReviewTopic(task);
  const parts = [studyTrailHtml(studyTrail(task, topic))];
  const grades = { bem: "bem", medio: "mais ou menos", mal: "fui mal" };
  const done = topic ? topic.reviews.filter((r) => r.done) : [];
  if (done.length) parts.push(`<p class="study-modal-hist"><b>Revisões:</b> ${done.map((r) => `${escapeHtml(r.stage)} ${escapeHtml(formatShortDate(String(r.completedAt || "").slice(0, 10) || r.dueDate))}${r.grade ? " · " + grades[r.grade] : ""}`).join(" — ")}</p>`);
  const acc = studyAccuracy([task]);
  if (acc.total) parts.push(`<p class="study-modal-hist"><b>Questões:</b> ${acc.correct} de ${acc.total} (${acc.pct}%)</p>`);
  return parts.join("");
}

function submitStudiesTask(e) {
  e.preventDefault();
  const id = $("#studiesTaskId").value;
  const title = $("#studiesTaskTitle").value.trim();
  if (!title) return;
  const subject = $("#studiesTaskSubject").value || "";
  const date = $("#studiesTaskDate").value || "";
  const examId = $("#studiesTaskExam") ? $("#studiesTaskExam").value : "";
  const notes = $("#studiesTaskNotes").value.trim().slice(0, 3000);
  let task = id && studiesState.tasks.find((x) => x.id === id);
  if (task) {
    Object.assign(task, { title, subject, date, examId, notes });
  } else {
    task = { id: makeId(), title, subject, date, examId, notes, done: false, createdAt: Date.now(), planId: "", reviewTopicId: "", questions: [], stages: emptyStudyStages() };
    studiesState.tasks.push(task);
  }
  const topic = studyTaskReviewTopic(task);
  if (topic) { topic.title = title; topic.subject = studiesSubjectName(subject) || "Geral"; }
  closeStudiesModal();
  // Etapas todas marcadas na janela: conclui e agenda as revisões.
  if (!task.done && !topic && studyTaskAllStagesDone(task)) return onStudyStageItemChanged(task);
  saveStudies();
  studyRerender();
}

function closeStudiesModal() {
  const backdrop = $("#studiesModalBackdrop");
  if (backdrop) backdrop.classList.add("hidden");
}

function addStudiesSubject() {
  const name = prompt("Nome da nova matéria:");
  if (!name || !name.trim()) return;
  const id = ensureStudySubject(name.trim());
  saveStudies();
  renderStudies();
  const quick = $("#studiesQuickSubject");
  if (quick) quick.value = id;
}

function addQuickStudyTask() {
  const input = $("#studiesQuickInput");
  const title = input.value.trim();
  if (!title) return;
  studiesState.tasks.push({
    id: makeId(),
    title,
    subject: ($("#studiesQuickSubject") && $("#studiesQuickSubject").value) || "",
    examId: actFilters.exam && actFilters.exam !== "none" ? actFilters.exam : "",
    date: "",
    done: false,
    createdAt: Date.now(),
    planId: "", reviewTopicId: "", notes: "", questions: [],
    stages: emptyStudyStages()
  });
  input.value = "";
  saveStudies();
  renderStudies();
  renderCalendar();
  showToast(`"${title}" criado. Marque quando estudar: ele vai sozinho para as revisões.`);
}

function setStudiesTab(tab, sub) {
  const alias = STUDIES_TAB_ALIASES[tab];
  if (alias) { tab = alias[0]; sub = sub || alias[1]; }
  const legacyTabs = ["exams", "notebook"];
  const known = ["panel", "t1", "t2", "t3", "maps", "anpdrev", ...legacyTabs, ...BIB_TABS];
  studiesTab = tab === "legacy" ? (legacyTabs.includes(studiesTab) ? studiesTab : "exams") : known.includes(tab) ? tab : "bhoje";
  if (sub && studiesTab === "exams") examsSub = sub;
  if (sub && studiesTab === "notebook") notebookSub = sub;
  renderStudies();
}

function initStudiesScreen() {
  ["#studiesTabs", "#studiesLegacyTabs"].forEach((sel) => $(sel)?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-studies-tab]");
    if (btn) setStudiesTab(btn.dataset.studiesTab);
  }));
  $("#examsSubtabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-exams-sub]");
    if (btn) { examsSub = btn.dataset.examsSub; renderExamsTab(); }
  });
  $("#actKindFilter")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act-kind]");
    if (btn) { actFilters.kind = btn.dataset.actKind; renderActivities(); }
  });
  $("#actPhaseFilter")?.addEventListener("change", (e) => { actFilters.phase = e.target.value; renderActivities(); });
  $("#actExamFilter")?.addEventListener("change", (e) => { actFilters.exam = e.target.value; renderActivities(); });
  $("#addStudyTaskBtn")?.addEventListener("click", () => openStudiesModal(null));
  $("#addStudiesSubjectBtn")?.addEventListener("click", addStudiesSubject);
  $("#studiesQuickAddBtn")?.addEventListener("click", addQuickStudyTask);
  $("#studiesQuickInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") addQuickStudyTask(); });
  $("#closeStudiesModalBtn")?.addEventListener("click", closeStudiesModal);
  $("#cancelStudiesModalBtn")?.addEventListener("click", closeStudiesModal);
  $("#studiesModalBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeStudiesModal(); });
  $("#studiesTaskForm")?.addEventListener("submit", submitStudiesTask);
  $("#deleteStudiesTaskBtn")?.addEventListener("click", () => {
    const id = $("#studiesTaskId").value;
    if (id && deleteStudyTask(id)) closeStudiesModal();
  });
  $("#studiesSearchInput")?.addEventListener("input", (event) => {
    studiesSearchQuery = event.target.value;
    renderActivities();
  });
  $("#studiesSearchInput")?.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && studiesSearchQuery) {
      event.preventDefault();
      event.target.value = "";
      studiesSearchQuery = "";
      renderActivities();
    }
  });
  $("#studiesSearchClear")?.addEventListener("click", () => {
    const input = $("#studiesSearchInput");
    if (input) { input.value = ""; input.focus(); }
    studiesSearchQuery = "";
    renderActivities();
  });
}
// ==================== Estudos · Caderno ====================
// Aba para consultar, sem mexer na trilha: as teses dos julgados (como um
// vade-mécum pessoal), o caderno de erros (questões, revisões "mais ou menos"
// / "fui mal" e julgados esquecidos) e as anotações soltas, que não são de
// nenhuma atividade. A anotação de um assunto fica na janela dele.
let notebookQuery = "";

function renderNotebook() {
  $$("#notebookSubtabs [data-nb-sub]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.nbSub === notebookSub)));
  const search = $("#nbSearchInput");
  if (search && document.activeElement !== search) search.value = notebookQuery;
  if (search) search.placeholder = notebookSub === "theses" ? "Buscar por tribunal, número, tese ou palavra-chave" : notebookSub === "errors" ? "Buscar nos erros" : "Buscar nas notas";
  $("#nbNotesArea")?.classList.toggle("hidden", notebookSub !== "notes");
  const content = $("#nbContent");
  if (!content) return;
  const query = normalizeSearchText(notebookQuery);
  const matches = (parts) => !query || query.split(/\s+/).filter(Boolean).every((w) => parts.map(normalizeSearchText).join("\n").includes(w));
  if (notebookSub === "notes") { content.innerHTML = ""; return renderStudyNotes(matches); }
  if (notebookSub === "errors") {
    const errors = studyErrorNotes("").filter((n) => matches([n.title, n.subject, n.tag, n.note]));
    content.innerHTML = query && !errors.length ? `<p class="study-errors-empty">Nenhum erro com "${escapeHtml(notebookQuery.trim())}".</p>` : studyErrorNotesHtml(errors);
    return;
  }
  // Teses
  const items = studiesState.tasks.filter((t) => t.kind === "juris").map((task) => ({ task, j: jurisOf(task) })).filter((x) => x.j)
    .filter(({ task, j }) => matches([task.title, studiesSubjectName(task.subject), j.type, j.organ, j.thesis, j.notes, ...j.keywords]));
  if (!items.length) {
    content.innerHTML = query
      ? `<div class="empty-state"><span>🔍</span><h3>Nada encontrado</h3><p>Nenhum julgado com "${escapeHtml(notebookQuery.trim())}".</p></div>`
      : `<div class="empty-state"><span>⚖️</span><h3>Nenhum julgado ainda</h3><p>Cadastre julgados em Atividades (⚖️ ＋ Julgado). As teses aparecem aqui para consulta.</p></div>`;
    return;
  }
  const groups = new Map();
  items.forEach((x) => {
    const name = studiesSubjectName(x.task.subject) || "Sem matéria";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(x);
  });
  content.innerHTML = [...groups.keys()].sort((a, b) => a.localeCompare(b, "pt-BR")).map((name) => `
    <section class="nb-group">
      <h3 class="nb-group-title">${escapeHtml(name)} <span>${groups.get(name).length}</span></h3>
      ${groups.get(name).map(({ task, j }) => {
        const trail = studyTrail(task, studyTaskReviewTopic(task));
        return `<article class="nb-thesis" data-nb-task="${escapeHtml(task.id)}">
          <header><b>${highlightSearch(task.title, query)}</b><small>${escapeHtml([j.type, j.organ, j.date ? formatDate(j.date) : ""].filter(Boolean).join(" · "))}</small></header>
          <p>${j.thesis ? highlightSearch(j.thesis, query) : "<em>Sem tese cadastrada.</em>"}</p>
          ${j.notes ? `<p class="nb-thesis-notes"><b>Minhas notas:</b> ${highlightSearch(j.notes, query)}</p>` : ""}
          <footer>
            ${j.keywords.map((k) => `<span class="juris-tag">#${highlightSearch(k, query)}</span>`).join("")}
            <span class="nb-thesis-trail">${escapeHtml(studyTrailLabel(trail))}</span>
            ${j.link ? `<a href="${escapeHtml(j.link)}" target="_blank" rel="noopener">Inteiro teor</a>` : ""}
            <button type="button" class="juris-link" data-nb-edit>Editar</button>
          </footer>
        </article>`;
      }).join("")}
    </section>`).join("");
}

// ---- Notas soltas ----
function renderStudyNotesSubjectSelect() {
  const select = document.getElementById("noteSubjectSelect");
  if (!select) return;
  const current = select.value;
  select.innerHTML = "<option value=''>Geral</option>" + studiesState.subjects.map((s) => "<option value='" + s.id + "'>" + escapeHtml(s.name) + "</option>").join("");
  if ([...select.options].some((o) => o.value === current)) select.value = current;
}

function renderStudyNotes(matches = () => true) {
  renderStudyNotesSubjectSelect();
  const list = document.getElementById("notesList");
  if (!list) return;
  list.innerHTML = "";
  const notes = studiesState.notes.slice().sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((n) => matches([n.text, n.subject ? studiesSubjectName(n.subject) : "Geral"]));
  if (!notes.length) {
    list.innerHTML = studiesState.notes.length
      ? "<p class='food-empty'>Nenhuma anotação com essa busca.</p>"
      : "<p class='food-empty'>Nenhuma anotação ainda. Escreva acima e clique em Salvar.</p>";
    return;
  }
  notes.forEach((n) => {
    const card = document.createElement("div");
    card.className = "note-card";
    const head = document.createElement("div");
    head.className = "note-card-head";
    const subj = document.createElement("span");
    subj.className = "note-subject-tag";
    subj.textContent = n.subject ? studiesSubjectName(n.subject) : "Geral";
    const date = document.createElement("span");
    date.className = "note-date";
    date.textContent = n.updatedAt ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(n.updatedAt)) : "";
    head.appendChild(subj);
    head.appendChild(date);
    const del = document.createElement("button");
    del.className = "food-del";
    del.textContent = "×";
    del.title = "Remover anotação";
    del.addEventListener("click", () => deleteStudyNote(n.id));
    head.appendChild(del);
    const text = document.createElement("p");
    text.className = "note-text";
    text.textContent = n.text;
    card.appendChild(head);
    card.appendChild(text);
    list.appendChild(card);
  });
}

function saveStudyNote() {
  const textEl = document.getElementById("noteTextInput");
  const subjectEl = document.getElementById("noteSubjectSelect");
  const text = (textEl && textEl.value.trim()) || "";
  if (!text) return;
  studiesState.notes.push({ id: makeId(), subject: (subjectEl && subjectEl.value) || "", text, updatedAt: Date.now() });
  if (textEl) textEl.value = "";
  saveStudies();
  renderNotebook();
  showToast("Anotação salva.");
}

function deleteStudyNote(id) {
  if (!confirm("Remover esta anotação?")) return;
  studiesState.notes = studiesState.notes.filter((n) => n.id !== id);
  saveStudies();
  renderNotebook();
}

function initNotebook() {
  $("#noteSaveBtn")?.addEventListener("click", saveStudyNote);
  $("#notebookSubtabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-nb-sub]");
    if (btn) { notebookSub = btn.dataset.nbSub; notebookQuery = ""; renderNotebook(); }
  });
  $("#nbSearchInput")?.addEventListener("input", (e) => { notebookQuery = e.target.value; renderNotebook(); });
  $("#nbContent")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-nb-edit]");
    const card = btn && btn.closest("[data-nb-task]");
    const task = card && studiesState.tasks.find((t) => t.id === card.dataset.nbTask);
    if (task) openJurisModal(task);
  });
}
// ==================== Estudos · Editais prontos ====================
// Conteúdo programático dos editais: Transpetro 2026 (o que a usuária mandou)
// e os simulados de ANPD (a partir do PSS 2025) e AGU (concursos de
// 2022/2023), com os temas comuns escritos do mesmo jeito para o cronograma
// mesclado juntar (o do TCE-SP saiu em out/2026),
// já separados por matéria e com a prioridade de cada tema. Entram como um
// edital salvo comum (Provas › Editais) e,
// quando há data, como prova agendada ligada a ele. A prioridade é uma
// estimativa pelo peso no edital e pelo histórico da banca.
const EDITAL_PACKS = [
  {
    id: "pack-transpetro-2026-advocacia",
    short: "Transpetro",
    examName: "Transpetro 2026 · Profissional Nível Superior (Advocacia)",
    banca: "Cesgranrio",
    exam: { name: "Transpetro · Advocacia", board: "Cesgranrio", date: "2026-12-06", time: "", place: "" },
    summary: "Prova em 06/12/2026. 50 questões específicas, 10 de Língua Portuguesa e 10 de Língua Inglesa, mais 2 questões discursivas (10 pontos cada), no mesmo caderno.",
    topics: [
      ["Língua Portuguesa", "Compreensão de textos e coesão textual", "alta", "10 questões."],
      ["Língua Portuguesa", "Concordância, regência, crase, pontuação e colocação pronominal", "media", ""],
      ["Língua Inglesa", "Compreensão de texto em inglês", "alta", "10 questões; é eliminatória."],
      ["Direito Empresarial", "Sociedade anônima: ações, órgãos, acionista controlador, capital e dividendos", "alta", ""],
      ["Direito Empresarial", "Sociedade de economia mista, alienação de controle, grupos e reorganizações (fusão, cisão, incorporação)", "alta", ""],
      ["Direito Empresarial", "Falência e recuperação judicial e extrajudicial", "alta", ""],
      ["Direito Empresarial", "Teoria geral: empresário, estabelecimento, nome e sociedades", "media", ""],
      ["Direito Empresarial", "Títulos de crédito e contratos mercantis", "media", ""],
      ["Direito Empresarial", "Direito concorrencial (Lei 12.529/2011) e propriedade intelectual", "baixa", ""],
      ["Licitações e Contratações", "Lei 13.303/2016 (arts. 28 a 91): licitações e contratos das estatais", "alta", ""],
      ["Licitações e Contratações", "Dispensa, inexigibilidade, recursos e sanções nas estatais", "alta", ""],
      ["Licitações e Contratações", "Leis anticorrupção: Lei 12.846/2013, Decreto 11.129/2022, FCPA e UK Bribery Act", "alta", ""],
      ["Licitações e Contratações", "Conflito de interesses (Lei 12.813/2013) e nepotismo (Decreto 7.203/2010)", "media", ""],
      ["Licitações e Contratações", "LC 123/2006 (arts. 42 a 49) e Decreto 2.745/1998", "baixa", ""],
      ["Direito Administrativo", "ANP, Lei do Petróleo (9.478/1997), Petrobras e subsidiárias", "alta", ""],
      ["Direito Administrativo", "Estatais, administração indireta e princípios", "alta", ""],
      ["Direito Administrativo", "Atos administrativos: validade, revogação e anulação", "media", ""],
      ["Direito Administrativo", "Lei dos Portos (12.815/2013): arrendamento, autorização e OGMO", "media", ""],
      ["Direito Administrativo", "Controle da Administração, agentes públicos e responsabilidade", "media", ""],
      ["Direito Administrativo", "Desapropriação, bens públicos e intervenção na propriedade", "baixa", ""],
      ["Direito Civil", "Contratos: princípios, revisão, extinção e contratos em espécie", "alta", ""],
      ["Direito Civil", "Responsabilidade civil e desconsideração da personalidade jurídica", "alta", ""],
      ["Direito Civil", "Negócio jurídico, prescrição e decadência", "media", ""],
      ["Direito Civil", "Obrigações: pagamento, mora, inadimplemento e cessão", "media", ""],
      ["Direito Civil", "Direitos reais e garantias (hipoteca, penhor, alienação fiduciária)", "baixa", ""],
      ["Direito Ambiental", "Licenciamento ambiental, EIA e resoluções do CONAMA", "alta", ""],
      ["Direito Ambiental", "Responsabilidade ambiental civil, administrativa e penal (Lei 9.605/1998)", "alta", ""],
      ["Direito Ambiental", "Poluição por óleo (Lei 9.966/2000) e convenções (MARPOL, responsabilidade por óleo)", "alta", "Tema próprio do setor."],
      ["Direito Ambiental", "PNMA, SISNAMA e competências (LC 140/2011)", "media", ""],
      ["Direito Ambiental", "Código Florestal, SNUC, recursos hídricos, resíduos sólidos e clima", "baixa", ""],
      ["Direito Constitucional", "Ordem econômica, monopólio do petróleo e intervenção do Estado", "alta", ""],
      ["Direito Constitucional", "Controle de constitucionalidade", "media", ""],
      ["Direito Constitucional", "Direitos fundamentais e remédios constitucionais", "media", ""],
      ["Direito Constitucional", "Organização dos Poderes, orçamento e fiscalização", "baixa", ""],
      ["Direito Tributário", "Regimes do setor: REPETRO, REPENEC, REIDI, drawback e CIDE-Combustíveis", "alta", ""],
      ["Direito Tributário", "Crédito tributário, decadência e prescrição", "media", ""],
      ["Direito Tributário", "ICMS (CONFAZ e guerra fiscal), ISS e IR", "media", ""],
      ["Direito Tributário", "Processo tributário: execução fiscal, anulatória, MS e repetição de indébito", "media", ""],
      ["Direito Tributário", "Princípios, competência e responsabilidade tributária", "media", ""],
      ["Direito Processual Civil", "Recursos, precedentes e repercussão geral", "alta", ""],
      ["Direito Processual Civil", "Tutelas provisórias e procedimento comum", "media", ""],
      ["Direito Processual Civil", "Execução, execução fiscal e execução contra a Fazenda", "media", ""],
      ["Direito Processual Civil", "Ação civil pública, ação popular, improbidade e mandado de segurança", "media", ""],
      ["Direito Processual Civil", "Intervenção de terceiros, litisconsórcio e arbitragem", "baixa", ""],
      ["Direito Internacional e Marítimo", "Contratos internacionais, Incoterms e arbitragem internacional", "media", ""],
      ["Direito Internacional e Marítimo", "Direito marítimo e portuário: afretamento, Tribunal Marítimo e ANTAQ", "media", ""],
      ["Direito do Trabalho", "Terceirização e responsabilidade subsidiária", "alta", ""],
      ["Direito do Trabalho", "Reforma trabalhista (Lei 13.467/2017) e ADI 5.766", "alta", ""],
      ["Direito do Trabalho", "Lei 5.811/1972 (petroleiros) e Lei 7.064/1982 (trabalho no exterior)", "alta", "Legislação própria do setor."],
      ["Direito do Trabalho", "Jornada, intervalos, férias, remuneração e PLR", "media", ""],
      ["Direito do Trabalho", "Extinção do contrato, estabilidade e FGTS", "media", ""],
      ["Direito do Trabalho", "Direito coletivo: negociação, acordos e greve", "media", ""],
      ["Direito Processual do Trabalho", "Recursos, execução e responsabilidade subsidiária", "media", ""],
      ["Direito Processual do Trabalho", "Competência da Justiça do Trabalho e ações coletivas", "media", ""],
      ["Direito do Trabalho", "Meio ambiente do trabalho: NRs e CAT", "baixa", ""],
      ["Direito Penal", "Crimes contra a Administração Pública e crimes em licitações", "media", ""],
      ["Direito Penal", "Crimes ambientais, tributários e contra a ordem econômica", "media", ""],
      ["Direito Penal", "Parte geral: crime, tipicidade, ilicitude e concurso de pessoas", "baixa", ""],
      ["Discursiva", "Discursiva: resposta a caso prático", "alta", "2 questões de 10 pontos; eliminatória."]
    ]
  },
  {
    id: "pack-anpd-2027-simulado",
    short: "ANPD",
    examName: "ANPD 2027 · Especialista em Regulação (edital simulado)",
    banca: "Cebraspe (simulado)",
    exam: { name: "ANPD · Especialista (simulado)", board: "Cebraspe (simulado)", date: "2027-04-18", time: "", place: "" },
    summary: "Edital simulado em out/2026, a partir do PSS 2025 (IADES), da transformação da ANPD em agência reguladora e dos editais recentes de agências federais. Formato estimado: 120 itens certo/errado (50 de conhecimentos gerais e 70 de específicos) e uma discursiva. Banca e data são palpites: troque quando o edital real sair.",
    topics: [
      ["Proteção de Dados (LGPD)", "LGPD: fundamentos, princípios e conceitos", "alta", "Núcleo dos conhecimentos específicos."],
      ["Proteção de Dados (LGPD)", "Hipóteses legais de tratamento, dados sensíveis e dados de crianças e adolescentes", "alta", ""],
      ["Proteção de Dados (LGPD)", "Direitos dos titulares", "alta", ""],
      ["Proteção de Dados (LGPD)", "Controlador, operador e encarregado (Resolução CD/ANPD 18/2024)", "alta", ""],
      ["Proteção de Dados (LGPD)", "Segurança e comunicação de incidentes (Resolução CD/ANPD 15/2024)", "alta", ""],
      ["Proteção de Dados (LGPD)", "Transferência internacional e cláusulas-padrão (Resolução CD/ANPD 19/2024)", "alta", ""],
      ["Proteção de Dados (LGPD)", "Fiscalização, processo sancionador e dosimetria (Resoluções CD/ANPD 1/2021 e 4/2023)", "alta", ""],
      ["Proteção de Dados (LGPD)", "Tratamento pelo Poder Público e compartilhamento de dados (ADI 6.387 e ADI 6.649)", "alta", ""],
      ["Proteção de Dados (LGPD)", "ECA Digital (Lei 15.211/2025): crianças e adolescentes em ambiente digital", "alta", "Tema novo e ligado à ANPD."],
      ["Proteção de Dados (LGPD)", "RIPD, governança e privacidade desde a concepção", "media", ""],
      ["Proteção de Dados (LGPD)", "Agentes de tratamento de pequeno porte (Resolução CD/ANPD 2/2022)", "media", ""],
      ["Proteção de Dados (LGPD)", "Agenda regulatória e guias orientativos da ANPD", "media", ""],
      ["Proteção de Dados (LGPD)", "Marco Civil da Internet, LAI, CDC e Cadastro Positivo na interface com a LGPD", "media", ""],
      ["Proteção de Dados (LGPD)", "Jurisprudência do STF e do STJ sobre dados pessoais", "media", ""],
      ["Proteção de Dados (LGPD)", "GDPR e Convenção 108+ em comparação com a LGPD", "baixa", ""],
      ["Regulação", "Lei Geral das Agências Reguladoras (Lei 13.848/2019)", "alta", ""],
      ["Regulação", "ANPD como agência reguladora: estrutura, Conselho Diretor e CNPD", "alta", ""],
      ["Regulação", "AIR e ARR (Decreto 10.411/2020) e Lei de Liberdade Econômica (Lei 13.874/2019)", "alta", ""],
      ["Regulação", "Teoria da regulação: falhas de mercado, captura e regulação responsiva", "media", ""],
      ["Tecnologia e Segurança", "Segurança da informação: ISO 27001, 27002 e 27701, criptografia e anonimização", "alta", ""],
      ["Tecnologia e Segurança", "IA e dados pessoais: decisões automatizadas (art. 20), PL 2.338/2023 e sandbox regulatório", "alta", ""],
      ["Tecnologia e Segurança", "Noções de TI: bancos de dados, computação em nuvem, cookies e rastreamento", "media", ""],
      ["Tecnologia e Segurança", "Ciência de dados e estatística descritiva", "baixa", ""],
      ["Direito Constitucional", "Direitos fundamentais e proteção de dados como direito fundamental (EC 115/2022)", "alta", ""],
      ["Direito Administrativo", "Processo administrativo federal (Lei 9.784/1999)", "alta", ""],
      ["Direito Constitucional", "Administração Pública na Constituição (arts. 37 a 41)", "media", ""],
      ["Direito Administrativo", "Atos, poderes, agentes públicos e Lei 8.112/1990", "media", ""],
      ["Língua Portuguesa", "Interpretação, reescrita e coesão no estilo Cebraspe", "media", ""],
      ["Língua Inglesa", "Compreensão de textos técnicos em inglês", "media", ""],
      ["Direito Administrativo", "Licitações e contratos (Lei 14.133/2021)", "baixa", ""],
      ["Direito Administrativo", "Improbidade administrativa (Lei 8.429/1992)", "baixa", ""],
      ["Língua Portuguesa", "Redação oficial (Manual da Presidência da República)", "baixa", ""],
      ["Raciocínio Lógico", "Proposições, conectivos e equivalências lógicas", "baixa", ""],
      ["Ética no Serviço Público", "Ética e integridade no serviço público federal", "baixa", ""],
      ["Discursiva", "Discursiva: estudo de caso sobre tratamento de dados ou incidente", "alta", "Treino semanal."]
    ]
  },
  {
    id: "pack-agu-2026-simulado",
    short: "AGU",
    examName: "AGU 2026/2027 · Carreiras jurídicas: Advogado da União, PGFN, Procurador Federal e Procurador do BC (edital simulado)",
    banca: "Cebraspe (simulado)",
    exam: { name: "AGU · Carreiras jurídicas (simulado)", board: "Cebraspe (simulado)", date: "2027-03-07", time: "", place: "" },
    summary: "Edital simulado em out/2026 a partir dos concursos de 2022/2023 (Cebraspe) das carreiras da AGU e do último de Procurador do Banco Central. Concurso autorizado com 170 vagas (previsão: 50 Advogado da União, 50 PGFN, 50 Procurador Federal e 20 Procurador do BC) e edital esperado até o fim de 2026. Formato estimado: objetiva certo/errado, depois discursiva (peça e questões) e oral. Banca e data são palpites: troque quando o edital real sair.",
    topics: [
      ["Legislação da AGU", "Lei Orgânica da AGU (LC 73/1993), PGF (Lei 10.480/2002) e PGFN", "alta", "Cai em todas as carreiras."],
      ["Direito Constitucional", "Controle de constitucionalidade", "alta", ""],
      ["Direito Constitucional", "Organização dos Poderes e funções essenciais à Justiça", "alta", "AGU (art. 131) e Ministério Público."],
      ["Direito Constitucional", "Direitos e garantias fundamentais e remédios constitucionais", "alta", ""],
      ["Direito Constitucional", "Organização do Estado e repartição de competências", "alta", ""],
      ["Direito Constitucional", "Administração Pública na Constituição (arts. 37 a 41)", "media", ""],
      ["Direito Constitucional", "Ordem econômica, financeira e Sistema Financeiro Nacional", "media", "Procurador do BC."],
      ["Direito Administrativo", "Licitações e contratos (Lei 14.133/2021)", "alta", ""],
      ["Direito Administrativo", "Responsabilidade civil do Estado", "alta", ""],
      ["Direito Administrativo", "Improbidade administrativa (Lei 8.429/1992)", "alta", ""],
      ["Direito Administrativo", "Processo administrativo federal (Lei 9.784/1999)", "alta", ""],
      ["Direito Administrativo", "Atos, poderes, agentes públicos e Lei 8.112/1990", "media", ""],
      ["Direito Administrativo", "Serviços públicos, concessões e PPP", "media", ""],
      ["Direito Administrativo", "Intervenção do Estado na propriedade e desapropriação", "media", ""],
      ["Direito Administrativo", "Controle da Administração e TCU", "media", ""],
      ["Direito Tributário", "Sistema tributário nacional, limitações ao poder de tributar e imunidades", "alta", ""],
      ["Direito Tributário", "Obrigação e crédito tributário, lançamento, prescrição e decadência", "alta", ""],
      ["Direito Tributário", "Execução fiscal (Lei 6.830/1980), dívida ativa e transação tributária", "alta", "PGFN."],
      ["Direito Tributário", "Reforma tributária (EC 132/2023 e LC 214/2025): IBS, CBS e Imposto Seletivo", "alta", "Tema novo."],
      ["Direito Tributário", "Tributos federais em espécie e contribuições sociais", "media", ""],
      ["Direito Financeiro", "Orçamento público, LRF e precatórios", "media", ""],
      ["Direito Econômico", "Defesa da concorrência (Lei 12.529/2011) e regulação bancária", "media", "Procurador do BC."],
      ["Direito Civil", "Parte geral: negócio jurídico, prescrição e decadência", "media", ""],
      ["Direito Civil", "Obrigações, contratos e responsabilidade civil", "media", ""],
      ["Direito Civil", "Bens públicos, posse e propriedade", "baixa", ""],
      ["Direito Processual Civil", "Fazenda Pública em juízo: prerrogativas, prazos e remessa necessária", "alta", ""],
      ["Direito Processual Civil", "Precedentes, IRDR e recursos nos tribunais superiores", "alta", ""],
      ["Direito Processual Civil", "Tutela provisória e execução contra a Fazenda Pública (precatórios e RPV)", "alta", ""],
      ["Direito Processual Civil", "Ações coletivas: ação civil pública, ação popular e mandado de segurança", "alta", ""],
      ["Direito Processual Civil", "Juizados Especiais Federais e da Fazenda Pública", "media", ""],
      ["Direito Previdenciário", "Seguridade social e benefícios do RGPS", "alta", "Procurador Federal (INSS)."],
      ["Direito Previdenciário", "Previdência dos servidores públicos (EC 103/2019)", "media", ""],
      ["Direito do Trabalho", "Terceirização, responsabilidade da Administração e processo do trabalho", "media", ""],
      ["Direito Penal", "Crimes contra a Administração Pública", "media", ""],
      ["Direito Penal", "Lavagem de dinheiro e crimes contra o sistema financeiro e a ordem tributária", "baixa", ""],
      ["Direito Internacional", "Tratados, imunidade de jurisdição e cooperação jurídica internacional", "media", ""],
      ["Direito Ambiental", "Competências, licenciamento e responsabilidade ambiental", "media", ""],
      ["Direito Empresarial", "Recuperação judicial e falência: créditos públicos", "baixa", ""],
      ["Direitos Humanos", "Sistema interamericano e controle de convencionalidade", "baixa", ""],
      ["Discursiva", "Discursiva: parecer ou peça judicial da Fazenda Pública", "alta", "Treino semanal: a 2ª fase é peça e questões."]
    ]
  }
];

// Etapas próprias de um tema (as leis locais têm "ler a lei seca", quadro e
// questões); os demais temas nascem com os itens padrão.
function editalTopicStages(title) {
  const key = normalizeSearchText(title);
  for (const pack of EDITAL_PACKS) {
    const topic = pack.topics.find((t) => t[4] && normalizeSearchText(t[1]) === key);
    if (topic) {
      const items = (list) => list.map((text) => ({ text, done: false }));
      return { conhecimento: items(topic[4].k), reconhecimento: items(topic[4].r), solidificacao: items(topic[4].s) };
    }
  }
  return defaultStudyStages();
}

function editalPackAdded(pack) {
  return studiesState.editalHistory.some((h) => h.id === pack.id);
}

// Tópico que já existe como assunto (tarefa ou revisão) volta marcado como
// "já é tarefa", para não duplicar.
function studyTopicExists(subjectName, title) {
  const key = normalizeSearchText(title);
  const subjectId = studiesState.subjects.find((s) => s.name.toLowerCase() === subjectName.toLowerCase())?.id;
  return studiesState.tasks.some((t) => normalizeSearchText(t.title) === key && (!subjectId || t.subject === subjectId))
    || studiesState.reviewTopics.some((t) => normalizeSearchText(t.title) === key);
}

function addEditalPack(packId) {
  const pack = EDITAL_PACKS.find((p) => p.id === packId);
  if (!pack) return null;
  if (!editalPackAdded(pack)) {
    const analysis = normalizeEditalAnalysis({
      banca: pack.banca, examName: pack.examName, short: pack.short, summary: pack.summary, analyzedAt: Date.now(),
      topics: pack.topics.map(([subject, title, priority, reason]) => ({ subject, title, priority, reason, added: studyTopicExists(subject, title) }))
    });
    studiesState.editalHistory = [{ ...analysis, id: pack.id }, ...studiesState.editalHistory].slice(0, EDITAL_HISTORY_MAX);
  }
  setActiveEdital(pack.id);
  const active = activeEdital();
  editalSelectedTopics = new Set(active.topics.map((t, i) => (t.added || t.priority === "baixa" ? -1 : i)).filter((i) => i >= 0));
  if (pack.exam && !studyLibState.exams.some((e) => e.editalId === pack.id)) {
    studyLibState.exams.unshift({
      id: makeId(), status: "agendada", kind: "Prova oficial", ...pack.exam, editalId: pack.id,
      total: 0, correct: 0, wrong: 0, minutes: 0, cutoff: 0, cebraspe: false, subjects: [], notes: "", createdAt: Date.now()
    });
    studyLibState = normalizeStudyLib(studyLibState);
    saveStudyLib();
  }
  saveStudies();
  return active;
}

function renderEditalPacks() {
  const wrap = document.getElementById("editalPacks");
  if (!wrap) return;
  wrap.innerHTML =
    "<div class='edital-history-head'><h3>Editais prontos</h3><span>Temas já separados por matéria e prioridade</span></div>" +
    "<div class='edital-pack-list'>" +
    EDITAL_PACKS.map((pack) => {
      const added = editalPackAdded(pack);
      const high = pack.topics.filter((t) => t[2] === "alta").length;
      const when = pack.exam && pack.exam.date ? "prova em " + formatDate(pack.exam.date) : "sem data (base)";
      return "<div class='edital-pack'>" +
        "<div><strong>" + escapeHtml(pack.examName) + "</strong>" +
        "<small>" + escapeHtml([pack.banca, when, pack.topics.length + " temas", high + " de prioridade alta"].join(" · ")) + "</small></div>" +
        "<div class='edital-pack-actions'>" +
        "<button type='button' class='" + (added ? "secondary-button" : "primary-button") + "' data-edital-pack='" + pack.id + "'>" + (added ? "Abrir" : "＋ Adicionar") + "</button>" +
        "</div>" +
        "</div>";
    }).join("") +
    "</div>";
  wrap.querySelectorAll("[data-edital-pack]").forEach((btn) => btn.addEventListener("click", () => {
    const wasAdded = editalPackAdded(EDITAL_PACKS.find((p) => p.id === btn.dataset.editalPack));
    const active = addEditalPack(btn.dataset.editalPack);
    renderEditalPanel();
    document.getElementById("editalResult")?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (!wasAdded && active) showToast("Edital salvo. Os temas de prioridade alta e média já estão marcados: confira e toque em \"Adicionar selecionados\".");
  }));
}

// Selos de prova nos assuntos: título igual a um tema de edital salvo.
function editalTagIndex() {
  const index = new Map();
  studiesState.editalHistory.forEach((h) => {
    const label = h.short || h.banca || (h.examName || "").slice(0, 18);
    if (!label) return;
    h.topics.forEach((t) => [t.title, t.aka].filter(Boolean).forEach((title) => {
      const key = normalizeSearchText(title);
      const list = index.get(key) || [];
      if (!list.some((x) => x.label === label)) list.push({ label, priority: t.priority, editalId: h.id });
      index.set(key, list);
    }));
  });
  return index;
}
function editalTagsHtml(index, title) {
  const tags = index.get(normalizeSearchText(title)) || [];
  return tags.map((t) => `<span class="study-exam-tag${t.priority === "alta" ? " hot" : ""}">${t.priority === "alta" ? "🔥 " : ""}${escapeHtml(t.label)}</span>`).join("");
}
// ==================== Estudos · Edital (IA) ====================
// Arquivos anexados (ainda não enviados) e seleção de tópicos da última análise.
let editalFiles = [];
let editalSelectedTopics = new Set();

function editalPriorityLabel(p) {
  return p === "alta" ? "Alta" : p === "baixa" ? "Baixa" : "Média";
}

function renderEditalFileChips() {
  const wrap = document.getElementById("editalFileChips");
  if (!wrap) return;
  wrap.innerHTML = "";
  editalFiles.forEach((f, idx) => {
    const chip = document.createElement("span");
    chip.className = "edital-file-chip";
    const label = document.createElement("span");
    label.textContent = "📄 " + f.name;
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "×";
    del.title = "Remover arquivo";
    del.addEventListener("click", () => {
      editalFiles.splice(idx, 1);
      renderEditalFileChips();
    });
    chip.appendChild(label);
    chip.appendChild(del);
    wrap.appendChild(chip);
  });
}

function fileToText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsText(file);
  });
}

async function onEditalFilesSelected() {
  const input = document.getElementById("editalFileInput");
  const files = input && input.files ? Array.from(input.files) : [];
  for (const file of files) {
    try {
      if ((file.type || "").includes("pdf")) {
        showToast("PDF não é mais suportado. Anexe uma imagem ou .txt, ou cole o texto do edital.");
        continue;
      }
      const isText = (file.type || "").startsWith("text/") || /\.txt$/i.test(file.name);
      if (isText) {
        const text = await fileToText(file);
        editalFiles.push({ name: file.name, kind: "text", text });
      } else {
        const dataUrl = await fileToDataUrl(file);
        const base64 = String(dataUrl).split(",")[1] || "";
        editalFiles.push({ name: file.name, kind: "binary", mimeType: file.type || "application/octet-stream", base64 });
      }
    } catch (e) {
      console.warn("Erro ao ler arquivo do edital:", e);
    }
  }
  if (input) input.value = "";
  renderEditalFileChips();
}

function editalDisplayName(item) {
  return item.examName || item.banca || "Edital sem nome";
}

function renderEditalHistory() {
  const wrap = document.getElementById("editalHistory");
  if (!wrap) return;
  const history = studiesState.editalHistory;
  wrap.classList.toggle("hidden", history.length === 0);
  if (!history.length) { wrap.innerHTML = ""; return; }
  const dateFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
  wrap.innerHTML =
    "<div class='edital-history-head'><h3>Editais salvos</h3><span>" + history.length + (history.length === 1 ? " análise" : " análises") + "</span></div>" +
    "<div class='edital-history-list'>" +
    history.map((h) => {
      const added = h.topics.filter((t) => t.added).length;
      const isActive = h.id === studiesState.editalActiveId;
      return "<div class='edital-history-item" + (isActive ? " active" : "") + "'>" +
        "<button type='button' class='edital-history-open' data-edital-open='" + escapeHtml(h.id) + "' aria-pressed='" + isActive + "'>" +
        "<strong>" + escapeHtml(editalDisplayName(h)) + "</strong>" +
        "<small>" + [h.banca && h.examName ? h.banca : "", dateFmt.format(new Date(h.analyzedAt)), h.topics.length + (h.topics.length === 1 ? " tópico" : " tópicos"), added ? added + (added === 1 ? " virou tarefa" : " viraram tarefas") : ""].filter(Boolean).map(escapeHtml).join(" · ") + "</small>" +
        "</button>" +
        "<button type='button' class='edital-history-delete' data-edital-delete='" + escapeHtml(h.id) + "' aria-label='Excluir análise de " + escapeHtml(editalDisplayName(h)) + "'>×</button>" +
        "</div>";
    }).join("") +
    "</div>";
  wrap.querySelectorAll("[data-edital-open]").forEach((btn) => btn.addEventListener("click", () => {
    const id = btn.dataset.editalOpen;
    if (studiesState.editalActiveId === id) return;
    setActiveEdital(id);
    const active = activeEdital();
    editalSelectedTopics = new Set(active ? active.topics.map((t, i) => (t.added ? -1 : i)).filter((i) => i >= 0) : []);
    saveStudies();
    renderEditalPanel();
    document.getElementById("editalResult")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  wrap.querySelectorAll("[data-edital-delete]").forEach((btn) => btn.addEventListener("click", () => {
    const item = studiesState.editalHistory.find((h) => h.id === btn.dataset.editalDelete);
    if (!item || !confirm("Excluir a análise \"" + editalDisplayName(item) + "\"? As tarefas já criadas a partir dela continuam.")) return;
    studiesState.editalHistory = studiesState.editalHistory.filter((h) => h.id !== item.id);
    if (studiesState.editalActiveId === item.id) { setActiveEdital(""); editalSelectedTopics.clear(); }
    saveStudies();
    renderEditalPanel();
  }));
}

function renderEditalPanel() {
  renderEditalPacks();
  renderEditalFileChips();
  renderEditalHistory();
  const analysis = activeEdital();
  const resultWrap = document.getElementById("editalResult");
  const topicsWrap = document.getElementById("editalTopics");
  const actionsWrap = document.getElementById("editalTopicsActions");
  if (!resultWrap || !topicsWrap) return;
  if (!analysis) {
    resultWrap.innerHTML = "";
    resultWrap.classList.add("hidden");
    topicsWrap.innerHTML = "";
    if (actionsWrap) actionsWrap.classList.add("hidden");
    return;
  }
  resultWrap.classList.remove("hidden");
  resultWrap.innerHTML = "";

  const head = document.createElement("div");
  head.className = "edital-head";
  head.innerHTML =
    "<h3>" + escapeHtml(analysis.examName || "Análise do edital") + "</h3>" +
    (analysis.banca ? "<span class='health-badge'>" + escapeHtml(analysis.banca) + "</span>" : "") +
    "<small class='edital-analyzed-at'>Analisado em " + escapeHtml(new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(analysis.analyzedAt))) + "</small>";
  resultWrap.appendChild(head);

  if (analysis.summary) {
    const summary = document.createElement("p");
    summary.className = "edital-summary";
    summary.textContent = analysis.summary;
    resultWrap.appendChild(summary);
  }

  if (actionsWrap) actionsWrap.classList.toggle("hidden", analysis.topics.length === 0);

  topicsWrap.innerHTML = "";
  analysis.topics.forEach((t, idx) => {
    const row = document.createElement("label");
    row.className = "edital-topic-row priority-" + t.priority;
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "edital-topic-check";
    checkbox.checked = editalSelectedTopics.has(idx);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) editalSelectedTopics.add(idx);
      else editalSelectedTopics.delete(idx);
    });
    const body = document.createElement("div");
    body.className = "edital-topic-body";
    body.innerHTML =
      "<div class='edital-topic-top'>" +
      "<span class='edital-topic-title'>" + escapeHtml(t.title) + (t.added ? " <span class='edital-added-tag'>✓ já é tarefa</span>" : "") + "</span>" +
      "<span class='edital-priority-badge priority-" + t.priority + "'>" + editalPriorityLabel(t.priority) + "</span>" +
      "</div>" +
      "<div class='edital-topic-meta'><span class='note-subject-tag'>" + escapeHtml(t.subject) + "</span>" +
      (t.reason ? " " + escapeHtml(t.reason) : "") + "</div>";
    row.appendChild(checkbox);
    row.appendChild(body);
    topicsWrap.appendChild(row);
  });
}

async function analyzeEdital() {
  const textInput = document.getElementById("editalTextInput");
  const concursoInput = document.getElementById("editalConcursoInput");
  const bancaInput = document.getElementById("editalBancaInput");
  const pastedText = textInput ? textInput.value.trim() : "";
  const concurso = concursoInput ? concursoInput.value.trim() : "";
  const banca = bancaInput ? bancaInput.value.trim() : "";
  const textFiles = editalFiles.filter((f) => f.kind === "text");
  const binaryFiles = editalFiles.filter((f) => f.kind === "binary");
  const contextLines = [
    concurso ? "Concurso/cargo informado pelo usuário: " + concurso : "",
    banca ? "Banca organizadora informada pelo usuário: " + banca : ""
  ].filter(Boolean).join("\n");
  const mergedText = [contextLines, pastedText, ...textFiles.map((f) => "[" + f.name + "]\n" + f.text)].filter(Boolean).join("\n\n");
  if (!mergedText && !binaryFiles.length) { showToast("Informe ao menos o concurso/banca, cole o texto ou anexe um arquivo."); return; }
  const btn = document.getElementById("editalAnalyzeBtn");
  const loading = document.getElementById("editalLoading");
  if (btn) btn.disabled = true;
  if (loading) loading.classList.remove("hidden");
  document.getElementById("editalResult")?.classList.add("hidden");
  document.getElementById("editalTopicsActions")?.classList.add("hidden");
  try {
    const res = await fetch(STUDIES_IA_ENDPOINT, {
      method: "POST",
      headers: await aiRequestHeaders(),
      body: JSON.stringify({
        prompt: mergedText,
        files: binaryFiles.map((f) => ({ mimeType: f.mimeType, data: f.base64 }))
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error((data.error || "Erro ao analisar o edital.") + (data.detail ? " — " + data.detail : ""));
    const normalized = normalizeEditalAnalysis({ ...data, analyzedAt: Date.now() });
    if (!normalized) {
      console.warn("assistente-estudos: resposta em formato inesperado", data);
      throw new Error("Não foi possível ler a análise do edital agora. Tente de novo em alguns instantes.");
    }
    const saved = { ...normalized, id: makeId() };
    studiesState.editalHistory = [saved, ...studiesState.editalHistory].slice(0, EDITAL_HISTORY_MAX);
    setActiveEdital(saved.id);
    editalSelectedTopics = new Set(saved.topics.map((_, i) => i));
    saveStudies();
    renderEditalPanel();
    showToast(saved.topics.length + " tópicos encontrados. A análise ficou salva em \"Editais salvos\".");
  } catch (err) {
    console.error(err);
    showToast(err.message || "Erro ao analisar o edital.");
  } finally {
    if (btn) btn.disabled = false;
    if (loading) loading.classList.add("hidden");
  }
}

function toggleSelectAllEditalTopics() {
  const analysis = activeEdital();
  if (!analysis) return;
  if (editalSelectedTopics.size === analysis.topics.length) {
    editalSelectedTopics.clear();
  } else {
    editalSelectedTopics = new Set(analysis.topics.map((_, i) => i));
  }
  renderEditalPanel();
}

function ensureStudySubject(name) {
  const existing = studiesState.subjects.find((s) => s.name.toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;
  const sub = { id: makeId(), name, color: "amber" };
  studiesState.subjects.push(sub);
  return sub.id;
}

function addSelectedEditalTopics() {
  const analysis = activeEdital();
  if (!analysis || !editalSelectedTopics.size) { showToast("Selecione ao menos um tópico."); return; }
  let added = 0;
  analysis.topics.forEach((t, idx) => {
    if (!editalSelectedTopics.has(idx)) return;
    t.added = true;
    const subjectId = ensureStudySubject(t.subject);
    studiesState.tasks.push({
      id: makeId(), title: t.title, subject: subjectId, date: "", done: false,
      createdAt: Date.now(), planId: "", reviewTopicId: "", notes: "", questions: [],
      stages: editalTopicStages(t.title)
    });
    added++;
  });
  const addedCount = added;
  setActiveEdital(analysis.id); // atualiza o espelho com os tópicos marcados como assunto
  editalSelectedTopics.clear();
  saveStudies();
  setStudiesTab("activities");
  showToast(addedCount + (addedCount === 1 ? " tema virou assunto" : " temas viraram assuntos") + " com as 3 etapas. Para espalhar pelos dias até a prova, use \"Montar plano\" em Provas.");
}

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
// genérica da preparação ANPD (anpdOpenDialog).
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
const bibNum = (form, name) => Math.max(0, Math.round(Number(anpdVal(form, name)) || 0));

function bibOpenDialog(title, body, onSubmit, opts) {
  bibDialogHandler = (opts && opts.onExtra) || null;
  anpdOpenDialog(title, body, (form) => { const r = onSubmit(form); return r === false ? false : "saved"; }, opts);
}
function bibCloseDialog() { anpdCloseDialog(); bibDialogHandler = null; }

function bibDisciplineDialog(id) {
  const d = id ? bibDiscipline(id) : null;
  bibOpenDialog(d ? "Editar disciplina" : "Nova disciplina",
    anpdField("Nome", `<input name="name" required maxlength="80" value="${bibEsc(d ? d.name : "")}" />`) +
    anpdField("Cor", `<input name="color" type="color" value="${bibEsc(d ? d.color : BIB_PALETTE[bibState.disciplines.length % BIB_PALETTE.length])}" />`) +
    anpdField("Peso", `<select name="weight">${anpdOptions([["", "—"], ["alto", "Alto"], ["medio", "Médio"], ["pessoal", "Pessoal"]], d ? d.weight : "")}</select>`) +
    anpdField("Concurso / curso", `<input name="contest" maxlength="80" value="${bibEsc(d ? d.contest : "")}" />`) +
    anpdField("Observação", `<textarea name="note" rows="2" maxlength="600">${bibEsc(d ? d.note : "")}</textarea>`) +
    (d ? `<label class="bib-check"><input type="checkbox" name="archived" ${d.archived ? "checked" : ""}/> Arquivada (some das listas, sem apagar nada)</label>` : ""),
    (form) => {
      const name = anpdVal(form, "name").trim();
      if (!name) return false;
      bibSaveDiscipline({ id: d ? d.id : undefined, name, color: anpdVal(form, "color"), weight: anpdVal(form, "weight"), contest: anpdVal(form, "contest"), note: anpdVal(form, "note"), archived: form.elements.archived ? form.elements.archived.checked : false });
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
    anpdField("Nome", `<input name="name" required maxlength="160" value="${bibEsc(m ? m.name : "")}" />`),
    (form) => { const name = anpdVal(form, "name").trim(); if (!name) return false; bibSaveMatter({ id: m ? m.id : undefined, disciplineId: m ? m.disciplineId : disciplineId, name }); bibOpen.add("d:" + (m ? m.disciplineId : disciplineId)); },
    { extra: m ? bibDeleteBtn("matter-del") : "", onExtra: (act) => {
      if (act !== "matter-del") return;
      if (!confirm(`Excluir a matéria “${m.name}” e seus ${bibTopicsOf(m.id).length} tópicos? Dá para desfazer logo depois.`)) return;
      bibCloseDialog(); bibDeleteMatter(m.id);
    } });
}
function bibTopicDialog(id, matterId) {
  const t = id ? bibTopic(id) : null;
  bibOpenDialog(t ? "Editar tópico" : "Novo tópico",
    anpdField("Nome", `<input name="name" required maxlength="240" value="${bibEsc(t ? t.name : "")}" />`) +
    anpdField("Sessões estimadas (blocos de ~1h)", `<input name="sessions" type="number" min="0" max="100" value="${t ? t.sessions : 1}" />`) +
    anpdField("O que cai / como estudar", `<textarea name="focus" rows="3" maxlength="1200">${bibEsc(t ? t.focus : "")}</textarea>`) +
    anpdField("Status", `<select name="status">${anpdOptions(Object.entries(BIB_TOPIC_STATUS), t ? t.status : "nao_iniciado")}</select>`),
    (form) => {
      const name = anpdVal(form, "name").trim();
      if (!name) return false;
      bibSaveTopic({ id: t ? t.id : undefined, matterId: t ? t.matterId : matterId, name, sessions: bibNum(form, "sessions"), focus: anpdVal(form, "focus"), status: anpdVal(form, "status") });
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
    anpdField("Tipo", `<select name="type">${anpdOptions(Object.entries(BIB_SOURCE_TYPES), s ? s.type : "artigos")}</select>`) +
    anpdField("Nome", `<input name="name" required maxlength="300" value="${bibEsc(s ? s.name : "")}" placeholder="Ex.: LGPD (Lei 13.709/2018)" />`) +
    anpdField("Dispositivos / trechos", `<input name="provisions" maxlength="300" value="${bibEsc(s ? s.provisions : "")}" placeholder="Ex.: arts. 7º e 11" />`) +
    anpdField("Link", `<input name="url" type="url" maxlength="600" value="${bibEsc(s ? s.url : "")}" placeholder="https://…" />`, "Prefira fonte oficial. Se não tiver certeza, deixe vazio e marque “a verificar”.") +
    anpdField("Observação", `<textarea name="note" rows="2" maxlength="600">${bibEsc(s ? s.note : "")}</textarea>`) +
    `<label class="bib-check"><input type="checkbox" name="verify" ${s && s.verify ? "checked" : ""}/> A verificar (conferir antes de confiar)</label>`,
    (form) => {
      const name = anpdVal(form, "name").trim();
      if (!name) return false;
      bibSaveSource(topicId, { id: s ? s.id : undefined, type: anpdVal(form, "type"), name, provisions: anpdVal(form, "provisions"), url: anpdVal(form, "url").trim(), note: anpdVal(form, "note"), verify: form.elements.verify.checked });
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
    `<div class="an-grid2">${anpdField("Dia", `<input name="date" type="date" required value="${bibEsc(b ? b.date : p.date || today())}" />`)}${anpdField("Horário", `<input name="time" type="time" value="${bibEsc(b ? b.time : "19:00")}" />`)}</div>
    <div class="an-grid2">${anpdField("Duração (min)", `<input name="duration" type="number" min="5" max="600" step="5" value="${b ? b.duration : 60}" />`)}${anpdField("Tipo", `<select name="type">${anpdOptions(Object.entries(BIB_BLOCK_TYPES), b ? b.type : "teoria")}</select>`)}</div>` +
    anpdField("Disciplina", `<select name="disciplineId" data-bib-disc-change>${bibDiscOptions(disciplineId, true)}</select>`) +
    anpdField("Tópico da biblioteca", `<select name="topicId">${bibTopicOptions(disciplineId, topicId)}</select>`, "Ao criar, sugerimos o próximo tópico ainda não estudado.") +
    anpdField("Ou texto livre", `<input name="freeText" maxlength="240" value="${bibEsc(b ? b.freeText : "")}" placeholder="Ex.: Crase – exercícios" />`) +
    (b ? anpdField("Status", `<select name="status">${anpdOptions(Object.entries(BIB_BLOCK_STATUS), b.status)}</select>`) : "") +
    anpdField("Observações", `<textarea name="note" rows="2" maxlength="1200">${bibEsc(b ? b.note : "")}</textarea>`),
    (form) => {
      const date = anpdVal(form, "date");
      if (!date) return false;
      const tId = anpdVal(form, "topicId");
      const t = tId && bibTopic(tId);
      const data = { id: b ? b.id : undefined, date, time: anpdVal(form, "time"), duration: bibNum(form, "duration") || 60, type: anpdVal(form, "type"),
        topicId: tId, disciplineId: t ? (bibDisciplineOfTopic(t) || {}).id || anpdVal(form, "disciplineId") : anpdVal(form, "disciplineId"),
        freeText: anpdVal(form, "freeText"), note: anpdVal(form, "note") };
      if (form.elements.status) data.status = anpdVal(form, "status");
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
    (form) => { const text = anpdVal(form, "freeText").trim(); if (!text) return false; bibSaveBlock({ id: b.id, topicId: "", freeText: text }); },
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
    `<div class="an-grid2">${anpdField("Tempo (min)", `<input name="minutes" type="number" min="0" max="1440" value="${b.duration}" />`)}${anpdField("Questões feitas", `<input name="questions" type="number" min="0" value="0" />`)}</div>
     ${anpdField("Acertos", `<input name="correct" type="number" min="0" value="0" />`)}` +
    (t ? anpdField("Status do tópico", `<select name="topicStatus">${anpdOptions(Object.entries(BIB_TOPIC_STATUS), suggested)}</select>`, "Ao concluir, as revisões (1, 7, 15, 30 e 60 dias) são agendadas no tópico.") : "") +
    anpdField("Anotações", `<textarea name="note" rows="3" maxlength="2000"></textarea>`),
    (form) => {
      bibCompleteBlock(b.id, { minutes: bibNum(form, "minutes"), questions: bibNum(form, "questions"), correct: bibNum(form, "correct"), note: anpdVal(form, "note"), topicStatus: form.elements.topicStatus ? anpdVal(form, "topicStatus") : "" });
      showToast("Bloco concluído e registro criado.");
    }, { submit: "Concluir" });
}

function bibLogDialog(id) {
  const l = id ? bibState.logs.find((x) => x.id === id) : null;
  const disciplineId = l ? l.disciplineId : (bibActiveDisciplines()[0] || {}).id || "";
  bibOpenDialog(l ? "Editar registro" : "Registro avulso",
    `<div class="an-grid2">${anpdField("Dia", `<input name="date" type="date" required value="${bibEsc(l ? l.date : today())}" />`)}${anpdField("Tempo (min)", `<input name="minutes" type="number" min="0" max="1440" value="${l ? l.minutes : 60}" />`)}</div>` +
    anpdField("Disciplina", `<select name="disciplineId" data-bib-disc-change>${bibDiscOptions(disciplineId, true)}</select>`) +
    anpdField("Tópico", `<select name="topicId">${bibTopicOptions(disciplineId, l ? l.topicId : "")}</select>`) +
    anpdField("Ou texto livre", `<input name="freeText" maxlength="240" value="${bibEsc(l ? l.freeText : "")}" />`) +
    `<div class="an-grid2">${anpdField("Questões feitas", `<input name="questions" type="number" min="0" value="${l ? l.questions : 0}" />`)}${anpdField("Acertos", `<input name="correct" type="number" min="0" value="${l ? l.correct : 0}" />`)}</div>` +
    anpdField("Anotações", `<textarea name="note" rows="3" maxlength="2000">${bibEsc(l ? l.note : "")}</textarea>`),
    (form) => {
      const tId = anpdVal(form, "topicId");
      const t = tId && bibTopic(tId);
      bibSaveLog({ id: l ? l.id : undefined, date: anpdVal(form, "date") || today(), minutes: bibNum(form, "minutes"), topicId: tId, freeText: anpdVal(form, "freeText"),
        disciplineId: t ? (bibDisciplineOfTopic(t) || {}).id || "" : anpdVal(form, "disciplineId"), questions: bibNum(form, "questions"), correct: bibNum(form, "correct"), note: anpdVal(form, "note") });
      if (t && !l) { t.lastStudied = anpdVal(form, "date") || today(); if (t.status === "nao_iniciado") t.status = "em_estudo"; saveBib(); }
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
    anpdField("Dia da semana", `<select name="day">${anpdOptions(BIB_WEEKDAYS.slice(1).concat(["dom"]).map((d) => [d, BIB_WEEKDAY_NAMES[d]]), x ? x.day : "seg")}</select>`) +
    `<div class="an-grid2">${anpdField("Horário", `<input name="time" type="time" value="${bibEsc(x ? x.time : "19:00")}" />`)}${anpdField("Duração (min)", `<input name="duration" type="number" min="5" max="600" step="5" value="${x ? x.duration : 60}" />`)}</div>` +
    anpdField("Disciplina", `<select name="disciplineId">${bibDiscOptions(x ? x.disciplineId : "", true)}</select>`) +
    anpdField("Tipo", `<select name="type">${anpdOptions(Object.entries(BIB_BLOCK_TYPES), x ? x.type : "teoria")}</select>`) +
    anpdField("Tópico", `<select name="topic">${anpdOptions([["proximo", "Próximo não estudado da disciplina"], ["livre", "Livre (escolho depois)"], ["semana", "Questões dos tópicos da semana"], ["revisoes", "Revisões pendentes"]], x ? x.topic : "proximo")}</select>`),
    (form) => {
      const data = { day: anpdVal(form, "day"), time: anpdVal(form, "time") || "19:00", duration: bibNum(form, "duration") || 60, disciplineId: anpdVal(form, "disciplineId"), type: anpdVal(form, "type"), topic: anpdVal(form, "topic") };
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
// ==================== Estudos · Cronograma · edital oficial ====================
// Quando o edital de uma prova do cronograma sair, ele é analisado em Provas ›
// Editais (como qualquer edital) e, em Cronograma › Editar, troca o simulado
// sem perder o que já foi feito:
// - tema do oficial parecido com um do simulado: o assunto continua o mesmo,
//   com leitura, questões e revisões. O tema do oficial guarda em `aka` o
//   título do assunto, para o cronograma reconhecer os dois nomes;
// - tema novo: vira assunto e entra na fila;
// - tema que saiu: o assunto pendente sai (ou passa para a outra prova, se
//   cair nela); o já começado ou concluído fica.
// No fim, a fila dos temas pendentes é refeita com as prioridades do oficial.
let scheduleSwap = null; // { planId, editalId } com a troca aberta em Editar

const EDITAL_MATCH_MIN = 0.5;
const EDITAL_STOPWORDS = new Set("das dos para com sem por pela pelo nas nos uma que art arts lei leis sobre entre suas seus".split(" "));

function editalWords(title) {
  return new Set(normalizeSearchText(title).split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !EDITAL_STOPWORDS.has(w))
    .map((w) => (w.length > 4 ? w.replace(/s$/, "") : w)));
}
// Parecença de dois temas (0 a 1): palavras em comum, com um empurrão quando
// são da mesma matéria.
function editalTopicSimilarity(a, b) {
  if (normalizeSearchText(a.title) === normalizeSearchText(b.title)) return 1;
  const x = editalWords(a.title), y = editalWords(b.title);
  if (!x.size || !y.size) return 0;
  let common = 0;
  x.forEach((w) => { if (y.has(w)) common++; });
  const sameSubject = normalizeSearchText(a.subject) === normalizeSearchText(b.subject);
  return Math.min(1, (2 * common) / (x.size + y.size) + (sameSubject ? 0.15 : 0));
}
// Casa os temas, um para um, do par mais parecido para o menos.
function editalMatchTopics(oldTopics, newTopics) {
  const pairs = [];
  oldTopics.forEach((o, i) => newTopics.forEach((n, j) => {
    const score = editalTopicSimilarity(o, n);
    if (score >= EDITAL_MATCH_MIN) pairs.push({ i, j, score });
  }));
  pairs.sort((a, b) => b.score - a.score || a.i - b.i || a.j - b.j);
  const usedOld = new Set(), usedNew = new Set(), out = new Map();
  pairs.forEach(({ i, j }) => {
    if (usedOld.has(i) || usedNew.has(j)) return;
    usedOld.add(i); usedNew.add(j);
    out.set(j, i);
  });
  return out; // índice no oficial -> índice no simulado
}

// Editais que podem entrar no lugar: os analisados que nenhuma prova do
// cronograma usa.
function scheduleSwapCandidates(sched = studiesState.schedule) {
  const used = new Set(sched.tracks.map((t) => t.editalId));
  return studiesState.editalHistory.filter((h) => !used.has(h.id) && h.topics.length);
}

// O que a troca faria, sem mudar nada.
function scheduleSwapPlan(planId, editalId, sched = studiesState.schedule) {
  const track = sched && sched.tracks.find((t) => t.planId === planId);
  const official = studiesState.editalHistory.find((h) => h.id === editalId);
  const current = track && mixEditalOf(track);
  if (!track || !official || !current) return null;
  const key = (t) => normalizeSearchText(t.aka || t.title);
  const tasks = mixScheduleTasks(sched);
  const taskOf = (topic) => tasks.find((t) => normalizeSearchText(t.title) === key(topic)) || null;
  const matches = editalMatchTopics(current.topics, official.topics);
  const same = [], added = [];
  official.topics.forEach((topic, j) => {
    if (matches.has(j)) {
      const old = current.topics[matches.get(j)];
      same.push({ topic, old, task: taskOf(old) });
    } else {
      added.push({ topic, task: tasks.find((t) => normalizeSearchText(t.title) === normalizeSearchText(topic.title)) || null });
    }
  });
  const matchedOld = new Set(matches.values());
  const others = mixTracks(sched).filter((t) => t.planId !== planId);
  const removed = current.topics.filter((_, i) => !matchedOld.has(i)).map((old) => {
    const task = taskOf(old);
    const other = others.find((t) => mixTitleSet(t).has(key(old))) || null;
    const started = Boolean(task && (task.done || flowStarted(task)));
    return { old, task, other, keep: !task || started || Boolean(other) || task.planId !== planId };
  });
  return { track, official, current, same, added, removed };
}

function applyScheduleSwap(planId, editalId) {
  const sched = studiesState.schedule;
  const plan = scheduleSwapPlan(planId, editalId, sched);
  if (!plan) return null;
  const { track, official } = plan;
  // Temas iguais: o oficial passa a reconhecer o nome do assunto.
  plan.same.forEach(({ topic, old }) => {
    const name = old.aka || old.title;
    if (normalizeSearchText(name) !== normalizeSearchText(topic.title)) topic.aka = name;
    topic.added = true;
  });
  // Temas novos: viram assuntos pendentes (a fila os põe no lugar).
  let created = 0;
  plan.added.forEach(({ topic, task }) => {
    topic.added = true;
    if (task) return;
    studiesState.tasks.push({
      id: makeId(), title: topic.title, subject: ensureStudySubject(topic.subject), date: today(), done: false,
      createdAt: Date.now(), planId, reviewTopicId: "", stages: editalTopicStages(topic.title)
    });
    created++;
  });
  // Temas que saíram: o pendente sai ou passa para a outra prova.
  let dropped = 0;
  const drop = new Set();
  plan.removed.forEach(({ task, other, keep }) => {
    if (!task || task.planId !== planId) return;
    if (other && !task.done) task.planId = other.planId;
    else if (!keep) { drop.add(task.id); dropped++; }
  });
  studiesState.tasks = studiesState.tasks.filter((t) => !drop.has(t.id));
  // A prova, o plano e o cronograma passam a usar o oficial.
  track.editalId = official.id;
  const exam = studyLibState.exams.find((e) => e.id === track.examId);
  if (exam) exam.editalId = official.id;
  (studiesState.studyPlans || []).forEach((p) => { if (p.id === planId) p.editalId = official.id; });
  saveStudyLib();
  mixRequeue(sched); // refaz a fila com as prioridades do oficial e salva
  return { kept: plan.same.length, created, dropped };
}

function scheduleSwapHtml() {
  if (!scheduleSwap) return "";
  const sched = studiesState.schedule;
  const track = sched.tracks.find((t) => t.planId === scheduleSwap.planId);
  if (!track) return "";
  const candidates = scheduleSwapCandidates(sched);
  const head = `<div class="cr-edit-head"><strong>Edital oficial · ${escapeHtml(track.short)}</strong><small>troca o simulado sem perder o que foi feito</small></div>`;
  const cancel = `<button type="button" class="exam-link" data-cr-swap-cancel>Cancelar</button>`;
  if (!candidates.length) {
    return `<section class="cr-edit-track cr-swap">${head}
      <p class="cr-note">Primeiro analise o edital oficial em Provas › Editais (anexe o PDF ou cole o texto). Depois volte aqui para trocar.</p>
      <div class="cr-links"><button type="button" class="hj-btn primary" data-cr-edital>Analisar o edital oficial</button>${cancel}</div>
    </section>`;
  }
  const label = (h) => [h.short || h.examName || "Edital", h.banca, formatShortDateBR(toIsoDate(new Date(h.analyzedAt))), plural(h.topics.length, "tema", "temas")].filter(Boolean).join(" · ");
  const select = `<label class="cr-swap-pick">Edital oficial analisado
      <select data-cr-swap-select><option value="">Escolha…</option>${candidates.map((h) => `<option value="${escapeHtml(h.id)}"${h.id === scheduleSwap.editalId ? " selected" : ""}>${escapeHtml(label(h))}</option>`).join("")}</select>
    </label>`;
  const plan = scheduleSwap.editalId ? scheduleSwapPlan(track.planId, scheduleSwap.editalId, sched) : null;
  if (!plan) return `<section class="cr-edit-track cr-swap">${head}${select}<div class="cr-links">${cancel}</div></section>`;
  const renamed = plan.same.filter(({ topic, old }) => normalizeSearchText(topic.title) !== normalizeSearchText(old.aka || old.title));
  const goes = plan.removed.filter((r) => r.task && r.task.planId === track.planId && !r.keep);
  const moves = plan.removed.filter((r) => r.task && r.task.planId === track.planId && r.other && !r.task.done);
  const stays = plan.removed.filter((r) => r.task && r.task.planId === track.planId && r.keep && !r.other);
  const list = (items, fn) => `<ul class="cr-swap-list">${items.map((x) => `<li>${fn(x)}</li>`).join("")}</ul>`;
  const part = (title, items, fn, open = false) => items.length ? `<details${open ? " open" : ""}><summary>${title}</summary>${list(items, fn)}</details>` : "";
  return `<section class="cr-edit-track cr-swap">${head}${select}
    <ul class="cr-swap-sum">
      <li><b>${plan.same.length}</b> ${plan.same.length === 1 ? "tema continua" : "temas continuam"} com o que você já fez${renamed.length ? ` (${renamed.length} com outro nome no oficial)` : ""}</li>
      <li><b>${plan.added.length}</b> ${plan.added.length === 1 ? "tema novo entra" : "temas novos entram"} na fila</li>
      <li><b>${goes.length}</b> ${goes.length === 1 ? "tema pendente sai" : "temas pendentes saem"}${moves.length ? `; ${moves.length} ${moves.length === 1 ? "passa" : "passam"} para a outra prova` : ""}${stays.length ? `; ${stays.length} já ${stays.length === 1 ? "começado fica" : "começados ficam"}` : ""}</li>
    </ul>
    ${part("Temas novos", plan.added, ({ topic }) => `${escapeHtml(topic.title)} <small>${escapeHtml(topic.subject)} · ${escapeHtml(topic.priority)}</small>`, true)}
    ${part("Com outro nome no oficial", renamed, ({ topic, old }) => `${escapeHtml(old.aka || old.title)} <small>→ ${escapeHtml(topic.title)}</small>`)}
    ${part("Saem do cronograma", goes, ({ old }) => escapeHtml(old.aka || old.title))}
    ${part("Saíram do edital, mas ficam", [...moves, ...stays], (r) => `${escapeHtml(r.old.aka || r.old.title)} <small>${r.other && !r.task.done ? "passa para " + escapeHtml(r.other.short) : "já começado"}</small>`)}
    <p class="cr-note">A fila dos temas pendentes é refeita com as prioridades do oficial. Ajuste a data da prova em Provas, se mudou.</p>
    <div class="cr-links"><button type="button" class="hj-btn primary" data-cr-swap-apply>Trocar pelo oficial</button>${cancel}</div>
  </section>`;
}
// ==================== Estudos · Cronograma mesclado ====================
// Cronograma de 3 horas por dia para provas sem edital publicado (AGU e
// ANPD, com editais simulados), na ordem de probabilidade de o edital sair
// primeiro. Os temas dos editais viram uma fila só: o tema que cai nas duas
// provas entra uma vez e conta para as duas. A fila alterna as provas (um
// tema de cada, o comum valendo pelas duas); dentro de cada prova vem antes
// a maior nota: o peso da prova (1ª mais provável = 2, 2ª = 1) vezes a
// prioridade do tema nela (alta 3, média 2, baixa 1). Um tema novo por dia
// de segunda a sábado, alternando as matérias, até a reta final de cada
// prova. Fica em studiesState.schedule com mode "mix"; a ordem das
// provas em tracks é a ordem de probabilidade. O tema pertence ao plano da
// prova mais provável que o tem (planId); as outras aparecem como "também".
const SCHEDULE_MIX_PACKS = [
  { packId: "pack-agu-2026-simulado", key: "ag" },
  { packId: "pack-anpd-2027-simulado", key: "an" }
];
const SCHEDULE_MIX_PRIORITY = { alta: 3, media: 2, baixa: 1 };

function isMixSchedule(sched = studiesState.schedule) {
  return Boolean(sched && sched.mode === "mix");
}
// Provas na ordem de probabilidade, com a data atual de cada uma.
function mixTracks(sched = studiesState.schedule) {
  return sched.tracks.map((t) => ({ ...t, date: scheduleExamDate(t) }));
}
function mixTrackWeight(index, count) {
  return count - index;
}
function mixEditalOf(track) {
  return studiesState.editalHistory.find((h) => h.id === track.editalId) || null;
}
function mixTitleSet(track) {
  const edital = mixEditalOf(track);
  return new Set(edital ? edital.topics.flatMap((t) => [normalizeSearchText(t.title), ...(t.aka ? [normalizeSearchText(t.aka)] : [])]) : []);
}

// ---- Fila mesclada ----
function mixMergedTopics(tracks, editais) {
  const merged = new Map();
  tracks.forEach((track, rank) => {
    const weight = mixTrackWeight(rank, tracks.length);
    editais.get(track.editalId).topics.forEach((topic, index) => {
      // Tema com outro nome no edital oficial conta pelo nome do assunto (aka).
      const key = normalizeSearchText(topic.aka || topic.title);
      const item = merged.get(key) || { title: topic.aka || topic.title, subject: topic.subject, ranks: [], score: 0, firstRank: rank, index };
      item.ranks.push(rank);
      item.score += weight * (SCHEDULE_MIX_PRIORITY[topic.priority] || 1);
      merged.set(key, item);
    });
  });
  return [...merged.values()];
}
// Provas equilibradas: a vez é da prova com menos temas na fila até ali (no
// empate, a mais provável); o tema comum conta para as duas. Da prova da vez
// vem o de maior nota, evitando repetir a matéria do dia anterior.
function mixOrderTopics(list) {
  const rest = list.slice().sort((a, b) => b.score - a.score || a.firstRank - b.firstRank || a.index - b.index);
  const ranks = [...new Set(rest.flatMap((t) => t.ranks))].sort((a, b) => a - b);
  const count = new Map(ranks.map((r) => [r, 0]));
  const out = [];
  while (rest.length) {
    const last = out.length ? out[out.length - 1].subject : "";
    const open = ranks.filter((r) => rest.some((t) => t.ranks.includes(r)));
    const turn = open.reduce((best, r) => (count.get(r) < count.get(best) ? r : best), open[0]);
    const mine = rest.filter((t) => t.ranks.includes(turn));
    const pick = mine.slice(0, 4).find((t) => t.subject !== last) || mine[0];
    rest.splice(rest.indexOf(pick), 1);
    pick.ranks.forEach((r) => count.set(r, count.get(r) + 1));
    out.push(pick);
  }
  return out;
}

// ---- Fases: base mesclada até a reta final de cada prova ----
function mixSchedulePhases(sched = studiesState.schedule) {
  const tracks = mixTracks(sched).sort((a, b) => a.date.localeCompare(b.date));
  const list = [];
  let cursor = sched.start;
  tracks.forEach((track) => {
    const finalStart = addDaysIso(track.date, -SCHEDULE_FINAL_DAYS);
    if (cursor < finalStart) list.push({ key: "mix", start: cursor, end: addDaysIso(finalStart, -1), main: track });
    list.push({ key: "final", start: finalStart < cursor ? cursor : finalStart, end: addDaysIso(track.date, -1), main: track });
    list.push({ key: "exam", start: track.date, end: track.date, main: track });
    cursor = cursor > track.date ? cursor : addDaysIso(track.date, 1);
  });
  return list.filter((p) => p.start <= p.end);
}
// Dias de tema novo (segunda a sábado nas fases de base) a partir de `from`.
function mixBaseDays(sched, from) {
  return mixSchedulePhases(sched).filter((p) => p.key === "mix")
    .flatMap((p) => scheduleStudyDays(p.start, p.end, from));
}
// Um tema por dia desde o primeiro dia; se não couber, mais de um por dia.
function mixAssignFront(count, days) {
  if (!days.length) return Array(count).fill("");
  return count <= days.length ? days.slice(0, count) : studyPlanSpread(count, days);
}
function mixSkillDates(topics, days) {
  const used = {};
  return topics.map((t) => {
    const wd = SCHEDULE_SKILL_WEEKDAY[t.subject];
    const mine = days.filter((d) => dateOfIsoSafe(d).getDay() === wd);
    const n = used[t.subject] || 0;
    used[t.subject] = n + 1;
    return mine.length ? mine[Math.min(n * 2, mine.length - 1)] : "";
  });
}

function createMixSchedule() {
  if (studiesState.schedule) throw new Error("O cronograma já existe. Desfaça o atual para montar de novo.");
  const editais = new Map();
  const tracks = SCHEDULE_MIX_PACKS.map(({ packId, key }) => {
    const pack = EDITAL_PACKS.find((p) => p.id === packId);
    addEditalPack(packId);
    const edital = studiesState.editalHistory.find((h) => h.id === packId);
    const exam = studyLibState.exams.find((e) => e.editalId === packId);
    if (!pack || !edital || !exam) throw new Error("Não achei o edital " + ((pack && pack.short) || packId) + ".");
    if (!exam.date || exam.date <= today()) throw new Error(`A prova ${pack.short} está sem data ou já passou: ajuste a data em Provas.`);
    editais.set(edital.id, edital);
    return { planId: makeId(), examId: exam.id, editalId: edital.id, short: pack.short, examDate: exam.date, key };
  });
  saveStudyLib();
  const sched = { id: makeId(), createdAt: Date.now(), start: today(), mode: "mix", stageDates: 1, doneSync: 1, flow: 1, flowFix: 1, balance: 1, tracks, done: {} };
  tracks.forEach((track) => {
    for (let old = studyPlanFor(track.examId); old; old = studyPlanFor(track.examId)) removeStudyPlan(old);
    studiesState.studyPlans = [...(studiesState.studyPlans || []), { id: track.planId, examId: track.examId, editalId: track.editalId, scheduleId: sched.id, weekdays: [0, 1, 2, 3, 4, 5, 6], reserve: true, includeLow: true, createdAt: Date.now() }];
  });
  const merged = mixMergedTopics(tracks, editais);
  const content = mixOrderTopics(merged.filter((t) => !scheduleIsSkill(t)));
  const skills = merged.filter(scheduleIsSkill).sort((a, b) => a.firstRank - b.firstRank || a.index - b.index);
  const days = mixBaseDays(sched, sched.start);
  const dates = new Map();
  mixAssignFront(content.length, days).forEach((d, i) => dates.set(content[i], d));
  mixSkillDates(skills, days).forEach((d, i) => dates.set(skills[i], d));

  let total = 0, dated = 0;
  [...content, ...skills].forEach((topic) => {
    const date = dates.get(topic) || "";
    const planId = tracks[topic.ranks[0]].planId;
    const subjectId = ensureStudySubject(topic.subject);
    const same = (t) => normalizeSearchText(t.title) === normalizeSearchText(topic.title);
    if (studiesState.tasks.some((t) => t.done && same(t))) return;
    total++;
    if (date) dated++;
    const existing = studiesState.tasks.find((t) => !t.done && same(t));
    if (existing) {
      existing.date = date || existing.date;
      existing.planId = planId;
      return;
    }
    studiesState.tasks.push({
      id: makeId(), title: topic.title, subject: subjectId, date, done: false, createdAt: Date.now(),
      planId, reviewTopicId: "", stages: editalTopicStages(topic.title)
    });
  });
  editais.forEach((edital) => edital.topics.forEach((t) => { t.added = true; }));
  studiesState.schedule = sched;
  flowSync(sched);
  setActiveEdital(studiesState.editalActiveId);
  saveStudies();
  return { total, dated };
}

// Troca o cronograma antigo (Transpetro + ANPD) pelo mesclado sem perder o
// que já foi começado: assuntos pendentes com o mesmo tema são reaproveitados;
// os que não entram no novo saem, menos os que já têm algum item marcado.
function switchToMixSchedule() {
  const old = studiesState.schedule;
  const ids = new Set(old ? old.tracks.map((t) => t.planId) : []);
  const leftovers = studiesState.tasks.filter((t) => ids.has(t.planId) && !t.done);
  leftovers.forEach((t) => { t.planId = ""; });
  studiesState.studyPlans = (studiesState.studyPlans || []).filter((p) => !ids.has(p.id));
  studiesState.schedule = null;
  const result = createMixSchedule();
  const drop = new Set(leftovers.filter((t) => !t.planId && !studyTaskStarted(t)).map((t) => t.id));
  leftovers.forEach((t) => { if (!t.planId && !drop.has(t.id)) t.date = ""; });
  studiesState.tasks = studiesState.tasks.filter((t) => !drop.has(t.id));
  saveStudies();
  return result;
}

// ---- Tarefas do cronograma ----
function mixScheduleTasks(sched = studiesState.schedule) {
  const ids = new Set(sched.tracks.map((t) => t.planId));
  return studiesState.tasks.filter((t) => ids.has(t.planId))
    .sort((x, y) => (x.date || "9999").localeCompare(y.date || "9999") || x.createdAt - y.createdAt);
}
function mixContentTasks(sched = studiesState.schedule) {
  return mixScheduleTasks(sched).filter((t) => t.date && !scheduleIsSkill({ subject: studiesSubjectName(t.subject) }));
}
function mixTrackOfTask(task, sched = studiesState.schedule) {
  return mixTracks(sched).find((t) => t.planId === task.planId) || null;
}
// Todos os assuntos do cronograma que caem numa prova (para o progresso dela).
function mixTasksOfTrack(track, sched = studiesState.schedule) {
  const titles = mixTitleSet(track);
  return mixScheduleTasks(sched).filter((t) => titles.has(normalizeSearchText(t.title)));
}
// Prova em foco num dia: a mais provável que ainda não aconteceu.
function mixFocusOn(iso, sched = studiesState.schedule) {
  const list = mixTracks(sched);
  return list.find((t) => t.date >= iso) || list[list.length - 1];
}

// ---- Blocos do dia ----
// O bloco leva o nome da prova mais provável do tema que ainda não passou.
function mixTaskBlock(task, kind, title, sub, iso = today()) {
  const key = normalizeSearchText(task.title);
  const live = mixTracks().filter((t) => t.date >= iso && (t.planId === task.planId || mixTitleSet(t).has(key)));
  const track = live[0] || mixTrackOfTask(task);
  const also = live.slice(1).map((t) => t.short);
  return scheduleBlock(track, kind, title, sub + (also.length ? " · também " + also.join(", ") : ""), task);
}
// Treino de uma matéria (português, inglês, discursiva) das provas que ainda
// não aconteceram.
function mixSkillBlock(iso, subject, text) {
  const live = new Set(mixTracks().filter((t) => t.date >= iso).map((t) => normalizeSearchText(t.short)));
  const alive = (task) => [mixTrackOfTask(task), ...mixTracks().filter((t) => mixTitleSet(t).has(normalizeSearchText(task.title)))]
    .some((t) => t && live.has(normalizeSearchText(t.short)));
  const list = mixScheduleTasks().filter((t) => studiesSubjectName(t.subject) === subject && t.date && t.date <= iso && alive(t));
  const task = list.filter((t) => !t.done)[0] || list[list.length - 1] || null;
  if (task) return mixTaskBlock(task, "skill", text, task.title, iso);
  return null;
}
// A fila se acerta com o dia de hoje sempre que o cronograma aparece.
// Cronograma de antes das provas equilibradas (v138): a fila é refeita uma
// vez, alternando as provas, a partir do próximo dia (hoje fica como está).
function mixEnsureStageDates() {
  const sched = studiesState.schedule;
  if (!isMixSchedule(sched)) return;
  if (!sched.balance) {
    sched.balance = 1;
    sched.hold = today();
    mixRequeue(sched, { keepToday: true });
    return;
  }
  if (flowSync(sched)) saveStudies();
}
// Leitura marcada agora num tema da fila com data à frente: o tema passa
// para hoje (as questões dele entram logo depois).
function flowMarkStudied(task) {
  const sched = studiesState.schedule;
  if (!isMixSchedule(sched) || task.done || !flowCovered(task, "conhecimento") || !flowTasks(sched).includes(task)) return;
  if (!task.date || task.date > today()) task.date = today();
}
function mixStageDay(task, stage) {
  const items = task.stages[stage] || [];
  const dated = items.find((i) => i.date);
  return stage === "conhecimento" || !dated ? (stage === "conhecimento" ? task.date : "") : dated.date;
}
function mixStageBlock(task, stage, iso) {
  const block = mixTaskBlock(task, "stage-" + stage, task.title, `${FLOW_STAGE_TEXT[stage]} · ${scheduleTaskSubject(task)}`, iso);
  block.stage = stage;
  return block;
}
// Bloco feito no dia: marcado à mão, com algum item da etapa concluído ou,
// no bloco "Revisões do dia", com as revisões do dia todas feitas no Hoje.
function scheduleBlockDone(block, iso, n) {
  if (block.movedTo) return false;
  if (block.movedFrom) return Boolean((scheduleMoveOf(block) || {}).done);
  // Bloco de etapa vale pelas atividades (o número dele no dia pode mudar).
  if (block.stage && block.taskId) {
    const task = studiesState.tasks.find((t) => t.id === block.taskId);
    return Boolean(task && (task.done || (task.stages[block.stage] || []).some((i) => i.done)));
  }
  if (scheduleDoneOn(iso).includes(n)) return true;
  if (block.kind === "review" && !block.taskId) {
    return !reviewEntries((r) => !r.done && r.dueDate <= iso).length && reviewEntries((r) => reviewDoneOn(r, iso)).length > 0;
  }
  return false;
}

function mixDayBlocks(iso, sched = studiesState.schedule) {
  const phase = schedulePhaseOn(iso, sched);
  if (!phase || phase.key === "exam") return [];
  if (phase.key === "final") return scheduleFinalBlocks(phase, iso);
  const focus = mixFocusOn(iso, sched);
  const board = (studyLibState.exams.find((e) => e.id === focus.examId) || {}).board || "";
  const style = board ? "estilo " + board.replace(/\s*\(simulado\)/i, "") : focus.short;
  const wd = dateOfIsoSafe(iso).getDay();
  const k = Math.round((dateOfIsoSafe(iso) - dateOfIsoSafe(sched.start)) / 86400000);
  if (wd === 0) {
    // Domingo: o caderno de erros entra toda semana; o treino alterna
    // discursiva com português/inglês.
    const week = Math.floor(k / 7);
    const lang = week % 4 === 1 ? mixSkillBlock(iso, "Língua Inglesa", "Inglês: 1 texto técnico e as questões") : mixSkillBlock(iso, "Língua Portuguesa", "Português: 1 texto e as questões");
    const disc = mixSkillBlock(iso, "Discursiva", "Discursiva: 1 peça, parecer ou caso prático");
    return [
      scheduleBlock(null, "week", "Revisão da semana", "Revisões atrasadas e questões dos temas da semana"),
      scheduleBlock(null, "week", "Caderno de erros", "Releia as questões que errou na semana e anote o porquê de cada erro"),
      (week % 2 ? lang || disc : disc || lang) || scheduleBlock(focus, "mixed", "Questões mistas da semana", style)
    ];
  }
  // Leitura e questões do tema do dia, depois as revisões.
  const blocks = flowStageBlocks(iso, sched);
  const edital = mixEditalOf(focus);
  const subjects = edital ? [...new Set(edital.topics.filter((t) => t.priority === "alta" && !scheduleIsSkill(t)).map((t) => t.subject))] : [];
  const due = reviewEntries((r) => !r.done && r.dueDate <= iso).length;
  const reviews = due ? plural(due, "revisão para hoje", "revisões para hoje") : "sem revisão vencida";
  // O bloco que sobra é sempre o das revisões do dia; no fim da fila, os
  // blocos vagos viram questões.
  const backups = [
    scheduleBlock(null, "review", "Revisões do dia", reviews),
    scheduleBlock(focus, "practice", "Questões de " + (subjects.length ? subjects[k % subjects.length] : "matérias 🔥"), "revisão por matéria · " + style)
  ];
  if (blocks.length >= 3) return [...blocks, backups[0]];
  while (blocks.length < 3) blocks.push(null);
  return blocks.map((b) => b || backups.shift() || scheduleBlock(focus, "mixed", "Questões da banca", style));
}

// ---- Fila contínua (v132) ----
// O cronograma não marca mais um dia fixo para cada tema: os temas são uma
// fila, um por dia de estudo. No dia do tema, leitura ou videoaula (etapa
// Conhecimento) e logo depois as questões dele (Solidificação); feitas as
// questões, o tema entra no ciclo de revisões. O terceiro bloco do dia é o
// das revisões. A etapa Reconhecimento (resumo/flashcards) não é usada aqui.
// O que não foi feito vai para o dia de estudo seguinte e soma com o tema
// novo dele: a fila não atrasa. As datas continuam nos mesmos campos
// (task.date e item.date), recalculadas por flowSync sempre que o
// cronograma aparece.
const FLOW_STAGE_TEXT = { conhecimento: "Leitura ou videoaula", reconhecimento: "Resumo", solidificacao: "Questões do tema" };

function scheduleStageText(stage) {
  return FLOW_STAGE_TEXT[stage] || "";
}
function flowTasks(sched = studiesState.schedule) {
  return mixScheduleTasks(sched).filter((t) => !scheduleIsSkill({ subject: studiesSubjectName(t.subject) }));
}
function flowCovered(task, stage) {
  return (task.stages[stage] || []).some((i) => i.done);
}
function flowStarted(task) {
  return STUDY_STAGE_KEYS.some((k) => flowCovered(task, k));
}
function flowQueue(sched = studiesState.schedule) {
  return flowTasks(sched).filter((t) => !t.done && !flowStarted(t));
}

// Escolhe o tema novo de hoje; o resto da fila anda.
function flowPinToday(taskId) {
  const sched = studiesState.schedule;
  const task = flowQueue(sched).find((t) => t.id === taskId);
  if (!task) return null;
  sched.pin = { date: today(), taskId };
  flowSync(sched);
  saveStudies();
  return task;
}
function flowPinHtml() {
  const iso = today();
  const queue = flowQueue().sort((x, y) => (x.date || "9999").localeCompare(y.date || "9999") || x.createdAt - y.createdAt);
  const current = queue.find((t) => t.date === iso);
  const options = queue.filter((t) => t !== current).slice(0, 40);
  if (!options.length) return "";
  return `
    <details class="cr-pin">
      <summary>Estudar outro tema hoje</summary>
      <p class="cr-note">O tema escolhido entra hoje e o resto da fila anda um dia.</p>
      <div class="cr-move">
        <select data-cr-pin-select>${options.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.title)} · ${escapeHtml(scheduleTaskSubject(t))}</option>`).join("")}</select>
        <button type="button" class="hj-btn" data-cr-pin>Estudar hoje</button>
      </div>
    </details>`;
}

// Acerta os dias. Cada dia de estudo tem o seu tema novo, na ordem da fila.
// O que ficou de outros dias soma com ele no primeiro dia de estudo:
// - tema que nem começou: entra nesse dia e fica marcado em sched.carry
//   ({ date, ids }), para não tomar o lugar do tema novo dele;
// - tema começado: o que falta (leitura, questões) entra nesse dia, nunca
//   as questões antes da leitura.
// "Estudar outro tema hoje" (pin) troca o tema novo de hoje; o resto da fila anda.
// sched.hold = hoje: o dia de hoje fica como está (o que já tinha data hoje
// fica; nada novo entra), usado quando a fila muda no meio do dia.
function flowSync(sched = studiesState.schedule) {
  if (!isMixSchedule(sched)) return 0;
  const iso = today();
  let changed = 0;
  // Bloco marcado num dia que ainda não chegou não vale: os blocos desse dia mudam.
  Object.keys(sched.done).forEach((d) => { if (d > iso) { delete sched.done[d]; changed++; } });
  const days = mixBaseDays(sched, iso);
  if (!days.length) return changed;
  const first = days[0]; // hoje, se for dia de estudo; senão, o próximo
  const hold = sched.hold === iso && first === iso;
  const into = hold ? days[1] || first : first; // dia em que entra o que ficou
  const has = (t, k) => (t.stages[k] || []).length > 0;
  const setDay = (t, k, d) => {
    if (k === "conhecimento") { if (t.date !== d) { t.date = d; changed++; } return; }
    t.stages[k].forEach((i) => { if (!i.done && i.date !== d) { i.date = d; changed++; } });
  };
  const byDate = (x, y) => (x.date || "9999").localeCompare(y.date || "9999") || x.createdAt - y.createdAt;
  const tasks = flowTasks(sched);
  // Sem resumo/flashcards: a etapa Reconhecimento sai dos temas que ainda não a começaram.
  tasks.forEach((t) => {
    if (t.done || !has(t, "reconhecimento") || flowCovered(t, "reconhecimento")) return;
    t.stages.reconhecimento = [];
    changed++;
  });

  const pin = sched.pin && sched.pin.date === iso ? tasks.find((t) => t.id === sched.pin.taskId && !t.done && !flowStarted(t)) : null;
  // Temas que ficaram de dias anteriores sem começar: somam no primeiro dia.
  const carry = new Set(sched.carry && sched.carry.date === into ? sched.carry.ids : []);
  tasks.forEach((t) => { if (!t.done && !flowStarted(t) && t.date && t.date < iso && t !== pin) carry.add(t.id); });
  if (pin) carry.delete(pin.id);

  let firstTaken = Boolean(pin) || hold;
  tasks.forEach((t) => STUDY_STAGE_KEYS.forEach((k) => {
    if (!has(t, k) || !flowCovered(t, k)) return;
    // Leitura marcada com data à frente: foi feita antes, num dia que não
    // sabemos (quem marca hoje já fica com a data de hoje, em flowMarkStudied).
    if (k === "conhecimento" && !t.done && (!t.date || t.date > iso)) setDay(t, k, addDaysIso(iso, -1));
    if (k !== "conhecimento") t.stages[k].forEach((i) => { if (i.done && i.date > iso) { i.date = iso; changed++; } });
    // Leitura feita hoje de um tema que não veio de outro dia: é o tema de hoje.
    if (k === "conhecimento" && first === iso && t.date === iso && !carry.has(t.id)) firstTaken = true;
  }));
  if (pin) STUDY_STAGE_KEYS.forEach((k) => { if (has(pin, k)) setDay(pin, k, first); });

  // O que falta dos temas começados.
  const dayFrom = (min) => days.find((d) => d >= min) || days[days.length - 1];
  tasks.filter((t) => !t.done && flowStarted(t)).forEach((t) => {
    let after = "";
    STUDY_STAGE_KEYS.forEach((k) => {
      if (!has(t, k)) return;
      if (flowCovered(t, k)) { const d = mixStageDay(t, k); if (d > after) after = d; return; }
      let d = dayFrom(after > iso ? after : iso);
      if (hold && d === iso && mixStageDay(t, k) !== iso) d = dayFrom(addDaysIso(iso, 1));
      setDay(t, k, d);
      after = d;
    });
  });

  tasks.filter((t) => carry.has(t.id) && !t.done && !flowStarted(t))
    .forEach((t) => STUDY_STAGE_KEYS.forEach((k) => { if (has(t, k)) setDay(t, k, into); }));

  // A fila: um tema novo por dia de estudo.
  let n = firstTaken ? 1 : 0;
  tasks.filter((t) => !t.done && !flowStarted(t) && t !== pin && !carry.has(t.id) && !(hold && t.date === iso)).sort(byDate).forEach((t) => {
    const d = days[Math.min(n++, days.length - 1)];
    STUDY_STAGE_KEYS.forEach((k) => { if (has(t, k)) setDay(t, k, d); });
  });

  const ids = [...carry].filter((id) => tasks.some((t) => t.id === id && !t.done));
  const next = ids.length ? { date: into, ids } : null;
  if (JSON.stringify(next) !== JSON.stringify(sched.carry || null)) {
    if (next) sched.carry = next; else delete sched.carry;
    changed++;
  }
  return changed;
}

// Blocos de tema do dia: o que ficou de outro dia primeiro, depois a leitura
// e as questões de cada tema do dia.
function flowStageBlocks(iso, sched = studiesState.schedule) {
  const tasks = flowTasks(sched);
  const on = (k) => tasks.filter((t) => (t.stages[k] || []).length && mixStageDay(t, k) === iso);
  const study = on("conhecimento");
  const later = ["reconhecimento", "solidificacao"];
  return [
    ...later.flatMap((k) => on(k).filter((t) => !study.includes(t)).map((t) => mixStageBlock(t, k, iso))),
    ...study.flatMap((t) => [mixStageBlock(t, "conhecimento", iso), ...later.filter((k) => on(k).includes(t)).map((k) => mixStageBlock(t, k, iso))])
  ];
}

// Ritmo da 1ª volta: quantos temas já foram estudados, quando a fila acaba no
// ritmo de um tema por dia de estudo e quanto sobra para a 2ª volta.
function flowPaceHtml() {
  const sched = studiesState.schedule;
  const tasks = flowTasks(sched);
  if (!tasks.length) return "";
  const iso = today();
  const queue = flowQueue(sched);
  const studied = tasks.length - queue.length;
  const week = tasks.filter((t) => flowCovered(t, "conhecimento") && t.date > addDaysIso(iso, -7) && t.date <= iso).length;
  const end = queue.reduce((m, t) => (t.date > m ? t.date : m), "");
  const final = mixSchedulePhases(sched).find((p) => p.key === "final" && p.end >= iso);
  const short = (d) => escapeHtml(formatShortDateBR(d).slice(0, 5));
  let text;
  if (!queue.length) text = "1ª volta concluída 🎉 Agora os blocos livres são de questões por matéria e revisão ativa.";
  else if (final && end >= final.start) text = `No ritmo de um tema por dia de estudo, a fila passa da reta final ${escapeHtml(final.main.short)} (${short(final.start)}). Em Editar, suba as matérias que mais pesam.`;
  else {
    const spare = final ? scheduleStudyDays(addDaysIso(end, 1), addDaysIso(final.start, -1)).length : 0;
    text = `No ritmo de um tema por dia de estudo, a 1ª volta termina em ${short(end)}.${final && spare ? ` Até a reta final ${escapeHtml(final.main.short)} (${short(final.start)}) sobram ${plural(spare, "dia", "dias")} de estudo para a 2ª volta: questões por matéria e revisão.` : ""}`;
  }
  return `
    <section class="cr-pace">
      <div class="cr-exam-top"><strong>1ª volta pelo edital</strong><b>${studied} de ${tasks.length} temas</b></div>
      <div class="exam-plan-bar"><span style="width:${Math.round((studied / tasks.length) * 100)}%"></span></div>
      <small>${week ? plural(week, "tema estudado", "temas estudados") + " nos últimos 7 dias. " : ""}${text}</small>
    </section>`;
}

// ---- Replanejar, reorganizar e excluir ----
function mixReplan() {
  const sched = studiesState.schedule;
  const iso = today();
  let moved = flowSync(sched);
  mixScheduleTasks(sched).filter((t) => !t.done && t.date && t.date < iso && scheduleIsSkill({ subject: studiesSubjectName(t.subject) })).forEach((t) => {
    const next = studyPlanDays(iso, addDaysIso(iso, 6), [SCHEDULE_SKILL_WEEKDAY[studiesSubjectName(t.subject)]])[0];
    if (next) { t.date = next; moved++; }
  });
  saveStudies();
  return moved;
}
// Nova ordem de probabilidade: refaz a fila dos temas pendentes com os pesos
// novos, usando os dias de hoje em diante.
function mixMoveTrack(planId, step) {
  const sched = studiesState.schedule;
  const i = sched.tracks.findIndex((t) => t.planId === planId);
  const j = i + step;
  if (i < 0 || j < 0 || j >= sched.tracks.length) return 0;
  [sched.tracks[i], sched.tracks[j]] = [sched.tracks[j], sched.tracks[i]];
  return mixRequeue(sched);
}
// Só a fila anda: temas começados ou que ficaram de outro dia ficam onde
// estão. `keepToday`: o tema de hoje também fica, e a fila refeita começa amanhã.
function mixRequeue(sched = studiesState.schedule, { keepToday = false } = {}) {
  const tracks = mixTracks(sched);
  const editais = new Map(tracks.map((t) => [t.editalId, mixEditalOf(t) || { topics: [] }]));
  const order = mixOrderTopics(mixMergedTopics(tracks, editais).filter((t) => !scheduleIsSkill(t)));
  const pos = new Map(order.map((t, i) => [normalizeSearchText(t.title), { i, planId: tracks[t.ranks[0]].planId }]));
  const iso = today();
  const carried = new Set((sched.carry || { ids: [] }).ids);
  // Todo tema pendente passa para a prova mais provável que o tem.
  mixContentTasks(sched).filter((t) => !t.done && t.date >= iso).forEach((t) => { const p = pos.get(normalizeSearchText(t.title)); if (p) t.planId = p.planId; });
  const list = mixContentTasks(sched).filter((t) => !t.done && (keepToday ? t.date > iso : t.date >= iso) && !flowStarted(t) && !carried.has(t.id));
  const at = (t) => (pos.has(normalizeSearchText(t.title)) ? pos.get(normalizeSearchText(t.title)).i : order.length);
  const dates = mixAssignFront(list.length, mixBaseDays(sched, keepToday ? addDaysIso(iso, 1) : iso));
  let moved = 0;
  list.slice().sort((a, b) => at(a) - at(b)).forEach((t, n) => { if (dates[n] && t.date !== dates[n]) { t.date = dates[n]; moved++; } });
  flowSync(sched);
  saveStudies();
  return moved;
}
// ---- Reformular a partir de amanhã ----
// Hoje fica como está. Do que já foi registrado nada se perde (temas feitos e
// começados ficam; o que falta deles entra no primeiro dia). Tema que ficou
// para trás sem começar volta para a fila, que é refeita de amanhã em diante
// na ordem de probabilidade. As revisões vencidas não caem todas no mesmo dia:
// no máximo `perDay` por dia, as de matéria com menos acerto primeiro, depois
// as mais antigas; num mesmo tema só a mais antiga ganha data e as outras
// vêm depois, com o mesmo espaço entre elas.
const FLOW_REVIEWS_PER_DAY = 3;
function flowSpreadLateReviews(sched, perDay = FLOW_REVIEWS_PER_DAY) {
  const iso = today();
  const entries = studiesState.reviewTopics.map((topic) => {
    const late = topic.reviews.filter((r) => !r.done && r.dueDate && r.dueDate <= iso);
    return late.length ? { topic, late, lv: studySubjectLevel(topic.subject) } : null;
  }).filter(Boolean);
  entries.sort((a, b) => {
    const wa = a.lv.level === "weak" ? 0 : 1, wb = b.lv.level === "weak" ? 0 : 1;
    if (wa !== wb) return wa - wb;
    if (wa === 0 && a.lv.pct !== b.lv.pct) return a.lv.pct - b.lv.pct;
    return a.late[0].dueDate.localeCompare(b.late[0].dueDate);
  });
  const free = [];
  for (let n = 1; free.length < Math.ceil(entries.length / perDay) + 1 && n < 120; n++) {
    const d = addDaysIso(iso, n);
    if (!schedulePaused(d, sched)) free.push(d);
  }
  let last = "";
  entries.forEach(({ topic, late }, i) => {
    const day = free[Math.floor(i / perDay)];
    const first = late[0];
    first.dueDate = day;
    last = day;
    topic.reviews.forEach((r, k) => {
      if (k <= topic.reviews.indexOf(first) || r.done) return;
      const gap = Math.max(1, Number(r.dayOffset) - Number(first.dayOffset) || 1);
      const want = addDaysIso(day, gap);
      if (!r.dueDate || r.dueDate < want) r.dueDate = want;
    });
  });
  return { topics: entries.length, reviews: entries.reduce((n, e) => n + e.late.length, 0), last };
}
function flowRestartTomorrow() {
  const sched = studiesState.schedule;
  const iso = today();
  const tomorrow = addDaysIso(iso, 1);
  // Temas sem começar com data passada voltam para a fila (antes ficavam todos no primeiro dia).
  const late = mixContentTasks(sched).filter((t) => !t.done && !flowStarted(t) && t.date && t.date < iso);
  late.forEach((t) => { t.date = tomorrow; STUDY_STAGE_KEYS.forEach((k) => (t.stages[k] || []).forEach((i) => { if (!i.done) i.date = tomorrow; })); });
  sched.hold = iso;
  delete sched.carry;
  const queued = mixRequeue(sched, { keepToday: true });
  const reviews = flowSpreadLateReviews(sched);
  mixScheduleTasks(sched).filter((t) => !t.done && t.date && t.date < iso && scheduleIsSkill({ subject: studiesSubjectName(t.subject) })).forEach((t) => {
    const next = studyPlanDays(tomorrow, addDaysIso(tomorrow, 6), [SCHEDULE_SKILL_WEEKDAY[studiesSubjectName(t.subject)]])[0];
    if (next) t.date = next;
  });
  saveStudies();
  return { late: late.length, queued, reviews };
}

// Excluir uma prova: o tema que também cai em outra passa para ela; o que só
// era dela sai (pendente). Os dias que ficaram livres são usados pela fila.
function mixRemoveTrack(planId) {
  const sched = studiesState.schedule;
  const rest = mixTracks(sched).filter((t) => t.planId !== planId);
  studiesState.tasks = studiesState.tasks.filter((t) => {
    if (t.planId !== planId || t.done) return true;
    const key = normalizeSearchText(t.title);
    const other = rest.find((r) => mixTitleSet(r).has(key));
    if (other) { t.planId = other.planId; return true; }
    return false;
  });
  studiesState.studyPlans = (studiesState.studyPlans || []).filter((p) => p.id !== planId);
  sched.tracks = sched.tracks.filter((t) => t.planId !== planId);
  if (!sched.tracks.length) studiesState.schedule = null;
  else flowSync(sched);
}

// ---- Tela ----
function mixPhasesHtml() {
  const iso = today();
  const tracks = mixTracks();
  return `<div class="cr-phases">${mixSchedulePhases().map((p) => {
    if (p.key === "exam") return `<div class="cr-milestone t-${p.main.key}"><i></i>${escapeHtml(formatShortDateBR(p.start))} · Prova ${escapeHtml(p.main.short)} (estimada)</div>`;
    const live = tracks.filter((t) => t.date >= p.start);

    const split = p.key === "final" ? `<i class="t-rv" style="width:100%"></i>`
      : live.map((t) => `<i class="t-${t.key}" style="width:${(100 / live.length).toFixed(1)}%"></i>`).join("");
    const title = p.key === "final" ? `Reta final ${p.main.short}` : `Base mesclada: ${live.map((t) => t.short).join(" + ")}`;
    const text = p.key === "final"
      ? `3 h só de ${p.main.short}: revisão geral, questões da banca, discursiva e dois simulados completos.`
      : `Fila de temas alternando as provas (${live.map((t) => t.short).join(", ")}), um tema por dia de estudo, de segunda a sábado: leitura ou videoaula, questões do tema e as revisões do dia. Feitas as questões, o tema entra no ciclo de revisões. O que não der vai para o dia seguinte, somado ao tema novo dele. Acabou a fila, 2ª volta: questões por matéria e revisão. Domingo: revisão da semana e caderno de erros.`;
    return `<div class="cr-phase${iso >= p.start && iso <= p.end ? " now" : ""}">
      <span class="cr-when">${escapeHtml(formatShortDateBR(p.start).slice(0, 5))} – ${escapeHtml(formatShortDateBR(p.end).slice(0, 5))}</span>
      <div><strong>${escapeHtml(title)}</strong><div class="cr-split">${split}</div><p>${escapeHtml(text)}</p></div>
    </div>`;
  }).join("")}</div>`;
}

function mixExamCardsHtml() {
  return `<div class="cr-exams">${mixTracks().map((t, i) => {
    const list = mixTasksOfTrack(t);
    const done = list.filter((x) => x.done).length;
    const days = daysUntil(t.date);
    return `<div class="cr-exam t-${t.key}">
      <div class="cr-exam-top"><strong>${escapeHtml(t.short)}</strong><b>${days > 0 ? plural(days, "dia", "dias") : days === 0 ? "hoje" : "feita"}</b></div>
      <small>${i + 1}ª mais provável · prova estimada em ${escapeHtml(formatShortDateBR(t.date))} <span class="cr-sim">edital simulado</span></small>
      <div class="exam-plan-bar"><span style="width:${list.length ? Math.round((done / list.length) * 100) : 0}%"></span></div>
      <small>${done} de ${plural(list.length, "assunto", "assuntos")} desta prova</small>
    </div>`;
  }).join("")}</div>`;
}

function mixEditHtml() {
  const tracks = mixTracks();
  const arrow = (attr, value, step, off, what) => `<button type="button" class="hj-btn" ${attr}="${escapeHtml(value)}|${step}"${off ? " disabled" : ""} aria-label="${step < 0 ? "Subir" : "Descer"} ${what}">${step < 0 ? "↑" : "↓"}</button>`;
  const examRows = tracks.map((t, i) => `<li class="t-${t.key}">
      <span class="cr-edit-mat"><b>${i + 1}º · ${escapeHtml(t.short)}</b><small>prova estimada em ${escapeHtml(formatShortDateBR(t.date))}</small></span>
      <span class="cr-edit-arrows">${arrow("data-cr-rank", t.planId, -1, i === 0, "prova")}${arrow("data-cr-rank", t.planId, 1, i === tracks.length - 1, "prova")}
        <button type="button" class="exam-link" data-cr-swap="${escapeHtml(t.planId)}" aria-expanded="${Boolean(scheduleSwap && scheduleSwap.planId === t.planId)}">Edital oficial</button>
        <button type="button" class="exam-link danger" data-cr-del-track="${escapeHtml(t.planId)}">Excluir</button></span>
    </li>`).join("");
  const order = scheduleSubjectOrder(null);
  const tasks = scheduleMovableTasks(null);
  const rows = order.map((subject, i) => {
    const mine = tasks.filter((t) => t.subject === subject);
    return `<li>
      <span class="cr-edit-mat"><b>${escapeHtml(studiesSubjectName(subject) || "Sem matéria")}</b><small>${plural(mine.length, "tema", "temas")} · a partir de ${escapeHtml(formatShortDateBR(mine[0].date).slice(0, 5))}</small></span>
      <span class="cr-edit-arrows">${arrow("data-cr-move", "all|" + subject, -1, i === 0, "matéria")}${arrow("data-cr-move", "all|" + subject, 1, i === order.length - 1, "matéria")}</span>
    </li>`;
  }).join("");
  return `<div class="cr-edit">
    <section class="cr-edit-track mix">
      <div class="cr-edit-head"><strong>Provas</strong><small>ordem de probabilidade do edital sair</small></div>
      <p class="cr-note">Quando um edital for publicado, analise-o em Provas › Editais e toque em "Edital oficial" na prova: os temas trocam sem perder o que você fez. Ajuste a data em Provas e suba a prova para o 1º lugar: a fila dos temas pendentes é refeita com os pesos novos.</p>
      <ol class="cr-edit-list">${examRows}</ol>
    </section>
    ${scheduleSwapHtml()}
    <section class="cr-edit-track mix">
      <div class="cr-edit-head"><strong>Matérias</strong><small>as duas provas juntas</small></div>
      ${rows ? `<p class="cr-note">Ordem das matérias nos próximos dias. Use as setas para estudar uma matéria antes de outra: os temas trocam de dia, o ritmo continua o mesmo.</p><ol class="cr-edit-list">${rows}</ol>`
        : `<p class="hj-empty">Nenhum tema pendente com data daqui para a frente.</p>`}
    </section>
  </div>`;
}

function mixIntroHtml(replacing) {
  const packs = SCHEDULE_MIX_PACKS.map(({ packId }) => EDITAL_PACKS.find((p) => p.id === packId)).filter(Boolean);
  return `
    <section class="hj-card cr-intro">
      <div class="hj-card-head"><h3>${replacing ? "Novo: cronograma AGU + ANPD" : "Montar o cronograma"}</h3><span>editais simulados, na ordem de probabilidade</span></div>
      <ol class="cr-intro-list">
        ${packs.map((p, i) => `<li><b>${escapeHtml(p.short)}</b> (${i + 1}ª mais provável): ${plural(p.topics.length, "tema", "temas")}, prova estimada em ${escapeHtml(formatShortDateBR(p.exam.date))} · ${escapeHtml(p.banca)}</li>`).join("")}
      </ol>
      <ul class="cr-intro-list">
        <li>Os temas das duas provas viram uma fila só: o que cai nas duas é estudado uma vez e vem antes; as provas se alternam, um tema de cada.</li>
        <li>Os temas são uma fila, sem data fixa: um por dia de estudo. No dia do tema, leitura ou videoaula e depois as questões dele; feitas as questões, o tema entra no ciclo de revisões (R7, R15, R30 e R60). O terceiro bloco do dia é o das revisões.</li>
        <li>O que não der para fazer vai para o dia seguinte, somado ao tema novo dele: a fila não atrasa.</li>
        <li>Domingo: revisão da semana, caderno de erros e um treino (discursiva, português ou inglês).</li>
        <li>Uma semana de reta final antes de cada prova. As datas são estimativas: ajuste em Provas quando o edital sair.</li>
        ${replacing ? `<li>O cronograma atual sai. Os assuntos já começados ficam, e os que se repetem no novo continuam de onde pararam.</li>` : ""}
      </ul>
      <button type="button" class="hj-btn primary" data-cr-${replacing ? "switch" : "create-mix"}>${replacing ? "Trocar pelo cronograma novo" : "Criar cronograma"}</button>
    </section>`;
}
// ==================== Estudos · Cronograma ====================
// Cronograma de 3 horas por dia (3 blocos de 1 hora, sem cronômetro) para duas
// provas ao mesmo tempo: Transpetro (06/12/2026) e ANPD (edital simulado,
// 14/03/2027). Os temas dos dois editais viram assuntos com data (um plano de
// estudos por prova, com scheduleId, para aparecerem no cartão da prova, na
// Rotina e em Seu dia); os blocos de cada dia são calculados a partir dessas
// datas e das fases. Fica em studiesState.schedule: as provas (tracks), o dia
// de início, os blocos marcados como feitos (done: { "aaaa-mm-dd": [1, 3] }) e
// os blocos sem tema (revisões, questões mistas…) levados para outro dia (moves).
const SCHEDULE_PACK_IDS = ["pack-transpetro-2026-advocacia", "pack-anpd-2027-simulado"];
const SCHEDULE_FINAL_DAYS = 7;
const SCHEDULE_DONE_KEEP_DAYS = 200;
// Matérias treinadas em blocos fixos da semana em vez de entrarem na fila de
// temas novos: dia da semana (0 = domingo) em que cada uma aparece.
const SCHEDULE_SKILL_WEEKDAY = { "Língua Inglesa": 2, "Língua Portuguesa": 4, "Discursiva": 0 };
let scheduleView = "day";
let scheduleDate = "";
let scheduleMoving = ""; // assunto com as opções de reagendar abertas

function normalizeStudySchedule(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.tracks)) return null;
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const tracks = raw.tracks.map((t) => ({
    planId: String((t && t.planId) || ""),
    examId: String((t && t.examId) || ""),
    editalId: String((t && t.editalId) || ""),
    short: String((t && t.short) || "").slice(0, 30),
    examDate: iso(t && t.examDate),
    key: t && ["tp", "an", "ag"].includes(t.key) ? t.key : ""
  })).filter((t) => t.planId && t.examDate).slice(0, raw.mode === "mix" ? 3 : 2);
  if (!tracks.length || !iso(raw.start)) return null;
  // A cor de cada prova (tp/an) fica guardada para não trocar quando uma sai.
  tracks.forEach((t, i) => { if (!t.key) t.key = i ? "an" : "tp"; });
  const done = {};
  Object.entries(raw.done && typeof raw.done === "object" ? raw.done : {}).forEach(([day, list]) => {
    if (!iso(day) || !Array.isArray(list)) return;
    const blocks = [...new Set(list.map(Number).filter((n) => n >= 1 && n <= 3))].sort();
    if (blocks.length) done[day] = blocks;
  });
  const text = (v, max) => String(v || "").slice(0, max);
  const moves = (Array.isArray(raw.moves) ? raw.moves : []).map((m) => m && typeof m === "object" && {
    id: String(m.id || makeId()), from: iso(m.from), n: Number(m.n), to: iso(m.to), done: Boolean(m.done),
    block: { track: text(m.block && m.block.track, 4) || "rv", label: text(m.block && m.block.label, 30), kind: text(m.block && m.block.kind, 20),
      title: text(m.block && m.block.title, 200), sub: text(m.block && m.block.sub, 200), taskId: text(m.block && m.block.taskId, 60) }
  }).filter((m) => m && m.from && m.to && m.from !== m.to && m.n >= 1 && m.n <= 3 && m.block.title).slice(-100);
  // Onde cada bloco sem etapa entra no Hoje: { dia: { n: { slot, time, title } } }.
  const place = {};
  Object.entries(raw.place && typeof raw.place === "object" ? raw.place : {}).forEach(([day, map]) => {
    if (!iso(day) || !map || typeof map !== "object") return;
    Object.entries(map).forEach(([n, v]) => {
      if (!(Number(n) >= 1 && Number(n) <= 9) || !v || typeof v !== "object") return;
      const slot = text(v.slot, 20), time = /^\d{2}:\d{2}$/.test(String(v.time || "")) ? v.time : "";
      if (!slot && !time) return;
      (place[day] = place[day] || {})[String(Number(n))] = { ...(slot ? { slot } : {}), ...(time ? { time } : {}), title: text(v.title, 200) };
    });
  });
  // Dias pausados (sem bloco nenhum): só os dos últimos 60 dias em diante.
  const pauseFrom = addDaysIso(today(), -60);
  const pause = [...new Set((Array.isArray(raw.pause) ? raw.pause : []).map(iso).filter((d) => d && d >= pauseFrom))].sort().slice(-120);
  // Todo cronograma mesclado é fila contínua. Os marcadores stageDates, doneSync,
  // flow e flowFix (de migrações já feitas) continuam gravados para uma versão
  // antiga do app, aberta em outro aparelho, não repetir essas migrações.
  return { id: String(raw.id || makeId()), createdAt: Number(raw.createdAt || Date.now()), start: iso(raw.start), ...(pause.length ? { pause } : {}), ...(raw.mode === "mix" ? { mode: "mix", stageDates: 1, doneSync: 1, flow: 1, flowFix: 1, ...(raw.balance ? { balance: 1 } : {}), ...(iso(raw.hold) ? { hold: iso(raw.hold) } : {}), ...(raw.pin && iso(raw.pin.date) && raw.pin.taskId ? { pin: { date: iso(raw.pin.date), taskId: String(raw.pin.taskId).slice(0, 60) } } : {}), ...(raw.carry && iso(raw.carry.date) && Array.isArray(raw.carry.ids) && raw.carry.ids.length ? { carry: { date: iso(raw.carry.date), ids: raw.carry.ids.map((id) => String(id).slice(0, 60)).slice(0, 300) } } : {}) } : {}), tracks, done, ...(moves.length ? { moves } : {}), ...(Object.keys(place).length ? { place } : {}) };
}

// ---- Fases ----
function scheduleExamDate(track) {
  const exam = studyLibState.exams.find((e) => e.id === track.examId);
  return (exam && exam.date) || track.examDate;
}
// Provas em ordem de data: a primeira divide o dia com a segunda até a reta
// final dela; depois do dia da prova, a segunda fica com as 3 horas. Com uma
// prova só (a outra foi excluída), ela fica com as 3 horas desde o início.
function scheduleTracks(sched = studiesState.schedule) {
  return sched.tracks.map((t, i) => ({ ...t, key: t.key || (i ? "an" : "tp"), date: scheduleExamDate(t) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
// [primeira, segunda]; com uma prova só, a primeira é null.
function schedulePair(sched = studiesState.schedule) {
  const list = scheduleTracks(sched);
  return list.length > 1 ? list : [null, list[0]];
}
function schedulePhases(sched = studiesState.schedule) {
  if (isMixSchedule(sched)) return mixSchedulePhases(sched);
  const [a, b] = schedulePair(sched);
  const list = !a ? [
    { key: "only", start: sched.start, end: addDaysIso(b.date, -SCHEDULE_FINAL_DAYS - 1), main: b },
    { key: "finalB", start: addDaysIso(b.date, -SCHEDULE_FINAL_DAYS), end: addDaysIso(b.date, -1), main: b },
    { key: "examB", start: b.date, end: b.date, main: b }
  ] : [
    { key: "both", start: sched.start, end: addDaysIso(a.date, -SCHEDULE_FINAL_DAYS - 1), main: a, other: b },
    { key: "finalA", start: addDaysIso(a.date, -SCHEDULE_FINAL_DAYS), end: addDaysIso(a.date, -1), main: a },
    { key: "examA", start: a.date, end: a.date, main: a },
    { key: "only", start: addDaysIso(a.date, 1), end: addDaysIso(b.date, -SCHEDULE_FINAL_DAYS - 1), main: b },
    { key: "finalB", start: addDaysIso(b.date, -SCHEDULE_FINAL_DAYS), end: addDaysIso(b.date, -1), main: b },
    { key: "examB", start: b.date, end: b.date, main: b }
  ];
  return list.map((p) => ({ ...p, start: p.start < sched.start ? sched.start : p.start })).filter((p) => p.start <= p.end);
}
function schedulePhaseOn(iso, sched = studiesState.schedule) {
  return schedulePhases(sched).find((p) => iso >= p.start && iso <= p.end) || null;
}
function scheduleStudyDays(start, end, from) {
  const first = from && from > start ? from : start;
  return first <= end ? studyPlanDays(first, end, [1, 2, 3, 4, 5, 6]).filter((d) => !schedulePaused(d)) : [];
}

// ---- Dias pausados ----
// Num dia pausado o cronograma não tem bloco nenhum e a fila não põe tema
// nele: o que seria desse dia vai para o próximo dia de estudo.
function schedulePaused(iso, sched = studiesState.schedule) {
  return Boolean(sched && sched.pause && sched.pause.includes(iso));
}
function setSchedulePause(iso, paused) {
  const sched = studiesState.schedule;
  if (!sched || !/^\d{4}-\d{2}-\d{2}$/.test(iso || "") || iso < today()) return false;
  const list = (sched.pause || []).filter((d) => d !== iso);
  if (paused) list.push(iso);
  if (list.length) sched.pause = list.sort(); else delete sched.pause;
  mixEnsureStageDates();
  saveStudies();
  return true;
}
function schedulePauseHtml(iso) {
  const day = iso >= today() ? iso : today();
  const next = ((studiesState.schedule && studiesState.schedule.pause) || []).filter((d) => d >= today());
  return `
    <details class="cr-pin">
      <summary>⏸ Pausar o cronograma num dia</summary>
      <p class="cr-note">Para um dia em que você sabe que não vai conseguir estudar. Nesse dia não entra tema nem bloco, e a fila anda um dia: nada fica atrasado.</p>
      <div class="cr-move">
        <input type="date" data-cr-pause-date value="${escapeHtml(day)}" min="${escapeHtml(today())}" aria-label="Dia para pausar" />
        <button type="button" class="hj-btn" data-cr-pause>Pausar</button>
      </div>
      ${next.length ? `<ul class="cr-paused">${next.map((d) => `<li>⏸ ${escapeHtml(formatShortDateBR(d))} <button type="button" class="exam-link" data-cr-unpause="${escapeHtml(d)}">Retomar</button></li>`).join("")}</ul>` : ""}
    </details>`;
}

// ---- Distribuição dos temas ----
function scheduleIsSkill(topic) {
  return Object.prototype.hasOwnProperty.call(SCHEDULE_SKILL_WEEKDAY, topic.subject);
}
// Prioridade alta primeiro e, dentro dela, matérias alternadas para não
// repetir a mesma em dois dias seguidos.
function scheduleInterleave(topics) {
  const rest = topics.slice().sort((x, y) => STUDY_PLAN_PRIORITY[x.priority] - STUDY_PLAN_PRIORITY[y.priority] || x.index - y.index);
  const out = [];
  while (rest.length) {
    const last = out.length ? out[out.length - 1].subject : "";
    const i = rest.findIndex((t) => t.subject !== last && t.priority === rest[0].priority);
    out.push(rest.splice(i < 0 ? 0 : i, 1)[0]);
  }
  return out;
}
// Um tema por dia; com mais dias que temas, espalha por igual. Com mais
// temas que dias: overflow "none" deixa os que sobram sem data, "stack"
// põe mais de um por dia.
function scheduleAssign(count, days, overflow) {
  if (!days.length) return Array(count).fill("");
  if (count <= days.length) return studyPlanSpread(count, days);
  return overflow === "none" ? Array.from({ length: count }, (_, i) => days[i] || "") : studyPlanSpread(count, days);
}
// Matérias de treino: uma data por semana, no dia da semana delas.
function scheduleSkillDates(topics, start, end) {
  const used = {};
  return topics.map((t) => {
    const wd = SCHEDULE_SKILL_WEEKDAY[t.subject];
    const days = studyPlanDays(start, end, [wd]);
    const n = used[t.subject] || 0;
    used[t.subject] = n + 1;
    return days.length ? days[Math.min(n, days.length - 1)] : "";
  });
}

// Datas de cada tema (índice do edital → data ou "") nas duas provas.
function scheduleTopicDates(sched, editais) {
  const phases = schedulePhases(sched);
  const ph = (key) => phases.find((p) => p.key === key);
  const both = ph("both"), only = ph("only");
  const [a, b] = scheduleTracks(sched);
  const out = new Map();
  const put = (track, topics, dates) => topics.forEach((t, i) => out.set(track.editalId + "|" + t.index, dates[i] || ""));
  const topicsOf = (track) => editais.get(track.editalId).topics.map((t, index) => ({ ...t, index }));

  // Primeira prova: temas novos de segunda a sábado até a reta final; a
  // prioridade baixa e o que não couber ficam sem data.
  const ta = topicsOf(a);
  const contentA = scheduleInterleave(ta.filter((t) => !scheduleIsSkill(t) && t.priority !== "baixa"));
  put(a, contentA, scheduleAssign(contentA.length, both ? scheduleStudyDays(both.start, both.end) : [], "none"));
  put(a, ta.filter((t) => !scheduleIsSkill(t) && t.priority === "baixa"), []);
  const skillA = ta.filter(scheduleIsSkill);
  put(a, skillA, both ? scheduleSkillDates(skillA, both.start, both.end) : []);

  // Segunda prova: no bloco 3, os temas de prioridade alta na ordem do edital
  // (um a cada 4 dias de estudo); o resto, depois da primeira prova.
  const tb = topicsOf(b);
  const daysBoth = both ? scheduleStudyDays(both.start, both.end) : [];
  const early = tb.filter((t) => !scheduleIsSkill(t) && t.priority === "alta").slice(0, Math.ceil(daysBoth.length / 4));
  put(b, early, scheduleAssign(early.length, daysBoth, "stack"));
  const earlySet = new Set(early.map((t) => t.index));
  const later = tb.filter((t) => !scheduleIsSkill(t) && !earlySet.has(t.index))
    .sort((x, y) => STUDY_PLAN_PRIORITY[x.priority] - STUDY_PLAN_PRIORITY[y.priority] || x.index - y.index);
  put(b, later, scheduleAssign(later.length, only ? scheduleStudyDays(only.start, only.end) : [], "stack"));
  const skillB = tb.filter(scheduleIsSkill);
  put(b, skillB, only ? scheduleSkillDates(skillB, only.start, only.end) : []);
  return out;
}

function createStudySchedule() {
  if (studiesState.schedule) throw new Error("O cronograma já existe. Desfaça o atual para montar de novo.");
  const editais = new Map();
  const tracks = SCHEDULE_PACK_IDS.map((packId) => {
    const pack = EDITAL_PACKS.find((p) => p.id === packId);
    addEditalPack(packId);
    const edital = studiesState.editalHistory.find((h) => h.id === packId);
    const exam = studyLibState.exams.find((e) => e.editalId === packId);
    if (!pack || !edital || !exam || !exam.date) throw new Error("Não achei o edital " + ((pack && pack.short) || packId) + ".");
    if (exam.date <= today()) throw new Error(`A prova ${pack.short} já passou: ajuste a data em Provas.`);
    editais.set(edital.id, edital);
    return { planId: makeId(), examId: exam.id, editalId: edital.id, short: pack.short, examDate: exam.date, key: packId === SCHEDULE_PACK_IDS[0] ? "tp" : "an" };
  });
  const sched = { id: makeId(), createdAt: Date.now(), start: today(), tracks, done: {} };
  const dates = scheduleTopicDates(sched, editais);
  let dated = 0, total = 0;
  tracks.forEach((track) => {
    // Um plano antigo da mesma prova dá lugar ao do cronograma.
    for (let old = studyPlanFor(track.examId); old; old = studyPlanFor(track.examId)) removeStudyPlan(old);
    studiesState.studyPlans = [...(studiesState.studyPlans || [])];
    studiesState.studyPlans.push({ id: track.planId, examId: track.examId, editalId: track.editalId, scheduleId: sched.id, weekdays: [0, 1, 2, 3, 4, 5, 6], reserve: true, includeLow: true, createdAt: Date.now() });
    const edital = editais.get(track.editalId);
    edital.topics.forEach((topic, index) => {
      const date = dates.get(track.editalId + "|" + index) || "";
      const subjectId = ensureStudySubject(topic.subject);
      const same = (t) => t.subject === subjectId && normalizeSearchText(t.title) === normalizeSearchText(topic.title);
      topic.added = true;
      if (studiesState.tasks.some((t) => t.done && same(t))) return;
      const existing = studiesState.tasks.find((t) => !t.done && same(t));
      total++;
      if (date) dated++;
      if (existing) {
        existing.date = date || existing.date;
        existing.planId = track.planId;
        return;
      }
      studiesState.tasks.push({
        id: makeId(), title: topic.title, subject: subjectId, date, done: false, createdAt: Date.now(),
        planId: track.planId, reviewTopicId: "", stages: editalTopicStages(topic.title)
      });
    });
  });
  studiesState.schedule = sched;
  setActiveEdital(studiesState.editalActiveId);
  saveStudies();
  return { total, dated };
}

function removeStudySchedule() {
  const sched = studiesState.schedule;
  if (!sched) return;
  const ids = new Set(sched.tracks.map((t) => t.planId));
  (studiesState.studyPlans || []).filter((p) => ids.has(p.id)).forEach((p) => removeStudyPlan(p));
  studiesState.schedule = null;
  saveStudies();
}

// Temas atrasados (e os que vêm depois) andam para a frente a partir de hoje,
// dentro da fase de cada um.
function replanStudySchedule() {
  if (isMixSchedule()) return mixReplan();
  const sched = studiesState.schedule;
  const iso = today();
  const phases = schedulePhases(sched);
  const both = phases.find((p) => p.key === "both"), only = phases.find((p) => p.key === "only");
  const [a, b] = schedulePair(sched);
  let moved = 0;
  const pending = (track, filter) => studiesState.tasks
    .filter((t) => t.planId === track.planId && !t.done && t.date && filter(t))
    .sort((x, y) => x.date.localeCompare(y.date) || x.createdAt - y.createdAt);
  const move = (list, days) => {
    if (!list.length || !days.length || !list.some((t) => t.date < iso)) return;
    const dates = scheduleAssign(list.length, days, "stack");
    list.forEach((t, i) => { if (t.date !== dates[i]) { t.date = dates[i]; moved++; } });
  };
  const skill = (t) => Object.prototype.hasOwnProperty.call(SCHEDULE_SKILL_WEEKDAY, studiesSubjectName(t.subject));
  const cut = both ? both.end : sched.start;
  if (both) {
    move(pending(a, (t) => !skill(t)), scheduleStudyDays(both.start, both.end, iso));
    move(pending(b, (t) => !skill(t) && t.date <= cut), scheduleStudyDays(both.start, both.end, iso));
  }
  if (only) move(pending(b, (t) => !skill(t) && t.date > cut), scheduleStudyDays(only.start, only.end, iso));
  // Treino atrasado vai para o próximo dia da semana dele.
  [a, b].filter(Boolean).forEach((track) => pending(track, (t) => skill(t) && t.date < iso).forEach((t) => {
    const next = studyPlanDays(iso, addDaysIso(iso, 6), [SCHEDULE_SKILL_WEEKDAY[studiesSubjectName(t.subject)]])[0];
    if (next) { t.date = next; moved++; }
  }));
  saveStudies();
  return moved;
}

function scheduleBehind() {
  const sched = studiesState.schedule;
  if (!sched || isMixSchedule(sched)) return 0; // na fila contínua nada fica atrasado
  const ids = new Set(sched.tracks.map((t) => t.planId));
  const iso = today();
  return studiesState.tasks.filter((t) => ids.has(t.planId) && !t.done && t.date && t.date < iso).length;
}

// ---- Reagendar um assunto ----
// Do bloco de tema novo (cronograma antigo) ou de treino: dia seguinte, outro
// dia, ou adiar o tema e todos os que vêm depois. Os blocos de etapa da fila
// contínua não se reagendam: o que não for feito volta no dia seguinte.
// `key` = id do assunto + "|" + etapa.
function scheduleMovable(block) {
  return Boolean(block.taskId && (block.kind === "new" || block.kind === "skill" || block.stage));
}
function scheduleNextStudyDay(iso) {
  const sched = studiesState.schedule;
  const next = isMixSchedule(sched) ? mixBaseDays(sched, addDaysIso(iso, 1))[0] : "";
  if (next) return next;
  let d = addDaysIso(iso, 1);
  while (dateOfIsoSafe(d).getDay() === 0) d = addDaysIso(d, 1);
  return d;
}
function scheduleMoveHtml(block, iso) {
  const key = escapeHtml(block.taskId + "|" + (block.stage || ""));
  const task = studiesState.tasks.find((t) => t.id === block.taskId);
  const skill = task && scheduleTaskIsSkill(task);
  return `
    <div class="cr-move">
      <button type="button" class="hj-btn" data-cr-move-to="${key}|${skill ? addDaysIso(iso, 7) : scheduleNextStudyDay(iso)}">${skill ? "Para a semana que vem" : "Para o próximo dia de estudo"}</button>
      <button type="button" class="hj-btn" data-cr-push="${key}">Adiar este e os seguintes</button>
      <label>Outro dia <input type="date" data-cr-move-date="${key}" min="${today()}" /></label>
    </div>`;
}
function scheduleTaskIsSkill(task) {
  return Object.prototype.hasOwnProperty.call(SCHEDULE_SKILL_WEEKDAY, studiesSubjectName(task.subject));
}
function rescheduleStudyTask(key, date) {
  const [taskId] = String(key).split("|");
  const task = studiesState.tasks.find((t) => t.id === taskId);
  if (!task || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  task.date = date;
  saveStudies();
  return task;
}
// Adia o tema e todos os seguintes (temas para o próximo dia de estudo, de
// segunda a sábado; treinos uma semana). No cronograma antigo, a fila é a da
// mesma prova; no mesclado, a fila única.
function pushStudyScheduleFrom(key) {
  const [taskId] = String(key).split("|");
  const task = studiesState.tasks.find((t) => t.id === taskId);
  const sched = studiesState.schedule;
  if (!task || !task.date || !sched) return 0;
  const skill = scheduleTaskIsSkill(task);
  const ids = new Set(sched.tracks.map((t) => t.planId));
  const sameQueue = (t) => (isMixSchedule(sched) ? ids.has(t.planId) : t.planId === task.planId);
  const list = studiesState.tasks.filter((t) => sameQueue(t) && !t.done && t.date && t.date >= task.date && scheduleTaskIsSkill(t) === skill
    && (!skill || studiesSubjectName(t.subject) === studiesSubjectName(task.subject)));
  list.forEach((t) => { t.date = skill ? addDaysIso(t.date, 7) : scheduleNextStudyDay(t.date); });
  saveStudies();
  return list.length;
}

// ---- Blocos do dia ----
function scheduleTrackTasks(track) {
  return studiesState.tasks.filter((t) => t.planId === track.planId && t.date)
    .sort((x, y) => x.date.localeCompare(y.date) || x.createdAt - y.createdAt);
}
function scheduleBlock(track, kind, title, sub, task) {
  return { track: track ? track.key : "rv", label: track ? track.short : "Revisão", kind, title, sub: sub || "", taskId: task ? task.id : "" };
}
function scheduleTaskSubject(task) {
  return studiesSubjectName(task.subject) || "Sem matéria";
}
// Tema novo do dia ou, sem tema novo, o último já começado (questões).
function scheduleContentBlock(track, iso, { skip = 0 } = {}) {
  const list = scheduleTrackTasks(track).filter((t) => !scheduleIsSkill({ subject: studiesSubjectName(t.subject) }));
  const todays = list.filter((t) => t.date === iso);
  if (todays[skip]) return scheduleBlock(track, "new", todays[skip].title, scheduleTaskSubject(todays[skip]) + " · tema novo", todays[skip]);
  const before = list.filter((t) => t.date < iso);
  const cur = before[before.length - 1 - skip] || before[before.length - 1];
  if (cur) return scheduleBlock(track, "practice", "Questões: " + cur.title, scheduleTaskSubject(cur) + " · reconhecimento e questões", cur);
  return null;
}
function scheduleSkillBlock(track, iso, subject, text) {
  const list = scheduleTrackTasks(track).filter((t) => studiesSubjectName(t.subject) === subject && t.date <= iso);
  const task = list.filter((t) => !t.done)[0] || list[list.length - 1] || null;
  return scheduleBlock(track, "skill", text, task ? task.title : subject, task);
}
function scheduleReviewBlock(track, iso) {
  const due = reviewEntries((r) => !r.done && r.dueDate <= iso).length;
  const list = scheduleTrackTasks(track).filter((t) => t.date < iso && !scheduleIsSkill({ subject: studiesSubjectName(t.subject) }));
  // Matéria com acerto baixo ganha o bloco: a mais fraca primeiro e, nos dias
  // seguintes, as outras fracas em rodízio.
  const weak = studyWeakSubjects().filter((s) => list.some((t) => studiesSubjectName(t.subject) === s.name));
  const focus = weak.length ? weak[Math.round(dateOfIsoSafe(iso) / 86400000) % weak.length] : null;
  const focusTask = focus ? list.filter((t) => studiesSubjectName(t.subject) === focus.name).pop() : null;
  const prev = focusTask || list[list.length - 1];
  const reviews = (due ? plural(due, "revisão para hoje", "revisões para hoje") : "sem revisão vencida") + (focus ? ` · ${focus.name} com ${focus.pct}% de acerto` : "");
  return prev
    ? scheduleBlock(track, "review", "Questões e revisões: " + prev.title, reviews, prev)
    : scheduleBlock(track, "review", "Revisões do dia", reviews);
}
function scheduleFinalBlocks(phase, iso) {
  const k = Math.round((dateOfIsoSafe(iso) - dateOfIsoSafe(phase.start)) / 86400000);
  const track = phase.main;
  const daysLeft = Math.round((dateOfIsoSafe(track.date) - dateOfIsoSafe(iso)) / 86400000);
  const simulado = phase.key === "finalA" ? daysLeft === 4 : daysLeft === 5 || daysLeft === 2;
  if (simulado) return [1, 2, 3].map((n) => scheduleBlock(track, "mock", `Simulado completo · parte ${n} de 3`, "Prova inteira no tempo da banca; corrija no dia seguinte"));
  const edital = studiesState.editalHistory.find((h) => h.id === track.editalId);
  const subjects = edital ? [...new Set(edital.topics.filter((t) => t.priority === "alta" && !scheduleIsSkill(t)).map((t) => t.subject))] : [];
  const subject = subjects.length ? subjects[k % subjects.length] : "matérias de prioridade alta";
  return [
    scheduleBlock(null, "final", "Revisão geral: " + subject, "Resumos, flashcards e lei seca dos temas 🔥"),
    scheduleBlock(track, "final", "Questões mistas da banca", "Anote os erros no caderno"),
    scheduleBlock(track, "final", k % 2 ? "Caderno de erros" : "Discursiva: 1 caso prático", k % 2 ? "Releia os erros das últimas semanas" : "Estrutura, fundamento e conclusão")
  ];
}

function scheduleBaseDayBlocks(iso, sched = studiesState.schedule) {
  if (!sched || schedulePaused(iso, sched)) return [];
  if (isMixSchedule(sched)) return mixDayBlocks(iso, sched);
  const phase = schedulePhaseOn(iso, sched);
  if (!phase || phase.key === "examA" || phase.key === "examB") return [];
  if (phase.key === "finalA" || phase.key === "finalB") return scheduleFinalBlocks(phase, iso);
  const wd = dateOfIsoSafe(iso).getDay();
  const main = phase.main;
  if (wd === 0) {
    return [
      scheduleBlock(null, "week", "Revisão da semana", "Revisões atrasadas e flashcards dos temas da semana"),
      scheduleSkillBlock(main, iso, "Discursiva", "Discursiva: 1 caso prático"),
      scheduleBlock(phase.other || main, "mixed", "Questões mistas da semana", (phase.other || main).short)
    ];
  }
  if (phase.key === "both") {
    const other = phase.other;
    return [
      scheduleContentBlock(main, iso) || scheduleBlock(main, "practice", "Questões mistas", main.short),
      wd === 2 ? scheduleSkillBlock(main, iso, "Língua Inglesa", "Inglês: 1 texto e as questões")
        : wd === 4 ? scheduleSkillBlock(main, iso, "Língua Portuguesa", "Português: 1 texto e as questões")
          : scheduleReviewBlock(main, iso),
      scheduleContentBlock(other, iso) || scheduleBlock(other, "practice", "Leitura da lei seca", other.short)
    ];
  }
  // Só a segunda prova: tema do dia, questões e revisões, e um treino fixo.
  const third = wd === 2 ? scheduleSkillBlock(main, iso, "Língua Inglesa", "Inglês: 1 texto técnico e as questões")
    : wd === 4 ? scheduleSkillBlock(main, iso, "Língua Portuguesa", "Português: 1 texto e as questões")
      : wd === 6 ? scheduleSkillBlock(main, iso, "Discursiva", "Discursiva: 1 caso prático")
        : scheduleContentBlock(main, iso, { skip: 1 }) || scheduleBlock(main, "mixed", "Questões certo/errado", "Proteção de dados");
  return [
    scheduleContentBlock(main, iso) || scheduleBlock(main, "practice", "Questões mistas", main.short),
    scheduleReviewBlock(main, iso),
    third
  ];
}

// Blocos do dia com os levados para outro dia: na origem o bloco fica no
// lugar dele, marcado como movido (não conta nas horas); no destino entra
// depois dos blocos do dia.
function scheduleDayBlocks(iso, sched = studiesState.schedule) {
  const base = scheduleBaseDayBlocks(iso, sched);
  const moves = (sched && sched.moves) || [];
  if (!moves.length) return base;
  const out = base.map((b, i) => {
    const m = moves.find((x) => x.from === iso && x.n === i + 1);
    return m ? { ...b, movedTo: m.to, moveId: m.id } : b;
  });
  if (out.length) moves.filter((m) => m.to === iso).forEach((m) => out.push({ ...m.block, moveId: m.id, movedFrom: m.from }));
  return out;
}
// Números dos blocos que contam no dia (sem os que foram para outro dia).
function scheduleCountedBlocks(blocks) {
  return blocks.map((b, i) => i + 1).filter((n) => !blocks[n - 1].movedTo);
}
function scheduleMoveOf(block) {
  return block && block.moveId ? ((studiesState.schedule && studiesState.schedule.moves) || []).find((m) => m.id === block.moveId) || null : null;
}
// Leva um bloco sem tema para outro dia. Um bloco que já veio de outro dia só
// muda de destino (e, se voltar para a origem, a mudança se desfaz).
function moveScheduleBlock(iso, n, to) {
  const sched = studiesState.schedule;
  const block = sched && scheduleDayBlocks(iso)[n - 1];
  if (!block || block.movedTo || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to === iso) return "Não deu para mudar esse bloco.";
  if (!scheduleBaseDayBlocks(to).length) return "Nesse dia não tem blocos no cronograma.";
  const prev = block.movedFrom && scheduleMoveOf(block);
  if (prev) {
    if (to === prev.from) sched.moves = sched.moves.filter((m) => m !== prev);
    else { prev.to = to; prev.done = false; }
  } else {
    const { track, label, kind, title, sub, taskId } = block;
    if (scheduleDoneOn(iso).includes(n)) toggleScheduleBlock(iso, n);
    sched.moves = [...(sched.moves || []), { id: makeId(), from: iso, n, to, done: false, block: { track, label, kind, title, sub, taskId } }];
  }
  const oldest = addDaysIso(today(), -SCHEDULE_DONE_KEEP_DAYS);
  sched.moves = sched.moves.filter((m) => m.from >= oldest || m.to >= oldest);
  if (!sched.moves.length) delete sched.moves;
  saveStudies();
  return "";
}
function undoScheduleBlockMove(id) {
  const sched = studiesState.schedule;
  if (!sched || !sched.moves) return;
  sched.moves = sched.moves.filter((m) => m.id !== id);
  if (!sched.moves.length) delete sched.moves;
  saveStudies();
}

function scheduleDoneOn(iso) {
  return (studiesState.schedule && studiesState.schedule.done[iso]) || [];
}
function toggleScheduleBlock(iso, n) {
  const sched = studiesState.schedule;
  if (!sched) return;
  const block = scheduleDayBlocks(iso)[n - 1];
  if (block && block.movedTo) return;
  const move = block && block.movedFrom && scheduleMoveOf(block);
  if (move) { move.done = !move.done; saveStudies(); return; }
  const list = new Set(scheduleDoneOn(iso));
  if (list.has(n)) list.delete(n); else list.add(n);
  if (list.size) sched.done[iso] = [...list].sort(); else delete sched.done[iso];
  const oldest = addDaysIso(today(), -SCHEDULE_DONE_KEEP_DAYS);
  Object.keys(sched.done).forEach((d) => { if (d < oldest) delete sched.done[d]; });
  saveStudies();
}

// ---- Editar: excluir uma prova e reorganizar as matérias ----
function scheduleTrackByPlan(planId) {
  return studiesState.schedule ? scheduleTracks().find((t) => t.planId === planId) || null : null;
}
function scheduleTrackOfExam(examId) {
  return studiesState.schedule ? scheduleTracks().find((t) => t.examId === examId) || null : null;
}
// Temas novos ainda por fazer, de hoje em diante (treinos ficam nos dias fixos).
function scheduleMovableTasks(track) {
  const iso = today();
  const list = track ? scheduleTrackTasks(track) : studiesState.tasks.filter((t) => t.date && studiesState.schedule.tracks.some((x) => x.planId === t.planId))
    .sort((x, y) => x.date.localeCompare(y.date) || x.createdAt - y.createdAt);
  // Na fila contínua só a fila anda: tema começado ou que ficou de outro dia fica onde está.
  const sched = studiesState.schedule;
  const fixed = isMixSchedule(sched) ? new Set((sched.carry || { ids: [] }).ids) : new Set();
  return list.filter((t) => !t.done && t.date >= iso && !scheduleIsSkill({ subject: studiesSubjectName(t.subject) })
    && !(isMixSchedule(sched) && (flowStarted(t) || fixed.has(t.id))));
}
// Matérias na ordem em que aparecem no cronograma (pelo primeiro tema).
function scheduleSubjectOrder(track) {
  const order = [];
  scheduleMovableTasks(track).forEach((t) => { if (!order.includes(t.subject)) order.push(t.subject); });
  return order;
}
// Põe as matérias na ordem pedida usando os mesmos dias que os temas já
// ocupavam: o ritmo não muda, só o que cai em cada dia.
function reorderScheduleSubjects(track, order) {
  const list = scheduleMovableTasks(track);
  const slots = list.map((t) => t.date).sort();
  const pos = (t) => { const i = order.indexOf(t.subject); return i < 0 ? order.length : i; };
  let moved = 0;
  list.slice().sort((x, y) => pos(x) - pos(y) || x.date.localeCompare(y.date) || x.createdAt - y.createdAt)
    .forEach((t, i) => { if (t.date !== slots[i]) { t.date = slots[i]; moved++; } });
  saveStudies();
  return moved;
}
function moveScheduleSubject(track, subject, step) {
  const order = scheduleSubjectOrder(track);
  const i = order.indexOf(subject);
  const j = i + step;
  if (i < 0 || j < 0 || j >= order.length) return 0;
  [order[i], order[j]] = [order[j], order[i]];
  return reorderScheduleSubjects(track, order);
}

// Tira uma prova do cronograma: o plano dela sai (assuntos pendentes saem;
// concluídos e revisões ficam) e a outra prova passa a ter as 3 horas, com os
// temas dela espalhados pelos dias que ficaram livres.
function removeScheduleTrack(planId) {
  const sched = studiesState.schedule;
  if (!sched) return;
  if (isMixSchedule(sched)) { mixRemoveTrack(planId); saveStudies(); return; }
  const plan = (studiesState.studyPlans || []).find((p) => p.id === planId);
  if (plan) removeStudyPlan(plan);
  sched.tracks.forEach((t, i) => { if (!t.key) t.key = i ? "an" : "tp"; });
  sched.tracks = sched.tracks.filter((t) => t.planId !== planId);
  if (!sched.tracks.length) studiesState.schedule = null;
  else {
    const [, rest] = schedulePair(sched);
    const only = schedulePhases(sched).find((p) => p.key === "only");
    const list = scheduleMovableTasks(rest);
    const days = only ? scheduleStudyDays(only.start, only.end, today()) : [];
    if (list.length && days.length) {
      const dates = scheduleAssign(list.length, days, "stack");
      list.forEach((t, i) => { t.date = dates[i]; });
    }
  }
  saveStudies();
}
// Excluir a prova pelo cronograma também a tira de Provas (o edital fica).
function deleteScheduleExam(planId) {
  const track = scheduleTrackByPlan(planId);
  if (!track) return false;
  const pending = studiesState.tasks.filter((t) => t.planId === planId && !t.done).length;
  const others = scheduleTracks().filter((t) => t.planId !== planId);
  const mix = isMixSchedule();
  const rest = !others.length ? " O cronograma fica vazio."
    : mix ? ` Os temas que também caem em ${others.map((t) => t.short).join(" ou ")} continuam; a fila usa os dias que ficaram livres.`
      : ` ${others[0].short} passa a ter as 3 horas por dia.`;
  if (!confirm(`Excluir a prova ${track.short}? ${mix ? "Os assuntos pendentes só dela saem" : plural(pending, "assunto pendente dela sai", "assuntos pendentes dela saem")} do cronograma; os concluídos, as revisões e o edital ficam.${rest}`)) return false;
  removeScheduleTrack(planId);
  studyLibState.exams = studyLibState.exams.filter((e) => e.id !== track.examId);
  studiesState.tasks.forEach((t) => { if (t.examId === track.examId) t.examId = ""; });
  saveStudyLib();
  saveStudies();
  return true;
}

function scheduleEditHtml() {
  if (isMixSchedule()) return mixEditHtml();
  const arrow = (track, subject, step, off) => `<button type="button" class="hj-btn" data-cr-move="${escapeHtml(track.planId)}|${escapeHtml(subject)}|${step}"${off ? " disabled" : ""} aria-label="${step < 0 ? "Subir" : "Descer"} matéria">${step < 0 ? "↑" : "↓"}</button>`;
  return `<div class="cr-edit">${scheduleTracks().map((track) => {
    const order = scheduleSubjectOrder(track);
    const tasks = scheduleMovableTasks(track);
    const rows = order.map((subject, i) => {
      const mine = tasks.filter((t) => t.subject === subject);
      return `<li>
        <span class="cr-edit-mat"><b>${escapeHtml(studiesSubjectName(subject) || "Sem matéria")}</b><small>${plural(mine.length, "tema", "temas")} · a partir de ${escapeHtml(formatShortDateBR(mine[0].date).slice(0, 5))}</small></span>
        <span class="cr-edit-arrows">${arrow(track, subject, -1, i === 0)}${arrow(track, subject, 1, i === order.length - 1)}</span>
      </li>`;
    }).join("");
    return `<section class="cr-edit-track t-${track.key}">
      <div class="cr-edit-head">
        <strong>${escapeHtml(track.short)}</strong><small>prova em ${escapeHtml(formatShortDateBR(track.date))}</small>
        <button type="button" class="exam-link danger" data-cr-del-track="${escapeHtml(track.planId)}">Excluir prova</button>
      </div>
      ${rows ? `<p class="cr-note">Ordem das matérias nos próximos dias. Use as setas para estudar uma matéria antes de outra: os temas trocam de dia, o ritmo continua o mesmo.</p><ol class="cr-edit-list">${rows}</ol>`
        : `<p class="hj-empty">Nenhum tema pendente com data daqui para a frente.</p>`}
    </section>`;
  }).join("")}</div>`;
}

// ---- Tela ----
const SCHEDULE_PHASE_TEXT = {
  both: (p) => `2 h de ${p.main.short} (tema novo e questões) e 1 h de ${p.other.short}. Domingo: revisão da semana e uma discursiva.`,
  finalA: (p) => `3 h só de ${p.main.short}: revisão geral, questões da banca, discursiva e um simulado completo. ${p.main.key === "tp" ? "A ANPD pausa." : ""}`,
  examA: (p) => `Prova ${p.main.short}.`,
  only: (p) => `3 h de ${p.main.short}: tema do dia, questões e revisões, e um treino fixo (inglês às terças, português às quintas, discursiva aos sábados).`,
  finalB: (p) => `Reta final ${p.main.short}: revisão geral e dois simulados completos.`,
  examB: (p) => `Prova ${p.main.short}.`
};
const SCHEDULE_PHASE_TITLE = { both: "Duas provas", finalA: "Reta final", examA: "Dia da prova", only: "Só", finalB: "Reta final", examB: "Dia da prova" };

// Bloco de uma etapa: os itens dela, e marcar qualquer um conta o bloco.
function scheduleStageItemsHtml(block, n, iso) {
  const task = block.stage && studiesState.tasks.find((t) => t.id === block.taskId);
  if (!task) return "";
  const items = task.stages[block.stage] || [];
  return `<div class="cr-items">${items.map((item, i) => `<label class="cr-item"><input type="checkbox" data-cr-item="${iso}|${n}|${escapeHtml(task.id)}|${block.stage}|${i}"${item.done ? " checked" : ""} /> <span>${escapeHtml(item.text)}</span></label>`).join("")}
    ${items.length > 1 ? `<small class="cr-items-note">Uma atividade já vale o bloco de hoje.</small>` : ""}</div>`;
}
// Bloco sem tema (revisões, questões mistas, simulado…): o próprio bloco vai
// para outro dia.
function scheduleBlockMoveHtml(iso, n) {
  const ref = `${iso}|${n}`;
  return `
    <div class="cr-move">
      <button type="button" class="hj-btn" data-cr-block-to="${ref}|${scheduleNextStudyDay(iso)}">Para o próximo dia de estudo</button>
      <label>Outro dia <input type="date" data-cr-block-date="${ref}" min="${today()}" /></label>
    </div>`;
}
function scheduleBlockHtml(block, n, iso, done) {
  const short = (d) => escapeHtml(formatShortDateBR(d).slice(0, 5));
  if (block.movedTo) {
    return `
    <div class="cr-block t-${block.track} moved">
      <div class="cr-slot">Bloco <b>${n}</b><small>1 h</small></div>
      <div class="cr-body">
        <span class="cr-mat">Foi para ${short(block.movedTo)}</span>
        <strong>${escapeHtml(block.title)}</strong>
        <div class="cr-links"><button type="button" class="exam-link" data-cr-block-undo="${escapeHtml(block.moveId)}">Trazer de volta</button></div>
      </div>
    </div>`;
  }
  // Tema novo, etapa e treino mudam o assunto de data; os outros blocos
  // (revisões, questões mistas…) vão inteiros para outro dia.
  const movable = scheduleMovable(block);
  // Na fila contínua o bloco de etapa não se reagenda: o que não for feito volta amanhã.
  const flowFixed = Boolean(block.stage && isMixSchedule());
  const key = movable ? block.taskId + "|" + (block.stage || "") : `b|${iso}|${n}`;
  return `
    <div class="cr-block t-${block.track}${done ? " done" : ""}">
      <div class="cr-slot">Bloco <b>${n}</b><small>1 h</small></div>
      <div class="cr-body">
        <span class="cr-mat">${escapeHtml(block.label)}${block.sub ? " · " + escapeHtml(block.sub) : ""}${block.movedFrom ? ` · veio de ${short(block.movedFrom)}` : ""}</span>
        <strong>${escapeHtml(block.title)}</strong>
        ${scheduleStageItemsHtml(block, n, iso)}
        <div class="cr-links">${scheduleReviewPickHtml(block)}${block.taskId ? `<button type="button" class="exam-link" data-cr-open="${escapeHtml(block.taskId)}">Abrir assunto</button>` : ""}${flowFixed ? "" : `<button type="button" class="exam-link" data-cr-resched="${escapeHtml(key)}" aria-expanded="${scheduleMoving === key}">Reagendar</button>`}</div>
        ${scheduleMoving === key ? (movable ? scheduleMoveHtml(block, iso) : scheduleBlockMoveHtml(iso, n)) : ""}
      </div>
      <button type="button" class="cr-check" data-cr-block="${iso}|${n}" aria-pressed="${done}" aria-label="Marcar bloco ${n} como feito">✓</button>
    </div>`;
}

function scheduleDayHtml(iso) {
  const blocks = scheduleDayBlocks(iso);
  const phase = schedulePhaseOn(iso);
  const counted = scheduleCountedBlocks(blocks);
  const done = counted.filter((n) => scheduleBlockDone(blocks[n - 1], iso, n));
  const label = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(dateOfIsoSafe(iso));
  const nav = `
    <div class="cr-daynav">
      <button type="button" class="hj-btn" data-cr-day="-1" aria-label="Dia anterior">‹</button>
      <h3>${escapeHtml(label.charAt(0).toUpperCase() + label.slice(1))}</h3>
      <button type="button" class="hj-btn" data-cr-day="1" aria-label="Próximo dia">›</button>
      ${iso !== today() ? `<button type="button" class="exam-link" data-cr-day="0">Voltar para hoje</button>` : `<span class="cr-hours">${done.length} de ${counted.length} h feitas</span>`}
    </div>`;
  const flow = isMixSchedule();
  if (phase && schedulePaused(iso)) {
    return nav + `<p class="cr-examday">⏸ Cronograma pausado neste dia. Os temas seguem a partir do próximo dia de estudo; as revisões que vencerem hoje esperam até você voltar.</p>
      ${iso >= today() ? `<div class="cr-links"><button type="button" class="hj-btn" data-cr-unpause="${escapeHtml(iso)}">Retomar este dia</button></div>` : ""}`;
  }
  if (!phase) return nav + `<p class="hj-empty">${iso < studiesState.schedule.start ? "O cronograma começa em " + escapeHtml(formatShortDateBR(studiesState.schedule.start)) + "." : "O cronograma terminou. Boa prova! 🎉"}</p>`;
  if (!blocks.length) return nav + `<p class="cr-examday">📝 Dia da prova ${escapeHtml(phase.main.short)}. Sem blocos hoje: descanse e confira o local.</p>`;
  return nav + `<div class="cr-blocks">${blocks.map((b, i) => scheduleBlockHtml(b, i + 1, iso, done.includes(i + 1))).join("")}</div>${flow && iso === today() ? flowPinHtml() : ""}${flow && iso >= today() ? schedulePauseHtml(iso) : ""}
    <p class="cr-note">${flow
      ? "Os blocos são uma ordem para o dia, sem cronômetro: leitura ou videoaula, as questões do tema e as revisões. Feitas as questões, o tema entra sozinho no ciclo de revisões. Não deu para fazer tudo? Não precisa reagendar: o que ficou vai para o próximo dia de estudo, somado ao tema novo dele."
      : 'Os blocos são uma divisão do dia, sem cronômetro: marque quando terminar. Não deu para fazer um? Toque em "Reagendar" e escolha outro dia. As etapas e as questões de cada assunto ficam em "Abrir assunto".'}</p>`;
}

function scheduleWeekHtml(iso) {
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(iso, i));
  const cell = (b) => b ? `<div class="cr-cell t-${b.track}${b.movedTo ? " moved" : ""}">${b.movedTo ? `<small>foi para ${escapeHtml(formatShortDateBR(b.movedTo).slice(0, 5))}</small> ` : b.movedFrom ? "<small>reagendado</small> " : ""}${b.stage ? `<small>${escapeHtml(scheduleStageText(b.stage))}</small> ` : ""}${escapeHtml(b.title)}</div>` : "";
  const rows = days.map((d) => {
    const blocks = scheduleDayBlocks(d);
    const phase = schedulePhaseOn(d);
    const wd = new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(dateOfIsoSafe(d)).replace(".", "");
    // Blocos que vieram de outro dia entram na última coluna.
    const body = blocks.length ? blocks.slice(0, 3).map((b, i) => `<td>${cell(b)}${i === 2 ? blocks.slice(3).map(cell).join("") : ""}</td>`).join("")
      : `<td colspan="3"><div class="cr-cell t-rv">${phase && /^exam/.test(phase.key) ? "📝 Prova " + escapeHtml(phase.main.short) : phase && schedulePaused(d) ? "⏸ Pausado" : "—"}</div></td>`;
    return `<tr class="${d === today() ? "today" : ""}"><th scope="row">${escapeHtml(wd)} ${escapeHtml(formatShortDateBR(d).slice(0, 5))}</th>${body}</tr>`;
  }).join("");
  return `
    <div class="cr-daynav">
      <button type="button" class="hj-btn" data-cr-day="-7" aria-label="Semana anterior">‹</button>
      <h3>${escapeHtml(formatShortDate(days[0]))} a ${escapeHtml(formatShortDate(days[6]))}</h3>
      <button type="button" class="hj-btn" data-cr-day="7" aria-label="Próxima semana">›</button>
      ${iso !== today() ? `<button type="button" class="exam-link" data-cr-day="0">Voltar para hoje</button>` : ""}
    </div>
    <div class="cr-legend">${scheduleTracks().map((t) => `<span class="t-${t.key}">${escapeHtml(t.short)}</span>`).join("")}<span class="t-rv">Revisão</span></div>
    <div class="cr-week"><table><thead><tr><th>Dia</th><th>Bloco 1</th><th>Bloco 2</th><th>Bloco 3</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// Lista corrida dos próximos 14 dias, um cartão por dia com os blocos em ordem.
function scheduleListHtml() {
  const start = today();
  const cell = (b) => `<li class="cr-cell t-${b.track}${b.movedTo ? " moved" : ""}">${b.movedTo ? `<small>foi para ${escapeHtml(formatShortDateBR(b.movedTo).slice(0, 5))}</small> ` : b.movedFrom ? "<small>reagendado</small> " : ""}${b.stage ? `<small>${escapeHtml(scheduleStageText(b.stage))}</small> ` : ""}${escapeHtml(b.title)}</li>`;
  const days = Array.from({ length: 14 }, (_, i) => addDaysIso(start, i)).map((d) => {
    const blocks = scheduleDayBlocks(d);
    const phase = schedulePhaseOn(d);
    if (!phase) return "";
    const label = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "short" }).format(dateOfIsoSafe(d));
    const body = schedulePaused(d) ? `<p class="cr-note">⏸ Pausado</p>`
      : blocks.length ? `<ul class="cr-list-blocks">${blocks.map(cell).join("")}</ul>`
      : `<p class="cr-note">${/^exam/.test(phase.key) ? "📝 Prova " + escapeHtml(phase.main.short) : "—"}</p>`;
    return `<div class="cr-list-day${d === start ? " today" : ""}"><h4>${escapeHtml(label.charAt(0).toUpperCase() + label.slice(1))}${d === start ? " · hoje" : ""}</h4>${body}</div>`;
  }).join("");
  return days || `<p class="hj-empty">O cronograma terminou. Boa prova! 🎉</p>`;
}

function schedulePhasesHtml() {
  if (isMixSchedule()) return mixPhasesHtml();
  const iso = today();
  return `<div class="cr-phases">${schedulePhases().map((p) => {
    const exam = p.key === "examA" || p.key === "examB";
    if (exam) return `<div class="cr-milestone t-${p.main.key}"><i></i>${escapeHtml(formatShortDateBR(p.start))} · Prova ${escapeHtml(p.main.short)}</div>`;
    const title = p.key === "only" ? `Só ${p.main.short}` : p.key === "both" ? `${p.main.short} + ${p.other.short}` : `${SCHEDULE_PHASE_TITLE[p.key]} ${p.main.short}`;
    const split = p.key === "both" ? `<i class="t-${p.main.key}" style="width:66.6%"></i><i class="t-${p.other.key}" style="width:33.4%"></i>`
      : p.key === "only" ? `<i class="t-${p.main.key}" style="width:100%"></i>` : `<i class="t-rv" style="width:100%"></i>`;
    return `<div class="cr-phase${iso >= p.start && iso <= p.end ? " now" : ""}">
      <span class="cr-when">${escapeHtml(formatShortDateBR(p.start).slice(0, 5))} – ${escapeHtml(formatShortDateBR(p.end).slice(0, 5))}</span>
      <div><strong>${escapeHtml(title)}</strong><div class="cr-split">${split}</div><p>${escapeHtml(SCHEDULE_PHASE_TEXT[p.key](p))}</p></div>
    </div>`;
  }).join("")}</div>`;
}

function scheduleExamCardsHtml() {
  if (isMixSchedule()) return mixExamCardsHtml();
  return `<div class="cr-exams">${scheduleTracks().map((t) => {
    const list = studiesState.tasks.filter((x) => x.planId === t.planId);
    const done = list.filter((x) => x.done).length;
    const dated = list.filter((x) => x.date).length;
    const days = daysUntil(t.date);
    const edital = studiesState.editalHistory.find((h) => h.id === t.editalId);
    const sim = edital && /simulad/i.test(edital.examName || "");
    return `<div class="cr-exam t-${t.key}">
      <div class="cr-exam-top"><strong>${escapeHtml(t.short)}</strong><b>${days > 0 ? plural(days, "dia", "dias") : days === 0 ? "hoje" : "feita"}</b></div>
      <small>Prova em ${escapeHtml(formatShortDateBR(t.date))}${sim ? ` <span class="cr-sim">edital simulado</span>` : ""}</small>
      <div class="exam-plan-bar"><span style="width:${list.length ? Math.round((done / list.length) * 100) : 0}%"></span></div>
      <small>${done} de ${plural(list.length, "assunto", "assuntos")} · ${dated} com data</small>
    </div>`;
  }).join("")}</div>`;
}

function renderStudySchedule() {
  const panel = $("#studiesPanelSchedule");
  if (!panel) return;
  mixEnsureStageDates();
  const sched = studiesState.schedule;
  const names = sched ? (isMixSchedule() ? mixTracks() : scheduleTracks()).map((t) => t.short).join(", ").replace(/, ([^,]*)$/, " e $1") : "a AGU e a ANPD";
  const head = `
    <div class="studies-top"><div class="studies-brand"><span class="studies-r lg">r</span><div>
      <h2>Cronograma</h2><p>3 horas por dia em 3 blocos de 1 hora, para ${escapeHtml(names)}.</p>
    </div></div></div>`;
  if (!sched) {
    panel.innerHTML = head + mixIntroHtml(false);
    return;
  }
  const iso = scheduleDate || today();
  const behind = scheduleBehind();
  const views = [["day", "Dia"], ["week", "Semana"], ["list", "Próximos"], ["phases", "Fases"], ["edit", "Editar"]];
  panel.innerHTML = head + scheduleExamCardsHtml() + (isMixSchedule() ? flowPaceHtml() : "") + `
    <div class="cr-views" role="tablist">${views.map(([k, l]) => `<button type="button" role="tab" data-cr-view="${k}" aria-selected="${scheduleView === k}">${l}</button>`).join("")}</div>
    <section class="hj-card">${scheduleView === "week" ? scheduleWeekHtml(iso) : scheduleView === "list" ? scheduleListHtml() : scheduleView === "phases" ? schedulePhasesHtml() : scheduleView === "edit" ? scheduleEditHtml() : scheduleDayHtml(iso)}</section>
    <div class="cr-actions">
      ${behind ? `<button type="button" class="hj-btn primary" data-cr-replan>Replanejar ${plural(behind, "tema atrasado", "temas atrasados")}</button>` : ""}
      ${isMixSchedule() ? `<button type="button" class="hj-btn${behind ? "" : " primary"}" data-cr-restart>Reformular a partir de amanhã</button>` : ""}
      <button type="button" class="exam-link" data-cr-edital>Ver os editais</button>
      <button type="button" class="exam-link" data-cr-remove>Desfazer cronograma</button>
    </div>${isMixSchedule() ? "" : mixIntroHtml(true)}`;
}

// ---- Cronograma do dia no Hoje ----
// Os blocos de hoje aparecem no cartão da aba Hoje dos Estudos e no quadro
// "Estudo de hoje" da tela Hoje, com o mesmo ✓ e as mesmas atividades do
// cronograma: marcar num lugar marca no outro.
function scheduleTodayState() {
  if (!studiesState.schedule) return null;
  mixEnsureStageDates();
  const iso = today();
  const blocks = scheduleDayBlocks(iso);
  if (!blocks.length) return null;
  const counted = scheduleCountedBlocks(blocks);
  const done = counted.filter((n) => scheduleBlockDone(blocks[n - 1], iso, n));
  return { iso, blocks, counted, done };
}
// Assuntos cujas atividades de hoje já estão num bloco do cronograma (o Hoje
// não repete o cartão deles).
function scheduleTodayTaskIds() {
  const st = scheduleTodayState();
  return new Set(st ? st.blocks.filter((b) => !b.movedTo && b.stage && b.taskId).map((b) => b.taskId) : []);
}
// ---- Etapas do cronograma e revisões ----
// No cronograma uma atividade já vale o bloco da etapa; então o tema fica
// pronto (e as revisões entram) quando cada etapa tem pelo menos uma feita.
function scheduleTaskStagesCovered(task) {
  const sched = studiesState.schedule;
  if (!sched || !isMixSchedule(sched) || !mixContentTasks(sched).includes(task)) return false;
  const stages = STUDY_STAGE_KEYS.filter((k) => (task.stages[k] || []).length);
  return stages.length > 0 && stages.every((k) => task.stages[k].some((i) => i.done));
}
// ✓ do bloco: bloco de etapa marca (ou desmarca) as atividades dela, para o
// tema andar e chegar às revisões; os outros blocos só se marcam.
function checkScheduleBlock(iso, n) {
  const block = scheduleDayBlocks(iso)[n - 1];
  const task = block && !block.movedTo && block.stage && studiesState.tasks.find((t) => t.id === block.taskId);
  if (!task) { toggleScheduleBlock(iso, n); return; }
  const items = task.stages[block.stage] || [];
  const listed = scheduleDoneOn(iso).includes(n);
  if (!scheduleBlockDone(block, iso, n)) {
    items.forEach((i) => { i.done = true; });
    if (!listed) toggleScheduleBlock(iso, n);
  } else {
    if (!task.done) items.forEach((i) => { i.done = false; });
    if (listed) toggleScheduleBlock(iso, n);
  }
  onStudyStageItemChanged(task);
}

// ---- Blocos do cronograma nos horários do dia ----
// Bloco sem etapa (revisões, questões mistas, treino…) vira um "pedaço" do
// Hoje, como os itens de estudo: arrasta para Manhã/Trabalho/Noite e ganha
// horário. Fica em `sched.place[dia][n]`, com o título para não passar para
// outro bloco se o dia mudar. Bloco de etapa usa os próprios itens (campos
// `slot` e `time` do item, os mesmos da Rotina).
function schedulePlaceOf(iso, n, block) {
  const p = (((studiesState.schedule || {}).place || {})[iso] || {})[n];
  return p && (!p.title || p.title === block.title) ? p : null;
}
function scheduleBlockPieces() {
  const st = scheduleTodayState();
  if (!st) return [];
  return st.blocks.map((block, i) => ({ block, n: i + 1 })).filter(({ block }) => !block.movedTo && !block.stage).map(({ block, n }) => {
    const place = schedulePlaceOf(st.iso, n, block) || {};
    return {
      kind: "block", key: `b|${st.iso}|${n}`, block, n, date: st.iso,
      slot: studyPieceSlotOk(place.slot, st.iso) ? place.slot : "", time: place.time || "",
      done: st.done.includes(n), title: block.title, sub: `Cronograma · bloco ${n}${block.sub ? " · " + block.sub : ""}`
    };
  });
}
// Grava parte do dia e horário do bloco; mudar o dia reagenda pelo cronograma.
function setScheduleBlockWhen(p, { date, slot, time }) {
  const sched = studiesState.schedule;
  if (!sched) return false;
  const day = (sched.place || {})[p.date] || {};
  if (date && date !== p.date) {
    delete day[p.n];
    if (scheduleMovable(p.block)) rescheduleStudyTask(p.block.taskId + "|", date);
    else {
      const error = moveScheduleBlock(p.date, p.n, date);
      if (error) { showToast(error); return false; }
    }
  } else {
    const cur = day[p.n] && day[p.n].title === p.block.title ? day[p.n] : {};
    const next = { slot: slot !== undefined ? slot : cur.slot || "", time: time !== undefined ? time : cur.time || "" };
    if (next.slot || next.time) day[p.n] = { ...(next.slot ? { slot: next.slot } : {}), ...(next.time ? { time: next.time } : {}), title: p.block.title };
    else delete day[p.n];
  }
  const place = { ...(sched.place || {}), [p.date]: day };
  const oldest = addDaysIso(today(), -7);
  Object.keys(place).forEach((d) => { if (d < oldest || !Object.keys(place[d]).length) delete place[d]; });
  if (Object.keys(place).length) sched.place = place; else delete sched.place;
  saveStudies();
  render();
  return true;
}
// Item de etapa marcado fora do cronograma (no bloco da Rotina): o bloco do
// dia acompanha.
function scheduleSyncStageBlock(task, stage) {
  const st = scheduleTodayState();
  if (!st) return;
  const any = (task.stages[stage] || []).some((i) => i.done);
  st.blocks.forEach((b, i) => {
    if (b.movedTo || b.taskId !== task.id || b.stage !== stage) return;
    if (any !== scheduleDoneOn(st.iso).includes(i + 1)) toggleScheduleBlock(st.iso, i + 1);
  });
}
function schedulePlacedLabel(slot, time, iso) {
  const block = slot && routineBlocksFor(iso).find((b) => b.id === slot);
  return block || time ? `<span class="crt-placed">📍 ${escapeHtml([block ? block.short : "", time].filter(Boolean).join(" · "))}</span>` : "";
}
// `routine`: na tela Hoje em blocos, os blocos e os itens arrastam para a
// Rotina e um toque abre "Quando fazer".
function scheduleTodayListHtml(st, { routine = false } = {}) {
  const pieces = routine ? new Map(studyPieces().concat(scheduleBlockPieces()).map((p) => [p.key, p])) : new Map();
  const blocks = routine ? routineBlocksFor(st.iso) : null;
  return `<ol class="crt-list">${st.blocks.map((b, i) => {
    if (b.movedTo) return "";
    const n = i + 1;
    const done = st.done.includes(n);
    const task = b.stage && studiesState.tasks.find((t) => t.id === b.taskId);
    const items = task ? (task.stages[b.stage] || []) : [];
    const self = pieces.get(`b|${st.iso}|${n}`);
    const itemHtml = (item, k) => {
      const p = pieces.get(`i|${task.id}|${b.stage}|${k}`);
      if (p && !p.slot) return studyPieceHtml(p, { compact: true, moveTo: blocks });
      return `<label class="cr-item"><input type="checkbox" data-crt-item="${st.iso}|${n}|${escapeHtml(task.id)}|${b.stage}|${k}"${item.done ? " checked" : ""} /> <span>${escapeHtml(item.text)}</span>${p ? schedulePlacedLabel(p.slot, p.time, st.iso) : schedulePlacedLabel(item.slot, item.time, st.iso)}</label>`;
    };
    const head = `<small>Bloco ${n} · ${escapeHtml(b.label)}${b.stage ? " · " + escapeHtml(scheduleStageText(b.stage)) : b.sub ? " · " + escapeHtml(b.sub) : ""}</small>`;
    const title = self && !self.slot
      ? `<button type="button" class="crt-when" data-piece-when="${escapeHtml(self.key)}" title="Escolher parte do dia e horário">${self.time ? `<span class="sp-time">${escapeHtml(self.time)}</span>` : ""}<b>${escapeHtml(b.title)}</b></button>`
      : `<b>${escapeHtml(b.title)}</b>`;
    return `<li class="crt-block t-${b.track}${done ? " done" : ""}"${self && !self.slot ? ` draggable="true" data-piece="${escapeHtml(self.key)}"` : ""}>
      <button type="button" class="cr-check" data-crt-block="${st.iso}|${n}" aria-pressed="${done}" aria-label="Marcar bloco ${n} como feito">✓</button>
      <div class="crt-body">
        ${head}
        ${title}${self && self.slot ? schedulePlacedLabel(self.slot, self.time, st.iso) : ""}
        ${self && !self.slot ? studyPieceMoveHtml(self, blocks) : ""}
        ${items.length ? `<div class="cr-items">${items.map(itemHtml).join("")}</div>` : ""}
        ${self && self.slot ? "" : scheduleReviewPickHtml(b)}
      </div>
    </li>`;
  }).join("")}</ol>`;
}
// Bloco "Revisões do dia": abre a janela para escolher o tema revisado e
// contar como foi (16-estudos-revisoes.js).
function scheduleReviewPickHtml(block) {
  if (!block || block.kind !== "review" || block.taskId || block.movedTo) return "";
  return `<button type="button" class="exam-link cr-review-pick" data-review-pick>🔁 Registrar revisão</button>`;
}
// Cartão curto na aba Hoje dos Estudos.
function scheduleTodayCardHtml() {
  const st = scheduleTodayState();
  if (!st) return "";
  return `
    <section class="hj-card cr-today">
      <div class="hj-card-head"><h3>🗓 Cronograma de hoje</h3><span>${st.done.length} de ${st.counted.length} blocos feitos</span></div>
      ${scheduleTodayListHtml(st)}
      <button type="button" class="hj-btn" data-hj-tab="schedule">Abrir cronograma</button>
    </section>`;
}
// Mesmo bloco no quadro "Estudo de hoje" da tela Hoje.
function scheduleRoutineHtml() {
  const st = scheduleTodayState();
  if (!st) return "";
  const routine = routineUsesLayout();
  return `
    <div class="cr-today crt-routine">
      <div class="day-studies-head"><span aria-hidden="true">🗓</span> <strong>Cronograma de hoje</strong><span class="crt-count">${st.done.length} de ${plural(st.counted.length, "bloco", "blocos")}</span></div>
      ${routine ? `<p class="crt-hint">Arraste um bloco ou atividade para Manhã, Trabalho ou Noite, ou toque nele para marcar o horário.</p>` : ""}
      ${scheduleTodayListHtml(st, { routine })}
      <button type="button" class="day-reviews-link" data-crt-open>Abrir cronograma ›</button>
    </div>`;
}
// Marcar uma atividade de etapa: uma já vale o bloco do dia; sem nenhuma,
// o bloco desmarca.
function setScheduleStageItem(iso, n, taskId, stage, idx, checked) {
  const task = studiesState.tasks.find((t) => t.id === taskId);
  const item = task && task.stages[stage] && task.stages[stage][Number(idx)];
  if (!item) return;
  item.done = checked;
  const any = task.stages[stage].some((i) => i.done);
  if (any !== scheduleDoneOn(iso).includes(n)) toggleScheduleBlock(iso, n);
  onStudyStageItemChanged(task);
}
function initScheduleToday(root) {
  if (!root) return;
  root.addEventListener("change", (e) => {
    const box = e.target.closest("[data-crt-item]");
    if (!box) return;
    const [iso, n, taskId, stage, idx] = box.dataset.crtItem.split("|");
    setScheduleStageItem(iso, Number(n), taskId, stage, idx, box.checked);
  });
  root.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-crt-block], [data-crt-open]");
    if (!btn) return;
    if (btn.dataset.crtOpen !== undefined) {
      currentView = "studies";
      studiesTab = "schedule";
      return render();
    }
    const [iso, n] = btn.dataset.crtBlock.split("|");
    checkScheduleBlock(iso, Number(n));
    studyRerender();
  });
}

function scheduleRerender() {
  renderStudies();
  renderCalendar();
}

function scheduleBlockMoved(iso, n, to) {
  const title = (scheduleDayBlocks(iso)[n - 1] || {}).title || "Bloco";
  const error = moveScheduleBlock(iso, n, to);
  if (error) return showToast(error);
  scheduleMoving = "";
  scheduleRerender();
  showToast(`"${title}" foi para ${formatShortDateBR(to)}.`);
}

function initStudySchedule() {
  const panel = $("#studiesPanelSchedule");
  if (!panel) return;
  panel.addEventListener("change", (e) => {
    const input = e.target.closest("[data-cr-move-date]");
    if (input) {
      if (!input.value) return;
      const task = rescheduleStudyTask(input.dataset.crMoveDate, input.value);
      scheduleMoving = "";
      scheduleRerender();
      if (task) showToast(`"${task.title}" foi para ${formatShortDateBR(input.value)}.`);
      return;
    }
    const swap = e.target.closest("[data-cr-swap-select]");
    if (swap && scheduleSwap) {
      scheduleSwap.editalId = swap.value;
      return scheduleRerender();
    }
    const day = e.target.closest("[data-cr-block-date]");
    if (day) {
      if (!day.value) return;
      const [iso, n] = day.dataset.crBlockDate.split("|");
      return scheduleBlockMoved(iso, Number(n), day.value);
    }
    const box = e.target.closest("[data-cr-item]");
    if (!box) return;
    const [iso, n, taskId, stage, idx] = box.dataset.crItem.split("|");
    setScheduleStageItem(iso, Number(n), taskId, stage, idx, box.checked);
  });
  panel.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const d = btn.dataset;
    if (d.crCreateMix !== undefined || d.crSwitch !== undefined || d.crCreate !== undefined) {
      if (d.crSwitch !== undefined && !confirm("Trocar o cronograma atual pelo de AGU + ANPD? Os assuntos já começados ficam.")) return;
      try {
        const r = d.crSwitch !== undefined ? switchToMixSchedule() : d.crCreate !== undefined ? createStudySchedule() : createMixSchedule();
        scheduleView = "day";
        scheduleDate = "";
        scheduleRerender();
        showToast(`Cronograma criado: ${plural(r.total, "assunto", "assuntos")}, ${r.dated} com data.`);
      } catch (error) {
        alert(error.message);
      }
      return;
    }
    if (d.crRestart !== undefined) {
      if (!confirm("Reformular o cronograma a partir de amanhã? Hoje fica como está, o que você já registrou continua, os temas atrasados voltam para a fila e as revisões vencidas se espalham (até 3 por dia).")) return;
      const r = flowRestartTomorrow();
      scheduleRerender();
      return showToast(`Cronograma refeito a partir de amanhã: ${plural(r.queued + r.late, "tema reorganizado", "temas reorganizados")}${r.reviews.reviews ? `, ${plural(r.reviews.reviews, "revisão vencida espalhada", "revisões vencidas espalhadas")} até ${formatShortDateBR(r.reviews.last)}` : ""}.`);
    }
    if (d.crView) { scheduleView = d.crView; return renderStudySchedule(); }
    if (d.crPin !== undefined) {
      const select = panel.querySelector("[data-cr-pin-select]");
      const task = select && flowPinToday(select.value);
      scheduleRerender();
      return task && showToast(`"${task.title}" é o tema de hoje; o resto da fila andou.`);
    }
    if (d.crPause !== undefined || d.crUnpause) {
      const day = d.crUnpause || (panel.querySelector("[data-cr-pause-date]") || {}).value || "";
      if (!setSchedulePause(day, !d.crUnpause)) return alert("Escolha hoje ou um dia que ainda não chegou.");
      scheduleRerender();
      return showToast(d.crUnpause ? `Cronograma de volta em ${formatShortDateBR(day)}.` : `Cronograma pausado em ${formatShortDateBR(day)}; a fila andou um dia.`);
    }
    if (d.crDay !== undefined) {
      const step = Number(d.crDay);
      scheduleDate = step ? addDaysIso(scheduleDate || today(), step) : "";
      if (scheduleDate === today()) scheduleDate = "";
      return renderStudySchedule();
    }
    if (d.crBlock) {
      const [iso, n] = d.crBlock.split("|");
      checkScheduleBlock(iso, Number(n));
      return renderStudySchedule();
    }
    if (d.crResched) {
      scheduleMoving = scheduleMoving === d.crResched ? "" : d.crResched;
      return renderStudySchedule();
    }
    if (d.crMoveTo) {
      const parts = d.crMoveTo.split("|");
      const date = parts.pop();
      const task = rescheduleStudyTask(parts.join("|"), date);
      scheduleMoving = "";
      scheduleRerender();
      return task && showToast(`"${task.title}" foi para ${formatShortDateBR(date)}.`);
    }
    if (d.crBlockTo) {
      const [iso, n, to] = d.crBlockTo.split("|");
      return scheduleBlockMoved(iso, Number(n), to);
    }
    if (d.crBlockUndo) {
      undoScheduleBlockMove(d.crBlockUndo);
      scheduleRerender();
      return showToast("O bloco voltou para o dia dele.");
    }
    if (d.crPush) {
      const moved = pushStudyScheduleFrom(d.crPush);
      scheduleMoving = "";
      scheduleRerender();
      return showToast(`${plural(moved, "assunto adiado", "assuntos adiados")}: este e os seguintes andaram um dia de estudo.`);
    }
    if (d.crOpen) {
      const task = studiesState.tasks.find((t) => t.id === d.crOpen);
      return task && openStudiesModal(task);
    }
    if (d.crReplan !== undefined) {
      const moved = replanStudySchedule();
      scheduleRerender();
      return showToast(moved ? `${plural(moved, "tema mudou", "temas mudaram")} de data, a partir de hoje.` : "Nada para replanejar.");
    }
    if (d.crSwap) {
      scheduleSwap = scheduleSwap && scheduleSwap.planId === d.crSwap ? null : { planId: d.crSwap, editalId: "" };
      return scheduleRerender();
    }
    if (d.crSwapCancel !== undefined) {
      scheduleSwap = null;
      return scheduleRerender();
    }
    if (d.crSwapApply !== undefined && scheduleSwap) {
      const track = mixTracks().find((t) => t.planId === scheduleSwap.planId);
      const r = applyScheduleSwap(scheduleSwap.planId, scheduleSwap.editalId);
      scheduleSwap = null;
      scheduleRerender();
      if (!r) return showToast("Não deu para trocar: escolha o edital oficial de novo.");
      return showToast(`${track ? track.short : "Prova"} com o edital oficial: ${plural(r.kept, "tema continua", "temas continuam")}, ${plural(r.created, "tema novo", "temas novos")}${r.dropped ? `, ${plural(r.dropped, "tema pendente saiu", "temas pendentes saíram")}` : ""}.`);
    }
    if (d.crRank) {
      const [planId, step] = d.crRank.split("|");
      const moved = mixMoveTrack(planId, Number(step));
      scheduleRerender();
      return showToast(`Ordem das provas: ${mixTracks().map((t) => t.short).join(", ")}.${moved ? " " + plural(moved, "tema mudou", "temas mudaram") + " de dia." : ""}`);
    }
    if (d.crMove) {
      const [planId, subject, step] = d.crMove.split("|");
      const track = planId === "all" ? null : scheduleTrackByPlan(planId);
      if (!track && planId !== "all") return;
      const moved = moveScheduleSubject(track, subject, Number(step));
      scheduleRerender();
      return showToast(moved ? `${studiesSubjectName(subject) || "Matéria"} ${Number(step) < 0 ? "subiu" : "desceu"}: ${plural(moved, "tema mudou", "temas mudaram")} de dia.` : "A ordem já era essa.");
    }
    if (d.crDelTrack) {
      if (!deleteScheduleExam(d.crDelTrack)) return;
      if (!studiesState.schedule) scheduleView = "day";
      scheduleRerender();
      return showToast("Prova excluída do cronograma.");
    }
    if (d.crEdital !== undefined) return setStudiesTab("exams", "edital");
    if (d.crRemove !== undefined) {
      const ids = new Set(studiesState.schedule.tracks.map((t) => t.planId));
      const pending = studiesState.tasks.filter((t) => ids.has(t.planId) && !t.done).length;
      if (!confirm(`Desfazer o cronograma? ${plural(pending, "assunto pendente sai", "assuntos pendentes saem")}; os concluídos, as revisões, os editais e as provas ficam.`)) return;
      removeStudySchedule();
      scheduleRerender();
      showToast("Cronograma desfeito.");
    }
  });
}
// ==================== Estudos · Hoje ====================
// Primeira aba dos Estudos: o que fazer agora, no método de sempre (etapas e
// revisões). Mostra a contagem das provas, a fila de revisões, os assuntos em
// andamento com o próximo item, os próximos temas da prova mais próxima e a
// reta final (temas fracos perto da prova). Revisão de julgado abre o cartão.
// No rodapé: horário do aviso das revisões e "Recomeçar Estudos do zero".
const STUDY_FINAL_STRETCH_DAYS = 21;

function studyUpcomingExams() {
  const now = today();
  return studyLibState.exams
    .filter((e) => e.status === "agendada" && e.date && e.date >= now)
    .sort((a, b) => a.date.localeCompare(b.date));
}
function studyExamEdital(exam) {
  return exam && exam.editalId ? studiesState.editalHistory.find((h) => h.id === exam.editalId) || null : null;
}
function studyExamLabel(exam) {
  const edital = studyExamEdital(exam);
  return (edital && edital.short) || exam.name;
}
function studyTaskByTitle(title) {
  const key = normalizeSearchText(title);
  return studiesState.tasks.find((t) => normalizeSearchText(t.title) === key) || null;
}
function studyTopicByTitle(title) {
  const key = normalizeSearchText(title);
  return studiesState.reviewTopics.find((t) => normalizeSearchText(t.title) === key) || null;
}
function studyTaskStarted(task) {
  return task.done || (task.questions || []).length > 0 || STUDY_STAGE_KEYS.some((k) => (task.stages[k] || []).some((i) => i.done));
}
function studyNextItem(task) {
  for (const k of STUDY_STAGE_KEYS) {
    const idx = (task.stages[k] || []).findIndex((i) => !i.done);
    if (idx >= 0) return { stage: k, idx, item: task.stages[k][idx] };
  }
  return null;
}

// Tema do edital: em que pé está (não começado, em andamento, em revisão...).
function studyEditalTopicState(topic) {
  const task = studyTaskByTitle(topic.aka || topic.title);
  const review = (task && studyTaskReviewTopic(task)) || studyTopicByTitle(topic.aka || topic.title);
  const trail = task || review ? studyTrail(task, review) : null;
  return { task, review, trail, started: Boolean((task && studyTaskStarted(task)) || review) };
}

function studyWeakness(state) {
  const graded = state.review ? state.review.reviews.filter((r) => r.done && r.grade) : [];
  const lastGrade = graded.length ? graded[graded.length - 1].grade : "";
  const acc = state.task ? studyAccuracy([state.task]) : { total: 0, pct: null };
  const reasons = [];
  if (lastGrade === "mal") reasons.push("última revisão: fui mal");
  else if (lastGrade === "medio") reasons.push("última revisão: mais ou menos");
  if (acc.total >= 5 && acc.pct < 70) reasons.push(`${acc.pct}% de acerto`);
  return reasons;
}

function renderStudiesToday() {
  const panel = $("#studiesPanelToday");
  if (!panel) return;
  const now = today();
  const exams = studyUpcomingExams();
  const nextExam = exams.find((e) => studyExamEdital(e)) || null;
  const edital = studyExamEdital(nextExam);
  const dateLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());

  const examsHtml = exams.length ? `<div class="hj-exams">${exams.slice(0, 4).map((e) => {
    const days = daysUntil(e.date);
    const final = days <= STUDY_FINAL_STRETCH_DAYS;
    return `<div class="hj-exam${final ? " final" : ""}"><b>${days === 0 ? "Hoje" : days === 1 ? "Amanhã" : days + " dias"}</b><span>${escapeHtml(studyExamLabel(e))}</span><small>${escapeHtml(formatDate(e.date))}${final ? " · reta final" : ""}</small></div>`;
  }).join("")}</div>` : "";

  // 1. Revisões
  const reviews = reviewEntries((r) => !r.done && r.dueDate <= now);
  const reviewsHtml = reviews.length
    ? `<ul class="hj-list">${reviews.slice(0, 12).map(({ topic, review, stageIndex }) => {
        const owner = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
        const juris = owner && owner.kind === "juris";
        return `
        <li class="${review.dueDate < now ? "late" : ""}${juris ? " is-juris" : ""}">
          <div><b>${juris ? "⚖️ " : ""}${escapeHtml(topic.title)}</b><small>${escapeHtml(topic.subject)} · ${escapeHtml(review.stage)} · ${review.dueDate < now ? "atrasada desde " + escapeHtml(formatDate(review.dueDate)) : "hoje"}</small></div>
          <button type="button" class="hj-btn primary" data-hj-review="${escapeHtml(topic.id)}|${stageIndex}">${juris ? "Abrir cartão" : "Revisar"}</button>
        </li>`;
      }).join("")}</ul>${reviews.length > 12 ? `<p class="hj-more">e mais ${reviews.length - 12}. Filtre "Revisão atrasada" em Atividades para ver todas.</p>` : ""}`
    : `<p class="hj-empty">Nenhuma revisão para hoje. 🎉</p>`;

  // 2. Continuar
  const doing = studiesState.tasks
    .filter((t) => !t.done && studyNextItem(t) && (studyTaskStarted(t) || (t.date && t.date <= now)))
    .sort((a, b) => Number(studyTaskStarted(b)) - Number(studyTaskStarted(a)) || (a.date || "9999").localeCompare(b.date || "9999"));
  const tagIndex = editalTagIndex();
  const doingHtml = doing.length
    ? `<ul class="hj-list">${doing.slice(0, 6).map((t) => {
        const next = studyNextItem(t);
        return `<li>
          <div>
            <b>${escapeHtml(t.title)}</b>
            <small>${escapeHtml(studiesSubjectName(t.subject) || "Sem matéria")} · ${escapeHtml(studyStageTitle(next.stage))}</small>
            <label class="hj-next"><input type="checkbox" data-hj-item="${escapeHtml(t.id)}|${next.stage}|${next.idx}" /> <span>${escapeHtml(next.item.text)}</span></label>
            <div class="hj-tags">${editalTagsHtml(tagIndex, t.title)}${studyAccuracyChip(t)}</div>
          </div>
          <div class="hj-actions">
            ${next.stage === "solidificacao" ? `<button type="button" class="hj-btn" data-hj-questions="${escapeHtml(t.id)}">＋ Questões</button>` : ""}
            <button type="button" class="hj-btn" data-hj-open="${escapeHtml(t.id)}">Abrir</button>
          </div>
        </li>`;
      }).join("")}</ul>${doing.length > 6 ? `<p class="hj-more">e mais ${doing.length - 6} em Atividades.</p>` : ""}`
    : `<p class="hj-empty">Nada em andamento. Escolha um dos próximos temas abaixo ou crie um assunto ou julgado em Atividades.</p>`;

  // 3. Próximos temas e 4. Reta final (prova mais próxima com edital)
  let nextHtml = "", finalHtml = "";
  if (edital) {
    const states = edital.topics.map((topic, index) => ({ topic, index, ...studyEditalTopicState(topic) }));
    const high = states.filter((s) => s.topic.priority === "alta");
    const highDone = high.filter((s) => s.started).length;
    const pending = states.filter((s) => !s.started && s.topic.priority !== "baixa")
      .sort((a, b) => STUDY_PLAN_PRIORITY[a.topic.priority] - STUDY_PLAN_PRIORITY[b.topic.priority] || a.index - b.index);
    const pct = high.length ? Math.round((highDone / high.length) * 100) : 0;
    nextHtml = `
      <section class="hj-card">
        <div class="hj-card-head"><h3>Próximos temas · ${escapeHtml(studyExamLabel(nextExam))}</h3><span>${highDone} de ${high.length} temas 🔥 já começados</span></div>
        <div class="hj-progress" aria-hidden="true"><i style="width:${pct}%"></i></div>
        ${pending.length ? `<ul class="hj-list">${pending.slice(0, 5).map((s) => `
          <li>
            <div><b>${escapeHtml(s.topic.title)}</b><small>${escapeHtml(s.topic.subject)} · prioridade ${escapeHtml(editalPriorityLabel(s.topic.priority).toLowerCase())}${s.topic.reason ? " · " + escapeHtml(s.topic.reason) : ""}</small></div>
            <button type="button" class="hj-btn primary" data-hj-start="${escapeHtml(edital.id)}|${s.index}">${s.task ? "Estudar hoje" : "＋ Começar"}</button>
          </li>`).join("")}</ul>${pending.length > 5 ? `<p class="hj-more">faltam ${pending.length} temas de prioridade alta e média.</p>` : ""}`
          : `<p class="hj-empty">Todos os temas de prioridade alta e média já começaram. 👏</p>`}
      </section>`;

    if (daysUntil(nextExam.date) <= STUDY_FINAL_STRETCH_DAYS) {
      const weak = states.filter((s) => s.started).map((s) => ({ ...s, reasons: studyWeakness(s) })).filter((s) => s.reasons.length);
      const notStartedHigh = high.length - highDone;
      finalHtml = `
        <section class="hj-card final">
          <div class="hj-card-head"><h3>Reta final · ${escapeHtml(studyExamLabel(nextExam))} em ${daysUntil(nextExam.date)} dias</h3><span>Reforce o que está fraco antes da prova</span></div>
          ${weak.length ? `<ul class="hj-list">${weak.slice(0, 6).map((s) => {
            const nextReview = s.review ? s.review.reviews.findIndex((r) => !r.done) : -1;
            const action = nextReview >= 0 && s.review.reviews[nextReview].dueDate > now
              ? `<button type="button" class="hj-btn" data-hj-antecipar="${escapeHtml(s.review.id)}">Antecipar revisão</button>`
              : s.task ? `<button type="button" class="hj-btn" data-hj-questions="${escapeHtml(s.task.id)}">＋ Questões</button>` : "";
            return `<li><div><b>${escapeHtml(s.topic.title)}</b><small>${escapeHtml(s.reasons.join(" · "))}</small></div>${action}</li>`;
          }).join("")}</ul>` : `<p class="hj-empty">Nenhum tema fraco registrado. Registre questões e diga "como foi" nas revisões para o app apontar o que reforçar.</p>`}
          ${notStartedHigh ? `<p class="hj-more">${notStartedHigh} ${notStartedHigh === 1 ? "tema 🔥 ainda não começou" : "temas 🔥 ainda não começaram"}: comece pelos de prioridade alta em "Próximos temas".</p>` : ""}
        </section>`;
    }
  } else if (!exams.length) {
    nextHtml = `
      <section class="hj-card">
        <div class="hj-card-head"><h3>Prova à vista?</h3><span>Os temas do edital viram assuntos com as 3 etapas</span></div>
        <p class="hj-empty">Adicione um edital pronto (Transpetro, ANPD) ou analise o seu em Provas › Editais.</p>
        <button type="button" class="hj-btn primary" data-hj-tab="edital">Abrir editais</button>
      </section>`;
  }

  // Rodapé: aviso das revisões e recomeço.
  const reminder = studiesState.reviewReminderTime;
  const footerHtml = `
    <div class="hj-footer">
      <label class="hj-reminder">🔔 Avisar as revisões do dia às
        <input type="time" id="reviewReminderTime" value="${escapeHtml(reminder)}" />
        ${reminder ? `<button type="button" class="hj-btn" data-hj-reminder-off>Desligar</button>` : ""}
        <small>${!reminder ? "Aviso desligado." : isPushEnabledHere() ? "Chega por notificação nos dias com revisão, mesmo com o app fechado." : "Para receber com o app fechado, ative \"Lembretes no aparelho\" no menu."}</small>
      </label>
      <button type="button" class="hj-reset" data-hj-reset>Recomeçar Estudos do zero…</button>
    </div>`;

  panel.innerHTML = `
    <div class="studies-top">
      <div class="studies-brand">
        <span class="studies-r lg">r</span>
        <div>
          <h2>Hoje nos estudos</h2>
          <p>${escapeHtml(dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1))} · revisões primeiro, depois continue a trilha.</p>
        </div>
      </div>
    </div>
    ${examsHtml}
    ${scheduleTodayCardHtml()}
    <div class="hj-grid">
      <section class="hj-card">
        <div class="hj-card-head"><h3>🔁 Revisões</h3><span>${reviews.length ? reviews.length + (reviews.length === 1 ? " para hoje" : " para hoje") : ""}</span></div>
        ${reviewsHtml}
      </section>
      <section class="hj-card">
        <div class="hj-card-head"><h3>▶ Continuar</h3><span>O próximo item de cada assunto</span></div>
        ${doingHtml}
      </section>
      ${finalHtml}
      ${nextHtml}
    </div>
    ${footerHtml}`;
}

// Apaga tudo de Estudos depois de confirmar duas vezes (a segunda pede para
// digitar RECOMEÇAR, porque não dá para desfazer pelo app).
function confirmResetStudies() {
  const total = studiesState.tasks.length + studyLibState.exams.length + studiesState.notes.length + studiesState.editalHistory.length;
  if (!confirm(`Apagar tudo de Estudos? Saem ${plural(studiesState.tasks.length, "atividade", "atividades")} (assuntos e julgados, com as revisões), ${plural(studyLibState.exams.length, "prova", "provas")}, editais salvos, planos e ${plural(studiesState.notes.length, "nota", "notas")}. Os editais prontos continuam disponíveis. O backup diário de hoje guarda a versão atual por 30 dias.`)) return;
  if (total && (prompt("Para confirmar, digite RECOMEÇAR") || "").trim().toUpperCase() !== "RECOMEÇAR") { showToast("Nada foi apagado."); return; }
  resetStudies();
  studyRerender();
  showToast("Estudos zerado. Bom recomeço! 📚");
}

// "Começar" um tema do edital: vira assunto (se ainda não for) com data de hoje.
function startEditalTopic(editalId, index) {
  const edital = studiesState.editalHistory.find((h) => h.id === editalId);
  const topic = edital && edital.topics[index];
  if (!topic) return;
  let task = studyTaskByTitle(topic.aka || topic.title);
  if (!task) {
    task = { id: makeId(), title: topic.title, subject: ensureStudySubject(topic.subject), date: today(), done: false, createdAt: Date.now(), planId: "", reviewTopicId: "", notes: "", questions: [], stages: editalTopicStages(topic.title) };
    studiesState.tasks.push(task);
  } else {
    task.date = today();
  }
  topic.added = true;
  if (edital.id === studiesState.editalActiveId) setActiveEdital(edital.id);
  saveStudies();
  renderStudiesToday();
  renderCalendar();
  showToast(`"${topic.title}" está em Continuar, na etapa de Conhecimento.`);
}

function initStudiesToday() {
  const panel = $("#studiesPanelToday");
  if (!panel) return;
  panel.addEventListener("change", (e) => {
    if (e.target.id === "reviewReminderTime") {
      studiesState.reviewReminderTime = e.target.value || "";
      saveStudies();
      renderStudiesToday();
      return showToast(studiesState.reviewReminderTime ? `Aviso das revisões às ${studiesState.reviewReminderTime}` : "Aviso das revisões desligado");
    }
    const cb = e.target.closest("[data-hj-item]");
    if (!cb) return;
    const [taskId, stage, idx] = cb.dataset.hjItem.split("|");
    const task = studiesState.tasks.find((t) => t.id === taskId);
    const item = task && task.stages[stage] && task.stages[stage][Number(idx)];
    if (!item) return;
    item.done = cb.checked;
    onStudyStageItemChanged(task);
  });
  panel.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const d = btn.dataset;
    if (d.hjReview) {
      const [topicId, idx] = d.hjReview.split("|");
      return openCompleteReviewModal(topicId, Number(idx));
    }
    if (d.hjOpen || d.hjQuestions) {
      const task = studiesState.tasks.find((t) => t.id === (d.hjOpen || d.hjQuestions));
      if (!task) return;
      return d.hjOpen ? openStudiesModal(task) : openStudyQuestionsModal(task);
    }
    if (d.hjStart) {
      const [editalId, idx] = d.hjStart.split("|");
      return startEditalTopic(editalId, Number(idx));
    }
    if (d.hjAntecipar) {
      const topic = studiesState.reviewTopics.find((t) => t.id === d.hjAntecipar);
      const next = topic && topic.reviews.find((r) => !r.done);
      if (!next) return;
      next.dueDate = today();
      saveStudies();
      renderStudiesToday();
      renderCalendar();
      return showToast(`${next.stage} de "${topic.title}" antecipada para hoje.`);
    }
    if (d.hjTab) return setStudiesTab(d.hjTab);
    if (d.hjReset !== undefined) return confirmResetStudies();
    if (d.hjReminderOff !== undefined) {
      studiesState.reviewReminderTime = "";
      saveStudies();
      renderStudiesToday();
      return showToast("Aviso das revisões desligado");
    }
  });
}
// ==================== Estudos · Progresso por matéria ====================
// Em Provas › Progresso por matéria: quantas atividades estão em cada parada
// da trilha (Conhecimento ou Leitura, Reconhecimento, Solidificação, em
// revisão, dominado), revisões atrasadas, como foram as revisões, acerto nas
// questões e julgados. Tocar numa matéria mostra as atividades em colunas.
const SUBJECT_COLUMNS = [
  ["k", "Conhecimento / Leitura"],
  ["r", "Reconhecimento"],
  ["s", "Solidificação"],
  ["v", "Em revisão"],
  ["d", "Dominado"]
];
let subjectsPanelEdital = "";
let subjectsPanelOpen = "";

function subjectColumn(trail) {
  if (trail.kind === "stage") return trail.stageIndex;
  if (trail.kind === "ready") return 2;
  return trail.kind === "review" ? 3 : 4;
}

function studySubjectGroups() {
  const map = new Map();
  const group = (name) => {
    const key = (name || "").trim() || "Sem matéria";
    const found = [...map.keys()].find((k) => k.toLowerCase() === key.toLowerCase());
    if (found) return map.get(found);
    const g = { name: key, items: [] };
    map.set(key, g);
    return g;
  };
  studiesState.subjects.forEach((s) => group(s.name));
  const linked = new Set();
  studiesState.tasks.forEach((task) => {
    const topic = studyTaskReviewTopic(task);
    if (topic) linked.add(topic.id);
    const trail = studyTrail(task, topic);
    group(studiesSubjectName(task.subject)).items.push({ title: task.title, task, topic, trail, col: subjectColumn(trail) });
  });
  studiesState.reviewTopics.forEach((topic) => {
    if (linked.has(topic.id)) return;
    const trail = studyTrail(null, topic);
    group(topic.subject).items.push({ title: topic.title, task: null, topic, trail, col: subjectColumn(trail) });
  });
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

function subjectStats(group) {
  const now = today();
  const counts = SUBJECT_COLUMNS.map(() => 0);
  let overdue = 0, graded = 0, good = 0, bad = 0;
  group.items.forEach((item) => {
    counts[item.col]++;
    (item.topic ? item.topic.reviews : []).forEach((r) => {
      if (!r.done && r.dueDate && r.dueDate < now) overdue++;
      if (r.done && r.grade) { graded++; if (r.grade === "bem") good++; if (r.grade === "mal") bad++; }
    });
  });
  const key = normalizeSearchText(group.name);
  const juris = studyLibState.jurisprudence.filter((j) => normalizeSearchText(j.subject) === key).length;
  const total = group.items.length;
  const accuracy = studyAccuracy(group.items.filter((i) => i.task).map((i) => i.task));
  const status = !total ? ["muted", "Sem assuntos"]
    : overdue ? ["warn", overdue === 1 ? "1 revisão atrasada" : overdue + " revisões atrasadas"]
    : counts[0] === total ? ["amber", "Só começou"]
    : counts[4] === total ? ["ok", "Tudo dominado"]
    : ["ok", "Em dia"];
  return { counts, total, overdue, graded, good, bad, juris, status, accuracy };
}

function subjectEditalFilter(groups) {
  const edital = studiesState.editalHistory.find((h) => h.id === subjectsPanelEdital);
  if (!edital) return { groups, edital: null, covered: 0 };
  const titles = new Set(edital.topics.map((t) => normalizeSearchText(t.title)));
  const inTrail = new Set();
  const filtered = groups.map((g) => {
    const items = g.items.filter((item) => titles.has(normalizeSearchText(item.title)));
    items.forEach((item) => inTrail.add(normalizeSearchText(item.title)));
    return { ...g, items };
  }).filter((g) => g.items.length);
  return { groups: filtered, edital, covered: inTrail.size };
}

function renderSubjectsPanel() {
  const panel = $("#studiesPanelSubjects");
  if (!panel) return;
  const all = studySubjectGroups();
  const { groups, edital, covered } = subjectEditalFilter(all);
  const editais = studiesState.editalHistory.filter((h) => h.topics.length);
  if (subjectsPanelEdital && !edital) subjectsPanelEdital = "";
  const chip = (id, label) => `<button type="button" class="subj-filter${subjectsPanelEdital === id ? " active" : ""}" data-subj-edital="${escapeHtml(id)}">${escapeHtml(label)}</button>`;
  const legend = `<div class="subj-legend">${SUBJECT_COLUMNS.map(([k, label]) => `<span class="lg-${k}">${label}</span>`).join("")}</div>`;
  const head = `
    <p class="subj-intro">Onde cada assunto e julgado está na trilha: etapas, revisões e dominados.${editais.length ? " Filtre pelo edital de uma prova:" : ""}</p>
    ${editais.length ? `<div class="subj-filters" role="group" aria-label="Filtrar por edital">${chip("", "Todas")}${editais.map((h) => chip(h.id, (h.short ? "🔥 " + h.short : editalDisplayName(h)))).join("")}</div>` : ""}`;

  const open = subjectsPanelOpen && groups.find((g) => g.name === subjectsPanelOpen);
  if (open) { panel.innerHTML = head + renderSubjectDetail(open); return; }
  subjectsPanelOpen = "";

  if (!all.some((g) => g.items.length)) {
    panel.innerHTML = head + `<div class="empty-state"><span>🗂️</span><h3>Nenhuma atividade ainda</h3><p>Crie assuntos e julgados em Atividades (ou adicione os temas de um edital) e eles aparecem aqui, separados por matéria.</p></div>`;
    return;
  }
  const coverage = edital
    ? `<p class="subj-coverage"><b>${covered}</b> de ${edital.topics.length} temas de ${escapeHtml(edital.short || editalDisplayName(edital))} já estão na trilha.${covered < edital.topics.length ? ` <button type="button" class="juris-link" data-subj-open-edital="${escapeHtml(edital.id)}">Ver o edital</button>` : ""}</p>`
    : "";
  const rows = groups.map((g) => {
    const st = subjectStats(g);
    const bar = st.total
      ? `<div class="subj-funnel" aria-hidden="true">${st.counts.map((c, i) => c ? `<i class="f-${SUBJECT_COLUMNS[i][0]}" style="width:${(c / st.total) * 100}%"></i>` : "").join("")}</div>`
      : `<div class="subj-funnel empty" aria-hidden="true"></div>`;
    const grades = st.graded ? `${Math.round((st.good / st.graded) * 100)}% bem${st.bad ? ` · ${st.bad} fui mal` : ""}` : "—";
    return `<tr data-subj-open="${escapeHtml(g.name)}" tabindex="0">
      <td class="subj-name">${escapeHtml(g.name)}</td>
      <td>${bar}<small class="subj-counts">${st.counts.map((c, i) => c ? `${c} ${SUBJECT_COLUMNS[i][1].toLowerCase()}` : "").filter(Boolean).join(" · ") || "nenhum assunto"}</small></td>
      <td class="num">${st.total}</td>
      <td>${grades}</td>
      <td class="num">${st.accuracy.total ? `<span class="study-acc-chip ${studyAccuracyClass(st.accuracy.pct)}">${st.accuracy.pct}%</span> <small class="subj-counts">${st.accuracy.total} questões${studySubjectLevel(g.name).level === "weak" ? " · revisa mais cedo" : studySubjectLevel(g.name).level === "strong" ? " · revisa mais espaçado" : ""}</small>` : "—"}</td>
      <td class="num">${st.juris || "—"}</td>
      <td><span class="subj-status ${st.status[0]}">${escapeHtml(st.status[1])}</span></td>
    </tr>`;
  }).join("");
  panel.innerHTML = head + coverage + legend + `
    <div class="subj-table-wrap">
      <table class="subj-table">
        <thead><tr><th>Matéria</th><th>Assuntos na trilha</th><th>Total</th><th>Revisões</th><th>Acerto</th><th>Julgados</th><th>Situação</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function renderSubjectDetail(group) {
  const st = subjectStats(group);
  const tagIndex = editalTagIndex();
  const cols = SUBJECT_COLUMNS.map(([k, label], i) => {
    const items = group.items.filter((it) => it.col === i);
    const cards = items.map((it) => {
      const late = it.trail.next && it.trail.next.dueDate < today();
      const idx = group.items.indexOf(it);
      return `<button type="button" class="subj-card${late ? " late" : ""}" data-subj-item="${idx}">
        <span>${escapeHtml(it.title)}</span>
        <em>${escapeHtml(studyTrailLabel(it.trail))}</em>
        ${editalTagsHtml(tagIndex, it.title)}
      </button>`;
    }).join("");
    return `<div class="subj-col c-${k}"><div class="subj-col-h">${label} <span>${items.length}</span></div>${cards || `<small class="subj-col-empty">—</small>`}</div>`;
  }).join("");
  return `
    <div class="subj-detail-head">
      <button type="button" class="juris-link" data-subj-back>‹ Todas as matérias</button>
      <h3>${escapeHtml(group.name)}</h3>
      <p>${[`${st.total} ${st.total === 1 ? "assunto" : "assuntos"}`, st.accuracy.total ? `${st.accuracy.pct}% de acerto em ${st.accuracy.total} questões` : "", st.overdue ? `${st.overdue} ${st.overdue === 1 ? "revisão atrasada" : "revisões atrasadas"}` : "", st.juris ? `${st.juris} ${st.juris === 1 ? "julgado" : "julgados"}` : ""].filter(Boolean).join(" · ")}</p>
    </div>
    <div class="subj-board-wrap"><div class="subj-board">${cols}</div></div>
    <section class="subj-errors">
      <h4>Caderno de erros</h4>
      ${studyErrorNotesHtml(studyErrorNotes(group.name))}
    </section>`;
}

function openSubjectItem(item) {
  if (item.col >= 3 && item.topic) {
    const idx = item.topic.reviews.findIndex((r) => !r.done);
    if (idx >= 0 && item.topic.reviews[idx].dueDate <= today()) return openCompleteReviewModal(item.topic.id, idx);
  }
  if (item.task) openStudiesModal(item.task);
}

function initSubjectsPanel() {
  const panel = $("#studiesPanelSubjects");
  if (!panel) return;
  panel.addEventListener("click", (e) => {
    const el = e.target.closest("button, tr[data-subj-open]");
    if (!el) return;
    if (el.dataset.subjEdital !== undefined) { subjectsPanelEdital = el.dataset.subjEdital; return renderSubjectsPanel(); }
    if (el.dataset.subjOpen !== undefined) { subjectsPanelOpen = el.dataset.subjOpen; return renderSubjectsPanel(); }
    if (el.dataset.subjBack !== undefined) { subjectsPanelOpen = ""; return renderSubjectsPanel(); }
    if (el.dataset.subjOpenEdital) {
      setActiveEdital(el.dataset.subjOpenEdital);
      saveStudies();
      return setStudiesTab("exams", "edital");
    }
    if (el.dataset.subjItem !== undefined) {
      const { groups } = subjectEditalFilter(studySubjectGroups());
      const group = groups.find((g) => g.name === subjectsPanelOpen);
      const item = group && group.items[Number(el.dataset.subjItem)];
      if (item) openSubjectItem(item);
    }
  });
  panel.addEventListener("keydown", (e) => {
    const row = e.target.closest("tr[data-subj-open]");
    if (row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); subjectsPanelOpen = row.dataset.subjOpen; renderSubjectsPanel(); }
  });
}
// ==================== Estudos · Tarefas por prova ====================
// A aba Tarefas pode mostrar a lista de sempre ou dividida por prova. A prova
// de um assunto vem, nesta ordem: da escolha na janela do assunto (`examId`;
// "none" = nenhuma), do plano de estudos que criou o assunto e, por fim, do
// edital da prova que tem um tópico com o mesmo nome. Assunto que cai em mais
// de uma prova fica na mais próxima, com o selo "também em …".
const STUDIES_GROUP_KEY = "ritmo-studies-group-v1";
let studiesGroupBy = (() => {
  try { return localStorage.getItem(STUDIES_GROUP_KEY) === "exam" ? "exam" : ""; } catch { return ""; }
})();
const studiesClosedGroups = new Set();

// Provas que podem agrupar: marcadas (futuras primeiro, pela data) e as que
// têm edital; as realizadas vêm depois.
function studyGroupExams() {
  const now = today();
  const upcoming = (e) => e.status === "agendada" && (!e.date || e.date >= now);
  return studyLibState.exams
    .filter((e) => e.status === "agendada" || e.editalId)
    .sort((a, b) => Number(upcoming(b)) - Number(upcoming(a))
      || (upcoming(a) ? (a.date || "9999").localeCompare(b.date || "9999") : (b.date || "").localeCompare(a.date || "")));
}

// Ids das provas de um assunto, da principal para as outras.
function studyTaskExamIds(task, exams = studyGroupExams()) {
  const order = new Map(exams.map((e, i) => [e.id, i]));
  if (task.examId === "none") return [];
  if (task.examId && order.has(task.examId)) return [task.examId];
  const ids = new Set();
  const plan = task.planId && studiesState.studyPlans.find((p) => p.id === task.planId);
  if (plan && order.has(plan.examId)) ids.add(plan.examId);
  const key = normalizeSearchText(task.title);
  exams.forEach((exam) => {
    const edital = studyExamEdital(exam);
    if (edital && edital.topics.some((t) => normalizeSearchText(t.title) === key)) ids.add(exam.id);
  });
  return [...ids].sort((a, b) => order.get(a) - order.get(b));
}

// Grupos na ordem das provas; "Sem prova" no fim. Só os que têm assunto.
// Nome da prova sem repetir a sigla ("TCE-SP · TCE-SP · Auditor…").
function studyExamFullName(exam) {
  const label = studyExamLabel(exam);
  return normalizeSearchText(exam.name).startsWith(normalizeSearchText(label)) ? exam.name : `${label} · ${exam.name}`;
}

function studyExamGroups(list) {
  const exams = studyGroupExams();
  const groups = new Map(exams.map((exam) => [exam.id, { key: exam.id, exam, tasks: [], also: new Map() }]));
  const none = { key: "none", exam: null, tasks: [], also: new Map() };
  list.forEach((task) => {
    const [first, ...rest] = studyTaskExamIds(task, exams);
    const group = first ? groups.get(first) : none;
    group.tasks.push(task);
    if (rest.length) group.also.set(task.id, rest.map((id) => studyExamLabel(groups.get(id).exam)));
  });
  return [...groups.values(), none].filter((g) => g.tasks.length);
}

function studyExamGroupHead(group) {
  const done = group.tasks.filter((t) => t.done).length;
  const total = group.tasks.length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  let title = "Sem prova";
  let when = "Assuntos que não estão em nenhum edital";
  if (group.exam) {
    title = studyExamFullName(group.exam);
    const days = group.exam.date ? daysUntil(group.exam.date) : null;
    when = !group.exam.date ? "sem data"
      : days > 1 ? `prova em ${days} dias · ${formatDate(group.exam.date)}`
      : days === 1 ? "prova amanhã" : days === 0 ? "prova hoje" : `realizada em ${formatDate(group.exam.date)}`;
  }
  return `<summary class="st-exam-head">
      <span class="st-exam-title"><b>${escapeHtml(title)}</b><small>${escapeHtml(when)}</small></span>
      <span class="st-exam-progress" aria-label="${done} de ${total} assuntos concluídos"><i style="width:${pct}%"></i></span>
      <span class="st-exam-count">${done}/${total}</span>
    </summary>`;
}

// Cria as seções e devolve onde cada assunto entra (null = lista comum).
function prepareStudiesGroups(container, list) {
  $$("#studiesGroupToggle [data-studies-group]").forEach((b) => {
    const on = b.dataset.studiesGroup === studiesGroupBy;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });
  if (studiesGroupBy !== "exam" || !list.length) return null;
  const holders = new Map();
  studyExamGroups(list).forEach((group) => {
    const section = document.createElement("details");
    section.className = "st-exam-group" + (group.exam ? "" : " is-none");
    section.open = !studiesClosedGroups.has(group.key);
    section.innerHTML = studyExamGroupHead(group) + `<div class="st-exam-list"></div>`;
    section.addEventListener("toggle", () => {
      if (section.open) studiesClosedGroups.delete(group.key); else studiesClosedGroups.add(group.key);
    });
    container.appendChild(section);
    const box = section.querySelector(".st-exam-list");
    group.tasks.forEach((task) => holders.set(task.id, { box, also: group.also.get(task.id) || [] }));
  });
  return holders;
}

function studyAlsoExamsHtml(names) {
  return names.length ? `<span class="study-exam-also">também em ${escapeHtml(names.join(", "))}</span>` : "";
}

// Campo "Prova" na janela do assunto.
function fillStudiesExamSelect(task) {
  const select = $("#studiesTaskExam");
  if (!select) return;
  const exams = studyGroupExams();
  const auto = task ? studyTaskExamIds({ ...task, examId: "" }, exams) : [];
  const autoName = auto.length ? studyExamLabel(exams.find((e) => e.id === auto[0])) : "sem prova";
  select.innerHTML = `<option value="">Automática (${escapeHtml(autoName)})</option>`
    + exams.map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(studyExamFullName(e))}</option>`).join("")
    + `<option value="none">Nenhuma prova</option>`;
  const current = task && task.examId;
  select.value = current && (current === "none" || exams.some((e) => e.id === current)) ? current : "";
}

function initStudiesByExam() {
  $("#studiesGroupToggle")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-studies-group]");
    if (!btn) return;
    studiesGroupBy = btn.dataset.studiesGroup;
    try { localStorage.setItem(STUDIES_GROUP_KEY, studiesGroupBy); } catch {}
    renderStudies();
  });
}
// ==================== Estudos · Questões e caderno de erros ====================
// Questões resolvidas por assunto (feitas/certas e o que errou). Registrar
// questões marca o item de questões da Solidificação e alimenta o acerto do
// assunto e da matéria. O caderno de erros junta o que foi anotado nas
// questões e nas revisões "mais ou menos" / "fui mal".
let studyQuestionsTaskId = null;

function studyAccuracy(tasks) {
  let total = 0, correct = 0;
  tasks.forEach((t) => (t.questions || []).forEach((q) => { total += q.total; correct += q.correct; }));
  return { total, correct, pct: total ? Math.round((correct / total) * 100) : null };
}
function studyAccuracyClass(pct) {
  return pct == null ? "" : pct >= 80 ? "good" : pct >= 65 ? "mid" : "low";
}
// Acerto da matéria inteira (todas as questões dos assuntos dela). Só vale com
// questões suficientes: matéria fraca (< 65%) revisa mais cedo e ganha foco no
// Cronograma; matéria forte (>= 85%) espaça mais as revisões.
const SUBJECT_ACC_MIN = 10;
const SUBJECT_ACC_WEAK = 65;
const SUBJECT_ACC_STRONG = 85;
function studySubjectLevel(name) {
  const key = normalizeSearchText(name || "");
  const acc = studyAccuracy(studiesState.tasks.filter((t) => normalizeSearchText(studiesSubjectName(t.subject)) === key));
  const level = acc.total < SUBJECT_ACC_MIN ? "" : acc.pct < SUBJECT_ACC_WEAK ? "weak" : acc.pct >= SUBJECT_ACC_STRONG ? "strong" : "mid";
  return { level, pct: acc.pct, total: acc.total };
}
// Matérias fracas, da pior para a melhor.
function studyWeakSubjects() {
  const names = [...new Set(studiesState.tasks.map((t) => studiesSubjectName(t.subject)).filter(Boolean))];
  return names.map((name) => ({ name, ...studySubjectLevel(name) })).filter((s) => s.level === "weak").sort((a, b) => a.pct - b.pct);
}
function studySubjectHint(name) {
  const s = studySubjectLevel(name);
  if (s.level === "weak") return `${name}: ${s.pct}% de acerto em ${s.total} questões. Matéria fraca: as revisões vêm mais cedo.`;
  if (s.level === "strong") return `${name}: ${s.pct}% de acerto em ${s.total} questões. Matéria forte: as revisões vão mais espaçadas.`;
  return "";
}

function studyAccuracyChip(task) {
  const acc = studyAccuracy([task]);
  if (!acc.total) return "";
  return `<span class="study-acc-chip ${studyAccuracyClass(acc.pct)}" title="${acc.correct} de ${acc.total} questões certas">🎯 ${acc.pct}% · ${acc.total}q</span>`;
}

function openStudyQuestionsModal(task) {
  const backdrop = $("#studyQuestionsBackdrop");
  if (!backdrop) return;
  studyQuestionsTaskId = task.id;
  $("#studyQuestionsTitle").textContent = task.title;
  $("#studyQTotal").value = "";
  $("#studyQCorrect").value = "";
  $("#studyQNote").value = "";
  const acc = studyAccuracy([task]);
  const last = (task.questions || []).slice(-3).reverse().map((q) => `${formatDate(q.date)}: ${q.correct}/${q.total}`);
  $("#studyQHistory").textContent = acc.total ? `Até agora: ${acc.correct} de ${acc.total} (${acc.pct}%). Últimas: ${last.join(" · ")}` : "Primeiro registro deste assunto.";
  backdrop.classList.remove("hidden");
  setTimeout(() => $("#studyQTotal")?.focus(), 30);
}
function closeStudyQuestionsModal() {
  $("#studyQuestionsBackdrop")?.classList.add("hidden");
  studyQuestionsTaskId = null;
}
function submitStudyQuestions(event) {
  event.preventDefault();
  const task = studiesState.tasks.find((t) => t.id === studyQuestionsTaskId);
  if (!task) return closeStudyQuestionsModal();
  const total = Math.round(Number($("#studyQTotal").value) || 0);
  const correct = Math.round(Number($("#studyQCorrect").value) || 0);
  if (total <= 0 || correct < 0 || correct > total) { showToast("Confira os números: as certas não podem passar das feitas."); return; }
  task.questions = [...(task.questions || []), { date: today(), total, correct, note: $("#studyQNote").value.trim().slice(0, 400) }];
  // O item de questões da Solidificação fica feito.
  const item = task.stages.solidificacao.find((i) => !i.done && /quest/i.test(i.text)) || null;
  if (item) item.done = true;
  closeStudyQuestionsModal();
  showToast(`${total} ${total === 1 ? "questão" : "questões"}, ${Math.round((correct / total) * 100)}% de acerto.`);
  if (item) onStudyStageItemChanged(task);
  else { saveStudies(); studyRerender(); }
}

// Caderno de erros de uma matéria (ou de todas, sem nome): mais recentes primeiro.
function studyErrorNotes(subjectName) {
  const key = subjectName ? normalizeSearchText(subjectName) : "";
  const out = [];
  studiesState.tasks.forEach((t) => {
    if (key && normalizeSearchText(studiesSubjectName(t.subject)) !== key) return;
    (t.questions || []).forEach((q) => {
      if (q.note) out.push({ date: q.date, title: t.title, subject: studiesSubjectName(t.subject), tag: `questões ${q.correct}/${q.total}`, note: q.note });
    });
    (t.errors || []).forEach((e) => out.push({ date: e.date, title: t.title, subject: studiesSubjectName(t.subject), tag: e.tag, note: e.note }));
  });
  studiesState.reviewTopics.forEach((topic) => {
    if (key && normalizeSearchText(topic.subject) !== key) return;
    topic.reviews.forEach((r) => {
      if (r.done && r.notes && (r.grade === "medio" || r.grade === "mal")) {
        out.push({ date: String(r.completedAt || "").slice(0, 10) || topic.studyDate, title: topic.title, subject: topic.subject, tag: `${r.stage} · ${r.grade === "mal" ? "fui mal" : "mais ou menos"}`, note: r.notes });
      }
    });
  });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
function studyErrorNotesHtml(notes, limit) {
  if (!notes.length) return `<p class="study-errors-empty">Nada anotado ainda. O que você escrever em "O que você errou?" nas questões, nas revisões "mais ou menos" ou "fui mal" e nos julgados que não lembrou aparece aqui.</p>`;
  return `<ul class="study-errors">${notes.slice(0, limit || notes.length).map((n) => `
    <li><div class="study-errors-head"><b>${escapeHtml(n.title)}</b><span>${escapeHtml(n.tag)} · ${escapeHtml(formatDate(n.date))}</span></div><p>${escapeHtml(n.note)}</p></li>`).join("")}</ul>`;
}

function initStudyQuestions() {
  $("#studyQuestionsForm")?.addEventListener("submit", submitStudyQuestions);
  $("#studyQuestionsClose")?.addEventListener("click", closeStudyQuestionsModal);
  $("#studyQuestionsCancel")?.addEventListener("click", closeStudyQuestionsModal);
  $("#studyQuestionsBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeStudyQuestionsModal(); });
}
// ==================== Estudos · Revisão Espaçada ====================
// As revisões (R7, R15, R30, R60) ficam em studiesState.reviewTopics,
// ligadas a cada assunto ou julgado pelo reviewTopicId. Não há mais tópico
// avulso nem aba própria: as revisões aparecem em Hoje, no Calendário, nos
// blocos da rotina e dentro da atividade. Revisão de julgado abre o cartão
// (10-estudos-jurisprudencia.js); a de assunto, a janela "Como foi?".
let currentCompleteReviewTopicId = null;
let currentCompleteReviewStageIndex = null;

function generateReviewSchedule(startDateStr, intervals) {
  const parts = startDateStr.split("-").map(Number);
  return intervals.map((offset) => {
    const d = new Date(parts[0], parts[1] - 1, parts[2] + offset);
    return {
      stage: "R" + offset,
      dayOffset: offset,
      dueDate: toIsoDate(d),
      done: false,
      completedAt: null,
      score: "",
      notes: ""
    };
  });
}

function getReviewStats() {
  const todayStr = today();
  let todayCount = 0, overdueCount = 0, weekCount = 0;
  let totalTopics = studiesState.reviewTopics.length;
  let completedTopics = 0;

  studiesState.reviewTopics.forEach((t) => {
    let allDone = t.reviews.length > 0;
    t.reviews.forEach((r) => {
      if (!r.done) {
        allDone = false;
        if (r.dueDate === todayStr) todayCount++;
        else if (r.dueDate < todayStr) overdueCount++;
        else if (r.dueDate > todayStr && r.dueDate <= inDays(7)) weekCount++;
      }
    });
    if (allDone && t.reviews.length > 0) completedTopics++;
  });

  return { todayCount, overdueCount, weekCount, totalTopics, completedTopics };
}

function updateReviewTabBadge() {
  const badge = $("#reviewsTabBadge");
  if (!badge) return;
  const stats = getReviewStats();
  const pending = stats.todayCount + stats.overdueCount;
  badge.textContent = pending;
  badge.classList.toggle("hidden", pending === 0);
}

function openCompleteReviewModal(topicId, stageIndex) {
  const topic = studiesState.reviewTopics.find((t) => t.id === topicId);
  if (!topic || !topic.reviews[stageIndex]) return;
  const owner = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
  if (owner && owner.kind === "juris") return openJurisCard(owner, topic, stageIndex);
  $("#completeReviewPick").classList.add("hidden");
  resetCompleteReviewForm();
  showCompleteReviewTopic(topic, stageIndex);
  $("#completeReviewModalBackdrop").classList.remove("hidden");
}

function resetCompleteReviewForm() {
  $("#completeReviewQTotal").value = "";
  $("#completeReviewQCorrect").value = "";
  $("#completeReviewNotesInput").value = "";
  $$("#completeReviewForm input[name='reviewGrade']").forEach((r) => { r.checked = false; });
  delete $("#completeReviewForm").dataset.autoGrade;
}

// Título e o que já foi feito do tema escolhido (sem mexer no que foi preenchido).
function showCompleteReviewTopic(topic, stageIndex) {
  currentCompleteReviewTopicId = topic.id;
  currentCompleteReviewStageIndex = stageIndex;
  $("#completeReviewTitle").textContent = topic.title + " — " + topic.reviews[stageIndex].stage;
  // Mesmo tema com várias revisões vencidas: oferece juntar todas (já marcado).
  const late = reviewsLateOf(topic);
  const merge = $("#completeReviewMerge");
  merge.classList.toggle("hidden", late.length < 2);
  $("#completeReviewMergeInput").checked = true;
  if (late.length > 1) {
    $("#completeReviewMergeText").textContent =
      `Juntar as ${late.length} revisões atrasadas deste tema: esta conta como a ${late[0].stage} e as outras (${late.slice(1).map((r) => r.stage).join(", ")}) são reprogramadas a partir de hoje.`;
  }
  // O que foi feito nas etapas: da tarefa ligada ou, sem ela, das notas do tópico.
  const task = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
  const recap = task ? studyStagesRecap(task) : "";
  const recapEl = $("#completeReviewRecap");
  if (recapEl) {
    const prev = topic.reviews.slice(0, stageIndex).filter((r) => r.done && r.grade).map((r) => r.stage + " " + ({ bem: "bem", medio: "mais ou menos", mal: "fui mal" })[r.grade]);
    recapEl.innerHTML = studyTrailHtml(studyTrail(task || null, topic)) +
      (recap ? "<div class='review-recap'><b>O que você fez nas etapas</b><span>" + escapeHtml(recap).replace(/\n/g, "</span><span>") + "</span></div>" : "") +
      (prev.length ? "<small class='review-recap-prev'>Antes: " + escapeHtml(prev.join(" · ")) + "</small>" : "") +
      (studySubjectHint(topic.subject) ? "<small class='review-recap-prev'>🎯 " + escapeHtml(studySubjectHint(topic.subject)) + "</small>" : "");
  }
}

// ---- Mesmo tema com várias revisões vencidas ----
// Quando as revisões se acumulam (R7, R15, R30 todas atrasadas), uma revisão
// feita hoje vale pela mais antiga e as seguintes são reprogramadas a partir
// de hoje, guardando o espaço entre elas (R7 hoje: R15 em 8 dias, R30 em 23).
function reviewsLateOf(topic, iso = today()) {
  return topic.reviews.filter((r) => !r.done && r.dueDate && r.dueDate <= iso);
}
// Devolve a próxima revisão já na data nova, ou null se nada mudou.
function rescheduleReviewsAfter(topic, review) {
  const at = topic.reviews.indexOf(review);
  const next = topic.reviews.find((r, i) => i > at && !r.done && r.dueDate);
  if (!next) return null;
  const days = (a, b) => Math.round((dateOfIsoSafe(b) - dateOfIsoSafe(a)) / 86400000);
  const gap = Math.max(1, Number(next.dayOffset) - Number(review.dayOffset) || days(review.dueDate, next.dueDate));
  const delta = days(next.dueDate, addDaysIso(today(), gap));
  if (delta <= 0) return null;
  topic.reviews.forEach((r, i) => { if (i > at && !r.done && r.dueDate) r.dueDate = addDaysIso(r.dueDate, delta); });
  return next;
}

// ---- "Revisões do dia": escolher o tema revisado ----
// O bloco do cronograma abre a mesma janela com a lista dos temas: primeiro as
// revisões vencidas até o dia (atrasadas antes), depois a próxima revisão dos
// outros temas, para adiantar. Julgados ficam de fora: revisam pelo cartão.
function reviewPickerOptions(iso = today()) {
  const isJuris = (topic) => studiesState.tasks.some((t) => t.reviewTopicId === topic.id && t.kind === "juris");
  // Um tema com várias revisões vencidas aparece uma vez só, pela mais antiga
  // (`more`: quantas outras estão atrasadas junto).
  const seen = new Set();
  const due = reviewEntries((r) => !r.done && r.dueDate <= iso).filter((e) => {
    if (isJuris(e.topic) || seen.has(e.topic.id)) return false;
    seen.add(e.topic.id);
    e.more = reviewsLateOf(e.topic, iso).length - 1;
    return true;
  });
  const ahead = [];
  studiesState.reviewTopics.forEach((topic) => {
    if (seen.has(topic.id) || isJuris(topic)) return;
    const stageIndex = topic.reviews.findIndex((r) => !r.done);
    if (stageIndex >= 0) ahead.push({ topic, review: topic.reviews[stageIndex], stageIndex });
  });
  ahead.sort((a, b) => a.review.dueDate.localeCompare(b.review.dueDate) || a.topic.title.localeCompare(b.topic.title));
  return { due, ahead };
}
function openReviewPicker(iso = today()) {
  const { due, ahead } = reviewPickerOptions(iso);
  if (!due.length && !ahead.length) {
    showToast("Nenhum tema em revisão ainda: o tema entra nas revisões quando as questões dele ficam feitas.");
    return;
  }
  const option = (e) => {
    const when = e.review.dueDate < iso ? ` · atrasada desde ${formatDate(e.review.dueDate)}` : e.review.dueDate > iso ? ` · ${formatDate(e.review.dueDate)}` : "";
    return `<option value="${escapeHtml(e.topic.id)}|${e.stageIndex}">${escapeHtml(e.topic.title)} — ${escapeHtml(e.review.stage + when + (e.more ? ` · mais ${e.more} atrasada${e.more > 1 ? "s" : ""}` : ""))}</option>`;
  };
  $("#completeReviewTopicSelect").innerHTML =
    (due.length ? `<optgroup label="Para hoje">${due.map(option).join("")}</optgroup>` : "") +
    (ahead.length ? `<optgroup label="Adiantar a próxima revisão">${ahead.map(option).join("")}</optgroup>` : "");
  $("#completeReviewPick").classList.remove("hidden");
  resetCompleteReviewForm();
  pickReviewTopic();
  $("#completeReviewModalBackdrop").classList.remove("hidden");
}
function pickReviewTopic() {
  const [topicId, idx] = $("#completeReviewTopicSelect").value.split("|");
  const topic = studiesState.reviewTopics.find((t) => t.id === topicId);
  if (topic && topic.reviews[Number(idx)]) showCompleteReviewTopic(topic, Number(idx));
}
// Com as questões preenchidas, o "Como foi?" vem marcado pelo acerto (dá para
// trocar): 80% ou mais, bem; 60% ou mais, mais ou menos; abaixo, fui mal.
function suggestReviewGrade() {
  const form = $("#completeReviewForm");
  const chosen = form.querySelector("input[name='reviewGrade']:checked");
  if (chosen && !form.dataset.autoGrade) return; // escolhido à mão: fica
  const total = Number($("#completeReviewQTotal").value) || 0;
  const correctText = $("#completeReviewQCorrect").value;
  const correct = Number(correctText);
  if (!total || correctText === "" || correct > total) {
    if (chosen) chosen.checked = false;
    delete form.dataset.autoGrade;
    return;
  }
  const pct = (correct / total) * 100;
  const grade = pct >= 80 ? "bem" : pct >= 60 ? "medio" : "mal";
  form.querySelector(`input[name='reviewGrade'][value='${grade}']`).checked = true;
  form.dataset.autoGrade = "1";
}

function closeCompleteReviewModal() {
  $("#completeReviewModalBackdrop").classList.add("hidden");
  currentCompleteReviewTopicId = null;
  currentCompleteReviewStageIndex = null;
}

function submitCompleteReview(event) {
  event.preventDefault();
  const topic = studiesState.reviewTopics.find((t) => t.id === currentCompleteReviewTopicId);
  if (!topic || currentCompleteReviewStageIndex === null || !topic.reviews[currentCompleteReviewStageIndex]) return;
  const total = Math.round(Number($("#completeReviewQTotal").value) || 0);
  const correct = Math.round(Number($("#completeReviewQCorrect").value) || 0);
  if (total < 0 || correct < 0 || correct > total) { showToast("Confira os números: as certas não podem passar das feitas."); return; }
  // Juntando as atrasadas, a revisão feita vale pela mais antiga delas.
  const late = reviewsLateOf(topic);
  const merging = late.length > 1 && $("#completeReviewMergeInput").checked;
  const review = merging ? late[0] : topic.reviews[currentCompleteReviewStageIndex];
  review.done = true;
  review.completedAt = new Date().toISOString();
  review.score = total ? `${correct}/${total}` : "";
  review.notes = $("#completeReviewNotesInput").value.trim();
  review.grade = $("#completeReviewForm input[name='reviewGrade']:checked")?.value || "";
  // As questões da revisão também contam no acerto do assunto e da matéria.
  const task = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
  if (task && total) task.questions = [...(task.questions || []), { date: today(), total, correct, note: "" }];
  const pct = total ? Math.round((correct / total) * 100) : null;
  const low = pct != null && pct < REVIEW_PACE_LOW;
  const moved = merging ? rescheduleReviewsAfter(topic, review) : null;
  const wentBad = review.grade === "mal" ? studyReviewWentBad(topic, review, { shift: !low }) : null;
  const paced = studyReviewPace(topic, review, pct, { minDays: wentBad ? 3 : 1, grade: review.grade });
  saveStudies();
  closeCompleteReviewModal();
  // Também pode ser concluída pelo planejamento (Hoje, semana, calendário).
  studyRerender();
  const parts = [pct != null ? `Revisão concluída: ${pct}% de acerto.` : "Revisão concluída!"];
  if (wentBad) parts.push(`"Refazer questões" entrou na Solidificação para ${formatDate(wentBad.date)}.`);
  if (paced) parts.push(`A ${paced.review.stage} ${paced.sooner ? "veio para" : "foi para"} ${formatDate(paced.review.dueDate)}${paced.bySubject ? `, porque ${paced.subject.pct}% de acerto na matéria ainda pede reforço` : paced.sooner ? ", para reforçar" : ", porque você foi bem"}.`);
  else if (wentBad && !low) parts.push("As próximas revisões andaram 2 dias.");
  if (moved) parts.push(`As outras atrasadas foram reprogramadas: a ${moved.stage} ficou para ${formatDate(moved.dueDate)}.`);
  showToast(parts.length > 1 ? parts.join(" ") : parts[0] + " 🎉");
}

function initStudiesEvents() {
  // Edital (IA)
  $("#editalAttachBtn")?.addEventListener("click", () => $("#editalFileInput")?.click());
  $("#editalFileInput")?.addEventListener("change", onEditalFilesSelected);
  $("#editalAnalyzeBtn")?.addEventListener("click", analyzeEdital);
  $("#editalSelectAllBtn")?.addEventListener("click", toggleSelectAllEditalTopics);
  $("#editalAddTopicsBtn")?.addEventListener("click", addSelectedEditalTopics);

  // Revisão de assunto
  $("#closeCompleteReviewModalBtn")?.addEventListener("click", closeCompleteReviewModal);
  $("#cancelCompleteReviewModalBtn")?.addEventListener("click", closeCompleteReviewModal);
  $("#completeReviewModalBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeCompleteReviewModal(); });
  $("#completeReviewForm")?.addEventListener("submit", submitCompleteReview);
  $("#completeReviewTopicSelect")?.addEventListener("change", pickReviewTopic);
  $("#completeReviewForm")?.addEventListener("input", (e) => {
    if (e.target.id === "completeReviewQTotal" || e.target.id === "completeReviewQCorrect") suggestReviewGrade();
  });
  // Escolher o "Como foi?" à mão: o acerto não troca mais a escolha.
  $("#completeReviewForm")?.addEventListener("change", (e) => {
    if (e.target.name === "reviewGrade") delete $("#completeReviewForm").dataset.autoGrade;
  });
  // Bloco "Revisões do dia" (cronograma, Hoje dos Estudos e Hoje): escolher o tema revisado.
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-review-pick]")) openReviewPicker();
  });
}
initStudiesEvents();
initStudiesScreen();
initBeautyEvents();
initDebts();
initRepeatModal();
initVault();

initJurisPanel();
initExamsPanel();
initSubjectsPanel();
initStudyQuestions();
initStudiesToday();
initScheduleToday($("#studiesPanelToday"));
initNotebook();
// ==================== Estudos · Trilha do assunto ====================
// Cada assunto percorre as três etapas (Conhecimento, Reconhecimento,
// Solidificação) e depois as revisões espaçadas. Aqui ficam: a barrinha da
// trilha, o agendamento das revisões quando a última etapa termina (sozinho;
// a janela só aparece ao concluir um assunto pelo check antes de terminar as
// etapas) e o "Fui mal" da revisão, que devolve o assunto para a
// Solidificação. O julgado (kind "juris") tem uma etapa só, a Leitura.
// Sem o R1 (dia seguinte): a primeira revisão é 7 dias depois do estudo.
const STUDY_REVIEW_INTERVALS = [7, 15, 30, 60];

function studyTaskReviewTopic(task) {
  return task && task.reviewTopicId ? studiesState.reviewTopics.find((t) => t.id === task.reviewTopicId) || null : null;
}
function studyTaskAllStagesDone(task) {
  const items = STUDY_STAGE_KEYS.flatMap((k) => task.stages[k] || []);
  return items.length > 0 && items.every((i) => i.done);
}
function studyStageDone(task, key) {
  const items = task.stages[key] || [];
  if (items.length) return items.every((i) => i.done);
  return task.done;
}
// Etapa em que o assunto está: a primeira com item por fazer.
function studyTaskStageIndex(task) {
  const idx = STUDY_STAGE_KEYS.findIndex((k) => (task.stages[k] || []).some((i) => !i.done));
  if (idx >= 0) return idx;
  return STUDY_STAGE_KEYS.some((k) => (task.stages[k] || []).length) ? 2 : 0;
}

// Estado da trilha de um assunto (tarefa e/ou tópico de revisão).
// kind: "stage" (0..2 = etapa atual), "ready" (etapas feitas, sem revisão),
// "review" (revisões em andamento), "mastered" (todas as revisões feitas).
function studyTrail(task, topic) {
  const reviews = topic ? topic.reviews : [];
  const cells = [];
  const juris = Boolean(task && task.kind === "juris");
  studyTaskStageKeys(task).forEach((k) => cells.push({ type: "stage", key: k, done: task ? studyStageDone(task, k) : true, juris }));
  const now = today();
  (reviews.length ? reviews : STUDY_REVIEW_INTERVALS.map((d) => ({ stage: "R" + d, done: false, dueDate: "" })))
    .forEach((r) => cells.push({ type: "review", stage: r.stage, done: r.done, dueDate: r.dueDate, late: !r.done && r.dueDate && r.dueDate < now, grade: r.grade || "" }));
  let kind, stageIndex = -1, next = null;
  if (task && !task.done && !studyTaskAllStagesDone(task)) {
    kind = "stage";
    stageIndex = studyTaskStageIndex(task);
  } else if (!topic) {
    kind = "ready";
  } else {
    next = reviews.find((r) => !r.done) || null;
    kind = next ? "review" : "mastered";
  }
  const current = kind === "stage" ? stageIndex : kind === "review" ? 3 + reviews.indexOf(next) : -1;
  return { cells, kind, stageIndex, next, current, juris };
}
function studyTaskStageKeys(task) {
  if (task && task.kind === "juris") return ["conhecimento"];
  // Assunto sem etapas: uma bolinha só (estudar).
  if (task && !STUDY_STAGE_KEYS.some((k) => (task.stages[k] || []).length)) return ["conhecimento"];
  return STUDY_STAGE_KEYS;
}

function studyTrailLabel(trail) {
  if (trail.kind === "stage" && trail.juris) return "Leitura do julgado";
  if (trail.kind === "stage" && trail.cells.filter((c) => c.type === "stage").length === 1) return "A estudar";
  if (trail.kind === "stage") return `Etapa ${trail.stageIndex + 1} de 3 · ${studyStageTitle(STUDY_STAGE_KEYS[trail.stageIndex]).replace(/^\d\.\s*/, "")}`;
  if (trail.kind === "ready") return "Etapas concluídas · sem revisão agendada";
  if (trail.kind === "mastered") return "Dominado · todas as revisões feitas";
  const r = trail.next;
  const now = today();
  if (r.dueDate < now) return `Revisão ${r.stage} atrasada desde ${formatDate(r.dueDate)}`;
  if (r.dueDate === now) return `Revisão ${r.stage} hoje`;
  if (r.dueDate === inDays(1)) return `Revisão ${r.stage} amanhã`;
  return `Revisão ${r.stage} em ${formatDate(r.dueDate)}`;
}

function studyTrailHtml(trail) {
  const cells = trail.cells.map((c, i) => {
    const cls = ["trail-cell", c.type === "stage" ? "stage" : "review"];
    if (c.done) cls.push("done");
    if (i === trail.current) cls.push("now");
    if (c.late) cls.push("late");
    if (c.grade === "mal") cls.push("bad");
    const title = c.type === "stage" ? (c.juris ? "Leitura" : studyStageTitle(c.key)) : c.stage + (c.dueDate ? " · " + formatDate(c.dueDate) : "");
    return `<i class="${cls.join(" ")}" title="${escapeHtml(title)}"></i>`;
  }).join("");
  return `<div class="study-trail" aria-label="${escapeHtml(studyTrailLabel(trail))}"><div class="study-trail-cells" aria-hidden="true">${cells}</div><span class="study-trail-label">${escapeHtml(studyTrailLabel(trail))}</span></div>`;
}

// ---- Agendar as revisões quando as etapas terminam ----
function studyStagesRecap(task) {
  return STUDY_STAGE_KEYS.map((k) => {
    const items = (task.stages[k] || []).map((i) => i.text).filter(Boolean);
    return items.length ? `${studyStageIcon(k)} ${items.join(" · ")}` : "";
  }).filter(Boolean).join("\n");
}

function sendStudyTaskToReview(task, studyDate = today()) {
  const existing = studyTaskReviewTopic(task);
  if (existing) return existing;
  const topic = {
    id: makeId(),
    subject: studiesSubjectName(task.subject) || (task.kind === "juris" ? "Jurisprudência" : "Geral"),
    title: task.title,
    studyDate,
    difficulty: "medium",
    cycleModel: "classic",
    customIntervals: STUDY_REVIEW_INTERVALS,
    reviews: generateReviewSchedule(studyDate, STUDY_REVIEW_INTERVALS),
    notes: task.kind === "juris" ? "" : studyStagesRecap(task).slice(0, 1500),
    createdAt: new Date().toISOString()
  };
  // Matéria fraca começa revisando mais cedo; forte, mais espaçado (o nome R7,
  // R15... não muda, só a data).
  const subj = studySubjectLevel(topic.subject);
  const factor = subj.level === "weak" ? 0.75 : subj.level === "strong" ? 1.25 : 1;
  if (factor !== 1) topic.reviews.forEach((r) => { r.dueDate = addDaysIso(studyDate, Math.max(2, Math.round(r.dayOffset * factor))); });
  studiesState.reviewTopics.unshift(topic);
  task.reviewTopicId = topic.id;
  return topic;
}

function studyRerender() {
  if (currentView === "studies") renderStudies();
  else render();
  renderCalendar();
}



// Check da tarefa (aba Estudos e blocos de Hoje/semana/calendário).
function onStudyTaskCheck(task) {
  if (task.done) return reopenStudyTask(task);
  // Concluído, o assunto vai direto para as revisões (R7, R15, R30 e R60).
  const had = studyTaskReviewTopic(task);
  task.done = true;
  if (!had) sendStudyTaskToReview(task);
  saveStudies();
  studyRerender();
  if (!had) showToast(`"${task.title}" concluído. Revisões agendadas: R7 daqui a 7 dias, depois 15, 30 e 60 dias.`);
}
// Item de etapa marcado: se era o último, o assunto (ou julgado) é concluído e
// as revisões R7, R15, R30 e R60 entram sozinhas.
function onStudyStageItemChanged(task) {
  flowMarkStudied(task);
  const finished = !task.done && !studyTaskReviewTopic(task) && (studyTaskAllStagesDone(task) || scheduleTaskStagesCovered(task));
  if (finished) {
    task.done = true;
    sendStudyTaskToReview(task);
  } else if (!task.done && studyTaskReviewTopic(task) && studyTaskAllStagesDone(task)) {
    // Revisões já agendadas (ANPD agenda ao concluir o estudo): só fecha o assunto.
    task.done = true;
  }
  saveStudies();
  studyRerender();
  if (finished) {
    const hint = studyReviewExamHint(STUDY_REVIEW_INTERVALS.map((d) => ({ stage: "R" + d, date: addDaysIso(today(), d) })));
    showToast(`"${task.title}" concluído. Revisões agendadas: R7 daqui a 7 dias, depois 15, 30 e 60 dias.${hint ? " " + hint : ""}`);
  }
}
// Dia em que o assunto foi concluído (o das revisões geradas ao concluir).
function studyDoneOn(task) {
  const topic = studyTaskReviewTopic(task);
  return task.done && topic ? topic.studyDate || "" : "";
}
// Desmarcar: o assunto volta para fazer e sai das revisões (se nenhuma revisão
// foi feita ainda). Com tudo marcado nas etapas, o último item reabre para o
// assunto voltar a "Continuar".
function reopenStudyTask(task) {
  task.done = false;
  const topic = studyTaskReviewTopic(task);
  const reviewed = Boolean(topic && topic.reviews.some((r) => r.done));
  if (topic && !reviewed) {
    studiesState.reviewTopics = studiesState.reviewTopics.filter((r) => r.id !== topic.id);
    task.reviewTopicId = "";
  }
  if (studyTaskAllStagesDone(task)) {
    for (let i = STUDY_STAGE_KEYS.length - 1; i >= 0; i--) {
      const items = task.stages[STUDY_STAGE_KEYS[i]] || [];
      if (items.length) { items[items.length - 1].done = false; break; }
    }
  }
  if (!task.date || task.date < today()) task.date = today();
  saveStudies();
  studyRerender();
  showToast(topic && reviewed
    ? `"${task.title}" desmarcado. As revisões já feitas foram mantidas.`
    : `"${task.title}" desmarcado: voltou para fazer e saiu das revisões.`);
}
function sendDoneTaskToReview(task) {
  sendStudyTaskToReview(task);
  saveStudies();
  studyRerender();
  showToast("Revisões agendadas: R7 daqui a 7 dias, depois 15, 30 e 60 dias.");
}

// ---- Revisão: "Como foi?" ----
// Fui mal: o assunto volta para a Solidificação (item "Refazer questões" daqui
// a 2 dias) e as revisões seguintes andam 2 dias (`shift`; com acerto baixo
// quem acerta as datas é studyReviewPace).
function studyReviewWentBad(topic, review, { shift = true } = {}) {
  const retryDate = addDaysIso(today(), 2);
  let task = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
  if (!task) {
    task = {
      id: makeId(), title: topic.title, subject: ensureStudySubject(topic.subject || "Geral"), date: retryDate, done: false,
      createdAt: Date.now(), planId: "", reviewTopicId: topic.id,
      stages: { conhecimento: [], reconhecimento: [], solidificacao: [] }
    };
    studiesState.tasks.push(task);
  }
  task.stages.solidificacao.push({ text: `Refazer questões (${review.stage} com dificuldade)`, done: false });
  task.done = false;
  task.date = retryDate;
  if (shift) topic.reviews.forEach((r) => { if (!r.done && r.dueDate) r.dueDate = addDaysIso(r.dueDate, 2); });
  return task;
}

// ---- Revisão: intervalo pelo acerto ----
// Com as questões da revisão registradas, a próxima revisão se ajusta ao
// acerto: abaixo de 60% ela vem antes (metade do intervalo, contado de hoje);
// com 85% ou mais (e sem "fui mal") ela vai mais longe (1,5 vez o intervalo).
// Entre os dois, nada muda. As revisões depois dela andam junto, sem mudar o
// espaço entre elas. `minDays`: dias mínimos até a próxima (3 quando há
// "Refazer questões" daqui a 2 dias). Devolve { review, sooner } ou null.
const REVIEW_PACE_LOW = 60;
const REVIEW_PACE_HIGH = 85;
function studyReviewPace(topic, review, pct, { minDays = 1, grade = "" } = {}) {
  const at = topic.reviews.indexOf(review);
  const next = topic.reviews.find((r, i) => i > at && !r.done && r.dueDate);
  if (!next || pct == null) return null;
  const days = (a, b) => Math.round((dateOfIsoSafe(b) - dateOfIsoSafe(a)) / 86400000);
  const gap = Math.max(1, Number(next.dayOffset) - Number(review.dayOffset) || days(review.dueDate, next.dueDate));
  const now = today();
  let target = "";
  // A matéria pesa junto: fraca (acerto geral baixo) não espaça e, na faixa do
  // meio, também antecipa (3/4 do intervalo); forte espaça um pouco mais.
  const subj = studySubjectLevel(topic.subject);
  let bySubject = false;
  if (pct < REVIEW_PACE_LOW) target = addDaysIso(now, Math.max(minDays, Math.ceil(gap / 2)));
  else if (pct >= REVIEW_PACE_HIGH && grade !== "mal" && subj.level !== "weak") target = addDaysIso(now, Math.round(gap * (subj.level === "strong" ? 1.7 : 1.5)));
  else if (subj.level === "weak" && pct < REVIEW_PACE_HIGH) { target = addDaysIso(now, Math.max(minDays, Math.ceil(gap * 0.75))); bySubject = true; }
  if (!target) return null;
  const sooner = pct < REVIEW_PACE_LOW || bySubject;
  if (sooner ? target >= next.dueDate : target <= next.dueDate) return null;
  const delta = days(next.dueDate, target);
  topic.reviews.forEach((r, i) => { if (i > at && !r.done && r.dueDate) r.dueDate = addDaysIso(r.dueDate, delta); });
  return { review: next, sooner, bySubject, subject: subj };
}

// ==================== Estudos · Preparação ANPD · Domínio ====================
// Mapas de Domínio (um por trilha) e indicador geral de preparação. Tudo é
// calculado a partir do que foi de fato registrado — questões, recuperações
// ativas e revisões de cada assunto —, nunca de valores de exemplo. Assunto sem
// histórico suficiente fica sem percentual.
//
// Domínio de um assunto = média ponderada dos componentes que têm dados:
//   Questões e aplicação prática ........ 40%  acerto nas questões (mín. 5 questões)
//   Recuperação ativa ................... 25%  acerto nas recuperações (mín. 5 itens)
//   Desempenho nas revisões ............. 25%  "como foi" das revisões (bem 100, mais ou menos 60, fui mal 20)
//   Retenção ao longo do tempo .......... 10%  desempenho nas revisões de 7 dias ou mais, reduzido
//                                              por revisão atrasada ou por muito tempo sem revisar
// Registros mais novos pesam mais (meia-vida de 90 dias). Só há domínio com 2 ou
// mais componentes com dados; os pesos dos que faltam são redistribuídos entre
// os que existem (e o assunto mostra de quantos componentes veio).
const ANPD_COMP_WEIGHTS = { q: 40, r: 25, v: 25, t: 10 };
const ANPD_GRADE_SCORE = { bem: 100, medio: 60, mal: 20 };
const ANPD_MIN_ITEMS = 5;
const ANPD_HALF_LIFE_DAYS = 90;
const ANPD_PRIORITY_WEIGHT = { alta: 3, media: 2, baixa: 1 };

function anpdCfg() { return studiesState.anpd.config; }

// Fotografia dos dados usados nos cálculos (evita procurar tarefa por tarefa).
function anpdCtx() {
  const a = studiesState.anpd;
  const tasks = new Map();
  studiesState.tasks.forEach((t) => { if (t.anpdSubject) tasks.set(t.anpdSubject, t); });
  const topics = new Map(studiesState.reviewTopics.map((t) => [t.id, t]));
  const touch = new Map();
  Object.entries(a.plan).forEach(([day, p]) => p.items.forEach((it) => {
    if (!it.done || !it.subject) return;
    const d = it.doneAt || day;
    if (!touch.get(it.subject) || touch.get(it.subject) < d) touch.set(it.subject, d);
  }));
  return { a, tasks, topics, touch, mods: new Map(a.modules.map((m) => [m.id, m])), now: today() };
}

function anpdDayDiff(fromIso, toIso) {
  return Math.round((dateOfIsoSafe(toIso) - dateOfIsoSafe(fromIso)) / 86400000);
}
function anpdLocalDate(value) {
  if (!value) return "";
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(value);
  return isNaN(d) ? "" : toIsoDate(d);
}
function anpdRecency(date, asOf) {
  return Math.pow(0.5, Math.max(0, anpdDayDiff(date, asOf)) / ANPD_HALF_LIFE_DAYS);
}
// Acerto (0–100) de registros { date, total, correct } até `asOf`, com os mais novos pesando mais.
function anpdRecordsScore(records, asOf) {
  let n = 0, wt = 0, wc = 0, last = "";
  (records || []).forEach((q) => {
    if (!q.date || q.date > asOf) return;
    const w = anpdRecency(q.date, asOf);
    n += q.total; wt += w * q.total; wc += w * q.correct;
    if (q.date > last) last = q.date;
  });
  return { n, score: n >= ANPD_MIN_ITEMS && wt > 0 ? (wc / wt) * 100 : null, last };
}
function anpdReviewScore(review) {
  if (review.grade && ANPD_GRADE_SCORE[review.grade] !== undefined) return ANPD_GRADE_SCORE[review.grade];
  const m = String(review.score || "").match(/^(\d+)\s*\/\s*(\d+)$/);
  return m && Number(m[2]) > 0 ? (Number(m[1]) / Number(m[2])) * 100 : null;
}

// Desempenho de um assunto em uma data. Sem tarefa ligada, não há histórico.
function anpdSubjectMetrics(sub, asOf, ctx) {
  asOf = asOf || ctx.now;
  const task = ctx.tasks.get(sub.id) || null;
  const topic = task && task.reviewTopicId ? ctx.topics.get(task.reviewTopicId) || null : null;
  const out = { task, topic, comps: { q: null, r: null, v: null, t: null }, domain: null, parts: 0, nQ: 0, accQ: null, nR: 0, last: "", trendDelta: null };
  if (!task) return out;
  const q = anpdRecordsScore(task.questions, asOf);
  const r = anpdRecordsScore(task.recalls, asOf);
  out.nQ = q.n; out.accQ = q.score; out.nR = r.n;
  out.comps.q = q.score;
  out.comps.r = r.score;
  let last = q.last > r.last ? q.last : r.last;
  // Revisões feitas até a data.
  const done = (topic ? topic.reviews : []).map((rv) => ({ rv, at: rv.done ? anpdLocalDate(rv.completedAt) : "" }))
    .filter((x) => x.rv.done && x.at && x.at <= asOf);
  const scored = done.map((x) => ({ ...x, s: anpdReviewScore(x.rv), w: anpdRecency(x.at, asOf) })).filter((x) => x.s !== null);
  if (scored.length) {
    const sw = scored.reduce((t, x) => t + x.w, 0);
    out.comps.v = scored.reduce((t, x) => t + x.s * x.w, 0) / sw;
    const long = scored.filter((x) => Number(x.rv.dayOffset) >= 7);
    if (long.length) {
      const lw = long.reduce((t, x) => t + x.w, 0);
      let ret = long.reduce((t, x) => t + x.s * x.w, 0) / lw;
      // Revisão vencida e não feita (na data): o que foi aprendido está esquecendo.
      const overdue = (topic.reviews).filter((rv) => rv.dueDate && rv.dueDate < asOf && !(rv.done && anpdLocalDate(rv.completedAt) <= asOf))
        .map((rv) => anpdDayDiff(rv.dueDate, asOf));
      const lastDone = done.reduce((m, x) => (x.at > m ? x.at : m), "");
      if (overdue.length) ret *= Math.max(0.6, 1 - Math.max(...overdue) / 90);
      else if (lastDone && !topic.reviews.some((rv) => !rv.done)) ret *= Math.max(0.7, 1 - Math.max(0, anpdDayDiff(lastDone, asOf) - 30) / 200);
      out.comps.t = ret;
    }
    const lastRev = done.reduce((m, x) => (x.at > m ? x.at : m), "");
    if (lastRev > last) last = lastRev;
  }
  const plan = ctx.touch.get(sub.id) || "";
  if (plan && plan <= asOf && plan > last) last = plan;
  out.last = last;
  let wsum = 0, vsum = 0;
  Object.keys(ANPD_COMP_WEIGHTS).forEach((k) => {
    if (out.comps[k] === null) return;
    out.parts++;
    wsum += ANPD_COMP_WEIGHTS[k];
    vsum += ANPD_COMP_WEIGHTS[k] * out.comps[k];
  });
  out.domain = out.parts >= 2 ? Math.round(vsum / wsum) : null;
  // Tendência: acerto dos últimos 30 dias contra o período anterior (questões e recuperações juntas).
  const pool = [...(task.questions || []), ...(task.recalls || [])].filter((x) => x.date <= asOf);
  const cut = addDaysIso(asOf, -30);
  const agg = (list) => list.reduce((t, x) => ({ n: t.n + x.total, c: t.c + x.correct }), { n: 0, c: 0 });
  const recent = agg(pool.filter((x) => x.date > cut)), prior = agg(pool.filter((x) => x.date <= cut));
  if (recent.n >= ANPD_MIN_ITEMS && prior.n >= ANPD_MIN_ITEMS) out.trendDelta = Math.round((recent.c / recent.n - prior.c / prior.n) * 100);
  return out;
}

// Etapa em que o assunto está: o que falta fazer (ver 16-estudos-trilhas-plano.js).
function anpdNextStep(task, topic) {
  if (!task) return { kind: "estudo", stage: "conhecimento", label: "Não iniciado" };
  const keys = ["conhecimento", "reconhecimento", "solidificacao"];
  const stage = keys.find((k) => !studyStageDone(task, k));
  if (stage === "conhecimento") return { kind: "estudo", stage, label: studyTaskStarted(task) ? "Em estudo" : "Não iniciado" };
  if (stage === "reconhecimento") return { kind: "recuperacao", stage, label: "Falta a recuperação ativa" };
  if (stage === "solidificacao") return { kind: "questoes", stage, label: "Faltam as questões" };
  const pending = topic ? topic.reviews.find((r) => !r.done) : null;
  if (pending) return { kind: "revisao", stage: "", label: pending.dueDate < today() ? `Revisão ${pending.stage} atrasada` : `Próxima revisão: ${pending.stage}` };
  return { kind: "concluido", stage: "", label: "Etapas e revisões concluídas" };
}

function anpdSubjectWeight(sub) { return ANPD_PRIORITY_WEIGHT[sub.priority] || 2; }
function anpdActiveModules(trackId, ctx) {
  return ctx.a.modules.filter((m) => m.track === trackId && m.active).sort((x, y) => x.order - y.order);
}
function anpdModuleSubjects(moduleId, ctx) {
  return ctx.a.subjects.filter((s) => s.module === moduleId && s.active).sort((x, y) => x.order - y.order);
}

// Relatório de uma trilha: módulos, assuntos, domínio e cobertura.
function anpdTrackReport(trackId, asOf, ctx) {
  ctx = ctx || anpdCtx();
  asOf = asOf || ctx.now;
  const cfg = ctx.a.config;
  let wAll = 0, wData = 0, vsum = 0, nData = 0, nTotal = 0;
  const modules = anpdActiveModules(trackId, ctx).map((module) => {
    const subjects = anpdModuleSubjects(module.id, ctx).map((subject) => ({ subject, m: anpdSubjectMetrics(subject, asOf, ctx) }));
    let mw = 0, mv = 0, mdata = 0;
    subjects.forEach(({ subject, m }) => {
      const w = anpdSubjectWeight(subject);
      wAll += w * module.weight; nTotal++;
      if (m.domain === null) return;
      mdata++; mw += w; mv += w * m.domain;
      wData += w * module.weight; vsum += w * module.weight * m.domain; nData++;
    });
    return { module, subjects, nData: mdata, nTotal: subjects.length, domain: mw ? Math.round(mv / mw) : null };
  });
  const coverage = wAll ? wData / wAll : 0;
  const domain = wData ? Math.round(vsum / wData) : null;
  const sufficient = domain !== null && nData >= cfg.minSubjects && coverage * 100 >= cfg.minCoveragePct;
  return { trackId, modules, domain, coverage, nData, nTotal, sufficient };
}

// Indicador geral: só existe com dados suficientes nas três trilhas.
function anpdOverall(asOf, ctx) {
  ctx = ctx || anpdCtx();
  const a = ctx.a;
  const tracks = a.tracks.map((t) => ({ ...t, ...anpdTrackReport(t.id, asOf, ctx), weight: a.config.readyWeight[t.id] || 0 }));
  const lacking = tracks.filter((t) => !t.sufficient);
  const ready = lacking.length === 0 && tracks.some((t) => t.weight > 0);
  const wsum = tracks.reduce((s, t) => s + t.weight, 0);
  const value = ready && wsum ? Math.round(tracks.reduce((s, t) => s + t.weight * t.domain, 0) / wsum) : null;
  const rated = tracks.filter((t) => t.domain !== null);
  const strongest = rated.length > 1 ? rated.reduce((b, t) => (t.domain > b.domain ? t : b)) : null;
  const weakest = rated.length > 1 ? rated.reduce((b, t) => (t.domain < b.domain ? t : b)) : null;
  return { tracks, ready, value, lacking, strongest, weakest, gap: strongest && weakest ? strongest.domain - weakest.domain : 0 };
}

// Evolução: o mesmo cálculo refeito com os registros até 30 e 90 dias atrás.
function anpdEvolution(ctx) {
  ctx = ctx || anpdCtx();
  const at = (days) => anpdOverall(addDaysIso(ctx.now, -days), ctx);
  const now = anpdOverall(ctx.now, ctx), d30 = at(30), d90 = at(90);
  const delta = (cur, past) => (cur !== null && past !== null ? cur - past : null);
  const rows = now.tracks.map((t, i) => {
    const p30 = d30.tracks[i], p90 = d90.tracks[i];
    const ok = (p) => p.nData >= 3 && t.nData >= 3;
    return { id: t.id, now: t.domain, d30: ok(p30) ? delta(t.domain, p30.domain) : null, d90: ok(p90) ? delta(t.domain, p90.domain) : null };
  });
  return { now, rows, overall30: delta(now.value, d30.value), overall90: delta(now.value, d90.value) };
}

// Assuntos que mais precisam de atenção (com dados): pouco domínio, revisão
// atrasada, queda recente ou muito tempo sem revisar, ponderados pela prioridade.
function anpdAttention(limit, ctx) {
  ctx = ctx || anpdCtx();
  const now = ctx.now;
  const rows = [];
  ctx.a.subjects.forEach((subject) => {
    const module = ctx.mods.get(subject.module);
    if (!subject.active || !module || !module.active) return;
    const m = anpdSubjectMetrics(subject, now, ctx);
    const overdue = m.topic ? m.topic.reviews.filter((r) => !r.done && r.dueDate && r.dueDate < now).length : 0;
    if (m.domain === null && !overdue) return;
    const stale = m.last ? Math.min(1, Math.max(0, anpdDayDiff(m.last, now) - 21) / 60) : 0;
    const falling = m.trendDelta !== null && m.trendDelta <= -10 ? 1 : 0;
    const low = m.domain === null ? 0.4 : 1 - m.domain / 100;
    const score = (anpdSubjectWeight(subject) / 3) * (0.55 * low + 0.2 * Math.min(1, overdue / 2) + 0.15 * stale + 0.1 * falling);
    const reasons = [];
    if (m.domain !== null && m.domain < 70) reasons.push(`domínio ${m.domain}%`);
    if (overdue) reasons.push(overdue === 1 ? "1 revisão atrasada" : `${overdue} revisões atrasadas`);
    if (falling) reasons.push(`caindo (${m.trendDelta} pontos)`);
    if (stale >= 0.5) reasons.push(`${anpdDayDiff(m.last, now)} dias sem estudar`);
    if (!reasons.length) return;
    rows.push({ subject, module, track: module.track, m, score, reasons });
  });
  return rows.sort((x, y) => y.score - x.score).slice(0, limit || 5);
}
// ==================== Estudos · Preparação ANPD · Cronograma integrado ====================
// Um só cronograma diário para as três trilhas. O dia é montado assim:
//  1. Tempo disponível do dia (por dia da semana, editável).
//  2. Revisões vencidas entram primeiro, num espaço reservado (teto % do dia, e
//     o dobro se houver muitas atrasadas) — revisão nunca conta como conteúdo novo.
//  3. O tempo que sobra é repartido entre as trilhas pelos percentuais (60/30/10,
//     editáveis); o tempo que a trilha já gastou com revisões sai da parte dela.
//  4. Em cada trilha, as atividades candidatas são ordenadas por uma nota que
//     equilibra importância, domínio atual, tempo sem estudar, desempenho em
//     questões (e queda recente); há uma cota para manutenção do que já é dominado.
//  5. Se sobrar tempo (trilha sem candidatos), ele é usado pelas melhores
//     atividades das outras trilhas. A quantidade de atividades é o que couber.
// O plano de hoje é gravado (não muda sozinho durante o dia nem duplica);
// os dias seguintes são só previsão, recalculada a cada abertura.
const ANPD_KIND_LABEL = { estudo: "Estudar", recuperacao: "Recuperação ativa", questoes: "Questões", revisao: "Revisão" };
const ANPD_REVIEW_MINUTES = 15;
const ANPD_MIN_BLOCK = 15;

function anpdWeekdayOf(iso) { return dateOfIsoSafe(iso).getDay(); }
function anpdMinutesOn(iso) { return anpdCfg().minutesByWeekday[anpdWeekdayOf(iso)] || 0; }

// Minutos de cada tipo de atividade de um assunto.
function anpdItemMinutes(sub, module, kind, reinforce) {
  if (kind === "revisao") return ANPD_REVIEW_MINUTES;
  if (reinforce === "manutencao") return 15;
  if (kind === "estudo") return sub.minutes || (module && module.track === "t3" ? 30 : ({ 1: 35, 2: 45, 3: 60 })[sub.difficulty] || 45);
  if (kind === "recuperacao") return 20;
  return sub.difficulty === 3 ? 30 : 25;
}

// Cria (ou acha) a tarefa de Estudos que guarda o histórico do assunto.
function anpdEnsureTask(sub) {
  let task = studiesState.tasks.find((t) => t.anpdSubject === sub.id);
  if (task) return task;
  const module = studiesState.anpd.modules.find((m) => m.id === sub.module);
  // Tarefa antiga com o mesmo título e sem ligação: aproveita o histórico em vez de duplicar.
  const key = normalizeSearchText(sub.title);
  task = studiesState.tasks.find((t) => !t.anpdSubject && t.kind !== "juris" && normalizeSearchText(t.title) === key);
  if (task) { task.anpdSubject = sub.id; return task; }
  task = {
    id: makeId(), title: sub.title, subject: ensureStudySubject((module && module.name) || "Preparação ANPD"),
    date: "", done: false, createdAt: Date.now(), planId: "", examId: "", reviewTopicId: "", notes: "",
    questions: [], recalls: [], anpdSubject: sub.id,
    stages: {
      conhecimento: [{ text: "Leitura da norma e do material (videoaula)", done: false }],
      reconhecimento: [{ text: "Recuperação ativa: resumo de memória ou flashcards", done: false }],
      solidificacao: [{ text: "Resolver questões", done: false }]
    }
  };
  studiesState.tasks.push(task);
  return task;
}

// ---- Nota de cada candidato ----
function anpdPriorityNorm(p) { return p === "alta" ? 1 : p === "baixa" ? 0.3 : 0.6; }

// Módulos em que o acerto dos últimos 30 dias caiu em relação ao período anterior.
function anpdFallingModules(ctx) {
  const falling = new Map();
  const cut = addDaysIso(ctx.now, -30);
  ctx.a.modules.forEach((module) => {
    let rn = 0, rc = 0, pn = 0, pc = 0;
    ctx.a.subjects.filter((s) => s.module === module.id).forEach((s) => {
      const t = ctx.tasks.get(s.id);
      if (!t) return;
      [...(t.questions || []), ...(t.recalls || [])].forEach((x) => {
        if (x.date > cut) { rn += x.total; rc += x.correct; } else { pn += x.total; pc += x.correct; }
      });
    });
    if (rn >= 10 && pn >= 10) {
      const delta = Math.round((rc / rn - pc / pn) * 100);
      if (delta <= -8) falling.set(module.id, delta);
    }
  });
  return falling;
}

// Candidatas de uma trilha para um dia (no máximo uma por assunto).
function anpdCandidates(trackId, iso, ctx, extra) {
  const { sim, taken, falling, maxFreq } = extra;
  const order = [];
  anpdActiveModules(trackId, ctx).forEach((module) => anpdModuleSubjects(module.id, ctx).forEach((s) => order.push({ s, module })));
  const list = [];
  order.forEach(({ s, module }, pos) => {
    if (taken.has(s.id)) return;
    const m = anpdSubjectMetrics(s, iso, ctx);
    const simStep = sim && sim.stage.get(s.id);
    const step = simStep || anpdNextStep(m.task, m.topic);
    const last = sim && sim.touch.get(s.id) && sim.touch.get(s.id) > m.last ? sim.touch.get(s.id) : m.last;
    const days = last ? anpdDayDiff(last, iso) : null;
    // Tocado hoje: o próximo passo fica para outro dia (recuperar no dia seguinte espaça melhor).
    if (last === iso) return;
    const started = Boolean(m.task && studyTaskStarted(m.task)) || Boolean(simStep);
    let kind = step.kind, stage = step.stage, reason = "", reinforce = "";
    const dom = m.domain;
    if (kind === "revisao" || kind === "concluido") {
      // Etapas feitas: reforço só se o domínio pede ou se faz tempo; as revisões já vêm pela fila de revisões.
      if (dom !== null && dom < 70) {
        const q = m.comps.q, r = m.comps.r;
        kind = q === null || r === null || q <= r ? "questoes" : "recuperacao";
        reinforce = "reforco"; stage = "reforco";
        reason = `Domínio de ${dom}%: reforçar com ${kind === "questoes" ? "questões" : "recuperação ativa"}`;
      } else if (dom !== null && days !== null && days >= 30) {
        kind = "recuperacao"; reinforce = "manutencao"; stage = "reforco";
        reason = `Manutenção: domínio de ${dom}%, ${days} dias sem estudar`;
      } else if (dom === null && started && m.task && studyTaskStarted(m.task) && !(simStep)) {
        kind = "questoes"; reinforce = "reforco"; stage = "reforco";
        reason = "Poucos dados: registre questões para medir o domínio";
      } else return;
    } else if (kind === "estudo") {
      reason = started ? "Continuar o estudo do assunto" : "Assunto novo";
    } else if (kind === "recuperacao") {
      reason = "Recuperação ativa do que foi estudado";
    } else if (kind === "questoes") {
      reason = "Questões para consolidar";
    }
    const modFactor = 0.8 + 0.2 * (module.weight / 5);
    let importance = anpdPriorityNorm(s.priority) * modFactor;
    if (s.freq !== null && maxFreq > 0) importance = 0.7 * importance + 0.3 * (s.freq / maxFreq);
    const need = dom !== null ? 1 - dom / 100 : started ? 0.6 : 0.7;
    const stale = last ? Math.min(1, Math.max(0, days - 14) / 76) : started ? 0.5 : 0;
    let perf = m.accQ !== null ? Math.max(0, (80 - m.accQ) / 80) : 0;
    if (m.trendDelta !== null && m.trendDelta <= -10) perf = Math.min(1, perf + 0.3);
    let score = 0.3 * importance + 0.3 * need + 0.2 * stale + 0.2 * Math.min(1, perf) + 0.05 * (1 - pos / Math.max(1, order.length));
    if (falling.has(module.id) && started) { score += 0.15; if (!/queda/.test(reason)) reason += ` · desempenho do módulo em queda (${falling.get(module.id)} pontos)`; }
    if (kind === "questoes" && m.accQ !== null && m.accQ < 60 && !reinforce) reason = `Acerto de ${Math.round(m.accQ)}% nas questões: consolidar`;
    list.push({
      subject: s, module, kind, stage, reinforce, reason, score,
      minutes: anpdItemMinutes(s, module, kind, reinforce)
    });
  });
  return list.sort((x, y) => y.score - x.score);
}

// Revisões vencidas das tarefas da matriz: só a próxima de cada assunto.
function anpdDueReviews(iso, ctx, sim) {
  const out = [];
  ctx.a.subjects.forEach((s) => {
    const module = ctx.mods.get(s.module);
    if (!s.active || !module || !module.active) return;
    const task = ctx.tasks.get(s.id);
    const topic = task && task.reviewTopicId ? ctx.topics.get(task.reviewTopicId) : null;
    if (!topic) return;
    const idx = topic.reviews.findIndex((r) => !r.done);
    const rv = idx >= 0 ? topic.reviews[idx] : null;
    if (!rv || !rv.dueDate || rv.dueDate > iso) return;
    if (sim && sim.used.has(topic.id + ":" + idx)) return;
    const m = anpdSubjectMetrics(s, iso, ctx);
    const late = anpdDayDiff(rv.dueDate, iso);
    // Quanto mais atrasada, menor o domínio e maior a prioridade, mais urgente.
    const urgency = late * 0.05 + (m.domain === null ? 0.3 : 1 - m.domain / 100) * 0.5 + anpdPriorityNorm(s.priority) * 0.3;
    out.push({ s, module, topic, idx, rv, late, urgency, key: topic.id + ":" + idx });
  });
  sim && sim.reviews.forEach((v) => {
    if (v.due > iso || sim.used.has(v.key)) return;
    const s = ctx.a.subjects.find((x) => x.id === v.subject);
    const module = s && ctx.mods.get(s.module);
    if (!s || !module) return;
    out.push({ s, module, topic: null, idx: v.idx, rv: { stage: v.stage }, late: anpdDayDiff(v.due, iso), urgency: 0.4, key: v.key, virtual: true });
  });
  return out.sort((x, y) => y.urgency - x.urgency);
}

function anpdItemFromCandidate(c, iso) {
  return {
    id: `${iso}:${c.kind}:${c.subject.id}`, kind: c.kind, track: c.module.track, module: c.module.id, subject: c.subject.id,
    title: c.subject.title, stage: c.stage, reason: c.reason, minutes: c.minutes, topicId: "", reviewIdx: 0,
    done: false, doneAt: "", perf: null, pinned: false
  };
}

// Monta os itens de um dia. `keep` = itens já feitos ou fixados, que ficam.
function anpdBuildItems(iso, minutes, keep, ctx, sim) {
  const cfg = ctx.a.config;
  const taken = new Set(keep.map((it) => it.subject).filter(Boolean));
  keep.forEach((it) => { if (it.kind === "revisao") taken.add(`rev:${it.topicId}:${it.reviewIdx}`); });
  const shareSum = ["t1", "t2", "t3"].reduce((s, t) => s + (cfg.timeShare[t] || 0), 0) || 1;
  const share = (t) => (cfg.timeShare[t] || 0) / shareSum;
  const keptMin = { t1: 0, t2: 0, t3: 0 };
  keep.forEach((it) => { keptMin[it.track] += it.minutes; });
  let used = keep.reduce((s, it) => s + it.minutes, 0);
  const items = [];

  // 1. Revisões (espaço reservado, fora da conta de conteúdo novo).
  const due = anpdDueReviews(iso, ctx, sim).filter((r) => !taken.has("rev:" + r.key));
  const cap = Math.max(ANPD_REVIEW_MINUTES, Math.round(minutes * cfg.reviewCapPct / 100 * (due.length >= 5 ? 2 : 1)));
  const reviewMin = { t1: 0, t2: 0, t3: 0 };
  let reviewsLeft = 0, reviewUsed = keep.filter((it) => it.kind === "revisao").reduce((s, it) => s + it.minutes, 0);
  due.forEach((r) => {
    if (reviewUsed + ANPD_REVIEW_MINUTES > cap || used + ANPD_REVIEW_MINUTES > minutes) { reviewsLeft++; return; }
    const track = r.module.track;
    items.push({
      id: `${iso}:revisao:${r.key}`, kind: "revisao", track, module: r.module.id, subject: r.s.id, title: r.s.title,
      stage: "revisao", reason: r.late > 0 ? `${r.rv.stage} atrasada há ${plural(r.late, "dia", "dias")}` : `${r.rv.stage} de hoje`,
      minutes: ANPD_REVIEW_MINUTES, topicId: r.topic ? r.topic.id : "", reviewIdx: r.idx, done: false, doneAt: "", perf: null, pinned: false
    });
    reviewUsed += ANPD_REVIEW_MINUTES; used += ANPD_REVIEW_MINUTES; reviewMin[track] += ANPD_REVIEW_MINUTES;
    taken.add(r.s.id);
    if (sim) sim.used.add(r.key);
  });

  // 2. Orçamento de cada trilha com o que sobrou.
  const left = Math.max(0, minutes - used);
  const deficit = {};
  ["t1", "t2", "t3"].forEach((t) => { deficit[t] = Math.max(0, minutes * share(t) - reviewMin[t] - keptMin[t]); });
  const dsum = deficit.t1 + deficit.t2 + deficit.t3;
  const budget = {};
  ["t1", "t2", "t3"].forEach((t) => { budget[t] = dsum ? left * deficit[t] / dsum : left * share(t); });

  const falling = anpdFallingModules(ctx);
  const maxFreq = ctx.a.subjects.reduce((mx, s) => (s.freq !== null && s.freq > mx ? s.freq : mx), 0);
  const extra = { sim, taken, falling, maxFreq };
  const pool = {};
  ["t1", "t2", "t3"].forEach((t) => { pool[t] = anpdCandidates(t, iso, ctx, extra); });
  const fits = (c, room) => room >= Math.max(ANPD_MIN_BLOCK, c.minutes * 0.5);
  const take = (c, room) => {
    if (taken.has(c.subject.id)) return 0;
    const it = anpdItemFromCandidate(c, iso);
    it.minutes = Math.min(c.minutes, Math.max(ANPD_MIN_BLOCK, Math.floor(room / 5) * 5));
    items.push(it); taken.add(c.subject.id); used += it.minutes;
    if (sim) anpdSimAdvance(sim, c, iso);
    return it.minutes;
  };

  ["t1", "t2", "t3"].forEach((t) => {
    let room = budget[t];
    // Cota de manutenção: o que já é dominado e está parado também entra (até 1 por trilha, com orçamento de 40 min ou mais).
    const maint = pool[t].find((c) => c.reinforce === "manutencao");
    if (maint && room >= 40 && fits(maint, room)) room -= take(maint, room);
    pool[t].forEach((c) => {
      if (room < ANPD_MIN_BLOCK || taken.has(c.subject.id) || !fits(c, room) || used >= minutes) return;
      room -= take(c, Math.min(room, minutes - used));
    });
  });
  // 3. Tempo que sobrou (trilha sem candidatos): melhores das outras.
  const rest = ["t1", "t2", "t3"].flatMap((t) => pool[t]).sort((x, y) => y.score - x.score);
  rest.forEach((c) => {
    const room = minutes - used;
    if (room < ANPD_MIN_BLOCK || taken.has(c.subject.id) || !fits(c, room)) return;
    take(c, room);
  });
  return { items, reviewsLeft, reviewMinutes: reviewUsed };
}

function anpdSimNew() { return { stage: new Map(), touch: new Map(), reviews: [], used: new Set() }; }
// Na previsão, o que foi planejado vira feito: o assunto anda uma etapa e agenda revisões.
function anpdSimAdvance(sim, c, iso) {
  const id = c.subject.id;
  sim.touch.set(id, iso);
  if (c.reinforce) return;
  if (c.kind === "estudo") {
    sim.stage.set(id, { kind: "recuperacao", stage: "reconhecimento", label: "" });
    // Concluir o estudo já agenda as revisões (ver anpdCompleteStudy).
    if (c.stage === "conhecimento") STUDY_REVIEW_INTERVALS.forEach((d, i) => sim.reviews.push({ key: `v:${id}:${d}`, subject: id, due: addDaysIso(iso, d), idx: i, stage: "R" + d }));
  } else if (c.kind === "recuperacao") sim.stage.set(id, { kind: "questoes", stage: "solidificacao", label: "" });
  else if (c.kind === "questoes") sim.stage.set(id, { kind: "concluido", stage: "", label: "" });
}

// ---- Plano de hoje (gravado) ----
function anpdPlanDay(iso) { return studiesState.anpd.plan[iso] || null; }

function anpdItemDoneState(it, day, ctx) {
  if (it.done) return { done: true, at: it.doneAt || day, perf: it.perf };
  if (it.kind === "revisao") {
    const topic = ctx.topics.get(it.topicId);
    const rv = topic && topic.reviews[it.reviewIdx];
    if (rv && rv.done) return { done: true, at: anpdLocalDate(rv.completedAt) || day, perf: null };
    return { done: false };
  }
  const task = ctx.tasks.get(it.subject);
  if (!task) return { done: false };
  const on = (list) => (list || []).filter((x) => x.date === day);
  const sum = (list) => { const t = list.reduce((a, x) => a + x.total, 0); return t ? { total: t, correct: list.reduce((a, x) => a + x.correct, 0) } : null; };
  if (it.kind === "estudo" && it.stage === "conhecimento" && studyStageDone(task, "conhecimento")) return { done: true, at: day, perf: null };
  if (it.kind === "recuperacao") {
    const rec = on(task.recalls);
    if (rec.length) return { done: true, at: day, perf: sum(rec) };
    if (it.stage === "reconhecimento" && studyStageDone(task, "reconhecimento")) return { done: true, at: day, perf: null };
  }
  if (it.kind === "questoes") {
    const qs = on(task.questions);
    if (qs.length) return { done: true, at: day, perf: sum(qs) };
    if (it.stage === "solidificacao" && studyStageDone(task, "solidificacao")) return { done: true, at: day, perf: null };
  }
  return { done: false };
}

// Atualiza no plano o que foi feito por qualquer caminho (cronograma, revisão, questões…).
function anpdSyncPlan(ctx) {
  ctx = ctx || anpdCtx();
  let changed = false;
  const from = addDaysIso(ctx.now, -35);
  Object.entries(ctx.a.plan).forEach(([day, p]) => {
    if (day < from || day > ctx.now) return;
    p.items.forEach((it) => {
      if (it.done) return;
      const st = anpdItemDoneState(it, day, ctx);
      if (st.done) { it.done = true; it.doneAt = st.at || day; if (st.perf) it.perf = st.perf; changed = true; }
    });
  });
  return changed;
}

// O que ficou por fazer em um dia passa sozinho para o dia seguinte, sem
// acumular: só o dia anterior conta e o total respeita o tempo do novo dia.
// Revisões ficam de fora (voltam atrasadas pelo próprio agendamento) e o que
// não couber reaparece pelo ritmo normal do plano.
function anpdCarryItems(items, minutes, toIso) {
  const out = [];
  let used = 0;
  (items || []).forEach((it) => {
    if (it.done || it.kind === "revisao" || !it.subject) return;
    const left = minutes - used;
    if (left < ANPD_MIN_BLOCK) return;
    const mins = Math.min(it.minutes, Math.floor(left / 5) * 5);
    if (mins < ANPD_MIN_BLOCK) return;
    const fromIso = (it.id || "").slice(0, 10);
    out.push({ ...it, id: `${toIso}:${it.kind}:${it.subject}`, minutes: mins, slot: "", time: "", pinned: true, done: false, doneAt: "", perf: null,
      reason: `ficou de ${/^d{4}-d{2}-d{2}$/.test(fromIso) ? formatDate(fromIso) : "antes"}` });
    used += mins;
  });
  return out;
}

// Cria o plano de hoje, se ainda não existir. Devolve true se criou.
function anpdEnsureToday() {
  const a = studiesState.anpd;
  const iso = today();
  const prev = a.plan[iso];
  if (prev && !prev.carry) return false;
  // Dia que só tinha atividades adiadas: elas ficam e o resto do plano é montado em volta.
  const minutes = anpdMinutesOn(iso);
  const ctx = anpdCtx();
  anpdSyncPlan(ctx);
  const keep = prev ? [...prev.items] : [];
  // O que o último dia com plano deixou por fazer vem para hoje (atrasa, não acumula).
  const lastDay = Object.keys(a.plan).filter((d) => d < iso).sort().pop();
  if (lastDay) {
    const used = keep.reduce((s, x) => s + x.minutes, 0);
    anpdCarryItems(a.plan[lastDay].items, minutes - used, iso).forEach((c) => {
      if (!keep.some((x) => x.subject === c.subject)) keep.push(c);
    });
  }
  const built = anpdBuildItems(iso, minutes, keep, ctx, null);
  a.plan[iso] = { minutes, createdAt: prev ? prev.createdAt : Date.now(), items: [...keep, ...built.items] };
  return true;
}

// ---- Horário e adiamento de uma atividade de hoje ----
// Horário dentro de um bloco do dia (manhã, trabalho, noite…) já põe a
// atividade nele; fora dos blocos ela fica no quadro do estudo, com a hora.
function anpdSetItemTime(id, time) {
  const plan = anpdPlanDay(today());
  const it = plan && plan.items.find((x) => x.id === id);
  if (!it) return null;
  it.time = /^([01]\d|2[0-3]):[0-5]\d$/.test(time || "") ? time : "";
  if (it.time) {
    const s = typeof suggestTaskSlot === "function" ? suggestTaskSlot({ time: it.time, date: today() }) : { id: "livre" };
    it.slot = s.id !== "livre" ? s.id : "";
  }
  return it;
}
// Manda uma atividade pendente de hoje para o dia seguinte (sem bloco nem
// horário). Devolve o item no novo dia, ou null.
function anpdMoveToTomorrow(id) {
  const a = studiesState.anpd;
  const iso = today();
  const plan = a.plan[iso];
  const it = plan && plan.items.find((x) => x.id === id);
  if (!it || it.done) return null;
  const next = addDaysIso(iso, 1);
  plan.items = plan.items.filter((x) => x !== it);
  const dest = a.plan[next] || (a.plan[next] = { minutes: anpdMinutesOn(next), createdAt: Date.now(), items: [], carry: true });
  const moved = { ...it, id: it.id.startsWith(iso + ":") ? next + it.id.slice(iso.length) : `${next}:${it.kind}:${it.subject}`, slot: "", time: "", pinned: true };
  const same = dest.items.find((x) => x.id === moved.id);
  if (!same) dest.items.push(moved);
  return same || moved;
}

// Refaz as atividades que ainda não foram feitas (as feitas e as fixadas ficam).
function anpdRegenerateToday(minutes) {
  const a = studiesState.anpd;
  const iso = today();
  const ctx = anpdCtx();
  anpdSyncPlan(ctx);
  const prev = a.plan[iso];
  const total = minutes !== undefined ? minutes : (prev ? prev.minutes : anpdMinutesOn(iso));
  const keep = prev ? prev.items.filter((it) => it.done || it.pinned) : [];
  const ctx2 = anpdCtx();
  const built = anpdBuildItems(iso, total, keep, ctx2, null);
  a.plan[iso] = { minutes: total, createdAt: prev ? prev.createdAt : Date.now(), items: [...keep, ...built.items] };
}

// "Estudar hoje": põe um assunto no plano de hoje (no passo em que ele está).
function anpdPinToday(subjectId, kindWanted) {
  const a = studiesState.anpd;
  const sub = a.subjects.find((s) => s.id === subjectId);
  const module = sub && a.modules.find((m) => m.id === sub.module);
  if (!sub || !module) return null;
  const iso = today();
  if (!a.plan[iso] || a.plan[iso].carry) anpdEnsureToday();
  const plan = a.plan[iso];
  const existing = plan.items.find((it) => it.subject === sub.id && it.kind !== "revisao" && (!it.done || !kindWanted || it.kind === kindWanted));
  if (existing) { existing.pinned = true; return existing; }
  const ctx = anpdCtx();
  const m = anpdSubjectMetrics(sub, iso, ctx);
  const step = anpdNextStep(m.task, m.topic);
  let kind = kindWanted || (["estudo", "recuperacao", "questoes"].includes(step.kind) ? step.kind : "questoes");
  const stage = kindWanted ? (kind === "estudo" ? "conhecimento" : kind === "recuperacao" ? "reconhecimento" : "solidificacao") : (step.stage || "reforco");
  const reinforce = !["estudo", "recuperacao", "questoes"].includes(step.kind) || (kindWanted && kindWanted !== step.kind);
  const it = {
    id: `${iso}:${kind}:${sub.id}`, kind, track: module.track, module: module.id, subject: sub.id, title: sub.title,
    stage: reinforce ? "reforco" : stage, reason: "Escolhido por você para hoje", minutes: anpdItemMinutes(sub, module, kind, ""),
    topicId: "", reviewIdx: 0, done: false, doneAt: "", perf: null, pinned: true
  };
  plan.items.push(it);
  return it;
}

// ---- Conclusão das atividades ----
function anpdMarkStage(task, key) {
  const items = task.stages[key] || (task.stages[key] = []);
  if (!items.length) items.push({ text: key === "conhecimento" ? "Estudo" : key === "reconhecimento" ? "Recuperação ativa" : "Resolver questões", done: true });
  items.forEach((i) => { i.done = true; });
}
function anpdFinishItem(it, iso, perf) {
  it.done = true; it.doneAt = iso || today();
  if (perf) it.perf = perf;
}
function anpdPlanItem(itemId) {
  for (const [day, p] of Object.entries(studiesState.anpd.plan)) {
    const it = p.items.find((x) => x.id === itemId);
    if (it) return { day, item: it };
  }
  return null;
}
// Estudo concluído: marca a etapa Conhecimento e já agenda as revisões
// (R7, R15, R30 e R60) a partir de hoje. A recuperação ativa e as questões
// continuam aparecendo no plano, mas não seguram mais as revisões.
function anpdCompleteStudy(itemId) {
  const found = anpdPlanItem(itemId);
  if (!found) return;
  const sub = studiesState.anpd.subjects.find((s) => s.id === found.item.subject);
  if (!sub) return;
  const task = anpdEnsureTask(sub);
  if (found.item.stage === "reforco") anpdFinishItem(found.item, today());
  else { anpdMarkStage(task, "conhecimento"); anpdFinishItem(found.item, today()); }
  const scheduled = !studyTaskReviewTopic(task);
  if (scheduled) sendStudyTaskToReview(task);
  onStudyStageItemChanged(task);
  if (scheduled) showToast(`"${task.title}" concluído. Revisões agendadas: R7 daqui a 7 dias, depois 15, 30 e 60 dias.`);
}
// Desmarcar um bloco feito no Cronograma de hoje: ele volta para fazer e sai o
// que o registro tinha marcado. Estudo desmarcado sai das revisões (se nenhuma
// revisão foi feita ainda); questões e recuperação tiram o registro do dia.
function anpdDropRecord(list, day, perf) {
  const out = (list || []).slice();
  for (let i = out.length - 1; i >= 0; i--) {
    const r = out[i];
    if (r.date !== day) continue;
    if (perf && (r.total !== perf.total || r.correct !== perf.correct)) continue;
    out.splice(i, 1);
    break;
  }
  return out;
}
function anpdUndoItem(itemId) {
  const found = anpdPlanItem(itemId);
  if (!found || !found.item.done) return null;
  const it = found.item;
  const day = it.doneAt || found.day;
  const task = it.subject ? studiesState.tasks.find((t) => t.anpdSubject === it.subject) : null;
  let leftReviews = false;
  if (it.kind === "revisao") {
    const topic = studiesState.reviewTopics.find((t) => t.id === it.topicId);
    const rv = topic && topic.reviews[it.reviewIdx];
    if (rv && rv.done) {
      const owner = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
      const m = /^(\d+)\/(\d+)$/.exec(rv.score || "");
      if (owner && m) owner.questions = anpdDropRecord(owner.questions, anpdLocalDate(rv.completedAt) || day, { correct: Number(m[1]), total: Number(m[2]) });
      rv.done = false; rv.completedAt = null; rv.score = ""; rv.grade = "";
    }
  } else if (task) {
    if (it.kind === "estudo") {
      if (it.stage !== "reforco") {
        (task.stages.conhecimento || []).forEach((i) => { i.done = false; });
        const topic = studyTaskReviewTopic(task);
        if (topic && !topic.reviews.some((r) => r.done)) {
          studiesState.reviewTopics = studiesState.reviewTopics.filter((r) => r.id !== topic.id);
          task.reviewTopicId = "";
        } else if (topic) leftReviews = true;
      }
    } else if (it.kind === "recuperacao") {
      task.recalls = anpdDropRecord(task.recalls, day, it.perf);
      if (it.stage === "reconhecimento") (task.stages.reconhecimento || []).forEach((i) => { i.done = false; });
    } else if (it.kind === "questoes") {
      task.questions = anpdDropRecord(task.questions, day, it.perf);
      const items = task.stages.solidificacao || [];
      for (let i = items.length - 1; i >= 0; i--) {
        if (items[i].done && /quest/i.test(items[i].text)) { items[i].done = false; break; }
      }
    }
    task.done = false;
  }
  it.done = false; it.doneAt = ""; it.perf = null;
  return { item: it, leftReviews };
}
// Assuntos da matriz com o estudo feito antes desta regra e sem revisões:
// agenda a partir do dia em que o estudo foi concluído.
function anpdBackfillReviews() {
  const a = studiesState.anpd;
  let changed = false;
  a.subjects.forEach((sub) => {
    const task = studiesState.tasks.find((t) => t.anpdSubject === sub.id);
    if (!task || studyTaskReviewTopic(task) || !studyStageDone(task, "conhecimento")) return;
    if (!(task.stages.conhecimento || []).length && !task.done) return;
    let day = "";
    Object.entries(a.plan).forEach(([d, p]) => p.items.forEach((it) => {
      if (it.subject === sub.id && it.kind === "estudo" && it.done) {
        const at = it.doneAt || d;
        if (!day || at < day) day = at;
      }
    }));
    sendStudyTaskToReview(task, day || today());
    changed = true;
  });
  return changed;
}
// Recuperação ativa registrada: total de pontos/cartões e quantos lembrou.
function anpdRecordRecall(subjectId, total, correct, note, itemId, minutes) {
  const sub = studiesState.anpd.subjects.find((s) => s.id === subjectId);
  if (!sub) return false;
  total = Math.round(Number(total) || 0); correct = Math.round(Number(correct) || 0);
  if (total <= 0 || correct < 0 || correct > total) return false;
  const task = anpdEnsureTask(sub);
  task.recalls = [...(task.recalls || []), { date: today(), total, correct, note: String(note || "").slice(0, 400) }];
  const found = itemId ? anpdPlanItem(itemId) : null;
  if (found) {
    anpdFinishItem(found.item, today(), { total, correct });
    if (found.item.stage === "reconhecimento") anpdMarkStage(task, "reconhecimento");
  } else {
    if (studyStageDone(task, "conhecimento") && !studyStageDone(task, "reconhecimento")) anpdMarkStage(task, "reconhecimento");
    if (minutes) anpdLogMinutes(sub, "recuperacao", minutes);
  }
  onStudyStageItemChanged(task);
  return true;
}
// Questões resolvidas: contam no acerto do assunto e marcam o item de questões da Solidificação.
function anpdRecordQuestions(subjectId, total, correct, note, itemId, minutes) {
  const sub = studiesState.anpd.subjects.find((s) => s.id === subjectId);
  if (!sub) return false;
  total = Math.round(Number(total) || 0); correct = Math.round(Number(correct) || 0);
  if (total <= 0 || correct < 0 || correct > total) return false;
  const task = anpdEnsureTask(sub);
  task.questions = [...(task.questions || []), { date: today(), total, correct, note: String(note || "").slice(0, 400) }];
  const item = task.stages.solidificacao.find((i) => !i.done && /quest/i.test(i.text));
  if (item) item.done = true;
  const found = itemId ? anpdPlanItem(itemId) : null;
  if (found) anpdFinishItem(found.item, today(), { total, correct });
  else if (minutes) anpdLogMinutes(sub, "questoes", minutes);
  onStudyStageItemChanged(task);
  return true;
}
// Estudo fora do plano (registro avulso): minutos entram no tempo da trilha.
function anpdLogMinutes(sub, kind, minutes) {
  const module = studiesState.anpd.modules.find((m) => m.id === sub.module);
  minutes = Math.round(Number(minutes) || 0);
  if (!module || minutes <= 0) return;
  studiesState.anpd.log.push({ id: makeId(), date: today(), track: module.track, subject: sub.id, kind, minutes });
  if (studiesState.anpd.log.length > 500) studiesState.anpd.log.splice(0, studiesState.anpd.log.length - 500);
}

// ---- Tempo e progresso ----
function anpdDoneItems(fromIso, toIso) {
  const out = [];
  Object.entries(studiesState.anpd.plan).forEach(([day, p]) => {
    p.items.forEach((it) => { if (it.done && (it.doneAt || day) >= fromIso && (it.doneAt || day) <= toIso) out.push({ ...it, day: it.doneAt || day }); });
  });
  studiesState.anpd.log.forEach((l) => { if (l.date >= fromIso && l.date <= toIso) out.push({ track: l.track, minutes: l.minutes, kind: l.kind, day: l.date, subject: l.subject, extra: true }); });
  return out;
}
function anpdTimeByTrack(fromIso, toIso) {
  const res = { t1: { minutes: 0, count: 0 }, t2: { minutes: 0, count: 0 }, t3: { minutes: 0, count: 0 } };
  anpdDoneItems(fromIso, toIso).forEach((it) => { res[it.track].minutes += it.minutes; res[it.track].count++; });
  return res;
}
function anpdWeekStart(iso) {
  const dow = anpdWeekdayOf(iso);
  return addDaysIso(iso, -((dow + 6) % 7));
}
// Semana (segunda a domingo): minutos feitos, previstos e meta por dia.
function anpdWeek(iso) {
  const start = anpdWeekStart(iso);
  const ctx = anpdCtx();
  const days = [];
  for (let i = 0; i < 7; i++) {
    const day = addDaysIso(start, i);
    const done = anpdDoneItems(day, day).reduce((s, it) => s + it.minutes, 0);
    const p = anpdPlanDay(day);
    const target = p ? p.minutes : anpdMinutesOn(day);
    days.push({ day, done, planned: p ? p.items.reduce((s, it) => s + it.minutes, 0) : 0, target, isPast: day < ctx.now, isToday: day === ctx.now });
  }
  return days;
}

// Previsão dos próximos dias (não grava nada). Supõe que o planejado de hoje será feito.
function anpdProjection(count) {
  const ctx = anpdCtx();
  const sim = anpdSimNew();
  const iso0 = ctx.now;
  const todayPlan = anpdPlanDay(iso0);
  const out = [];
  const advance = (it, day) => {
    if (it.kind === "revisao") { sim.used.add(it.topicId + ":" + it.reviewIdx); return; }
    const sub = ctx.a.subjects.find((s) => s.id === it.subject);
    const module = sub && ctx.mods.get(sub.module);
    if (!sub || !module) return;
    anpdSimAdvance(sim, { subject: sub, kind: it.kind, reinforce: it.stage === "reforco" ? "reforco" : "" }, day);
  };
  // O que já foi feito hoje conta; o que não for feito passa para amanhã (atrasa, não acumula).
  let carried = [];
  if (todayPlan) {
    todayPlan.items.forEach((it) => {
      if (it.done && it.kind !== "revisao") sim.touch.set(it.subject, iso0);
    });
    carried = todayPlan.items;
  }
  for (let i = 1; i <= count; i++) {
    const iso = addDaysIso(iso0, i);
    const minutes = anpdMinutesOn(iso);
    if (!minutes) { out.push({ iso, minutes: 0, items: [], reviewsLeft: 0 }); continue; }
    const planned = anpdPlanDay(iso);
    let kept = planned && planned.carry ? [...planned.items] : [];
    if (i === 1) {
      const used = kept.reduce((s, x) => s + x.minutes, 0);
      anpdCarryItems(carried, minutes - used, iso).forEach((c) => { if (!kept.some((x) => x.subject === c.subject)) kept.push(c); });
    }
    kept.forEach((it) => advance(it, iso));
    const built = anpdBuildItems(iso, minutes, kept, ctx, sim);
    out.push({ iso, minutes, items: [...kept, ...built.items], reviewsLeft: built.reviewsLeft });
  }
  return out;
}
// ==================== Estudos · Preparação ANPD · Telas ====================
// Abas: Painel geral · Proteção de Dados · Regulação e Administração ·
// Conhecimentos Gerais · Mapas de Domínio · Revisões e Desempenho. As abas
// antigas (Hoje, Cronograma, Atividades, Provas, Caderno) ficam em "Anteriores".
const ANPD_TRACK_COLOR = { t1: "#d97706", t2: "#5b7f95", t3: "#a89a6b" };
const ANPD_STATUS_LABEL = { confirmado: "confirmado no edital", previsto: "previsto", complementar: "complementar" };
const ANPD_PRIORITY_LABEL = { alta: "Alta", media: "Média", baixa: "Baixa" };
const ANPD_WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const anpdOpenModules = new Set();
let anpdMapsOnlyData = false;
let anpdAllReviews = false;
let anpdDialogSubmit = null;

function anpdPrepare() {
  let changed = anpdEnsureSeed();
  if (anpdEnsureToday()) changed = true;
  if (anpdSyncPlan()) changed = true;
  if (anpdBackfillReviews()) changed = true;
  if (changed) saveStudies();
}
function anpdTrack(id) { return studiesState.anpd.tracks.find((t) => t.id === id) || { id, name: id, short: id }; }
const anpdPct = (v) => (v === null || v === undefined ? "—" : v + "%");
const anpdLevel = (v) => (v >= 80 ? "hi" : v >= 60 ? "mid" : "lo");
function anpdBar(v) {
  return v === null || v === undefined ? `<span class="an-bar empty" aria-hidden="true"></span>` : `<span class="an-bar ${anpdLevel(v)}" aria-hidden="true"><i style="width:${Math.max(2, v)}%"></i></span>`;
}
function anpdDelta(d) { return d === null || d === undefined ? "sem base" : d === 0 ? "estável" : (d > 0 ? "+" : "") + d + " pts"; }
function anpdDeltaClass(d) { return d === null || d === undefined || d === 0 ? "" : d > 0 ? "up" : "down"; }
function anpdDot(track) { return `<i class="an-dot" style="background:${ANPD_TRACK_COLOR[track]}" aria-hidden="true"></i>`; }

function renderAnpd() {
  const panel = $("#studiesPanelAnpd");
  if (!panel) return;
  anpdPrepare();
  const badge = $("#anpdRevBadge");
  if (badge) {
    const n = anpdReviewList().filter((r) => r.rv.dueDate <= today()).length;
    badge.textContent = n; badge.classList.toggle("hidden", n === 0);
  }
  const tab = studiesTab;
  panel.innerHTML = tab === "panel" ? anpdPanelHtml()
    : tab === "maps" ? anpdMapsHtml()
    : tab === "anpdrev" ? anpdReviewsHtml()
    : anpdTrackHtml(tab);
}

// ---------------- Atividades do dia ----------------
function anpdItemHtml(it, ctx) {
  const mod = ctx.mods.get(it.module);
  const topic = it.kind === "revisao" ? ctx.topics.get(it.topicId) : null;
  let action = "";
  if (!it.done) {
    if (it.kind === "estudo") action = `<button type="button" class="hj-btn primary" data-an-act="study" data-id="${escapeHtml(it.id)}">Concluí o estudo</button><button type="button" class="hj-btn" data-an-act="open" data-sub="${escapeHtml(it.subject)}">Abrir</button>`;
    else if (it.kind === "revisao") action = topic ? `<button type="button" class="hj-btn primary" data-an-act="review" data-topic="${escapeHtml(topic.id)}" data-idx="${it.reviewIdx}">Revisar</button>` : "";
    else action = `<button type="button" class="hj-btn primary" data-an-act="perf" data-id="${escapeHtml(it.id)}">Registrar ${it.kind === "questoes" ? "questões" : "recuperação"}</button>`;
  }
  const perf = it.done && it.perf ? ` · ${it.perf.correct}/${it.perf.total}` : "";
  return `<li class="an-item${it.done ? " done" : ""}">
    ${anpdDot(it.track)}
    <div class="an-item-main"><b>${escapeHtml(it.title)}</b><small>${escapeHtml(mod ? mod.name : "")} · ${ANPD_KIND_LABEL[it.kind]} · ${it.minutes} min${escapeHtml(perf)}${it.reason && !it.done ? " · " + escapeHtml(it.reason) : ""}</small></div>
    <div class="an-actions">${it.done ? `<span class="an-check" title="Feito">✓</span>` : action}</div>
  </li>`;
}
function anpdSortItems(items) {
  const rank = (it) => (it.kind === "revisao" ? 0 : 1);
  const time = (it) => it.time || "99:99";
  return items.slice().sort((a, b) => Number(a.done) - Number(b.done) || time(a).localeCompare(time(b)) || rank(a) - rank(b) || a.track.localeCompare(b.track));
}

function anpdTodayHtml(ctx, onlyTrack) {
  const iso = ctx.now;
  const plan = anpdPlanDay(iso);
  const all = plan.items;
  const items = onlyTrack ? all.filter((it) => it.track === onlyTrack) : all;
  const planned = all.reduce((s, it) => s + it.minutes, 0);
  const done = all.filter((it) => it.done).reduce((s, it) => s + it.minutes, 0);
  const pct = planned ? Math.round((done / planned) * 100) : 0;
  const dueLeft = anpdDueReviews(iso, ctx).filter((r) => !all.some((it) => it.id.endsWith(":revisao:" + r.key))).length;
  const list = items.length
    ? `<ul class="an-list">${anpdSortItems(items).map((it) => anpdItemHtml(it, ctx)).join("")}</ul>`
    : `<p class="hj-empty">${plan.minutes ? "Nada pendente para hoje." : "Dia sem tempo reservado. Se quiser estudar mesmo assim, informe os minutos abaixo."}</p>`;
  const head = onlyTrack
    ? `<div class="hj-card-head"><h3>Hoje nesta trilha</h3><span>${items.filter((i) => i.done).length} de ${items.length} feitas</span></div>`
    : `<div class="hj-card-head"><h3>Hoje</h3><span>${escapeHtml(formatMinutes(done))} de ${escapeHtml(formatMinutes(planned))} · ${plural(all.length, "atividade", "atividades")} em ${escapeHtml(formatMinutes(plan.minutes))} disponíveis</span></div>
       <div class="hj-progress" aria-hidden="true"><i style="width:${pct}%"></i></div>`;
  const foot = onlyTrack ? "" : `
    <div class="an-foot">
      <label class="an-inline">Tempo de hoje <input type="number" id="anpdTodayMinutes" min="0" max="720" step="15" value="${plan.minutes}" aria-label="Minutos disponíveis hoje" /> min</label>
      <button type="button" class="hj-btn" data-an-act="regen">Refazer o que falta</button>
      ${dueLeft ? `<small class="an-note">${plural(dueLeft, "revisão passa", "revisões passam")} para os próximos dias (espaço de revisões esgotado).</small>` : ""}
    </div>`;
  return `<section class="hj-card an-today">${head}${list}${foot}</section>`;
}

// ---------------- Painel geral ----------------
function anpdPanelHtml() {
  const ctx = anpdCtx();
  const a = ctx.a;
  const evo = anpdEvolution(ctx);
  const overall = evo.now;
  const confirmed = a.subjects.filter((s) => s.active && s.status === "confirmado").length;
  const total = a.subjects.filter((s) => s.active).length;
  const dateLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const head = `
    <div class="studies-top">
      <div class="studies-brand">
        <span class="studies-r lg">r</span>
        <div><h2>Preparação para a ANPD</h2>
        <p>${escapeHtml(dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1))} · ${confirmed ? `${confirmed} de ${total} assuntos confirmados no edital` : "matriz preliminar, ainda não confirmada pelo edital"}</p></div>
      </div>
    </div>`;
  return head + anpdTodayHtml(ctx) + `<div class="hj-grid">${anpdDistributionHtml(ctx)}${anpdReadinessHtml(evo, ctx)}</div>`
    + anpdAttentionHtml(ctx) + anpdWeekHtml() + anpdProjectionHtml() + anpdConfigHtml();
}

function anpdDistributionHtml(ctx) {
  const a = ctx.a;
  const plan = anpdPlanDay(ctx.now);
  const week = anpdTimeByTrack(addDaysIso(ctx.now, -6), ctx.now);
  const shareSum = ["t1", "t2", "t3"].reduce((s, t) => s + a.config.timeShare[t], 0) || 1;
  const rows = a.tracks.map((t) => {
    const its = plan.items.filter((it) => it.track === t.id);
    return { t, meta: Math.round((a.config.timeShare[t.id] / shareSum) * 100), min: its.reduce((s, it) => s + it.minutes, 0), n: its.length, rev: its.filter((it) => it.kind === "revisao").length, week: week[t.id] };
  });
  const totalMin = rows.reduce((s, r) => s + r.min, 0);
  const stack = totalMin ? `<div class="an-stack" role="img" aria-label="Distribuição do tempo planejado hoje">${rows.map((r) => r.min ? `<i style="width:${(r.min / totalMin) * 100}%;background:${ANPD_TRACK_COLOR[r.t.id]}"></i>` : "").join("")}</div>` : `<div class="an-stack empty"></div>`;
  return `<section class="hj-card">
    <div class="hj-card-head"><h3>Tempo por trilha</h3><span>meta · hoje · últimos 7 dias</span></div>
    ${stack}
    <table class="an-table"><tbody>${rows.map((r) => `<tr>
      <td>${anpdDot(r.t.id)}<b>${escapeHtml(r.t.short)}</b></td>
      <td class="num">${r.meta}%</td>
      <td class="num">${r.min ? escapeHtml(formatMinutes(r.min)) : "—"}<small> ${r.n ? plural(r.n, "atividade", "atividades") : ""}${r.rev ? ` (${r.rev} rev.)` : ""}</small></td>
      <td class="num">${r.week.minutes ? escapeHtml(formatMinutes(r.week.minutes)) : "—"}</td>
    </tr>`).join("")}</tbody></table>
    <p class="an-note">As revisões ocupam um espaço próprio do dia (até ${a.config.reviewCapPct}%) e não contam como conteúdo novo.</p>
  </section>`;
}

function anpdReadinessHtml(evo, ctx) {
  const o = evo.now;
  const cfg = ctx.a.config;
  const big = o.ready
    ? `<div class="an-big"><b>${o.value}%</b><span>nível geral de preparação</span></div>`
    : `<div class="an-big muted"><b>—</b><span>nível geral ainda não calculado</span></div>`;
  const why = o.ready ? "" : `<p class="an-note warn">Faltam dados suficientes em: ${o.lacking.map((t) => escapeHtml(t.short)).join(", ")}. O geral só aparece quando as três trilhas têm pelo menos ${cfg.minSubjects} assuntos avaliados e ${cfg.minCoveragePct}% da trilha coberta (registre questões, recuperações e revisões).</p>`;
  const rows = o.tracks.map((t, i) => {
    const e = evo.rows[i];
    const tag = o.strongest && o.strongest.id === t.id ? `<em class="an-tag hi">mais forte</em>` : o.weakest && o.weakest.id === t.id ? `<em class="an-tag lo">mais fraca</em>` : "";
    return `<tr data-an-tab="${t.id}" tabindex="0">
      <td>${anpdDot(t.id)}<b>${escapeHtml(t.short)}</b> ${tag}<small>${t.nData} de ${t.nTotal} assuntos avaliados${t.domain !== null && !t.sufficient ? " · parcial" : ""}</small></td>
      <td class="num">${t.domain === null ? "—" : `<span class="${t.sufficient ? "" : "dim"}">${t.domain}%</span>`}</td>
      <td class="num"><small class="${anpdDeltaClass(e.d30)}">${anpdDelta(e.d30)}</small></td>
      <td class="num"><small class="${anpdDeltaClass(e.d90)}">${anpdDelta(e.d90)}</small></td>
    </tr>`;
  }).join("");
  const gap = o.ready && o.gap >= 25 ? `<p class="an-note warn">Atenção: ${escapeHtml(o.weakest.short)} está ${o.gap} pontos abaixo de ${escapeHtml(o.strongest.short)}. O geral não deve ser lido sozinho.</p>` : "";
  return `<section class="hj-card an-ready">
    <div class="hj-card-head"><h3>Preparação geral</h3><span>pesos ${["t1", "t2", "t3"].map((t) => cfg.readyWeight[t]).join(" / ")}</span></div>
    ${big}${why}${gap}
    <table class="an-table"><thead><tr><th>Trilha</th><th>Domínio</th><th>30 dias</th><th>90 dias</th></tr></thead><tbody>${rows}</tbody></table>
    ${o.ready ? `<p class="an-note">Evolução do nível geral: <b class="${anpdDeltaClass(evo.overall30)}">${anpdDelta(evo.overall30)}</b> em 30 dias · <b class="${anpdDeltaClass(evo.overall90)}">${anpdDelta(evo.overall90)}</b> em 90 dias.</p>` : ""}
  </section>`;
}

function anpdAttentionHtml(ctx) {
  const list = anpdAttention(5, ctx);
  if (!list.length) return `<section class="hj-card"><div class="hj-card-head"><h3>Precisam de atenção</h3></div><p class="hj-empty">Nenhum assunto com sinal de dificuldade ainda. Isso aparece conforme você registra questões, recuperações e revisões.</p></section>`;
  return `<section class="hj-card">
    <div class="hj-card-head"><h3>Precisam de atenção</h3><span>onde o desempenho pede reforço</span></div>
    <ul class="hj-list">${list.map((r) => `<li><div><b>${anpdDot(r.track)}${escapeHtml(r.subject.title)}</b><small>${escapeHtml(r.module.name)} · ${escapeHtml(r.reasons.join(" · "))}</small></div>
      <button type="button" class="hj-btn" data-an-act="pin" data-sub="${escapeHtml(r.subject.id)}">Estudar hoje</button></li>`).join("")}</ul>
  </section>`;
}

function anpdWeekHtml() {
  const week = anpdWeek(today());
  const done = week.reduce((s, d) => s + d.done, 0);
  const target = week.reduce((s, d) => s + Math.max(d.target, d.done), 0);
  const maxV = Math.max(60, ...week.map((d) => Math.max(d.target, d.done)));
  const pct = target ? Math.round((done / target) * 100) : 0;
  const cols = week.map((d) => `<div class="an-day${d.isToday ? " today" : ""}${d.isPast ? " past" : ""}" title="${escapeHtml(formatDate(d.day))}: ${d.done} de ${d.target} min">
      <span class="an-day-bar"><i class="goal" style="height:${(d.target / maxV) * 100}%"></i><i class="did" style="height:${(d.done / maxV) * 100}%"></i></span>
      <small>${ANPD_WEEKDAYS[anpdWeekdayOf(d.day)]}</small><em>${d.done ? formatMinutes(d.done) : "·"}</em></div>`).join("");
  return `<section class="hj-card"><div class="hj-card-head"><h3>Progresso da semana</h3><span>${escapeHtml(formatMinutes(done))} de ${escapeHtml(formatMinutes(target))} (${pct}%)</span></div>
    <div class="an-week">${cols}</div></section>`;
}

function anpdProjectionHtml() {
  const days = anpdProjection(7);
  const ctx = anpdCtx();
  const rows = days.map((d) => {
    const byTrack = ["t1", "t2", "t3"].map((t) => ({ t, min: d.items.filter((it) => it.track === t).reduce((s, it) => s + it.minutes, 0) }));
    const rev = d.items.filter((it) => it.kind === "revisao").length;
    const label = d.iso === addDaysIso(today(), 1) ? "Amanhã" : formatDate(d.iso);
    const items = d.items.map((it) => {
      const mod = ctx.mods.get(it.module);
      return `<li class="an-pj-item${it.pinned ? " carried" : ""}">${anpdDot(it.track)}<span><b>${escapeHtml(it.title)}</b><small>${escapeHtml(ANPD_KIND_LABEL[it.kind] || "")} · ${it.minutes} min${mod ? " · " + escapeHtml(mod.name) : ""}${it.pinned && it.reason ? " · " + escapeHtml(it.reason) : ""}</small></span></li>`;
    }).join("");
    return `<li class="an-pj-day"><div class="an-pj-head"><div><b>${escapeHtml(label)} · ${ANPD_WEEKDAYS[anpdWeekdayOf(d.iso)]}</b>
      <small>${d.minutes ? `${plural(d.items.length, "atividade", "atividades")} em ${escapeHtml(formatMinutes(d.minutes))}${rev ? ` · ${plural(rev, "revisão", "revisões")}` : ""}${d.reviewsLeft ? ` · ${plural(d.reviewsLeft, "revisão espera", "revisões esperam")} vaga` : ""}` : "sem tempo reservado"}</small></div>
      <div class="an-chips">${byTrack.filter((x) => x.min).map((x) => `<span class="an-chip" style="--c:${ANPD_TRACK_COLOR[x.t]}">${escapeHtml(anpdTrack(x.t).short.split(" ")[0])} ${x.min}′</span>`).join("")}</div></div>
      ${items ? `<ul class="an-pj-items">${items}</ul>` : ""}</li>`;
  }).join("");
  return `<details class="hj-card an-fold"><summary><h3>Próximos dias</h3><span>previsão: o que não for feito hoje passa para amanhã</span></summary><ul class="hj-list an-pj">${rows}</ul></details>`;
}

function anpdConfigHtml() {
  const a = studiesState.anpd;
  const c = a.config;
  const num = (id, v, min, max, step) => `<input type="number" id="${id}" value="${v}" min="${min}" max="${max}" step="${step || 1}" inputmode="numeric" />`;
  return `<details class="hj-card an-fold" id="anpdConfig"><summary><h3>Ajustes</h3><span>tempo, pesos e cobertura mínima</span></summary>
    <div class="an-config">
      <fieldset><legend>Minutos disponíveis por dia</legend><div class="an-grid7">${ANPD_WEEKDAYS.map((n, d) => `<label>${n}${num("anpdMin" + d, c.minutesByWeekday[d], 0, 720, 15)}</label>`).join("")}</div></fieldset>
      <fieldset><legend>Distribuição do tempo (%)</legend><div class="an-grid3">${a.tracks.map((t) => `<label>${escapeHtml(t.short)}${num("anpdShare" + t.id, c.timeShare[t.id], 0, 100)}</label>`).join("")}</div></fieldset>
      <fieldset><legend>Peso de cada trilha no indicador geral (%)</legend><div class="an-grid3">${a.tracks.map((t) => `<label>${escapeHtml(t.short)}${num("anpdWeight" + t.id, c.readyWeight[t.id], 0, 100)}</label>`).join("")}</div></fieldset>
      <fieldset><legend>Revisões e dados mínimos</legend><div class="an-grid3">
        <label>Teto de revisões no dia (%)${num("anpdCap", c.reviewCapPct, 5, 70)}</label>
        <label>Cobertura mínima da trilha (%)${num("anpdCov", c.minCoveragePct, 5, 100)}</label>
        <label>Assuntos avaliados (mín.)${num("anpdMinSub", c.minSubjects, 1, 50)}</label></div></fieldset>
      <fieldset><legend>Nomes das trilhas</legend><div class="an-grid3">${a.tracks.map((t) => `<label>${escapeHtml(t.id.toUpperCase())}<input type="text" id="anpdName${t.id}" value="${escapeHtml(t.short)}" maxlength="40" /></label>`).join("")}</div></fieldset>
      <div class="an-foot"><button type="button" class="hj-btn primary" data-an-act="save-config">Salvar ajustes</button>
        <button type="button" class="hj-btn" data-an-act="restore-seed">Restaurar assuntos excluídos da matriz</button></div>
      <p class="an-note">A matriz de assuntos é uma previsão de preparação, não o programa oficial. Em cada trilha você pode adicionar, excluir e reordenar prioridades, marcar o que o edital confirmou e registrar mudanças na legislação.</p>
    </div></details>`;
}

// ---------------- Trilha ----------------
function anpdTrackHtml(trackId) {
  const ctx = anpdCtx();
  const t = anpdTrack(trackId);
  const rep = anpdTrackReport(trackId, ctx.now, ctx);
  const share = Math.round((ctx.a.config.timeShare[trackId] / (["t1", "t2", "t3"].reduce((s, k) => s + ctx.a.config.timeShare[k], 0) || 1)) * 100);
  const dom = rep.domain === null ? `<b class="an-pill none">sem dados suficientes</b>` : `<b class="an-pill ${anpdLevel(rep.domain)}">${rep.domain}%${rep.sufficient ? "" : " · parcial"}</b>`;
  const head = `<div class="studies-top"><div class="studies-brand"><span class="an-trackmark" style="background:${ANPD_TRACK_COLOR[trackId]}"></span>
    <div><h2>${escapeHtml(t.name)}</h2><p>${share}% do tempo · ${plural(rep.nData, "assunto avaliado", "assuntos avaliados")} de ${rep.nTotal}</p></div></div>
    <div class="studies-top-actions">${dom}<button type="button" class="hj-btn" data-an-act="add-mod" data-track="${trackId}">＋ Módulo</button></div></div>`;
  const mods = rep.modules.map((mr) => {
    const m = mr.module;
    const open = anpdOpenModules.has(m.id);
    const rows = mr.subjects.map(({ subject: s, m: met }) => anpdSubjectRowHtml(s, met, ctx)).join("");
    return `<details class="an-module" data-an-mod="${escapeHtml(m.id)}"${open ? " open" : ""}>
      <summary><span class="an-mod-name"><b>${escapeHtml(m.name)}</b><small>${escapeHtml(m.discipline || "")}${m.discipline ? " · " : ""}${mr.nData} de ${mr.nTotal} avaliados</small></span>
        ${anpdBar(mr.domain)}<span class="an-mod-pct">${anpdPct(mr.domain)}</span></summary>
      <ul class="an-subjects">${rows || `<li class="hj-empty">Sem assuntos neste módulo.</li>`}</ul>
      <div class="an-mod-foot"><button type="button" class="hj-btn" data-an-act="add-sub" data-mod="${escapeHtml(m.id)}">＋ Assunto</button><button type="button" class="hj-btn" data-an-act="edit-mod" data-mod="${escapeHtml(m.id)}">Editar módulo</button></div>
    </details>`;
  }).join("");
  const lawNote = trackId !== "t3" ? `<p class="an-note">Referências legais são pontos de partida: confira o texto vigente e registre alterações em "Editar" de cada assunto.</p>` : "";
  return head + anpdTodayHtml(ctx, trackId) + `<section class="an-modules">${mods || `<p class="hj-empty">Nenhum módulo ativo nesta trilha.</p>`}</section>` + lawNote;
}

function anpdSubjectRowHtml(s, met, ctx) {
  const step = anpdNextStep(met.task, met.topic);
  const inPlan = (anpdPlanDay(ctx.now) || { items: [] }).items.some((it) => it.subject === s.id && it.kind !== "revisao");
  const status = s.status === "confirmado" ? `<em class="an-tag hi">edital</em>` : s.status === "complementar" ? `<em class="an-tag">complementar</em>` : "";
  const prio = s.priority === "alta" ? `<em class="an-tag warn">prioridade alta</em>` : "";
  const dom = met.domain === null ? `<span class="an-dom none" title="Sem histórico suficiente para calcular">sem histórico</span>` : `<span class="an-dom ${anpdLevel(met.domain)}" title="Questões ${anpdPct(met.comps.q === null ? null : Math.round(met.comps.q))} · Recuperação ${anpdPct(met.comps.r === null ? null : Math.round(met.comps.r))} · Revisões ${anpdPct(met.comps.v === null ? null : Math.round(met.comps.v))} · Retenção ${anpdPct(met.comps.t === null ? null : Math.round(met.comps.t))}">${met.domain}%</span>`;
  const ref = s.ref ? ` · ${escapeHtml(s.ref)}` : "";
  const norm = s.norm.length ? ` · <span class="an-norm" title="${escapeHtml(s.norm.map((n) => formatDate(n.date) + ": " + n.note).join("\n"))}">⚖ ${plural(s.norm.length, "alteração", "alterações")}</span>` : "";
  return `<li class="an-sub">
    <div class="an-sub-main"><div class="an-sub-title"><b>${escapeHtml(s.title)}</b>${status}${prio}</div>
      <small>${escapeHtml(step.label)}${ref}${norm}</small></div>
    ${dom}
    <div class="an-actions">
      ${inPlan ? `<span class="an-check" title="Já está no plano de hoje">hoje ✓</span>` : `<button type="button" class="hj-btn" data-an-act="pin" data-sub="${escapeHtml(s.id)}">Hoje</button>`}
      <button type="button" class="hj-btn" data-an-act="perf-new" data-sub="${escapeHtml(s.id)}">Registrar</button>
      <button type="button" class="more-button" data-an-act="edit-sub" data-sub="${escapeHtml(s.id)}" aria-label="Editar ${escapeHtml(s.title)}">⋯</button>
    </div></li>`;
}

// ---------------- Mapas de Domínio ----------------
function anpdMapsHtml() {
  const ctx = anpdCtx();
  const titles = { t1: "Meu domínio em Proteção de Dados e Direito Digital", t2: "Meu domínio em Regulação, Administração e Direito Público", t3: "Meu domínio em Conhecimentos Gerais" };
  const maps = ctx.a.tracks.map((t) => {
    const rep = anpdTrackReport(t.id, ctx.now, ctx);
    const global = rep.domain === null ? `<b class="an-pill none">sem dados suficientes</b>` : `<b class="an-pill ${anpdLevel(rep.domain)}">${rep.domain}%${rep.sufficient ? "" : " · parcial"}</b>`;
    const mods = rep.modules.map((mr) => {
      const subs = mr.subjects.filter(({ m }) => !anpdMapsOnlyData || m.domain !== null).map(({ subject: s, m }) => `
        <li><span class="an-ms-title">${escapeHtml(s.title)}</span>${anpdBar(m.domain)}<span class="an-mod-pct">${m.domain === null ? "<small>sem histórico</small>" : m.domain + "%"}</span>
        <small class="an-ms-comp">${m.domain === null ? "" : ["q", "r", "v", "t"].map((k) => `${{ q: "Quest.", r: "Recup.", v: "Rev.", t: "Ret." }[k]} ${m.comps[k] === null ? "—" : Math.round(m.comps[k])}`).join(" · ")}</small></li>`).join("");
      return `<details class="an-module" data-an-mod="map:${escapeHtml(mr.module.id)}"${anpdOpenModules.has("map:" + mr.module.id) ? " open" : ""}>
        <summary><span class="an-mod-name"><b>${escapeHtml(mr.module.name)}</b><small>${mr.nData} de ${mr.nTotal} assuntos com dados</small></span>${anpdBar(mr.domain)}<span class="an-mod-pct">${mr.domain === null ? "<small>sem dados</small>" : mr.domain + "%"}</span></summary>
        <ul class="an-map-subjects">${subs || `<li class="hj-empty">Nenhum assunto com dados neste módulo.</li>`}</ul></details>`;
    }).join("");
    return `<section class="hj-card an-map">
      <div class="hj-card-head"><h3>${anpdDot(t.id)}${escapeHtml(titles[t.id] || t.name)}</h3>${global}</div>
      <p class="an-note">${rep.nData} de ${rep.nTotal} assuntos com histórico suficiente (${Math.round(rep.coverage * 100)}% da trilha por peso)${rep.sufficient ? "" : " · domínio parcial: ainda abaixo do mínimo para valer como indicador da trilha"}.</p>
      ${mods}</section>`;
  }).join("");
  const how = `<details class="hj-card an-fold"><summary><h3>Como o domínio é calculado</h3><span>metodologia</span></summary>
    <p class="an-note">Cada assunto combina quatro componentes: <b>Questões e aplicação prática 40%</b> (acerto, mínimo de ${ANPD_MIN_ITEMS} questões), <b>Recuperação ativa 25%</b> (acerto em flashcards e resumos de memória, mínimo de ${ANPD_MIN_ITEMS} itens), <b>Desempenho nas revisões 25%</b> (bem = 100, mais ou menos = 60, fui mal = 20) e <b>Retenção ao longo do tempo 10%</b> (revisões de 7 dias ou mais, reduzida por revisão atrasada ou por muito tempo sem revisar). Registros recentes pesam mais (meia-vida de 90 dias). Só há percentual com pelo menos 2 componentes com dados; os pesos dos que faltam são redistribuídos entre os existentes. O domínio de módulo e de trilha é a média dos assuntos que têm dados, ponderada pela prioridade (e pelo peso do módulo). Assuntos sem histórico ficam sem percentual e não entram na média.</p></details>`;
  const bar = `<div class="an-maps-bar"><label class="an-inline"><input type="checkbox" id="anpdOnlyData"${anpdMapsOnlyData ? " checked" : ""} /> Mostrar só assuntos com dados</label></div>`;
  return bar + maps + how;
}

// ---------------- Revisões e desempenho ----------------
function anpdReviewList() {
  const ctx = anpdCtx();
  const bySub = new Map();
  ctx.tasks.forEach((task, sid) => { if (task.reviewTopicId) bySub.set(task.reviewTopicId, sid); });
  const subjects = new Map(ctx.a.subjects.map((s) => [s.id, s]));
  return reviewEntries((r) => !r.done && r.dueDate <= addDaysIso(ctx.now, 7))
    .filter(({ topic, review }) => bySub.has(topic.id) && subjects.get(bySub.get(topic.id)) && subjects.get(bySub.get(topic.id)).active && topic.reviews.find((x) => !x.done) === review)
    .map(({ topic, review, stageIndex }) => ({ topic, rv: review, idx: stageIndex, sub: subjects.get(bySub.get(topic.id)), module: ctx.mods.get(subjects.get(bySub.get(topic.id)).module) }));
}

function anpdReviewsHtml() {
  const ctx = anpdCtx();
  const now = ctx.now;
  const list = anpdReviewList();
  const late = list.filter((r) => r.rv.dueDate < now), todayList = list.filter((r) => r.rv.dueDate === now), soon = list.filter((r) => r.rv.dueDate > now);
  const shown = anpdAllReviews ? list : list.slice(0, 8);
  const rows = shown.map((r) => `<li class="${r.rv.dueDate < now ? "late" : ""}"><div><b>${r.module ? anpdDot(r.module.track) : ""}${escapeHtml(r.sub.title)}</b>
    <small>${escapeHtml(r.module ? r.module.name : "")} · ${escapeHtml(r.rv.stage)} · ${r.rv.dueDate < now ? "atrasada desde " + escapeHtml(formatDate(r.rv.dueDate)) : r.rv.dueDate === now ? "hoje" : escapeHtml(formatDate(r.rv.dueDate))}</small></div>
    ${r.rv.dueDate <= now ? `<button type="button" class="hj-btn primary" data-an-act="review" data-topic="${escapeHtml(r.topic.id)}" data-idx="${r.idx}">Revisar</button>` : `<button type="button" class="hj-btn" data-an-act="review" data-topic="${escapeHtml(r.topic.id)}" data-idx="${r.idx}">Adiantar</button>`}</li>`).join("");
  const revCard = `<section class="hj-card"><div class="hj-card-head"><h3>Revisões</h3><span>${late.length} atrasadas · ${todayList.length} hoje · ${soon.length} nos próximos 7 dias</span></div>
    ${rows ? `<ul class="hj-list">${rows}</ul>` : `<p class="hj-empty">Nenhuma revisão marcada. As revisões (7, 15, 30 e 60 dias) entram assim que você conclui o estudo de um assunto.</p>`}
    ${list.length > 8 ? `<button type="button" class="hj-btn" data-an-act="more-reviews">${anpdAllReviews ? "Mostrar menos" : `Ver todas (${list.length})`}</button>` : ""}</section>`;

  // Onde estou errando
  const subs = ctx.a.subjects.filter((s) => s.active).map((s) => ({ s, m: anpdSubjectMetrics(s, now, ctx) }));
  const weak = subs.filter((x) => x.m.accQ !== null).sort((x, y) => x.m.accQ - y.m.accQ).slice(0, 5);
  const falling = [...anpdFallingModules(ctx).entries()].map(([id, d]) => ({ module: ctx.mods.get(id), d })).filter((x) => x.module);
  const notes = [];
  ctx.tasks.forEach((task, sid) => {
    (task.questions || []).forEach((q) => { if (q.note) notes.push({ date: q.date, title: task.title, tag: `questões ${q.correct}/${q.total}`, note: q.note }); });
    (task.recalls || []).forEach((q) => { if (q.note) notes.push({ date: q.date, title: task.title, tag: `recuperação ${q.correct}/${q.total}`, note: q.note }); });
    (task.errors || []).forEach((e) => notes.push({ date: e.date, title: task.title, tag: e.tag, note: e.note }));
  });
  notes.sort((x, y) => y.date.localeCompare(x.date));
  const errCard = `<section class="hj-card"><div class="hj-card-head"><h3>Onde estou errando</h3><span>menor acerto em questões</span></div>
    ${weak.length ? `<ul class="hj-list">${weak.map(({ s, m }) => `<li><div><b>${s.id ? "" : ""}${escapeHtml(s.title)}</b><small>${escapeHtml(ctx.mods.get(s.module) ? ctx.mods.get(s.module).name : "")} · ${m.nQ} questões</small></div><span class="an-dom ${anpdLevel(Math.round(m.accQ))}">${Math.round(m.accQ)}%</span></li>`).join("")}</ul>` : `<p class="hj-empty">Registre pelo menos ${ANPD_MIN_ITEMS} questões em um assunto para ele aparecer aqui.</p>`}
    ${falling.length ? `<p class="an-note warn">Desempenho em queda: ${falling.map((f) => `${escapeHtml(f.module.name)} (${f.d} pts)`).join(", ")}. O plano aumenta a frequência desses módulos.</p>` : ""}
    ${notes.length ? `<details class="an-errs"><summary>Caderno de erros (${notes.length})</summary><ul class="study-errors">${notes.slice(0, 12).map((n) => `<li><div class="study-errors-head"><b>${escapeHtml(n.title)}</b><span>${escapeHtml(n.tag)} · ${escapeHtml(formatDate(n.date))}</span></div><p>${escapeHtml(n.note)}</p></li>`).join("")}</ul></details>` : ""}</section>`;

  // Últimos registros e tempo
  const recs = [];
  ctx.tasks.forEach((task) => {
    (task.questions || []).forEach((q, i) => recs.push({ date: q.date, title: task.title, kind: "Questões", list: "questions", task, i, q }));
    (task.recalls || []).forEach((q, i) => recs.push({ date: q.date, title: task.title, kind: "Recuperação", list: "recalls", task, i, q }));
  });
  recs.sort((x, y) => y.date.localeCompare(x.date));
  const recCard = `<section class="hj-card"><div class="hj-card-head"><h3>Desempenho registrado</h3><button type="button" class="hj-btn primary" data-an-act="perf-new">＋ Registrar questões ou recuperação</button></div>
    ${recs.length ? `<ul class="hj-list">${recs.slice(0, 6).map((r) => `<li><div><b>${escapeHtml(r.title)}</b><small>${r.kind} · ${escapeHtml(formatDate(r.date))}</small></div><span class="an-rec-end"><span class="an-dom ${anpdLevel(Math.round((r.q.correct / r.q.total) * 100))}">${r.q.correct}/${r.q.total}</span><button type="button" class="icon-button an-rec-del" data-an-act="del-perf" data-task="${escapeHtml(r.task.id)}" data-list="${r.list}" data-idx="${r.i}" aria-label="Excluir registro ${escapeHtml(r.kind.toLowerCase())} de ${escapeHtml(r.title)}" title="Excluir registro">×</button></span></li>`).join("")}</ul>` : `<p class="hj-empty">Nada registrado ainda. O domínio só existe a partir do que você registra aqui, nas atividades do dia e nas revisões.</p>`}</section>`;
  const t7 = anpdTimeByTrack(addDaysIso(now, -6), now), t30 = anpdTimeByTrack(addDaysIso(now, -29), now);
  const maxT = Math.max(1, ...["t1", "t2", "t3"].map((t) => t30[t].minutes));
  const timeCard = `<section class="hj-card"><div class="hj-card-head"><h3>Tempo dedicado</h3><span>7 e 30 dias</span></div>
    <ul class="an-time">${ctx.a.tracks.map((t) => `<li>${anpdDot(t.id)}<b>${escapeHtml(t.short)}</b><span class="an-bar"><i style="width:${(t30[t.id].minutes / maxT) * 100}%;background:${ANPD_TRACK_COLOR[t.id]}"></i></span><small>${escapeHtml(formatMinutes(t7[t.id].minutes))} · ${escapeHtml(formatMinutes(t30[t.id].minutes))}</small></li>`).join("")}</ul></section>`;
  const head = `<div class="studies-top"><div class="studies-brand"><span class="studies-r lg">r</span><div><h2>Revisões e desempenho</h2><p>O que revisar, onde você erra e quanto tempo dedica a cada área.</p></div></div></div>`;
  return head + revCard + `<div class="hj-grid">${errCard}${recCard}</div>` + timeCard;
}

// ---------------- Diálogos ----------------
function anpdOpenDialog(title, body, onSubmit, { submit = "Salvar", extra = "" } = {}) {
  const backdrop = $("#anpdDialogBackdrop");
  const box = $("#anpdDialog");
  if (!backdrop || !box) return;
  anpdDialogSubmit = onSubmit;
  box.innerHTML = `<div class="modal-header"><h2>${escapeHtml(title)}</h2><button class="icon-button" type="button" data-an-close aria-label="Fechar">×</button></div>
    <form id="anpdDialogForm" class="an-form">${body}<div class="modal-actions an-modal-actions">${extra}<span class="an-spacer"></span><button class="secondary-button" type="button" data-an-close>Cancelar</button><button class="primary-button" type="submit">${escapeHtml(submit)}</button></div></form>`;
  backdrop.classList.remove("hidden");
  setTimeout(() => box.querySelector("input, select, textarea")?.focus(), 30);
}
function anpdCloseDialog() {
  $("#anpdDialogBackdrop")?.classList.add("hidden");
  anpdDialogSubmit = null;
}
const anpdField = (label, control, hint) => `<label class="an-field">${label}${control}${hint ? `<small>${hint}</small>` : ""}</label>`;
const anpdOptions = (list, current) => list.map(([v, l]) => `<option value="${escapeHtml(v)}"${String(v) === String(current) ? " selected" : ""}>${escapeHtml(l)}</option>`).join("");
const anpdVal = (form, name) => (form.elements[name] ? form.elements[name].value : "");

function anpdOpenSubjectDialog(subId, moduleId) {
  const a = studiesState.anpd;
  const sub = subId ? a.subjects.find((s) => s.id === subId) : null;
  const mod = a.modules.find((m) => m.id === (sub ? sub.module : moduleId));
  if (!mod) return;
  const linked = sub ? studiesState.tasks.find((t) => t.anpdSubject === sub.id) : null;
  const free = studiesState.tasks.filter((t) => !t.anpdSubject && t.kind !== "juris").sort((x, y) => x.title.localeCompare(y.title, "pt-BR"));
  const body = `
    ${anpdField("Assunto", `<input name="title" required maxlength="200" value="${escapeHtml(sub ? sub.title : "")}" />`)}
    ${anpdField("Referência normativa", `<input name="ref" maxlength="300" value="${escapeHtml(sub ? sub.ref : "")}" placeholder="Lei, artigo, resolução ou guia (só o que você conferiu)" />`)}
    <div class="an-row3">
      ${anpdField("Situação no edital", `<select name="status">${anpdOptions(anpdStatuses().map((k) => [k, ANPD_STATUS_LABEL[k]]), sub ? sub.status : "previsto")}</select>`)}
      ${anpdField("Prioridade", `<select name="priority">${anpdOptions(anpdPriorities().map((k) => [k, ANPD_PRIORITY_LABEL[k]]), sub ? sub.priority : "media")}</select>`)}
      ${anpdField("Dificuldade", `<select name="difficulty">${anpdOptions([[1, "Baixa"], [2, "Média"], [3, "Alta"]], sub ? sub.difficulty : 2)}</select>`)}
    </div>
    <div class="an-row3">
      ${anpdField("Tempo de estudo (min)", `<input name="minutes" type="number" min="0" max="240" step="5" value="${sub && sub.minutes ? sub.minutes : ""}" placeholder="automático" />`)}
      ${anpdField("Questões já cobradas", `<input name="freq" type="number" min="0" max="999" value="${sub && sub.freq !== null ? sub.freq : ""}" placeholder="não sei" />`, "só se você tiver o dado")}
    </div>
    ${sub ? (linked ? `<p class="an-note">Histórico ligado a: <b>${escapeHtml(linked.title)}</b></p>` : anpdField("Aproveitar um assunto já estudado", `<select name="link"><option value="">— não vincular —</option>${free.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml((studiesSubjectName(t.subject) || "Sem matéria") + " · " + t.title)}</option>`).join("")}</select>`, "leva as questões e revisões dele para este assunto")) : ""}
    ${sub ? `<div class="an-field"><span>Alterações normativas</span>${sub.norm.length ? `<ul class="an-normlist">${sub.norm.map((n) => `<li><b>${escapeHtml(formatDate(n.date))}</b> ${escapeHtml(n.note)}</li>`).join("")}</ul>` : `<small>Nenhuma registrada.</small>`}
      <div class="an-row3"><input name="normDate" type="date" value="${today()}" /><input name="normNote" class="an-span2" maxlength="400" placeholder="Nova alteração (ex.: nova redação do art. X)" /></div></div>` : ""}`;
  const del = sub ? `<button type="button" class="delete-button" data-an-act="del-sub" data-sub="${escapeHtml(sub.id)}">Excluir</button>` : "";
  anpdOpenDialog(sub ? "Editar assunto" : `Novo assunto em ${mod.name}`, body, (form) => {
    const title = anpdVal(form, "title").trim();
    if (!title) return false;
    const data = {
      title, ref: anpdVal(form, "ref").trim(), status: anpdVal(form, "status"), priority: anpdVal(form, "priority"),
      difficulty: Number(anpdVal(form, "difficulty")) || 2, minutes: Number(anpdVal(form, "minutes")) || 0,
      freq: anpdVal(form, "freq") === "" ? null : Math.max(0, Math.round(Number(anpdVal(form, "freq")) || 0))
    };
    let target = sub;
    if (target) Object.assign(target, data);
    else {
      const order = a.subjects.filter((s) => s.module === mod.id).reduce((mx, s) => Math.max(mx, s.order), -1) + 1;
      target = { id: makeId(), module: mod.id, norm: [], order, active: true, ...data };
      a.subjects.push(target);
    }
    const note = anpdVal(form, "normNote").trim();
    if (note) target.norm.push({ date: anpdVal(form, "normDate") || today(), note: note.slice(0, 400) });
    const link = anpdVal(form, "link");
    if (link) { const t = studiesState.tasks.find((x) => x.id === link && !x.anpdSubject); if (t) t.anpdSubject = target.id; }
    const task = studiesState.tasks.find((t) => t.anpdSubject === target.id);
    if (task) task.title = target.title;
    anpdOpenModules.add(mod.id);
    return true;
  }, { extra: del });
}

function anpdOpenModuleDialog(modId, trackId) {
  const a = studiesState.anpd;
  const mod = modId ? a.modules.find((m) => m.id === modId) : null;
  const body = `
    ${anpdField("Módulo ou disciplina", `<input name="name" required maxlength="120" value="${escapeHtml(mod ? mod.name : "")}" />`)}
    ${anpdField("Disciplina", `<input name="discipline" maxlength="80" value="${escapeHtml(mod ? mod.discipline : "")}" placeholder="Ex.: Direito Administrativo" />`)}
    <div class="an-row3">
      ${anpdField("Peso no domínio da trilha (1 a 5)", `<input name="weight" type="number" min="1" max="5" value="${mod ? mod.weight : 3}" />`)}
      <label class="an-field an-check-field"><input name="active" type="checkbox"${!mod || mod.active ? " checked" : ""} /> Módulo ativo</label>
    </div>`;
  const del = mod ? `<button type="button" class="delete-button" data-an-act="del-mod" data-mod="${escapeHtml(mod.id)}">Excluir</button>` : "";
  anpdOpenDialog(mod ? "Editar módulo" : `Novo módulo em ${anpdTrack(trackId).short}`, body, (form) => {
    const name = anpdVal(form, "name").trim();
    if (!name) return false;
    const data = { name, discipline: anpdVal(form, "discipline").trim(), weight: Math.min(5, Math.max(1, Math.round(Number(anpdVal(form, "weight")) || 3))), active: form.elements.active.checked };
    if (mod) Object.assign(mod, data);
    else a.modules.push({ id: makeId(), track: trackId, order: a.modules.filter((m) => m.track === trackId).reduce((mx, m) => Math.max(mx, m.order), -1) + 1, ...data });
    return true;
  }, { extra: del });
}

// Registro de questões ou recuperação ativa (do plano do dia ou avulso).
function anpdOpenPerfDialog({ subjectId = "", itemId = "", kind = "questoes" } = {}) {
  const ctx = anpdCtx();
  const found = itemId ? anpdPlanItem(itemId) : null;
  if (found) { subjectId = found.item.subject; kind = found.item.kind; }
  const fixed = subjectId ? ctx.a.subjects.find((s) => s.id === subjectId) : null;
  const options = ctx.a.tracks.map((t) => `<optgroup label="${escapeHtml(t.short)}">${anpdActiveModules(t.id, ctx).map((m) => anpdModuleSubjects(m.id, ctx).map((s) => `<option value="${escapeHtml(s.id)}"${s.id === subjectId ? " selected" : ""}>${escapeHtml(m.name + " · " + s.title)}</option>`).join("")).join("")}</optgroup>`).join("");
  const body = `
    ${fixed ? `<p class="an-note"><b>${escapeHtml(fixed.title)}</b></p><input type="hidden" name="subject" value="${escapeHtml(fixed.id)}" />` : anpdField("Assunto", `<select name="subject" required><option value="">Escolha…</option>${options}</select>`)}
    ${found ? `<input type="hidden" name="kind" value="${kind}" />` : anpdField("O que você fez", `<select name="kind">${anpdOptions([["questoes", "Questões resolvidas"], ["recuperacao", "Recuperação ativa (flashcards, resumo de memória)"]], kind)}</select>`)}
    <div class="an-row3">
      ${anpdField(kind === "recuperacao" ? "Itens revisados" : "Feitas", `<input name="total" type="number" min="1" max="500" required inputmode="numeric" />`)}
      ${anpdField(kind === "recuperacao" ? "Lembrados" : "Certas", `<input name="correct" type="number" min="0" max="500" required inputmode="numeric" />`)}
      ${found ? "" : anpdField("Tempo (min)", `<input name="minutes" type="number" min="0" max="480" step="5" placeholder="opcional" />`)}
    </div>
    ${anpdField("O que você errou ou esqueceu? (opcional, vai para o caderno de erros)", `<textarea name="note" maxlength="400"></textarea>`)}`;
  anpdOpenDialog(kind === "recuperacao" ? "Registrar recuperação ativa" : "Registrar desempenho", body, (form) => {
    const sid = anpdVal(form, "subject");
    const k = anpdVal(form, "kind") || kind;
    const ok = k === "recuperacao"
      ? anpdRecordRecall(sid, anpdVal(form, "total"), anpdVal(form, "correct"), anpdVal(form, "note"), itemId, Number(anpdVal(form, "minutes")))
      : anpdRecordQuestions(sid, anpdVal(form, "total"), anpdVal(form, "correct"), anpdVal(form, "note"), itemId, Number(anpdVal(form, "minutes")));
    if (!ok) { showToast("Confira os números: as certas não podem passar das feitas."); return false; }
    showToast("Desempenho registrado. O Mapa de Domínio foi atualizado.");
    return "saved";
  });
}

function anpdReadConfig() {
  const a = studiesState.anpd;
  const n = (id, dflt) => { const v = Number($("#" + id)?.value); return Number.isFinite(v) ? v : dflt; };
  const c = a.config;
  c.minutesByWeekday = c.minutesByWeekday.map((v, d) => Math.max(0, Math.min(720, Math.round(n("anpdMin" + d, v)))));
  ["t1", "t2", "t3"].forEach((t) => {
    c.timeShare[t] = Math.max(0, Math.min(100, n("anpdShare" + t, c.timeShare[t])));
    c.readyWeight[t] = Math.max(0, Math.min(100, n("anpdWeight" + t, c.readyWeight[t])));
    const name = ($("#anpdName" + t)?.value || "").trim();
    const tr = a.tracks.find((x) => x.id === t);
    if (name && tr) tr.short = name.slice(0, 40);
  });
  c.reviewCapPct = Math.max(5, Math.min(70, Math.round(n("anpdCap", c.reviewCapPct))));
  c.minCoveragePct = Math.max(5, Math.min(100, Math.round(n("anpdCov", c.minCoveragePct))));
  c.minSubjects = Math.max(1, Math.min(50, Math.round(n("anpdMinSub", c.minSubjects))));
  if (!["t1", "t2", "t3"].some((t) => c.timeShare[t] > 0)) c.timeShare = anpdDefaultConfig().timeShare;
  if (!["t1", "t2", "t3"].some((t) => c.readyWeight[t] > 0)) c.readyWeight = anpdDefaultConfig().readyWeight;
}

// ---------------- Eventos ----------------
function anpdAfterChange(message) {
  saveStudies();
  renderStudies();
  if (currentView !== "studies" && typeof render === "function") render();
  if (message) showToast(message);
}
function onAnpdClick(e) {
  const tabRow = e.target.closest("[data-an-tab]");
  const slotBtn = e.target.closest("[data-an-slot]");
  const tomorrowBtn = e.target.closest("[data-an-tomorrow]");
  if (tomorrowBtn) {
    const it = anpdMoveToTomorrow(tomorrowBtn.dataset.anTomorrow);
    return anpdAfterChange(it ? `"${it.title}" foi para amanhã.` : "");
  }
  if (slotBtn) {
    const it = anpdSetItemSlot(slotBtn.dataset.id, slotBtn.dataset.anSlot);
    return anpdAfterChange(it && it.slot ? `"${it.title}" foi para ${anpdSlotName(it.slot)}.` : "");
  }
  const el = e.target.closest("[data-an-act]");
  if (!el && tabRow) return setStudiesTab(tabRow.dataset.anTab);
  if (!el) return;
  const d = el.dataset;
  const a = studiesState.anpd;
  switch (d.anAct) {
    case "study": return anpdCompleteStudy(d.id);
    case "undo": {
      const found = anpdPlanItem(d.id);
      if (!found) return;
      const what = found.item.kind === "estudo" && found.item.stage !== "reforco" ? " Ele volta para fazer e sai das revisões." : " Ele volta para fazer.";
      if (!confirm(`Desmarcar "${found.item.title}"?${what}`)) return;
      const res = anpdUndoItem(d.id);
      return anpdAfterChange(res ? `"${res.item.title}" desmarcado${res.leftReviews ? ". As revisões já feitas foram mantidas." : ": voltou para fazer."}` : "");
    }
    case "perf": return anpdOpenPerfDialog({ itemId: d.id });
    case "perf-new": return anpdOpenPerfDialog({ subjectId: d.sub || "" });
    case "review": return openCompleteReviewModal(d.topic, Number(d.idx));
    case "open": {
      const sub = a.subjects.find((s) => s.id === d.sub);
      if (sub) openStudiesModal(anpdEnsureTask(sub));
      return;
    }
    case "pin": {
      const it = anpdPinToday(d.sub);
      return anpdAfterChange(it ? `"${it.title}" entrou no plano de hoje.` : "");
    }
    case "regen": return (anpdRegenerateToday(), anpdAfterChange("Plano de hoje atualizado: o que já foi feito ficou."));
    case "more-reviews": anpdAllReviews = !anpdAllReviews; return renderStudies();
    case "edit-sub": return anpdOpenSubjectDialog(d.sub);
    case "add-sub": return anpdOpenSubjectDialog("", d.mod);
    case "edit-mod": return anpdOpenModuleDialog(d.mod);
    case "add-mod": return anpdOpenModuleDialog("", d.track);
    case "del-perf": {
      const task = studiesState.tasks.find((t) => t.id === d.task);
      const list = task && (d.list === "questions" || d.list === "recalls") ? task[d.list] : null;
      const rec = list ? list[Number(d.idx)] : null;
      if (!rec || !confirm(`Excluir o registro ${rec.correct}/${rec.total} (${d.list === "recalls" ? "recuperação" : "questões"}) de "${task.title}", de ${formatDate(rec.date)}?`)) return;
      task[d.list] = list.filter((_, i) => i !== Number(d.idx));
      return anpdAfterChange("Registro excluído. O Mapa de Domínio foi recalculado.");
    }
    case "del-sub": {
      const sub = a.subjects.find((s) => s.id === d.sub);
      if (!sub || !confirm(`Excluir "${sub.title}" da matriz? O histórico de estudo (questões e revisões) continua guardado.`)) return;
      a.subjects = a.subjects.filter((s) => s.id !== sub.id);
      if (!a.removed.includes(sub.id)) a.removed.push(sub.id);
      a.plan && Object.values(a.plan).forEach((p) => { p.items = p.items.filter((it) => it.done || it.subject !== sub.id); });
      anpdCloseDialog();
      return anpdAfterChange("Assunto excluído da matriz.");
    }
    case "del-mod": {
      const mod = a.modules.find((m) => m.id === d.mod);
      const subs = a.subjects.filter((s) => s.module === d.mod);
      if (!mod || !confirm(`Excluir o módulo "${mod.name}" e seus ${plural(subs.length, "assunto", "assuntos")} da matriz? O histórico de estudo continua guardado. Para só esconder, desmarque "Módulo ativo".`)) return;
      subs.forEach((s) => { if (!a.removed.includes(s.id)) a.removed.push(s.id); });
      if (!a.removed.includes(mod.id)) a.removed.push(mod.id);
      a.subjects = a.subjects.filter((s) => s.module !== mod.id);
      a.modules = a.modules.filter((m) => m.id !== mod.id);
      anpdCloseDialog();
      return anpdAfterChange("Módulo excluído da matriz.");
    }
    case "save-config": {
      anpdReadConfig();
      anpdRegenerateToday(a.config.minutesByWeekday[anpdWeekdayOf(today())]);
      return anpdAfterChange("Ajustes salvos e plano de hoje refeito (o que já foi feito ficou).");
    }
    case "restore-seed": {
      a.removed = [];
      anpdEnsureSeed();
      return anpdAfterChange("Assuntos da matriz inicial restaurados.");
    }
  }
}

// ---------------- Cronograma na tela Hoje ----------------
function anpdSlotName(slot) {
  const b = (typeof routineBlocksFor === "function" ? routineBlocksFor(today()) : []).find((x) => x.id === slot);
  return b ? b.name : slot;
}
function anpdSetItemSlot(id, slot) {
  const plan = anpdPlanDay(today());
  const it = plan && plan.items.find((x) => x.id === id);
  if (!it) return null;
  it.slot = it.slot === slot ? "" : slot;
  return it;
}
// Soltar num bloco põe a atividade nele (e tira a hora se ela não cabe no bloco).
function anpdAssignSlot(id, slot) {
  const plan = anpdPlanDay(today());
  const it = plan && plan.items.find((x) => x.id === id);
  if (!it) return null;
  it.slot = slot;
  if (it.time) {
    const b = routineBlocksFor(today()).find((x) => x.id === slot);
    if (!slot || (b && !(it.time >= b.start && it.time < b.end))) it.time = "";
  }
  return it;
}
function anpdActionHtml(it, ctx) {
  const topic = it.kind === "revisao" ? ctx.topics.get(it.topicId) : null;
  if (it.kind === "estudo") return `data-an-act="study" data-id="${escapeHtml(it.id)}"`;
  if (it.kind === "revisao") return topic ? `data-an-act="review" data-topic="${escapeHtml(topic.id)}" data-idx="${it.reviewIdx}"` : "";
  return `data-an-act="perf" data-id="${escapeHtml(it.id)}"`;
}
// Um bloco do cronograma: ✓ abre o registro certo (concluir estudo, questões, revisão).
function anpdRoutineItemHtml(it, ctx, blocks, { compact = false } = {}) {
  const mod = ctx.mods.get(it.module);
  const act = it.done ? `data-an-act="undo" data-id="${escapeHtml(it.id)}"` : anpdActionHtml(it, ctx);
  const perf = it.done && it.perf ? ` · ${it.perf.correct}/${it.perf.total}` : "";
  const id = escapeHtml(it.id);
  const chips = it.done || compact ? "" : `<div class="rt-chips">${blocks.map((b) =>
    `<button type="button" class="rt-${b.id}${it.slot === b.id ? " on" : ""}" data-an-slot="${b.id}" data-id="${id}" aria-pressed="${it.slot === b.id}">${escapeHtml(b.short)}</button>`).join("")}</div>`;
  // Horário livre (qualquer hora do dia) e adiar para amanhã.
  const when = it.done ? "" : `<div class="an-when">
      <label>⏰ <input type="time" data-an-time="${id}" value="${escapeHtml(it.time || "")}" aria-label="Horário de ${escapeHtml(it.title)}" /></label>
      <button type="button" class="rt-mini an-tomorrow" data-an-tomorrow="${id}" title="Remarcar para amanhã" aria-label="Remarcar ${escapeHtml(it.title)} para amanhã">Amanhã ›</button>
    </div>`;
  return `<li class="crt-block an-rt t-${it.track}${it.done ? " done" : ""}"${it.done ? "" : ` draggable="true" data-an-drag="${id}"`}>
    <button type="button" class="cr-check" ${act} aria-pressed="${it.done}" aria-label="${it.done ? "Desmarcar" : "Registrar"}: ${escapeHtml(it.title)}"${it.done ? ` title="Desmarcar"` : ""}${act ? "" : " disabled"}>✓</button>
    <div class="crt-body">
      <small>${it.time && !it.done ? `<span class="an-time">${escapeHtml(it.time)}</span> · ` : ""}${escapeHtml(ANPD_KIND_LABEL[it.kind])} · ${it.minutes} min${escapeHtml(perf)}${mod ? " · " + escapeHtml(mod.name) : ""}</small>
      <b>${escapeHtml(it.title)}</b>
      ${it.reason && !it.done ? `<small class="an-note">${escapeHtml(it.reason)}</small>` : ""}
      ${chips}${when}
    </div>
  </li>`;
}
function anpdRoutineHtml() {
  anpdPrepare();
  const ctx = anpdCtx();
  const plan = anpdPlanDay(ctx.now);
  const blocks = routineBlocksFor(ctx.now);
  if (!plan || !plan.items.length) {
    return `<div class="cr-today crt-routine"><div class="day-studies-head"><span aria-hidden="true">🗓</span> <strong>Cronograma de hoje</strong></div>
      <p class="rt-empty">${plan && plan.minutes ? "Nada pendente para hoje." : "Dia sem tempo de estudo reservado."}</p></div>`;
  }
  const items = anpdSortItems(plan.items);
  const done = items.filter((i) => i.done).length;
  return `<div class="cr-today crt-routine">
    <div class="day-studies-head"><span aria-hidden="true">🗓</span> <strong>Cronograma de hoje</strong><span class="crt-count">${done} de ${plural(items.length, "bloco", "blocos")}</span></div>
    <p class="crt-hint">Arraste um bloco para Manhã, Trabalho ou Noite, ou escolha a hora no ⏰. Não deu? Toque em Amanhã. O ✓ abre o registro do que foi estudado.</p>
    <ol class="crt-list">${items.map((it) => anpdRoutineItemHtml(it, ctx, blocks)).join("")}</ol>
  </div>`;
}
// Itens já encaixados num bloco da rotina (Manhã, Trabalho, Noite…).
function anpdBlockItemsHtml(slot) {
  const plan = anpdPlanDay(today());
  if (!plan) return "";
  const list = plan.items.filter((it) => it.slot === slot);
  if (!list.length) return "";
  const ctx = anpdCtx();
  return `<ol class="crt-list an-rt-block">${list.map((it) => anpdRoutineItemHtml(it, ctx, [], { compact: true })).join("")}</ol>`;
}

function initAnpdPlatform() {
  const panel = $("#studiesPanelAnpd");
  if (!panel) return;
  panel.addEventListener("click", onAnpdClick);
  // Tela Hoje: o quadro "Estudo de hoje" e os blocos usam os mesmos botões.
  document.addEventListener("click", (e) => {
    if (e.target.closest("#studiesPanelAnpd")) return;
    if (e.target.closest(".rt-study, .rt-block") && e.target.closest("[data-an-act], [data-an-slot], [data-an-tomorrow]")) onAnpdClick(e);
  });
  // Horário livre: vale também para quem não usa arrastar.
  document.addEventListener("change", (e) => {
    const input = e.target.closest && e.target.closest("[data-an-time]");
    if (!input) return;
    const it = anpdSetItemTime(input.dataset.anTime, input.value);
    anpdAfterChange(it && it.time ? `"${it.title}" às ${it.time}${it.slot ? ", em " + anpdSlotName(it.slot) : ""}.` : "");
  });
  // Arrastar um bloco do cronograma para Manhã/Trabalho/Noite (ou de volta ao quadro).
  let dragId = null;
  const clearDrop = () => document.querySelectorAll(".an-drop").forEach((n) => n.classList.remove("an-drop"));
  const dropTarget = (el) => {
    if (!dragId || !el || !el.closest || !routineUsesLayout()) return null;
    const block = el.closest(".rt-block");
    if (block) return { el: block, slot: block.dataset.block };
    const study = el.closest(".rt-study");
    return study ? { el: study, slot: "" } : null;
  };
  document.addEventListener("dragstart", (e) => {
    const row = e.target.closest && e.target.closest("[data-an-drag]");
    if (!row) return;
    dragId = row.dataset.anDrag;
    row.classList.add("dragging");
    e.dataTransfer.setData("application/x-ritmo-an", dragId);
    e.dataTransfer.effectAllowed = "move";
  });
  document.addEventListener("dragover", (e) => {
    const t = dropTarget(e.target);
    if (!t) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (!t.el.classList.contains("an-drop")) { clearDrop(); t.el.classList.add("an-drop"); }
  });
  document.addEventListener("drop", (e) => {
    const t = dropTarget(e.target);
    const id = dragId;
    dragId = null;
    clearDrop();
    if (!t || !id) return;
    e.preventDefault();
    const it = anpdAssignSlot(id, t.slot);
    anpdAfterChange(it ? (it.slot ? `"${it.title}" foi para ${anpdSlotName(it.slot)}.` : `"${it.title}" voltou para o quadro do estudo.`) : "");
  });
  document.addEventListener("dragend", () => {
    document.querySelectorAll("[data-an-drag].dragging").forEach((n) => n.classList.remove("dragging"));
    dragId = null;
    clearDrop();
  });
  panel.addEventListener("keydown", (e) => {
    const row = e.target.closest("tr[data-an-tab]");
    if (row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setStudiesTab(row.dataset.anTab); }
  });
  panel.addEventListener("change", (e) => {
    if (e.target.id === "anpdOnlyData") { anpdMapsOnlyData = e.target.checked; renderStudies(); }
    if (e.target.id === "anpdTodayMinutes") {
      const v = Math.max(0, Math.min(720, Math.round(Number(e.target.value) || 0)));
      anpdRegenerateToday(v);
      anpdAfterChange("Plano de hoje refeito para " + formatMinutes(v) + ".");
    }
  });
  // <details> não propaga "toggle": a captura guarda quais módulos estão abertos.
  panel.addEventListener("toggle", (e) => {
    const id = e.target.dataset && e.target.dataset.anMod;
    if (!id) return;
    if (e.target.open) anpdOpenModules.add(id); else anpdOpenModules.delete(id);
  }, true);
  const backdrop = $("#anpdDialogBackdrop");
  backdrop?.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-an-close]")) return anpdCloseDialog();
    const del = e.target.closest("[data-an-act]");
    if (del) onAnpdClick(e);
  });
  $("#anpdDialog")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!anpdDialogSubmit) return;
    const result = anpdDialogSubmit(e.target);
    if (!result) return;
    anpdCloseDialog();
    if (result === "saved") { renderStudies(); return; }
    anpdAfterChange("Salvo.");
  });
}
initAnpdPlatform();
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
// ===== Estudo na rotina: cada item do checklist (e cada revisão) com hora =====
// Um "pedaço" de estudo é um item de etapa de um assunto (Conhecimento,
// Reconhecimento, Solidificação) ou uma revisão. Cada um pode ir para um bloco
// do dia (manhã/trabalho/noite…), ganhar um horário e mudar de dia, sem mexer
// no resto do assunto. Os campos ficam no próprio item/revisão: `date` (só nos
// itens; "" = dia do assunto), `slot` ("" = sem bloco, fica no quadro do
// estudo) e `time` ("" = sem horário). Na revisão, mudar o dia muda `dueDate`.

function studyPieceSlotOk(slot, iso) {
  return Boolean(slot) && routineBlocksFor(iso).some((b) => b.id === slot);
}

// Todos os pedaços com dia. `date` é o dia em que aparecem (revisão atrasada
// aparece hoje); `slot` já vem validado para esse dia ("" = sem bloco).
function studyPieces() {
  const now = today();
  const out = [];
  studiesState.tasks.forEach((task) => {
    if (task.done) return;
    STUDY_STAGE_KEYS.forEach((stage) => (task.stages[stage] || []).forEach((item, index) => {
      const date = item.date || task.date;
      if (!date) return;
      out.push({
        kind: "item", key: `i|${task.id}|${stage}|${index}`, task, stage, item, date,
        slot: studyPieceSlotOk(item.slot, date) ? item.slot : "", time: item.time || "", order: item.order,
        done: item.done, title: item.text, sub: `${task.title} · ${studyStageTitle(stage)}`
      });
    }));
  });
  studiesState.reviewTopics.forEach((topic) => topic.reviews.forEach((review, stageIndex) => {
    if (!review.dueDate) return;
    const doneToday = reviewDoneOn(review, now);
    if (review.done && !doneToday) return;
    const overdue = !review.done && review.dueDate < now;
    const date = overdue || doneToday ? now : review.dueDate;
    out.push({
      kind: "review", key: `r|${topic.id}|${stageIndex}`, topic, review, stageIndex, date,
      slot: studyPieceSlotOk(review.slot, date) ? review.slot : "", time: review.time || "", order: review.order,
      done: review.done, title: `${review.stage} · ${topic.title}`, sub: overdue ? "Revisão atrasada" : "Revisão", overdue
    });
  }));
  return out;
}

// Inclui os blocos do cronograma de hoje (kind "block"), que só existem no Hoje.
function findStudyPiece(key) {
  if (String(key).startsWith("b|")) return scheduleBlockPieces().find((p) => p.key === key) || null;
  return studyPieces().find((p) => p.key === key) || null;
}

// Tarefas e pedaços de estudo juntos num bloco: concluídos no fim, depois a
// ordem arrastada (tarefa: `routineOrder`; item/revisão: `order`), depois pelo
// horário.
function routineMixedSort(a, b) {
  const order = (e) => (e.task ? e.task.routineOrder : e.piece.order);
  const pos = (e) => (Number.isFinite(order(e)) ? order(e) : Infinity);
  const time = (e) => (e.task ? e.task.time : e.piece.time) || "99:99";
  const done = (e) => Number(e.task ? e.task.done : e.piece.done);
  return done(a) - done(b) || (pos(a) - pos(b) || 0) || time(a).localeCompare(time(b));
}

// `moveTo`: blocos do dia para mostrar como atalhos de troca (um toque leva o
// item para o bloco; "Estudo" tira do bloco e devolve ao quadro do estudo).
function studyPieceMoveHtml(p, blocks) {
  if (!blocks || p.done) return "";
  const options = blocks.filter((b) => b.id !== p.slot).map((b) => ({ id: b.id, label: b.short, name: b.name }));
  if (p.slot) options.push({ id: "", label: "Estudo", name: "o quadro Estudo de hoje" });
  return `<div class="rt-chips sp-move">${options.map((o) =>
    `<button type="button" class="rt-${o.id || "livre"}" data-piece-move="${escapeHtml(p.key)}" data-piece-to="${o.id}" aria-label="Mover para ${escapeHtml(o.name)}">${escapeHtml(o.label)}</button>`).join("")}</div>`;
}

// ---- Ordem dentro do bloco (Hoje e Próximos dias) ----
// Uma entrada é `{ task }` ou `{ piece }`; a referência ("t:id" / "p:chave")
// serve para achá-la de novo depois de mudar o dia ou o bloco.
function routineEntryRef(e) {
  return e.task ? "t:" + e.task.id : "p:" + e.piece.key;
}
// Tudo o que está no bloco `slot` do dia `iso`, na ordem da tela. Em Hoje,
// "livre" é Para encaixar (só tarefas: o estudo sem bloco fica no quadro dele);
// nos Próximos dias é Qualquer hora.
function routineEntriesIn(iso, slot) {
  const isToday = iso === today();
  const dayTasks = tasks.filter((t) => (isToday ? isTodayTask(t) || routineDoneToday(t) : weekPlanTaskDay(t) === iso) && resolveTaskSlot(t, iso) === slot);
  const pieces = studyPieces().filter((p) => p.date === iso && (p.slot || "livre") === slot && (isToday ? Boolean(p.slot) : !p.done));
  return dayTasks.map((task) => ({ task })).concat(pieces.map((piece) => ({ piece }))).sort(routineMixedSort);
}
// Põe a entrada `ref` antes/depois de `targetRef` (sem alvo: no fim das que
// faltam) e numera o bloco de novo. Devolve true se mexeu em algum estudo,
// para quem chama gravar também os Estudos.
function renumberRoutineEntries(iso, slot, ref, targetRef, after) {
  const all = routineEntriesIn(iso, slot);
  const dragged = all.find((e) => routineEntryRef(e) === ref);
  if (!dragged) return false;
  const scope = all.filter((e) => e !== dragged);
  const target = targetRef ? scope.findIndex((e) => routineEntryRef(e) === targetRef) : -1;
  const at = target >= 0 ? target + (after ? 1 : 0) : scope.filter((e) => !(e.task ? e.task.done : e.piece.done)).length;
  scope.splice(at, 0, dragged);
  let studies = false;
  scope.forEach((e, i) => {
    if (e.task) { e.task.routineOrder = i + 1; return; }
    const holder = e.piece.kind === "item" ? e.piece.item : e.piece.review;
    if (holder.order !== i + 1) { holder.order = i + 1; studies = true; }
  });
  return studies;
}

function studyPieceHtml(p, { compact = false, moveTo = null } = {}) {
  const when = p.time ? `<span class="sp-time">${escapeHtml(p.time)}</span>` : "";
  return `<div class="sp-piece${p.done ? " is-done" : ""}${p.kind === "review" ? " is-review" : ""}${p.overdue ? " is-late" : ""}${compact ? " is-compact" : ""}" draggable="true" data-piece="${escapeHtml(p.key)}">
    <button type="button" class="sp-check" data-piece-check="${escapeHtml(p.key)}" aria-label="${p.done ? "Feito" : "Concluir"}">${p.done ? "✓" : ""}</button>
    <button type="button" class="sp-main" data-piece-when="${escapeHtml(p.key)}" title="Escolher dia, parte do dia e horário">
      ${when}<span class="sp-title">${p.kind === "review" ? "🔁 " : p.kind === "block" ? "🗓 " : "📘 "}${escapeHtml(p.title)}</span>
      <small>${escapeHtml(p.sub)}</small>
    </button>
    ${p.kind === "block" ? scheduleReviewPickHtml(p.block) : ""}
    ${studyPieceMoveHtml(p, moveTo)}
  </div>`;
}

// Grava onde o pedaço fica. `date` vazio = volta para o dia do assunto.
function setStudyPieceWhen(key, { date, slot, time }) {
  const p = findStudyPiece(key);
  if (!p) return false;
  if (p.kind === "block") return setScheduleBlockWhen(p, { date, slot, time });
  const target = p.kind === "item" ? p.item : p.review;
  if (date !== undefined) {
    if (p.kind === "item") {
      if (!date || date === p.task.date) delete target.date; else target.date = date;
    } else if (date) {
      target.dueDate = date;
    }
  }
  if (slot !== undefined) { if (slot) target.slot = slot; else delete target.slot; }
  if (time !== undefined) { if (time) target.time = time; else delete target.time; }
  saveStudies();
  render();
  return true;
}

// Itens pendentes que ainda estão no cartão do assunto: sem dia próprio e
// sem bloco válido.
function studyTaskLooseItems(task) {
  const out = [];
  STUDY_STAGE_KEYS.forEach((stage) => (task.stages[stage] || []).forEach((item) => {
    if (item.done || (item.date && item.date !== task.date) || studyPieceSlotOk(item.slot, item.date || task.date)) return;
    out.push(item);
  }));
  return out;
}

// Manda de uma vez todos os itens pendentes do assunto para um bloco do dia.
function splitStudyTaskIntoSlot(task, slot) {
  const items = studyTaskLooseItems(task);
  if (!items.length || !studyPieceSlotOk(slot, task.date)) return 0;
  items.forEach((item) => { item.slot = slot; });
  saveStudies();
  render();
  const block = routineBlocksFor(task.date).find((b) => b.id === slot);
  showToast(`${plural(items.length, "item", "itens")} de "${task.title}" → ${block ? block.short : slot}`);
  return items.length;
}

function toggleStudyPiece(key) {
  const p = findStudyPiece(key);
  if (!p) return;
  if (p.kind === "review") {
    if (!p.done) openCompleteReviewModal(p.topic.id, p.stageIndex);
    return;
  }
  if (p.kind === "block") {
    checkScheduleBlock(p.date, p.n);
    studyRerender();
    return;
  }
  p.item.done = !p.item.done;
  scheduleSyncStageBlock(p.task, p.stage);
  onStudyStageItemChanged(p.task);
}

// Soltar um pedaço: `slot` "" = sem bloco (quadro do estudo / Qualquer hora).
function moveStudyPiece(key, date, slot) {
  const p = findStudyPiece(key);
  if (!p) return;
  if (p.date === date && p.slot === slot) return;
  setStudyPieceWhen(key, { date, slot });
  const block = routineBlocksFor(date).find((b) => b.id === slot);
  const day = date === today() ? "hoje" : weekPlanDayName(date);
  showToast(`"${p.title}" → ${day}${block ? ", " + block.short : ""}`);
}

// ---- Janela "Quando fazer" (toque no pedaço; serve também sem arrastar) ----
let pieceWhenKey = "";

function ensurePieceWhenModal() {
  let backdrop = $("#pieceWhenBackdrop");
  if (backdrop) return backdrop;
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-backdrop hidden" id="pieceWhenBackdrop">
      <section class="task-modal piece-when-modal" role="dialog" aria-modal="true" aria-labelledby="pieceWhenTitle">
        <div class="modal-header">
          <h2 id="pieceWhenTitle">Quando fazer</h2>
          <button type="button" class="icon-button" data-pw-close aria-label="Fechar">×</button>
        </div>
        <p class="piece-when-what" id="pieceWhenWhat"></p>
        <form id="pieceWhenForm">
          <div class="piece-when-row">
            <label>Dia <input type="date" id="pieceWhenDate" required /></label>
            <label>Horário <small>(opcional)</small> <input type="time" id="pieceWhenTime" /></label>
          </div>
          <fieldset class="slot-picker">
            <legend>Parte do dia</legend>
            <div class="slot-options" id="pieceWhenSlots"></div>
          </fieldset>
          <div class="modal-actions piece-when-actions">
            <button type="button" class="secondary-button" data-pw-reset>Tirar do horário</button>
            <button type="submit" class="primary-button">Salvar</button>
          </div>
        </form>
      </section>
    </div>`);
  backdrop = $("#pieceWhenBackdrop");
  const close = () => { backdrop.classList.add("hidden"); pieceWhenKey = ""; };
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop || event.target.closest("[data-pw-close]")) { close(); return; }
    if (event.target.closest("[data-pw-reset]")) {
      const p = findStudyPiece(pieceWhenKey);
      if (p) setStudyPieceWhen(pieceWhenKey, { date: p.kind === "item" ? "" : undefined, slot: "", time: "" });
      close();
    }
  });
  $("#pieceWhenDate").addEventListener("change", () => paintPieceWhenSlots());
  $("#pieceWhenTime").addEventListener("change", () => {
    // Horário dentro de um bloco já marca o bloco.
    const s = suggestTaskSlot({ time: $("#pieceWhenTime").value, date: $("#pieceWhenDate").value });
    if (s.id !== "livre") paintPieceWhenSlots(s.id);
  });
  $("#pieceWhenForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const date = $("#pieceWhenDate").value;
    if (!date) return;
    const slot = backdrop.querySelector('input[name="pieceWhenSlot"]:checked')?.value || "";
    setStudyPieceWhen(pieceWhenKey, { date, slot, time: $("#pieceWhenTime").value });
    close();
  });
  return backdrop;
}

function paintPieceWhenSlots(selected) {
  const date = $("#pieceWhenDate").value || today();
  const current = selected !== undefined ? selected : ($("#pieceWhenBackdrop").querySelector('input[name="pieceWhenSlot"]:checked')?.value || "");
  const options = routineBlocksFor(date).map((b) => ({ id: b.id, name: b.short, icon: b.icon, range: routineBlockRange(b) }))
    .concat([{ id: "", name: "Sem bloco", icon: "◌", range: "no quadro do estudo" }]);
  const pick = options.some((o) => o.id === current) ? current : "";
  $("#pieceWhenSlots").innerHTML = options.map((o) => `
    <label class="slot-option rt-${o.id || "livre"}">
      <input type="radio" name="pieceWhenSlot" value="${o.id}" ${o.id === pick ? "checked" : ""}>
      <span><i aria-hidden="true">${o.icon}</i>${escapeHtml(o.name)}<small>${escapeHtml(o.range)}</small></span>
    </label>`).join("");
}

function openPieceWhen(key) {
  const p = findStudyPiece(key);
  if (!p) return;
  const backdrop = ensurePieceWhenModal();
  pieceWhenKey = key;
  $("#pieceWhenWhat").innerHTML = `<b>${escapeHtml(p.title)}</b><br><small>${escapeHtml(p.sub)}</small>`;
  $("#pieceWhenDate").value = p.date;
  $("#pieceWhenTime").value = p.time;
  paintPieceWhenSlots(p.slot);
  backdrop.classList.remove("hidden");
}

// ---- Arrastar pedaços em Hoje (mouse e toque) ----
// Onde dá para soltar em Hoje: blocos e o quadro do estudo (tira do bloco).
// Nos Próximos dias o arrastar é o do plano (initWeekPlan), que também muda a
// ordem dentro do bloco.
function studyPieceDropTarget(el) {
  if (!el || !el.closest || !routineUsesLayout()) return null;
  const block = el.closest(".rt-block");
  if (block) return { el: block, date: today(), slot: block.dataset.block };
  const study = el.closest(".rt-study");
  return study ? { el: study, date: today(), slot: "" } : null;
}

function initStudyPieces(list) {
  let dragKey = null;
  const clear = () => $$(".sp-drop").forEach((n) => n.classList.remove("sp-drop"));
  const active = () => routineUsesLayout() || weekPlanUsesLayout();

  list.addEventListener("click", (event) => {
    if (!active()) return;
    const move = event.target.closest("[data-piece-move]");
    if (move) {
      const p = findStudyPiece(move.dataset.pieceMove);
      if (p) moveStudyPiece(p.key, p.date, move.dataset.pieceTo);
      return;
    }
    const check = event.target.closest("[data-piece-check]");
    if (check) { toggleStudyPiece(check.dataset.pieceCheck); return; }
    const when = event.target.closest("[data-piece-when]");
    if (when) openPieceWhen(when.dataset.pieceWhen);
  });

  list.addEventListener("dragstart", (event) => {
    const row = routineUsesLayout() && event.target.closest && event.target.closest("[data-piece]");
    if (!row) return;
    dragKey = row.dataset.piece;
    row.classList.add("dragging");
    event.dataTransfer.setData("application/x-ritmo-piece", dragKey);
    event.dataTransfer.effectAllowed = "move";
  });
  list.addEventListener("dragover", (event) => {
    if (!dragKey) return;
    const target = studyPieceDropTarget(event.target);
    if (!target) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (!target.el.classList.contains("sp-drop")) { clear(); target.el.classList.add("sp-drop"); }
  });
  list.addEventListener("drop", (event) => {
    if (!dragKey) return;
    const target = studyPieceDropTarget(event.target);
    const key = dragKey;
    dragKey = null;
    clear();
    if (!target) return;
    event.preventDefault();
    moveStudyPiece(key, target.date, target.slot);
  });
  list.addEventListener("dragend", () => {
    $$("[data-piece].dragging").forEach((n) => n.classList.remove("dragging"));
    dragKey = null;
    clear();
  });

  let touch = null;
  list.addEventListener("touchstart", (event) => {
    const row = routineUsesLayout() && event.touches.length === 1 && event.target.closest("[data-piece]");
    touch = row ? { row, key: row.dataset.piece, x: event.touches[0].clientX, y: event.touches[0].clientY, dragging: false, ghost: null, target: null } : null;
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
      touch.ghost.textContent = (touch.row.querySelector(".sp-title, span") || touch.row).textContent.trim();
      document.body.appendChild(touch.ghost);
    }
    touch.ghost.style.left = p.clientX + "px";
    touch.ghost.style.top = p.clientY + "px";
    const target = studyPieceDropTarget(document.elementFromPoint(p.clientX, p.clientY));
    if ((target && target.el) !== (touch.target && touch.target.el)) { clear(); target?.el.classList.add("sp-drop"); }
    touch.target = target;
  }, { passive: true });
  const endTouch = (commit) => {
    if (!touch) return;
    const t = touch;
    touch = null;
    if (!t.dragging) return;
    t.row.classList.remove("dragging");
    t.ghost?.remove();
    clear();
    if (commit && t.target) moveStudyPiece(t.key, t.target.date, t.target.slot);
  };
  list.addEventListener("touchend", () => endTouch(true));
  list.addEventListener("touchcancel", () => endTouch(false));
}
// ===== Hoje em rotina =====
// A tela Hoje mostra o dia em blocos: rotina da manhã, trabalho e rotina da
// noite (fim de semana: manhã, tarde e noite, sem horário). Cada tarefa do dia
// entra num bloco; as livres ficam em "Para encaixar". O estudo fica num quadro
// à parte, no formato de sempre (plano do dia e revisões).
//
// A tarefa guarda o bloco em `slot`: "" = automático (pela lista Trabalho ou
// pelo horário), "livre" = Para encaixar, ou o id do bloco escolhido.
const ROUTINE_WEEKDAY_BLOCKS = [
  { id: "manha", name: "Rotina da manhã", short: "Manhã", icon: "☀", start: "04:00", end: "08:00", beauty: "am" },
  { id: "trabalho", name: "Trabalho", short: "Trabalho", icon: "⚖", start: "09:00", end: "18:00" },
  { id: "noite", name: "Rotina da noite", short: "Noite", icon: "☾", start: "18:30", end: "22:30", beauty: "pm" }
];
// Fim de semana não tem horário definido: as faixas só servem para sugerir o
// bloco pelo horário da tarefa e não aparecem na tela.
const ROUTINE_WEEKEND_BLOCKS = [
  { id: "manha", name: "Manhã", short: "Manhã", icon: "☀", start: "00:00", end: "12:00", beauty: "am", untimed: true },
  { id: "tarde", name: "Tarde", short: "Tarde", icon: "◐", start: "12:00", end: "18:00", untimed: true },
  { id: "noite", name: "Noite", short: "Noite", icon: "☾", start: "18:00", end: "24:00", beauty: "pm", untimed: true }
];
const REPEAT_ROUTINE_TEXT = { daily: "todos os dias", weekly: "toda semana", monthly: "todo mês" };

function routineIsWeekend(iso) {
  const day = dateOfIsoSafe(iso || today()).getDay();
  return day === 0 || day === 6;
}
function routineBlocksFor(iso) {
  return routineIsWeekend(iso) ? ROUTINE_WEEKEND_BLOCKS : ROUTINE_WEEKDAY_BLOCKS;
}
function routineMinutes(hhmm) {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}
function routineBlockRange(block) {
  return block.untimed ? "sem horário" : `${block.start}–${block.end}`;
}

// Sugestão automática: lista Trabalho → Trabalho (dias úteis); horário dentro
// de um bloco → esse bloco; o resto fica livre.
function suggestTaskSlot({ bucket, time, date } = {}) {
  const iso = date || today();
  const blocks = routineBlocksFor(iso);
  if (normalizeSearchText(bucket || "") === "trabalho" && blocks.some((b) => b.id === "trabalho")) {
    return { id: "trabalho", why: "pela lista Trabalho" };
  }
  if (/^\d{2}:\d{2}$/.test(time || "")) {
    const t = routineMinutes(time);
    const block = blocks.find((b) => t >= routineMinutes(b.start) && t < routineMinutes(b.end));
    if (block) return { id: block.id, why: "pelo horário " + time };
    return { id: "livre", why: `o horário ${time} fica fora dos blocos` };
  }
  return { id: "livre", why: "" };
}
// Bloco em que a tarefa aparece no dia `iso`. Um bloco que não existe nesse
// dia (Trabalho no sábado, Tarde num dia útil) manda a tarefa para Para encaixar.
function resolveTaskSlot(task, iso) {
  const day = iso || task.date || today();
  if (task.slot === "livre") return "livre";
  if (task.slot) return routineBlocksFor(day).some((b) => b.id === task.slot) ? task.slot : "livre";
  return suggestTaskSlot({ bucket: task.bucket, time: task.time, date: day }).id;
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
  const pieces = studyPieces().filter((p) => p.date === iso).concat(scheduleBlockPieces());

  const grid = document.createElement("div");
  grid.className = "rt-grid";
  const timeline = document.createElement("div");
  timeline.className = "rt-timeline";
  const side = document.createElement("div");
  side.className = "rt-side";
  grid.append(timeline, side);

  blocks.forEach((block) => {
    const blockTasks = bySlot.get(block.id).sort(routineTaskSort);
    const blockPieces = pieces.filter((p) => p.slot === block.id);
    const steps = block.beauty ? beautyStepsFor(block.beauty, new Date()) : [];
    const anpdPlaced = ((anpdPlanDay(iso) || {}).items || []).filter((it) => it.slot === block.id);
    const total = blockTasks.length + blockPieces.length + steps.length + anpdPlaced.length;
    const done = blockTasks.filter((t) => t.done).length + blockPieces.filter((p) => p.done).length + anpdPlaced.filter((it) => it.done).length + steps.filter((s) => beautyDone.includes(s.id)).length;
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
    // Tarefas e estudo marcados neste bloco, na ordem do horário.
    blockTasks.map((task) => ({ task })).concat(blockPieces.map((piece) => ({ piece })))
      .sort(routineMixedSort)
      .forEach((e) => { if (e.task) body.appendChild(buildTaskNode(e.task)); else body.insertAdjacentHTML("beforeend", studyPieceHtml(e.piece, { moveTo: blocks })); });
    if (block.id !== "livre") body.insertAdjacentHTML("beforeend", anpdBlockItemsHtml(block.id));
    if (!total && !body.children.length) body.insertAdjacentHTML("beforeend", `<p class="rt-empty">Nada neste bloco hoje.</p>`);
    timeline.appendChild(el);
  });

  side.appendChild(routineStudyPanel(pieces));
  side.appendChild(routineLoosePanel(bySlot.get("livre").sort(routineTaskSort), blocks));
  container.appendChild(grid);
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

function routineStudyPanel(pieces = []) {
  const panel = document.createElement("section");
  panel.className = "rt-study";
  panel.setAttribute("aria-label", "Estudo de hoje");
  panel.innerHTML = `
    <header class="rt-head">
      <span class="rt-dot" aria-hidden="true">✎</span>
      <div class="rt-title"><h3>Estudo de hoje</h3><small>${bibState.blocks.length ? "Blocos da sua biblioteca de estudos" : "Plano da preparação para a ANPD"}</small></div>
    </header>
    <div class="rt-study-body"></div>
    <footer class="rt-study-foot"><span></span><button type="button" class="rt-mini" data-rt-studies>Abrir Estudos ›</button></footer>`;
  const body = panel.querySelector(".rt-study-body");
  body.insertAdjacentHTML("beforeend", bibState.blocks.length ? bibRoutineHtml() : anpdRoutineHtml());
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
  const studies = renumberRoutineEntries(iso, slot, "t:" + draggedId, target ? "t:" + targetId : null, after);
  save();
  if (studies) saveStudies();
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
  const list = $("#taskList");
  if (!list) return;
  initRoutineDrag(list);
  initWeekPlan(list);
  initStudyPieces(list);
  initScheduleToday(list);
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
  const suggestion = suggestTaskSlot({ bucket: $("#taskBucket").value, time: $("#taskTime").value, date });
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
  taskSlotChoice = (preset && preset.slot) || (task && task.slot) || "";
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
// e pelos números. Cada bloco guarda tarefas (`task`) e pedaços de estudo
// (`piece`, ver 18-rotina-estudo.js) juntos, já na ordem.
function weekPlanData() {
  const days = weekPlanDays();
  const plan = new Map(days.map((iso) => [iso, {
    iso,
    blocks: routineBlocksFor(iso),
    bySlot: new Map([["livre", []]].concat(routineBlocksFor(iso).map((b) => [b.id, []]))),
    repeats: new Map(),
    // Assunto sem itens de etapa: aparece inteiro, em Qualquer hora.
    bareStudies: studiesState.tasks.filter((t) => !t.done && t.date === iso && STUDY_STAGE_KEYS.every((k) => !(t.stages[k] || []).length))
  }]));
  const tray = [];
  tasks.forEach((task) => {
    const day = weekPlanTaskDay(task);
    if (day === "") tray.push(task);
    else if (day && plan.has(day)) plan.get(day).bySlot.get(resolveTaskSlot(task, day)).push({ task });
  });
  studyPieces().forEach((piece) => {
    if (piece.done || !plan.has(piece.date)) return;
    plan.get(piece.date).bySlot.get(piece.slot || "livre").push({ piece });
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
      + [...day.repeats.values()].reduce((n, l) => n + l.length, 0)
      + day.bareStudies.length;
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
  const rows = entries.map((e) => (e.task ? weekPlanTaskHtml(e.task) : studyPieceHtml(e.piece, { compact: true }))).join("");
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
    const bare = day.bareStudies.map((t) => `<div class="sp-piece is-compact is-static"><span class="sp-title">📘 ${escapeHtml(t.title)}</span></div>`).join("");
    grid.insertAdjacentHTML("beforeend", `
      <section class="wp-day is-${label}${weekend ? " is-weekend" : ""}" id="wp-${iso}" data-wp-day="${iso}">
        <header class="wp-day-head">
          <div class="wp-day-title"><h3>${escapeHtml(weekPlanDayName(iso))}</h3><small>${escapeHtml(weekPlanDayDate(iso))}</small></div>
          <span class="wp-load">${label}</span>
          <button type="button" class="wp-add" data-wp-add="${iso}" aria-label="Nova tarefa para ${escapeHtml(weekPlanDayName(iso))}" title="Nova tarefa neste dia">+</button>
        </header>
        ${day.blocks.map((b) => weekPlanBlockHtml(iso, b.id, b.icon, b.short, day.bySlot.get(b.id), day.repeats.get(b.id) || [])).join("")}
        ${weekPlanBlockHtml(iso, "livre", "◌", "Qualquer hora", day.bySlot.get("livre"), day.repeats.get("livre") || [], bare)}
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

// Soltar no plano uma tarefa ou um pedaço de estudo (`ref` "t:id" / "p:chave")
// no bloco `zone` ("dia|bloco"). Sobre outra entrada (`targetRef`), entra
// antes/depois dela; no espaço vazio do bloco, vai para o fim. A ordem vale
// para o bloco daquele dia e continua quando o dia vira Hoje.
function placeInWeekPlan(ref, zone, targetRef = null, after = false) {
  const [iso, slot] = String(zone || "").split("|");
  if (!iso || !slot || ref === targetRef) return;
  let title = "";
  let moved = false;
  let studies = false;
  if (ref.startsWith("t:")) {
    const task = tasks.find((t) => t.id === ref.slice(2));
    if (!task) return;
    title = task.title;
    moved = weekPlanTaskDay(task) !== iso || resolveTaskSlot(task, iso) !== slot;
    if (moved) {
      task.date = iso;
      if (WEEK_PLAN_TIME_BUCKETS.includes(task.bucket)) task.bucket = "Esta Semana";
      // Guarda o bloco só quando a sugestão automática não daria o mesmo.
      task.slot = "";
      if (resolveTaskSlot(task, iso) !== slot) task.slot = slot;
    }
  } else {
    const p = findStudyPiece(ref.slice(2));
    if (!p) return;
    title = p.title;
    moved = p.date !== iso || (p.slot || "livre") !== slot;
    if (moved) {
      const holder = p.kind === "item" ? p.item : p.review;
      if (p.kind === "review") holder.dueDate = iso;
      else if (iso === p.task.date) delete holder.date;
      else holder.date = iso;
      if (slot === "livre") delete holder.slot; else holder.slot = slot;
      studies = true;
    }
  }
  if (!moved && !targetRef) return;
  if (renumberRoutineEntries(iso, slot, ref, targetRef, after)) studies = true;
  save();
  if (studies) saveStudies();
  render();
  if (moved) {
    const block = routineBlocksFor(iso).find((b) => b.id === slot);
    showToast(`"${title}" → ${weekPlanDayName(iso)}, ${block ? block.short : "qualquer hora"}`);
  }
}

function initWeekPlan(list) {
  // O que está sendo arrastado: "t:id" (tarefa) ou "p:chave" (estudo).
  let dragRef = null;
  const ROW = "[data-wp-task], [data-piece]";
  const rowRef = (row) => (row.dataset.wpTask ? "t:" + row.dataset.wpTask : "p:" + row.dataset.piece);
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
    all: ["Seu painel completo", "Todas as tarefas", "Veja tudo o que está em andamento e já foi concluído."],
    week: ["Planejar os próximos dias", "Próximos 7 dias", "Veja como está a rotina de cada dia e arraste as tarefas para onde houver espaço."],
    calendar: ["Seu calendário", "Tarefas de " + (calSelectedDate === today() ? "Hoje" : formatFullDate(calSelectedDate)), "Clique em um dia do calendário para ver ou planejar tarefas."],
    finance: ["Suas finanças", "Finanças", "Controle seus gastos e acompanhe seus aportes."],
    studies: ["Seus estudos", "Estudos", "Assuntos e julgados, cada um com etapas e revisões até a prova."],
    beauty: ["Seus cuidados", "Beleza", "Rotina de skin care, armário de produtos e perfumes."],
    vault: ["Seu cofre", "Senhas", "Cifradas no seu aparelho: só a senha mestra abre."]
  };

  const [title, listTitle, subtitle] = labels[currentView] || labels.today;
  $("#pageTitle").textContent = title;
  const art = $("#areaArt");
  if (art) {
    const key = { today: "hoje", week: "proximos", calendar: "calendario", finance: "financas", studies: "estudos", beauty: "beleza", vault: "senhas" }[currentView] || "painel";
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
    const todaySt = studiesState.tasks.filter((t) => t.date === today());
    const plannedSt = todaySt.filter((t) => !t.done);
    const doneSt = todaySt.filter((t) => t.done);
    const todayReviews = reviewsForDay(today());
    const doneReviews = todayReviews.filter((e) => e.review.done).length;
    total = planned.length + completedToday.length + plannedSt.length + todayReviews.length;
    completedCount = completedToday.length + doneSt.length + doneReviews;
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
    const dayReviews = reviewsForDay(calSelectedDate);
    total = dayTasks.length + dayReviews.length;
    completedCount = dayDone + dayReviews.filter((e) => e.review.done).length;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = total ? `Progresso do dia selecionado: ${completedCount}/${total} ${dayReviews.length ? "itens" : "tarefas"}.` : "Nenhuma tarefa agendada para este dia.";
  } else {
    const pendingAll = tasks.filter((t) => !t.done);
    const doneAll = tasks.filter((t) => t.done);
    const allSt = studiesState.tasks;
    total = pendingAll.length + doneAll.length + allSt.length;
    completedCount = doneAll.length + allSt.filter((t) => t.done).length;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = "Visão geral de todas as suas tarefas e projetos.";
  }

  $("#plannedToday").textContent = total;
  $("#completedToday").textContent = completedCount;
  $("#progressPercent").textContent = percent + "%";
  $("#progressRing").style.setProperty("--progress", percent);
  $("#encouragement").textContent = encouragementText;

const todayStudies = studiesState.tasks.filter((t) => !t.done && t.date === today()).length;
  const weekEnd = inDays(6);
  const weekStudies = studiesState.tasks.filter((t) => !t.done && t.date && t.date >= today() && t.date <= weekEnd).length;
  const allStudies = studiesState.tasks.filter((t) => !t.done).length;
  const todayReviewsPending = reviewEntries((r) => !r.done && r.dueDate <= today()).length;
  const weekReviewsPending = reviewEntries((r) => !r.done && r.dueDate <= weekEnd).length;
  if ($("#todayCount")) $("#todayCount").textContent = tasks.filter(isTodayTask).length + todayStudies + todayReviewsPending;
  if ($("#allCount")) $("#allCount").textContent = tasks.filter((t) => !t.done).length + allStudies + todayReviewsPending;
  if ($("#weekCount")) $("#weekCount").textContent = tasks.filter(isThisWeekTask).length + weekStudies + weekReviewsPending;
  if ($("#calendarCount")) $("#calendarCount").textContent = tasks.filter((t) => !t.done && t.date).length + studiesState.tasks.filter((t) => !t.done && t.date).length + reviewEntries((r) => !r.done).length;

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

function studiesForView() {
  const now = today();
  const endOfWeek = inDays(6);
  if (currentView === "today") {
    // As concluídas hoje continuam na lista (riscadas, no fim) para dar
    // para desmarcar.
    return studiesState.tasks
      .filter((t) => t.date === now || (t.done && studyDoneOn(t) === now))
      .sort((a, b) => (Number(a.done) - Number(b.done)) || ((a.createdAt || 0) - (b.createdAt || 0)));
  }
  if (currentView === "all") {
    return studiesState.tasks
      .slice()
      .sort((a, b) => (Number(a.done) - Number(b.done)) || ((a.createdAt || 0) - (b.createdAt || 0)));
  }
  if (currentView === "week") {
    return studiesState.tasks
      .filter((t) => !t.done && t.date && t.date >= now && t.date <= endOfWeek)
      .sort((a, b) => a.date.localeCompare(b.date) || ((a.createdAt || 0) - (b.createdAt || 0)));
  }
  return studiesState.tasks.filter((t) => t.date === calSelectedDate);
}

function studiesBlockTitle() {
  if (currentView === "today") return "Estudos de hoje";
  if (currentView === "all") return "Estudos — visão geral";
  if (currentView === "week") return "Estudos da semana";
  return "Estudos do dia";
}

// `skip`: assuntos que não entram (já aparecem no cronograma de hoje).
function renderStudiesList(container, { skip = null } = {}) {
  if (!container) return;
  const studies = studiesForView().filter((t) => !skip || !skip.has(t.id));
  if (!studies.length) return;

  const section = document.createElement("div");
  section.className = "day-studies-block";
  const head = document.createElement("div");
  head.className = "day-studies-head";
  head.innerHTML = `<span class="studies-r sm">r</span> <strong>${studiesBlockTitle()}</strong>`;
  section.appendChild(head);

  const tagIndex = editalTagIndex();
  studies.forEach((t) => {
    const item = document.createElement("div");
    item.className = "task-item study-task" + (t.done ? " done" : "");

    const top = document.createElement("div");
    top.className = "study-task-top";
    const check = document.createElement("button");
    check.className = "check-button";
    check.innerHTML = t.done ? "✓" : "";
    check.setAttribute("aria-label", t.done ? "Desmarcar tarefa de estudo" : "Concluir tarefa de estudo");
    check.addEventListener("click", () => onStudyTaskCheck(t));
    const titleWrap = document.createElement("div");
    titleWrap.className = "study-task-title-wrap";
    const title = document.createElement("h4");
    title.className = "task-name";
    title.textContent = t.title;
    titleWrap.appendChild(title);
    if (t.subject) {
      const subB = document.createElement("span");
      subB.className = "study-subject-badge";
      subB.textContent = "r " + studiesSubjectName(t.subject);
      titleWrap.appendChild(subB);
    }
    titleWrap.insertAdjacentHTML("beforeend", editalTagsHtml(tagIndex, t.title) + studyAccuracyChip(t));
    const more = document.createElement("button");
    more.className = "more-button";
    more.textContent = "⋯";
    more.addEventListener("click", () => openStudiesModal(t));
    top.appendChild(check);
    top.appendChild(titleWrap);
    top.appendChild(more);
    item.appendChild(top);
    item.insertAdjacentHTML("beforeend", studyTrailHtml(studyTrail(t, studyTaskReviewTopic(t))));

    const stagesWrap = document.createElement("div");
    stagesWrap.className = "study-stages-view";
    // Na tela Hoje em blocos, itens já marcados num bloco (ou em outro dia)
    // saem daqui; os que ficam dá para arrastar para um bloco.
    const routine = routineUsesLayout();
    const away = { blocks: 0, days: 0 };
    STUDY_STAGE_KEYS.forEach((k) => {
      const all = t.stages[k] || [];
      const items = all.filter((it) => {
        if (!routine) return true;
        if (it.date && it.date !== t.date) { away.days++; return false; }
        if (studyPieceSlotOk(it.slot, it.date || t.date)) { away.blocks++; return false; }
        return true;
      });
      if (!items.length) return;
      const block = document.createElement("div");
      block.className = "study-stage-view-block";
      const headLbl = document.createElement("div");
      headLbl.className = "study-stage-view-head";
      headLbl.innerHTML = `<span class="study-stage-view-label">${studyStageIcon(k)} ${studyStageTitle(k)} <small>(${studyStageProgress(t, k)})</small></span>`;
      block.appendChild(headLbl);
      items.forEach((it) => {
        const row = document.createElement("label");
        row.className = "study-stage-item-row";
        if (routine) {
          row.draggable = true;
          row.dataset.piece = `i|${t.id}|${k}|${all.indexOf(it)}`;
        }
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = it.done;
        cb.addEventListener("change", () => {
          it.done = cb.checked;
          onStudyStageItemChanged(t);
        });
        const txt = document.createElement("span");
        txt.textContent = it.text;
        txt.classList.toggle("struck", it.done);
        row.appendChild(cb);
        row.appendChild(txt);
        block.appendChild(row);
      });
      stagesWrap.appendChild(block);
    });
    item.appendChild(stagesWrap);
    // Desmembrar: cada item pendente que ainda está no cartão vira um pedaço
    // separado dentro do bloco Trabalho (só nos dias que têm esse bloco).
    const loose = routine ? studyTaskLooseItems(t) : [];
    if (loose.length && studyPieceSlotOk("trabalho", t.date)) {
      const split = document.createElement("button");
      split.type = "button";
      split.className = "sp-split";
      split.textContent = `⚖ Desmembrar no Trabalho (${loose.length})`;
      split.title = "Coloca cada item pendente como uma atividade separada no bloco Trabalho";
      split.addEventListener("click", () => splitStudyTaskIntoSlot(t, "trabalho"));
      item.appendChild(split);
    }
    if (away.blocks || away.days) {
      const note = [away.blocks ? plural(away.blocks, "item já está num bloco", "itens já estão nos blocos") : "", away.days ? plural(away.days, "item foi para outro dia", "itens foram para outros dias") : ""].filter(Boolean).join(" · ");
      item.insertAdjacentHTML("beforeend", `<p class="sp-away">📌 ${escapeHtml(note)}</p>`);
    }
    section.appendChild(item);
  });

  container.appendChild(section);
}

// Revisões espaçadas no planejamento: entram sozinhas em Hoje, Meu painel,
// Esta semana e no dia do Calendário, sem precisar abrir Estudos.
function reviewEntries(filter) {
  const out = [];
  studiesState.reviewTopics.forEach((topic) => topic.reviews.forEach((review, stageIndex) => {
    if (review.dueDate && filter(review)) out.push({ topic, review, stageIndex });
  }));
  return out.sort((a, b) => (Number(a.review.done) - Number(b.review.done)) || a.review.dueDate.localeCompare(b.review.dueDate));
}

function reviewDoneOn(review, iso) {
  return Boolean(review.done && review.completedAt) && toIsoDate(new Date(review.completedAt)) === iso;
}

// Hoje carrega as atrasadas junto (e as feitas hoje, marcadas, para o dia não
// "perder" o que já foi revisado).
function reviewsForDay(iso) {
  const now = today();
  if (iso !== now) return reviewEntries((r) => r.dueDate === iso);
  return reviewEntries((r) => (!r.done && r.dueDate <= now) || reviewDoneOn(r, now));
}

function reviewsForView() {
  if (currentView === "today" || currentView === "all") return reviewsForDay(today());
  if (currentView === "calendar") return reviewsForDay(calSelectedDate);
  if (currentView === "week") {
    const end = inDays(6);
    return reviewEntries((r) => !r.done && r.dueDate <= end);
  }
  return [];
}

function reviewDueLabel(review) {
  const now = today();
  if (review.done) return "revisada";
  if (review.dueDate < now) return "atrasada desde " + formatDate(review.dueDate);
  if (review.dueDate === now) return "hoje";
  return formatDate(review.dueDate);
}

function renderReviewsList(container) {
  const routine = routineUsesLayout();
  // Na tela Hoje em blocos, as revisões marcadas num bloco aparecem lá.
  const entries = reviewsForView().filter(({ review }) => !routine || !studyPieceSlotOk(review.slot, today()));
  if (!container || !entries.length) return;
  const section = document.createElement("div");
  section.className = "day-studies-block day-reviews-block";
  const head = document.createElement("div");
  head.className = "day-studies-head";
  const title = currentView === "week" ? "Revisões da semana"
    : currentView === "calendar" && calSelectedDate !== today() ? "Revisões do dia" : "Revisões de hoje";
  head.innerHTML = `<span aria-hidden="true">🔁</span> <strong>${title}</strong>`;
  const allBtn = document.createElement("button");
  allBtn.type = "button";
  allBtn.className = "day-reviews-link";
  allBtn.textContent = "Ver todas";
  allBtn.addEventListener("click", () => openDeepLink("revisoes"));
  head.appendChild(allBtn);
  section.appendChild(head);

  entries.forEach(({ topic, review, stageIndex }) => {
    const item = document.createElement("div");
    item.className = "task-item review-plan-item" + (review.done ? " done" : "") + (!review.done && review.dueDate < today() ? " is-overdue" : "");
    if (routine) {
      item.draggable = true;
      item.dataset.piece = `r|${topic.id}|${stageIndex}`;
    }
    const check = document.createElement("button");
    check.type = "button";
    check.className = "check-button";
    check.setAttribute("aria-label", review.done ? "Reabrir revisão" : "Concluir revisão");
    check.addEventListener("click", () => {
      if (!review.done) { openCompleteReviewModal(topic.id, stageIndex); return; }
      review.done = false;
      review.completedAt = null;
      saveStudies();
      render();
    });
    const main = document.createElement("div");
    main.className = "task-main";
    const name = document.createElement("h3");
    name.className = "task-name";
    name.textContent = topic.title;
    const meta = document.createElement("div");
    meta.className = "task-meta";
    meta.textContent = [topic.subject, `${review.stage} (${review.dayOffset}d)`, reviewDueLabel(review)].filter(Boolean).join(" · ");
    main.appendChild(name);
    main.appendChild(meta);
    item.appendChild(check);
    item.appendChild(main);
    section.appendChild(item);
  });

  container.appendChild(section);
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
  const studyTasksOnDay = studiesState.tasks.filter((t) => t.date === isoString);
  const pendingStudyOnDay = studyTasksOnDay.filter((t) => !t.done).length;
  const doneStudyOnDay = studyTasksOnDay.filter((t) => t.done).length;

  let tasksMarkup = "";
  const googleEventsOnDay = gcalEventsOn(isoString).length;
  if (pendingTasksOnDay.length > 0) {
    tasksMarkup = `<span class="cal-tasks-count">${pendingTasksOnDay.length}</span>`;
  } else if (doneTasksOnDay.length > 0) {
    tasksMarkup = `<span class="cal-tasks-dot" style="background: #5eb385;" title="Concluídas"></span>`;
  }
  if (pendingStudyOnDay > 0) {
    tasksMarkup += `<span class="cal-studies-count" title="Tarefas de estudo pendentes">r ${pendingStudyOnDay}</span>`;
  } else if (doneStudyOnDay > 0) {
    tasksMarkup += `<span class="cal-studies-dot study" title="Estudos concluídos"></span>`;
  }
  const reviewsOnDay = reviewEntries((r) => r.dueDate === isoString);
  const pendingReviewsOnDay = reviewsOnDay.filter((e) => !e.review.done).length;
  if (pendingReviewsOnDay > 0) {
    tasksMarkup += `<span class="cal-reviews-count${isoString < today() ? " overdue" : ""}" title="Revisões pendentes">🔁 ${pendingReviewsOnDay}</span>`;
  } else if (reviewsOnDay.length > 0) {
    tasksMarkup += `<span class="cal-reviews-dot" title="Revisões feitas"></span>`;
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
  const hasStudies = ["today", "all", "week", "calendar"].includes(currentView) && (studiesForView().length > 0 || reviewsForView().length > 0 || (currentView === "today" && Boolean(scheduleTodayState())));
  $("#emptyState").classList.toggle("hidden", list.length > 0 || hasStudies || hasOverdue);

  list.forEach((task) => container.append(buildTaskNode(task)));

  if (currentView === "today" || currentView === "all" || currentView === "week" || currentView === "calendar") {
    const inSchedule = currentView === "today" ? scheduleTodayTaskIds() : null;
    if (inSchedule) container.insertAdjacentHTML("beforeend", scheduleRoutineHtml());
    renderStudiesList(container, { skip: inSchedule });
    renderReviewsList(container);
  }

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
    .concat(buildBeautyPushReminders(new Date()), buildStudiesPushReminders(new Date()), buildFinancePushReminders(new Date()), buildMorningSummaryReminders(new Date()), buildWeeklyReviewReminders(new Date()), buildExamReminders(new Date()))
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

function pendingReviewsOn(iso) {
  let count = 0;
  studiesState.reviewTopics.forEach((topic) => topic.reviews.forEach((r) => { if (!r.done && r.dueDate === iso) count++; }));
  return count;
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
    const reviews = pendingReviewsOn(iso) + (i === 0 ? studiesState.reviewTopics.reduce((n, topic) => n + topic.reviews.filter((r) => !r.done && r.dueDate && r.dueDate < iso).length, 0) : 0);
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
// Uma busca só para o app inteiro: tarefas, atividades de estudo (assuntos e
// julgados, pela tese também), notas de estudo, provas, gastos de todos os
// meses e Beleza (produtos, perfumes, compras). Abre pelo 🔍 do topo, por "/"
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

  add("Estudos", studiesState.tasks.filter((t) => studyTaskMatches(t, query)).map((t) => {
    const trail = studyTrail(t, studyTaskReviewTopic(t));
    return {
      title: (t.kind === "juris" ? "⚖️ " : "📘 ") + t.title,
      sub: [studiesSubjectName(t.subject) || "Sem matéria", studyTrailLabel(trail)].join(" · "),
      open: () => { currentView = "studies"; render(); setStudiesTab("activities"); openStudiesModal(t); }
    };
  }));

  add("Notas e provas", [
    ...studiesState.notes.filter((n) => globalSearchMatches(query, [n.text])).map((n) => ({
      title: n.text.slice(0, 90) + (n.text.length > 90 ? "…" : ""),
      sub: "Nota solta · " + (n.subject ? studiesSubjectName(n.subject) : "Geral"),
      open: () => { currentView = "studies"; render(); setStudiesTab("notebook", "notes"); }
    })),
    ...studyLibState.exams.filter((e) => globalSearchMatches(query, [e.name, e.board, e.notes])).map((e) => ({
      title: e.name,
      sub: ["Prova", e.board, e.date ? formatDate(e.date) : ""].filter(Boolean).join(" · "),
      open: () => { currentView = "studies"; render(); setStudiesTab("exams", "exams"); }
    }))
  ]);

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
// o que ficou pendente hoje (e o que já estava atrasado): tarefas, assuntos de
// estudo marcados para hoje e revisões. Cada item vai, num toque, para amanhã,
// para outro dia ou para "sem data"; tarefa repetida pode "pular" para a
// próxima vez. Em cima, o que foi feito hoje.
const CLOSE_DAY_HOUR = 18;

// Tudo o que está pendente até hoje, já agrupado: um assunto de estudo vira
// uma linha só, mesmo com vários itens marcados para hoje.
function closeDayItems() {
  const now = today();
  const items = [];
  tasks.filter((t) => !t.done && ((t.date && t.date <= now) || (!t.date && t.bucket === "Hoje")))
    .sort((a, b) => (a.date || now).localeCompare(b.date || now) || (a.time || "").localeCompare(b.time || ""))
    .forEach((t) => items.push({ kind: "task", id: t.id, title: t.title, late: Boolean(t.date && t.date < now), repeat: ["daily", "weekly", "monthly"].includes(t.repeat), sub: [t.date && t.date < now ? "atrasada desde " + formatDate(t.date) : "", t.time, t.bucket && !["Hoje", "Caixa de entrada"].includes(t.bucket) ? t.bucket : ""].filter(Boolean).join(" · ") }));
  const byTask = new Map();
  studyPieces().forEach((p) => {
    if (p.done || p.date > now) return;
    if (p.kind === "review") {
      items.push({ kind: "review", id: `${p.topic.id}|${p.stageIndex}`, title: p.title, late: p.overdue, sub: p.overdue ? "revisão atrasada desde " + formatDate(p.review.dueDate) : "revisão de hoje" });
      return;
    }
    const entry = byTask.get(p.task.id) || { kind: "study", id: p.task.id, title: p.task.title, late: false, count: 0 };
    entry.count++;
    entry.late = entry.late || p.date < now;
    byTask.set(p.task.id, entry);
  });
  byTask.forEach((e) => items.push({ ...e, sub: `estudo · ${plural(e.count, "item pendente", "itens pendentes")}${e.late ? " · atrasado" : ""}` }));
  return items;
}

function closeDayDoneToday() {
  const now = today();
  const isToday = (ms) => ms && toIsoDate(new Date(ms)) === now;
  const doneTasks = tasks.filter((t) => t.done && isToday(t.completedAt)).length;
  let reviews = 0;
  studiesState.reviewTopics.forEach((topic) => topic.reviews.forEach((r) => { if (reviewDoneOn(r, now)) reviews++; }));
  return { doneTasks, reviews };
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
      <div class="cd-what"><b>${it.kind === "task" ? "" : it.kind === "review" ? "🔁 " : "📚 "}${escapeHtml(it.title)}</b>${it.sub ? `<small>${escapeHtml(it.sub)}</small>` : ""}</div>
      <div class="cd-actions">
        ${it.kind === "task" ? `<button type="button" class="hj-btn" data-cd="done" title="Marcar como feita">✓ Feita</button>` : ""}
        <button type="button" class="hj-btn primary" data-cd="tomorrow">Amanhã</button>
        <label class="cd-date" title="Outro dia"><span>📅</span><input type="date" data-cd-date min="${tomorrow}" aria-label="Outro dia para ${escapeHtml(it.title)}" /></label>
        ${it.kind === "task" && it.repeat ? `<button type="button" class="hj-btn" data-cd="skip">Pular</button>` : ""}
        ${it.kind !== "review" ? `<button type="button" class="hj-btn" data-cd="nodate">Sem data</button>` : ""}
      </div>
    </li>`).join("")}</ul>` : "";
  backdrop.querySelector("[data-cd-all]").classList.toggle("hidden", !items.length);
}

// Muda o dia de um item sem salvar nem redesenhar (closeDayAct e "Tudo para
// amanhã" salvam uma vez no fim).
function closeDaySetDate(kind, id, iso) {
  if (kind === "task") {
    const t = tasks.find((x) => x.id === id);
    if (!t) return false;
    t.date = iso;
    t.slot = "";
    t.routineOrder = undefined;
    if (WEEK_PLAN_TIME_BUCKETS.includes(t.bucket)) t.bucket = iso ? "Esta Semana" : "Caixa de entrada";
    return true;
  }
  if (kind === "study") {
    const t = studiesState.tasks.find((x) => x.id === id);
    if (!t) return false;
    t.date = iso;
    // Itens com dia próprio até hoje acompanham o assunto.
    STUDY_STAGE_KEYS.forEach((k) => (t.stages[k] || []).forEach((item) => {
      if (!item.done && item.date && item.date <= today()) { delete item.date; delete item.slot; }
    }));
    return true;
  }
  const [topicId, idx] = id.split("|");
  const topic = studiesState.reviewTopics.find((x) => x.id === topicId);
  const review = topic && topic.reviews[Number(idx)];
  if (!review || !iso) return false;
  review.dueDate = iso;
  delete review.slot;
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
    if (kind === "task") save(); else saveStudies();
  }
  render();
  renderCalendar();
  renderCloseDay();
}

function closeDayMoveAll() {
  const tomorrow = addDaysIso(today(), 1);
  const items = closeDayItems();
  let tasksChanged = false, studiesChanged = false;
  items.forEach((it) => {
    if (closeDaySetDate(it.kind, it.id, tomorrow)) {
      if (it.kind === "task") tasksChanged = true; else studiesChanged = true;
    }
  });
  if (tasksChanged) save();
  if (studiesChanged) saveStudies();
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


  (studiesState.studyPlans || []).forEach((plan) => {
    const status = studyPlanStatus(plan);
    const exam = studyLibState.exams.find((e) => e.id === plan.examId);
    if (!exam || (!status.todayTasks.length && !status.behind)) return;
    const names = status.todayTasks.slice(0, 2).map((t) => t.title).join(" · ") + (status.todayTasks.length > 2 ? ` e mais ${status.todayTasks.length - 2}` : "");
    items.push({
      icon: "📚",
      kind: "study",
      text: (names ? "Estudar: " + names : exam.name) + (status.behind ? ` (${plural(status.behind, "atrasado", "atrasados")})` : ""),
      alert: status.behind > 0,
      action: { label: "Estudar", yd: "study" }
    });
  });

  const dueToday = pendingReviewsOn(iso);
  const overdue = studiesState.reviewTopics.reduce((n, topic) => n + topic.reviews.filter((r) => !r.done && r.dueDate && r.dueDate < iso).length, 0);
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
  if (routineUsesLayout()) items = items.filter((i) => !["routine", "perfume", "study", "reviews"].includes(i.kind));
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
        openDeepLink("revisoes");
        return;
      case "study":
        currentView = "studies";
        render();
        setStudiesTab("activities");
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

  if (target === "provas") { currentView = "studies"; studiesTab = "exams"; render(); return; }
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
    if (target === "revisoes") studiesTab = "today";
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
const SYNCED_DOC_IDS = [1, 2, 4, 5, 6, 7, 10];
const reconcilingDocs = new Set();
const syncErrors = new Map();
const syncSuccessAt = new Map();
const SYNC_DOC_LABELS = { 1: "Tarefas e listas", 2: "Finanças", 4: "Estudos", 5: "Beleza", 6: "Jurisprudência e provas", 7: "Senhas (cifradas)", 10: "Biblioteca de estudos" };

function docHydrated(id) {
  return ({ 1: stateHydrated, 2: financeHydrated, 4: studiesHydrated, 5: beautyHydrated, 6: studyLibHydrated, 7: vaultHydrated, 10: bibHydrated })[Number(id)] === true;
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
  if (id === STUDIES_ROW_ID) return clone(studiesState);
  if (id === BEAUTY_ROW_ID) return clone(beautyState);
  if (id === STUDY_LIB_ROW_ID) return clone(studyLibState);
  if (id === BIB_ROW_ID) return clone(bibState);
  if (id === VAULT_ROW_ID) return vaultState ? clone(vaultState) : null;
  return null;
}
function applyDocLocally(id, data, options) {
  if (id === STATE_ROW_ID) applyRemoteState(data);
  else if (id === FINANCE_ROW_ID) applyFinanceRemote(data, options);
  else if (id === STUDIES_ROW_ID) applyStudiesRemote(data);
  else if (id === BEAUTY_ROW_ID) applyBeautyRemote(data);
  else if (id === STUDY_LIB_ROW_ID) applyStudyLibRemote(data);
  else if (id === BIB_ROW_ID) applyBibRemote(data);
  else if (id === VAULT_ROW_ID) applyVaultRemote(data);
}
function markDocHydrated(id) {
  if (id === STATE_ROW_ID) stateHydrated = true;
  else if (id === FINANCE_ROW_ID) financeHydrated = true;
  else if (id === STUDIES_ROW_ID) studiesHydrated = true;
  else if (id === BEAUTY_ROW_ID) beautyHydrated = true;
  else if (id === STUDY_LIB_ROW_ID) studyLibHydrated = true;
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
  { id: STUDIES_ROW_ID, label: "Estudos" },
  { id: BEAUTY_ROW_ID, label: "Beleza" },
  { id: STUDY_LIB_ROW_ID, label: "Jurisprudência e provas" },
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
      [STUDIES_ROW_ID]: applyStudiesRemote,
      [BEAUTY_ROW_ID]: applyBeautyRemote,
      [STUDY_LIB_ROW_ID]: applyStudyLibRemote,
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
  const unStu = listenToStudies();
  if (unStu) unsubscribeFirestore.push(unStu);
  const unBeauty = listenToBeauty();
  if (unBeauty) unsubscribeFirestore.push(unBeauty);
  const unStudyLib = listenToStudyLib();
  if (unStudyLib) unsubscribeFirestore.push(unStudyLib);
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
    STUDIES_STORAGE_KEY, STUDY_LIB_STORAGE_KEY, BIB_STORAGE_KEY, BEAUTY_STORAGE_KEY];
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
  studiesState = defaultStudiesState();
  beautyState = defaultBeautyState();
  studyLibState = defaultStudyLibState();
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
    studiesState = defaultStudiesState();
      beautyState = defaultBeautyState();
    studyLibState = defaultStudyLibState();
    localStorage.removeItem(STUDY_LIB_STORAGE_KEY);
    bibState = bibEmpty();
    localStorage.removeItem(BIB_STORAGE_KEY);
    userPreferences = normalizePreferences(null);
    localStorage.removeItem(PREFERENCES_STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(BUCKETS_STORAGE_KEY);
    localStorage.removeItem(FINANCE_STORAGE_KEY);
    localStorage.removeItem(STUDIES_STORAGE_KEY);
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
    { id: STUDIES_ROW_ID, data: studiesState },
    { id: BEAUTY_ROW_ID, data: beautyState },
    { id: STUDY_LIB_ROW_ID, data: studyLibState },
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
initStudyPlan();
initStudySchedule();
initStudiesByExam();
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
updateReviewTabBadge();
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
