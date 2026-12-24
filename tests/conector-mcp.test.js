// Conector do Claude, de ponta a ponta: o cliente MCP oficial (o mesmo tipo
// de cliente que o Claude usa) conversa com o handler da função do Supabase,
// com dados de exemplo no lugar do Firestore.
const test = require("node:test");
const assert = require("node:assert/strict");
const { AGORA, SENSIVEIS, dadosDeExemplo } = require("./conector-exemplo");

const CHAVE = "chave-de-teste-bem-comprida";
const URL_FALSA = "https://conector.exemplo/functions/v1/ritmo-conector";
let criarHandler, Client, StreamableHTTPClientTransport, sdk;

test.before(async () => {
  ({ criarHandler } = await import("../supabase/functions/ritmo-conector/conector.mjs"));
  ({ Client } = await import("@modelcontextprotocol/sdk/client/index.js"));
  ({ StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js"));
  const { McpServer } = await import("@modelcontextprotocol/sdk/server/mcp.js");
  const { WebStandardStreamableHTTPServerTransport } = await import("@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js");
  const { z } = await import("zod");
  sdk = { McpServer, WebStandardStreamableHTTPServerTransport, z };
});

// O handler recebe um Request e devolve um Response, como no Supabase.
function montar(lidos = []) {
  return criarHandler({
    sdk,
    chave: () => CHAVE,
    carregar: async (quais) => { lidos.push(...quais); const d = dadosDeExemplo(); return Object.fromEntries(quais.map((q) => [q, d[q]])); },
    agora: () => AGORA
  });
}
async function conectar(handler, headers) {
  const cliente = new Client({ name: "teste", version: "1.0.0" });
  // Em vez de ir à internet, o cliente entrega o pedido direto ao handler.
  const fetchLocal = (url, init) => handler(new Request(url, init));
  await cliente.connect(new StreamableHTTPClientTransport(new URL(URL_FALSA), { requestInit: { headers }, fetch: fetchLocal }));
  return cliente;
}

test("conector: lista as ferramentas e responde com a chave certa", async () => {
  const lidos = [];
  const cliente = await conectar(montar(lidos), { Authorization: "Bearer " + CHAVE });
  const { tools } = await cliente.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["agenda", "estudos", "financas", "habitos", "listas", "pendencias", "resumo_geral"]);
  tools.forEach((t) => assert.equal(t.annotations.readOnlyHint, true, t.name + " precisa ser só leitura"));

  const agenda = await cliente.callTool({ name: "agenda", arguments: { dias: 2 } });
  const texto = agenda.content[0].text;
  assert.match(texto, /^# Ritmo · Resumo\nAtualizado em 24\/12\/2026 14:00/);
  assert.match(texto, /## Agenda \(hoje até 26\/12\)/);
  assert.ok(!texto.includes("Concurso"), "28/12 está fora de 2 dias");

  const geral = await cliente.callTool({ name: "resumo_geral", arguments: {} });
  const tudo = geral.content[0].text;
  ["## Agenda", "## Hábitos", "## Pendências", "## Listas", "## Estudos", "## Finanças"].forEach((s) => assert.ok(tudo.includes(s), "faltou " + s));
  SENSIVEIS.forEach((s) => assert.ok(!tudo.includes(s), "vazou: " + s));

  const nov = await cliente.callTool({ name: "financas", arguments: { mes: "2026-11" } });
  assert.match(nov.content[0].text, /\*\*Novembro de 2026\*\*/);

  // Mês em formato errado: o próprio MCP recusa antes de ler o banco.
  const ruim = await cliente.callTool({ name: "financas", arguments: { mes: "novembro" } });
  assert.equal(ruim.isError, true);

  await cliente.close();
  assert.deepEqual([...new Set(lidos)].sort(), ["estudos", "financas", "listas", "tarefas"]);
});

test("conector: também aceita a chave no cabeçalho x-api-key", async () => {
  const cliente = await conectar(montar(), { "x-api-key": CHAVE });
  assert.equal((await cliente.listTools()).tools.length, 7);
  await cliente.close();
});

test("conector: sem chave ou com chave errada, 401 e nada é lido", async () => {
  const lidos = [];
  const handler = montar(lidos);
  const pedido = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "resumo_geral", arguments: {} } };
  for (const headers of [{}, { Authorization: "Bearer errada" }, { "x-api-key": CHAVE + "x" }, { Authorization: "Bearer " }]) {
    const r = await handler(new Request(URL_FALSA, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
      body: JSON.stringify(pedido)
    }));
    assert.equal(r.status, 401);
    assert.ok(!(await r.text()).includes("Ritmo · Resumo"));
  }
  assert.deepEqual(lidos, []);
  // GET com a chave certa: 405 (o conector só fala por POST).
  const g = await handler(new Request(URL_FALSA, { headers: { Authorization: "Bearer " + CHAVE } }));
  assert.equal(g.status, 405);
});

test("conector: aceita a chave sem prefixo ou colada com texto a mais", async () => {
  const CHAVE64 = "ab".repeat(32);
  const handler = criarHandler({ sdk, chave: () => CHAVE64, carregar: async () => ({}), agora: () => AGORA });
  const pedir = (headers) => handler(new Request(URL_FALSA, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
  }));
  assert.equal((await pedir({ Authorization: CHAVE64 })).status, 200, "Authorization sem Bearer");
  assert.equal((await pedir({ Authorization: "Bearer Chave do conector do Ritmo (cole em claude.ai): " + CHAVE64 })).status, 200, "texto do arquivo junto");
  assert.equal((await pedir({ "x-api-key": ` "${CHAVE64}" ` })).status, 200, "aspas e espaços");
  assert.equal((await pedir({ Authorization: "Bearer " + "cd".repeat(32) })).status, 401, "outra chave de 64 continua recusada");
  const r = await pedir({});
  assert.equal(r.status, 401);
  assert.equal(r.headers.get("WWW-Authenticate"), null, "sem convite para login OAuth");
});

test("conector: o registro técnico nunca guarda a chave nem os dados", async () => {
  const anotados = [];
  const handler = criarHandler({ sdk, chave: () => CHAVE, carregar: async (q) => ({ listas: dadosDeExemplo().listas }), agora: () => AGORA, registrar: async (i) => anotados.push(i) });
  const pedir = (headers, corpo) => handler(new Request(URL_FALSA, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(corpo)
  }));
  await pedir({ Authorization: "Bearer " + CHAVE }, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "listas", arguments: {} } });
  await pedir({ Authorization: "Bearer errada" }, { jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.equal(anotados.length, 2);
  assert.deepEqual(anotados.map((a) => [a.status, a.metodoMcp, a.authorization]), [[200, "tools/call", "Bearer"], [401, "tools/list", "Bearer"]]);
  const texto = JSON.stringify(anotados);
  assert.ok(!texto.includes(CHAVE) && !texto.includes("errada"), "a chave não pode ir para o registro");
  assert.ok(!texto.includes("café"), "os dados não podem ir para o registro");
});

test("conector: chave vazia no servidor recusa todo mundo", async () => {
  const handler = criarHandler({ sdk, chave: () => "", carregar: async () => ({}), agora: () => AGORA });
  const r = await handler(new Request(URL_FALSA, { method: "POST", headers: { Authorization: "Bearer " } }));
  assert.equal(r.status, 401);
});
