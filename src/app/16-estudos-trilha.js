// ==================== Estudos · Trilha do assunto ====================
// Cada assunto percorre as três etapas (Conhecimento, Reconhecimento,
// Solidificação) e depois as revisões espaçadas. Aqui ficam: a barrinha da
// trilha, o agendamento das revisões quando a última etapa termina (sozinho;
// a janela só aparece ao concluir um assunto pelo check antes de terminar as
// etapas) e o "Fui mal" da revisão, que devolve o assunto para a
// Solidificação. O julgado (kind "juris") tem uma etapa só, a Leitura.
// Sem o R1 (dia seguinte): a primeira revisão é 7 dias depois do estudo.
const STUDY_REVIEW_INTERVALS = [7, 15, 30, 60];
let studyCompleteTaskId = null;
let studyCompleteFromStage = false;

function studyTaskReviewTopic(task) {
  return task && task.reviewTopicId ? studiesState.reviewTopics.find((t) => t.id === task.reviewTopicId) || null : null;
}
function studyTaskAllStagesDone(task) {
  const items = STUDY_STAGE_KEYS.flatMap((k) => task.stages[k] || []);
  return items.length > 0 && items.every((i) => i.done);
}
function studyStageDone(task, key) {
  const items = task.stages[key] || [];
  if (items.length) return items.every((i) => i.done);
  return task.done;
}
// Etapa em que o assunto está: a primeira com item por fazer.
function studyTaskStageIndex(task) {
  const idx = STUDY_STAGE_KEYS.findIndex((k) => (task.stages[k] || []).some((i) => !i.done));
  if (idx >= 0) return idx;
  return STUDY_STAGE_KEYS.some((k) => (task.stages[k] || []).length) ? 2 : 0;
}

// Estado da trilha de um assunto (tarefa e/ou tópico de revisão).
// kind: "stage" (0..2 = etapa atual), "ready" (etapas feitas, sem revisão),
// "review" (revisões em andamento), "mastered" (todas as revisões feitas).
function studyTrail(task, topic) {
  const reviews = topic ? topic.reviews : [];
  const cells = [];
  const juris = Boolean(task && task.kind === "juris");
  studyTaskStageKeys(task).forEach((k) => cells.push({ type: "stage", key: k, done: task ? studyStageDone(task, k) : true, juris }));
  const now = today();
  (reviews.length ? reviews : STUDY_REVIEW_INTERVALS.map((d) => ({ stage: "R" + d, done: false, dueDate: "" })))
    .forEach((r) => cells.push({ type: "review", stage: r.stage, done: r.done, dueDate: r.dueDate, late: !r.done && r.dueDate && r.dueDate < now, grade: r.grade || "" }));
  let kind, stageIndex = -1, next = null;
  if (task && !task.done && !studyTaskAllStagesDone(task)) {
    kind = "stage";
    stageIndex = studyTaskStageIndex(task);
  } else if (!topic) {
    kind = "ready";
  } else {
    next = reviews.find((r) => !r.done) || null;
    kind = next ? "review" : "mastered";
  }
  const current = kind === "stage" ? stageIndex : kind === "review" ? 3 + reviews.indexOf(next) : -1;
  return { cells, kind, stageIndex, next, current, juris };
}
function studyTaskStageKeys(task) {
  if (task && task.kind === "juris") return ["conhecimento"];
  // Assunto sem etapas: uma bolinha só (estudar).
  if (task && !STUDY_STAGE_KEYS.some((k) => (task.stages[k] || []).length)) return ["conhecimento"];
  return STUDY_STAGE_KEYS;
}

function studyTrailLabel(trail) {
  if (trail.kind === "stage" && trail.juris) return "Leitura do julgado";
  if (trail.kind === "stage" && trail.cells.filter((c) => c.type === "stage").length === 1) return "A estudar";
  if (trail.kind === "stage") return `Etapa ${trail.stageIndex + 1} de 3 · ${studyStageTitle(STUDY_STAGE_KEYS[trail.stageIndex]).replace(/^\d\.\s*/, "")}`;
  if (trail.kind === "ready") return "Etapas concluídas · sem revisão agendada";
  if (trail.kind === "mastered") return "Dominado · todas as revisões feitas";
  const r = trail.next;
  const now = today();
  if (r.dueDate < now) return `Revisão ${r.stage} atrasada desde ${formatDate(r.dueDate)}`;
  if (r.dueDate === now) return `Revisão ${r.stage} hoje`;
  if (r.dueDate === inDays(1)) return `Revisão ${r.stage} amanhã`;
  return `Revisão ${r.stage} em ${formatDate(r.dueDate)}`;
}

function studyTrailHtml(trail) {
  const cells = trail.cells.map((c, i) => {
    const cls = ["trail-cell", c.type === "stage" ? "stage" : "review"];
    if (c.done) cls.push("done");
    if (i === trail.current) cls.push("now");
    if (c.late) cls.push("late");
    if (c.grade === "mal") cls.push("bad");
    const title = c.type === "stage" ? (c.juris ? "Leitura" : studyStageTitle(c.key)) : c.stage + (c.dueDate ? " · " + formatDate(c.dueDate) : "");
    return `<i class="${cls.join(" ")}" title="${escapeHtml(title)}"></i>`;
  }).join("");
  return `<div class="study-trail" aria-label="${escapeHtml(studyTrailLabel(trail))}"><div class="study-trail-cells" aria-hidden="true">${cells}</div><span class="study-trail-label">${escapeHtml(studyTrailLabel(trail))}</span></div>`;
}

// ---- Agendar as revisões quando as etapas terminam ----
function studyStagesRecap(task) {
  return STUDY_STAGE_KEYS.map((k) => {
    const items = (task.stages[k] || []).map((i) => i.text).filter(Boolean);
    return items.length ? `${studyStageIcon(k)} ${items.join(" · ")}` : "";
  }).filter(Boolean).join("\n");
}

function sendStudyTaskToReview(task, studyDate = today()) {
  const existing = studyTaskReviewTopic(task);
  if (existing) return existing;
  const topic = {
    id: makeId(),
    subject: studiesSubjectName(task.subject) || (task.kind === "juris" ? "Jurisprudência" : "Geral"),
    title: task.title,
    studyDate,
    difficulty: "medium",
    cycleModel: "classic",
    customIntervals: STUDY_REVIEW_INTERVALS,
    reviews: generateReviewSchedule(studyDate, STUDY_REVIEW_INTERVALS),
    notes: task.kind === "juris" ? "" : studyStagesRecap(task).slice(0, 1500),
    createdAt: new Date().toISOString()
  };
  // Matéria fraca começa revisando mais cedo; forte, mais espaçado (o nome R7,
  // R15... não muda, só a data).
  const subj = studySubjectLevel(topic.subject);
  const factor = subj.level === "weak" ? 0.75 : subj.level === "strong" ? 1.25 : 1;
  if (factor !== 1) topic.reviews.forEach((r) => { r.dueDate = addDaysIso(studyDate, Math.max(2, Math.round(r.dayOffset * factor))); });
  studiesState.reviewTopics.unshift(topic);
  task.reviewTopicId = topic.id;
  return topic;
}

function studyRerender() {
  if (currentView === "studies") renderStudies();
  else render();
  renderCalendar();
}

// Revisão que cai na prova ou na véspera de uma prova agendada.
function studyReviewExamHint(dates) {
  const exams = studyLibState.exams.filter((e) => e.status === "agendada" && e.date && e.date >= today());
  for (const d of dates) {
    for (const e of exams) {
      if (d.date === e.date) return `A ${d.stage} cai no dia da prova ${e.name}.`;
      if (d.date === addDaysIso(e.date, -1)) return `A ${d.stage} cai na véspera da prova ${e.name}.`;
    }
  }
  return "";
}

function openStudyCompleteModal(task, fromStage) {
  const backdrop = $("#studyCompleteBackdrop");
  if (!backdrop) return;
  studyCompleteTaskId = task.id;
  studyCompleteFromStage = fromStage;
  const dates = STUDY_REVIEW_INTERVALS.map((d) => ({ stage: "R" + d, date: addDaysIso(today(), d) }));
  const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short" });
  $("#studyCompleteTitle").textContent = fromStage ? "Etapas concluídas 🎉" : "Concluir assunto";
  $("#studyCompleteText").textContent = `${task.title}. Mandar para as revisões?`;
  $("#studyCompleteDates").innerHTML = dates.map((d) => `<span>${d.stage}<b>${escapeHtml(formatShortDate(d.date))}</b>${escapeHtml(weekday.format(dateOfIsoSafe(d.date)).replace(".", ""))}</span>`).join("");
  const hint = studyReviewExamHint(dates);
  $("#studyCompleteHint").textContent = (hint ? hint + " " : "") + "As datas aparecem em Hoje e no Calendário.";
  $("#studyCompleteOnly").textContent = fromStage ? "Agora não" : "Só concluir";
  backdrop.classList.remove("hidden");
}
function closeStudyCompleteModal() {
  $("#studyCompleteBackdrop")?.classList.add("hidden");
  studyCompleteTaskId = null;
}
function confirmStudyComplete(schedule) {
  const task = studiesState.tasks.find((t) => t.id === studyCompleteTaskId);
  const fromStage = studyCompleteFromStage;
  closeStudyCompleteModal();
  if (!task) return;
  if (!schedule && fromStage) return;
  task.done = true;
  if (schedule) sendStudyTaskToReview(task);
  saveStudies();
  studyRerender();
  showToast(schedule ? "Assunto concluído. As revisões R7, R15, R30 e R60 estão agendadas." : "Assunto concluído.");
}

// Check da tarefa (aba Estudos e blocos de Hoje/semana/calendário).
function onStudyTaskCheck(task) {
  if (task.done) return reopenStudyTask(task);
  // Concluído, o assunto vai direto para as revisões (R7, R15, R30 e R60).
  const had = studyTaskReviewTopic(task);
  task.done = true;
  if (!had) sendStudyTaskToReview(task);
  saveStudies();
  studyRerender();
  if (!had) showToast(`"${task.title}" concluído. Revisões agendadas: R7 daqui a 7 dias, depois 15, 30 e 60 dias.`);
}
// Item de etapa marcado: se era o último, o assunto (ou julgado) é concluído e
// as revisões R7, R15, R30 e R60 entram sozinhas.
function onStudyStageItemChanged(task) {
  flowMarkStudied(task);
  const finished = !task.done && !studyTaskReviewTopic(task) && (studyTaskAllStagesDone(task) || scheduleTaskStagesCovered(task));
  if (finished) {
    task.done = true;
    sendStudyTaskToReview(task);
  } else if (!task.done && studyTaskReviewTopic(task) && studyTaskAllStagesDone(task)) {
    // Revisões já agendadas (ANPD agenda ao concluir o estudo): só fecha o assunto.
    task.done = true;
  }
  saveStudies();
  studyRerender();
  if (finished) {
    const hint = studyReviewExamHint(STUDY_REVIEW_INTERVALS.map((d) => ({ stage: "R" + d, date: addDaysIso(today(), d) })));
    showToast(`"${task.title}" concluído. Revisões agendadas: R7 daqui a 7 dias, depois 15, 30 e 60 dias.${hint ? " " + hint : ""}`);
  }
}
// Dia em que o assunto foi concluído (o das revisões geradas ao concluir).
function studyDoneOn(task) {
  const topic = studyTaskReviewTopic(task);
  return task.done && topic ? topic.studyDate || "" : "";
}
// Desmarcar: o assunto volta para fazer e sai das revisões (se nenhuma revisão
// foi feita ainda). Com tudo marcado nas etapas, o último item reabre para o
// assunto voltar a "Continuar".
function reopenStudyTask(task) {
  task.done = false;
  const topic = studyTaskReviewTopic(task);
  const reviewed = Boolean(topic && topic.reviews.some((r) => r.done));
  if (topic && !reviewed) {
    studiesState.reviewTopics = studiesState.reviewTopics.filter((r) => r.id !== topic.id);
    task.reviewTopicId = "";
  }
  if (studyTaskAllStagesDone(task)) {
    for (let i = STUDY_STAGE_KEYS.length - 1; i >= 0; i--) {
      const items = task.stages[STUDY_STAGE_KEYS[i]] || [];
      if (items.length) { items[items.length - 1].done = false; break; }
    }
  }
  if (!task.date || task.date < today()) task.date = today();
  saveStudies();
  studyRerender();
  showToast(topic && reviewed
    ? `"${task.title}" desmarcado. As revisões já feitas foram mantidas.`
    : `"${task.title}" desmarcado: voltou para fazer e saiu das revisões.`);
}
function sendDoneTaskToReview(task) {
  sendStudyTaskToReview(task);
  saveStudies();
  studyRerender();
  showToast("Revisões agendadas: R7 daqui a 7 dias, depois 15, 30 e 60 dias.");
}

// ---- Revisão: "Como foi?" ----
// Fui mal: o assunto volta para a Solidificação (item "Refazer questões" daqui
// a 2 dias) e as revisões seguintes andam 2 dias (`shift`; com acerto baixo
// quem acerta as datas é studyReviewPace).
function studyReviewWentBad(topic, review, { shift = true } = {}) {
  const retryDate = addDaysIso(today(), 2);
  let task = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
  if (!task) {
    task = {
      id: makeId(), title: topic.title, subject: ensureStudySubject(topic.subject || "Geral"), date: retryDate, done: false,
      createdAt: Date.now(), planId: "", reviewTopicId: topic.id,
      stages: { conhecimento: [], reconhecimento: [], solidificacao: [] }
    };
    studiesState.tasks.push(task);
  }
  task.stages.solidificacao.push({ text: `Refazer questões (${review.stage} com dificuldade)`, done: false });
  task.done = false;
  task.date = retryDate;
  if (shift) topic.reviews.forEach((r) => { if (!r.done && r.dueDate) r.dueDate = addDaysIso(r.dueDate, 2); });
  return task;
}

// ---- Revisão: intervalo pelo acerto ----
// Com as questões da revisão registradas, a próxima revisão se ajusta ao
// acerto: abaixo de 60% ela vem antes (metade do intervalo, contado de hoje);
// com 85% ou mais (e sem "fui mal") ela vai mais longe (1,5 vez o intervalo).
// Entre os dois, nada muda. As revisões depois dela andam junto, sem mudar o
// espaço entre elas. `minDays`: dias mínimos até a próxima (3 quando há
// "Refazer questões" daqui a 2 dias). Devolve { review, sooner } ou null.
const REVIEW_PACE_LOW = 60;
const REVIEW_PACE_HIGH = 85;
function studyReviewPace(topic, review, pct, { minDays = 1, grade = "" } = {}) {
  const at = topic.reviews.indexOf(review);
  const next = topic.reviews.find((r, i) => i > at && !r.done && r.dueDate);
  if (!next || pct == null) return null;
  const days = (a, b) => Math.round((dateOfIsoSafe(b) - dateOfIsoSafe(a)) / 86400000);
  const gap = Math.max(1, Number(next.dayOffset) - Number(review.dayOffset) || days(review.dueDate, next.dueDate));
  const now = today();
  let target = "";
  // A matéria pesa junto: fraca (acerto geral baixo) não espaça e, na faixa do
  // meio, também antecipa (3/4 do intervalo); forte espaça um pouco mais.
  const subj = studySubjectLevel(topic.subject);
  let bySubject = false;
  if (pct < REVIEW_PACE_LOW) target = addDaysIso(now, Math.max(minDays, Math.ceil(gap / 2)));
  else if (pct >= REVIEW_PACE_HIGH && grade !== "mal" && subj.level !== "weak") target = addDaysIso(now, Math.round(gap * (subj.level === "strong" ? 1.7 : 1.5)));
  else if (subj.level === "weak" && pct < REVIEW_PACE_HIGH) { target = addDaysIso(now, Math.max(minDays, Math.ceil(gap * 0.75))); bySubject = true; }
  if (!target) return null;
  const sooner = pct < REVIEW_PACE_LOW || bySubject;
  if (sooner ? target >= next.dueDate : target <= next.dueDate) return null;
  const delta = days(next.dueDate, target);
  topic.reviews.forEach((r, i) => { if (i > at && !r.done && r.dueDate) r.dueDate = addDaysIso(r.dueDate, delta); });
  return { review: next, sooner, bySubject, subject: subj };
}

function initStudyTrail() {
  $("#studyCompleteSchedule")?.addEventListener("click", () => confirmStudyComplete(true));
  $("#studyCompleteOnly")?.addEventListener("click", () => confirmStudyComplete(false));
  $("#studyCompleteClose")?.addEventListener("click", closeStudyCompleteModal);
  $("#studyCompleteBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeStudyCompleteModal(); });
}
