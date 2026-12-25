const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, wait } = require("./helpers/load-app");

const PATH12 = "users/A/ritmo_state/12";
async function withApp(now, fn, opts = {}) {
  const app = await loadApp({ now, ...opts });
  try {
    await app.login("A");
    await wait(60);
    await fn(app, app.state);
    assert.deepEqual(Array.from(app.errors), []);
  } finally { app.close(); }
}
const ids = (day) => Array.from(day.items, (x) => x.id);

test("Cronograma: aulas e simulados cabem até a prova, sem repetir, com as metas padrão", async () => {
  await withApp("2026-12-24T14:00", (app, s) => {
    assert.equal(Array.from(s.PLAN_ITEMS.values()).filter((x) => x.type === "aula").length, 348);
    const subjects = new Set(Array.from(s.EDITAL_SUBJECTS, (x) => x.id));
    s.PLAN_COURSES.forEach((c) => c.blocks.forEach((b) => b.subjects.forEach((id) => assert.ok(subjects.has(id), id))));
    const plan = s.planBuild();
    assert.equal(plan.days[0].date, "2026-12-28");
    assert.equal(plan.days.at(-1).date, "2027-04-17");
    // Com 348 aulas e 3 h por dia, oito segundas voltas ficam de fora; um dia longo por semana resolve.
    assert.deepEqual({ ...plan.missing }, { lessons: 0, sims: 0, seconds: 8, finals: 0 });
    s.estState.settings.longDays = [6];
    assert.deepEqual({ ...s.planBuild().missing }, { lessons: 0, sims: 0, seconds: 0, finals: 0 });
    s.estState.settings.longDays = [];
    const all = Array.from(plan.days).flatMap(ids);
    assert.equal(new Set(all).size, all.length);
    plan.days.forEach((d) => assert.ok(d.errors + d.items.reduce((n, x) => n + x.minutes, 0) <= 180, d.date));
    assert.equal(plan.days.at(-1).items.length, 0);
    // Aulas de cada curso em ordem, e simulado só depois das aulas do bloco.
    const at = new Map(all.map((id, i) => [id, i]));
    s.PLAN_COURSES.forEach((c) => {
      const order = c.blocks.flatMap((b) => b.lessons.map((l) => at.get(l.id)));
      assert.ok(order.every((x, i) => !i || x > order[i - 1]), c.id);
      c.blocks.forEach((b) => b.lessons.forEach((l) => assert.ok(at.get(l.id) < at.get(`${c.id}:s${b.n}`))));
    });
    // A segunda volta só vem depois do simulado do mesmo bloco, com 14 dias se for adiantada.
    const dateOf = new Map(Array.from(plan.days).flatMap((d) => ids(d).map((id) => [id, d.date])));
    const early = Array.from(plan.days).filter((d) => d.phase === "primeira").flatMap(ids).filter((id) => /:v\d+$/.test(id));
    assert.ok(early.length > 0);
    early.forEach((id) => assert.ok(new Date(dateOf.get(id)) - new Date(dateOf.get(id.replace(":v", ":s"))) >= 14 * 864e5, id));
    // Quatro matérias diferentes no primeiro dia.
    assert.equal(new Set(plan.days[0].items.filter((x) => x.type === "aula").map((x) => x.course.id)).size, 4);
    if (process.env.PLAN_DUMP) require("fs").writeFileSync(process.env.PLAN_DUMP, JSON.stringify(plan.days.map((d) => [d.date, d.phase, d.errors, d.items.map((x) => [x.course ? x.course.name : "", x.label, x.minutes])])) + "\n" + plan.firstEnd);
  });
});

test("Cronograma: marcar hoje mantém o dia; no dia seguinte o que faltou volta", async () => {
  const cloud = new Map();
  let today1;
  await withApp("2026-12-28T09:00", async (app, s) => {
    today1 = ids(s.planBuild().days[0]);
    s.planToggle(today1[0], true);
    s.planToggle(today1[1], true);
    const plan = s.planBuild();
    assert.deepEqual(ids(plan.days[0]), today1);
    assert.ok(!plan.days.slice(1).some((d) => ids(d).includes(today1[0])));
    s.planToggle(today1[1], false);
    assert.equal(s.planDone(today1[1]), false);
    await wait(80);
    assert.equal(cloud.get(PATH12).data.plan.done.length, 1);
  }, { cloud });
  await withApp("2026-12-30T09:00", (app, s) => {
    const day = s.planBuild().days[0];
    assert.equal(day.date, "2026-12-30");
    assert.ok(!ids(day).includes(today1[0]));
    assert.ok(ids(day).includes(today1[1]));
  }, { cloud });
});

test("Cronograma: aulas marcadas andam com o assunto do edital", async () => {
  await withApp("2026-12-28T09:00", (app, s) => {
    const lessons = s.PLAN_COURSES.find((c) => c.id === "pd").blocks[9].lessons;
    lessons.forEach((l) => s.planToggle(l.id, true));
    assert.equal(s.estProgress("pd-10").status, "estudado");
    s.planToggle("pt:5.1", true);
    assert.equal(s.estProgress("pt-5").status, "andamento");
  });
});

test("Cronograma: dias sem estudo e pouco tempo avisam o que fica de fora", async () => {
  await withApp("2026-12-28T09:00", (app, s) => {
    s.estState.settings.restDays = [0];
    assert.equal(s.estDayGoal("2027-01-03"), 0);
    assert.ok(s.planBuild().days.filter((d) => new Date(d.date + "T12:00").getDay() === 0).every((d) => d.rest && !d.items.length));
    s.estState.settings.newMinutes = 30;
    s.currentView = "studies";
    s.setStudiesTab("plano");
    assert.ok(s.planBuild().missing.lessons > 0);
    assert.match(app.document.querySelector("#estPanel").textContent, /Neste ritmo não cabe tudo/);
  });
});

test("Cronograma: tela, Meu dia e janela de metas", async () => {
  await withApp("2026-12-28T09:00", (app, s) => {
    const doc = app.document;
    s.currentView = "studies";
    s.setStudiesTab("dia");
    assert.match(doc.querySelector("#estPanel").textContent, /Cronograma de hoje/);
    s.setStudiesTab("plano");
    const box = doc.querySelector("#estPanel [data-es-plan]");
    box.checked = true;
    box.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    assert.equal(s.estState.plan.done.length, 1);
    assert.ok(doc.querySelector("#estPanel .es-plan-item.done"));
    assert.match(doc.querySelector('#estPanel a[href^="https://claude.ai/artifact/"]').textContent, /Abrir curso/);
    doc.querySelector('#estPanel [data-es="settings"]').click();
    const rest = doc.querySelector('#anpdDialog [name="rest0"]');
    rest.checked = true;
    rest.form.dispatchEvent(new app.window.Event("submit", { bubbles: true, cancelable: true }));
    assert.deepEqual(Array.from(s.estState.settings.restDays), [0]);
  });
});
