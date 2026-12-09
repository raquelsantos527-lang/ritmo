// ===== Hoje em rotina =====
// A tela Hoje mostra o dia em três blocos (começo, meio e fim do dia). Nos
// dias úteis cada bloco tem horário; no fim de semana os mesmos blocos
// aparecem sem horário. Cada tarefa do dia entra num bloco; as livres ficam em
// "Para encaixar". O estudo fica num quadro à parte.
//
// Nome, ícone e horário dos blocos são da pessoa (botão "Ajustar blocos",
// guardado em userPreferences.routineBlocks). Não existe mais bloco fixo de
// Trabalho: o antigo "trabalho" (dez/2026) conta como o bloco do meio.
//
// A tarefa guarda o bloco em `slot`: "" = automático (pelo horário),
// "livre" = Para encaixar, ou o id do bloco escolhido.
const ROUTINE_DEFAULT_BLOCKS = [
  { id: "manha", name: "Começo do dia", short: "Começo", icon: "☀", start: "04:00", end: "09:00", beauty: "am" },
  { id: "tarde", name: "Meio do dia", short: "Meio", icon: "◐", start: "09:00", end: "18:00" },
  { id: "noite", name: "Fim do dia", short: "Fim", icon: "☾", start: "18:00", end: "22:30", beauty: "pm" }
];
// Fim de semana não tem horário definido: as faixas só servem para sugerir o
// bloco pelo horário da tarefa e não aparecem na tela.
const ROUTINE_WEEKEND_RANGES = { manha: ["00:00", "12:00"], tarde: ["12:00", "18:00"], noite: ["18:00", "24:00"] };
const REPEAT_ROUTINE_TEXT = { daily: "todos os dias", weekly: "toda semana", monthly: "todo mês" };

// O que a pessoa mudou em cada bloco (nome, ícone, início, fim), por id.
function normalizeRoutineBlocks(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = {};
  const hhmm = (v) => (/^\d{2}:\d{2}$/.test(String(v || "")) ? String(v) : "");
  ROUTINE_DEFAULT_BLOCKS.forEach((b) => {
    const r = src[b.id] && typeof src[b.id] === "object" ? src[b.id] : null;
    if (!r) return;
    const item = {};
    const name = String(r.name || "").trim().slice(0, 40);
    const short = String(r.short || "").trim().slice(0, 14);
    const icon = String(r.icon || "").trim().slice(0, 4);
    if (name) item.name = name;
    if (short) item.short = short;
    if (icon) item.icon = icon;
    if (hhmm(r.start)) item.start = hhmm(r.start);
    if (hhmm(r.end)) item.end = hhmm(r.end);
    if (Object.keys(item).length) out[b.id] = item;
  });
  return out;
}
function routineWeekdayBlocks() {
  const custom = normalizeRoutineBlocks(userPreferences && userPreferences.routineBlocks);
  return ROUTINE_DEFAULT_BLOCKS.map((b) => {
    const c = custom[b.id] || {};
    const block = { ...b, ...c };
    if (c.name && !c.short) block.short = c.name.split(/\s+/)[0];
    if (routineMinutes(block.end) <= routineMinutes(block.start)) { block.start = b.start; block.end = b.end; }
    return block;
  });
}

function routineIsWeekend(iso) {
  const day = dateOfIsoSafe(iso || today()).getDay();
  return day === 0 || day === 6;
}
function routineBlocksFor(iso) {
  const blocks = routineWeekdayBlocks();
  if (!routineIsWeekend(iso)) return blocks;
  return blocks.map((b) => ({ ...b, start: ROUTINE_WEEKEND_RANGES[b.id][0], end: ROUTINE_WEEKEND_RANGES[b.id][1], untimed: true }));
}
// O antigo bloco Trabalho virou o bloco do meio do dia.
function routineSlotId(slot) {
  return slot === "trabalho" ? "tarde" : slot;
}
function routineMinutes(hhmm) {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}
function routineBlockRange(block) {
  return block.untimed ? "sem horário" : `${block.start}–${block.end}`;
}

// Sugestão automática: horário dentro de um bloco → esse bloco; o resto fica
// livre.
function suggestTaskSlot({ time, date } = {}) {
  const iso = date || today();
  const blocks = routineBlocksFor(iso);
  if (/^\d{2}:\d{2}$/.test(time || "")) {
    const t = routineMinutes(time);
    const block = blocks.find((b) => t >= routineMinutes(b.start) && t < routineMinutes(b.end));
    if (block) return { id: block.id, why: "pelo horário " + time };
    return { id: "livre", why: `o horário ${time} fica fora dos blocos` };
  }
  return { id: "livre", why: "" };
}
// Bloco em que a tarefa aparece no dia `iso`. Um bloco desconhecido manda a
// tarefa para Para encaixar.
function resolveTaskSlot(task, iso) {
  const day = iso || task.date || today();
  if (task.slot === "livre") return "livre";
  const slot = routineSlotId(task.slot);
  if (slot) return routineBlocksFor(day).some((b) => b.id === slot) ? slot : "livre";
  return suggestTaskSlot({ time: task.time, date: day }).id;
}

function routineStartOfToday() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
// Concluída hoje e era do dia: continua no bloco, riscada.
function routineDoneToday(task) {
  if (!task.done || !(task.completedAt >= routineStartOfToday())) return false;
  return task.date === today() || task.lastBucket === "Hoje";
}
// Concluídas no fim; depois a ordem arrastada; o que nunca foi arrastado vai
// depois, pelo horário.
function routineTaskSort(a, b) {
  const pos = (t) => (Number.isFinite(t.routineOrder) ? t.routineOrder : Infinity);
  return Number(a.done) - Number(b.done) || (pos(a) - pos(b) || 0) || (a.time || "99:99").localeCompare(b.time || "99:99");
}

function routineUsesLayout() {
  return currentView === "today" && currentFilter === "all";
}

// Bloco da hora atual (ou o próximo). Só nos dias úteis, que têm horário.
function routineCurrentBlock(blocks) {
  if (blocks.some((b) => b.untimed)) return null;
  const now = new Date();
  const n = now.getHours() * 60 + now.getMinutes();
  const hit = blocks.find((b) => n >= routineMinutes(b.start) && n < routineMinutes(b.end));
  if (hit) return { id: hit.id, label: "agora" };
  const next = blocks.find((b) => routineMinutes(b.start) > n);
  return next ? { id: next.id, label: "a seguir" } : null;
}

function renderRoutineToday(container) {
  const iso = today();
  const blocks = routineBlocksFor(iso);
  const current = routineCurrentBlock(blocks);
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const dayTasks = tasks.filter((t) => isTodayTask(t) || routineDoneToday(t));
  const bySlot = new Map([["livre", []]].concat(blocks.map((b) => [b.id, []])));
  dayTasks.forEach((t) => bySlot.get(resolveTaskSlot(t, iso)).push(t));
  const beautyDone = beautyDoneIds(iso);

  const grid = document.createElement("div");
  grid.className = "rt-grid";
  const timeline = document.createElement("div");
  timeline.className = "rt-timeline";
  const side = document.createElement("div");
  side.className = "rt-side";
  grid.append(timeline, side);

  blocks.forEach((block) => {
    const blockTasks = bySlot.get(block.id).sort(routineTaskSort);
    const steps = block.beauty ? beautyStepsFor(block.beauty, new Date()) : [];
    const total = blockTasks.length + steps.length;
    const done = blockTasks.filter((t) => t.done).length + steps.filter((s) => beautyDone.includes(s.id)).length;
    const isNow = current && current.id === block.id;
    const past = !block.untimed && nowMin >= routineMinutes(block.end);

    const el = document.createElement("section");
    el.className = `rt-block rt-${block.id}${isNow ? " is-now" : ""}${past ? " is-past" : ""}`;
    el.dataset.block = block.id;
    el.innerHTML = `
      <div class="rt-when">${block.untimed ? "" : `${block.start}<small>${block.end}</small>`}</div>
      <div class="rt-card">
        <header class="rt-head">
          <span class="rt-dot" aria-hidden="true">${block.icon}</span>
          <div class="rt-title"><h3>${escapeHtml(block.name)}${isNow ? `<span class="rt-pill">${current.label}</span>` : ""}</h3>
            <small>${block.untimed ? "Fim de semana" : escapeHtml(routineBlockRange(block))}</small></div>
          <span class="rt-count">${done}/${total}</span>
        </header>
        <div class="rt-body"></div>
        <button type="button" class="rt-add" data-rt-add="${block.id}">+ Adicionar em ${escapeHtml(block.short)}</button>
      </div>`;
    const body = el.querySelector(".rt-body");

    if (block.beauty) {
      const perfume = routinePerfumeHtml(iso);
      if (perfume) body.insertAdjacentHTML("beforeend", perfume);
      if (steps.length) {
        body.insertAdjacentHTML("beforeend", `<ul class="rt-steps">${steps.map((s) => `
          <li draggable="true" data-rt-steprow="${escapeHtml(s.id)}"><label class="${beautyDone.includes(s.id) ? "done" : ""}"><input type="checkbox" data-rt-step="${escapeHtml(s.id)}" ${beautyDone.includes(s.id) ? "checked" : ""}> <span>${escapeHtml(s.name)}</span></label></li>`).join("")}</ul>`);
      }
    }
    // Tarefas marcadas neste bloco, na ordem combinada.
    blockTasks.map((task) => ({ task })).sort(routineMixedSort).forEach((e) => body.appendChild(buildTaskNode(e.task)));
    if (!total && !body.children.length) body.insertAdjacentHTML("beforeend", `<p class="rt-empty">Nada neste bloco hoje.</p>`);
    timeline.appendChild(el);
  });

  timeline.insertAdjacentHTML("beforeend", `<p class="rt-config"><button type="button" class="rt-mini" data-rt-config>⚙ Ajustar blocos do dia</button></p>`);
  side.appendChild(routineStudyPanel());
  side.appendChild(routineLoosePanel(bySlot.get("livre").sort(routineTaskSort), blocks));
  container.appendChild(grid);
}

// ---- Ajustar blocos: nome, ícone e horário (dias úteis) ----
function openRoutineBlocksDialog() {
  const blocks = routineWeekdayBlocks();
  const body = blocks.map((b, i) => `
    <fieldset class="rt-config-row">
      <legend>Bloco ${i + 1}</legend>
      ${appField("Nome", `<input name="name_${b.id}" maxlength="40" required value="${escapeHtml(b.name)}">`)}
      ${appField("Ícone", `<input name="icon_${b.id}" maxlength="4" value="${escapeHtml(b.icon)}">`)}
      ${appField("Começa", `<input type="time" name="start_${b.id}" required value="${escapeHtml(b.start)}">`)}
      ${appField("Termina", `<input type="time" name="end_${b.id}" required value="${escapeHtml(b.end)}">`)}
    </fieldset>`).join("") +
    `<p class="an-hint">Os horários valem para os dias úteis. No fim de semana os mesmos blocos aparecem sem horário.</p>`;
  appOpenDialog("Blocos do dia", body, (form) => {
    const next = {};
    for (const b of ROUTINE_DEFAULT_BLOCKS) {
      const start = appVal(form, "start_" + b.id), end = appVal(form, "end_" + b.id);
      if (routineMinutes(end) <= routineMinutes(start)) { showToast(`O bloco "${appVal(form, "name_" + b.id)}" precisa terminar depois de começar.`); return false; }
      next[b.id] = { name: appVal(form, "name_" + b.id), icon: appVal(form, "icon_" + b.id), start, end };
    }
    userPreferences.routineBlocks = normalizeRoutineBlocks(next);
    savePreferences();
    render();
    showToast("Blocos do dia atualizados");
    return true;
  }, { extra: `<button type="button" class="secondary-button" data-rt-config-reset>Voltar ao padrão</button>` });
}

// ---- Ordem dentro do bloco (Hoje e Próximos dias) ----
// Uma entrada é `{ task }`; a referência "t:id" serve para achá-la de novo
// depois de mudar o dia ou o bloco. A ordem fica em `routineOrder`.
function routineMixedSort(a, b) {
  const pos = (e) => (Number.isFinite(e.task.routineOrder) ? e.task.routineOrder : Infinity);
  return Number(a.task.done) - Number(b.task.done) || (pos(a) - pos(b) || 0) || (a.task.time || "99:99").localeCompare(b.task.time || "99:99");
}
// Tudo o que está no bloco `slot` do dia `iso`, na ordem da tela.
function routineEntriesIn(iso, slot) {
  const isToday = iso === today();
  return tasks.filter((t) => (isToday ? isTodayTask(t) || routineDoneToday(t) : weekPlanTaskDay(t) === iso) && resolveTaskSlot(t, iso) === slot)
    .map((task) => ({ task })).sort(routineMixedSort);
}
// Põe a tarefa `ref` antes/depois de `targetRef` (sem alvo: no fim das que
// faltam) e numera o bloco de novo.
function renumberRoutineEntries(iso, slot, ref, targetRef, after) {
  const all = routineEntriesIn(iso, slot);
  const dragged = all.find((e) => "t:" + e.task.id === ref);
  if (!dragged) return;
  const scope = all.filter((e) => e !== dragged);
  const target = targetRef ? scope.findIndex((e) => "t:" + e.task.id === targetRef) : -1;
  const at = target >= 0 ? target + (after ? 1 : 0) : scope.filter((e) => !e.task.done).length;
  scope.splice(at, 0, dragged);
  scope.forEach((e, i) => { e.task.routineOrder = i + 1; });
}

function routinePerfumeHtml(iso) {
  if (!beautyState.perfumes.length) return "";
  const worn = beautyState.perfumes.find((p) => p.wears.includes(iso));
  if (worn) return `<p class="rt-extra">🌸 Perfume de hoje: <b>${escapeHtml(worn.name)}</b></p>`;
  const suggestion = perfumeSuggestions();
  const pick = suggestion.list[0];
  if (!pick) return "";
  return `<p class="rt-extra">🌸 Perfume: <b>${escapeHtml(pick.name)}</b> · dia de ${escapeHtml(suggestion.band.label)}
    <button type="button" class="rt-mini" data-rt-perfume="${escapeHtml(pick.id)}">Usei hoje</button></p>`;
}

function routineStudyPanel() {
  const panel = document.createElement("section");
  panel.className = "rt-study";
  panel.setAttribute("aria-label", "Estudo de hoje");
  panel.innerHTML = `
    <header class="rt-head">
      <span class="rt-dot" aria-hidden="true">✎</span>
      <div class="rt-title"><h3>Estudo de hoje</h3><small>Blocos da sua biblioteca de estudos</small></div>
    </header>
    <div class="rt-study-body"></div>
    <footer class="rt-study-foot"><span></span><button type="button" class="rt-mini" data-rt-studies>Abrir Estudos ›</button></footer>`;
  const body = panel.querySelector(".rt-study-body");
  body.insertAdjacentHTML("beforeend", bibRoutineHtml());
  if (!body.children.length) body.innerHTML = `<p class="rt-empty">Nada de estudo marcado para hoje.</p>`;
  return panel;
}

function routineLoosePanel(list, blocks) {
  const panel = document.createElement("section");
  panel.className = "rt-loose";
  panel.innerHTML = `
    <header><h3>Para encaixar</h3><small>Tarefas livres, sem momento certo no dia. Um toque manda para um bloco.</small></header>
    <div class="rt-loose-list"></div>`;
  const box = panel.querySelector(".rt-loose-list");
  if (!list.length) box.innerHTML = `<p class="rt-empty">Tudo no seu lugar.</p>`;
  list.forEach((t) => {
    const row = document.createElement("div");
    row.className = "rt-loose-item";
    row.appendChild(buildTaskNode(t));
    if (!t.done) {
      row.insertAdjacentHTML("beforeend", `<div class="rt-chips">${blocks.map((b) =>
        `<button type="button" class="rt-${b.id}" data-rt-move="${escapeHtml(t.id)}" data-rt-to="${b.id}" aria-label="Mover para ${escapeHtml(b.name)}">${escapeHtml(b.short)}</button>`).join("")}</div>`);
    }
    box.appendChild(row);
  });
  return panel;
}

// ---- Arrastar para mudar a ordem ----
// Tarefa solta sobre outra tarefa: entra antes/depois dela (no bloco dela, se
// vier de outro). Solta no espaço vazio de um bloco (ou em Para encaixar): vai
// para o fim dele. A ordem fica em `routineOrder`, numerada de novo no bloco
// junto com o estudo marcado nele (ver renumberRoutineEntries).
function reorderRoutineTask(draggedId, targetId, after, toSlot) {
  const iso = today();
  const dragged = tasks.find((t) => t.id === draggedId);
  const target = targetId ? tasks.find((t) => t.id === targetId) : null;
  if (!dragged || (targetId && !target) || dragged === target) return;
  const slot = target ? resolveTaskSlot(target, iso) : toSlot;
  if (!slot) return;
  const moved = resolveTaskSlot(dragged, iso) !== slot;
  if (moved) dragged.slot = slot;
  renumberRoutineEntries(iso, slot, "t:" + draggedId, target ? "t:" + targetId : null, after);
  save();
  render();
  if (moved) {
    const block = routineBlocksFor(iso).find((b) => b.id === slot);
    showToast(`"${dragged.title}" foi para ${block ? block.name : "Para encaixar"}`);
  }
}

// Passos de beleza: só mudam de ordem dentro do mesmo período (manhã/noite);
// a ordem é a mesma da lista em Beleza.
function reorderRoutineStep(draggedId, targetId, after) {
  const dragged = beautyState.steps.find((s) => s.id === draggedId);
  const target = beautyState.steps.find((s) => s.id === targetId);
  if (!dragged || !target || dragged === target || dragged.period !== target.period) return;
  const rest = beautyState.steps.filter((s) => s !== dragged);
  rest.splice(rest.indexOf(target) + (after ? 1 : 0), 0, dragged);
  beautyState.steps = rest;
  saveBeauty();
  render();
}

// Área de soltar (bloco ou Para encaixar) sob um elemento, para a tarefa.
function routineDropZone(el) {
  const zone = el && el.closest && el.closest(".rt-block, .rt-loose");
  if (!zone) return null;
  return { el: zone, slot: zone.classList.contains("rt-loose") ? "livre" : zone.dataset.block };
}
function clearRoutineDropMarks() {
  $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
  $$("[data-rt-steprow].drop-before, [data-rt-steprow].drop-after").forEach((n) => n.classList.remove("drop-before", "drop-after"));
}
function markRoutineStepDrop(row, clientY) {
  clearRoutineDropMarks();
  const rect = row.getBoundingClientRect();
  const after = clientY - rect.top > rect.height / 2;
  row.classList.add(after ? "drop-after" : "drop-before");
  return after;
}
function routineStepRowUnder(el, draggedId) {
  const row = el && el.closest && el.closest("[data-rt-steprow]");
  if (!row || row.dataset.rtSteprow === draggedId) return null;
  const from = beautyState.steps.find((s) => s.id === draggedId);
  const to = beautyState.steps.find((s) => s.id === row.dataset.rtSteprow);
  return from && to && from.period === to.period ? row : null;
}

let routineStepDragId = null;

function initRoutineDrag(list) {
  // Tarefas: o soltar sobre outra tarefa é tratado em buildTaskNode; aqui só o
  // espaço vazio dos blocos.
  list.addEventListener("dragover", (event) => {
    if (!routineUsesLayout()) return;
    if (routineStepDragId) {
      const row = routineStepRowUnder(event.target, routineStepDragId);
      if (!row) return;
      event.preventDefault();
      markRoutineStepDrop(row, event.clientY);
      return;
    }
    if (!listDragTaskId) return;
    if (event.target.closest(".task-item")) {
      $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
      return;
    }
    const zone = routineDropZone(event.target);
    if (!zone) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    clearRoutineDropMarks();
    zone.el.classList.add("rt-drop-zone");
  });
  list.addEventListener("dragleave", (event) => {
    if (!list.contains(event.relatedTarget)) clearRoutineDropMarks();
  });
  list.addEventListener("drop", (event) => {
    if (!routineUsesLayout()) return;
    if (routineStepDragId) {
      const row = routineStepRowUnder(event.target, routineStepDragId);
      const after = row && row.classList.contains("drop-after");
      clearRoutineDropMarks();
      if (!row) return;
      event.preventDefault();
      reorderRoutineStep(routineStepDragId, row.dataset.rtSteprow, after);
      return;
    }
    if (event.target.closest(".task-item")) return;
    const zone = routineDropZone(event.target);
    clearRoutineDropMarks();
    const id = listDragTaskId || event.dataTransfer.getData("text/plain");
    if (!zone || !id) return;
    event.preventDefault();
    reorderRoutineTask(id, null, false, zone.slot);
  });

  // Passos de beleza: mouse (arrastar nativo) e toque.
  list.addEventListener("dragstart", (event) => {
    const row = event.target.closest && event.target.closest("[data-rt-steprow]");
    if (!row) return;
    routineStepDragId = row.dataset.rtSteprow;
    row.classList.add("dragging");
    event.dataTransfer.setData("application/x-ritmo-step", routineStepDragId);
    event.dataTransfer.effectAllowed = "move";
  });
  list.addEventListener("dragend", (event) => {
    const row = event.target.closest && event.target.closest("[data-rt-steprow]");
    if (row) row.classList.remove("dragging");
    routineStepDragId = null;
    clearRoutineDropMarks();
  });

  let touch = null;
  list.addEventListener("touchstart", (event) => {
    const row = event.touches.length === 1 && event.target.closest("[data-rt-steprow]");
    touch = row ? { row, id: row.dataset.rtSteprow, x: event.touches[0].clientX, y: event.touches[0].clientY, dragging: false, ghost: null, target: null } : null;
  }, { passive: true });
  list.addEventListener("touchmove", (event) => {
    if (!touch || event.touches.length !== 1) return;
    const p = event.touches[0];
    if (!touch.dragging) {
      if (Math.abs(p.clientX - touch.x) < 12 && Math.abs(p.clientY - touch.y) < 12) return;
      touch.dragging = true;
      touch.row.classList.add("dragging");
      touch.ghost = document.createElement("div");
      touch.ghost.className = "touch-drag-ghost";
      touch.ghost.textContent = touch.row.textContent.trim();
      document.body.appendChild(touch.ghost);
    }
    touch.ghost.style.left = p.clientX + "px";
    touch.ghost.style.top = p.clientY + "px";
    const row = routineStepRowUnder(document.elementFromPoint(p.clientX, p.clientY), touch.id);
    touch.target = row ? { row, after: markRoutineStepDrop(row, p.clientY) } : null;
    if (!row) clearRoutineDropMarks();
  }, { passive: true });
  const endTouch = (commit) => {
    if (!touch) return;
    const t = touch;
    touch = null;
    if (!t.dragging) return;
    t.row.classList.remove("dragging");
    t.ghost?.remove();
    clearRoutineDropMarks();
    if (commit && t.target) reorderRoutineStep(t.id, t.target.row.dataset.rtSteprow, t.target.after);
  };
  list.addEventListener("touchend", () => endTouch(true));
  list.addEventListener("touchcancel", () => endTouch(false));
}

function initRoutineToday() {
  $("#anpdDialog")?.addEventListener("click", (event) => {
    if (!event.target.closest("[data-rt-config-reset]")) return;
    userPreferences.routineBlocks = {};
    savePreferences();
    appCloseDialog();
    render();
    showToast("Blocos do dia de volta ao padrão");
  });
  const list = $("#taskList");
  if (!list) return;
  initRoutineDrag(list);
  initWeekPlan(list);
  list.addEventListener("change", (event) => {
    const el = event.target;
    if (!el.dataset || !el.dataset.rtStep) return;
    const iso = today();
    const done = new Set(beautyDoneIds(iso));
    if (el.checked) done.add(el.dataset.rtStep); else done.delete(el.dataset.rtStep);
    beautyState.routineLog[iso] = [...done];
    saveBeauty();
    updateBeautyNavCount();
    if (el.checked && ["am", "pm"].some((p) => beautyPeriodComplete(p, iso) && beautyStepsFor(p, new Date()).some((s) => s.id === el.dataset.rtStep))) {
      showToast("Rotina completa ✨");
    }
    render();
  });
  list.addEventListener("click", (event) => {
    const move = event.target.closest("[data-rt-move]");
    if (move) {
      const task = tasks.find((t) => t.id === move.dataset.rtMove);
      if (!task) return;
      task.slot = move.dataset.rtTo;
      save();
      render();
      const block = routineBlocksFor(today()).find((b) => b.id === task.slot);
      showToast(`"${task.title}" foi para ${block ? block.name : "o bloco"}`);
      return;
    }
    if (event.target.closest("[data-rt-config]")) { openRoutineBlocksDialog(); return; }
    const add = event.target.closest("[data-rt-add]");
    if (add) { openTaskModal(null, { slot: add.dataset.rtAdd }); return; }
    const perfume = event.target.closest("[data-rt-perfume]");
    if (perfume) {
      const p = beautyState.perfumes.find((x) => x.id === perfume.dataset.rtPerfume);
      if (!p) return;
      if (!p.wears.includes(today())) p.wears = [...p.wears, today()].sort();
      saveBeauty();
      showToast(`Marcado: ${p.name} hoje`);
      render();
      return;
    }
    if (event.target.closest("[data-rt-studies]")) {
      currentView = "studies";
      render();
    }
  });
}

// ---- "Onde entra no seu dia?" no modal de tarefa ----
let taskSlotTouched = false;
let taskSlotChoice = "";

function paintTaskSlotPicker() {
  const box = $("#taskSlotOptions");
  if (!box) return;
  const date = $("#taskDate").value || today();
  const blocks = routineBlocksFor(date);
  const suggestion = suggestTaskSlot({ time: $("#taskTime").value, date });
  const options = blocks.map((b) => b.id).concat("livre");
  if (!taskSlotTouched || !options.includes(taskSlotChoice)) taskSlotChoice = suggestion.id;
  box.innerHTML = blocks.map((b) => ({ id: b.id, name: b.short, icon: b.icon, range: routineBlockRange(b) }))
    .concat([{ id: "livre", name: "Livre", icon: "◌", range: "Para encaixar" }])
    .map((o) => `
      <label class="slot-option rt-${o.id}">
        <input type="radio" name="taskSlot" value="${o.id}" ${o.id === taskSlotChoice ? "checked" : ""}>
        <span><i aria-hidden="true">${o.icon}</i>${escapeHtml(o.name)}<small>${escapeHtml(o.range)}</small></span>
      </label>`).join("");
  const block = blocks.find((b) => b.id === taskSlotChoice);
  const repeat = REPEAT_ROUTINE_TEXT[$("#taskRepeat").value];
  const text = block
    ? `Entra no bloco <b>${escapeHtml(block.name)}</b>${block.untimed ? "" : ` (${escapeHtml(routineBlockRange(block))})`}${repeat ? ` e passa a fazer parte dessa rotina ${repeat}` : ""}.`
    : `Fica em <b>Para encaixar</b>, sem momento certo. Quando quiser, um toque manda para um bloco.`;
  const why = !taskSlotTouched && suggestion.why ? `<span class="slot-why">✦ Sugerido ${escapeHtml(suggestion.why)}.</span> ` : "";
  $("#taskSlotHint").innerHTML = why + text;
}
function resetTaskSlotPicker(task, preset) {
  taskSlotTouched = Boolean((task && task.slot) || (preset && preset.slot));
  taskSlotChoice = routineSlotId((preset && preset.slot) || (task && task.slot) || "");
  paintTaskSlotPicker();
}
// Valor gravado na tarefa: automático enquanto a pessoa não escolher.
function taskSlotValue() {
  return taskSlotTouched ? taskSlotChoice : "";
}
function initTaskSlotPicker() {
  $("#taskSlotOptions")?.addEventListener("change", (event) => {
    if (event.target.name !== "taskSlot") return;
    taskSlotChoice = event.target.value;
    taskSlotTouched = true;
    paintTaskSlotPicker();
  });
  ["#taskDate", "#taskTime", "#taskBucket", "#taskRepeat"].forEach((sel) => {
    $(sel)?.addEventListener("input", paintTaskSlotPicker);
    $(sel)?.addEventListener("change", paintTaskSlotPicker);
  });
}
