// Testes do app inteiro num navegador simulado, com nuvem falsa.
// Rodam com `npm test` e antes de cada publicação (`npm run predeploy`).
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, wait } = require("./helpers/load-app");

const tasksDoc = (tasks) => ({ data: { tasks, user_buckets: [], preferences: {} } });
// Array.from cria o array neste lado: arrays vindos do jsdom são de outro "realm"
// e o deepEqual estrito os considera diferentes mesmo com o mesmo conteúdo.
const titles = (list) => Array.from(list, (t) => t.title);

// Os editais prontos têm datas de prova fixas: os testes de cronograma abrem o
// app numa data fixa (uma segunda-feira), senão deixariam de valer com o passar
// dos dias — o antigo (Transpetro em 06/12/2026) já não cabia a partir de nov/2026.
const OLD_SCHEDULE_NOW = "2026-10-12T09:00";
const MIX_SCHEDULE_NOW = "2026-11-09T09:00";

test("abre sem erros e todas as telas do menu desenham", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const views = [...app.document.querySelectorAll(".nav-item[data-view]")];
    assert.ok(views.length >= 8, "menu tem as telas principais");
    for (const button of views) {
      button.click();
      await wait(20);
    }
    // Estudos: as 4 abas e as seções de Provas e do Caderno.
    app.document.querySelector('.nav-item[data-view="studies"]').click();
    for (const el of app.document.querySelectorAll("[data-studies-tab], [data-exams-sub], [data-nb-sub]")) {
      if (el.dataset.examsSub) app.document.querySelector('[data-studies-tab="exams"]').click();
      if (el.dataset.nbSub) app.document.querySelector('[data-studies-tab="notebook"]').click();
      el.click();
      await wait(10);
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

test("Estudo na rotina: 'Desmembrar no Trabalho' manda cada item pendente do assunto para o bloco Trabalho", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const todayIso = s.today();
    s.tasks = [];
    s.studiesState.tasks = [{
      id: "lic", title: "Licitações", date: todayIso, done: false, createdAt: 1,
      stages: {
        conhecimento: [{ text: "Ler art. 75", done: true }, { text: "Videoaula", done: false }],
        reconhecimento: [{ text: "Resumo", done: false }],
        solidificacao: [{ text: "Questões", done: false }]
      }
    }];
    s.saveStudies();
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="today"]').click();
    const hasWork = s.routineBlocksFor(todayIso).some((b) => b.id === "trabalho");
    const btn = doc.querySelector(".rt-study .sp-split");
    if (!hasWork) {
      assert.equal(btn, null, "fim de semana não tem bloco Trabalho");
      return;
    }
    assert.match(btn.textContent, /Desmembrar no Trabalho \(3\)/);
    btn.click();
    const work = doc.querySelector('.rt-block[data-block="trabalho"]');
    const titles = Array.from(work.querySelectorAll(".sp-piece .sp-title"), (el) => el.textContent.trim());
    assert.equal(titles.length, 3, "cada item vira uma atividade separada");
    assert.ok(titles.some((t) => /Videoaula/.test(t)) && titles.some((t) => /Resumo/.test(t)) && titles.some((t) => /Questões/.test(t)));
    assert.ok(!titles.some((t) => /Ler art\. 75/.test(t)), "item já feito não vai");
    assert.equal(doc.querySelector(".rt-study .sp-split"), null, "botão some quando não sobra item no cartão");
    assert.match(doc.querySelector(".rt-study .sp-away").textContent, /3 itens já estão nos blocos/);

    // Atalhos no item: um toque troca de bloco; "Estudo" devolve ao cartão.
    const resumo = 'i|lic|reconhecimento|0';
    const chips = Array.from(doc.querySelectorAll(`[data-piece-move="${resumo}"]`), (b) => b.textContent);
    assert.deepEqual(chips, ["Manhã", "Noite", "Estudo"], "sem o bloco em que já está");
    doc.querySelector(`[data-piece-move="${resumo}"][data-piece-to="noite"]`).click();
    assert.equal(s.studiesState.tasks[0].stages.reconhecimento[0].slot, "noite");
    assert.match(doc.querySelector('.rt-block[data-block="noite"]').textContent, /Resumo/);
    assert.ok(!doc.querySelector('.rt-block[data-block="trabalho"]').textContent.includes("Resumo"));
    doc.querySelector(`[data-piece-move="${resumo}"][data-piece-to=""]`).click();
    assert.equal(s.studiesState.tasks[0].stages.reconhecimento[0].slot, undefined);
    assert.ok(doc.querySelector(`.rt-study [data-piece="${resumo}"]`), "volta ao cartão do assunto");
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

test("Estudos · Atividades por prova: agrupa pelo edital, pela escolha na janela e deixa 'Sem prova' no fim", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    const [p1, p2] = s.EDITAL_PACKS;
    assert.ok(p1 && p2, "precisa de dois editais prontos");
    s.addEditalPack(p1.id);
    s.addEditalPack(p2.id);
    // O segundo edital pronto não tem data: agenda uma prova ligada a ele.
    if (!s.studyLibState.exams.some((e) => e.editalId === p2.id)) {
      s.studyLibState.exams.push({ id: "ex-p2", status: "agendada", kind: "Prova oficial", name: "Prova 2", board: "", date: isoOffset(200), time: "", place: "", editalId: p2.id, total: 0, correct: 0, wrong: 0, subjects: [] });
    }
    const norm = (x) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    const titles2 = new Set(p2.topics.map((t) => norm(t[1])));
    const only1 = p1.topics.find((t) => !titles2.has(norm(t[1])))[1];
    // Um tópico nos dois editais (se os prontos não tiverem, põe um no segundo).
    let both = (p1.topics.find((t) => titles2.has(norm(t[1]))) || [])[1];
    if (!both) {
      both = p1.topics.find((t) => t[1] !== only1)[1];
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
    s.setStudiesTab("activities");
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

    // Filtro de prova: só as atividades daquela prova.
    const filter = doc.querySelector("#actExamFilter");
    filter.value = exam(p2).id;
    filter.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    assert.deepEqual(Array.from(doc.querySelectorAll("#studiesTaskList [data-studytaskid]"), (el) => el.dataset.studytaskid).sort(), ["b", "d"]);
    filter.value = "";
    filter.dispatchEvent(new app.window.Event("change", { bubbles: true }));

    // Voltar para "por matéria".
    doc.querySelector('#studiesGroupToggle [data-studies-group=""]').click();
    assert.equal(doc.querySelectorAll(".st-exam-group.is-none").length, 0);
    assert.ok(doc.querySelector('.act-group [data-studytaskid="a"]'));
    assert.match(doc.querySelector(".act-group .st-exam-title b").textContent, /Sem matéria/);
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

test("Provas: depois da prova, exclui as tarefas dela e mantém as que caem em outra prova futura", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const now = new Date();
    const iso = (days) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12).toISOString().slice(0, 10);
    const topic = (title) => ({ subject: "Penal", title, priority: "alta", reason: "", added: false });
    s.studiesState.editalHistory = [
      { id: "ed1", banca: "FGV", examName: "TJ", summary: "", analyzedAt: 1, topics: [topic("Teoria do crime"), topic("Penas")] },
      { id: "ed2", banca: "FGV", examName: "MP", summary: "", analyzedAt: 1, topics: [topic("Penas")] }
    ];
    s.studyLibState.exams = [
      { id: "ex1", status: "agendada", kind: "Prova oficial", name: "TJ 2026", board: "FGV", date: iso(-3), time: "", place: "", editalId: "ed1", subjects: [] },
      { id: "ex2", status: "agendada", kind: "Prova oficial", name: "MP 2026", board: "FGV", date: iso(30), time: "", place: "", editalId: "ed2", subjects: [] }
    ];
    const mk = (id, title, extra = {}) => ({ id, title, subject: "", date: "", done: false, createdAt: 1, stages: { conhecimento: [], reconhecimento: [], solidificacao: [] }, ...extra });
    s.studiesState.tasks = [mk("a", "Teoria do crime"), mk("b", "Penas"), mk("c", "Outra", { examId: "ex1", done: true }), mk("d", "Solta")];
    s.saveStudies();
    app.document.querySelector('.nav-item[data-view="studies"]').click();
    app.document.querySelector('[data-studies-tab="exams"]').click();
    assert.equal(app.document.querySelector('[data-exam-id="ex2"] [data-exam="clear-tasks"]'), null, "prova futura não oferece limpar");
    const btn = app.document.querySelector('[data-exam-id="ex1"] [data-exam="clear-tasks"]');
    assert.match(btn.textContent, /\(2\)/);
    btn.click();
    assert.deepEqual(s.studiesState.tasks.map((t) => t.id).sort(), ["b", "d"]);
    assert.equal(app.document.querySelector('[data-exam-id="ex1"] [data-exam="clear-tasks"]'), null);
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

test("Cronograma mesclado: AGU e ANPD por ordem de probabilidade, temas comuns uma vez, editar e excluir", async () => {
  const cloud = new Map();
  const app = await loadApp({ cloud, now: MIX_SCHEDULE_NOW });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("schedule");
    const panel = doc.querySelector("#studiesPanelSchedule");
    panel.querySelector("[data-cr-create-mix]").click();
    const sched = s.studiesState.schedule;
    assert.equal(sched.mode, "mix");
    assert.deepEqual(Array.from(sched.tracks, (t) => t.short), ["AGU", "ANPD"]);
    assert.equal(s.studyLibState.exams.length, 2);

    // Tema comum (está nos dois editais) vira um assunto só, no plano da AGU.
    const lic = s.studiesState.tasks.filter((t) => t.title === "Licitações e contratos (Lei 14.133/2021)");
    assert.equal(lic.length, 1);
    assert.equal(lic[0].planId, sched.tracks[0].planId);
    const titles = new Set();
    s.EDITAL_PACKS.filter((p) => /agu|anpd-2027/.test(p.id)).forEach((p) => p.topics.forEach((t) => titles.add(s.normalizeSearchText(t[1]))));
    assert.equal(s.studiesState.tasks.length, titles.size, "um assunto por tema distinto");

    // A fila começa pelo que mais pesa: tema comum e da AGU antes de tema só da ANPD.
    const content = Array.from(s.mixContentTasks());
    const firstOnlyAnpd = content.findIndex((t) => t.planId === sched.tracks[1].planId);
    assert.ok(firstOnlyAnpd >= 3, "tema só da ANPD não abre a fila");
    assert.ok(content.filter((t) => t.planId === sched.tracks[0].planId).every((t) => t.date < "2027-02-28"), "temas da AGU antes da reta final da AGU");

    assert.equal(s.scheduleDayBlocks(s.today()).length, 3);
    assert.ok(s.scheduleDayBlocks("2027-03-03").length === 3, "reta final da AGU");

    // Pedido de 31/10/2026: nesse dia o tema de hoje é a Lei 14.133.
    if (s.today() === "2026-10-31") assert.equal(lic[0].date, s.today(), "Lei 14.133 hoje");
    s.studiesState.schedule.pin = { date: "2000-01-01", taskId: "x" };
    s.flowSync();
    // Fila contínua: leitura e questões no dia do tema.
    assert.equal(sched.flow, 1);
    const t0 = content[0], t1 = content[1], t2 = content[2];
    const stageDay = (t, stage) => Array.from(t.stages[stage], (i) => i.date)[0];
    assert.equal(t0.stages.reconhecimento.length, 0, "sem resumo/flashcards");
    assert.equal(stageDay(t0, "solidificacao"), t0.date, "questões no mesmo dia da leitura");
    assert.equal(t1.date, s.scheduleNextStudyDay(t0.date), "um tema novo por dia");
    const day1 = Array.from(s.scheduleDayBlocks(t0.date));
    assert.deepEqual(day1.slice(0, 2).map((b) => [b.taskId, b.stage]), [[t0.id, "conhecimento"], [t0.id, "solidificacao"]]);
    assert.ok(!day1[2].stage, "o terceiro bloco é de revisão");
    let sunday = s.today();
    while (new Date(sunday + "T12:00").getDay() !== 0) sunday = s.addDaysIso(sunday, 1);
    assert.equal(s.scheduleDayBlocks(sunday)[1].title, "Caderno de erros", "caderno de erros toda semana");
    // Marcar a atividade do bloco já conta o bloco do dia. Domingo não é dia
    // de estudo: o cronograma criado num domingo começa na segunda.
    if (t0.date === s.today()) {
      panel.querySelector('[data-cr-view="day"]').click();
      const box = panel.querySelector(`[data-cr-item^="${s.today()}|1|${t0.id}|conhecimento"]`);
      assert.ok(box, "bloco 1 de hoje mostra o estudo do tema com caixinha");
      assert.ok(!panel.querySelector(`[data-cr-resched="${t0.id}|conhecimento"]`), "bloco de etapa não precisa reagendar");
      assert.ok(panel.querySelector(".cr-pace"), "ritmo da 1ª volta");
      box.checked = true;
      box.dispatchEvent(new app.window.Event("change", { bubbles: true }));
      assert.ok(Array.from(s.studiesState.schedule.done[s.today()] || []).includes(1), "bloco 1 feito");
      assert.ok(t0.stages.conhecimento[0].done);
      t0.stages.conhecimento[0].done = false;
    }

    // Dias sem estudar: o que ficou soma no primeiro dia de estudo, junto com
    // o tema novo dele, e a fila não atrasa.
    const iso = s.today();
    const past = s.addDaysIso(iso, -3);
    const day0 = s.mixBaseDays(s.studiesState.schedule, iso)[0];
    const own = Array.from(s.flowQueue()).find((t) => t.date === day0 && t !== t1 && t !== t2);
    t1.date = past;
    t1.stages.conhecimento.forEach((i) => { i.done = true; });
    t1.stages.solidificacao.forEach((i) => { i.date = s.addDaysIso(past, 1); });
    t2.date = s.addDaysIso(iso, -2);
    s.setStudiesTab("schedule");
    assert.equal(s.scheduleBehind(), 0, "nada atrasado");
    assert.ok(!panel.querySelector("[data-cr-replan]"));
    assert.equal(stageDay(t1, "solidificacao"), day0, "questões pendentes vão para o primeiro dia");
    assert.equal(t2.date, day0, "tema que não começou vai para o primeiro dia");
    assert.ok(s.flowQueue().every((t) => t.date >= iso), "a fila começa de hoje");
    const first = Array.from(s.scheduleDayBlocks(day0));
    assert.equal(first[0].taskId, t1.id);
    assert.equal(first[0].stage, "solidificacao");
    assert.ok(first.some((b) => b.taskId === t2.id && b.stage === "conhecimento"), "soma o tema que ficou");
    assert.ok(own && first.some((b) => b.taskId === own.id && b.stage === "conhecimento"), "e o tema novo do dia continua");
    assert.equal(first[first.length - 1].title, "Revisões do dia", "as revisões continuam no dia");
    assert.equal(s.flowSync(), 0, "acertar de novo não muda nada");
    assert.equal(s.normalizeStudySchedule(JSON.parse(JSON.stringify(s.studiesState.schedule))).carry.ids[0], t2.id, "fica salvo");

    // Com as questões feitas, os temas vão para as revisões.
    const late = content.slice(3, 6);
    late.forEach((t) => {
      t.date = past;
      t.stages.conhecimento.forEach((i) => { i.done = true; });
      t.stages.reconhecimento.forEach((i) => { i.done = true; i.date = past; });
    });
    s.flowSync();
    [t1, ...late].forEach((t) => { t.stages.solidificacao.forEach((i) => { i.done = true; }); s.onStudyStageItemChanged(t); });
    assert.ok(late.every((t) => t.done && t.reviewTopicId), "com as questões feitas, o tema vai para as revisões");

    // As marcas das migrações antigas continuam gravadas, para uma versão antiga
    // do app em outro aparelho não repetir essas migrações.
    const marks = s.normalizeStudySchedule(JSON.parse(JSON.stringify({ ...s.studiesState.schedule, flow: 0, flowFix: 0, doneSync: 0 })));
    assert.deepEqual([marks.flow, marks.flowFix, marks.doneSync, marks.stageDates], [1, 1, 1, 1]);

    // Leitura marcada agora num tema de outro dia: o tema passa para hoje.
    const ahead = Array.from(s.flowQueue()).find((t) => t.date > iso);
    ahead.stages.conhecimento[0].done = true;
    s.onStudyStageItemChanged(ahead);
    assert.equal(ahead.date, iso);
    ahead.stages.conhecimento[0].done = false;

    // Estudar outro tema hoje: o escolhido entra no primeiro dia de estudo e a fila anda.
    const pick = Array.from(s.flowQueue()).find((t) => t.date > day0);
    assert.ok(s.flowPinToday(pick.id));
    assert.equal(pick.date, day0);
    assert.equal(s.normalizeStudySchedule(JSON.parse(JSON.stringify(s.studiesState.schedule))).pin.taskId, pick.id);
    const carried = new Set((s.studiesState.schedule.carry || { ids: [] }).ids);
    assert.ok(Array.from(s.flowQueue()).filter((t) => t.date === day0 && !carried.has(t.id)).length === 1, "um tema novo por dia (fora o que ficou de antes)");
    s.studiesState.schedule.pin = { date: "2000-01-01", taskId: "x" };

    // Pausar um dia: sem blocos nesse dia, e o tema dele vai para o próximo dia de estudo.
    const [pd, pd2] = s.mixBaseDays(s.studiesState.schedule, s.addDaysIso(iso, 1));
    const was = Array.from(s.flowQueue()).find((t) => t.date === pd);
    {
      panel.querySelector('[data-cr-view="day"]').click();
      panel.querySelector("[data-cr-pause-date]").value = pd;
      panel.querySelector("[data-cr-pause]").click();
    }
    assert.ok(s.schedulePaused(pd));
    assert.equal(s.scheduleDayBlocks(pd).length, 0, "dia pausado sem blocos");
    assert.ok(!s.mixBaseDays(s.studiesState.schedule, iso).includes(pd));
    assert.ok(was.date >= pd2 && !Array.from(s.flowQueue()).some((t) => t.date === pd), "o tema do dia pausado vai para depois");
    assert.deepEqual(Array.from(s.normalizeStudySchedule(JSON.parse(JSON.stringify(s.studiesState.schedule))).pause), [pd], "a pausa é salva");
    assert.ok(panel.querySelector(`[data-cr-unpause="${pd}"]`));
    assert.equal(s.setSchedulePause(s.addDaysIso(s.today(), -1), true), false, "dia que já passou não pausa");
    panel.querySelector(`[data-cr-unpause="${pd}"]`).click();
    assert.ok(!s.schedulePaused(pd) && !s.studiesState.schedule.pause);
    assert.ok(Array.from(s.flowQueue()).some((t) => t.date === pd), "retomar devolve um tema ao dia");

    // Bloco sem tema (a Revisão da semana, no domingo) vai inteiro para outro dia.
    let sun = s.today();
    while (new Date(sun + "T12:00").getDay() !== 0) sun = s.addDaysIso(sun, 1);
    const goTo = (sel) => {
      panel.querySelector('[data-cr-view="day"]').click();
      panel.querySelector('[data-cr-day="0"]')?.click();
      for (let i = 0; i < 14 && !panel.querySelector(sel); i++) panel.querySelector('[data-cr-day="1"]').click();
      assert.ok(panel.querySelector(sel), sel);
    };
    assert.equal(s.scheduleDayBlocks(sun)[0].title, "Revisão da semana");
    goTo(`[data-cr-resched="b|${sun}|1"]`);
    panel.querySelector(`[data-cr-resched="b|${sun}|1"]`).click();
    const next = s.scheduleNextStudyDay(sun);
    panel.querySelector(`[data-cr-block-to="${sun}|1|${next}"]`).click();
    assert.equal(s.scheduleDayBlocks(sun)[0].movedTo, next, "na origem fica marcado como movido");
    assert.equal(s.scheduleCountedBlocks(s.scheduleDayBlocks(sun)).length, 2, "e não conta nas horas");
    const arrived = s.scheduleDayBlocks(next);
    assert.equal(arrived.length, 4);
    assert.equal(arrived[3].title, "Revisão da semana");
    assert.equal(s.normalizeStudySchedule(JSON.parse(JSON.stringify(s.studiesState.schedule))).moves.length, 1, "a mudança é salva");
    goTo(`[data-cr-block="${next}|4"]`);
    panel.querySelector(`[data-cr-block="${next}|4"]`).click();
    assert.equal(s.studiesState.schedule.moves[0].done, true, "marcar o bloco que veio de outro dia");
    assert.ok(!Array.from(s.studiesState.schedule.done[next] || []).includes(4));
    panel.querySelector(`[data-cr-resched="b|${next}|4"]`).click();
    const again = panel.querySelector(`[data-cr-block-date="${next}|4"]`);
    again.value = s.addDaysIso(next, 1);
    again.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    assert.equal(s.studiesState.schedule.moves.length, 1, "reagendar de novo só muda o destino");
    assert.equal(s.studiesState.schedule.moves[0].to, s.addDaysIso(next, 1));
    goTo("[data-cr-block-undo]");
    panel.querySelector("[data-cr-block-undo]").click();
    assert.equal(s.studiesState.schedule.moves, undefined, "trazer de volta");
    assert.equal(s.scheduleDayBlocks(sun)[0].movedTo, undefined);
    panel.querySelector('[data-cr-day="0"]')?.click();
    assert.equal(s.scheduleDayBlocks("2027-03-07").length, 0, "dia da prova da AGU");
    panel.querySelector('[data-cr-view="week"]').click();
    panel.querySelector('[data-cr-view="phases"]').click();
    assert.ok(panel.textContent.includes("Base mesclada"));
    assert.equal(panel.querySelectorAll(".cr-exam").length, 2);

    // Editar: subir a ANPD para o 1º lugar refaz a fila; matérias andam.
    panel.querySelector('[data-cr-view="edit"]').click();
    const anpd = sched.tracks[1].planId;
    panel.querySelector(`[data-cr-rank="${anpd}|-1"]`).click();
    assert.equal(s.studiesState.schedule.tracks[0].short, "ANPD");
    assert.equal(lic[0].planId, anpd, "o tema comum passa para a prova mais provável");
    const order = Array.from(s.scheduleSubjectOrder(null));
    panel.querySelector(`[data-cr-move="all|${order[1]}|-1"]`).click();
    assert.equal(s.scheduleSubjectOrder(null)[0], order[1]);

    // Excluir a ANPD: tema comum fica (passa para a AGU), tema só da ANPD sai.
    app.window.confirm = () => true;
    const an = s.studiesState.schedule.tracks.find((t) => t.short === "ANPD");
    const aguTitles = s.mixTitleSet(s.studiesState.schedule.tracks.find((t) => t.short === "AGU"));
    const anpdOnly = s.studiesState.tasks.find((t) => t.planId === an.planId && !t.done && !aguTitles.has(s.normalizeSearchText(t.title)));
    panel.querySelector(`[data-cr-del-track="${an.planId}"]`).click();
    assert.equal(s.studiesState.schedule.tracks.length, 1);
    assert.equal(lic[0].planId, s.studiesState.schedule.tracks[0].planId, "tema comum passa para a AGU");
    assert.ok(anpdOnly && !s.studiesState.tasks.includes(anpdOnly), "tema pendente só da ANPD sai");
    assert.ok(!s.studyLibState.exams.some((e) => e.id === an.examId));
    assert.equal(s.scheduleDayBlocks(s.addDaysIso(s.today(), 1)).length === 3 || s.scheduleDayBlocks(s.addDaysIso(s.today(), 2)).length === 3, true);

    await wait(50);
    const saved = s.normalizeStudySchedule(cloud.get("users/A/ritmo_state/4").data.schedule);
    assert.equal(saved.mode, "mix");
    assert.equal(saved.tracks.length, 1);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Cronograma: trocar o antigo (Transpetro + ANPD) pelo mesclado mantém o que já foi começado", async () => {
  const app = await loadApp({ now: OLD_SCHEDULE_NOW });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    s.createStudySchedule();
    const tpPlan = s.studiesState.schedule.tracks[0].planId;
    const started = s.studiesState.tasks.find((t) => t.planId === tpPlan && !/Língua|Discursiva/.test(t.title));
    started.stages.conhecimento[0].done = true;
    const lgpd = s.studiesState.tasks.find((t) => t.title === "LGPD: fundamentos, princípios e conceitos");
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("schedule");
    app.window.confirm = () => true;
    doc.querySelector("#studiesPanelSchedule [data-cr-switch]").click();
    assert.equal(s.studiesState.schedule.mode, "mix");
    assert.ok(s.studiesState.tasks.includes(started), "assunto começado da Transpetro fica");
    assert.equal(started.date, "");
    assert.ok(s.studiesState.tasks.includes(lgpd), "assunto da ANPD é reaproveitado");
    assert.ok(lgpd.planId && lgpd.date);
    assert.equal(s.studyLibState.exams.find((e) => e.editalId === "pack-anpd-2027-simulado").date, "2027-04-18", "data estimada nova da ANPD");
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
    app.document.querySelector("#completeReviewQTotal").value = "10";
    app.document.querySelector("#completeReviewQCorrect").value = "8";
    app.document.querySelector("#completeReviewModalBackdrop form").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    assert.equal(s.studiesState.reviewTopics[1].reviews[0].done, true);
    assert.equal(s.studiesState.reviewTopics[1].reviews[0].score, "8/10", "questões feitas/certas viram o acerto da revisão");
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

test("Trilha: assunto nasce com as 3 etapas e, ao terminar a última, as revisões entram sozinhas", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("activities");
    doc.querySelector("#studiesQuickInput").value = "Licitações: contratação direta";
    doc.querySelector("#studiesQuickAddBtn").click();
    const task = s.studiesState.tasks.find((t) => t.title === "Licitações: contratação direta");
    assert.deepEqual(["conhecimento", "reconhecimento", "solidificacao"].map((k) => task.stages[k].length), [1, 1, 1]);

    // O cartão mostra só os itens da etapa atual; marcar o último agenda as revisões.
    for (let i = 0; i < 3; i++) {
      const card = [...doc.querySelectorAll(".study-task")].find((el) => el.textContent.includes("contratação direta"));
      assert.equal(card.querySelectorAll(".study-stage-item-row input").length, 1, "só a etapa atual");
      card.querySelector(".study-stage-item-row input").click();
    }
    assert.ok(doc.querySelector("#studyCompleteBackdrop").classList.contains("hidden"), "sem janela no caminho normal");
    assert.equal(task.done, true);
    const topic = s.studiesState.reviewTopics.find((t) => t.id === task.reviewTopicId);
    assert.ok(topic, "revisões criadas");
    assert.equal(topic.reviews.length, 5);
    assert.ok(topic.notes.includes("Resolver questões"), "resumo das etapas vai junto");
    assert.equal(s.studyTrail(task, topic).kind, "review");

    // Concluir pelo check antes de terminar as etapas: janela com "Só concluir".
    doc.querySelector("#studiesQuickInput").value = "Terceiro setor";
    doc.querySelector("#studiesQuickAddBtn").click();
    const other = s.studiesState.tasks.find((t) => t.title === "Terceiro setor");
    let card = [...doc.querySelectorAll(".study-task")].find((el) => el.textContent.includes("Terceiro setor"));
    card.querySelector(".check-button").click();
    assert.ok(!doc.querySelector("#studyCompleteBackdrop").classList.contains("hidden"));
    doc.querySelector("#studyCompleteOnly").click();
    assert.equal(other.done, true);
    assert.ok(!other.reviewTopicId, "sem revisão");
    card = [...doc.querySelectorAll(".study-task")].find((el) => el.textContent.includes("Terceiro setor"));
    card.querySelector('[data-act="send-review"]').click();
    assert.ok(s.studiesState.reviewTopics.some((t) => t.id === other.reviewTopicId));

    // Excluir o assunto leva as revisões dele.
    app.window.confirm = () => true;
    card = [...doc.querySelectorAll(".study-task")].find((el) => el.textContent.includes("Terceiro setor"));
    card.querySelector('[data-act="delete"]').click();
    assert.ok(!s.studiesState.tasks.includes(other));
    assert.ok(!s.studiesState.reviewTopics.some((t) => t.id === other.reviewTopicId));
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

test("Editais prontos e Progresso por matéria: Transpetro vira edital, prova e assuntos com selo", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("exams", "edital");
    const packsText = doc.querySelector("#editalPacks").textContent;
    assert.ok(packsText.includes("Transpetro"));
    assert.ok(packsText.includes("ANPD"));
    assert.ok(!packsText.includes("TCE-SP"), "o edital do TCE-SP saiu");
    const pack = s.EDITAL_PACKS.find((p) => p.id === "pack-transpetro-2026-advocacia");
    doc.querySelector(`[data-edital-pack="${pack.id}"]`).click();
    doc.querySelector(`[data-edital-pack="${pack.id}"]`).click(); // de novo: não duplica
    assert.equal(s.studiesState.editalHistory.filter((h) => h.id === pack.id).length, 1);
    const exams = s.studyLibState.exams.filter((e) => e.editalId === pack.id);
    assert.equal(exams.length, 1);
    assert.equal(exams[0].date, "2026-12-06");

    doc.querySelector("#editalAddTopicsBtn").click();
    const chosen = pack.topics.filter((t) => t[2] !== "baixa");
    assert.equal(s.studiesState.tasks.length, chosen.length, "alta e média viram assuntos");
    assert.ok(s.studiesState.tasks.every((t) => t.stages.solidificacao.length >= 1), "já com as 3 etapas");
    assert.equal(s.studiesTab, "activities");
    assert.ok([...doc.querySelectorAll(".study-exam-tag.hot")].some((el) => el.textContent.includes("Transpetro")), "selo 🔥 da prova");

    // Cartão da prova conta as atividades dela.
    s.setStudiesTab("exams", "exams");
    assert.match(doc.querySelector(`[data-exam-id="${exams[0].id}"] .exam-activities`).textContent, new RegExp(`${chosen.length} atividades: ${chosen.length} a começar`));

    s.setStudiesTab("exams", "progress");
    const subject = chosen[0][0];
    const inSubject = chosen.filter((t) => t[0] === subject).length;
    const row = [...doc.querySelectorAll("#studiesPanelSubjects tbody tr")].find((r) => r.textContent.includes(subject));
    assert.ok(row, "linha da matéria");
    row.click();
    assert.ok(doc.querySelector("#studiesPanelSubjects .subj-board"), "abre as colunas da matéria");
    assert.equal(doc.querySelector("#studiesPanelSubjects .subj-col.c-k .subj-col-h span").textContent, String(inSubject));
    doc.querySelector("[data-subj-back]").click();
    doc.querySelector(`[data-subj-edital="${pack.id}"]`).click();
    assert.ok(doc.querySelector(".subj-coverage").textContent.includes(`${chosen.length} de ${pack.topics.length}`));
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
    const pack = s.EDITAL_PACKS.find((p) => p.id === "pack-transpetro-2026-advocacia");
    s.addEditalPack(pack.id);
    s.studyLibState.exams.find((e) => e.editalId === pack.id).date = iso(10); // reta final
    doc.querySelector('.nav-item[data-view="studies"]').click();
    const panel = doc.querySelector("#studiesPanelToday");
    assert.ok(!panel.classList.contains("hidden"), "Estudos abre em Hoje");
    assert.ok(panel.textContent.includes("Próximos temas · Transpetro"));
    assert.ok(panel.textContent.includes("Reta final"));

    const first = pack.topics.find((t) => t[2] === "alta");
    panel.querySelector("[data-hj-start]").click();
    const task = s.studiesState.tasks.find((t) => t.title === first[1]);
    assert.ok(task, "tema virou assunto");

    // Marca o que vier antes da Solidificação pelo "Continuar".
    for (let guard = 0; guard < 10; guard++) {
      const cb = panel.querySelector(`[data-hj-item^="${task.id}|"]`);
      if (!cb || cb.dataset.hjItem.includes("|solidificacao|")) break;
      cb.checked = true;
      cb.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    }
    task.stages.solidificacao = [{ text: "Resolver questões", done: false }];
    s.saveStudies();
    s.renderStudies();
    panel.querySelector(`[data-hj-questions="${task.id}"]`).click();
    doc.querySelector("#studyQTotal").value = "10";
    doc.querySelector("#studyQCorrect").value = "6";
    doc.querySelector("#studyQNote").value = "confundi dispensa com inexigibilidade";
    doc.querySelector("#studyQuestionsForm").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    assert.equal(task.questions.length, 1);
    assert.equal(task.stages.solidificacao[0].done, true, "questões marcam a Solidificação");
    assert.ok(task.reviewTopicId, "etapas completas: revisões agendadas sozinhas");

    // 60% de acerto: aparece na reta final, e dá para antecipar a revisão.
    const antecipar = panel.querySelector("[data-hj-antecipar]");
    assert.ok(antecipar, "tema fraco na reta final");
    assert.ok(antecipar.closest("li").textContent.includes("60% de acerto"));
    antecipar.click();
    const topic = s.studiesState.reviewTopics.find((t) => t.id === task.reviewTopicId);
    assert.equal(topic.reviews[0].dueDate, iso(0));
    assert.ok(panel.querySelector(`[data-hj-review^="${topic.id}|"]`), "entrou nas revisões de hoje");

    // Caderno de erros fica no Caderno.
    s.setStudiesTab("notebook", "errors");
    assert.ok(doc.querySelector("#nbContent").textContent.includes("confundi dispensa com inexigibilidade"), "caderno de erros");

    s.setStudiesTab("exams", "progress");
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

test("Julgado: cadastro, Leitura agenda as revisões, revisão em cartão e 'Não lembrei' recomeça do R1", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("activities");
    doc.querySelector("#addJurisBtn").click();
    const f = doc.querySelector("#jurisForm");
    assert.ok(!doc.querySelector("#jurisBackdrop").classList.contains("hidden"));
    f.elements.namedItem("court").value = "stf";
    f.elements.namedItem("type").value = "Súmula vinculante";
    f.elements.namedItem("reference").value = "Súmula Vinculante 13";
    f.elements.namedItem("subject").value = "Direito Administrativo";
    f.elements.namedItem("thesis").value = "Nepotismo: nomeação de parente até o 3º grau viola a Constituição.";
    f.elements.namedItem("keywords").value = "nepotismo, cargo em comissão";
    f.dispatchEvent(new app.window.Event("submit", { cancelable: true }));

    const task = s.studiesState.tasks.find((t) => t.kind === "juris");
    assert.ok(task, "julgado vira atividade");
    assert.equal(task.title, "STF · Súmula Vinculante 13");
    assert.equal(s.studyLibState.jurisprudence.length, 1, "dados do julgado no documento próprio");
    assert.equal(s.studyLibState.jurisprudence[0].id, task.jurisId);
    assert.equal(task.stages.conhecimento.length, 1);
    assert.equal(s.studyTrail(task, null).cells.filter((c) => c.type === "stage").length, 1, "uma etapa só (Leitura)");

    // Busca acha pela tese; filtro de tipo separa julgados.
    const search = doc.querySelector("#studiesSearchInput");
    search.value = "nepotismo";
    search.dispatchEvent(new app.window.Event("input", { bubbles: true }));
    assert.ok(doc.querySelector(`[data-studytaskid="${task.id}"]`));
    search.value = "";
    search.dispatchEvent(new app.window.Event("input", { bubbles: true }));
    doc.querySelector('#actKindFilter [data-act-kind="task"]').click();
    assert.equal(doc.querySelector(`[data-studytaskid="${task.id}"]`), null);
    doc.querySelector('#actKindFilter [data-act-kind="juris"]').click();
    assert.ok(doc.querySelector(`[data-studytaskid="${task.id}"]`));

    // Marcar a Leitura agenda as revisões.
    doc.querySelector(`[data-studytaskid="${task.id}"] .study-stage-item-row input`).click();
    assert.equal(task.done, true);
    const topic = s.studiesState.reviewTopics.find((t) => t.id === task.reviewTopicId);
    assert.equal(topic.reviews.length, 5);
    assert.equal(topic.subject, "Direito Administrativo");

    // R1 vence hoje: Hoje dos Estudos oferece o cartão.
    topic.reviews[0].dueDate = s.today();
    s.saveStudies();
    s.setStudiesTab("today");
    const btn = doc.querySelector(`#studiesPanelToday [data-hj-review="${topic.id}|0"]`);
    assert.match(btn.textContent, /Abrir cartão/);
    btn.click();
    assert.ok(!doc.querySelector("#jurisCardBackdrop").classList.contains("hidden"), "cartão abre");
    assert.equal(doc.querySelector("#jurisCardRef").textContent, "STF · Súmula Vinculante 13");
    assert.ok(doc.querySelector("#jurisCardBack").classList.contains("hidden"), "tese escondida");
    doc.querySelector("#jurisCardReveal").click();
    assert.match(doc.querySelector("#jurisCardThesis").textContent, /Nepotismo/);
    doc.querySelector("#jurisCardBack input[value='bem']").checked = true;
    doc.querySelector("#jurisCardSave").click();
    assert.equal(topic.reviews[0].done, true);
    assert.equal(topic.reviews[0].grade, "bem");

    // R7 antecipada e "Não lembrei": recomeça do R1 amanhã e o erro vai para o caderno.
    topic.reviews[1].dueDate = s.today();
    s.saveStudies();
    s.renderStudies();
    doc.querySelector(`#studiesPanelToday [data-hj-review="${topic.id}|1"]`).click();
    doc.querySelector("#jurisCardReveal").click();
    doc.querySelector("#jurisCardBack input[value='mal']").checked = true;
    doc.querySelector("#jurisCardNote").value = "confundi com a SV 3";
    doc.querySelector("#jurisCardSave").click();
    const fresh = s.studiesState.reviewTopics.find((t) => t.id === task.reviewTopicId);
    assert.equal(fresh.reviews.length, 5);
    assert.ok(fresh.reviews.every((r) => !r.done), "ciclo novo");
    assert.equal(fresh.reviews[0].stage, "R1");
    assert.ok(fresh.reviews[0].dueDate > s.today(), "R1 amanhã");

    // Caderno: tese para consulta e o erro anotado.
    s.setStudiesTab("notebook", "theses");
    assert.match(doc.querySelector("#nbContent").textContent, /Súmula Vinculante 13[\s\S]*Nepotismo/);
    s.setStudiesTab("notebook", "errors");
    assert.match(doc.querySelector("#nbContent").textContent, /confundi com a SV 3/);

    // Excluir tira atividade, dados do julgado e revisões.
    app.window.confirm = () => true;
    s.setStudiesTab("activities");
    doc.querySelector(`[data-studytaskid="${task.id}"] [data-act="delete"]`).click();
    assert.equal(s.studiesState.tasks.length, 0);
    assert.equal(s.studyLibState.jurisprudence.length, 0);
    assert.equal(s.studiesState.reviewTopics.length, 0);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Recomeçar Estudos do zero: confirma duas vezes e apaga assuntos, julgados, provas e notas", async () => {
  const cloud = new Map();
  const app = await loadApp({ cloud });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    s.addEditalPack("pack-anpd-2027-simulado");
    s.studiesState.tasks.push({ id: "x", title: "Algo", subject: "", date: "", done: false, createdAt: 1, stages: { conhecimento: [], reconhecimento: [], solidificacao: [] } });
    s.studiesState.notes.push({ id: "n", subject: "", text: "nota", updatedAt: 1 });
    s.studyLibState.exams.push({ id: "e", status: "realizada", kind: "Simulado", name: "Simulado 1", total: 10, correct: 5, wrong: 5, subjects: [] });
    s.studyLibState.jurisprudence.push({ id: "j", reference: "Súmula 1", thesis: "x", keywords: [] });
    s.saveStudies();
    doc.querySelector('.nav-item[data-view="studies"]').click();

    // Errar a palavra não apaga nada.
    app.window.confirm = () => true;
    app.window.prompt = () => "não";
    doc.querySelector("#studiesPanelToday [data-hj-reset]").click();
    assert.equal(s.studiesState.tasks.length, 1);

    app.window.prompt = () => "recomeçar";
    doc.querySelector("#studiesPanelToday [data-hj-reset]").click();
    assert.equal(s.studiesState.tasks.length, 0);
    assert.equal(s.studiesState.notes.length, 0);
    assert.equal(s.studiesState.editalHistory.length, 0);
    assert.equal(s.studyLibState.exams.length, 0);
    assert.equal(s.studyLibState.jurisprudence.length, 0);
    await wait(50);
    assert.deepEqual(Array.from(cloud.get("users/A/ritmo_state/4").data.tasks), [], "nuvem zerada");
    assert.ok(s.EDITAL_PACKS.length >= 2, "editais prontos continuam");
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

test("Fechar o dia: lista o pendente de hoje (tarefas, estudo, revisões) e manda para amanhã, outro dia ou sem data", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    const t0 = isoOffset(0), t1 = isoOffset(1), tm2 = isoOffset(-2);
    s.tasks = [
      s.normalizeTask({ id: "a", title: "Pagar boleto", date: t0, bucket: "Hoje" }),
      s.normalizeTask({ id: "b", title: "Ligar para o banco", date: tm2, bucket: "Trabalho" }),
      s.normalizeTask({ id: "c", title: "Academia", date: t0, repeat: "daily", bucket: "Casa" }),
      s.normalizeTask({ id: "d", title: "Já feita", date: t0, done: true, completedAt: Date.now() }),
      s.normalizeTask({ id: "e", title: "Semana que vem", date: isoOffset(5) })
    ];
    s.save();
    s.studiesState.tasks = [{ id: "st", title: "Contratos administrativos", subject: "", date: t0, done: false, createdAt: 1, stages: { conhecimento: [{ text: "Ler", done: false }], reconhecimento: [{ text: "Resumo", done: false }], solidificacao: [] } }];
    s.studiesState.reviewTopics = [{ id: "rt", subject: "Penal", title: "Teoria do crime", studyDate: tm2, reviews: [{ stage: "R1", dayOffset: 1, dueDate: isoOffset(-1), done: false }] }];
    s.saveStudies();
    doc.querySelector('.nav-item[data-view="today"]').click();
    const btn = doc.querySelector("#closeDayBtn");
    assert.ok(!btn.classList.contains("hidden"));
    assert.match(btn.textContent, /5 pendentes/);
    btn.click();
    const rows = () => Array.from(doc.querySelectorAll("#closeDayList [data-cd-item]"));
    assert.deepEqual(rows().map((r) => r.dataset.cdItem.split(":")[0]).sort(), ["review", "study", "task", "task", "task"]);
    assert.match(doc.querySelector("#closeDaySummary").textContent, /1 tarefa concluída/);
    const row = (id) => rows().find((r) => r.dataset.cdItem.endsWith(":" + id));

    // Amanhã: data muda e a lista "Hoje" vira "Esta Semana".
    row("a").querySelector('[data-cd="tomorrow"]').click();
    const a = s.tasks.find((t) => t.id === "a");
    assert.equal(a.date, t1);
    assert.equal(a.bucket, "Esta Semana");
    // Repetida: "Pular" vai para a próxima vez.
    row("c").querySelector('[data-cd="skip"]').click();
    assert.equal(s.tasks.find((t) => t.id === "c").date, t1);
    // Sem data.
    row("b").querySelector('[data-cd="nodate"]').click();
    assert.equal(s.tasks.find((t) => t.id === "b").date, "");
    // O resto (estudo e revisão) vai todo para amanhã.
    assert.equal(rows().length, 2);
    doc.querySelector("#closeDayBackdrop [data-cd-all]").click();
    assert.equal(s.studiesState.tasks[0].date, t1);
    assert.equal(s.studiesState.reviewTopics[0].reviews[0].dueDate, t1);
    assert.equal(rows().length, 0);
    assert.match(doc.querySelector("#closeDaySummary").textContent, /Nada pendente/);
    assert.equal(s.tasks.find((t) => t.id === "e").date, isoOffset(5), "o que é de outro dia não mexe");
    assert.deepEqual(app.errors, []);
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

test("Busca geral: acha tarefas, estudos (pela tese), gastos e Beleza, abre o item e não lê as senhas", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    s.tasks = [s.normalizeTask({ id: "a", title: "Renovar passaporte", date: isoOffset(3), bucket: "Casa" })];
    s.save();
    s.studiesState.tasks = [{ id: "j", kind: "juris", jurisId: "jx", title: "STF · Súmula Vinculante 13", subject: "", date: "", done: false, createdAt: 1, stages: { conhecimento: [{ text: "Ler", done: false }], reconhecimento: [], solidificacao: [] } }];
    s.studyLibState.jurisprudence.push({ id: "jx", court: "STF", type: "Súmula vinculante", reference: "Súmula Vinculante 13", thesis: "Vedação ao nepotismo", keywords: [] });
    s.saveStudies();
    s.financeActiveMonth().variable.push({ id: "g1", name: "Passagem de ônibus", value: 5, paid: false, category: "" });
    s.saveFinance();
    s.beautyState.products.push({ id: "p1", name: "Protetor solar passa fácil", brand: "X", category: "Outro", active: "" });
    s.saveBeauty();

    doc.dispatchEvent(new app.window.KeyboardEvent("keydown", { key: "/", bubbles: true }));
    const backdrop = doc.querySelector("#globalSearchBackdrop");
    assert.ok(backdrop && !backdrop.classList.contains("hidden"), "atalho / abre a busca");
    const input = doc.querySelector("#globalSearchInput");
    input.value = "pass";
    input.dispatchEvent(new app.window.Event("input", { bubbles: true }));
    const groups = Array.from(doc.querySelectorAll(".gs-group h3"), (h) => h.textContent.replace(/\s*\d+$/, "").trim());
    assert.deepEqual(groups, ["Tarefas", "Finanças", "Beleza"]);

    input.value = "nepotismo";
    input.dispatchEvent(new app.window.Event("input", { bubbles: true }));
    assert.match(doc.querySelector("#globalSearchResults").textContent, /Súmula Vinculante 13/);
    doc.querySelector("#globalSearchResults [data-gs]").click();
    assert.ok(backdrop.classList.contains("hidden"));
    assert.equal(s.currentView, "studies");
    assert.ok(!doc.querySelector("#jurisBackdrop").classList.contains("hidden"), "abre o julgado");
    doc.querySelector("#jurisClose").click();

    doc.querySelector("#globalSearchBtn").click();
    input.value = "passaporte";
    input.dispatchEvent(new app.window.Event("input", { bubbles: true }));
    input.dispatchEvent(new app.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert.ok(!doc.querySelector("#modalBackdrop").classList.contains("hidden"), "Enter abre a tarefa");
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Finanças: valores digitados não são arredondados (ponto ou vírgula, gastos e investimentos)", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const cases = { "12,90": 12.9, "12.90": 12.9, "23.5": 23.5, "1.500": 1500, "1.500,75": 1500.75, "1,234.56": 1234.56,
      "R$ 1.234,56": 1234.56, "0,5": 0.5, "100": 100, "1.234.567": 1234567, "": 0 };
    for (const [text, value] of Object.entries(cases)) assert.equal(s.parseMoney(text), value, text);
    assert.equal(s.moneyInputDisplay(1500.5), "1.500,50");

    app.document.querySelector('.nav-item[data-view="finance"]').click();
    await wait(20);
    const field = app.document.querySelector("#investGrid .invest-num");
    assert.equal(field.type, "text");
    field.value = "1.250,75";
    field.dispatchEvent(new app.window.Event("input", { bubbles: true }));
    assert.equal(s.financeState.investments.emergency.saved, 1250.75);
    field.dispatchEvent(new app.window.FocusEvent("focusout", { bubbles: true }));
    assert.equal(field.value, "1.250,75");
  } finally {
    app.close();
  }
});

test("Cronograma: Transpetro + ANPD simulada em 3 blocos por dia, com assuntos datados, Hoje, replanejar e desfazer", async () => {
  const cloud = new Map();
  const app = await loadApp({ cloud, now: OLD_SCHEDULE_NOW });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("schedule");
    const panel = doc.querySelector("#studiesPanelSchedule");
    assert.ok(!panel.classList.contains("hidden"));
    s.createStudySchedule(); // o cronograma antigo continua funcionando para quem já tem
    s.setStudiesTab("schedule");

    const sched = s.studiesState.schedule;
    assert.ok(sched, "cronograma criado");
    const tp = s.EDITAL_PACKS.find((p) => p.id === "pack-transpetro-2026-advocacia");
    const an = s.EDITAL_PACKS.find((p) => p.id === "pack-anpd-2027-simulado");
    assert.equal(s.studiesState.tasks.length, tp.topics.length + an.topics.length, "cada tema vira um assunto");
    assert.equal(s.studyLibState.exams.length, 2, "as duas provas entram em Provas");
    assert.equal(s.studiesState.studyPlans.length, 2);
    const tpTasks = s.studiesState.tasks.filter((t) => t.planId === sched.tracks[0].planId);
    const anTasks = s.studiesState.tasks.filter((t) => t.planId === sched.tracks[1].planId);
    assert.ok(tpTasks.filter((t) => t.date).every((t) => t.date < "2026-11-29"), "Transpetro antes da reta final");
    const high = new Set(tp.topics.filter((t) => t[2] === "alta").map((t) => t[1]));
    assert.ok(tpTasks.filter((t) => high.has(t.title)).every((t) => t.date), "prioridade alta tem data");
    assert.ok(anTasks.every((t) => t.date && t.date < "2027-04-18"), "ANPD toda com data, antes da prova");

    assert.equal(s.scheduleDayBlocks(s.today()).length, 3);
    assert.equal(s.scheduleDayBlocks("2026-12-06").length, 0, "dia da prova sem blocos");
    const jan = s.scheduleDayBlocks("2027-01-12");
    assert.equal(jan.length, 3);
    assert.ok(jan.every((b) => b.track === "an" || b.track === "rv"), "depois da Transpetro, só ANPD");
    assert.ok(s.scheduleDayBlocks("2026-12-02").some((b) => /Simulado/.test(b.title)), "simulado na reta final");

    panel.querySelector('[data-cr-block$="|1"]').click();
    assert.deepEqual(Array.from(s.studiesState.schedule.done[s.today()]), [1]);
    assert.equal(panel.querySelector(".cr-block").classList.contains("done"), true);

    // Reagendar o tema novo de um bloco: dia seguinte, outro dia, ou adiar
    // ele e os seguintes da mesma prova.
    const skillIds = new Set(s.studiesState.subjects.filter((x) => ["Língua Inglesa", "Língua Portuguesa", "Discursiva"].includes(x.name)).map((x) => x.id));
    const day = s.studiesState.tasks.find((t) => t.planId === sched.tracks[0].planId && !skillIds.has(t.subject) && t.date > s.today() && new Date(t.date + "T12:00").getDay() !== 0);
    const viewTo = (task) => {
      panel.querySelector('[data-cr-day="0"]')?.click();
      for (let i = 0; i < 60 && !panel.querySelector(`[data-cr-resched="${task.id}|"]`); i++) panel.querySelector('[data-cr-day="1"]').click();
      panel.querySelector(`[data-cr-resched="${task.id}|"]`).click();
    };
    const viewed = day.date;
    viewTo(day);
    panel.querySelector(`[data-cr-move-to^="${day.id}|"]`).click();
    const nextDay = new Date(s.addDaysIso(viewed, 1) + "T12:00").getDay() ? s.addDaysIso(viewed, 1) : s.addDaysIso(viewed, 2);
    assert.equal(day.date, nextDay, "foi para o próximo dia de estudo");

    let target = s.addDaysIso(day.date, 2);
    if (!new Date(target + "T12:00").getDay()) target = s.addDaysIso(target, 1); // domingo só tem a revisão da semana
    viewTo(day);
    const input = panel.querySelector(`[data-cr-move-date="${day.id}|"]`);
    input.value = target;
    input.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    assert.equal(day.date, target, "foi para o dia escolhido");

    const later = s.studiesState.tasks.filter((t) => t.planId === day.planId && !skillIds.has(t.subject) && t.date && t.date >= day.date).map((t) => [t, t.date]);
    viewTo(day);
    panel.querySelector(`[data-cr-push="${day.id}|"]`).click();
    assert.ok(later.length > 1 && later.every(([t, d]) => t.date > d && new Date(t.date + "T12:00").getDay() !== 0), "este e os seguintes andaram, sem cair no domingo");
    panel.querySelector('[data-cr-day="0"]')?.click();

    panel.querySelector('[data-cr-view="week"]').click();
    assert.equal(panel.querySelectorAll(".cr-week tbody tr").length, 7);
    panel.querySelector('[data-cr-view="phases"]').click();
    assert.ok(panel.textContent.includes("Prova ANPD"));

    s.setStudiesTab("today");
    assert.ok(doc.querySelector("#studiesPanelToday .cr-today"), "cartão do cronograma em Hoje");

    await wait(50);
    assert.equal(cloud.get("users/A/ritmo_state/4").data.schedule.tracks.length, 2, "vai para a nuvem");

    // Tema atrasado volta para hoje em diante.
    const late = tpTasks.filter((t) => t.date).sort((a, b) => a.date.localeCompare(b.date))[0];
    late.date = s.addDaysIso(s.today(), -1);
    assert.ok(s.replanStudySchedule() > 0);
    assert.ok(late.date >= s.today());

    s.setStudiesTab("schedule");
    app.window.confirm = () => true;
    panel.querySelector("[data-cr-remove]").click();
    assert.equal(s.studiesState.schedule, null);
    assert.equal(s.studiesState.tasks.length, 0, "assuntos pendentes saem");
    assert.equal(s.studiesState.studyPlans.length, 0);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Cronograma · Editar: reorganizar matérias troca os dias e excluir uma prova deixa a outra com as 3 horas", async () => {
  const cloud = new Map();
  const app = await loadApp({ cloud, now: OLD_SCHEDULE_NOW });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("schedule");
    const panel = doc.querySelector("#studiesPanelSchedule");
    s.createStudySchedule(); // o cronograma antigo continua funcionando para quem já tem
    s.setStudiesTab("schedule");
    const sched = s.studiesState.schedule;
    const [tpTrack, anTrack] = s.scheduleTracks();

    panel.querySelector('[data-cr-view="edit"]').click();
    assert.equal(panel.querySelectorAll(".cr-edit-track").length, 2);
    const before = Array.from(s.scheduleSubjectOrder(tpTrack));
    assert.ok(before.length >= 2);
    const slots = Array.from(s.scheduleMovableTasks(tpTrack), (t) => t.date).sort();
    panel.querySelector(`[data-cr-move="${tpTrack.planId}|${before[1]}|-1"]`).click();
    const after = Array.from(s.scheduleSubjectOrder(tpTrack));
    assert.equal(after[0], before[1], "a segunda matéria passou para o começo");
    assert.deepEqual(Array.from(s.scheduleMovableTasks(tpTrack), (t) => t.date).sort(), slots, "mesmos dias, só a ordem muda");
    const first = s.scheduleMovableTasks(tpTrack)[0];
    assert.equal(first.subject, before[1]);

    // Exclui a Transpetro: os assuntos pendentes saem, a ANPD fica com tudo.
    const tpExam = tpTrack.examId;
    const doneTask = s.studiesState.tasks.find((t) => t.planId === tpTrack.planId);
    doneTask.done = true;
    app.window.confirm = () => true;
    panel.querySelector(`[data-cr-del-track="${tpTrack.planId}"]`).click();
    assert.equal(s.studiesState.schedule.tracks.length, 1);
    assert.ok(!s.studyLibState.exams.some((e) => e.id === tpExam), "a prova sai de Provas");
    assert.ok(s.studiesState.tasks.includes(doneTask), "concluído fica");
    assert.ok(!s.studiesState.tasks.some((t) => t.planId === tpTrack.planId && !t.done), "pendentes da Transpetro saem");
    const blocks = s.scheduleDayBlocks(s.addDaysIso(s.today(), 1));
    assert.ok(blocks.length === 3 && blocks.every((b) => b.track === "an" || b.track === "rv"), "3 horas de ANPD");
    assert.equal(s.schedulePhases()[0].key, "only");
    panel.querySelector('[data-cr-view="week"]').click();
    panel.querySelector('[data-cr-view="phases"]').click();

    // Recarrega da nuvem com uma prova só.
    await wait(50);
    assert.equal(cloud.get("users/A/ritmo_state/4").data.schedule.tracks.length, 1);
    assert.ok(s.normalizeStudySchedule(cloud.get("users/A/ritmo_state/4").data.schedule), "cronograma de uma prova é válido");

    // Excluir a última pela aba Provas desfaz o cronograma.
    s.deleteExam(anTrack.examId);
    assert.equal(s.studiesState.schedule, null);
    assert.equal(sched.tracks.length >= 0, true);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Cronograma no Hoje: os blocos do dia aparecem no Estudo de hoje e marcar lá conta no cronograma", async () => {
  const cloud = new Map();
  const app = await loadApp({ cloud, now: MIX_SCHEDULE_NOW });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("schedule");
    doc.querySelector("#studiesPanelSchedule [data-cr-create-mix]").click();
    const iso = s.today();
    const blocks = Array.from(s.scheduleDayBlocks(iso));
    assert.ok(blocks.length >= 3);

    doc.querySelector('.nav-item[data-view="today"]').click();
    const list = doc.querySelector("#taskList");
    const box = list.querySelector(".crt-routine");
    assert.ok(box, "Estudo de hoje mostra o cronograma do dia");
    assert.equal(box.querySelectorAll(".crt-block").length, blocks.length);

    // Assunto que está num bloco não aparece de novo como cartão.
    const covered = Array.from(s.scheduleTodayTaskIds());
    const cards = Array.from(list.querySelectorAll(".study-task .task-name"), (n) => n.textContent);
    covered.forEach((id) => assert.ok(!cards.includes(s.studiesState.tasks.find((t) => t.id === id).title), "sem cartão repetido"));

    // Atividade marcada no Hoje vale o bloco no cronograma.
    const n = blocks.findIndex((b) => b.stage) + 1;
    if (n > 0) {
      // Na Rotina a atividade é um pedaço (arrasta e ganha horário); o ✓ dele vale o bloco.
      list.querySelector(`.crt-routine [data-piece-check="i|${blocks[n - 1].taskId}|${blocks[n - 1].stage}|0"]`).click();
      assert.ok(Array.from(s.scheduleDoneOn(iso)).includes(n), "bloco feito no cronograma");
      assert.equal(list.querySelector(`[data-crt-block="${iso}|${n}"]`).getAttribute("aria-pressed"), "true");
    }
    // O ✓ de um bloco no Hoje é o mesmo do cronograma.
    const m = blocks.findIndex((b, i) => i + 1 !== n) + 1;
    list.querySelector(`[data-crt-block="${iso}|${m}"]`).click();
    assert.ok(Array.from(s.scheduleDoneOn(iso)).includes(m));
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("schedule");
    assert.equal(doc.querySelector(`#studiesPanelSchedule [data-cr-block="${iso}|${m}"]`).getAttribute("aria-pressed"), "true");
    // E aparece marcado no cartão da aba Hoje dos Estudos.
    s.setStudiesTab("today");
    assert.equal(doc.querySelector(`#studiesPanelToday [data-crt-block="${iso}|${m}"]`).getAttribute("aria-pressed"), "true");

    // Bloco sem etapa vai para um bloco da Rotina e ganha horário.
    doc.querySelector('.nav-item[data-view="today"]').click();
    const free = blocks.findIndex((b, i) => !b.stage && !b.movedTo && !Array.from(s.scheduleDoneOn(iso)).includes(i + 1)) + 1;
    if (free > 0) {
      const key = `b|${iso}|${free}`;
      const chip = list.querySelector(`.crt-routine [data-piece-move="${key}"]`);
      assert.ok(chip, "bloco do cronograma tem atalhos para os blocos do dia");
      const slot = chip.dataset.pieceTo;
      chip.click();
      assert.ok(list.querySelector(`.rt-block[data-block="${slot}"] [data-piece="${key}"]`), "bloco do cronograma entrou na Rotina");
      list.querySelector(`.rt-block [data-piece-when="${key}"]`).click();
      doc.querySelector("#pieceWhenTime").value = "07:30";
      doc.querySelector("#pieceWhenForm").dispatchEvent(new app.window.Event("submit", { bubbles: true, cancelable: true }));
      assert.equal(s.studiesState.schedule.place[iso][String(free)].time, "07:30");
      assert.ok(list.querySelector(`.rt-block [data-piece="${key}"] .sp-time`).textContent.includes("07:30"));
      // Concluir lá conta no cronograma.
      const was = Array.from(s.scheduleDoneOn(iso)).includes(free);
      list.querySelector(`.rt-block [data-piece-check="${key}"]`).click();
      assert.equal(Array.from(s.scheduleDoneOn(iso)).includes(free), !was);
    }
    // Atividade de etapa também vai para um bloco da Rotina.
    const st = blocks.findIndex((b) => b.stage) + 1;
    if (st > 0) {
      const b = blocks[st - 1];
      const t = s.studiesState.tasks.find((x) => x.id === b.taskId);
      const k = t.stages[b.stage].findIndex((i) => !i.slot && !i.done);
      const chip = list.querySelector(`.crt-routine [data-piece-move="i|${t.id}|${b.stage}|${k}"]`);
      if (chip) {
        chip.click();
        assert.equal(t.stages[b.stage][k].slot, chip.dataset.pieceTo);
        assert.ok(list.querySelector(".crt-routine .crt-placed"), "o cronograma mostra onde ficou");
      }
    }

    // "Revisões do dia" conta sozinho quando as revisões de hoje foram feitas.
    const rv = { kind: "review", taskId: "", title: "Revisões do dia" };
    s.studiesState.reviewTopics.push({ id: "rt1", title: "X", subject: "", reviews: [{ stage: "R1", dayOffset: 1, dueDate: iso, done: true, completedAt: new Date(iso + "T12:00").getTime() }] });
    assert.equal(s.scheduleBlockDone(rv, iso, 99), true);
    s.studiesState.reviewTopics[0].reviews.push({ stage: "R7", dayOffset: 7, dueDate: iso, done: false, completedAt: null });
    assert.equal(s.scheduleBlockDone(rv, iso, 99), false);
  } finally {
    app.close();
  }
});

test("Cronograma e revisões: o ✓ do bloco marca a etapa e, com as 3 etapas, o tema vai para as revisões", async () => {
  const app = await loadApp({ cloud: new Map(), now: MIX_SCHEDULE_NOW });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("schedule");
    doc.querySelector("#studiesPanelSchedule [data-cr-create-mix]").click();
    const [t0, t1] = Array.from(s.mixContentTasks());
    const stages = ["conhecimento", "solidificacao"]; // a fila não usa o resumo
    const dayOf = (t, k) => k === "conhecimento" ? t.date : t.stages[k][0].date;
    const blockOf = (t, k) => Array.from(s.scheduleDayBlocks(dayOf(t, k))).findIndex((b) => b.taskId === t.id && b.stage === k) + 1;

    // ✓ em cada bloco do tema: as atividades da etapa ficam feitas e, na última, entram as revisões.
    stages.forEach((k) => s.checkScheduleBlock(dayOf(t0, k), blockOf(t0, k)));
    stages.forEach((k) => assert.ok(t0.stages[k].every((i) => i.done), k + " feita pelo ✓"));
    assert.equal(t0.done, true);
    assert.ok(t0.reviewTopicId && s.studiesState.reviewTopics.some((r) => r.id === t0.reviewTopicId), "revisões criadas");
  } finally {
    app.close();
  }
});

test("Finanças em duas entradas: 5º dia útil, períodos e só na conta da Raquel", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const day = (d) => d.toISOString().slice(0, 10);
    // 5º dia útil: seg a sex, sem feriados nacionais.
    assert.equal(s.fifthBusinessDay("2026-10").getDate(), 7);
    assert.equal(s.fifthBusinessDay("2026-11").getDate(), 9); // 02/11 Finados
    assert.equal(s.fifthBusinessDay("2026-04").getDate(), 8); // 03/04 Sexta-feira Santa
    assert.equal(s.fifthBusinessDay("2026-09").getDate(), 8); // 07/09
    assert.equal(s.financeCycleKeyOf(new Date(2026, 10, 8)), "2026-10");
    assert.equal(s.financeCycleKeyOf(new Date(2026, 10, 9)), "2026-11");
    // Outra conta: nada muda.
    assert.equal(s.financeSplitOn(), false);
    assert.equal(s.financeDueDate("2026-10", 5).getMonth(), 9);
    s.currentView = "finance";
    s.renderFinanceSummary();
    assert.ok(app.document.querySelector("#finSplit").classList.contains("hidden"));
    await app.logout();

    await app.login("R", 300, "raquelsantos527@gmail.com");
    assert.equal(s.financeSplitOn(), true);
    assert.equal(day(s.financeDueDate("2026-10", 5)), day(new Date(2026, 10, 5)));
    assert.equal(s.autoEntrada("2026-10", 12), 1);
    assert.equal(s.autoEntrada("2026-10", 19), 1);
    assert.equal(s.autoEntrada("2026-10", 20), 2);
    assert.equal(s.autoEntrada("2026-10", 5), 2);
    const b = s.financeCycleBounds("2026-10");
    assert.equal(day(b.end2), day(new Date(2026, 10, 8)));

    const m = s.financeActiveMonth();
    m.income = 3200;
    m.income2 = 2400;
    m.fixed = [
      { id: "f1", name: "Aluguel", value: 1400, paid: true, dueDay: 12, entrada: 0 },
      { id: "f2", name: "Cartão", value: 900, paid: false, dueDay: 25, entrada: 0 },
      { id: "f3", name: "Luz", value: 180, paid: false, dueDay: 3, entrada: 0 },
      { id: "f4", name: "Celular", value: 60, paid: false, dueDay: 12, entrada: 2 }
    ];
    m.variable = [{ id: "v1", name: "Mercado", value: 1150, paid: true, entrada: 1 }];
    s.financeState.debts = [];
    const start1 = s.financeCycleBounds(m.key).start1;
    const t = s.financeSplitTotals(m, start1);
    assert.equal(t.active, 1);
    assert.equal(t.p1.remain, 650);
    // A sobra da 1ª não passa sozinha para a 2ª.
    assert.equal(t.p2.remain, 1260);
    assert.equal(t.p3.remain, 0);
    assert.equal(t.p1.daysLeft, 19 - start1.getDate() + 1);

    s.renderFinanceSummary();
    const split = app.document.querySelector("#finSplit");
    assert.ok(!split.classList.contains("hidden"));
    assert.equal(split.querySelectorAll(".fin-period").length, 3);
    assert.ok(!split.textContent.includes("passa para cá"));
    assert.match(app.document.querySelector("#finIncomeTotal").textContent, /5\.600,00/);

    // Gastos em três tabelas; arrastando a alça o gasto vai para outra.
    s.renderFinance();
    const rowsOf = (n) => Array.from(app.document.querySelectorAll(`#quinzenaRows${n} tr[data-id]`), (tr) => tr.dataset.id);
    assert.ok(app.document.querySelector("#finKindGrid").classList.contains("hidden"));
    assert.deepEqual(rowsOf(1), ["f1", "v1"]);
    assert.deepEqual(rowsOf(2), ["f2", "f3", "f4"]);
    assert.deepEqual(rowsOf(3), []);
    const handleOf = (n, id) => app.document.querySelector(`#quinzenaRows${n} tr[data-id="${id}"] .fin-drag-handle`);
    // Pelo teclado: Enter leva para a próxima coluna.
    handleOf(1, "f1").dispatchEvent(new app.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert.deepEqual(rowsOf(1), ["v1"]);
    assert.equal(m.fixed.find((e) => e.id === "f1").entrada, 2);
    // Arrastando: solta sobre a tabela da renda extra.
    const drag = (handle, zone) => {
      const original = app.document.elementFromPoint;
      app.document.elementFromPoint = () => zone;
      try {
        handle.dispatchEvent(new app.window.MouseEvent("pointerdown", { button: 0, clientX: 10, clientY: 300, bubbles: true }));
        handle.dispatchEvent(new app.window.MouseEvent("pointermove", { clientX: 20, clientY: 320, bubbles: true }));
        handle.dispatchEvent(new app.window.MouseEvent("pointerup", { clientX: 20, clientY: 320, bubbles: true }));
      } finally { app.document.elementFromPoint = original; }
    };
    drag(handleOf(2, "f1"), app.document.querySelector("#quinzenaRows3"));
    assert.deepEqual(rowsOf(3), ["f1"]);
    assert.equal(m.fixed.find((e) => e.id === "f1").entrada, 3);
    assert.ok(!app.document.querySelector(".fin-drag-ghost"), "a etiqueta do arrastar some");
    m.income3 = 500;
    const t3 = s.financeSplitTotals(m, start1);
    assert.equal(t3.p1.remain, 2050);
    assert.equal(t3.p3.remain, -900);
    s.renderFinanceSummary();
    assert.match(app.document.querySelector("#finIncomeTotal").textContent, /6\.100,00/);
    // Soltar fora das tabelas não muda nada.
    drag(handleOf(3, "f1"), app.document.body);
    assert.equal(m.fixed.find((e) => e.id === "f1").entrada, 3);
    drag(handleOf(3, "f1"), app.document.querySelector("#quinzenaRows1"));
    assert.deepEqual(rowsOf(1), ["f1", "v1"]);
    m.income3 = 0;
    app.document.querySelector('[data-q-add="2|variable"]').click();
    assert.equal(m.variable[m.variable.length - 1].entrada, 2);
    m.variable.pop();

    const pushes = s.buildFinancePushReminders(new Date(start1.getFullYear(), start1.getMonth(), start1.getDate(), 8));
    const second = pushes.find((p) => p.taskId === `fin-income-${m.key}-2`);
    assert.ok(second);
    assert.match(second.body, /1\.140,00/);
  } finally {
    app.close();
  }
});

test("datas no fuso local: previsão do tempo e toIsoDate não voltam um dia", async () => {
  const app = await loadApp();
  const tz = process.env.TZ;
  try {
    const s = app.state;
    // Brasil (a oeste de Greenwich): "2026-11-04" lido como UTC virava terça.
    process.env.TZ = "America/Sao_Paulo";
    s.renderWeather({ location: {}, current: {}, forecast: [{ date: "2026-11-03" }, { date: "2026-11-04" }] });
    const labels = Array.from(app.document.querySelectorAll("#weatherForecast .weather-day strong"), (el) => el.textContent);
    assert.deepEqual(labels, ["Hoje", "qua"]);
    // A leste de Greenwich, toISOString() dava o dia anterior.
    process.env.TZ = "Asia/Tokyo";
    assert.equal(s.toIsoDate(new Date(2026, 10, 3)), "2026-11-03");
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
    app.close();
  }
});

test("Revisões do dia: o bloco abre a janela para escolher o tema revisado e o desempenho", async () => {
  const app = await loadApp({ cloud: new Map(), now: MIX_SCHEDULE_NOW });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("schedule");
    doc.querySelector("#studiesPanelSchedule [data-cr-create-mix]").click();
    // Um tema do cronograma já nas revisões, com a R1 atrasada; outro avulso para hoje.
    const [t0] = Array.from(s.mixContentTasks());
    ["conhecimento", "solidificacao"].forEach((k) => t0.stages[k].forEach((i) => { i.done = true; }));
    s.onStudyStageItemChanged(t0);
    const topic = s.studiesState.reviewTopics.find((r) => r.id === t0.reviewTopicId);
    topic.reviews[0].dueDate = s.addDaysIso(s.today(), -2);
    s.studiesState.reviewTopics.push({ id: "avulso", subject: "Civil", title: "Posse", studyDate: s.today(), reviews: [
      { stage: "R1", dayOffset: 1, dueDate: s.today(), done: false, completedAt: null, score: "", notes: "" }
    ] });
    s.saveStudies();
    s.setStudiesTab("schedule");
    const panel = doc.querySelector("#studiesPanelSchedule");
    // Domingo não tem o bloco "Revisões do dia": vai para segunda.
    if (!panel.querySelector("[data-review-pick]")) panel.querySelector('[data-cr-day="1"]').click();
    panel.querySelector("[data-review-pick]").click();

    const backdrop = doc.querySelector("#completeReviewModalBackdrop");
    assert.ok(!backdrop.classList.contains("hidden"), "a janela abre");
    assert.ok(!doc.querySelector("#completeReviewPick").classList.contains("hidden"), "com a lista de temas");
    const options = Array.from(doc.querySelectorAll("#completeReviewTopicSelect option"), (o) => o.textContent);
    assert.ok(options[0].startsWith(t0.title) && options[0].includes("atrasada"), "atrasada primeiro");
    assert.ok(options[1].startsWith("Posse — R1"));
    assert.ok(doc.querySelector("#completeReviewTitle").textContent.startsWith(t0.title));

    // Escolher o tema e contar como foi: o acerto marca o "Como foi?".
    const select = doc.querySelector("#completeReviewTopicSelect");
    select.value = select.options[1].value;
    select.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    assert.equal(doc.querySelector("#completeReviewTitle").textContent, "Posse — R1");
    select.value = select.options[0].value;
    select.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    const type = (id, v) => { const el = doc.querySelector(id); el.value = v; el.dispatchEvent(new app.window.Event("input", { bubbles: true })); };
    type("#completeReviewQTotal", "10");
    type("#completeReviewQCorrect", "9");
    assert.equal(doc.querySelector("#completeReviewForm input[name='reviewGrade']:checked").value, "bem");
    type("#completeReviewQCorrect", "7");
    assert.equal(doc.querySelector("#completeReviewForm input[name='reviewGrade']:checked").value, "medio");
    doc.querySelector("#completeReviewForm").dispatchEvent(new app.window.Event("submit", { cancelable: true }));

    assert.ok(backdrop.classList.contains("hidden"));
    assert.equal(topic.reviews[0].done, true);
    assert.equal(topic.reviews[0].grade, "medio");
    assert.equal(topic.reviews[0].score, "7/10");
    assert.deepEqual(Array.from(t0.questions.slice(-1), (q) => [q.total, q.correct]), [[10, 7]], "conta no acerto do assunto");
    assert.equal(s.studiesState.reviewTopics.find((r) => r.id === "avulso").reviews[0].done, false, "o outro tema continua para fazer");

    // Abrir de novo: só sobra o outro tema para hoje.
    panel.querySelector("[data-review-pick]").click();
    assert.ok(doc.querySelector("#completeReviewTopicSelect option").textContent.startsWith("Posse — R1"));
  } finally {
    app.close();
  }
});

test("Revisão pelo acerto: abaixo de 60% a próxima vem antes, com 85% ou mais vai mais longe", async () => {
  const app = await loadApp();
  try {
    const s = app.state;
    const doc = app.document;
    const d = (n) => s.addDaysIso(s.today(), n);
    const topic = (id) => ({ id, subject: "Civil", title: "Tema " + id, studyDate: d(-1), reviews: [
      { stage: "R1", dayOffset: 1, dueDate: d(0), done: false, completedAt: null, score: "", notes: "" },
      { stage: "R7", dayOffset: 7, dueDate: d(6), done: false, completedAt: null, score: "", notes: "" },
      { stage: "R15", dayOffset: 15, dueDate: d(14), done: false, completedAt: null, score: "", notes: "" }
    ] });
    s.studiesState.reviewTopics = [topic("a"), topic("b"), topic("c")];
    const finish = (id, total, correct, grade) => {
      s.openCompleteReviewModal(id, 0);
      doc.querySelector("#completeReviewQTotal").value = String(total);
      doc.querySelector("#completeReviewQCorrect").value = String(correct);
      if (grade) doc.querySelector(`#completeReviewForm input[value='${grade}']`).checked = true;
      doc.querySelector("#completeReviewForm").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
      return s.studiesState.reviewTopics.find((t) => t.id === id).reviews.map((r) => r.dueDate);
    };
    // 40%: a R7 (6 dias depois da R1) vem em 3 dias; a R15 anda junto.
    assert.deepEqual(finish("a", 10, 4).slice(1), [d(3), d(11)]);
    // 90%: a R7 vai para 9 dias; a R15 anda junto.
    assert.deepEqual(finish("b", 10, 9, "bem").slice(1), [d(9), d(17)]);
    // 30% e "fui mal": "Refazer questões" em 2 dias e a R7 depois dele (3 dias), sem os +2 de antes.
    assert.deepEqual(finish("c", 10, 3, "mal").slice(1), [d(3), d(11)]);
    const redo = s.studiesState.tasks.find((t) => t.reviewTopicId === "c");
    assert.ok(redo && redo.date === d(2), "refazer questões em 2 dias");
  } finally {
    app.close();
  }
});

test("Revisões acumuladas do mesmo tema: aparecem uma vez só e são reprogramadas a partir de hoje", async () => {
  const app = await loadApp();
  try {
    const s = app.state;
    const doc = app.document;
    const d = (n) => s.addDaysIso(s.today(), n);
    const rev = (offset, due) => ({ stage: "R" + offset, dayOffset: offset, dueDate: due, done: false, completedAt: null, score: "", notes: "" });
    const topic = (id) => ({ id, subject: "Adm", title: "Tema " + id, studyDate: d(-70), reviews: [
      { ...rev(1, d(-69)), done: true, completedAt: new Date().toISOString() },
      rev(7, d(-63)), rev(15, d(-55)), rev(30, d(-40)), rev(60, d(-10))
    ] });
    s.studiesState.reviewTopics = [topic("a"), topic("b")];
    s.openReviewPicker();
    const options = Array.from(doc.querySelectorAll("#completeReviewTopicSelect option"), (o) => o.textContent);
    assert.equal(options.length, 2, "cada tema uma vez só");
    assert.ok(options[0].startsWith("Tema a — R7") && options[0].includes("mais 3 atrasadas"));
    const merge = doc.querySelector("#completeReviewMerge");
    assert.ok(!merge.classList.contains("hidden") && doc.querySelector("#completeReviewMergeInput").checked, "juntar já vem marcado");
    assert.ok(merge.textContent.includes("R15, R30, R60"));
    doc.querySelector("#completeReviewForm").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    const a = s.studiesState.reviewTopics[0].reviews;
    assert.deepEqual(a.map((r) => r.done), [true, true, false, false, false], "só a mais antiga fica feita");
    assert.deepEqual(a.slice(2).map((r) => r.dueDate), [d(8), d(23), d(53)], "as outras a partir de hoje, com o mesmo espaço");

    // Desmarcando, conclui só a revisão escolhida e o resto fica como estava.
    s.openCompleteReviewModal("b", 2);
    doc.querySelector("#completeReviewMergeInput").checked = false;
    doc.querySelector("#completeReviewForm").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    const b = s.studiesState.reviewTopics[1].reviews;
    assert.deepEqual(b.map((r) => r.done), [true, false, true, false, false]);
    assert.deepEqual([b[1].dueDate, b[3].dueDate, b[4].dueDate], [d(-63), d(-40), d(-10)]);

    // Tema com uma revisão só para fazer: sem a opção de juntar.
    s.openCompleteReviewModal("a", 2);
    assert.ok(merge.classList.contains("hidden"));
  } finally {
    app.close();
  }
});

test("Edital oficial: troca o simulado no cronograma sem perder o que foi feito", async () => {
  const app = await loadApp({ cloud: new Map(), now: MIX_SCHEDULE_NOW });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("schedule");
    const panel = doc.querySelector("#studiesPanelSchedule");
    panel.querySelector("[data-cr-create-mix]").click();
    const [agu, anpd] = Array.from(s.mixTracks());
    const sim = s.studiesState.editalHistory.find((h) => h.id === agu.editalId);
    const anpdTitles = s.mixTitleSet(anpd);
    const norm = (t) => s.normalizeSearchText(t);
    const tasks = () => s.studiesState.tasks;
    const taskOf = (title) => tasks().find((t) => norm(t.title) === norm(title));
    // Temas só da AGU, com assunto pendente.
    const only = sim.topics.filter((t) => !anpdTitles.has(norm(t.title)) && taskOf(t.title) && !s.scheduleIsSkill(t));
    const [renamed, same, gone, started] = only;
    const startedTask = taskOf(started.title);
    startedTask.stages.conhecimento[0].done = true;
    const renamedTask = taskOf(renamed.title);

    // O oficial: um tema com outro nome, um igual, um que sumiu, um começado que sumiu e um novo.
    const keep = sim.topics.filter((t) => t !== gone && t !== started && t !== renamed);
    const official = {
      id: "oficial-agu", banca: "Cebraspe", examName: "AGU 2027", short: "AGU", summary: "", analyzedAt: Date.now(),
      topics: [
        { ...renamed, title: renamed.title + " (atualizado)", added: false },
        ...keep.map((t) => ({ ...t, added: false })),
        { subject: "Direito Administrativo", title: "Lei de Introdução às Normas do Direito Brasileiro (LINDB)", priority: "alta", reason: "", added: false }
      ]
    };
    s.studiesState.editalHistory.unshift(official);
    s.saveStudies();

    // Pela tela: Editar › Edital oficial › escolher › prévia.
    panel.querySelector('[data-cr-view="edit"]').click();
    panel.querySelector(`[data-cr-swap="${agu.planId}"]`).click();
    const select = panel.querySelector("[data-cr-swap-select]");
    assert.ok(select, "lista os editais analisados");
    select.value = "oficial-agu";
    select.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    const preview = panel.querySelector(".cr-swap").textContent;
    assert.match(preview, /1\s+tema novo entra/);
    assert.ok(preview.includes("LINDB"));
    panel.querySelector("[data-cr-swap-apply]").click();

    assert.equal(s.studiesState.schedule.tracks.find((t) => t.planId === agu.planId).editalId, "oficial-agu");
    assert.equal(s.studyLibState.exams.find((e) => e.id === agu.examId).editalId, "oficial-agu");
    assert.ok(tasks().includes(renamedTask), "o tema com outro nome continua o mesmo assunto");
    assert.equal(official.topics[0].aka, renamed.title, "o oficial guarda o nome do assunto");
    assert.ok(s.mixTitleSet(s.studiesState.schedule.tracks.find((t) => t.planId === agu.planId)).has(norm(renamed.title)));
    assert.ok(taskOf(same.title), "tema igual fica");
    assert.ok(!taskOf(gone.title), "tema pendente que saiu do edital sai");
    assert.ok(tasks().includes(startedTask), "tema já começado fica");
    const lindb = taskOf("Lei de Introdução às Normas do Direito Brasileiro (LINDB)");
    assert.ok(lindb && lindb.planId === agu.planId && lindb.date >= s.today(), "tema novo entra na fila");
    // Salvo e lido de novo, o aka continua.
    const again = s.normalizeStudies(JSON.parse(JSON.stringify(s.studiesState)));
    assert.equal(again.editalHistory.find((h) => h.id === "oficial-agu").topics[0].aka, renamed.title);
  } finally {
    app.close();
  }
});

test("Hoje: tarefas atrasadas aparecem no topo e voltam para hoje num toque", async () => {
  const app = await loadApp({ cloud: new Map() });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    const d = (n) => s.addDaysIso(s.today(), n);
    s.tasks = [
      s.normalizeTask({ id: "a", title: "Pagar boleto", date: d(-2), bucket: "Hoje", done: false }),
      s.normalizeTask({ id: "b", title: "Ligar para o banco", date: d(-1), bucket: "Hoje", done: false }),
      s.normalizeTask({ id: "c", title: "Feita ontem", date: d(-1), bucket: "Feito!", done: true }),
      s.normalizeTask({ id: "h", title: "De hoje", date: d(0), bucket: "Hoje", done: false })
    ];
    s.save();
    doc.querySelector('.nav-item[data-view="today"]').click();
    const block = () => doc.querySelector("#taskList .overdue-block");
    assert.ok(block(), "grupo Atrasadas em Hoje");
    assert.deepEqual(Array.from(block().querySelectorAll(".task-name"), (n) => n.textContent), ["Pagar boleto", "Ligar para o banco"], "mais antiga primeiro, sem as feitas");
    block().querySelectorAll(".overdue-bring")[1].click();
    assert.equal(s.tasks.find((t) => t.id === "b").date, d(0));
    assert.deepEqual(Array.from(block().querySelectorAll(".task-name"), (n) => n.textContent), ["Pagar boleto"]);
    block().querySelector(".overdue-bring").click();
    assert.ok(!block(), "sem atrasadas, o grupo some");
    assert.equal(s.tasks.find((t) => t.id === "a").date, d(0));
  } finally {
    app.close();
  }
});

test("Cronograma equilibrado: a fila alterna AGU e ANPD e, ao refazer, o dia de hoje fica igual", async () => {
  const app = await loadApp({ cloud: new Map(), now: MIX_SCHEDULE_NOW });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="studies"]').click();
    s.setStudiesTab("schedule");
    doc.querySelector("#studiesPanelSchedule [data-cr-create-mix]").click();
    const sched = s.studiesState.schedule;
    assert.equal(sched.balance, 1);
    const [agu, anpd] = Array.from(s.mixTracks());
    const A = s.mixTitleSet(agu), N = s.mixTitleSet(anpd);
    const kind = (t) => { const k = s.normalizeSearchText(t.title); return A.has(k) && N.has(k) ? "ambas" : A.has(k) ? "AGU" : "ANPD"; };
    const queue = () => Array.from(s.mixContentTasks()).filter((t) => !t.done).sort((x, y) => x.date.localeCompare(y.date));
    const first20 = queue().slice(0, 20).map(kind);
    const only = (k) => first20.filter((x) => x === k).length;
    assert.ok(Math.abs(only("AGU") - only("ANPD")) <= 2, `equilibrado: ${only("AGU")} AGU, ${only("ANPD")} ANPD`);

    // Cronograma antigo (sem o equilíbrio): ao abrir, a fila é refeita só a partir de amanhã.
    const iso = s.today();
    const tomorrow = s.mixBaseDays(sched, s.addDaysIso(iso, 1))[0];
    // Como o cronograma antigo deixava: questões de um tema começado ontem, sem
    // lugar hoje, marcadas para amanhã.
    const started = queue().filter((t) => t.date > tomorrow)[0];
    started.date = s.addDaysIso(iso, -1);
    started.stages.conhecimento.forEach((i) => { i.done = true; });
    started.stages.solidificacao.forEach((i) => { i.date = tomorrow; });
    const todayIds = () => Array.from(s.scheduleDayBlocks(iso), (b) => b.taskId + b.stage + b.title).join(",");
    const before = todayIds();
    const todays = queue().filter((t) => t.date === iso).map((t) => t.id);
    // Volta à ordem antiga: só AGU na frente.
    queue().filter((t) => t.date > iso).sort((x, y) => (kind(x) === "ANPD") - (kind(y) === "ANPD"))
      .forEach((t, i) => { t.date = s.mixBaseDays(sched, s.addDaysIso(iso, 1))[i] || t.date; });
    delete sched.balance;
    s.setStudiesTab("schedule");
    assert.equal(sched.balance, 1);
    assert.deepEqual(queue().filter((t) => t.date === iso).map((t) => t.id), todays, "o tema de hoje não muda");
    assert.equal(todayIds(), before, "os blocos de hoje não mudam");
    assert.equal(started.stages.solidificacao[0].date, tomorrow, "o que estava para amanhã não vem para hoje");
    assert.equal(s.flowSync(), 0, "e acertar de novo hoje não muda nada");
    const next = queue().filter((t) => t.date > iso).slice(0, 10).map(kind);
    assert.ok(next.filter((k) => k === "ANPD").length >= 3, "a ANPD aparece logo nos próximos dias");
    assert.equal(s.normalizeStudySchedule(JSON.parse(JSON.stringify(sched))).balance, 1, "fica salvo");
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
    assert.match(doc.querySelector("#investSummary").textContent, /Falta guardar este mês/);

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

test("Finanças: cada investimento mostra banco e tipo, e o resumo diz quanto há em cada banco", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    app.document.querySelector('.nav-item[data-view="finance"]').click();
    const s = app.state;
    const doc = app.document;
    const inv = s.financeState.investments;
    Object.assign(inv.emergency, { saved: 3000, institution: "Nubank", modality: "Conta remunerada" });
    Object.assign(inv.challenge, { saved: 500, institution: "Itaú", modality: "CDB" });
    inv.reserves = [s.normalizeFinance({ months: [], investments: { reserves: [{ id: "v", name: "Viagem", saved: 1000, institution: "nubank" }] } }).investments.reserves[0]];
    s.renderInvestments();
    const card = (id) => doc.querySelector(`[data-inv-card="${id}"]`);
    assert.match(card("emergency").querySelector(".invest-where").textContent, /Nubank · Caixinha \/ conta que rende/, "nome antigo do tipo aparece com o nome novo");
    assert.match(card("challenge").textContent, /Itaú · CDB/);
    const summary = doc.querySelector("#investSummary").textContent;
    assert.match(summary, /Onde está:\s*Nubank R\$\s*4\.000,00 · Itaú R\$\s*500,00/);
    assert.doesNotMatch(summary, /aporte/i);

    // Sem banco: o cartão oferece informar, e os detalhes abrem com o tipo antigo selecionado.
    inv.challenge.institution = ""; inv.challenge.modality = "";
    s.renderInvestments();
    card("challenge").querySelector(".invest-where.missing").click();
    assert.ok(!doc.querySelector("#investmentDetailsBackdrop").classList.contains("hidden"));
    doc.querySelector("#investmentInstitutionInput").value = "Inter";
    doc.querySelector("#investmentModalityInput").value = "Tesouro Direto";
    doc.querySelector("#investmentDetailsForm").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    assert.equal(inv.challenge.institution, "Inter");
    assert.equal(inv.challenge.modality, "Tesouro Direto");
    assert.match(card("challenge").textContent, /Inter · Tesouro Direto/);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

// ---- Diagnóstico de nov/2026 ----
test("Hoje: com o filtro Prioridade, Atrasadas mostra só as de prioridade alta", async () => {
  const app = await loadApp({ cloud: new Map() });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    const d = (n) => s.addDaysIso(s.today(), n);
    s.tasks = [
      s.normalizeTask({ id: "a", title: "Comum atrasada", date: d(-2), done: false }),
      s.normalizeTask({ id: "b", title: "Urgente atrasada", date: d(-1), priority: "high", done: false }),
      s.normalizeTask({ id: "c", title: "Urgente sem hora", date: d(-3), priority: "high", done: false }),
      s.normalizeTask({ id: "e", title: "Urgente com hora", date: d(-3), time: "08:00", priority: "high", done: false })
    ];
    s.save();
    doc.querySelector('.nav-item[data-view="today"]').click();
    const names = () => Array.from(doc.querySelectorAll("#taskList .overdue-block .task-name"), (n) => n.textContent);
    assert.deepEqual(names(), ["Urgente com hora", "Urgente sem hora", "Comum atrasada", "Urgente atrasada"], "todas, a mais antiga primeiro e sem horário por último no dia");
    doc.querySelector('.filter[data-filter="high"]').click();
    assert.deepEqual(names(), ["Urgente com hora", "Urgente sem hora", "Urgente atrasada"], "só as de prioridade alta");
    doc.querySelector("#taskList .overdue-all").click();
    assert.equal(s.tasks.find((t) => t.id === "a").date, d(-2), "a comum, que não estava na lista, não muda de dia");
    assert.equal(s.tasks.find((t) => t.id === "b").date, d(0));
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Calendário: avançar e voltar o mês num dia 31 não pula nem repete mês", async () => {
  const app = await loadApp({ now: "2026-10-31T10:00" });
  try {
    await app.login("A");
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="calendar"]').click();
    const label = () => doc.querySelector("#calendarMonthLabel").textContent.toLowerCase();
    assert.match(label(), /outubro/);
    doc.querySelector("#calNextMonthBtn").click();
    assert.match(label(), /novembro/, "31/out + 1 mês é novembro (antes ia para dezembro)");
    doc.querySelector("#calPrevMonthBtn").click();
    doc.querySelector("#calPrevMonthBtn").click();
    assert.match(label(), /setembro/, "31/out − 1 mês é setembro (antes ficava em outubro)");
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Finanças: mês excluído num aparelho não volta por causa do outro", async () => {
  const cloud = new Map();
  const path = "users/A/ritmo_state/2";
  // No formato em que o app grava (já normalizado), como um mês criado pela tela.
  const month = (key, label) => ({ key, label, income: 10, income2: 0, fixed: [{ id: "x-" + key, name: "Teste", value: 50, paid: false, dueDay: 0, seriesId: "", entrada: 0 }], variable: [], goals: [], checklist: [], description: "" });
  const keys = (list) => Array.from(list, (m) => m.key).sort();
  const a = await loadApp({ cloud });
  let b, c;
  try {
    await a.login("A");
    await wait(400);
    a.state.financeState.months.push(month("2027-05", "Maio de 2027"), month("2027-06", "Junho de 2027"));
    a.state.saveFinance();
    await wait(300);
    const current = a.state.currentMonthKey();
    assert.deepEqual(keys(cloud.get(path).data.months), [current, "2027-05", "2027-06"].sort());

    // B fica aberto; C abre, sincroniza e fecha (guarda os dados no aparelho).
    b = await loadApp({ cloud });
    await b.login("A");
    c = await loadApp({ cloud });
    await c.login("A");
    await wait(300);
    assert.equal(c.state.financeState.months.length, 3);
    const storage = c.storageSnapshot();
    c.close();
    c = null;

    // A exclui um mês.
    a.window.confirm = () => true;
    a.document.querySelector('.nav-item[data-view="finance"]').click();
    await wait(100);
    Array.from(a.document.querySelectorAll(".month-chip")).find((chip) => /maio/i.test(chip.textContent)).querySelector(".month-chip-del").click();
    await wait(300);
    assert.deepEqual(keys(cloud.get(path).data.months), [current, "2027-06"].sort(), "saiu da nuvem");

    // B recebe o aviso em tempo real e depois volta ao foco (o que regrava as finanças).
    b.fb._notify(path);
    await wait(300);
    assert.deepEqual(keys(b.state.financeState.months), [current, "2027-06"].sort(), "saiu do outro aparelho também");
    b.window.dispatchEvent(new b.window.Event("focus"));
    await wait(300);
    assert.deepEqual(keys(cloud.get(path).data.months), [current, "2027-06"].sort(), "e não voltou para a nuvem");

    // Mês que só existe em B (ainda não subiu) continua lá quando chega uma versão da nuvem.
    b.state.financeState.months.push(month("2027-09", "Setembro de 2027"));
    b.fb._silentSet(path, { data: { ...cloud.get(path).data, budgets: { Mercado: 500 } }, updated_at: "x" });
    b.fb._notify(path);
    await wait(300);
    assert.ok(keys(b.state.financeState.months).includes("2027-09"), "mês novo deste aparelho não se perde");

    // C abre de novo com os dados antigos guardados: o mês excluído não reaparece.
    c = await loadApp({ cloud, storage });
    assert.ok(keys(c.state.financeState.months).includes("2027-05"), "C ainda tinha o mês guardado");
    await c.login("A");
    await wait(400);
    assert.ok(!keys(c.state.financeState.months).includes("2027-05"), "sumiu de C ao sincronizar");
    c.window.dispatchEvent(new c.window.Event("focus"));
    await wait(300);
    assert.ok(!keys(cloud.get(path).data.months).includes("2027-05"), "e C não devolveu o mês à nuvem");
    assert.deepEqual([...a.errors, ...b.errors, ...c.errors], []);
  } finally {
    a.close();
    if (b) b.close();
    if (c) c.close();
  }
});

test("Finanças: nome de gasto com apóstrofo aparece inteiro no campo", async () => {
  const app = await loadApp({ cloud: new Map() });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    const m = s.financeState.months[0];
    m.fixed.push({ id: "f1", name: "Sam's Club", value: 80, paid: false, dueDay: 0, seriesId: "", entrada: 0 });
    m.variable.push({ id: "v1", name: "Pão d'água <b>", value: 12, paid: false, category: "", seriesId: "", entrada: 0 });
    s.saveFinance();
    doc.querySelector('.nav-item[data-view="finance"]').click();
    const names = Array.from(doc.querySelectorAll("#financeSection .fin-name-input"), (i) => i.value).sort();
    assert.deepEqual(names, ["Pão d'água <b>", "Sam's Club"]);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Modal de tarefa: salvar uma tarefa que foi excluída em outro aparelho não dá erro", async () => {
  const app = await loadApp({ cloud: new Map() });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    s.tasks = [s.normalizeTask({ id: "t1", title: "Vai sumir", date: s.today(), done: false })];
    s.save();
    doc.querySelector('.nav-item[data-view="today"]').click();
    s.openTaskModal(s.tasks[0]);
    s.tasks = []; // chegou da nuvem sem a tarefa
    doc.querySelector("#taskName").value = "Vai sumir (editada)";
    doc.querySelector("#taskForm").dispatchEvent(new app.window.Event("submit", { cancelable: true }));
    assert.deepEqual(app.errors, []);
    assert.deepEqual(titles(s.tasks), ["Vai sumir (editada)"], "o que foi salvo não se perde");
    assert.ok(doc.querySelector("#modalBackdrop").classList.contains("hidden"), "a janela fecha");
  } finally {
    app.close();
  }
});
