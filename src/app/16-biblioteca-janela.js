// ==================== Estudos · Biblioteca · Janela genérica ====================
// Uma janela só (#anpdDialog, nome herdado da antiga preparação ANPD) serve a
// todos os formulários da Biblioteca: título, corpo em HTML e o que fazer ao
// salvar. onSubmit devolve algo verdadeiro para fechar ("saved" redesenha Estudos).
let appDialogSubmit = null;
function appOpenDialog(title, body, onSubmit, { submit = "Salvar", extra = "" } = {}) {
  const backdrop = $("#anpdDialogBackdrop");
  const box = $("#anpdDialog");
  if (!backdrop || !box) return;
  appDialogSubmit = onSubmit;
  box.innerHTML = `<div class="modal-header"><h2>${escapeHtml(title)}</h2><button class="icon-button" type="button" data-an-close aria-label="Fechar">×</button></div>
    <form id="anpdDialogForm" class="an-form">${body}<div class="modal-actions an-modal-actions">${extra}<span class="an-spacer"></span><button class="secondary-button" type="button" data-an-close>Cancelar</button><button class="primary-button" type="submit">${escapeHtml(submit)}</button></div></form>`;
  backdrop.classList.remove("hidden");
  setTimeout(() => box.querySelector("input, select, textarea")?.focus(), 30);
}
function appCloseDialog() {
  $("#anpdDialogBackdrop")?.classList.add("hidden");
  appDialogSubmit = null;
}
const appField = (label, control, hint) => `<label class="an-field">${label}${control}${hint ? `<small>${hint}</small>` : ""}</label>`;
const appOptions = (list, current) => list.map(([v, l]) => `<option value="${escapeHtml(v)}"${String(v) === String(current) ? " selected" : ""}>${escapeHtml(l)}</option>`).join("");
const appVal = (form, name) => (form.elements[name] ? form.elements[name].value : "");

function initAppDialog() {
  const backdrop = $("#anpdDialogBackdrop");
  backdrop?.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-an-close]")) appCloseDialog();
  });
  $("#anpdDialog")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!appDialogSubmit) return;
    const result = appDialogSubmit(e.target);
    if (!result) return;
    appCloseDialog();
    renderStudies();
  });
}
initAppDialog();
