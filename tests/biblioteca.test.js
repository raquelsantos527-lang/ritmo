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
    assert.ok(s.bibState.trail.length === 8 && s.bibState.template.length === 9);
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

test("Biblioteca: gerar a semana pelo modelo usa o próximo tópico não estudado, um por dia, e não repete", async () => {
  await withApp((app, s) => {
    s.bibImportText(SEED);
    assert.ok(!s.bibState.disciplines.some((d) => ["Inglês", "Programação"].includes(d.name)), "o seed não tem mais Inglês nem Programação");
    const n = s.bibGenerateWeek("2026-11-23");
    assert.equal(n, 8, "um bloco de tópico novo por dia, mais as questões de sábado e a revisão de domingo");
    assert.equal(s.bibGenerateWeek("2026-11-23"), 0, "não repete");
    const pd = s.bibState.blocks.filter((b) => b.disciplineId === "pd" && b.tplId && b.type === "teoria");
    assert.equal(pd.length, 2);
    // segue a trilha da semana 1 e não repete tópico entre os dois blocos
    assert.deepEqual(Array.from(pd, (b) => b.topicId), ["pd-lgpd-01", "pd-lgpd-02"]);
    // Sexta tem dois blocos de tópico novo no modelo (Português e Constitucional): entra um, e na semana seguinte o outro.
    const friday = (iso) => s.bibState.blocks.filter((b) => b.date === iso && b.topicId).map((b) => b.disciplineId);
    const first = friday("2026-11-27");
    assert.equal(first.length, 1);
    s.bibGenerateWeek("2026-11-30");
    const second = friday("2026-12-04");
    assert.equal(second.length, 1);
    assert.notEqual(first[0], second[0], "alterna de semana em semana");
    const perDay = new Map();
    s.bibState.blocks.filter((b) => b.topicId && b.type !== "revisao").forEach((b) => perDay.set(b.date, (perDay.get(b.date) || 0) + 1));
    assert.ok([...perDay.values()].every((x) => x === 1), "nunca dois tópicos novos no mesmo dia");
    assert.equal(s.bibWeekStart("2026-11-29"), "2026-11-23", "domingo pertence à semana que começou na segunda");
  });
});

test("Biblioteca: abaixo de 80% o tópico volta em reforços (até 3), entra no ciclo das mais fracas e sai ao bater a meta", async () => {
  await withApp((app, s) => {
    s.bibImportText(SEED);
    s.bibGenerateWeek("2026-11-23");
    const block = s.bibState.blocks.find((b) => b.topicId === "pd-lgpd-01");
    const log = s.bibCompleteBlock(block.id, { minutes: 60, questions: 10, correct: 6 });
    assert.equal(log.accuracy.state, "again");
    const topic = () => s.bibState.topics.find((x) => x.id === "pd-lgpd-01");
    const reinforce = () => topic().reviews.filter((r) => r.id.startsWith("f"));
    assert.deepEqual(Array.from(reinforce(), (r) => r.due), ["2026-11-26"]);
    // Revisão de reforço ainda abaixo: outro reforço; depois de 3, para.
    assert.equal(s.bibDoReview("pd-lgpd-01", "f1", { questions: 10, correct: 5 }).state, "again");
    assert.equal(s.bibDoReview("pd-lgpd-01", "f2", { questions: 10, correct: 7 }).state, "again");
    assert.equal(s.bibDoReview("pd-lgpd-01", "f3", { questions: 10, correct: 7 }).state, "max");
    assert.equal(reinforce().length, 3);
    // Painel: acerto por matéria e o mais fraco no ciclo da semana.
    const m = s.bibMetrics("2026-11-23");
    const row = m.accuracy.find((x) => x.acc.questions > 0);
    assert.ok(row && row.acc.pct < 80);
    assert.equal(m.weak[0].topic.id, "pd-lgpd-01");
    s.bibGenerateWeek("2026-11-30");
    const sunday = s.bibState.blocks.find((b) => b.date === "2026-12-06" && b.type === "revisao");
    assert.equal(sunday.topicId, "pd-lgpd-01", "o bloco de revisões puxa o tópico mais fraco");
    // Bateu 80%: os reforços saem e ficam só as revisões normais.
    assert.equal(s.bibDoReview("pd-lgpd-01", "r1", { questions: 10, correct: 9 }).state, "ok");
    assert.equal(reinforce().length, 0);
    assert.deepEqual(Array.from(topic().reviews, (r) => r.days), [1, 7, 15, 30, 60]);
    // Revisão sem questões só marca como feita.
    assert.equal(s.bibDoReview("pd-lgpd-01", "r7"), null);
    s.renderBibTab && s.setStudiesTab("bpainel");
    assert.deepEqual(app.errors, []);
  });
});

test("Biblioteca: Inglês e Programação saem uma vez só (arquivadas, fora do modelo e sem blocos futuros)", async () => {
  await withApp(async (app, s) => {
    const cloudData = s.normalizeBib({
      disciplines: [{ id: "pd", name: "Proteção de Dados" }, { id: "en", name: "Inglês" }, { id: "prog", name: "Programação" }],
      template: [{ id: "t1", day: "seg", disciplineId: "pd", topic: "proximo" }, { id: "t2", day: "seg", disciplineId: "en", topic: "livre" }],
      blocks: [{ id: "b1", date: "2026-11-20", disciplineId: "en", status: "feito" }, { id: "b2", date: "2026-11-25", disciplineId: "prog" }, { id: "b3", date: "2026-11-25", disciplineId: "pd" }],
      logs: [{ id: "l1", date: "2026-11-20", disciplineId: "en", minutes: 30 }]
    });
    s.applyBibRemote(cloudData);
    await wait(20);
    const b = s.bibState;
    assert.deepEqual(b.disciplines.filter((d) => d.archived).map((d) => d.id).sort(), ["en", "prog"]);
    assert.deepEqual(b.template.map((t) => t.id), ["t1"]);
    assert.deepEqual(b.blocks.map((x) => x.id).sort(), ["b1", "b3"], "fica o histórico; sai o bloco futuro");
    assert.equal(b.logs.length, 1);
    // Desarquivar depois não é desfeito pelo ajuste (só roda uma vez).
    b.disciplines.find((d) => d.id === "en").archived = false;
    s.applyBibRemote(JSON.parse(JSON.stringify(b)));
    await wait(20);
    assert.equal(s.bibState.disciplines.find((d) => d.id === "en").archived, false);
  });
});

test("Biblioteca: concluir bloco gera registro, atualiza o tópico, agenda revisões e dá para desmarcar", async () => {
  await withApp((app, s) => {
    s.bibImportText(SEED);
    s.bibGenerateWeek("2026-11-23");
    const block = s.bibState.blocks.find((b) => b.topicId === "pd-lgpd-01");
    const log = s.bibCompleteBlock(block.id, { minutes: 75, questions: 10, correct: 8, note: "ok" });
    assert.equal(log.minutes, 75);
    assert.equal(s.bibState.blocks.find((b) => b.id === block.id).status, "feito");
    const t = s.bibState.topics.find((x) => x.id === "pd-lgpd-01");
    assert.equal(t.status, "em_estudo");
    assert.deepEqual(Array.from(t.reviews, (r) => r.days), [1, 7, 15, 30, 60]);
    assert.equal(t.reviews[0].due, "2026-11-24");
    // Indicadores calculados dos mesmos dados.
    const m = s.bibMetrics("2026-11-23");
    assert.equal(m.done, 1);
    assert.equal(m.planned, 8);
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
    assert.equal(app.document.querySelector("#studiesCount").textContent, "1", "contador = blocos de hoje que faltam (um tópico por dia)");
    // No Hoje, o bloco das 19:00 entra no bloco "Fim do dia", não num quadro à parte.
    app.document.querySelector('.nav-item[data-view="today"]').click();
    await wait(20);
    const fim = app.document.querySelector('.rt-block[data-block="noite"] .rt-studies');
    assert.ok(fim && /Estudo · 19:00/.test(fim.textContent), "estudo encaixado no bloco pelo horário");
    assert.match(app.document.querySelector(".rt-study").textContent, /já estão nos blocos do dia/);
    assert.deepEqual(app.errors, []);
  });
});

test("Biblioteca: cronograma importado entra nos blocos e substitui só os pendentes do período", async () => {
  await withApp((app, s) => {
    s.bibImportText(SEED);
    s.bibState.blocks.push(
      { id: "old-feito", date: "2026-12-11", time: "19:00", duration: 60, disciplineId: "pd", topicId: "", freeText: "x", type: "teoria", status: "feito", note: "", logId: "", tplId: "" },
      { id: "old-pend", date: "2026-12-12", time: "19:00", duration: 60, disciplineId: "pd", topicId: "", freeText: "y", type: "teoria", status: "pendente", note: "", logId: "", tplId: "t1" },
      { id: "fora", date: "2026-12-20", time: "19:00", duration: 60, disciplineId: "pd", topicId: "", freeText: "z", type: "teoria", status: "pendente", note: "", logId: "", tplId: "" });
    const file = { app: "Ritmo", tipo: "biblioteca", biblioteca: { disciplines: [], replaceBlocks: { from: "2026-12-11", to: "2026-12-18" },
      blocks: [{ id: "cr-1", date: "2026-12-12", time: "19:00", duration: 45, disciplineId: "pd", topicId: "pd-lgpd-02", type: "questoes", note: "Q3, Q11" }] } };
    const r = s.bibImportText(JSON.stringify(file));
    assert.equal(r.ok, true);
    assert.equal(r.added.blocks, 1);
    assert.equal(r.added.removedBlocks, 1);
    const ids = s.bibState.blocks.map((b) => b.id);
    assert.ok(ids.includes("old-feito") && ids.includes("fora") && ids.includes("cr-1") && !ids.includes("old-pend"));
    // Importar de novo não duplica.
    assert.equal(s.bibImportText(JSON.stringify(file)).added.blocks, 0);
  });
});

test("Biblioteca: zerar apaga tudo, mantém os ajustes únicos e dá para desfazer", async () => {
  await withApp((app, s) => {
    s.bibImportText(SEED);
    s.bibState.blocks.push({ id: "b1", date: "2026-11-23", time: "19:00", duration: 60, disciplineId: "pd", topicId: "pd-lgpd-02", freeText: "", type: "teoria", status: "pendente", note: "", logId: "", tplId: "" });
    s.bibState.migrations.push("teste-migracao");
    s.bibCommit();
    const before = JSON.stringify(s.bibState);
    s.bibResetAll();
    for (const k of ["disciplines", "matters", "topics", "blocks", "logs", "template", "trail"]) assert.equal(s.bibState[k].length, 0, k);
    assert.equal(s.bibState.concurso, null);
    assert.ok(s.bibState.migrations.includes("teste-migracao"));
    assert.equal(JSON.parse(app.window.localStorage.getItem("ritmo-biblioteca-v1")).topics.length, 0);
    assert.equal(s.bibUndo(), true);
    assert.equal(JSON.stringify(s.bibState), before);
  });
});
