// Testes da plataforma de preparação para a ANPD (três trilhas, mapas de
// domínio, indicador geral e cronograma integrado). Rodam com `npm test`.
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, wait } = require("./helpers/load-app");

// Segunda-feira: 180 min de estudo no dia.
const MONDAY = "2026-11-09T09:00";
const iso = (app, offset = 0) => {
  const d = new app.window.Date(); d.setDate(d.getDate() + offset);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
};
async function openStudies(app) {
  await app.login("A");
  app.document.querySelector('.nav-item[data-view="studies"]').click();
  await wait(30);
  // A aba inicial agora é a da biblioteca (bhoje); estes testes são da preparação ANPD.
  app.state.setStudiesTab("panel");
  return app.state;
}
// Dá histórico a um assunto: questões e recuperações com data.
function giveHistory(s, app, subjectId, { q = [10, 8], r = null, daysAgo = 0 } = {}) {
  const sub = s.studiesState.anpd.subjects.find((x) => x.id === subjectId);
  const task = s.anpdEnsureTask(sub);
  const date = iso(app, -daysAgo);
  if (q) task.questions.push({ date, total: q[0], correct: q[1], note: "" });
  if (r) task.recalls.push({ date, total: r[0], correct: r[1], note: "" });
  return task;
}

test("ANPD: abre em Painel geral, com três trilhas e a matriz preliminar sem AGU", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const a = s.studiesState.anpd;
    assert.equal(s.studiesTab, "panel");
    assert.deepEqual(Array.from(a.tracks, (t) => t.id), ["t1", "t2", "t3"]);
    const modulesOf = (t) => a.modules.filter((m) => m.track === t).length;
    assert.deepEqual([modulesOf("t1"), modulesOf("t2"), modulesOf("t3")], [7, 8, 7]);
    assert.ok(a.subjects.every((x) => x.status === "previsto"), "nada vem como confirmado pelo edital");
    assert.equal(new Set(a.subjects.map((x) => x.id)).size, a.subjects.length, "ids únicos");
    const text = app.document.querySelector("#studiesPanelAnpd").textContent;
    assert.ok(/matriz preliminar/i.test(text));
    assert.ok(!/AGU/.test(text), "nada de AGU nas abas novas");
    // Dados de exemplo: nenhum domínio inventado.
    const o = s.anpdOverall();
    assert.equal(o.ready, false);
    assert.equal(o.value, null);
    assert.ok(o.tracks.every((t) => t.domain === null && t.nData === 0));
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});

test("ANPD: a matriz não duplica ao reabrir e assunto excluído não volta", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const a = s.studiesState.anpd;
    const n = a.subjects.length;
    s.renderStudies(); s.renderStudies();
    assert.equal(a.subjects.length, n);
    const victim = a.subjects[3];
    a.subjects = a.subjects.filter((x) => x.id !== victim.id);
    a.removed.push(victim.id);
    s.anpdEnsureSeed();
    assert.ok(!a.subjects.some((x) => x.id === victim.id), "excluído continua excluído");
    a.removed = [];
    s.anpdEnsureSeed();
    assert.ok(a.subjects.some((x) => x.id === victim.id), "restaurar traz de volta");
  } finally { app.close(); }
});

test("ANPD: domínio do assunto = 40% questões + 25% recuperação + 25% revisões + 10% retenção, só com dados", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const sid = "t1.m1.s3";
    const ctx0 = s.anpdCtx();
    const sub = s.studiesState.anpd.subjects.find((x) => x.id === sid);
    assert.equal(s.anpdSubjectMetrics(sub, undefined, ctx0).domain, null, "sem tarefa: sem domínio");
    // Só questões (80% em 10): um componente só não basta.
    const task = giveHistory(s, app, sid, { q: [10, 8] });
    assert.equal(s.anpdSubjectMetrics(sub, undefined, s.anpdCtx()).domain, null);
    // Menos de 5 questões não conta.
    // Questões 80% + recuperação 60%: (40*80 + 25*60) / 65.
    task.recalls.push({ date: iso(app), total: 10, correct: 6, note: "" });
    let m = s.anpdSubjectMetrics(sub, undefined, s.anpdCtx());
    assert.equal(m.parts, 2);
    assert.equal(m.domain, Math.round((40 * 80 + 25 * 60) / 65));
    // Revisões (bem = 100) e retenção (R7 feita bem): os quatro componentes.
    const topic = { id: "rt-x", subject: "x", title: sub.title, studyDate: iso(app, -10), reviews: [
      { stage: "R1", dayOffset: 1, dueDate: iso(app, -9), done: true, completedAt: new app.window.Date().toISOString(), grade: "bem" },
      { stage: "R7", dayOffset: 7, dueDate: iso(app, -3), done: true, completedAt: new app.window.Date().toISOString(), grade: "medio" },
      { stage: "R15", dayOffset: 15, dueDate: iso(app, 5), done: false }
    ] };
    s.studiesState.reviewTopics.push(topic);
    task.reviewTopicId = topic.id;
    m = s.anpdSubjectMetrics(sub, undefined, s.anpdCtx());
    assert.equal(m.parts, 4);
    // Revisões: média de 100 e 60 = 80; retenção: só a R7 (60).
    const expected = Math.round((40 * 80 + 25 * 60 + 25 * 80 + 10 * 60) / 100);
    assert.equal(m.domain, expected);
  } finally { app.close(); }
});

test("ANPD: domínio de trilha só vale com dados suficientes e o geral exige as três trilhas", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const cfg = s.studiesState.anpd.config;
    cfg.minSubjects = 1; cfg.minCoveragePct = 1;
    // Só a trilha 1 com dados: geral não é calculado.
    giveHistory(s, app, "t1.m1.s1", { q: [10, 9], r: [10, 9] });
    let o = s.anpdOverall();
    assert.equal(o.ready, false);
    assert.equal(o.value, null);
    assert.deepEqual(Array.from(o.lacking, (t) => t.id), ["t2", "t3"]);
    // Com as três: ponderação 60/30/10.
    giveHistory(s, app, "t2.m4.s1", { q: [10, 6], r: [10, 6] });
    giveHistory(s, app, "t3.m1.s1", { q: [10, 4], r: [10, 4] });
    o = s.anpdOverall();
    assert.equal(o.ready, true);
    const [d1, d2, d3] = o.tracks.map((t) => t.domain);
    assert.equal(d1, 90); assert.equal(d2, 60); assert.equal(d3, 40);
    assert.equal(o.value, Math.round(0.6 * d1 + 0.3 * d2 + 0.1 * d3));
    assert.equal(o.strongest.id, "t1");
    assert.equal(o.weakest.id, "t3");
    // Ponderação editável.
    cfg.readyWeight = { t1: 20, t2: 20, t3: 60 };
    assert.equal(s.anpdOverall().value, Math.round(0.2 * 90 + 0.2 * 60 + 0.6 * 40));
    // Com os mínimos padrão (5 assuntos), a trilha com 1 assunto fica "parcial".
    cfg.minSubjects = 5; cfg.minCoveragePct = 25;
    o = s.anpdOverall();
    assert.equal(o.ready, false);
    assert.equal(o.tracks[0].domain, 90, "o valor parcial existe, mas não vale como indicador");
    assert.equal(o.tracks[0].sufficient, false);
    // A tela diz isso em vez de mostrar um geral.
    s.setStudiesTab("panel");
    const text = app.document.querySelector("#studiesPanelAnpd").textContent;
    assert.ok(/nível geral ainda não calculado/.test(text));
    assert.ok(/parcial/.test(text));
  } finally { app.close(); }
});

test("ANPD: evolução em 30 e 90 dias vem dos registros com data, sem valores guardados", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const cfg = s.studiesState.anpd.config;
    cfg.minSubjects = 1; cfg.minCoveragePct = 1;
    for (const sid of ["t1.m1.s1", "t1.m1.s2", "t1.m1.s4"]) {
      const task = giveHistory(s, app, sid, { q: [10, 5], r: [10, 5], daysAgo: 100 });
      task.questions.push({ date: iso(app), total: 10, correct: 9, note: "" });
      task.recalls.push({ date: iso(app), total: 10, correct: 9, note: "" });
    }
    const evo = s.anpdEvolution();
    const row = evo.rows[0];
    assert.ok(row.now > 60);
    assert.ok(row.d90 > 0, "subiu em 90 dias");
    assert.equal(row.d30 !== null, true);
    assert.equal(evo.rows[1].d30, null, "trilha sem base não inventa evolução");
  } finally { app.close(); }
});

test("ANPD: cronograma do dia usa o tempo disponível, divide 60/30/10 e não repete assunto", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const plan = s.anpdPlanDay(iso(app));
    assert.ok(plan && plan.minutes === 180);
    const total = plan.items.reduce((x, it) => x + it.minutes, 0);
    assert.ok(total <= 180 && total >= 150, "usa o tempo disponível: " + total);
    assert.equal(new Set(plan.items.map((it) => it.id)).size, plan.items.length, "ids únicos");
    assert.equal(new Set(plan.items.map((it) => it.subject)).size, plan.items.length, "um por assunto");
    const by = (t) => plan.items.filter((it) => it.track === t).reduce((x, it) => x + it.minutes, 0);
    assert.ok(by("t1") > by("t2") && by("t2") > by("t3") && by("t3") > 0, `60/30/10: ${by("t1")}/${by("t2")}/${by("t3")}`);
    assert.ok(Math.abs(by("t1") / total - 0.6) < 0.12, "trilha 1 perto de 60%");
    assert.ok(plan.items.every((it) => it.kind === "estudo"), "sem histórico, só assuntos novos");
    // Tempo maior comporta mais atividades (sem limite fixo de blocos).
    s.anpdRegenerateToday(480);
    const big = s.anpdPlanDay(iso(app));
    assert.ok(big.items.length > plan.items.length && big.items.length > 8);
    // Tempo zero: dia livre.
    s.anpdRegenerateToday(0);
    assert.equal(s.anpdPlanDay(iso(app)).items.length, 0);
  } finally { app.close(); }
});

test("ANPD: revisões vencidas têm espaço próprio (com teto) e não contam como conteúdo novo", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const a = s.studiesState.anpd;
    // 8 assuntos com revisão atrasada.
    const ids = a.subjects.filter((x) => x.module.startsWith("t1.")).slice(0, 8).map((x) => x.id);
    ids.forEach((sid, i) => {
      const task = giveHistory(s, app, sid, { q: [10, 7], r: [10, 7], daysAgo: 12 });
      ["conhecimento", "reconhecimento", "solidificacao"].forEach((k) => task.stages[k].forEach((it) => { it.done = true; }));
      task.done = true;
      const topic = { id: "rt" + i, subject: "x", title: task.title, studyDate: iso(app, -12), reviews: [{ stage: "R1", dayOffset: 1, dueDate: iso(app, -(2 + i)), done: false }] };
      s.studiesState.reviewTopics.push(topic);
      task.reviewTopicId = topic.id;
    });
    delete a.plan[iso(app)];
    s.renderStudies();
    const plan = s.anpdPlanDay(iso(app));
    const revs = plan.items.filter((it) => it.kind === "revisao");
    assert.ok(revs.length > 0);
    assert.ok(revs.length * 15 <= 180 * 0.3 * 2, "teto de revisões (dobra com muitas atrasadas)");
    assert.ok(revs.every((r) => r.topicId), "revisão aponta o tema");
    const news = plan.items.filter((it) => it.kind === "estudo");
    assert.ok(news.length > 0, "o conteúdo novo continua existindo");
    // A mais atrasada/urgente não pode ficar de fora enquanto outras entram.
    const due = s.anpdDueReviews(iso(app), s.anpdCtx());
    assert.equal(due.length, 8);
    // Concluir a revisão pelo caminho existente marca a atividade do plano.
    const first = revs[0];
    s.openCompleteReviewModal(first.topicId, first.reviewIdx);
    app.document.querySelector('#completeReviewForm input[name="reviewGrade"][value="bem"]').checked = true;
    app.document.querySelector("#completeReviewForm").dispatchEvent(new app.window.Event("submit", { bubbles: true, cancelable: true }));
    s.anpdPrepare();
    assert.equal(s.anpdPlanDay(iso(app)).items.find((it) => it.id === first.id).done, true);
  } finally { app.close(); }
});

test("ANPD: recomendação equilibra domínio baixo, manutenção e queda de desempenho", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const a = s.studiesState.anpd;
    // Trilha 2: domínio baixo (45%) em um assunto iniciado e um assunto dominado (95%), parado há 60 dias.
    const fin = (task) => { ["conhecimento", "reconhecimento", "solidificacao"].forEach((k) => task.stages[k].forEach((it) => { it.done = true; })); task.done = true; };
    fin(giveHistory(s, app, "t2.m5.s1", { q: [20, 9], r: [10, 4], daysAgo: 5 }));   // 45%
    fin(giveHistory(s, app, "t2.m2.s1", { q: [20, 19], r: [10, 10], daysAgo: 60 })); // 95%, parado
    // Trilha 3: Português caindo (antes 90%, agora 40%).
    const pt = giveHistory(s, app, "t3.m1.s1", { q: [10, 9], daysAgo: 70 });
    pt.questions.push({ date: iso(app, -3), total: 10, correct: 4, note: "" });
    fin(pt);
    delete a.plan[iso(app)];
    s.renderStudies();
    const items = s.anpdPlanDay(iso(app)).items;
    const low = items.find((it) => it.subject === "t2.m5.s1");
    assert.ok(low, "domínio baixo é recomendado");
    assert.ok(["questoes", "recuperacao"].includes(low.kind), "com recuperação ativa e questões");
    assert.match(low.reason, /43%/);
    const maint = items.find((it) => it.subject === "t2.m2.s1");
    assert.ok(maint && /Manutenção/.test(maint.reason), "o que é dominado e parado também volta");
    const ptItem = items.find((it) => it.subject === "t3.m1.s1");
    assert.ok(ptItem, "Português em queda entra no dia");
    assert.match(ptItem.reason, /queda/);
    // Atenção no painel.
    const attention = s.anpdAttention(5);
    assert.equal(attention[0].subject.id === "t2.m5.s1" || attention[0].subject.id === "t3.m1.s1", true);
  } finally { app.close(); }
});

test("ANPD: concluir o estudo já agenda as revisões; recuperação e questões fecham o assunto", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const sid = "t1.m5.s1";
    const it = s.anpdPinToday(sid);
    assert.equal(it.kind, "estudo");
    assert.equal(s.anpdPinToday(sid), it, "fixar duas vezes não duplica");
    s.anpdCompleteStudy(it.id);
    const task = s.studiesState.tasks.find((t) => t.anpdSubject === sid);
    assert.ok(task && task.stages.conhecimento.every((i) => i.done));
    assert.equal(task.date, "", "não entra no Seu dia sem querer");
    assert.equal(s.anpdPlanDay(iso(app)).items.find((x) => x.id === it.id).done, true);
    // Concluir o estudo já agenda R7, R15, R30 e R60 (a partir de hoje).
    const topic0 = s.studiesState.reviewTopics.find((t) => t.id === task.reviewTopicId);
    assert.ok(topic0, "revisões agendadas ao concluir o estudo");
    assert.equal(topic0.studyDate, iso(app));
    assert.equal(task.done, false, "recuperação e questões continuam no plano");
    // Dia seguinte (simulado pelo plano): recuperação ativa.
    const rec = s.anpdPinToday(sid, "recuperacao");
    assert.equal(rec.kind, "recuperacao");
    assert.ok(s.anpdRecordRecall(sid, 10, 7, "esqueci o art. X", rec.id));
    assert.deepEqual(JSON.parse(JSON.stringify(task.recalls.map((r) => [r.total, r.correct]))), [[10, 7]]);
    assert.ok(task.stages.reconhecimento.every((i) => i.done));
    assert.ok(!s.anpdRecordRecall(sid, 5, 9), "certas não passam das feitas");
    // Questões: fecham o assunto, sem criar um segundo jogo de revisões.
    const q = s.anpdPinToday(sid, "questoes");
    assert.ok(s.anpdRecordQuestions(sid, 12, 9, "", q.id));
    assert.equal(task.done, true);
    const topic = s.studiesState.reviewTopics.find((t) => t.id === task.reviewTopicId);
    assert.equal(topic, topic0);
    assert.equal(s.studiesState.reviewTopics.filter((t) => t.title === task.title).length, 1);
    assert.deepEqual(Array.from(topic.reviews, (r) => r.stage), ["R7", "R15", "R30", "R60"]);
    const m = s.anpdSubjectMetrics(s.studiesState.anpd.subjects.find((x) => x.id === sid), undefined, s.anpdCtx());
    assert.equal(m.comps.q, 75);
    assert.equal(m.comps.r, 70);
    // O tempo entra nas estatísticas da trilha 1.
    const time = s.anpdTimeByTrack(iso(app), iso(app));
    assert.ok(time.t1.minutes > 0 && time.t2.minutes === 0);
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});

test("ANPD: plano e matriz persistem na nuvem e o histórico antigo não é tocado", async () => {
  const cloud = new Map();
  const app = await loadApp({ cloud, now: MONDAY });
  try {
    await app.login("A");
    const s0 = app.state;
    // Histórico anterior (AGU/Transpetro) já existente.
    s0.studiesState.tasks.push({ id: "old1", title: "Licitações: contratação direta", subject: "", date: "2026-11-01", done: true, createdAt: 1, planId: "p", reviewTopicId: "", stages: { conhecimento: [{ text: "x", done: true }], reconhecimento: [], solidificacao: [] }, questions: [{ date: "2026-11-01", total: 10, correct: 8, note: "" }] });
    s0.saveStudies();
    app.document.querySelector('.nav-item[data-view="studies"]').click();
    await wait(400);
    const stored = [...cloud.entries()].find(([k]) => k.endsWith("/ritmo_state/4"));
    assert.ok(stored, "documento de Estudos na nuvem");
    const doc = stored[1].data;
    assert.ok(doc.anpd.modules.length >= 20 && doc.anpd.subjects.length > 100);
    assert.ok(doc.anpd.plan[iso(app)].items.length > 0);
    const old = doc.tasks.find((t) => t.id === "old1");
    assert.equal(old.questions[0].correct, 8, "histórico anterior intacto");
    assert.ok(!old.anpdSubject);
  } finally { app.close(); }
  // Reabrir com os mesmos dados locais: nada duplica e o plano é o mesmo.
  const app2 = await loadApp({ cloud, now: MONDAY });
  try {
    await app2.login("A");
    const s = app2.state;
    s.anpdEnsureSeed();
    const n = s.studiesState.anpd.subjects.length;
    app2.document.querySelector('.nav-item[data-view="studies"]').click();
    await wait(300);
    assert.equal(s.studiesState.anpd.subjects.length, n);
    const items = s.anpdPlanDay(iso(app2)).items;
    assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  } finally { app2.close(); }
});

test("ANPD: um documento antigo (sem anpd) abre normalmente e recomeçar Estudos mantém a matriz", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const legacy = s.normalizeStudies({ subjects: [{ id: "m", name: "Direito Penal" }], tasks: [{ id: "t", title: "Crimes", stages: {} }] });
    assert.ok(legacy.anpd && legacy.anpd.modules.length === 0, "sem anpd: vazio, pronto para receber a matriz");
    assert.equal(legacy.tasks.length, 0, "estudo anterior (sem ligação com a matriz) é excluído");
    assert.equal(legacy.anpd.legacyPurged, true);
    const kept = s.normalizeStudies({ tasks: [{ id: "t", title: "Crimes", stages: {}, anpdSubject: "t1.m1.s1" }] });
    assert.equal(kept.tasks.length, 1, "o que está ligado à matriz fica");
    assert.deepEqual(Array.from(kept.tasks[0].recalls), []);
    // Personalização sobrevive ao recomeço do histórico.
    const a = s.studiesState.anpd;
    a.subjects.find((x) => x.id === "t1.m1.s1").status = "confirmado";
    giveHistory(s, app, "t1.m1.s1", { q: [10, 8], r: [10, 8] });
    s.studiesState.tasks.push({ id: "z", title: "Z", subject: "", date: "", done: false, createdAt: 1, stages: { conhecimento: [], reconhecimento: [], solidificacao: [] } });
    app.window.confirm = () => true;
    app.window.prompt = () => "RECOMEÇAR";
    s.resetStudies();
    assert.equal(s.studiesState.tasks.length, 0);
    assert.equal(s.studiesState.anpd.subjects.find((x) => x.id === "t1.m1.s1").status, "confirmado", "matriz e marcações ficam");
    assert.deepEqual(Object.keys(s.studiesState.anpd.plan), [], "plano apagado com o histórico");
  } finally { app.close(); }
});

test("ANPD: todas as abas desenham e dá para editar matriz, módulo, ajustes e registrar desempenho", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const doc = app.document;
    const panel = () => doc.querySelector("#studiesPanelAnpd");
    for (const tab of ["panel", "t1", "t2", "t3", "maps", "anpdrev"]) {
      doc.querySelector(`[data-studies-tab="${tab}"]`).click();
      assert.ok(panel().textContent.length > 100, tab + " desenha");
    }
    // Trilha: só módulos da própria trilha.
    doc.querySelector('[data-studies-tab="t2"]').click();
    assert.ok(/Teoria da Regulação/.test(panel().textContent));
    assert.ok(!/Fundamentos da LGPD/.test(panel().textContent), "trilha 2 não mostra assuntos da trilha 1");
    assert.equal(panel().querySelectorAll(".an-module").length, 8);
    // Mapas: três mapas independentes com os títulos pedidos.
    doc.querySelector('[data-studies-tab="maps"]').click();
    const maps = [...panel().querySelectorAll(".an-map h3")].map((h) => h.textContent);
    assert.deepEqual(maps, ["Meu domínio em Proteção de Dados e Direito Digital", "Meu domínio em Regulação, Administração e Direito Público", "Meu domínio em Conhecimentos Gerais"]);
    assert.ok(/sem dados suficientes/.test(panel().textContent));
    // Editar assunto: status, prioridade, referência e alteração normativa.
    doc.querySelector('[data-studies-tab="t1"]').click();
    s.anpdOpenSubjectDialog("t1.m1.s1");
    const form = doc.querySelector("#anpdDialogForm");
    form.elements.status.value = "confirmado";
    form.elements.priority.value = "alta";
    form.elements.normNote.value = "Nova redação do art. 6º";
    form.dispatchEvent(new app.window.Event("submit", { bubbles: true, cancelable: true }));
    const sub = s.studiesState.anpd.subjects.find((x) => x.id === "t1.m1.s1");
    assert.equal(sub.status, "confirmado");
    assert.equal(sub.priority, "alta");
    assert.equal(sub.norm.length, 1);
    assert.ok(doc.querySelector("#anpdDialogBackdrop").classList.contains("hidden"));
    // Novo módulo e novo assunto (disciplina adicionada).
    s.anpdOpenModuleDialog("", "t2");
    const mf = doc.querySelector("#anpdDialogForm");
    mf.elements.name.value = "Direito Tributário"; mf.elements.weight.value = "4";
    mf.dispatchEvent(new app.window.Event("submit", { bubbles: true, cancelable: true }));
    const mod = s.studiesState.anpd.modules.find((m) => m.name === "Direito Tributário");
    assert.ok(mod && mod.track === "t2" && mod.weight === 4);
    s.anpdOpenSubjectDialog("", mod.id);
    const sf = doc.querySelector("#anpdDialogForm");
    sf.elements.title.value = "Tributos e taxas de fiscalização";
    sf.dispatchEvent(new app.window.Event("submit", { bubbles: true, cancelable: true }));
    assert.ok(s.studiesState.anpd.subjects.some((x) => x.module === mod.id));
    // Ajustes: tempo e percentuais.
    doc.querySelector('[data-studies-tab="panel"]').click();
    doc.querySelector("#anpdShare" + "t1").value = "50";
    doc.querySelector("#anpdSharet2").value = "30";
    doc.querySelector("#anpdSharet3").value = "20";
    doc.querySelector("#anpdMin1").value = "240";
    doc.querySelector('[data-an-act="save-config"]').click();
    const cfg = s.studiesState.anpd.config;
    assert.deepEqual(JSON.parse(JSON.stringify(cfg.timeShare)), { t1: 50, t2: 30, t3: 20 });
    assert.equal(cfg.minutesByWeekday[1], 240);
    assert.equal(s.anpdPlanDay(iso(app)).minutes, 240);
    // Registrar desempenho pela aba de revisões.
    doc.querySelector('[data-studies-tab="anpdrev"]').click();
    s.anpdOpenPerfDialog({ subjectId: "t3.m1.s2", kind: "questoes" });
    const pf = doc.querySelector("#anpdDialogForm");
    pf.elements.total.value = "20"; pf.elements.correct.value = "15";
    pf.dispatchEvent(new app.window.Event("submit", { bubbles: true, cancelable: true }));
    const task = s.studiesState.tasks.find((t) => t.anpdSubject === "t3.m1.s2");
    assert.equal(task.questions[0].correct, 15);
    assert.ok(/Desempenho registrado/.test(panel().textContent));
    // Só Provas e Caderno sobram das abas anteriores.
    doc.querySelector('[data-studies-tab="legacy"]').click();
    assert.ok(!doc.querySelector("#studiesLegacyTabs").classList.contains("hidden"));
    assert.equal(doc.querySelectorAll("#studiesLegacyTabs [data-studies-tab]").length, 2);
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});

test("ANPD: previsão dos próximos dias não grava nada e respeita o tempo de cada dia", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const before = JSON.stringify(s.studiesState.anpd.plan);
    const days = s.anpdProjection(6);
    assert.equal(days.length, 6);
    days.forEach((d) => assert.ok(d.items.reduce((x, it) => x + it.minutes, 0) <= d.minutes));
    assert.equal(JSON.stringify(s.studiesState.anpd.plan), before);
    // Quarta-feira em diante: a recuperação ativa do que foi estudado antes aparece (sem duplicar assuntos no dia).
    const kinds = new Set(days.flatMap((d) => d.items.map((it) => it.kind)));
    assert.ok(kinds.has("estudo") && kinds.has("recuperacao"));
    days.forEach((d) => assert.equal(new Set(d.items.map((it) => it.subject)).size, d.items.length));
  } finally { app.close(); }
});

test("ANPD: o que não foi feito hoje passa para amanhã na previsão e no dia seguinte, sem acumular", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const a = s.studiesState.anpd;
    const today = iso(app);
    const pending = a.plan[today].items.filter((x) => x.kind !== "revisao" && !x.done);
    assert.ok(pending.length >= 2);
    const before = JSON.stringify(a.plan);
    const days = s.anpdProjection(3);
    assert.equal(JSON.stringify(a.plan), before, "previsão não grava");
    const first = days[0];
    assert.ok(pending.some((p) => first.items.some((it) => it.subject === p.subject && it.pinned)), "o que ficou vai para amanhã");
    assert.ok(first.items.reduce((x, it) => x + it.minutes, 0) <= first.minutes, "amanhã respeita o tempo");
    // Dia seguinte de verdade: o que ficou de ontem entra primeiro e não duplica.
    const tomorrow = iso(app, 1);
    a.plan[tomorrow] = { minutes: 180, createdAt: 0, items: [], carry: true };
    delete a.plan[today];
    a.plan[today] = a.plan[tomorrow];
    delete a.plan[tomorrow];
    a.plan[iso(app, -1)] = { minutes: 180, createdAt: 0, items: pending.map((p) => ({ ...p, id: iso(app, -1) + ":" + p.kind + ":" + p.subject })) };
    assert.equal(s.anpdEnsureToday(), true);
    const subjects = a.plan[today].items.map((x) => x.subject);
    assert.equal(new Set(subjects).size, subjects.length);
    assert.ok(pending.some((p) => subjects.includes(p.subject)), "o de ontem veio para hoje");
    assert.ok(a.plan[today].items.reduce((x, it) => x + it.minutes, 0) <= a.plan[today].minutes);
  } finally { app.close(); }
});

test("Hoje: o quadro 'Estudo de hoje' mostra o cronograma da ANPD e dá para encaixar um item no bloco", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    s.currentView = "today";
    app.document.querySelector('.nav-item[data-view="today"]').click();
    await wait(30);
    const doc = app.document;
    const panel = () => doc.querySelector(".rt-study");
    assert.ok(panel(), "quadro Estudo de hoje existe");
    assert.ok(/Cronograma de hoje/.test(panel().textContent));
    const plan = s.studiesState.anpd.plan[iso(app)];
    assert.ok(plan.items.length > 0);
    assert.equal(panel().querySelectorAll(".crt-block").length, plan.items.length);
    assert.ok(!/AGU|Transpetro/.test(panel().textContent), "nada do conteúdo anterior");
    const first = plan.items[0];
    panel().querySelector(`[data-an-slot="noite"][data-id="${first.id}"]`).click();
    assert.equal(s.studiesState.anpd.plan[iso(app)].items[0].slot, "noite");
    assert.ok(doc.querySelector('.rt-block[data-block="noite"] .an-rt'), "item aparece dentro do bloco Noite");
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});

test("Hoje: bloco do cronograma arrasta para um bloco, ganha horário livre e pode ir para amanhã", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    app.document.querySelector('.nav-item[data-view="today"]').click();
    await wait(30);
    const doc = app.document;
    const day = () => s.studiesState.anpd.plan[iso(app)];
    const [first, second] = day().items;
    // arrastar para o bloco Manhã
    const row = doc.querySelector(`.rt-study [data-an-drag="${first.id}"]`);
    assert.ok(row, "bloco pendente é arrastável");
    const drag = (type, el) => { const ev = new app.window.Event(type, { bubbles: true, cancelable: true }); ev.dataTransfer = { setData() {}, getData: () => "", effectAllowed: "", dropEffect: "" }; el.dispatchEvent(ev); };
    drag("dragstart", row);
    drag("drop", doc.querySelector('.rt-block[data-block="manha"] .rt-body'));
    assert.equal(day().items.find((x) => x.id === first.id).slot, "manha");
    // horário livre: 19:30 cai dentro de Noite (18:30–22:30)
    const input = doc.querySelector(`[data-an-time="${second.id}"]`);
    input.value = "19:30";
    input.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    const timed = day().items.find((x) => x.id === second.id);
    assert.equal(timed.time, "19:30");
    assert.equal(timed.slot, "noite");
    // amanhã
    const before = day().items.length;
    doc.querySelector(`[data-an-tomorrow="${second.id}"]`).click();
    assert.equal(day().items.length, before - 1);
    const next = s.studiesState.anpd.plan[iso(app, 1)];
    assert.ok(next && next.carry, "amanhã guarda a atividade adiada");
    assert.equal(next.items.length, 1);
    assert.equal(next.items[0].subject, second.subject);
    assert.equal(next.items[0].slot, "");
    assert.equal(next.items[0].time, "");
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});

test("Hoje: plano de um dia só com atividades adiadas é completado quando o dia chega", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const a = s.studiesState.anpd;
    const today = iso(app);
    const it = a.plan[today].items[0];
    s.anpdMoveToTomorrow(it.id);
    const tomorrow = iso(app, 1);
    // finge que amanhã virou hoje
    const real = a.plan[tomorrow];
    delete a.plan[today];
    a.plan[today] = real;
    assert.equal(s.anpdEnsureToday(), true);
    assert.ok(!a.plan[today].carry);
    assert.ok(a.plan[today].items.some((x) => x.subject === it.subject), "a adiada continua");
    assert.ok(a.plan[today].items.length > 1, "o resto do plano foi montado em volta");
  } finally { app.close(); }
});

test("ANPD: estudo concluído antes da regra nova ganha as revisões a partir do dia do estudo", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const sid = "t1.m5.s1";
    const it = s.anpdPinToday(sid);
    const sub = s.studiesState.anpd.subjects.find((x) => x.id === sid);
    const task = s.anpdEnsureTask(sub);
    // Como ficava antes: etapa Conhecimento feita, item do plano feito, sem revisões.
    task.stages.conhecimento.forEach((i) => { i.done = true; });
    it.done = true; it.doneAt = s.addDaysIso(iso(app), -2);
    assert.equal(task.reviewTopicId, "");
    s.anpdPrepare();
    const topic = s.studiesState.reviewTopics.find((t) => t.id === task.reviewTopicId);
    assert.ok(topic);
    assert.equal(topic.studyDate, s.addDaysIso(iso(app), -2));
    s.anpdPrepare();
    assert.equal(s.studiesState.reviewTopics.filter((t) => t.title === task.title).length, 1, "não duplica");
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});

test("ANPD: no Cronograma de hoje, o ✓ de um bloco feito desmarca (estudo volta e sai das revisões)", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const sid = "t1.m5.s1";
    const it = s.anpdPinToday(sid);
    s.anpdCompleteStudy(it.id);
    const task = s.studiesState.tasks.find((t) => t.anpdSubject === sid);
    assert.ok(task.reviewTopicId);
    app.window.confirm = () => true;
    s.currentView = "today";
    s.render();
    const btn = app.document.querySelector(`.rt-study [data-an-act="undo"][data-id="${it.id}"]`);
    assert.ok(btn && !btn.disabled, "o ✓ do bloco feito fica clicável");
    btn.click();
    const item = s.anpdPlanDay(iso(app)).items.find((x) => x.id === it.id);
    assert.equal(item.done, false, "voltou para fazer");
    assert.equal(task.reviewTopicId, "");
    assert.ok(!s.studiesState.reviewTopics.some((t) => t.title === task.title), "saiu das revisões");
    assert.ok(task.stages.conhecimento.every((i) => !i.done));
    // O plano não marca de novo sozinho.
    s.render();
    assert.equal(s.anpdPlanDay(iso(app)).items.find((x) => x.id === it.id).done, false);
    // Questões registradas e desmarcadas: o registro do dia sai.
    s.anpdCompleteStudy(it.id);
    const q = s.anpdPinToday(sid, "questoes");
    assert.equal(q.kind, "questoes");
    assert.ok(s.anpdRecordQuestions(sid, 10, 8, "", q.id));
    assert.equal(task.questions.length, 1);
    s.render();
    app.document.querySelector(`.rt-study [data-an-act="undo"][data-id="${q.id}"]`).click();
    assert.equal(task.questions.length, 0);
    assert.equal(s.anpdPlanDay(iso(app)).items.find((x) => x.id === q.id).done, false);
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});

test("ANPD: registro de desempenho pode ser excluído; R1 pendente sai do ciclo", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    const sid = s.studiesState.anpd.subjects[0].id;
    const task = giveHistory(s, app, sid, { q: [30, 23], r: [10, 7] });
    task.questions.push({ date: iso(app), total: 30, correct: 27, note: "" });
    s.setStudiesTab("anpdrev");
    const del = () => [...app.document.querySelectorAll('[data-an-act="del-perf"]')];
    assert.equal(del().length, 3);
    del().find((b) => b.dataset.list === "questions" && b.dataset.idx === "0").click();
    await wait(10);
    assert.deepEqual(Array.from(task.questions, (q) => q.correct), [27]);
    assert.equal(task.recalls.length, 1, "a recuperação fica");
    assert.equal(del().length, 2);
    // Dados antigos: a R1 pendente some; a R1 feita continua no histórico.
    const rv = (stage, done) => ({ stage, dayOffset: Number(stage.slice(1)), dueDate: iso(app), done });
    const out = s.normalizeStudies({
      anpd: { legacyPurged: true },
      reviewTopics: [
        { id: "ra", title: "A", reviews: [rv("R1", false), rv("R7", false)] },
        { id: "rb", title: "B", reviews: [rv("R1", true), rv("R7", false)] }
      ]
    }).reviewTopics;
    assert.deepEqual(out.map((t) => t.reviews.map((r) => r.stage)), [["R7"], ["R1", "R7"]]);
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});
