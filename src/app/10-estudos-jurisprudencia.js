// ==================== Estudos · Jurisprudência ====================
const jurisFilters = { query: "", court: "", type: "", subject: "", status: "", favorites: false, training: false };
const jurisRevealed = new Set();
let jurisEditingId = null;

function jurisSubjects() {
  const names = new Set(studiesState.subjects.map((s) => s.name));
  studyLibState.jurisprudence.forEach((j) => { if (j.subject) names.add(j.subject); });
  return [...names].sort((a, b) => a.localeCompare(b, "pt-BR"));
}
function jurisCourts() {
  const courts = new Set(JURIS_COURTS);
  studyLibState.jurisprudence.forEach((j) => { if (j.court) courts.add(j.court); });
  return [...courts];
}
function jurisMatches(j, query) {
  const haystack = [j.court, j.type, j.reference, j.organ, j.subject, j.thesis, j.notes, ...j.keywords].map(normalizeSearchText).join("\n");
  return query.split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}
function reviewTopicExists(id) {
  return Boolean(id) && studiesState.reviewTopics.some((t) => t.id === id);
}

function renderJurisPanel() {
  const panel = $("#studiesPanelJuris");
  if (!panel) return;
  const all = studyLibState.jurisprudence;
  const query = normalizeSearchText(jurisFilters.query);
  let list = all.filter((j) =>
    (!jurisFilters.court || j.court === jurisFilters.court) &&
    (!jurisFilters.type || j.type === jurisFilters.type) &&
    (!jurisFilters.subject || j.subject === jurisFilters.subject) &&
    (!jurisFilters.status || j.status === jurisFilters.status) &&
    (!jurisFilters.favorites || j.favorite) &&
    (!query || jurisMatches(j, query)));
  list.sort((a, b) => Number(b.favorite) - Number(a.favorite) || (b.date || "").localeCompare(a.date || "") || b.createdAt - a.createdAt);
  const counts = Object.fromEntries(JURIS_STATUSES.map(([key]) => [key, all.filter((j) => j.status === key).length]));
  const option = (value, label, selected) => `<option value="${escapeHtml(value)}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;
  const usedCourts = jurisCourts().filter((c) => all.some((j) => j.court === c));

  // A barra de filtros só é criada uma vez, para não roubar o foco da busca.
  if (!panel.querySelector(".juris-toolbar")) {
    panel.innerHTML = `
      <div class="studies-top">
        <div class="studies-brand">
          <span class="studies-r lg">⚖</span>
          <div>
            <h2>Jurisprudência</h2>
            <p>Súmulas, temas e julgados que você precisa saber, com busca, treino e revisão espaçada.</p>
          </div>
        </div>
        <div class="studies-top-actions">
          <button type="button" class="new-month-btn" data-juris="new">＋ Julgado</button>
        </div>
      </div>
      <div class="juris-stats" id="jurisStats"></div>
      <div class="juris-toolbar">
        <label class="studies-search" for="jurisSearchInput">
          <svg class="studies-search-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M13 13l4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          <input id="jurisSearchInput" type="search" placeholder="Buscar por número, tese, palavra-chave..." autocomplete="off" aria-label="Buscar jurisprudência" />
        </label>
        <div class="juris-filters" id="jurisFilterSelects"></div>
      </div>
      <div class="juris-list" id="jurisList"></div>`;
    $("#jurisSearchInput").value = jurisFilters.query;
  }

  $("#jurisStats").innerHTML = `
    <span><b>${all.length}</b> ${all.length === 1 ? "julgado" : "julgados"}</span>
    ${JURIS_STATUSES.map(([key, label]) => `<button type="button" class="juris-stat-chip${jurisFilters.status === key ? " active" : ""}" data-juris-status-filter="${key}"><b>${counts[key]}</b> ${escapeHtml(label.toLowerCase())}</button>`).join("")}
    <button type="button" class="juris-stat-chip${jurisFilters.favorites ? " active" : ""}" data-juris="toggle-favorites">★ favoritos</button>
    <label class="juris-training"><input type="checkbox" data-juris="training" ${jurisFilters.training ? "checked" : ""} /> Modo treino</label>`;

  $("#jurisFilterSelects").innerHTML = `
    <select data-juris-filter="court" aria-label="Tribunal">${option("", "Todos os tribunais", !jurisFilters.court)}${usedCourts.map((c) => option(c, c, jurisFilters.court === c)).join("")}</select>
    <select data-juris-filter="type" aria-label="Tipo">${option("", "Todos os tipos", !jurisFilters.type)}${JURIS_TYPES.filter((t) => all.some((j) => j.type === t)).map((t) => option(t, t, jurisFilters.type === t)).join("")}</select>
    <select data-juris-filter="subject" aria-label="Matéria">${option("", "Todas as matérias", !jurisFilters.subject)}${jurisSubjects().filter((s) => all.some((j) => j.subject === s)).map((s) => option(s, s, jurisFilters.subject === s)).join("")}</select>
    ${jurisFilters.court || jurisFilters.type || jurisFilters.subject || jurisFilters.status || jurisFilters.favorites || jurisFilters.query ? `<button type="button" class="juris-clear" data-juris="clear-filters">Limpar filtros</button>` : ""}`;

  const listEl = $("#jurisList");
  if (!all.length) {
    listEl.innerHTML = `<div class="empty-state"><span>⚖</span><h3>Nenhum julgado cadastrado</h3><p>Cadastre súmulas, temas de repercussão geral e repetitivos para estudar e revisar.</p></div>`;
    return;
  }
  if (!list.length) {
    listEl.innerHTML = `<div class="empty-state"><span>🔍</span><h3>Nada encontrado</h3><p>Nenhum julgado com esses filtros. Limpe os filtros ou mude a busca.</p></div>`;
    return;
  }
  const dateFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
  listEl.innerHTML = `<p class="juris-result-count">${list.length === all.length ? "" : `${list.length} de ${all.length}`}</p>` + list.map((j) => {
    const hidden = jurisFilters.training && !jurisRevealed.has(j.id);
    const inReview = reviewTopicExists(j.reviewTopicId);
    return `
    <article class="juris-card status-${j.status}" data-juris-id="${escapeHtml(j.id)}">
      <header class="juris-card-head">
        <div class="juris-ident">
          ${j.court ? `<span class="juris-court">${escapeHtml(j.court)}</span>` : ""}
          <span class="juris-type">${escapeHtml(j.type)}</span>
          <h3>${highlightSearch(j.reference || "Sem identificação", query)}</h3>
        </div>
        <button type="button" class="juris-fav${j.favorite ? " on" : ""}" data-juris="favorite" aria-pressed="${j.favorite}" aria-label="${j.favorite ? "Tirar dos favoritos" : "Marcar como favorito"}">★</button>
      </header>
      <p class="juris-meta">${[j.subject ? highlightSearch(j.subject, query) : "", j.organ ? escapeHtml(j.organ) : "", j.date ? escapeHtml(dateFmt.format(dateOfIsoSafe(j.date))) : ""].filter(Boolean).join(" · ")}</p>
      ${hidden
        ? `<button type="button" class="juris-reveal" data-juris="reveal">Mostrar a tese</button>`
        : `<p class="juris-thesis">${highlightSearch(j.thesis, query)}</p>
           ${jurisFilters.training ? `<div class="juris-train-actions"><span>Você sabia?</span><button type="button" class="secondary-button" data-juris="knew">Sabia ✓</button><button type="button" class="secondary-button" data-juris="didnt">Não sabia</button></div>` : ""}`}
      ${!hidden && j.notes ? `<p class="juris-notes"><b>Minhas notas:</b> ${highlightSearch(j.notes, query)}</p>` : ""}
      ${j.keywords.length ? `<div class="juris-tags">${j.keywords.map((k) => `<button type="button" class="juris-tag" data-juris-tag="${escapeHtml(k)}">#${highlightSearch(k, query)}</button>`).join("")}</div>` : ""}
      <footer class="juris-card-foot">
        <div class="juris-status" role="group" aria-label="Situação do estudo">
          ${JURIS_STATUSES.map(([key, label]) => `<button type="button" data-juris-status="${key}" aria-pressed="${j.status === key}">${escapeHtml(label)}</button>`).join("")}
        </div>
        <div class="juris-actions">
          ${j.link ? `<a href="${escapeHtml(j.link)}" target="_blank" rel="noopener">Inteiro teor</a>` : ""}
          <button type="button" class="juris-link" data-juris="review">${inReview ? "🔁 Na revisão" : "🔁 Revisão espaçada"}</button>
          <button type="button" class="juris-link" data-juris="edit">Editar</button>
          <button type="button" class="study-delete-button" data-juris="delete" aria-label="Excluir julgado" title="Excluir"><svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
      </footer>
    </article>`;
  }).join("");
}
function dateOfIsoSafe(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function openJurisModal(item) {
  jurisEditingId = item ? item.id : null;
  const f = $("#jurisForm");
  if (!f) return;
  const field = (name) => f.elements.namedItem(name);
  $("#jurisModalTitle").textContent = item ? "Editar julgado" : "Novo julgado";
  $("#jurisCourtOptions").innerHTML = jurisCourts().map((c) => `<option value="${escapeHtml(c)}"></option>`).join("");
  $("#jurisSubjectOptions").innerHTML = jurisSubjects().map((s) => `<option value="${escapeHtml(s)}"></option>`).join("");
  field("court").value = item ? item.court : (jurisFilters.court || "");
  field("type").value = item ? item.type : (jurisFilters.type || "Súmula");
  field("reference").value = item ? item.reference : "";
  field("organ").value = item ? item.organ : "";
  field("date").value = item ? item.date : "";
  field("subject").value = item ? item.subject : (jurisFilters.subject || "");
  field("thesis").value = item ? item.thesis : "";
  field("keywords").value = item ? item.keywords.join(", ") : "";
  field("link").value = item ? item.link : "";
  field("notes").value = item ? item.notes : "";
  field("status").value = item ? item.status : "estudar";
  $("#jurisDeleteBtn").classList.toggle("hidden", !item);
  $("#jurisBackdrop").classList.remove("hidden");
  setTimeout(() => field("court").focus(), 30);
}
function closeJurisModal() {
  $("#jurisBackdrop")?.classList.add("hidden");
  jurisEditingId = null;
}
function submitJuris(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const value = (name) => String(f.elements.namedItem(name).value || "").trim();
  const data = {
    court: value("court").toUpperCase().length <= 5 ? value("court").toUpperCase() : value("court"),
    type: value("type"), reference: value("reference"), organ: value("organ"), date: value("date"),
    subject: value("subject"), thesis: value("thesis"),
    keywords: value("keywords").split(/[,;\n]+/).map((k) => k.trim().replace(/^#/, "")).filter(Boolean),
    link: value("link"), notes: value("notes"), status: value("status")
  };
  if (!data.reference && !data.thesis) { alert("Informe ao menos a identificação ou a tese."); return; }
  const existing = studyLibState.jurisprudence.find((j) => j.id === jurisEditingId);
  if (existing) Object.assign(existing, data);
  else studyLibState.jurisprudence.unshift({ id: makeId(), favorite: false, reviewTopicId: "", createdAt: Date.now(), ...data });
  studyLibState = normalizeStudyLib(studyLibState);
  saveStudyLib();
  closeJurisModal();
  renderJurisPanel();
  showToast(existing ? "Julgado atualizado" : "Julgado cadastrado");
}
function deleteJuris(id) {
  const item = studyLibState.jurisprudence.find((j) => j.id === id);
  if (!item || !confirm(`Excluir "${[item.court, item.reference].filter(Boolean).join(" ") || "este julgado"}"? A revisão espaçada ligada a ele, se houver, continua.`)) return false;
  studyLibState.jurisprudence = studyLibState.jurisprudence.filter((j) => j.id !== id);
  saveStudyLib();
  renderJurisPanel();
  showToast("Julgado excluído");
  return true;
}
function addJurisToReview(item) {
  if (reviewTopicExists(item.reviewTopicId)) {
    setStudiesTab("reviews");
    return;
  }
  const studyDate = today();
  const intervals = [1, 7, 15, 30, 60];
  const topic = {
    id: makeId(),
    subject: item.subject || "Jurisprudência",
    title: [item.court, item.reference].filter(Boolean).join(" · ") || item.thesis.slice(0, 80),
    studyDate,
    difficulty: "medium",
    cycleModel: "classic",
    customIntervals: intervals,
    reviews: generateReviewSchedule(studyDate, intervals),
    notes: item.thesis.slice(0, 1500),
    createdAt: new Date().toISOString()
  };
  studiesState.reviewTopics.unshift(topic);
  item.reviewTopicId = topic.id;
  saveStudies();
  saveStudyLib();
  renderJurisPanel();
  showToast("Entrou na revisão espaçada: 1, 7, 15, 30 e 60 dias");
}

function initJurisPanel() {
  const panel = $("#studiesPanelJuris");
  if (!panel) return;
  panel.addEventListener("input", (e) => {
    if (e.target.id !== "jurisSearchInput") return;
    jurisFilters.query = e.target.value;
    renderJurisPanel();
  });
  panel.addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset.jurisFilter) { jurisFilters[el.dataset.jurisFilter] = el.value; renderJurisPanel(); }
    if (el.dataset.juris === "training") { jurisFilters.training = el.checked; jurisRevealed.clear(); renderJurisPanel(); }
  });
  panel.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const card = btn.closest("[data-juris-id]");
    const item = card ? studyLibState.jurisprudence.find((j) => j.id === card.dataset.jurisId) : null;
    const action = btn.dataset.juris;
    if (action === "new") return openJurisModal(null);
    if (action === "toggle-favorites") { jurisFilters.favorites = !jurisFilters.favorites; return renderJurisPanel(); }
    if (action === "clear-filters") {
      Object.assign(jurisFilters, { query: "", court: "", type: "", subject: "", status: "", favorites: false });
      const input = $("#jurisSearchInput"); if (input) input.value = "";
      return renderJurisPanel();
    }
    if (btn.dataset.jurisStatusFilter) {
      jurisFilters.status = jurisFilters.status === btn.dataset.jurisStatusFilter ? "" : btn.dataset.jurisStatusFilter;
      return renderJurisPanel();
    }
    if (btn.dataset.jurisTag) {
      jurisFilters.query = btn.dataset.jurisTag;
      const input = $("#jurisSearchInput"); if (input) input.value = jurisFilters.query;
      return renderJurisPanel();
    }
    if (!item) return;
    if (btn.dataset.jurisStatus) { item.status = btn.dataset.jurisStatus; saveStudyLib(); return renderJurisPanel(); }
    if (action === "favorite") { item.favorite = !item.favorite; saveStudyLib(); return renderJurisPanel(); }
    if (action === "reveal") { jurisRevealed.add(item.id); return renderJurisPanel(); }
    if (action === "knew" || action === "didnt") {
      item.status = action === "knew" ? "dominado" : "revisar";
      jurisRevealed.delete(item.id);
      saveStudyLib();
      renderJurisPanel();
      return showToast(action === "knew" ? "Marcado como dominado" : "Marcado para revisar");
    }
    if (action === "review") return addJurisToReview(item);
    if (action === "edit") return openJurisModal(item);
    if (action === "delete") return deleteJuris(item.id);
  });
  $("#jurisForm")?.addEventListener("submit", submitJuris);
  $("#jurisClose")?.addEventListener("click", closeJurisModal);
  $("#jurisCancel")?.addEventListener("click", closeJurisModal);
  $("#jurisDeleteBtn")?.addEventListener("click", () => { if (jurisEditingId && deleteJuris(jurisEditingId)) closeJurisModal(); });
  $("#jurisBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeJurisModal(); });
}

