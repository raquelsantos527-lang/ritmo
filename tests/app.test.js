// Testes do app inteiro num navegador simulado, com nuvem falsa.
// Rodam com `npm test` e antes de cada publicação (`npm run predeploy`).
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, wait } = require("./helpers/load-app");

const tasksDoc = (tasks) => ({ data: { tasks, user_buckets: [], preferences: {}, portraits: {} } });
// Array.from cria o array neste lado: arrays vindos do jsdom são de outro "realm"
// e o deepEqual estrito os considera diferentes mesmo com o mesmo conteúdo.
const titles = (list) => Array.from(list, (t) => t.title);

test("abre sem erros e todas as telas do menu desenham", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const views = [...app.document.querySelectorAll(".nav-item[data-view]")];
    assert.ok(views.length >= 10, "menu tem as telas principais");
    for (const button of views) {
      button.click();
      await wait(20);
    }
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("dados salvos continuam lá ao abrir o app de novo (ordem de carregamento)", async () => {
  // Protege contra a armadilha das v73–v75: uma constante usada pelas
  // inicializações de estado declarada DEPOIS delas fazia o app zerar os
  // dados locais em silêncio ao carregar.
  const cloud = new Map();
  const first = await loadApp({ cloud });
  let storage;
  try {
    await first.login("A");
    const s = first.state;
    s.financeState.months[0].fixed.push({ id: "conta-luz", name: "Conta de luz", value: 150, paid: false });
    s.saveFinance();
    s.studiesState.subjects.push({ id: "mat-penal", name: "Direito Penal" });
    s.saveStudies();
    s.beautyState.shopping = [{ id: "shp-1", name: "Protetor solar", done: false }];
    s.saveBeauty();
    s.tasks = [...s.tasks, { id: "t-1", title: "Tarefa guardada", done: false, bucket: "today" }];
    s.save();
    await wait(100);
    storage = first.storageSnapshot();
  } finally {
    first.close();
  }

  const second = await loadApp({ storage });
  try {
    const s = second.state;
    assert.ok(s.financeState.months[0].fixed.some((e) => e.name === "Conta de luz"), "finanças");
    assert.ok(s.studiesState.subjects.some((m) => m.name === "Direito Penal"), "estudos");
    assert.ok(s.beautyState.shopping.some((i) => i.name === "Protetor solar"), "beleza");
    assert.ok(titles(s.tasks).includes("Tarefa guardada"), "tarefas");
  } finally {
    second.close();
  }
});

test("trocar de conta no mesmo aparelho não mistura os dados", async () => {
  const cloud = new Map([["users/A/ritmo_state/1", tasksDoc([{ id: "a1", title: "Da A", done: false }])]]);
  const app = await loadApp({ cloud });
  try {
    await app.login("A");
    assert.deepEqual(titles(app.state.tasks), ["Da A"]);

    // Outra conta entra sem sair da primeira (sessão trocada).
    await app.login("B");
    assert.deepEqual(titles(app.state.tasks), [], "B não vê as tarefas de A");
    assert.deepEqual(titles(app.cloud.get("users/B/ritmo_state/1").data.tasks), [], "nada de A vai para a nuvem de B");

    app.state.tasks = [{ id: "b1", title: "Da B", done: false, bucket: "today" }];
    app.state.save();
    await wait(100);
    await app.logout();
    assert.deepEqual(titles(app.state.tasks), [], "sair limpa a tela");

    // A volta: recebe o que é dela e a nuvem dela continua inteira.
    await app.login("A", 500);
    assert.deepEqual(titles(app.state.tasks), ["Da A"]);
    assert.deepEqual(titles(app.cloud.get("users/A/ritmo_state/1").data.tasks), ["Da A"]);
    assert.deepEqual(titles(app.cloud.get("users/B/ritmo_state/1").data.tasks), ["Da B"]);
  } finally {
    app.close();
  }
});

test("gravação ao mesmo tempo em dois aparelhos: nenhuma alteração se perde", async () => {
  const cloud = new Map([["users/A/ritmo_state/1", tasksDoc([{ id: "t1", title: "Antiga", done: false }])]]);
  const app = await loadApp({ cloud });
  try {
    await app.login("A");
    // O celular grava, mas o aviso ainda não chegou a este aparelho...
    const fromPhone = structuredClone(cloud.get("users/A/ritmo_state/1"));
    fromPhone.data.tasks.push({ id: "cel", title: "Do celular", done: false });
    app.fb._silentSet("users/A/ritmo_state/1", fromPhone);
    // ...e o computador grava logo em seguida.
    app.state.tasks = [...app.state.tasks, { id: "pc", title: "Do computador", done: false, bucket: "today" }];
    app.state.save();
    await wait(300);
    const cloudTitles = titles(cloud.get("users/A/ritmo_state/1").data.tasks);
    assert.deepEqual(cloudTitles.sort(), ["Antiga", "Do celular", "Do computador"]);
    assert.deepEqual(titles(app.state.tasks).sort(), ["Antiga", "Do celular", "Do computador"], "a tela mostra o resultado junto");
  } finally {
    app.close();
  }
});

test("Finanças: mês arquivado só é editável depois de destravar, e trava de novo ao trocar de mês", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    app.document.querySelector('.nav-item[data-view="finance"]').click();
    await wait(50);
    const s = app.state;
    const current = s.financeState.months[0];
    s.financeState.months.push({ ...structuredClone(current), key: "2000-01", label: "Janeiro 2000", fixed: [], variable: [] });
    const oldIndex = s.financeState.months.findIndex((m) => m.key === "2000-01");
    s.financeActiveMonthIndex = oldIndex;
    s.renderFinance();
    assert.equal(s.isMonthEditable(s.financeActiveMonth()), false);

    app.document.querySelector("[data-fin-unlock]").click();
    assert.equal(s.isMonthEditable(s.financeActiveMonth()), true);
    assert.ok(app.document.querySelector("[data-fin-lock]"), "mostra o botão de travar de novo");

    s.financeActiveMonthIndex = s.financeState.months.findIndex((m) => m.key === current.key);
    s.renderFinance();
    s.financeActiveMonthIndex = oldIndex;
    s.renderFinance();
    assert.equal(s.isMonthEditable(s.financeActiveMonth()), false);
  } finally {
    app.close();
  }
});

test("Saúde fica fora da sincronização, mas continua nos backups", async () => {
  const app = await loadApp();
  try {
    assert.ok(!app.state.SYNCED_DOC_IDS.includes(3));
    assert.ok(app.state.BACKUP_SECTIONS.some((s) => s.id === 3));
  } finally {
    app.close();
  }
});
