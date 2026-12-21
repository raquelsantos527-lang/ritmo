// ==================== Estudos · Dados ====================
// Um documento do Firestore (doc 12) guarda o andamento do edital, as sessões
// de estudo, o caderno de erros, o radar de concursos e os materiais. O texto
// do edital fica em 02-edital-anpd.js.
//
// A Biblioteca anterior (doc 10) não é mais escrita: fica intacta na nuvem,
// entra nos backups e é copiada para cá uma única vez (estMigrate).
//
// Listas planas com `id` em cada item (nada de lista dentro de lista): é assim
// que a junção de dois aparelhos (27-offline-merge.js) acha cada um.
//
// ATENÇÃO À ORDEM: estState é montado ao carregar; o que o normalizador usa
// precisa estar declarado antes dele.
const BIB_ROW_ID = 10;                 // Biblioteca anterior (arquivada)
const BIB_STORAGE_KEY = "ritmo-biblioteca-v1";
const EST_ROW_ID = 12;
const EST_STORAGE_KEY = "ritmo-estudos-v3";
const EST_FOCUS_KEY = "ritmo-foco-v1"; // cronômetro em andamento (só neste aparelho)
const EST_STATUS = { nao: "Não iniciado", andamento: "Em andamento", estudado: "Estudado", revisado: "Revisado" };
const EST_CONTEST_STATUS = { previsto: "Previsto", edital: "Edital publicado", inscricoes: "Inscrições abertas", prova: "Prova marcada", nomeacao: "Aguardando nomeação" };
const EST_REVIEW_DAYS = [1, 7, 30];
const EST_DEFAULT_SETTINGS = { minMinutes: 30, newMinutes: 120, reviewMinutes: 60, weekHours: 21, longMinutes: 240, longDays: [] };

function estDefaultContests() {
  const date = (id, label, d) => ({ id, label, date: d });
  const c = (id, name, status, link, dates, notes) => ({ id, name, status, link, dates: dates || [], notes: notes || "" });
  return [
    c("anpd", "ANPD · Especialista em Regulação (Direito)", "edital", EDITAL_LINK, [
      date("anpd-ini", "Abrem as inscrições", "2026-12-28"),
      date("anpd-fim", "Fim das inscrições", "2027-01-25"),
      date("anpd-pag", "Último dia para pagar a inscrição", "2027-02-19"),
      date("anpd-loc", "Edital com os locais de prova", "2027-04-02"),
      date("anpd-prova", "Provas objetivas e discursiva", EDITAL_EXAM_DATE),
      date("anpd-res", "Resultado das objetivas", "2027-05-19")
    ], "Cebraspe: um erro anula um acerto. Datas do Anexo I do edital nº 1/2026, sujeitas a alteração."),
    c("tcesp", "TCE-SP · Auditor de Controle Externo (Direito)", "previsto", ""),
    c("agu", "AGU", "previsto", ""),
    c("pira", "Piracicaba · Procurador Jurídico", "nomeacao", ""),
    c("niteroi", "PGM Niterói · Técnico de Procuradoria", "nomeacao", "")
  ];
}

function estEmpty() {
  return { version: 1, migrated: "", examDate: EDITAL_EXAM_DATE, settings: { ...EST_DEFAULT_SETTINGS, longDays: [] }, weights: {}, subjects: [], sessions: [], errors: [], contests: estDefaultContests(), materials: [] };
}

function normalizeEst(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const list = (v) => (Array.isArray(v) ? v : []);
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const num = (v, min, max, dflt) => { const n = Number(v); return v !== "" && v != null && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : dflt; };
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const url = (v) => (/^https?:\/\//i.test(String(v || "").trim()) ? str(String(v).trim(), 600) : "");
  const pick = (v, map, dflt) => (Object.prototype.hasOwnProperty.call(map, v) ? v : dflt);
  const uniq = (arr) => { const seen = new Set(); return arr.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))); };
  const subjectId = (v) => (EDITAL_SUBJECT_BY_ID.has(v) ? v : "");

  const s = r.settings || {};
  const d = EST_DEFAULT_SETTINGS;
  const settings = {
    minMinutes: num(s.minMinutes, 5, 600, d.minMinutes),
    newMinutes: num(s.newMinutes, 0, 600, d.newMinutes),
    reviewMinutes: num(s.reviewMinutes, 0, 600, d.reviewMinutes),
    weekHours: num(s.weekHours, 1, 100, d.weekHours),
    longMinutes: num(s.longMinutes, 30, 900, d.longMinutes),
    longDays: [...new Set(list(s.longDays).map(Number).filter((x) => x >= 0 && x <= 6))].slice(0, 2)
  };
  const weights = {};
  EDITAL_DISCIPLINES.forEach((disc) => {
    const w = num(r.weights && r.weights[disc.id], 1, 500, 0);
    if (w) weights[disc.id] = w;
  });

  return {
    version: 1,
    migrated: str(r.migrated, 20),
    examDate: iso(r.examDate) || EDITAL_EXAM_DATE,
    settings,
    weights,
    subjects: uniq(list(r.subjects).map((x) => ({
      id: subjectId(x && x.id),
      status: pick(x && x.status, EST_STATUS, "nao"),
      studiedAt: iso(x && x.studiedAt),
      doneSubs: [...new Set(list(x && x.doneSubs).map((v) => str(v, 10)))],
      reviews: uniq(list(x && x.reviews).map((v) => ({ id: str(v && v.id, 10), days: num(v && v.days, 0, 999, 0), due: iso(v && v.due), done: iso(v && v.done) })).filter((v) => v.id && v.due))
    })).filter((x) => x.id)),
    sessions: uniq(list(r.sessions).slice(-4000).map((x) => {
      const questions = num(x && x.questions, 0, 100000, 0);
      return {
        id: str(x && x.id, 100) || makeId(),
        date: iso(x && x.date) || today(),
        subjectId: subjectId(x && x.subjectId),
        free: str(x && x.free, 240),
        kind: x && x.kind === "revisao" ? "revisao" : "novo",
        minutes: num(x && x.minutes, 0, 1440, 0),
        questions,
        correct: Math.min(questions, num(x && x.correct, 0, 100000, 0)),
        note: str(x && x.note, 2000),
        createdAt: num(x && x.createdAt, 0, 9e15, Date.now())
      };
    })),
    errors: uniq(list(r.errors).slice(-4000).map((x) => ({
      id: str(x && x.id, 100) || makeId(),
      disciplineId: EDITAL_DISCIPLINE_BY_ID.has(x && x.disciplineId) ? x.disciplineId : "pd",
      subjectId: subjectId(x && x.subjectId),
      statement: str(x && x.statement, 3000),
      mistake: str(x && x.mistake, 2000),
      rule: str(x && x.rule, 2000),
      createdAt: iso(x && x.createdAt) || today(),
      stage: num(x && x.stage, 0, EST_REVIEW_DAYS.length, 0),
      due: iso(x && x.due),
      history: uniq(list(x && x.history).slice(-60).map((h) => ({ id: str(h && h.id, 60), date: iso(h && h.date), ok: Boolean(h && h.ok) })).filter((h) => h.id && h.date))
    })).filter((x) => x.statement || x.rule)),
    contests: Array.isArray(r.contests) ? uniq(r.contests.map((x) => ({
      id: str(x && x.id, 60) || makeId(),
      name: str(x && x.name, 160).trim(),
      status: pick(x && x.status, EST_CONTEST_STATUS, "previsto"),
      link: url(x && x.link),
      notes: str(x && x.notes, 4000),
      dates: uniq(list(x && x.dates).slice(0, 40).map((v) => ({ id: str(v && v.id, 60) || makeId(), label: str(v && v.label, 120), date: iso(v && v.date) })).filter((v) => v.date))
    })).filter((x) => x.name)) : estDefaultContests(),
    materials: uniq(list(r.materials).slice(-2000).map((x) => ({
      id: str(x && x.id, 140) || makeId(),
      subjectId: subjectId(x && x.subjectId),
      title: str(x && x.title, 300).trim(),
      url: url(x && x.url),
      note: str(x && x.note, 600),
      archived: Boolean(x && x.archived),
      createdAt: iso(x && x.createdAt) || today()
    })).filter((x) => x.title))
  };
}

let estState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(EST_STORAGE_KEY) || "null");
    if (stored) return normalizeEst(stored);
  } catch {}
  return estEmpty();
})();

function saveEst() {
  estState = normalizeEst(estState);
  try { localStorage.setItem(EST_STORAGE_KEY, JSON.stringify(estState)); }
  catch (e) { console.warn("localStorage dos estudos cheio:", e); }
  syncEstToCloud();
}
function syncEstToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!estHydrated) return deferCloudWrite(EST_ROW_ID);
  fsSet(EST_ROW_ID, estState).catch((error) => console.warn("Estudos sync error:", error));
}
function applyEstRemote(data) {
  estHydrated = true;
  if (!data) return;
  if (isTypingNow()) { retryRemoteApplyLater("est", () => applyEstRemote(data)); return; }
  estState = normalizeEst(data);
  try { localStorage.setItem(EST_STORAGE_KEY, JSON.stringify(estState)); } catch {}
  estAfterChange();
  setTimeout(() => estMigrate(), 0);
}
function listenToEst() {
  if (!fsDb) return;
  return fsWatch(EST_ROW_ID, (data) => {
    if (data) applyEstRemote(data);
    else { estHydrated = true; estMigrate(); }
  });
}
