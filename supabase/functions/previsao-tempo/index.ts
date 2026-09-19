import { AUTH_HEADERS, verifyFirebaseRequest } from "../_shared/firebaseAuth.ts";
import { getWeather } from "./openMeteo.ts";

// Previsão do tempo. Antes usava o AccuWeather (chave paga/limitada); agora
// usa o Open-Meteo, gratuito e sem chave — ver openMeteo.ts.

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

  if (!(await verifyFirebaseRequest(req))) return json({ error: "Faça login no Ritmo para ver a previsão." }, 401);

  try {
    const body = await req.json();
    const result = await getWeather({ city: body.city, latitude: body.latitude, longitude: body.longitude });
    if (!result) return json({ error: "Localização não encontrada." }, 404);
    return json(result);
  } catch (error) {
    console.error("previsao-tempo error:", error);
    return json({ error: error instanceof Error ? error.message : "Erro ao consultar a previsão." }, 502);
  }
});
