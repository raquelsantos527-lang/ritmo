// ==================== Estudos · Biblioteca · Dados ====================
// Núcleo novo dos estudos: Disciplina > Matéria > Tópico > Fontes, mais o
// cronograma de blocos e os registros de estudo. Tudo vive num documento só do
// Firestore (doc 10, "Biblioteca de estudos"), separado do doc 4 (Estudos antigos,
// hoje arquivado).
//
// Por que um documento e não uma subcoleção por tópico? Todo o app sincroniza,
// faz backup e junta alterações feitas offline por documento (27-offline-merge.js).
// A biblioteca inicial tem ~70 KB e o limite do Firestore é 1 MB; avisamos aos
// 900 KB. Se um dia crescer, o caminho é um documento por disciplina.
//
// Listas planas (nada de lista dentro de lista, que o Firestore recusa) e
// todo item com `id`: é assim que a junção de dois aparelhos acha cada item.
//
// ATENÇÃO À ORDEM: bibState é montado ao carregar (abaixo), então tudo o que o
// normalizador usa (constantes) precisa estar declarado ANTES dele.
const BIB_STORAGE_KEY = "ritmo-biblioteca-v1";
const BIB_ROW_ID = 10;
const BIB_SOURCE_TYPES = {
  lei: "Lei", artigos: "Artigos", decreto: "Decreto", resolucao: "Resolução", constituicao: "Constituição",
  enunciado: "Enunciado", sumula: "Súmula", jurisprudencia: "Jurisprudência / informativo", guia_oficial: "Guia oficial",
  apostila: "Apostila", artigo: "Artigo", video: "Vídeo", curso: "Curso", site: "Site", questoes: "Questões",
  estudo_com_claude: "Estudo com o Claude"
};
const BIB_TOPIC_STATUS = { nao_iniciado: "Não iniciado", em_estudo: "Em estudo", revisado: "Revisado", dominado: "Dominado" };
const BIB_BLOCK_STATUS = { pendente: "Pendente", feito: "Feito", adiado: "Adiado" };
const BIB_BLOCK_TYPES = { teoria: "Teoria", aula: "Aula", questoes: "Questões", revisao: "Revisão", outro: "Outro" };
// Intervalos das revisões (R1, 7, 15, 30, 60).
const BIB_REVIEW_DAYS = [1, 7, 15, 30, 60];
const BIB_WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];
const BIB_WEEKDAY_NAMES = { dom: "Domingo", seg: "Segunda", ter: "Terça", qua: "Quarta", qui: "Quinta", sex: "Sexta", sab: "Sábado" };
const BIB_PALETTE = ["#2563EB", "#7C3AED", "#059669", "#BE185D", "#DC2626", "#D97706", "#0891B2", "#4B5563"];
const BIB_LIMITS = { topics: 4000, logs: 4000, blocks: 4000 };

function bibEmpty() {
  return { version: 1, concurso: null, disciplines: [], matters: [], topics: [], blocks: [], logs: [], template: [], trail: [], migrations: [] };
}

function normalizeBib(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const list = (v) => (Array.isArray(v) ? v : []);
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const num = (v, min, max, dflt) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const hhmm = (v) => (/^\d{2}:\d{2}$/.test(String(v || "")) ? String(v) : "");
  const url = (v) => (/^https?:\/\//i.test(String(v || "").trim()) ? str(String(v).trim(), 600) : "");
  const pick = (v, map, dflt) => (Object.prototype.hasOwnProperty.call(map, v) ? v : dflt);
  const uniq = (arr) => { const seen = new Set(); return arr.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))); };

  const disciplines = uniq(list(r.disciplines).map((d, i) => ({
    id: str(d && d.id, 80) || makeId(),
    name: str(d && d.name, 80).trim(),
    color: /^#[0-9a-fA-F]{6}$/.test(String((d && d.color) || "")) ? d.color : BIB_PALETTE[i % BIB_PALETTE.length],
    weight: str(d && d.weight, 20),
    contest: str(d && d.contest, 80),
    note: str(d && d.note, 600),
    archived: Boolean(d && d.archived),
    order: num(d && d.order, 0, 100000, i)
  })).filter((d) => d.name));

  const matters = uniq(list(r.matters).map((m, i) => ({
    id: str(m && m.id, 80) || makeId(),
    disciplineId: str(m && m.disciplineId, 80),
    name: str(m && m.name, 160).trim(),
    order: num(m && m.order, 0, 100000, i)
  })).filter((m) => m.name));

  const topics = uniq(list(r.topics).slice(0, BIB_LIMITS.topics).map((t, i) => {
    const id = str(t && t.id, 80) || makeId();
    return {
      id,
      matterId: str(t && t.matterId, 80),
      order: num(t && t.order, 0, 100000, i),
      name: str(t && t.name, 240).trim(),
      sessions: num(t && t.sessions, 0, 100, 1),
      focus: str(t && t.focus, 1200),
      status: pick(t && t.status, BIB_TOPIC_STATUS, "nao_iniciado"),
      lastReview: iso(t && t.lastReview),
      lastStudied: iso(t && t.lastStudied),
      sources: uniq(list(t && t.sources).slice(0, 40).map((s, j) => ({
        id: str(s && s.id, 100) || id + "-f" + (j + 1) + "-" + Math.random().toString(36).slice(2, 6),
        type: pick(s && s.type, BIB_SOURCE_TYPES, "site"),
        name: str(s && s.name, 300).trim(),
        provisions: str(s && s.provisions, 300).trim(),
        url: url(s && s.url),
        // "a_verificar" = conferir antes de confiar (selo visual na tela).
        verify: s && (s.verify === true || s.status === "a_verificar"),
        note: str(s && s.note, 600)
      })).filter((s) => s.name)),
      // Revisões espaçadas: { id, days, due, done }.
      reviews: list(t && t.reviews).slice(0, 10).map((rv) => ({
        id: str(rv && rv.id, 40) || "r" + num(rv && rv.days, 0, 999, 0),
        days: num(rv && rv.days, 0, 999, 0),
        due: iso(rv && rv.due),
        done: iso(rv && rv.done)
      })).filter((rv) => rv.due)
    };
  }).filter((t) => t.name));

  const blocks = uniq(list(r.blocks).slice(0, BIB_LIMITS.blocks).map((b) => ({
    id: str(b && b.id, 80) || makeId(),
    date: iso(b && b.date),
    time: hhmm(b && b.time),
    duration: num(b && b.duration, 5, 600, 60),
    disciplineId: str(b && b.disciplineId, 80),
    topicId: str(b && b.topicId, 80),
    // Texto livre quando o bloco não aponta para um tópico da biblioteca.
    freeText: str(b && b.freeText, 240),
    type: pick(b && b.type, BIB_BLOCK_TYPES, "teoria"),
    status: pick(b && b.status, BIB_BLOCK_STATUS, "pendente"),
    note: str(b && b.note, 1200),
    logId: str(b && b.logId, 80),
    // Bloco gerado pelo modelo semanal (evita gerar a mesma semana duas vezes).
    tplId: str(b && b.tplId, 80)
  })).filter((b) => b.date));

  const logs = uniq(list(r.logs).slice(-BIB_LIMITS.logs).map((l) => {
    const questions = Math.round(num(l && l.questions, 0, 100000, 0));
    return {
      id: str(l && l.id, 80) || makeId(),
      date: iso(l && l.date) || today(),
      blockId: str(l && l.blockId, 80),
      disciplineId: str(l && l.disciplineId, 80),
      topicId: str(l && l.topicId, 80),
      freeText: str(l && l.freeText, 240),
      minutes: Math.round(num(l && l.minutes, 0, 1440, 0)),
      questions,
      correct: Math.min(questions, Math.round(num(l && l.correct, 0, 100000, 0))),
      note: str(l && l.note, 2000),
      createdAt: num(l && l.createdAt, 0, 9e15, Date.now())
    };
  }));

  const template = uniq(list(r.template).map((b) => ({
    id: str(b && b.id, 80) || makeId(),
    day: pick(b && b.day, BIB_WEEKDAY_NAMES, "seg"),
    time: hhmm(b && (b.time || b.start)) || "19:00",
    duration: num(b && b.duration, 5, 600, 60),
    disciplineId: str(b && b.disciplineId, 80),
    type: pick(b && b.type, BIB_BLOCK_TYPES, "teoria"),
    // "proximo" = próximo tópico não estudado da disciplina; "livre" = escolho depois.
    topic: ["proximo", "livre", "semana", "revisoes"].includes(b && b.topic) ? b.topic : "livre"
  })));

  const trail = uniq(list(r.trail).map((w, i) => ({
    id: str(w && w.id, 40) || "s" + (i + 1),
    week: num(w && w.week, 1, 999, i + 1),
    start: iso(w && w.start),
    mark: str(w && w.mark, 400),
    topicIds: list(w && w.topicIds).map((x) => str(x, 80)).filter(Boolean).slice(0, 60)
  })));

  const c = r.concurso && typeof r.concurso === "object" ? r.concurso : null;
  return {
    version: 1,
    concurso: c ? { name: str(c.name, 200), organ: str(c.organ, 200), board: str(c.board, 80), style: str(c.style, 300), note: str(c.note, 1000), editalDate: iso(c.editalDate) } : null,
    disciplines, matters, topics, blocks, logs, template, trail,
    // Ajustes únicos já feitos nesta biblioteca (ver bibMigrate).
    migrations: [...new Set(list(r.migrations).map((x) => str(x, 80)).filter(Boolean))].slice(0, 50)
  };
}

let bibState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(BIB_STORAGE_KEY) || "null");
    if (stored) return normalizeBib(stored);
  } catch {}
  return bibEmpty();
})();

function saveBib() {
  bibState = normalizeBib(bibState);
  try { localStorage.setItem(BIB_STORAGE_KEY, JSON.stringify(bibState)); }
  catch (e) { console.warn("localStorage da biblioteca cheio:", e); }
  syncBibToCloud();
}
function syncBibToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!bibHydrated) return deferCloudWrite(BIB_ROW_ID);
  // O Firestore recusa documentos acima de 1 MB: avisa antes de chegar lá.
  try {
    const size = new Blob([JSON.stringify(bibState)]).size;
    if (size > 900000) showToast("A biblioteca de estudos está perto do limite de espaço. Apague registros antigos ou exporte e limpe.");
  } catch {}
  fsSet(BIB_ROW_ID, bibState).catch((error) => console.warn("Biblioteca sync error:", error));
}
function applyBibRemote(data) {
  bibHydrated = true;
  if (!data) return;
  if (isTypingNow()) { retryRemoteApplyLater("bib", () => applyBibRemote(data)); return; }
  bibState = normalizeBib(data);
  try { localStorage.setItem(BIB_STORAGE_KEY, JSON.stringify(bibState)); } catch {}
  bibAfterChange();
  // Ajustes únicos só depois de a nuvem chegar (nunca sobre dados velhos do aparelho).
  setTimeout(() => { if (typeof bibMigrate === "function" && bibMigrate()) bibCommit(); }, 0);
}
function listenToBib() {
  if (!fsDb) return;
  return fsWatch(BIB_ROW_ID, (data) => {
    if (data) applyBibRemote(data);
    else bibHydrated = true;
  });
}
