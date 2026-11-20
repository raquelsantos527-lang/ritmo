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

// ===== Retrato do mês e Desafios (removidos em out/2026) =====
// Os campos `portraits` e `challenges` saem do documento das tarefas na
// próxima gravação; os backups diários anteriores ainda têm os dois. Aqui só
// se apaga a cópia local.
try { ["ritmo-portraits-v1", "ritmo-challenges-v1"].forEach((k) => localStorage.removeItem(k)); } catch {}

let fsDb = null;
let fbAuth = null;
let authUser = null;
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

