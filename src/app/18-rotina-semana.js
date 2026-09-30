// ===== Esta semana: planejar os próximos dias pela rotina =====
// A tela "Esta semana" mostra amanhã e os 6 dias seguintes, cada um com os
// blocos da rotina (os mesmos da tela Hoje). Em cada dia aparecem as tarefas
// marcadas, as repetidas que ainda vão nascer (só para ver), os passos de
// beleza e o estudo/revisões. Em cima, o termômetro de cada dia e a bandeja
// "Para planejar" (tarefas sem data e atrasadas). Arrastar uma tarefa para um
// bloco de um dia grava a data e o bloco; de volta para a bandeja, tira a data.
const WEEK_PLAN_DAYS = 7;
// Listas que só dizem "quando": ao ganhar uma data viram "Esta Semana" (a data
// passa a mandar); as listas da pessoa (Trabalho, Casa…) ficam como estão.
const WEEK_PLAN_TIME_BUCKETS = ["Hoje", "Amanhã", "Depois de Amanhã"];
let weekPlanTrayFilter = "";

function weekPlanUsesLayout() {
  return currentView === "week" && currentFilter === "all";
}
function weekPlanDays() {
  return Array.from({ length: WEEK_PLAN_DAYS }, (_, i) => inDays(i + 1));
}

// Dia em que a tarefa aparece no plano ("" = bandeja, null = fora do plano).
// "Amanhã"/"Depois de Amanhã" sem data contam como esses dias.
function weekPlanTaskDay(task) {
  if (task.done) return null;
  if (task.date) {
    if (task.date < today()) return "";
    return task.date > today() ? task.date : null;
  }
  if (task.bucket === "Amanhã") return inDays(1);
  if (task.bucket === "Depois de Amanhã") return inDays(2);
  return task.bucket === "Hoje" || task.bucket === "Feito!" ? null : "";
}

// Ocorrências futuras de tarefas repetidas (a próxima só nasce ao concluir a
// atual), para a semana mostrar a rotina completa.
function weekPlanRepeats(days) {
  const first = days[0];
  const last = days[days.length - 1];
  const out = [];
  tasks.forEach((task) => {
    if (task.done || !task.date || !["daily", "weekly", "monthly"].includes(task.repeat)) return;
    let d = task.date;
    for (let guard = 0; guard < 400; guard++) {
      d = nextRecurrenceDate(d, task.repeat);
      if (!d || d > last) break;
      if (d >= first) out.push({ task, date: d });
    }
  });
  return out;
}

function weekPlanLoadLabel(n) {
  if (!n) return "livre";
  if (n <= 3) return "leve";
  if (n <= 6) return "equilibrado";
  return "cheio";
}

// Tudo o que cada dia tem, por bloco. Usado pela tela e pelos números.
function weekPlanData() {
  const days = weekPlanDays();
  const plan = new Map(days.map((iso) => [iso, {
    iso,
    blocks: routineBlocksFor(iso),
    bySlot: new Map([["livre", []]].concat(routineBlocksFor(iso).map((b) => [b.id, []]))),
    repeats: new Map(),
    studies: studiesState.tasks.filter((t) => !t.done && t.date === iso),
    reviews: reviewEntries((r) => !r.done && r.dueDate === iso)
  }]));
  const tray = [];
  tasks.forEach((task) => {
    const day = weekPlanTaskDay(task);
    if (day === "") tray.push(task);
    else if (day && plan.has(day)) plan.get(day).bySlot.get(resolveTaskSlot(task, day)).push(task);
  });
  weekPlanRepeats(days).forEach(({ task, date }) => {
    const slot = resolveTaskSlot(task, date);
    const day = plan.get(date);
    if (!day.repeats.has(slot)) day.repeats.set(slot, []);
    day.repeats.get(slot).push(task);
  });
  plan.forEach((day) => {
    day.bySlot.forEach((list) => list.sort(routineTaskSort));
    day.load = [...day.bySlot.values()].reduce((n, l) => n + l.length, 0)
      + [...day.repeats.values()].reduce((n, l) => n + l.length, 0)
      + day.studies.length + day.reviews.length;
  });
  tray.sort((a, b) => Number(Boolean(b.date)) - Number(Boolean(a.date)) || (a.date || "").localeCompare(b.date || "") || (a.createdAt || 0) - (b.createdAt || 0));
  return { days, plan, tray };
}

function weekPlanDayName(iso) {
  if (iso === inDays(1)) return "Amanhã";
  return new Intl.DateTimeFormat("pt-BR", { weekday: "long" }).format(dateOfIsoSafe(iso)).replace("-feira", "");
}
// "qua 30": dia da semana curto e o número do dia.
function weekPlanMeterName(iso) {
  const d = dateOfIsoSafe(iso);
  return new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(d).replace(".", "") + " " + d.getDate();
}
function weekPlanDayDate(iso) {
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" }).format(dateOfIsoSafe(iso)).replace(".", "");
}

function weekPlanTaskHtml(task, { ghost = false } = {}) {
  const meta = [task.time, ghost ? "repete" : "", task.bucket && !["Esta Semana", "Caixa de entrada", ...WEEK_PLAN_TIME_BUCKETS].includes(task.bucket) ? task.bucket : ""]
    .filter(Boolean).join(" · ");
  if (ghost) {
    return `<div class="wp-task is-ghost" title="Tarefa repetida: aparece neste dia quando a anterior for concluída">
      <span class="wp-rep" aria-hidden="true">↻</span><span class="wp-name">${escapeHtml(task.title)}</span>${meta ? `<small>${escapeHtml(meta)}</small>` : ""}</div>`;
  }
  const late = task.date && task.date < today() ? `<small class="wp-late">atrasada · ${escapeHtml(formatDate(task.date))}</small>` : "";
  return `<div class="wp-task${task.priority === "high" ? " is-high" : ""}" draggable="true" data-wp-task="${escapeHtml(task.id)}">
    <button type="button" class="wp-check" data-wp-check="${escapeHtml(task.id)}" aria-label="Concluir tarefa"></button>
    <button type="button" class="wp-name" data-wp-open="${escapeHtml(task.id)}">${escapeHtml(task.title)}</button>
    ${meta ? `<small>${escapeHtml(meta)}</small>` : ""}${late}
  </div>`;
}

function renderWeekPlan(container) {
  const { days, plan, tray } = weekPlanData();
  const max = Math.max(7, ...days.map((iso) => plan.get(iso).load));
  const root = document.createElement("div");
  root.className = "wp";

  // Termômetro: um olhar para achar os dias com espaço.
  root.insertAdjacentHTML("beforeend", `<nav class="wp-meter" aria-label="Quanto cada dia está cheio">${days.map((iso) => {
    const day = plan.get(iso);
    const label = weekPlanLoadLabel(day.load);
    return `<button type="button" class="wp-meter-day is-${label}" data-wp-jump="${iso}" aria-label="${escapeHtml(weekPlanDayName(iso))}: ${plural(day.load, "item", "itens")}, ${label}">
      <span class="wp-meter-name">${escapeHtml(weekPlanMeterName(iso))}</span>
      <span class="wp-meter-bar"><i style="height:${Math.round((day.load / max) * 100)}%"></i></span>
      <b>${day.load}</b><small>${label}</small>
    </button>`;
  }).join("")}</nav>`);

  // Bandeja: o que ainda não tem dia.
  const lists = [...new Set(tray.map((t) => (t.date ? "Atrasadas" : t.bucket)))];
  if (weekPlanTrayFilter && !lists.includes(weekPlanTrayFilter)) weekPlanTrayFilter = "";
  const shown = tray.filter((t) => !weekPlanTrayFilter || (t.date ? "Atrasadas" : t.bucket) === weekPlanTrayFilter);
  root.insertAdjacentHTML("beforeend", `
    <section class="wp-tray" data-wp-zone="tray">
      <header><div><h3>Para planejar</h3><small>Sem dia ainda (e atrasadas). Arraste para um bloco de um dia — ou toque na tarefa e escolha a data.</small></div>
        <span class="wp-tray-count">${tray.length}</span></header>
      ${lists.length > 1 ? `<div class="wp-filters">${["", ...lists].map((name) => `<button type="button" class="${name === weekPlanTrayFilter ? "active" : ""}" data-wp-filter="${escapeHtml(name)}">${escapeHtml(name || "Todas")}</button>`).join("")}</div>` : ""}
      <div class="wp-tray-list">${shown.length ? shown.map((t) => weekPlanTaskHtml(t)).join("") : `<p class="rt-empty">Nada esperando um dia. 👌</p>`}</div>
    </section>`);

  const grid = document.createElement("div");
  grid.className = "wp-days";
  days.forEach((iso) => {
    const day = plan.get(iso);
    const weekend = routineIsWeekend(iso);
    const blocksHtml = day.blocks.map((block) => {
      const list = day.bySlot.get(block.id);
      const reps = day.repeats.get(block.id) || [];
      const steps = block.beauty ? beautyStepsFor(block.beauty, dateOfIsoSafe(iso)) : [];
      const n = list.length + reps.length;
      return `<div class="wp-block rt-${block.id}" data-wp-zone="${iso}|${block.id}">
        <div class="wp-block-head"><span aria-hidden="true">${block.icon}</span> <b>${escapeHtml(block.short)}</b>
          ${block.untimed ? "" : `<small>${block.start}–${block.end}</small>`}<span class="wp-block-n">${n || ""}</span></div>
        ${steps.length ? `<p class="wp-beauty">🧴 Cuidados · ${plural(steps.length, "passo", "passos")}</p>` : ""}
        ${list.map((t) => weekPlanTaskHtml(t)).join("")}${reps.map((t) => weekPlanTaskHtml(t, { ghost: true })).join("")}
        ${!n ? `<p class="wp-free">livre</p>` : ""}
      </div>`;
    }).join("");
    const loose = day.bySlot.get("livre");
    const looseReps = day.repeats.get("livre") || [];
    const study = day.studies.length || day.reviews.length ? `<div class="wp-study">
        <b>✎ Estudo</b>${day.studies.map((t) => `<span>${escapeHtml(t.title)}</span>`).join("")}${day.reviews.map(({ topic, review }) => `<span>🔁 ${escapeHtml(review.stage)} · ${escapeHtml(topic.title)}</span>`).join("")}
      </div>` : "";
    const label = weekPlanLoadLabel(day.load);
    grid.insertAdjacentHTML("beforeend", `
      <section class="wp-day is-${label}${weekend ? " is-weekend" : ""}" id="wp-${iso}" data-wp-day="${iso}">
        <header class="wp-day-head">
          <div><h3>${escapeHtml(weekPlanDayName(iso))}</h3><small>${escapeHtml(weekPlanDayDate(iso))}${weekend ? " · fim de semana" : ""}</small></div>
          <span class="wp-load">${plural(day.load, "item", "itens")} · ${label}</span>
        </header>
        ${blocksHtml}
        <div class="wp-block wp-loose rt-livre" data-wp-zone="${iso}|livre">
          <div class="wp-block-head"><span aria-hidden="true">◌</span> <b>Qualquer hora</b><span class="wp-block-n">${loose.length + looseReps.length || ""}</span></div>
          ${loose.map((t) => weekPlanTaskHtml(t)).join("")}${looseReps.map((t) => weekPlanTaskHtml(t, { ghost: true })).join("")}
        </div>
        ${study}
      </section>`);
  });
  root.appendChild(grid);
  container.appendChild(root);
}

// Soltar a tarefa: num bloco de um dia (data + bloco) ou na bandeja (sem data).
function planTaskTo(taskId, zone) {
  const task = tasks.find((t) => t.id === taskId);
  if (!task || !zone) return;
  if (zone === "tray") {
    if (!task.date && !WEEK_PLAN_TIME_BUCKETS.includes(task.bucket)) return;
    task.date = "";
    task.slot = "";
    if (WEEK_PLAN_TIME_BUCKETS.includes(task.bucket)) task.bucket = "Esta Semana";
    save();
    render();
    showToast(`"${task.title}" voltou para Para planejar`);
    return;
  }
  const [iso, slot] = zone.split("|");
  if (!iso || !slot) return;
  task.date = iso;
  if (WEEK_PLAN_TIME_BUCKETS.includes(task.bucket)) task.bucket = "Esta Semana";
  // Guarda o bloco só quando a sugestão automática não daria o mesmo.
  task.slot = "";
  if (resolveTaskSlot(task, iso) !== slot) task.slot = slot;
  task.routineOrder = undefined;
  save();
  render();
  const block = routineBlocksFor(iso).find((b) => b.id === slot);
  showToast(`"${task.title}" → ${weekPlanDayName(iso)}, ${block ? block.short : "qualquer hora"}`);
}

function initWeekPlan(list) {
  let dragId = null;
  const zoneOf = (el) => (el && el.closest ? el.closest("[data-wp-zone]") : null);
  const clearMarks = () => $$(".wp-drop").forEach((n) => n.classList.remove("wp-drop"));

  list.addEventListener("click", (event) => {
    if (!weekPlanUsesLayout()) return;
    const check = event.target.closest("[data-wp-check]");
    if (check) { toggleTask(check.dataset.wpCheck); return; }
    const open = event.target.closest("[data-wp-open]");
    if (open) { const task = tasks.find((t) => t.id === open.dataset.wpOpen); if (task) openTaskModal(task); return; }
    const filter = event.target.closest("[data-wp-filter]");
    if (filter) { weekPlanTrayFilter = filter.dataset.wpFilter; render(); return; }
    const jump = event.target.closest("[data-wp-jump]");
    if (jump) document.getElementById("wp-" + jump.dataset.wpJump)?.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  list.addEventListener("dragstart", (event) => {
    const row = event.target.closest && event.target.closest("[data-wp-task]");
    if (!row || !weekPlanUsesLayout()) return;
    dragId = row.dataset.wpTask;
    row.classList.add("dragging");
    event.dataTransfer.setData("application/x-ritmo-plan", dragId);
    event.dataTransfer.effectAllowed = "move";
  });
  list.addEventListener("dragover", (event) => {
    if (!dragId) return;
    const zone = zoneOf(event.target);
    if (!zone) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (!zone.classList.contains("wp-drop")) { clearMarks(); zone.classList.add("wp-drop"); }
  });
  list.addEventListener("drop", (event) => {
    if (!dragId) return;
    const zone = zoneOf(event.target);
    clearMarks();
    if (!zone) return;
    event.preventDefault();
    const id = dragId;
    dragId = null;
    planTaskTo(id, zone.dataset.wpZone);
  });
  list.addEventListener("dragend", () => {
    $$(".wp-task.dragging").forEach((n) => n.classList.remove("dragging"));
    dragId = null;
    clearMarks();
  });

  // Toque (celular/tablet).
  let touch = null;
  list.addEventListener("touchstart", (event) => {
    const row = weekPlanUsesLayout() && event.touches.length === 1 && event.target.closest("[data-wp-task]");
    touch = row ? { row, id: row.dataset.wpTask, x: event.touches[0].clientX, y: event.touches[0].clientY, dragging: false, ghost: null, zone: null } : null;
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
      touch.ghost.textContent = touch.row.querySelector(".wp-name")?.textContent || "";
      document.body.appendChild(touch.ghost);
    }
    touch.ghost.style.left = p.clientX + "px";
    touch.ghost.style.top = p.clientY + "px";
    const zone = zoneOf(document.elementFromPoint(p.clientX, p.clientY));
    if (zone !== touch.zone) { clearMarks(); zone?.classList.add("wp-drop"); touch.zone = zone; }
  }, { passive: true });
  const endTouch = (commit) => {
    if (!touch) return;
    const t = touch;
    touch = null;
    if (!t.dragging) return;
    t.row.classList.remove("dragging");
    t.ghost?.remove();
    clearMarks();
    if (commit && t.zone) planTaskTo(t.id, t.zone.dataset.wpZone);
  };
  list.addEventListener("touchend", () => endTouch(true));
  list.addEventListener("touchcancel", () => endTouch(false));
}
