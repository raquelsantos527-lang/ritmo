const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { loadApp, wait } = require("./helpers/load-app");

// Segunda-feira fixa: nada aqui depende do dia em que os testes rodam.
const MONDAY = "2026-11-23T09:00";
const SEED = fs.readFileSync(path.join(__dirname, "..", "seeds", "seed-biblioteca-anpd.json"), "utf8");
const seedObj = JSON.parse(SEED);
const seedTopics = seedObj.disciplinas.flatMap((d) => d.materias.flatMap((m) => m.topicos));

async function withApp(fn) {
  const app = await loadApp({ now: MONDAY });
  try {
    await app.login("A");
    await wait(30);
    await fn(app, app.state);
  } finally { app.close(); }
}

test("Biblioteca: importa o seed inteiro, com fontes, selo 'a verificar' e sem inventar nada", async () => {
  await withApp((app, s) => {
    const r = s.bibImportText(SEED);
    assert.equal(r.ok, true);
    assert.equal(s.bibState.disciplines.length, seedObj.disciplinas.length);
    assert.equal(s.bibState.topics.length, seedTopics.length);
    const seedSources = seedTopics.reduce((n, t) => n + t.fontes.length, 0);
    assert.equal(s.bibState.topics.reduce((n, t) => n + t.sources.length, 0), seedSources);
    // 'a_verificar' vira selo; url vazia continua vazia.
    const eca = s.bibState.topics.find((t) => t.id === "pd-lgpd-05").sources.find((x) => x.name.startsWith("ECA Digital"));
    assert.equal(eca.verify, true);
    assert.equal(eca.url, "");
    const art = s.bibState.topics.find((t) => t.id === "pd-lgpd-02").sources[0];
    assert.equal(art.provisions, "art. 6º");
    assert.equal(art.verify, false);
    assert.ok(s.bibState.trail.length === 8 && s.bibState.template.length === 14);
  });
});

test("Biblioteca: importar de novo não duplica nem apaga o progresso e as edições", async () => {
  await withApp((app, s) => {
    s.bibImportText(SEED);
    const t = s.bibState.topics.find((x) => x.id === "pd-lgpd-01");
    t.status = "dominado"; t.name = "Meu nome"; t.sources[0].note = "minha nota";
    const before = s.bibState.topics.length;
    const r = s.bibImportText(SEED);
    assert.equal(r.added.topics, 0);
    assert.equal(s.bibState.topics.length, before);
    const again = s.bibState.topics.find((x) => x.id === "pd-lgpd-01");
    assert.equal(again.status, "dominado");
    assert.equal(again.name, "Meu nome");
    assert.equal(again.sources[0].note, "minha nota");
    assert.equal(s.bibImportText("isso não é json").ok, false);
    assert.equal(s.bibImportText("{\"a\":1}").ok, false);
  });
});

test("Biblioteca: grava no documento 10 da nuvem, entra nos backups e na sincronização", async () => {
  await withApp(async (app, s) => {
    s.bibImportText(SEED);
    await wait(200);
    const doc = app.cloud.get("users/A/ritmo_state/10");
    assert.ok(doc, "doc 10 existe na nuvem");
    assert.equal(doc.data.topics.length, seedTopics.length);
    assert.ok(s.SYNCED_DOC_IDS.includes(10));
    assert.ok(s.BACKUP_SECTIONS.some((x) => x.id === 10));
    // Nada de lista dentro de lista (o Firestore recusa).
    const nested = (v) => Array.isArray(v) && v.some((x) => Array.isArray(x) || nested(x));
    const walk = (o) => o && typeof o === "object" && Object.values(o).some((v) => nested(v) || walk(v));
    assert.equal(walk(doc.data), false);
  });
});

test("Biblioteca: gerar a semana pelo modelo usa o próximo tópico não estudado e não repete", async () => {
  await withApp((app, s) => {
    s.bibImportText(SEED);
    const n = s.bibGenerateWeek("2026-11-23");
    assert.equal(n, 14);
    assert.equal(s.bibGenerateWeek("2026-11-23"), 0, "não repete");
    const pd = s.bibState.blocks.filter((b) => b.disciplineId === "pd" && b.tplId && b.type === "teoria");
    assert.equal(pd.length, 2);
    // segue a trilha da semana 1 e não repete tópico entre os dois blocos
    assert.deepEqual(Array.from(pd, (b) => b.topicId), ["pd-lgpd-01", "pd-lgpd-02"]);
    const en = s.bibState.blocks.filter((b) => b.disciplineId === "en");
    assert.equal(en.length, 3);
    assert.ok(en.every((b) => b.topicId === "" && b.status === "pendente"));
    assert.equal(s.bibWeekStart("2026-11-29"), "2026-11-23", "domingo pertence à semana que começou na segunda");
  });
});

test("Biblioteca: concluir bloco gera registro, atualiza o tópico, agenda revisões e dá para desmarcar", async () => {
  await withApp((app, s) => {
    s.bibImportText(SEED);
    s.bibGenerateWeek("2026-11-23");
    const block = s.bibState.blocks.find((b) => b.topicId === "pd-lgpd-01");
    const log = s.bibCompleteBlock(block.id, { minutes: 75, questions: 10, correct: 7, note: "ok" });
    assert.equal(log.minutes, 75);
    assert.equal(s.bibState.blocks.find((b) => b.id === block.id).status, "feito");
    const t = s.bibState.topics.find((x) => x.id === "pd-lgpd-01");
    assert.equal(t.status, "em_estudo");
    assert.deepEqual(Array.from(t.reviews, (r) => r.days), [1, 7, 15, 30, 60]);
    assert.equal(t.reviews[0].due, "2026-11-24");
    // Indicadores calculados dos mesmos dados.
    const m = s.bibMetrics("2026-11-23");
    assert.equal(m.done, 1);
    assert.equal(m.planned, 14);
    assert.equal(m.totalMinutes, 75);
    assert.equal(m.streak, 1);
    assert.equal(s.bibMetrics("2026-11-25").dueReviews, 1);
    // Editar o registro muda o indicador; desmarcar apaga o registro.
    s.bibSaveLog({ id: log.id, minutes: 30 });
    assert.equal(s.bibMetrics("2026-11-23").totalMinutes, 30);
    s.bibReopenBlock(block.id);
    assert.equal(s.bibState.logs.length, 0);
    assert.equal(s.bibState.blocks.find((b) => b.id === block.id).status, "pendente");
    assert.equal(s.bibUndo(), true, "desfazer volta o registro");
    assert.equal(s.bibState.logs.length, 1);
  });
});

test("Biblioteca: excluir tópico mantém o bloco como texto livre; busca acha lei e artigo", async () => {
  await withApp((app, s) => {
    s.bibImportText(SEED);
    s.bibGenerateWeek("2026-11-23");
    const block = s.bibState.blocks.find((b) => b.topicId === "pd-lgpd-01");
    s.bibDeleteTopic("pd-lgpd-01");
    const after = s.bibState.blocks.find((b) => b.id === block.id);
    assert.equal(after.topicId, "");
    assert.ok(after.freeText.startsWith("Fundamentos"));
    assert.equal(s.bibUndo(), true);
    assert.ok(s.bibState.topics.some((t) => t.id === "pd-lgpd-01"));
    const hits = Array.from(s.bibSearch("art. 6º"), (t) => t.id);
    assert.ok(hits.includes("pd-lgpd-02"));
    assert.ok(Array.from(s.bibSearch("resolução 19"), (t) => t.id).includes("pd-lgpd-09"));
    assert.deepEqual(Array.from(s.bibSearch("xyzxyz")), []);
  });
});

test("Biblioteca: as telas novas desenham sem erro e o Hoje lê os mesmos blocos", async () => {
  await withApp(async (app, s) => {
    app.document.querySelector('.nav-item[data-view="studies"]').click();
    await wait(30);
    assert.equal(s.studiesTab, "bhoje", "a aba inicial é a da biblioteca");
    assert.ok(/biblioteca está vazia/i.test(app.document.querySelector("#studiesPanelBib").textContent));
    s.bibImportText(SEED);
    s.bibGenerateWeek("2026-11-23");
    for (const tab of ["bhoje", "bsemana", "bbib", "blog", "bpainel"]) {
      s.setStudiesTab(tab);
      assert.ok(app.document.querySelector("#studiesPanelBib").textContent.length > 20, tab);
    }
    s.setStudiesTab("bhoje");
    const text = app.document.querySelector("#studiesPanelBib").textContent;
    assert.ok(/Blocos de hoje/.test(text) && /O que estudar hoje/.test(text));
    assert.ok(app.document.querySelector("#studiesPanelBib a[href^='https://www.planalto.gov.br']"), "link da fonte clicável");
    assert.ok(/Blocos de hoje/.test(s.bibRoutineHtml()));
    assert.equal(app.document.querySelector("#studiesCount").textContent, "2", "contador = blocos de hoje que faltam");
  });
});

test("Biblioteca: numa sexta, gerar a semana começa de hoje (sem blocos em dias que já passaram)", async () => {
  const app = await loadApp({ now: "2026-11-20T09:00" });
  try {
    await app.login("A");
    await wait(30);
    const s = app.state;
    s.bibImportText(SEED);
    s.bibGenerateWeek("2026-11-20");
    assert.ok(s.bibState.blocks.length > 0);
    assert.ok(s.bibState.blocks.every((b) => b.date >= "2026-11-20"), "nenhum bloco antes de hoje");
  } finally { app.close(); }
});
