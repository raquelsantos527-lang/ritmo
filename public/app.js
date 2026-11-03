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
const toIsoDate = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).toISOString().slice(0, 10);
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
    monthPortrait: p.monthPortrait !== false,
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

// Retratos de meses encerrados ("AAAA-MM" → números do mês), guardados no
// documento das tarefas para continuarem valendo mesmo se tarefas forem apagadas.
const PORTRAITS_STORAGE_KEY = "ritmo-portraits-v1";
function normalizePortraits(raw) {
  const out = {};
  Object.entries(raw && typeof raw === "object" ? raw : {}).forEach(([key, value]) => {
    if (/^\d{4}-\d{2}$/.test(key) && value && typeof value === "object") out[key] = value;
  });
  return out;
}
let monthPortraits = (() => {
  try { return normalizePortraits(JSON.parse(localStorage.getItem(PORTRAITS_STORAGE_KEY) || "null")); }
  catch { return {}; }
})();

let fsDb = null;
let fbAuth = null;
let authUser = null;
let authMode = "login";
const ADMIN_EMAILS = new Set(["raquelsantos527@gmail.com"]);
const AUTH_LOCAL_UID_KEY = "ritmo-active-user-v1";
const LEGACY_STATE_KEY = "ritmo-legacy-local-backup-v1";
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
let vaultHydrated = false;

// Documento de marcadores da conta (não guarda dados do usuário, só sinalizações
// como "a limpeza inicial desta conta já foi feita"). Fica na nuvem para valer
// para a conta inteira, e não por navegador.
const ACCOUNT_FLAGS_ROW_ID = 9;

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

function isTypingNow() {
  const active = document.activeElement;
  return Boolean(active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName));
}

function retryRemoteApplyLater(key, apply) {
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

// ===== Saúde (removida) =====
// A tela saiu antes da v69 e o código em set/2026. O documento 3 continua na
// nuvem, intacto, e segue nos backups diários; o app só não lê nem grava mais.
const HEALTH_ROW_ID = 3;
try { localStorage.removeItem("ritmo-health-v1"); } catch {}
// ===== Treinos (removido) =====
// Mesmo caminho da Saúde: o documento 8 fica na nuvem, intacto, e segue nos
// backups diários como arquivado; só a cópia local de cada conta é apagada.
const WORKOUT_ROW_ID = 8;
try {
  Object.keys(localStorage).filter((k) => k.startsWith("ritmo-workouts-v1:")).forEach((k) => localStorage.removeItem(k));
} catch {}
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
  if (currentView === "studies" && (studiesTab === "juris" || studiesTab === "exams" || studiesTab === "subjects")) {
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
    pomodoro: {
      mode: "work",
      remaining: 25 * 60,
      running: false
    },
    pomodoroLog: [],
    notes: [],
    editalAnalysis: null,
    editalHistory: [],
    editalActiveId: "",
    reviewTopics: [],
    studyPlans: [],
    reviewReminderTime: "08:00"
  };
}

const STUDY_STAGE_KEYS = ["conhecimento", "reconhecimento", "solidificacao"];

// Itens com que todo assunto novo nasce (campo rápido, edital e plano).
function defaultStudyStages() {
  return {
    conhecimento: [{ text: "Assistir videoaula / leitura", done: false }],
    reconhecimento: [{ text: "Fazer resumo ou flashcards", done: false }],
    solidificacao: [{ text: "Resolver questões", done: false }]
  };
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

function normalizeStageItems(arr) {
  return (Array.isArray(arr) ? arr : [])
    .map((it) => ({ text: String((it && it.text) || ""), done: Boolean(it && it.done), ...studyPieceWhen(it) }))
    .filter((it) => it.text);
}

function normalizeStudies(raw) {
  return {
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
    pomodoro: {
      mode: (raw.pomodoro && raw.pomodoro.mode) === "short" ? "short" : "work",
      remaining: Number((raw.pomodoro && raw.pomodoro.remaining) || (raw.pomodoro && raw.pomodoro.mode === "short" ? 5 * 60 : 25 * 60)),
      running: Boolean(raw.pomodoro && raw.pomodoro.running)
    },
    pomodoroLog: (Array.isArray(raw.pomodoroLog) ? raw.pomodoroLog : []).map((p) => ({
      date: String((p && p.date) || ""),
      minutes: Number((p && p.minutes) || 0)
    })).filter((p) => p.date && p.minutes > 0),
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
      createdAt: Number((p && p.createdAt) || Date.now())
    })).filter((p) => p.examId),
    // Horário do aviso diário das revisões ("" = desligado). Contas antigas,
    // sem o campo, começam com 08:00.
    reviewReminderTime: raw.reviewReminderTime === undefined ? "08:00"
      : (/^\d{2}:\d{2}$/.test(String(raw.reviewReminderTime)) ? String(raw.reviewReminderTime) : "")
  };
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
    customIntervals: Array.isArray(t && t.customIntervals) ? t.customIntervals : [1, 7, 15, 30, 60],
    reviews: Array.isArray(t && t.reviews) ? t.reviews.map((r, i) => ({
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
      added: Boolean(t && t.added)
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

function pullStudiesFromCloud() {
  if (!fsDb) return;
  fsPullForApply(STUDIES_ROW_ID).then((data) => {
    if (data) applyStudiesRemote(data);
    studiesHydrated = true;
  }).catch((error) => console.warn("Studies pull error:", error));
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

/* ============================= DESAFIOS ============================= */
// Períodos com foco especial numa área da vida (ou no aprimoramento pessoal
// como um todo): cada desafio tem início e fim, hábitos para cumprir nos dias
// escolhidos da semana, metas opcionais para o período, o "porquê" e um diário.
// Fica no documento das tarefas (STATE_ROW_ID), no campo `challenges`: sincroniza,
// entra no merge offline e no backup diário junto com as tarefas.
const CHALLENGES_STORAGE_KEY = "ritmo-challenges-v1";
const CHALLENGE_AREAS = [
  { key: "geral", icon: "✨", label: "Aprimoramento pessoal", color: "#7c5cd6" },
  { key: "saude", icon: "💪", label: "Saúde e corpo", color: "#d0602a" },
  { key: "mente", icon: "🧠", label: "Mente e emoções", color: "#4f7cc9" },
  { key: "estudos", icon: "📚", label: "Estudos e carreira", color: "#2f8f83" },
  { key: "financas", icon: "💰", label: "Finanças", color: "#059669" },
  { key: "relacoes", icon: "💞", label: "Relacionamentos", color: "#db2777" },
  { key: "casa", icon: "🏠", label: "Casa e organização", color: "#a16207" },
  { key: "autocuidado", icon: "🌸", label: "Autocuidado", color: "#c2417a" },
  { key: "espiritual", icon: "🕊️", label: "Espiritualidade", color: "#6b7fa8" },
  { key: "criatividade", icon: "🎨", label: "Criatividade e lazer", color: "#c05621" }
];
const CHALLENGE_LENGTHS = [7, 14, 21, 30, 66, 90];
const CHALLENGE_MAX_DAYS = 366;
const CHALLENGE_TEMPLATES = [
  { title: "66 dias: nova versão de mim", area: "geral", days: 66, habits: ["Acordar no horário combinado", "Ler 10 páginas", "Mexer o corpo por 20 min", "Anotar 3 gratidões"], why: "Construir hábitos que fiquem depois do desafio." },
  { title: "30 dias de movimento", area: "saude", days: 30, habits: [{ title: "Treinar ou caminhar 30 min", freq: "weekly", times: 4 }, "Beber 2 L de água"] },
  { title: "21 dias de leitura", area: "mente", days: 21, habits: ["Ler 15 páginas"] },
  { title: "7 dias de detox digital", area: "mente", days: 7, habits: ["Sem celular na primeira hora do dia", "Telas desligadas 1 h antes de dormir"] },
  { title: "30 dias sem compras por impulso", area: "financas", days: 30, habits: ["Não comprar nada fora da lista", "Anotar todos os gastos do dia"], goals: ["Guardar o que sobrar no fim do mês"] },
  { title: "21 dias de estudo diário", area: "estudos", days: 21, weekdays: [1, 2, 3, 4, 5], habits: ["Estudar 1 h com foco", "Revisar o conteúdo do dia anterior"] },
  { title: "14 dias de presença", area: "relacoes", days: 14, habits: ["Mandar mensagem para alguém querido", "Uma refeição sem celular"] },
  { title: "30 dias de casa em ordem", area: "casa", days: 30, habits: ["Louça zerada antes de dormir", { title: "Faxina de 1 h", freq: "weekly", times: 1 }, { title: "Arrumar por 15 min", freq: "weekdays", days: [1, 2, 3, 4, 5] }] },
  { title: "21 dias de autocuidado", area: "autocuidado", days: 21, habits: ["Rotina de skin care completa", "Dormir antes das 23 h"] }
];
const CHALLENGE_WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
// Com que frequência cada hábito vale: todo dia do desafio, só em certos dias
// da semana, ou um número de vezes por semana (sem dia marcado — "3x na semana").
const CHALLENGE_FREQS = ["daily", "weekdays", "weekly"];

function normalizeChallenges(raw) {
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const isIso = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
  const areaKeys = CHALLENGE_AREAS.map((a) => a.key);
  return (Array.isArray(raw) ? raw : []).map((c) => {
    if (!c || typeof c !== "object") return null;
    const title = str(c.title, 80).trim();
    const start = isIso(c.start) ? String(c.start) : "";
    if (!title || !start) return null;
    let end = isIso(c.end) && String(c.end) >= start ? String(c.end) : start;
    const [y, m, d] = start.split("-").map(Number);
    const maxEnd = toIsoDate(new Date(y, m - 1, d + CHALLENGE_MAX_DAYS - 1));
    if (end > maxEnd) end = maxEnd;
    const weekdays = [...new Set((Array.isArray(c.weekdays) ? c.weekdays : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
    const activeWeekdays = weekdays.length ? weekdays : [0, 1, 2, 3, 4, 5, 6];
    const habits = (Array.isArray(c.habits) ? c.habits : []).map((h) => {
      const days = [...new Set((Array.isArray(h && h.days) ? h.days : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
      // Sem frequência (desafios criados antes dos hábitos semanais): todo dia.
      let freq = CHALLENGE_FREQS.includes(h && h.freq) ? h.freq : "daily";
      if (freq === "weekdays" && !days.length) freq = "daily";
      return {
        id: str(h && h.id, 80) || makeId(),
        title: str(h && h.title, 80).trim(),
        freq,
        days: freq === "weekdays" ? days : [],
        // Mais vezes do que os dias que o desafio tem na semana seria meta
        // impossível (ficaria sempre "atrasada").
        times: freq === "weekly" ? Math.max(1, Math.min(activeWeekdays.length, Math.round(Number(h && h.times) || 1))) : 0
      };
    }).filter((h) => h.title).slice(0, 12);
    const habitIds = new Set(habits.map((h) => h.id));
    const log = {};
    Object.entries(c.log && typeof c.log === "object" ? c.log : {}).forEach(([iso, marks]) => {
      if (!isIso(iso) || !marks || typeof marks !== "object") return;
      const day = {};
      Object.keys(marks).forEach((hid) => { if (habitIds.has(hid) && marks[hid]) day[hid] = true; });
      if (Object.keys(day).length) log[iso] = day;
    });
    const notes = {};
    Object.entries(c.notes && typeof c.notes === "object" ? c.notes : {}).forEach(([iso, text]) => {
      const clean = str(text, 1000).trim();
      if (isIso(iso) && clean) notes[iso] = clean;
    });
    return {
      id: str(c.id, 80) || makeId(),
      title,
      area: areaKeys.includes(c.area) ? c.area : "geral",
      why: str(c.why, 500).trim(),
      start,
      end,
      weekdays: activeWeekdays,
      habits,
      goals: (Array.isArray(c.goals) ? c.goals : [])
        .map((g) => ({ id: str(g && g.id, 80) || makeId(), title: str(g && g.title, 120).trim(), done: Boolean(g && g.done) }))
        .filter((g) => g.title).slice(0, 20),
      log,
      notes,
      reminder: /^\d{2}:\d{2}$/.test(String(c.reminder || "")) ? String(c.reminder) : "",
      reflection: str(c.reflection, 3000),
      endedAt: isIso(c.endedAt) ? String(c.endedAt) : "",
      createdAt: Number(c.createdAt) > 0 ? Number(c.createdAt) : Date.now()
    };
  }).filter(Boolean).slice(0, 200);
}
let challengeState = (() => {
  try { return normalizeChallenges(JSON.parse(localStorage.getItem(CHALLENGES_STORAGE_KEY) || "null")); }
  catch { return []; }
})();
let challengeOpenId = null;
let challengeSelectedDay = null;
let challengeEditingId = null;

function saveChallenges() {
  challengeState = normalizeChallenges(challengeState);
  try { localStorage.setItem(CHALLENGES_STORAGE_KEY, JSON.stringify(challengeState)); } catch (e) { console.warn("localStorage desafios:", e); }
  syncStateToCloud();
  syncPushRemindersSoon();
  updateChallengeNavCount();
}

// ---- Cálculos ----
function challengeArea(key) {
  return CHALLENGE_AREAS.find((a) => a.key === key) || CHALLENGE_AREAS[0];
}
function challengeAddDays(iso, amount) {
  const [y, m, d] = iso.split("-").map(Number);
  return toIsoDate(new Date(y, m - 1, d + amount));
}
function challengeDaysBetween(a, b) {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}
function challengeWeekday(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getDay();
}
// Encerrado antes do fim: o último dia passa a ser o do encerramento.
function challengeLastDay(c) {
  return c.endedAt && c.endedAt < c.end ? c.endedAt : c.end;
}
function challengeStatus(c, iso = today()) {
  if (c.start > iso) return "upcoming";
  if (challengeLastDay(c) < iso || (c.endedAt && c.endedAt <= iso)) return "finished";
  return "active";
}
function challengeDates(c) {
  const last = challengeLastDay(c);
  const out = [];
  for (let iso = c.start; iso <= last && out.length < CHALLENGE_MAX_DAYS; iso = challengeAddDays(iso, 1)) out.push(iso);
  return out;
}
// Dia dentro do período e que não é folga do desafio.
function challengeOnDay(c, iso) {
  return iso >= c.start && iso <= challengeLastDay(c) && c.weekdays.includes(challengeWeekday(iso));
}
// Hábitos que vencem NESTE dia (os semanais não vencem em dia nenhum: valem
// pela conta da semana).
function challengeHabitDueOn(c, h, iso) {
  if (!challengeOnDay(c, iso)) return false;
  if (h.freq === "weekly") return false;
  if (h.freq === "weekdays") return h.days.includes(challengeWeekday(iso));
  return true;
}
function challengeDueHabits(c, iso) {
  return c.habits.filter((h) => challengeHabitDueOn(c, h, iso));
}
function challengeWeeklyHabits(c) {
  return c.habits.filter((h) => h.freq === "weekly");
}
function challengeDoneCount(c, iso) {
  const marks = c.log[iso] || {};
  return challengeDueHabits(c, iso).filter((h) => marks[h.id]).length;
}
// "Dia cumprido" olha só o que vencia no dia (hábito semanal não estraga o dia).
function challengeDayPerfect(c, iso) {
  const due = challengeDueHabits(c, iso);
  return due.length > 0 && due.every((h) => (c.log[iso] || {})[h.id]);
}
// ---- Semana (segunda a domingo) ----
function challengeWeekStart(iso) {
  return challengeAddDays(iso, -((challengeWeekday(iso) + 6) % 7));
}
function challengeWeekDays(c, iso) {
  const start = challengeWeekStart(iso);
  const last = challengeLastDay(c);
  const out = [];
  for (let i = 0; i < 7; i++) {
    const d = challengeAddDays(start, i);
    if (d >= c.start && d <= last) out.push(d);
  }
  return out;
}
function challengeWeeklyDone(c, h, iso) {
  return challengeWeekDays(c, iso).filter((d) => (c.log[d] || {})[h.id]).length;
}
// Semana pela metade (a primeira e a última do desafio, ou com folgas): a meta
// cai na mesma proporção, nunca abaixo de 1.
function challengeWeeklyTarget(c, h, iso) {
  const days = challengeWeekDays(c, iso).filter((d) => c.weekdays.includes(challengeWeekday(d))).length;
  const full = c.weekdays.length || 7;
  if (!days) return 0;
  return Math.max(1, Math.min(h.times, Math.round((h.times * days) / full)));
}
function challengeWeeklyMet(c, h, iso) {
  const target = challengeWeeklyTarget(c, h, iso);
  return target === 0 || challengeWeeklyDone(c, h, iso) >= target;
}
// Falta mais do que os dias que ainda restam na semana: precisa ser hoje.
function challengeWeeklyUrgent(c, h, iso) {
  if (challengeWeeklyMet(c, h, iso)) return false;
  if ((c.log[iso] || {})[h.id]) return false; // já marcado hoje: não dá para fazer de novo
  const missing = challengeWeeklyTarget(c, h, iso) - challengeWeeklyDone(c, h, iso);
  const left = challengeWeekDays(c, iso).filter((d) => d >= iso && c.weekdays.includes(challengeWeekday(d)) && !(c.log[d] || {})[h.id]).length;
  return missing >= left;
}
function challengeWeeklyPending(c, iso, onlyUrgent) {
  return challengeWeeklyHabits(c).filter((h) => (onlyUrgent ? challengeWeeklyUrgent(c, h, iso) : !challengeWeeklyMet(c, h, iso)));
}
// Pode marcar/desmarcar este hábito neste dia?
function challengeCanMark(c, h, iso) {
  if (iso > today()) return false;
  return h.freq === "weekly" ? challengeOnDay(c, iso) : challengeHabitDueOn(c, h, iso);
}
// Semanas do desafio que já valem (as que passaram e a atual quando batida).
function challengeCountedWeeks(c, h, iso) {
  const starts = [...new Set(challengeDates(c).map(challengeWeekStart))].sort();
  return starts.filter((w) => {
    const days = challengeWeekDays(c, w);
    const ended = days[days.length - 1] < iso;
    return challengeWeeklyTarget(c, h, w) > 0 && (ended || challengeWeeklyMet(c, h, w));
  });
}
function challengeStats(c, iso = today()) {
  const dates = challengeDates(c);
  const scheduled = dates.filter((d) => challengeDueHabits(c, d).length > 0);
  // Dias que já "valem": os que passaram, e hoje só quando já foi cumprido
  // (senão o aproveitamento cairia toda manhã, antes de dar tempo de fazer).
  const counted = scheduled.filter((d) => d < iso || (d === iso && challengeDayPerfect(c, d)));
  const perfect = counted.filter((d) => challengeDayPerfect(c, d)).length;
  let best = 0;
  let run = 0;
  counted.forEach((d) => {
    run = challengeDayPerfect(c, d) ? run + 1 : 0;
    best = Math.max(best, run);
  });
  let streak = 0;
  for (let i = scheduled.length - 1; i >= 0; i--) {
    const d = scheduled[i];
    if (d > iso) continue;
    if (d === iso && !challengeDayPerfect(c, d)) continue; // hoje ainda dá tempo
    if (challengeDayPerfect(c, d)) streak++; else break;
  }
  const checks = counted.reduce((n, d) => n + challengeDoneCount(c, d), 0);
  const dueTotal = counted.reduce((n, d) => n + challengeDueHabits(c, d).length, 0);
  // Semanas já valendo dos hábitos "x vezes por semana" (entram na conta geral:
  // sem isso, um desafio só de hábitos semanais mostrava 0%).
  let weeklyMet = 0;
  let weeklyTotal = 0;
  let weeklyChecks = 0;
  let weeklyTargets = 0;
  challengeWeeklyHabits(c).forEach((h) => {
    challengeCountedWeeks(c, h, iso).forEach((w) => {
      const target = challengeWeeklyTarget(c, h, w);
      weeklyTotal++;
      weeklyTargets += target;
      weeklyChecks += Math.min(challengeWeeklyDone(c, h, w), target);
      if (challengeWeeklyMet(c, h, w)) weeklyMet++;
    });
  });
  return {
    calendarTotal: dates.length,
    dayNumber: Math.min(dates.length, Math.max(0, challengeDaysBetween(c.start, iso) + 1)),
    scheduledTotal: scheduled.length,
    countedDays: counted.length,
    perfectDays: perfect,
    rate: dueTotal + weeklyTargets ? Math.round(((checks + weeklyChecks) / (dueTotal + weeklyTargets)) * 100) : 0,
    weeklyMet,
    weeklyTotal,
    hasWeekly: challengeWeeklyHabits(c).length > 0,
    streak,
    bestStreak: best,
    remaining: Math.max(0, challengeDaysBetween(iso, challengeLastDay(c))),
    habitRates: c.habits.map((h) => {
      if (h.freq === "weekly") {
        const weeks = challengeCountedWeeks(c, h, iso);
        return { habit: h, weekly: true, done: weeks.filter((w) => challengeWeeklyMet(c, h, w)).length, of: weeks.length, unit: "semanas na meta" };
      }
      const days = counted.filter((d) => challengeHabitDueOn(c, h, d));
      return { habit: h, weekly: false, done: days.filter((d) => (c.log[d] || {})[h.id]).length, of: days.length, unit: "dias" };
    })
  };
}
function challengesSorted() {
  const iso = today();
  const rank = { active: 0, upcoming: 1, finished: 2 };
  return [...challengeState].sort((a, b) => {
    const sa = challengeStatus(a, iso);
    const sb = challengeStatus(b, iso);
    if (sa !== sb) return rank[sa] - rank[sb];
    if (sa === "finished") return challengeLastDay(b).localeCompare(challengeLastDay(a));
    return a.start.localeCompare(b.start) || a.title.localeCompare(b.title);
  });
}
// Desafios em andamento com hábito pendente hoje (número no menu e "Seu dia").
function challengesPendingToday() {
  const iso = today();
  return challengeState.filter((c) => {
    if (challengeStatus(c, iso) !== "active" || !challengeOnDay(c, iso)) return false;
    const due = challengeDueHabits(c, iso);
    return (due.length > 0 && !challengeDayPerfect(c, iso)) || challengeWeeklyPending(c, iso, true).length > 0;
  });
}
function updateChallengeNavCount() {
  const el = $("#challengeCount");
  if (!el) return;
  const n = challengesPendingToday().length;
  el.textContent = n;
  el.classList.toggle("hidden", !n);
}
function toggleChallengeHabit(c, iso, habitId) {
  const habit = c && c.habits.find((h) => h.id === habitId);
  if (!habit || !challengeCanMark(c, habit, iso)) return;
  const wasPerfect = challengeDayPerfect(c, iso);
  const weekWasMet = habit.freq === "weekly" && challengeWeeklyMet(c, habit, iso);
  const day = { ...(c.log[iso] || {}) };
  if (day[habitId]) delete day[habitId]; else day[habitId] = true;
  if (Object.keys(day).length) c.log[iso] = day; else delete c.log[iso];
  saveChallenges();
  if (habit.freq === "weekly" && !weekWasMet && challengeWeeklyMet(c, habit, iso)) {
    showToast(`Meta da semana batida: ${habit.title} ✅`);
  } else if (!wasPerfect && challengeDayPerfect(c, iso)) {
    const stats = challengeStats(c);
    showToast(iso === today() && stats.streak > 1 ? `Dia cumprido! 🔥 ${stats.streak} seguidos` : "Dia cumprido! ✨");
  }
}
function challengePeriodLabel(c) {
  const last = challengeLastDay(c);
  const days = challengeDaysBetween(c.start, last) + 1;
  return `${formatShortDate(c.start)} → ${formatShortDate(last)} · ${days} ${days === 1 ? "dia" : "dias"}`;
}
// "21 a 27 de set": a semana (segunda a domingo) recortada pelo período.
function challengeWeekLabel(c, iso) {
  const days = challengeWeekDays(c, iso);
  if (!days.length) return "";
  const first = formatShortDate(days[0]);
  const last = formatShortDate(days[days.length - 1]);
  return first === last ? first : `${first} a ${last}`;
}
function challengeHabitFreqLabel(h) {
  if (h.freq === "weekly") return `${h.times}× por semana`;
  if (h.freq === "weekdays") return [1, 2, 3, 4, 5, 6, 0].filter((d) => h.days.includes(d)).map((d) => CHALLENGE_WEEKDAYS[d]).join(", ");
  return "todo dia";
}
function challengeWeekdaysLabel(c) {
  if (c.weekdays.length === 7) return "todos os dias";
  if (c.weekdays.join() === "1,2,3,4,5") return "dias úteis";
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => c.weekdays.includes(d)).map((d) => CHALLENGE_WEEKDAYS[d]).join(", ");
}

// ---- Tela ----
function renderChallenges() {
  const wrap = $("#challengeSection");
  if (!wrap) return;
  updateChallengeNavCount();
  // Atualização vinda da nuvem enquanto a pessoa escreve no diário/reflexão:
  // redesenhar apagaria o que ela está digitando.
  const active = document.activeElement;
  if (active && active.tagName === "TEXTAREA" && wrap.contains(active)) return;
  const open = challengeState.find((c) => c.id === challengeOpenId);
  if (!open) challengeOpenId = null;
  wrap.innerHTML = open ? renderChallengeDetail(open) : renderChallengeList();
}
function challengeHabitButton(c, h, iso, extra) {
  const marked = Boolean((c.log[iso] || {})[h.id]);
  const locked = !challengeCanMark(c, h, iso);
  return `<li><button type="button" class="ch-habit${marked ? " done" : ""}" data-ch="toggle" data-id="${escapeHtml(c.id)}" data-habit="${escapeHtml(h.id)}" data-day="${iso}" aria-pressed="${marked}"${locked ? " disabled" : ""}>
    <span class="ch-check" aria-hidden="true">${marked ? "✓" : ""}</span><span class="ch-habit-name">${escapeHtml(h.title)}</span>${extra || ""}
  </button></li>`;
}
// Hábitos que vencem no dia.
function challengeHabitButtons(c, iso) {
  const due = challengeDueHabits(c, iso);
  if (!due.length) return "";
  return `<ul class="ch-habits">${due.map((h) => challengeHabitButton(c, h, iso, h.freq === "weekdays" ? `<span class="ch-freq-tag">${escapeHtml(challengeHabitFreqLabel(h))}</span>` : "")).join("")}</ul>`;
}
// Hábitos "x vezes por semana": marcam no dia escolhido e contam na semana.
function challengeWeeklyBlock(c, iso) {
  const weekly = challengeWeeklyHabits(c);
  if (!weekly.length) return "";
  const canMark = challengeOnDay(c, iso) && iso <= today();
  return `
    <div class="ch-today-head"><span>Na semana</span><small>${escapeHtml(challengeWeekLabel(c, iso))}</small></div>
    <ul class="ch-habits">${weekly.map((h) => {
      const done = challengeWeeklyDone(c, h, iso);
      const target = challengeWeeklyTarget(c, h, iso);
      const met = challengeWeeklyMet(c, h, iso);
      const urgent = challengeWeeklyUrgent(c, h, iso);
      const tag = `<span class="ch-freq-tag${met ? " met" : urgent ? " urgent" : ""}">${done}/${target || h.times} na semana</span>`;
      return canMark ? challengeHabitButton(c, h, iso, tag) : `<li><span class="ch-habit static">
        <span class="ch-check${met ? " on" : ""}" aria-hidden="true">${met ? "✓" : ""}</span><span class="ch-habit-name">${escapeHtml(h.title)}</span>${tag}
      </span></li>`;
    }).join("")}</ul>`;
}
function renderChallengeList() {
  const iso = today();
  const list = challengesSorted();
  const active = list.filter((c) => challengeStatus(c, iso) === "active");
  const upcoming = list.filter((c) => challengeStatus(c, iso) === "upcoming");
  const finished = list.filter((c) => challengeStatus(c, iso) === "finished");
  const activeCard = (c) => {
    const area = challengeArea(c.area);
    const stats = challengeStats(c, iso);
    const pct = stats.calendarTotal ? Math.round((stats.dayNumber / stats.calendarTotal) * 100) : 0;
    const done = challengeDoneCount(c, iso);
    const dueToday = challengeDueHabits(c, iso);
    return `
      <article class="ch-card" style="--ch:${area.color}">
        <div class="ch-card-top">
          <span class="ch-icon" aria-hidden="true">${area.icon}</span>
          <button type="button" class="ch-card-title" data-ch="open" data-id="${escapeHtml(c.id)}"><strong>${escapeHtml(c.title)}</strong><small>${escapeHtml(area.label)} · dia ${stats.dayNumber} de ${stats.calendarTotal}</small></button>
          ${stats.streak ? `<span class="ch-badge" title="Dias seguidos cumpridos">🔥 ${stats.streak}</span>` : ""}
        </div>
        <div class="ch-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Tempo do desafio"><i style="width:${pct}%"></i></div>
        <p class="ch-muted">${stats.remaining ? `${plural(stats.remaining, "dia", "dias")} para terminar` : "Último dia!"}${stats.countedDays ? ` · ${stats.perfectDays} de ${stats.countedDays} ${stats.countedDays === 1 ? "dia cumprido" : "dias cumpridos"}` : ""}</p>
        ${dueToday.length ? `<div class="ch-today-head"><span>Hoje</span><small>${done}/${dueToday.length}</small></div>${challengeHabitButtons(c, iso)}` : ""}
        ${challengeWeeklyBlock(c, iso)}
        ${!challengeOnDay(c, iso) ? `<p class="ch-rest">Hoje é folga neste desafio (${escapeHtml(challengeWeekdaysLabel(c))}).</p>`
          : !dueToday.length && !challengeWeeklyHabits(c).length ? `<p class="ch-rest">Nada para marcar hoje.</p>` : ""}
        <div class="ch-actions"><button type="button" class="ch-link" data-ch="open" data-id="${escapeHtml(c.id)}">Ver desafio →</button></div>
      </article>`;
  };
  const smallCard = (c, kind) => {
    const area = challengeArea(c.area);
    let meta;
    if (kind === "upcoming") {
      const inN = challengeDaysBetween(iso, c.start);
      meta = `começa ${inN === 1 ? "amanhã" : `em ${inN} dias`} · ${challengePeriodLabel(c)}`;
    } else {
      const stats = challengeStats(c, iso);
      meta = `${challengePeriodLabel(c)} · ${stats.rate}% dos hábitos${c.endedAt && c.endedAt < c.end ? " · encerrado antes" : ""}`;
    }
    return `<li><button type="button" class="ch-row" data-ch="open" data-id="${escapeHtml(c.id)}" style="--ch:${area.color}">
      <span class="ch-icon sm" aria-hidden="true">${area.icon}</span>
      <span class="ch-row-main"><strong>${escapeHtml(c.title)}</strong><small>${escapeHtml(meta)}</small></span>
      ${kind === "finished" && !c.reflection ? `<span class="ch-badge soft">Como foi?</span>` : ""}
    </button></li>`;
  };
  const templates = `
    <section class="ch-templates">
      <h3 class="ch-h3">${challengeState.length ? "Ideias para o próximo" : "Comece por uma ideia"}</h3>
      <div class="ch-template-list">${CHALLENGE_TEMPLATES.map((t, i) => {
        const area = challengeArea(t.area);
        return `<button type="button" class="ch-template" data-ch="template" data-index="${i}" style="--ch:${area.color}"><span aria-hidden="true">${area.icon}</span><span><strong>${escapeHtml(t.title)}</strong><small>${escapeHtml(t.habits.join(" · "))}</small></span></button>`;
      }).join("")}</div>
    </section>`;
  return `
    <div class="ch-head">
      <div><h2>${active.length ? "Em andamento" : "Desafios"}</h2><p class="ch-muted">${!active.length ? "Períodos de foco numa área da vida — ou em você como um todo."
        : challengesPendingToday().length ? `${plural(challengesPendingToday().length, "desafio", "desafios")} com hábito para marcar hoje` : "Tudo marcado por hoje ✨"}</p></div>
      <button type="button" class="primary-button ch-primary" data-ch="new">+ Novo desafio</button>
    </div>
    ${active.length ? `<div class="ch-list">${active.map(activeCard).join("")}</div>` : `
      <div class="ch-empty">
        <strong>${challengeState.length ? "Nenhum desafio em andamento" : "Que tal um desafio?"}</strong>
        <p>Escolha uma área, defina quanto tempo vai durar e os hábitos de cada dia. O Ritmo acompanha a sequência, os dias cumpridos e guarda o seu diário do período.</p>
        <button type="button" class="primary-button ch-primary" data-ch="new">+ Criar desafio</button>
      </div>`}
    ${upcoming.length ? `<section><h3 class="ch-h3">Vão começar</h3><ul class="ch-rows">${upcoming.map((c) => smallCard(c, "upcoming")).join("")}</ul></section>` : ""}
    ${active.length < 2 ? templates : ""}
    ${finished.length ? `<section><h3 class="ch-h3">Encerrados</h3><ul class="ch-rows">${finished.map((c) => smallCard(c, "finished")).join("")}</ul></section>` : ""}`;
}
function challengeDefaultDay(c) {
  const iso = today();
  if (iso < c.start) return c.start;
  const last = challengeLastDay(c);
  return iso > last ? last : iso;
}
function renderChallengeDetail(c) {
  const iso = today();
  const area = challengeArea(c.area);
  const status = challengeStatus(c, iso);
  const stats = challengeStats(c, iso);
  if (!challengeSelectedDay || challengeSelectedDay < c.start || challengeSelectedDay > challengeLastDay(c) || challengeSelectedDay > iso) challengeSelectedDay = challengeDefaultDay(c);
  const sel = challengeSelectedDay;
  const statusLabel = status === "active" ? `Dia ${stats.dayNumber} de ${stats.calendarTotal}` : status === "upcoming" ? `Começa em ${formatShortDate(c.start)}` : c.endedAt && c.endedAt < c.end ? "Encerrado antes do fim" : "Concluído";
  // Grade do período, alinhada por semana (começando na segunda).
  const dates = challengeDates(c);
  const pad = (challengeWeekday(c.start) + 6) % 7;
  const cells = dates.map((d) => {
    const onDay = challengeOnDay(c, d);
    const due = challengeDueHabits(c, d);
    const doneN = challengeDoneCount(c, d);
    const weekMarks = challengeWeeklyHabits(c).filter((h) => (c.log[d] || {})[h.id]).length;
    let cls = "rest";
    if (onDay) {
      if (d > iso) cls = "future";
      else if (!due.length) cls = weekMarks ? "week" : "free";   // dia sem hábito vencendo
      else if (challengeDayPerfect(c, d)) cls = "full";
      else if (doneN) cls = "partial";
      else cls = d === iso ? "open" : "miss";
    }
    const clickable = onDay && d <= iso;
    const dayInfo = !onDay ? "folga"
      : d > iso ? "ainda não chegou"
      : due.length ? `${doneN} de ${due.length} ${due.length === 1 ? "hábito" : "hábitos"}`
      : weekMarks ? plural(weekMarks, "hábito da semana", "hábitos da semana") + " marcado"
      : "nada vencia neste dia";
    const label = `${formatShortDate(d)}: ${dayInfo}${c.notes[d] ? " · tem anotação" : ""}`;
    return `<button type="button" class="ch-cell ${cls}${d === iso ? " today" : ""}${d === sel ? " selected" : ""}${c.notes[d] ? " noted" : ""}" ${clickable ? `data-ch="day" data-day="${d}"` : "disabled"} title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${Number(d.slice(8))}</button>`;
  });
  const selDue = challengeDueHabits(c, sel);
  const noteList = Object.keys(c.notes).sort().reverse();
  return `
    <button type="button" class="ch-back" data-ch="back">← Desafios</button>
    <article class="ch-hero" style="--ch:${area.color}">
      <div class="ch-card-top">
        <span class="ch-icon lg" aria-hidden="true">${area.icon}</span>
        <div class="ch-hero-title"><small>${escapeHtml(area.label)}</small><h2>${escapeHtml(c.title)}</h2><p class="ch-muted">${escapeHtml(challengePeriodLabel(c))} · ${escapeHtml(challengeWeekdaysLabel(c))}</p></div>
        <span class="ch-badge">${escapeHtml(statusLabel)}</span>
      </div>
      ${c.why ? `<blockquote class="ch-why">${escapeHtml(c.why)}</blockquote>` : ""}
      ${status !== "upcoming" ? `<div class="ch-progress" aria-hidden="true"><i style="width:${stats.calendarTotal ? Math.round((stats.dayNumber / stats.calendarTotal) * 100) : 0}%"></i></div>` : ""}
    </article>
    ${status !== "upcoming" ? `
      <div class="ch-stats">
        ${stats.scheduledTotal ? `
          <div><span>Sequência</span><strong>${stats.streak ? `🔥 ${stats.streak}` : "—"}</strong><small>${stats.streak === 1 ? "dia seguido" : "dias seguidos"}</small></div>
          <div><span>Melhor</span><strong>${stats.bestStreak || "—"}</strong><small>maior sequência</small></div>
          <div><span>Cumpridos</span><strong>${stats.perfectDays}<em>/${stats.countedDays}</em></strong><small>dias com tudo feito</small></div>` : ""}
        ${stats.hasWeekly ? `<div><span>Semanas</span><strong>${stats.weeklyMet}<em>/${stats.weeklyTotal}</em></strong><small>na meta da semana</small></div>` : ""}
        <div><span>Hábitos</span><strong>${stats.rate}%</strong><small>do que foi marcado</small></div>
      </div>` : ""}
    <div class="ch-detail-grid">
      <section class="ch-panel" style="--ch:${area.color}">
        ${status === "upcoming" ? `<h3 class="ch-h3">Ainda não começou</h3><p class="ch-muted">Os hábitos aparecem aqui a partir de ${escapeHtml(formatFullDate(c.start))}.</p><ul class="ch-habits">${c.habits.map((h) => `<li><span class="ch-habit static"><span class="ch-check" aria-hidden="true"></span><span class="ch-habit-name">${escapeHtml(h.title)}</span><span class="ch-freq-tag">${escapeHtml(challengeHabitFreqLabel(h))}</span></span></li>`).join("")}</ul>` : `
          <div class="ch-today-head"><span>${sel === iso ? "Hoje" : escapeHtml(formatFullDate(sel))}</span>${selDue.length ? `<small>${challengeDoneCount(c, sel)}/${selDue.length}</small>` : ""}</div>
          ${selDue.length ? challengeHabitButtons(c, sel) : `<p class="ch-rest">${challengeOnDay(c, sel) ? "Nada marcado para este dia." : "Dia de folga neste desafio."}</p>`}
          ${challengeWeeklyBlock(c, sel)}
          <label class="ch-note-label">Diário do dia
            <textarea rows="3" maxlength="1000" data-ch-note="${escapeHtml(c.id)}" data-day="${sel}" placeholder="Como foi? O que ajudou, o que atrapalhou…">${escapeHtml(c.notes[sel] || "")}</textarea>
          </label>`}
      </section>
      <section class="ch-panel" style="--ch:${area.color}">
        <h3 class="ch-h3">O período <small>toque num dia para marcar ou escrever</small></h3>
        <div class="ch-cal-head">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<span>${CHALLENGE_WEEKDAYS[d].slice(0, 1)}</span>`).join("")}</div>
        <div class="ch-cal">${"<span></span>".repeat(pad)}${cells.join("")}</div>
        <div class="ch-legend"><span><i class="full"></i>cumprido</span><span><i class="partial"></i>em parte</span><span><i class="miss"></i>não feito</span>${stats.hasWeekly ? `<span><i class="week"></i>hábito da semana</span>` : ""}<span><i class="rest"></i>folga</span></div>
      </section>
    </div>
    ${status !== "upcoming" && (stats.countedDays || stats.weeklyTotal) ? `
      <section class="ch-panel" style="--ch:${area.color}">
        <h3 class="ch-h3">Cada hábito</h3>
        <ul class="ch-bars">${stats.habitRates.map((r) => {
          const pct = r.of ? Math.round((r.done / r.of) * 100) : 0;
          return `<li><span>${escapeHtml(r.habit.title)} <em>${escapeHtml(challengeHabitFreqLabel(r.habit))}</em></span><b>${r.done}/${r.of} ${escapeHtml(r.unit)}</b><div class="ch-progress"><i style="width:${pct}%"></i></div></li>`;
        }).join("")}</ul>
      </section>` : ""}
    <section class="ch-panel" style="--ch:${area.color}">
      <h3 class="ch-h3">Metas do período <small>${c.goals.length ? `${c.goals.filter((g) => g.done).length} de ${c.goals.length}` : "o que quero ter conquistado no fim"}</small></h3>
      ${c.goals.length ? `<ul class="ch-goals">${c.goals.map((g) => `
        <li class="${g.done ? "done" : ""}">
          <button type="button" class="ch-goal" data-ch="goal" data-id="${escapeHtml(c.id)}" data-goal="${escapeHtml(g.id)}" aria-pressed="${g.done}"><span class="ch-check" aria-hidden="true">${g.done ? "✓" : ""}</span><span>${escapeHtml(g.title)}</span></button>
          <button type="button" class="icon-button ch-goal-del" data-ch="goal-del" data-id="${escapeHtml(c.id)}" data-goal="${escapeHtml(g.id)}" aria-label="Remover meta">×</button>
        </li>`).join("")}</ul>` : ""}
      <form class="ch-goal-add" data-ch-goal-form="${escapeHtml(c.id)}">
        <input name="goal" maxlength="120" placeholder="Ex.: terminar um livro, juntar R$ 500…" aria-label="Nova meta" />
        <button type="submit" class="secondary-button">Adicionar</button>
      </form>
    </section>
    ${status === "finished" ? `
      <section class="ch-panel ch-reflection" style="--ch:${area.color}">
        <h3 class="ch-h3">Como foi o desafio?</h3>
        <p class="ch-muted">${stats.scheduledTotal ? `${stats.perfectDays} de ${stats.countedDays} dias cumpridos · ` : ""}${stats.hasWeekly ? `${stats.weeklyMet} de ${plural(stats.weeklyTotal, "semana", "semanas")} na meta · ` : ""}${stats.rate}% dos hábitos${stats.scheduledTotal ? ` · melhor sequência de ${plural(stats.bestStreak, "dia", "dias")}` : ""}${c.goals.length ? ` · ${c.goals.filter((g) => g.done).length} de ${plural(c.goals.length, "meta", "metas")}` : ""}.</p>
        <textarea rows="4" maxlength="3000" data-ch-reflection="${escapeHtml(c.id)}" placeholder="O que mudou em você? O que quer levar daqui para frente?">${escapeHtml(c.reflection)}</textarea>
      </section>` : ""}
    ${noteList.length ? `
      <section class="ch-panel" style="--ch:${area.color}">
        <h3 class="ch-h3">Diário <small>${plural(noteList.length, "anotação", "anotações")}</small></h3>
        <ul class="ch-notes">${noteList.map((d) => `<li><button type="button" class="ch-note-day" data-ch="day" data-day="${d}">${escapeHtml(formatShortDate(d))}</button><p>${escapeHtml(c.notes[d])}</p></li>`).join("")}</ul>
      </section>` : ""}
    <div class="ch-footer">
      <button type="button" class="secondary-button" data-ch="edit" data-id="${escapeHtml(c.id)}">Editar</button>
      <button type="button" class="secondary-button" data-ch="repeat" data-id="${escapeHtml(c.id)}">${status === "finished" ? "Fazer de novo" : "Duplicar"}</button>
      ${status === "active" ? `<button type="button" class="secondary-button" data-ch="end" data-id="${escapeHtml(c.id)}">Encerrar hoje</button>` : ""}
      ${c.endedAt && c.endedAt < c.end && c.end >= iso ? `<button type="button" class="secondary-button" data-ch="resume" data-id="${escapeHtml(c.id)}">Retomar</button>` : ""}
    </div>`;
}

// ---- Modal ----
function challengeRowHtml(kind, item) {
  const freq = CHALLENGE_FREQS.includes(item.freq) ? item.freq : "daily";
  const days = Array.isArray(item.days) ? item.days : [];
  const rowId = escapeHtml(item.id || makeId());
  return `<div class="ch-form-row${kind === "habit" ? " with-freq" : ""}" data-row-id="${rowId}" data-freq="${freq}">
    <input class="ch-row-input" maxlength="${kind === "goal" ? 120 : 80}" placeholder="${kind === "goal" ? "Ex.: correr 5 km sem parar" : "Ex.: ler 10 páginas"}" value="${escapeHtml(item.title || "")}" aria-label="${kind === "goal" ? "Meta" : "Hábito"}" />
    <button type="button" class="icon-button ch-row-del" aria-label="Remover">×</button>
    ${kind === "habit" ? `<div class="ch-freq-row">
      <select class="ch-freq" aria-label="Com que frequência">
        <option value="daily"${freq === "daily" ? " selected" : ""}>Todo dia</option>
        <option value="weekdays"${freq === "weekdays" ? " selected" : ""}>Em dias certos</option>
        <option value="weekly"${freq === "weekly" ? " selected" : ""}>Vezes por semana</option>
      </select>
      <div class="ch-freq-days">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="ch-daychk sm"><input type="checkbox" value="${d}" ${days.includes(d) ? "checked" : ""} /><span>${CHALLENGE_WEEKDAYS[d].slice(0, 1)}</span></label>`).join("")}</div>
      <label class="ch-freq-times">
        <input type="number" class="ch-times" min="1" max="7" inputmode="numeric" value="${Number(item.times) > 0 ? Number(item.times) : 3}" aria-label="Vezes por semana" /> <span>× por semana</span>
      </label>
    </div>` : ""}
  </div>`;
}
function readChallengeRows(container) {
  return [...container.querySelectorAll(".ch-form-row")].map((row) => {
    const select = row.querySelector(".ch-freq");
    const freq = select ? select.value : "daily";
    const days = [...row.querySelectorAll(".ch-freq-days input:checked")].map((i) => Number(i.value));
    return {
      id: row.dataset.rowId,
      title: row.querySelector(".ch-row-input").value.trim(),
      ...(select ? { freq: freq === "weekdays" && !days.length ? "daily" : freq, days, times: Number(row.querySelector(".ch-times").value) || 1 } : {})
    };
  }).filter((r) => r.title);
}
function updateChallengeEndHint() {
  const f = $("#challengeForm");
  if (!f) return;
  const start = f.elements.namedItem("start").value;
  const days = Math.round(Number(f.elements.namedItem("days").value));
  const hint = $("#challengeEndHint");
  $$("#challengeLengths [data-len]").forEach((b) => b.classList.toggle("active", Number(b.dataset.len) === days));
  if (!hint) return;
  hint.textContent = start && days >= 1 && days <= CHALLENGE_MAX_DAYS ? `Termina em ${formatFullDate(challengeAddDays(start, days - 1))}` : `De 1 a ${CHALLENGE_MAX_DAYS} dias`;
}
function openChallengeModal(challenge, template) {
  const f = $("#challengeForm");
  if (!f) return;
  challengeEditingId = challenge ? challenge.id : null;
  const src = challenge || template || {};
  $("#challengeModalTitle").textContent = challenge ? "Editar desafio" : "Novo desafio";
  f.elements.namedItem("title").value = src.title || "";
  f.elements.namedItem("area").innerHTML = CHALLENGE_AREAS.map((a) => `<option value="${a.key}"${a.key === (src.area || "geral") ? " selected" : ""}>${a.icon} ${escapeHtml(a.label)}</option>`).join("");
  f.elements.namedItem("start").value = challenge ? challenge.start : today();
  f.elements.namedItem("days").value = challenge ? challengeDaysBetween(challenge.start, challenge.end) + 1 : src.days || 30;
  f.elements.namedItem("why").value = src.why || "";
  f.elements.namedItem("reminder").value = challenge ? challenge.reminder : "";
  const weekdays = src.weekdays || [0, 1, 2, 3, 4, 5, 6];
  $("#challengeWeekdays").innerHTML = [1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="ch-daychk"><input type="checkbox" value="${d}" ${weekdays.includes(d) ? "checked" : ""} /><span>${CHALLENGE_WEEKDAYS[d]}</span></label>`).join("");
  $("#challengeLengths").innerHTML = CHALLENGE_LENGTHS.map((n) => `<button type="button" class="ch-len" data-len="${n}">${n} dias</button>`).join("");
  const habits = challenge ? challenge.habits : (src.habits || []).map((h) => (typeof h === "string" ? { id: makeId(), title: h } : { id: makeId(), ...h }));
  const goals = challenge ? challenge.goals : (src.goals || []).map((title) => ({ id: makeId(), title }));
  $("#challengeHabits").innerHTML = (habits.length ? habits : [{ id: makeId(), title: "" }]).map((h) => challengeRowHtml("habit", h)).join("");
  $("#challengeGoals").innerHTML = goals.map((g) => challengeRowHtml("goal", g)).join("");
  $("#challengeDelete").classList.toggle("hidden", !challenge);
  updateChallengeEndHint();
  $("#challengeBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("title").focus(), 30);
}
function closeChallengeModal() {
  $("#challengeBackdrop")?.classList.add("hidden");
  challengeEditingId = null;
}
function submitChallenge(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const title = f.elements.namedItem("title").value.trim();
  const start = f.elements.namedItem("start").value;
  const days = Math.round(Number(f.elements.namedItem("days").value));
  const habits = readChallengeRows($("#challengeHabits"));
  const weekdays = [...$("#challengeWeekdays").querySelectorAll("input:checked")].map((i) => Number(i.value));
  if (!title || !start) return;
  if (!(days >= 1 && days <= CHALLENGE_MAX_DAYS)) { showToast(`A duração vai de 1 a ${CHALLENGE_MAX_DAYS} dias.`); return; }
  if (!habits.length) { showToast("Coloque pelo menos um hábito para cumprir nos dias do desafio."); return; }
  if (!weekdays.length) { showToast("Escolha pelo menos um dia da semana."); return; }
  const existing = challengeState.find((c) => c.id === challengeEditingId);
  const goals = readChallengeRows($("#challengeGoals")).map((g) => ({ ...g, done: Boolean(existing && existing.goals.find((x) => x.id === g.id)?.done) }));
  const data = {
    title,
    area: f.elements.namedItem("area").value,
    start,
    end: challengeAddDays(start, days - 1),
    weekdays,
    habits,
    goals,
    why: f.elements.namedItem("why").value.trim(),
    reminder: f.elements.namedItem("reminder").value
  };
  if (existing) {
    Object.assign(existing, data);
    if (existing.endedAt && existing.endedAt >= existing.end) existing.endedAt = "";
  } else {
    const created = { id: makeId(), createdAt: Date.now(), log: {}, notes: {}, reflection: "", endedAt: "", ...data };
    challengeState.push(created);
    challengeOpenId = created.id;
  }
  saveChallenges();
  closeChallengeModal();
  challengeSelectedDay = null;
  renderChallenges();
  showToast(existing ? "Desafio atualizado." : start > today() ? `Desafio marcado para começar em ${formatShortDate(start)}.` : "Desafio começou! Bora 💜");
}
function deleteChallenge() {
  const c = challengeState.find((x) => x.id === challengeEditingId);
  if (!c || !confirm(`Excluir o desafio "${c.title}"? As marcações e o diário dele somem junto.`)) return;
  challengeState = challengeState.filter((x) => x.id !== c.id);
  if (challengeOpenId === c.id) challengeOpenId = null;
  saveChallenges();
  closeChallengeModal();
  renderChallenges();
}

// Lembrete diário no horário escolhido, nos dias do desafio em que ainda falta
// algo (o de hoje sai da lista quando o dia é cumprido).
function buildChallengePushReminders(now) {
  const items = [];
  challengeState.forEach((c) => {
    if (!c.reminder) return;
    const [hh, mm] = c.reminder.split(":").map(Number);
    for (let i = 0; i < 7; i++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const iso = toIsoDate(day);
      if (challengeStatus(c, iso) !== "active" || !challengeOnDay(c, iso)) continue;
      const fireAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm);
      if (fireAt.getTime() <= now.getTime()) continue;
      const missing = challengeDueHabits(c, iso).filter((h) => !(c.log[iso] || {})[h.id]).map((h) => h.title)
        .concat(challengeWeeklyPending(c, iso, false).map((h) => `${h.title} (${challengeWeeklyDone(c, h, iso)}/${challengeWeeklyTarget(c, h, iso)} na semana)`));
      if (!missing.length) continue;
      items.push({
        taskId: `challenge-${c.id}-${iso}`,
        title: `${challengeArea(c.area).icon} ${c.title}`,
        body: "Falta: " + missing.slice(0, 3).join(" · ") + (missing.length > 3 ? "…" : ""),
        fireAt
      });
    }
  });
  return items;
}

function openChallengeView(id) {
  currentView = "challenges";
  challengeOpenId = id || null;
  challengeSelectedDay = null;
  render();
}

function initChallenges() {
  const wrap = $("#challengeSection");
  if (!wrap) return;
  wrap.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-ch]");
    if (!btn) return;
    const action = btn.dataset.ch;
    const c = challengeState.find((x) => x.id === (btn.dataset.id || challengeOpenId));
    if (action === "new") return openChallengeModal(null);
    if (action === "template") return openChallengeModal(null, CHALLENGE_TEMPLATES[Number(btn.dataset.index)]);
    if (action === "back") { challengeOpenId = null; return renderChallenges(); }
    if (action === "open" && c) { challengeOpenId = c.id; challengeSelectedDay = null; renderChallenges(); window.scrollTo?.({ top: 0 }); return; }
    if (!c) return;
    if (action === "toggle") { toggleChallengeHabit(c, btn.dataset.day, btn.dataset.habit); return renderChallenges(); }
    if (action === "day") { challengeSelectedDay = btn.dataset.day; return renderChallenges(); }
    if (action === "edit") return openChallengeModal(c);
    if (action === "goal") {
      const g = c.goals.find((x) => x.id === btn.dataset.goal);
      if (!g) return;
      g.done = !g.done;
      saveChallenges();
      if (g.done) showToast("Meta alcançada! 🎉");
      return renderChallenges();
    }
    if (action === "goal-del") {
      c.goals = c.goals.filter((x) => x.id !== btn.dataset.goal);
      saveChallenges();
      return renderChallenges();
    }
    if (action === "end") {
      if (!confirm(`Encerrar "${c.title}" hoje? O que foi marcado fica guardado e você pode escrever como foi.`)) return;
      c.endedAt = today();
      // Encerrar hoje conta hoje como último dia; sem nada marcado, termina ontem.
      if (!Object.keys(c.log[c.endedAt] || {}).length && c.endedAt > c.start) c.endedAt = challengeAddDays(c.endedAt, -1);
      saveChallenges();
      return renderChallenges();
    }
    if (action === "resume") {
      c.endedAt = "";
      saveChallenges();
      return renderChallenges();
    }
    if (action === "repeat") {
      const length = challengeDaysBetween(c.start, c.end) + 1;
      return openChallengeModal(null, { title: c.title, area: c.area, days: length, weekdays: c.weekdays, why: c.why, habits: c.habits.map((h) => ({ title: h.title, freq: h.freq, days: h.days, times: h.times })), goals: c.goals.map((g) => g.title) });
    }
  });
  // Diário e reflexão: salvam ao sair do campo (sem redesenhar enquanto digita).
  wrap.addEventListener("change", (event) => {
    const el = event.target;
    if (el.dataset.chNote) {
      const c = challengeState.find((x) => x.id === el.dataset.chNote);
      if (!c) return;
      const text = el.value.trim();
      if (text) c.notes[el.dataset.day] = text; else delete c.notes[el.dataset.day];
      saveChallenges();
      // Sem redesenhar: o change vem do blur, e trocar a tela aqui engoliria o
      // toque que a pessoa acabou de dar em outro dia ou botão.
      $$(`#challengeSection .ch-cell[data-day="${el.dataset.day}"]`).forEach((cell) => cell.classList.toggle("noted", Boolean(text)));
      showToast("Anotação guardada.");
    } else if (el.dataset.chReflection) {
      const c = challengeState.find((x) => x.id === el.dataset.chReflection);
      if (!c) return;
      c.reflection = el.value.trim();
      saveChallenges();
      showToast("Reflexão guardada.");
    }
  });
  wrap.addEventListener("submit", (event) => {
    const form = event.target.closest("[data-ch-goal-form]");
    if (!form) return;
    event.preventDefault();
    const c = challengeState.find((x) => x.id === form.dataset.chGoalForm);
    const title = form.elements.namedItem("goal").value.trim();
    if (!c || !title) return;
    c.goals.push({ id: makeId(), title, done: false });
    saveChallenges();
    renderChallenges();
    $("#challengeSection [data-ch-goal-form] input")?.focus();
  });

  const f = $("#challengeForm");
  f?.addEventListener("submit", submitChallenge);
  f?.addEventListener("input", (event) => { if (["start", "days"].includes(event.target.name)) updateChallengeEndHint(); });
  $("#challengeLengths")?.addEventListener("click", (event) => {
    const b = event.target.closest("[data-len]");
    if (!b) return;
    f.elements.namedItem("days").value = b.dataset.len;
    updateChallengeEndHint();
  });
  const bindRows = (containerId, addId, kind) => {
    $(addId)?.addEventListener("click", () => {
      $(containerId).insertAdjacentHTML("beforeend", challengeRowHtml(kind, { id: makeId(), title: "" }));
      $(containerId).lastElementChild.querySelector("input").focus();
    });
    $(containerId)?.addEventListener("click", (event) => {
      const del = event.target.closest(".ch-row-del");
      if (del) del.closest(".ch-form-row").remove();
    });
  };
  $("#challengeHabits")?.addEventListener("change", (event) => {
    const select = event.target.closest(".ch-freq");
    if (select) select.closest(".ch-form-row").dataset.freq = select.value;
  });
  bindRows("#challengeHabits", "#challengeAddHabit", "habit");
  bindRows("#challengeGoals", "#challengeAddGoal", "goal");
  $("#challengeClose")?.addEventListener("click", closeChallengeModal);
  $("#challengeCancel")?.addEventListener("click", closeChallengeModal);
  $("#challengeDelete")?.addEventListener("click", deleteChallenge);
  $("#challengeBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeChallengeModal(); });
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
function parseMoney(text) {
  if (text == null) return 0;
  const digits = String(text).replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
  const v = parseFloat(digits);
  return isNaN(v) ? 0 : Math.round(v * 100) / 100;
}
function formatMoney(value) {
  const v = Number(value) || 0;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function moneyInputDisplay(value) {
  if (value == null || value === 0) return "";
  return formatMoney(value).replace("R$ ", "");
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
// Situação de um gasto fixo no mês corrente: dias até vencer (negativo = atrasado).
function fixedDueInfo(entry, month) {
  if (!entry.dueDay || entry.paid || month.key !== currentMonthKey()) return null;
  const due = dueDateFor(month.key, entry.dueDay);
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
  const month = financeState.months.find((m) => m.key === currentMonthKey());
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
  const month = financeState.months.find((m) => m.key === currentMonthKey());
  if (!month) return items;
  month.fixed.forEach((entry) => {
    if (!entry.dueDay || entry.paid) return;
    const due = dueDateFor(month.key, entry.dueDay);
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
    const due = dueDateFor(month.key, d.dueDay);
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
        fixed: (Array.isArray(m.fixed) ? m.fixed : []).map((e) => ({ id: e.id || makeId(), name: String(e.name || ""), value: Number(e.value) || 0, paid: Boolean(e.paid), dueDay: normalizeDueDay(e.dueDay), seriesId: String(e.seriesId || "") })),
        variable: (Array.isArray(m.variable) ? m.variable : []).map((e) => ({ id: e.id || makeId(), name: String(e.name || ""), value: Number(e.value) || 0, paid: Boolean(e.paid), category: FINANCE_CATEGORIES.includes(e.category) ? e.category : "", seriesId: String(e.seriesId || "") })),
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
function applyFinanceRemote(data) {
  financeHydrated = true;
  if (!data || !Array.isArray(data.months) || !data.months.length) return;
  if (isTypingNow()) { retryRemoteApplyLater("finance", () => applyFinanceRemote(data)); return; }
  const incoming = normalizeFinance(data);
  isSyncingFinanceFromCloud = true;
  try {
    const byKey = new Map();
    incoming.months.forEach((m) => byKey.set(m.key, m));
    financeState.months.forEach((m) => {
      if (!byKey.has(m.key)) {
        const hasContent =
          Number(m.income) > 0 ||
          m.fixed.length > 0 ||
          m.variable.length > 0 ||
          (m.goals && m.goals.length > 0) ||
          (m.checklist && m.checklist.length > 0) ||
          (m.description && m.description.length > 0);
        if (hasContent) byKey.set(m.key, m);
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
  const key = currentMonthKey();
  if (financeState.months.some((m) => m.key === key)) return;
  financeState.months.unshift({
    key: key,
    label: monthLabelFor(key),
    income: 0,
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
  const baseKey = maxKey || currentMonthKey();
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
  return { fixed, variable, total, remain: (Number(m.income) || 0) - total };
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
function todayKey() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + mm + "-" + dd;
}
function formatShortDate(dateStr) {
  const d = new Date(dateStr + "T12:00:00");
  if (isNaN(d)) return dateStr;
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(d).replace(".", "");
}
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
/* ============================= ESTUDOS ============================= */
let studiesTaskFilter = "all";
let studiesSubjectFilter = null;
let studiesSearchQuery = "";

// ---- Busca nas tarefas de estudo ----
// Ignora maiúsculas e acentos ("revisao" encontra "Revisão").
function normalizeSearchText(text) {
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
function studyTaskMatches(task, query) {
  const haystack = [
    task.title,
    task.subject ? studiesSubjectName(task.subject) : "",
    ...STUDY_STAGE_KEYS.flatMap((k) => (task.stages[k] || []).map((i) => i.text))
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

// ---- Excluir tarefas de estudo ----
function deleteStudyTask(id) {
  const task = studiesState.tasks.find((t) => t.id === id);
  if (!task) return false;
  if (!confirm(`Excluir a tarefa de estudo "${task.title}"? Não dá para desfazer.`)) return false;
  studiesState.tasks = studiesState.tasks.filter((t) => t.id !== id);
  saveStudies();
  renderStudies();
  renderCalendar();
  showToast("Tarefa de estudo excluída");
  return true;
}
// ==================== Estudos · Jurisprudência ====================
const jurisFilters = { query: "", court: "", type: "", subject: "", status: "", favorites: false, training: false };
const jurisRevealed = new Set();
let jurisEditingId = null;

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
function jurisMatches(j, query) {
  const haystack = [j.court, j.type, j.reference, j.organ, j.subject, j.thesis, j.notes, ...j.keywords].map(normalizeSearchText).join("\n");
  return query.split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}
function reviewTopicExists(id) {
  return Boolean(id) && studiesState.reviewTopics.some((t) => t.id === id);
}

function renderJurisPanel() {
  const panel = $("#studiesPanelJuris");
  if (!panel) return;
  const all = studyLibState.jurisprudence;
  const query = normalizeSearchText(jurisFilters.query);
  let list = all.filter((j) =>
    (!jurisFilters.court || j.court === jurisFilters.court) &&
    (!jurisFilters.type || j.type === jurisFilters.type) &&
    (!jurisFilters.subject || j.subject === jurisFilters.subject) &&
    (!jurisFilters.status || j.status === jurisFilters.status) &&
    (!jurisFilters.favorites || j.favorite) &&
    (!query || jurisMatches(j, query)));
  list.sort((a, b) => Number(b.favorite) - Number(a.favorite) || (b.date || "").localeCompare(a.date || "") || b.createdAt - a.createdAt);
  const counts = Object.fromEntries(JURIS_STATUSES.map(([key]) => [key, all.filter((j) => j.status === key).length]));
  const option = (value, label, selected) => `<option value="${escapeHtml(value)}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;
  const usedCourts = jurisCourts().filter((c) => all.some((j) => j.court === c));

  // A barra de filtros só é criada uma vez, para não roubar o foco da busca.
  if (!panel.querySelector(".juris-toolbar")) {
    panel.innerHTML = `
      <div class="studies-top">
        <div class="studies-brand">
          <span class="studies-r lg">⚖</span>
          <div>
            <h2>Jurisprudência</h2>
            <p>Súmulas, temas e julgados que você precisa saber, com busca, treino e revisão espaçada.</p>
          </div>
        </div>
        <div class="studies-top-actions">
          <button type="button" class="new-month-btn" data-juris="new">＋ Julgado</button>
        </div>
      </div>
      <div class="juris-stats" id="jurisStats"></div>
      <div class="juris-toolbar">
        <label class="studies-search" for="jurisSearchInput">
          <svg class="studies-search-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M13 13l4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          <input id="jurisSearchInput" type="search" placeholder="Buscar por número, tese, palavra-chave..." autocomplete="off" aria-label="Buscar jurisprudência" />
        </label>
        <div class="juris-filters" id="jurisFilterSelects"></div>
      </div>
      <div class="juris-list" id="jurisList"></div>`;
    $("#jurisSearchInput").value = jurisFilters.query;
  }

  $("#jurisStats").innerHTML = `
    <span><b>${all.length}</b> ${all.length === 1 ? "julgado" : "julgados"}</span>
    ${JURIS_STATUSES.map(([key, label]) => `<button type="button" class="juris-stat-chip${jurisFilters.status === key ? " active" : ""}" data-juris-status-filter="${key}"><b>${counts[key]}</b> ${escapeHtml(label.toLowerCase())}</button>`).join("")}
    <button type="button" class="juris-stat-chip${jurisFilters.favorites ? " active" : ""}" data-juris="toggle-favorites">★ favoritos</button>
    <label class="juris-training"><input type="checkbox" data-juris="training" ${jurisFilters.training ? "checked" : ""} /> Modo treino</label>`;

  $("#jurisFilterSelects").innerHTML = `
    <select data-juris-filter="court" aria-label="Tribunal">${option("", "Todos os tribunais", !jurisFilters.court)}${usedCourts.map((c) => option(c, c, jurisFilters.court === c)).join("")}</select>
    <select data-juris-filter="type" aria-label="Tipo">${option("", "Todos os tipos", !jurisFilters.type)}${JURIS_TYPES.filter((t) => all.some((j) => j.type === t)).map((t) => option(t, t, jurisFilters.type === t)).join("")}</select>
    <select data-juris-filter="subject" aria-label="Matéria">${option("", "Todas as matérias", !jurisFilters.subject)}${jurisSubjects().filter((s) => all.some((j) => j.subject === s)).map((s) => option(s, s, jurisFilters.subject === s)).join("")}</select>
    ${jurisFilters.court || jurisFilters.type || jurisFilters.subject || jurisFilters.status || jurisFilters.favorites || jurisFilters.query ? `<button type="button" class="juris-clear" data-juris="clear-filters">Limpar filtros</button>` : ""}`;

  const listEl = $("#jurisList");
  if (!all.length) {
    listEl.innerHTML = `<div class="empty-state"><span>⚖</span><h3>Nenhum julgado cadastrado</h3><p>Cadastre súmulas, temas de repercussão geral e repetitivos para estudar e revisar.</p></div>`;
    return;
  }
  if (!list.length) {
    listEl.innerHTML = `<div class="empty-state"><span>🔍</span><h3>Nada encontrado</h3><p>Nenhum julgado com esses filtros. Limpe os filtros ou mude a busca.</p></div>`;
    return;
  }
  const dateFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
  listEl.innerHTML = `<p class="juris-result-count">${list.length === all.length ? "" : `${list.length} de ${all.length}`}</p>` + list.map((j) => {
    const hidden = jurisFilters.training && !jurisRevealed.has(j.id);
    const inReview = reviewTopicExists(j.reviewTopicId);
    return `
    <article class="juris-card status-${j.status}" data-juris-id="${escapeHtml(j.id)}">
      <header class="juris-card-head">
        <div class="juris-ident">
          ${j.court ? `<span class="juris-court">${escapeHtml(j.court)}</span>` : ""}
          <span class="juris-type">${escapeHtml(j.type)}</span>
          <h3>${highlightSearch(j.reference || "Sem identificação", query)}</h3>
        </div>
        <button type="button" class="juris-fav${j.favorite ? " on" : ""}" data-juris="favorite" aria-pressed="${j.favorite}" aria-label="${j.favorite ? "Tirar dos favoritos" : "Marcar como favorito"}">★</button>
      </header>
      <p class="juris-meta">${[j.subject ? highlightSearch(j.subject, query) : "", j.organ ? escapeHtml(j.organ) : "", j.date ? escapeHtml(dateFmt.format(dateOfIsoSafe(j.date))) : ""].filter(Boolean).join(" · ")}</p>
      ${hidden
        ? `<button type="button" class="juris-reveal" data-juris="reveal">Mostrar a tese</button>`
        : `<p class="juris-thesis">${highlightSearch(j.thesis, query)}</p>
           ${jurisFilters.training ? `<div class="juris-train-actions"><span>Você sabia?</span><button type="button" class="secondary-button" data-juris="knew">Sabia ✓</button><button type="button" class="secondary-button" data-juris="didnt">Não sabia</button></div>` : ""}`}
      ${!hidden && j.notes ? `<p class="juris-notes"><b>Minhas notas:</b> ${highlightSearch(j.notes, query)}</p>` : ""}
      ${j.keywords.length ? `<div class="juris-tags">${j.keywords.map((k) => `<button type="button" class="juris-tag" data-juris-tag="${escapeHtml(k)}">#${highlightSearch(k, query)}</button>`).join("")}</div>` : ""}
      <footer class="juris-card-foot">
        <div class="juris-status" role="group" aria-label="Situação do estudo">
          ${JURIS_STATUSES.map(([key, label]) => `<button type="button" data-juris-status="${key}" aria-pressed="${j.status === key}">${escapeHtml(label)}</button>`).join("")}
        </div>
        <div class="juris-actions">
          ${j.link ? `<a href="${escapeHtml(j.link)}" target="_blank" rel="noopener">Inteiro teor</a>` : ""}
          <button type="button" class="juris-link" data-juris="review">${inReview ? "🔁 Na revisão" : "🔁 Revisão espaçada"}</button>
          <button type="button" class="juris-link" data-juris="edit">Editar</button>
          <button type="button" class="study-delete-button" data-juris="delete" aria-label="Excluir julgado" title="Excluir"><svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
      </footer>
    </article>`;
  }).join("");
}
function dateOfIsoSafe(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function openJurisModal(item) {
  jurisEditingId = item ? item.id : null;
  const f = $("#jurisForm");
  if (!f) return;
  const field = (name) => f.elements.namedItem(name);
  $("#jurisModalTitle").textContent = item ? "Editar julgado" : "Novo julgado";
  $("#jurisCourtOptions").innerHTML = jurisCourts().map((c) => `<option value="${escapeHtml(c)}"></option>`).join("");
  $("#jurisSubjectOptions").innerHTML = jurisSubjects().map((s) => `<option value="${escapeHtml(s)}"></option>`).join("");
  field("court").value = item ? item.court : (jurisFilters.court || "");
  field("type").value = item ? item.type : (jurisFilters.type || "Súmula");
  field("reference").value = item ? item.reference : "";
  field("organ").value = item ? item.organ : "";
  field("date").value = item ? item.date : "";
  field("subject").value = item ? item.subject : (jurisFilters.subject || "");
  field("thesis").value = item ? item.thesis : "";
  field("keywords").value = item ? item.keywords.join(", ") : "";
  field("link").value = item ? item.link : "";
  field("notes").value = item ? item.notes : "";
  field("status").value = item ? item.status : "estudar";
  $("#jurisDeleteBtn").classList.toggle("hidden", !item);
  $("#jurisBackdrop").classList.remove("hidden");
  setTimeout(() => field("court").focus(), 30);
}
function closeJurisModal() {
  $("#jurisBackdrop")?.classList.add("hidden");
  jurisEditingId = null;
}
function submitJuris(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const value = (name) => String(f.elements.namedItem(name).value || "").trim();
  const data = {
    court: value("court").toUpperCase().length <= 5 ? value("court").toUpperCase() : value("court"),
    type: value("type"), reference: value("reference"), organ: value("organ"), date: value("date"),
    subject: value("subject"), thesis: value("thesis"),
    keywords: value("keywords").split(/[,;\n]+/).map((k) => k.trim().replace(/^#/, "")).filter(Boolean),
    link: value("link"), notes: value("notes"), status: value("status")
  };
  if (!data.reference && !data.thesis) { alert("Informe ao menos a identificação ou a tese."); return; }
  const existing = studyLibState.jurisprudence.find((j) => j.id === jurisEditingId);
  if (existing) Object.assign(existing, data);
  else studyLibState.jurisprudence.unshift({ id: makeId(), favorite: false, reviewTopicId: "", createdAt: Date.now(), ...data });
  studyLibState = normalizeStudyLib(studyLibState);
  saveStudyLib();
  closeJurisModal();
  renderJurisPanel();
  showToast(existing ? "Julgado atualizado" : "Julgado cadastrado");
}
function deleteJuris(id) {
  const item = studyLibState.jurisprudence.find((j) => j.id === id);
  if (!item || !confirm(`Excluir "${[item.court, item.reference].filter(Boolean).join(" ") || "este julgado"}"? A revisão espaçada ligada a ele, se houver, continua.`)) return false;
  studyLibState.jurisprudence = studyLibState.jurisprudence.filter((j) => j.id !== id);
  saveStudyLib();
  renderJurisPanel();
  showToast("Julgado excluído");
  return true;
}
function addJurisToReview(item) {
  if (reviewTopicExists(item.reviewTopicId)) {
    setStudiesTab("reviews");
    return;
  }
  const studyDate = today();
  const intervals = [1, 7, 15, 30, 60];
  const topic = {
    id: makeId(),
    subject: item.subject || "Jurisprudência",
    title: [item.court, item.reference].filter(Boolean).join(" · ") || item.thesis.slice(0, 80),
    studyDate,
    difficulty: "medium",
    cycleModel: "classic",
    customIntervals: intervals,
    reviews: generateReviewSchedule(studyDate, intervals),
    notes: item.thesis.slice(0, 1500),
    createdAt: new Date().toISOString()
  };
  studiesState.reviewTopics.unshift(topic);
  item.reviewTopicId = topic.id;
  saveStudies();
  saveStudyLib();
  renderJurisPanel();
  showToast("Entrou na revisão espaçada: 1, 7, 15, 30 e 60 dias");
}

function initJurisPanel() {
  const panel = $("#studiesPanelJuris");
  if (!panel) return;
  panel.addEventListener("input", (e) => {
    if (e.target.id !== "jurisSearchInput") return;
    jurisFilters.query = e.target.value;
    renderJurisPanel();
  });
  panel.addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset.jurisFilter) { jurisFilters[el.dataset.jurisFilter] = el.value; renderJurisPanel(); }
    if (el.dataset.juris === "training") { jurisFilters.training = el.checked; jurisRevealed.clear(); renderJurisPanel(); }
  });
  panel.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const card = btn.closest("[data-juris-id]");
    const item = card ? studyLibState.jurisprudence.find((j) => j.id === card.dataset.jurisId) : null;
    const action = btn.dataset.juris;
    if (action === "new") return openJurisModal(null);
    if (action === "toggle-favorites") { jurisFilters.favorites = !jurisFilters.favorites; return renderJurisPanel(); }
    if (action === "clear-filters") {
      Object.assign(jurisFilters, { query: "", court: "", type: "", subject: "", status: "", favorites: false });
      const input = $("#jurisSearchInput"); if (input) input.value = "";
      return renderJurisPanel();
    }
    if (btn.dataset.jurisStatusFilter) {
      jurisFilters.status = jurisFilters.status === btn.dataset.jurisStatusFilter ? "" : btn.dataset.jurisStatusFilter;
      return renderJurisPanel();
    }
    if (btn.dataset.jurisTag) {
      jurisFilters.query = btn.dataset.jurisTag;
      const input = $("#jurisSearchInput"); if (input) input.value = jurisFilters.query;
      return renderJurisPanel();
    }
    if (!item) return;
    if (btn.dataset.jurisStatus) { item.status = btn.dataset.jurisStatus; saveStudyLib(); return renderJurisPanel(); }
    if (action === "favorite") { item.favorite = !item.favorite; saveStudyLib(); return renderJurisPanel(); }
    if (action === "reveal") { jurisRevealed.add(item.id); return renderJurisPanel(); }
    if (action === "knew" || action === "didnt") {
      item.status = action === "knew" ? "dominado" : "revisar";
      jurisRevealed.delete(item.id);
      saveStudyLib();
      renderJurisPanel();
      return showToast(action === "knew" ? "Marcado como dominado" : "Marcado para revisar");
    }
    if (action === "review") return addJurisToReview(item);
    if (action === "edit") return openJurisModal(item);
    if (action === "delete") return deleteJuris(item.id);
  });
  $("#jurisForm")?.addEventListener("submit", submitJuris);
  $("#jurisClose")?.addEventListener("click", closeJurisModal);
  $("#jurisCancel")?.addEventListener("click", closeJurisModal);
  $("#jurisDeleteBtn")?.addEventListener("click", () => { if (jurisEditingId && deleteJuris(jurisEditingId)) closeJurisModal(); });
  $("#jurisBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeJurisModal(); });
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
  const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
  return `
    <div class="exam-plan">
      <div class="exam-plan-line">
        <span>📚 Plano: <b>${s.done}/${s.total}</b> tópicos</span>
        <span class="exam-plan-state ${s.behind ? "behind" : "ok"}">${s.behind ? plural(s.behind, "tópico atrasado", "tópicos atrasados") : "em dia"}</span>
      </div>
      <div class="exam-plan-bar"><span style="width:${pct}%"></span></div>
      <div class="exam-plan-actions">
        <button type="button" class="exam-link" data-exam="plan-tasks">Ver tarefas</button>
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
  if (action === "plan-tasks") return setStudiesTab("tasks");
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

function renderExamsPanel() {
  const panel = $("#studiesPanelExams");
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
          <p>Agende provas, registre resultados de provas e simulados e veja onde estão os pontos fracos.</p>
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
            </div>
            <div class="exam-upcoming-actions">
              ${d !== null && d <= 0 ? `<button type="button" class="secondary-button" data-exam="register">Registrar resultado</button>` : ""}
              <button type="button" class="exam-link" data-exam="edit">Editar</button>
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
              <button type="button" class="exam-link" data-exam="edit">Editar</button>
              <button type="button" class="study-delete-button" data-exam="delete" aria-label="Excluir resultado" title="Excluir"><svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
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
function deleteExam(id) {
  const exam = studyLibState.exams.find((e) => e.id === id);
  if (!exam || !confirm(`Excluir "${exam.name}"? Não dá para desfazer.`)) return false;
  studyLibState.exams = studyLibState.exams.filter((e) => e.id !== id);
  saveStudyLib();
  renderExamsPanel();
  showToast("Prova excluída");
  return true;
}
function initExamsPanel() {
  const panel = $("#studiesPanelExams");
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
    if (action && action.startsWith("plan")) return handleStudyPlanExamAction(action, exam);
    if (action === "open-edital") {
      setActiveEdital(exam.editalId);
      saveStudies();
      return setStudiesTab("edital");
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

function deleteDoneStudyTasks() {
  const done = studiesState.tasks.filter((t) => t.done && (!studiesSubjectFilter || t.subject === studiesSubjectFilter));
  if (!done.length) return;
  const scope = studiesSubjectFilter ? ` de ${studiesSubjectName(studiesSubjectFilter)}` : "";
  if (!confirm(`Excluir ${done.length === 1 ? "a tarefa concluída" : `as ${done.length} tarefas concluídas`}${scope}? Não dá para desfazer.`)) return;
  const ids = new Set(done.map((t) => t.id));
  studiesState.tasks = studiesState.tasks.filter((t) => !ids.has(t.id));
  saveStudies();
  renderStudies();
  renderCalendar();
  showToast(done.length === 1 ? "1 tarefa excluída" : `${done.length} tarefas excluídas`);
}
let studiesTab = "today";
let pomoInterval = null;

function studiesCountBadge() {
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

function studiesTodaysTasks() {
  const k = today();
  return studiesState.tasks.filter((t) => t.date === k);
}

function renderStudiesSubjects() {
  const row = $("#studiesSubjectsRow");
  const select = $("#studiesTaskSubject");
  if (!row) return;
  row.innerHTML = "";
  if (select) select.innerHTML = "";

  studiesState.subjects.forEach((sub) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "study-subject-chip" + (studiesSubjectFilter === sub.id ? " active" : "");
    chip.dataset.subjectId = sub.id;
    chip.innerHTML = `<span class="studies-r sm">r</span> <span class="study-sub-name">${sub.name}</span>`;
    chip.addEventListener("click", () => {
      studiesSubjectFilter = studiesSubjectFilter === sub.id ? null : sub.id;
      renderStudies();
    });
    const del = document.createElement("span");
    del.className = "study-subject-del";
    del.textContent = "×";
    del.title = "Excluir matéria";
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!confirm("Excluir a matéria \"" + sub.name + "\" e suas tarefas?")) return;
      studiesState.subjects = studiesState.subjects.filter((x) => x.id !== sub.id);
      studiesState.tasks = studiesState.tasks.map((t) => t.subject === sub.id ? { ...t, subject: "" } : t);
      if (studiesSubjectFilter === sub.id) studiesSubjectFilter = null;
      saveStudies();
      renderStudies();
    });
    chip.appendChild(del);
    row.appendChild(chip);

    if (select) {
      const opt = document.createElement("option");
      opt.value = sub.id;
      opt.textContent = sub.name;
      select.appendChild(opt);
    }
  });

  if (select && studiesState.subjects.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "Sem matéria (opcional)";
    select.appendChild(opt);
  }
}

function renderStudies() {
  if (currentView !== "studies") return;
  updateStudiesNavCount();
  $$("#studiesTabs .studies-tab").forEach((t) => t.classList.toggle("active", t.dataset.studiesTab === studiesTab));
  $("#studiesPanelTasks").classList.toggle("hidden", studiesTab !== "tasks");
  $("#studiesPanelToday")?.classList.toggle("hidden", studiesTab !== "today");
  if (studiesTab === "today") { renderStudiesToday(); return; }
  $("#studiesPanelReviews").classList.toggle("hidden", studiesTab !== "reviews");
  $("#studiesPanelPomodoro").classList.toggle("hidden", studiesTab !== "pomodoro");
  $("#studiesPanelStats").classList.toggle("hidden", studiesTab !== "stats");
  $("#studiesPanelNotes").classList.toggle("hidden", studiesTab !== "notes");
  $("#studiesPanelEdital").classList.toggle("hidden", studiesTab !== "edital");
  $("#studiesPanelJuris")?.classList.toggle("hidden", studiesTab !== "juris");
  $("#studiesPanelSubjects")?.classList.toggle("hidden", studiesTab !== "subjects");
  if (studiesTab === "subjects") { renderSubjectsPanel(); return; }
  $("#studiesPanelExams")?.classList.toggle("hidden", studiesTab !== "exams");
  if (studiesTab === "juris") { renderJurisPanel(); return; }
  if (studiesTab === "exams") { renderExamsPanel(); return; }
  if (studiesTab === "reviews") { renderReviewTopicsTab(); return; }
  if (studiesTab === "pomodoro") { renderPomodoro(); return; }
  if (studiesTab === "stats") { renderStudyStats(); return; }
  if (studiesTab === "notes") { renderStudyNotes(); return; }
  if (studiesTab === "edital") { renderEditalPanel(); return; }
  renderStudiesSubjects();
  $("#studiesSubtitle").textContent = studiesSubjectFilter
    ? "Filtrando por: " + studiesSubjectName(studiesSubjectFilter)
    : "Planeje sua rotina com as etapas Conhecimento, Reconhecimento e Solidificação.";

  let list = [...studiesState.tasks];
  if (studiesSubjectFilter) list = list.filter((t) => t.subject === studiesSubjectFilter);
  if (studiesTaskFilter === "pending") list = list.filter((t) => !t.done);
  if (studiesTaskFilter === "done") list = list.filter((t) => t.done);
  const beforeSearch = list.length;
  const query = normalizeSearchText(studiesSearchQuery);
  if (query) list = list.filter((t) => studyTaskMatches(t, query));
  list.sort((a, b) => (a.done === b.done ? (a.createdAt || 0) - (b.createdAt || 0) : a.done ? 1 : -1));

  const container = $("#studiesTaskList");
  const empty = $("#studiesEmptyState");
  if (!container) return;
  container.innerHTML = "";
  if (list.length === 0) {
    empty.classList.remove("hidden");
  } else {
    empty.classList.add("hidden");
  }
  // Estado vazio diferente quando é a busca que não achou nada.
  empty.querySelector("h3").textContent = query ? "Nada encontrado" : "Nenhuma tarefa de estudo";
  empty.querySelector("p").textContent = query
    ? `Nenhuma tarefa com "${studiesSearchQuery.trim()}"${beforeSearch ? " neste filtro" : ""}. Confira a grafia ou limpe a busca.`
    : "Use o campo acima para planejar sua primeira matéria com etapas.";
  const countEl = $("#studiesSearchCount");
  if (countEl) countEl.textContent = query ? (list.length === 1 ? "1 resultado" : `${list.length} resultados`) : "";
  $("#studiesSearchClear")?.classList.toggle("hidden", !studiesSearchQuery);
  const doneCount = studiesState.tasks.filter((t) => t.done && (!studiesSubjectFilter || t.subject === studiesSubjectFilter)).length;
  const bulkBtn = $("#studiesDeleteDoneBtn");
  if (bulkBtn) {
    bulkBtn.classList.toggle("hidden", studiesTaskFilter !== "done" || doneCount === 0 || Boolean(query));
    bulkBtn.textContent = doneCount === 1 ? "Excluir a concluída" : `Excluir as ${doneCount} concluídas`;
  }
  $("#studiesListTitle").textContent = studiesSubjectFilter
    ? "Tarefas de " + studiesSubjectName(studiesSubjectFilter)
    : studiesTaskFilter === "done" ? "Tarefas concluídas" : "Tarefas de estudo";

  const tagIndex = editalTagIndex();
  const holders = prepareStudiesGroups(container, list);
  list.forEach((t) => {
    const holder = holders && holders.get(t.id);
    const item = document.createElement("div");
    item.className = "task-item study-task" + (t.done ? " done" : "");
    item.dataset.studytaskid = t.id;

    const totalItems = STUDY_STAGE_KEYS.reduce((acc, k) => acc + (t.stages[k] || []).length, 0);
    const doneItems = STUDY_STAGE_KEYS.reduce((acc, k) => acc + (t.stages[k] || []).filter((i) => i.done).length, 0);
    const allDone = totalItems > 0 && doneItems === totalItems;

    const top = document.createElement("div");
    top.className = "study-task-top";
    const check = document.createElement("button");
    check.className = "check-button";
    check.setAttribute("aria-label", t.done ? "Reabrir tarefa de estudo" : "Concluir tarefa de estudo");
    check.innerHTML = t.done ? "✓" : "";
    check.addEventListener("click", () => onStudyTaskCheck(t));
    const titleWrap = document.createElement("div");
    titleWrap.className = "study-task-title-wrap";
    const title = document.createElement("h4");
    title.className = "task-name";
    title.innerHTML = highlightSearch(t.title, query);
    titleWrap.appendChild(title);
    if (t.subject) {
      const subB = document.createElement("span");
      subB.className = "study-subject-badge";
      subB.innerHTML = "r " + highlightSearch(studiesSubjectName(t.subject), query);
      titleWrap.appendChild(subB);
    }
    if (t.date) {
      const dateB = document.createElement("span");
      dateB.className = "study-date-badge";
      dateB.textContent = "📅 " + formatDate(t.date);
      titleWrap.appendChild(dateB);
    }
    // Dividido por prova, o selo da prova do grupo sobra: fica só "também em".
    titleWrap.insertAdjacentHTML("beforeend", (holder ? studyAlsoExamsHtml(holder.also) : editalTagsHtml(tagIndex, t.title)) + studyAccuracyChip(t));
    const more = document.createElement("button");
    more.className = "more-button";
    more.textContent = "⋯";
    more.setAttribute("aria-label", "Editar tarefa de estudo");
    more.addEventListener("click", () => openStudiesModal(t));
    const del = document.createElement("button");
    del.className = "study-delete-button";
    del.title = "Excluir tarefa";
    del.setAttribute("aria-label", `Excluir "${t.title}"`);
    del.innerHTML = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    del.addEventListener("click", () => deleteStudyTask(t.id));
    top.appendChild(check);
    top.appendChild(titleWrap);
    top.appendChild(del);
    top.appendChild(more);
    item.appendChild(top);
    const trail = studyTrail(t, studyTaskReviewTopic(t));
    item.insertAdjacentHTML("beforeend", studyTrailHtml(trail));
    if (!t.done && trail.kind === "stage" && trail.stageIndex === 2) {
      const q = document.createElement("button");
      q.type = "button";
      q.className = "study-send-review study-add-questions";
      q.textContent = "＋ Registrar questões";
      q.addEventListener("click", () => openStudyQuestionsModal(t));
      item.appendChild(q);
    }
    if (trail.kind === "ready" && t.done) {
      const send = document.createElement("button");
      send.type = "button";
      send.className = "study-send-review";
      send.textContent = "🔁 Mandar para as revisões";
      send.addEventListener("click", () => sendDoneTaskToReview(t));
      item.appendChild(send);
    }

    const stagesWrap = document.createElement("div");
    stagesWrap.className = "study-stages-view";
    STUDY_STAGE_KEYS.forEach((k) => {
      const items = t.stages[k] || [];
      if (!items.length) return;
      const block = document.createElement("div");
      block.className = "study-stage-view-block";
      block.dataset.stage = k;
      const head = document.createElement("div");
      head.className = "study-stage-view-head";
      const lbl = document.createElement("span");
      lbl.className = "study-stage-view-label";
      lbl.innerHTML = studyStageIcon(k) + " " + studyStageTitle(k) + " <small>(" + studyStageProgress(t, k) + ")</small>";
      const done = document.createElement("span");
      done.className = "study-stage-view-done";
      done.textContent = doneItems === totalItems && totalItems > 0 && items.every((i) => i.done) ? "✓" : "";
      head.appendChild(lbl);
      head.appendChild(done);
      block.appendChild(head);
      items.forEach((it, idx) => {
        const row = document.createElement("label");
        row.className = "study-stage-item-row";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = it.done;
        cb.addEventListener("change", () => {
          it.done = cb.checked;
          onStudyStageItemChanged(t);
        });
        const txt = document.createElement("span");
        txt.innerHTML = highlightSearch(it.text, query);
        txt.classList.toggle("struck", it.done);
        row.appendChild(cb);
        row.appendChild(txt);
        block.appendChild(row);
      });
      stagesWrap.appendChild(block);
    });
    item.appendChild(stagesWrap);

    if (allDone && !t.done) {
      const autoNote = document.createElement("div");
      autoNote.className = "study-all-done";
      autoNote.textContent = "Todas as etapas concluídas ✓";
      item.appendChild(autoNote);
    }

    (holder ? holder.box : container).appendChild(item);
  });
}

function openStudiesModal(task) {
  const backdrop = $("#studiesModalBackdrop");
  if (!backdrop) return;
  $("#studiesModalTitle").textContent = task ? "Editar tarefa de estudo" : "Nova tarefa de estudo";
  $("#studiesTaskId").value = task ? task.id : "";
  $("#studiesTaskTitle").value = task ? task.title : "";
  $("#studiesTaskDate").value = task ? task.date || "" : "";
  fillStudiesExamSelect(task);
  $("#deleteStudiesTaskBtn")?.classList.toggle("hidden", !task);
  renderStudiesSubjects();
  const subSelect = $("#studiesTaskSubject");
  if (subSelect && task && task.subject) subSelect.value = task.subject;

  document.querySelectorAll(".studies-stage-block").forEach((block) => {
    const stage = block.dataset.stage;
    const container = block.querySelector(".studies-stage-items");
    container.innerHTML = "";
    const items = task ? (task.stages[stage] || []) : [];
    items.forEach((it) => appendStudyStageItem(container, it.text, it.done, studyPieceWhen(it)));
    if (container.children.length === 0) appendStudyStageItem(container, "", false);
  });

  backdrop.classList.remove("hidden");
}

function appendStudyStageItem(container, text, done, when) {
  const row = document.createElement("div");
  row.className = "study-stage-modal-item";
  // Dia/bloco/horário marcados na rotina continuam ao salvar o assunto.
  if (when && Object.keys(when).length) row.dataset.when = JSON.stringify(when);
  row.innerHTML = `
    <input type="checkbox" class="study-stage-cb" ${done ? "checked" : ""} title="Marcar como concluído" />
    <input type="text" class="study-stage-txt" maxlength="120" placeholder="Item da etapa..." value="${(text || "").replace(/"/g, "&quot;")}" />
    <button type="button" class="study-stage-remove" title="Remover item">×</button>
  `;
  row.querySelector(".study-stage-remove").addEventListener("click", () => row.remove());
  container.appendChild(row);
}

function collectStudiesModalData() {
  const stages = {};
  document.querySelectorAll(".studies-stage-block").forEach((block) => {
    const stage = block.dataset.stage;
    const items = [];
    block.querySelectorAll(".study-stage-modal-item").forEach((r) => {
      const txt = r.querySelector(".study-stage-txt").value.trim();
      if (txt) items.push({ text: txt, done: r.querySelector(".study-stage-cb").checked, ...(r.dataset.when ? JSON.parse(r.dataset.when) : {}) });
    });
    stages[stage] = items;
  });
  return stages;
}

function submitStudiesTask(e) {
  e.preventDefault();
  const id = $("#studiesTaskId").value;
  const title = $("#studiesTaskTitle").value.trim();
  if (!title) return;
  const subject = $("#studiesTaskSubject").value || "";
  const date = $("#studiesTaskDate").value || "";
  const examId = $("#studiesTaskExam") ? $("#studiesTaskExam").value : "";
  const stages = collectStudiesModalData();
  const hasAnyItems = STUDY_STAGE_KEYS.some((k) => stages[k].length > 0);

  if (id) {
    const t = studiesState.tasks.find((x) => x.id === id);
    if (t) {
      t.title = title;
      t.subject = subject;
      t.date = date;
      t.examId = examId;
      t.stages = stages;
    }
  } else {
    studiesState.tasks.push({
      id: makeId(),
      title,
      subject,
      date,
      examId,
      done: false,
      createdAt: Date.now(),
      stages
    });
  }
  closeStudiesModal();
  saveStudies();
  renderStudies();
  renderCalendar();
}

function closeStudiesModal() {
  const backdrop = $("#studiesModalBackdrop");
  if (backdrop) backdrop.classList.add("hidden");
}

function addStudiesSubject() {
  const name = prompt("Nome da nova matéria:");
  if (!name || !name.trim()) return;
  studiesState.subjects.push({ id: makeId(), name: name.trim(), color: "amber" });
  saveStudies();
  renderStudies();
  renderStudiesSubjects();
}

function addQuickStudyTask() {
  const input = $("#studiesQuickInput");
  const title = input.value.trim();
  if (!title) return;
  studiesState.tasks.push({
    id: makeId(),
    title,
    subject: studiesSubjectFilter || "",
    date: "",
    done: false,
    createdAt: Date.now(),
    stages: defaultStudyStages()
  });
  input.value = "";
  saveStudies();
  renderStudies();
  renderCalendar();
}

function setStudiesTab(tab) {
  studiesTab = tab;
  if (tab === "pomodoro" && !studiesState.pomodoro.remaining) {
    studiesState.pomodoro.remaining = studiesState.pomodoro.mode === "short" ? 5 * 60 : 25 * 60;
  }
  saveStudies();
  renderStudies();
}

function pomoLiveTotal() {
  const max = studiesState.pomodoro.mode === "short" ? 5 * 60 : 25 * 60;
  return studiesState.pomodoro.remaining || max;
}

function renderPomodoro() {
  updatePomoButtons();
  updatePomoDisplay();
}

function pomoModeMax() {
  return studiesState.pomodoro.mode === "short" ? 5 * 60 : 25 * 60;
}

function updatePomoButtons() {
  $$("#studiesPanelPomodoro .pomo-mode").forEach((b) => {
    b.classList.toggle("active", b.dataset.pomoMode === studiesState.pomodoro.mode);
  });
  const btn = $("#pomoToggleBtn");
  if (btn) {
    if (studiesState.pomodoro.running) {
      btn.innerHTML = "Pausar";
    } else {
      btn.innerHTML = studiesState.pomodoro.remaining > 0 && studiesState.pomodoro.remaining < pomoModeMax() ? "Retomar" : "Iniciar Ciclo";
    }
  }
  $("#pomoStatusLabel").textContent = studiesState.pomodoro.running
    ? (studiesState.pomodoro.mode === "short" ? "Pausa curta em andamento…" : "Foco total ativado")
    : "Pronto para iniciar";
}

function setPomoMode(mode) {
  stopPomo();
  studiesState.pomodoro.mode = mode;
  studiesState.pomodoro.remaining = mode === "short" ? 5 * 60 : 25 * 60;
  saveStudies();
  renderStudies();
}

function stopPomo() {
  if (pomoInterval) { clearInterval(pomoInterval); pomoInterval = null; }
  studiesState.pomodoro.running = false;
}

function togglePomo() {
  if (studiesState.pomodoro.running) {
    stopPomo();
  } else {
    if (!studiesState.pomodoro.remaining) {
      studiesState.pomodoro.remaining = pomoModeMax();
    }
    studiesState.pomodoro.running = true;
    pomoInterval = setInterval(() => {
      studiesState.pomodoro.remaining = (studiesState.pomodoro.remaining || 0) - 1;
      if (studiesState.pomodoro.remaining <= 0) {
        const wasShort = studiesState.pomodoro.mode === "short";
        stopPomo();
        if (!wasShort) logPomodoroSession(25);
        studiesState.pomodoro.mode = wasShort ? "work" : "short";
        studiesState.pomodoro.remaining = pomoModeMax();
        saveStudies();
        if (!wasShort && "Notification" in window && Notification.permission === "granted") {
          new Notification("Ritmo Pomodoro", { body: "Ciclo de foco concluído! Pausa de 5 min." });
        }
        if (studiesTab === "stats") renderStudyStats();
      }
      updatePomoDisplay();
    }, 1000);
  }
  saveStudies();
  renderStudies();
}

function resetPomo() {
  stopPomo();
  studiesState.pomodoro.remaining = pomoModeMax();
  saveStudies();
  renderStudies();
}

function updatePomoDisplay() {
  const ring = $("#pomoRing");
  const total = pomoModeMax();
  const rem = Math.max(0, studiesState.pomodoro.remaining || 0);
  if (ring) {
    const frac = total > 0 ? rem / total : 0;
    ring.style.background = `conic-gradient(#f59e0b 0% ${frac * 100}%, #f1e6c8 ${frac * 100}% 100%)`;
  }
  const el = $("#pomoTimerDisplay");
  if (el) {
    const m = Math.floor(rem / 60);
    const s = rem % 60;
    el.textContent = String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }
}

function logPomodoroSession(minutes) {
  studiesState.pomodoroLog.push({ date: todayKey(), minutes });
}

// ==================== Estudos · Estatísticas ====================
function last7Days() {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    days.push(d.getFullYear() + "-" + mm + "-" + dd);
  }
  return days;
}

function pomodorosOn(dateKey) {
  return studiesState.pomodoroLog.filter((p) => p.date === dateKey);
}

function studyStreak() {
  let streak = 0;
  const d = new Date();
  for (;;) {
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const key = d.getFullYear() + "-" + mm + "-" + dd;
    if (pomodorosOn(key).length > 0) {
      streak++;
      d.setDate(d.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

function studySubjectStats() {
  return studiesState.subjects.map((sub) => {
    const tasks = studiesState.tasks.filter((t) => t.subject === sub.id);
    const done = tasks.filter((t) => t.done).length;
    let stageItems = 0, stageDone = 0;
    tasks.forEach((t) => {
      STUDY_STAGE_KEYS.forEach((k) => {
        const items = t.stages[k] || [];
        stageItems += items.length;
        stageDone += items.filter((i) => i.done).length;
      });
    });
    return {
      id: sub.id, name: sub.name,
      tasksDone: done, tasksTotal: tasks.length,
      pct: stageItems > 0 ? Math.round((stageDone / stageItems) * 100) : 0
    };
  });
}

function renderStudyStats() {
  const today = pomodorosOn(todayKey());
  const week = last7Days().flatMap((d) => pomodorosOn(d));
  const todayMin = today.reduce((s, p) => s + p.minutes, 0);
  const weekMin = week.reduce((s, p) => s + p.minutes, 0);

  const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  setText("statPomosToday", String(today.length));
  setText("statMinutesToday", todayMin + " min focados hoje");
  setText("statPomosWeek", String(week.length));
  setText("statMinutesWeek", weekMin + " min focados na semana");
  setText("statStreak", String(studyStreak()));
  setText("statStreakLabel", studyStreak() === 1 ? "dia seguido" : "dias seguidos");

  const allTasks = studiesState.tasks;
  const doneTasks = allTasks.filter((t) => t.done).length;
  setText("statTasksDone", doneTasks + "/" + allTasks.length + " tarefas concluídas");

  const chart = document.getElementById("statWeekChart");
  if (chart) {
    chart.innerHTML = "";
    const days = last7Days();
    const maxCount = Math.max(1, ...days.map((d) => pomodorosOn(d).length));
    days.forEach((d) => {
      const count = pomodorosOn(d).length;
      const col = document.createElement("div");
      col.className = "stat-bar-col";
      const bar = document.createElement("div");
      bar.className = "stat-bar";
      bar.style.height = (count > 0 ? Math.max(8, (count / maxCount) * 60) : 2) + "px";
      const label = document.createElement("span");
      label.textContent = new Intl.DateTimeFormat("pt-BR", { weekday: "narrow" }).format(new Date(d + "T12:00:00"));
      col.appendChild(bar);
      col.appendChild(label);
      chart.appendChild(col);
    });
  }

  const subjectsWrap = document.getElementById("statSubjects");
  if (subjectsWrap) {
    subjectsWrap.innerHTML = "";
    const stats = studySubjectStats();
    if (!stats.length) {
      subjectsWrap.innerHTML = "<p class='food-empty'>Adicione matérias na aba Tarefas para ver o progresso por matéria.</p>";
    } else {
      stats.forEach((s) => {
        const row = document.createElement("div");
        row.className = "stat-subject-row";
        row.innerHTML =
          "<span class='stat-subject-name'>" + escapeHtml(s.name) + "</span>" +
          "<div class='track'><div class='fill' style='width:" + s.pct + "%;background:#d97706;'></div></div>" +
          "<span class='stat-subject-val'>" + s.tasksDone + "/" + s.tasksTotal + "</span>";
        subjectsWrap.appendChild(row);
      });
    }
  }
}

// ==================== Estudos · Notas ====================
function renderStudyNotesSubjectSelect() {
  const select = document.getElementById("noteSubjectSelect");
  if (!select) return;
  const current = select.value;
  select.innerHTML = "<option value=''>Geral</option>" + studiesState.subjects.map((s) => "<option value='" + s.id + "'>" + escapeHtml(s.name) + "</option>").join("");
  if ([...select.options].some((o) => o.value === current)) select.value = current;
}

function renderStudyNotes() {
  renderStudyNotesSubjectSelect();
  const list = document.getElementById("notesList");
  if (!list) return;
  list.innerHTML = "";
  const notes = studiesState.notes.slice().sort((a, b) => b.updatedAt - a.updatedAt);
  if (!notes.length) {
    list.innerHTML = "<p class='food-empty'>Nenhuma anotação ainda. Escreva acima e clique em Salvar.</p>";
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
  renderStudyNotes();
  showToast("Anotação salva.");
}

function deleteStudyNote(id) {
  if (!confirm("Remover esta anotação?")) return;
  studiesState.notes = studiesState.notes.filter((n) => n.id !== id);
  saveStudies();
  renderStudyNotes();
}

// ==================== Estudos · Editais prontos ====================
// Conteúdo programático dos editais que a usuária mandou (TCE-SP 2026,
// Transpetro 2026 e o PSS 2025 da ANPD), já separado por matéria e com a
// prioridade de cada tema. Entram como um edital salvo comum (aba Edital) e,
// quando há data, como prova agendada ligada a ele. A prioridade é uma
// estimativa pelo peso no edital e pelo histórico da banca.
const EDITAL_PACKS = [
  {
    id: "pack-tcesp-2026-direito",
    short: "TCE-SP",
    examName: "TCE-SP 2026 · Auditor de Controle Externo (Direito)",
    banca: "VUNESP",
    localSubject: "Leis estaduais de SP",
    exam: { name: "TCE-SP · Auditor de Controle Externo (Direito)", board: "VUNESP", date: "2026-10-11", time: "08:00", place: "São Paulo" },
    summary: "Prova em 11/10/2026. Manhã: 80 questões (20 de conhecimentos gerais e 60 específicas). Tarde: prova escrita com 2 estudos de caso, 4 horas. Todas as leis e a jurisprudência com as atualizações até a publicação do edital.",
    topics: [
      ["Língua Portuguesa", "Interpretação de texto, sinônimos e sentido das palavras", "alta", "Maior bloco dos conhecimentos gerais."],
      ["Língua Portuguesa", "Concordância, regência e crase", "alta", "Cobrança constante da VUNESP."],
      ["Língua Portuguesa", "Pontuação, colocação pronominal e classes de palavras", "media", ""],
      ["Raciocínio Lógico", "Proposições, conectivos, quantificadores e negação", "media", ""],
      ["Raciocínio Lógico", "Argumentação e sequências numéricas ou figurais", "baixa", ""],
      ["Ética Pública e Integridade", "Lei 12.813/2013: conflito de interesses e ética no serviço público", "media", ""],
      ["Ética Pública e Integridade", "Integridade e compliance: UNCAC e princípios da OCDE nas contratações", "baixa", ""],
      // Leis locais (estaduais de SP e normas do próprio TCE-SP), uma por assunto.
      ["Leis estaduais de SP", "LC estadual 709/1993: Lei Orgânica do TCE-SP", "alta", "Base do trabalho do auditor e do estudo de caso.",
        { k: ["Ler a LC 709/1993: competências, jurisdição e organização do Tribunal", "Ler a parte de julgamento de contas, sanções e recursos"], r: ["Mapa: tipos de processo, prazos e recursos"], s: ["Questões VUNESP sobre a Lei Orgânica do TCE-SP"] }],
      ["Leis estaduais de SP", "Regimento Interno do TCE-SP", "media", "",
        { k: ["Ler o Regimento Interno: composição, Tribunal Pleno, Câmaras e tramitação"], r: ["Resumo: o que é do Pleno e o que é das Câmaras"], s: ["Questões sobre o Regimento Interno"] }],
      ["Leis estaduais de SP", "Instruções nº 1/2024 do TCE-SP", "media", "",
        { k: ["Ler as Instruções nº 1/2024 do TCE-SP"], r: ["Tabela: o que cada órgão envia ao Tribunal e em que prazo"], s: ["Questões sobre as Instruções"] }],
      ["Leis estaduais de SP", "Lei estadual 10.261/1968: deveres, proibições e responsabilidades do servidor", "media", "Estatuto dos servidores públicos civis de SP.",
        { k: ["Ler os capítulos de deveres, proibições e responsabilidades da Lei 10.261/1968"], r: ["Lista: deveres × proibições × penalidades"], s: ["Questões sobre o Estatuto dos servidores de SP"] }],
      ["Leis estaduais de SP", "Decreto estadual 69.328/2025: Código de Ética da Administração de SP", "media", "",
        { k: ["Ler o Decreto 69.328/2025 (Código de Ética da Administração direta e autárquica)"], r: ["Resumo: deveres, vedações e comissões de ética"], s: ["Questões de ética pública"] }],
      ["Leis estaduais de SP", "Código de Ética do TCE-SP", "media", "",
        { k: ["Ler o Código de Ética do TCE-SP"], r: ["Comparar com o Código de Ética estadual: o que muda"], s: ["Questões de ética no TCE-SP"] }],
      ["Leis estaduais de SP", "Decreto estadual 67.683/2023: Plano Estadual de Promoção de Integridade", "baixa", "",
        { k: ["Ler o Decreto 67.683/2023"], r: ["Resumo: eixos e instrumentos do Plano de Integridade"], s: ["Questões de integridade e compliance"] }],
      ["Leis estaduais de SP", "Lei estadual 10.177/1998: processo administrativo em SP", "media", "Cobrada junto com a Lei federal 9.784/1999.",
        { k: ["Ler a Lei 10.177/1998 (processo administrativo estadual)"], r: ["Quadro comparativo: Lei 10.177/1998 × Lei 9.784/1999 (prazos, recursos, anulação)"], s: ["Questões de processo administrativo"] }],
      ["Leis estaduais de SP", "Constituição de SP: controle de constitucionalidade estadual e controle externo", "media", "",
        { k: ["Ler na Constituição de SP a fiscalização contábil e financeira e a ação direta no TJ-SP"], r: ["Resumo: legitimados, parâmetro e objeto da ADI estadual"], s: ["Questões de controle estadual e de controle externo em SP"] }],
      ["Direito Constitucional", "Sistemas de controle: arts. 70 a 75 da CF", "alta", ""],
      ["Direito Constitucional", "Controle de constitucionalidade: difuso e concentrado", "alta", ""],
      ["Direito Constitucional", "Fiscalização pelo Legislativo e Tribunais de Contas; MP de Contas", "alta", ""],
      ["Direito Constitucional", "Organização do Estado, repartição de competências e intervenção", "alta", ""],
      ["Direito Constitucional", "Administração Pública na CF: princípios, servidores, remuneração e previdência", "alta", ""],
      ["Direito Constitucional", "Processo legislativo e espécies normativas", "media", ""],
      ["Direito Constitucional", "Direitos fundamentais, remédios constitucionais e direitos políticos", "media", ""],
      ["Direito Constitucional", "Poder Executivo, Poder Judiciário, ordem social e ordem econômica", "baixa", ""],
      ["Direito Administrativo", "Licitações e contratos (Lei 14.133/2021) e controle prévio pelos Tribunais de Contas", "alta", "Tema central da fiscalização e do estudo de caso."],
      ["Direito Administrativo", "Terceiro setor: OS, OSCIP, MROSC, convênios e contratos de gestão", "alta", "Repasses ao terceiro setor são foco do TCE-SP."],
      ["Direito Administrativo", "Controle da Administração e responsabilidade civil do Estado", "alta", ""],
      ["Direito Administrativo", "Atos administrativos: elementos, vícios, convalidação, revogação e invalidação", "media", ""],
      ["Direito Administrativo", "Organização administrativa, estatais (Lei 13.303/2016) e consórcios públicos", "media", ""],
      ["Direito Administrativo", "Servidores públicos: concurso, estabilidade, regime disciplinar, PAD e aposentadoria", "media", ""],
      ["Direito Administrativo", "Concessões, permissões e PPPs (Leis 8.987/1995 e 11.079/2004)", "media", ""],
      ["Direito Administrativo", "Processo administrativo federal: Lei 9.784/1999", "media", ""],
      ["Direito Administrativo", "Lei Anticorrupção (12.846/2013) e responsabilidade de prefeitos (DL 201/1967)", "media", ""],
      ["Direito Administrativo", "LINDB, LAI e LGPD na Administração", "media", ""],
      ["Direito Administrativo", "Poderes administrativos, poder de polícia e sanções", "media", ""],
      ["Direito Administrativo", "Intervenção na propriedade, desapropriação e bens públicos", "baixa", ""],
      ["Direito Administrativo", "Serviços públicos: usuário (Lei 13.460/2017), SUS, educação e saneamento", "baixa", ""],
      ["Direito Financeiro", "LRF: despesa com pessoal, limites, metas fiscais e fim de mandato", "alta", ""],
      ["Direito Financeiro", "Lei 4.320/1964: receita, despesa, estágios, restos a pagar e créditos adicionais", "alta", ""],
      ["Direito Financeiro", "Orçamento: PPA, LDO, LOA, princípios e emendas parlamentares impositivas", "alta", ""],
      ["Direito Financeiro", "Controle interno e externo da execução orçamentária", "alta", ""],
      ["Direito Financeiro", "Precatórios: art. 100 da CF e arts. 33 e 97 do ADCT", "media", ""],
      ["Direito Financeiro", "Operações de crédito, dívida pública e transferências voluntárias", "media", ""],
      ["Direito Tributário", "Limitações ao poder de tributar e imunidades", "alta", ""],
      ["Direito Tributário", "Crédito tributário: lançamento, suspensão, extinção e exclusão", "alta", ""],
      ["Direito Tributário", "Obrigação e responsabilidade tributária", "media", ""],
      ["Direito Tributário", "Competência, espécies tributárias e repartição de receitas", "media", ""],
      ["Direito Tributário", "Administração tributária, dívida ativa e certidões", "baixa", ""],
      ["Direito Penal", "Crimes contra a Administração Pública (CP, arts. 312 a 337-A)", "alta", ""],
      ["Direito Penal", "Crimes contra as finanças públicas (CP, arts. 359-A a 359-H) e Lei 10.028", "alta", ""],
      ["Direito Civil e Empresarial", "Negócio jurídico, invalidade, prescrição e decadência", "media", ""],
      ["Direito Civil e Empresarial", "Contratos no Código Civil e boa-fé objetiva", "media", ""],
      ["Direito Civil e Empresarial", "Responsabilidade civil e teorias do dano", "media", ""],
      ["Direito Civil e Empresarial", "LC 95/1998: elaboração e redação das leis", "media", ""],
      ["Direito Civil e Empresarial", "Posse, propriedade, parcelamento do solo, Reurb e condomínios", "baixa", ""],
      ["Direito Civil e Empresarial", "Recuperação judicial, falência e LC 123/2006", "baixa", ""],
      ["Estudo de Caso", "Estudo de caso: estrutura da resposta e treino com casos de fiscalização", "alta", "Prova escrita eliminatória à tarde."]
    ]
  },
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
    id: "pack-anpd-2025-base",
    short: "ANPD",
    examName: "ANPD · base de estudo (edital do PSS 2025)",
    banca: "IADES",
    exam: null,
    summary: "Base para o concurso previsto: edital do Processo Seletivo Simplificado 1/2025 (IADES). 50 questões: Português e Redação Oficial (8), Legislação Administrativa (8), Cidadania (4) e Conhecimentos Específicos (30, peso 2). O edital do concurso pode trazer outro conteúdo.",
    topics: [
      ["Proteção de Dados (LGPD)", "LGPD: conceitos, princípios e hipóteses legais de tratamento", "alta", "Núcleo dos conhecimentos específicos."],
      ["Proteção de Dados (LGPD)", "Direitos dos titulares e obrigações de controladores e operadores", "alta", ""],
      ["Proteção de Dados (LGPD)", "Encarregado, governança de privacidade e RIPD", "alta", ""],
      ["Proteção de Dados (LGPD)", "Incidentes de segurança e comunicação à ANPD e aos titulares", "alta", ""],
      ["Proteção de Dados (LGPD)", "Transferência internacional de dados e cláusulas-padrão", "alta", ""],
      ["Proteção de Dados (LGPD)", "Tratamento de dados pelo Poder Público", "alta", ""],
      ["Proteção de Dados (LGPD)", "Sanções, dosimetria e processo fiscalizatório e sancionador da ANPD", "alta", ""],
      ["Proteção de Dados (LGPD)", "Competências da ANPD, resoluções e guias orientativos", "alta", ""],
      ["Proteção de Dados (LGPD)", "Agentes de tratamento de pequeno porte", "media", ""],
      ["Proteção de Dados (LGPD)", "Marco Civil da Internet, LAI e CDC na interface com a LGPD", "media", ""],
      ["Regulação", "Teoria da regulação, captura e análise de impacto regulatório", "media", ""],
      ["Regulação", "Lei 13.460/2017: direitos dos usuários de serviços públicos", "baixa", ""],
      ["Segurança da Informação", "ISO/IEC 27001, 27002 e 29151, criptografia e resposta a incidentes", "media", ""],
      ["Segurança da Informação", "Gestão de riscos", "baixa", ""],
      ["Inteligência Artificial", "Inteligência artificial e proteção de dados pessoais", "media", ""],
      ["Políticas Públicas", "Ciclo de políticas públicas, indicadores e uso de evidências", "baixa", ""],
      ["Políticas Públicas", "Estatística básica e análise de dados", "baixa", ""],
      ["Língua Portuguesa", "Interpretação, reescrita e coesão", "media", ""],
      ["Língua Portuguesa", "Redação oficial (Manual da Presidência da República)", "media", ""],
      ["Legislação Administrativa", "Lei 9.784/1999 e Lei 8.112/1990", "media", ""],
      ["Legislação Administrativa", "Lei 14.133/2021 e Decretos 11.246/2022 e 10.024/2019", "media", ""],
      ["Cidadania", "CF, Títulos I e II", "baixa", ""],
      ["Cidadania", "Ética, integridade, assédio e discriminação no serviço público federal", "baixa", ""]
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

// Atalho: só as leis locais do edital viram tarefas, sem escolher uma a uma.
function addEditalPackLocalLaws(packId) {
  const pack = EDITAL_PACKS.find((p) => p.id === packId && p.localSubject);
  if (!pack) return 0;
  const edital = addEditalPack(packId);
  let added = 0;
  edital.topics.forEach((t) => {
    if (t.subject !== pack.localSubject) return;
    if (!studyTopicExists(t.subject, t.title)) {
      studiesState.tasks.push({
        id: makeId(), title: t.title, subject: ensureStudySubject(t.subject), date: "", done: false,
        createdAt: Date.now(), planId: "", reviewTopicId: "", questions: [], stages: editalTopicStages(t.title)
      });
      added++;
    }
    t.added = true;
  });
  setActiveEdital(pack.id);
  editalSelectedTopics.clear();
  saveStudies();
  return added;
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
        (pack.localSubject ? "<button type='button' class='secondary-button' data-edital-pack-local='" + pack.id + "'>⚖️ Só as leis de SP como tarefas</button>" : "") +
        "<button type='button' class='" + (added ? "secondary-button" : "primary-button") + "' data-edital-pack='" + pack.id + "'>" + (added ? "Abrir" : "＋ Adicionar") + "</button>" +
        "</div>" +
        "</div>";
    }).join("") +
    "</div>";
  wrap.querySelectorAll("[data-edital-pack-local]").forEach((btn) => btn.addEventListener("click", () => {
    const added = addEditalPackLocalLaws(btn.dataset.editalPackLocal);
    renderEditalPanel();
    renderCalendar();
    showToast(added
      ? `${added} ${added === 1 ? "lei virou tarefa" : "leis viraram tarefas"} em "Leis estaduais de SP", com as 3 etapas.`
      : "As leis de SP já estavam nas suas tarefas.");
  }));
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
    h.topics.forEach((t) => {
      const key = normalizeSearchText(t.title);
      const list = index.get(key) || [];
      if (!list.some((x) => x.label === label)) list.push({ label, priority: t.priority, editalId: h.id });
      index.set(key, list);
    });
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
      createdAt: Date.now(),
      stages: editalTopicStages(t.title)
    });
    added++;
  });
  const addedCount = added;
  setActiveEdital(analysis.id); // atualiza o espelho com os tópicos marcados como tarefa
  editalSelectedTopics.clear();
  studiesSubjectFilter = null;
  setStudiesTab("tasks");
  showToast(addedCount + " tópico(s) viraram tarefas. Abra cada uma para escolher o dia.");
}

// ==================== Estudos · Hoje ====================
// Primeira aba dos Estudos: o que fazer agora, no método de sempre (etapas e
// revisões). Mostra a contagem das provas, a fila de revisões, os assuntos em
// andamento com o próximo item, os próximos temas da prova mais próxima, a
// reta final (temas fracos perto da prova) e o caderno de erros.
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
  const task = studyTaskByTitle(topic.title);
  const review = (task && studyTaskReviewTopic(task)) || studyTopicByTitle(topic.title);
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
    ? `<ul class="hj-list">${reviews.slice(0, 8).map(({ topic, review, stageIndex }) => `
        <li class="${review.dueDate < now ? "late" : ""}">
          <div><b>${escapeHtml(topic.title)}</b><small>${escapeHtml(topic.subject)} · ${escapeHtml(review.stage)} · ${review.dueDate < now ? "atrasada desde " + escapeHtml(formatDate(review.dueDate)) : "hoje"}</small></div>
          <button type="button" class="hj-btn primary" data-hj-review="${escapeHtml(topic.id)}|${stageIndex}">Revisar</button>
        </li>`).join("")}</ul>${reviews.length > 8 ? `<p class="hj-more">e mais ${reviews.length - 8} na aba Revisões.</p>` : ""}`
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
      }).join("")}</ul>${doing.length > 6 ? `<p class="hj-more">e mais ${doing.length - 6} na aba Tarefas.</p>` : ""}`
    : `<p class="hj-empty">Nenhum assunto em andamento. Escolha um dos próximos temas abaixo ou crie um em Tarefas.</p>`;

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
        <p class="hj-empty">Adicione um edital pronto (TCE-SP, Transpetro, ANPD) ou analise o seu na aba Edital.</p>
        <button type="button" class="hj-btn primary" data-hj-tab="edital">Abrir editais</button>
      </section>`;
  }

  // 5. Caderno de erros
  const errors = studyErrorNotes("");
  const errorsHtml = `
    <section class="hj-card">
      <div class="hj-card-head"><h3>Caderno de erros</h3><span>${errors.length ? errors.length + (errors.length === 1 ? " anotação" : " anotações") : ""}</span></div>
      ${studyErrorNotesHtml(errors, 3)}
      ${errors.length > 3 ? `<button type="button" class="hj-btn" data-hj-tab="subjects">Ver por matéria</button>` : ""}
    </section>`;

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
      ${errorsHtml}
    </div>`;
}

// "Começar" um tema do edital: vira assunto (se ainda não for) com data de hoje.
function startEditalTopic(editalId, index) {
  const edital = studiesState.editalHistory.find((h) => h.id === editalId);
  const topic = edital && edital.topics[index];
  if (!topic) return;
  let task = studyTaskByTitle(topic.title);
  if (!task) {
    task = { id: makeId(), title: topic.title, subject: ensureStudySubject(topic.subject), date: today(), done: false, createdAt: Date.now(), planId: "", reviewTopicId: "", questions: [], stages: editalTopicStages(topic.title) };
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
  });
}
// ==================== Estudos · Matérias ====================
// Painel por matéria: quantos assuntos estão em cada parada da trilha
// (Conhecimento, Reconhecimento, Solidificação, em revisão, dominado), revisões
// atrasadas, como foram as revisões e julgados. Tocar numa matéria mostra os
// assuntos em colunas. Só lê os dados de Tarefas, Revisões e Jurisprudência.
const SUBJECT_COLUMNS = [
  ["k", "Conhecimento"],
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
    <div class="studies-top">
      <div class="studies-brand">
        <span class="studies-r lg">r</span>
        <div>
          <h2>Matérias</h2>
          <p>Onde cada assunto está na trilha: etapas, revisões e dominados.</p>
        </div>
      </div>
    </div>
    ${editais.length ? `<div class="subj-filters" role="group" aria-label="Filtrar por edital">${chip("", "Todas")}${editais.map((h) => chip(h.id, (h.short ? "🔥 " + h.short : editalDisplayName(h)))).join("")}</div>` : ""}`;

  const open = subjectsPanelOpen && groups.find((g) => g.name === subjectsPanelOpen);
  if (open) { panel.innerHTML = head + renderSubjectDetail(open); return; }
  subjectsPanelOpen = "";

  if (!all.some((g) => g.items.length)) {
    panel.innerHTML = head + `<div class="empty-state"><span>🗂️</span><h3>Nenhum assunto ainda</h3><p>Crie tarefas de estudo (ou adicione os temas de um edital) e elas aparecem aqui, separadas por matéria.</p></div>`;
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
      <td class="num">${st.accuracy.total ? `<span class="study-acc-chip ${studyAccuracyClass(st.accuracy.pct)}">${st.accuracy.pct}%</span> <small class="subj-counts">${st.accuracy.total} questões</small>` : "—"}</td>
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
    if (!item.task) return openReviewTopicModal(item.topic);
  }
  if (item.task) return openStudiesModal(item.task);
  if (item.topic) openReviewTopicModal(item.topic);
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
      return setStudiesTab("edital");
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
  if (!notes.length) return `<p class="study-errors-empty">Nada anotado ainda. O que você escrever em "O que você errou?" nas questões e nas revisões "mais ou menos" ou "fui mal" aparece aqui.</p>`;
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
let reviewActiveFilter = "today";
let currentEditingReviewTopicId = null;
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

function renderReviewTopicsTab() {
  updateReviewTabBadge();
  const stats = getReviewStats();

  const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  setText("reviewStatToday", stats.todayCount);
  setText("reviewStatTodaySub", stats.todayCount === 0 ? "Nenhuma pendente" : (stats.todayCount === 1 ? "1 revisão hoje" : stats.todayCount + " revisões hoje"));
  setText("reviewStatOverdue", stats.overdueCount);
  setText("reviewStatOverdueSub", stats.overdueCount === 0 ? "Tudo em dia 🎉" : (stats.overdueCount === 1 ? "1 revisão atrasada" : stats.overdueCount + " atrasadas"));
  setText("reviewStatWeek", stats.weekCount);
  setText("reviewStatTopics", stats.totalTopics + " tópicos cadastrados");
  const reminderInput = document.getElementById("reviewReminderTime");
  if (reminderInput && document.activeElement !== reminderInput) reminderInput.value = studiesState.reviewReminderTime;
  setText("reviewReminderHint", !studiesState.reviewReminderTime
    ? "Aviso desligado."
    : isPushEnabledHere()
      ? "Chega por notificação nos dias com revisão, mesmo com o app fechado."
      : "Para receber com o app fechado, ative \"Lembretes no aparelho\" no menu.");

  $$("#reviewFilterWrap .filter").forEach((btn) => btn.classList.toggle("active", btn.dataset.reviewFilter === reviewActiveFilter));

  const contentArea = $("#reviewContentArea");
  if (!contentArea) return;
  contentArea.innerHTML = "";
  const todayStr = today();

  if (reviewActiveFilter === "all" || reviewActiveFilter === "completed") {
    let topicsList = studiesState.reviewTopics.slice();
    if (reviewActiveFilter === "completed") {
      topicsList = topicsList.filter((t) => t.reviews.length > 0 && t.reviews.every((r) => r.done));
    }
    if (!topicsList.length) {
      contentArea.innerHTML = "<div class='empty-state'><span>📚</span><h3>Nenhum tópico aqui</h3><p>Cadastre um tópico de estudo para começar o ciclo de revisão espaçada.</p></div>";
      return;
    }
    topicsList.forEach((topic) => {
      const doneCount = topic.reviews.filter((r) => r.done).length;
      const card = document.createElement("div");
      card.className = "review-action-card";
      card.innerHTML =
        "<div class='review-action-left'>" +
        "<span class='review-stage-tag'>" + doneCount + "/" + topic.reviews.length + "</span>" +
        "<div class='review-info-main'>" +
        "<span class='review-subject-pill'>" + escapeHtml(topic.subject) + "</span>" +
        "<h4 class='review-topic-title'>" + escapeHtml(topic.title) + "</h4>" +
        "<div class='review-meta-line'><span>📅 Estudado em " + formatDate(topic.studyDate) + "</span></div>" +
        "</div></div>" +
        "<div class='review-action-right'>" +
        "<button type='button' class='secondary-button edit-review-topic-btn'>Editar</button>" +
        "<button type='button' class='secondary-button delete-review-topic-btn'>Excluir</button>" +
        "</div>";
      card.querySelector(".edit-review-topic-btn").addEventListener("click", () => openReviewTopicModal(topic));
      card.querySelector(".delete-review-topic-btn").addEventListener("click", () => deleteReviewTopic(topic.id));
      contentArea.appendChild(card);
    });
    return;
  }

  const list = [];
  studiesState.reviewTopics.forEach((topic) => {
    topic.reviews.forEach((review, stageIndex) => {
      if (review.done) return;
      if (reviewActiveFilter === "today" && review.dueDate === todayStr) {
        list.push({ topic, review, stageIndex, isOverdue: false });
      } else if (reviewActiveFilter === "overdue" && review.dueDate < todayStr) {
        list.push({ topic, review, stageIndex, isOverdue: true });
      } else if (reviewActiveFilter === "week" && review.dueDate >= todayStr && review.dueDate <= inDays(7)) {
        list.push({ topic, review, stageIndex, isOverdue: false });
      }
    });
  });
  list.sort((a, b) => a.review.dueDate.localeCompare(b.review.dueDate));

  if (!list.length) {
    const emptyMsg = reviewActiveFilter === "today" ? "🎉 Nenhuma revisão agendada para hoje!"
      : reviewActiveFilter === "overdue" ? "✨ Nenhuma revisão atrasada. Tudo em dia!"
      : "📅 Nenhuma revisão prevista para os próximos 7 dias.";
    contentArea.innerHTML = "<div class='empty-state'><span>📚</span><h3>" + emptyMsg + "</h3><p>Cadastre tópicos de estudo para acompanhar seu ciclo de repetição espaçada.</p></div>";
    return;
  }

  list.forEach(({ topic, review, stageIndex, isOverdue }) => {
    // "Mais ou menos"/"Fui mal" com anotação: a anotação volta na próxima.
    const flagged = topic.reviews.slice(0, stageIndex).reverse().find((r) => r.done && (r.grade === "medio" || r.grade === "mal") && r.notes);
    const card = document.createElement("div");
    card.className = "review-action-card " + (isOverdue ? "is-overdue" : "is-today");
    card.innerHTML =
      "<div class='review-action-left'>" +
      "<span class='review-stage-tag" + (isOverdue ? " overdue" : "") + "'>" + escapeHtml(review.stage) + " (" + review.dayOffset + "d)</span>" +
      "<div class='review-info-main'>" +
      "<span class='review-subject-pill'>" + escapeHtml(topic.subject) + "</span>" +
      "<h4 class='review-topic-title'>" + escapeHtml(topic.title) + "</h4>" +
      "<div class='review-meta-line'><span>📅 Previsto: <strong>" + formatDate(review.dueDate) + "</strong></span>" +
      (topic.notes ? "<span> · 📝 " + escapeHtml(topic.notes.slice(0, 50)) + (topic.notes.length > 50 ? "..." : "") + "</span>" : "") +
      "</div>" +
      (flagged ? "<div class='review-flag-note'>⚠ Na " + escapeHtml(flagged.stage) + ": " + escapeHtml(flagged.notes) + "</div>" : "") +
      "</div></div>" +
      "<div class='review-action-right'>" +
      "<button type='button' class='google-cal-btn small cal-review-btn' title='Agendar revisão no Google Agenda'>" +
      "<svg viewBox='0 0 24 24' width='14' height='14'><path fill='#4285F4' d='M19 3h-1V1h-2v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V8h14v11zM7 10h5v5H7z'/></svg>" +
      "<span>Google Agenda</span></button>" +
      "<button type='button' class='primary-button complete-review-btn'>✓ Revisar</button>" +
      "</div>";
    card.querySelector(".cal-review-btn").addEventListener("click", () => openGoogleCalendarForReview(topic.id, stageIndex));
    card.querySelector(".complete-review-btn").addEventListener("click", () => openCompleteReviewModal(topic.id, stageIndex));
    contentArea.appendChild(card);
  });
}

function openGoogleCalendarForReview(topicId, stageIndex) {
  const topic = studiesState.reviewTopics.find((t) => t.id === topicId);
  if (!topic || !topic.reviews[stageIndex]) return;
  const review = topic.reviews[stageIndex];
  const title = `Revisão ${review.stage} — ${topic.subject}: ${topic.title}`;
  const notes = `Revisão espaçada ${review.stage} (${review.dayOffset} dias) do tópico: ${topic.title}\nDisciplina: ${topic.subject}\nNotas: ${topic.notes || "Sem anotações"}`;
  const url = generateGoogleCalendarUrl({ title, date: review.dueDate, time: "09:00", reminder: "30", notes });
  window.open(url, "_blank");
}

function openReviewTopicModal(topic) {
  currentEditingReviewTopicId = topic ? topic.id : null;
  $("#reviewTopicModalTitle").textContent = topic ? "Editar tópico de estudo" : "Novo tópico de estudo";
  $("#reviewSubjectInput").value = topic ? topic.subject : "";
  $("#reviewTitleInput").value = topic ? topic.title : "";
  $("#reviewStudyDateInput").value = topic ? topic.studyDate : today();
  $("#reviewCycleModelInput").value = topic ? topic.cycleModel : "classic";
  $("#reviewCustomDaysInput").value = topic ? topic.customIntervals.join(", ") : "";
  $("#reviewCustomDaysRow").classList.toggle("hidden", (topic ? topic.cycleModel : "classic") !== "custom");
  $("#reviewDifficultyInput").value = topic ? topic.difficulty : "medium";
  $("#reviewNotesInput").value = topic ? topic.notes : "";
  $("#deleteReviewTopicBtn").classList.toggle("hidden", !topic);
  $("#reviewTopicModalBackdrop").classList.remove("hidden");
}

function closeReviewTopicModal() {
  $("#reviewTopicModalBackdrop").classList.add("hidden");
  currentEditingReviewTopicId = null;
}

function submitReviewTopic(event) {
  event.preventDefault();
  const subject = $("#reviewSubjectInput").value.trim() || "Geral";
  const title = $("#reviewTitleInput").value.trim();
  if (!title) return;
  const studyDate = $("#reviewStudyDateInput").value || today();
  const cycleModel = $("#reviewCycleModelInput").value;
  const difficulty = $("#reviewDifficultyInput").value;
  const notes = $("#reviewNotesInput").value.trim();

  let intervals = [1, 7, 15, 30, 60];
  if (cycleModel === "short") intervals = [1, 3, 7, 15];
  else if (cycleModel === "24-7-30") intervals = [1, 7, 30];
  else if (cycleModel === "custom") {
    const parsed = $("#reviewCustomDaysInput").value.split(/[,;\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (parsed.length > 0) intervals = [...new Set(parsed)].sort((a, b) => a - b);
  }

  const id = currentEditingReviewTopicId;
  if (id) {
    const topic = studiesState.reviewTopics.find((t) => t.id === id);
    if (topic) {
      topic.subject = subject;
      topic.title = title;
      topic.difficulty = difficulty;
      topic.notes = notes;
      const dateChanged = topic.studyDate !== studyDate;
      const cycleChanged = topic.cycleModel !== cycleModel || JSON.stringify(topic.customIntervals) !== JSON.stringify(intervals);
      topic.studyDate = studyDate;
      topic.cycleModel = cycleModel;
      topic.customIntervals = intervals;
      if (dateChanged || cycleChanged) {
        const doneOffsets = new Map();
        topic.reviews.forEach((r) => { if (r.done) doneOffsets.set(r.dayOffset, r); });
        topic.reviews = intervals.map((offset) => {
          if (doneOffsets.has(offset)) return doneOffsets.get(offset);
          const parts = studyDate.split("-").map(Number);
          const d = new Date(parts[0], parts[1] - 1, parts[2] + offset);
          return { stage: "R" + offset, dayOffset: offset, dueDate: toIsoDate(d), done: false, completedAt: null, score: "", notes: "" };
        });
      }
    }
  } else {
    studiesState.reviewTopics.unshift({
      id: makeId(), subject, title, studyDate, difficulty, cycleModel,
      customIntervals: intervals,
      reviews: generateReviewSchedule(studyDate, intervals),
      notes, createdAt: new Date().toISOString()
    });
  }

  saveStudies();
  closeReviewTopicModal();
  renderReviewTopicsTab();
  showToast("Tópico de estudo salvo!");
}

function deleteReviewTopic(id) {
  const topicId = id || currentEditingReviewTopicId;
  if (!topicId) return;
  const topic = studiesState.reviewTopics.find((t) => t.id === topicId);
  if (!confirm(`Excluir o tópico "${topic?.title || ""}"?`)) return;
  studiesState.reviewTopics = studiesState.reviewTopics.filter((t) => t.id !== topicId);
  saveStudies();
  closeReviewTopicModal();
  renderReviewTopicsTab();
  showToast("Tópico excluído.");
}

function openCompleteReviewModal(topicId, stageIndex) {
  const topic = studiesState.reviewTopics.find((t) => t.id === topicId);
  if (!topic || !topic.reviews[stageIndex]) return;
  currentCompleteReviewTopicId = topicId;
  currentCompleteReviewStageIndex = stageIndex;
  $("#completeReviewTitle").textContent = topic.title + " — " + topic.reviews[stageIndex].stage;
  $("#completeReviewScoreInput").value = "";
  $("#completeReviewNotesInput").value = "";
  $$("#completeReviewForm input[name='reviewGrade']").forEach((r) => { r.checked = false; });
  // O que foi feito nas etapas: da tarefa ligada ou, sem ela, das notas do tópico.
  const task = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
  const recap = task ? studyStagesRecap(task) : "";
  const recapEl = $("#completeReviewRecap");
  if (recapEl) {
    const prev = topic.reviews.slice(0, stageIndex).filter((r) => r.done && r.grade).map((r) => r.stage + " " + ({ bem: "bem", medio: "mais ou menos", mal: "fui mal" })[r.grade]);
    recapEl.innerHTML = studyTrailHtml(studyTrail(task || null, topic)) +
      (recap ? "<div class='review-recap'><b>O que você fez nas etapas</b><span>" + escapeHtml(recap).replace(/\n/g, "</span><span>") + "</span></div>" : "") +
      (prev.length ? "<small class='review-recap-prev'>Antes: " + escapeHtml(prev.join(" · ")) + "</small>" : "");
  }
  $("#completeReviewModalBackdrop").classList.remove("hidden");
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
  const review = topic.reviews[currentCompleteReviewStageIndex];
  review.done = true;
  review.completedAt = new Date().toISOString();
  review.score = $("#completeReviewScoreInput").value.trim();
  review.notes = $("#completeReviewNotesInput").value.trim();
  review.grade = $("#completeReviewForm input[name='reviewGrade']:checked")?.value || "";
  const wentBad = review.grade === "mal" ? studyReviewWentBad(topic, review) : null;
  saveStudies();
  closeCompleteReviewModal();
  // Também pode ser concluída pelo planejamento (Hoje, semana, calendário) e
  // pela aba Matérias.
  if (currentView === "studies") renderStudies();
  else render();
  showToast(wentBad
    ? "Revisão registrada. \"Refazer questões\" entrou na Solidificação para " + formatDate(wentBad.date) + " e as próximas revisões andaram 2 dias."
    : "Revisão concluída! 🎉");
}

function initStudiesEvents() {
  $("#addStudiesSubjectBtn")?.addEventListener("click", addStudiesSubject);
  $("#studiesQuickAddBtn")?.addEventListener("click", addQuickStudyTask);
  $("#studiesQuickInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") addQuickStudyTask(); });
  $("#closeStudiesModalBtn")?.addEventListener("click", closeStudiesModal);
  $("#cancelStudiesModalBtn")?.addEventListener("click", closeStudiesModal);
  $("#studiesModalBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeStudiesModal(); });
  $("#studiesTaskForm")?.addEventListener("submit", submitStudiesTask);
  $$(".add-study-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const block = btn.closest(".studies-stage-block");
      const container = block.querySelector(".studies-stage-items");
      appendStudyStageItem(container, "", false);
    });
  });
  $$(".filter.studies-filter") // not used; studies filters use data-studies-filter
    .forEach(() => {});
  $("#studiesFilterWrap")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-studies-filter]");
    if (!btn) return;
    studiesTaskFilter = btn.dataset.studiesFilter;
    $$("#studiesFilterWrap .filter").forEach((f) => f.classList.toggle("active", f === btn));
    renderStudies();
  });

  $("#studiesTabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-studies-tab]");
    if (btn) setStudiesTab(btn.dataset.studiesTab);
  });

  // Pomodoro
  $("#studiesPanelPomodoro")?.addEventListener("click", (e) => {
    const modeBtn = e.target.closest("[data-pomo-mode]");
    if (modeBtn) { setPomoMode(modeBtn.dataset.pomoMode); return; }
    if (e.target.closest("#pomoToggleBtn")) { togglePomo(); }
    if (e.target.closest("#pomoResetBtn")) { resetPomo(); }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && studiesState && studiesState.pomodoro) {
      saveStudies();
    }
  });

  // Notas
  $("#noteSaveBtn")?.addEventListener("click", saveStudyNote);

  // Edital (IA)
  $("#editalAttachBtn")?.addEventListener("click", () => $("#editalFileInput")?.click());
  $("#editalFileInput")?.addEventListener("change", onEditalFilesSelected);
  $("#editalAnalyzeBtn")?.addEventListener("click", analyzeEdital);
  $("#editalSelectAllBtn")?.addEventListener("click", toggleSelectAllEditalTopics);
  $("#editalAddTopicsBtn")?.addEventListener("click", addSelectedEditalTopics);

  // Revisão espaçada
  $("#reviewFilterWrap")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-review-filter]");
    if (!btn) return;
    reviewActiveFilter = btn.dataset.reviewFilter;
    renderReviewTopicsTab();
  });
  $("#newReviewTopicBtn")?.addEventListener("click", () => openReviewTopicModal());
  $("#closeReviewTopicModalBtn")?.addEventListener("click", closeReviewTopicModal);
  $("#cancelReviewTopicModalBtn")?.addEventListener("click", closeReviewTopicModal);
  $("#reviewTopicModalBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeReviewTopicModal(); });
  $("#reviewTopicForm")?.addEventListener("submit", submitReviewTopic);
  $("#deleteReviewTopicBtn")?.addEventListener("click", () => deleteReviewTopic());
  $("#reviewCycleModelInput")?.addEventListener("change", (e) => {
    $("#reviewCustomDaysRow").classList.toggle("hidden", e.target.value !== "custom");
  });
  $("#closeCompleteReviewModalBtn")?.addEventListener("click", closeCompleteReviewModal);
  $("#cancelCompleteReviewModalBtn")?.addEventListener("click", closeCompleteReviewModal);
  $("#completeReviewModalBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeCompleteReviewModal(); });
  $("#completeReviewForm")?.addEventListener("submit", submitCompleteReview);
}
initStudiesEvents();
initBeautyEvents();
initDebts();
initRepeatModal();
initVault();
initChallenges();
initJurisPanel();
initExamsPanel();
initStudyTrail();
initSubjectsPanel();
initStudyQuestions();
initStudiesToday();
$("#studiesSearchInput")?.addEventListener("input", (event) => {
  studiesSearchQuery = event.target.value;
  renderStudies();
});
$("#studiesSearchInput")?.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && studiesSearchQuery) {
    event.preventDefault();
    event.target.value = "";
    studiesSearchQuery = "";
    renderStudies();
  }
});
$("#studiesSearchClear")?.addEventListener("click", () => {
  const input = $("#studiesSearchInput");
  if (input) { input.value = ""; input.focus(); }
  studiesSearchQuery = "";
  renderStudies();
});
$("#studiesDeleteDoneBtn")?.addEventListener("click", deleteDoneStudyTasks);
$("#deleteStudiesTaskBtn")?.addEventListener("click", () => {
  const id = $("#studiesTaskId").value;
  if (id && deleteStudyTask(id)) closeStudiesModal();
});
$("#reviewReminderTime")?.addEventListener("change", (event) => {
  studiesState.reviewReminderTime = event.target.value || "";
  saveStudies();
  renderReviewTopicsTab();
  showToast(studiesState.reviewReminderTime ? `Aviso das revisões às ${studiesState.reviewReminderTime}` : "Aviso das revisões desligado");
});
$("#reviewReminderOff")?.addEventListener("click", () => {
  studiesState.reviewReminderTime = "";
  saveStudies();
  renderReviewTopicsTab();
  showToast("Aviso das revisões desligado");
});
// ==================== Estudos · Trilha do assunto ====================
// Cada assunto percorre as três etapas (Conhecimento, Reconhecimento,
// Solidificação) e depois as revisões espaçadas. Aqui ficam: a barrinha da
// trilha, a janela que agenda as revisões quando as etapas terminam (antes só
// as tarefas do plano iam sozinhas para a revisão) e o "Fui mal" da revisão,
// que devolve o assunto para a Solidificação.
const STUDY_REVIEW_INTERVALS = [1, 7, 15, 30, 60];
let studyCompleteTaskId = null;
let studyCompleteFromStage = false;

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
  if (task) STUDY_STAGE_KEYS.forEach((k) => cells.push({ type: "stage", key: k, done: studyStageDone(task, k) }));
  else STUDY_STAGE_KEYS.forEach((k) => cells.push({ type: "stage", key: k, done: true }));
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
  return { cells, kind, stageIndex, next, current };
}

function studyTrailLabel(trail) {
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
    const title = c.type === "stage" ? studyStageTitle(c.key) : c.stage + (c.dueDate ? " · " + formatDate(c.dueDate) : "");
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

function sendStudyTaskToReview(task) {
  const existing = studyTaskReviewTopic(task);
  if (existing) return existing;
  const studyDate = today();
  const topic = {
    id: makeId(),
    subject: studiesSubjectName(task.subject) || "Geral",
    title: task.title,
    studyDate,
    difficulty: "medium",
    cycleModel: "classic",
    customIntervals: STUDY_REVIEW_INTERVALS,
    reviews: generateReviewSchedule(studyDate, STUDY_REVIEW_INTERVALS),
    notes: studyStagesRecap(task).slice(0, 1500),
    createdAt: new Date().toISOString()
  };
  studiesState.reviewTopics.unshift(topic);
  task.reviewTopicId = topic.id;
  return topic;
}

function studyRerender() {
  if (currentView === "studies") renderStudies();
  else render();
  renderCalendar();
}

// Revisão que cai na prova ou na véspera de uma prova agendada.
function studyReviewExamHint(dates) {
  const exams = studyLibState.exams.filter((e) => e.status === "agendada" && e.date && e.date >= today());
  for (const d of dates) {
    for (const e of exams) {
      if (d.date === e.date) return `A ${d.stage} cai no dia da prova ${e.name}.`;
      if (d.date === addDaysIso(e.date, -1)) return `A ${d.stage} cai na véspera da prova ${e.name}.`;
    }
  }
  return "";
}

function openStudyCompleteModal(task, fromStage) {
  const backdrop = $("#studyCompleteBackdrop");
  if (!backdrop) return;
  studyCompleteTaskId = task.id;
  studyCompleteFromStage = fromStage;
  const dates = STUDY_REVIEW_INTERVALS.map((d) => ({ stage: "R" + d, date: addDaysIso(today(), d) }));
  const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short" });
  $("#studyCompleteTitle").textContent = fromStage ? "Etapas concluídas 🎉" : "Concluir assunto";
  $("#studyCompleteText").textContent = `${task.title}. Mandar para as revisões?`;
  $("#studyCompleteDates").innerHTML = dates.map((d) => `<span>${d.stage}<b>${escapeHtml(formatShortDate(d.date))}</b>${escapeHtml(weekday.format(dateOfIsoSafe(d.date)).replace(".", ""))}</span>`).join("");
  const hint = studyReviewExamHint(dates);
  $("#studyCompleteHint").textContent = (hint ? hint + " " : "") + "As datas aparecem em Hoje, no Calendário e na aba Revisões.";
  $("#studyCompleteOnly").textContent = fromStage ? "Agora não" : "Só concluir";
  backdrop.classList.remove("hidden");
}
function closeStudyCompleteModal() {
  $("#studyCompleteBackdrop")?.classList.add("hidden");
  studyCompleteTaskId = null;
}
function confirmStudyComplete(schedule) {
  const task = studiesState.tasks.find((t) => t.id === studyCompleteTaskId);
  const fromStage = studyCompleteFromStage;
  closeStudyCompleteModal();
  if (!task) return;
  if (!schedule && fromStage) return;
  task.done = true;
  if (schedule) sendStudyTaskToReview(task);
  saveStudies();
  studyRerender();
  showToast(schedule ? "Assunto concluído. As revisões R1, R7, R15, R30 e R60 estão agendadas." : "Assunto concluído.");
}

// Check da tarefa (aba Estudos e blocos de Hoje/semana/calendário).
function onStudyTaskCheck(task) {
  if (task.done) {
    task.done = false;
    saveStudies();
    studyRerender();
    return;
  }
  if (studyTaskReviewTopic(task)) {
    task.done = true;
    saveStudies();
    studyRerender();
    return;
  }
  openStudyCompleteModal(task, false);
}
// Item de etapa marcado: se era o último, oferece agendar as revisões.
function onStudyStageItemChanged(task) {
  saveStudies();
  studyRerender();
  if (!task.done && !studyTaskReviewTopic(task) && studyTaskAllStagesDone(task)) openStudyCompleteModal(task, true);
}
function sendDoneTaskToReview(task) {
  sendStudyTaskToReview(task);
  saveStudies();
  studyRerender();
  showToast("Revisões agendadas: R1 amanhã, depois 7, 15, 30 e 60 dias.");
}

// ---- Revisão: "Como foi?" ----
// Fui mal: o assunto volta para a Solidificação (item "Refazer questões" daqui
// a 2 dias) e as revisões seguintes andam 2 dias.
function studyReviewWentBad(topic, review) {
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
  topic.reviews.forEach((r) => { if (!r.done && r.dueDate) r.dueDate = addDaysIso(r.dueDate, 2); });
  return task;
}

function initStudyTrail() {
  $("#studyCompleteSchedule")?.addEventListener("click", () => confirmStudyComplete(true));
  $("#studyCompleteOnly")?.addEventListener("click", () => confirmStudyComplete(false));
  $("#studyCompleteClose")?.addEventListener("click", closeStudyCompleteModal);
  $("#studyCompleteBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeStudyCompleteModal(); });
}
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
    if (c.date.slice(0, 7) !== monthKey) return n;
    return c.kind === "in" ? n + c.value : c.kind === "out" ? n - c.value : n;
  }, 0);
}
function investmentDepositedIn(item, monthKey) {
  return (item.contributions || []).some((c) => c.kind === "in" && c.date.slice(0, 7) === monthKey);
}
// Projeção de uma meta de investimento a partir de hoje:
//  - quando chega à meta no ritmo atual (aporte mensal + rendimento);
//  - com prazo, quanto precisa guardar por mês e se está no ritmo.
// Se o aporte deste mês ainda não foi feito, ele conta como o primeiro.
function investmentProjection(item, nowKey = currentMonthKey()) {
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
function investmentsSummary(nowKey = currentMonthKey()) {
  const list = activeInvestments();
  const month = financeState.months.find((m) => m.key === nowKey);
  const income = month ? Number(month.income) || 0 : 0;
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

// ---- Metas: cálculos ----
function goalStatus(goal, nowKey = currentMonthKey()) {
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
  const tags = [item.modality, item.institution].filter(Boolean).map(escapeHtml).join(" · ");
  return `
    <article class="invest-card" data-inv-card="${id}">
      <div class="invest-head">
        <div class="invest-title"><strong>${escapeHtml(investmentLabel(item))}</strong>${tags ? `<small>${tags}</small>` : ""}</div>
        <button type="button" class="debt-edit" data-inv-edit="${id}">Detalhes</button>
      </div>
      ${field("Guardado", "saved")}
      ${field("Meta", "target")}
      ${field("Por mês", "monthly")}
      <div class="invest-dyn" data-inv-dyn="${id}">${investmentDynamicHtml(item)}</div>
      <div class="debt-actions">
        ${item.contributions.length ? `<button type="button" class="debt-edit" data-inv-history="${id}">Movimentos (${item.contributions.length})</button>` : "<span></span>"}
        <button type="button" class="add-row-btn" data-inv-contrib="${id}">+ Aporte</button>
      </div>
    </article>`;
}
// Parte do cartão que muda enquanto se digita (barra, projeção, aviso do mês).
// Fica separada dos campos para não recriar o campo em foco.
function investmentDynamicHtml(item) {
  const p = investmentProjection(item);
  const nowKey = currentMonthKey();
  const lines = [];
  let state = "";
  if (p.status === "reached") {
    state = "reached";
    lines.push(`🎉 Meta atingida${item.saved > item.target ? ` — ${escapeHtml(formatMoney(item.saved - item.target))} acima` : ""}.`);
  } else if (p.status === "no-target") {
    if (item.monthly > 0) lines.push(`Guardando <b>${escapeHtml(formatMoney(item.monthly))}</b> por mês. Defina uma meta para ver a projeção.`);
    else lines.push("Defina uma meta e quanto guardar por mês para ver quando chega lá.");
  } else {
    lines.push(`Faltam <b>${escapeHtml(formatMoney(p.remaining))}</b>.`);
    if (p.status === "overdue") {
      state = "behind";
      lines.push(`O prazo (${escapeHtml(shortMonthLabel(item.deadline))}) já passou. Ajuste o prazo nos detalhes.`);
    } else if (p.requiredMonthly !== null) {
      const when = p.monthsLeft === 0 ? "ainda este mês" : `até ${escapeHtml(shortMonthLabel(item.deadline))}`;
      if (p.status === "on-track") {
        state = "ok";
        lines.push(`✓ No ritmo para chegar ${when}${p.reachKey ? ` (previsão: ${escapeHtml(shortMonthLabel(p.reachKey))})` : ""}.`);
      } else {
        state = "behind";
        lines.push(`Para chegar ${when}, guarde <b>${escapeHtml(formatMoney(p.requiredMonthly))}/mês</b>${item.monthly > 0 ? ` (hoje: ${escapeHtml(formatMoney(item.monthly))})` : ""}.`);
        if (p.reachKey) lines.push(`No ritmo atual, chega em ${escapeHtml(shortMonthLabel(p.reachKey))}.`);
      }
    } else if (p.reachKey) {
      lines.push(`No ritmo atual, chega lá em <b>${escapeHtml(shortMonthLabel(p.reachKey))}</b> (${monthsText(p.monthsToTarget)}).`);
    } else {
      lines.push("Informe quanto guardar por mês para ver quando chega lá.");
    }
  }
  if (p.yearlyYield > 0) lines.push(`Rende cerca de ${escapeHtml(formatMoney(p.yearlyYield / 12))}/mês a ${String(item.rate).replace(".", ",")}% a.a.`);
  if (item.id === "emergency") {
    const avg = averageMonthlySpending();
    const suggestion = Math.round(avg * 6 / 100) * 100;
    if (suggestion > 0 && Math.abs(suggestion - item.target) > suggestion * 0.1) {
      lines.push(`💡 6 meses dos seus gastos ≈ <b>${escapeHtml(formatMoney(suggestion))}</b>. <button type="button" class="link-btn" data-inv-suggest="${escapeHtml(item.id)}" data-value="${suggestion}">Usar como meta</button>`);
    }
  }
  const net = investmentNetIn(item, nowKey);
  let monthChip = "";
  if (investmentDepositedIn(item, nowKey)) monthChip = `<span class="debt-chip">✓ ${escapeHtml(formatMoney(net))} este mês</span>`;
  else if (item.monthly > 0 && p.status !== "reached") monthChip = `<span class="debt-chip pending">Aporte do mês pendente</span>`;
  return `
    <div class="invest-track" role="progressbar" aria-valuenow="${p.progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Progresso da meta"><div class="invest-fill ${state}" style="width:${p.progress}%"></div></div>
    <div class="invest-pct-row"><small class="invest-pct">${item.target > 0 ? p.progress + "%" : ""}</small>${monthChip}</div>
    <p class="invest-proj ${state}">${lines.join("<br>")}</p>`;
}
function renderInvestmentsSummary() {
  const wrap = document.getElementById("investSummary");
  if (!wrap) return;
  const s = investmentsSummary();
  if (!activeInvestments().length) { wrap.innerHTML = ""; return; }
  const monthName = monthLabelFor(currentMonthKey()).split(" ")[0].toLowerCase();
  const rate = s.savingsRate !== null ? `<small>${Math.round(s.savingsRate * 100)}% da renda de ${escapeHtml(monthName)}</small>` : "";
  const plannedHint = s.planned > 0 ? `<small>de ${escapeHtml(formatMoney(s.planned))} planejados</small>` : "";
  wrap.innerHTML = `
    <div class="debt-summary invest-summary-grid">
      <div><span>Total investido</span><strong>${escapeHtml(formatMoney(s.total))}</strong>${s.targets > 0 ? `<small>${Math.min(100, Math.round((s.total / s.targets) * 100))}% das metas somadas</small>` : ""}</div>
      <div><span>Guardado em ${escapeHtml(monthName)}</span><strong>${escapeHtml(formatMoney(s.savedThisMonth))}</strong>${plannedHint}${rate}</div>
      <div><span>Aportes pendentes</span><strong>${s.pendingThisMonth.length || "—"}</strong><small>${s.pendingThisMonth.length ? escapeHtml(s.pendingThisMonth.map(investmentLabel).join(", ")) : "tudo em dia este mês"}</small></div>
    </div>`;
}
function refreshInvestmentCard(item) {
  const dyn = [...document.querySelectorAll("[data-inv-dyn]")].find((el) => el.dataset.invDyn === item.id);
  if (dyn) dyn.innerHTML = investmentDynamicHtml(item);
  renderInvestmentsSummary();
}

// ---- Detalhes (criar/editar) ----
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
  $("#investmentModalityInput").value = item.modality || "";
  $("#investmentProfitabilityInput").value = item.profitability || "";
  $("#investmentStartDateInput").value = item.startDate || "";
  $("#investmentLiquidityInput").value = item.liquidity || "";
  $("#investmentNotesInput").value = item.notes || "";
  $("#deleteInvestmentDetailsBtn").classList.toggle("hidden", isNew);
  $("#deleteInvestmentDetailsBtn").textContent = item.id === "emergency" || item.id === "challenge" ? "Ocultar" : "Excluir";
  renderInvestmentHistory(item);
  $("#investmentDetailsBackdrop").classList.remove("hidden");
  setTimeout(() => $(isNew ? "#investmentNameInput" : "#investmentTargetInput")?.focus(), 30);
}
function renderInvestmentHistory(item) {
  const box = $("#investmentHistory");
  if (!box) return;
  const kinds = { in: "Aporte", out: "Resgate", yield: "Rendimento" };
  const rows = (item.contributions || []).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 24);
  box.classList.toggle("hidden", !rows.length);
  box.innerHTML = rows.length ? `<h4>Movimentos</h4><ul>${rows.map((c) => `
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
    profitability: $("#investmentProfitabilityInput").value.trim(),
    startDate: $("#investmentStartDateInput").value,
    liquidity: $("#investmentLiquidityInput").value.trim(),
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
  const month = financeState.months.find((m) => m.key === String(iso).slice(0, 7));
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
  if (month) $("#investContribFixedLabel").textContent = `Lançar nos gastos fixos de ${debtMonthLabel(month.key)} (sai da sobra do mês)`;
  const hints = {
    in: "Soma ao guardado e conta como dinheiro poupado no mês.",
    out: "Tira do guardado. Use quando sacar ou usar o dinheiro.",
    yield: "Soma ao guardado sem contar como aporte (juros, dividendos, correção)."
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
  if (kind === "out" && value > item.saved + 0.004 && !confirm(`O resgate (${formatMoney(value)}) é maior que o guardado (${formatMoney(item.saved)}). Registrar mesmo assim?`)) return;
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
  const verb = { in: "Aporte", out: "Resgate", yield: "Rendimento" }[kind];
  showToast(reachedNow ? `🎉 "${investmentLabel(item)}" atingiu a meta!` : `${verb} de ${formatMoney(value)} registrado.${launch ? " Lançado nos gastos fixos." : ""}`);
}

// ---- Metas: tela ----
function renderGoals() {
  const wrap = document.getElementById("goalsCard");
  if (!wrap) return;
  const goals = financeState.investments.goals || [];
  const nowKey = currentMonthKey();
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
    if (s.investment) chips.push(`<span class="goal-chip link">💰 ${escapeHtml(investmentLabel(s.investment))}</span>`);
    const money = s.target > 0 ? `
      <div class="budget-bar goal-bar" role="progressbar" aria-valuenow="${s.progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Progresso da meta"><span style="width:${s.progress}%"></span></div>
      <p class="goal-money"><b>${escapeHtml(formatMoney(s.current))}</b> de ${escapeHtml(formatMoney(s.target))} · ${s.progress}%${s.perMonth ? ` · guardar <b>${escapeHtml(formatMoney(s.perMonth))}/mês</b>` : ""}${!g.done && s.target > 0 && s.remaining === 0 ? " · ✓ dinheiro já reservado" : ""}</p>` : "";
    return `
      <li class="goal-row ${g.done ? "done" : ""} ${s.overdue ? "late" : ""}">
        <input type="checkbox" class="goal-check" data-goal-done="${escapeHtml(g.id)}" ${g.done ? "checked" : ""} aria-label="Meta concluída" />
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
      ${perMonthTotal > 0 ? `<p class="goal-summary">Para cumprir os prazos, guarde cerca de <b>${escapeHtml(formatMoney(perMonthTotal))}</b> por mês no total.</p>` : ""}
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
  select.innerHTML = `<option value="">Em nenhum investimento (informo à mão)</option>` +
    activeInvestments().map((i) => `<option value="${escapeHtml(i.id)}">${escapeHtml(investmentLabel(i))} · ${escapeHtml(formatMoney(i.saved))}</option>`).join("");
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
  renderFinancePerDay(m, t);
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
    // Mês novo começa vazio: oferece trazer os fixos (com dia de vencimento)
    // do mês anterior, já desmarcados como pagos.
    const previous = kind === "fixed" && isMonthEditable(m)
      ? financeState.months.filter((x) => x.key < m.key && x.fixed.length).sort((a, b) => b.key.localeCompare(a.key))[0]
      : null;
    if (previous) {
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "fin-copy-fixed-btn";
      copyBtn.textContent = `Trazer os ${previous.fixed.length} gastos fixos de ${previous.label}`;
      copyBtn.addEventListener("click", () => {
        m.fixed = previous.fixed.map((e) => ({ id: makeId(), name: e.name, value: e.value, paid: false, dueDay: e.dueDay || 0 }));
        saveFinance();
        renderFinance();
        showToast(`${m.fixed.length} gastos fixos copiados de ${previous.label}`);
      });
      td.appendChild(document.createElement("br"));
      td.appendChild(copyBtn);
    }
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }
  entries.forEach((entry) => {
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
    tbody.appendChild(tr);
  });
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
  const month = financeState.months.find((m) => m.key === currentMonthKey()) || financeActiveMonth();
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
function addFinanceEntry(kind) {
  const m = financeActiveMonth();
  if (!isMonthEditable(m)) return;
  m[kind].push({ id: makeId(), name: "", value: 0, paid: false });
  saveFinance();
  renderFinanceRows(kind);
  const input = document.querySelector("#" + (kind === "fixed" ? "fixedRows" : "variableRows") + " tr:last-child input");
  if (input) input.focus();
}
function renderFinanceChart() {
  const m = financeActiveMonth();
  const t = activeMonthTotals();
  const segments = [
    { label: "Fixos", value: t.fixed, color: "#059669" },
    { label: "Variáveis", value: t.variable, color: "#34d399" }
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
    "conic-gradient(#059669 0 " + fixedPct + "%, #34d399 " + fixedPct + "% " + (fixedPct + variablePct) + "%)";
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
function addMonthsToKey(key, n) {
  const [y, m] = key.split("-").map(Number);
  return monthKeyOf(new Date(y, m - 1 + n, 1));
}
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
  const key = currentMonthKey();
  return d.payments.some((p) => p.date.slice(0, 7) === key);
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
  const due = dueDateFor(currentMonthKey(), d.dueDay);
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
  const month = financeState.months.find((m) => m.key === currentMonthKey());
  const income = month ? Number(month.income) || 0 : 0;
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
  const month = financeState.months.find((m) => m.key === String(iso).slice(0, 7));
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

function findStudyPiece(key) {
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

function studyPieceHtml(p, { compact = false } = {}) {
  const when = p.time ? `<span class="sp-time">${escapeHtml(p.time)}</span>` : "";
  return `<div class="sp-piece${p.done ? " is-done" : ""}${p.kind === "review" ? " is-review" : ""}${p.overdue ? " is-late" : ""}${compact ? " is-compact" : ""}" draggable="true" data-piece="${escapeHtml(p.key)}">
    <button type="button" class="sp-check" data-piece-check="${escapeHtml(p.key)}" aria-label="${p.done ? "Feito" : "Concluir"}">${p.done ? "✓" : ""}</button>
    <button type="button" class="sp-main" data-piece-when="${escapeHtml(p.key)}" title="Escolher dia, parte do dia e horário">
      ${when}<span class="sp-title">${p.kind === "review" ? "🔁 " : "📘 "}${escapeHtml(p.title)}</span>
      <small>${escapeHtml(p.sub)}</small>
    </button>
  </div>`;
}

// Grava onde o pedaço fica. `date` vazio = volta para o dia do assunto.
function setStudyPieceWhen(key, { date, slot, time }) {
  const p = findStudyPiece(key);
  if (!p) return false;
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

function toggleStudyPiece(key) {
  const p = findStudyPiece(key);
  if (!p) return;
  if (p.kind === "review") {
    if (!p.done) openCompleteReviewModal(p.topic.id, p.stageIndex);
    return;
  }
  p.item.done = !p.item.done;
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
  const pieces = studyPieces().filter((p) => p.date === iso);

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
    const total = blockTasks.length + blockPieces.length + steps.length;
    const done = blockTasks.filter((t) => t.done).length + blockPieces.filter((p) => p.done).length + steps.filter((s) => beautyDone.includes(s.id)).length;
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
      .forEach((e) => { if (e.task) body.appendChild(buildTaskNode(e.task)); else body.insertAdjacentHTML("beforeend", studyPieceHtml(e.piece)); });
    if (!total) body.insertAdjacentHTML("beforeend", `<p class="rt-empty">Nada neste bloco hoje.</p>`);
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
  const exams = (studiesState.studyPlans || []).map((plan) => {
    const exam = studyLibState.exams.find((e) => e.id === plan.examId && e.status === "agendada" && e.date >= today());
    if (!exam) return "";
    const behind = studyPlanStatus(plan).behind;
    return `${escapeHtml(studyExamLabel(exam))} · prova em ${plural(daysUntil(exam.date), "dia", "dias")}${behind ? ` · <b class="rt-alert">${plural(behind, "atrasado", "atrasados")}</b>` : ""}`;
  }).filter(Boolean);
  panel.innerHTML = `
    <header class="rt-head">
      <span class="rt-dot" aria-hidden="true">✎</span>
      <div class="rt-title"><h3>Estudo de hoje</h3><small>Arraste um item para um bloco, ou toque nele para marcar a hora</small></div>
    </header>
    <div class="rt-study-body"></div>
    <footer class="rt-study-foot"><span>${exams.join("<br>")}</span><button type="button" class="rt-mini" data-rt-studies>Abrir Estudos ›</button></footer>`;
  const body = panel.querySelector(".rt-study-body");
  // Itens de outros assuntos trazidos para hoje, ainda sem bloco.
  const brought = pieces.filter((p) => p.kind === "item" && !p.slot && p.task.date !== today());
  if (brought.length) body.insertAdjacentHTML("beforeend", `<div class="sp-list">${brought.map((p) => studyPieceHtml(p)).join("")}</div>`);
  renderStudiesList(body);
  renderReviewsList(body);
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
    studies: ["Seus estudos", "Estudos", "Planeje com as etapas de Conhecimento, Reconhecimento e Solidificação."],
    beauty: ["Seus cuidados", "Beleza", "Rotina de skin care, armário de produtos e perfumes."],
    overview: ["Minha semana", "Minha semana", "Tarefas, estudos, finanças e cuidados lado a lado."],
    vault: ["Seu cofre", "Senhas", "Cifradas no seu aparelho: só a senha mestra abre."],
    challenges: ["Seus desafios", "Desafios", "Períodos de foco para crescer numa área da vida — ou em tudo de uma vez."]
  };

  const [title, listTitle, subtitle] = labels[currentView] || labels.today;
  $("#pageTitle").textContent = title;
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
    return studiesState.tasks
      .filter((t) => !t.done && t.date === now)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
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

function renderStudiesList(container) {
  if (!container) return;
  const studies = studiesForView();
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
    check.setAttribute("aria-label", "Concluir tarefa de estudo");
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
    const date = new Date(day.date);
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
  $("#challengeSection")?.classList.toggle("hidden", currentView !== "challenges");
  // Saiu da tela de senhas: nada decifrado fica visível na tela.
  if (currentView !== "vault") { vaultRevealed = new Set(); closeVaultItemModal(); }
  $("#overviewSection")?.classList.toggle("hidden", currentView !== "overview");
  const weatherCard = $("#weatherCard");
  if (weatherCard) {
    weatherCard.classList.toggle("hidden", currentView !== "today");
  }
  renderYourDay();
  const inModule = currentView === "finance" || currentView === "studies" || currentView === "beauty" || currentView === "overview" || currentView === "vault" || currentView === "challenges";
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
  updateChallengeNavCount();
  updateNavActive();
  renderWeeklyBanner();
  if (currentView === "overview") {
    renderOverview();
    return;
  }
  if (currentView === "beauty") {
    renderBeauty();
    return;
  }
  if (currentView === "vault") {
    renderVault();
    return;
  }
  if (currentView === "challenges") {
    renderChallenges();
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
  const hasStudies = ["today", "all", "week", "calendar"].includes(currentView) && (studiesForView().length > 0 || reviewsForView().length > 0);
  $("#emptyState").classList.toggle("hidden", list.length > 0 || hasStudies);

  list.forEach((task) => container.append(buildTaskNode(task)));

  if (currentView === "today" || currentView === "all" || currentView === "week" || currentView === "calendar") {
    renderStudiesList(container);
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

function escapeHtml(value) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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
    .concat(buildBeautyPushReminders(new Date()), buildStudiesPushReminders(new Date()), buildFinancePushReminders(new Date()), buildMorningSummaryReminders(new Date()), buildWeeklyReviewReminders(new Date()), buildMonthPortraitReminders(new Date()), buildExamReminders(new Date()), buildChallengePushReminders(new Date()))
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

function overdueTasks() {
  const todayIso = today();
  return tasks.filter((t) => !t.done && t.date && t.date < todayIso)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || ""));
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
  $("#monthPortraitOn").checked = userPreferences.monthPortrait;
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
  $("#monthPortraitOn")?.addEventListener("change", (e) => {
    userPreferences.monthPortrait = e.target.checked;
    savePreferences();
  });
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
    : `${overdue} tarefas com data que já passou não aparecem em Hoje.`;
}

// ===== Minha semana e Retrato do mês =====
let overviewWeekOffset = 0; // 0 = semana atual, -1 = anterior...
let portraitMonthKey = "";

function isoOfDate(d) { return toIsoDate(d); }
function dateOfIso(iso) { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); }
function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
function rangeDays(startIso, endIso) {
  const days = [];
  for (let d = dateOfIso(startIso); isoOfDate(d) <= endIso; d.setDate(d.getDate() + 1)) days.push(isoOfDate(d));
  return days;
}
function formatMinutes(total) {
  const h = Math.floor(total / 60);
  const m = Math.round(total % 60);
  return h ? `${h}h${m ? String(m).padStart(2, "0") : ""}` : `${m} min`;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Números de um período. Datas em "AAAA-MM-DD" (inclusivas).
function periodStats(startIso, endIso) {
  const startMs = dateOfIso(startIso).getTime();
  const endMs = dateOfIso(endIso).getTime() + 86400000;
  const days = rangeDays(startIso, endIso);
  const doneTasks = tasks.filter((t) => t.done && t.completedAt >= startMs && t.completedAt < endMs);
  const doneByDay = days.map((iso) => doneTasks.filter((t) => isoOfDate(new Date(t.completedAt)) === iso).length);
  const pendingInRange = tasks.filter((t) => !t.done && t.date && t.date >= startIso && t.date <= endIso);
  const byList = {};
  doneTasks.forEach((t) => { const list = t.lastBucket || "Sem lista"; byList[list] = (byList[list] || 0) + 1; });

  const focusByDay = days.map((iso) => studiesState.pomodoroLog.filter((p) => p.date === iso).reduce((n, p) => n + p.minutes, 0));
  let reviewsDone = 0;
  let reviewsPending = 0;
  studiesState.reviewTopics.forEach((topic) => topic.reviews.forEach((r) => {
    const at = r.completedAt ? Date.parse(r.completedAt) : NaN;
    if (r.done && at >= startMs && at < endMs) reviewsDone++;
    if (!r.done && r.dueDate >= startIso && r.dueDate <= endIso) reviewsPending++;
  }));
  const topicsCreated = studiesState.reviewTopics.filter((t) => { const at = Date.parse(t.createdAt); return at >= startMs && at < endMs; }).length;

  const routine = (period) => days.map((iso) => {
    const steps = beautyStepsFor(period, dateOfIso(iso));
    if (!steps.length) return null;
    return beautyPeriodComplete(period, iso);
  });
  const wears = {};
  beautyState.perfumes.forEach((p) => {
    const n = p.wears.filter((w) => w >= startIso && w <= endIso).length;
    if (n) wears[p.name] = n;
  });
  const topPerfume = Object.entries(wears).sort((a, b) => b[1] - a[1])[0] || null;
  const productsOpened = beautyState.products.filter((p) => p.openedAt >= startIso && p.openedAt <= endIso).length;

  return {
    days, doneTasks: doneTasks.length, doneByDay, pending: pendingInRange.length, byList,
    focusMinutes: focusByDay.reduce((a, b) => a + b, 0), focusByDay, reviewsDone, reviewsPending, topicsCreated,
    routineAm: routine("am"), routinePm: routine("pm"),
    perfumeWears: Object.values(wears).reduce((a, b) => a + b, 0), topPerfume, productsOpened
  };
}

function financeStatsFor(monthKey) {
  const month = financeState.months.find((m) => m.key === monthKey);
  if (!month) return null;
  const fixed = sumEntries(month.fixed);
  const variable = sumEntries(month.variable);
  const income = Number(month.income) || 0;
  const spent = categorySpending(month);
  const categories = Object.entries(spent).sort((a, b) => b[1] - a[1]);
  const budgets = financeState.budgets || {};
  const overBudget = categories.filter(([cat, value]) => budgets[cat] && value > budgets[cat]).map(([cat]) => cat);
  return { month, income, fixed, variable, total: fixed + variable, remain: income - fixed - variable, categories, overBudget, paidFixed: month.fixed.filter((e) => e.paid).length };
}

function miniBars(values, labels, format) {
  const max = Math.max(1, ...values);
  return `<div class="ov-bars">${values.map((v, i) => `
    <div class="ov-bar-col" title="${escapeHtml(labels[i] + ": " + format(v))}">
      <div class="ov-bar-track"><span style="height:${Math.round((v / max) * 100)}%"></span></div>
      <small>${escapeHtml(labels[i])}</small>
    </div>`).join("")}</div>`;
}
function routineDots(values, labels) {
  return `<div class="ov-dots">${values.map((v, i) => `<span class="ov-dot ${v === null ? "off" : v ? "on" : ""}" title="${escapeHtml(labels[i])}: ${v === null ? "sem passos" : v ? "completa" : "incompleta"}">${escapeHtml(labels[i].charAt(0))}</span>`).join("")}</div>`;
}

function renderOverview() {
  const section = $("#overviewSection");
  if (!section) return;
  const monday = mondayOf(new Date());
  monday.setDate(monday.getDate() + overviewWeekOffset * 7);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const startIso = isoOfDate(monday);
  const endIso = isoOfDate(sunday);
  const s = periodStats(startIso, endIso);
  const labels = s.days.map((iso) => new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(dateOfIso(iso)).replace(".", ""));
  const fmtDay = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" });
  const isCurrent = overviewWeekOffset === 0;
  const overdue = isCurrent ? overdueTasks().length : 0;
  const monthKey = startIso.slice(0, 7) === endIso.slice(0, 7) || !isCurrent ? endIso.slice(0, 7) : currentMonthKey();
  const fin = financeStatsFor(isCurrent ? currentMonthKey() : monthKey);
  const billsWeek = fin ? fin.month.fixed.filter((e) => e.dueDay && e.value >= 0).map((e) => ({ e, due: isoOfDate(dueDateFor(fin.month.key, e.dueDay)) })).filter((b) => b.due >= startIso && b.due <= endIso).sort((a, b) => a.due.localeCompare(b.due)) : [];
  const amDays = s.routineAm.filter(Boolean).length;
  const pmDays = s.routinePm.filter(Boolean).length;
  const hasRoutine = s.routineAm.some((v) => v !== null) || s.routinePm.some((v) => v !== null);

  section.innerHTML = `
    <div class="ov-head">
      <div class="ov-nav">
        <button type="button" class="icon-button" data-ov="prev" aria-label="Semana anterior">‹</button>
        <div><h2>${escapeHtml(fmtDay.format(monday))} – ${escapeHtml(fmtDay.format(sunday))}</h2><p>${isCurrent ? "Esta semana" : overviewWeekOffset === -1 ? "Semana passada" : plural(Math.abs(overviewWeekOffset), "semana atrás", "semanas atrás")}</p></div>
        <button type="button" class="icon-button" data-ov="next" aria-label="Próxima semana" ${isCurrent ? "disabled" : ""}>›</button>
        ${isCurrent ? "" : `<button type="button" class="ov-link" data-ov="today">Voltar para esta semana</button>`}
      </div>
      <button type="button" class="secondary-button" data-ov="portrait">📸 Retrato do mês</button>
    </div>

    <div class="ov-grid">
      <article class="ov-card">
        <header><h3>Tarefas</h3>${overdue ? `<button type="button" class="ov-chip alert" data-ov="weekly">${plural(overdue, "atrasada", "atrasadas")}</button>` : ""}</header>
        <div class="ov-big"><b>${s.doneTasks}</b><span>${s.doneTasks === 1 ? "concluída" : "concluídas"}</span></div>
        <p class="ov-sub">${plural(s.pending, "pendente com data nesta semana", "pendentes com data nesta semana")}</p>
        ${miniBars(s.doneByDay, labels, (v) => plural(v, "concluída", "concluídas"))}
      </article>

      <article class="ov-card">
        <header><h3>Estudos</h3></header>
        <div class="ov-big"><b>${formatMinutes(s.focusMinutes)}</b><span>de foco no Pomodoro</span></div>
        <p class="ov-sub">${plural(s.reviewsDone, "revisão feita", "revisões feitas")} · ${plural(s.reviewsPending, "pendente", "pendentes")} na semana</p>
        ${miniBars(s.focusByDay, labels, formatMinutes)}
      </article>

      <article class="ov-card">
        <header><h3>Finanças</h3>${fin ? `<span class="ov-muted">${escapeHtml(fin.month.label)}</span>` : ""}</header>
        ${fin ? `
          <div class="ov-big"><b>${escapeHtml(formatMoney(fin.total))}</b><span>gastos no mês${fin.income ? ` de ${escapeHtml(formatMoney(fin.income))}` : ""}</span></div>
          ${fin.income ? `<div class="ov-progress ${fin.total > fin.income ? "over" : ""}"><span style="width:${Math.min(100, (fin.total / fin.income) * 100)}%"></span></div>` : ""}
          ${billsWeek.length ? `<ul class="ov-list">${billsWeek.map(({ e, due }) => `<li><span>${escapeHtml(e.name || "Conta")} <small>${escapeHtml(fmtDay.format(dateOfIso(due)))}</small></span><b class="${e.paid ? "ok" : due < today() ? "alert" : ""}">${e.paid ? "paga" : escapeHtml(formatMoney(e.value))}</b></li>`).join("")}</ul>`
            : `<p class="ov-sub">Nenhuma conta com vencimento nesta semana.</p>`}
          ${fin.overBudget.length ? `<p class="ov-sub alert">Acima do orçamento: ${escapeHtml(fin.overBudget.join(", "))}</p>` : ""}`
          : `<p class="ov-sub">Sem dados de Finanças neste mês.</p>`}
      </article>

      <article class="ov-card">
        <header><h3>Beleza</h3></header>
        ${hasRoutine ? `
          <div class="ov-routine"><span>☀ Manhã</span>${routineDots(s.routineAm, labels)}<b>${amDays}/7</b></div>
          <div class="ov-routine"><span>🌙 Noite</span>${routineDots(s.routinePm, labels)}<b>${pmDays}/7</b></div>` : `<p class="ov-sub">Monte sua rotina em Beleza para acompanhar aqui.</p>`}
        <p class="ov-sub">${s.perfumeWears ? `${plural(s.perfumeWears, "uso de perfume", "usos de perfume")}${s.topPerfume ? ` · mais usado: ${escapeHtml(s.topPerfume[0])}` : ""}` : "Nenhum perfume marcado como usado."}</p>
      </article>
    </div>`;
}

function initOverview() {
  $("#overviewSection")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ov]");
    if (!btn) return;
    const action = btn.dataset.ov;
    if (action === "prev") overviewWeekOffset--;
    if (action === "next") overviewWeekOffset = Math.min(0, overviewWeekOffset + 1);
    if (action === "today") overviewWeekOffset = 0;
    if (action === "weekly") return openWeeklyReview();
    if (action === "portrait") return openPortrait();
    renderOverview();
  });
  $("#portraitClose")?.addEventListener("click", closePortrait);
  $("#portraitBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closePortrait(); });
  $("#portraitPrint")?.addEventListener("click", () => window.print());
  $("#portraitMonths")?.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-portrait-month]");
    if (!chip) return;
    portraitMonthKey = chip.dataset.portraitMonth;
    renderPortrait();
  });
}

// ---- Retrato do mês ----
function computePortrait(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const startIso = `${monthKey}-01`;
  const endIso = isoOfDate(new Date(y, m, 0));
  const s = periodStats(startIso, endIso);
  const fin = financeStatsFor(monthKey);
  const busiestIndex = s.doneByDay.indexOf(Math.max(...s.doneByDay));
  return {
    monthKey,
    label: monthLabelFor(monthKey),
    tasksDone: s.doneTasks,
    busiestDay: s.doneTasks ? s.days[busiestIndex] : "",
    busiestCount: s.doneTasks ? s.doneByDay[busiestIndex] : 0,
    topLists: Object.entries(s.byList).sort((a, b) => b[1] - a[1]).slice(0, 3),
    focusMinutes: s.focusMinutes,
    focusDays: s.focusByDay.filter((v) => v > 0).length,
    reviewsDone: s.reviewsDone,
    topicsCreated: s.topicsCreated,
    routineAmDays: s.routineAm.filter(Boolean).length,
    routinePmDays: s.routinePm.filter(Boolean).length,
    routineDays: s.days.length,
    perfumeWears: s.perfumeWears,
    topPerfume: s.topPerfume,
    productsOpened: s.productsOpened,
    finance: fin ? {
      income: fin.income, fixed: fin.fixed, variable: fin.variable, total: fin.total, remain: fin.remain,
      topCategories: fin.categories.slice(0, 3), overBudget: fin.overBudget, paidFixed: fin.paidFixed, fixedCount: fin.month.fixed.length
    } : null,
    savedAt: ""
  };
}

// Guarda o retrato do mês anterior na primeira vez que o app abre depois
// que ele termina (uma vez por mês, sincronizado entre aparelhos).
function ensureClosedMonthPortrait() {
  if (!stateHydrated || !passwordReady) return;
  const previousKey = previousMonthKeyOf(currentMonthKey());
  if (monthPortraits[previousKey]) return;
  const portrait = computePortrait(previousKey);
  const hasContent = portrait.tasksDone || portrait.focusMinutes || portrait.reviewsDone || portrait.finance || portrait.perfumeWears || portrait.routineAmDays || portrait.routinePmDays;
  if (!hasContent) return;
  portrait.savedAt = new Date().toISOString();
  monthPortraits[previousKey] = portrait;
  localStorage.setItem(PORTRAITS_STORAGE_KEY, JSON.stringify(monthPortraits));
  syncStateToCloud();
}

function portraitAvailableMonths() {
  const keys = new Set([currentMonthKey(), previousMonthKeyOf(currentMonthKey()), ...Object.keys(monthPortraits)]);
  financeState.months.forEach((m) => keys.add(m.key));
  return [...keys].filter((k) => k <= currentMonthKey()).sort().reverse().slice(0, 12);
}

function openPortrait(monthKey) {
  // Nos primeiros dias do mês, abre o mês que acabou de terminar.
  portraitMonthKey = monthKey || (new Date().getDate() <= 5 ? previousMonthKeyOf(currentMonthKey()) : currentMonthKey());
  renderPortrait();
  $("#portraitBackdrop")?.classList.remove("hidden");
  document.body.classList.add("printing-portrait");
}
function closePortrait() {
  $("#portraitBackdrop")?.classList.add("hidden");
  document.body.classList.remove("printing-portrait");
}

function renderPortrait() {
  const body = $("#portraitBody");
  if (!body) return;
  const saved = monthPortraits[portraitMonthKey];
  const isOpenMonth = portraitMonthKey === currentMonthKey();
  const p = saved || computePortrait(portraitMonthKey);
  $("#portraitMonths").innerHTML = portraitAvailableMonths().map((key) => `<button type="button" class="month-chip-lite${key === portraitMonthKey ? " active" : ""}" data-portrait-month="${key}">${escapeHtml(monthLabelFor(key).replace(/ de \d{4}$/, ""))}${monthPortraits[key] ? " ✓" : ""}</button>`).join("");
  const fmtFull = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const f = p.finance;
  const stat = (value, label) => `<div class="pt-stat"><b>${value}</b><span>${label}</span></div>`;

  body.innerHTML = `
    <header class="pt-head">
      <p class="pt-eyebrow">Retrato do mês</p>
      <h2>${escapeHtml(p.label)}</h2>
      <p class="pt-note">${isOpenMonth ? "Mês em andamento: os números mudam até o último dia." : saved ? `Guardado em ${escapeHtml(new Date(saved.savedAt).toLocaleDateString("pt-BR"))}.` : "Calculado com os dados que existem hoje."}</p>
    </header>

    <section class="pt-section">
      <h3>Tarefas</h3>
      <div class="pt-stats">
        ${stat(p.tasksDone, p.tasksDone === 1 ? "tarefa concluída" : "tarefas concluídas")}
        ${p.busiestDay ? stat(p.busiestCount, "no dia mais produtivo") : ""}
      </div>
      ${p.busiestDay ? `<p class="pt-line">Dia mais produtivo: <b>${escapeHtml(fmtFull.format(dateOfIso(p.busiestDay)))}</b></p>` : ""}
      ${p.topLists.length ? `<p class="pt-line">Listas com mais conclusões: ${p.topLists.map(([name, n]) => `<b>${escapeHtml(name)}</b> (${n})`).join(", ")}</p>` : ""}
      ${!p.tasksDone ? `<p class="pt-line muted">A contagem de tarefas concluídas começou em setembro de 2026.</p>` : ""}
    </section>

    <section class="pt-section">
      <h3>Finanças</h3>
      ${f ? `
        <div class="pt-stats">
          ${stat(escapeHtml(formatMoney(f.income)), "renda")}
          ${stat(escapeHtml(formatMoney(f.total)), "gastos")}
          ${stat(`<span class="${f.remain < 0 ? "neg" : "pos"}">${escapeHtml(formatMoney(f.remain))}</span>`, f.remain < 0 ? "no vermelho" : "de saldo")}
        </div>
        <p class="pt-line">Fixos ${escapeHtml(formatMoney(f.fixed))} · variáveis ${escapeHtml(formatMoney(f.variable))} · ${f.paidFixed} de ${f.fixedCount} contas fixas pagas</p>
        ${f.topCategories.length ? `<p class="pt-line">Onde mais gastou: ${f.topCategories.map(([cat, v]) => `<b>${escapeHtml(cat)}</b> ${escapeHtml(formatMoney(v))}`).join(" · ")}</p>` : ""}
        ${f.overBudget.length ? `<p class="pt-line neg">Passou do orçamento: ${escapeHtml(f.overBudget.join(", "))}</p>` : ""}`
        : `<p class="pt-line muted">Nenhum mês de Finanças cadastrado.</p>`}
    </section>

    <section class="pt-section">
      <h3>Estudos</h3>
      <div class="pt-stats">
        ${stat(escapeHtml(formatMinutes(p.focusMinutes)), "de foco")}
        ${stat(p.focusDays, p.focusDays === 1 ? "dia com Pomodoro" : "dias com Pomodoro")}
        ${stat(p.reviewsDone, p.reviewsDone === 1 ? "revisão feita" : "revisões feitas")}
      </div>
      ${p.topicsCreated ? `<p class="pt-line">${plural(p.topicsCreated, "tópico novo", "tópicos novos")} na revisão espaçada</p>` : ""}
    </section>

    <section class="pt-section">
      <h3>Beleza</h3>
      <div class="pt-stats">
        ${stat(`${p.routineAmDays}<small>/${p.routineDays}</small>`, "manhãs com rotina completa")}
        ${stat(`${p.routinePmDays}<small>/${p.routineDays}</small>`, "noites com rotina completa")}
        ${stat(p.perfumeWears, p.perfumeWears === 1 ? "uso de perfume" : "usos de perfume")}
      </div>
      ${p.topPerfume ? `<p class="pt-line">Perfume do mês: <b>${escapeHtml(p.topPerfume[0])}</b> (${plural(p.topPerfume[1], "uso", "usos")})</p>` : ""}
      ${p.productsOpened ? `<p class="pt-line">${plural(p.productsOpened, "produto aberto", "produtos abertos")}</p>` : ""}
    </section>`;
}

function buildMonthPortraitReminders(now) {
  if (!userPreferences.monthPortrait) return [];
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0, 20, 0);
  if (last.getTime() <= now.getTime() || last.getTime() - now.getTime() > 7 * 86400000) return [];
  const label = monthLabelFor(currentMonthKey()).replace(/ de \d{4}$/, "");
  const s = periodStats(`${currentMonthKey()}-01`, isoOfDate(last));
  const bits = [plural(s.doneTasks, "tarefa concluída", "tarefas concluídas")];
  if (s.focusMinutes) bits.push(formatMinutes(s.focusMinutes) + " de foco");
  return [{
    taskId: "month-portrait-" + currentMonthKey(),
    title: `📸 ${label} termina hoje`,
    body: `Até agora: ${bits.join(" · ")}. Toque para ver o retrato do mês.`,
    fireAt: last
  }];
}

// ===== Cartão "Seu dia" (tela Hoje) =====
// Junta num lugar só o que está espalhado por várias telas: rotina de skin
// care, perfume sugerido, hábitos dos desafios, revisões que vencem e contas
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

  challengeState.forEach((c) => {
    if (challengeStatus(c, iso) !== "active" || !challengeOnDay(c, iso)) return;
    const due = challengeDueHabits(c, iso);
    // Hábito "x vezes por semana" só entra quando a semana depende de hoje.
    const weekly = challengeWeeklyPending(c, iso, true);
    if (!due.length && !weekly.length) return;
    const complete = (!due.length || challengeDayPerfect(c, iso)) && !weekly.length;
    const parts = [];
    if (due.length) parts.push(`${challengeDoneCount(c, iso)}/${due.length}`);
    if (weekly.length) parts.push(weekly.map((h) => h.title).join(" · ") + " (da semana)");
    items.push({
      icon: challengeArea(c.area).icon,
      text: `${c.title} · ${parts.join(" · ")}`,
      done: complete,
      doneText: `${c.title}: dia cumprido`,
      alert: weekly.length > 0,
      action: complete ? null : { label: "Marcar", yd: "challenge", id: c.id }
    });
  });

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

  const month = financeState.months.find((m) => m.key === currentMonthKey());
  if (month) {
    month.fixed.forEach((e) => {
      if (!e.dueDay || e.paid) return;
      const due = toIsoDate(dueDateFor(month.key, e.dueDay));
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
  // quadro à parte: aqui ficam desafios, contas e parcelas.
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
      case "challenge":
        openChallengeView(id);
        return;
      case "reviews":
        openDeepLink("revisoes");
        return;
      case "study":
        currentView = "studies";
        render();
        setStudiesTab("tasks");
        return;
      case "bill": {
        const month = financeState.months.find((m) => m.key === currentMonthKey());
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
  const views = { financas: "finance", beleza: "beauty", revisoes: "studies", hoje: "today", senhas: "vault", desafios: "challenges" };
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
  if (target === "retrato") { currentView = "overview"; render(); openPortrait(); return; }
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
    if (target === "revisoes") studiesTab = "reviews";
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
  if (id) {
    const oldTask = tasks.find((task) => task.id === id);
    Object.assign(oldTask, data);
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
async function hashPassword(password) {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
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
const SYNCED_DOC_IDS = [1, 2, 4, 5, 6, 7];
const reconcilingDocs = new Set();
const syncErrors = new Map();
const syncSuccessAt = new Map();
const SYNC_DOC_LABELS = { 1: "Tarefas e listas", 2: "Finanças", 4: "Estudos", 5: "Beleza", 6: "Jurisprudência e provas", 7: "Senhas (cifradas)" };

function docHydrated(id) {
  return ({ 1: stateHydrated, 2: financeHydrated, 4: studiesHydrated, 5: beautyHydrated, 6: studyLibHydrated, 7: vaultHydrated })[Number(id)] === true;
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
        if (serialized) { saveSyncBase(id, serialized); fsLastApplied.set(String(id), serialized); }
        applyDocLocally(id, data);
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
function saveSyncBase(id, serialized) {
  try { localStorage.setItem(syncKey("base", id), serialized); }
  catch { try { localStorage.removeItem(syncKey("base", id)); } catch {} }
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
  if (id === VAULT_ROW_ID) return vaultState ? clone(vaultState) : null;
  return null;
}
function applyDocLocally(id, data) {
  if (id === STATE_ROW_ID) applyRemoteState(data);
  else if (id === FINANCE_ROW_ID) applyFinanceRemote(data);
  else if (id === STUDIES_ROW_ID) applyStudiesRemote(data);
  else if (id === BEAUTY_ROW_ID) applyBeautyRemote(data);
  else if (id === STUDY_LIB_ROW_ID) applyStudyLibRemote(data);
  else if (id === VAULT_ROW_ID) applyVaultRemote(data);
}
function markDocHydrated(id) {
  if (id === STATE_ROW_ID) stateHydrated = true;
  else if (id === FINANCE_ROW_ID) financeHydrated = true;
  else if (id === STUDIES_ROW_ID) studiesHydrated = true;
  else if (id === BEAUTY_ROW_ID) beautyHydrated = true;
  else if (id === STUDY_LIB_ROW_ID) studyLibHydrated = true;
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
  // Listas sem id (datas de uso, registros do Pomodoro...): o item é o próprio valor.
  const identity = byId ? itemIdentity : (item) => stableStringify(item);
  const index = (arr) => { const map = new Map(); arr.forEach((item) => map.set(identity(item), item)); return map; };
  const B = index(base), L = index(local), R = index(remote);
  const order = [...R.keys()];
  L.forEach((_, key) => { if (!R.has(key)) order.push(key); });
  const out = [];
  order.forEach((key) => {
    const b = B.get(key), l = L.get(key), r = R.get(key);
    if (l !== undefined && r !== undefined) out.push(byId ? mergeValue(b, l, r) : l);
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
    if (!sameValue(merged, local)) applyDocLocally(id, merged);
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
  if (tracked && finalData !== data && !sameValue(finalData, localDocData(numericId))) applyDocLocally(numericId, finalData);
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
      if (tracked && serialized && fromServer && !snap.metadata.hasPendingWrites) {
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
      onData(incoming);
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
  { id: STATE_ROW_ID, label: "Tarefas, listas e desafios" },
  { id: FINANCE_ROW_ID, label: "Finanças" },
  { id: HEALTH_ROW_ID, label: "Saúde (arquivada)" },
  { id: STUDIES_ROW_ID, label: "Estudos" },
  { id: BEAUTY_ROW_ID, label: "Beleza" },
  { id: STUDY_LIB_ROW_ID, label: "Jurisprudência e provas" },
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
  if (id === STATE_ROW_ID) return (Array.isArray(data.tasks) ? data.tasks.length : 0) + " tarefas" + (Array.isArray(data.challenges) && data.challenges.length ? ", " + data.challenges.length + " desafios" : "");
  if (id === FINANCE_ROW_ID) return (Array.isArray(data.months) ? data.months.length : 0) + " meses";
  if (id === STUDIES_ROW_ID) return (Array.isArray(data.tasks) ? data.tasks.length : 0) + " tarefas de estudo";
  if (id === STUDY_LIB_ROW_ID) return (Array.isArray(data.jurisprudence) ? data.jurisprudence.length : 0) + " julgados, " + (Array.isArray(data.exams) ? data.exams.length : 0) + " provas";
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
  return { tasks, user_buckets: userBuckets, preferences: userPreferences, portraits: monthPortraits, challenges: challengeState };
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
    if (data.portraits && typeof data.portraits === "object") {
      monthPortraits = { ...monthPortraits, ...normalizePortraits(data.portraits) };
      localStorage.setItem(PORTRAITS_STORAGE_KEY, JSON.stringify(monthPortraits));
    }
    if (Array.isArray(data.challenges)) {
      challengeState = normalizeChallenges(data.challenges);
      localStorage.setItem(CHALLENGES_STORAGE_KEY, JSON.stringify(challengeState));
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
  return fsWatch(FINANCE_ROW_ID, (data) => {
    if (data) applyFinanceRemote(data);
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

function updateAuthMode() {
  const registering = authMode === "register";
  $("#authTitle").textContent = registering ? "Criar sua conta" : "Entrar no ritmo";
  $("#authTagline").textContent = registering ? "Crie sua conta para começar a organizar sua rotina." : "Entre na sua conta para acessar suas tarefas.";
  $("#authConfirmRow").classList.toggle("hidden", !registering);
  $("#passwordUnlockBtn span").textContent = registering ? "Criar conta" : "Entrar";
  $("#authModeToggle").textContent = registering ? "Já tenho uma conta" : "Ainda não tenho conta";
  $("#authMessage").textContent = "";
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

  const isNewUser = prepareLocalStateForUser(user.uid);
  authUser = user;
  passwordReady = true;
  flushPendingWeather();
  await fsReady;
  // (A limpeza única da conta que começou vazia foi feita em set/2026 e ficou
  // registrada na nuvem; o código e o e-mail da conta saíram do app.)
  const isAdmin = ADMIN_EMAILS.has((user.email || "").toLowerCase());
  document.body.dataset.role = isAdmin ? "admin" : "user";
  if (isNewUser && isAdmin && localStorage.getItem(LEGACY_STATE_KEY) && !(await fsPull(STATE_ROW_ID))) {
    if (confirm("Encontramos dados antigos neste navegador. Deseja importá-los para esta conta?")) {
      restoreLegacyState();
    }
  }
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
  setTimeout(ensureClosedMonthPortrait, 25000);
  setTimeout(gcalRefreshStatus, 8000);
  openDeepLink(pendingDeepLink);
  refreshPushSubscription();
  syncPushRemindersSoon(10000);
}

// Seções cujo armazenamento local não tem dono na chave (vêm de antes de o app
// ter contas). Senhas já guarda por conta e não entra aqui.
function sharedLocalSectionKeys() {
  return [STORAGE_KEY, BUCKETS_STORAGE_KEY, PREFERENCES_STORAGE_KEY, PORTRAITS_STORAGE_KEY, CHALLENGES_STORAGE_KEY, FINANCE_STORAGE_KEY,
    STUDIES_STORAGE_KEY, STUDY_LIB_STORAGE_KEY, BEAUTY_STORAGE_KEY];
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
  monthPortraits = {};
  challengeState = [];
  financeState = defaultFinanceState();
  studiesState = defaultStudiesState();
  beautyState = defaultBeautyState();
  studyLibState = defaultStudyLibState();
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
    preserveLegacyState();
    tasks = [];
    userBuckets = sanitizeBuckets(structuredClone(DEFAULT_BUCKETS));
    financeState = defaultFinanceState();
    studiesState = defaultStudiesState();
      beautyState = defaultBeautyState();
    studyLibState = defaultStudyLibState();
    localStorage.removeItem(STUDY_LIB_STORAGE_KEY);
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

function preserveLegacyState() {
  if (localStorage.getItem(LEGACY_STATE_KEY)) return;
  try {
    localStorage.setItem(LEGACY_STATE_KEY, JSON.stringify({ tasks, userBuckets, financeState, studiesState, beautyState, studyLibState }));
  } catch (error) {
    console.warn("Não foi possível preservar os dados locais antigos:", error);
  }
}

function restoreLegacyState() {
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STATE_KEY) || "null");
    if (!legacy) return;
    tasks = Array.isArray(legacy.tasks) ? legacy.tasks.map(normalizeTask) : [];
    userBuckets = sanitizeBuckets(legacy.userBuckets || structuredClone(DEFAULT_BUCKETS));
    financeState = normalizeFinance(legacy.financeState || defaultFinanceState());
    studiesState = normalizeStudies(legacy.studiesState || defaultStudiesState());
    beautyState = normalizeBeauty(legacy.beautyState || defaultBeautyState());
    localStorage.setItem(BEAUTY_STORAGE_KEY, JSON.stringify(beautyState));
    studyLibState = normalizeStudyLib(legacy.studyLibState || defaultStudyLibState());
    localStorage.setItem(STUDY_LIB_STORAGE_KEY, JSON.stringify(studyLibState));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    localStorage.setItem(BUCKETS_STORAGE_KEY, JSON.stringify(userBuckets));
    localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(financeState));
    localStorage.setItem(STUDIES_STORAGE_KEY, JSON.stringify(studiesState));
    refreshListOptions();
    render();
  } catch (error) {
    console.warn("Não foi possível importar o backup local:", error);
  }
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
    { id: STUDY_LIB_ROW_ID, data: studyLibState }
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
initStudiesByExam();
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
initOverview();
initGoogleCalendar();
updatePushButton();
$("#closeBackupsBtn")?.addEventListener("click", closeBackupsModal);
$("#backupsBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeBackupsModal(); });

$("#addFixedBtn")?.addEventListener("click", () => addFinanceEntry("fixed"));
$("#addVariableBtn")?.addEventListener("click", () => addFinanceEntry("variable"));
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

$("#calPrevMonthBtn")?.addEventListener("click", () => {
  calCurrentDate.setMonth(calCurrentDate.getMonth() - 1);
  renderCalendar();
});
$("#calNextMonthBtn")?.addEventListener("click", () => {
  calCurrentDate.setMonth(calCurrentDate.getMonth() + 1);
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
