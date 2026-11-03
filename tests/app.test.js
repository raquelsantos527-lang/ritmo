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

test("Saúde e Treinos ficam fora da sincronização, mas continuam nos backups", async () => {
  const app = await loadApp();
  try {
    for (const id of [3, 8]) {
      assert.ok(!app.state.SYNCED_DOC_IDS.includes(id));
      assert.ok(app.state.BACKUP_SECTIONS.some((s) => s.id === id));
    }
    assert.equal(app.document.querySelector('.nav-item[data-view="workout"]'), null);
  } finally {
    app.close();
  }
});

test("atalhos do ícone do app abrem a tela certa", async () => {
  const cases = [
    ["nova-tarefa", (app) => !app.document.querySelector("#modalBackdrop").classList.contains("hidden")],
    ["novo-gasto", (app) => app.state.currentView === "finance" && app.state.financeActiveMonth().variable.length === 1],
    ["compras", (app) => app.state.currentView === "beauty" && app.state.beautyTab === "shopping"],
    ["senhas", (app) => app.state.currentView === "vault"]
  ];
  for (const [target, ok] of cases) {
    const app = await loadApp({ url: "http://localhost/?abrir=" + target });
    try {
      await app.login("A");
      assert.ok(ok(app), "atalho " + target);
      assert.deepEqual(app.errors, []);
    } finally {
      app.close();
    }
  }
});

test("Baixar meus dados: um arquivo com todas as seções, inclusive Saúde e Treinos arquivados", async () => {
  const cloud = new Map([
    ["users/A/ritmo_state/3", { data: { foods: [{ id: "f1", name: "Arroz" }] } }],
    ["users/A/ritmo_state/8", { data: { plans: [{ id: "p1", name: "Treino A" }], logs: [] } }]
  ]);
  const app = await loadApp({ cloud });
  try {
    await app.login("A");
    app.state.tasks = [{ id: "t1", title: "Exportar isto", done: false, bucket: "today" }];
    const file = JSON.parse(JSON.stringify(await app.state.exportAllData()));
    assert.equal(file.app, "Ritmo");
    assert.equal(file.sections["1"].data.tasks[0].title, "Exportar isto", "usa a versão deste aparelho");
    assert.equal(file.sections["3"].data.foods[0].name, "Arroz", "busca na nuvem o que o app não carrega");
    assert.equal(file.sections["8"].data.plans[0].name, "Treino A");
    for (const id of ["2", "4", "5"]) assert.ok(file.sections[id], "seção " + id);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Lista de compras: guarda o preço ao marcar comprado e mostra último e mais barato", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const item = (id, price, store) => ({ id, name: "Protetor Solar", brand: "Marca X", category: "Skin care", qty: 1, price, store, done: false, doneAt: "", launched: false, createdAt: Date.now() });
    s.beautyState.shopping = [item("a", 49.9, "Farmácia A"), item("b", 0, "Loja B")];
    s.beautyShoppingToggle("a", true);
    app.window.__promptAnswer = "39,90"; // sem preço: o app pergunta
    s.beautyShoppingToggle("b", true);
    const info = s.beautyPriceInfo({ name: "protetor solar", brand: "marca x" });
    assert.equal(info.count, 2);
    assert.equal(info.cheapest.price, 39.9);
    assert.equal(info.cheapest.store, "Loja B");

    // Item novo do mesmo produto mostra a dica na lista.
    s.beautyState.shopping.push(item("c", 0, ""));
    app.document.querySelector('.nav-item[data-view="beauty"]').click();
    app.document.querySelector("#beautyTabs [data-beauty-tab='shopping']").click();
    const hint = app.document.querySelector(".shop-price-hint");
    assert.ok(hint && hint.textContent.includes("39,90") && hint.textContent.includes("Loja B"), hint && hint.textContent);

    // Desmarcar tira a compra do histórico.
    s.beautyShoppingToggle("b", false);
    assert.equal(s.beautyPriceInfo({ name: "Protetor Solar", brand: "Marca X" }).count, 1);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Finanças: quanto posso gastar por dia desconta parcelas que ainda vão sair", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    app.document.querySelector('.nav-item[data-view="finance"]').click();
    const s = app.state;
    const m = s.financeActiveMonth();
    m.income = 3000;
    m.fixed = [{ id: "f1", name: "Aluguel", value: 1000, paid: true }];
    m.variable = [{ id: "v1", name: "Mercado", value: 500, paid: true }];
    s.financeState.debts = [{ id: "d1", name: "Cartão loja", installment: 200, balance: 1000, payments: [], closedAt: "" }];
    const r = s.financePerDay(m);
    const now = new Date();
    const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
    assert.equal(r.daysLeft, daysLeft);
    assert.equal(r.pendingDebts, 200);
    assert.ok(Math.abs(r.perDay - 1300 / daysLeft) < 1e-9);
    s.renderFinanceSummary();
    const el = app.document.querySelector("#finPerDay");
    assert.ok(!el.classList.contains("hidden"));
    assert.match(el.textContent, /R\$/);
  } finally {
    app.close();
  }
});

test("Hoje em blocos: rotina nos blocos, estudo à parte, livres em Para encaixar e contas no Seu dia", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const now = new Date();
    const todayIso = s.today();
    const blocks = s.routineBlocksFor(todayIso);
    s.beautyState.steps = [{ id: "am-lim", name: "Limpeza", period: "am", days: [] }, { id: "am-fps", name: "Protetor", period: "am", days: [] }];
    s.studiesState.reviewTopics = [{ id: "t", subject: "Penal", title: "Crimes", studyDate: "2000-01-01", reviews: [{ stage: "R1", dayOffset: 1, dueDate: todayIso, done: false }] }];
    const month = s.financeActiveMonth();
    month.fixed = [{ id: "luz", name: "Luz", value: 150, paid: false, dueDay: now.getDate() }];
    s.tasks = [
      s.normalizeTask({ id: "n", title: "Separar a roupa", bucket: "Hoje", slot: "noite" }),
      s.normalizeTask({ id: "l", title: "Marcar dentista", bucket: "Hoje" })
    ];

    app.document.querySelector('.nav-item[data-view="today"]').click();
    const doc = app.document;
    assert.deepEqual(Array.from(doc.querySelectorAll(".rt-block"), (el) => el.dataset.block), Array.from(blocks, (b) => b.id));
    const manha = doc.querySelector('.rt-block[data-block="manha"]');
    assert.match(manha.textContent, /Limpeza[\s\S]*Protetor/, "passos da rotina da manhã no bloco");
    assert.match(doc.querySelector('.rt-block[data-block="noite"]').textContent, /Separar a roupa/);
    assert.match(doc.querySelector(".rt-study").textContent, /Crimes/, "revisão no quadro do estudo");
    assert.match(doc.querySelector(".rt-loose").textContent, /Marcar dentista/);

    // Seu dia fica só com o que não está nos blocos (a conta).
    const card = doc.querySelector("#yourDayCard");
    assert.ok(card.textContent.includes("Luz"));
    assert.ok(!card.textContent.includes("Rotina da manhã") && !card.textContent.includes("revis"), card.textContent);
    card.querySelector('[data-yd="bill"]').click();
    assert.equal(month.fixed[0].paid, true, "Paguei marca a conta");

    // Marcar um passo da rotina no bloco.
    doc.querySelector('[data-rt-step="am-lim"]').click();
    assert.deepEqual(Array.from(s.beautyState.routineLog[todayIso]), ["am-lim"]);
    assert.match(doc.querySelector('.rt-block[data-block="manha"] .rt-count').textContent, /1\/2/);

    // Um toque manda a tarefa livre para um bloco.
    doc.querySelector(`[data-rt-move="l"][data-rt-to="${blocks[1].id}"]`).click();
    assert.equal(s.tasks.find((t) => t.id === "l").slot, blocks[1].id);
    assert.match(doc.querySelector(`.rt-block[data-block="${blocks[1].id}"]`).textContent, /Marcar dentista/);
    assert.match(doc.querySelector(".rt-loose").textContent, /Tudo no seu lugar/);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Hoje em blocos: arrastar muda a ordem das tarefas e dos passos, e leva a tarefa para outro bloco", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const blocks = s.routineBlocksFor(s.today());
    const last = blocks[blocks.length - 1].id;
    s.beautyState.steps = [
      { id: "p1", name: "Limpeza", period: "pm", days: [] },
      { id: "p2", name: "Sérum", period: "pm", days: [] },
      { id: "p3", name: "Hidratante", period: "pm", days: [] },
      { id: "a1", name: "Protetor", period: "am", days: [] }
    ];
    s.tasks = [
      s.normalizeTask({ id: "a", title: "Arrumar a bolsa", bucket: "Hoje", slot: last, time: "20:00" }),
      s.normalizeTask({ id: "b", title: "Ler", bucket: "Hoje", slot: last, time: "21:00" }),
      s.normalizeTask({ id: "c", title: "Tomar remédio", bucket: "Hoje", slot: last, time: "22:00" }),
      s.normalizeTask({ id: "l", title: "Marcar dentista", bucket: "Hoje" })
    ];
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="today"]').click();
    const titles = () => Array.from(doc.querySelectorAll(`.rt-block[data-block="${last}"] .task-name`), (el) => el.textContent);
    assert.deepEqual(titles(), ["Arrumar a bolsa", "Ler", "Tomar remédio"], "sem arrastar, pelo horário");

    // Soltar "Tomar remédio" antes de "Arrumar a bolsa" (o mesmo caminho do arrastar na tela).
    s.reorderTaskInList("c", "a", false);
    assert.deepEqual(titles(), ["Tomar remédio", "Arrumar a bolsa", "Ler"]);
    assert.equal(s.tasks.find((t) => t.id === "c").bucket, "Hoje", "a lista da tarefa não muda");
    assert.equal(s.tasks.find((t) => t.id === "c").time, "22:00", "o horário não muda");

    // Soltar a tarefa livre depois de "Arrumar a bolsa": entra no bloco, nessa posição.
    s.reorderTaskInList("l", "a", true);
    assert.equal(s.tasks.find((t) => t.id === "l").slot, last);
    assert.deepEqual(titles(), ["Tomar remédio", "Arrumar a bolsa", "Marcar dentista", "Ler"]);

    // Soltar no espaço vazio de outro bloco: vai para o fim dele.
    s.reorderRoutineTask("b", null, false, blocks[0].id);
    assert.equal(s.tasks.find((t) => t.id === "b").slot, blocks[0].id);
    assert.match(doc.querySelector(`.rt-block[data-block="${blocks[0].id}"]`).textContent, /Ler/);

    // A ordem continua ao abrir de novo (normalizada).
    assert.equal(s.normalizeTask(JSON.parse(JSON.stringify(s.tasks.find((t) => t.id === "c")))).routineOrder, 1);

    // Passos da noite: "Hidratante" para antes de "Limpeza"; não mistura com a manhã.
    s.reorderRoutineStep("p3", "p1", false);
    const steps = Array.from(doc.querySelectorAll(`.rt-block[data-block="noite"] [data-rt-steprow]`), (el) => el.dataset.rtSteprow);
    assert.deepEqual(steps, ["p3", "p1", "p2"]);
    s.reorderRoutineStep("a1", "p1", false);
    assert.equal(s.beautyState.steps.find((x) => x.id === "a1").period, "am");
    assert.deepEqual(Array.from(s.beautyState.steps, (x) => x.id).filter((id) => id.startsWith("p")), ["p3", "p1", "p2"]);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Próximos dias: arrastar muda a ordem das tarefas e do estudo dentro do bloco", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const now = new Date();
    const iso = (offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12).toISOString().slice(0, 10);
    s.studiesState.tasks = [{
      id: "lic", title: "Licitações", date: iso(1), done: false, createdAt: 1,
      stages: { conhecimento: [{ text: "Videoaula", done: false }], reconhecimento: [], solidificacao: [] }
    }];
    s.studiesState.reviewTopics = [];
    s.tasks = [
      s.normalizeTask({ id: "v", title: "Vet Shoyu", bucket: "Casa", date: iso(1), slot: "livre", time: "10:00" }),
      s.normalizeTask({ id: "p", title: "Passeio Shoyu", bucket: "Casa", date: iso(1), slot: "livre" }),
      s.normalizeTask({ id: "q", title: "Questões", bucket: "Casa", date: iso(2), slot: "livre" })
    ];
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="week"]').click();
    const order = () => Array.from(doc.querySelectorAll(`[data-wp-zone="${iso(1)}|livre"] [data-wp-task], [data-wp-zone="${iso(1)}|livre"] [data-piece]`),
      (el) => el.dataset.wpTask || el.dataset.piece);
    assert.deepEqual(order(), ["v", "p", "i|lic|conhecimento|0"], "sem arrastar, pelo horário");

    // Estudo para antes do veterinário: tarefas e estudo dividem a mesma ordem.
    s.placeInWeekPlan("p:i|lic|conhecimento|0", `${iso(1)}|livre`, "t:v", false);
    assert.deepEqual(order(), ["i|lic|conhecimento|0", "v", "p"]);
    assert.equal(s.tasks.find((t) => t.id === "v").time, "10:00", "o horário não muda");

    // Passeio para antes do veterinário.
    s.placeInWeekPlan("t:p", `${iso(1)}|livre`, "t:v", false);
    assert.deepEqual(order(), ["i|lic|conhecimento|0", "p", "v"]);

    // Tarefa de outro dia solta depois do estudo: muda de dia e entra nessa posição.
    s.placeInWeekPlan("t:q", `${iso(1)}|livre`, "p:i|lic|conhecimento|0", true);
    assert.equal(s.tasks.find((t) => t.id === "q").date, iso(1));
    assert.deepEqual(order(), ["i|lic|conhecimento|0", "q", "p", "v"]);

    // A ordem continua ao abrir de novo (normalizada).
    const again = s.normalizeStudies(JSON.parse(JSON.stringify(s.studiesState)));
    assert.equal(again.tasks[0].stages.conhecimento[0].order, 1);
    assert.equal(s.normalizeTask(JSON.parse(JSON.stringify(s.tasks.find((t) => t.id === "v")))).routineOrder, 4);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Próximos dias: cada dia com os blocos da rotina, quanto está cheio, bandeja e arrastar para um dia", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const now = new Date();
    const iso = (offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12).toISOString().slice(0, 10);
    s.studiesState.tasks = [{ id: "st", title: "Licitações", date: iso(2), done: false, stages: {} }];
    s.tasks = [
      s.normalizeTask({ id: "m", title: "Mercado", bucket: "Casa", date: iso(1), slot: "livre" }),
      s.normalizeTask({ id: "r", title: "Tomar vitamina", bucket: "Hoje", date: iso(0), repeat: "daily", time: "06:00" }),
      s.normalizeTask({ id: "x", title: "Levar o carro", bucket: "Esta Semana" }),
      s.normalizeTask({ id: "a", title: "Pagar boleto", bucket: "Casa", date: iso(-3) }),
      s.normalizeTask({ id: "h", title: "Só hoje", bucket: "Hoje" })
    ];
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="week"]').click();
    const days = Array.from(doc.querySelectorAll("[data-wp-day]"), (el) => el.dataset.wpDay);
    assert.deepEqual(days, [1, 2, 3, 4, 5, 6, 7].map(iso), "amanhã e os 6 dias seguintes");
    assert.equal(doc.querySelectorAll(".wp-meter-day").length, 7);

    const day = (offset) => doc.querySelector(`[data-wp-day="${iso(offset)}"]`);
    const zone = (offset, slot) => doc.querySelector(`[data-wp-zone="${iso(offset)}|${slot}"]`);
    assert.match(zone(1, "livre").textContent, /Mercado/);
    assert.match(day(2).textContent, /Licitações/, "estudo do dia");
    // A repetida aparece em todos os dias, no bloco da manhã, numa linha (sem arrastar).
    for (let i = 1; i <= 7; i++) assert.match(zone(i, "manha").querySelector(".wp-reps").textContent, /06:00 Tomar vitamina/);
    // Bandeja: sem dia e atrasadas; o que é de hoje não entra.
    const tray = doc.querySelector(".wp-tray");
    assert.match(tray.textContent, /Levar o carro/);
    assert.match(tray.textContent, /Pagar boleto[\s\S]*atrasada/);
    assert.ok(!tray.textContent.includes("Só hoje"));
    assert.ok(!doc.querySelector(".wp").textContent.includes("Só hoje"));
    assert.match(day(1).querySelector(".wp-load").textContent, /leve/);
    assert.match(doc.querySelector(`[data-wp-jump="${iso(1)}"]`).textContent, /2/);
    assert.ok(zone(1, "noite") ? zone(1, "noite").classList.contains("is-empty") : true, "bloco vazio fica numa linha");

    // Filtro da bandeja.
    doc.querySelector('[data-wp-filter="Atrasadas"]').click();
    assert.ok(!doc.querySelector(".wp-tray").textContent.includes("Levar o carro"));
    doc.querySelector('[data-wp-filter=""]').click();

    // Arrastar da bandeja para a noite de depois de amanhã: grava data e bloco.
    const noite = s.routineBlocksFor(iso(3)).some((b) => b.id === "noite") ? "noite" : "manha";
    s.planTaskTo("x", `${iso(3)}|${noite}`);
    const x = s.tasks.find((t) => t.id === "x");
    assert.equal(x.date, iso(3));
    assert.equal(s.resolveTaskSlot(x, iso(3)), noite);
    assert.match(zone(3, noite).textContent, /Levar o carro/);
    assert.ok(!doc.querySelector(".wp-tray").textContent.includes("Levar o carro"));

    // De volta para a bandeja: perde a data e o bloco.
    s.planTaskTo("m", "tray");
    assert.equal(s.tasks.find((t) => t.id === "m").date, "");
    assert.match(doc.querySelector(".wp-tray").textContent, /Mercado/);

    // Concluir pelo check do plano.
    doc.querySelector('[data-wp-check="x"]').click();
    assert.equal(s.tasks.find((t) => t.id === "x").done, true);
    assert.ok(!zone(3, noite).textContent.includes("Levar o carro"));

    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Estudo na rotina: cada item e revisão vai para um bloco, ganha horário e muda de dia; '+' do dia", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const now = new Date();
    const iso = (offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12).toISOString().slice(0, 10);
    const todayIso = s.today();
    const first = s.routineBlocksFor(todayIso)[0].id;
    s.tasks = [];
    s.studiesState.tasks = [{
      id: "lic", title: "Licitações", date: todayIso, done: false, createdAt: 1,
      stages: { conhecimento: [{ text: "Ler art. 75", done: false }, { text: "Resumo", done: false }], reconhecimento: [], solidificacao: [] }
    }];
    s.studiesState.reviewTopics = [{ id: "t", subject: "Penal", title: "Crimes", studyDate: iso(-2), reviews: [{ stage: "R1", dayOffset: 1, dueDate: todayIso, done: false }] }];
    s.saveStudies();
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="today"]').click();

    // Os itens começam no quadro do estudo e dá para arrastá-los.
    const rows = () => Array.from(doc.querySelectorAll('.rt-study [data-piece^="i|lic|"]'), (el) => el.textContent.trim());
    assert.equal(rows().length, 2);
    assert.ok(doc.querySelector('.rt-study [data-piece="r|t|0"]'), "revisão também dá para arrastar");

    // Soltar "Ler art. 75" no primeiro bloco, com horário.
    s.moveStudyPiece("i|lic|conhecimento|0", todayIso, first);
    s.setStudyPieceWhen("i|lic|conhecimento|0", { time: "06:30" });
    const block = doc.querySelector(`.rt-block[data-block="${first}"]`);
    assert.match(block.querySelector(".sp-piece").textContent, /06:30[\s\S]*Ler art\. 75/);
    assert.deepEqual(rows().length, 1, "sai do cartão do assunto");
    assert.match(doc.querySelector(".rt-study .sp-away").textContent, /1 item já está num bloco/);

    // Revisão para o mesmo bloco.
    s.moveStudyPiece("r|t|0", todayIso, first);
    assert.ok(block.isConnected === false);
    assert.equal(doc.querySelectorAll(`.rt-block[data-block="${first}"] .sp-piece`).length, 2);
    assert.ok(!doc.querySelector('.rt-study [data-piece="r|t|0"]'));

    // Marcar o item pelo bloco conclui só ele.
    doc.querySelector('[data-piece-check="i|lic|conhecimento|0"]').click();
    assert.equal(s.studiesState.tasks[0].stages.conhecimento[0].done, true);
    assert.equal(s.studiesState.tasks[0].stages.conhecimento[1].done, false);

    // "Resumo" vai para depois de amanhã, de noite: sai de hoje e aparece lá.
    const night = s.routineBlocksFor(iso(2)).some((b) => b.id === "noite") ? "noite" : "manha";
    s.moveStudyPiece("i|lic|conhecimento|1", iso(2), night);
    assert.equal(s.studiesState.tasks[0].stages.conhecimento[1].date, iso(2));
    assert.match(doc.querySelector(".rt-study .sp-away").textContent, /1 item foi para outro dia/);
    doc.querySelector('.nav-item[data-view="week"]').click();
    assert.match(doc.querySelector(`[data-wp-zone="${iso(2)}|${night}"]`).textContent, /Resumo/);

    // Os campos continuam depois de salvar/abrir (normalizados) e ao editar o assunto.
    const saved = JSON.parse(app.window.localStorage.getItem("ritmo-studies-v1"));
    assert.equal(saved.tasks[0].stages.conhecimento[0].time, "06:30");
    assert.equal(saved.reviewTopics[0].reviews[0].slot, first);
    s.openStudiesModal(s.studiesState.tasks[0]);
    doc.querySelector("#studiesModalBackdrop form").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    assert.equal(s.studiesState.tasks[0].stages.conhecimento[1].date, iso(2), "editar o assunto não apaga o dia do item");

    // Janela "Quando fazer": trocar o horário e tirar do horário.
    doc.querySelector('[data-piece-when="i|lic|conhecimento|1"]').click();
    assert.ok(!doc.querySelector("#pieceWhenBackdrop").classList.contains("hidden"));
    assert.equal(doc.querySelector("#pieceWhenDate").value, iso(2));
    doc.querySelector("#pieceWhenTime").value = "20:15";
    doc.querySelector("#pieceWhenForm").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    assert.equal(s.studiesState.tasks[0].stages.conhecimento[1].time, "20:15");
    doc.querySelector('[data-piece-when="i|lic|conhecimento|1"]').click();
    doc.querySelector("[data-pw-reset]").click();
    const item = s.studiesState.tasks[0].stages.conhecimento[1];
    assert.ok(!item.date && !item.slot && !item.time, "volta ao dia do assunto, sem bloco");

    // "+" do dia abre a tarefa nova já com a data.
    doc.querySelector(`[data-wp-add="${iso(3)}"]`).click();
    assert.equal(doc.querySelector("#taskDate").value, iso(3));
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Estudos · Tarefas por prova: agrupa pelo edital, pela escolha na janela e deixa 'Sem prova' no fim", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    const packs = s.EDITAL_PACKS.filter((p) => p.exam);
    assert.ok(packs.length >= 2, "precisa de dois editais prontos com prova");
    const [p1, p2] = packs;
    s.addEditalPack(p1.id);
    s.addEditalPack(p2.id);
    const norm = (x) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    const titles2 = new Set(p2.topics.map((t) => norm(t[1])));
    const only1 = p1.topics.find((t) => !titles2.has(norm(t[1])))[1];
    // Um tópico nos dois editais (se os prontos não tiverem, põe um no segundo).
    let both = (p1.topics.find((t) => titles2.has(norm(t[1]))) || [])[1];
    if (!both) {
      both = p1.topics.find((t) => t[1] !== p1.topics.find((x) => !titles2.has(norm(x[1])))[1])[1];
      s.studiesState.editalHistory.find((h) => h.id === p2.id).topics.push({ title: both, subject: "x", priority: "media" });
    }
    const exam = (pack) => s.studyLibState.exams.find((e) => e.editalId === pack.id);
    const mk = (id, title, extra = {}) => ({ id, title, subject: "", date: "", done: false, createdAt: 1, stages: { conhecimento: [], reconhecimento: [], solidificacao: [] }, ...extra });
    s.studiesState.tasks = [
      mk("a", only1),
      mk("c", "Assunto solto"),
      mk("d", "Escolhido na mão", { examId: exam(p2).id }),
      mk("b", both)
    ];
    s.saveStudies();

    s.currentView = "studies";
    s.setStudiesTab("tasks");
    doc.querySelector('#studiesGroupToggle [data-studies-group="exam"]').click();
    const groups = Array.from(doc.querySelectorAll(".st-exam-group"));
    const byTitle = (id) => groups.find((g) => g.querySelector(`[data-studytaskid="${id}"]`));
    assert.ok(groups.length >= 2);
    assert.equal(groups[groups.length - 1].querySelector(".st-exam-title b").textContent, "Sem prova");
    assert.ok(byTitle("c").classList.contains("is-none"));
    assert.equal(byTitle("a"), groups.find((g) => !g.classList.contains("is-none") && g.querySelector(".st-exam-title b").textContent.includes(s.studyExamLabel(exam(p1)))));
    assert.match(byTitle("d").querySelector(".st-exam-title b").textContent, new RegExp(s.studyExamLabel(exam(p2)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(doc.querySelector('[data-studytaskid="b"]').textContent, /também em/);
    assert.match(byTitle("a").querySelector(".st-exam-count").textContent, /^0\/\d+$/);

    // A escolha fica guardada; "Nenhuma prova" manda para Sem prova.
    s.openStudiesModal(s.studiesState.tasks.find((t) => t.id === "a"));
    assert.match(doc.querySelector('#studiesTaskExam option[value=""]').textContent, /Automática/);
    doc.querySelector("#studiesTaskExam").value = "none";
    doc.querySelector("#studiesTaskForm").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    assert.equal(s.studiesState.tasks.find((t) => t.id === "a").examId, "none");
    assert.ok(doc.querySelector('.st-exam-group.is-none [data-studytaskid="a"]'));

    // Voltar para a lista comum.
    doc.querySelector('#studiesGroupToggle [data-studies-group=""]').click();
    assert.equal(doc.querySelectorAll(".st-exam-group").length, 0);
    assert.ok(doc.querySelector('#studiesTaskList [data-studytaskid="a"]'));
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Bloco da tarefa: automático pela lista Trabalho ou pelo horário; fim de semana sem Trabalho", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const tue = "2026-09-29", sat = "2026-10-03";
    const slot = (raw, iso) => s.resolveTaskSlot(s.normalizeTask({ title: "x", ...raw }), iso);
    assert.equal(slot({ time: "05:00" }, tue), "manha");
    assert.equal(slot({ time: "08:30" }, tue), "livre", "entre a manhã e o trabalho");
    assert.equal(slot({ time: "10:00" }, tue), "trabalho");
    assert.equal(slot({ time: "18:30" }, tue), "noite");
    assert.equal(slot({ bucket: "Trabalho" }, tue), "trabalho");
    assert.equal(slot({ bucket: "Casa" }, tue), "livre");
    assert.equal(slot({ bucket: "Trabalho" }, sat), "livre", "sábado não tem Trabalho");
    assert.equal(slot({ time: "15:00" }, sat), "tarde");
    assert.equal(slot({ slot: "trabalho" }, sat), "livre");
    assert.equal(slot({ slot: "noite", time: "10:00" }, tue), "noite", "a escolha vale mais que o horário");
    assert.equal(slot({ slot: "livre", bucket: "Trabalho" }, tue), "livre");
    assert.deepEqual(Array.from(s.routineBlocksFor(sat), (b) => b.id), ["manha", "tarde", "noite"]);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Modal de tarefa: sugere o bloco e grava a escolha (ou automático)", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    const fire = (el, type) => el.dispatchEvent(new app.window.Event(type, { bubbles: true }));
    s.openTaskModal();
    doc.querySelector("#taskName").value = "Ligar para Compras";
    doc.querySelector("#taskDate").value = "2026-09-29";
    doc.querySelector("#taskTime").value = "15:00";
    fire(doc.querySelector("#taskTime"), "input");
    assert.equal(doc.querySelector('input[name="taskSlot"]:checked').value, "trabalho");
    assert.match(doc.querySelector("#taskSlotHint").textContent, /Sugerido pelo horário 15:00/);
    doc.querySelector("#taskForm").requestSubmit();
    const auto = s.tasks.find((t) => t.title === "Ligar para Compras");
    assert.equal(auto.slot, "", "sem escolha, fica automático");

    s.openTaskModal();
    doc.querySelector("#taskName").value = "Comprar presente";
    doc.querySelector("#taskDate").value = "2026-09-29";
    fire(doc.querySelector("#taskDate"), "change");
    assert.match(doc.querySelector("#taskSlotHint").textContent, /Para encaixar/, "sem horário nem lista, sugere Livre");
    doc.querySelector('input[name="taskSlot"][value="noite"]').click();
    doc.querySelector('input[name="taskSlot"][value="livre"]').click();
    doc.querySelector("#taskForm").requestSubmit();
    assert.equal(s.tasks.find((t) => t.title === "Comprar presente").slot, "livre", "escolha explícita fica gravada");

    // Aberto pelo "+ Adicionar em Noite": já vem escolhido.
    s.openTaskModal(null, { slot: "noite" });
    assert.equal(doc.querySelector('input[name="taskSlot"]:checked').value, "noite");
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Plano de estudos: distribui os tópicos do edital até a prova, marca atraso e cria revisões ao concluir", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const iso = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).toISOString().slice(0, 10);
    const now = new Date();
    const examDate = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 30));
    s.studiesState.editalHistory = [{
      id: "ed1", banca: "FGV", examName: "TJ", summary: "", analyzedAt: 1,
      topics: [
        { subject: "Penal", title: "Crimes contra a pessoa", priority: "media", reason: "", added: false },
        { subject: "Penal", title: "Teoria do crime", priority: "alta", reason: "", added: false },
        { subject: "Civil", title: "Contratos", priority: "baixa", reason: "", added: false },
        { subject: "Civil", title: "Obrigações", priority: "alta", reason: "", added: false }
      ]
    }];
    s.studyLibState.exams = [{ id: "ex1", status: "agendada", kind: "Prova oficial", name: "TJ 2026", board: "FGV", date: examDate, time: "", place: "", editalId: "ed1", subjects: [] }];
    const exam = s.studyLibState.exams[0];

    const r = s.createStudyPlan(exam, { weekdays: [0, 1, 2, 3, 4, 5, 6], reserve: true, includeLow: true });
    assert.equal(r.topics, 4);
    const planTasks = Array.from(s.studiesState.tasks.filter((t) => t.planId === r.plan.id));
    assert.equal(planTasks.length, 4);
    assert.deepEqual(planTasks.slice(0, 2).map((t) => t.title), ["Teoria do crime", "Obrigações"], "prioridade alta primeiro");
    const last = planTasks.map((t) => t.date).sort().pop();
    assert.ok(last < examDate, "tudo antes da prova");
    assert.ok(last <= iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 22)), "última semana livre para revisão");

    // Atrasa uma tarefa: o plano mostra, e replanejar traz de volta.
    planTasks[0].date = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2));
    assert.equal(s.studyPlanStatus(r.plan).behind, 1);
    s.replanStudyPlan(r.plan);
    assert.equal(s.studyPlanStatus(r.plan).behind, 0);

    // Concluir pelo botão da tarefa abre a janela; "Concluir e agendar" cria as revisões.
    app.document.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("tasks");
    const before = s.studiesState.reviewTopics.length;
    const card = [...app.document.querySelectorAll(".study-task-top")].find((el) => el.textContent.includes("Teoria do crime"));
    card.querySelector(".check-button").click();
    assert.ok(!app.document.querySelector("#studyCompleteBackdrop").classList.contains("hidden"), "janela de concluir abre");
    assert.equal(s.studiesState.reviewTopics.length, before, "nada muda antes de escolher");
    app.document.querySelector("#studyCompleteSchedule").click();
    assert.equal(s.studiesState.reviewTopics.length, before + 1);
    assert.equal(s.studiesState.reviewTopics[0].title, "Teoria do crime");
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Plano de estudos: botão no cartão da prova abre a janela com a prévia", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const now = new Date();
    const examDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 40, 12).toISOString().slice(0, 10);
    s.studiesState.editalHistory = [{ id: "ed1", banca: "FGV", examName: "TJ", summary: "", analyzedAt: 1, topics: [{ subject: "Penal", title: "Teoria do crime", priority: "alta", reason: "", added: false }] }];
    s.studyLibState.exams = [{ id: "ex1", status: "agendada", kind: "Prova oficial", name: "TJ 2026", board: "FGV", date: examDate, time: "", place: "", editalId: "ed1", subjects: [] }];
    app.document.querySelector('.nav-item[data-view="studies"]').click();
    app.document.querySelector('[data-studies-tab="exams"]').click();
    app.document.querySelector('[data-exam="plan"]').click();
    assert.ok(!app.document.querySelector("#studyPlanBackdrop").classList.contains("hidden"));
    assert.match(app.document.querySelector("#studyPlanPreview").textContent, /1 tópico em \d+ dias de estudo/);
    app.document.querySelector("#studyPlanForm").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    assert.ok(app.document.querySelector("#studyPlanBackdrop").classList.contains("hidden"));
    assert.match(app.document.querySelector(".exam-plan").textContent, /Plano: 0\/1 tópicos/);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

const isoOffset = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString().slice(0, 10);
};

test("Desafios: criar pela janela, marcar o dia, sincronizar e continuar lá ao reabrir", async () => {
  const cloud = new Map();
  const app = await loadApp({ cloud });
  let storage;
  try {
    await app.login("A");
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="challenges"]').click();
    await wait(20);
    assert.ok(!doc.querySelector("#challengeSection").classList.contains("hidden"), "a aba aparece");

    // Parte de uma ideia pronta e ajusta.
    doc.querySelector('#challengeSection [data-ch="template"][data-index="1"]').click();
    const f = doc.querySelector("#challengeForm");
    assert.equal(f.elements.namedItem("title").value, "30 dias de movimento");
    assert.equal(doc.querySelectorAll("#challengeHabits .ch-form-row").length, 2);
    doc.querySelector('#challengeLengths [data-len="21"]').click();
    assert.match(doc.querySelector("#challengeEndHint").textContent, /Termina em/);
    doc.querySelector("#challengeAddGoal").click();
    doc.querySelector("#challengeGoals .ch-form-row:last-child input").value = "Correr 5 km";
    f.elements.namedItem("why").value = "Mais energia";
    f.requestSubmit();
    await wait(20);

    const s = app.state;
    assert.equal(s.challengeState.length, 1);
    const c = s.challengeState[0];
    assert.equal(c.area, "saude");
    assert.equal(c.start, isoOffset(0));
    assert.equal(c.end, isoOffset(20));
    assert.equal(c.goals[0].title, "Correr 5 km");

    // Abriu direto no desafio; marca os dois hábitos de hoje.
    const habits = [...doc.querySelectorAll('#challengeSection [data-ch="toggle"]')];
    assert.equal(habits.length, 2);
    habits[0].click();
    doc.querySelectorAll('#challengeSection [data-ch="toggle"]')[1].click();
    // (salvar normaliza e troca os objetos: busca de novo)
    assert.equal(s.challengeStats(s.challengeState[0]).perfectDays, 1);
    assert.equal(s.challengeStats(s.challengeState[0]).streak, 1);

    await wait(500);
    const synced = cloud.get("users/A/ritmo_state/1").data.challenges;
    assert.equal(synced.length, 1, "vai para a nuvem junto com as tarefas");
    assert.equal(Object.keys(synced[0].log[isoOffset(0)]).length, 2);
    storage = app.storageSnapshot();
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }

  const again = await loadApp({ storage });
  try {
    assert.equal(again.state.challengeState[0].title, "30 dias de movimento", "guardado no aparelho (ordem de carregamento)");
  } finally {
    again.close();
  }
});

test("Desafios: sequência, aproveitamento, folgas, 'Seu dia' e lembrete", async () => {
  const challenge = {
    id: "ch1", title: "Ler todo dia", area: "mente", start: isoOffset(-4), end: isoOffset(5),
    weekdays: [0, 1, 2, 3, 4, 5, 6], habits: [{ id: "h1", title: "Ler 10 páginas" }, { id: "h2", title: "Anotar" }],
    goals: [], notes: {}, reminder: "23:59",
    log: {
      [isoOffset(-4)]: { h1: true },
      [isoOffset(-3)]: { h1: true, h2: true },
      [isoOffset(-2)]: { h1: true, h2: true },
      [isoOffset(-1)]: { h1: true, h2: true }
    }
  };
  const cloud = new Map([["users/A/ritmo_state/1", { data: { tasks: [], user_buckets: [], preferences: {}, portraits: {}, challenges: [challenge] } }]]);
  const app = await loadApp({ cloud });
  try {
    await app.login("A", 500);
    const s = app.state;
    const c = s.challengeState[0];
    const stats = s.challengeStats(c);
    assert.equal(stats.streak, 3, "hoje ainda não conta nem quebra a sequência");
    assert.equal(stats.perfectDays, 3);
    assert.equal(stats.countedDays, 4);
    assert.equal(stats.rate, 88); // 7 de 8 marcações
    assert.equal(stats.dayNumber, 5);

    // "Seu dia" lembra o desafio de hoje.
    s.currentView = "today";
    const item = Array.from(s.yourDayItems()).find((i) => i.text && i.text.startsWith("Ler todo dia"));
    assert.ok(item, "aparece no Seu dia");
    assert.equal(item.text, "Ler todo dia · 0/2");

    // Lembrete de hoje (se ainda dá tempo) e dos próximos dias.
    const reminders = Array.from(s.buildChallengePushReminders(new Date()));
    assert.ok(reminders.length >= 5 && reminders.every((r) => r.taskId.startsWith("challenge-ch1-")));

    // Folga: sem os dias da semana de hoje, some do "Seu dia".
    c.weekdays = [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== new Date().getDay());
    assert.ok(!Array.from(s.yourDayItems()).some((i) => i.text && i.text.startsWith("Ler todo dia")));

    // Todas as telas do desafio desenham sem erro (lista e detalhe).
    s.currentView = "challenges";
    s.render();
    app.document.querySelector('#challengeSection [data-ch="open"]').click();
    assert.ok(app.document.querySelector("#challengeSection .ch-cal"), "grade do período");
    app.document.querySelector('#challengeSection [data-ch="end"]')?.click();
    assert.ok(app.document.querySelector("#challengeSection [data-ch-reflection]"), "encerrado: pede a reflexão");
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Desafios: hábitos semanais e em dias certos não estragam o dia nem a sequência", async () => {
  const wd = new Date().getDay();
  const outroDia = (wd + 3) % 7;
  const challenge = {
    id: "ch2", title: "90 dias", area: "geral", start: isoOffset(-30), end: isoOffset(59),
    weekdays: [0, 1, 2, 3, 4, 5, 6], log: {}, notes: {}, goals: [],
    habits: [
      { id: "a", title: "Beber água" },                                            // antigo, sem frequência: todo dia
      { id: "b", title: "Ler", freq: "weekdays", days: [wd] },                      // só hoje, nesta semana
      { id: "c", title: "Ligar pra vó", freq: "weekdays", days: [outroDia] },       // outro dia: não vence hoje
      { id: "d", title: "Academia", freq: "weekly", times: 1 },
      { id: "e", title: "Caminhar", freq: "weekly", times: 7 }
    ]
  };
  const cloud = new Map([["users/A/ritmo_state/1", { data: { tasks: [], user_buckets: [], preferences: {}, portraits: {}, challenges: [challenge] } }]]);
  const app = await loadApp({ cloud });
  try {
    await app.login("A", 500);
    const s = app.state;
    const iso = isoOffset(0);
    const get = () => s.challengeState[0];
    assert.equal(get().habits[0].freq, "daily", "hábito antigo vira 'todo dia'");

    // Só os hábitos que vencem hoje aparecem para marcar.
    s.currentView = "challenges";
    s.render();
    const nomes = () => Array.from(app.document.querySelectorAll('#challengeSection .ch-habit'), (b) => b.textContent.replace(/\s+/g, " ").trim());
    const hoje = nomes();
    assert.ok(hoje.some((t) => t.startsWith("Beber água")) && hoje.some((t) => t.startsWith("Ler")), "hábitos do dia");
    assert.ok(!hoje.some((t) => t.startsWith("Ligar pra vó")), "hábito de outro dia da semana fica fora");
    assert.ok(hoje.some((t) => t.includes("Academia") && t.includes("0/1 na semana")), "semanal mostra a conta da semana");

    // Marcar só o que vence hoje já fecha o dia.
    app.document.querySelectorAll('#challengeSection [data-ch="toggle"][data-habit="a"]')[0].click();
    app.document.querySelectorAll('#challengeSection [data-ch="toggle"][data-habit="b"]')[0].click();
    assert.equal(s.challengeStats(get()).streak, 1, "dia cumprido sem depender dos semanais");

    // O semanal conta na semana, não no dia.
    app.document.querySelectorAll('#challengeSection [data-ch="toggle"][data-habit="d"]')[0].click();
    const c = get();
    assert.equal(s.challengeWeeklyDone(c, c.habits[3], iso), 1);
    assert.equal(s.challengeWeeklyMet(c, c.habits[3], iso), true);
    assert.equal(s.challengeWeeklyMet(c, c.habits[4], iso), false, "7× por semana ainda falta");
    assert.equal(s.challengeWeeklyUrgent(c, c.habits[4], iso), true, "7× por semana precisa ser todo dia");

    // "Seu dia" continua cobrando só o que depende de hoje.
    s.currentView = "today";
    const item = Array.from(s.yourDayItems()).find((i) => (i.text || "").startsWith("90 dias"));
    assert.ok(item && item.text.includes("Caminhar"), "semanal apertado aparece no Seu dia");
    assert.ok(!item.text.includes("Academia"), "semanal já batido sai do Seu dia");

    // Lembrete cita o que falta, com a conta da semana.
    const c2 = get();
    c2.reminder = "23:59";
    const lembretes = Array.from(s.buildChallengePushReminders(new Date())).filter((r) => r.taskId.includes(iso));
    if (lembretes.length) assert.match(lembretes[0].body, /Caminhar \(\d\/\d na semana\)/);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Desafios: dia sem hábito vencendo não é 'não feito', e o semanal entra na conta", async () => {
  const soSemanal = {
    id: "w1", title: "Só semanal", area: "geral", start: isoOffset(-20), end: isoOffset(40), weekdays: [0, 1, 2, 3, 4, 5, 6],
    habits: [{ id: "g", title: "Academia", freq: "weekly", times: 3 }], goals: [], notes: {},
    log: Object.fromEntries([-20, -18, -16, -13, -11, -9].map((n) => [isoOffset(n), { g: true }]))
  };
  const uteis = {
    id: "w2", title: "Leitura útil", area: "mente", start: isoOffset(-20), end: isoOffset(40), weekdays: [0, 1, 2, 3, 4, 5, 6],
    habits: [{ id: "l", title: "Ler", freq: "weekdays", days: [1, 2, 3, 4, 5] }], goals: [], notes: {}, log: {}
  };
  const cloud = new Map([["users/A/ritmo_state/1", { data: { tasks: [], user_buckets: [], preferences: {}, portraits: {}, challenges: [soSemanal, uteis] } }]]);
  const app = await loadApp({ cloud });
  try {
    await app.login("A", 500);
    const s = app.state;
    const doc = app.document;
    const byId = (id) => s.challengeState.find((c) => c.id === id);

    // Desafio só com hábitos semanais: o aproveitamento não pode ser 0%.
    const stats = s.challengeStats(byId("w1"));
    assert.equal(stats.countedDays, 0, "não há dia com hábito vencendo");
    assert.ok(stats.rate > 0, "as semanas contam no aproveitamento");
    assert.equal(stats.weeklyMet, 2);

    s.currentView = "challenges";
    s.render();
    doc.querySelector('#challengeSection [data-ch="open"][data-id="w1"]').click();
    const cells = [...doc.querySelectorAll("#challengeSection .ch-cell")];
    assert.ok(!cells.some((c) => c.className.includes("miss")), "nenhum dia vira vermelho de 'não feito'");
    assert.ok(cells.some((c) => c.className.includes("week")), "dia com hábito da semana marcado aparece");
    assert.ok(cells.filter((c) => !c.disabled).length > 0, "dá para abrir os dias já passados");
    assert.ok([...doc.querySelectorAll("#challengeSection .ch-h3")].some((h) => h.textContent.includes("Cada hábito")), "mostra o painel por hábito");

    // Hábito só de segunda a sexta: sábado e domingo não são 'não feito'.
    doc.querySelector('#challengeSection [data-ch="back"]').click();
    doc.querySelector('#challengeSection [data-ch="open"][data-id="w2"]').click();
    const c2 = byId("w2");
    const sabado = [...Array(20).keys()].map((i) => isoOffset(-20 + i)).find((d) => new Date(d + "T12:00:00").getDay() === 6);
    assert.equal(s.challengeDueHabits(c2, sabado).length, 0);
    const celulaSab = [...doc.querySelectorAll("#challengeSection .ch-cell")].find((c) => c.dataset.day === sabado);
    assert.ok(celulaSab && !celulaSab.className.includes("miss"), "sábado sem hábito não conta como falha");
    assert.match(celulaSab.getAttribute("title"), /nada vencia neste dia/);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Desafios: meta semanal cabe na semana, encerrar guarda o dia e não sobra lembrete", async () => {
  // Cinco dias da semana, sempre incluindo hoje (o teste roda em qualquer dia).
  const semana = [0, 1, 2, 3, 4].map((n) => (new Date().getDay() + n) % 7).sort();
  const challenge = {
    id: "e1", title: "Academia", area: "saude", start: isoOffset(-10), end: isoOffset(40), weekdays: semana,
    habits: [{ id: "a", title: "Academia", freq: "weekly", times: 7 }], goals: [], notes: {}, log: {}, reminder: "23:58"
  };
  const cloud = new Map([["users/A/ritmo_state/1", { data: { tasks: [], user_buckets: [], preferences: {}, portraits: {}, challenges: [challenge] } }]]);
  const app = await loadApp({ cloud });
  try {
    await app.login("A", 500);
    const s = app.state;
    const c = () => s.challengeState[0];
    assert.equal(c().habits[0].times, 5, "7× por semana num desafio de 5 dias úteis vira 5×");

    // Marcar hoje tira o "precisa ser hoje" (não dá para marcar duas vezes).
    const iso = isoOffset(0);
    assert.equal(s.challengeWeeklyUrgent(c(), c().habits[0], iso), true);
    c().log[iso] = { a: true };
    assert.equal(s.challengeWeeklyUrgent(c(), c().habits[0], iso), false, "já marcado hoje não fica cobrando");

      // Encerrar hoje mantém o dia (a marcação de hoje é só semanal) e cancela o lembrete.
    s.currentView = "challenges";
      s.render();
    app.document.querySelector('#challengeSection [data-ch="open"]').click();
    app.document.querySelector('#challengeSection [data-ch="end"]').click();
    assert.equal(c().endedAt, iso, "o dia de hoje continua dentro do desafio");
    assert.equal(s.challengeWeeklyDone(c(), c().habits[0], iso), 1, "a marcação de hoje não se perde");
    assert.deepEqual(Array.from(s.buildChallengePushReminders(new Date())), [], "desafio encerrado não manda lembrete");
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Revisões entram sozinhas em Hoje, na semana e no Calendário, e dá para concluir de lá", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const now = new Date();
    const iso = (offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12).toISOString().slice(0, 10);
    s.studiesState.reviewTopics = [
      { id: "t1", subject: "Penal", title: "Crimes contra a vida", studyDate: iso(-8), reviews: [
        { stage: "R1", dayOffset: 1, dueDate: iso(-7), done: true, completedAt: new Date(now.getTime() - 6 * 864e5).toISOString() },
        { stage: "R7", dayOffset: 7, dueDate: iso(-1), done: false },
        { stage: "R15", dayOffset: 15, dueDate: iso(7), done: false }
      ] },
      { id: "t2", subject: "Civil", title: "Posse", studyDate: iso(-1), reviews: [
        { stage: "R1", dayOffset: 1, dueDate: iso(0), done: false },
        { stage: "R7", dayOffset: 7, dueDate: iso(6), done: false }
      ] }
    ];
    s.saveStudies();

    app.document.querySelector('.nav-item[data-view="today"]').click();
    let block = app.document.querySelector("#taskList .day-reviews-block");
    assert.ok(block, "bloco de revisões aparece em Hoje");
    assert.deepEqual(Array.from(block.querySelectorAll(".task-name"), (n) => n.textContent), ["Crimes contra a vida", "Posse"], "atrasada + de hoje");
    assert.ok(block.querySelector(".is-overdue .task-meta").textContent.includes("atrasada"));
    assert.equal(app.document.querySelector("#todayCount").textContent, "2");

    // Concluir pelo check abre a janela da revisão; ao salvar, fica marcada no dia.
    block.querySelectorAll(".check-button")[1].click();
    assert.ok(!app.document.querySelector("#completeReviewModalBackdrop").classList.contains("hidden"));
    app.document.querySelector("#completeReviewScoreInput").value = "8/10";
    app.document.querySelector("#completeReviewModalBackdrop form").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    assert.equal(s.studiesState.reviewTopics[1].reviews[0].done, true);
    block = app.document.querySelector("#taskList .day-reviews-block");
    assert.ok(block.querySelector(".review-plan-item.done"), "feita hoje continua na lista, marcada");
    assert.equal(app.document.querySelector("#todayCount").textContent, "1");

    app.document.querySelector('.nav-item[data-view="week"]').click();
    // Próximos dias: cada revisão no dia dela (as atrasadas ficam em Hoje).
    const dayText = (offset) => app.document.querySelector(`[data-wp-day="${iso(offset)}"]`).textContent;
    assert.match(dayText(6), /R7 · Posse/);
    assert.match(dayText(7), /R15 · Crimes contra a vida/);
    assert.ok(!app.document.querySelector(".wp").textContent.includes("R7 · Crimes"), "atrasada não entra nos próximos dias");

    app.document.querySelector('.nav-item[data-view="calendar"]').click();
    s.calSelectedDate = iso(6);
    s.render();
    assert.deepEqual(Array.from(s.reviewsForView(), (e) => e.topic.title), ["Posse"]);
    assert.ok(app.document.querySelector("#calendarGrid .cal-reviews-count"), "dia do calendário mostra o selo de revisões");
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Trilha: assunto nasce com as 3 etapas e, ao terminar, a janela agenda as revisões", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("tasks");
    doc.querySelector("#studiesQuickInput").value = "Licitações: contratação direta";
    doc.querySelector("#studiesQuickAddBtn").click();
    const task = s.studiesState.tasks.find((t) => t.title === "Licitações: contratação direta");
    assert.deepEqual(["conhecimento", "reconhecimento", "solidificacao"].map((k) => task.stages[k].length), [1, 1, 1]);

    // Marcar os três itens: o último abre a janela.
    for (let i = 0; i < 3; i++) {
      const card = [...doc.querySelectorAll(".study-task")].find((el) => el.textContent.includes("contratação direta"));
      card.querySelectorAll(".study-stage-item-row input")[i].click();
    }
    assert.ok(!doc.querySelector("#studyCompleteBackdrop").classList.contains("hidden"), "janela abre no último item");
    assert.equal(doc.querySelectorAll("#studyCompleteDates span").length, 5);
    doc.querySelector("#studyCompleteSchedule").click();
    assert.equal(task.done, true);
    const topic = s.studiesState.reviewTopics.find((t) => t.id === task.reviewTopicId);
    assert.ok(topic, "virou tópico de revisão");
    assert.equal(topic.reviews.length, 5);
    assert.ok(topic.notes.includes("Resolver questões"), "resumo das etapas vai junto");
    assert.equal(s.studyTrail(task, topic).kind, "review");

    // "Só concluir" não agenda; a concluída ganha o botão para mandar depois.
    doc.querySelector("#studiesQuickInput").value = "Terceiro setor";
    doc.querySelector("#studiesQuickAddBtn").click();
    const other = s.studiesState.tasks.find((t) => t.title === "Terceiro setor");
    let card = [...doc.querySelectorAll(".study-task")].find((el) => el.textContent.includes("Terceiro setor"));
    card.querySelector(".check-button").click();
    doc.querySelector("#studyCompleteOnly").click();
    assert.equal(other.done, true);
    assert.ok(!other.reviewTopicId, "sem revisão");
    card = [...doc.querySelectorAll(".study-task")].find((el) => el.textContent.includes("Terceiro setor"));
    card.querySelector(".study-send-review").click();
    assert.ok(s.studiesState.reviewTopics.some((t) => t.id === other.reviewTopicId));
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Revisão: 'Fui mal' devolve o assunto para a Solidificação e adia as próximas", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    const now = new Date();
    const iso = (o) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + o, 12).toISOString().slice(0, 10);
    s.studiesState.subjects = [{ id: "fin", name: "Direito Financeiro", color: "amber" }];
    s.studiesState.tasks = [{ id: "t1", title: "LRF: despesa com pessoal", subject: "fin", date: "", done: true, createdAt: 1, planId: "", reviewTopicId: "rt1",
      stages: { conhecimento: [{ text: "Ler arts. 18 a 23", done: true }], reconhecimento: [{ text: "Resumo dos limites", done: true }], solidificacao: [{ text: "25 questões", done: true }] } }];
    s.studiesState.reviewTopics = [{ id: "rt1", subject: "Direito Financeiro", title: "LRF: despesa com pessoal", studyDate: iso(-1), notes: "",
      reviews: [{ stage: "R1", dayOffset: 1, dueDate: iso(0), done: false }, { stage: "R7", dayOffset: 7, dueDate: iso(6), done: false }] }];
    s.saveStudies();

    doc.querySelector('.nav-item[data-view="today"]').click();
    doc.querySelector("#taskList .day-reviews-block .check-button").click();
    assert.ok(doc.querySelector("#completeReviewRecap").textContent.includes("Resumo dos limites"), "mostra o que foi feito nas etapas");
    doc.querySelector("#completeReviewForm input[value='mal']").checked = true;
    doc.querySelector("#completeReviewForm").dispatchEvent(new app.window.Event("submit", { cancelable: true }));

    const task = s.studiesState.tasks[0];
    const topic = s.studiesState.reviewTopics[0];
    assert.equal(topic.reviews[0].grade, "mal");
    assert.equal(task.done, false, "tarefa reaberta");
    assert.ok(task.stages.solidificacao.at(-1).text.startsWith("Refazer questões"));
    assert.equal(task.date, iso(2));
    assert.equal(topic.reviews[1].dueDate, iso(8), "próxima revisão andou 2 dias");
    assert.equal(s.studyTrail(task, topic).kind, "stage");
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Editais prontos e Matérias: TCE-SP vira edital, prova e assuntos com selo; o painel separa por matéria", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("edital");
    assert.ok(doc.querySelector("#editalPacks").textContent.includes("Transpetro"));
    assert.ok(doc.querySelector("#editalPacks").textContent.includes("ANPD"));
    doc.querySelector('[data-edital-pack="pack-tcesp-2026-direito"]').click();
    doc.querySelector('[data-edital-pack="pack-tcesp-2026-direito"]').click(); // de novo: não duplica
    assert.equal(s.studiesState.editalHistory.filter((h) => h.id === "pack-tcesp-2026-direito").length, 1);
    const exams = s.studyLibState.exams.filter((e) => e.editalId === "pack-tcesp-2026-direito");
    assert.equal(exams.length, 1);
    assert.equal(exams[0].date, "2026-10-11");

    doc.querySelector("#editalAddTopicsBtn").click();
    const pack = s.EDITAL_PACKS[0];
    const expected = pack.topics.filter((t) => t[2] !== "baixa").length;
    assert.equal(s.studiesState.tasks.length, expected, "alta e média viram assuntos");
    assert.ok(s.studiesState.tasks.every((t) => t.stages.solidificacao.length === 1), "já com as 3 etapas");

    s.setStudiesTab("tasks");
    assert.ok([...doc.querySelectorAll(".study-exam-tag.hot")].some((el) => el.textContent.includes("TCE-SP")), "selo 🔥 da prova");

    s.setStudiesTab("subjects");
    const rows = [...doc.querySelectorAll("#studiesPanelSubjects tbody tr")];
    const fin = rows.find((r) => r.textContent.includes("Direito Financeiro"));
    assert.ok(fin, "linha da matéria");
    fin.click();
    assert.ok(doc.querySelector("#studiesPanelSubjects .subj-board"), "abre as colunas da matéria");
    assert.equal(doc.querySelector("#studiesPanelSubjects .subj-col.c-k .subj-col-h span").textContent, "6");
    doc.querySelector("[data-subj-back]").click();
    doc.querySelector('[data-subj-edital="pack-tcesp-2026-direito"]').click();
    assert.ok(doc.querySelector(".subj-coverage").textContent.includes(`${expected} de ${pack.topics.length}`));
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Estudos · Hoje: começar tema da prova, registrar questões, reta final e caderno de erros", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    const now = new Date();
    const iso = (o) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + o, 12).toISOString().slice(0, 10);
    s.addEditalPack("pack-tcesp-2026-direito");
    s.studyLibState.exams.find((e) => e.editalId === "pack-tcesp-2026-direito").date = iso(10); // reta final
    doc.querySelector('.nav-item[data-view="studies"]').click();
    const panel = doc.querySelector("#studiesPanelToday");
    assert.ok(!panel.classList.contains("hidden"), "Estudos abre em Hoje");
    assert.ok(panel.textContent.includes("Próximos temas · TCE-SP"));
    assert.ok(panel.textContent.includes("Reta final"));

    const first = s.EDITAL_PACKS[0].topics.find((t) => t[2] === "alta");
    panel.querySelector("[data-hj-start]").click();
    const task = s.studiesState.tasks.find((t) => t.title === first[1]);
    assert.ok(task, "tema virou assunto");
    assert.equal(task.stages.solidificacao.length, 1);

    // Marca Conhecimento e Reconhecimento pelo "Continuar".
    for (let i = 0; i < 2; i++) {
      const cb = panel.querySelector(`[data-hj-item^="${task.id}|"]`);
      cb.checked = true;
      cb.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    }
    panel.querySelector(`[data-hj-questions="${task.id}"]`).click();
    doc.querySelector("#studyQTotal").value = "10";
    doc.querySelector("#studyQCorrect").value = "6";
    doc.querySelector("#studyQNote").value = "confundi dispensa com inexigibilidade";
    doc.querySelector("#studyQuestionsForm").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    assert.equal(task.questions.length, 1);
    assert.equal(task.stages.solidificacao[0].done, true, "questões marcam a Solidificação");
    assert.ok(!doc.querySelector("#studyCompleteBackdrop").classList.contains("hidden"), "etapas completas: oferece as revisões");
    doc.querySelector("#studyCompleteSchedule").click();

    // 60% de acerto: aparece na reta final, e dá para antecipar a revisão.
    const antecipar = panel.querySelector("[data-hj-antecipar]");
    assert.ok(antecipar, "tema fraco na reta final");
    assert.ok(antecipar.closest("li").textContent.includes("60% de acerto"));
    antecipar.click();
    const topic = s.studiesState.reviewTopics.find((t) => t.id === task.reviewTopicId);
    assert.equal(topic.reviews[0].dueDate, iso(0));
    assert.ok(panel.querySelector(`[data-hj-review^="${topic.id}|"]`), "entrou nas revisões de hoje");
    assert.ok(panel.textContent.includes("confundi dispensa com inexigibilidade"), "caderno de erros");

    s.setStudiesTab("subjects");
    const row = [...doc.querySelectorAll("#studiesPanelSubjects tbody tr")].find((r) => r.textContent.includes(first[0]));
    assert.ok(row.textContent.includes("60%"), "acerto na matéria");
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Beleza: teste de produto de cabelo por lavagem, com antes, duração e veredito", async () => {
  const cloud = new Map();
  const app = await loadApp({ cloud });
  let storage;
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    const now = new Date();
    const iso = (o) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + o, 12).toISOString().slice(0, 10);
    s.beautyState.products = [
      { id: "p1", name: "Máscara Cachos", brand: "Marca", category: "Cabelo", active: "", openedAt: "", paoMonths: 0, level: "cheio", price: 0, store: "", createdAt: 1 },
      { id: "p2", name: "Sérum C", brand: "", category: "Sérum", active: "", openedAt: "", paoMonths: 0, level: "cheio", price: 0, store: "", createdAt: 2 }
    ];
    s.saveBeauty();
    doc.querySelector('.nav-item[data-view="beauty"]').click();
    doc.querySelector('[data-beauty-tab="trials"]').click();
    const panel = doc.querySelector("#beautyPanel");
    panel.querySelector("#beautyTrialProduct").value = "p1";
    panel.querySelector('[data-beauty-action="start-trial"]').click();
    const t = s.beautyState.trials[0];
    assert.equal(t.kind, "hair");

    // Antes: brilho 2, frizz 4. Lavagem de hoje: brilho 4, frizz 2.
    const press = (sel) => doc.querySelector("#beautyPanel " + sel).click();
    press('[data-trial-baseline][data-metric="shine"][data-value="2"]');
    press('[data-trial-baseline][data-metric="frizz"][data-value="4"]');
    press('[data-trial][data-metric="shine"][data-value="4"]');
    press('[data-trial][data-metric="frizz"][data-value="2"]');
    assert.deepEqual({ ...t.baseline }, { shine: 2, frizz: 4 });
    assert.equal(t.entries[iso(0)].shine, 4);
    assert.ok(s.beautyState.hairLog[iso(0)].includes("Lavar cabelo"), "lavagem marca o cuidado do dia");
    const card = doc.querySelector("#beautyPanel .hair-trial");
    assert.ok(card.textContent.includes("Lavagem 1 de 8"));
    assert.equal(card.querySelectorAll(".hair-trend.up").length, 2, "brilho subiu e frizz caiu: os dois melhoraram");

    const note = card.querySelector("[data-trial-note]");
    note.value = "com leave-in";
    note.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    assert.equal(t.entries[iso(0)].note, "com leave-in");

    // Lavagem de ontem: pergunta quantos dias durou.
    t.entries[iso(-1)] = { shine: 3 };
    s.saveBeauty();
    doc.querySelector('[data-beauty-tab="trials"]').click();
    press(`[data-trial-lasted][data-date="${iso(-1)}"][data-value="3"]`);
    assert.equal(t.entries[iso(-1)].lasted, 3);

    // Cabelo & corpo mostra o teste em andamento.
    doc.querySelector('[data-beauty-tab="hair"]').click();
    assert.ok(doc.querySelector("#beautyPanel .hair-trial-mini").textContent.includes("Máscara Cachos"));

    // Produto de pele continua no teste diário de antes.
    doc.querySelector('[data-beauty-tab="trials"]').click();
    doc.querySelector("#beautyPanel #beautyTrialProduct").value = "p2";
    doc.querySelector('#beautyPanel [data-beauty-action="start-trial"]').click();
    assert.equal(s.beautyState.trials[1].kind, "skin");

    const verdict = doc.querySelector(`#beautyPanel [data-trial-verdict="${t.id}"]`);
    verdict.value = "ótimo no day-after";
    verdict.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    doc.querySelector(`#beautyPanel [data-trial-decide="${t.id}"][data-decision="fica"]`).click();
    assert.equal(t.decision, "fica");
    assert.ok(doc.querySelector("#beautyPanel").textContent.includes("ótimo no day-after"));
    assert.deepEqual(app.errors, []);
    storage = app.storageSnapshot();
  } finally {
    app.close();
  }
  // Recarregar mantém tipo, antes, duração e anotação.
  const again = await loadApp({ cloud, storage });
  try {
    await again.login("A");
    const t = again.state.beautyState.trials.find((x) => x.kind === "hair");
    assert.ok(t, "teste de cabelo continua lá");
    assert.equal(t.baseline.frizz, 4);
    assert.equal(Object.values(t.entries).find((e) => e.lasted).lasted, 3);
    assert.ok(Object.values(t.entries).some((e) => e.note === "com leave-in"));
    assert.equal(t.verdict, "ótimo no day-after");
  } finally {
    again.close();
  }
});

test("Editais prontos: leis locais do TCE-SP viram tarefas com etapas de lei seca, sem duplicar", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("edital");
    doc.querySelector('[data-edital-pack-local="pack-tcesp-2026-direito"]').click();
    const local = s.EDITAL_PACKS[0].topics.filter((t) => t[0] === "Leis estaduais de SP");
    assert.equal(local.length, 9);
    const subject = s.studiesState.subjects.find((x) => x.name === "Leis estaduais de SP");
    const tasks = s.studiesState.tasks.filter((t) => t.subject === subject.id);
    assert.equal(tasks.length, 9, "uma tarefa por lei");
    const lc = tasks.find((t) => t.title.startsWith("LC estadual 709/1993"));
    assert.ok(lc.stages.conhecimento[0].text.includes("Ler a LC 709/1993"), "etapas próprias de lei seca");
    assert.ok(lc.stages.solidificacao[0].text.includes("VUNESP"));
    assert.equal(s.studiesState.tasks.length, 9, "só as leis locais");
    assert.equal(s.studyLibState.exams.filter((e) => e.editalId === "pack-tcesp-2026-direito").length, 1, "prova agendada junto");
    doc.querySelector('[data-edital-pack-local="pack-tcesp-2026-direito"]').click();
    assert.equal(s.studiesState.tasks.length, 9, "de novo não duplica");
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Finanças: metas antigas (texto) viram metas com id estável e o resto do investimento é preservado", async () => {
  const app = await loadApp();
  try {
    const s = app.state;
    const raw = { months: [{ key: "2026-01", fixed: [], variable: [] }], investments: { emergency: { id: "emergency", saved: 100, target: 600, monthly: 50 }, reserves: [{ id: "r1", name: "Viagem" }], goals: ["Trocar o notebook", "", "Viagem"] } };
    const a = s.normalizeFinance(structuredClone(raw));
    const b = s.normalizeFinance(structuredClone(raw));
    assert.deepEqual(a.investments.goals.map((g) => g.title), ["Trocar o notebook", "Viagem"]);
    assert.deepEqual(a.investments.goals.map((g) => g.id), b.investments.goals.map((g) => g.id));
    assert.equal(a.investments.emergency.saved, 100);
    assert.equal(a.investments.emergency.contributions.length, 0);
    assert.equal(a.investments.challenge.id, "challenge");
    assert.equal(s.normalizeFinance(a).investments.goals[0].id, a.investments.goals[0].id);
  } finally {
    app.close();
  }
});

test("Finanças: projeção do investimento (ritmo atual, prazo e rendimento)", async () => {
  const app = await loadApp();
  try {
    const s = app.state;
    const now = "2026-11";
    // Sem rendimento: faltam 900, 100/mês, aporte deste mês ainda não feito -> 9 aportes, chega em jul/2027.
    let p = s.investmentProjection({ target: 1000, saved: 100, monthly: 100, rate: 0, deadline: "", contributions: [] }, now);
    assert.equal(p.monthsToTarget, 9);
    assert.equal(p.reachKey, "2027-07");
    assert.equal(p.status, "projected");
    // Com aporte já feito no mês, a próxima parcela é no mês seguinte.
    p = s.investmentProjection({ target: 1000, saved: 100, monthly: 100, rate: 0, deadline: "", contributions: [{ date: "2026-11-02", kind: "in", value: 100 }] }, now);
    assert.equal(p.reachKey, "2027-08");
    // Prazo: até fev/2027 são 4 aportes (nov, dez, jan, fev) -> 225/mês; 100 não basta.
    p = s.investmentProjection({ target: 1000, saved: 100, monthly: 100, rate: 0, deadline: "2027-02", contributions: [] }, now);
    assert.equal(p.requiredMonthly, 225);
    assert.equal(p.status, "behind");
    p = s.investmentProjection({ target: 1000, saved: 100, monthly: 250, rate: 0, deadline: "2027-02", contributions: [] }, now);
    assert.equal(p.status, "on-track");
    // Rendimento reduz o aporte necessário.
    const withRate = s.investmentProjection({ target: 10000, saved: 5000, monthly: 0, rate: 12, deadline: "2027-10", contributions: [] }, now);
    const noRate = s.investmentProjection({ target: 10000, saved: 5000, monthly: 0, rate: 0, deadline: "2027-10", contributions: [] }, now);
    assert.ok(withRate.requiredMonthly < noRate.requiredMonthly);
    assert.equal(s.investmentProjection({ target: 500, saved: 600, monthly: 0, contributions: [] }, now).status, "reached");
    assert.equal(s.investmentProjection({ target: 500, saved: 100, monthly: 0, deadline: "2026-01", contributions: [] }, now).status, "overdue");
  } finally {
    app.close();
  }
});

test("Finanças: aporte soma ao investimento, conta no mês e pode virar gasto fixo; metas usam o investimento ligado", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    app.document.querySelector('.nav-item[data-view="finance"]').click();
    const s = app.state;
    const doc = app.document;
    const month = s.financeActiveMonth();
    month.income = 5000;
    const inv = s.financeState.investments;
    Object.assign(inv.emergency, { saved: 1000, target: 6000, monthly: 500 });
    inv.goals = [{ id: "g1", title: "Reserva completa", value: 0, saved: 0, deadline: s.addMonthsToKey(s.currentMonthKey(), 9), investmentId: "emergency", done: false, doneAt: "", createdAt: 1 }];
    s.renderInvestments();
    assert.ok(doc.querySelector('[data-inv-card="emergency"]'));
    assert.match(doc.querySelector("#investSummary").textContent, /Aportes pendentes/);

    s.openInvestContribModal(inv.emergency);
    const f = doc.querySelector("#investContribForm");
    f.elements.namedItem("value").value = "500,00";
    f.elements.namedItem("fixed").checked = true;
    f.dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    assert.equal(inv.emergency.saved, 1500);
    assert.equal(inv.emergency.contributions.length, 1);
    assert.ok(month.fixed.some((e) => e.name === "Investimento · Reserva de emergência" && e.value === 500 && e.paid));
    const summary = s.investmentsSummary();
    assert.equal(summary.savedThisMonth, 500);
    assert.equal(Math.round(summary.savingsRate * 100), 10);
    assert.equal(summary.pendingThisMonth.length, 0);

    const g = s.goalStatus(inv.goals[0]);
    assert.equal(g.current, 1500);
    assert.equal(g.target, 6000);
    assert.equal(g.progress, 25);
    assert.equal(g.perMonth, 450);
    assert.match(doc.querySelector("#goalsCard").textContent, /Reserva completa/);

    // Marcar como conquistada.
    const box = doc.querySelector('[data-goal-done="g1"]');
    box.checked = true;
    box.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    assert.equal(inv.goals[0].done, true);
    assert.match(doc.querySelector("#goalsCard").textContent, /Conquistadas \(1\)/);
  } finally {
    app.close();
  }
});
