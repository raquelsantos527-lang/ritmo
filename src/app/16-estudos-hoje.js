// ==================== Estudos · Hoje ====================
// Primeira aba dos Estudos: o que fazer agora, no método de sempre (etapas e
// revisões). Mostra a contagem das provas, a fila de revisões, os assuntos em
// andamento com o próximo item, os próximos temas da prova mais próxima e a
// reta final (temas fracos perto da prova). Revisão de julgado abre o cartão.
// No rodapé: horário do aviso das revisões e "Recomeçar Estudos do zero".
const STUDY_FINAL_STRETCH_DAYS = 21;

function studyUpcomingExams() {
  const now = today();
  return studyLibState.exams
    .filter((e) => e.status === "agendada" && e.date && e.date >= now)
    .sort((a, b) => a.date.localeCompare(b.date));
}
function studyExamEdital(exam) {
  return exam && exam.editalId ? studiesState.editalHistory.find((h) => h.id === exam.editalId) || null : null;
}
function studyExamLabel(exam) {
  const edital = studyExamEdital(exam);
  return (edital && edital.short) || exam.name;
}
function studyTaskByTitle(title) {
  const key = normalizeSearchText(title);
  return studiesState.tasks.find((t) => normalizeSearchText(t.title) === key) || null;
}
function studyTopicByTitle(title) {
  const key = normalizeSearchText(title);
  return studiesState.reviewTopics.find((t) => normalizeSearchText(t.title) === key) || null;
}
function studyTaskStarted(task) {
  return task.done || (task.questions || []).length > 0 || STUDY_STAGE_KEYS.some((k) => (task.stages[k] || []).some((i) => i.done));
}
function studyNextItem(task) {
  for (const k of STUDY_STAGE_KEYS) {
    const idx = (task.stages[k] || []).findIndex((i) => !i.done);
    if (idx >= 0) return { stage: k, idx, item: task.stages[k][idx] };
  }
  return null;
}

// Tema do edital: em que pé está (não começado, em andamento, em revisão...).
function studyEditalTopicState(topic) {
  const task = studyTaskByTitle(topic.aka || topic.title);
  const review = (task && studyTaskReviewTopic(task)) || studyTopicByTitle(topic.aka || topic.title);
  const trail = task || review ? studyTrail(task, review) : null;
  return { task, review, trail, started: Boolean((task && studyTaskStarted(task)) || review) };
}

function studyWeakness(state) {
  const graded = state.review ? state.review.reviews.filter((r) => r.done && r.grade) : [];
  const lastGrade = graded.length ? graded[graded.length - 1].grade : "";
  const acc = state.task ? studyAccuracy([state.task]) : { total: 0, pct: null };
  const reasons = [];
  if (lastGrade === "mal") reasons.push("última revisão: fui mal");
  else if (lastGrade === "medio") reasons.push("última revisão: mais ou menos");
  if (acc.total >= 5 && acc.pct < 70) reasons.push(`${acc.pct}% de acerto`);
  return reasons;
}

function renderStudiesToday() {
  const panel = $("#studiesPanelToday");
  if (!panel) return;
  const now = today();
  const exams = studyUpcomingExams();
  const nextExam = exams.find((e) => studyExamEdital(e)) || null;
  const edital = studyExamEdital(nextExam);
  const dateLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());

  const examsHtml = exams.length ? `<div class="hj-exams">${exams.slice(0, 4).map((e) => {
    const days = daysUntil(e.date);
    const final = days <= STUDY_FINAL_STRETCH_DAYS;
    return `<div class="hj-exam${final ? " final" : ""}"><b>${days === 0 ? "Hoje" : days === 1 ? "Amanhã" : days + " dias"}</b><span>${escapeHtml(studyExamLabel(e))}</span><small>${escapeHtml(formatDate(e.date))}${final ? " · reta final" : ""}</small></div>`;
  }).join("")}</div>` : "";

  // 1. Revisões
  const reviews = reviewEntries((r) => !r.done && r.dueDate <= now);
  const reviewsHtml = reviews.length
    ? `<ul class="hj-list">${reviews.slice(0, 12).map(({ topic, review, stageIndex }) => {
        const owner = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
        const juris = owner && owner.kind === "juris";
        return `
        <li class="${review.dueDate < now ? "late" : ""}${juris ? " is-juris" : ""}">
          <div><b>${juris ? "⚖️ " : ""}${escapeHtml(topic.title)}</b><small>${escapeHtml(topic.subject)} · ${escapeHtml(review.stage)} · ${review.dueDate < now ? "atrasada desde " + escapeHtml(formatDate(review.dueDate)) : "hoje"}</small></div>
          <button type="button" class="hj-btn primary" data-hj-review="${escapeHtml(topic.id)}|${stageIndex}">${juris ? "Abrir cartão" : "Revisar"}</button>
        </li>`;
      }).join("")}</ul>${reviews.length > 12 ? `<p class="hj-more">e mais ${reviews.length - 12}. Filtre "Revisão atrasada" em Atividades para ver todas.</p>` : ""}`
    : `<p class="hj-empty">Nenhuma revisão para hoje. 🎉</p>`;

  // 2. Continuar
  const doing = studiesState.tasks
    .filter((t) => !t.done && studyNextItem(t) && (studyTaskStarted(t) || (t.date && t.date <= now)))
    .sort((a, b) => Number(studyTaskStarted(b)) - Number(studyTaskStarted(a)) || (a.date || "9999").localeCompare(b.date || "9999"));
  const tagIndex = editalTagIndex();
  const doingHtml = doing.length
    ? `<ul class="hj-list">${doing.slice(0, 6).map((t) => {
        const next = studyNextItem(t);
        return `<li>
          <div>
            <b>${escapeHtml(t.title)}</b>
            <small>${escapeHtml(studiesSubjectName(t.subject) || "Sem matéria")} · ${escapeHtml(studyStageTitle(next.stage))}</small>
            <label class="hj-next"><input type="checkbox" data-hj-item="${escapeHtml(t.id)}|${next.stage}|${next.idx}" /> <span>${escapeHtml(next.item.text)}</span></label>
            <div class="hj-tags">${editalTagsHtml(tagIndex, t.title)}${studyAccuracyChip(t)}</div>
          </div>
          <div class="hj-actions">
            ${next.stage === "solidificacao" ? `<button type="button" class="hj-btn" data-hj-questions="${escapeHtml(t.id)}">＋ Questões</button>` : ""}
            <button type="button" class="hj-btn" data-hj-open="${escapeHtml(t.id)}">Abrir</button>
          </div>
        </li>`;
      }).join("")}</ul>${doing.length > 6 ? `<p class="hj-more">e mais ${doing.length - 6} em Atividades.</p>` : ""}`
    : `<p class="hj-empty">Nada em andamento. Escolha um dos próximos temas abaixo ou crie um assunto ou julgado em Atividades.</p>`;

  // 3. Próximos temas e 4. Reta final (prova mais próxima com edital)
  let nextHtml = "", finalHtml = "";
  if (edital) {
    const states = edital.topics.map((topic, index) => ({ topic, index, ...studyEditalTopicState(topic) }));
    const high = states.filter((s) => s.topic.priority === "alta");
    const highDone = high.filter((s) => s.started).length;
    const pending = states.filter((s) => !s.started && s.topic.priority !== "baixa")
      .sort((a, b) => STUDY_PLAN_PRIORITY[a.topic.priority] - STUDY_PLAN_PRIORITY[b.topic.priority] || a.index - b.index);
    const pct = high.length ? Math.round((highDone / high.length) * 100) : 0;
    nextHtml = `
      <section class="hj-card">
        <div class="hj-card-head"><h3>Próximos temas · ${escapeHtml(studyExamLabel(nextExam))}</h3><span>${highDone} de ${high.length} temas 🔥 já começados</span></div>
        <div class="hj-progress" aria-hidden="true"><i style="width:${pct}%"></i></div>
        ${pending.length ? `<ul class="hj-list">${pending.slice(0, 5).map((s) => `
          <li>
            <div><b>${escapeHtml(s.topic.title)}</b><small>${escapeHtml(s.topic.subject)} · prioridade ${escapeHtml(editalPriorityLabel(s.topic.priority).toLowerCase())}${s.topic.reason ? " · " + escapeHtml(s.topic.reason) : ""}</small></div>
            <button type="button" class="hj-btn primary" data-hj-start="${escapeHtml(edital.id)}|${s.index}">${s.task ? "Estudar hoje" : "＋ Começar"}</button>
          </li>`).join("")}</ul>${pending.length > 5 ? `<p class="hj-more">faltam ${pending.length} temas de prioridade alta e média.</p>` : ""}`
          : `<p class="hj-empty">Todos os temas de prioridade alta e média já começaram. 👏</p>`}
      </section>`;

    if (daysUntil(nextExam.date) <= STUDY_FINAL_STRETCH_DAYS) {
      const weak = states.filter((s) => s.started).map((s) => ({ ...s, reasons: studyWeakness(s) })).filter((s) => s.reasons.length);
      const notStartedHigh = high.length - highDone;
      finalHtml = `
        <section class="hj-card final">
          <div class="hj-card-head"><h3>Reta final · ${escapeHtml(studyExamLabel(nextExam))} em ${daysUntil(nextExam.date)} dias</h3><span>Reforce o que está fraco antes da prova</span></div>
          ${weak.length ? `<ul class="hj-list">${weak.slice(0, 6).map((s) => {
            const nextReview = s.review ? s.review.reviews.findIndex((r) => !r.done) : -1;
            const action = nextReview >= 0 && s.review.reviews[nextReview].dueDate > now
              ? `<button type="button" class="hj-btn" data-hj-antecipar="${escapeHtml(s.review.id)}">Antecipar revisão</button>`
              : s.task ? `<button type="button" class="hj-btn" data-hj-questions="${escapeHtml(s.task.id)}">＋ Questões</button>` : "";
            return `<li><div><b>${escapeHtml(s.topic.title)}</b><small>${escapeHtml(s.reasons.join(" · "))}</small></div>${action}</li>`;
          }).join("")}</ul>` : `<p class="hj-empty">Nenhum tema fraco registrado. Registre questões e diga "como foi" nas revisões para o app apontar o que reforçar.</p>`}
          ${notStartedHigh ? `<p class="hj-more">${notStartedHigh} ${notStartedHigh === 1 ? "tema 🔥 ainda não começou" : "temas 🔥 ainda não começaram"}: comece pelos de prioridade alta em "Próximos temas".</p>` : ""}
        </section>`;
    }
  } else if (!exams.length) {
    nextHtml = `
      <section class="hj-card">
        <div class="hj-card-head"><h3>Prova à vista?</h3><span>Os temas do edital viram assuntos com as 3 etapas</span></div>
        <p class="hj-empty">Adicione um edital pronto (Transpetro, ANPD) ou analise o seu em Provas › Editais.</p>
        <button type="button" class="hj-btn primary" data-hj-tab="edital">Abrir editais</button>
      </section>`;
  }

  // Rodapé: aviso das revisões e recomeço.
  const reminder = studiesState.reviewReminderTime;
  const footerHtml = `
    <div class="hj-footer">
      <label class="hj-reminder">🔔 Avisar as revisões do dia às
        <input type="time" id="reviewReminderTime" value="${escapeHtml(reminder)}" />
        ${reminder ? `<button type="button" class="hj-btn" data-hj-reminder-off>Desligar</button>` : ""}
        <small>${!reminder ? "Aviso desligado." : isPushEnabledHere() ? "Chega por notificação nos dias com revisão, mesmo com o app fechado." : "Para receber com o app fechado, ative \"Lembretes no aparelho\" no menu."}</small>
      </label>
      <button type="button" class="hj-reset" data-hj-reset>Recomeçar Estudos do zero…</button>
    </div>`;

  panel.innerHTML = `
    <div class="studies-top">
      <div class="studies-brand">
        <span class="studies-r lg">r</span>
        <div>
          <h2>Hoje nos estudos</h2>
          <p>${escapeHtml(dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1))} · revisões primeiro, depois continue a trilha.</p>
        </div>
      </div>
    </div>
    ${examsHtml}
    ${scheduleTodayCardHtml()}
    <div class="hj-grid">
      <section class="hj-card">
        <div class="hj-card-head"><h3>🔁 Revisões</h3><span>${reviews.length ? reviews.length + (reviews.length === 1 ? " para hoje" : " para hoje") : ""}</span></div>
        ${reviewsHtml}
      </section>
      <section class="hj-card">
        <div class="hj-card-head"><h3>▶ Continuar</h3><span>O próximo item de cada assunto</span></div>
        ${doingHtml}
      </section>
      ${finalHtml}
      ${nextHtml}
    </div>
    ${footerHtml}`;
}

// Apaga tudo de Estudos depois de confirmar duas vezes (a segunda pede para
// digitar RECOMEÇAR, porque não dá para desfazer pelo app).
function confirmResetStudies() {
  const total = studiesState.tasks.length + studyLibState.exams.length + studiesState.notes.length + studiesState.editalHistory.length;
  if (!confirm(`Apagar tudo de Estudos? Saem ${plural(studiesState.tasks.length, "atividade", "atividades")} (assuntos e julgados, com as revisões), ${plural(studyLibState.exams.length, "prova", "provas")}, editais salvos, planos e ${plural(studiesState.notes.length, "nota", "notas")}. Os editais prontos continuam disponíveis. O backup diário de hoje guarda a versão atual por 30 dias.`)) return;
  if (total && (prompt("Para confirmar, digite RECOMEÇAR") || "").trim().toUpperCase() !== "RECOMEÇAR") { showToast("Nada foi apagado."); return; }
  resetStudies();
  studyRerender();
  showToast("Estudos zerado. Bom recomeço! 📚");
}

// "Começar" um tema do edital: vira assunto (se ainda não for) com data de hoje.
function startEditalTopic(editalId, index) {
  const edital = studiesState.editalHistory.find((h) => h.id === editalId);
  const topic = edital && edital.topics[index];
  if (!topic) return;
  let task = studyTaskByTitle(topic.aka || topic.title);
  if (!task) {
    task = { id: makeId(), title: topic.title, subject: ensureStudySubject(topic.subject), date: today(), done: false, createdAt: Date.now(), planId: "", reviewTopicId: "", notes: "", questions: [], stages: editalTopicStages(topic.title) };
    studiesState.tasks.push(task);
  } else {
    task.date = today();
  }
  topic.added = true;
  if (edital.id === studiesState.editalActiveId) setActiveEdital(edital.id);
  saveStudies();
  renderStudiesToday();
  renderCalendar();
  showToast(`"${topic.title}" está em Continuar, na etapa de Conhecimento.`);
}

function initStudiesToday() {
  const panel = $("#studiesPanelToday");
  if (!panel) return;
  panel.addEventListener("change", (e) => {
    if (e.target.id === "reviewReminderTime") {
      studiesState.reviewReminderTime = e.target.value || "";
      saveStudies();
      renderStudiesToday();
      return showToast(studiesState.reviewReminderTime ? `Aviso das revisões às ${studiesState.reviewReminderTime}` : "Aviso das revisões desligado");
    }
    const cb = e.target.closest("[data-hj-item]");
    if (!cb) return;
    const [taskId, stage, idx] = cb.dataset.hjItem.split("|");
    const task = studiesState.tasks.find((t) => t.id === taskId);
    const item = task && task.stages[stage] && task.stages[stage][Number(idx)];
    if (!item) return;
    item.done = cb.checked;
    onStudyStageItemChanged(task);
  });
  panel.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const d = btn.dataset;
    if (d.hjReview) {
      const [topicId, idx] = d.hjReview.split("|");
      return openCompleteReviewModal(topicId, Number(idx));
    }
    if (d.hjOpen || d.hjQuestions) {
      const task = studiesState.tasks.find((t) => t.id === (d.hjOpen || d.hjQuestions));
      if (!task) return;
      return d.hjOpen ? openStudiesModal(task) : openStudyQuestionsModal(task);
    }
    if (d.hjStart) {
      const [editalId, idx] = d.hjStart.split("|");
      return startEditalTopic(editalId, Number(idx));
    }
    if (d.hjAntecipar) {
      const topic = studiesState.reviewTopics.find((t) => t.id === d.hjAntecipar);
      const next = topic && topic.reviews.find((r) => !r.done);
      if (!next) return;
      next.dueDate = today();
      saveStudies();
      renderStudiesToday();
      renderCalendar();
      return showToast(`${next.stage} de "${topic.title}" antecipada para hoje.`);
    }
    if (d.hjTab) return setStudiesTab(d.hjTab);
    if (d.hjReset !== undefined) return confirmResetStudies();
    if (d.hjReminderOff !== undefined) {
      studiesState.reviewReminderTime = "";
      saveStudies();
      renderStudiesToday();
      return showToast("Aviso das revisões desligado");
    }
  });
}
