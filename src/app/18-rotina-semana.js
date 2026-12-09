// ===== Próximos dias: planejar a semana num quadro =====
// A tela mostra amanhã e os 6 dias seguintes lado a lado, como colunas de um
// quadro (no celular, desliza para o lado). Cada dia tem os blocos da rotina
// (os mesmos da tela Hoje) com as tarefas marcadas, as repetidas que ainda vão
// nascer (só para ver) e os estudos daquele dia, encaixados pelo horário. No
// topo de cada dia ficam as contas que vencem e os lembretes das Listas; no
// cabeçalho, uma barra mostra quanto o dia está cheio. Em cima de tudo, a
// bandeja "Para planejar" (tarefas sem data e atrasadas). Arrastar uma tarefa
// para um bloco de um dia grava a data e o bloco; de volta para a bandeja,
// tira a data. Soltar sobre outra tarefa do bloco muda a ordem.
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

// O que mais acontece no dia, além das tarefas: estudos (por bloco do dia),
// contas que vencem e lembretes das Listas.
function weekPlanExtras(iso) {
  const study = new Map();
  (typeof bibBlocksOn === "function" ? bibBlocksOn(iso) : []).forEach((b) => {
    const slot = b.time ? suggestTaskSlot({ time: b.time, date: iso }).id : "livre";
    if (!study.has(slot)) study.set(slot, []);
    study.get(slot).push(b);
  });
  const bills = [];
  const keys = new Set([financeMonthKeyOfIso(iso), previousMonthKeyOf(financeMonthKeyOfIso(iso))]);
  financeState.months.filter((m) => keys.has(m.key)).forEach((m) => m.fixed.forEach((e) => {
    if (!e.dueDay || e.paid) return;
    if (toIsoDate(financeDueDate(m.key, e.dueDay)) === iso && !bills.some((x) => x.name === e.name)) bills.push(e);
  }));
  const reminders = listsState.items.filter((i) => !i.done && i.remindOn === iso);
  return { study, bills, reminders };
}
function weekPlanStudyHtml(b) {
  const d = bibDiscipline(b.disciplineId);
  return `<div class="wp-study${b.status === "feito" ? " is-done" : ""}" style="--bib:${escapeHtml(d ? d.color : "#0f8f86")}" title="Estudo${d ? " · " + escapeHtml(d.name) : ""}">
    <span aria-hidden="true">✎</span>${b.time ? `<span class="sp-time">${escapeHtml(b.time)}</span>` : ""}<span class="wp-study-name">${escapeHtml(bibBlockTitle(b))}</span></div>`;
}

function weekPlanLoadLabel(n) {
  if (!n) return "livre";
  if (n <= 3) return "leve";
  if (n <= 6) return "equilibrado";
  return "cheio";
}

// Tudo o que cada dia tem, por bloco ("livre" = Qualquer hora). Usado pela tela
// e pelos números. Cada bloco guarda as tarefas (`{ task }`), já na ordem.
function weekPlanData() {
  const days = weekPlanDays();
  const plan = new Map(days.map((iso) => [iso, {
    iso,
    blocks: routineBlocksFor(iso),
    bySlot: new Map([["livre", []]].concat(routineBlocksFor(iso).map((b) => [b.id, []]))),
    repeats: new Map()
  }]));
  const tray = [];
  tasks.forEach((task) => {
    const day = weekPlanTaskDay(task);
    if (day === "") tray.push(task);
    else if (day && plan.has(day)) plan.get(day).bySlot.get(resolveTaskSlot(task, day)).push({ task });
  });
  weekPlanRepeats(days).forEach(({ task, date }) => {
    const slot = resolveTaskSlot(task, date);
    const day = plan.get(date);
    if (!day.repeats.has(slot)) day.repeats.set(slot, []);
    day.repeats.get(slot).push(task);
  });
  plan.forEach((day) => {
    day.bySlot.forEach((list) => list.sort(routineMixedSort));
    day.extras = weekPlanExtras(day.iso);
    day.load = [...day.bySlot.values()].reduce((n, l) => n + l.length, 0)
      + [...day.repeats.values()].reduce((n, l) => n + l.length, 0)
      + [...day.extras.study.values()].reduce((n, l) => n + l.length, 0);
  });
  tray.sort((a, b) => Number(Boolean(b.date)) - Number(Boolean(a.date)) || (a.date || "").localeCompare(b.date || "") || (a.createdAt || 0) - (b.createdAt || 0));
  return { days, plan, tray };
}

function weekPlanDayName(iso) {
  if (iso === inDays(1)) return "Amanhã";
  return new Intl.DateTimeFormat("pt-BR", { weekday: "long" }).format(dateOfIsoSafe(iso)).replace("-feira", "");
}
function weekPlanDayDate(iso) {
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" }).format(dateOfIsoSafe(iso)).replace(".", "");
}

function weekPlanTaskHtml(task) {
  const list = task.bucket && !["Esta Semana", "Caixa de entrada", ...WEEK_PLAN_TIME_BUCKETS].includes(task.bucket) ? task.bucket : "";
  const late = task.date && task.date < today() ? `<small class="wp-late">atrasada · ${escapeHtml(formatDate(task.date))}</small>` : "";
  return `<div class="wp-task${task.priority === "high" ? " is-high" : ""}" draggable="true" data-wp-task="${escapeHtml(task.id)}">
    <button type="button" class="wp-check" data-wp-check="${escapeHtml(task.id)}" aria-label="Concluir tarefa"></button>
    <button type="button" class="wp-name" data-wp-open="${escapeHtml(task.id)}">${task.time ? `<span class="sp-time">${escapeHtml(task.time)}</span>` : ""}${escapeHtml(task.title)}</button>
    ${list ? `<small>${escapeHtml(list)}</small>` : ""}${late}
  </div>`;
}

// Um bloco do dia. Vazio, vira uma linha só ("livre"), para o dia ficar curto.
function weekPlanBlockHtml(iso, id, icon, name, entries, repeats, extra = "") {
  const n = entries.length + repeats.length + (extra.match(/class="wp-study[ "]/g) || []).length;
  const rows = entries.map((e) => weekPlanTaskHtml(e.task)).join("");
  const reps = repeats.length ? `<p class="wp-reps" title="Repetidas: a de cada dia nasce quando você conclui a anterior">↻ ${repeats.map((t) => escapeHtml((t.time ? t.time + " " : "") + t.title)).join(" · ")}</p>` : "";
  return `<div class="wp-block rt-${id}${n ? "" : " is-empty"}" data-wp-zone="${iso}|${id}">
    <div class="wp-block-head"><span aria-hidden="true">${icon}</span> <b>${escapeHtml(name)}</b><span class="wp-block-n">${n ? n : "livre"}</span></div>
    ${rows}${extra}${reps}
  </div>`;
}

function renderWeekPlan(container) {
  const { days, plan, tray } = weekPlanData();
  const max = Math.max(7, ...days.map((iso) => plan.get(iso).load));
  const root = document.createElement("div");
  root.className = "wp";

  // Bandeja: o que ainda não tem dia.
  const lists = [...new Set(tray.map((t) => (t.date ? "Atrasadas" : t.bucket)))];
  if (weekPlanTrayFilter && !lists.includes(weekPlanTrayFilter)) weekPlanTrayFilter = "";
  const shown = tray.filter((t) => !weekPlanTrayFilter || (t.date ? "Atrasadas" : t.bucket) === weekPlanTrayFilter);
  root.insertAdjacentHTML("beforeend", `
    <section class="wp-tray" data-wp-zone="tray">
      <header><h3>Para planejar <span class="wp-tray-count">${tray.length}</span></h3><small>Sem dia ainda. Arraste para um dia.</small></header>
      ${lists.length > 1 ? `<div class="wp-filters">${["", ...lists].map((name) => `<button type="button" class="${name === weekPlanTrayFilter ? "active" : ""}" data-wp-filter="${escapeHtml(name)}">${escapeHtml(name || "Todas")}</button>`).join("")}</div>` : ""}
      <div class="wp-tray-list">${shown.length ? shown.map((t) => weekPlanTaskHtml(t)).join("") : `<p class="rt-empty">Nada esperando um dia. 👌</p>`}</div>
    </section>`);

  const grid = document.createElement("div");
  grid.className = "wp-days";
  grid.setAttribute("aria-label", "Os próximos 7 dias");
  days.forEach((iso) => {
    const day = plan.get(iso);
    const weekend = routineIsWeekend(iso);
    const label = weekPlanLoadLabel(day.load);
    const { study, bills, reminders } = day.extras;
    const studyHtml = (slot) => (study.get(slot) || []).map(weekPlanStudyHtml).join("");
    const flags = bills.map((e) => `<span class="wp-flag is-bill" title="Conta que vence neste dia">💸 ${escapeHtml(e.name || "Conta")}${e.value ? " · " + escapeHtml(formatMoney(e.value)) : ""}</span>`)
      .concat(reminders.map((i) => `<span class="wp-flag is-list" title="Lembrete das Listas">🔔 ${escapeHtml(i.name)}</span>`)).join("");
    grid.insertAdjacentHTML("beforeend", `
      <section class="wp-day is-${label}${weekend ? " is-weekend" : ""}" id="wp-${iso}" data-wp-day="${iso}">
        <header class="wp-day-head">
          <div class="wp-day-title"><h3>${escapeHtml(weekPlanDayName(iso))}</h3><small>${escapeHtml(weekPlanDayDate(iso))}</small></div>
          <button type="button" class="wp-add" data-wp-add="${iso}" aria-label="Nova tarefa para ${escapeHtml(weekPlanDayName(iso))}" title="Nova tarefa neste dia">+</button>
        </header>
        <div class="wp-day-load" aria-label="${plural(day.load, "item", "itens")}, ${label}"><span class="wp-day-bar"><i style="width:${Math.max(day.load ? 8 : 0, Math.round((day.load / max) * 100))}%"></i></span><span class="wp-load">${day.load ? day.load + " · " : ""}${label}</span></div>
        ${flags ? `<div class="wp-flags">${flags}</div>` : ""}
        ${day.blocks.map((b) => weekPlanBlockHtml(iso, b.id, b.icon, b.short, day.bySlot.get(b.id), day.repeats.get(b.id) || [], studyHtml(b.id))).join("")}
        ${weekPlanBlockHtml(iso, "livre", "◌", "Qualquer hora", day.bySlot.get("livre"), day.repeats.get("livre") || [], studyHtml("livre"))}
      </section>`);
  });
  root.appendChild(grid);
  container.appendChild(root);
}

// Soltar a tarefa: num bloco de um dia (data + bloco) ou na bandeja (sem data).
function planTaskTo(taskId, zone) {
  if (zone === "tray") {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || (!task.date && !WEEK_PLAN_TIME_BUCKETS.includes(task.bucket))) return;
    task.date = "";
    task.slot = "";
    task.routineOrder = undefined;
    if (WEEK_PLAN_TIME_BUCKETS.includes(task.bucket)) task.bucket = "Esta Semana";
    save();
    render();
    showToast(`"${task.title}" voltou para Para planejar`);
    return;
  }
  placeInWeekPlan("t:" + taskId, zone);
}

// Soltar no plano uma tarefa (`ref` "t:id") no bloco `zone` ("dia|bloco").
// Sobre outra tarefa (`targetRef`), entra antes/depois dela; no espaço vazio do
// bloco, vai para o fim. A ordem vale para o bloco daquele dia e continua
// quando o dia vira Hoje.
function placeInWeekPlan(ref, zone, targetRef = null, after = false) {
  const [iso, slot] = String(zone || "").split("|");
  if (!iso || !slot || ref === targetRef || !ref.startsWith("t:")) return;
  const task = tasks.find((t) => t.id === ref.slice(2));
  if (!task) return;
  const moved = weekPlanTaskDay(task) !== iso || resolveTaskSlot(task, iso) !== slot;
  if (moved) {
    task.date = iso;
    if (WEEK_PLAN_TIME_BUCKETS.includes(task.bucket)) task.bucket = "Esta Semana";
    // Guarda o bloco só quando a sugestão automática não daria o mesmo.
    task.slot = "";
    if (resolveTaskSlot(task, iso) !== slot) task.slot = slot;
  }
  if (!moved && !targetRef) return;
  renumberRoutineEntries(iso, slot, ref, targetRef, after);
  save();
  render();
  if (moved) {
    const block = routineBlocksFor(iso).find((b) => b.id === slot);
    showToast(`"${task.title}" → ${weekPlanDayName(iso)}, ${block ? block.short : "qualquer hora"}`);
  }
}

function initWeekPlan(list) {
  // O que está sendo arrastado: "t:id" (tarefa).
  let dragRef = null;
  const ROW = "[data-wp-task]";
  const rowRef = (row) => "t:" + row.dataset.wpTask;
  const zoneOf = (el) => (el && el.closest ? el.closest("[data-wp-zone]") : null);
  const clearMarks = () => {
    $$(".wp-drop").forEach((n) => n.classList.remove("wp-drop"));
    $$(".wp .drop-before, .wp .drop-after").forEach((n) => n.classList.remove("drop-before", "drop-after"));
  };
  // Onde a entrada cairia: o bloco (ou a bandeja, só para tarefas) e, sobre
  // outra entrada do bloco, antes ou depois dela (pela metade da linha).
  const dropAt = (el, clientY, ref) => {
    const zone = zoneOf(el);
    if (!zone) return null;
    const tray = zone.dataset.wpZone === "tray";
    if (tray && !ref.startsWith("t:")) return null;
    const row = !tray && el.closest(ROW);
    if (!row || rowRef(row) === ref) return { zone, row: null, after: false };
    const rect = row.getBoundingClientRect();
    return { zone, row, after: clientY - rect.top > rect.height / 2 };
  };
  const mark = (d) => {
    clearMarks();
    if (!d) return;
    d.zone.classList.add("wp-drop");
    if (d.row) d.row.classList.add(d.after ? "drop-after" : "drop-before");
  };
  const commit = (ref, d) => {
    if (!d) return;
    const zone = d.zone.dataset.wpZone;
    if (zone === "tray") planTaskTo(ref.slice(2), "tray");
    else placeInWeekPlan(ref, zone, d.row ? rowRef(d.row) : null, d.after);
  };

  list.addEventListener("click", (event) => {
    if (!weekPlanUsesLayout()) return;
    const check = event.target.closest("[data-wp-check]");
    if (check) { toggleTask(check.dataset.wpCheck); return; }
    const open = event.target.closest("[data-wp-open]");
    if (open) { const task = tasks.find((t) => t.id === open.dataset.wpOpen); if (task) openTaskModal(task); return; }
    const add = event.target.closest("[data-wp-add]");
    if (add) { openTaskModal(null, { date: add.dataset.wpAdd }); return; }
    const filter = event.target.closest("[data-wp-filter]");
    if (filter) { weekPlanTrayFilter = filter.dataset.wpFilter; render(); return; }
  });

  list.addEventListener("dragstart", (event) => {
    const row = event.target.closest && event.target.closest(ROW);
    if (!row || !weekPlanUsesLayout()) return;
    dragRef = rowRef(row);
    row.classList.add("dragging");
    event.dataTransfer.setData("application/x-ritmo-plan", dragRef);
    event.dataTransfer.effectAllowed = "move";
  });
  list.addEventListener("dragover", (event) => {
    if (!dragRef) return;
    const d = dropAt(event.target, event.clientY, dragRef);
    if (!d) { clearMarks(); return; }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    mark(d);
  });
  list.addEventListener("drop", (event) => {
    if (!dragRef) return;
    const d = dropAt(event.target, event.clientY, dragRef);
    const ref = dragRef;
    dragRef = null;
    clearMarks();
    if (!d) return;
    event.preventDefault();
    commit(ref, d);
  });
  list.addEventListener("dragend", () => {
    $$(".wp .dragging").forEach((n) => n.classList.remove("dragging"));
    dragRef = null;
    clearMarks();
  });

  // Toque (celular/tablet).
  let touch = null;
  list.addEventListener("touchstart", (event) => {
    const row = weekPlanUsesLayout() && event.touches.length === 1 && event.target.closest(ROW);
    touch = row ? { row, ref: rowRef(row), x: event.touches[0].clientX, y: event.touches[0].clientY, dragging: false, ghost: null, drop: null } : null;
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
      touch.ghost.textContent = (touch.row.querySelector(".wp-name, .sp-title") || touch.row).textContent.trim();
      document.body.appendChild(touch.ghost);
    }
    touch.ghost.style.left = p.clientX + "px";
    touch.ghost.style.top = p.clientY + "px";
    touch.drop = dropAt(document.elementFromPoint(p.clientX, p.clientY), p.clientY, touch.ref);
    mark(touch.drop);
  }, { passive: true });
  const endTouch = (ok) => {
    if (!touch) return;
    const t = touch;
    touch = null;
    if (!t.dragging) return;
    t.row.classList.remove("dragging");
    t.ghost?.remove();
    clearMarks();
    if (ok) commit(t.ref, t.drop);
  };
  list.addEventListener("touchend", () => endTouch(true));
  list.addEventListener("touchcancel", () => endTouch(false));
}
