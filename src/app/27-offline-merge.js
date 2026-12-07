// ===== Funcionar sem internet =====
// Sem conexão, as gravações NÃO vão para a fila do Firestore: essa fila
// regravaria o documento inteiro ao voltar a rede, apagando o que tivesse sido
// feito em outro aparelho nesse meio-tempo. Em vez disso:
//   1. a alteração fica no aparelho (localStorage, como já acontecia) e o
//      documento é marcado como "pendente";
//   2. guardamos a "base": a última versão que este aparelho sincronizou;
//   3. quando a conexão volta, juntamos base + versão local + versão da nuvem
//      (merge de três vias, item por item nas listas com id) e gravamos o
//      resultado — as mudanças dos dois lados ficam.
const SYNCED_DOC_IDS = [1, 2, 4, 5, 6, 7, 10];
const reconcilingDocs = new Set();
const syncErrors = new Map();
const syncSuccessAt = new Map();
const SYNC_DOC_LABELS = { 1: "Tarefas e listas", 2: "Finanças", 4: "Estudos", 5: "Beleza", 6: "Jurisprudência e provas", 7: "Senhas (cifradas)", 10: "Biblioteca de estudos" };

function docHydrated(id) {
  return ({ 1: stateHydrated, 2: financeHydrated, 4: studiesHydrated, 5: beautyHydrated, 6: studyLibHydrated, 7: vaultHydrated, 10: bibHydrated })[Number(id)] === true;
}

// Usado pelo painel "Estado da sincronização" (dentro de Backups).
function syncDiagnostics() {
  return SYNCED_DOC_IDS.map((id) => {
    const error = syncErrors.get(String(id));
    const okAt = syncSuccessAt.get(String(id));
    let status = "ok";
    let detail = okAt ? "Enviado nesta sessão" : "Sem alterações nesta sessão";
    if (error) { status = "error"; detail = "Erro ao salvar: " + error.message; }
    else if (isDocPending(id)) { status = "pending"; detail = isOffline() ? "Alterações guardadas aqui (sem internet)" : "Alterações guardadas aqui, aguardando envio"; }
    else if (!docHydrated(id)) { status = "waiting"; detail = "Aguardando a resposta da nuvem"; }
    return { id, label: SYNC_DOC_LABELS[id] || ("Documento " + id), status, detail };
  });
}

// "Forçar envio agora": junta o que está neste aparelho com o que está na
// nuvem e grava, mesmo que o documento ainda não tenha sido liberado.
async function forceSyncAllDocs() {
  if (!authUser || !fsDb) { showToast("Entre na sua conta para sincronizar."); return; }
  if (isOffline()) { showToast("Sem internet: as alterações sobem sozinhas quando a conexão voltar."); return; }
  updateSyncIndicator(true, "Enviando alterações…");
  for (const id of SYNCED_DOC_IDS) {
    try { await reconcileDoc(id); } catch (error) { console.warn("Força de envio falhou no doc " + id + ":", error); }
  }
  renderSyncDiagnostics();
  const failed = syncDiagnostics().filter((d) => d.status === "error");
  showToast(failed.length ? `Não foi possível enviar: ${failed.map((d) => d.label).join(", ")}` : "Tudo enviado para a nuvem");
  if (!failed.length) updateSyncIndicator(true, "Sincronizado");
}

// Rede de segurança contra o pior defeito possível aqui: um documento que
// nunca recebe a resposta do servidor nunca é liberado para gravar, então
// tudo o que é feito neste aparelho fica só nele — em silêncio. Se depois de
// alguns segundos ainda faltar resposta, perguntamos direto ao servidor. Se a
// pergunta funcionar, o documento é liberado; se falhar, o motivo aparece no
// painel "Estado da sincronização" em vez de sumir no console.
let hydrationWatchdogTimer = null;
async function ensureDocsHydrated() {
  if (!authUser || !fsDb || !window.__fbModular || isOffline()) return;
  const missing = SYNCED_DOC_IDS.filter((id) => !docHydrated(id));
  if (!missing.length) return;
  for (const id of missing) {
    const ref = fsDoc(id);
    if (!ref) continue;
    try {
      const snap = await window.__fbModular.getDocFromServer(ref);
      const data = snap.exists() ? snap.data() && snap.data().data : null;
      syncErrors.delete(String(id));
      if (isDocPending(id)) { markDocHydrated(id); reconcileDoc(id, data); continue; }
      if (data) {
        let serialized = "";
        try { serialized = stableStringify(data); } catch (e) {}
        if (serialized && hasUnsyncedLocalChanges(id, serialized)) {
          markDocHydrated(id);
          fsLastApplied.set(String(id), serialized);
          reconcileDoc(id, data);
          continue;
        }
        let previousBase = null;
        if (serialized) {
          try { previousBase = localStorage.getItem(syncKey("base", id)); } catch (e) {}
          saveSyncBase(id, serialized);
          fsLastApplied.set(String(id), serialized);
        }
        applyDocLocally(id, data, { previousBase });
      }
      markDocHydrated(id);
    } catch (error) {
      syncErrors.set(String(id), { message: (error && error.message) || String(error), at: Date.now() });
      updateSyncIndicator(false, "Erro de sincronização");
    }
  }
  renderSyncDiagnostics();
}
// Alteração feita antes de a nuvem responder (os primeiros segundos depois de
// abrir o app, ou uma conexão lenta): antes a gravação era simplesmente
// descartada em silêncio e só subia se houvesse OUTRA alteração depois. Agora
// a seção fica marcada como pendente — quando a resposta chega, o conteúdo é
// juntado com o da nuvem e enviado.
function deferCloudWrite(id) {
  if (!passwordReady || !fsDb || !authUser) return;
  setDocPending(id, true);
  scheduleHydrationWatchdog(3000);
}
function scheduleHydrationWatchdog(delay) {
  clearTimeout(hydrationWatchdogTimer);
  hydrationWatchdogTimer = setTimeout(() => { ensureDocsHydrated(); }, delay || 10000);
}
// Voltar para o app depois de um tempo com ele em segundo plano é quando a
// conexão em tempo real costuma ter morrido sem aviso.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !passwordReady) return;
  scheduleHydrationWatchdog(3000);
  reconcileAllPending();
});

function syncKey(kind, id) {
  return `ritmo-sync-${kind}:${authUser ? authUser.uid : "anon"}${id === undefined ? "" : ":" + id}`;
}
function pendingDocs() {
  try { return new Set(JSON.parse(localStorage.getItem(syncKey("pending")) || "[]").map(Number)); } catch { return new Set(); }
}
function isDocPending(id) { return pendingDocs().has(Number(id)); }
function setDocPending(id, pending) {
  const set = pendingDocs();
  if (pending) set.add(Number(id)); else set.delete(Number(id));
  try { localStorage.setItem(syncKey("pending"), JSON.stringify([...set])); } catch {}
  updateOfflineIndicator();
}
// Base anterior de cada documento, guardada a cada avanço da base: é a versão
// que a tela tinha antes de receber a nova (ver retryRemoteApplyLater).
const syncBaseBeforeApply = new Map();
function saveSyncBase(id, serialized) {
  let previous = null;
  try { previous = localStorage.getItem(syncKey("base", id)); } catch {}
  if (previous !== serialized) syncBaseBeforeApply.set(syncKey("base", id), previous);
  try { localStorage.setItem(syncKey("base", id), serialized); }
  catch { try { localStorage.removeItem(syncKey("base", id)); } catch {} }
}
// A atualização vinda da nuvem não entrou na tela (adiada): a base volta para a
// versão anterior, que é a que esta tela tem. A próxima gravação daqui então
// vê que a nuvem mudou e junta as duas versões em vez de sobrescrever.
function restoreSyncBaseBeforeApply(id) {
  const key = syncKey("base", Number(id)); // por conta e por documento
  if (!syncBaseBeforeApply.has(key)) return;
  const previous = syncBaseBeforeApply.get(key);
  try {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
  } catch {}
}
function loadSyncBase(id) {
  try { return JSON.parse(localStorage.getItem(syncKey("base", id)) || "null"); } catch { return null; }
}

function isOffline() { return typeof navigator !== "undefined" && navigator.onLine === false; }

function updateOfflineIndicator() {
  if (!passwordReady) return;
  const pending = pendingDocs().size;
  if (isOffline()) updateSyncIndicator(false, pending ? "Sem internet · alterações guardadas aqui" : "Sem internet");
  else if (pending) updateSyncIndicator(false, "Sincronizando alterações…");
}

function localDocData(id) {
  const clone = (v) => JSON.parse(JSON.stringify(v));
  if (id === STATE_ROW_ID) return clone(stateDocData());
  if (id === FINANCE_ROW_ID) return clone(financeState);
  if (id === STUDIES_ROW_ID) return clone(studiesState);
  if (id === BEAUTY_ROW_ID) return clone(beautyState);
  if (id === STUDY_LIB_ROW_ID) return clone(studyLibState);
  if (id === BIB_ROW_ID) return clone(bibState);
  if (id === VAULT_ROW_ID) return vaultState ? clone(vaultState) : null;
  return null;
}
function applyDocLocally(id, data, options) {
  if (id === STATE_ROW_ID) applyRemoteState(data);
  else if (id === FINANCE_ROW_ID) applyFinanceRemote(data, options);
  else if (id === STUDIES_ROW_ID) applyStudiesRemote(data);
  else if (id === BEAUTY_ROW_ID) applyBeautyRemote(data);
  else if (id === STUDY_LIB_ROW_ID) applyStudyLibRemote(data);
  else if (id === BIB_ROW_ID) applyBibRemote(data);
  else if (id === VAULT_ROW_ID) applyVaultRemote(data);
}
function markDocHydrated(id) {
  if (id === STATE_ROW_ID) stateHydrated = true;
  else if (id === FINANCE_ROW_ID) financeHydrated = true;
  else if (id === STUDIES_ROW_ID) studiesHydrated = true;
  else if (id === BEAUTY_ROW_ID) beautyHydrated = true;
  else if (id === STUDY_LIB_ROW_ID) studyLibHydrated = true;
  else if (id === BIB_ROW_ID) bibHydrated = true;
  else if (id === VAULT_ROW_ID) vaultHydrated = true;
}

// ---- Merge de três vias ----
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const sameValue = (a, b) => stableStringify(a) === stableStringify(b);
function itemIdentity(item) {
  if (!isPlainObject(item)) return null;
  // `stage` cobre as etapas de revisão (R1, R7, R15...), que não têm id: sem
  // isso, concluir uma revisão em um aparelho criava uma etapa repetida ao
  // juntar com a nuvem, em vez de atualizar a que já existia.
  const key = item.id ?? item.key ?? item.name ?? item.stage;
  return key === undefined || key === null || key === "" ? null : String(key);
}
function mergeValue(base, local, remote) {
  if (sameValue(local, remote)) return local;
  if (sameValue(local, base)) return remote;   // só a nuvem mudou
  if (sameValue(remote, base)) return local;   // só este aparelho mudou
  if (Array.isArray(local) && Array.isArray(remote)) return mergeArrays(Array.isArray(base) ? base : [], local, remote);
  if (isPlainObject(local) && isPlainObject(remote)) {
    const b = isPlainObject(base) ? base : {};
    const out = {};
    new Set([...Object.keys(remote), ...Object.keys(local)]).forEach((key) => {
      const value = mergeValue(b[key], local[key], remote[key]);
      if (value !== undefined) out[key] = value;
    });
    return out;
  }
  return local; // os dois mudaram o mesmo valor simples: vale o deste aparelho
}
function mergeArrays(base, local, remote) {
  const all = [...base, ...local, ...remote];
  const byId = all.length > 0 && all.every((item) => itemIdentity(item) !== null);
  // Itens das etapas de estudo ({ text, done, date... }) não têm id: o item é o
  // texto dele (o 2º com o mesmo texto é "texto#1"). Antes valia o conteúdo
  // inteiro, então o mesmo item marcado ou com outro dia em cada aparelho
  // virava dois — e "Resolver questões" aparecia repetido.
  const byText = !byId && all.length > 0 && all.every((item) => isPlainObject(item) && typeof item.text === "string" && item.text);
  const keyed = byId || byText;
  // Outras listas sem id (datas de uso...): o item é o próprio valor.
  const index = (arr) => {
    const map = new Map(), seen = new Map();
    arr.forEach((item) => {
      let key;
      if (byId) key = itemIdentity(item);
      else if (byText) { const n = seen.get(item.text) || 0; seen.set(item.text, n + 1); key = item.text + "#" + n; }
      else key = stableStringify(item);
      map.set(key, item);
    });
    return map;
  };
  const B = index(base), L = index(local), R = index(remote);
  const order = [...R.keys()];
  L.forEach((_, key) => { if (!R.has(key)) order.push(key); });
  const out = [];
  order.forEach((key) => {
    const b = B.get(key), l = L.get(key), r = R.get(key);
    if (l !== undefined && r !== undefined) out.push(keyed ? mergeValue(b, l, r) : l);
    else if (l !== undefined) { if (b === undefined || !sameValue(l, b)) out.push(l); }      // novo aqui, ou removido lá mas alterado aqui
    else if (r !== undefined) { if (b === undefined || !sameValue(r, b)) out.push(r); }      // novo lá, ou removido aqui mas alterado lá
  });
  return out;
}

async function reconcileDoc(id, remote) {
  if (reconcilingDocs.has(id) || isOffline() || !authUser) return;
  reconcilingDocs.add(id);
  try {
    let serverData = remote;
    if (serverData === undefined) {
      const snap = await window.__fbModular.getDocFromServer(fsDoc(id));
      serverData = snap.exists() ? snap.data() && snap.data().data : null;
    }
    const local = localDocData(id);
    const merged = serverData == null ? local : mergeValue(loadSyncBase(id), local, serverData);
    setDocPending(id, false);
    markDocHydrated(id);
    if (merged == null) return;
    await fsSet(id, merged);
    if (!sameValue(merged, local)) applyDocLocally(id, merged, { merged: true });
    updateSyncIndicator(true, "Sincronizado");
    showToast("Alterações deste aparelho foram sincronizadas com a nuvem");
  } catch (error) {
    console.warn("Não foi possível sincronizar as alterações do doc " + id + ":", error);
    setDocPending(id, true);
  } finally {
    reconcilingDocs.delete(id);
  }
}
function reconcileAllPending() {
  if (isOffline() || !authUser || !fsDb) return;
  pendingDocs().forEach((id) => reconcileDoc(id));
}
window.addEventListener("offline", updateOfflineIndicator);
window.addEventListener("online", () => {
  if (!passwordReady) return;
  updateSyncIndicator(true, "Reconectando…");
  setTimeout(() => {
    reconcileAllPending();
    syncPushRemindersSoon(2000);
    scheduleHydrationWatchdog(4000);
    if (!pendingDocs().size) updateSyncIndicator(true, "Sincronizado");
  }, 1500);
});

// Escreve {data, updated_at} no documento. `data` pode ser objeto ou array.
// Gravações de um mesmo documento saem em fila, uma de cada vez, e as que se
// acumulam enquanto uma está em andamento viram uma só (com o dado mais novo).
const docWriteChains = new Map();
const docLatestData = new Map();

function fsSet(id, data) {
  if (!fsDb || !window.__fbModular) return Promise.resolve();
  const ref = fsDoc(id);
  if (!ref) return Promise.resolve();
  const numericId = Number(id);
  const tracked = SYNCED_DOC_IDS.includes(numericId);
  if (tracked && !reconcilingDocs.has(numericId)) {
    if (isOffline()) { setDocPending(numericId, true); return Promise.resolve(); }
    // Voltou a internet mas ainda há alterações pendentes: junta antes de gravar.
    if (isDocPending(numericId)) { reconcileDoc(numericId); return Promise.resolve(); }
  }
  const key = String(id);
  docLatestData.set(key, data);
  const run = () => {
    if (!docLatestData.has(key)) return undefined; // já gravado junto com uma chamada anterior
    const latest = docLatestData.get(key);
    docLatestData.delete(key);
    return writeDocMerged(id, latest);
  };
  const chain = (docWriteChains.get(key) || Promise.resolve()).catch(() => {}).then(run);
  docWriteChains.set(key, chain);
  return chain;
}

// Grava a seção inteira numa transação: lê a versão da nuvem e, se outro
// aparelho gravou depois da última sincronização deste (a "base"), junta as
// duas versões (merge de três vias) antes de gravar. Antes a última gravação
// simplesmente vencia: mexer na mesma seção no celular e no computador no
// mesmo minuto podia apagar a alteração de um deles.
// Sem { merge: true }: todas as gravações mandam a seção inteira, e o merge
// do Firestore junta mapa por mapa — ou seja, uma chave APAGADA aqui (um
// orçamento excluído, um dia antigo do diário de rotina, um retrato do mês)
// continuava existindo na nuvem e voltava para os outros aparelhos.
async function writeDocMerged(id, data) {
  const fb = window.__fbModular;
  const ref = fsDoc(id);
  if (!ref) return;
  const key = String(id);
  const numericId = Number(id);
  const tracked = SYNCED_DOC_IDS.includes(numericId);
  try { fsLastWritten.set(key, stableStringify(data)); } catch (e) {}
  let finalData = data;
  try {
    if (tracked && typeof fb.runTransaction === "function") {
      const base = loadSyncBase(numericId);
      finalData = await fb.runTransaction(fsDb, async (tx) => {
        const snap = await tx.get(ref);
        const server = snap.exists() ? snap.data() && snap.data().data : null;
        let out = data;
        if (server != null && base != null && data != null && !sameValue(server, base) && !sameValue(server, data)) {
          out = mergeValue(base, data, server);
        }
        tx.set(ref, { data: out, updated_at: new Date().toISOString() });
        return out;
      });
    } else {
      await fb.setDoc(ref, { data, updated_at: new Date().toISOString() });
    }
  } catch (error) {
    // Erros de gravação aparecem no painel "Estado da sincronização" (dentro
    // de Backups) e no indicador do menu. Se foi a conexão (e não permissão),
    // a seção fica pendente e sobe sozinha na próxima oportunidade.
    syncErrors.set(key, { message: (error && error.message) || String(error), at: Date.now() });
    updateSyncIndicator(false, "Erro ao salvar na nuvem");
    if (tracked && !/permission/i.test(String((error && error.code) || ""))) {
      setDocPending(numericId, true);
      setTimeout(reconcileAllPending, 15000);
    }
    throw error;
  }
  let serialized = "";
  try { serialized = stableStringify(finalData); fsLastWritten.set(key, serialized); } catch (e) {}
  if (tracked && serialized) saveSyncBase(numericId, serialized);
  syncErrors.delete(key);
  syncSuccessAt.set(key, Date.now());
  // Houve junção com o que outro aparelho gravou: a tela passa a mostrar o resultado.
  if (tracked && finalData !== data && !sameValue(finalData, localDocData(numericId))) applyDocLocally(numericId, finalData, { merged: true });
}

function fsPull(id) {
  if (!fsDb || !window.__fbModular) return Promise.resolve(null);
  const ref = fsDoc(id);
  if (!ref) return Promise.resolve(null);
  return window.__fbModular.getDoc(ref).then((snap) => (snap.exists() ? snap.data() && snap.data().data : null));
}

// Leitura usada para APLICAR os dados na tela ao entrar. Se este aparelho tem
// alterações pendentes nesse documento, não sobrescreve: devolve null (os
// chamadores só marcam como carregado) e agenda a junção.
function fsPullForApply(id) {
  if (isDocPending(id)) {
    markDocHydrated(Number(id));
    reconcileDoc(Number(id));
    return Promise.resolve(null);
  }
  if (!fsDb || !window.__fbModular) return Promise.resolve(null);
  const ref = fsDoc(id);
  if (!ref) return Promise.resolve(null);
  return window.__fbModular.getDoc(ref).then((snap) => {
    const data = snap.exists() ? snap.data() && snap.data().data : null;
    if (data && !snap.metadata.fromCache) {
      let serialized = "";
      try { serialized = stableStringify(data); } catch (e) {}
      if (serialized && hasUnsyncedLocalChanges(Number(id), serialized)) {
        markDocHydrated(Number(id));
        reconcileDoc(Number(id), data);
        return null;
      }
    }
    return data;
  });
}

// Mudanças locais que nunca subiram: o estado local difere da última versão
// sincronizada ("base") e da nuvem. Checado uma vez por documento por sessão,
// na primeira resposta do servidor. Sem base (navegador que nunca sincronizou
// esse documento), vale a nuvem, como antes.
const sessionSyncedDocs = new Set();
function hasUnsyncedLocalChanges(id, serverSerialized) {
  if (sessionSyncedDocs.has(id)) return false;
  sessionSyncedDocs.add(id);
  let baseStr = null;
  try { baseStr = localStorage.getItem(syncKey("base", id)); } catch (e) {}
  if (baseStr === null) return false;
  let localStr = "";
  try { localStr = stableStringify(localDocData(id)); } catch (e) { return false; }
  return localStr !== baseStr && localStr !== serverSerialized;
}

// Assina resposta em tempo real de um documento. Retorna função de desinscrição.
function fsWatch(id, onData) {
  if (!fsDb || !window.__fbModular) return null;
  const ref = fsDoc(id);
  if (!ref) return null;
  const numericId = Number(id);
  const tracked = SYNCED_DOC_IDS.includes(numericId);
  return window.__fbModular.onSnapshot(
    ref,
    // includeMetadataChanges: true é essencial. Com o cache persistente, o
    // primeiro retrato vem do cache; se o servidor confirma o MESMO conteúdo,
    // só a metadata muda (fromCache: true → false). Sem esta opção esse aviso
    // nunca chegava: o documento não era marcado como carregado e as
    // alterações deste navegador não subiam para a nuvem (bug v80–v85, só nos
    // navegadores que conseguiam guardar o cache).
    { includeMetadataChanges: true },
    (snap) => {
      const fromServer = !snap.metadata.fromCache;
      if (!snap.exists()) {
        if (!fromServer && !isOffline()) return;
        if (tracked && isDocPending(numericId)) {
          if (fromServer) reconcileDoc(numericId, null);
          return;
        }
        // O servidor confirmou que o documento ainda não existe: libera as
        // gravações (a primeira gravação cria o documento).
        if (tracked) markDocHydrated(numericId);
        return;
      }
      // Com internet, espera a versão do servidor: o cache pode estar atrás do
      // que outro aparelho gravou, e aplicá-lo liberaria gravações por cima.
      // Sem internet, o cache é o que temos — e permite usar o app offline.
      if (!fromServer && !isOffline()) return;
      const incoming = snap.data() && snap.data().data;
      let serialized = "";
      try { serialized = stableStringify(incoming); } catch (e) {}
      // Alterações deste aparelho ainda não enviadas: não deixa a versão da
      // nuvem (ou do cache) apagá-las — junta quando houver resposta do servidor.
      if (tracked && isDocPending(numericId)) {
        markDocHydrated(numericId);
        if (fromServer) reconcileDoc(numericId, incoming);
        return;
      }
      // Primeira resposta do servidor nesta sessão: se este navegador tem
      // mudanças que nunca subiram (ex.: feitas durante o bug v80–v85), junta
      // em vez de sobrescrever.
      if (tracked && fromServer && hasUnsyncedLocalChanges(numericId, serialized)) {
        markDocHydrated(numericId);
        fsLastApplied.set(String(id), serialized);
        reconcileDoc(numericId, incoming);
        return;
      }
      // A base anterior (o que este aparelho tinha sincronizado até aqui) segue
      // para quem aplica os dados: é o que permite distinguir "foi excluído em
      // outro aparelho" de "é novo aqui" (ver applyFinanceRemote).
      let previousBase = null;
      if (tracked && serialized && fromServer && !snap.metadata.hasPendingWrites) {
        try { previousBase = localStorage.getItem(syncKey("base", numericId)); } catch (e) {}
        saveSyncBase(numericId, serialized);
      }
      // Eventos só de metadata (ex.: confirmação de gravação, ou o servidor
      // confirmando o que já estava no cache) repetem um conteúdo já tratado:
      // basta garantir que o documento está liberado para gravar.
      if (serialized && serialized === fsLastApplied.get(String(id))) {
        if (tracked) markDocHydrated(numericId);
        return;
      }
      fsLastApplied.set(String(id), serialized);
      // Eco da nossa própria gravação: o conteúdo é idêntico ao que acabamos de
      // enviar, então não há nada novo para aplicar — e redesenhar aqui só
      // atrapalharia quem está preenchendo a tela.
      if (serialized && serialized === fsLastWritten.get(String(id))) return;
      onData(incoming, previousBase);
    },
    (err) => {
      console.warn("Firestore watch error (doc " + id + "):", err.message || err);
      // O erro do listener também deixa de ser invisível: aparece no painel
      // "Estado da sincronização" e dispara a pergunta direta ao servidor.
      if (tracked) {
        syncErrors.set(String(id), { message: (err && err.message) || String(err), at: Date.now() });
        updateSyncIndicator(false, "Erro de sincronização");
        scheduleHydrationWatchdog(2000);
      }
    }
  );
}

function fsUnsubscribeAll() {
  unsubscribeFirestore.forEach((unsub) => { try { if (unsub) unsub(); } catch (e) {} });
  unsubscribeFirestore = [];
  fsLastApplied.clear();
}

