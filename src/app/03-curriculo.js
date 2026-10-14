/* ============================= CURRÍCULO ============================= */
// Registro das qualificações (formação, experiência, cursos, concursos,
// publicações, idiomas...) ao longo do tempo. A aba "Ver currículo" monta o
// currículo a partir dos registros, para imprimir/salvar em PDF ou copiar.
// Fica no documento das tarefas (STATE_ROW_ID), no campo `curriculum`, como os
// Desafios: sincroniza, entra no merge offline e no backup diário.
const CURRICULUM_STORAGE_KEY = "ritmo-curriculum-v1";
// dates: "range" (início e fim, ou "atual"), "single" (uma data só) ou "none".
const CV_KINDS = [
  { key: "formacao", icon: "🎓", label: "Formação acadêmica", title: "Curso", org: "Instituição", dates: "range", hours: true,
    levels: ["Graduação", "Especialização / pós-graduação", "MBA", "Mestrado", "Doutorado", "Pós-doutorado", "Curso técnico", "Outro"], placeholder: "Ex.: Direito" },
  { key: "experiencia", icon: "💼", label: "Experiência profissional", title: "Cargo ou função", org: "Órgão ou empresa", dates: "range", placeholder: "Ex.: Advogada" },
  { key: "curso", icon: "📜", label: "Cursos e capacitações", title: "Curso", org: "Instituição ou plataforma", dates: "single", dateLabel: "Concluído em", hours: true, placeholder: "Ex.: Nova Lei de Licitações na prática" },
  { key: "concurso", icon: "🏛️", label: "Concursos e aprovações", title: "Cargo ou concurso", org: "Órgão ou banca", dates: "single", dateLabel: "Resultado em", levelLabel: "Classificação", placeholder: "Ex.: Procuradora Municipal" },
  { key: "publicacao", icon: "✍️", label: "Publicações e palestras", title: "Título", org: "Revista, evento ou editora", dates: "single", dateLabel: "Data", placeholder: "Ex.: Artigo sobre controle externo" },
  { key: "idioma", icon: "🌎", label: "Idiomas", title: "Idioma", dates: "none", levels: ["Básico", "Intermediário", "Avançado", "Fluente", "Nativo"], placeholder: "Ex.: Inglês" },
  { key: "outro", icon: "⭐", label: "Outras atividades", title: "Atividade", org: "Onde", dates: "range", hours: true, placeholder: "Ex.: Membro de comissão, banca, voluntariado" }
];
const CV_MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const CV_PROFILE_FIELDS = [
  ["name", "Nome", 120], ["headline", "Título profissional", 160], ["registry", "Registro profissional (OAB etc.)", 60],
  ["email", "E-mail", 120], ["phone", "Telefone", 40], ["city", "Cidade", 80], ["link", "Lattes / LinkedIn", 300]
];

function cvKind(key) {
  return CV_KINDS.find((k) => k.key === key) || CV_KINDS[CV_KINDS.length - 1];
}

function normalizeCurriculum(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const str = (v, max) => String(v == null ? "" : v).slice(0, max).trim();
  const month = (v) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || "")) ? String(v) : "");
  const p = src.profile && typeof src.profile === "object" ? src.profile : {};
  const profile = { summary: str(p.summary, 2000) };
  CV_PROFILE_FIELDS.forEach(([key, , max]) => { profile[key] = str(p[key], max); });
  const kinds = CV_KINDS.map((k) => k.key);
  const items = (Array.isArray(src.items) ? src.items : []).map((it) => {
    if (!it || typeof it !== "object") return null;
    const title = str(it.title, 160);
    if (!title) return null;
    const kind = kinds.includes(it.kind) ? it.kind : "outro";
    const def = cvKind(kind);
    const current = def.dates === "range" && Boolean(it.current);
    let start = def.dates === "range" ? month(it.start) : "";
    let end = def.dates === "none" || current ? "" : month(it.end);
    if (start && end && end < start) [start, end] = [end, start];
    const hours = Math.round(Number(it.hours));
    const link = str(it.link, 500);
    return {
      id: str(it.id, 80) || makeId(),
      kind,
      title,
      org: def.org ? str(it.org, 160) : "",
      level: def.levels || def.levelLabel ? str(it.level, 80) : "",
      start,
      end,
      current,
      hours: def.hours && Number.isFinite(hours) && hours > 0 ? Math.min(hours, 20000) : 0,
      link: /^https?:\/\//i.test(link) ? link : "",
      notes: str(it.notes, 1500),
      hidden: Boolean(it.hidden),
      createdAt: str(it.createdAt, 30)
    };
  }).filter(Boolean).slice(0, 500);
  return { profile, items };
}

let curriculumState = (() => {
  try { return normalizeCurriculum(JSON.parse(localStorage.getItem(CURRICULUM_STORAGE_KEY) || "null")); }
  catch { return normalizeCurriculum(null); }
})();
let cvTab = "items";
let cvEditingId = null;

function saveCurriculum() {
  curriculumState = normalizeCurriculum(curriculumState);
  try { localStorage.setItem(CURRICULUM_STORAGE_KEY, JSON.stringify(curriculumState)); } catch (e) { console.warn("localStorage currículo:", e); }
  syncStateToCloud();
}

// ---- Cálculos ----
function cvMonthLabel(value) {
  if (!value) return "";
  const [y, m] = value.split("-").map(Number);
  return CV_MONTHS[m - 1] + "/" + y;
}
function cvPeriodLabel(item) {
  const def = cvKind(item.kind);
  if (def.dates === "none") return "";
  if (def.dates === "single") return cvMonthLabel(item.end);
  const start = cvMonthLabel(item.start);
  const end = item.current ? "atual" : cvMonthLabel(item.end);
  if (start && end) return start + " – " + end;
  return start ? (item.current ? start + " – atual" : "desde " + start) : end;
}
// Mais recente primeiro; o que está em andamento vem antes de tudo.
function cvSortKey(item) {
  return (item.current ? "9999-99" : item.end || item.start || "0000-00") + (item.start || "");
}
function cvItemsOf(kind, { onlyVisible = false } = {}) {
  return curriculumState.items
    .filter((it) => it.kind === kind && (!onlyVisible || !it.hidden))
    .sort((a, b) => cvSortKey(b).localeCompare(cvSortKey(a)) || a.title.localeCompare(b.title, "pt-BR"));
}
// Horas de capacitação (cursos) por ano de conclusão.
function cvTrainingHours() {
  const byYear = {};
  let total = 0;
  curriculumState.items.forEach((it) => {
    if (it.kind !== "curso" || !it.hours) return;
    total += it.hours;
    const year = (it.end || "").slice(0, 4);
    if (year) byYear[year] = (byYear[year] || 0) + it.hours;
  });
  return { total, byYear };
}
function cvItemMeta(item) {
  const def = cvKind(item.kind);
  const parts = [];
  if (item.org) parts.push(item.org);
  if (item.level) parts.push(def.levelLabel ? def.levelLabel + ": " + item.level : item.level);
  return parts.join(" · ");
}

// ---- Tela ----
function renderCurriculum() {
  const wrap = $("#curriculumSection");
  if (!wrap) return;
  // Atualização vinda da nuvem enquanto a pessoa preenche os dados pessoais:
  // redesenhar apagaria o que ela está digitando.
  const active = document.activeElement;
  if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName) && wrap.contains(active)) return;
  const hours = cvTrainingHours();
  const year = today().slice(0, 4);
  const count = curriculumState.items.length;
  wrap.innerHTML = `
    <div class="cv-head">
      <div>
        <h2>Currículo</h2>
        <p class="cv-muted">Registre cada qualificação quando ela acontece — o currículo se monta sozinho.</p>
      </div>
      <button type="button" class="primary-button cv-primary" data-cv="new">+ Registrar</button>
    </div>
    <div class="cv-stats">
      <div class="cv-stat"><b>${count}</b><span>${count === 1 ? "registro" : "registros"}</span></div>
      <div class="cv-stat"><b>${hours.byYear[year] || 0} h</b><span>de capacitação em ${year}</span></div>
      <div class="cv-stat"><b>${hours.total} h</b><span>de capacitação no total</span></div>
    </div>
    <div class="cv-tabs" role="tablist">
      <button type="button" class="cv-tab${cvTab === "items" ? " active" : ""}" data-cv="tab" data-tab="items" role="tab" aria-selected="${cvTab === "items"}">Registros</button>
      <button type="button" class="cv-tab${cvTab === "preview" ? " active" : ""}" data-cv="tab" data-tab="preview" role="tab" aria-selected="${cvTab === "preview"}">Ver currículo</button>
    </div>
    ${cvTab === "preview" ? renderCvPreview() : renderCvRecords()}`;
}

function renderCvRecords() {
  const p = curriculumState.profile;
  const profileEmpty = !p.name && !p.headline && !p.summary;
  const filled = CV_KINDS.filter((k) => cvItemsOf(k.key).length);
  const empty = CV_KINDS.filter((k) => !cvItemsOf(k.key).length);
  const hours = cvTrainingHours();
  const years = Object.keys(hours.byYear).sort().reverse();
  const field = ([key, label, max]) => `<label>${escapeHtml(label)}<input data-cv-profile="${key}" maxlength="${max}" value="${escapeHtml(p[key])}"${key === "email" ? ' type="email"' : key === "link" ? ' inputmode="url" autocapitalize="off"' : ""} /></label>`;
  return `
    <details class="cv-panel cv-profile"${profileEmpty ? " open" : ""}>
      <summary><span>Seus dados</span><small>${escapeHtml([p.name, p.headline].filter(Boolean).join(" · ") || "nome, contato e resumo que abrem o currículo")}</small></summary>
      <div class="cv-profile-grid">${CV_PROFILE_FIELDS.map(field).join("")}</div>
      <label>Resumo profissional<textarea data-cv-profile="summary" rows="3" maxlength="2000" placeholder="Algumas linhas sobre sua trajetória e áreas de atuação">${escapeHtml(p.summary)}</textarea></label>
    </details>
    ${filled.map((k) => `
      <section class="cv-group">
        <div class="cv-group-head">
          <h3><span aria-hidden="true">${k.icon}</span> ${escapeHtml(k.label)} <small>${cvItemsOf(k.key).length}</small></h3>
          <button type="button" class="cv-link" data-cv="new" data-kind="${k.key}">+ Adicionar</button>
        </div>
        ${k.key === "curso" && years.length > 1 ? `<div class="cv-years">${years.map((y) => `<span>${y}: <b>${hours.byYear[y]} h</b></span>`).join("")}</div>` : ""}
        <ul class="cv-items">${cvItemsOf(k.key).map(renderCvItem).join("")}</ul>
      </section>`).join("")}
    ${filled.length ? "" : `<div class="cv-empty"><strong>Comece pelo que você já tem</strong><span>Sua graduação, o cargo atual, o último curso que fez. Depois é só ir registrando.</span></div>`}
    ${empty.length ? `<div class="cv-add-row"><span>Adicionar em</span>${empty.map((k) => `<button type="button" class="cv-chip" data-cv="new" data-kind="${k.key}">${k.icon} ${escapeHtml(k.label)}</button>`).join("")}</div>` : ""}`;
}

function renderCvItem(item) {
  const meta = cvItemMeta(item);
  const period = cvPeriodLabel(item);
  return `<li>
    <button type="button" class="cv-item${item.hidden ? " is-hidden" : ""}" data-cv="edit" data-id="${escapeHtml(item.id)}">
      <span class="cv-item-main">
        <strong>${escapeHtml(item.title)}</strong>
        ${meta ? `<small>${escapeHtml(meta)}</small>` : ""}
        ${item.notes ? `<span class="cv-item-notes">${escapeHtml(item.notes)}</span>` : ""}
      </span>
      <span class="cv-item-side">
        ${period ? `<span class="cv-when${item.current ? " now" : ""}">${escapeHtml(period)}</span>` : ""}
        ${item.hours ? `<span class="cv-badge">${item.hours} h</span>` : ""}
        ${item.hidden ? `<span class="cv-badge soft">fora do currículo</span>` : ""}
      </span>
    </button>
    ${item.link ? `<a class="cv-cert" href="${escapeHtml(item.link)}" target="_blank" rel="noopener">certificado ↗</a>` : ""}
  </li>`;
}

function renderCvPreview() {
  const p = curriculumState.profile;
  const contact = [p.registry, p.email, p.phone, p.city].filter(Boolean);
  const sections = CV_KINDS.map((k) => [k, cvItemsOf(k.key, { onlyVisible: true })]).filter(([, list]) => list.length);
  if (!sections.length && !p.name) {
    return `<div class="cv-empty"><strong>Ainda não há o que mostrar</strong><span>Preencha seus dados e registre suas qualificações na aba Registros.</span></div>`;
  }
  return `
    <div class="cv-preview-actions">
      <button type="button" class="secondary-button" data-cv="copy">Copiar texto</button>
      <button type="button" class="primary-button cv-primary" data-cv="print">Imprimir / salvar PDF</button>
    </div>
    <article class="cv-sheet" id="cvSheet">
      <header>
        <h1>${escapeHtml(p.name || "Seu nome")}</h1>
        ${p.headline ? `<p class="cv-sheet-headline">${escapeHtml(p.headline)}</p>` : ""}
        ${contact.length ? `<p class="cv-sheet-contact">${contact.map(escapeHtml).join(" · ")}</p>` : ""}
        ${p.link ? `<p class="cv-sheet-contact"><a href="${escapeHtml(/^https?:\/\//i.test(p.link) ? p.link : "https://" + p.link)}" target="_blank" rel="noopener">${escapeHtml(p.link)}</a></p>` : ""}
      </header>
      ${p.summary ? `<section><h2>Resumo</h2><p>${escapeHtml(p.summary)}</p></section>` : ""}
      ${sections.map(([k, list]) => `
        <section>
          <h2>${escapeHtml(k.label)}</h2>
          <ul>${list.map((it) => {
            const period = cvPeriodLabel(it);
            const meta = cvItemMeta(it);
            return `<li>
              <div class="cv-sheet-row"><strong>${escapeHtml(it.title)}</strong>${period ? `<span>${escapeHtml(period)}</span>` : ""}</div>
              ${meta || it.hours ? `<div class="cv-sheet-meta">${escapeHtml([meta, it.hours ? it.hours + " h" : ""].filter(Boolean).join(" · "))}</div>` : ""}
              ${it.notes ? `<p>${escapeHtml(it.notes)}</p>` : ""}
            </li>`;
          }).join("")}</ul>
        </section>`).join("")}
    </article>`;
}

// Versão em texto simples, para colar num formulário ou documento.
function curriculumPlainText() {
  const p = curriculumState.profile;
  const lines = [];
  if (p.name) lines.push(p.name.toUpperCase());
  if (p.headline) lines.push(p.headline);
  const contact = [p.registry, p.email, p.phone, p.city, p.link].filter(Boolean);
  if (contact.length) lines.push(contact.join(" · "));
  if (p.summary) lines.push("", "RESUMO", p.summary);
  CV_KINDS.forEach((k) => {
    const list = cvItemsOf(k.key, { onlyVisible: true });
    if (!list.length) return;
    lines.push("", k.label.toUpperCase());
    list.forEach((it) => {
      const extra = [cvItemMeta(it), cvPeriodLabel(it), it.hours ? it.hours + " h" : ""].filter(Boolean).join(" · ");
      lines.push("- " + it.title + (extra ? " — " + extra : ""));
      if (it.notes) lines.push("  " + it.notes);
    });
  });
  return lines.join("\n").trim();
}

// Copia a folha para fora do layout do app (que tem menu, rolagem e
// cabeçalho): na impressão só ela aparece e quebra em páginas normalmente.
function printCurriculum() {
  const sheet = $("#cvSheet");
  if (!sheet) return;
  let root = $("#cvPrintRoot");
  if (!root) {
    root = document.createElement("div");
    root.id = "cvPrintRoot";
    document.body.appendChild(root);
  }
  root.innerHTML = sheet.outerHTML.replace(' id="cvSheet"', "");
  document.body.classList.add("cv-printing");
  // Sem limpar por tempo: no iPhone o print() volta antes de a folha ser
  // gerada, e a cópia (invisível na tela) precisa continuar lá até o fim.
  const done = () => { document.body.classList.remove("cv-printing"); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  try { window.print(); } catch (e) { console.warn("Impressão indisponível:", e); done(); }
}

// ---- Janela de registro ----
function openCurriculumModal(item, kind) {
  const f = $("#cvForm");
  if (!f) return;
  cvEditingId = item ? item.id : null;
  f.reset();
  const select = f.elements.namedItem("kind");
  select.innerHTML = CV_KINDS.map((k) => `<option value="${k.key}">${k.icon} ${escapeHtml(k.label)}</option>`).join("");
  const values = item || { kind: kind || "curso" };
  select.value = values.kind;
  ["title", "org", "start", "end", "link", "notes"].forEach((name) => { f.elements.namedItem(name).value = values[name] || ""; });
  f.elements.namedItem("hours").value = values.hours || "";
  f.elements.namedItem("current").checked = Boolean(values.current);
  f.elements.namedItem("hidden").checked = Boolean(values.hidden);
  updateCurriculumFormFields(values.level || "");
  $("#cvModalTitle").textContent = item ? "Editar registro" : "Novo registro";
  $("#cvDelete").classList.toggle("hidden", !item);
  $("#cvBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("title").focus(), 30);
}

// Mostra só os campos que fazem sentido para o tipo escolhido.
function updateCurriculumFormFields(level) {
  const f = $("#cvForm");
  const def = cvKind(f.elements.namedItem("kind").value);
  const show = (name, visible) => f.querySelector(`[data-cv-field="${name}"]`).classList.toggle("hidden", !visible);
  f.querySelector('[data-cv-field="title"] span').textContent = def.title;
  f.elements.namedItem("title").placeholder = def.placeholder || "";
  show("org", Boolean(def.org));
  if (def.org) f.querySelector('[data-cv-field="org"] span').textContent = def.org;
  const levelSelect = f.elements.namedItem("levelSelect");
  const levelText = f.elements.namedItem("levelText");
  const current = level !== undefined ? level : (def.levels ? levelSelect.value : levelText.value);
  show("levelSelect", Boolean(def.levels));
  show("levelText", Boolean(def.levelLabel));
  if (def.levels) {
    const options = def.levels.includes(current) || !current ? def.levels : [...def.levels, current];
    levelSelect.innerHTML = `<option value="">—</option>` + options.map((l) => `<option>${escapeHtml(l)}</option>`).join("");
    levelSelect.value = current || "";
  }
  if (def.levelLabel) {
    f.querySelector('[data-cv-field="levelText"] span').textContent = def.levelLabel;
    levelText.value = current || "";
  }
  const isCurrent = f.elements.namedItem("current").checked;
  show("start", def.dates === "range");
  show("end", def.dates !== "none" && !(def.dates === "range" && isCurrent));
  show("current", def.dates === "range");
  f.querySelector('[data-cv-field="end"] span').textContent = def.dates === "single" ? def.dateLabel : "Até";
  show("hours", Boolean(def.hours));
}

function closeCurriculumModal() {
  $("#cvBackdrop")?.classList.add("hidden");
  cvEditingId = null;
}

function submitCurriculum(event) {
  event.preventDefault();
  const f = event.target;
  const get = (name) => f.elements.namedItem(name).value;
  const def = cvKind(get("kind"));
  const data = {
    kind: def.key,
    title: get("title"),
    org: get("org"),
    level: def.levels ? get("levelSelect") : get("levelText"),
    start: get("start"),
    end: get("end"),
    current: f.elements.namedItem("current").checked,
    hours: get("hours"),
    link: get("link").trim(),
    notes: get("notes"),
    hidden: f.elements.namedItem("hidden").checked
  };
  if (!data.title.trim()) return;
  if (data.link && !/^https?:\/\//i.test(data.link)) data.link = "https://" + data.link;
  const existing = curriculumState.items.find((it) => it.id === cvEditingId);
  if (existing) Object.assign(existing, data);
  else curriculumState.items.push({ id: makeId(), createdAt: new Date().toISOString(), ...data });
  saveCurriculum();
  closeCurriculumModal();
  cvTab = "items";
  renderCurriculum();
  showToast(existing ? "Registro atualizado." : "Qualificação registrada! 🎓");
}

function deleteCurriculumItem() {
  const item = curriculumState.items.find((it) => it.id === cvEditingId);
  if (!item || !confirm(`Excluir "${item.title}" do currículo?`)) return;
  curriculumState.items = curriculumState.items.filter((it) => it.id !== item.id);
  saveCurriculum();
  closeCurriculumModal();
  renderCurriculum();
}

function initCurriculum() {
  const wrap = $("#curriculumSection");
  if (!wrap) return;
  wrap.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-cv]");
    if (!btn) return;
    const action = btn.dataset.cv;
    if (action === "new") return openCurriculumModal(null, btn.dataset.kind);
    if (action === "edit") return openCurriculumModal(curriculumState.items.find((it) => it.id === btn.dataset.id));
    if (action === "tab") { cvTab = btn.dataset.tab === "preview" ? "preview" : "items"; return renderCurriculum(); }
    if (action === "print") return printCurriculum();
    if (action === "copy") {
      const text = curriculumPlainText();
      const copy = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text) : Promise.reject(new Error("sem área de transferência"));
      copy.then(() => showToast("Currículo copiado.")).catch(() => showToast("Não foi possível copiar neste navegador."));
    }
  });
  // Dados pessoais: salvam ao sair do campo, sem redesenhar enquanto digita.
  wrap.addEventListener("change", (event) => {
    const key = event.target.dataset.cvProfile;
    if (!key) return;
    curriculumState.profile[key] = event.target.value;
    saveCurriculum();
    const summary = wrap.querySelector(".cv-profile summary small");
    const p = curriculumState.profile;
    if (summary) summary.textContent = [p.name, p.headline].filter(Boolean).join(" · ") || "nome, contato e resumo que abrem o currículo";
  });
  const f = $("#cvForm");
  f?.addEventListener("submit", submitCurriculum);
  f?.addEventListener("change", (event) => {
    if (event.target.name === "kind") updateCurriculumFormFields("");
    else if (event.target.name === "current") updateCurriculumFormFields();
  });
  $("#cvClose")?.addEventListener("click", closeCurriculumModal);
  $("#cvCancel")?.addEventListener("click", closeCurriculumModal);
  $("#cvDelete")?.addEventListener("click", deleteCurriculumItem);
  $("#cvBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeCurriculumModal(); });
}
