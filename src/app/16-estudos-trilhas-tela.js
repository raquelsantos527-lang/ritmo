// ==================== Estudos · Preparação ANPD · Telas ====================
// Abas: Painel geral · Proteção de Dados · Regulação e Administração ·
// Conhecimentos Gerais · Mapas de Domínio · Revisões e Desempenho. As abas
// antigas (Hoje, Cronograma, Atividades, Provas, Caderno) ficam em "Anteriores".
const ANPD_TRACK_COLOR = { t1: "#d97706", t2: "#5b7f95", t3: "#a89a6b" };
const ANPD_MAIN_TABS = ["panel", "t1", "t2", "t3", "maps", "anpdrev"];
const ANPD_LEGACY_TABS = ["exams", "notebook"];
const ANPD_STATUS_LABEL = { confirmado: "confirmado no edital", previsto: "previsto", complementar: "complementar" };
const ANPD_PRIORITY_LABEL = { alta: "Alta", media: "Média", baixa: "Baixa" };
const ANPD_WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const anpdOpenModules = new Set();
let anpdMapsOnlyData = false;
let anpdAllReviews = false;
let anpdDialogSubmit = null;

function anpdPrepare() {
  let changed = anpdEnsureSeed();
  if (anpdEnsureToday()) changed = true;
  if (anpdSyncPlan()) changed = true;
  if (anpdBackfillReviews()) changed = true;
  if (changed) saveStudies();
}
function anpdTrack(id) { return studiesState.anpd.tracks.find((t) => t.id === id) || { id, name: id, short: id }; }
const anpdPct = (v) => (v === null || v === undefined ? "—" : v + "%");
const anpdLevel = (v) => (v >= 80 ? "hi" : v >= 60 ? "mid" : "lo");
function anpdBar(v) {
  return v === null || v === undefined ? `<span class="an-bar empty" aria-hidden="true"></span>` : `<span class="an-bar ${anpdLevel(v)}" aria-hidden="true"><i style="width:${Math.max(2, v)}%"></i></span>`;
}
function anpdDelta(d) { return d === null || d === undefined ? "sem base" : d === 0 ? "estável" : (d > 0 ? "+" : "") + d + " pts"; }
function anpdDeltaClass(d) { return d === null || d === undefined || d === 0 ? "" : d > 0 ? "up" : "down"; }
function anpdDot(track) { return `<i class="an-dot" style="background:${ANPD_TRACK_COLOR[track]}" aria-hidden="true"></i>`; }

function renderAnpd() {
  const panel = $("#studiesPanelAnpd");
  if (!panel) return;
  anpdPrepare();
  const badge = $("#anpdRevBadge");
  if (badge) {
    const n = anpdReviewList().filter((r) => r.rv.dueDate <= today()).length;
    badge.textContent = n; badge.classList.toggle("hidden", n === 0);
  }
  const tab = studiesTab;
  panel.innerHTML = tab === "panel" ? anpdPanelHtml()
    : tab === "maps" ? anpdMapsHtml()
    : tab === "anpdrev" ? anpdReviewsHtml()
    : anpdTrackHtml(tab);
}

// ---------------- Atividades do dia ----------------
function anpdItemHtml(it, ctx) {
  const mod = ctx.mods.get(it.module);
  const topic = it.kind === "revisao" ? ctx.topics.get(it.topicId) : null;
  let action = "";
  if (!it.done) {
    if (it.kind === "estudo") action = `<button type="button" class="hj-btn primary" data-an-act="study" data-id="${escapeHtml(it.id)}">Concluí o estudo</button><button type="button" class="hj-btn" data-an-act="open" data-sub="${escapeHtml(it.subject)}">Abrir</button>`;
    else if (it.kind === "revisao") action = topic ? `<button type="button" class="hj-btn primary" data-an-act="review" data-topic="${escapeHtml(topic.id)}" data-idx="${it.reviewIdx}">Revisar</button>` : "";
    else action = `<button type="button" class="hj-btn primary" data-an-act="perf" data-id="${escapeHtml(it.id)}">Registrar ${it.kind === "questoes" ? "questões" : "recuperação"}</button>`;
  }
  const perf = it.done && it.perf ? ` · ${it.perf.correct}/${it.perf.total}` : "";
  return `<li class="an-item${it.done ? " done" : ""}">
    ${anpdDot(it.track)}
    <div class="an-item-main"><b>${escapeHtml(it.title)}</b><small>${escapeHtml(mod ? mod.name : "")} · ${ANPD_KIND_LABEL[it.kind]} · ${it.minutes} min${escapeHtml(perf)}${it.reason && !it.done ? " · " + escapeHtml(it.reason) : ""}</small></div>
    <div class="an-actions">${it.done ? `<span class="an-check" title="Feito">✓</span>` : action}</div>
  </li>`;
}
function anpdSortItems(items) {
  const rank = (it) => (it.kind === "revisao" ? 0 : 1);
  const time = (it) => it.time || "99:99";
  return items.slice().sort((a, b) => Number(a.done) - Number(b.done) || time(a).localeCompare(time(b)) || rank(a) - rank(b) || a.track.localeCompare(b.track));
}

function anpdTodayHtml(ctx, onlyTrack) {
  const iso = ctx.now;
  const plan = anpdPlanDay(iso);
  const all = plan.items;
  const items = onlyTrack ? all.filter((it) => it.track === onlyTrack) : all;
  const planned = all.reduce((s, it) => s + it.minutes, 0);
  const done = all.filter((it) => it.done).reduce((s, it) => s + it.minutes, 0);
  const pct = planned ? Math.round((done / planned) * 100) : 0;
  const dueLeft = anpdDueReviews(iso, ctx).filter((r) => !all.some((it) => it.id.endsWith(":revisao:" + r.key))).length;
  const list = items.length
    ? `<ul class="an-list">${anpdSortItems(items).map((it) => anpdItemHtml(it, ctx)).join("")}</ul>`
    : `<p class="hj-empty">${plan.minutes ? "Nada pendente para hoje." : "Dia sem tempo reservado. Se quiser estudar mesmo assim, informe os minutos abaixo."}</p>`;
  const head = onlyTrack
    ? `<div class="hj-card-head"><h3>Hoje nesta trilha</h3><span>${items.filter((i) => i.done).length} de ${items.length} feitas</span></div>`
    : `<div class="hj-card-head"><h3>Hoje</h3><span>${escapeHtml(formatMinutes(done))} de ${escapeHtml(formatMinutes(planned))} · ${plural(all.length, "atividade", "atividades")} em ${escapeHtml(formatMinutes(plan.minutes))} disponíveis</span></div>
       <div class="hj-progress" aria-hidden="true"><i style="width:${pct}%"></i></div>`;
  const foot = onlyTrack ? "" : `
    <div class="an-foot">
      <label class="an-inline">Tempo de hoje <input type="number" id="anpdTodayMinutes" min="0" max="720" step="15" value="${plan.minutes}" aria-label="Minutos disponíveis hoje" /> min</label>
      <button type="button" class="hj-btn" data-an-act="regen">Refazer o que falta</button>
      ${dueLeft ? `<small class="an-note">${plural(dueLeft, "revisão passa", "revisões passam")} para os próximos dias (espaço de revisões esgotado).</small>` : ""}
    </div>`;
  return `<section class="hj-card an-today">${head}${list}${foot}</section>`;
}

// ---------------- Painel geral ----------------
function anpdPanelHtml() {
  const ctx = anpdCtx();
  const a = ctx.a;
  const evo = anpdEvolution(ctx);
  const overall = evo.now;
  const confirmed = a.subjects.filter((s) => s.active && s.status === "confirmado").length;
  const total = a.subjects.filter((s) => s.active).length;
  const dateLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const head = `
    <div class="studies-top">
      <div class="studies-brand">
        <span class="studies-r lg">r</span>
        <div><h2>Preparação para a ANPD</h2>
        <p>${escapeHtml(dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1))} · ${confirmed ? `${confirmed} de ${total} assuntos confirmados no edital` : "matriz preliminar, ainda não confirmada pelo edital"}</p></div>
      </div>
    </div>`;
  return head + anpdTodayHtml(ctx) + `<div class="hj-grid">${anpdDistributionHtml(ctx)}${anpdReadinessHtml(evo, ctx)}</div>`
    + anpdAttentionHtml(ctx) + anpdWeekHtml() + anpdProjectionHtml() + anpdConfigHtml();
}

function anpdDistributionHtml(ctx) {
  const a = ctx.a;
  const plan = anpdPlanDay(ctx.now);
  const week = anpdTimeByTrack(addDaysIso(ctx.now, -6), ctx.now);
  const shareSum = ["t1", "t2", "t3"].reduce((s, t) => s + a.config.timeShare[t], 0) || 1;
  const rows = a.tracks.map((t) => {
    const its = plan.items.filter((it) => it.track === t.id);
    return { t, meta: Math.round((a.config.timeShare[t.id] / shareSum) * 100), min: its.reduce((s, it) => s + it.minutes, 0), n: its.length, rev: its.filter((it) => it.kind === "revisao").length, week: week[t.id] };
  });
  const totalMin = rows.reduce((s, r) => s + r.min, 0);
  const stack = totalMin ? `<div class="an-stack" role="img" aria-label="Distribuição do tempo planejado hoje">${rows.map((r) => r.min ? `<i style="width:${(r.min / totalMin) * 100}%;background:${ANPD_TRACK_COLOR[r.t.id]}"></i>` : "").join("")}</div>` : `<div class="an-stack empty"></div>`;
  return `<section class="hj-card">
    <div class="hj-card-head"><h3>Tempo por trilha</h3><span>meta · hoje · últimos 7 dias</span></div>
    ${stack}
    <table class="an-table"><tbody>${rows.map((r) => `<tr>
      <td>${anpdDot(r.t.id)}<b>${escapeHtml(r.t.short)}</b></td>
      <td class="num">${r.meta}%</td>
      <td class="num">${r.min ? escapeHtml(formatMinutes(r.min)) : "—"}<small> ${r.n ? plural(r.n, "atividade", "atividades") : ""}${r.rev ? ` (${r.rev} rev.)` : ""}</small></td>
      <td class="num">${r.week.minutes ? escapeHtml(formatMinutes(r.week.minutes)) : "—"}</td>
    </tr>`).join("")}</tbody></table>
    <p class="an-note">As revisões ocupam um espaço próprio do dia (até ${a.config.reviewCapPct}%) e não contam como conteúdo novo.</p>
  </section>`;
}

function anpdReadinessHtml(evo, ctx) {
  const o = evo.now;
  const cfg = ctx.a.config;
  const big = o.ready
    ? `<div class="an-big"><b>${o.value}%</b><span>nível geral de preparação</span></div>`
    : `<div class="an-big muted"><b>—</b><span>nível geral ainda não calculado</span></div>`;
  const why = o.ready ? "" : `<p class="an-note warn">Faltam dados suficientes em: ${o.lacking.map((t) => escapeHtml(t.short)).join(", ")}. O geral só aparece quando as três trilhas têm pelo menos ${cfg.minSubjects} assuntos avaliados e ${cfg.minCoveragePct}% da trilha coberta (registre questões, recuperações e revisões).</p>`;
  const rows = o.tracks.map((t, i) => {
    const e = evo.rows[i];
    const tag = o.strongest && o.strongest.id === t.id ? `<em class="an-tag hi">mais forte</em>` : o.weakest && o.weakest.id === t.id ? `<em class="an-tag lo">mais fraca</em>` : "";
    return `<tr data-an-tab="${t.id}" tabindex="0">
      <td>${anpdDot(t.id)}<b>${escapeHtml(t.short)}</b> ${tag}<small>${t.nData} de ${t.nTotal} assuntos avaliados${t.domain !== null && !t.sufficient ? " · parcial" : ""}</small></td>
      <td class="num">${t.domain === null ? "—" : `<span class="${t.sufficient ? "" : "dim"}">${t.domain}%</span>`}</td>
      <td class="num"><small class="${anpdDeltaClass(e.d30)}">${anpdDelta(e.d30)}</small></td>
      <td class="num"><small class="${anpdDeltaClass(e.d90)}">${anpdDelta(e.d90)}</small></td>
    </tr>`;
  }).join("");
  const gap = o.ready && o.gap >= 25 ? `<p class="an-note warn">Atenção: ${escapeHtml(o.weakest.short)} está ${o.gap} pontos abaixo de ${escapeHtml(o.strongest.short)}. O geral não deve ser lido sozinho.</p>` : "";
  return `<section class="hj-card an-ready">
    <div class="hj-card-head"><h3>Preparação geral</h3><span>pesos ${["t1", "t2", "t3"].map((t) => cfg.readyWeight[t]).join(" / ")}</span></div>
    ${big}${why}${gap}
    <table class="an-table"><thead><tr><th>Trilha</th><th>Domínio</th><th>30 dias</th><th>90 dias</th></tr></thead><tbody>${rows}</tbody></table>
    ${o.ready ? `<p class="an-note">Evolução do nível geral: <b class="${anpdDeltaClass(evo.overall30)}">${anpdDelta(evo.overall30)}</b> em 30 dias · <b class="${anpdDeltaClass(evo.overall90)}">${anpdDelta(evo.overall90)}</b> em 90 dias.</p>` : ""}
  </section>`;
}

function anpdAttentionHtml(ctx) {
  const list = anpdAttention(5, ctx);
  if (!list.length) return `<section class="hj-card"><div class="hj-card-head"><h3>Precisam de atenção</h3></div><p class="hj-empty">Nenhum assunto com sinal de dificuldade ainda. Isso aparece conforme você registra questões, recuperações e revisões.</p></section>`;
  return `<section class="hj-card">
    <div class="hj-card-head"><h3>Precisam de atenção</h3><span>onde o desempenho pede reforço</span></div>
    <ul class="hj-list">${list.map((r) => `<li><div><b>${anpdDot(r.track)}${escapeHtml(r.subject.title)}</b><small>${escapeHtml(r.module.name)} · ${escapeHtml(r.reasons.join(" · "))}</small></div>
      <button type="button" class="hj-btn" data-an-act="pin" data-sub="${escapeHtml(r.subject.id)}">Estudar hoje</button></li>`).join("")}</ul>
  </section>`;
}

function anpdWeekHtml() {
  const week = anpdWeek(today());
  const done = week.reduce((s, d) => s + d.done, 0);
  const target = week.reduce((s, d) => s + Math.max(d.target, d.done), 0);
  const maxV = Math.max(60, ...week.map((d) => Math.max(d.target, d.done)));
  const pct = target ? Math.round((done / target) * 100) : 0;
  const cols = week.map((d) => `<div class="an-day${d.isToday ? " today" : ""}${d.isPast ? " past" : ""}" title="${escapeHtml(formatDate(d.day))}: ${d.done} de ${d.target} min">
      <span class="an-day-bar"><i class="goal" style="height:${(d.target / maxV) * 100}%"></i><i class="did" style="height:${(d.done / maxV) * 100}%"></i></span>
      <small>${ANPD_WEEKDAYS[anpdWeekdayOf(d.day)]}</small><em>${d.done ? formatMinutes(d.done) : "·"}</em></div>`).join("");
  return `<section class="hj-card"><div class="hj-card-head"><h3>Progresso da semana</h3><span>${escapeHtml(formatMinutes(done))} de ${escapeHtml(formatMinutes(target))} (${pct}%)</span></div>
    <div class="an-week">${cols}</div></section>`;
}

function anpdProjectionHtml() {
  const days = anpdProjection(7);
  const ctx = anpdCtx();
  const rows = days.map((d) => {
    const byTrack = ["t1", "t2", "t3"].map((t) => ({ t, min: d.items.filter((it) => it.track === t).reduce((s, it) => s + it.minutes, 0) }));
    const rev = d.items.filter((it) => it.kind === "revisao").length;
    const label = d.iso === addDaysIso(today(), 1) ? "Amanhã" : formatDate(d.iso);
    const items = d.items.map((it) => {
      const mod = ctx.mods.get(it.module);
      return `<li class="an-pj-item${it.pinned ? " carried" : ""}">${anpdDot(it.track)}<span><b>${escapeHtml(it.title)}</b><small>${escapeHtml(ANPD_KIND_LABEL[it.kind] || "")} · ${it.minutes} min${mod ? " · " + escapeHtml(mod.name) : ""}${it.pinned && it.reason ? " · " + escapeHtml(it.reason) : ""}</small></span></li>`;
    }).join("");
    return `<li class="an-pj-day"><div class="an-pj-head"><div><b>${escapeHtml(label)} · ${ANPD_WEEKDAYS[anpdWeekdayOf(d.iso)]}</b>
      <small>${d.minutes ? `${plural(d.items.length, "atividade", "atividades")} em ${escapeHtml(formatMinutes(d.minutes))}${rev ? ` · ${plural(rev, "revisão", "revisões")}` : ""}${d.reviewsLeft ? ` · ${plural(d.reviewsLeft, "revisão espera", "revisões esperam")} vaga` : ""}` : "sem tempo reservado"}</small></div>
      <div class="an-chips">${byTrack.filter((x) => x.min).map((x) => `<span class="an-chip" style="--c:${ANPD_TRACK_COLOR[x.t]}">${escapeHtml(anpdTrack(x.t).short.split(" ")[0])} ${x.min}′</span>`).join("")}</div></div>
      ${items ? `<ul class="an-pj-items">${items}</ul>` : ""}</li>`;
  }).join("");
  return `<details class="hj-card an-fold"><summary><h3>Próximos dias</h3><span>previsão: o que não for feito hoje passa para amanhã</span></summary><ul class="hj-list an-pj">${rows}</ul></details>`;
}

function anpdConfigHtml() {
  const a = studiesState.anpd;
  const c = a.config;
  const num = (id, v, min, max, step) => `<input type="number" id="${id}" value="${v}" min="${min}" max="${max}" step="${step || 1}" inputmode="numeric" />`;
  return `<details class="hj-card an-fold" id="anpdConfig"><summary><h3>Ajustes</h3><span>tempo, pesos e cobertura mínima</span></summary>
    <div class="an-config">
      <fieldset><legend>Minutos disponíveis por dia</legend><div class="an-grid7">${ANPD_WEEKDAYS.map((n, d) => `<label>${n}${num("anpdMin" + d, c.minutesByWeekday[d], 0, 720, 15)}</label>`).join("")}</div></fieldset>
      <fieldset><legend>Distribuição do tempo (%)</legend><div class="an-grid3">${a.tracks.map((t) => `<label>${escapeHtml(t.short)}${num("anpdShare" + t.id, c.timeShare[t.id], 0, 100)}</label>`).join("")}</div></fieldset>
      <fieldset><legend>Peso de cada trilha no indicador geral (%)</legend><div class="an-grid3">${a.tracks.map((t) => `<label>${escapeHtml(t.short)}${num("anpdWeight" + t.id, c.readyWeight[t.id], 0, 100)}</label>`).join("")}</div></fieldset>
      <fieldset><legend>Revisões e dados mínimos</legend><div class="an-grid3">
        <label>Teto de revisões no dia (%)${num("anpdCap", c.reviewCapPct, 5, 70)}</label>
        <label>Cobertura mínima da trilha (%)${num("anpdCov", c.minCoveragePct, 5, 100)}</label>
        <label>Assuntos avaliados (mín.)${num("anpdMinSub", c.minSubjects, 1, 50)}</label></div></fieldset>
      <fieldset><legend>Nomes das trilhas</legend><div class="an-grid3">${a.tracks.map((t) => `<label>${escapeHtml(t.id.toUpperCase())}<input type="text" id="anpdName${t.id}" value="${escapeHtml(t.short)}" maxlength="40" /></label>`).join("")}</div></fieldset>
      <div class="an-foot"><button type="button" class="hj-btn primary" data-an-act="save-config">Salvar ajustes</button>
        <button type="button" class="hj-btn" data-an-act="restore-seed">Restaurar assuntos excluídos da matriz</button></div>
      <p class="an-note">A matriz de assuntos é uma previsão de preparação, não o programa oficial. Em cada trilha você pode adicionar, excluir e reordenar prioridades, marcar o que o edital confirmou e registrar mudanças na legislação.</p>
    </div></details>`;
}

// ---------------- Trilha ----------------
function anpdTrackHtml(trackId) {
  const ctx = anpdCtx();
  const t = anpdTrack(trackId);
  const rep = anpdTrackReport(trackId, ctx.now, ctx);
  const share = Math.round((ctx.a.config.timeShare[trackId] / (["t1", "t2", "t3"].reduce((s, k) => s + ctx.a.config.timeShare[k], 0) || 1)) * 100);
  const dom = rep.domain === null ? `<b class="an-pill none">sem dados suficientes</b>` : `<b class="an-pill ${anpdLevel(rep.domain)}">${rep.domain}%${rep.sufficient ? "" : " · parcial"}</b>`;
  const head = `<div class="studies-top"><div class="studies-brand"><span class="an-trackmark" style="background:${ANPD_TRACK_COLOR[trackId]}"></span>
    <div><h2>${escapeHtml(t.name)}</h2><p>${share}% do tempo · ${plural(rep.nData, "assunto avaliado", "assuntos avaliados")} de ${rep.nTotal}</p></div></div>
    <div class="studies-top-actions">${dom}<button type="button" class="hj-btn" data-an-act="add-mod" data-track="${trackId}">＋ Módulo</button></div></div>`;
  const mods = rep.modules.map((mr) => {
    const m = mr.module;
    const open = anpdOpenModules.has(m.id);
    const rows = mr.subjects.map(({ subject: s, m: met }) => anpdSubjectRowHtml(s, met, ctx)).join("");
    return `<details class="an-module" data-an-mod="${escapeHtml(m.id)}"${open ? " open" : ""}>
      <summary><span class="an-mod-name"><b>${escapeHtml(m.name)}</b><small>${escapeHtml(m.discipline || "")}${m.discipline ? " · " : ""}${mr.nData} de ${mr.nTotal} avaliados</small></span>
        ${anpdBar(mr.domain)}<span class="an-mod-pct">${anpdPct(mr.domain)}</span></summary>
      <ul class="an-subjects">${rows || `<li class="hj-empty">Sem assuntos neste módulo.</li>`}</ul>
      <div class="an-mod-foot"><button type="button" class="hj-btn" data-an-act="add-sub" data-mod="${escapeHtml(m.id)}">＋ Assunto</button><button type="button" class="hj-btn" data-an-act="edit-mod" data-mod="${escapeHtml(m.id)}">Editar módulo</button></div>
    </details>`;
  }).join("");
  const lawNote = trackId !== "t3" ? `<p class="an-note">Referências legais são pontos de partida: confira o texto vigente e registre alterações em "Editar" de cada assunto.</p>` : "";
  return head + anpdTodayHtml(ctx, trackId) + `<section class="an-modules">${mods || `<p class="hj-empty">Nenhum módulo ativo nesta trilha.</p>`}</section>` + lawNote;
}

function anpdSubjectRowHtml(s, met, ctx) {
  const step = anpdNextStep(met.task, met.topic);
  const inPlan = (anpdPlanDay(ctx.now) || { items: [] }).items.some((it) => it.subject === s.id && it.kind !== "revisao");
  const status = s.status === "confirmado" ? `<em class="an-tag hi">edital</em>` : s.status === "complementar" ? `<em class="an-tag">complementar</em>` : "";
  const prio = s.priority === "alta" ? `<em class="an-tag warn">prioridade alta</em>` : "";
  const dom = met.domain === null ? `<span class="an-dom none" title="Sem histórico suficiente para calcular">sem histórico</span>` : `<span class="an-dom ${anpdLevel(met.domain)}" title="Questões ${anpdPct(met.comps.q === null ? null : Math.round(met.comps.q))} · Recuperação ${anpdPct(met.comps.r === null ? null : Math.round(met.comps.r))} · Revisões ${anpdPct(met.comps.v === null ? null : Math.round(met.comps.v))} · Retenção ${anpdPct(met.comps.t === null ? null : Math.round(met.comps.t))}">${met.domain}%</span>`;
  const ref = s.ref ? ` · ${escapeHtml(s.ref)}` : "";
  const norm = s.norm.length ? ` · <span class="an-norm" title="${escapeHtml(s.norm.map((n) => formatDate(n.date) + ": " + n.note).join("\n"))}">⚖ ${plural(s.norm.length, "alteração", "alterações")}</span>` : "";
  return `<li class="an-sub">
    <div class="an-sub-main"><div class="an-sub-title"><b>${escapeHtml(s.title)}</b>${status}${prio}</div>
      <small>${escapeHtml(step.label)}${ref}${norm}</small></div>
    ${dom}
    <div class="an-actions">
      ${inPlan ? `<span class="an-check" title="Já está no plano de hoje">hoje ✓</span>` : `<button type="button" class="hj-btn" data-an-act="pin" data-sub="${escapeHtml(s.id)}">Hoje</button>`}
      <button type="button" class="hj-btn" data-an-act="perf-new" data-sub="${escapeHtml(s.id)}">Registrar</button>
      <button type="button" class="more-button" data-an-act="edit-sub" data-sub="${escapeHtml(s.id)}" aria-label="Editar ${escapeHtml(s.title)}">⋯</button>
    </div></li>`;
}

// ---------------- Mapas de Domínio ----------------
function anpdMapsHtml() {
  const ctx = anpdCtx();
  const titles = { t1: "Meu domínio em Proteção de Dados e Direito Digital", t2: "Meu domínio em Regulação, Administração e Direito Público", t3: "Meu domínio em Conhecimentos Gerais" };
  const maps = ctx.a.tracks.map((t) => {
    const rep = anpdTrackReport(t.id, ctx.now, ctx);
    const global = rep.domain === null ? `<b class="an-pill none">sem dados suficientes</b>` : `<b class="an-pill ${anpdLevel(rep.domain)}">${rep.domain}%${rep.sufficient ? "" : " · parcial"}</b>`;
    const mods = rep.modules.map((mr) => {
      const subs = mr.subjects.filter(({ m }) => !anpdMapsOnlyData || m.domain !== null).map(({ subject: s, m }) => `
        <li><span class="an-ms-title">${escapeHtml(s.title)}</span>${anpdBar(m.domain)}<span class="an-mod-pct">${m.domain === null ? "<small>sem histórico</small>" : m.domain + "%"}</span>
        <small class="an-ms-comp">${m.domain === null ? "" : ["q", "r", "v", "t"].map((k) => `${{ q: "Quest.", r: "Recup.", v: "Rev.", t: "Ret." }[k]} ${m.comps[k] === null ? "—" : Math.round(m.comps[k])}`).join(" · ")}</small></li>`).join("");
      return `<details class="an-module" data-an-mod="map:${escapeHtml(mr.module.id)}"${anpdOpenModules.has("map:" + mr.module.id) ? " open" : ""}>
        <summary><span class="an-mod-name"><b>${escapeHtml(mr.module.name)}</b><small>${mr.nData} de ${mr.nTotal} assuntos com dados</small></span>${anpdBar(mr.domain)}<span class="an-mod-pct">${mr.domain === null ? "<small>sem dados</small>" : mr.domain + "%"}</span></summary>
        <ul class="an-map-subjects">${subs || `<li class="hj-empty">Nenhum assunto com dados neste módulo.</li>`}</ul></details>`;
    }).join("");
    return `<section class="hj-card an-map">
      <div class="hj-card-head"><h3>${anpdDot(t.id)}${escapeHtml(titles[t.id] || t.name)}</h3>${global}</div>
      <p class="an-note">${rep.nData} de ${rep.nTotal} assuntos com histórico suficiente (${Math.round(rep.coverage * 100)}% da trilha por peso)${rep.sufficient ? "" : " · domínio parcial: ainda abaixo do mínimo para valer como indicador da trilha"}.</p>
      ${mods}</section>`;
  }).join("");
  const how = `<details class="hj-card an-fold"><summary><h3>Como o domínio é calculado</h3><span>metodologia</span></summary>
    <p class="an-note">Cada assunto combina quatro componentes: <b>Questões e aplicação prática 40%</b> (acerto, mínimo de ${ANPD_MIN_ITEMS} questões), <b>Recuperação ativa 25%</b> (acerto em flashcards e resumos de memória, mínimo de ${ANPD_MIN_ITEMS} itens), <b>Desempenho nas revisões 25%</b> (bem = 100, mais ou menos = 60, fui mal = 20) e <b>Retenção ao longo do tempo 10%</b> (revisões de 7 dias ou mais, reduzida por revisão atrasada ou por muito tempo sem revisar). Registros recentes pesam mais (meia-vida de 90 dias). Só há percentual com pelo menos 2 componentes com dados; os pesos dos que faltam são redistribuídos entre os existentes. O domínio de módulo e de trilha é a média dos assuntos que têm dados, ponderada pela prioridade (e pelo peso do módulo). Assuntos sem histórico ficam sem percentual e não entram na média.</p></details>`;
  const bar = `<div class="an-maps-bar"><label class="an-inline"><input type="checkbox" id="anpdOnlyData"${anpdMapsOnlyData ? " checked" : ""} /> Mostrar só assuntos com dados</label></div>`;
  return bar + maps + how;
}

// ---------------- Revisões e desempenho ----------------
function anpdReviewList() {
  const ctx = anpdCtx();
  const bySub = new Map();
  ctx.tasks.forEach((task, sid) => { if (task.reviewTopicId) bySub.set(task.reviewTopicId, sid); });
  const subjects = new Map(ctx.a.subjects.map((s) => [s.id, s]));
  return reviewEntries((r) => !r.done && r.dueDate <= addDaysIso(ctx.now, 7))
    .filter(({ topic, review }) => bySub.has(topic.id) && subjects.get(bySub.get(topic.id)) && subjects.get(bySub.get(topic.id)).active && topic.reviews.find((x) => !x.done) === review)
    .map(({ topic, review, stageIndex }) => ({ topic, rv: review, idx: stageIndex, sub: subjects.get(bySub.get(topic.id)), module: ctx.mods.get(subjects.get(bySub.get(topic.id)).module) }));
}

function anpdReviewsHtml() {
  const ctx = anpdCtx();
  const now = ctx.now;
  const list = anpdReviewList();
  const late = list.filter((r) => r.rv.dueDate < now), todayList = list.filter((r) => r.rv.dueDate === now), soon = list.filter((r) => r.rv.dueDate > now);
  const shown = anpdAllReviews ? list : list.slice(0, 8);
  const rows = shown.map((r) => `<li class="${r.rv.dueDate < now ? "late" : ""}"><div><b>${r.module ? anpdDot(r.module.track) : ""}${escapeHtml(r.sub.title)}</b>
    <small>${escapeHtml(r.module ? r.module.name : "")} · ${escapeHtml(r.rv.stage)} · ${r.rv.dueDate < now ? "atrasada desde " + escapeHtml(formatDate(r.rv.dueDate)) : r.rv.dueDate === now ? "hoje" : escapeHtml(formatDate(r.rv.dueDate))}</small></div>
    ${r.rv.dueDate <= now ? `<button type="button" class="hj-btn primary" data-an-act="review" data-topic="${escapeHtml(r.topic.id)}" data-idx="${r.idx}">Revisar</button>` : `<button type="button" class="hj-btn" data-an-act="review" data-topic="${escapeHtml(r.topic.id)}" data-idx="${r.idx}">Adiantar</button>`}</li>`).join("");
  const revCard = `<section class="hj-card"><div class="hj-card-head"><h3>Revisões</h3><span>${late.length} atrasadas · ${todayList.length} hoje · ${soon.length} nos próximos 7 dias</span></div>
    ${rows ? `<ul class="hj-list">${rows}</ul>` : `<p class="hj-empty">Nenhuma revisão marcada. As revisões (7, 15, 30 e 60 dias) entram assim que você conclui o estudo de um assunto.</p>`}
    ${list.length > 8 ? `<button type="button" class="hj-btn" data-an-act="more-reviews">${anpdAllReviews ? "Mostrar menos" : `Ver todas (${list.length})`}</button>` : ""}</section>`;

  // Onde estou errando
  const subs = ctx.a.subjects.filter((s) => s.active).map((s) => ({ s, m: anpdSubjectMetrics(s, now, ctx) }));
  const weak = subs.filter((x) => x.m.accQ !== null).sort((x, y) => x.m.accQ - y.m.accQ).slice(0, 5);
  const falling = [...anpdFallingModules(ctx).entries()].map(([id, d]) => ({ module: ctx.mods.get(id), d })).filter((x) => x.module);
  const notes = [];
  ctx.tasks.forEach((task, sid) => {
    (task.questions || []).forEach((q) => { if (q.note) notes.push({ date: q.date, title: task.title, tag: `questões ${q.correct}/${q.total}`, note: q.note }); });
    (task.recalls || []).forEach((q) => { if (q.note) notes.push({ date: q.date, title: task.title, tag: `recuperação ${q.correct}/${q.total}`, note: q.note }); });
    (task.errors || []).forEach((e) => notes.push({ date: e.date, title: task.title, tag: e.tag, note: e.note }));
  });
  notes.sort((x, y) => y.date.localeCompare(x.date));
  const errCard = `<section class="hj-card"><div class="hj-card-head"><h3>Onde estou errando</h3><span>menor acerto em questões</span></div>
    ${weak.length ? `<ul class="hj-list">${weak.map(({ s, m }) => `<li><div><b>${s.id ? "" : ""}${escapeHtml(s.title)}</b><small>${escapeHtml(ctx.mods.get(s.module) ? ctx.mods.get(s.module).name : "")} · ${m.nQ} questões</small></div><span class="an-dom ${anpdLevel(Math.round(m.accQ))}">${Math.round(m.accQ)}%</span></li>`).join("")}</ul>` : `<p class="hj-empty">Registre pelo menos ${ANPD_MIN_ITEMS} questões em um assunto para ele aparecer aqui.</p>`}
    ${falling.length ? `<p class="an-note warn">Desempenho em queda: ${falling.map((f) => `${escapeHtml(f.module.name)} (${f.d} pts)`).join(", ")}. O plano aumenta a frequência desses módulos.</p>` : ""}
    ${notes.length ? `<details class="an-errs"><summary>Caderno de erros (${notes.length})</summary><ul class="study-errors">${notes.slice(0, 12).map((n) => `<li><div class="study-errors-head"><b>${escapeHtml(n.title)}</b><span>${escapeHtml(n.tag)} · ${escapeHtml(formatDate(n.date))}</span></div><p>${escapeHtml(n.note)}</p></li>`).join("")}</ul></details>` : ""}</section>`;

  // Últimos registros e tempo
  const recs = [];
  ctx.tasks.forEach((task) => {
    (task.questions || []).forEach((q, i) => recs.push({ date: q.date, title: task.title, kind: "Questões", list: "questions", task, i, q }));
    (task.recalls || []).forEach((q, i) => recs.push({ date: q.date, title: task.title, kind: "Recuperação", list: "recalls", task, i, q }));
  });
  recs.sort((x, y) => y.date.localeCompare(x.date));
  const recCard = `<section class="hj-card"><div class="hj-card-head"><h3>Desempenho registrado</h3><button type="button" class="hj-btn primary" data-an-act="perf-new">＋ Registrar questões ou recuperação</button></div>
    ${recs.length ? `<ul class="hj-list">${recs.slice(0, 6).map((r) => `<li><div><b>${escapeHtml(r.title)}</b><small>${r.kind} · ${escapeHtml(formatDate(r.date))}</small></div><span class="an-rec-end"><span class="an-dom ${anpdLevel(Math.round((r.q.correct / r.q.total) * 100))}">${r.q.correct}/${r.q.total}</span><button type="button" class="icon-button an-rec-del" data-an-act="del-perf" data-task="${escapeHtml(r.task.id)}" data-list="${r.list}" data-idx="${r.i}" aria-label="Excluir registro ${escapeHtml(r.kind.toLowerCase())} de ${escapeHtml(r.title)}" title="Excluir registro">×</button></span></li>`).join("")}</ul>` : `<p class="hj-empty">Nada registrado ainda. O domínio só existe a partir do que você registra aqui, nas atividades do dia e nas revisões.</p>`}</section>`;
  const t7 = anpdTimeByTrack(addDaysIso(now, -6), now), t30 = anpdTimeByTrack(addDaysIso(now, -29), now);
  const maxT = Math.max(1, ...["t1", "t2", "t3"].map((t) => t30[t].minutes));
  const timeCard = `<section class="hj-card"><div class="hj-card-head"><h3>Tempo dedicado</h3><span>7 e 30 dias</span></div>
    <ul class="an-time">${ctx.a.tracks.map((t) => `<li>${anpdDot(t.id)}<b>${escapeHtml(t.short)}</b><span class="an-bar"><i style="width:${(t30[t.id].minutes / maxT) * 100}%;background:${ANPD_TRACK_COLOR[t.id]}"></i></span><small>${escapeHtml(formatMinutes(t7[t.id].minutes))} · ${escapeHtml(formatMinutes(t30[t.id].minutes))}</small></li>`).join("")}</ul></section>`;
  const head = `<div class="studies-top"><div class="studies-brand"><span class="studies-r lg">r</span><div><h2>Revisões e desempenho</h2><p>O que revisar, onde você erra e quanto tempo dedica a cada área.</p></div></div></div>`;
  return head + revCard + `<div class="hj-grid">${errCard}${recCard}</div>` + timeCard;
}

// ---------------- Diálogos ----------------
function anpdOpenDialog(title, body, onSubmit, { submit = "Salvar", extra = "" } = {}) {
  const backdrop = $("#anpdDialogBackdrop");
  const box = $("#anpdDialog");
  if (!backdrop || !box) return;
  anpdDialogSubmit = onSubmit;
  box.innerHTML = `<div class="modal-header"><h2>${escapeHtml(title)}</h2><button class="icon-button" type="button" data-an-close aria-label="Fechar">×</button></div>
    <form id="anpdDialogForm" class="an-form">${body}<div class="modal-actions an-modal-actions">${extra}<span class="an-spacer"></span><button class="secondary-button" type="button" data-an-close>Cancelar</button><button class="primary-button" type="submit">${escapeHtml(submit)}</button></div></form>`;
  backdrop.classList.remove("hidden");
  setTimeout(() => box.querySelector("input, select, textarea")?.focus(), 30);
}
function anpdCloseDialog() {
  $("#anpdDialogBackdrop")?.classList.add("hidden");
  anpdDialogSubmit = null;
}
const anpdField = (label, control, hint) => `<label class="an-field">${label}${control}${hint ? `<small>${hint}</small>` : ""}</label>`;
const anpdOptions = (list, current) => list.map(([v, l]) => `<option value="${escapeHtml(v)}"${String(v) === String(current) ? " selected" : ""}>${escapeHtml(l)}</option>`).join("");
const anpdVal = (form, name) => (form.elements[name] ? form.elements[name].value : "");

function anpdOpenSubjectDialog(subId, moduleId) {
  const a = studiesState.anpd;
  const sub = subId ? a.subjects.find((s) => s.id === subId) : null;
  const mod = a.modules.find((m) => m.id === (sub ? sub.module : moduleId));
  if (!mod) return;
  const linked = sub ? studiesState.tasks.find((t) => t.anpdSubject === sub.id) : null;
  const free = studiesState.tasks.filter((t) => !t.anpdSubject && t.kind !== "juris").sort((x, y) => x.title.localeCompare(y.title, "pt-BR"));
  const body = `
    ${anpdField("Assunto", `<input name="title" required maxlength="200" value="${escapeHtml(sub ? sub.title : "")}" />`)}
    ${anpdField("Referência normativa", `<input name="ref" maxlength="300" value="${escapeHtml(sub ? sub.ref : "")}" placeholder="Lei, artigo, resolução ou guia (só o que você conferiu)" />`)}
    <div class="an-row3">
      ${anpdField("Situação no edital", `<select name="status">${anpdOptions(anpdStatuses().map((k) => [k, ANPD_STATUS_LABEL[k]]), sub ? sub.status : "previsto")}</select>`)}
      ${anpdField("Prioridade", `<select name="priority">${anpdOptions(anpdPriorities().map((k) => [k, ANPD_PRIORITY_LABEL[k]]), sub ? sub.priority : "media")}</select>`)}
      ${anpdField("Dificuldade", `<select name="difficulty">${anpdOptions([[1, "Baixa"], [2, "Média"], [3, "Alta"]], sub ? sub.difficulty : 2)}</select>`)}
    </div>
    <div class="an-row3">
      ${anpdField("Tempo de estudo (min)", `<input name="minutes" type="number" min="0" max="240" step="5" value="${sub && sub.minutes ? sub.minutes : ""}" placeholder="automático" />`)}
      ${anpdField("Questões já cobradas", `<input name="freq" type="number" min="0" max="999" value="${sub && sub.freq !== null ? sub.freq : ""}" placeholder="não sei" />`, "só se você tiver o dado")}
    </div>
    ${sub ? (linked ? `<p class="an-note">Histórico ligado a: <b>${escapeHtml(linked.title)}</b></p>` : anpdField("Aproveitar um assunto já estudado", `<select name="link"><option value="">— não vincular —</option>${free.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml((studiesSubjectName(t.subject) || "Sem matéria") + " · " + t.title)}</option>`).join("")}</select>`, "leva as questões e revisões dele para este assunto")) : ""}
    ${sub ? `<div class="an-field"><span>Alterações normativas</span>${sub.norm.length ? `<ul class="an-normlist">${sub.norm.map((n) => `<li><b>${escapeHtml(formatDate(n.date))}</b> ${escapeHtml(n.note)}</li>`).join("")}</ul>` : `<small>Nenhuma registrada.</small>`}
      <div class="an-row3"><input name="normDate" type="date" value="${today()}" /><input name="normNote" class="an-span2" maxlength="400" placeholder="Nova alteração (ex.: nova redação do art. X)" /></div></div>` : ""}`;
  const del = sub ? `<button type="button" class="delete-button" data-an-act="del-sub" data-sub="${escapeHtml(sub.id)}">Excluir</button>` : "";
  anpdOpenDialog(sub ? "Editar assunto" : `Novo assunto em ${mod.name}`, body, (form) => {
    const title = anpdVal(form, "title").trim();
    if (!title) return false;
    const data = {
      title, ref: anpdVal(form, "ref").trim(), status: anpdVal(form, "status"), priority: anpdVal(form, "priority"),
      difficulty: Number(anpdVal(form, "difficulty")) || 2, minutes: Number(anpdVal(form, "minutes")) || 0,
      freq: anpdVal(form, "freq") === "" ? null : Math.max(0, Math.round(Number(anpdVal(form, "freq")) || 0))
    };
    let target = sub;
    if (target) Object.assign(target, data);
    else {
      const order = a.subjects.filter((s) => s.module === mod.id).reduce((mx, s) => Math.max(mx, s.order), -1) + 1;
      target = { id: makeId(), module: mod.id, norm: [], order, active: true, ...data };
      a.subjects.push(target);
    }
    const note = anpdVal(form, "normNote").trim();
    if (note) target.norm.push({ date: anpdVal(form, "normDate") || today(), note: note.slice(0, 400) });
    const link = anpdVal(form, "link");
    if (link) { const t = studiesState.tasks.find((x) => x.id === link && !x.anpdSubject); if (t) t.anpdSubject = target.id; }
    const task = studiesState.tasks.find((t) => t.anpdSubject === target.id);
    if (task) task.title = target.title;
    anpdOpenModules.add(mod.id);
    return true;
  }, { extra: del });
}

function anpdOpenModuleDialog(modId, trackId) {
  const a = studiesState.anpd;
  const mod = modId ? a.modules.find((m) => m.id === modId) : null;
  const body = `
    ${anpdField("Módulo ou disciplina", `<input name="name" required maxlength="120" value="${escapeHtml(mod ? mod.name : "")}" />`)}
    ${anpdField("Disciplina", `<input name="discipline" maxlength="80" value="${escapeHtml(mod ? mod.discipline : "")}" placeholder="Ex.: Direito Administrativo" />`)}
    <div class="an-row3">
      ${anpdField("Peso no domínio da trilha (1 a 5)", `<input name="weight" type="number" min="1" max="5" value="${mod ? mod.weight : 3}" />`)}
      <label class="an-field an-check-field"><input name="active" type="checkbox"${!mod || mod.active ? " checked" : ""} /> Módulo ativo</label>
    </div>`;
  const del = mod ? `<button type="button" class="delete-button" data-an-act="del-mod" data-mod="${escapeHtml(mod.id)}">Excluir</button>` : "";
  anpdOpenDialog(mod ? "Editar módulo" : `Novo módulo em ${anpdTrack(trackId).short}`, body, (form) => {
    const name = anpdVal(form, "name").trim();
    if (!name) return false;
    const data = { name, discipline: anpdVal(form, "discipline").trim(), weight: Math.min(5, Math.max(1, Math.round(Number(anpdVal(form, "weight")) || 3))), active: form.elements.active.checked };
    if (mod) Object.assign(mod, data);
    else a.modules.push({ id: makeId(), track: trackId, order: a.modules.filter((m) => m.track === trackId).reduce((mx, m) => Math.max(mx, m.order), -1) + 1, ...data });
    return true;
  }, { extra: del });
}

// Registro de questões ou recuperação ativa (do plano do dia ou avulso).
function anpdOpenPerfDialog({ subjectId = "", itemId = "", kind = "questoes" } = {}) {
  const ctx = anpdCtx();
  const found = itemId ? anpdPlanItem(itemId) : null;
  if (found) { subjectId = found.item.subject; kind = found.item.kind; }
  const fixed = subjectId ? ctx.a.subjects.find((s) => s.id === subjectId) : null;
  const options = ctx.a.tracks.map((t) => `<optgroup label="${escapeHtml(t.short)}">${anpdActiveModules(t.id, ctx).map((m) => anpdModuleSubjects(m.id, ctx).map((s) => `<option value="${escapeHtml(s.id)}"${s.id === subjectId ? " selected" : ""}>${escapeHtml(m.name + " · " + s.title)}</option>`).join("")).join("")}</optgroup>`).join("");
  const body = `
    ${fixed ? `<p class="an-note"><b>${escapeHtml(fixed.title)}</b></p><input type="hidden" name="subject" value="${escapeHtml(fixed.id)}" />` : anpdField("Assunto", `<select name="subject" required><option value="">Escolha…</option>${options}</select>`)}
    ${found ? `<input type="hidden" name="kind" value="${kind}" />` : anpdField("O que você fez", `<select name="kind">${anpdOptions([["questoes", "Questões resolvidas"], ["recuperacao", "Recuperação ativa (flashcards, resumo de memória)"]], kind)}</select>`)}
    <div class="an-row3">
      ${anpdField(kind === "recuperacao" ? "Itens revisados" : "Feitas", `<input name="total" type="number" min="1" max="500" required inputmode="numeric" />`)}
      ${anpdField(kind === "recuperacao" ? "Lembrados" : "Certas", `<input name="correct" type="number" min="0" max="500" required inputmode="numeric" />`)}
      ${found ? "" : anpdField("Tempo (min)", `<input name="minutes" type="number" min="0" max="480" step="5" placeholder="opcional" />`)}
    </div>
    ${anpdField("O que você errou ou esqueceu? (opcional, vai para o caderno de erros)", `<textarea name="note" maxlength="400"></textarea>`)}`;
  anpdOpenDialog(kind === "recuperacao" ? "Registrar recuperação ativa" : "Registrar desempenho", body, (form) => {
    const sid = anpdVal(form, "subject");
    const k = anpdVal(form, "kind") || kind;
    const ok = k === "recuperacao"
      ? anpdRecordRecall(sid, anpdVal(form, "total"), anpdVal(form, "correct"), anpdVal(form, "note"), itemId, Number(anpdVal(form, "minutes")))
      : anpdRecordQuestions(sid, anpdVal(form, "total"), anpdVal(form, "correct"), anpdVal(form, "note"), itemId, Number(anpdVal(form, "minutes")));
    if (!ok) { showToast("Confira os números: as certas não podem passar das feitas."); return false; }
    showToast("Desempenho registrado. O Mapa de Domínio foi atualizado.");
    return "saved";
  });
}

function anpdReadConfig() {
  const a = studiesState.anpd;
  const n = (id, dflt) => { const v = Number($("#" + id)?.value); return Number.isFinite(v) ? v : dflt; };
  const c = a.config;
  c.minutesByWeekday = c.minutesByWeekday.map((v, d) => Math.max(0, Math.min(720, Math.round(n("anpdMin" + d, v)))));
  ["t1", "t2", "t3"].forEach((t) => {
    c.timeShare[t] = Math.max(0, Math.min(100, n("anpdShare" + t, c.timeShare[t])));
    c.readyWeight[t] = Math.max(0, Math.min(100, n("anpdWeight" + t, c.readyWeight[t])));
    const name = ($("#anpdName" + t)?.value || "").trim();
    const tr = a.tracks.find((x) => x.id === t);
    if (name && tr) tr.short = name.slice(0, 40);
  });
  c.reviewCapPct = Math.max(5, Math.min(70, Math.round(n("anpdCap", c.reviewCapPct))));
  c.minCoveragePct = Math.max(5, Math.min(100, Math.round(n("anpdCov", c.minCoveragePct))));
  c.minSubjects = Math.max(1, Math.min(50, Math.round(n("anpdMinSub", c.minSubjects))));
  if (!["t1", "t2", "t3"].some((t) => c.timeShare[t] > 0)) c.timeShare = anpdDefaultConfig().timeShare;
  if (!["t1", "t2", "t3"].some((t) => c.readyWeight[t] > 0)) c.readyWeight = anpdDefaultConfig().readyWeight;
}

// ---------------- Eventos ----------------
function anpdAfterChange(message) {
  saveStudies();
  renderStudies();
  if (currentView !== "studies" && typeof render === "function") render();
  if (message) showToast(message);
}
function onAnpdClick(e) {
  const tabRow = e.target.closest("[data-an-tab]");
  const slotBtn = e.target.closest("[data-an-slot]");
  const tomorrowBtn = e.target.closest("[data-an-tomorrow]");
  if (tomorrowBtn) {
    const it = anpdMoveToTomorrow(tomorrowBtn.dataset.anTomorrow);
    return anpdAfterChange(it ? `"${it.title}" foi para amanhã.` : "");
  }
  if (slotBtn) {
    const it = anpdSetItemSlot(slotBtn.dataset.id, slotBtn.dataset.anSlot);
    return anpdAfterChange(it && it.slot ? `"${it.title}" foi para ${anpdSlotName(it.slot)}.` : "");
  }
  const el = e.target.closest("[data-an-act]");
  if (!el && tabRow) return setStudiesTab(tabRow.dataset.anTab);
  if (!el) return;
  const d = el.dataset;
  const a = studiesState.anpd;
  switch (d.anAct) {
    case "study": return anpdCompleteStudy(d.id);
    case "undo": {
      const found = anpdPlanItem(d.id);
      if (!found) return;
      const what = found.item.kind === "estudo" && found.item.stage !== "reforco" ? " Ele volta para fazer e sai das revisões." : " Ele volta para fazer.";
      if (!confirm(`Desmarcar "${found.item.title}"?${what}`)) return;
      const res = anpdUndoItem(d.id);
      return anpdAfterChange(res ? `"${res.item.title}" desmarcado${res.leftReviews ? ". As revisões já feitas foram mantidas." : ": voltou para fazer."}` : "");
    }
    case "perf": return anpdOpenPerfDialog({ itemId: d.id });
    case "perf-new": return anpdOpenPerfDialog({ subjectId: d.sub || "" });
    case "review": return openCompleteReviewModal(d.topic, Number(d.idx));
    case "open": {
      const sub = a.subjects.find((s) => s.id === d.sub);
      if (sub) openStudiesModal(anpdEnsureTask(sub));
      return;
    }
    case "pin": {
      const it = anpdPinToday(d.sub);
      return anpdAfterChange(it ? `"${it.title}" entrou no plano de hoje.` : "");
    }
    case "regen": return (anpdRegenerateToday(), anpdAfterChange("Plano de hoje atualizado: o que já foi feito ficou."));
    case "more-reviews": anpdAllReviews = !anpdAllReviews; return renderStudies();
    case "edit-sub": return anpdOpenSubjectDialog(d.sub);
    case "add-sub": return anpdOpenSubjectDialog("", d.mod);
    case "edit-mod": return anpdOpenModuleDialog(d.mod);
    case "add-mod": return anpdOpenModuleDialog("", d.track);
    case "del-perf": {
      const task = studiesState.tasks.find((t) => t.id === d.task);
      const list = task && (d.list === "questions" || d.list === "recalls") ? task[d.list] : null;
      const rec = list ? list[Number(d.idx)] : null;
      if (!rec || !confirm(`Excluir o registro ${rec.correct}/${rec.total} (${d.list === "recalls" ? "recuperação" : "questões"}) de "${task.title}", de ${formatDate(rec.date)}?`)) return;
      task[d.list] = list.filter((_, i) => i !== Number(d.idx));
      return anpdAfterChange("Registro excluído. O Mapa de Domínio foi recalculado.");
    }
    case "del-sub": {
      const sub = a.subjects.find((s) => s.id === d.sub);
      if (!sub || !confirm(`Excluir "${sub.title}" da matriz? O histórico de estudo (questões e revisões) continua guardado.`)) return;
      a.subjects = a.subjects.filter((s) => s.id !== sub.id);
      if (!a.removed.includes(sub.id)) a.removed.push(sub.id);
      a.plan && Object.values(a.plan).forEach((p) => { p.items = p.items.filter((it) => it.done || it.subject !== sub.id); });
      anpdCloseDialog();
      return anpdAfterChange("Assunto excluído da matriz.");
    }
    case "del-mod": {
      const mod = a.modules.find((m) => m.id === d.mod);
      const subs = a.subjects.filter((s) => s.module === d.mod);
      if (!mod || !confirm(`Excluir o módulo "${mod.name}" e seus ${plural(subs.length, "assunto", "assuntos")} da matriz? O histórico de estudo continua guardado. Para só esconder, desmarque "Módulo ativo".`)) return;
      subs.forEach((s) => { if (!a.removed.includes(s.id)) a.removed.push(s.id); });
      if (!a.removed.includes(mod.id)) a.removed.push(mod.id);
      a.subjects = a.subjects.filter((s) => s.module !== mod.id);
      a.modules = a.modules.filter((m) => m.id !== mod.id);
      anpdCloseDialog();
      return anpdAfterChange("Módulo excluído da matriz.");
    }
    case "save-config": {
      anpdReadConfig();
      anpdRegenerateToday(a.config.minutesByWeekday[anpdWeekdayOf(today())]);
      return anpdAfterChange("Ajustes salvos e plano de hoje refeito (o que já foi feito ficou).");
    }
    case "restore-seed": {
      a.removed = [];
      anpdEnsureSeed();
      return anpdAfterChange("Assuntos da matriz inicial restaurados.");
    }
  }
}

// ---------------- Cronograma na tela Hoje ----------------
function anpdSlotName(slot) {
  const b = (typeof routineBlocksFor === "function" ? routineBlocksFor(today()) : []).find((x) => x.id === slot);
  return b ? b.name : slot;
}
function anpdSetItemSlot(id, slot) {
  const plan = anpdPlanDay(today());
  const it = plan && plan.items.find((x) => x.id === id);
  if (!it) return null;
  it.slot = it.slot === slot ? "" : slot;
  return it;
}
// Soltar num bloco põe a atividade nele (e tira a hora se ela não cabe no bloco).
function anpdAssignSlot(id, slot) {
  const plan = anpdPlanDay(today());
  const it = plan && plan.items.find((x) => x.id === id);
  if (!it) return null;
  it.slot = slot;
  if (it.time) {
    const b = routineBlocksFor(today()).find((x) => x.id === slot);
    if (!slot || (b && !(it.time >= b.start && it.time < b.end))) it.time = "";
  }
  return it;
}
function anpdActionHtml(it, ctx) {
  const topic = it.kind === "revisao" ? ctx.topics.get(it.topicId) : null;
  if (it.kind === "estudo") return `data-an-act="study" data-id="${escapeHtml(it.id)}"`;
  if (it.kind === "revisao") return topic ? `data-an-act="review" data-topic="${escapeHtml(topic.id)}" data-idx="${it.reviewIdx}"` : "";
  return `data-an-act="perf" data-id="${escapeHtml(it.id)}"`;
}
// Um bloco do cronograma: ✓ abre o registro certo (concluir estudo, questões, revisão).
function anpdRoutineItemHtml(it, ctx, blocks, { compact = false } = {}) {
  const mod = ctx.mods.get(it.module);
  const act = it.done ? `data-an-act="undo" data-id="${escapeHtml(it.id)}"` : anpdActionHtml(it, ctx);
  const perf = it.done && it.perf ? ` · ${it.perf.correct}/${it.perf.total}` : "";
  const id = escapeHtml(it.id);
  const chips = it.done || compact ? "" : `<div class="rt-chips">${blocks.map((b) =>
    `<button type="button" class="rt-${b.id}${it.slot === b.id ? " on" : ""}" data-an-slot="${b.id}" data-id="${id}" aria-pressed="${it.slot === b.id}">${escapeHtml(b.short)}</button>`).join("")}</div>`;
  // Horário livre (qualquer hora do dia) e adiar para amanhã.
  const when = it.done ? "" : `<div class="an-when">
      <label>⏰ <input type="time" data-an-time="${id}" value="${escapeHtml(it.time || "")}" aria-label="Horário de ${escapeHtml(it.title)}" /></label>
      <button type="button" class="rt-mini an-tomorrow" data-an-tomorrow="${id}" title="Remarcar para amanhã" aria-label="Remarcar ${escapeHtml(it.title)} para amanhã">Amanhã ›</button>
    </div>`;
  return `<li class="crt-block an-rt t-${it.track}${it.done ? " done" : ""}"${it.done ? "" : ` draggable="true" data-an-drag="${id}"`}>
    <button type="button" class="cr-check" ${act} aria-pressed="${it.done}" aria-label="${it.done ? "Desmarcar" : "Registrar"}: ${escapeHtml(it.title)}"${it.done ? ` title="Desmarcar"` : ""}${act ? "" : " disabled"}>✓</button>
    <div class="crt-body">
      <small>${it.time && !it.done ? `<span class="an-time">${escapeHtml(it.time)}</span> · ` : ""}${escapeHtml(ANPD_KIND_LABEL[it.kind])} · ${it.minutes} min${escapeHtml(perf)}${mod ? " · " + escapeHtml(mod.name) : ""}</small>
      <b>${escapeHtml(it.title)}</b>
      ${it.reason && !it.done ? `<small class="an-note">${escapeHtml(it.reason)}</small>` : ""}
      ${chips}${when}
    </div>
  </li>`;
}
function anpdRoutineHtml() {
  anpdPrepare();
  const ctx = anpdCtx();
  const plan = anpdPlanDay(ctx.now);
  const blocks = routineBlocksFor(ctx.now);
  if (!plan || !plan.items.length) {
    return `<div class="cr-today crt-routine"><div class="day-studies-head"><span aria-hidden="true">🗓</span> <strong>Cronograma de hoje</strong></div>
      <p class="rt-empty">${plan && plan.minutes ? "Nada pendente para hoje." : "Dia sem tempo de estudo reservado."}</p></div>`;
  }
  const items = anpdSortItems(plan.items);
  const done = items.filter((i) => i.done).length;
  return `<div class="cr-today crt-routine">
    <div class="day-studies-head"><span aria-hidden="true">🗓</span> <strong>Cronograma de hoje</strong><span class="crt-count">${done} de ${plural(items.length, "bloco", "blocos")}</span></div>
    <p class="crt-hint">Arraste um bloco para Manhã, Trabalho ou Noite, ou escolha a hora no ⏰. Não deu? Toque em Amanhã. O ✓ abre o registro do que foi estudado.</p>
    <ol class="crt-list">${items.map((it) => anpdRoutineItemHtml(it, ctx, blocks)).join("")}</ol>
  </div>`;
}
// Itens já encaixados num bloco da rotina (Manhã, Trabalho, Noite…).
function anpdBlockItemsHtml(slot) {
  const plan = anpdPlanDay(today());
  if (!plan) return "";
  const list = plan.items.filter((it) => it.slot === slot);
  if (!list.length) return "";
  const ctx = anpdCtx();
  return `<ol class="crt-list an-rt-block">${list.map((it) => anpdRoutineItemHtml(it, ctx, [], { compact: true })).join("")}</ol>`;
}

function initAnpdPlatform() {
  const panel = $("#studiesPanelAnpd");
  if (!panel) return;
  panel.addEventListener("click", onAnpdClick);
  // Tela Hoje: o quadro "Estudo de hoje" e os blocos usam os mesmos botões.
  document.addEventListener("click", (e) => {
    if (e.target.closest("#studiesPanelAnpd")) return;
    if (e.target.closest(".rt-study, .rt-block") && e.target.closest("[data-an-act], [data-an-slot], [data-an-tomorrow]")) onAnpdClick(e);
  });
  // Horário livre: vale também para quem não usa arrastar.
  document.addEventListener("change", (e) => {
    const input = e.target.closest && e.target.closest("[data-an-time]");
    if (!input) return;
    const it = anpdSetItemTime(input.dataset.anTime, input.value);
    anpdAfterChange(it && it.time ? `"${it.title}" às ${it.time}${it.slot ? ", em " + anpdSlotName(it.slot) : ""}.` : "");
  });
  // Arrastar um bloco do cronograma para Manhã/Trabalho/Noite (ou de volta ao quadro).
  let dragId = null;
  const clearDrop = () => document.querySelectorAll(".an-drop").forEach((n) => n.classList.remove("an-drop"));
  const dropTarget = (el) => {
    if (!dragId || !el || !el.closest || !routineUsesLayout()) return null;
    const block = el.closest(".rt-block");
    if (block) return { el: block, slot: block.dataset.block };
    const study = el.closest(".rt-study");
    return study ? { el: study, slot: "" } : null;
  };
  document.addEventListener("dragstart", (e) => {
    const row = e.target.closest && e.target.closest("[data-an-drag]");
    if (!row) return;
    dragId = row.dataset.anDrag;
    row.classList.add("dragging");
    e.dataTransfer.setData("application/x-ritmo-an", dragId);
    e.dataTransfer.effectAllowed = "move";
  });
  document.addEventListener("dragover", (e) => {
    const t = dropTarget(e.target);
    if (!t) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (!t.el.classList.contains("an-drop")) { clearDrop(); t.el.classList.add("an-drop"); }
  });
  document.addEventListener("drop", (e) => {
    const t = dropTarget(e.target);
    const id = dragId;
    dragId = null;
    clearDrop();
    if (!t || !id) return;
    e.preventDefault();
    const it = anpdAssignSlot(id, t.slot);
    anpdAfterChange(it ? (it.slot ? `"${it.title}" foi para ${anpdSlotName(it.slot)}.` : `"${it.title}" voltou para o quadro do estudo.`) : "");
  });
  document.addEventListener("dragend", () => {
    document.querySelectorAll("[data-an-drag].dragging").forEach((n) => n.classList.remove("dragging"));
    dragId = null;
    clearDrop();
  });
  panel.addEventListener("keydown", (e) => {
    const row = e.target.closest("tr[data-an-tab]");
    if (row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setStudiesTab(row.dataset.anTab); }
  });
  panel.addEventListener("change", (e) => {
    if (e.target.id === "anpdOnlyData") { anpdMapsOnlyData = e.target.checked; renderStudies(); }
    if (e.target.id === "anpdTodayMinutes") {
      const v = Math.max(0, Math.min(720, Math.round(Number(e.target.value) || 0)));
      anpdRegenerateToday(v);
      anpdAfterChange("Plano de hoje refeito para " + formatMinutes(v) + ".");
    }
  });
  // <details> não propaga "toggle": a captura guarda quais módulos estão abertos.
  panel.addEventListener("toggle", (e) => {
    const id = e.target.dataset && e.target.dataset.anMod;
    if (!id) return;
    if (e.target.open) anpdOpenModules.add(id); else anpdOpenModules.delete(id);
  }, true);
  const backdrop = $("#anpdDialogBackdrop");
  backdrop?.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-an-close]")) return anpdCloseDialog();
    const del = e.target.closest("[data-an-act]");
    if (del) onAnpdClick(e);
  });
  $("#anpdDialog")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!anpdDialogSubmit) return;
    const result = anpdDialogSubmit(e.target);
    if (!result) return;
    anpdCloseDialog();
    if (result === "saved") { renderStudies(); return; }
    anpdAfterChange("Salvo.");
  });
}
initAnpdPlatform();
