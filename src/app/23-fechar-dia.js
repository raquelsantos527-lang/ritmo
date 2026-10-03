// ===== Fechar o dia =====
// Botão na tela Hoje (fica em destaque a partir das 18h). Abre uma janela com
// o que ficou pendente hoje (e o que já estava atrasado): tarefas, assuntos de
// estudo marcados para hoje e revisões. Cada item vai, num toque, para amanhã,
// para outro dia ou para "sem data"; tarefa repetida pode "pular" para a
// próxima vez. Em cima, o que foi feito hoje.
const CLOSE_DAY_HOUR = 18;

// Tudo o que está pendente até hoje, já agrupado: um assunto de estudo vira
// uma linha só, mesmo com vários itens marcados para hoje.
function closeDayItems() {
  const now = today();
  const items = [];
  tasks.filter((t) => !t.done && ((t.date && t.date <= now) || (!t.date && t.bucket === "Hoje")))
    .sort((a, b) => (a.date || now).localeCompare(b.date || now) || (a.time || "").localeCompare(b.time || ""))
    .forEach((t) => items.push({ kind: "task", id: t.id, title: t.title, late: Boolean(t.date && t.date < now), repeat: ["daily", "weekly", "monthly"].includes(t.repeat), sub: [t.date && t.date < now ? "atrasada desde " + formatDate(t.date) : "", t.time, t.bucket && !["Hoje", "Caixa de entrada"].includes(t.bucket) ? t.bucket : ""].filter(Boolean).join(" · ") }));
  const byTask = new Map();
  studyPieces().forEach((p) => {
    if (p.done || p.date > now) return;
    if (p.kind === "review") {
      items.push({ kind: "review", id: `${p.topic.id}|${p.stageIndex}`, title: p.title, late: p.overdue, sub: p.overdue ? "revisão atrasada desde " + formatDate(p.review.dueDate) : "revisão de hoje" });
      return;
    }
    const entry = byTask.get(p.task.id) || { kind: "study", id: p.task.id, title: p.task.title, late: false, count: 0 };
    entry.count++;
    entry.late = entry.late || p.date < now;
    byTask.set(p.task.id, entry);
  });
  byTask.forEach((e) => items.push({ ...e, sub: `estudo · ${plural(e.count, "item pendente", "itens pendentes")}${e.late ? " · atrasado" : ""}` }));
  return items;
}

function closeDayDoneToday() {
  const now = today();
  const isToday = (ms) => ms && toIsoDate(new Date(ms)) === now;
  const doneTasks = tasks.filter((t) => t.done && isToday(t.completedAt)).length;
  let reviews = 0;
  studiesState.reviewTopics.forEach((topic) => topic.reviews.forEach((r) => { if (reviewDoneOn(r, now)) reviews++; }));
  return { doneTasks, reviews };
}

function updateCloseDayButton() {
  const btn = $("#closeDayBtn");
  if (!btn) return;
  const show = currentView === "today" && passwordReady;
  btn.classList.toggle("hidden", !show);
  if (!show) return;
  const n = closeDayItems().length;
  btn.classList.toggle("evening", new Date().getHours() >= CLOSE_DAY_HOUR);
  btn.textContent = n ? `🌙 Fechar o dia · ${plural(n, "pendente", "pendentes")}` : "🌙 Fechar o dia";
}

function ensureCloseDayModal() {
  let backdrop = $("#closeDayBackdrop");
  if (backdrop) return backdrop;
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-backdrop hidden" id="closeDayBackdrop">
      <section class="task-modal close-day-modal" role="dialog" aria-modal="true" aria-labelledby="closeDayTitle">
        <div class="modal-header">
          <div><p class="debt-pay-eyebrow" id="closeDayDate"></p><h2 id="closeDayTitle">Fechar o dia</h2></div>
          <button type="button" class="icon-button" data-cd-close aria-label="Fechar">×</button>
        </div>
        <p class="cd-summary" id="closeDaySummary"></p>
        <div id="closeDayList"></div>
        <div class="modal-actions" style="display: flex; justify-content: flex-end; gap: 8px;">
          <button type="button" class="secondary-button" data-cd-close>Fechar</button>
          <button type="button" class="primary-button" data-cd-all>Tudo para amanhã</button>
        </div>
      </section>
    </div>`);
  backdrop = $("#closeDayBackdrop");
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-cd-close]")) return closeCloseDay();
    if (e.target.closest("[data-cd-all]")) return closeDayMoveAll();
    // O campo de data fica invisível sobre o 📅: abre o calendário do aparelho.
    if (e.target.matches("[data-cd-date]")) { try { e.target.showPicker(); } catch {} return; }
    const btn = e.target.closest("[data-cd]");
    if (!btn) return;
    const row = btn.closest("[data-cd-item]");
    const [kind, ...rest] = row.dataset.cdItem.split(":");
    closeDayAct(kind, rest.join(":"), btn.dataset.cd);
  });
  backdrop.addEventListener("change", (e) => {
    const input = e.target.closest("[data-cd-date]");
    if (!input || !input.value) return;
    const row = input.closest("[data-cd-item]");
    const [kind, ...rest] = row.dataset.cdItem.split(":");
    closeDayAct(kind, rest.join(":"), "date", input.value);
  });
  return backdrop;
}

function openCloseDay() {
  ensureCloseDayModal().classList.remove("hidden");
  renderCloseDay();
}
function closeCloseDay() {
  $("#closeDayBackdrop")?.classList.add("hidden");
  render();
}

function renderCloseDay() {
  const backdrop = $("#closeDayBackdrop");
  if (!backdrop || backdrop.classList.contains("hidden")) return;
  const items = closeDayItems();
  const done = closeDayDoneToday();
  const dateLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  $("#closeDayDate").textContent = dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1);
  const doneParts = [done.doneTasks ? plural(done.doneTasks, "tarefa concluída", "tarefas concluídas") : "", done.reviews ? plural(done.reviews, "revisão feita", "revisões feitas") : ""].filter(Boolean);
  $("#closeDaySummary").textContent = (doneParts.length ? `Hoje: ${doneParts.join(" e ")}. ` : "") +
    (items.length ? `${items.length === 1 ? "Ficou 1 item" : `Ficaram ${items.length} itens`} para decidir:` : "Nada pendente. Bom descanso! 🌙");
  const tomorrow = addDaysIso(today(), 1);
  $("#closeDayList").innerHTML = items.length ? `<ul class="cd-list">${items.map((it) => `
    <li data-cd-item="${it.kind}:${escapeHtml(it.id)}" class="${it.late ? "late" : ""}">
      <div class="cd-what"><b>${it.kind === "task" ? "" : it.kind === "review" ? "🔁 " : "📚 "}${escapeHtml(it.title)}</b>${it.sub ? `<small>${escapeHtml(it.sub)}</small>` : ""}</div>
      <div class="cd-actions">
        ${it.kind === "task" ? `<button type="button" class="hj-btn" data-cd="done" title="Marcar como feita">✓ Feita</button>` : ""}
        <button type="button" class="hj-btn primary" data-cd="tomorrow">Amanhã</button>
        <label class="cd-date" title="Outro dia"><span>📅</span><input type="date" data-cd-date min="${tomorrow}" aria-label="Outro dia para ${escapeHtml(it.title)}" /></label>
        ${it.kind === "task" && it.repeat ? `<button type="button" class="hj-btn" data-cd="skip">Pular</button>` : ""}
        ${it.kind !== "review" ? `<button type="button" class="hj-btn" data-cd="nodate">Sem data</button>` : ""}
      </div>
    </li>`).join("")}</ul>` : "";
  backdrop.querySelector("[data-cd-all]").classList.toggle("hidden", !items.length);
}

// Muda o dia de um item sem salvar nem redesenhar (closeDayAct e "Tudo para
// amanhã" salvam uma vez no fim).
function closeDaySetDate(kind, id, iso) {
  if (kind === "task") {
    const t = tasks.find((x) => x.id === id);
    if (!t) return false;
    t.date = iso;
    t.slot = "";
    t.routineOrder = undefined;
    if (WEEK_PLAN_TIME_BUCKETS.includes(t.bucket)) t.bucket = iso ? "Esta Semana" : "Caixa de entrada";
    return true;
  }
  if (kind === "study") {
    const t = studiesState.tasks.find((x) => x.id === id);
    if (!t) return false;
    t.date = iso;
    // Itens com dia próprio até hoje acompanham o assunto.
    STUDY_STAGE_KEYS.forEach((k) => (t.stages[k] || []).forEach((item) => {
      if (!item.done && item.date && item.date <= today()) { delete item.date; delete item.slot; }
    }));
    return true;
  }
  const [topicId, idx] = id.split("|");
  const topic = studiesState.reviewTopics.find((x) => x.id === topicId);
  const review = topic && topic.reviews[Number(idx)];
  if (!review || !iso) return false;
  review.dueDate = iso;
  delete review.slot;
  return true;
}

function closeDayAct(kind, id, action, value) {
  const tomorrow = addDaysIso(today(), 1);
  if (action === "done") {
    toggleTask(id);
  } else {
    let iso = action === "tomorrow" ? tomorrow : action === "date" ? value : "";
    if (action === "skip") {
      const t = tasks.find((x) => x.id === id);
      iso = t ? nextRecurrenceDate(t.date || today(), t.repeat) : "";
      for (let guard = 0; iso && iso <= today() && guard < 400; guard++) iso = nextRecurrenceDate(iso, t.repeat);
    }
    if (!closeDaySetDate(kind, id, iso)) return;
    if (kind === "task") save(); else saveStudies();
  }
  render();
  renderCalendar();
  renderCloseDay();
}

function closeDayMoveAll() {
  const tomorrow = addDaysIso(today(), 1);
  const items = closeDayItems();
  let tasksChanged = false, studiesChanged = false;
  items.forEach((it) => {
    if (closeDaySetDate(it.kind, it.id, tomorrow)) {
      if (it.kind === "task") tasksChanged = true; else studiesChanged = true;
    }
  });
  if (tasksChanged) save();
  if (studiesChanged) saveStudies();
  render();
  renderCalendar();
  renderCloseDay();
  showToast(`${plural(items.length, "item foi", "itens foram")} para amanhã. Bom descanso! 🌙`);
}

function initCloseDay() {
  $("#closeDayBtn")?.addEventListener("click", openCloseDay);
}
