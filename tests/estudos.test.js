const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, wait } = require("./helpers/load-app");

// Segunda-feira fixa.
const NOW = "2026-12-28T09:00";
const PATH12 = "users/A/ritmo_state/12";
const PATH10 = "users/A/ritmo_state/10";

async function withApp(fn, opts = {}) {
  const app = await loadApp({ now: NOW, ...opts });
  try {
    await app.login("A");
    await wait(60);
    await fn(app, app.state);
    assert.deepEqual(Array.from(app.errors), []);
  } finally { app.close(); }
}

test("Estudos: edital da ANPD cadastrado, com ids únicos", async () => {
  await withApp((app, s) => {
    assert.equal(s.EDITAL_DISCIPLINES.length, 7);
    assert.equal(s.EDITAL_SUBJECTS.length, 54);
    assert.equal(new Set(Array.from(s.EDITAL_SUBJECTS, (x) => x.id)).size, 54);
    const subs = s.EDITAL_SUBJECTS.reduce((n, x) => n + x.subs.length, 0);
    assert.equal(subs, 171);
    assert.equal(s.estState.examDate, "2027-04-18");
    assert.equal(s.estState.contests.length, 5);
  });
});

test("Estudos: sugestões, revisões 1/7/30 e conteúdo novo sempre presente", async () => {
  await withApp((app, s) => {
    let sug = s.estSuggestions(s.today());
    assert.equal(sug.length, 3);
    assert.equal(sug[0].subject.disciplineId, "pd");
    assert.equal(new Set(Array.from(sug, (x) => x.subject.disciplineId)).size, 3);
    s.estSetStatus("pd-1", "estudado");
    assert.deepEqual(Array.from(s.estProgress("pd-1").reviews, (r) => r.due), ["2026-12-29", "2027-01-04", "2027-01-27"]);
    ["pd-2", "pd-3", "pd-4"].forEach((id) => s.estSetStatus(id, "estudado"));
    sug = s.estSuggestions("2027-01-10");
    assert.equal(sug.length, 3);
    assert.equal(sug.filter((x) => x.kind === "revisao").length, 2);
    assert.equal(sug.filter((x) => x.kind === "novo").length, 1);
    s.estSetStatus("adm-1", "andamento");
    assert.equal(s.estSuggestions(s.today()).find((x) => x.kind === "novo").subject.id, "adm-1");
  });
});

test("Estudos: foco marca em andamento, registro conta na meta e a sequência não acumula", async () => {
  await withApp((app, s) => {
    s.estFocusStart("pd-1", "novo");
    assert.equal(s.estProgress("pd-1").status, "andamento");
    assert.ok(s.estFocusGet().startedAt);
    s.estRegisterStudy({ subjectId: "pd-1", kind: "novo", minutes: 30, questions: 10, correct: 7, date: "2026-12-26" });
    s.estRegisterStudy({ subjectId: "pd-1", kind: "novo", minutes: 45, date: "2026-12-27" });
    assert.equal(s.estStreak(s.today()), 2);
    s.estRegisterStudy({ subjectId: "pd-1", kind: "novo", minutes: 30, questions: 4, correct: 4 });
    assert.equal(s.estStreak(s.today()), 3);
    const week = s.estWeekStats(s.today());
    assert.equal(week.minutes, 30);
    assert.equal(week.lastMinutes, 75);
    assert.equal(week.pct, 100);
    assert.equal(s.estDayGoal(s.today()), 180);
    s.estState.settings.longDays = [1];
    assert.equal(s.estDayGoal(s.today()), 240);
  });
});

test("Estudos: subassuntos completos marcam o assunto como estudado", async () => {
  await withApp((app, s) => {
    s.estToggleSub("pd-2", "2.1", true);
    assert.equal(s.estProgress("pd-2").status, "andamento");
    s.estToggleSub("pd-2", "2.2", true);
    assert.equal(s.estProgress("pd-2").status, "estudado");
    assert.equal(s.estEditalStats().studied, 1);
  });
});

test("Caderno de erros: 1, 7 e 30 dias; errar de novo reinicia", async () => {
  await withApp((app, s) => {
    s.estSaveError({ disciplineId: "pd", subjectId: "pd-1", statement: "q", mistake: "m", rule: "r" });
    const id = s.estState.errors[0].id;
    const get = () => s.estState.errors.find((e) => e.id === id);
    assert.equal(get().due, "2026-12-29");
    s.estAnswerError(id, true);
    assert.equal(get().due, "2027-01-04");
    s.estAnswerError(id, false);
    assert.equal(get().stage, 0);
    s.estAnswerError(id, true); s.estAnswerError(id, true); s.estAnswerError(id, true);
    assert.equal(get().due, "");
    const stats = s.estErrorStats(s.today());
    assert.equal(stats.mastered, 1);
    assert.equal(stats.pending, 0);
  });
});

test("Migração: copia a biblioteca anterior uma vez, sem mexer nela", async () => {
  const library = { version: 1, disciplines: [], matters: [], blocks: [],
    topics: [
      { id: "pd-lgpd-02", name: "Princípios", status: "revisado", sources: [{ id: "f1", name: "LGPD", provisions: "art. 6º", url: "https://exemplo.gov.br/lgpd" }] },
      { id: "reg-02", name: "AIR", status: "nao_iniciado", sources: [{ id: "f2", name: "Guia de AIR", url: "" }] }
    ],
    logs: [{ id: "l1", date: "2026-12-20", topicId: "pd-lgpd-02", minutes: 60, questions: 10, correct: 8, note: "", createdAt: 1 }] };
  const cloud = new Map([[PATH10, { data: library }]]);
  const before = JSON.stringify(cloud.get(PATH10));
  await withApp(async (app, s) => {
    await wait(100);
    assert.ok(s.estState.migrated);
    assert.equal(s.estState.sessions.length, 1);
    assert.equal(s.estState.sessions[0].subjectId, "pd-1");
    assert.equal(s.estProgress("pd-1").status, "andamento");
    assert.equal(s.estState.materials.find((m) => m.id === "m-f1").subjectId, "pd-1");
    assert.equal(s.estState.materials.find((m) => m.id === "m-f2").subjectId, "", "sem assunto vai para Triar");
    await wait(100);
    assert.equal(cloud.get(PATH12).data.sessions.length, 1);
    assert.equal(JSON.stringify(cloud.get(PATH10)), before);
    s.estState.migrated = "";
    await s.estMigrate();
    assert.equal(s.estState.sessions.length, 1, "rodar de novo não duplica");
    assert.equal(s.estState.materials.length, 2);
  }, { cloud });
});

test("Estudos: todas as telas e o Hoje desenham, e o backup inclui o doc 12", async () => {
  await withApp((app, s) => {
    const d = app.document;
    s.estSaveError({ disciplineId: "pd", subjectId: "pd-1", statement: "<img src=x>", mistake: "", rule: "r" });
    s.estSaveMaterial({ title: "Solto", url: "", subjectId: "", note: "" });
    s.estSaveMaterial({ title: "Da LGPD", url: "https://exemplo.gov.br/", subjectId: "pd-1", note: "" });
    s.currentView = "studies";
    s.render();
    for (const tab of ["dia", "plano", "edital", "erros", "radar", "bib"]) {
      s.setStudiesTab(tab);
      assert.ok(d.querySelector("#estPanel").textContent.length > 40, tab);
    }
    s.setStudiesTab("dia");
    assert.match(d.querySelector("#estPanel").textContent, /Da LGPD/);
    assert.doesNotMatch(d.querySelector("#estPanel").textContent, /Solto/, "Meu dia não mostra a biblioteca inteira");
    assert.equal(d.querySelector("#estPanel img"), null);
    s.currentView = "today";
    s.render();
    assert.match(d.body.textContent, /Estudo de hoje/);
    s.currentView = "calendar"; s.render();
    s.currentView = "week"; s.render();
    assert.ok(s.SYNCED_DOC_IDS.includes(12) && !s.SYNCED_DOC_IDS.includes(10));
    assert.ok(s.BACKUP_SECTIONS.some((x) => x.id === 10) && s.BACKUP_SECTIONS.some((x) => x.id === 12));
  });
});

test("Estudos: plano começa em 22/12 e os alertas PPP aparecem", async () => {
  await withApp((app, s) => {
    assert.equal(s.estDayGoal("2026-12-21"), 0);
    assert.equal(s.estDayGoal("2026-12-22"), 180);
    assert.deepEqual(Array.from(s.estAlerts("2026-12-21"), (d) => d.id), ["anpd-ini"]);
    assert.ok(Array.from(s.estAlerts("2027-01-02"), (d) => d.id).includes("anpd-fim"));
    assert.ok(Array.from(s.estAlerts("2027-06-05"), (d) => d.id).includes("anpd-het"));
    // Estado salvo pela v159 ganha as datas; data excluída depois não volta.
    const old = JSON.parse(JSON.stringify(s.estState));
    delete old.seed; delete old.startDate;
    old.contests[0].dates = old.contests[0].dates.filter((d) => d.id !== "anpd-het");
    assert.ok(s.normalizeEst(old).contests[0].dates.some((d) => d.id === "anpd-het"));
    assert.equal(s.normalizeEst(old).startDate, "2026-12-22");
    old.seed = 1;
    assert.ok(!s.normalizeEst(old).contests[0].dates.some((d) => d.id === "anpd-het"));
  });
});
