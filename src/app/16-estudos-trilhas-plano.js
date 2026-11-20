// ==================== Estudos · Preparação ANPD · Cronograma integrado ====================
// Um só cronograma diário para as três trilhas. O dia é montado assim:
//  1. Tempo disponível do dia (por dia da semana, editável).
//  2. Revisões vencidas entram primeiro, num espaço reservado (teto % do dia, e
//     o dobro se houver muitas atrasadas) — revisão nunca conta como conteúdo novo.
//  3. O tempo que sobra é repartido entre as trilhas pelos percentuais (60/30/10,
//     editáveis); o tempo que a trilha já gastou com revisões sai da parte dela.
//  4. Em cada trilha, as atividades candidatas são ordenadas por uma nota que
//     equilibra importância, domínio atual, tempo sem estudar, desempenho em
//     questões (e queda recente); há uma cota para manutenção do que já é dominado.
//  5. Se sobrar tempo (trilha sem candidatos), ele é usado pelas melhores
//     atividades das outras trilhas. A quantidade de atividades é o que couber.
// O plano de hoje é gravado (não muda sozinho durante o dia nem duplica);
// os dias seguintes são só previsão, recalculada a cada abertura.
const ANPD_KIND_LABEL = { estudo: "Estudar", recuperacao: "Recuperação ativa", questoes: "Questões", revisao: "Revisão" };
const ANPD_REVIEW_MINUTES = 15;
const ANPD_MIN_BLOCK = 15;

function anpdWeekdayOf(iso) { return dateOfIsoSafe(iso).getDay(); }
function anpdMinutesOn(iso) { return anpdCfg().minutesByWeekday[anpdWeekdayOf(iso)] || 0; }
function anpdModuleOf(id, ctx) { return ctx.mods.get(id) || null; }

// Minutos de cada tipo de atividade de um assunto.
function anpdItemMinutes(sub, module, kind, reinforce) {
  if (kind === "revisao") return ANPD_REVIEW_MINUTES;
  if (reinforce === "manutencao") return 15;
  if (kind === "estudo") return sub.minutes || (module && module.track === "t3" ? 30 : ({ 1: 35, 2: 45, 3: 60 })[sub.difficulty] || 45);
  if (kind === "recuperacao") return 20;
  return sub.difficulty === 3 ? 30 : 25;
}

// Cria (ou acha) a tarefa de Estudos que guarda o histórico do assunto.
function anpdEnsureTask(sub) {
  let task = studiesState.tasks.find((t) => t.anpdSubject === sub.id);
  if (task) return task;
  const module = studiesState.anpd.modules.find((m) => m.id === sub.module);
  // Tarefa antiga com o mesmo título e sem ligação: aproveita o histórico em vez de duplicar.
  const key = normalizeSearchText(sub.title);
  task = studiesState.tasks.find((t) => !t.anpdSubject && t.kind !== "juris" && normalizeSearchText(t.title) === key);
  if (task) { task.anpdSubject = sub.id; return task; }
  task = {
    id: makeId(), title: sub.title, subject: ensureStudySubject((module && module.name) || "Preparação ANPD"),
    date: "", done: false, createdAt: Date.now(), planId: "", examId: "", reviewTopicId: "", notes: "",
    questions: [], recalls: [], anpdSubject: sub.id,
    stages: {
      conhecimento: [{ text: "Leitura da norma e do material (videoaula)", done: false }],
      reconhecimento: [{ text: "Recuperação ativa: resumo de memória ou flashcards", done: false }],
      solidificacao: [{ text: "Resolver questões", done: false }]
    }
  };
  studiesState.tasks.push(task);
  return task;
}

// ---- Nota de cada candidato ----
function anpdPriorityNorm(p) { return p === "alta" ? 1 : p === "baixa" ? 0.3 : 0.6; }

// Módulos em que o acerto dos últimos 30 dias caiu em relação ao período anterior.
function anpdFallingModules(ctx) {
  const falling = new Map();
  const cut = addDaysIso(ctx.now, -30);
  ctx.a.modules.forEach((module) => {
    let rn = 0, rc = 0, pn = 0, pc = 0;
    ctx.a.subjects.filter((s) => s.module === module.id).forEach((s) => {
      const t = ctx.tasks.get(s.id);
      if (!t) return;
      [...(t.questions || []), ...(t.recalls || [])].forEach((x) => {
        if (x.date > cut) { rn += x.total; rc += x.correct; } else { pn += x.total; pc += x.correct; }
      });
    });
    if (rn >= 10 && pn >= 10) {
      const delta = Math.round((rc / rn - pc / pn) * 100);
      if (delta <= -8) falling.set(module.id, delta);
    }
  });
  return falling;
}

// Candidatas de uma trilha para um dia (no máximo uma por assunto).
function anpdCandidates(trackId, iso, ctx, extra) {
  const { sim, taken, falling, maxFreq } = extra;
  const order = [];
  anpdActiveModules(trackId, ctx).forEach((module) => anpdModuleSubjects(module.id, ctx).forEach((s) => order.push({ s, module })));
  const list = [];
  order.forEach(({ s, module }, pos) => {
    if (taken.has(s.id)) return;
    const m = anpdSubjectMetrics(s, iso, ctx);
    const simStep = sim && sim.stage.get(s.id);
    const step = simStep || anpdNextStep(m.task, m.topic);
    const last = sim && sim.touch.get(s.id) && sim.touch.get(s.id) > m.last ? sim.touch.get(s.id) : m.last;
    const days = last ? anpdDayDiff(last, iso) : null;
    // Tocado hoje: o próximo passo fica para outro dia (recuperar no dia seguinte espaça melhor).
    if (last === iso) return;
    const started = Boolean(m.task && studyTaskStarted(m.task)) || Boolean(simStep);
    let kind = step.kind, stage = step.stage, reason = "", reinforce = "";
    const dom = m.domain;
    if (kind === "revisao" || kind === "concluido") {
      // Etapas feitas: reforço só se o domínio pede ou se faz tempo; as revisões já vêm pela fila de revisões.
      if (dom !== null && dom < 70) {
        const q = m.comps.q, r = m.comps.r;
        kind = q === null || r === null || q <= r ? "questoes" : "recuperacao";
        reinforce = "reforco"; stage = "reforco";
        reason = `Domínio de ${dom}%: reforçar com ${kind === "questoes" ? "questões" : "recuperação ativa"}`;
      } else if (dom !== null && days !== null && days >= 30) {
        kind = "recuperacao"; reinforce = "manutencao"; stage = "reforco";
        reason = `Manutenção: domínio de ${dom}%, ${days} dias sem estudar`;
      } else if (dom === null && started && m.task && studyTaskStarted(m.task) && !(simStep)) {
        kind = "questoes"; reinforce = "reforco"; stage = "reforco";
        reason = "Poucos dados: registre questões para medir o domínio";
      } else return;
    } else if (kind === "estudo") {
      reason = started ? "Continuar o estudo do assunto" : "Assunto novo";
    } else if (kind === "recuperacao") {
      reason = "Recuperação ativa do que foi estudado";
    } else if (kind === "questoes") {
      reason = "Questões para consolidar";
    }
    const modFactor = 0.8 + 0.2 * (module.weight / 5);
    let importance = anpdPriorityNorm(s.priority) * modFactor;
    if (s.freq !== null && maxFreq > 0) importance = 0.7 * importance + 0.3 * (s.freq / maxFreq);
    const need = dom !== null ? 1 - dom / 100 : started ? 0.6 : 0.7;
    const stale = last ? Math.min(1, Math.max(0, days - 14) / 76) : started ? 0.5 : 0;
    let perf = m.accQ !== null ? Math.max(0, (80 - m.accQ) / 80) : 0;
    if (m.trendDelta !== null && m.trendDelta <= -10) perf = Math.min(1, perf + 0.3);
    let score = 0.3 * importance + 0.3 * need + 0.2 * stale + 0.2 * Math.min(1, perf) + 0.05 * (1 - pos / Math.max(1, order.length));
    if (falling.has(module.id) && started) { score += 0.15; if (!/queda/.test(reason)) reason += ` · desempenho do módulo em queda (${falling.get(module.id)} pontos)`; }
    if (kind === "questoes" && m.accQ !== null && m.accQ < 60 && !reinforce) reason = `Acerto de ${Math.round(m.accQ)}% nas questões: consolidar`;
    list.push({
      subject: s, module, kind, stage, reinforce, reason, score,
      minutes: anpdItemMinutes(s, module, kind, reinforce)
    });
  });
  return list.sort((x, y) => y.score - x.score);
}

// Revisões vencidas das tarefas da matriz: só a próxima de cada assunto.
function anpdDueReviews(iso, ctx, sim) {
  const out = [];
  ctx.a.subjects.forEach((s) => {
    const module = ctx.mods.get(s.module);
    if (!s.active || !module || !module.active) return;
    const task = ctx.tasks.get(s.id);
    const topic = task && task.reviewTopicId ? ctx.topics.get(task.reviewTopicId) : null;
    if (!topic) return;
    const idx = topic.reviews.findIndex((r) => !r.done);
    const rv = idx >= 0 ? topic.reviews[idx] : null;
    if (!rv || !rv.dueDate || rv.dueDate > iso) return;
    if (sim && sim.used.has(topic.id + ":" + idx)) return;
    const m = anpdSubjectMetrics(s, iso, ctx);
    const late = anpdDayDiff(rv.dueDate, iso);
    // Quanto mais atrasada, menor o domínio e maior a prioridade, mais urgente.
    const urgency = late * 0.05 + (m.domain === null ? 0.3 : 1 - m.domain / 100) * 0.5 + anpdPriorityNorm(s.priority) * 0.3;
    out.push({ s, module, topic, idx, rv, late, urgency, key: topic.id + ":" + idx });
  });
  sim && sim.reviews.forEach((v) => {
    if (v.due > iso || sim.used.has(v.key)) return;
    const s = ctx.a.subjects.find((x) => x.id === v.subject);
    const module = s && ctx.mods.get(s.module);
    if (!s || !module) return;
    out.push({ s, module, topic: null, idx: v.idx, rv: { stage: v.stage }, late: anpdDayDiff(v.due, iso), urgency: 0.4, key: v.key, virtual: true });
  });
  return out.sort((x, y) => y.urgency - x.urgency);
}

function anpdItemFromCandidate(c, iso) {
  return {
    id: `${iso}:${c.kind}:${c.subject.id}`, kind: c.kind, track: c.module.track, module: c.module.id, subject: c.subject.id,
    title: c.subject.title, stage: c.stage, reason: c.reason, minutes: c.minutes, topicId: "", reviewIdx: 0,
    done: false, doneAt: "", perf: null, pinned: false
  };
}

// Monta os itens de um dia. `keep` = itens já feitos ou fixados, que ficam.
function anpdBuildItems(iso, minutes, keep, ctx, sim) {
  const cfg = ctx.a.config;
  const taken = new Set(keep.map((it) => it.subject).filter(Boolean));
  keep.forEach((it) => { if (it.kind === "revisao") taken.add(`rev:${it.topicId}:${it.reviewIdx}`); });
  const shareSum = ["t1", "t2", "t3"].reduce((s, t) => s + (cfg.timeShare[t] || 0), 0) || 1;
  const share = (t) => (cfg.timeShare[t] || 0) / shareSum;
  const keptMin = { t1: 0, t2: 0, t3: 0 };
  keep.forEach((it) => { keptMin[it.track] += it.minutes; });
  let used = keep.reduce((s, it) => s + it.minutes, 0);
  const items = [];

  // 1. Revisões (espaço reservado, fora da conta de conteúdo novo).
  const due = anpdDueReviews(iso, ctx, sim).filter((r) => !taken.has("rev:" + r.key));
  const cap = Math.max(ANPD_REVIEW_MINUTES, Math.round(minutes * cfg.reviewCapPct / 100 * (due.length >= 5 ? 2 : 1)));
  const reviewMin = { t1: 0, t2: 0, t3: 0 };
  let reviewsLeft = 0, reviewUsed = keep.filter((it) => it.kind === "revisao").reduce((s, it) => s + it.minutes, 0);
  due.forEach((r) => {
    if (reviewUsed + ANPD_REVIEW_MINUTES > cap || used + ANPD_REVIEW_MINUTES > minutes) { reviewsLeft++; return; }
    const track = r.module.track;
    items.push({
      id: `${iso}:revisao:${r.key}`, kind: "revisao", track, module: r.module.id, subject: r.s.id, title: r.s.title,
      stage: "revisao", reason: r.late > 0 ? `${r.rv.stage} atrasada há ${plural(r.late, "dia", "dias")}` : `${r.rv.stage} de hoje`,
      minutes: ANPD_REVIEW_MINUTES, topicId: r.topic ? r.topic.id : "", reviewIdx: r.idx, done: false, doneAt: "", perf: null, pinned: false
    });
    reviewUsed += ANPD_REVIEW_MINUTES; used += ANPD_REVIEW_MINUTES; reviewMin[track] += ANPD_REVIEW_MINUTES;
    taken.add(r.s.id);
    if (sim) sim.used.add(r.key);
  });

  // 2. Orçamento de cada trilha com o que sobrou.
  const left = Math.max(0, minutes - used);
  const deficit = {};
  ["t1", "t2", "t3"].forEach((t) => { deficit[t] = Math.max(0, minutes * share(t) - reviewMin[t] - keptMin[t]); });
  const dsum = deficit.t1 + deficit.t2 + deficit.t3;
  const budget = {};
  ["t1", "t2", "t3"].forEach((t) => { budget[t] = dsum ? left * deficit[t] / dsum : left * share(t); });

  const falling = anpdFallingModules(ctx);
  const maxFreq = ctx.a.subjects.reduce((mx, s) => (s.freq !== null && s.freq > mx ? s.freq : mx), 0);
  const extra = { sim, taken, falling, maxFreq };
  const pool = {};
  ["t1", "t2", "t3"].forEach((t) => { pool[t] = anpdCandidates(t, iso, ctx, extra); });
  const fits = (c, room) => room >= Math.max(ANPD_MIN_BLOCK, c.minutes * 0.5);
  const take = (c, room) => {
    if (taken.has(c.subject.id)) return 0;
    const it = anpdItemFromCandidate(c, iso);
    it.minutes = Math.min(c.minutes, Math.max(ANPD_MIN_BLOCK, Math.floor(room / 5) * 5));
    items.push(it); taken.add(c.subject.id); used += it.minutes;
    if (sim) anpdSimAdvance(sim, c, iso);
    return it.minutes;
  };

  ["t1", "t2", "t3"].forEach((t) => {
    let room = budget[t];
    // Cota de manutenção: o que já é dominado e está parado também entra (até 1 por trilha, com orçamento de 40 min ou mais).
    const maint = pool[t].find((c) => c.reinforce === "manutencao");
    if (maint && room >= 40 && fits(maint, room)) room -= take(maint, room);
    pool[t].forEach((c) => {
      if (room < ANPD_MIN_BLOCK || taken.has(c.subject.id) || !fits(c, room) || used >= minutes) return;
      room -= take(c, Math.min(room, minutes - used));
    });
  });
  // 3. Tempo que sobrou (trilha sem candidatos): melhores das outras.
  const rest = ["t1", "t2", "t3"].flatMap((t) => pool[t]).sort((x, y) => y.score - x.score);
  rest.forEach((c) => {
    const room = minutes - used;
    if (room < ANPD_MIN_BLOCK || taken.has(c.subject.id) || !fits(c, room)) return;
    take(c, room);
  });
  return { items, reviewsLeft, reviewMinutes: reviewUsed };
}

function anpdSimNew() { return { stage: new Map(), touch: new Map(), reviews: [], used: new Set() }; }
// Na previsão, o que foi planejado vira feito: o assunto anda uma etapa e agenda revisões.
function anpdSimAdvance(sim, c, iso) {
  const id = c.subject.id;
  sim.touch.set(id, iso);
  if (c.reinforce) return;
  if (c.kind === "estudo") {
    sim.stage.set(id, { kind: "recuperacao", stage: "reconhecimento", label: "" });
    // Concluir o estudo já agenda as revisões (ver anpdCompleteStudy).
    if (c.stage === "conhecimento") STUDY_REVIEW_INTERVALS.forEach((d, i) => sim.reviews.push({ key: `v:${id}:${d}`, subject: id, due: addDaysIso(iso, d), idx: i, stage: "R" + d }));
  } else if (c.kind === "recuperacao") sim.stage.set(id, { kind: "questoes", stage: "solidificacao", label: "" });
  else if (c.kind === "questoes") sim.stage.set(id, { kind: "concluido", stage: "", label: "" });
}

// ---- Plano de hoje (gravado) ----
function anpdPlanDay(iso) { return studiesState.anpd.plan[iso] || null; }

function anpdItemDoneState(it, day, ctx) {
  if (it.done) return { done: true, at: it.doneAt || day, perf: it.perf };
  if (it.kind === "revisao") {
    const topic = ctx.topics.get(it.topicId);
    const rv = topic && topic.reviews[it.reviewIdx];
    if (rv && rv.done) return { done: true, at: anpdLocalDate(rv.completedAt) || day, perf: null };
    return { done: false };
  }
  const task = ctx.tasks.get(it.subject);
  if (!task) return { done: false };
  const on = (list) => (list || []).filter((x) => x.date === day);
  const sum = (list) => { const t = list.reduce((a, x) => a + x.total, 0); return t ? { total: t, correct: list.reduce((a, x) => a + x.correct, 0) } : null; };
  if (it.kind === "estudo" && it.stage === "conhecimento" && studyStageDone(task, "conhecimento")) return { done: true, at: day, perf: null };
  if (it.kind === "recuperacao") {
    const rec = on(task.recalls);
    if (rec.length) return { done: true, at: day, perf: sum(rec) };
    if (it.stage === "reconhecimento" && studyStageDone(task, "reconhecimento")) return { done: true, at: day, perf: null };
  }
  if (it.kind === "questoes") {
    const qs = on(task.questions);
    if (qs.length) return { done: true, at: day, perf: sum(qs) };
    if (it.stage === "solidificacao" && studyStageDone(task, "solidificacao")) return { done: true, at: day, perf: null };
  }
  return { done: false };
}

// Atualiza no plano o que foi feito por qualquer caminho (cronograma, revisão, questões…).
function anpdSyncPlan(ctx) {
  ctx = ctx || anpdCtx();
  let changed = false;
  const from = addDaysIso(ctx.now, -35);
  Object.entries(ctx.a.plan).forEach(([day, p]) => {
    if (day < from || day > ctx.now) return;
    p.items.forEach((it) => {
      if (it.done) return;
      const st = anpdItemDoneState(it, day, ctx);
      if (st.done) { it.done = true; it.doneAt = st.at || day; if (st.perf) it.perf = st.perf; changed = true; }
    });
  });
  return changed;
}

// O que ficou por fazer em um dia passa sozinho para o dia seguinte, sem
// acumular: só o dia anterior conta e o total respeita o tempo do novo dia.
// Revisões ficam de fora (voltam atrasadas pelo próprio agendamento) e o que
// não couber reaparece pelo ritmo normal do plano.
function anpdCarryItems(items, minutes, toIso) {
  const out = [];
  let used = 0;
  (items || []).forEach((it) => {
    if (it.done || it.kind === "revisao" || !it.subject) return;
    const left = minutes - used;
    if (left < ANPD_MIN_BLOCK) return;
    const mins = Math.min(it.minutes, Math.floor(left / 5) * 5);
    if (mins < ANPD_MIN_BLOCK) return;
    const fromIso = (it.id || "").slice(0, 10);
    out.push({ ...it, id: `${toIso}:${it.kind}:${it.subject}`, minutes: mins, slot: "", time: "", pinned: true, done: false, doneAt: "", perf: null,
      reason: `ficou de ${/^d{4}-d{2}-d{2}$/.test(fromIso) ? formatDate(fromIso) : "antes"}` });
    used += mins;
  });
  return out;
}

// Cria o plano de hoje, se ainda não existir. Devolve true se criou.
function anpdEnsureToday() {
  const a = studiesState.anpd;
  const iso = today();
  const prev = a.plan[iso];
  if (prev && !prev.carry) return false;
  // Dia que só tinha atividades adiadas: elas ficam e o resto do plano é montado em volta.
  const minutes = anpdMinutesOn(iso);
  const ctx = anpdCtx();
  anpdSyncPlan(ctx);
  const keep = prev ? [...prev.items] : [];
  // O que o último dia com plano deixou por fazer vem para hoje (atrasa, não acumula).
  const lastDay = Object.keys(a.plan).filter((d) => d < iso).sort().pop();
  if (lastDay) {
    const used = keep.reduce((s, x) => s + x.minutes, 0);
    anpdCarryItems(a.plan[lastDay].items, minutes - used, iso).forEach((c) => {
      if (!keep.some((x) => x.subject === c.subject)) keep.push(c);
    });
  }
  const built = anpdBuildItems(iso, minutes, keep, ctx, null);
  a.plan[iso] = { minutes, createdAt: prev ? prev.createdAt : Date.now(), items: [...keep, ...built.items] };
  return true;
}

// ---- Horário e adiamento de uma atividade de hoje ----
// Horário dentro de um bloco do dia (manhã, trabalho, noite…) já põe a
// atividade nele; fora dos blocos ela fica no quadro do estudo, com a hora.
function anpdSetItemTime(id, time) {
  const plan = anpdPlanDay(today());
  const it = plan && plan.items.find((x) => x.id === id);
  if (!it) return null;
  it.time = /^([01]\d|2[0-3]):[0-5]\d$/.test(time || "") ? time : "";
  if (it.time) {
    const s = typeof suggestTaskSlot === "function" ? suggestTaskSlot({ time: it.time, date: today() }) : { id: "livre" };
    it.slot = s.id !== "livre" ? s.id : "";
  }
  return it;
}
// Manda uma atividade pendente de hoje para o dia seguinte (sem bloco nem
// horário). Devolve o item no novo dia, ou null.
function anpdMoveToTomorrow(id) {
  const a = studiesState.anpd;
  const iso = today();
  const plan = a.plan[iso];
  const it = plan && plan.items.find((x) => x.id === id);
  if (!it || it.done) return null;
  const next = addDaysIso(iso, 1);
  plan.items = plan.items.filter((x) => x !== it);
  const dest = a.plan[next] || (a.plan[next] = { minutes: anpdMinutesOn(next), createdAt: Date.now(), items: [], carry: true });
  const moved = { ...it, id: it.id.startsWith(iso + ":") ? next + it.id.slice(iso.length) : `${next}:${it.kind}:${it.subject}`, slot: "", time: "", pinned: true };
  const same = dest.items.find((x) => x.id === moved.id);
  if (!same) dest.items.push(moved);
  return same || moved;
}

// Refaz as atividades que ainda não foram feitas (as feitas e as fixadas ficam).
function anpdRegenerateToday(minutes) {
  const a = studiesState.anpd;
  const iso = today();
  const ctx = anpdCtx();
  anpdSyncPlan(ctx);
  const prev = a.plan[iso];
  const total = minutes !== undefined ? minutes : (prev ? prev.minutes : anpdMinutesOn(iso));
  const keep = prev ? prev.items.filter((it) => it.done || it.pinned) : [];
  const ctx2 = anpdCtx();
  const built = anpdBuildItems(iso, total, keep, ctx2, null);
  a.plan[iso] = { minutes: total, createdAt: prev ? prev.createdAt : Date.now(), items: [...keep, ...built.items] };
}

// "Estudar hoje": põe um assunto no plano de hoje (no passo em que ele está).
function anpdPinToday(subjectId, kindWanted) {
  const a = studiesState.anpd;
  const sub = a.subjects.find((s) => s.id === subjectId);
  const module = sub && a.modules.find((m) => m.id === sub.module);
  if (!sub || !module) return null;
  const iso = today();
  if (!a.plan[iso] || a.plan[iso].carry) anpdEnsureToday();
  const plan = a.plan[iso];
  const existing = plan.items.find((it) => it.subject === sub.id && it.kind !== "revisao" && (!it.done || !kindWanted || it.kind === kindWanted));
  if (existing) { existing.pinned = true; return existing; }
  const ctx = anpdCtx();
  const m = anpdSubjectMetrics(sub, iso, ctx);
  const step = anpdNextStep(m.task, m.topic);
  let kind = kindWanted || (["estudo", "recuperacao", "questoes"].includes(step.kind) ? step.kind : "questoes");
  const stage = kindWanted ? (kind === "estudo" ? "conhecimento" : kind === "recuperacao" ? "reconhecimento" : "solidificacao") : (step.stage || "reforco");
  const reinforce = !["estudo", "recuperacao", "questoes"].includes(step.kind) || (kindWanted && kindWanted !== step.kind);
  const it = {
    id: `${iso}:${kind}:${sub.id}`, kind, track: module.track, module: module.id, subject: sub.id, title: sub.title,
    stage: reinforce ? "reforco" : stage, reason: "Escolhido por você para hoje", minutes: anpdItemMinutes(sub, module, kind, ""),
    topicId: "", reviewIdx: 0, done: false, doneAt: "", perf: null, pinned: true
  };
  plan.items.push(it);
  return it;
}

// ---- Conclusão das atividades ----
function anpdMarkStage(task, key) {
  const items = task.stages[key] || (task.stages[key] = []);
  if (!items.length) items.push({ text: key === "conhecimento" ? "Estudo" : key === "reconhecimento" ? "Recuperação ativa" : "Resolver questões", done: true });
  items.forEach((i) => { i.done = true; });
}
function anpdFinishItem(it, iso, perf) {
  it.done = true; it.doneAt = iso || today();
  if (perf) it.perf = perf;
}
function anpdPlanItem(itemId) {
  for (const [day, p] of Object.entries(studiesState.anpd.plan)) {
    const it = p.items.find((x) => x.id === itemId);
    if (it) return { day, item: it };
  }
  return null;
}
// Estudo concluído: marca a etapa Conhecimento e já agenda as revisões
// (R7, R15, R30 e R60) a partir de hoje. A recuperação ativa e as questões
// continuam aparecendo no plano, mas não seguram mais as revisões.
function anpdCompleteStudy(itemId) {
  const found = anpdPlanItem(itemId);
  if (!found) return;
  const sub = studiesState.anpd.subjects.find((s) => s.id === found.item.subject);
  if (!sub) return;
  const task = anpdEnsureTask(sub);
  if (found.item.stage === "reforco") anpdFinishItem(found.item, today());
  else { anpdMarkStage(task, "conhecimento"); anpdFinishItem(found.item, today()); }
  const scheduled = !studyTaskReviewTopic(task);
  if (scheduled) sendStudyTaskToReview(task);
  onStudyStageItemChanged(task);
  if (scheduled) showToast(`"${task.title}" concluído. Revisões agendadas: R7 daqui a 7 dias, depois 15, 30 e 60 dias.`);
}
// Desmarcar um bloco feito no Cronograma de hoje: ele volta para fazer e sai o
// que o registro tinha marcado. Estudo desmarcado sai das revisões (se nenhuma
// revisão foi feita ainda); questões e recuperação tiram o registro do dia.
function anpdDropRecord(list, day, perf) {
  const out = (list || []).slice();
  for (let i = out.length - 1; i >= 0; i--) {
    const r = out[i];
    if (r.date !== day) continue;
    if (perf && (r.total !== perf.total || r.correct !== perf.correct)) continue;
    out.splice(i, 1);
    break;
  }
  return out;
}
function anpdUndoItem(itemId) {
  const found = anpdPlanItem(itemId);
  if (!found || !found.item.done) return null;
  const it = found.item;
  const day = it.doneAt || found.day;
  const task = it.subject ? studiesState.tasks.find((t) => t.anpdSubject === it.subject) : null;
  let leftReviews = false;
  if (it.kind === "revisao") {
    const topic = studiesState.reviewTopics.find((t) => t.id === it.topicId);
    const rv = topic && topic.reviews[it.reviewIdx];
    if (rv && rv.done) {
      const owner = studiesState.tasks.find((t) => t.reviewTopicId === topic.id);
      const m = /^(\d+)\/(\d+)$/.exec(rv.score || "");
      if (owner && m) owner.questions = anpdDropRecord(owner.questions, anpdLocalDate(rv.completedAt) || day, { correct: Number(m[1]), total: Number(m[2]) });
      rv.done = false; rv.completedAt = null; rv.score = ""; rv.grade = "";
    }
  } else if (task) {
    if (it.kind === "estudo") {
      if (it.stage !== "reforco") {
        (task.stages.conhecimento || []).forEach((i) => { i.done = false; });
        const topic = studyTaskReviewTopic(task);
        if (topic && !topic.reviews.some((r) => r.done)) {
          studiesState.reviewTopics = studiesState.reviewTopics.filter((r) => r.id !== topic.id);
          task.reviewTopicId = "";
        } else if (topic) leftReviews = true;
      }
    } else if (it.kind === "recuperacao") {
      task.recalls = anpdDropRecord(task.recalls, day, it.perf);
      if (it.stage === "reconhecimento") (task.stages.reconhecimento || []).forEach((i) => { i.done = false; });
    } else if (it.kind === "questoes") {
      task.questions = anpdDropRecord(task.questions, day, it.perf);
      const items = task.stages.solidificacao || [];
      for (let i = items.length - 1; i >= 0; i--) {
        if (items[i].done && /quest/i.test(items[i].text)) { items[i].done = false; break; }
      }
    }
    task.done = false;
  }
  it.done = false; it.doneAt = ""; it.perf = null;
  return { item: it, leftReviews };
}
// Assuntos da matriz com o estudo feito antes desta regra e sem revisões:
// agenda a partir do dia em que o estudo foi concluído.
function anpdBackfillReviews() {
  const a = studiesState.anpd;
  let changed = false;
  a.subjects.forEach((sub) => {
    const task = studiesState.tasks.find((t) => t.anpdSubject === sub.id);
    if (!task || studyTaskReviewTopic(task) || !studyStageDone(task, "conhecimento")) return;
    if (!(task.stages.conhecimento || []).length && !task.done) return;
    let day = "";
    Object.entries(a.plan).forEach(([d, p]) => p.items.forEach((it) => {
      if (it.subject === sub.id && it.kind === "estudo" && it.done) {
        const at = it.doneAt || d;
        if (!day || at < day) day = at;
      }
    }));
    sendStudyTaskToReview(task, day || today());
    changed = true;
  });
  return changed;
}
// Recuperação ativa registrada: total de pontos/cartões e quantos lembrou.
function anpdRecordRecall(subjectId, total, correct, note, itemId, minutes) {
  const sub = studiesState.anpd.subjects.find((s) => s.id === subjectId);
  if (!sub) return false;
  total = Math.round(Number(total) || 0); correct = Math.round(Number(correct) || 0);
  if (total <= 0 || correct < 0 || correct > total) return false;
  const task = anpdEnsureTask(sub);
  task.recalls = [...(task.recalls || []), { date: today(), total, correct, note: String(note || "").slice(0, 400) }];
  const found = itemId ? anpdPlanItem(itemId) : null;
  if (found) {
    anpdFinishItem(found.item, today(), { total, correct });
    if (found.item.stage === "reconhecimento") anpdMarkStage(task, "reconhecimento");
  } else {
    if (studyStageDone(task, "conhecimento") && !studyStageDone(task, "reconhecimento")) anpdMarkStage(task, "reconhecimento");
    if (minutes) anpdLogMinutes(sub, "recuperacao", minutes);
  }
  onStudyStageItemChanged(task);
  return true;
}
// Questões resolvidas: contam no acerto do assunto e marcam o item de questões da Solidificação.
function anpdRecordQuestions(subjectId, total, correct, note, itemId, minutes) {
  const sub = studiesState.anpd.subjects.find((s) => s.id === subjectId);
  if (!sub) return false;
  total = Math.round(Number(total) || 0); correct = Math.round(Number(correct) || 0);
  if (total <= 0 || correct < 0 || correct > total) return false;
  const task = anpdEnsureTask(sub);
  task.questions = [...(task.questions || []), { date: today(), total, correct, note: String(note || "").slice(0, 400) }];
  const item = task.stages.solidificacao.find((i) => !i.done && /quest/i.test(i.text));
  if (item) item.done = true;
  const found = itemId ? anpdPlanItem(itemId) : null;
  if (found) anpdFinishItem(found.item, today(), { total, correct });
  else if (minutes) anpdLogMinutes(sub, "questoes", minutes);
  onStudyStageItemChanged(task);
  return true;
}
// Estudo fora do plano (registro avulso): minutos entram no tempo da trilha.
function anpdLogMinutes(sub, kind, minutes) {
  const module = studiesState.anpd.modules.find((m) => m.id === sub.module);
  minutes = Math.round(Number(minutes) || 0);
  if (!module || minutes <= 0) return;
  studiesState.anpd.log.push({ id: makeId(), date: today(), track: module.track, subject: sub.id, kind, minutes });
  if (studiesState.anpd.log.length > 500) studiesState.anpd.log.splice(0, studiesState.anpd.log.length - 500);
}

// ---- Tempo e progresso ----
function anpdDoneItems(fromIso, toIso) {
  const out = [];
  Object.entries(studiesState.anpd.plan).forEach(([day, p]) => {
    p.items.forEach((it) => { if (it.done && (it.doneAt || day) >= fromIso && (it.doneAt || day) <= toIso) out.push({ ...it, day: it.doneAt || day }); });
  });
  studiesState.anpd.log.forEach((l) => { if (l.date >= fromIso && l.date <= toIso) out.push({ track: l.track, minutes: l.minutes, kind: l.kind, day: l.date, subject: l.subject, extra: true }); });
  return out;
}
function anpdTimeByTrack(fromIso, toIso) {
  const res = { t1: { minutes: 0, count: 0 }, t2: { minutes: 0, count: 0 }, t3: { minutes: 0, count: 0 } };
  anpdDoneItems(fromIso, toIso).forEach((it) => { res[it.track].minutes += it.minutes; res[it.track].count++; });
  return res;
}
function anpdWeekStart(iso) {
  const dow = anpdWeekdayOf(iso);
  return addDaysIso(iso, -((dow + 6) % 7));
}
// Semana (segunda a domingo): minutos feitos, previstos e meta por dia.
function anpdWeek(iso) {
  const start = anpdWeekStart(iso);
  const ctx = anpdCtx();
  const days = [];
  for (let i = 0; i < 7; i++) {
    const day = addDaysIso(start, i);
    const done = anpdDoneItems(day, day).reduce((s, it) => s + it.minutes, 0);
    const p = anpdPlanDay(day);
    const target = p ? p.minutes : anpdMinutesOn(day);
    days.push({ day, done, planned: p ? p.items.reduce((s, it) => s + it.minutes, 0) : 0, target, isPast: day < ctx.now, isToday: day === ctx.now });
  }
  return days;
}

// Previsão dos próximos dias (não grava nada). Supõe que o planejado de hoje será feito.
function anpdProjection(count) {
  const ctx = anpdCtx();
  const sim = anpdSimNew();
  const iso0 = ctx.now;
  const todayPlan = anpdPlanDay(iso0);
  const out = [];
  const advance = (it, day) => {
    if (it.kind === "revisao") { sim.used.add(it.topicId + ":" + it.reviewIdx); return; }
    const sub = ctx.a.subjects.find((s) => s.id === it.subject);
    const module = sub && ctx.mods.get(sub.module);
    if (!sub || !module) return;
    anpdSimAdvance(sim, { subject: sub, kind: it.kind, reinforce: it.stage === "reforco" ? "reforco" : "" }, day);
  };
  // O que já foi feito hoje conta; o que não for feito passa para amanhã (atrasa, não acumula).
  let carried = [];
  if (todayPlan) {
    todayPlan.items.forEach((it) => {
      if (it.done && it.kind !== "revisao") sim.touch.set(it.subject, iso0);
    });
    carried = todayPlan.items;
  }
  for (let i = 1; i <= count; i++) {
    const iso = addDaysIso(iso0, i);
    const minutes = anpdMinutesOn(iso);
    if (!minutes) { out.push({ iso, minutes: 0, items: [], reviewsLeft: 0 }); continue; }
    const planned = anpdPlanDay(iso);
    let kept = planned && planned.carry ? [...planned.items] : [];
    if (i === 1) {
      const used = kept.reduce((s, x) => s + x.minutes, 0);
      anpdCarryItems(carried, minutes - used, iso).forEach((c) => { if (!kept.some((x) => x.subject === c.subject)) kept.push(c); });
    }
    kept.forEach((it) => advance(it, iso));
    const built = anpdBuildItems(iso, minutes, kept, ctx, sim);
    out.push({ iso, minutes, items: [...kept, ...built.items], reviewsLeft: built.reviewsLeft });
  }
  return out;
}
