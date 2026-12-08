// ==================== Estudos · Tela ====================
// Estudos é a Biblioteca (16-biblioteca-*.js): Hoje · Semana · Biblioteca ·
// Registros · Painel. O sistema anterior (assuntos com etapas, cronograma de
// 3 h, preparação ANPD, Provas e Caderno) saiu em dez/2026: os documentos 4 e 6
// continuam na nuvem, intactos, e seguem nos backups diários como arquivados.
const HEALTH_ROW_ID = 3;      // Saúde (arquivada)
const STUDIES_ROW_ID = 4;     // Estudos antigos (arquivado)
const STUDY_LIB_ROW_ID = 6;   // Jurisprudência e provas (arquivado)
const WORKOUT_ROW_ID = 8;     // Treinos (arquivado)
// Cópias locais dos Estudos antigos: só a nuvem e os backups guardam esses dados agora.
try { ["ritmo-studies-v1", "ritmo-study-lib-v1"].forEach((k) => localStorage.removeItem(k)); } catch {}

let studiesTab = "bhoje";

// O contador do menu mostra os blocos de hoje que faltam.
function studiesCountBadge() {
  return bibState.blocks.filter((b) => b.date === today() && b.status !== "feito").length;
}

function updateStudiesNavCount() {
  const el = $("#studiesCount");
  if (el) el.textContent = studiesCountBadge();
}

function renderStudies() {
  if (currentView !== "studies") return;
  updateStudiesNavCount();
  $$("#studiesTabs .studies-tab").forEach((t) => t.classList.toggle("active", t.dataset.studiesTab === studiesTab));
  renderBibTab();
}

function setStudiesTab(tab) {
  studiesTab = BIB_TABS.includes(tab) ? tab : "bhoje";
  renderStudies();
}

function initStudiesScreen() {
  $("#studiesTabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-studies-tab]");
    if (btn) setStudiesTab(btn.dataset.studiesTab);
  });
}
