// ===== Estudo na rotina: cada item do checklist (e cada revisão) com hora =====
// Um "pedaço" de estudo é um item de etapa de um assunto (Conhecimento,
// Reconhecimento, Solidificação) ou uma revisão. Cada um pode ir para um bloco
// do dia (manhã/trabalho/noite…), ganhar um horário e mudar de dia, sem mexer
// no resto do assunto. Os campos ficam no próprio item/revisão: `date` (só nos
// itens; "" = dia do assunto), `slot` ("" = sem bloco, fica no quadro do
// estudo) e `time` ("" = sem horário). Na revisão, mudar o dia muda `dueDate`.

function studyPieceSlotOk(slot, iso) {
  return Boolean(slot) && routineBlocksFor(iso).some((b) => b.id === slot);
}

// Todos os pedaços com dia. `date` é o dia em que aparecem (revisão atrasada
// aparece hoje); `slot` já vem validado para esse dia ("" = sem bloco).
function studyPieces() {
  const now = today();
  const out = [];
  studiesState.tasks.forEach((task) => {
    if (task.done) return;
    STUDY_STAGE_KEYS.forEach((stage) => (task.stages[stage] || []).forEach((item, index) => {
      const date = item.date || task.date;
      if (!date) return;
      out.push({
        kind: "item", key: `i|${task.id}|${stage}|${index}`, task, stage, item, date,
        slot: studyPieceSlotOk(item.slot, date) ? item.slot : "", time: item.time || "", order: item.order,
        done: item.done, title: item.text, sub: `${task.title} · ${studyStageTitle(stage)}`
      });
    }));
  });
  studiesState.reviewTopics.forEach((topic) => topic.reviews.forEach((review, stageIndex) => {
    if (!review.dueDate) return;
    const doneToday = reviewDoneOn(review, now);
    if (review.done && !doneToday) return;
    const overdue = !review.done && review.dueDate < now;
    const date = overdue || doneToday ? now : review.dueDate;
    out.push({
      kind: "review", key: `r|${topic.id}|${stageIndex}`, topic, review, stageIndex, date,
      slot: studyPieceSlotOk(review.slot, date) ? review.slot : "", time: review.time || "", order: review.order,
      done: review.done, title: `${review.stage} · ${topic.title}`, sub: overdue ? "Revisão atrasada" : "Revisão", overdue
    });
  }));
  return out;
}

// Inclui os blocos do cronograma de hoje (kind "block"), que só existem no Hoje.
function findStudyPiece(key) {
  if (String(key).startsWith("b|")) return scheduleBlockPieces().find((p) => p.key === key) || null;
  return studyPieces().find((p) => p.key === key) || null;
}

// Tarefas e pedaços de estudo juntos num bloco: concluídos no fim, depois a
// ordem arrastada (tarefa: `routineOrder`; item/revisão: `order`), depois pelo
// horário.
function routineMixedSort(a, b) {
  const order = (e) => (e.task ? e.task.routineOrder : e.piece.order);
  const pos = (e) => (Number.isFinite(order(e)) ? order(e) : Infinity);
  const time = (e) => (e.task ? e.task.time : e.piece.time) || "99:99";
  const done = (e) => Number(e.task ? e.task.done : e.piece.done);
  return done(a) - done(b) || (pos(a) - pos(b) || 0) || time(a).localeCompare(time(b));
}

// `moveTo`: blocos do dia para mostrar como atalhos de troca (um toque leva o
// item para o bloco; "Estudo" tira do bloco e devolve ao quadro do estudo).
function studyPieceMoveHtml(p, blocks) {
  if (!blocks || p.done) return "";
  const options = blocks.filter((b) => b.id !== p.slot).map((b) => ({ id: b.id, label: b.short, name: b.name }));
  if (p.slot) options.push({ id: "", label: "Estudo", name: "o quadro Estudo de hoje" });
  return `<div class="rt-chips sp-move">${options.map((o) =>
    `<button type="button" class="rt-${o.id || "livre"}" data-piece-move="${escapeHtml(p.key)}" data-piece-to="${o.id}" aria-label="Mover para ${escapeHtml(o.name)}">${escapeHtml(o.label)}</button>`).join("")}</div>`;
}

// ---- Ordem dentro do bloco (Hoje e Próximos dias) ----
// Uma entrada é `{ task }` ou `{ piece }`; a referência ("t:id" / "p:chave")
// serve para achá-la de novo depois de mudar o dia ou o bloco.
function routineEntryRef(e) {
  return e.task ? "t:" + e.task.id : "p:" + e.piece.key;
}
// Tudo o que está no bloco `slot` do dia `iso`, na ordem da tela. Em Hoje,
// "livre" é Para encaixar (só tarefas: o estudo sem bloco fica no quadro dele);
// nos Próximos dias é Qualquer hora.
function routineEntriesIn(iso, slot) {
  const isToday = iso === today();
  const dayTasks = tasks.filter((t) => (isToday ? isTodayTask(t) || routineDoneToday(t) : weekPlanTaskDay(t) === iso) && resolveTaskSlot(t, iso) === slot);
  const pieces = studyPieces().filter((p) => p.date === iso && (p.slot || "livre") === slot && (isToday ? Boolean(p.slot) : !p.done));
  return dayTasks.map((task) => ({ task })).concat(pieces.map((piece) => ({ piece }))).sort(routineMixedSort);
}
// Põe a entrada `ref` antes/depois de `targetRef` (sem alvo: no fim das que
// faltam) e numera o bloco de novo. Devolve true se mexeu em algum estudo,
// para quem chama gravar também os Estudos.
function renumberRoutineEntries(iso, slot, ref, targetRef, after) {
  const all = routineEntriesIn(iso, slot);
  const dragged = all.find((e) => routineEntryRef(e) === ref);
  if (!dragged) return false;
  const scope = all.filter((e) => e !== dragged);
  const target = targetRef ? scope.findIndex((e) => routineEntryRef(e) === targetRef) : -1;
  const at = target >= 0 ? target + (after ? 1 : 0) : scope.filter((e) => !(e.task ? e.task.done : e.piece.done)).length;
  scope.splice(at, 0, dragged);
  let studies = false;
  scope.forEach((e, i) => {
    if (e.task) { e.task.routineOrder = i + 1; return; }
    const holder = e.piece.kind === "item" ? e.piece.item : e.piece.review;
    if (holder.order !== i + 1) { holder.order = i + 1; studies = true; }
  });
  return studies;
}

function studyPieceHtml(p, { compact = false, moveTo = null } = {}) {
  const when = p.time ? `<span class="sp-time">${escapeHtml(p.time)}</span>` : "";
  return `<div class="sp-piece${p.done ? " is-done" : ""}${p.kind === "review" ? " is-review" : ""}${p.overdue ? " is-late" : ""}${compact ? " is-compact" : ""}" draggable="true" data-piece="${escapeHtml(p.key)}">
    <button type="button" class="sp-check" data-piece-check="${escapeHtml(p.key)}" aria-label="${p.done ? "Feito" : "Concluir"}">${p.done ? "✓" : ""}</button>
    <button type="button" class="sp-main" data-piece-when="${escapeHtml(p.key)}" title="Escolher dia, parte do dia e horário">
      ${when}<span class="sp-title">${p.kind === "review" ? "🔁 " : p.kind === "block" ? "🗓 " : "📘 "}${escapeHtml(p.title)}</span>
      <small>${escapeHtml(p.sub)}</small>
    </button>
    ${p.kind === "block" ? scheduleReviewPickHtml(p.block) : ""}
    ${studyPieceMoveHtml(p, moveTo)}
  </div>`;
}

// Grava onde o pedaço fica. `date` vazio = volta para o dia do assunto.
function setStudyPieceWhen(key, { date, slot, time }) {
  const p = findStudyPiece(key);
  if (!p) return false;
  if (p.kind === "block") return setScheduleBlockWhen(p, { date, slot, time });
  const target = p.kind === "item" ? p.item : p.review;
  if (date !== undefined) {
    if (p.kind === "item") {
      if (!date || date === p.task.date) delete target.date; else target.date = date;
    } else if (date) {
      target.dueDate = date;
    }
  }
  if (slot !== undefined) { if (slot) target.slot = slot; else delete target.slot; }
  if (time !== undefined) { if (time) target.time = time; else delete target.time; }
  saveStudies();
  render();
  return true;
}

// Itens pendentes que ainda estão no cartão do assunto: sem dia próprio e
// sem bloco válido.
function studyTaskLooseItems(task) {
  const out = [];
  STUDY_STAGE_KEYS.forEach((stage) => (task.stages[stage] || []).forEach((item) => {
    if (item.done || (item.date && item.date !== task.date) || studyPieceSlotOk(item.slot, item.date || task.date)) return;
    out.push(item);
  }));
  return out;
}

// Manda de uma vez todos os itens pendentes do assunto para um bloco do dia.
function splitStudyTaskIntoSlot(task, slot) {
  const items = studyTaskLooseItems(task);
  if (!items.length || !studyPieceSlotOk(slot, task.date)) return 0;
  items.forEach((item) => { item.slot = slot; });
  saveStudies();
  render();
  const block = routineBlocksFor(task.date).find((b) => b.id === slot);
  showToast(`${plural(items.length, "item", "itens")} de "${task.title}" → ${block ? block.short : slot}`);
  return items.length;
}

function toggleStudyPiece(key) {
  const p = findStudyPiece(key);
  if (!p) return;
  if (p.kind === "review") {
    if (!p.done) openCompleteReviewModal(p.topic.id, p.stageIndex);
    return;
  }
  if (p.kind === "block") {
    checkScheduleBlock(p.date, p.n);
    studyRerender();
    return;
  }
  p.item.done = !p.item.done;
  scheduleSyncStageBlock(p.task, p.stage);
  onStudyStageItemChanged(p.task);
}

// Soltar um pedaço: `slot` "" = sem bloco (quadro do estudo / Qualquer hora).
function moveStudyPiece(key, date, slot) {
  const p = findStudyPiece(key);
  if (!p) return;
  if (p.date === date && p.slot === slot) return;
  setStudyPieceWhen(key, { date, slot });
  const block = routineBlocksFor(date).find((b) => b.id === slot);
  const day = date === today() ? "hoje" : weekPlanDayName(date);
  showToast(`"${p.title}" → ${day}${block ? ", " + block.short : ""}`);
}

// ---- Janela "Quando fazer" (toque no pedaço; serve também sem arrastar) ----
let pieceWhenKey = "";

function ensurePieceWhenModal() {
  let backdrop = $("#pieceWhenBackdrop");
  if (backdrop) return backdrop;
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-backdrop hidden" id="pieceWhenBackdrop">
      <section class="task-modal piece-when-modal" role="dialog" aria-modal="true" aria-labelledby="pieceWhenTitle">
        <div class="modal-header">
          <h2 id="pieceWhenTitle">Quando fazer</h2>
          <button type="button" class="icon-button" data-pw-close aria-label="Fechar">×</button>
        </div>
        <p class="piece-when-what" id="pieceWhenWhat"></p>
        <form id="pieceWhenForm">
          <div class="piece-when-row">
            <label>Dia <input type="date" id="pieceWhenDate" required /></label>
            <label>Horário <small>(opcional)</small> <input type="time" id="pieceWhenTime" /></label>
          </div>
          <fieldset class="slot-picker">
            <legend>Parte do dia</legend>
            <div class="slot-options" id="pieceWhenSlots"></div>
          </fieldset>
          <div class="modal-actions piece-when-actions">
            <button type="button" class="secondary-button" data-pw-reset>Tirar do horário</button>
            <button type="submit" class="primary-button">Salvar</button>
          </div>
        </form>
      </section>
    </div>`);
  backdrop = $("#pieceWhenBackdrop");
  const close = () => { backdrop.classList.add("hidden"); pieceWhenKey = ""; };
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop || event.target.closest("[data-pw-close]")) { close(); return; }
    if (event.target.closest("[data-pw-reset]")) {
      const p = findStudyPiece(pieceWhenKey);
      if (p) setStudyPieceWhen(pieceWhenKey, { date: p.kind === "item" ? "" : undefined, slot: "", time: "" });
      close();
    }
  });
  $("#pieceWhenDate").addEventListener("change", () => paintPieceWhenSlots());
  $("#pieceWhenTime").addEventListener("change", () => {
    // Horário dentro de um bloco já marca o bloco.
    const s = suggestTaskSlot({ time: $("#pieceWhenTime").value, date: $("#pieceWhenDate").value });
    if (s.id !== "livre") paintPieceWhenSlots(s.id);
  });
  $("#pieceWhenForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const date = $("#pieceWhenDate").value;
    if (!date) return;
    const slot = backdrop.querySelector('input[name="pieceWhenSlot"]:checked')?.value || "";
    setStudyPieceWhen(pieceWhenKey, { date, slot, time: $("#pieceWhenTime").value });
    close();
  });
  return backdrop;
}

function paintPieceWhenSlots(selected) {
  const date = $("#pieceWhenDate").value || today();
  const current = selected !== undefined ? selected : ($("#pieceWhenBackdrop").querySelector('input[name="pieceWhenSlot"]:checked')?.value || "");
  const options = routineBlocksFor(date).map((b) => ({ id: b.id, name: b.short, icon: b.icon, range: routineBlockRange(b) }))
    .concat([{ id: "", name: "Sem bloco", icon: "◌", range: "no quadro do estudo" }]);
  const pick = options.some((o) => o.id === current) ? current : "";
  $("#pieceWhenSlots").innerHTML = options.map((o) => `
    <label class="slot-option rt-${o.id || "livre"}">
      <input type="radio" name="pieceWhenSlot" value="${o.id}" ${o.id === pick ? "checked" : ""}>
      <span><i aria-hidden="true">${o.icon}</i>${escapeHtml(o.name)}<small>${escapeHtml(o.range)}</small></span>
    </label>`).join("");
}

function openPieceWhen(key) {
  const p = findStudyPiece(key);
  if (!p) return;
  const backdrop = ensurePieceWhenModal();
  pieceWhenKey = key;
  $("#pieceWhenWhat").innerHTML = `<b>${escapeHtml(p.title)}</b><br><small>${escapeHtml(p.sub)}</small>`;
  $("#pieceWhenDate").value = p.date;
  $("#pieceWhenTime").value = p.time;
  paintPieceWhenSlots(p.slot);
  backdrop.classList.remove("hidden");
}

// ---- Arrastar pedaços em Hoje (mouse e toque) ----
// Onde dá para soltar em Hoje: blocos e o quadro do estudo (tira do bloco).
// Nos Próximos dias o arrastar é o do plano (initWeekPlan), que também muda a
// ordem dentro do bloco.
function studyPieceDropTarget(el) {
  if (!el || !el.closest || !routineUsesLayout()) return null;
  const block = el.closest(".rt-block");
  if (block) return { el: block, date: today(), slot: block.dataset.block };
  const study = el.closest(".rt-study");
  return study ? { el: study, date: today(), slot: "" } : null;
}

function initStudyPieces(list) {
  let dragKey = null;
  const clear = () => $$(".sp-drop").forEach((n) => n.classList.remove("sp-drop"));
  const active = () => routineUsesLayout() || weekPlanUsesLayout();

  list.addEventListener("click", (event) => {
    if (!active()) return;
    const move = event.target.closest("[data-piece-move]");
    if (move) {
      const p = findStudyPiece(move.dataset.pieceMove);
      if (p) moveStudyPiece(p.key, p.date, move.dataset.pieceTo);
      return;
    }
    const check = event.target.closest("[data-piece-check]");
    if (check) { toggleStudyPiece(check.dataset.pieceCheck); return; }
    const when = event.target.closest("[data-piece-when]");
    if (when) openPieceWhen(when.dataset.pieceWhen);
  });

  list.addEventListener("dragstart", (event) => {
    const row = routineUsesLayout() && event.target.closest && event.target.closest("[data-piece]");
    if (!row) return;
    dragKey = row.dataset.piece;
    row.classList.add("dragging");
    event.dataTransfer.setData("application/x-ritmo-piece", dragKey);
    event.dataTransfer.effectAllowed = "move";
  });
  list.addEventListener("dragover", (event) => {
    if (!dragKey) return;
    const target = studyPieceDropTarget(event.target);
    if (!target) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (!target.el.classList.contains("sp-drop")) { clear(); target.el.classList.add("sp-drop"); }
  });
  list.addEventListener("drop", (event) => {
    if (!dragKey) return;
    const target = studyPieceDropTarget(event.target);
    const key = dragKey;
    dragKey = null;
    clear();
    if (!target) return;
    event.preventDefault();
    moveStudyPiece(key, target.date, target.slot);
  });
  list.addEventListener("dragend", () => {
    $$("[data-piece].dragging").forEach((n) => n.classList.remove("dragging"));
    dragKey = null;
    clear();
  });

  let touch = null;
  list.addEventListener("touchstart", (event) => {
    const row = routineUsesLayout() && event.touches.length === 1 && event.target.closest("[data-piece]");
    touch = row ? { row, key: row.dataset.piece, x: event.touches[0].clientX, y: event.touches[0].clientY, dragging: false, ghost: null, target: null } : null;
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
      touch.ghost.textContent = (touch.row.querySelector(".sp-title, span") || touch.row).textContent.trim();
      document.body.appendChild(touch.ghost);
    }
    touch.ghost.style.left = p.clientX + "px";
    touch.ghost.style.top = p.clientY + "px";
    const target = studyPieceDropTarget(document.elementFromPoint(p.clientX, p.clientY));
    if ((target && target.el) !== (touch.target && touch.target.el)) { clear(); target?.el.classList.add("sp-drop"); }
    touch.target = target;
  }, { passive: true });
  const endTouch = (commit) => {
    if (!touch) return;
    const t = touch;
    touch = null;
    if (!t.dragging) return;
    t.row.classList.remove("dragging");
    t.ghost?.remove();
    clear();
    if (commit && t.target) moveStudyPiece(t.key, t.target.date, t.target.slot);
  };
  list.addEventListener("touchend", () => endTouch(true));
  list.addEventListener("touchcancel", () => endTouch(false));
}
