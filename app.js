const STORAGE_KEY = "ritmo-tasks-v2";
const MIGRATION_KEY = "ritmo-board-migration-v1";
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

let sbClient = null;
let unsubscribeRealtime = null;
let isSyncingFromCloud = false;
let isSyncingFinanceFromCloud = false;
let passwordReady = false;
const APP_PASSWORD_HASH = "8e11d073cbeb7402805f626eff5325956a2f583aa3fa479a8ba87fd6dcb795a6";

if (window.supabase && window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.url) {
  try {
    sbClient = window.supabase.createClient(window.SUPABASE_CONFIG.url, window.SUPABASE_CONFIG.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
  } catch (e) {
    console.error("Supabase init error:", e);
  }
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
let currentBucket = null;
let currentFilter = "all";
let draftSteps = [];
let calCurrentDate = new Date();
let calSelectedDate = today();

const FINANCE_STORAGE_KEY = "ritmo-finance-v1";
const FINANCE_ROW_ID = 2;
let financeActiveMonthIndex = 0;
let financeState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(FINANCE_STORAGE_KEY) || "null");
    if (stored && Array.isArray(stored.months) && stored.months.length) return normalizeFinance(stored);
  } catch {}
  return defaultFinanceState();
})();

// ===== Saúde =====
const HEALTH_STORAGE_KEY = "ritmo-health-v1";
const HEALTH_ROW_ID = 3;
const HEALTH_APP_SECRET = "ritmo-shoyu-2026-saude";
let healthJustEntered = false;
let healthState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(HEALTH_STORAGE_KEY) || "null");
    if (stored) return normalizeHealth(stored);
  } catch {}
  return defaultHealthState();
})();

function defaultHealthState() {
  return {
    calMeta: 2100,
    weightLog: [],
    foods: [],
    chat: []
  };
}
function normalizeHealth(raw) {
  return {
    calMeta: Number(raw.calMeta) || 2100,
    weightLog: (Array.isArray(raw.weightLog) ? raw.weightLog : []).map((w) => ({ date: String(w.date || ""), kg: Number(w.kg) || 0 })).filter((w) => w.kg > 0),
    foods: (Array.isArray(raw.foods) ? raw.foods : []).map((f) => ({ id: f.id || makeId(), date: String(f.date || ""), name: String(f.name || ""), kcal: Number(f.kcal) || 0, protein: Number(f.protein) || 0, carbs: Number(f.carbs) || 0, fat: Number(f.fat) || 0, time: String(f.time || "") })).filter((f) => f.name),
    chat: (Array.isArray(raw.chat) ? raw.chat : []).filter((m) => m && m.role && m.content)
  };
}
function saveHealth() {
  localStorage.setItem(HEALTH_STORAGE_KEY, JSON.stringify(healthState));
  syncHealthToCloud();
}
function syncHealthToCloud() {
  if (!passwordReady || !sbClient) return;
  sbClient.from("ritmo_state").upsert({
    id: HEALTH_ROW_ID,
    tasks: healthState,
    user_buckets: [],
    updated_at: new Date().toISOString()
  }, { onConflict: "id" })
    .then(({ error }) => {
      if (error) console.warn("Health sync error:", error);
    });
}
function pullHealthFromCloud() {
  if (!sbClient) return;
  sbClient.from("ritmo_state").select("*").eq("id", HEALTH_ROW_ID).maybeSingle()
    .then(({ data, error }) => {
      if (error || !data || !data.tasks) return;
      applyHealthRemote(data.tasks);
    });
}
function applyHealthRemote(data) {
  if (!data) return;
  const active = document.activeElement;
  if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;
  healthState = normalizeHealth(data);
  localStorage.setItem(HEALTH_STORAGE_KEY, JSON.stringify(healthState));
  if (currentView === "health") renderHealth();
}
function listenToHealth() {
  if (!sbClient) return;
  sbClient.from("ritmo_state").select("*").eq("id", HEALTH_ROW_ID).maybeSingle()
    .then(({ data, error }) => {
      if (error || !data || !data.tasks) return;
      applyHealthRemote(data.tasks);
    });
}

// ===== Programação de Revisões (Estudos) =====
const STUDY_REVIEWS_STORAGE_KEY = "ritmo-study-reviews-v1";
const STUDY_REVIEWS_ROW_ID = 4;
let studyActiveFilter = "today";
let studySearchQuery = "";

let studyReviewsState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(STUDY_REVIEWS_STORAGE_KEY) || "null");
    if (stored && Array.isArray(stored.topics)) return normalizeStudyReviews(stored);
  } catch {}
  return defaultStudyReviewsState();
})();

function defaultStudyReviewsState() {
  return {
    topics: [
      {
        id: makeId(),
        subject: "Direito Administrativo",
        title: "Lei 14.133 - Licitações e Contratos",
        studyDate: today(),
        cycleModel: "classic",
        customIntervals: [1, 7, 15, 30, 60],
        reviews: generateReviewSchedule(today(), [1, 7, 15, 30, 60]),
        notes: "Modalidades de Licitação (Art. 28 a 32)",
        difficulty: "medium",
        createdAt: new Date().toISOString()
      },
      {
        id: makeId(),
        subject: "Direito Tributário",
        title: "Sistema Tributário Nacional (CF/88)",
        studyDate: inDays(-7),
        cycleModel: "classic",
        customIntervals: [1, 7, 15, 30, 60],
        reviews: [
          { stage: "R1", dayOffset: 1, dueDate: inDays(-6), done: true, completedAt: inDays(-6), score: "90%", notes: "Revisado com questões" },
          { stage: "R7", dayOffset: 7, dueDate: today(), done: false, completedAt: null, score: "", notes: "" },
          { stage: "R15", dayOffset: 15, dueDate: inDays(8), done: false, completedAt: null, score: "", notes: "" },
          { stage: "R30", dayOffset: 30, dueDate: inDays(23), done: false, completedAt: null, score: "", notes: "" },
          { stage: "R60", dayOffset: 60, dueDate: inDays(53), done: false, completedAt: null, score: "", notes: "" }
        ],
        notes: "Arts. 145 a 162 da CF",
        difficulty: "hard",
        createdAt: new Date().toISOString()
      }
    ]
  };
}

function normalizeStudyReviews(raw) {
  return {
    topics: (Array.isArray(raw?.topics) ? raw.topics : []).map((t) => ({
      id: t.id || makeId(),
      subject: String(t.subject || "Geral").trim(),
      title: String(t.title || "").trim(),
      studyDate: String(t.studyDate || today()),
      cycleModel: String(t.cycleModel || "classic"),
      customIntervals: Array.isArray(t.customIntervals) ? t.customIntervals : [1, 7, 15, 30, 60],
      reviews: Array.isArray(t.reviews) ? t.reviews.map((r, i) => ({
        stage: r.stage || ("R" + (r.dayOffset || (i + 1))),
        dayOffset: Number(r.dayOffset) || 1,
        dueDate: String(r.dueDate || ""),
        done: Boolean(r.done),
        completedAt: r.completedAt || null,
        score: String(r.score || ""),
        notes: String(r.notes || "")
      })) : [],
      notes: String(t.notes || ""),
      difficulty: String(t.difficulty || "medium"),
      createdAt: t.createdAt || new Date().toISOString()
    })).filter((t) => t.title)
  };
}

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

function saveStudyReviews() {
  localStorage.setItem(STUDY_REVIEWS_STORAGE_KEY, JSON.stringify(studyReviewsState));
  syncStudyReviewsToCloud();
  updateStudyReviewsCountBadge();
}

function syncStudyReviewsToCloud() {
  if (!passwordReady || !sbClient) return;
  sbClient.from("ritmo_state").upsert({
    id: STUDY_REVIEWS_ROW_ID,
    tasks: studyReviewsState,
    user_buckets: [],
    updated_at: new Date().toISOString()
  }, { onConflict: "id" })
    .then(({ error }) => {
      if (error) console.warn("Study reviews sync error:", error);
    });
}

function pullStudyReviewsFromCloud() {
  if (!sbClient) return;
  sbClient.from("ritmo_state").select("*").eq("id", STUDY_REVIEWS_ROW_ID).maybeSingle()
    .then(({ data, error }) => {
      if (error || !data || !data.tasks) return;
      applyStudyReviewsRemote(data.tasks);
    });
}

function applyStudyReviewsRemote(data) {
  if (!data) return;
  const active = document.activeElement;
  if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;
  studyReviewsState = normalizeStudyReviews(data);
  localStorage.setItem(STUDY_REVIEWS_STORAGE_KEY, JSON.stringify(studyReviewsState));
  updateStudyReviewsCountBadge();
  if (currentView === "study-reviews") renderStudyReviews();
}

function listenToStudyReviews() {
  if (!sbClient) return;
  sbClient.from("ritmo_state").select("*").eq("id", STUDY_REVIEWS_ROW_ID).maybeSingle()
    .then(({ data, error }) => {
      if (error || !data || !data.tasks) return;
      applyStudyReviewsRemote(data.tasks);
    });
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

function openGoogleCalendarForReview(topicId, stageIndex) {
  const topic = studyReviewsState.topics.find((t) => t.id === topicId);
  if (!topic || !topic.reviews[stageIndex]) return;
  const review = topic.reviews[stageIndex];
  const title = `Revisão ${review.stage} — ${topic.subject}: ${topic.title}`;
  const date = review.dueDate;
  const notes = `Revisão espaçada ${review.stage} (${review.dayOffset} dias) do tópico: ${topic.title}\nDisciplina: ${topic.subject}\nNotas: ${topic.notes || "Sem anotações"}`;
  
  const url = generateGoogleCalendarUrl({
    title,
    date,
    time: "09:00",
    reminder: "30",
    notes
  });
  window.open(url, "_blank");
}

function playAlarmChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    
    // Tone 1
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

    // Tone 2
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
      if ("Notification" in window && Notification.permission === "granted") {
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

/* ============================= PROGRAMAÇÃO DE REVISÕES ============================= */
function getStudyStats() {
  const todayStr = today();
  let todayCount = 0;
  let overdueCount = 0;
  let weekCount = 0;
  let totalTopics = studyReviewsState.topics.length;
  let completedTopics = 0;

  studyReviewsState.topics.forEach((t) => {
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

function updateStudyReviewsCountBadge() {
  const badge = $("#studyReviewsCount");
  if (!badge) return;
  const stats = getStudyStats();
  const totalPending = stats.todayCount + stats.overdueCount;
  badge.textContent = totalPending;
  badge.setAttribute("data-empty", totalPending === 0 ? "true" : "false");
  if (stats.overdueCount > 0) {
    badge.style.background = "#e11d48";
    badge.style.color = "#fff";
  } else {
    badge.style.background = "";
    badge.style.color = "";
  }
}

function renderStudyReviews() {
  const stats = getStudyStats();
  
  if ($("#studyStatToday")) $("#studyStatToday").textContent = stats.todayCount;
  if ($("#studyStatTodaySub")) $("#studyStatTodaySub").textContent = stats.todayCount === 0 ? "Nenhuma pendente" : (stats.todayCount === 1 ? "1 revisão hoje" : stats.todayCount + " revisões hoje");
  if ($("#studyStatOverdue")) $("#studyStatOverdue").textContent = stats.overdueCount;
  if ($("#studyStatOverdueSub")) $("#studyStatOverdueSub").textContent = stats.overdueCount === 0 ? "Tudo em dia 🎉" : (stats.overdueCount === 1 ? "1 revisão atrasada" : stats.overdueCount + " atrasadas");
  if ($("#studyStatWeek")) $("#studyStatWeek").textContent = stats.weekCount;
  if ($("#studyStatTopics")) $("#studyStatTopics").textContent = stats.totalTopics;
  if ($("#studyStatCompleted")) $("#studyStatCompleted").textContent = stats.completedTopics + " concluídos";

  if ($("#studyTabBadgeToday")) $("#studyTabBadgeToday").textContent = stats.todayCount;
  if ($("#studyTabBadgeWeek")) $("#studyTabBadgeWeek").textContent = stats.weekCount;
  if ($("#studyTabBadgeOverdue")) $("#studyTabBadgeOverdue").textContent = stats.overdueCount;
  if ($("#studyTabBadgeAll")) $("#studyTabBadgeAll").textContent = stats.totalTopics;

  $$(".study-tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.studyFilter === studyActiveFilter);
  });

  const contentArea = $("#studyContentArea");
  if (!contentArea) return;
  contentArea.innerHTML = "";

  const query = (studySearchQuery || "").toLowerCase().trim();
  const matchesQuery = (topic) => {
    if (!query) return true;
    return (
      (topic.subject && topic.subject.toLowerCase().includes(query)) ||
      (topic.title && topic.title.toLowerCase().includes(query)) ||
      (topic.notes && topic.notes.toLowerCase().includes(query))
    );
  };

  const todayStr = today();

  if (studyActiveFilter === "today" || studyActiveFilter === "overdue" || studyActiveFilter === "week") {
    const list = [];
    studyReviewsState.topics.filter(matchesQuery).forEach((topic) => {
      topic.reviews.forEach((review, stageIndex) => {
        if (review.done) return;
        if (studyActiveFilter === "today" && review.dueDate === todayStr) {
          list.push({ topic, review, stageIndex, isToday: true, isOverdue: false });
        } else if (studyActiveFilter === "overdue" && review.dueDate < todayStr) {
          list.push({ topic, review, stageIndex, isToday: false, isOverdue: true });
        } else if (studyActiveFilter === "week" && review.dueDate >= todayStr && review.dueDate <= inDays(7)) {
          list.push({ topic, review, stageIndex, isToday: review.dueDate === todayStr, isOverdue: false });
        }
      });
    });

    list.sort((a, b) => a.review.dueDate.localeCompare(b.review.dueDate));

    if (!list.length) {
      const emptyMsg = studyActiveFilter === "today"
        ? "🎉 Nenhuma revisão agendada para hoje! Excelente ritmo."
        : studyActiveFilter === "overdue"
        ? "✨ Nenhuma revisão atrasada. Tudo em dia!"
        : "📅 Nenhuma revisão prevista para os próximos 7 dias.";
      contentArea.innerHTML = `
        <div class="empty-state">
          <span>📚</span>
          <h3>${emptyMsg}</h3>
          <p>Cadastre novos tópicos de estudo para acompanhar seu ciclo de repetição espaçada.</p>
        </div>
      `;
      return;
    }

    list.forEach(({ topic, review, stageIndex, isToday, isOverdue }) => {
      const card = document.createElement("div");
      card.className = `review-action-card ${isOverdue ? 'is-overdue' : (isToday ? 'is-today' : '')}`;
      card.innerHTML = `
        <div class="review-action-left">
          <span class="review-stage-tag ${isOverdue ? 'overdue' : ''}">${escapeHtml(review.stage)} (${review.dayOffset}d)</span>
          <div class="review-info-main">
            <span class="review-subject-pill">${escapeHtml(topic.subject)}</span>
            <h4 class="review-topic-title">${escapeHtml(topic.title)}</h4>
            <div class="review-meta-line">
              <span>📅 Previsto: <strong>${formatDate(review.dueDate)}</strong></span>
              ${topic.notes ? `<span>· 📝 ${escapeHtml(topic.notes.slice(0, 50))}${topic.notes.length > 50 ? '...' : ''}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="review-action-right">
          <button type="button" class="google-cal-btn small cal-review-btn" title="Agendar revisão no Google Agenda">
            <svg viewBox="0 0 24 24" width="14" height="14"><path fill="#4285F4" d="M19 3h-1V1h-2v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V8h14v11zM7 10h5v5H7z"/></svg>
            <span>Google Agenda</span>
          </button>
          <button type="button" class="complete-review-btn">
            ✓ Revisar
          </button>
        </div>
      `;

      card.querySelector(".cal-review-btn")?.addEventListener("click", () => {
        openGoogleCalendarForReview(topic.id, stageIndex);
      });

      card.querySelector(".complete-review-btn")?.addEventListener("click", () => {
        openCompleteReviewModal(topic.id, stageIndex);
      });

      contentArea.appendChild(card);
    });

  } else {
    // "all" ou "completed"
    let topicsList = studyReviewsState.topics.filter(matchesQuery);
    if (studyActiveFilter === "completed") {
      topicsList = topicsList.filter((t) => t.reviews.length > 0 && t.reviews.every((r) => r.done));
    }

    if (!topicsList.length) {
      contentArea.innerHTML = `
        <div class="empty-state">
          <span>📚</span>
          <h3>${studyActiveFilter === "completed" ? "Nenhum tópico com todas as revisões concluídas ainda." : "Nenhum tópico de estudo cadastrado."}</h3>
          <p>Clique em <strong>+ Novo Tópico de Estudo</strong> acima para cadastrar matérias e matérias de concurso.</p>
        </div>
      `;
      return;
    }

    const diffLabels = { easy: "🟢 Fácil", medium: "🟡 Médio", hard: "🔴 Difícil / Atenção" };

    topicsList.forEach((topic) => {
      const card = document.createElement("div");
      card.className = "study-topic-card";

      const header = document.createElement("div");
      header.className = "topic-card-header";
      header.innerHTML = `
        <div class="topic-card-title-group">
          <span class="review-subject-pill">${escapeHtml(topic.subject)}</span>
          <h3>${escapeHtml(topic.title)}</h3>
          <span class="topic-card-study-date">Estudado em: ${formatFullDate(topic.studyDate)} · Dificuldade: ${diffLabels[topic.difficulty] || "🟡 Médio"}</span>
        </div>
        <div class="topic-card-actions">
          <button type="button" class="topic-action-icon edit-topic-btn" title="Editar tópico">✏️</button>
          <button type="button" class="topic-action-icon delete-topic-btn" title="Excluir tópico">🗑️</button>
        </div>
      `;

      header.querySelector(".edit-topic-btn")?.addEventListener("click", () => openStudyTopicModal(topic));
      header.querySelector(".delete-topic-btn")?.addEventListener("click", () => deleteStudyTopic(topic.id));
      card.appendChild(header);

      const timeline = document.createElement("div");
      timeline.className = "study-timeline";

      topic.reviews.forEach((review, stageIndex) => {
        const item = document.createElement("div");
        let statusCls = "";
        let statusIcon = "📅";
        let statusText = formatDate(review.dueDate);

        if (review.done) {
          statusCls = "stage-done";
          statusIcon = "✓";
          statusText = review.score ? `${review.score}` : "Feito";
        } else if (review.dueDate === todayStr) {
          statusCls = "stage-today";
          statusIcon = "📌";
          statusText = "Hoje";
        } else if (review.dueDate < todayStr) {
          statusCls = "stage-overdue";
          statusIcon = "⚠️";
          statusText = "Atrasado";
        }

        item.className = `stage-item ${statusCls}`;
        item.title = review.done
          ? `Concluído em ${review.completedAt || review.dueDate}${review.score ? ' - Desempenho: ' + review.score : ''}${review.notes ? '\nNotas: ' + review.notes : ''}\n(Clique para editar/reabrir)`
          : `Previsto para ${formatDate(review.dueDate)} (${review.dayOffset} dias após o estudo)\n(Clique para marcar como revisado)`;

        item.innerHTML = `
          <span class="stage-name">${escapeHtml(review.stage)}</span>
          <span class="stage-date">${statusText}</span>
          <span class="stage-status-icon">${statusIcon}</span>
        `;

        item.addEventListener("click", () => {
          if (review.done) {
            const reabrir = confirm(`A etapa ${review.stage} já foi concluída.\nDeseja reabrir esta revisão como pendente?`);
            if (reabrir) {
              review.done = false;
              review.completedAt = null;
              saveStudyReviews();
              renderStudyReviews();
              showToast(`Revisão ${review.stage} reaberta.`);
            }
          } else {
            openCompleteReviewModal(topic.id, stageIndex);
          }
        });

        timeline.appendChild(item);
      });

      card.appendChild(timeline);

      if (topic.notes) {
        const notesBox = document.createElement("div");
        notesBox.className = "topic-notes-box";
        notesBox.innerHTML = `<strong>Anotações / Fonte:</strong> ${escapeHtml(topic.notes)}`;
        card.appendChild(notesBox);
      }

      contentArea.appendChild(card);
    });
  }
}

let currentEditingTopicId = null;

function openStudyTopicModal(topic) {
  const isEditing = Boolean(topic);
  currentEditingTopicId = topic?.id || null;

  $("#studyTopicModalTitle").textContent = isEditing ? "Editar Tópico de Estudo" : "Novo Tópico de Estudo";
  $("#studyTopicId").value = topic?.id || "";
  $("#studySubjectInput").value = topic?.subject || "";
  $("#studyTitleInput").value = topic?.title || "";
  $("#studyDateInput").value = topic?.studyDate || today();
  $("#studyDifficultySelect").value = topic?.difficulty || "medium";
  $("#studyCycleSelect").value = topic?.cycleModel || "classic";
  
  if (topic?.cycleModel === "custom") {
    $("#studyCustomDaysWrap").classList.remove("hidden");
    $("#studyCustomDaysInput").value = (topic.customIntervals || [1, 7, 15, 30, 60]).join(", ");
  } else {
    $("#studyCustomDaysWrap").classList.add("hidden");
    $("#studyCustomDaysInput").value = "";
  }

  $("#studyNotesInput").value = topic?.notes || "";
  $("#deleteStudyTopicBtn").classList.toggle("hidden", !isEditing);
  $("#studyTopicModalBackdrop").classList.remove("hidden");
  setTimeout(() => $("#studySubjectInput").focus(), 50);
}

function closeStudyTopicModal() {
  $("#studyTopicModalBackdrop").classList.add("hidden");
  $("#studyTopicForm").reset();
  currentEditingTopicId = null;
}

function submitStudyTopic(event) {
  event.preventDefault();
  const id = $("#studyTopicId").value;
  const subject = $("#studySubjectInput").value.trim() || "Geral";
  const title = $("#studyTitleInput").value.trim();
  const studyDate = $("#studyDateInput").value || today();
  const difficulty = $("#studyDifficultySelect").value || "medium";
  const cycleModel = $("#studyCycleSelect").value || "classic";
  const notes = $("#studyNotesInput").value.trim();

  if (!title) return;

  let intervals = [1, 7, 15, 30, 60];
  if (cycleModel === "short") {
    intervals = [1, 3, 7, 15];
  } else if (cycleModel === "24-7-30") {
    intervals = [1, 7, 30];
  } else if (cycleModel === "custom") {
    const rawStr = $("#studyCustomDaysInput").value;
    const parsed = rawStr.split(/[,;\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (parsed.length > 0) {
      intervals = [...new Set(parsed)].sort((a, b) => a - b);
    }
  }

  if (id) {
    const topic = studyReviewsState.topics.find((t) => t.id === id);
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
        topic.reviews.forEach((r) => {
          if (r.done) doneOffsets.set(r.dayOffset, r);
        });
        topic.reviews = intervals.map((offset) => {
          if (doneOffsets.has(offset)) return doneOffsets.get(offset);
          const parts = studyDate.split("-").map(Number);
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
    }
  } else {
    const newTopic = {
      id: makeId(),
      subject,
      title,
      studyDate,
      difficulty,
      cycleModel,
      customIntervals: intervals,
      reviews: generateReviewSchedule(studyDate, intervals),
      notes,
      createdAt: new Date().toISOString()
    };
    studyReviewsState.topics.unshift(newTopic);
  }

  saveStudyReviews();
  closeStudyTopicModal();
  renderStudyReviews();
  showToast("Tópico de estudo salvo com sucesso!");
}

function deleteStudyTopic(id) {
  const topicId = id || currentEditingTopicId;
  if (!topicId) return;
  const topic = studyReviewsState.topics.find((t) => t.id === topicId);
  if (!confirm(`Deseja realmente excluir o tópico "${topic?.title || ''}"?`)) return;

  studyReviewsState.topics = studyReviewsState.topics.filter((t) => t.id !== topicId);
  saveStudyReviews();
  closeStudyTopicModal();
  renderStudyReviews();
  showToast("Tópico excluído.");
}

function openCompleteReviewModal(topicId, stageIndex) {
  const topic = studyReviewsState.topics.find((t) => t.id === topicId);
  if (!topic || !topic.reviews[stageIndex]) return;
  const review = topic.reviews[stageIndex];

  $("#reviewTopicId").value = topic.id;
  $("#reviewStageIndex").value = stageIndex;
  $("#reviewTopicSubject").textContent = topic.subject;
  $("#reviewTopicTitle").textContent = topic.title;
  $("#reviewTopicStageBadge").textContent = `${review.stage} (${review.dayOffset} dias)`;
  $("#reviewScoreInput").value = review.score || "";
  $("#reviewNotesInput").value = review.notes || "";

  $("#completeReviewModalBackdrop").classList.remove("hidden");
  setTimeout(() => $("#reviewScoreInput").focus(), 50);
}

function closeCompleteReviewModal() {
  $("#completeReviewModalBackdrop").classList.add("hidden");
  $("#completeReviewForm").reset();
}

function submitCompleteReview(event) {
  event.preventDefault();
  const topicId = $("#reviewTopicId").value;
  const stageIndex = Number($("#reviewStageIndex").value);

  const topic = studyReviewsState.topics.find((t) => t.id === topicId);
  if (!topic || !topic.reviews[stageIndex]) return;
  const review = topic.reviews[stageIndex];

  review.done = true;
  review.completedAt = today();
  review.score = $("#reviewScoreInput").value.trim();
  review.notes = $("#reviewNotesInput").value.trim();

  saveStudyReviews();
  closeCompleteReviewModal();
  renderStudyReviews();
  showToast(`Revisão ${review.stage} concluída com sucesso!`);
}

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
    done: Boolean(raw.done),
    notes: raw.notes || "",
    steps: Array.isArray(raw.steps) ? raw.steps.filter(Boolean).map((step) => ({
      id: step.id || makeId(),
      title: String(step.title || "").trim(),
      done: Boolean(step.done),
      group: step.group || ""
    })).filter((step) => step.title) : [],
    lastBucket: raw.lastBucket || "",
    order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : undefined
  };
}

function migrateBoardTasks() {
  if (localStorage.getItem(MIGRATION_KEY) || !Array.isArray(window.RITMO_IMPORTED_TASKS)) return [];
  const migrated = window.RITMO_IMPORTED_TASKS.map((source) => normalizeTask({
    sourceId: source.sourceId,
    title: source.title,
    bucket: source.bucket,
    date: source.due || "",
    done: source.done,
    notes: source.notes,
    steps: source.steps,
    priority: "medium"
  }));
  localStorage.setItem(MIGRATION_KEY, "done");
  return migrated;
}

let tasks = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(stored) ? stored.map(normalizeTask) : [];
  } catch {
    return [];
  }
})();

const migratedTasks = migrateBoardTasks();
if (migratedTasks.length) {
  const existingSources = new Set(tasks.map((task) => task.sourceId).filter(Boolean));
  tasks = [...tasks.filter((task) => !task.demo), ...migratedTasks.filter((task) => !existingSources.has(task.sourceId))];
}

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  syncStateToCloud();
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
function normalizeFinance(raw) {
  const months = Array.isArray(raw.months)
    ? raw.months.map((m) => ({
        key: m.key,
        label: m.label || monthLabelFor(m.key),
        income: Number(m.income) || 0,
        fixed: (Array.isArray(m.fixed) ? m.fixed : []).map((e) => ({ id: e.id || makeId(), name: String(e.name || ""), value: Number(e.value) || 0, paid: Boolean(e.paid) })),
        variable: (Array.isArray(m.variable) ? m.variable : []).map((e) => ({ id: e.id || makeId(), name: String(e.name || ""), value: Number(e.value) || 0, paid: Boolean(e.paid) })),
        goals: (Array.isArray(m.goals) ? m.goals : []).filter(Boolean),
        checklist: (Array.isArray(m.checklist) ? m.checklist : []).map((c) => ({ id: c.id || makeId(), title: String(c.title || ""), done: Boolean(c.done) })).filter((c) => c.title),
        description: String(m.description || "")
      }))
    : [];
  const inv = raw.investments || {};
  return {
    months,
    investments: {
      emergency: { target: Number(inv.emergency?.target) || 0, saved: Number(inv.emergency?.saved) || 0, monthly: Number(inv.emergency?.monthly) || 0 },
      challenge: { target: Number(inv.challenge?.target) || 0, saved: Number(inv.challenge?.saved) || 0, monthly: Number(inv.challenge?.monthly) || 0 },
      reserves: (Array.isArray(inv.reserves) ? inv.reserves : []).map((r) => ({ id: r.id || makeId(), name: String(r.name || ""), target: Number(r.target) || 0, saved: Number(r.saved) || 0, monthly: Number(r.monthly) || 0 })),
      goals: Array.isArray(inv.goals) ? inv.goals.filter(Boolean) : []
    }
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
    investments: { emergency: { target: 0, saved: 0, monthly: 0 }, challenge: { target: 0, saved: 0, monthly: 0 }, reserves: [], goals: [] }
  };
  return state;
}
function saveFinance() {
  localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(financeState));
  syncFinanceToCloud();
}
function syncFinanceToCloud() {
  if (!passwordReady || !sbClient) return;
  sbClient.from("ritmo_state").upsert({
    id: FINANCE_ROW_ID,
    tasks: financeState,
    user_buckets: [],
    updated_at: new Date().toISOString()
  }, { onConflict: "id" }).then(({ error }) => {
    if (error) console.error("Finance sync error:", error);
  });
}
function applyFinanceRemote(data) {
  if (!data || !Array.isArray(data.months) || !data.months.length) return;
  const active = document.activeElement;
  if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) {
    return;
  }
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
      investments: incoming.investments
    });
  } finally {
    isSyncingFinanceFromCloud = false;
  }
localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(financeState));
  renderFinance();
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
  saveFinance();
  renderFinance();
  showToast(monthLabelFor(nextKey) + " adicionado.");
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
    financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === latestFinanceMonthKey());
    if (financeActiveMonthIndex < 0) financeActiveMonthIndex = 0;
    pullFinanceFromCloud();
  }

  const m = financeActiveMonth();
  document.getElementById("financeMonthTitle").textContent = m.label;
  document.getElementById("financeMonthSubtitle").textContent =
    isMonthEditable(m) ? "Ritmo das suas finanças." : "Mês anterior — arquivado.";

  renderMonthChips();
  renderFinanceSummary();
  renderFinanceRows("fixed");
  renderFinanceRows("variable");
  renderFinanceChart();
  renderInvestments();
  renderArchive();
}

// ==================== Saúde ====================
function healthNavCountEl() {
  return $("#healthCount");
}
function updateHealthNavCount() {
  const el = healthNavCountEl();
  if (el) {
    const count = healthState.foods.length;
    el.textContent = count;
    el.dataset.empty = String(count === 0);
  }
}

function renderHealth() {
  if (!passwordReady) return;
  if (currentView !== "health") return;
  const section = $("#healthSection");
  if (!section) return;
  section.classList.remove("hidden");
  updateHealthNavCount();

  if (healthJustEntered) {
    healthJustEntered = false;
    pullHealthFromCloud();
  }

  renderWeight();
  renderCalories();
  renderFoodLog();
  renderChat();
}

function todayKey() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + mm + "-" + dd;
}

function renderWeight() {
  const logs = healthState.weightLog.slice().sort((a, b) => a.date.localeCompare(b.date));
  const nowEl = $("#weightNow");
  const deltaEl = $("#weightDelta");
  if (!logs.length) {
    if (nowEl) nowEl.textContent = "— kg";
    if (deltaEl) deltaEl.textContent = "Registre seu peso para acompanhar.";
    return;
  }
  const last = logs[logs.length - 1];
  if (nowEl) nowEl.textContent = String(last.kg).replace(".", ",") + " kg";
  let deltaText = "";
  let diff = 0;
  if (logs.length > 1) {
    const first = logs[0];
    diff = last.kg - first.kg;
    const sign = diff <= 0 ? "▼" : "▲";
    deltaText = sign + " " + Math.abs(diff).toFixed(1).replace(".", ",") + " kg";
  }
  if (deltaEl) {
    deltaEl.textContent = deltaText || "Sem variação ainda";
    deltaEl.className = "health-delta " + (diff <= 0 ? "down" : "up");
  }

  // Gráfico SVG (últimas 6 semanas / últimos pontos)
  const chart = $("#weightChart");
  const labelsEl = $("#weightChartLabels");
  if (!chart) return;
  const recent = logs.slice(-12);
  const W = 300, H = 100, pad = 8;
  const min = Math.min(...recent.map((w) => w.kg)) - 1;
  const max = Math.max(...recent.map((w) => w.kg)) + 1;
  const range = (max - min) || 1;
  const pts = recent.map((w, i) => {
    const x = pad + (i / (recent.length - 1 || 1)) * (W - pad * 2);
    const y = H - pad - ((w.kg - min) / range) * (H - pad * 2);
    return [x, y];
  });
  const line = pts.map((p) => p[0] + "," + p[1]).join(" ");
  const area = line + " " + (W - pad) + "," + H + " " + pad + "," + H;
  chart.innerHTML =
    '<polyline points="' + line + '" fill="none" stroke="#4f46e5" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<polyline points="' + area + '" fill="#eeecfd" stroke="none" opacity="0.6"/>';
  if (recent.length) {
    chart.innerHTML += '<circle cx="' + pts[pts.length - 1][0] + '" cy="' + pts[pts.length - 1][1] + '" r="4" fill="#4f46e5"/>';
  }
  if (labelsEl) {
    labelsEl.innerHTML = "";
    const step = Math.max(1, Math.floor(recent.length / 4));
    recent.forEach((w, i) => {
      if (i % step === 0 || i === recent.length - 1) {
        const span = document.createElement("span");
        span.textContent = formatShortDate(w.date);
        labelsEl.appendChild(span);
      }
    });
  }
}

function formatShortDate(dateStr) {
  const d = new Date(dateStr + "T12:00:00");
  if (isNaN(d)) return dateStr;
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(d).replace(".", "");
}

function foodsToday() {
  const k = todayKey();
  return healthState.foods.filter((f) => f.date === k);
}
function renderCalories() {
  const metaInput = $("#calMetaInput");
  if (metaInput && document.activeElement !== metaInput) metaInput.value = healthState.calMeta;
  const today = foodsToday();
  const kcal = today.reduce((sum, f) => sum + (f.kcal || 0), 0);
  const protein = today.reduce((s, f) => s + (f.protein || 0), 0);
  const carbs = today.reduce((s, f) => s + (f.carbs || 0), 0);
  const fat = today.reduce((s, f) => s + (f.fat || 0), 0);
  const meta = healthState.calMeta || 2100;
  document.getElementById("calNow").textContent = kcal;
  document.getElementById("calRemaining").textContent = (meta - kcal) + " kcal";
  const ring = document.getElementById("calRing");
  if (ring) {
    const pct = meta > 0 ? Math.min(100, Math.round((kcal / meta) * 100)) : 0;
    ring.style.background = "conic-gradient(#f4a35f 0 " + pct + "%, #fdf0e2 " + pct + "% 100%)";
  }
  document.getElementById("fillProtein").style.width = proteinPct(protein, 140) + "%";
  document.getElementById("valProtein").textContent = protein + "/140g";
  document.getElementById("fillCarbs").style.width = proteinPct(carbs, 220) + "%";
  document.getElementById("valCarbs").textContent = carbs + "/220g";
  document.getElementById("fillFat").style.width = proteinPct(fat, 70) + "%";
  document.getElementById("valFat").textContent = fat + "/70g";
}
function proteinPct(v, target) {
  return target > 0 ? Math.min(100, Math.round((v / target) * 100)) : 0;
}
function renderFoodLog() {
  const wrap = document.getElementById("foodLog");
  if (!wrap) return;
  const today = foodsToday();
  wrap.innerHTML = "";
  if (!today.length) {
    wrap.innerHTML = "<p class='food-empty'>Nenhuma refeição registrada hoje.</p>";
    return;
  }
  today.forEach((f) => {
    const row = document.createElement("div");
    row.className = "food-item";
    const info = document.createElement("div");
    const name = document.createElement("span");
    name.className = "food-name";
    name.textContent = f.name;
    const time = document.createElement("span");
    time.className = "food-time";
    time.textContent = f.time || "";
    info.appendChild(name);
    info.appendChild(time);
    const kcal = document.createElement("span");
    kcal.className = "food-kcal";
    kcal.textContent = (f.kcal || 0) + " kcal";
    row.appendChild(info);
    row.appendChild(kcal);
    wrap.appendChild(row);
  });
}
function renderChat() {
  const body = document.getElementById("chatBody");
  if (!body) return;
  body.innerHTML = "";
  if (!healthState.chat.length) {
    const placeholder = document.createElement("div");
    placeholder.className = "msg ai";
    placeholder.innerHTML = "Olá! Eu sou o assistente de alimentação do Ritmo. Registre suas refeições e me pergunte o que quiser — posso estimar calorias, sugerir refeições e analisar seu dia.";
    body.appendChild(placeholder);
    return;
  }
  healthState.chat.forEach((m) => {
    const div = document.createElement("div");
    div.className = "msg " + (m.role === "user" ? "user" : "ai");
    div.textContent = m.content;
    body.appendChild(div);
  });
  body.scrollTop = body.scrollHeight;
}

function addWeight() {
  const input = $("#weightInput");
  const kg = parseFloat(input.value);
  if (!kg || kg <= 0) return;
  const k = todayKey();
  const idx = healthState.weightLog.findIndex((w) => w.date === k);
  if (idx >= 0) healthState.weightLog[idx] = { date: k, kg };
  else healthState.weightLog.push({ date: k, kg });
  input.value = "";
  saveHealth();
  renderWeight();
}
function addFood() {
  const input = $("#foodInput");
  const name = input.value.trim();
  if (!name) return;
  healthState.foods.push({
    id: makeId(), date: todayKey(), name: name, kcal: 0, protein: 0, carbs: 0, fat: 0,
    time: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
  });
  input.value = "";
  saveHealth();
  renderFoodLog();
  renderCalories();
  updateHealthNavCount();
}
function chatSend() {
  const input = $("#chatInput");
  const text = input.value.trim();
  if (!text) return;
  healthState.chat.push({ role: "user", content: text });
  input.value = "";
  saveHealth();
  renderChat();

  const body = document.getElementById("chatBody");
  const typing = document.createElement("div");
  typing.className = "msg ai typing";
  typing.textContent = "Pensando...";
  body.appendChild(typing);
  body.scrollTop = body.scrollHeight;

  const config = window.SUPABASE_CONFIG || {};
  const url = (config.url || "").replace(/\/$/, "") + "/functions/v1/assistente-saude";
  const context = {
    calMeta: healthState.calMeta,
    hoje: foodsToday().map((f) => ({ nome: f.name, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, hora: f.time })),
    peso: healthState.weightLog[healthState.weightLog.length - 1] || null
  };
  fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": "Bearer " + (config.anonKey || ""),
      "apikey": config.anonKey || "",
      "x-app-secret": HEALTH_APP_SECRET
    },
    body: JSON.stringify({ messages: healthState.chat.slice(-12), context: context })
  })
    .then((r) => r.json())
    .then((data) => {
      const reply = data && data.reply ? data.reply : "Desculpe, não consegui responder agora. Tente de novo em instantes.";
      healthState.chat.push({ role: "assistant", content: reply });
      saveHealth();
      renderChat();
    })
    .catch(() => {
      healthState.chat.push({ role: "assistant", content: "Não consegui me conectar ao assistente. Verifique se a Edge Function foi implantada no Supabase." });
      saveHealth();
      renderChat();
    });
}
function initHealthEvents() {
  const saveW = $("#weightSaveBtn");
  if (saveW) saveW.addEventListener("click", addWeight);
  const wInput = $("#weightInput");
  if (wInput) wInput.addEventListener("keydown", (e) => { if (e.key === "Enter") addWeight(); });
  const addF = $("#foodAddBtn");
  if (addF) addF.addEventListener("click", addFood);
  const fInput = $("#foodInput");
  if (fInput) fInput.addEventListener("keydown", (e) => { if (e.key === "Enter") addFood(); });
  const send = $("#chatSendBtn");
  if (send) send.addEventListener("click", chatSend);
  const chat = $("#chatInput");
  if (chat) chat.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); chatSend(); } });
  const metaInput = $("#calMetaInput");
  if (metaInput) metaInput.addEventListener("change", () => {
    const v = parseInt(metaInput.value, 10);
    if (v > 0) { healthState.calMeta = v; saveHealth(); renderCalories(); }
  });
}
initHealthEvents();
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
    tr.innerHTML = "<td colspan='4'>Nenhum gasto adicionado neste mês.</td>";
    tbody.appendChild(tr);
    return;
  }
  entries.forEach((entry) => {
    const tr = document.createElement("tr");
    tr.dataset.id = entry.id;
    tr.dataset.kind = kind;
    tr.classList.toggle("paid", entry.paid);

    const nameTd = document.createElement("td");
    if (isMonthEditable(m)) {
      nameTd.innerHTML = "<input class='fin-name-input' value='" + escapeHtml(entry.name) + "' placeholder='Descrição' />";
    } else {
      nameTd.textContent = entry.name || "—";
    }

    const valueTd = document.createElement("td");
    if (isMonthEditable(m)) {
      valueTd.innerHTML = "<input class='fin-money-input' inputmode='decimal' value='" + moneyInputDisplay(entry.value) + "' placeholder='0,00' />";
    } else {
      valueTd.textContent = formatMoney(entry.value);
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
        m[kind] = m[kind].filter((e) => e.id !== entry.id);
        saveFinance();
        renderFinance();
      });
      delTd.appendChild(del);
    }

    if (isMonthEditable(m)) {
      const inputs = [nameTd.querySelector("input"), valueTd.querySelector("input")];
      inputs[0].addEventListener("input", () => { entry.name = inputs[0].value; saveFinanceSoon(); });
      inputs[1].addEventListener("input", () => { entry.value = parseMoney(inputs[1].value); saveFinanceSoon(); });
      inputs[1].addEventListener("blur", () => { inputs[1].value = moneyInputDisplay(entry.value); renderFinanceSummary(); });
    }

    tr.appendChild(nameTd);
    tr.appendChild(valueTd);
    tr.appendChild(paidTd);
    tr.appendChild(delTd);
    tbody.appendChild(tr);
  });
}
let financeSaveTimer = null;
function saveFinanceSoon() {
  clearTimeout(financeSaveTimer);
  financeSaveTimer = setTimeout(() => {
    saveFinance();
    renderFinanceSummary();
    updateFinanceNavCount();
  }, 250);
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
function numberField(value, cls, cb) {
  const input = document.createElement("input");
  input.type = "number";
  input.inputMode = "decimal";
  input.className = "invest-num " + cls;
  input.value = value || "";
  input.placeholder = "0";
  input.addEventListener("input", () => cb(parseFloat(input.value) || 0));
  input.addEventListener("blur", () => saveFinanceSoon());
  return input;
}
function renderInvestments() {
  const grid = document.getElementById("investGrid");
  const inv = financeState.investments;
  grid.innerHTML = "";

  const makeCard = (title, target, saved, monthly, onTarget, onSaved, onMonthly, onDelete) => {
    const card = document.createElement("div");
    card.className = "invest-card";
    const progress = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
    const head = document.createElement("div");
    head.className = "invest-head";
    const titleEl = document.createElement("strong");
    titleEl.textContent = title;
    head.appendChild(titleEl);
    if (onDelete) {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "invest-del";
      del.title = "Remover reserva";
      del.innerHTML = "&times;";
      del.addEventListener("click", () => { onDelete(); saveFinance(); renderInvestments(); });
      head.appendChild(del);
    }
    card.appendChild(head);

    const field = (label, val, cb) => {
      const wrap = document.createElement("div");
      wrap.className = "invest-row";
      const span = document.createElement("span");
      span.textContent = label;
      wrap.appendChild(span);
      wrap.appendChild(numberField(val, "", cb));
      card.appendChild(wrap);
    };
    field("Guardado", saved, onSaved);
    field("Meta", target, onTarget);
    field("Por mês", monthly, onMonthly);

    const track = document.createElement("div");
    track.className = "invest-track";
    const fill = document.createElement("div");
    fill.className = "invest-fill";
    fill.style.width = progress + "%";
    track.appendChild(fill);
    card.appendChild(track);

    const pct = document.createElement("small");
    pct.className = "invest-pct";
    pct.textContent = progress + "%";
    card.appendChild(pct);
    return card;
  };

  grid.appendChild(makeCard(
    "Reserva de emergência", inv.emergency.target, inv.emergency.saved, inv.emergency.monthly,
    (v) => { inv.emergency.target = v; renderInvestments(); },
    (v) => { inv.emergency.saved = v; renderInvestments(); },
    (v) => { inv.emergency.monthly = v; renderInvestments(); },
    null
  ));
  grid.appendChild(makeCard(
    "Desafio Itaú", inv.challenge.target, inv.challenge.saved, inv.challenge.monthly,
    (v) => { inv.challenge.target = v; renderInvestments(); },
    (v) => { inv.challenge.saved = v; renderInvestments(); },
    (v) => { inv.challenge.monthly = v; renderInvestments(); },
    null
  ));

  inv.reserves = inv.reserves || [];
  inv.reserves.forEach((r) => {
    grid.appendChild(makeCard(
      r.name || "Reserva", r.target, r.saved, r.monthly,
      (v) => { r.target = v; renderInvestments(); },
      (v) => { r.saved = v; renderInvestments(); },
      (v) => { r.monthly = v; renderInvestments(); },
      () => { inv.reserves = inv.reserves.filter((x) => x.id !== r.id); }
    ));
  });

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "invest-add";
  addBtn.textContent = "＋ Nova reserva";
  addBtn.addEventListener("click", () => {
    const name = prompt("Nome da reserva (ex: Viagem, iPhone, Apartamento):") || "";
    inv.reserves.push({ id: makeId(), name: name, target: 0, saved: 0, monthly: 0 });
    saveFinance();
    renderInvestments();
  });
  grid.appendChild(addBtn);

  const goalCard = document.createElement("div");
  goalCard.className = "invest-card goals";
  const goalHead = document.createElement("div");
  goalHead.className = "invest-head";
  const gTitle = document.createElement("strong");
  gTitle.textContent = "Metas de 0 a 12 meses";
  goalHead.appendChild(gTitle);
  goalCard.appendChild(goalHead);

  const goalList = document.createElement("ul");
  inv.goals = inv.goals || [];
  inv.goals.forEach((g, i) => {
    const li = document.createElement("li");
    li.className = "goal-item";
    const input = document.createElement("input");
    input.className = "board-text-input";
    input.value = g;
    input.addEventListener("input", () => { inv.goals[i] = input.value; saveFinanceSoon(); });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "board-del";
    del.innerHTML = "&times;";
    del.addEventListener("click", () => { inv.goals.splice(i, 1); saveFinance(); renderInvestments(); });
    li.appendChild(input);
    li.appendChild(del);
    goalList.appendChild(li);
  });
  goalCard.appendChild(goalList);

  const addGoal = document.createElement("button");
  addGoal.type = "button";
  addGoal.className = "invest-add small";
  addGoal.textContent = "＋ Meta";
  addGoal.addEventListener("click", () => {
    inv.goals.push("");
    saveFinance();
    renderInvestments();
  });
  goalCard.appendChild(addGoal);
  grid.appendChild(goalCard);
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

function isTodayTask(task) {
  return !task.done && (task.bucket === "Hoje" || task.date === today());
}

function isThisWeekTask(task) {
  const endOfWeek = inDays(6);
  return !task.done && (
    ["Hoje", "Amanhã", "Depois de Amanhã", "Esta Semana"].includes(task.bucket) ||
    Boolean(task.date && task.date >= today() && task.date <= endOfWeek)
  );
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

function isBucketTask(task, bucket) {
  if (bucket === "Feito!") return task.done || task.bucket === "Feito!";
  return task.bucket === bucket;
}

function viewTasks() {
  let list = [...tasks];
  if (currentView === "today") list = list.filter((task) => isTodayTask(task) || (currentFilter === "done" && task.done && (task.lastBucket === "Hoje" || task.bucket === "Hoje")));
  else if (currentView === "week") list = list.filter((task) => isThisWeekTask(task) || (currentFilter === "done" && task.done));
  else if (currentView === "calendar") list = list.filter((task) => task.date === calSelectedDate);
  else if (currentView === "bucket" && currentBucket) list = list.filter((task) => isBucketTask(task, currentBucket));
  
  if (currentFilter === "high") list = list.filter((task) => task.priority === "high" && !task.done);
  if (currentFilter === "done") list = list.filter((task) => task.done);
  return sortTasks(list);
}

function updateLabels() {
  const labels = {
    today: ["Seu foco de hoje", "Hoje", "O que merece sua atenção agora."],
    all: ["Seu painel completo", "Todas as tarefas", "Veja tudo o que está em andamento e já foi concluído."],
    week: ["Olhando para a semana", "Próximos 7 dias", "Antecipe compromissos e mantenha o ritmo."],
    calendar: ["Seu calendário", "Tarefas de " + (calSelectedDate === today() ? "Hoje" : formatFullDate(calSelectedDate)), "Clique em um dia do calendário para ver ou planejar tarefas."],
    finance: ["Suas finanças", "Finanças", "Controle seus gastos e acompanhe seus aportes."],
    health: ["Sua saúde", "Saúde", "Acompanhe peso, alimentação e metas."],
    "study-reviews": ["Programação de Revisões", "Estudos & Revisões", "Ciclo inteligente de repetição espaçada e retenção."]
  };

  const deleteListBtn = $("#deleteListBtn");

  if (currentView === "bucket" && currentBucket) {
    const bucketDescriptions = {
      "Amanhã": "Tarefas planejadas para o próximo dia.",
      "Depois de Amanhã": "Tarefas planejadas para depois de amanhã.",
      "Aguardando": "Tarefas em espera de retorno, terceiros ou prazos futuros.",
      "Revisão": "Conteúdos, materiais e itens para revisar.",
      "Mente e Corpo": "Saúde, bem-estar, exercícios e autocuidado.",
      "Referências": "Materiais de consulta, links e recomendações.",
      "Provas": "Cronograma, estudos e editais de provas e concursos.",
      "Casa": "Organização doméstica e tarefas do dia a dia.",
      "Maisa": "Anotações e tarefas relacionadas a Maisa.",
      "Milena": "Anotações e tarefas relacionadas a Milena.",
      "Feito!": "Histórico de tudo que já foi concluído com sucesso."
    };
    $("#pageTitle").textContent = currentBucket;
    $("#listTitle").textContent = currentBucket;
    $("#listSubtitle").textContent = bucketDescriptions[currentBucket] || `Tarefas da lista ${currentBucket}.`;
    
    if (deleteListBtn) {
      deleteListBtn.classList.toggle("hidden", currentBucket === "Feito!");
    }
  } else {
    const [title, listTitle, subtitle] = labels[currentView] || labels.today;
    $("#pageTitle").textContent = title;
    $("#listTitle").textContent = listTitle;
    $("#listSubtitle").textContent = subtitle;
    
    if (deleteListBtn) {
      deleteListBtn.classList.add("hidden");
    }
  }
}

function updateProgress() {
  let planned, completedCount, total, percent, encouragementText;

  if (currentView === "today") {
    planned = tasks.filter(isTodayTask);
    const completedToday = tasks.filter((task) => task.done && (task.lastBucket === "Hoje" || task.bucket === "Hoje"));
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
  } else if (currentView === "bucket" && currentBucket) {
    if (currentBucket === "Feito!") {
      const doneTotal = tasks.filter((t) => t.done || t.bucket === "Feito!").length;
      total = doneTotal;
      completedCount = doneTotal;
      percent = 100;
      encouragementText = "Todas as suas conquistas concluídas registradas aqui.";
    } else {
      const bucketTasks = tasks.filter((t) => t.bucket === currentBucket || t.lastBucket === currentBucket);
      const pendingInBucket = bucketTasks.filter((t) => !t.done);
      const doneInBucket = bucketTasks.filter((t) => t.done);
      total = pendingInBucket.length + doneInBucket.length;
      completedCount = doneInBucket.length;
      percent = total ? Math.round((completedCount / total) * 100) : 0;
      encouragementText = `Foco na lista ${currentBucket}.`;
    }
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
  if ($("#allCount")) $("#allCount").textContent = tasks.filter((t) => !t.done).length;
  if ($("#weekCount")) $("#weekCount").textContent = tasks.filter(isThisWeekTask).length;
  if ($("#calendarCount")) $("#calendarCount").textContent = tasks.filter((t) => !t.done && t.date).length;

  $$("[data-count-bucket]").forEach((badge) => {
    const bName = badge.dataset.countBucket;
    let count = 0;
    if (bName === "Feito!") {
      count = tasks.filter((t) => t.done || t.bucket === "Feito!").length;
    } else {
      count = tasks.filter((t) => !t.done && t.bucket === bName).length;
    }
    badge.textContent = count;
    badge.setAttribute("data-empty", count === 0 ? "true" : "false");
  });

  updateStudyReviewsCountBadge();
}

function displayMeta(task) {
  const details = [];
  if (task.bucket && task.bucket !== "Feito!") details.push(task.bucket);
  if (task.date) {
    const due = formatDate(task.date);
    if (due && !details.includes(due)) details.push(due);
  }
  if (task.time) details.push("⏰ " + task.time);
  if (formatRepeat(task.repeat)) details.push(formatRepeat(task.repeat));
  return details.join(" Â· ");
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
}

function createDayCell(dayNum, isoString, isOtherMonth) {
  const cell = document.createElement("div");
  cell.className = "cal-day-cell";
  if (isOtherMonth) cell.classList.add("other-month");
  if (isoString === today()) cell.classList.add("is-today");
  if (isoString === calSelectedDate) cell.classList.add("is-selected");

  const pendingTasksOnDay = tasks.filter((t) => !t.done && t.date === isoString);
  const doneTasksOnDay = tasks.filter((t) => t.done && t.date === isoString);

  let tasksMarkup = "";
  if (pendingTasksOnDay.length > 0) {
    tasksMarkup = `<span class="cal-tasks-count">${pendingTasksOnDay.length}</span>`;
  } else if (doneTasksOnDay.length > 0) {
    tasksMarkup = `<span class="cal-tasks-dot" style="background: #5eb385;" title="Concluídas"></span>`;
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

function render() {
  if (!passwordReady) return;
  updateLabels();
  updateProgress();

  const financeSection = $("#financeSection");
  if (financeSection) {
    financeSection.classList.toggle("hidden", currentView !== "finance");
  }
  const healthSection = $("#healthSection");
  if (healthSection) {
    healthSection.classList.toggle("hidden", currentView !== "health");
  }
  const studyReviewsSection = $("#studyReviewsSection");
  if (studyReviewsSection) {
    studyReviewsSection.classList.toggle("hidden", currentView !== "study-reviews");
  }
  const inModule = currentView === "finance" || currentView === "health" || currentView === "study-reviews";
  const focusCard = $(".focus-card");
  const quickAdd = $(".quick-add");
  const taskArea = $(".task-area");
  const newTaskTrigger = $(".new-task-trigger");
  if (focusCard) focusCard.classList.toggle("hidden", inModule);
  if (quickAdd) quickAdd.classList.toggle("hidden", inModule);
  if (taskArea) taskArea.classList.toggle("hidden", inModule);
  if (newTaskTrigger) newTaskTrigger.classList.toggle("hidden", inModule);
  document.body.classList.toggle("finance-body", currentView === "finance");
  document.body.classList.toggle("health-body", currentView === "health");
  document.body.classList.toggle("study-body", currentView === "study-reviews");
  if (currentView === "finance") {
    renderFinance();
    return;
  }
  if (currentView === "health") {
    renderHealth();
    return;
  }
  if (currentView === "study-reviews") {
    renderStudyReviews();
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
  $("#emptyState").classList.toggle("hidden", list.length > 0);

  list.forEach((task) => {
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

    node.querySelector(".task-meta").textContent = displayMeta(task);
    const checklist = node.querySelector(".task-checklist");
    if (task.steps.length) {
      const completed = task.steps.filter((step) => step.done).length;
      checklist.textContent = completed + "/" + task.steps.length + " etapas";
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

    container.append(node);
  });

  $$(".nav-item").forEach((button) => {
    if (button.dataset.view === "bucket") {
      button.classList.toggle("active", currentView === "bucket" && button.dataset.bucket === currentBucket);
    } else {
      button.classList.toggle("active", button.dataset.view === currentView);
    }
  });
  $$(".filter").forEach((button) => button.classList.toggle("active", button.dataset.filter === currentFilter));
}

function toggleTask(id) {
  const task = tasks.find((item) => item.id === id);
  if (!task) return;
  if (task.done) {
    task.done = false;
    task.bucket = task.lastBucket || "Hoje";
    task.lastBucket = "";
  } else {
    task.done = true;
    task.lastBucket = task.bucket;
    task.bucket = "Feito!";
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
  if (currentView === "bucket" && currentBucket && currentBucket !== "Feito!") {
    targetBucket = currentBucket;
  } else if (currentView === "week") {
    targetBucket = "Esta Semana";
  } else if (currentView === "calendar") {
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

function openTaskModal(task) {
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
  
  $("#taskDate").value = task?.date || defaultDate;
  $("#taskTime").value = task?.time || "";
  $("#taskPriority").value = task?.priority || "medium";
  $("#taskReminder").value = task?.reminder || "none";
  
  let defaultBucket = "Hoje";
  if (currentView === "bucket" && currentBucket) {
    defaultBucket = currentBucket;
  } else if (currentView === "week") {
    defaultBucket = "Esta Semana";
  }
  
  $("#taskBucket").value = task?.bucket || defaultBucket;
  const bucketEl = $("#taskBucket");
  bucketEl.onchange = () => { if (bucketEl.value === "Amanhã") $("#taskDate").value = inDays(1); };
  $("#taskNotes").value = task?.notes || "";
  $("#taskRepeat").value = task?.repeat || "none";
  draftSteps = task ? structuredClone(task.steps) : [];
  renderStepEditor();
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

function exportTasks() {
  const backup = { version: 2, exportedAt: new Date().toISOString(), tasks };
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
  link.download = "ritmo-backup-" + today() + ".json";
  link.click();
  URL.revokeObjectURL(link.href);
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
  
  if (targetBucket === "Feito!") {
    task.done = true;
    task.lastBucket = task.bucket !== "Feito!" ? task.bucket : (task.lastBucket || "Hoje");
    task.bucket = "Feito!";
  } else {
    task.done = false;
    task.bucket = targetBucket;
  }
  
  save();
  render();
  showToast(`Tarefa movida para "${targetBucket}"`);
}

let listDragTaskId = null;

function reorderTaskInList(draggedId, targetId, after) {
  const d = tasks.find((x) => x.id === draggedId);
  const t = tasks.find((x) => x.id === targetId);
  if (!d || !t || d.id === t.id) return;

  const targetDone = Boolean(t.done);
  const bucket = t.bucket === "Feito!" ? t.bucket : t.bucket;
  d.bucket = bucket;
  d.done = t.done;
  if (bucket === "Feito!") d.done = true;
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
    const bucket = button.dataset.bucket;
    
    let targetBucketName = null;
    if (view === "today") targetBucketName = "Hoje";
    else if (view === "week") targetBucketName = "Esta Semana";
    else if (view === "bucket" && bucket) targetBucketName = bucket;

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
      }
      $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
      currentTouchTargetItem = null;
      if (currentTouchTargetBtn) {
        currentTouchTargetBtn.classList.remove("drag-over");
        const view = currentTouchTargetBtn.dataset.view;
        const bucket = currentTouchTargetBtn.dataset.bucket;
        let targetBucketName = null;
        if (view === "today") targetBucketName = "Hoje";
        else if (view === "week") targetBucketName = "Esta Semana";
        else if (view === "bucket" && bucket) targetBucketName = bucket;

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

function renderCustomListsNav() {
  const container = $("#customListsNav");
  if (!container) return;
  container.innerHTML = "";

  userBuckets.forEach((bucketObj) => {
    const btn = document.createElement("button");
    btn.className = "nav-item";
    btn.dataset.view = "bucket";
    btn.dataset.bucket = bucketObj.name;
    if (currentView === "bucket" && currentBucket === bucketObj.name) {
      btn.classList.add("active");
    }
    btn.innerHTML = `<span>${escapeHtml(bucketObj.icon || "📁")}</span> <span class="nav-label">${escapeHtml(bucketObj.name)}</span> <b class="count-badge" data-count-bucket="${escapeHtml(bucketObj.name)}">0</b>`;

    btn.addEventListener("click", () => {
      currentView = "bucket";
      currentBucket = bucketObj.name;
      currentFilter = "all";
      render();
      $(".sidebar").classList.remove("open");
    });

    container.append(btn);
  });

  setupSidebarDropTargets();
  updateBucketOptions();
}

function openNewListModal() {
  $("#newListForm").reset();
  $("#listEmojiInput").value = "📁";
  $$(".emoji-pill").forEach((btn) => btn.classList.toggle("active", btn.dataset.emoji === "📁"));
  $("#listModalBackdrop").classList.remove("hidden");
  setTimeout(() => $("#newListNameInput").focus(), 50);
}

function closeNewListModal() {
  $("#listModalBackdrop").classList.add("hidden");
  $("#newListForm").reset();
}

function submitNewList(event) {
  event.preventDefault();
  const name = $("#newListNameInput").value.trim();
  const icon = $("#listEmojiInput").value.trim() || "📁";
  if (!name) return;

  const exists = userBuckets.some((b) => b.name.toLowerCase() === name.toLowerCase()) || ["hoje", "esta semana", "meu painel"].includes(name.toLowerCase());
  if (exists) {
    alert("Já existe uma lista com esse nome.");
    return;
  }

  const feitoIndex = userBuckets.findIndex((b) => b.name === "Feito!");
  if (feitoIndex !== -1) {
    userBuckets.splice(feitoIndex, 0, { name, icon });
  } else {
    userBuckets.push({ name, icon });
  }

  saveBuckets();
  closeNewListModal();
  renderCustomListsNav();

  currentView = "bucket";
  currentBucket = name;
  currentFilter = "all";
  render();
  showToast(`Lista "${name}" criada com sucesso!`);
}

function deleteCurrentList() {
  if (currentView !== "bucket" || !currentBucket || currentBucket === "Feito!") return;
  const listName = currentBucket;
  const confirmed = confirm(`Tem certeza de que deseja excluir a lista "${listName}"?\nAs tarefas existentes não serão apagadas, mas serão movidas para a visão geral.`);
  if (!confirmed) return;

  userBuckets = userBuckets.filter((b) => b.name !== listName);
  saveBuckets();

  tasks.forEach((t) => {
    if (t.bucket === listName) {
      t.bucket = "Caixa de entrada";
    }
  });
  save();

  currentView = "today";
  currentBucket = null;
  currentFilter = "all";
  renderCustomListsNav();
  render();
  showToast(`Lista "${listName}" excluída.`);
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
  syncStatus.innerHTML = `<span class="sync-dot ${isOnline ? '' : 'offline'}"></span> ${escapeHtml(text)}`;
}

let cloudSyncTimeout = null;
const STATE_ROW_ID = 1;

function syncStateToCloud() {
  if (isSyncingFromCloud || !passwordReady || !sbClient) return;
  updateSyncIndicator(true, "Salvando...");

  clearTimeout(cloudSyncTimeout);
  cloudSyncTimeout = setTimeout(() => {
    sbClient.from("ritmo_state").upsert({
      id: STATE_ROW_ID,
      tasks: tasks,
      user_buckets: userBuckets,
      updated_at: new Date().toISOString()
    }, { onConflict: "id" }).then(({ error }) => {
      if (error) {
        console.error("Sync error:", error);
        updateSyncIndicator(false, "Offline");
        return;
      }
      updateSyncIndicator(true, "Sincronizado");
    });
  }, 300);
}

function applyRemoteState(data) {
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
      renderCustomListsNav();
    }
  } finally {
    isSyncingFromCloud = false;
  }
  render();
  updateSyncIndicator(true, "Sincronizado");
}

function listenToFinance() {
  if (!sbClient) return;
  sbClient.from("ritmo_state").select("*").eq("id", FINANCE_ROW_ID).maybeSingle()
    .then(({ data, error }) => {
      if (error || !data || !data.tasks) return;
      applyFinanceRemote(data.tasks);
    });
}

function pullFinanceFromCloud() {
  if (!sbClient || isSyncingFinanceFromCloud) return;
  sbClient.from("ritmo_state").select("*").eq("id", FINANCE_ROW_ID).maybeSingle()
    .then(({ data, error }) => {
      if (error || !data || !data.tasks) return;
      applyFinanceRemote(data.tasks);
    });
}

function listenToFirestore() {
  if (!sbClient) return;

  if (unsubscribeRealtime) {
    sbClient.removeChannel(unsubscribeRealtime);
    unsubscribeRealtime = null;
  }

  // 1) Pull inicial do estado salvo
  sbClient.from("ritmo_state").select("*").eq("id", STATE_ROW_ID).maybeSingle()
    .then(({ data, error }) => {
      if (error) {
        console.error("Supabase select error:", error);
        if (error.code !== "42P01" && error.code !== "PGRST205") {
          updateSyncIndicator(false, "Erro de sincronização");
        }
        return;
      }
      applyRemoteState(data);
    });

  listenToFinance();
  listenToHealth();
  listenToStudyReviews();

  // 2) Tempo real: recebe mudanças vindas de outros dispositivos
  unsubscribeRealtime = sbClient.channel("ritmo-state-realtime")
    .on("postgres_changes",
      { event: "*", schema: "public", table: "ritmo_state" },
      (payload) => {
        const row = payload.new || payload.old;
        if (row && row.id === FINANCE_ROW_ID) {
          if (payload.eventType === "UPDATE") {
            pullFinanceFromCloud();
          } else if (row.tasks) {
            applyFinanceRemote(row.tasks);
          }
        } else if (row && row.id === HEALTH_ROW_ID) {
          if (payload.eventType === "UPDATE") {
            pullHealthFromCloud();
          } else if (row.tasks) {
            applyHealthRemote(row.tasks);
          }
        } else if (row && row.id === STUDY_REVIEWS_ROW_ID) {
          if (payload.eventType === "UPDATE") {
            pullStudyReviewsFromCloud();
          } else if (row.tasks) {
            applyStudyReviewsRemote(row.tasks);
          }
        } else {
          applyRemoteState(row);
        }
      })
    .subscribe((status) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        console.warn("Realtime channel status:", status);
      }
    });
}

function setAuthMessage(message, isError = true) {
  const el = $("#authMessage");
  if (!el) return;
  el.textContent = message || "";
  el.style.color = isError ? "#e9a7a7" : "#9bd6b5";
}

async function initPasswordAuth() {
  if (!sbClient) {
    console.warn("Supabase não disponível. Usando modo local.");
    $("#authOverlay")?.classList.remove("hidden");
    return;
  }

  try {
    const { error } = await sbClient.from("ritmo_state").select("id").eq("id", STATE_ROW_ID).maybeSingle();
    if (error) {
      console.warn("Supabase init check:", error.message);
    }
  } catch (err) {
    console.error("Supabase init error:", err);
  }
}

async function unlockWithPassword(event) {
  event.preventDefault();
  const input = $("#appPassword");
  const password = input.value || "";
  const btn = $("#passwordUnlockBtn");
  if (!password) {
    setAuthMessage("Informe a senha.", true);
    return;
  }

  try {
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = "<span>Entrando...</span>";
    }
    setAuthMessage("", false);

    const hash = await hashPassword(password);
    if (hash !== APP_PASSWORD_HASH) {
      setAuthMessage("Senha incorreta.", true);
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = "<span>Entrar</span>";
      }
      return;
    }

    completeUnlock();
  } catch (err) {
    console.error("Unlock error:", err);
    setAuthMessage("Não foi possível verificar a senha.", true);
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = "<span>Entrar</span>";
    }
  }
}

function completeUnlock() {
  $("#authOverlay")?.classList.add("hidden");
  passwordReady = true;
  render();
  listenToFirestore();
  updateSyncIndicator(true, "Conectado");
}

$("#dateLabel").textContent = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
$$(".nav-item").forEach((button) => button.addEventListener("click", () => {
  currentView = button.dataset.view;
  currentBucket = button.dataset.bucket || null;
  currentFilter = "all";
  if (button.dataset.view === "finance") financeJustEntered = true;
  if (button.dataset.view === "health") healthJustEntered = true;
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
$("#addStepBtn").addEventListener("click", addStep);
$("#newStepInput").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); addStep(); } });
$("#modalBackdrop").addEventListener("click", (event) => { if (event.target === event.currentTarget) closeTaskModal(); });
$("#menuBtn").addEventListener("click", () => $(".sidebar").classList.toggle("open"));
$("#exportBtn").addEventListener("click", exportTasks);

$("#addFixedBtn")?.addEventListener("click", () => addFinanceEntry("fixed"));
$("#addVariableBtn")?.addEventListener("click", () => addFinanceEntry("variable"));
$("#newMonthBtn")?.addEventListener("click", addNextMonth);
$("#openBoardBtn")?.addEventListener("click", openFinanceBoard);
$("#closeBoardBtn")?.addEventListener("click", closeFinanceBoard);
$("#financeBoardBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeFinanceBoard(); });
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

$("#newListBtn")?.addEventListener("click", openNewListModal);
$("#closeListModalBtn")?.addEventListener("click", closeNewListModal);
$("#cancelListModalBtn")?.addEventListener("click", closeNewListModal);
$("#newListForm")?.addEventListener("submit", submitNewList);
$("#deleteListBtn")?.addEventListener("click", deleteCurrentList);
$("#listModalBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeNewListModal(); });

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

$$(".emoji-pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    $$(".emoji-pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    $("#listEmojiInput").value = btn.dataset.emoji;
  });
});
$("#listEmojiInput")?.addEventListener("input", (e) => {
  const val = e.target.value;
  $$(".emoji-pill").forEach((b) => b.classList.toggle("active", b.dataset.emoji === val));
});

$("#passwordForm")?.addEventListener("submit", unlockWithPassword);
$("#logoutBtn")?.addEventListener("click", () => {
  passwordReady = false;
  location.reload();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!$("#modalBackdrop").classList.contains("hidden")) closeTaskModal();
    if (!$("#listModalBackdrop").classList.contains("hidden")) closeNewListModal();
  }
});

syncBucketsWithTasks();
renderCustomListsNav();
ensureCurrentMonth();
updateFinanceNavCount();
updateHealthNavCount();
render();
initPasswordAuth();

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


// ===== EVENT LISTENERS EXTENSION =====
// Google Calendar para tarefas normais
$("#taskGoogleCalBtn")?.addEventListener("click", openGoogleCalendarForCurrentTask);

// Modais e ações de Revisão de Estudos
$("#openNewStudyTopicBtn")?.addEventListener("click", () => openStudyTopicModal());
$("#closeStudyTopicModalBtn")?.addEventListener("click", closeStudyTopicModal);
$("#cancelStudyTopicModalBtn")?.addEventListener("click", closeStudyTopicModal);
$("#studyTopicForm")?.addEventListener("submit", submitStudyTopic);
$("#deleteStudyTopicBtn")?.addEventListener("click", () => deleteStudyTopic());
$("#studyTopicModalBackdrop")?.addEventListener("click", (e) => {
  if (e.target === e.currentTarget) closeStudyTopicModal();
});

$("#studyCycleSelect")?.addEventListener("change", (e) => {
  $("#studyCustomDaysWrap")?.classList.toggle("hidden", e.target.value !== "custom");
});

$("#closeCompleteReviewModalBtn")?.addEventListener("click", closeCompleteReviewModal);
$("#cancelCompleteReviewModalBtn")?.addEventListener("click", closeCompleteReviewModal);
$("#completeReviewForm")?.addEventListener("submit", submitCompleteReview);
$("#completeReviewModalBackdrop")?.addEventListener("click", (e) => {
  if (e.target === e.currentTarget) closeCompleteReviewModal();
});

$$(".study-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    studyActiveFilter = btn.dataset.studyFilter;
    renderStudyReviews();
  });
});

$("#studySearchInput")?.addEventListener("input", (e) => {
  studySearchQuery = e.target.value;
  renderStudyReviews();
});

// Atualiza Escape key listener
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!$("#studyTopicModalBackdrop")?.classList.contains("hidden")) closeStudyTopicModal();
    if (!$("#completeReviewModalBackdrop")?.classList.contains("hidden")) closeCompleteReviewModal();
  }
});

// Pedir permissão para lembretes/alarmes do navegador
if ("Notification" in window && Notification.permission === "default") {
  setTimeout(() => {
    try { Notification.requestPermission(); } catch (e) {}
  }, 3000);
}

// Iniciar verificação de alarmes e lembretes em segundo plano
setInterval(checkAlarmsAndReminders, 30000);
checkAlarmsAndReminders();
updateStudyReviewsCountBadge();
