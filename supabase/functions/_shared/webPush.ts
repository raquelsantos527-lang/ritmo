// Envio de notificações Web Push (padrão VAPID) para os aparelhos inscritos.
// Funciona no Chrome/Edge/Firefox e no iPhone com o Ritmo instalado na Tela de
// Início (iOS 16.4+). As chaves VAPID ficam só nos segredos do Supabase.
import webpush from "npm:web-push@3.6.7";
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";

export const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") || "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") || "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") || "https://meuritmo.web.app";

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
}

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

export type PushPayload = { title: string; body: string; url?: string; tag?: string };
type SubscriptionRow = { endpoint: string; p256dh: string; auth: string };

// Manda o push para todas as inscrições da lista. Inscrições que o serviço de
// push diz não existirem mais (404/410: app desinstalado, permissão revogada)
// são apagadas do banco.
export async function sendToSubscriptions(supabase: SupabaseClient, subs: SubscriptionRow[], payload: PushPayload) {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) throw new Error("Chaves VAPID não configuradas no servidor.");
  let sent = 0;
  const gone: string[] = [];
  const errors: string[] = [];
  await Promise.all(subs.map(async (sub) => {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
        { TTL: 3600, urgency: "high" },
      );
      sent++;
    } catch (error) {
      const status = (error as { statusCode?: number })?.statusCode;
      if (status === 404 || status === 410) gone.push(sub.endpoint);
      else errors.push(String(status || (error instanceof Error ? error.message : error)));
    }
  }));
  if (gone.length) await supabase.from("push_subscriptions").delete().in("endpoint", gone);
  return { sent, removed: gone.length, errors };
}
