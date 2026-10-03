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
function isMonthEditable(m) {
  const latest = latestFinanceMonthKey();
  if (m && financeUnlockedMonthKey && m.key === financeUnlockedMonthKey) return true;
  return latest ? m.key === latest : true;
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
// Situação de um gasto fixo no mês corrente: dias até vencer (negativo = atrasado).
function fixedDueInfo(entry, month) {
  if (!entry.dueDay || entry.paid || month.key !== currentMonthKey()) return null;
  const due = dueDateFor(month.key, entry.dueDay);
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
  const month = financeState.months.find((m) => m.key === currentMonthKey());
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
  const month = financeState.months.find((m) => m.key === currentMonthKey());
  if (!month) return items;
  month.fixed.forEach((entry) => {
    if (!entry.dueDay || entry.paid) return;
    const due = dueDateFor(month.key, entry.dueDay);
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
    const due = dueDateFor(month.key, d.dueDay);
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
  const months = Array.isArray(raw.months)
    ? raw.months.map((m) => ({
        key: m.key,
        label: m.label || monthLabelFor(m.key),
        income: Number(m.income) || 0,
        fixed: (Array.isArray(m.fixed) ? m.fixed : []).map((e) => ({ id: e.id || makeId(), name: String(e.name || ""), value: Number(e.value) || 0, paid: Boolean(e.paid), dueDay: normalizeDueDay(e.dueDay), seriesId: String(e.seriesId || "") })),
        variable: (Array.isArray(m.variable) ? m.variable : []).map((e) => ({ id: e.id || makeId(), name: String(e.name || ""), value: Number(e.value) || 0, paid: Boolean(e.paid), category: FINANCE_CATEGORIES.includes(e.category) ? e.category : "", seriesId: String(e.seriesId || "") })),
        goals: (Array.isArray(m.goals) ? m.goals : []).filter(Boolean),
        checklist: (Array.isArray(m.checklist) ? m.checklist : []).map((c) => ({ id: c.id || makeId(), title: String(c.title || ""), done: Boolean(c.done) })).filter((c) => c.title),
        description: String(m.description || "")
      }))
    : [];
  const inv = raw.investments || {};
  const normalizeInvestment = (item, fallbackName = "") => ({
    id: item?.id || makeId(),
    name: String(item?.name || fallbackName),
    enabled: item?.enabled !== false,
    target: Number(item?.target) || 0,
    saved: Number(item?.saved) || 0,
    monthly: Number(item?.monthly) || 0,
    institution: String(item?.institution || ""),
    modality: String(item?.modality || ""),
    profitability: String(item?.profitability || ""),
    startDate: String(item?.startDate || ""),
    liquidity: String(item?.liquidity || ""),
    notes: String(item?.notes || "")
  });
  return {
    months,
    budgets: normalizeBudgets(raw.budgets),
    budgetAlerts: normalizeBudgetAlerts(raw.budgetAlerts),
    investments: {
      emergency: normalizeInvestment(inv.emergency, "Reserva de emergência"),
      challenge: normalizeInvestment(inv.challenge, "Desafio Itaú"),
      reserves: (Array.isArray(inv.reserves) ? inv.reserves : []).map((r) => normalizeInvestment(r)),
      goals: Array.isArray(inv.goals) ? inv.goals.filter(Boolean) : []
    },
    debts: normalizeDebts(raw.debts),
    recurring: normalizeRecurring(raw.recurring)
  };
}
function defaultFinanceState() {
  const state = {
    months: [{
      key: currentMonthKey(),
      label: monthLabelFor(currentMonthKey()),
      income: 0,
      fixed: [],
      variable: [],
      goals: [],
      checklist: [],
      description: ""
    }],
    budgets: {},
    budgetAlerts: {},
    investments: {
      emergency: { id: "emergency", name: "Reserva de emergência", enabled: true, target: 0, saved: 0, monthly: 0, institution: "", modality: "", profitability: "", startDate: "", liquidity: "", notes: "" },
      challenge: { id: "challenge", name: "Desafio Itaú", enabled: true, target: 0, saved: 0, monthly: 0, institution: "", modality: "", profitability: "", startDate: "", liquidity: "", notes: "" },
      reserves: [],
      goals: []
    },
    debts: [],
    recurring: []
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
function applyFinanceRemote(data) {
  financeHydrated = true;
  if (!data || !Array.isArray(data.months) || !data.months.length) return;
  if (isTypingNow()) { retryRemoteApplyLater("finance", () => applyFinanceRemote(data)); return; }
  const incoming = normalizeFinance(data);
  isSyncingFinanceFromCloud = true;
  try {
    const byKey = new Map();
    incoming.months.forEach((m) => byKey.set(m.key, m));
    financeState.months.forEach((m) => {
      if (!byKey.has(m.key)) {
        const hasContent =
          Number(m.income) > 0 ||
          m.fixed.length > 0 ||
          m.variable.length > 0 ||
          (m.goals && m.goals.length > 0) ||
          (m.checklist && m.checklist.length > 0) ||
          (m.description && m.description.length > 0);
        if (hasContent) byKey.set(m.key, m);
      }
    });
    financeState = normalizeFinance({
      months: [...byKey.values()],
      investments: incoming.investments,
      budgets: incoming.budgets,
      debts: incoming.debts,
      recurring: incoming.recurring,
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
  const key = currentMonthKey();
  if (financeState.months.some((m) => m.key === key)) return;
  financeState.months.unshift({
    key: key,
    label: monthLabelFor(key),
    income: 0,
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
  const baseKey = maxKey || currentMonthKey();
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
    fixed: [],
    variable: [],
    goals: [],
    checklist: [],
    description: ""
  });
  financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === nextKey);
  const repeated = materializeRecurring(financeState.months[financeActiveMonthIndex]);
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
  if (!confirm(msg)) return;
  financeState.months = financeState.months.filter((x) => x.key !== key);
  financeActiveMonthIndex = Math.max(0, financeActiveMonthIndex - 1);
  if (boardMonthKey === key) closeFinanceBoard();
  saveFinance();
  renderFinance();
  showToast(m.label + " excluído.");
}

function financeActiveMonth() {
  ensureCurrentMonth();
  const idx = Math.min(Math.max(0, financeActiveMonthIndex), financeState.months.length - 1);
  return financeState.months[idx] || financeState.months[0];
}
function financeArchivedMonths() {
  const latest = latestFinanceMonthKey();
  return financeState.months.filter((m) => m.key !== latest);
}
function activeMonthTotals() {
  const m = financeActiveMonth();
  const fixed = sumEntries(m.fixed);
  const variable = sumEntries(m.variable);
  const total = fixed + variable;
  return { fixed, variable, total, remain: (Number(m.income) || 0) - total };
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
    financeUnlockedMonthKey = null;
    financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === latestFinanceMonthKey());
    if (financeActiveMonthIndex < 0) financeActiveMonthIndex = 0;
    pullFinanceFromCloud();
  }

  const m = financeActiveMonth();
  if (financeUnlockedMonthKey && financeUnlockedMonthKey !== m.key) financeUnlockedMonthKey = null;
  document.getElementById("financeMonthTitle").textContent = m.label;
  const subtitle = document.getElementById("financeMonthSubtitle");
  const isLatest = m.key === latestFinanceMonthKey();
  if (isLatest) {
    subtitle.textContent = "Ritmo das suas finanças.";
  } else if (financeUnlockedMonthKey === m.key) {
    subtitle.innerHTML = 'Mês anterior — <strong>destravado para correção</strong>. <button type="button" class="link-btn" data-fin-lock>Travar de novo</button>';
  } else {
    subtitle.innerHTML = 'Mês anterior — arquivado. <button type="button" class="link-btn" data-fin-unlock>Destravar para corrigir</button>';
  }

  renderMonthChips();
  renderFinanceSummary();
  renderFinanceRows("fixed");
  renderFinanceRows("variable");
  renderFinanceChart();
  renderBudgets();
  renderDebts();
  renderInvestments();
  renderArchive();
}

