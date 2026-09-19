async function hashPassword(password) {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

function updateSyncIndicator(isOnline, text) {
  const syncStatus = $("#syncStatus");
  if (!syncStatus) return;
  // Sem internet nada é "sincronizado", mesmo que uma gravação tenha "terminado"
  // (ela só ficou guardada no aparelho).
  if (isOnline && isOffline()) {
    isOnline = false;
    text = pendingDocs().size ? "Sem internet · alterações guardadas aqui" : "Sem internet";
  }
  syncStatus.innerHTML = `<span class="sync-dot ${isOnline ? '' : 'offline'}"></span> ${escapeHtml(text)}`;
}

let cloudSyncTimeout = null;
const STATE_ROW_ID = 1;

// ---- Helpers Firestore (SDK modular) ----
function fsDoc(id) {
  if (!fsDb || !window.__fbModular || !authUser) return null;
  return window.__fbModular.doc(fsDb, "users", authUser.uid, "ritmo_state", String(id));
}

// A assinatura da última escrita (fsLastWritten) é declarada junto das travas de
// sincronização, no topo do arquivo, porque também precisa ser limpa ao trocar
// de conta. Serve para ignorar o "eco" da própria gravação: sem isso, cada campo
// preenchido disparava uma escrita, o eco voltava e o app redesenhava a aba
// inteira — fazendo a rolagem pular para o topo no meio do preenchimento.

// JSON com chaves ordenadas (para comparar dois objetos independente da ordem em
// que o Firestore devolve os campos). Ignora chaves com valor undefined, que é o
// que o Firestore faz ao gravar (ignoreUndefinedProperties).
function stableStringify(value) {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  return "{" + Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort()
    .map((k) => JSON.stringify(k) + ":" + stableStringify(value[k]))
    .join(",") + "}";
}

