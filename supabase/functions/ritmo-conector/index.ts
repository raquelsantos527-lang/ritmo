// Conector do Ritmo para o Claude (servidor MCP, só leitura).
//
// POST /functions/v1/ritmo-conector   cabeçalho: Authorization: Bearer <chave>
//                                     (ou x-api-key: <chave>)
// O Claude cadastra este endereço como "conector personalizado" e chama as
// ferramentas (agenda, finanças…) quando precisa. Sem a chave certa: 401.
//
// Segredos (npx supabase secrets set …), nunca no código:
//   RITMO_CONECTOR_CHAVE   a chave que o Claude manda em cada pedido
//   FIRESTORE_LEITOR_B64   o .json da conta de serviço "Cloud Datastore Viewer", em base64
//   RITMO_UID              o seu uid no Firebase Authentication
//
// Publicar: npx supabase functions deploy ritmo-conector --project-ref oosoumjvauxgwzrzbllw --no-verify-jwt
// (--no-verify-jwt: o Supabase não exige login dele; quem barra é a chave.)
import { McpServer } from "npm:@modelcontextprotocol/sdk@1.32.3/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "npm:@modelcontextprotocol/sdk@1.32.3/server/webStandardStreamableHttp.js";
import { z } from "npm:zod@4.6.7";
import { criarHandler } from "./conector.mjs";
import { criarLeitor } from "./firestore.mjs";

function lerContaDeServico() {
  try {
    return JSON.parse(atob(Deno.env.get("FIRESTORE_LEITOR_B64") || ""));
  } catch {
    return null; // sem a conta, carregar() avisa "Conta de serviço não configurada"
  }
}

const leitor = criarLeitor({ contaDeServico: lerContaDeServico(), uid: Deno.env.get("RITMO_UID") || "" });

// Registro técnico de cada pedido no log da função (painel do Supabase ›
// Edge Functions › ritmo-conector › Logs): só método, código da resposta e se
// a chave veio e com quantos caracteres — nunca a chave nem os dados.
async function registrar(info: Record<string, unknown>) {
  console.log("conector-diag " + JSON.stringify(info));
}

Deno.serve(criarHandler({
  sdk: { McpServer, WebStandardStreamableHTTPServerTransport, z },
  chave: () => Deno.env.get("RITMO_CONECTOR_CHAVE") || "",
  carregar: (quais: string[]) => leitor.carregar(quais),
  registrar,
}));
