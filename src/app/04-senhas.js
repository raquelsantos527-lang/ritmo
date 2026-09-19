/* ============================= SENHAS (cofre) ============================= */
// Criptografia de ponta a ponta. Cada senha é cifrada NESTE aparelho com uma
// chave derivada da senha mestra (PBKDF2-SHA256, 600 mil iterações → AES-GCM
// de 256 bits). Firestore, localStorage e backups diários só recebem texto
// cifrado. A senha mestra e a chave ficam só na memória enquanto o cofre está
// aberto; sem a senha mestra ninguém — nem o Ritmo, nem o Google — abre o
// cofre, e por isso ela também não pode ser recuperada.
const VAULT_ROW_ID = 7;
const VAULT_ITERATIONS = 600000;
const VAULT_AUTOLOCK_MS = 5 * 60 * 1000;
const VAULT_HIDDEN_LOCK_MS = 60 * 1000;
const VAULT_CHECK_TEXT = "ritmo-cofre-ok";
let vaultState = null;      // { v, salt, iterations, check, items: [{ id, iv, ct, updatedAt }] } ou null
let vaultKey = null;        // CryptoKey (não exportável) enquanto o cofre está aberto
let vaultItems = [];        // itens decifrados, só em memória
let vaultLockTimer = null;
let vaultHiddenAt = 0;
let vaultQuery = "";
let vaultEditingId = null;
let vaultBusy = false;
let vaultRevealed = new Set();
let vaultClipboardTimer = null;

function vaultStorageKey() {
  return "ritmo-vault-v1:" + (authUser ? authUser.uid : "anon");
}
function normalizeVault(raw) {
  if (!raw || typeof raw !== "object") return null;
  const b64ok = (v) => typeof v === "string" && /^[A-Za-z0-9+/=]+$/.test(v) && v.length <= 200000;
  const box = (b) => (b && b64ok(b.iv) && b64ok(b.ct) ? { iv: b.iv, ct: b.ct } : null);
  const check = box(raw.check);
  if (!b64ok(raw.salt) || !check) return null;
  return {
    v: 1,
    salt: raw.salt,
    iterations: Math.max(100000, Math.min(5000000, Math.round(Number(raw.iterations) || VAULT_ITERATIONS))),
    check,
    items: (Array.isArray(raw.items) ? raw.items : []).map((i) => {
      const b = box(i);
      return b && i.id ? { id: String(i.id).slice(0, 80), ...b, updatedAt: Number(i.updatedAt) || 0 } : null;
    }).filter(Boolean),
    createdAt: Number(raw.createdAt) || 0
  };
}
function loadLocalVault() {
  try { return normalizeVault(JSON.parse(localStorage.getItem(vaultStorageKey()) || "null")); } catch { return null; }
}

// ---- Criptografia (Web Crypto) ----
const vaultB64 = (bytes) => { let s = ""; new Uint8Array(bytes).forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };
const vaultUnB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
async function vaultDeriveKey(password, saltB64, iterations) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: vaultUnB64(saltB64), iterations, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
  );
}
// `bind` amarra o texto cifrado ao id do item: não dá para trocar um item
// cifrado de lugar com outro sem a decifragem falhar.
async function vaultEncrypt(key, value, bind) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(bind) }, key, new TextEncoder().encode(JSON.stringify(value)));
  return { iv: vaultB64(iv), ct: vaultB64(ct) };
}
async function vaultDecrypt(key, box, bind) {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: vaultUnB64(box.iv), additionalData: new TextEncoder().encode(bind) }, key, vaultUnB64(box.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
function vaultCryptoAvailable() {
  return Boolean(window.crypto && crypto.subtle && window.isSecureContext !== false);
}

// ---- Estado / sincronização ----
function saveVault() {
  if (!vaultState) return;
  try { localStorage.setItem(vaultStorageKey(), JSON.stringify(vaultState)); } catch (e) { console.warn("localStorage cofre:", e); }
  syncVaultToCloud();
}
function syncVaultToCloud() {
  if (!passwordReady || !fsDb || !vaultState) return;
  if (!vaultHydrated) return deferCloudWrite(VAULT_ROW_ID);
  fsSet(VAULT_ROW_ID, vaultState).catch((error) => console.warn("Vault sync error:", error));
}
async function applyVaultRemote(data) {
  vaultHydrated = true;
  const incoming = normalizeVault(data);
  if (!incoming) { if (currentView === "vault") renderVault(); return; }
  if (isTypingNow() && vaultKey) { retryRemoteApplyLater("vault", () => applyVaultRemote(data)); return; }
  const saltChanged = vaultState && vaultState.salt !== incoming.salt;
  vaultState = incoming;
  try { localStorage.setItem(vaultStorageKey(), JSON.stringify(vaultState)); } catch {}
  if (vaultKey && saltChanged) {
    lockVault("A senha mestra foi trocada em outro aparelho. Abra o cofre com a senha nova.");
    return;
  }
  if (vaultKey) await vaultDecryptAll();
  if (currentView === "vault") renderVault();
}
function listenToVault() {
  if (!fsDb) return;
  vaultState = loadLocalVault();
  return fsWatch(VAULT_ROW_ID, (data) => {
    if (data) applyVaultRemote(data);
    else vaultHydrated = true;
  });
}

// ---- Abrir / trancar ----
async function vaultDecryptAll() {
  const out = [];
  for (const box of vaultState ? vaultState.items : []) {
    try {
      const plain = await vaultDecrypt(vaultKey, box, box.id);
      out.push({ ...plain, id: box.id, updatedAt: box.updatedAt });
    } catch {
      out.push({ id: box.id, broken: true, updatedAt: box.updatedAt });
    }
  }
  vaultItems = out;
}
async function vaultCheckPassword(master) {
  const key = await vaultDeriveKey(master, vaultState.salt, vaultState.iterations);
  try {
    return (await vaultDecrypt(key, vaultState.check, "check")) === VAULT_CHECK_TEXT ? key : null;
  } catch {
    return null;
  }
}
function armVaultAutolock() {
  clearTimeout(vaultLockTimer);
  if (vaultKey) vaultLockTimer = setTimeout(() => lockVault("O cofre foi trancado por inatividade."), VAULT_AUTOLOCK_MS);
}
function lockVault(message) {
  const wasOpen = Boolean(vaultKey);
  vaultKey = null;
  vaultItems = [];
  vaultRevealed = new Set();
  vaultQuery = "";
  clearTimeout(vaultLockTimer);
  closeVaultItemModal();
  closeVaultMasterModal();
  if (currentView === "vault") renderVault();
  if (wasOpen && message) showToast(message);
}
// Chamado ao sair da conta ou trocar de conta.
function resetVaultForAccount() {
  lockVault();
  vaultState = null;
}
document.addEventListener("visibilitychange", () => {
  if (!vaultKey) return;
  if (document.visibilityState === "hidden") vaultHiddenAt = Date.now();
  else if (vaultHiddenAt && Date.now() - vaultHiddenAt > VAULT_HIDDEN_LOCK_MS) lockVault("O cofre foi trancado enquanto o app estava em segundo plano.");
});

// ---- Senhas: geração e força ----
function generateVaultPassword(length = 20) {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%&*-_=+?"];
  const all = sets.join("");
  const pick = (chars) => {
    // Amostragem por rejeição: sem viés para nenhum caractere.
    const limit = 256 - (256 % chars.length);
    const buf = new Uint8Array(1);
    do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
    return chars[buf[0] % chars.length];
  };
  const out = sets.map(pick);
  while (out.length < length) out.push(pick(all));
  for (let i = out.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join("");
}
function vaultStrength(password) {
  const p = String(password || "");
  if (!p) return { score: 0, label: "" };
  let pool = 0;
  if (/[a-z]/.test(p)) pool += 26;
  if (/[A-Z]/.test(p)) pool += 26;
  if (/\d/.test(p)) pool += 10;
  if (/[^A-Za-z0-9]/.test(p)) pool += 20;
  const bits = p.length * Math.log2(Math.max(pool, 1));
  if (bits < 40) return { score: 1, label: "Fraca" };
  if (bits < 60) return { score: 2, label: "Razoável" };
  if (bits < 80) return { score: 3, label: "Boa" };
  return { score: 4, label: "Forte" };
}

// ---- Tela ----
function vaultHost(url) {
  try { return new URL(/^https?:\/\//i.test(url) ? url : "https://" + url).hostname.replace(/^www\./, ""); } catch { return ""; }
}
function renderVault() {
  const wrap = $("#vaultSection");
  if (!wrap) return;
  if (!vaultCryptoAvailable()) {
    wrap.innerHTML = `<div class="vault-card vault-center"><h2>Senhas</h2><p>Este navegador não oferece a criptografia necessária para o cofre. Abra o Ritmo pelo endereço https://meuritmo.web.app.</p></div>`;
    return;
  }
  if (!vaultState && !vaultHydrated) {
    wrap.innerHTML = `<div class="vault-card vault-center"><p class="vault-muted">Carregando o cofre…</p></div>`;
    return;
  }
  if (!vaultState) {
    wrap.innerHTML = `
      <div class="vault-card vault-center">
        <div class="vault-lock-icon" aria-hidden="true">🔐</div>
        <h2>Crie seu cofre de senhas</h2>
        <ul class="vault-facts">
          <li>As senhas são <b>cifradas neste aparelho</b> antes de ir para a nuvem. Nos servidores e nos backups só fica texto embaralhado.</li>
          <li>Para abrir o cofre você usa uma <b>senha mestra</b>, diferente da senha de entrar no Ritmo.</li>
          <li><b>A senha mestra não pode ser recuperada.</b> Se você esquecer, as senhas guardadas se perdem. Anote-a num lugar seguro, fora do celular.</li>
        </ul>
        <form id="vaultSetupForm" class="vault-form" autocomplete="off">
          <label>Senha mestra<input type="password" name="master" minlength="10" required autocomplete="new-password" placeholder="Pelo menos 10 caracteres" /></label>
          <p class="vault-strength" id="vaultSetupStrength" aria-live="polite"></p>
          <label>Repita a senha mestra<input type="password" name="confirm" minlength="10" required autocomplete="new-password" /></label>
          <label class="vault-ack"><input type="checkbox" name="ack" required /> <span>Entendo que, se eu esquecer a senha mestra, ninguém consegue recuperar as senhas guardadas.</span></label>
          <button type="submit" class="primary-button vault-primary">Criar cofre</button>
        </form>
      </div>`;
    return;
  }
  if (!vaultKey) {
    wrap.innerHTML = `
      <div class="vault-card vault-center">
        <div class="vault-lock-icon" aria-hidden="true">🔒</div>
        <h2>Cofre trancado</h2>
        <p class="vault-muted">${vaultState.items.length} ${vaultState.items.length === 1 ? "senha guardada" : "senhas guardadas"}. Digite a senha mestra para abrir.</p>
        <form id="vaultUnlockForm" class="vault-form" autocomplete="off">
          <label>Senha mestra<input type="password" name="master" required autocomplete="current-password" /></label>
          <button type="submit" class="primary-button vault-primary">${vaultBusy ? "Abrindo…" : "Abrir cofre"}</button>
          <p class="vault-error" id="vaultUnlockError" role="alert"></p>
        </form>
        <button type="button" class="vault-link" data-vault="forgot">Esqueci a senha mestra</button>
      </div>`;
    setTimeout(() => $("#vaultUnlockForm input[name='master']")?.focus(), 30);
    return;
  }

  const q = vaultQuery.trim().toLowerCase();
  const items = vaultItems
    .filter((i) => !q || i.broken || [i.title, i.username, i.url, i.notes].some((v) => String(v || "").toLowerCase().includes(q)))
    .sort((a, b) => String(a.title || "~").localeCompare(String(b.title || "~"), "pt-BR"));
  const row = (i) => {
    if (i.broken) {
      return `<li class="vault-item broken"><div class="vault-item-main"><strong>Item que não abre</strong><small>Cifrado com outra senha mestra (provavelmente trocada em outro aparelho).</small></div>
        <div class="vault-item-tools"><button type="button" class="vault-link danger" data-vault="delete-broken" data-id="${escapeHtml(i.id)}">Excluir</button></div></li>`;
    }
    const host = vaultHost(i.url || "");
    const shown = vaultRevealed.has(i.id);
    return `<li class="vault-item">
      <div class="vault-avatar" aria-hidden="true">${escapeHtml((i.title || "?").trim().charAt(0).toUpperCase() || "?")}</div>
      <div class="vault-item-main">
        <strong>${escapeHtml(i.title || "Sem nome")}</strong>
        <small>${[i.username, host].filter(Boolean).map(escapeHtml).join(" · ") || "&nbsp;"}</small>
        ${shown ? `<code class="vault-reveal">${escapeHtml(i.password || "")}</code>` : ""}
      </div>
      <div class="vault-item-tools">
        ${i.username ? `<button type="button" class="vault-chip" data-vault="copy-user" data-id="${escapeHtml(i.id)}">Copiar usuário</button>` : ""}
        ${i.password ? `<button type="button" class="vault-chip strong" data-vault="copy-pass" data-id="${escapeHtml(i.id)}">Copiar senha</button>
        <button type="button" class="vault-chip" data-vault="reveal" data-id="${escapeHtml(i.id)}" aria-pressed="${shown}">${shown ? "Ocultar" : "Mostrar"}</button>` : ""}
        ${i.url && host ? `<a class="vault-chip" href="${escapeHtml(/^https?:\/\//i.test(i.url) ? i.url : "https://" + i.url)}" target="_blank" rel="noopener noreferrer">Abrir site</a>` : ""}
        <button type="button" class="vault-chip" data-vault="edit" data-id="${escapeHtml(i.id)}">Editar</button>
      </div>
    </li>`;
  };
  wrap.innerHTML = `
    <div class="vault-head">
      <div><h2>Senhas</h2><p class="vault-muted">🔓 Cofre aberto · tranca sozinho após 5 min sem uso</p></div>
      <div class="vault-head-actions">
        <button type="button" class="secondary-button" data-vault="master">Trocar senha mestra</button>
        <button type="button" class="secondary-button" data-vault="lock">🔒 Trancar</button>
        <button type="button" class="primary-button vault-primary" data-vault="new">+ Nova senha</button>
      </div>
    </div>
    <div class="vault-search"><span aria-hidden="true">🔎</span><input type="search" id="vaultSearch" placeholder="Buscar por nome, usuário ou site" value="${escapeHtml(vaultQuery)}" autocomplete="off" /></div>
    ${vaultItems.length
      ? (items.length ? `<ul class="vault-list">${items.map(row).join("")}</ul>` : `<p class="vault-muted vault-empty">Nada encontrado para "${escapeHtml(vaultQuery)}".</p>`)
      : `<div class="vault-card vault-center"><p><b>Nenhuma senha guardada ainda.</b></p><p class="vault-muted">Toque em "+ Nova senha". Se quiser, o Ritmo gera uma senha forte para você.</p></div>`}`;
}

// ---- Itens ----
function openVaultItemModal(item) {
  const f = $("#vaultItemForm");
  if (!f || !vaultKey) return;
  vaultEditingId = item ? item.id : null;
  $("#vaultItemTitle").textContent = item ? "Editar senha" : "Nova senha";
  f.elements.namedItem("title").value = item ? item.title || "" : "";
  f.elements.namedItem("username").value = item ? item.username || "" : "";
  f.elements.namedItem("password").value = item ? item.password || "" : "";
  f.elements.namedItem("password").type = "password";
  $("#vaultTogglePass").textContent = "Mostrar";
  f.elements.namedItem("url").value = item ? item.url || "" : "";
  f.elements.namedItem("notes").value = item ? item.notes || "" : "";
  $("#vaultItemDelete").classList.toggle("hidden", !item);
  updateVaultItemStrength();
  $("#vaultItemBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("title").focus(), 30);
}
function closeVaultItemModal() {
  $("#vaultItemBackdrop")?.classList.add("hidden");
  const f = $("#vaultItemForm");
  if (f) f.reset();
  vaultEditingId = null;
}
function updateVaultItemStrength() {
  const f = $("#vaultItemForm");
  const s = vaultStrength(f ? f.elements.namedItem("password").value : "");
  const el = $("#vaultItemStrength");
  if (el) { el.textContent = s.label ? "Força: " + s.label : ""; el.dataset.score = s.score; }
}
async function submitVaultItem(event) {
  event.preventDefault();
  if (!vaultKey || !vaultState) return;
  const f = event.currentTarget;
  const get = (n) => f.elements.namedItem(n).value;
  const plain = {
    title: get("title").trim().slice(0, 120),
    username: get("username").trim().slice(0, 200),
    password: get("password").slice(0, 500),
    url: get("url").trim().slice(0, 500),
    notes: get("notes").slice(0, 2000)
  };
  if (!plain.title) return;
  const id = vaultEditingId || makeId();
  const box = await vaultEncrypt(vaultKey, plain, id);
  const entry = { id, ...box, updatedAt: Date.now() };
  vaultState.items = vaultState.items.filter((i) => i.id !== id).concat(entry);
  vaultItems = vaultItems.filter((i) => i.id !== id).concat({ ...plain, id, updatedAt: entry.updatedAt });
  saveVault();
  closeVaultItemModal();
  renderVault();
  showToast("Senha guardada no cofre.");
}
function deleteVaultItem(id) {
  const item = vaultItems.find((i) => i.id === id);
  if (!confirm(`Excluir "${(item && item.title) || "este item"}" do cofre? Não dá para desfazer.`)) return;
  vaultState.items = vaultState.items.filter((i) => i.id !== id);
  vaultItems = vaultItems.filter((i) => i.id !== id);
  saveVault();
  closeVaultItemModal();
  renderVault();
}
async function copyVaultValue(text, what) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    showToast("Não foi possível copiar neste navegador.");
    return;
  }
  clearTimeout(vaultClipboardTimer);
  if (what === "senha") {
    // Limpa a área de transferência depois de 30 s (se o app ainda estiver em primeiro plano).
    vaultClipboardTimer = setTimeout(() => { navigator.clipboard.writeText("").catch(() => {}); }, 30000);
    showToast("Senha copiada. A área de transferência é limpa em 30 segundos.");
  } else {
    showToast("Usuário copiado.");
  }
}

// ---- Senha mestra ----
function openVaultMasterModal() {
  const f = $("#vaultMasterForm");
  if (!f || !vaultKey) return;
  f.reset();
  $("#vaultMasterError").textContent = "";
  $("#vaultMasterBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("current").focus(), 30);
}
function closeVaultMasterModal() {
  $("#vaultMasterBackdrop")?.classList.add("hidden");
  $("#vaultMasterForm")?.reset();
}
async function submitVaultMaster(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const current = f.elements.namedItem("current").value;
  const next = f.elements.namedItem("next").value;
  const confirmNext = f.elements.namedItem("confirm").value;
  const error = $("#vaultMasterError");
  if (next.length < 10) { error.textContent = "A senha mestra nova precisa ter pelo menos 10 caracteres."; return; }
  if (next !== confirmNext) { error.textContent = "A confirmação não bate com a senha nova."; return; }
  const button = f.querySelector("button[type='submit']");
  button.disabled = true;
  error.textContent = "Conferindo…";
  try {
    if (!(await vaultCheckPassword(current))) { error.textContent = "A senha mestra atual está errada."; return; }
    const salt = vaultB64(crypto.getRandomValues(new Uint8Array(16)));
    const key = await vaultDeriveKey(next, salt, VAULT_ITERATIONS);
    const items = [];
    for (const item of vaultItems) {
      if (item.broken) { const old = vaultState.items.find((b) => b.id === item.id); if (old) items.push(old); continue; }
      const { id, updatedAt, broken, ...plain } = item;
      items.push({ id, ...(await vaultEncrypt(key, plain, id)), updatedAt: Date.now() });
    }
    vaultState = { ...vaultState, salt, iterations: VAULT_ITERATIONS, check: await vaultEncrypt(key, VAULT_CHECK_TEXT, "check"), items };
    vaultKey = key;
    await vaultDecryptAll();
    saveVault();
    closeVaultMasterModal();
    renderVault();
    showToast("Senha mestra trocada. Use a nova para abrir o cofre nos outros aparelhos.");
  } finally {
    button.disabled = false;
  }
}

function initVault() {
  const wrap = $("#vaultSection");
  if (!wrap) return;
  wrap.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.id === "vaultSetupForm") {
      event.preventDefault();
      const master = form.elements.namedItem("master").value;
      if (master.length < 10) return showToast("A senha mestra precisa ter pelo menos 10 caracteres.");
      if (master !== form.elements.namedItem("confirm").value) return showToast("As duas senhas mestras não são iguais.");
      if (!vaultHydrated || vaultState) return renderVault(); // não cria por cima de um cofre que já existe na nuvem
      const button = form.querySelector("button[type='submit']");
      button.disabled = true;
      button.textContent = "Criando…";
      const salt = vaultB64(crypto.getRandomValues(new Uint8Array(16)));
      const key = await vaultDeriveKey(master, salt, VAULT_ITERATIONS);
      vaultState = { v: 1, salt, iterations: VAULT_ITERATIONS, check: await vaultEncrypt(key, VAULT_CHECK_TEXT, "check"), items: [], createdAt: Date.now() };
      vaultKey = key;
      vaultItems = [];
      saveVault();
      armVaultAutolock();
      renderVault();
      showToast("Cofre criado. Guarde a senha mestra em um lugar seguro.");
      return;
    }
    if (form.id === "vaultUnlockForm") {
      event.preventDefault();
      if (vaultBusy) return;
      const master = form.elements.namedItem("master").value;
      vaultBusy = true;
      const button = form.querySelector("button[type='submit']");
      button.disabled = true;
      button.textContent = "Abrindo…";
      try {
        const key = await vaultCheckPassword(master);
        if (!key) {
          $("#vaultUnlockError").textContent = "Senha mestra incorreta.";
          form.elements.namedItem("master").select();
          return;
        }
        vaultKey = key;
        await vaultDecryptAll();
        armVaultAutolock();
        renderVault();
      } finally {
        vaultBusy = false;
        if (!vaultKey) { button.disabled = false; button.textContent = "Abrir cofre"; }
      }
    }
  });
  wrap.addEventListener("input", (event) => {
    if (event.target.id === "vaultSearch") {
      vaultQuery = event.target.value;
      const pos = event.target.selectionStart;
      renderVault();
      const input = $("#vaultSearch");
      if (input) { input.focus(); input.setSelectionRange(pos, pos); }
    }
    if (event.target.closest("#vaultSetupForm") && event.target.name === "master") {
      const s = vaultStrength(event.target.value);
      const el = $("#vaultSetupStrength");
      if (el) { el.textContent = s.label ? "Força: " + s.label : ""; el.dataset.score = s.score; }
    }
  });
  wrap.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-vault]");
    if (!btn) return;
    const action = btn.dataset.vault;
    const item = vaultItems.find((i) => i.id === btn.dataset.id);
    if (action === "lock") return lockVault("Cofre trancado.");
    if (action === "new") return openVaultItemModal(null);
    if (action === "master") return openVaultMasterModal();
    if (action === "edit" && item) return openVaultItemModal(item);
    if (action === "copy-user" && item) return copyVaultValue(item.username, "usuário");
    if (action === "copy-pass" && item) return copyVaultValue(item.password, "senha");
    if (action === "reveal" && item) {
      if (vaultRevealed.has(item.id)) vaultRevealed.delete(item.id); else vaultRevealed.add(item.id);
      renderVault();
      if (vaultRevealed.has(item.id)) setTimeout(() => { if (vaultRevealed.delete(item.id) && currentView === "vault") renderVault(); }, 20000);
      return;
    }
    if (action === "delete-broken") return deleteVaultItem(btn.dataset.id);
    if (action === "forgot") {
      const typed = prompt("Sem a senha mestra não existe forma de abrir o cofre — nem pelo Ritmo.\n\nSe quiser APAGAR o cofre inteiro e criar outro do zero, digite APAGAR:");
      if (typed !== "APAGAR") return;
      vaultState = null;
      vaultItems = [];
      try { localStorage.removeItem(vaultStorageKey()); } catch {}
      if (fsDb && authUser && vaultHydrated) fsSet(VAULT_ROW_ID, null).catch((e) => console.warn("Vault reset:", e));
      renderVault();
      showToast("Cofre apagado. Crie uma senha mestra nova.");
    }
  });
  // Qualquer uso da tela adia o trancamento automático.
  ["pointerdown", "keydown"].forEach((type) => document.addEventListener(type, () => { if (vaultKey && currentView === "vault") armVaultAutolock(); }, true));

  $("#vaultItemForm")?.addEventListener("submit", submitVaultItem);
  $("#vaultItemForm")?.addEventListener("input", (event) => { if (event.target.name === "password") updateVaultItemStrength(); });
  $("#vaultItemClose")?.addEventListener("click", closeVaultItemModal);
  $("#vaultItemCancel")?.addEventListener("click", closeVaultItemModal);
  $("#vaultItemDelete")?.addEventListener("click", () => { if (vaultEditingId) deleteVaultItem(vaultEditingId); });
  $("#vaultItemBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeVaultItemModal(); });
  $("#vaultTogglePass")?.addEventListener("click", () => {
    const input = $("#vaultItemForm").elements.namedItem("password");
    input.type = input.type === "password" ? "text" : "password";
    $("#vaultTogglePass").textContent = input.type === "password" ? "Mostrar" : "Ocultar";
  });
  $("#vaultGenerate")?.addEventListener("click", () => {
    const input = $("#vaultItemForm").elements.namedItem("password");
    if (input.value && !confirm("Substituir a senha atual por uma nova gerada?")) return;
    input.value = generateVaultPassword(20);
    input.type = "text";
    $("#vaultTogglePass").textContent = "Ocultar";
    updateVaultItemStrength();
  });
  $("#vaultMasterForm")?.addEventListener("submit", submitVaultMaster);
  $("#vaultMasterClose")?.addEventListener("click", closeVaultMasterModal);
  $("#vaultMasterCancel")?.addEventListener("click", closeVaultMasterModal);
  $("#vaultMasterBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeVaultMasterModal(); });
}

