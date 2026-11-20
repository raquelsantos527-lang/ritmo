const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, wait } = require("./helpers/load-app");

// Outro aparelho grava em Estudos enquanto este está com algo em foco.
const subjectNames = (s) => Array.from(s.studiesState.subjects, (m) => m.name).sort();
function cloudFromOtherDevice(app, path, change) {
  const next = structuredClone(app.cloud.get(path));
  change(next.data);
  app.fb._silentSet(path, next);
  app.fb._notify(path);
}

test("sincronização: caixa de seleção marcada (em foco) não segura a mudança do outro aparelho", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const path = "users/A/ritmo_state/4";
    // Conta que já passou pela limpeza única do conteúdo antigo (senão as
    // matérias sem assunto da ANPD somem na primeira leitura da nuvem).
    app.state.studiesState.anpd.legacyPurged = true;
    app.state.studiesState.subjects.push({ id: "m1", name: "Penal" });
    app.state.saveStudies();
    await wait(150);
    // Clicar numa caixa de seleção deixa o foco nela (no celular também).
    const box = app.document.createElement("input");
    box.type = "checkbox";
    app.document.body.appendChild(box);
    box.focus();
    cloudFromOtherDevice(app, path, (d) => d.subjects.push({ id: "m2", name: "Civil" }));
    await wait(200);
    assert.deepEqual(subjectNames(app.state), ["Civil", "Penal"], "a mudança do outro aparelho aparece");
  } finally {
    app.close();
  }
});

test("sincronização: gravar aqui enquanto a mudança do outro aparelho espera (digitando) não apaga a dela", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const path = "users/A/ritmo_state/4";
    // Conta que já passou pela limpeza única do conteúdo antigo (senão as
    // matérias sem assunto da ANPD somem na primeira leitura da nuvem).
    app.state.studiesState.anpd.legacyPurged = true;
    app.state.studiesState.subjects.push({ id: "m1", name: "Penal" });
    app.state.saveStudies();
    await wait(150);
    const field = app.document.createElement("input");
    field.type = "text";
    app.document.body.appendChild(field);
    field.focus();
    // O celular cria "Civil"; este aparelho está digitando, então a tela espera...
    cloudFromOtherDevice(app, path, (d) => d.subjects.push({ id: "m2", name: "Civil" }));
    await wait(100);
    // ...e grava outra mudança daqui nesse meio-tempo.
    app.state.studiesState.subjects.push({ id: "m3", name: "Tributário" });
    app.state.saveStudies();
    await wait(200);
    const inCloud = Array.from(app.cloud.get(path).data.subjects, (m) => m.name).sort();
    assert.deepEqual(inCloud, ["Civil", "Penal", "Tributário"], "a nuvem fica com as duas mudanças");
    field.blur();
    await wait(1500);
    assert.deepEqual(subjectNames(app.state), ["Civil", "Penal", "Tributário"], "a tela também");
  } finally {
    app.close();
  }
});

// Aparelho com a versão antiga (ciclo com R1) grava revisões: neste, a R1
// pendente não aparece e não volta para a nuvem na próxima gravação.
test("sincronização: R1 pendente vinda de aparelho com versão antiga não volta", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const path = "users/A/ritmo_state/4";
    const s = app.state;
    const d = (n) => s.addDaysIso(s.today(), n);
    const rv = (n, due, done = false) => ({ stage: "R" + n, dayOffset: n, dueDate: due, done, completedAt: null, score: "", notes: "" });
    // Sem a limpeza única do conteúdo antigo (só ficam temas ligados à ANPD).
    if (s.studiesState.anpd) s.studiesState.anpd.legacyPurged = true;
    s.studiesState.reviewTopics.push({ id: "ta", subject: "", title: "Tema A", studyDate: d(-7), reviews: [rv(7, d(0))] });
    s.saveStudies();
    await wait(150);
    cloudFromOtherDevice(app, path, (data) => {
      data.reviewTopics.push(
        { id: "tb", subject: "", title: "Tema B", studyDate: d(0), customIntervals: [1, 7, 15, 30, 60], reviews: [rv(1, d(1)), rv(7, d(7)), rv(15, d(15))] },
        { id: "tc", subject: "", title: "Tema C", studyDate: d(-1), reviews: [rv(1, d(0), true), rv(7, d(6))] }
      );
    });
    await wait(200);
    const stages = (topics) => Object.fromEntries(Array.from(topics, (t) => [t.id, Array.from(t.reviews, (r) => r.stage + (r.done ? "✓" : ""))]));
    assert.deepEqual(stages(s.studiesState.reviewTopics), { ta: ["R7"], tb: ["R7", "R15"], tc: ["R1✓", "R7"] }, "a R1 pendente some; a feita fica no histórico");
    assert.deepEqual(Array.from(s.studiesState.reviewTopics.find((t) => t.id === "tb").customIntervals), [7, 15, 30, 60]);
    s.studiesState.subjects.push({ id: "m1", name: "Penal" });
    s.saveStudies();
    await wait(200);
    assert.deepEqual(stages(app.cloud.get(path).data.reviewTopics), { ta: ["R7"], tb: ["R7", "R15"], tc: ["R1✓", "R7"] }, "a nuvem também fica sem a R1 pendente");
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});
