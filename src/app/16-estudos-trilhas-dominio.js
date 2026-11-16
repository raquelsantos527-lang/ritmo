// ==================== Estudos · Preparação ANPD · Domínio ====================
// Mapas de Domínio (um por trilha) e indicador geral de preparação. Tudo é
// calculado a partir do que foi de fato registrado — questões, recuperações
// ativas e revisões de cada assunto —, nunca de valores de exemplo. Assunto sem
// histórico suficiente fica sem percentual.
//
// Domínio de um assunto = média ponderada dos componentes que têm dados:
//   Questões e aplicação prática ........ 40%  acerto nas questões (mín. 5 questões)
//   Recuperação ativa ................... 25%  acerto nas recuperações (mín. 5 itens)
//   Desempenho nas revisões ............. 25%  "como foi" das revisões (bem 100, mais ou menos 60, fui mal 20)
//   Retenção ao longo do tempo .......... 10%  desempenho nas revisões de 7 dias ou mais, reduzido
//                                              por revisão atrasada ou por muito tempo sem revisar
// Registros mais novos pesam mais (meia-vida de 90 dias). Só há domínio com 2 ou
// mais componentes com dados; os pesos dos que faltam são redistribuídos entre
// os que existem (e o assunto mostra de quantos componentes veio).
const ANPD_COMP_WEIGHTS = { q: 40, r: 25, v: 25, t: 10 };
const ANPD_COMP_NAMES = { q: "Questões e aplicação prática", r: "Recuperação ativa", v: "Desempenho nas revisões", t: "Retenção ao longo do tempo" };
const ANPD_GRADE_SCORE = { bem: 100, medio: 60, mal: 20 };
const ANPD_MIN_ITEMS = 5;
const ANPD_HALF_LIFE_DAYS = 90;
const ANPD_PRIORITY_WEIGHT = { alta: 3, media: 2, baixa: 1 };

function anpdCfg() { return studiesState.anpd.config; }

// Fotografia dos dados usados nos cálculos (evita procurar tarefa por tarefa).
function anpdCtx() {
  const a = studiesState.anpd;
  const tasks = new Map();
  studiesState.tasks.forEach((t) => { if (t.anpdSubject) tasks.set(t.anpdSubject, t); });
  const topics = new Map(studiesState.reviewTopics.map((t) => [t.id, t]));
  const touch = new Map();
  Object.entries(a.plan).forEach(([day, p]) => p.items.forEach((it) => {
    if (!it.done || !it.subject) return;
    const d = it.doneAt || day;
    if (!touch.get(it.subject) || touch.get(it.subject) < d) touch.set(it.subject, d);
  }));
  return { a, tasks, topics, touch, mods: new Map(a.modules.map((m) => [m.id, m])), now: today() };
}

function anpdDayDiff(fromIso, toIso) {
  return Math.round((dateOfIsoSafe(toIso) - dateOfIsoSafe(fromIso)) / 86400000);
}
function anpdLocalDate(value) {
  if (!value) return "";
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(value);
  return isNaN(d) ? "" : toIsoDate(d);
}
function anpdRecency(date, asOf) {
  return Math.pow(0.5, Math.max(0, anpdDayDiff(date, asOf)) / ANPD_HALF_LIFE_DAYS);
}
// Acerto (0–100) de registros { date, total, correct } até `asOf`, com os mais novos pesando mais.
function anpdRecordsScore(records, asOf) {
  let n = 0, wt = 0, wc = 0, last = "";
  (records || []).forEach((q) => {
    if (!q.date || q.date > asOf) return;
    const w = anpdRecency(q.date, asOf);
    n += q.total; wt += w * q.total; wc += w * q.correct;
    if (q.date > last) last = q.date;
  });
  return { n, score: n >= ANPD_MIN_ITEMS && wt > 0 ? (wc / wt) * 100 : null, last };
}
function anpdReviewScore(review) {
  if (review.grade && ANPD_GRADE_SCORE[review.grade] !== undefined) return ANPD_GRADE_SCORE[review.grade];
  const m = String(review.score || "").match(/^(\d+)\s*\/\s*(\d+)$/);
  return m && Number(m[2]) > 0 ? (Number(m[1]) / Number(m[2])) * 100 : null;
}

// Desempenho de um assunto em uma data. Sem tarefa ligada, não há histórico.
function anpdSubjectMetrics(sub, asOf, ctx) {
  asOf = asOf || ctx.now;
  const task = ctx.tasks.get(sub.id) || null;
  const topic = task && task.reviewTopicId ? ctx.topics.get(task.reviewTopicId) || null : null;
  const out = { task, topic, comps: { q: null, r: null, v: null, t: null }, domain: null, parts: 0, nQ: 0, accQ: null, nR: 0, last: "", trendDelta: null };
  if (!task) return out;
  const q = anpdRecordsScore(task.questions, asOf);
  const r = anpdRecordsScore(task.recalls, asOf);
  out.nQ = q.n; out.accQ = q.score; out.nR = r.n;
  out.comps.q = q.score;
  out.comps.r = r.score;
  let last = q.last > r.last ? q.last : r.last;
  // Revisões feitas até a data.
  const done = (topic ? topic.reviews : []).map((rv) => ({ rv, at: rv.done ? anpdLocalDate(rv.completedAt) : "" }))
    .filter((x) => x.rv.done && x.at && x.at <= asOf);
  const scored = done.map((x) => ({ ...x, s: anpdReviewScore(x.rv), w: anpdRecency(x.at, asOf) })).filter((x) => x.s !== null);
  if (scored.length) {
    const sw = scored.reduce((t, x) => t + x.w, 0);
    out.comps.v = scored.reduce((t, x) => t + x.s * x.w, 0) / sw;
    const long = scored.filter((x) => Number(x.rv.dayOffset) >= 7);
    if (long.length) {
      const lw = long.reduce((t, x) => t + x.w, 0);
      let ret = long.reduce((t, x) => t + x.s * x.w, 0) / lw;
      // Revisão vencida e não feita (na data): o que foi aprendido está esquecendo.
      const overdue = (topic.reviews).filter((rv) => rv.dueDate && rv.dueDate < asOf && !(rv.done && anpdLocalDate(rv.completedAt) <= asOf))
        .map((rv) => anpdDayDiff(rv.dueDate, asOf));
      const lastDone = done.reduce((m, x) => (x.at > m ? x.at : m), "");
      if (overdue.length) ret *= Math.max(0.6, 1 - Math.max(...overdue) / 90);
      else if (lastDone && !topic.reviews.some((rv) => !rv.done)) ret *= Math.max(0.7, 1 - Math.max(0, anpdDayDiff(lastDone, asOf) - 30) / 200);
      out.comps.t = ret;
    }
    const lastRev = done.reduce((m, x) => (x.at > m ? x.at : m), "");
    if (lastRev > last) last = lastRev;
  }
  const plan = ctx.touch.get(sub.id) || "";
  if (plan && plan <= asOf && plan > last) last = plan;
  out.last = last;
  let wsum = 0, vsum = 0;
  Object.keys(ANPD_COMP_WEIGHTS).forEach((k) => {
    if (out.comps[k] === null) return;
    out.parts++;
    wsum += ANPD_COMP_WEIGHTS[k];
    vsum += ANPD_COMP_WEIGHTS[k] * out.comps[k];
  });
  out.domain = out.parts >= 2 ? Math.round(vsum / wsum) : null;
  // Tendência: acerto dos últimos 30 dias contra o período anterior (questões e recuperações juntas).
  const pool = [...(task.questions || []), ...(task.recalls || [])].filter((x) => x.date <= asOf);
  const cut = addDaysIso(asOf, -30);
  const agg = (list) => list.reduce((t, x) => ({ n: t.n + x.total, c: t.c + x.correct }), { n: 0, c: 0 });
  const recent = agg(pool.filter((x) => x.date > cut)), prior = agg(pool.filter((x) => x.date <= cut));
  if (recent.n >= ANPD_MIN_ITEMS && prior.n >= ANPD_MIN_ITEMS) out.trendDelta = Math.round((recent.c / recent.n - prior.c / prior.n) * 100);
  return out;
}

// Etapa em que o assunto está: o que falta fazer (ver 16-estudos-trilhas-plano.js).
function anpdNextStep(task, topic) {
  if (!task) return { kind: "estudo", stage: "conhecimento", label: "Não iniciado" };
  const keys = ["conhecimento", "reconhecimento", "solidificacao"];
  const stage = keys.find((k) => !studyStageDone(task, k));
  if (stage === "conhecimento") return { kind: "estudo", stage, label: studyTaskStarted(task) ? "Em estudo" : "Não iniciado" };
  if (stage === "reconhecimento") return { kind: "recuperacao", stage, label: "Falta a recuperação ativa" };
  if (stage === "solidificacao") return { kind: "questoes", stage, label: "Faltam as questões" };
  const pending = topic ? topic.reviews.find((r) => !r.done) : null;
  if (pending) return { kind: "revisao", stage: "", label: pending.dueDate < today() ? `Revisão ${pending.stage} atrasada` : `Próxima revisão: ${pending.stage}` };
  return { kind: "concluido", stage: "", label: "Etapas e revisões concluídas" };
}

function anpdSubjectWeight(sub) { return ANPD_PRIORITY_WEIGHT[sub.priority] || 2; }
function anpdActiveModules(trackId, ctx) {
  return ctx.a.modules.filter((m) => m.track === trackId && m.active).sort((x, y) => x.order - y.order);
}
function anpdModuleSubjects(moduleId, ctx) {
  return ctx.a.subjects.filter((s) => s.module === moduleId && s.active).sort((x, y) => x.order - y.order);
}

// Relatório de uma trilha: módulos, assuntos, domínio e cobertura.
function anpdTrackReport(trackId, asOf, ctx) {
  ctx = ctx || anpdCtx();
  asOf = asOf || ctx.now;
  const cfg = ctx.a.config;
  let wAll = 0, wData = 0, vsum = 0, nData = 0, nTotal = 0;
  const modules = anpdActiveModules(trackId, ctx).map((module) => {
    const subjects = anpdModuleSubjects(module.id, ctx).map((subject) => ({ subject, m: anpdSubjectMetrics(subject, asOf, ctx) }));
    let mw = 0, mv = 0, mdata = 0;
    subjects.forEach(({ subject, m }) => {
      const w = anpdSubjectWeight(subject);
      wAll += w * module.weight; nTotal++;
      if (m.domain === null) return;
      mdata++; mw += w; mv += w * m.domain;
      wData += w * module.weight; vsum += w * module.weight * m.domain; nData++;
    });
    return { module, subjects, nData: mdata, nTotal: subjects.length, domain: mw ? Math.round(mv / mw) : null };
  });
  const coverage = wAll ? wData / wAll : 0;
  const domain = wData ? Math.round(vsum / wData) : null;
  const sufficient = domain !== null && nData >= cfg.minSubjects && coverage * 100 >= cfg.minCoveragePct;
  return { trackId, modules, domain, coverage, nData, nTotal, sufficient };
}

// Indicador geral: só existe com dados suficientes nas três trilhas.
function anpdOverall(asOf, ctx) {
  ctx = ctx || anpdCtx();
  const a = ctx.a;
  const tracks = a.tracks.map((t) => ({ ...t, ...anpdTrackReport(t.id, asOf, ctx), weight: a.config.readyWeight[t.id] || 0 }));
  const lacking = tracks.filter((t) => !t.sufficient);
  const ready = lacking.length === 0 && tracks.some((t) => t.weight > 0);
  const wsum = tracks.reduce((s, t) => s + t.weight, 0);
  const value = ready && wsum ? Math.round(tracks.reduce((s, t) => s + t.weight * t.domain, 0) / wsum) : null;
  const rated = tracks.filter((t) => t.domain !== null);
  const strongest = rated.length > 1 ? rated.reduce((b, t) => (t.domain > b.domain ? t : b)) : null;
  const weakest = rated.length > 1 ? rated.reduce((b, t) => (t.domain < b.domain ? t : b)) : null;
  return { tracks, ready, value, lacking, strongest, weakest, gap: strongest && weakest ? strongest.domain - weakest.domain : 0 };
}

// Evolução: o mesmo cálculo refeito com os registros até 30 e 90 dias atrás.
function anpdEvolution(ctx) {
  ctx = ctx || anpdCtx();
  const at = (days) => anpdOverall(addDaysIso(ctx.now, -days), ctx);
  const now = anpdOverall(ctx.now, ctx), d30 = at(30), d90 = at(90);
  const delta = (cur, past) => (cur !== null && past !== null ? cur - past : null);
  const rows = now.tracks.map((t, i) => {
    const p30 = d30.tracks[i], p90 = d90.tracks[i];
    const ok = (p) => p.nData >= 3 && t.nData >= 3;
    return { id: t.id, now: t.domain, d30: ok(p30) ? delta(t.domain, p30.domain) : null, d90: ok(p90) ? delta(t.domain, p90.domain) : null };
  });
  return { now, rows, overall30: delta(now.value, d30.value), overall90: delta(now.value, d90.value) };
}

// Assuntos que mais precisam de atenção (com dados): pouco domínio, revisão
// atrasada, queda recente ou muito tempo sem revisar, ponderados pela prioridade.
function anpdAttention(limit, ctx) {
  ctx = ctx || anpdCtx();
  const now = ctx.now;
  const rows = [];
  ctx.a.subjects.forEach((subject) => {
    const module = ctx.mods.get(subject.module);
    if (!subject.active || !module || !module.active) return;
    const m = anpdSubjectMetrics(subject, now, ctx);
    const overdue = m.topic ? m.topic.reviews.filter((r) => !r.done && r.dueDate && r.dueDate < now).length : 0;
    if (m.domain === null && !overdue) return;
    const stale = m.last ? Math.min(1, Math.max(0, anpdDayDiff(m.last, now) - 21) / 60) : 0;
    const falling = m.trendDelta !== null && m.trendDelta <= -10 ? 1 : 0;
    const low = m.domain === null ? 0.4 : 1 - m.domain / 100;
    const score = (anpdSubjectWeight(subject) / 3) * (0.55 * low + 0.2 * Math.min(1, overdue / 2) + 0.15 * stale + 0.1 * falling);
    const reasons = [];
    if (m.domain !== null && m.domain < 70) reasons.push(`domínio ${m.domain}%`);
    if (overdue) reasons.push(overdue === 1 ? "1 revisão atrasada" : `${overdue} revisões atrasadas`);
    if (falling) reasons.push(`caindo (${m.trendDelta} pontos)`);
    if (stale >= 0.5) reasons.push(`${anpdDayDiff(m.last, now)} dias sem estudar`);
    if (!reasons.length) return;
    rows.push({ subject, module, track: module.track, m, score, reasons });
  });
  return rows.sort((x, y) => y.score - x.score).slice(0, limit || 5);
}
