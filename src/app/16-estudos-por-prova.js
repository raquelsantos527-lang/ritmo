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
