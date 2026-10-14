function setAuthMessage(message, isError = true) {
  const el = $("#authMessage");
  if (!el) return;
  el.textContent = message || "";
  el.style.color = isError ? "#e9a7a7" : "#9bd6b5";
}

function authErrorMessage(error) {
  const messages = {
    "auth/email-already-in-use": "Este e-mail já possui uma conta.",
    "auth/invalid-email": "Digite um e-mail válido.",
    "auth/weak-password": "A senha precisa ter pelo menos 6 caracteres.",
    "auth/invalid-credential": "E-mail ou senha incorretos.",
    "auth/user-not-found": "E-mail ou senha incorretos.",
    "auth/wrong-password": "E-mail ou senha incorretos.",
    "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos."
  };
  return messages[error?.code] || "Não foi possível acessar sua conta. Tente novamente.";
}

function updateAuthMode() {
  const registering = authMode === "register";
  $("#authTitle").textContent = registering ? "Criar sua conta" : "Entrar no ritmo";
  $("#authTagline").textContent = registering ? "Crie sua conta para começar a organizar sua rotina." : "Entre na sua conta para acessar suas tarefas.";
  $("#authConfirmRow").classList.toggle("hidden", !registering);
  $("#passwordUnlockBtn span").textContent = registering ? "Criar conta" : "Entrar";
  $("#authModeToggle").textContent = registering ? "Já tenho uma conta" : "Ainda não tenho conta";
  $("#authMessage").textContent = "";
}

async function submitAuth(event) {
  event.preventDefault();
  await fsReady;
  const email = $("#authEmail").value.trim();
  const password = $("#appPassword").value;
  const button = $("#passwordUnlockBtn");
  if (!fbAuth || !window.__fbModular) {
    setAuthMessage("O serviço de contas ainda não está disponível.", true);
    return;
  }
  button.disabled = true;
  button.querySelector("span").textContent = "Entrando...";
  setAuthMessage("", false);
  try {
    await window.__fbModular.signInWithEmailAndPassword(fbAuth, email, password);
  } catch (error) {
    console.error("Auth error:", error);
    setAuthMessage(authErrorMessage(error), true);
    button.disabled = false;
    button.querySelector("span").textContent = "Entrar";
  }
}

async function completeUnlock(user) {
  if (!user || (authUser && authUser.uid === user.uid && passwordReady)) return;
  // Troca de conta (ou primeiro login): zera os travas de hidratação e o cache
  // de eco, que são por sessão. Sem isso, o estado local vazio da conta nova
  // podia ser gravado por cima dos dados dela na nuvem antes de eles chegarem.
  if (!authUser || authUser.uid !== user.uid) resetSyncGuards();

  const isNewUser = prepareLocalStateForUser(user.uid);
  authUser = user;
  passwordReady = true;
  flushPendingWeather();
  await fsReady;
  // (A limpeza única da conta que começou vazia foi feita em set/2026 e ficou
  // registrada na nuvem; o código e o e-mail da conta saíram do app.)
  const isAdmin = ADMIN_EMAILS.has((user.email || "").toLowerCase());
  document.body.dataset.role = isAdmin ? "admin" : "user";
  if (isNewUser && isAdmin && localStorage.getItem(LEGACY_STATE_KEY) && !(await fsPull(STATE_ROW_ID))) {
    if (confirm("Encontramos dados antigos neste navegador. Deseja importá-los para esta conta?")) {
      restoreLegacyState();
    }
  }
  $("#authOverlay")?.classList.add("hidden");
  $("#userName").textContent = user.email || "Ritmo";
  render();
  listenToFirestore();
  seedFirestoreFromLocal();
  updateSyncIndicator(true, "Conectado");
  updateOfflineIndicator();
  // Espera a sincronização inicial (e uma eventual migração) assentar antes
  // de copiar o estado do servidor para o backup do dia.
  setTimeout(runDailyCloudBackup, 20000);
  setTimeout(ensureClosedMonthPortrait, 25000);
  setTimeout(gcalRefreshStatus, 8000);
  openDeepLink(pendingDeepLink);
  refreshPushSubscription();
  syncPushRemindersSoon(10000);
}

// Seções cujo armazenamento local não tem dono na chave (vêm de antes de o app
// ter contas). Senhas já guarda por conta e não entra aqui.
function sharedLocalSectionKeys() {
  return [STORAGE_KEY, BUCKETS_STORAGE_KEY, PREFERENCES_STORAGE_KEY, PORTRAITS_STORAGE_KEY, CHALLENGES_STORAGE_KEY, CURRICULUM_STORAGE_KEY, FINANCE_STORAGE_KEY,
    STUDIES_STORAGE_KEY, STUDY_LIB_STORAGE_KEY, BEAUTY_STORAGE_KEY];
}
// Tira deste navegador os dados das seções (na memória e no localStorage) e
// esquece a sincronização da conta `uid`: a "base" (última versão sincronizada),
// as pendências e a marca de "conta já preparada". Sem apagar a base junto, a
// próxima entrada dessa conta compararia a lista vazia com a base e entenderia
// que tudo foi apagado — e apagaria a nuvem.
function clearLocalSectionData(uid) {
  sharedLocalSectionKeys().forEach((key) => { try { localStorage.removeItem(key); } catch {} });
  tasks = [];
  userBuckets = sanitizeBuckets(structuredClone(DEFAULT_BUCKETS));
  userPreferences = normalizePreferences(null);
  monthPortraits = {};
  challengeState = [];
  curriculumState = normalizeCurriculum(null);
  financeState = defaultFinanceState();
  studiesState = defaultStudiesState();
  beautyState = defaultBeautyState();
  studyLibState = defaultStudyLibState();
  if (!uid) return;
  try {
    const prefixes = [`ritmo-sync-base:${uid}`, `ritmo-sync-pending:${uid}`, `ritmo-user-ready-v1:${uid}`];
    Object.keys(localStorage).filter((key) => prefixes.some((p) => key.startsWith(p))).forEach((key) => localStorage.removeItem(key));
  } catch {}
}

function prepareLocalStateForUser(uid) {
  // Os dados guardados neste navegador são de outra conta (duas pessoas no
  // mesmo aparelho): saem antes de qualquer coisa. Antes eles ficavam na tela
  // da conta nova e, desde a v86, podiam ser juntados à nuvem dela.
  const previousUid = localStorage.getItem(AUTH_LOCAL_UID_KEY);
  if (previousUid && previousUid !== uid) clearLocalSectionData(previousUid);
  const userReadyKey = "ritmo-user-ready-v1:" + uid;
  let isNewUser = false;
  if (!localStorage.getItem(userReadyKey)) {
    isNewUser = true;
    preserveLegacyState();
    tasks = [];
    userBuckets = sanitizeBuckets(structuredClone(DEFAULT_BUCKETS));
    financeState = defaultFinanceState();
    studiesState = defaultStudiesState();
      beautyState = defaultBeautyState();
    studyLibState = defaultStudyLibState();
    localStorage.removeItem(STUDY_LIB_STORAGE_KEY);
    userPreferences = normalizePreferences(null);
    localStorage.removeItem(PREFERENCES_STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(BUCKETS_STORAGE_KEY);
    localStorage.removeItem(FINANCE_STORAGE_KEY);
    localStorage.removeItem(STUDIES_STORAGE_KEY);
    localStorage.removeItem(BEAUTY_STORAGE_KEY);
    localStorage.setItem(userReadyKey, "true");
  }
  localStorage.setItem(AUTH_LOCAL_UID_KEY, uid);
  return isNewUser;
}

function preserveLegacyState() {
  if (localStorage.getItem(LEGACY_STATE_KEY)) return;
  try {
    localStorage.setItem(LEGACY_STATE_KEY, JSON.stringify({ tasks, userBuckets, financeState, studiesState, beautyState, studyLibState }));
  } catch (error) {
    console.warn("Não foi possível preservar os dados locais antigos:", error);
  }
}

function restoreLegacyState() {
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STATE_KEY) || "null");
    if (!legacy) return;
    tasks = Array.isArray(legacy.tasks) ? legacy.tasks.map(normalizeTask) : [];
    userBuckets = sanitizeBuckets(legacy.userBuckets || structuredClone(DEFAULT_BUCKETS));
    financeState = normalizeFinance(legacy.financeState || defaultFinanceState());
    studiesState = normalizeStudies(legacy.studiesState || defaultStudiesState());
    beautyState = normalizeBeauty(legacy.beautyState || defaultBeautyState());
    localStorage.setItem(BEAUTY_STORAGE_KEY, JSON.stringify(beautyState));
    studyLibState = normalizeStudyLib(legacy.studyLibState || defaultStudyLibState());
    localStorage.setItem(STUDY_LIB_STORAGE_KEY, JSON.stringify(studyLibState));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    localStorage.setItem(BUCKETS_STORAGE_KEY, JSON.stringify(userBuckets));
    localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(financeState));
    localStorage.setItem(STUDIES_STORAGE_KEY, JSON.stringify(studiesState));
    refreshListOptions();
    render();
  } catch (error) {
    console.warn("Não foi possível importar o backup local:", error);
  }
}

async function initFirebaseAuth() {
  await fsReady;
  if (!fbAuth || !window.__fbModular) {
    setAuthMessage("Não foi possível iniciar o serviço de contas.", true);
    return;
  }
  window.__fbModular.onAuthStateChanged(fbAuth, (user) => {
    if (user) {
      completeUnlock(user);
    } else {
      authUser = null;
      passwordReady = false;
      fsUnsubscribeAll();
      resetSyncGuards();
      $("#authOverlay")?.classList.remove("hidden");
      updateSyncIndicator(false, "Entre para sincronizar");
    }
  });
}

// Migração única: quando um documento do Firestore ainda não existe (backend
// novo), copia os dados que já estavam salvos localmente (localStorage) para
// ele. Isso transporta o que estava no Supabase por meio do cache local.
function seedFirestoreFromLocal() {
  if (!fsDb) return;
  const seeds = [
    { id: STATE_ROW_ID, data: stateDocData() },
    { id: FINANCE_ROW_ID, data: financeState },
    { id: STUDIES_ROW_ID, data: studiesState },
    { id: BEAUTY_ROW_ID, data: beautyState },
    { id: STUDY_LIB_ROW_ID, data: studyLibState }
  ];
  seeds.forEach((s) => {
    window.__fbModular.getDoc(fsDoc(s.id)).then((snap) => {
      // Só migra se o servidor CONFIRMOU que o documento não existe. Se a leitura
      // veio do cache (offline/conexão instável), "não existe" pode ser mentira —
      // e gravar aqui apagaria os dados reais da conta assim que voltasse a rede.
      if (snap.metadata && snap.metadata.fromCache) return;
      if (!snap.exists()) {
        fsSet(s.id, s.data).catch((e) => console.warn("Seed doc " + s.id + " falhou:", e));
        updateSyncIndicator(true, "Migrando dados...");
      }
    }).catch(() => {});
  });
}

