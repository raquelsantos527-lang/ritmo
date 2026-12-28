// Conector do Claude: leitura do Firestore pela API. Um "Google de mentira"
// (fetch falso) confere a assinatura da conta de serviço e devolve
// documentos no formato da API, para provar que:
//   - o pedido de token vai assinado com a chave da conta de serviço;
//   - só os documentos 1, 2, 11 e 12 são pedidos (nunca o 7, Senhas);
//   - o banco usado é o "default";
//   - os valores tipados da API viram objetos comuns.
const test = require("node:test");
const assert = require("node:assert/strict");

let criarLeitor, valorComum;
let conta, chavePublica;

test.before(async () => {
  ({ criarLeitor, valorComum } = await import("../supabase/functions/ritmo-conector/firestore.mjs"));
  const par = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]
  );
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey("pkcs8", par.privateKey)).toString("base64");
  conta = {
    type: "service_account", project_id: "ritmo-fb9fe", private_key_id: "abc",
    private_key: "-----BEGIN PRIVATE KEY-----\n" + pkcs8.match(/.{1,64}/g).join("\n") + "\n-----END PRIVATE KEY-----\n",
    client_email: "ritmo-conector-leitor@ritmo-fb9fe.iam.gserviceaccount.com"
  };
  chavePublica = par.publicKey;
});

const b64url = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

function googleDeMentira(registro) {
  return async (url, init) => {
    registro.push({ url, init });
    if (url === "https://oauth2.googleapis.com/token") {
      const jwt = new URLSearchParams(init.body).get("assertion");
      const [h, c, s] = jwt.split(".");
      const valida = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", chavePublica, b64url(s), new TextEncoder().encode(h + "." + c));
      if (!valida) return new Response("assinatura inválida", { status: 400 });
      registro.jwt = JSON.parse(b64url(c).toString());
      return Response.json({ access_token: "token-de-teste", expires_in: 3600 });
    }
    assert.equal(init.headers.Authorization, "Bearer token-de-teste");
    const { documents } = JSON.parse(init.body);
    return Response.json(documents.map((name) => name.endsWith("/ritmo_state/1")
      ? { found: { name, fields: { data: { mapValue: { fields: {
          tasks: { arrayValue: { values: [{ mapValue: { fields: {
            title: { stringValue: "Faxina" }, done: { booleanValue: false }, order: { integerValue: "3" }, completedAt: { nullValue: null }
          } } }] } },
          preferences: { mapValue: { fields: { morningSummary: { stringValue: "07:00" } } } }
        } } } } } }
      : { missing: name }));
  };
}

test("valores tipados da API viram valores comuns", () => {
  assert.deepEqual(valorComum({ mapValue: { fields: { a: { integerValue: "2" }, b: { doubleValue: 1.5 }, c: { arrayValue: {} }, d: { booleanValue: true } } } }), { a: 2, b: 1.5, c: [], d: true });
});

test("lê só os documentos pedidos, no banco default, com token assinado", async () => {
  const registro = [];
  const leitor = criarLeitor({ contaDeServico: conta, uid: "uid-teste", fetch: googleDeMentira(registro), agora: () => Date.UTC(2026, 11, 24, 17) });
  const dados = await leitor.carregar();

  assert.equal(registro.jwt.iss, conta.client_email);
  assert.equal(registro.jwt.scope, "https://www.googleapis.com/auth/datastore");
  const leitura = registro.find((r) => r.url.includes("firestore.googleapis.com"));
  assert.equal(leitura.url, "https://firestore.googleapis.com/v1/projects/ritmo-fb9fe/databases/default/documents:batchGet");
  const pedidos = JSON.parse(leitura.init.body).documents.map((d) => d.split("/").pop()).sort();
  assert.deepEqual(pedidos, ["1", "11", "12", "2"]);
  assert.ok(!pedidos.includes("7"));
  assert.ok(JSON.parse(leitura.init.body).documents.every((d) => d.includes("/users/uid-teste/ritmo_state/")));

  assert.deepEqual(dados.tarefas, { tasks: [{ title: "Faxina", done: false, order: 3, completedAt: null }], preferences: { morningSummary: "07:00" } });
  assert.deepEqual(dados.financas, {}); // documento que não existe vira objeto vazio

  // Segunda leitura reaproveita o token (só 1 pedido de token no total).
  await leitor.carregar(["tarefas"]);
  assert.equal(registro.filter((r) => r.url.includes("oauth2")).length, 1);
});

test("sem conta de serviço ou sem uid, avisa em vez de ler", async () => {
  await assert.rejects(criarLeitor({ contaDeServico: null, uid: "x" }).carregar(), /Conta de serviço não configurada/);
  await assert.rejects(criarLeitor({ contaDeServico: conta, uid: "" }).carregar(), /RITMO_UID não configurado/);
});
