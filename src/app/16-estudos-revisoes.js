// ==================== Estudos · Revisão Espaçada ====================
// As revisões (R1, R7, R15, R30, R60) ficam em studiesState.reviewTopics,
// ligadas a cada assunto ou julgado pelo reviewTopicId. Não há mais tópico
// avulso nem aba própria: as revisões aparecem em Hoje, no Calendário, nos
// blocos da rotina e dentro da atividade. Revisão de julgado abre o cartão
// (10-estudos-jurisprudencia.js); a de assunto, a janela "Como foi?".
let currentCompleteReviewTopicId = null;
let currentCompleteReviewStageIndex = null;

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

function getReviewStats() {
  const todayStr = today();
  let todayCount = 0, overdueCount = 0, weekCount = 0;
  let totalTopics = studiesState.reviewTopics.length;
  let completedTopics = 0;

  studiesState.reviewTopics.forEach((t) => {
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

function updateReviewTabBadge() {
  const badge = $("#reviewsTabBadge");
  if (!badge) return;
  const stats = getReviewStats();
  const pending = stats.todayCount + stats.overdueCount;
  badge.textContent = pending;
  badge.classList.toggle("hidden", pending === 0);
}

function openCompleteReviewModal(topicId, stageIndex) {
  const topic = studiesState.reviewTopics.find((t) => t.id === topicId);
  if (!topic || !topic.reviews[stageIndex]) return;
  const owner = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
  if (owner && owner.kind === "juris") return openJurisCard(owner, topic, stageIndex);
  currentCompleteReviewTopicId = topicId;
  currentCompleteReviewStageIndex = stageIndex;
  $("#completeReviewTitle").textContent = topic.title + " — " + topic.reviews[stageIndex].stage;
  $("#completeReviewScoreInput").value = "";
  $("#completeReviewNotesInput").value = "";
  $$("#completeReviewForm input[name='reviewGrade']").forEach((r) => { r.checked = false; });
  // O que foi feito nas etapas: da tarefa ligada ou, sem ela, das notas do tópico.
  const task = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
  const recap = task ? studyStagesRecap(task) : "";
  const recapEl = $("#completeReviewRecap");
  if (recapEl) {
    const prev = topic.reviews.slice(0, stageIndex).filter((r) => r.done && r.grade).map((r) => r.stage + " " + ({ bem: "bem", medio: "mais ou menos", mal: "fui mal" })[r.grade]);
    recapEl.innerHTML = studyTrailHtml(studyTrail(task || null, topic)) +
      (recap ? "<div class='review-recap'><b>O que você fez nas etapas</b><span>" + escapeHtml(recap).replace(/\n/g, "</span><span>") + "</span></div>" : "") +
      (prev.length ? "<small class='review-recap-prev'>Antes: " + escapeHtml(prev.join(" · ")) + "</small>" : "");
  }
  $("#completeReviewModalBackdrop").classList.remove("hidden");
}

function closeCompleteReviewModal() {
  $("#completeReviewModalBackdrop").classList.add("hidden");
  currentCompleteReviewTopicId = null;
  currentCompleteReviewStageIndex = null;
}

function submitCompleteReview(event) {
  event.preventDefault();
  const topic = studiesState.reviewTopics.find((t) => t.id === currentCompleteReviewTopicId);
  if (!topic || currentCompleteReviewStageIndex === null || !topic.reviews[currentCompleteReviewStageIndex]) return;
  const review = topic.reviews[currentCompleteReviewStageIndex];
  review.done = true;
  review.completedAt = new Date().toISOString();
  review.score = $("#completeReviewScoreInput").value.trim();
  review.notes = $("#completeReviewNotesInput").value.trim();
  review.grade = $("#completeReviewForm input[name='reviewGrade']:checked")?.value || "";
  const wentBad = review.grade === "mal" ? studyReviewWentBad(topic, review) : null;
  saveStudies();
  closeCompleteReviewModal();
  // Também pode ser concluída pelo planejamento (Hoje, semana, calendário).
  studyRerender();
  showToast(wentBad
    ? "Revisão registrada. \"Refazer questões\" entrou na Solidificação para " + formatDate(wentBad.date) + " e as próximas revisões andaram 2 dias."
    : "Revisão concluída! 🎉");
}

function initStudiesEvents() {
  // Edital (IA)
  $("#editalAttachBtn")?.addEventListener("click", () => $("#editalFileInput")?.click());
  $("#editalFileInput")?.addEventListener("change", onEditalFilesSelected);
  $("#editalAnalyzeBtn")?.addEventListener("click", analyzeEdital);
  $("#editalSelectAllBtn")?.addEventListener("click", toggleSelectAllEditalTopics);
  $("#editalAddTopicsBtn")?.addEventListener("click", addSelectedEditalTopics);

  // Revisão de assunto
  $("#closeCompleteReviewModalBtn")?.addEventListener("click", closeCompleteReviewModal);
  $("#cancelCompleteReviewModalBtn")?.addEventListener("click", closeCompleteReviewModal);
  $("#completeReviewModalBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeCompleteReviewModal(); });
  $("#completeReviewForm")?.addEventListener("submit", submitCompleteReview);
}
initStudiesEvents();
initStudiesScreen();
initBeautyEvents();
initDebts();
initRepeatModal();
initVault();

initJurisPanel();
initExamsPanel();
initStudyTrail();
initSubjectsPanel();
initStudyQuestions();
initStudiesToday();
initScheduleToday($("#studiesPanelToday"));
initNotebook();
