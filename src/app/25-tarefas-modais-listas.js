function openTaskModal(task, preset) {
  const isEditing = Boolean(task);
  $("#modalTitle").textContent = isEditing ? "Editar tarefa" : "Nova tarefa";
  $("#taskId").value = task?.id || "";
  $("#taskName").value = task?.title || "";
  
  let defaultDate = "";
  if (currentView === "calendar") {
    defaultDate = calSelectedDate;
  } else if (currentView === "today") {
    defaultDate = today();
  }
  
  if (preset && preset.date) defaultDate = preset.date;
  $("#taskDate").value = task?.date || defaultDate;
  $("#taskTime").value = task?.time || "";
  $("#taskPriority").value = task?.priority || "medium";
  $("#taskReminder").value = task?.reminder || "none";

  let defaultBucket = "Hoje";
  if (currentView === "week") {
    defaultBucket = "Esta Semana";
  } else if (currentView === "calendar") {
    defaultBucket = "";
  }

$("#taskBucket").value = task?.bucket || defaultBucket;
  const bucketEl = $("#taskBucket");
  bucketEl.onchange = () => { if (bucketEl.value === "Amanhã") $("#taskDate").value = inDays(1); };
  $("#taskNotes").value = task?.notes || "";
  $("#taskRepeat").value = task?.repeat || "none";
  draftSteps = task ? structuredClone(task.steps) : [];
  renderStepEditor();
  resetTaskSlotPicker(task, preset);
  $("#deleteTaskBtn").classList.toggle("hidden", !isEditing);
  $("#modalBackdrop").classList.remove("hidden");
  setTimeout(() => $("#taskName").focus(), 50);
}

function closeTaskModal() {
  $("#modalBackdrop").classList.add("hidden");
  $("#taskForm").reset();
  draftSteps = [];
}

function addStep() {
  const input = $("#newStepInput");
  const title = input.value.trim();
  if (!title) return input.focus();
  draftSteps.push({ id: makeId(), title, done: false, group: "" });
  input.value = "";
  renderStepEditor();
  input.focus();
}

function submitTask(event) {
  event.preventDefault();
  const id = $("#taskId").value;
  const data = {
    title: $("#taskName").value.trim(),
    date: $("#taskDate").value,
    time: $("#taskTime").value,
    priority: $("#taskPriority").value,
    reminder: $("#taskReminder").value,
    bucket: $("#taskBucket").value.trim() || "Caixa de entrada",
    notes: $("#taskNotes").value.trim(),
    repeat: $("#taskRepeat").value,
    slot: taskSlotValue(),
    steps: draftSteps.map((step) => ({ ...step, title: step.title.trim() })).filter((step) => step.title)
  };
  if (!data.title) return;
  if (data.bucket === "Amanhã" && !data.date) data.date = inDays(1);
  const oldTask = id ? tasks.find((task) => task.id === id) : null;
  if (oldTask) {
    Object.assign(oldTask, data);
  } else if (id) {
    // A tarefa foi excluída em outro aparelho com a janela aberta: o que a
    // pessoa acabou de salvar não se perde (antes dava erro e a janela travava).
    tasks.unshift(normalizeTask({ id, ...data, done: false }));
  } else {
    tasks.unshift(normalizeTask({ id: makeId(), ...data, done: false }));
  }
  save();
  closeTaskModal();
  render();
}

function deleteTask() {
  const id = $("#taskId").value;
  if (!id) return;
  tasks = tasks.filter((task) => task.id !== id);
  save();
  closeTaskModal();
  render();
}

// "Baixar meus dados": um arquivo com todas as seções da conta. Usa a versão
// deste aparelho quando ela já está sincronizada (inclui o que ainda não
// subiu) e busca na nuvem as seções que o app não carrega, como a Saúde
// arquivada. As senhas vão como estão guardadas: cifradas, só abrem com a
// senha mestra.
async function exportAllData() {
  const button = $("#exportBtn");
  if (button) button.disabled = true;
  try {
    const sections = {};
    for (const { id, label } of BACKUP_SECTIONS) {
      let data = SYNCED_DOC_IDS.includes(id) && docHydrated(id) ? localDocData(id) : null;
      if (data == null) data = await fsPull(id).catch(() => null);
      if (data == null && SYNCED_DOC_IDS.includes(id)) data = localDocData(id);
      if (data != null) sections[id] = { label, data };
    }
    const file = {
      app: "Ritmo",
      version: 4,
      exportedAt: new Date().toISOString(),
      note: "Seção 7 (Senhas): conteúdo cifrado; só abre com a senha mestra.",
      sections
    };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
    link.download = "ritmo-meus-dados-" + today() + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    showToast(Object.keys(sections).length + " seções salvas no arquivo");
    return file;
  } finally {
    if (button) button.disabled = false;
  }
}

let toastTimeout;
function showToast(message) {
  const toast = $("#toastNotification");
  if (!toast) return;
  toast.innerHTML = `<span>✅</span> <span>${escapeHtml(message)}</span>`;
  toast.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toast.classList.remove("show");
  }, 2400);
}

function moveTaskToBucket(taskId, targetBucket) {
  const task = tasks.find((item) => item.id === taskId);
  if (!task) return;
  
  const wasDone = task.done;
  if (targetBucket === "Feito!") {
    task.done = true;
    task.lastBucket = task.bucket !== "Feito!" ? task.bucket : (task.lastBucket || "Hoje");
    task.bucket = "Feito!";
  } else {
    task.done = false;
    task.bucket = targetBucket;
  }

  showToast(`Tarefa movida para "${targetBucket}"`);
  if (!wasDone && task.done) onTaskCompleted(task);
  save();
  render();
}

let listDragTaskId = null;

function reorderTaskInList(draggedId, targetId, after) {
  const d = tasks.find((x) => x.id === draggedId);
  const t = tasks.find((x) => x.id === targetId);
  if (!d || !t || d.id === t.id) return;
  // Na tela Hoje em blocos a ordem é a da rotina, sem mexer na lista da tarefa.
  if (routineUsesLayout()) {
    reorderRoutineTask(draggedId, targetId, after);
    return;
  }

  const targetDone = Boolean(t.done);
  const bucket = t.bucket === "Feito!" ? t.bucket : t.bucket;
  const wasDone = Boolean(d.done);
  d.bucket = bucket;
  d.done = t.done;
  if (bucket === "Feito!") d.done = true;
  if (!wasDone && d.done) onTaskCompleted(d);
  if (d.done) d.lastBucket = d.lastBucket || d.bucket;
  else d.lastBucket = "";

  const scope = tasks.filter((x) => x.bucket === bucket && Boolean(x.done) === targetDone);
  scope.sort((a, b) => (Number.isFinite(a.order) ? a.order : Infinity) - (Number.isFinite(b.order) ? b.order : Infinity));
  const idx = scope.findIndex((x) => x.id === draggedId);
  if (idx >= 0) scope.splice(idx, 1);
  const tIdx = scope.findIndex((x) => x.id === targetId);
  if (tIdx < 0) return;
  scope.splice(tIdx + (after ? 1 : 0), 0, d);
  scope.forEach((x, i) => { x.order = i + 1; });

  save();
  render();
}

function setupSidebarDropTargets() {
  $$(".nav-item").forEach((button) => {
    const view = button.dataset.view;
    let targetBucketName = null;
    if (view === "today") targetBucketName = "Hoje";
    else if (view === "week") targetBucketName = "Esta Semana";

    if (!targetBucketName) return;

    button.addEventListener("dragover", (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      button.classList.add("drag-over");
    });

    button.addEventListener("dragleave", (event) => {
      if (!button.contains(event.relatedTarget)) {
        button.classList.remove("drag-over");
      }
    });

    button.addEventListener("drop", (event) => {
      event.preventDefault();
      button.classList.remove("drag-over");
      const taskId = event.dataTransfer.getData("text/plain");
      if (taskId) {
        moveTaskToBucket(taskId, targetBucketName);
      }
    });
  });
}

let touchDragTaskId = null;
let touchGhostEl = null;
let currentTouchTargetBtn = null;
let currentTouchTargetItem = null;
let currentTouchZone = null; // bloco da rotina (tela Hoje) sob o dedo

function setupTouchDrag(item, task) {
  let startX = 0, startY = 0, isDragging = false;

  item.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    startX = touch.clientX;
    startY = touch.clientY;
    isDragging = false;
  }, { passive: true });

  item.addEventListener("touchmove", (event) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;

    if (!isDragging && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
      isDragging = true;
      touchDragTaskId = task.id;
      item.classList.add("dragging");

      touchGhostEl = document.createElement("div");
      touchGhostEl.className = "touch-drag-ghost";
      touchGhostEl.textContent = task.title;
      document.body.appendChild(touchGhostEl);
    }

    if (isDragging && touchGhostEl) {
      touchGhostEl.style.left = touch.clientX + "px";
      touchGhostEl.style.top = touch.clientY + "px";

      const elemBelow = document.elementFromPoint(touch.clientX, touch.clientY);
      const navBtn = elemBelow?.closest(".nav-item");

      if (currentTouchTargetBtn && currentTouchTargetBtn !== navBtn) {
        currentTouchTargetBtn.classList.remove("drag-over");
      }

      if (navBtn && (navBtn.dataset.view === "today" || navBtn.dataset.view === "week" || navBtn.dataset.bucket)) {
        navBtn.classList.add("drag-over");
        currentTouchTargetBtn = navBtn;
      } else {
        currentTouchTargetBtn = null;
      }

      const taskItem = elemBelow?.closest(".task-item");
      if (taskItem && taskItem.dataset.taskid && taskItem.dataset.taskid !== touchDragTaskId) {
        $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
        currentTouchTargetItem = taskItem;
        const rect = taskItem.getBoundingClientRect();
        const after = touch.clientY - rect.top > rect.height / 2;
        taskItem.classList.toggle("drop-after", after);
        taskItem.classList.toggle("drop-before", !after);
      } else if (taskItem && taskItem.dataset.taskid === touchDragTaskId) {
        currentTouchTargetItem = null;
        $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
      }

      currentTouchZone = !taskItem && routineUsesLayout() ? routineDropZone(elemBelow) : null;
      $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
      if (currentTouchZone) {
        currentTouchTargetItem = null;
        $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
        currentTouchZone.el.classList.add("rt-drop-zone");
      }
    }
  }, { passive: true });

  item.addEventListener("touchend", () => {
    if (isDragging) {
      item.classList.remove("dragging");
      if (touchGhostEl) {
        touchGhostEl.remove();
        touchGhostEl = null;
      }
      if (currentTouchTargetItem && touchDragTaskId) {
        const after = currentTouchTargetItem.classList.contains("drop-after");
        reorderTaskInList(touchDragTaskId, currentTouchTargetItem.dataset.taskid, after);
      } else if (currentTouchZone && touchDragTaskId) {
        reorderRoutineTask(touchDragTaskId, null, false, currentTouchZone.slot);
      }
      $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
      $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
      currentTouchTargetItem = null;
      currentTouchZone = null;
      if (currentTouchTargetBtn) {
        currentTouchTargetBtn.classList.remove("drag-over");
        const view = currentTouchTargetBtn.dataset.view;
        let targetBucketName = null;
        if (view === "today") targetBucketName = "Hoje";
        else if (view === "week") targetBucketName = "Esta Semana";

        if (targetBucketName && touchDragTaskId) {
          moveTaskToBucket(touchDragTaskId, targetBucketName);
        }
        currentTouchTargetBtn = null;
      }
      touchDragTaskId = null;
      isDragging = false;
    }
  });

  item.addEventListener("touchcancel", () => {
    if (isDragging) {
      item.classList.remove("dragging");
      if (touchGhostEl) touchGhostEl.remove();
      if (currentTouchTargetBtn) currentTouchTargetBtn.classList.remove("drag-over");
      $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
      touchDragTaskId = null;
      touchGhostEl = null;
      currentTouchTargetBtn = null;
      currentTouchTargetItem = null;
      currentTouchZone = null;
      $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
      isDragging = false;
    }
  });
}

function syncBucketsWithTasks() {
  const existingNames = new Set(userBuckets.map((b) => b.name));
  const ignored = new Set(["Hoje", "Esta Semana", "Caixa de entrada"]);
  let changed = false;
  tasks.forEach((t) => {
    if (t.bucket && !ignored.has(t.bucket) && !existingNames.has(t.bucket)) {
      const feitoIndex = userBuckets.findIndex((b) => b.name === "Feito!");
      if (feitoIndex !== -1) {
        userBuckets.splice(feitoIndex, 0, { name: t.bucket, icon: "📁" });
      } else {
        userBuckets.push({ name: t.bucket, icon: "📁" });
      }
      existingNames.add(t.bucket);
      changed = true;
    }
  });
  if (changed) saveBuckets();
}

function updateBucketOptions() {
  const datalist = $("#taskBucketOptions");
  if (!datalist) return;
  datalist.innerHTML = "";
  const allNames = ["Hoje", "Esta Semana", ...userBuckets.map((b) => b.name)];
  const unique = [...new Set(allNames)];
  unique.forEach((name) => {
    const opt = document.createElement("option");
    opt.value = name;
    datalist.appendChild(opt);
  });
}

// A lista continua gravada na tarefa (campo oculto no modal, ainda usado para
// sugerir o bloco), mas não aparece mais para editar nem tem telas no menu.
function refreshListOptions() {
  updateBucketOptions();
}
