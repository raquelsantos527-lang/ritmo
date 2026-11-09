// Conexão com o Firebase do Ritmo (mesmo projeto, mesma conta).
//
// - Lê, sem nunca gravar, a aba Finanças do Ritmo: users/{uid}/ritmo_state/2.
// - Grava os gastos do dia a dia no documento do Livre: users/{uid}/ritmo_state/10.
//   Cada gasto é uma chave própria dentro de data.gastos e cada gravação mexe
//   só nela (setDoc com merge). Assim dois celulares podem lançar gastos ao
//   mesmo tempo, ou sem internet, sem um apagar o do outro.
import { initializeApp } from "firebase/app";
import {
  initializeFirestore, persistentLocalCache, persistentSingleTabManager, memoryLocalCache,
  doc, onSnapshot, setDoc, deleteField
} from "firebase/firestore";
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence,
  onAuthStateChanged, signInWithEmailAndPassword, signOut
} from "firebase/auth";
import { FIREBASE_CONFIG } from "./firebase-config.js";

export const modoDemo = false;
const RITMO_FINANCAS = "2";
const LIVRE = "10";

const app = initializeApp(FIREBASE_CONFIG);
let db;
try {
  db = initializeFirestore(app, {
    ignoreUndefinedProperties: true,
    experimentalAutoDetectLongPolling: true,
    // Cache no aparelho: abre sem internet e guarda os gastos até a rede voltar.
    localCache: persistentLocalCache({ tabManager: persistentSingleTabManager() })
  }, "default");
} catch (e) {
  console.warn("Cache offline indisponível:", e);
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

// Avisa a tela se há gastos guardados só no aparelho (sem internet).
const estadoSinc = { offline: false, pendente: false };
const ouvintesSinc = new Set();
function avisarSinc(parcial) {
  Object.assign(estadoSinc, parcial);
  ouvintesSinc.forEach((cb) => cb({ ...estadoSinc }));
}
export function ouvirSinc(cb) {
  ouvintesSinc.add(cb);
  cb({ ...estadoSinc });
  return () => ouvintesSinc.delete(cb);
}

function ouvir(id, cb) {
  return onSnapshot(ref(id), { includeMetadataChanges: true }, (snap) => {
    if (id === LIVRE) avisarSinc({ offline: snap.metadata.fromCache, pendente: snap.metadata.hasPendingWrites });
    cb(snap.exists() ? snap.data()?.data ?? null : null);
  }, (erro) => {
    console.error("Leitura falhou:", erro);
    if (id === LIVRE) avisarSinc({ offline: true });
  });
}
export const ouvirRitmo = (cb) => ouvir(RITMO_FINANCAS, cb);
export const ouvirLivre = (cb) => ouvir(LIVRE, cb);

// As gravações não esperam o servidor: o Firestore mostra na hora e envia
// quando der. Erros (ex.: permissão) aparecem no console.
function gravar(parcial) {
  setDoc(ref(LIVRE), { data: parcial, updated_at: new Date().toISOString() }, { merge: true })
    .catch((e) => console.error("Gravação falhou:", e));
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
// Só existe no modo demonstração.
export function restaurarExemplo() {}
