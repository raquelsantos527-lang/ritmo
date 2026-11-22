// Conexão com o Firebase do Ritmo (mesmo projeto, mesma conta).
//
// - Lê, sem nunca gravar, a aba Finanças do Ritmo: users/{uid}/ritmo_state/2.
// - Grava os gastos do dia a dia no documento do Livre: users/{uid}/ritmo_state/livre.
//   Cada gasto é uma chave própria dentro de data.gastos e cada gravação mexe
//   só nela (setDoc com merge). Assim dois celulares podem lançar gastos ao
//   mesmo tempo, ou sem internet, sem um apagar o do outro.
//
// Por que "livre" e não um número: até a versão 1.6 o Livre usava o documento
// 10, e o Ritmo passou a usar o 10 para a Biblioteca de estudos, regravando o
// documento inteiro e apagando os gastos. O Ritmo só usa números; um nome em
// texto nunca mais colide. O documento 10 agora é só LIDO, uma vez, para copiar
// o que ainda for do Livre (e nos backups do Ritmo, se você pedir).
import { initializeApp } from "firebase/app";
import {
  initializeFirestore, persistentLocalCache, persistentSingleTabManager, memoryLocalCache,
  doc, onSnapshot, setDoc, deleteField, getDocFromServer, getDocs, collection, query, where,
  serverTimestamp, enableNetwork, disableNetwork, waitForPendingWrites
} from "firebase/firestore";
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence,
  onAuthStateChanged, signInWithEmailAndPassword, signOut
} from "firebase/auth";
import { FIREBASE_CONFIG } from "./firebase-config.js";
import { normalizarLivre, itensParaResgatar } from "./calculo.js";

export const modoDemo = false;
const RITMO_FINANCAS = "2";
const LIVRE = "livre";
const LIVRE_ANTIGO = "10"; // só leitura: o Ritmo usa este para a Biblioteca

const app = initializeApp(FIREBASE_CONFIG);
let db;
let cacheNoAparelho = true;
try {
  db = initializeFirestore(app, {
    ignoreUndefinedProperties: true,
    experimentalAutoDetectLongPolling: true,
    // Cache no aparelho: abre sem internet e guarda os gastos até a rede voltar.
    localCache: persistentLocalCache({ tabManager: persistentSingleTabManager() })
  }, "default");
} catch (e) {
  console.warn("Cache offline indisponível:", e);
  cacheNoAparelho = false;
  db = initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: memoryLocalCache() }, "default");
}
// initializeAuth em vez de getAuth: dentro do app Android não existe janela
// de login do Google, só e-mail e senha.
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });

let usuario = null;
const ref = (id) => doc(db, "users", usuario.uid, "ritmo_state", id);

export function aoMudarUsuario(cb) {
  return onAuthStateChanged(auth, (u) => {
    usuario = u;
    cb(u ? { email: u.email || "" } : null);
  });
}

const MENSAGENS = {
  "auth/invalid-email": "Digite um e-mail válido.",
  "auth/invalid-credential": "E-mail ou senha incorretos.",
  "auth/user-not-found": "E-mail ou senha incorretos.",
  "auth/wrong-password": "E-mail ou senha incorretos.",
  "auth/too-many-requests": "Muitas tentativas. Espere alguns minutos e tente de novo.",
  "auth/network-request-failed": "Sem internet. Conecte-se para entrar pela primeira vez."
};
export async function entrar(email, senha) {
  try {
    await signInWithEmailAndPassword(auth, email, senha);
  } catch (e) {
    throw new Error(MENSAGENS[e?.code] || "Não foi possível entrar. Tente de novo.");
  }
}
export function sair() {
  return signOut(auth);
}

// Erros do Firestore em português, para aparecer na tela.
function mensagemErro(e) {
  const codigo = String(e?.code || "").replace(/^firestore\//, "");
  if (codigo === "permission-denied" || codigo === "unauthenticated") return "Sua sessão não tem permissão. Saia e entre de novo na conta.";
  if (codigo === "resource-exhausted") return "A nuvem recusou por excesso de uso. Tente de novo mais tarde.";
  if (codigo === "unavailable" || codigo === "deadline-exceeded") return "Não foi possível falar com a nuvem.";
  if (codigo === "invalid-argument") return "Um lançamento foi recusado pela nuvem por estar inválido.";
  return "Algo deu errado ao sincronizar.";
}

// ---------------- Estado da sincronização ----------------
// online: o celular diz que tem rede; daNuvem: a última leitura veio do
// servidor (não do cache); pendente: há gravações esperando confirmação;
// erroLeitura / erroGravar: mensagem do último erro (vazio = sem erro).
const estadoSinc = {
  online: typeof navigator === "undefined" ? true : navigator.onLine !== false,
  daNuvem: false,
  pendente: false,
  erroLeitura: "",
  erroGravar: "",
  cacheNoAparelho,
  ultimaSinc: null
};
const ouvintesSinc = new Set();
function avisarSinc(parcial) {
  Object.assign(estadoSinc, parcial);
  if (estadoSinc.daNuvem && !estadoSinc.pendente && !estadoSinc.erroLeitura) estadoSinc.ultimaSinc = new Date().toISOString();
  ouvintesSinc.forEach((cb) => cb({ ...estadoSinc }));
}
export function ouvirSinc(cb) {
  ouvintesSinc.add(cb);
  cb({ ...estadoSinc });
  return () => ouvintesSinc.delete(cb);
}
if (typeof window !== "undefined") {
  window.addEventListener("online", () => avisarSinc({ online: true }));
  window.addEventListener("offline", () => avisarSinc({ online: false, daNuvem: false }));
}
// O Firestore pode cair para a memória sem avisar quando o armazenamento do
// aparelho falha; aí o que for lançado sem internet se perde ao fechar o app.
if (cacheNoAparelho && typeof indexedDB !== "undefined") {
  try {
    const teste = indexedDB.open("livre-teste-cache");
    teste.onsuccess = () => { teste.result.close(); };
    teste.onerror = () => avisarSinc({ cacheNoAparelho: false });
  } catch { avisarSinc({ cacheNoAparelho: false }); }
} else if (typeof indexedDB === "undefined") {
  estadoSinc.cacheNoAparelho = false;
}

// ---------------- Escutas que se religam sozinhas ----------------
// Quando uma escuta do Firestore dá erro ela é encerrada para sempre. Aqui ela
// tenta de novo (3 s, 10 s, 30 s, depois a cada minuto) e o erro aparece no topo.
const escutas = new Set();
function ouvir(id, cb, principal) {
  const e = { ativo: true, parar: null, timer: null, tentativa: 0 };
  e.ligar = () => {
    clearTimeout(e.timer);
    if (!e.ativo || !usuario) return;
    if (e.parar) e.parar();
    e.parar = onSnapshot(ref(id), { includeMetadataChanges: true }, (snap) => {
      e.tentativa = 0;
      e.comErro = false;
      if (principal) avisarSinc({ daNuvem: !snap.metadata.fromCache, pendente: snap.metadata.hasPendingWrites, erroLeitura: "" });
      cb(snap.exists() ? snap.data()?.data ?? null : null, { daNuvem: !snap.metadata.fromCache });
    }, (erro) => {
      console.error(`Leitura de ${id} falhou:`, erro);
      e.parar = null;
      e.comErro = true;
      if (principal) avisarSinc({ erroLeitura: mensagemErro(erro), daNuvem: false });
      const espera = [3, 10, 30, 60][Math.min(e.tentativa++, 3)] * 1000;
      e.timer = setTimeout(e.ligar, espera);
    });
  };
  e.ligar();
  escutas.add(e);
  return () => { e.ativo = false; clearTimeout(e.timer); if (e.parar) e.parar(); escutas.delete(e); };
}
export const ouvirRitmo = (cb) => ouvir(RITMO_FINANCAS, cb, false);
export function ouvirLivre(cb) {
  return ouvir(LIVRE, (dados, info) => {
    cb(dados, info);
    // Primeira leitura do servidor sem a marca de cópia: copia o que ainda
    // estiver no documento antigo (10). Só acrescenta, nunca apaga.
    if (info.daNuvem && !(dados && dados.migracao && dados.migracao.de10)) copiarDoAntigo(dados);
  }, true);
}

let copiando = false;
async function copiarDoAntigo(dadosAtuais) {
  if (copiando || !usuario) return;
  copiando = true;
  try {
    const snap = await getDocFromServer(ref(LIVRE_ANTIGO));
    const antigo = snap.exists() ? snap.data()?.data ?? null : null;
    const r = itensParaResgatar(normalizarLivre(dadosAtuais), [{ quando: "antigo", data: antigo }]);
    const parcial = juntarItens(r);
    parcial.migracao = { de10: new Date().toISOString(), copiados: r.total, conflitos: r.conflitos.length };
    await gravar(parcial);
  } catch (e) {
    // Sem internet ou sem permissão: tenta de novo na próxima abertura.
    console.warn("Cópia do documento antigo ficou para depois:", e);
  } finally {
    copiando = false;
  }
}
function juntarItens({ gastos = [], creditos = [], periodos = [] }) {
  const parcial = {};
  if (gastos.length) parcial.gastos = Object.fromEntries(gastos.map((g) => [g.id, g]));
  if (creditos.length) parcial.creditos = Object.fromEntries(creditos.map((c) => [c.id, c]));
  if (periodos.length) parcial.periodos = Object.fromEntries(periodos.map((p) => [p.id, p]));
  return parcial;
}

// ---------------- Resgate pelos backups do Ritmo ----------------
// Os backups diários do Ritmo (users/{uid}/ritmo_backups) guardam uma cópia de
// cada seção. Desde 20/11 isso inclui o documento 10, que pode ter pegado
// gastos do Livre antes de o Ritmo apagá-los. Aqui só LEMOS os backups.
export async function procurarNosBackups() {
  const col = collection(db, "users", usuario.uid, "ritmo_backups");
  const snap = await getDocs(query(col, where("rowId", "==", 10)));
  return snap.docs.map((d) => ({ quando: d.data()?.createdAt || d.id, data: d.data()?.data ?? null }));
}
// Acrescenta lançamentos (de um backup importado), sem apagar nada.
export function adicionarItens(itens) {
  return gravar(juntarItens(itens));
}
// Grava os itens escolhidos (só acrescenta) e marca que o resgate foi feito.
export function recuperarItens(itens) {
  const parcial = juntarItens(itens);
  parcial.resgate = { feitoEm: new Date().toISOString(), qtd: (itens.gastos?.length || 0) + (itens.creditos?.length || 0) + (itens.periodos?.length || 0) };
  return gravar(parcial);
}
export function marcarResgate(info) {
  return gravar({ resgate: { ...info, em: new Date().toISOString() } });
}

// ---------------- Gravações ----------------
// As gravações não esperam o servidor: o Firestore mostra na hora e envia
// quando der. Sem internet, ficam na fila do aparelho. Se o servidor recusar,
// o erro aparece no topo e num aviso.
function gravar(parcial) {
  return setDoc(ref(LIVRE), { data: parcial, updated_at: serverTimestamp() }, { merge: true })
    .then(() => { if (estadoSinc.erroGravar) avisarSinc({ erroGravar: "" }); })
    .catch((e) => {
      console.error("Gravação falhou:", e);
      avisarSinc({ erroGravar: mensagemErro(e) });
    });
}
export function salvarGasto(gasto) {
  gravar({ gastos: { [gasto.id]: gasto } });
}
export function apagarGasto(id) {
  gravar({ gastos: { [id]: deleteField() } });
}
// Créditos de VA/VR: cada um também é uma chave própria, em data.creditos.
export function salvarCredito(credito) {
  gravar({ creditos: { [credito.id]: credito } });
}
export function apagarCredito(id) {
  gravar({ creditos: { [id]: deleteField() } });
}
// Períodos de dinheiro livre: valor + datas, cada um numa chave própria.
export function salvarPeriodo(periodo) {
  gravar({ periodos: { [periodo.id]: periodo } });
}
export function apagarPeriodo(id) {
  gravar({ periodos: { [id]: deleteField() } });
}

// Botão "sincronizar agora": religa as escutas, refaz a conexão e espera a
// fila do aparelho subir (até 10 s). Devolve "ok", "offline" ou "pendente".
export async function sincronizarAgora() {
  escutas.forEach((e) => { if (e.comErro || !e.parar) e.ligar(); });
  if (estadoSinc.erroGravar) avisarSinc({ erroGravar: "" });
  try { await disableNetwork(db); } catch {}
  try { await enableNetwork(db); } catch {}
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  const limite = new Promise((res) => setTimeout(() => res("pendente"), 10000));
  return Promise.race([waitForPendingWrites(db).then(() => "ok"), limite]).catch(() => "pendente");
}
// Ao voltar para o app: religa o que estiver com erro.
export function aoVoltar() {
  escutas.forEach((e) => { if (e.comErro) e.ligar(); });
}
// Só existe no modo demonstração.
export function restaurarExemplo() {}
