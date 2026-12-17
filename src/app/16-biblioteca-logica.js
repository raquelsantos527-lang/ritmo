// ==================== Estudos · Biblioteca · Lógica ====================
// Funções que mexem nos dados (sem HTML). A tela fica em 16-biblioteca-tela.js
// e os indicadores em 16-biblioteca-painel.js. Toda alteração termina em
// saveBib() (grava no aparelho e na nuvem) e bibAfterChange() (redesenha).

// ---- Desfazer (só a última ação destrutiva, na memória) ----
let bibUndoSnap = null;
function bibSnapshot(label) { bibUndoSnap = { label, json: JSON.stringify(bibState), ts: Date.now() }; }
// O desfazer vale por 2 minutos: depois disso voltar a cópia apagaria o que veio depois.
const bibUndoAvailable = () => Boolean(bibUndoSnap) && Date.now() - bibUndoSnap.ts < 120000;
function bibUndo() {
  if (!bibUndoAvailable()) { bibUndoSnap = null; return false; }
  bibState = normalizeBib(JSON.parse(bibUndoSnap.json));
  bibUndoSnap = null;
  saveBib();
  bibAfterChange();
  return true;
}

// Redesenha o que depende da biblioteca (só se a tela estiver aberta).
function bibAfterChange() {
  try {
    if (currentView === "studies" && typeof renderStudies === "function") {
      const scrollBefore = window.scrollY;
      renderStudies();
      if (scrollBefore > 0) window.scrollTo({ top: scrollBefore });
    }
    if (typeof renderBibToday === "function") renderBibToday();
  } catch (e) { console.warn("bibAfterChange:", e); }
}
function bibCommit() { saveBib(); bibAfterChange(); }

// ---- Consultas ----
const bibDiscipline = (id) => bibState.disciplines.find((d) => d.id === id) || null;
const bibMatter = (id) => bibState.matters.find((m) => m.id === id) || null;
const bibTopic = (id) => bibState.topics.find((t) => t.id === id) || null;
function bibDisciplineOfTopic(topic) {
  const m = topic && bibMatter(topic.matterId);
  return m ? bibDiscipline(m.disciplineId) : null;
}
function bibActiveDisciplines() { return bibState.disciplines.filter((d) => !d.archived).sort((a, b) => a.order - b.order); }
function bibMattersOf(disciplineId) { return bibState.matters.filter((m) => m.disciplineId === disciplineId).sort((a, b) => a.order - b.order); }
function bibTopicsOf(matterId) { return bibState.topics.filter((t) => t.matterId === matterId).sort((a, b) => a.order - b.order); }
function bibTopicsOfDiscipline(disciplineId) {
  const ids = new Set(bibMattersOf(disciplineId).map((m) => m.id));
  const matterOrder = new Map(bibState.matters.map((m) => [m.id, m.order]));
  return bibState.topics.filter((t) => ids.has(t.matterId))
    .sort((a, b) => (matterOrder.get(a.matterId) - matterOrder.get(b.matterId)) || (a.order - b.order));
}
function bibTopicLabel(topic) {
  const m = topic && bibMatter(topic.matterId);
  return topic ? (m ? m.name + " › " : "") + topic.name : "";
}
// Nome do bloco: tópico da biblioteca OU texto livre.
function bibBlockTitle(block) {
  const t = block.topicId && bibTopic(block.topicId);
  if (t) return t.name;
  return block.freeText || BIB_BLOCK_TYPES[block.type] || "Estudo";
}

// ---- Importar / exportar ----
const BIB_SEED_TYPE_MAP = {
  lei: "lei", artigos: "artigos", decreto: "decreto", resolucao: "resolucao", enunciado: "enunciado", guia_oficial: "guia_oficial",
  jurisprudencia: "jurisprudencia", constituicao: "constituicao", site: "site", questoes: "questoes", estudo_com_claude: "estudo_com_claude", curso: "curso"
};
const BIB_SEED_TOPIC_MAP = { proximo_da_trilha: "proximo", livre: "livre", topicos_da_semana: "semana", revisoes_pendentes: "revisoes" };

// Converte o formato do arquivo seed (disciplinas > materias > topicos > fontes)
// no formato plano da biblioteca.
function bibFromSeed(seed) {
  const out = bibEmpty();
  const c = seed.concurso;
  if (c) out.concurso = { name: c.nome, organ: c.orgao, board: c.banca, style: c.estilo_prova, note: c.observacao, editalDate: c.edital_previsto };
  (seed.disciplinas || []).forEach((d, di) => {
    out.disciplines.push({ id: d.id, name: d.nome, color: d.cor, weight: d.peso, contest: d.concurso, note: d.observacao || "", order: di });
    (d.materias || []).forEach((m, mi) => {
      out.matters.push({ id: m.id, disciplineId: d.id, name: m.nome, order: mi });
      (m.topicos || []).forEach((t, ti) => {
        out.topics.push({
          id: t.id, matterId: m.id, order: t.ordem != null ? t.ordem : ti, name: t.nome, sessions: t.sessoes_estimadas, focus: t.foco_cebraspe || "",
          sources: (t.fontes || []).map((f, fi) => ({
            id: t.id + "-f" + (fi + 1), type: BIB_SEED_TYPE_MAP[f.tipo] || "site", name: f.nome, provisions: f.dispositivos || "",
            url: f.url || "", verify: f.status === "a_verificar", note: f.obs || ""
          }))
        });
      });
    });
  });
  (seed.trilha && seed.trilha.semanas || []).forEach((w) => out.trail.push({ id: "s" + w.semana, week: w.semana, start: w.inicio, mark: w.marco || "", topicIds: w.topicos || [] }));
  ((seed.modelo_semanal && seed.modelo_semanal.blocos) || []).forEach((b, i) => out.template.push({
    id: "t" + (i + 1), day: b.dia, time: b.inicio, duration: b.duracao_min, disciplineId: b.disciplina,
    type: b.tipo, topic: BIB_SEED_TOPIC_MAP[b.topico] || "livre"
  }));
  return out;
}

// Junta `incoming` (já no formato da biblioteca) com o que existe, SEM apagar
// nem sobrescrever nada: só entra o que ainda não existe (pelo id). Assim dá
// para importar o mesmo arquivo de novo sem duplicar e sem perder o que você
// editou ou o progresso dos tópicos.
function bibMergeIn(incoming) {
  const inc = normalizeBib(incoming);
  const added = { disciplines: 0, matters: 0, topics: 0, sources: 0 };
  const addMissing = (key, counter) => {
    const have = new Set(bibState[key].map((x) => x.id));
    inc[key].forEach((x) => { if (!have.has(x.id)) { bibState[key].push(x); if (counter) added[counter]++; } });
  };
  addMissing("disciplines", "disciplines");
  addMissing("matters", "matters");
  const haveTopics = new Map(bibState.topics.map((t) => [t.id, t]));
  inc.topics.forEach((t) => {
    const cur = haveTopics.get(t.id);
    if (!cur) { bibState.topics.push(t); added.topics++; added.sources += t.sources.length; return; }
    const haveSrc = new Set(cur.sources.map((s) => s.id));
    t.sources.forEach((s) => { if (!haveSrc.has(s.id)) { cur.sources.push(s); added.sources++; } });
  });
  addMissing("trail");
  addMissing("template");
  // Cronograma pronto (ex.: feito com o Claude): o arquivo pode dizer que
  // substitui os blocos de um período. Só saem os blocos ainda NÃO feitos
  // daquele período (os feitos e seus registros ficam); dá para desfazer.
  const rep = incoming && incoming.replaceBlocks;
  const from = rep && /^\d{4}-\d{2}-\d{2}$/.test(rep.from) ? rep.from : "";
  const to = rep && /^\d{4}-\d{2}-\d{2}$/.test(rep.to) ? rep.to : "";
  added.blocks = 0; added.removedBlocks = 0;
  if (from && to && from <= to) {
    const before = bibState.blocks.length;
    const incIds = new Set(inc.blocks.map((b) => b.id)); // importar de novo não mexe no que já veio
    bibState.blocks = bibState.blocks.filter((b) => b.status === "feito" || incIds.has(b.id) || b.date < from || b.date > to);
    added.removedBlocks = before - bibState.blocks.length;
  }
  const haveBlocks = new Set(bibState.blocks.map((b) => b.id));
  inc.blocks.forEach((b) => { if (!haveBlocks.has(b.id)) { bibState.blocks.push(b); added.blocks++; } });
  if (!bibState.concurso && inc.concurso) bibState.concurso = inc.concurso;
  return added;
}

// Recebe o texto de um arquivo .json (seed ou exportação da própria biblioteca).
function bibImportText(text) {
  let data;
  try { data = JSON.parse(text); } catch { return { ok: false, error: "O arquivo não é um JSON válido." }; }
  let incoming;
  if (data && Array.isArray(data.disciplinas)) incoming = bibFromSeed(data);
  else if (data && Array.isArray(data.disciplines)) incoming = data;
  else if (data && data.biblioteca && Array.isArray(data.biblioteca.disciplines)) incoming = data.biblioteca;
  else return { ok: false, error: "Não reconheci este arquivo. Use o seed da biblioteca ou uma exportação do Ritmo." };
  bibSnapshot("importação");
  const added = bibMergeIn(incoming);
  bibCommit();
  return { ok: true, added };
}

function bibExportObject() {
  return { app: "Ritmo", tipo: "biblioteca", versao: 1, exportedAt: new Date().toISOString(), biblioteca: JSON.parse(JSON.stringify(normalizeBib(bibState))) };
}

// ---- Zerar tudo (recomeçar do zero, ex.: quando sai o edital) ----
// Apaga disciplinas, matérias, tópicos, fontes, blocos, registros, modelo
// semanal, trilha e dados do concurso. Só os ajustes únicos já feitos
// (migrations) ficam, para não rodarem de novo. Dá para desfazer por 2 minutos;
// a tela baixa uma exportação antes de chamar isto.
function bibResetAll() {
  bibSnapshot("biblioteca zerada");
  const migrations = bibState.migrations.slice();
  bibState = bibEmpty();
  bibState.migrations = migrations;
  bibCommit();
}

// ---- Disciplinas, matérias, tópicos, fontes ----
function bibSaveDiscipline(data) {
  const d = data.id && bibDiscipline(data.id);
  if (d) Object.assign(d, data);
  else bibState.disciplines.push({ id: makeId(), order: bibState.disciplines.length, ...data });
  bibCommit();
}
function bibDeleteDiscipline(id) {
  const d = bibDiscipline(id);
  if (!d) return;
  bibSnapshot("exclusão de “" + d.name + "”");
  const mIds = new Set(bibMattersOf(id).map((m) => m.id));
  bibState.topics = bibState.topics.filter((t) => !mIds.has(t.matterId));
  bibState.matters = bibState.matters.filter((m) => m.disciplineId !== id);
  bibState.disciplines = bibState.disciplines.filter((x) => x.id !== id);
  // Blocos e registros antigos ficam (viram texto livre) para não perder histórico.
  bibState.blocks.forEach((b) => { if (b.disciplineId === id) { b.disciplineId = ""; } });
  bibState.logs.forEach((l) => { if (l.disciplineId === id) { l.disciplineId = ""; } });
  bibCommit();
}
function bibSaveMatter(data) {
  const m = data.id && bibMatter(data.id);
  if (m) Object.assign(m, data);
  else bibState.matters.push({ id: makeId(), order: bibMattersOf(data.disciplineId).length, ...data });
  bibCommit();
}
function bibDeleteMatter(id) {
  const m = bibMatter(id);
  if (!m) return;
  bibSnapshot("exclusão de “" + m.name + "”");
  bibState.topics = bibState.topics.filter((t) => t.matterId !== id);
  bibState.matters = bibState.matters.filter((x) => x.id !== id);
  bibCommit();
}
function bibSaveTopic(data) {
  const t = data.id && bibTopic(data.id);
  if (t) Object.assign(t, data);
  else bibState.topics.push({ id: makeId(), order: bibTopicsOf(data.matterId).length, status: "nao_iniciado", sources: [], reviews: [], ...data });
  bibCommit();
}
function bibDeleteTopic(id) {
  const t = bibTopic(id);
  if (!t) return;
  bibSnapshot("exclusão de “" + t.name + "”");
  bibState.topics = bibState.topics.filter((x) => x.id !== id);
  // Blocos que apontavam para ele passam a texto livre.
  bibState.blocks.forEach((b) => { if (b.topicId === id) { b.freeText = b.freeText || t.name; b.topicId = ""; } });
  bibCommit();
}
function bibSetTopicStatus(id, status) {
  const t = bibTopic(id);
  if (!t || !BIB_TOPIC_STATUS[status]) return;
  t.status = status;
  if (status === "revisado" || status === "dominado") t.lastReview = today();
  bibCommit();
}
function bibSaveSource(topicId, data) {
  const t = bibTopic(topicId);
  if (!t) return;
  const s = data.id && t.sources.find((x) => x.id === data.id);
  if (s) Object.assign(s, data);
  else t.sources.push({ id: topicId + "-f" + Date.now().toString(36), ...data });
  bibCommit();
}
function bibDeleteSource(topicId, sourceId) {
  const t = bibTopic(topicId);
  if (!t) return;
  bibSnapshot("exclusão de uma fonte");
  t.sources = t.sources.filter((s) => s.id !== sourceId);
  bibCommit();
}

// ---- Busca (lei, artigo, palavra) ----
function bibSearch(query) {
  const q = normalizeSearchText(query);
  if (!q) return [];
  const words = q.split(/\s+/).filter(Boolean);
  const hits = [];
  bibState.topics.forEach((t) => {
    const m = bibMatter(t.matterId);
    const d = m && bibDiscipline(m.disciplineId);
    const hay = normalizeSearchText([
      t.name, t.focus, m && m.name, d && d.name,
      ...t.sources.map((s) => [s.name, s.provisions, s.note, BIB_SOURCE_TYPES[s.type]].join(" "))
    ].join(" "));
    if (words.every((w) => hay.includes(w))) hits.push(t);
  });
  return hits.slice(0, 80);
}

// ---- Blocos do cronograma ----
function bibWeekStart(iso) {
  const d = dateOfIsoSafe(iso);
  const back = (d.getDay() + 6) % 7; // segunda = 0
  return addDaysIso(iso, -back);
}
// Próximo tópico ainda não estudado da disciplina: segue a trilha e depois a
// ordem da biblioteca; ignora os que já estão em outro bloco pendente.
function bibNextTopic(disciplineId, skipIds) {
  const skip = new Set(skipIds || []);
  bibState.blocks.forEach((b) => { if (b.status !== "feito" && b.topicId) skip.add(b.topicId); });
  const all = bibTopicsOfDiscipline(disciplineId);
  const trailOrder = [];
  bibState.trail.slice().sort((a, b) => a.week - b.week).forEach((w) => w.topicIds.forEach((id) => trailOrder.push(id)));
  const rank = new Map(trailOrder.map((id, i) => [id, i]));
  const sorted = all.slice().sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 1e6) - (rank.has(b.id) ? rank.get(b.id) : 1e6));
  return sorted.find((t) => t.status === "nao_iniciado" && !skip.has(t.id)) || null;
}
function bibSaveBlock(data) {
  const b = data.id && bibState.blocks.find((x) => x.id === data.id);
  if (b) Object.assign(b, data);
  else bibState.blocks.push({ id: makeId(), status: "pendente", type: "teoria", duration: 60, ...data });
  bibCommit();
}
function bibDeleteBlock(id) {
  const b = bibState.blocks.find((x) => x.id === id);
  if (!b) return;
  bibSnapshot("exclusão do bloco");
  bibState.blocks = bibState.blocks.filter((x) => x.id !== id);
  // Registro gerado por este bloco continua (é histórico), só perde o vínculo.
  bibState.logs.forEach((l) => { if (l.blockId === id) l.blockId = ""; });
  bibCommit();
}
function bibDuplicateBlock(id, date) {
  const b = bibState.blocks.find((x) => x.id === id);
  if (!b) return;
  bibState.blocks.push({ ...b, id: makeId(), date: date || b.date, status: "pendente", logId: "", tplId: "" });
  bibCommit();
}
function bibPostponeBlock(id, date) {
  const b = bibState.blocks.find((x) => x.id === id);
  if (!b) return;
  b.status = "adiado";
  if (date) { b.date = date; b.status = "pendente"; }
  bibCommit();
}
// Cria os blocos de uma semana (segunda a domingo) a partir do modelo semanal.
// Não repete blocos já gerados. Devolve quantos criou.
//
// Um tópico novo por dia: se o modelo tem mais de um bloco "próximo tópico" no
// mesmo dia, entra só um, alternando de semana em semana (assim nenhuma
// disciplina fica para trás). O bloco de revisões puxa o tópico mais fraco
// (abaixo de 80% de acerto) que ainda não está em outro bloco.
function bibGenerateWeek(weekStartIso) {
  const start = bibWeekStart(weekStartIso);
  const used = [];
  let n = 0;
  const weekNumber = Math.floor(dateOfIsoSafe(start).getTime() / (7 * 86400000));
  const active = new Set(bibActiveDisciplines().map((d) => d.id));
  const nextByDay = new Map();
  bibState.template.forEach((tpl) => {
    if (tpl.topic !== "proximo" || (tpl.disciplineId && !active.has(tpl.disciplineId))) return;
    nextByDay.set(tpl.day, (nextByDay.get(tpl.day) || []).concat(tpl.id));
  });
  const weakDone = new Set(bibState.blocks.filter((b) => b.status !== "feito" && b.topicId).map((b) => b.topicId));
  bibState.template.forEach((tpl) => {
    if (tpl.disciplineId && !active.has(tpl.disciplineId)) return;
    const date = addDaysIso(start, BIB_WEEKDAYS.indexOf(tpl.day) === 0 ? 6 : BIB_WEEKDAYS.indexOf(tpl.day) - 1);
    if (bibState.blocks.some((b) => b.tplId === tpl.id && b.date === date)) return;
    if (tpl.topic === "proximo") {
      const sameDay = nextByDay.get(tpl.day) || [];
      if (sameDay.length > 1 && sameDay[weekNumber % sameDay.length] !== tpl.id) return;
    }
    const block = { id: makeId(), date, time: tpl.time, duration: tpl.duration, disciplineId: tpl.disciplineId, type: tpl.type, status: "pendente", topicId: "", freeText: "", note: "", tplId: tpl.id };
    if (tpl.topic === "proximo") {
      const t = bibNextTopic(tpl.disciplineId, used);
      if (t) { block.topicId = t.id; used.push(t.id); }
    } else if (tpl.topic === "semana") block.freeText = "Questões dos tópicos da semana";
    else if (tpl.topic === "revisoes") {
      const weak = bibWeakTopics().find((w) => !used.includes(w.topic.id) && !weakDone.has(w.topic.id));
      if (weak) {
        const disc = bibDisciplineOfTopic(weak.topic);
        block.topicId = weak.topic.id;
        block.disciplineId = disc ? disc.id : block.disciplineId;
        block.type = "revisao";
        block.note = `Reforço: ${weak.acc.pct}% de acerto na última vez (meta ${BIB_TARGET_PCT}%).`;
        used.push(weak.topic.id);
      } else block.freeText = "Revisões pendentes";
    }
    bibState.blocks.push(block);
    n++;
  });
  if (n) bibCommit();
  return n;
}

// ---- Concluir bloco → registro + progresso do tópico ----
function bibScheduleReviews(topic, fromIso) {
  if (topic.reviews.length) return;
  topic.reviews = BIB_REVIEW_DAYS.map((d) => ({ id: "r" + d, days: d, due: addDaysIso(fromIso, d), done: "" }));
}
// opts: { minutes, questions, correct, note, topicStatus }
function bibCompleteBlock(blockId, opts) {
  const b = bibState.blocks.find((x) => x.id === blockId);
  if (!b) return null;
  const o = opts || {};
  const log = {
    id: b.logId && bibState.logs.some((l) => l.id === b.logId) ? b.logId : makeId(),
    date: b.date <= today() ? b.date : today(),
    blockId: b.id, disciplineId: b.disciplineId, topicId: b.topicId, freeText: b.topicId ? "" : bibBlockTitle(b),
    minutes: o.minutes != null ? o.minutes : b.duration,
    questions: o.questions || 0, correct: o.correct || 0, note: o.note || "", createdAt: Date.now()
  };
  const existing = bibState.logs.findIndex((l) => l.id === log.id);
  if (existing >= 0) bibState.logs[existing] = { ...bibState.logs[existing], ...log, createdAt: bibState.logs[existing].createdAt };
  else bibState.logs.push(log);
  b.status = "feito";
  b.logId = log.id;
  const t = b.topicId && bibTopic(b.topicId);
  if (t) {
    t.lastStudied = log.date;
    if (o.topicStatus && BIB_TOPIC_STATUS[o.topicStatus]) t.status = o.topicStatus;
    else if (t.status === "nao_iniciado") t.status = "em_estudo";
    if (t.status === "revisado" || t.status === "dominado") t.lastReview = log.date;
    if (b.type !== "revisao") bibScheduleReviews(t, log.date);
    if (log.questions > 0) log.accuracy = bibApplyAccuracy(t);
  }
  bibCommit();
  return log;
}
// Desmarcar um bloco feito: tira o registro gerado por ele e volta para pendente.
function bibReopenBlock(blockId) {
  const b = bibState.blocks.find((x) => x.id === blockId);
  if (!b) return;
  bibSnapshot("desmarcar bloco");
  bibState.logs = bibState.logs.filter((l) => l.id !== b.logId);
  b.logId = "";
  b.status = "pendente";
  bibCommit();
}
function bibSaveLog(data) {
  const l = data.id && bibState.logs.find((x) => x.id === data.id);
  if (l) Object.assign(l, data);
  else bibState.logs.push({ id: makeId(), createdAt: Date.now(), date: today(), ...data });
  const t = data.topicId && bibTopic(data.topicId);
  if (t && data.questions > 0) bibApplyAccuracy(t);
  bibCommit();
}
function bibDeleteLog(id) {
  const l = bibState.logs.find((x) => x.id === id);
  if (!l) return;
  bibSnapshot("exclusão do registro");
  bibState.logs = bibState.logs.filter((x) => x.id !== id);
  bibState.blocks.forEach((b) => { if (b.logId === id) { b.logId = ""; b.status = "pendente"; } });
  bibCommit();
}

// ---- Revisões espaçadas dos tópicos ----
function bibDueReviews(iso) {
  const now = iso || today();
  const out = [];
  bibState.topics.forEach((t) => t.reviews.forEach((rv) => { if (!rv.done && rv.due <= now) out.push({ topic: t, review: rv }); }));
  return out.sort((a, b) => a.review.due.localeCompare(b.review.due));
}
// Contagens das revisões para o Hoje, o resumo da manhã e o fechamento do dia.
function bibReviewCount(test) {
  let n = 0;
  bibState.topics.forEach((t) => t.reviews.forEach((rv) => { if (test(rv)) n++; }));
  return n;
}
const bibReviewsDueOn = (iso) => bibReviewCount((rv) => !rv.done && rv.due === iso);
const bibReviewsLateOn = (iso) => bibReviewCount((rv) => !rv.done && rv.due && rv.due < iso);
const bibReviewsDoneOn = (iso) => bibReviewCount((rv) => rv.done === iso);
// opts: { questions, correct, minutes } (opcional). Com questões, vira um
// registro e entra na regra dos 80%.
function bibDoReview(topicId, reviewId, opts) {
  const t = bibTopic(topicId);
  const rv = t && t.reviews.find((x) => x.id === reviewId);
  if (!rv) return null;
  const o = opts || {};
  rv.done = today();
  t.lastReview = today();
  if (t.status === "em_estudo" || t.status === "nao_iniciado") t.status = "revisado";
  let result = null;
  if (o.questions > 0) {
    const disc = bibDisciplineOfTopic(t);
    bibState.logs.push({ id: makeId(), date: today(), blockId: "", disciplineId: disc ? disc.id : "", topicId: t.id, freeText: "",
      minutes: o.minutes || 0, questions: o.questions, correct: Math.min(o.questions, o.correct || 0), note: "Revisão", createdAt: Date.now() });
    result = bibApplyAccuracy(t);
  }
  bibCommit();
  return result;
}

// ---- Acerto das questões: meta de 80% ----
// Abaixo de 80% o tópico ganha uma revisão de reforço em 3 dias (id "f1",
// "f2"...). Para não repetir para sempre, no máximo 3 reforços seguidos; depois
// disso ele entra no ciclo semanal das mais fracas (bloco de revisões do
// modelo). Ao chegar a 80%, os reforços saem e fica só o calendário normal.
const BIB_TARGET_PCT = 80;
const BIB_REINFORCE_DAYS = 3;
const BIB_REINFORCE_MAX = 3;
const bibIsReinforce = (rv) => /^f\d+$/.test(rv.id);
function bibPct(questions, correct) {
  return questions > 0 ? Math.round((Math.min(correct, questions) / questions) * 100) : null;
}
// Último registro com questões do tópico (é ele que diz se já chegou a 80%).
function bibTopicAccuracy(topicId) {
  let last = null;
  bibState.logs.forEach((l) => {
    if (l.topicId !== topicId || !(l.questions > 0)) return;
    if (!last || l.date > last.date || (l.date === last.date && l.createdAt >= last.createdAt)) last = l;
  });
  return last ? { pct: bibPct(last.questions, last.correct), questions: last.questions, correct: last.correct, date: last.date } : null;
}
// Acerto da matéria: soma do último registro de cada tópico dela.
function bibMatterAccuracy(matterId) {
  let questions = 0, correct = 0, weak = 0, topics = 0;
  bibTopicsOf(matterId).forEach((t) => {
    const acc = bibTopicAccuracy(t.id);
    if (!acc) return;
    topics++;
    questions += acc.questions;
    correct += acc.correct;
    if (acc.pct < BIB_TARGET_PCT) weak++;
  });
  return topics ? { pct: bibPct(questions, correct), questions, correct, weak, topics } : null;
}
// Tópicos abaixo da meta, do mais fraco para o menos fraco.
function bibWeakTopics() {
  const active = new Set(bibActiveDisciplines().map((d) => d.id));
  return bibState.topics.map((topic) => ({ topic, acc: bibTopicAccuracy(topic.id) }))
    .filter((x) => x.acc && x.acc.pct < BIB_TARGET_PCT && active.has((bibDisciplineOfTopic(x.topic) || {}).id))
    .sort((a, b) => a.acc.pct - b.acc.pct || a.acc.date.localeCompare(b.acc.date));
}
// Devolve "ok" (meta batida), "again" (reforço marcado), "pending" (já há um
// reforço por fazer) ou "max" (chegou ao limite de reforços seguidos).
function bibApplyAccuracy(topic) {
  const acc = bibTopicAccuracy(topic.id);
  if (!acc) return null;
  const reinforce = topic.reviews.filter(bibIsReinforce);
  if (acc.pct >= BIB_TARGET_PCT) {
    topic.reviews = topic.reviews.filter((rv) => !bibIsReinforce(rv));
    return { state: "ok", pct: acc.pct };
  }
  if (reinforce.some((rv) => !rv.done)) return { state: "pending", pct: acc.pct };
  if (reinforce.length >= BIB_REINFORCE_MAX) return { state: "max", pct: acc.pct };
  const n = reinforce.length + 1;
  topic.reviews.push({ id: "f" + n, days: BIB_REINFORCE_DAYS, due: addDaysIso(today(), BIB_REINFORCE_DAYS), done: "" });
  return { state: "again", pct: acc.pct, due: addDaysIso(today(), BIB_REINFORCE_DAYS) };
}
function bibAccuracyMessage(result) {
  if (!result) return "";
  if (result.state === "ok") return `Acerto de ${result.pct}%: meta de ${BIB_TARGET_PCT}% batida.`;
  if (result.state === "again") return `Acerto de ${result.pct}%: abaixo de ${BIB_TARGET_PCT}%, o tópico volta em ${BIB_REINFORCE_DAYS} dias.`;
  if (result.state === "pending") return `Acerto de ${result.pct}%: o reforço que já está marcado continua.`;
  return `Acerto de ${result.pct}%: ele entra no ciclo das mais fracas da semana.`;
}

// ---- Ajustes únicos na biblioteca ----
// dez/2026: Inglês e Programação saem dos estudos. As disciplinas ficam
// arquivadas (registros e tópicos continuam), saem do modelo da semana e os
// blocos futuros ainda não feitos delas são apagados.
const BIB_MIGRATION_NO_EN_PROG = "2026-12-sem-ingles-programacao";
function bibMigrate() {
  if (bibState.migrations.includes(BIB_MIGRATION_NO_EN_PROG)) return false;
  const gone = new Set(bibState.disciplines
    .filter((d) => ["ingles", "programacao"].includes(normalizeSearchText(d.name).trim()))
    .map((d) => d.id));
  gone.forEach((id) => { const d = bibDiscipline(id); if (d) d.archived = true; });
  bibState.template = bibState.template.filter((tpl) => !gone.has(tpl.disciplineId));
  const now = today();
  bibState.blocks = bibState.blocks.filter((b) => !(gone.has(b.disciplineId) && b.status !== "feito" && b.date >= now));
  bibState.migrations.push(BIB_MIGRATION_NO_EN_PROG);
  return true;
}
