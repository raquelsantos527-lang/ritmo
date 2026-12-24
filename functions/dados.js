// ===== Leitura dos dados no Firestore (só leitura) =====
// O app grava cada módulo num documento users/{uid}/ritmo_state/{número}, com
// o conteúdo dentro do campo "data". Aqui lemos SÓ os quatro módulos que
// entram no resumo. O documento 7 (Senhas) não está na lista: o conector
// nunca o pede ao banco, então ele não tem como vazar por engano.
//
// O Admin SDK entra como "administrador" do projeto e não passa pelas regras
// do firestore.rules. Por isso este arquivo só usa get(): nenhum set, update
// ou delete existe no conector.
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

// O banco do Ritmo se chama "default" (sem parênteses), não o "(default)"
// padrão do Firebase. Ver src/app/01-base.js: initializeFirestore(app, …, "default").
const BANCO = "default";

const DOCUMENTOS = {
  tarefas: "1",  // tarefas, bandejas, preferências
  financas: "2", // meses, dívidas, guardar, metas, contas cadastradas
  listas: "11",  // Mercado, Consumo, Resolver
  estudos: "12"  // edital, sessões, revisões, erros, concursos
};

let banco = null;
function abrirBanco() {
  if (!banco) {
    if (!getApps().length) initializeApp();
    banco = getFirestore(BANCO);
  }
  return banco;
}

// Lê os documentos pedidos (por padrão, os quatro) de uma vez.
async function carregarDados(uid, quais = Object.keys(DOCUMENTOS)) {
  if (!uid) throw new Error("RITMO_UID não configurado.");
  const db = abrirBanco();
  const nomes = quais.filter((q) => DOCUMENTOS[q]);
  const refs = nomes.map((q) => db.collection("users").doc(uid).collection("ritmo_state").doc(DOCUMENTOS[q]));
  const snaps = await db.getAll(...refs);
  const dados = {};
  snaps.forEach((snap, i) => {
    const conteudo = snap.exists ? snap.get("data") : null;
    dados[nomes[i]] = conteudo && typeof conteudo === "object" ? conteudo : {};
  });
  return dados;
}

module.exports = { carregarDados, DOCUMENTOS };
