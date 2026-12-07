// Acerto da matéria nas revisões e no cronograma, e "Reformular a partir de amanhã".
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, wait } = require("./helpers/load-app");

const MONDAY = "2026-11-09T09:00";
async function openStudies(app) {
  await app.login("A");
  app.document.querySelector('.nav-item[data-view="studies"]').click();
  await wait(30);
  return app.state;
}
function addSubjectQuestions(s, name, total, correct) {
  const id = s.ensureStudySubject(name);
  s.studiesState.tasks.push({ id: "q-" + name, title: "Q " + name, subject: id, date: "", done: false, createdAt: 1, stages: { conhecimento: [], reconhecimento: [], solidificacao: [] }, questions: [{ date: "2026-11-01", total, correct, note: "" }] });
}
function topicOf(s, title, subject, offsets, dueFrom) {
  const reviews = offsets.map((d, i) => ({ stage: "R" + d, dayOffset: d, dueDate: dueFrom[i], done: false, completedAt: null, score: "", notes: "" }));
  const topic = { id: "rt-" + title, subject, title, studyDate: "2026-10-01", difficulty: "medium", cycleModel: "classic", customIntervals: offsets, reviews, notes: "", createdAt: "x" };
  s.studiesState.reviewTopics.push(topic);
  return topic;
}

test("Acerto da matéria: fraca com 10+ questões, forte com 85%, poucas questões não conta", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    addSubjectQuestions(s, "Fraca", 20, 10);
    addSubjectQuestions(s, "Forte", 20, 18);
    addSubjectQuestions(s, "Pouca", 5, 1);
    assert.equal(s.studySubjectLevel("Fraca").level, "weak");
    assert.equal(s.studySubjectLevel("Forte").level, "strong");
    assert.equal(s.studySubjectLevel("Pouca").level, "");
    assert.deepEqual(Array.from(s.studyWeakSubjects(), (x) => x.name), ["Fraca"]);
  } finally { app.close(); }
});

test("Matéria fraca antecipa a próxima revisão mesmo com acerto médio; forte espaça mais", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    addSubjectQuestions(s, "Fraca", 20, 10);
    addSubjectQuestions(s, "Forte", 20, 19);
    const today = s.today();
    const mk = (title, subject) => topicOf(s, title, subject, [7, 15, 30, 60], [today, s.addDaysIso(today, 8), s.addDaysIso(today, 23), s.addDaysIso(today, 53)]);
    const weak = mk("A", "Fraca"), strong = mk("B", "Forte");
    // 70% na revisão: matéria fraca puxa a R15 para antes (8 dias -> 6).
    const p1 = s.studyReviewPace(weak, weak.reviews[0], 70, { grade: "medio" });
    assert.ok(p1 && p1.bySubject && p1.sooner);
    assert.ok(weak.reviews[1].dueDate < s.addDaysIso(today, 8));
    // 90% em matéria forte: vai mais longe que 1,5x.
    const p2 = s.studyReviewPace(strong, strong.reviews[0], 90, { grade: "bem" });
    assert.ok(p2 && !p2.sooner);
    assert.ok(strong.reviews[1].dueDate >= s.addDaysIso(today, 13));
  } finally { app.close(); }
});

test("Reformular a partir de amanhã: revisões vencidas se espalham, fracas primeiro, até 3 por dia", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    addSubjectQuestions(s, "Fraca", 20, 8);
    const today = s.today();
    const old = (d) => s.addDaysIso(today, -d);
    const list = [];
    for (let i = 0; i < 7; i++) list.push(topicOf(s, "T" + i, i === 6 ? "Fraca" : "Outra", [7, 15], [old(10 - i), s.addDaysIso(today, 2)]));
    const r = s.flowSpreadLateReviews(null);
    assert.equal(r.topics, 7);
    const days = {};
    list.forEach((t) => { const d = t.reviews[0].dueDate; assert.ok(d > today, "nenhuma fica em hoje ou antes"); days[d] = (days[d] || 0) + 1; });
    assert.ok(Object.values(days).every((n) => n <= 3), "no máximo 3 por dia");
    assert.equal(list[6].reviews[0].dueDate, s.addDaysIso(today, 1), "matéria fraca primeiro, amanhã");
    list.forEach((t) => assert.ok(t.reviews[1].dueDate >= s.addDaysIso(t.reviews[0].dueDate, 8), "a seguinte guarda o espaço"));
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});

test("Reformular a partir de amanhã (fila contínua): nada fica atrasado e hoje não ganha tema novo", async () => {
  const app = await loadApp({ now: MONDAY });
  try {
    const s = await openStudies(app);
    s.createMixSchedule();
    const today = s.today();
    const content = s.mixContentTasks();
    assert.ok(content.length > 5);
    // Três temas ficaram para trás sem começar.
    content.slice(0, 3).forEach((t) => { t.date = s.addDaysIso(today, -4); });
    const before = new Set(content.filter((t) => t.date === today).map((t) => t.id));
    const r = s.flowRestartTomorrow();
    assert.ok(r.queued + r.late >= 3);
    const pending = s.mixContentTasks().filter((t) => !t.done);
    assert.ok(pending.every((t) => !t.date || t.date >= today), "nenhum tema pendente com data passada");
    const todays = pending.filter((t) => t.date === today).map((t) => t.id);
    assert.ok(todays.every((id) => before.has(id)), "hoje não ganhou tema novo");
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});
