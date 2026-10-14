// ===== Backup diário na nuvem =====
// O Firestore do plano gratuito (Spark) não tem backup gerenciado nem "voltar no
// tempo" (PITR). Então o próprio app guarda uma cópia por dia de cada seção em
// users/{uid}/ritmo_backups. As regras do Firestore só deixam CRIAR cópias,
// nunca alterar: se um dia os dados forem apagados por engano, a cópia daquele
// dia fica vazia/menor, mas as dos dias anteriores continuam intactas.
//   - "{AAAA-MM-DD}"           → índice do backup (kind: "manifest")
//   - "{AAAA-MM-DD}__{seção}"  → conteúdo de uma seção (kind: "section")
// Tudo é gravado num único lote (writeBatch): ou entra o backup inteiro, ou nada.
const BACKUP_SECTIONS = [
  { id: STATE_ROW_ID, label: "Tarefas, listas, desafios e currículo" },
  { id: FINANCE_ROW_ID, label: "Finanças" },
  { id: HEALTH_ROW_ID, label: "Saúde (arquivada)" },
  { id: STUDIES_ROW_ID, label: "Estudos" },
  { id: BEAUTY_ROW_ID, label: "Beleza" },
  { id: STUDY_LIB_ROW_ID, label: "Jurisprudência e provas" },
  { id: VAULT_ROW_ID, label: "Senhas (cifradas)" },
  { id: WORKOUT_ROW_ID, label: "Treinos (arquivado)" }
];
const BACKUP_KEEP_DAYS = 30;
const BACKUP_KEEP_MIN = 7;
let backupRunning = false;

function backupsCollection() {
  if (!fsDb || !window.__fbModular || !authUser) return null;
  return window.__fbModular.collection(fsDb, "users", authUser.uid, "ritmo_backups");
}

function backupSectionSummary(id, data) {
  if (!data) return "vazio";
  if (id === STATE_ROW_ID) return (Array.isArray(data.tasks) ? data.tasks.length : 0) + " tarefas" + (Array.isArray(data.challenges) && data.challenges.length ? ", " + data.challenges.length + " desafios" : "") + (data.curriculum && Array.isArray(data.curriculum.items) && data.curriculum.items.length ? ", " + data.curriculum.items.length + " registros do currículo" : "");
  if (id === FINANCE_ROW_ID) return (Array.isArray(data.months) ? data.months.length : 0) + " meses";
  if (id === STUDIES_ROW_ID) return (Array.isArray(data.tasks) ? data.tasks.length : 0) + " tarefas de estudo";
  if (id === STUDY_LIB_ROW_ID) return (Array.isArray(data.jurisprudence) ? data.jurisprudence.length : 0) + " julgados, " + (Array.isArray(data.exams) ? data.exams.length : 0) + " provas";
  if (id === WORKOUT_ROW_ID) return (Array.isArray(data.plans) ? data.plans.length : 0) + " treinos no cronograma, " + (Array.isArray(data.logs) ? data.logs.length : 0) + " registros";
  if (id === VAULT_ROW_ID) return (Array.isArray(data.items) ? data.items.length : 0) + " senhas cifradas";
  if (id === BEAUTY_ROW_ID) return (Array.isArray(data.products) ? data.products.length : 0) + " produtos, " + (Array.isArray(data.perfumes) ? data.perfumes.length : 0) + " perfumes";
  return "salvo";
}

async function createCloudBackup(backupId, reason) {
  const fb = window.__fbModular;
  const col = backupsCollection();
  if (!col) return false;
  // Lê direto do servidor (fonte da verdade), não do estado em memória.
  const sections = await Promise.all(BACKUP_SECTIONS.map(async (s) => ({ ...s, data: await fsPull(s.id) })));
  const filled = sections.filter((s) => s.data);
  if (!filled.length) return false; // conta sem dados: nada a guardar
  const createdAt = new Date().toISOString();
  const batch = fb.writeBatch(fsDb);
  filled.forEach((s) => {
    batch.set(fb.doc(col, backupId + "__" + s.id), { kind: "section", backupId, rowId: s.id, data: s.data, createdAt });
  });
  batch.set(fb.doc(col, backupId), {
    kind: "manifest",
    reason,
    createdAt,
    sections: filled.map((s) => ({ rowId: s.id, label: s.label, summary: backupSectionSummary(s.id, s.data) }))
  });
  await batch.commit();
  return true;
}

async function listCloudBackups() {
  const fb = window.__fbModular;
  const col = backupsCollection();
  if (!col) return [];
  const snap = await fb.getDocs(fb.query(col, fb.where("kind", "==", "manifest")));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

async function pruneCloudBackups(manifests) {
  const fb = window.__fbModular;
  const col = backupsCollection();
  if (!col) return;
  const limit = Date.now() - BACKUP_KEEP_DAYS * 86400000;
  const old = manifests.slice(BACKUP_KEEP_MIN).filter((m) => Date.parse(m.createdAt) < limit);
  for (const m of old) {
    const batch = fb.writeBatch(fsDb);
    (m.sections || []).forEach((s) => batch.delete(fb.doc(col, m.id + "__" + s.rowId)));
    batch.delete(fb.doc(col, m.id));
    await batch.commit();
  }
}

// Roda ao entrar e de hora em hora (para quem deixa o app aberto de um dia para
// o outro). Uma leitura por dia por aparelho: o marcador local evita repetir.
async function runDailyCloudBackup() {
  if (backupRunning || !authUser || !fsDb || !window.__fbModular) return;
  // Sem internet ou com alterações ainda não sincronizadas, a cópia sairia com
  // dados desatualizados: fica para a próxima rodada (de hora em hora).
  if (isOffline() || pendingDocs().size) return;
  const uid = authUser.uid;
  const day = today();
  const markerKey = "ritmo-cloud-backup-day:" + uid;
  if (localStorage.getItem(markerKey) === day) return;
  backupRunning = true;
  try {
    const col = backupsCollection();
    const existing = await window.__fbModular.getDoc(window.__fbModular.doc(col, day));
    if (!existing.exists()) await createCloudBackup(day, "daily");
    if (!authUser || authUser.uid !== uid) return; // trocou de conta no meio
    localStorage.setItem(markerKey, day);
    await pruneCloudBackups(await listCloudBackups());
  } catch (error) {
    console.warn("Backup diário não concluído:", error);
  } finally {
    backupRunning = false;
  }
}

function formatBackupDate(manifest) {
  const date = new Date(manifest.createdAt);
  if (Number.isNaN(date.getTime())) return manifest.id;
  return new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

function renderSyncDiagnostics() {
  const wrap = $("#syncDiagnostics");
  if (!wrap) return;
  const icons = { ok: "✓", waiting: "…", pending: "↑", error: "!" };
  wrap.innerHTML = syncDiagnostics().map((d) => `
    <li class="sync-diag-row is-${d.status}">
      <span class="sync-diag-mark" aria-hidden="true">${icons[d.status]}</span>
      <span class="sync-diag-label">${escapeHtml(d.label)}</span>
      <span class="sync-diag-detail">${escapeHtml(d.detail)}</span>
    </li>`).join("");
}

async function openBackupsModal() {
  const backdrop = $("#backupsBackdrop");
  const list = $("#backupsList");
  if (!backdrop || !list) return;
  renderSyncDiagnostics();
  backdrop.classList.remove("hidden");
  $(".sidebar")?.classList.remove("open");
  if (!authUser) { list.innerHTML = `<p class="backup-empty">Entre na sua conta para ver os backups.</p>`; return; }
  list.innerHTML = `<p class="backup-empty">Carregando backups...</p>`;
  try {
    const manifests = await listCloudBackups();
    if (!manifests.length) {
      list.innerHTML = `<p class="backup-empty">Ainda não há backups. O primeiro é feito automaticamente hoje, alguns segundos depois de entrar.</p>`;
      return;
    }
    list.innerHTML = manifests.map((m) => `
      <div class="backup-row">
        <div class="backup-info">
          <strong>${escapeHtml(formatBackupDate(m))}${m.reason === "pre-restore" ? ` <span class="backup-tag">antes de restaurar</span>` : ""}</strong>
          <small>${(m.sections || []).map((s) => escapeHtml(s.label + ": " + s.summary)).join(" · ")}</small>
        </div>
        <button type="button" class="secondary-button" data-restore-backup="${escapeHtml(m.id)}">Restaurar</button>
      </div>`).join("");
    list.querySelectorAll("[data-restore-backup]").forEach((btn) => {
      btn.addEventListener("click", () => restoreCloudBackup(manifests.find((m) => m.id === btn.dataset.restoreBackup)));
    });
  } catch (error) {
    console.warn("Erro ao listar backups:", error);
    list.innerHTML = `<p class="backup-empty">Não foi possível carregar os backups. Verifique a conexão e tente de novo.</p>`;
  }
}

function closeBackupsModal() {
  $("#backupsBackdrop")?.classList.add("hidden");
}

async function restoreCloudBackup(manifest) {
  if (!manifest || !authUser) return;
  const labels = (manifest.sections || []).map((s) => s.label).join(", ");
  if (!confirm(`Restaurar o backup de ${formatBackupDate(manifest)}?\n\nSeções: ${labels}.\nOs dados atuais dessas seções serão substituídos em todos os aparelhos. Antes disso, uma cópia do estado atual é guardada nesta lista.`)) return;
  const fb = window.__fbModular;
  const col = backupsCollection();
  try {
    updateSyncIndicator(true, "Restaurando...");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await createCloudBackup("antes-restauracao-" + stamp, "pre-restore");
    const appliers = {
      [STATE_ROW_ID]: applyRemoteState,
      [FINANCE_ROW_ID]: applyFinanceRemote,
      [STUDIES_ROW_ID]: applyStudiesRemote,
      [BEAUTY_ROW_ID]: applyBeautyRemote,
      [STUDY_LIB_ROW_ID]: applyStudyLibRemote,
      [VAULT_ROW_ID]: applyVaultRemote
    };
    for (const s of manifest.sections || []) {
      const snap = await fb.getDoc(fb.doc(col, manifest.id + "__" + s.rowId));
      const data = snap.exists() ? snap.data().data : null;
      if (!data) continue;
      await fsSet(s.rowId, data);
      // O listener ignora o "eco" da própria gravação, então aplicamos aqui.
      if (appliers[s.rowId]) appliers[s.rowId](data);
    }
    updateSyncIndicator(true, "Sincronizado");
    closeBackupsModal();
    render();
    showToast("Backup restaurado");
  } catch (error) {
    console.error("Erro ao restaurar backup:", error);
    updateSyncIndicator(false, "Erro ao restaurar");
    alert("Não foi possível restaurar o backup: " + (error.message || error));
  }
}

// Manda na hora o que ainda está esperando o intervalo de agrupamento (as
// gravações esperam alguns milissegundos para juntar várias edições) e espera
// as gravações em andamento terminarem. Usado antes de sair da conta: sem
// isso, editar e tocar em "Sair" logo em seguida perdia a última alteração.
async function flushCloudWrites() {
  if (financeSaveTimer) {
    clearTimeout(financeSaveTimer);
    financeSaveTimer = null;
    saveFinance();
  }
  if (cloudSyncTimeout) {
    clearTimeout(cloudSyncTimeout);
    cloudSyncTimeout = null;
    if (stateHydrated && !isSyncingFromCloud && fsDb) {
      fsSet(STATE_ROW_ID, stateDocData()).catch(() => {});
    }
  }
  await Promise.allSettled([...docWriteChains.values()]);
}

// Conteúdo do documento das tarefas (STATE_ROW_ID).
function stateDocData() {
  return { tasks, user_buckets: userBuckets, preferences: userPreferences, portraits: monthPortraits, challenges: challengeState, curriculum: curriculumState };
}

function syncStateToCloud() {
  if (isSyncingFromCloud || !passwordReady || !fsDb) return;
  if (!stateHydrated) return deferCloudWrite(STATE_ROW_ID);
  updateSyncIndicator(true, "Salvando...");

  clearTimeout(cloudSyncTimeout);
  cloudSyncTimeout = setTimeout(() => {
    cloudSyncTimeout = null;
    fsSet(STATE_ROW_ID, stateDocData()).then(() => {
      updateSyncIndicator(true, "Sincronizado");
    }).catch(() => {
      console.error("Sync error");
      updateSyncIndicator(false, "Offline");
    });
  }, 300);
}

function applyRemoteState(data) {
  stateHydrated = true;
  if (!data) return;
  try {
    if (Array.isArray(data.tasks)) {
      isSyncingFromCloud = true;
      tasks = data.tasks.map(normalizeTask);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    }
    if (Array.isArray(data.user_buckets) && data.user_buckets.length > 0) {
      userBuckets = sanitizeBuckets(data.user_buckets);
      localStorage.setItem(BUCKETS_STORAGE_KEY, JSON.stringify(userBuckets));
      refreshListOptions();
    }
    if (data.preferences && typeof data.preferences === "object") {
      userPreferences = normalizePreferences(data.preferences);
      localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(userPreferences));
      renderRemindersPanel();
    }
    if (data.portraits && typeof data.portraits === "object") {
      monthPortraits = { ...monthPortraits, ...normalizePortraits(data.portraits) };
      localStorage.setItem(PORTRAITS_STORAGE_KEY, JSON.stringify(monthPortraits));
    }
    if (Array.isArray(data.challenges)) {
      challengeState = normalizeChallenges(data.challenges);
      localStorage.setItem(CHALLENGES_STORAGE_KEY, JSON.stringify(challengeState));
    }
    if (data.curriculum && typeof data.curriculum === "object") {
      curriculumState = normalizeCurriculum(data.curriculum);
      localStorage.setItem(CURRICULUM_STORAGE_KEY, JSON.stringify(curriculumState));
    }
  } finally {
    isSyncingFromCloud = false;
  }
  render();
  updateSyncIndicator(true, "Sincronizado");
  syncPushRemindersSoon();
}

function listenToFinance() {
  if (!fsDb) return;
  return fsWatch(FINANCE_ROW_ID, (data) => {
    if (data) applyFinanceRemote(data);
    else financeHydrated = true;
  });
}

function pullFinanceFromCloud() {
  if (!fsDb || isSyncingFinanceFromCloud) return;
  fsPullForApply(FINANCE_ROW_ID).then((data) => {
    if (data) applyFinanceRemote(data);
    financeHydrated = true;
  }).catch((error) => console.warn("Finance pull error:", error));
}

function listenToFirestore() {
  if (!fsDb) return;

  // Desinscreve listeners anteriores (ex.: novo unlock sem reload)
  fsUnsubscribeAll();

  // 1) Pull inicial do estado salvo
  fsPullForApply(STATE_ROW_ID).then((data) => {
    if (data) applyRemoteState(data);
    else { stateHydrated = true; updateSyncIndicator(true, "Pronto para sincronizar"); }
  }).catch(() => {
    // Falhou o pull: libera os writes assim mesmo (evita ficar travado pra
    // sempre por causa de um erro de rede pontual), mas não some com dados —
    // o pior caso aqui é sobrescrever com o que já estava local.
    stateHydrated = true;
    updateSyncIndicator(false, "Erro de sincronização");
  });

  // 2) Tempo real: recebe mudanças vindas de outros dispositivos
  unsubscribeFirestore.push(fsWatch(STATE_ROW_ID, (data) => {
    if (data) applyRemoteState(data);
    else stateHydrated = true;
  }));
  const unFin = listenToFinance();
  if (unFin) unsubscribeFirestore.push(unFin);
  const unStu = listenToStudies();
  if (unStu) unsubscribeFirestore.push(unStu);
  const unBeauty = listenToBeauty();
  if (unBeauty) unsubscribeFirestore.push(unBeauty);
  const unStudyLib = listenToStudyLib();
  if (unStudyLib) unsubscribeFirestore.push(unStudyLib);
  const unVault = listenToVault();
  if (unVault) unsubscribeFirestore.push(unVault);

  // Se em 10 s alguma seção ainda não tiver recebido resposta do servidor,
  // pergunta direto (ver ensureDocsHydrated).
  scheduleHydrationWatchdog(10000);
}

