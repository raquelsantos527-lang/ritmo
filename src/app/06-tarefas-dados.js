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

