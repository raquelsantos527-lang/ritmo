// Abre o Ritmo num navegador simulado (jsdom) com uma nuvem Firestore falsa
// em memória, e devolve acesso às variáveis internas do app.js.
//
//   const app = await loadApp({ cloud, storage });
//   await app.login("A");  ...  app.close();
//
// `cloud` (Map caminho -> documento) pode ser compartilhado entre duas
// instâncias para simular dois aparelhos; `storage` (objeto) pré-carrega o
// localStorage, para simular abrir o app de novo no mesmo navegador.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const PUBLIC = path.join(__dirname, "..", "..", "public");
const html = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8").replace(/<script[\s\S]*?<\/script>/g, "");
const appSource = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");

// Variáveis internas expostas aos testes (getters, porque muitas são `let`).
const EXPOSE = `
  ensureStudySubject, studySubjectLevel, studyWeakSubjects, studyReviewPace, flowSpreadLateReviews, flowRestartTomorrow,
  resetStudies, scheduleTodayTaskIds, checkScheduleBlock, scheduleBlockDone, scheduleDoneOn,
  get tasks() { return tasks; }, set tasks(v) { tasks = v; },
  get financeState() { return financeState; },
  get studiesState() { return studiesState; },
  get beautyState() { return beautyState; },
  get currentView() { return currentView; }, set currentView(v) { currentView = v; }, yourDayItems, renderYourDay,
  get beautyTab() { return beautyTab; },
  get stateHydrated() { return stateHydrated; },
  get financeUnlockedMonthKey() { return financeUnlockedMonthKey; },
  set financeActiveMonthIndex(v) { financeActiveMonthIndex = v; },
  createStudyPlan, replanStudyPlan, studyPlanStatus, studyPlanFor, renderStudies, get studyLibState() { return studyLibState; }, financePerDay, renderFinanceSummary, parseMoney, moneyInputDisplay, buildMorningSummaryReminders, set userPreferences(v) { userPreferences = v; }, get userPreferences() { return userPreferences; }, exportAllData, beautyShoppingToggle, beautyPriceInfo, renderBeauty, save, saveFinance, saveStudies, saveBeauty, render, renderFinance,
  isMonthEditable, financeActiveMonth, latestFinanceMonthKey,
  fifthBusinessDay, financeCycleKeyOf, financeCycleBounds, financeDueDate, autoEntrada, financeSplitTotals, financeSplitOn, buildFinancePushReminders,
  investmentProjection, normalizeFinance, goalStatus, investmentsSummary, renderInvestments, openInvestContribModal, currentMonthKey, addMonthsToKey,
  mergeValue, itemIdentity, stableStringify, loadSyncBase, pendingDocs,
  reviewsForView, addEditalPack, EDITAL_PACKS, studyTrail, studyTrailLabel, studySubjectGroups, get studiesTab() { return studiesTab; }, setStudiesTab, get calSelectedDate() { return calSelectedDate; }, set calSelectedDate(v) { calSelectedDate = v; },
  SYNCED_DOC_IDS, BACKUP_SECTIONS, get bibState() { return bibState; }, bibImportText, bibFromSeed, bibGenerateWeek, bibCompleteBlock, bibReopenBlock, bibMetrics, bibSearch, bibNextTopic, bibDeleteTopic, bibUndo, bibSaveBlock, bibSaveLog, bibDeleteLog, bibDoReview, bibMergeIn, normalizeBib, BIB_ROW_ID, bibRoutineHtml, bibWeekStart, renderBibTab, STATE_ROW_ID, FINANCE_ROW_ID,
  createStudySchedule, scheduleDayBlocks, schedulePhases, replanStudySchedule, addDaysIso,
  scheduleTracks, scheduleSubjectOrder, scheduleNextStudyDay, scheduleCountedBlocks, scheduleMovableTasks, normalizeStudySchedule, deleteExam,
  createMixSchedule, mixContentTasks, normalizeSearchText, flowSync, flowQueue, mixBaseDays, onStudyStageItemChanged, onStudyTaskCheck, scheduleBehind, flowPinToday, setSchedulePause, schedulePaused,
  routineBlocksFor, resolveTaskSlot, reorderTaskInList, reorderRoutineTask, reorderRoutineStep, planTaskTo, placeInWeekPlan, studyExamLabel, moveStudyPiece, setStudyPieceWhen, openStudiesModal, suggestTaskSlot, openTaskModal, normalizeTask, today, toIsoDate, renderWeather, openCompleteReviewModal, openReviewPicker, applyScheduleSwap, scheduleSwapPlan, editalMatchTopics, mixTitleSet, mixTracks, normalizeStudies, scheduleIsSkill,
  anpdEnsureSeed, anpdCtx, anpdSubjectMetrics, anpdTrackReport, anpdOverall, anpdEvolution, anpdAttention, anpdBuildItems, anpdPlanDay, anpdEnsureToday, anpdRegenerateToday, anpdPinToday, anpdSyncPlan, anpdEnsureTask, anpdCompleteStudy, anpdRecordQuestions, anpdRecordRecall, anpdProjection, anpdTimeByTrack, anpdWeek, anpdDueReviews, anpdNextStep, anpdPrepare, anpdMoveToTomorrow, anpdOpenSubjectDialog, anpdOpenModuleDialog, anpdOpenPerfDialog
`;

function fakeFirebase(cloud) {
  const listeners = new Map();
  let authCallback = null;
  const snap = (p) => ({
    id: p.split("/").pop(),
    exists: () => cloud.has(p),
    data: () => (cloud.has(p) ? structuredClone(cloud.get(p)) : undefined),
    metadata: { fromCache: false, hasPendingWrites: false }
  });
  const notify = (p) => (listeners.get(p) || new Set()).forEach((cb) => setTimeout(() => cb(snap(p)), 0));
  const emptyQuery = { docs: [], empty: true, size: 0, forEach() {} };
  const fb = {
    getApps: () => [], getApp: () => ({}), initializeApp: () => ({}),
    initializeFirestore: () => ({ fake: true }), getAuth: () => ({ fake: true }),
    onAuthStateChanged: (auth, cb) => { authCallback = cb; setTimeout(() => cb(null), 0); return () => {}; },
    signOut: async () => { setTimeout(() => authCallback && authCallback(null), 0); },
    doc: (db, ...parts) => ({ path: parts.join("/") }),
    collection: (db, ...parts) => ({ path: parts.join("/") }),
    query: (c) => c, orderBy: () => ({}), limit: () => ({}), where: () => ({}),
    getDocs: async () => emptyQuery, getDocsFromServer: async () => emptyQuery,
    addDoc: async () => ({ id: "x" }), deleteDoc: async () => {}, serverTimestamp: () => new Date().toISOString(),
    getDoc: async (ref) => snap(ref.path),
    getDocFromServer: async (ref) => snap(ref.path),
    onSnapshot: (ref, ...args) => {
      const cb = args.find((a) => typeof a === "function");
      if (!listeners.has(ref.path)) listeners.set(ref.path, new Set());
      listeners.get(ref.path).add(cb);
      setTimeout(() => cb(snap(ref.path)), 0);
      return () => listeners.get(ref.path).delete(cb);
    },
    setDoc: async (ref, data) => { assertNoNestedArrays(data, ref.path); cloud.set(ref.path, structuredClone(data)); notify(ref.path); },
    runTransaction: async (db, fn) => {
      const writes = [];
      const tx = { get: async (ref) => snap(ref.path), set: (ref, data) => { assertNoNestedArrays(data, ref.path); writes.push([ref.path, structuredClone(data)]); } };
      const out = await fn(tx);
      writes.forEach(([p, d]) => { cloud.set(p, d); notify(p); });
      return out;
    },
    // Grava na nuvem "por fora" (outro aparelho), sem avisar os ouvintes ainda.
    _silentSet: (p, data) => cloud.set(p, structuredClone(data)),
    _notify: notify,
    _signIn: (uid, email) => authCallback({ uid, email: email || uid + "@teste.local", displayName: uid, getIdToken: async () => "token-de-teste" })
  };
  return fb;
}

// O Firestore de verdade recusa a gravação inteira se houver um array dentro
// de outro array ("Nested arrays are not supported"). A nuvem falsa faz o mesmo,
// para que um formato assim quebre os testes em vez de quebrar a sincronização.
function assertNoNestedArrays(value, docPath, insideArray = false) {
  if (Array.isArray(value)) {
    if (insideArray) throw new Error(`Function Transaction.set() called with invalid data. Nested arrays are not supported (found in document ${docPath})`);
    value.forEach((item) => assertNoNestedArrays(item, docPath, true));
  } else if (value && typeof value === "object") {
    Object.values(value).forEach((item) => assertNoNestedArrays(item, docPath, false));
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// `now` ("2026-10-12T09:00"): o app passa a achar que abriu nesse momento (o
// relógio continua andando a partir dali). Para os testes que dependem das
// datas fixas dos editais prontos, que deixariam de valer com o passar dos dias.
async function loadApp({ cloud = new Map(), storage = {}, url = "http://localhost/", now = null } = {}) {
  const dom = new JSDOM(html, { url, pretendToBeVisual: true, runScripts: "outside-only" });
  const { window } = dom;
  if (now) {
    const RealDate = window.Date;
    const offset = new RealDate(now).getTime() - RealDate.now();
    if (Number.isNaN(offset)) throw new Error("loadApp: data inválida em `now`: " + now);
    class ShiftedDate extends RealDate {
      constructor(...args) {
        if (args.length) super(...args); else super(RealDate.now() + offset);
      }
      static now() { return RealDate.now() + offset; }
    }
    window.Date = ShiftedDate;
  }
  const errors = [];
  window.addEventListener("error", (e) => errors.push(e.message));
  Object.entries(storage).forEach(([k, v]) => window.localStorage.setItem(k, v));

  // O que o jsdom não tem.
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  window.scrollTo = () => {};
  window.HTMLElement.prototype.scrollIntoView = function () {};
  window.HTMLCanvasElement.prototype.getContext = () => null;
  window.IntersectionObserver = window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.fetch = async () => ({ ok: false, status: 401, json: async () => ({ error: "sem rede nos testes" }), text: async () => "" });
  window.URL.createObjectURL = () => "blob:teste";
  window.URL.revokeObjectURL = () => {};
  window.alert = () => {};
  window.confirm = () => true;
  window.prompt = () => (window.__promptAnswer ?? null);
  if (!window.crypto || !window.crypto.subtle) Object.defineProperty(window, "crypto", { value: require("crypto").webcrypto });
  window.structuredClone = window.structuredClone || structuredClone;

  // Temporizadores do app ficam anotados para serem cancelados no close():
  // sem isso, um salvamento atrasado podia disparar depois do fim do teste,
  // com a janela já fechada ("localStorage is not defined"), e derrubar a
  // rodada inteira de forma intermitente.
  const timers = new Set();
  const { setTimeout: st, setInterval: si, clearTimeout: ct, clearInterval: ci } = window;
  window.setTimeout = (fn, ms, ...args) => {
    const id = st.call(window, (...a) => { timers.delete(id); if (typeof fn === "function") fn(...a); }, ms, ...args);
    timers.add(id);
    return id;
  };
  window.setInterval = (fn, ms, ...args) => { const id = si.call(window, fn, ms, ...args); timers.add(id); return id; };
  window.clearTimeout = (id) => { timers.delete(id); ct.call(window, id); };
  window.clearInterval = (id) => { timers.delete(id); ci.call(window, id); };

  const fb = fakeFirebase(cloud);
  window.__fbModular = fb;
  window.__fbReady = Promise.resolve();
  window.FIREBASE_CONFIG = { apiKey: "teste", projectId: "teste", authDomain: "teste", appId: "teste" };

  const internals = new window.Function(appSource + ";\nreturn {" + EXPOSE + "};")();
  await wait(20); // deixa o Firebase falso "iniciar"

  return {
    window, document: window.document, cloud, errors, fb, internals,
    get state() { return internals; },
    async login(uid, settle = 300, email) { fb._signIn(uid, email); await wait(settle); },
    async logout(settle = 200) {
      window.document.querySelector("#logoutBtn").click();
      await wait(settle);
    },
    storageSnapshot() {
      const out = {};
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        out[k] = window.localStorage.getItem(k);
      }
      return out;
    },
    close() {
      timers.forEach((id) => { ct.call(window, id); ci.call(window, id); });
      timers.clear();
      window.close();
    }
  };
}

module.exports = { loadApp, wait };
