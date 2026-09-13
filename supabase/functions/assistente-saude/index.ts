// Assistente de Saúde do Ritmo — proxy seguro para o Google Gemini.
//
// A chave do Gemini fica SOMENTE aqui (variável de ambiente GEMINI_API_KEY),
// nunca exposta ao navegador. Esta função valida a origem da chamada com um
// segredo compartilhado (x-app-secret) antes de repassar ao Gemini.
//
// Invocação (do app):
//   POST {supabase_url}/functions/v1/assistente-saude
//   headers: { Authorization: "Bearer {anon}", "x-app-secret": "..." }
//   body:    {
//              messages: [{role, content}],
//              context:  { peso, comida, macros },
//              image:    { mimeType, data }  // opcional (foto de alimento)
//              mode:     "photo" | "photo_detailed" | "exercise" | undefined
//            }
//
// Quando `image` for enviado, o Gemini analisa a foto, calcula calorias/macros
// e devolve JSON { reply, food: { name, kcal, protein, carbs, fat } }.

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") || "";
const APP_SECRET = Deno.env.get("APP_SECRET") || "";
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-2.0-flash";

const SYSTEM_PROMPT = `Você é o assistente de saúde e nutrição do app "Ritmo". Você ajuda o usuário a acompanhar peso, calorias, macronutrientes e a montar refeições saudáveis e realistas.

- Responda em português do Brasil, de forma curta, prática e amigável.
- Use os dados de contexto (peso atual, refeições do dia, calorias, macros) quando forem fornecidos.
- Quando sugerir refeições, considere quantas calorias ainda restam para a meta diária.
- Dê sugestões alcançáveis. Seja honesto quando dados estiverem faltando.
- Não invente medições de peso/calorias que não estejam no contexto; se faltar, diga que pode ajudar a estimar.
- Formate sua resposta com o texto, e pode usar listas. Não use tabelas extensas.`;

const PHOTO_PROMPT = `O usuário enviou uma FOTO de uma refeição/alimento.
- Identifique o que tem na foto e estime as calorias e macronutrientes (proteína, carboidratos, gordura) de forma realista.
- Responda com UM objeto JSON válido, exatamente neste formato, SEM texto extra e SEM aspas de código (markdown):
{"reply": "sua mensagem amigável em português descrevendo o alimento e as calorias", "food": {"name": "nome do alimento", "kcal": numero, "protein": numero, "carbs": numero, "fat": numero}}
- Se não for possível identificar um alimento, use {"reply": "mensagem pedindo outra foto", "food": null}`;

const FOOD_TEXT_PROMPT = `O usuário digitou uma DESCRIÇÃO DE TEXTO de uma refeição/alimento (ex.: "2 ovos e uma fatia de pão").
- Interprete o texto e estime as calorias e macronutrientes (proteína, carboidratos, gordura) de forma realista, como se fosse uma porção comum.
- Responda com UM objeto JSON válido, exatamente neste formato, SEM texto extra e SEM aspas de código (markdown):
{"reply": "uma confirmação curta em português", "food": {"name": "nome curto do alimento", "kcal": numero, "protein": numero, "carbs": numero, "fat": numero}}
- Se o texto não descrever nada plausível como comida, use {"reply": "mensagem educada de que não entendeu", "food": null}`;

const DETAILED_PHOTO_PROMPT = `O usuário enviou uma FOTO de uma refeição.
- Identifique os alimentos visíveis e estime as porções.
- Estime calorias, proteínas, carboidratos e gorduras.
- Responda com UM objeto JSON válido, sem markdown, exatamente neste formato:
{"reply":"mensagem curta em português","meal":{"name":"nome da refeição","kcal":500,"protein":30,"carbs":55,"fat":18,"items":[{"name":"Arroz","kcal":200,"quantity":"150 g"}],"tip":"dica curta"}}
- Use somente números inteiros. Os valores são estimativas.
- Se a imagem não mostrar comida com clareza, use meal: null.`;

const EXERCISE_PROMPT = `O usuário descreveu uma atividade física.
- Estime as calorias gastas para um adulto médio de aproximadamente 70 kg.
- Responda com UM objeto JSON válido, sem markdown, exatamente neste formato:
{"reply":"confirmação curta","exercise":{"name":"Corrida","minutes":30,"kcal":250}}
- Use números inteiros e trate o resultado como estimativa.`;

interface ChatMsg {
  role: "system" | "user" | "assistant" | "model";
  content: string;
}

function toGeminiRole(role: string): string {
  if (role === "assistant") return "model";
  return "user";
}

// Tenta extrair o primeiro JSON válido de uma resposta do modelo (ignora markdown).
function extractJson(text: string): any {
  if (!text) return null;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      // tenta com quebras de aspas internas removidas
    }
  }
  return null;
}

Deno.serve(async (req) => {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-app-secret",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Método não permitido" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const appSecret = req.headers.get("x-app-secret") || "";
  if (!APP_SECRET || appSecret !== APP_SECRET) {
    return new Response(JSON.stringify({ error: "Acesso negado" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  if (!GEMINI_API_KEY) {
    return new Response(
      JSON.stringify({ error: "GEMINI_API_KEY não configurada no servidor." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  let body: { messages?: ChatMsg[]; context?: any; image?: { mimeType?: string; data?: string }; mode?: string };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "JSON inválido" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const image = body.image;
  const isDetailedPhoto = body.mode === "photo_detailed";
  const isExercise = body.mode === "exercise";
  const isPhoto = body.mode === "photo" || isDetailedPhoto || Boolean(image && image.data);
  const isFoodText = body.mode === "food_text";

  const history = (Array.isArray(body.messages) ? body.messages : []).slice(-12);
  const lastUser = [...history].reverse().find((m) => m.role === "user")?.content || "Olá";
  const contents = history
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({ role: toGeminiRole(m.role), parts: [{ text: m.content }] }));
  if (contents.length && contents[contents.length - 1].role === "model") {
    contents.push({ role: "user", parts: [{ text: lastUser }] });
  }

  // Se houver foto, anexa inlineData ao último turno do usuário.
  if (isPhoto && contents.length && image && image.data) {
    const lastIdx = contents.length - 1;
    contents[lastIdx].parts.push({
      inlineData: {
        mimeType: image.mimeType || "image/jpeg",
        data: image.data,
      },
    });
  }

  const wantsJson = isPhoto || isFoodText || isExercise;
  const contextText = "Contexto do usuário:\n" + JSON.stringify(body.context || {});
  const systemText = (isDetailedPhoto ? DETAILED_PHOTO_PROMPT : (isExercise ? EXERCISE_PROMPT : (isPhoto ? PHOTO_PROMPT : (isFoodText ? FOOD_TEXT_PROMPT : SYSTEM_PROMPT)))) + "\n\n" + contextText;
  const maxTokens = wantsJson ? 900 : 900;

  try {
    const resp = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/" +
        GEMINI_MODEL + ":generateContent?key=" + GEMINI_API_KEY,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemText }] },
          contents,
          generationConfig: { maxOutputTokens: maxTokens, temperature: 0.7 },
        }),
      }
    );

    const data = await resp.json();

    if (!resp.ok) {
      console.error("Gemini error:", resp.status, JSON.stringify(data));
      const msg = data?.error?.message || "";
      return new Response(JSON.stringify({ error: "Erro ao contatar o Gemini.", detail: msg }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p: any) => p.text || "").join("").trim();

    if (isDetailedPhoto) {
      const parsed = extractJson(text);
      return new Response(JSON.stringify({
        reply: (parsed && parsed.reply) || "Analisei sua refeição.",
        meal: parsed && parsed.meal ? parsed.meal : null,
      }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (isExercise) {
      const parsed = extractJson(text);
      return new Response(JSON.stringify({
        reply: (parsed && parsed.reply) || "Atividade estimada.",
        exercise: parsed && parsed.exercise ? parsed.exercise : null,
      }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (isPhoto || isFoodText) {
      const parsed = extractJson(text);
      const food = parsed && parsed.food ? parsed.food : null;
      const reply = (parsed && parsed.reply) || "Analisei sua refeição! Se quiser, me mande outra para eu calcular mais.";
      return new Response(JSON.stringify({ reply, food }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ reply: text }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("assistente-saude error:", err);
    return new Response(JSON.stringify({ error: "Erro interno." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
