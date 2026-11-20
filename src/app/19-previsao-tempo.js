// ==================== Previsão do tempo ====================
const WEATHER_ENDPOINT = aiFunctionUrl("previsao-tempo");
const WEATHER_STORAGE_KEY = "ritmo-weather-location-v1";
let weatherLoading = false;
// A previsão exige login (a função confere o token). A cidade salva é pedida
// logo na abertura, antes do login terminar — então guardamos o pedido e ele
// é feito assim que o usuário entra (completeUnlock).
let pendingWeatherPayload = null;
function flushPendingWeather() {
  if (!pendingWeatherPayload) return;
  const payload = pendingWeatherPayload;
  pendingWeatherPayload = null;
  loadWeather(payload);
}
let weatherData = null;

function weatherIcon(code, text = "") {
  const phrase = text.toLowerCase();
  if (phrase.includes("trovo") || phrase.includes("tempest")) return "⛈️";
  if (phrase.includes("neve") || phrase.includes("gelad")) return "❄️";
  if (phrase.includes("chuva") || phrase.includes("pancada")) return "🌧️";
  if (code >= 33 && code <= 44) return "🌙";
  if (code >= 1 && code <= 5) return "☀️";
  if (code >= 6 && code <= 11) return "🌤️";
  if (code >= 12 && code <= 18) return "🌧️";
  return "☁️";
}

function setWeatherStatus(message, isError = false) {
  const status = $("#weatherStatus");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function renderWeather(data) {
  weatherData = data;
  const current = data.current || {};
  const location = data.location || {};
  const currentBox = $("#weatherCurrent");
  const forecastBox = $("#weatherForecast");
  $("#weatherLocationLabel").textContent = [location.name, location.region].filter(Boolean).join(" · ") || "Localização atual";
  $("#weatherCurrentIcon").textContent = weatherIcon(current.icon, current.text);
  $("#weatherTemperature").textContent = current.temperature == null ? "--" : Math.round(current.temperature);
  $("#weatherCondition").textContent = current.text || "Condição indisponível";
  $("#weatherFeelsLike").textContent = current.feelsLike == null ? "--" : Math.round(current.feelsLike);
  $("#weatherHumidity").textContent = current.humidity == null ? "--" : current.humidity;
  $("#weatherRainProbability").textContent = current.rainProbability == null ? "--" : current.rainProbability;
  currentBox?.classList.remove("hidden");
  forecastBox.replaceChildren();
  (data.forecast || []).forEach((day, index) => {
    const card = document.createElement("div");
    card.className = "weather-day";
    // "AAAA-MM-DD" com new Date() vira meia-noite UTC, que no Brasil ainda é o
    // dia anterior: o dia da semana saía um dia atrasado.
    // A função do servidor manda "AAAA-MM-DDT12:00:00": só os 10 primeiros
    // caracteres são a data (com a hora, o dia virava 1 e todo card dizia "dom").
    const date = dateOfIsoSafe(String(day.date || "").slice(0, 10));
    const label = index === 0 ? "Hoje" : new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(date).replace(".", "");
    card.innerHTML = '<strong></strong><span class="weather-day-icon"></span><div class="weather-day-temp"><b></b> / <span></span>°</div><small class="weather-day-rain"></small>';
    card.querySelector("strong").textContent = label;
    card.querySelector(".weather-day-icon").textContent = weatherIcon(day.icon, day.text);
    card.querySelector(".weather-day-temp b").textContent = day.max == null ? "--" : Math.round(day.max) + "°";
    card.querySelector(".weather-day-temp span").textContent = day.min == null ? "--" : Math.round(day.min);
    card.querySelector(".weather-day-rain").textContent = day.rainProbability == null ? "" : "💧 " + day.rainProbability + "%";
    forecastBox.appendChild(card);
  });
  forecastBox.classList.toggle("hidden", !(data.forecast || []).length);
}

async function loadWeather(payload) {
  if (!authUser) { pendingWeatherPayload = payload; return; }
  if (weatherLoading) return;
  weatherLoading = true;
  const searchButton = $("#weatherSearchBtn");
  if (searchButton) searchButton.disabled = true;
  setWeatherStatus("Buscando previsão...");
  try {
    const response = await fetch(WEATHER_ENDPOINT, {
      method: "POST",
      headers: await aiRequestHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Não foi possível consultar o tempo.");
    renderWeather(data);
    setWeatherStatus("Atualizado agora.");
    if (payload.city) localStorage.setItem(WEATHER_STORAGE_KEY, JSON.stringify({ city: payload.city }));
  } catch (error) {
    console.error("Weather error:", error);
    setWeatherStatus(error.message || "Não foi possível carregar a previsão.", true);
  } finally {
    weatherLoading = false;
    if (searchButton) searchButton.disabled = false;
  }
}

function useWeatherLocation() {
  if (!navigator.geolocation) {
    setWeatherStatus("Seu navegador não permite obter a localização.", true);
    return;
  }
  setWeatherStatus("Obtendo sua localização...");
  navigator.geolocation.getCurrentPosition(
    (position) => loadWeather({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
    () => setWeatherStatus("Não foi possível obter sua localização. Digite uma cidade.", true),
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
  );
}

function initWeatherEvents() {
  const input = $("#weatherCityInput");
  $("#weatherSearchBtn")?.addEventListener("click", () => {
    const city = input?.value.trim();
    if (!city) return setWeatherStatus("Digite uma cidade para buscar.", true);
    loadWeather({ city });
  });
  input?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") $("#weatherSearchBtn")?.click();
  });
  $("#weatherLocationBtn")?.addEventListener("click", useWeatherLocation);
  try {
    const saved = JSON.parse(localStorage.getItem(WEATHER_STORAGE_KEY) || "null");
    if (saved?.city && input) {
      input.value = saved.city;
      loadWeather({ city: saved.city });
    }
  } catch {}
}

function render() {
  if (!passwordReady) return;
  updateLabels();
  updateProgress();

  const financeSection = $("#financeSection");
  if (financeSection) {
    financeSection.classList.toggle("hidden", currentView !== "finance");
  }
  const studiesSection = $("#studiesSection");
  if (studiesSection) {
    studiesSection.classList.toggle("hidden", currentView !== "studies");
  }
  $("#beautySection")?.classList.toggle("hidden", currentView !== "beauty");
  $("#vaultSection")?.classList.toggle("hidden", currentView !== "vault");

  // Saiu da tela de senhas: nada decifrado fica visível na tela.
  if (currentView !== "vault") { vaultRevealed = new Set(); closeVaultItemModal(); }

  const weatherCard = $("#weatherCard");
  if (weatherCard) {
    weatherCard.classList.toggle("hidden", currentView !== "today");
  }
  renderYourDay();
  const inModule = currentView === "finance" || currentView === "studies" || currentView === "beauty" || currentView === "vault";
  const focusCard = $(".focus-card");
  const quickAdd = $(".quick-add");
  const taskArea = $(".task-area");
  const newTaskTrigger = $(".new-task-trigger");
  if (focusCard) focusCard.classList.toggle("hidden", inModule);
  if (quickAdd) quickAdd.classList.toggle("hidden", inModule);
  if (taskArea) taskArea.classList.toggle("hidden", inModule);
  if (newTaskTrigger) newTaskTrigger.classList.toggle("hidden", inModule);
  document.body.classList.toggle("finance-body", currentView === "finance");
  document.body.classList.toggle("studies-body", currentView === "studies");
  document.body.classList.toggle("beauty-body", currentView === "beauty");
  updateBeautyNavCount();
  updateNavActive();
  renderWeeklyBanner();
  updateCloseDayButton();
  if (currentView === "beauty") {
    renderBeauty();
    return;
  }
  if (currentView === "vault") {
    renderVault();
    return;
  }

  if (currentView === "finance") {
    renderFinance();
    return;
  }
  if (currentView === "studies") {
    renderStudies();
    return;
  }

  const calSection = $("#calendarSection");
  if (calSection) {
    calSection.classList.toggle("hidden", currentView !== "calendar");
    if (currentView === "calendar") {
      renderCalendar();
    }
  }

const list = viewTasks();
  const container = $("#taskList");
  container.innerHTML = "";
  renderOverdueTasks(container);
  const hasOverdue = Boolean(container.firstChild);
  if (routineUsesLayout()) {
    $("#emptyState").classList.add("hidden");
    renderRoutineToday(container);
    updateNavActive();
    $$(".filter").forEach((button) => button.classList.toggle("active", button.dataset.filter === currentFilter));
    return;
  }
  if (weekPlanUsesLayout()) {
    $("#emptyState").classList.add("hidden");
    renderWeekPlan(container);
    updateNavActive();
    $$(".filter").forEach((button) => button.classList.toggle("active", button.dataset.filter === currentFilter));
    return;
  }
  const hasStudies = ["today", "all", "week", "calendar"].includes(currentView) && (studiesForView().length > 0 || reviewsForView().length > 0 || (currentView === "today" && Boolean(scheduleTodayState())));
  $("#emptyState").classList.toggle("hidden", list.length > 0 || hasStudies || hasOverdue);

  list.forEach((task) => container.append(buildTaskNode(task)));

  if (currentView === "today" || currentView === "all" || currentView === "week" || currentView === "calendar") {
    const inSchedule = currentView === "today" ? scheduleTodayTaskIds() : null;
    if (inSchedule) container.insertAdjacentHTML("beforeend", scheduleRoutineHtml());
    renderStudiesList(container, { skip: inSchedule });
    renderReviewsList(container);
  }

  updateNavActive();
  $$(".filter").forEach((button) => button.classList.toggle("active", button.dataset.filter === currentFilter));
}

// Etapas marcáveis direto no cartão, sem abrir a tarefa. O botão "x/y etapas"
// recolhe a lista (vale até recarregar o app).
const collapsedTaskSteps = new Set();

function buildTaskStepsList(task) {
  const list = document.createElement("ul");
  list.className = "task-steps";
  task.steps.forEach((step, index) => {
    const li = document.createElement("li");
    li.innerHTML = `<label class="${step.done ? "done" : ""}"><input type="checkbox" ${step.done ? "checked" : ""}><span></span></label>`;
    li.querySelector("span").textContent = step.title;
    li.querySelector("input").addEventListener("change", (event) => toggleTaskStep(task.id, index, event.target.checked));
    list.appendChild(li);
  });
  return list;
}

function toggleTaskStep(taskId, index, done) {
  const task = tasks.find((item) => item.id === taskId);
  if (!task || !task.steps[index]) return;
  task.steps[index].done = done;
  save();
  render();
}

// Cartão de uma tarefa (lista comum e blocos da tela Hoje).
function buildTaskNode(task) {
  const node = $("#taskTemplate").content.cloneNode(true);
  const item = node.querySelector(".task-item");
  item.dataset.taskid = task.id;
  item.classList.toggle("done", task.done);
  const check = node.querySelector(".check-button");
  check.setAttribute("aria-label", task.done ? "Reabrir tarefa" : "Concluir tarefa");
  check.addEventListener("click", () => toggleTask(task.id));
  node.querySelector(".task-name").textContent = task.title;

  const badge = node.querySelector(".priority-badge");
  if (task.priority !== "medium") {
    badge.textContent = task.priority === "high" ? "alta" : "baixa";
    badge.classList.add(task.priority);
  } else {
    badge.remove();
  }

  const meta = node.querySelector(".task-meta");
  meta.textContent = displayMeta(task);
  if (!meta.textContent) meta.remove();
  const checklist = node.querySelector(".task-checklist");
  if (task.steps.length) {
    const completed = task.steps.filter((step) => step.done).length;
    const open = !task.done && !collapsedTaskSteps.has(task.id);
    checklist.textContent = completed + "/" + task.steps.length + " etapas " + (open ? "▴" : "▾");
    checklist.setAttribute("aria-expanded", String(open));
    checklist.addEventListener("click", () => {
      if (collapsedTaskSteps.has(task.id)) collapsedTaskSteps.delete(task.id); else collapsedTaskSteps.add(task.id);
      render();
    });
    if (open) checklist.after(buildTaskStepsList(task));
  } else {
    checklist.remove();
  }
  node.querySelector(".more-button").addEventListener("click", () => openTaskModal(task));

  item.addEventListener("dragstart", (event) => {
    listDragTaskId = task.id;
    item.classList.add("dragging");
    event.dataTransfer.setData("text/plain", task.id);
    event.dataTransfer.effectAllowed = "move";
  });

  item.addEventListener("dragover", (event) => {
    if (task.id === listDragTaskId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const rect = item.getBoundingClientRect();
    const after = event.clientY - rect.top > rect.height / 2;
    $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
    item.classList.toggle("drop-after", after);
    item.classList.toggle("drop-before", !after);
  });

  item.addEventListener("drop", (event) => {
    event.preventDefault();
    $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
    const draggedId = listDragTaskId || event.dataTransfer.getData("text/plain");
    if (!draggedId || draggedId === task.id) return;
    const rect = item.getBoundingClientRect();
    const after = event.clientY - rect.top > rect.height / 2;
    reorderTaskInList(draggedId, task.id, after);
  });

  item.addEventListener("dragend", () => {
    listDragTaskId = null;
    item.classList.remove("dragging");
    $$(".nav-item").forEach((btn) => btn.classList.remove("drag-over"));
    $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
  });

  setupTouchDrag(item, task);

  return node;
}

// Chamado também no começo de render(): as telas de módulo (Finanças, Estudos,
// Beleza) saem de render() antes do fim, e o menu continuava marcando a tela
// anterior.
function updateNavActive() {
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === currentView));
}

function toggleTask(id) {
  const task = tasks.find((item) => item.id === id);
  if (!task) return;
  if (task.done) {
    task.done = false;
    task.bucket = task.lastBucket || "Hoje";
    task.lastBucket = "";
    undoNextRecurrence(task);
  } else {
    task.done = true;
    task.lastBucket = task.bucket;
    task.bucket = "Feito!";
    onTaskCompleted(task);
  }
  save();
  render();
}

function addQuickTask() {
  const input = $("#quickTaskInput");
  const title = input.value.trim();
  if (!title) return input.focus();
  let targetBucket = "Hoje";
  let targetDate = "";
  if (currentView === "week") {
    targetBucket = "Esta Semana";
  } else if (currentView === "calendar") {
    targetBucket = "";
    targetDate = calSelectedDate;
  }
  if (targetBucket === "Amanhã") targetDate = inDays(1);
  tasks.unshift(normalizeTask({ id: makeId(), title, date: targetDate, bucket: targetBucket, priority: "medium", repeat: "none", done: false }));
  input.value = "";
  save();
  render();
}

function renderStepEditor() {
  const container = $("#taskStepsEditor");
  container.innerHTML = "";
  draftSteps.forEach((step, index) => {
    const row = document.createElement("div");
    row.className = "step-row";
    const group = step.group ? '<span class="step-group">' + escapeHtml(step.group) + "</span>" : "";
    row.innerHTML = '<label><input type="checkbox" ' + (step.done ? "checked" : "") + ' aria-label="Concluir etapa"><input class="step-title-input" value="' + escapeHtml(step.title) + '" maxlength="120" aria-label="Nome da etapa"></label>' + group + '<button type="button" class="remove-step" aria-label="Remover etapa">✕</button>';
    row.querySelector('input[type="checkbox"]').addEventListener("change", (event) => { draftSteps[index].done = event.target.checked; updateStepProgress(); });
    row.querySelector(".step-title-input").addEventListener("input", (event) => { draftSteps[index].title = event.target.value; });
    row.querySelector(".remove-step").addEventListener("click", () => { draftSteps.splice(index, 1); renderStepEditor(); });
    container.append(row);
  });
  updateStepProgress();
}

function updateStepProgress() {
  const done = draftSteps.filter((step) => step.done).length;
  $("#stepsProgress").textContent = draftSteps.length ? done + "/" + draftSteps.length : "";
}

// O apóstrofo também é trocado: alguns trechos montam atributos com aspas
// simples (value='...'), e um nome como "Sam's Club" cortava o campo no meio.
function escapeHtml(value) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

