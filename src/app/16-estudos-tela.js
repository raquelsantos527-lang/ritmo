// ==================== Estudos · Telas ====================
// Meu dia · Cronograma · Edital · Caderno de erros · Radar · Biblioteca. Aqui só se monta
// HTML e se tratam cliques; as regras ficam em 16-estudos-logica.js. Os
// formulários usam a janela genérica (appOpenDialog).
const EST_TABS = ["dia", "plano", "edital", "erros", "radar", "bib"];
const estOpen = new Set();          // <details> abertos
let estSearchText = "";
let estErrorFilter = "vencidos";    // vencidos | abertos | todos
let estShowArchived = false;
let estDialogExtra = null;          // botão extra da janela aberta
let estTick = null;

const estEsc = (v) => escapeHtml(String(v == null ? "" : v));
const estBtn = (act, label, attrs = "", cls = "") => `<button type="button" class="es-btn ${cls}" data-es="${act}" ${attrs}>${label}</button>`;
const estDate = (iso) => iso.split("-").reverse().join("/");
const estMin = (n) => formatMinutes(n || 0);
const estCard = (title, side, body, cls = "") => `<section class="es-card ${cls}"><div class="es-head"><h3>${title}</h3>${side ? `<span>${side}</span>` : ""}</div>${body}</section>`;
const estBar = (pct, color) => `<span class="es-bar"><i style="width:${Math.min(100, Math.max(0, pct))}%${color ? ";background:" + color : ""}"></i></span>`;
const estDisc = (id) => EDITAL_DISCIPLINE_BY_ID.get(id);
const estCountdown = (days) => (days === 0 ? "é hoje" : days === 1 ? "amanhã" : days > 0 ? `em ${days} dias` : `há ${-days} dias`);

function estMaterialHtml(m, withActions) {
  return `<li class="es-mat">${m.url ? `<a href="${estEsc(m.url)}" target="_blank" rel="noopener noreferrer">${estEsc(m.title)} ↗</a>` : `<span>${estEsc(m.title)}</span>`}
    ${m.note ? `<small>${estEsc(m.note)}</small>` : ""}
    ${withActions ? `<span class="es-row">${estBtn("mat-edit", "✎ Editar", `data-id="${estEsc(m.id)}"`)}${estBtn("mat-archive", m.archived ? "Restaurar" : "Arquivar", `data-id="${estEsc(m.id)}"`)}</span>` : ""}</li>`;
}

const estTip = (d) => (d.contest.id === "anpd" && EST_DATE_TIPS[d.id] ? `<small class="es-tip">${estEsc(EST_DATE_TIPS[d.id])}</small>` : "");
const estDateItem = (d) => `<li><div><b>${estEsc(d.label)}</b><small>${estEsc(d.contest.name)} · ${estDate(d.date)}</small>${estTip(d)}</div><span class="es-pill">${estCountdown(d.days)}</span></li>`;
function estAlertsHtml(iso) {
  const alerts = estAlerts(iso);
  return alerts.length ? estCard("⚠ Atenção às datas", "inscrição como PPP", `<ul class="es-list">${alerts.map(estDateItem).join("")}</ul>`, "es-alert") : "";
}

// ---------------- Meu dia ----------------
function estGreeting() {
  const h = new Date().getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}
function estSuggestionHtml(item) {
  const s = item.subject;
  const d = estDisc(s.disciplineId);
  const p = estProgress(s.id);
  const next = s.subs.find((x) => !p.doneSubs.includes(x.id));
  const materials = estMaterialsOf(s.id);
  const why = item.kind === "revisao" ? `Revisão vencida em ${estDate(item.due)}` : p.status === "andamento" ? "Em andamento" : "Conteúdo novo · maior peso";
  return `<li class="es-sug ${item.kind}" style="--d:${d.color}">
    <small class="es-tag">${why}</small><b>${estEsc(s.name)}</b><small>${estEsc(d.name)}${s.subs.length ? ` · ${s.subs.filter((x) => p.doneSubs.includes(x.id)).length}/${s.subs.length} subassuntos` : ""}</small>
    ${item.kind === "novo" && next ? `<p class="es-next">Próximo: ${estEsc(next.text)}</p>` : ""}
    ${materials.length ? `<ul class="es-mats">${materials.map((m) => estMaterialHtml(m)).join("")}</ul>` : ""}
    <div class="es-row">${estBtn("focus", "▶ Iniciar foco", `data-id="${s.id}" data-kind="${item.kind}"`, "primary")}
      ${item.kind === "revisao" ? estBtn("subject-reviewed", "Já revisei", `data-id="${s.id}"`) : estBtn("subject-open", "Ver no edital", `data-id="${s.id}"`)}
      ${estBtn("mat-new", "+ Material", `data-subject="${s.id}"`)}</div></li>`;
}
function estDayHtml() {
  const iso = today();
  const s = estState.settings;
  const minutes = estMinutesOn(iso);
  const goal = estDayGoal(iso);
  const streak = estStreak(iso);
  const week = estWeekStats(iso);
  const days = estDaysUntil(estState.examDate, iso);
  const focus = estFocusGet();
  const long = estIsLongDay(iso);
  const split = long ? "Dia de bloco longo" : `${estMin(s.newMinutes)} de conteúdo novo (feito ${estMin(estMinutesOn(iso, "novo"))}) · ${estMin(s.reviewMinutes)} de revisão (feito ${estMin(estMinutesOn(iso, "revisao"))})`;

  let html = `<div class="es-hero"><div><h2>${estGreeting()}!</h2>
      <p>${days >= 0 ? `Prova da ANPD ${estCountdown(days)}` : "A data da prova já passou"} · ${estBeforeStart(iso) ? `seu plano começa em ${estDate(estState.startDate)}` : streak ? `🔥 ${plural(streak, "dia seguido", "dias seguidos")}` : "a sequência começa hoje"}</p></div>
    ${estBtn("settings", "⚙ Metas")}</div>`;

  html += estAlertsHtml(iso);
  if (estBeforeStart(iso)) html += estCard("Hoje é sem meta", minutes ? `${estMin(minutes)} adiantados` : "",
    `<p class="es-muted">Seu plano começa em ${estDate(estState.startDate)}. Aproveite o seu dia! 🎂 Se quiser adiantar mais tarde, os assuntos estão logo abaixo.</p>
     <div class="es-row">${focus ? estBtn("focus-resume", "▶ Voltar ao foco", "", "primary") : ""}${estBtn("session-new", "+ Registrar sem cronômetro")}</div>`);
  else html += estCard("Meta de hoje", `${estMin(minutes)} de ${estMin(goal)}`,
    `${estBar(goal ? (minutes / goal) * 100 : 0)}
     <p class="es-muted">${minutes >= s.minMinutes ? "✓ Mínimo do dia cumprido." : `Mínimo do dia: ${estMin(s.minMinutes)}. O que ficar para trás não acumula.`}<br>${split}</p>
     <div class="es-row">${focus ? estBtn("focus-resume", "▶ Voltar ao foco", "", "primary") : ""}${estBtn("session-new", "+ Registrar sem cronômetro")}</div>`);

  html += planTodayCard(iso);
  // Conteúdo novo vem do cronograma; aqui ficam só as revisões vencidas de assuntos.
  const suggestions = estSuggestions(iso).filter((x) => x.kind === "revisao");
  const errors = estDueErrors(iso);
  if (errors.length) {
    html += estCard("Erros para revisar", plural(errors.length, "vencido", "vencidos"),
      `<ul class="es-list">${errors.slice(0, 5).map((e) => `<li><div><b>${estEsc(e.statement || e.rule)}</b><small>${estEsc(estDisc(e.disciplineId).name)} · ${estDate(e.due)}</small></div>${estBtn("error-review", "Revisar", `data-id="${estEsc(e.id)}"`, "primary")}</li>`).join("")}</ul>
       ${errors.length > 5 ? `<div class="es-row">${estBtn("tab", "Ver todos no caderno", `data-tab="erros"`)}</div>` : ""}`);
  }
  if (suggestions.length) html += estCard("Assuntos para revisar", plural(suggestions.length, "assunto", "assuntos"), `<ul class="es-sugs">${suggestions.map(estSuggestionHtml).join("")}</ul>`);

  const diff = week.minutes - week.lastMinutes;
  const stat = (label, value, hint) => `<div class="es-stat"><small>${label}</small><b>${value}</b><small>${hint}</small></div>`;
  html += `<div class="es-stats">
    ${stat("Horas na semana", estMin(week.minutes), `meta ${s.weekHours}h · ${diff >= 0 ? "+" : "−"}${estMin(Math.abs(diff))} vs. anterior`)}
    ${stat("Média por dia", estMin(week.average), "nesta semana")}
    ${stat("Questões resolvidas", week.questions, "nesta semana")}
    ${stat("% de acerto", week.pct === null ? "—" : week.pct + "%", "nesta semana")}</div>`;

  const sessions = estState.sessions.slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 30);
  html += `<details class="es-card" data-es-open="hist"${estOpen.has("hist") ? " open" : ""}><summary><b>Histórico</b></summary>
    ${sessions.length ? `<ul class="es-list">${sessions.map((x) => {
      const subject = EDITAL_SUBJECT_BY_ID.get(x.subjectId);
      return `<li><div><b>${estEsc(subject ? subject.name : x.free || "Estudo avulso")}</b><small>${estDate(x.date)} · ${x.kind === "revisao" ? "revisão" : "conteúdo"} · ${estMin(x.minutes)}${x.questions ? ` · ${x.correct}/${x.questions} questões` : ""}${x.note ? " · " + estEsc(x.note) : ""}</small></div>${estBtn("session-del", "Excluir", `data-id="${estEsc(x.id)}"`)}</li>`;
    }).join("")}</ul>` : `<p class="es-muted">Nenhum estudo registrado ainda.</p>`}</details>`;
  return html;
}

// ---------------- Edital ----------------
function estDonut(stats) {
  const parts = [["revisado", "#6d3a8c"], ["estudado", "#b0447a"], ["andamento", "#e59ac0"], ["nao", "#eadcf0"]];
  let offset = 25;
  const rings = parts.map(([key, color]) => {
    const pct = (stats.count[key] / stats.total) * 100;
    const ring = pct ? `<circle cx="21" cy="21" r="15.9155" fill="none" stroke="${color}" stroke-width="7" stroke-dasharray="${pct} ${100 - pct}" stroke-dashoffset="${offset}"/>` : "";
    offset -= pct;
    return ring;
  }).join("");
  return `<div class="es-donut"><svg viewBox="0 0 42 42" role="img" aria-label="Situação do edital">${rings}<text x="21" y="23.5" text-anchor="middle">${stats.pct}%</text></svg>
    <ul>${parts.slice().reverse().map(([key, color]) => `<li><i style="background:${color}"></i>${EST_STATUS[key]} <b>${stats.count[key]}</b></li>`).join("")}</ul></div>`;
}
function estSubjectHtml(s) {
  const p = estProgress(s.id);
  const open = estOpen.has("s:" + s.id);
  const due = p.reviews.some((r) => !r.done && r.due <= today());
  const next = p.reviews.filter((r) => !r.done).map((r) => r.due).sort()[0];
  const materials = estMaterialsOf(s.id);
  return `<details class="es-subject ${p.status}" id="es-s-${s.id}" data-es-open="s:${s.id}"${open ? " open" : ""}>
    <summary><span>${s.number}. ${estEsc(s.name)}</span><small class="es-pill ${p.status}">${EST_STATUS[p.status]}${due ? " · revisar" : ""}</small></summary>
    <div class="es-subject-body">
      <label class="es-field">Status<select data-es-status="${s.id}">${Object.entries(EST_STATUS).map(([k, v]) => `<option value="${k}"${k === p.status ? " selected" : ""}>${v}</option>`).join("")}</select></label>
      ${next ? `<p class="es-muted">Próxima revisão: ${estDate(next)}</p>` : ""}
      ${s.subs.length ? `<ul class="es-subs">${s.subs.map((x) => `<li><label><input type="checkbox" data-es-sub="${s.id}" value="${x.id}"${p.doneSubs.includes(x.id) ? " checked" : ""}/> <span>${estEsc(x.text)}</span></label></li>`).join("")}</ul>` : ""}
      ${materials.length ? `<ul class="es-mats">${materials.map((m) => estMaterialHtml(m, true)).join("")}</ul>` : ""}
      <div class="es-row">${estBtn("focus", "▶ Iniciar foco", `data-id="${s.id}" data-kind="${due ? "revisao" : "novo"}"`, "primary")}${estBtn("mat-new", "+ Material", `data-subject="${s.id}"`)}${estBtn("error-new", "+ Erro", `data-subject="${s.id}"`)}</div>
    </div></details>`;
}
function estDisciplinesHtml() {
  const hits = estSearchText.trim() ? new Set(estSearch(estSearchText).map((s) => s.id)) : null;
  if (hits && !hits.size) return `<p class="es-muted">Nada encontrado para “${estEsc(estSearchText)}”.</p>`;
  return EDITAL_DISCIPLINES.map((d) => {
    const all = EDITAL_SUBJECTS.filter((s) => s.disciplineId === d.id);
    const shown = hits ? all.filter((s) => hits.has(s.id)) : all;
    if (!shown.length) return "";
    const done = all.filter((s) => ["estudado", "revisado"].includes(estProgress(s.id).status)).length;
    return `<details class="es-card es-discipline" data-es-open="d:${d.id}"${hits || estOpen.has("d:" + d.id) ? " open" : ""}>
      <summary><b>${estEsc(d.name)}</b><small>${done}/${all.length} · ${d.block}</small>${estBar((done / all.length) * 100, d.color)}</summary>
      ${shown.map(estSubjectHtml).join("")}</details>`;
  }).join("");
}
function estEditalHtml() {
  const stats = estEditalStats();
  const days = estDaysUntil(estState.examDate);
  const stat = (label, value) => `<div class="es-stat"><small>${label}</small><b>${value}</b></div>`;
  return `<div class="es-hero"><div><h2>Edital ANPD</h2><p>Edital nº 1/2026 · Cargo 2 (Direito) · Cebraspe</p></div>
      <a class="es-btn" href="${EDITAL_LINK}" target="_blank" rel="noopener noreferrer">Página da banca ↗</a></div>
    ${estCard("Situação", `${days >= 0 ? days : 0} dias para a prova`,
      `<label class="es-field">Data da prova<input type="date" data-es-exam value="${estState.examDate}"/></label>
       <div class="es-stats">${stat("Concluído", stats.pct + "%")}${stat("Assuntos", stats.total)}${stat("Estudados", stats.studied)}${stat("Pendentes", stats.pending)}${stat("Revisados", stats.reviewed)}</div>
       ${estDonut(stats)}`)}
    <input type="search" class="es-search" id="estSearch" placeholder="Buscar assunto no edital…" value="${estEsc(estSearchText)}" autocomplete="off" aria-label="Buscar assunto no edital"/>
    <div id="estDisciplines">${estDisciplinesHtml()}</div>`;
}

// ---------------- Caderno de erros ----------------
function estErrorsHtml() {
  const iso = today();
  const stats = estErrorStats(iso);
  const stat = (label, value) => `<div class="es-stat"><small>${label}</small><b>${value}</b></div>`;
  const list = (estErrorFilter === "vencidos" ? estDueErrors(iso)
    : estErrorFilter === "abertos" ? estState.errors.filter((e) => !estErrorMastered(e)) : estState.errors).slice(0, 150);
  const max = Math.max(1, ...stats.byDiscipline.map((x) => x[1]));
  return `<div class="es-hero"><div><h2>Caderno de erros</h2><p>Cada erro volta em 1, 7 e 30 dias.</p></div>${estBtn("error-new", "+ Registrar erro", "", "primary")}</div>
    <div class="es-stats">${stat("Total", stats.total)}${stat("Pendentes", stats.pending)}${stat("Revisados", stats.reviewed)}${stat("Dominados", stats.mastered)}${stat("Atrasados", stats.late)}</div>
    ${stats.byDiscipline.length ? estCard("Onde você mais erra", "", `<ul class="es-bars">${stats.byDiscipline.slice(0, 5).map(([id, n]) => `<li><span>${estEsc(estDisc(id).name)}</span>${estBar((n / max) * 100, estDisc(id).color)}<b>${n}</b></li>`).join("")}</ul>`) : ""}
    <div class="es-row">${[["vencidos", "Vencidos"], ["abertos", "Em aberto"], ["todos", "Todos"]].map(([k, v]) => estBtn("error-filter", v, `data-filter="${k}" aria-pressed="${k === estErrorFilter}"`)).join("")}</div>
    <section class="es-card">${list.length ? `<ul class="es-list">${list.map((e) => {
      const subject = EDITAL_SUBJECT_BY_ID.get(e.subjectId);
      const when = estErrorMastered(e) ? "dominado" : e.due <= iso ? `vencido em ${estDate(e.due)}` : `volta em ${estDate(e.due)}`;
      return `<li><div><b>${estEsc(e.statement || e.rule)}</b><small>${estEsc(estDisc(e.disciplineId).name)}${subject ? " · " + estEsc(subject.name) : ""} · ${when}</small></div>
        <span class="es-row">${!estErrorMastered(e) && e.due <= iso ? estBtn("error-review", "Revisar", `data-id="${estEsc(e.id)}"`, "primary") : ""}${estBtn("error-edit", "Abrir", `data-id="${estEsc(e.id)}"`)}</span></li>`;
    }).join("")}</ul>` : `<p class="es-muted">${estErrorFilter === "vencidos" ? "Nenhum erro para revisar hoje." : "Nenhum erro registrado."}</p>`}</section>`;
}

// ---------------- Radar ----------------
function estRadarHtml() {
  const next = estUpcomingDates().slice(0, 14);
  return `<div class="es-hero"><div><h2>Radar de concursos</h2><p>Atualização manual.</p></div>${estBtn("contest-new", "+ Concurso")}</div>
    ${estCard("Próximas datas", "", next.length ? `<ul class="es-list">${next.map(estDateItem).join("")}</ul>` : `<p class="es-muted">Nenhuma data futura cadastrada.</p>`)}
    ${estState.contests.map((c) => {
      const id = `data-id="${estEsc(c.id)}"`;
      return `<details class="es-card" data-es-open="c:${estEsc(c.id)}"${estOpen.has("c:" + c.id) ? " open" : ""}><summary><b>${estEsc(c.name)}</b><small class="es-pill">${EST_CONTEST_STATUS[c.status]}</small></summary>
        <label class="es-field">Status<select data-es-contest-status="${estEsc(c.id)}">${Object.entries(EST_CONTEST_STATUS).map(([k, v]) => `<option value="${k}"${k === c.status ? " selected" : ""}>${v}</option>`).join("")}</select></label>
        ${c.dates.length ? `<ul class="es-list">${c.dates.slice().sort((a, b) => a.date.localeCompare(b.date)).map((d) => `<li><div><b>${estEsc(d.label)}</b><small>${estDate(d.date)} · ${estCountdown(estDaysUntil(d.date))}</small></div>${estBtn("date-del", "Excluir", `${id} data-date-id="${estEsc(d.id)}"`)}</li>`).join("")}</ul>` : `<p class="es-muted">Sem datas cadastradas.</p>`}
        <label class="es-field">Anotações<textarea rows="3" maxlength="4000" data-es-notes="${estEsc(c.id)}">${estEsc(c.notes)}</textarea></label>
        <div class="es-row">${c.link ? `<a class="es-btn" href="${estEsc(c.link)}" target="_blank" rel="noopener noreferrer">Edital ↗</a>` : ""}${estBtn("date-new", "+ Data", id)}${estBtn("contest-edit", "✎ Editar", id)}</div></details>`;
    }).join("")}`;
}

// ---------------- Biblioteca ----------------
function estLibraryHtml() {
  const active = estState.materials.filter((m) => !m.archived);
  const triage = active.filter((m) => !m.subjectId);
  const archived = estState.materials.filter((m) => m.archived);
  let html = `<div class="es-hero"><div><h2>Biblioteca</h2><p>Todo material fica ligado a um assunto do edital.</p></div>${estBtn("mat-new", "+ Material", "", "primary")}</div>`;
  if (triage.length) {
    html += estCard("Triar", plural(triage.length, "material sem assunto", "materiais sem assunto"),
      `<ul class="es-mats">${triage.map((m) => estMaterialHtml(m, true)).join("")}</ul>`, "es-triage");
  }
  EDITAL_DISCIPLINES.forEach((d) => {
    const mine = active.filter((m) => m.subjectId && EDITAL_SUBJECT_BY_ID.get(m.subjectId).disciplineId === d.id);
    if (!mine.length) return;
    html += `<details class="es-card" data-es-open="b:${d.id}"${estOpen.has("b:" + d.id) ? " open" : ""}><summary><b>${estEsc(d.name)}</b><small>${mine.length}</small></summary>
      ${EDITAL_SUBJECTS.filter((s) => s.disciplineId === d.id).map((s) => {
        const items = mine.filter((m) => m.subjectId === s.id);
        return items.length ? `<h4>${estEsc(s.name)}</h4><ul class="es-mats">${items.map((m) => estMaterialHtml(m, true)).join("")}</ul>` : "";
      }).join("")}</details>`;
  });
  if (!active.length) html += `<p class="es-muted">Nenhum material ainda.</p>`;
  if (archived.length) {
    html += `<div class="es-row">${estBtn("archived", estShowArchived ? "Esconder arquivados" : `Ver arquivados (${archived.length})`)}</div>
      ${estShowArchived ? `<section class="es-card"><ul class="es-mats">${archived.map((m) => estMaterialHtml(m, true)).join("")}</ul></section>` : ""}`;
  }
  return html;
}

// ---------------- Desenho ----------------
function renderEstTab() {
  const el = $("#estPanel");
  if (!el) return;
  const views = { dia: estDayHtml, plano: estPlanHtml, edital: estEditalHtml, erros: estErrorsHtml, radar: estRadarHtml, bib: estLibraryHtml };
  el.innerHTML = (views[studiesTab] || estDayHtml)();
}

// ---------------- Janelas ----------------
function estDialog(title, body, onSubmit, opts) {
  estDialogExtra = (opts && opts.onExtra) || null;
  appOpenDialog(title, body, (form) => (onSubmit(form) === false ? false : "saved"), opts);
}
const estNum = (form, name) => Math.max(0, Math.round(Number(appVal(form, name)) || 0));
const estDeleteExtra = `<button type="button" class="secondary-button es-danger" data-es-extra>Excluir</button>`;
const estNumberField = (label, name, value, hint) => appField(label, `<input name="${name}" type="number" inputmode="numeric" min="0" value="${value}"/>`, hint);
function estSubjectOptions(current, disciplineId, emptyLabel) {
  const groups = EDITAL_DISCIPLINES.filter((d) => !disciplineId || d.id === disciplineId).map((d) =>
    `<optgroup label="${estEsc(d.name)}">${EDITAL_SUBJECTS.filter((s) => s.disciplineId === d.id).map((s) => `<option value="${s.id}"${s.id === current ? " selected" : ""}>${s.number}. ${estEsc(s.name)}</option>`).join("")}</optgroup>`).join("");
  return `<option value="">${emptyLabel}</option>` + groups;
}

function estSettingsDialog() {
  const s = estState.settings;
  const day = (n, label) => `<label class="es-check"><input type="checkbox" name="day${n}"${s.longDays.includes(n) ? " checked" : ""}/> ${label}</label>`;
  estDialog("Metas",
    estNumberField("Mínimo do dia (minutos)", "minMinutes", s.minMinutes) +
    `<div class="an-grid2">${estNumberField("Conteúdo novo (min/dia)", "newMinutes", s.newMinutes)}${estNumberField("Revisão (min/dia)", "reviewMinutes", s.reviewMinutes)}</div>` +
    `<div class="an-grid2">${estNumberField("Meta semanal (horas)", "weekHours", s.weekHours)}${estNumberField("Dia de bloco longo (min)", "longMinutes", s.longMinutes)}</div>` +
    `<fieldset class="es-days"><legend>Dias de bloco longo (até 2)</legend>${["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((l, n) => day(n, l)).join("")}</fieldset>` +
    `<fieldset class="es-days"><legend>Dias sem estudo</legend>${["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((l, n) => `<label class="es-check"><input type="checkbox" name="rest${n}"${s.restDays.includes(n) ? " checked" : ""}/> ${l}</label>`).join("")}</fieldset>` +
    `<details><summary>Peso das disciplinas</summary><small>Quanto maior, antes ela é sugerida.</small>${EDITAL_DISCIPLINES.map((d) => estNumberField(d.name, "w_" + d.id, estDisciplineHours(d.id))).join("")}</details>`,
    (form) => {
      const longDays = [0, 1, 2, 3, 4, 5, 6].filter((n) => form.elements["day" + n].checked);
      if (longDays.length > 2) { showToast("Escolha no máximo 2 dias de bloco longo."); return false; }
      const restDays = [0, 1, 2, 3, 4, 5, 6].filter((n) => form.elements["rest" + n].checked);
      if (restDays.length > 6) { showToast("Deixe pelo menos um dia de estudo."); return false; }
      estState.settings = { minMinutes: estNum(form, "minMinutes"), newMinutes: estNum(form, "newMinutes"), reviewMinutes: estNum(form, "reviewMinutes"),
        weekHours: estNum(form, "weekHours"), longMinutes: estNum(form, "longMinutes"), longDays, restDays };
      EDITAL_DISCIPLINES.forEach((d) => { const w = estNum(form, "w_" + d.id); if (w && w !== d.hours) estState.weights[d.id] = w; else delete estState.weights[d.id]; });
      estCommit();
    });
}

function estSessionDialog() {
  estDialog("Registrar estudo",
    appField("Assunto", `<select name="subjectId">${estSubjectOptions("", "", "— estudo avulso —")}</select>`) +
    appField("Ou descreva", `<input name="free" maxlength="240" placeholder="Ex.: simulado"/>`) +
    appField("Tipo", `<select name="kind">${appOptions([["novo", "Conteúdo novo"], ["revisao", "Revisão"]], "novo")}</select>`) +
    `<div class="an-grid2">${appField("Dia", `<input name="date" type="date" required value="${today()}" max="${today()}"/>`)}${estNumberField("Tempo (min)", "minutes", 30)}</div>` +
    `<div class="an-grid2">${estNumberField("Questões feitas", "questions", 0)}${estNumberField("Acertos", "correct", 0)}</div>`,
    (form) => {
      estRegisterStudy({ subjectId: appVal(form, "subjectId"), free: appVal(form, "free"), kind: appVal(form, "kind"), date: appVal(form, "date"),
        minutes: estNum(form, "minutes"), questions: estNum(form, "questions"), correct: estNum(form, "correct"), reviewed: appVal(form, "kind") === "revisao" });
    });
}

function estErrorDialog(id, subjectId) {
  const e = id ? estState.errors.find((x) => x.id === id) : null;
  const sid = e ? e.subjectId : subjectId || "";
  const disciplineId = e ? e.disciplineId : sid ? EDITAL_SUBJECT_BY_ID.get(sid).disciplineId : "pd";
  const area = (label, name, value, required) => appField(label, `<textarea name="${name}" rows="3" maxlength="2000"${required ? " required" : ""}>${estEsc(value)}</textarea>`);
  estDialog(e ? "Erro registrado" : "Registrar erro",
    appField("Disciplina", `<select name="disciplineId" data-es-disc>${appOptions(EDITAL_DISCIPLINES.map((d) => [d.id, d.name]), disciplineId)}</select>`) +
    appField("Assunto do edital", `<select name="subjectId">${estSubjectOptions(sid, disciplineId, "— sem assunto —")}</select>`) +
    area("Enunciado ou resumo da questão", "statement", e ? e.statement : "", true) +
    area("O que errei", "mistake", e ? e.mistake : "") +
    area("A regra certa", "rule", e ? e.rule : "", true),
    (form) => {
      const statement = appVal(form, "statement").trim(), rule = appVal(form, "rule").trim();
      if (!statement || !rule) return false;
      estSaveError({ id: e ? e.id : undefined, disciplineId: appVal(form, "disciplineId"), subjectId: appVal(form, "subjectId"), statement, mistake: appVal(form, "mistake").trim(), rule });
      if (!e) showToast("Erro registrado. Ele volta amanhã.");
    },
    e ? { extra: estDeleteExtra, onExtra: () => { if (!confirm("Excluir este erro do caderno?")) return; appCloseDialog(); estDeleteError(e.id); } } : {});
}
function estErrorReviewDialog(id) {
  const e = estState.errors.find((x) => x.id === id);
  if (!e) return;
  estDialog("Revisar erro",
    `<p class="es-quote">${estEsc(e.statement)}</p><details class="es-answer"><summary>Ver a regra certa</summary>
      <p><b>Regra:</b> ${estEsc(e.rule)}</p>${e.mistake ? `<p><b>O que errei:</b> ${estEsc(e.mistake)}</p>` : ""}</details>`,
    () => { estAnswerError(e.id, true); showToast(estErrorMastered(estState.errors.find((x) => x.id === id)) ? "Erro dominado!" : "Boa! Volta mais tarde."); },
    { submit: "Acertei", extra: `<button type="button" class="secondary-button es-danger" data-es-extra>Errei de novo</button>`,
      onExtra: () => { appCloseDialog(); estAnswerError(e.id, false); showToast("Ciclo reiniciado: volta amanhã."); } });
}

function estMaterialDialog(id, subjectId) {
  const m = id ? estState.materials.find((x) => x.id === id) : null;
  estDialog(m ? "Editar material" : "Novo material",
    appField("Título", `<input name="title" required maxlength="300" value="${estEsc(m ? m.title : "")}"/>`) +
    appField("Link", `<input name="url" type="url" maxlength="600" placeholder="https://…" value="${estEsc(m ? m.url : "")}"/>`) +
    appField("Assunto do edital", `<select name="subjectId">${estSubjectOptions(m ? m.subjectId : subjectId || "", "", "— Triar depois —")}</select>`) +
    appField("Observação", `<textarea name="note" rows="2" maxlength="600">${estEsc(m ? m.note : "")}</textarea>`),
    (form) => {
      const title = appVal(form, "title").trim();
      if (!title) return false;
      estSaveMaterial({ id: m ? m.id : undefined, title, url: appVal(form, "url").trim(), subjectId: appVal(form, "subjectId"), note: appVal(form, "note").trim() });
    });
}

function estContestDialog(id) {
  const c = id ? estState.contests.find((x) => x.id === id) : null;
  estDialog(c ? "Editar concurso" : "Novo concurso",
    appField("Nome", `<input name="name" required maxlength="160" value="${estEsc(c ? c.name : "")}"/>`) +
    appField("Status", `<select name="status">${appOptions(Object.entries(EST_CONTEST_STATUS), c ? c.status : "previsto")}</select>`) +
    appField("Link do edital", `<input name="link" type="url" maxlength="600" placeholder="https://…" value="${estEsc(c ? c.link : "")}"/>`),
    (form) => {
      const name = appVal(form, "name").trim();
      if (!name) return false;
      const data = { name, status: appVal(form, "status"), link: appVal(form, "link").trim() };
      if (c) Object.assign(estState.contests.find((x) => x.id === c.id), data);
      else estState.contests.push({ id: makeId(), dates: [], notes: "", ...data });
      estCommit();
    },
    c ? { extra: estDeleteExtra, onExtra: () => { if (!confirm(`Excluir “${c.name}” do radar?`)) return; appCloseDialog(); estState.contests = estState.contests.filter((x) => x.id !== c.id); estCommit(); } } : {});
}
function estDateDialog(contestId) {
  estDialog("Nova data",
    appField("O que é", `<input name="label" required maxlength="120" placeholder="Ex.: fim das inscrições"/>`) +
    appField("Data", `<input name="date" type="date" required/>`),
    (form) => {
      const c = estState.contests.find((x) => x.id === contestId);
      const label = appVal(form, "label").trim(), date = appVal(form, "date");
      if (!c || !label || !date) return false;
      c.dates.push({ id: makeId(), label, date });
      estCommit();
    });
}

// ---------------- Modo foco ----------------
function estClock(seconds) {
  const h = Math.floor(seconds / 3600);
  return (h ? h + ":" : "") + String(Math.floor(seconds / 60) % 60).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}
function estCloseFocus() {
  clearInterval(estTick);
  estTick = null;
  $("#estFocus")?.classList.add("hidden");
}
function estOpenFocus() {
  const box = $("#estFocus");
  const f = estFocusGet();
  if (!box || !f) return estCloseFocus();
  const subject = EDITAL_SUBJECT_BY_ID.get(f.subjectId);
  box.innerHTML = `<div class="es-focus-box">
    <small>${f.kind === "revisao" ? "Revisão" : "Conteúdo novo"}</small>
    <h2>${estEsc(subject ? subject.name : "Estudo livre")}</h2>
    <b class="es-clock" id="estClock">${estClock(estFocusSeconds(f))}</b>
    ${subject ? `<ul class="es-mats">${estMaterialsOf(subject.id).map((m) => estMaterialHtml(m)).join("")}</ul>` : ""}
    <div class="es-row">${estBtn("focus-pause", f.startedAt ? "⏸ Pausar" : "▶ Continuar")}${estBtn("focus-finish", "✓ Concluir", "", "primary")}</div>
    <div class="es-row">${estBtn("focus-hide", "Minimizar")}${estBtn("focus-discard", "Descartar", "", "es-danger")}</div></div>`;
  box.classList.remove("hidden");
  clearInterval(estTick);
  estTick = setInterval(() => {
    const now = estFocusGet();
    const clock = $("#estClock");
    if (!now || !clock) return estCloseFocus();
    clock.textContent = estClock(estFocusSeconds(now));
  }, 1000);
}
function estFinishFocus() {
  const f = estFocusGet();
  if (!f) return estCloseFocus();
  if (f.startedAt) estFocusPause(); // o tempo para enquanto preenche
  const paused = estFocusGet();
  const subject = EDITAL_SUBJECT_BY_ID.get(f.subjectId);
  const p = subject ? estProgress(subject.id) : null;
  const hasDue = p && p.reviews.some((r) => !r.done && r.due <= today());
  const check = (name, label, checked, value) => `<label class="es-check"><input type="checkbox" name="${name}"${value ? ` value="${value}"` : ""}${checked ? " checked" : ""}/> <span>${label}</span></label>`;
  estCloseFocus();
  estDialog("Concluir estudo",
    estNumberField("Tempo (min)", "minutes", Math.min(1440, Math.round(estFocusSeconds(paused) / 60))) +
    `<div class="an-grid2">${estNumberField("Questões feitas", "questions", 0)}${estNumberField("Acertos", "correct", 0)}</div>` +
    (subject && subject.subs.length ? `<fieldset class="es-days es-col"><legend>Subassuntos vistos</legend>${subject.subs.map((x) => check("sub", estEsc(x.text), p.doneSubs.includes(x.id), x.id)).join("")}</fieldset>` : "") +
    (hasDue ? check("reviewed", "Revisão vencida feita", f.kind === "revisao") : "") +
    (subject && p.status !== "estudado" && p.status !== "revisado" ? check("studied", "Terminei este assunto (marcar como estudado)", false) : "") +
    appField("Anotações", `<textarea name="note" rows="2" maxlength="2000"></textarea>`),
    (form) => {
      const checked = (name) => Boolean(form.querySelector(`[name="${name}"]`)?.checked);
      const subs = subject && subject.subs.length ? [...form.querySelectorAll('[name="sub"]:checked')].map((x) => x.value) : null;
      const studied = checked("studied") || Boolean(subs && subs.length === subject.subs.length);
      estFocusSet(null);
      estRegisterStudy({ subjectId: f.subjectId, kind: f.kind, date: f.date, minutes: estNum(form, "minutes"), questions: estNum(form, "questions"), correct: estNum(form, "correct"),
        note: appVal(form, "note"), subs, reviewed: checked("reviewed"), studied });
      showToast("Estudo registrado.");
    }, { submit: "Salvar" });
}

// ---------------- Cliques ----------------
function estGoSubject(id) {
  const s = EDITAL_SUBJECT_BY_ID.get(id);
  if (!s) return;
  estSearchText = "";
  estOpen.add("d:" + s.disciplineId);
  estOpen.add("s:" + id);
  setStudiesTab("edital");
  setTimeout(() => document.getElementById("es-s-" + id)?.scrollIntoView({ block: "center", behavior: "smooth" }), 30);
}
function onEstClick(event) {
  const btn = event.target.closest("[data-es]");
  if (!btn) return;
  const d = btn.dataset;
  switch (d.es) {
    case "tab": return setStudiesTab(d.tab);
    case "settings": return estSettingsDialog();
    case "session-new": return estSessionDialog();
    case "session-del": if (confirm("Excluir este registro? O tempo sai das contas.")) estDeleteSession(d.id); return;
    case "focus":
      if (estFocusGet()) { showToast("Já há um foco em andamento. Conclua ou descarte antes."); return estOpenFocus(); }
      estFocusStart(d.id, d.kind);
      return estOpenFocus();
    case "focus-resume": return estOpenFocus();
    case "focus-pause": estFocusPause(); return estOpenFocus();
    case "focus-finish": return estFinishFocus();
    case "focus-hide": estCloseFocus(); return renderStudies();
    case "focus-discard": if (confirm("Descartar este tempo?")) { estFocusSet(null); estCloseFocus(); renderStudies(); } return;
    case "subject-open": return estGoSubject(d.id);
    case "subject-reviewed": if (estReviewSubjectQuiet(d.id)) { estCommit(); showToast("Revisão marcada."); } return;
    case "error-new": return estErrorDialog(null, d.subject);
    case "error-edit": return estErrorDialog(d.id);
    case "error-review": return estErrorReviewDialog(d.id);
    case "error-filter": estErrorFilter = d.filter; return renderStudies();
    case "mat-new": return estMaterialDialog(null, d.subject);
    case "mat-edit": return estMaterialDialog(d.id);
    case "mat-archive": {
      const m = estState.materials.find((x) => x.id === d.id);
      if (m) { m.archived = !m.archived; estCommit(); }
      return;
    }
    case "archived": estShowArchived = !estShowArchived; return renderStudies();
    case "contest-new": return estContestDialog(null);
    case "contest-edit": return estContestDialog(d.id);
    case "date-new": return estDateDialog(d.id);
    case "date-del": {
      const c = estState.contests.find((x) => x.id === d.id);
      if (c && confirm("Excluir esta data?")) { c.dates = c.dates.filter((x) => x.id !== d.dateId); estCommit(); }
      return;
    }
  }
}

function initEstScreen() {
  const panel = $("#estPanel");
  if (!panel) return;
  panel.addEventListener("click", onEstClick);
  $("#estFocus")?.addEventListener("click", onEstClick);
  panel.addEventListener("toggle", (e) => {
    const key = e.target.dataset && e.target.dataset.esOpen;
    if (!key || (estSearchText && key.startsWith("d:"))) return;
    if (e.target.open) { estOpen.add(key); estOpen.delete("!" + key); } else { estOpen.delete(key); estOpen.add("!" + key); }
  }, true);
  panel.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.esStatus) estSetStatus(t.dataset.esStatus, t.value);
    else if (t.dataset.esSub) estToggleSub(t.dataset.esSub, t.value, t.checked);
    else if (t.dataset.esPlan) planToggle(t.dataset.esPlan, t.checked);
    else if (t.hasAttribute("data-es-plan-start")) {
      if (!t.value || t.value >= estState.examDate) return;
      estState.plan.start = t.value;
      estCommit();
    } else if (t.hasAttribute("data-es-exam")) {
      if (!t.value) return;
      estState.examDate = t.value;
      const c = estState.contests.find((x) => x.id === "anpd");
      const d = c && c.dates.find((x) => x.id === "anpd-prova");
      if (d) d.date = t.value;
      estCommit();
    } else if (t.dataset.esContestStatus || t.dataset.esNotes) {
      const c = estState.contests.find((x) => x.id === (t.dataset.esContestStatus || t.dataset.esNotes));
      if (!c) return;
      if (t.dataset.esNotes) { c.notes = t.value; saveEst(); } // sem redesenhar: não rouba o clique seguinte
      else { c.status = t.value; estCommit(); }
    }
  });
  panel.addEventListener("input", (e) => {
    if (e.target.id !== "estSearch") return;
    estSearchText = e.target.value;
    $("#estDisciplines").innerHTML = estDisciplinesHtml();
  });
  const dialog = $("#anpdDialog");
  dialog?.addEventListener("click", (e) => { if (e.target.closest("[data-es-extra]") && estDialogExtra) estDialogExtra(); });
  dialog?.addEventListener("change", (e) => {
    if (e.target.matches("[data-es-disc]")) e.target.form.elements.subjectId.innerHTML = estSubjectOptions("", e.target.value, "— sem assunto —");
  });
}
initEstScreen();

// ---------------- Na tela Hoje ----------------
// Resumo curto: meta, o que vence e os assuntos sugeridos.
function estTodayPanelHtml(iso) {
  const minutes = estMinutesOn(iso);
  const errors = estDueErrors(iso).length;
  const day = planBuild(iso).days.find((d) => d.date === iso);
  const suggestions = estSuggestions(iso).filter((x) => x.kind === "revisao").map((x) => ["Revisão", x.subject.name])
    .concat((day ? day.items : []).map((x) => [x.course ? x.course.name : "Discursiva", (planDone(x.id) ? "✓ " : "") + x.label]));
  const alerts = estAlerts(iso).map((d) => `<p class="es-muted">⚠ ${estEsc(d.label)}: ${estCountdown(d.days)}</p>`).join("");
  if (estBeforeStart(iso)) return `${alerts}<p class="es-muted">Seu plano começa em ${estDate(estState.startDate)}. Feliz aniversário! 🎂 Se quiser adiantar:</p>
    <ul class="es-today">${suggestions.map(([tag, text]) => `<li><small>${estEsc(tag)}</small> ${estEsc(text)}</li>`).join("")}</ul>`;
  return `${alerts}<p class="es-muted">${estMin(minutes)} de ${estMin(estDayGoal(iso))} hoje${errors ? ` · ${plural(errors, "erro para revisar", "erros para revisar")}` : ""}</p>${estBar((minutes / Math.max(1, estDayGoal(iso))) * 100)}
    <ul class="es-today">${suggestions.map(([tag, text]) => `<li><small>${estEsc(tag)}</small> ${estEsc(text)}</li>`).join("")}</ul>`;
}
