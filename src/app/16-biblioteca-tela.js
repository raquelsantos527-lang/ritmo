// ==================== Estudos · Biblioteca · Telas ====================
// Abas novas dos Estudos: Hoje · Semana · Biblioteca · Registros · Painel.
// Aqui só se monta HTML e se tratam cliques; os dados e as regras ficam em
// 16-biblioteca-logica.js. As janelas (formulários) reaproveitam a janela
// genérica da preparação ANPD (appOpenDialog).
const BIB_TABS = ["bhoje", "bsemana", "bbib", "blog", "bpainel"];
const bibOpen = new Set();          // o que está aberto na Biblioteca (d:, m:, t:)
let bibWeek = "";                   // segunda-feira da semana mostrada em "Semana"
let bibShowArchived = false;
let bibDialogHandler = null;        // reação a botões extras dentro da janela atual
const bibEsc = (v) => escapeHtml(String(v == null ? "" : v));
const BIB_DAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function bibDayLabel(iso) {
  const d = dateOfIsoSafe(iso);
  return `${BIB_DAY_SHORT[d.getDay()]} ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}
const bibDot = (color) => `<i class="bib-dot" style="background:${bibEsc(color || "#9a98ac")}" aria-hidden="true"></i>`;
const bibBtn = (act, label, attrs = "", cls = "") => `<button type="button" class="hj-btn ${cls}" data-bib-act="${act}" ${attrs}>${label}</button>`;
function bibUndoBar() {
  return bibUndoAvailable() ? `<div class="bib-undo"><span>Feito: ${bibEsc(bibUndoSnap.label)}.</span>${bibBtn("undo", "↶ Desfazer")}</div>` : "";
}
function bibHead(title, sub) {
  return `<div class="studies-top"><div class="studies-brand"><span class="studies-r lg">r</span><div><h2>${bibEsc(title)}</h2><p>${bibEsc(sub)}</p></div></div></div>`;
}
function bibEmptyLibraryHtml() {
  return `<section class="hj-card bib-empty"><h3>Sua biblioteca está vazia</h3>
    <p>Importe o arquivo <b>seed-biblioteca-anpd.json</b> para começar (disciplinas, matérias, tópicos, fontes com link e o modelo da semana). Depois tudo pode ser editado aqui.</p>
    <div class="bib-row">${bibBtn("import", "⬆ Importar JSON", "", "primary")}${bibBtn("disc-new", "+ Criar disciplina")}</div></section>`;
}

// ---------------- Fontes (o que ler e onde) ----------------
function bibSourceHtml(s, topicId, editable) {
  const link = s.url
    ? `<a class="hj-btn" href="${bibEsc(s.url)}" target="_blank" rel="noopener noreferrer">Abrir ↗</a>`
    : `<span class="bib-nolink">sem link</span>`;
  return `<li class="bib-src"><div class="bib-src-main">
      <span class="bib-type">${bibEsc(BIB_SOURCE_TYPES[s.type] || s.type)}</span> <b>${bibEsc(s.name)}</b>
      ${s.provisions ? `<span class="bib-prov">${bibEsc(s.provisions)}</span>` : ""}
      ${s.verify ? `<span class="bib-verify" title="Conferir antes de confiar">a verificar</span>` : ""}
      ${s.note ? `<small>${bibEsc(s.note)}</small>` : ""}</div>
    <div class="bib-src-act">${link}${editable ? bibBtn("src-edit", "✎", `data-topic="${bibEsc(topicId)}" data-id="${bibEsc(s.id)}" aria-label="Editar fonte"`) : ""}</div></li>`;
}
// Painel "O que estudar hoje" de um bloco.
function bibStudyPanelHtml(b) {
  const t = b.topicId && bibTopic(b.topicId);
  if (!t) {
    return `<div class="bib-study"><p class="bib-muted">${b.freeText ? "Bloco em texto livre." : "Sem tópico."} Escolha um tópico da biblioteca para ver aqui o que ler.</p>${bibBtn("block-swap", "Escolher tópico", `data-id="${bibEsc(b.id)}"`)}</div>`;
  }
  const sources = t.sources.length
    ? `<ul class="bib-srcs">${t.sources.map((s) => bibSourceHtml(s, t.id, false)).join("")}</ul>`
    : `<p class="bib-muted">Este tópico ainda não tem fontes. ${bibBtn("src-new", "+ Adicionar fonte", `data-topic="${bibEsc(t.id)}"`)}</p>`;
  return `<div class="bib-study"><h4>O que estudar hoje</h4>
    ${t.focus ? `<p class="bib-focus">🎯 ${bibEsc(t.focus)}</p>` : ""}${sources}
    <div class="bib-row">${bibBtn("topic-open", "Abrir na biblioteca", `data-id="${bibEsc(t.id)}"`)}</div></div>`;
}

// ---------------- Blocos ----------------
function bibBlockHtml(b, opts = {}) {
  const d = bibDiscipline(b.disciplineId);
  const t = b.topicId && bibTopic(b.topicId);
  const m = t && bibMatter(t.matterId);
  const sub = [d ? bibDot(d.color) + bibEsc(d.name) : "", bibEsc(BIB_BLOCK_TYPES[b.type] || ""), m ? bibEsc(m.name) : ""].filter(Boolean).join(" · ");
  const id = `data-id="${bibEsc(b.id)}"`;
  const actions = b.status === "feito"
    ? `<span class="an-check" title="Feito">✓</span>${bibBtn("block-reopen", "Desmarcar", id)}`
    : `${bibBtn("block-done", "Concluir", id, "primary")}${bibBtn("block-swap", "Trocar tópico", id)}${bibBtn("block-postpone", "Adiar", id)}`;
  return `<li class="bib-block ${bibEsc(b.status)}">
    <div class="bib-block-time"><b>${bibEsc(b.time || "—")}</b><small>${b.duration} min</small></div>
    <div class="bib-block-main"><b>${bibEsc(bibBlockTitle(b))}</b><small>${sub}${b.status === "adiado" ? " · adiado" : ""}</small>
      ${b.note ? `<small>📝 ${bibEsc(b.note)}</small>` : ""}${opts.detail && b.status !== "feito" ? bibStudyPanelHtml(b) : ""}</div>
    <div class="bib-block-act">${actions}${bibBtn("block-edit", "✎", `${id} aria-label="Editar bloco"`)}</div></li>`;
}
const bibBlocksOn = (iso) => bibState.blocks.filter((b) => b.date === iso).sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));

// ---------------- Aba Hoje ----------------
function bibTodayHtml() {
  const iso = today();
  let html = bibHead("Estudos de hoje", bibDayLabel(iso)) + bibUndoBar();
  if (!bibState.disciplines.length) return html + bibEmptyLibraryHtml();
  const blocks = bibBlocksOn(iso);
  const firstPending = blocks.find((b) => b.status !== "feito");
  const due = bibDueReviews(iso);
  html += `<section class="hj-card"><div class="hj-card-head"><h3>Blocos de hoje</h3><span>${blocks.filter((b) => b.status === "feito").length}/${blocks.length} feitos</span></div>`;
  html += blocks.length
    ? `<ul class="bib-blocks">${blocks.map((b) => bibBlockHtml(b, { detail: b === firstPending })).join("")}</ul>`
    : `<p class="bib-muted">Nenhum bloco hoje.</p>`;
  const weekEmpty = !bibState.blocks.some((b) => b.date >= bibWeekStart(iso) && b.date <= addDaysIso(bibWeekStart(iso), 6));
  html += `<div class="bib-row">${bibBtn("block-new", "+ Novo bloco", `data-date="${iso}"`, "primary")}${weekEmpty && bibState.template.length ? bibBtn("week-gen", "Gerar a semana pelo modelo", `data-date="${iso}"`) : ""}</div></section>`;
  if (due.length) {
    html += `<section class="hj-card"><div class="hj-card-head"><h3>Revisões</h3><span>${due.length} para fazer</span></div><ul class="an-list">${due.slice(0, 12).map(({ topic, review }) => {
      const disc = bibDisciplineOfTopic(topic);
      return `<li class="an-item"><div class="an-item-main"><b>${bibEsc(topic.name)}</b><small>${disc ? bibEsc(disc.name) + " · " : ""}${bibEsc(bibReviewLabel(review))} · venceu em ${bibEsc(bibDayLabel(review.due))}</small></div>
        <div class="an-actions">${bibBtn("topic-open", "Ver fontes", `data-id="${bibEsc(topic.id)}"`)}${bibBtn("review-done", "Revisei", `data-topic="${bibEsc(topic.id)}" data-id="${bibEsc(review.id)}"`, "primary")}</div></li>`;
    }).join("")}</ul></section>`;
  }
  return html;
}

// ---------------- Aba Semana ----------------
function bibWeekHtml() {
  if (!bibWeek) bibWeek = bibWeekStart(today());
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(bibWeek, i));
  let html = bibHead("Cronograma da semana", bibDayLabel(days[0]) + " a " + bibDayLabel(days[6])) + bibUndoBar();
  if (!bibState.disciplines.length) return html + bibEmptyLibraryHtml();
  const planned = bibState.blocks.filter((b) => days.includes(b.date));
  html += `<div class="bib-row bib-weeknav">${bibBtn("week-prev", "‹ Anterior")}${bibBtn("week-now", "Esta semana")}${bibBtn("week-next", "Próxima ›")}
    ${bibState.template.length ? bibBtn("week-gen", "Gerar pelo modelo", `data-date="${bibWeek}"`) : ""}</div>`;
  days.forEach((iso) => {
    const blocks = bibBlocksOn(iso);
    html += `<section class="hj-card${iso === today() ? " bib-today" : ""}"><div class="hj-card-head"><h3>${bibEsc(bibDayLabel(iso))}</h3>${bibBtn("block-new", "+ Bloco", `data-date="${iso}"`)}</div>
      ${blocks.length ? `<ul class="bib-blocks">${blocks.map((b) => bibBlockHtml(b)).join("")}</ul>` : `<p class="bib-muted">Livre.</p>`}</section>`;
  });
  if (!planned.length) html += `<p class="bib-muted">Nenhum bloco nesta semana. Use “Gerar pelo modelo” ou crie blocos nos dias.</p>`;
  // Modelo semanal (editável)
  html += `<details class="hj-card bib-tpl"${bibOpen.has("tpl") ? " open" : ""} data-bib-open="tpl"><summary><b>Modelo semanal</b> <small>${bibState.template.length} blocos · base para “Gerar pelo modelo”</small></summary>
    <ul class="bib-blocks">${BIB_WEEKDAYS.slice(1).concat(["dom"]).flatMap((day) => bibState.template.filter((x) => x.day === day).sort((a, b) => a.time.localeCompare(b.time)).map((x) => {
      const d = bibDiscipline(x.disciplineId);
      return `<li class="bib-block"><div class="bib-block-time"><b>${bibEsc(x.time)}</b><small>${x.duration} min</small></div><div class="bib-block-main"><b>${bibEsc(BIB_WEEKDAY_NAMES[x.day])} · ${d ? bibEsc(d.name) : "—"}</b><small>${bibEsc(BIB_BLOCK_TYPES[x.type])} · ${bibEsc(bibTplTopicLabel(x.topic))}</small></div><div class="bib-block-act">${bibBtn("tpl-edit", "✎", `data-id="${bibEsc(x.id)}"`)}</div></li>`;
    })).join("")}</ul><div class="bib-row">${bibBtn("tpl-new", "+ Bloco no modelo")}</div></details>`;
  return html;
}
const bibTplTopicLabel = (v) => ({ proximo: "próximo tópico não estudado", livre: "tópico livre", semana: "questões dos tópicos da semana", revisoes: "revisões pendentes" })[v] || v;

// ---------------- Aba Biblioteca ----------------
function bibTopicRowHtml(t) {
  const open = bibOpen.has("t:" + t.id);
  const due = t.reviews.filter((r) => !r.done && r.due <= today()).length;
  const statusSel = `<select data-bib-status="${bibEsc(t.id)}" class="bib-status ${bibEsc(t.status)}" aria-label="Status do tópico">${Object.entries(BIB_TOPIC_STATUS).map(([k, v]) => `<option value="${k}"${k === t.status ? " selected" : ""}>${v}</option>`).join("")}</select>`;
  return `<details class="bib-topic"${open ? " open" : ""} data-bib-open="t:${bibEsc(t.id)}" id="bib-t-${bibEsc(t.id)}">
    <summary><span class="bib-topic-name">${bibEsc(t.name)}</span>
      <span class="bib-chips">${t.sessions ? `<small>${t.sessions} sessão${t.sessions > 1 ? "ões" : ""}</small>` : ""}${t.sources.some((s) => s.verify) ? `<span class="bib-verify">a verificar</span>` : ""}${due ? `<span class="bib-due">${due} revisão</span>` : ""}</span></summary>
    <div class="bib-topic-body">
      <div class="bib-row">${statusSel}<small class="bib-muted">${t.lastReview ? "revisado em " + bibEsc(bibDayLabel(t.lastReview)) : "nunca revisado"}${t.lastStudied ? " · estudado em " + bibEsc(bibDayLabel(t.lastStudied)) : ""}</small></div>
      ${t.focus ? `<p class="bib-focus">🎯 ${bibEsc(t.focus)}</p>` : ""}
      ${t.sources.length ? `<ul class="bib-srcs">${t.sources.map((s) => bibSourceHtml(s, t.id, true)).join("")}</ul>` : `<p class="bib-muted">Sem fontes ainda.</p>`}
      <div class="bib-row">${bibBtn("src-new", "+ Fonte", `data-topic="${bibEsc(t.id)}"`)}${bibBtn("block-new", "Criar bloco", `data-topic="${bibEsc(t.id)}" data-date="${today()}"`)}${bibBtn("topic-edit", "✎ Editar tópico", `data-id="${bibEsc(t.id)}"`)}</div>
    </div></details>`;
}
function bibLibraryHtml() {
  let html = bibHead("Biblioteca de estudos", "Disciplina › matéria › tópico › fontes. Tudo editável.") + bibUndoBar();
  html += `<div class="bib-row bib-toolbar">${bibBtn("disc-new", "+ Disciplina", "", "primary")}${bibBtn("import", "⬆ Importar JSON")}${bibBtn("export", "⬇ Exportar JSON")}${bibState.disciplines.length || bibState.blocks.length || bibState.logs.length ? bibBtn("reset-all", "🗑 Zerar biblioteca", "", "bib-danger") : ""}
    <label class="bib-check"><input type="checkbox" data-bib-archived ${bibShowArchived ? "checked" : ""}/> mostrar arquivadas</label></div>
    <div class="bib-search"><input type="search" id="bibSearchInput" placeholder="Buscar lei, artigo, palavra…" autocomplete="off" aria-label="Buscar na biblioteca" /></div><div id="bibSearchResults"></div>`;
  if (!bibState.disciplines.length) return html + bibEmptyLibraryHtml();
  const discs = bibState.disciplines.slice().sort((a, b) => a.order - b.order).filter((d) => bibShowArchived || !d.archived);
  html += discs.map((d) => {
    const matters = bibMattersOf(d.id);
    const topics = bibTopicsOfDiscipline(d.id);
    const reviewed = topics.filter((t) => t.status === "revisado" || t.status === "dominado").length;
    return `<details class="hj-card bib-disc"${bibOpen.has("d:" + d.id) ? " open" : ""} data-bib-open="d:${bibEsc(d.id)}">
      <summary>${bibDot(d.color)}<b>${bibEsc(d.name)}</b>${d.archived ? ` <span class="bib-verify">arquivada</span>` : ""}<small>${topics.length} tópicos · ${reviewed} revisados</small></summary>
      ${d.note ? `<p class="bib-muted">${bibEsc(d.note)}</p>` : ""}
      <div class="bib-row">${bibBtn("matter-new", "+ Matéria", `data-disc="${bibEsc(d.id)}"`)}${bibBtn("disc-edit", "✎ Editar disciplina", `data-id="${bibEsc(d.id)}"`)}</div>
      ${matters.map((m) => {
        const mt = bibTopicsOf(m.id);
        const rev = mt.filter((t) => t.status === "revisado" || t.status === "dominado").length;
        return `<details class="bib-matter"${bibOpen.has("m:" + m.id) ? " open" : ""} data-bib-open="m:${bibEsc(m.id)}"><summary><b>${bibEsc(m.name)}</b><small>${rev}/${mt.length} revisados</small></summary>
          <div class="bib-row">${bibBtn("topic-new", "+ Tópico", `data-matter="${bibEsc(m.id)}"`)}${bibBtn("matter-edit", "✎ Editar matéria", `data-id="${bibEsc(m.id)}"`)}</div>
          ${mt.map(bibTopicRowHtml).join("") || `<p class="bib-muted">Sem tópicos.</p>`}</details>`;
      }).join("") || `<p class="bib-muted">Sem matérias.</p>`}</details>`;
  }).join("");
  return html;
}
function bibSearchHtml(query) {
  const hits = bibSearch(query);
  if (!normalizeSearchText(query)) return "";
  if (!hits.length) return `<p class="bib-muted">Nada encontrado para “${bibEsc(query)}”.</p>`;
  return `<ul class="an-list bib-hits">${hits.map((t) => {
    const d = bibDisciplineOfTopic(t);
    const src = t.sources.filter((s) => normalizeSearchText([s.name, s.provisions].join(" ")).includes(normalizeSearchText(query).split(/\s+/)[0])).slice(0, 2);
    return `<li class="an-item"><div class="an-item-main"><b>${bibEsc(t.name)}</b><small>${d ? bibEsc(d.name) + " › " : ""}${bibEsc((bibMatter(t.matterId) || {}).name || "")}${src.length ? " · " + src.map((s) => bibEsc(s.name + (s.provisions ? " (" + s.provisions + ")" : ""))).join("; ") : ""}</small></div>
      <div class="an-actions">${bibBtn("topic-open", "Abrir", `data-id="${bibEsc(t.id)}"`)}</div></li>`;
  }).join("")}</ul>`;
}

// ---------------- Aba Registros ----------------
function bibLogRowHtml(l) {
  const d = bibDiscipline(l.disciplineId);
  const t = l.topicId && bibTopic(l.topicId);
  const q = l.questions ? ` · ${l.correct}/${l.questions} questões` : "";
  return `<li class="an-item"><div class="an-item-main"><b>${bibEsc(t ? t.name : l.freeText || "Estudo avulso")}</b>
    <small>${bibEsc(bibDayLabel(l.date))} · ${d ? bibEsc(d.name) + " · " : ""}${bibEsc(formatMinutes(l.minutes))}${q}</small>${l.note ? `<small>📝 ${bibEsc(l.note)}</small>` : ""}</div>
    <div class="an-actions">${bibBtn("log-edit", "✎ Editar", `data-id="${bibEsc(l.id)}"`)}</div></li>`;
}
function bibLogsHtml() {
  const logs = bibState.logs.slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  return bibHead("Registros de estudo", "Gerados ao concluir um bloco ou criados avulsos. Dá para editar e excluir.") + bibUndoBar() +
    `<div class="bib-row">${bibBtn("log-new", "+ Registro avulso", "", "primary")}</div>
    <section class="hj-card">${logs.length ? `<ul class="an-list">${logs.slice(0, 120).map(bibLogRowHtml).join("")}</ul>` : `<p class="bib-muted">Nenhum registro ainda. Conclua um bloco ou crie um registro avulso.</p>`}</section>`;
}

// ---------------- Desenho da área ----------------
function renderBibTab() {
  const el = $("#studiesPanelBib");
  if (!el) return;
  // Não troca o texto da busca enquanto a pessoa digita nela.
  const html = studiesTab === "bhoje" ? bibTodayHtml()
    : studiesTab === "bsemana" ? bibWeekHtml()
    : studiesTab === "bbib" ? bibLibraryHtml()
    : studiesTab === "blog" ? bibLogsHtml()
    : bibPanelHtml();
  const search = $("#bibSearchInput");
  const q = search ? search.value : "";
  el.innerHTML = html;
  const again = $("#bibSearchInput");
  if (again && q) { again.value = q; $("#bibSearchResults").innerHTML = bibSearchHtml(q); }
}

// ---------------- Janelas (formulários) ----------------
const bibTopicOptions = (disciplineId, current) => {
  const groups = bibMattersOf(disciplineId).map((m) => {
    const opts = bibTopicsOf(m.id).map((t) => `<option value="${bibEsc(t.id)}"${t.id === current ? " selected" : ""}>${bibEsc(t.name)}${t.status === "nao_iniciado" ? "" : " (" + BIB_TOPIC_STATUS[t.status].toLowerCase() + ")"}</option>`).join("");
    return opts ? `<optgroup label="${bibEsc(m.name)}">${opts}</optgroup>` : "";
  }).join("");
  return `<option value="">— texto livre —</option>` + groups;
};
const bibDiscOptions = (current, allowNone) => (allowNone ? `<option value="">(nenhuma)</option>` : "") + bibState.disciplines.filter((d) => !d.archived || d.id === current)
  .map((d) => `<option value="${bibEsc(d.id)}"${d.id === current ? " selected" : ""}>${bibEsc(d.name)}</option>`).join("");
const bibDeleteBtn = (act, attrs) => `<button type="button" class="secondary-button bib-danger" data-bib-dlg="${act}" ${attrs || ""}>Excluir</button>`;
const bibNum = (form, name) => Math.max(0, Math.round(Number(appVal(form, name)) || 0));

function bibOpenDialog(title, body, onSubmit, opts) {
  bibDialogHandler = (opts && opts.onExtra) || null;
  appOpenDialog(title, body, (form) => { const r = onSubmit(form); return r === false ? false : "saved"; }, opts);
}
function bibCloseDialog() { appCloseDialog(); bibDialogHandler = null; }

function bibDisciplineDialog(id) {
  const d = id ? bibDiscipline(id) : null;
  bibOpenDialog(d ? "Editar disciplina" : "Nova disciplina",
    appField("Nome", `<input name="name" required maxlength="80" value="${bibEsc(d ? d.name : "")}" />`) +
    appField("Cor", `<input name="color" type="color" value="${bibEsc(d ? d.color : BIB_PALETTE[bibState.disciplines.length % BIB_PALETTE.length])}" />`) +
    appField("Peso", `<select name="weight">${appOptions([["", "—"], ["alto", "Alto"], ["medio", "Médio"], ["pessoal", "Pessoal"]], d ? d.weight : "")}</select>`) +
    appField("Concurso / curso", `<input name="contest" maxlength="80" value="${bibEsc(d ? d.contest : "")}" />`) +
    appField("Observação", `<textarea name="note" rows="2" maxlength="600">${bibEsc(d ? d.note : "")}</textarea>`) +
    (d ? `<label class="bib-check"><input type="checkbox" name="archived" ${d.archived ? "checked" : ""}/> Arquivada (some das listas, sem apagar nada)</label>` : ""),
    (form) => {
      const name = appVal(form, "name").trim();
      if (!name) return false;
      bibSaveDiscipline({ id: d ? d.id : undefined, name, color: appVal(form, "color"), weight: appVal(form, "weight"), contest: appVal(form, "contest"), note: appVal(form, "note"), archived: form.elements.archived ? form.elements.archived.checked : false });
    },
    { extra: d ? bibDeleteBtn("disc-del") : "", onExtra: (act) => {
      if (act !== "disc-del") return;
      const n = bibTopicsOfDiscipline(d.id).length;
      if (!confirm(`Excluir a disciplina “${d.name}”, com ${bibMattersOf(d.id).length} matérias e ${n} tópicos? Os blocos e registros antigos ficam, sem a disciplina. Dá para desfazer logo depois.`)) return;
      bibCloseDialog(); bibDeleteDiscipline(d.id);
    } });
}
function bibMatterDialog(id, disciplineId) {
  const m = id ? bibMatter(id) : null;
  bibOpenDialog(m ? "Editar matéria" : "Nova matéria",
    appField("Nome", `<input name="name" required maxlength="160" value="${bibEsc(m ? m.name : "")}" />`),
    (form) => { const name = appVal(form, "name").trim(); if (!name) return false; bibSaveMatter({ id: m ? m.id : undefined, disciplineId: m ? m.disciplineId : disciplineId, name }); bibOpen.add("d:" + (m ? m.disciplineId : disciplineId)); },
    { extra: m ? bibDeleteBtn("matter-del") : "", onExtra: (act) => {
      if (act !== "matter-del") return;
      if (!confirm(`Excluir a matéria “${m.name}” e seus ${bibTopicsOf(m.id).length} tópicos? Dá para desfazer logo depois.`)) return;
      bibCloseDialog(); bibDeleteMatter(m.id);
    } });
}
function bibTopicDialog(id, matterId) {
  const t = id ? bibTopic(id) : null;
  bibOpenDialog(t ? "Editar tópico" : "Novo tópico",
    appField("Nome", `<input name="name" required maxlength="240" value="${bibEsc(t ? t.name : "")}" />`) +
    appField("Sessões estimadas (blocos de ~1h)", `<input name="sessions" type="number" min="0" max="100" value="${t ? t.sessions : 1}" />`) +
    appField("O que cai / como estudar", `<textarea name="focus" rows="3" maxlength="1200">${bibEsc(t ? t.focus : "")}</textarea>`) +
    appField("Status", `<select name="status">${appOptions(Object.entries(BIB_TOPIC_STATUS), t ? t.status : "nao_iniciado")}</select>`),
    (form) => {
      const name = appVal(form, "name").trim();
      if (!name) return false;
      bibSaveTopic({ id: t ? t.id : undefined, matterId: t ? t.matterId : matterId, name, sessions: bibNum(form, "sessions"), focus: appVal(form, "focus"), status: appVal(form, "status") });
      bibOpen.add("m:" + (t ? t.matterId : matterId));
    },
    { extra: t ? bibDeleteBtn("topic-del") : "", onExtra: (act) => {
      if (act !== "topic-del") return;
      if (!confirm(`Excluir o tópico “${t.name}” com ${t.sources.length} fontes? Os blocos dele viram texto livre. Dá para desfazer logo depois.`)) return;
      bibCloseDialog(); bibDeleteTopic(t.id);
    } });
}
function bibSourceDialog(topicId, id) {
  const t = bibTopic(topicId);
  const s = t && id ? t.sources.find((x) => x.id === id) : null;
  if (!t) return;
  bibOpenDialog(s ? "Editar fonte" : "Nova fonte",
    appField("Tipo", `<select name="type">${appOptions(Object.entries(BIB_SOURCE_TYPES), s ? s.type : "artigos")}</select>`) +
    appField("Nome", `<input name="name" required maxlength="300" value="${bibEsc(s ? s.name : "")}" placeholder="Ex.: LGPD (Lei 13.709/2018)" />`) +
    appField("Dispositivos / trechos", `<input name="provisions" maxlength="300" value="${bibEsc(s ? s.provisions : "")}" placeholder="Ex.: arts. 7º e 11" />`) +
    appField("Link", `<input name="url" type="url" maxlength="600" value="${bibEsc(s ? s.url : "")}" placeholder="https://…" />`, "Prefira fonte oficial. Se não tiver certeza, deixe vazio e marque “a verificar”.") +
    appField("Observação", `<textarea name="note" rows="2" maxlength="600">${bibEsc(s ? s.note : "")}</textarea>`) +
    `<label class="bib-check"><input type="checkbox" name="verify" ${s && s.verify ? "checked" : ""}/> A verificar (conferir antes de confiar)</label>`,
    (form) => {
      const name = appVal(form, "name").trim();
      if (!name) return false;
      bibSaveSource(topicId, { id: s ? s.id : undefined, type: appVal(form, "type"), name, provisions: appVal(form, "provisions"), url: appVal(form, "url").trim(), note: appVal(form, "note"), verify: form.elements.verify.checked });
    },
    { extra: s ? bibDeleteBtn("src-del") : "", onExtra: (act) => {
      if (act !== "src-del") return;
      if (!confirm(`Excluir a fonte “${s.name}”? Dá para desfazer logo depois.`)) return;
      bibCloseDialog(); bibDeleteSource(topicId, s.id);
    } });
}

function bibBlockDialog(id, preset) {
  const b = id ? bibState.blocks.find((x) => x.id === id) : null;
  const p = preset || {};
  const disciplineId = b ? b.disciplineId : (p.topicId && (bibDisciplineOfTopic(bibTopic(p.topicId)) || {}).id) || p.disciplineId || (bibActiveDisciplines()[0] || {}).id || "";
  // Ao criar, já sugere o próximo tópico não estudado da disciplina.
  const topicId = b ? b.topicId : p.topicId || ((bibNextTopic(disciplineId) || {}).id || "");
  bibOpenDialog(b ? "Editar bloco" : "Novo bloco",
    `<div class="an-grid2">${appField("Dia", `<input name="date" type="date" required value="${bibEsc(b ? b.date : p.date || today())}" />`)}${appField("Horário", `<input name="time" type="time" value="${bibEsc(b ? b.time : "19:00")}" />`)}</div>
    <div class="an-grid2">${appField("Duração (min)", `<input name="duration" type="number" min="5" max="600" step="5" value="${b ? b.duration : 60}" />`)}${appField("Tipo", `<select name="type">${appOptions(Object.entries(BIB_BLOCK_TYPES), b ? b.type : "teoria")}</select>`)}</div>` +
    appField("Disciplina", `<select name="disciplineId" data-bib-disc-change>${bibDiscOptions(disciplineId, true)}</select>`) +
    appField("Tópico da biblioteca", `<select name="topicId">${bibTopicOptions(disciplineId, topicId)}</select>`, "Ao criar, sugerimos o próximo tópico ainda não estudado.") +
    appField("Ou texto livre", `<input name="freeText" maxlength="240" value="${bibEsc(b ? b.freeText : "")}" placeholder="Ex.: Crase – exercícios" />`) +
    (b ? appField("Status", `<select name="status">${appOptions(Object.entries(BIB_BLOCK_STATUS), b.status)}</select>`) : "") +
    appField("Observações", `<textarea name="note" rows="2" maxlength="1200">${bibEsc(b ? b.note : "")}</textarea>`),
    (form) => {
      const date = appVal(form, "date");
      if (!date) return false;
      const tId = appVal(form, "topicId");
      const t = tId && bibTopic(tId);
      const data = { id: b ? b.id : undefined, date, time: appVal(form, "time"), duration: bibNum(form, "duration") || 60, type: appVal(form, "type"),
        topicId: tId, disciplineId: t ? (bibDisciplineOfTopic(t) || {}).id || appVal(form, "disciplineId") : appVal(form, "disciplineId"),
        freeText: appVal(form, "freeText"), note: appVal(form, "note") };
      if (form.elements.status) data.status = appVal(form, "status");
      if (b && data.status === "feito" && b.status !== "feito") { bibSaveBlock(data); bibOpenComplete(b.id); return; }
      bibSaveBlock(data);
    },
    { extra: b ? `<button type="button" class="secondary-button" data-bib-dlg="block-dup">Duplicar</button>${bibDeleteBtn("block-del")}` : "", onExtra: (act, form) => {
      if (act === "block-dup") { bibCloseDialog(); bibDuplicateBlock(b.id, addDaysIso(b.date, 7)); showToast("Bloco duplicado para daqui a 7 dias."); return; }
      if (act === "block-del") { if (!confirm("Excluir este bloco? Dá para desfazer logo depois.")) return; bibCloseDialog(); bibDeleteBlock(b.id); }
    } });
}
// Trocar o tópico de um bloco em poucos toques: sugestões + busca.
function bibSwapDialog(blockId) {
  const b = bibState.blocks.find((x) => x.id === blockId);
  if (!b) return;
  const suggestions = [];
  const skip = [];
  for (let i = 0; i < 5; i++) { const t = bibNextTopic(b.disciplineId, skip); if (!t) break; suggestions.push(t); skip.push(t.id); }
  const row = (t) => `<button type="button" class="bib-pick" data-bib-pick="${bibEsc(t.id)}"><b>${bibEsc(t.name)}</b><small>${bibEsc(bibTopicLabel(t).split(" › ")[0])} · ${bibEsc(BIB_TOPIC_STATUS[t.status])}</small></button>`;
  bibOpenDialog("Trocar tópico",
    `<input type="search" id="bibSwapSearch" placeholder="Buscar tópico, lei, artigo…" autocomplete="off" />
     <div id="bibSwapList" class="bib-picks">${suggestions.length ? `<small class="bib-muted">Próximos não estudados</small>` + suggestions.map(row).join("") : `<small class="bib-muted">Digite para buscar.</small>`}</div>
     <small class="bib-muted">Ou deixe em texto livre:</small><input name="freeText" maxlength="240" value="${bibEsc(b.freeText)}" placeholder="Ex.: Crase – exercícios" />`,
    (form) => { const text = appVal(form, "freeText").trim(); if (!text) return false; bibSaveBlock({ id: b.id, topicId: "", freeText: text }); },
    { submit: "Usar texto livre", onExtra: null });
  bibDialogHandler = (act, form, ev) => {
    if (act !== "pick") return;
    const t = bibTopic(ev.target.closest("[data-bib-pick]").dataset.bibPick);
    if (!t) return;
    bibCloseDialog();
    bibSaveBlock({ id: b.id, topicId: t.id, freeText: "", disciplineId: (bibDisciplineOfTopic(t) || {}).id || b.disciplineId });
  };
  const box = $("#anpdDialog");
  const search = $("#bibSwapSearch");
  if (search) search.addEventListener("input", () => {
    const hits = search.value.trim() ? bibSearch(search.value) : suggestions;
    $("#bibSwapList").innerHTML = hits.length ? hits.slice(0, 20).map(row).join("") : `<small class="bib-muted">Nada encontrado.</small>`;
  });
  void box;
}

// Concluir bloco → registro com tempo e tópico já preenchidos (editáveis).
function bibOpenComplete(blockId) {
  const b = bibState.blocks.find((x) => x.id === blockId);
  if (!b) return;
  const t = b.topicId && bibTopic(b.topicId);
  const suggested = t ? (t.status === "nao_iniciado" ? "em_estudo" : t.status) : "";
  bibOpenDialog("Concluir: " + bibBlockTitle(b),
    `<div class="an-grid2">${appField("Tempo (min)", `<input name="minutes" type="number" min="0" max="1440" value="${b.duration}" />`)}${appField("Questões feitas", `<input name="questions" type="number" min="0" value="0" />`)}</div>
     ${appField("Acertos", `<input name="correct" type="number" min="0" value="0" />`)}` +
    (t ? appField("Status do tópico", `<select name="topicStatus">${appOptions(Object.entries(BIB_TOPIC_STATUS), suggested)}</select>`, "Ao concluir, as revisões (1, 7, 15, 30 e 60 dias) são agendadas no tópico.") : "") +
    appField("Anotações", `<textarea name="note" rows="3" maxlength="2000"></textarea>`),
    (form) => {
      const log = bibCompleteBlock(b.id, { minutes: bibNum(form, "minutes"), questions: bibNum(form, "questions"), correct: bibNum(form, "correct"), note: appVal(form, "note"), topicStatus: form.elements.topicStatus ? appVal(form, "topicStatus") : "" });
      showToast(["Bloco concluído e registro criado.", bibAccuracyMessage(log && log.accuracy)].filter(Boolean).join(" "));
    }, { submit: "Concluir" });
}

// "Revisei": pergunta as questões feitas na revisão (opcional) para a regra dos 80%.
function bibReviewLabel(review) {
  if (/^f\d+$/.test(review.id)) return `reforço ${review.id.slice(1)} (abaixo de ${BIB_TARGET_PCT}%)`;
  return `revisão de ${review.days} dia${review.days > 1 ? "s" : ""}`;
}
function bibReviewDialog(topicId, reviewId) {
  const t = bibTopic(topicId);
  const rv = t && t.reviews.find((x) => x.id === reviewId);
  if (!rv) return;
  const acc = bibTopicAccuracy(t.id);
  bibOpenDialog("Revisei: " + t.name,
    `<p class="an-hint">${bibEsc(bibReviewLabel(rv))}${acc ? ` · última vez: ${acc.pct}% de acerto (${acc.correct} de ${acc.questions})` : ""}. Abaixo de ${BIB_TARGET_PCT}%, o tópico volta para um reforço em ${BIB_REINFORCE_DAYS} dias.</p>
     <div class="an-grid2">${appField("Questões feitas", `<input name="questions" type="number" min="0" value="0" />`)}${appField("Acertos", `<input name="correct" type="number" min="0" value="0" />`)}</div>
     ${appField("Tempo (min)", `<input name="minutes" type="number" min="0" max="1440" value="0" />`, "Opcional. Sem questões, a revisão só fica marcada como feita.")}`,
    (form) => {
      const result = bibDoReview(t.id, rv.id, { questions: bibNum(form, "questions"), correct: bibNum(form, "correct"), minutes: bibNum(form, "minutes") });
      showToast(bibAccuracyMessage(result) || "Revisão marcada.");
    }, { submit: "Marcar revisão" });
}

function bibLogDialog(id) {
  const l = id ? bibState.logs.find((x) => x.id === id) : null;
  const disciplineId = l ? l.disciplineId : (bibActiveDisciplines()[0] || {}).id || "";
  bibOpenDialog(l ? "Editar registro" : "Registro avulso",
    `<div class="an-grid2">${appField("Dia", `<input name="date" type="date" required value="${bibEsc(l ? l.date : today())}" />`)}${appField("Tempo (min)", `<input name="minutes" type="number" min="0" max="1440" value="${l ? l.minutes : 60}" />`)}</div>` +
    appField("Disciplina", `<select name="disciplineId" data-bib-disc-change>${bibDiscOptions(disciplineId, true)}</select>`) +
    appField("Tópico", `<select name="topicId">${bibTopicOptions(disciplineId, l ? l.topicId : "")}</select>`) +
    appField("Ou texto livre", `<input name="freeText" maxlength="240" value="${bibEsc(l ? l.freeText : "")}" />`) +
    `<div class="an-grid2">${appField("Questões feitas", `<input name="questions" type="number" min="0" value="${l ? l.questions : 0}" />`)}${appField("Acertos", `<input name="correct" type="number" min="0" value="${l ? l.correct : 0}" />`)}</div>` +
    appField("Anotações", `<textarea name="note" rows="3" maxlength="2000">${bibEsc(l ? l.note : "")}</textarea>`),
    (form) => {
      const tId = appVal(form, "topicId");
      const t = tId && bibTopic(tId);
      bibSaveLog({ id: l ? l.id : undefined, date: appVal(form, "date") || today(), minutes: bibNum(form, "minutes"), topicId: tId, freeText: appVal(form, "freeText"),
        disciplineId: t ? (bibDisciplineOfTopic(t) || {}).id || "" : appVal(form, "disciplineId"), questions: bibNum(form, "questions"), correct: bibNum(form, "correct"), note: appVal(form, "note") });
      if (t && !l) { t.lastStudied = appVal(form, "date") || today(); if (t.status === "nao_iniciado") t.status = "em_estudo"; saveBib(); }
    },
    { extra: l ? bibDeleteBtn("log-del") : "", onExtra: (act) => {
      if (act !== "log-del") return;
      if (!confirm("Excluir este registro? Dá para desfazer logo depois.")) return;
      bibCloseDialog(); bibDeleteLog(l.id);
    } });
}

function bibTemplateDialog(id) {
  const x = id ? bibState.template.find((t) => t.id === id) : null;
  bibOpenDialog(x ? "Editar bloco do modelo" : "Novo bloco no modelo",
    appField("Dia da semana", `<select name="day">${appOptions(BIB_WEEKDAYS.slice(1).concat(["dom"]).map((d) => [d, BIB_WEEKDAY_NAMES[d]]), x ? x.day : "seg")}</select>`) +
    `<div class="an-grid2">${appField("Horário", `<input name="time" type="time" value="${bibEsc(x ? x.time : "19:00")}" />`)}${appField("Duração (min)", `<input name="duration" type="number" min="5" max="600" step="5" value="${x ? x.duration : 60}" />`)}</div>` +
    appField("Disciplina", `<select name="disciplineId">${bibDiscOptions(x ? x.disciplineId : "", true)}</select>`) +
    appField("Tipo", `<select name="type">${appOptions(Object.entries(BIB_BLOCK_TYPES), x ? x.type : "teoria")}</select>`) +
    appField("Tópico", `<select name="topic">${appOptions([["proximo", "Próximo não estudado da disciplina"], ["livre", "Livre (escolho depois)"], ["semana", "Questões dos tópicos da semana"], ["revisoes", "Revisões pendentes"]], x ? x.topic : "proximo")}</select>`),
    (form) => {
      const data = { day: appVal(form, "day"), time: appVal(form, "time") || "19:00", duration: bibNum(form, "duration") || 60, disciplineId: appVal(form, "disciplineId"), type: appVal(form, "type"), topic: appVal(form, "topic") };
      if (x) Object.assign(x, data); else bibState.template.push({ id: makeId(), ...data });
      bibCommit();
    },
    { extra: x ? bibDeleteBtn("tpl-del") : "", onExtra: (act) => {
      if (act !== "tpl-del") return;
      if (!confirm("Tirar este bloco do modelo semanal? Os blocos já criados na agenda não mudam.")) return;
      bibSnapshot("exclusão de bloco do modelo");
      bibState.template = bibState.template.filter((t) => t.id !== x.id);
      bibCloseDialog(); bibCommit();
    } });
}

// ---------------- Importar / exportar ----------------
function bibPickFile() {
  let input = $("#bibFileInput");
  if (!input) {
    input = document.createElement("input");
    input.type = "file"; input.id = "bibFileInput"; input.accept = ".json,application/json"; input.className = "hidden";
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      input.value = "";
      if (!file) return;
      try {
        const res = bibImportText(await file.text());
        if (!res.ok) { showToast(res.error); return; }
        const a = res.added;
        showToast(`Importado: ${a.disciplines} disciplinas, ${a.matters} matérias, ${a.topics} tópicos, ${a.sources} fontes novas` + (a.blocks || a.removedBlocks ? `, ${a.blocks} blocos no cronograma` + (a.removedBlocks ? ` (${a.removedBlocks} pendentes substituídos)` : "") : "") + ".");
      } catch (e) { showToast("Não consegui ler o arquivo."); }
    });
    document.body.appendChild(input);
  }
  input.click();
}
function bibDownloadExport() {
  const blob = new Blob([JSON.stringify(bibExportObject(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `ritmo-biblioteca-${today()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Zerar: primeiro baixa uma cópia (exportação), depois pede confirmação.
function bibConfirmResetAll() {
  const n = { d: bibState.disciplines.length, t: bibState.topics.length, b: bibState.blocks.length, l: bibState.logs.length };
  bibDownloadExport();
  setTimeout(() => {
    if (!confirm(`Zerar a biblioteca de estudos?\n\nSaem ${n.d} disciplinas, ${n.t} tópicos (com fontes e revisões), ${n.b} blocos do cronograma, ${n.l} registros de estudo, o modelo semanal e a trilha, neste e nos outros aparelhos.\n\nUma cópia acabou de ser baixada (ritmo-biblioteca-${today()}.json): ela volta tudo pelo "Importar JSON". Dá para desfazer nos próximos 2 minutos.`)) return;
    bibResetAll();
    showToast("Biblioteca zerada. A cópia baixada guarda tudo o que havia.");
  }, 300);
}

// ---------------- Cliques ----------------
function bibGoTopic(id) {
  const t = bibTopic(id);
  if (!t) return;
  const m = bibMatter(t.matterId);
  if (m) { bibOpen.add("d:" + m.disciplineId); bibOpen.add("m:" + m.id); }
  bibOpen.add("t:" + id);
  setStudiesTab("bbib");
  setTimeout(() => { const el = document.getElementById("bib-t-" + id); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); }, 30);
}

function onBibClick(e) {
  const btn = e.target.closest("[data-bib-act]");
  if (!btn) return;
  const d = btn.dataset;
  switch (d.bibAct) {
    case "import": return bibPickFile();
    case "export": return bibDownloadExport();
    case "reset-all": return bibConfirmResetAll();
    case "undo": if (!bibUndo()) showToast("O desfazer expirou."); return;
    case "disc-new": return bibDisciplineDialog(null);
    case "disc-edit": return bibDisciplineDialog(d.id);
    case "matter-new": return bibMatterDialog(null, d.disc);
    case "matter-edit": return bibMatterDialog(d.id);
    case "topic-new": return bibTopicDialog(null, d.matter);
    case "topic-edit": return bibTopicDialog(d.id);
    case "topic-open": return bibGoTopic(d.id);
    case "src-new": return bibSourceDialog(d.topic, null);
    case "src-edit": return bibSourceDialog(d.topic, d.id);
    case "block-new": return bibBlockDialog(null, { date: d.date, topicId: d.topic });
    case "block-edit": return bibBlockDialog(d.id);
    case "block-swap": return bibSwapDialog(d.id);
    case "block-done": return bibOpenComplete(d.id);
    case "block-reopen": if (confirm("Desmarcar este bloco? O registro gerado por ele será apagado (dá para desfazer).")) bibReopenBlock(d.id); return;
    case "block-postpone": { bibPostponeBlock(d.id, addDaysIso(bibState.blocks.find((b) => b.id === d.id).date, 1)); showToast("Bloco adiado para amanhã."); return; }
    case "review-done": return bibReviewDialog(d.topic, d.id);
    case "week-prev": bibWeek = addDaysIso(bibWeek || bibWeekStart(today()), -7); return renderStudies();
    case "week-next": bibWeek = addDaysIso(bibWeek || bibWeekStart(today()), 7); return renderStudies();
    case "week-now": bibWeek = bibWeekStart(today()); return renderStudies();
    case "week-gen": { const n = bibGenerateWeek(d.date || bibWeek); showToast(n ? `${n} blocos criados.` : "Nada novo para criar: a semana já tem os blocos do modelo."); return; }
    case "tpl-new": return bibTemplateDialog(null);
    case "tpl-edit": return bibTemplateDialog(d.id);
    case "log-new": return bibLogDialog(null);
    case "log-edit": return bibLogDialog(d.id);
    default: if (typeof onBibPanelClick === "function") onBibPanelClick(d);
  }
}

function initBibScreen() {
  const panel = $("#studiesPanelBib");
  if (!panel) return;
  panel.addEventListener("click", onBibClick);
  panel.addEventListener("toggle", (e) => {
    const key = e.target.dataset && e.target.dataset.bibOpen;
    if (!key) return;
    if (e.target.open) bibOpen.add(key); else bibOpen.delete(key);
  }, true);
  panel.addEventListener("change", (e) => {
    const sel = e.target.closest("[data-bib-status]");
    if (sel) bibSetTopicStatus(sel.dataset.bibStatus, sel.value);
    if (e.target.matches("[data-bib-archived]")) { bibShowArchived = e.target.checked; renderStudies(); }
  });
  panel.addEventListener("input", (e) => {
    if (e.target.id === "bibSearchInput") $("#bibSearchResults").innerHTML = bibSearchHtml(e.target.value);
  });
  // Botões extras e escolhas dentro das janelas (a janela é a da preparação ANPD).
  const box = $("#anpdDialog");
  box?.addEventListener("click", (e) => {
    const extra = e.target.closest("[data-bib-dlg]");
    if (extra && bibDialogHandler) return bibDialogHandler(extra.dataset.bibDlg, box.querySelector("form"), e);
    if (e.target.closest("[data-bib-pick]") && bibDialogHandler) bibDialogHandler("pick", box.querySelector("form"), e);
  });
  // Trocar a disciplina no formulário refaz a lista de tópicos e sugere o próximo.
  box?.addEventListener("change", (e) => {
    if (!e.target.matches("[data-bib-disc-change]")) return;
    const form = e.target.form;
    const topicSel = form && form.elements.topicId;
    if (!topicSel) return;
    const next = form.elements.status === undefined && form.elements.duration ? (bibNextTopic(e.target.value) || {}).id || "" : "";
    topicSel.innerHTML = bibTopicOptions(e.target.value, next);
  });
}
initBibScreen();
