// ==================== Estudos · Biblioteca · Painel e indicadores ====================
// Tudo aqui é CALCULADO na hora a partir da biblioteca, dos blocos e dos
// registros (doc 10). Não existe contador próprio guardado: assim nada pode
// divergir. O Firestore em tempo real (fsWatch) já redesenha a tela quando
// outro aparelho muda algo.

function bibMetrics(iso) {
  const now = iso || today();
  const ws = bibWeekStart(now), we = addDaysIso(ws, 6);
  const logsWeek = bibState.logs.filter((l) => l.date >= ws && l.date <= we);
  const minutesByDisc = new Map();
  logsWeek.forEach((l) => minutesByDisc.set(l.disciplineId, (minutesByDisc.get(l.disciplineId) || 0) + l.minutes));
  const blocksWeek = bibState.blocks.filter((b) => b.date >= ws && b.date <= we);

  // Sequência: dias seguidos com algum registro, contando até hoje (ou até ontem,
  // se hoje ainda não tem registro, para não "zerar" de manhã).
  const days = new Set(bibState.logs.map((l) => l.date));
  let cursor = days.has(now) ? now : addDaysIso(now, -1);
  let streak = 0;
  while (days.has(cursor)) { streak++; cursor = addDaysIso(cursor, -1); }

  const nowTime = new Date().toTimeString().slice(0, 5);
  const pendingToday = bibState.blocks.filter((b) => b.date === now && b.status !== "feito").sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));
  const nextBlock = pendingToday.find((b) => (b.time || "99:99") >= nowTime) || pendingToday[0] || null;

  const matters = bibState.matters.map((m) => {
    const t = bibTopicsOf(m.id);
    const reviewed = t.filter((x) => x.status === "revisado" || x.status === "dominado").length;
    const d = bibDiscipline(m.disciplineId);
    return { matter: m, discipline: d, total: t.length, reviewed, pct: t.length ? Math.round((reviewed / t.length) * 100) : null };
  }).filter((x) => x.total && x.discipline && !x.discipline.archived);

  // Parados: já começados (em estudo ou revisados) e sem mexer há mais tempo.
  const daysSince = (a, b) => Math.round((dateOfIsoSafe(a) - dateOfIsoSafe(b)) / 86400000);
  const stale = bibState.topics.filter((t) => t.status === "em_estudo" || t.status === "revisado").map((t) => {
    const last = [t.lastReview, t.lastStudied].filter(Boolean).sort().pop() || "";
    return { topic: t, last, days: last ? daysSince(now, last) : null };
  }).filter((x) => x.days === null || x.days >= 7).sort((a, b) => (b.days === null ? 1e6 : b.days) - (a.days === null ? 1e6 : a.days)).slice(0, 6);

  return {
    weekStart: ws, weekEnd: we, minutesByDisc, totalMinutes: logsWeek.reduce((n, l) => n + l.minutes, 0),
    planned: blocksWeek.length, done: blocksWeek.filter((b) => b.status === "feito").length,
    streak, nextBlock, matters, stale, dueReviews: bibDueReviews(now).length,
    // Acerto por matéria (último registro com questões de cada tópico), as mais fracas primeiro.
    accuracy: matters.map((x) => ({ ...x, acc: bibMatterAccuracy(x.matter.id) })).filter((x) => x.acc).sort((a, b) => a.acc.pct - b.acc.pct),
    weak: bibWeakTopics()
  };
}

function bibPanelHtml() {
  let html = bibHead("Painel de estudos", "Calculado ao vivo da biblioteca, dos blocos e dos registros.") + bibUndoBar();
  if (!bibState.disciplines.length) return html + bibEmptyLibraryHtml();
  const m = bibMetrics(today());
  const go = (tab, label) => bibBtn("goto", label, `data-tab="${tab}"`);
  // Próximo bloco, com o material para abrir.
  let next = `<p class="bib-muted">Nada pendente para hoje.</p>`;
  if (m.nextBlock) {
    const t = m.nextBlock.topicId && bibTopic(m.nextBlock.topicId);
    const links = t ? t.sources.filter((s) => s.url).slice(0, 3).map((s) => `<a class="hj-btn" href="${bibEsc(s.url)}" target="_blank" rel="noopener noreferrer">${bibEsc(s.provisions || s.name).slice(0, 40)} ↗</a>`).join("") : "";
    next = `<div class="bib-next"><b>${bibEsc(m.nextBlock.time || "")} · ${bibEsc(bibBlockTitle(m.nextBlock))}</b>
      <div class="bib-row">${links}${bibBtn("block-edit", "Abrir bloco", `data-id="${bibEsc(m.nextBlock.id)}"`)}${go("bhoje", "Ir para Hoje")}</div></div>`;
  }
  const maxMin = Math.max(1, ...m.minutesByDisc.values());
  const hours = [...m.minutesByDisc.entries()].sort((a, b) => b[1] - a[1]).map(([id, min]) => {
    const d = bibDiscipline(id);
    return `<li><span>${d ? bibDot(d.color) + bibEsc(d.name) : "Sem disciplina"}</span><span class="an-bar"><i style="width:${(min / maxMin) * 100}%;background:${bibEsc(d ? d.color : "#c58a3a")}"></i></span><small>${bibEsc(formatMinutes(min))}</small></li>`;
  }).join("");
  const pctDone = m.planned ? Math.round((m.done / m.planned) * 100) : 0;
  html += `<div class="hj-grid">
    <section class="hj-card"><div class="hj-card-head"><h3>Próximo bloco</h3></div>${next}</section>
    <section class="hj-card"><div class="hj-card-head"><h3>Semana</h3><span>${bibEsc(bibDayLabel(m.weekStart))} a ${bibEsc(bibDayLabel(m.weekEnd))}</span></div>
      <p class="bib-big"><b>${m.done}</b> de ${m.planned} blocos feitos${m.planned ? ` <small>(${pctDone}%)</small>` : ""}</p>
      <p class="bib-big"><b>${m.streak}</b> ${m.streak === 1 ? "dia seguido" : "dias seguidos"} estudando</p>
      <p class="bib-big"><b>${m.dueReviews}</b> ${m.dueReviews === 1 ? "revisão vencida" : "revisões vencidas"}</p>
      <div class="bib-row">${go("bsemana", "Ver semana")}</div></section></div>
    <section class="hj-card"><div class="hj-card-head"><h3>Horas na semana por disciplina</h3><span>${bibEsc(formatMinutes(m.totalMinutes))} no total</span></div>
      ${hours ? `<ul class="bib-bars">${hours}</ul>` : `<p class="bib-muted">Nenhum registro nesta semana ainda. Conclua um bloco para aparecer aqui.</p>`}
      <div class="bib-row">${go("blog", "Ver registros")}</div></section>
    <section class="hj-card"><div class="hj-card-head"><h3>Acerto por matéria</h3><span>meta ${BIB_TARGET_PCT}%</span></div>
      ${m.accuracy.length ? `<ul class="bib-bars">${m.accuracy.map((x) => `<li class="${x.acc.pct < BIB_TARGET_PCT ? "bib-weak" : ""}"><span>${bibDot(x.discipline.color)}${bibEsc(x.matter.name)}${x.acc.pct < BIB_TARGET_PCT ? ` <em class="bib-weak-tag">abaixo de ${BIB_TARGET_PCT}%</em>` : ""}</span><span class="an-bar"><i style="width:${x.acc.pct}%;background:${x.acc.pct < BIB_TARGET_PCT ? "#c2410c" : bibEsc(x.discipline.color)}"></i></span><small>${x.acc.pct}% · ${x.acc.correct}/${x.acc.questions}</small></li>`).join("")}</ul>
        ${m.weak.length ? `<p class="bib-muted">Mais fracos agora: ${m.weak.slice(0, 3).map((w) => bibEsc(w.topic.name) + " (" + w.acc.pct + "%)").join(", ")}. Eles entram no bloco de revisões da semana.</p>` : ""}`
        : `<p class="bib-muted">Ainda sem questões registradas. Ao concluir um bloco ou uma revisão, anote as questões feitas e os acertos.</p>`}</section>
    <section class="hj-card"><div class="hj-card-head"><h3>Tópicos revisados por matéria</h3></div>
      ${m.matters.length ? `<ul class="bib-bars">${m.matters.map((x) => `<li><span>${bibDot(x.discipline.color)}${bibEsc(x.matter.name)}</span><span class="an-bar"><i style="width:${x.pct || 0}%;background:${bibEsc(x.discipline.color)}"></i></span><small>${x.reviewed}/${x.total}</small></li>`).join("")}</ul>` : `<p class="bib-muted">Sem tópicos na biblioteca.</p>`}</section>
    <section class="hj-card"><div class="hj-card-head"><h3>Parados há mais tempo</h3><span>para revisar</span></div>
      ${m.stale.length ? `<ul class="an-list">${m.stale.map((x) => `<li class="an-item"><div class="an-item-main"><b>${bibEsc(x.topic.name)}</b><small>${x.days === null ? "sem data de estudo" : "parado há " + x.days + " dias"} · ${bibEsc(BIB_TOPIC_STATUS[x.topic.status])}</small></div><div class="an-actions">${bibBtn("topic-open", "Abrir", `data-id="${bibEsc(x.topic.id)}"`)}</div></li>`).join("")}</ul>` : `<p class="bib-muted">Nada parado. Os tópicos em estudo foram mexidos há menos de 7 dias.</p>`}</section>`;
  return html;
}

function onBibPanelClick(d) {
  if (d.bibAct === "goto") setStudiesTab(d.tab);
}

// ---------------- Na tela Hoje ----------------
// Mesma fonte dos Estudos: lê os blocos de hoje direto da biblioteca. Os
// blocos com horário entram no bloco do dia em que o horário cai (ver
// renderRoutineToday); os sem horário e as revisões ficam no quadro de estudo.
function bibStudyRowHtml(b) {
  const t = b.topicId && bibTopic(b.topicId);
  const link = t ? (t.sources.find((s) => s.url) || null) : null;
  const d = bibDiscipline(b.disciplineId);
  return `<li class="bib-rt${b.status === "feito" ? " done" : ""}" data-bib-block="${bibEsc(b.id)}"><span class="bib-rt-tag" style="--bib:${bibEsc(d ? d.color : "#0f8f86")}">✎ Estudo${b.time ? " · " + bibEsc(b.time) : ""}</span><b>${bibEsc(bibBlockTitle(b))}</b>
    ${link && b.status !== "feito" ? `<a class="hj-btn" href="${bibEsc(link.url)}" target="_blank" rel="noopener noreferrer">Material ↗</a>` : ""}
    ${b.status === "feito" ? `<span class="an-check">✓</span>` : `<button type="button" class="hj-btn primary" data-bib-rt="${bibEsc(b.id)}">Concluir</button>`}</li>`;
}
function bibRoutineHtml(list) {
  const blocks = list || bibBlocksOn(today());
  if (!blocks.length) return `<div class="cr-today crt-routine"><div class="day-studies-head"><span aria-hidden="true">🗓</span> <strong>Blocos de hoje</strong></div><p class="rt-empty">Nenhum bloco de estudo hoje.</p></div>`;
  const done = blocks.filter((b) => b.status === "feito").length;
  return `<div class="cr-today crt-routine"><div class="day-studies-head"><span aria-hidden="true">🗓</span> <strong>Blocos de hoje</strong><span class="crt-count">${done} de ${plural(blocks.length, "bloco", "blocos")}</span></div>
    <ol class="crt-list">${blocks.map(bibStudyRowHtml).join("")}</ol></div>`;
}
// Revisões que vencem hoje (ou atrasadas), com o botão "Revisei".
function bibReviewsTodayHtml(iso) {
  const due = bibDueReviews(iso || today());
  if (!due.length) return "";
  return `<div class="cr-today crt-routine"><div class="day-studies-head"><span aria-hidden="true">🔁</span> <strong>Revisões</strong><span class="crt-count">${due.length}</span></div>
    <ol class="crt-list">${due.slice(0, 8).map(({ topic, review }) => `<li class="bib-rt"><b>${bibEsc(topic.name)}</b><small class="bib-muted">${bibEsc(bibReviewLabel(review))}</small>
      <button type="button" class="hj-btn primary" data-bib-review="${bibEsc(topic.id)}" data-review="${bibEsc(review.id)}">Revisei</button></li>`).join("")}</ol></div>`;
}
// Atualiza o cartão do Hoje quando a biblioteca muda (sem redesenhar a tela toda).
function renderBibToday() {
  if (currentView === "today" && typeof render === "function") { try { render(); } catch {} }
  updateStudiesNavCount();
}
document.addEventListener("click", (e) => {
  const review = e.target.closest("[data-bib-review]");
  if (review) { bibReviewDialog(review.dataset.bibReview, review.dataset.review); return; }
  const btn = e.target.closest("[data-bib-rt]");
  if (!btn) return;
  // Abre a janela de conclusão (tempo e tópico já preenchidos, editáveis).
  bibOpenComplete(btn.dataset.bibRt);
});
