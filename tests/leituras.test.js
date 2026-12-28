// Testes da parte de Leituras (documento 13 na nuvem).
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, wait } = require("./helpers/load-app");

const NOW = "2026-12-27T09:00";

test("Leituras: quero ler → lendo → lido, ritmo, previsão, sequência, meta e trechos", async () => {
  const app = await loadApp({ now: NOW });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="reading"]').click();
    assert.equal(s.currentView, "reading");
    assert.equal(doc.querySelector("#pageTitle").textContent, "Leituras");

    // Adiciona pela tela na aba Quero ler; o mesmo livro não duplica.
    doc.querySelector('[data-rd-tab="quero"]').click();
    const form = doc.querySelector("#readingAddForm");
    form.elements.title.value = "Torto Arado";
    form.elements.author.value = "Itamar Vieira Junior";
    form.elements.pages.value = "264";
    form.requestSubmit();
    s.readingAdd({ title: "torto arado", author: "Itamar Vieira Junior" });
    assert.equal(s.readingState.books.length, 1);
    const book = s.readingState.books[0];
    assert.equal(book.status, "quero");
    assert.equal(book.pages, 264);
    assert.match(doc.querySelector("#readingSection").textContent, /Torto Arado/);

    // Começa a ler e anota três dias seguidos.
    doc.querySelector(`[data-rd-start="${book.id}"]`).click();
    assert.equal(s.readingTab, "lendo");
    assert.equal(s.readingState.books[0].status, "lendo");
    assert.equal(doc.querySelector("#readingCount").textContent, "1");
    s.readingSetPage(book.id, 30, "2026-12-25");
    s.readingSetPage(book.id, 50, "2026-12-26");
    s.readingSetPage(book.id, 66, "2026-12-27");
    s.readingSetPage(book.id, 80, "2026-12-27"); // mesmo dia: atualiza, não duplica
    const b = s.readingState.books[0];
    assert.equal(b.page, 80);
    assert.equal(b.log.length, 3);
    assert.equal(s.readingPagesBetween("2026-12-01", "2026-12-31"), 80);
    assert.equal(s.readingStreak("2026-12-27"), 3);
    assert.equal(s.readingStreak("2026-12-28"), 3, "hoje sem leitura ainda não quebra a sequência");
    assert.equal(s.readingStreak("2026-12-29"), 0);

    // Começou em 27/12 (dia em que tocou em Começar): 80 págs no próprio dia.
    const est = s.readingEstimate(b, "2026-12-27");
    assert.ok(est && est.pace > 0, "tem ritmo");
    assert.ok(est.date > "2026-12-27");

    // Pela tela: anotar a página no formulário do livro.
    s.renderReading();
    const progress = doc.querySelector(`[data-rd-progress="${book.id}"]`);
    progress.elements.page.value = "120";
    progress.requestSubmit();
    assert.equal(s.readingState.books[0].page, 120);
    assert.match(doc.querySelector(".rd-progress-line").textContent, /p\. 120 de 264/);

    // Trecho guardado aparece e é encontrado pela busca geral.
    s.readingAddQuote(book.id, "Sobre a terra há de viver sempre o mais forte.", "12");
    s.renderReading();
    assert.match(doc.querySelector(".rd-quotes").textContent, /1 trecho guardado/);
    const groups = s.globalSearchResults("viver sempre");
    assert.ok(groups.some((g) => g.label === "Leituras" && g.items.some((i) => i.title.startsWith("❝"))));
    assert.ok(s.globalSearchResults("itamar").some((g) => g.label === "Leituras"));

    // Meta do ano e terminar com nota.
    s.readingSetGoal("2026", 12);
    s.readingFinish(book.id, { date: "2026-12-27", rating: 5, review: "Lindo." });
    const done = s.readingState.books[0];
    assert.equal(done.status, "lido");
    assert.equal(done.page, 264);
    assert.equal(done.rating, 5);
    const stats = s.readingYearStats("2026");
    assert.equal(stats.done, 1);
    assert.equal(stats.goal, 12);
    assert.equal(stats.pages, 264);
    assert.equal(doc.querySelector("#readingCount").textContent, "0");
    s.render();
    doc.querySelector('[data-rd-tab="lido"]').click();
    assert.match(doc.querySelector("#readingSection").textContent, /1 livro lido de 12/);
    assert.match(doc.querySelector(".rd-stars").textContent, /★★★★★/);

    // Deixado de lado e retomado.
    const other = s.readingAdd({ title: "Grande Sertão: Veredas", pages: 600, status: "lendo" });
    s.readingSetPage(other.id, 40);
    s.readingStop(other.id);
    s.render();
    assert.ok(doc.querySelector('[data-rd-tab="abandonado"]'), "aba aparece quando há livro deixado de lado");
    s.readingStart(other.id);
    assert.equal(s.readingState.books.find((x) => x.id === other.id).status, "lendo");

    // Grava no documento 13, entra no backup, na exportação e no estado da sincronização.
    await wait(100);
    const cloudDoc = app.cloud.get("users/A/ritmo_state/13");
    assert.ok(cloudDoc && cloudDoc.data.books.length === 2);
    assert.equal(cloudDoc.data.goals["2026"], 12);
    assert.ok(s.SYNCED_DOC_IDS.includes(13));
    assert.ok(s.BACKUP_SECTIONS.some((x) => x.id === 13 && x.label === "Leituras"));
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Leituras: continuam lá ao abrir de novo e não passam para outra conta", async () => {
  const cloud = new Map();
  const first = await loadApp({ cloud, now: NOW });
  let storage;
  try {
    await first.login("A");
    first.state.readingAdd({ title: "Os Sertões", status: "quero" });
    await wait(100);
    storage = first.storageSnapshot();
  } finally {
    first.close();
  }
  const again = await loadApp({ cloud, storage, now: NOW });
  try {
    assert.equal(again.state.readingState.books[0].title, "Os Sertões", "lido do aparelho antes do login");
    await again.login("A");
    assert.equal(again.state.readingState.books.length, 1);
    await again.logout();
    await again.login("B");
    assert.equal(again.state.readingState.books.length, 0, "a conta B não vê os livros da A");
    assert.deepEqual(again.errors, []);
  } finally {
    again.close();
  }
});

test("Leituras: anotação num aparelho e trecho no outro se juntam", async () => {
  const app = await loadApp({ now: NOW });
  try {
    await app.login("A");
    const book = app.state.readingAdd({ title: "Memórias Póstumas de Brás Cubas", pages: 200, status: "lendo" });
    await wait(150);
    // O celular guarda um trecho, mas o aviso ainda não chegou a este aparelho...
    const path = "users/A/ritmo_state/13";
    const fromPhone = structuredClone(app.cloud.get(path));
    fromPhone.data.books[0].quotes.push({ id: "q-cel", text: "Ao verme que primeiro roeu as frias carnes do meu cadáver…", page: "1", createdAt: 1 });
    app.fb._silentSet(path, fromPhone);
    // ...e o computador anota a página logo em seguida.
    app.state.readingSetPage(book.id, 45);
    await wait(300);
    for (const got of [app.cloud.get(path).data.books[0], app.state.readingState.books[0]]) {
      assert.equal(got.page, 45, "a página anotada não se perde");
      assert.equal(got.quotes.length, 1, "o trecho do celular não se perde");
    }
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Leituras: dados estranhos da nuvem são limpos sem quebrar", async () => {
  const app = await loadApp({ now: NOW });
  try {
    const s = app.state;
    const n = s.normalizeReading({
      goals: { "2027": "10", xx: 3, "2028": -1 },
      books: [
        { title: "Kindle", unit: "pct", pages: 999, page: 140, log: [{ date: "2026-12-01", page: 30 }, { date: "2026-12-01", page: 40 }, { date: "ruim", page: 3 }] },
        { title: "", author: "sem título some" },
        { title: "Livro", status: "inventado", page: 50, pages: 20, quotes: [{ text: "" }, { text: "fica" }] }
      ]
    });
    assert.deepEqual({ ...n.goals }, { "2027": 10 });
    assert.equal(n.books.length, 2);
    assert.equal(n.books[0].pages, 100);
    assert.equal(n.books[0].page, 100);
    assert.equal(n.books[0].log.length, 1);
    assert.equal(n.books[0].log[0].page, 40);
    assert.equal(n.books[1].status, "quero");
    assert.equal(n.books[1].page, 20);
    assert.equal(n.books[1].quotes.length, 1);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});

test("Leituras: a partir de 28/12/2026 o resumo e a meta já são de 2027", async () => {
  const app = await loadApp({ now: "2026-12-28T09:00" });
  try {
    await app.login("A");
    const s = app.state;
    const doc = app.document;
    doc.querySelector('.nav-item[data-view="reading"]').click();
    // Livro terminado em 2026 continua em 2026, fora da meta de 2027.
    const old = s.readingAdd({ title: "Torto Arado", pages: 264, status: "lendo" });
    s.readingFinish(old.id, { date: "2026-12-20" });
    s.render();
    const goalBtn = doc.querySelector("[data-rd-goal]");
    assert.equal(goalBtn.dataset.rdGoal, "2027");
    assert.match(doc.querySelector(".rd-summary").textContent, /2027: 0 livros lidos/);
    s.readingSetGoal("2027", 20);
    s.render();
    assert.match(doc.querySelector(".rd-summary").textContent, /2027: 0 livros lidos de 20/);
    assert.equal(s.readingYearStats("2026").done, 1);
    assert.deepEqual(app.errors, []);
  } finally {
    app.close();
  }
});
