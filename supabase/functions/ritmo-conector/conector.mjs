// ===== O conector (servidor MCP) =====
// MCP é o "idioma" que o Claude usa para conversar com conectores. O
// servidor diz quais ferramentas existem (nome, descrição, parâmetros) e o
// Claude chama a que precisar, quando precisar. Cada ferramenta aqui só LÊ
// e devolve texto.
//
// Este arquivo não importa nada de fora: recebe a biblioteca do MCP (sdk), a
// chave certa e a função que carrega os dados. No Supabase, quem entrega isso
// é o index.ts; nos testes (tests/conector-mcp.test.js), dados de exemplo.
import * as R from "./resumo.mjs";

const SO_LEITURA = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const TODOS = ["tarefas", "financas", "listas", "estudos"];

function criarServidor({ McpServer, z }, carregar, agoraFn) {
  const servidor = new McpServer({ name: "ritmo", version: "1.0.0" }, {
    instructions: "Dados pessoais do app Ritmo (tarefas, hábitos, listas, estudos para concurso e finanças), sempre atualizados, só para leitura. Datas no horário de Brasília. Use resumo_geral para uma visão completa ou a ferramenta da seção quando a pergunta for específica."
  });

  // Toda resposta começa com "Atualizado em …" e traz só as seções pedidas.
  const responder = async (quais, montar) => {
    const dados = await carregar(quais);
    const agora = agoraFn();
    return { content: [{ type: "text", text: R.cabecalho(agora) + "\n\n" + montar(dados, agora) }] };
  };

  // A descrição de cada ferramenta é o que o Claude lê para decidir qual
  // chamar, então ela diz claramente o que vem em cada uma.
  servidor.registerTool("resumo_geral", {
    title: "Resumo geral do Ritmo",
    description: "Tudo de uma vez: agenda dos próximos 7 dias, hábitos, pendências, listas de compras e de coisas a resolver, estudos (ANPD) e finanças do mês atual.",
    annotations: SO_LEITURA
  }, () => responder(TODOS, (d, a) => R.todasAsSecoes(d, a)));

  servidor.registerTool("agenda", {
    title: "Agenda",
    description: "Tarefas com data e datas de concursos de hoje até N dias à frente, no formato 'dd/mm, dia da semana · hora · título · observação'.",
    inputSchema: { dias: z.number().int().min(0).max(60).optional().describe("Quantos dias à frente, contando de hoje. Padrão: 7.") },
    annotations: SO_LEITURA
  }, ({ dias }) => responder(["tarefas", "estudos"], (d, a) => R.agenda(d, a, dias == null ? 7 : dias)));

  servidor.registerTool("habitos", {
    title: "Hábitos",
    description: "Tarefas diárias (hábitos) nos últimos 7 dias: quantos dias foram feitas e se já foi feita hoje.",
    annotations: SO_LEITURA
  }, () => responder(["tarefas"], (d, a) => R.habitos(d, a)));

  servidor.registerTool("pendencias", {
    title: "Pendências",
    description: "Tarefas em aberto que não estão na agenda dos próximos 7 dias: atrasadas, sem data ou com prazo mais distante.",
    annotations: SO_LEITURA
  }, () => responder(["tarefas"], (d, a) => R.pendencias(d, a)));

  servidor.registerTool("listas", {
    title: "Listas",
    description: "Listas em aberto: Mercado, Consumo (compras da casa, roupas, presentes) e Resolver (coisas da vida, com lembretes).",
    annotations: SO_LEITURA
  }, () => responder(["listas"], (d) => R.listas(d)));

  servidor.registerTool("estudos", {
    title: "Estudos",
    description: "Preparação para o concurso da ANPD: data da prova, andamento do edital, revisões (hoje, atrasadas, próximos 7 dias), horas e questões da semana, caderno de erros e datas dos concursos acompanhados.",
    annotations: SO_LEITURA
  }, () => responder(["estudos"], (d, a) => R.estudos(d, a)));

  servidor.registerTool("financas", {
    title: "Finanças",
    description: "Finanças de um mês (padrão: o mês financeiro atual, que começa no dia em que cai a 1ª entrada): saldo de cada entrada, contas fixas e vencimentos, gastos por categoria e orçamento, dívidas, reservas, metas e os 3 meses anteriores.",
    inputSchema: { mes: z.string().regex(/^\d{4}-\d{2}$/).optional().describe("Mês no formato AAAA-MM, por exemplo 2026-11. Sem ele, o mês atual.") },
    annotations: SO_LEITURA
  }, ({ mes }) => responder(["financas"], (d, a) => R.financas(d, a, mes)));

  return servidor;
}

// Compara a chave recebida com a certa sem vazar, pelo tempo de resposta,
// quantos caracteres acertou: as duas viram um resumo de 32 bytes (SHA-256)
// e a comparação percorre sempre os 32 bytes inteiros.
async function chaveConfere(recebida, certa) {
  if (!recebida || !certa) return false;
  const resumo = async (t) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(t))));
  const [a, b] = await Promise.all([resumo(recebida), resumo(certa)]);
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) diferenca |= a[i] ^ b[i];
  return diferenca === 0;
}
// A chave pode chegar de três jeitos, conforme a opção escolhida no cadastro
// do conector: "Authorization: Bearer <chave>", "Authorization: <chave>"
// (sem prefixo) ou "x-api-key: <chave>". Se a pessoa colou junto um texto a
// mais (a linha de explicação do arquivo, aspas, espaço), vale a sequência de
// 64 letras/números que a chave tem.
function chavesDoPedido(req) {
  const auth = (req.headers.get("authorization") || "").trim();
  const xApi = (req.headers.get("x-api-key") || "").trim();
  const brutas = [auth.replace(/^Bearer\s+/i, "").trim(), auth, xApi].filter(Boolean);
  const achadas = brutas.flatMap((v) => v.match(/[0-9a-f]{64}/gi) || []);
  return [...new Set([...brutas, ...achadas])];
}
async function algumaChaveConfere(req, certa) {
  for (const k of chavesDoPedido(req)) if (await chaveConfere(k, certa)) return true;
  return false;
}

// Dados técnicos de um pedido, para o registro de diagnóstico. Nunca guarda a
// chave: só se ela veio, de que jeito e com quantos caracteres.
async function resumoDoPedido(req) {
  const auth = req.headers.get("authorization") || "";
  const xApi = req.headers.get("x-api-key") || "";
  let metodoMcp = "";
  if (req.method === "POST") {
    try {
      const corpo = await req.clone().json();
      metodoMcp = Array.isArray(corpo) ? corpo.map((m) => m && m.method).join(",") : String((corpo && corpo.method) || "");
    } catch { metodoMcp = "(corpo inválido)"; }
  }
  return {
    metodo: req.method,
    caminho: new URL(req.url).pathname,
    accept: req.headers.get("accept") || "",
    versao: req.headers.get("mcp-protocol-version") || "",
    agente: (req.headers.get("user-agent") || "").slice(0, 80),
    authorization: auth ? (/^Bearer\s/i.test(auth) ? "Bearer" : auth.split(/\s/)[0].length < 20 ? "outro prefixo" : "sem prefixo") : "",
    tamanhoAuthorization: auth.length,
    xApiKey: Boolean(xApi),
    tamanhoXApiKey: xApi.length,
    metodoMcp: metodoMcp.slice(0, 80)
  };
}

const erroJsonRpc = (status, mensagem, extras = {}) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: mensagem }, id: null }), {
    status, headers: { "Content-Type": "application/json", ...extras }
  });

// Recebe cada pedido (Request) e devolve a resposta (Response). Sem sessão:
// cada pedido monta um servidor novo, responde e some (é o jeito indicado
// para funções que "dormem" entre um uso e outro).
// registrar(info): opcional; recebe o resumo técnico de cada pedido (vai para o log).
function criarHandler({ sdk, chave, carregar, agora = () => R.relogioSP(), registrar = /** @type {null | ((info: Record<string, unknown>) => Promise<unknown>)} */ (null) }) {
  const anotar = async (req, status, extra = {}) => {
    if (!registrar) return;
    try { await registrar({ ...(await resumoDoPedido(req)), status, ...extra }); } catch {}
  };
  return async (req) => {
    const chaveOk = await algumaChaveConfere(req, chave());
    if (!chaveOk) {
      // Sem "WWW-Authenticate": este conector não usa login do tipo OAuth, e
      // esse cabeçalho faz alguns clientes irem procurar uma tela de login.
      await anotar(req, 401);
      return erroJsonRpc(401, "Não autorizado: confira a chave do conector.");
    }
    if (req.method !== "POST") { await anotar(req, 405); return erroJsonRpc(405, "Use POST.", { Allow: "POST" }); }

    const servidor = criarServidor(sdk, carregar, agora);
    const transporte = new sdk.WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      await servidor.connect(transporte);
      const resposta = await transporte.handleRequest(req.clone());
      await anotar(req, resposta.status);
      return resposta;
    } catch (erro) {
      // Só a mensagem do erro vai para o log, nunca os dados.
      console.error("Conector: falha ao responder:", erro && erro.message);
      await anotar(req, 500, { erro: String((erro && erro.message) || erro).slice(0, 200) });
      return erroJsonRpc(500, "Erro interno.");
    } finally {
      servidor.close().catch(() => {});
    }
  };
}

export { criarHandler, chaveConfere };
