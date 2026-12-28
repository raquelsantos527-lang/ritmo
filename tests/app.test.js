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
    assert.ok(views.length >= 7, "menu tem as telas principais");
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
    s.estSaveMaterial({ title: "Direito Penal", url: "", subjectId: "", note: "" });
    s.listsAddItem("mercado", "Café");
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
    assert.ok(s.estState.materials.some((m) => m.title === "Direito Penal"), "estudos");
    assert.ok(s.listsState.items.some((i) => i.name === "Café"), "listas");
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

test("Finanças: todos os meses ficam abertos para consultar e editar; mês novo não trava o anterior", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    app.document.querySelector('.nav-item[data-view="finance"]').click();
    await wait(50);
    const s = app.state;
    const current = s.financeState.months[0];
    s.financeState.months.push({ ...structuredClone(current), key: "2000-01", label: "Janeiro 2000", fixed: [], variable: [] });
    s.financeActiveMonthIndex = s.financeState.months.findIndex((m) => m.key === "2000-01");
    s.renderFinance();
    assert.equal(s.isMonthEditable(s.financeActiveMonth()), true);
    assert.match(app.document.querySelector("#financeMonthSubtitle").textContent, /Mês anterior · dá para consultar e editar/);
    assert.equal(app.document.querySelector("[data-fin-unlock]"), null);
    // A lista mostra todos os meses, inclusive o atual.
    const months = Array.from(app.document.querySelectorAll("#archiveList .archive-month"), (el) => el.textContent);
    assert.equal(months.length, s.financeState.months.length);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Finanças: contas fixas cadastradas entram no mês, prestadores com PIX e WhatsApp, e gasto rápido", async () => {
  const cloud = new Map();
  const app = await loadApp({ cloud });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="finance"]').click();
    await wait(50);
    // Gasto rápido: valor, descrição e categoria num toque.
    const quick = doc.querySelector("#finQuick");
    quick.elements.value.value = "42,50";
    quick.elements.name.value = "Feira";
    quick.querySelector('input[name="category"][value="Mercado"]').checked = true;
    quick.requestSubmit();
    const v = s.financeActiveMonth().variable.find((e) => e.name === "Feira");
    assert.ok(v && v.value === 42.5 && v.category === "Mercado");

    // Aba de contas e prestadores.
    doc.querySelector('[data-fin-tab="payees"]').click();
    assert.equal(doc.querySelector("#financeSection").dataset.finTab, "payees");
    s.financeState.payees = [
      { id: "luz", kind: "conta", name: "Conta de luz", value: 180, dueDay: 10, pix: "" },
      { id: "net", kind: "conta", name: "Internet", value: 120, dueDay: 15, active: false },
      { id: "maria", kind: "prestador", name: "Maria", service: "faxina", phone: "(35) 99999-0000", pix: "maria@pix" }
    ];
    s.saveFinance();
    s.renderFinance();
    const panel = doc.querySelector("#finPayees");
    assert.match(panel.textContent, /Conta de luz/);
    assert.ok(panel.querySelector('a[href="https://wa.me/5535999990000"]'), "atalho do WhatsApp com DDI");
    panel.querySelector("[data-payee-addall]").click();
    const fixed = s.financeActiveMonth().fixed;
    assert.ok(fixed.some((e) => e.payeeId === "luz" && e.dueDay === 10 && e.value === 180));
    assert.ok(!fixed.some((e) => e.payeeId === "net"), "conta pausada não entra sozinha");
    // Mês novo já começa com as contas ativas.
    s.financeState.months.forEach(() => {});
    const before = s.financeState.months.length;
    doc.querySelector("#newMonthBtn").click();
    assert.equal(s.financeState.months.length, before + 1);
    assert.ok(s.financeActiveMonth().fixed.some((e) => e.payeeId === "luz"));
    // Pagamento de prestador vira gasto variável.
    doc.querySelector('[data-fin-tab="payees"]').click();
    doc.querySelector('[data-payee-pay="maria"]').click();
    const form = doc.querySelector("#anpdDialogForm");
    form.elements.value.value = "150";
    form.requestSubmit();
    assert.ok(s.financeActiveMonth().variable.some((e) => e.name === "Maria · faxina" && e.value === 150));
    // Sobrevive à normalização (vai para a nuvem do mesmo jeito).
    const again = s.normalizeFinance(JSON.parse(JSON.stringify(s.financeState)));
    assert.equal(again.payees.length, 3);
    assert.ok(again.months.some((m) => m.fixed.some((e) => e.payeeId === "luz")));
    assert.deepEqual(app.errors, []);
    // Outro aparelho recebe o cadastro pela nuvem (e ele não some ao chegar).
    await wait(150);
    const other = await loadApp({ cloud });
    try {
      await other.login("A");
      await wait(150);
      assert.deepEqual(other.state.financeState.payees.map((p) => p.id).sort(), ["luz", "maria", "net"]);
    } finally { other.close(); }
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
    ["novo-gasto", (app) => app.state.currentView === "finance" && app.state.financeTab === "now" && app.document.activeElement === app.document.querySelector("#finQuick input[name='value']")],
    ["compras", (app) => app.state.currentView === "lists" && app.state.listsTab === "mercado"],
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

test("Baixar meus dados: um arquivo com todas as seções, inclusive as arquivadas (Saúde, Treinos e Estudos antigos)", async () => {
  const oldStudies = { data: { tasks: [{ id: "s1", title: "Assunto antigo", stages: {} }], reviewTopics: [], anpd: { plan: {} } } };
  const cloud = new Map([
    ["users/A/ritmo_state/3", { data: { foods: [{ id: "f1", name: "Arroz" }] } }],
    ["users/A/ritmo_state/4", structuredClone(oldStudies)],
    ["users/A/ritmo_state/6", { data: { jurisprudence: [{ id: "j1", reference: "Tema 1" }], exams: [] } }],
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
    assert.equal(file.sections["4"].data.tasks[0].title, "Assunto antigo", "Estudos antigos vêm da nuvem");
    assert.equal(file.sections["6"].data.jurisprudence[0].reference, "Tema 1");
    for (const id of ["2", "11"]) assert.ok(file.sections[id], "seção " + id);
    // O app não lê nem grava mais os Estudos antigos: o documento fica intacto.
    app.state.save();
    await wait(100);
    assert.deepEqual(cloud.get("users/A/ritmo_state/4"), oldStudies);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Listas: mercado, consumo e resolver; marcar, trazer de volta, lembrete e virar tarefa", async () => {
  const cloud = new Map([["users/A/ritmo_state/5", { data: { products: [{ id: "p1", name: "Sérum antigo" }], perfumes: [] } }]]);
  const app = await loadApp({ cloud });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="lists"]').click();
    assert.equal(s.currentView, "lists");
    const form = doc.querySelector("#listsAddForm");
    form.elements.name.value = "Café";
    form.requestSubmit();
    s.listsAddItem("mercado", "café"); // mesmo nome não duplica
    s.listsAddItem("consumo", "Lâmpada da sala");
    s.listsAddItem("resolver", "Renovar a CNH", { remindOn: s.today(), remindAt: "10:00" });
    assert.equal(s.listsState.items.filter((i) => i.list === "mercado").length, 1);
    assert.equal(doc.querySelector("#listsCount").textContent, "3");

    // Comprou: vai para Comprados e não volta sozinho; ↺ traz de volta.
    const cafe = s.listsState.items.find((i) => i.name === "Café");
    s.listsToggle(cafe.id, true);
    s.renderLists();
    assert.match(doc.querySelector(".ls-done").textContent, /Café/);
    s.listsAddItem("mercado", "Café");
    assert.equal(s.listsState.items.filter((i) => i.name === "Café").length, 1, "volta o mesmo item, sem duplicar");
    assert.equal(s.listsState.items.find((i) => i.name === "Café").done, false);

    // Lembrete: aparece em Seu dia e vira lembrete push.
    const due = s.listsRemindersDue(s.today());
    assert.deepEqual(Array.from(due, (i) => i.name), ["Renovar a CNH"]);
    assert.ok(s.yourDayItems().some((i) => i.kind === "list" && i.text.includes("Renovar a CNH")));
    const future = s.listsAddItem("consumo", "Presente da mãe", { remindOn: "2099-01-01" });
    assert.ok(s.buildListsPushReminders(new Date()).some((r) => r.taskId === "lists-" + future.id));

    // Levar para o Hoje: vira tarefa e sai da lista.
    const cnh = s.listsState.items.find((i) => i.name === "Renovar a CNH");
    const task = s.listsToTask(cnh.id, s.today());
    assert.equal(task.title, "Renovar a CNH");
    assert.equal(task.date, s.today());
    assert.ok(!s.listsState.items.some((i) => i.id === cnh.id));
    assert.ok(s.tasks.some((t) => t.id === task.id));

    // Grava no documento 11; a Beleza (5) fica intacta na nuvem e nos backups.
    await wait(100);
    assert.ok(cloud.get("users/A/ritmo_state/11").data.items.length >= 3);
    assert.deepEqual(cloud.get("users/A/ritmo_state/5").data.products[0].name, "Sérum antigo");
    assert.ok(s.SYNCED_DOC_IDS.includes(11) && !s.SYNCED_DOC_IDS.includes(5));
    assert.ok(s.BACKUP_SECTIONS.some((x) => x.id === 5) && s.BACKUP_SECTIONS.some((x) => x.id === 11));
    assert.equal(doc.querySelector('.nav-item[data-view="beauty"]'), null);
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

test("Hoje em blocos: arrastar muda a ordem das tarefas e leva a tarefa para outro bloco", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const blocks = s.routineBlocksFor(s.today());
    const last = blocks[blocks.length - 1].id;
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

    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Próximos dias: cada dia com os blocos da rotina, quanto está cheio e arrastar para um dia", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const now = new Date();
    const iso = (offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12).toISOString().slice(0, 10);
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
    assert.equal(doc.querySelectorAll(".wp-day-bar").length, 7, "cada dia tem a barra de quanto está cheio");
    assert.ok(doc.querySelector("#focusCard").classList.contains("hidden"), "o quadro da semana sobe: sem o cartão do Ritmo do dia");

    const day = (offset) => doc.querySelector(`[data-wp-day="${iso(offset)}"]`);
    const zone = (offset, slot) => doc.querySelector(`[data-wp-zone="${iso(offset)}|${slot}"]`);
    assert.match(zone(1, "livre").textContent, /Mercado/);
    // A repetida aparece em todos os dias, no bloco da manhã, numa linha (sem arrastar).
    for (let i = 1; i <= 7; i++) assert.match(zone(i, "manha").querySelector(".wp-reps").textContent, /06:00 Tomar vitamina/);
    // Sem a bandeja "Para planejar": sem dia, atrasadas e de hoje ficam fora do quadro.
    assert.equal(doc.querySelector(".wp-tray"), null);
    const wpText = doc.querySelector(".wp").textContent;
    for (const t of ["Só hoje", "Levar o carro", "Pagar boleto"]) assert.ok(!wpText.includes(t), t);
    assert.match(day(1).querySelector(".wp-load").textContent, /leve/);
    assert.match(day(1).querySelector(".wp-load").textContent, /^2 · leve/);
    assert.ok(zone(1, "noite") ? zone(1, "noite").classList.contains("is-empty") : true, "bloco vazio fica numa linha");

    // Arrastar para a noite de depois de amanhã: grava data e bloco.
    const noite = s.routineBlocksFor(iso(3)).some((b) => b.id === "noite") ? "noite" : "manha";
    s.planTaskTo("x", `${iso(3)}|${noite}`);
    const x = s.tasks.find((t) => t.id === "x");
    assert.equal(x.date, iso(3));
    assert.equal(s.resolveTaskSlot(x, iso(3)), noite);
    assert.match(zone(3, noite).textContent, /Levar o carro/);

    // Concluir pelo check do plano.
    doc.querySelector('[data-wp-check="x"]').click();
    assert.equal(s.tasks.find((t) => t.id === "x").done, true);
    assert.ok(!zone(3, noite).textContent.includes("Levar o carro"));

    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Bloco da tarefa: automático pelo horário; sem bloco fixo de Trabalho; blocos ajustáveis", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const tue = "2026-09-29", sat = "2026-10-03";
    const slot = (raw, iso) => s.resolveTaskSlot(s.normalizeTask({ title: "x", ...raw }), iso);
    assert.deepEqual(Array.from(s.routineBlocksFor(tue), (b) => b.id), ["manha", "tarde", "noite"]);
    assert.ok(!Array.from(s.routineBlocksFor(tue), (b) => b.name).includes("Trabalho"));
    assert.equal(slot({ time: "05:00" }, tue), "manha");
    assert.equal(slot({ time: "10:00" }, tue), "tarde");
    assert.equal(slot({ time: "18:30" }, tue), "noite");
    assert.equal(slot({ time: "23:30" }, tue), "livre", "fora dos blocos");
    assert.equal(slot({ bucket: "Trabalho" }, tue), "livre", "a lista Trabalho não manda mais em nada");
    assert.equal(slot({ slot: "trabalho" }, tue), "tarde", "o antigo Trabalho vira o bloco do meio");
    assert.equal(slot({ time: "15:00" }, sat), "tarde");
    assert.equal(slot({ slot: "noite", time: "10:00" }, tue), "noite", "a escolha vale mais que o horário");
    assert.equal(slot({ slot: "livre" }, tue), "livre");
    assert.deepEqual(Array.from(s.routineBlocksFor(sat), (b) => b.id), ["manha", "tarde", "noite"]);
    assert.ok(s.routineBlocksFor(sat).every((b) => b.untimed));

    // Ajustar blocos: nome e horário mudam a tela e a sugestão.
    s.userPreferences.routineBlocks = { tarde: { name: "Tarde de trabalho", start: "12:00", end: "17:00" }, manha: { end: "12:00" } };
    const blocks = s.routineBlocksFor(tue);
    assert.equal(blocks[1].name, "Tarde de trabalho");
    assert.equal(blocks[1].short, "Tarde");
    assert.equal(slot({ time: "11:00" }, tue), "manha");
    assert.equal(slot({ time: "17:30" }, tue), "livre");
    s.userPreferences.routineBlocks = { noite: { start: "22:00", end: "20:00" } };
    assert.equal(s.routineBlocksFor(tue)[2].start, "18:00", "horário invertido volta ao padrão");
    s.userPreferences.routineBlocks = {};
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
    assert.equal(doc.querySelector('input[name="taskSlot"]:checked').value, "tarde");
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

const isoOffset = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString().slice(0, 10);
};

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

test("Fechar o dia: lista as tarefas pendentes de hoje e manda para amanhã, outro dia ou sem data", async () => {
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
      s.normalizeTask({ id: "e", title: "Semana que vem", date: isoOffset(5) }),
      s.normalizeTask({ id: "f", title: "Responder e-mail", date: t0 })
    ];
    s.save();
    doc.querySelector('.nav-item[data-view="today"]').click();
    const btn = doc.querySelector("#closeDayBtn");
    assert.ok(!btn.classList.contains("hidden"));
    assert.match(btn.textContent, /4 pendentes/);
    btn.click();
    const rows = () => Array.from(doc.querySelectorAll("#closeDayList [data-cd-item]"));
    assert.deepEqual(rows().map((r) => r.dataset.cdItem.split(":")[0]).sort(), ["task", "task", "task", "task"]);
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
    // O resto vai todo para amanhã.
    assert.equal(rows().length, 1);
    doc.querySelector("#closeDayBackdrop [data-cd-all]").click();
    assert.equal(s.tasks.find((t) => t.id === "f").date, t1);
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

test("Busca geral: acha tarefas, estudos (pelas fontes), gastos e Listas, abre o item e não lê as senhas", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    s.tasks = [s.normalizeTask({ id: "a", title: "Renovar passaporte", date: isoOffset(3), bucket: "Casa" })];
    s.save();
    s.financeActiveMonth().variable.push({ id: "g1", name: "Passagem de ônibus", value: 5, paid: false, category: "" });
    s.saveFinance();
    s.listsAddItem("consumo", "Passadeira do corredor");

    doc.dispatchEvent(new app.window.KeyboardEvent("keydown", { key: "/", bubbles: true }));
    const backdrop = doc.querySelector("#globalSearchBackdrop");
    assert.ok(backdrop && !backdrop.classList.contains("hidden"), "atalho / abre a busca");
    const input = doc.querySelector("#globalSearchInput");
    input.value = "pass";
    input.dispatchEvent(new app.window.Event("input", { bubbles: true }));
    const groups = Array.from(doc.querySelectorAll(".gs-group h3"), (h) => h.textContent.replace(/\s*\d+$/, "").trim());
    assert.deepEqual(groups, ["Tarefas", "Finanças", "Listas"]);

    input.value = "anonimizados";
    input.dispatchEvent(new app.window.Event("input", { bubbles: true }));
    assert.match(doc.querySelector("#globalSearchResults").textContent, /Aspectos gerais da LGPD/);
    doc.querySelector("#globalSearchResults [data-gs]").click();
    assert.ok(backdrop.classList.contains("hidden"));
    assert.equal(s.currentView, "studies");
    assert.equal(s.studiesTab, "edital", "abre o assunto no edital");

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

    // O mês começa no dia em que a receita entrou (anotado no mês); sem anotação, 5º dia útil.
    const nov = s.financeState.months.find((x) => x.key === "2026-11") || (s.financeState.months.push({ key: "2026-11", label: "Novembro 2026", income: 0, income2: 0, fixed: [], variable: [], goals: [], checklist: [], description: "" }), s.financeState.months.find((x) => x.key === "2026-11"));
    nov.incomeDate = "2026-11-04";
    assert.equal(day(s.financeCycleBounds("2026-10").end2), day(new Date(2026, 10, 3)), "outubro termina na véspera da receita de novembro");
    assert.equal(s.financeCycleKeyOf(new Date(2026, 10, 4)), "2026-11");
    assert.equal(s.financeCycleKeyOf(new Date(2026, 10, 3)), "2026-10");
    nov.incomeDate = "2026-10-30"; // receita adiantada, ainda em outubro
    assert.equal(s.financeCycleKeyOf(new Date(2026, 9, 30)), "2026-11");
    assert.equal(s.normalizeFinance({ months: [{ key: "2026-11", incomeDate: "2026-08-01" }] }).months[0].incomeDate, undefined, "data longe do mês é ignorada");
    delete nov.incomeDate;

    // A 2ª entrada pode cair em outro dia além do 20 (income2Date).
    const oct = s.financeState.months.find((x) => x.key === "2026-10") || (s.financeState.months.push({ key: "2026-10", label: "Outubro 2026", income: 0, income2: 0, fixed: [], variable: [], goals: [], checklist: [], description: "" }), s.financeState.months.find((x) => x.key === "2026-10"));
    oct.income2Date = "2026-10-22";
    assert.equal(day(s.financeCycleBounds("2026-10").start2), day(new Date(2026, 9, 22)));
    assert.equal(day(s.financeCycleBounds("2026-10").end1), day(new Date(2026, 9, 21)), "a 1ª vai até a véspera da 2ª");
    assert.equal(s.autoEntrada("2026-10", 21), 1, "conta do dia 21 fica na 1ª quando a 2ª cai no 22");
    oct.income2Date = "2026-10-02"; // antes da 1ª entrada: ignorada, volta ao dia 20
    assert.equal(day(s.financeCycleBounds("2026-10").start2), day(new Date(2026, 9, 20)));
    oct.income2Date = "2026-11-03"; // começo do mês seguinte, antes da 1ª de novembro
    assert.equal(day(s.financeCycleBounds("2026-10").start2), day(new Date(2026, 10, 3)), "2ª pode cair no começo do mês seguinte");
    assert.equal(s.normalizeFinance({ months: [{ key: "2026-10", income2Date: "2026-12-03" }] }).months[0].income2Date, undefined, "2ª entrada longe do mês é ignorada");
    assert.equal(s.normalizeFinance({ months: [{ key: "2026-10", income2Date: "2026-10-18" }] }).months[0].income2Date, "2026-10-18");
    delete oct.income2Date;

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

test("todas as telas e abas de Estudos abrem sem erro (depois da saída dos Estudos antigos)", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const doc = app.document;
    for (const view of ["today", "week", "calendar", "finance", "studies", "lists", "vault"]) {
      doc.querySelector(`.nav-item[data-view="${view}"]`).click();
      await wait(20);
    }
    doc.querySelector('.nav-item[data-view="studies"]').click();
    const tabs = Array.from(doc.querySelectorAll("#studiesTabs [data-studies-tab]"), (b) => b.dataset.studiesTab);
    assert.deepEqual(tabs, ["dia", "plano", "edital", "erros", "radar", "bib"]);
    for (const tab of tabs) {
      doc.querySelector(`#studiesTabs [data-studies-tab="${tab}"]`).click();
      assert.ok(doc.querySelector(`#studiesTabs [data-studies-tab="${tab}"]`).classList.contains("active"));
      assert.ok(!doc.querySelector("#estPanel").classList.contains("hidden"));
      assert.ok(doc.querySelector("#estPanel").innerHTML.length > 0, "aba " + tab + " desenhada");
    }
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Finanças · Agora: mostra o mês inteiro, sem separar por entrada", async () => {
  // 23/12/2026: dezembro já está na 2ª entrada, mas a Agora mostra o mês todo.
  const app = await loadApp({ now: "2026-12-23T10:00" });
  try {
    await app.login("R", 300, "raquelsantos527@gmail.com");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="finance"]').click();
    await wait(50);
    assert.equal(s.financeTab, "now", "Finanças abre na aba Agora");
    assert.equal(doc.querySelector("#financeSection").dataset.finTab, "now");
    const m = s.financeCurrentMonth();
    assert.equal(m.key, "2026-12");
    m.income = 3000;
    m.income2 = 2000;
    m.fixed = [
      { id: "a", name: "Aluguel", value: 1200, paid: true, dueDay: 10, entrada: 1 },
      { id: "c", name: "Cartão", value: 900, paid: false, dueDay: 26, entrada: 2 },
      { id: "n", name: "Internet", value: 100, paid: true, dueDay: 28, entrada: 2 }
    ];
    m.variable = [{ id: "v", name: "Mercado", value: 800, paid: true, entrada: 1 }];
    s.financeState.debts = [];
    s.saveFinance();
    s.renderFinance();
    const now = doc.querySelector("#finNow");
    const main = now.querySelector('[data-now="main"]').textContent;
    // Mês inteiro: 5000 − 3000 = 2000, do 5º dia útil (07/12) até 07/01.
    assert.match(main, /Dezembro de 2026 · 07\/12 a 07\/01/);
    assert.match(main, /Ainda pode gastar\s*R\$\s*2\.000,00/);
    assert.match(main, /Entrou R\$\s*5\.000,00/);
    assert.doesNotMatch(now.textContent, /ª entrada/, "a Agora não fala de entradas");
    assert.equal(now.querySelectorAll("[data-now-paid]").length, 3, "todas as contas do mês");
    assert.match(now.querySelector('[data-now="next"]').textContent, /Próximo mês: Janeiro a partir de 08\/01/);
    now.querySelector('[data-now-paid="c"]').click();
    assert.equal(m.fixed.find((e) => e.id === "c").paid, true);

    // Gasto rápido entra no mês de agora.
    const quick = doc.querySelector("#finNow #finQuick");
    quick.elements.value.value = "35";
    quick.elements.name.value = "Padaria";
    quick.requestSubmit();
    assert.ok(m.variable.some((e) => e.name === "Padaria"));
    assert.match(now.querySelector('[data-now="main"]').textContent, /Ainda pode gastar\s*R\$\s*1\.965,00/);

    // Sem nada anotado como entrada, pede o valor do mês.
    m.income = 0;
    m.income2 = 0;
    s.renderFinance();
    const form = now.querySelector("form[data-now-income]");
    assert.ok(form);
    assert.equal(form.elements.income.value, "", "sem chute: o espaço vem vazio");
    assert.equal(form.elements.income2.value, "");
    form.elements.income.value = "1800";
    form.elements.income2.value = "3690";
    form.requestSubmit();
    assert.equal(m.income, 1800);
    assert.equal(m.income2, 3690);
    assert.equal(s.financeNowPeriod(m).income, 5490);
    // As outras abas escondem a Agora e mostram os blocos delas.
    doc.querySelector('[data-fin-tab="save"]').click();
    assert.equal(doc.querySelector("#financeSection").dataset.finTab, "save");
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Finanças (duas entradas): começa em janeiro/2027 e os meses anteriores saem", async () => {
  const cloud = new Map();
  const path = "users/R/ritmo_state/2";
  const old = (key, extra = {}) => ({ key, label: "", income: 100, income2: 0, fixed: [{ id: "f" + key, name: "Conta", value: 10, paid: false, dueDay: 0, seriesId: "", entrada: 0 }], variable: [], goals: [], checklist: [], description: "", ...extra });
  cloud.set(path, { data: { months: [old("2026-11"), old("2026-12"), old("2027-01", { income: 3690, incomeDate: "2027-01-20", income2: 1800, variable: [{ id: "cel", name: "Celular", value: 95, paid: false, category: "", seriesId: "", entrada: 2 }] })] } });
  let app = await loadApp({ now: "2026-12-28T10:00", cloud });
  try {
    await app.login("R", 400, "raquelsantos527@gmail.com");
    const s = app.state;
    app.document.querySelector('.nav-item[data-view="finance"]').click();
    await wait(300);
    assert.equal(s.financeMonthKeyNow(), "2027-01");
    assert.deepEqual(Array.from(s.financeState.months, (m) => m.key).sort(), ["2027-01", "2027-02"], "novembro e dezembro saíram");
    // Janeiro: só o adiantamento (3.690 em 20/01), sem 2ª entrada. Os 1.800 são o
    // pagamento de janeiro e caem no 5º dia útil de fevereiro (05/02).
    const jan = s.financeState.months.find((m) => m.key === "2027-01");
    const feb = s.financeState.months.find((m) => m.key === "2027-02");
    assert.equal(jan.income2, 0);
    assert.equal(feb.income, 1800);
    assert.equal(jan.variable[0].entrada, 1, "o que estava na 2ª de janeiro passa para a 1ª");
    const bj = s.financeCycleBounds("2027-01");
    assert.equal(s.toIsoDate(bj.start1), "2027-01-20");
    assert.equal(s.toIsoDate(bj.end1), "2027-02-04", "a 1ª de janeiro vai até a véspera do pagamento");
    assert.equal(s.toIsoDate(s.financeCycleBounds("2027-02").start1), "2027-02-05");
    assert.equal(s.toIsoDate(s.financeCycleBounds("2027-02").start2), "2027-02-20");
    assert.ok(!s.buildFinancePushReminders(new Date()).some((r) => r.taskId === "fin-income-2027-01-2"), "sem aviso da 2ª em janeiro");
    s.financeTab = "plan";
    s.renderFinance();
    const split = app.document.querySelector("#finSplit").textContent;
    assert.match(split, /2ª entrada · não tem neste mês/);
    assert.match(split, /1ª entrada · qua 20\/01/);
    assert.match(split, /Caiu em/);
    s.financeTab = "now";
    s.renderFinance();
    // Roda uma vez só.
    s.ensureCurrentMonth();
    assert.equal(feb.income, 1800);
    assert.equal(s.financeState.startKey, "2027-01");
    const now = app.document.querySelector("#finNow");
    const main = now.querySelector('[data-now="main"]').textContent;
    assert.match(main, /Janeiro de 2027 · 01\/01 a 04\/02/, "o primeiro mês começa no dia 1");
    assert.match(main, /começa em 01\/01/);
    assert.match(main, /Ainda pode gastar\s*R\$\s*3\.585,00/);
    // Gasto de hoje (28/12) vai para janeiro.
    assert.equal(s.financeMonthKeyOfIso("2026-12-28"), "2027-01");
    await wait(300);
    assert.deepEqual(cloud.get(path).data.months.map((m) => m.key).sort(), ["2027-01", "2027-02"], "a nuvem também perde novembro e dezembro");
    assert.equal(cloud.get(path).data.startKey, "2027-01");
    // Um aparelho antigo que mande dezembro de volta não o recria.
    s.applyFinanceRemote({ months: [old("2026-12"), old("2027-01")] }, { merged: true });
    assert.deepEqual(Array.from(s.financeState.months, (m) => m.key), ["2027-01"]);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
  // Antes de 28/12 (datas antigas) nada muda.
  app = await loadApp({ now: "2026-12-20T10:00" });
  try {
    await app.login("R", 300, "raquelsantos527@gmail.com");
    app.state.ensureCurrentMonth();
    assert.equal(app.state.financeMonthKeyNow(), "2026-12");
  } finally {
    app.close();
  }
});

test("Finanças · Desafio dos depósitos: marcar, desmarcar com confirmação, totais e sincronizar", async () => {
  const cloud = new Map();
  const path = "users/A/ritmo_state/2";
  const a = await loadApp({ cloud, now: "2026-12-28T10:00" });
  let b;
  try {
    await a.login("A");
    await wait(400);
    const s = a.state;
    const doc = a.document;
    doc.querySelector('.nav-item[data-view="finance"]').click();
    await wait(50);
    doc.querySelector('[data-fin-tab="save"]').click();
    const box = doc.querySelector("#finChallenges");
    assert.equal(box.dataset.finPanel, "save", "fica na aba Guardar");
    // Sem desafio: botão para começar.
    box.querySelector("[data-challenge-start]").click();
    const c = s.findChallenge("deposito5000");
    assert.ok(c);
    assert.equal(c.meta, 5000);
    assert.equal(c.faixas.reduce((n, f) => n + f.valor * f.quantidade, 0), 5000, "as faixas somam a meta");
    assert.equal(box.querySelectorAll(".challenge-square").length, 75);
    assert.equal(box.querySelectorAll(".challenge-band").length, 8);

    // Marcar: registra a data de hoje.
    box.querySelector('[data-square="200-1"]').click();
    box.querySelector('[data-square="10-1"]').click();
    assert.deepEqual(Array.from(c.depositos, (d) => [d.id, d.valor, d.data]), [["200-1", 200, "2026-12-28"], ["10-1", 10, "2026-12-28"]]);
    let st = s.challengeStats(c);
    assert.equal(st.guardado, 210);
    assert.equal(st.falta, 4790);
    assert.equal(st.feitos, 2);
    assert.match(box.querySelector(".challenge-stats").textContent, /Guardado\s*R\$\s*210,00[\s\S]*Falta\s*R\$\s*4\.790,00[\s\S]*2 de 75/);
    assert.equal(box.querySelector('[data-square="200-1"]').getAttribute("aria-pressed"), "true");
    // Histórico: o mais recente primeiro.
    assert.match(box.querySelector(".challenge-history li").textContent, /28\/12\/2026\s*R\$ 10/);

    // Desmarcar pede confirmação: "não" mantém, "sim" tira.
    let asked = "";
    a.window.confirm = (msg) => { asked = msg; return false; };
    box.querySelector('[data-square="200-1"]').click();
    assert.match(asked, /Desmarcar o depósito de R\$ 200 feito em 28\/12\/2026\?/);
    assert.equal(c.depositos.length, 2);
    a.window.confirm = () => true;
    box.querySelector('[data-square="200-1"]').click();
    assert.deepEqual(Array.from(c.depositos, (d) => d.id), ["10-1"]);
    await wait(300);

    // Vai para a nuvem no documento de Finanças, com as faixas nos dados.
    const cloudChallenge = cloud.get(path).data.challenges[0];
    assert.equal(cloudChallenge.id, "deposito5000");
    assert.equal(cloudChallenge.faixas.length, 8);
    assert.deepEqual(cloudChallenge.depositos.map((d) => d.id), ["10-1"]);

    // Outro aparelho recebe e marca outro; os dois se juntam.
    b = await loadApp({ cloud, now: "2026-12-28T10:00" });
    await b.login("A");
    await wait(400);
    assert.deepEqual(Array.from(b.state.findChallenge("deposito5000").depositos, (d) => d.id), ["10-1"]);
    b.state.toggleChallengeSquare("deposito5000", "50-3");
    await wait(400);
    a.fb._notify(path);
    await wait(300);
    assert.deepEqual(Array.from(s.findChallenge("deposito5000").depositos, (d) => d.id).sort(), ["10-1", "50-3"]);

    // Dados estranhos são limpos: quadradinho que não existe e repetido saem.
    const clean = s.normalizeChallenges([{ id: "x", meta: 0, faixas: [{ valor: 5, quantidade: 2 }, { valor: 5, quantidade: 1 }, { valor: -1, quantidade: 3 }],
      depositos: [{ id: "5-1", data: "2026-12-01" }, { id: "5-1" }, { id: "5-9" }, { id: "7-1" }] }]).map((x) => JSON.parse(JSON.stringify(x)))[0];
    assert.deepEqual(clean.faixas, [{ valor: 5, quantidade: 3 }]);
    assert.equal(clean.meta, 15, "sem meta, vale a soma das faixas");
    assert.deepEqual(clean.depositos, [{ id: "5-1", valor: 5, data: "2026-12-01" }]);
    assert.deepEqual(a.errors, []);
    assert.deepEqual(b.errors, []);
  } finally {
    a.close();
    if (b) b.close();
  }
});

test("conta dona do app: reconhecida sem o e-mail aparecer no código público", async () => {
  const code = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "public", "app.js"), "utf8");
  assert.doesNotMatch(code, /[\w.+-]+@(gmail|hotmail|outlook|yahoo|icloud)\.\w+/i);
  const app = await loadApp();
  try {
    await app.login("A", 400, "RaquelSantos527@gmail.com");
    assert.equal(app.state.financeSplitOn(), true);
    assert.equal(app.document.body.dataset.role, "admin");
    await app.login("B", 400, "outra@teste.local");
    assert.equal(app.state.financeSplitOn(), false);
    assert.equal(app.document.body.dataset.role, "user");
  } finally { app.close(); }
});

test("Finanças: excluir o mês atual faz Finanças começar no mês seguinte, sem recriar o excluído", async () => {
  const cloud = new Map();
  const path = "users/A/ritmo_state/2";
  const keys = (list) => Array.from(list, (m) => m.key).sort();
  const a = await loadApp({ cloud });
  let b;
  try {
    await a.login("A");
    await wait(400);
    const current = a.state.currentMonthKey();
    const next = a.state.addMonthsToKey(current, 1);
    const cur = a.state.financeState.months.find((m) => m.key === current);
    cur.income = 1000;
    cur.variable.push({ id: "v1", name: "Mercado", value: 80, paid: false, category: "", seriesId: "", entrada: 0 });
    a.state.saveFinance();
    await wait(300);

    let asked = "";
    a.window.confirm = (msg) => { asked = msg; return true; };
    a.document.querySelector('.nav-item[data-view="finance"]').click();
    await wait(100);
    Array.from(a.document.querySelectorAll(".month-chip-del")).find((del) => del.title === "Excluir " + cur.label).click();
    await wait(300);
    assert.match(asked, /começar em/, "o aviso diz que Finanças passa a começar no mês seguinte");
    assert.equal(a.state.financeMonthKeyNow(), next);
    assert.deepEqual(keys(a.state.financeState.months), [next], "o atual saiu e o seguinte entrou");
    a.state.ensureCurrentMonth();
    a.state.renderFinance();
    assert.ok(!a.state.financeState.months.some((m) => m.key === current), "o excluído não volta");
    assert.equal(a.state.financeMonthKeyOfIso(a.state.toIsoDate(new Date())), next, "gasto de hoje vai para o mês seguinte");
    assert.equal(cloud.get(path).data.startKey, next, "o começo vai para a nuvem");

    // Outro aparelho recebe o começo e também não recria o mês excluído.
    b = await loadApp({ cloud });
    await b.login("A");
    await wait(400);
    assert.equal(b.state.financeMonthKeyNow(), next);
    assert.ok(!b.state.financeState.months.some((m) => m.key === current));
  } finally {
    a.close();
    if (b) b.close();
  }
});
