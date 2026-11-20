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
