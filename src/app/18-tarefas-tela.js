
function formatFullDate(isoStr) {
  if (!isoStr) return "";
  const parts = isoStr.split("-").map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" }).format(d);
}

function formatDate(value) {
  if (!value) return "";
  if (value === today()) return "Hoje";
  if (value === inDays(1)) return "Amanhã";
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" }).format(new Date(value + "T12:00:00"));
}

function formatRepeat(value) {
  return ({ daily: "Repete diariamente", weekly: "Repete semanalmente", monthly: "Repete mensalmente" })[value] || "";
}

// Quando a tarefa tem uma data explícita (ex.: agendada pelo calendário),
// a data manda — mesmo que o campo "bucket" ainda diga "Hoje" por padrão.
function isTodayTask(task) {
  if (task.done) return false;
  if (task.date) return task.date === today();
  return task.bucket === "Hoje";
}

function isThisWeekTask(task) {
  if (task.done) return false;
  const endOfWeek = inDays(6);
  if (task.date) return task.date >= today() && task.date <= endOfWeek;
  return ["Hoje", "Amanhã", "Depois de Amanhã", "Esta Semana"].includes(task.bucket);
}

function sortTasks(items) {
  const order = getBucketOrder();
  return items.sort((a, b) => {
    const doneSort = Number(a.done) - Number(b.done);
    if (doneSort) return doneSort;
    const aBucket = order.indexOf(a.bucket);
    const bBucket = order.indexOf(b.bucket);
    const bucketSort = (aBucket < 0 ? 90 : aBucket) - (bBucket < 0 ? 90 : bBucket);
    if (bucketSort) return bucketSort;
    if (a.bucket === b.bucket) {
      const oa = Number.isFinite(a.order) ? a.order : Infinity;
      const ob = Number.isFinite(b.order) ? b.order : Infinity;
      if (oa !== ob) return oa - ob;
    }
    return (a.date || "9999-12-31").localeCompare(b.date || "9999-12-31");
  });
}

function isBucketTask(task, bucket) {
  if (bucket === "Feito!") return task.done || task.bucket === "Feito!";
  return task.bucket === bucket;
}

function viewTasks() {
  let list = [...tasks];
  if (currentView === "today") list = list.filter((task) => isTodayTask(task) || (currentFilter === "done" && task.done && (task.lastBucket === "Hoje" || task.bucket === "Hoje")));
  else if (currentView === "week") list = list.filter((task) => isThisWeekTask(task) || (currentFilter === "done" && task.done));
  else if (currentView === "calendar") list = list.filter((task) => task.date === calSelectedDate);
  else if (currentView === "bucket" && currentBucket) list = list.filter((task) => isBucketTask(task, currentBucket));
  
  if (currentFilter === "high") list = list.filter((task) => task.priority === "high" && !task.done);
  if (currentFilter === "done") list = list.filter((task) => task.done);
  return sortTasks(list);
}

function updateLabels() {
  const labels = {
    today: ["Seu foco de hoje", "Hoje", "O que merece sua atenção agora."],
    all: ["Seu painel completo", "Todas as tarefas", "Veja tudo o que está em andamento e já foi concluído."],
    week: ["Olhando para a semana", "Próximos 7 dias", "Antecipe compromissos e mantenha o ritmo."],
    calendar: ["Seu calendário", "Tarefas de " + (calSelectedDate === today() ? "Hoje" : formatFullDate(calSelectedDate)), "Clique em um dia do calendário para ver ou planejar tarefas."],
    finance: ["Suas finanças", "Finanças", "Controle seus gastos e acompanhe seus aportes."],
    studies: ["Seus estudos", "Estudos", "Planeje com as etapas de Conhecimento, Reconhecimento e Solidificação."],
    beauty: ["Seus cuidados", "Beleza", "Rotina de skin care, armário de produtos e perfumes."],
    overview: ["Minha semana", "Minha semana", "Tarefas, estudos, finanças e cuidados lado a lado."],
    vault: ["Seu cofre", "Senhas", "Cifradas no seu aparelho: só a senha mestra abre."],
    workout: ["Seu movimento", "Treinos", "Cronograma da semana e registro do que você treinou."],
    challenges: ["Seus desafios", "Desafios", "Períodos de foco para crescer numa área da vida — ou em tudo de uma vez."]
  };

  const deleteListBtn = $("#deleteListBtn");

  if (currentView === "bucket" && currentBucket) {
    const bucketDescriptions = {
      "Amanhã": "Tarefas planejadas para o próximo dia.",
      "Depois de Amanhã": "Tarefas planejadas para depois de amanhã.",
      "Aguardando": "Tarefas em espera de retorno, terceiros ou prazos futuros.",
      "Revisão": "Conteúdos, materiais e itens para revisar.",
      "Mente e Corpo": "Saúde, bem-estar, exercícios e autocuidado.",
      "Referências": "Materiais de consulta, links e recomendações.",
      "Provas": "Cronograma, estudos e editais de provas e concursos.",
      "Casa": "Organização doméstica e tarefas do dia a dia.",
      "Maisa": "Anotações e tarefas relacionadas a Maisa.",
      "Milena": "Anotações e tarefas relacionadas a Milena.",
      "Feito!": "Histórico de tudo que já foi concluído com sucesso."
    };
    $("#pageTitle").textContent = currentBucket;
    $("#listTitle").textContent = currentBucket;
    $("#listSubtitle").textContent = bucketDescriptions[currentBucket] || `Tarefas da lista ${currentBucket}.`;
    
    if (deleteListBtn) {
      deleteListBtn.classList.toggle("hidden", currentBucket === "Feito!");
    }
  } else {
    const [title, listTitle, subtitle] = labels[currentView] || labels.today;
    $("#pageTitle").textContent = title;
    $("#listTitle").textContent = listTitle;
    $("#listSubtitle").textContent = subtitle;
    
    if (deleteListBtn) {
      deleteListBtn.classList.add("hidden");
    }
  }
}

function updateProgress() {
  let planned, completedCount, total, percent, encouragementText;

if (currentView === "today") {
    planned = tasks.filter(isTodayTask);
    const completedToday = tasks.filter((task) => task.done && (
      task.date === today() || task.lastBucket === "Hoje" || task.bucket === "Hoje"
    ));
    const todaySt = studiesState.tasks.filter((t) => t.date === today());
    const plannedSt = todaySt.filter((t) => !t.done);
    const doneSt = todaySt.filter((t) => t.done);
    const todayReviews = reviewsForDay(today());
    const doneReviews = todayReviews.filter((e) => e.review.done).length;
    total = planned.length + completedToday.length + plannedSt.length + todayReviews.length;
    completedCount = completedToday.length + doneSt.length + doneReviews;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = percent === 100 && total
      ? "Dia concluído! Aproveite essa sensação e cuide do seu descanso."
      : percent >= 50 ? "Você já ganhou embalo. Continue com a próxima ação."
      : "Escolha uma tarefa importante e comece com poucos minutos.";
  } else if (currentView === "week") {
    planned = tasks.filter(isThisWeekTask);
    const completedWeek = tasks.filter((task) => task.done);
    total = planned.length + completedWeek.length;
    completedCount = completedWeek.length;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = "Acompanhando o ritmo da sua semana.";
  } else if (currentView === "calendar") {
    const dayTasks = tasks.filter((t) => t.date === calSelectedDate);
    const dayDone = dayTasks.filter((t) => t.done).length;
    const dayReviews = reviewsForDay(calSelectedDate);
    total = dayTasks.length + dayReviews.length;
    completedCount = dayDone + dayReviews.filter((e) => e.review.done).length;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = total ? `Progresso do dia selecionado: ${completedCount}/${total} ${dayReviews.length ? "itens" : "tarefas"}.` : "Nenhuma tarefa agendada para este dia.";
  } else if (currentView === "bucket" && currentBucket) {
    if (currentBucket === "Feito!") {
      const doneTotal = tasks.filter((t) => t.done || t.bucket === "Feito!").length;
      total = doneTotal;
      completedCount = doneTotal;
      percent = 100;
      encouragementText = "Todas as suas conquistas concluídas registradas aqui.";
    } else {
      const bucketTasks = tasks.filter((t) => t.bucket === currentBucket || t.lastBucket === currentBucket);
      const pendingInBucket = bucketTasks.filter((t) => !t.done);
      const doneInBucket = bucketTasks.filter((t) => t.done);
      total = pendingInBucket.length + doneInBucket.length;
      completedCount = doneInBucket.length;
      percent = total ? Math.round((completedCount / total) * 100) : 0;
      encouragementText = `Foco na lista ${currentBucket}.`;
    }
} else {
    const pendingAll = tasks.filter((t) => !t.done);
    const doneAll = tasks.filter((t) => t.done);
    const allSt = studiesState.tasks;
    total = pendingAll.length + doneAll.length + allSt.length;
    completedCount = doneAll.length + allSt.filter((t) => t.done).length;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = "Visão geral de todas as suas tarefas e projetos.";
  }

  $("#plannedToday").textContent = total;
  $("#completedToday").textContent = completedCount;
  $("#progressPercent").textContent = percent + "%";
  $("#progressRing").style.setProperty("--progress", percent);
  $("#encouragement").textContent = encouragementText;

const todayStudies = studiesState.tasks.filter((t) => !t.done && t.date === today()).length;
  const weekEnd = inDays(6);
  const weekStudies = studiesState.tasks.filter((t) => !t.done && t.date && t.date >= today() && t.date <= weekEnd).length;
  const allStudies = studiesState.tasks.filter((t) => !t.done).length;
  const todayReviewsPending = reviewEntries((r) => !r.done && r.dueDate <= today()).length;
  const weekReviewsPending = reviewEntries((r) => !r.done && r.dueDate <= weekEnd).length;
  if ($("#todayCount")) $("#todayCount").textContent = tasks.filter(isTodayTask).length + todayStudies + todayReviewsPending;
  if ($("#allCount")) $("#allCount").textContent = tasks.filter((t) => !t.done).length + allStudies + todayReviewsPending;
  if ($("#weekCount")) $("#weekCount").textContent = tasks.filter(isThisWeekTask).length + weekStudies + weekReviewsPending;
  if ($("#calendarCount")) $("#calendarCount").textContent = tasks.filter((t) => !t.done && t.date).length + studiesState.tasks.filter((t) => !t.done && t.date).length + reviewEntries((r) => !r.done).length;

  $$("[data-count-bucket]").forEach((badge) => {
    const bName = badge.dataset.countBucket;
    let count = 0;
    if (bName === "Feito!") {
      count = tasks.filter((t) => t.done || t.bucket === "Feito!").length;
    } else {
      count = tasks.filter((t) => !t.done && t.bucket === bName).length;
    }
    badge.textContent = count;
    badge.setAttribute("data-empty", count === 0 ? "true" : "false");
  });
}

function displayMeta(task) {
  const details = [];
  if (task.bucket && task.bucket !== "Feito!") details.push(task.bucket);
  if (task.date) {
    const due = formatDate(task.date);
    if (due && !details.includes(due)) details.push(due);
  }
  if (formatRepeat(task.repeat)) details.push(formatRepeat(task.repeat));
  return details.join(" Â· ");
}

function studiesForView() {
  const now = today();
  const endOfWeek = inDays(6);
  if (currentView === "today") {
    return studiesState.tasks
      .filter((t) => !t.done && t.date === now)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }
  if (currentView === "all") {
    return studiesState.tasks
      .slice()
      .sort((a, b) => (Number(a.done) - Number(b.done)) || ((a.createdAt || 0) - (b.createdAt || 0)));
  }
  if (currentView === "week") {
    return studiesState.tasks
      .filter((t) => !t.done && t.date && t.date >= now && t.date <= endOfWeek)
      .sort((a, b) => a.date.localeCompare(b.date) || ((a.createdAt || 0) - (b.createdAt || 0)));
  }
  return studiesState.tasks.filter((t) => t.date === calSelectedDate);
}

function studiesBlockTitle() {
  if (currentView === "today") return "Estudos de hoje";
  if (currentView === "all") return "Estudos — visão geral";
  if (currentView === "week") return "Estudos da semana";
  return "Estudos do dia";
}

function renderStudiesList(container) {
  if (!container) return;
  const studies = studiesForView();
  if (!studies.length) return;

  const section = document.createElement("div");
  section.className = "day-studies-block";
  const head = document.createElement("div");
  head.className = "day-studies-head";
  head.innerHTML = `<span class="studies-r sm">r</span> <strong>${studiesBlockTitle()}</strong>`;
  section.appendChild(head);

  const tagIndex = editalTagIndex();
  studies.forEach((t) => {
    const item = document.createElement("div");
    item.className = "task-item study-task" + (t.done ? " done" : "");

    const top = document.createElement("div");
    top.className = "study-task-top";
    const check = document.createElement("button");
    check.className = "check-button";
    check.innerHTML = t.done ? "✓" : "";
    check.setAttribute("aria-label", "Concluir tarefa de estudo");
    check.addEventListener("click", () => onStudyTaskCheck(t));
    const titleWrap = document.createElement("div");
    titleWrap.className = "study-task-title-wrap";
    const title = document.createElement("h4");
    title.className = "task-name";
    title.textContent = t.title;
    titleWrap.appendChild(title);
    if (t.subject) {
      const subB = document.createElement("span");
      subB.className = "study-subject-badge";
      subB.textContent = "r " + studiesSubjectName(t.subject);
      titleWrap.appendChild(subB);
    }
    titleWrap.insertAdjacentHTML("beforeend", editalTagsHtml(tagIndex, t.title) + studyAccuracyChip(t));
    const more = document.createElement("button");
    more.className = "more-button";
    more.textContent = "⋯";
    more.addEventListener("click", () => openStudiesModal(t));
    top.appendChild(check);
    top.appendChild(titleWrap);
    top.appendChild(more);
    item.appendChild(top);
    item.insertAdjacentHTML("beforeend", studyTrailHtml(studyTrail(t, studyTaskReviewTopic(t))));

    const stagesWrap = document.createElement("div");
    stagesWrap.className = "study-stages-view";
    STUDY_STAGE_KEYS.forEach((k) => {
      const items = t.stages[k] || [];
      if (!items.length) return;
      const block = document.createElement("div");
      block.className = "study-stage-view-block";
      const headLbl = document.createElement("div");
      headLbl.className = "study-stage-view-head";
      headLbl.innerHTML = `<span class="study-stage-view-label">${studyStageIcon(k)} ${studyStageTitle(k)} <small>(${studyStageProgress(t, k)})</small></span>`;
      block.appendChild(headLbl);
      items.forEach((it) => {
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
        txt.textContent = it.text;
        txt.classList.toggle("struck", it.done);
        row.appendChild(cb);
        row.appendChild(txt);
        block.appendChild(row);
      });
      stagesWrap.appendChild(block);
    });
    item.appendChild(stagesWrap);
    section.appendChild(item);
  });

  container.appendChild(section);
}

// Revisões espaçadas no planejamento: entram sozinhas em Hoje, Meu painel,
// Esta semana e no dia do Calendário, sem precisar abrir Estudos.
function reviewEntries(filter) {
  const out = [];
  studiesState.reviewTopics.forEach((topic) => topic.reviews.forEach((review, stageIndex) => {
    if (review.dueDate && filter(review)) out.push({ topic, review, stageIndex });
  }));
  return out.sort((a, b) => (Number(a.review.done) - Number(b.review.done)) || a.review.dueDate.localeCompare(b.review.dueDate));
}

function reviewDoneOn(review, iso) {
  return Boolean(review.done && review.completedAt) && toIsoDate(new Date(review.completedAt)) === iso;
}

// Hoje carrega as atrasadas junto (e as feitas hoje, marcadas, para o dia não
// "perder" o que já foi revisado).
function reviewsForDay(iso) {
  const now = today();
  if (iso !== now) return reviewEntries((r) => r.dueDate === iso);
  return reviewEntries((r) => (!r.done && r.dueDate <= now) || reviewDoneOn(r, now));
}

function reviewsForView() {
  if (currentView === "today" || currentView === "all") return reviewsForDay(today());
  if (currentView === "calendar") return reviewsForDay(calSelectedDate);
  if (currentView === "week") {
    const end = inDays(6);
    return reviewEntries((r) => !r.done && r.dueDate <= end);
  }
  return [];
}

function reviewDueLabel(review) {
  const now = today();
  if (review.done) return "revisada";
  if (review.dueDate < now) return "atrasada desde " + formatDate(review.dueDate);
  if (review.dueDate === now) return "hoje";
  return formatDate(review.dueDate);
}

function renderReviewsList(container) {
  const entries = reviewsForView();
  if (!container || !entries.length) return;
  const section = document.createElement("div");
  section.className = "day-studies-block day-reviews-block";
  const head = document.createElement("div");
  head.className = "day-studies-head";
  const title = currentView === "week" ? "Revisões da semana"
    : currentView === "calendar" && calSelectedDate !== today() ? "Revisões do dia" : "Revisões de hoje";
  head.innerHTML = `<span aria-hidden="true">🔁</span> <strong>${title}</strong>`;
  const allBtn = document.createElement("button");
  allBtn.type = "button";
  allBtn.className = "day-reviews-link";
  allBtn.textContent = "Ver todas";
  allBtn.addEventListener("click", () => openDeepLink("revisoes"));
  head.appendChild(allBtn);
  section.appendChild(head);

  entries.forEach(({ topic, review, stageIndex }) => {
    const item = document.createElement("div");
    item.className = "task-item review-plan-item" + (review.done ? " done" : "") + (!review.done && review.dueDate < today() ? " is-overdue" : "");
    const check = document.createElement("button");
    check.type = "button";
    check.className = "check-button";
    check.setAttribute("aria-label", review.done ? "Reabrir revisão" : "Concluir revisão");
    check.addEventListener("click", () => {
      if (!review.done) { openCompleteReviewModal(topic.id, stageIndex); return; }
      review.done = false;
      review.completedAt = null;
      saveStudies();
      render();
    });
    const main = document.createElement("div");
    main.className = "task-main";
    const name = document.createElement("h3");
    name.className = "task-name";
    name.textContent = topic.title;
    const meta = document.createElement("div");
    meta.className = "task-meta";
    meta.textContent = [topic.subject, `${review.stage} (${review.dayOffset}d)`, reviewDueLabel(review)].filter(Boolean).join(" · ");
    main.appendChild(name);
    main.appendChild(meta);
    item.appendChild(check);
    item.appendChild(main);
    section.appendChild(item);
  });

  container.appendChild(section);
}

function renderCalendar() {
  const monthLabel = $("#calendarMonthLabel");
  const grid = $("#calendarGrid");
  if (!monthLabel || !grid) return;

  const year = calCurrentDate.getFullYear();
  const month = calCurrentDate.getMonth();

  const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(calCurrentDate);
  monthLabel.textContent = monthName.charAt(0).toUpperCase() + monthName.slice(1);

  grid.innerHTML = "";

  const firstDay = new Date(year, month, 1).getDay();
  const totalDays = new Date(year, month + 1, 0).getDate();
  const prevMonthTotalDays = new Date(year, month, 0).getDate();

  for (let i = firstDay - 1; i >= 0; i--) {
    const dayNum = prevMonthTotalDays - i;
    const prevDate = new Date(year, month - 1, dayNum);
    const iso = toIsoDate(prevDate);
    grid.appendChild(createDayCell(dayNum, iso, true));
  }

  for (let d = 1; d <= totalDays; d++) {
    const currDate = new Date(year, month, d);
    const iso = toIsoDate(currDate);
    grid.appendChild(createDayCell(d, iso, false));
  }

  const currentTotalCells = firstDay + totalDays;
  const targetTotalCells = currentTotalCells > 35 ? 42 : 35;
  const remainingDays = targetTotalCells - currentTotalCells;
  for (let n = 1; n <= remainingDays; n++) {
    const nextDate = new Date(year, month + 1, n);
    const iso = toIsoDate(nextDate);
    grid.appendChild(createDayCell(n, iso, true));
  }
  renderGoogleCalendarBar();
}

function createDayCell(dayNum, isoString, isOtherMonth) {
  const cell = document.createElement("div");
  cell.className = "cal-day-cell";
  if (isOtherMonth) cell.classList.add("other-month");
  if (isoString === today()) cell.classList.add("is-today");
  if (isoString === calSelectedDate) cell.classList.add("is-selected");

  const pendingTasksOnDay = tasks.filter((t) => !t.done && t.date === isoString);
  const doneTasksOnDay = tasks.filter((t) => t.done && t.date === isoString);
  const studyTasksOnDay = studiesState.tasks.filter((t) => t.date === isoString);
  const pendingStudyOnDay = studyTasksOnDay.filter((t) => !t.done).length;
  const doneStudyOnDay = studyTasksOnDay.filter((t) => t.done).length;

  let tasksMarkup = "";
  const googleEventsOnDay = gcalEventsOn(isoString).length;
  if (pendingTasksOnDay.length > 0) {
    tasksMarkup = `<span class="cal-tasks-count">${pendingTasksOnDay.length}</span>`;
  } else if (doneTasksOnDay.length > 0) {
    tasksMarkup = `<span class="cal-tasks-dot" style="background: #5eb385;" title="Concluídas"></span>`;
  }
  if (pendingStudyOnDay > 0) {
    tasksMarkup += `<span class="cal-studies-count" title="Tarefas de estudo pendentes">r ${pendingStudyOnDay}</span>`;
  } else if (doneStudyOnDay > 0) {
    tasksMarkup += `<span class="cal-studies-dot study" title="Estudos concluídos"></span>`;
  }
  const reviewsOnDay = reviewEntries((r) => r.dueDate === isoString);
  const pendingReviewsOnDay = reviewsOnDay.filter((e) => !e.review.done).length;
  if (pendingReviewsOnDay > 0) {
    tasksMarkup += `<span class="cal-reviews-count${isoString < today() ? " overdue" : ""}" title="Revisões pendentes">🔁 ${pendingReviewsOnDay}</span>`;
  } else if (reviewsOnDay.length > 0) {
    tasksMarkup += `<span class="cal-reviews-dot" title="Revisões feitas"></span>`;
  }
  if (googleEventsOnDay > 0) {
    tasksMarkup += `<span class="cal-gcal-count" title="Eventos do Google Agenda">G ${googleEventsOnDay}</span>`;
  }

  cell.innerHTML = `
    <span class="cal-day-num">${dayNum}</span>
    <div class="cal-day-tasks">${tasksMarkup}</div>
  `;

  cell.addEventListener("click", () => {
    calSelectedDate = isoString;
    const parts = isoString.split("-").map(Number);
    if (parts[1] - 1 !== calCurrentDate.getMonth()) {
      calCurrentDate = new Date(parts[0], parts[1] - 1, 1);
    }
    render();
  });

  cell.addEventListener("dragover", (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    cell.classList.add("drag-over");
  });

  cell.addEventListener("dragleave", () => {
    cell.classList.remove("drag-over");
  });

  cell.addEventListener("drop", (event) => {
    event.preventDefault();
    cell.classList.remove("drag-over");
    const taskId = event.dataTransfer.getData("text/plain");
    if (taskId) {
      const task = tasks.find((t) => t.id === taskId);
      if (task) {
        task.date = isoString;
        save();
        calSelectedDate = isoString;
        render();
        showToast(`Tarefa agendada para ${formatDate(isoString)}`);
      }
    }
  });

  return cell;
}

