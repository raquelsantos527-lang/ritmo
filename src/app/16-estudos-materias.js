// ==================== Estudos · Matérias ====================
// Painel por matéria: quantos assuntos estão em cada parada da trilha
// (Conhecimento, Reconhecimento, Solidificação, em revisão, dominado), revisões
// atrasadas, como foram as revisões e julgados. Tocar numa matéria mostra os
// assuntos em colunas. Só lê os dados de Tarefas, Revisões e Jurisprudência.
const SUBJECT_COLUMNS = [
  ["k", "Conhecimento"],
  ["r", "Reconhecimento"],
  ["s", "Solidificação"],
  ["v", "Em revisão"],
  ["d", "Dominado"]
];
let subjectsPanelEdital = "";
let subjectsPanelOpen = "";

function subjectColumn(trail) {
  if (trail.kind === "stage") return trail.stageIndex;
  if (trail.kind === "ready") return 2;
  return trail.kind === "review" ? 3 : 4;
}

function studySubjectGroups() {
  const map = new Map();
  const group = (name) => {
    const key = (name || "").trim() || "Sem matéria";
    const found = [...map.keys()].find((k) => k.toLowerCase() === key.toLowerCase());
    if (found) return map.get(found);
    const g = { name: key, items: [] };
    map.set(key, g);
    return g;
  };
  studiesState.subjects.forEach((s) => group(s.name));
  const linked = new Set();
  studiesState.tasks.forEach((task) => {
    const topic = studyTaskReviewTopic(task);
    if (topic) linked.add(topic.id);
    const trail = studyTrail(task, topic);
    group(studiesSubjectName(task.subject)).items.push({ title: task.title, task, topic, trail, col: subjectColumn(trail) });
  });
  studiesState.reviewTopics.forEach((topic) => {
    if (linked.has(topic.id)) return;
    const trail = studyTrail(null, topic);
    group(topic.subject).items.push({ title: topic.title, task: null, topic, trail, col: subjectColumn(trail) });
  });
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

function subjectStats(group) {
  const now = today();
  const counts = SUBJECT_COLUMNS.map(() => 0);
  let overdue = 0, graded = 0, good = 0, bad = 0;
  group.items.forEach((item) => {
    counts[item.col]++;
    (item.topic ? item.topic.reviews : []).forEach((r) => {
      if (!r.done && r.dueDate && r.dueDate < now) overdue++;
      if (r.done && r.grade) { graded++; if (r.grade === "bem") good++; if (r.grade === "mal") bad++; }
    });
  });
  const key = normalizeSearchText(group.name);
  const juris = studyLibState.jurisprudence.filter((j) => normalizeSearchText(j.subject) === key).length;
  const total = group.items.length;
  const accuracy = studyAccuracy(group.items.filter((i) => i.task).map((i) => i.task));
  const status = !total ? ["muted", "Sem assuntos"]
    : overdue ? ["warn", overdue === 1 ? "1 revisão atrasada" : overdue + " revisões atrasadas"]
    : counts[0] === total ? ["amber", "Só começou"]
    : counts[4] === total ? ["ok", "Tudo dominado"]
    : ["ok", "Em dia"];
  return { counts, total, overdue, graded, good, bad, juris, status, accuracy };
}

function subjectEditalFilter(groups) {
  const edital = studiesState.editalHistory.find((h) => h.id === subjectsPanelEdital);
  if (!edital) return { groups, edital: null, covered: 0 };
  const titles = new Set(edital.topics.map((t) => normalizeSearchText(t.title)));
  const inTrail = new Set();
  const filtered = groups.map((g) => {
    const items = g.items.filter((item) => titles.has(normalizeSearchText(item.title)));
    items.forEach((item) => inTrail.add(normalizeSearchText(item.title)));
    return { ...g, items };
  }).filter((g) => g.items.length);
  return { groups: filtered, edital, covered: inTrail.size };
}

function renderSubjectsPanel() {
  const panel = $("#studiesPanelSubjects");
  if (!panel) return;
  const all = studySubjectGroups();
  const { groups, edital, covered } = subjectEditalFilter(all);
  const editais = studiesState.editalHistory.filter((h) => h.topics.length);
  if (subjectsPanelEdital && !edital) subjectsPanelEdital = "";
  const chip = (id, label) => `<button type="button" class="subj-filter${subjectsPanelEdital === id ? " active" : ""}" data-subj-edital="${escapeHtml(id)}">${escapeHtml(label)}</button>`;
  const legend = `<div class="subj-legend">${SUBJECT_COLUMNS.map(([k, label]) => `<span class="lg-${k}">${label}</span>`).join("")}</div>`;
  const head = `
    <div class="studies-top">
      <div class="studies-brand">
        <span class="studies-r lg">r</span>
        <div>
          <h2>Matérias</h2>
          <p>Onde cada assunto está na trilha: etapas, revisões e dominados.</p>
        </div>
      </div>
    </div>
    ${editais.length ? `<div class="subj-filters" role="group" aria-label="Filtrar por edital">${chip("", "Todas")}${editais.map((h) => chip(h.id, (h.short ? "🔥 " + h.short : editalDisplayName(h)))).join("")}</div>` : ""}`;

  const open = subjectsPanelOpen && groups.find((g) => g.name === subjectsPanelOpen);
  if (open) { panel.innerHTML = head + renderSubjectDetail(open); return; }
  subjectsPanelOpen = "";

  if (!all.some((g) => g.items.length)) {
    panel.innerHTML = head + `<div class="empty-state"><span>🗂️</span><h3>Nenhum assunto ainda</h3><p>Crie tarefas de estudo (ou adicione os temas de um edital) e elas aparecem aqui, separadas por matéria.</p></div>`;
    return;
  }
  const coverage = edital
    ? `<p class="subj-coverage"><b>${covered}</b> de ${edital.topics.length} temas de ${escapeHtml(edital.short || editalDisplayName(edital))} já estão na trilha.${covered < edital.topics.length ? ` <button type="button" class="juris-link" data-subj-open-edital="${escapeHtml(edital.id)}">Ver o edital</button>` : ""}</p>`
    : "";
  const rows = groups.map((g) => {
    const st = subjectStats(g);
    const bar = st.total
      ? `<div class="subj-funnel" aria-hidden="true">${st.counts.map((c, i) => c ? `<i class="f-${SUBJECT_COLUMNS[i][0]}" style="width:${(c / st.total) * 100}%"></i>` : "").join("")}</div>`
      : `<div class="subj-funnel empty" aria-hidden="true"></div>`;
    const grades = st.graded ? `${Math.round((st.good / st.graded) * 100)}% bem${st.bad ? ` · ${st.bad} fui mal` : ""}` : "—";
    return `<tr data-subj-open="${escapeHtml(g.name)}" tabindex="0">
      <td class="subj-name">${escapeHtml(g.name)}</td>
      <td>${bar}<small class="subj-counts">${st.counts.map((c, i) => c ? `${c} ${SUBJECT_COLUMNS[i][1].toLowerCase()}` : "").filter(Boolean).join(" · ") || "nenhum assunto"}</small></td>
      <td class="num">${st.total}</td>
      <td>${grades}</td>
      <td class="num">${st.accuracy.total ? `<span class="study-acc-chip ${studyAccuracyClass(st.accuracy.pct)}">${st.accuracy.pct}%</span> <small class="subj-counts">${st.accuracy.total} questões</small>` : "—"}</td>
      <td class="num">${st.juris || "—"}</td>
      <td><span class="subj-status ${st.status[0]}">${escapeHtml(st.status[1])}</span></td>
    </tr>`;
  }).join("");
  panel.innerHTML = head + coverage + legend + `
    <div class="subj-table-wrap">
      <table class="subj-table">
        <thead><tr><th>Matéria</th><th>Assuntos na trilha</th><th>Total</th><th>Revisões</th><th>Acerto</th><th>Julgados</th><th>Situação</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function renderSubjectDetail(group) {
  const st = subjectStats(group);
  const tagIndex = editalTagIndex();
  const cols = SUBJECT_COLUMNS.map(([k, label], i) => {
    const items = group.items.filter((it) => it.col === i);
    const cards = items.map((it) => {
      const late = it.trail.next && it.trail.next.dueDate < today();
      const idx = group.items.indexOf(it);
      return `<button type="button" class="subj-card${late ? " late" : ""}" data-subj-item="${idx}">
        <span>${escapeHtml(it.title)}</span>
        <em>${escapeHtml(studyTrailLabel(it.trail))}</em>
        ${editalTagsHtml(tagIndex, it.title)}
      </button>`;
    }).join("");
    return `<div class="subj-col c-${k}"><div class="subj-col-h">${label} <span>${items.length}</span></div>${cards || `<small class="subj-col-empty">—</small>`}</div>`;
  }).join("");
  return `
    <div class="subj-detail-head">
      <button type="button" class="juris-link" data-subj-back>‹ Todas as matérias</button>
      <h3>${escapeHtml(group.name)}</h3>
      <p>${[`${st.total} ${st.total === 1 ? "assunto" : "assuntos"}`, st.accuracy.total ? `${st.accuracy.pct}% de acerto em ${st.accuracy.total} questões` : "", st.overdue ? `${st.overdue} ${st.overdue === 1 ? "revisão atrasada" : "revisões atrasadas"}` : "", st.juris ? `${st.juris} ${st.juris === 1 ? "julgado" : "julgados"}` : ""].filter(Boolean).join(" · ")}</p>
    </div>
    <div class="subj-board-wrap"><div class="subj-board">${cols}</div></div>
    <section class="subj-errors">
      <h4>Caderno de erros</h4>
      ${studyErrorNotesHtml(studyErrorNotes(group.name))}
    </section>`;
}

function openSubjectItem(item) {
  if (item.col >= 3 && item.topic) {
    const idx = item.topic.reviews.findIndex((r) => !r.done);
    if (idx >= 0 && item.topic.reviews[idx].dueDate <= today()) return openCompleteReviewModal(item.topic.id, idx);
    if (!item.task) return openReviewTopicModal(item.topic);
  }
  if (item.task) return openStudiesModal(item.task);
  if (item.topic) openReviewTopicModal(item.topic);
}

function initSubjectsPanel() {
  const panel = $("#studiesPanelSubjects");
  if (!panel) return;
  panel.addEventListener("click", (e) => {
    const el = e.target.closest("button, tr[data-subj-open]");
    if (!el) return;
    if (el.dataset.subjEdital !== undefined) { subjectsPanelEdital = el.dataset.subjEdital; return renderSubjectsPanel(); }
    if (el.dataset.subjOpen !== undefined) { subjectsPanelOpen = el.dataset.subjOpen; return renderSubjectsPanel(); }
    if (el.dataset.subjBack !== undefined) { subjectsPanelOpen = ""; return renderSubjectsPanel(); }
    if (el.dataset.subjOpenEdital) {
      setActiveEdital(el.dataset.subjOpenEdital);
      saveStudies();
      return setStudiesTab("edital");
    }
    if (el.dataset.subjItem !== undefined) {
      const { groups } = subjectEditalFilter(studySubjectGroups());
      const group = groups.find((g) => g.name === subjectsPanelOpen);
      const item = group && group.items[Number(el.dataset.subjItem)];
      if (item) openSubjectItem(item);
    }
  });
  panel.addEventListener("keydown", (e) => {
    const row = e.target.closest("tr[data-subj-open]");
    if (row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); subjectsPanelOpen = row.dataset.subjOpen; renderSubjectsPanel(); }
  });
}
