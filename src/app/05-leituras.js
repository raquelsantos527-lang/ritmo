/* ============================= LEITURAS ============================= */
// Controle de leituras: livros que estou lendo, os que quero ler, os lidos e os
// que deixei de lado. Em cada livro em andamento a pessoa anota até onde leu;
// cada anotação fica num registro por dia (`log`), e dele saem o ritmo
// (páginas por dia), a previsão de quando o livro acaba, a sequência de dias
// lendo e as páginas lidas no mês e no ano. Há meta de livros por ano e um
// espaço para guardar trechos marcantes.
//
// Um documento só no Firestore (READING_ROW_ID), sincronizado como as Listas e
// incluído no backup diário. O registro do dia usa a data como id, então o mesmo
// dia anotado em dois aparelhos se junta em vez de duplicar.
const READING_STORAGE_KEY = "ritmo-leituras-v1";
const READING_ROW_ID = 13;
const READING_STATUSES = [
  { id: "lendo", name: "Lendo", icon: "📖", empty: "Nenhum livro em andamento. Comece um da lista Quero ler ou adicione aqui." },
  { id: "quero", name: "Quero ler", icon: "🔖", empty: "A lista de próximas leituras está vazia." },
  { id: "lido", name: "Lidos", icon: "✓", empty: "Nenhum livro terminado ainda." },
  { id: "abandonado", name: "Deixados de lado", icon: "⏸", empty: "Nenhum livro deixado de lado." }
];
const READING_FORMATS = [["fisico", "Livro físico"], ["ebook", "E-book / Kindle"], ["audio", "Audiolivro"]];
const READING_UNITS = [["pag", "Páginas"], ["pct", "Porcentagem (%)"]];
let readingTab = "lendo";

function readingEmpty() {
  return { version: 1, goals: {}, books: [] };
}
function normalizeReading(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const int = (v, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0; };
  const statuses = READING_STATUSES.map((s) => s.id);
  const formats = READING_FORMATS.map((f) => f[0]);
  const goals = {};
  if (r.goals && typeof r.goals === "object" && !Array.isArray(r.goals)) {
    Object.entries(r.goals).forEach(([year, n]) => { if (/^\d{4}$/.test(year) && int(n, 999)) goals[year] = int(n, 999); });
  }
  const books = (Array.isArray(r.books) ? r.books : []).map((b) => {
    const unit = b && b.unit === "pct" ? "pct" : "pag";
    const pages = unit === "pct" ? 100 : int(b && b.pages, 20000);
    const cap = (n) => (pages ? Math.min(n, pages) : n);
    // Um registro por dia (o último valor anotado no dia vale).
    const byDay = new Map();
    (Array.isArray(b && b.log) ? b.log : []).forEach((e) => {
      const date = iso(e && e.date);
      if (date) byDay.set(date, { id: date, date, page: cap(int(e.page, 20000)) });
    });
    return {
      id: str(b && b.id, 80) || makeId(),
      title: str(b && b.title, 200).trim(),
      author: str(b && b.author, 160).trim(),
      genre: str(b && b.genre, 60).trim(),
      format: formats.includes(b && b.format) ? b.format : "fisico",
      unit,
      pages,
      page: cap(int(b && b.page, 20000)),
      startPage: cap(int(b && b.startPage, 20000)),
      status: statuses.includes(b && b.status) ? b.status : "quero",
      startedOn: iso(b && b.startedOn),
      finishedOn: iso(b && b.finishedOn),
      stoppedOn: iso(b && b.stoppedOn),
      rating: Math.min(5, int(b && b.rating, 5)),
      review: str(b && b.review, 3000).trim(),
      note: str(b && b.note, 1000).trim(),
      log: [...byDay.values()].sort((x, y) => x.date.localeCompare(y.date)),
      quotes: (Array.isArray(b && b.quotes) ? b.quotes : []).map((q) => ({
        id: str(q && q.id, 80) || makeId(),
        text: str(q && q.text, 2000).trim(),
        page: str(q && q.page, 20).trim(),
        createdAt: Number(q && q.createdAt) || Date.now()
      })).filter((q) => q.text),
      createdAt: Number(b && b.createdAt) || Date.now()
    };
  }).filter((b) => b.title);
  return { version: 1, goals, books };
}

let readingState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(READING_STORAGE_KEY) || "null");
    if (stored) return normalizeReading(stored);
  } catch {}
  return readingEmpty();
})();

function saveReading() {
  readingState = normalizeReading(readingState);
  try { localStorage.setItem(READING_STORAGE_KEY, JSON.stringify(readingState)); }
  catch (e) { console.warn("localStorage das leituras cheio:", e); }
  syncReadingToCloud();
  updateReadingNavCount();
}
function syncReadingToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!readingHydrated) return deferCloudWrite(READING_ROW_ID);
  fsSet(READING_ROW_ID, readingState).catch((error) => console.warn("Leituras sync error:", error));
}
function applyReadingRemote(data) {
  readingHydrated = true;
  if (!data) return;
  if (isTypingNow()) { retryRemoteApplyLater("reading", () => applyReadingRemote(data)); return; }
  readingState = normalizeReading(data);
  try { localStorage.setItem(READING_STORAGE_KEY, JSON.stringify(readingState)); } catch {}
  if (typeof render === "function") { try { render(); } catch {} }
}
function listenToReading() {
  if (!fsDb) return;
  return fsWatch(READING_ROW_ID, (data) => {
    if (data) applyReadingRemote(data);
    else readingHydrated = true;
  });
}

// ---- Regras ----
const readingDaysBetween = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000);
function readingBook(id) {
  return readingState.books.find((b) => b.id === id) || null;
}
function readingBooks(status) {
  const list = readingState.books.filter((b) => b.status === status);
  if (status === "lido") return list.sort((a, b) => (b.finishedOn || "").localeCompare(a.finishedOn || "") || b.createdAt - a.createdAt);
  if (status === "abandonado") return list.sort((a, b) => (b.stoppedOn || "").localeCompare(a.stoppedOn || "") || b.createdAt - a.createdAt);
  if (status === "lendo") return list.sort((a, b) => readingLastDate(b).localeCompare(readingLastDate(a)) || a.createdAt - b.createdAt);
  return list.sort((a, b) => a.createdAt - b.createdAt);
}
function readingLastDate(book) {
  return book.log.length ? book.log[book.log.length - 1].date : (book.startedOn || "");
}
function readingPercent(book) {
  if (!book.pages) return 0;
  return Math.max(0, Math.min(100, Math.round((book.page / book.pages) * 100)));
}
function readingAdd(fields = {}) {
  const title = String(fields.title || "").trim();
  if (!title) return null;
  const same = readingState.books.find((b) => b.status !== "lido" && normalizeSearchText(b.title) === normalizeSearchText(title)
    && normalizeSearchText(b.author) === normalizeSearchText(fields.author || ""));
  if (same) return same;
  const status = READING_STATUSES.some((s) => s.id === fields.status) ? fields.status : "quero";
  const book = {
    id: makeId(), title, author: String(fields.author || "").trim(), genre: String(fields.genre || "").trim(),
    format: fields.format || (fields.unit === "pct" ? "ebook" : "fisico"), unit: fields.unit === "pct" ? "pct" : "pag",
    pages: Number(fields.pages) || 0, page: Number(fields.page) || 0, startPage: Number(fields.page) || 0,
    status, startedOn: status === "lendo" ? (fields.startedOn || today()) : "", finishedOn: "", stoppedOn: "",
    rating: 0, review: "", note: String(fields.note || "").trim(), log: [], quotes: [], createdAt: Date.now()
  };
  readingState.books.push(book);
  saveReading();
  return readingBook(book.id);
}
function readingStart(id) {
  const book = readingBook(id);
  if (!book) return null;
  book.status = "lendo";
  if (!book.startedOn) book.startedOn = today();
  book.stoppedOn = "";
  book.startPage = book.page;
  saveReading();
  return readingBook(id);
}
// Anota até onde leu hoje (página ou %). Devolve o livro atualizado.
function readingSetPage(id, value, date) {
  const book = readingBook(id);
  if (!book) return null;
  let page = Math.max(0, Math.round(Number(value) || 0));
  if (book.pages) page = Math.min(page, book.pages);
  const day = date || today();
  if (book.status !== "lendo") { book.status = "lendo"; book.stoppedOn = ""; book.startPage = book.page; }
  if (!book.startedOn) book.startedOn = day;
  book.page = page;
  const entry = book.log.find((e) => e.date === day);
  if (entry) entry.page = page;
  else book.log.push({ id: day, date: day, page });
  saveReading();
  return readingBook(id);
}
function readingFinish(id, { date, rating, review } = {}) {
  const book = readingBook(id);
  if (!book) return null;
  const day = date || today();
  if (book.pages && book.page < book.pages) {
    book.page = book.pages;
    const entry = book.log.find((e) => e.date === day);
    if (entry) entry.page = book.pages;
    else book.log.push({ id: day, date: day, page: book.pages });
  }
  Object.assign(book, { status: "lido", finishedOn: day, stoppedOn: "", startedOn: book.startedOn || day });
  if (rating !== undefined) book.rating = Number(rating) || 0;
  if (review !== undefined) book.review = String(review || "").trim();
  saveReading();
  return readingBook(id);
}
function readingStop(id) {
  const book = readingBook(id);
  if (!book) return null;
  Object.assign(book, { status: "abandonado", stoppedOn: today() });
  saveReading();
  return readingBook(id);
}
function readingRemove(id) {
  readingState.books = readingState.books.filter((b) => b.id !== id);
  saveReading();
}
function readingAddQuote(id, text, page) {
  const book = readingBook(id);
  const clean = String(text || "").trim();
  if (!book || !clean) return null;
  const quote = { id: makeId(), text: clean, page: String(page || "").trim(), createdAt: Date.now() };
  book.quotes.push(quote);
  saveReading();
  return quote;
}
function readingRemoveQuote(bookId, quoteId) {
  const book = readingBook(bookId);
  if (!book) return;
  book.quotes = book.quotes.filter((q) => q.id !== quoteId);
  saveReading();
}
function readingSetGoal(year, books) {
  const n = Math.max(0, Math.round(Number(books) || 0));
  if (n) readingState.goals[String(year)] = n;
  else delete readingState.goals[String(year)];
  saveReading();
}

// Quanto foi lido em cada dia: a diferença entre um registro e o anterior
// (o primeiro conta a partir da página em que o livro começou).
function readingDailyProgress(book) {
  let prev = book.startPage || 0;
  return book.log.map((e) => {
    const read = Math.max(0, e.page - prev);
    prev = Math.max(prev, e.page);
    return { date: e.date, read };
  });
}
// Páginas lidas entre duas datas (inclusive), somando todos os livros contados em páginas.
function readingPagesBetween(from, to) {
  let total = 0;
  readingState.books.forEach((b) => {
    if (b.unit !== "pag") return;
    readingDailyProgress(b).forEach((d) => { if (d.date >= from && d.date <= to) total += d.read; });
  });
  return total;
}
function readingDaysRead() {
  const days = new Set();
  readingState.books.forEach((b) => readingDailyProgress(b).forEach((d) => { if (d.read > 0) days.add(d.date); }));
  return days;
}
// Dias seguidos com leitura anotada. Se hoje ainda não teve, conta até ontem.
function readingStreak(iso) {
  const days = readingDaysRead();
  let day = iso || today();
  if (!days.has(day)) day = addDaysIso(day, -1);
  let n = 0;
  while (days.has(day)) { n += 1; day = addDaysIso(day, -1); }
  return n;
}
// Ritmo do livro nas últimas 3 semanas e previsão de quando acaba.
function readingEstimate(book, iso) {
  const now = iso || today();
  if (book.status !== "lendo" || !book.pages || book.page >= book.pages) return null;
  const windowStart = addDaysIso(now, -21);
  const before = book.log.filter((e) => e.date < windowStart);
  const base = before.length ? before[before.length - 1] : null;
  const basePage = base ? base.page : (book.startPage || 0);
  const baseDate = base ? base.date : (book.startedOn || (book.log[0] && book.log[0].date) || now);
  const read = book.page - basePage;
  if (read <= 0) return null;
  const days = Math.max(1, readingDaysBetween(baseDate, now) + (base ? 0 : 1));
  const pace = read / days;
  const daysLeft = Math.ceil((book.pages - book.page) / pace);
  return { pace, daysLeft, date: addDaysIso(now, daysLeft) };
}
// Ano do resumo e da meta: o do calendário. Pedido da Raquel em 28/12/2026:
// a partir desse dia a tela já mostra 2027 (para definir a meta nova); o que
// for terminado até 31/12 continua contando em 2026.
function readingSummaryYear() {
  const t = today();
  return t >= "2026-12-28" && t.slice(0, 4) < "2027" ? "2027" : t.slice(0, 4);
}
function readingYearStats(year, iso) {
  const y = String(year || (iso ? iso.slice(0, 4) : readingSummaryYear()));
  const done = readingState.books.filter((b) => b.status === "lido" && b.finishedOn.startsWith(y));
  const goal = readingState.goals[y] || 0;
  return {
    year: y,
    done: done.length,
    goal,
    pages: readingPagesBetween(y + "-01-01", y + "-12-31"),
    reading: readingState.books.filter((b) => b.status === "lendo").length
  };
}
function readingCountLabel() {
  return readingState.books.filter((b) => b.status === "lendo").length;
}

// ---- Tela ----
function updateReadingNavCount() {
  const badge = $("#readingCount");
  if (badge) badge.textContent = readingCountLabel();
}
const readingStars = (n) => (n ? "★".repeat(n) + "☆".repeat(5 - n) : "");
const readingNumber = (n) => Number(n || 0).toLocaleString("pt-BR");
function readingProgressText(book) {
  if (book.unit === "pct") return `${book.page}%`;
  return book.pages ? `p. ${readingNumber(book.page)} de ${readingNumber(book.pages)}` : `p. ${readingNumber(book.page)}`;
}
function readingByline(book) {
  const format = (READING_FORMATS.find((f) => f[0] === book.format) || [])[1];
  return [book.author, book.genre, book.format !== "fisico" ? format : ""].filter(Boolean).map(escapeHtml).join(" · ");
}
function readingQuotesHtml(book) {
  if (!book.quotes.length) return "";
  return `
    <details class="rd-quotes">
      <summary>❝ ${plural(book.quotes.length, "trecho guardado", "trechos guardados")}</summary>
      <ul>${book.quotes.map((q) => `
        <li><blockquote>${escapeHtml(q.text)}</blockquote>
          <div class="rd-quote-foot">${q.page ? `<small>${book.unit === "pct" ? escapeHtml(q.page) + "%" : "p. " + escapeHtml(q.page)}</small>` : "<small></small>"}
          <button type="button" class="ls-link" data-rd-quote-remove="${escapeHtml(book.id)}" data-quote="${escapeHtml(q.id)}">apagar</button></div>
        </li>`).join("")}</ul>
    </details>`;
}
function readingReadingCard(book) {
  const pct = readingPercent(book);
  const est = readingEstimate(book);
  const unitLabel = book.unit === "pct" ? "%" : "página";
  const last = readingLastDate(book);
  const lastText = book.log.length ? (last === today() ? "anotado hoje" : `última anotação ${formatShortDate(last)}`) : (book.startedOn ? `começou ${formatShortDate(book.startedOn)}` : "");
  const estText = est
    ? `No seu ritmo (≈ ${readingNumber(Math.round(est.pace * 10) / 10)} ${book.unit === "pct" ? "%" : "págs"}/dia), termina por volta de ${formatShortDate(est.date)}.`
    : (book.pages ? "" : "Informe o total de páginas para ver a porcentagem e a previsão.");
  return `
    <li class="rd-book rd-reading" data-rd-book="${escapeHtml(book.id)}">
      <div class="rd-book-head">
        <div class="rd-title"><b>${escapeHtml(book.title)}</b>${readingByline(book) ? `<small>${readingByline(book)}</small>` : ""}</div>
        <button type="button" class="rt-mini" data-rd-edit="${escapeHtml(book.id)}" title="Editar o livro">✎</button>
      </div>
      <div class="rd-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Progresso de ${escapeHtml(book.title)}"><span style="width:${pct}%"></span></div>
      <div class="rd-progress-line"><span>${readingProgressText(book)}${book.pages && book.unit === "pag" ? ` · ${pct}%` : ""}</span><small>${escapeHtml(lastText)}</small></div>
      ${estText ? `<p class="rd-est">${escapeHtml(estText)}</p>` : ""}
      <form class="rd-update" data-rd-progress="${escapeHtml(book.id)}">
        <label>Parei na ${unitLabel}
          <input type="number" name="page" inputmode="numeric" min="0" ${book.pages ? `max="${book.pages}"` : ""} value="${book.page || ""}" placeholder="${book.page || 0}" aria-label="Parei na ${unitLabel}" /></label>
        <button type="submit" class="secondary-button">Anotar</button>
        <button type="button" class="primary-button" data-rd-finish="${escapeHtml(book.id)}">Terminei</button>
        <button type="button" class="rt-mini" data-rd-quote="${escapeHtml(book.id)}" title="Guardar um trecho">❝ Trecho</button>
      </form>
      ${readingQuotesHtml(book)}
    </li>`;
}
function readingRowCard(book) {
  let meta = "";
  let actions = "";
  if (book.status === "quero") {
    meta = book.pages ? (book.unit === "pct" ? "" : `${readingNumber(book.pages)} págs`) : "";
    actions = `<button type="button" class="rt-mini" data-rd-start="${escapeHtml(book.id)}">Começar a ler</button>`;
  } else if (book.status === "lido") {
    const days = book.startedOn && book.finishedOn ? readingDaysBetween(book.startedOn, book.finishedOn) + 1 : 0;
    meta = [book.finishedOn ? "terminou em " + formatShortDate(book.finishedOn) : "", days ? plural(days, "dia", "dias") : "", book.pages && book.unit === "pag" ? readingNumber(book.pages) + " págs" : ""].filter(Boolean).join(" · ");
  } else if (book.status === "abandonado") {
    meta = [readingProgressText(book), book.stoppedOn ? "parou em " + formatShortDate(book.stoppedOn) : ""].filter(Boolean).join(" · ");
    actions = `<button type="button" class="rt-mini" data-rd-start="${escapeHtml(book.id)}">Retomar</button>`;
  }
  return `
    <li class="rd-book" data-rd-book="${escapeHtml(book.id)}">
      <div class="rd-book-head">
        <div class="rd-title"><b>${escapeHtml(book.title)}</b>${readingByline(book) ? `<small>${readingByline(book)}</small>` : ""}
          ${book.rating ? `<span class="rd-stars" aria-label="Nota ${book.rating} de 5">${readingStars(book.rating)}</span>` : ""}
          ${meta ? `<small>${escapeHtml(meta)}</small>` : ""}</div>
        <div class="ls-tools">${actions}<button type="button" class="rt-mini" data-rd-edit="${escapeHtml(book.id)}" title="Editar o livro">✎</button></div>
      </div>
      ${book.review ? `<p class="rd-review">${escapeHtml(book.review)}</p>` : ""}
      ${readingQuotesHtml(book)}
    </li>`;
}
function readingSummaryHtml() {
  const s = readingYearStats();
  const monthStart = today().slice(0, 8) + "01";
  const monthPages = readingPagesBetween(monthStart, today());
  const streak = readingStreak();
  const goalPct = s.goal ? Math.min(100, Math.round((s.done / s.goal) * 100)) : 0;
  const chips = [
    `<span>📖 ${plural(s.reading, "livro em andamento", "livros em andamento")}</span>`,
    `<span>${readingNumber(monthPages)} págs neste mês</span>`,
    `<span>${readingNumber(s.pages)} págs em ${s.year}</span>`,
    streak ? `<span>🔥 ${plural(streak, "dia seguido", "dias seguidos")} lendo</span>` : ""
  ].filter(Boolean).join("");
  return `
    <article class="ls-card rd-summary">
      <header class="ls-head">
        <h2>📚 ${s.year}: ${plural(s.done, "livro lido", "livros lidos")}${s.goal ? ` de ${s.goal}` : ""}</h2>
        <button type="button" class="ls-link" data-rd-goal="${s.year}">${s.goal ? "mudar a meta" : "definir meta do ano"}</button>
      </header>
      ${s.goal ? `<div class="rd-bar rd-goal" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${goalPct}" aria-label="Meta de leitura"><span style="width:${goalPct}%"></span></div>` : ""}
      <div class="rd-chips">${chips}</div>
    </article>`;
}
function renderReading() {
  const section = $("#readingSection");
  if (!section) return;
  updateReadingNavCount();
  const tabs = READING_STATUSES.filter((s) => s.id !== "abandonado" || readingTab === "abandonado" || readingBooks("abandonado").length);
  if (!tabs.some((t) => t.id === readingTab)) readingTab = "lendo";
  const status = READING_STATUSES.find((s) => s.id === readingTab);
  const books = readingBooks(status.id);
  let listHtml;
  if (!books.length) listHtml = `<p class="ls-empty">${escapeHtml(status.empty)}</p>`;
  else if (status.id === "lendo") listHtml = `<ul class="rd-list">${books.map(readingReadingCard).join("")}</ul>`;
  else if (status.id === "lido") {
    const years = [...new Set(books.map((b) => (b.finishedOn || "").slice(0, 4) || "Sem data"))];
    listHtml = years.map((y) => {
      const ofYear = books.filter((b) => ((b.finishedOn || "").slice(0, 4) || "Sem data") === y);
      return `<h3 class="rd-year">${escapeHtml(y)} <small>${plural(ofYear.length, "livro", "livros")}</small></h3><ul class="rd-list">${ofYear.map(readingRowCard).join("")}</ul>`;
    }).join("");
  } else listHtml = `<ul class="rd-list">${books.map(readingRowCard).join("")}</ul>`;
  const canAdd = status.id === "lendo" || status.id === "quero";
  section.innerHTML = `
    ${readingSummaryHtml()}
    <div class="ls-tabs" role="tablist">${tabs.map((t) => {
      const n = readingBooks(t.id).length;
      return `<button type="button" role="tab" class="ls-tab${t.id === status.id ? " active" : ""}" aria-selected="${t.id === status.id}" data-rd-tab="${t.id}">${t.icon} ${escapeHtml(t.name)}${n ? ` <b>${n}</b>` : ""}</button>`;
    }).join("")}</div>
    <article class="ls-card">
      ${canAdd ? `
      <form class="rd-add" id="readingAddForm">
        <input name="title" maxlength="200" autocomplete="off" placeholder="Título do livro" aria-label="Título do livro" required />
        <input name="author" maxlength="160" autocomplete="off" placeholder="Autor (opcional)" aria-label="Autor" />
        <input name="pages" type="number" min="1" inputmode="numeric" placeholder="Páginas" aria-label="Total de páginas" />
        <button type="submit" class="primary-button">${status.id === "lendo" ? "Começar" : "Adicionar"}</button>
      </form>` : ""}
      ${listHtml}
    </article>`;
}

function readingStarsField(current) {
  return `<div class="rd-rate" role="radiogroup" aria-label="Nota">${[1, 2, 3, 4, 5].map((n) =>
    `<label><input type="radio" name="rating" value="${n}" ${Number(current) === n ? "checked" : ""}><span>${"★".repeat(n)}</span></label>`).join("")}
    <label><input type="radio" name="rating" value="0" ${!current ? "checked" : ""}><span>sem nota</span></label></div>`;
}
const readingRadio = (form, name) => (form.querySelector(`input[name="${name}"]:checked`) || {}).value || "";

function openReadingFinishDialog(book) {
  const body = `
    <p class="an-hint">Parabéns por terminar <b>${escapeHtml(book.title)}</b>! 🎉</p>
    ${appField("Terminei em", `<input type="date" name="finishedOn" value="${today()}" required>`)}
    ${appField("Nota", readingStarsField(book.rating))}
    ${appField("O que achei", `<textarea name="review" maxlength="3000" placeholder="Uma ou duas frases para lembrar do livro">${escapeHtml(book.review)}</textarea>`)}`;
  appOpenDialog("Livro terminado", body, (form) => {
    readingFinish(book.id, { date: appVal(form, "finishedOn") || today(), rating: readingRadio(form, "rating"), review: appVal(form, "review") });
    readingTab = "lido";
    render();
    showToast(`"${book.title}" foi para Lidos`);
    return true;
  }, { submit: "Marcar como lido" });
}
function openReadingQuoteDialog(book) {
  const body = `
    ${appField("Trecho", `<textarea name="text" maxlength="2000" required placeholder="Copie aqui o trecho que marcou você"></textarea>`)}
    ${appField(book.unit === "pct" ? "Em que %" : "Página", `<input name="page" maxlength="20" inputmode="numeric" value="${book.page || ""}">`)}`;
  appOpenDialog("Guardar trecho", body, (form) => {
    readingAddQuote(book.id, appVal(form, "text"), appVal(form, "page"));
    render();
    return true;
  });
}
function openReadingBookDialog(book) {
  const body = `
    ${appField("Título", `<input name="title" maxlength="200" required value="${escapeHtml(book.title)}">`)}
    ${appField("Autor", `<input name="author" maxlength="160" value="${escapeHtml(book.author)}">`)}
    <div class="ls-remind">
      ${appField("Formato", `<select name="format">${appOptions(READING_FORMATS, book.format)}</select>`)}
      ${appField("Gênero", `<input name="genre" maxlength="60" placeholder="Romance, ensaio…" value="${escapeHtml(book.genre)}">`)}
    </div>
    <div class="ls-remind">
      ${appField("Contar o progresso em", `<select name="unit">${appOptions(READING_UNITS, book.unit)}</select>`, "Kindle e audiolivro costumam mostrar %")}
      ${appField("Total de páginas", `<input type="number" name="pages" min="0" inputmode="numeric" value="${book.unit === "pct" ? "" : book.pages || ""}">`)}
    </div>
    ${appField("Situação", `<select name="status">${appOptions(READING_STATUSES.map((s) => [s.id, s.name]), book.status)}</select>`)}
    <div class="ls-remind">
      ${appField("Comecei em", `<input type="date" name="startedOn" value="${escapeHtml(book.startedOn)}">`)}
      ${appField("Terminei em", `<input type="date" name="finishedOn" value="${escapeHtml(book.finishedOn)}">`, "Só para os lidos")}
    </div>
    ${appField("Nota", readingStarsField(book.rating))}
    ${appField("O que achei", `<textarea name="review" maxlength="3000">${escapeHtml(book.review)}</textarea>`)}
    ${appField("Observações", `<input name="note" maxlength="1000" placeholder="Quem indicou, onde está o livro…" value="${escapeHtml(book.note)}">`)}`;
  appOpenDialog("Editar livro", body, (form) => {
    const current = readingBook(book.id);
    const title = appVal(form, "title").trim();
    if (!current) return true;
    if (!title) return false;
    const status = appVal(form, "status");
    const unit = appVal(form, "unit") === "pct" ? "pct" : "pag";
    Object.assign(current, {
      title, author: appVal(form, "author"), genre: appVal(form, "genre"), format: appVal(form, "format"), unit,
      pages: unit === "pct" ? 100 : Number(appVal(form, "pages")) || 0,
      startedOn: appVal(form, "startedOn"), finishedOn: appVal(form, "finishedOn"),
      rating: Number(readingRadio(form, "rating")) || 0, review: appVal(form, "review"), note: appVal(form, "note")
    });
    if (status !== current.status) {
      if (status === "lido") { saveReading(); readingFinish(current.id, { date: current.finishedOn || today() }); }
      else if (status === "lendo") { saveReading(); readingStart(current.id); }
      else if (status === "abandonado") { saveReading(); readingStop(current.id); }
      else { current.status = "quero"; current.stoppedOn = ""; saveReading(); }
      readingTab = status;
    } else saveReading();
    render();
    return true;
  }, { extra: `<button type="button" class="secondary-button rd-delete" data-rd-delete="${escapeHtml(book.id)}">Apagar livro</button>` });
}
function openReadingGoalDialog(year) {
  const body = `
    ${appField(`Quantos livros quero ler em ${escapeHtml(year)}?`, `<input type="number" name="goal" min="0" max="999" inputmode="numeric" value="${readingState.goals[year] || ""}">`, "Deixe vazio ou 0 para ficar sem meta")}`;
  appOpenDialog("Meta de leitura", body, (form) => {
    readingSetGoal(year, appVal(form, "goal"));
    render();
    return true;
  });
}

function initReadingEvents() {
  const section = $("#readingSection");
  if (!section) return;
  section.addEventListener("submit", (event) => {
    const form = event.target;
    if (form.id === "readingAddForm") {
      event.preventDefault();
      const book = readingAdd({ title: form.elements.title.value, author: form.elements.author.value, pages: form.elements.pages.value, status: readingTab });
      if (!book) return;
      renderReading();
      section.querySelector("#readingAddForm input[name='title']")?.focus();
      return;
    }
    const id = form.dataset && form.dataset.rdProgress;
    if (!id) return;
    event.preventDefault();
    const raw = form.elements.page.value;
    if (raw === "") return;
    const book = readingSetPage(id, raw);
    if (!book) return;
    form.elements.page.blur();
    if (book.pages && book.page >= book.pages) { render(); openReadingFinishDialog(book); return; }
    render();
    showToast(`Anotado: ${readingProgressText(book)}`);
  });
  section.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    const d = button ? button.dataset : {};
    if (d.rdTab) { readingTab = d.rdTab; renderReading(); return; }
    if (d.rdGoal) { openReadingGoalDialog(d.rdGoal); return; }
    if (d.rdStart) { const book = readingStart(d.rdStart); readingTab = "lendo"; render(); if (book) showToast(`Boa leitura: "${book.title}"`); return; }
    if (d.rdQuoteRemove) { if (confirm("Apagar este trecho?")) { readingRemoveQuote(d.rdQuoteRemove, d.quote); render(); } return; }
    const book = readingBook(d.rdEdit || d.rdFinish || d.rdQuote || "");
    if (!book) return;
    if (d.rdEdit) openReadingBookDialog(book);
    else if (d.rdFinish) openReadingFinishDialog(book);
    else if (d.rdQuote) openReadingQuoteDialog(book);
  });
  // O botão "Apagar livro" fica dentro da janela genérica.
  $("#anpdDialog")?.addEventListener("click", (event) => {
    const id = event.target.closest("[data-rd-delete]")?.dataset.rdDelete;
    if (!id) return;
    const book = readingBook(id);
    if (!book || !confirm(`Apagar "${book.title}" das suas leituras? Os trechos guardados também saem.`)) return;
    readingRemove(id);
    appCloseDialog();
    render();
  });
}
