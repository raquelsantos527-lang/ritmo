// ---- Finanças · Agora (dez/2026) ----
// A aba que abre primeiro. Mostra só a entrada em que a pessoa está: a 1ª vale
// do 5º dia útil até a véspera da 2ª (dia 20 ou o anotado); a 2ª, dali até a véspera da 1ª
// do mês seguinte. Diz quanto ainda dá para gastar, as contas daquela entrada
// para marcar como pagas, os gastos recentes e quando cai a próxima.
//
// Regras combinadas com a Raquel (23/12/2026):
//  - o que sobra da 1ª entrada é guardado: quando a 2ª cai, a tela pede para
//    guardar a sobra num investimento (vira um gasto "Guardado · …" da 1ª e um
//    "Guardei" no investimento). Nada é guardado sem ela confirmar;
//  - nada passa sozinho de uma entrada para outra. Se as contas da 2ª não
//    cabem no que ela traz, a tela avisa ainda na 1ª e oferece separar a
//    diferença (campo `move12` do mês: sai da 1ª e entra na 2ª).
// Nas contas sem as duas entradas, a aba mostra o mês inteiro como um período.

// Campos do mês gravados só quando têm valor (ver normalizeFinance):
//  move12: valor separado da 1ª para a 2ª;  keep1/keep2: escolheu não guardar
//  a sobra daquela entrada.
const FIN_SAVE_DEST_KEY = "ritmo-fin-guardar-em";

function financeCurrentMonth() {
  ensureCurrentMonth();
  const key = financeMonthKeyNow();
  return financeState.months.find((m) => m.key === key) || financeActiveMonth();
}
function financePreviousMonthOf(m) {
  const key = previousMonthKeyOf(m.key);
  return financeState.months.find((x) => x.key === key) || null;
}
// Para onde vai o dinheiro guardado: o último escolhido neste aparelho, a
// reserva de emergência ou o primeiro investimento ativo.
function financeSaveDestination() {
  const list = activeInvestments();
  let saved = "";
  try { saved = localStorage.getItem(FIN_SAVE_DEST_KEY) || ""; } catch { /* sem armazenamento */ }
  return list.find((i) => i.id === saved) || list.find((i) => i.id === "emergency") || list[0] || null;
}
// Guarda a sobra de uma entrada: entra como gasto já pago daquela entrada (a
// sobra dela vai a zero) e como "Guardei" no investimento escolhido.
function financeSaveLeftover(month, pot, investmentId, value) {
  const item = findInvestment(investmentId);
  const amount = roundMoney(value);
  if (!month || !item || !(amount > 0)) return null;
  // A data do "Guardei" fica dentro do período daquela entrada: a sobra da 2ª
  // guardada já no mês seguinte ainda conta como dinheiro do mês dela.
  const bounds = financeCycleBounds(month.key);
  const end = pot === 1 ? bounds.end1 : bounds.end2;
  const date = today() > toIsoDate(end) ? toIsoDate(end) : today();
  item.contributions.push({ id: makeId(), date, kind: "in", value: amount, launched: true });
  item.saved = roundMoney(item.saved + amount);
  const entry = { id: makeId(), name: "Guardado · " + investmentLabel(item), value: amount, paid: true, dueDay: 0, seriesId: "", entrada: pot };
  month.fixed.push(entry);
  delete month["keep" + pot];
  try { localStorage.setItem(FIN_SAVE_DEST_KEY, item.id); } catch { /* sem armazenamento */ }
  saveFinance();
  return entry;
}
// Quanto falta para as contas da 2ª entrada caberem no que ela traz. Sem o
// valor da 2ª deste mês, usa o do mês anterior como previsão.
function financeSecondShortfall(m, t = financeSplitTotals(m)) {
  const prev = financePreviousMonthOf(m);
  const income2 = Number(m.income2) || Number(prev && prev.income2) || 0;
  if (!income2) return 0;
  const need = t.p2.fixed + t.p2.variable + t.p2.debts;
  return roundMoney(need - income2 - (Number(m.move12) || 0));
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
function financeNowPeriod(m) {
  if (!financeSplitOn()) {
    const income = monthIncome(m);
    const out = sumEntries(m.fixed) + sumEntries(m.variable);
    const per = financePerDay(m, { remain: income - out });
    const now = new Date();
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return {
      pot: 0, title: m.label, start: new Date(now.getFullYear(), now.getMonth(), 1), end: last,
      income, spent: out + (per ? per.pendingDebts : 0),
      remain: per ? per.available : income - out,
      daysLeft: financeDayDiff(now, last) + 1, debts: per ? per.pendingDebts : 0,
      fixed: m.fixed, variable: m.variable, incomeField: "income"
    };
  }
  const t = financeSplitTotals(m);
  const n = t.active === 2 ? 2 : 1;
  const p = t["p" + n];
  const b = t.bounds;
  return {
    pot: n, totals: t, title: `${n}ª entrada`,
    start: n === 1 ? b.start1 : b.start2, end: n === 1 ? b.end1 : b.end2,
    income: p.income + (n === 2 ? (Number(m.move12) || 0) : 0),
    spent: p.fixed + p.variable + p.debts + (n === 1 ? (Number(m.move12) || 0) : 0),
    remain: p.remain, daysLeft: p.daysLeft, debts: p.debts,
    fixed: m.fixed.filter((e) => entryEntrada(e, m.key, "fixed") === n),
    variable: m.variable.filter((e) => entryEntrada(e, m.key, "variable") === n),
    incomeField: FINANCE_POT_INCOME_FIELD[n]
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
  part("main").dataset.pot = String(P.pot);
  ensureQuickExpense(part("quick"));
  part("bills").innerHTML = financeNowBillsHtml(m, P);
  part("recent").innerHTML = financeNowRecentHtml(P);
  part("recent").classList.toggle("hidden", !P.variable.length);
  part("next").innerHTML = financeNowNextHtml(m, P);
}
function financeNowMainHtml(m, P) {
  const money = (v) => escapeHtml(formatMoney(v));
  const range = P.pot ? `${financeShortDate(P.start)} a ${financeShortDate(P.end)}` : "";
  const pill = P.daysLeft <= 1 ? "último dia" : `faltam ${P.daysLeft} dias`;
  const pct = P.income > 0 ? Math.min(100, Math.max(0, Math.round((P.spent / P.income) * 100))) : 0;
  const perDay = P.daysLeft > 0 ? Math.floor((P.remain / P.daysLeft) * 100) / 100 : 0;
  const extra = financeSplitOn() && P.totals && P.totals.p3.income > 0
    ? `<p class="fin-now-sub">Renda extra: sobra ${money(P.totals.p3.remain)}</p>` : "";
  const moved = P.pot && Number(m.move12) > 0
    ? `<p class="fin-now-sub">${P.pot === 1 ? `${money(m.move12)} desta entrada está separado para a 2ª.` : `Inclui ${money(m.move12)} separados da 1ª.`} <button type="button" class="fin-now-link" data-now-unmove>Desfazer</button></p>` : "";
  const saveHint = P.pot === 1 && P.remain > 0 && P.income > 0
    ? `<p class="fin-now-sub">O que sobrar até ${financeShortDate(P.end)} vai para o guardado quando a 2ª entrada cair.</p>` : "";
  if (!(P.income > 0)) return `
    <div class="fin-now-head"><span>${escapeHtml(P.title)}${range ? " · " + range : ""}</span><span class="fin-now-pill">${escapeHtml(pill)}</span></div>
    <p class="fin-now-label">Contas desta ${P.pot ? "entrada" : "parte do mês"}</p>
    <strong class="fin-now-big">${money(P.spent)}</strong>
    <p class="fin-now-sub">Anote o valor que entrou para ver quanto ainda dá para gastar.</p>`;
  return `
    <div class="fin-now-head"><span>${escapeHtml(P.title)}${range ? " · " + range : ""}</span><span class="fin-now-pill">${escapeHtml(pill)}</span></div>
    <p class="fin-now-label">${P.remain < 0 ? "Passou do que tinha" : "Ainda pode gastar"}</p>
    <strong class="fin-now-big ${P.remain < 0 ? "negative" : ""}">${money(Math.abs(P.remain))}</strong>
    ${P.remain > 0 && P.daysLeft > 0 ? `<p class="fin-now-sub">${P.daysLeft === 1 ? `${money(perDay)} hoje` : `≈ ${money(perDay)} por dia`}</p>` : ""}
    <div class="fin-now-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto já saiu desta entrada"><span style="width:${pct}%"></span></div>
    <div class="fin-now-bar-legend"><span>Saiu ${money(P.spent)}</span><span>Entrou ${money(P.income)}</span></div>
    ${P.debts > 0 ? `<p class="fin-now-sub">Já desconta ${money(P.debts)} de parcelas que ainda vão sair.</p>` : ""}
    ${moved}${saveHint}${extra}`;
}
function financeNowAlertsHtml(m, P) {
  const money = (v) => escapeHtml(formatMoney(v));
  const out = [];
  // Caiu a entrada? (valor ainda vazio) — já vem com o do mês anterior.
  if (!(Number(m[P.incomeField]) > 0)) {
    const prev = financePreviousMonthOf(m);
    const guess = Number(prev && prev[P.incomeField]) || 0;
    const missing = P.pot === 1 ? financePayees("conta").filter((p) => p.active !== false && !payeeEntryIn(m, p)).length : 0;
    out.push(`
      <form class="fin-now-alert income" data-now-income="${escapeHtml(P.incomeField)}">
        <b>${P.pot ? `Caiu a ${P.pot}ª entrada?` : "Quanto entrou este mês?"}</b>
        <div class="fin-now-row"><input name="value" inputmode="decimal" placeholder="R$ 0,00" value="${guess ? escapeHtml(moneyInputDisplay(guess)) : ""}" aria-label="Valor que entrou" />
        <button type="submit" class="primary-button">Confirmar</button></div>
        ${missing ? `<small>${missing} ${missing === 1 ? "conta fixa entra" : "contas fixas entram"} no mês junto.</small>` : ""}
      </form>`);
  }
  if (financeSplitOn()) {
    const t = P.totals;
    const dest = financeSaveDestination();
    const saveForm = (month, pot, value, title) => `
      <form class="fin-now-alert save" data-now-save="${pot}" data-month="${escapeHtml(month.key)}">
        <b>${title}</b>
        ${dest ? `
          <div class="fin-now-row">
            <input name="value" inputmode="decimal" value="${escapeHtml(moneyInputDisplay(value))}" aria-label="Quanto guardar" />
            <select name="dest" aria-label="Onde guardar">${activeInvestments().map((i) =>
              `<option value="${escapeHtml(i.id)}" ${i.id === dest.id ? "selected" : ""}>${escapeHtml([investmentLabel(i), i.institution].filter(Boolean).join(" · "))}</option>`).join("")}</select>
            <button type="submit" class="primary-button">Guardei</button>
          </div>
          <small>Faça a transferência no banco e confirme aqui. <button type="button" class="fin-now-link" data-now-keep="${pot}" data-month="${escapeHtml(month.key)}">Não guardar desta vez</button></small>`
        : `<small>Crie um investimento na aba Guardar para registrar onde o dinheiro fica. <button type="button" class="fin-now-link" data-now-go="save">Ir para Guardar</button></small>`}
      </form>`;
    // Sobra da 1ª: aparece quando a 2ª entrada já caiu.
    if (t.active === 2 && t.p1.remain > 0.009 && !m.keep1) out.push(saveForm(m, 1, t.p1.remain, `Sobraram ${money(t.p1.remain)} da 1ª entrada. Guardar?`));
    // Sobra da 2ª do mês anterior: aparece no começo do mês seguinte.
    const prev = financePreviousMonthOf(m);
    if (t.active === 1 && prev && !prev.keep2) {
      const tp = financeSplitTotals(prev);
      if (tp.p2.remain > 0.009) out.push(saveForm(prev, 2, tp.p2.remain, `A 2ª entrada de ${escapeHtml(prev.label.split(" ")[0].toLowerCase())} fechou com ${money(tp.p2.remain)} de sobra. Guardar?`));
    }
    // A 2ª não cobre as contas dela: avisa ainda na 1ª.
    const short = t.active === 1 ? financeSecondShortfall(m, t) : 0;
    if (short > 0) out.push(`
      <div class="fin-now-alert warn">
        <b>As contas da 2ª entrada passam ${money(short)} do que ela traz.</b>
        <small>Separar esse valor da 1ª agora evita faltar depois de ${financeShortDate(t.bounds.start2)}.</small>
        <div class="fin-now-row"><button type="button" class="primary-button" data-now-move="${short}">Separar ${money(short)} da 1ª</button></div>
      </div>`);
  }
  return out.join("");
}
function financeNowBillsHtml(m, P) {
  const rows = P.fixed.map((e) => ({ e, info: fixedDueInfo(e, m), due: e.dueDay ? financeDueDate(m.key, e.dueDay) : null }))
    .sort((a, b) => Number(a.e.paid) - Number(b.e.paid) || (a.due ? a.due.getTime() : Infinity) - (b.due ? b.due.getTime() : Infinity));
  const paid = rows.filter((r) => r.e.paid).length;
  const head = `<header><h3>Contas ${P.pot ? "desta entrada" : "do mês"}</h3><small>${rows.length ? `${paid} de ${rows.length} paga${rows.length === 1 ? "" : "s"}` : ""}</small></header>`;
  if (!rows.length) return head + `<p class="fin-now-empty">Nenhuma conta ${P.pot ? "nesta entrada" : "no mês"}. Cadastre as contas fixas na aba Contas fixas ou monte o mês em Planejar.</p>`;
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
  return `<header><h3>Gastos ${P.pot ? "desta entrada" : "do mês"}</h3><small>${escapeHtml(formatMoney(sumEntries(P.variable)))}</small></header>
    <ul>${list.map((e) => `<li>
      <span class="fin-now-name">${escapeHtml(e.name || e.category || "Gasto")}<small>${escapeHtml(e.category || "")}</small></span>
      <span class="fin-now-value">${escapeHtml(formatMoney(e.value))}</span>
      <button type="button" class="fin-now-del" data-now-del="${escapeHtml(e.id)}" aria-label="Apagar ${escapeHtml(e.name || "gasto")}">×</button>
    </li>`).join("")}</ul>
    ${P.variable.length > list.length ? `<button type="button" class="fin-now-link" data-now-go="plan">Ver todos em Planejar</button>` : ""}`;
}
function financeNowNextHtml(m, P) {
  const money = (v) => escapeHtml(formatMoney(v));
  if (!P.pot) return "";
  const t = P.totals;
  if (P.pot === 1) {
    const bills = t.p2.fixed + t.p2.debts;
    return `Próxima: <b>2ª entrada em ${financeShortDate(t.bounds.start2)}</b>${bills ? ` · já tem ${money(bills)} de contas para ela` : ""}`;
  }
  const nextKey = nextMonthKeyOf(m.key);
  const next = financeState.months.find((x) => x.key === nextKey);
  const start = financeMonthStart(nextKey);
  const bills = financeSplitTotals({ ...(next || m), key: nextKey }).p1.fixed;
  return `Próxima: <b>1ª entrada em ${financeShortDate(start)}</b> (5º dia útil)${bills ? ` · ${next ? "já tem" : "previsão de"} ${money(bills)} de contas para ela` : ""}`;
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
  if (d.nowMove) {
    const v = roundMoney(Number(d.nowMove));
    if (!(v > 0)) return;
    m.move12 = roundMoney((Number(m.move12) || 0) + v);
    saveFinance();
    renderFinance();
    showToast(`${formatMoney(v)} da 1ª entrada ficam separados para a 2ª.`);
    return;
  }
  if (d.nowUnmove !== undefined) {
    delete m.move12;
    saveFinance();
    renderFinance();
    showToast("Separação desfeita: o valor voltou para a 1ª entrada.");
    return;
  }
  if (d.nowKeep) {
    const month = financeState.months.find((x) => x.key === d.month);
    if (!month) return;
    month["keep" + d.nowKeep] = true;
    saveFinance();
    renderFinance();
    showToast("Tudo bem: a sobra fica onde está.");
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
    const value = parseMoney(f.elements.value.value);
    if (!(value > 0)) { showToast("Informe o valor que entrou."); return; }
    const m = financeCurrentMonth();
    m[f.dataset.nowIncome] = value;
    const added = f.dataset.nowIncome === "income" || !financeSplitOn() ? materializePayees(m) : 0;
    saveFinance();
    renderFinance();
    showToast(`${formatMoney(value)} anotado.` + (added ? ` ${added} ${added === 1 ? "conta fixa entrou" : "contas fixas entraram"} no mês.` : ""));
    return;
  }
  if (f.dataset.nowSave) {
    const month = financeState.months.find((x) => x.key === f.dataset.month);
    const value = parseMoney(f.elements.value.value);
    if (!(value > 0)) { showToast("Informe quanto guardou."); return; }
    const entry = financeSaveLeftover(month, Number(f.dataset.nowSave), f.elements.dest.value, value);
    if (!entry) return;
    renderFinance();
    showToast(`Guardado: ${formatMoney(value)} em ${entry.name.replace(/^Guardado · /, "")}.`);
  }
}
