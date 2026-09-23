// ===== Cartão "Seu dia" (tela Hoje) =====
// Junta num lugar só o que está espalhado por várias telas: treino do dia,
// rotina de skin care, perfume sugerido, hábitos dos desafios, revisões que
// vencem e contas e parcelas do dia, com os botões para resolver ali mesmo.
function yourDayItems() {
  const iso = today();
  const now = new Date();
  const items = [];

  workoutPlansOn(now).forEach((plan) => {
    const status = workoutPlanStatus(plan, iso);
    if (status.state === "skipped") return;
    items.push({
      icon: WORKOUT_TYPE_ICONS[plan.type] || "💪",
      text: plan.name + (plan.time ? " às " + plan.time : ""),
      done: status.state === "done",
      doneText: "Treino feito",
      action: status.state === "done" ? null : { label: "Registrar treino", yd: "workout", id: plan.id }
    });
  });

  [["am", "☀️", "Rotina da manhã"], ["pm", "🌙", "Rotina da noite"]].forEach(([period, icon, label]) => {
    const steps = beautyStepsFor(period, now);
    if (!steps.length) return;
    const done = beautyDoneIds(iso);
    const count = steps.filter((s) => done.includes(s.id)).length;
    const complete = count === steps.length;
    items.push({
      icon,
      text: `${label} · ${count}/${steps.length}`,
      done: complete,
      doneText: label + " completa",
      action: complete ? null : { label: "Marquei a rotina", yd: "routine", id: period }
    });
  });

  const wornToday = beautyState.perfumes.find((p) => p.wears.includes(iso));
  if (wornToday) {
    items.push({ icon: "🌸", done: true, doneText: "Perfume de hoje: " + wornToday.name });
  } else {
    const suggestion = perfumeSuggestions();
    const pick = suggestion.list[0];
    if (pick) {
      items.push({
        icon: "🌸",
        text: `Perfume: ${pick.name} · dia de ${suggestion.band.label}, ${Math.round(suggestion.temp)}°${suggestion.fromDay ? " de média" : ""}`,
        action: { label: "Usei hoje", yd: "perfume", id: pick.id }
      });
    }
  }

  challengeState.forEach((c) => {
    if (challengeStatus(c, iso) !== "active" || !challengeOnDay(c, iso)) return;
    const due = challengeDueHabits(c, iso);
    // Hábito "x vezes por semana" só entra quando a semana depende de hoje.
    const weekly = challengeWeeklyPending(c, iso, true);
    if (!due.length && !weekly.length) return;
    const complete = (!due.length || challengeDayPerfect(c, iso)) && !weekly.length;
    const parts = [];
    if (due.length) parts.push(`${challengeDoneCount(c, iso)}/${due.length}`);
    if (weekly.length) parts.push(weekly.map((h) => h.title).join(" · ") + " (da semana)");
    items.push({
      icon: challengeArea(c.area).icon,
      text: `${c.title} · ${parts.join(" · ")}`,
      done: complete,
      doneText: `${c.title}: dia cumprido`,
      alert: weekly.length > 0,
      action: complete ? null : { label: "Marcar", yd: "challenge", id: c.id }
    });
  });

  (studiesState.studyPlans || []).forEach((plan) => {
    const status = studyPlanStatus(plan);
    const exam = studyLibState.exams.find((e) => e.id === plan.examId);
    if (!exam || (!status.todayTasks.length && !status.behind)) return;
    const names = status.todayTasks.slice(0, 2).map((t) => t.title).join(" · ") + (status.todayTasks.length > 2 ? ` e mais ${status.todayTasks.length - 2}` : "");
    items.push({
      icon: "📚",
      text: (names ? "Estudar: " + names : exam.name) + (status.behind ? ` (${plural(status.behind, "atrasado", "atrasados")})` : ""),
      alert: status.behind > 0,
      action: { label: "Estudar", yd: "study" }
    });
  });

  const dueToday = pendingReviewsOn(iso);
  const overdue = studiesState.reviewTopics.reduce((n, topic) => n + topic.reviews.filter((r) => !r.done && r.dueDate && r.dueDate < iso).length, 0);
  if (dueToday || overdue) {
    items.push({
      icon: "🔁",
      text: plural(dueToday + overdue, "revisão", "revisões") + (overdue ? ` (${plural(overdue, "atrasada", "atrasadas")})` : ""),
      action: { label: "Revisar", yd: "reviews" }
    });
  }

  const month = financeState.months.find((m) => m.key === currentMonthKey());
  if (month) {
    month.fixed.forEach((e) => {
      if (!e.dueDay || e.paid) return;
      const due = toIsoDate(dueDateFor(month.key, e.dueDay));
      if (due > iso) return;
      items.push({
        icon: "💸",
        text: `${e.name || "Conta"} · ${formatMoney(e.value)} ${due === iso ? "vence hoje" : "venceu " + formatShortDate(due)}`,
        alert: due < iso,
        action: { label: "Paguei", yd: "bill", id: e.id }
      });
    });
  }
  (financeState.debts || []).forEach((d) => {
    const days = debtDueDays(d);
    if (days === null || days > 0 || !d.installment || debtMatchingFixed(d, month)) return;
    items.push({
      icon: "🧾",
      text: `Parcela ${d.name} · ${formatMoney(d.installment)} ${days === 0 ? "vence hoje" : "atrasada"}`,
      alert: days < 0,
      action: { label: "Paguei", yd: "debt", id: d.id }
    });
  });

  return items;
}

function renderYourDay() {
  const card = $("#yourDayCard");
  if (!card) return;
  const items = currentView === "today" && passwordReady ? yourDayItems() : [];
  card.classList.toggle("hidden", !items.length);
  if (!items.length) { card.innerHTML = ""; return; }
  const pending = items.filter((i) => !i.done).length;
  card.innerHTML = `
    <header class="yd-head">
      <span class="focus-label">SEU DIA</span>
      <small>${pending ? plural(pending, "coisa para resolver", "coisas para resolver") : "Tudo em dia ✨"}</small>
    </header>
    <ul class="yd-list">${items.map((i) => `
      <li class="yd-item${i.done ? " done" : ""}${i.alert ? " alert" : ""}">
        <span class="yd-icon" aria-hidden="true">${i.done ? "✓" : i.icon}</span>
        <span class="yd-text">${escapeHtml(i.done ? i.doneText : i.text)}</span>
        ${i.action ? `<button type="button" class="yd-btn" data-yd="${i.action.yd}"${i.action.id ? ` data-id="${escapeHtml(i.action.id)}"` : ""}>${escapeHtml(i.action.label)}</button>` : ""}
      </li>`).join("")}</ul>`;
}

function initYourDay() {
  $("#yourDayCard")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-yd]");
    if (!btn) return;
    const id = btn.dataset.id || "";
    const iso = today();
    switch (btn.dataset.yd) {
      case "workout": {
        const plan = workoutState.plans.find((p) => p.id === id);
        openWorkoutLogModal({ plan });
        return;
      }
      case "routine": {
        const done = new Set(beautyDoneIds(iso));
        beautyStepsFor(id, new Date()).forEach((s) => done.add(s.id));
        beautyState.routineLog[iso] = [...done];
        saveBeauty();
        updateBeautyNavCount();
        showToast("Rotina completa ✨");
        break;
      }
      case "perfume": {
        const p = beautyState.perfumes.find((x) => x.id === id);
        if (!p) return;
        if (!p.wears.includes(iso)) p.wears = [...p.wears, iso].sort();
        saveBeauty();
        showToast(`Marcado: ${p.name} hoje`);
        break;
      }
      case "challenge":
        openChallengeView(id);
        return;
      case "reviews":
        openDeepLink("revisoes");
        return;
      case "study":
        currentView = "studies";
        render();
        setStudiesTab("tasks");
        return;
      case "bill": {
        const month = financeState.months.find((m) => m.key === currentMonthKey());
        const entry = month && month.fixed.find((e) => e.id === id);
        if (!entry) return;
        entry.paid = true;
        saveFinance();
        showToast(`"${entry.name || "Conta"}" marcada como paga`);
        break;
      }
      case "debt": {
        const debt = (financeState.debts || []).find((d) => d.id === id);
        if (debt) openDebtPayModal(debt);
        return;
      }
      default:
        return;
    }
    renderYourDay();
  });
}
