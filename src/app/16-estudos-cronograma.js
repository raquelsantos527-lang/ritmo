// ==================== Estudos · Cronograma ====================
// Cronograma de 3 horas por dia (3 blocos de 1 hora, sem cronômetro) para duas
// provas ao mesmo tempo: Transpetro (06/12/2026) e ANPD (edital simulado,
// 14/03/2027). Os temas dos dois editais viram assuntos com data (um plano de
// estudos por prova, com scheduleId, para aparecerem no cartão da prova, na
// Rotina e em Seu dia); os blocos de cada dia são calculados a partir dessas
// datas e das fases. Fica em studiesState.schedule: as provas (tracks), o dia
// de início e os blocos marcados como feitos (done: { "aaaa-mm-dd": [1, 3] }).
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
  return { id: String(raw.id || makeId()), createdAt: Number(raw.createdAt || Date.now()), start: iso(raw.start), ...(raw.mode === "mix" ? { mode: "mix", ...(raw.stageDates ? { stageDates: 1 } : {}) } : {}), tracks, done };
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
  return first <= end ? studyPlanDays(first, end, [1, 2, 3, 4, 5, 6]) : [];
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
  if (!sched) return 0;
  const ids = new Set(sched.tracks.map((t) => t.planId));
  const iso = today();
  return studiesState.tasks.filter((t) => ids.has(t.planId) && !t.done && t.date && t.date < iso).length;
}

// ---- Reagendar um assunto ----
// Do bloco de tema novo (ou de uma etapa, no cronograma mesclado) ou de treino:
// dia seguinte, outro dia, ou adiar o tema e todos os que vêm depois.
// `key` = id do assunto + "|" + etapa ("" no cronograma antigo).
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
  // Resumo e questões de um tema andam sozinhos; a leitura (tema novo) pode
  // levar a fila junto.
  const canPush = !block.stage || block.stage === "conhecimento";
  return `
    <div class="cr-move">
      <button type="button" class="hj-btn" data-cr-move-to="${key}|${skill ? addDaysIso(iso, 7) : scheduleNextStudyDay(iso)}">${skill ? "Para a semana que vem" : "Para o próximo dia de estudo"}</button>
      ${canPush ? `<button type="button" class="hj-btn" data-cr-push="${key}">Adiar este e os seguintes</button>` : ""}
      <label>Outro dia <input type="date" data-cr-move-date="${key}" min="${today()}" /></label>
    </div>`;
}
function scheduleTaskIsSkill(task) {
  return Object.prototype.hasOwnProperty.call(SCHEDULE_SKILL_WEEKDAY, studiesSubjectName(task.subject));
}
// Dias das etapas de um tema do cronograma mesclado a partir da leitura.
function scheduleRestage(task) {
  const sched = studiesState.schedule;
  if (!isMixSchedule(sched) || scheduleTaskIsSkill(task)) return;
  const when = mixStageDays(task, mixBaseDays(sched, sched.start));
  STUDY_STAGE_KEYS.forEach((stage) => (task.stages[stage] || []).forEach((item) => {
    if (!item.done) item.date = stage === "conhecimento" ? "" : when[stage];
  }));
}
function rescheduleStudyTask(key, date) {
  const [taskId, stage = ""] = String(key).split("|");
  const task = studiesState.tasks.find((t) => t.id === taskId);
  if (!task || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (stage && stage !== "conhecimento") {
    // Só esta etapa muda; as questões não ficam antes do resumo.
    (task.stages[stage] || []).forEach((item) => { if (!item.done) item.date = date; });
    if (stage === "reconhecimento") {
      const after = scheduleNextStudyDay(scheduleNextStudyDay(date));
      (task.stages.solidificacao || []).forEach((item) => { if (!item.done && (!item.date || item.date <= date)) item.date = after; });
    }
  } else {
    task.date = date;
    scheduleRestage(task);
  }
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
  list.forEach((t) => {
    t.date = skill ? addDaysIso(t.date, 7) : scheduleNextStudyDay(t.date);
    scheduleRestage(t);
  });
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
  const prev = list[list.length - 1];
  const reviews = due ? plural(due, "revisão para hoje", "revisões para hoje") : "sem revisão vencida";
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

function scheduleDayBlocks(iso, sched = studiesState.schedule) {
  if (!sched) return [];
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

function scheduleDoneOn(iso) {
  return (studiesState.schedule && studiesState.schedule.done[iso]) || [];
}
function toggleScheduleBlock(iso, n) {
  const sched = studiesState.schedule;
  if (!sched) return;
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
  return list.filter((t) => !t.done && t.date >= iso && !scheduleIsSkill({ subject: studiesSubjectName(t.subject) }));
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
function scheduleBlockHtml(block, n, iso, done) {
  // Tema novo, etapa e treino mudam de data; "Questões: …" segue o tema.
  const movable = scheduleMovable(block);
  const key = block.taskId + "|" + (block.stage || "");
  return `
    <div class="cr-block t-${block.track}${done ? " done" : ""}">
      <div class="cr-slot">Bloco <b>${n}</b><small>1 h</small></div>
      <div class="cr-body">
        <span class="cr-mat">${escapeHtml(block.label)}${block.sub ? " · " + escapeHtml(block.sub) : ""}</span>
        <strong>${escapeHtml(block.title)}</strong>
        ${scheduleStageItemsHtml(block, n, iso)}
        ${block.taskId ? `<div class="cr-links"><button type="button" class="exam-link" data-cr-open="${escapeHtml(block.taskId)}">Abrir assunto</button>${movable ? `<button type="button" class="exam-link" data-cr-resched="${escapeHtml(key)}" aria-expanded="${scheduleMoving === key}">Reagendar</button>` : ""}</div>` : ""}
        ${movable && scheduleMoving === key ? scheduleMoveHtml(block, iso) : ""}
      </div>
      <button type="button" class="cr-check" data-cr-block="${iso}|${n}" aria-pressed="${done}" aria-label="Marcar bloco ${n} como feito">✓</button>
    </div>`;
}

function scheduleDayHtml(iso) {
  const blocks = scheduleDayBlocks(iso);
  const phase = schedulePhaseOn(iso);
  const done = blocks.map((b, i) => i + 1).filter((n) => scheduleBlockDone(blocks[n - 1], iso, n));
  const label = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(dateOfIsoSafe(iso));
  const nav = `
    <div class="cr-daynav">
      <button type="button" class="hj-btn" data-cr-day="-1" aria-label="Dia anterior">‹</button>
      <h3>${escapeHtml(label.charAt(0).toUpperCase() + label.slice(1))}</h3>
      <button type="button" class="hj-btn" data-cr-day="1" aria-label="Próximo dia">›</button>
      ${iso !== today() ? `<button type="button" class="exam-link" data-cr-day="0">Voltar para hoje</button>` : `<span class="cr-hours">${done.length} de ${blocks.length} h feitas</span>`}
    </div>`;
  if (!phase) return nav + `<p class="hj-empty">${iso < studiesState.schedule.start ? "O cronograma começa em " + escapeHtml(formatShortDateBR(studiesState.schedule.start)) + "." : "O cronograma terminou. Boa prova! 🎉"}</p>`;
  if (!blocks.length) return nav + `<p class="cr-examday">📝 Dia da prova ${escapeHtml(phase.main.short)}. Sem blocos hoje: descanse e confira o local.</p>`;
  return nav + `<div class="cr-blocks">${blocks.map((b, i) => scheduleBlockHtml(b, i + 1, iso, done.includes(i + 1))).join("")}</div>
    <p class="cr-note">Os blocos são uma divisão do dia, sem cronômetro: marque quando terminar. As etapas e as questões de cada assunto ficam em "Abrir assunto".</p>`;
}

function scheduleWeekHtml(iso) {
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(iso, i));
  const cell = (b) => b ? `<div class="cr-cell t-${b.track}">${b.stage ? `<small>${escapeHtml(SCHEDULE_STAGE_TEXT[b.stage])}</small> ` : ""}${escapeHtml(b.title)}</div>` : "";
  const rows = days.map((d) => {
    const blocks = scheduleDayBlocks(d);
    const phase = schedulePhaseOn(d);
    const wd = new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(dateOfIsoSafe(d)).replace(".", "");
    const body = blocks.length ? blocks.map((b) => `<td>${cell(b)}</td>`).join("")
      : `<td colspan="3"><div class="cr-cell t-rv">${phase && /^exam/.test(phase.key) ? "📝 Prova " + escapeHtml(phase.main.short) : "—"}</div></td>`;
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
  const views = [["day", "Dia"], ["week", "Semana"], ["phases", "Fases"], ["edit", "Editar"]];
  panel.innerHTML = head + scheduleExamCardsHtml() + `
    <div class="cr-views" role="tablist">${views.map(([k, l]) => `<button type="button" role="tab" data-cr-view="${k}" aria-selected="${scheduleView === k}">${l}</button>`).join("")}</div>
    <section class="hj-card">${scheduleView === "week" ? scheduleWeekHtml(iso) : scheduleView === "phases" ? schedulePhasesHtml() : scheduleView === "edit" ? scheduleEditHtml() : scheduleDayHtml(iso)}</section>
    <div class="cr-actions">
      ${behind ? `<button type="button" class="hj-btn primary" data-cr-replan>Replanejar ${plural(behind, "tema atrasado", "temas atrasados")}</button>` : ""}
      <button type="button" class="exam-link" data-cr-edital>Ver os editais</button>
      <button type="button" class="exam-link" data-cr-remove>Desfazer cronograma</button>
    </div>${isMixSchedule() ? "" : mixIntroHtml(true)}`;
}

// Cartão curto na aba Hoje.
function scheduleTodayCardHtml() {
  if (!studiesState.schedule) return "";
  mixEnsureStageDates();
  const iso = today();
  const blocks = scheduleDayBlocks(iso);
  if (!blocks.length) return "";
  const done = blocks.map((b, i) => i + 1).filter((n) => scheduleBlockDone(blocks[n - 1], iso, n));
  return `
    <section class="hj-card cr-today">
      <div class="hj-card-head"><h3>🗓 Cronograma de hoje</h3><span>${done.length} de ${blocks.length} blocos feitos</span></div>
      <ol class="cr-today-list">${blocks.map((b, i) => `<li class="t-${b.track}${done.includes(i + 1) ? " done" : ""}"><b>${escapeHtml(b.label)}</b> ${b.stage ? escapeHtml(SCHEDULE_STAGE_TEXT[b.stage]) + ": " : ""}${escapeHtml(b.title)}</li>`).join("")}</ol>
      <button type="button" class="hj-btn" data-hj-tab="schedule">Abrir cronograma</button>
    </section>`;
}

function scheduleRerender() {
  renderStudies();
  renderCalendar();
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
    const box = e.target.closest("[data-cr-item]");
    if (!box) return;
    const [iso, n, taskId, stage, idx] = box.dataset.crItem.split("|");
    const task = studiesState.tasks.find((t) => t.id === taskId);
    const item = task && task.stages[stage] && task.stages[stage][Number(idx)];
    if (!item) return;
    item.done = box.checked;
    // Uma atividade da etapa basta para o bloco do dia; sem nenhuma, desmarca.
    const any = task.stages[stage].some((i) => i.done);
    if (any !== scheduleDoneOn(iso).includes(Number(n))) toggleScheduleBlock(iso, Number(n));
    onStudyStageItemChanged(task);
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
    if (d.crView) { scheduleView = d.crView; return renderStudySchedule(); }
    if (d.crDay !== undefined) {
      const step = Number(d.crDay);
      scheduleDate = step ? addDaysIso(scheduleDate || today(), step) : "";
      if (scheduleDate === today()) scheduleDate = "";
      return renderStudySchedule();
    }
    if (d.crBlock) {
      const [iso, n] = d.crBlock.split("|");
      toggleScheduleBlock(iso, Number(n));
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
