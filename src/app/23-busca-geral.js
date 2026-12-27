// ===== Busca geral =====
// Uma busca só para o app inteiro: tarefas, tópicos da Biblioteca de estudos
// (pelas fontes também), gastos de todos os meses e as Listas (mercado, consumo, resolver). Abre pelo 🔍 do topo, por "/"
// ou Ctrl+K. Senhas ficam de fora de propósito: o cofre é cifrado e nada dele
// deve ser lido fora da tela de Senhas.
const GLOBAL_SEARCH_PER_GROUP = 6;
let globalSearchQuery = "";

function globalSearchMatches(query, parts) {
  const hay = parts.map(normalizeSearchText).join("\n");
  return query.split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

// Grupos de resultados: { label, items: [{ title, sub, open }] }.
function globalSearchResults(raw) {
  const query = normalizeSearchText(raw);
  if (query.length < 2) return [];
  const groups = [];
  const add = (label, items) => { if (items.length) groups.push({ label, items }); };

  add("Tarefas", tasks.filter((t) => globalSearchMatches(query, [t.title, t.notes, t.bucket, ...t.steps.map((s) => s.title)]))
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.date || "9999").localeCompare(b.date || "9999"))
    .map((t) => ({
      title: t.title,
      sub: [t.done ? "concluída" : "", t.date ? formatDate(t.date) : "sem data", t.bucket].filter(Boolean).join(" · "),
      open: () => openTaskModal(t)
    })));

  add("Estudos", estSearch(query).map((s) => ({
    title: "📚 " + s.name,
    sub: [EDITAL_DISCIPLINE_BY_ID.get(s.disciplineId).name, EST_STATUS[estProgress(s.id).status]].join(" · "),
    open: () => { currentView = "studies"; render(); estGoSubject(s.id); }
  })));

  const money = [];
  financeState.months.forEach((m, monthIndex) => {
    [["fixed", "Fixo"], ["variable", "Variável"]].forEach(([kind, label]) => m[kind].forEach((e) => {
      if (!globalSearchMatches(query, [e.name, e.category])) return;
      money.push({
        key: m.key,
        title: e.name || "(sem nome)",
        sub: [formatMoney(e.value), label + (e.category ? " · " + e.category : ""), monthLabelFor(m.key)].join(" · "),
        open: () => {
          currentView = "finance";
          financeJustEntered = false;
          financeActiveMonthIndex = monthIndex;
          render();
          showToast(`"${e.name}" está em ${monthLabelFor(m.key)} (${label.toLowerCase()}).`);
        }
      });
    }));
  });
  add("Finanças", money.sort((a, b) => b.key.localeCompare(a.key)));

  add("Listas", listsState.items.filter((i) => globalSearchMatches(query, [i.name, i.note, i.qty])).map((i) => {
    const list = LISTS.find((l) => l.id === i.list);
    return {
      title: `${list.icon} ${i.name}`,
      sub: [list.name, i.done ? (i.list === "resolver" ? "resolvida" : "comprado") : "pendente", i.note].filter(Boolean).join(" · "),
      open: () => { currentView = "lists"; listsTab = i.list; render(); }
    };
  }));

  const statusName = (s) => (READING_STATUSES.find((x) => x.id === s) || {}).name || "";
  add("Leituras", readingState.books.flatMap((b) => {
    const open = () => { currentView = "reading"; readingTab = b.status; render(); };
    const found = [];
    if (globalSearchMatches(query, [b.title, b.author, b.genre, b.review, b.note])) {
      found.push({ title: "📚 " + b.title, sub: [b.author, statusName(b.status)].filter(Boolean).join(" · "), open });
    }
    b.quotes.filter((q) => globalSearchMatches(query, [q.text])).forEach((q) => {
      found.push({ title: "❝ " + q.text.slice(0, 90) + (q.text.length > 90 ? "…" : ""), sub: [b.title, q.page ? "p. " + q.page : ""].filter(Boolean).join(" · "), open });
    });
    return found;
  }));
  return groups;
}

function ensureGlobalSearchModal() {
  let backdrop = $("#globalSearchBackdrop");
  if (backdrop) return backdrop;
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-backdrop hidden" id="globalSearchBackdrop">
      <section class="task-modal global-search-modal" role="dialog" aria-modal="true" aria-label="Buscar no Ritmo">
        <label class="studies-search gs-input" for="globalSearchInput">
          <svg class="studies-search-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M13 13l4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          <input id="globalSearchInput" type="search" placeholder="Buscar tarefas, estudos, julgados, gastos, produtos…" autocomplete="off" aria-label="Buscar no Ritmo" />
          <button type="button" class="icon-button" data-gs-close aria-label="Fechar">×</button>
        </label>
        <div class="gs-results" id="globalSearchResults" aria-live="polite"></div>
      </section>
    </div>`);
  backdrop = $("#globalSearchBackdrop");
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-gs-close]")) return closeGlobalSearch();
    const btn = e.target.closest("[data-gs]");
    if (!btn) return;
    const [g, i] = btn.dataset.gs.split("|").map(Number);
    const item = globalSearchLast[g] && globalSearchLast[g].items[i];
    closeGlobalSearch();
    if (item) item.open();
  });
  $("#globalSearchInput").addEventListener("input", (e) => { globalSearchQuery = e.target.value; renderGlobalSearch(); });
  $("#globalSearchInput").addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); closeGlobalSearch(); }
    if (e.key === "Enter") { e.preventDefault(); backdrop.querySelector("[data-gs]")?.click(); }
  });
  return backdrop;
}

let globalSearchLast = [];
function renderGlobalSearch() {
  const out = $("#globalSearchResults");
  if (!out) return;
  const q = globalSearchQuery.trim();
  if (normalizeSearchText(q).length < 2) {
    globalSearchLast = [];
    out.innerHTML = `<p class="gs-hint">Digite pelo menos 2 letras. Dica: aperte <kbd>/</kbd> em qualquer tela para buscar. As senhas não entram na busca.</p>`;
    return;
  }
  globalSearchLast = globalSearchResults(q);
  const query = normalizeSearchText(q);
  out.innerHTML = globalSearchLast.length ? globalSearchLast.map((g, gi) => `
    <section class="gs-group">
      <h3>${escapeHtml(g.label)} <span>${g.items.length}</span></h3>
      <ul>${g.items.slice(0, GLOBAL_SEARCH_PER_GROUP).map((it, i) => `
        <li><button type="button" data-gs="${gi}|${i}"><b>${highlightSearch(it.title, query)}</b><small>${escapeHtml(it.sub)}</small></button></li>`).join("")}
      </ul>
      ${g.items.length > GLOBAL_SEARCH_PER_GROUP ? `<p class="gs-more">e mais ${g.items.length - GLOBAL_SEARCH_PER_GROUP}. Refine a busca para ver.</p>` : ""}
    </section>`).join("") : `<p class="gs-hint">Nada encontrado para "${escapeHtml(q)}".</p>`;
}

function openGlobalSearch() {
  if (!passwordReady) return;
  ensureGlobalSearchModal().classList.remove("hidden");
  const input = $("#globalSearchInput");
  input.value = globalSearchQuery;
  renderGlobalSearch();
  setTimeout(() => { input.focus(); input.select(); }, 30);
}
function closeGlobalSearch() {
  $("#globalSearchBackdrop")?.classList.add("hidden");
}

function initGlobalSearch() {
  $("#globalSearchBtn")?.addEventListener("click", openGlobalSearch);
  document.addEventListener("keydown", (e) => {
    const typing = e.target.closest && e.target.closest("input, textarea, select, [contenteditable='true']");
    if ((e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
      if ($(".modal-backdrop:not(.hidden)") && !$("#globalSearchBackdrop:not(.hidden)")) return;
      e.preventDefault();
      openGlobalSearch();
    }
  });
}
