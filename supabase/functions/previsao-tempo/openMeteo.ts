// Previsão do tempo pelo Open-Meteo (https://open-meteo.com): gratuito, sem
// chave e sem cadastro. A busca de cidade usa a geocodificação do próprio
// Open-Meteo; o nome do lugar a partir da localização do aparelho vem do
// Nominatim (OpenStreetMap), também gratuito.
//
// A resposta mantém o formato que o app já usava com o AccuWeather
// (location / current / forecast, com `icon` no padrão numérico dele), então
// nenhuma versão do app precisa mudar.

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const REVERSE_URL = "https://nominatim.openstreetmap.org/reverse";
// O Nominatim pede um User-Agent que identifique o aplicativo.
const USER_AGENT = "Ritmo/1.0 (app pessoal de produtividade)";

type Json = Record<string, any>;

const UF: Record<string, string> = {
  AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal",
  ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul", MG: "Minas Gerais",
  PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe", TO: "Tocantins",
};

// Código WMO do Open-Meteo → texto em português + ícone no padrão AccuWeather
// (o app escolhe o emoji por esse número e por palavras como "chuva").
const WMO: Record<number, [string, number]> = {
  0: ["Céu limpo", 1], 1: ["Predominantemente limpo", 2], 2: ["Parcialmente nublado", 4], 3: ["Nublado", 7],
  45: ["Nevoeiro", 11], 48: ["Nevoeiro com geada", 11],
  51: ["Garoa fraca", 12], 53: ["Garoa", 12], 55: ["Garoa forte", 12], 56: ["Garoa congelante", 12], 57: ["Garoa congelante", 12],
  61: ["Chuva fraca", 12], 63: ["Chuva", 18], 65: ["Chuva forte", 18], 66: ["Chuva congelante", 18], 67: ["Chuva congelante", 18],
  71: ["Neve fraca", 22], 73: ["Neve", 22], 75: ["Neve forte", 22], 77: ["Grãos de neve", 22],
  80: ["Pancadas de chuva", 12], 81: ["Pancadas de chuva", 12], 82: ["Pancadas de chuva fortes", 12],
  85: ["Pancadas de neve", 22], 86: ["Pancadas de neve", 22],
  95: ["Trovoadas", 15], 96: ["Trovoadas com granizo", 15], 99: ["Trovoadas com granizo", 15],
};
// Ícones noturnos do AccuWeather (33–35) para céu limpo/parcial à noite (o app mostra 🌙).
const NIGHT: Record<number, number> = { 1: 33, 2: 34, 4: 35 };

export function describeWeather(code: unknown, isDay = true) {
  const [text, icon] = WMO[Number(code)] || ["Condição indisponível", 7];
  return { text, icon: !isDay && NIGHT[icon] ? NIGHT[icon] : icon };
}

async function getJson(url: URL, headers: Record<string, string> = {}) {
  const response = await fetch(url, { headers });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.reason || data?.error || "Erro ao consultar a previsão do tempo.");
  return data;
}

// "Poços de Caldas, MG" → procura "Poços de Caldas" e prefere o resultado de
// Minas Gerais; sem estado, prefere cidades do Brasil.
export function pickPlace(results: Json[], query: string) {
  if (!Array.isArray(results) || !results.length) return null;
  const hint = (query.split(",")[1] || "").trim();
  const hintName = UF[hint.toUpperCase()] || hint;
  const norm = (s: unknown) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const score = (r: Json) =>
    (hintName && [r.admin1, r.admin2, r.country].some((v) => norm(v) === norm(hintName) || norm(v).includes(norm(hintName))) ? 4 : 0) +
    (r.country_code === "BR" ? 2 : 0) +
    (String(r.feature_code || "").startsWith("PPL") ? 1 : 0);
  return results.map((r, i) => ({ r, s: score(r), i })).sort((a, b) => b.s - a.s || a.i - b.i)[0].r;
}

async function findCity(city: string) {
  const url = new URL(GEOCODING_URL);
  url.searchParams.set("name", city.split(",")[0].trim());
  url.searchParams.set("count", "10");
  url.searchParams.set("language", "pt");
  url.searchParams.set("format", "json");
  const place = pickPlace((await getJson(url))?.results || [], city);
  if (!place) return null;
  return {
    latitude: Number(place.latitude),
    longitude: Number(place.longitude),
    location: { name: place.name || city, region: place.admin1 || "", country: place.country || "" },
  };
}

async function nameForCoordinates(latitude: number, longitude: number) {
  try {
    const url = new URL(REVERSE_URL);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("lat", String(latitude));
    url.searchParams.set("lon", String(longitude));
    url.searchParams.set("zoom", "10");
    url.searchParams.set("accept-language", "pt-BR");
    const data = await getJson(url, { "User-Agent": USER_AGENT });
    const a = data?.address || {};
    return {
      name: a.city || a.town || a.village || a.municipality || data?.name || "Localização atual",
      region: a.state || "",
      country: a.country || "",
    };
  } catch {
    // Sem o nome, a previsão continua valendo.
    return { name: "Localização atual", region: "", country: "" };
  }
}

export function shapeForecast(data: Json, location: Json) {
  const c = data?.current || {};
  const d = data?.daily || {};
  const current = describeWeather(c.weather_code, c.is_day !== 0);
  const days: string[] = Array.isArray(d.time) ? d.time : [];
  return {
    location,
    current: {
      text: current.text,
      icon: current.icon,
      temperature: c.temperature_2m ?? null,
      feelsLike: c.apparent_temperature ?? null,
      humidity: c.relative_humidity_2m ?? null,
      rainProbability: c.precipitation_probability ?? null,
    },
    forecast: days.map((date, i) => {
      const day = describeWeather(d.weather_code?.[i], true);
      return {
        // Meio-dia local: evita que o fuso mude o dia da semana no app.
        date: date + "T12:00:00",
        min: d.temperature_2m_min?.[i] ?? null,
        max: d.temperature_2m_max?.[i] ?? null,
        // Média do dia (usada na sugestão de perfume).
        mean: d.temperature_2m_mean?.[i] ?? null,
        text: day.text,
        icon: day.icon,
        rainProbability: d.precipitation_probability_max?.[i] ?? null,
      };
    }),
    updatedAt: new Date().toISOString(),
    source: "Open-Meteo",
  };
}

export async function getWeather(input: { city?: string; latitude?: number; longitude?: number }) {
  const latitude = Number(input.latitude);
  const longitude = Number(input.longitude);
  const hasCoordinates = input.latitude != null && input.longitude != null && Number.isFinite(latitude) && Number.isFinite(longitude);
  let place: { latitude: number; longitude: number; location: Json } | null;
  if (hasCoordinates) {
    place = { latitude, longitude, location: await nameForCoordinates(latitude, longitude) };
  } else {
    const city = String(input.city || "").trim();
    if (!city) return null;
    place = await findCity(city);
  }
  if (!place) return null;

  const url = new URL(FORECAST_URL);
  url.searchParams.set("latitude", String(place.latitude));
  url.searchParams.set("longitude", String(place.longitude));
  url.searchParams.set("current", "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,precipitation_probability");
  url.searchParams.set("daily", "weather_code,temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_probability_max");
  url.searchParams.set("timezone", "auto");
  url.searchParams.set("forecast_days", "5");
  return shapeForecast(await getJson(url), place.location);
}
