// Precisa ser declarada cedo: renderFinance() lê esta variável, e ela só era
// criada ao clicar em "Finanças" no menu (ReferenceError se a nuvem chegasse antes).
let financeJustEntered = false;
/* ============================= ABA FINANCEIRA ============================= */
function monthKeyOf(date) {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}
function monthLabelFor(key) {
  const parts = key.split("-").map(Number);
  const d = new Date(parts[0], parts[1] - 1, 1);
  const label = d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}
function currentMonthKey() {
  return monthKeyOf(new Date());
}
function latestFinanceMonthKey() {
  return financeState.months.reduce((mx, m) => (String(m.key) > mx ? String(m.key) : mx), "");
}
// Todos os meses podem ser editados e consultados a qualquer hora (dez/2026):
// criar um mês novo não trava mais o anterior.
function isMonthEditable(m) {
  return Boolean(m);
}
// Aceita "1.234,56", "1234,56", "12.90" e "1,234.56". O teclado numérico do
// celular muitas vezes só tem ponto: um único ponto seguido de 1 ou 2 dígitos
// é o separador dos centavos ("12.90" = 12,90); com 3 dígitos é milhar ("1.500").
function parseMoney(text) {
  if (text == null) return 0;
  const s = String(text).replace(/[^\d,.-]/g, "");
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let sep = -1;
  if (lastComma >= 0 && lastDot >= 0) sep = Math.max(lastComma, lastDot);
  else if (lastComma >= 0 && s.indexOf(",") === lastComma) sep = lastComma;
  else if (lastDot >= 0 && s.indexOf(".") === lastDot && /\.\d{1,2}$/.test(s)) sep = lastDot;
  const digits = (str) => str.replace(/[.,]/g, "");
  const v = parseFloat(sep >= 0 ? digits(s.slice(0, sep)) + "." + digits(s.slice(sep + 1)) : digits(s));
  return isNaN(v) ? 0 : Math.round(v * 100) / 100;
}
function formatMoney(value) {
  const v = Number(value) || 0;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function moneyInputDisplay(value) {
  if (value == null || value === 0) return "";
  return formatMoney(value).replace(/^R\$\s*/, "");
}
function sumEntries(entries) {
  return (entries || []).reduce((acc, e) => acc + (Number(e.value) || 0), 0);
}
// ---- Finanças: vencimentos, categorias e orçamento ----
// (FINANCE_CATEGORIES e BUDGET_THRESHOLDS ficam no topo do arquivo: o estado
// de Finanças é lido do aparelho logo no início, antes deste trecho.)

function normalizeDueDay(value) {
  const day = Math.round(Number(value));
  return day >= 1 && day <= 31 ? day : 0;
}
function normalizeBudgets(raw) {
  const budgets = {};
  Object.entries(raw && typeof raw === "object" ? raw : {}).forEach(([cat, limit]) => {
    if (FINANCE_CATEGORIES.includes(cat) && Number(limit) > 0) budgets[cat] = Math.round(Number(limit) * 100) / 100;
  });
  return budgets;
}
// Alertas já disparados: "AAAA-MM|Categoria|80" → quando. Guarda só o mês atual
// e o anterior, para não crescer para sempre.
function normalizeBudgetAlerts(raw) {
  const keep = new Set([currentMonthKey(), previousMonthKeyOf(currentMonthKey())]);
  const alerts = {};
  Object.entries(raw && typeof raw === "object" ? raw : {}).forEach(([key, at]) => {
    if (keep.has(key.split("|")[0]) && !Number.isNaN(Date.parse(at))) alerts[key] = String(at);
  });
  return alerts;
}
function previousMonthKeyOf(key) {
  const [y, m] = String(key).split("-").map(Number);
  return monthKeyOf(new Date(y, m - 2, 1));
}
function dueDateFor(monthKey, dueDay) {
  const [y, m] = monthKey.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return new Date(y, m - 1, Math.min(dueDay, lastDay));
}
// ---- Finanças · Duas entradas (só na conta da Raquel) ----
// O mês financeiro vai do 5º dia útil até a véspera do 5º dia útil do mês
// seguinte e se divide em dois períodos: a 1ª entrada (5º dia útil) paga o que
// vence até a véspera da 2ª; a 2ª (dia 20, ou o dia anotado) paga o resto, inclusive as contas dos
// primeiros dias do mês seguinte. A renda extra (income3, entrada 3) é um
// terceiro bolso, sem data. A sobra de cada uma fica nela (não passa para outra).
// Nas outras contas tudo segue pelo mês do calendário, com uma renda só.
function financeSplitOn() {
  return Boolean(authUser && isOwnerEmail(authUser.email));
}
function easterSunday(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return new Date(year, month - 1, ((h + l - 7 * m + 114) % 31) + 1);
}
// Feriados nacionais (Sexta-feira Santa incluída; Carnaval e Corpus Christi são ponto facultativo).
function isNationalHoliday(date) {
  const md = (date.getMonth() + 1) * 100 + date.getDate();
  if ([101, 421, 501, 907, 1012, 1102, 1115, 1120, 1225].includes(md)) return true;
  const easter = easterSunday(date.getFullYear());
  const goodFriday = new Date(easter.getFullYear(), easter.getMonth(), easter.getDate() - 2);
  return date.getMonth() === goodFriday.getMonth() && date.getDate() === goodFriday.getDate();
}
// 5º dia útil do mês: segunda a sexta, sem feriados nacionais.
function fifthBusinessDay(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  let count = 0;
  for (let day = 1; day <= 31; day++) {
    const d = new Date(y, m - 1, day);
    if (d.getDay() === 0 || d.getDay() === 6 || isNationalHoliday(d)) continue;
    if (++count === 5) return d;
  }
  return new Date(y, m - 1, 7);
}
// Começo do mês financeiro: o dia em que a receita (1ª entrada) entrou, como a
// pessoa anotou no mês; sem anotação, o 5º dia útil (o previsto).
function financeMonthStart(monthKey) {
  const month = typeof financeState !== "undefined" && financeState && Array.isArray(financeState.months)
    ? financeState.months.find((x) => x.key === monthKey) : null;
  if (month && month.incomeDate) {
    const [y, mo, d] = month.incomeDate.split("-").map(Number);
    return new Date(y, mo - 1, d);
  }
  return fifthBusinessDay(monthKey);
}
// A data anotada precisa cair perto do mês: até 15 dias antes do dia 1º e até o
// dia 25 do próprio mês. Fora disso é engano de digitação e vale o previsto.
function financeIncomeDateValid(monthKey, iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return false;
  const [y, m] = monthKey.split("-").map(Number);
  const [yy, mm, dd] = iso.split("-").map(Number);
  const date = new Date(yy, mm - 1, dd);
  return date >= new Date(y, m - 1, 1 - 15) && date <= new Date(y, m - 1, 25);
}
// Data da 2ª entrada: a anotada no mês (income2Date) ou, sem anotação, o dia 20.
// A anotada pode cair do dia 2 do mês até o dia 20 do mês seguinte (quando a 1ª
// entra tarde, a 2ª pode ficar para o começo do outro mês); na conta, só vale
// se ficar depois da 1ª entrada e antes da 1ª do mês seguinte.
function financeIncome2DateValid(monthKey, iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return false;
  const [y, m] = monthKey.split("-").map(Number);
  const [yy, mm, dd] = iso.split("-").map(Number);
  const date = new Date(yy, mm - 1, dd);
  return date.getMonth() === mm - 1 && date >= new Date(y, m - 1, 2) && date <= new Date(y, m, 20);
}
function financeIso2Date(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
// A 2ª entrada anotada cabe no mês financeiro? (depois da 1ª e antes da próxima 1ª)
function financeSecondDateFits(monthKey, iso) {
  if (!financeIncome2DateValid(monthKey, iso)) return false;
  const d = financeIso2Date(iso);
  return d > financeMonthStart(monthKey) && d < financeMonthStart(nextMonthKeyOf(monthKey));
}
function financeSecondStart(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const month = typeof financeState !== "undefined" && financeState && Array.isArray(financeState.months)
    ? financeState.months.find((x) => x.key === monthKey) : null;
  if (month && financeSecondDateFits(monthKey, month.income2Date)) return financeIso2Date(month.income2Date);
  // Sem data anotada é o dia 20. Se a 1ª entrou no dia 20 ou depois (janeiro/2027:
  // só o adiantamento, sem pagamento), o mês não tem 2ª: ela começa junto com o
  // mês seguinte e o período dela fica vazio.
  const day20 = new Date(y, m - 1, 20);
  return day20 > financeMonthStart(monthKey) ? day20 : financeMonthStart(nextMonthKeyOf(monthKey));
}
function financeHasSecond(monthKey) {
  return financeSecondStart(monthKey) < financeMonthStart(nextMonthKeyOf(monthKey));
}
function financeCycleBounds(monthKey) {
  const nextStart = financeMonthStart(nextMonthKeyOf(monthKey));
  const start2 = financeSecondStart(monthKey);
  return {
    start1: financeMonthStart(monthKey),
    end1: new Date(start2.getFullYear(), start2.getMonth(), start2.getDate() - 1),
    start2,
    end2: new Date(nextStart.getFullYear(), nextStart.getMonth(), nextStart.getDate() - 1)
  };
}
// Mês financeiro de uma data: antes da entrada da receita ainda é o mês
// anterior; se a receita do mês seguinte já entrou (adiantada), é o seguinte.
function financeCycleKeyOf(date) {
  const key = monthKeyOf(date);
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const next = nextMonthKeyOf(key);
  if (day >= financeMonthStart(next)) return next;
  return day < financeMonthStart(key) ? previousMonthKeyOf(key) : key;
}
// "Começar em" (startKey): quando a pessoa exclui o mês atual, Finanças passa
// a começar no mês seguinte. Até a data alcançar esse mês, ele vale como o
// atual e o excluído não é recriado.
function financeStartKey() {
  const k = typeof financeState !== "undefined" && financeState ? financeState.startKey : "";
  return /^\d{4}-\d{2}$/.test(String(k || "")) ? k : "";
}
// Pedido da Raquel (28/12/2026): nas duas entradas, Finanças começa em
// janeiro/2027 e os meses anteriores saem. Vale a partir de 28/12/2026 (antes
// disso, nos testes com datas passadas, nada muda). Só anda para frente.
const FINANCE_SPLIT_START = { key: "2027-01", from: new Date(2026, 11, 28) };
function applyFinanceSplitStart() {
  if (!financeSplitOn() || new Date() < FINANCE_SPLIT_START.from) return false;
  if ((financeStartKey() || "") >= FINANCE_SPLIT_START.key) return false;
  financeState.startKey = FINANCE_SPLIT_START.key;
  financeState.months = financeState.months.filter((m) => m.key >= FINANCE_SPLIT_START.key);
  financeActiveMonthIndex = 0;
  return true;
}
// Janeiro/2027 (combinado em 28/12/2026): em janeiro só entra o adiantamento
// (R$ 3.690 em 20/01, anotado como 1ª). Os R$ 1.800 da 2ª são o pagamento de
// janeiro, que cai no 5º dia útil de fevereiro: viram a 1ª de fevereiro, e o que
// estava na 2ª de janeiro passa para a 1ª. Só roda com os valores exatos (uma vez).
function applyFinanceJanuary2027() {
  if (!financeSplitOn() || new Date() < FINANCE_SPLIT_START.from) return false;
  const jan = financeState.months.find((m) => m.key === "2027-01");
  if (!jan || Number(jan.income2) !== 1800 || jan.incomeDate !== "2027-01-20") return false;
  jan.income2 = 0;
  delete jan.income2Date;
  [...jan.fixed, ...jan.variable].forEach((e) => { if (e.entrada === 2) e.entrada = 1; });
  let feb = financeState.months.find((m) => m.key === "2027-02");
  if (!feb) {
    feb = { key: "2027-02", label: monthLabelFor("2027-02"), income: 0, income2: 0, fixed: [], variable: [], goals: [], checklist: [], description: "" };
    financeState.months.push(feb);
    materializeRecurring(feb);
    if (typeof materializePayees === "function") materializePayees(feb);
  }
  if (!(Number(feb.income) > 0)) feb.income = 1800;
  return true;
}
function financeAtLeastStart(key) {
  const start = financeStartKey();
  return start && start > key ? start : key;
}
function financeMonthKeyNow() {
  return financeAtLeastStart(financeSplitOn() ? financeCycleKeyOf(new Date()) : currentMonthKey());
}
function financeMonthKeyOfIso(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return financeAtLeastStart(financeSplitOn() && d ? financeCycleKeyOf(new Date(y, m - 1, d)) : String(iso).slice(0, 7));
}
// Vencimento de uma conta do mês. Nas duas entradas, um dia antes do 5º dia
// útil é o do mês seguinte (a conta do dia 5 de outubro é a de 05/11).
function financeDueDate(monthKey, dueDay) {
  const start = financeMonthStart(monthKey);
  if (financeSplitOn() && monthKeyOf(start) === monthKey && dueDay < start.getDate()) return dueDateFor(nextMonthKeyOf(monthKey), dueDay);
  return dueDateFor(monthKey, dueDay);
}
function autoEntrada(monthKey, dueDay) {
  if (!dueDay) return 1;
  return financeDueDate(monthKey, dueDay) < financeCycleBounds(monthKey).start2 ? 1 : 2;
}
// De qual entrada sai um gasto: a escolhida à mão ou, nos fixos, a do vencimento.
function entryEntrada(entry, monthKey, kind) {
  if (entry.entrada === 1 || entry.entrada === 2 || entry.entrada === 3) return entry.entrada;
  return kind === "fixed" ? autoEntrada(monthKey, entry.dueDay) : 1;
}
function normalizeEntrada(value) {
  return value === 1 || value === 2 || value === 3 ? value : 0;
}
function financeDayDiff(from, to) {
  return Math.round((new Date(to.getFullYear(), to.getMonth(), to.getDate()) - new Date(from.getFullYear(), from.getMonth(), from.getDate())) / 86400000);
}
function financeSplitTotals(m, now = new Date()) {
  const bounds = financeCycleBounds(m.key);
  const period = (income) => ({ income: Number(income) || 0, fixed: 0, fixedCount: 0, fixedPaid: 0, variable: 0, debts: 0 });
  const p = { 1: period(m.income), 2: period(m.income2), 3: period(m.income3) };
  m.fixed.forEach((e) => {
    const n = entryEntrada(e, m.key, "fixed");
    p[n].fixed += Number(e.value) || 0;
    p[n].fixedCount++;
    if (e.paid) p[n].fixedPaid++;
  });
  m.variable.forEach((e) => { p[entryEntrada(e, m.key, "variable")].variable += Number(e.value) || 0; });
  const isCurrent = m.key === financeMonthKeyNow();
  // Parcelas de dívidas que ainda vão sair (como no "por dia" de um mês só).
  if (isCurrent) {
    (financeState.debts || [])
      .filter((d) => !d.closedAt && d.installment > 0 && !debtPaidThisMonth(d) && !debtMatchingFixed(d, m))
      .forEach((d) => { p[autoEntrada(m.key, d.dueDay)].debts += d.installment; });
  }
  const spent = (x) => x.fixed + x.variable + x.debts;
  // Cada entrada tem a sua sobra: o que sobra de uma não passa sozinho para a
  // outra. Só o que a pessoa separou (move12) sai da 1ª e entra na 2ª.
  [1, 2, 3].forEach((n) => { p[n].remain = p[n].income - spent(p[n]); });
  const move = Math.max(0, Number(m.move12) || 0);
  p[1].remain -= move;
  p[2].remain += move;
  p[1].moveOut = move;
  p[2].moveIn = move;
  const active = !isCurrent ? 0 : financeDayDiff(bounds.start2, now) < 0 ? 1 : 2;
  p[1].daysLeft = active === 1 ? financeDayDiff(now, bounds.end1) + 1 : 0;
  p[2].daysLeft = active === 2 ? financeDayDiff(now, bounds.end2) + 1 : financeDayDiff(bounds.start2, bounds.end2) + 1;
  p[3].daysLeft = 0;
  return { bounds, active, p1: p[1], p2: p[2], p3: p[3] };
}

// Situação de um gasto fixo no mês corrente: dias até vencer (negativo = atrasado).
function fixedDueInfo(entry, month) {
  if (!entry.dueDay || entry.paid || month.key !== financeMonthKeyNow()) return null;
  const due = financeDueDate(month.key, entry.dueDay);
  const now = new Date();
  const days = Math.round((due - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  return { due, days };
}
function fixedDueLabel(info) {
  if (!info) return "";
  if (info.days < 0) return info.days === -1 ? "venceu ontem" : `venceu há ${-info.days} dias`;
  if (info.days === 0) return "vence hoje";
  if (info.days === 1) return "vence amanhã";
  if (info.days <= 5) return `vence em ${info.days} dias`;
  return "";
}
function categorySpending(month) {
  const totals = {};
  month.variable.forEach((e) => {
    if (e.category) totals[e.category] = (totals[e.category] || 0) + (Number(e.value) || 0);
  });
  return totals;
}
// Confere se alguma categoria cruzou 80% ou 100% do orçamento no mês atual.
// Cada alerta dispara uma vez por mês: aviso na tela aqui e push pelo servidor.
// Garante os campos de orçamento mesmo em um estado de Finanças criado por
// outro caminho (conta nova, estado padrão, versão antiga do app).
function ensureFinanceExtras() {
  if (!financeState.budgets || typeof financeState.budgets !== "object") financeState.budgets = {};
  if (!financeState.budgetAlerts || typeof financeState.budgetAlerts !== "object") financeState.budgetAlerts = {};
  if (!Array.isArray(financeState.debts)) financeState.debts = [];
  if (!Array.isArray(financeState.recurring)) financeState.recurring = [];
}
function checkBudgetAlerts() {
  ensureFinanceExtras();
  const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
  if (!month) return;
  const spent = categorySpending(month);
  const fresh = [];
  Object.entries(financeState.budgets).forEach(([cat, limit]) => {
    const pct = ((spent[cat] || 0) / limit) * 100;
    BUDGET_THRESHOLDS.forEach((th) => {
      const key = `${month.key}|${cat}|${th}`;
      if (pct >= th && !financeState.budgetAlerts[key]) {
        financeState.budgetAlerts[key] = new Date().toISOString();
        fresh.push({ cat, th, spent: spent[cat] || 0, limit });
      }
    });
  });
  if (!fresh.length) return;
  const top = fresh.sort((a, b) => b.th - a.th)[0];
  showToast(top.th >= 100
    ? `${top.cat} passou do orçamento: ${formatMoney(top.spent)} de ${formatMoney(top.limit)}`
    : `${top.cat} chegou a 80% do orçamento: ${formatMoney(top.spent)} de ${formatMoney(top.limit)}`);
}

function buildFinancePushReminders(now) {
  ensureFinanceExtras();
  const items = [];
  const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
  if (!month) return items;
  // Duas entradas: aviso às 9h no dia da 2ª entrada deste mês e no da 1ª do
  // próximo, com o total das contas do período (o próximo mês, se ainda não
  // existe, é estimado pelos fixos deste).
  if (financeSplitOn()) {
    const at9 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0);
    const day = (d) => String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0");
    const t = financeSplitTotals(month, now);
    if (financeHasSecond(month.key)) items.push({
      taskId: `fin-income-${month.key}-2`,
      title: "💰 Caiu a 2ª entrada",
      body: `Contas até ${day(t.bounds.end2)}: ${formatMoney(t.p2.fixed + t.p2.debts)}`,
      fireAt: at9(t.bounds.start2)
    });
    const nextKey = nextMonthKeyOf(month.key);
    const next = financeState.months.find((m) => m.key === nextKey) || month;
    const tn = financeSplitTotals({ ...next, key: nextKey }, now);
    items.push({
      taskId: `fin-income-${nextKey}-1`,
      title: "💰 Caiu a 1ª entrada",
      body: `Contas até ${day(tn.bounds.end1)}: ${formatMoney(tn.p1.fixed)}`,
      fireAt: at9(tn.bounds.start1)
    });
  }
  month.fixed.forEach((entry) => {
    if (!entry.dueDay || entry.paid) return;
    const due = financeDueDate(month.key, entry.dueDay);
    const label = (entry.name || "Conta") + (entry.value ? ` (${formatMoney(entry.value)})` : "");
    const dayBefore = new Date(due.getFullYear(), due.getMonth(), due.getDate() - 1, 9, 0);
    const onDay = new Date(due.getFullYear(), due.getMonth(), due.getDate(), 9, 0);
    items.push({ taskId: `fin-due-${entry.id}-${month.key}-1`, title: "💸 Conta vence amanhã", body: label, fireAt: dayBefore });
    items.push({ taskId: `fin-due-${entry.id}-${month.key}-0`, title: "💸 Conta vence hoje", body: label + " — marque como paga no Ritmo", fireAt: onDay });
  });
  // Parcelas de dívidas. Se a dívida já tem um gasto fixo com vencimento no
  // mês (mesmo nome), o aviso daquele gasto basta.
  financeState.debts.forEach((d) => {
    if (d.closedAt || !d.dueDay || debtPaidThisMonth(d)) return;
    const match = debtMatchingFixed(d, month);
    if (match && match.dueDay) return;
    const due = financeDueDate(month.key, d.dueDay);
    const label = d.name + (d.installment ? ` (${formatMoney(d.installment)})` : "");
    items.push({ taskId: `fin-debt-${d.id}-${month.key}-1`, title: "💳 Parcela vence amanhã", body: label, fireAt: new Date(due.getFullYear(), due.getMonth(), due.getDate() - 1, 9, 0) });
    items.push({ taskId: `fin-debt-${d.id}-${month.key}-0`, title: "💳 Parcela vence hoje", body: label + " — registre o pagamento no Ritmo", fireAt: new Date(due.getFullYear(), due.getMonth(), due.getDate(), 9, 0) });
  });
  // Alertas de orçamento recém-disparados: saem no próximo minuto.
  Object.entries(financeState.budgetAlerts).forEach(([key, at]) => {
    const [monthKey, cat, th] = key.split("|");
    if (monthKey !== month.key) return;
    // Se o limite já foi estourado, o aviso de 80% não precisa sair também.
    if (Number(th) < 100 && financeState.budgetAlerts[`${monthKey}|${cat}|100`]) return;
    const fireAt = new Date(Date.parse(at) + 60000);
    if (fireAt.getTime() < now.getTime()) return;
    const limit = financeState.budgets[cat] || 0;
    const spent = categorySpending(month)[cat] || 0;
    items.push({
      taskId: "fin-budget-" + key,
      title: Number(th) >= 100 ? `🚨 ${cat} passou do orçamento` : `⚠️ ${cat} chegou a 80% do orçamento`,
      body: `${formatMoney(spent)} de ${formatMoney(limit)} neste mês`,
      fireAt
    });
  });
  return items;
}

function normalizeFinance(raw) {
  const startKey = /^\d{4}-\d{2}$/.test(String(raw.startKey || "")) ? String(raw.startKey) : "";
  const months = Array.isArray(raw.months)
    // Meses antes do "começar em" foram excluídos: não voltam (nem da nuvem).
    ? raw.months.filter((m) => m && (!startKey || String(m.key) >= startKey)).map((m) => ({
        key: m.key,
        label: m.label || monthLabelFor(m.key),
        income: Number(m.income) || 0,
        income2: Number(m.income2) || 0,
        // Renda extra só é gravada quando tem valor: os meses sem ela ficam
        // iguais aos já sincronizados (senão todo aparelho acharia que mudou).
        ...(Number(m.income3) > 0 ? { income3: Number(m.income3) } : {}),
        // Dia em que a receita entrou (começo do mês financeiro); só gravado quando anotado.
        ...(financeIncomeDateValid(m.key, m.incomeDate) ? { incomeDate: String(m.incomeDate) } : {}),
        // Dia em que a 2ª entrada caiu; só gravado quando anotado (sem ele, dia 20).
        ...(financeIncome2DateValid(m.key, m.income2Date) ? { income2Date: String(m.income2Date) } : {}),
        // Aba Agora: valor separado da 1ª para a 2ª e "não guardar a sobra"
        // da 1ª/2ª. Também só gravados quando têm valor.
        ...(Number(m.move12) > 0 ? { move12: Math.round(Number(m.move12) * 100) / 100 } : {}),
        ...(m.keep1 === true ? { keep1: true } : {}),
        ...(m.keep2 === true ? { keep2: true } : {}),
        fixed: (Array.isArray(m.fixed) ? m.fixed : []).map((e) => ({ id: e.id || makeId(), name: String(e.name || ""), value: Number(e.value) || 0, paid: Boolean(e.paid), dueDay: normalizeDueDay(e.dueDay), seriesId: String(e.seriesId || ""), entrada: normalizeEntrada(e.entrada), ...(e.payeeId ? { payeeId: String(e.payeeId) } : {}) })),
        variable: (Array.isArray(m.variable) ? m.variable : []).map((e) => ({ id: e.id || makeId(), name: String(e.name || ""), value: Number(e.value) || 0, paid: Boolean(e.paid), category: FINANCE_CATEGORIES.includes(e.category) ? e.category : "", seriesId: String(e.seriesId || ""), entrada: normalizeEntrada(e.entrada) })),
        goals: (Array.isArray(m.goals) ? m.goals : []).filter(Boolean),
        checklist: (Array.isArray(m.checklist) ? m.checklist : []).map((c) => ({ id: c.id || makeId(), title: String(c.title || ""), done: Boolean(c.done) })).filter((c) => c.title),
        description: String(m.description || "")
      }))
    : [];
  const inv = raw.investments || {};
  return {
    months,
    budgets: normalizeBudgets(raw.budgets),
    budgetAlerts: normalizeBudgetAlerts(raw.budgetAlerts),
    investments: {
      emergency: normalizeInvestmentItem(inv.emergency, "Reserva de emergência", "emergency"),
      challenge: normalizeInvestmentItem(inv.challenge, "Desafio Itaú", "challenge"),
      reserves: (Array.isArray(inv.reserves) ? inv.reserves : []).map((r) => normalizeInvestmentItem(r)),
      goals: normalizeFinanceGoals(inv.goals)
    },
    debts: normalizeDebts(raw.debts),
    recurring: normalizeRecurring(raw.recurring),
    payees: normalizePayees(raw.payees),
    // Desafios de depósitos (aba Guardar). Só gravado quando existe algum.
    ...(Array.isArray(raw.challenges) && raw.challenges.length ? { challenges: normalizeChallenges(raw.challenges) } : {}),
    // Só gravado quando a pessoa excluiu o mês atual (ver financeStartKey).
    ...(startKey ? { startKey } : {})
  };
}
// ---- Desafios de depósitos (dados) ----
// Ficam em financeState.challenges (documento de Finanças, doc 2), então
// sincronizam, entram no backup e o conector do Claude lê. As faixas estão nos
// dados (não no código) para dar para criar outros desafios com outras metas.
//   { id, nome, meta, faixas: [{ valor, quantidade }], depositos: [{ id, valor, data }] }
// Cada quadradinho tem um id "valor-n": "10-3" é o 3º quadradinho de R$ 10.
// Atenção: esta função roda quando o app carrega (normalizeFinance), então não
// pode usar const/let declarados mais abaixo no app.js.
function defaultDepositChallenge() {
  return {
    id: "deposito5000",
    nome: "Desafio dos depósitos",
    meta: 5000,
    faixas: [
      { valor: 10, quantidade: 10 }, { valor: 20, quantidade: 10 }, { valor: 30, quantidade: 10 },
      { valor: 40, quantidade: 10 }, { valor: 50, quantidade: 10 }, { valor: 100, quantidade: 10 },
      { valor: 150, quantidade: 10 }, { valor: 200, quantidade: 5 }
    ],
    depositos: []
  };
}
function normalizeChallenges(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).map((c) => {
    if (!c || typeof c !== "object") return null;
    const id = String(c.id || "").trim();
    if (!id || seen.has(id)) return null;
    seen.add(id);
    // Faixas: valor e quantidade positivos; a mesma faixa repetida vira uma só.
    const byValue = new Map();
    (Array.isArray(c.faixas) ? c.faixas : []).forEach((f) => {
      const valor = Math.round((Number(f && f.valor) || 0) * 100) / 100;
      const qtd = Math.floor(Number(f && f.quantidade) || 0);
      if (valor > 0 && qtd > 0) byValue.set(valor, Math.min(500, (byValue.get(valor) || 0) + qtd));
    });
    const faixas = [...byValue.entries()].sort((a, b) => a[0] - b[0]).map(([valor, quantidade]) => ({ valor, quantidade }));
    // Depósitos: só os de quadradinhos que existem, um por quadradinho.
    const squares = new Map();
    faixas.forEach((f) => { for (let n = 1; n <= f.quantidade; n++) squares.set(`${f.valor}-${n}`, f.valor); });
    const marked = new Set();
    const depositos = (Array.isArray(c.depositos) ? c.depositos : []).map((d) => {
      const did = String(d && d.id || "");
      if (!squares.has(did) || marked.has(did)) return null;
      marked.add(did);
      const data = /^\d{4}-\d{2}-\d{2}$/.test(String(d.data || "")) ? String(d.data) : "";
      return { id: did, valor: squares.get(did), data };
    }).filter(Boolean);
    const total = faixas.reduce((n, f) => n + f.valor * f.quantidade, 0);
    return {
      id,
      nome: String(c.nome || "Desafio dos depósitos").slice(0, 80),
      meta: Number(c.meta) > 0 ? Math.round(Number(c.meta) * 100) / 100 : total,
      faixas,
      depositos
    };
  }).filter(Boolean);
}
// Números do desafio: guardado, falta, feitos e faixas com quadradinhos livres.
function challengeStats(c) {
  const guardado = c.depositos.reduce((n, d) => n + d.valor, 0);
  const totalDepositos = c.faixas.reduce((n, f) => n + f.quantidade, 0);
  const livres = c.faixas.map((f) => ({
    valor: f.valor,
    livres: f.quantidade - c.depositos.filter((d) => d.valor === f.valor).length
  })).filter((f) => f.livres > 0);
  return {
    guardado: Math.round(guardado * 100) / 100,
    falta: Math.max(0, Math.round((c.meta - guardado) * 100) / 100),
    feitos: c.depositos.length,
    totalDepositos,
    pct: c.meta > 0 ? Math.min(100, Math.round((guardado / c.meta) * 100)) : 0,
    livres
  };
}
function defaultFinanceState() {
  const state = {
    months: [{
      key: currentMonthKey(),
      label: monthLabelFor(currentMonthKey()),
      income: 0,
      income2: 0,
      fixed: [],
      variable: [],
      goals: [],
      checklist: [],
      description: ""
    }],
    budgets: {},
    budgetAlerts: {},
    investments: {
      emergency: normalizeInvestmentItem(null, "Reserva de emergência", "emergency"),
      challenge: normalizeInvestmentItem(null, "Desafio Itaú", "challenge"),
      reserves: [],
      goals: []
    },
    debts: [],
    recurring: [],
    payees: []
  };
  return state;
}
function saveFinance() {
  checkBudgetAlerts();
  localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(financeState));
  syncFinanceToCloud();
  syncPushRemindersSoon();
}
function syncFinanceToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!financeHydrated) return deferCloudWrite(FINANCE_ROW_ID);
  fsSet(FINANCE_ROW_ID, financeState).catch((error) => console.error("Finance sync error:", error));
}
// `previousBase`: a última versão que este aparelho tinha sincronizado antes
// desta (texto JSON). Só vem quando `data` é resposta do servidor (listener ou
// pergunta direta); sem ela, nenhum mês daqui é retirado.
// `merged`: os dados já são o resultado da junção com o que havia aqui
// (reconcileDoc/writeDocMerged), então valem como estão.
function applyFinanceRemote(data, { previousBase = null, merged = false } = {}) {
  financeHydrated = true;
  if (!data || !Array.isArray(data.months) || !data.months.length) return;
  // Adiado porque a pessoa está digitando: quando for aplicado, o que há aqui
  // pode ter mudado, então volta a valer a regra cuidadosa (sem `merged`).
  if (isTypingNow()) { retryRemoteApplyLater("finance", () => applyFinanceRemote(data, { previousBase })); return; }
  const incoming = normalizeFinance(data);
  isSyncingFinanceFromCloud = true;
  try {
    const byKey = new Map();
    incoming.months.forEach((m) => byKey.set(m.key, m));
    // Mês que existe aqui e não veio da nuvem: se é novo ou foi mexido neste
    // aparelho, fica. Se está igualzinho ao que já tinha sido sincronizado, é
    // porque foi excluído em outro aparelho — e sai daqui também. (Antes ele
    // ficava e subia de novo na gravação seguinte: o mês excluído "voltava".)
    let syncedMonths = null;
    const deletedElsewhere = (m) => {
      if (typeof previousBase !== "string") return false;
      try {
        if (!syncedMonths) {
          const base = JSON.parse(previousBase);
          syncedMonths = new Map((base && Array.isArray(base.months) ? base.months : []).map((x) => [x.key, x]));
        }
        const synced = syncedMonths.get(m.key);
        const normalized = (month) => stableStringify(normalizeFinance({ months: [month] }).months[0]);
        return Boolean(synced) && normalized(synced) === normalized(m);
      } catch { return false; }
    };
    if (!merged) financeState.months.forEach((m) => {
      if (!byKey.has(m.key)) {
        const hasContent =
          Number(m.income) > 0 ||
          Number(m.income2) > 0 ||
          Number(m.income3) > 0 ||
          m.fixed.length > 0 ||
          m.variable.length > 0 ||
          (m.goals && m.goals.length > 0) ||
          (m.checklist && m.checklist.length > 0) ||
          (m.description && m.description.length > 0);
        if (hasContent && !deletedElsewhere(m)) byKey.set(m.key, m);
      }
    });
    financeState = normalizeFinance({
      months: [...byKey.values()],
      investments: incoming.investments,
      budgets: incoming.budgets,
      debts: incoming.debts,
      recurring: incoming.recurring,
      payees: incoming.payees,
      challenges: incoming.challenges,
      // "Começar em" só anda para frente: vale o mais adiante dos dois lados.
      startKey: [incoming.startKey, financeState.startKey].filter(Boolean).sort().pop() || "",
      // Junta os alertas já disparados nos dois lados, para nenhum repetir.
      budgetAlerts: { ...(financeState.budgetAlerts || {}), ...incoming.budgetAlerts }
    });
  } finally {
    isSyncingFinanceFromCloud = false;
  }
localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(financeState));
  // Redesenhar a aba recria a tabela inteira e a página encolhe por um instante,
  // o que joga a rolagem para o topo. Guarda e devolve a posição para quem está
  // no meio do preenchimento não perder o lugar.
  const scrollBefore = window.scrollY;
  renderFinance();
  if (scrollBefore > 0) window.scrollTo({ top: scrollBefore });
  updateFinanceNavCount();
}

// Sync finance when window gains focus (catches up if realtime missed)
window.addEventListener("focus", () => {
  if (passwordReady) syncFinanceToCloud();
});
// Also sync on visibility change (mobile tab switch)
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && passwordReady) syncFinanceToCloud();
});

function ensureCurrentMonth() {
  const moved = applyFinanceSplitStart();
  const janFixed = applyFinanceJanuary2027();
  const key = financeMonthKeyNow();
  if ((moved || janFixed) && financeState.months.some((m) => m.key === key)) {
    financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === key);
    saveFinance();
    return;
  }
  // Nas duas entradas o mês é o ciclo: do dia 1 ao 5º dia útil ainda vale o
  // mês anterior. O mês do calendário criado vazio nesses dias (estado novo,
  // antes de saber da conta) ficava como o mais recente e travava o do ciclo.
  const early = financeSplitOn() && currentMonthKey() > key
    ? financeState.months.find((m) => m.key === currentMonthKey() && !m.income && !m.income2 && !m.income3 && !m.fixed.length && !m.variable.length && !(m.goals || []).length && !(m.checklist || []).length && !m.description)
    : null;
  if (early) {
    financeState.months = financeState.months.filter((m) => m !== early);
    financeActiveMonthIndex = 0;
    if (financeState.months.some((m) => m.key === key)) {
      financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === key);
      saveFinance();
      return;
    }
  }
  if (financeState.months.some((m) => m.key === key)) return;
  financeState.months.unshift({
    key: key,
    label: monthLabelFor(key),
    income: 0,
    income2: 0,
    fixed: [],
    variable: [],
    goals: [],
    checklist: [],
    description: ""
  });
  materializeRecurring(financeState.months[0]);
  saveFinance();
}
function nextMonthKeyOf(key) {
  const parts = key.split("-").map(Number);
  return monthKeyOf(new Date(parts[0], parts[1], 1));
}
function addNextMonth() {
  const maxKey = financeState.months.reduce((mx, m) => (String(m.key) > mx ? String(m.key) : mx), "");
  const baseKey = maxKey || financeMonthKeyNow();
  let nextKey = nextMonthKeyOf(baseKey);
  let guard = 0;
  while (financeState.months.some((m) => m.key === nextKey) && guard < 60) {
    nextKey = nextMonthKeyOf(nextKey);
    guard++;
  }
  financeState.months.push({
    key: nextKey,
    label: monthLabelFor(nextKey),
    income: 0,
    income2: 0,
    fixed: [],
    variable: [],
    goals: [],
    checklist: [],
    description: ""
  });
  financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === nextKey);
  const repeated = materializeRecurring(financeState.months[financeActiveMonthIndex]) + materializePayees(financeState.months[financeActiveMonthIndex]);
  saveFinance();
  renderFinance();
  showToast(monthLabelFor(nextKey) + " adicionado." + (repeated ? ` ${repeated} ${repeated === 1 ? "gasto repetido entrou" : "gastos repetidos entraram"} sozinho${repeated === 1 ? "" : "s"}.` : ""));
}

let boardMonthKey = null;

function boardMonth() {
  return financeState.months.find((m) => m.key === boardMonthKey) || financeActiveMonth();
}

function openFinanceBoard() {
  boardMonthKey = financeActiveMonth().key;
  renderFinanceBoard();
  $("#financeBoardBackdrop")?.classList.remove("hidden");
}
function closeFinanceBoard() {
  $("#financeBoardBackdrop")?.classList.add("hidden");
  boardMonthKey = null;
}
function renderFinanceBoard() {
  const m = boardMonth();
  if (!m) return;
  const goals = m.goals || (m.goals = []);
  const checklist = m.checklist || (m.checklist = []);
  $("#boardModalTitle").textContent = "Quadro de " + m.label;

  const goalsWrap = $("#boardGoalsList");
  goalsWrap.innerHTML = "";
  goals.forEach((g, i) => {
    const row = document.createElement("div");
    row.className = "board-item";
    const input = document.createElement("input");
    input.className = "board-text-input";
    input.value = g;
    input.addEventListener("input", () => { goals[i] = input.value; saveFinanceSoon(); });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "board-del";
    del.title = "Remover";
    del.innerHTML = "&times;";
    del.addEventListener("click", () => { goals.splice(i, 1); saveFinance(); renderFinanceBoard(); });
    row.appendChild(input);
    row.appendChild(del);
    goalsWrap.appendChild(row);
  });

  const checkWrap = $("#boardCheckList");
  checkWrap.innerHTML = "";
  checklist.forEach((item, i) => {
    const row = document.createElement("div");
    row.className = "board-item" + (item.done ? " done" : "");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "board-check";
    check.checked = item.done;
    check.addEventListener("change", () => { item.done = check.checked; saveFinanceSoon(); });
    const input = document.createElement("input");
    input.className = "board-text-input";
    input.value = item.title;
    input.addEventListener("input", () => { item.title = input.value; saveFinanceSoon(); });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "board-del";
    del.title = "Remover";
    del.innerHTML = "&times;";
    del.addEventListener("click", () => { checklist.splice(i, 1); saveFinance(); renderFinanceBoard(); });
    row.appendChild(check);
    row.appendChild(input);
    row.appendChild(del);
    checkWrap.appendChild(row);
  });

  const desc = $("#boardDescText");
  desc.value = m.description || "";
  $("#boardDescMeta").textContent = (m.description || "").length + " caracteres";
}
function addBoardGoal() {
  const m = boardMonth();
  const inp = $("#boardGoalInput");
  const val = inp.value.trim();
  if (!val) return inp.focus();
  (m.goals || (m.goals = [])).push(val);
  inp.value = "";
  saveFinance();
  renderFinanceBoard();
}
function addBoardCheck() {
  const m = boardMonth();
  const inp = $("#boardCheckInput");
  const val = inp.value.trim();
  if (!val) return inp.focus();
  (m.checklist || (m.checklist = [])).push({ id: makeId(), title: val, done: false });
  inp.value = "";
  saveFinance();
  renderFinanceBoard();
}
function deleteFinanceMonth(key) {
  const m = financeState.months.find((x) => x.key === key);
  if (!m) return;
  const count = m.fixed.length + m.variable.length;
  let msg = "Excluir " + m.label + "?";
  if (count > 0) msg = "Excluir " + m.label + " e todos os seus " + count + " gastos registrados?";
  // Excluir o mês atual: Finanças passa a começar no mês seguinte (senão o
  // mês atual seria recriado vazio na hora).
  const isCurrent = key === financeMonthKeyNow();
  const nextKey = nextMonthKeyOf(key);
  if (isCurrent) msg += "\n\nFinanças passa a começar em " + monthLabelFor(nextKey) + ". Não dá para desfazer.";
  if (!confirm(msg)) return;
  financeState.months = financeState.months.filter((x) => x.key !== key);
  if (isCurrent) financeState.startKey = nextKey;
  financeActiveMonthIndex = Math.max(0, financeActiveMonthIndex - 1);
  if (boardMonthKey === key) closeFinanceBoard();
  if (isCurrent) {
    ensureCurrentMonth();
    financeActiveMonthIndex = Math.max(0, financeState.months.findIndex((x) => x.key === nextKey));
  }
  saveFinance();
  renderFinance();
  showToast(m.label + " excluído." + (isCurrent ? " Finanças começa em " + monthLabelFor(nextKey) + "." : ""));
}

function financeActiveMonth() {
  ensureCurrentMonth();
  const idx = Math.min(Math.max(0, financeActiveMonthIndex), financeState.months.length - 1);
  return financeState.months[idx] || financeState.months[0];
}
// Todos os meses, para consultar (nenhum fica arquivado).
function financeArchivedMonths() {
  return financeState.months.slice();
}
function activeMonthTotals() {
  const m = financeActiveMonth();
  const fixed = sumEntries(m.fixed);
  const variable = sumEntries(m.variable);
  const total = fixed + variable;
  return { fixed, variable, total, income: monthIncome(m), remain: monthIncome(m) - total };
}
function monthIncome(m) {
  return (Number(m && m.income) || 0) + (Number(m && m.income2) || 0) + (Number(m && m.income3) || 0);
}
function financeTotalCount() {
  const m = financeActiveMonth();
  return (m.fixed || []).length + (m.variable || []).length;
}

function financeNavCountEl() {
  return $("#financeCount");
}
function updateFinanceNavCount() {
  const el = financeNavCountEl();
  if (el) {
    el.textContent = financeTotalCount();
    el.dataset.empty = String(financeTotalCount() === 0);
  }
}

function renderFinance() {
  if (!passwordReady) return;
  if (currentView !== "finance") return;
  const section = $("#financeSection");
  if (!section) return;
  section.classList.remove("hidden");
  updateFinanceNavCount();

  if (financeJustEntered) {
    financeJustEntered = false;
    financeTab = "now";
    const nowKey = financeMonthKeyNow();
    financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === nowKey);
    if (financeActiveMonthIndex < 0) financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === latestFinanceMonthKey());
    if (financeActiveMonthIndex < 0) financeActiveMonthIndex = 0;
    pullFinanceFromCloud();
  }

  const m = financeActiveMonth();
  document.getElementById("financeMonthTitle").textContent = m.label;
  const subtitle = document.getElementById("financeMonthSubtitle");
  const nowKey = financeMonthKeyNow();
  subtitle.textContent = m.key === nowKey ? "Mês atual · ritmo das suas finanças."
    : m.key < nowKey ? "Mês anterior · dá para consultar e editar normalmente."
    : "Mês seguinte · planejamento.";
  renderFinanceTabs();
  renderFinanceNow();

  renderMonthChips();
  renderFinanceSummary();
  renderFinanceRows("fixed");
  renderFinanceRows("variable");
  renderFinanceChart();
  renderBudgets();
  renderDebts();
  renderInvestments();
  renderFinanceChallenges();
  renderArchive();
}

