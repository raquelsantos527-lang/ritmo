/* ============================= ESTUDOS ============================= */
let studiesTaskFilter = "all";
let studiesSubjectFilter = null;
let studiesSearchQuery = "";

// ---- Busca nas tarefas de estudo ----
// Ignora maiúsculas e acentos ("revisao" encontra "Revisão").
function normalizeSearchText(text) {
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
function studyTaskMatches(task, query) {
  const haystack = [
    task.title,
    task.subject ? studiesSubjectName(task.subject) : "",
    ...STUDY_STAGE_KEYS.flatMap((k) => (task.stages[k] || []).map((i) => i.text))
  ].map(normalizeSearchText).join("\n");
  // Todas as palavras precisam aparecer (em qualquer ordem).
  return query.split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}
// Marca os trechos encontrados sem perder os acentos do texto original.
function highlightSearch(text, query) {
  const original = String(text || "");
  const words = String(query || "").split(/\s+/).filter(Boolean);
  if (!words.length) return escapeHtml(original);
  const plain = normalizeSearchText(original);
  // Normalizar pode mudar o tamanho da string (ex.: "ﬁ"); nesse caso não destaca.
  if (plain.length !== original.length) return escapeHtml(original);
  const marks = new Array(original.length).fill(false);
  words.forEach((word) => {
    let from = 0;
    for (let at = plain.indexOf(word, from); at !== -1; at = plain.indexOf(word, from)) {
      for (let i = at; i < at + word.length; i++) marks[i] = true;
      from = at + word.length;
    }
  });
  let html = "";
  let open = false;
  for (let i = 0; i < original.length; i++) {
    if (marks[i] && !open) { html += "<mark>"; open = true; }
    if (!marks[i] && open) { html += "</mark>"; open = false; }
    html += escapeHtml(original[i]);
  }
  return html + (open ? "</mark>" : "");
}

// ---- Excluir tarefas de estudo ----
function deleteStudyTask(id) {
  const task = studiesState.tasks.find((t) => t.id === id);
  if (!task) return false;
  if (!confirm(`Excluir a tarefa de estudo "${task.title}"? Não dá para desfazer.`)) return false;
  studiesState.tasks = studiesState.tasks.filter((t) => t.id !== id);
  saveStudies();
  renderStudies();
  renderCalendar();
  showToast("Tarefa de estudo excluída");
  return true;
}
