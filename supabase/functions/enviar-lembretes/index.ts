// Envia os lembretes push vencidos. Chamada a cada minuto pelo pg_cron do
// próprio Supabase (ver supabase/sql/push_reminders.sql), com o cabeçalho
// x-cron-secret — um segredo gerado e guardado no Vault do banco.
import { adminClient, sendToSubscriptions } from "../_shared/webPush.ts";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const supabase = adminClient();
  const secret = req.headers.get("x-cron-secret") || "";
  if (!secret) return json({ error: "Acesso negado" }, 401);
  const { data: allowed, error: authError } = await supabase.rpc("verify_push_cron_secret", { p_secret: secret });
  if (authError) {
    // Falha passageira ao consultar o banco: não é "acesso negado". Os
    // lembretes pendentes são enviados na próxima rodada (1 minuto).
    console.error("verify_push_cron_secret:", authError);
    return json({ error: "Falha ao validar o agendador", detail: authError.message }, 503);
  }
  if (allowed !== true) return json({ error: "Acesso negado" }, 401);

  const { data: due, error } = await supabase.rpc("claim_due_push_reminders");
  if (error) {
    console.error("claim_due_push_reminders:", error);
    return json({ error: error.message }, 500);
  }
  if (!due?.length) return json({ ok: true, due: 0 });

  const uids = [...new Set(due.map((r: any) => r.uid))];
  const { data: subs, error: subsError } = await supabase
    .from("push_subscriptions")
    .select("uid, endpoint, p256dh, auth")
    .in("uid", uids);
  if (subsError) return json({ error: subsError.message }, 500);

  let sent = 0;
  let removed = 0;
  for (const reminder of due) {
    const targets = (subs || []).filter((s: any) => s.uid === reminder.uid);
    if (!targets.length) continue;
    const result = await sendToSubscriptions(supabase, targets, {
      title: reminder.title,
      body: reminder.body,
      url: "/",
      tag: "ritmo-" + reminder.task_id,
    });
    sent += result.sent;
    removed += result.removed;
    if (result.errors.length) console.warn("Falhas de push:", reminder.id, result.errors);
  }
  return json({ ok: true, due: due.length, sent, removed });
});
