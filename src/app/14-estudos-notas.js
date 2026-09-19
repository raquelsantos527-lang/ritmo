// ==================== Estudos · Notas ====================
function renderStudyNotesSubjectSelect() {
  const select = document.getElementById("noteSubjectSelect");
  if (!select) return;
  const current = select.value;
  select.innerHTML = "<option value=''>Geral</option>" + studiesState.subjects.map((s) => "<option value='" + s.id + "'>" + escapeHtml(s.name) + "</option>").join("");
  if ([...select.options].some((o) => o.value === current)) select.value = current;
}

function renderStudyNotes() {
  renderStudyNotesSubjectSelect();
  const list = document.getElementById("notesList");
  if (!list) return;
  list.innerHTML = "";
  const notes = studiesState.notes.slice().sort((a, b) => b.updatedAt - a.updatedAt);
  if (!notes.length) {
    list.innerHTML = "<p class='food-empty'>Nenhuma anotação ainda. Escreva acima e clique em Salvar.</p>";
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
  renderStudyNotes();
  showToast("Anotação salva.");
}

function deleteStudyNote(id) {
  if (!confirm("Remover esta anotação?")) return;
  studiesState.notes = studiesState.notes.filter((n) => n.id !== id);
  saveStudies();
  renderStudyNotes();
}

