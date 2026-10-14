// ==================== Estudos · Provas ====================
let examEditingId = null;

function examScore(e) {
  if (!e.total) return null;
  const net = e.cebraspe ? Math.max(0, e.correct - e.wrong) : e.correct;
  return (net / e.total) * 100;
}
function examBlank(e) { return Math.max(0, e.total - e.correct - e.wrong); }
function daysUntil(iso) {
  const now = new Date();
  return Math.round((dateOfIsoSafe(iso) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
function formatPct(value) { return value == null ? "–" : value.toFixed(1).replace(".", ",") + "%"; }

function examEvolutionChart(done) {
  const points = done.filter((e) => e.date && examScore(e) != null).sort((a, b) => a.date.localeCompare(b.date)).slice(-12);
  if (points.length < 2) return `<p class="exam-muted">O gráfico aparece a partir de duas provas com data e questões registradas.</p>`;
  const W = 600, H = 190, left = 36, right = 12, top = 14, bottom = 30;
  const x = (i) => left + (i * (W - left - right)) / (points.length - 1);
  const y = (v) => top + ((100 - v) * (H - top - bottom)) / 100;
  const grid = [0, 25, 50, 75, 100].map((v) => `<line x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}" class="exam-grid"/><text x="${left - 6}" y="${y(v) + 4}" class="exam-axis" text-anchor="end">${v}%</text>`).join("");
  const line = points.map((e, i) => `${x(i)},${y(examScore(e))}`).join(" ");
  const cutoffs = points.map((e, i) => (e.cutoff ? `<line x1="${x(i) - 7}" x2="${x(i) + 7}" y1="${y(e.cutoff)}" y2="${y(e.cutoff)}" class="exam-cutoff-mark"><title>Nota de corte: ${formatPct(e.cutoff)}</title></line>` : "")).join("");
  const dots = points.map((e, i) => {
    const s = examScore(e);
    const passed = e.cutoff ? s >= e.cutoff : null;
    return `<circle cx="${x(i)}" cy="${y(s)}" r="4.5" class="exam-dot${passed === false ? " below" : ""}"><title>${escapeHtml(e.name)} (${escapeHtml(formatShortDateBR(e.date))}): ${formatPct(s)}</title></circle>`;
  }).join("");
  const labels = points.map((e, i) => (points.length <= 6 || i % 2 === 0 || i === points.length - 1) ? `<text x="${x(i)}" y="${H - 10}" class="exam-axis" text-anchor="middle">${escapeHtml(formatShortDateBR(e.date).slice(0, 5))}</text>` : "").join("");
  return `<svg class="exam-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução do aproveitamento nas últimas provas">${grid}<polyline points="${line}" class="exam-line"/>${cutoffs}${dots}${labels}</svg>
    <p class="exam-legend"><span class="exam-legend-dot"></span> aproveitamento <span class="exam-legend-cut"></span> nota de corte (quando informada)</p>`;
}
function formatShortDateBR(iso) {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }).format(dateOfIsoSafe(iso));
}

// ---- Limpar as tarefas de uma prova que já passou ----
// Tarefas da prova: escolhidas nela, do plano dela ou do edital dela. Assunto
// que também cai em outra prova ainda por vir fica.
function examPassed(exam) {
  return exam.status === "realizada" || Boolean(exam.date && daysUntil(exam.date) < 0);
}
function examLinkedTasks(exam) {
  const exams = studyGroupExams();
  const upcoming = new Set(exams.filter((e) => e.id !== exam.id && !examPassed(e)).map((e) => e.id));
  const planIds = new Set((studiesState.studyPlans || []).filter((p) => p.examId === exam.id).map((p) => p.id));
  return studiesState.tasks.filter((t) => {
    const ids = studyTaskExamIds(t, exams);
    const linked = t.examId === exam.id || (t.planId && planIds.has(t.planId)) || (t.examId !== "none" && ids.includes(exam.id));
    return linked && !ids.some((id) => upcoming.has(id));
  });
}
function examTasksCleanupHtml(exam) {
  if (!examPassed(exam)) return "";
  const count = examLinkedTasks(exam).length;
  return count ? `<button type="button" class="exam-link" data-exam="clear-tasks">Excluir tarefas desta prova (${count})</button>` : "";
}
function clearExamTasks(exam) {
  const tasks = examLinkedTasks(exam);
  if (!tasks.length) return false;
  const done = tasks.filter((t) => t.done).length;
  const detail = done ? ` (${done} ${done === 1 ? "concluída" : "concluídas"})` : "";
  if (!confirm(`Excluir ${plural(tasks.length, "tarefa de estudo", "tarefas de estudo")}${detail} de "${exam.name}"? As revisões agendadas e o resultado da prova continuam. Não dá para desfazer.`)) return false;
  const ids = new Set(tasks.map((t) => t.id));
  studiesState.tasks = studiesState.tasks.filter((t) => !ids.has(t.id));
  studiesState.studyPlans = (studiesState.studyPlans || []).filter((p) => p.examId !== exam.id);
  saveStudies();
  renderExamsPanel();
  renderCalendar();
  showToast(tasks.length === 1 ? "1 tarefa excluída" : `${tasks.length} tarefas excluídas`);
  return true;
}

// Atividades ligadas à prova, por fase da trilha.
function examProgressHtml(exam) {
  const rows = studiesState.tasks.filter((t) => studyTaskExamIds(t).includes(exam.id)).map((t) => {
    const trail = studyTrail(t, studyTaskReviewTopic(t));
    return studyActivityPhase(t, trail);
  });
  if (!rows.length) return "";
  const count = (p) => rows.filter((x) => x === p).length;
  const parts = [[count("start"), "a começar"], [count("stage"), "em etapas"], [count("review") + count("late"), "em revisão"], [count("mastered"), "concluídas"]].filter(([n]) => n);
  const late = count("late");
  return `<div class="exam-activities">
      <span>📚 ${plural(rows.length, "atividade", "atividades")}: ${parts.map(([n, l]) => `${n} ${l}`).join(" · ")}${late ? ` · <b class="late">${plural(late, "revisão atrasada", "revisões atrasadas")}</b>` : ""}</span>
      <button type="button" class="exam-link" data-exam="activities">Ver atividades</button>
    </div>`;
}

function examDeleteButtonHtml(label) {
  return `<button type="button" class="study-delete-button" data-exam="delete" aria-label="${label}" title="Excluir"><svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
}

function renderExamsPanel() {
  const panel = $("#examsArea");
  if (!panel) return;
  const exams = studyLibState.exams;
  const upcoming = exams.filter((e) => e.status === "agendada").sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
  const done = exams.filter((e) => e.status === "realizada").sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.createdAt - a.createdAt);
  const scored = done.filter((e) => examScore(e) != null);
  const lastFive = [...scored].sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, 5);
  const avgLast = lastFive.length ? lastFive.reduce((n, e) => n + examScore(e), 0) / lastFive.length : null;
  const best = scored.length ? Math.max(...scored.map(examScore)) : null;
  const questions = done.reduce((n, e) => n + e.total, 0);

  const bySubject = {};
  done.forEach((e) => e.subjects.forEach((s) => {
    const key = normalizeSearchText(s.name);
    bySubject[key] = bySubject[key] || { name: s.name, total: 0, correct: 0 };
    bySubject[key].total += s.total;
    bySubject[key].correct += s.correct;
  }));
  const subjectRows = Object.values(bySubject).map((s) => ({ ...s, pct: (s.correct / s.total) * 100 })).sort((a, b) => a.pct - b.pct);
  const editalName = (id) => { const ed = studiesState.editalHistory.find((h) => h.id === id); return ed ? editalDisplayName(ed) : ""; };

  panel.innerHTML = `
    <div class="studies-top">
      <div class="studies-brand">
        <span class="studies-r lg">✎</span>
        <div>
          <h2>Provas</h2>
          <p>Agende as provas, ligue o edital, monte o plano até a data e registre simulados para ver onde estão os pontos fracos.</p>
        </div>
      </div>
      <div class="studies-top-actions">
        <button type="button" class="new-month-btn secondary" data-exam="new-scheduled">＋ Agendar prova</button>
        <button type="button" class="new-month-btn" data-exam="new-result">＋ Resultado</button>
      </div>
    </div>

    ${upcoming.length ? `
      <section class="exam-section">
        <h3 class="exam-section-title">Próximas provas</h3>
        <div class="exam-upcoming">${upcoming.map((e) => {
          const d = e.date ? daysUntil(e.date) : null;
          const when = d === null ? "Sem data" : d > 1 ? `Faltam ${d} dias` : d === 1 ? "É amanhã" : d === 0 ? "É hoje" : `Foi há ${-d} ${d === -1 ? "dia" : "dias"}`;
          return `
          <article class="exam-upcoming-card${d !== null && d < 0 ? " past" : d !== null && d <= 7 ? " soon" : ""}" data-exam-id="${escapeHtml(e.id)}">
            <div class="exam-countdown"><b>${d !== null && d >= 0 ? d : "–"}</b><span>${d === null || d < 0 ? "" : d === 1 ? "dia" : "dias"}</span></div>
            <div class="exam-upcoming-body">
              <strong>${escapeHtml(e.name)}</strong>
              <small>${[e.board, e.date ? formatShortDateBR(e.date) + (e.time ? " às " + e.time : "") : "", e.place].filter(Boolean).map(escapeHtml).join(" · ")}</small>
              <span class="exam-when">${when}${e.editalId && editalName(e.editalId) ? ` · edital: <button type="button" class="exam-link" data-exam="open-edital">${escapeHtml(editalName(e.editalId))}</button>` : ""}</span>
              ${studyPlanExamHtml(e)}
              ${examProgressHtml(e)}
            </div>
            <div class="exam-upcoming-actions">
              ${d !== null && d <= 0 ? `<button type="button" class="secondary-button" data-exam="register">Registrar resultado</button>` : ""}
              ${d !== null && d < 0 ? examTasksCleanupHtml(e) : ""}
              <button type="button" class="exam-link" data-exam="edit">Editar</button>
              ${examDeleteButtonHtml("Excluir prova")}
            </div>
          </article>`;
        }).join("")}</div>
      </section>` : ""}

    <div class="stats-grid exam-stats">
      <div class="stat-card"><span class="stat-label">Provas e simulados</span><b>${done.length}</b><span class="stat-sub">${questions} questões resolvidas</span></div>
      <div class="stat-card"><span class="stat-label">Média das últimas 5</span><b>${formatPct(avgLast)}</b><span class="stat-sub">aproveitamento</span></div>
      <div class="stat-card"><span class="stat-label">Melhor resultado</span><b>${formatPct(best)}</b><span class="stat-sub">até agora</span></div>
      <div class="stat-card"><span class="stat-label">Agendadas</span><b>${upcoming.filter((e) => !e.date || daysUntil(e.date) >= 0).length}</b><span class="stat-sub">${upcoming.length && upcoming[0].date && daysUntil(upcoming[0].date) >= 0 ? `próxima em ${daysUntil(upcoming[0].date)} dias` : "nenhuma próxima"}</span></div>
    </div>

    ${done.length ? `
      <div class="exam-grid-2">
        <section class="exam-card">
          <h3 class="exam-section-title">Evolução</h3>
          ${examEvolutionChart(done)}
        </section>
        <section class="exam-card">
          <h3 class="exam-section-title">Matérias com menor aproveitamento</h3>
          ${subjectRows.length ? `<ul class="exam-subjects">${subjectRows.slice(0, 8).map((s) => `
            <li>
              <span class="exam-subject-name">${escapeHtml(s.name)}</span>
              <div class="exam-subject-bar ${s.pct < 50 ? "low" : s.pct < 70 ? "mid" : "high"}"><span style="width:${Math.max(2, s.pct)}%"></span></div>
              <span class="exam-subject-pct">${formatPct(s.pct)} <small>${s.correct}/${s.total}</small></span>
            </li>`).join("")}</ul>`
            : `<p class="exam-muted">Informe o desempenho por matéria ao registrar um resultado para ver aqui onde focar.</p>`}
        </section>
      </div>

      <section class="exam-section">
        <h3 class="exam-section-title">Resultados</h3>
        <div class="exam-results">${done.map((e) => {
          const s = examScore(e);
          const passed = e.cutoff && s != null ? s >= e.cutoff : null;
          return `
          <article class="exam-result" data-exam-id="${escapeHtml(e.id)}">
            <div class="exam-result-score ${passed === true ? "pass" : passed === false ? "fail" : ""}">
              <b>${formatPct(s)}</b>
              <small>${e.cutoff ? `corte ${formatPct(e.cutoff)}` : e.cebraspe ? "líquido" : "acertos"}</small>
            </div>
            <div class="exam-result-body">
              <strong>${escapeHtml(e.name)}</strong>
              <small>${[e.kind, e.board, e.date ? formatShortDateBR(e.date) : ""].filter(Boolean).map(escapeHtml).join(" · ")}</small>
              ${e.total ? `<span class="exam-result-counts">✓ ${e.correct} · ✗ ${e.wrong} · em branco ${examBlank(e)} de ${e.total}${e.cebraspe ? ` · nota líquida ${Math.max(0, e.correct - e.wrong)}` : ""}${e.minutes ? ` · ${formatMinutes(e.minutes)}` : ""}</span>` : ""}
              ${passed !== null ? `<span class="exam-verdict ${passed ? "pass" : "fail"}">${passed ? "Acima da nota de corte" : `Faltaram ${formatPct(e.cutoff - s)} para o corte`}</span>` : ""}
              ${e.notes ? `<p class="exam-notes">${escapeHtml(e.notes)}</p>` : ""}
            </div>
            <div class="exam-result-actions">
              ${examTasksCleanupHtml(e)}
              <button type="button" class="exam-link" data-exam="edit">Editar</button>
              ${examDeleteButtonHtml("Excluir resultado")}
            </div>
          </article>`;
        }).join("")}</div>
      </section>`
      : `<div class="empty-state"><span>✎</span><h3>Nenhum resultado registrado</h3><p>Registre provas anteriores, simulados ou listas de questões para acompanhar sua evolução.</p></div>`}`;
}

function examSubjectRow(s = {}) {
  return `<div class="exam-subject-row">
    <input type="text" class="exam-sub-name" list="examSubjectOptions" placeholder="Matéria" value="${escapeHtml(s.name || "")}" aria-label="Matéria" />
    <input type="number" class="exam-sub-total" min="0" placeholder="Questões" value="${s.total || ""}" aria-label="Questões" />
    <input type="number" class="exam-sub-correct" min="0" placeholder="Acertos" value="${s.total ? s.correct : ""}" aria-label="Acertos" />
    <button type="button" class="study-stage-remove" data-exam-form="remove-subject" aria-label="Remover matéria">×</button>
  </div>`;
}
function syncExamFormMode() {
  const f = $("#examForm");
  if (!f) return;
  const status = f.elements.namedItem("status").value;
  $("#examResultFields").classList.toggle("hidden", status !== "realizada");
  $("#examScheduleFields").classList.toggle("hidden", status !== "agendada");
  const total = Number(f.elements.namedItem("total").value) || 0;
  const correct = Number(f.elements.namedItem("correct").value) || 0;
  const wrong = Number(f.elements.namedItem("wrong").value) || 0;
  const cebraspe = f.elements.namedItem("cebraspe").checked;
  const summary = $("#examFormSummary");
  if (summary) {
    if (!total) summary.textContent = "";
    else if (correct + wrong > total) summary.textContent = "Acertos + erros passam do total de questões.";
    else {
      const net = cebraspe ? Math.max(0, correct - wrong) : correct;
      summary.textContent = `Em branco: ${total - correct - wrong} · aproveitamento ${formatPct((net / total) * 100)}${cebraspe ? ` (nota líquida ${correct - wrong})` : ""}`;
    }
  }
}
function openExamModal(exam, preset = {}) {
  examEditingId = exam ? exam.id : null;
  const f = $("#examForm");
  if (!f) return;
  const e = { status: "realizada", kind: "Simulado", subjects: [], ...(exam || {}), ...preset };
  const field = (name) => f.elements.namedItem(name);
  $("#examModalTitle").textContent = exam ? (preset.status === "realizada" && exam.status === "agendada" ? "Registrar resultado" : "Editar prova") : (e.status === "agendada" ? "Agendar prova" : "Registrar resultado");
  $("#examSubjectOptions").innerHTML = jurisSubjects().map((s) => `<option value="${escapeHtml(s)}"></option>`).join("");
  $("#examEditalSelect").innerHTML = `<option value="">Nenhum</option>` + studiesState.editalHistory.map((h) => `<option value="${escapeHtml(h.id)}">${escapeHtml(editalDisplayName(h))}</option>`).join("");
  field("status").value = e.status;
  field("kind").value = e.kind;
  field("name").value = e.name || "";
  field("board").value = e.board || "";
  field("date").value = e.date || (e.status === "realizada" && !exam ? today() : "");
  field("time").value = e.time || "";
  field("place").value = e.place || "";
  field("editalId").value = e.editalId || "";
  field("total").value = e.total || "";
  field("correct").value = e.total ? e.correct : "";
  field("wrong").value = e.total ? e.wrong : "";
  field("minutes").value = e.minutes || "";
  field("cutoff").value = e.cutoff || "";
  field("cebraspe").checked = Boolean(e.cebraspe || /cebraspe|cespe/i.test(e.board || ""));
  field("notes").value = e.notes || "";
  $("#examSubjectRows").innerHTML = (e.subjects.length ? e.subjects : [{}]).map(examSubjectRow).join("");
  $("#examDeleteBtn").classList.toggle("hidden", !exam);
  syncExamFormMode();
  $("#examBackdrop").classList.remove("hidden");
  setTimeout(() => field("name").focus(), 30);
}
function closeExamModal() {
  $("#examBackdrop")?.classList.add("hidden");
  examEditingId = null;
}
function submitExam(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const value = (name) => String(f.elements.namedItem(name).value || "").trim();
  const data = {
    status: value("status"), kind: value("kind"), name: value("name"), board: value("board"),
    date: value("date"), time: value("time"), place: value("place"), editalId: value("editalId"),
    total: Number(value("total")) || 0, correct: Number(value("correct")) || 0, wrong: Number(value("wrong")) || 0,
    minutes: Number(value("minutes")) || 0, cutoff: Number(value("cutoff").replace(",", ".")) || 0,
    cebraspe: f.elements.namedItem("cebraspe").checked, notes: value("notes"),
    subjects: [...f.querySelectorAll(".exam-subject-row")].map((row) => ({
      name: row.querySelector(".exam-sub-name").value.trim(),
      total: Number(row.querySelector(".exam-sub-total").value) || 0,
      correct: Number(row.querySelector(".exam-sub-correct").value) || 0
    })).filter((s) => s.name && s.total > 0)
  };
  if (!data.name) { alert("Dê um nome à prova ou simulado."); return; }
  if (data.status === "realizada" && data.correct + data.wrong > data.total && data.total) { alert("Acertos + erros não podem passar do total de questões."); return; }
  const bad = data.subjects.find((s) => s.correct > s.total);
  if (bad) { alert(`Em "${bad.name}", os acertos passam do número de questões.`); return; }
  const existing = studyLibState.exams.find((e) => e.id === examEditingId);
  if (existing) Object.assign(existing, data);
  else studyLibState.exams.unshift({ id: makeId(), createdAt: Date.now(), ...data });
  studyLibState = normalizeStudyLib(studyLibState);
  saveStudyLib();
  closeExamModal();
  renderExamsPanel();
  showToast(data.status === "agendada" ? "Prova agendada" : "Resultado registrado");
}
// Excluir a prova também desfaz o plano de estudos dela (as tarefas pendentes
// saem; as concluídas e as revisões ficam) e solta os assuntos ligados a ela.
function deleteExam(id) {
  const exam = studyLibState.exams.find((e) => e.id === id);
  if (!exam) return false;
  const plan = studyPlanFor(exam.id);
  const pending = plan ? studyPlanTasks(plan).filter((t) => !t.done).length : 0;
  const planNote = plan ? ` O plano de estudos dela também sai${pending ? ` (${plural(pending, "tarefa pendente", "tarefas pendentes")})` : ""}; as tarefas concluídas ficam.` : "";
  const track = scheduleTrackOfExam(exam.id);
  const schedNote = track ? " Ela também sai do cronograma." : "";
  if (!confirm(`Excluir "${exam.name}"?${planNote}${schedNote} Não dá para desfazer.`)) return false;
  studyLibState.exams = studyLibState.exams.filter((e) => e.id !== id);
  const linked = studiesState.tasks.some((t) => t.examId === id);
  if (track) removeScheduleTrack(track.planId);
  else if (plan) removeStudyPlan(plan);
  studiesState.tasks.forEach((t) => { if (t.examId === id) t.examId = ""; });
  saveStudyLib();
  if (plan || linked) { saveStudies(); renderCalendar(); }
  renderExamsPanel();
  showToast(exam.status === "agendada" ? "Prova excluída" : "Resultado excluído");
  return true;
}
function initExamsPanel() {
  const panel = $("#examsArea");
  panel?.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const card = btn.closest("[data-exam-id]");
    const exam = card ? studyLibState.exams.find((x) => x.id === card.dataset.examId) : null;
    const action = btn.dataset.exam;
    if (action === "new-scheduled") return openExamModal(null, { status: "agendada", kind: "Prova oficial" });
    if (action === "new-result") return openExamModal(null, { status: "realizada" });
    if (!exam) return;
    if (action === "edit") return openExamModal(exam);
    if (action === "register") return openExamModal(exam, { status: "realizada" });
    if (action === "delete") return deleteExam(exam.id);
    if (action === "clear-tasks") return clearExamTasks(exam);
    if (action && action.startsWith("plan")) return handleStudyPlanExamAction(action, exam);
    if (action === "open-edital") {
      setActiveEdital(exam.editalId);
      saveStudies();
      return setStudiesTab("exams", "edital");
    }
    if (action === "activities") {
      actFilters.exam = exam.id;
      return setStudiesTab("activities");
    }
  });
  const form = $("#examForm");
  form?.addEventListener("submit", submitExam);
  form?.addEventListener("input", syncExamFormMode);
  form?.addEventListener("change", syncExamFormMode);
  form?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-exam-form]");
    if (!btn) return;
    if (btn.dataset.examForm === "add-subject") {
      $("#examSubjectRows").insertAdjacentHTML("beforeend", examSubjectRow());
      $("#examSubjectRows .exam-subject-row:last-child .exam-sub-name")?.focus();
    }
    if (btn.dataset.examForm === "remove-subject") btn.closest(".exam-subject-row")?.remove();
  });
  $("#examClose")?.addEventListener("click", closeExamModal);
  $("#examCancel")?.addEventListener("click", closeExamModal);
  $("#examDeleteBtn")?.addEventListener("click", () => { if (examEditingId && deleteExam(examEditingId)) closeExamModal(); });
  $("#examBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeExamModal(); });
}

// Aviso push 7 dias antes (9h) e na véspera (19h) de cada prova agendada.
function buildExamReminders(now) {
  const items = [];
  studyLibState.exams.forEach((e) => {
    if (e.status !== "agendada" || !e.date) return;
    const day = dateOfIsoSafe(e.date);
    const detail = [e.time ? "às " + e.time : "", e.place].filter(Boolean).join(" · ");
    items.push({ taskId: `exam-${e.id}-7`, title: `📝 Faltam 7 dias: ${e.name}`, body: [e.board, detail].filter(Boolean).join(" · ") || "Hora de apertar as revisões.", fireAt: new Date(day.getFullYear(), day.getMonth(), day.getDate() - 7, 9, 0) });
    items.push({ taskId: `exam-${e.id}-1`, title: `📝 Amanhã: ${e.name}`, body: detail || "Separe documento, caneta e descanse.", fireAt: new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1, 19, 0) });
  });
  return items.filter((r) => r.fireAt.getTime() > now.getTime());
}

