// ---- Finanças · Contas e prestadores ----
// Aba fixa, fora dos meses: as contas fixas (luz, internet, condomínio…) ficam
// cadastradas uma vez, com valor, vencimento e como pagar, e entram sozinhas em
// cada mês novo (ou num toque no mês aberto). Como viram gastos fixos com
// vencimento, os avisos de "vence amanhã/hoje" já saem pelos lembretes.
// Os prestadores (diarista, eletricista, manicure…) guardam telefone e PIX,
// com atalhos para copiar o PIX, chamar no WhatsApp e lançar um pagamento.
// Também fica aqui o "gasto rápido": valor, descrição e categoria num toque.
// Abas: now (Agora), plan (Planejar), payees (Contas fixas), save (Guardar), history (Histórico).
let financeTab = "now";

function normalizePayees(raw) {
  const str = (v, max) => String(v == null ? "" : v).slice(0, max).trim();
  return (Array.isArray(raw) ? raw : []).map((p) => ({
    id: str(p && p.id, 80) || makeId(),
    kind: p && p.kind === "prestador" ? "prestador" : "conta",
    name: str(p && p.name, 120),
    service: str(p && p.service, 120),
    value: Math.max(0, Math.round((Number(p && p.value) || 0) * 100) / 100),
    dueDay: normalizeDueDay(p && p.dueDay),
    category: FINANCE_CATEGORIES.includes(p && p.category) ? p.category : "",
    pay: str(p && p.pay, 200),
    pix: str(p && p.pix, 200),
    phone: str(p && p.phone, 40),
    notes: str(p && p.notes, 600),
    // Conta pausada não entra nos meses novos.
    active: p && p.active === false ? false : true
  })).filter((p) => p.name);
}
function financePayees(kind) {
  if (!Array.isArray(financeState.payees)) financeState.payees = [];
  return financeState.payees.filter((p) => !kind || p.kind === kind)
    .sort((a, b) => (a.dueDay || 99) - (b.dueDay || 99) || a.name.localeCompare(b.name));
}
// A conta já está no mês? (pelo vínculo ou, para gastos antigos, pelo nome)
function payeeEntryIn(month, payee) {
  return month.fixed.find((e) => e.payeeId === payee.id)
    || month.fixed.find((e) => !e.payeeId && normalizeSearchText(e.name) === normalizeSearchText(payee.name)) || null;
}
function payeeToMonth(month, payee) {
  if (!month || payeeEntryIn(month, payee)) return null;
  const entry = { id: makeId(), name: payee.name, value: payee.value, paid: false, dueDay: payee.dueDay, seriesId: "", entrada: 0, payeeId: payee.id };
  month.fixed.push(entry);
  return entry;
}
// Mês novo: entram as contas ativas que ainda não estão nele.
function materializePayees(month) {
  if (!month) return 0;
  return financePayees("conta").filter((p) => p.active !== false).reduce((n, p) => n + (payeeToMonth(month, p) ? 1 : 0), 0);
}
function payeeWhatsApp(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length <= 11) digits = "55" + digits;
  return "https://wa.me/" + digits;
}
// Gasto rápido: entra nos variáveis do mês indicado (na aba Agora, o mês de
// agora; sem indicar, o mês aberto), na entrada de agora.
function financeQuickExpense({ name, value, category }, month = null) {
  const m = month || financeActiveMonth();
  const amount = Math.round((Number(value) || 0) * 100) / 100;
  if (!m || !(amount > 0)) return null;
  const entry = { id: makeId(), name: String(name || category || "Gasto").trim(), value: amount, paid: true, category: FINANCE_CATEGORIES.includes(category) ? category : "", seriesId: "" };
  if (financeSplitOn()) entry.entrada = financeSplitTotals(m).active === 2 ? 2 : 1;
  m.variable.push(entry);
  saveFinance();
  return entry;
}

// ---- Tela ----
function renderFinanceTabs() {
  const section = $("#financeSection");
  if (!section) return;
  if (!["now", "plan", "payees", "save", "history"].includes(financeTab)) financeTab = "now";
  section.dataset.finTab = financeTab;
  $$("#finTabs [data-fin-tab]").forEach((b) => {
    b.classList.toggle("active", b.dataset.finTab === financeTab);
    b.setAttribute("aria-selected", String(b.dataset.finTab === financeTab));
  });
  if (financeTab === "payees") renderPayees();
}
// O gasto rápido fica na aba Agora e sempre vai para o mês de agora.
function ensureQuickExpense(anchor = $("#finNow [data-now='quick']")) {
  if ($("#finQuick") || !anchor) return;
  anchor.insertAdjacentHTML("afterbegin", `
    <form class="fin-quick" id="finQuick" autocomplete="off">
      <span class="fin-label">Gasto rápido</span>
      <input name="value" inputmode="decimal" placeholder="R$ 0,00" aria-label="Valor" required />
      <input name="name" maxlength="80" placeholder="O que foi? (opcional)" aria-label="Descrição" />
      <div class="fin-quick-cats" role="radiogroup" aria-label="Categoria">${FINANCE_CATEGORIES.map((c, i) =>
        `<label><input type="radio" name="category" value="${escapeHtml(c)}" ${i === 0 ? "checked" : ""}/><span>${escapeHtml(c)}</span></label>`).join("")}</div>
      <button type="submit" class="primary-button">Lançar</button>
    </form>`);
  $("#finQuick").addEventListener("submit", (event) => {
    event.preventDefault();
    const f = event.target;
    const month = financeCurrentMonth();
    const entry = financeQuickExpense({ name: f.elements.name.value, value: parseMoney(f.elements.value.value), category: f.elements.category.value }, month);
    if (!entry) { showToast("Informe o valor do gasto."); return; }
    f.elements.value.value = "";
    f.elements.name.value = "";
    renderFinance();
    showToast(`${formatMoney(entry.value)} em ${entry.category || "variáveis"} lançado${entry.entrada ? " na " + entry.entrada + "ª entrada" : " em " + month.label}.`);
  });
}
function payeeCardHtml(p, month) {
  const inMonth = p.kind === "conta" && month ? payeeEntryIn(month, p) : null;
  const wa = payeeWhatsApp(p.phone);
  const meta = p.kind === "conta"
    ? [p.value ? formatMoney(p.value) : "", p.dueDay ? "vence dia " + p.dueDay : "", p.category, p.pay].filter(Boolean)
    : [p.service, p.phone].filter(Boolean);
  return `
    <li class="payee${p.active !== false ? "" : " paused"}" data-payee="${escapeHtml(p.id)}">
      <div class="payee-main">
        <b>${escapeHtml(p.name)}</b>
        ${meta.length ? `<small>${meta.map(escapeHtml).join(" · ")}</small>` : ""}
        ${p.pix ? `<small class="payee-pix">PIX: ${escapeHtml(p.pix)}</small>` : ""}
        ${p.notes ? `<small class="payee-notes">${escapeHtml(p.notes)}</small>` : ""}
      </div>
      <div class="payee-actions">
        ${p.kind === "conta" ? (inMonth
          ? `<span class="payee-in">${inMonth.paid ? "✓ paga" : "no mês"}</span>`
          : `<button type="button" class="rt-mini" data-payee-add="${escapeHtml(p.id)}">+ No mês</button>`) : ""}
        ${p.kind === "prestador" ? `<button type="button" class="rt-mini" data-payee-pay="${escapeHtml(p.id)}">Paguei</button>` : ""}
        ${p.pix ? `<button type="button" class="rt-mini" data-payee-pix="${escapeHtml(p.id)}">Copiar PIX</button>` : ""}
        ${wa ? `<a class="rt-mini" href="${escapeHtml(wa)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ""}
        <button type="button" class="rt-mini" data-payee-edit="${escapeHtml(p.id)}" aria-label="Editar ${escapeHtml(p.name)}">✎</button>
      </div>
    </li>`;
}
function renderPayees() {
  const box = $("#finPayees");
  if (!box) return;
  const month = financeActiveMonth();
  const contas = financePayees("conta");
  const prest = financePayees("prestador");
  const missing = month ? contas.filter((p) => p.active !== false && !payeeEntryIn(month, p)) : [];
  box.innerHTML = `
    <article class="payee-card">
      <header class="sheet-head"><h3>Contas fixas</h3>
        <div class="payee-head-actions">
          ${missing.length ? `<button type="button" class="add-row-btn" data-payee-addall>Pôr ${missing.length} em ${escapeHtml(month.label)}</button>` : ""}
          <button type="button" class="add-row-btn" data-payee-new="conta">+ Conta</button>
        </div></header>
      <p class="budget-hint">Cadastre uma vez: cada mês novo já começa com elas, e os avisos de vencimento saem sozinhos.</p>
      ${contas.length ? `<ul class="payee-list">${contas.map((p) => payeeCardHtml(p, month)).join("")}</ul>` : `<p class="archive-empty">Nenhuma conta cadastrada.</p>`}
    </article>
    <article class="payee-card">
      <header class="sheet-head"><h3>Prestadores de serviço</h3><button type="button" class="add-row-btn" data-payee-new="prestador">+ Prestador</button></header>
      ${prest.length ? `<ul class="payee-list">${prest.map((p) => payeeCardHtml(p, month)).join("")}</ul>` : `<p class="archive-empty">Nenhum prestador cadastrado.</p>`}
    </article>`;
}
function openPayeeDialog(payee, kind) {
  const p = payee || { kind, name: "", service: "", value: 0, dueDay: 0, category: "", pay: "", pix: "", phone: "", notes: "", active: true };
  const isConta = p.kind === "conta";
  const body = `
    ${appField("Nome", `<input name="name" maxlength="120" required value="${escapeHtml(p.name)}" placeholder="${isConta ? "Ex.: Conta de luz" : "Ex.: Maria (diarista)"}">`)}
    ${isConta ? `
      <div class="an-grid2">
        ${appField("Valor (R$)", `<input name="value" inputmode="decimal" value="${p.value ? escapeHtml(moneyInputDisplay(p.value)) : ""}" placeholder="0,00">`, "Se muda todo mês, ponha uma média")}
        ${appField("Vence dia", `<input name="dueDay" type="number" min="1" max="31" value="${p.dueDay || ""}">`)}
      </div>
      ${appField("Categoria", `<select name="category"><option value="">—</option>${appOptions(FINANCE_CATEGORIES.map((c) => [c, c]), p.category)}</select>`)}
      ${appField("Como pagar", `<input name="pay" maxlength="200" value="${escapeHtml(p.pay)}" placeholder="Débito automático, boleto no app do banco…">`)}`
    : appField("Serviço", `<input name="service" maxlength="120" value="${escapeHtml(p.service)}" placeholder="Ex.: faxina às quintas">`)}
    <div class="an-grid2">
      ${appField("Chave PIX", `<input name="pix" maxlength="200" value="${escapeHtml(p.pix)}">`)}
      ${appField("Telefone / WhatsApp", `<input name="phone" maxlength="40" inputmode="tel" value="${escapeHtml(p.phone)}">`)}
    </div>
    ${appField("Anotações", `<textarea name="notes" rows="2" maxlength="600">${escapeHtml(p.notes)}</textarea>`)}
    ${isConta ? `<label class="bib-check"><input type="checkbox" name="active" ${p.active !== false ? "checked" : ""}/> Entra sozinha nos meses novos</label>` : ""}`;
  const extra = payee ? `<button type="button" class="delete-button" data-payee-delete="${escapeHtml(payee.id)}">Excluir</button>` : "";
  appOpenDialog(payee ? "Editar " + (isConta ? "conta" : "prestador") : isConta ? "Nova conta fixa" : "Novo prestador", body, (form) => {
    const data = {
      kind: p.kind, name: appVal(form, "name"), service: appVal(form, "service"), value: parseMoney(appVal(form, "value")),
      dueDay: Number(appVal(form, "dueDay")) || 0, category: appVal(form, "category"), pay: appVal(form, "pay"),
      pix: appVal(form, "pix"), phone: appVal(form, "phone"), notes: appVal(form, "notes"),
      active: form.elements.active ? form.elements.active.checked : true
    };
    if (!String(data.name).trim()) return false;
    if (!Array.isArray(financeState.payees)) financeState.payees = [];
    const current = payee && financeState.payees.find((x) => x.id === payee.id);
    if (current) Object.assign(current, data);
    else financeState.payees.push({ id: makeId(), ...data });
    financeState.payees = normalizePayees(financeState.payees);
    saveFinance();
    renderFinance();
    return true;
  }, { extra });
}
function openPayeePayDialog(payee) {
  appOpenDialog("Paguei: " + payee.name, `
    ${appField("Valor (R$)", `<input name="value" inputmode="decimal" required placeholder="0,00">`)}
    ${appField("Categoria", `<select name="category">${appOptions(FINANCE_CATEGORIES.map((c) => [c, c]), "Casa")}</select>`)}
    <p class="an-hint">Entra nos gastos variáveis de ${escapeHtml(financeActiveMonth().label)}.</p>`, (form) => {
    const entry = financeQuickExpense({ name: payee.name + (payee.service ? " · " + payee.service : ""), value: parseMoney(appVal(form, "value")), category: appVal(form, "category") });
    if (!entry) { showToast("Informe o valor."); return false; }
    renderFinance();
    showToast(`${formatMoney(entry.value)} lançado para ${payee.name}.`);
    return true;
  }, { submit: "Lançar" });
}
function initPayees() {
  $("#finTabs")?.addEventListener("click", (event) => {
    const b = event.target.closest("[data-fin-tab]");
    if (!b) return;
    financeTab = b.dataset.finTab;
    renderFinance();
  });
  $("#finPayees")?.addEventListener("click", (event) => {
    const b = event.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    const find = (id) => financePayees().find((p) => p.id === id);
    if (d.payeeNew) return openPayeeDialog(null, d.payeeNew);
    if (d.payeeEdit) { const p = find(d.payeeEdit); if (p) openPayeeDialog(p); return; }
    if (d.payeePay) { const p = find(d.payeePay); if (p) openPayeePayDialog(p); return; }
    if (d.payeeAdd) {
      const p = find(d.payeeAdd);
      if (p && payeeToMonth(financeActiveMonth(), p)) { saveFinance(); renderFinance(); showToast(`"${p.name}" entrou em ${financeActiveMonth().label}.`); }
      return;
    }
    if (d.payeeAddall !== undefined) {
      const n = materializePayees(financeActiveMonth());
      if (n) { saveFinance(); renderFinance(); showToast(`${n} ${n === 1 ? "conta entrou" : "contas entraram"} em ${financeActiveMonth().label}.`); }
      return;
    }
    if (d.payeePix) {
      const p = find(d.payeePix);
      if (!p) return;
      const done = () => showToast("PIX copiado: " + p.pix);
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(p.pix).then(done, () => prompt("Copie a chave PIX:", p.pix));
      else prompt("Copie a chave PIX:", p.pix);
    }
  });
  // Excluir fica na janela (genérica) de edição.
  $("#anpdDialog")?.addEventListener("click", (event) => {
    const del = event.target.closest("[data-payee-delete]");
    if (!del) return;
    const p = financePayees().find((x) => x.id === del.dataset.payeeDelete);
    if (!p || !confirm(`Excluir "${p.name}"? Os gastos já lançados nos meses continuam.`)) return;
    financeState.payees = financeState.payees.filter((x) => x.id !== p.id);
    saveFinance();
    appCloseDialog();
    renderFinance();
  });
}
