// Analisador de Edital do Ritmo — proxy seguro para a API da Groq (grátis).
//
// A chave fica SOMENTE aqui (variável de ambiente GROQ_API_KEY), nunca
// exposta ao navegador. Valida a origem da chamada com um segredo
// compartilhado (x-app-secret) antes de repassar à Groq.
//
// Lê o edital (texto colado, arquivo .txt e/ou imagem(ns) anexada(s)) e
// devolve uma lista de TÓPICOS de estudo já priorizados, um por linha do
// conteúdo programático, prontos para virar tarefas no app.
//
// Invocação (do app):
//   POST {supabase_url}/functions/v1/assistente-estudos
//   headers: { "x-app-secret": "..." }
//   body:    {
//              prompt?: "texto colado do edital (pode incluir concurso/banca informados)",
//              files?: [{ mimeType: "image/...", data: "base64" }]
//            }
//
// Responde com:
//   { banca, examName, summary, topics: [{ subject, title, priority, reason }] }

const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY") || "";
const GROQ_MODEL = Deno.env.get("GROQ_MODEL") || "qwen/qwen3.6-27b";
const APP_SECRET = Deno.env.get("APP_SECRET") || "";

const EDITAL_PROMPT = `Você é um analista especialista em concursos públicos e exames brasileiros, ajudando um candidato a transformar o edital em um plano de estudo pronto para uso.

O usuário pode informar o nome do concurso/cargo e a banca organizadora diretamente (confie nessa informação se ela vier explícita), além de colar trechos do edital e/ou anexar imagem(ns) do conteúdo programático — leia todo o material fornecido.

Faça:
1. Identifique a banca organizadora e o nome do cargo/exame (use o que o usuário informou explicitamente, se houver; senão, tente identificar pelo texto).
2. Para cada matéria/disciplina do conteúdo programático, quebre o conteúdo em TÓPICOS DE ESTUDO específicos e pequenos o suficiente para virar uma tarefa de estudo (ex.: "Princípios da Administração Pública", não a matéria inteira "Direito Administrativo").
3. Para cada tópico, avalie a prioridade de estudo ("alta", "media" ou "baixa"):
   - Se o edital indicar EXPLICITAMENTE quantidade de questões ou peso por matéria, priorize os tópicos das matérias com mais peso.
   - Caso contrário, use seu conhecimento sobre quais tópicos costumam ser mais cobrados por essa banca (ou por esse tipo de exame) dentro de cada matéria — se apenas o nome do concurso/banca foi informado, sem conteúdo programático detalhado, baseie-se no que costuma cair nesse tipo de concurso.
   - Dê uma frase curta em "reason" explicando por que o tópico é importante ou com que frequência costuma cair.
4. Gere entre 4 e 12 tópicos por matéria, dependendo da abrangência do conteúdo programático.
5. Ordene a lista de tópicos da maior para a menor prioridade.

Responda SOMENTE com um objeto JSON válido, no formato exato:
{"banca": "string ou null", "examName": "string ou null", "summary": "1-2 frases sobre o exame e a estratégia geral de estudo", "topics": [{"subject": "nome da matéria", "title": "nome curto do tópico", "priority": "alta|media|baixa", "reason": "string"}]}`;

type FileInput = { mimeType?: string; data?: string };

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

  if (!GROQ_API_KEY) {
    return new Response(
      JSON.stringify({ error: "GROQ_API_KEY não configurada no servidor." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  let body: { prompt?: string; files?: FileInput[] };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "JSON inválido" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const prompt = String(body.prompt || "").trim().slice(0, 24000);
  const files = (Array.isArray(body.files) ? body.files : []).filter((f) => f && f.data).slice(0, 5);

  if (!prompt && !files.length) {
    return new Response(JSON.stringify({ error: "Informe o concurso/banca, cole o edital ou anexe um arquivo." }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const contentParts: any[] = [{ type: "text", text: prompt || "Analise a(s) imagem(ns) do edital anexada(s)." }];
  files.forEach((f) => {
    contentParts.push({ type: "image_url", image_url: { url: "data:" + (f.mimeType || "image/jpeg") + ";base64," + f.data } });
  });

  try {
    const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + GROQ_API_KEY,
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.5,
        max_tokens: 6000,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: EDITAL_PROMPT },
          { role: "user", content: files.length ? contentParts : prompt },
        ],
      }),
    });

    const data = await resp.json();

    if (!resp.ok) {
      console.error("Groq error:", resp.status, JSON.stringify(data));
      const msg = data?.error?.message || "";
      return new Response(JSON.stringify({ error: "Erro ao contatar a IA.", detail: msg }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const text = String(data?.choices?.[0]?.message?.content || "").trim();

    let parsed: any = null;
    try {
      const start = text.indexOf("{");
      const end = text.lastIndexOf("}");
      if (start >= 0 && end > start) parsed = JSON.parse(text.slice(start, end + 1));
    } catch {
      parsed = null;
    }

    if (!parsed || !Array.isArray(parsed.topics)) {
      return new Response(
        JSON.stringify({ error: "Não consegui interpretar o edital. Tente informar o concurso/banca ou colar um trecho do conteúdo programático." }),
        { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const topics = parsed.topics
      .filter((t: any) => t && t.title && t.subject)
      .map((t: any) => ({
        subject: String(t.subject).slice(0, 80),
        title: String(t.title).slice(0, 120),
        priority: ["alta", "media", "baixa"].includes(t.priority) ? t.priority : "media",
        reason: String(t.reason || "").slice(0, 200),
      }))
      .slice(0, 150);

    return new Response(
      JSON.stringify({
        banca: parsed.banca ? String(parsed.banca).slice(0, 80) : null,
        examName: parsed.examName ? String(parsed.examName).slice(0, 120) : null,
        summary: String(parsed.summary || "").slice(0, 400),
        topics,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("assistente-estudos error:", err);
    return new Response(JSON.stringify({ error: "Erro interno." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
