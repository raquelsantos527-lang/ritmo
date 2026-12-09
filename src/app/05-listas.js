/* ============================= LISTAS ============================= */
// Três listas do dia a dia: compras de mercado, compras de consumo e coisas
// para resolver na vida. Substituem a Beleza (dez/2026): o documento 5 (Beleza)
// continua na nuvem, intacto, e segue nos backups como arquivado.
//
// Um documento só no Firestore (LISTS_ROW_ID), sincronizado como a Biblioteca
// e incluído no backup diário. Um item pode ter lembrete (data e hora): ele
// aparece em "Seu dia" e, com os lembretes ativados, chega no celular. Nada
// volta para a lista sozinho: o que foi comprado fica em "Comprados" até a
// pessoa trazer de volta (↺) ou limpar.
const LISTS_STORAGE_KEY = "ritmo-lists-v1";
const LISTS_ROW_ID = 11;
const BEAUTY_ROW_ID = 5; // Beleza (arquivada)
const LISTS = [
  { id: "mercado", name: "Mercado", icon: "🛒", hint: "Compras de mercado", placeholder: "Ex.: café, leite, frutas", doneLabel: "Comprados", empty: "Nada para comprar no mercado." },
  { id: "consumo", name: "Consumo", icon: "🛍", hint: "Compras de consumo: casa, roupas, presentes…", placeholder: "Ex.: lâmpada da sala", doneLabel: "Comprados", empty: "Nenhuma compra pendente." },
  { id: "resolver", name: "Resolver", icon: "📌", hint: "Coisas para resolver na vida", placeholder: "Ex.: renovar a CNH", doneLabel: "Resolvidas", empty: "Nada pendente para resolver." }
];
let listsTab = "mercado";

function listsEmpty() {
  return { version: 1, items: [] };
}
function normalizeLists(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const hhmm = (v) => (/^\d{2}:\d{2}$/.test(String(v || "")) ? String(v) : "");
  const ids = LISTS.map((l) => l.id);
  const items = (Array.isArray(r.items) ? r.items : []).map((i) => ({
    id: str(i && i.id, 80) || makeId(),
    list: ids.includes(i && i.list) ? i.list : "mercado",
    name: str(i && i.name, 160).trim(),
    qty: str(i && i.qty, 20).trim(),
    note: str(i && i.note, 300).trim(),
    remindOn: iso(i && i.remindOn),
    remindAt: hhmm(i && i.remindAt),
    done: Boolean(i && i.done),
    doneAt: iso(i && i.doneAt),
    order: Number.isFinite(Number(i && i.order)) ? Number(i.order) : 0,
    createdAt: Number(i && i.createdAt) || Date.now()
  })).filter((i) => i.name);
  return { version: 1, items };
}

let listsState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(LISTS_STORAGE_KEY) || "null");
    if (stored) return normalizeLists(stored);
  } catch {}
  return listsEmpty();
})();

function saveLists() {
  listsState = normalizeLists(listsState);
  try { localStorage.setItem(LISTS_STORAGE_KEY, JSON.stringify(listsState)); }
  catch (e) { console.warn("localStorage das listas cheio:", e); }
  syncListsToCloud();
  updateListsNavCount();
  if (typeof syncPushRemindersSoon === "function") syncPushRemindersSoon();
}
function syncListsToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!listsHydrated) return deferCloudWrite(LISTS_ROW_ID);
  fsSet(LISTS_ROW_ID, listsState).catch((error) => console.warn("Listas sync error:", error));
}
function applyListsRemote(data) {
  listsHydrated = true;
  if (!data) return;
  if (isTypingNow()) { retryRemoteApplyLater("lists", () => applyListsRemote(data)); return; }
  listsState = normalizeLists(data);
  try { localStorage.setItem(LISTS_STORAGE_KEY, JSON.stringify(listsState)); } catch {}
  if (typeof render === "function") { try { render(); } catch {} }
}
function listenToLists() {
  if (!fsDb) return;
  return fsWatch(LISTS_ROW_ID, (data) => {
    if (data) applyListsRemote(data);
    else listsHydrated = true;
  });
}

// ---- Regras ----
function listsPending(listId) {
  return listsState.items.filter((i) => i.list === listId && !i.done)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}
function listsDone(listId) {
  return listsState.items.filter((i) => i.list === listId && i.done)
    .sort((a, b) => (b.doneAt || "").localeCompare(a.doneAt || "") || b.createdAt - a.createdAt);
}
function listsPendingCount() {
  return listsState.items.filter((i) => !i.done).length;
}
function listsAddItem(listId, name, extra = {}) {
  const clean = String(name || "").trim();
  if (!clean) return null;
  const pending = listsPending(listId);
  // Mesmo nome já pendente na lista: não duplica.
  const same = pending.find((i) => normalizeSearchText(i.name) === normalizeSearchText(clean));
  if (same) return same;
  // Mesmo nome já comprado: volta para a lista em vez de criar outro.
  const old = listsDone(listId).find((i) => normalizeSearchText(i.name) === normalizeSearchText(clean));
  if (old) {
    Object.assign(old, { done: false, doneAt: "", order: pending.length + 1 }, extra);
    saveLists();
    return old;
  }
  const item = { id: makeId(), list: listId, name: clean, qty: "", note: "", remindOn: "", remindAt: "", done: false, doneAt: "", order: pending.length + 1, createdAt: Date.now(), ...extra };
  listsState.items.push(item);
  saveLists();
  return item;
}
function listsToggle(id, done) {
  const item = listsState.items.find((i) => i.id === id);
  if (!item) return;
  item.done = Boolean(done);
  item.doneAt = done ? today() : "";
  if (done) { item.remindOn = ""; item.remindAt = ""; }
  else item.order = listsPending(item.list).length + 1;
  saveLists();
}
function listsRemove(id) {
  listsState.items = listsState.items.filter((i) => i.id !== id);
  saveLists();
}
function listsClearDone(listId) {
  listsState.items = listsState.items.filter((i) => !(i.list === listId && i.done));
  saveLists();
}
// "Levar para o dia": vira tarefa na data escolhida e sai da lista.
function listsToTask(id, date) {
  const item = listsState.items.find((i) => i.id === id);
  if (!item) return null;
  const list = LISTS.find((l) => l.id === item.list);
  const title = item.list === "resolver" ? item.name : `${list.id === "mercado" ? "Mercado" : "Comprar"}: ${item.name}`;
  const task = normalizeTask({ title, date: date || today(), notes: item.note || "", time: item.remindAt || "" });
  tasks.push(task);
  save();
  listsRemove(id);
  return task;
}
// Lembretes que já chegaram (hoje ou antes), para "Seu dia".
function listsRemindersDue(iso) {
  const day = iso || today();
  return listsState.items.filter((i) => !i.done && i.remindOn && i.remindOn <= day)
    .sort((a, b) => (a.remindOn + a.remindAt).localeCompare(b.remindOn + b.remindAt));
}
function buildListsPushReminders(now) {
  return listsState.items.filter((i) => !i.done && i.remindOn).map((i) => {
    const [y, m, d] = i.remindOn.split("-").map(Number);
    const [hh, mm] = (i.remindAt || "09:00").split(":").map(Number);
    const list = LISTS.find((l) => l.id === i.list);
    return {
      taskId: "lists-" + i.id,
      title: `${list.icon} ${i.name}`,
      body: `Lembrete da lista ${list.name}${i.note ? " · " + i.note : ""}`,
      fireAt: new Date(y, m - 1, d, hh, mm)
    };
  }).filter((r) => r.fireAt.getTime() > now.getTime());
}

// ---- Tela ----
function updateListsNavCount() {
  const badge = $("#listsCount");
  if (badge) badge.textContent = listsPendingCount();
}
function listsReminderText(i) {
  if (!i.remindOn) return "";
  const when = i.remindOn === today() ? "hoje" : formatShortDate(i.remindOn);
  return `🔔 ${when}${i.remindAt ? " às " + i.remindAt : ""}`;
}
function listsRowHtml(i) {
  const meta = [i.qty, i.note, listsReminderText(i)].filter(Boolean).map(escapeHtml).join(" · ");
  const late = !i.done && i.remindOn && i.remindOn < today();
  return `
    <li class="ls-row${i.done ? " done" : ""}${late ? " late" : ""}" data-ls-row="${escapeHtml(i.id)}">
      <label class="ls-check">
        <input type="checkbox" data-ls-check="${escapeHtml(i.id)}" ${i.done ? "checked" : ""} />
        <span><b>${escapeHtml(i.name)}</b>${meta ? `<small>${meta}</small>` : ""}</span>
      </label>
      <div class="ls-tools">
        ${i.done
          ? `<button type="button" class="rt-mini" data-ls-again="${escapeHtml(i.id)}" title="Pôr de volta na lista">↺ De novo</button>`
          : `<button type="button" class="rt-mini" data-ls-today="${escapeHtml(i.id)}" title="Vira tarefa de hoje">→ Hoje</button>
             <button type="button" class="rt-mini" data-ls-edit="${escapeHtml(i.id)}" title="Quantidade, observação e lembrete">✎</button>`}
        <button type="button" class="icon-button" data-ls-remove="${escapeHtml(i.id)}" aria-label="Apagar ${escapeHtml(i.name)}">×</button>
      </div>
    </li>`;
}
function renderLists() {
  const section = $("#listsSection");
  if (!section) return;
  updateListsNavCount();
  const list = LISTS.find((l) => l.id === listsTab) || LISTS[0];
  const pending = listsPending(list.id);
  const done = listsDone(list.id);
  section.innerHTML = `
    <div class="ls-tabs" role="tablist">${LISTS.map((l) => {
      const n = listsPending(l.id).length;
      return `<button type="button" role="tab" class="ls-tab${l.id === list.id ? " active" : ""}" aria-selected="${l.id === list.id}" data-ls-tab="${l.id}">${l.icon} ${escapeHtml(l.name)}${n ? ` <b>${n}</b>` : ""}</button>`;
    }).join("")}</div>
    <article class="ls-card">
      <header class="ls-head"><h2>${list.icon} ${escapeHtml(list.name)}</h2><small>${escapeHtml(list.hint)}</small></header>
      <form class="ls-add" id="listsAddForm">
        <input name="name" maxlength="160" autocomplete="off" placeholder="${escapeHtml(list.placeholder)}" aria-label="Novo item" required />
        <button type="submit" class="primary-button">Adicionar</button>
      </form>
      ${pending.length ? `<ul class="ls-list">${pending.map(listsRowHtml).join("")}</ul>` : `<p class="ls-empty">${escapeHtml(list.empty)}</p>`}
    </article>
    ${done.length ? `
    <article class="ls-card ls-done">
      <header class="ls-head"><h3>✓ ${escapeHtml(list.doneLabel)}</h3>
        <button type="button" class="ls-link" data-ls-clear="${list.id}">Limpar</button></header>
      <ul class="ls-list">${done.slice(0, 40).map(listsRowHtml).join("")}</ul>
    </article>` : ""}`;
}
function openListsItemDialog(item) {
  const body = `
    ${appField("Item", `<input name="name" maxlength="160" required value="${escapeHtml(item.name)}">`)}
    ${appField("Quantidade", `<input name="qty" maxlength="20" placeholder="Ex.: 2 kg" value="${escapeHtml(item.qty)}">`)}
    ${appField("Observação", `<input name="note" maxlength="300" placeholder="Marca, loja, detalhe…" value="${escapeHtml(item.note)}">`)}
    <div class="ls-remind">
      ${appField("Lembrar em", `<input type="date" name="remindOn" value="${escapeHtml(item.remindOn)}">`)}
      ${appField("Às", `<input type="time" name="remindAt" value="${escapeHtml(item.remindAt)}">`, "Sem hora: 09:00")}
    </div>
    <p class="an-hint">O lembrete aparece em "Seu dia" na tela Hoje e, com os lembretes ativados, chega no celular. O item não volta sozinho para a lista.</p>`;
  appOpenDialog("Editar item", body, (form) => {
    const name = appVal(form, "name").trim();
    const current = listsState.items.find((i) => i.id === item.id);
    if (!name || !current) return Boolean(!current);
    Object.assign(current, { name, qty: appVal(form, "qty"), note: appVal(form, "note"), remindOn: appVal(form, "remindOn"), remindAt: appVal(form, "remindOn") ? appVal(form, "remindAt") : "" });
    saveLists();
    render();
    return true;
  });
}
function initListsEvents() {
  const section = $("#listsSection");
  if (!section) return;
  section.addEventListener("submit", (event) => {
    if (event.target.id !== "listsAddForm") return;
    event.preventDefault();
    const input = event.target.elements.name;
    const item = listsAddItem(listsTab, input.value);
    if (!item) return;
    renderLists();
    updateListsNavCount();
    section.querySelector("#listsAddForm input[name='name']")?.focus();
  });
  section.addEventListener("change", (event) => {
    const id = event.target.dataset && event.target.dataset.lsCheck;
    if (!id) return;
    listsToggle(id, event.target.checked);
    render();
  });
  section.addEventListener("click", (event) => {
    const d = event.target.closest("button")?.dataset || {};
    if (d.lsTab) { listsTab = d.lsTab; renderLists(); return; }
    if (d.lsAgain) { listsToggle(d.lsAgain, false); render(); return; }
    if (d.lsRemove) { listsRemove(d.lsRemove); render(); return; }
    if (d.lsClear) { listsClearDone(d.lsClear); render(); return; }
    if (d.lsEdit) { const item = listsState.items.find((i) => i.id === d.lsEdit); if (item) openListsItemDialog(item); return; }
    if (d.lsToday) {
      const task = listsToTask(d.lsToday, today());
      if (task) { render(); showToast(`"${task.title}" foi para o Hoje`); }
    }
  });
}
