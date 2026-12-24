// ===== Leitura do Firestore pela API (só leitura) =====
// O conector roda no Supabase, fora do Google, então entra no Firestore com
// uma "conta de serviço": um usuário-robô do Google Cloud com o papel
// "Cloud Datastore Viewer". Esse papel só permite LER; se um dia este código
// tentasse gravar algo, o próprio Google recusaria.
//
// Como funciona o acesso:
//   1. a conta de serviço tem uma chave privada (o arquivo .json baixado);
//   2. com ela assinamos um pedido (JWT) dizendo "sou essa conta, quero ler
//      o Firestore" e trocamos no Google por um token que vale 1 hora;
//   3. com o token, pedimos os documentos pela API REST do Firestore.
//
// O app grava cada módulo em users/{uid}/ritmo_state/{número}, com o conteúdo
// no campo "data". Só os quatro números abaixo são pedidos: o 7 (Senhas) não
// está na lista e nunca é lido.
export const DOCUMENTOS = {
  tarefas: "1",  // tarefas, bandejas, preferências
  financas: "2", // meses, dívidas, guardar, metas, contas cadastradas
  listas: "11",  // Mercado, Consumo, Resolver
  estudos: "12"  // edital, sessões, revisões, erros, concursos
};

// O banco do Ritmo se chama "default" (sem parênteses), não o "(default)"
// padrão do Firebase. Ver src/app/01-base.js: initializeFirestore(app, …, "default").
const BANCO = "default";
const ESCOPO = "https://www.googleapis.com/auth/datastore";
const URL_TOKEN = "https://oauth2.googleapis.com/token";

// ---------- Assinatura (JWT RS256) com o crypto padrão da web ----------
const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const textoBase64url = (texto) => base64url(new TextEncoder().encode(texto));

async function importarChavePrivada(pem) {
  const corpo = String(pem).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(corpo), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
}

async function assinarJwt(conta, agoraSeg) {
  const cabecalho = textoBase64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: conta.private_key_id }));
  const corpo = textoBase64url(JSON.stringify({ iss: conta.client_email, scope: ESCOPO, aud: URL_TOKEN, iat: agoraSeg, exp: agoraSeg + 3600 }));
  const chave = await importarChavePrivada(conta.private_key);
  const assinatura = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", chave, new TextEncoder().encode(cabecalho + "." + corpo));
  return cabecalho + "." + corpo + "." + base64url(new Uint8Array(assinatura));
}

// ---------- Valores do Firestore → JavaScript comum ----------
// A API devolve cada valor com o tipo junto: { stringValue: "café" },
// { integerValue: "2" }, { mapValue: { fields: {…} } }…
export function valorComum(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(valorComum);
  if ("mapValue" in v) return camposComuns(v.mapValue.fields);
  return null; // bytes, referência, geoponto: o Ritmo não usa
}
function camposComuns(campos) {
  const obj = {};
  for (const [k, v] of Object.entries(campos || {})) obj[k] = valorComum(v);
  return obj;
}

// contaDeServico: o conteúdo do arquivo .json da conta de serviço (objeto).
export function criarLeitor({ contaDeServico, uid, fetch: buscar = fetch, agora = () => Date.now() }) {
  let token = null;
  let validoAte = 0;

  async function obterToken() {
    if (token && agora() < validoAte - 60_000) return token; // reaproveita enquanto vale
    const agoraSeg = Math.floor(agora() / 1000);
    const resposta = await buscar(URL_TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: await assinarJwt(contaDeServico, agoraSeg) })
    });
    if (!resposta.ok) throw new Error(`Google recusou a conta de serviço (HTTP ${resposta.status}).`);
    const corpo = await resposta.json();
    token = corpo.access_token;
    validoAte = agora() + (Number(corpo.expires_in) || 3600) * 1000;
    return token;
  }

  // Lê os módulos pedidos ("tarefas", "financas"…) num único pedido (batchGet).
  async function carregar(quais = Object.keys(DOCUMENTOS)) {
    if (!uid) throw new Error("RITMO_UID não configurado.");
    if (!contaDeServico || !contaDeServico.client_email) throw new Error("Conta de serviço não configurada.");
    const nomes = quais.filter((q) => DOCUMENTOS[q]);
    const raiz = `projects/${contaDeServico.project_id}/databases/${BANCO}/documents`;
    const caminho = (q) => `${raiz}/users/${uid}/ritmo_state/${DOCUMENTOS[q]}`;
    const resposta = await buscar(`https://firestore.googleapis.com/v1/${raiz}:batchGet`, {
      method: "POST",
      headers: { Authorization: "Bearer " + (await obterToken()), "Content-Type": "application/json" },
      body: JSON.stringify({ documents: nomes.map(caminho), mask: { fieldPaths: ["data"] } })
    });
    if (!resposta.ok) throw new Error(`Firestore respondeu HTTP ${resposta.status}.`);
    const porCaminho = new Map();
    for (const item of await resposta.json()) {
      if (item.found) porCaminho.set(item.found.name, item.found.fields && item.found.fields.data);
    }
    const dados = {};
    nomes.forEach((q) => {
      const conteudo = valorComum(porCaminho.get(caminho(q)));
      dados[q] = conteudo && typeof conteudo === "object" && !Array.isArray(conteudo) ? conteudo : {};
    });
    return dados;
  }

  return { carregar };
}
