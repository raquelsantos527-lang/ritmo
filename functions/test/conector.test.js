// Teste de ponta a ponta do conector: sobe um servidor HTTP local com o mesmo
// código da Cloud Function e conversa com ele usando o cliente MCP oficial,
// do mesmo jeito que o Claude faz.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");
const { AGORA, SENSIVEIS, dadosDeExemplo } = require("./exemplo");
const { criarHandler } = require("../conector");

const CHAVE = "chave-de-teste-bem-comprida";

// Imita o pedido/resposta que o Firebase entrega (Express): corpo já lido
// como JSON e res.status().json()/res.set().
function subirServidor(lidos) {
  const handler = criarHandler({
    chave: () => CHAVE,
    carregar: async (quais) => { lidos.push(...quais); const d = dadosDeExemplo(); return Object.fromEntries(quais.map((q) => [q, d[q]])); },
    agora: () => AGORA
  });
  const servidor = http.createServer((req, res) => {
    let corpo = "";
    req.on("data", (c) => (corpo += c));
    req.on("end", () => {
      req.body = corpo ? JSON.parse(corpo) : undefined;
      res.status = (s) => { res.statusCode = s; return res; };
      res.set = (k, v) => { res.setHeader(k, v); return res; };
      res.json = (o) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); };
      handler(req, res);
    });
  });
  return new Promise((ok) => servidor.listen(0, "127.0.0.1", () => ok(servidor)));
}

async function conectar(url, headers) {
  const cliente = new Client({ name: "teste", version: "1.0.0" });
  await cliente.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }));
  return cliente;
}

test("conector: lista as ferramentas e responde com a chave certa", async () => {
  const lidos = [];
  const servidor = await subirServidor(lidos);
  const url = `http://127.0.0.1:${servidor.address().port}/`;
  try {
    const cliente = await conectar(url, { Authorization: "Bearer " + CHAVE });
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
    assert.ok(!lidos.includes("senhas") && !lidos.includes("7"));
  } finally {
    servidor.close();
  }
});

test("conector: também aceita a chave no cabeçalho x-api-key", async () => {
  const servidor = await subirServidor([]);
  try {
    const cliente = await conectar(`http://127.0.0.1:${servidor.address().port}/`, { "x-api-key": CHAVE });
    assert.equal((await cliente.listTools()).tools.length, 7);
    await cliente.close();
  } finally {
    servidor.close();
  }
});

test("conector: sem chave ou com chave errada, 401 e nada é lido", async () => {
  const lidos = [];
  const servidor = await subirServidor(lidos);
  const url = `http://127.0.0.1:${servidor.address().port}/`;
  const pedido = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "resumo_geral", arguments: {} } };
  try {
    for (const headers of [{}, { Authorization: "Bearer errada" }, { "x-api-key": CHAVE + "x" }]) {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify(pedido) });
      assert.equal(r.status, 401);
      const corpo = await r.text();
      assert.ok(!corpo.includes("Ritmo · Resumo"));
    }
    assert.deepEqual(lidos, []);
    // GET (sem POST) com a chave certa: 405.
    const g = await fetch(url, { headers: { Authorization: "Bearer " + CHAVE } });
    assert.equal(g.status, 405);
  } finally {
    servidor.close();
  }
});
