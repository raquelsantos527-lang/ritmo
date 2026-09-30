function deleteDoneStudyTasks() {
  const done = studiesState.tasks.filter((t) => t.done && (!studiesSubjectFilter || t.subject === studiesSubjectFilter));
  if (!done.length) return;
  const scope = studiesSubjectFilter ? ` de ${studiesSubjectName(studiesSubjectFilter)}` : "";
  if (!confirm(`Excluir ${done.length === 1 ? "a tarefa concluída" : `as ${done.length} tarefas concluídas`}${scope}? Não dá para desfazer.`)) return;
  const ids = new Set(done.map((t) => t.id));
  studiesState.tasks = studiesState.tasks.filter((t) => !ids.has(t.id));
  saveStudies();
  renderStudies();
  renderCalendar();
  showToast(done.length === 1 ? "1 tarefa excluída" : `${done.length} tarefas excluídas`);
}
let studiesTab = "today";
let pomoInterval = null;

function studiesCountBadge() {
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

function studiesTodaysTasks() {
  const k = today();
  return studiesState.tasks.filter((t) => t.date === k);
}

function renderStudiesSubjects() {
  const row = $("#studiesSubjectsRow");
  const select = $("#studiesTaskSubject");
  if (!row) return;
  row.innerHTML = "";
  if (select) select.innerHTML = "";

  studiesState.subjects.forEach((sub) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "study-subject-chip" + (studiesSubjectFilter === sub.id ? " active" : "");
    chip.dataset.subjectId = sub.id;
    chip.innerHTML = `<span class="studies-r sm">r</span> <span class="study-sub-name">${sub.name}</span>`;
    chip.addEventListener("click", () => {
      studiesSubjectFilter = studiesSubjectFilter === sub.id ? null : sub.id;
      renderStudies();
    });
    const del = document.createElement("span");
    del.className = "study-subject-del";
    del.textContent = "×";
    del.title = "Excluir matéria";
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!confirm("Excluir a matéria \"" + sub.name + "\" e suas tarefas?")) return;
      studiesState.subjects = studiesState.subjects.filter((x) => x.id !== sub.id);
      studiesState.tasks = studiesState.tasks.map((t) => t.subject === sub.id ? { ...t, subject: "" } : t);
      if (studiesSubjectFilter === sub.id) studiesSubjectFilter = null;
      saveStudies();
      renderStudies();
    });
    chip.appendChild(del);
    row.appendChild(chip);

    if (select) {
      const opt = document.createElement("option");
      opt.value = sub.id;
      opt.textContent = sub.name;
      select.appendChild(opt);
    }
  });

  if (select && studiesState.subjects.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "Sem matéria (opcional)";
    select.appendChild(opt);
  }
}

function renderStudies() {
  if (currentView !== "studies") return;
  updateStudiesNavCount();
  $$("#studiesTabs .studies-tab").forEach((t) => t.classList.toggle("active", t.dataset.studiesTab === studiesTab));
  $("#studiesPanelTasks").classList.toggle("hidden", studiesTab !== "tasks");
  $("#studiesPanelToday")?.classList.toggle("hidden", studiesTab !== "today");
  if (studiesTab === "today") { renderStudiesToday(); return; }
  $("#studiesPanelReviews").classList.toggle("hidden", studiesTab !== "reviews");
  $("#studiesPanelPomodoro").classList.toggle("hidden", studiesTab !== "pomodoro");
  $("#studiesPanelStats").classList.toggle("hidden", studiesTab !== "stats");
  $("#studiesPanelNotes").classList.toggle("hidden", studiesTab !== "notes");
  $("#studiesPanelEdital").classList.toggle("hidden", studiesTab !== "edital");
  $("#studiesPanelJuris")?.classList.toggle("hidden", studiesTab !== "juris");
  $("#studiesPanelSubjects")?.classList.toggle("hidden", studiesTab !== "subjects");
  if (studiesTab === "subjects") { renderSubjectsPanel(); return; }
  $("#studiesPanelExams")?.classList.toggle("hidden", studiesTab !== "exams");
  if (studiesTab === "juris") { renderJurisPanel(); return; }
  if (studiesTab === "exams") { renderExamsPanel(); return; }
  if (studiesTab === "reviews") { renderReviewTopicsTab(); return; }
  if (studiesTab === "pomodoro") { renderPomodoro(); return; }
  if (studiesTab === "stats") { renderStudyStats(); return; }
  if (studiesTab === "notes") { renderStudyNotes(); return; }
  if (studiesTab === "edital") { renderEditalPanel(); return; }
  renderStudiesSubjects();
  $("#studiesSubtitle").textContent = studiesSubjectFilter
    ? "Filtrando por: " + studiesSubjectName(studiesSubjectFilter)
    : "Planeje sua rotina com as etapas Conhecimento, Reconhecimento e Solidificação.";

  let list = [...studiesState.tasks];
  if (studiesSubjectFilter) list = list.filter((t) => t.subject === studiesSubjectFilter);
  if (studiesTaskFilter === "pending") list = list.filter((t) => !t.done);
  if (studiesTaskFilter === "done") list = list.filter((t) => t.done);
  const beforeSearch = list.length;
  const query = normalizeSearchText(studiesSearchQuery);
  if (query) list = list.filter((t) => studyTaskMatches(t, query));
  list.sort((a, b) => (a.done === b.done ? (a.createdAt || 0) - (b.createdAt || 0) : a.done ? 1 : -1));

  const container = $("#studiesTaskList");
  const empty = $("#studiesEmptyState");
  if (!container) return;
  container.innerHTML = "";
  if (list.length === 0) {
    empty.classList.remove("hidden");
  } else {
    empty.classList.add("hidden");
  }
  // Estado vazio diferente quando é a busca que não achou nada.
  empty.querySelector("h3").textContent = query ? "Nada encontrado" : "Nenhuma tarefa de estudo";
  empty.querySelector("p").textContent = query
    ? `Nenhuma tarefa com "${studiesSearchQuery.trim()}"${beforeSearch ? " neste filtro" : ""}. Confira a grafia ou limpe a busca.`
    : "Use o campo acima para planejar sua primeira matéria com etapas.";
  const countEl = $("#studiesSearchCount");
  if (countEl) countEl.textContent = query ? (list.length === 1 ? "1 resultado" : `${list.length} resultados`) : "";
  $("#studiesSearchClear")?.classList.toggle("hidden", !studiesSearchQuery);
  const doneCount = studiesState.tasks.filter((t) => t.done && (!studiesSubjectFilter || t.subject === studiesSubjectFilter)).length;
  const bulkBtn = $("#studiesDeleteDoneBtn");
  if (bulkBtn) {
    bulkBtn.classList.toggle("hidden", studiesTaskFilter !== "done" || doneCount === 0 || Boolean(query));
    bulkBtn.textContent = doneCount === 1 ? "Excluir a concluída" : `Excluir as ${doneCount} concluídas`;
  }
  $("#studiesListTitle").textContent = studiesSubjectFilter
    ? "Tarefas de " + studiesSubjectName(studiesSubjectFilter)
    : studiesTaskFilter === "done" ? "Tarefas concluídas" : "Tarefas de estudo";

  const tagIndex = editalTagIndex();
  const holders = prepareStudiesGroups(container, list);
  list.forEach((t) => {
    const holder = holders && holders.get(t.id);
    const item = document.createElement("div");
    item.className = "task-item study-task" + (t.done ? " done" : "");
    item.dataset.studytaskid = t.id;

    const totalItems = STUDY_STAGE_KEYS.reduce((acc, k) => acc + (t.stages[k] || []).length, 0);
    const doneItems = STUDY_STAGE_KEYS.reduce((acc, k) => acc + (t.stages[k] || []).filter((i) => i.done).length, 0);
    const allDone = totalItems > 0 && doneItems === totalItems;

    const top = document.createElement("div");
    top.className = "study-task-top";
    const check = document.createElement("button");
    check.className = "check-button";
    check.setAttribute("aria-label", t.done ? "Reabrir tarefa de estudo" : "Concluir tarefa de estudo");
    check.innerHTML = t.done ? "✓" : "";
    check.addEventListener("click", () => onStudyTaskCheck(t));
    const titleWrap = document.createElement("div");
    titleWrap.className = "study-task-title-wrap";
    const title = document.createElement("h4");
    title.className = "task-name";
    title.innerHTML = highlightSearch(t.title, query);
    titleWrap.appendChild(title);
    if (t.subject) {
      const subB = document.createElement("span");
      subB.className = "study-subject-badge";
      subB.innerHTML = "r " + highlightSearch(studiesSubjectName(t.subject), query);
      titleWrap.appendChild(subB);
    }
    if (t.date) {
      const dateB = document.createElement("span");
      dateB.className = "study-date-badge";
      dateB.textContent = "📅 " + formatDate(t.date);
      titleWrap.appendChild(dateB);
    }
    // Dividido por prova, o selo da prova do grupo sobra: fica só "também em".
    titleWrap.insertAdjacentHTML("beforeend", (holder ? studyAlsoExamsHtml(holder.also) : editalTagsHtml(tagIndex, t.title)) + studyAccuracyChip(t));
    const more = document.createElement("button");
    more.className = "more-button";
    more.textContent = "⋯";
    more.setAttribute("aria-label", "Editar tarefa de estudo");
    more.addEventListener("click", () => openStudiesModal(t));
    const del = document.createElement("button");
    del.className = "study-delete-button";
    del.title = "Excluir tarefa";
    del.setAttribute("aria-label", `Excluir "${t.title}"`);
    del.innerHTML = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    del.addEventListener("click", () => deleteStudyTask(t.id));
    top.appendChild(check);
    top.appendChild(titleWrap);
    top.appendChild(del);
    top.appendChild(more);
    item.appendChild(top);
    const trail = studyTrail(t, studyTaskReviewTopic(t));
    item.insertAdjacentHTML("beforeend", studyTrailHtml(trail));
    if (!t.done && trail.kind === "stage" && trail.stageIndex === 2) {
      const q = document.createElement("button");
      q.type = "button";
      q.className = "study-send-review study-add-questions";
      q.textContent = "＋ Registrar questões";
      q.addEventListener("click", () => openStudyQuestionsModal(t));
      item.appendChild(q);
    }
    if (trail.kind === "ready" && t.done) {
      const send = document.createElement("button");
      send.type = "button";
      send.className = "study-send-review";
      send.textContent = "🔁 Mandar para as revisões";
      send.addEventListener("click", () => sendDoneTaskToReview(t));
      item.appendChild(send);
    }

    const stagesWrap = document.createElement("div");
    stagesWrap.className = "study-stages-view";
    STUDY_STAGE_KEYS.forEach((k) => {
      const items = t.stages[k] || [];
      if (!items.length) return;
      const block = document.createElement("div");
      block.className = "study-stage-view-block";
      block.dataset.stage = k;
      const head = document.createElement("div");
      head.className = "study-stage-view-head";
      const lbl = document.createElement("span");
      lbl.className = "study-stage-view-label";
      lbl.innerHTML = studyStageIcon(k) + " " + studyStageTitle(k) + " <small>(" + studyStageProgress(t, k) + ")</small>";
      const done = document.createElement("span");
      done.className = "study-stage-view-done";
      done.textContent = doneItems === totalItems && totalItems > 0 && items.every((i) => i.done) ? "✓" : "";
      head.appendChild(lbl);
      head.appendChild(done);
      block.appendChild(head);
      items.forEach((it, idx) => {
        const row = document.createElement("label");
        row.className = "study-stage-item-row";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = it.done;
        cb.addEventListener("change", () => {
          it.done = cb.checked;
          onStudyStageItemChanged(t);
        });
        const txt = document.createElement("span");
        txt.innerHTML = highlightSearch(it.text, query);
        txt.classList.toggle("struck", it.done);
        row.appendChild(cb);
        row.appendChild(txt);
        block.appendChild(row);
      });
      stagesWrap.appendChild(block);
    });
    item.appendChild(stagesWrap);

    if (allDone && !t.done) {
      const autoNote = document.createElement("div");
      autoNote.className = "study-all-done";
      autoNote.textContent = "Todas as etapas concluídas ✓";
      item.appendChild(autoNote);
    }

    (holder ? holder.box : container).appendChild(item);
  });
}

function openStudiesModal(task) {
  const backdrop = $("#studiesModalBackdrop");
  if (!backdrop) return;
  $("#studiesModalTitle").textContent = task ? "Editar tarefa de estudo" : "Nova tarefa de estudo";
  $("#studiesTaskId").value = task ? task.id : "";
  $("#studiesTaskTitle").value = task ? task.title : "";
  $("#studiesTaskDate").value = task ? task.date || "" : "";
  fillStudiesExamSelect(task);
  $("#deleteStudiesTaskBtn")?.classList.toggle("hidden", !task);
  renderStudiesSubjects();
  const subSelect = $("#studiesTaskSubject");
  if (subSelect && task && task.subject) subSelect.value = task.subject;

  document.querySelectorAll(".studies-stage-block").forEach((block) => {
    const stage = block.dataset.stage;
    const container = block.querySelector(".studies-stage-items");
    container.innerHTML = "";
    const items = task ? (task.stages[stage] || []) : [];
    items.forEach((it) => appendStudyStageItem(container, it.text, it.done, studyPieceWhen(it)));
    if (container.children.length === 0) appendStudyStageItem(container, "", false);
  });

  backdrop.classList.remove("hidden");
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
  const stages = collectStudiesModalData();
  const hasAnyItems = STUDY_STAGE_KEYS.some((k) => stages[k].length > 0);

  if (id) {
    const t = studiesState.tasks.find((x) => x.id === id);
    if (t) {
      t.title = title;
      t.subject = subject;
      t.date = date;
      t.examId = examId;
      t.stages = stages;
    }
  } else {
    studiesState.tasks.push({
      id: makeId(),
      title,
      subject,
      date,
      examId,
      done: false,
      createdAt: Date.now(),
      stages
    });
  }
  closeStudiesModal();
  saveStudies();
  renderStudies();
  renderCalendar();
}

function closeStudiesModal() {
  const backdrop = $("#studiesModalBackdrop");
  if (backdrop) backdrop.classList.add("hidden");
}

function addStudiesSubject() {
  const name = prompt("Nome da nova matéria:");
  if (!name || !name.trim()) return;
  studiesState.subjects.push({ id: makeId(), name: name.trim(), color: "amber" });
  saveStudies();
  renderStudies();
  renderStudiesSubjects();
}

function addQuickStudyTask() {
  const input = $("#studiesQuickInput");
  const title = input.value.trim();
  if (!title) return;
  studiesState.tasks.push({
    id: makeId(),
    title,
    subject: studiesSubjectFilter || "",
    date: "",
    done: false,
    createdAt: Date.now(),
    stages: defaultStudyStages()
  });
  input.value = "";
  saveStudies();
  renderStudies();
  renderCalendar();
}

function setStudiesTab(tab) {
  studiesTab = tab;
  if (tab === "pomodoro" && !studiesState.pomodoro.remaining) {
    studiesState.pomodoro.remaining = studiesState.pomodoro.mode === "short" ? 5 * 60 : 25 * 60;
  }
  saveStudies();
  renderStudies();
}

function pomoLiveTotal() {
  const max = studiesState.pomodoro.mode === "short" ? 5 * 60 : 25 * 60;
  return studiesState.pomodoro.remaining || max;
}

function renderPomodoro() {
  updatePomoButtons();
  updatePomoDisplay();
}

function pomoModeMax() {
  return studiesState.pomodoro.mode === "short" ? 5 * 60 : 25 * 60;
}

function updatePomoButtons() {
  $$("#studiesPanelPomodoro .pomo-mode").forEach((b) => {
    b.classList.toggle("active", b.dataset.pomoMode === studiesState.pomodoro.mode);
  });
  const btn = $("#pomoToggleBtn");
  if (btn) {
    if (studiesState.pomodoro.running) {
      btn.innerHTML = "Pausar";
    } else {
      btn.innerHTML = studiesState.pomodoro.remaining > 0 && studiesState.pomodoro.remaining < pomoModeMax() ? "Retomar" : "Iniciar Ciclo";
    }
  }
  $("#pomoStatusLabel").textContent = studiesState.pomodoro.running
    ? (studiesState.pomodoro.mode === "short" ? "Pausa curta em andamento…" : "Foco total ativado")
    : "Pronto para iniciar";
}

function setPomoMode(mode) {
  stopPomo();
  studiesState.pomodoro.mode = mode;
  studiesState.pomodoro.remaining = mode === "short" ? 5 * 60 : 25 * 60;
  saveStudies();
  renderStudies();
}

function stopPomo() {
  if (pomoInterval) { clearInterval(pomoInterval); pomoInterval = null; }
  studiesState.pomodoro.running = false;
}

function togglePomo() {
  if (studiesState.pomodoro.running) {
    stopPomo();
  } else {
    if (!studiesState.pomodoro.remaining) {
      studiesState.pomodoro.remaining = pomoModeMax();
    }
    studiesState.pomodoro.running = true;
    pomoInterval = setInterval(() => {
      studiesState.pomodoro.remaining = (studiesState.pomodoro.remaining || 0) - 1;
      if (studiesState.pomodoro.remaining <= 0) {
        const wasShort = studiesState.pomodoro.mode === "short";
        stopPomo();
        if (!wasShort) logPomodoroSession(25);
        studiesState.pomodoro.mode = wasShort ? "work" : "short";
        studiesState.pomodoro.remaining = pomoModeMax();
        saveStudies();
        if (!wasShort && "Notification" in window && Notification.permission === "granted") {
          new Notification("Ritmo Pomodoro", { body: "Ciclo de foco concluído! Pausa de 5 min." });
        }
        if (studiesTab === "stats") renderStudyStats();
      }
      updatePomoDisplay();
    }, 1000);
  }
  saveStudies();
  renderStudies();
}

function resetPomo() {
  stopPomo();
  studiesState.pomodoro.remaining = pomoModeMax();
  saveStudies();
  renderStudies();
}

function updatePomoDisplay() {
  const ring = $("#pomoRing");
  const total = pomoModeMax();
  const rem = Math.max(0, studiesState.pomodoro.remaining || 0);
  if (ring) {
    const frac = total > 0 ? rem / total : 0;
    ring.style.background = `conic-gradient(#f59e0b 0% ${frac * 100}%, #f1e6c8 ${frac * 100}% 100%)`;
  }
  const el = $("#pomoTimerDisplay");
  if (el) {
    const m = Math.floor(rem / 60);
    const s = rem % 60;
    el.textContent = String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }
}

function logPomodoroSession(minutes) {
  studiesState.pomodoroLog.push({ date: todayKey(), minutes });
}

