// ==================== Estudos · Edital (IA) ====================
// Arquivos anexados (ainda não enviados) e seleção de tópicos da última análise.
let editalFiles = [];
let editalSelectedTopics = new Set();

function editalPriorityLabel(p) {
  return p === "alta" ? "Alta" : p === "baixa" ? "Baixa" : "Média";
}

function renderEditalFileChips() {
  const wrap = document.getElementById("editalFileChips");
  if (!wrap) return;
  wrap.innerHTML = "";
  editalFiles.forEach((f, idx) => {
    const chip = document.createElement("span");
    chip.className = "edital-file-chip";
    const label = document.createElement("span");
    label.textContent = "📄 " + f.name;
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "×";
    del.title = "Remover arquivo";
    del.addEventListener("click", () => {
      editalFiles.splice(idx, 1);
      renderEditalFileChips();
    });
    chip.appendChild(label);
    chip.appendChild(del);
    wrap.appendChild(chip);
  });
}

function fileToText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsText(file);
  });
}

async function onEditalFilesSelected() {
  const input = document.getElementById("editalFileInput");
  const files = input && input.files ? Array.from(input.files) : [];
  for (const file of files) {
    try {
      if ((file.type || "").includes("pdf")) {
        showToast("PDF não é mais suportado. Anexe uma imagem ou .txt, ou cole o texto do edital.");
        continue;
      }
      const isText = (file.type || "").startsWith("text/") || /\.txt$/i.test(file.name);
      if (isText) {
        const text = await fileToText(file);
        editalFiles.push({ name: file.name, kind: "text", text });
      } else {
        const dataUrl = await fileToDataUrl(file);
        const base64 = String(dataUrl).split(",")[1] || "";
        editalFiles.push({ name: file.name, kind: "binary", mimeType: file.type || "application/octet-stream", base64 });
      }
    } catch (e) {
      console.warn("Erro ao ler arquivo do edital:", e);
    }
  }
  if (input) input.value = "";
  renderEditalFileChips();
}

function editalDisplayName(item) {
  return item.examName || item.banca || "Edital sem nome";
}

function renderEditalHistory() {
  const wrap = document.getElementById("editalHistory");
  if (!wrap) return;
  const history = studiesState.editalHistory;
  wrap.classList.toggle("hidden", history.length === 0);
  if (!history.length) { wrap.innerHTML = ""; return; }
  const dateFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
  wrap.innerHTML =
    "<div class='edital-history-head'><h3>Editais salvos</h3><span>" + history.length + (history.length === 1 ? " análise" : " análises") + "</span></div>" +
    "<div class='edital-history-list'>" +
    history.map((h) => {
      const added = h.topics.filter((t) => t.added).length;
      const isActive = h.id === studiesState.editalActiveId;
      return "<div class='edital-history-item" + (isActive ? " active" : "") + "'>" +
        "<button type='button' class='edital-history-open' data-edital-open='" + escapeHtml(h.id) + "' aria-pressed='" + isActive + "'>" +
        "<strong>" + escapeHtml(editalDisplayName(h)) + "</strong>" +
        "<small>" + [h.banca && h.examName ? h.banca : "", dateFmt.format(new Date(h.analyzedAt)), h.topics.length + (h.topics.length === 1 ? " tópico" : " tópicos"), added ? added + (added === 1 ? " virou tarefa" : " viraram tarefas") : ""].filter(Boolean).map(escapeHtml).join(" · ") + "</small>" +
        "</button>" +
        "<button type='button' class='edital-history-delete' data-edital-delete='" + escapeHtml(h.id) + "' aria-label='Excluir análise de " + escapeHtml(editalDisplayName(h)) + "'>×</button>" +
        "</div>";
    }).join("") +
    "</div>";
  wrap.querySelectorAll("[data-edital-open]").forEach((btn) => btn.addEventListener("click", () => {
    const id = btn.dataset.editalOpen;
    if (studiesState.editalActiveId === id) return;
    setActiveEdital(id);
    const active = activeEdital();
    editalSelectedTopics = new Set(active ? active.topics.map((t, i) => (t.added ? -1 : i)).filter((i) => i >= 0) : []);
    saveStudies();
    renderEditalPanel();
    document.getElementById("editalResult")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  wrap.querySelectorAll("[data-edital-delete]").forEach((btn) => btn.addEventListener("click", () => {
    const item = studiesState.editalHistory.find((h) => h.id === btn.dataset.editalDelete);
    if (!item || !confirm("Excluir a análise \"" + editalDisplayName(item) + "\"? As tarefas já criadas a partir dela continuam.")) return;
    studiesState.editalHistory = studiesState.editalHistory.filter((h) => h.id !== item.id);
    if (studiesState.editalActiveId === item.id) { setActiveEdital(""); editalSelectedTopics.clear(); }
    saveStudies();
    renderEditalPanel();
  }));
}

function renderEditalPanel() {
  renderEditalPacks();
  renderEditalFileChips();
  renderEditalHistory();
  const analysis = activeEdital();
  const resultWrap = document.getElementById("editalResult");
  const topicsWrap = document.getElementById("editalTopics");
  const actionsWrap = document.getElementById("editalTopicsActions");
  if (!resultWrap || !topicsWrap) return;
  if (!analysis) {
    resultWrap.innerHTML = "";
    resultWrap.classList.add("hidden");
    topicsWrap.innerHTML = "";
    if (actionsWrap) actionsWrap.classList.add("hidden");
    return;
  }
  resultWrap.classList.remove("hidden");
  resultWrap.innerHTML = "";

  const head = document.createElement("div");
  head.className = "edital-head";
  head.innerHTML =
    "<h3>" + escapeHtml(analysis.examName || "Análise do edital") + "</h3>" +
    (analysis.banca ? "<span class='health-badge'>" + escapeHtml(analysis.banca) + "</span>" : "") +
    "<small class='edital-analyzed-at'>Analisado em " + escapeHtml(new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(analysis.analyzedAt))) + "</small>";
  resultWrap.appendChild(head);

  if (analysis.summary) {
    const summary = document.createElement("p");
    summary.className = "edital-summary";
    summary.textContent = analysis.summary;
    resultWrap.appendChild(summary);
  }

  if (actionsWrap) actionsWrap.classList.toggle("hidden", analysis.topics.length === 0);

  topicsWrap.innerHTML = "";
  analysis.topics.forEach((t, idx) => {
    const row = document.createElement("label");
    row.className = "edital-topic-row priority-" + t.priority;
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "edital-topic-check";
    checkbox.checked = editalSelectedTopics.has(idx);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) editalSelectedTopics.add(idx);
      else editalSelectedTopics.delete(idx);
    });
    const body = document.createElement("div");
    body.className = "edital-topic-body";
    body.innerHTML =
      "<div class='edital-topic-top'>" +
      "<span class='edital-topic-title'>" + escapeHtml(t.title) + (t.added ? " <span class='edital-added-tag'>✓ já é tarefa</span>" : "") + "</span>" +
      "<span class='edital-priority-badge priority-" + t.priority + "'>" + editalPriorityLabel(t.priority) + "</span>" +
      "</div>" +
      "<div class='edital-topic-meta'><span class='note-subject-tag'>" + escapeHtml(t.subject) + "</span>" +
      (t.reason ? " " + escapeHtml(t.reason) : "") + "</div>";
    row.appendChild(checkbox);
    row.appendChild(body);
    topicsWrap.appendChild(row);
  });
}

async function analyzeEdital() {
  const textInput = document.getElementById("editalTextInput");
  const concursoInput = document.getElementById("editalConcursoInput");
  const bancaInput = document.getElementById("editalBancaInput");
  const pastedText = textInput ? textInput.value.trim() : "";
  const concurso = concursoInput ? concursoInput.value.trim() : "";
  const banca = bancaInput ? bancaInput.value.trim() : "";
  const textFiles = editalFiles.filter((f) => f.kind === "text");
  const binaryFiles = editalFiles.filter((f) => f.kind === "binary");
  const contextLines = [
    concurso ? "Concurso/cargo informado pelo usuário: " + concurso : "",
    banca ? "Banca organizadora informada pelo usuário: " + banca : ""
  ].filter(Boolean).join("\n");
  const mergedText = [contextLines, pastedText, ...textFiles.map((f) => "[" + f.name + "]\n" + f.text)].filter(Boolean).join("\n\n");
  if (!mergedText && !binaryFiles.length) { showToast("Informe ao menos o concurso/banca, cole o texto ou anexe um arquivo."); return; }
  const btn = document.getElementById("editalAnalyzeBtn");
  const loading = document.getElementById("editalLoading");
  if (btn) btn.disabled = true;
  if (loading) loading.classList.remove("hidden");
  document.getElementById("editalResult")?.classList.add("hidden");
  document.getElementById("editalTopicsActions")?.classList.add("hidden");
  try {
    const res = await fetch(STUDIES_IA_ENDPOINT, {
      method: "POST",
      headers: await aiRequestHeaders(),
      body: JSON.stringify({
        prompt: mergedText,
        files: binaryFiles.map((f) => ({ mimeType: f.mimeType, data: f.base64 }))
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error((data.error || "Erro ao analisar o edital.") + (data.detail ? " — " + data.detail : ""));
    const normalized = normalizeEditalAnalysis({ ...data, analyzedAt: Date.now() });
    if (!normalized) {
      console.warn("assistente-estudos: resposta em formato inesperado", data);
      throw new Error("Não foi possível ler a análise do edital agora. Tente de novo em alguns instantes.");
    }
    const saved = { ...normalized, id: makeId() };
    studiesState.editalHistory = [saved, ...studiesState.editalHistory].slice(0, EDITAL_HISTORY_MAX);
    setActiveEdital(saved.id);
    editalSelectedTopics = new Set(saved.topics.map((_, i) => i));
    saveStudies();
    renderEditalPanel();
    showToast(saved.topics.length + " tópicos encontrados. A análise ficou salva em \"Editais salvos\".");
  } catch (err) {
    console.error(err);
    showToast(err.message || "Erro ao analisar o edital.");
  } finally {
    if (btn) btn.disabled = false;
    if (loading) loading.classList.add("hidden");
  }
}

function toggleSelectAllEditalTopics() {
  const analysis = activeEdital();
  if (!analysis) return;
  if (editalSelectedTopics.size === analysis.topics.length) {
    editalSelectedTopics.clear();
  } else {
    editalSelectedTopics = new Set(analysis.topics.map((_, i) => i));
  }
  renderEditalPanel();
}

function ensureStudySubject(name) {
  const existing = studiesState.subjects.find((s) => s.name.toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;
  const sub = { id: makeId(), name, color: "amber" };
  studiesState.subjects.push(sub);
  return sub.id;
}

function addSelectedEditalTopics() {
  const analysis = activeEdital();
  if (!analysis || !editalSelectedTopics.size) { showToast("Selecione ao menos um tópico."); return; }
  let added = 0;
  analysis.topics.forEach((t, idx) => {
    if (!editalSelectedTopics.has(idx)) return;
    t.added = true;
    const subjectId = ensureStudySubject(t.subject);
    studiesState.tasks.push({
      id: makeId(), title: t.title, subject: subjectId, date: "", done: false,
      createdAt: Date.now(), planId: "", reviewTopicId: "", notes: "", questions: [],
      stages: editalTopicStages(t.title)
    });
    added++;
  });
  const addedCount = added;
  setActiveEdital(analysis.id); // atualiza o espelho com os tópicos marcados como assunto
  editalSelectedTopics.clear();
  saveStudies();
  setStudiesTab("activities");
  showToast(addedCount + (addedCount === 1 ? " tema virou assunto" : " temas viraram assuntos") + " com as 3 etapas. Para espalhar pelos dias até a prova, use \"Montar plano\" em Provas.");
}

