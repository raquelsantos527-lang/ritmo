// ===== Lembretes push (funcionam com o app fechado) =====
// O app manda para o servidor (função "lembretes-push") a lista dos próximos
// lembretes das tarefas com data e horário; o Supabase confere a cada minuto o
// que venceu e envia um Web Push para os aparelhos em que os lembretes foram
// ativados. No iPhone isso só existe com o Ritmo instalado na Tela de Início.
const PUSH_ENDPOINT = aiFunctionUrl("lembretes-push");
const PUSH_HORIZON_DAYS = 60;
let pushSyncTimer = null;

function pushEnabledKey() {
  return authUser ? "ritmo-push-endpoint:" + authUser.uid : "";
}

function isPushEnabledHere() {
  try { return Boolean(authUser && localStorage.getItem(pushEnabledKey())); } catch { return false; }
}

function pushSupportedHere() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function isIosDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

async function callPushFunction(body) {
  const response = await fetch(PUSH_ENDPOINT, {
    method: "POST",
    headers: await aiRequestHeaders(),
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data.error || "Erro no servidor de lembretes.") + (data.detail ? " — " + data.detail : ""));
  return data;
}

function base64UrlToUint8Array(value) {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

// Mesma regra do alarme dentro do app: tarefa não concluída com data e horário;
// dispara no horário menos a antecedência escolhida em "Lembrete".
function buildPushReminders() {
  const now = Date.now();
  const horizon = now + PUSH_HORIZON_DAYS * 86400000;
  return tasks
    .filter((task) => !task.done && task.date && task.time)
    .map((task) => {
      const [y, m, d] = task.date.split("-").map(Number);
      const [hh, mm] = task.time.split(":").map(Number);
      const taskTime = new Date(y, m - 1, d, hh, mm);
      const minutesBefore = task.reminder && task.reminder !== "none" ? Number(task.reminder) || 0 : 0;
      const fireAt = new Date(taskTime.getTime() - minutesBefore * 60000);
      const when = minutesBefore ? `às ${task.time} (em ${minutesBefore} min)` : `agora, às ${task.time}`;
      return { taskId: task.id, title: "⏰ " + task.title, body: "Tarefa " + when, fireAt };
    })
    .concat(buildBeautyPushReminders(new Date()), buildStudiesPushReminders(new Date()), buildFinancePushReminders(new Date()), buildMorningSummaryReminders(new Date()), buildWeeklyReviewReminders(new Date()), buildMonthPortraitReminders(new Date()), buildExamReminders(new Date()), buildWorkoutPushReminders(new Date()), buildChallengePushReminders(new Date()))
    .filter((r) => !Number.isNaN(r.fireAt.getTime()) && r.fireAt.getTime() > now && r.fireAt.getTime() < horizon)
    .sort((a, b) => a.fireAt - b.fireAt)
    .slice(0, 500)
    .map((r) => ({ ...r, fireAt: r.fireAt.toISOString() }));
}

// Chamado quando as tarefas mudam. Só envia se a lista realmente mudou desde o
// último envio deste aparelho.
function syncPushRemindersSoon(delay = 4000) {
  if (!authUser) return;
  clearTimeout(pushSyncTimer);
  pushSyncTimer = setTimeout(syncPushReminders, delay);
}

async function syncPushReminders() {
  if (!authUser || !stateHydrated) return;
  const uid = authUser.uid;
  const reminders = buildPushReminders();
  const signatureKey = "ritmo-push-sync-sig:" + uid;
  const signature = stableStringify(reminders);
  if (localStorage.getItem(signatureKey) === signature) return;
  try {
    await callPushFunction({ action: "sync", reminders });
    if (authUser && authUser.uid === uid) localStorage.setItem(signatureKey, signature);
  } catch (error) {
    console.warn("Não foi possível agendar os lembretes push:", error);
  }
}

async function enablePushReminders() {
  if (!authUser) { showToast("Entre na sua conta primeiro."); return; }
  if (!pushSupportedHere()) {
    if (isIosDevice()) {
      alert("No iPhone, os lembretes com o app fechado só funcionam com o Ritmo instalado:\n\n1. Abra o Ritmo no Safari\n2. Toque em Compartilhar (quadrado com seta)\n3. Escolha \"Adicionar à Tela de Início\"\n4. Abra o Ritmo pelo ícone novo e ative os lembretes por lá.");
    } else {
      alert("Este navegador não suporta notificações push.");
    }
    return;
  }
  const button = $("#pushBtn");
  if (button) button.disabled = true;
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      alert("As notificações estão bloqueadas para o Ritmo. Libere nas configurações do navegador/aparelho e tente de novo.");
      return;
    }
    const registration = await navigator.serviceWorker.ready;
    const { publicKey } = await callPushFunction({ action: "config" });
    if (!publicKey) throw new Error("Servidor sem chave de push configurada.");
    let subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      // Inscrição criada com outra chave (ex.: versão antiga) não serve.
      const currentKey = subscription.options && subscription.options.applicationServerKey;
      const expected = base64UrlToUint8Array(publicKey);
      const same = currentKey && new Uint8Array(currentKey).every((b, i) => b === expected[i]);
      if (!same) { await subscription.unsubscribe(); subscription = null; }
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToUint8Array(publicKey)
      });
    }
    await callPushFunction({ action: "subscribe", subscription: subscription.toJSON() });
    localStorage.setItem(pushEnabledKey(), subscription.endpoint);
    localStorage.removeItem("ritmo-push-sync-sig:" + authUser.uid);
    await syncPushReminders();
    updatePushButton();
    const test = await callPushFunction({ action: "test" }).catch(() => null);
    showToast(test && test.sent ? "Lembretes ativados — enviamos uma notificação de teste" : "Lembretes ativados neste aparelho");
  } catch (error) {
    console.error("Erro ao ativar lembretes push:", error);
    alert("Não foi possível ativar os lembretes: " + (error.message || error));
  } finally {
    if (button) button.disabled = false;
    updatePushButton();
  }
}

async function disablePushReminders() {
  if (!confirm("Desativar os lembretes com o app fechado neste aparelho?")) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    const endpoint = (subscription && subscription.endpoint) || localStorage.getItem(pushEnabledKey());
    if (endpoint) await callPushFunction({ action: "unsubscribe", endpoint }).catch(() => {});
    if (subscription) await subscription.unsubscribe();
  } catch (error) {
    console.warn("Erro ao desativar lembretes push:", error);
  }
  localStorage.removeItem(pushEnabledKey());
  updatePushButton();
  showToast("Lembretes push desativados neste aparelho");
}

function updatePushButton() {
  const button = $("#pushBtn");
  if (!button) return;
  button.textContent = isPushEnabledHere() ? "🔔 Lembretes · ativos aqui" : "🔕 Lembretes · desativados aqui";
}

