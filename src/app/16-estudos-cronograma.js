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
