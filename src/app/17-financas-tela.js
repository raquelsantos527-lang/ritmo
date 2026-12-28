function renderFinanceSummary() {
  const m = financeActiveMonth();
  const t = activeMonthTotals();
  const incomeInput = document.getElementById("finIncomeInput");
  if (incomeInput && document.activeElement !== incomeInput) {
    incomeInput.value = moneyInputDisplay(m.income);
  }
  document.getElementById("finFixedTotal").textContent = formatMoney(t.fixed);
  document.getElementById("finVariableTotal").textContent = formatMoney(t.variable);
  document.getElementById("finTotal").textContent = formatMoney(t.total);
  const remainEl = document.getElementById("finRemain");
  remainEl.textContent = formatMoney(t.remain);
  remainEl.classList.toggle("negative", t.remain < 0);
  renderFinanceSplit(m);
  if (financeSplitOn()) document.getElementById("finPerDay")?.classList.add("hidden");
  else renderFinancePerDay(m, t);
}
// ---- Duas entradas: cartões dos períodos e selo de entrada nos gastos ----
function financeShortDate(d) {
  return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0");
}
function financeWeekdayDate(d) {
  return d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "") + " " + financeShortDate(d);
}
// As três colunas: 1ª entrada = pagamento (5º dia útil), 2ª = adiantamento (dia 20, ajustável) e renda
// extra (sem data). Cada uma tem a sua sobra; nada passa de uma para outra.
const FINANCE_POTS = [1, 2, 3];
const FINANCE_POT_INCOME_FIELD = { 1: "income", 2: "income2", 3: "income3" };
function financePotName(n) {
  return n === 3 ? "Renda extra" : `${n}ª entrada`;
}
function ensureSplitCards() {
  const wrap = document.getElementById("finSplit");
  if (!wrap || wrap.children.length) return wrap;
  wrap.innerHTML = FINANCE_POTS.map((n) => `
    <div class="fin-period p${n}" data-period="${n}">
      <div class="fin-period-top"><span class="fin-label" data-f="title"></span><span class="fin-period-pill" data-f="pill"></span></div>
      <input type="text" class="fin-money-input" id="finIncome${n}Input" inputmode="decimal" placeholder="0,00" aria-label="Valor da ${financePotName(n).toLowerCase()}" />
      ${n === 3 ? "" : `<label class="fin-income-date">${n === 1 ? "Pagamento (5º dia útil)" : "Adiantamento (dia 20)"} em <input type="date" id="finIncomeDate${n === 1 ? "" : "2"}Input" /></label>`}
      <div class="fin-period-lines">
        <div><span data-f="fixedLabel"></span><span data-f="fixed"></span></div>
        <div class="fin-period-sub" data-f="fixedNote"></div>
        <div><span>Gastos variáveis</span><span data-f="variable"></span></div>
        <div data-f="debtsRow"><span>Parcelas a pagar</span><span data-f="debts"></span></div>
        <div data-f="moveRow"><span data-f="moveLabel"></span><span data-f="move"></span></div>
      </div>
      <div class="fin-period-remain"><span class="fin-label" data-f="remainLabel"></span><strong data-f="remain"></strong><small data-f="perDay"></small></div>
    </div>`).join("");
  FINANCE_POTS.forEach((n) => {
    const input = document.getElementById(`finIncome${n}Input`);
    const field = FINANCE_POT_INCOME_FIELD[n];
    input.addEventListener("input", () => {
      const m = financeActiveMonth();
      if (!isMonthEditable(m)) return;
      m[field] = parseMoney(input.value);
      saveFinanceSoon();
    });
    input.addEventListener("blur", () => {
      input.value = moneyInputDisplay(financeActiveMonth()[field]);
      renderFinanceSummary();
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
  });
  // O mês financeiro começa no dia em que a receita entra: vazio = 5º dia útil.
  document.getElementById("finIncomeDateInput")?.addEventListener("change", (event) => {
    const m = financeActiveMonth();
    const value = event.target.value;
    if (value && !financeIncomeDateValid(m.key, value)) {
      showToast("Essa data fica longe do mês. Use um dia entre o fim do mês anterior e o dia 25.");
      event.target.value = m.incomeDate || "";
      return;
    }
    if (value && value >= toIsoDate(financeSecondStart(m.key))) {
      showToast(`O pagamento (1ª entrada) vem antes do adiantamento (${financeShortDate(financeSecondStart(m.key))}). Use o dia em que o salário caiu.`);
      event.target.value = m.incomeDate || "";
      return;
    }
    if (value) m.incomeDate = value; else delete m.incomeDate;
    saveFinance();
    renderFinance();
    showToast(value ? `${m.label} começa em ${financeShortDate(financeMonthStart(m.key))}.` : `${m.label} volta a começar no 5º dia útil.`);
  });
  // A 2ª entrada cai no dia 20; se caiu em outro dia, anota aqui (vazio = dia 20).
  document.getElementById("finIncomeDate2Input")?.addEventListener("change", (event) => {
    const m = financeActiveMonth();
    if (!isMonthEditable(m)) { event.target.value = m.income2Date || ""; return; }
    const value = event.target.value;
    if (value && !financeSecondDateFits(m.key, value)) {
      const next = financeMonthStart(nextMonthKeyOf(m.key));
      showToast(`A 2ª entrada precisa cair depois da 1ª (${financeShortDate(financeMonthStart(m.key))}) e antes da 1ª do mês seguinte (${financeShortDate(next)}).`);
      event.target.value = m.income2Date || "";
      return;
    }
    if (value) m.income2Date = value; else delete m.income2Date;
    saveFinance();
    renderFinance();
    showToast(value ? `2ª entrada de ${m.label} em ${financeShortDate(financeSecondStart(m.key))}.` : `2ª entrada de ${m.label} volta para o dia 20.`);
  });
  return wrap;
}
function renderFinanceSplit(m) {
  const on = financeSplitOn();
  document.querySelector(".finance-summary")?.classList.toggle("split", on);
  const wrap = on ? ensureSplitCards() : document.getElementById("finSplit");
  if (!wrap) return;
  wrap.classList.toggle("hidden", !on);
  if (!on) return;
  const totalEl = document.getElementById("finIncomeTotal");
  if (totalEl) totalEl.textContent = formatMoney(monthIncome(m));
  const t = financeSplitTotals(m);
  const b = t.bounds;
  const editable = isMonthEditable(m);
  FINANCE_POTS.forEach((n) => {
    const card = wrap.querySelector(`[data-period="${n}"]`);
    const p = t["p" + n];
    const f = (name) => card.querySelector(`[data-f="${name}"]`);
    const extra = n === 3;
    const start = n === 1 ? b.start1 : b.start2;
    const end = n === 1 ? b.end1 : b.end2;
    card.classList.toggle("now", t.active === n);
    f("title").textContent = extra ? "Renda extra" : `${n}ª entrada · ${financeWeekdayDate(start)}`;
    if (!extra) {
      const field = n === 1 ? "incomeDate" : "income2Date";
      const dateInput = document.getElementById(n === 1 ? "finIncomeDateInput" : "finIncomeDate2Input");
      if (dateInput && document.activeElement !== dateInput) dateInput.value = m[field] || toIsoDate(start);
      dateInput?.classList.toggle("is-default", !m[field]);
      if (dateInput && n === 1) dateInput.max = toIsoDate(new Date(b.start2.getFullYear(), b.start2.getMonth(), b.start2.getDate() - 1));
      if (dateInput && n === 2) {
        const next = financeMonthStart(nextMonthKeyOf(m.key));
        dateInput.min = toIsoDate(new Date(b.start1.getFullYear(), b.start1.getMonth(), b.start1.getDate() + 1));
        dateInput.max = toIsoDate(new Date(next.getFullYear(), next.getMonth(), next.getDate() - 1));
      }
    }
    const pill = f("pill");
    const until = financeDayDiff(new Date(), start);
    pill.textContent = extra ? "" : t.active === n ? "Agora" : t.active === 2 && n === 1 ? "Encerrado" : t.active === 1 && n === 2 ? (until === 1 ? "amanhã" : `em ${until} dias`) : "";
    pill.className = "fin-period-pill" + (t.active === n ? " now" : pill.textContent ? " other" : "");
    const input = document.getElementById(`finIncome${n}Input`);
    input.disabled = !editable;
    if (document.activeElement !== input) input.value = moneyInputDisplay(m[FINANCE_POT_INCOME_FIELD[n]]);
    f("fixedLabel").textContent = `Gastos fixos (${p.fixedCount})`;
    f("fixed").textContent = p.fixed ? "− " + formatMoney(p.fixed) : formatMoney(0);
    f("fixedNote").textContent = !p.fixedCount ? "" : p.fixedPaid === p.fixedCount ? "todas pagas" : p.fixedPaid ? `${p.fixedPaid} paga${p.fixedPaid === 1 ? "" : "s"} de ${p.fixedCount}` : "nenhuma paga ainda";
    f("variable").textContent = p.variable ? "− " + formatMoney(p.variable) : formatMoney(0);
    f("debtsRow").classList.toggle("hidden", !p.debts);
    f("debts").textContent = "− " + formatMoney(p.debts);
    const moved = n === 1 ? p.moveOut : n === 2 ? p.moveIn : 0;
    f("moveRow").classList.toggle("hidden", !moved);
    f("moveLabel").textContent = n === 1 ? "Separado para a 2ª" : "Separado da 1ª";
    f("move").textContent = (n === 1 ? "− " : "+ ") + formatMoney(moved || 0);
    const preview = n === 2 && t.active === 1;
    f("remainLabel").textContent = extra ? "Sobra da renda extra" : preview ? `Previsto para ${financeShortDate(start)} a ${financeShortDate(end)}` : `Sobra até ${financeShortDate(end)}`;
    const remain = f("remain");
    remain.textContent = formatMoney(p.remain);
    remain.classList.toggle("negative", p.remain < 0);
    const perDay = f("perDay");
    const days = p.daysLeft;
    const show = !extra && days > 0 && (t.active === n || preview);
    perDay.classList.toggle("hidden", !show && !(extra && p.remain < 0));
    perDay.classList.toggle("negative", p.remain < 0);
    if (extra) {
      perDay.textContent = p.remain < 0 ? `Faltam ${formatMoney(-p.remain)} para os gastos daqui` : "";
    } else if (show) {
      const value = formatMoney(Math.floor((p.remain / days) * 100) / 100);
      perDay.textContent = p.remain < 0
        ? `Passou ${formatMoney(-p.remain)} do que tinha para o período`
        : preview ? `≈ ${value} por dia nos ${days} dias`
        : days === 1 ? `${value} hoje, último dia do período` : `${value} por dia nos ${days} dias que faltam`;
    }
  });
}
// Passa um gasto para outra coluna (a escolha vale nos próximos meses, se o
// gasto se repete).
function moveFinanceEntry(entry, kind, n) {
  const m = financeActiveMonth();
  if (!isMonthEditable(m) || !FINANCE_POTS.includes(n) || entryEntrada(entry, m.key, kind) === n) return false;
  entry.entrada = n;
  syncRecurringFromEntry(entry);
  saveFinance();
  renderFinanceRows(kind);
  renderFinanceSummary();
  showToast(`${entry.name || "Gasto"} foi para ${financePotName(n).toLowerCase()}`);
  return true;
}
// Alça de arrastar do gasto. Funciona com mouse e com o dedo (pointer events,
// não o arrastar nativo do navegador, que não existe no celular). Pelo
// teclado, Enter ou espaço leva o gasto para a próxima coluna.
function financeDragHandle(entry, kind, tr) {
  const handle = document.createElement("button");
  handle.type = "button";
  handle.className = "fin-drag-handle";
  handle.innerHTML = "<span aria-hidden='true'>⠿</span>";
  handle.title = "Arraste para outra coluna";
  handle.setAttribute("aria-label", `Mover ${entry.name || "gasto"} para outra coluna`);
  handle.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    ev.preventDefault();
    const n = entryEntrada(entry, financeActiveMonth().key, kind);
    moveFinanceEntry(entry, kind, (n % 3) + 1);
  });
  handle.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    try { handle.setPointerCapture(ev.pointerId); } catch {}
    const ghost = document.createElement("div");
    ghost.className = "fin-drag-ghost";
    ghost.textContent = (entry.name || "Gasto") + (entry.value ? " · " + formatMoney(entry.value) : "");
    document.body.appendChild(ghost);
    tr.classList.add("dragging");
    document.body.classList.add("fin-dragging");
    let x = ev.clientX, y = ev.clientY, target = null, frame = 0;
    const place = () => {
      ghost.style.left = x + 12 + "px";
      ghost.style.top = y + 12 + "px";
      const under = document.elementFromPoint ? document.elementFromPoint(x, y) : null;
      const zone = under && under.closest ? under.closest(".quinzena[data-q]") : null;
      if (zone !== target) {
        target?.classList.remove("drop-target");
        target = zone;
        target?.classList.add("drop-target");
      }
    };
    // Perto da borda da tela a página rola sozinha (no celular as colunas
    // ficam uma embaixo da outra).
    const autoScroll = () => {
      const edge = 70;
      const dy = y < edge ? -12 : y > window.innerHeight - edge ? 12 : 0;
      if (dy) { window.scrollBy(0, dy); place(); }
      frame = requestAnimationFrame(autoScroll);
    };
    const move = (e) => { x = e.clientX; y = e.clientY; place(); };
    const end = (e) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      cancelAnimationFrame(frame);
      ghost.remove();
      tr.classList.remove("dragging");
      document.body.classList.remove("fin-dragging");
      target?.classList.remove("drop-target");
      if (e.type === "pointerup" && target) moveFinanceEntry(entry, kind, Number(target.dataset.q));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    place();
    frame = requestAnimationFrame(autoScroll);
  });
  return handle;
}
// Duas entradas: os gastos ficam em três tabelas (1ª entrada, 2ª entrada e
// renda extra) em vez de fixos e variáveis. Cada linha continua sendo um fixo
// (com vencimento) ou um variável (com categoria); o rótulo pequeno diz qual.
function renderFinanceQuinzenas() {
  const m = financeActiveMonth();
  document.getElementById("finKindGrid")?.classList.add("hidden");
  const grid = document.getElementById("finQuinzenaGrid");
  if (!grid) return;
  grid.classList.remove("hidden");
  const b = financeCycleBounds(m.key);
  const editable = isMonthEditable(m);
  grid.classList.toggle("editable", editable);
  FINANCE_POTS.forEach((n) => {
    const rows = [
      ...m.fixed.filter((e) => entryEntrada(e, m.key, "fixed") === n).map((e) => [e, "fixed"]),
      ...m.variable.filter((e) => entryEntrada(e, m.key, "variable") === n).map((e) => [e, "variable"])
    ];
    const total = rows.reduce((acc, [e]) => acc + (Number(e.value) || 0), 0);
    grid.querySelector(`[data-q-total="${n}"]`).textContent = (n === 3 ? "sem data" : `entrada de ${financeShortDate(n === 1 ? b.start1 : b.start2)}`) + ` · ${formatMoney(total)} em gastos`;
    grid.querySelectorAll(`[data-q-add^="${n}|"]`).forEach((btn) => btn.classList.toggle("hidden", !editable));
    const tbody = document.getElementById(`quinzenaRows${n}`);
    tbody.innerHTML = "";
    if (!rows.length) {
      const tr = document.createElement("tr");
      tr.className = "fin-empty";
      const td = document.createElement("td");
      td.colSpan = 5;
      td.textContent = editable ? "Nenhum gasto aqui. Arraste um gasto para cá." : "Nenhum gasto aqui.";
      const copyBtn = n === 1 && !m.fixed.length ? copyFixedButton(m) : null;
      if (copyBtn) {
        td.appendChild(document.createElement("br"));
        td.appendChild(copyBtn);
      }
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }
    rows.forEach(([entry, kind]) => tbody.appendChild(buildFinanceRow(entry, kind, m)));
  });
}
// Mês novo começa vazio: oferece trazer os fixos (com dia de vencimento)
// do mês anterior, já desmarcados como pagos.
function copyFixedButton(m) {
  const previous = isMonthEditable(m)
    ? financeState.months.filter((x) => x.key < m.key && x.fixed.length).sort((a, b) => b.key.localeCompare(a.key))[0]
    : null;
  if (!previous) return null;
  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "fin-copy-fixed-btn";
  copyBtn.textContent = `Trazer os ${previous.fixed.length} gastos fixos de ${previous.label}`;
  copyBtn.addEventListener("click", () => {
    m.fixed = previous.fixed.map((e) => ({ id: makeId(), name: e.name, value: e.value, paid: false, dueDay: e.dueDay || 0, entrada: e.entrada || 0 }));
    saveFinance();
    renderFinance();
    showToast(`${m.fixed.length} gastos fixos copiados de ${previous.label}`);
  });
  return copyBtn;
}

// "Quanto posso gastar por dia": o que sobra no mês, menos as parcelas de
// dívidas que ainda vão sair este mês (as que não estão nos fixos nem foram
// pagas), dividido pelos dias que faltam contando hoje. Só no mês corrente.
function financePerDay(m, t = activeMonthTotals()) {
  if (!m || m.key !== currentMonthKey() || !(Number(m.income) > 0)) return null;
  const pendingDebts = (financeState.debts || [])
    .filter((d) => !d.closedAt && d.installment > 0 && !debtPaidThisMonth(d) && !debtMatchingFixed(d, m))
    .reduce((n, d) => n + d.installment, 0);
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - now.getDate() + 1;
  const available = t.remain - pendingDebts;
  return { available, pendingDebts, daysLeft, perDay: available / daysLeft };
}
function renderFinancePerDay(m, t) {
  const el = document.getElementById("finPerDay");
  if (!el) return;
  const r = financePerDay(m, t);
  el.classList.toggle("hidden", !r);
  if (!r) return;
  el.classList.toggle("negative", r.perDay < 0);
  const days = r.daysLeft === 1 ? "hoje, último dia do mês" : `por dia nos ${r.daysLeft} dias que faltam`;
  el.textContent = r.perDay < 0
    ? `Passou ${formatMoney(-r.available)} do orçamento do mês`
    : `${formatMoney(Math.floor(r.perDay * 100) / 100)} ${days}`;
  el.title = r.pendingDebts > 0 ? `Já desconta ${formatMoney(r.pendingDebts)} de parcelas que ainda vão sair este mês.` : "";
}
function renderMonthChips() {
  const wrap = document.getElementById("monthChips");
  const chips = [...financeState.months].sort((a, b) => b.key.localeCompare(a.key));
  wrap.innerHTML = "";
  chips.forEach((m) => {
    const chip = document.createElement("div");
    const open = m.key === financeActiveMonth().key;
    chip.className = "month-chip" + (open ? " active" : "");
    const label = document.createElement("button");
    label.type = "button";
    label.className = "month-chip-label";
    label.textContent = m.label;
    label.addEventListener("click", () => {
      if (open) return;
      const idx = financeState.months.findIndex((x) => x.key === m.key);
      if (idx >= 0) {
        financeActiveMonthIndex = idx;
        renderFinance();
      }
    });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "month-chip-del";
    del.title = "Excluir " + m.label;
    del.innerHTML = "&times;";
    del.addEventListener("click", (ev) => {
      ev.stopPropagation();
      deleteFinanceMonth(m.key);
    });
    chip.appendChild(label);
    chip.appendChild(del);
    wrap.appendChild(chip);
  });
  for (const chip of wrap.children) {
    if (chip.classList.contains("active")) {
      chip.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  }
}
function renderFinanceRows(kind) {
  if (financeSplitOn()) return renderFinanceQuinzenas();
  document.getElementById("finQuinzenaGrid")?.classList.add("hidden");
  document.getElementById("finKindGrid")?.classList.remove("hidden");
  const m = financeActiveMonth();
  const entries = m[kind];
  const tbody = document.getElementById(kind === "fixed" ? "fixedRows" : "variableRows");
  tbody.innerHTML = "";
  if (!entries.length) {
    const tr = document.createElement("tr");
    tr.className = "fin-empty";
    const td = document.createElement("td");
    td.colSpan = 5;
    td.textContent = "Nenhum gasto adicionado neste mês.";
    const copyBtn = kind === "fixed" ? copyFixedButton(m) : null;
    if (copyBtn) {
      td.appendChild(document.createElement("br"));
      td.appendChild(copyBtn);
    }
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }
  entries.forEach((entry) => tbody.appendChild(buildFinanceRow(entry, kind, m)));
}
function buildFinanceRow(entry, kind, m) {
  {
    const tr = document.createElement("tr");
    tr.dataset.id = entry.id;
    tr.dataset.kind = kind;
    tr.classList.toggle("paid", entry.paid);
    const dueInfo = kind === "fixed" ? fixedDueInfo(entry, m) : null;
    tr.classList.toggle("due-soon", Boolean(dueInfo && dueInfo.days >= 0 && dueInfo.days <= 3));
    tr.classList.toggle("overdue", Boolean(dueInfo && dueInfo.days < 0));

    const nameTd = document.createElement("td");
    const badge = recurringBadge(entry, m);
    if (isMonthEditable(m)) {
      nameTd.innerHTML = "<div class='fin-name-wrap'><input class='fin-name-input' value='" + escapeHtml(entry.name) + "' placeholder='Descrição' />" +
        "<button type='button' class='fin-repeat-btn" + (badge ? " on" : "") + "' title='Repetir nos próximos meses' aria-label='Repetir " + escapeHtml(entry.name || "gasto") + " nos próximos meses'>" +
        (badge ? "↻ " + escapeHtml(badge) : "↻") + "</button></div>";
      nameTd.querySelector(".fin-repeat-btn").addEventListener("click", () => openRepeatModal(kind, entry, m));
    } else {
      nameTd.textContent = entry.name || "—";
      if (badge) {
        const tag = document.createElement("span");
        tag.className = "fin-repeat-tag";
        tag.textContent = "↻ " + badge;
        nameTd.appendChild(tag);
      }
    }

    const valueTd = document.createElement("td");
    if (isMonthEditable(m)) {
      valueTd.innerHTML = "<input class='fin-money-input' inputmode='decimal' value='" + moneyInputDisplay(entry.value) + "' placeholder='0,00' />";
    } else {
      valueTd.textContent = formatMoney(entry.value);
    }

    // Fixos: dia de vencimento. Variáveis: categoria (para o orçamento).
    const extraTd = document.createElement("td");
    extraTd.className = "col-extra";
    if (kind === "fixed") {
      if (isMonthEditable(m)) {
        const dueInput = document.createElement("input");
        dueInput.className = "fin-due-input";
        dueInput.type = "number";
        dueInput.min = "1";
        dueInput.max = "31";
        dueInput.inputMode = "numeric";
        dueInput.placeholder = "dia";
        dueInput.setAttribute("aria-label", "Dia de vencimento");
        dueInput.value = entry.dueDay || "";
        dueInput.addEventListener("change", () => {
          // Nas quinzenas, mudar o vencimento não tira a conta da tabela onde está.
          if (financeSplitOn() && !entry.entrada) entry.entrada = entryEntrada(entry, m.key, "fixed");
          entry.dueDay = normalizeDueDay(dueInput.value);
          dueInput.value = entry.dueDay || "";
          syncRecurringFromEntry(entry);
          saveFinance();
          renderFinanceRows("fixed");
        });
        extraTd.appendChild(dueInput);
      } else {
        extraTd.textContent = entry.dueDay ? "dia " + entry.dueDay : "—";
      }
      const label = fixedDueLabel(dueInfo);
      if (label) {
        const small = document.createElement("small");
        small.className = "fin-due-status";
        small.textContent = label;
        extraTd.appendChild(small);
      }
    } else if (isMonthEditable(m)) {
      const select = document.createElement("select");
      select.className = "fin-cat-select";
      select.setAttribute("aria-label", "Categoria");
      select.innerHTML = "<option value=''>Sem categoria</option>" + FINANCE_CATEGORIES.map((c) => `<option${entry.category === c ? " selected" : ""}>${escapeHtml(c)}</option>`).join("");
      select.addEventListener("change", () => {
        entry.category = select.value;
        syncRecurringFromEntry(entry);
        saveFinance();
        renderBudgets();
      });
      extraTd.appendChild(select);
    } else {
      extraTd.textContent = entry.category || "—";
    }
    if (financeSplitOn()) {
      const tag = document.createElement("small");
      tag.className = "fin-kind-tag";
      tag.textContent = kind === "fixed" ? "fixo" : "variável";
      extraTd.prepend(tag);
      if (isMonthEditable(m)) (nameTd.querySelector(".fin-name-wrap") || nameTd).prepend(financeDragHandle(entry, kind, tr));
    }

    const paidTd = document.createElement("td");
    if (isMonthEditable(m)) {
      const check = document.createElement("input");
      check.type = "checkbox";
      check.className = "fin-paid-check";
      check.checked = entry.paid;
      check.addEventListener("change", () => {
        entry.paid = check.checked;
        tr.classList.toggle("paid", entry.paid);
        saveFinance();
        renderFinanceSummary();
        updateFinanceNavCount();
        if (kind === "fixed") renderFinanceRows("fixed");
      });
      paidTd.appendChild(check);
    } else {
      paidTd.textContent = entry.paid ? "Pago ✓" : "—";
      paidTd.style.color = entry.paid ? "#1f9d55" : "#c15d5d";
    }

    const delTd = document.createElement("td");
    if (isMonthEditable(m)) {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "fin-del-btn";
      del.title = "Excluir";
      del.innerHTML = "&times;";
      del.addEventListener("click", () => {
        const rule = recurringRule(entry.seriesId);
        if (rule && (!rule.endKey || rule.endKey > m.key)) {
          // Gasto que se repete: pergunta se é só deste mês ou se para de vez.
          if (confirm(`"${entry.name || "Este gasto"}" se repete nos próximos meses.\n\nOK: parar de repetir e tirar deste mês.\nCancelar: tirar só deste mês (continua nos próximos).`)) {
            rule.endKey = previousMonthKeyOf(m.key);
          } else {
            rule.skip.push(m.key);
          }
        }
        m[kind] = m[kind].filter((e) => e.id !== entry.id);
        pruneRecurring();
        saveFinance();
        renderFinance();
      });
      delTd.appendChild(del);
    }

    if (isMonthEditable(m)) {
      const inputs = [nameTd.querySelector("input"), valueTd.querySelector("input")];
      inputs[0].addEventListener("input", () => { entry.name = inputs[0].value; syncRecurringFromEntry(entry); saveFinanceSoon(); });
      inputs[1].addEventListener("input", () => { entry.value = parseMoney(inputs[1].value); syncRecurringFromEntry(entry); saveFinanceSoon(); });
      inputs[1].addEventListener("blur", () => { inputs[1].value = moneyInputDisplay(entry.value); renderFinanceSummary(); });
    }

    tr.appendChild(nameTd);
    tr.appendChild(valueTd);
    tr.appendChild(extraTd);
    tr.appendChild(paidTd);
    tr.appendChild(delTd);
    return tr;
  }
}
let financeSaveTimer = null;
function saveFinanceSoon() {
  clearTimeout(financeSaveTimer);
  financeSaveTimer = setTimeout(() => {
    financeSaveTimer = null;
    saveFinance();
    renderFinanceSummary();
    updateFinanceNavCount();
    renderBudgets();
  }, 250);
}

// Cartão "Orçamento por categoria" (mês atual). Atualiza as barras no lugar,
// sem recriar os campos de limite enquanto alguém digita neles.
function renderBudgets() {
  const wrap = document.getElementById("budgetRows");
  if (!wrap) return;
  ensureFinanceExtras();
  const month = financeState.months.find((m) => m.key === financeMonthKeyNow()) || financeActiveMonth();
  const spent = categorySpending(month);
  const note = document.getElementById("budgetMonthNote");
  if (note) note.textContent = month.label;
  const uncategorized = month.variable.filter((e) => !e.category && Number(e.value) > 0).length;
  const hint = document.getElementById("budgetHint");
  if (hint) hint.textContent = uncategorized
    ? `${uncategorized} gasto${uncategorized === 1 ? "" : "s"} variáve${uncategorized === 1 ? "l" : "is"} sem categoria não entra${uncategorized === 1 ? "" : "m"} na conta.`
    : "Escolha a categoria de cada gasto variável. Ao chegar em 80% e ao passar do limite, o Ritmo avisa.";

  if (!wrap.children.length) {
    wrap.innerHTML = FINANCE_CATEGORIES.map((cat) => `
      <div class="budget-row" data-cat="${escapeHtml(cat)}">
        <span class="budget-name">${escapeHtml(cat)}</span>
        <div class="budget-bar" aria-hidden="true"><span></span></div>
        <span class="budget-spent"></span>
        <input class="budget-limit" inputmode="decimal" placeholder="Sem limite" aria-label="Limite de ${escapeHtml(cat)}" />
      </div>`).join("");
    wrap.querySelectorAll(".budget-limit").forEach((input) => {
      const cat = input.closest(".budget-row").dataset.cat;
      input.addEventListener("change", () => {
        const limit = parseMoney(input.value);
        if (limit > 0) financeState.budgets[cat] = limit;
        else delete financeState.budgets[cat];
        saveFinance();
        renderBudgets();
      });
    });
  }
  wrap.querySelectorAll(".budget-row").forEach((row) => {
    const cat = row.dataset.cat;
    const limit = financeState.budgets[cat] || 0;
    const value = spent[cat] || 0;
    const pct = limit ? (value / limit) * 100 : 0;
    const input = row.querySelector(".budget-limit");
    if (document.activeElement !== input) input.value = limit ? moneyInputDisplay(limit) : "";
    row.classList.toggle("has-limit", limit > 0);
    row.classList.toggle("warn", limit > 0 && pct >= 80 && pct < 100);
    row.classList.toggle("over", limit > 0 && pct >= 100);
    row.classList.toggle("idle", !limit && !value);
    row.querySelector(".budget-bar span").style.width = Math.min(100, pct) + "%";
    row.querySelector(".budget-spent").textContent = limit
      ? `${formatMoney(value)} · ${Math.round(pct)}%`
      : (value ? formatMoney(value) : "—");
  });
}
function addFinanceEntry(kind, quinzena) {
  const m = financeActiveMonth();
  if (!isMonthEditable(m)) return;
  const entry = { id: makeId(), name: "", value: 0, paid: false };
  // Duas entradas: entra na quinzena do botão ou, sem botão, na de agora.
  if (financeSplitOn()) entry.entrada = quinzena || (financeSplitTotals(m).active === 2 ? 2 : 1);
  m[kind].push(entry);
  saveFinance();
  renderFinanceRows(kind);
  const input = document.querySelector('tr[data-id="' + entry.id + '"] input');
  if (input) input.focus();
}
function renderFinanceChart() {
  const m = financeActiveMonth();
  const t = activeMonthTotals();
  const segments = [
    { label: "Fixos", value: t.fixed, color: "#2a2622" },
    { label: "Variáveis", value: t.variable, color: "#cf6852" }
  ];
  const max = Math.max(t.fixed, t.variable, 1);
  const bars = document.getElementById("finBarChart");
  bars.innerHTML = "";
  segments.forEach((seg) => {
    const barCol = document.createElement("div");
    barCol.className = "bar-col";
    const barTrack = document.createElement("div");
    barTrack.className = "bar-track";
    const bar = document.createElement("div");
    bar.className = "bar";
    bar.style.height = Math.max(4, Math.round((seg.value / max) * 100)) + "%";
    bar.style.background = seg.color;
    const val = document.createElement("span");
    val.className = "bar-value";
    val.textContent = formatMoney(seg.value);
    const lab = document.createElement("span");
    lab.className = "bar-label";
    lab.textContent = seg.label;
    barTrack.appendChild(bar);
    barCol.appendChild(val);
    barCol.appendChild(barTrack);
    barCol.appendChild(lab);
    bars.appendChild(barCol);
  });

  const legend = document.getElementById("chartLegend");
  legend.innerHTML = "";
  segments.forEach((seg) => {
    const dot = document.createElement("span");
    dot.className = "legend-item";
    dot.innerHTML = "<i style='background:" + seg.color + "'></i> " + seg.label + " " + formatMoney(seg.value);
    legend.appendChild(dot);
  });

  const donut = document.getElementById("finDonut");
  const total = t.total || 1;
  const fixedPct = (t.fixed / total) * 100;
  const variablePct = (t.variable / total) * 100;
  donut.style.background =
    "conic-gradient(#2a2622 0 " + fixedPct + "%, #cf6852 " + fixedPct + "% " + (fixedPct + variablePct) + "%)";
  document.getElementById("donutTotalLabel").textContent = formatMoney(t.total).replace(/^R\$\s*/, "");
}
// ---- Finanças · Gastos que se repetem ----
// Cada gasto repetido tem uma regra em financeState.recurring. Quando um mês
// novo é criado (virada do mês ou "+ Novo mês"), as regras que cobrem aquele
// mês viram gastos nele, já desmarcados como pagos. O id do gasto gerado é
// "<regra>-<AAAA-MM>", então dois aparelhos criando o mesmo mês não duplicam.
//   total = 0  → todo mês, até alguém parar;
//   total = N  → parcelado: N meses a partir de startKey (parcela 1).
function normalizeRecurring(raw) {
  const key = (v) => (/^\d{4}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  return (Array.isArray(raw) ? raw : []).map((r) => ({
    id: String((r && r.id) || makeId()),
    kind: r && r.kind === "variable" ? "variable" : "fixed",
    name: String((r && r.name) || "").slice(0, 160),
    value: Math.max(0, Math.round((Number(r && r.value) || 0) * 100) / 100),
    dueDay: normalizeDueDay(r && r.dueDay),
    category: FINANCE_CATEGORIES.includes(r && r.category) ? r.category : "",
    entrada: normalizeEntrada(r && r.entrada),
    startKey: key(r && r.startKey),
    fromKey: key(r && r.fromKey),
    endKey: key(r && r.endKey),
    total: Math.max(0, Math.min(120, Math.round(Number(r && r.total) || 0))),
    skip: [...new Set((Array.isArray(r && r.skip) ? r.skip : []).map(key).filter(Boolean))].slice(-60)
  })).filter((r) => r.startKey && r.fromKey);
}
function monthDiff(fromKey, toKey) {
  const [ya, ma] = fromKey.split("-").map(Number);
  const [yb, mb] = toKey.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
}
// (addMonthsToKey fica em 17-financas-investimentos.js.)
function recurringRule(id) {
  ensureFinanceExtras();
  return id ? financeState.recurring.find((r) => r.id === id) || null : null;
}
function recurringCovers(rule, key) {
  if (key < rule.fromKey || key < rule.startKey) return false;
  if (rule.endKey && key > rule.endKey) return false;
  if (rule.total && monthDiff(rule.startKey, key) >= rule.total) return false;
  return !rule.skip.includes(key);
}
function recurringLastKey(rule) {
  const byTotal = rule.total ? addMonthsToKey(rule.startKey, rule.total - 1) : "";
  if (byTotal && rule.endKey) return byTotal < rule.endKey ? byTotal : rule.endKey;
  return byTotal || rule.endKey;
}
// Rótulo mostrado ao lado do gasto: "3/10" (parcelado) ou "todo mês".
function recurringBadge(entry, month) {
  const rule = recurringRule(entry.seriesId);
  if (!rule) return "";
  if (rule.total) return `${monthDiff(rule.startKey, month.key) + 1}/${rule.total}`;
  if (rule.endKey && month.key >= rule.endKey) return "";
  return "todo mês";
}
// Cria no mês os gastos das regras que o cobrem. Devolve quantos criou.
function materializeRecurring(month) {
  ensureFinanceExtras();
  if (!month) return 0;
  let added = 0;
  financeState.recurring.forEach((rule) => {
    if (!recurringCovers(rule, month.key)) return;
    const list = month[rule.kind];
    if (list.some((e) => e.seriesId === rule.id)) return;
    const entry = { id: rule.id + "-" + month.key, name: rule.name, value: rule.value, paid: false, seriesId: rule.id };
    if (rule.kind === "fixed") entry.dueDay = rule.dueDay; else entry.category = rule.category;
    entry.entrada = rule.entrada || 0;
    list.push(entry);
    added++;
  });
  return added;
}
// O gasto do mês mais recente foi editado: o próximo mês repete o valor novo.
function syncRecurringFromEntry(entry) {
  const rule = recurringRule(entry.seriesId);
  if (!rule) return;
  rule.name = entry.name;
  rule.value = Number(entry.value) || 0;
  if (rule.kind === "fixed") rule.dueDay = entry.dueDay || 0; else rule.category = entry.category || "";
  rule.entrada = entry.entrada || 0;
}
// Tira regras que já terminaram e que nenhum gasto usa mais (mantém o estado enxuto).
function pruneRecurring() {
  const used = new Set();
  financeState.months.forEach((m) => [...m.fixed, ...m.variable].forEach((e) => { if (e.seriesId) used.add(e.seriesId); }));
  const latest = latestFinanceMonthKey();
  financeState.recurring = financeState.recurring.filter((r) => {
    const last = recurringLastKey(r);
    return used.has(r.id) || !last || last > latest;
  });
}

let repeatEditing = null; // { kind, entryId, monthKey }
function openRepeatModal(kind, entry, month) {
  const f = $("#finRepeatForm");
  if (!f) return;
  repeatEditing = { kind, entryId: entry.id, monthKey: month.key };
  const rule = recurringRule(entry.seriesId);
  const active = rule && (!rule.endKey || rule.endKey > month.key) && (!rule.total || monthDiff(rule.startKey, month.key) + 1 < rule.total);
  $("#finRepeatName").textContent = entry.name || (kind === "fixed" ? "Gasto fixo" : "Gasto variável");
  const mode = !rule ? "none" : rule.total ? "installments" : (active ? "monthly" : "none");
  f.elements.namedItem("mode").value = mode;
  f.elements.namedItem("total").value = rule && rule.total ? rule.total : 10;
  f.elements.namedItem("current").value = rule && rule.total ? Math.max(1, monthDiff(rule.startKey, month.key) + 1) : 1;
  updateRepeatPreview();
  $("#finRepeatBackdrop").classList.remove("hidden");
}
function closeRepeatModal() {
  $("#finRepeatBackdrop")?.classList.add("hidden");
  repeatEditing = null;
}
function updateRepeatPreview() {
  const f = $("#finRepeatForm");
  if (!f || !repeatEditing) return;
  const mode = f.elements.namedItem("mode").value;
  const total = Math.max(2, Math.min(120, Math.round(Number(f.elements.namedItem("total").value) || 0)));
  const current = Math.max(1, Math.min(total, Math.round(Number(f.elements.namedItem("current").value) || 1)));
  $("#finRepeatInstallments").classList.toggle("hidden", mode !== "installments");
  const key = repeatEditing.monthKey;
  const label = (k) => monthLabelFor(k).replace(/^./, (c) => c.toLowerCase());
  $("#finRepeatPreview").textContent = mode === "monthly"
    ? `Entra sozinho em cada mês novo a partir de ${label(addMonthsToKey(key, 1))}, desmarcado como pago. Se o valor mudar, edite no mês mais recente: o seguinte repete o valor novo.`
    : mode === "installments"
      ? (current >= total
        ? "Esta é a última parcela: nada se repete depois deste mês."
        : `Parcela ${current} de ${total} neste mês. As outras ${total - current} entram sozinhas até ${label(addMonthsToKey(key, total - current))}.`)
      : "Fica só neste mês.";
}
function submitRepeat(event) {
  event.preventDefault();
  if (!repeatEditing) return;
  const f = event.currentTarget;
  const month = financeState.months.find((m) => m.key === repeatEditing.monthKey);
  const entry = month && month[repeatEditing.kind].find((e) => e.id === repeatEditing.entryId);
  if (!entry || !isMonthEditable(month)) return closeRepeatModal();
  ensureFinanceExtras();
  const mode = f.elements.namedItem("mode").value;
  let rule = recurringRule(entry.seriesId);
  if (mode === "none") {
    // Para de repetir depois deste mês; os meses anteriores ficam como estão.
    if (rule) rule.endKey = month.key;
    closeRepeatModal();
    saveFinance();
    renderFinance();
    showToast("Este gasto não se repete mais nos próximos meses.");
    return;
  }
  const total = mode === "installments" ? Math.max(2, Math.min(120, Math.round(Number(f.elements.namedItem("total").value) || 0))) : 0;
  const current = mode === "installments" ? Math.max(1, Math.min(total, Math.round(Number(f.elements.namedItem("current").value) || 1))) : 1;
  if (!rule) {
    rule = { id: makeId(), kind: repeatEditing.kind, skip: [] };
    financeState.recurring.push(rule);
    entry.seriesId = rule.id;
  }
  Object.assign(rule, {
    startKey: addMonthsToKey(month.key, -(current - 1)),
    fromKey: rule.fromKey && rule.fromKey < month.key ? rule.fromKey : month.key,
    endKey: "",
    total
  });
  syncRecurringFromEntry(entry);
  financeState.recurring = normalizeRecurring(financeState.recurring);
  closeRepeatModal();
  saveFinance();
  renderFinance();
  showToast(total ? `Parcelado: ${current}/${total} neste mês.` : "Vai se repetir todo mês.");
}
function initRepeatModal() {
  const f = $("#finRepeatForm");
  if (!f) return;
  f.addEventListener("submit", submitRepeat);
  f.addEventListener("change", updateRepeatPreview);
  f.addEventListener("input", updateRepeatPreview);
  $("#finRepeatClose")?.addEventListener("click", closeRepeatModal);
  $("#finRepeatCancel")?.addEventListener("click", closeRepeatModal);
  $("#finRepeatBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeRepeatModal(); });
}

// ---- Finanças · Dívidas ----
// Ficam fora dos meses (como os investimentos): cada dívida guarda quanto falta
// pagar, as parcelas e o histórico de pagamentos. Pagar uma parcela pode marcar
// como pago o gasto fixo de mesmo nome no mês, ou lançá-lo lá.
function normalizeDebts(raw) {
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const money = (v) => Math.max(0, Math.round(num(v) * 100) / 100);
  const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  return (Array.isArray(raw) ? raw : []).map((d) => ({
    id: String((d && d.id) || makeId()),
    name: String((d && d.name) || "").trim().slice(0, 120),
    creditor: String((d && d.creditor) || "").trim().slice(0, 80),
    kind: DEBT_KINDS.includes(d && d.kind) ? d.kind : "Outro",
    original: money(d && d.original),
    balance: money(d && d.balance),
    installment: money(d && d.installment),
    installmentsTotal: Math.max(0, Math.min(600, Math.round(num(d && d.installmentsTotal)))),
    installmentsPaid: Math.max(0, Math.min(600, Math.round(num(d && d.installmentsPaid)))),
    dueDay: normalizeDueDay(d && d.dueDay),
    rate: Math.max(0, Math.min(100, Math.round(num(d && d.rate) * 100) / 100)),
    notes: String((d && d.notes) || "").slice(0, 500),
    payments: (Array.isArray(d && d.payments) ? d.payments : []).map((p) => ({
      id: String((p && p.id) || makeId()),
      date: isoDate(p && p.date),
      value: money(p && p.value),
      counted: Boolean(p && p.counted)
    })).filter((p) => p.date && p.value > 0).slice(-120),
    createdAt: num(d && d.createdAt) || Date.now(),
    closedAt: isoDate(d && d.closedAt)
  })).filter((d) => d.name);
}
function debtRemainingInstallments(d) {
  if (d.closedAt) return 0;
  if (d.installmentsTotal) return Math.max(0, d.installmentsTotal - d.installmentsPaid);
  return d.installment > 0 ? Math.ceil(d.balance / d.installment - 1e-9) : 0;
}
function debtProgress(d) {
  if (d.closedAt) return 100;
  if (d.installmentsTotal) return Math.min(100, Math.round((d.installmentsPaid / d.installmentsTotal) * 100));
  const paid = d.payments.reduce((n, p) => n + p.value, 0);
  const base = d.original || d.balance + paid;
  return base > 0 ? Math.max(0, Math.min(100, Math.round(((base - d.balance) / base) * 100))) : 0;
}
function debtPaidThisMonth(d) {
  const key = financeMonthKeyNow();
  return d.payments.some((p) => financeMonthKeyOfIso(p.date) === key);
}
// Mês da última parcela (conta a deste mês se ainda não foi paga).
function debtPayoffKey(d) {
  const n = debtRemainingInstallments(d);
  if (!n) return "";
  const now = new Date();
  return monthKeyOf(new Date(now.getFullYear(), now.getMonth() + (debtPaidThisMonth(d) ? n : n - 1), 1));
}
// Dias até o vencimento deste mês (negativo = atrasada); null se não se aplica.
function debtDueDays(d) {
  if (!d.dueDay || d.closedAt || debtPaidThisMonth(d)) return null;
  const due = financeDueDate(financeMonthKeyNow(), d.dueDay);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.round((due - now) / 86400000);
}
function debtMatchingFixed(d, month) {
  if (!month) return null;
  const name = d.name.trim().toLowerCase();
  return month.fixed.find((e) => {
    const n = e.name.trim().toLowerCase();
    return n.length >= 4 && (n.includes(name) || name.includes(n));
  }) || null;
}
function debtMonthLabel(key) {
  return key ? monthLabelFor(key).replace(/^./, (c) => c.toLowerCase()) : "";
}
function renderDebts() {
  const wrap = document.getElementById("debtsCard");
  if (!wrap) return;
  ensureFinanceExtras();
  const active = financeState.debts.filter((d) => !d.closedAt);
  const closed = financeState.debts.filter((d) => d.closedAt).sort((a, b) => b.closedAt.localeCompare(a.closedAt));
  const totalBalance = active.reduce((n, d) => n + d.balance, 0);
  const monthly = active.reduce((n, d) => n + d.installment, 0);
  const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
  const income = month ? monthIncome(month) : 0;
  const payoffKeys = active.map(debtPayoffKey);
  const lastPayoff = active.length && payoffKeys.every(Boolean) ? payoffKeys.sort().slice(-1)[0] : "";
  const priority = active.filter((d) => d.rate > 0).sort((a, b) => b.rate - a.rate || b.balance - a.balance)[0];
  // Dívidas que atrasam primeiro, depois as que vencem antes.
  active.sort((a, b) => {
    const da = debtDueDays(a), db = debtDueDays(b);
    return (da === null) - (db === null) || (da ?? 0) - (db ?? 0) || a.name.localeCompare(b.name);
  });

  const item = (d) => {
    const days = debtDueDays(d);
    const paid = debtPaidThisMonth(d);
    let chip = "";
    let state = "";
    if (paid) { chip = "✓ Paga este mês"; state = "paid"; }
    else if (days !== null && days < 0) { chip = `Atrasada há ${-days} ${days === -1 ? "dia" : "dias"}`; state = "late"; }
    else if (days === 0) { chip = "Vence hoje"; state = "soon"; }
    else if (days !== null && days <= 5) { chip = `Vence em ${days} ${days === 1 ? "dia" : "dias"}`; state = "soon"; }
    const progress = debtProgress(d);
    const meta = [
      d.installment ? `Parcela <b>${escapeHtml(formatMoney(d.installment))}</b>` : "",
      d.installmentsTotal ? `${d.installmentsPaid} de ${d.installmentsTotal} pagas` : "",
      d.dueDay ? `vence dia ${d.dueDay}` : "",
      d.rate ? `${String(d.rate).replace(".", ",")}% a.m.` : "",
      debtPayoffKey(d) ? `termina em ${escapeHtml(debtMonthLabel(debtPayoffKey(d)))}` : ""
    ].filter(Boolean);
    return `
      <article class="debt-item ${state}">
        <div class="debt-top">
          <div class="debt-name"><strong>${escapeHtml(d.name)}</strong><small>${[d.kind, d.creditor].filter(Boolean).map(escapeHtml).join(" · ")}</small></div>
          ${chip ? `<span class="debt-chip">${chip}</span>` : ""}
        </div>
        <div class="debt-balance"><span>Falta pagar</span><strong>${escapeHtml(formatMoney(d.balance))}</strong></div>
        <div class="budget-bar debt-bar" role="progressbar" aria-valuenow="${progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto já foi pago"><span style="width:${progress}%"></span></div>
        ${meta.length ? `<p class="debt-meta">${meta.join(" · ")}</p>` : ""}
        <div class="debt-actions">
          <button type="button" class="debt-edit" data-debt-edit="${escapeHtml(d.id)}">Editar</button>
          <button type="button" class="add-row-btn" data-debt-pay="${escapeHtml(d.id)}">${d.installment ? "Pagar parcela" : "Registrar pagamento"}</button>
        </div>
      </article>`;
  };

  wrap.innerHTML = `
    <div class="sheet-head">
      <h3>Dívidas</h3>
      <button type="button" class="add-row-btn" data-debt-new>+ Adicionar</button>
    </div>
    ${active.length ? `
      <div class="debt-summary">
        <div><span>Falta pagar</span><strong>${escapeHtml(formatMoney(totalBalance))}</strong></div>
        <div><span>Parcelas por mês</span><strong>${escapeHtml(formatMoney(monthly))}</strong>${income > 0 && monthly > 0 ? `<small>${Math.round((monthly / income) * 100)}% da renda do mês</small>` : ""}</div>
        <div><span>Livre das dívidas</span><strong>${lastPayoff ? escapeHtml(debtMonthLabel(lastPayoff)) : "—"}</strong>${lastPayoff ? "" : `<small>informe as parcelas para calcular</small>`}</div>
      </div>
      ${priority && active.length > 1 ? `<p class="debt-tip">💡 Se sobrar dinheiro, adiante primeiro <b>${escapeHtml(priority.name)}</b>: com ${String(priority.rate).replace(".", ",")}% ao mês, é a que mais cresce.</p>` : ""}
      <div class="debt-list">${active.map(item).join("")}</div>`
    : `<p class="budget-hint debt-empty">${closed.length ? "Nenhuma dívida em aberto. 🎉" : "Cadastre empréstimos, financiamentos, parcelamentos e cartão para ver quanto falta, o peso das parcelas na renda e quando você fica livre de cada um."}</p>`}
    ${closed.length ? `
      <details class="debt-closed">
        <summary>Quitadas (${closed.length})</summary>
        <ul>${closed.map((d) => `<li><button type="button" class="debt-edit" data-debt-edit="${escapeHtml(d.id)}">${escapeHtml(d.name)}</button><small>quitada em ${escapeHtml(formatDateWithYear(d.closedAt))}</small></li>`).join("")}</ul>
      </details>` : ""}`;
}

let debtEditingId = null;
let debtPayingId = null;
const debtMoneyValue = (value) => (value ? moneyInputDisplay(value).replace(/^R\$\s*/, "") : "");
const debtNumber = (text) => { const v = parseFloat(String(text || "").replace(",", ".")); return Number.isFinite(v) ? v : 0; };

function openDebtModal(debt) {
  const f = $("#debtForm");
  if (!f) return;
  debtEditingId = debt ? debt.id : null;
  $("#debtTitle").textContent = debt ? "Editar dívida" : "Nova dívida";
  const set = (name, value) => { f.elements.namedItem(name).value = value; };
  set("name", debt ? debt.name : "");
  set("kind", debt ? debt.kind : "Empréstimo");
  set("creditor", debt ? debt.creditor : "");
  set("original", debt ? debtMoneyValue(debt.original) : "");
  set("installment", debt ? debtMoneyValue(debt.installment) : "");
  set("installmentsTotal", debt && debt.installmentsTotal ? debt.installmentsTotal : "");
  set("installmentsPaid", debt && debt.installmentsPaid ? debt.installmentsPaid : "");
  set("balance", debt ? debtMoneyValue(debt.balance) : "");
  set("dueDay", debt && debt.dueDay ? debt.dueDay : "");
  set("rate", debt && debt.rate ? String(debt.rate).replace(".", ",") : "");
  set("notes", debt ? debt.notes : "");
  const history = $("#debtPayments");
  const payments = debt ? debt.payments.slice().reverse().slice(0, 12) : [];
  history.classList.toggle("hidden", !payments.length);
  history.innerHTML = payments.length ? `<h4>Pagamentos</h4><ul>${payments.map((p) => `
    <li><span>${escapeHtml(formatDateWithYear(p.date))}</span><b>${escapeHtml(formatMoney(p.value))}</b><button type="button" class="debt-edit" data-debt-undo="${escapeHtml(p.id)}">Desfazer</button></li>`).join("")}</ul>` : "";
  $("#debtDelete").classList.toggle("hidden", !debt);
  $("#debtBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("name").focus(), 30);
}
function closeDebtModal() {
  $("#debtBackdrop")?.classList.add("hidden");
  debtEditingId = null;
}
function debtCheckClosed(d) {
  const done = d.balance <= 0.004 || (d.installmentsTotal > 0 && d.installmentsPaid >= d.installmentsTotal);
  if (done && !d.closedAt) {
    d.balance = 0;
    d.closedAt = today();
    return true;
  }
  if (!done && d.closedAt) d.closedAt = "";
  return false;
}
function submitDebt(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const get = (name) => f.elements.namedItem(name).value;
  const name = get("name").trim();
  if (!name) return;
  const installment = parseMoney(get("installment"));
  const installmentsTotal = Math.max(0, Math.round(debtNumber(get("installmentsTotal"))));
  const installmentsPaid = Math.min(installmentsTotal || 600, Math.max(0, Math.round(debtNumber(get("installmentsPaid")))));
  const original = parseMoney(get("original"));
  let balance = parseMoney(get("balance"));
  if (!get("balance").trim()) {
    balance = installment && installmentsTotal ? installment * (installmentsTotal - installmentsPaid) : original;
  }
  if (!balance && !installment && !(installmentsTotal && installmentsPaid >= installmentsTotal)) {
    alert("Informe quanto falta pagar ou o valor e o número das parcelas.");
    return;
  }
  ensureFinanceExtras();
  let debt = financeState.debts.find((d) => d.id === debtEditingId);
  if (!debt) {
    debt = { id: makeId(), payments: [], createdAt: Date.now(), closedAt: "" };
    financeState.debts.push(debt);
  }
  Object.assign(debt, {
    name, kind: get("kind"), creditor: get("creditor").trim(), original, installment, installmentsTotal, installmentsPaid,
    balance: Math.round(balance * 100) / 100, dueDay: normalizeDueDay(get("dueDay")), rate: debtNumber(get("rate")), notes: get("notes").trim()
  });
  const justClosed = debtCheckClosed(debt);
  financeState.debts = normalizeDebts(financeState.debts);
  saveFinance();
  closeDebtModal();
  renderDebts();
  showToast(justClosed ? `"${name}" está quitada. 🎉` : "Dívida salva.");
}
function deleteDebt() {
  const debt = financeState.debts.find((d) => d.id === debtEditingId);
  if (!debt || !confirm(`Excluir a dívida "${debt.name}" e o histórico de pagamentos? Os gastos já lançados nos meses continuam.`)) return;
  financeState.debts = financeState.debts.filter((d) => d.id !== debt.id);
  saveFinance();
  closeDebtModal();
  renderDebts();
}
function undoDebtPayment(paymentId) {
  const debt = financeState.debts.find((d) => d.id === debtEditingId);
  const payment = debt && debt.payments.find((p) => p.id === paymentId);
  if (!payment || !confirm(`Desfazer o pagamento de ${formatMoney(payment.value)} em ${formatDateWithYear(payment.date)}? Se ele foi lançado em um mês, o gasto continua lá.`)) return;
  debt.payments = debt.payments.filter((p) => p.id !== paymentId);
  debt.balance = Math.round((debt.balance + payment.value) * 100) / 100;
  if (payment.counted) debt.installmentsPaid = Math.max(0, debt.installmentsPaid - 1);
  debtCheckClosed(debt);
  saveFinance();
  renderDebts();
  openDebtModal(debt);
}

// Mês de Finanças onde lançar um pagamento feito em `iso` (se ele existir e
// estiver editável).
function debtMonthFor(iso) {
  const month = financeState.months.find((m) => m.key === financeMonthKeyOfIso(iso));
  return month && isMonthEditable(month) ? month : null;
}
function updateDebtPayFixedOption() {
  const debt = financeState.debts.find((d) => d.id === debtPayingId);
  const f = $("#debtPayForm");
  if (!debt || !f) return;
  const month = debtMonthFor(f.elements.namedItem("date").value);
  const match = debtMatchingFixed(debt, month);
  const row = $("#debtPayFixedRow");
  row.classList.toggle("hidden", !month);
  $("#debtPayFixedLabel").textContent = match
    ? `Marcar "${match.name}" como pago nos gastos fixos de ${debtMonthLabel(month.key)}`
    : `Lançar nos gastos fixos de ${month ? debtMonthLabel(month.key) : "do mês"}`;
}
function openDebtPayModal(debt) {
  const f = $("#debtPayForm");
  if (!f) return;
  debtPayingId = debt.id;
  $("#debtPayTitle").textContent = debt.name;
  const suggested = debt.installment ? Math.min(debt.installment, debt.balance || debt.installment) : debt.balance;
  f.elements.namedItem("value").value = debtMoneyValue(suggested);
  f.elements.namedItem("date").value = today();
  const countRow = $("#debtPayCountRow");
  const counts = Boolean(debt.installment || debt.installmentsTotal);
  countRow.classList.toggle("hidden", !counts);
  f.elements.namedItem("counted").checked = counts;
  $("#debtPayCountLabel").textContent = debt.installmentsTotal
    ? `Conta como parcela (${Math.min(debt.installmentsTotal, debt.installmentsPaid + 1)}ª de ${debt.installmentsTotal})`
    : "Conta como uma parcela";
  f.elements.namedItem("fixed").checked = true;
  updateDebtPayFixedOption();
  $("#debtPayBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("value").focus(), 30);
}
function closeDebtPayModal() {
  $("#debtPayBackdrop")?.classList.add("hidden");
  debtPayingId = null;
}
function submitDebtPay(event) {
  event.preventDefault();
  const debt = financeState.debts.find((d) => d.id === debtPayingId);
  if (!debt) return closeDebtPayModal();
  const f = event.currentTarget;
  const value = parseMoney(f.elements.namedItem("value").value);
  const date = f.elements.namedItem("date").value || today();
  if (!(value > 0)) { alert("Informe o valor pago."); return; }
  const counted = !$("#debtPayCountRow").classList.contains("hidden") && f.elements.namedItem("counted").checked;
  debt.payments.push({ id: makeId(), date, value, counted });
  debt.balance = Math.max(0, Math.round((debt.balance - value) * 100) / 100);
  if (counted) debt.installmentsPaid = Math.min(debt.installmentsTotal || 600, debt.installmentsPaid + 1);
  const month = debtMonthFor(date);
  let launched = "";
  if (month && f.elements.namedItem("fixed").checked) {
    const match = debtMatchingFixed(debt, month);
    if (match) {
      match.paid = true;
      if (!match.value) match.value = value;
      launched = ` "${match.name}" marcado como pago.`;
    } else {
      month.fixed.push({ id: makeId(), name: "Dívida · " + debt.name, value, paid: true, dueDay: debt.dueDay });
      launched = " Lançado nos gastos fixos.";
    }
  }
  const justClosed = debtCheckClosed(debt);
  saveFinance();
  closeDebtPayModal();
  renderFinance();
  showToast(justClosed ? `🎉 "${debt.name}" quitada!${launched}` : `Pagamento de ${formatMoney(value)} registrado.${launched}`);
}

function initDebts() {
  $("#debtsCard")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn.dataset.debtNew !== undefined) return openDebtModal(null);
    const find = (id) => financeState.debts.find((d) => d.id === id);
    if (btn.dataset.debtEdit) { const d = find(btn.dataset.debtEdit); if (d) openDebtModal(d); return; }
    if (btn.dataset.debtPay) { const d = find(btn.dataset.debtPay); if (d) openDebtPayModal(d); }
  });
  $("#debtForm")?.addEventListener("submit", submitDebt);
  $("#debtClose")?.addEventListener("click", closeDebtModal);
  $("#debtCancel")?.addEventListener("click", closeDebtModal);
  $("#debtDelete")?.addEventListener("click", deleteDebt);
  $("#debtBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeDebtModal(); });
  $("#debtPayments")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-debt-undo]");
    if (btn) undoDebtPayment(btn.dataset.debtUndo);
  });
  $("#debtPayForm")?.addEventListener("submit", submitDebtPay);
  $("#debtPayForm")?.elements.namedItem("date")?.addEventListener("change", updateDebtPayFixedOption);
  $("#debtPayClose")?.addEventListener("click", closeDebtPayModal);
  $("#debtPayCancel")?.addEventListener("click", closeDebtPayModal);
  $("#debtPayBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeDebtPayModal(); });
}

function renderArchive() {
  const archived = financeArchivedMonths();
  const list = document.getElementById("archiveList");
  list.innerHTML = "";
  if (!archived.length) {
    list.innerHTML = "<p class='archive-empty'>Nenhum mês ainda.</p>";
    return;
  }
  const sorted = [...archived].sort((a, b) => b.key.localeCompare(a.key));
  sorted.forEach((m) => {
    const fixed = sumEntries(m.fixed);
    const variable = sumEntries(m.variable);
    const item = document.createElement("div");
    item.className = "archive-item";
    const main = document.createElement("button");
    main.type = "button";
    main.className = "archive-main";
    if (m.key === financeActiveMonth().key) item.classList.add("is-open");
    main.innerHTML =
      "<span class='archive-month'>" + escapeHtml(m.label) + (m.key === financeMonthKeyNow() ? " · atual" : "") + "</span>" +
      "<span class='archive-nums'>Fixos " + formatMoney(fixed) + " · Variáveis " + formatMoney(variable) + "</span>" +
      "<span class='archive-total'>" + formatMoney(fixed + variable) + "</span>";
    main.addEventListener("click", () => {
      const idx = financeState.months.findIndex((x) => x.key === m.key);
      if (idx >= 0) { financeActiveMonthIndex = idx; financeTab = "plan"; renderFinance(); window.scrollTo({ top: 0 }); }
    });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "archive-del";
    del.title = "Excluir " + m.label;
    del.innerHTML = "&times;";
    del.addEventListener("click", () => deleteFinanceMonth(m.key));
    item.appendChild(main);
    item.appendChild(del);
    list.appendChild(item);
  });
}
/* ========================= FIM ABA FINANCEIRA ========================= */
