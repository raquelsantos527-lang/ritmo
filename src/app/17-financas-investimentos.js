// ---- Finanças · Investimentos & Metas ----
// Investimentos (reserva de emergência, desafio e os criados) ficam fora dos
// meses, como as dívidas: cada um guarda quanto já tem, a meta, quanto pretende
// guardar por mês, até quando quer chegar lá, o rendimento estimado e o
// histórico de movimentos (aporte, resgate e rendimento). Com isso o Ritmo
// projeta quando a meta é atingida e quanto precisa guardar por mês para
// cumprir o prazo.
//
// Metas são objetivos com valor e prazo opcionais. Podem estar ligadas a um
// investimento (o progresso vem do que ele tem guardado) ou guardar o próprio
// valor. As metas antigas eram só textos; viram metas sem valor nem prazo.
//
// Atenção: normalizeInvestmentItem/normalizeFinanceGoals rodam no carregamento
// (01-base lê as Finanças do aparelho), antes deste arquivo; por isso aqui só há
// declarações de função, sem `const` de topo usado por elas.

function normalizeMonthKey(value) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || "")) ? String(value) : "";
}
function roundMoney(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
function normalizeInvestmentItem(item, fallbackName = "", fallbackId = "") {
  const it = item && typeof item === "object" ? item : {};
  const rate = Number(String(it.rate ?? "").replace(",", "."));
  return {
    id: String(it.id || fallbackId || makeId()),
    name: String(it.name || fallbackName).trim().slice(0, 120),
    enabled: it.enabled !== false,
    target: Math.max(0, roundMoney(it.target)),
    saved: Math.max(0, roundMoney(it.saved)),
    monthly: Math.max(0, roundMoney(it.monthly)),
    deadline: normalizeMonthKey(it.deadline),
    rate: Number.isFinite(rate) ? Math.max(0, Math.min(100, Math.round(rate * 100) / 100)) : 0,
    institution: String(it.institution || ""),
    modality: String(it.modality || ""),
    profitability: String(it.profitability || ""),
    startDate: String(it.startDate || ""),
    liquidity: String(it.liquidity || ""),
    notes: String(it.notes || ""),
    contributions: (Array.isArray(it.contributions) ? it.contributions : []).map((c) => ({
      id: String((c && c.id) || makeId()),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String((c && c.date) || "")) ? String(c.date) : "",
      kind: ["in", "out", "yield"].includes(c && c.kind) ? c.kind : "in",
      value: Math.max(0, roundMoney(c && c.value)),
      launched: Boolean(c && c.launched)
    })).filter((c) => c.date && c.value > 0).slice(-240)
  };
}
// Id estável para as metas antigas (texto puro): os dois aparelhos migram o
// mesmo texto para o mesmo id, e o merge não duplica a meta.
function legacyGoalId(text, index) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return "meta-" + (h >>> 0).toString(36) + "-" + index;
}
function normalizeFinanceGoals(raw) {
  return (Array.isArray(raw) ? raw : []).map((g, i) => {
    if (typeof g === "string") g = { id: legacyGoalId(g, i), title: g };
    if (!g || typeof g !== "object") return null;
    return {
      id: String(g.id || makeId()),
      title: String(g.title || "").trim().slice(0, 160),
      value: Math.max(0, roundMoney(g.value)),
      saved: Math.max(0, roundMoney(g.saved)),
      deadline: normalizeMonthKey(g.deadline),
      investmentId: String(g.investmentId || ""),
      done: Boolean(g.done),
      doneAt: /^\d{4}-\d{2}-\d{2}$/.test(String(g.doneAt || "")) ? String(g.doneAt) : "",
      createdAt: Number(g.createdAt) || 0
    };
  }).filter((g) => g && g.title);
}

// ---- Contas com meses ----
function monthsBetweenKeys(from, to) {
  const [ya, ma] = String(from).split("-").map(Number);
  const [yb, mb] = String(to).split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
}
function addMonthsToKey(key, n) {
  const [y, m] = String(key).split("-").map(Number);
  return monthKeyOf(new Date(y, m - 1 + n, 1));
}
function shortMonthLabel(key) {
  if (!key) return "";
  const names = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const [y, m] = key.split("-").map(Number);
  return names[m - 1] + "/" + y;
}
function monthsText(n) {
  if (n < 12) return n + (n === 1 ? " mês" : " meses");
  const years = Math.floor(n / 12);
  const rest = n % 12;
  return years + (years === 1 ? " ano" : " anos") + (rest ? " e " + rest + (rest === 1 ? " mês" : " meses") : "");
}

// ---- Investimentos: cálculos ----
function allInvestments() {
  const inv = financeState.investments;
  return [inv.emergency, inv.challenge, ...(inv.reserves || [])].filter(Boolean);
}
function activeInvestments() {
  return allInvestments().filter((i) => i.enabled !== false);
}
function findInvestment(id) {
  return allInvestments().find((i) => i.id === id) || null;
}
function investmentLabel(item) {
  if (item.name) return item.name;
  return item.id === "emergency" ? "Reserva de emergência" : item.id === "challenge" ? "Desafio Itaú" : "Investimento";
}
// Aportes líquidos (aportes − resgates) num mês; rendimento não conta, porque
// não saiu da renda.
function investmentNetIn(item, monthKey) {
  return (item.contributions || []).reduce((n, c) => {
    if (financeMonthKeyOfIso(c.date) !== monthKey) return n;
    return c.kind === "in" ? n + c.value : c.kind === "out" ? n - c.value : n;
  }, 0);
}
function investmentDepositedIn(item, monthKey) {
  return (item.contributions || []).some((c) => c.kind === "in" && financeMonthKeyOfIso(c.date) === monthKey);
}
// Projeção de uma meta de investimento a partir de hoje:
//  - quando chega à meta no ritmo atual (aporte mensal + rendimento);
//  - com prazo, quanto precisa guardar por mês e se está no ritmo.
// Se o aporte deste mês ainda não foi feito, ele conta como o primeiro.
function investmentProjection(item, nowKey = financeMonthKeyNow()) {
  const target = Number(item.target) || 0;
  const saved = Number(item.saved) || 0;
  const monthly = Number(item.monthly) || 0;
  const r = item.rate > 0 ? Math.pow(1 + item.rate / 100, 1 / 12) - 1 : 0;
  const depositedNow = investmentDepositedIn(item, nowKey);
  const out = {
    progress: target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0,
    remaining: Math.max(0, roundMoney(target - saved)),
    reached: target > 0 && saved >= target,
    reachKey: "",
    monthsToTarget: null,
    requiredMonthly: null,
    monthsLeft: null,
    status: target > 0 ? "" : "no-target",
    yearlyYield: r > 0 ? roundMoney(saved * item.rate / 100) : 0
  };
  if (!(target > 0)) return out;
  if (out.reached) { out.status = "reached"; return out; }

  if (monthly > 0 || (r > 0 && saved > 0)) {
    let balance = saved;
    let n = 0;
    while (balance < target - 0.004 && n < 600) { n++; balance = balance * (1 + r) + monthly; }
    if (balance >= target - 0.004) {
      out.monthsToTarget = n;
      out.reachKey = addMonthsToKey(nowKey, depositedNow ? n : n - 1);
    }
  }
  if (item.deadline) {
    const diff = monthsBetweenKeys(nowKey, item.deadline);
    out.monthsLeft = diff;
    if (diff < 0) {
      out.status = "overdue";
    } else {
      const n = Math.max(1, diff + (depositedNow ? 0 : 1));
      const growth = Math.pow(1 + r, n);
      const need = r > 0 ? ((target - saved * growth) * r) / (growth - 1) : (target - saved) / n;
      out.requiredMonthly = Math.max(0, roundMoney(need));
      out.status = monthly + 0.5 >= out.requiredMonthly ? "on-track" : "behind";
    }
  } else {
    out.status = out.reachKey ? "projected" : "no-plan";
  }
  return out;
}
// Média dos gastos dos últimos meses com lançamentos (até 3) — base da
// sugestão de 6 meses para a reserva de emergência.
function averageMonthlySpending() {
  const months = [...financeState.months]
    .sort((a, b) => b.key.localeCompare(a.key))
    .map((m) => sumEntries(m.fixed) + sumEntries(m.variable))
    .filter((v) => v > 0)
    .slice(0, 3);
  return months.length ? months.reduce((a, b) => a + b, 0) / months.length : 0;
}
function investmentsSummary(nowKey = financeMonthKeyNow()) {
  const list = activeInvestments();
  const month = financeState.months.find((m) => m.key === nowKey);
  const income = month ? (Number(month.income) || 0) + (Number(month.income2) || 0) : 0;
  const savedThisMonth = roundMoney(list.reduce((n, i) => n + investmentNetIn(i, nowKey), 0));
  const planned = roundMoney(list.reduce((n, i) => n + (Number(i.monthly) || 0), 0));
  return {
    total: roundMoney(list.reduce((n, i) => n + (Number(i.saved) || 0), 0)),
    targets: roundMoney(list.reduce((n, i) => n + (Number(i.target) || 0), 0)),
    planned,
    savedThisMonth,
    income,
    savingsRate: income > 0 ? savedThisMonth / income : null,
    pendingThisMonth: list.filter((i) => i.monthly > 0 && !investmentDepositedIn(i, nowKey) && !(i.target > 0 && i.saved >= i.target))
  };
}

// Quanto há em cada banco (os sem banco ficam juntos, por último).
function investmentsByBank() {
  const map = new Map();
  activeInvestments().forEach((i) => {
    const bank = String(i.institution || "").trim();
    const k = bank.toLowerCase();
    const row = map.get(k) || { bank, total: 0 };
    row.total = roundMoney(row.total + (Number(i.saved) || 0));
    map.set(k, row);
  });
  return [...map.values()].filter((b) => b.total > 0).sort((a, b) => (!a.bank) - (!b.bank) || b.total - a.total);
}

// ---- Metas: cálculos ----
function goalStatus(goal, nowKey = financeMonthKeyNow()) {
  const inv = goal.investmentId ? findInvestment(goal.investmentId) : null;
  const current = inv ? Number(inv.saved) || 0 : Number(goal.saved) || 0;
  const target = goal.value || (inv ? Number(inv.target) || 0 : 0);
  const monthsLeft = goal.deadline ? monthsBetweenKeys(nowKey, goal.deadline) : null;
  let horizon = "";
  if (monthsLeft !== null) horizon = monthsLeft <= 12 ? "Curto prazo" : monthsLeft <= 60 ? "Médio prazo" : "Longo prazo";
  const remaining = Math.max(0, roundMoney(target - current));
  return {
    investment: inv,
    current,
    target,
    progress: target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0,
    remaining,
    monthsLeft,
    horizon,
    overdue: !goal.done && monthsLeft !== null && monthsLeft < 0,
    perMonth: !goal.done && target > 0 && remaining > 0 && monthsLeft !== null && monthsLeft >= 0 ? roundMoney(remaining / (monthsLeft + 1)) : null
  };
}

// ---- Investimentos: tela ----
function renderInvestments() {
  const grid = document.getElementById("investGrid");
  if (!grid) return;
  const list = activeInvestments();
  grid.innerHTML = list.map(investmentCardHtml).join("") || `<p class="budget-hint">Nenhum investimento ainda. Use “+ Investimento” para começar.</p>`;
  const hidden = allInvestments().filter((i) => i.enabled === false);
  const hiddenWrap = document.getElementById("investHidden");
  if (hiddenWrap) {
    hiddenWrap.innerHTML = hidden.length
      ? `Ocultos: ${hidden.map((i) => `<button type="button" class="debt-edit" data-inv-restore="${escapeHtml(i.id)}">mostrar ${escapeHtml(investmentLabel(i))}</button>`).join(" · ")}`
      : "";
  }
  renderInvestmentsSummary();
  renderGoals();
}
function investmentCardHtml(item) {
  const id = escapeHtml(item.id);
  const field = (label, key) => `
    <label class="invest-row"><span>${label}</span>
      <input class="invest-num" inputmode="decimal" data-inv-field="${key}" data-inv-id="${id}" value="${escapeHtml(moneyInputDisplay(item[key]))}" placeholder="0,00" />
    </label>`;
  const modality = modalityLabel(item.modality);
  const where = item.institution || modality
    ? `<span class="invest-where">🏦 ${[item.institution, modality].filter(Boolean).map(escapeHtml).join(" · ")}</span>`
    : `<button type="button" class="link-btn invest-where missing" data-inv-edit="${id}">+ Informar banco e tipo</button>`;
  return `
    <article class="invest-card" data-inv-card="${id}">
      <div class="invest-head">
        <div class="invest-title"><strong>${escapeHtml(investmentLabel(item))}</strong>${where}</div>
        <button type="button" class="debt-edit" data-inv-edit="${id}">Detalhes</button>
      </div>
      ${field("Já tenho", "saved")}
      ${field("Quero juntar", "target")}
      ${field("Guardo por mês", "monthly")}
      <div class="invest-dyn" data-inv-dyn="${id}">${investmentDynamicHtml(item)}</div>
      <div class="debt-actions">
        ${item.contributions.length ? `<button type="button" class="debt-edit" data-inv-history="${id}">Histórico (${item.contributions.length})</button>` : "<span></span>"}
        <button type="button" class="add-row-btn" data-inv-contrib="${id}">+ Guardar / tirar</button>
      </div>
    </article>`;
}
// Parte do cartão que muda enquanto se digita (barra, projeção, aviso do mês).
// Fica separada dos campos para não recriar o campo em foco.
function investmentDynamicHtml(item) {
  const p = investmentProjection(item);
  const nowKey = financeMonthKeyNow();
  const lines = [];
  let state = "";
  if (p.status === "reached") {
    state = "reached";
    lines.push(`🎉 Chegou lá${item.saved > item.target ? ` — ${escapeHtml(formatMoney(item.saved - item.target))} acima` : ""}.`);
  } else if (p.status === "no-target") {
    if (item.monthly > 0) lines.push(`Guardando <b>${escapeHtml(formatMoney(item.monthly))}</b> por mês. Diga quanto quer juntar para ver quando chega lá.`);
    else lines.push("Diga quanto quer juntar e quanto guarda por mês para ver quando chega lá.");
  } else {
    lines.push(`Faltam <b>${escapeHtml(formatMoney(p.remaining))}</b>.`);
    if (p.status === "overdue") {
      state = "behind";
      lines.push(`O prazo (${escapeHtml(shortMonthLabel(item.deadline))}) já passou. Você pode mudar a data em Detalhes.`);
    } else if (p.requiredMonthly !== null) {
      const when = p.monthsLeft === 0 ? "ainda este mês" : `até ${escapeHtml(shortMonthLabel(item.deadline))}`;
      if (p.status === "on-track") {
        state = "ok";
        lines.push(`✓ Do jeito que está, você chega ${when}${p.reachKey ? ` (lá por ${escapeHtml(shortMonthLabel(p.reachKey))})` : ""}.`);
      } else {
        state = "behind";
        lines.push(`Para chegar ${when}, guarde <b>${escapeHtml(formatMoney(p.requiredMonthly))}/mês</b>${item.monthly > 0 ? ` (hoje: ${escapeHtml(formatMoney(item.monthly))})` : ""}.`);
        if (p.reachKey) lines.push(`Guardando o que guarda hoje, chega em ${escapeHtml(shortMonthLabel(p.reachKey))}.`);
      }
    } else if (p.reachKey) {
      lines.push(`Guardando o que guarda hoje, chega lá em <b>${escapeHtml(shortMonthLabel(p.reachKey))}</b> (${monthsText(p.monthsToTarget)}).`);
    } else {
      lines.push("Diga quanto guarda por mês para ver quando chega lá.");
    }
  }
  if (p.yearlyYield > 0) lines.push(`Rende cerca de ${escapeHtml(formatMoney(p.yearlyYield / 12))} por mês (${String(item.rate).replace(".", ",")}% ao ano).`);
  if (item.id === "emergency") {
    const avg = averageMonthlySpending();
    const suggestion = Math.round(avg * 6 / 100) * 100;
    if (suggestion > 0 && Math.abs(suggestion - item.target) > suggestion * 0.1) {
      lines.push(`💡 6 meses dos seus gastos ≈ <b>${escapeHtml(formatMoney(suggestion))}</b>. <button type="button" class="link-btn" data-inv-suggest="${escapeHtml(item.id)}" data-value="${suggestion}">Usar esse valor</button>`);
    }
  }
  const net = investmentNetIn(item, nowKey);
  let monthChip = "";
  if (investmentDepositedIn(item, nowKey)) monthChip = `<span class="debt-chip">✓ ${escapeHtml(formatMoney(net))} este mês</span>`;
  else if (item.monthly > 0 && p.status !== "reached") monthChip = `<span class="debt-chip pending">Falta guardar este mês</span>`;
  return `
    <div class="invest-track" role="progressbar" aria-valuenow="${p.progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto já juntou"><div class="invest-fill ${state}" style="width:${p.progress}%"></div></div>
    <div class="invest-pct-row"><small class="invest-pct">${item.target > 0 ? p.progress + "%" : ""}</small>${monthChip}</div>
    <p class="invest-proj ${state}">${lines.join("<br>")}</p>`;
}
function renderInvestmentsSummary() {
  const wrap = document.getElementById("investSummary");
  if (!wrap) return;
  const s = investmentsSummary();
  if (!activeInvestments().length) { wrap.innerHTML = ""; return; }
  const monthName = monthLabelFor(financeMonthKeyNow()).split(" ")[0].toLowerCase();
  const rate = s.savingsRate !== null ? `<small>${Math.round(s.savingsRate * 100)}% da renda de ${escapeHtml(monthName)}</small>` : "";
  const plannedHint = s.planned > 0 ? `<small>de ${escapeHtml(formatMoney(s.planned))} combinados</small>` : "";
  const banks = investmentsByBank();
  const byBank = banks.some((b) => b.bank)
    ? `<p class="invest-banks"><span>Onde está:</span> ${banks.map((b) => `${escapeHtml(b.bank || "sem banco informado")} <b>${escapeHtml(formatMoney(b.total))}</b>`).join(" · ")}</p>`
    : "";
  wrap.innerHTML = `
    <div class="debt-summary invest-summary-grid">
      <div><span>Total guardado</span><strong>${escapeHtml(formatMoney(s.total))}</strong>${s.targets > 0 ? `<small>${Math.min(100, Math.round((s.total / s.targets) * 100))}% do que quer juntar</small>` : ""}</div>
      <div><span>Guardado em ${escapeHtml(monthName)}</span><strong>${escapeHtml(formatMoney(s.savedThisMonth))}</strong>${plannedHint}${rate}</div>
      <div><span>Falta guardar este mês</span><strong>${s.pendingThisMonth.length || "—"}</strong><small>${s.pendingThisMonth.length ? escapeHtml(s.pendingThisMonth.map(investmentLabel).join(", ")) : "tudo em dia este mês"}</small></div>
    </div>${byBank}`;
}
function refreshInvestmentCard(item) {
  const dyn = [...document.querySelectorAll("[data-inv-dyn]")].find((el) => el.dataset.invDyn === item.id);
  if (dyn) dyn.innerHTML = investmentDynamicHtml(item);
  renderInvestmentsSummary();
}

// ---- Detalhes (criar/editar) ----
// Tipos salvos com os nomes antigos (ou fora da lista) continuam aparecendo.
const OLD_MODALITY_NAMES = { "Conta remunerada": "Caixinha / conta que rende", "FII": "Fundo imobiliário", "Outra": "Outro" };
function modalityLabel(value) {
  return OLD_MODALITY_NAMES[value] || value || "";
}
function setModalityOption(value) {
  const select = $("#investmentModalityInput");
  const v = modalityLabel(value);
  if (v && ![...select.options].some((o) => o.value === v)) select.add(new Option(v, v));
  select.value = v;
}
let investmentEditing = null; // { item, isNew }
function openInvestmentDetails(item, isNew = false) {
  investmentEditing = { item, isNew };
  $("#investmentDetailsEyebrow").textContent = isNew ? "Novo investimento" : "Investimento";
  $("#investmentDetailsTitle").textContent = isNew ? "Para onde vai o dinheiro?" : investmentLabel(item);
  $("#investmentNameInput").value = isNew ? "" : investmentLabel(item);
  $("#investmentSavedInput").value = moneyInputDisplay(item.saved);
  $("#investmentTargetInput").value = moneyInputDisplay(item.target);
  $("#investmentMonthlyInput").value = moneyInputDisplay(item.monthly);
  $("#investmentDeadlineInput").value = item.deadline || "";
  $("#investmentRateInput").value = item.rate ? String(item.rate).replace(".", ",") : "";
  $("#investmentInstitutionInput").value = item.institution || "";
  setModalityOption(item.modality);
  $("#investmentNotesInput").value = item.notes || "";
  $("#deleteInvestmentDetailsBtn").classList.toggle("hidden", isNew);
  $("#deleteInvestmentDetailsBtn").textContent = item.id === "emergency" || item.id === "challenge" ? "Ocultar" : "Excluir";
  renderInvestmentHistory(item);
  $("#investmentDetailsBackdrop").classList.remove("hidden");
  setTimeout(() => $(isNew ? "#investmentNameInput" : "#investmentInstitutionInput")?.focus(), 30);
}
function renderInvestmentHistory(item) {
  const box = $("#investmentHistory");
  if (!box) return;
  const kinds = { in: "Guardei", out: "Tirei", yield: "Rendeu" };
  const rows = (item.contributions || []).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 24);
  box.classList.toggle("hidden", !rows.length);
  box.innerHTML = rows.length ? `<h4>Histórico</h4><ul>${rows.map((c) => `
    <li><span>${escapeHtml(formatDateWithYear(c.date))} · ${kinds[c.kind]}</span><b class="${c.kind === "out" ? "neg" : ""}">${c.kind === "out" ? "−" : "+"}${escapeHtml(formatMoney(c.value))}</b><button type="button" class="debt-edit" data-inv-undo="${escapeHtml(c.id)}">Desfazer</button></li>`).join("")}</ul>` : "";
}
function closeInvestmentDetails() {
  $("#investmentDetailsBackdrop").classList.add("hidden");
  investmentEditing = null;
}
function saveInvestmentDetails(event) {
  event.preventDefault();
  if (!investmentEditing) return;
  const { item, isNew } = investmentEditing;
  const name = $("#investmentNameInput").value.trim();
  if (!name) return;
  Object.assign(item, normalizeInvestmentItem({
    ...item,
    name,
    saved: parseMoney($("#investmentSavedInput").value),
    target: parseMoney($("#investmentTargetInput").value),
    monthly: parseMoney($("#investmentMonthlyInput").value),
    deadline: $("#investmentDeadlineInput").value,
    rate: $("#investmentRateInput").value,
    institution: $("#investmentInstitutionInput").value.trim(),
    modality: $("#investmentModalityInput").value,
    notes: $("#investmentNotesInput").value.trim()
  }));
  if (isNew) financeState.investments.reserves.push(item);
  saveFinance();
  closeInvestmentDetails();
  renderInvestments();
  showToast(isNew ? `"${name}" criado.` : "Investimento salvo.");
}
function deleteActiveInvestment() {
  if (!investmentEditing || investmentEditing.isNew) return;
  const { item } = investmentEditing;
  const inv = financeState.investments;
  if (item.id === "emergency" || item.id === "challenge") {
    if (!confirm(`Ocultar "${investmentLabel(item)}"? Os valores ficam guardados e você pode mostrar de novo.`)) return;
    item.enabled = false;
  } else {
    if (!confirm(`Excluir "${investmentLabel(item)}" e o histórico de movimentos? Gastos já lançados nos meses continuam.`)) return;
    inv.reserves = inv.reserves.filter((r) => r.id !== item.id);
  }
  inv.goals.forEach((g) => { if (g.investmentId === item.id) g.investmentId = ""; });
  saveFinance();
  closeInvestmentDetails();
  renderInvestments();
}
function undoInvestmentMovement(movementId) {
  const item = investmentEditing && investmentEditing.item;
  const c = item && item.contributions.find((x) => x.id === movementId);
  if (!c) return;
  const extra = c.launched ? " O gasto lançado no mês continua lá." : "";
  if (!confirm(`Desfazer o movimento de ${formatMoney(c.value)} em ${formatDateWithYear(c.date)}?${extra}`)) return;
  item.contributions = item.contributions.filter((x) => x.id !== movementId);
  item.saved = Math.max(0, roundMoney(item.saved + (c.kind === "out" ? c.value : -c.value)));
  $("#investmentSavedInput").value = moneyInputDisplay(item.saved);
  saveFinance();
  renderInvestments();
  renderInvestmentHistory(item);
}

// ---- Aporte / resgate / rendimento ----
let investContribId = null;
function investContribMonth(iso) {
  const month = financeState.months.find((m) => m.key === financeMonthKeyOfIso(iso));
  return month && isMonthEditable(month) ? month : null;
}
function updateInvestContribForm() {
  const f = $("#investContribForm");
  const item = findInvestment(investContribId);
  if (!f || !item) return;
  const kind = f.elements.namedItem("kind").value;
  const month = investContribMonth(f.elements.namedItem("date").value);
  const canLaunch = kind === "in" && Boolean(month);
  $("#investContribFixedRow").classList.toggle("hidden", !canLaunch);
  if (month) $("#investContribFixedLabel").textContent = `Contar como gasto de ${debtMonthLabel(month.key)} (sai do que sobra no mês)`;
  const hints = {
    in: "Soma ao que você já tem e conta como dinheiro guardado no mês.",
    out: "Diminui o que você tem. Use quando tirar o dinheiro para usar.",
    yield: "O banco pagou juros: soma ao que você tem, mas não conta como guardado do seu salário."
  };
  $("#investContribHint").textContent = hints[kind];
}
function openInvestContribModal(item) {
  const f = $("#investContribForm");
  if (!f) return;
  investContribId = item.id;
  $("#investContribTitle").textContent = investmentLabel(item);
  const p = investmentProjection(item);
  const suggested = p.status === "behind" && p.requiredMonthly ? p.requiredMonthly : item.monthly;
  f.elements.namedItem("kind").value = "in";
  f.querySelector('input[name="kind"][value="in"]').checked = true;
  f.elements.namedItem("value").value = suggested ? moneyInputDisplay(suggested) : "";
  f.elements.namedItem("date").value = today();
  f.elements.namedItem("fixed").checked = false;
  updateInvestContribForm();
  $("#investContribBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("value").focus(), 30);
}
function closeInvestContribModal() {
  $("#investContribBackdrop")?.classList.add("hidden");
  investContribId = null;
}
function submitInvestContrib(event) {
  event.preventDefault();
  const item = findInvestment(investContribId);
  if (!item) return closeInvestContribModal();
  const f = event.currentTarget;
  const kind = f.elements.namedItem("kind").value || "in";
  const value = parseMoney(f.elements.namedItem("value").value);
  const date = f.elements.namedItem("date").value || today();
  if (!(value > 0)) { alert("Informe o valor."); return; }
  if (kind === "out" && value > item.saved + 0.004 && !confirm(`Você está tirando ${formatMoney(value)}, mas só tem ${formatMoney(item.saved)} aqui. Registrar mesmo assim?`)) return;
  const month = investContribMonth(date);
  const launch = kind === "in" && month && f.elements.namedItem("fixed").checked;
  const wasReached = item.target > 0 && item.saved >= item.target;
  item.contributions.push({ id: makeId(), date, kind, value, launched: Boolean(launch) });
  item.saved = Math.max(0, roundMoney(item.saved + (kind === "out" ? -value : value)));
  if (launch) month.fixed.push({ id: makeId(), name: "Investimento · " + investmentLabel(item), value, paid: true, dueDay: 0, seriesId: "" });
  const reachedNow = !wasReached && item.target > 0 && item.saved >= item.target;
  saveFinance();
  closeInvestContribModal();
  renderFinance();
  const verb = { in: "Guardado", out: "Retirado", yield: "Rendeu" }[kind];
  showToast(reachedNow ? `🎉 "${investmentLabel(item)}" chegou lá!` : `${verb}: ${formatMoney(value)}.${launch ? " Também entrou nos gastos do mês." : ""}`);
}

// ---- Metas: tela ----
function renderGoals() {
  const wrap = document.getElementById("goalsCard");
  if (!wrap) return;
  const goals = financeState.investments.goals || [];
  const nowKey = financeMonthKeyNow();
  const open = goals.filter((g) => !g.done).sort((a, b) =>
    (!a.deadline) - (!b.deadline) || String(a.deadline).localeCompare(String(b.deadline)) || (a.createdAt || 0) - (b.createdAt || 0));
  const done = goals.filter((g) => g.done).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
  const perMonthTotal = roundMoney(open.reduce((n, g) => n + (goalStatus(g, nowKey).perMonth || 0), 0));

  const item = (g) => {
    const s = goalStatus(g, nowKey);
    const chips = [];
    if (s.horizon && !g.done && !s.overdue) chips.push(`<span class="goal-chip">${s.horizon}</span>`);
    if (g.deadline) {
      let when = "até " + shortMonthLabel(g.deadline);
      if (!g.done) {
        if (s.overdue) when = `prazo passou (${shortMonthLabel(g.deadline)})`;
        else if (s.monthsLeft === 0) when = "vence este mês";
        else when += ` · faltam ${monthsText(s.monthsLeft)}`;
      }
      chips.push(`<span class="goal-chip ${s.overdue ? "late" : ""}">${escapeHtml(when)}</span>`);
    }
    if (s.investment) chips.push(`<span class="goal-chip link">💰 ${[investmentLabel(s.investment), s.investment.institution].filter(Boolean).map(escapeHtml).join(" · ")}</span>`);
    const money = s.target > 0 ? `
      <div class="budget-bar goal-bar" role="progressbar" aria-valuenow="${s.progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto já juntou"><span style="width:${s.progress}%"></span></div>
      <p class="goal-money"><b>${escapeHtml(formatMoney(s.current))}</b> de ${escapeHtml(formatMoney(s.target))} · ${s.progress}%${s.perMonth ? ` · guardar <b>${escapeHtml(formatMoney(s.perMonth))}/mês</b>` : ""}${!g.done && s.target > 0 && s.remaining === 0 ? " · ✓ o dinheiro já está guardado" : ""}</p>` : "";
    return `
      <li class="goal-row ${g.done ? "done" : ""} ${s.overdue ? "late" : ""}">
        <input type="checkbox" class="goal-check" data-goal-done="${escapeHtml(g.id)}" ${g.done ? "checked" : ""} aria-label="Meta conquistada" />
        <div class="goal-body">
          <button type="button" class="goal-title" data-goal-edit="${escapeHtml(g.id)}">${escapeHtml(g.title)}</button>
          ${chips.length ? `<div class="goal-chips">${chips.join("")}</div>` : ""}
          ${g.done ? `<p class="goal-money">Conquistada${g.doneAt ? " em " + escapeHtml(formatDateWithYear(g.doneAt)) : ""} 🎉</p>` : money}
        </div>
      </li>`;
  };

  wrap.innerHTML = `
    <div class="sheet-head">
      <h3>Metas</h3>
      <button type="button" class="add-row-btn" data-goal-new>+ Meta</button>
    </div>
    ${open.length ? `
      ${perMonthTotal > 0 ? `<p class="goal-summary">Para chegar em todas no prazo, guarde cerca de <b>${escapeHtml(formatMoney(perMonthTotal))}</b> por mês no total.</p>` : ""}
      <ul class="goal-list">${open.map(item).join("")}</ul>`
    : `<p class="budget-hint goal-empty">${done.length ? "Todas as metas conquistadas. 🎉 Que tal a próxima?" : "Anote o que quer conquistar — viagem, troca do carro, quitar uma dívida — com valor e prazo, e o Ritmo mostra quanto guardar por mês."}</p>`}
    ${done.length ? `
      <details class="debt-closed goal-done-list">
        <summary>Conquistadas (${done.length})</summary>
        <ul class="goal-list">${done.map(item).join("")}</ul>
      </details>` : ""}`;
}

let goalEditingId = null;
function openGoalModal(goal) {
  const f = $("#goalForm");
  if (!f) return;
  goalEditingId = goal ? goal.id : null;
  $("#goalTitle").textContent = goal ? "Editar meta" : "Nova meta";
  const select = f.elements.namedItem("investmentId");
  select.innerHTML = `<option value="">Em nenhum investimento (eu digo quanto tenho)</option>` +
    activeInvestments().map((i) => `<option value="${escapeHtml(i.id)}">${[investmentLabel(i), i.institution].filter(Boolean).map(escapeHtml).join(" · ")} · ${escapeHtml(formatMoney(i.saved))}</option>`).join("");
  f.elements.namedItem("title").value = goal ? goal.title : "";
  f.elements.namedItem("value").value = goal ? moneyInputDisplay(goal.value) : "";
  f.elements.namedItem("deadline").value = goal ? goal.deadline : "";
  select.value = goal && findInvestment(goal.investmentId) ? goal.investmentId : "";
  f.elements.namedItem("saved").value = goal ? moneyInputDisplay(goal.saved) : "";
  updateGoalSavedRow();
  $("#goalDelete").classList.toggle("hidden", !goal);
  $("#goalBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("title").focus(), 30);
}
function updateGoalSavedRow() {
  const f = $("#goalForm");
  if (f) $("#goalSavedRow").classList.toggle("hidden", Boolean(f.elements.namedItem("investmentId").value));
}
function closeGoalModal() {
  $("#goalBackdrop")?.classList.add("hidden");
  goalEditingId = null;
}
function submitGoal(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const get = (name) => f.elements.namedItem(name).value;
  const title = get("title").trim();
  if (!title) return;
  const goals = financeState.investments.goals;
  let goal = goals.find((g) => g.id === goalEditingId);
  if (!goal) {
    goal = { id: makeId(), done: false, doneAt: "", createdAt: Date.now() };
    goals.push(goal);
  }
  Object.assign(goal, normalizeFinanceGoals([{
    ...goal, title, value: parseMoney(get("value")), deadline: get("deadline"),
    investmentId: get("investmentId"), saved: get("investmentId") ? 0 : parseMoney(get("saved"))
  }])[0]);
  saveFinance();
  closeGoalModal();
  renderGoals();
  showToast("Meta salva.");
}
function deleteGoal() {
  const goals = financeState.investments.goals;
  const goal = goals.find((g) => g.id === goalEditingId);
  if (!goal || !confirm(`Excluir a meta "${goal.title}"?`)) return;
  financeState.investments.goals = goals.filter((g) => g.id !== goal.id);
  saveFinance();
  closeGoalModal();
  renderGoals();
}
function toggleGoalDone(id, done) {
  const goal = financeState.investments.goals.find((g) => g.id === id);
  if (!goal) return;
  goal.done = done;
  goal.doneAt = done ? today() : "";
  saveFinance();
  renderGoals();
  if (done) showToast(`🎉 Meta conquistada: ${goal.title}`);
}

// ---- Ligações ----
function initInvestments() {
  const card = $("#investmentsCard");
  card?.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (btn) {
      if (btn.dataset.invNew !== undefined) return openInvestmentDetails(normalizeInvestmentItem({}, ""), true);
      if (btn.dataset.invRestore) {
        const item = findInvestment(btn.dataset.invRestore);
        if (item) { item.enabled = true; saveFinance(); renderInvestments(); }
        return;
      }
      if (btn.dataset.invSuggest) {
        const item = findInvestment(btn.dataset.invSuggest);
        if (!item) return;
        item.target = Number(btn.dataset.value) || item.target;
        saveFinance();
        renderInvestments();
        return;
      }
      const id = btn.dataset.invEdit || btn.dataset.invHistory || btn.dataset.invContrib;
      const item = id && findInvestment(id);
      if (!item) return;
      if (btn.dataset.invContrib) return openInvestContribModal(item);
      return openInvestmentDetails(item);
    }
    // Clicar no cartão (fora dos campos) abre os detalhes, como antes.
    const art = event.target.closest("[data-inv-card]");
    if (art && !event.target.closest("input, label")) {
      const item = findInvestment(art.dataset.invCard);
      if (item) openInvestmentDetails(item);
    }
  });
  // Os campos do cartão escrevem direto no investimento e só atualizam a parte
  // dinâmica: redesenhar o cartão a cada tecla apagaria o campo em foco.
  card?.addEventListener("input", (event) => {
    const input = event.target.closest("[data-inv-field]");
    if (!input) return;
    const item = findInvestment(input.dataset.invId);
    if (!item) return;
    item[input.dataset.invField] = Math.max(0, parseMoney(input.value));
    refreshInvestmentCard(item);
    saveFinanceSoon();
  });
  card?.addEventListener("focusout", (event) => {
    const input = event.target.closest("[data-inv-field]");
    if (!input) return;
    const item = findInvestment(input.dataset.invId);
    if (item) input.value = moneyInputDisplay(item[input.dataset.invField]);
  });

  $("#closeInvestmentDetailsBtn")?.addEventListener("click", closeInvestmentDetails);
  $("#cancelInvestmentDetailsBtn")?.addEventListener("click", closeInvestmentDetails);
  $("#deleteInvestmentDetailsBtn")?.addEventListener("click", deleteActiveInvestment);
  $("#investmentDetailsForm")?.addEventListener("submit", saveInvestmentDetails);
  $("#investmentDetailsBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeInvestmentDetails(); });
  $("#investmentHistory")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-inv-undo]");
    if (btn) undoInvestmentMovement(btn.dataset.invUndo);
  });

  $("#investContribForm")?.addEventListener("submit", submitInvestContrib);
  $("#investContribForm")?.addEventListener("change", updateInvestContribForm);
  $("#investContribClose")?.addEventListener("click", closeInvestContribModal);
  $("#investContribCancel")?.addEventListener("click", closeInvestContribModal);
  $("#investContribBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeInvestContribModal(); });

  $("#goalsCard")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn.dataset.goalNew !== undefined) return openGoalModal(null);
    if (btn.dataset.goalEdit) {
      const goal = financeState.investments.goals.find((g) => g.id === btn.dataset.goalEdit);
      if (goal) openGoalModal(goal);
    }
  });
  $("#goalsCard")?.addEventListener("change", (event) => {
    const box = event.target.closest("[data-goal-done]");
    if (box) toggleGoalDone(box.dataset.goalDone, box.checked);
  });
  $("#goalForm")?.addEventListener("submit", submitGoal);
  $("#goalForm")?.elements.namedItem("investmentId")?.addEventListener("change", updateGoalSavedRow);
  $("#goalClose")?.addEventListener("click", closeGoalModal);
  $("#goalCancel")?.addEventListener("click", closeGoalModal);
  $("#goalDelete")?.addEventListener("click", deleteGoal);
  $("#goalBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeGoalModal(); });
}
