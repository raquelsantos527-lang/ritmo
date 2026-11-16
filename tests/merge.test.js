// Merge de três vias (base = última versão sincronizada neste aparelho).
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers/load-app");

let app;
let mergeValue;
test.before(async () => {
  app = await loadApp();
  mergeValue = app.state.mergeValue;
});
test.after(() => app.close());

const plain = (v) => JSON.parse(JSON.stringify(v));
const reviews = (doneStages) => ["R1", "R7", "R15"].map((stage, i) => ({ stage, dayOffset: [1, 7, 15][i], done: doneStages.includes(stage) }));

test("cada aparelho concluiu uma etapa diferente: as duas ficam, sem repetir nem reordenar", () => {
  const topic = (done) => ({ reviewTopics: [{ id: "t1", title: "Penal", reviews: reviews(done) }] });
  const merged = plain(mergeValue(topic(["R1"]), topic(["R1", "R7"]), topic(["R1", "R15"])));
  assert.deepEqual(merged.reviewTopics[0].reviews.map((r) => r.stage), ["R1", "R7", "R15"]);
  assert.deepEqual(merged.reviewTopics[0].reviews.map((r) => r.done), [true, true, true]);
});

test("item novo nos dois lados: ficam os dois", () => {
  const merged = plain(mergeValue({ list: [] }, { list: [{ id: "a" }] }, { list: [{ id: "b" }] }));
  assert.deepEqual(merged.list.map((x) => x.id).sort(), ["a", "b"]);
});

test("item excluído aqui não volta da nuvem", () => {
  const merged = plain(mergeValue({ list: [{ id: "a" }] }, { list: [] }, { list: [{ id: "a" }] }));
  assert.deepEqual(merged.list, []);
});

test("chave de mapa apagada aqui não volta (orçamentos, retratos)", () => {
  const merged = plain(mergeValue({ budgets: { mercado: 500, lazer: 200 } }, { budgets: { mercado: 500 } }, { budgets: { mercado: 500, lazer: 200 } }));
  assert.deepEqual(merged.budgets, { mercado: 500 });
});

test("campos diferentes do mesmo item mudados em cada aparelho: os dois valem", () => {
  const base = { list: [{ id: "a", title: "X", done: false }] };
  const merged = plain(mergeValue(base, { list: [{ id: "a", title: "Y", done: false }] }, { list: [{ id: "a", title: "X", done: true }] }));
  assert.deepEqual(merged.list, [{ id: "a", title: "Y", done: true }]);
});

test("item de etapa de estudo mexido nos dois aparelhos continua um só (não repete 'Resolver questões')", () => {
  const task = (items) => ({ tasks: [{ id: "a1", title: "Improbidade", stages: { solidificacao: items } }] });
  const base = task([{ text: "Resolver questões", done: false, date: "2026-11-07" }]);
  const local = task([{ text: "Resolver questões", done: true, date: "2026-11-07" }]);
  const remote = task([{ text: "Resolver questões", done: false, date: "2026-11-09", slot: "noite" }, { text: "Refazer questões (R7 com dificuldade)", done: false }]);
  const merged = plain(mergeValue(base, local, remote)).tasks[0].stages.solidificacao;
  assert.deepEqual(merged, [
    { text: "Resolver questões", done: true, date: "2026-11-09", slot: "noite" },
    { text: "Refazer questões (R7 com dificuldade)", done: false }
  ], "um item só, com o feito daqui e o dia de lá; o item novo de lá entra");
  // Cópias que já existiam somem ao abrir o app, ficando feito se alguma estava feita.
  const cleaned = plain(app.state.normalizeStudies({ anpd: { legacyPurged: true }, tasks: [{ id: "a1", title: "Improbidade", stages: { solidificacao: [
    { text: "Resolver questões", done: false, date: "2026-11-05" }, { text: "Resolver questões", done: true, date: "2026-11-09" },
    { text: "Resolver questões", done: false }, { text: "Caderno de erros", done: false }
  ] } }] })).tasks[0].stages.solidificacao;
  assert.deepEqual(cleaned, [{ text: "Resolver questões", done: true, date: "2026-11-09" }, { text: "Caderno de erros", done: false }]);
});
