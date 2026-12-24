// ==================== Estudos · Lógica ====================
// Mexe nos dados (sem HTML). Toda alteração termina em estCommit().

function estAfterChange() {
  try {
    if (currentView === "studies") {
      const y = window.scrollY;
      renderStudies();
      if (y > 0) window.scrollTo({ top: y });
    }
    if (currentView === "today" || currentView === "week" || currentView === "calendar") render();
    updateStudiesNavCount();
  } catch (e) { console.warn("estAfterChange:", e); }
}
function estCommit() { saveEst(); estAfterChange(); }

// ---- Assuntos ----
// Só os assuntos já tocados são gravados; os outros são "não iniciado".
function estProgress(id) {
  return estState.subjects.find((x) => x.id === id) || { id, status: "nao", studiedAt: "", doneSubs: [], reviews: [] };
}
function estProgressRef(id) {
  let p = estState.subjects.find((x) => x.id === id);
  if (!p) { p = { id, status: "nao", studiedAt: "", doneSubs: [], reviews: [] }; estState.subjects.push(p); }
  return p;
}
function estSetStatusQuiet(id, status) {
  if (!EDITAL_SUBJECT_BY_ID.has(id) || !EST_STATUS[status]) return;
  const p = estProgressRef(id);
  p.status = status;
  if (status === "nao") { p.reviews = []; p.studiedAt = ""; }
  if ((status === "estudado" || status === "revisado") && !p.studiedAt) p.studiedAt = today();
  // Assunto estudado volta para revisão em 1, 7 e 30 dias.
  if (status === "estudado" && !p.reviews.length) p.reviews = EST_REVIEW_DAYS.map((d) => ({ id: "r" + d, days: d, due: addDaysIso(today(), d), done: "" }));
}
function estSetStatus(id, status) { estSetStatusQuiet(id, status); estCommit(); }
function estStartSubject(id) {
  if (estProgress(id).status === "nao") estSetStatusQuiet(id, "andamento");
}
function estToggleSub(id, subId, done) {
  const subject = EDITAL_SUBJECT_BY_ID.get(id);
  if (!subject) return;
  const p = estProgressRef(id);
  p.doneSubs = p.doneSubs.filter((x) => x !== subId);
  if (done) p.doneSubs.push(subId);
  if (done) estStartSubject(id);
  if (subject.subs.every((s) => p.doneSubs.includes(s.id)) && (p.status === "nao" || p.status === "andamento")) estSetStatusQuiet(id, "estudado");
  estCommit();
}
// "Revisei": quita a revisão vencida mais antiga (e as outras vencidas junto).
function estReviewSubjectQuiet(id) {
  const p = estProgress(id);
  const due = p.reviews.filter((r) => !r.done && r.due <= today());
  if (!due.length) return false;
  due.forEach((r) => { r.done = today(); });
  p.status = "revisado";
  return true;
}
function estDueSubjects(iso) {
  const now = iso || today();
  return estState.subjects.map((p) => ({ p, due: p.reviews.filter((r) => !r.done && r.due <= now).map((r) => r.due).sort()[0] }))
    .filter((x) => x.due).sort((a, b) => a.due.localeCompare(b.due))
    .map((x) => ({ subject: EDITAL_SUBJECT_BY_ID.get(x.p.id), due: x.due }));
}

const estDisciplineHours = (disciplineId) => estState.weights[disciplineId] || EDITAL_DISCIPLINE_BY_ID.get(disciplineId).hours;
const estWeight = (subject) => estDisciplineHours(subject.disciplineId) / EDITAL_DISCIPLINE_BY_ID.get(subject.disciplineId).subjects.length;

// 1 a 3 assuntos para hoje: revisões vencidas, depois os em andamento, depois os
// de maior peso. Sempre sobra pelo menos uma vaga para conteúdo.
function estSuggestions(iso) {
  const byWeight = (a, b) => estWeight(b) - estWeight(a) || a.number - b.number;
  const status = (s) => estProgress(s.id).status;
  const reviews = estDueSubjects(iso).map((x) => ({ subject: x.subject, kind: "revisao", due: x.due }));
  const open = EDITAL_SUBJECTS.filter((s) => status(s) === "andamento").sort(byWeight);
  const fresh = EDITAL_SUBJECTS.filter((s) => status(s) === "nao").sort(byWeight);
  const used = new Set(reviews.slice(0, 2).map((r) => r.subject.id));
  const content = [];
  const room = () => 3 - Math.min(2, reviews.length);
  const take = (pool, distinct) => pool.forEach((s) => {
    if (content.length >= room() || used.has(s.id)) return;
    if (distinct && content.some((c) => c.subject.disciplineId === s.disciplineId)) return;
    used.add(s.id);
    content.push({ subject: s, kind: "novo" });
  });
  take(open, false);
  take(fresh, true);
  take(fresh, false);
  return reviews.slice(0, 2).concat(content);
}

// ---- Metas e números ----
function estIsLongDay(iso) { return estState.settings.longDays.includes(dateOfIsoSafe(iso).getDay()); }
function estDayGoal(iso) {
  const s = estState.settings;
  if (estBeforeStart(iso) || s.restDays.includes(dateOfIsoSafe(iso).getDay())) return 0;
  return estIsLongDay(iso) ? s.longMinutes : s.newMinutes + s.reviewMinutes;
}
function estBeforeStart(iso) {
  return Boolean(estState.startDate) && iso < estState.startDate;
}
// Alertas: datas com orientação nos próximos 14 dias e, enquanto as inscrições
// estiverem abertas, o prazo final delas.
function estAlerts(iso) {
  const now = iso || today();
  const anpd = estState.contests.find((c) => c.id === "anpd");
  const opens = anpd && anpd.dates.find((d) => d.id === "anpd-ini");
  return estUpcomingDates(now).filter((d) => d.contest.id === "anpd" && EST_DATE_TIPS[d.id]
    && (d.days <= 14 || (d.id === "anpd-fim" && opens && now >= opens.date)));
}
function estMinutesByDay() {
  const map = new Map();
  estState.sessions.forEach((x) => map.set(x.date, (map.get(x.date) || 0) + x.minutes));
  return map;
}
function estMinutesOn(iso, kind) {
  return estState.sessions.filter((x) => x.date === iso && (!kind || x.kind === kind)).reduce((n, x) => n + x.minutes, 0);
}
function estWeekStart(iso) {
  return addDaysIso(iso, -((dateOfIsoSafe(iso).getDay() + 6) % 7)); // segunda
}
// Dias seguidos com a meta mínima. Hoje ainda sem cumprir não quebra a conta.
function estStreak(iso) {
  const days = estMinutesByDay();
  const met = (d) => (days.get(d) || 0) >= estState.settings.minMinutes;
  let cursor = met(iso) ? iso : addDaysIso(iso, -1);
  let n = 0;
  while (met(cursor)) { n++; cursor = addDaysIso(cursor, -1); }
  return n;
}
function estWeekStats(iso) {
  const start = estWeekStart(iso);
  const prev = addDaysIso(start, -7);
  const inRange = (from, to) => estState.sessions.filter((x) => x.date >= from && x.date <= to);
  const week = inRange(start, addDaysIso(start, 6));
  const sum = (l, k) => l.reduce((n, x) => n + x[k], 0);
  const elapsed = Math.round((dateOfIsoSafe(iso) - dateOfIsoSafe(start)) / 86400000) + 1;
  const questions = sum(week, "questions");
  return {
    minutes: sum(week, "minutes"),
    lastMinutes: sum(inRange(prev, addDaysIso(prev, 6)), "minutes"),
    average: Math.round(sum(week, "minutes") / elapsed),
    questions,
    pct: questions ? Math.round((sum(week, "correct") / questions) * 100) : null
  };
}
function estEditalStats() {
  const count = { nao: 0, andamento: 0, estudado: 0, revisado: 0 };
  EDITAL_SUBJECTS.forEach((s) => count[estProgress(s.id).status]++);
  const total = EDITAL_SUBJECTS.length;
  const studied = count.estudado + count.revisado;
  return { count, total, studied, pending: total - studied, reviewed: count.revisado, pct: Math.round((studied / total) * 100) };
}
function estDaysUntil(date, iso) {
  return Math.round((dateOfIsoSafe(date) - dateOfIsoSafe(iso || today())) / 86400000);
}
function estUpcomingDates(iso) {
  const now = iso || today();
  return estState.contests.flatMap((c) => c.dates.map((d) => ({ contest: c, ...d, days: estDaysUntil(d.date, now) })))
    .filter((d) => d.days >= 0).sort((a, b) => a.date.localeCompare(b.date));
}

// ---- Sessões ----
function estAddSession(data) {
  estState.sessions.push({ id: makeId(), createdAt: Date.now(), date: today(), ...data });
}
// Fim de um estudo: registra o tempo e atualiza o assunto.
// opts: { subjectId, kind, minutes, questions, correct, note, subs, studied, reviewed, date }
function estRegisterStudy(o) {
  estAddSession({ subjectId: o.subjectId || "", free: o.free || "", kind: o.kind, minutes: o.minutes || 0, questions: o.questions || 0, correct: o.correct || 0, note: o.note || "", date: o.date || today() });
  if (o.subjectId) {
    estStartSubject(o.subjectId);
    if (o.subs) estProgressRef(o.subjectId).doneSubs = o.subs.slice();
    if (o.reviewed) estReviewSubjectQuiet(o.subjectId);
    const status = estProgress(o.subjectId).status;
    if (o.studied && status !== "revisado") estSetStatusQuiet(o.subjectId, "estudado");
  }
  estCommit();
}
function estDeleteSession(id) {
  estState.sessions = estState.sessions.filter((x) => x.id !== id);
  estCommit();
}

// ---- Cronômetro (modo foco) ----
// Guarda o horário de início, não uma contagem: continua certo com a tela do
// celular apagada ou o app fechado.
function estFocusGet() {
  try {
    const f = JSON.parse(localStorage.getItem(EST_FOCUS_KEY) || "null");
    return f && typeof f === "object" && (!authUser || f.uid === authUser.uid) ? f : null;
  } catch { return null; }
}
function estFocusSet(f) {
  try {
    if (f) localStorage.setItem(EST_FOCUS_KEY, JSON.stringify(f));
    else localStorage.removeItem(EST_FOCUS_KEY);
  } catch {}
}
function estFocusStart(subjectId, kind) {
  estFocusSet({ uid: authUser ? authUser.uid : "", subjectId: subjectId || "", kind: kind === "revisao" ? "revisao" : "novo", date: today(), startedAt: Date.now(), banked: 0 });
  if (subjectId && kind !== "revisao") { estStartSubject(subjectId); estCommit(); }
}
function estFocusSeconds(f) {
  return Math.max(0, Math.floor((f.banked + (f.startedAt ? Date.now() - f.startedAt : 0)) / 1000));
}
function estFocusPause() {
  const f = estFocusGet();
  if (!f) return;
  if (f.startedAt) { f.banked += Date.now() - f.startedAt; f.startedAt = 0; }
  else f.startedAt = Date.now();
  estFocusSet(f);
}

// ---- Caderno de erros ----
function estSaveError(data) {
  const e = data.id && estState.errors.find((x) => x.id === data.id);
  if (e) Object.assign(e, data);
  else estState.errors.push({ ...data, id: makeId(), createdAt: today(), stage: 0, due: addDaysIso(today(), EST_REVIEW_DAYS[0]), history: [] });
  estCommit();
}
function estDeleteError(id) {
  estState.errors = estState.errors.filter((x) => x.id !== id);
  estCommit();
}
// Acertou: avança (1 → 7 → 30 → dominado). Errou: recomeça em 1 dia.
function estAnswerError(id, ok) {
  const e = estState.errors.find((x) => x.id === id);
  if (!e) return;
  e.history.push({ id: makeId(), date: today(), ok });
  e.stage = ok ? Math.min(EST_REVIEW_DAYS.length, e.stage + 1) : 0;
  e.due = e.stage >= EST_REVIEW_DAYS.length ? "" : addDaysIso(today(), EST_REVIEW_DAYS[e.stage]);
  estCommit();
}
const estErrorMastered = (e) => e.stage >= EST_REVIEW_DAYS.length;
function estDueErrors(iso) {
  const now = iso || today();
  return estState.errors.filter((e) => !estErrorMastered(e) && e.due && e.due <= now).sort((a, b) => a.due.localeCompare(b.due));
}
function estErrorStats(iso) {
  const now = iso || today();
  const by = new Map();
  estState.errors.forEach((e) => by.set(e.disciplineId, (by.get(e.disciplineId) || 0) + 1));
  return {
    total: estState.errors.length,
    pending: estState.errors.filter((e) => !estErrorMastered(e)).length,
    reviewed: estState.errors.filter((e) => e.history.length).length,
    mastered: estState.errors.filter(estErrorMastered).length,
    late: estState.errors.filter((e) => !estErrorMastered(e) && e.due && e.due < now).length,
    byDiscipline: [...by.entries()].sort((a, b) => b[1] - a[1])
  };
}

// Revisões (assuntos + erros), para o Hoje, os resumos e o calendário.
function estReviewDates() {
  const dates = [];
  estState.subjects.forEach((p) => {
    const open = p.reviews.filter((r) => !r.done).map((r) => r.due).sort();
    if (open.length) dates.push(...open);
  });
  estState.errors.forEach((e) => { if (!estErrorMastered(e) && e.due) dates.push(e.due); });
  return dates;
}
const estReviewsDueOn = (iso) => estReviewDates().filter((d) => d === iso).length;
const estReviewsLateOn = (iso) => estReviewDates().filter((d) => d < iso).length;
function estReviewsDoneOn(iso) {
  let n = 0;
  estState.subjects.forEach((p) => p.reviews.forEach((r) => { if (r.done === iso) n++; }));
  estState.errors.forEach((e) => e.history.forEach((h) => { if (h.date === iso) n++; }));
  return n;
}

// ---- Materiais ----
function estMaterialsOf(subjectId) {
  return estState.materials.filter((m) => m.subjectId === subjectId && !m.archived);
}
function estSaveMaterial(data) {
  const m = data.id && estState.materials.find((x) => x.id === data.id);
  if (m) Object.assign(m, data);
  else estState.materials.push({ id: makeId(), createdAt: today(), archived: false, ...data });
  estCommit();
}

// ---- Busca ----
function estSearch(query) {
  const words = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return EDITAL_SUBJECTS.filter((s) => {
    const hay = normalizeSearchText([s.name, EDITAL_DISCIPLINE_BY_ID.get(s.disciplineId).name, ...s.subs.map((x) => x.text)].join(" "));
    return words.every((w) => hay.includes(w));
  });
}

// ---- Migração da Biblioteca anterior (uma vez só) ----
// Copia registros, materiais e andamento do doc 10. Não escreve nem apaga nada
// lá. Os ids saem dos ids antigos, então rodar em dois aparelhos não duplica.
function estCopyFromLibrary(old) {
  const o = old || {};
  const list = (v) => (Array.isArray(v) ? v : []);
  const have = { sessions: new Set(estState.sessions.map((x) => x.id)), materials: new Set(estState.materials.map((x) => x.id)) };
  const topics = new Map(list(o.topics).map((t) => [t.id, t]));
  list(o.logs).forEach((l) => {
    const id = "m-" + l.id;
    if (have.sessions.has(id)) return;
    have.sessions.add(id);
    const topic = topics.get(l.topicId);
    estState.sessions.push({ id, date: l.date, subjectId: EDITAL_FROM_OLD_TOPIC[l.topicId] || "", free: (topic && topic.name) || l.freeText || "", kind: "novo",
      minutes: l.minutes, questions: l.questions, correct: l.correct, note: l.note, createdAt: l.createdAt });
  });
  list(o.topics).forEach((t) => {
    const subjectId = EDITAL_FROM_OLD_TOPIC[t.id] || "";
    // Um tópico antigo é só parte do assunto do edital: entra como "em andamento".
    if (subjectId && t.status && t.status !== "nao_iniciado") estStartSubject(subjectId);
    list(t.sources).forEach((s) => {
      const id = "m-" + s.id;
      if (have.materials.has(id)) return;
      have.materials.add(id);
      estState.materials.push({ id, subjectId, title: s.provisions ? `${s.name} (${s.provisions})` : s.name, url: s.url,
        note: [subjectId ? "" : "Antigo tópico: " + t.name, s.verify ? "A verificar." : "", s.note].filter(Boolean).join(" "), archived: false });
    });
  });
}
let estMigrating = false;
async function estMigrate() {
  if (estState.migrated || estMigrating || !authUser || !fsDb || !estHydrated || isOffline()) return;
  estMigrating = true;
  const uid = authUser.uid;
  try {
    const snap = await window.__fbModular.getDocFromServer(fsDoc(BIB_ROW_ID));
    if (!authUser || authUser.uid !== uid || estState.migrated) return;
    if (snap.exists()) estCopyFromLibrary(snap.data() && snap.data().data);
    // O que ficou só neste aparelho (feito sem internet) também vem.
    try { estCopyFromLibrary(JSON.parse(localStorage.getItem(BIB_STORAGE_KEY) || "null")); } catch {}
    estState.migrated = today();
    estCommit();
  } catch (error) {
    console.warn("Não foi possível copiar a biblioteca anterior agora:", error);
  } finally {
    estMigrating = false;
  }
}
