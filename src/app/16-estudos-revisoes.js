// ==================== Estudos · Revisão Espaçada ====================
let reviewActiveFilter = "today";
let currentEditingReviewTopicId = null;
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

function renderReviewTopicsTab() {
  updateReviewTabBadge();
  const stats = getReviewStats();

  const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  setText("reviewStatToday", stats.todayCount);
  setText("reviewStatTodaySub", stats.todayCount === 0 ? "Nenhuma pendente" : (stats.todayCount === 1 ? "1 revisão hoje" : stats.todayCount + " revisões hoje"));
  setText("reviewStatOverdue", stats.overdueCount);
  setText("reviewStatOverdueSub", stats.overdueCount === 0 ? "Tudo em dia 🎉" : (stats.overdueCount === 1 ? "1 revisão atrasada" : stats.overdueCount + " atrasadas"));
  setText("reviewStatWeek", stats.weekCount);
  setText("reviewStatTopics", stats.totalTopics + " tópicos cadastrados");
  const reminderInput = document.getElementById("reviewReminderTime");
  if (reminderInput && document.activeElement !== reminderInput) reminderInput.value = studiesState.reviewReminderTime;
  setText("reviewReminderHint", !studiesState.reviewReminderTime
    ? "Aviso desligado."
    : isPushEnabledHere()
      ? "Chega por notificação nos dias com revisão, mesmo com o app fechado."
      : "Para receber com o app fechado, ative \"Lembretes no aparelho\" no menu.");

  $$("#reviewFilterWrap .filter").forEach((btn) => btn.classList.toggle("active", btn.dataset.reviewFilter === reviewActiveFilter));

  const contentArea = $("#reviewContentArea");
  if (!contentArea) return;
  contentArea.innerHTML = "";
  const todayStr = today();

  if (reviewActiveFilter === "all" || reviewActiveFilter === "completed") {
    let topicsList = studiesState.reviewTopics.slice();
    if (reviewActiveFilter === "completed") {
      topicsList = topicsList.filter((t) => t.reviews.length > 0 && t.reviews.every((r) => r.done));
    }
    if (!topicsList.length) {
      contentArea.innerHTML = "<div class='empty-state'><span>📚</span><h3>Nenhum tópico aqui</h3><p>Cadastre um tópico de estudo para começar o ciclo de revisão espaçada.</p></div>";
      return;
    }
    topicsList.forEach((topic) => {
      const doneCount = topic.reviews.filter((r) => r.done).length;
      const card = document.createElement("div");
      card.className = "review-action-card";
      card.innerHTML =
        "<div class='review-action-left'>" +
        "<span class='review-stage-tag'>" + doneCount + "/" + topic.reviews.length + "</span>" +
        "<div class='review-info-main'>" +
        "<span class='review-subject-pill'>" + escapeHtml(topic.subject) + "</span>" +
        "<h4 class='review-topic-title'>" + escapeHtml(topic.title) + "</h4>" +
        "<div class='review-meta-line'><span>📅 Estudado em " + formatDate(topic.studyDate) + "</span></div>" +
        "</div></div>" +
        "<div class='review-action-right'>" +
        "<button type='button' class='secondary-button edit-review-topic-btn'>Editar</button>" +
        "<button type='button' class='secondary-button delete-review-topic-btn'>Excluir</button>" +
        "</div>";
      card.querySelector(".edit-review-topic-btn").addEventListener("click", () => openReviewTopicModal(topic));
      card.querySelector(".delete-review-topic-btn").addEventListener("click", () => deleteReviewTopic(topic.id));
      contentArea.appendChild(card);
    });
    return;
  }

  const list = [];
  studiesState.reviewTopics.forEach((topic) => {
    topic.reviews.forEach((review, stageIndex) => {
      if (review.done) return;
      if (reviewActiveFilter === "today" && review.dueDate === todayStr) {
        list.push({ topic, review, stageIndex, isOverdue: false });
      } else if (reviewActiveFilter === "overdue" && review.dueDate < todayStr) {
        list.push({ topic, review, stageIndex, isOverdue: true });
      } else if (reviewActiveFilter === "week" && review.dueDate >= todayStr && review.dueDate <= inDays(7)) {
        list.push({ topic, review, stageIndex, isOverdue: false });
      }
    });
  });
  list.sort((a, b) => a.review.dueDate.localeCompare(b.review.dueDate));

  if (!list.length) {
    const emptyMsg = reviewActiveFilter === "today" ? "🎉 Nenhuma revisão agendada para hoje!"
      : reviewActiveFilter === "overdue" ? "✨ Nenhuma revisão atrasada. Tudo em dia!"
      : "📅 Nenhuma revisão prevista para os próximos 7 dias.";
    contentArea.innerHTML = "<div class='empty-state'><span>📚</span><h3>" + emptyMsg + "</h3><p>Cadastre tópicos de estudo para acompanhar seu ciclo de repetição espaçada.</p></div>";
    return;
  }

  list.forEach(({ topic, review, stageIndex, isOverdue }) => {
    // "Mais ou menos"/"Fui mal" com anotação: a anotação volta na próxima.
    const flagged = topic.reviews.slice(0, stageIndex).reverse().find((r) => r.done && (r.grade === "medio" || r.grade === "mal") && r.notes);
    const card = document.createElement("div");
    card.className = "review-action-card " + (isOverdue ? "is-overdue" : "is-today");
    card.innerHTML =
      "<div class='review-action-left'>" +
      "<span class='review-stage-tag" + (isOverdue ? " overdue" : "") + "'>" + escapeHtml(review.stage) + " (" + review.dayOffset + "d)</span>" +
      "<div class='review-info-main'>" +
      "<span class='review-subject-pill'>" + escapeHtml(topic.subject) + "</span>" +
      "<h4 class='review-topic-title'>" + escapeHtml(topic.title) + "</h4>" +
      "<div class='review-meta-line'><span>📅 Previsto: <strong>" + formatDate(review.dueDate) + "</strong></span>" +
      (topic.notes ? "<span> · 📝 " + escapeHtml(topic.notes.slice(0, 50)) + (topic.notes.length > 50 ? "..." : "") + "</span>" : "") +
      "</div>" +
      (flagged ? "<div class='review-flag-note'>⚠ Na " + escapeHtml(flagged.stage) + ": " + escapeHtml(flagged.notes) + "</div>" : "") +
      "</div></div>" +
      "<div class='review-action-right'>" +
      "<button type='button' class='google-cal-btn small cal-review-btn' title='Agendar revisão no Google Agenda'>" +
      "<svg viewBox='0 0 24 24' width='14' height='14'><path fill='#4285F4' d='M19 3h-1V1h-2v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V8h14v11zM7 10h5v5H7z'/></svg>" +
      "<span>Google Agenda</span></button>" +
      "<button type='button' class='primary-button complete-review-btn'>✓ Revisar</button>" +
      "</div>";
    card.querySelector(".cal-review-btn").addEventListener("click", () => openGoogleCalendarForReview(topic.id, stageIndex));
    card.querySelector(".complete-review-btn").addEventListener("click", () => openCompleteReviewModal(topic.id, stageIndex));
    contentArea.appendChild(card);
  });
}

function openGoogleCalendarForReview(topicId, stageIndex) {
  const topic = studiesState.reviewTopics.find((t) => t.id === topicId);
  if (!topic || !topic.reviews[stageIndex]) return;
  const review = topic.reviews[stageIndex];
  const title = `Revisão ${review.stage} — ${topic.subject}: ${topic.title}`;
  const notes = `Revisão espaçada ${review.stage} (${review.dayOffset} dias) do tópico: ${topic.title}\nDisciplina: ${topic.subject}\nNotas: ${topic.notes || "Sem anotações"}`;
  const url = generateGoogleCalendarUrl({ title, date: review.dueDate, time: "09:00", reminder: "30", notes });
  window.open(url, "_blank");
}

function openReviewTopicModal(topic) {
  currentEditingReviewTopicId = topic ? topic.id : null;
  $("#reviewTopicModalTitle").textContent = topic ? "Editar tópico de estudo" : "Novo tópico de estudo";
  $("#reviewSubjectInput").value = topic ? topic.subject : "";
  $("#reviewTitleInput").value = topic ? topic.title : "";
  $("#reviewStudyDateInput").value = topic ? topic.studyDate : today();
  $("#reviewCycleModelInput").value = topic ? topic.cycleModel : "classic";
  $("#reviewCustomDaysInput").value = topic ? topic.customIntervals.join(", ") : "";
  $("#reviewCustomDaysRow").classList.toggle("hidden", (topic ? topic.cycleModel : "classic") !== "custom");
  $("#reviewDifficultyInput").value = topic ? topic.difficulty : "medium";
  $("#reviewNotesInput").value = topic ? topic.notes : "";
  $("#deleteReviewTopicBtn").classList.toggle("hidden", !topic);
  $("#reviewTopicModalBackdrop").classList.remove("hidden");
}

function closeReviewTopicModal() {
  $("#reviewTopicModalBackdrop").classList.add("hidden");
  currentEditingReviewTopicId = null;
}

function submitReviewTopic(event) {
  event.preventDefault();
  const subject = $("#reviewSubjectInput").value.trim() || "Geral";
  const title = $("#reviewTitleInput").value.trim();
  if (!title) return;
  const studyDate = $("#reviewStudyDateInput").value || today();
  const cycleModel = $("#reviewCycleModelInput").value;
  const difficulty = $("#reviewDifficultyInput").value;
  const notes = $("#reviewNotesInput").value.trim();

  let intervals = [1, 7, 15, 30, 60];
  if (cycleModel === "short") intervals = [1, 3, 7, 15];
  else if (cycleModel === "24-7-30") intervals = [1, 7, 30];
  else if (cycleModel === "custom") {
    const parsed = $("#reviewCustomDaysInput").value.split(/[,;\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (parsed.length > 0) intervals = [...new Set(parsed)].sort((a, b) => a - b);
  }

  const id = currentEditingReviewTopicId;
  if (id) {
    const topic = studiesState.reviewTopics.find((t) => t.id === id);
    if (topic) {
      topic.subject = subject;
      topic.title = title;
      topic.difficulty = difficulty;
      topic.notes = notes;
      const dateChanged = topic.studyDate !== studyDate;
      const cycleChanged = topic.cycleModel !== cycleModel || JSON.stringify(topic.customIntervals) !== JSON.stringify(intervals);
      topic.studyDate = studyDate;
      topic.cycleModel = cycleModel;
      topic.customIntervals = intervals;
      if (dateChanged || cycleChanged) {
        const doneOffsets = new Map();
        topic.reviews.forEach((r) => { if (r.done) doneOffsets.set(r.dayOffset, r); });
        topic.reviews = intervals.map((offset) => {
          if (doneOffsets.has(offset)) return doneOffsets.get(offset);
          const parts = studyDate.split("-").map(Number);
          const d = new Date(parts[0], parts[1] - 1, parts[2] + offset);
          return { stage: "R" + offset, dayOffset: offset, dueDate: toIsoDate(d), done: false, completedAt: null, score: "", notes: "" };
        });
      }
    }
  } else {
    studiesState.reviewTopics.unshift({
      id: makeId(), subject, title, studyDate, difficulty, cycleModel,
      customIntervals: intervals,
      reviews: generateReviewSchedule(studyDate, intervals),
      notes, createdAt: new Date().toISOString()
    });
  }

  saveStudies();
  closeReviewTopicModal();
  renderReviewTopicsTab();
  showToast("Tópico de estudo salvo!");
}

function deleteReviewTopic(id) {
  const topicId = id || currentEditingReviewTopicId;
  if (!topicId) return;
  const topic = studiesState.reviewTopics.find((t) => t.id === topicId);
  if (!confirm(`Excluir o tópico "${topic?.title || ""}"?`)) return;
  studiesState.reviewTopics = studiesState.reviewTopics.filter((t) => t.id !== topicId);
  saveStudies();
  closeReviewTopicModal();
  renderReviewTopicsTab();
  showToast("Tópico excluído.");
}

function openCompleteReviewModal(topicId, stageIndex) {
  const topic = studiesState.reviewTopics.find((t) => t.id === topicId);
  if (!topic || !topic.reviews[stageIndex]) return;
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
  // Também pode ser concluída pelo planejamento (Hoje, semana, calendário) e
  // pela aba Matérias.
  if (currentView === "studies") renderStudies();
  else render();
  showToast(wentBad
    ? "Revisão registrada. \"Refazer questões\" entrou na Solidificação para " + formatDate(wentBad.date) + " e as próximas revisões andaram 2 dias."
    : "Revisão concluída! 🎉");
}

function initStudiesEvents() {
  $("#addStudiesSubjectBtn")?.addEventListener("click", addStudiesSubject);
  $("#studiesQuickAddBtn")?.addEventListener("click", addQuickStudyTask);
  $("#studiesQuickInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") addQuickStudyTask(); });
  $("#closeStudiesModalBtn")?.addEventListener("click", closeStudiesModal);
  $("#cancelStudiesModalBtn")?.addEventListener("click", closeStudiesModal);
  $("#studiesModalBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeStudiesModal(); });
  $("#studiesTaskForm")?.addEventListener("submit", submitStudiesTask);
  $$(".add-study-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const block = btn.closest(".studies-stage-block");
      const container = block.querySelector(".studies-stage-items");
      appendStudyStageItem(container, "", false);
    });
  });
  $$(".filter.studies-filter") // not used; studies filters use data-studies-filter
    .forEach(() => {});
  $("#studiesFilterWrap")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-studies-filter]");
    if (!btn) return;
    studiesTaskFilter = btn.dataset.studiesFilter;
    $$("#studiesFilterWrap .filter").forEach((f) => f.classList.toggle("active", f === btn));
    renderStudies();
  });

  $("#studiesTabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-studies-tab]");
    if (btn) setStudiesTab(btn.dataset.studiesTab);
  });

  // Pomodoro
  $("#studiesPanelPomodoro")?.addEventListener("click", (e) => {
    const modeBtn = e.target.closest("[data-pomo-mode]");
    if (modeBtn) { setPomoMode(modeBtn.dataset.pomoMode); return; }
    if (e.target.closest("#pomoToggleBtn")) { togglePomo(); }
    if (e.target.closest("#pomoResetBtn")) { resetPomo(); }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && studiesState && studiesState.pomodoro) {
      saveStudies();
    }
  });

  // Notas
  $("#noteSaveBtn")?.addEventListener("click", saveStudyNote);

  // Edital (IA)
  $("#editalAttachBtn")?.addEventListener("click", () => $("#editalFileInput")?.click());
  $("#editalFileInput")?.addEventListener("change", onEditalFilesSelected);
  $("#editalAnalyzeBtn")?.addEventListener("click", analyzeEdital);
  $("#editalSelectAllBtn")?.addEventListener("click", toggleSelectAllEditalTopics);
  $("#editalAddTopicsBtn")?.addEventListener("click", addSelectedEditalTopics);

  // Revisão espaçada
  $("#reviewFilterWrap")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-review-filter]");
    if (!btn) return;
    reviewActiveFilter = btn.dataset.reviewFilter;
    renderReviewTopicsTab();
  });
  $("#newReviewTopicBtn")?.addEventListener("click", () => openReviewTopicModal());
  $("#closeReviewTopicModalBtn")?.addEventListener("click", closeReviewTopicModal);
  $("#cancelReviewTopicModalBtn")?.addEventListener("click", closeReviewTopicModal);
  $("#reviewTopicModalBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeReviewTopicModal(); });
  $("#reviewTopicForm")?.addEventListener("submit", submitReviewTopic);
  $("#deleteReviewTopicBtn")?.addEventListener("click", () => deleteReviewTopic());
  $("#reviewCycleModelInput")?.addEventListener("change", (e) => {
    $("#reviewCustomDaysRow").classList.toggle("hidden", e.target.value !== "custom");
  });
  $("#closeCompleteReviewModalBtn")?.addEventListener("click", closeCompleteReviewModal);
  $("#cancelCompleteReviewModalBtn")?.addEventListener("click", closeCompleteReviewModal);
  $("#completeReviewModalBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeCompleteReviewModal(); });
  $("#completeReviewForm")?.addEventListener("submit", submitCompleteReview);
}
initStudiesEvents();
initBeautyEvents();
initDebts();
initRepeatModal();
initVault();
initChallenges();
initCurriculum();
initJurisPanel();
initExamsPanel();
initStudyTrail();
initSubjectsPanel();
initStudyQuestions();
initStudiesToday();
$("#studiesSearchInput")?.addEventListener("input", (event) => {
  studiesSearchQuery = event.target.value;
  renderStudies();
});
$("#studiesSearchInput")?.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && studiesSearchQuery) {
    event.preventDefault();
    event.target.value = "";
    studiesSearchQuery = "";
    renderStudies();
  }
});
$("#studiesSearchClear")?.addEventListener("click", () => {
  const input = $("#studiesSearchInput");
  if (input) { input.value = ""; input.focus(); }
  studiesSearchQuery = "";
  renderStudies();
});
$("#studiesDeleteDoneBtn")?.addEventListener("click", deleteDoneStudyTasks);
$("#deleteStudiesTaskBtn")?.addEventListener("click", () => {
  const id = $("#studiesTaskId").value;
  if (id && deleteStudyTask(id)) closeStudiesModal();
});
$("#reviewReminderTime")?.addEventListener("change", (event) => {
  studiesState.reviewReminderTime = event.target.value || "";
  saveStudies();
  renderReviewTopicsTab();
  showToast(studiesState.reviewReminderTime ? `Aviso das revisões às ${studiesState.reviewReminderTime}` : "Aviso das revisões desligado");
});
$("#reviewReminderOff")?.addEventListener("click", () => {
  studiesState.reviewReminderTime = "";
  saveStudies();
  renderReviewTopicsTab();
  showToast("Aviso das revisões desligado");
});
