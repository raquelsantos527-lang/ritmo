// ---- Finanças · Desafio dos depósitos (tela) ----
// Fica na aba Guardar. Os dados e as contas (normalizeChallenges,
// challengeStats, defaultDepositChallenge) estão em 07-financas-dados.js.
//
// Como funciona:
//  - cada faixa (R$ 10, R$ 20…) vira uma fileira de quadradinhos;
//  - tocar num quadradinho livre registra o depósito com a data de hoje;
//  - tocar num já marcado pergunta antes de desmarcar;
//  - no topo: guardado, quanto falta, depósitos feitos e a barra;
//  - embaixo: histórico, do mais recente para o mais antigo.

function financeChallenges() {
  return Array.isArray(financeState.challenges) ? financeState.challenges : [];
}
function findChallenge(id) {
  return financeChallenges().find((c) => c.id === id) || null;
}
function challengeDateLabel(iso) {
  if (!iso) return "sem data";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}
function challengeMoney(v) {
  // Valores redondos sem centavos ("R$ 10"), o resto como o app mostra.
  return Number.isInteger(v) ? "R$ " + v.toLocaleString("pt-BR") : formatMoney(v);
}

// ---- Desenho ----
function renderFinanceChallenges() {
  const box = document.getElementById("finChallenges");
  if (!box) return;
  if (!box.dataset.ready) {
    box.dataset.ready = "1";
    box.addEventListener("click", onFinanceChallengeClick);
  }
  const list = financeChallenges();
  if (!list.length) {
    const sample = defaultDepositChallenge();
    const count = sample.faixas.reduce((n, f) => n + f.quantidade, 0);
    box.innerHTML = `
      <div class="sheet-head"><h3>Desafio dos depósitos</h3></div>
      <div class="challenge-empty">
        <p>Junte ${escapeHtml(challengeMoney(sample.meta))} com ${count} depósitos livres, sem prazo. Cada quadradinho marcado é um depósito feito.</p>
        <button type="button" class="primary-button" data-challenge-start>Começar o desafio</button>
      </div>`;
    return;
  }
  box.innerHTML = list.map(challengeHtml).join("");
}
function challengeHtml(c) {
  const s = challengeStats(c);
  const id = escapeHtml(c.id);
  const marked = new Map(c.depositos.map((d) => [d.id, d]));
  const rows = c.faixas.map((f) => {
    const done = c.depositos.filter((d) => d.valor === f.valor).length;
    const squares = Array.from({ length: f.quantidade }, (_, i) => {
      const sq = `${f.valor}-${i + 1}`;
      const dep = marked.get(sq);
      const label = `${challengeMoney(f.valor)}, depósito ${i + 1} de ${f.quantidade}` + (dep ? `, feito em ${challengeDateLabel(dep.data)}` : "");
      return `<button type="button" class="challenge-square${dep ? " done" : ""}" data-challenge="${id}" data-square="${escapeHtml(sq)}" aria-pressed="${Boolean(dep)}" aria-label="${escapeHtml(label)}">${dep ? "✓" : escapeHtml(String(f.valor))}</button>`;
    }).join("");
    return `
      <div class="challenge-band">
        <div class="challenge-band-head"><b>${escapeHtml(challengeMoney(f.valor))}</b><small>${done} de ${f.quantidade}</small></div>
        <div class="challenge-squares">${squares}</div>
      </div>`;
  }).join("");
  // Histórico: mais recente primeiro (mesma data: o marcado por último primeiro).
  const history = c.depositos.map((d, i) => ({ d, i }))
    .sort((a, b) => (b.d.data || "").localeCompare(a.d.data || "") || b.i - a.i)
    .map(({ d }) => d);
  const histItem = (d) => `<li><span>${escapeHtml(challengeDateLabel(d.data))}</span><b>${escapeHtml(challengeMoney(d.valor))}</b></li>`;
  return `
    <section class="challenge" data-challenge-id="${id}">
      <div class="sheet-head"><h3>${escapeHtml(c.nome)}</h3><small>meta ${escapeHtml(challengeMoney(c.meta))}</small></div>
      <div class="challenge-top">
        <div class="challenge-stats">
          <div><span>Guardado</span><strong>${escapeHtml(formatMoney(s.guardado))}</strong></div>
          <div><span>Falta</span><strong>${escapeHtml(formatMoney(s.falta))}</strong></div>
          <div><span>Depósitos</span><strong>${s.feitos} de ${s.totalDepositos}</strong></div>
        </div>
        <div class="challenge-bar" role="progressbar" aria-valuenow="${s.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto do desafio já foi guardado"><span style="width:${s.pct}%"></span></div>
        <small class="challenge-pct">${s.falta > 0 ? `${s.pct}% da meta` : "Meta alcançada! 🎉"}</small>
      </div>
      <div class="challenge-bands">${rows}</div>
      <div class="challenge-history">
        <h4>Histórico</h4>
        ${history.length ? `<ul>${history.slice(0, 10).map(histItem).join("")}</ul>
          ${history.length > 10 ? `<details><summary>Ver os outros ${history.length - 10}</summary><ul>${history.slice(10).map(histItem).join("")}</ul></details>` : ""}`
          : `<p class="budget-hint">Nenhum depósito marcado ainda. Toque num quadradinho quando fizer um depósito.</p>`}
      </div>
    </section>`;
}

// ---- Ações ----
// Marca o quadradinho (registra a data de hoje) ou, se já estava marcado,
// desmarca. Devolve o que aconteceu, para a tela e para os testes.
function toggleChallengeSquare(challengeId, squareId, { confirmUnmark = true } = {}) {
  const c = findChallenge(challengeId);
  if (!c) return null;
  const [valorText] = squareId.split("-");
  const faixa = c.faixas.find((f) => String(f.valor) === valorText);
  if (!faixa) return null;
  const existing = c.depositos.find((d) => d.id === squareId);
  if (existing) {
    const ask = `Desmarcar o depósito de ${challengeMoney(existing.valor)} feito em ${challengeDateLabel(existing.data)}?`;
    if (confirmUnmark && !confirm(ask)) return "kept";
    c.depositos = c.depositos.filter((d) => d !== existing);
    saveFinance();
    return "unmarked";
  }
  c.depositos.push({ id: squareId, valor: faixa.valor, data: today() });
  saveFinance();
  return "marked";
}
function startDepositChallenge() {
  if (findChallenge("deposito5000")) return findChallenge("deposito5000");
  const c = normalizeChallenges([defaultDepositChallenge()])[0];
  financeState.challenges = [...financeChallenges(), c];
  saveFinance();
  return c;
}
function onFinanceChallengeClick(event) {
  const b = event.target.closest("button");
  if (!b) return;
  if (b.dataset.challengeStart !== undefined) {
    startDepositChallenge();
    renderFinanceChallenges();
    showToast("Desafio criado. Toque num quadradinho a cada depósito.");
    return;
  }
  if (b.dataset.square) {
    const result = toggleChallengeSquare(b.dataset.challenge, b.dataset.square);
    if (result === "kept" || !result) return;
    renderFinanceChallenges();
    const c = findChallenge(b.dataset.challenge);
    const s = challengeStats(c);
    showToast(result === "marked"
      ? `${challengeMoney(Number(b.dataset.square.split("-")[0]))} guardado. Faltam ${formatMoney(s.falta)}.`
      : "Depósito desmarcado.");
    // Mantém o foco no mesmo quadradinho depois de redesenhar (teclado/leitor de tela).
    Array.from(document.querySelectorAll("#finChallenges [data-square]"))
      .find((x) => x.dataset.challenge === b.dataset.challenge && x.dataset.square === b.dataset.square)?.focus();
  }
}
