// ==================== Estudos · Revisão Espaçada ====================
// As revisões (R7, R15, R30, R60) ficam em studiesState.reviewTopics,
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
  $("#completeReviewPick").classList.add("hidden");
  resetCompleteReviewForm();
  showCompleteReviewTopic(topic, stageIndex);
  $("#completeReviewModalBackdrop").classList.remove("hidden");
}

function resetCompleteReviewForm() {
  $("#completeReviewQTotal").value = "";
  $("#completeReviewQCorrect").value = "";
  $("#completeReviewNotesInput").value = "";
  $$("#completeReviewForm input[name='reviewGrade']").forEach((r) => { r.checked = false; });
  delete $("#completeReviewForm").dataset.autoGrade;
}

// Título e o que já foi feito do tema escolhido (sem mexer no que foi preenchido).
function showCompleteReviewTopic(topic, stageIndex) {
  currentCompleteReviewTopicId = topic.id;
  currentCompleteReviewStageIndex = stageIndex;
  $("#completeReviewTitle").textContent = topic.title + " — " + topic.reviews[stageIndex].stage;
  // Mesmo tema com várias revisões vencidas: oferece juntar todas (já marcado).
  const late = reviewsLateOf(topic);
  const merge = $("#completeReviewMerge");
  merge.classList.toggle("hidden", late.length < 2);
  $("#completeReviewMergeInput").checked = true;
  if (late.length > 1) {
    $("#completeReviewMergeText").textContent =
      `Juntar as ${late.length} revisões atrasadas deste tema: esta conta como a ${late[0].stage} e as outras (${late.slice(1).map((r) => r.stage).join(", ")}) são reprogramadas a partir de hoje.`;
  }
  // O que foi feito nas etapas: da tarefa ligada ou, sem ela, das notas do tópico.
  const task = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
  const recap = task ? studyStagesRecap(task) : "";
  const recapEl = $("#completeReviewRecap");
  if (recapEl) {
    const prev = topic.reviews.slice(0, stageIndex).filter((r) => r.done && r.grade).map((r) => r.stage + " " + ({ bem: "bem", medio: "mais ou menos", mal: "fui mal" })[r.grade]);
    recapEl.innerHTML = studyTrailHtml(studyTrail(task || null, topic)) +
      (recap ? "<div class='review-recap'><b>O que você fez nas etapas</b><span>" + escapeHtml(recap).replace(/\n/g, "</span><span>") + "</span></div>" : "") +
      (prev.length ? "<small class='review-recap-prev'>Antes: " + escapeHtml(prev.join(" · ")) + "</small>" : "") +
      (studySubjectHint(topic.subject) ? "<small class='review-recap-prev'>🎯 " + escapeHtml(studySubjectHint(topic.subject)) + "</small>" : "");
  }
}

// ---- Mesmo tema com várias revisões vencidas ----
// Quando as revisões se acumulam (R7, R15, R30 todas atrasadas), uma revisão
// feita hoje vale pela mais antiga e as seguintes são reprogramadas a partir
// de hoje, guardando o espaço entre elas (R7 hoje: R15 em 8 dias, R30 em 23).
function reviewsLateOf(topic, iso = today()) {
  return topic.reviews.filter((r) => !r.done && r.dueDate && r.dueDate <= iso);
}
// Devolve a próxima revisão já na data nova, ou null se nada mudou.
function rescheduleReviewsAfter(topic, review) {
  const at = topic.reviews.indexOf(review);
  const next = topic.reviews.find((r, i) => i > at && !r.done && r.dueDate);
  if (!next) return null;
  const days = (a, b) => Math.round((dateOfIsoSafe(b) - dateOfIsoSafe(a)) / 86400000);
  const gap = Math.max(1, Number(next.dayOffset) - Number(review.dayOffset) || days(review.dueDate, next.dueDate));
  const delta = days(next.dueDate, addDaysIso(today(), gap));
  if (delta <= 0) return null;
  topic.reviews.forEach((r, i) => { if (i > at && !r.done && r.dueDate) r.dueDate = addDaysIso(r.dueDate, delta); });
  return next;
}

// ---- "Revisões do dia": escolher o tema revisado ----
// O bloco do cronograma abre a mesma janela com a lista dos temas: primeiro as
// revisões vencidas até o dia (atrasadas antes), depois a próxima revisão dos
// outros temas, para adiantar. Julgados ficam de fora: revisam pelo cartão.
function reviewPickerOptions(iso = today()) {
  const isJuris = (topic) => studiesState.tasks.some((t) => t.reviewTopicId === topic.id && t.kind === "juris");
  // Um tema com várias revisões vencidas aparece uma vez só, pela mais antiga
  // (`more`: quantas outras estão atrasadas junto).
  const seen = new Set();
  const due = reviewEntries((r) => !r.done && r.dueDate <= iso).filter((e) => {
    if (isJuris(e.topic) || seen.has(e.topic.id)) return false;
    seen.add(e.topic.id);
    e.more = reviewsLateOf(e.topic, iso).length - 1;
    return true;
  });
  const ahead = [];
  studiesState.reviewTopics.forEach((topic) => {
    if (seen.has(topic.id) || isJuris(topic)) return;
    const stageIndex = topic.reviews.findIndex((r) => !r.done);
    if (stageIndex >= 0) ahead.push({ topic, review: topic.reviews[stageIndex], stageIndex });
  });
  ahead.sort((a, b) => a.review.dueDate.localeCompare(b.review.dueDate) || a.topic.title.localeCompare(b.topic.title));
  return { due, ahead };
}
function openReviewPicker(iso = today()) {
  const { due, ahead } = reviewPickerOptions(iso);
  if (!due.length && !ahead.length) {
    showToast("Nenhum tema em revisão ainda: o tema entra nas revisões quando as questões dele ficam feitas.");
    return;
  }
  const option = (e) => {
    const when = e.review.dueDate < iso ? ` · atrasada desde ${formatDate(e.review.dueDate)}` : e.review.dueDate > iso ? ` · ${formatDate(e.review.dueDate)}` : "";
    return `<option value="${escapeHtml(e.topic.id)}|${e.stageIndex}">${escapeHtml(e.topic.title)} — ${escapeHtml(e.review.stage + when + (e.more ? ` · mais ${e.more} atrasada${e.more > 1 ? "s" : ""}` : ""))}</option>`;
  };
  $("#completeReviewTopicSelect").innerHTML =
    (due.length ? `<optgroup label="Para hoje">${due.map(option).join("")}</optgroup>` : "") +
    (ahead.length ? `<optgroup label="Adiantar a próxima revisão">${ahead.map(option).join("")}</optgroup>` : "");
  $("#completeReviewPick").classList.remove("hidden");
  resetCompleteReviewForm();
  pickReviewTopic();
  $("#completeReviewModalBackdrop").classList.remove("hidden");
}
function pickReviewTopic() {
  const [topicId, idx] = $("#completeReviewTopicSelect").value.split("|");
  const topic = studiesState.reviewTopics.find((t) => t.id === topicId);
  if (topic && topic.reviews[Number(idx)]) showCompleteReviewTopic(topic, Number(idx));
}
// Com as questões preenchidas, o "Como foi?" vem marcado pelo acerto (dá para
// trocar): 80% ou mais, bem; 60% ou mais, mais ou menos; abaixo, fui mal.
function suggestReviewGrade() {
  const form = $("#completeReviewForm");
  const chosen = form.querySelector("input[name='reviewGrade']:checked");
  if (chosen && !form.dataset.autoGrade) return; // escolhido à mão: fica
  const total = Number($("#completeReviewQTotal").value) || 0;
  const correctText = $("#completeReviewQCorrect").value;
  const correct = Number(correctText);
  if (!total || correctText === "" || correct > total) {
    if (chosen) chosen.checked = false;
    delete form.dataset.autoGrade;
    return;
  }
  const pct = (correct / total) * 100;
  const grade = pct >= 80 ? "bem" : pct >= 60 ? "medio" : "mal";
  form.querySelector(`input[name='reviewGrade'][value='${grade}']`).checked = true;
  form.dataset.autoGrade = "1";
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
  const total = Math.round(Number($("#completeReviewQTotal").value) || 0);
  const correct = Math.round(Number($("#completeReviewQCorrect").value) || 0);
  if (total < 0 || correct < 0 || correct > total) { showToast("Confira os números: as certas não podem passar das feitas."); return; }
  // Juntando as atrasadas, a revisão feita vale pela mais antiga delas.
  const late = reviewsLateOf(topic);
  const merging = late.length > 1 && $("#completeReviewMergeInput").checked;
  const review = merging ? late[0] : topic.reviews[currentCompleteReviewStageIndex];
  review.done = true;
  review.completedAt = new Date().toISOString();
  review.score = total ? `${correct}/${total}` : "";
  review.notes = $("#completeReviewNotesInput").value.trim();
  review.grade = $("#completeReviewForm input[name='reviewGrade']:checked")?.value || "";
  // As questões da revisão também contam no acerto do assunto e da matéria.
  const task = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
  if (task && total) task.questions = [...(task.questions || []), { date: today(), total, correct, note: "" }];
  const pct = total ? Math.round((correct / total) * 100) : null;
  const low = pct != null && pct < REVIEW_PACE_LOW;
  const moved = merging ? rescheduleReviewsAfter(topic, review) : null;
  const wentBad = review.grade === "mal" ? studyReviewWentBad(topic, review, { shift: !low }) : null;
  const paced = studyReviewPace(topic, review, pct, { minDays: wentBad ? 3 : 1, grade: review.grade });
  saveStudies();
  closeCompleteReviewModal();
  // Também pode ser concluída pelo planejamento (Hoje, semana, calendário).
  studyRerender();
  const parts = [pct != null ? `Revisão concluída: ${pct}% de acerto.` : "Revisão concluída!"];
  if (wentBad) parts.push(`"Refazer questões" entrou na Solidificação para ${formatDate(wentBad.date)}.`);
  if (paced) parts.push(`A ${paced.review.stage} ${paced.sooner ? "veio para" : "foi para"} ${formatDate(paced.review.dueDate)}${paced.bySubject ? `, porque ${paced.subject.pct}% de acerto na matéria ainda pede reforço` : paced.sooner ? ", para reforçar" : ", porque você foi bem"}.`);
  else if (wentBad && !low) parts.push("As próximas revisões andaram 2 dias.");
  if (moved) parts.push(`As outras atrasadas foram reprogramadas: a ${moved.stage} ficou para ${formatDate(moved.dueDate)}.`);
  showToast(parts.length > 1 ? parts.join(" ") : parts[0] + " 🎉");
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
  $("#completeReviewTopicSelect")?.addEventListener("change", pickReviewTopic);
  $("#completeReviewForm")?.addEventListener("input", (e) => {
    if (e.target.id === "completeReviewQTotal" || e.target.id === "completeReviewQCorrect") suggestReviewGrade();
  });
  // Escolher o "Como foi?" à mão: o acerto não troca mais a escolha.
  $("#completeReviewForm")?.addEventListener("change", (e) => {
    if (e.target.name === "reviewGrade") delete $("#completeReviewForm").dataset.autoGrade;
  });
  // Bloco "Revisões do dia" (cronograma, Hoje dos Estudos e Hoje): escolher o tema revisado.
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-review-pick]")) openReviewPicker();
  });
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
