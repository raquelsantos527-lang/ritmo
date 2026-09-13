// Google Agenda do Ritmo — conexão OAuth e sincronização nos dois sentidos.
//
// GET  /functions/v1/google-agenda?code=...&state=...   volta do Google (OAuth)
// POST /functions/v1/google-agenda   headers: { "x-firebase-token": "..." }
//   { action: "auth-url", returnTo }        → { url } para abrir a tela de permissão
//   { action: "status" }                    → { connected, email, lastSync }
//   { action: "disconnect" }                → revoga e apaga a conexão
//   { action: "sync", tasks, timeZone }     → cria/atualiza/apaga eventos das tarefas
//                                             com data e hora; devolve os demais eventos
//                                             da agenda e as edições feitas no Google
//
// Segredos: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET. Tabelas: supabase/sql/google_calendar.sql
import { AUTH_HEADERS, verifyFirebaseRequest } from "../_shared/firebaseAuth.ts";
import { adminClient } from "../_shared/webPush.ts";

const CLIENT_ID = Deno.env.get("GOOGLE_CLIENT_ID") || "";
const CLIENT_SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") || "";
const REDIRECT_URI = `${Deno.env.get("SUPABASE_URL")}/functions/v1/google-agenda`;
const ALLOWED_ORIGINS = ["https://meuritmo.web.app", "https://ritmo-fb9fe.web.app", "http://localhost:5173"];
const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.events"];
const EVENT_MINUTES = 45;
const MAX_WRITES_PER_SYNC = 60;
const API = "https://www.googleapis.com/calendar/v3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": AUTH_HEADERS,
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

type TaskIn = { id: string; title: string; date: string; time: string; notes?: string };
type LinkRow = { task_id: string; event_id: string | null; pushed_hash: string; event_updated: string };

async function sha1(value: unknown) {
  const bytes = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const taskHash = (t: { title: string; date: string; time: string; notes?: string }) =>
  sha1({ title: t.title, date: t.date, time: t.time, notes: t.notes || "" });

// "2026-09-14" + "09:30" + 45 min → "2026-09-14T10:15:00" (hora local, sem fuso)
function addMinutesLocal(date: string, time: string, minutes: number) {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d, hh, mm + minutes));
  return t.toISOString().slice(0, 19);
}
function localParts(isoWithOffset: string, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(isoWithOffset)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

async function googleToken(params: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...params }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error_description || data.error || "Falha no token do Google"), { code: data.error });
  return data;
}

async function gcal(accessToken: string, path: string, init: RequestInit = {}) {
  const res = await fetch(API + path, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (res.status === 204) return { status: 204, data: null };
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

function eventBody(task: TaskIn, timeZone: string) {
  return {
    summary: task.title,
    description: [task.notes || "", "Criado pelo Ritmo"].filter(Boolean).join("\n\n"),
    start: { dateTime: `${task.date}T${task.time}:00`, timeZone },
    end: { dateTime: addMinutesLocal(task.date, task.time, EVENT_MINUTES), timeZone },
    // O Ritmo já avisa por push; sem lembrete do Google para não duplicar.
    reminders: { useDefault: false, overrides: [] },
    extendedProperties: { private: { ritmoTaskId: task.id } },
  };
}

async function handleCallback(url: URL) {
  const supabase = adminClient();
  const state = url.searchParams.get("state") || "";
  const { data: row } = await supabase.from("google_oauth_states").select("*").eq("state", state).maybeSingle();
  if (state) await supabase.from("google_oauth_states").delete().eq("state", state);
  const back = (status: string) => Response.redirect(`${row?.return_to || ALLOWED_ORIGINS[0]}/?abrir=agenda&google=${status}`, 302);
  if (!row || Date.now() - Date.parse(row.created_at) > 15 * 60000) return back("expirado");
  if (url.searchParams.get("error")) return back("negado");
  try {
    const tokens = await googleToken({ code: url.searchParams.get("code") || "", redirect_uri: REDIRECT_URI, grant_type: "authorization_code" });
    let refreshToken = tokens.refresh_token as string | undefined;
    if (!refreshToken) {
      const { data: existing } = await supabase.from("google_calendar_links").select("refresh_token").eq("uid", row.uid).maybeSingle();
      refreshToken = existing?.refresh_token;
    }
    if (!refreshToken) return back("sem-permissao-offline");
    let email = "";
    try { email = JSON.parse(atob(String(tokens.id_token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email || ""; } catch { /* sem e-mail */ }
    await supabase.from("google_calendar_links").upsert({ uid: row.uid, refresh_token: refreshToken, google_email: email, connected_at: new Date().toISOString() });
    return back("ok");
  } catch (error) {
    console.error("google callback:", error);
    return back("erro");
  }
}

async function accessTokenFor(uid: string) {
  const supabase = adminClient();
  const { data: link } = await supabase.from("google_calendar_links").select("*").eq("uid", uid).maybeSingle();
  if (!link) return null;
  try {
    const tokens = await googleToken({ refresh_token: link.refresh_token, grant_type: "refresh_token" });
    return { link, accessToken: tokens.access_token as string };
  } catch (error) {
    // Permissão revogada na conta Google: a conexão deixa de existir.
    if ((error as { code?: string }).code === "invalid_grant") {
      await supabase.from("google_calendar_links").delete().eq("uid", uid);
      await supabase.from("google_event_links").delete().eq("uid", uid);
      return null;
    }
    throw error;
  }
}

async function handleSync(uid: string, body: { tasks?: TaskIn[]; timeZone?: string }) {
  const supabase = adminClient();
  const auth = await accessTokenFor(uid);
  if (!auth) return json({ connected: false });
  const { accessToken, link } = auth;
  const calendarId = encodeURIComponent(link.calendar_id || "primary");
  const timeZone = String(body.timeZone || "America/Sao_Paulo");
  const tasks = (Array.isArray(body.tasks) ? body.tasks : [])
    .filter((t) => t && t.id && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && /^\d{2}:\d{2}$/.test(t.time))
    .map((t) => ({ id: String(t.id), title: String(t.title || "Tarefa").slice(0, 300), date: t.date, time: t.time, notes: String(t.notes || "").slice(0, 2000) }));

  // Janela de leitura: 30 dias atrás até 120 dias à frente.
  const now = Date.now();
  const windowStart = new Date(now - 30 * 86400000);
  const windowEnd = new Date(now + 120 * 86400000);
  const minIso = localParts(windowStart.toISOString(), timeZone).date;
  const maxIso = localParts(windowEnd.toISOString(), timeZone).date;

  const events: any[] = [];
  let pageToken = "";
  for (let page = 0; page < 10; page++) {
    const qs = new URLSearchParams({
      timeMin: windowStart.toISOString(), timeMax: windowEnd.toISOString(),
      singleEvents: "true", orderBy: "startTime", maxResults: "250", showDeleted: "false",
    });
    if (pageToken) qs.set("pageToken", pageToken);
    const res = await gcal(accessToken, `/calendars/${calendarId}/events?${qs}`);
    if (res.status !== 200) return json({ error: "Não foi possível ler o Google Agenda.", detail: res.data?.error?.message }, 502);
    events.push(...(res.data.items || []));
    pageToken = res.data.nextPageToken || "";
    if (!pageToken) break;
  }

  const ritmoEvents = new Map<string, any>();
  const otherEvents: any[] = [];
  events.forEach((ev) => {
    if (ev.status === "cancelled") return;
    const taskId = ev.extendedProperties?.private?.ritmoTaskId;
    if (taskId) ritmoEvents.set(ev.id, ev);
    else otherEvents.push(ev);
  });

  const { data: linkRows } = await supabase.from("google_event_links").select("task_id, event_id, pushed_hash, event_updated").eq("uid", uid);
  const links = new Map<string, LinkRow>((linkRows || []).map((r: LinkRow) => [r.task_id, r]));
  const taskUpdates: { id: string; title: string; date: string; time: string }[] = [];
  const upserts: any[] = [];
  let writes = 0;
  let more = false;
  const save = (taskId: string, eventId: string | null, hash: string, updated: string) =>
    upserts.push({ uid, task_id: taskId, event_id: eventId, pushed_hash: hash, event_updated: updated, updated_at: new Date().toISOString() });

  for (const task of tasks) {
    const hash = await taskHash(task);
    const row = links.get(task.id);
    const inWindow = task.date >= minIso && task.date <= maxIso;
    if (writes >= MAX_WRITES_PER_SYNC) { more = true; break; }

    if (!row) {
      if (!inWindow) continue; // tarefas muito antigas/distantes ficam de fora
      const res = await gcal(accessToken, `/calendars/${calendarId}/events`, { method: "POST", body: JSON.stringify(eventBody(task, timeZone)) });
      writes++;
      if (res.status === 200) save(task.id, res.data.id, hash, res.data.updated || "");
      continue;
    }

    const ev = row.event_id ? ritmoEvents.get(row.event_id) : null;
    if (row.event_id && !ev && inWindow) {
      // Apagado no Google: não recria enquanto a tarefa não mudar.
      if (hash !== row.pushed_hash) {
        const res = await gcal(accessToken, `/calendars/${calendarId}/events`, { method: "POST", body: JSON.stringify(eventBody(task, timeZone)) });
        writes++;
        if (res.status === 200) save(task.id, res.data.id, hash, res.data.updated || "");
      } else {
        save(task.id, null, hash, "");
      }
      continue;
    }
    if (!row.event_id) {
      if (hash !== row.pushed_hash && inWindow) {
        const res = await gcal(accessToken, `/calendars/${calendarId}/events`, { method: "POST", body: JSON.stringify(eventBody(task, timeZone)) });
        writes++;
        if (res.status === 200) save(task.id, res.data.id, hash, res.data.updated || "");
      }
      continue;
    }

    const editedInGoogle = ev && ev.updated !== row.event_updated;
    const changedInRitmo = hash !== row.pushed_hash;
    if (editedInGoogle && !changedInRitmo) {
      // Editado no Google Agenda: leva título, dia e horário para a tarefa.
      // Virou evento de dia inteiro no Google: a tarefa mantém o horário (sem
      // horário ela sairia da sincronização e o evento seria apagado).
      const start = ev.start?.dateTime ? localParts(ev.start.dateTime, timeZone) : { date: ev.start?.date || task.date, time: task.time };
      const pulled = { id: task.id, title: ev.summary || task.title, date: start.date, time: start.time };
      taskUpdates.push(pulled);
      save(task.id, ev.id, await taskHash({ ...pulled, notes: task.notes }), ev.updated);
    } else if (changedInRitmo) {
      const res = await gcal(accessToken, `/calendars/${calendarId}/events/${encodeURIComponent(row.event_id)}`, { method: "PATCH", body: JSON.stringify(eventBody(task, timeZone)) });
      writes++;
      if (res.status === 200) save(task.id, res.data.id, hash, res.data.updated || "");
      else if (res.status === 404 || res.status === 410) save(task.id, null, hash, "");
    }
  }

  // Tarefas que sumiram (apagadas, ou sem data/hora): apaga o evento.
  // Proteção: uma lista vazia com vínculos existentes é tratada como erro do app.
  const incomingIds = new Set(tasks.map((t) => t.id));
  const deletions: string[] = [];
  if (tasks.length > 0 || links.size === 0) {
    for (const [taskId, row] of links) {
      if (incomingIds.has(taskId)) continue;
      if (writes >= MAX_WRITES_PER_SYNC) { more = true; break; }
      if (row.event_id) {
        await gcal(accessToken, `/calendars/${calendarId}/events/${encodeURIComponent(row.event_id)}`, { method: "DELETE" });
        writes++;
      }
      deletions.push(taskId);
    }
  }

  if (upserts.length) await supabase.from("google_event_links").upsert(upserts);
  if (deletions.length) await supabase.from("google_event_links").delete().eq("uid", uid).in("task_id", deletions);
  await supabase.from("google_calendar_links").update({ last_sync_at: new Date().toISOString() }).eq("uid", uid);

  return json({
    connected: true,
    email: link.google_email,
    more,
    taskUpdates,
    events: otherEvents.map((ev) => {
      const allDay = !ev.start?.dateTime;
      const start = allDay ? { date: ev.start?.date, time: "" } : localParts(ev.start.dateTime, timeZone);
      const end = allDay ? { date: ev.end?.date, time: "" } : localParts(ev.end?.dateTime || ev.start.dateTime, timeZone);
      return { id: ev.id, title: ev.summary || "(sem título)", date: start.date, time: start.time, endDate: end.date, endTime: end.time, allDay, location: ev.location || "", link: ev.htmlLink || "" };
    }),
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = new URL(req.url);
  if (req.method === "GET" && (url.searchParams.has("code") || url.searchParams.has("error"))) return handleCallback(url);
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const user = await verifyFirebaseRequest(req);
  if (!user) return json({ error: "Faça login no Ritmo para usar o Google Agenda." }, 401);
  if (!CLIENT_ID || !CLIENT_SECRET) return json({ error: "A conexão com o Google Agenda ainda não foi configurada no servidor.", code: "not-configured" }, 503);

  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "JSON inválido" }, 400); }
  const supabase = adminClient();

  try {
    switch (body.action) {
      case "auth-url": {
        const returnTo = ALLOWED_ORIGINS.includes(body.returnTo) ? body.returnTo : ALLOWED_ORIGINS[0];
        const state = crypto.randomUUID() + crypto.randomUUID();
        await supabase.from("google_oauth_states").delete().lt("created_at", new Date(Date.now() - 3600000).toISOString());
        await supabase.from("google_oauth_states").insert({ state, uid: user.uid, return_to: returnTo });
        const qs = new URLSearchParams({
          client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, response_type: "code", scope: SCOPES.join(" "),
          access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
          ...(user.email ? { login_hint: user.email } : {}),
        });
        return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${qs}` });
      }
      case "status": {
        const { data } = await supabase.from("google_calendar_links").select("google_email, last_sync_at").eq("uid", user.uid).maybeSingle();
        return json({ connected: Boolean(data), email: data?.google_email || "", lastSync: data?.last_sync_at || null });
      }
      case "disconnect": {
        const { data } = await supabase.from("google_calendar_links").select("refresh_token").eq("uid", user.uid).maybeSingle();
        if (data?.refresh_token) {
          await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(data.refresh_token), { method: "POST" }).catch(() => {});
        }
        // Os eventos já criados continuam na agenda; só o vínculo é apagado.
        await supabase.from("google_event_links").delete().eq("uid", user.uid);
        await supabase.from("google_calendar_links").delete().eq("uid", user.uid);
        return json({ connected: false });
      }
      case "sync":
        return await handleSync(user.uid, body);
      default:
        return json({ error: "Ação desconhecida" }, 400);
    }
  } catch (error) {
    console.error("google-agenda error:", error);
    return json({ error: "Erro na integração com o Google Agenda.", detail: error instanceof Error ? error.message : String(error) }, 500);
  }
});
