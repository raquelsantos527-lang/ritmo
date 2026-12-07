// ==================== Estudos · Questões e caderno de erros ====================
// Questões resolvidas por assunto (feitas/certas e o que errou). Registrar
// questões marca o item de questões da Solidificação e alimenta o acerto do
// assunto e da matéria. O caderno de erros junta o que foi anotado nas
// questões e nas revisões "mais ou menos" / "fui mal".
let studyQuestionsTaskId = null;

function studyAccuracy(tasks) {
  let total = 0, correct = 0;
  tasks.forEach((t) => (t.questions || []).forEach((q) => { total += q.total; correct += q.correct; }));
  return { total, correct, pct: total ? Math.round((correct / total) * 100) : null };
}
function studyAccuracyClass(pct) {
  return pct == null ? "" : pct >= 80 ? "good" : pct >= 65 ? "mid" : "low";
}
// Acerto da matéria inteira (todas as questões dos assuntos dela). Só vale com
// questões suficientes: matéria fraca (< 65%) revisa mais cedo e ganha foco no
// Cronograma; matéria forte (>= 85%) espaça mais as revisões.
const SUBJECT_ACC_MIN = 10;
const SUBJECT_ACC_WEAK = 65;
const SUBJECT_ACC_STRONG = 85;
function studySubjectLevel(name) {
  const key = normalizeSearchText(name || "");
  const acc = studyAccuracy(studiesState.tasks.filter((t) => normalizeSearchText(studiesSubjectName(t.subject)) === key));
  const level = acc.total < SUBJECT_ACC_MIN ? "" : acc.pct < SUBJECT_ACC_WEAK ? "weak" : acc.pct >= SUBJECT_ACC_STRONG ? "strong" : "mid";
  return { level, pct: acc.pct, total: acc.total };
}
// Matérias fracas, da pior para a melhor.
function studyWeakSubjects() {
  const names = [...new Set(studiesState.tasks.map((t) => studiesSubjectName(t.subject)).filter(Boolean))];
  return names.map((name) => ({ name, ...studySubjectLevel(name) })).filter((s) => s.level === "weak").sort((a, b) => a.pct - b.pct);
}
function studySubjectHint(name) {
  const s = studySubjectLevel(name);
  if (s.level === "weak") return `${name}: ${s.pct}% de acerto em ${s.total} questões. Matéria fraca: as revisões vêm mais cedo.`;
  if (s.level === "strong") return `${name}: ${s.pct}% de acerto em ${s.total} questões. Matéria forte: as revisões vão mais espaçadas.`;
  return "";
}

function studyAccuracyChip(task) {
  const acc = studyAccuracy([task]);
  if (!acc.total) return "";
  return `<span class="study-acc-chip ${studyAccuracyClass(acc.pct)}" title="${acc.correct} de ${acc.total} questões certas">🎯 ${acc.pct}% · ${acc.total}q</span>`;
}

function openStudyQuestionsModal(task) {
  const backdrop = $("#studyQuestionsBackdrop");
  if (!backdrop) return;
  studyQuestionsTaskId = task.id;
  $("#studyQuestionsTitle").textContent = task.title;
  $("#studyQTotal").value = "";
  $("#studyQCorrect").value = "";
  $("#studyQNote").value = "";
  const acc = studyAccuracy([task]);
  const last = (task.questions || []).slice(-3).reverse().map((q) => `${formatDate(q.date)}: ${q.correct}/${q.total}`);
  $("#studyQHistory").textContent = acc.total ? `Até agora: ${acc.correct} de ${acc.total} (${acc.pct}%). Últimas: ${last.join(" · ")}` : "Primeiro registro deste assunto.";
  backdrop.classList.remove("hidden");
  setTimeout(() => $("#studyQTotal")?.focus(), 30);
}
function closeStudyQuestionsModal() {
  $("#studyQuestionsBackdrop")?.classList.add("hidden");
  studyQuestionsTaskId = null;
}
function submitStudyQuestions(event) {
  event.preventDefault();
  const task = studiesState.tasks.find((t) => t.id === studyQuestionsTaskId);
  if (!task) return closeStudyQuestionsModal();
  const total = Math.round(Number($("#studyQTotal").value) || 0);
  const correct = Math.round(Number($("#studyQCorrect").value) || 0);
  if (total <= 0 || correct < 0 || correct > total) { showToast("Confira os números: as certas não podem passar das feitas."); return; }
  task.questions = [...(task.questions || []), { date: today(), total, correct, note: $("#studyQNote").value.trim().slice(0, 400) }];
  // O item de questões da Solidificação fica feito.
  const item = task.stages.solidificacao.find((i) => !i.done && /quest/i.test(i.text)) || null;
  if (item) item.done = true;
  closeStudyQuestionsModal();
  showToast(`${total} ${total === 1 ? "questão" : "questões"}, ${Math.round((correct / total) * 100)}% de acerto.`);
  if (item) onStudyStageItemChanged(task);
  else { saveStudies(); studyRerender(); }
}

// Caderno de erros de uma matéria (ou de todas, sem nome): mais recentes primeiro.
function studyErrorNotes(subjectName) {
  const key = subjectName ? normalizeSearchText(subjectName) : "";
  const out = [];
  studiesState.tasks.forEach((t) => {
    if (key && normalizeSearchText(studiesSubjectName(t.subject)) !== key) return;
    (t.questions || []).forEach((q) => {
      if (q.note) out.push({ date: q.date, title: t.title, subject: studiesSubjectName(t.subject), tag: `questões ${q.correct}/${q.total}`, note: q.note });
    });
    (t.errors || []).forEach((e) => out.push({ date: e.date, title: t.title, subject: studiesSubjectName(t.subject), tag: e.tag, note: e.note }));
  });
  studiesState.reviewTopics.forEach((topic) => {
    if (key && normalizeSearchText(topic.subject) !== key) return;
    topic.reviews.forEach((r) => {
      if (r.done && r.notes && (r.grade === "medio" || r.grade === "mal")) {
        out.push({ date: String(r.completedAt || "").slice(0, 10) || topic.studyDate, title: topic.title, subject: topic.subject, tag: `${r.stage} · ${r.grade === "mal" ? "fui mal" : "mais ou menos"}`, note: r.notes });
      }
    });
  });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
function studyErrorNotesHtml(notes, limit) {
  if (!notes.length) return `<p class="study-errors-empty">Nada anotado ainda. O que você escrever em "O que você errou?" nas questões, nas revisões "mais ou menos" ou "fui mal" e nos julgados que não lembrou aparece aqui.</p>`;
  return `<ul class="study-errors">${notes.slice(0, limit || notes.length).map((n) => `
    <li><div class="study-errors-head"><b>${escapeHtml(n.title)}</b><span>${escapeHtml(n.tag)} · ${escapeHtml(formatDate(n.date))}</span></div><p>${escapeHtml(n.note)}</p></li>`).join("")}</ul>`;
}

function initStudyQuestions() {
  $("#studyQuestionsForm")?.addEventListener("submit", submitStudyQuestions);
  $("#studyQuestionsClose")?.addEventListener("click", closeStudyQuestionsModal);
  $("#studyQuestionsCancel")?.addEventListener("click", closeStudyQuestionsModal);
  $("#studyQuestionsBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeStudyQuestionsModal(); });
}
