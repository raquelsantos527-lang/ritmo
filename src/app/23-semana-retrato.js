// ===== Minha semana e Retrato do mês =====
let overviewWeekOffset = 0; // 0 = semana atual, -1 = anterior...
let portraitMonthKey = "";

function isoOfDate(d) { return toIsoDate(d); }
function dateOfIso(iso) { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); }
function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
function rangeDays(startIso, endIso) {
  const days = [];
  for (let d = dateOfIso(startIso); isoOfDate(d) <= endIso; d.setDate(d.getDate() + 1)) days.push(isoOfDate(d));
  return days;
}
function formatMinutes(total) {
  const h = Math.floor(total / 60);
  const m = Math.round(total % 60);
  return h ? `${h}h${m ? String(m).padStart(2, "0") : ""}` : `${m} min`;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Números de um período. Datas em "AAAA-MM-DD" (inclusivas).
function periodStats(startIso, endIso) {
  const startMs = dateOfIso(startIso).getTime();
  const endMs = dateOfIso(endIso).getTime() + 86400000;
  const days = rangeDays(startIso, endIso);
  const doneTasks = tasks.filter((t) => t.done && t.completedAt >= startMs && t.completedAt < endMs);
  const doneByDay = days.map((iso) => doneTasks.filter((t) => isoOfDate(new Date(t.completedAt)) === iso).length);
  const pendingInRange = tasks.filter((t) => !t.done && t.date && t.date >= startIso && t.date <= endIso);
  const byList = {};
  doneTasks.forEach((t) => { const list = t.lastBucket || "Sem lista"; byList[list] = (byList[list] || 0) + 1; });

  const focusByDay = days.map((iso) => studiesState.pomodoroLog.filter((p) => p.date === iso).reduce((n, p) => n + p.minutes, 0));
  let reviewsDone = 0;
  let reviewsPending = 0;
  studiesState.reviewTopics.forEach((topic) => topic.reviews.forEach((r) => {
    const at = r.completedAt ? Date.parse(r.completedAt) : NaN;
    if (r.done && at >= startMs && at < endMs) reviewsDone++;
    if (!r.done && r.dueDate >= startIso && r.dueDate <= endIso) reviewsPending++;
  }));
  const topicsCreated = studiesState.reviewTopics.filter((t) => { const at = Date.parse(t.createdAt); return at >= startMs && at < endMs; }).length;

  const routine = (period) => days.map((iso) => {
    const steps = beautyStepsFor(period, dateOfIso(iso));
    if (!steps.length) return null;
    return beautyPeriodComplete(period, iso);
  });
  const wears = {};
  beautyState.perfumes.forEach((p) => {
    const n = p.wears.filter((w) => w >= startIso && w <= endIso).length;
    if (n) wears[p.name] = n;
  });
  const topPerfume = Object.entries(wears).sort((a, b) => b[1] - a[1])[0] || null;
  const productsOpened = beautyState.products.filter((p) => p.openedAt >= startIso && p.openedAt <= endIso).length;

  const workoutLogs = workoutState.logs.filter((l) => l.date >= startIso && l.date <= endIso);
  const workoutMinutesByDay = days.map((iso) => workoutLogs.filter((l) => l.date === iso).reduce((n, l) => n + l.minutes, 0));
  const workoutPlanned = days.reduce((n, iso) => n + workoutPlansOn(dateOfIso(iso)).length, 0);

  return {
    days, doneTasks: doneTasks.length, doneByDay, pending: pendingInRange.length, byList,
    focusMinutes: focusByDay.reduce((a, b) => a + b, 0), focusByDay, reviewsDone, reviewsPending, topicsCreated,
    routineAm: routine("am"), routinePm: routine("pm"),
    perfumeWears: Object.values(wears).reduce((a, b) => a + b, 0), topPerfume, productsOpened,
    workoutsDone: workoutLogs.length, workoutPlanned, workoutMinutesByDay,
    workoutMinutes: workoutLogs.reduce((n, l) => n + l.minutes, 0),
    workoutDays: new Set(workoutLogs.map((l) => l.date)).size,
    workoutLoadUps: workoutLoadIncreases(startIso, endIso)
  };
}

function financeStatsFor(monthKey) {
  const month = financeState.months.find((m) => m.key === monthKey);
  if (!month) return null;
  const fixed = sumEntries(month.fixed);
  const variable = sumEntries(month.variable);
  const income = Number(month.income) || 0;
  const spent = categorySpending(month);
  const categories = Object.entries(spent).sort((a, b) => b[1] - a[1]);
  const budgets = financeState.budgets || {};
  const overBudget = categories.filter(([cat, value]) => budgets[cat] && value > budgets[cat]).map(([cat]) => cat);
  return { month, income, fixed, variable, total: fixed + variable, remain: income - fixed - variable, categories, overBudget, paidFixed: month.fixed.filter((e) => e.paid).length };
}

function miniBars(values, labels, format) {
  const max = Math.max(1, ...values);
  return `<div class="ov-bars">${values.map((v, i) => `
    <div class="ov-bar-col" title="${escapeHtml(labels[i] + ": " + format(v))}">
      <div class="ov-bar-track"><span style="height:${Math.round((v / max) * 100)}%"></span></div>
      <small>${escapeHtml(labels[i])}</small>
    </div>`).join("")}</div>`;
}
function routineDots(values, labels) {
  return `<div class="ov-dots">${values.map((v, i) => `<span class="ov-dot ${v === null ? "off" : v ? "on" : ""}" title="${escapeHtml(labels[i])}: ${v === null ? "sem passos" : v ? "completa" : "incompleta"}">${escapeHtml(labels[i].charAt(0))}</span>`).join("")}</div>`;
}

function renderOverview() {
  const section = $("#overviewSection");
  if (!section) return;
  const monday = mondayOf(new Date());
  monday.setDate(monday.getDate() + overviewWeekOffset * 7);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const startIso = isoOfDate(monday);
  const endIso = isoOfDate(sunday);
  const s = periodStats(startIso, endIso);
  const labels = s.days.map((iso) => new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(dateOfIso(iso)).replace(".", ""));
  const fmtDay = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" });
  const isCurrent = overviewWeekOffset === 0;
  const overdue = isCurrent ? overdueTasks().length : 0;
  const monthKey = startIso.slice(0, 7) === endIso.slice(0, 7) || !isCurrent ? endIso.slice(0, 7) : currentMonthKey();
  const fin = financeStatsFor(isCurrent ? currentMonthKey() : monthKey);
  const billsWeek = fin ? fin.month.fixed.filter((e) => e.dueDay && e.value >= 0).map((e) => ({ e, due: isoOfDate(dueDateFor(fin.month.key, e.dueDay)) })).filter((b) => b.due >= startIso && b.due <= endIso).sort((a, b) => a.due.localeCompare(b.due)) : [];
  const amDays = s.routineAm.filter(Boolean).length;
  const pmDays = s.routinePm.filter(Boolean).length;
  const hasRoutine = s.routineAm.some((v) => v !== null) || s.routinePm.some((v) => v !== null);

  section.innerHTML = `
    <div class="ov-head">
      <div class="ov-nav">
        <button type="button" class="icon-button" data-ov="prev" aria-label="Semana anterior">‹</button>
        <div><h2>${escapeHtml(fmtDay.format(monday))} – ${escapeHtml(fmtDay.format(sunday))}</h2><p>${isCurrent ? "Esta semana" : overviewWeekOffset === -1 ? "Semana passada" : plural(Math.abs(overviewWeekOffset), "semana atrás", "semanas atrás")}</p></div>
        <button type="button" class="icon-button" data-ov="next" aria-label="Próxima semana" ${isCurrent ? "disabled" : ""}>›</button>
        ${isCurrent ? "" : `<button type="button" class="ov-link" data-ov="today">Voltar para esta semana</button>`}
      </div>
      <button type="button" class="secondary-button" data-ov="portrait">📸 Retrato do mês</button>
    </div>

    <div class="ov-grid">
      <article class="ov-card">
        <header><h3>Tarefas</h3>${overdue ? `<button type="button" class="ov-chip alert" data-ov="weekly">${plural(overdue, "atrasada", "atrasadas")}</button>` : ""}</header>
        <div class="ov-big"><b>${s.doneTasks}</b><span>${s.doneTasks === 1 ? "concluída" : "concluídas"}</span></div>
        <p class="ov-sub">${plural(s.pending, "pendente com data nesta semana", "pendentes com data nesta semana")}</p>
        ${miniBars(s.doneByDay, labels, (v) => plural(v, "concluída", "concluídas"))}
      </article>

      <article class="ov-card">
        <header><h3>Estudos</h3></header>
        <div class="ov-big"><b>${formatMinutes(s.focusMinutes)}</b><span>de foco no Pomodoro</span></div>
        <p class="ov-sub">${plural(s.reviewsDone, "revisão feita", "revisões feitas")} · ${plural(s.reviewsPending, "pendente", "pendentes")} na semana</p>
        ${miniBars(s.focusByDay, labels, formatMinutes)}
      </article>

      <article class="ov-card">
        <header><h3>Finanças</h3>${fin ? `<span class="ov-muted">${escapeHtml(fin.month.label)}</span>` : ""}</header>
        ${fin ? `
          <div class="ov-big"><b>${escapeHtml(formatMoney(fin.total))}</b><span>gastos no mês${fin.income ? ` de ${escapeHtml(formatMoney(fin.income))}` : ""}</span></div>
          ${fin.income ? `<div class="ov-progress ${fin.total > fin.income ? "over" : ""}"><span style="width:${Math.min(100, (fin.total / fin.income) * 100)}%"></span></div>` : ""}
          ${billsWeek.length ? `<ul class="ov-list">${billsWeek.map(({ e, due }) => `<li><span>${escapeHtml(e.name || "Conta")} <small>${escapeHtml(fmtDay.format(dateOfIso(due)))}</small></span><b class="${e.paid ? "ok" : due < today() ? "alert" : ""}">${e.paid ? "paga" : escapeHtml(formatMoney(e.value))}</b></li>`).join("")}</ul>`
            : `<p class="ov-sub">Nenhuma conta com vencimento nesta semana.</p>`}
          ${fin.overBudget.length ? `<p class="ov-sub alert">Acima do orçamento: ${escapeHtml(fin.overBudget.join(", "))}</p>` : ""}`
          : `<p class="ov-sub">Sem dados de Finanças neste mês.</p>`}
      </article>

      <article class="ov-card">
        <header><h3>Treinos</h3>${s.workoutPlanned ? `<span class="ov-muted">${plural(s.workoutPlanned, "planejado", "planejados")}</span>` : ""}</header>
        ${s.workoutsDone || s.workoutPlanned ? `
          <div class="ov-big"><b>${s.workoutsDone}</b><span>${s.workoutsDone === 1 ? "treino feito" : "treinos feitos"}${s.workoutMinutes ? ` · ${escapeHtml(formatMinutes(s.workoutMinutes))}` : ""}</span></div>
          ${miniBars(s.workoutMinutesByDay, labels, formatMinutes)}
          ${s.workoutLoadUps.length ? `<p class="ov-sub">Carga subiu: ${s.workoutLoadUps.slice(0, 3).map((u) => `<b>${escapeHtml(u.name)}</b> ${escapeHtml(u.from)} → ${escapeHtml(u.to)}`).join(" · ")}</p>` : ""}`
          : `<p class="ov-sub">Monte seu cronograma em Treinos para acompanhar aqui.</p>`}
      </article>

      <article class="ov-card">
        <header><h3>Beleza</h3></header>
        ${hasRoutine ? `
          <div class="ov-routine"><span>☀ Manhã</span>${routineDots(s.routineAm, labels)}<b>${amDays}/7</b></div>
          <div class="ov-routine"><span>🌙 Noite</span>${routineDots(s.routinePm, labels)}<b>${pmDays}/7</b></div>` : `<p class="ov-sub">Monte sua rotina em Beleza para acompanhar aqui.</p>`}
        <p class="ov-sub">${s.perfumeWears ? `${plural(s.perfumeWears, "uso de perfume", "usos de perfume")}${s.topPerfume ? ` · mais usado: ${escapeHtml(s.topPerfume[0])}` : ""}` : "Nenhum perfume marcado como usado."}</p>
      </article>
    </div>`;
}

function initOverview() {
  $("#overviewSection")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ov]");
    if (!btn) return;
    const action = btn.dataset.ov;
    if (action === "prev") overviewWeekOffset--;
    if (action === "next") overviewWeekOffset = Math.min(0, overviewWeekOffset + 1);
    if (action === "today") overviewWeekOffset = 0;
    if (action === "weekly") return openWeeklyReview();
    if (action === "portrait") return openPortrait();
    renderOverview();
  });
  $("#portraitClose")?.addEventListener("click", closePortrait);
  $("#portraitBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closePortrait(); });
  $("#portraitPrint")?.addEventListener("click", () => window.print());
  $("#portraitMonths")?.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-portrait-month]");
    if (!chip) return;
    portraitMonthKey = chip.dataset.portraitMonth;
    renderPortrait();
  });
}

// ---- Retrato do mês ----
function computePortrait(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const startIso = `${monthKey}-01`;
  const endIso = isoOfDate(new Date(y, m, 0));
  const s = periodStats(startIso, endIso);
  const fin = financeStatsFor(monthKey);
  const busiestIndex = s.doneByDay.indexOf(Math.max(...s.doneByDay));
  return {
    monthKey,
    label: monthLabelFor(monthKey),
    tasksDone: s.doneTasks,
    busiestDay: s.doneTasks ? s.days[busiestIndex] : "",
    busiestCount: s.doneTasks ? s.doneByDay[busiestIndex] : 0,
    topLists: Object.entries(s.byList).sort((a, b) => b[1] - a[1]).slice(0, 3),
    focusMinutes: s.focusMinutes,
    focusDays: s.focusByDay.filter((v) => v > 0).length,
    reviewsDone: s.reviewsDone,
    topicsCreated: s.topicsCreated,
    routineAmDays: s.routineAm.filter(Boolean).length,
    routinePmDays: s.routinePm.filter(Boolean).length,
    routineDays: s.days.length,
    perfumeWears: s.perfumeWears,
    topPerfume: s.topPerfume,
    productsOpened: s.productsOpened,
    workoutsDone: s.workoutsDone,
    workoutMinutes: s.workoutMinutes,
    workoutDays: s.workoutDays,
    workoutPlanned: s.workoutPlanned,
    workoutLoadUps: s.workoutLoadUps,
    finance: fin ? {
      income: fin.income, fixed: fin.fixed, variable: fin.variable, total: fin.total, remain: fin.remain,
      topCategories: fin.categories.slice(0, 3), overBudget: fin.overBudget, paidFixed: fin.paidFixed, fixedCount: fin.month.fixed.length
    } : null,
    savedAt: ""
  };
}

// Guarda o retrato do mês anterior na primeira vez que o app abre depois
// que ele termina (uma vez por mês, sincronizado entre aparelhos).
function ensureClosedMonthPortrait() {
  if (!stateHydrated || !passwordReady) return;
  const previousKey = previousMonthKeyOf(currentMonthKey());
  if (monthPortraits[previousKey]) return;
  const portrait = computePortrait(previousKey);
  const hasContent = portrait.tasksDone || portrait.workoutsDone || portrait.focusMinutes || portrait.reviewsDone || portrait.finance || portrait.perfumeWears || portrait.routineAmDays || portrait.routinePmDays;
  if (!hasContent) return;
  portrait.savedAt = new Date().toISOString();
  monthPortraits[previousKey] = portrait;
  localStorage.setItem(PORTRAITS_STORAGE_KEY, JSON.stringify(monthPortraits));
  syncStateToCloud();
}

function portraitAvailableMonths() {
  const keys = new Set([currentMonthKey(), previousMonthKeyOf(currentMonthKey()), ...Object.keys(monthPortraits)]);
  financeState.months.forEach((m) => keys.add(m.key));
  return [...keys].filter((k) => k <= currentMonthKey()).sort().reverse().slice(0, 12);
}

function openPortrait(monthKey) {
  // Nos primeiros dias do mês, abre o mês que acabou de terminar.
  portraitMonthKey = monthKey || (new Date().getDate() <= 5 ? previousMonthKeyOf(currentMonthKey()) : currentMonthKey());
  renderPortrait();
  $("#portraitBackdrop")?.classList.remove("hidden");
  document.body.classList.add("printing-portrait");
}
function closePortrait() {
  $("#portraitBackdrop")?.classList.add("hidden");
  document.body.classList.remove("printing-portrait");
}

function renderPortrait() {
  const body = $("#portraitBody");
  if (!body) return;
  const saved = monthPortraits[portraitMonthKey];
  const isOpenMonth = portraitMonthKey === currentMonthKey();
  const p = saved || computePortrait(portraitMonthKey);
  $("#portraitMonths").innerHTML = portraitAvailableMonths().map((key) => `<button type="button" class="month-chip-lite${key === portraitMonthKey ? " active" : ""}" data-portrait-month="${key}">${escapeHtml(monthLabelFor(key).replace(/ de \d{4}$/, ""))}${monthPortraits[key] ? " ✓" : ""}</button>`).join("");
  const fmtFull = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const f = p.finance;
  const stat = (value, label) => `<div class="pt-stat"><b>${value}</b><span>${label}</span></div>`;

  body.innerHTML = `
    <header class="pt-head">
      <p class="pt-eyebrow">Retrato do mês</p>
      <h2>${escapeHtml(p.label)}</h2>
      <p class="pt-note">${isOpenMonth ? "Mês em andamento: os números mudam até o último dia." : saved ? `Guardado em ${escapeHtml(new Date(saved.savedAt).toLocaleDateString("pt-BR"))}.` : "Calculado com os dados que existem hoje."}</p>
    </header>

    <section class="pt-section">
      <h3>Tarefas</h3>
      <div class="pt-stats">
        ${stat(p.tasksDone, p.tasksDone === 1 ? "tarefa concluída" : "tarefas concluídas")}
        ${p.busiestDay ? stat(p.busiestCount, "no dia mais produtivo") : ""}
      </div>
      ${p.busiestDay ? `<p class="pt-line">Dia mais produtivo: <b>${escapeHtml(fmtFull.format(dateOfIso(p.busiestDay)))}</b></p>` : ""}
      ${p.topLists.length ? `<p class="pt-line">Listas com mais conclusões: ${p.topLists.map(([name, n]) => `<b>${escapeHtml(name)}</b> (${n})`).join(", ")}</p>` : ""}
      ${!p.tasksDone ? `<p class="pt-line muted">A contagem de tarefas concluídas começou em setembro de 2026.</p>` : ""}
    </section>

    <section class="pt-section">
      <h3>Finanças</h3>
      ${f ? `
        <div class="pt-stats">
          ${stat(escapeHtml(formatMoney(f.income)), "renda")}
          ${stat(escapeHtml(formatMoney(f.total)), "gastos")}
          ${stat(`<span class="${f.remain < 0 ? "neg" : "pos"}">${escapeHtml(formatMoney(f.remain))}</span>`, f.remain < 0 ? "no vermelho" : "de saldo")}
        </div>
        <p class="pt-line">Fixos ${escapeHtml(formatMoney(f.fixed))} · variáveis ${escapeHtml(formatMoney(f.variable))} · ${f.paidFixed} de ${f.fixedCount} contas fixas pagas</p>
        ${f.topCategories.length ? `<p class="pt-line">Onde mais gastou: ${f.topCategories.map(([cat, v]) => `<b>${escapeHtml(cat)}</b> ${escapeHtml(formatMoney(v))}`).join(" · ")}</p>` : ""}
        ${f.overBudget.length ? `<p class="pt-line neg">Passou do orçamento: ${escapeHtml(f.overBudget.join(", "))}</p>` : ""}`
        : `<p class="pt-line muted">Nenhum mês de Finanças cadastrado.</p>`}
    </section>

    <section class="pt-section">
      <h3>Estudos</h3>
      <div class="pt-stats">
        ${stat(escapeHtml(formatMinutes(p.focusMinutes)), "de foco")}
        ${stat(p.focusDays, p.focusDays === 1 ? "dia com Pomodoro" : "dias com Pomodoro")}
        ${stat(p.reviewsDone, p.reviewsDone === 1 ? "revisão feita" : "revisões feitas")}
      </div>
      ${p.topicsCreated ? `<p class="pt-line">${plural(p.topicsCreated, "tópico novo", "tópicos novos")} na revisão espaçada</p>` : ""}
    </section>

    ${p.workoutsDone != null && (p.workoutsDone || p.workoutPlanned) ? `
    <section class="pt-section">
      <h3>Treinos</h3>
      <div class="pt-stats">
        ${stat(p.workoutsDone, p.workoutsDone === 1 ? "treino feito" : "treinos feitos")}
        ${stat(escapeHtml(formatMinutes(p.workoutMinutes)), "de treino")}
        ${stat(p.workoutDays, p.workoutDays === 1 ? "dia ativo" : "dias ativos")}
      </div>
      ${p.workoutPlanned ? `<p class="pt-line">${p.workoutsDone} de ${p.workoutPlanned} treinos planejados</p>` : ""}
      ${(p.workoutLoadUps || []).length ? `<p class="pt-line">Carga subiu em: ${p.workoutLoadUps.map((u) => `<b>${escapeHtml(u.name)}</b> (${escapeHtml(u.from)} → ${escapeHtml(u.to)})`).join(", ")}</p>` : ""}
    </section>` : ""}

    <section class="pt-section">
      <h3>Beleza</h3>
      <div class="pt-stats">
        ${stat(`${p.routineAmDays}<small>/${p.routineDays}</small>`, "manhãs com rotina completa")}
        ${stat(`${p.routinePmDays}<small>/${p.routineDays}</small>`, "noites com rotina completa")}
        ${stat(p.perfumeWears, p.perfumeWears === 1 ? "uso de perfume" : "usos de perfume")}
      </div>
      ${p.topPerfume ? `<p class="pt-line">Perfume do mês: <b>${escapeHtml(p.topPerfume[0])}</b> (${plural(p.topPerfume[1], "uso", "usos")})</p>` : ""}
      ${p.productsOpened ? `<p class="pt-line">${plural(p.productsOpened, "produto aberto", "produtos abertos")}</p>` : ""}
    </section>`;
}

function buildMonthPortraitReminders(now) {
  if (!userPreferences.monthPortrait) return [];
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0, 20, 0);
  if (last.getTime() <= now.getTime() || last.getTime() - now.getTime() > 7 * 86400000) return [];
  const label = monthLabelFor(currentMonthKey()).replace(/ de \d{4}$/, "");
  const s = periodStats(`${currentMonthKey()}-01`, isoOfDate(last));
  const bits = [plural(s.doneTasks, "tarefa concluída", "tarefas concluídas")];
  if (s.focusMinutes) bits.push(formatMinutes(s.focusMinutes) + " de foco");
  if (s.workoutsDone) bits.push(plural(s.workoutsDone, "treino", "treinos"));
  return [{
    taskId: "month-portrait-" + currentMonthKey(),
    title: `📸 ${label} termina hoje`,
    body: `Até agora: ${bits.join(" · ")}. Toque para ver o retrato do mês.`,
    fireAt: last
  }];
}

