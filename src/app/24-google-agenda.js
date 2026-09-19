// ===== Google Agenda =====
// A conexão (refresh token) fica no servidor (função "google-agenda"). O app
// manda as tarefas com data e horário; o servidor cria/atualiza/apaga os eventos,
// devolve os outros eventos da agenda e as edições feitas no Google.
const GCAL_ENDPOINT = aiFunctionUrl("google-agenda");
let gcalSyncTimer = null;
let gcalSyncing = false;
const pendingGoogleStatus = new URLSearchParams(location.search).get("google") || "";

function gcalKey() { return "ritmo-gcal-v1:" + (authUser ? authUser.uid : "anon"); }
function gcalState() {
  try { return JSON.parse(localStorage.getItem(gcalKey()) || "null") || { connected: false, events: [] }; }
  catch { return { connected: false, events: [] }; }
}
function gcalSave(patch) {
  const next = { ...gcalState(), ...patch };
  try { localStorage.setItem(gcalKey(), JSON.stringify(next)); } catch {}
  return next;
}
async function gcalCall(body) {
  const response = await fetch(GCAL_ENDPOINT, { method: "POST", headers: await aiRequestHeaders(), body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || "Erro no Google Agenda."), { code: data.code });
  return data;
}
function gcalEventsOn(iso) {
  const state = gcalState();
  if (!state.connected) return [];
  return (state.events || [])
    .filter((ev) => ev.allDay ? (iso >= ev.date && iso < (ev.endDate || ev.date) || iso === ev.date) : ev.date === iso)
    .sort((a, b) => (a.time || "").localeCompare(b.time || ""));
}

async function gcalRefreshStatus() {
  if (!authUser || isOffline()) return;
  try {
    const status = await gcalCall({ action: "status" });
    gcalSave({ connected: status.connected, email: status.email, lastSync: status.lastSync, error: "" });
    if (status.connected) gcalSyncSoon(3000);
  } catch (error) {
    gcalSave({ error: error.code === "not-configured" ? "not-configured" : "" });
  }
  if (currentView === "calendar") renderGoogleCalendarBar();
}

function gcalSyncSoon(delay = 20000) {
  if (!authUser || !gcalState().connected) return;
  clearTimeout(gcalSyncTimer);
  gcalSyncTimer = setTimeout(gcalSync, delay);
}

async function gcalSync(manual = false) {
  if (gcalSyncing || !authUser || !stateHydrated || isOffline() || !gcalState().connected) return;
  gcalSyncing = true;
  if (currentView === "calendar") renderGoogleCalendarBar();
  try {
    const payload = tasks
      .filter((t) => t.date && t.time && t.title)
      .map((t) => ({ id: t.id, title: t.title, date: t.date, time: t.time, notes: t.notes || "" }));
    const result = await gcalCall({ action: "sync", tasks: payload, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo" });
    if (!result.connected) {
      gcalSave({ connected: false, events: [], error: "revoked" });
      if (manual) showToast("A permissão do Google Agenda foi removida. Conecte de novo.");
      return;
    }
    let changed = 0;
    (result.taskUpdates || []).forEach((u) => {
      const task = tasks.find((t) => t.id === u.id);
      if (!task) return;
      task.title = u.title;
      task.date = u.date;
      task.time = u.time;
      changed++;
    });
    gcalSave({ connected: true, email: result.email, events: result.events || [], lastSync: new Date().toISOString(), error: "" });
    if (changed) {
      save();
      showToast(`${changed === 1 ? "1 tarefa atualizada" : changed + " tarefas atualizadas"} a partir do Google Agenda`);
    } else if (manual) {
      showToast("Google Agenda sincronizado");
    }
    if (result.more) gcalSyncSoon(5000);
    render();
  } catch (error) {
    console.warn("Sincronização com o Google Agenda falhou:", error);
    gcalSave({ error: error.code === "not-configured" ? "not-configured" : "sync" });
    if (manual) alert("Não foi possível sincronizar com o Google Agenda: " + error.message);
  } finally {
    gcalSyncing = false;
    if (currentView === "calendar") renderGoogleCalendarBar();
  }
}

async function gcalConnect() {
  try {
    const { url } = await gcalCall({ action: "auth-url", returnTo: location.origin });
    location.href = url;
  } catch (error) {
    alert(error.code === "not-configured"
      ? "A conexão com o Google Agenda ainda não foi configurada no servidor. Falta cadastrar o app no Google Cloud (passo a passo enviado no chat)."
      : "Não foi possível abrir a conexão com o Google: " + error.message);
  }
}

async function gcalDisconnect() {
  if (!confirm("Desconectar o Google Agenda? Os eventos já criados continuam na sua agenda, mas deixam de ser atualizados pelo Ritmo.")) return;
  try {
    await gcalCall({ action: "disconnect" });
    gcalSave({ connected: false, events: [], email: "", lastSync: null, error: "" });
    render();
    showToast("Google Agenda desconectado");
  } catch (error) {
    alert("Não foi possível desconectar: " + error.message);
  }
}

// Enquanto o app não estiver cadastrado no Google Cloud (segredos no servidor),
// a barra fica escondida em vez de oferecer um "Conectar" que só dá erro.
// A checagem é feita uma vez por sessão.
let gcalServerConfigured = (() => {
  try { const v = sessionStorage.getItem("ritmo-gcal-configured"); return v === null ? null : v === "1"; } catch (e) { return null; }
})();
let gcalProbeTried = false;
async function gcalProbeServer() {
  if (gcalServerConfigured !== null || gcalProbeTried || !authUser || isOffline()) return;
  gcalProbeTried = true;
  try {
    await gcalCall({ action: "status" });
    gcalServerConfigured = true;
  } catch (error) {
    if (error && error.code === "not-configured") gcalServerConfigured = false;
  }
  if (gcalServerConfigured !== null) {
    try { sessionStorage.setItem("ritmo-gcal-configured", gcalServerConfigured ? "1" : "0"); } catch (e) {}
    if (currentView === "calendar") renderGoogleCalendarBar();
  }
}

function renderGoogleCalendarBar() {
  const bar = $("#gcalBar");
  if (!bar) return;
  const state = gcalState();
  const hideBar = !state.connected && gcalServerConfigured !== true;
  bar.classList.toggle("hidden", hideBar);
  if (!state.connected && gcalServerConfigured === null) gcalProbeServer();
  const ago = state.lastSync ? Math.round((Date.now() - Date.parse(state.lastSync)) / 60000) : null;
  const agoText = ago === null ? "" : ago < 1 ? "agora" : ago < 60 ? `há ${ago} min` : `há ${Math.round(ago / 60)} h`;
  if (!state.connected) {
    bar.innerHTML = `
      <span class="gcal-logo" aria-hidden="true">G</span>
      <div class="gcal-text"><strong>Google Agenda</strong><small>${state.error === "revoked" ? "A permissão foi removida na conta Google. Conecte de novo." : "Tarefas com horário viram eventos, e sua agenda aparece aqui."}</small></div>
      <button type="button" class="primary-button gcal-btn" data-gcal="connect">Conectar</button>`;
  } else {
    bar.innerHTML = `
      <span class="gcal-logo on" aria-hidden="true">G</span>
      <div class="gcal-text"><strong>Google Agenda${state.email ? " · " + escapeHtml(state.email) : ""}</strong><small>${gcalSyncing ? "Sincronizando…" : state.error === "sync" ? "Última sincronização falhou." : agoText ? "Sincronizado " + agoText : "Conectado"}</small></div>
      <button type="button" class="secondary-button gcal-btn" data-gcal="sync" ${gcalSyncing ? "disabled" : ""}>Sincronizar</button>
      <button type="button" class="gcal-link" data-gcal="disconnect">Desconectar</button>`;
  }
  const dayWrap = $("#gcalDayEvents");
  if (dayWrap) {
    const events = gcalEventsOn(calSelectedDate);
    dayWrap.classList.toggle("hidden", !events.length);
    dayWrap.innerHTML = events.length ? `
      <h3>Na sua agenda Google · ${escapeHtml(formatFullDate(calSelectedDate))}</h3>
      <ul>${events.map((ev) => `
        <li>
          <span class="gcal-time">${ev.allDay ? "Dia todo" : escapeHtml(ev.time + (ev.endTime && ev.endDate === ev.date ? "–" + ev.endTime : ""))}</span>
          <span class="gcal-title">${escapeHtml(ev.title)}${ev.location ? `<small>${escapeHtml(ev.location)}</small>` : ""}</span>
          ${ev.link ? `<a href="${escapeHtml(ev.link)}" target="_blank" rel="noopener" class="gcal-open">Abrir</a>` : ""}
        </li>`).join("")}</ul>` : "";
  }
}

function initGoogleCalendar() {
  $("#gcalBar")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-gcal]");
    if (!btn) return;
    if (btn.dataset.gcal === "connect") gcalConnect();
    if (btn.dataset.gcal === "sync") gcalSync(true);
    if (btn.dataset.gcal === "disconnect") gcalDisconnect();
  });
  setInterval(() => gcalSyncSoon(1000), 15 * 60 * 1000);
  window.addEventListener("online", () => gcalSyncSoon(4000));
}

// ---- Abrir a tela certa ao tocar numa notificação ----
let pendingDeepLink = new URLSearchParams(location.search).get("abrir") || "";
function openDeepLink(target) {
  if (!target) return;
  if (!passwordReady) { pendingDeepLink = target; return; }
  pendingDeepLink = "";
  if (location.search.includes("abrir=")) history.replaceState(null, "", location.pathname);
  const views = { financas: "finance", beleza: "beauty", revisoes: "studies", hoje: "today", treinos: "workout", senhas: "vault", desafios: "challenges" };
  // Atalhos do ícone do app (manifest.json → shortcuts).
  if (target === "nova-tarefa") { currentView = "today"; render(); openTaskModal(); return; }
  if (target === "novo-gasto") {
    currentView = "finance";
    financeJustEntered = true;
    render();
    addFinanceEntry("variable");
    return;
  }
  if (target === "compras") { currentView = "beauty"; beautyTab = "shopping"; render(); return; }
  if (target === "novo-treino") { currentView = "workout"; render(); openWorkoutLogModal(); return; }
  if (target === "revisao-semanal") { currentView = "today"; render(); openWeeklyReview(); return; }
  if (target === "retrato") { currentView = "overview"; render(); openPortrait(); return; }
  if (target === "provas") { currentView = "studies"; studiesTab = "exams"; render(); return; }
  if (target === "agenda") {
    currentView = "calendar";
    render();
    const messages = {
      ok: "Google Agenda conectado. Sincronizando suas tarefas…",
      negado: "A conexão com o Google Agenda foi cancelada.",
      expirado: "O pedido de conexão expirou. Tente conectar de novo.",
      "sem-permissao-offline": "O Google não liberou o acesso contínuo. Remova o Ritmo em myaccount.google.com/permissions e conecte de novo.",
      erro: "Não foi possível concluir a conexão com o Google Agenda."
    };
    if (pendingGoogleStatus === "ok") { gcalSave({ connected: true, error: "" }); gcalRefreshStatus(); gcalSync(); }
    if (messages[pendingGoogleStatus]) showToast(messages[pendingGoogleStatus]);
    return;
  }
  if (views[target]) {
    currentView = views[target];
    if (target === "revisoes") studiesTab = "reviews";
    if (target === "financas") financeJustEntered = true;
    render();
  }
}
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data && event.data.type === "OPEN_TARGET") openDeepLink(event.data.target);
  });
}

// Ao entrar: confere se a inscrição deste aparelho ainda existe (o navegador
// pode tê-la descartado) e reenvia ao servidor para mantê-la associada à conta.
async function refreshPushSubscription() {
  updatePushButton();
  if (!authUser || !pushSupportedHere() || !isPushEnabledHere()) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription || Notification.permission !== "granted") {
      localStorage.removeItem(pushEnabledKey());
      updatePushButton();
      return;
    }
    await callPushFunction({ action: "subscribe", subscription: subscription.toJSON() });
    localStorage.setItem(pushEnabledKey(), subscription.endpoint);
  } catch (error) {
    console.warn("Não foi possível atualizar a inscrição de push:", error);
  }
}

