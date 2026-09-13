import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const API_KEY = Deno.env.get("ACCUWEATHER_API_KEY") || "";
const APP_SECRET = Deno.env.get("APP_SECRET") || "";
const API_BASE = "https://dataservice.accuweather.com";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function getJson(url: URL) {
  const response = await fetch(url);
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data?.Message || data?.message || "Erro ao consultar o AccuWeather.");
  }
  return data;
}

function queryUrl(path: string, params: Record<string, string>) {
  const url = new URL(API_BASE + path);
  Object.entries({ ...params, apikey: API_KEY, language: "pt-br" }).forEach(([key, value]) => url.searchParams.set(key, value));
  return url;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  if (!API_KEY) return json({ error: "ACCUWEATHER_API_KEY não configurada no servidor." }, 500);
  if (APP_SECRET && req.headers.get("x-app-secret") !== APP_SECRET) return json({ error: "Acesso negado" }, 401);

  try {
    const body = await req.json();
    const city = String(body.city || "").trim();
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    const hasCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude);

    const location = hasCoordinates
      ? await getJson(queryUrl("/locations/v1/cities/geoposition/search", { q: `${latitude},${longitude}` }))
      : (await getJson(queryUrl("/locations/v1/cities/search", { q: city })))?.[0];

    if (!location?.Key) return json({ error: "Localização não encontrada." }, 404);

    const [current, forecast] = await Promise.all([
      getJson(queryUrl(`/currentconditions/v1/${location.Key}`, { details: "true" })),
      getJson(queryUrl(`/forecasts/v1/daily/5day/${location.Key}`, { metric: "true" })),
    ]);

    const currentWeather = current?.[0] || {};
    const daily = Array.isArray(forecast?.DailyForecasts) ? forecast.DailyForecasts : [];

    return json({
      location: {
        name: location.LocalizedName,
        region: location.AdministrativeArea?.LocalizedName || "",
        country: location.Country?.LocalizedName || "",
      },
      current: {
        text: currentWeather.WeatherText || "Condição indisponível",
        icon: currentWeather.WeatherIcon || 1,
        temperature: currentWeather.Temperature?.Metric?.Value ?? null,
        feelsLike: currentWeather.RealFeelTemperature?.Metric?.Value ?? null,
        humidity: currentWeather.RelativeHumidity ?? null,
        rainProbability: currentWeather.PrecipitationProbability ?? null,
      },
      forecast: daily.map((day: any) => ({
        date: day.Date,
        min: day.Temperature?.Minimum?.Value ?? null,
        max: day.Temperature?.Maximum?.Value ?? null,
        text: day.Day?.IconPhrase || day.Night?.IconPhrase || "",
        icon: day.Day?.Icon || day.Night?.Icon || 1,
        rainProbability: day.Day?.RainProbability ?? null,
      })),
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("previsao-tempo error:", error);
    return json({ error: error instanceof Error ? error.message : "Erro ao consultar a previsão." }, 502);
  }
});
