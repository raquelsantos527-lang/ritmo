// ==================== Estudos · Entrada da tela ====================
// Cinco módulos (16-estudos-*.js): Meu dia · Edital · Erros · Radar · Biblioteca.
// Os documentos 4, 6 e 10 (estudos anteriores) continuam na nuvem, intactos, e
// seguem nos backups diários como arquivados.
const HEALTH_ROW_ID = 3;      // Saúde (arquivada)
const STUDIES_ROW_ID = 4;     // Estudos antigos (arquivado)
const STUDY_LIB_ROW_ID = 6;   // Jurisprudência e provas (arquivado)
const WORKOUT_ROW_ID = 8;     // Treinos (arquivado)
// Cópias locais dos Estudos antigos: só a nuvem e os backups guardam esses dados agora.
try { ["ritmo-studies-v1", "ritmo-study-lib-v1"].forEach((k) => localStorage.removeItem(k)); } catch {}

let studiesTab = "dia";

// O contador do menu mostra as revisões vencidas (assuntos e erros).
function studiesCountBadge() {
  return estReviewsDueOn(today()) + estReviewsLateOn(today());
}

function updateStudiesNavCount() {
  const el = $("#studiesCount");
  if (el) el.textContent = studiesCountBadge();
}

function renderStudies() {
  if (currentView !== "studies") return;
  updateStudiesNavCount();
  $$("#studiesTabs [data-studies-tab]").forEach((t) => t.classList.toggle("active", t.dataset.studiesTab === studiesTab));
  renderEstTab();
}

function setStudiesTab(tab) {
  studiesTab = EST_TABS.includes(tab) ? tab : "dia";
  renderStudies();
}

function initStudiesScreen() {
  $("#studiesTabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-studies-tab]");
    if (btn) { setStudiesTab(btn.dataset.studiesTab); window.scrollTo({ top: 0 }); }
  });
}
