// ===== Busca geral =====
// Uma busca só para o app inteiro: tarefas, atividades de estudo (assuntos e
// julgados, pela tese também), notas de estudo, provas, gastos de todos os
// meses e Beleza (produtos, perfumes, compras). Abre pelo 🔍 do topo, por "/"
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

  add("Estudos", studiesState.tasks.filter((t) => studyTaskMatches(t, query)).map((t) => {
    const trail = studyTrail(t, studyTaskReviewTopic(t));
    return {
      title: (t.kind === "juris" ? "⚖️ " : "📘 ") + t.title,
      sub: [studiesSubjectName(t.subject) || "Sem matéria", studyTrailLabel(trail)].join(" · "),
      open: () => { currentView = "studies"; render(); setStudiesTab("activities"); openStudiesModal(t); }
    };
  }));

  add("Notas e provas", [
    ...studiesState.notes.filter((n) => globalSearchMatches(query, [n.text])).map((n) => ({
      title: n.text.slice(0, 90) + (n.text.length > 90 ? "…" : ""),
      sub: "Nota solta · " + (n.subject ? studiesSubjectName(n.subject) : "Geral"),
      open: () => { currentView = "studies"; render(); setStudiesTab("notebook", "notes"); }
    })),
    ...studyLibState.exams.filter((e) => globalSearchMatches(query, [e.name, e.board, e.notes])).map((e) => ({
      title: e.name,
      sub: ["Prova", e.board, e.date ? formatDate(e.date) : ""].filter(Boolean).join(" · "),
      open: () => { currentView = "studies"; render(); setStudiesTab("exams", "exams"); }
    }))
  ]);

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

  const openBeauty = (tab, then) => () => { currentView = "beauty"; beautyTab = tab; render(); if (then) then(); };
  add("Beleza", [
    ...beautyState.products.filter((p) => globalSearchMatches(query, [p.name, p.brand, p.category, p.active])).map((p) => ({
      title: p.name, sub: ["Produto", p.brand, p.category].filter(Boolean).join(" · "), open: openBeauty("closet", () => openBeautyProductModal(p))
    })),
    ...beautyState.perfumes.filter((p) => globalSearchMatches(query, [p.name, p.brand, p.family])).map((p) => ({
      title: p.name, sub: ["Perfume", p.brand, p.family].filter(Boolean).join(" · "), open: openBeauty("perfumes", () => openBeautyPerfumeModal(p))
    })),
    ...beautyState.shopping.filter((i) => globalSearchMatches(query, [i.name, i.brand, i.category])).map((i) => ({
      title: i.name, sub: ["Lista de compras", i.brand, i.category].filter(Boolean).join(" · "), open: openBeauty("shopping")
    }))
  ]);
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
