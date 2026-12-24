// ===== Cloud Function do conector do Ritmo =====
// Publica um endereço HTTPS (região São Paulo) que o Claude chama como
// conector personalizado. Só responde a quem mandar a chave certa.
const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret, defineString } = require("firebase-functions/params");
const { criarHandler } = require("./conector");
const { carregarDados } = require("./dados");

// Segredo: fica guardado no Secret Manager do Google, nunca no código nem no
// repositório. Você grava com `firebase functions:secrets:set RITMO_CONECTOR_CHAVE`.
const CHAVE = defineSecret("RITMO_CONECTOR_CHAVE");

// Parâmetro comum (não é segredo): o seu uid no Firebase Authentication.
// O valor fica em functions/.env.ritmo-fb9fe, que não vai para o git.
const UID = defineString("RITMO_UID", {
  description: "Seu uid no Firebase Authentication (Console > Authentication > Usuários > coluna UID do usuário)."
});

exports.ritmoConector = onRequest(
  {
    region: "southamerica-east1",
    secrets: [CHAVE],       // só esta função recebe o segredo
    invoker: "public",      // o endereço aceita chamadas de fora (o Claude); quem barra é a chave
    memory: "256MiB",
    timeoutSeconds: 30,
    maxInstances: 2         // limite de custo: no máximo 2 cópias ao mesmo tempo
  },
  criarHandler({
    chave: () => CHAVE.value(),
    carregar: (quais) => carregarDados(UID.value(), quais)
  })
);
