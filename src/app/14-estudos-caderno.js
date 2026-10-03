// ==================== Estudos · Caderno ====================
// Aba para consultar, sem mexer na trilha: as teses dos julgados (como um
// vade-mécum pessoal), o caderno de erros (questões, revisões "mais ou menos"
// / "fui mal" e julgados esquecidos) e as anotações soltas, que não são de
// nenhuma atividade. A anotação de um assunto fica na janela dele.
let notebookQuery = "";

function renderNotebook() {
  $$("#notebookSubtabs [data-nb-sub]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.nbSub === notebookSub)));
  const search = $("#nbSearchInput");
  if (search && document.activeElement !== search) search.value = notebookQuery;
  if (search) search.placeholder = notebookSub === "theses" ? "Buscar por tribunal, número, tese ou palavra-chave" : notebookSub === "errors" ? "Buscar nos erros" : "Buscar nas notas";
  $("#nbNotesArea")?.classList.toggle("hidden", notebookSub !== "notes");
  const content = $("#nbContent");
  if (!content) return;
  const query = normalizeSearchText(notebookQuery);
  const matches = (parts) => !query || query.split(/\s+/).filter(Boolean).every((w) => parts.map(normalizeSearchText).join("\n").includes(w));
  if (notebookSub === "notes") { content.innerHTML = ""; return renderStudyNotes(matches); }
  if (notebookSub === "errors") {
    const errors = studyErrorNotes("").filter((n) => matches([n.title, n.subject, n.tag, n.note]));
    content.innerHTML = query && !errors.length ? `<p class="study-errors-empty">Nenhum erro com "${escapeHtml(notebookQuery.trim())}".</p>` : studyErrorNotesHtml(errors);
    return;
  }
  // Teses
  const items = studiesState.tasks.filter((t) => t.kind === "juris").map((task) => ({ task, j: jurisOf(task) })).filter((x) => x.j)
    .filter(({ task, j }) => matches([task.title, studiesSubjectName(task.subject), j.type, j.organ, j.thesis, j.notes, ...j.keywords]));
  if (!items.length) {
    content.innerHTML = query
      ? `<div class="empty-state"><span>🔍</span><h3>Nada encontrado</h3><p>Nenhum julgado com "${escapeHtml(notebookQuery.trim())}".</p></div>`
      : `<div class="empty-state"><span>⚖️</span><h3>Nenhum julgado ainda</h3><p>Cadastre julgados em Atividades (⚖️ ＋ Julgado). As teses aparecem aqui para consulta.</p></div>`;
    return;
  }
  const groups = new Map();
  items.forEach((x) => {
    const name = studiesSubjectName(x.task.subject) || "Sem matéria";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(x);
  });
  content.innerHTML = [...groups.keys()].sort((a, b) => a.localeCompare(b, "pt-BR")).map((name) => `
    <section class="nb-group">
      <h3 class="nb-group-title">${escapeHtml(name)} <span>${groups.get(name).length}</span></h3>
      ${groups.get(name).map(({ task, j }) => {
        const trail = studyTrail(task, studyTaskReviewTopic(task));
        return `<article class="nb-thesis" data-nb-task="${escapeHtml(task.id)}">
          <header><b>${highlightSearch(task.title, query)}</b><small>${escapeHtml([j.type, j.organ, j.date ? formatDate(j.date) : ""].filter(Boolean).join(" · "))}</small></header>
          <p>${j.thesis ? highlightSearch(j.thesis, query) : "<em>Sem tese cadastrada.</em>"}</p>
          ${j.notes ? `<p class="nb-thesis-notes"><b>Minhas notas:</b> ${highlightSearch(j.notes, query)}</p>` : ""}
          <footer>
            ${j.keywords.map((k) => `<span class="juris-tag">#${highlightSearch(k, query)}</span>`).join("")}
            <span class="nb-thesis-trail">${escapeHtml(studyTrailLabel(trail))}</span>
            ${j.link ? `<a href="${escapeHtml(j.link)}" target="_blank" rel="noopener">Inteiro teor</a>` : ""}
            <button type="button" class="juris-link" data-nb-edit>Editar</button>
          </footer>
        </article>`;
      }).join("")}
    </section>`).join("");
}

// ---- Notas soltas ----
function renderStudyNotesSubjectSelect() {
  const select = document.getElementById("noteSubjectSelect");
  if (!select) return;
  const current = select.value;
  select.innerHTML = "<option value=''>Geral</option>" + studiesState.subjects.map((s) => "<option value='" + s.id + "'>" + escapeHtml(s.name) + "</option>").join("");
  if ([...select.options].some((o) => o.value === current)) select.value = current;
}

function renderStudyNotes(matches = () => true) {
  renderStudyNotesSubjectSelect();
  const list = document.getElementById("notesList");
  if (!list) return;
  list.innerHTML = "";
  const notes = studiesState.notes.slice().sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((n) => matches([n.text, n.subject ? studiesSubjectName(n.subject) : "Geral"]));
  if (!notes.length) {
    list.innerHTML = studiesState.notes.length
      ? "<p class='food-empty'>Nenhuma anotação com essa busca.</p>"
      : "<p class='food-empty'>Nenhuma anotação ainda. Escreva acima e clique em Salvar.</p>";
    return;
  }
  notes.forEach((n) => {
    const card = document.createElement("div");
    card.className = "note-card";
    const head = document.createElement("div");
    head.className = "note-card-head";
    const subj = document.createElement("span");
    subj.className = "note-subject-tag";
    subj.textContent = n.subject ? studiesSubjectName(n.subject) : "Geral";
    const date = document.createElement("span");
    date.className = "note-date";
    date.textContent = n.updatedAt ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(n.updatedAt)) : "";
    head.appendChild(subj);
    head.appendChild(date);
    const del = document.createElement("button");
    del.className = "food-del";
    del.textContent = "×";
    del.title = "Remover anotação";
    del.addEventListener("click", () => deleteStudyNote(n.id));
    head.appendChild(del);
    const text = document.createElement("p");
    text.className = "note-text";
    text.textContent = n.text;
    card.appendChild(head);
    card.appendChild(text);
    list.appendChild(card);
  });
}

function saveStudyNote() {
  const textEl = document.getElementById("noteTextInput");
  const subjectEl = document.getElementById("noteSubjectSelect");
  const text = (textEl && textEl.value.trim()) || "";
  if (!text) return;
  studiesState.notes.push({ id: makeId(), subject: (subjectEl && subjectEl.value) || "", text, updatedAt: Date.now() });
  if (textEl) textEl.value = "";
  saveStudies();
  renderNotebook();
  showToast("Anotação salva.");
}

function deleteStudyNote(id) {
  if (!confirm("Remover esta anotação?")) return;
  studiesState.notes = studiesState.notes.filter((n) => n.id !== id);
  saveStudies();
  renderNotebook();
}

function initNotebook() {
  $("#noteSaveBtn")?.addEventListener("click", saveStudyNote);
  $("#notebookSubtabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-nb-sub]");
    if (btn) { notebookSub = btn.dataset.nbSub; notebookQuery = ""; renderNotebook(); }
  });
  $("#nbSearchInput")?.addEventListener("input", (e) => { notebookQuery = e.target.value; renderNotebook(); });
  $("#nbContent")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-nb-edit]");
    const card = btn && btn.closest("[data-nb-task]");
    const task = card && studiesState.tasks.find((t) => t.id === card.dataset.nbTask);
    if (task) openJurisModal(task);
  });
}
