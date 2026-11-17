// ==================== Estudos · Julgados ====================
// Um julgado é uma atividade de estudo como o assunto: fica em
// studiesState.tasks com kind "juris", tem uma etapa só (Leitura: ler e
// escrever a tese com suas palavras) e, ao concluir, as revisões de 7, 15,
// 30 e 60 dias. Os dados do julgado (tribunal, número, tese, notas...) ficam
// em studyLibState.jurisprudence, ligados pelo jurisId: teses longas não
// pesam no documento de Estudos (limite de 1 MB por documento).
//
// A revisão do julgado é em modo cartão: aparece a referência, a pessoa tenta
// lembrar a tese, vira o cartão e diz como foi. "Não lembrei" recomeça as
// revisões do R7.
const JURIS_READ_ITEM = "Ler o julgado e escrever a tese com suas palavras";
let jurisEditingTaskId = null;
let jurisCard = null; // { taskId, topicId, stageIndex }

function jurisOf(task) {
  return task && task.jurisId ? studyLibState.jurisprudence.find((j) => j.id === task.jurisId) || null : null;
}
function jurisRef(j) {
  return [j.court, j.reference].filter(Boolean).join(" · ") || j.type || "Julgado";
}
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
function dateOfIsoSafe(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

// ---- Cadastro ----
function openJurisModal(task, preset = {}) {
  const f = $("#jurisForm");
  if (!f) return;
  const item = jurisOf(task);
  jurisEditingTaskId = task ? task.id : null;
  const field = (name) => f.elements.namedItem(name);
  $("#jurisModalTitle").textContent = task ? "Editar julgado" : "Novo julgado";
  $("#jurisCourtOptions").innerHTML = jurisCourts().map((c) => `<option value="${escapeHtml(c)}"></option>`).join("");
  $("#jurisSubjectOptions").innerHTML = jurisSubjects().map((s) => `<option value="${escapeHtml(s)}"></option>`).join("");
  field("court").value = item ? item.court : "";
  field("type").value = item ? item.type : "Súmula";
  field("reference").value = item ? item.reference : "";
  field("organ").value = item ? item.organ : "";
  field("date").value = item ? item.date : "";
  field("subject").value = item ? item.subject : (preset.subject || "");
  field("thesis").value = item ? item.thesis : "";
  field("keywords").value = item ? item.keywords.join(", ") : "";
  field("link").value = item ? item.link : "";
  field("notes").value = item ? item.notes : "";
  fillJurisExamSelect(task, preset.examId);
  $("#jurisDeleteBtn").classList.toggle("hidden", !task);
  $("#jurisBackdrop").classList.remove("hidden");
  setTimeout(() => field("court").focus(), 30);
}
function fillJurisExamSelect(task, presetExamId) {
  const select = $("#jurisExamSelect");
  if (!select) return;
  const exams = studyGroupExams();
  select.innerHTML = `<option value="">Nenhuma</option>` + exams.map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(studyExamFullName(e))}</option>`).join("");
  const current = task ? task.examId : presetExamId || "";
  select.value = current && exams.some((e) => e.id === current) ? current : "";
}
function closeJurisModal() {
  $("#jurisBackdrop")?.classList.add("hidden");
  jurisEditingTaskId = null;
}
function submitJuris(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const value = (name) => String(f.elements.namedItem(name).value || "").trim();
  const court = value("court");
  const data = {
    court: court.length <= 5 ? court.toUpperCase() : court,
    type: value("type"), reference: value("reference"), organ: value("organ"), date: value("date"),
    subject: value("subject"), thesis: value("thesis"),
    keywords: value("keywords").split(/[,;\n]+/).map((k) => k.trim().replace(/^#/, "")).filter(Boolean),
    link: value("link"), notes: value("notes")
  };
  if (!data.reference && !data.thesis) { alert("Informe ao menos a identificação ou a tese."); return; }
  const examId = value("examId") || "none";
  const task = studiesState.tasks.find((t) => t.id === jurisEditingTaskId);
  let item = jurisOf(task);
  if (item) Object.assign(item, data);
  else {
    item = { id: makeId(), favorite: false, status: "estudar", reviewTopicId: "", createdAt: Date.now(), ...data };
    studyLibState.jurisprudence.unshift(item);
  }
  const subjectId = data.subject ? ensureStudySubject(data.subject) : "";
  if (task) {
    task.title = jurisRef(item);
    task.subject = subjectId;
    task.examId = examId;
    task.jurisId = item.id;
    const topic = studyTaskReviewTopic(task);
    if (topic) { topic.title = task.title; topic.subject = data.subject || "Jurisprudência"; }
  } else {
    studiesState.tasks.push({
      id: makeId(), kind: "juris", jurisId: item.id, title: jurisRef(item), subject: subjectId, examId,
      date: today(), done: false, createdAt: Date.now(), planId: "", reviewTopicId: "", notes: "", questions: [], errors: [],
      stages: { conhecimento: [{ text: JURIS_READ_ITEM, done: false }], reconhecimento: [], solidificacao: [] }
    });
  }
  studyLibState = normalizeStudyLib(studyLibState);
  saveStudyLib();
  saveStudies();
  closeJurisModal();
  studyRerender();
  showToast(task ? "Julgado atualizado" : "Julgado cadastrado. Marque a Leitura para começar as revisões.");
}
// Excluir o julgado tira a atividade, os dados dele e as revisões.
function deleteJurisTask(task) {
  if (!task || !confirm(`Excluir o julgado "${task.title}" e as revisões dele? Não dá para desfazer.`)) return false;
  studiesState.tasks = studiesState.tasks.filter((t) => t.id !== task.id);
  if (task.reviewTopicId) studiesState.reviewTopics = studiesState.reviewTopics.filter((r) => r.id !== task.reviewTopicId);
  studyLibState.jurisprudence = studyLibState.jurisprudence.filter((j) => j.id !== task.jurisId);
  saveStudyLib();
  saveStudies();
  studyRerender();
  showToast("Julgado excluído");
  return true;
}

// ---- Revisão em modo cartão ----
function openJurisCard(task, topic, stageIndex) {
  const review = topic && topic.reviews[stageIndex];
  if (!review) return;
  const item = jurisOf(task);
  jurisCard = { taskId: task.id, topicId: topic.id, stageIndex };
  $("#jurisCardEyebrow").textContent = `Revisão ${review.stage} · ${studiesSubjectName(task.subject) || "Julgado"}`;
  $("#jurisCardRef").textContent = item ? jurisRef(item) : task.title;
  $("#jurisCardMeta").textContent = item ? [item.type, item.organ, item.date ? formatDate(item.date) : ""].filter(Boolean).join(" · ") : "";
  $("#jurisCardThesis").textContent = (item && item.thesis) || "Sem tese cadastrada. Edite o julgado para escrever a tese.";
  // Anotação do julgado e o que ficou marcado na última revisão difícil.
  const flagged = topic.reviews.slice(0, stageIndex).reverse().find((r) => r.done && (r.grade === "medio" || r.grade === "mal") && r.notes);
  const notes = [item && item.notes ? "Minhas notas: " + item.notes : "", flagged ? `Na ${flagged.stage}: ${flagged.notes}` : ""].filter(Boolean).join("\n");
  const notesEl = $("#jurisCardNotes");
  notesEl.textContent = notes;
  notesEl.classList.toggle("hidden", !notes);
  $("#jurisCardNote").value = "";
  $$("#jurisCardBack input[name='jurisGrade']").forEach((r) => { r.checked = false; });
  $("#jurisCardFront").classList.remove("hidden");
  $("#jurisCardBack").classList.add("hidden");
  $("#jurisCardBackdrop").classList.remove("hidden");
  setTimeout(() => $("#jurisCardReveal")?.focus(), 30);
}
function closeJurisCard() {
  $("#jurisCardBackdrop")?.classList.add("hidden");
  jurisCard = null;
}
function revealJurisCard() {
  $("#jurisCardFront").classList.add("hidden");
  $("#jurisCardBack").classList.remove("hidden");
}
function saveJurisCard() {
  if (!jurisCard) return;
  const task = studiesState.tasks.find((t) => t.id === jurisCard.taskId);
  const topic = studiesState.reviewTopics.find((t) => t.id === jurisCard.topicId);
  const review = topic && topic.reviews[jurisCard.stageIndex];
  if (!task || !review) return closeJurisCard();
  const grade = $("#jurisCardBack input[name='jurisGrade']:checked")?.value || "";
  if (!grade) { showToast("Escolha como foi: lembrei bem, mais ou menos ou não lembrei."); return; }
  const note = $("#jurisCardNote").value.trim().slice(0, 400);
  review.done = true;
  review.completedAt = new Date().toISOString();
  review.grade = grade;
  review.notes = note;
  if (grade === "mal") {
    // Recomeça do R7 a partir de hoje. O que foi anotado vai para o caderno
    // de erros do julgado (as revisões antigas somem com o novo ciclo).
    if (note) task.errors = [...(task.errors || []), { date: today(), tag: `${review.stage} · não lembrei`, note }].slice(-50);
    topic.studyDate = today();
    topic.reviews = generateReviewSchedule(today(), STUDY_REVIEW_INTERVALS);
    task.done = true;
  }
  saveStudies();
  closeJurisCard();
  studyRerender();
  const next = topic.reviews.find((r) => !r.done);
  showToast(grade === "mal"
    ? "As revisões recomeçaram: R7 daqui a 7 dias."
    : next ? `Revisão concluída. Próxima: ${next.stage} em ${formatDate(next.dueDate)}.` : "Última revisão feita: julgado dominado! 🎉");
}

function initJurisPanel() {
  $("#addJurisBtn")?.addEventListener("click", () => openJurisModal(null));
  $("#jurisForm")?.addEventListener("submit", submitJuris);
  $("#jurisClose")?.addEventListener("click", closeJurisModal);
  $("#jurisCancel")?.addEventListener("click", closeJurisModal);
  $("#jurisDeleteBtn")?.addEventListener("click", () => {
    const task = studiesState.tasks.find((t) => t.id === jurisEditingTaskId);
    if (task && deleteJurisTask(task)) closeJurisModal();
  });
  $("#jurisBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeJurisModal(); });
  $("#jurisCardReveal")?.addEventListener("click", revealJurisCard);
  $("#jurisCardSave")?.addEventListener("click", saveJurisCard);
  $("#jurisCardBack")?.addEventListener("submit", (e) => { e.preventDefault(); saveJurisCard(); });
  $("#jurisCardClose")?.addEventListener("click", closeJurisCard);
  $("#jurisCardEdit")?.addEventListener("click", () => {
    const task = jurisCard && studiesState.tasks.find((t) => t.id === jurisCard.taskId);
    closeJurisCard();
    if (task) openJurisModal(task);
  });
  $("#jurisCardBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeJurisCard(); });
}
