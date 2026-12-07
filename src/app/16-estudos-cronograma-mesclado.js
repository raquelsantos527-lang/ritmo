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
