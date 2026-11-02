// ==================== Estudos · Cronograma · edital oficial ====================
// Quando o edital de uma prova do cronograma sair, ele é analisado em Provas ›
// Editais (como qualquer edital) e, em Cronograma › Editar, troca o simulado
// sem perder o que já foi feito:
// - tema do oficial parecido com um do simulado: o assunto continua o mesmo,
//   com leitura, questões e revisões. O tema do oficial guarda em `aka` o
//   título do assunto, para o cronograma reconhecer os dois nomes;
// - tema novo: vira assunto e entra na fila;
// - tema que saiu: o assunto pendente sai (ou passa para a outra prova, se
//   cair nela); o já começado ou concluído fica.
// No fim, a fila dos temas pendentes é refeita com as prioridades do oficial.
let scheduleSwap = null; // { planId, editalId } com a troca aberta em Editar

const EDITAL_MATCH_MIN = 0.5;
const EDITAL_STOPWORDS = new Set("das dos para com sem por pela pelo nas nos uma que art arts lei leis sobre entre suas seus".split(" "));

function editalWords(title) {
  return new Set(normalizeSearchText(title).split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !EDITAL_STOPWORDS.has(w))
    .map((w) => (w.length > 4 ? w.replace(/s$/, "") : w)));
}
// Parecença de dois temas (0 a 1): palavras em comum, com um empurrão quando
// são da mesma matéria.
function editalTopicSimilarity(a, b) {
  if (normalizeSearchText(a.title) === normalizeSearchText(b.title)) return 1;
  const x = editalWords(a.title), y = editalWords(b.title);
  if (!x.size || !y.size) return 0;
  let common = 0;
  x.forEach((w) => { if (y.has(w)) common++; });
  const sameSubject = normalizeSearchText(a.subject) === normalizeSearchText(b.subject);
  return Math.min(1, (2 * common) / (x.size + y.size) + (sameSubject ? 0.15 : 0));
}
// Casa os temas, um para um, do par mais parecido para o menos.
function editalMatchTopics(oldTopics, newTopics) {
  const pairs = [];
  oldTopics.forEach((o, i) => newTopics.forEach((n, j) => {
    const score = editalTopicSimilarity(o, n);
    if (score >= EDITAL_MATCH_MIN) pairs.push({ i, j, score });
  }));
  pairs.sort((a, b) => b.score - a.score || a.i - b.i || a.j - b.j);
  const usedOld = new Set(), usedNew = new Set(), out = new Map();
  pairs.forEach(({ i, j }) => {
    if (usedOld.has(i) || usedNew.has(j)) return;
    usedOld.add(i); usedNew.add(j);
    out.set(j, i);
  });
  return out; // índice no oficial -> índice no simulado
}

// Editais que podem entrar no lugar: os analisados que nenhuma prova do
// cronograma usa.
function scheduleSwapCandidates(sched = studiesState.schedule) {
  const used = new Set(sched.tracks.map((t) => t.editalId));
  return studiesState.editalHistory.filter((h) => !used.has(h.id) && h.topics.length);
}

// O que a troca faria, sem mudar nada.
function scheduleSwapPlan(planId, editalId, sched = studiesState.schedule) {
  const track = sched && sched.tracks.find((t) => t.planId === planId);
  const official = studiesState.editalHistory.find((h) => h.id === editalId);
  const current = track && mixEditalOf(track);
  if (!track || !official || !current) return null;
  const key = (t) => normalizeSearchText(t.aka || t.title);
  const tasks = mixScheduleTasks(sched);
  const taskOf = (topic) => tasks.find((t) => normalizeSearchText(t.title) === key(topic)) || null;
  const matches = editalMatchTopics(current.topics, official.topics);
  const same = [], added = [];
  official.topics.forEach((topic, j) => {
    if (matches.has(j)) {
      const old = current.topics[matches.get(j)];
      same.push({ topic, old, task: taskOf(old) });
    } else {
      added.push({ topic, task: tasks.find((t) => normalizeSearchText(t.title) === normalizeSearchText(topic.title)) || null });
    }
  });
  const matchedOld = new Set(matches.values());
  const others = mixTracks(sched).filter((t) => t.planId !== planId);
  const removed = current.topics.filter((_, i) => !matchedOld.has(i)).map((old) => {
    const task = taskOf(old);
    const other = others.find((t) => mixTitleSet(t).has(key(old))) || null;
    const started = Boolean(task && (task.done || flowStarted(task)));
    return { old, task, other, keep: !task || started || Boolean(other) || task.planId !== planId };
  });
  return { track, official, current, same, added, removed };
}

function applyScheduleSwap(planId, editalId) {
  const sched = studiesState.schedule;
  const plan = scheduleSwapPlan(planId, editalId, sched);
  if (!plan) return null;
  const { track, official } = plan;
  // Temas iguais: o oficial passa a reconhecer o nome do assunto.
  plan.same.forEach(({ topic, old }) => {
    const name = old.aka || old.title;
    if (normalizeSearchText(name) !== normalizeSearchText(topic.title)) topic.aka = name;
    topic.added = true;
  });
  // Temas novos: viram assuntos pendentes (a fila os põe no lugar).
  let created = 0;
  plan.added.forEach(({ topic, task }) => {
    topic.added = true;
    if (task) return;
    studiesState.tasks.push({
      id: makeId(), title: topic.title, subject: ensureStudySubject(topic.subject), date: today(), done: false,
      createdAt: Date.now(), planId, reviewTopicId: "", stages: editalTopicStages(topic.title)
    });
    created++;
  });
  // Temas que saíram: o pendente sai ou passa para a outra prova.
  let dropped = 0;
  const drop = new Set();
  plan.removed.forEach(({ task, other, keep }) => {
    if (!task || task.planId !== planId) return;
    if (other && !task.done) task.planId = other.planId;
    else if (!keep) { drop.add(task.id); dropped++; }
  });
  studiesState.tasks = studiesState.tasks.filter((t) => !drop.has(t.id));
  // A prova, o plano e o cronograma passam a usar o oficial.
  track.editalId = official.id;
  const exam = studyLibState.exams.find((e) => e.id === track.examId);
  if (exam) exam.editalId = official.id;
  (studiesState.studyPlans || []).forEach((p) => { if (p.id === planId) p.editalId = official.id; });
  saveStudyLib();
  mixRequeue(sched); // refaz a fila com as prioridades do oficial e salva
  return { kept: plan.same.length, created, dropped };
}

function scheduleSwapHtml() {
  if (!scheduleSwap) return "";
  const sched = studiesState.schedule;
  const track = sched.tracks.find((t) => t.planId === scheduleSwap.planId);
  if (!track) return "";
  const candidates = scheduleSwapCandidates(sched);
  const head = `<div class="cr-edit-head"><strong>Edital oficial · ${escapeHtml(track.short)}</strong><small>troca o simulado sem perder o que foi feito</small></div>`;
  const cancel = `<button type="button" class="exam-link" data-cr-swap-cancel>Cancelar</button>`;
  if (!candidates.length) {
    return `<section class="cr-edit-track cr-swap">${head}
      <p class="cr-note">Primeiro analise o edital oficial em Provas › Editais (anexe o PDF ou cole o texto). Depois volte aqui para trocar.</p>
      <div class="cr-links"><button type="button" class="hj-btn primary" data-cr-edital>Analisar o edital oficial</button>${cancel}</div>
    </section>`;
  }
  const label = (h) => [h.short || h.examName || "Edital", h.banca, formatShortDateBR(toIsoDate(new Date(h.analyzedAt))), plural(h.topics.length, "tema", "temas")].filter(Boolean).join(" · ");
  const select = `<label class="cr-swap-pick">Edital oficial analisado
      <select data-cr-swap-select><option value="">Escolha…</option>${candidates.map((h) => `<option value="${escapeHtml(h.id)}"${h.id === scheduleSwap.editalId ? " selected" : ""}>${escapeHtml(label(h))}</option>`).join("")}</select>
    </label>`;
  const plan = scheduleSwap.editalId ? scheduleSwapPlan(track.planId, scheduleSwap.editalId, sched) : null;
  if (!plan) return `<section class="cr-edit-track cr-swap">${head}${select}<div class="cr-links">${cancel}</div></section>`;
  const renamed = plan.same.filter(({ topic, old }) => normalizeSearchText(topic.title) !== normalizeSearchText(old.aka || old.title));
  const goes = plan.removed.filter((r) => r.task && r.task.planId === track.planId && !r.keep);
  const moves = plan.removed.filter((r) => r.task && r.task.planId === track.planId && r.other && !r.task.done);
  const stays = plan.removed.filter((r) => r.task && r.task.planId === track.planId && r.keep && !r.other);
  const list = (items, fn) => `<ul class="cr-swap-list">${items.map((x) => `<li>${fn(x)}</li>`).join("")}</ul>`;
  const part = (title, items, fn, open = false) => items.length ? `<details${open ? " open" : ""}><summary>${title}</summary>${list(items, fn)}</details>` : "";
  return `<section class="cr-edit-track cr-swap">${head}${select}
    <ul class="cr-swap-sum">
      <li><b>${plan.same.length}</b> ${plan.same.length === 1 ? "tema continua" : "temas continuam"} com o que você já fez${renamed.length ? ` (${renamed.length} com outro nome no oficial)` : ""}</li>
      <li><b>${plan.added.length}</b> ${plan.added.length === 1 ? "tema novo entra" : "temas novos entram"} na fila</li>
      <li><b>${goes.length}</b> ${goes.length === 1 ? "tema pendente sai" : "temas pendentes saem"}${moves.length ? `; ${moves.length} ${moves.length === 1 ? "passa" : "passam"} para a outra prova` : ""}${stays.length ? `; ${stays.length} já ${stays.length === 1 ? "começado fica" : "começados ficam"}` : ""}</li>
    </ul>
    ${part("Temas novos", plan.added, ({ topic }) => `${escapeHtml(topic.title)} <small>${escapeHtml(topic.subject)} · ${escapeHtml(topic.priority)}</small>`, true)}
    ${part("Com outro nome no oficial", renamed, ({ topic, old }) => `${escapeHtml(old.aka || old.title)} <small>→ ${escapeHtml(topic.title)}</small>`)}
    ${part("Saem do cronograma", goes, ({ old }) => escapeHtml(old.aka || old.title))}
    ${part("Saíram do edital, mas ficam", [...moves, ...stays], (r) => `${escapeHtml(r.old.aka || r.old.title)} <small>${r.other && !r.task.done ? "passa para " + escapeHtml(r.other.short) : "já começado"}</small>`)}
    <p class="cr-note">A fila dos temas pendentes é refeita com as prioridades do oficial. Ajuste a data da prova em Provas, se mudou.</p>
    <div class="cr-links"><button type="button" class="hj-btn primary" data-cr-swap-apply>Trocar pelo oficial</button>${cancel}</div>
  </section>`;
}
