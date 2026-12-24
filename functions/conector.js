// ===== O conector (servidor MCP) =====
// MCP é o "idioma" que o Claude usa para conversar com conectores. O
// servidor diz quais ferramentas existem (nome, descrição, parâmetros) e o
// Claude chama a que precisar, quando precisar. Cada ferramenta aqui só LÊ
// e devolve texto.
//
// Este arquivo não sabe nada de Firebase: recebe de fora a chave certa e a
// função que carrega os dados. Assim os testes rodam com dados de exemplo.
const crypto = require("node:crypto");
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { z } = require("zod");
const R = require("./resumo");

// Ferramentas: nome → [descrição para o Claude, documentos que precisa ler, como monta o texto].
// A descrição é o que o Claude lê para decidir qual chamar, então ela diz
// claramente o que vem em cada uma.
const SO_LEITURA = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

function criarServidor(carregar, agoraFn) {
  const servidor = new McpServer({ name: "ritmo", version: "1.0.0" }, {
    instructions: "Dados pessoais do app Ritmo (tarefas, hábitos, listas, estudos para concurso e finanças), sempre atualizados, só para leitura. Datas no horário de Brasília. Use resumo_geral para uma visão completa ou a ferramenta da seção quando a pergunta for específica."
  });

  const responder = async (quais, montar) => {
    const dados = await carregar(quais);
    const agora = agoraFn();
    return { content: [{ type: "text", text: R.cabecalho(agora) + "\n\n" + montar(dados, agora) }] };
  };

  servidor.registerTool("resumo_geral", {
    title: "Resumo geral do Ritmo",
    description: "Tudo de uma vez: agenda dos próximos 7 dias, hábitos, pendências, listas de compras e de coisas a resolver, estudos (ANPD) e finanças do mês atual.",
    annotations: SO_LEITURA
  }, () => responder(["tarefas", "financas", "listas", "estudos"], (d, a) => R.todasAsSecoes(d, a)));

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
// quantos caracteres acertou (timingSafeEqual leva sempre o mesmo tempo).
function chaveConfere(recebida, certa) {
  if (!recebida || !certa) return false;
  const a = crypto.createHash("sha256").update(String(recebida)).digest();
  const b = crypto.createHash("sha256").update(String(certa)).digest();
  return crypto.timingSafeEqual(a, b);
}
function chaveDoPedido(req) {
  const auth = String(req.headers["authorization"] || "");
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim();
  return String(req.headers["x-api-key"] || "").trim();
}

function erroJsonRpc(res, status, mensagem) {
  res.status(status).json({ jsonrpc: "2.0", error: { code: -32000, message: mensagem }, id: null });
}

// Recebe cada pedido HTTP. Sem sessão: cada pedido monta um servidor novo,
// responde e some (é o jeito indicado para Cloud Functions, que podem rodar
// em várias máquinas e "dormir" entre um uso e outro).
function criarHandler({ chave, carregar, agora = () => new Date() }) {
  return async (req, res) => {
    if (!chaveConfere(chaveDoPedido(req), chave())) {
      res.set("WWW-Authenticate", "Bearer");
      return erroJsonRpc(res, 401, "Não autorizado.");
    }
    if (req.method !== "POST") return erroJsonRpc(res, 405, "Use POST.");

    const servidor = criarServidor(carregar, agora);
    const transporte = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { transporte.close(); servidor.close(); });
    try {
      await servidor.connect(transporte);
      await transporte.handleRequest(req, res, req.body);
    } catch (erro) {
      // Só a mensagem do erro vai para o log, nunca os dados.
      console.error("Conector: falha ao responder:", erro && erro.message);
      if (!res.headersSent) erroJsonRpc(res, 500, "Erro interno.");
    }
  };
}

module.exports = { criarHandler, criarServidor, chaveConfere };
