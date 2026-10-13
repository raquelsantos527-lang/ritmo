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
