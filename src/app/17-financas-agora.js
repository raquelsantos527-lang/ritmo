// ---- Finanças · Agora (dez/2026) ----
// A aba que abre primeiro. Mostra o mês financeiro inteiro, sem separar por
// entrada (pedido da Raquel em 28/12/2026): tudo o que entrou no mês, tudo o
// que saiu, quanto ainda dá para gastar até o fim do mês, as contas do mês
// para marcar como pagas e os gastos recentes. A divisão por entrada continua
// só na aba Planejar.
//
// Período: nas duas entradas, do começo do mês financeiro (1ª entrada) até a
// véspera do começo do seguinte; o primeiro mês (o "começar em") começa no
// dia 1. Nas outras contas, o mês do calendário.

function financeCurrentMonth() {
  ensureCurrentMonth();
  const key = financeMonthKeyNow();
  return financeState.months.find((m) => m.key === key) || financeActiveMonth();
}
function financePreviousMonthOf(m) {
  const key = previousMonthKeyOf(m.key);
  return financeState.months.find((x) => x.key === key) || null;
}
function financeNowBounds(key) {
  const [y, mo] = key.split("-").map(Number);
  const first = new Date(y, mo - 1, 1);
  if (!financeSplitOn()) return { start: first, end: new Date(y, mo, 0) };
  const cycleStart = financeMonthStart(key);
  const next = financeMonthStart(nextMonthKeyOf(key));
  return {
    start: key === financeStartKey() && cycleStart > first ? first : cycleStart,
    end: new Date(next.getFullYear(), next.getMonth(), next.getDate() - 1)
  };
}

// ---- Tela ----
function ensureFinanceNowLayout() {
  const box = $("#finNow");
  if (!box) return null;
  if (box.dataset.ready) return box;
  box.dataset.ready = "1";
  box.innerHTML = `
    <div class="fin-now-alerts" data-now="alerts"></div>
    <article class="fin-now-card" data-now="main"></article>
    <div data-now="quick"></div>
    <article class="fin-now-list" data-now="bills"></article>
    <article class="fin-now-list" data-now="recent"></article>
    <p class="fin-now-next" data-now="next"></p>`;
  box.addEventListener("click", onFinanceNowClick);
  box.addEventListener("submit", onFinanceNowSubmit);
  return box;
}
function financeNowPeriod(m, now = new Date()) {
  const { start, end } = financeNowBounds(m.key);
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const notStarted = day < start;
  // Parcelas de dívidas que ainda vão sair este mês (as que não estão nas
  // contas do mês nem foram pagas).
  const debts = m.key === financeMonthKeyNow()
    ? (financeState.debts || [])
      .filter((d) => !d.closedAt && d.installment > 0 && !debtPaidThisMonth(d) && !debtMatchingFixed(d, m))
      .reduce((n, d) => n + d.installment, 0)
    : 0;
  const income = monthIncome(m);
  const spent = sumEntries(m.fixed) + sumEntries(m.variable) + debts;
  return {
    title: m.label, start, end, notStarted,
    income, spent, remain: income - spent, debts,
    daysLeft: Math.max(1, financeDayDiff(notStarted ? start : day, end) + 1),
    fixed: m.fixed, variable: m.variable
  };
}
function renderFinanceNow() {
  const box = ensureFinanceNowLayout();
  if (!box) return;
  const m = financeCurrentMonth();
  const P = financeNowPeriod(m);
  const part = (name) => box.querySelector(`[data-now="${name}"]`);
  part("alerts").innerHTML = financeNowAlertsHtml(m, P);
  part("main").innerHTML = financeNowMainHtml(m, P);
  ensureQuickExpense(part("quick"));
  part("bills").innerHTML = financeNowBillsHtml(m, P);
  part("recent").innerHTML = financeNowRecentHtml(P);
  part("recent").classList.toggle("hidden", !P.variable.length);
  part("next").innerHTML = financeNowNextHtml(m);
}
function financeNowMainHtml(m, P) {
  const money = (v) => escapeHtml(formatMoney(v));
  const range = `${financeShortDate(P.start)} a ${financeShortDate(P.end)}`;
  const pill = P.notStarted ? `começa em ${financeShortDate(P.start)}` : P.daysLeft <= 1 ? "último dia" : `faltam ${P.daysLeft} dias`;
  const pct = P.income > 0 ? Math.min(100, Math.max(0, Math.round((P.spent / P.income) * 100))) : 0;
  const perDay = Math.floor((P.remain / P.daysLeft) * 100) / 100;
  const head = `<div class="fin-now-head"><span>${escapeHtml(P.title)} · ${range}</span><span class="fin-now-pill">${escapeHtml(pill)}</span></div>`;
  if (!(P.income > 0)) return `${head}
    <p class="fin-now-label">Contas do mês</p>
    <strong class="fin-now-big">${money(P.spent)}</strong>
    <p class="fin-now-sub">Anote o que entra no mês para ver quanto ainda dá para gastar.</p>`;
  return `${head}
    <p class="fin-now-label">${P.remain < 0 ? "Passou do que tinha" : "Ainda pode gastar"}</p>
    <strong class="fin-now-big ${P.remain < 0 ? "negative" : ""}">${money(Math.abs(P.remain))}</strong>
    ${P.remain > 0 ? `<p class="fin-now-sub">${P.daysLeft === 1 ? `${money(perDay)} hoje` : `≈ ${money(perDay)} por dia até ${financeShortDate(P.end)}`}</p>` : ""}
    <div class="fin-now-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto já saiu do mês"><span style="width:${pct}%"></span></div>
    <div class="fin-now-bar-legend"><span>Saiu ${money(P.spent)}</span><span>Entrou ${money(P.income)}</span></div>
    ${P.debts > 0 ? `<p class="fin-now-sub">Já desconta ${money(P.debts)} de parcelas que ainda vão sair.</p>` : ""}`;
}
function financeNowAlertsHtml(m, P) {
  // Nada anotado como entrada no mês: espaços em branco para preencher (sem
  // chutar pelo mês anterior). Nas duas entradas, pagamento e adiantamento.
  if (P.income > 0) return "";
  const fields = financeSplitOn()
    ? [["income", "Pagamento"], ...(financeHasSecond(m.key) ? [["income2", "Adiantamento"]] : [])]
    : [["income", "Quanto entra"]];
  const missing = financePayees("conta").filter((p) => p.active !== false && !payeeEntryIn(m, p)).length;
  return `
    <form class="fin-now-alert income" data-now-income="1">
      <b>Quanto entra este mês?</b>
      ${fields.map(([name, label]) => `<label class="fin-now-row"><span>${label}</span><input name="${name}" inputmode="decimal" placeholder="R$ 0,00" aria-label="${label}" /></label>`).join("")}
      <div class="fin-now-row"><button type="submit" class="primary-button">Confirmar</button></div>
      ${missing ? `<small>${missing} ${missing === 1 ? "conta fixa entra" : "contas fixas entram"} no mês junto.</small>` : ""}
    </form>`;
}
function financeNowBillsHtml(m, P) {
  const rows = P.fixed.map((e) => ({ e, info: fixedDueInfo(e, m), due: e.dueDay ? financeDueDate(m.key, e.dueDay) : null }))
    .sort((a, b) => Number(a.e.paid) - Number(b.e.paid) || (a.due ? a.due.getTime() : Infinity) - (b.due ? b.due.getTime() : Infinity));
  const paid = rows.filter((r) => r.e.paid).length;
  const head = `<header><h3>Contas do mês</h3><small>${rows.length ? `${paid} de ${rows.length} paga${rows.length === 1 ? "" : "s"}` : ""}</small></header>`;
  if (!rows.length) return head + `<p class="fin-now-empty">Nenhuma conta no mês. Cadastre as contas fixas na aba Contas fixas ou monte o mês em Planejar.</p>`;
  return head + `<ul>${rows.map(({ e, info, due }) => {
    const label = fixedDueLabel(info);
    const cls = e.paid ? "paid" : info && info.days < 0 ? "late" : info && info.days <= 2 ? "soon" : "";
    return `<li class="${cls}">
      <button type="button" class="fin-now-check" data-now-paid="${escapeHtml(e.id)}" aria-pressed="${e.paid}" aria-label="${e.paid ? "Desmarcar" : "Marcar como paga"}: ${escapeHtml(e.name || "conta")}">${e.paid ? "✓" : ""}</button>
      <span class="fin-now-name">${escapeHtml(e.name || "Conta sem nome")}<small>${escapeHtml(label || (due && !e.paid ? "vence " + financeShortDate(due) : e.paid ? "paga" : ""))}</small></span>
      <span class="fin-now-value">${escapeHtml(formatMoney(e.value))}</span>
    </li>`;
  }).join("")}</ul>`;
}
function financeNowRecentHtml(P) {
  const list = P.variable.slice(-6).reverse();
  return `<header><h3>Gastos do mês</h3><small>${escapeHtml(formatMoney(sumEntries(P.variable)))}</small></header>
    <ul>${list.map((e) => `<li>
      <span class="fin-now-name">${escapeHtml(e.name || e.category || "Gasto")}<small>${escapeHtml(e.category || "")}</small></span>
      <span class="fin-now-value">${escapeHtml(formatMoney(e.value))}</span>
      <button type="button" class="fin-now-del" data-now-del="${escapeHtml(e.id)}" aria-label="Apagar ${escapeHtml(e.name || "gasto")}">×</button>
    </li>`).join("")}</ul>
    ${P.variable.length > list.length ? `<button type="button" class="fin-now-link" data-now-go="plan">Ver todos em Planejar</button>` : ""}`;
}
function financeNowNextHtml(m) {
  const nextKey = nextMonthKeyOf(m.key);
  return `Próximo mês: <b>${escapeHtml(monthLabelFor(nextKey).split(" ")[0])} a partir de ${financeShortDate(financeNowBounds(nextKey).start)}</b>`;
}

// ---- Ações ----
function onFinanceNowClick(event) {
  const b = event.target.closest("button");
  if (!b || b.type === "submit") return;
  const d = b.dataset;
  const m = financeCurrentMonth();
  if (d.nowPaid) {
    const e = m.fixed.find((x) => x.id === d.nowPaid);
    if (!e) return;
    e.paid = !e.paid;
    saveFinance();
    renderFinance();
    return;
  }
  if (d.nowDel) {
    const e = m.variable.find((x) => x.id === d.nowDel);
    if (!e || !confirm(`Apagar "${e.name || "gasto"}" (${formatMoney(e.value)})?`)) return;
    m.variable = m.variable.filter((x) => x !== e);
    saveFinance();
    renderFinance();
    return;
  }
  if (d.nowGo) {
    financeTab = d.nowGo;
    renderFinance();
    window.scrollTo({ top: 0 });
  }
}
function onFinanceNowSubmit(event) {
  const f = event.target.closest("form");
  if (!f || f.id === "finQuick") return;
  event.preventDefault();
  if (f.dataset.nowIncome) {
    const m = financeCurrentMonth();
    const values = ["income", "income2"].filter((n) => f.elements[n]).map((n) => [n, parseMoney(f.elements[n].value)]).filter(([, v]) => v > 0);
    if (!values.length) { showToast("Informe o valor que entra no mês."); return; }
    values.forEach(([n, v]) => { m[n] = v; });
    const value = values.reduce((sum, [, v]) => sum + v, 0);
    const added = materializePayees(m);
    saveFinance();
    renderFinance();
    showToast(`${formatMoney(value)} anotado.` + (added ? ` ${added} ${added === 1 ? "conta fixa entrou" : "contas fixas entraram"} no mês.` : ""));
  }
}
