// ==================== Estudos · Tela ====================
// Preparação para a ANPD (16-estudos-trilhas-*.js): Painel geral, três trilhas,
// Mapas de Domínio e Revisões e Desempenho. As cinco abas anteriores seguem
// disponíveis em "Anteriores": Hoje (estudar), Cronograma (3 h por dia,
// 16-estudos-cronograma.js), Atividades (organizar assuntos e julgados), Provas
// (provas, progresso por matéria e editais) e Caderno (consultar teses, erros e
// notas soltas). Os nomes antigos das abas ainda funcionam em setStudiesTab
// (atalhos do ícone, botões antigos).
let studiesTab = "panel";
let examsSub = "exams";
let notebookSub = "theses";
const actFilters = { kind: "", phase: "", exam: "" };
const actClosedGroups = new Set();
const STUDIES_TAB_ALIASES = {
  tasks: ["activities"], juris: ["activities"], reviews: ["today"],
  subjects: ["exams", "progress"], edital: ["exams", "edital"], notes: ["notebook", "notes"]
};


function studiesCountBadge() {
  // Com o plano de hoje da preparação ANPD, o contador mostra o que falta fazer hoje.
  const plan = studiesState.anpd && studiesState.anpd.plan[today()];
  if (plan) return plan.items.filter((it) => !it.done).length;
  return studiesState.tasks.filter((t) => !t.done).length;
}

function updateStudiesNavCount() {
  const el = $("#studiesCount");
  if (el) el.textContent = studiesCountBadge();
}

function studiesSubjectName(id) {
  const s = studiesState.subjects.find((x) => x.id === id);
  return s ? s.name : "";
}

// Selects de matéria (janela do assunto e campo rápido).
function renderStudiesSubjects() {
  const subjects = studiesState.subjects.slice().sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const options = `<option value="">Sem matéria</option>` + subjects.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join("");
  ["#studiesTaskSubject", "#studiesQuickSubject"].forEach((sel) => {
    const select = $(sel);
    if (!select) return;
    const current = select.value;
    select.innerHTML = options;
    if (subjects.some((s) => s.id === current)) select.value = current;
  });
}

function renderStudies() {
  if (currentView !== "studies") return;
  updateStudiesNavCount();
  updateReviewTabBadge();
  const legacy = ["today", "schedule", "activities", "exams", "notebook"].includes(studiesTab);
  const mainTab = legacy ? "legacy" : studiesTab;
  $$("#studiesTabs .studies-tab").forEach((t) => t.classList.toggle("active", t.dataset.studiesTab === mainTab));
  $("#studiesLegacyTabs")?.classList.toggle("hidden", !legacy);
  $$("#studiesLegacyTabs [data-studies-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.studiesTab === studiesTab)));
  $("#studiesPanelAnpd")?.classList.toggle("hidden", legacy);
  if (!legacy) {
    ["Today", "Schedule", "Activities", "Exams", "Notebook"].forEach((n) => $("#studiesPanel" + n)?.classList.add("hidden"));
    return renderAnpd();
  }
  $("#studiesPanelToday")?.classList.toggle("hidden", studiesTab !== "today");
  $("#studiesPanelSchedule")?.classList.toggle("hidden", studiesTab !== "schedule");
  $("#studiesPanelActivities")?.classList.toggle("hidden", studiesTab !== "activities");
  $("#studiesPanelExams")?.classList.toggle("hidden", studiesTab !== "exams");
  $("#studiesPanelNotebook")?.classList.toggle("hidden", studiesTab !== "notebook");
  if (studiesTab === "today") return renderStudiesToday();
  if (studiesTab === "schedule") return renderStudySchedule();
  if (studiesTab === "exams") return renderExamsTab();
  if (studiesTab === "notebook") return renderNotebook();
  renderActivities();
}

function renderExamsTab() {
  $$("#examsSubtabs [data-exams-sub]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.examsSub === examsSub)));
  $("#examsArea")?.classList.toggle("hidden", examsSub !== "exams");
  $("#studiesPanelSubjects")?.classList.toggle("hidden", examsSub !== "progress");
  $("#studiesPanelEdital")?.classList.toggle("hidden", examsSub !== "edital");
  if (examsSub === "progress") return renderSubjectsPanel();
  if (examsSub === "edital") return renderEditalPanel();
  renderExamsPanel();
}

// ---- Atividades ----
// Fase de uma atividade, para o filtro e a ordem da lista.
function studyActivityPhase(task, trail) {
  if (trail.kind === "stage") return studyTaskStarted(task) ? "stage" : "start";
  if (trail.kind === "review") return trail.next && trail.next.dueDate < today() ? "late" : "review";
  return "mastered";
}
const STUDY_PHASE_ORDER = { late: 0, stage: 1, start: 2, review: 3, mastered: 4 };

function studyTaskMatchesFilters(task, phase) {
  if (actFilters.kind === "juris" && task.kind !== "juris") return false;
  if (actFilters.kind === "task" && task.kind === "juris") return false;
  if (actFilters.phase && actFilters.phase !== phase && !(actFilters.phase === "review" && phase === "late")) return false;
  if (actFilters.exam) {
    const ids = studyTaskExamIds(task);
    if (actFilters.exam === "none" ? ids.length : !ids.includes(actFilters.exam)) return false;
  }
  return true;
}

function renderActExamFilter() {
  const select = $("#actExamFilter");
  if (!select) return;
  const exams = studyGroupExams();
  if (actFilters.exam && actFilters.exam !== "none" && !exams.some((e) => e.id === actFilters.exam)) actFilters.exam = "";
  select.innerHTML = `<option value="">Todas as provas</option>` + exams.map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(studyExamLabel(e))}</option>`).join("") + `<option value="none">Sem prova</option>`;
  select.value = actFilters.exam;
}

function renderActivities() {
  renderStudiesSubjects();
  renderActExamFilter();
  $$("#actKindFilter [data-act-kind]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.actKind === actFilters.kind)));
  const phaseSel = $("#actPhaseFilter");
  if (phaseSel) phaseSel.value = actFilters.phase;

  const query = normalizeSearchText(studiesSearchQuery);
  const rows = studiesState.tasks.map((task) => {
    const trail = studyTrail(task, studyTaskReviewTopic(task));
    return { task, trail, phase: studyActivityPhase(task, trail) };
  });
  const filtered = rows.filter((r) => studyTaskMatchesFilters(r.task, r.phase));
  const list = query ? filtered.filter((r) => studyTaskMatches(r.task, query)) : filtered;
  list.sort((a, b) => STUDY_PHASE_ORDER[a.phase] - STUDY_PHASE_ORDER[b.phase] || (a.task.date || "9999").localeCompare(b.task.date || "9999") || (a.task.createdAt || 0) - (b.task.createdAt || 0));

  const container = $("#studiesTaskList");
  const empty = $("#studiesEmptyState");
  if (!container) return;
  container.innerHTML = "";
  empty.classList.toggle("hidden", list.length > 0);
  const anyFilter = actFilters.kind || actFilters.phase || actFilters.exam;
  empty.querySelector("h3").textContent = query ? "Nada encontrado" : rows.length ? "Nenhuma atividade neste filtro" : "Nenhuma atividade ainda";
  empty.querySelector("p").textContent = query
    ? `Nada com "${studiesSearchQuery.trim()}"${anyFilter ? " neste filtro" : ""}. Confira a grafia ou limpe a busca.`
    : rows.length ? "Mude os filtros acima para ver as outras atividades."
    : "Crie um assunto pelo campo acima, cadastre um julgado ou adicione os temas de um edital (Provas › Editais).";
  const countEl = $("#studiesSearchCount");
  if (countEl) countEl.textContent = query ? (list.length === 1 ? "1 resultado" : `${list.length} resultados`) : "";
  $("#studiesSearchClear")?.classList.toggle("hidden", !studiesSearchQuery);

  const tagIndex = editalTagIndex();
  const holders = prepareStudiesGroups(container, list.map((r) => r.task)) || prepareSubjectGroups(container, list);
  list.forEach((row) => {
    const holder = holders.get(row.task.id);
    holder.box.appendChild(studyActivityCard(row, query, tagIndex, holder));
  });
}

// Grupos por matéria (o "por prova" fica em 16-estudos-por-prova.js).
function prepareSubjectGroups(container, list) {
  const groups = new Map();
  list.forEach((row) => {
    const name = studiesSubjectName(row.task.subject) || "Sem matéria";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(row);
  });
  const names = [...groups.keys()].sort((a, b) => (a === "Sem matéria") - (b === "Sem matéria") || a.localeCompare(b, "pt-BR"));
  const holders = new Map();
  names.forEach((name) => {
    const rows = groups.get(name);
    const late = rows.filter((r) => r.phase === "late").length;
    const mastered = rows.filter((r) => r.phase === "mastered").length;
    const section = document.createElement("details");
    section.className = "st-exam-group act-group";
    section.open = !actClosedGroups.has(name);
    section.innerHTML = `<summary class="st-exam-head">
        <span class="st-exam-title"><b>${escapeHtml(name)}</b><small>${[plural(rows.length, "atividade", "atividades"), late ? plural(late, "revisão atrasada", "revisões atrasadas") : "", mastered ? `${mastered} ${mastered === 1 ? "concluída" : "concluídas"}` : ""].filter(Boolean).join(" · ")}</small></span>
        <span class="st-exam-progress" aria-hidden="true"><i style="width:${Math.round((mastered / rows.length) * 100)}%"></i></span>
      </summary><div class="st-exam-list"></div>`;
    section.addEventListener("toggle", () => { if (section.open) actClosedGroups.delete(name); else actClosedGroups.add(name); });
    container.appendChild(section);
    const box = section.querySelector(".st-exam-list");
    rows.forEach((r) => holders.set(r.task.id, { box, also: [], bySubject: true }));
  });
  return holders;
}

const STUDY_TRASH_SVG = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function studyActivityCard({ task: t, trail, phase }, query, tagIndex, holder) {
  const juris = t.kind === "juris";
  const item = document.createElement("div");
  item.className = "task-item study-task act-card" + (juris ? " is-juris" : "") + (phase === "mastered" ? " done" : "");
  item.dataset.studytaskid = t.id;
  const j = juris ? jurisOf(t) : null;
  const badges = [
    juris ? `<span class="act-kind juris">⚖️ Julgado</span>` : `<span class="act-kind">📘 Assunto</span>`,

    t.date && trail.kind === "stage" ? `<span class="study-date-badge">📅 ${escapeHtml(formatDate(t.date))}</span>` : "",
    // Dividido por prova, o selo da prova do grupo sobra: fica só "também em".
    holder.bySubject ? editalTagsHtml(tagIndex, t.title) : studyAlsoExamsHtml(holder.also),
    studyAccuracyChip(t),
    t.notes ? `<span class="act-note-flag" title="Tem anotações">📝</span>` : ""
  ].join("");
  const due = trail.kind === "review" && trail.next && trail.next.dueDate <= today();
  item.innerHTML = `
    <div class="study-task-top">
      <button type="button" class="check-button" data-act="check" aria-label="${t.done ? "Reabrir" : "Concluir"} ${escapeHtml(t.title)}">${t.done ? "✓" : ""}</button>
      <div class="study-task-title-wrap">
        <h4 class="task-name">${highlightSearch(t.title, query)}</h4>
        <div class="act-badges">${badges}</div>
      </div>
      <button type="button" class="study-delete-button" data-act="delete" aria-label="Excluir ${escapeHtml(t.title)}" title="Excluir">${STUDY_TRASH_SVG}</button>
      <button type="button" class="more-button" data-act="edit" aria-label="Abrir ${escapeHtml(t.title)}">⋯</button>
    </div>
    ${j && j.thesis ? `<p class="act-thesis">${highlightSearch(j.thesis, query)}</p>` : ""}
    ${studyTrailHtml(trail)}`;
  // Itens da etapa em que a atividade está (as outras etapas ficam na janela).
  if (trail.kind === "stage") {
    const key = studyTaskStageKeys(t)[trail.stageIndex] || "conhecimento";
    const items = t.stages[key] || [];
    if (items.length) {
      const block = document.createElement("div");
      block.className = "study-stages-view act-stage";
      block.innerHTML = juris ? "" : `<div class="study-stage-view-head"><span class="study-stage-view-label">${studyStageIcon(key)} ${studyStageTitle(key)} <small>(${studyStageProgress(t, key)})</small></span></div>`;
      items.forEach((it) => {
        const row = document.createElement("label");
        row.className = "study-stage-item-row";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = it.done;
        cb.addEventListener("change", () => { it.done = cb.checked; onStudyStageItemChanged(t); });
        const txt = document.createElement("span");
        txt.innerHTML = highlightSearch(it.text, query);
        txt.classList.toggle("struck", it.done);
        row.append(cb, txt);
        block.appendChild(row);
      });
      item.appendChild(block);
    }
  }
  const actions = [];
  if (due) actions.push(`<button type="button" class="study-send-review primary" data-act="review">🔁 Revisar ${escapeHtml(trail.next.stage)}${juris ? " (cartão)" : ""}</button>`);
  if (!juris && trail.kind === "stage" && trail.stageIndex === 2) actions.push(`<button type="button" class="study-send-review study-add-questions" data-act="questions">＋ Registrar questões</button>`);
  if (trail.kind === "ready") actions.push(`<button type="button" class="study-send-review" data-act="send-review">🔁 Agendar revisões</button>`);
  if (actions.length) item.insertAdjacentHTML("beforeend", `<div class="act-actions">${actions.join("")}</div>`);
  item.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const a = btn.dataset.act;
    if (a === "check") return onStudyTaskCheck(t);
    if (a === "edit") return juris ? openJurisModal(t) : openStudiesModal(t);
    if (a === "delete") return juris ? deleteJurisTask(t) : deleteStudyTask(t.id);
    if (a === "review") {
      const topic = studyTaskReviewTopic(t);
      return topic && openCompleteReviewModal(topic.id, topic.reviews.indexOf(trail.next));
    }
    if (a === "questions") return openStudyQuestionsModal(t);
    if (a === "send-review") return sendDoneTaskToReview(t);
  });
  return item;
}

// ---- Janela do assunto ----
function openStudiesModal(task) {
  if (task && task.kind === "juris") return openJurisModal(task);
  const backdrop = $("#studiesModalBackdrop");
  if (!backdrop) return;
  $("#studiesModalTitle").textContent = task ? "Editar assunto" : "Novo assunto";
  $("#studiesTaskId").value = task ? task.id : "";
  $("#studiesTaskTitle").value = task ? task.title : "";
  $("#studiesTaskDate").value = task ? task.date || "" : "";
  $("#studiesTaskNotes").value = task ? task.notes || "" : "";
  fillStudiesExamSelect(task);
  $("#deleteStudiesTaskBtn")?.classList.toggle("hidden", !task);
  renderStudiesSubjects();
  const subSelect = $("#studiesTaskSubject");
  if (subSelect) subSelect.value = task && task.subject ? task.subject : "";
  // Trilha e histórico (revisões feitas, questões) de um assunto que já existe.
  const extra = $("#studiesTaskExtra");
  if (extra) extra.innerHTML = task ? studyTaskHistoryHtml(task) : "";

  document.querySelectorAll(".studies-stage-block").forEach((block) => {
    const stage = block.dataset.stage;
    const container = block.querySelector(".studies-stage-items");
    container.innerHTML = "";
    const items = task ? (task.stages[stage] || []) : defaultStudyStages()[stage];
    items.forEach((it) => appendStudyStageItem(container, it.text, it.done, studyPieceWhen(it)));
    if (container.children.length === 0) appendStudyStageItem(container, "", false);
  });

  backdrop.classList.remove("hidden");
}

function studyTaskHistoryHtml(task) {
  const topic = studyTaskReviewTopic(task);
  const parts = [studyTrailHtml(studyTrail(task, topic))];
  const grades = { bem: "bem", medio: "mais ou menos", mal: "fui mal" };
  const done = topic ? topic.reviews.filter((r) => r.done) : [];
  if (done.length) parts.push(`<p class="study-modal-hist"><b>Revisões:</b> ${done.map((r) => `${escapeHtml(r.stage)} ${escapeHtml(formatShortDate(String(r.completedAt || "").slice(0, 10) || r.dueDate))}${r.grade ? " · " + grades[r.grade] : ""}`).join(" — ")}</p>`);
  const acc = studyAccuracy([task]);
  if (acc.total) parts.push(`<p class="study-modal-hist"><b>Questões:</b> ${acc.correct} de ${acc.total} (${acc.pct}%)</p>`);
  return parts.join("");
}

function appendStudyStageItem(container, text, done, when) {
  const row = document.createElement("div");
  row.className = "study-stage-modal-item";
  // Dia/bloco/horário marcados na rotina continuam ao salvar o assunto.
  if (when && Object.keys(when).length) row.dataset.when = JSON.stringify(when);
  row.innerHTML = `
    <input type="checkbox" class="study-stage-cb" ${done ? "checked" : ""} title="Marcar como concluído" />
    <input type="text" class="study-stage-txt" maxlength="120" placeholder="Item da etapa..." value="${(text || "").replace(/"/g, "&quot;")}" />
    <button type="button" class="study-stage-remove" title="Remover item">×</button>
  `;
  row.querySelector(".study-stage-remove").addEventListener("click", () => row.remove());
  container.appendChild(row);
}

function collectStudiesModalData() {
  const stages = {};
  document.querySelectorAll(".studies-stage-block").forEach((block) => {
    const stage = block.dataset.stage;
    const items = [];
    block.querySelectorAll(".study-stage-modal-item").forEach((r) => {
      const txt = r.querySelector(".study-stage-txt").value.trim();
      if (txt) items.push({ text: txt, done: r.querySelector(".study-stage-cb").checked, ...(r.dataset.when ? JSON.parse(r.dataset.when) : {}) });
    });
    stages[stage] = items;
  });
  return stages;
}

function submitStudiesTask(e) {
  e.preventDefault();
  const id = $("#studiesTaskId").value;
  const title = $("#studiesTaskTitle").value.trim();
  if (!title) return;
  const subject = $("#studiesTaskSubject").value || "";
  const date = $("#studiesTaskDate").value || "";
  const examId = $("#studiesTaskExam") ? $("#studiesTaskExam").value : "";
  const notes = $("#studiesTaskNotes").value.trim().slice(0, 3000);
  const stages = collectStudiesModalData();
  let task = id && studiesState.tasks.find((x) => x.id === id);
  if (task) {
    Object.assign(task, { title, subject, date, examId, notes, stages });
  } else {
    task = { id: makeId(), title, subject, date, examId, notes, done: false, createdAt: Date.now(), planId: "", reviewTopicId: "", questions: [], stages };
    studiesState.tasks.push(task);
  }
  const topic = studyTaskReviewTopic(task);
  if (topic) { topic.title = title; topic.subject = studiesSubjectName(subject) || "Geral"; }
  closeStudiesModal();
  // Etapas todas marcadas na janela: conclui e agenda as revisões.
  if (!task.done && !topic && studyTaskAllStagesDone(task)) return onStudyStageItemChanged(task);
  saveStudies();
  studyRerender();
}

function closeStudiesModal() {
  const backdrop = $("#studiesModalBackdrop");
  if (backdrop) backdrop.classList.add("hidden");
}

function addStudiesSubject() {
  const name = prompt("Nome da nova matéria:");
  if (!name || !name.trim()) return;
  const id = ensureStudySubject(name.trim());
  saveStudies();
  renderStudies();
  const quick = $("#studiesQuickSubject");
  if (quick) quick.value = id;
}

function addQuickStudyTask() {
  const input = $("#studiesQuickInput");
  const title = input.value.trim();
  if (!title) return;
  studiesState.tasks.push({
    id: makeId(),
    title,
    subject: ($("#studiesQuickSubject") && $("#studiesQuickSubject").value) || "",
    examId: actFilters.exam && actFilters.exam !== "none" ? actFilters.exam : "",
    date: "",
    done: false,
    createdAt: Date.now(),
    planId: "", reviewTopicId: "", notes: "", questions: [],
    stages: defaultStudyStages()
  });
  input.value = "";
  saveStudies();
  renderStudies();
  renderCalendar();
  showToast(`"${title}" criado com as 3 etapas. Toque em ⋯ para ajustar os itens ou marcar um dia.`);
}

function setStudiesTab(tab, sub) {
  const alias = STUDIES_TAB_ALIASES[tab];
  if (alias) { tab = alias[0]; sub = sub || alias[1]; }
  const legacyTabs = ["today", "schedule", "activities", "exams", "notebook"];
  const known = ["panel", "t1", "t2", "t3", "maps", "anpdrev", ...legacyTabs];
  studiesTab = tab === "legacy" ? (legacyTabs.includes(studiesTab) ? studiesTab : "today") : known.includes(tab) ? tab : "panel";
  if (sub && studiesTab === "exams") examsSub = sub;
  if (sub && studiesTab === "notebook") notebookSub = sub;
  renderStudies();
}

function initStudiesScreen() {
  ["#studiesTabs", "#studiesLegacyTabs"].forEach((sel) => $(sel)?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-studies-tab]");
    if (btn) setStudiesTab(btn.dataset.studiesTab);
  }));
  $("#examsSubtabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-exams-sub]");
    if (btn) { examsSub = btn.dataset.examsSub; renderExamsTab(); }
  });
  $("#actKindFilter")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act-kind]");
    if (btn) { actFilters.kind = btn.dataset.actKind; renderActivities(); }
  });
  $("#actPhaseFilter")?.addEventListener("change", (e) => { actFilters.phase = e.target.value; renderActivities(); });
  $("#actExamFilter")?.addEventListener("change", (e) => { actFilters.exam = e.target.value; renderActivities(); });
  $("#addStudyTaskBtn")?.addEventListener("click", () => openStudiesModal(null));
  $("#addStudiesSubjectBtn")?.addEventListener("click", addStudiesSubject);
  $("#studiesQuickAddBtn")?.addEventListener("click", addQuickStudyTask);
  $("#studiesQuickInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") addQuickStudyTask(); });
  $("#closeStudiesModalBtn")?.addEventListener("click", closeStudiesModal);
  $("#cancelStudiesModalBtn")?.addEventListener("click", closeStudiesModal);
  $("#studiesModalBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeStudiesModal(); });
  $("#studiesTaskForm")?.addEventListener("submit", submitStudiesTask);
  $$(".add-study-item").forEach((btn) => {
    btn.addEventListener("click", () => appendStudyStageItem(btn.closest(".studies-stage-block").querySelector(".studies-stage-items"), "", false));
  });
  $("#deleteStudiesTaskBtn")?.addEventListener("click", () => {
    const id = $("#studiesTaskId").value;
    if (id && deleteStudyTask(id)) closeStudiesModal();
  });
  $("#studiesSearchInput")?.addEventListener("input", (event) => {
    studiesSearchQuery = event.target.value;
    renderActivities();
  });
  $("#studiesSearchInput")?.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && studiesSearchQuery) {
      event.preventDefault();
      event.target.value = "";
      studiesSearchQuery = "";
      renderActivities();
    }
  });
  $("#studiesSearchClear")?.addEventListener("click", () => {
    const input = $("#studiesSearchInput");
    if (input) { input.value = ""; input.focus(); }
    studiesSearchQuery = "";
    renderActivities();
  });
}
