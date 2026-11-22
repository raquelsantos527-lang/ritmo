// Testa a conexão com a nuvem usando um Firebase falso: confere que o Livre
// só grava no documento "livre", nunca no 10 (que é do Ritmo), que a cópia do
// documento antigo só acrescenta e que uma escuta com erro se religa.
import test, { mock } from "node:test";
import assert from "node:assert/strict";

const docs = new Map();      // caminho -> { data }
const gravacoes = [];        // { caminho, valor, opcoes }
const escutas = [];          // { caminho, proximo, erro, ativa }
const leiturasBackup = [];
const falhar = { proxima: false };
const caminho = (...p) => p.filter((x) => typeof x === "string").join("/");

mock.module("firebase/app", { namedExports: { initializeApp: () => ({}) } });
mock.module("firebase/auth", { namedExports: {
  initializeAuth: () => ({}), indexedDBLocalPersistence: {}, browserLocalPersistence: {},
  onAuthStateChanged: (_a, cb) => { cb({ uid: "U", email: "u@x" }); return () => {}; },
  signInWithEmailAndPassword: async () => {}, signOut: async () => {}
} });
mock.module("firebase/firestore", { namedExports: {
  initializeFirestore: () => ({}), persistentLocalCache: () => ({}), persistentSingleTabManager: () => ({}), memoryLocalCache: () => ({}),
  doc: (_db, ...p) => ({ caminho: caminho(...p) }),
  collection: (_db, ...p) => ({ caminho: caminho(...p) }),
  query: (c) => c, where: () => ({}),
  getDocs: async (c) => { leiturasBackup.push(c.caminho); return { docs: [{ id: "2026-11-21__10", data: () => ({ createdAt: "2026-11-21", data: { gastos: { b1: { id: "b1", valor: 7, dia: "2026-11-21" } } } }) }] }; },
  onSnapshot: (ref, _o, proximo, erro) => {
    const e = { caminho: ref.caminho, proximo, erro, ativa: true };
    escutas.push(e);
    return () => { e.ativa = false; };
  },
  setDoc: async (ref, valor, opcoes) => {
    if (falhar.proxima) { falhar.proxima = false; throw { code: "permission-denied" }; }
    gravacoes.push({ caminho: ref.caminho, valor, opcoes });
  },
  getDocFromServer: async (ref) => { const d = docs.get(ref.caminho); return { exists: () => Boolean(d), data: () => d }; },
  deleteField: () => "APAGAR", serverTimestamp: () => "HORA_DO_SERVIDOR",
  enableNetwork: async () => {}, disableNetwork: async () => {}, waitForPendingWrites: async () => {}
} });
mock.module("../src/firebase-config.js", { namedExports: { FIREBASE_CONFIG: {} } });

const snap = (dados, { cache = false, pendente = false } = {}) => ({
  exists: () => dados != null, data: () => ({ data: dados }),
  metadata: { fromCache: cache, hasPendingWrites: pendente }
});
const esperar = () => new Promise((r) => setTimeout(r, 0));

test("lê e grava só no documento livre; copia do 10 sem apagar e marca a cópia", async () => {
  // O documento 10 hoje: Biblioteca do Ritmo + o que sobrou do Livre.
  docs.set("users/U/ritmo_state/10", { data: {
    topics: [{ id: "t1" }],
    gastos: { g1: { id: "g1", valor: 12.5, dia: "2026-11-20", categoria: "cafe" } },
    creditos: { c1: { id: "c1", vale: "va", valor: 650, dia: "2026-11-01" } }
  } });
  const nuvem = await import("../src/nuvem.js");
  nuvem.aoMudarUsuario(() => {});
  const recebidos = [];
  nuvem.ouvirLivre((d, info) => recebidos.push({ d, info }));
  const escuta = escutas.find((e) => e.caminho === "users/U/ritmo_state/livre");
  assert.ok(escuta, "escuta o documento livre");
  assert.ok(!escutas.some((e) => e.caminho.endsWith("/10")), "não escuta o 10");

  // Do cache: ainda não copia.
  escuta.proximo(snap(null, { cache: true }));
  await esperar();
  assert.equal(gravacoes.length, 0);

  // Do servidor, documento novo vazio: copia g1 e c1 e marca.
  escuta.proximo(snap(null));
  await esperar(); await esperar();
  assert.equal(gravacoes.length, 1);
  const g = gravacoes[0];
  assert.equal(g.caminho, "users/U/ritmo_state/livre");
  assert.deepEqual(g.opcoes, { merge: true });
  assert.deepEqual(Object.keys(g.valor.data.gastos), ["g1"]);
  assert.deepEqual(Object.keys(g.valor.data.creditos), ["c1"]);
  assert.equal(g.valor.data.topics, undefined, "não copia nada do Ritmo");
  assert.equal(g.valor.data.migracao.copiados, 2);
  assert.equal(g.valor.updated_at, "HORA_DO_SERVIDOR");

  // Com a marca, não copia de novo.
  escuta.proximo(snap({ migracao: { de10: "x" }, gastos: { g1: { id: "g1", valor: 12.5, dia: "2026-11-20" } } }));
  await esperar(); await esperar();
  assert.equal(gravacoes.length, 1);

  // Lançar e apagar: sempre no livre, com merge, apagando só a chave.
  nuvem.salvarGasto({ id: "n1", valor: 3, dia: "2026-11-22" });
  nuvem.apagarGasto("g1");
  await esperar();
  assert.ok(gravacoes.every((x) => x.caminho === "users/U/ritmo_state/livre" && x.opcoes.merge === true), "nenhuma gravação fora do livre");
  assert.equal(gravacoes.at(-1).valor.data.gastos.g1, "APAGAR");

  // Backups: só leitura.
  const fontes = await nuvem.procurarNosBackups();
  assert.equal(leiturasBackup[0], "users/U/ritmo_backups");
  assert.equal(fontes[0].data.gastos.b1.valor, 7);
  assert.ok(gravacoes.every((x) => !x.caminho.includes("ritmo_backups")));
});

test("escuta com erro mostra o erro e se religa sozinha", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const nuvem = await import("../src/nuvem.js");
  const estados = [];
  nuvem.ouvirSinc((s) => estados.push(s));
  const antes = escutas.length;
  nuvem.ouvirLivre(() => {});
  const primeira = escutas[antes];
  primeira.erro({ code: "permission-denied" });
  assert.match(estados.at(-1).erroLeitura, /Saia e entre de novo/);
  t.mock.timers.tick(3000);
  assert.equal(escutas.length, antes + 2, "religou depois de 3 s");
  escutas.at(-1).proximo(snap({}));
  assert.equal(estados.at(-1).erroLeitura, "", "erro some quando volta a ler");
  assert.equal(estados.at(-1).daNuvem, true);
});

test("gravação recusada aparece como erro e some na próxima que der certo", async () => {
  const nuvem = await import("../src/nuvem.js");
  const estados = [];
  nuvem.ouvirSinc((s) => estados.push(s));
  falhar.proxima = true;
  nuvem.salvarGasto({ id: "x1", valor: 1, dia: "2026-11-22" });
  await esperar(); await esperar();
  assert.match(estados.at(-1).erroGravar, /permissão/);
  nuvem.salvarGasto({ id: "x2", valor: 1, dia: "2026-11-22" });
  await esperar(); await esperar();
  assert.equal(estados.at(-1).erroGravar, "");
});
