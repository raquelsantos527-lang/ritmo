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
    s.studiesState.tasks.push({ id: "t-pen", title: "Assunto guardado", subject: "mat-penal", anpdSubject: "t1.m1.s1", stages: {}, questions: [], recalls: [] });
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

const isoOffset = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString().slice(0, 10);
};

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
    // Formato real da função do servidor (com hora): antes todos viravam "dom".
    s.renderWeather({ location: {}, current: {}, forecast: ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20"].map((d) => ({ date: d + "T12:00:00" })) });
    const real = Array.from(app.document.querySelectorAll("#weatherForecast .weather-day strong"), (el) => el.textContent);
    assert.deepEqual(real, ["Hoje", "ter", "qua", "qui", "sex"]);
    // A leste de Greenwich, toISOString() dava o dia anterior.
    process.env.TZ = "Asia/Tokyo";
    assert.equal(s.toIsoDate(new Date(2026, 10, 3)), "2026-11-03");
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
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

test("Estudos: desmarcar um assunto concluído volta para fazer e tira das revisões", async () => {
  const app = await loadApp({ now: "2026-11-18T09:00" });
  try {
    await app.login("A");
    const s = app.state;
    const now = s.today();
    s.studiesState.tasks.push({ id: "t-hj", title: "Atos administrativos", subject: "", date: now, done: false, createdAt: 1, planId: "", reviewTopicId: "",
      stages: { conhecimento: [{ text: "Ler", done: true }], reconhecimento: [], solidificacao: [] } });
    const task = s.studiesState.tasks.find((t) => t.id === "t-hj");
    s.onStudyTaskCheck(task);
    assert.equal(task.done, true);
    assert.ok(task.reviewTopicId, "foi para as revisões");
    s.onStudyTaskCheck(task);
    assert.equal(task.done, false);
    assert.equal(task.reviewTopicId, "");
    assert.equal(s.studiesState.reviewTopics.length, 0, "saiu das revisões");
    assert.ok(task.stages.conhecimento.some((i) => !i.done), "tem item para fazer de novo");
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});
