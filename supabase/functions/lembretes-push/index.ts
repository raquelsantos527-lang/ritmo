// Lembretes push do Ritmo — chamada pelo app (usuário logado).
//
//   POST {supabase_url}/functions/v1/lembretes-push
//   headers: { "x-firebase-token": "<ID token do usuário logado>" }
//   body:
//     { action: "config" }                          → { publicKey }
//     { action: "subscribe", subscription }         → guarda este aparelho
//     { action: "unsubscribe", endpoint }           → remove este aparelho
//     { action: "sync", reminders: [{ taskId, title, body, fireAt }] }
//                                                   → troca os lembretes pendentes da conta
//     { action: "test" }                            → manda um push de teste agora
//
// O envio na hora certa é feito pela função "enviar-lembretes" (pg_cron).
// Estrutura do banco: supabase/sql/push_reminders.sql
import { AUTH_HEADERS, verifyFirebaseRequest } from "../_shared/firebaseAuth.ts";
import { adminClient, sendToSubscriptions, VAPID_PUBLIC_KEY } from "../_shared/webPush.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": AUTH_HEADERS,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const user = await verifyFirebaseRequest(req);
  if (!user) return json({ error: "Faça login no Ritmo para usar os lembretes." }, 401);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const supabase = adminClient();

  try {
    switch (body?.action) {
      case "config":
        return json({ publicKey: VAPID_PUBLIC_KEY });

      case "subscribe": {
        const sub = body.subscription;
        const endpoint = String(sub?.endpoint || "");
        const p256dh = String(sub?.keys?.p256dh || "");
        const auth = String(sub?.keys?.auth || "");
        if (!endpoint.startsWith("https://") || !p256dh || !auth) return json({ error: "Inscrição inválida" }, 400);
        // Um aparelho pertence à última conta que ativou os lembretes nele.
        const { error } = await supabase.from("push_subscriptions").upsert({
          endpoint,
          uid: user.uid,
          p256dh,
          auth,
          user_agent: String(req.headers.get("user-agent") || "").slice(0, 300),
          last_seen_at: new Date().toISOString(),
        }, { onConflict: "endpoint" });
        if (error) throw error;
        return json({ ok: true });
      }

      case "unsubscribe": {
        const endpoint = String(body.endpoint || "");
        const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint).eq("uid", user.uid);
        if (error) throw error;
        return json({ ok: true });
      }

      case "sync": {
        const items = (Array.isArray(body.reminders) ? body.reminders : [])
          .slice(0, 500)
          .filter((r: any) => r && r.taskId && !Number.isNaN(Date.parse(r.fireAt)))
          .map((r: any) => ({
            taskId: String(r.taskId),
            title: String(r.title || "Lembrete"),
            body: String(r.body || ""),
            fireAt: new Date(r.fireAt).toISOString(),
          }));
        const { data, error } = await supabase.rpc("replace_push_reminders", { p_uid: user.uid, p_items: items });
        if (error) throw error;
        return json({ ok: true, scheduled: data });
      }

      case "test": {
        const { data: subs, error } = await supabase.from("push_subscriptions").select("endpoint, p256dh, auth").eq("uid", user.uid);
        if (error) throw error;
        if (!subs?.length) return json({ error: "Nenhum aparelho com lembretes ativados nesta conta." }, 404);
        const result = await sendToSubscriptions(supabase, subs, {
          title: "Ritmo — lembretes ativados",
          body: "É assim que seus lembretes vão chegar, mesmo com o app fechado.",
          url: "/",
          tag: "ritmo-teste",
        });
        return json({ ok: true, ...result });
      }

      default:
        return json({ error: "Ação desconhecida" }, 400);
    }
  } catch (error) {
    console.error("lembretes-push error:", error);
    return json({ error: "Erro no servidor de lembretes.", detail: error instanceof Error ? error.message : String((error as any)?.message || error) }, 500);
  }
});
