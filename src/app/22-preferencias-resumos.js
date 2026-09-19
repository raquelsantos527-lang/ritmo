// ===== Preferências, resumo da manhã e revisão da semana =====
function savePreferences() {
  localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(userPreferences));
  syncStateToCloud();
  syncPushRemindersSoon();
}

function overdueTasks() {
  const todayIso = today();
  return tasks.filter((t) => !t.done && t.date && t.date < todayIso)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || ""));
}

function pendingReviewsOn(iso) {
  let count = 0;
  studiesState.reviewTopics.forEach((topic) => topic.reviews.forEach((r) => { if (!r.done && r.dueDate === iso) count++; }));
  return count;
}

// Resumo da manhã: para cada um dos próximos 7 dias com algo marcado, uma
// notificação no horário escolhido com tarefas, revisões, contas e chuva.
function buildMorningSummaryReminders(now) {
  const time = userPreferences.morningSummary;
  if (!time) return [];
  const [hh, mm] = time.split(":").map(Number);
  const items = [];
  const relativeBuckets = ["Hoje", "Amanhã", "Depois de Amanhã"];
  for (let i = 0; i < 7; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh, mm);
    if (at.getTime() <= now.getTime()) continue;
    const iso = toIsoDate(at);
    const dayTasks = tasks.filter((t) => !t.done && (t.date ? t.date === iso : relativeBuckets[i] && t.bucket === relativeBuckets[i]))
      .sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
    const reviews = pendingReviewsOn(iso) + (i === 0 ? studiesState.reviewTopics.reduce((n, topic) => n + topic.reviews.filter((r) => !r.done && r.dueDate && r.dueDate < iso).length, 0) : 0);
    const monthKey = iso.slice(0, 7);
    const month = financeState.months.find((m) => m.key === monthKey);
    const bills = month ? month.fixed.filter((e) => e.dueDay && !e.paid && toIsoDate(dueDateFor(monthKey, e.dueDay)) === iso) : [];
    const forecast = weatherData && Array.isArray(weatherData.forecast)
      ? weatherData.forecast.find((f) => String(f.date || "").slice(0, 10) === iso)
      : null;
    const rain = forecast && Number(forecast.rainProbability) >= 40 ? Number(forecast.rainProbability) : 0;
    // Eventos da agenda Google que não vieram de tarefas do Ritmo.
    const googleEvents = gcalEventsOn(iso);
    const workouts = workoutPlansOn(at).filter((p) => workoutPlanStatus(p, iso).state === "pending");
    if (!dayTasks.length && !reviews && !bills.length && !rain && !googleEvents.length && !workouts.length) continue;

    const lines = [];
    if (googleEvents.length) {
      lines.push("📅 " + googleEvents.slice(0, 3).map((ev) => (ev.allDay ? "" : ev.time + " ") + ev.title).join(" · ") + (googleEvents.length > 3 ? ` e mais ${googleEvents.length - 3}` : ""));
    }
    if (dayTasks.length) {
      const names = dayTasks.slice(0, 3).map((t) => (t.time ? t.time + " " : "") + t.title);
      lines.push(names.join(" · ") + (dayTasks.length > 3 ? ` e mais ${dayTasks.length - 3}` : ""));
    }
    if (workouts.length) lines.push("🏋️ " + workouts.map((p) => (p.time ? p.time + " " : "") + p.name).join(" · "));
    if (reviews) lines.push(`🔁 ${reviews === 1 ? "1 revisão" : reviews + " revisões"}`);
    if (bills.length) lines.push("💸 Vence hoje: " + bills.map((b) => b.name || "conta").join(", "));
    if (rain) lines.push(`🌧 ${rain}% de chuva${forecast.max != null ? `, máx. ${Math.round(forecast.max)}°` : ""}`);
    const title = dayTasks.length
      ? `☀️ Bom dia! ${dayTasks.length === 1 ? "1 tarefa" : dayTasks.length + " tarefas"} para hoje`
      : "☀️ Bom dia! Seu dia";
    items.push({ taskId: "morning-summary-" + iso, title, body: lines.join("\n"), fireAt: at });
  }
  return items;
}

function buildWeeklyReviewReminders(now) {
  const time = userPreferences.weeklyReviewTime;
  if (!time) return [];
  const [hh, mm] = time.split(":").map(Number);
  for (let i = 0; i < 8; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh, mm);
    if (at.getDay() !== userPreferences.weeklyReviewDay || at.getTime() <= now.getTime()) continue;
    const iso = toIsoDate(at);
    if (userPreferences.lastWeeklyReview === iso) continue; // já revisou nesse dia
    const overdue = overdueTasks().length;
    const end = toIsoDate(new Date(at.getFullYear(), at.getMonth(), at.getDate() + 7));
    const nextWeek = tasks.filter((t) => !t.done && t.date && t.date > iso && t.date <= end).length;
    return [{
      taskId: "weekly-review-" + iso,
      title: "🗓 Hora da revisão da semana",
      body: [overdue ? `${overdue} ${overdue === 1 ? "tarefa atrasada" : "tarefas atrasadas"}` : "Nada atrasado", `${nextWeek} ${nextWeek === 1 ? "tarefa" : "tarefas"} na próxima semana`].join(" · ") + "\nToque para revisar e reagendar.",
      fireAt: at
    }];
  }
  return [];
}

// ---- Painel de lembretes ----
function openRemindersPanel() {
  renderRemindersPanel();
  $("#remindersBackdrop")?.classList.remove("hidden");
  $(".sidebar")?.classList.remove("open");
}
function closeRemindersPanel() {
  $("#remindersBackdrop")?.classList.add("hidden");
}
function renderRemindersPanel() {
  const panel = $("#remindersBackdrop");
  if (!panel) return;
  const enabled = isPushEnabledHere();
  $("#remindersDeviceState").textContent = enabled
    ? "Ativados neste aparelho. Chegam mesmo com o app fechado."
    : pushSupportedHere()
      ? "Desativados neste aparelho. Os avisos só aparecem com o app aberto."
      : (isIosDevice() ? "No iPhone, instale o Ritmo na Tela de Início para ativar." : "Este navegador não recebe notificações push.");
  $("#remindersDeviceState").classList.toggle("on", enabled);
  $("#remindersToggleDevice").textContent = enabled ? "Desativar neste aparelho" : "Ativar neste aparelho";
  $("#remindersTestBtn").classList.toggle("hidden", !enabled);
  const morningOn = Boolean(userPreferences.morningSummary);
  $("#morningSummaryOn").checked = morningOn;
  $("#morningSummaryTime").value = userPreferences.morningSummary || "07:00";
  $("#morningSummaryTime").disabled = !morningOn;
  $("#monthPortraitOn").checked = userPreferences.monthPortrait;
  const weeklyOn = Boolean(userPreferences.weeklyReviewTime);
  $("#weeklyReviewOn").checked = weeklyOn;
  $("#weeklyReviewDay").value = String(userPreferences.weeklyReviewDay);
  $("#weeklyReviewTime").value = userPreferences.weeklyReviewTime || "18:00";
  $("#weeklyReviewDay").disabled = !weeklyOn;
  $("#weeklyReviewTime").disabled = !weeklyOn;
  updatePushButton();
}
function initRemindersPanel() {
  $("#pushBtn")?.addEventListener("click", openRemindersPanel);
  $("#remindersClose")?.addEventListener("click", closeRemindersPanel);
  $("#remindersBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeRemindersPanel(); });
  $("#remindersToggleDevice")?.addEventListener("click", async () => {
    if (isPushEnabledHere()) await disablePushReminders();
    else await enablePushReminders();
    renderRemindersPanel();
  });
  $("#remindersTestBtn")?.addEventListener("click", async () => {
    try {
      const result = await callPushFunction({ action: "test" });
      showToast(result.sent ? "Notificação de teste enviada" : "Nenhum aparelho recebeu o teste");
    } catch (error) {
      alert("Não foi possível enviar o teste: " + (error.message || error));
    }
  });
  $("#morningSummaryOn")?.addEventListener("change", (e) => {
    userPreferences.morningSummary = e.target.checked ? ($("#morningSummaryTime").value || "07:00") : "";
    savePreferences(); renderRemindersPanel();
  });
  $("#morningSummaryTime")?.addEventListener("change", (e) => {
    if (!e.target.value) return;
    userPreferences.morningSummary = e.target.value;
    savePreferences();
    showToast(`Resumo da manhã às ${e.target.value}`);
  });
  $("#weeklyReviewOn")?.addEventListener("change", (e) => {
    userPreferences.weeklyReviewTime = e.target.checked ? ($("#weeklyReviewTime").value || "18:00") : "";
    savePreferences(); renderRemindersPanel();
  });
  $("#weeklyReviewDay")?.addEventListener("change", (e) => {
    userPreferences.weeklyReviewDay = Number(e.target.value);
    savePreferences(); render();
  });
  $("#weeklyReviewTime")?.addEventListener("change", (e) => {
    if (!e.target.value) return;
    userPreferences.weeklyReviewTime = e.target.value;
    savePreferences();
  });
  $("#remindersOpenWeekly")?.addEventListener("click", () => { closeRemindersPanel(); openWeeklyReview(); });
  $("#monthPortraitOn")?.addEventListener("change", (e) => {
    userPreferences.monthPortrait = e.target.checked;
    savePreferences();
  });
}

// ---- Revisão da semana ----
let weeklySelected = new Set();

function openWeeklyReview() {
  weeklySelected = new Set();
  renderWeeklyReview();
  $("#weeklyReviewBackdrop")?.classList.remove("hidden");
  $(".sidebar")?.classList.remove("open");
}
function closeWeeklyReview() {
  $("#weeklyReviewBackdrop")?.classList.add("hidden");
}
function nextWeekdayIso(weekday) {
  const d = new Date();
  const delta = ((weekday - d.getDay() + 7) % 7) || 7;
  return toIsoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta));
}
function renderWeeklyReview() {
  const body = $("#weeklyReviewBody");
  if (!body) return;
  const todayIso = today();
  const weekAgo = Date.now() - 7 * 86400000;
  const doneWeek = tasks.filter((t) => t.done && t.completedAt && t.completedAt >= weekAgo).length;
  const overdue = overdueTasks();
  weeklySelected = new Set([...weeklySelected].filter((id) => overdue.some((t) => t.id === id)));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() + i + 1);
    const iso = toIsoDate(d);
    return { iso, label: new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric" }).format(d).replace(".", ""), items: tasks.filter((t) => !t.done && t.date === iso) };
  });
  const nextWeekCount = days.reduce((n, d) => n + d.items.length, 0);
  const maxDay = Math.max(1, ...days.map((d) => d.items.length));
  const allSelected = overdue.length > 0 && weeklySelected.size === overdue.length;

  body.innerHTML = `
    <div class="weekly-stats">
      <div><b>${doneWeek}</b><span>${doneWeek === 1 ? "concluída" : "concluídas"} nos últimos 7 dias</span></div>
      <div class="${overdue.length ? "alert" : ""}"><b>${overdue.length}</b><span>${overdue.length === 1 ? "atrasada" : "atrasadas"}</span></div>
      <div><b>${nextWeekCount}</b><span>nos próximos 7 dias</span></div>
    </div>

    <section class="weekly-section">
      <div class="weekly-section-head">
        <h3>Atrasadas</h3>
        ${overdue.length ? `<button type="button" class="weekly-link" data-weekly="select-all">${allSelected ? "Desmarcar todas" : "Selecionar todas"}</button>` : ""}
      </div>
      ${overdue.length ? `
        <ul class="weekly-list">${overdue.map((t) => `
          <li><label class="weekly-item">
            <input type="checkbox" data-weekly-task="${escapeHtml(t.id)}" ${weeklySelected.has(t.id) ? "checked" : ""} />
            <span class="weekly-title">${escapeHtml(t.title)}</span>
            <small>${escapeHtml(formatFullDate(t.date))}${t.time ? " · " + escapeHtml(t.time) : ""}${t.bucket && t.bucket !== "Feito!" ? " · " + escapeHtml(t.bucket) : ""}</small>
          </label></li>`).join("")}</ul>
        <div class="weekly-actions${weeklySelected.size ? "" : " is-idle"}">
          <span>${weeklySelected.size ? `${weeklySelected.size} selecionada${weeklySelected.size === 1 ? "" : "s"}` : "Selecione para agir em lote"}</span>
          <button type="button" class="secondary-button" data-weekly="today" ${weeklySelected.size ? "" : "disabled"}>Para hoje</button>
          <button type="button" class="secondary-button" data-weekly="tomorrow" ${weeklySelected.size ? "" : "disabled"}>Amanhã</button>
          <button type="button" class="secondary-button" data-weekly="monday" ${weeklySelected.size ? "" : "disabled"}>Segunda</button>
          <label class="weekly-date">Outra data <input type="date" id="weeklyDateInput" min="${todayIso}" ${weeklySelected.size ? "" : "disabled"} /></label>
          <button type="button" class="secondary-button" data-weekly="done" ${weeklySelected.size ? "" : "disabled"}>Concluir</button>
          <button type="button" class="delete-button" data-weekly="delete" ${weeklySelected.size ? "" : "disabled"}>Excluir</button>
        </div>`
        : `<p class="weekly-empty">Nada atrasado. 🎉</p>`}
    </section>

    <section class="weekly-section">
      <div class="weekly-section-head"><h3>Próximos 7 dias</h3></div>
      <div class="weekly-days">${days.map((d) => `
        <div class="weekly-day">
          <span class="weekly-day-label">${escapeHtml(d.label)}</span>
          <div class="weekly-day-bar"><span style="width:${(d.items.length / maxDay) * 100}%"></span></div>
          <span class="weekly-day-count">${d.items.length}</span>
          <small>${d.items.slice(0, 2).map((t) => escapeHtml((t.time ? t.time + " " : "") + t.title)).join(" · ")}${d.items.length > 2 ? ` e mais ${d.items.length - 2}` : ""}</small>
        </div>`).join("")}</div>
    </section>`;
}
function applyWeeklyAction(action, dateIso) {
  const selected = tasks.filter((t) => weeklySelected.has(t.id));
  if (!selected.length) return;
  if (action === "delete") {
    if (!confirm(`Excluir ${selected.length} ${selected.length === 1 ? "tarefa" : "tarefas"}?`)) return;
    tasks = tasks.filter((t) => !weeklySelected.has(t.id));
    showToast(`${selected.length} excluída${selected.length === 1 ? "" : "s"}`);
  } else if (action === "done") {
    selected.forEach((t) => {
      t.done = true;
      t.lastBucket = t.bucket;
      t.bucket = "Feito!";
      onTaskCompleted(t);
    });
    showToast(`${selected.length} concluída${selected.length === 1 ? "" : "s"}`);
  } else {
    const target = dateIso || (action === "today" ? today() : action === "tomorrow" ? inDays(1) : nextWeekdayIso(1));
    selected.forEach((t) => {
      t.date = target;
      if (["Amanhã", "Depois de Amanhã"].includes(t.bucket)) t.bucket = "Caixa de entrada";
    });
    showToast(`${selected.length} reagendada${selected.length === 1 ? "" : "s"} para ${formatFullDate(target)}`);
  }
  weeklySelected = new Set();
  save();
  render();
  renderWeeklyReview();
}
function initWeeklyReview() {
  $("#weeklyReviewClose")?.addEventListener("click", closeWeeklyReview);
  $("#weeklyReviewBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeWeeklyReview(); });
  $("#weeklyReviewFinish")?.addEventListener("click", () => {
    userPreferences.lastWeeklyReview = today();
    savePreferences();
    closeWeeklyReview();
    render();
    showToast("Revisão da semana concluída ✨");
  });
  const body = $("#weeklyReviewBody");
  body?.addEventListener("change", (e) => {
    if (e.target.dataset.weeklyTask) {
      if (e.target.checked) weeklySelected.add(e.target.dataset.weeklyTask);
      else weeklySelected.delete(e.target.dataset.weeklyTask);
      renderWeeklyReview();
    } else if (e.target.id === "weeklyDateInput" && e.target.value) {
      applyWeeklyAction("date", e.target.value);
    }
  });
  body?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-weekly]");
    if (!btn) return;
    if (btn.dataset.weekly === "select-all") {
      const overdue = overdueTasks();
      weeklySelected = weeklySelected.size === overdue.length ? new Set() : new Set(overdue.map((t) => t.id));
      renderWeeklyReview();
      return;
    }
    applyWeeklyAction(btn.dataset.weekly);
  });
  $("#weeklyBannerOpen")?.addEventListener("click", openWeeklyReview);
}
// Chamada no render da tela Hoje: aparece no dia da revisão (se ainda não
// foi feita) ou quando há muitas tarefas atrasadas escondidas.
function renderWeeklyBanner() {
  const banner = $("#weeklyBanner");
  if (!banner) return;
  const overdue = overdueTasks().length;
  const isReviewDay = Boolean(userPreferences.weeklyReviewTime) && new Date().getDay() === userPreferences.weeklyReviewDay && userPreferences.lastWeeklyReview !== today();
  const show = currentView === "today" && (isReviewDay || overdue >= 3);
  banner.classList.toggle("hidden", !show);
  if (!show) return;
  $("#weeklyBannerText").textContent = isReviewDay
    ? `Hoje é dia da revisão da semana${overdue ? ` · ${overdue} ${overdue === 1 ? "tarefa atrasada" : "tarefas atrasadas"}` : ""}.`
    : `${overdue} tarefas com data que já passou não aparecem em Hoje.`;
}

