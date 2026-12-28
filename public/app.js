// Arquivo gerado por scripts/build-app.js a partir de src/app/. Não edite aqui: edite src/app/ e rode `npm run build`.
const STORAGE_KEY = "ritmo-tasks-v2";
const FINANCE_CATEGORIES = ["Mercado", "Alimentação fora", "Transporte", "Casa", "Saúde", "Beleza", "Lazer", "Compras", "Educação", "Outros"];
const BUDGET_THRESHOLDS = [80, 100];
const DEBT_KINDS = ["Cartão de crédito", "Empréstimo", "Financiamento", "Cheque especial", "Parcelamento", "Pessoa conhecida", "Outro"];
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const makeId = () => globalThis.crypto?.randomUUID?.() || ("ritmo-" + Date.now() + "-" + Math.random().toString(16).slice(2));
// Data local (não UTC): toISOString() dava o dia anterior em fusos a leste de Greenwich.
const toIsoDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const today = () => toIsoDate(new Date());
const inDays = (amount) => {
  const value = new Date();
  value.setDate(value.getDate() + amount);
  return toIsoDate(value);
};
const DEFAULT_BUCKETS = [
  { name: "Amanhã", icon: "🌅" },
  { name: "Depois de Amanhã", icon: "🗓️" },
  { name: "Aguardando", icon: "⏳" },
  { name: "Revisão", icon: "🔄" },
  { name: "Mente e Corpo", icon: "🌿" },
  { name: "Referências", icon: "🔖" },
  { name: "Provas", icon: "🎯" },
  { name: "Casa", icon: "🏠" },
  { name: "Maisa", icon: "👤" },
  { name: "Milena", icon: "👤" },
  { name: "Feito!", icon: "✅", fixed: true }
];

const BUCKETS_STORAGE_KEY = "ritmo-custom-buckets-v2";

// Corrige nomes que sofreram dupla codificação UTF-8 (ex: "Amanhã" -> "Amanhã")
// e ícones inválidos/corrompidos, restaurando um valor padrão seguro.
function fixDoubleEncoded(str) {
  if (typeof str !== "string" || !str) return str;
  try {
    const reEncoded = decodeURIComponent(escape(str));
    // Se o resultado contém apenas caracteres válidos de texto/emoji, usar o corrigido
    if (reEncoded && reEncoded !== str && /^[\s\S]*$/.test(reEncoded)) {
      return reEncoded;
    }
  } catch {}
  return str;
}

function sanitizeBuckets(arr) {
  if (!Array.isArray(arr)) return arr;
  return arr
    .map((b) => {
      if (!b || typeof b !== "object") return b;
      let name = typeof b.name === "string" ? fixDoubleEncoded(b.name) : b.name;
      if (typeof name === "string") name = name.trim();
      let icon = typeof b.icon === "string" ? b.icon : "";
      // Ícones quebrados/enormes (resultado de bytes inválidos) viram um símbolo neutro
      if (icon.length > 8 || /^[\uFFFD\uFFFE\uFFFF]/.test(icon) || !icon) {
        icon = "📁";
      }
      return { ...b, name, icon };
    })
    .filter((b) => b && typeof b.name === "string" && b.name.length > 0);
}

let userBuckets = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(BUCKETS_STORAGE_KEY) || "null");
    if (Array.isArray(stored) && stored.length > 0) return sanitizeBuckets(stored);
  } catch {}
  return sanitizeBuckets(structuredClone(DEFAULT_BUCKETS));
})();

// Preferências da conta (resumo da manhã, revisão da semana). Vão no mesmo
// documento das tarefas (STATE_ROW_ID), no campo `preferences`.
const PREFERENCES_STORAGE_KEY = "ritmo-preferences-v1";
function normalizePreferences(raw) {
  const p = raw && typeof raw === "object" ? raw : {};
  const time = (v, fallback) => (v === "" ? "" : /^\d{2}:\d{2}$/.test(String(v || "")) ? String(v) : fallback);
  const day = Number(p.weeklyReviewDay);
  return {
    morningSummary: time(p.morningSummary, "07:00"),
    weeklyReviewTime: time(p.weeklyReviewTime, "18:00"),
    weeklyReviewDay: Number.isInteger(day) && day >= 0 && day <= 6 ? day : 0,
    lastWeeklyReview: /^\d{4}-\d{2}-\d{2}$/.test(String(p.lastWeeklyReview || "")) ? String(p.lastWeeklyReview) : "",
    // Nome, ícone e horário dos blocos do Hoje (ver 18-rotina-hoje.js).
    routineBlocks: p.routineBlocks && typeof p.routineBlocks === "object" ? p.routineBlocks : {}
  };
}
let userPreferences = (() => {
  try { return normalizePreferences(JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) || "null")); }
  catch { return normalizePreferences(null); }
})();

let fsDb = null;
let fbAuth = null;
let authUser = null;
// Este arquivo é público no site: a conta dona do app é reconhecida pelo resumo
// (hash) do e-mail, nunca pelo e-mail escrito. Só liga recursos de tela; quem
// protege os dados são as regras do Firestore.
const OWNER_EMAIL_HASHES = new Set(["c635a9e22f60bc4c"]);
function emailHash(email) {
  const text = String(email || "").trim().toLowerCase();
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(16).padStart(8, "0") + (a >>> 0).toString(16).padStart(8, "0");
}
const isOwnerEmail = (email) => OWNER_EMAIL_HASHES.has(emailHash(email));
const AUTH_LOCAL_UID_KEY = "ritmo-active-user-v1";
let unsubscribeFirestore = [];
let isSyncingFromCloud = false;
let isSyncingFinanceFromCloud = false;
let passwordReady = false;
// "Hidratação" — true só depois que o primeiro snapshot/pull real da nuvem
// chega (com dados OU confirmando que não há dados ainda). Enquanto false,
// bloqueamos writes: sem isso, um save() disparado por interação do usuário
// no instante entre o login e a chegada dos dados reais sobrescreveria a
// nuvem com o estado local (vazio/desatualizado) antes da sincronização
// completar — foi exatamente isso que apagou as tarefas de estudo.
let stateHydrated = false;
let financeHydrated = false;
let listsHydrated = false;
let readingHydrated = false;
let estHydrated = false;
let vaultHydrated = false;

// Assinatura do último conteúdo que NÓS gravamos em cada documento, usada para
// reconhecer e ignorar o "eco" da própria escrita quando ele volta pelo listener
// de tempo real (ver fsSet/fsWatch).
const fsLastWritten = new Map();
// Último conteúdo de cada documento já entregue à tela pelo listener (para
// ignorar eventos que só mudam a metadata, sem reaplicar nem redesenhar).
const fsLastApplied = new Map();

// Atualizações vindas de outro navegador não podem ser aplicadas enquanto a
// pessoa digita (sobrescreveriam o que ela está escrevendo). Antes elas eram
// simplesmente DESCARTADAS — ou seja, a alteração feita no outro aparelho se
// perdia. Agora ficam agendadas e entram assim que o campo perde o foco.
const deferredRemoteApplies = new Map();

// Só conta como "digitando" um campo de texto. Caixas de seleção, botões de
// opção, controles deslizantes e listas de escolha ficam com o foco depois do
// clique (no celular também): antes isso contava como digitação e a mudança
// vinda do outro aparelho ficava esperando até tocar em outro lugar da tela.
const NON_TYPING_INPUTS = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);
function isTypingNow() {
  const active = document.activeElement;
  if (!active) return false;
  if (active.isContentEditable || active.tagName === "TEXTAREA") return true;
  if (active.tagName !== "INPUT") return false;
  return !NON_TYPING_INPUTS.has(String(active.type || "text").toLowerCase());
}

// Qual documento da nuvem cada atualização adiada representa.
const DEFERRED_APPLY_DOC = { finance: 2, studies: 4, studyLib: 6, vault: 7, est: 12, lists: 11, reading: 13 };

function retryRemoteApplyLater(key, apply) {
  // Enquanto a mudança do outro aparelho espera, a tela daqui ainda não a tem.
  // A "base" da sincronização, porém, já tinha avançado para a versão nova; se
  // este aparelho gravasse nesse meio-tempo, a gravação parecia "só daqui" e
  // apagava da nuvem o que o outro aparelho tinha feito. Voltar a base para a
  // versão que esta tela de fato tem faz a gravação juntar as duas.
  const docId = DEFERRED_APPLY_DOC[key];
  if (docId) restoreSyncBaseBeforeApply(docId);
  clearTimeout(deferredRemoteApplies.get(key));
  deferredRemoteApplies.set(key, setTimeout(apply, 1200));
}

// Chamado ao sair ou ao trocar de conta: as travas de hidratação, o cache de eco
// e as atualizações adiadas valem só para a sessão/conta atual. Mantê-los ao
// trocar de conta permitiria gravar o estado local da conta anterior por cima
// dos dados da nova.
function resetSyncGuards() {
  stateHydrated = false;
  financeHydrated = false;
  listsHydrated = false;
  readingHydrated = false;
  estHydrated = false;
  vaultHydrated = false;
  resetVaultForAccount();
  fsLastWritten.clear();
  fsLastApplied.clear();
  sessionSyncedDocs.clear();
  deferredRemoteApplies.forEach((timer) => clearTimeout(timer));
  deferredRemoteApplies.clear();
}

// Configuração do Firebase (Firestore). Carregado por firebase-config.js antes do app.js.
// Usa o SDK modular (via import() em index.html, ver window.__fbReady) em vez do
// bundle "compat", porque o banco deste projeto se chama "default" (não o
// "(default)" clássico) — só o SDK modular permite escolher qual banco usar.
// O "(default)" clássico exigiria plano pago (Blaze) para ser provisionado aqui.
let fsReady = Promise.resolve();
if (window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.projectId) {
  fsReady = (window.__fbReady || Promise.resolve()).then(() => {
    try {
      const fb = window.__fbModular;
      if (!fb) return;
      const initOptions = {
        apiKey: window.FIREBASE_CONFIG.apiKey,
        authDomain: window.FIREBASE_CONFIG.authDomain,
        projectId: window.FIREBASE_CONFIG.projectId,
        storageBucket: window.FIREBASE_CONFIG.storageBucket,
        messagingSenderId: window.FIREBASE_CONFIG.messagingSenderId,
        appId: window.FIREBASE_CONFIG.appId
      };
      if (!initOptions.apiKey) return;
      const app = fb.getApps().length ? fb.getApp() : fb.initializeApp(initOptions);
      // ignoreUndefinedProperties: o SDK modular (ao contrário do "compat" antigo)
      // rejeita gravações com qualquer campo "undefined" em vez de simplesmente
      // ignorá-lo — isso travava toda a sincronização silenciosamente.
      // Cache persistente (IndexedDB): os dados da nuvem continuam disponíveis ao
      // abrir o app sem internet. Se o navegador não permitir (aba anônima, por
      // exemplo), cai para o cache em memória, como era antes.
      // experimentalAutoDetectLongPolling: o Firestore fala com o servidor por
      // uma conexão contínua (WebChannel). Alguns navegadores, redes e
      // extensões de privacidade bloqueiam esse tipo de conexão — nesses casos
      // o app só lia o cache e NADA subia para a nuvem, sem erro nenhum na
      // tela. Com esta opção o SDK detecta o bloqueio e troca para requisições
      // comuns (long polling), que passam em qualquer rede.
      const firestoreSettings = { ignoreUndefinedProperties: true, experimentalAutoDetectLongPolling: true };
      try {
        if (fb.persistentLocalCache && fb.persistentMultipleTabManager) {
          firestoreSettings.localCache = fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() });
        }
      } catch (cacheError) {
        console.warn("Cache offline do Firestore indisponível:", cacheError);
      }
      fsDb = fb.initializeFirestore(app, firestoreSettings, "default");
      fbAuth = fb.getAuth(app);
    } catch (e) {
      console.error("Firebase init error:", e);
    }
  });
}

// URL das funções de IA. No plano Spark do Firebase não há Cloud Functions,
// então a IA segue no Supabase (Edge Functions) — modo híbrido.
function aiFunctionUrl(name) {
  const cfg = window.FIREBASE_CONFIG || {};
  const base = (cfg.ai && cfg.ai.url) || "";
  return base.replace(/\/$/, "") + "/functions/v1/" + name;
}

// Cabeçalhos das chamadas às funções do Supabase. Em vez de um segredo fixo
// escrito aqui (qualquer um leria no código do site), mandamos o ID token do
// usuário logado; a função confere a assinatura no servidor. O SDK renova o
// token sozinho quando ele está perto de expirar (dura 1 hora).
async function aiRequestHeaders() {
  if (!authUser || typeof authUser.getIdToken !== "function") {
    throw new Error("Faça login no Ritmo para usar este recurso.");
  }
  const token = await authUser.getIdToken();
  return { "Content-Type": "application/json", "x-firebase-token": token };
}

function saveBuckets() {
  localStorage.setItem(BUCKETS_STORAGE_KEY, JSON.stringify(userBuckets));
  updateBucketOptions();
  syncStateToCloud();
}

function getBucketOrder() {
  return ["Hoje", "Esta Semana", ...userBuckets.map((b) => b.name)];
}

let currentView = "today";
let currentFilter = "all";
let draftSteps = [];
let calCurrentDate = new Date();
let calSelectedDate = today();

const FINANCE_STORAGE_KEY = "ritmo-finance-v1";
const FINANCE_ROW_ID = 2;
let financeActiveMonthIndex = 0;
// Mês antigo destravado de propósito para correção; volta a travar ao trocar de mês.
let financeState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(FINANCE_STORAGE_KEY) || "null");
    if (stored && Array.isArray(stored.months) && stored.months.length) return normalizeFinance(stored);
  } catch {}
  return defaultFinanceState();
})();

// ==================== Estudos · Cursos da ANPD ====================
// Os oito cursos (artefatos do Claude) que o cronograma segue: blocos e aulas,
// na ordem de cada curso. O id da aula ("pd:1.1") é o que fica marcado como
// feito: não mude ids nem a ordem dos blocos.
// blocks: [nome curto, assuntos do edital em 02-edital-anpd.js, aulas]
// finals: quantos simulados gerais do curso entram na reta final.
// A ordem dos cursos desempata quem vem antes no dia.
const CURSOS_ANPD = [
  { id: "pd", name: "Proteção de Dados Pessoais", url: "https://claude.ai/artifact/6YC9uwtqkQ1GZjubsF5yRC", finals: 4, blocks: [
    ["Aspectos gerais", ["pd-1"], ["Origem e histórico no Brasil", "Objetivo e fundamentos", "Âmbito de aplicação", "Quando a LGPD não se aplica", "Anonimização e pseudonimização", "Ciclo de vida dos dados", "Princípios"]],
    ["Hipóteses legais", ["pd-2"], ["As dez hipóteses do art. 7º", "Consentimento", "Legítimo interesse", "Dados sensíveis: art. 11", "Saúde, pesquisa e dados públicos"]],
    ["Direitos do titular", ["pd-3"], ["O rol do art. 18", "Confirmação e acesso", "Requerimento, resposta e oposição", "Decisões automatizadas", "Petição e denúncia à ANPD"]],
    ["Agentes e encarregado", ["pd-4"], ["Controlador, operador e controladoria conjunta", "Encarregado: indicação", "Encarregado: atividades e conflito de interesse", "Tratamento irregular e responsabilidade civil", "Agente de pequeno porte: Resolução 2/2022"]],
    ["Governança e segurança", ["pd-5"], ["Prestação de contas e programa de governança", "Registro das operações e relatório de impacto", "Segurança desde a concepção e por padrão", "Incidentes: visão geral"]],
    ["Transferência internacional", ["pd-6"], ["Conceito e hipóteses do art. 33", "Nível adequado e a decisão sobre a União Europeia", "Cláusulas, normas corporativas e garantias", "Resolução 19: alcance, deveres e dados vindos de fora (arts. 1º a 9º)", "Resolução 19: adequação, cláusulas-padrão e transparência (arts. 10 a 20)", "Resolução 19: cláusulas específicas, normas globais e aprovação (arts. 21 a 34)"]],
    ["Poder Público", ["pd-7"], ["Regras gerais: arts. 23 a 25", "Compartilhamento: arts. 26 e 27", "Transparência e controle pela ANPD"]],
    ["Fiscalização e sanções", ["pd-8","adm-8","adm-9"], ["Fiscalização responsiva: Resolução 1/2021", "Processo administrativo sancionador", "As sanções do art. 52", "Dosimetria: Resolução 4/2023", "Resolução 1: prazos, ciência e interessados (arts. 1º a 14)", "Resolução 1: requerimentos, orientação e prevenção (arts. 15 a 36)", "Resolução 1: da apuração ao relatório (arts. 37 a 54)", "Resolução 1: decisão, recurso e revisão (arts. 55 a 69)", "Escolha da sanção: LGPD, arts. 52 a 54, e Resolução 4 (arts. 1º a 10)", "Resolução 4: a conta da multa simples (arts. 11 a 19)", "Resolução 4: multa diária e sanções não pecuniárias (arts. 16 a 26)"]],
    ["Incidentes", ["pd-9"], ["Conceito e avaliação de risco", "Comunicação à ANPD e aos titulares", "Registro, prevenção e processo de comunicação"]],
    ["Crianças e adolescentes", ["pd-10"], ["Art. 14: o melhor interesse"]],
    ["Enunciado nº 1", ["pd-11"], ["Enunciado nº 1: que base usar para crianças e adolescentes"]],
    ["A ANPD", [], ["Natureza, estrutura e diretoria", "Competências e atuação regulatória", "O CNPD", "Regimento Interno: Resolução 36/2026", "Regimento: finalidade, estrutura e vacância (arts. 1º a 6º)", "Regimento: Conselho, Presidente e Diretores (arts. 7º a 9º)", "Regimento: CNPD, seccionais e assessorias (arts. 10 a 19)", "Regimento: as seis superintendências (arts. 20 a 27)", "Regimento: quórum, relatoria e ad referendum (arts. 28 a 42)", "Regimento: reuniões, vista, circuito e prazos (arts. 43 a 71)", "Regimento: atos, delegação, recursos e transição (arts. 72 a 91)", "Art. 55-J, parte 1: proteger, normatizar e fiscalizar", "Art. 55-J, parte 2: educar, cooperar e administrar"]]
  ] },
  { id: "adm", name: "Direito Administrativo", url: "https://claude.ai/artifact/GGrRaGP3PxFy71QoqVU9nj", finals: 3, blocks: [
    ["Princípios", ["adm-4"], ["Conceito, objeto e fontes", "Regime jurídico-administrativo", "Princípios expressos: LIMPE", "Princípios implícitos e da Lei 9.784", "Princípios na jurisprudência do STF e do STJ"]],
    ["Ato", ["adm-1"], ["Fato, ato e atos da administração", "Conceito, elementos e formação", "Atributos, validade e eficácia", "Classificação dos atos", "Vinculação, discricionariedade e mérito", "Espécies, silêncio e ato inexistente"]],
    ["Nulidades", ["adm-1"], ["Vícios e teoria das nulidades", "Anulação, revogação e cassação", "Convalidação", "Decadência administrativa", "Motivos determinantes e LINDB"]],
    ["Agentes", ["adm-3"], ["Espécies de agentes, cargo, emprego e função", "Constituição: acesso, concurso e acumulação", "Constituição: estabilidade, greve, mandato e temas do STF", "Provimento, posse e vacância", "Remoção, vantagens, licenças e afastamentos", "Deveres, proibições e responsabilidades", "Penalidades e processo disciplinar", "Lei 8.112: indenizações, gratificações e adicionais (arts. 51 a 76-A)", "Lei 8.112: férias, substituição, concessões e afastamentos (arts. 38, 77 a 80 e 93 a 103)", "Lei 8.112: seguridade social do servidor (arts. 183 a 230)"]],
    ["Poderes", ["adm-7"], ["Poderes hierárquico e disciplinar", "Poder regulamentar", "Poder de polícia", "Deveres e abuso de poder"]],
    ["Organização", [], ["Centralização, descentralização e desconcentração", "Autarquias, agências e fundações", "Empresas públicas e sociedades de economia mista"]],
    ["Controle", ["adm-2"], ["Classificação e controle administrativo", "Controle legislativo e tribunais de contas", "Controle judicial", "Responsabilidade civil do Estado: regra geral", "Responsabilidade do Estado: omissão, atos típicos e prazos"]],
    ["Improbidade", [], ["Dolo, sujeitos e sucessão", "As três categorias de atos", "Sanções e medidas patrimoniais", "Ação, acordo e prescrição"]],
    ["Processo", ["adm-6"], ["Alcance, critérios, direitos e interessados", "Competência, delegação e avocação", "Impedimento, comunicação, prazos e instrução", "Motivação, decisão coordenada, recursos e revisão"]],
    ["LAI", [], ["Alcance, diretrizes e transparência ativa", "Pedido de acesso, prazos e recursos", "Classificação e reavaliação do sigilo", "Informações pessoais, responsabilidade e Decreto 7.845"]]
  ] },
  { id: "eca", name: "ECA Digital", url: "https://claude.ai/artifact/Cp8dD2ER5px21kjHhQxL9K", finals: 3, blocks: [
    ["Origem e âmbito", ["eca-1"], ["De onde veio o ECA Digital", "A quem a lei se aplica: direcionado e acesso provável", "Os conceitos do art. 2º"]],
    ["Direitos", ["eca-2"], ["Proteção integral e melhor interesse", "Os nove fundamentos do art. 4º", "Direitos, participação e autonomia progressiva", "Quem responde: família, empresas, sociedade e Estado"]],
    ["Desenvolvimento", ["eca-3"], ["Desenvolvimento cognitivo, emocional e comportamental", "Como o design afeta crianças e adolescentes", "Coleta de dados, monitoramento e personalização"]],
    ["Prevenção e riscos", ["eca-4"], ["Prevenção e padrão mais protetivo (arts. 6º a 8º)", "Direcionado e de acesso provável na prática", "Gestão e classificação de riscos"]],
    ["Aferição de idade", ["eca-5"], ["Aferição: um gênero, três mecanismos", "Quando a verificação é obrigatória", "Sinal de idade e credenciais etárias", "Proporcionalidade, minimização e o cronograma da ANPD"]],
    ["Supervisão parental", ["eca-6"], ["O que o fornecedor deve oferecer (arts. 16 a 18)", "Autoridade parental, contas vinculadas e monitoramento"]],
    ["Publicidade e jogos", ["eca-7"], ["Publicidade e exploração da vulnerabilidade", "Jogos eletrônicos e caixas de recompensa", "Redes sociais e influenciadores mirins"]],
    ["Design manipulativo", ["eca-8"], ["Arquiteturas de escolha e práticas manipulativas", "Uso excessivo, problemático e compulsivo"]],
    ["Violências", ["eca-9"], ["Aliciamento, exploração e abuso sexual", "Assédio on-line e cyberbullying", "Notificação e retirada de conteúdo (arts. 28 a 30)", "Conteúdo proibido, impróprio e inadequado"]],
    ["IA e crianças", ["eca-10"], ["IA conversacional: riscos e deveres", "Deepfakes, recomendação e a atuação da ANPD"]],
    ["Governança e sanções", [], ["Transparência e prestação de contas", "Governança: ANPD e demais autoridades", "Sanções do art. 35"]]
  ] },
  { id: "const", name: "Direito Constitucional", url: "https://claude.ai/artifact/NSCJ5cS2V17Vh7NFBMrrdn", finals: 3, blocks: [
    ["Noções gerais", ["const-1"], ["Conceito e sentidos de constituição", "Constitucionalismo e seus ciclos", "As constituições brasileiras", "Estrutura, elementos e eficácia das normas"]],
    ["Classificações", ["const-2"], ["Origem, forma, elaboração, extensão e conteúdo", "Estabilidade, finalidade e correspondência com a realidade"]],
    ["Poder constituinte", ["const-3"], ["Fundamentos e titularidade", "Poder constituinte originário", "Derivado, decorrente e difuso", "Reforma e revisão: diferenças", "Emendas: iniciativa, votação e circunstâncias", "Cláusulas pétreas e controle das emendas", "Poder constituinte e revolução"]],
    ["Controle", ["const-4"], ["Conceito, pressupostos e sistemas", "Tipos de inconstitucionalidade", "Omissão: ADO e mandado de injunção", "Sistema brasileiro e controle por momento", "Controle difuso", "ADI e ADC: objeto e legitimados", "Procedimento, decisão e efeitos", "ADPF", "Desconstitucionalização, recepção e repristinação"]],
    ["Interpretação", ["const-5"], ["Métodos de interpretação", "Princípios de interpretação", "Técnicas de decisão e mutação"]],
    ["Direitos fundamentais", ["const-6"], ["Teoria geral dos direitos fundamentais", "Titulares, aplicação imediata e tratados", "Vida e igualdade", "Liberdades: ação, crença, profissão, reunião e associação", "Liberdade de expressão", "Intimidade, domicílio e sigilos", "Proteção de dados pessoais na Constituição", "Propriedade e segurança jurídica", "Segurança e garantias penais e processuais", "Remédios constitucionais", "Limitação aos direitos fundamentais", "Colisão, ponderação e proporcionalidade"]],
    ["Administração pública", ["const-7"], ["Princípios, acesso a cargos e concurso", "Remuneração, teto e acumulação", "Parágrafos do art. 37", "Servidores: mandato, regime e remuneração", "Previdência do servidor e estabilidade"]],
    ["Finanças e economia", ["const-8"], ["Finanças públicas: normas gerais", "EC 143/2026: sustentabilidade dos orçamentos", "Princípios gerais da atividade econômica", "O Estado como empresário e como regulador", "Serviços públicos e concessões", "Recursos minerais, monopólios e economia digital", "Política urbana, agrária e sistema financeiro"]]
  ] },
  { id: "reg", name: "Regulação e Agências Reguladoras", url: "https://claude.ai/artifact/RwggZ1HYxfWAcD5XVUevRL", finals: 3, blocks: [
    ["Falhas de mercado", [], ["O Estado que regula", "Regulação econômica, social e seus instrumentos", "Externalidades, bens públicos e bens comuns", "Assimetria de informação e barreiras de entrada"]],
    ["Falhas de governo", [], ["Falhas de governo e captura", "Teorias da regulação", "Regulação, desregulação e re-regulação"]],
    ["Lei 13.848", [], ["Quem se submete e o que é natureza especial", "Processo decisório: motivação, AIR e reuniões", "Controle externo, relatório anual e ouvidoria", "Planos estratégico e de gestão anual", "Articulação com concorrência, consumidor e estados"]],
    ["Governança", [], ["Governança regulatória", "Estratégias: do comando à autorregulação", "Consenso, assimetria e sandbox"]],
    ["Agenda e participação", [], ["Agenda regulatória na lei", "Consulta e audiência públicas", "Monitorar e revisar a agenda: o caso da ANPD"]],
    ["AIR e ARR", [], ["AIR: conceito e quando se exige", "Dispensa de AIR", "Relatório de AIR e metodologias", "ARR: avaliar depois", "Métodos de avaliação de resultado"]],
    ["Responsiva", [], ["A teoria: Ayres e Braithwaite", "A responsividade na ANPD", "Limites, críticas e outros modelos"]],
    ["Agências", ["adm-5"], ["Histórico, conceito e características", "As entidades reguladoras federais", "Poder normativo e seus limites", "Controle das agências"]],
    ["Lei 9.986", ["adm-5"], ["Investidura e mandato", "Vedações, perda e quarentena", "Vacância, lista e substituição"]],
    ["Digital e IA", [], ["IA no processo regulatório: benefícios e casos", "IA: riscos, desafios e limites", "Novas demandas e infraestruturas de dados"]],
    ["LINDB", [], ["Decidir com consequências: arts. 20 a 22", "Transição, orientações da época e compromisso: arts. 23, 24, 26 e 27", "Responsabilidade do agente: art. 28", "Consulta pública e segurança jurídica: arts. 29 e 30"]],
    ["Liberdade Econômica", [], ["Alcance, princípios e direitos", "Liberação e aprovação tácita", "Abuso regulatório, fiscalização e contratos"]]
  ] },
  { id: "dig", name: "Direito Digital", url: "https://claude.ai/artifact/2bwUoNHh3xv1br5SsjMUjY", finals: 2, blocks: [
    ["Introdução", ["dig-1"], ["A sociedade da tecnologia e da informação", "O direito na sociedade atual", "Direito digital: multi e interdisciplinar"]],
    ["Direitos", ["dig-2"], ["Fundamentos, princípios e objetivos", "Conceitos que decidem a questão", "Direitos e garantias dos usuários", "Neutralidade de rede", "Guarda e fornecimento de registros", "Lei brasileira, sanções e segurança dos registros"]],
    ["Responsabilidade", ["dig-2"], ["O texto do Marco Civil: arts. 18 a 20", "Conteúdo íntimo e hipóteses especiais", "A tese do STF: regra geral e honra", "Presunção de culpa e dever de cuidado", "Deveres adicionais e efeitos da decisão"]],
    ["Decretos e ANPD", ["dig-2","dig-3"], ["Riscos sistêmicos em plataformas", "Decreto 12.975: deveres gerais e falha sistêmica", "Notificação e devido processo", "Anúncios, impulsionamento e publicidade", "Decreto 12.976: proteção de mulheres", "Os prazos: 2 horas, 6 horas e 24 horas", "A ANPD no Marco Civil"]],
    ["Cível e consumo", ["dig-4"], ["Intimidade, privacidade, honra e imagem", "Esquecimento e desindexação", "Responsabilidade civil e novas relações digitais", "Comércio eletrônico e arrependimento", "Marketplaces, publicidade e jurisprudência"]],
    ["Processo", ["dig-5"], ["Lei 11.419: a prática do ato", "Intimação e citação eletrônicas", "CPC, prova digital e IA no Judiciário"]],
    ["IA", ["dig-6"], ["Dados pessoais em sistemas de IA", "Governança, transparência e prestação de contas", "A ANPD e a regulação da IA", "Crianças: recomendação, perfilamento e publicidade", "Técnicas de influência e IA que conversa"]]
  ] },
  { id: "pt", name: "Língua Portuguesa", url: "https://claude.ai/artifact/BNRHwanNnHwdRYsgLEvojG", finals: 3, blocks: [
    ["Interpretação", ["pt-1"], ["Compreender e interpretar: o que está dito e o que se deduz", "As armadilhas de interpretação do Cebraspe", "Tese, argumentos e intenção do autor", "Texto literário e linguagem figurada", "Dados, notícias e textos normativos"]],
    ["Tipos e gêneros", ["pt-2"], ["Os tipos textuais", "Os gêneros textuais", "Vozes do texto e funções da linguagem"]],
    ["Ortografia", ["pt-3"], ["Acentuação gráfica", "Hífen", "Porquês, há e a, mal e mau, senão e se não", "Emprego de letras, formas variantes e maiúsculas"]],
    ["Coesão e verbos", ["pt-4"], ["Referenciação: quem retoma quem", "Substituição, repetição e elipse", "Pronomes relativos: que, quem, cujo, onde", "Conectores: o mapa dos sentidos", "“À medida que” e “na medida em que”", "Conectores que mudam de sentido", "Tempos do indicativo", "Subjuntivo, imperativo e correlação verbal", "Verbos que derrubam: ver, vir, pôr, ter, haver"]],
    ["Classes e período", ["pt-5"], ["Classes de palavras no contexto", "As funções do “que” e do “se”", "Termos da oração", "Coordenação", "Subordinadas substantivas", "Subordinadas adjetivas", "Subordinadas adverbiais e orações reduzidas"]],
    ["Pontuação", ["pt-5"], ["Vírgula dentro da oração", "Vírgula entre orações", "Quando a vírgula muda o sentido", "Dois-pontos, ponto e vírgula, travessão, parênteses e aspas"]],
    ["Concordância e crase", ["pt-5"], ["Concordância verbal: regra geral e sujeito composto", "Concordância verbal: casos que o Cebraspe repete", "Concordância nominal", "Regência verbal e nominal", "Crase: a regra e os casos obrigatórios", "Crase: proibida, facultativa e as pegadinhas", "Colocação dos pronomes átonos"]],
    ["Reescrita", ["pt-6"], ["Significação das palavras", "Substituição de palavras e trechos", "Voz verbal, orações reduzidas e nominalização", "Deslocar, juntar e separar períodos", "Níveis de formalidade e mudança de gênero", "Da reescrita à sua prova discursiva", "Discursiva: as regras e o plano da redação", "Discursiva: treino de redação, com modelo", "Discursiva: treino da situação-problema, com modelo"]],
    ["Redação oficial", ["pt-7"], ["Redação oficial: conceito e atributos", "Tratamento, vocativo e endereçamento", "O padrão ofício, parte por parte", "Formatação e apresentação", "Finalidade de cada expediente", "Linguagem adequada e Linguagem Simples"]]
  ] },
  { id: "etica", name: "Ética Pública", url: "https://claude.ai/artifact/H8FtjD9dY47si2E4S7Ancr", finals: 1, blocks: [
    ["Fundamentos", ["etica-1"], ["Ética e moral: dever, consequência e virtude", "Regras deontológicas (incisos I a XIII)", "Interesse público, dignidade, justiça e conflito de valores", "Deveres fundamentais (inciso XIV)", "Vedações (inciso XV)", "Comissão de Ética, censura e a Comissão da ANPD"]],
    ["Deveres", ["etica-2"], ["Os doze deveres do art. 116", "Obediência hierárquica, autonomia técnica e representação", "Uso adequado de informação e de recursos públicos", "Imparcialidade: parentes, empresa, intermediação e presentes", "Consequências do descumprimento"]],
    ["Conflito", ["etica-3"], ["Conceitos e alcance (arts. 3º e 10)", "Prevenir, consultar e independência do dano (art. 4º)", "Situações de conflito I a IV (art. 5º)", "Situações V a VII e o regime dos presentes", "CEP e CGU: competências e consulta (art. 8º)", "Complemento: quarentena, agenda e sanções"]],
    ["Impedimento", ["etica-3"], ["Impedimento (art. 18)", "Comunicar e abster-se (art. 19)", "Suspeição e recurso (arts. 20 e 21)", "Quadro final: qual norma se aplica"]]
  ] }
];
// ==================== Estudos · Edital ANPD ====================
// Conteúdo programático do Edital nº 1 - ANPD, de 18/12/2026 (DOU 21/12/2026),
// Cargo 2: Especialista em Regulação de Proteção de Dados, formação Direito
// (conhecimentos básicos + específicos). Banca Cebraspe.
//
// O texto do edital fica no código; no Firestore só vai o andamento de cada
// assunto, pelo id ("pd-2"). Se sair retificação, mude aqui e mantenha os ids.
const EDITAL_EXAM_DATE = "2027-04-18";
const EDITAL_LINK = "http://www.cebraspe.org.br/concursos/anpd_26";

// hours = peso da disciplina: horas sugeridas para a 1ª volta (estimativa; o
// edital só informa 50 itens básicos e 70 específicos). Editável em "Metas".
const EDITAL_DISCIPLINES = [
  { id: "pd", name: "Proteção de Dados Pessoais", block: "específicos", hours: 45, color: "#b0447a", subjects: [
    ["Aspectos gerais da LGPD", ["1.1 Origem e histórico da proteção de dados pessoais no Brasil", "1.2 Fundamentos da proteção de dados pessoais", "1.3 Âmbito de aplicação material, territorial e extraterritorial", "1.4 Hipóteses de inaplicabilidade e regimes especiais", "1.5 Dados anonimizados, pseudonimização e anonimização", "1.6 Ciclo de vida dos dados pessoais", "1.7 Princípios da LGPD"]],
    ["Hipóteses legais de tratamento", ["2.1 Aplicação, requisitos, limites e salvaguardas das hipóteses legais", "2.2 Tratamento de dados pessoais sensíveis"]],
    ["Direitos dos titulares", ["3.1 Exercício de direitos", "3.2 Confirmação da existência de tratamento", "3.3 Revisão de decisões automatizadas", "3.4 Requisições de titulares", "3.5 Requerimentos (denúncias e petições) apresentados à ANPD"]],
    ["Agentes de tratamento e responsabilização", ["4.1 Controlador, operador e controladoria conjunta", "4.2 Encarregado pelo tratamento de dados pessoais", "4.3 Resolução CD/ANPD nº 18/2024", "4.4 Tratamento irregular de dados pessoais", "4.5 Agente de tratamento de pequeno porte", "4.6 Resolução CD/ANPD nº 2/2022"]],
    ["Governança, prestação de contas e segurança", ["5.1 Accountability e responsabilização", "5.2 Registros das operações de tratamento", "5.3 Relatório de Impacto à Proteção de Dados Pessoais", "5.4 Medidas técnicas e administrativas de segurança", "5.5 Segurança desde a concepção e por padrão", "5.6 Incidentes de segurança", "5.7 Comunicação de incidentes", "5.8 Resolução CD/ANPD nº 15/2024"]],
    ["Transferência internacional de dados", ["6.1 Hipóteses autorizativas", "6.2 Nível adequado de proteção", "6.3 Cláusulas contratuais e garantias apropriadas", "6.4 Resolução CD/ANPD nº 19/2024"]],
    ["Proteção de dados pelo Poder Público", ["7.1 Regras aplicáveis ao tratamento pelo Poder Público", "7.2 Compartilhamento e uso compartilhado de dados", "7.3 Transparência e finalidade pública"]],
    ["Fiscalização e sanções administrativas", ["8.1 Fiscalização e Processo Administrativo Sancionador", "8.2 Medidas preventivas", "8.3 Infrações e sanções administrativas", "8.4 Dosimetria e individualização das sanções"]],
    ["Incidentes de segurança com dados pessoais", ["9.1 Conceito", "9.2 Avaliação de risco e dano relevante aos titulares", "9.3 Comunicação à ANPD e aos titulares", "9.4 Conteúdo, prazos e procedimentos de notificação", "9.5 Prevenção, mitigação e reversão", "9.6 Registro, documentação e acompanhamento"]],
    ["Tratamento de dados de crianças e adolescentes", []],
    ["Enunciado CD/ANPD nº 1/2023", []]
  ] },
  { id: "adm", name: "Direito Administrativo", block: "específicos", hours: 35, color: "#7b52ab", subjects: [
    ["Atos administrativos", ["1.1 Conceitos, requisitos, elementos, pressupostos e classificação", "1.2 Fato e ato administrativo", "1.3 Atos administrativos em espécie", "1.4 O silêncio no direito administrativo", "1.5 Cassação", "1.6 Revogação e anulação", "1.7 Processo administrativo", "1.8 Atos da administração e fatos administrativos", "1.9 Formação do ato: elementos e procedimento", "1.10 Validade, eficácia e autoexecutoriedade", "1.11 Atos simples, complexos e compostos", "1.12 Atos unilaterais, bilaterais e multilaterais", "1.13 Atos gerais e individuais", "1.14 Atos vinculados e discricionários", "1.15 Mérito e discricionariedade", "1.16 Ato inexistente", "1.17 Teoria das nulidades", "1.18 Atos nulos e anuláveis", "1.19 Vícios do ato administrativo", "1.20 Teoria dos motivos determinantes", "1.21 Revogação, anulação e convalidação"]],
    ["Controle e responsabilização da administração (administrativo, judicial e legislativo)", []],
    ["Agentes públicos", ["3.1 Espécies e classificação", "3.2 Cargo, emprego e função", "3.3 Provimento e vacância", "3.4 Responsabilidade civil, penal e administrativa"]],
    ["Regime jurídico-administrativo", ["4.1 Conceito", "4.2 Supremacia e indisponibilidade do interesse público", "4.3 Princípios expressos e implícitos", "4.4 Jurisprudência aplicada dos tribunais superiores"]],
    ["Agências reguladoras", []],
    ["Processo administrativo", []],
    ["Poderes e deveres da administração", ["7.1 Poder regulamentar", "7.2 Dever de agir", "7.3 Dever de eficiência", "7.4 Dever de probidade", "7.5 Dever de prestação de contas", "7.6 Uso e abuso do poder", "7.7 Jurisprudência aplicada dos tribunais superiores"]],
    ["Fiscalização e processo sancionador na ANPD (Resolução CD/ANPD nº 1/2021)", []],
    ["Dosimetria e aplicação de sanções (Resolução CD/ANPD nº 4/2023)", []]
  ] },
  { id: "eca", name: "Crianças e Adolescentes no Ambiente Digital", block: "específicos", hours: 28, color: "#c2577a", subjects: [
    ["ECA Digital (Lei 15.211/2025 e Decreto 12.880/2026): aspectos gerais", ["1.1 Origem e histórico no Brasil"]],
    ["Direitos de crianças e adolescentes no ambiente digital", ["2.1 Doutrina da proteção integral", "2.2 Fundamentos para o uso de produtos e serviços de TI", "2.3 Melhor interesse da criança e do adolescente", "2.4 Responsabilidade compartilhada (família, sociedade, empresas e Estado)", "2.5 Obrigações dos fornecedores de produto ou serviço de TI", "2.6 Direitos fundamentais no ambiente digital", "2.7 Participação, autonomia progressiva e autodeterminação"]],
    ["Desenvolvimento infantojuvenil e ambiente digital", ["3.1 Desenvolvimento cognitivo, emocional e comportamental", "3.2 Impactos do design de produtos e serviços digitais", "3.3 Riscos da coleta de dados, monitoramento e personalização"]],
    ["Medidas de proteção no ambiente digital", ["4.1 Produtos e serviços direcionados a crianças e adolescentes", "4.2 Produtos e serviços de acesso provável", "4.3 Identificação e classificação de riscos", "4.4 Avaliação, mitigação e monitoramento de riscos", "4.5 Abordagem baseada em risco"]],
    ["Verificação e aferição de idade", ["5.1 Estimativa de idade", "5.2 Inferência de idade", "5.3 Verificação de idade", "5.4 Credenciais etárias", "5.5 Limitações da autodeclaração", "5.6 Proporcionalidade e minimização de dados"]],
    ["Supervisão parental e autoridade parental", []],
    ["Publicidade digital e exploração comercial", ["7.1 Exploração da vulnerabilidade de crianças e adolescentes"]],
    ["Arquiteturas persuasivas e design manipulativo", ["8.1 Arquiteturas de escolha", "8.2 Uso excessivo, problemático e compulsivo", "8.3 Práticas manipulativas, enganosas ou coercitivas"]],
    ["Violências e riscos no ambiente digital", ["9.1 Aliciamento online", "9.2 Exploração e abuso sexual", "9.3 Assédio online", "9.4 Cyberbullying", "9.5 Conteúdos, produtos ou serviços proibidos ou impróprios"]],
    ["Inteligência artificial: risco à saúde e segurança de crianças e adolescentes", []]
  ] },
  { id: "const", name: "Direito Constitucional", block: "específicos", hours: 22, color: "#8a4f9e", subjects: [
    ["Noções gerais e ciclos constitucionais", ["1.1 Noções gerais, ciclos constitucionais"]],
    ["Classificações das constituições", []],
    ["Poder constituinte", ["3.1 Fundamentos", "3.2 Originário e derivado", "3.3 Reforma e revisão constitucionais", "3.4 Limitação do poder de revisão", "3.5 Emendas à Constituição", "3.6 Poder constituinte e revolução"]],
    ["Controle de constitucionalidade", ["4.1 Conceito e sistemas de controle", "4.2 Inconstitucionalidade por ação e por omissão", "4.3 Sistema brasileiro de controle", "4.4 ADPF", "4.5 Desconstitucionalização"]],
    ["Interpretação constitucional", []],
    ["Direitos e deveres fundamentais", ["6.1 Direitos individuais e coletivos", "6.2 Vida, liberdade, igualdade, segurança, propriedade, expressão, intimidade e proteção de dados", "6.3 Colisão, ponderação, limitação, proporcionalidade e razoabilidade"]],
    ["Administração pública na Constituição", ["7.1 Disposições gerais", "7.2 Servidores públicos"]],
    ["Finanças públicas e ordem econômica", ["8.1 Normas gerais", "8.2 Ordem econômica e financeira", "8.3 Princípios gerais da atividade econômica"]]
  ] },
  { id: "dig", name: "Direito Digital", block: "específicos", hours: 16, color: "#9c5fb5", subjects: [
    ["Introdução ao Direito Digital", ["1.1 A sociedade da tecnologia e informação", "1.2 O direito na sociedade atual", "1.3 Direito digital multi e interdisciplinar"]],
    ["Marco Civil da Internet", ["2.1 Fundamentos e princípios", "2.2 Direitos e garantias dos usuários", "2.3 Responsabilidade no Marco Civil", "2.4 Conteúdos gerados por terceiros", "2.5 Hipóteses especiais de responsabilização", "2.6 Interpretação constitucional do regime de responsabilidade", "2.7 Riscos sistêmicos em plataformas digitais", "2.8 Competências da ANPD no ambiente digital"]],
    ["Decretos 12.975/2026 e 12.976/2026", []],
    ["Direito digital no âmbito cível e consumerista", ["4.1 Intimidade, privacidade, honra e imagem", "4.2 Responsabilidade civil e novas relações digitais", "4.3 Consumidor e relações comerciais pela internet"]],
    ["Direito digital no campo processual", ["5.1 Processo eletrônico"]],
    ["Inteligência artificial", ["6.1 Dados pessoais em sistemas de IA: governança, transparência e riscos", "6.2 IA e proteção de crianças e adolescentes: recomendação, perfilamento e publicidade"]]
  ] },
  { id: "pt", name: "Língua Portuguesa", block: "básicos", hours: 18, color: "#d0668f", subjects: [
    ["Compreensão e interpretação de textos", []],
    ["Tipos e gêneros textuais", []],
    ["Ortografia oficial", []],
    ["Coesão textual", ["4.1 Referenciação, substituição, repetição e conectores", "4.2 Tempos e modos verbais"]],
    ["Estrutura morfossintática do período", ["5.1 Classes de palavras", "5.2 Coordenação", "5.3 Subordinação", "5.4 Pontuação", "5.5 Concordância verbal e nominal", "5.6 Regência verbal e nominal", "5.7 Crase", "5.8 Colocação dos pronomes átonos"]],
    ["Reescrita de frases e parágrafos", ["6.1 Significação das palavras", "6.2 Substituição de palavras ou trechos", "6.3 Reorganização de orações e períodos", "6.4 Gêneros e níveis de formalidade"]],
    ["Correspondência oficial (Manual de Redação da Presidência)", ["7.1 Aspectos gerais", "7.2 Finalidade dos expedientes", "7.3 Adequação da linguagem", "7.4 Adequação do formato"]]
  ] },
  { id: "etica", name: "Ética Pública e Responsabilidade Profissional", block: "básicos", hours: 6, color: "#a86b8f", subjects: [
    ["Decreto 1.171/1994: fundamentos da ética pública", ["1.1 Interesse público, dignidade, justiça, responsabilidade e conflitos de valores"]],
    ["Lei 8.112/1990: deveres profissionais", ["2.1 Imparcialidade, probidade, diligência, autonomia técnica e obediência hierárquica"]],
    ["Conflito de interesses e imparcialidade", ["3.1 Lei 12.813/2013, arts. 3º a 5º, 8º e 10", "3.2 Impedimento e suspeição (Lei 9.784/1999, arts. 18 a 21)"]]
  ] }
];

// Lista plana dos assuntos, na ordem do edital.
const EDITAL_SUBJECTS = EDITAL_DISCIPLINES.flatMap((d) => d.subjects.map(([name, subs], i) => ({
  id: d.id + "-" + (i + 1), disciplineId: d.id, number: i + 1, name,
  subs: subs.map((s) => ({ id: s.slice(0, s.indexOf(" ")), text: s }))
})));
const EDITAL_SUBJECT_BY_ID = new Map(EDITAL_SUBJECTS.map((s) => [s.id, s]));
const EDITAL_DISCIPLINE_BY_ID = new Map(EDITAL_DISCIPLINES.map((d) => [d.id, d]));

// Biblioteca antiga (seed da ANPD) -> assunto do edital, para a migração.
// O que não está aqui vai para a caixa "Triar".
const EDITAL_FROM_OLD_TOPIC = {
  "pd-lgpd-01": "pd-1", "pd-lgpd-02": "pd-1", "pd-lgpd-03": "pd-2", "pd-lgpd-04": "pd-2", "pd-lgpd-05": "pd-10",
  "pd-lgpd-06": "pd-1", "pd-lgpd-07": "pd-3", "pd-lgpd-08": "pd-7", "pd-lgpd-09": "pd-6", "pd-lgpd-10": "pd-4",
  "pd-lgpd-11": "pd-4", "pd-lgpd-12": "pd-4", "pd-lgpd-13": "pd-5", "pd-lgpd-14": "pd-8", "pd-lgpd-16": "pd-1",
  "pd-regs-01": "adm-8", "pd-regs-02": "pd-4", "pd-corr-01": "eca-2", "pd-corr-02": "dig-2",
  "pd-const-01": "const-6", "pd-const-02": "const-6", "reg-01": "adm-5",
  "adm-01": "adm-4", "adm-02": "adm-6", "adm-03": "adm-3", "adm-06": "etica-3",
  "const-01": "const-1", "const-02": "const-6", "const-03": "const-6", "const-05": "const-7", "const-09": "const-4", "const-10": "const-8",
  "si-01": "pd-5", "si-02": "pd-1", "si-03": "pd-9",
  "pt-01": "pt-1", "pt-02": "pt-6", "pt-03": "pt-5", "pt-04": "pt-4", "pt-05": "pt-5", "pt-06": "pt-5"
};
// ==================== Estudos · Dados ====================
// Um documento do Firestore (doc 12) guarda o andamento do edital, as sessões
// de estudo, o caderno de erros, o radar de concursos e os materiais. O texto
// do edital fica em 02-edital-anpd.js.
//
// A Biblioteca anterior (doc 10) não é mais escrita: fica intacta na nuvem,
// entra nos backups e é copiada para cá uma única vez (estMigrate).
//
// Listas planas com `id` em cada item (nada de lista dentro de lista): é assim
// que a junção de dois aparelhos (27-offline-merge.js) acha cada um.
//
// ATENÇÃO À ORDEM: estState é montado ao carregar; o que o normalizador usa
// precisa estar declarado antes dele.
const BIB_ROW_ID = 10;                 // Biblioteca anterior (arquivada)
const BIB_STORAGE_KEY = "ritmo-biblioteca-v1";
const EST_ROW_ID = 12;
const EST_STORAGE_KEY = "ritmo-estudos-v3";
const EST_FOCUS_KEY = "ritmo-foco-v1"; // cronômetro em andamento (só neste aparelho)
const EST_STATUS = { nao: "Não iniciado", andamento: "Em andamento", estudado: "Estudado", revisado: "Revisado" };
const EST_CONTEST_STATUS = { previsto: "Previsto", edital: "Edital publicado", inscricoes: "Inscrições abertas", prova: "Prova marcada", nomeacao: "Aguardando nomeação" };
const EST_REVIEW_DAYS = [1, 7, 30];
const EST_DEFAULT_SETTINGS = { minMinutes: 30, newMinutes: 120, reviewMinutes: 60, weekHours: 21, longMinutes: 240, longDays: [], restDays: [] };
const EST_PLAN_START = "2026-12-28"; // primeiro dia do cronograma dos cursos

const EST_SEED = 1;
const EST_START_DATE = "2026-12-22"; // o plano começa no dia seguinte ao aniversário dela
// Datas do Anexo I que importam para quem concorre como pessoa preta ou parda.
const EST_PPP_DATES = [
  ["anpd-foto", "Conferir se a foto foi aceita (reenvio até 27/01)", "2027-01-26"],
  ["anpd-rec", "Recursos das questões e do gabarito (até 23/04)", "2027-04-22"],
  ["anpd-conv", "Convocação para a heteroidentificação", "2027-06-04"],
  ["anpd-het", "Heteroidentificação presencial", "2027-06-13"],
  ["anpd-hetres", "Resultado provisório da heteroidentificação", "2027-06-25"],
  ["anpd-hetrec", "Recurso da heteroidentificação (até 29/06)", "2027-06-28"],
  ["anpd-hetfim", "Resultado final da heteroidentificação", "2027-07-12"]
];
// O que fazer em cada data (pelo id). O texto fica no código, como o do edital.
const EST_DATE_TIPS = {
  "anpd-ini": "Na inscrição, marque que quer concorrer às vagas reservadas e autodeclare-se preta ou parda (item 5.2.2.1). Envie a sua foto: só cabeça descoberta e ombros, tirada nos 6 meses anteriores a 21/12/2026 (item 6.4.4). O edital não pede documento de raça na inscrição. Se for pedir isenção da taxa, o prazo é o mesmo da inscrição.",
  "anpd-fim": "Até as 18h (Brasília). Confira se a opção pela vaga reservada está marcada: depois desse prazo não dá para incluir.",
  "anpd-foto": "Na Área do Candidato. Se a foto for recusada, envie outra até 27/01 às 18h.",
  "anpd-pag": "R$ 160 pela Área do Candidato (Pix, cartão ou carteira digital). Sem pagamento ou isenção, a inscrição não vale.",
  "anpd-conv": "Só para quem passar nas objetivas. Leia o edital de convocação: horário e local.",
  "anpd-het": "Presencial, sem segunda chamada. Leve o documento de identidade original e chegue antes do horário. A banca avalia só as características físicas na hora (documentos antigos não contam) e a sessão é filmada.",
  "anpd-hetrec": "Se a autodeclaração não for confirmada, o recurso é nos dias 28 e 29/06, até as 18h."
};

function estDefaultContests() {
  const date = (id, label, d) => ({ id, label, date: d });
  const c = (id, name, status, link, dates, notes) => ({ id, name, status, link, dates: dates || [], notes: notes || "" });
  return [
    c("anpd", "ANPD · Especialista em Regulação (Direito)", "edital", EDITAL_LINK, [
      date("anpd-ini", "Abrem as inscrições", "2026-12-28"),
      date("anpd-fim", "Fim das inscrições", "2027-01-25"),
      date("anpd-pag", "Último dia para pagar a inscrição", "2027-02-19"),
      date("anpd-loc", "Edital com os locais de prova", "2027-04-02"),
      date("anpd-prova", "Provas objetivas e discursiva", EDITAL_EXAM_DATE),
      date("anpd-res", "Resultado das objetivas", "2027-05-19"),
      ...EST_PPP_DATES.map((x) => date(...x))
    ].sort((a, b) => a.date.localeCompare(b.date)), "Cebraspe: um erro anula um acerto. Datas do Anexo I do edital nº 1/2026, sujeitas a alteração."),
    c("tcesp", "TCE-SP · Auditor de Controle Externo (Direito)", "previsto", ""),
    c("agu", "AGU", "previsto", ""),
    c("pira", "Piracicaba · Procurador Jurídico", "nomeacao", ""),
    c("niteroi", "PGM Niterói · Técnico de Procuradoria", "nomeacao", "")
  ];
}

function estEmpty() {
  return { version: 1, seed: EST_SEED, startDate: EST_START_DATE, migrated: "", examDate: EDITAL_EXAM_DATE, settings: { ...EST_DEFAULT_SETTINGS, longDays: [], restDays: [] }, plan: { start: EST_PLAN_START, done: [] }, weights: {}, subjects: [], sessions: [], errors: [], contests: estDefaultContests(), materials: [] };
}

function normalizeEst(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const list = (v) => (Array.isArray(v) ? v : []);
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const num = (v, min, max, dflt) => { const n = Number(v); return v !== "" && v != null && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : dflt; };
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const url = (v) => (/^https?:\/\//i.test(String(v || "").trim()) ? str(String(v).trim(), 600) : "");
  const pick = (v, map, dflt) => (Object.prototype.hasOwnProperty.call(map, v) ? v : dflt);
  const uniq = (arr) => { const seen = new Set(); return arr.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))); };
  const subjectId = (v) => (EDITAL_SUBJECT_BY_ID.has(v) ? v : "");

  const s = r.settings || {};
  const d = EST_DEFAULT_SETTINGS;
  const settings = {
    minMinutes: num(s.minMinutes, 5, 600, d.minMinutes),
    newMinutes: num(s.newMinutes, 0, 600, d.newMinutes),
    reviewMinutes: num(s.reviewMinutes, 0, 600, d.reviewMinutes),
    weekHours: num(s.weekHours, 1, 100, d.weekHours),
    longMinutes: num(s.longMinutes, 30, 900, d.longMinutes),
    longDays: [...new Set(list(s.longDays).map(Number).filter((x) => x >= 0 && x <= 6))].slice(0, 2),
    restDays: [...new Set(list(s.restDays).map(Number).filter((x) => x >= 0 && x <= 6))].slice(0, 6)
  };
  const p = r.plan || {};
  const plan = {
    start: iso(p.start) || EST_PLAN_START,
    done: uniq(list(p.done).map((x) => ({ id: str(x && x.id, 40), date: iso(x && x.date) || today() })).filter((x) => /^(\w+:[svg]?[\d.]+|disc:[\d-]+)$/.test(x.id)))
  };
  const weights = {};
  EDITAL_DISCIPLINES.forEach((disc) => {
    const w = num(r.weights && r.weights[disc.id], 1, 500, 0);
    if (w) weights[disc.id] = w;
  });

  const contests = Array.isArray(r.contests) ? uniq(r.contests.map((x) => ({
      id: str(x && x.id, 60) || makeId(),
      name: str(x && x.name, 160).trim(),
      status: pick(x && x.status, EST_CONTEST_STATUS, "previsto"),
      link: url(x && x.link),
      notes: str(x && x.notes, 4000),
      dates: uniq(list(x && x.dates).slice(0, 40).map((v) => ({ id: str(v && v.id, 60) || makeId(), label: str(v && v.label, 120), date: iso(v && v.date) })).filter((v) => v.date))
    })).filter((x) => x.name)) : estDefaultContests();
  // Quem já tinha os estudos salvos ganha as datas novas uma vez só: depois
  // disso, uma data excluída não volta.
  const seed = num(r.seed, 0, EST_SEED, 0);
  const anpd = contests.find((c) => c.id === "anpd");
  if (seed < 1 && anpd) {
    EST_PPP_DATES.forEach(([id, label, date]) => { if (!anpd.dates.some((v) => v.id === id)) anpd.dates.push({ id, label, date }); });
  }

  return {
    version: 1,
    seed: EST_SEED,
    startDate: seed < 1 ? EST_START_DATE : iso(r.startDate),
    migrated: str(r.migrated, 20),
    examDate: iso(r.examDate) || EDITAL_EXAM_DATE,
    settings,
    plan,
    weights,
    subjects: uniq(list(r.subjects).map((x) => ({
      id: subjectId(x && x.id),
      status: pick(x && x.status, EST_STATUS, "nao"),
      studiedAt: iso(x && x.studiedAt),
      doneSubs: [...new Set(list(x && x.doneSubs).map((v) => str(v, 10)))],
      reviews: uniq(list(x && x.reviews).map((v) => ({ id: str(v && v.id, 10), days: num(v && v.days, 0, 999, 0), due: iso(v && v.due), done: iso(v && v.done) })).filter((v) => v.id && v.due))
    })).filter((x) => x.id)),
    sessions: uniq(list(r.sessions).slice(-4000).map((x) => {
      const questions = num(x && x.questions, 0, 100000, 0);
      return {
        id: str(x && x.id, 100) || makeId(),
        date: iso(x && x.date) || today(),
        subjectId: subjectId(x && x.subjectId),
        free: str(x && x.free, 240),
        kind: x && x.kind === "revisao" ? "revisao" : "novo",
        minutes: num(x && x.minutes, 0, 1440, 0),
        questions,
        correct: Math.min(questions, num(x && x.correct, 0, 100000, 0)),
        note: str(x && x.note, 2000),
        createdAt: num(x && x.createdAt, 0, 9e15, Date.now())
      };
    })),
    errors: uniq(list(r.errors).slice(-4000).map((x) => ({
      id: str(x && x.id, 100) || makeId(),
      disciplineId: EDITAL_DISCIPLINE_BY_ID.has(x && x.disciplineId) ? x.disciplineId : "pd",
      subjectId: subjectId(x && x.subjectId),
      statement: str(x && x.statement, 3000),
      mistake: str(x && x.mistake, 2000),
      rule: str(x && x.rule, 2000),
      createdAt: iso(x && x.createdAt) || today(),
      stage: num(x && x.stage, 0, EST_REVIEW_DAYS.length, 0),
      due: iso(x && x.due),
      history: uniq(list(x && x.history).slice(-60).map((h) => ({ id: str(h && h.id, 60), date: iso(h && h.date), ok: Boolean(h && h.ok) })).filter((h) => h.id && h.date))
    })).filter((x) => x.statement || x.rule)),
    contests,
    materials: uniq(list(r.materials).slice(-2000).map((x) => ({
      id: str(x && x.id, 140) || makeId(),
      subjectId: subjectId(x && x.subjectId),
      title: str(x && x.title, 300).trim(),
      url: url(x && x.url),
      note: str(x && x.note, 600),
      archived: Boolean(x && x.archived),
      createdAt: iso(x && x.createdAt) || today()
    })).filter((x) => x.title))
  };
}

let estState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(EST_STORAGE_KEY) || "null");
    if (stored) return normalizeEst(stored);
  } catch {}
  return estEmpty();
})();

function saveEst() {
  estState = normalizeEst(estState);
  try { localStorage.setItem(EST_STORAGE_KEY, JSON.stringify(estState)); }
  catch (e) { console.warn("localStorage dos estudos cheio:", e); }
  syncEstToCloud();
}
function syncEstToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!estHydrated) return deferCloudWrite(EST_ROW_ID);
  fsSet(EST_ROW_ID, estState).catch((error) => console.warn("Estudos sync error:", error));
}
function applyEstRemote(data) {
  estHydrated = true;
  if (!data) return;
  if (isTypingNow()) { retryRemoteApplyLater("est", () => applyEstRemote(data)); return; }
  estState = normalizeEst(data);
  try { localStorage.setItem(EST_STORAGE_KEY, JSON.stringify(estState)); } catch {}
  estAfterChange();
  setTimeout(() => estMigrate(), 0);
}
function listenToEst() {
  if (!fsDb) return;
  return fsWatch(EST_ROW_ID, (data) => {
    if (data) applyEstRemote(data);
    else { estHydrated = true; estMigrate(); }
  });
}
/* ============================= SENHAS (cofre) ============================= */
// Criptografia de ponta a ponta. Cada senha é cifrada NESTE aparelho com uma
// chave derivada da senha mestra (PBKDF2-SHA256, 600 mil iterações → AES-GCM
// de 256 bits). Firestore, localStorage e backups diários só recebem texto
// cifrado. A senha mestra e a chave ficam só na memória enquanto o cofre está
// aberto; sem a senha mestra ninguém — nem o Ritmo, nem o Google — abre o
// cofre, e por isso ela também não pode ser recuperada.
const VAULT_ROW_ID = 7;
const VAULT_ITERATIONS = 600000;
const VAULT_AUTOLOCK_MS = 5 * 60 * 1000;
const VAULT_HIDDEN_LOCK_MS = 60 * 1000;
const VAULT_CHECK_TEXT = "ritmo-cofre-ok";
let vaultState = null;      // { v, salt, iterations, check, items: [{ id, iv, ct, updatedAt }] } ou null
let vaultKey = null;        // CryptoKey (não exportável) enquanto o cofre está aberto
let vaultItems = [];        // itens decifrados, só em memória
let vaultLockTimer = null;
let vaultHiddenAt = 0;
let vaultQuery = "";
let vaultEditingId = null;
let vaultBusy = false;
let vaultRevealed = new Set();
let vaultClipboardTimer = null;

function vaultStorageKey() {
  return "ritmo-vault-v1:" + (authUser ? authUser.uid : "anon");
}
function normalizeVault(raw) {
  if (!raw || typeof raw !== "object") return null;
  const b64ok = (v) => typeof v === "string" && /^[A-Za-z0-9+/=]+$/.test(v) && v.length <= 200000;
  const box = (b) => (b && b64ok(b.iv) && b64ok(b.ct) ? { iv: b.iv, ct: b.ct } : null);
  const check = box(raw.check);
  if (!b64ok(raw.salt) || !check) return null;
  return {
    v: 1,
    salt: raw.salt,
    iterations: Math.max(100000, Math.min(5000000, Math.round(Number(raw.iterations) || VAULT_ITERATIONS))),
    check,
    items: (Array.isArray(raw.items) ? raw.items : []).map((i) => {
      const b = box(i);
      return b && i.id ? { id: String(i.id).slice(0, 80), ...b, updatedAt: Number(i.updatedAt) || 0 } : null;
    }).filter(Boolean),
    createdAt: Number(raw.createdAt) || 0
  };
}
function loadLocalVault() {
  try { return normalizeVault(JSON.parse(localStorage.getItem(vaultStorageKey()) || "null")); } catch { return null; }
}

// ---- Criptografia (Web Crypto) ----
const vaultB64 = (bytes) => { let s = ""; new Uint8Array(bytes).forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };
const vaultUnB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
async function vaultDeriveKey(password, saltB64, iterations) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: vaultUnB64(saltB64), iterations, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
  );
}
// `bind` amarra o texto cifrado ao id do item: não dá para trocar um item
// cifrado de lugar com outro sem a decifragem falhar.
async function vaultEncrypt(key, value, bind) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(bind) }, key, new TextEncoder().encode(JSON.stringify(value)));
  return { iv: vaultB64(iv), ct: vaultB64(ct) };
}
async function vaultDecrypt(key, box, bind) {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: vaultUnB64(box.iv), additionalData: new TextEncoder().encode(bind) }, key, vaultUnB64(box.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
function vaultCryptoAvailable() {
  return Boolean(window.crypto && crypto.subtle && window.isSecureContext !== false);
}

// ---- Estado / sincronização ----
function saveVault() {
  if (!vaultState) return;
  try { localStorage.setItem(vaultStorageKey(), JSON.stringify(vaultState)); } catch (e) { console.warn("localStorage cofre:", e); }
  syncVaultToCloud();
}
function syncVaultToCloud() {
  if (!passwordReady || !fsDb || !vaultState) return;
  if (!vaultHydrated) return deferCloudWrite(VAULT_ROW_ID);
  fsSet(VAULT_ROW_ID, vaultState).catch((error) => console.warn("Vault sync error:", error));
}
async function applyVaultRemote(data) {
  vaultHydrated = true;
  const incoming = normalizeVault(data);
  if (!incoming) { if (currentView === "vault") renderVault(); return; }
  if (isTypingNow() && vaultKey) { retryRemoteApplyLater("vault", () => applyVaultRemote(data)); return; }
  const saltChanged = vaultState && vaultState.salt !== incoming.salt;
  vaultState = incoming;
  try { localStorage.setItem(vaultStorageKey(), JSON.stringify(vaultState)); } catch {}
  if (vaultKey && saltChanged) {
    lockVault("A senha mestra foi trocada em outro aparelho. Abra o cofre com a senha nova.");
    return;
  }
  if (vaultKey) await vaultDecryptAll();
  if (currentView === "vault") renderVault();
}
function listenToVault() {
  if (!fsDb) return;
  vaultState = loadLocalVault();
  return fsWatch(VAULT_ROW_ID, (data) => {
    if (data) applyVaultRemote(data);
    else vaultHydrated = true;
  });
}

// ---- Abrir / trancar ----
async function vaultDecryptAll() {
  const out = [];
  for (const box of vaultState ? vaultState.items : []) {
    try {
      const plain = await vaultDecrypt(vaultKey, box, box.id);
      out.push({ ...plain, id: box.id, updatedAt: box.updatedAt });
    } catch {
      out.push({ id: box.id, broken: true, updatedAt: box.updatedAt });
    }
  }
  vaultItems = out;
}
async function vaultCheckPassword(master) {
  const key = await vaultDeriveKey(master, vaultState.salt, vaultState.iterations);
  try {
    return (await vaultDecrypt(key, vaultState.check, "check")) === VAULT_CHECK_TEXT ? key : null;
  } catch {
    return null;
  }
}
function armVaultAutolock() {
  clearTimeout(vaultLockTimer);
  if (vaultKey) vaultLockTimer = setTimeout(() => lockVault("O cofre foi trancado por inatividade."), VAULT_AUTOLOCK_MS);
}
function lockVault(message) {
  const wasOpen = Boolean(vaultKey);
  vaultKey = null;
  vaultItems = [];
  vaultRevealed = new Set();
  vaultQuery = "";
  clearTimeout(vaultLockTimer);
  closeVaultItemModal();
  closeVaultMasterModal();
  if (currentView === "vault") renderVault();
  if (wasOpen && message) showToast(message);
}
// Chamado ao sair da conta ou trocar de conta.
function resetVaultForAccount() {
  lockVault();
  vaultState = null;
}
document.addEventListener("visibilitychange", () => {
  if (!vaultKey) return;
  if (document.visibilityState === "hidden") vaultHiddenAt = Date.now();
  else if (vaultHiddenAt && Date.now() - vaultHiddenAt > VAULT_HIDDEN_LOCK_MS) lockVault("O cofre foi trancado enquanto o app estava em segundo plano.");
});

// ---- Senhas: geração e força ----
function generateVaultPassword(length = 20) {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%&*-_=+?"];
  const all = sets.join("");
  const pick = (chars) => {
    // Amostragem por rejeição: sem viés para nenhum caractere.
    const limit = 256 - (256 % chars.length);
    const buf = new Uint8Array(1);
    do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
    return chars[buf[0] % chars.length];
  };
  const out = sets.map(pick);
  while (out.length < length) out.push(pick(all));
  for (let i = out.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join("");
}
function vaultStrength(password) {
  const p = String(password || "");
  if (!p) return { score: 0, label: "" };
  let pool = 0;
  if (/[a-z]/.test(p)) pool += 26;
  if (/[A-Z]/.test(p)) pool += 26;
  if (/\d/.test(p)) pool += 10;
  if (/[^A-Za-z0-9]/.test(p)) pool += 20;
  const bits = p.length * Math.log2(Math.max(pool, 1));
  if (bits < 40) return { score: 1, label: "Fraca" };
  if (bits < 60) return { score: 2, label: "Razoável" };
  if (bits < 80) return { score: 3, label: "Boa" };
  return { score: 4, label: "Forte" };
}

// ---- Tela ----
function vaultHost(url) {
  try { return new URL(/^https?:\/\//i.test(url) ? url : "https://" + url).hostname.replace(/^www\./, ""); } catch { return ""; }
}
function renderVault() {
  const wrap = $("#vaultSection");
  if (!wrap) return;
  if (!vaultCryptoAvailable()) {
    wrap.innerHTML = `<div class="vault-card vault-center"><h2>Senhas</h2><p>Este navegador não oferece a criptografia necessária para o cofre. Abra o Ritmo pelo endereço https://meuritmo.web.app.</p></div>`;
    return;
  }
  if (!vaultState && !vaultHydrated) {
    wrap.innerHTML = `<div class="vault-card vault-center"><p class="vault-muted">Carregando o cofre…</p></div>`;
    return;
  }
  if (!vaultState) {
    wrap.innerHTML = `
      <div class="vault-card vault-center">
        <div class="vault-lock-icon" aria-hidden="true">🔐</div>
        <h2>Crie seu cofre de senhas</h2>
        <ul class="vault-facts">
          <li>As senhas são <b>cifradas neste aparelho</b> antes de ir para a nuvem. Nos servidores e nos backups só fica texto embaralhado.</li>
          <li>Para abrir o cofre você usa uma <b>senha mestra</b>, diferente da senha de entrar no Ritmo.</li>
          <li><b>A senha mestra não pode ser recuperada.</b> Se você esquecer, as senhas guardadas se perdem. Anote-a num lugar seguro, fora do celular.</li>
        </ul>
        <form id="vaultSetupForm" class="vault-form" autocomplete="off">
          <label>Senha mestra<input type="password" name="master" minlength="10" required autocomplete="new-password" placeholder="Pelo menos 10 caracteres" /></label>
          <p class="vault-strength" id="vaultSetupStrength" aria-live="polite"></p>
          <label>Repita a senha mestra<input type="password" name="confirm" minlength="10" required autocomplete="new-password" /></label>
          <label class="vault-ack"><input type="checkbox" name="ack" required /> <span>Entendo que, se eu esquecer a senha mestra, ninguém consegue recuperar as senhas guardadas.</span></label>
          <button type="submit" class="primary-button vault-primary">Criar cofre</button>
        </form>
      </div>`;
    return;
  }
  if (!vaultKey) {
    wrap.innerHTML = `
      <div class="vault-card vault-center">
        <div class="vault-lock-icon" aria-hidden="true">🔒</div>
        <h2>Cofre trancado</h2>
        <p class="vault-muted">${vaultState.items.length} ${vaultState.items.length === 1 ? "senha guardada" : "senhas guardadas"}. Digite a senha mestra para abrir.</p>
        <form id="vaultUnlockForm" class="vault-form" autocomplete="off">
          <label>Senha mestra<input type="password" name="master" required autocomplete="current-password" /></label>
          <button type="submit" class="primary-button vault-primary">${vaultBusy ? "Abrindo…" : "Abrir cofre"}</button>
          <p class="vault-error" id="vaultUnlockError" role="alert"></p>
        </form>
        <button type="button" class="vault-link" data-vault="forgot">Esqueci a senha mestra</button>
      </div>`;
    setTimeout(() => $("#vaultUnlockForm input[name='master']")?.focus(), 30);
    return;
  }

  const q = vaultQuery.trim().toLowerCase();
  const items = vaultItems
    .filter((i) => !q || i.broken || [i.title, i.username, i.url, i.notes].some((v) => String(v || "").toLowerCase().includes(q)))
    .sort((a, b) => String(a.title || "~").localeCompare(String(b.title || "~"), "pt-BR"));
  const row = (i) => {
    if (i.broken) {
      return `<li class="vault-item broken"><div class="vault-item-main"><strong>Item que não abre</strong><small>Cifrado com outra senha mestra (provavelmente trocada em outro aparelho).</small></div>
        <div class="vault-item-tools"><button type="button" class="vault-link danger" data-vault="delete-broken" data-id="${escapeHtml(i.id)}">Excluir</button></div></li>`;
    }
    const host = vaultHost(i.url || "");
    const shown = vaultRevealed.has(i.id);
    return `<li class="vault-item">
      <div class="vault-avatar" aria-hidden="true">${escapeHtml((i.title || "?").trim().charAt(0).toUpperCase() || "?")}</div>
      <div class="vault-item-main">
        <strong>${escapeHtml(i.title || "Sem nome")}</strong>
        <small>${[i.username, host].filter(Boolean).map(escapeHtml).join(" · ") || "&nbsp;"}</small>
        ${shown ? `<code class="vault-reveal">${escapeHtml(i.password || "")}</code>` : ""}
      </div>
      <div class="vault-item-tools">
        ${i.username ? `<button type="button" class="vault-chip" data-vault="copy-user" data-id="${escapeHtml(i.id)}">Copiar usuário</button>` : ""}
        ${i.password ? `<button type="button" class="vault-chip strong" data-vault="copy-pass" data-id="${escapeHtml(i.id)}">Copiar senha</button>
        <button type="button" class="vault-chip" data-vault="reveal" data-id="${escapeHtml(i.id)}" aria-pressed="${shown}">${shown ? "Ocultar" : "Mostrar"}</button>` : ""}
        ${i.url && host ? `<a class="vault-chip" href="${escapeHtml(/^https?:\/\//i.test(i.url) ? i.url : "https://" + i.url)}" target="_blank" rel="noopener noreferrer">Abrir site</a>` : ""}
        <button type="button" class="vault-chip" data-vault="edit" data-id="${escapeHtml(i.id)}">Editar</button>
      </div>
    </li>`;
  };
  wrap.innerHTML = `
    <div class="vault-head">
      <div><h2>Senhas</h2><p class="vault-muted">🔓 Cofre aberto · tranca sozinho após 5 min sem uso</p></div>
      <div class="vault-head-actions">
        <button type="button" class="secondary-button" data-vault="master">Trocar senha mestra</button>
        <button type="button" class="secondary-button" data-vault="lock">🔒 Trancar</button>
        <button type="button" class="primary-button vault-primary" data-vault="new">+ Nova senha</button>
      </div>
    </div>
    <div class="vault-search"><span aria-hidden="true">🔎</span><input type="search" id="vaultSearch" placeholder="Buscar por nome, usuário ou site" value="${escapeHtml(vaultQuery)}" autocomplete="off" /></div>
    ${vaultItems.length
      ? (items.length ? `<ul class="vault-list">${items.map(row).join("")}</ul>` : `<p class="vault-muted vault-empty">Nada encontrado para "${escapeHtml(vaultQuery)}".</p>`)
      : `<div class="vault-card vault-center"><p><b>Nenhuma senha guardada ainda.</b></p><p class="vault-muted">Toque em "+ Nova senha". Se quiser, o Ritmo gera uma senha forte para você.</p></div>`}`;
}

// ---- Itens ----
function openVaultItemModal(item) {
  const f = $("#vaultItemForm");
  if (!f || !vaultKey) return;
  vaultEditingId = item ? item.id : null;
  $("#vaultItemTitle").textContent = item ? "Editar senha" : "Nova senha";
  f.elements.namedItem("title").value = item ? item.title || "" : "";
  f.elements.namedItem("username").value = item ? item.username || "" : "";
  f.elements.namedItem("password").value = item ? item.password || "" : "";
  f.elements.namedItem("password").type = "password";
  $("#vaultTogglePass").textContent = "Mostrar";
  f.elements.namedItem("url").value = item ? item.url || "" : "";
  f.elements.namedItem("notes").value = item ? item.notes || "" : "";
  $("#vaultItemDelete").classList.toggle("hidden", !item);
  updateVaultItemStrength();
  $("#vaultItemBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("title").focus(), 30);
}
function closeVaultItemModal() {
  $("#vaultItemBackdrop")?.classList.add("hidden");
  const f = $("#vaultItemForm");
  if (f) f.reset();
  vaultEditingId = null;
}
function updateVaultItemStrength() {
  const f = $("#vaultItemForm");
  const s = vaultStrength(f ? f.elements.namedItem("password").value : "");
  const el = $("#vaultItemStrength");
  if (el) { el.textContent = s.label ? "Força: " + s.label : ""; el.dataset.score = s.score; }
}
async function submitVaultItem(event) {
  event.preventDefault();
  if (!vaultKey || !vaultState) return;
  const f = event.currentTarget;
  const get = (n) => f.elements.namedItem(n).value;
  const plain = {
    title: get("title").trim().slice(0, 120),
    username: get("username").trim().slice(0, 200),
    password: get("password").slice(0, 500),
    url: get("url").trim().slice(0, 500),
    notes: get("notes").slice(0, 2000)
  };
  if (!plain.title) return;
  const id = vaultEditingId || makeId();
  const box = await vaultEncrypt(vaultKey, plain, id);
  const entry = { id, ...box, updatedAt: Date.now() };
  vaultState.items = vaultState.items.filter((i) => i.id !== id).concat(entry);
  vaultItems = vaultItems.filter((i) => i.id !== id).concat({ ...plain, id, updatedAt: entry.updatedAt });
  saveVault();
  closeVaultItemModal();
  renderVault();
  showToast("Senha guardada no cofre.");
}
function deleteVaultItem(id) {
  const item = vaultItems.find((i) => i.id === id);
  if (!confirm(`Excluir "${(item && item.title) || "este item"}" do cofre? Não dá para desfazer.`)) return;
  vaultState.items = vaultState.items.filter((i) => i.id !== id);
  vaultItems = vaultItems.filter((i) => i.id !== id);
  saveVault();
  closeVaultItemModal();
  renderVault();
}
async function copyVaultValue(text, what) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    showToast("Não foi possível copiar neste navegador.");
    return;
  }
  clearTimeout(vaultClipboardTimer);
  if (what === "senha") {
    // Limpa a área de transferência depois de 30 s (se o app ainda estiver em primeiro plano).
    vaultClipboardTimer = setTimeout(() => { navigator.clipboard.writeText("").catch(() => {}); }, 30000);
    showToast("Senha copiada. A área de transferência é limpa em 30 segundos.");
  } else {
    showToast("Usuário copiado.");
  }
}

// ---- Senha mestra ----
function openVaultMasterModal() {
  const f = $("#vaultMasterForm");
  if (!f || !vaultKey) return;
  f.reset();
  $("#vaultMasterError").textContent = "";
  $("#vaultMasterBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("current").focus(), 30);
}
function closeVaultMasterModal() {
  $("#vaultMasterBackdrop")?.classList.add("hidden");
  $("#vaultMasterForm")?.reset();
}
async function submitVaultMaster(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const current = f.elements.namedItem("current").value;
  const next = f.elements.namedItem("next").value;
  const confirmNext = f.elements.namedItem("confirm").value;
  const error = $("#vaultMasterError");
  if (next.length < 10) { error.textContent = "A senha mestra nova precisa ter pelo menos 10 caracteres."; return; }
  if (next !== confirmNext) { error.textContent = "A confirmação não bate com a senha nova."; return; }
  const button = f.querySelector("button[type='submit']");
  button.disabled = true;
  error.textContent = "Conferindo…";
  try {
    if (!(await vaultCheckPassword(current))) { error.textContent = "A senha mestra atual está errada."; return; }
    const salt = vaultB64(crypto.getRandomValues(new Uint8Array(16)));
    const key = await vaultDeriveKey(next, salt, VAULT_ITERATIONS);
    const items = [];
    for (const item of vaultItems) {
      if (item.broken) { const old = vaultState.items.find((b) => b.id === item.id); if (old) items.push(old); continue; }
      const { id, updatedAt, broken, ...plain } = item;
      items.push({ id, ...(await vaultEncrypt(key, plain, id)), updatedAt: Date.now() });
    }
    vaultState = { ...vaultState, salt, iterations: VAULT_ITERATIONS, check: await vaultEncrypt(key, VAULT_CHECK_TEXT, "check"), items };
    vaultKey = key;
    await vaultDecryptAll();
    saveVault();
    closeVaultMasterModal();
    renderVault();
    showToast("Senha mestra trocada. Use a nova para abrir o cofre nos outros aparelhos.");
  } finally {
    button.disabled = false;
  }
}

function initVault() {
  const wrap = $("#vaultSection");
  if (!wrap) return;
  wrap.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.id === "vaultSetupForm") {
      event.preventDefault();
      const master = form.elements.namedItem("master").value;
      if (master.length < 10) return showToast("A senha mestra precisa ter pelo menos 10 caracteres.");
      if (master !== form.elements.namedItem("confirm").value) return showToast("As duas senhas mestras não são iguais.");
      if (!vaultHydrated || vaultState) return renderVault(); // não cria por cima de um cofre que já existe na nuvem
      const button = form.querySelector("button[type='submit']");
      button.disabled = true;
      button.textContent = "Criando…";
      const salt = vaultB64(crypto.getRandomValues(new Uint8Array(16)));
      const key = await vaultDeriveKey(master, salt, VAULT_ITERATIONS);
      vaultState = { v: 1, salt, iterations: VAULT_ITERATIONS, check: await vaultEncrypt(key, VAULT_CHECK_TEXT, "check"), items: [], createdAt: Date.now() };
      vaultKey = key;
      vaultItems = [];
      saveVault();
      armVaultAutolock();
      renderVault();
      showToast("Cofre criado. Guarde a senha mestra em um lugar seguro.");
      return;
    }
    if (form.id === "vaultUnlockForm") {
      event.preventDefault();
      if (vaultBusy) return;
      const master = form.elements.namedItem("master").value;
      vaultBusy = true;
      const button = form.querySelector("button[type='submit']");
      button.disabled = true;
      button.textContent = "Abrindo…";
      try {
        const key = await vaultCheckPassword(master);
        if (!key) {
          $("#vaultUnlockError").textContent = "Senha mestra incorreta.";
          form.elements.namedItem("master").select();
          return;
        }
        vaultKey = key;
        await vaultDecryptAll();
        armVaultAutolock();
        renderVault();
      } finally {
        vaultBusy = false;
        if (!vaultKey) { button.disabled = false; button.textContent = "Abrir cofre"; }
      }
    }
  });
  wrap.addEventListener("input", (event) => {
    if (event.target.id === "vaultSearch") {
      vaultQuery = event.target.value;
      const pos = event.target.selectionStart;
      renderVault();
      const input = $("#vaultSearch");
      if (input) { input.focus(); input.setSelectionRange(pos, pos); }
    }
    if (event.target.closest("#vaultSetupForm") && event.target.name === "master") {
      const s = vaultStrength(event.target.value);
      const el = $("#vaultSetupStrength");
      if (el) { el.textContent = s.label ? "Força: " + s.label : ""; el.dataset.score = s.score; }
    }
  });
  wrap.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-vault]");
    if (!btn) return;
    const action = btn.dataset.vault;
    const item = vaultItems.find((i) => i.id === btn.dataset.id);
    if (action === "lock") return lockVault("Cofre trancado.");
    if (action === "new") return openVaultItemModal(null);
    if (action === "master") return openVaultMasterModal();
    if (action === "edit" && item) return openVaultItemModal(item);
    if (action === "copy-user" && item) return copyVaultValue(item.username, "usuário");
    if (action === "copy-pass" && item) return copyVaultValue(item.password, "senha");
    if (action === "reveal" && item) {
      if (vaultRevealed.has(item.id)) vaultRevealed.delete(item.id); else vaultRevealed.add(item.id);
      renderVault();
      if (vaultRevealed.has(item.id)) setTimeout(() => { if (vaultRevealed.delete(item.id) && currentView === "vault") renderVault(); }, 20000);
      return;
    }
    if (action === "delete-broken") return deleteVaultItem(btn.dataset.id);
    if (action === "forgot") {
      const typed = prompt("Sem a senha mestra não existe forma de abrir o cofre — nem pelo Ritmo.\n\nSe quiser APAGAR o cofre inteiro e criar outro do zero, digite APAGAR:");
      if (typed !== "APAGAR") return;
      vaultState = null;
      vaultItems = [];
      try { localStorage.removeItem(vaultStorageKey()); } catch {}
      if (fsDb && authUser && vaultHydrated) fsSet(VAULT_ROW_ID, null).catch((e) => console.warn("Vault reset:", e));
      renderVault();
      showToast("Cofre apagado. Crie uma senha mestra nova.");
    }
  });
  // Qualquer uso da tela adia o trancamento automático.
  ["pointerdown", "keydown"].forEach((type) => document.addEventListener(type, () => { if (vaultKey && currentView === "vault") armVaultAutolock(); }, true));

  $("#vaultItemForm")?.addEventListener("submit", submitVaultItem);
  $("#vaultItemForm")?.addEventListener("input", (event) => { if (event.target.name === "password") updateVaultItemStrength(); });
  $("#vaultItemClose")?.addEventListener("click", closeVaultItemModal);
  $("#vaultItemCancel")?.addEventListener("click", closeVaultItemModal);
  $("#vaultItemDelete")?.addEventListener("click", () => { if (vaultEditingId) deleteVaultItem(vaultEditingId); });
  $("#vaultItemBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeVaultItemModal(); });
  $("#vaultTogglePass")?.addEventListener("click", () => {
    const input = $("#vaultItemForm").elements.namedItem("password");
    input.type = input.type === "password" ? "text" : "password";
    $("#vaultTogglePass").textContent = input.type === "password" ? "Mostrar" : "Ocultar";
  });
  $("#vaultGenerate")?.addEventListener("click", () => {
    const input = $("#vaultItemForm").elements.namedItem("password");
    if (input.value && !confirm("Substituir a senha atual por uma nova gerada?")) return;
    input.value = generateVaultPassword(20);
    input.type = "text";
    $("#vaultTogglePass").textContent = "Ocultar";
    updateVaultItemStrength();
  });
  $("#vaultMasterForm")?.addEventListener("submit", submitVaultMaster);
  $("#vaultMasterClose")?.addEventListener("click", closeVaultMasterModal);
  $("#vaultMasterCancel")?.addEventListener("click", closeVaultMasterModal);
  $("#vaultMasterBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeVaultMasterModal(); });
}

/* ============================= LEITURAS ============================= */
// Controle de leituras: livros que estou lendo, os que quero ler, os lidos e os
// que deixei de lado. Em cada livro em andamento a pessoa anota até onde leu;
// cada anotação fica num registro por dia (`log`), e dele saem o ritmo
// (páginas por dia), a previsão de quando o livro acaba, a sequência de dias
// lendo e as páginas lidas no mês e no ano. Há meta de livros por ano e um
// espaço para guardar trechos marcantes.
//
// Um documento só no Firestore (READING_ROW_ID), sincronizado como as Listas e
// incluído no backup diário. O registro do dia usa a data como id, então o mesmo
// dia anotado em dois aparelhos se junta em vez de duplicar.
const READING_STORAGE_KEY = "ritmo-leituras-v1";
const READING_ROW_ID = 13;
const READING_STATUSES = [
  { id: "lendo", name: "Lendo", icon: "📖", empty: "Nenhum livro em andamento. Comece um da lista Quero ler ou adicione aqui." },
  { id: "quero", name: "Quero ler", icon: "🔖", empty: "A lista de próximas leituras está vazia." },
  { id: "lido", name: "Lidos", icon: "✓", empty: "Nenhum livro terminado ainda." },
  { id: "abandonado", name: "Deixados de lado", icon: "⏸", empty: "Nenhum livro deixado de lado." }
];
const READING_FORMATS = [["fisico", "Livro físico"], ["ebook", "E-book / Kindle"], ["audio", "Audiolivro"]];
const READING_UNITS = [["pag", "Páginas"], ["pct", "Porcentagem (%)"]];
let readingTab = "lendo";

function readingEmpty() {
  return { version: 1, goals: {}, books: [] };
}
function normalizeReading(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const int = (v, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0; };
  const statuses = READING_STATUSES.map((s) => s.id);
  const formats = READING_FORMATS.map((f) => f[0]);
  const goals = {};
  if (r.goals && typeof r.goals === "object" && !Array.isArray(r.goals)) {
    Object.entries(r.goals).forEach(([year, n]) => { if (/^\d{4}$/.test(year) && int(n, 999)) goals[year] = int(n, 999); });
  }
  const books = (Array.isArray(r.books) ? r.books : []).map((b) => {
    const unit = b && b.unit === "pct" ? "pct" : "pag";
    const pages = unit === "pct" ? 100 : int(b && b.pages, 20000);
    const cap = (n) => (pages ? Math.min(n, pages) : n);
    // Um registro por dia (o último valor anotado no dia vale).
    const byDay = new Map();
    (Array.isArray(b && b.log) ? b.log : []).forEach((e) => {
      const date = iso(e && e.date);
      if (date) byDay.set(date, { id: date, date, page: cap(int(e.page, 20000)) });
    });
    return {
      id: str(b && b.id, 80) || makeId(),
      title: str(b && b.title, 200).trim(),
      author: str(b && b.author, 160).trim(),
      genre: str(b && b.genre, 60).trim(),
      format: formats.includes(b && b.format) ? b.format : "fisico",
      unit,
      pages,
      page: cap(int(b && b.page, 20000)),
      startPage: cap(int(b && b.startPage, 20000)),
      status: statuses.includes(b && b.status) ? b.status : "quero",
      startedOn: iso(b && b.startedOn),
      finishedOn: iso(b && b.finishedOn),
      stoppedOn: iso(b && b.stoppedOn),
      rating: Math.min(5, int(b && b.rating, 5)),
      review: str(b && b.review, 3000).trim(),
      note: str(b && b.note, 1000).trim(),
      log: [...byDay.values()].sort((x, y) => x.date.localeCompare(y.date)),
      quotes: (Array.isArray(b && b.quotes) ? b.quotes : []).map((q) => ({
        id: str(q && q.id, 80) || makeId(),
        text: str(q && q.text, 2000).trim(),
        page: str(q && q.page, 20).trim(),
        createdAt: Number(q && q.createdAt) || Date.now()
      })).filter((q) => q.text),
      createdAt: Number(b && b.createdAt) || Date.now()
    };
  }).filter((b) => b.title);
  return { version: 1, goals, books };
}

let readingState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(READING_STORAGE_KEY) || "null");
    if (stored) return normalizeReading(stored);
  } catch {}
  return readingEmpty();
})();

function saveReading() {
  readingState = normalizeReading(readingState);
  try { localStorage.setItem(READING_STORAGE_KEY, JSON.stringify(readingState)); }
  catch (e) { console.warn("localStorage das leituras cheio:", e); }
  syncReadingToCloud();
  updateReadingNavCount();
}
function syncReadingToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!readingHydrated) return deferCloudWrite(READING_ROW_ID);
  fsSet(READING_ROW_ID, readingState).catch((error) => console.warn("Leituras sync error:", error));
}
function applyReadingRemote(data) {
  readingHydrated = true;
  if (!data) return;
  if (isTypingNow()) { retryRemoteApplyLater("reading", () => applyReadingRemote(data)); return; }
  readingState = normalizeReading(data);
  try { localStorage.setItem(READING_STORAGE_KEY, JSON.stringify(readingState)); } catch {}
  if (typeof render === "function") { try { render(); } catch {} }
}
function listenToReading() {
  if (!fsDb) return;
  return fsWatch(READING_ROW_ID, (data) => {
    if (data) applyReadingRemote(data);
    else readingHydrated = true;
  });
}

// ---- Regras ----
const readingDaysBetween = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000);
function readingBook(id) {
  return readingState.books.find((b) => b.id === id) || null;
}
function readingBooks(status) {
  const list = readingState.books.filter((b) => b.status === status);
  if (status === "lido") return list.sort((a, b) => (b.finishedOn || "").localeCompare(a.finishedOn || "") || b.createdAt - a.createdAt);
  if (status === "abandonado") return list.sort((a, b) => (b.stoppedOn || "").localeCompare(a.stoppedOn || "") || b.createdAt - a.createdAt);
  if (status === "lendo") return list.sort((a, b) => readingLastDate(b).localeCompare(readingLastDate(a)) || a.createdAt - b.createdAt);
  return list.sort((a, b) => a.createdAt - b.createdAt);
}
function readingLastDate(book) {
  return book.log.length ? book.log[book.log.length - 1].date : (book.startedOn || "");
}
function readingPercent(book) {
  if (!book.pages) return 0;
  return Math.max(0, Math.min(100, Math.round((book.page / book.pages) * 100)));
}
function readingAdd(fields = {}) {
  const title = String(fields.title || "").trim();
  if (!title) return null;
  const same = readingState.books.find((b) => b.status !== "lido" && normalizeSearchText(b.title) === normalizeSearchText(title)
    && normalizeSearchText(b.author) === normalizeSearchText(fields.author || ""));
  if (same) return same;
  const status = READING_STATUSES.some((s) => s.id === fields.status) ? fields.status : "quero";
  const book = {
    id: makeId(), title, author: String(fields.author || "").trim(), genre: String(fields.genre || "").trim(),
    format: fields.format || (fields.unit === "pct" ? "ebook" : "fisico"), unit: fields.unit === "pct" ? "pct" : "pag",
    pages: Number(fields.pages) || 0, page: Number(fields.page) || 0, startPage: Number(fields.page) || 0,
    status, startedOn: status === "lendo" ? (fields.startedOn || today()) : "", finishedOn: "", stoppedOn: "",
    rating: 0, review: "", note: String(fields.note || "").trim(), log: [], quotes: [], createdAt: Date.now()
  };
  readingState.books.push(book);
  saveReading();
  return readingBook(book.id);
}
function readingStart(id) {
  const book = readingBook(id);
  if (!book) return null;
  book.status = "lendo";
  if (!book.startedOn) book.startedOn = today();
  book.stoppedOn = "";
  book.startPage = book.page;
  saveReading();
  return readingBook(id);
}
// Anota até onde leu hoje (página ou %). Devolve o livro atualizado.
function readingSetPage(id, value, date) {
  const book = readingBook(id);
  if (!book) return null;
  let page = Math.max(0, Math.round(Number(value) || 0));
  if (book.pages) page = Math.min(page, book.pages);
  const day = date || today();
  if (book.status !== "lendo") { book.status = "lendo"; book.stoppedOn = ""; book.startPage = book.page; }
  if (!book.startedOn) book.startedOn = day;
  book.page = page;
  const entry = book.log.find((e) => e.date === day);
  if (entry) entry.page = page;
  else book.log.push({ id: day, date: day, page });
  saveReading();
  return readingBook(id);
}
function readingFinish(id, { date, rating, review } = {}) {
  const book = readingBook(id);
  if (!book) return null;
  const day = date || today();
  if (book.pages && book.page < book.pages) {
    book.page = book.pages;
    const entry = book.log.find((e) => e.date === day);
    if (entry) entry.page = book.pages;
    else book.log.push({ id: day, date: day, page: book.pages });
  }
  Object.assign(book, { status: "lido", finishedOn: day, stoppedOn: "", startedOn: book.startedOn || day });
  if (rating !== undefined) book.rating = Number(rating) || 0;
  if (review !== undefined) book.review = String(review || "").trim();
  saveReading();
  return readingBook(id);
}
function readingStop(id) {
  const book = readingBook(id);
  if (!book) return null;
  Object.assign(book, { status: "abandonado", stoppedOn: today() });
  saveReading();
  return readingBook(id);
}
function readingRemove(id) {
  readingState.books = readingState.books.filter((b) => b.id !== id);
  saveReading();
}
function readingAddQuote(id, text, page) {
  const book = readingBook(id);
  const clean = String(text || "").trim();
  if (!book || !clean) return null;
  const quote = { id: makeId(), text: clean, page: String(page || "").trim(), createdAt: Date.now() };
  book.quotes.push(quote);
  saveReading();
  return quote;
}
function readingRemoveQuote(bookId, quoteId) {
  const book = readingBook(bookId);
  if (!book) return;
  book.quotes = book.quotes.filter((q) => q.id !== quoteId);
  saveReading();
}
function readingSetGoal(year, books) {
  const n = Math.max(0, Math.round(Number(books) || 0));
  if (n) readingState.goals[String(year)] = n;
  else delete readingState.goals[String(year)];
  saveReading();
}

// Quanto foi lido em cada dia: a diferença entre um registro e o anterior
// (o primeiro conta a partir da página em que o livro começou).
function readingDailyProgress(book) {
  let prev = book.startPage || 0;
  return book.log.map((e) => {
    const read = Math.max(0, e.page - prev);
    prev = Math.max(prev, e.page);
    return { date: e.date, read };
  });
}
// Páginas lidas entre duas datas (inclusive), somando todos os livros contados em páginas.
function readingPagesBetween(from, to) {
  let total = 0;
  readingState.books.forEach((b) => {
    if (b.unit !== "pag") return;
    readingDailyProgress(b).forEach((d) => { if (d.date >= from && d.date <= to) total += d.read; });
  });
  return total;
}
function readingDaysRead() {
  const days = new Set();
  readingState.books.forEach((b) => readingDailyProgress(b).forEach((d) => { if (d.read > 0) days.add(d.date); }));
  return days;
}
// Dias seguidos com leitura anotada. Se hoje ainda não teve, conta até ontem.
function readingStreak(iso) {
  const days = readingDaysRead();
  let day = iso || today();
  if (!days.has(day)) day = addDaysIso(day, -1);
  let n = 0;
  while (days.has(day)) { n += 1; day = addDaysIso(day, -1); }
  return n;
}
// Ritmo do livro nas últimas 3 semanas e previsão de quando acaba.
function readingEstimate(book, iso) {
  const now = iso || today();
  if (book.status !== "lendo" || !book.pages || book.page >= book.pages) return null;
  const windowStart = addDaysIso(now, -21);
  const before = book.log.filter((e) => e.date < windowStart);
  const base = before.length ? before[before.length - 1] : null;
  const basePage = base ? base.page : (book.startPage || 0);
  const baseDate = base ? base.date : (book.startedOn || (book.log[0] && book.log[0].date) || now);
  const read = book.page - basePage;
  if (read <= 0) return null;
  const days = Math.max(1, readingDaysBetween(baseDate, now) + (base ? 0 : 1));
  const pace = read / days;
  const daysLeft = Math.ceil((book.pages - book.page) / pace);
  return { pace, daysLeft, date: addDaysIso(now, daysLeft) };
}
// Ano do resumo e da meta: o do calendário. Pedido da Raquel em 28/12/2026:
// a partir desse dia a tela já mostra 2027 (para definir a meta nova); o que
// for terminado até 31/12 continua contando em 2026.
function readingSummaryYear() {
  const t = today();
  return t >= "2026-12-28" && t.slice(0, 4) < "2027" ? "2027" : t.slice(0, 4);
}
function readingYearStats(year, iso) {
  const y = String(year || (iso ? iso.slice(0, 4) : readingSummaryYear()));
  const done = readingState.books.filter((b) => b.status === "lido" && b.finishedOn.startsWith(y));
  const goal = readingState.goals[y] || 0;
  return {
    year: y,
    done: done.length,
    goal,
    pages: readingPagesBetween(y + "-01-01", y + "-12-31"),
    reading: readingState.books.filter((b) => b.status === "lendo").length
  };
}
function readingCountLabel() {
  return readingState.books.filter((b) => b.status === "lendo").length;
}

// ---- Tela ----
function updateReadingNavCount() {
  const badge = $("#readingCount");
  if (badge) badge.textContent = readingCountLabel();
}
const readingStars = (n) => (n ? "★".repeat(n) + "☆".repeat(5 - n) : "");
const readingNumber = (n) => Number(n || 0).toLocaleString("pt-BR");
function readingProgressText(book) {
  if (book.unit === "pct") return `${book.page}%`;
  return book.pages ? `p. ${readingNumber(book.page)} de ${readingNumber(book.pages)}` : `p. ${readingNumber(book.page)}`;
}
function readingByline(book) {
  const format = (READING_FORMATS.find((f) => f[0] === book.format) || [])[1];
  return [book.author, book.genre, book.format !== "fisico" ? format : ""].filter(Boolean).map(escapeHtml).join(" · ");
}
function readingQuotesHtml(book) {
  if (!book.quotes.length) return "";
  return `
    <details class="rd-quotes">
      <summary>❝ ${plural(book.quotes.length, "trecho guardado", "trechos guardados")}</summary>
      <ul>${book.quotes.map((q) => `
        <li><blockquote>${escapeHtml(q.text)}</blockquote>
          <div class="rd-quote-foot">${q.page ? `<small>${book.unit === "pct" ? escapeHtml(q.page) + "%" : "p. " + escapeHtml(q.page)}</small>` : "<small></small>"}
          <button type="button" class="ls-link" data-rd-quote-remove="${escapeHtml(book.id)}" data-quote="${escapeHtml(q.id)}">apagar</button></div>
        </li>`).join("")}</ul>
    </details>`;
}
function readingReadingCard(book) {
  const pct = readingPercent(book);
  const est = readingEstimate(book);
  const unitLabel = book.unit === "pct" ? "%" : "página";
  const last = readingLastDate(book);
  const lastText = book.log.length ? (last === today() ? "anotado hoje" : `última anotação ${formatShortDate(last)}`) : (book.startedOn ? `começou ${formatShortDate(book.startedOn)}` : "");
  const estText = est
    ? `No seu ritmo (≈ ${readingNumber(Math.round(est.pace * 10) / 10)} ${book.unit === "pct" ? "%" : "págs"}/dia), termina por volta de ${formatShortDate(est.date)}.`
    : (book.pages ? "" : "Informe o total de páginas para ver a porcentagem e a previsão.");
  return `
    <li class="rd-book rd-reading" data-rd-book="${escapeHtml(book.id)}">
      <div class="rd-book-head">
        <div class="rd-title"><b>${escapeHtml(book.title)}</b>${readingByline(book) ? `<small>${readingByline(book)}</small>` : ""}</div>
        <button type="button" class="rt-mini" data-rd-edit="${escapeHtml(book.id)}" title="Editar o livro">✎</button>
      </div>
      <div class="rd-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Progresso de ${escapeHtml(book.title)}"><span style="width:${pct}%"></span></div>
      <div class="rd-progress-line"><span>${readingProgressText(book)}${book.pages && book.unit === "pag" ? ` · ${pct}%` : ""}</span><small>${escapeHtml(lastText)}</small></div>
      ${estText ? `<p class="rd-est">${escapeHtml(estText)}</p>` : ""}
      <form class="rd-update" data-rd-progress="${escapeHtml(book.id)}">
        <label>Parei na ${unitLabel}
          <input type="number" name="page" inputmode="numeric" min="0" ${book.pages ? `max="${book.pages}"` : ""} value="${book.page || ""}" placeholder="${book.page || 0}" aria-label="Parei na ${unitLabel}" /></label>
        <button type="submit" class="secondary-button">Anotar</button>
        <button type="button" class="primary-button" data-rd-finish="${escapeHtml(book.id)}">Terminei</button>
        <button type="button" class="rt-mini" data-rd-quote="${escapeHtml(book.id)}" title="Guardar um trecho">❝ Trecho</button>
      </form>
      ${readingQuotesHtml(book)}
    </li>`;
}
function readingRowCard(book) {
  let meta = "";
  let actions = "";
  if (book.status === "quero") {
    meta = book.pages ? (book.unit === "pct" ? "" : `${readingNumber(book.pages)} págs`) : "";
    actions = `<button type="button" class="rt-mini" data-rd-start="${escapeHtml(book.id)}">Começar a ler</button>`;
  } else if (book.status === "lido") {
    const days = book.startedOn && book.finishedOn ? readingDaysBetween(book.startedOn, book.finishedOn) + 1 : 0;
    meta = [book.finishedOn ? "terminou em " + formatShortDate(book.finishedOn) : "", days ? plural(days, "dia", "dias") : "", book.pages && book.unit === "pag" ? readingNumber(book.pages) + " págs" : ""].filter(Boolean).join(" · ");
  } else if (book.status === "abandonado") {
    meta = [readingProgressText(book), book.stoppedOn ? "parou em " + formatShortDate(book.stoppedOn) : ""].filter(Boolean).join(" · ");
    actions = `<button type="button" class="rt-mini" data-rd-start="${escapeHtml(book.id)}">Retomar</button>`;
  }
  return `
    <li class="rd-book" data-rd-book="${escapeHtml(book.id)}">
      <div class="rd-book-head">
        <div class="rd-title"><b>${escapeHtml(book.title)}</b>${readingByline(book) ? `<small>${readingByline(book)}</small>` : ""}
          ${book.rating ? `<span class="rd-stars" aria-label="Nota ${book.rating} de 5">${readingStars(book.rating)}</span>` : ""}
          ${meta ? `<small>${escapeHtml(meta)}</small>` : ""}</div>
        <div class="ls-tools">${actions}<button type="button" class="rt-mini" data-rd-edit="${escapeHtml(book.id)}" title="Editar o livro">✎</button></div>
      </div>
      ${book.review ? `<p class="rd-review">${escapeHtml(book.review)}</p>` : ""}
      ${readingQuotesHtml(book)}
    </li>`;
}
function readingSummaryHtml() {
  const s = readingYearStats();
  const monthStart = today().slice(0, 8) + "01";
  const monthPages = readingPagesBetween(monthStart, today());
  const streak = readingStreak();
  const goalPct = s.goal ? Math.min(100, Math.round((s.done / s.goal) * 100)) : 0;
  const chips = [
    `<span>📖 ${plural(s.reading, "livro em andamento", "livros em andamento")}</span>`,
    `<span>${readingNumber(monthPages)} págs neste mês</span>`,
    `<span>${readingNumber(s.pages)} págs em ${s.year}</span>`,
    streak ? `<span>🔥 ${plural(streak, "dia seguido", "dias seguidos")} lendo</span>` : ""
  ].filter(Boolean).join("");
  return `
    <article class="ls-card rd-summary">
      <header class="ls-head">
        <h2>📚 ${s.year}: ${plural(s.done, "livro lido", "livros lidos")}${s.goal ? ` de ${s.goal}` : ""}</h2>
        <button type="button" class="ls-link" data-rd-goal="${s.year}">${s.goal ? "mudar a meta" : "definir meta do ano"}</button>
      </header>
      ${s.goal ? `<div class="rd-bar rd-goal" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${goalPct}" aria-label="Meta de leitura"><span style="width:${goalPct}%"></span></div>` : ""}
      <div class="rd-chips">${chips}</div>
    </article>`;
}
function renderReading() {
  const section = $("#readingSection");
  if (!section) return;
  updateReadingNavCount();
  const tabs = READING_STATUSES.filter((s) => s.id !== "abandonado" || readingTab === "abandonado" || readingBooks("abandonado").length);
  if (!tabs.some((t) => t.id === readingTab)) readingTab = "lendo";
  const status = READING_STATUSES.find((s) => s.id === readingTab);
  const books = readingBooks(status.id);
  let listHtml;
  if (!books.length) listHtml = `<p class="ls-empty">${escapeHtml(status.empty)}</p>`;
  else if (status.id === "lendo") listHtml = `<ul class="rd-list">${books.map(readingReadingCard).join("")}</ul>`;
  else if (status.id === "lido") {
    const years = [...new Set(books.map((b) => (b.finishedOn || "").slice(0, 4) || "Sem data"))];
    listHtml = years.map((y) => {
      const ofYear = books.filter((b) => ((b.finishedOn || "").slice(0, 4) || "Sem data") === y);
      return `<h3 class="rd-year">${escapeHtml(y)} <small>${plural(ofYear.length, "livro", "livros")}</small></h3><ul class="rd-list">${ofYear.map(readingRowCard).join("")}</ul>`;
    }).join("");
  } else listHtml = `<ul class="rd-list">${books.map(readingRowCard).join("")}</ul>`;
  const canAdd = status.id === "lendo" || status.id === "quero";
  section.innerHTML = `
    ${readingSummaryHtml()}
    <div class="ls-tabs" role="tablist">${tabs.map((t) => {
      const n = readingBooks(t.id).length;
      return `<button type="button" role="tab" class="ls-tab${t.id === status.id ? " active" : ""}" aria-selected="${t.id === status.id}" data-rd-tab="${t.id}">${t.icon} ${escapeHtml(t.name)}${n ? ` <b>${n}</b>` : ""}</button>`;
    }).join("")}</div>
    <article class="ls-card">
      ${canAdd ? `
      <form class="rd-add" id="readingAddForm">
        <input name="title" maxlength="200" autocomplete="off" placeholder="Título do livro" aria-label="Título do livro" required />
        <input name="author" maxlength="160" autocomplete="off" placeholder="Autor (opcional)" aria-label="Autor" />
        <input name="pages" type="number" min="1" inputmode="numeric" placeholder="Páginas" aria-label="Total de páginas" />
        <button type="submit" class="primary-button">${status.id === "lendo" ? "Começar" : "Adicionar"}</button>
      </form>` : ""}
      ${listHtml}
    </article>`;
}

function readingStarsField(current) {
  return `<div class="rd-rate" role="radiogroup" aria-label="Nota">${[1, 2, 3, 4, 5].map((n) =>
    `<label><input type="radio" name="rating" value="${n}" ${Number(current) === n ? "checked" : ""}><span>${"★".repeat(n)}</span></label>`).join("")}
    <label><input type="radio" name="rating" value="0" ${!current ? "checked" : ""}><span>sem nota</span></label></div>`;
}
const readingRadio = (form, name) => (form.querySelector(`input[name="${name}"]:checked`) || {}).value || "";

function openReadingFinishDialog(book) {
  const body = `
    <p class="an-hint">Parabéns por terminar <b>${escapeHtml(book.title)}</b>! 🎉</p>
    ${appField("Terminei em", `<input type="date" name="finishedOn" value="${today()}" required>`)}
    ${appField("Nota", readingStarsField(book.rating))}
    ${appField("O que achei", `<textarea name="review" maxlength="3000" placeholder="Uma ou duas frases para lembrar do livro">${escapeHtml(book.review)}</textarea>`)}`;
  appOpenDialog("Livro terminado", body, (form) => {
    readingFinish(book.id, { date: appVal(form, "finishedOn") || today(), rating: readingRadio(form, "rating"), review: appVal(form, "review") });
    readingTab = "lido";
    render();
    showToast(`"${book.title}" foi para Lidos`);
    return true;
  }, { submit: "Marcar como lido" });
}
function openReadingQuoteDialog(book) {
  const body = `
    ${appField("Trecho", `<textarea name="text" maxlength="2000" required placeholder="Copie aqui o trecho que marcou você"></textarea>`)}
    ${appField(book.unit === "pct" ? "Em que %" : "Página", `<input name="page" maxlength="20" inputmode="numeric" value="${book.page || ""}">`)}`;
  appOpenDialog("Guardar trecho", body, (form) => {
    readingAddQuote(book.id, appVal(form, "text"), appVal(form, "page"));
    render();
    return true;
  });
}
function openReadingBookDialog(book) {
  const body = `
    ${appField("Título", `<input name="title" maxlength="200" required value="${escapeHtml(book.title)}">`)}
    ${appField("Autor", `<input name="author" maxlength="160" value="${escapeHtml(book.author)}">`)}
    <div class="ls-remind">
      ${appField("Formato", `<select name="format">${appOptions(READING_FORMATS, book.format)}</select>`)}
      ${appField("Gênero", `<input name="genre" maxlength="60" placeholder="Romance, ensaio…" value="${escapeHtml(book.genre)}">`)}
    </div>
    <div class="ls-remind">
      ${appField("Contar o progresso em", `<select name="unit">${appOptions(READING_UNITS, book.unit)}</select>`, "Kindle e audiolivro costumam mostrar %")}
      ${appField("Total de páginas", `<input type="number" name="pages" min="0" inputmode="numeric" value="${book.unit === "pct" ? "" : book.pages || ""}">`)}
    </div>
    ${appField("Situação", `<select name="status">${appOptions(READING_STATUSES.map((s) => [s.id, s.name]), book.status)}</select>`)}
    <div class="ls-remind">
      ${appField("Comecei em", `<input type="date" name="startedOn" value="${escapeHtml(book.startedOn)}">`)}
      ${appField("Terminei em", `<input type="date" name="finishedOn" value="${escapeHtml(book.finishedOn)}">`, "Só para os lidos")}
    </div>
    ${appField("Nota", readingStarsField(book.rating))}
    ${appField("O que achei", `<textarea name="review" maxlength="3000">${escapeHtml(book.review)}</textarea>`)}
    ${appField("Observações", `<input name="note" maxlength="1000" placeholder="Quem indicou, onde está o livro…" value="${escapeHtml(book.note)}">`)}`;
  appOpenDialog("Editar livro", body, (form) => {
    const current = readingBook(book.id);
    const title = appVal(form, "title").trim();
    if (!current) return true;
    if (!title) return false;
    const status = appVal(form, "status");
    const unit = appVal(form, "unit") === "pct" ? "pct" : "pag";
    Object.assign(current, {
      title, author: appVal(form, "author"), genre: appVal(form, "genre"), format: appVal(form, "format"), unit,
      pages: unit === "pct" ? 100 : Number(appVal(form, "pages")) || 0,
      startedOn: appVal(form, "startedOn"), finishedOn: appVal(form, "finishedOn"),
      rating: Number(readingRadio(form, "rating")) || 0, review: appVal(form, "review"), note: appVal(form, "note")
    });
    if (status !== current.status) {
      if (status === "lido") { saveReading(); readingFinish(current.id, { date: current.finishedOn || today() }); }
      else if (status === "lendo") { saveReading(); readingStart(current.id); }
      else if (status === "abandonado") { saveReading(); readingStop(current.id); }
      else { current.status = "quero"; current.stoppedOn = ""; saveReading(); }
      readingTab = status;
    } else saveReading();
    render();
    return true;
  }, { extra: `<button type="button" class="secondary-button rd-delete" data-rd-delete="${escapeHtml(book.id)}">Apagar livro</button>` });
}
function openReadingGoalDialog(year) {
  const body = `
    ${appField(`Quantos livros quero ler em ${escapeHtml(year)}?`, `<input type="number" name="goal" min="0" max="999" inputmode="numeric" value="${readingState.goals[year] || ""}">`, "Deixe vazio ou 0 para ficar sem meta")}`;
  appOpenDialog("Meta de leitura", body, (form) => {
    readingSetGoal(year, appVal(form, "goal"));
    render();
    return true;
  });
}

function initReadingEvents() {
  const section = $("#readingSection");
  if (!section) return;
  section.addEventListener("submit", (event) => {
    const form = event.target;
    if (form.id === "readingAddForm") {
      event.preventDefault();
      const book = readingAdd({ title: form.elements.title.value, author: form.elements.author.value, pages: form.elements.pages.value, status: readingTab });
      if (!book) return;
      renderReading();
      section.querySelector("#readingAddForm input[name='title']")?.focus();
      return;
    }
    const id = form.dataset && form.dataset.rdProgress;
    if (!id) return;
    event.preventDefault();
    const raw = form.elements.page.value;
    if (raw === "") return;
    const book = readingSetPage(id, raw);
    if (!book) return;
    form.elements.page.blur();
    if (book.pages && book.page >= book.pages) { render(); openReadingFinishDialog(book); return; }
    render();
    showToast(`Anotado: ${readingProgressText(book)}`);
  });
  section.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    const d = button ? button.dataset : {};
    if (d.rdTab) { readingTab = d.rdTab; renderReading(); return; }
    if (d.rdGoal) { openReadingGoalDialog(d.rdGoal); return; }
    if (d.rdStart) { const book = readingStart(d.rdStart); readingTab = "lendo"; render(); if (book) showToast(`Boa leitura: "${book.title}"`); return; }
    if (d.rdQuoteRemove) { if (confirm("Apagar este trecho?")) { readingRemoveQuote(d.rdQuoteRemove, d.quote); render(); } return; }
    const book = readingBook(d.rdEdit || d.rdFinish || d.rdQuote || "");
    if (!book) return;
    if (d.rdEdit) openReadingBookDialog(book);
    else if (d.rdFinish) openReadingFinishDialog(book);
    else if (d.rdQuote) openReadingQuoteDialog(book);
  });
  // O botão "Apagar livro" fica dentro da janela genérica.
  $("#anpdDialog")?.addEventListener("click", (event) => {
    const id = event.target.closest("[data-rd-delete]")?.dataset.rdDelete;
    if (!id) return;
    const book = readingBook(id);
    if (!book || !confirm(`Apagar "${book.title}" das suas leituras? Os trechos guardados também saem.`)) return;
    readingRemove(id);
    appCloseDialog();
    render();
  });
}
/* ============================= LISTAS ============================= */
// Três listas do dia a dia: compras de mercado, compras de consumo e coisas
// para resolver na vida. Substituem a Beleza (dez/2026): o documento 5 (Beleza)
// continua na nuvem, intacto, e segue nos backups como arquivado.
//
// Um documento só no Firestore (LISTS_ROW_ID), sincronizado como a Biblioteca
// e incluído no backup diário. Um item pode ter lembrete (data e hora): ele
// aparece em "Seu dia" e, com os lembretes ativados, chega no celular. Nada
// volta para a lista sozinho: o que foi comprado fica em "Comprados" até a
// pessoa trazer de volta (↺) ou limpar.
const LISTS_STORAGE_KEY = "ritmo-lists-v1";
const LISTS_ROW_ID = 11;
const BEAUTY_ROW_ID = 5; // Beleza (arquivada)
const LISTS = [
  { id: "mercado", name: "Mercado", icon: "🛒", hint: "Compras de mercado", placeholder: "Ex.: café, leite, frutas", doneLabel: "Comprados", empty: "Nada para comprar no mercado." },
  { id: "consumo", name: "Consumo", icon: "🛍", hint: "Compras de consumo: casa, roupas, presentes…", placeholder: "Ex.: lâmpada da sala", doneLabel: "Comprados", empty: "Nenhuma compra pendente." },
  { id: "resolver", name: "Resolver", icon: "📌", hint: "Coisas para resolver na vida", placeholder: "Ex.: renovar a CNH", doneLabel: "Resolvidas", empty: "Nada pendente para resolver." }
];
let listsTab = "mercado";

function listsEmpty() {
  return { version: 1, items: [] };
}
function normalizeLists(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const hhmm = (v) => (/^\d{2}:\d{2}$/.test(String(v || "")) ? String(v) : "");
  const ids = LISTS.map((l) => l.id);
  const items = (Array.isArray(r.items) ? r.items : []).map((i) => ({
    id: str(i && i.id, 80) || makeId(),
    list: ids.includes(i && i.list) ? i.list : "mercado",
    name: str(i && i.name, 160).trim(),
    qty: str(i && i.qty, 20).trim(),
    note: str(i && i.note, 300).trim(),
    remindOn: iso(i && i.remindOn),
    remindAt: hhmm(i && i.remindAt),
    done: Boolean(i && i.done),
    doneAt: iso(i && i.doneAt),
    order: Number.isFinite(Number(i && i.order)) ? Number(i.order) : 0,
    createdAt: Number(i && i.createdAt) || Date.now()
  })).filter((i) => i.name);
  return { version: 1, items };
}

let listsState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(LISTS_STORAGE_KEY) || "null");
    if (stored) return normalizeLists(stored);
  } catch {}
  return listsEmpty();
})();

function saveLists() {
  listsState = normalizeLists(listsState);
  try { localStorage.setItem(LISTS_STORAGE_KEY, JSON.stringify(listsState)); }
  catch (e) { console.warn("localStorage das listas cheio:", e); }
  syncListsToCloud();
  updateListsNavCount();
  if (typeof syncPushRemindersSoon === "function") syncPushRemindersSoon();
}
function syncListsToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!listsHydrated) return deferCloudWrite(LISTS_ROW_ID);
  fsSet(LISTS_ROW_ID, listsState).catch((error) => console.warn("Listas sync error:", error));
}
function applyListsRemote(data) {
  listsHydrated = true;
  if (!data) return;
  if (isTypingNow()) { retryRemoteApplyLater("lists", () => applyListsRemote(data)); return; }
  listsState = normalizeLists(data);
  try { localStorage.setItem(LISTS_STORAGE_KEY, JSON.stringify(listsState)); } catch {}
  if (typeof render === "function") { try { render(); } catch {} }
}
function listenToLists() {
  if (!fsDb) return;
  return fsWatch(LISTS_ROW_ID, (data) => {
    if (data) applyListsRemote(data);
    else listsHydrated = true;
  });
}

// ---- Regras ----
function listsPending(listId) {
  return listsState.items.filter((i) => i.list === listId && !i.done)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}
function listsDone(listId) {
  return listsState.items.filter((i) => i.list === listId && i.done)
    .sort((a, b) => (b.doneAt || "").localeCompare(a.doneAt || "") || b.createdAt - a.createdAt);
}
function listsPendingCount() {
  return listsState.items.filter((i) => !i.done).length;
}
function listsAddItem(listId, name, extra = {}) {
  const clean = String(name || "").trim();
  if (!clean) return null;
  const pending = listsPending(listId);
  // Mesmo nome já pendente na lista: não duplica.
  const same = pending.find((i) => normalizeSearchText(i.name) === normalizeSearchText(clean));
  if (same) return same;
  // Mesmo nome já comprado: volta para a lista em vez de criar outro.
  const old = listsDone(listId).find((i) => normalizeSearchText(i.name) === normalizeSearchText(clean));
  if (old) {
    Object.assign(old, { done: false, doneAt: "", order: pending.length + 1 }, extra);
    saveLists();
    return old;
  }
  const item = { id: makeId(), list: listId, name: clean, qty: "", note: "", remindOn: "", remindAt: "", done: false, doneAt: "", order: pending.length + 1, createdAt: Date.now(), ...extra };
  listsState.items.push(item);
  saveLists();
  return item;
}
function listsToggle(id, done) {
  const item = listsState.items.find((i) => i.id === id);
  if (!item) return;
  item.done = Boolean(done);
  item.doneAt = done ? today() : "";
  if (done) { item.remindOn = ""; item.remindAt = ""; }
  else item.order = listsPending(item.list).length + 1;
  saveLists();
}
function listsRemove(id) {
  listsState.items = listsState.items.filter((i) => i.id !== id);
  saveLists();
}
function listsClearDone(listId) {
  listsState.items = listsState.items.filter((i) => !(i.list === listId && i.done));
  saveLists();
}
// "Levar para o dia": vira tarefa na data escolhida e sai da lista.
function listsToTask(id, date) {
  const item = listsState.items.find((i) => i.id === id);
  if (!item) return null;
  const list = LISTS.find((l) => l.id === item.list);
  const title = item.list === "resolver" ? item.name : `${list.id === "mercado" ? "Mercado" : "Comprar"}: ${item.name}`;
  const task = normalizeTask({ title, date: date || today(), notes: item.note || "", time: item.remindAt || "" });
  tasks.push(task);
  save();
  listsRemove(id);
  return task;
}
// Lembretes que já chegaram (hoje ou antes), para "Seu dia".
function listsRemindersDue(iso) {
  const day = iso || today();
  return listsState.items.filter((i) => !i.done && i.remindOn && i.remindOn <= day)
    .sort((a, b) => (a.remindOn + a.remindAt).localeCompare(b.remindOn + b.remindAt));
}
function buildListsPushReminders(now) {
  return listsState.items.filter((i) => !i.done && i.remindOn).map((i) => {
    const [y, m, d] = i.remindOn.split("-").map(Number);
    const [hh, mm] = (i.remindAt || "09:00").split(":").map(Number);
    const list = LISTS.find((l) => l.id === i.list);
    return {
      taskId: "lists-" + i.id,
      title: `${list.icon} ${i.name}`,
      body: `Lembrete da lista ${list.name}${i.note ? " · " + i.note : ""}`,
      fireAt: new Date(y, m - 1, d, hh, mm)
    };
  }).filter((r) => r.fireAt.getTime() > now.getTime());
}

// ---- Tela ----
function updateListsNavCount() {
  const badge = $("#listsCount");
  if (badge) badge.textContent = listsPendingCount();
}
function listsReminderText(i) {
  if (!i.remindOn) return "";
  const when = i.remindOn === today() ? "hoje" : formatShortDate(i.remindOn);
  return `🔔 ${when}${i.remindAt ? " às " + i.remindAt : ""}`;
}
function listsRowHtml(i) {
  const meta = [i.qty, i.note, listsReminderText(i)].filter(Boolean).map(escapeHtml).join(" · ");
  const late = !i.done && i.remindOn && i.remindOn < today();
  return `
    <li class="ls-row${i.done ? " done" : ""}${late ? " late" : ""}" data-ls-row="${escapeHtml(i.id)}">
      <label class="ls-check">
        <input type="checkbox" data-ls-check="${escapeHtml(i.id)}" ${i.done ? "checked" : ""} />
        <span><b>${escapeHtml(i.name)}</b>${meta ? `<small>${meta}</small>` : ""}</span>
      </label>
      <div class="ls-tools">
        ${i.done
          ? `<button type="button" class="rt-mini" data-ls-again="${escapeHtml(i.id)}" title="Pôr de volta na lista">↺ De novo</button>`
          : `<button type="button" class="rt-mini" data-ls-today="${escapeHtml(i.id)}" title="Vira tarefa de hoje">→ Hoje</button>
             <button type="button" class="rt-mini" data-ls-edit="${escapeHtml(i.id)}" title="Quantidade, observação e lembrete">✎</button>`}
        <button type="button" class="icon-button" data-ls-remove="${escapeHtml(i.id)}" aria-label="Apagar ${escapeHtml(i.name)}">×</button>
      </div>
    </li>`;
}
function renderLists() {
  const section = $("#listsSection");
  if (!section) return;
  updateListsNavCount();
  const list = LISTS.find((l) => l.id === listsTab) || LISTS[0];
  const pending = listsPending(list.id);
  const done = listsDone(list.id);
  section.innerHTML = `
    <div class="ls-tabs" role="tablist">${LISTS.map((l) => {
      const n = listsPending(l.id).length;
      return `<button type="button" role="tab" class="ls-tab${l.id === list.id ? " active" : ""}" aria-selected="${l.id === list.id}" data-ls-tab="${l.id}">${l.icon} ${escapeHtml(l.name)}${n ? ` <b>${n}</b>` : ""}</button>`;
    }).join("")}</div>
    <article class="ls-card">
      <header class="ls-head"><h2>${list.icon} ${escapeHtml(list.name)}</h2><small>${escapeHtml(list.hint)}</small></header>
      <form class="ls-add" id="listsAddForm">
        <input name="name" maxlength="160" autocomplete="off" placeholder="${escapeHtml(list.placeholder)}" aria-label="Novo item" required />
        <button type="submit" class="primary-button">Adicionar</button>
      </form>
      ${pending.length ? `<ul class="ls-list">${pending.map(listsRowHtml).join("")}</ul>` : `<p class="ls-empty">${escapeHtml(list.empty)}</p>`}
    </article>
    ${done.length ? `
    <article class="ls-card ls-done">
      <header class="ls-head"><h3>✓ ${escapeHtml(list.doneLabel)}</h3>
        <button type="button" class="ls-link" data-ls-clear="${list.id}">Limpar</button></header>
      <ul class="ls-list">${done.slice(0, 40).map(listsRowHtml).join("")}</ul>
    </article>` : ""}`;
}
function openListsItemDialog(item) {
  const body = `
    ${appField("Item", `<input name="name" maxlength="160" required value="${escapeHtml(item.name)}">`)}
    ${appField("Quantidade", `<input name="qty" maxlength="20" placeholder="Ex.: 2 kg" value="${escapeHtml(item.qty)}">`)}
    ${appField("Observação", `<input name="note" maxlength="300" placeholder="Marca, loja, detalhe…" value="${escapeHtml(item.note)}">`)}
    <div class="ls-remind">
      ${appField("Lembrar em", `<input type="date" name="remindOn" value="${escapeHtml(item.remindOn)}">`)}
      ${appField("Às", `<input type="time" name="remindAt" value="${escapeHtml(item.remindAt)}">`, "Sem hora: 09:00")}
    </div>
    <p class="an-hint">O lembrete aparece em "Seu dia" na tela Hoje e, com os lembretes ativados, chega no celular. O item não volta sozinho para a lista.</p>`;
  appOpenDialog("Editar item", body, (form) => {
    const name = appVal(form, "name").trim();
    const current = listsState.items.find((i) => i.id === item.id);
    if (!name || !current) return Boolean(!current);
    Object.assign(current, { name, qty: appVal(form, "qty"), note: appVal(form, "note"), remindOn: appVal(form, "remindOn"), remindAt: appVal(form, "remindOn") ? appVal(form, "remindAt") : "" });
    saveLists();
    render();
    return true;
  });
}
function initListsEvents() {
  const section = $("#listsSection");
  if (!section) return;
  section.addEventListener("submit", (event) => {
    if (event.target.id !== "listsAddForm") return;
    event.preventDefault();
    const input = event.target.elements.name;
    const item = listsAddItem(listsTab, input.value);
    if (!item) return;
    renderLists();
    updateListsNavCount();
    section.querySelector("#listsAddForm input[name='name']")?.focus();
  });
  section.addEventListener("change", (event) => {
    const id = event.target.dataset && event.target.dataset.lsCheck;
    if (!id) return;
    listsToggle(id, event.target.checked);
    render();
  });
  section.addEventListener("click", (event) => {
    const d = event.target.closest("button")?.dataset || {};
    if (d.lsTab) { listsTab = d.lsTab; renderLists(); return; }
    if (d.lsAgain) { listsToggle(d.lsAgain, false); render(); return; }
    if (d.lsRemove) { listsRemove(d.lsRemove); render(); return; }
    if (d.lsClear) { listsClearDone(d.lsClear); render(); return; }
    if (d.lsEdit) { const item = listsState.items.find((i) => i.id === d.lsEdit); if (item) openListsItemDialog(item); return; }
    if (d.lsToday) {
      const task = listsToTask(d.lsToday, today());
      if (task) { render(); showToast(`"${task.title}" foi para o Hoje`); }
    }
  });
}
// Blocos da rotina que uma tarefa pode guardar (ver 18-rotina-hoje.js).
const TASK_SLOTS = ["livre", "manha", "trabalho", "tarde", "noite"];

function normalizeTask(raw) {
  return {
    id: raw.id || makeId(),
    sourceId: raw.sourceId || "",
    title: String(raw.title || "").trim(),
    date: raw.date || raw.due || "",
    time: raw.time || "",
    priority: raw.priority || "medium",
    reminder: raw.reminder || "none",
    bucket: raw.bucket || raw.category || "Caixa de entrada",
    repeat: raw.repeat || "none",
    // Bloco da rotina na tela Hoje ("" = automático; ver 18-rotina-hoje.js).
    slot: raw.slot === "trabalho" ? "tarde" : TASK_SLOTS.includes(raw.slot) ? raw.slot : "",
    done: Boolean(raw.done),
    notes: raw.notes || "",
    steps: Array.isArray(raw.steps) ? raw.steps.filter(Boolean).map((step) => ({
      id: step.id || makeId(),
      title: String(step.title || "").trim(),
      done: Boolean(step.done),
      group: step.group || ""
    })).filter((step) => step.title) : [],
    lastBucket: raw.lastBucket || "",
    // Id da próxima ocorrência criada ao concluir uma tarefa repetida (evita
    // criar duas vezes se a tarefa for desmarcada e marcada de novo).
    recurrenceNextId: raw.recurrenceNextId || "",
    completedAt: raw.done && Number(raw.completedAt) > 0 ? Number(raw.completedAt) : undefined,
    order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : undefined,
    // Posição dentro do bloco da rotina na tela Hoje (arrastar; ver 18-rotina-hoje.js).
    // Passa para a próxima ocorrência de uma tarefa repetida.
    routineOrder: Number.isFinite(Number(raw.routineOrder)) && raw.routineOrder !== null && raw.routineOrder !== "" ? Number(raw.routineOrder) : undefined
  };
}

// ---- Tarefas repetidas ----
// Antes o "repetir" só aparecia como texto. Agora, ao concluir uma tarefa com
// data e repetição, nasce a próxima ocorrência (com o mesmo horário, lembrete e
// etapas desmarcadas); o lembrete push dela é agendado pela sincronização normal.
function nextRecurrenceDate(iso, repeat) {
  const [y, m, d] = iso.split("-").map(Number);
  if (repeat === "daily") return toIsoDate(new Date(y, m - 1, d + 1));
  if (repeat === "weekly") return toIsoDate(new Date(y, m - 1, d + 7));
  if (repeat === "monthly") {
    const next = new Date(y, m, 1); // 1º dia do mês seguinte
    const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    next.setDate(Math.min(d, lastDay)); // 31/jan → 28/fev
    return toIsoDate(next);
  }
  return "";
}

function spawnNextRecurrence(task) {
  if (!task || !task.date || !["daily", "weekly", "monthly"].includes(task.repeat)) return null;
  if (task.recurrenceNextId && tasks.some((t) => t.id === task.recurrenceNextId)) return null;
  let nextDate = nextRecurrenceDate(task.date, task.repeat);
  // Tarefa concluída com atraso: concluir hoje vale pela ocorrência de hoje,
  // então a próxima é a primeira data DEPOIS de hoje.
  const todayIso = today();
  const overdue = task.date < todayIso;
  for (let guard = 0; nextDate && (overdue ? nextDate <= todayIso : nextDate < todayIso) && guard < 400; guard++) {
    nextDate = nextRecurrenceDate(nextDate, task.repeat);
  }
  if (!nextDate) return null;
  const previousBucket = task.bucket === "Feito!" ? task.lastBucket : task.bucket;
  const bucket = !previousBucket || ["Hoje", "Amanhã", "Depois de Amanhã", "Feito!"].includes(previousBucket) ? "Caixa de entrada" : previousBucket;
  const next = normalizeTask({
    ...task,
    id: makeId(),
    sourceId: "",
    date: nextDate,
    done: false,
    bucket,
    lastBucket: "",
    recurrenceNextId: "",
    order: undefined,
    steps: task.steps.map((s) => ({ ...s, id: makeId(), done: false }))
  });
  task.recurrenceNextId = next.id;
  tasks.push(next);
  return next;
}

// Desmarcou por engano logo depois: se a próxima ocorrência ainda não foi
// mexida, ela é removida para não ficar duplicada.
function undoNextRecurrence(task) {
  if (!task || !task.recurrenceNextId) return;
  const next = tasks.find((t) => t.id === task.recurrenceNextId);
  const untouched = next && !next.done && next.title === task.title && next.steps.every((s) => !s.done);
  if (untouched) tasks = tasks.filter((t) => t.id !== next.id);
  task.recurrenceNextId = "";
}

function onTaskCompleted(task) {
  task.completedAt = Date.now(); // usado na contagem da revisão da semana
  const next = spawnNextRecurrence(task);
  if (next) showToast(`Próxima ocorrência criada para ${formatFullDate(next.date)}`);
}

// (A importação única das tarefas do painel antigo — imported-data.js — já foi
// feita e as tarefas estão na nuvem; o arquivo saiu do site por conter dados
// pessoais que ficavam abertos a quem acessasse o endereço.)
let tasks = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(stored) ? stored.map(normalizeTask) : [];
  } catch {
    return [];
  }
})();

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  syncStateToCloud();
  syncPushRemindersSoon();
  gcalSyncSoon();
}

const DAY_ROLLOVER_KEY = "ritmo-last-day-rollover";

function performRollover() {
  const steps = [
    ["Amanhã", "Hoje"],
    ["Depois de Amanhã", "Amanhã"]
  ];
  let changed = false;

  steps.forEach(([source, target]) => {
    tasks.forEach((task) => {
      if (!task.done && task.bucket === source) {
        task.bucket = target;
        changed = true;
      }
    });
  });

  if (changed) save();
}

function runDayRollover() {
  const lastCheck = localStorage.getItem(DAY_ROLLOVER_KEY);
  const now = today();
  localStorage.setItem(DAY_ROLLOVER_KEY, now);
  if (lastCheck === null) return; // primeira vez: não move nada, só registra o dia
  if (lastCheck === now) return;  // já virou hoje: não repete
  performRollover();
  ensureCurrentMonth();
}

save();
runDayRollover();

// Precisa ser declarada cedo: renderFinance() lê esta variável, e ela só era
// criada ao clicar em "Finanças" no menu (ReferenceError se a nuvem chegasse antes).
let financeJustEntered = false;
/* ============================= ABA FINANCEIRA ============================= */
function monthKeyOf(date) {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}
function monthLabelFor(key) {
  const parts = key.split("-").map(Number);
  const d = new Date(parts[0], parts[1] - 1, 1);
  const label = d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}
function currentMonthKey() {
  return monthKeyOf(new Date());
}
function latestFinanceMonthKey() {
  return financeState.months.reduce((mx, m) => (String(m.key) > mx ? String(m.key) : mx), "");
}
// Todos os meses podem ser editados e consultados a qualquer hora (dez/2026):
// criar um mês novo não trava mais o anterior.
function isMonthEditable(m) {
  return Boolean(m);
}
// Aceita "1.234,56", "1234,56", "12.90" e "1,234.56". O teclado numérico do
// celular muitas vezes só tem ponto: um único ponto seguido de 1 ou 2 dígitos
// é o separador dos centavos ("12.90" = 12,90); com 3 dígitos é milhar ("1.500").
function parseMoney(text) {
  if (text == null) return 0;
  const s = String(text).replace(/[^\d,.-]/g, "");
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let sep = -1;
  if (lastComma >= 0 && lastDot >= 0) sep = Math.max(lastComma, lastDot);
  else if (lastComma >= 0 && s.indexOf(",") === lastComma) sep = lastComma;
  else if (lastDot >= 0 && s.indexOf(".") === lastDot && /\.\d{1,2}$/.test(s)) sep = lastDot;
  const digits = (str) => str.replace(/[.,]/g, "");
  const v = parseFloat(sep >= 0 ? digits(s.slice(0, sep)) + "." + digits(s.slice(sep + 1)) : digits(s));
  return isNaN(v) ? 0 : Math.round(v * 100) / 100;
}
function formatMoney(value) {
  const v = Number(value) || 0;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function moneyInputDisplay(value) {
  if (value == null || value === 0) return "";
  return formatMoney(value).replace(/^R\$\s*/, "");
}
function sumEntries(entries) {
  return (entries || []).reduce((acc, e) => acc + (Number(e.value) || 0), 0);
}
// ---- Finanças: vencimentos, categorias e orçamento ----
// (FINANCE_CATEGORIES e BUDGET_THRESHOLDS ficam no topo do arquivo: o estado
// de Finanças é lido do aparelho logo no início, antes deste trecho.)

function normalizeDueDay(value) {
  const day = Math.round(Number(value));
  return day >= 1 && day <= 31 ? day : 0;
}
function normalizeBudgets(raw) {
  const budgets = {};
  Object.entries(raw && typeof raw === "object" ? raw : {}).forEach(([cat, limit]) => {
    if (FINANCE_CATEGORIES.includes(cat) && Number(limit) > 0) budgets[cat] = Math.round(Number(limit) * 100) / 100;
  });
  return budgets;
}
// Alertas já disparados: "AAAA-MM|Categoria|80" → quando. Guarda só o mês atual
// e o anterior, para não crescer para sempre.
function normalizeBudgetAlerts(raw) {
  const keep = new Set([currentMonthKey(), previousMonthKeyOf(currentMonthKey())]);
  const alerts = {};
  Object.entries(raw && typeof raw === "object" ? raw : {}).forEach(([key, at]) => {
    if (keep.has(key.split("|")[0]) && !Number.isNaN(Date.parse(at))) alerts[key] = String(at);
  });
  return alerts;
}
function previousMonthKeyOf(key) {
  const [y, m] = String(key).split("-").map(Number);
  return monthKeyOf(new Date(y, m - 2, 1));
}
function dueDateFor(monthKey, dueDay) {
  const [y, m] = monthKey.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return new Date(y, m - 1, Math.min(dueDay, lastDay));
}
// ---- Finanças · Duas entradas (só na conta da Raquel) ----
// O mês financeiro vai do 5º dia útil até a véspera do 5º dia útil do mês
// seguinte e se divide em dois períodos: a 1ª entrada (5º dia útil) paga o que
// vence até a véspera da 2ª; a 2ª (dia 20, ou o dia anotado) paga o resto, inclusive as contas dos
// primeiros dias do mês seguinte. A renda extra (income3, entrada 3) é um
// terceiro bolso, sem data. A sobra de cada uma fica nela (não passa para outra).
// Nas outras contas tudo segue pelo mês do calendário, com uma renda só.
function financeSplitOn() {
  return Boolean(authUser && isOwnerEmail(authUser.email));
}
function easterSunday(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return new Date(year, month - 1, ((h + l - 7 * m + 114) % 31) + 1);
}
// Feriados nacionais (Sexta-feira Santa incluída; Carnaval e Corpus Christi são ponto facultativo).
function isNationalHoliday(date) {
  const md = (date.getMonth() + 1) * 100 + date.getDate();
  if ([101, 421, 501, 907, 1012, 1102, 1115, 1120, 1225].includes(md)) return true;
  const easter = easterSunday(date.getFullYear());
  const goodFriday = new Date(easter.getFullYear(), easter.getMonth(), easter.getDate() - 2);
  return date.getMonth() === goodFriday.getMonth() && date.getDate() === goodFriday.getDate();
}
// 5º dia útil do mês: segunda a sexta, sem feriados nacionais.
function fifthBusinessDay(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  let count = 0;
  for (let day = 1; day <= 31; day++) {
    const d = new Date(y, m - 1, day);
    if (d.getDay() === 0 || d.getDay() === 6 || isNationalHoliday(d)) continue;
    if (++count === 5) return d;
  }
  return new Date(y, m - 1, 7);
}
// Começo do mês financeiro: o dia em que a receita (1ª entrada) entrou, como a
// pessoa anotou no mês; sem anotação, o 5º dia útil (o previsto).
function financeMonthStart(monthKey) {
  const month = typeof financeState !== "undefined" && financeState && Array.isArray(financeState.months)
    ? financeState.months.find((x) => x.key === monthKey) : null;
  if (month && month.incomeDate) {
    const [y, mo, d] = month.incomeDate.split("-").map(Number);
    return new Date(y, mo - 1, d);
  }
  return fifthBusinessDay(monthKey);
}
// A data anotada precisa cair perto do mês: até 15 dias antes do dia 1º e até o
// dia 25 do próprio mês. Fora disso é engano de digitação e vale o previsto.
function financeIncomeDateValid(monthKey, iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return false;
  const [y, m] = monthKey.split("-").map(Number);
  const [yy, mm, dd] = iso.split("-").map(Number);
  const date = new Date(yy, mm - 1, dd);
  return date >= new Date(y, m - 1, 1 - 15) && date <= new Date(y, m - 1, 25);
}
// Data da 2ª entrada: a anotada no mês (income2Date) ou, sem anotação, o dia 20.
// A anotada pode cair do dia 2 do mês até o dia 20 do mês seguinte (quando a 1ª
// entra tarde, a 2ª pode ficar para o começo do outro mês); na conta, só vale
// se ficar depois da 1ª entrada e antes da 1ª do mês seguinte.
function financeIncome2DateValid(monthKey, iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return false;
  const [y, m] = monthKey.split("-").map(Number);
  const [yy, mm, dd] = iso.split("-").map(Number);
  const date = new Date(yy, mm - 1, dd);
  return date.getMonth() === mm - 1 && date >= new Date(y, m - 1, 2) && date <= new Date(y, m, 20);
}
function financeIso2Date(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
// A 2ª entrada anotada cabe no mês financeiro? (depois da 1ª e antes da próxima 1ª)
function financeSecondDateFits(monthKey, iso) {
  if (!financeIncome2DateValid(monthKey, iso)) return false;
  const d = financeIso2Date(iso);
  return d > financeMonthStart(monthKey) && d < financeMonthStart(nextMonthKeyOf(monthKey));
}
function financeSecondStart(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const month = typeof financeState !== "undefined" && financeState && Array.isArray(financeState.months)
    ? financeState.months.find((x) => x.key === monthKey) : null;
  if (month && financeSecondDateFits(monthKey, month.income2Date)) return financeIso2Date(month.income2Date);
  // Sem data anotada é o dia 20. Se a 1ª entrou no dia 20 ou depois (janeiro/2027:
  // só o adiantamento, sem pagamento), o mês não tem 2ª: ela começa junto com o
  // mês seguinte e o período dela fica vazio.
  const day20 = new Date(y, m - 1, 20);
  return day20 > financeMonthStart(monthKey) ? day20 : financeMonthStart(nextMonthKeyOf(monthKey));
}
function financeHasSecond(monthKey) {
  return financeSecondStart(monthKey) < financeMonthStart(nextMonthKeyOf(monthKey));
}
function financeCycleBounds(monthKey) {
  const nextStart = financeMonthStart(nextMonthKeyOf(monthKey));
  const start2 = financeSecondStart(monthKey);
  return {
    start1: financeMonthStart(monthKey),
    end1: new Date(start2.getFullYear(), start2.getMonth(), start2.getDate() - 1),
    start2,
    end2: new Date(nextStart.getFullYear(), nextStart.getMonth(), nextStart.getDate() - 1)
  };
}
// Mês financeiro de uma data: antes da entrada da receita ainda é o mês
// anterior; se a receita do mês seguinte já entrou (adiantada), é o seguinte.
function financeCycleKeyOf(date) {
  const key = monthKeyOf(date);
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const next = nextMonthKeyOf(key);
  if (day >= financeMonthStart(next)) return next;
  return day < financeMonthStart(key) ? previousMonthKeyOf(key) : key;
}
// "Começar em" (startKey): quando a pessoa exclui o mês atual, Finanças passa
// a começar no mês seguinte. Até a data alcançar esse mês, ele vale como o
// atual e o excluído não é recriado.
function financeStartKey() {
  const k = typeof financeState !== "undefined" && financeState ? financeState.startKey : "";
  return /^\d{4}-\d{2}$/.test(String(k || "")) ? k : "";
}
// Pedido da Raquel (28/12/2026): nas duas entradas, Finanças começa em
// janeiro/2027 e os meses anteriores saem. Vale a partir de 28/12/2026 (antes
// disso, nos testes com datas passadas, nada muda). Só anda para frente.
const FINANCE_SPLIT_START = { key: "2027-01", from: new Date(2026, 11, 28) };
function applyFinanceSplitStart() {
  if (!financeSplitOn() || new Date() < FINANCE_SPLIT_START.from) return false;
  if ((financeStartKey() || "") >= FINANCE_SPLIT_START.key) return false;
  financeState.startKey = FINANCE_SPLIT_START.key;
  financeState.months = financeState.months.filter((m) => m.key >= FINANCE_SPLIT_START.key);
  financeActiveMonthIndex = 0;
  return true;
}
// Janeiro/2027 (combinado em 28/12/2026): em janeiro só entra o adiantamento
// (R$ 3.690 em 20/01, anotado como 1ª). Os R$ 1.800 da 2ª são o pagamento de
// janeiro, que cai no 5º dia útil de fevereiro: viram a 1ª de fevereiro, e o que
// estava na 2ª de janeiro passa para a 1ª. Só roda com os valores exatos (uma vez).
function applyFinanceJanuary2027() {
  if (!financeSplitOn() || new Date() < FINANCE_SPLIT_START.from) return false;
  const jan = financeState.months.find((m) => m.key === "2027-01");
  if (!jan || Number(jan.income2) !== 1800 || jan.incomeDate !== "2027-01-20") return false;
  jan.income2 = 0;
  delete jan.income2Date;
  [...jan.fixed, ...jan.variable].forEach((e) => { if (e.entrada === 2) e.entrada = 1; });
  let feb = financeState.months.find((m) => m.key === "2027-02");
  if (!feb) {
    feb = { key: "2027-02", label: monthLabelFor("2027-02"), income: 0, income2: 0, fixed: [], variable: [], goals: [], checklist: [], description: "" };
    financeState.months.push(feb);
    materializeRecurring(feb);
    if (typeof materializePayees === "function") materializePayees(feb);
  }
  if (!(Number(feb.income) > 0)) feb.income = 1800;
  return true;
}
function financeAtLeastStart(key) {
  const start = financeStartKey();
  return start && start > key ? start : key;
}
function financeMonthKeyNow() {
  return financeAtLeastStart(financeSplitOn() ? financeCycleKeyOf(new Date()) : currentMonthKey());
}
function financeMonthKeyOfIso(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return financeAtLeastStart(financeSplitOn() && d ? financeCycleKeyOf(new Date(y, m - 1, d)) : String(iso).slice(0, 7));
}
// Vencimento de uma conta do mês. Nas duas entradas, um dia antes do 5º dia
// útil é o do mês seguinte (a conta do dia 5 de outubro é a de 05/11).
function financeDueDate(monthKey, dueDay) {
  const start = financeMonthStart(monthKey);
  if (financeSplitOn() && monthKeyOf(start) === monthKey && dueDay < start.getDate()) return dueDateFor(nextMonthKeyOf(monthKey), dueDay);
  return dueDateFor(monthKey, dueDay);
}
function autoEntrada(monthKey, dueDay) {
  if (!dueDay) return 1;
  return financeDueDate(monthKey, dueDay) < financeCycleBounds(monthKey).start2 ? 1 : 2;
}
// De qual entrada sai um gasto: a escolhida à mão ou, nos fixos, a do vencimento.
function entryEntrada(entry, monthKey, kind) {
  if (entry.entrada === 1 || entry.entrada === 2 || entry.entrada === 3) return entry.entrada;
  return kind === "fixed" ? autoEntrada(monthKey, entry.dueDay) : 1;
}
function normalizeEntrada(value) {
  return value === 1 || value === 2 || value === 3 ? value : 0;
}
function financeDayDiff(from, to) {
  return Math.round((new Date(to.getFullYear(), to.getMonth(), to.getDate()) - new Date(from.getFullYear(), from.getMonth(), from.getDate())) / 86400000);
}
function financeSplitTotals(m, now = new Date()) {
  const bounds = financeCycleBounds(m.key);
  const period = (income) => ({ income: Number(income) || 0, fixed: 0, fixedCount: 0, fixedPaid: 0, variable: 0, debts: 0 });
  const p = { 1: period(m.income), 2: period(m.income2), 3: period(m.income3) };
  m.fixed.forEach((e) => {
    const n = entryEntrada(e, m.key, "fixed");
    p[n].fixed += Number(e.value) || 0;
    p[n].fixedCount++;
    if (e.paid) p[n].fixedPaid++;
  });
  m.variable.forEach((e) => { p[entryEntrada(e, m.key, "variable")].variable += Number(e.value) || 0; });
  const isCurrent = m.key === financeMonthKeyNow();
  // Parcelas de dívidas que ainda vão sair (como no "por dia" de um mês só).
  if (isCurrent) {
    (financeState.debts || [])
      .filter((d) => !d.closedAt && d.installment > 0 && !debtPaidThisMonth(d) && !debtMatchingFixed(d, m))
      .forEach((d) => { p[autoEntrada(m.key, d.dueDay)].debts += d.installment; });
  }
  const spent = (x) => x.fixed + x.variable + x.debts;
  // Cada entrada tem a sua sobra: o que sobra de uma não passa sozinho para a
  // outra. Só o que a pessoa separou (move12) sai da 1ª e entra na 2ª.
  [1, 2, 3].forEach((n) => { p[n].remain = p[n].income - spent(p[n]); });
  const move = Math.max(0, Number(m.move12) || 0);
  p[1].remain -= move;
  p[2].remain += move;
  p[1].moveOut = move;
  p[2].moveIn = move;
  const active = !isCurrent ? 0 : financeDayDiff(bounds.start2, now) < 0 ? 1 : 2;
  p[1].daysLeft = active === 1 ? financeDayDiff(now, bounds.end1) + 1 : 0;
  p[2].daysLeft = active === 2 ? financeDayDiff(now, bounds.end2) + 1 : financeDayDiff(bounds.start2, bounds.end2) + 1;
  p[3].daysLeft = 0;
  return { bounds, active, p1: p[1], p2: p[2], p3: p[3] };
}

// Situação de um gasto fixo no mês corrente: dias até vencer (negativo = atrasado).
function fixedDueInfo(entry, month) {
  if (!entry.dueDay || entry.paid || month.key !== financeMonthKeyNow()) return null;
  const due = financeDueDate(month.key, entry.dueDay);
  const now = new Date();
  const days = Math.round((due - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  return { due, days };
}
function fixedDueLabel(info) {
  if (!info) return "";
  if (info.days < 0) return info.days === -1 ? "venceu ontem" : `venceu há ${-info.days} dias`;
  if (info.days === 0) return "vence hoje";
  if (info.days === 1) return "vence amanhã";
  if (info.days <= 5) return `vence em ${info.days} dias`;
  return "";
}
function categorySpending(month) {
  const totals = {};
  month.variable.forEach((e) => {
    if (e.category) totals[e.category] = (totals[e.category] || 0) + (Number(e.value) || 0);
  });
  return totals;
}
// Confere se alguma categoria cruzou 80% ou 100% do orçamento no mês atual.
// Cada alerta dispara uma vez por mês: aviso na tela aqui e push pelo servidor.
// Garante os campos de orçamento mesmo em um estado de Finanças criado por
// outro caminho (conta nova, estado padrão, versão antiga do app).
function ensureFinanceExtras() {
  if (!financeState.budgets || typeof financeState.budgets !== "object") financeState.budgets = {};
  if (!financeState.budgetAlerts || typeof financeState.budgetAlerts !== "object") financeState.budgetAlerts = {};
  if (!Array.isArray(financeState.debts)) financeState.debts = [];
  if (!Array.isArray(financeState.recurring)) financeState.recurring = [];
}
function checkBudgetAlerts() {
  ensureFinanceExtras();
  const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
  if (!month) return;
  const spent = categorySpending(month);
  const fresh = [];
  Object.entries(financeState.budgets).forEach(([cat, limit]) => {
    const pct = ((spent[cat] || 0) / limit) * 100;
    BUDGET_THRESHOLDS.forEach((th) => {
      const key = `${month.key}|${cat}|${th}`;
      if (pct >= th && !financeState.budgetAlerts[key]) {
        financeState.budgetAlerts[key] = new Date().toISOString();
        fresh.push({ cat, th, spent: spent[cat] || 0, limit });
      }
    });
  });
  if (!fresh.length) return;
  const top = fresh.sort((a, b) => b.th - a.th)[0];
  showToast(top.th >= 100
    ? `${top.cat} passou do orçamento: ${formatMoney(top.spent)} de ${formatMoney(top.limit)}`
    : `${top.cat} chegou a 80% do orçamento: ${formatMoney(top.spent)} de ${formatMoney(top.limit)}`);
}

function buildFinancePushReminders(now) {
  ensureFinanceExtras();
  const items = [];
  const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
  if (!month) return items;
  // Duas entradas: aviso às 9h no dia da 2ª entrada deste mês e no da 1ª do
  // próximo, com o total das contas do período (o próximo mês, se ainda não
  // existe, é estimado pelos fixos deste).
  if (financeSplitOn()) {
    const at9 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0);
    const day = (d) => String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0");
    const t = financeSplitTotals(month, now);
    if (financeHasSecond(month.key)) items.push({
      taskId: `fin-income-${month.key}-2`,
      title: "💰 Caiu a 2ª entrada",
      body: `Contas até ${day(t.bounds.end2)}: ${formatMoney(t.p2.fixed + t.p2.debts)}`,
      fireAt: at9(t.bounds.start2)
    });
    const nextKey = nextMonthKeyOf(month.key);
    const next = financeState.months.find((m) => m.key === nextKey) || month;
    const tn = financeSplitTotals({ ...next, key: nextKey }, now);
    items.push({
      taskId: `fin-income-${nextKey}-1`,
      title: "💰 Caiu a 1ª entrada",
      body: `Contas até ${day(tn.bounds.end1)}: ${formatMoney(tn.p1.fixed)}`,
      fireAt: at9(tn.bounds.start1)
    });
  }
  month.fixed.forEach((entry) => {
    if (!entry.dueDay || entry.paid) return;
    const due = financeDueDate(month.key, entry.dueDay);
    const label = (entry.name || "Conta") + (entry.value ? ` (${formatMoney(entry.value)})` : "");
    const dayBefore = new Date(due.getFullYear(), due.getMonth(), due.getDate() - 1, 9, 0);
    const onDay = new Date(due.getFullYear(), due.getMonth(), due.getDate(), 9, 0);
    items.push({ taskId: `fin-due-${entry.id}-${month.key}-1`, title: "💸 Conta vence amanhã", body: label, fireAt: dayBefore });
    items.push({ taskId: `fin-due-${entry.id}-${month.key}-0`, title: "💸 Conta vence hoje", body: label + " — marque como paga no Ritmo", fireAt: onDay });
  });
  // Parcelas de dívidas. Se a dívida já tem um gasto fixo com vencimento no
  // mês (mesmo nome), o aviso daquele gasto basta.
  financeState.debts.forEach((d) => {
    if (d.closedAt || !d.dueDay || debtPaidThisMonth(d)) return;
    const match = debtMatchingFixed(d, month);
    if (match && match.dueDay) return;
    const due = financeDueDate(month.key, d.dueDay);
    const label = d.name + (d.installment ? ` (${formatMoney(d.installment)})` : "");
    items.push({ taskId: `fin-debt-${d.id}-${month.key}-1`, title: "💳 Parcela vence amanhã", body: label, fireAt: new Date(due.getFullYear(), due.getMonth(), due.getDate() - 1, 9, 0) });
    items.push({ taskId: `fin-debt-${d.id}-${month.key}-0`, title: "💳 Parcela vence hoje", body: label + " — registre o pagamento no Ritmo", fireAt: new Date(due.getFullYear(), due.getMonth(), due.getDate(), 9, 0) });
  });
  // Alertas de orçamento recém-disparados: saem no próximo minuto.
  Object.entries(financeState.budgetAlerts).forEach(([key, at]) => {
    const [monthKey, cat, th] = key.split("|");
    if (monthKey !== month.key) return;
    // Se o limite já foi estourado, o aviso de 80% não precisa sair também.
    if (Number(th) < 100 && financeState.budgetAlerts[`${monthKey}|${cat}|100`]) return;
    const fireAt = new Date(Date.parse(at) + 60000);
    if (fireAt.getTime() < now.getTime()) return;
    const limit = financeState.budgets[cat] || 0;
    const spent = categorySpending(month)[cat] || 0;
    items.push({
      taskId: "fin-budget-" + key,
      title: Number(th) >= 100 ? `🚨 ${cat} passou do orçamento` : `⚠️ ${cat} chegou a 80% do orçamento`,
      body: `${formatMoney(spent)} de ${formatMoney(limit)} neste mês`,
      fireAt
    });
  });
  return items;
}

function normalizeFinance(raw) {
  const startKey = /^\d{4}-\d{2}$/.test(String(raw.startKey || "")) ? String(raw.startKey) : "";
  const months = Array.isArray(raw.months)
    // Meses antes do "começar em" foram excluídos: não voltam (nem da nuvem).
    ? raw.months.filter((m) => m && (!startKey || String(m.key) >= startKey)).map((m) => ({
        key: m.key,
        label: m.label || monthLabelFor(m.key),
        income: Number(m.income) || 0,
        income2: Number(m.income2) || 0,
        // Renda extra só é gravada quando tem valor: os meses sem ela ficam
        // iguais aos já sincronizados (senão todo aparelho acharia que mudou).
        ...(Number(m.income3) > 0 ? { income3: Number(m.income3) } : {}),
        // Dia em que a receita entrou (começo do mês financeiro); só gravado quando anotado.
        ...(financeIncomeDateValid(m.key, m.incomeDate) ? { incomeDate: String(m.incomeDate) } : {}),
        // Dia em que a 2ª entrada caiu; só gravado quando anotado (sem ele, dia 20).
        ...(financeIncome2DateValid(m.key, m.income2Date) ? { income2Date: String(m.income2Date) } : {}),
        // Aba Agora: valor separado da 1ª para a 2ª e "não guardar a sobra"
        // da 1ª/2ª. Também só gravados quando têm valor.
        ...(Number(m.move12) > 0 ? { move12: Math.round(Number(m.move12) * 100) / 100 } : {}),
        ...(m.keep1 === true ? { keep1: true } : {}),
        ...(m.keep2 === true ? { keep2: true } : {}),
        fixed: (Array.isArray(m.fixed) ? m.fixed : []).map((e) => ({ id: e.id || makeId(), name: String(e.name || ""), value: Number(e.value) || 0, paid: Boolean(e.paid), dueDay: normalizeDueDay(e.dueDay), seriesId: String(e.seriesId || ""), entrada: normalizeEntrada(e.entrada), ...(e.payeeId ? { payeeId: String(e.payeeId) } : {}) })),
        variable: (Array.isArray(m.variable) ? m.variable : []).map((e) => ({ id: e.id || makeId(), name: String(e.name || ""), value: Number(e.value) || 0, paid: Boolean(e.paid), category: FINANCE_CATEGORIES.includes(e.category) ? e.category : "", seriesId: String(e.seriesId || ""), entrada: normalizeEntrada(e.entrada) })),
        goals: (Array.isArray(m.goals) ? m.goals : []).filter(Boolean),
        checklist: (Array.isArray(m.checklist) ? m.checklist : []).map((c) => ({ id: c.id || makeId(), title: String(c.title || ""), done: Boolean(c.done) })).filter((c) => c.title),
        description: String(m.description || "")
      }))
    : [];
  const inv = raw.investments || {};
  return {
    months,
    budgets: normalizeBudgets(raw.budgets),
    budgetAlerts: normalizeBudgetAlerts(raw.budgetAlerts),
    investments: {
      emergency: normalizeInvestmentItem(inv.emergency, "Reserva de emergência", "emergency"),
      challenge: normalizeInvestmentItem(inv.challenge, "Desafio Itaú", "challenge"),
      reserves: (Array.isArray(inv.reserves) ? inv.reserves : []).map((r) => normalizeInvestmentItem(r)),
      goals: normalizeFinanceGoals(inv.goals)
    },
    debts: normalizeDebts(raw.debts),
    recurring: normalizeRecurring(raw.recurring),
    payees: normalizePayees(raw.payees),
    // Desafios de depósitos (aba Guardar). Só gravado quando existe algum.
    ...(Array.isArray(raw.challenges) && raw.challenges.length ? { challenges: normalizeChallenges(raw.challenges) } : {}),
    // Só gravado quando a pessoa excluiu o mês atual (ver financeStartKey).
    ...(startKey ? { startKey } : {})
  };
}
// ---- Desafios de depósitos (dados) ----
// Ficam em financeState.challenges (documento de Finanças, doc 2), então
// sincronizam, entram no backup e o conector do Claude lê. As faixas estão nos
// dados (não no código) para dar para criar outros desafios com outras metas.
//   { id, nome, meta, faixas: [{ valor, quantidade }], depositos: [{ id, valor, data }] }
// Cada quadradinho tem um id "valor-n": "10-3" é o 3º quadradinho de R$ 10.
// Atenção: esta função roda quando o app carrega (normalizeFinance), então não
// pode usar const/let declarados mais abaixo no app.js.
function defaultDepositChallenge() {
  return {
    id: "deposito5000",
    nome: "Desafio dos depósitos",
    meta: 5000,
    faixas: [
      { valor: 10, quantidade: 10 }, { valor: 20, quantidade: 10 }, { valor: 30, quantidade: 10 },
      { valor: 40, quantidade: 10 }, { valor: 50, quantidade: 10 }, { valor: 100, quantidade: 10 },
      { valor: 150, quantidade: 10 }, { valor: 200, quantidade: 5 }
    ],
    depositos: []
  };
}
function normalizeChallenges(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).map((c) => {
    if (!c || typeof c !== "object") return null;
    const id = String(c.id || "").trim();
    if (!id || seen.has(id)) return null;
    seen.add(id);
    // Faixas: valor e quantidade positivos; a mesma faixa repetida vira uma só.
    const byValue = new Map();
    (Array.isArray(c.faixas) ? c.faixas : []).forEach((f) => {
      const valor = Math.round((Number(f && f.valor) || 0) * 100) / 100;
      const qtd = Math.floor(Number(f && f.quantidade) || 0);
      if (valor > 0 && qtd > 0) byValue.set(valor, Math.min(500, (byValue.get(valor) || 0) + qtd));
    });
    const faixas = [...byValue.entries()].sort((a, b) => a[0] - b[0]).map(([valor, quantidade]) => ({ valor, quantidade }));
    // Depósitos: só os de quadradinhos que existem, um por quadradinho.
    const squares = new Map();
    faixas.forEach((f) => { for (let n = 1; n <= f.quantidade; n++) squares.set(`${f.valor}-${n}`, f.valor); });
    const marked = new Set();
    const depositos = (Array.isArray(c.depositos) ? c.depositos : []).map((d) => {
      const did = String(d && d.id || "");
      if (!squares.has(did) || marked.has(did)) return null;
      marked.add(did);
      const data = /^\d{4}-\d{2}-\d{2}$/.test(String(d.data || "")) ? String(d.data) : "";
      return { id: did, valor: squares.get(did), data };
    }).filter(Boolean);
    const total = faixas.reduce((n, f) => n + f.valor * f.quantidade, 0);
    return {
      id,
      nome: String(c.nome || "Desafio dos depósitos").slice(0, 80),
      meta: Number(c.meta) > 0 ? Math.round(Number(c.meta) * 100) / 100 : total,
      faixas,
      depositos
    };
  }).filter(Boolean);
}
// Números do desafio: guardado, falta, feitos e faixas com quadradinhos livres.
function challengeStats(c) {
  const guardado = c.depositos.reduce((n, d) => n + d.valor, 0);
  const totalDepositos = c.faixas.reduce((n, f) => n + f.quantidade, 0);
  const livres = c.faixas.map((f) => ({
    valor: f.valor,
    livres: f.quantidade - c.depositos.filter((d) => d.valor === f.valor).length
  })).filter((f) => f.livres > 0);
  return {
    guardado: Math.round(guardado * 100) / 100,
    falta: Math.max(0, Math.round((c.meta - guardado) * 100) / 100),
    feitos: c.depositos.length,
    totalDepositos,
    pct: c.meta > 0 ? Math.min(100, Math.round((guardado / c.meta) * 100)) : 0,
    livres
  };
}
function defaultFinanceState() {
  const state = {
    months: [{
      key: currentMonthKey(),
      label: monthLabelFor(currentMonthKey()),
      income: 0,
      income2: 0,
      fixed: [],
      variable: [],
      goals: [],
      checklist: [],
      description: ""
    }],
    budgets: {},
    budgetAlerts: {},
    investments: {
      emergency: normalizeInvestmentItem(null, "Reserva de emergência", "emergency"),
      challenge: normalizeInvestmentItem(null, "Desafio Itaú", "challenge"),
      reserves: [],
      goals: []
    },
    debts: [],
    recurring: [],
    payees: []
  };
  return state;
}
function saveFinance() {
  checkBudgetAlerts();
  localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(financeState));
  syncFinanceToCloud();
  syncPushRemindersSoon();
}
function syncFinanceToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!financeHydrated) return deferCloudWrite(FINANCE_ROW_ID);
  fsSet(FINANCE_ROW_ID, financeState).catch((error) => console.error("Finance sync error:", error));
}
// `previousBase`: a última versão que este aparelho tinha sincronizado antes
// desta (texto JSON). Só vem quando `data` é resposta do servidor (listener ou
// pergunta direta); sem ela, nenhum mês daqui é retirado.
// `merged`: os dados já são o resultado da junção com o que havia aqui
// (reconcileDoc/writeDocMerged), então valem como estão.
function applyFinanceRemote(data, { previousBase = null, merged = false } = {}) {
  financeHydrated = true;
  if (!data || !Array.isArray(data.months) || !data.months.length) return;
  // Adiado porque a pessoa está digitando: quando for aplicado, o que há aqui
  // pode ter mudado, então volta a valer a regra cuidadosa (sem `merged`).
  if (isTypingNow()) { retryRemoteApplyLater("finance", () => applyFinanceRemote(data, { previousBase })); return; }
  const incoming = normalizeFinance(data);
  isSyncingFinanceFromCloud = true;
  try {
    const byKey = new Map();
    incoming.months.forEach((m) => byKey.set(m.key, m));
    // Mês que existe aqui e não veio da nuvem: se é novo ou foi mexido neste
    // aparelho, fica. Se está igualzinho ao que já tinha sido sincronizado, é
    // porque foi excluído em outro aparelho — e sai daqui também. (Antes ele
    // ficava e subia de novo na gravação seguinte: o mês excluído "voltava".)
    let syncedMonths = null;
    const deletedElsewhere = (m) => {
      if (typeof previousBase !== "string") return false;
      try {
        if (!syncedMonths) {
          const base = JSON.parse(previousBase);
          syncedMonths = new Map((base && Array.isArray(base.months) ? base.months : []).map((x) => [x.key, x]));
        }
        const synced = syncedMonths.get(m.key);
        const normalized = (month) => stableStringify(normalizeFinance({ months: [month] }).months[0]);
        return Boolean(synced) && normalized(synced) === normalized(m);
      } catch { return false; }
    };
    if (!merged) financeState.months.forEach((m) => {
      if (!byKey.has(m.key)) {
        const hasContent =
          Number(m.income) > 0 ||
          Number(m.income2) > 0 ||
          Number(m.income3) > 0 ||
          m.fixed.length > 0 ||
          m.variable.length > 0 ||
          (m.goals && m.goals.length > 0) ||
          (m.checklist && m.checklist.length > 0) ||
          (m.description && m.description.length > 0);
        if (hasContent && !deletedElsewhere(m)) byKey.set(m.key, m);
      }
    });
    financeState = normalizeFinance({
      months: [...byKey.values()],
      investments: incoming.investments,
      budgets: incoming.budgets,
      debts: incoming.debts,
      recurring: incoming.recurring,
      payees: incoming.payees,
      challenges: incoming.challenges,
      // "Começar em" só anda para frente: vale o mais adiante dos dois lados.
      startKey: [incoming.startKey, financeState.startKey].filter(Boolean).sort().pop() || "",
      // Junta os alertas já disparados nos dois lados, para nenhum repetir.
      budgetAlerts: { ...(financeState.budgetAlerts || {}), ...incoming.budgetAlerts }
    });
  } finally {
    isSyncingFinanceFromCloud = false;
  }
localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(financeState));
  // Redesenhar a aba recria a tabela inteira e a página encolhe por um instante,
  // o que joga a rolagem para o topo. Guarda e devolve a posição para quem está
  // no meio do preenchimento não perder o lugar.
  const scrollBefore = window.scrollY;
  renderFinance();
  if (scrollBefore > 0) window.scrollTo({ top: scrollBefore });
  updateFinanceNavCount();
}

// Sync finance when window gains focus (catches up if realtime missed)
window.addEventListener("focus", () => {
  if (passwordReady) syncFinanceToCloud();
});
// Also sync on visibility change (mobile tab switch)
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && passwordReady) syncFinanceToCloud();
});

function ensureCurrentMonth() {
  const moved = applyFinanceSplitStart();
  const janFixed = applyFinanceJanuary2027();
  const key = financeMonthKeyNow();
  if ((moved || janFixed) && financeState.months.some((m) => m.key === key)) {
    financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === key);
    saveFinance();
    return;
  }
  // Nas duas entradas o mês é o ciclo: do dia 1 ao 5º dia útil ainda vale o
  // mês anterior. O mês do calendário criado vazio nesses dias (estado novo,
  // antes de saber da conta) ficava como o mais recente e travava o do ciclo.
  const early = financeSplitOn() && currentMonthKey() > key
    ? financeState.months.find((m) => m.key === currentMonthKey() && !m.income && !m.income2 && !m.income3 && !m.fixed.length && !m.variable.length && !(m.goals || []).length && !(m.checklist || []).length && !m.description)
    : null;
  if (early) {
    financeState.months = financeState.months.filter((m) => m !== early);
    financeActiveMonthIndex = 0;
    if (financeState.months.some((m) => m.key === key)) {
      financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === key);
      saveFinance();
      return;
    }
  }
  if (financeState.months.some((m) => m.key === key)) return;
  financeState.months.unshift({
    key: key,
    label: monthLabelFor(key),
    income: 0,
    income2: 0,
    fixed: [],
    variable: [],
    goals: [],
    checklist: [],
    description: ""
  });
  materializeRecurring(financeState.months[0]);
  saveFinance();
}
function nextMonthKeyOf(key) {
  const parts = key.split("-").map(Number);
  return monthKeyOf(new Date(parts[0], parts[1], 1));
}
function addNextMonth() {
  const maxKey = financeState.months.reduce((mx, m) => (String(m.key) > mx ? String(m.key) : mx), "");
  const baseKey = maxKey || financeMonthKeyNow();
  let nextKey = nextMonthKeyOf(baseKey);
  let guard = 0;
  while (financeState.months.some((m) => m.key === nextKey) && guard < 60) {
    nextKey = nextMonthKeyOf(nextKey);
    guard++;
  }
  financeState.months.push({
    key: nextKey,
    label: monthLabelFor(nextKey),
    income: 0,
    income2: 0,
    fixed: [],
    variable: [],
    goals: [],
    checklist: [],
    description: ""
  });
  financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === nextKey);
  const repeated = materializeRecurring(financeState.months[financeActiveMonthIndex]) + materializePayees(financeState.months[financeActiveMonthIndex]);
  saveFinance();
  renderFinance();
  showToast(monthLabelFor(nextKey) + " adicionado." + (repeated ? ` ${repeated} ${repeated === 1 ? "gasto repetido entrou" : "gastos repetidos entraram"} sozinho${repeated === 1 ? "" : "s"}.` : ""));
}

let boardMonthKey = null;

function boardMonth() {
  return financeState.months.find((m) => m.key === boardMonthKey) || financeActiveMonth();
}

function openFinanceBoard() {
  boardMonthKey = financeActiveMonth().key;
  renderFinanceBoard();
  $("#financeBoardBackdrop")?.classList.remove("hidden");
}
function closeFinanceBoard() {
  $("#financeBoardBackdrop")?.classList.add("hidden");
  boardMonthKey = null;
}
function renderFinanceBoard() {
  const m = boardMonth();
  if (!m) return;
  const goals = m.goals || (m.goals = []);
  const checklist = m.checklist || (m.checklist = []);
  $("#boardModalTitle").textContent = "Quadro de " + m.label;

  const goalsWrap = $("#boardGoalsList");
  goalsWrap.innerHTML = "";
  goals.forEach((g, i) => {
    const row = document.createElement("div");
    row.className = "board-item";
    const input = document.createElement("input");
    input.className = "board-text-input";
    input.value = g;
    input.addEventListener("input", () => { goals[i] = input.value; saveFinanceSoon(); });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "board-del";
    del.title = "Remover";
    del.innerHTML = "&times;";
    del.addEventListener("click", () => { goals.splice(i, 1); saveFinance(); renderFinanceBoard(); });
    row.appendChild(input);
    row.appendChild(del);
    goalsWrap.appendChild(row);
  });

  const checkWrap = $("#boardCheckList");
  checkWrap.innerHTML = "";
  checklist.forEach((item, i) => {
    const row = document.createElement("div");
    row.className = "board-item" + (item.done ? " done" : "");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "board-check";
    check.checked = item.done;
    check.addEventListener("change", () => { item.done = check.checked; saveFinanceSoon(); });
    const input = document.createElement("input");
    input.className = "board-text-input";
    input.value = item.title;
    input.addEventListener("input", () => { item.title = input.value; saveFinanceSoon(); });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "board-del";
    del.title = "Remover";
    del.innerHTML = "&times;";
    del.addEventListener("click", () => { checklist.splice(i, 1); saveFinance(); renderFinanceBoard(); });
    row.appendChild(check);
    row.appendChild(input);
    row.appendChild(del);
    checkWrap.appendChild(row);
  });

  const desc = $("#boardDescText");
  desc.value = m.description || "";
  $("#boardDescMeta").textContent = (m.description || "").length + " caracteres";
}
function addBoardGoal() {
  const m = boardMonth();
  const inp = $("#boardGoalInput");
  const val = inp.value.trim();
  if (!val) return inp.focus();
  (m.goals || (m.goals = [])).push(val);
  inp.value = "";
  saveFinance();
  renderFinanceBoard();
}
function addBoardCheck() {
  const m = boardMonth();
  const inp = $("#boardCheckInput");
  const val = inp.value.trim();
  if (!val) return inp.focus();
  (m.checklist || (m.checklist = [])).push({ id: makeId(), title: val, done: false });
  inp.value = "";
  saveFinance();
  renderFinanceBoard();
}
function deleteFinanceMonth(key) {
  const m = financeState.months.find((x) => x.key === key);
  if (!m) return;
  const count = m.fixed.length + m.variable.length;
  let msg = "Excluir " + m.label + "?";
  if (count > 0) msg = "Excluir " + m.label + " e todos os seus " + count + " gastos registrados?";
  // Excluir o mês atual: Finanças passa a começar no mês seguinte (senão o
  // mês atual seria recriado vazio na hora).
  const isCurrent = key === financeMonthKeyNow();
  const nextKey = nextMonthKeyOf(key);
  if (isCurrent) msg += "\n\nFinanças passa a começar em " + monthLabelFor(nextKey) + ". Não dá para desfazer.";
  if (!confirm(msg)) return;
  financeState.months = financeState.months.filter((x) => x.key !== key);
  if (isCurrent) financeState.startKey = nextKey;
  financeActiveMonthIndex = Math.max(0, financeActiveMonthIndex - 1);
  if (boardMonthKey === key) closeFinanceBoard();
  if (isCurrent) {
    ensureCurrentMonth();
    financeActiveMonthIndex = Math.max(0, financeState.months.findIndex((x) => x.key === nextKey));
  }
  saveFinance();
  renderFinance();
  showToast(m.label + " excluído." + (isCurrent ? " Finanças começa em " + monthLabelFor(nextKey) + "." : ""));
}

function financeActiveMonth() {
  ensureCurrentMonth();
  const idx = Math.min(Math.max(0, financeActiveMonthIndex), financeState.months.length - 1);
  return financeState.months[idx] || financeState.months[0];
}
// Todos os meses, para consultar (nenhum fica arquivado).
function financeArchivedMonths() {
  return financeState.months.slice();
}
function activeMonthTotals() {
  const m = financeActiveMonth();
  const fixed = sumEntries(m.fixed);
  const variable = sumEntries(m.variable);
  const total = fixed + variable;
  return { fixed, variable, total, income: monthIncome(m), remain: monthIncome(m) - total };
}
function monthIncome(m) {
  return (Number(m && m.income) || 0) + (Number(m && m.income2) || 0) + (Number(m && m.income3) || 0);
}
function financeTotalCount() {
  const m = financeActiveMonth();
  return (m.fixed || []).length + (m.variable || []).length;
}

function financeNavCountEl() {
  return $("#financeCount");
}
function updateFinanceNavCount() {
  const el = financeNavCountEl();
  if (el) {
    el.textContent = financeTotalCount();
    el.dataset.empty = String(financeTotalCount() === 0);
  }
}

function renderFinance() {
  if (!passwordReady) return;
  if (currentView !== "finance") return;
  const section = $("#financeSection");
  if (!section) return;
  section.classList.remove("hidden");
  updateFinanceNavCount();

  if (financeJustEntered) {
    financeJustEntered = false;
    financeTab = "now";
    const nowKey = financeMonthKeyNow();
    financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === nowKey);
    if (financeActiveMonthIndex < 0) financeActiveMonthIndex = financeState.months.findIndex((m) => m.key === latestFinanceMonthKey());
    if (financeActiveMonthIndex < 0) financeActiveMonthIndex = 0;
    pullFinanceFromCloud();
  }

  const m = financeActiveMonth();
  document.getElementById("financeMonthTitle").textContent = m.label;
  const subtitle = document.getElementById("financeMonthSubtitle");
  const nowKey = financeMonthKeyNow();
  subtitle.textContent = m.key === nowKey ? "Mês atual · ritmo das suas finanças."
    : m.key < nowKey ? "Mês anterior · dá para consultar e editar normalmente."
    : "Mês seguinte · planejamento.";
  renderFinanceTabs();
  renderFinanceNow();

  renderMonthChips();
  renderFinanceSummary();
  renderFinanceRows("fixed");
  renderFinanceRows("variable");
  renderFinanceChart();
  renderBudgets();
  renderDebts();
  renderInvestments();
  renderFinanceChallenges();
  renderArchive();
}

// ==================== Utilitários de data e arquivo ====================
function formatShortDate(dateStr) {
  const d = new Date(dateStr + "T12:00:00");
  if (isNaN(d)) return dateStr;
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(d).replace(".", "");
}
function formatDateWithYear(iso) {
  const d = new Date(iso + "T12:00:00");
  if (isNaN(d)) return iso;
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" }).format(d);
}
function formatMinutes(total) {
  const h = Math.floor(total / 60);
  const m = Math.round(total % 60);
  return h ? `${h}h${m ? String(m).padStart(2, "0") : ""}` : `${m} min`;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---- Datas e busca (vieram dos Estudos antigos) ----
// Ignora maiúsculas e acentos ("revisao" encontra "Revisão").
function normalizeSearchText(text) {
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
// Destaca as palavras buscadas no texto (já escapado).
function highlightSearch(text, query) {
  const original = String(text || "");
  const words = String(query || "").split(/\s+/).filter(Boolean);
  if (!words.length) return escapeHtml(original);
  const plain = normalizeSearchText(original);
  // Normalizar pode mudar o tamanho da string (ex.: "ﬁ"); nesse caso não destaca.
  if (plain.length !== original.length) return escapeHtml(original);
  const marks = new Array(original.length).fill(false);
  words.forEach((word) => {
    let from = 0;
    for (let at = plain.indexOf(word, from); at !== -1; at = plain.indexOf(word, from)) {
      for (let i = at; i < at + word.length; i++) marks[i] = true;
      from = at + word.length;
    }
  });
  let html = "";
  let open = false;
  for (let i = 0; i < original.length; i++) {
    if (marks[i] && !open) { html += "<mark>"; open = true; }
    if (!marks[i] && open) { html += "</mark>"; open = false; }
    html += escapeHtml(original[i]);
  }
  return html + (open ? "</mark>" : "");
}
function dateOfIsoSafe(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
function addDaysIso(iso, days) {
  const d = dateOfIsoSafe(iso);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}
// ==================== Estudos · Entrada da tela ====================
// Cinco módulos (16-estudos-*.js): Meu dia · Edital · Erros · Radar · Biblioteca.
// Os documentos 4, 6 e 10 (estudos anteriores) continuam na nuvem, intactos, e
// seguem nos backups diários como arquivados.
const HEALTH_ROW_ID = 3;      // Saúde (arquivada)
const STUDIES_ROW_ID = 4;     // Estudos antigos (arquivado)
const STUDY_LIB_ROW_ID = 6;   // Jurisprudência e provas (arquivado)
const WORKOUT_ROW_ID = 8;     // Treinos (arquivado)
// Cópias locais dos Estudos antigos: só a nuvem e os backups guardam esses dados agora.
try { ["ritmo-studies-v1", "ritmo-study-lib-v1"].forEach((k) => localStorage.removeItem(k)); } catch {}

let studiesTab = "dia";

// O contador do menu mostra as revisões vencidas (assuntos e erros).
function studiesCountBadge() {
  return estReviewsDueOn(today()) + estReviewsLateOn(today());
}

function updateStudiesNavCount() {
  const el = $("#studiesCount");
  if (el) el.textContent = studiesCountBadge();
}

function renderStudies() {
  if (currentView !== "studies") return;
  updateStudiesNavCount();
  $$("#studiesTabs [data-studies-tab]").forEach((t) => t.classList.toggle("active", t.dataset.studiesTab === studiesTab));
  renderEstTab();
}

function setStudiesTab(tab) {
  studiesTab = EST_TABS.includes(tab) ? tab : "dia";
  renderStudies();
}

function initStudiesScreen() {
  $("#studiesTabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-studies-tab]");
    if (btn) { setStudiesTab(btn.dataset.studiesTab); window.scrollTo({ top: 0 }); }
  });
}
// ==================== Estudos · Biblioteca · Janela genérica ====================
// Uma janela só (#anpdDialog, nome herdado da antiga preparação ANPD) serve a
// todos os formulários da Biblioteca: título, corpo em HTML e o que fazer ao
// salvar. onSubmit devolve algo verdadeiro para fechar ("saved" redesenha Estudos).
let appDialogSubmit = null;
function appOpenDialog(title, body, onSubmit, { submit = "Salvar", extra = "" } = {}) {
  const backdrop = $("#anpdDialogBackdrop");
  const box = $("#anpdDialog");
  if (!backdrop || !box) return;
  appDialogSubmit = onSubmit;
  box.innerHTML = `<div class="modal-header"><h2>${escapeHtml(title)}</h2><button class="icon-button" type="button" data-an-close aria-label="Fechar">×</button></div>
    <form id="anpdDialogForm" class="an-form">${body}<div class="modal-actions an-modal-actions">${extra}<span class="an-spacer"></span><button class="secondary-button" type="button" data-an-close>Cancelar</button><button class="primary-button" type="submit">${escapeHtml(submit)}</button></div></form>`;
  backdrop.classList.remove("hidden");
  setTimeout(() => box.querySelector("input, select, textarea")?.focus(), 30);
}
function appCloseDialog() {
  $("#anpdDialogBackdrop")?.classList.add("hidden");
  appDialogSubmit = null;
}
const appField = (label, control, hint) => `<label class="an-field">${label}${control}${hint ? `<small>${hint}</small>` : ""}</label>`;
const appOptions = (list, current) => list.map(([v, l]) => `<option value="${escapeHtml(v)}"${String(v) === String(current) ? " selected" : ""}>${escapeHtml(l)}</option>`).join("");
const appVal = (form, name) => (form.elements[name] ? form.elements[name].value : "");

function initAppDialog() {
  const backdrop = $("#anpdDialogBackdrop");
  backdrop?.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-an-close]")) appCloseDialog();
  });
  $("#anpdDialog")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!appDialogSubmit) return;
    const result = appDialogSubmit(e.target);
    if (!result) return;
    appCloseDialog();
    renderStudies();
  });
}
initAppDialog();
// ==================== Estudos · Cronograma ====================
// Distribui as aulas dos oito cursos (02-cursos-anpd.js) até a prova.
//
// As datas não são gravadas: só o que foi feito (estState.plan.done). O resto é
// recalculado a partir de hoje, então atrasar ou adiantar não exige remarcar.
//   1ª volta: aulas intercaladas e o simulado de cada bloco concluído; a vaga que
//   sobrar na revisão adianta a 2ª volta de blocos já vistos há duas semanas;
//   2ª volta: letra da lei e simulado de cada bloco, de novo;
//   reta final (14 dias): simulados gerais e discursivas, mais o que faltar da
//   2ª volta no tempo que sobrar; na véspera, só revisão.
// O tempo por dia e os dias sem estudo vêm de "Metas".
const PLAN_SLOT = 30;           // aula, simulado de bloco, segunda volta
const PLAN_LONG = 60;           // simulado geral, discursiva completa
const PLAN_ERRORS = 30;         // revisão diária dos erros nos cursos
const PLAN_FINAL_DAYS = 14;
const PLAN_GAP = 14;            // dias entre o simulado do bloco e a segunda volta adiantada
const PLAN_ESSAYS = 4;          // discursivas completas na reta final

const PLAN_COURSES = CURSOS_ANPD.map((c) => ({
  ...c,
  blocks: c.blocks.map(([name, subjects, lessons], i) => ({ n: i + 1, name, subjects, lessons: lessons.map((title, j) => ({ id: `${c.id}:${i + 1}.${j + 1}`, code: `${i + 1}.${j + 1}`, title })) }))
}));
// Todas as atividades possíveis, pelo id gravado em plan.done.
const PLAN_ITEMS = new Map();
PLAN_COURSES.forEach((c) => {
  c.blocks.forEach((b) => {
    b.lessons.forEach((l) => PLAN_ITEMS.set(l.id, { id: l.id, type: "aula", minutes: PLAN_SLOT, course: c, block: b, label: `Aula ${l.code}: ${l.title}` }));
    PLAN_ITEMS.set(`${c.id}:s${b.n}`, { id: `${c.id}:s${b.n}`, type: "simulado", minutes: PLAN_SLOT, course: c, block: b, label: `Simulado do bloco ${b.n}: ${b.name}` });
    PLAN_ITEMS.set(`${c.id}:v${b.n}`, { id: `${c.id}:v${b.n}`, type: "volta", minutes: PLAN_SLOT, course: c, block: b, label: `Segunda volta do bloco ${b.n}: ${b.name}` });
  });
  for (let n = 1; n <= c.finals; n++) PLAN_ITEMS.set(`${c.id}:g${n}`, { id: `${c.id}:g${n}`, type: "geral", minutes: PLAN_LONG, course: c, label: `Simulado geral ${n}, com 40 itens` });
});
for (let n = 1; n <= PLAN_ESSAYS; n++) PLAN_ITEMS.set(`disc:${n}`, { id: `disc:${n}`, type: "discursiva", minutes: PLAN_LONG, label: `Discursiva completa ${n}, com tempo marcado` });
// Treino curto, um por semana na 1ª volta (id pela segunda-feira da semana).
function planItem(id) {
  if (PLAN_ITEMS.has(id)) return PLAN_ITEMS.get(id);
  return /^disc:\d{4}-\d{2}-\d{2}$/.test(id) ? { id, type: "discursiva", minutes: PLAN_SLOT, label: "Treino de discursiva: roteiro e um parágrafo" } : null;
}

// Minutos do dia: conteúdo novo e revisão (já sem os erros).
function planBudget(iso) {
  const s = estState.settings;
  if (s.restDays.includes(dateOfIsoSafe(iso).getDay())) return null;
  const total = estIsLongDay(iso) ? s.longMinutes : s.newMinutes + s.reviewMinutes;
  const share = s.newMinutes + s.reviewMinutes ? s.newMinutes / (s.newMinutes + s.reviewMinutes) : 1;
  const fresh = Math.floor((total * share) / PLAN_SLOT);
  const rest = Math.max(0, total - fresh * PLAN_SLOT);
  const errors = Math.min(PLAN_ERRORS, rest);
  return { total, errors, fresh, extra: Math.floor((rest - errors) / PLAN_SLOT) };
}

// Aulas alternando as matérias: a próxima é sempre a do curso mais atrasado em
// proporção, sem repetir matéria no dia enquanto houver outra.
function planBuild(iso) {
  const now = iso || today();
  const first = estState.plan.start > now ? estState.plan.start : now;
  const exam = estState.examDate;
  const eve = addDaysIso(exam, -1);
  const finalStart = addDaysIso(exam, -PLAN_FINAL_DAYS);
  // O que foi feito hoje continua na lista de hoje, marcado.
  const doneToday = new Set(estState.plan.done.filter((x) => first === now && x.date >= now).map((x) => x.id));
  const gone = new Set(estState.plan.done.map((x) => x.id).filter((id) => !doneToday.has(id)));

  const courses = PLAN_COURSES.map((c) => {
    const lessons = c.blocks.flatMap((b) => b.lessons.map((l) => l.id));
    return { c, lessons, taken: lessons.filter((id) => gone.has(id)).length };
  });
  const queue = (kind) => {
    // Um bloco de cada matéria por vez, na ordem dos cursos.
    const out = [];
    for (let i = 0; i < 20; i++) PLAN_COURSES.forEach((c) => { const id = `${c.id}:${kind}${i + 1}`; if (PLAN_ITEMS.has(id) && !gone.has(id)) out.push(id); });
    return out;
  };
  const seconds = queue("v");
  const finals = [];
  const generals = queue("g");
  const essays = Array.from({ length: PLAN_ESSAYS }, (_, i) => `disc:${i + 1}`).filter((id) => !gone.has(id));
  const step = Math.max(1, Math.ceil(generals.length / Math.max(1, essays.length)));
  generals.forEach((id, i) => { finals.push(id); if ((i + 1) % step === 0 && essays.length) finals.push(essays.shift()); });
  finals.push(...essays);

  const use = (id, items) => { gone.add(id); items.push(planItem(id)); };
  const nextLesson = (used) => {
    const open = courses.filter((x) => x.taken < x.lessons.length);
    const pool = open.filter((x) => !used.has(x.c.id));
    return (pool.length ? pool : open).sort((a, b) => (a.taken + 0.5) / a.lessons.length - (b.taken + 0.5) / b.lessons.length)[0];
  };
  const nextSim = () => {
    for (const c of PLAN_COURSES) for (const b of c.blocks) {
      const id = `${c.id}:s${b.n}`;
      if (!gone.has(id) && b.lessons.every((l) => gone.has(l.id))) return id;
    }
    return "";
  };
  const drop = (list) => { while (list.length && gone.has(list[0])) list.shift(); return list[0] || ""; };

  // Segunda volta adiantada: só de bloco com simulado feito há PLAN_GAP dias ou mais.
  const simOn = new Map(estState.plan.done.map((x) => [x.id, x.date]));
  const ripe = (id, d) => { const at = simOn.get(id.replace(":v", ":s")); return !!at && at <= addDaysIso(d, -PLAN_GAP); };

  const days = [];
  let firstEnd = "", essayWeek = "";
  for (let d = first; d < exam; d = addDaysIso(d, 1)) {
    if (d > now) doneToday.forEach((id) => gone.add(id));
    courses.forEach((x) => { x.taken = x.lessons.filter((id) => gone.has(id)).length; });
    const budget = planBudget(d);
    if (!budget) { days.push({ date: d, rest: true, items: [], errors: 0 }); continue; }
    const items = [];
    const day = { date: d, items, errors: budget.errors, phase: "final" };
    days.push(day);
    if (d === eve) { day.eve = true; continue; }
    const pendingLessons = courses.some((x) => x.taken < x.lessons.length);
    if (pendingLessons) {
      day.phase = "primeira";
      const used = new Set();
      for (let i = 0; i < budget.fresh; i++) {
        const x = nextLesson(used);
        if (!x) break;
        // Aulas podem ter sido marcadas fora de ordem: pega a primeira que falta.
        use(x.lessons.find((id) => !gone.has(id)), items);
        x.taken++;
        used.add(x.c.id);
      }
      if (!courses.some((x) => x.taken < x.lessons.length)) firstEnd = d;
      for (let i = 0; i < budget.extra; i++) {
        const sim = nextSim();
        const essay = "disc:" + estWeekStart(d);
        if (sim) { use(sim, items); simOn.set(sim, d); }
        else if (essayWeek !== essay && !gone.has(essay)) { essayWeek = essay; use(essay, items); }
        else {
          const early = seconds.find((id) => !gone.has(id) && ripe(id, d));
          if (!early) break;
          use(early, items);
        }
      }
      continue;
    }
    const slots = budget.fresh + budget.extra;
    let left = slots * PLAN_SLOT;
    if (d < finalStart) day.phase = "segunda";
    while (left >= PLAN_SLOT) {
      const id = nextSim() || (d < finalStart ? drop(seconds) : "");
      if (id) { use(id, items); left -= PLAN_SLOT; continue; }
      const last = d >= finalStart && left >= PLAN_LONG ? drop(finals) : "";
      if (last) { use(last, items); left -= PLAN_LONG; continue; }
      // O tempo que sobra na reta final recebe a segunda volta que não coube antes.
      const late = drop(seconds);
      if (!late) break;
      use(late, items);
      left -= PLAN_SLOT;
    }
  }
  const missing = (type) => [...PLAN_ITEMS.values()].filter((x) => x.type === type && !gone.has(x.id)).length;
  return { days, firstEnd, finalStart, eve, first, doneToday,
    missing: { lessons: missing("aula"), sims: missing("simulado"), seconds: missing("volta"), finals: missing("geral") + missing("discursiva") } };
}

const planDone = (id) => estState.plan.done.some((x) => x.id === id);
function planStats() {
  const count = (type) => { const all = [...PLAN_ITEMS.values()].filter((x) => x.type === type); return { total: all.length, done: all.filter((x) => planDone(x.id)).length }; };
  return { lessons: count("aula"), sims: count("simulado"), seconds: count("volta"), finals: count("geral") };
}
// Marcar uma aula também anda com o assunto do edital: o primeiro toque põe "em
// andamento"; com todas as aulas dele feitas, vira "estudado".
function planToggle(id, done) {
  const item = planItem(id);
  if (!item) return;
  estState.plan.done = estState.plan.done.filter((x) => x.id !== id);
  if (done) {
    estState.plan.done.push({ id, date: today() });
    if (item.type === "aula") item.block.subjects.forEach((sid) => {
      estStartSubject(sid);
      const all = PLAN_COURSES.flatMap((c) => c.blocks).filter((b) => b.subjects.includes(sid)).flatMap((b) => b.lessons);
      if (estProgress(sid).status === "andamento" && all.every((l) => planDone(l.id))) estSetStatusQuiet(sid, "estudado");
    });
  }
  estCommit();
}

// ---------------- Telas ----------------
const planWeekday = (iso) => ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][dateOfIsoSafe(iso).getDay()];
const planShort = (iso) => iso.slice(8) + "/" + iso.slice(5, 7);
const planColor = (item) => (item.course ? (EDITAL_DISCIPLINE_BY_ID.get(item.course.id) || { color: "#5d6fb0" }).color : "#8a8094");
function planItemHtml(item, withFocus) {
  const done = planDone(item.id);
  const sid = item.block && item.block.subjects[0];
  const materials = withFocus && sid ? estMaterialsOf(sid) : [];
  const hint = item.type === "volta" ? " · letra da lei e simulado de novo" : "";
  return `<li class="es-plan-item${done ? " done" : ""}" style="--d:${planColor(item)}">
    <label class="es-check"><input type="checkbox" data-es-plan="${estEsc(item.id)}"${done ? " checked" : ""}/> <span><b>${estEsc(item.label)}</b><small>${estEsc(item.course ? item.course.name : "Prova discursiva")} · ${item.minutes} min${hint}</small></span></label>
    <span class="es-row">${item.course ? `<a class="es-btn" href="${item.course.url}" target="_blank" rel="noopener noreferrer">Abrir curso ↗</a>` : ""}${withFocus && !done ? estBtn("focus", "▶ Foco", `data-id="${sid || ""}" data-kind="${item.type === "aula" ? "novo" : "revisao"}"`) : ""}</span>
    ${materials.length ? `<ul class="es-mats">${materials.map((m) => estMaterialHtml(m)).join("")}</ul>` : ""}</li>`;
}
const planErrorsHtml = (day) => (day.errors ? `<li class="es-plan-item" style="--d:#c9b6d3"><span><b>${day.eve ? "Véspera: só revisão leve dos erros" : "Erros vencidos, na aba Revisão dos cursos"}</b><small>${day.errors} min</small></span></li>` : "");
const planMinutes = (day) => day.errors + day.items.reduce((n, x) => n + x.minutes, 0);

function planTodayCard(iso) {
  const plan = planBuild(iso);
  const day = plan.days.find((d) => d.date === iso);
  const more = `<div class="es-row">${estBtn("tab", "Ver o cronograma", `data-tab="plano"`)}</div>`;
  if (!day) return iso < plan.first ? estCard("Cronograma dos cursos", `começa em ${estDate(plan.first)}`, `<p class="es-muted">Para adiantar, marque qualquer aula no cronograma: as datas se ajustam.</p>${more}`) : "";
  if (day.rest) return estCard("Cronograma de hoje", "dia sem estudo", `<p class="es-muted">Descanso. O cronograma segue no próximo dia de estudo.</p>${more}`);
  return estCard("Cronograma de hoje", estMin(planMinutes(day)), `<ul class="es-plan">${planErrorsHtml(day)}${day.items.map((x) => planItemHtml(x, true)).join("")}</ul>${more}`);
}

function estPlanHtml() {
  const iso = today();
  const plan = planBuild(iso);
  const stats = planStats();
  const m = plan.missing;
  const stat = (label, x) => `<div class="es-stat"><small>${label}</small><b>${x.done}/${x.total}</b></div>`;
  const warn = [m.lessons && plural(m.lessons, "aula", "aulas"), m.sims && plural(m.sims, "simulado de bloco", "simulados de bloco"), m.seconds && plural(m.seconds, "bloco sem segunda volta", "blocos sem segunda volta"), m.finals && plural(m.finals, "simulado ou discursiva da reta final", "simulados ou discursivas da reta final")].filter(Boolean);
  const rest = estState.settings.restDays;
  let html = `<div class="es-hero"><div><h2>Cronograma</h2><p>${plan.firstEnd ? `1ª volta até ${estDate(plan.firstEnd)}` : m.lessons ? "A 1ª volta não cabe antes da prova" : "1ª volta concluída"} · prova em ${estDate(estState.examDate)}</p></div>${estBtn("settings", "⚙ Horas e dias")}</div>`;
  if (warn.length) html += estCard("Neste ritmo não cabe tudo", "", `<p class="es-muted">Ficam de fora: ${warn.join(", ")}. Aumente as horas ou os dias em “Horas e dias”.</p>`, "es-alert");
  html += estCard("Como está dividido", "", `<div class="es-stats">${stat("Aulas", stats.lessons)}${stat("Simulados de bloco", stats.sims)}${stat("Segunda volta", stats.seconds)}${stat("Simulados gerais", stats.finals)}</div>
    <p class="es-muted">Reta final de ${planShort(plan.finalStart)} a ${planShort(plan.eve)}. ${rest.length ? `Sem estudo: ${rest.map((n) => ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][n]).join(", ")}.` : "Todos os dias da semana têm estudo."} Se atrasar ou adiantar, o que falta é redistribuído a partir de hoje.</p>
    <label class="es-field">Começar em<input type="date" data-es-plan-start value="${estState.plan.start}" max="${plan.eve}"/></label>`);
  const phases = { primeira: "1ª volta", segunda: "2ª volta", final: "reta final" };
  const weeks = new Map();
  plan.days.forEach((d) => { const w = estWeekStart(d.date); if (!weeks.has(w)) weeks.set(w, []); weeks.get(w).push(d); });
  [...weeks].forEach(([w, days], i) => {
    const key = "w:" + w;
    const names = [...new Set(days.filter((d) => d.phase).map((d) => phases[d.phase]))].join(" e ");
    // A primeira semana já vem aberta; fechar fica lembrado como "!w:".
    const open = estOpen.has(key) || (i === 0 && !estOpen.has("!" + key));
    html += `<details class="es-card" data-es-open="${key}"${open ? " open" : ""}><summary><b>Semana de ${planShort(w)}</b><small>${names} · ${estMin(days.reduce((n, d) => n + planMinutes(d), 0))}</small></summary>
      ${days.map((d) => `<h4>${d.date === iso ? "Hoje, " : ""}${planWeekday(d.date)} ${planShort(d.date)}${d.rest ? " · sem estudo" : ""}</h4>${d.rest ? "" : `<ul class="es-plan">${planErrorsHtml(d)}${d.items.map((x) => planItemHtml(x, d.date === iso)).join("")}</ul>`}`).join("")}</details>`;
  });
  const done = estState.plan.done.slice().sort((a, b) => b.date.localeCompare(a.date)).filter((x) => !plan.doneToday.has(x.id)).slice(0, 200);
  if (done.length) html += `<details class="es-card" data-es-open="plan-done"${estOpen.has("plan-done") ? " open" : ""}><summary><b>Já feitos</b><small>${done.length}</small></summary><ul class="es-plan">${done.map((x) => planItemHtml(planItem(x.id))).join("")}</ul></details>`;
  return html;
}
// ==================== Estudos · Lógica ====================
// Mexe nos dados (sem HTML). Toda alteração termina em estCommit().

function estAfterChange() {
  try {
    if (currentView === "studies") {
      const y = window.scrollY;
      renderStudies();
      if (y > 0) window.scrollTo({ top: y });
    }
    if (currentView === "today" || currentView === "week" || currentView === "calendar") render();
    updateStudiesNavCount();
  } catch (e) { console.warn("estAfterChange:", e); }
}
function estCommit() { saveEst(); estAfterChange(); }

// ---- Assuntos ----
// Só os assuntos já tocados são gravados; os outros são "não iniciado".
function estProgress(id) {
  return estState.subjects.find((x) => x.id === id) || { id, status: "nao", studiedAt: "", doneSubs: [], reviews: [] };
}
function estProgressRef(id) {
  let p = estState.subjects.find((x) => x.id === id);
  if (!p) { p = { id, status: "nao", studiedAt: "", doneSubs: [], reviews: [] }; estState.subjects.push(p); }
  return p;
}
function estSetStatusQuiet(id, status) {
  if (!EDITAL_SUBJECT_BY_ID.has(id) || !EST_STATUS[status]) return;
  const p = estProgressRef(id);
  p.status = status;
  if (status === "nao") { p.reviews = []; p.studiedAt = ""; }
  if ((status === "estudado" || status === "revisado") && !p.studiedAt) p.studiedAt = today();
  // Assunto estudado volta para revisão em 1, 7 e 30 dias.
  if (status === "estudado" && !p.reviews.length) p.reviews = EST_REVIEW_DAYS.map((d) => ({ id: "r" + d, days: d, due: addDaysIso(today(), d), done: "" }));
}
function estSetStatus(id, status) { estSetStatusQuiet(id, status); estCommit(); }
function estStartSubject(id) {
  if (estProgress(id).status === "nao") estSetStatusQuiet(id, "andamento");
}
function estToggleSub(id, subId, done) {
  const subject = EDITAL_SUBJECT_BY_ID.get(id);
  if (!subject) return;
  const p = estProgressRef(id);
  p.doneSubs = p.doneSubs.filter((x) => x !== subId);
  if (done) p.doneSubs.push(subId);
  if (done) estStartSubject(id);
  if (subject.subs.every((s) => p.doneSubs.includes(s.id)) && (p.status === "nao" || p.status === "andamento")) estSetStatusQuiet(id, "estudado");
  estCommit();
}
// "Revisei": quita a revisão vencida mais antiga (e as outras vencidas junto).
function estReviewSubjectQuiet(id) {
  const p = estProgress(id);
  const due = p.reviews.filter((r) => !r.done && r.due <= today());
  if (!due.length) return false;
  due.forEach((r) => { r.done = today(); });
  p.status = "revisado";
  return true;
}
function estDueSubjects(iso) {
  const now = iso || today();
  return estState.subjects.map((p) => ({ p, due: p.reviews.filter((r) => !r.done && r.due <= now).map((r) => r.due).sort()[0] }))
    .filter((x) => x.due).sort((a, b) => a.due.localeCompare(b.due))
    .map((x) => ({ subject: EDITAL_SUBJECT_BY_ID.get(x.p.id), due: x.due }));
}

const estDisciplineHours = (disciplineId) => estState.weights[disciplineId] || EDITAL_DISCIPLINE_BY_ID.get(disciplineId).hours;
const estWeight = (subject) => estDisciplineHours(subject.disciplineId) / EDITAL_DISCIPLINE_BY_ID.get(subject.disciplineId).subjects.length;

// 1 a 3 assuntos para hoje: revisões vencidas, depois os em andamento, depois os
// de maior peso. Sempre sobra pelo menos uma vaga para conteúdo.
function estSuggestions(iso) {
  const byWeight = (a, b) => estWeight(b) - estWeight(a) || a.number - b.number;
  const status = (s) => estProgress(s.id).status;
  const reviews = estDueSubjects(iso).map((x) => ({ subject: x.subject, kind: "revisao", due: x.due }));
  const open = EDITAL_SUBJECTS.filter((s) => status(s) === "andamento").sort(byWeight);
  const fresh = EDITAL_SUBJECTS.filter((s) => status(s) === "nao").sort(byWeight);
  const used = new Set(reviews.slice(0, 2).map((r) => r.subject.id));
  const content = [];
  const room = () => 3 - Math.min(2, reviews.length);
  const take = (pool, distinct) => pool.forEach((s) => {
    if (content.length >= room() || used.has(s.id)) return;
    if (distinct && content.some((c) => c.subject.disciplineId === s.disciplineId)) return;
    used.add(s.id);
    content.push({ subject: s, kind: "novo" });
  });
  take(open, false);
  take(fresh, true);
  take(fresh, false);
  return reviews.slice(0, 2).concat(content);
}

// ---- Metas e números ----
function estIsLongDay(iso) { return estState.settings.longDays.includes(dateOfIsoSafe(iso).getDay()); }
function estDayGoal(iso) {
  const s = estState.settings;
  if (estBeforeStart(iso) || s.restDays.includes(dateOfIsoSafe(iso).getDay())) return 0;
  return estIsLongDay(iso) ? s.longMinutes : s.newMinutes + s.reviewMinutes;
}
function estBeforeStart(iso) {
  return Boolean(estState.startDate) && iso < estState.startDate;
}
// Alertas: datas com orientação nos próximos 14 dias e, enquanto as inscrições
// estiverem abertas, o prazo final delas.
function estAlerts(iso) {
  const now = iso || today();
  const anpd = estState.contests.find((c) => c.id === "anpd");
  const opens = anpd && anpd.dates.find((d) => d.id === "anpd-ini");
  return estUpcomingDates(now).filter((d) => d.contest.id === "anpd" && EST_DATE_TIPS[d.id]
    && (d.days <= 14 || (d.id === "anpd-fim" && opens && now >= opens.date)));
}
function estMinutesByDay() {
  const map = new Map();
  estState.sessions.forEach((x) => map.set(x.date, (map.get(x.date) || 0) + x.minutes));
  return map;
}
function estMinutesOn(iso, kind) {
  return estState.sessions.filter((x) => x.date === iso && (!kind || x.kind === kind)).reduce((n, x) => n + x.minutes, 0);
}
function estWeekStart(iso) {
  return addDaysIso(iso, -((dateOfIsoSafe(iso).getDay() + 6) % 7)); // segunda
}
// Dias seguidos com a meta mínima. Hoje ainda sem cumprir não quebra a conta.
function estStreak(iso) {
  const days = estMinutesByDay();
  const met = (d) => (days.get(d) || 0) >= estState.settings.minMinutes;
  let cursor = met(iso) ? iso : addDaysIso(iso, -1);
  let n = 0;
  while (met(cursor)) { n++; cursor = addDaysIso(cursor, -1); }
  return n;
}
function estWeekStats(iso) {
  const start = estWeekStart(iso);
  const prev = addDaysIso(start, -7);
  const inRange = (from, to) => estState.sessions.filter((x) => x.date >= from && x.date <= to);
  const week = inRange(start, addDaysIso(start, 6));
  const sum = (l, k) => l.reduce((n, x) => n + x[k], 0);
  const elapsed = Math.round((dateOfIsoSafe(iso) - dateOfIsoSafe(start)) / 86400000) + 1;
  const questions = sum(week, "questions");
  return {
    minutes: sum(week, "minutes"),
    lastMinutes: sum(inRange(prev, addDaysIso(prev, 6)), "minutes"),
    average: Math.round(sum(week, "minutes") / elapsed),
    questions,
    pct: questions ? Math.round((sum(week, "correct") / questions) * 100) : null
  };
}
function estEditalStats() {
  const count = { nao: 0, andamento: 0, estudado: 0, revisado: 0 };
  EDITAL_SUBJECTS.forEach((s) => count[estProgress(s.id).status]++);
  const total = EDITAL_SUBJECTS.length;
  const studied = count.estudado + count.revisado;
  return { count, total, studied, pending: total - studied, reviewed: count.revisado, pct: Math.round((studied / total) * 100) };
}
function estDaysUntil(date, iso) {
  return Math.round((dateOfIsoSafe(date) - dateOfIsoSafe(iso || today())) / 86400000);
}
function estUpcomingDates(iso) {
  const now = iso || today();
  return estState.contests.flatMap((c) => c.dates.map((d) => ({ contest: c, ...d, days: estDaysUntil(d.date, now) })))
    .filter((d) => d.days >= 0).sort((a, b) => a.date.localeCompare(b.date));
}

// ---- Sessões ----
function estAddSession(data) {
  estState.sessions.push({ id: makeId(), createdAt: Date.now(), date: today(), ...data });
}
// Fim de um estudo: registra o tempo e atualiza o assunto.
// opts: { subjectId, kind, minutes, questions, correct, note, subs, studied, reviewed, date }
function estRegisterStudy(o) {
  estAddSession({ subjectId: o.subjectId || "", free: o.free || "", kind: o.kind, minutes: o.minutes || 0, questions: o.questions || 0, correct: o.correct || 0, note: o.note || "", date: o.date || today() });
  if (o.subjectId) {
    estStartSubject(o.subjectId);
    if (o.subs) estProgressRef(o.subjectId).doneSubs = o.subs.slice();
    if (o.reviewed) estReviewSubjectQuiet(o.subjectId);
    const status = estProgress(o.subjectId).status;
    if (o.studied && status !== "revisado") estSetStatusQuiet(o.subjectId, "estudado");
  }
  estCommit();
}
function estDeleteSession(id) {
  estState.sessions = estState.sessions.filter((x) => x.id !== id);
  estCommit();
}

// ---- Cronômetro (modo foco) ----
// Guarda o horário de início, não uma contagem: continua certo com a tela do
// celular apagada ou o app fechado.
function estFocusGet() {
  try {
    const f = JSON.parse(localStorage.getItem(EST_FOCUS_KEY) || "null");
    return f && typeof f === "object" && (!authUser || f.uid === authUser.uid) ? f : null;
  } catch { return null; }
}
function estFocusSet(f) {
  try {
    if (f) localStorage.setItem(EST_FOCUS_KEY, JSON.stringify(f));
    else localStorage.removeItem(EST_FOCUS_KEY);
  } catch {}
}
function estFocusStart(subjectId, kind) {
  estFocusSet({ uid: authUser ? authUser.uid : "", subjectId: subjectId || "", kind: kind === "revisao" ? "revisao" : "novo", date: today(), startedAt: Date.now(), banked: 0 });
  if (subjectId && kind !== "revisao") { estStartSubject(subjectId); estCommit(); }
}
function estFocusSeconds(f) {
  return Math.max(0, Math.floor((f.banked + (f.startedAt ? Date.now() - f.startedAt : 0)) / 1000));
}
function estFocusPause() {
  const f = estFocusGet();
  if (!f) return;
  if (f.startedAt) { f.banked += Date.now() - f.startedAt; f.startedAt = 0; }
  else f.startedAt = Date.now();
  estFocusSet(f);
}

// ---- Caderno de erros ----
function estSaveError(data) {
  const e = data.id && estState.errors.find((x) => x.id === data.id);
  if (e) Object.assign(e, data);
  else estState.errors.push({ ...data, id: makeId(), createdAt: today(), stage: 0, due: addDaysIso(today(), EST_REVIEW_DAYS[0]), history: [] });
  estCommit();
}
function estDeleteError(id) {
  estState.errors = estState.errors.filter((x) => x.id !== id);
  estCommit();
}
// Acertou: avança (1 → 7 → 30 → dominado). Errou: recomeça em 1 dia.
function estAnswerError(id, ok) {
  const e = estState.errors.find((x) => x.id === id);
  if (!e) return;
  e.history.push({ id: makeId(), date: today(), ok });
  e.stage = ok ? Math.min(EST_REVIEW_DAYS.length, e.stage + 1) : 0;
  e.due = e.stage >= EST_REVIEW_DAYS.length ? "" : addDaysIso(today(), EST_REVIEW_DAYS[e.stage]);
  estCommit();
}
const estErrorMastered = (e) => e.stage >= EST_REVIEW_DAYS.length;
function estDueErrors(iso) {
  const now = iso || today();
  return estState.errors.filter((e) => !estErrorMastered(e) && e.due && e.due <= now).sort((a, b) => a.due.localeCompare(b.due));
}
function estErrorStats(iso) {
  const now = iso || today();
  const by = new Map();
  estState.errors.forEach((e) => by.set(e.disciplineId, (by.get(e.disciplineId) || 0) + 1));
  return {
    total: estState.errors.length,
    pending: estState.errors.filter((e) => !estErrorMastered(e)).length,
    reviewed: estState.errors.filter((e) => e.history.length).length,
    mastered: estState.errors.filter(estErrorMastered).length,
    late: estState.errors.filter((e) => !estErrorMastered(e) && e.due && e.due < now).length,
    byDiscipline: [...by.entries()].sort((a, b) => b[1] - a[1])
  };
}

// Revisões (assuntos + erros), para o Hoje, os resumos e o calendário.
function estReviewDates() {
  const dates = [];
  estState.subjects.forEach((p) => {
    const open = p.reviews.filter((r) => !r.done).map((r) => r.due).sort();
    if (open.length) dates.push(...open);
  });
  estState.errors.forEach((e) => { if (!estErrorMastered(e) && e.due) dates.push(e.due); });
  return dates;
}
const estReviewsDueOn = (iso) => estReviewDates().filter((d) => d === iso).length;
const estReviewsLateOn = (iso) => estReviewDates().filter((d) => d < iso).length;
function estReviewsDoneOn(iso) {
  let n = 0;
  estState.subjects.forEach((p) => p.reviews.forEach((r) => { if (r.done === iso) n++; }));
  estState.errors.forEach((e) => e.history.forEach((h) => { if (h.date === iso) n++; }));
  return n;
}

// ---- Materiais ----
function estMaterialsOf(subjectId) {
  return estState.materials.filter((m) => m.subjectId === subjectId && !m.archived);
}
function estSaveMaterial(data) {
  const m = data.id && estState.materials.find((x) => x.id === data.id);
  if (m) Object.assign(m, data);
  else estState.materials.push({ id: makeId(), createdAt: today(), archived: false, ...data });
  estCommit();
}

// ---- Busca ----
function estSearch(query) {
  const words = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return EDITAL_SUBJECTS.filter((s) => {
    const hay = normalizeSearchText([s.name, EDITAL_DISCIPLINE_BY_ID.get(s.disciplineId).name, ...s.subs.map((x) => x.text)].join(" "));
    return words.every((w) => hay.includes(w));
  });
}

// ---- Migração da Biblioteca anterior (uma vez só) ----
// Copia registros, materiais e andamento do doc 10. Não escreve nem apaga nada
// lá. Os ids saem dos ids antigos, então rodar em dois aparelhos não duplica.
function estCopyFromLibrary(old) {
  const o = old || {};
  const list = (v) => (Array.isArray(v) ? v : []);
  const have = { sessions: new Set(estState.sessions.map((x) => x.id)), materials: new Set(estState.materials.map((x) => x.id)) };
  const topics = new Map(list(o.topics).map((t) => [t.id, t]));
  list(o.logs).forEach((l) => {
    const id = "m-" + l.id;
    if (have.sessions.has(id)) return;
    have.sessions.add(id);
    const topic = topics.get(l.topicId);
    estState.sessions.push({ id, date: l.date, subjectId: EDITAL_FROM_OLD_TOPIC[l.topicId] || "", free: (topic && topic.name) || l.freeText || "", kind: "novo",
      minutes: l.minutes, questions: l.questions, correct: l.correct, note: l.note, createdAt: l.createdAt });
  });
  list(o.topics).forEach((t) => {
    const subjectId = EDITAL_FROM_OLD_TOPIC[t.id] || "";
    // Um tópico antigo é só parte do assunto do edital: entra como "em andamento".
    if (subjectId && t.status && t.status !== "nao_iniciado") estStartSubject(subjectId);
    list(t.sources).forEach((s) => {
      const id = "m-" + s.id;
      if (have.materials.has(id)) return;
      have.materials.add(id);
      estState.materials.push({ id, subjectId, title: s.provisions ? `${s.name} (${s.provisions})` : s.name, url: s.url,
        note: [subjectId ? "" : "Antigo tópico: " + t.name, s.verify ? "A verificar." : "", s.note].filter(Boolean).join(" "), archived: false });
    });
  });
}
let estMigrating = false;
async function estMigrate() {
  if (estState.migrated || estMigrating || !authUser || !fsDb || !estHydrated || isOffline()) return;
  estMigrating = true;
  const uid = authUser.uid;
  try {
    const snap = await window.__fbModular.getDocFromServer(fsDoc(BIB_ROW_ID));
    if (!authUser || authUser.uid !== uid || estState.migrated) return;
    if (snap.exists()) estCopyFromLibrary(snap.data() && snap.data().data);
    // O que ficou só neste aparelho (feito sem internet) também vem.
    try { estCopyFromLibrary(JSON.parse(localStorage.getItem(BIB_STORAGE_KEY) || "null")); } catch {}
    estState.migrated = today();
    estCommit();
  } catch (error) {
    console.warn("Não foi possível copiar a biblioteca anterior agora:", error);
  } finally {
    estMigrating = false;
  }
}
// ==================== Estudos · Telas ====================
// Meu dia · Cronograma · Edital · Caderno de erros · Radar · Biblioteca. Aqui só se monta
// HTML e se tratam cliques; as regras ficam em 16-estudos-logica.js. Os
// formulários usam a janela genérica (appOpenDialog).
const EST_TABS = ["dia", "plano", "edital", "erros", "radar", "bib"];
const estOpen = new Set();          // <details> abertos
let estSearchText = "";
let estErrorFilter = "vencidos";    // vencidos | abertos | todos
let estShowArchived = false;
let estDialogExtra = null;          // botão extra da janela aberta
let estTick = null;

const estEsc = (v) => escapeHtml(String(v == null ? "" : v));
const estBtn = (act, label, attrs = "", cls = "") => `<button type="button" class="es-btn ${cls}" data-es="${act}" ${attrs}>${label}</button>`;
const estDate = (iso) => iso.split("-").reverse().join("/");
const estMin = (n) => formatMinutes(n || 0);
const estCard = (title, side, body, cls = "") => `<section class="es-card ${cls}"><div class="es-head"><h3>${title}</h3>${side ? `<span>${side}</span>` : ""}</div>${body}</section>`;
const estBar = (pct, color) => `<span class="es-bar"><i style="width:${Math.min(100, Math.max(0, pct))}%${color ? ";background:" + color : ""}"></i></span>`;
const estDisc = (id) => EDITAL_DISCIPLINE_BY_ID.get(id);
const estCountdown = (days) => (days === 0 ? "é hoje" : days === 1 ? "amanhã" : days > 0 ? `em ${days} dias` : `há ${-days} dias`);

function estMaterialHtml(m, withActions) {
  return `<li class="es-mat">${m.url ? `<a href="${estEsc(m.url)}" target="_blank" rel="noopener noreferrer">${estEsc(m.title)} ↗</a>` : `<span>${estEsc(m.title)}</span>`}
    ${m.note ? `<small>${estEsc(m.note)}</small>` : ""}
    ${withActions ? `<span class="es-row">${estBtn("mat-edit", "✎ Editar", `data-id="${estEsc(m.id)}"`)}${estBtn("mat-archive", m.archived ? "Restaurar" : "Arquivar", `data-id="${estEsc(m.id)}"`)}</span>` : ""}</li>`;
}

const estTip = (d) => (d.contest.id === "anpd" && EST_DATE_TIPS[d.id] ? `<small class="es-tip">${estEsc(EST_DATE_TIPS[d.id])}</small>` : "");
const estDateItem = (d) => `<li><div><b>${estEsc(d.label)}</b><small>${estEsc(d.contest.name)} · ${estDate(d.date)}</small>${estTip(d)}</div><span class="es-pill">${estCountdown(d.days)}</span></li>`;
function estAlertsHtml(iso) {
  const alerts = estAlerts(iso);
  return alerts.length ? estCard("⚠ Atenção às datas", "inscrição como PPP", `<ul class="es-list">${alerts.map(estDateItem).join("")}</ul>`, "es-alert") : "";
}

// ---------------- Meu dia ----------------
function estGreeting() {
  const h = new Date().getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}
function estSuggestionHtml(item) {
  const s = item.subject;
  const d = estDisc(s.disciplineId);
  const p = estProgress(s.id);
  const next = s.subs.find((x) => !p.doneSubs.includes(x.id));
  const materials = estMaterialsOf(s.id);
  const why = item.kind === "revisao" ? `Revisão vencida em ${estDate(item.due)}` : p.status === "andamento" ? "Em andamento" : "Conteúdo novo · maior peso";
  return `<li class="es-sug ${item.kind}" style="--d:${d.color}">
    <small class="es-tag">${why}</small><b>${estEsc(s.name)}</b><small>${estEsc(d.name)}${s.subs.length ? ` · ${s.subs.filter((x) => p.doneSubs.includes(x.id)).length}/${s.subs.length} subassuntos` : ""}</small>
    ${item.kind === "novo" && next ? `<p class="es-next">Próximo: ${estEsc(next.text)}</p>` : ""}
    ${materials.length ? `<ul class="es-mats">${materials.map((m) => estMaterialHtml(m)).join("")}</ul>` : ""}
    <div class="es-row">${estBtn("focus", "▶ Iniciar foco", `data-id="${s.id}" data-kind="${item.kind}"`, "primary")}
      ${item.kind === "revisao" ? estBtn("subject-reviewed", "Já revisei", `data-id="${s.id}"`) : estBtn("subject-open", "Ver no edital", `data-id="${s.id}"`)}
      ${estBtn("mat-new", "+ Material", `data-subject="${s.id}"`)}</div></li>`;
}
function estDayHtml() {
  const iso = today();
  const s = estState.settings;
  const minutes = estMinutesOn(iso);
  const goal = estDayGoal(iso);
  const streak = estStreak(iso);
  const week = estWeekStats(iso);
  const days = estDaysUntil(estState.examDate, iso);
  const focus = estFocusGet();
  const long = estIsLongDay(iso);
  const split = long ? "Dia de bloco longo" : `${estMin(s.newMinutes)} de conteúdo novo (feito ${estMin(estMinutesOn(iso, "novo"))}) · ${estMin(s.reviewMinutes)} de revisão (feito ${estMin(estMinutesOn(iso, "revisao"))})`;

  let html = `<div class="es-hero"><div><h2>${estGreeting()}!</h2>
      <p>${days >= 0 ? `Prova da ANPD ${estCountdown(days)}` : "A data da prova já passou"} · ${estBeforeStart(iso) ? `seu plano começa em ${estDate(estState.startDate)}` : streak ? `🔥 ${plural(streak, "dia seguido", "dias seguidos")}` : "a sequência começa hoje"}</p></div>
    ${estBtn("settings", "⚙ Metas")}</div>`;

  html += estAlertsHtml(iso);
  if (estBeforeStart(iso)) html += estCard("Hoje é sem meta", minutes ? `${estMin(minutes)} adiantados` : "",
    `<p class="es-muted">Seu plano começa em ${estDate(estState.startDate)}. Aproveite o seu dia! 🎂 Se quiser adiantar mais tarde, os assuntos estão logo abaixo.</p>
     <div class="es-row">${focus ? estBtn("focus-resume", "▶ Voltar ao foco", "", "primary") : ""}${estBtn("session-new", "+ Registrar sem cronômetro")}</div>`);
  else html += estCard("Meta de hoje", `${estMin(minutes)} de ${estMin(goal)}`,
    `${estBar(goal ? (minutes / goal) * 100 : 0)}
     <p class="es-muted">${minutes >= s.minMinutes ? "✓ Mínimo do dia cumprido." : `Mínimo do dia: ${estMin(s.minMinutes)}. O que ficar para trás não acumula.`}<br>${split}</p>
     <div class="es-row">${focus ? estBtn("focus-resume", "▶ Voltar ao foco", "", "primary") : ""}${estBtn("session-new", "+ Registrar sem cronômetro")}</div>`);

  html += planTodayCard(iso);
  // Conteúdo novo vem do cronograma; aqui ficam só as revisões vencidas de assuntos.
  const suggestions = estSuggestions(iso).filter((x) => x.kind === "revisao");
  const errors = estDueErrors(iso);
  if (errors.length) {
    html += estCard("Erros para revisar", plural(errors.length, "vencido", "vencidos"),
      `<ul class="es-list">${errors.slice(0, 5).map((e) => `<li><div><b>${estEsc(e.statement || e.rule)}</b><small>${estEsc(estDisc(e.disciplineId).name)} · ${estDate(e.due)}</small></div>${estBtn("error-review", "Revisar", `data-id="${estEsc(e.id)}"`, "primary")}</li>`).join("")}</ul>
       ${errors.length > 5 ? `<div class="es-row">${estBtn("tab", "Ver todos no caderno", `data-tab="erros"`)}</div>` : ""}`);
  }
  if (suggestions.length) html += estCard("Assuntos para revisar", plural(suggestions.length, "assunto", "assuntos"), `<ul class="es-sugs">${suggestions.map(estSuggestionHtml).join("")}</ul>`);

  const diff = week.minutes - week.lastMinutes;
  const stat = (label, value, hint) => `<div class="es-stat"><small>${label}</small><b>${value}</b><small>${hint}</small></div>`;
  html += `<div class="es-stats">
    ${stat("Horas na semana", estMin(week.minutes), `meta ${s.weekHours}h · ${diff >= 0 ? "+" : "−"}${estMin(Math.abs(diff))} vs. anterior`)}
    ${stat("Média por dia", estMin(week.average), "nesta semana")}
    ${stat("Questões resolvidas", week.questions, "nesta semana")}
    ${stat("% de acerto", week.pct === null ? "—" : week.pct + "%", "nesta semana")}</div>`;

  const sessions = estState.sessions.slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 30);
  html += `<details class="es-card" data-es-open="hist"${estOpen.has("hist") ? " open" : ""}><summary><b>Histórico</b></summary>
    ${sessions.length ? `<ul class="es-list">${sessions.map((x) => {
      const subject = EDITAL_SUBJECT_BY_ID.get(x.subjectId);
      return `<li><div><b>${estEsc(subject ? subject.name : x.free || "Estudo avulso")}</b><small>${estDate(x.date)} · ${x.kind === "revisao" ? "revisão" : "conteúdo"} · ${estMin(x.minutes)}${x.questions ? ` · ${x.correct}/${x.questions} questões` : ""}${x.note ? " · " + estEsc(x.note) : ""}</small></div>${estBtn("session-del", "Excluir", `data-id="${estEsc(x.id)}"`)}</li>`;
    }).join("")}</ul>` : `<p class="es-muted">Nenhum estudo registrado ainda.</p>`}</details>`;
  return html;
}

// ---------------- Edital ----------------
function estDonut(stats) {
  const parts = [["revisado", "#6d3a8c"], ["estudado", "#b0447a"], ["andamento", "#e59ac0"], ["nao", "#eadcf0"]];
  let offset = 25;
  const rings = parts.map(([key, color]) => {
    const pct = (stats.count[key] / stats.total) * 100;
    const ring = pct ? `<circle cx="21" cy="21" r="15.9155" fill="none" stroke="${color}" stroke-width="7" stroke-dasharray="${pct} ${100 - pct}" stroke-dashoffset="${offset}"/>` : "";
    offset -= pct;
    return ring;
  }).join("");
  return `<div class="es-donut"><svg viewBox="0 0 42 42" role="img" aria-label="Situação do edital">${rings}<text x="21" y="23.5" text-anchor="middle">${stats.pct}%</text></svg>
    <ul>${parts.slice().reverse().map(([key, color]) => `<li><i style="background:${color}"></i>${EST_STATUS[key]} <b>${stats.count[key]}</b></li>`).join("")}</ul></div>`;
}
function estSubjectHtml(s) {
  const p = estProgress(s.id);
  const open = estOpen.has("s:" + s.id);
  const due = p.reviews.some((r) => !r.done && r.due <= today());
  const next = p.reviews.filter((r) => !r.done).map((r) => r.due).sort()[0];
  const materials = estMaterialsOf(s.id);
  return `<details class="es-subject ${p.status}" id="es-s-${s.id}" data-es-open="s:${s.id}"${open ? " open" : ""}>
    <summary><span>${s.number}. ${estEsc(s.name)}</span><small class="es-pill ${p.status}">${EST_STATUS[p.status]}${due ? " · revisar" : ""}</small></summary>
    <div class="es-subject-body">
      <label class="es-field">Status<select data-es-status="${s.id}">${Object.entries(EST_STATUS).map(([k, v]) => `<option value="${k}"${k === p.status ? " selected" : ""}>${v}</option>`).join("")}</select></label>
      ${next ? `<p class="es-muted">Próxima revisão: ${estDate(next)}</p>` : ""}
      ${s.subs.length ? `<ul class="es-subs">${s.subs.map((x) => `<li><label><input type="checkbox" data-es-sub="${s.id}" value="${x.id}"${p.doneSubs.includes(x.id) ? " checked" : ""}/> <span>${estEsc(x.text)}</span></label></li>`).join("")}</ul>` : ""}
      ${materials.length ? `<ul class="es-mats">${materials.map((m) => estMaterialHtml(m, true)).join("")}</ul>` : ""}
      <div class="es-row">${estBtn("focus", "▶ Iniciar foco", `data-id="${s.id}" data-kind="${due ? "revisao" : "novo"}"`, "primary")}${estBtn("mat-new", "+ Material", `data-subject="${s.id}"`)}${estBtn("error-new", "+ Erro", `data-subject="${s.id}"`)}</div>
    </div></details>`;
}
function estDisciplinesHtml() {
  const hits = estSearchText.trim() ? new Set(estSearch(estSearchText).map((s) => s.id)) : null;
  if (hits && !hits.size) return `<p class="es-muted">Nada encontrado para “${estEsc(estSearchText)}”.</p>`;
  return EDITAL_DISCIPLINES.map((d) => {
    const all = EDITAL_SUBJECTS.filter((s) => s.disciplineId === d.id);
    const shown = hits ? all.filter((s) => hits.has(s.id)) : all;
    if (!shown.length) return "";
    const done = all.filter((s) => ["estudado", "revisado"].includes(estProgress(s.id).status)).length;
    return `<details class="es-card es-discipline" data-es-open="d:${d.id}"${hits || estOpen.has("d:" + d.id) ? " open" : ""}>
      <summary><b>${estEsc(d.name)}</b><small>${done}/${all.length} · ${d.block}</small>${estBar((done / all.length) * 100, d.color)}</summary>
      ${shown.map(estSubjectHtml).join("")}</details>`;
  }).join("");
}
function estEditalHtml() {
  const stats = estEditalStats();
  const days = estDaysUntil(estState.examDate);
  const stat = (label, value) => `<div class="es-stat"><small>${label}</small><b>${value}</b></div>`;
  return `<div class="es-hero"><div><h2>Edital ANPD</h2><p>Edital nº 1/2026 · Cargo 2 (Direito) · Cebraspe</p></div>
      <a class="es-btn" href="${EDITAL_LINK}" target="_blank" rel="noopener noreferrer">Página da banca ↗</a></div>
    ${estCard("Situação", `${days >= 0 ? days : 0} dias para a prova`,
      `<label class="es-field">Data da prova<input type="date" data-es-exam value="${estState.examDate}"/></label>
       <div class="es-stats">${stat("Concluído", stats.pct + "%")}${stat("Assuntos", stats.total)}${stat("Estudados", stats.studied)}${stat("Pendentes", stats.pending)}${stat("Revisados", stats.reviewed)}</div>
       ${estDonut(stats)}`)}
    <input type="search" class="es-search" id="estSearch" placeholder="Buscar assunto no edital…" value="${estEsc(estSearchText)}" autocomplete="off" aria-label="Buscar assunto no edital"/>
    <div id="estDisciplines">${estDisciplinesHtml()}</div>`;
}

// ---------------- Caderno de erros ----------------
function estErrorsHtml() {
  const iso = today();
  const stats = estErrorStats(iso);
  const stat = (label, value) => `<div class="es-stat"><small>${label}</small><b>${value}</b></div>`;
  const list = (estErrorFilter === "vencidos" ? estDueErrors(iso)
    : estErrorFilter === "abertos" ? estState.errors.filter((e) => !estErrorMastered(e)) : estState.errors).slice(0, 150);
  const max = Math.max(1, ...stats.byDiscipline.map((x) => x[1]));
  return `<div class="es-hero"><div><h2>Caderno de erros</h2><p>Cada erro volta em 1, 7 e 30 dias.</p></div>${estBtn("error-new", "+ Registrar erro", "", "primary")}</div>
    <div class="es-stats">${stat("Total", stats.total)}${stat("Pendentes", stats.pending)}${stat("Revisados", stats.reviewed)}${stat("Dominados", stats.mastered)}${stat("Atrasados", stats.late)}</div>
    ${stats.byDiscipline.length ? estCard("Onde você mais erra", "", `<ul class="es-bars">${stats.byDiscipline.slice(0, 5).map(([id, n]) => `<li><span>${estEsc(estDisc(id).name)}</span>${estBar((n / max) * 100, estDisc(id).color)}<b>${n}</b></li>`).join("")}</ul>`) : ""}
    <div class="es-row">${[["vencidos", "Vencidos"], ["abertos", "Em aberto"], ["todos", "Todos"]].map(([k, v]) => estBtn("error-filter", v, `data-filter="${k}" aria-pressed="${k === estErrorFilter}"`)).join("")}</div>
    <section class="es-card">${list.length ? `<ul class="es-list">${list.map((e) => {
      const subject = EDITAL_SUBJECT_BY_ID.get(e.subjectId);
      const when = estErrorMastered(e) ? "dominado" : e.due <= iso ? `vencido em ${estDate(e.due)}` : `volta em ${estDate(e.due)}`;
      return `<li><div><b>${estEsc(e.statement || e.rule)}</b><small>${estEsc(estDisc(e.disciplineId).name)}${subject ? " · " + estEsc(subject.name) : ""} · ${when}</small></div>
        <span class="es-row">${!estErrorMastered(e) && e.due <= iso ? estBtn("error-review", "Revisar", `data-id="${estEsc(e.id)}"`, "primary") : ""}${estBtn("error-edit", "Abrir", `data-id="${estEsc(e.id)}"`)}</span></li>`;
    }).join("")}</ul>` : `<p class="es-muted">${estErrorFilter === "vencidos" ? "Nenhum erro para revisar hoje." : "Nenhum erro registrado."}</p>`}</section>`;
}

// ---------------- Radar ----------------
function estRadarHtml() {
  const next = estUpcomingDates().slice(0, 14);
  return `<div class="es-hero"><div><h2>Radar de concursos</h2><p>Atualização manual.</p></div>${estBtn("contest-new", "+ Concurso")}</div>
    ${estCard("Próximas datas", "", next.length ? `<ul class="es-list">${next.map(estDateItem).join("")}</ul>` : `<p class="es-muted">Nenhuma data futura cadastrada.</p>`)}
    ${estState.contests.map((c) => {
      const id = `data-id="${estEsc(c.id)}"`;
      return `<details class="es-card" data-es-open="c:${estEsc(c.id)}"${estOpen.has("c:" + c.id) ? " open" : ""}><summary><b>${estEsc(c.name)}</b><small class="es-pill">${EST_CONTEST_STATUS[c.status]}</small></summary>
        <label class="es-field">Status<select data-es-contest-status="${estEsc(c.id)}">${Object.entries(EST_CONTEST_STATUS).map(([k, v]) => `<option value="${k}"${k === c.status ? " selected" : ""}>${v}</option>`).join("")}</select></label>
        ${c.dates.length ? `<ul class="es-list">${c.dates.slice().sort((a, b) => a.date.localeCompare(b.date)).map((d) => `<li><div><b>${estEsc(d.label)}</b><small>${estDate(d.date)} · ${estCountdown(estDaysUntil(d.date))}</small></div>${estBtn("date-del", "Excluir", `${id} data-date-id="${estEsc(d.id)}"`)}</li>`).join("")}</ul>` : `<p class="es-muted">Sem datas cadastradas.</p>`}
        <label class="es-field">Anotações<textarea rows="3" maxlength="4000" data-es-notes="${estEsc(c.id)}">${estEsc(c.notes)}</textarea></label>
        <div class="es-row">${c.link ? `<a class="es-btn" href="${estEsc(c.link)}" target="_blank" rel="noopener noreferrer">Edital ↗</a>` : ""}${estBtn("date-new", "+ Data", id)}${estBtn("contest-edit", "✎ Editar", id)}</div></details>`;
    }).join("")}`;
}

// ---------------- Biblioteca ----------------
function estLibraryHtml() {
  const active = estState.materials.filter((m) => !m.archived);
  const triage = active.filter((m) => !m.subjectId);
  const archived = estState.materials.filter((m) => m.archived);
  let html = `<div class="es-hero"><div><h2>Biblioteca</h2><p>Todo material fica ligado a um assunto do edital.</p></div>${estBtn("mat-new", "+ Material", "", "primary")}</div>`;
  if (triage.length) {
    html += estCard("Triar", plural(triage.length, "material sem assunto", "materiais sem assunto"),
      `<ul class="es-mats">${triage.map((m) => estMaterialHtml(m, true)).join("")}</ul>`, "es-triage");
  }
  EDITAL_DISCIPLINES.forEach((d) => {
    const mine = active.filter((m) => m.subjectId && EDITAL_SUBJECT_BY_ID.get(m.subjectId).disciplineId === d.id);
    if (!mine.length) return;
    html += `<details class="es-card" data-es-open="b:${d.id}"${estOpen.has("b:" + d.id) ? " open" : ""}><summary><b>${estEsc(d.name)}</b><small>${mine.length}</small></summary>
      ${EDITAL_SUBJECTS.filter((s) => s.disciplineId === d.id).map((s) => {
        const items = mine.filter((m) => m.subjectId === s.id);
        return items.length ? `<h4>${estEsc(s.name)}</h4><ul class="es-mats">${items.map((m) => estMaterialHtml(m, true)).join("")}</ul>` : "";
      }).join("")}</details>`;
  });
  if (!active.length) html += `<p class="es-muted">Nenhum material ainda.</p>`;
  if (archived.length) {
    html += `<div class="es-row">${estBtn("archived", estShowArchived ? "Esconder arquivados" : `Ver arquivados (${archived.length})`)}</div>
      ${estShowArchived ? `<section class="es-card"><ul class="es-mats">${archived.map((m) => estMaterialHtml(m, true)).join("")}</ul></section>` : ""}`;
  }
  return html;
}

// ---------------- Desenho ----------------
function renderEstTab() {
  const el = $("#estPanel");
  if (!el) return;
  const views = { dia: estDayHtml, plano: estPlanHtml, edital: estEditalHtml, erros: estErrorsHtml, radar: estRadarHtml, bib: estLibraryHtml };
  el.innerHTML = (views[studiesTab] || estDayHtml)();
}

// ---------------- Janelas ----------------
function estDialog(title, body, onSubmit, opts) {
  estDialogExtra = (opts && opts.onExtra) || null;
  appOpenDialog(title, body, (form) => (onSubmit(form) === false ? false : "saved"), opts);
}
const estNum = (form, name) => Math.max(0, Math.round(Number(appVal(form, name)) || 0));
const estDeleteExtra = `<button type="button" class="secondary-button es-danger" data-es-extra>Excluir</button>`;
const estNumberField = (label, name, value, hint) => appField(label, `<input name="${name}" type="number" inputmode="numeric" min="0" value="${value}"/>`, hint);
function estSubjectOptions(current, disciplineId, emptyLabel) {
  const groups = EDITAL_DISCIPLINES.filter((d) => !disciplineId || d.id === disciplineId).map((d) =>
    `<optgroup label="${estEsc(d.name)}">${EDITAL_SUBJECTS.filter((s) => s.disciplineId === d.id).map((s) => `<option value="${s.id}"${s.id === current ? " selected" : ""}>${s.number}. ${estEsc(s.name)}</option>`).join("")}</optgroup>`).join("");
  return `<option value="">${emptyLabel}</option>` + groups;
}

function estSettingsDialog() {
  const s = estState.settings;
  const day = (n, label) => `<label class="es-check"><input type="checkbox" name="day${n}"${s.longDays.includes(n) ? " checked" : ""}/> ${label}</label>`;
  estDialog("Metas",
    estNumberField("Mínimo do dia (minutos)", "minMinutes", s.minMinutes) +
    `<div class="an-grid2">${estNumberField("Conteúdo novo (min/dia)", "newMinutes", s.newMinutes)}${estNumberField("Revisão (min/dia)", "reviewMinutes", s.reviewMinutes)}</div>` +
    `<div class="an-grid2">${estNumberField("Meta semanal (horas)", "weekHours", s.weekHours)}${estNumberField("Dia de bloco longo (min)", "longMinutes", s.longMinutes)}</div>` +
    `<fieldset class="es-days"><legend>Dias de bloco longo (até 2)</legend>${["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((l, n) => day(n, l)).join("")}</fieldset>` +
    `<fieldset class="es-days"><legend>Dias sem estudo</legend>${["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((l, n) => `<label class="es-check"><input type="checkbox" name="rest${n}"${s.restDays.includes(n) ? " checked" : ""}/> ${l}</label>`).join("")}</fieldset>` +
    `<details><summary>Peso das disciplinas</summary><small>Quanto maior, antes ela é sugerida.</small>${EDITAL_DISCIPLINES.map((d) => estNumberField(d.name, "w_" + d.id, estDisciplineHours(d.id))).join("")}</details>`,
    (form) => {
      const longDays = [0, 1, 2, 3, 4, 5, 6].filter((n) => form.elements["day" + n].checked);
      if (longDays.length > 2) { showToast("Escolha no máximo 2 dias de bloco longo."); return false; }
      const restDays = [0, 1, 2, 3, 4, 5, 6].filter((n) => form.elements["rest" + n].checked);
      if (restDays.length > 6) { showToast("Deixe pelo menos um dia de estudo."); return false; }
      estState.settings = { minMinutes: estNum(form, "minMinutes"), newMinutes: estNum(form, "newMinutes"), reviewMinutes: estNum(form, "reviewMinutes"),
        weekHours: estNum(form, "weekHours"), longMinutes: estNum(form, "longMinutes"), longDays, restDays };
      EDITAL_DISCIPLINES.forEach((d) => { const w = estNum(form, "w_" + d.id); if (w && w !== d.hours) estState.weights[d.id] = w; else delete estState.weights[d.id]; });
      estCommit();
    });
}

function estSessionDialog() {
  estDialog("Registrar estudo",
    appField("Assunto", `<select name="subjectId">${estSubjectOptions("", "", "— estudo avulso —")}</select>`) +
    appField("Ou descreva", `<input name="free" maxlength="240" placeholder="Ex.: simulado"/>`) +
    appField("Tipo", `<select name="kind">${appOptions([["novo", "Conteúdo novo"], ["revisao", "Revisão"]], "novo")}</select>`) +
    `<div class="an-grid2">${appField("Dia", `<input name="date" type="date" required value="${today()}" max="${today()}"/>`)}${estNumberField("Tempo (min)", "minutes", 30)}</div>` +
    `<div class="an-grid2">${estNumberField("Questões feitas", "questions", 0)}${estNumberField("Acertos", "correct", 0)}</div>`,
    (form) => {
      estRegisterStudy({ subjectId: appVal(form, "subjectId"), free: appVal(form, "free"), kind: appVal(form, "kind"), date: appVal(form, "date"),
        minutes: estNum(form, "minutes"), questions: estNum(form, "questions"), correct: estNum(form, "correct"), reviewed: appVal(form, "kind") === "revisao" });
    });
}

function estErrorDialog(id, subjectId) {
  const e = id ? estState.errors.find((x) => x.id === id) : null;
  const sid = e ? e.subjectId : subjectId || "";
  const disciplineId = e ? e.disciplineId : sid ? EDITAL_SUBJECT_BY_ID.get(sid).disciplineId : "pd";
  const area = (label, name, value, required) => appField(label, `<textarea name="${name}" rows="3" maxlength="2000"${required ? " required" : ""}>${estEsc(value)}</textarea>`);
  estDialog(e ? "Erro registrado" : "Registrar erro",
    appField("Disciplina", `<select name="disciplineId" data-es-disc>${appOptions(EDITAL_DISCIPLINES.map((d) => [d.id, d.name]), disciplineId)}</select>`) +
    appField("Assunto do edital", `<select name="subjectId">${estSubjectOptions(sid, disciplineId, "— sem assunto —")}</select>`) +
    area("Enunciado ou resumo da questão", "statement", e ? e.statement : "", true) +
    area("O que errei", "mistake", e ? e.mistake : "") +
    area("A regra certa", "rule", e ? e.rule : "", true),
    (form) => {
      const statement = appVal(form, "statement").trim(), rule = appVal(form, "rule").trim();
      if (!statement || !rule) return false;
      estSaveError({ id: e ? e.id : undefined, disciplineId: appVal(form, "disciplineId"), subjectId: appVal(form, "subjectId"), statement, mistake: appVal(form, "mistake").trim(), rule });
      if (!e) showToast("Erro registrado. Ele volta amanhã.");
    },
    e ? { extra: estDeleteExtra, onExtra: () => { if (!confirm("Excluir este erro do caderno?")) return; appCloseDialog(); estDeleteError(e.id); } } : {});
}
function estErrorReviewDialog(id) {
  const e = estState.errors.find((x) => x.id === id);
  if (!e) return;
  estDialog("Revisar erro",
    `<p class="es-quote">${estEsc(e.statement)}</p><details class="es-answer"><summary>Ver a regra certa</summary>
      <p><b>Regra:</b> ${estEsc(e.rule)}</p>${e.mistake ? `<p><b>O que errei:</b> ${estEsc(e.mistake)}</p>` : ""}</details>`,
    () => { estAnswerError(e.id, true); showToast(estErrorMastered(estState.errors.find((x) => x.id === id)) ? "Erro dominado!" : "Boa! Volta mais tarde."); },
    { submit: "Acertei", extra: `<button type="button" class="secondary-button es-danger" data-es-extra>Errei de novo</button>`,
      onExtra: () => { appCloseDialog(); estAnswerError(e.id, false); showToast("Ciclo reiniciado: volta amanhã."); } });
}

function estMaterialDialog(id, subjectId) {
  const m = id ? estState.materials.find((x) => x.id === id) : null;
  estDialog(m ? "Editar material" : "Novo material",
    appField("Título", `<input name="title" required maxlength="300" value="${estEsc(m ? m.title : "")}"/>`) +
    appField("Link", `<input name="url" type="url" maxlength="600" placeholder="https://…" value="${estEsc(m ? m.url : "")}"/>`) +
    appField("Assunto do edital", `<select name="subjectId">${estSubjectOptions(m ? m.subjectId : subjectId || "", "", "— Triar depois —")}</select>`) +
    appField("Observação", `<textarea name="note" rows="2" maxlength="600">${estEsc(m ? m.note : "")}</textarea>`),
    (form) => {
      const title = appVal(form, "title").trim();
      if (!title) return false;
      estSaveMaterial({ id: m ? m.id : undefined, title, url: appVal(form, "url").trim(), subjectId: appVal(form, "subjectId"), note: appVal(form, "note").trim() });
    });
}

function estContestDialog(id) {
  const c = id ? estState.contests.find((x) => x.id === id) : null;
  estDialog(c ? "Editar concurso" : "Novo concurso",
    appField("Nome", `<input name="name" required maxlength="160" value="${estEsc(c ? c.name : "")}"/>`) +
    appField("Status", `<select name="status">${appOptions(Object.entries(EST_CONTEST_STATUS), c ? c.status : "previsto")}</select>`) +
    appField("Link do edital", `<input name="link" type="url" maxlength="600" placeholder="https://…" value="${estEsc(c ? c.link : "")}"/>`),
    (form) => {
      const name = appVal(form, "name").trim();
      if (!name) return false;
      const data = { name, status: appVal(form, "status"), link: appVal(form, "link").trim() };
      if (c) Object.assign(estState.contests.find((x) => x.id === c.id), data);
      else estState.contests.push({ id: makeId(), dates: [], notes: "", ...data });
      estCommit();
    },
    c ? { extra: estDeleteExtra, onExtra: () => { if (!confirm(`Excluir “${c.name}” do radar?`)) return; appCloseDialog(); estState.contests = estState.contests.filter((x) => x.id !== c.id); estCommit(); } } : {});
}
function estDateDialog(contestId) {
  estDialog("Nova data",
    appField("O que é", `<input name="label" required maxlength="120" placeholder="Ex.: fim das inscrições"/>`) +
    appField("Data", `<input name="date" type="date" required/>`),
    (form) => {
      const c = estState.contests.find((x) => x.id === contestId);
      const label = appVal(form, "label").trim(), date = appVal(form, "date");
      if (!c || !label || !date) return false;
      c.dates.push({ id: makeId(), label, date });
      estCommit();
    });
}

// ---------------- Modo foco ----------------
function estClock(seconds) {
  const h = Math.floor(seconds / 3600);
  return (h ? h + ":" : "") + String(Math.floor(seconds / 60) % 60).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}
function estCloseFocus() {
  clearInterval(estTick);
  estTick = null;
  $("#estFocus")?.classList.add("hidden");
}
function estOpenFocus() {
  const box = $("#estFocus");
  const f = estFocusGet();
  if (!box || !f) return estCloseFocus();
  const subject = EDITAL_SUBJECT_BY_ID.get(f.subjectId);
  box.innerHTML = `<div class="es-focus-box">
    <small>${f.kind === "revisao" ? "Revisão" : "Conteúdo novo"}</small>
    <h2>${estEsc(subject ? subject.name : "Estudo livre")}</h2>
    <b class="es-clock" id="estClock">${estClock(estFocusSeconds(f))}</b>
    ${subject ? `<ul class="es-mats">${estMaterialsOf(subject.id).map((m) => estMaterialHtml(m)).join("")}</ul>` : ""}
    <div class="es-row">${estBtn("focus-pause", f.startedAt ? "⏸ Pausar" : "▶ Continuar")}${estBtn("focus-finish", "✓ Concluir", "", "primary")}</div>
    <div class="es-row">${estBtn("focus-hide", "Minimizar")}${estBtn("focus-discard", "Descartar", "", "es-danger")}</div></div>`;
  box.classList.remove("hidden");
  clearInterval(estTick);
  estTick = setInterval(() => {
    const now = estFocusGet();
    const clock = $("#estClock");
    if (!now || !clock) return estCloseFocus();
    clock.textContent = estClock(estFocusSeconds(now));
  }, 1000);
}
function estFinishFocus() {
  const f = estFocusGet();
  if (!f) return estCloseFocus();
  if (f.startedAt) estFocusPause(); // o tempo para enquanto preenche
  const paused = estFocusGet();
  const subject = EDITAL_SUBJECT_BY_ID.get(f.subjectId);
  const p = subject ? estProgress(subject.id) : null;
  const hasDue = p && p.reviews.some((r) => !r.done && r.due <= today());
  const check = (name, label, checked, value) => `<label class="es-check"><input type="checkbox" name="${name}"${value ? ` value="${value}"` : ""}${checked ? " checked" : ""}/> <span>${label}</span></label>`;
  estCloseFocus();
  estDialog("Concluir estudo",
    estNumberField("Tempo (min)", "minutes", Math.min(1440, Math.round(estFocusSeconds(paused) / 60))) +
    `<div class="an-grid2">${estNumberField("Questões feitas", "questions", 0)}${estNumberField("Acertos", "correct", 0)}</div>` +
    (subject && subject.subs.length ? `<fieldset class="es-days es-col"><legend>Subassuntos vistos</legend>${subject.subs.map((x) => check("sub", estEsc(x.text), p.doneSubs.includes(x.id), x.id)).join("")}</fieldset>` : "") +
    (hasDue ? check("reviewed", "Revisão vencida feita", f.kind === "revisao") : "") +
    (subject && p.status !== "estudado" && p.status !== "revisado" ? check("studied", "Terminei este assunto (marcar como estudado)", false) : "") +
    appField("Anotações", `<textarea name="note" rows="2" maxlength="2000"></textarea>`),
    (form) => {
      const checked = (name) => Boolean(form.querySelector(`[name="${name}"]`)?.checked);
      const subs = subject && subject.subs.length ? [...form.querySelectorAll('[name="sub"]:checked')].map((x) => x.value) : null;
      const studied = checked("studied") || Boolean(subs && subs.length === subject.subs.length);
      estFocusSet(null);
      estRegisterStudy({ subjectId: f.subjectId, kind: f.kind, date: f.date, minutes: estNum(form, "minutes"), questions: estNum(form, "questions"), correct: estNum(form, "correct"),
        note: appVal(form, "note"), subs, reviewed: checked("reviewed"), studied });
      showToast("Estudo registrado.");
    }, { submit: "Salvar" });
}

// ---------------- Cliques ----------------
function estGoSubject(id) {
  const s = EDITAL_SUBJECT_BY_ID.get(id);
  if (!s) return;
  estSearchText = "";
  estOpen.add("d:" + s.disciplineId);
  estOpen.add("s:" + id);
  setStudiesTab("edital");
  setTimeout(() => document.getElementById("es-s-" + id)?.scrollIntoView({ block: "center", behavior: "smooth" }), 30);
}
function onEstClick(event) {
  const btn = event.target.closest("[data-es]");
  if (!btn) return;
  const d = btn.dataset;
  switch (d.es) {
    case "tab": return setStudiesTab(d.tab);
    case "settings": return estSettingsDialog();
    case "session-new": return estSessionDialog();
    case "session-del": if (confirm("Excluir este registro? O tempo sai das contas.")) estDeleteSession(d.id); return;
    case "focus":
      if (estFocusGet()) { showToast("Já há um foco em andamento. Conclua ou descarte antes."); return estOpenFocus(); }
      estFocusStart(d.id, d.kind);
      return estOpenFocus();
    case "focus-resume": return estOpenFocus();
    case "focus-pause": estFocusPause(); return estOpenFocus();
    case "focus-finish": return estFinishFocus();
    case "focus-hide": estCloseFocus(); return renderStudies();
    case "focus-discard": if (confirm("Descartar este tempo?")) { estFocusSet(null); estCloseFocus(); renderStudies(); } return;
    case "subject-open": return estGoSubject(d.id);
    case "subject-reviewed": if (estReviewSubjectQuiet(d.id)) { estCommit(); showToast("Revisão marcada."); } return;
    case "error-new": return estErrorDialog(null, d.subject);
    case "error-edit": return estErrorDialog(d.id);
    case "error-review": return estErrorReviewDialog(d.id);
    case "error-filter": estErrorFilter = d.filter; return renderStudies();
    case "mat-new": return estMaterialDialog(null, d.subject);
    case "mat-edit": return estMaterialDialog(d.id);
    case "mat-archive": {
      const m = estState.materials.find((x) => x.id === d.id);
      if (m) { m.archived = !m.archived; estCommit(); }
      return;
    }
    case "archived": estShowArchived = !estShowArchived; return renderStudies();
    case "contest-new": return estContestDialog(null);
    case "contest-edit": return estContestDialog(d.id);
    case "date-new": return estDateDialog(d.id);
    case "date-del": {
      const c = estState.contests.find((x) => x.id === d.id);
      if (c && confirm("Excluir esta data?")) { c.dates = c.dates.filter((x) => x.id !== d.dateId); estCommit(); }
      return;
    }
  }
}

function initEstScreen() {
  const panel = $("#estPanel");
  if (!panel) return;
  panel.addEventListener("click", onEstClick);
  $("#estFocus")?.addEventListener("click", onEstClick);
  panel.addEventListener("toggle", (e) => {
    const key = e.target.dataset && e.target.dataset.esOpen;
    if (!key || (estSearchText && key.startsWith("d:"))) return;
    if (e.target.open) { estOpen.add(key); estOpen.delete("!" + key); } else { estOpen.delete(key); estOpen.add("!" + key); }
  }, true);
  panel.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.esStatus) estSetStatus(t.dataset.esStatus, t.value);
    else if (t.dataset.esSub) estToggleSub(t.dataset.esSub, t.value, t.checked);
    else if (t.dataset.esPlan) planToggle(t.dataset.esPlan, t.checked);
    else if (t.hasAttribute("data-es-plan-start")) {
      if (!t.value || t.value >= estState.examDate) return;
      estState.plan.start = t.value;
      estCommit();
    } else if (t.hasAttribute("data-es-exam")) {
      if (!t.value) return;
      estState.examDate = t.value;
      const c = estState.contests.find((x) => x.id === "anpd");
      const d = c && c.dates.find((x) => x.id === "anpd-prova");
      if (d) d.date = t.value;
      estCommit();
    } else if (t.dataset.esContestStatus || t.dataset.esNotes) {
      const c = estState.contests.find((x) => x.id === (t.dataset.esContestStatus || t.dataset.esNotes));
      if (!c) return;
      if (t.dataset.esNotes) { c.notes = t.value; saveEst(); } // sem redesenhar: não rouba o clique seguinte
      else { c.status = t.value; estCommit(); }
    }
  });
  panel.addEventListener("input", (e) => {
    if (e.target.id !== "estSearch") return;
    estSearchText = e.target.value;
    $("#estDisciplines").innerHTML = estDisciplinesHtml();
  });
  const dialog = $("#anpdDialog");
  dialog?.addEventListener("click", (e) => { if (e.target.closest("[data-es-extra]") && estDialogExtra) estDialogExtra(); });
  dialog?.addEventListener("change", (e) => {
    if (e.target.matches("[data-es-disc]")) e.target.form.elements.subjectId.innerHTML = estSubjectOptions("", e.target.value, "— sem assunto —");
  });
}
initEstScreen();

// ---------------- Na tela Hoje ----------------
// Resumo curto: meta, o que vence e os assuntos sugeridos.
function estTodayPanelHtml(iso) {
  const minutes = estMinutesOn(iso);
  const errors = estDueErrors(iso).length;
  const day = planBuild(iso).days.find((d) => d.date === iso);
  const suggestions = estSuggestions(iso).filter((x) => x.kind === "revisao").map((x) => ["Revisão", x.subject.name])
    .concat((day ? day.items : []).map((x) => [x.course ? x.course.name : "Discursiva", (planDone(x.id) ? "✓ " : "") + x.label]));
  const alerts = estAlerts(iso).map((d) => `<p class="es-muted">⚠ ${estEsc(d.label)}: ${estCountdown(d.days)}</p>`).join("");
  if (estBeforeStart(iso)) return `${alerts}<p class="es-muted">Seu plano começa em ${estDate(estState.startDate)}. Feliz aniversário! 🎂 Se quiser adiantar:</p>
    <ul class="es-today">${suggestions.map(([tag, text]) => `<li><small>${estEsc(tag)}</small> ${estEsc(text)}</li>`).join("")}</ul>`;
  return `${alerts}<p class="es-muted">${estMin(minutes)} de ${estMin(estDayGoal(iso))} hoje${errors ? ` · ${plural(errors, "erro para revisar", "erros para revisar")}` : ""}</p>${estBar((minutes / Math.max(1, estDayGoal(iso))) * 100)}
    <ul class="es-today">${suggestions.map(([tag, text]) => `<li><small>${estEsc(tag)}</small> ${estEsc(text)}</li>`).join("")}</ul>`;
}
// ---- Finanças · Agora (dez/2026) ----
// A aba que abre primeiro. Mostra o mês financeiro inteiro, sem separar por
// entrada (pedido da Raquel em 28/12/2026): tudo o que entrou no mês, tudo o
// que saiu, quanto ainda dá para gastar até o fim do mês, as contas do mês
// para marcar como pagas e os gastos recentes. A divisão por entrada continua
// só na aba Planejar.
//
// Período: nas duas entradas, do começo do mês financeiro (1ª entrada) até a
// véspera do começo do seguinte; o primeiro mês (o "começar em") começa no
// dia 1. Nas outras contas, o mês do calendário.

function financeCurrentMonth() {
  ensureCurrentMonth();
  const key = financeMonthKeyNow();
  return financeState.months.find((m) => m.key === key) || financeActiveMonth();
}
function financePreviousMonthOf(m) {
  const key = previousMonthKeyOf(m.key);
  return financeState.months.find((x) => x.key === key) || null;
}
function financeNowBounds(key) {
  const [y, mo] = key.split("-").map(Number);
  const first = new Date(y, mo - 1, 1);
  if (!financeSplitOn()) return { start: first, end: new Date(y, mo, 0) };
  const cycleStart = financeMonthStart(key);
  const next = financeMonthStart(nextMonthKeyOf(key));
  return {
    start: key === financeStartKey() && cycleStart > first ? first : cycleStart,
    end: new Date(next.getFullYear(), next.getMonth(), next.getDate() - 1)
  };
}

// ---- Tela ----
function ensureFinanceNowLayout() {
  const box = $("#finNow");
  if (!box) return null;
  if (box.dataset.ready) return box;
  box.dataset.ready = "1";
  box.innerHTML = `
    <div class="fin-now-alerts" data-now="alerts"></div>
    <article class="fin-now-card" data-now="main"></article>
    <div data-now="quick"></div>
    <article class="fin-now-list" data-now="bills"></article>
    <article class="fin-now-list" data-now="recent"></article>
    <p class="fin-now-next" data-now="next"></p>`;
  box.addEventListener("click", onFinanceNowClick);
  box.addEventListener("submit", onFinanceNowSubmit);
  return box;
}
function financeNowPeriod(m, now = new Date()) {
  const { start, end } = financeNowBounds(m.key);
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const notStarted = day < start;
  // Parcelas de dívidas que ainda vão sair este mês (as que não estão nas
  // contas do mês nem foram pagas).
  const debts = m.key === financeMonthKeyNow()
    ? (financeState.debts || [])
      .filter((d) => !d.closedAt && d.installment > 0 && !debtPaidThisMonth(d) && !debtMatchingFixed(d, m))
      .reduce((n, d) => n + d.installment, 0)
    : 0;
  const income = monthIncome(m);
  const spent = sumEntries(m.fixed) + sumEntries(m.variable) + debts;
  return {
    title: m.label, start, end, notStarted,
    income, spent, remain: income - spent, debts,
    daysLeft: Math.max(1, financeDayDiff(notStarted ? start : day, end) + 1),
    fixed: m.fixed, variable: m.variable
  };
}
function renderFinanceNow() {
  const box = ensureFinanceNowLayout();
  if (!box) return;
  const m = financeCurrentMonth();
  const P = financeNowPeriod(m);
  const part = (name) => box.querySelector(`[data-now="${name}"]`);
  part("alerts").innerHTML = financeNowAlertsHtml(m, P);
  part("main").innerHTML = financeNowMainHtml(m, P);
  ensureQuickExpense(part("quick"));
  part("bills").innerHTML = financeNowBillsHtml(m, P);
  part("recent").innerHTML = financeNowRecentHtml(P);
  part("recent").classList.toggle("hidden", !P.variable.length);
  part("next").innerHTML = financeNowNextHtml(m);
}
function financeNowMainHtml(m, P) {
  const money = (v) => escapeHtml(formatMoney(v));
  const range = `${financeShortDate(P.start)} a ${financeShortDate(P.end)}`;
  const pill = P.notStarted ? `começa em ${financeShortDate(P.start)}` : P.daysLeft <= 1 ? "último dia" : `faltam ${P.daysLeft} dias`;
  const pct = P.income > 0 ? Math.min(100, Math.max(0, Math.round((P.spent / P.income) * 100))) : 0;
  const perDay = Math.floor((P.remain / P.daysLeft) * 100) / 100;
  const head = `<div class="fin-now-head"><span>${escapeHtml(P.title)} · ${range}</span><span class="fin-now-pill">${escapeHtml(pill)}</span></div>`;
  if (!(P.income > 0)) return `${head}
    <p class="fin-now-label">Contas do mês</p>
    <strong class="fin-now-big">${money(P.spent)}</strong>
    <p class="fin-now-sub">Anote o que entra no mês para ver quanto ainda dá para gastar.</p>`;
  return `${head}
    <p class="fin-now-label">${P.remain < 0 ? "Passou do que tinha" : "Ainda pode gastar"}</p>
    <strong class="fin-now-big ${P.remain < 0 ? "negative" : ""}">${money(Math.abs(P.remain))}</strong>
    ${P.remain > 0 ? `<p class="fin-now-sub">${P.daysLeft === 1 ? `${money(perDay)} hoje` : `≈ ${money(perDay)} por dia até ${financeShortDate(P.end)}`}</p>` : ""}
    <div class="fin-now-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto já saiu do mês"><span style="width:${pct}%"></span></div>
    <div class="fin-now-bar-legend"><span>Saiu ${money(P.spent)}</span><span>Entrou ${money(P.income)}</span></div>
    ${P.debts > 0 ? `<p class="fin-now-sub">Já desconta ${money(P.debts)} de parcelas que ainda vão sair.</p>` : ""}`;
}
function financeNowAlertsHtml(m, P) {
  // Nada anotado como entrada no mês: espaços em branco para preencher (sem
  // chutar pelo mês anterior). Nas duas entradas, pagamento e adiantamento.
  if (P.income > 0) return "";
  const fields = financeSplitOn()
    ? [["income", "Pagamento"], ...(financeHasSecond(m.key) ? [["income2", "Adiantamento"]] : [])]
    : [["income", "Quanto entra"]];
  const missing = financePayees("conta").filter((p) => p.active !== false && !payeeEntryIn(m, p)).length;
  return `
    <form class="fin-now-alert income" data-now-income="1">
      <b>Quanto entra este mês?</b>
      ${fields.map(([name, label]) => `<label class="fin-now-row"><span>${label}</span><input name="${name}" inputmode="decimal" placeholder="R$ 0,00" aria-label="${label}" /></label>`).join("")}
      <div class="fin-now-row"><button type="submit" class="primary-button">Confirmar</button></div>
      ${missing ? `<small>${missing} ${missing === 1 ? "conta fixa entra" : "contas fixas entram"} no mês junto.</small>` : ""}
    </form>`;
}
function financeNowBillsHtml(m, P) {
  const rows = P.fixed.map((e) => ({ e, info: fixedDueInfo(e, m), due: e.dueDay ? financeDueDate(m.key, e.dueDay) : null }))
    .sort((a, b) => Number(a.e.paid) - Number(b.e.paid) || (a.due ? a.due.getTime() : Infinity) - (b.due ? b.due.getTime() : Infinity));
  const paid = rows.filter((r) => r.e.paid).length;
  const head = `<header><h3>Contas do mês</h3><small>${rows.length ? `${paid} de ${rows.length} paga${rows.length === 1 ? "" : "s"}` : ""}</small></header>`;
  if (!rows.length) return head + `<p class="fin-now-empty">Nenhuma conta no mês. Cadastre as contas fixas na aba Contas fixas ou monte o mês em Planejar.</p>`;
  return head + `<ul>${rows.map(({ e, info, due }) => {
    const label = fixedDueLabel(info);
    const cls = e.paid ? "paid" : info && info.days < 0 ? "late" : info && info.days <= 2 ? "soon" : "";
    return `<li class="${cls}">
      <button type="button" class="fin-now-check" data-now-paid="${escapeHtml(e.id)}" aria-pressed="${e.paid}" aria-label="${e.paid ? "Desmarcar" : "Marcar como paga"}: ${escapeHtml(e.name || "conta")}">${e.paid ? "✓" : ""}</button>
      <span class="fin-now-name">${escapeHtml(e.name || "Conta sem nome")}<small>${escapeHtml(label || (due && !e.paid ? "vence " + financeShortDate(due) : e.paid ? "paga" : ""))}</small></span>
      <span class="fin-now-value">${escapeHtml(formatMoney(e.value))}</span>
    </li>`;
  }).join("")}</ul>`;
}
function financeNowRecentHtml(P) {
  const list = P.variable.slice(-6).reverse();
  return `<header><h3>Gastos do mês</h3><small>${escapeHtml(formatMoney(sumEntries(P.variable)))}</small></header>
    <ul>${list.map((e) => `<li>
      <span class="fin-now-name">${escapeHtml(e.name || e.category || "Gasto")}<small>${escapeHtml(e.category || "")}</small></span>
      <span class="fin-now-value">${escapeHtml(formatMoney(e.value))}</span>
      <button type="button" class="fin-now-del" data-now-del="${escapeHtml(e.id)}" aria-label="Apagar ${escapeHtml(e.name || "gasto")}">×</button>
    </li>`).join("")}</ul>
    ${P.variable.length > list.length ? `<button type="button" class="fin-now-link" data-now-go="plan">Ver todos em Planejar</button>` : ""}`;
}
function financeNowNextHtml(m) {
  const nextKey = nextMonthKeyOf(m.key);
  return `Próximo mês: <b>${escapeHtml(monthLabelFor(nextKey).split(" ")[0])} a partir de ${financeShortDate(financeNowBounds(nextKey).start)}</b>`;
}

// ---- Ações ----
function onFinanceNowClick(event) {
  const b = event.target.closest("button");
  if (!b || b.type === "submit") return;
  const d = b.dataset;
  const m = financeCurrentMonth();
  if (d.nowPaid) {
    const e = m.fixed.find((x) => x.id === d.nowPaid);
    if (!e) return;
    e.paid = !e.paid;
    saveFinance();
    renderFinance();
    return;
  }
  if (d.nowDel) {
    const e = m.variable.find((x) => x.id === d.nowDel);
    if (!e || !confirm(`Apagar "${e.name || "gasto"}" (${formatMoney(e.value)})?`)) return;
    m.variable = m.variable.filter((x) => x !== e);
    saveFinance();
    renderFinance();
    return;
  }
  if (d.nowGo) {
    financeTab = d.nowGo;
    renderFinance();
    window.scrollTo({ top: 0 });
  }
}
function onFinanceNowSubmit(event) {
  const f = event.target.closest("form");
  if (!f || f.id === "finQuick") return;
  event.preventDefault();
  if (f.dataset.nowIncome) {
    const m = financeCurrentMonth();
    const values = ["income", "income2"].filter((n) => f.elements[n]).map((n) => [n, parseMoney(f.elements[n].value)]).filter(([, v]) => v > 0);
    if (!values.length) { showToast("Informe o valor que entra no mês."); return; }
    values.forEach(([n, v]) => { m[n] = v; });
    const value = values.reduce((sum, [, v]) => sum + v, 0);
    const added = materializePayees(m);
    saveFinance();
    renderFinance();
    showToast(`${formatMoney(value)} anotado.` + (added ? ` ${added} ${added === 1 ? "conta fixa entrou" : "contas fixas entraram"} no mês.` : ""));
  }
}
// ---- Finanças · Contas e prestadores ----
// Aba fixa, fora dos meses: as contas fixas (luz, internet, condomínio…) ficam
// cadastradas uma vez, com valor, vencimento e como pagar, e entram sozinhas em
// cada mês novo (ou num toque no mês aberto). Como viram gastos fixos com
// vencimento, os avisos de "vence amanhã/hoje" já saem pelos lembretes.
// Os prestadores (diarista, eletricista, manicure…) guardam telefone e PIX,
// com atalhos para copiar o PIX, chamar no WhatsApp e lançar um pagamento.
// Também fica aqui o "gasto rápido": valor, descrição e categoria num toque.
// Abas: now (Agora), plan (Planejar), payees (Contas fixas), save (Guardar), history (Histórico).
let financeTab = "now";

function normalizePayees(raw) {
  const str = (v, max) => String(v == null ? "" : v).slice(0, max).trim();
  return (Array.isArray(raw) ? raw : []).map((p) => ({
    id: str(p && p.id, 80) || makeId(),
    kind: p && p.kind === "prestador" ? "prestador" : "conta",
    name: str(p && p.name, 120),
    service: str(p && p.service, 120),
    value: Math.max(0, Math.round((Number(p && p.value) || 0) * 100) / 100),
    dueDay: normalizeDueDay(p && p.dueDay),
    category: FINANCE_CATEGORIES.includes(p && p.category) ? p.category : "",
    pay: str(p && p.pay, 200),
    pix: str(p && p.pix, 200),
    phone: str(p && p.phone, 40),
    notes: str(p && p.notes, 600),
    // Conta pausada não entra nos meses novos.
    active: p && p.active === false ? false : true
  })).filter((p) => p.name);
}
function financePayees(kind) {
  if (!Array.isArray(financeState.payees)) financeState.payees = [];
  return financeState.payees.filter((p) => !kind || p.kind === kind)
    .sort((a, b) => (a.dueDay || 99) - (b.dueDay || 99) || a.name.localeCompare(b.name));
}
// A conta já está no mês? (pelo vínculo ou, para gastos antigos, pelo nome)
function payeeEntryIn(month, payee) {
  return month.fixed.find((e) => e.payeeId === payee.id)
    || month.fixed.find((e) => !e.payeeId && normalizeSearchText(e.name) === normalizeSearchText(payee.name)) || null;
}
function payeeToMonth(month, payee) {
  if (!month || payeeEntryIn(month, payee)) return null;
  const entry = { id: makeId(), name: payee.name, value: payee.value, paid: false, dueDay: payee.dueDay, seriesId: "", entrada: 0, payeeId: payee.id };
  month.fixed.push(entry);
  return entry;
}
// Mês novo: entram as contas ativas que ainda não estão nele.
function materializePayees(month) {
  if (!month) return 0;
  return financePayees("conta").filter((p) => p.active !== false).reduce((n, p) => n + (payeeToMonth(month, p) ? 1 : 0), 0);
}
function payeeWhatsApp(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length <= 11) digits = "55" + digits;
  return "https://wa.me/" + digits;
}
// Gasto rápido: entra nos variáveis do mês indicado (na aba Agora, o mês de
// agora; sem indicar, o mês aberto), na entrada de agora.
function financeQuickExpense({ name, value, category }, month = null) {
  const m = month || financeActiveMonth();
  const amount = Math.round((Number(value) || 0) * 100) / 100;
  if (!m || !(amount > 0)) return null;
  const entry = { id: makeId(), name: String(name || category || "Gasto").trim(), value: amount, paid: true, category: FINANCE_CATEGORIES.includes(category) ? category : "", seriesId: "" };
  if (financeSplitOn()) entry.entrada = financeSplitTotals(m).active === 2 ? 2 : 1;
  m.variable.push(entry);
  saveFinance();
  return entry;
}

// ---- Tela ----
function renderFinanceTabs() {
  const section = $("#financeSection");
  if (!section) return;
  if (!["now", "plan", "payees", "save", "history"].includes(financeTab)) financeTab = "now";
  section.dataset.finTab = financeTab;
  $$("#finTabs [data-fin-tab]").forEach((b) => {
    b.classList.toggle("active", b.dataset.finTab === financeTab);
    b.setAttribute("aria-selected", String(b.dataset.finTab === financeTab));
  });
  if (financeTab === "payees") renderPayees();
}
// O gasto rápido fica na aba Agora e sempre vai para o mês de agora.
function ensureQuickExpense(anchor = $("#finNow [data-now='quick']")) {
  if ($("#finQuick") || !anchor) return;
  anchor.insertAdjacentHTML("afterbegin", `
    <form class="fin-quick" id="finQuick" autocomplete="off">
      <span class="fin-label">Gasto rápido</span>
      <input name="value" inputmode="decimal" placeholder="R$ 0,00" aria-label="Valor" required />
      <input name="name" maxlength="80" placeholder="O que foi? (opcional)" aria-label="Descrição" />
      <div class="fin-quick-cats" role="radiogroup" aria-label="Categoria">${FINANCE_CATEGORIES.map((c, i) =>
        `<label><input type="radio" name="category" value="${escapeHtml(c)}" ${i === 0 ? "checked" : ""}/><span>${escapeHtml(c)}</span></label>`).join("")}</div>
      <button type="submit" class="primary-button">Lançar</button>
    </form>`);
  $("#finQuick").addEventListener("submit", (event) => {
    event.preventDefault();
    const f = event.target;
    const month = financeCurrentMonth();
    const entry = financeQuickExpense({ name: f.elements.name.value, value: parseMoney(f.elements.value.value), category: f.elements.category.value }, month);
    if (!entry) { showToast("Informe o valor do gasto."); return; }
    f.elements.value.value = "";
    f.elements.name.value = "";
    renderFinance();
    showToast(`${formatMoney(entry.value)} em ${entry.category || "variáveis"} lançado em ${month.label}.`);
  });
}
function payeeCardHtml(p, month) {
  const inMonth = p.kind === "conta" && month ? payeeEntryIn(month, p) : null;
  const wa = payeeWhatsApp(p.phone);
  const meta = p.kind === "conta"
    ? [p.value ? formatMoney(p.value) : "", p.dueDay ? "vence dia " + p.dueDay : "", p.category, p.pay].filter(Boolean)
    : [p.service, p.phone].filter(Boolean);
  return `
    <li class="payee${p.active !== false ? "" : " paused"}" data-payee="${escapeHtml(p.id)}">
      <div class="payee-main">
        <b>${escapeHtml(p.name)}</b>
        ${meta.length ? `<small>${meta.map(escapeHtml).join(" · ")}</small>` : ""}
        ${p.pix ? `<small class="payee-pix">PIX: ${escapeHtml(p.pix)}</small>` : ""}
        ${p.notes ? `<small class="payee-notes">${escapeHtml(p.notes)}</small>` : ""}
      </div>
      <div class="payee-actions">
        ${p.kind === "conta" ? (inMonth
          ? `<span class="payee-in">${inMonth.paid ? "✓ paga" : "no mês"}</span>`
          : `<button type="button" class="rt-mini" data-payee-add="${escapeHtml(p.id)}">+ No mês</button>`) : ""}
        ${p.kind === "prestador" ? `<button type="button" class="rt-mini" data-payee-pay="${escapeHtml(p.id)}">Paguei</button>` : ""}
        ${p.pix ? `<button type="button" class="rt-mini" data-payee-pix="${escapeHtml(p.id)}">Copiar PIX</button>` : ""}
        ${wa ? `<a class="rt-mini" href="${escapeHtml(wa)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ""}
        <button type="button" class="rt-mini" data-payee-edit="${escapeHtml(p.id)}" aria-label="Editar ${escapeHtml(p.name)}">✎</button>
      </div>
    </li>`;
}
function renderPayees() {
  const box = $("#finPayees");
  if (!box) return;
  const month = financeActiveMonth();
  const contas = financePayees("conta");
  const prest = financePayees("prestador");
  const missing = month ? contas.filter((p) => p.active !== false && !payeeEntryIn(month, p)) : [];
  box.innerHTML = `
    <article class="payee-card">
      <header class="sheet-head"><h3>Contas fixas</h3>
        <div class="payee-head-actions">
          ${missing.length ? `<button type="button" class="add-row-btn" data-payee-addall>Pôr ${missing.length} em ${escapeHtml(month.label)}</button>` : ""}
          <button type="button" class="add-row-btn" data-payee-new="conta">+ Conta</button>
        </div></header>
      <p class="budget-hint">Cadastre uma vez: cada mês novo já começa com elas, e os avisos de vencimento saem sozinhos.</p>
      ${contas.length ? `<ul class="payee-list">${contas.map((p) => payeeCardHtml(p, month)).join("")}</ul>` : `<p class="archive-empty">Nenhuma conta cadastrada.</p>`}
    </article>
    <article class="payee-card">
      <header class="sheet-head"><h3>Prestadores de serviço</h3><button type="button" class="add-row-btn" data-payee-new="prestador">+ Prestador</button></header>
      ${prest.length ? `<ul class="payee-list">${prest.map((p) => payeeCardHtml(p, month)).join("")}</ul>` : `<p class="archive-empty">Nenhum prestador cadastrado.</p>`}
    </article>`;
}
function openPayeeDialog(payee, kind) {
  const p = payee || { kind, name: "", service: "", value: 0, dueDay: 0, category: "", pay: "", pix: "", phone: "", notes: "", active: true };
  const isConta = p.kind === "conta";
  const body = `
    ${appField("Nome", `<input name="name" maxlength="120" required value="${escapeHtml(p.name)}" placeholder="${isConta ? "Ex.: Conta de luz" : "Ex.: Maria (diarista)"}">`)}
    ${isConta ? `
      <div class="an-grid2">
        ${appField("Valor (R$)", `<input name="value" inputmode="decimal" value="${p.value ? escapeHtml(moneyInputDisplay(p.value)) : ""}" placeholder="0,00">`, "Se muda todo mês, ponha uma média")}
        ${appField("Vence dia", `<input name="dueDay" type="number" min="1" max="31" value="${p.dueDay || ""}">`)}
      </div>
      ${appField("Categoria", `<select name="category"><option value="">—</option>${appOptions(FINANCE_CATEGORIES.map((c) => [c, c]), p.category)}</select>`)}
      ${appField("Como pagar", `<input name="pay" maxlength="200" value="${escapeHtml(p.pay)}" placeholder="Débito automático, boleto no app do banco…">`)}`
    : appField("Serviço", `<input name="service" maxlength="120" value="${escapeHtml(p.service)}" placeholder="Ex.: faxina às quintas">`)}
    <div class="an-grid2">
      ${appField("Chave PIX", `<input name="pix" maxlength="200" value="${escapeHtml(p.pix)}">`)}
      ${appField("Telefone / WhatsApp", `<input name="phone" maxlength="40" inputmode="tel" value="${escapeHtml(p.phone)}">`)}
    </div>
    ${appField("Anotações", `<textarea name="notes" rows="2" maxlength="600">${escapeHtml(p.notes)}</textarea>`)}
    ${isConta ? `<label class="bib-check"><input type="checkbox" name="active" ${p.active !== false ? "checked" : ""}/> Entra sozinha nos meses novos</label>` : ""}`;
  const extra = payee ? `<button type="button" class="delete-button" data-payee-delete="${escapeHtml(payee.id)}">Excluir</button>` : "";
  appOpenDialog(payee ? "Editar " + (isConta ? "conta" : "prestador") : isConta ? "Nova conta fixa" : "Novo prestador", body, (form) => {
    const data = {
      kind: p.kind, name: appVal(form, "name"), service: appVal(form, "service"), value: parseMoney(appVal(form, "value")),
      dueDay: Number(appVal(form, "dueDay")) || 0, category: appVal(form, "category"), pay: appVal(form, "pay"),
      pix: appVal(form, "pix"), phone: appVal(form, "phone"), notes: appVal(form, "notes"),
      active: form.elements.active ? form.elements.active.checked : true
    };
    if (!String(data.name).trim()) return false;
    if (!Array.isArray(financeState.payees)) financeState.payees = [];
    const current = payee && financeState.payees.find((x) => x.id === payee.id);
    if (current) Object.assign(current, data);
    else financeState.payees.push({ id: makeId(), ...data });
    financeState.payees = normalizePayees(financeState.payees);
    saveFinance();
    renderFinance();
    return true;
  }, { extra });
}
function openPayeePayDialog(payee) {
  appOpenDialog("Paguei: " + payee.name, `
    ${appField("Valor (R$)", `<input name="value" inputmode="decimal" required placeholder="0,00">`)}
    ${appField("Categoria", `<select name="category">${appOptions(FINANCE_CATEGORIES.map((c) => [c, c]), "Casa")}</select>`)}
    <p class="an-hint">Entra nos gastos variáveis de ${escapeHtml(financeActiveMonth().label)}.</p>`, (form) => {
    const entry = financeQuickExpense({ name: payee.name + (payee.service ? " · " + payee.service : ""), value: parseMoney(appVal(form, "value")), category: appVal(form, "category") });
    if (!entry) { showToast("Informe o valor."); return false; }
    renderFinance();
    showToast(`${formatMoney(entry.value)} lançado para ${payee.name}.`);
    return true;
  }, { submit: "Lançar" });
}
function initPayees() {
  $("#finTabs")?.addEventListener("click", (event) => {
    const b = event.target.closest("[data-fin-tab]");
    if (!b) return;
    financeTab = b.dataset.finTab;
    renderFinance();
  });
  $("#finPayees")?.addEventListener("click", (event) => {
    const b = event.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    const find = (id) => financePayees().find((p) => p.id === id);
    if (d.payeeNew) return openPayeeDialog(null, d.payeeNew);
    if (d.payeeEdit) { const p = find(d.payeeEdit); if (p) openPayeeDialog(p); return; }
    if (d.payeePay) { const p = find(d.payeePay); if (p) openPayeePayDialog(p); return; }
    if (d.payeeAdd) {
      const p = find(d.payeeAdd);
      if (p && payeeToMonth(financeActiveMonth(), p)) { saveFinance(); renderFinance(); showToast(`"${p.name}" entrou em ${financeActiveMonth().label}.`); }
      return;
    }
    if (d.payeeAddall !== undefined) {
      const n = materializePayees(financeActiveMonth());
      if (n) { saveFinance(); renderFinance(); showToast(`${n} ${n === 1 ? "conta entrou" : "contas entraram"} em ${financeActiveMonth().label}.`); }
      return;
    }
    if (d.payeePix) {
      const p = find(d.payeePix);
      if (!p) return;
      const done = () => showToast("PIX copiado: " + p.pix);
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(p.pix).then(done, () => prompt("Copie a chave PIX:", p.pix));
      else prompt("Copie a chave PIX:", p.pix);
    }
  });
  // Excluir fica na janela (genérica) de edição.
  $("#anpdDialog")?.addEventListener("click", (event) => {
    const del = event.target.closest("[data-payee-delete]");
    if (!del) return;
    const p = financePayees().find((x) => x.id === del.dataset.payeeDelete);
    if (!p || !confirm(`Excluir "${p.name}"? Os gastos já lançados nos meses continuam.`)) return;
    financeState.payees = financeState.payees.filter((x) => x.id !== p.id);
    saveFinance();
    appCloseDialog();
    renderFinance();
  });
}
// ---- Finanças · Desafio dos depósitos (tela) ----
// Fica na aba Guardar. Os dados e as contas (normalizeChallenges,
// challengeStats, defaultDepositChallenge) estão em 07-financas-dados.js.
//
// Como funciona:
//  - cada faixa (R$ 10, R$ 20…) vira uma fileira de quadradinhos;
//  - tocar num quadradinho livre registra o depósito com a data de hoje;
//  - tocar num já marcado pergunta antes de desmarcar;
//  - no topo: guardado, quanto falta, depósitos feitos e a barra;
//  - embaixo: histórico, do mais recente para o mais antigo.

function financeChallenges() {
  return Array.isArray(financeState.challenges) ? financeState.challenges : [];
}
function findChallenge(id) {
  return financeChallenges().find((c) => c.id === id) || null;
}
function challengeDateLabel(iso) {
  if (!iso) return "sem data";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}
function challengeMoney(v) {
  // Valores redondos sem centavos ("R$ 10"), o resto como o app mostra.
  return Number.isInteger(v) ? "R$ " + v.toLocaleString("pt-BR") : formatMoney(v);
}

// ---- Desenho ----
function renderFinanceChallenges() {
  const box = document.getElementById("finChallenges");
  if (!box) return;
  if (!box.dataset.ready) {
    box.dataset.ready = "1";
    box.addEventListener("click", onFinanceChallengeClick);
  }
  const list = financeChallenges();
  if (!list.length) {
    const sample = defaultDepositChallenge();
    const count = sample.faixas.reduce((n, f) => n + f.quantidade, 0);
    box.innerHTML = `
      <div class="sheet-head"><h3>Desafio dos depósitos</h3></div>
      <div class="challenge-empty">
        <p>Junte ${escapeHtml(challengeMoney(sample.meta))} com ${count} depósitos livres, sem prazo. Cada quadradinho marcado é um depósito feito.</p>
        <button type="button" class="primary-button" data-challenge-start>Começar o desafio</button>
      </div>`;
    return;
  }
  box.innerHTML = list.map(challengeHtml).join("");
}
function challengeHtml(c) {
  const s = challengeStats(c);
  const id = escapeHtml(c.id);
  const marked = new Map(c.depositos.map((d) => [d.id, d]));
  const rows = c.faixas.map((f) => {
    const done = c.depositos.filter((d) => d.valor === f.valor).length;
    const squares = Array.from({ length: f.quantidade }, (_, i) => {
      const sq = `${f.valor}-${i + 1}`;
      const dep = marked.get(sq);
      const label = `${challengeMoney(f.valor)}, depósito ${i + 1} de ${f.quantidade}` + (dep ? `, feito em ${challengeDateLabel(dep.data)}` : "");
      return `<button type="button" class="challenge-square${dep ? " done" : ""}" data-challenge="${id}" data-square="${escapeHtml(sq)}" aria-pressed="${Boolean(dep)}" aria-label="${escapeHtml(label)}">${dep ? "✓" : escapeHtml(String(f.valor))}</button>`;
    }).join("");
    return `
      <div class="challenge-band">
        <div class="challenge-band-head"><b>${escapeHtml(challengeMoney(f.valor))}</b><small>${done} de ${f.quantidade}</small></div>
        <div class="challenge-squares">${squares}</div>
      </div>`;
  }).join("");
  // Histórico: mais recente primeiro (mesma data: o marcado por último primeiro).
  const history = c.depositos.map((d, i) => ({ d, i }))
    .sort((a, b) => (b.d.data || "").localeCompare(a.d.data || "") || b.i - a.i)
    .map(({ d }) => d);
  const histItem = (d) => `<li><span>${escapeHtml(challengeDateLabel(d.data))}</span><b>${escapeHtml(challengeMoney(d.valor))}</b></li>`;
  return `
    <section class="challenge" data-challenge-id="${id}">
      <div class="sheet-head"><h3>${escapeHtml(c.nome)}</h3><small>meta ${escapeHtml(challengeMoney(c.meta))}</small></div>
      <div class="challenge-top">
        <div class="challenge-stats">
          <div><span>Guardado</span><strong>${escapeHtml(formatMoney(s.guardado))}</strong></div>
          <div><span>Falta</span><strong>${escapeHtml(formatMoney(s.falta))}</strong></div>
          <div><span>Depósitos</span><strong>${s.feitos} de ${s.totalDepositos}</strong></div>
        </div>
        <div class="challenge-bar" role="progressbar" aria-valuenow="${s.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto do desafio já foi guardado"><span style="width:${s.pct}%"></span></div>
        <small class="challenge-pct">${s.falta > 0 ? `${s.pct}% da meta` : "Meta alcançada! 🎉"}</small>
      </div>
      <div class="challenge-bands">${rows}</div>
      <div class="challenge-history">
        <h4>Histórico</h4>
        ${history.length ? `<ul>${history.slice(0, 10).map(histItem).join("")}</ul>
          ${history.length > 10 ? `<details><summary>Ver os outros ${history.length - 10}</summary><ul>${history.slice(10).map(histItem).join("")}</ul></details>` : ""}`
          : `<p class="budget-hint">Nenhum depósito marcado ainda. Toque num quadradinho quando fizer um depósito.</p>`}
      </div>
    </section>`;
}

// ---- Ações ----
// Marca o quadradinho (registra a data de hoje) ou, se já estava marcado,
// desmarca. Devolve o que aconteceu, para a tela e para os testes.
function toggleChallengeSquare(challengeId, squareId, { confirmUnmark = true } = {}) {
  const c = findChallenge(challengeId);
  if (!c) return null;
  const [valorText] = squareId.split("-");
  const faixa = c.faixas.find((f) => String(f.valor) === valorText);
  if (!faixa) return null;
  const existing = c.depositos.find((d) => d.id === squareId);
  if (existing) {
    const ask = `Desmarcar o depósito de ${challengeMoney(existing.valor)} feito em ${challengeDateLabel(existing.data)}?`;
    if (confirmUnmark && !confirm(ask)) return "kept";
    c.depositos = c.depositos.filter((d) => d !== existing);
    saveFinance();
    return "unmarked";
  }
  c.depositos.push({ id: squareId, valor: faixa.valor, data: today() });
  saveFinance();
  return "marked";
}
function startDepositChallenge() {
  if (findChallenge("deposito5000")) return findChallenge("deposito5000");
  const c = normalizeChallenges([defaultDepositChallenge()])[0];
  financeState.challenges = [...financeChallenges(), c];
  saveFinance();
  return c;
}
function onFinanceChallengeClick(event) {
  const b = event.target.closest("button");
  if (!b) return;
  if (b.dataset.challengeStart !== undefined) {
    startDepositChallenge();
    renderFinanceChallenges();
    showToast("Desafio criado. Toque num quadradinho a cada depósito.");
    return;
  }
  if (b.dataset.square) {
    const result = toggleChallengeSquare(b.dataset.challenge, b.dataset.square);
    if (result === "kept" || !result) return;
    renderFinanceChallenges();
    const c = findChallenge(b.dataset.challenge);
    const s = challengeStats(c);
    showToast(result === "marked"
      ? `${challengeMoney(Number(b.dataset.square.split("-")[0]))} guardado. Faltam ${formatMoney(s.falta)}.`
      : "Depósito desmarcado.");
    // Mantém o foco no mesmo quadradinho depois de redesenhar (teclado/leitor de tela).
    Array.from(document.querySelectorAll("#finChallenges [data-square]"))
      .find((x) => x.dataset.challenge === b.dataset.challenge && x.dataset.square === b.dataset.square)?.focus();
  }
}
// ---- Finanças · Investimentos & Metas ----
// Investimentos (reserva de emergência, desafio e os criados) ficam fora dos
// meses, como as dívidas: cada um guarda quanto já tem, a meta, quanto pretende
// guardar por mês, até quando quer chegar lá, o rendimento estimado e o
// histórico de movimentos (aporte, resgate e rendimento). Com isso o Ritmo
// projeta quando a meta é atingida e quanto precisa guardar por mês para
// cumprir o prazo.
//
// Metas são objetivos com valor e prazo opcionais. Podem estar ligadas a um
// investimento (o progresso vem do que ele tem guardado) ou guardar o próprio
// valor. As metas antigas eram só textos; viram metas sem valor nem prazo.
//
// Atenção: normalizeInvestmentItem/normalizeFinanceGoals rodam no carregamento
// (01-base lê as Finanças do aparelho), antes deste arquivo; por isso aqui só há
// declarações de função, sem `const` de topo usado por elas.

function normalizeMonthKey(value) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || "")) ? String(value) : "";
}
function roundMoney(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
function normalizeInvestmentItem(item, fallbackName = "", fallbackId = "") {
  const it = item && typeof item === "object" ? item : {};
  const rate = Number(String(it.rate ?? "").replace(",", "."));
  return {
    id: String(it.id || fallbackId || makeId()),
    name: String(it.name || fallbackName).trim().slice(0, 120),
    enabled: it.enabled !== false,
    target: Math.max(0, roundMoney(it.target)),
    saved: Math.max(0, roundMoney(it.saved)),
    monthly: Math.max(0, roundMoney(it.monthly)),
    deadline: normalizeMonthKey(it.deadline),
    rate: Number.isFinite(rate) ? Math.max(0, Math.min(100, Math.round(rate * 100) / 100)) : 0,
    institution: String(it.institution || ""),
    modality: String(it.modality || ""),
    profitability: String(it.profitability || ""),
    startDate: String(it.startDate || ""),
    liquidity: String(it.liquidity || ""),
    notes: String(it.notes || ""),
    contributions: (Array.isArray(it.contributions) ? it.contributions : []).map((c) => ({
      id: String((c && c.id) || makeId()),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String((c && c.date) || "")) ? String(c.date) : "",
      kind: ["in", "out", "yield"].includes(c && c.kind) ? c.kind : "in",
      value: Math.max(0, roundMoney(c && c.value)),
      launched: Boolean(c && c.launched)
    })).filter((c) => c.date && c.value > 0).slice(-240)
  };
}
// Id estável para as metas antigas (texto puro): os dois aparelhos migram o
// mesmo texto para o mesmo id, e o merge não duplica a meta.
function legacyGoalId(text, index) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return "meta-" + (h >>> 0).toString(36) + "-" + index;
}
function normalizeFinanceGoals(raw) {
  return (Array.isArray(raw) ? raw : []).map((g, i) => {
    if (typeof g === "string") g = { id: legacyGoalId(g, i), title: g };
    if (!g || typeof g !== "object") return null;
    return {
      id: String(g.id || makeId()),
      title: String(g.title || "").trim().slice(0, 160),
      value: Math.max(0, roundMoney(g.value)),
      saved: Math.max(0, roundMoney(g.saved)),
      deadline: normalizeMonthKey(g.deadline),
      investmentId: String(g.investmentId || ""),
      done: Boolean(g.done),
      doneAt: /^\d{4}-\d{2}-\d{2}$/.test(String(g.doneAt || "")) ? String(g.doneAt) : "",
      createdAt: Number(g.createdAt) || 0
    };
  }).filter((g) => g && g.title);
}

// ---- Contas com meses ----
function monthsBetweenKeys(from, to) {
  const [ya, ma] = String(from).split("-").map(Number);
  const [yb, mb] = String(to).split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
}
function addMonthsToKey(key, n) {
  const [y, m] = String(key).split("-").map(Number);
  return monthKeyOf(new Date(y, m - 1 + n, 1));
}
function shortMonthLabel(key) {
  if (!key) return "";
  const names = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const [y, m] = key.split("-").map(Number);
  return names[m - 1] + "/" + y;
}
function monthsText(n) {
  if (n < 12) return n + (n === 1 ? " mês" : " meses");
  const years = Math.floor(n / 12);
  const rest = n % 12;
  return years + (years === 1 ? " ano" : " anos") + (rest ? " e " + rest + (rest === 1 ? " mês" : " meses") : "");
}

// ---- Investimentos: cálculos ----
function allInvestments() {
  const inv = financeState.investments;
  return [inv.emergency, inv.challenge, ...(inv.reserves || [])].filter(Boolean);
}
function activeInvestments() {
  return allInvestments().filter((i) => i.enabled !== false);
}
function findInvestment(id) {
  return allInvestments().find((i) => i.id === id) || null;
}
function investmentLabel(item) {
  if (item.name) return item.name;
  return item.id === "emergency" ? "Reserva de emergência" : item.id === "challenge" ? "Desafio Itaú" : "Investimento";
}
// Aportes líquidos (aportes − resgates) num mês; rendimento não conta, porque
// não saiu da renda.
function investmentNetIn(item, monthKey) {
  return (item.contributions || []).reduce((n, c) => {
    if (financeMonthKeyOfIso(c.date) !== monthKey) return n;
    return c.kind === "in" ? n + c.value : c.kind === "out" ? n - c.value : n;
  }, 0);
}
function investmentDepositedIn(item, monthKey) {
  return (item.contributions || []).some((c) => c.kind === "in" && financeMonthKeyOfIso(c.date) === monthKey);
}
// Projeção de uma meta de investimento a partir de hoje:
//  - quando chega à meta no ritmo atual (aporte mensal + rendimento);
//  - com prazo, quanto precisa guardar por mês e se está no ritmo.
// Se o aporte deste mês ainda não foi feito, ele conta como o primeiro.
function investmentProjection(item, nowKey = financeMonthKeyNow()) {
  const target = Number(item.target) || 0;
  const saved = Number(item.saved) || 0;
  const monthly = Number(item.monthly) || 0;
  const r = item.rate > 0 ? Math.pow(1 + item.rate / 100, 1 / 12) - 1 : 0;
  const depositedNow = investmentDepositedIn(item, nowKey);
  const out = {
    progress: target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0,
    remaining: Math.max(0, roundMoney(target - saved)),
    reached: target > 0 && saved >= target,
    reachKey: "",
    monthsToTarget: null,
    requiredMonthly: null,
    monthsLeft: null,
    status: target > 0 ? "" : "no-target",
    yearlyYield: r > 0 ? roundMoney(saved * item.rate / 100) : 0
  };
  if (!(target > 0)) return out;
  if (out.reached) { out.status = "reached"; return out; }

  if (monthly > 0 || (r > 0 && saved > 0)) {
    let balance = saved;
    let n = 0;
    while (balance < target - 0.004 && n < 600) { n++; balance = balance * (1 + r) + monthly; }
    if (balance >= target - 0.004) {
      out.monthsToTarget = n;
      out.reachKey = addMonthsToKey(nowKey, depositedNow ? n : n - 1);
    }
  }
  if (item.deadline) {
    const diff = monthsBetweenKeys(nowKey, item.deadline);
    out.monthsLeft = diff;
    if (diff < 0) {
      out.status = "overdue";
    } else {
      const n = Math.max(1, diff + (depositedNow ? 0 : 1));
      const growth = Math.pow(1 + r, n);
      const need = r > 0 ? ((target - saved * growth) * r) / (growth - 1) : (target - saved) / n;
      out.requiredMonthly = Math.max(0, roundMoney(need));
      out.status = monthly + 0.5 >= out.requiredMonthly ? "on-track" : "behind";
    }
  } else {
    out.status = out.reachKey ? "projected" : "no-plan";
  }
  return out;
}
// Média dos gastos dos últimos meses com lançamentos (até 3) — base da
// sugestão de 6 meses para a reserva de emergência.
function averageMonthlySpending() {
  const months = [...financeState.months]
    .sort((a, b) => b.key.localeCompare(a.key))
    .map((m) => sumEntries(m.fixed) + sumEntries(m.variable))
    .filter((v) => v > 0)
    .slice(0, 3);
  return months.length ? months.reduce((a, b) => a + b, 0) / months.length : 0;
}
function investmentsSummary(nowKey = financeMonthKeyNow()) {
  const list = activeInvestments();
  const month = financeState.months.find((m) => m.key === nowKey);
  const income = month ? monthIncome(month) : 0;
  const savedThisMonth = roundMoney(list.reduce((n, i) => n + investmentNetIn(i, nowKey), 0));
  const planned = roundMoney(list.reduce((n, i) => n + (Number(i.monthly) || 0), 0));
  return {
    total: roundMoney(list.reduce((n, i) => n + (Number(i.saved) || 0), 0)),
    targets: roundMoney(list.reduce((n, i) => n + (Number(i.target) || 0), 0)),
    planned,
    savedThisMonth,
    income,
    savingsRate: income > 0 ? savedThisMonth / income : null,
    pendingThisMonth: list.filter((i) => i.monthly > 0 && !investmentDepositedIn(i, nowKey) && !(i.target > 0 && i.saved >= i.target))
  };
}

// Quanto há em cada banco (os sem banco ficam juntos, por último).
function investmentsByBank() {
  const map = new Map();
  activeInvestments().forEach((i) => {
    const bank = String(i.institution || "").trim();
    const k = bank.toLowerCase();
    const row = map.get(k) || { bank, total: 0 };
    row.total = roundMoney(row.total + (Number(i.saved) || 0));
    map.set(k, row);
  });
  return [...map.values()].filter((b) => b.total > 0).sort((a, b) => (!a.bank) - (!b.bank) || b.total - a.total);
}

// ---- Metas: cálculos ----
function goalStatus(goal, nowKey = financeMonthKeyNow()) {
  const inv = goal.investmentId ? findInvestment(goal.investmentId) : null;
  const current = inv ? Number(inv.saved) || 0 : Number(goal.saved) || 0;
  const target = goal.value || (inv ? Number(inv.target) || 0 : 0);
  const monthsLeft = goal.deadline ? monthsBetweenKeys(nowKey, goal.deadline) : null;
  let horizon = "";
  if (monthsLeft !== null) horizon = monthsLeft <= 12 ? "Curto prazo" : monthsLeft <= 60 ? "Médio prazo" : "Longo prazo";
  const remaining = Math.max(0, roundMoney(target - current));
  return {
    investment: inv,
    current,
    target,
    progress: target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0,
    remaining,
    monthsLeft,
    horizon,
    overdue: !goal.done && monthsLeft !== null && monthsLeft < 0,
    perMonth: !goal.done && target > 0 && remaining > 0 && monthsLeft !== null && monthsLeft >= 0 ? roundMoney(remaining / (monthsLeft + 1)) : null
  };
}

// ---- Investimentos: tela ----
function renderInvestments() {
  const grid = document.getElementById("investGrid");
  if (!grid) return;
  const list = activeInvestments();
  grid.innerHTML = list.map(investmentCardHtml).join("") || `<p class="budget-hint">Nenhum investimento ainda. Use “+ Investimento” para começar.</p>`;
  const hidden = allInvestments().filter((i) => i.enabled === false);
  const hiddenWrap = document.getElementById("investHidden");
  if (hiddenWrap) {
    hiddenWrap.innerHTML = hidden.length
      ? `Ocultos: ${hidden.map((i) => `<button type="button" class="debt-edit" data-inv-restore="${escapeHtml(i.id)}">mostrar ${escapeHtml(investmentLabel(i))}</button>`).join(" · ")}`
      : "";
  }
  renderInvestmentsSummary();
  renderGoals();
}
function investmentCardHtml(item) {
  const id = escapeHtml(item.id);
  const field = (label, key) => `
    <label class="invest-row"><span>${label}</span>
      <input class="invest-num" inputmode="decimal" data-inv-field="${key}" data-inv-id="${id}" value="${escapeHtml(moneyInputDisplay(item[key]))}" placeholder="0,00" />
    </label>`;
  const modality = modalityLabel(item.modality);
  const where = item.institution || modality
    ? `<span class="invest-where">🏦 ${[item.institution, modality].filter(Boolean).map(escapeHtml).join(" · ")}</span>`
    : `<button type="button" class="link-btn invest-where missing" data-inv-edit="${id}">+ Informar banco e tipo</button>`;
  return `
    <article class="invest-card" data-inv-card="${id}">
      <div class="invest-head">
        <div class="invest-title"><strong>${escapeHtml(investmentLabel(item))}</strong>${where}</div>
        <button type="button" class="debt-edit" data-inv-edit="${id}">Detalhes</button>
      </div>
      ${field("Já tenho", "saved")}
      ${field("Quero juntar", "target")}
      ${field("Guardo por mês", "monthly")}
      <div class="invest-dyn" data-inv-dyn="${id}">${investmentDynamicHtml(item)}</div>
      <div class="debt-actions">
        ${item.contributions.length ? `<button type="button" class="debt-edit" data-inv-history="${id}">Histórico (${item.contributions.length})</button>` : "<span></span>"}
        <button type="button" class="add-row-btn" data-inv-contrib="${id}">+ Guardar / tirar</button>
      </div>
    </article>`;
}
// Parte do cartão que muda enquanto se digita (barra, projeção, aviso do mês).
// Fica separada dos campos para não recriar o campo em foco.
function investmentDynamicHtml(item) {
  const p = investmentProjection(item);
  const nowKey = financeMonthKeyNow();
  const lines = [];
  let state = "";
  if (p.status === "reached") {
    state = "reached";
    lines.push(`🎉 Chegou lá${item.saved > item.target ? ` — ${escapeHtml(formatMoney(item.saved - item.target))} acima` : ""}.`);
  } else if (p.status === "no-target") {
    if (item.monthly > 0) lines.push(`Guardando <b>${escapeHtml(formatMoney(item.monthly))}</b> por mês. Diga quanto quer juntar para ver quando chega lá.`);
    else lines.push("Diga quanto quer juntar e quanto guarda por mês para ver quando chega lá.");
  } else {
    lines.push(`Faltam <b>${escapeHtml(formatMoney(p.remaining))}</b>.`);
    if (p.status === "overdue") {
      state = "behind";
      lines.push(`O prazo (${escapeHtml(shortMonthLabel(item.deadline))}) já passou. Você pode mudar a data em Detalhes.`);
    } else if (p.requiredMonthly !== null) {
      const when = p.monthsLeft === 0 ? "ainda este mês" : `até ${escapeHtml(shortMonthLabel(item.deadline))}`;
      if (p.status === "on-track") {
        state = "ok";
        lines.push(`✓ Do jeito que está, você chega ${when}${p.reachKey ? ` (lá por ${escapeHtml(shortMonthLabel(p.reachKey))})` : ""}.`);
      } else {
        state = "behind";
        lines.push(`Para chegar ${when}, guarde <b>${escapeHtml(formatMoney(p.requiredMonthly))}/mês</b>${item.monthly > 0 ? ` (hoje: ${escapeHtml(formatMoney(item.monthly))})` : ""}.`);
        if (p.reachKey) lines.push(`Guardando o que guarda hoje, chega em ${escapeHtml(shortMonthLabel(p.reachKey))}.`);
      }
    } else if (p.reachKey) {
      lines.push(`Guardando o que guarda hoje, chega lá em <b>${escapeHtml(shortMonthLabel(p.reachKey))}</b> (${monthsText(p.monthsToTarget)}).`);
    } else {
      lines.push("Diga quanto guarda por mês para ver quando chega lá.");
    }
  }
  if (p.yearlyYield > 0) lines.push(`Rende cerca de ${escapeHtml(formatMoney(p.yearlyYield / 12))} por mês (${String(item.rate).replace(".", ",")}% ao ano).`);
  if (item.id === "emergency") {
    const avg = averageMonthlySpending();
    const suggestion = Math.round(avg * 6 / 100) * 100;
    if (suggestion > 0 && Math.abs(suggestion - item.target) > suggestion * 0.1) {
      lines.push(`💡 6 meses dos seus gastos ≈ <b>${escapeHtml(formatMoney(suggestion))}</b>. <button type="button" class="link-btn" data-inv-suggest="${escapeHtml(item.id)}" data-value="${suggestion}">Usar esse valor</button>`);
    }
  }
  const net = investmentNetIn(item, nowKey);
  let monthChip = "";
  if (investmentDepositedIn(item, nowKey)) monthChip = `<span class="debt-chip">✓ ${escapeHtml(formatMoney(net))} este mês</span>`;
  else if (item.monthly > 0 && p.status !== "reached") monthChip = `<span class="debt-chip pending">Falta guardar este mês</span>`;
  return `
    <div class="invest-track" role="progressbar" aria-valuenow="${p.progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto já juntou"><div class="invest-fill ${state}" style="width:${p.progress}%"></div></div>
    <div class="invest-pct-row"><small class="invest-pct">${item.target > 0 ? p.progress + "%" : ""}</small>${monthChip}</div>
    <p class="invest-proj ${state}">${lines.join("<br>")}</p>`;
}
function renderInvestmentsSummary() {
  const wrap = document.getElementById("investSummary");
  if (!wrap) return;
  const s = investmentsSummary();
  if (!activeInvestments().length) { wrap.innerHTML = ""; return; }
  const monthName = monthLabelFor(financeMonthKeyNow()).split(" ")[0].toLowerCase();
  const rate = s.savingsRate !== null ? `<small>${Math.round(s.savingsRate * 100)}% da renda de ${escapeHtml(monthName)}</small>` : "";
  const plannedHint = s.planned > 0 ? `<small>de ${escapeHtml(formatMoney(s.planned))} combinados</small>` : "";
  const banks = investmentsByBank();
  const byBank = banks.some((b) => b.bank)
    ? `<p class="invest-banks"><span>Onde está:</span> ${banks.map((b) => `${escapeHtml(b.bank || "sem banco informado")} <b>${escapeHtml(formatMoney(b.total))}</b>`).join(" · ")}</p>`
    : "";
  wrap.innerHTML = `
    <div class="debt-summary invest-summary-grid">
      <div><span>Total guardado</span><strong>${escapeHtml(formatMoney(s.total))}</strong>${s.targets > 0 ? `<small>${Math.min(100, Math.round((s.total / s.targets) * 100))}% do que quer juntar</small>` : ""}</div>
      <div><span>Guardado em ${escapeHtml(monthName)}</span><strong>${escapeHtml(formatMoney(s.savedThisMonth))}</strong>${plannedHint}${rate}</div>
      <div><span>Falta guardar este mês</span><strong>${s.pendingThisMonth.length || "—"}</strong><small>${s.pendingThisMonth.length ? escapeHtml(s.pendingThisMonth.map(investmentLabel).join(", ")) : "tudo em dia este mês"}</small></div>
    </div>${byBank}`;
}
function refreshInvestmentCard(item) {
  const dyn = [...document.querySelectorAll("[data-inv-dyn]")].find((el) => el.dataset.invDyn === item.id);
  if (dyn) dyn.innerHTML = investmentDynamicHtml(item);
  renderInvestmentsSummary();
}

// ---- Detalhes (criar/editar) ----
// Tipos salvos com os nomes antigos (ou fora da lista) continuam aparecendo.
const OLD_MODALITY_NAMES = { "Conta remunerada": "Caixinha / conta que rende", "FII": "Fundo imobiliário", "Outra": "Outro" };
function modalityLabel(value) {
  return OLD_MODALITY_NAMES[value] || value || "";
}
function setModalityOption(value) {
  const select = $("#investmentModalityInput");
  const v = modalityLabel(value);
  if (v && ![...select.options].some((o) => o.value === v)) select.add(new Option(v, v));
  select.value = v;
}
let investmentEditing = null; // { item, isNew }
function openInvestmentDetails(item, isNew = false) {
  investmentEditing = { item, isNew };
  $("#investmentDetailsEyebrow").textContent = isNew ? "Novo investimento" : "Investimento";
  $("#investmentDetailsTitle").textContent = isNew ? "Para onde vai o dinheiro?" : investmentLabel(item);
  $("#investmentNameInput").value = isNew ? "" : investmentLabel(item);
  $("#investmentSavedInput").value = moneyInputDisplay(item.saved);
  $("#investmentTargetInput").value = moneyInputDisplay(item.target);
  $("#investmentMonthlyInput").value = moneyInputDisplay(item.monthly);
  $("#investmentDeadlineInput").value = item.deadline || "";
  $("#investmentRateInput").value = item.rate ? String(item.rate).replace(".", ",") : "";
  $("#investmentInstitutionInput").value = item.institution || "";
  setModalityOption(item.modality);
  $("#investmentNotesInput").value = item.notes || "";
  $("#deleteInvestmentDetailsBtn").classList.toggle("hidden", isNew);
  $("#deleteInvestmentDetailsBtn").textContent = item.id === "emergency" || item.id === "challenge" ? "Ocultar" : "Excluir";
  renderInvestmentHistory(item);
  $("#investmentDetailsBackdrop").classList.remove("hidden");
  setTimeout(() => $(isNew ? "#investmentNameInput" : "#investmentInstitutionInput")?.focus(), 30);
}
function renderInvestmentHistory(item) {
  const box = $("#investmentHistory");
  if (!box) return;
  const kinds = { in: "Guardei", out: "Tirei", yield: "Rendeu" };
  const rows = (item.contributions || []).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 24);
  box.classList.toggle("hidden", !rows.length);
  box.innerHTML = rows.length ? `<h4>Histórico</h4><ul>${rows.map((c) => `
    <li><span>${escapeHtml(formatDateWithYear(c.date))} · ${kinds[c.kind]}</span><b class="${c.kind === "out" ? "neg" : ""}">${c.kind === "out" ? "−" : "+"}${escapeHtml(formatMoney(c.value))}</b><button type="button" class="debt-edit" data-inv-undo="${escapeHtml(c.id)}">Desfazer</button></li>`).join("")}</ul>` : "";
}
function closeInvestmentDetails() {
  $("#investmentDetailsBackdrop").classList.add("hidden");
  investmentEditing = null;
}
function saveInvestmentDetails(event) {
  event.preventDefault();
  if (!investmentEditing) return;
  const { item, isNew } = investmentEditing;
  const name = $("#investmentNameInput").value.trim();
  if (!name) return;
  Object.assign(item, normalizeInvestmentItem({
    ...item,
    name,
    saved: parseMoney($("#investmentSavedInput").value),
    target: parseMoney($("#investmentTargetInput").value),
    monthly: parseMoney($("#investmentMonthlyInput").value),
    deadline: $("#investmentDeadlineInput").value,
    rate: $("#investmentRateInput").value,
    institution: $("#investmentInstitutionInput").value.trim(),
    modality: $("#investmentModalityInput").value,
    notes: $("#investmentNotesInput").value.trim()
  }));
  if (isNew) financeState.investments.reserves.push(item);
  saveFinance();
  closeInvestmentDetails();
  renderInvestments();
  showToast(isNew ? `"${name}" criado.` : "Investimento salvo.");
}
function deleteActiveInvestment() {
  if (!investmentEditing || investmentEditing.isNew) return;
  const { item } = investmentEditing;
  const inv = financeState.investments;
  if (item.id === "emergency" || item.id === "challenge") {
    if (!confirm(`Ocultar "${investmentLabel(item)}"? Os valores ficam guardados e você pode mostrar de novo.`)) return;
    item.enabled = false;
  } else {
    if (!confirm(`Excluir "${investmentLabel(item)}" e o histórico de movimentos? Gastos já lançados nos meses continuam.`)) return;
    inv.reserves = inv.reserves.filter((r) => r.id !== item.id);
  }
  inv.goals.forEach((g) => { if (g.investmentId === item.id) g.investmentId = ""; });
  saveFinance();
  closeInvestmentDetails();
  renderInvestments();
}
function undoInvestmentMovement(movementId) {
  const item = investmentEditing && investmentEditing.item;
  const c = item && item.contributions.find((x) => x.id === movementId);
  if (!c) return;
  const extra = c.launched ? " O gasto lançado no mês continua lá." : "";
  if (!confirm(`Desfazer o movimento de ${formatMoney(c.value)} em ${formatDateWithYear(c.date)}?${extra}`)) return;
  item.contributions = item.contributions.filter((x) => x.id !== movementId);
  item.saved = Math.max(0, roundMoney(item.saved + (c.kind === "out" ? c.value : -c.value)));
  $("#investmentSavedInput").value = moneyInputDisplay(item.saved);
  saveFinance();
  renderInvestments();
  renderInvestmentHistory(item);
}

// ---- Aporte / resgate / rendimento ----
let investContribId = null;
function investContribMonth(iso) {
  const month = financeState.months.find((m) => m.key === financeMonthKeyOfIso(iso));
  return month && isMonthEditable(month) ? month : null;
}
function updateInvestContribForm() {
  const f = $("#investContribForm");
  const item = findInvestment(investContribId);
  if (!f || !item) return;
  const kind = f.elements.namedItem("kind").value;
  const month = investContribMonth(f.elements.namedItem("date").value);
  const canLaunch = kind === "in" && Boolean(month);
  $("#investContribFixedRow").classList.toggle("hidden", !canLaunch);
  if (month) $("#investContribFixedLabel").textContent = `Contar como gasto de ${debtMonthLabel(month.key)} (sai do que sobra no mês)`;
  const hints = {
    in: "Soma ao que você já tem e conta como dinheiro guardado no mês.",
    out: "Diminui o que você tem. Use quando tirar o dinheiro para usar.",
    yield: "O banco pagou juros: soma ao que você tem, mas não conta como guardado do seu salário."
  };
  $("#investContribHint").textContent = hints[kind];
}
function openInvestContribModal(item) {
  const f = $("#investContribForm");
  if (!f) return;
  investContribId = item.id;
  $("#investContribTitle").textContent = investmentLabel(item);
  const p = investmentProjection(item);
  const suggested = p.status === "behind" && p.requiredMonthly ? p.requiredMonthly : item.monthly;
  f.elements.namedItem("kind").value = "in";
  f.querySelector('input[name="kind"][value="in"]').checked = true;
  f.elements.namedItem("value").value = suggested ? moneyInputDisplay(suggested) : "";
  f.elements.namedItem("date").value = today();
  f.elements.namedItem("fixed").checked = false;
  updateInvestContribForm();
  $("#investContribBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("value").focus(), 30);
}
function closeInvestContribModal() {
  $("#investContribBackdrop")?.classList.add("hidden");
  investContribId = null;
}
function submitInvestContrib(event) {
  event.preventDefault();
  const item = findInvestment(investContribId);
  if (!item) return closeInvestContribModal();
  const f = event.currentTarget;
  const kind = f.elements.namedItem("kind").value || "in";
  const value = parseMoney(f.elements.namedItem("value").value);
  const date = f.elements.namedItem("date").value || today();
  if (!(value > 0)) { alert("Informe o valor."); return; }
  if (kind === "out" && value > item.saved + 0.004 && !confirm(`Você está tirando ${formatMoney(value)}, mas só tem ${formatMoney(item.saved)} aqui. Registrar mesmo assim?`)) return;
  const month = investContribMonth(date);
  const launch = kind === "in" && month && f.elements.namedItem("fixed").checked;
  const wasReached = item.target > 0 && item.saved >= item.target;
  item.contributions.push({ id: makeId(), date, kind, value, launched: Boolean(launch) });
  item.saved = Math.max(0, roundMoney(item.saved + (kind === "out" ? -value : value)));
  if (launch) month.fixed.push({ id: makeId(), name: "Investimento · " + investmentLabel(item), value, paid: true, dueDay: 0, seriesId: "" });
  const reachedNow = !wasReached && item.target > 0 && item.saved >= item.target;
  saveFinance();
  closeInvestContribModal();
  renderFinance();
  const verb = { in: "Guardado", out: "Retirado", yield: "Rendeu" }[kind];
  showToast(reachedNow ? `🎉 "${investmentLabel(item)}" chegou lá!` : `${verb}: ${formatMoney(value)}.${launch ? " Também entrou nos gastos do mês." : ""}`);
}

// ---- Metas: tela ----
function renderGoals() {
  const wrap = document.getElementById("goalsCard");
  if (!wrap) return;
  const goals = financeState.investments.goals || [];
  const nowKey = financeMonthKeyNow();
  const open = goals.filter((g) => !g.done).sort((a, b) =>
    (!a.deadline) - (!b.deadline) || String(a.deadline).localeCompare(String(b.deadline)) || (a.createdAt || 0) - (b.createdAt || 0));
  const done = goals.filter((g) => g.done).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
  const perMonthTotal = roundMoney(open.reduce((n, g) => n + (goalStatus(g, nowKey).perMonth || 0), 0));

  const item = (g) => {
    const s = goalStatus(g, nowKey);
    const chips = [];
    if (s.horizon && !g.done && !s.overdue) chips.push(`<span class="goal-chip">${s.horizon}</span>`);
    if (g.deadline) {
      let when = "até " + shortMonthLabel(g.deadline);
      if (!g.done) {
        if (s.overdue) when = `prazo passou (${shortMonthLabel(g.deadline)})`;
        else if (s.monthsLeft === 0) when = "vence este mês";
        else when += ` · faltam ${monthsText(s.monthsLeft)}`;
      }
      chips.push(`<span class="goal-chip ${s.overdue ? "late" : ""}">${escapeHtml(when)}</span>`);
    }
    if (s.investment) chips.push(`<span class="goal-chip link">💰 ${[investmentLabel(s.investment), s.investment.institution].filter(Boolean).map(escapeHtml).join(" · ")}</span>`);
    const money = s.target > 0 ? `
      <div class="budget-bar goal-bar" role="progressbar" aria-valuenow="${s.progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto já juntou"><span style="width:${s.progress}%"></span></div>
      <p class="goal-money"><b>${escapeHtml(formatMoney(s.current))}</b> de ${escapeHtml(formatMoney(s.target))} · ${s.progress}%${s.perMonth ? ` · guardar <b>${escapeHtml(formatMoney(s.perMonth))}/mês</b>` : ""}${!g.done && s.target > 0 && s.remaining === 0 ? " · ✓ o dinheiro já está guardado" : ""}</p>` : "";
    return `
      <li class="goal-row ${g.done ? "done" : ""} ${s.overdue ? "late" : ""}">
        <input type="checkbox" class="goal-check" data-goal-done="${escapeHtml(g.id)}" ${g.done ? "checked" : ""} aria-label="Meta conquistada" />
        <div class="goal-body">
          <button type="button" class="goal-title" data-goal-edit="${escapeHtml(g.id)}">${escapeHtml(g.title)}</button>
          ${chips.length ? `<div class="goal-chips">${chips.join("")}</div>` : ""}
          ${g.done ? `<p class="goal-money">Conquistada${g.doneAt ? " em " + escapeHtml(formatDateWithYear(g.doneAt)) : ""} 🎉</p>` : money}
        </div>
      </li>`;
  };

  wrap.innerHTML = `
    <div class="sheet-head">
      <h3>Metas</h3>
      <button type="button" class="add-row-btn" data-goal-new>+ Meta</button>
    </div>
    ${open.length ? `
      ${perMonthTotal > 0 ? `<p class="goal-summary">Para chegar em todas no prazo, guarde cerca de <b>${escapeHtml(formatMoney(perMonthTotal))}</b> por mês no total.</p>` : ""}
      <ul class="goal-list">${open.map(item).join("")}</ul>`
    : `<p class="budget-hint goal-empty">${done.length ? "Todas as metas conquistadas. 🎉 Que tal a próxima?" : "Anote o que quer conquistar — viagem, troca do carro, quitar uma dívida — com valor e prazo, e o Ritmo mostra quanto guardar por mês."}</p>`}
    ${done.length ? `
      <details class="debt-closed goal-done-list">
        <summary>Conquistadas (${done.length})</summary>
        <ul class="goal-list">${done.map(item).join("")}</ul>
      </details>` : ""}`;
}

let goalEditingId = null;
function openGoalModal(goal) {
  const f = $("#goalForm");
  if (!f) return;
  goalEditingId = goal ? goal.id : null;
  $("#goalTitle").textContent = goal ? "Editar meta" : "Nova meta";
  const select = f.elements.namedItem("investmentId");
  select.innerHTML = `<option value="">Em nenhum investimento (eu digo quanto tenho)</option>` +
    activeInvestments().map((i) => `<option value="${escapeHtml(i.id)}">${[investmentLabel(i), i.institution].filter(Boolean).map(escapeHtml).join(" · ")} · ${escapeHtml(formatMoney(i.saved))}</option>`).join("");
  f.elements.namedItem("title").value = goal ? goal.title : "";
  f.elements.namedItem("value").value = goal ? moneyInputDisplay(goal.value) : "";
  f.elements.namedItem("deadline").value = goal ? goal.deadline : "";
  select.value = goal && findInvestment(goal.investmentId) ? goal.investmentId : "";
  f.elements.namedItem("saved").value = goal ? moneyInputDisplay(goal.saved) : "";
  updateGoalSavedRow();
  $("#goalDelete").classList.toggle("hidden", !goal);
  $("#goalBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("title").focus(), 30);
}
function updateGoalSavedRow() {
  const f = $("#goalForm");
  if (f) $("#goalSavedRow").classList.toggle("hidden", Boolean(f.elements.namedItem("investmentId").value));
}
function closeGoalModal() {
  $("#goalBackdrop")?.classList.add("hidden");
  goalEditingId = null;
}
function submitGoal(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const get = (name) => f.elements.namedItem(name).value;
  const title = get("title").trim();
  if (!title) return;
  const goals = financeState.investments.goals;
  let goal = goals.find((g) => g.id === goalEditingId);
  if (!goal) {
    goal = { id: makeId(), done: false, doneAt: "", createdAt: Date.now() };
    goals.push(goal);
  }
  Object.assign(goal, normalizeFinanceGoals([{
    ...goal, title, value: parseMoney(get("value")), deadline: get("deadline"),
    investmentId: get("investmentId"), saved: get("investmentId") ? 0 : parseMoney(get("saved"))
  }])[0]);
  saveFinance();
  closeGoalModal();
  renderGoals();
  showToast("Meta salva.");
}
function deleteGoal() {
  const goals = financeState.investments.goals;
  const goal = goals.find((g) => g.id === goalEditingId);
  if (!goal || !confirm(`Excluir a meta "${goal.title}"?`)) return;
  financeState.investments.goals = goals.filter((g) => g.id !== goal.id);
  saveFinance();
  closeGoalModal();
  renderGoals();
}
function toggleGoalDone(id, done) {
  const goal = financeState.investments.goals.find((g) => g.id === id);
  if (!goal) return;
  goal.done = done;
  goal.doneAt = done ? today() : "";
  saveFinance();
  renderGoals();
  if (done) showToast(`🎉 Meta conquistada: ${goal.title}`);
}

// ---- Ligações ----
function initInvestments() {
  const card = $("#investmentsCard");
  card?.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (btn) {
      if (btn.dataset.invNew !== undefined) return openInvestmentDetails(normalizeInvestmentItem({}, ""), true);
      if (btn.dataset.invRestore) {
        const item = findInvestment(btn.dataset.invRestore);
        if (item) { item.enabled = true; saveFinance(); renderInvestments(); }
        return;
      }
      if (btn.dataset.invSuggest) {
        const item = findInvestment(btn.dataset.invSuggest);
        if (!item) return;
        item.target = Number(btn.dataset.value) || item.target;
        saveFinance();
        renderInvestments();
        return;
      }
      const id = btn.dataset.invEdit || btn.dataset.invHistory || btn.dataset.invContrib;
      const item = id && findInvestment(id);
      if (!item) return;
      if (btn.dataset.invContrib) return openInvestContribModal(item);
      return openInvestmentDetails(item);
    }
    // Clicar no cartão (fora dos campos) abre os detalhes, como antes.
    const art = event.target.closest("[data-inv-card]");
    if (art && !event.target.closest("input, label")) {
      const item = findInvestment(art.dataset.invCard);
      if (item) openInvestmentDetails(item);
    }
  });
  // Os campos do cartão escrevem direto no investimento e só atualizam a parte
  // dinâmica: redesenhar o cartão a cada tecla apagaria o campo em foco.
  card?.addEventListener("input", (event) => {
    const input = event.target.closest("[data-inv-field]");
    if (!input) return;
    const item = findInvestment(input.dataset.invId);
    if (!item) return;
    item[input.dataset.invField] = Math.max(0, parseMoney(input.value));
    refreshInvestmentCard(item);
    saveFinanceSoon();
  });
  card?.addEventListener("focusout", (event) => {
    const input = event.target.closest("[data-inv-field]");
    if (!input) return;
    const item = findInvestment(input.dataset.invId);
    if (item) input.value = moneyInputDisplay(item[input.dataset.invField]);
  });

  $("#closeInvestmentDetailsBtn")?.addEventListener("click", closeInvestmentDetails);
  $("#cancelInvestmentDetailsBtn")?.addEventListener("click", closeInvestmentDetails);
  $("#deleteInvestmentDetailsBtn")?.addEventListener("click", deleteActiveInvestment);
  $("#investmentDetailsForm")?.addEventListener("submit", saveInvestmentDetails);
  $("#investmentDetailsBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeInvestmentDetails(); });
  $("#investmentHistory")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-inv-undo]");
    if (btn) undoInvestmentMovement(btn.dataset.invUndo);
  });

  $("#investContribForm")?.addEventListener("submit", submitInvestContrib);
  $("#investContribForm")?.addEventListener("change", updateInvestContribForm);
  $("#investContribClose")?.addEventListener("click", closeInvestContribModal);
  $("#investContribCancel")?.addEventListener("click", closeInvestContribModal);
  $("#investContribBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeInvestContribModal(); });

  $("#goalsCard")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn.dataset.goalNew !== undefined) return openGoalModal(null);
    if (btn.dataset.goalEdit) {
      const goal = financeState.investments.goals.find((g) => g.id === btn.dataset.goalEdit);
      if (goal) openGoalModal(goal);
    }
  });
  $("#goalsCard")?.addEventListener("change", (event) => {
    const box = event.target.closest("[data-goal-done]");
    if (box) toggleGoalDone(box.dataset.goalDone, box.checked);
  });
  $("#goalForm")?.addEventListener("submit", submitGoal);
  $("#goalForm")?.elements.namedItem("investmentId")?.addEventListener("change", updateGoalSavedRow);
  $("#goalClose")?.addEventListener("click", closeGoalModal);
  $("#goalCancel")?.addEventListener("click", closeGoalModal);
  $("#goalDelete")?.addEventListener("click", deleteGoal);
  $("#goalBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeGoalModal(); });
}
function renderFinanceSummary() {
  const m = financeActiveMonth();
  const t = activeMonthTotals();
  const incomeInput = document.getElementById("finIncomeInput");
  if (incomeInput && document.activeElement !== incomeInput) {
    incomeInput.value = moneyInputDisplay(m.income);
  }
  document.getElementById("finFixedTotal").textContent = formatMoney(t.fixed);
  document.getElementById("finVariableTotal").textContent = formatMoney(t.variable);
  document.getElementById("finTotal").textContent = formatMoney(t.total);
  const remainEl = document.getElementById("finRemain");
  remainEl.textContent = formatMoney(t.remain);
  remainEl.classList.toggle("negative", t.remain < 0);
  renderFinanceSplit(m);
  if (financeSplitOn()) document.getElementById("finPerDay")?.classList.add("hidden");
  else renderFinancePerDay(m, t);
}
// ---- Duas entradas: cartões dos períodos e selo de entrada nos gastos ----
function financeShortDate(d) {
  return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0");
}
function financeWeekdayDate(d) {
  return d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "") + " " + financeShortDate(d);
}
// As três colunas: 1ª entrada (5º dia útil), 2ª entrada (dia 20, ajustável) e renda
// extra (sem data). Cada uma tem a sua sobra; nada passa de uma para outra.
const FINANCE_POTS = [1, 2, 3];
const FINANCE_POT_INCOME_FIELD = { 1: "income", 2: "income2", 3: "income3" };
function financePotName(n) {
  return n === 3 ? "Renda extra" : `${n}ª entrada`;
}
function ensureSplitCards() {
  const wrap = document.getElementById("finSplit");
  if (!wrap || wrap.children.length) return wrap;
  wrap.innerHTML = FINANCE_POTS.map((n) => `
    <div class="fin-period p${n}" data-period="${n}">
      <div class="fin-period-top"><span class="fin-label" data-f="title"></span><span class="fin-period-pill" data-f="pill"></span></div>
      <input type="text" class="fin-money-input" id="finIncome${n}Input" inputmode="decimal" placeholder="0,00" aria-label="Valor da ${financePotName(n).toLowerCase()}" />
      ${n === 3 ? "" : `<label class="fin-income-date" title="A data muda a cada mês: anote o dia em que caiu">Caiu em <input type="date" id="finIncomeDate${n === 1 ? "" : "2"}Input" /></label>`}
      <div class="fin-period-lines">
        <div><span data-f="fixedLabel"></span><span data-f="fixed"></span></div>
        <div class="fin-period-sub" data-f="fixedNote"></div>
        <div><span>Gastos variáveis</span><span data-f="variable"></span></div>
        <div data-f="debtsRow"><span>Parcelas a pagar</span><span data-f="debts"></span></div>
        <div data-f="moveRow"><span data-f="moveLabel"></span><span data-f="move"></span></div>
      </div>
      <div class="fin-period-remain"><span class="fin-label" data-f="remainLabel"></span><strong data-f="remain"></strong><small data-f="perDay"></small></div>
    </div>`).join("");
  FINANCE_POTS.forEach((n) => {
    const input = document.getElementById(`finIncome${n}Input`);
    const field = FINANCE_POT_INCOME_FIELD[n];
    input.addEventListener("input", () => {
      const m = financeActiveMonth();
      if (!isMonthEditable(m)) return;
      m[field] = parseMoney(input.value);
      saveFinanceSoon();
    });
    input.addEventListener("blur", () => {
      input.value = moneyInputDisplay(financeActiveMonth()[field]);
      renderFinanceSummary();
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
  });
  // O mês financeiro começa no dia em que a receita entra: vazio = 5º dia útil.
  document.getElementById("finIncomeDateInput")?.addEventListener("change", (event) => {
    const m = financeActiveMonth();
    const value = event.target.value;
    if (value && !financeIncomeDateValid(m.key, value)) {
      showToast("Essa data fica longe do mês. Use um dia entre o fim do mês anterior e o dia 25.");
      event.target.value = m.incomeDate || "";
      return;
    }
    if (value) m.incomeDate = value; else delete m.incomeDate;
    saveFinance();
    renderFinance();
    showToast(value ? `${m.label} começa em ${financeShortDate(financeMonthStart(m.key))}.` : `${m.label} volta a começar no 5º dia útil.`);
  });
  // A 2ª entrada cai no dia 20; se caiu em outro dia, anota aqui (vazio = dia 20).
  document.getElementById("finIncomeDate2Input")?.addEventListener("change", (event) => {
    const m = financeActiveMonth();
    if (!isMonthEditable(m)) { event.target.value = m.income2Date || ""; return; }
    const value = event.target.value;
    if (value && !financeSecondDateFits(m.key, value)) {
      const next = financeMonthStart(nextMonthKeyOf(m.key));
      showToast(`A 2ª entrada precisa cair depois da 1ª (${financeShortDate(financeMonthStart(m.key))}) e antes da 1ª do mês seguinte (${financeShortDate(next)}).`);
      event.target.value = m.income2Date || "";
      return;
    }
    if (value) m.income2Date = value; else delete m.income2Date;
    saveFinance();
    renderFinance();
    showToast(value ? `2ª entrada de ${m.label} em ${financeShortDate(financeSecondStart(m.key))}.` : `2ª entrada de ${m.label} volta para o dia 20.`);
  });
  return wrap;
}
function renderFinanceSplit(m) {
  const on = financeSplitOn();
  document.querySelector(".finance-summary")?.classList.toggle("split", on);
  const wrap = on ? ensureSplitCards() : document.getElementById("finSplit");
  if (!wrap) return;
  wrap.classList.toggle("hidden", !on);
  if (!on) return;
  const totalEl = document.getElementById("finIncomeTotal");
  if (totalEl) totalEl.textContent = formatMoney(monthIncome(m));
  const t = financeSplitTotals(m);
  const b = t.bounds;
  const editable = isMonthEditable(m);
  FINANCE_POTS.forEach((n) => {
    const card = wrap.querySelector(`[data-period="${n}"]`);
    const p = t["p" + n];
    const f = (name) => card.querySelector(`[data-f="${name}"]`);
    const extra = n === 3;
    const start = n === 1 ? b.start1 : b.start2;
    const end = n === 1 ? b.end1 : b.end2;
    card.classList.toggle("now", t.active === n);
    const noSecond = n === 2 && !financeHasSecond(m.key);
    f("title").textContent = extra ? "Renda extra" : noSecond ? "2ª entrada · não tem neste mês" : `${n}ª entrada · ${financeWeekdayDate(start)}`;
    if (!extra) {
      const field = n === 1 ? "incomeDate" : "income2Date";
      const dateInput = document.getElementById(n === 1 ? "finIncomeDateInput" : "finIncomeDate2Input");
      if (dateInput && document.activeElement !== dateInput) dateInput.value = m[field] || (noSecond ? "" : toIsoDate(start));
      if (dateInput && n === 1) {
        const [yy, mm] = m.key.split("-").map(Number);
        dateInput.min = toIsoDate(new Date(yy, mm - 1, 1 - 15));
        dateInput.max = toIsoDate(new Date(yy, mm - 1, 25));
      }
      dateInput?.classList.toggle("is-default", !m[field]);
      if (dateInput && n === 2) {
        const next = financeMonthStart(nextMonthKeyOf(m.key));
        dateInput.min = toIsoDate(new Date(b.start1.getFullYear(), b.start1.getMonth(), b.start1.getDate() + 1));
        dateInput.max = toIsoDate(new Date(next.getFullYear(), next.getMonth(), next.getDate() - 1));
      }
    }
    const pill = f("pill");
    const until = financeDayDiff(new Date(), start);
    pill.textContent = extra || noSecond ? "" : t.active === n ? "Agora" : t.active === 2 && n === 1 ? "Encerrado" : t.active === 1 && n === 2 ? (until === 1 ? "amanhã" : `em ${until} dias`) : "";
    pill.className = "fin-period-pill" + (t.active === n ? " now" : pill.textContent ? " other" : "");
    const input = document.getElementById(`finIncome${n}Input`);
    input.disabled = !editable;
    if (document.activeElement !== input) input.value = moneyInputDisplay(m[FINANCE_POT_INCOME_FIELD[n]]);
    f("fixedLabel").textContent = `Gastos fixos (${p.fixedCount})`;
    f("fixed").textContent = p.fixed ? "− " + formatMoney(p.fixed) : formatMoney(0);
    f("fixedNote").textContent = !p.fixedCount ? "" : p.fixedPaid === p.fixedCount ? "todas pagas" : p.fixedPaid ? `${p.fixedPaid} paga${p.fixedPaid === 1 ? "" : "s"} de ${p.fixedCount}` : "nenhuma paga ainda";
    f("variable").textContent = p.variable ? "− " + formatMoney(p.variable) : formatMoney(0);
    f("debtsRow").classList.toggle("hidden", !p.debts);
    f("debts").textContent = "− " + formatMoney(p.debts);
    const moved = n === 1 ? p.moveOut : n === 2 ? p.moveIn : 0;
    f("moveRow").classList.toggle("hidden", !moved);
    f("moveLabel").textContent = n === 1 ? "Separado para a 2ª" : "Separado da 1ª";
    f("move").textContent = (n === 1 ? "− " : "+ ") + formatMoney(moved || 0);
    const preview = n === 2 && t.active === 1;
    f("remainLabel").textContent = extra ? "Sobra da renda extra" : preview ? `Previsto para ${financeShortDate(start)} a ${financeShortDate(end)}` : `Sobra até ${financeShortDate(end)}`;
    const remain = f("remain");
    remain.textContent = formatMoney(p.remain);
    remain.classList.toggle("negative", p.remain < 0);
    const perDay = f("perDay");
    const days = p.daysLeft;
    const show = !extra && days > 0 && (t.active === n || preview);
    perDay.classList.toggle("hidden", !show && !(extra && p.remain < 0));
    perDay.classList.toggle("negative", p.remain < 0);
    if (extra) {
      perDay.textContent = p.remain < 0 ? `Faltam ${formatMoney(-p.remain)} para os gastos daqui` : "";
    } else if (show) {
      const value = formatMoney(Math.floor((p.remain / days) * 100) / 100);
      perDay.textContent = p.remain < 0
        ? `Passou ${formatMoney(-p.remain)} do que tinha para o período`
        : preview ? `≈ ${value} por dia nos ${days} dias`
        : days === 1 ? `${value} hoje, último dia do período` : `${value} por dia nos ${days} dias que faltam`;
    }
  });
}
// Passa um gasto para outra coluna (a escolha vale nos próximos meses, se o
// gasto se repete).
function moveFinanceEntry(entry, kind, n) {
  const m = financeActiveMonth();
  if (!isMonthEditable(m) || !FINANCE_POTS.includes(n) || entryEntrada(entry, m.key, kind) === n) return false;
  entry.entrada = n;
  syncRecurringFromEntry(entry);
  saveFinance();
  renderFinanceRows(kind);
  renderFinanceSummary();
  showToast(`${entry.name || "Gasto"} foi para ${financePotName(n).toLowerCase()}`);
  return true;
}
// Alça de arrastar do gasto. Funciona com mouse e com o dedo (pointer events,
// não o arrastar nativo do navegador, que não existe no celular). Pelo
// teclado, Enter ou espaço leva o gasto para a próxima coluna.
function financeDragHandle(entry, kind, tr) {
  const handle = document.createElement("button");
  handle.type = "button";
  handle.className = "fin-drag-handle";
  handle.innerHTML = "<span aria-hidden='true'>⠿</span>";
  handle.title = "Arraste para outra coluna";
  handle.setAttribute("aria-label", `Mover ${entry.name || "gasto"} para outra coluna`);
  handle.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    ev.preventDefault();
    const n = entryEntrada(entry, financeActiveMonth().key, kind);
    moveFinanceEntry(entry, kind, (n % 3) + 1);
  });
  handle.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    try { handle.setPointerCapture(ev.pointerId); } catch {}
    const ghost = document.createElement("div");
    ghost.className = "fin-drag-ghost";
    ghost.textContent = (entry.name || "Gasto") + (entry.value ? " · " + formatMoney(entry.value) : "");
    document.body.appendChild(ghost);
    tr.classList.add("dragging");
    document.body.classList.add("fin-dragging");
    let x = ev.clientX, y = ev.clientY, target = null, frame = 0;
    const place = () => {
      ghost.style.left = x + 12 + "px";
      ghost.style.top = y + 12 + "px";
      const under = document.elementFromPoint ? document.elementFromPoint(x, y) : null;
      const zone = under && under.closest ? under.closest(".quinzena[data-q]") : null;
      if (zone !== target) {
        target?.classList.remove("drop-target");
        target = zone;
        target?.classList.add("drop-target");
      }
    };
    // Perto da borda da tela a página rola sozinha (no celular as colunas
    // ficam uma embaixo da outra).
    const autoScroll = () => {
      const edge = 70;
      const dy = y < edge ? -12 : y > window.innerHeight - edge ? 12 : 0;
      if (dy) { window.scrollBy(0, dy); place(); }
      frame = requestAnimationFrame(autoScroll);
    };
    const move = (e) => { x = e.clientX; y = e.clientY; place(); };
    const end = (e) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      cancelAnimationFrame(frame);
      ghost.remove();
      tr.classList.remove("dragging");
      document.body.classList.remove("fin-dragging");
      target?.classList.remove("drop-target");
      if (e.type === "pointerup" && target) moveFinanceEntry(entry, kind, Number(target.dataset.q));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    place();
    frame = requestAnimationFrame(autoScroll);
  });
  return handle;
}
// Duas entradas: os gastos ficam em três tabelas (1ª entrada, 2ª entrada e
// renda extra) em vez de fixos e variáveis. Cada linha continua sendo um fixo
// (com vencimento) ou um variável (com categoria); o rótulo pequeno diz qual.
function renderFinanceQuinzenas() {
  const m = financeActiveMonth();
  document.getElementById("finKindGrid")?.classList.add("hidden");
  const grid = document.getElementById("finQuinzenaGrid");
  if (!grid) return;
  grid.classList.remove("hidden");
  const b = financeCycleBounds(m.key);
  const editable = isMonthEditable(m);
  grid.classList.toggle("editable", editable);
  FINANCE_POTS.forEach((n) => {
    const rows = [
      ...m.fixed.filter((e) => entryEntrada(e, m.key, "fixed") === n).map((e) => [e, "fixed"]),
      ...m.variable.filter((e) => entryEntrada(e, m.key, "variable") === n).map((e) => [e, "variable"])
    ];
    const total = rows.reduce((acc, [e]) => acc + (Number(e.value) || 0), 0);
    grid.querySelector(`[data-q-total="${n}"]`).textContent = (n === 3 ? "sem data" : n === 2 && !financeHasSecond(m.key) ? "não tem neste mês" : `entrada de ${financeShortDate(n === 1 ? b.start1 : b.start2)}`) + ` · ${formatMoney(total)} em gastos`;
    grid.querySelectorAll(`[data-q-add^="${n}|"]`).forEach((btn) => btn.classList.toggle("hidden", !editable));
    const tbody = document.getElementById(`quinzenaRows${n}`);
    tbody.innerHTML = "";
    if (!rows.length) {
      const tr = document.createElement("tr");
      tr.className = "fin-empty";
      const td = document.createElement("td");
      td.colSpan = 5;
      td.textContent = editable ? "Nenhum gasto aqui. Arraste um gasto para cá." : "Nenhum gasto aqui.";
      const copyBtn = n === 1 && !m.fixed.length ? copyFixedButton(m) : null;
      if (copyBtn) {
        td.appendChild(document.createElement("br"));
        td.appendChild(copyBtn);
      }
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }
    rows.forEach(([entry, kind]) => tbody.appendChild(buildFinanceRow(entry, kind, m)));
  });
}
// Mês novo começa vazio: oferece trazer os fixos (com dia de vencimento)
// do mês anterior, já desmarcados como pagos.
function copyFixedButton(m) {
  const previous = isMonthEditable(m)
    ? financeState.months.filter((x) => x.key < m.key && x.fixed.length).sort((a, b) => b.key.localeCompare(a.key))[0]
    : null;
  if (!previous) return null;
  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "fin-copy-fixed-btn";
  copyBtn.textContent = `Trazer os ${previous.fixed.length} gastos fixos de ${previous.label}`;
  copyBtn.addEventListener("click", () => {
    m.fixed = previous.fixed.map((e) => ({ id: makeId(), name: e.name, value: e.value, paid: false, dueDay: e.dueDay || 0, entrada: e.entrada || 0 }));
    saveFinance();
    renderFinance();
    showToast(`${m.fixed.length} gastos fixos copiados de ${previous.label}`);
  });
  return copyBtn;
}

// "Quanto posso gastar por dia": o que sobra no mês, menos as parcelas de
// dívidas que ainda vão sair este mês (as que não estão nos fixos nem foram
// pagas), dividido pelos dias que faltam contando hoje. Só no mês corrente.
function financePerDay(m, t = activeMonthTotals()) {
  if (!m || m.key !== currentMonthKey() || !(Number(m.income) > 0)) return null;
  const pendingDebts = (financeState.debts || [])
    .filter((d) => !d.closedAt && d.installment > 0 && !debtPaidThisMonth(d) && !debtMatchingFixed(d, m))
    .reduce((n, d) => n + d.installment, 0);
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - now.getDate() + 1;
  const available = t.remain - pendingDebts;
  return { available, pendingDebts, daysLeft, perDay: available / daysLeft };
}
function renderFinancePerDay(m, t) {
  const el = document.getElementById("finPerDay");
  if (!el) return;
  const r = financePerDay(m, t);
  el.classList.toggle("hidden", !r);
  if (!r) return;
  el.classList.toggle("negative", r.perDay < 0);
  const days = r.daysLeft === 1 ? "hoje, último dia do mês" : `por dia nos ${r.daysLeft} dias que faltam`;
  el.textContent = r.perDay < 0
    ? `Passou ${formatMoney(-r.available)} do orçamento do mês`
    : `${formatMoney(Math.floor(r.perDay * 100) / 100)} ${days}`;
  el.title = r.pendingDebts > 0 ? `Já desconta ${formatMoney(r.pendingDebts)} de parcelas que ainda vão sair este mês.` : "";
}
function renderMonthChips() {
  const wrap = document.getElementById("monthChips");
  const chips = [...financeState.months].sort((a, b) => b.key.localeCompare(a.key));
  wrap.innerHTML = "";
  chips.forEach((m) => {
    const chip = document.createElement("div");
    const open = m.key === financeActiveMonth().key;
    chip.className = "month-chip" + (open ? " active" : "");
    const label = document.createElement("button");
    label.type = "button";
    label.className = "month-chip-label";
    label.textContent = m.label;
    label.addEventListener("click", () => {
      if (open) return;
      const idx = financeState.months.findIndex((x) => x.key === m.key);
      if (idx >= 0) {
        financeActiveMonthIndex = idx;
        renderFinance();
      }
    });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "month-chip-del";
    del.title = "Excluir " + m.label;
    del.innerHTML = "&times;";
    del.addEventListener("click", (ev) => {
      ev.stopPropagation();
      deleteFinanceMonth(m.key);
    });
    chip.appendChild(label);
    chip.appendChild(del);
    wrap.appendChild(chip);
  });
  for (const chip of wrap.children) {
    if (chip.classList.contains("active")) {
      chip.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  }
}
function renderFinanceRows(kind) {
  if (financeSplitOn()) return renderFinanceQuinzenas();
  document.getElementById("finQuinzenaGrid")?.classList.add("hidden");
  document.getElementById("finKindGrid")?.classList.remove("hidden");
  const m = financeActiveMonth();
  const entries = m[kind];
  const tbody = document.getElementById(kind === "fixed" ? "fixedRows" : "variableRows");
  tbody.innerHTML = "";
  if (!entries.length) {
    const tr = document.createElement("tr");
    tr.className = "fin-empty";
    const td = document.createElement("td");
    td.colSpan = 5;
    td.textContent = "Nenhum gasto adicionado neste mês.";
    const copyBtn = kind === "fixed" ? copyFixedButton(m) : null;
    if (copyBtn) {
      td.appendChild(document.createElement("br"));
      td.appendChild(copyBtn);
    }
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }
  entries.forEach((entry) => tbody.appendChild(buildFinanceRow(entry, kind, m)));
}
function buildFinanceRow(entry, kind, m) {
  {
    const tr = document.createElement("tr");
    tr.dataset.id = entry.id;
    tr.dataset.kind = kind;
    tr.classList.toggle("paid", entry.paid);
    const dueInfo = kind === "fixed" ? fixedDueInfo(entry, m) : null;
    tr.classList.toggle("due-soon", Boolean(dueInfo && dueInfo.days >= 0 && dueInfo.days <= 3));
    tr.classList.toggle("overdue", Boolean(dueInfo && dueInfo.days < 0));

    const nameTd = document.createElement("td");
    const badge = recurringBadge(entry, m);
    if (isMonthEditable(m)) {
      nameTd.innerHTML = "<div class='fin-name-wrap'><input class='fin-name-input' value='" + escapeHtml(entry.name) + "' placeholder='Descrição' />" +
        "<button type='button' class='fin-repeat-btn" + (badge ? " on" : "") + "' title='Repetir nos próximos meses' aria-label='Repetir " + escapeHtml(entry.name || "gasto") + " nos próximos meses'>" +
        (badge ? "↻ " + escapeHtml(badge) : "↻") + "</button></div>";
      nameTd.querySelector(".fin-repeat-btn").addEventListener("click", () => openRepeatModal(kind, entry, m));
    } else {
      nameTd.textContent = entry.name || "—";
      if (badge) {
        const tag = document.createElement("span");
        tag.className = "fin-repeat-tag";
        tag.textContent = "↻ " + badge;
        nameTd.appendChild(tag);
      }
    }

    const valueTd = document.createElement("td");
    if (isMonthEditable(m)) {
      valueTd.innerHTML = "<input class='fin-money-input' inputmode='decimal' value='" + moneyInputDisplay(entry.value) + "' placeholder='0,00' />";
    } else {
      valueTd.textContent = formatMoney(entry.value);
    }

    // Fixos: dia de vencimento. Variáveis: categoria (para o orçamento).
    const extraTd = document.createElement("td");
    extraTd.className = "col-extra";
    if (kind === "fixed") {
      if (isMonthEditable(m)) {
        const dueInput = document.createElement("input");
        dueInput.className = "fin-due-input";
        dueInput.type = "number";
        dueInput.min = "1";
        dueInput.max = "31";
        dueInput.inputMode = "numeric";
        dueInput.placeholder = "dia";
        dueInput.setAttribute("aria-label", "Dia de vencimento");
        dueInput.value = entry.dueDay || "";
        dueInput.addEventListener("change", () => {
          // Nas quinzenas, mudar o vencimento não tira a conta da tabela onde está.
          if (financeSplitOn() && !entry.entrada) entry.entrada = entryEntrada(entry, m.key, "fixed");
          entry.dueDay = normalizeDueDay(dueInput.value);
          dueInput.value = entry.dueDay || "";
          syncRecurringFromEntry(entry);
          saveFinance();
          renderFinanceRows("fixed");
        });
        extraTd.appendChild(dueInput);
      } else {
        extraTd.textContent = entry.dueDay ? "dia " + entry.dueDay : "—";
      }
      const label = fixedDueLabel(dueInfo);
      if (label) {
        const small = document.createElement("small");
        small.className = "fin-due-status";
        small.textContent = label;
        extraTd.appendChild(small);
      }
    } else if (isMonthEditable(m)) {
      const select = document.createElement("select");
      select.className = "fin-cat-select";
      select.setAttribute("aria-label", "Categoria");
      select.innerHTML = "<option value=''>Sem categoria</option>" + FINANCE_CATEGORIES.map((c) => `<option${entry.category === c ? " selected" : ""}>${escapeHtml(c)}</option>`).join("");
      select.addEventListener("change", () => {
        entry.category = select.value;
        syncRecurringFromEntry(entry);
        saveFinance();
        renderBudgets();
      });
      extraTd.appendChild(select);
    } else {
      extraTd.textContent = entry.category || "—";
    }
    if (financeSplitOn()) {
      const tag = document.createElement("small");
      tag.className = "fin-kind-tag";
      tag.textContent = kind === "fixed" ? "fixo" : "variável";
      extraTd.prepend(tag);
      if (isMonthEditable(m)) (nameTd.querySelector(".fin-name-wrap") || nameTd).prepend(financeDragHandle(entry, kind, tr));
    }

    const paidTd = document.createElement("td");
    if (isMonthEditable(m)) {
      const check = document.createElement("input");
      check.type = "checkbox";
      check.className = "fin-paid-check";
      check.checked = entry.paid;
      check.addEventListener("change", () => {
        entry.paid = check.checked;
        tr.classList.toggle("paid", entry.paid);
        saveFinance();
        renderFinanceSummary();
        updateFinanceNavCount();
        if (kind === "fixed") renderFinanceRows("fixed");
      });
      paidTd.appendChild(check);
    } else {
      paidTd.textContent = entry.paid ? "Pago ✓" : "—";
      paidTd.style.color = entry.paid ? "#1f9d55" : "#c15d5d";
    }

    const delTd = document.createElement("td");
    if (isMonthEditable(m)) {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "fin-del-btn";
      del.title = "Excluir";
      del.innerHTML = "&times;";
      del.addEventListener("click", () => {
        const rule = recurringRule(entry.seriesId);
        if (rule && (!rule.endKey || rule.endKey > m.key)) {
          // Gasto que se repete: pergunta se é só deste mês ou se para de vez.
          if (confirm(`"${entry.name || "Este gasto"}" se repete nos próximos meses.\n\nOK: parar de repetir e tirar deste mês.\nCancelar: tirar só deste mês (continua nos próximos).`)) {
            rule.endKey = previousMonthKeyOf(m.key);
          } else {
            rule.skip.push(m.key);
          }
        }
        m[kind] = m[kind].filter((e) => e.id !== entry.id);
        pruneRecurring();
        saveFinance();
        renderFinance();
      });
      delTd.appendChild(del);
    }

    if (isMonthEditable(m)) {
      const inputs = [nameTd.querySelector("input"), valueTd.querySelector("input")];
      inputs[0].addEventListener("input", () => { entry.name = inputs[0].value; syncRecurringFromEntry(entry); saveFinanceSoon(); });
      inputs[1].addEventListener("input", () => { entry.value = parseMoney(inputs[1].value); syncRecurringFromEntry(entry); saveFinanceSoon(); });
      inputs[1].addEventListener("blur", () => { inputs[1].value = moneyInputDisplay(entry.value); renderFinanceSummary(); });
    }

    tr.appendChild(nameTd);
    tr.appendChild(valueTd);
    tr.appendChild(extraTd);
    tr.appendChild(paidTd);
    tr.appendChild(delTd);
    return tr;
  }
}
let financeSaveTimer = null;
function saveFinanceSoon() {
  clearTimeout(financeSaveTimer);
  financeSaveTimer = setTimeout(() => {
    financeSaveTimer = null;
    saveFinance();
    renderFinanceSummary();
    updateFinanceNavCount();
    renderBudgets();
  }, 250);
}

// Cartão "Orçamento por categoria" (mês atual). Atualiza as barras no lugar,
// sem recriar os campos de limite enquanto alguém digita neles.
function renderBudgets() {
  const wrap = document.getElementById("budgetRows");
  if (!wrap) return;
  ensureFinanceExtras();
  const month = financeState.months.find((m) => m.key === financeMonthKeyNow()) || financeActiveMonth();
  const spent = categorySpending(month);
  const note = document.getElementById("budgetMonthNote");
  if (note) note.textContent = month.label;
  const uncategorized = month.variable.filter((e) => !e.category && Number(e.value) > 0).length;
  const hint = document.getElementById("budgetHint");
  if (hint) hint.textContent = uncategorized
    ? `${uncategorized} gasto${uncategorized === 1 ? "" : "s"} variáve${uncategorized === 1 ? "l" : "is"} sem categoria não entra${uncategorized === 1 ? "" : "m"} na conta.`
    : "Escolha a categoria de cada gasto variável. Ao chegar em 80% e ao passar do limite, o Ritmo avisa.";

  if (!wrap.children.length) {
    wrap.innerHTML = FINANCE_CATEGORIES.map((cat) => `
      <div class="budget-row" data-cat="${escapeHtml(cat)}">
        <span class="budget-name">${escapeHtml(cat)}</span>
        <div class="budget-bar" aria-hidden="true"><span></span></div>
        <span class="budget-spent"></span>
        <input class="budget-limit" inputmode="decimal" placeholder="Sem limite" aria-label="Limite de ${escapeHtml(cat)}" />
      </div>`).join("");
    wrap.querySelectorAll(".budget-limit").forEach((input) => {
      const cat = input.closest(".budget-row").dataset.cat;
      input.addEventListener("change", () => {
        const limit = parseMoney(input.value);
        if (limit > 0) financeState.budgets[cat] = limit;
        else delete financeState.budgets[cat];
        saveFinance();
        renderBudgets();
      });
    });
  }
  wrap.querySelectorAll(".budget-row").forEach((row) => {
    const cat = row.dataset.cat;
    const limit = financeState.budgets[cat] || 0;
    const value = spent[cat] || 0;
    const pct = limit ? (value / limit) * 100 : 0;
    const input = row.querySelector(".budget-limit");
    if (document.activeElement !== input) input.value = limit ? moneyInputDisplay(limit) : "";
    row.classList.toggle("has-limit", limit > 0);
    row.classList.toggle("warn", limit > 0 && pct >= 80 && pct < 100);
    row.classList.toggle("over", limit > 0 && pct >= 100);
    row.classList.toggle("idle", !limit && !value);
    row.querySelector(".budget-bar span").style.width = Math.min(100, pct) + "%";
    row.querySelector(".budget-spent").textContent = limit
      ? `${formatMoney(value)} · ${Math.round(pct)}%`
      : (value ? formatMoney(value) : "—");
  });
}
function addFinanceEntry(kind, quinzena) {
  const m = financeActiveMonth();
  if (!isMonthEditable(m)) return;
  const entry = { id: makeId(), name: "", value: 0, paid: false };
  // Duas entradas: entra na quinzena do botão ou, sem botão, na de agora.
  if (financeSplitOn()) entry.entrada = quinzena || (financeSplitTotals(m).active === 2 ? 2 : 1);
  m[kind].push(entry);
  saveFinance();
  renderFinanceRows(kind);
  const input = document.querySelector('tr[data-id="' + entry.id + '"] input');
  if (input) input.focus();
}
function renderFinanceChart() {
  const m = financeActiveMonth();
  const t = activeMonthTotals();
  const segments = [
    { label: "Fixos", value: t.fixed, color: "#2a2622" },
    { label: "Variáveis", value: t.variable, color: "#cf6852" }
  ];
  const max = Math.max(t.fixed, t.variable, 1);
  const bars = document.getElementById("finBarChart");
  bars.innerHTML = "";
  segments.forEach((seg) => {
    const barCol = document.createElement("div");
    barCol.className = "bar-col";
    const barTrack = document.createElement("div");
    barTrack.className = "bar-track";
    const bar = document.createElement("div");
    bar.className = "bar";
    bar.style.height = Math.max(4, Math.round((seg.value / max) * 100)) + "%";
    bar.style.background = seg.color;
    const val = document.createElement("span");
    val.className = "bar-value";
    val.textContent = formatMoney(seg.value);
    const lab = document.createElement("span");
    lab.className = "bar-label";
    lab.textContent = seg.label;
    barTrack.appendChild(bar);
    barCol.appendChild(val);
    barCol.appendChild(barTrack);
    barCol.appendChild(lab);
    bars.appendChild(barCol);
  });

  const legend = document.getElementById("chartLegend");
  legend.innerHTML = "";
  segments.forEach((seg) => {
    const dot = document.createElement("span");
    dot.className = "legend-item";
    dot.innerHTML = "<i style='background:" + seg.color + "'></i> " + seg.label + " " + formatMoney(seg.value);
    legend.appendChild(dot);
  });

  const donut = document.getElementById("finDonut");
  const total = t.total || 1;
  const fixedPct = (t.fixed / total) * 100;
  const variablePct = (t.variable / total) * 100;
  donut.style.background =
    "conic-gradient(#2a2622 0 " + fixedPct + "%, #cf6852 " + fixedPct + "% " + (fixedPct + variablePct) + "%)";
  document.getElementById("donutTotalLabel").textContent = formatMoney(t.total).replace(/^R\$\s*/, "");
}
// ---- Finanças · Gastos que se repetem ----
// Cada gasto repetido tem uma regra em financeState.recurring. Quando um mês
// novo é criado (virada do mês ou "+ Novo mês"), as regras que cobrem aquele
// mês viram gastos nele, já desmarcados como pagos. O id do gasto gerado é
// "<regra>-<AAAA-MM>", então dois aparelhos criando o mesmo mês não duplicam.
//   total = 0  → todo mês, até alguém parar;
//   total = N  → parcelado: N meses a partir de startKey (parcela 1).
function normalizeRecurring(raw) {
  const key = (v) => (/^\d{4}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  return (Array.isArray(raw) ? raw : []).map((r) => ({
    id: String((r && r.id) || makeId()),
    kind: r && r.kind === "variable" ? "variable" : "fixed",
    name: String((r && r.name) || "").slice(0, 160),
    value: Math.max(0, Math.round((Number(r && r.value) || 0) * 100) / 100),
    dueDay: normalizeDueDay(r && r.dueDay),
    category: FINANCE_CATEGORIES.includes(r && r.category) ? r.category : "",
    entrada: normalizeEntrada(r && r.entrada),
    startKey: key(r && r.startKey),
    fromKey: key(r && r.fromKey),
    endKey: key(r && r.endKey),
    total: Math.max(0, Math.min(120, Math.round(Number(r && r.total) || 0))),
    skip: [...new Set((Array.isArray(r && r.skip) ? r.skip : []).map(key).filter(Boolean))].slice(-60)
  })).filter((r) => r.startKey && r.fromKey);
}
function monthDiff(fromKey, toKey) {
  const [ya, ma] = fromKey.split("-").map(Number);
  const [yb, mb] = toKey.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
}
// (addMonthsToKey fica em 17-financas-investimentos.js.)
function recurringRule(id) {
  ensureFinanceExtras();
  return id ? financeState.recurring.find((r) => r.id === id) || null : null;
}
function recurringCovers(rule, key) {
  if (key < rule.fromKey || key < rule.startKey) return false;
  if (rule.endKey && key > rule.endKey) return false;
  if (rule.total && monthDiff(rule.startKey, key) >= rule.total) return false;
  return !rule.skip.includes(key);
}
function recurringLastKey(rule) {
  const byTotal = rule.total ? addMonthsToKey(rule.startKey, rule.total - 1) : "";
  if (byTotal && rule.endKey) return byTotal < rule.endKey ? byTotal : rule.endKey;
  return byTotal || rule.endKey;
}
// Rótulo mostrado ao lado do gasto: "3/10" (parcelado) ou "todo mês".
function recurringBadge(entry, month) {
  const rule = recurringRule(entry.seriesId);
  if (!rule) return "";
  if (rule.total) return `${monthDiff(rule.startKey, month.key) + 1}/${rule.total}`;
  if (rule.endKey && month.key >= rule.endKey) return "";
  return "todo mês";
}
// Cria no mês os gastos das regras que o cobrem. Devolve quantos criou.
function materializeRecurring(month) {
  ensureFinanceExtras();
  if (!month) return 0;
  let added = 0;
  financeState.recurring.forEach((rule) => {
    if (!recurringCovers(rule, month.key)) return;
    const list = month[rule.kind];
    if (list.some((e) => e.seriesId === rule.id)) return;
    const entry = { id: rule.id + "-" + month.key, name: rule.name, value: rule.value, paid: false, seriesId: rule.id };
    if (rule.kind === "fixed") entry.dueDay = rule.dueDay; else entry.category = rule.category;
    entry.entrada = rule.entrada || 0;
    list.push(entry);
    added++;
  });
  return added;
}
// O gasto do mês mais recente foi editado: o próximo mês repete o valor novo.
function syncRecurringFromEntry(entry) {
  const rule = recurringRule(entry.seriesId);
  if (!rule) return;
  rule.name = entry.name;
  rule.value = Number(entry.value) || 0;
  if (rule.kind === "fixed") rule.dueDay = entry.dueDay || 0; else rule.category = entry.category || "";
  rule.entrada = entry.entrada || 0;
}
// Tira regras que já terminaram e que nenhum gasto usa mais (mantém o estado enxuto).
function pruneRecurring() {
  const used = new Set();
  financeState.months.forEach((m) => [...m.fixed, ...m.variable].forEach((e) => { if (e.seriesId) used.add(e.seriesId); }));
  const latest = latestFinanceMonthKey();
  financeState.recurring = financeState.recurring.filter((r) => {
    const last = recurringLastKey(r);
    return used.has(r.id) || !last || last > latest;
  });
}

let repeatEditing = null; // { kind, entryId, monthKey }
function openRepeatModal(kind, entry, month) {
  const f = $("#finRepeatForm");
  if (!f) return;
  repeatEditing = { kind, entryId: entry.id, monthKey: month.key };
  const rule = recurringRule(entry.seriesId);
  const active = rule && (!rule.endKey || rule.endKey > month.key) && (!rule.total || monthDiff(rule.startKey, month.key) + 1 < rule.total);
  $("#finRepeatName").textContent = entry.name || (kind === "fixed" ? "Gasto fixo" : "Gasto variável");
  const mode = !rule ? "none" : rule.total ? "installments" : (active ? "monthly" : "none");
  f.elements.namedItem("mode").value = mode;
  f.elements.namedItem("total").value = rule && rule.total ? rule.total : 10;
  f.elements.namedItem("current").value = rule && rule.total ? Math.max(1, monthDiff(rule.startKey, month.key) + 1) : 1;
  updateRepeatPreview();
  $("#finRepeatBackdrop").classList.remove("hidden");
}
function closeRepeatModal() {
  $("#finRepeatBackdrop")?.classList.add("hidden");
  repeatEditing = null;
}
function updateRepeatPreview() {
  const f = $("#finRepeatForm");
  if (!f || !repeatEditing) return;
  const mode = f.elements.namedItem("mode").value;
  const total = Math.max(2, Math.min(120, Math.round(Number(f.elements.namedItem("total").value) || 0)));
  const current = Math.max(1, Math.min(total, Math.round(Number(f.elements.namedItem("current").value) || 1)));
  $("#finRepeatInstallments").classList.toggle("hidden", mode !== "installments");
  const key = repeatEditing.monthKey;
  const label = (k) => monthLabelFor(k).replace(/^./, (c) => c.toLowerCase());
  $("#finRepeatPreview").textContent = mode === "monthly"
    ? `Entra sozinho em cada mês novo a partir de ${label(addMonthsToKey(key, 1))}, desmarcado como pago. Se o valor mudar, edite no mês mais recente: o seguinte repete o valor novo.`
    : mode === "installments"
      ? (current >= total
        ? "Esta é a última parcela: nada se repete depois deste mês."
        : `Parcela ${current} de ${total} neste mês. As outras ${total - current} entram sozinhas até ${label(addMonthsToKey(key, total - current))}.`)
      : "Fica só neste mês.";
}
function submitRepeat(event) {
  event.preventDefault();
  if (!repeatEditing) return;
  const f = event.currentTarget;
  const month = financeState.months.find((m) => m.key === repeatEditing.monthKey);
  const entry = month && month[repeatEditing.kind].find((e) => e.id === repeatEditing.entryId);
  if (!entry || !isMonthEditable(month)) return closeRepeatModal();
  ensureFinanceExtras();
  const mode = f.elements.namedItem("mode").value;
  let rule = recurringRule(entry.seriesId);
  if (mode === "none") {
    // Para de repetir depois deste mês; os meses anteriores ficam como estão.
    if (rule) rule.endKey = month.key;
    closeRepeatModal();
    saveFinance();
    renderFinance();
    showToast("Este gasto não se repete mais nos próximos meses.");
    return;
  }
  const total = mode === "installments" ? Math.max(2, Math.min(120, Math.round(Number(f.elements.namedItem("total").value) || 0))) : 0;
  const current = mode === "installments" ? Math.max(1, Math.min(total, Math.round(Number(f.elements.namedItem("current").value) || 1))) : 1;
  if (!rule) {
    rule = { id: makeId(), kind: repeatEditing.kind, skip: [] };
    financeState.recurring.push(rule);
    entry.seriesId = rule.id;
  }
  Object.assign(rule, {
    startKey: addMonthsToKey(month.key, -(current - 1)),
    fromKey: rule.fromKey && rule.fromKey < month.key ? rule.fromKey : month.key,
    endKey: "",
    total
  });
  syncRecurringFromEntry(entry);
  financeState.recurring = normalizeRecurring(financeState.recurring);
  closeRepeatModal();
  saveFinance();
  renderFinance();
  showToast(total ? `Parcelado: ${current}/${total} neste mês.` : "Vai se repetir todo mês.");
}
function initRepeatModal() {
  const f = $("#finRepeatForm");
  if (!f) return;
  f.addEventListener("submit", submitRepeat);
  f.addEventListener("change", updateRepeatPreview);
  f.addEventListener("input", updateRepeatPreview);
  $("#finRepeatClose")?.addEventListener("click", closeRepeatModal);
  $("#finRepeatCancel")?.addEventListener("click", closeRepeatModal);
  $("#finRepeatBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeRepeatModal(); });
}

// ---- Finanças · Dívidas ----
// Ficam fora dos meses (como os investimentos): cada dívida guarda quanto falta
// pagar, as parcelas e o histórico de pagamentos. Pagar uma parcela pode marcar
// como pago o gasto fixo de mesmo nome no mês, ou lançá-lo lá.
function normalizeDebts(raw) {
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const money = (v) => Math.max(0, Math.round(num(v) * 100) / 100);
  const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  return (Array.isArray(raw) ? raw : []).map((d) => ({
    id: String((d && d.id) || makeId()),
    name: String((d && d.name) || "").trim().slice(0, 120),
    creditor: String((d && d.creditor) || "").trim().slice(0, 80),
    kind: DEBT_KINDS.includes(d && d.kind) ? d.kind : "Outro",
    original: money(d && d.original),
    balance: money(d && d.balance),
    installment: money(d && d.installment),
    installmentsTotal: Math.max(0, Math.min(600, Math.round(num(d && d.installmentsTotal)))),
    installmentsPaid: Math.max(0, Math.min(600, Math.round(num(d && d.installmentsPaid)))),
    dueDay: normalizeDueDay(d && d.dueDay),
    rate: Math.max(0, Math.min(100, Math.round(num(d && d.rate) * 100) / 100)),
    notes: String((d && d.notes) || "").slice(0, 500),
    payments: (Array.isArray(d && d.payments) ? d.payments : []).map((p) => ({
      id: String((p && p.id) || makeId()),
      date: isoDate(p && p.date),
      value: money(p && p.value),
      counted: Boolean(p && p.counted)
    })).filter((p) => p.date && p.value > 0).slice(-120),
    createdAt: num(d && d.createdAt) || Date.now(),
    closedAt: isoDate(d && d.closedAt)
  })).filter((d) => d.name);
}
function debtRemainingInstallments(d) {
  if (d.closedAt) return 0;
  if (d.installmentsTotal) return Math.max(0, d.installmentsTotal - d.installmentsPaid);
  return d.installment > 0 ? Math.ceil(d.balance / d.installment - 1e-9) : 0;
}
function debtProgress(d) {
  if (d.closedAt) return 100;
  if (d.installmentsTotal) return Math.min(100, Math.round((d.installmentsPaid / d.installmentsTotal) * 100));
  const paid = d.payments.reduce((n, p) => n + p.value, 0);
  const base = d.original || d.balance + paid;
  return base > 0 ? Math.max(0, Math.min(100, Math.round(((base - d.balance) / base) * 100))) : 0;
}
function debtPaidThisMonth(d) {
  const key = financeMonthKeyNow();
  return d.payments.some((p) => financeMonthKeyOfIso(p.date) === key);
}
// Mês da última parcela (conta a deste mês se ainda não foi paga).
function debtPayoffKey(d) {
  const n = debtRemainingInstallments(d);
  if (!n) return "";
  const now = new Date();
  return monthKeyOf(new Date(now.getFullYear(), now.getMonth() + (debtPaidThisMonth(d) ? n : n - 1), 1));
}
// Dias até o vencimento deste mês (negativo = atrasada); null se não se aplica.
function debtDueDays(d) {
  if (!d.dueDay || d.closedAt || debtPaidThisMonth(d)) return null;
  const due = financeDueDate(financeMonthKeyNow(), d.dueDay);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.round((due - now) / 86400000);
}
function debtMatchingFixed(d, month) {
  if (!month) return null;
  const name = d.name.trim().toLowerCase();
  return month.fixed.find((e) => {
    const n = e.name.trim().toLowerCase();
    return n.length >= 4 && (n.includes(name) || name.includes(n));
  }) || null;
}
function debtMonthLabel(key) {
  return key ? monthLabelFor(key).replace(/^./, (c) => c.toLowerCase()) : "";
}
function renderDebts() {
  const wrap = document.getElementById("debtsCard");
  if (!wrap) return;
  ensureFinanceExtras();
  const active = financeState.debts.filter((d) => !d.closedAt);
  const closed = financeState.debts.filter((d) => d.closedAt).sort((a, b) => b.closedAt.localeCompare(a.closedAt));
  const totalBalance = active.reduce((n, d) => n + d.balance, 0);
  const monthly = active.reduce((n, d) => n + d.installment, 0);
  const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
  const income = month ? monthIncome(month) : 0;
  const payoffKeys = active.map(debtPayoffKey);
  const lastPayoff = active.length && payoffKeys.every(Boolean) ? payoffKeys.sort().slice(-1)[0] : "";
  const priority = active.filter((d) => d.rate > 0).sort((a, b) => b.rate - a.rate || b.balance - a.balance)[0];
  // Dívidas que atrasam primeiro, depois as que vencem antes.
  active.sort((a, b) => {
    const da = debtDueDays(a), db = debtDueDays(b);
    return (da === null) - (db === null) || (da ?? 0) - (db ?? 0) || a.name.localeCompare(b.name);
  });

  const item = (d) => {
    const days = debtDueDays(d);
    const paid = debtPaidThisMonth(d);
    let chip = "";
    let state = "";
    if (paid) { chip = "✓ Paga este mês"; state = "paid"; }
    else if (days !== null && days < 0) { chip = `Atrasada há ${-days} ${days === -1 ? "dia" : "dias"}`; state = "late"; }
    else if (days === 0) { chip = "Vence hoje"; state = "soon"; }
    else if (days !== null && days <= 5) { chip = `Vence em ${days} ${days === 1 ? "dia" : "dias"}`; state = "soon"; }
    const progress = debtProgress(d);
    const meta = [
      d.installment ? `Parcela <b>${escapeHtml(formatMoney(d.installment))}</b>` : "",
      d.installmentsTotal ? `${d.installmentsPaid} de ${d.installmentsTotal} pagas` : "",
      d.dueDay ? `vence dia ${d.dueDay}` : "",
      d.rate ? `${String(d.rate).replace(".", ",")}% a.m.` : "",
      debtPayoffKey(d) ? `termina em ${escapeHtml(debtMonthLabel(debtPayoffKey(d)))}` : ""
    ].filter(Boolean);
    return `
      <article class="debt-item ${state}">
        <div class="debt-top">
          <div class="debt-name"><strong>${escapeHtml(d.name)}</strong><small>${[d.kind, d.creditor].filter(Boolean).map(escapeHtml).join(" · ")}</small></div>
          ${chip ? `<span class="debt-chip">${chip}</span>` : ""}
        </div>
        <div class="debt-balance"><span>Falta pagar</span><strong>${escapeHtml(formatMoney(d.balance))}</strong></div>
        <div class="budget-bar debt-bar" role="progressbar" aria-valuenow="${progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Quanto já foi pago"><span style="width:${progress}%"></span></div>
        ${meta.length ? `<p class="debt-meta">${meta.join(" · ")}</p>` : ""}
        <div class="debt-actions">
          <button type="button" class="debt-edit" data-debt-edit="${escapeHtml(d.id)}">Editar</button>
          <button type="button" class="add-row-btn" data-debt-pay="${escapeHtml(d.id)}">${d.installment ? "Pagar parcela" : "Registrar pagamento"}</button>
        </div>
      </article>`;
  };

  wrap.innerHTML = `
    <div class="sheet-head">
      <h3>Dívidas</h3>
      <button type="button" class="add-row-btn" data-debt-new>+ Adicionar</button>
    </div>
    ${active.length ? `
      <div class="debt-summary">
        <div><span>Falta pagar</span><strong>${escapeHtml(formatMoney(totalBalance))}</strong></div>
        <div><span>Parcelas por mês</span><strong>${escapeHtml(formatMoney(monthly))}</strong>${income > 0 && monthly > 0 ? `<small>${Math.round((monthly / income) * 100)}% da renda do mês</small>` : ""}</div>
        <div><span>Livre das dívidas</span><strong>${lastPayoff ? escapeHtml(debtMonthLabel(lastPayoff)) : "—"}</strong>${lastPayoff ? "" : `<small>informe as parcelas para calcular</small>`}</div>
      </div>
      ${priority && active.length > 1 ? `<p class="debt-tip">💡 Se sobrar dinheiro, adiante primeiro <b>${escapeHtml(priority.name)}</b>: com ${String(priority.rate).replace(".", ",")}% ao mês, é a que mais cresce.</p>` : ""}
      <div class="debt-list">${active.map(item).join("")}</div>`
    : `<p class="budget-hint debt-empty">${closed.length ? "Nenhuma dívida em aberto. 🎉" : "Cadastre empréstimos, financiamentos, parcelamentos e cartão para ver quanto falta, o peso das parcelas na renda e quando você fica livre de cada um."}</p>`}
    ${closed.length ? `
      <details class="debt-closed">
        <summary>Quitadas (${closed.length})</summary>
        <ul>${closed.map((d) => `<li><button type="button" class="debt-edit" data-debt-edit="${escapeHtml(d.id)}">${escapeHtml(d.name)}</button><small>quitada em ${escapeHtml(formatDateWithYear(d.closedAt))}</small></li>`).join("")}</ul>
      </details>` : ""}`;
}

let debtEditingId = null;
let debtPayingId = null;
const debtMoneyValue = (value) => (value ? moneyInputDisplay(value).replace(/^R\$\s*/, "") : "");
const debtNumber = (text) => { const v = parseFloat(String(text || "").replace(",", ".")); return Number.isFinite(v) ? v : 0; };

function openDebtModal(debt) {
  const f = $("#debtForm");
  if (!f) return;
  debtEditingId = debt ? debt.id : null;
  $("#debtTitle").textContent = debt ? "Editar dívida" : "Nova dívida";
  const set = (name, value) => { f.elements.namedItem(name).value = value; };
  set("name", debt ? debt.name : "");
  set("kind", debt ? debt.kind : "Empréstimo");
  set("creditor", debt ? debt.creditor : "");
  set("original", debt ? debtMoneyValue(debt.original) : "");
  set("installment", debt ? debtMoneyValue(debt.installment) : "");
  set("installmentsTotal", debt && debt.installmentsTotal ? debt.installmentsTotal : "");
  set("installmentsPaid", debt && debt.installmentsPaid ? debt.installmentsPaid : "");
  set("balance", debt ? debtMoneyValue(debt.balance) : "");
  set("dueDay", debt && debt.dueDay ? debt.dueDay : "");
  set("rate", debt && debt.rate ? String(debt.rate).replace(".", ",") : "");
  set("notes", debt ? debt.notes : "");
  const history = $("#debtPayments");
  const payments = debt ? debt.payments.slice().reverse().slice(0, 12) : [];
  history.classList.toggle("hidden", !payments.length);
  history.innerHTML = payments.length ? `<h4>Pagamentos</h4><ul>${payments.map((p) => `
    <li><span>${escapeHtml(formatDateWithYear(p.date))}</span><b>${escapeHtml(formatMoney(p.value))}</b><button type="button" class="debt-edit" data-debt-undo="${escapeHtml(p.id)}">Desfazer</button></li>`).join("")}</ul>` : "";
  $("#debtDelete").classList.toggle("hidden", !debt);
  $("#debtBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("name").focus(), 30);
}
function closeDebtModal() {
  $("#debtBackdrop")?.classList.add("hidden");
  debtEditingId = null;
}
function debtCheckClosed(d) {
  const done = d.balance <= 0.004 || (d.installmentsTotal > 0 && d.installmentsPaid >= d.installmentsTotal);
  if (done && !d.closedAt) {
    d.balance = 0;
    d.closedAt = today();
    return true;
  }
  if (!done && d.closedAt) d.closedAt = "";
  return false;
}
function submitDebt(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const get = (name) => f.elements.namedItem(name).value;
  const name = get("name").trim();
  if (!name) return;
  const installment = parseMoney(get("installment"));
  const installmentsTotal = Math.max(0, Math.round(debtNumber(get("installmentsTotal"))));
  const installmentsPaid = Math.min(installmentsTotal || 600, Math.max(0, Math.round(debtNumber(get("installmentsPaid")))));
  const original = parseMoney(get("original"));
  let balance = parseMoney(get("balance"));
  if (!get("balance").trim()) {
    balance = installment && installmentsTotal ? installment * (installmentsTotal - installmentsPaid) : original;
  }
  if (!balance && !installment && !(installmentsTotal && installmentsPaid >= installmentsTotal)) {
    alert("Informe quanto falta pagar ou o valor e o número das parcelas.");
    return;
  }
  ensureFinanceExtras();
  let debt = financeState.debts.find((d) => d.id === debtEditingId);
  if (!debt) {
    debt = { id: makeId(), payments: [], createdAt: Date.now(), closedAt: "" };
    financeState.debts.push(debt);
  }
  Object.assign(debt, {
    name, kind: get("kind"), creditor: get("creditor").trim(), original, installment, installmentsTotal, installmentsPaid,
    balance: Math.round(balance * 100) / 100, dueDay: normalizeDueDay(get("dueDay")), rate: debtNumber(get("rate")), notes: get("notes").trim()
  });
  const justClosed = debtCheckClosed(debt);
  financeState.debts = normalizeDebts(financeState.debts);
  saveFinance();
  closeDebtModal();
  renderDebts();
  showToast(justClosed ? `"${name}" está quitada. 🎉` : "Dívida salva.");
}
function deleteDebt() {
  const debt = financeState.debts.find((d) => d.id === debtEditingId);
  if (!debt || !confirm(`Excluir a dívida "${debt.name}" e o histórico de pagamentos? Os gastos já lançados nos meses continuam.`)) return;
  financeState.debts = financeState.debts.filter((d) => d.id !== debt.id);
  saveFinance();
  closeDebtModal();
  renderDebts();
}
function undoDebtPayment(paymentId) {
  const debt = financeState.debts.find((d) => d.id === debtEditingId);
  const payment = debt && debt.payments.find((p) => p.id === paymentId);
  if (!payment || !confirm(`Desfazer o pagamento de ${formatMoney(payment.value)} em ${formatDateWithYear(payment.date)}? Se ele foi lançado em um mês, o gasto continua lá.`)) return;
  debt.payments = debt.payments.filter((p) => p.id !== paymentId);
  debt.balance = Math.round((debt.balance + payment.value) * 100) / 100;
  if (payment.counted) debt.installmentsPaid = Math.max(0, debt.installmentsPaid - 1);
  debtCheckClosed(debt);
  saveFinance();
  renderDebts();
  openDebtModal(debt);
}

// Mês de Finanças onde lançar um pagamento feito em `iso` (se ele existir e
// estiver editável).
function debtMonthFor(iso) {
  const month = financeState.months.find((m) => m.key === financeMonthKeyOfIso(iso));
  return month && isMonthEditable(month) ? month : null;
}
function updateDebtPayFixedOption() {
  const debt = financeState.debts.find((d) => d.id === debtPayingId);
  const f = $("#debtPayForm");
  if (!debt || !f) return;
  const month = debtMonthFor(f.elements.namedItem("date").value);
  const match = debtMatchingFixed(debt, month);
  const row = $("#debtPayFixedRow");
  row.classList.toggle("hidden", !month);
  $("#debtPayFixedLabel").textContent = match
    ? `Marcar "${match.name}" como pago nos gastos fixos de ${debtMonthLabel(month.key)}`
    : `Lançar nos gastos fixos de ${month ? debtMonthLabel(month.key) : "do mês"}`;
}
function openDebtPayModal(debt) {
  const f = $("#debtPayForm");
  if (!f) return;
  debtPayingId = debt.id;
  $("#debtPayTitle").textContent = debt.name;
  const suggested = debt.installment ? Math.min(debt.installment, debt.balance || debt.installment) : debt.balance;
  f.elements.namedItem("value").value = debtMoneyValue(suggested);
  f.elements.namedItem("date").value = today();
  const countRow = $("#debtPayCountRow");
  const counts = Boolean(debt.installment || debt.installmentsTotal);
  countRow.classList.toggle("hidden", !counts);
  f.elements.namedItem("counted").checked = counts;
  $("#debtPayCountLabel").textContent = debt.installmentsTotal
    ? `Conta como parcela (${Math.min(debt.installmentsTotal, debt.installmentsPaid + 1)}ª de ${debt.installmentsTotal})`
    : "Conta como uma parcela";
  f.elements.namedItem("fixed").checked = true;
  updateDebtPayFixedOption();
  $("#debtPayBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("value").focus(), 30);
}
function closeDebtPayModal() {
  $("#debtPayBackdrop")?.classList.add("hidden");
  debtPayingId = null;
}
function submitDebtPay(event) {
  event.preventDefault();
  const debt = financeState.debts.find((d) => d.id === debtPayingId);
  if (!debt) return closeDebtPayModal();
  const f = event.currentTarget;
  const value = parseMoney(f.elements.namedItem("value").value);
  const date = f.elements.namedItem("date").value || today();
  if (!(value > 0)) { alert("Informe o valor pago."); return; }
  const counted = !$("#debtPayCountRow").classList.contains("hidden") && f.elements.namedItem("counted").checked;
  debt.payments.push({ id: makeId(), date, value, counted });
  debt.balance = Math.max(0, Math.round((debt.balance - value) * 100) / 100);
  if (counted) debt.installmentsPaid = Math.min(debt.installmentsTotal || 600, debt.installmentsPaid + 1);
  const month = debtMonthFor(date);
  let launched = "";
  if (month && f.elements.namedItem("fixed").checked) {
    const match = debtMatchingFixed(debt, month);
    if (match) {
      match.paid = true;
      if (!match.value) match.value = value;
      launched = ` "${match.name}" marcado como pago.`;
    } else {
      month.fixed.push({ id: makeId(), name: "Dívida · " + debt.name, value, paid: true, dueDay: debt.dueDay });
      launched = " Lançado nos gastos fixos.";
    }
  }
  const justClosed = debtCheckClosed(debt);
  saveFinance();
  closeDebtPayModal();
  renderFinance();
  showToast(justClosed ? `🎉 "${debt.name}" quitada!${launched}` : `Pagamento de ${formatMoney(value)} registrado.${launched}`);
}

function initDebts() {
  $("#debtsCard")?.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn.dataset.debtNew !== undefined) return openDebtModal(null);
    const find = (id) => financeState.debts.find((d) => d.id === id);
    if (btn.dataset.debtEdit) { const d = find(btn.dataset.debtEdit); if (d) openDebtModal(d); return; }
    if (btn.dataset.debtPay) { const d = find(btn.dataset.debtPay); if (d) openDebtPayModal(d); }
  });
  $("#debtForm")?.addEventListener("submit", submitDebt);
  $("#debtClose")?.addEventListener("click", closeDebtModal);
  $("#debtCancel")?.addEventListener("click", closeDebtModal);
  $("#debtDelete")?.addEventListener("click", deleteDebt);
  $("#debtBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeDebtModal(); });
  $("#debtPayments")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-debt-undo]");
    if (btn) undoDebtPayment(btn.dataset.debtUndo);
  });
  $("#debtPayForm")?.addEventListener("submit", submitDebtPay);
  $("#debtPayForm")?.elements.namedItem("date")?.addEventListener("change", updateDebtPayFixedOption);
  $("#debtPayClose")?.addEventListener("click", closeDebtPayModal);
  $("#debtPayCancel")?.addEventListener("click", closeDebtPayModal);
  $("#debtPayBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeDebtPayModal(); });
}

function renderArchive() {
  const archived = financeArchivedMonths();
  const list = document.getElementById("archiveList");
  list.innerHTML = "";
  if (!archived.length) {
    list.innerHTML = "<p class='archive-empty'>Nenhum mês ainda.</p>";
    return;
  }
  const sorted = [...archived].sort((a, b) => b.key.localeCompare(a.key));
  sorted.forEach((m) => {
    const fixed = sumEntries(m.fixed);
    const variable = sumEntries(m.variable);
    const item = document.createElement("div");
    item.className = "archive-item";
    const main = document.createElement("button");
    main.type = "button";
    main.className = "archive-main";
    if (m.key === financeActiveMonth().key) item.classList.add("is-open");
    main.innerHTML =
      "<span class='archive-month'>" + escapeHtml(m.label) + (m.key === financeMonthKeyNow() ? " · atual" : "") + "</span>" +
      "<span class='archive-nums'>Fixos " + formatMoney(fixed) + " · Variáveis " + formatMoney(variable) + "</span>" +
      "<span class='archive-total'>" + formatMoney(fixed + variable) + "</span>";
    main.addEventListener("click", () => {
      const idx = financeState.months.findIndex((x) => x.key === m.key);
      if (idx >= 0) { financeActiveMonthIndex = idx; financeTab = "plan"; renderFinance(); window.scrollTo({ top: 0 }); }
    });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "archive-del";
    del.title = "Excluir " + m.label;
    del.innerHTML = "&times;";
    del.addEventListener("click", () => deleteFinanceMonth(m.key));
    item.appendChild(main);
    item.appendChild(del);
    list.appendChild(item);
  });
}
/* ========================= FIM ABA FINANCEIRA ========================= */
// ===== Hoje em rotina =====
// A tela Hoje mostra o dia em três blocos (começo, meio e fim do dia). Nos
// dias úteis cada bloco tem horário; no fim de semana os mesmos blocos
// aparecem sem horário. Cada tarefa do dia entra num bloco; as livres ficam em
// "Para encaixar". O estudo fica num quadro à parte.
//
// Nome, ícone e horário dos blocos são da pessoa (botão "Ajustar blocos",
// guardado em userPreferences.routineBlocks). Não existe mais bloco fixo de
// Trabalho: o antigo "trabalho" (dez/2026) conta como o bloco do meio.
//
// A tarefa guarda o bloco em `slot`: "" = automático (pelo horário),
// "livre" = Para encaixar, ou o id do bloco escolhido.
const ROUTINE_DEFAULT_BLOCKS = [
  { id: "manha", name: "Começo do dia", short: "Começo", icon: "☀", start: "04:00", end: "09:00" },
  { id: "tarde", name: "Meio do dia", short: "Meio", icon: "◐", start: "09:00", end: "18:00" },
  { id: "noite", name: "Fim do dia", short: "Fim", icon: "☾", start: "18:00", end: "22:30" }
];
// Fim de semana não tem horário definido: as faixas só servem para sugerir o
// bloco pelo horário da tarefa e não aparecem na tela.
const ROUTINE_WEEKEND_RANGES = { manha: ["00:00", "12:00"], tarde: ["12:00", "18:00"], noite: ["18:00", "24:00"] };
const REPEAT_ROUTINE_TEXT = { daily: "todos os dias", weekly: "toda semana", monthly: "todo mês" };

// O que a pessoa mudou em cada bloco (nome, ícone, início, fim), por id.
function normalizeRoutineBlocks(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = {};
  const hhmm = (v) => (/^\d{2}:\d{2}$/.test(String(v || "")) ? String(v) : "");
  ROUTINE_DEFAULT_BLOCKS.forEach((b) => {
    const r = src[b.id] && typeof src[b.id] === "object" ? src[b.id] : null;
    if (!r) return;
    const item = {};
    const name = String(r.name || "").trim().slice(0, 40);
    const short = String(r.short || "").trim().slice(0, 14);
    const icon = String(r.icon || "").trim().slice(0, 4);
    if (name) item.name = name;
    if (short) item.short = short;
    if (icon) item.icon = icon;
    if (hhmm(r.start)) item.start = hhmm(r.start);
    if (hhmm(r.end)) item.end = hhmm(r.end);
    if (Object.keys(item).length) out[b.id] = item;
  });
  return out;
}
function routineWeekdayBlocks() {
  const custom = normalizeRoutineBlocks(userPreferences && userPreferences.routineBlocks);
  return ROUTINE_DEFAULT_BLOCKS.map((b) => {
    const c = custom[b.id] || {};
    const block = { ...b, ...c };
    if (c.name && !c.short) block.short = c.name.split(/\s+/)[0];
    if (routineMinutes(block.end) <= routineMinutes(block.start)) { block.start = b.start; block.end = b.end; }
    return block;
  });
}

function routineIsWeekend(iso) {
  const day = dateOfIsoSafe(iso || today()).getDay();
  return day === 0 || day === 6;
}
function routineBlocksFor(iso) {
  const blocks = routineWeekdayBlocks();
  if (!routineIsWeekend(iso)) return blocks;
  return blocks.map((b) => ({ ...b, start: ROUTINE_WEEKEND_RANGES[b.id][0], end: ROUTINE_WEEKEND_RANGES[b.id][1], untimed: true }));
}
// O antigo bloco Trabalho virou o bloco do meio do dia.
function routineSlotId(slot) {
  return slot === "trabalho" ? "tarde" : slot;
}
function routineMinutes(hhmm) {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}
function routineBlockRange(block) {
  return block.untimed ? "sem horário" : `${block.start}–${block.end}`;
}

// Sugestão automática: horário dentro de um bloco → esse bloco; o resto fica
// livre.
function suggestTaskSlot({ time, date } = {}) {
  const iso = date || today();
  const blocks = routineBlocksFor(iso);
  if (/^\d{2}:\d{2}$/.test(time || "")) {
    const t = routineMinutes(time);
    const block = blocks.find((b) => t >= routineMinutes(b.start) && t < routineMinutes(b.end));
    if (block) return { id: block.id, why: "pelo horário " + time };
    return { id: "livre", why: `o horário ${time} fica fora dos blocos` };
  }
  return { id: "livre", why: "" };
}
// Bloco em que a tarefa aparece no dia `iso`. Um bloco desconhecido manda a
// tarefa para Para encaixar.
function resolveTaskSlot(task, iso) {
  const day = iso || task.date || today();
  if (task.slot === "livre") return "livre";
  const slot = routineSlotId(task.slot);
  if (slot) return routineBlocksFor(day).some((b) => b.id === slot) ? slot : "livre";
  return suggestTaskSlot({ time: task.time, date: day }).id;
}

function routineStartOfToday() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
// Concluída hoje e era do dia: continua no bloco, riscada.
function routineDoneToday(task) {
  if (!task.done || !(task.completedAt >= routineStartOfToday())) return false;
  return task.date === today() || task.lastBucket === "Hoje";
}
// Concluídas no fim; depois a ordem arrastada; o que nunca foi arrastado vai
// depois, pelo horário.
function routineTaskSort(a, b) {
  const pos = (t) => (Number.isFinite(t.routineOrder) ? t.routineOrder : Infinity);
  return Number(a.done) - Number(b.done) || (pos(a) - pos(b) || 0) || (a.time || "99:99").localeCompare(b.time || "99:99");
}

function routineUsesLayout() {
  return currentView === "today" && currentFilter === "all";
}

// Bloco da hora atual (ou o próximo). Só nos dias úteis, que têm horário.
function routineCurrentBlock(blocks) {
  if (blocks.some((b) => b.untimed)) return null;
  const now = new Date();
  const n = now.getHours() * 60 + now.getMinutes();
  const hit = blocks.find((b) => n >= routineMinutes(b.start) && n < routineMinutes(b.end));
  if (hit) return { id: hit.id, label: "agora" };
  const next = blocks.find((b) => routineMinutes(b.start) > n);
  return next ? { id: next.id, label: "a seguir" } : null;
}

function renderRoutineToday(container) {
  const iso = today();
  const blocks = routineBlocksFor(iso);
  const current = routineCurrentBlock(blocks);
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const dayTasks = tasks.filter((t) => isTodayTask(t) || routineDoneToday(t));
  const bySlot = new Map([["livre", []]].concat(blocks.map((b) => [b.id, []])));
  dayTasks.forEach((t) => bySlot.get(resolveTaskSlot(t, iso)).push(t));
  const grid = document.createElement("div");
  grid.className = "rt-grid";
  const timeline = document.createElement("div");
  timeline.className = "rt-timeline";
  const side = document.createElement("div");
  side.className = "rt-side";
  grid.append(timeline, side);

  blocks.forEach((block) => {
    const blockTasks = bySlot.get(block.id).sort(routineTaskSort);
    const total = blockTasks.length;
    const done = blockTasks.filter((t) => t.done).length;
    const isNow = current && current.id === block.id;
    const past = !block.untimed && nowMin >= routineMinutes(block.end);

    const el = document.createElement("section");
    el.className = `rt-block rt-${block.id}${isNow ? " is-now" : ""}${past ? " is-past" : ""}`;
    el.dataset.block = block.id;
    el.innerHTML = `
      <div class="rt-when">${block.untimed ? "" : `${block.start}<small>${block.end}</small>`}</div>
      <div class="rt-card">
        <header class="rt-head">
          <span class="rt-dot" aria-hidden="true">${block.icon}</span>
          <div class="rt-title"><h3>${escapeHtml(block.name)}${isNow ? `<span class="rt-pill">${current.label}</span>` : ""}</h3>
            <small>${block.untimed ? "Fim de semana" : escapeHtml(routineBlockRange(block))}</small></div>
          <span class="rt-count">${done}/${total}</span>
        </header>
        <div class="rt-body"></div>
        <button type="button" class="rt-add" data-rt-add="${block.id}">+ Adicionar em ${escapeHtml(block.short)}</button>
      </div>`;
    const body = el.querySelector(".rt-body");

    // Tarefas marcadas neste bloco, na ordem combinada.
    blockTasks.map((task) => ({ task })).sort(routineMixedSort).forEach((e) => body.appendChild(buildTaskNode(e.task)));
    if (!total && !body.children.length) body.insertAdjacentHTML("beforeend", `<p class="rt-empty">Nada neste bloco hoje.</p>`);
    timeline.appendChild(el);
  });

  timeline.insertAdjacentHTML("beforeend", `<p class="rt-config"><button type="button" class="rt-mini" data-rt-config>⚙ Ajustar blocos do dia</button></p>`);
  side.appendChild(routineStudyPanel(iso));
  side.appendChild(routineLoosePanel(bySlot.get("livre").sort(routineTaskSort), blocks));
  container.appendChild(grid);
}

// ---- Ajustar blocos: nome, ícone e horário (dias úteis) ----
function openRoutineBlocksDialog() {
  const blocks = routineWeekdayBlocks();
  const body = blocks.map((b, i) => `
    <fieldset class="rt-config-row">
      <legend>Bloco ${i + 1}</legend>
      ${appField("Nome", `<input name="name_${b.id}" maxlength="40" required value="${escapeHtml(b.name)}">`)}
      ${appField("Ícone", `<input name="icon_${b.id}" maxlength="4" value="${escapeHtml(b.icon)}">`)}
      ${appField("Começa", `<input type="time" name="start_${b.id}" required value="${escapeHtml(b.start)}">`)}
      ${appField("Termina", `<input type="time" name="end_${b.id}" required value="${escapeHtml(b.end)}">`)}
    </fieldset>`).join("") +
    `<p class="an-hint">Os horários valem para os dias úteis. No fim de semana os mesmos blocos aparecem sem horário.</p>`;
  appOpenDialog("Blocos do dia", body, (form) => {
    const next = {};
    for (const b of ROUTINE_DEFAULT_BLOCKS) {
      const start = appVal(form, "start_" + b.id), end = appVal(form, "end_" + b.id);
      if (routineMinutes(end) <= routineMinutes(start)) { showToast(`O bloco "${appVal(form, "name_" + b.id)}" precisa terminar depois de começar.`); return false; }
      next[b.id] = { name: appVal(form, "name_" + b.id), icon: appVal(form, "icon_" + b.id), start, end };
    }
    userPreferences.routineBlocks = normalizeRoutineBlocks(next);
    savePreferences();
    render();
    showToast("Blocos do dia atualizados");
    return true;
  }, { extra: `<button type="button" class="secondary-button" data-rt-config-reset>Voltar ao padrão</button>` });
}

// ---- Ordem dentro do bloco (Hoje e Próximos dias) ----
// Uma entrada é `{ task }`; a referência "t:id" serve para achá-la de novo
// depois de mudar o dia ou o bloco. A ordem fica em `routineOrder`.
function routineMixedSort(a, b) {
  const pos = (e) => (Number.isFinite(e.task.routineOrder) ? e.task.routineOrder : Infinity);
  return Number(a.task.done) - Number(b.task.done) || (pos(a) - pos(b) || 0) || (a.task.time || "99:99").localeCompare(b.task.time || "99:99");
}
// Tudo o que está no bloco `slot` do dia `iso`, na ordem da tela.
function routineEntriesIn(iso, slot) {
  const isToday = iso === today();
  return tasks.filter((t) => (isToday ? isTodayTask(t) || routineDoneToday(t) : weekPlanTaskDay(t) === iso) && resolveTaskSlot(t, iso) === slot)
    .map((task) => ({ task })).sort(routineMixedSort);
}
// Põe a tarefa `ref` antes/depois de `targetRef` (sem alvo: no fim das que
// faltam) e numera o bloco de novo.
function renumberRoutineEntries(iso, slot, ref, targetRef, after) {
  const all = routineEntriesIn(iso, slot);
  const dragged = all.find((e) => "t:" + e.task.id === ref);
  if (!dragged) return;
  const scope = all.filter((e) => e !== dragged);
  const target = targetRef ? scope.findIndex((e) => "t:" + e.task.id === targetRef) : -1;
  const at = target >= 0 ? target + (after ? 1 : 0) : scope.filter((e) => !e.task.done).length;
  scope.splice(at, 0, dragged);
  scope.forEach((e, i) => { e.task.routineOrder = i + 1; });
}


function routineStudyPanel(iso) {
  const panel = document.createElement("section");
  panel.className = "rt-study";
  panel.setAttribute("aria-label", "Estudo de hoje");
  panel.innerHTML = `
    <header class="rt-head">
      <span class="rt-dot" aria-hidden="true">✎</span>
      <div class="rt-title"><h3>Estudo de hoje</h3><small>Sugestões do edital</small></div>
    </header>
    <div class="rt-study-body">${estTodayPanelHtml(iso)}</div>
    <footer class="rt-study-foot"><span></span><button type="button" class="rt-mini" data-rt-studies>Abrir Meu dia ›</button></footer>`;
  return panel;
}

function routineLoosePanel(list, blocks) {
  const panel = document.createElement("section");
  panel.className = "rt-loose";
  panel.innerHTML = `
    <header><h3>Para encaixar</h3><small>Tarefas livres, sem momento certo no dia. Um toque manda para um bloco.</small></header>
    <div class="rt-loose-list"></div>`;
  const box = panel.querySelector(".rt-loose-list");
  if (!list.length) box.innerHTML = `<p class="rt-empty">Tudo no seu lugar.</p>`;
  list.forEach((t) => {
    const row = document.createElement("div");
    row.className = "rt-loose-item";
    row.appendChild(buildTaskNode(t));
    if (!t.done) {
      row.insertAdjacentHTML("beforeend", `<div class="rt-chips">${blocks.map((b) =>
        `<button type="button" class="rt-${b.id}" data-rt-move="${escapeHtml(t.id)}" data-rt-to="${b.id}" aria-label="Mover para ${escapeHtml(b.name)}">${escapeHtml(b.short)}</button>`).join("")}</div>`);
    }
    box.appendChild(row);
  });
  return panel;
}

// ---- Arrastar para mudar a ordem ----
// Tarefa solta sobre outra tarefa: entra antes/depois dela (no bloco dela, se
// vier de outro). Solta no espaço vazio de um bloco (ou em Para encaixar): vai
// para o fim dele. A ordem fica em `routineOrder`, numerada de novo no bloco
// junto com o estudo marcado nele (ver renumberRoutineEntries).
function reorderRoutineTask(draggedId, targetId, after, toSlot) {
  const iso = today();
  const dragged = tasks.find((t) => t.id === draggedId);
  const target = targetId ? tasks.find((t) => t.id === targetId) : null;
  if (!dragged || (targetId && !target) || dragged === target) return;
  const slot = target ? resolveTaskSlot(target, iso) : toSlot;
  if (!slot) return;
  const moved = resolveTaskSlot(dragged, iso) !== slot;
  if (moved) dragged.slot = slot;
  renumberRoutineEntries(iso, slot, "t:" + draggedId, target ? "t:" + targetId : null, after);
  save();
  render();
  if (moved) {
    const block = routineBlocksFor(iso).find((b) => b.id === slot);
    showToast(`"${dragged.title}" foi para ${block ? block.name : "Para encaixar"}`);
  }
}

// Área de soltar (bloco ou Para encaixar) sob um elemento, para a tarefa.
function routineDropZone(el) {
  const zone = el && el.closest && el.closest(".rt-block, .rt-loose");
  if (!zone) return null;
  return { el: zone, slot: zone.classList.contains("rt-loose") ? "livre" : zone.dataset.block };
}
function clearRoutineDropMarks() {
  $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
}
function initRoutineDrag(list) {
  // Tarefas: o soltar sobre outra tarefa é tratado em buildTaskNode; aqui só o
  // espaço vazio dos blocos.
  list.addEventListener("dragover", (event) => {
    if (!routineUsesLayout()) return;
    if (!listDragTaskId) return;
    if (event.target.closest(".task-item")) {
      $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
      return;
    }
    const zone = routineDropZone(event.target);
    if (!zone) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    clearRoutineDropMarks();
    zone.el.classList.add("rt-drop-zone");
  });
  list.addEventListener("dragleave", (event) => {
    if (!list.contains(event.relatedTarget)) clearRoutineDropMarks();
  });
  list.addEventListener("drop", (event) => {
    if (!routineUsesLayout()) return;
    if (event.target.closest(".task-item")) return;
    const zone = routineDropZone(event.target);
    clearRoutineDropMarks();
    const id = listDragTaskId || event.dataTransfer.getData("text/plain");
    if (!zone || !id) return;
    event.preventDefault();
    reorderRoutineTask(id, null, false, zone.slot);
  });

}

function initRoutineToday() {
  $("#anpdDialog")?.addEventListener("click", (event) => {
    if (!event.target.closest("[data-rt-config-reset]")) return;
    userPreferences.routineBlocks = {};
    savePreferences();
    appCloseDialog();
    render();
    showToast("Blocos do dia de volta ao padrão");
  });
  const list = $("#taskList");
  if (!list) return;
  initRoutineDrag(list);
  initWeekPlan(list);
  list.addEventListener("click", (event) => {
    const move = event.target.closest("[data-rt-move]");
    if (move) {
      const task = tasks.find((t) => t.id === move.dataset.rtMove);
      if (!task) return;
      task.slot = move.dataset.rtTo;
      save();
      render();
      const block = routineBlocksFor(today()).find((b) => b.id === task.slot);
      showToast(`"${task.title}" foi para ${block ? block.name : "o bloco"}`);
      return;
    }
    if (event.target.closest("[data-rt-config]")) { openRoutineBlocksDialog(); return; }
    const add = event.target.closest("[data-rt-add]");
    if (add) { openTaskModal(null, { slot: add.dataset.rtAdd }); return; }
    if (event.target.closest("[data-rt-studies]")) {
      currentView = "studies";
      studiesTab = "dia";
      render();
    }
  });
}

// ---- "Onde entra no seu dia?" no modal de tarefa ----
let taskSlotTouched = false;
let taskSlotChoice = "";

function paintTaskSlotPicker() {
  const box = $("#taskSlotOptions");
  if (!box) return;
  const date = $("#taskDate").value || today();
  const blocks = routineBlocksFor(date);
  const suggestion = suggestTaskSlot({ time: $("#taskTime").value, date });
  const options = blocks.map((b) => b.id).concat("livre");
  if (!taskSlotTouched || !options.includes(taskSlotChoice)) taskSlotChoice = suggestion.id;
  box.innerHTML = blocks.map((b) => ({ id: b.id, name: b.short, icon: b.icon, range: routineBlockRange(b) }))
    .concat([{ id: "livre", name: "Livre", icon: "◌", range: "Para encaixar" }])
    .map((o) => `
      <label class="slot-option rt-${o.id}">
        <input type="radio" name="taskSlot" value="${o.id}" ${o.id === taskSlotChoice ? "checked" : ""}>
        <span><i aria-hidden="true">${o.icon}</i>${escapeHtml(o.name)}<small>${escapeHtml(o.range)}</small></span>
      </label>`).join("");
  const block = blocks.find((b) => b.id === taskSlotChoice);
  const repeat = REPEAT_ROUTINE_TEXT[$("#taskRepeat").value];
  const text = block
    ? `Entra no bloco <b>${escapeHtml(block.name)}</b>${block.untimed ? "" : ` (${escapeHtml(routineBlockRange(block))})`}${repeat ? ` e passa a fazer parte dessa rotina ${repeat}` : ""}.`
    : `Fica em <b>Para encaixar</b>, sem momento certo. Quando quiser, um toque manda para um bloco.`;
  const why = !taskSlotTouched && suggestion.why ? `<span class="slot-why">✦ Sugerido ${escapeHtml(suggestion.why)}.</span> ` : "";
  $("#taskSlotHint").innerHTML = why + text;
}
function resetTaskSlotPicker(task, preset) {
  taskSlotTouched = Boolean((task && task.slot) || (preset && preset.slot));
  taskSlotChoice = routineSlotId((preset && preset.slot) || (task && task.slot) || "");
  paintTaskSlotPicker();
}
// Valor gravado na tarefa: automático enquanto a pessoa não escolher.
function taskSlotValue() {
  return taskSlotTouched ? taskSlotChoice : "";
}
function initTaskSlotPicker() {
  $("#taskSlotOptions")?.addEventListener("change", (event) => {
    if (event.target.name !== "taskSlot") return;
    taskSlotChoice = event.target.value;
    taskSlotTouched = true;
    paintTaskSlotPicker();
  });
  ["#taskDate", "#taskTime", "#taskBucket", "#taskRepeat"].forEach((sel) => {
    $(sel)?.addEventListener("input", paintTaskSlotPicker);
    $(sel)?.addEventListener("change", paintTaskSlotPicker);
  });
}
// ===== Próximos dias: planejar a semana num quadro =====
// A tela mostra amanhã e os 6 dias seguintes lado a lado, como colunas de um
// quadro (no celular, desliza para o lado). Cada dia tem os blocos da rotina
// (os mesmos da tela Hoje) com as tarefas marcadas, as repetidas que ainda vão
// nascer (só para ver) e os estudos daquele dia, encaixados pelo horário. No
// topo de cada dia ficam as contas que vencem e os lembretes das Listas; no
// cabeçalho, uma barra mostra quanto o dia está cheio. Arrastar uma tarefa
// para um bloco de um dia grava a data e o bloco. Soltar sobre outra tarefa
// do bloco muda a ordem.
const WEEK_PLAN_DAYS = 7;
// Listas que só dizem "quando": ao ganhar uma data viram "Esta Semana" (a data
// passa a mandar); as listas da pessoa (Trabalho, Casa…) ficam como estão.
const WEEK_PLAN_TIME_BUCKETS = ["Hoje", "Amanhã", "Depois de Amanhã"];

function weekPlanUsesLayout() {
  return currentView === "week" && currentFilter === "all";
}
function weekPlanDays() {
  return Array.from({ length: WEEK_PLAN_DAYS }, (_, i) => inDays(i + 1));
}

// Dia em que a tarefa aparece no plano ("" = sem dia ou atrasada, fica fora
// do quadro; null = fora do plano).
// "Amanhã"/"Depois de Amanhã" sem data contam como esses dias.
function weekPlanTaskDay(task) {
  if (task.done) return null;
  if (task.date) {
    if (task.date < today()) return "";
    return task.date > today() ? task.date : null;
  }
  if (task.bucket === "Amanhã") return inDays(1);
  if (task.bucket === "Depois de Amanhã") return inDays(2);
  return task.bucket === "Hoje" || task.bucket === "Feito!" ? null : "";
}

// Ocorrências futuras de tarefas repetidas (a próxima só nasce ao concluir a
// atual), para a semana mostrar a rotina completa.
function weekPlanRepeats(days) {
  const first = days[0];
  const last = days[days.length - 1];
  const out = [];
  tasks.forEach((task) => {
    if (task.done || !task.date || !["daily", "weekly", "monthly"].includes(task.repeat)) return;
    let d = task.date;
    for (let guard = 0; guard < 400; guard++) {
      d = nextRecurrenceDate(d, task.repeat);
      if (!d || d > last) break;
      if (d >= first) out.push({ task, date: d });
    }
  });
  return out;
}

// O que mais acontece no dia, além das tarefas: estudos (por bloco do dia),
// contas que vencem e lembretes das Listas.
function weekPlanExtras(iso) {
  // Datas do radar de concursos.
  const contests = estUpcomingDates().filter((d) => d.date === iso);
  const bills = [];
  const keys = new Set([financeMonthKeyOfIso(iso), previousMonthKeyOf(financeMonthKeyOfIso(iso))]);
  financeState.months.filter((m) => keys.has(m.key)).forEach((m) => m.fixed.forEach((e) => {
    if (!e.dueDay || e.paid) return;
    if (toIsoDate(financeDueDate(m.key, e.dueDay)) === iso && !bills.some((x) => x.name === e.name)) bills.push(e);
  }));
  const reminders = listsState.items.filter((i) => !i.done && i.remindOn === iso);
  return { contests, bills, reminders };
}
function weekPlanLoadLabel(n) {
  if (!n) return "livre";
  if (n <= 3) return "leve";
  if (n <= 6) return "equilibrado";
  return "cheio";
}

// Tudo o que cada dia tem, por bloco ("livre" = Qualquer hora). Usado pela tela
// e pelos números. Cada bloco guarda as tarefas (`{ task }`), já na ordem.
function weekPlanData() {
  const days = weekPlanDays();
  const plan = new Map(days.map((iso) => [iso, {
    iso,
    blocks: routineBlocksFor(iso),
    bySlot: new Map([["livre", []]].concat(routineBlocksFor(iso).map((b) => [b.id, []]))),
    repeats: new Map()
  }]));
  tasks.forEach((task) => {
    const day = weekPlanTaskDay(task);
    if (day && plan.has(day)) plan.get(day).bySlot.get(resolveTaskSlot(task, day)).push({ task });
  });
  weekPlanRepeats(days).forEach(({ task, date }) => {
    const slot = resolveTaskSlot(task, date);
    const day = plan.get(date);
    if (!day.repeats.has(slot)) day.repeats.set(slot, []);
    day.repeats.get(slot).push(task);
  });
  plan.forEach((day) => {
    day.bySlot.forEach((list) => list.sort(routineMixedSort));
    day.extras = weekPlanExtras(day.iso);
    day.load = [...day.bySlot.values()].reduce((n, l) => n + l.length, 0)
      + [...day.repeats.values()].reduce((n, l) => n + l.length, 0);
  });
  return { days, plan };
}

function weekPlanDayName(iso) {
  if (iso === inDays(1)) return "Amanhã";
  return new Intl.DateTimeFormat("pt-BR", { weekday: "long" }).format(dateOfIsoSafe(iso)).replace("-feira", "");
}
function weekPlanDayDate(iso) {
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" }).format(dateOfIsoSafe(iso)).replace(".", "");
}

function weekPlanTaskHtml(task) {
  const list = task.bucket && !["Esta Semana", "Caixa de entrada", ...WEEK_PLAN_TIME_BUCKETS].includes(task.bucket) ? task.bucket : "";
  const late = task.date && task.date < today() ? `<small class="wp-late">atrasada · ${escapeHtml(formatDate(task.date))}</small>` : "";
  return `<div class="wp-task${task.priority === "high" ? " is-high" : ""}" draggable="true" data-wp-task="${escapeHtml(task.id)}">
    <button type="button" class="wp-check" data-wp-check="${escapeHtml(task.id)}" aria-label="Concluir tarefa"></button>
    <button type="button" class="wp-name" data-wp-open="${escapeHtml(task.id)}">${task.time ? `<span class="sp-time">${escapeHtml(task.time)}</span>` : ""}${escapeHtml(task.title)}</button>
    ${list ? `<small>${escapeHtml(list)}</small>` : ""}${late}
  </div>`;
}

// Um bloco do dia. Vazio, vira uma linha só ("livre"), para o dia ficar curto.
function weekPlanBlockHtml(iso, id, icon, name, entries, repeats, extra = "") {
  const n = entries.length + repeats.length + (extra.match(/class="wp-study[ "]/g) || []).length;
  const rows = entries.map((e) => weekPlanTaskHtml(e.task)).join("");
  const reps = repeats.length ? `<p class="wp-reps" title="Repetidas: a de cada dia nasce quando você conclui a anterior">↻ ${repeats.map((t) => escapeHtml((t.time ? t.time + " " : "") + t.title)).join(" · ")}</p>` : "";
  return `<div class="wp-block rt-${id}${n ? "" : " is-empty"}" data-wp-zone="${iso}|${id}">
    <div class="wp-block-head"><span aria-hidden="true">${icon}</span> <b>${escapeHtml(name)}</b><span class="wp-block-n">${n ? n : "livre"}</span></div>
    ${rows}${extra}${reps}
  </div>`;
}

function renderWeekPlan(container) {
  const { days, plan } = weekPlanData();
  const max = Math.max(7, ...days.map((iso) => plan.get(iso).load));
  const root = document.createElement("div");
  root.className = "wp";

  const grid = document.createElement("div");
  grid.className = "wp-days";
  grid.setAttribute("aria-label", "Os próximos 7 dias");
  days.forEach((iso) => {
    const day = plan.get(iso);
    const weekend = routineIsWeekend(iso);
    const label = weekPlanLoadLabel(day.load);
    const { contests, bills, reminders } = day.extras;
    const flags = bills.map((e) => `<span class="wp-flag is-bill" title="Conta que vence neste dia">💸 ${escapeHtml(e.name || "Conta")}${e.value ? " · " + escapeHtml(formatMoney(e.value)) : ""}</span>`)
      .concat(contests.map((d) => `<span class="wp-flag is-list" title="Radar de concursos">📚 ${escapeHtml(d.label)}</span>`)).concat(reminders.map((i) => `<span class="wp-flag is-list" title="Lembrete das Listas">🔔 ${escapeHtml(i.name)}</span>`)).join("");
    grid.insertAdjacentHTML("beforeend", `
      <section class="wp-day is-${label}${weekend ? " is-weekend" : ""}" id="wp-${iso}" data-wp-day="${iso}">
        <header class="wp-day-head">
          <div class="wp-day-title"><h3>${escapeHtml(weekPlanDayName(iso))}</h3><small>${escapeHtml(weekPlanDayDate(iso))}</small></div>
          <button type="button" class="wp-add" data-wp-add="${iso}" aria-label="Nova tarefa para ${escapeHtml(weekPlanDayName(iso))}" title="Nova tarefa neste dia">+</button>
        </header>
        <div class="wp-day-load" aria-label="${plural(day.load, "item", "itens")}, ${label}"><span class="wp-day-bar"><i style="width:${Math.max(day.load ? 8 : 0, Math.round((day.load / max) * 100))}%"></i></span><span class="wp-load">${day.load ? day.load + " · " : ""}${label}</span></div>
        ${flags ? `<div class="wp-flags">${flags}</div>` : ""}
        ${day.blocks.map((b) => weekPlanBlockHtml(iso, b.id, b.icon, b.short, day.bySlot.get(b.id), day.repeats.get(b.id) || [])).join("")}
        ${weekPlanBlockHtml(iso, "livre", "◌", "Qualquer hora", day.bySlot.get("livre"), day.repeats.get("livre") || [])}
      </section>`);
  });
  root.appendChild(grid);
  container.appendChild(root);
}

// Soltar a tarefa num bloco de um dia (data + bloco).
function planTaskTo(taskId, zone) {
  placeInWeekPlan("t:" + taskId, zone);
}

// Soltar no plano uma tarefa (`ref` "t:id") no bloco `zone` ("dia|bloco").
// Sobre outra tarefa (`targetRef`), entra antes/depois dela; no espaço vazio do
// bloco, vai para o fim. A ordem vale para o bloco daquele dia e continua
// quando o dia vira Hoje.
function placeInWeekPlan(ref, zone, targetRef = null, after = false) {
  const [iso, slot] = String(zone || "").split("|");
  if (!iso || !slot || ref === targetRef || !ref.startsWith("t:")) return;
  const task = tasks.find((t) => t.id === ref.slice(2));
  if (!task) return;
  const moved = weekPlanTaskDay(task) !== iso || resolveTaskSlot(task, iso) !== slot;
  if (moved) {
    task.date = iso;
    if (WEEK_PLAN_TIME_BUCKETS.includes(task.bucket)) task.bucket = "Esta Semana";
    // Guarda o bloco só quando a sugestão automática não daria o mesmo.
    task.slot = "";
    if (resolveTaskSlot(task, iso) !== slot) task.slot = slot;
  }
  if (!moved && !targetRef) return;
  renumberRoutineEntries(iso, slot, ref, targetRef, after);
  save();
  render();
  if (moved) {
    const block = routineBlocksFor(iso).find((b) => b.id === slot);
    showToast(`"${task.title}" → ${weekPlanDayName(iso)}, ${block ? block.short : "qualquer hora"}`);
  }
}

function initWeekPlan(list) {
  // O que está sendo arrastado: "t:id" (tarefa).
  let dragRef = null;
  const ROW = "[data-wp-task]";
  const rowRef = (row) => "t:" + row.dataset.wpTask;
  const zoneOf = (el) => (el && el.closest ? el.closest("[data-wp-zone]") : null);
  const clearMarks = () => {
    $$(".wp-drop").forEach((n) => n.classList.remove("wp-drop"));
    $$(".wp .drop-before, .wp .drop-after").forEach((n) => n.classList.remove("drop-before", "drop-after"));
  };
  // Onde a entrada cairia: o bloco e, sobre outra entrada do bloco, antes ou
  // depois dela (pela metade da linha).
  const dropAt = (el, clientY, ref) => {
    const zone = zoneOf(el);
    if (!zone) return null;
    const row = el.closest(ROW);
    if (!row || rowRef(row) === ref) return { zone, row: null, after: false };
    const rect = row.getBoundingClientRect();
    return { zone, row, after: clientY - rect.top > rect.height / 2 };
  };
  const mark = (d) => {
    clearMarks();
    if (!d) return;
    d.zone.classList.add("wp-drop");
    if (d.row) d.row.classList.add(d.after ? "drop-after" : "drop-before");
  };
  const commit = (ref, d) => {
    if (!d) return;
    placeInWeekPlan(ref, d.zone.dataset.wpZone, d.row ? rowRef(d.row) : null, d.after);
  };

  list.addEventListener("click", (event) => {
    if (!weekPlanUsesLayout()) return;
    const check = event.target.closest("[data-wp-check]");
    if (check) { toggleTask(check.dataset.wpCheck); return; }
    const open = event.target.closest("[data-wp-open]");
    if (open) { const task = tasks.find((t) => t.id === open.dataset.wpOpen); if (task) openTaskModal(task); return; }
    const add = event.target.closest("[data-wp-add]");
    if (add) { openTaskModal(null, { date: add.dataset.wpAdd }); return; }
  });

  list.addEventListener("dragstart", (event) => {
    const row = event.target.closest && event.target.closest(ROW);
    if (!row || !weekPlanUsesLayout()) return;
    dragRef = rowRef(row);
    row.classList.add("dragging");
    event.dataTransfer.setData("application/x-ritmo-plan", dragRef);
    event.dataTransfer.effectAllowed = "move";
  });
  list.addEventListener("dragover", (event) => {
    if (!dragRef) return;
    const d = dropAt(event.target, event.clientY, dragRef);
    if (!d) { clearMarks(); return; }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    mark(d);
  });
  list.addEventListener("drop", (event) => {
    if (!dragRef) return;
    const d = dropAt(event.target, event.clientY, dragRef);
    const ref = dragRef;
    dragRef = null;
    clearMarks();
    if (!d) return;
    event.preventDefault();
    commit(ref, d);
  });
  list.addEventListener("dragend", () => {
    $$(".wp .dragging").forEach((n) => n.classList.remove("dragging"));
    dragRef = null;
    clearMarks();
  });

  // Toque (celular/tablet).
  let touch = null;
  list.addEventListener("touchstart", (event) => {
    const row = weekPlanUsesLayout() && event.touches.length === 1 && event.target.closest(ROW);
    touch = row ? { row, ref: rowRef(row), x: event.touches[0].clientX, y: event.touches[0].clientY, dragging: false, ghost: null, drop: null } : null;
  }, { passive: true });
  list.addEventListener("touchmove", (event) => {
    if (!touch || event.touches.length !== 1) return;
    const p = event.touches[0];
    if (!touch.dragging) {
      if (Math.abs(p.clientX - touch.x) < 12 && Math.abs(p.clientY - touch.y) < 12) return;
      touch.dragging = true;
      touch.row.classList.add("dragging");
      touch.ghost = document.createElement("div");
      touch.ghost.className = "touch-drag-ghost";
      touch.ghost.textContent = (touch.row.querySelector(".wp-name, .sp-title") || touch.row).textContent.trim();
      document.body.appendChild(touch.ghost);
    }
    touch.ghost.style.left = p.clientX + "px";
    touch.ghost.style.top = p.clientY + "px";
    touch.drop = dropAt(document.elementFromPoint(p.clientX, p.clientY), p.clientY, touch.ref);
    mark(touch.drop);
  }, { passive: true });
  const endTouch = (ok) => {
    if (!touch) return;
    const t = touch;
    touch = null;
    if (!t.dragging) return;
    t.row.classList.remove("dragging");
    t.ghost?.remove();
    clearMarks();
    if (ok) commit(t.ref, t.drop);
  };
  list.addEventListener("touchend", () => endTouch(true));
  list.addEventListener("touchcancel", () => endTouch(false));
}

function formatFullDate(isoStr) {
  if (!isoStr) return "";
  const parts = isoStr.split("-").map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" }).format(d);
}

function formatDate(value) {
  if (!value) return "";
  if (value === today()) return "Hoje";
  if (value === inDays(1)) return "Amanhã";
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" }).format(new Date(value + "T12:00:00"));
}

function formatRepeat(value) {
  return ({ daily: "Repete diariamente", weekly: "Repete semanalmente", monthly: "Repete mensalmente" })[value] || "";
}

// Quando a tarefa tem uma data explícita (ex.: agendada pelo calendário),
// a data manda — mesmo que o campo "bucket" ainda diga "Hoje" por padrão.
function isTodayTask(task) {
  if (task.done) return false;
  if (task.date) return task.date === today();
  return task.bucket === "Hoje";
}

// ---- Atrasadas em Hoje ----
// Tarefa com data que passou sem ser feita não muda de dia sozinha: aparece
// no topo de Hoje, em "Atrasadas", até ser feita ou trazida para hoje (ou
// mandada para outro dia no "Fechar o dia"). Respeita o filtro "Alta
// prioridade" da tela; a lista completa (revisão da semana, avisos) é
// overdueTasks(), em 22-preferencias-resumos.js.
function overdueTasksInView() {
  return overdueTasks().filter((t) => currentFilter !== "high" || t.priority === "high");
}
function bringTasksToToday(ids) {
  const now = today();
  let moved = 0;
  tasks.forEach((t) => {
    if (!ids.includes(t.id) || t.done || !t.date || t.date >= now) return;
    t.date = now;
    moved++;
  });
  if (!moved) return 0;
  save();
  render();
  showToast(moved === 1 ? "Tarefa trazida para hoje." : `${moved} tarefas trazidas para hoje.`);
  return moved;
}
function renderOverdueTasks(container) {
  if (currentView !== "today" || currentFilter === "done") return;
  const list = overdueTasksInView();
  if (!list.length) return;
  const section = document.createElement("div");
  section.className = "day-studies-block overdue-block";
  section.innerHTML = `<div class="day-studies-head"><span aria-hidden="true">⏰</span> <strong>Atrasadas</strong><span class="overdue-count">${list.length}</span>
    ${list.length > 1 ? `<button type="button" class="day-reviews-link overdue-all">Trazer todas para hoje</button>` : ""}</div>`;
  section.querySelector(".overdue-all")?.addEventListener("click", () => bringTasksToToday(list.map((t) => t.id)));
  list.forEach((task) => {
    const node = buildTaskNode(task);
    const item = node.querySelector(".task-item");
    item.classList.add("is-overdue");
    const bring = document.createElement("button");
    bring.type = "button";
    bring.className = "overdue-bring";
    bring.textContent = `Atrasada desde ${formatDate(task.date)} · Trazer para hoje`;
    bring.addEventListener("click", () => bringTasksToToday([task.id]));
    (item.querySelector(".task-main") || item).appendChild(bring);
    section.appendChild(node);
  });
  container.appendChild(section);
}

function isThisWeekTask(task) {
  if (task.done) return false;
  const endOfWeek = inDays(6);
  if (task.date) return task.date >= today() && task.date <= endOfWeek;
  return ["Hoje", "Amanhã", "Depois de Amanhã", "Esta Semana"].includes(task.bucket);
}

function sortTasks(items) {
  const order = getBucketOrder();
  return items.sort((a, b) => {
    const doneSort = Number(a.done) - Number(b.done);
    if (doneSort) return doneSort;
    const aBucket = order.indexOf(a.bucket);
    const bBucket = order.indexOf(b.bucket);
    const bucketSort = (aBucket < 0 ? 90 : aBucket) - (bBucket < 0 ? 90 : bBucket);
    if (bucketSort) return bucketSort;
    if (a.bucket === b.bucket) {
      const oa = Number.isFinite(a.order) ? a.order : Infinity;
      const ob = Number.isFinite(b.order) ? b.order : Infinity;
      if (oa !== ob) return oa - ob;
    }
    return (a.date || "9999-12-31").localeCompare(b.date || "9999-12-31");
  });
}

function viewTasks() {
  let list = [...tasks];
  if (currentView === "today") list = list.filter((task) => isTodayTask(task) || (currentFilter === "done" && task.done && (task.lastBucket === "Hoje" || task.bucket === "Hoje")));
  else if (currentView === "week") list = list.filter((task) => isThisWeekTask(task) || (currentFilter === "done" && task.done));
  else if (currentView === "calendar") list = list.filter((task) => task.date === calSelectedDate);
  
  if (currentFilter === "high") list = list.filter((task) => task.priority === "high" && !task.done);
  if (currentFilter === "done") list = list.filter((task) => task.done);
  return sortTasks(list);
}

function updateLabels() {
  const labels = {
    today: ["Hoje", "Hoje", "O que merece sua atenção agora."],
    week: ["Próximos dias", "Próximos 7 dias", "Veja como está a rotina de cada dia e arraste as tarefas para onde houver espaço."],
    calendar: ["Calendário", "Tarefas de " + (calSelectedDate === today() ? "Hoje" : formatFullDate(calSelectedDate)), "Clique em um dia do calendário para ver ou planejar tarefas."],
    finance: ["Finanças", "Finanças", "Controle seus gastos e acompanhe seus aportes."],
    studies: ["Estudos", "Estudos", "Biblioteca, blocos da semana, registros e revisões."],
    lists: ["Listas", "Listas", "Mercado, compras de consumo e coisas para resolver."],
    reading: ["Leituras", "Leituras", "O que estou lendo, o que quero ler e o que já li."],
    vault: ["Senhas", "Senhas", "Cifradas no seu aparelho: só a senha mestra abre."]
  };

  const [title, listTitle, subtitle] = labels[currentView] || labels.today;
  $("#pageTitle").textContent = title;
  const pageSub = $("#pageSub");
  if (pageSub) pageSub.hidden = currentView !== "today";
  $("#listTitle").textContent = listTitle;
  $("#listSubtitle").textContent = subtitle;
}

function updateProgress() {
  let planned, completedCount, total, percent, encouragementText;

if (currentView === "today") {
    planned = tasks.filter(isTodayTask);
    const completedToday = tasks.filter((task) => task.done && (
      task.date === today() || task.lastBucket === "Hoje" || task.bucket === "Hoje"
    ));
    total = planned.length + completedToday.length;
    completedCount = completedToday.length;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = percent === 100 && total
      ? "Dia concluído! Aproveite essa sensação e cuide do seu descanso."
      : percent >= 50 ? "Você já ganhou embalo. Continue com a próxima ação."
      : "Escolha uma tarefa importante e comece com poucos minutos.";
  } else if (currentView === "week") {
    planned = tasks.filter(isThisWeekTask);
    const completedWeek = tasks.filter((task) => task.done);
    total = planned.length + completedWeek.length;
    completedCount = completedWeek.length;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = "Acompanhando o ritmo da sua semana.";
  } else if (currentView === "calendar") {
    const dayTasks = tasks.filter((t) => t.date === calSelectedDate);
    const dayDone = dayTasks.filter((t) => t.done).length;
    total = dayTasks.length;
    completedCount = dayDone;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = total ? `Progresso do dia selecionado: ${completedCount}/${total} tarefas.` : "Nenhuma tarefa agendada para este dia.";
  } else {
    const pendingAll = tasks.filter((t) => !t.done);
    const doneAll = tasks.filter((t) => t.done);
    total = pendingAll.length + doneAll.length;
    completedCount = doneAll.length;
    percent = total ? Math.round((completedCount / total) * 100) : 0;
    encouragementText = "Visão geral de todas as suas tarefas e projetos.";
  }

  $("#plannedToday").textContent = total;
  $("#completedToday").textContent = completedCount;
  $("#progressPercent").textContent = percent + "%";
  $("#progressRing").style.setProperty("--progress", percent);
  $("#encouragement").textContent = encouragementText;
  if (currentView === "today") renderDayDial(completedCount, total);

  if ($("#todayCount")) $("#todayCount").textContent = tasks.filter(isTodayTask).length;
  if ($("#weekCount")) $("#weekCount").textContent = tasks.filter(isThisWeekTask).length;
  if ($("#calendarCount")) $("#calendarCount").textContent = tasks.filter((t) => !t.done && t.date).length;
}

// A lista (bucket) não aparece mais: o campo saiu do modal da tarefa.
function displayMeta(task) {
  const details = [];
  if (task.date) {
    const due = formatDate(task.date);
    if (due && !details.includes(due)) details.push(due);
  }
  if (task.time) details.push(task.time);
  if (formatRepeat(task.repeat)) details.push(formatRepeat(task.repeat));
  return details.join(" · ");
}










function renderCalendar() {
  const monthLabel = $("#calendarMonthLabel");
  const grid = $("#calendarGrid");
  if (!monthLabel || !grid) return;

  const year = calCurrentDate.getFullYear();
  const month = calCurrentDate.getMonth();

  const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(calCurrentDate);
  monthLabel.textContent = monthName.charAt(0).toUpperCase() + monthName.slice(1);

  grid.innerHTML = "";

  const firstDay = new Date(year, month, 1).getDay();
  const totalDays = new Date(year, month + 1, 0).getDate();
  const prevMonthTotalDays = new Date(year, month, 0).getDate();

  for (let i = firstDay - 1; i >= 0; i--) {
    const dayNum = prevMonthTotalDays - i;
    const prevDate = new Date(year, month - 1, dayNum);
    const iso = toIsoDate(prevDate);
    grid.appendChild(createDayCell(dayNum, iso, true));
  }

  for (let d = 1; d <= totalDays; d++) {
    const currDate = new Date(year, month, d);
    const iso = toIsoDate(currDate);
    grid.appendChild(createDayCell(d, iso, false));
  }

  const currentTotalCells = firstDay + totalDays;
  const targetTotalCells = currentTotalCells > 35 ? 42 : 35;
  const remainingDays = targetTotalCells - currentTotalCells;
  for (let n = 1; n <= remainingDays; n++) {
    const nextDate = new Date(year, month + 1, n);
    const iso = toIsoDate(nextDate);
    grid.appendChild(createDayCell(n, iso, true));
  }
  renderGoogleCalendarBar();
}

function createDayCell(dayNum, isoString, isOtherMonth) {
  const cell = document.createElement("div");
  cell.className = "cal-day-cell";
  if (isOtherMonth) cell.classList.add("other-month");
  if (isoString === today()) cell.classList.add("is-today");
  if (isoString === calSelectedDate) cell.classList.add("is-selected");

  const pendingTasksOnDay = tasks.filter((t) => !t.done && t.date === isoString);
  const doneTasksOnDay = tasks.filter((t) => t.done && t.date === isoString);

  let tasksMarkup = "";
  const googleEventsOnDay = gcalEventsOn(isoString).length;
  if (pendingTasksOnDay.length > 0) {
    tasksMarkup = `<span class="cal-tasks-count">${pendingTasksOnDay.length}</span>`;
  } else if (doneTasksOnDay.length > 0) {
    tasksMarkup = `<span class="cal-tasks-dot" style="background: #5eb385;" title="Concluídas"></span>`;
  }
  const pendingReviewsOnDay = estReviewsDueOn(isoString);
  if (pendingReviewsOnDay > 0) {
    tasksMarkup += `<span class="cal-reviews-count${isoString < today() ? " overdue" : ""}" title="Revisões pendentes">🔁 ${pendingReviewsOnDay}</span>`;
  }
  if (googleEventsOnDay > 0) {
    tasksMarkup += `<span class="cal-gcal-count" title="Eventos do Google Agenda">G ${googleEventsOnDay}</span>`;
  }

  cell.innerHTML = `
    <span class="cal-day-num">${dayNum}</span>
    <div class="cal-day-tasks">${tasksMarkup}</div>
  `;

  cell.addEventListener("click", () => {
    calSelectedDate = isoString;
    const parts = isoString.split("-").map(Number);
    if (parts[1] - 1 !== calCurrentDate.getMonth()) {
      calCurrentDate = new Date(parts[0], parts[1] - 1, 1);
    }
    render();
  });

  cell.addEventListener("dragover", (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    cell.classList.add("drag-over");
  });

  cell.addEventListener("dragleave", () => {
    cell.classList.remove("drag-over");
  });

  cell.addEventListener("drop", (event) => {
    event.preventDefault();
    cell.classList.remove("drag-over");
    const taskId = event.dataTransfer.getData("text/plain");
    if (taskId) {
      const task = tasks.find((t) => t.id === taskId);
      if (task) {
        task.date = isoString;
        save();
        calSelectedDate = isoString;
        render();
        showToast(`Tarefa agendada para ${formatDate(isoString)}`);
      }
    }
  });

  return cell;
}

// Obra do dia e relógio do dia (design Cadência).
//
// Uma pintura em domínio público do The Met por dia, escolhida de uma lista
// fixa (sem busca na hora: a API de busca do museu muda e limita acessos).
// Só a imagem vem da internet; sem rede, o relógio mostra a contagem no centro.
const ARTWORKS = [
  [436083, "Paisagem de rio com cegonhas", "Charles-François Daubigny", "1864", "DP-19020-001.jpg"],
  [922227, "Buquê de flores num copo", "Ambrosius Bosschaert, o Velho", "c. 1620", "DP-41727-001.jpg"],
  [437096, "Cena de jardim", "Jean-François Millet", "1854", "DP-22841-001.jpg"],
  [437462, "Um jardim espanhol", "Martín Rico y Ortega", "1871", "DP267027.jpg"],
  [437301, "O jardim público em Pontoise", "Camille Pissarro", "1874", "DT1868.jpg"],
  [438010, "Nini no jardim", "Auguste Renoir", "1876", "DT1874.jpg"],
  [436177, "O jardim de George Sand em Nohant", "Eugène Delacroix", "c. 1842–43", "DP-14092-001.jpg"],
  [671456, "Crisântemos no jardim em Petit-Gennevilliers", "Gustave Caillebotte", "1893", "DP341200.jpg"],
  [438031, "Flores de verão", "Henri Fantin-Latour", "1880", "DT4204.jpg"],
  [436175, "Cesta de flores", "Eugène Delacroix", "1848–49", "DP-14347-001.jpg"],
  [816523, "Frutas e flores", "Orsola Maddalena Caccia", "c. 1630", "DP-19715-001.jpg"],
  [436634, "Um vaso de flores", "Margareta Haverman", "1716", "DP-15788-001.jpg"],
  [437381, "Vaso etrusco com flores", "Odilon Redon", "1900–1910", "DT323419.jpg"],
  [437920, "Um vaso com flores", "Jacob Vosmaer", "1613", "DP145940.jpg"],
  [827660, "Um buquê de flores", "Clara Peeters", "c. 1612", "DP-19451-001.jpg"],
  [435814, "Uma cesta de flores", "Jan Brueghel, o Jovem", "década de 1620", "DT2134.jpg"],
  [437382, "Vaso de flores (fundo rosa)", "Odilon Redon", "c. 1906", "DT2159.jpg"],
  [437148, "Flores num vaso azul", "Adolphe Monticelli", "1879–1883", "DT2791.jpg"],
  [438849, "Paisagem", "Carl Rottmann", "c. 1835–45", "DP136056.jpg"],
  [436594, "Paisagem fantástica", "Francesco Guardi", "c. 1765", "DT4562.jpg"],
  [437429, "Natureza-morta com pêssegos", "Auguste Renoir", "1881", "DT1140.jpg"],
  [436294, "Natureza-morta com amores-perfeitos", "Henri Fantin-Latour", "1874", "DT1576.jpg"],
  [436345, "Natureza-morta com morangos", "Pintor italiano", "", "DP-23426-001.jpg"],
  [437914, "Mar calmo", "Simon de Vlieger", "depois de 1640", "DP147592.jpg"],
  [436005, "O mar calmo", "Gustave Courbet", "1869", "DT1973.jpg"],
  [436081, "Paisagem à beira do rio", "Charles-François Daubigny", "1863", "DP-19584-001.jpg"],
  [436832, "Ampla paisagem de rio", "Philips Koninck", "c. 1648–49", "DP146493.jpg"],
  [437519, "Uma paisagem de rio", "Théodore Rousseau", "c. 1845–50", "DP274261.jpg"],
  [438380, "Barcos de pesca num rio", "Salomon van Ruysdael", "início da década de 1660", "DP120419.jpg"],
  [437838, "Mulher no jardim do senhor Forest", "Henri de Toulouse-Lautrec", "1889–91", "DP124056.jpg"]
].map(([id, title, artist, date, file]) => ({
  id, title, artist, date,
  image: "https://images.metmuseum.org/CRDImages/ep/web-large/" + file,
  url: "https://www.metmuseum.org/art/collection/search/" + id
}));

// Mesmo dia, mesma obra, em qualquer aparelho: o índice vem da data.
function artworkOfDay(iso = today()) {
  const [y, m, d] = iso.split("-").map(Number);
  const dayNumber = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  return ARTWORKS[((dayNumber % ARTWORKS.length) + ARTWORKS.length) % ARTWORKS.length];
}

const DIAL_DOTS = 48;
function dialPeriodAt(hour, blocks) {
  const minutes = hour * 60;
  const block = blocks.find((b) => !b.untimed && minutes >= routineMinutes(b.start) && minutes < routineMinutes(b.end));
  if (block) return block.id;
  // Fim de semana (blocos sem horário): manhã, tarde e noite fixas.
  if (blocks.some((b) => b.untimed)) {
    if (hour >= 6 && hour < 12) return "manha";
    if (hour >= 12 && hour < 18) return "tarde";
    if (hour >= 18 && hour < 23) return "noite";
  }
  return "";
}

let dialArtFailed = "";
function renderDayDial(done, total) {
  const host = document.getElementById("dayDial");
  if (!host) return;
  const now = new Date();
  const nowHour = now.getHours() + now.getMinutes() / 60;
  let blocks = [];
  try { blocks = routineBlocksFor(today()); } catch (e) { blocks = []; }
  const art = artworkOfDay();
  const showArt = dialArtFailed !== art.image;
  let dots = "";
  for (let i = 0; i < DIAL_DOTS; i++) {
    const hour = i / 2;
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / DIAL_DOTS;
    const x = 50 + 46 * Math.cos(angle);
    const y = 50 + 46 * Math.sin(angle);
    const period = dialPeriodAt(hour, blocks);
    const cls = period ? `dial-dot p-${period}${hour > nowHour ? " later" : ""}${i % 2 ? " small" : ""}` : "dial-dot rest";
    dots += `<span class="${cls}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%"></span>`;
  }
  const a = -Math.PI / 2 + (2 * Math.PI * nowHour) / 24;
  dots += `<span class="dial-now" style="left:${(50 + 46 * Math.cos(a)).toFixed(2)}%;top:${(50 + 46 * Math.sin(a)).toFixed(2)}%"></span>`;
  const center = showArt
    ? `<button type="button" class="dial-art" id="dialArtBtn" aria-label="Ver a obra do dia: ${escapeHtml(art.title)}, de ${escapeHtml(art.artist)}"><img src="${art.image}" alt="" loading="lazy" decoding="async"></button>`
    : `<span class="dial-count"><b>${done}/${total}</b><small>feitas</small></span>`;
  const key = `${art.id}|${showArt}|${done}|${total}|${dots.length}|${Math.floor(nowHour * 2)}`;
  if (host.dataset.key === key) return;
  host.dataset.key = key;
  host.setAttribute("aria-label", `Relógio do dia: ${done} de ${total} feitas`);
  host.innerHTML = dots + center;
  const img = host.querySelector(".dial-art img");
  if (img) img.addEventListener("error", () => { dialArtFailed = art.image; host.dataset.key = ""; renderDayDial(done, total); }, { once: true });
  host.querySelector("#dialArtBtn")?.addEventListener("click", openArtworkModal);
  const caption = document.getElementById("artworkCaption");
  if (caption) {
    caption.hidden = !showArt;
    caption.innerHTML = `no centro: ${escapeHtml(art.title)}, ${escapeHtml(art.artist)} ›`;
  }
}

function openArtworkModal() {
  const art = artworkOfDay();
  let modal = document.getElementById("artworkModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "artworkModal";
    modal.className = "artwork-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Obra do dia");
    document.body.appendChild(modal);
    modal.addEventListener("click", (event) => {
      if (event.target === modal || event.target.closest("[data-art-close]")) closeArtworkModal();
    });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !modal.classList.contains("hidden")) closeArtworkModal(); });
  }
  modal.innerHTML = `<div class="artwork-sheet">
    <div class="artwork-top"><button type="button" class="artwork-back" data-art-close>← voltar</button><span>obra do dia · ${escapeHtml(formatFullDate(today()))}</span></div>
    <figure class="artwork-frame"><img src="${art.image}" alt="${escapeHtml(art.title)}, de ${escapeHtml(art.artist)}"><span class="artwork-dots" aria-hidden="true"><i></i><i></i><i></i></span></figure>
    <h2>${escapeHtml(art.title)}</h2>
    <p class="artwork-artist">${escapeHtml(art.artist)}${art.date ? " · " + escapeHtml(art.date) : ""}</p>
    <p class="artwork-meta">The Metropolitan Museum of Art · domínio público</p>
    <a class="artwork-link" href="${art.url}" target="_blank" rel="noopener noreferrer">Ver no museu ↗</a>
  </div>`;
  modal.classList.remove("hidden");
  modal.querySelector("[data-art-close]")?.focus();
}
function closeArtworkModal() {
  document.getElementById("artworkModal")?.classList.add("hidden");
}

// Relógio de pontos decorativo da tela de entrada.
function renderAuthDial() {
  const host = document.querySelector(".auth-dial");
  if (!host || host.childElementCount) return;
  let html = "";
  for (let i = 0; i < DIAL_DOTS; i++) {
    const hour = i / 2;
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / DIAL_DOTS;
    const period = hour >= 6 && hour < 12 ? "manha" : hour >= 12 && hour < 18 ? "tarde" : hour >= 18 && hour < 23 ? "noite" : "";
    const cls = period ? `dial-dot p-${period}${i % 2 ? " small" : ""}` : "dial-dot rest";
    html += `<span class="${cls}" style="left:${(50 + 46 * Math.cos(angle)).toFixed(2)}%;top:${(50 + 46 * Math.sin(angle)).toFixed(2)}%"></span>`;
  }
  const art = artworkOfDay();
  html += `<span class="dial-art auth-art"><img src="${art.image}" alt="" decoding="async"></span>`;
  host.innerHTML = html;
  host.querySelector("img")?.addEventListener("error", () => host.querySelector(".auth-art")?.remove(), { once: true });
}
renderAuthDial();
// ==================== Previsão do tempo ====================
const WEATHER_ENDPOINT = aiFunctionUrl("previsao-tempo");
const WEATHER_STORAGE_KEY = "ritmo-weather-location-v1";
let weatherLoading = false;
// A previsão exige login (a função confere o token). A cidade salva é pedida
// logo na abertura, antes do login terminar — então guardamos o pedido e ele
// é feito assim que o usuário entra (completeUnlock).
let pendingWeatherPayload = null;
function flushPendingWeather() {
  if (!pendingWeatherPayload) return;
  const payload = pendingWeatherPayload;
  pendingWeatherPayload = null;
  loadWeather(payload);
}
let weatherData = null;

function weatherIcon(code, text = "") {
  const phrase = text.toLowerCase();
  if (phrase.includes("trovo") || phrase.includes("tempest")) return "⛈️";
  if (phrase.includes("neve") || phrase.includes("gelad")) return "❄️";
  if (phrase.includes("chuva") || phrase.includes("pancada")) return "🌧️";
  if (code >= 33 && code <= 44) return "🌙";
  if (code >= 1 && code <= 5) return "☀️";
  if (code >= 6 && code <= 11) return "🌤️";
  if (code >= 12 && code <= 18) return "🌧️";
  return "☁️";
}

function setWeatherStatus(message, isError = false) {
  const status = $("#weatherStatus");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function renderWeather(data) {
  weatherData = data;
  const current = data.current || {};
  const location = data.location || {};
  const currentBox = $("#weatherCurrent");
  const forecastBox = $("#weatherForecast");
  $("#weatherLocationLabel").textContent = [location.name, location.region].filter(Boolean).join(" · ") || "Localização atual";
  $("#weatherCurrentIcon").textContent = weatherIcon(current.icon, current.text);
  $("#weatherTemperature").textContent = current.temperature == null ? "--" : Math.round(current.temperature);
  $("#weatherCondition").textContent = current.text || "Condição indisponível";
  $("#weatherFeelsLike").textContent = current.feelsLike == null ? "--" : Math.round(current.feelsLike);
  $("#weatherHumidity").textContent = current.humidity == null ? "--" : current.humidity;
  $("#weatherRainProbability").textContent = current.rainProbability == null ? "--" : current.rainProbability;
  currentBox?.classList.remove("hidden");
  forecastBox.replaceChildren();
  (data.forecast || []).forEach((day, index) => {
    const card = document.createElement("div");
    card.className = "weather-day";
    // "AAAA-MM-DD" com new Date() vira meia-noite UTC, que no Brasil ainda é o
    // dia anterior: o dia da semana saía um dia atrasado.
    // A função do servidor manda "AAAA-MM-DDT12:00:00": só os 10 primeiros
    // caracteres são a data (com a hora, o dia virava 1 e todo card dizia "dom").
    const date = dateOfIsoSafe(String(day.date || "").slice(0, 10));
    const label = index === 0 ? "Hoje" : new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(date).replace(".", "");
    card.innerHTML = '<strong></strong><span class="weather-day-icon"></span><div class="weather-day-temp"><b></b> / <span></span>°</div><small class="weather-day-rain"></small>';
    card.querySelector("strong").textContent = label;
    card.querySelector(".weather-day-icon").textContent = weatherIcon(day.icon, day.text);
    card.querySelector(".weather-day-temp b").textContent = day.max == null ? "--" : Math.round(day.max) + "°";
    card.querySelector(".weather-day-temp span").textContent = day.min == null ? "--" : Math.round(day.min);
    card.querySelector(".weather-day-rain").textContent = day.rainProbability == null ? "" : "💧 " + day.rainProbability + "%";
    forecastBox.appendChild(card);
  });
  forecastBox.classList.toggle("hidden", !(data.forecast || []).length);
}

async function loadWeather(payload) {
  if (!authUser) { pendingWeatherPayload = payload; return; }
  if (weatherLoading) return;
  weatherLoading = true;
  const searchButton = $("#weatherSearchBtn");
  if (searchButton) searchButton.disabled = true;
  setWeatherStatus("Buscando previsão...");
  try {
    const response = await fetch(WEATHER_ENDPOINT, {
      method: "POST",
      headers: await aiRequestHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Não foi possível consultar o tempo.");
    renderWeather(data);
    setWeatherStatus("Atualizado agora.");
    if (payload.city) localStorage.setItem(WEATHER_STORAGE_KEY, JSON.stringify({ city: payload.city }));
  } catch (error) {
    console.error("Weather error:", error);
    setWeatherStatus(error.message || "Não foi possível carregar a previsão.", true);
  } finally {
    weatherLoading = false;
    if (searchButton) searchButton.disabled = false;
  }
}

function useWeatherLocation() {
  if (!navigator.geolocation) {
    setWeatherStatus("Seu navegador não permite obter a localização.", true);
    return;
  }
  setWeatherStatus("Obtendo sua localização...");
  navigator.geolocation.getCurrentPosition(
    (position) => loadWeather({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
    () => setWeatherStatus("Não foi possível obter sua localização. Digite uma cidade.", true),
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
  );
}

function initWeatherEvents() {
  const input = $("#weatherCityInput");
  $("#weatherSearchBtn")?.addEventListener("click", () => {
    const city = input?.value.trim();
    if (!city) return setWeatherStatus("Digite uma cidade para buscar.", true);
    loadWeather({ city });
  });
  input?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") $("#weatherSearchBtn")?.click();
  });
  $("#weatherLocationBtn")?.addEventListener("click", useWeatherLocation);
  try {
    const saved = JSON.parse(localStorage.getItem(WEATHER_STORAGE_KEY) || "null");
    if (saved?.city && input) {
      input.value = saved.city;
      loadWeather({ city: saved.city });
    }
  } catch {}
}

function render() {
  if (!passwordReady) return;
  updateLabels();
  updateProgress();

  const financeSection = $("#financeSection");
  if (financeSection) {
    financeSection.classList.toggle("hidden", currentView !== "finance");
  }
  const studiesSection = $("#studiesSection");
  if (studiesSection) {
    studiesSection.classList.toggle("hidden", currentView !== "studies");
  }
  $("#listsSection")?.classList.toggle("hidden", currentView !== "lists");
  $("#readingSection")?.classList.toggle("hidden", currentView !== "reading");
  $("#vaultSection")?.classList.toggle("hidden", currentView !== "vault");

  // Saiu da tela de senhas: nada decifrado fica visível na tela.
  if (currentView !== "vault") { vaultRevealed = new Set(); closeVaultItemModal(); }

  const weatherCard = $("#weatherCard");
  if (weatherCard) {
    weatherCard.classList.toggle("hidden", currentView !== "today");
  }
  renderYourDay();
  const inModule = currentView === "finance" || currentView === "studies" || currentView === "lists" || currentView === "reading" || currentView === "vault";
  const focusCard = $(".focus-card");
  const quickAdd = $(".quick-add");
  const taskArea = $(".task-area");
  const newTaskTrigger = $(".new-task-trigger");
  if (focusCard) focusCard.classList.toggle("hidden", currentView !== "today");
  if (quickAdd) quickAdd.classList.toggle("hidden", inModule);
  if (taskArea) taskArea.classList.toggle("hidden", inModule);
  if (newTaskTrigger) newTaskTrigger.classList.toggle("hidden", inModule);
  document.body.classList.toggle("finance-body", currentView === "finance");
  document.body.classList.toggle("studies-body", currentView === "studies");
  document.body.classList.toggle("lists-body", currentView === "lists" || currentView === "reading");
  updateListsNavCount();
  updateReadingNavCount();
  updateNavActive();
  renderWeeklyBanner();
  updateCloseDayButton();
  if (currentView === "lists") {
    renderLists();
    return;
  }
  if (currentView === "reading") {
    renderReading();
    return;
  }
  if (currentView === "vault") {
    renderVault();
    return;
  }

  if (currentView === "finance") {
    renderFinance();
    return;
  }
  if (currentView === "studies") {
    renderStudies();
    return;
  }

  const calSection = $("#calendarSection");
  if (calSection) {
    calSection.classList.toggle("hidden", currentView !== "calendar");
    if (currentView === "calendar") {
      renderCalendar();
    }
  }

const list = viewTasks();
  const container = $("#taskList");
  container.innerHTML = "";
  renderOverdueTasks(container);
  const hasOverdue = Boolean(container.firstChild);
  if (routineUsesLayout()) {
    $("#emptyState").classList.add("hidden");
    renderRoutineToday(container);
    updateNavActive();
    $$(".filter").forEach((button) => button.classList.toggle("active", button.dataset.filter === currentFilter));
    return;
  }
  if (weekPlanUsesLayout()) {
    $("#emptyState").classList.add("hidden");
    renderWeekPlan(container);
    updateNavActive();
    $$(".filter").forEach((button) => button.classList.toggle("active", button.dataset.filter === currentFilter));
    return;
  }
  $("#emptyState").classList.toggle("hidden", list.length > 0 || hasOverdue);

  list.forEach((task) => container.append(buildTaskNode(task)));

  updateNavActive();
  $$(".filter").forEach((button) => button.classList.toggle("active", button.dataset.filter === currentFilter));
}

// Etapas marcáveis direto no cartão, sem abrir a tarefa. O botão "x/y etapas"
// recolhe a lista (vale até recarregar o app).
const collapsedTaskSteps = new Set();

function buildTaskStepsList(task) {
  const list = document.createElement("ul");
  list.className = "task-steps";
  task.steps.forEach((step, index) => {
    const li = document.createElement("li");
    li.innerHTML = `<label class="${step.done ? "done" : ""}"><input type="checkbox" ${step.done ? "checked" : ""}><span></span></label>`;
    li.querySelector("span").textContent = step.title;
    li.querySelector("input").addEventListener("change", (event) => toggleTaskStep(task.id, index, event.target.checked));
    list.appendChild(li);
  });
  return list;
}

function toggleTaskStep(taskId, index, done) {
  const task = tasks.find((item) => item.id === taskId);
  if (!task || !task.steps[index]) return;
  task.steps[index].done = done;
  save();
  render();
}

// Cartão de uma tarefa (lista comum e blocos da tela Hoje).
function buildTaskNode(task) {
  const node = $("#taskTemplate").content.cloneNode(true);
  const item = node.querySelector(".task-item");
  item.dataset.taskid = task.id;
  item.classList.toggle("done", task.done);
  const check = node.querySelector(".check-button");
  check.setAttribute("aria-label", task.done ? "Reabrir tarefa" : "Concluir tarefa");
  check.addEventListener("click", () => toggleTask(task.id));
  node.querySelector(".task-name").textContent = task.title;

  const badge = node.querySelector(".priority-badge");
  if (task.priority !== "medium") {
    badge.textContent = task.priority === "high" ? "alta" : "baixa";
    badge.classList.add(task.priority);
  } else {
    badge.remove();
  }

  const meta = node.querySelector(".task-meta");
  meta.textContent = displayMeta(task);
  if (!meta.textContent) meta.remove();
  const checklist = node.querySelector(".task-checklist");
  if (task.steps.length) {
    const completed = task.steps.filter((step) => step.done).length;
    const open = !task.done && !collapsedTaskSteps.has(task.id);
    checklist.textContent = completed + "/" + task.steps.length + " etapas " + (open ? "▴" : "▾");
    checklist.setAttribute("aria-expanded", String(open));
    checklist.addEventListener("click", () => {
      if (collapsedTaskSteps.has(task.id)) collapsedTaskSteps.delete(task.id); else collapsedTaskSteps.add(task.id);
      render();
    });
    if (open) checklist.after(buildTaskStepsList(task));
  } else {
    checklist.remove();
  }
  node.querySelector(".more-button").addEventListener("click", () => openTaskModal(task));

  item.addEventListener("dragstart", (event) => {
    listDragTaskId = task.id;
    item.classList.add("dragging");
    event.dataTransfer.setData("text/plain", task.id);
    event.dataTransfer.effectAllowed = "move";
  });

  item.addEventListener("dragover", (event) => {
    if (task.id === listDragTaskId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const rect = item.getBoundingClientRect();
    const after = event.clientY - rect.top > rect.height / 2;
    $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
    item.classList.toggle("drop-after", after);
    item.classList.toggle("drop-before", !after);
  });

  item.addEventListener("drop", (event) => {
    event.preventDefault();
    $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
    const draggedId = listDragTaskId || event.dataTransfer.getData("text/plain");
    if (!draggedId || draggedId === task.id) return;
    const rect = item.getBoundingClientRect();
    const after = event.clientY - rect.top > rect.height / 2;
    reorderTaskInList(draggedId, task.id, after);
  });

  item.addEventListener("dragend", () => {
    listDragTaskId = null;
    item.classList.remove("dragging");
    $$(".nav-item").forEach((btn) => btn.classList.remove("drag-over"));
    $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
  });

  setupTouchDrag(item, task);

  return node;
}

// Chamado também no começo de render(): as telas de módulo (Finanças, Estudos,
// Beleza) saem de render() antes do fim, e o menu continuava marcando a tela
// anterior.
function updateNavActive() {
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === currentView));
}

function toggleTask(id) {
  const task = tasks.find((item) => item.id === id);
  if (!task) return;
  if (task.done) {
    task.done = false;
    task.bucket = task.lastBucket || "Hoje";
    task.lastBucket = "";
    undoNextRecurrence(task);
  } else {
    task.done = true;
    task.lastBucket = task.bucket;
    task.bucket = "Feito!";
    onTaskCompleted(task);
  }
  save();
  render();
}

function addQuickTask() {
  const input = $("#quickTaskInput");
  const title = input.value.trim();
  if (!title) return input.focus();
  let targetBucket = "Hoje";
  let targetDate = "";
  if (currentView === "week") {
    targetBucket = "Esta Semana";
  } else if (currentView === "calendar") {
    targetBucket = "";
    targetDate = calSelectedDate;
  }
  if (targetBucket === "Amanhã") targetDate = inDays(1);
  tasks.unshift(normalizeTask({ id: makeId(), title, date: targetDate, bucket: targetBucket, priority: "medium", repeat: "none", done: false }));
  input.value = "";
  save();
  render();
}

function renderStepEditor() {
  const container = $("#taskStepsEditor");
  container.innerHTML = "";
  draftSteps.forEach((step, index) => {
    const row = document.createElement("div");
    row.className = "step-row";
    const group = step.group ? '<span class="step-group">' + escapeHtml(step.group) + "</span>" : "";
    row.innerHTML = '<label><input type="checkbox" ' + (step.done ? "checked" : "") + ' aria-label="Concluir etapa"><input class="step-title-input" value="' + escapeHtml(step.title) + '" maxlength="120" aria-label="Nome da etapa"></label>' + group + '<button type="button" class="remove-step" aria-label="Remover etapa">✕</button>';
    row.querySelector('input[type="checkbox"]').addEventListener("change", (event) => { draftSteps[index].done = event.target.checked; updateStepProgress(); });
    row.querySelector(".step-title-input").addEventListener("input", (event) => { draftSteps[index].title = event.target.value; });
    row.querySelector(".remove-step").addEventListener("click", () => { draftSteps.splice(index, 1); renderStepEditor(); });
    container.append(row);
  });
  updateStepProgress();
}

function updateStepProgress() {
  const done = draftSteps.filter((step) => step.done).length;
  $("#stepsProgress").textContent = draftSteps.length ? done + "/" + draftSteps.length : "";
}

// O apóstrofo também é trocado: alguns trechos montam atributos com aspas
// simples (value='...'), e um nome como "Sam's Club" cortava o campo no meio.
function escapeHtml(value) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/* ============================= GOOGLE AGENDA & ALARMES ============================= */
function generateGoogleCalendarUrl({ title, date, time, reminder, notes, durationMinutes = 45 }) {
  let datesParam = "";
  if (date && time) {
    const parts = date.split("-").map(Number);
    const timeParts = time.split(":").map(Number);
    const startDt = new Date(parts[0], parts[1] - 1, parts[2], timeParts[0], timeParts[1]);
    const endDt = new Date(startDt.getTime() + durationMinutes * 60 * 1000);
    const pad = (n) => String(n).padStart(2, "0");
    const fmt = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
    datesParam = `${fmt(startDt)}/${fmt(endDt)}`;
  } else if (date) {
    const parts = date.split("-").map(Number);
    const startDt = new Date(parts[0], parts[1] - 1, parts[2]);
    const endDt = new Date(parts[0], parts[1] - 1, parts[2] + 1);
    const pad = (n) => String(n).padStart(2, "0");
    const fmt = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    datesParam = `${fmt(startDt)}/${fmt(endDt)}`;
  }

  let details = notes || "";
  if (reminder && reminder !== "none") {
    details += (details ? "\n\n" : "") + `⏰ Lembrete Ritmo: ${reminder === "0" ? "No horário do evento" : reminder + " minutos antes"}`;
  }

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title || "Tarefa — Ritmo",
    ...(datesParam ? { dates: datesParam } : {}),
    ...(details ? { details } : {})
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function openGoogleCalendarForCurrentTask() {
  const title = $("#taskName")?.value.trim() || "Nova Tarefa";
  const date = $("#taskDate")?.value || today();
  const time = $("#taskTime")?.value || "";
  const reminder = $("#taskReminder")?.value || "none";
  const notes = $("#taskNotes")?.value.trim() || "";

  const url = generateGoogleCalendarUrl({ title, date, time, reminder, notes });
  window.open(url, "_blank");
}

function playAlarmChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(587.33, now);
    gain1.gain.setValueAtTime(0.25, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.6);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(880, now + 0.15);
    gain2.gain.setValueAtTime(0.25, now + 0.15);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.15);
    osc2.stop(now + 0.85);
  } catch (e) {
    console.warn("Audio chime error:", e);
  }
}

let triggeredAlarms = new Set();
function checkAlarmsAndReminders() {
  const now = new Date();
  const currentIsoDate = today();
  const nowMs = now.getTime();

  tasks.forEach((task) => {
    if (task.done || !task.date || !task.time) return;
    if (task.date !== currentIsoDate) return;

    const alarmKey = `task-${task.id}-${task.date}-${task.time}`;
    if (triggeredAlarms.has(alarmKey)) return;

    const [th, tm] = task.time.split(":").map(Number);
    const taskTimeMs = new Date(now.getFullYear(), now.getMonth(), now.getDate(), th, tm).getTime();

    let reminderMinutes = 0;
    if (task.reminder && task.reminder !== "none") {
      reminderMinutes = Number(task.reminder) || 0;
    }

    const triggerTimeMs = taskTimeMs - reminderMinutes * 60 * 1000;

    if (Math.abs(nowMs - triggerTimeMs) <= 45000 || (nowMs >= triggerTimeMs && nowMs <= taskTimeMs + 45000)) {
      triggeredAlarms.add(alarmKey);
      playAlarmChime();
      showToast(`⏰ Lembrete: ${task.title} (${task.time})`);
      // Com push ativo neste aparelho a notificação já vem do servidor; mostrar
      // outra aqui duplicaria.
      if (!isPushEnabledHere() && "Notification" in window && Notification.permission === "granted") {
        try {
          new Notification("Ritmo — Lembrete de Tarefa", {
            body: `${task.title} às ${task.time}`,
            icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 192 192'><rect fill='%23ec4899' width='192' height='192'/><text x='96' y='120' font-size='100' font-weight='bold' fill='white' text-anchor='middle' font-family='Fraunces'>r</text></svg>"
          });
        } catch (e) {}
      }
    }
  });
}

// ===== Lembretes push (funcionam com o app fechado) =====
// O app manda para o servidor (função "lembretes-push") a lista dos próximos
// lembretes das tarefas com data e horário; o Supabase confere a cada minuto o
// que venceu e envia um Web Push para os aparelhos em que os lembretes foram
// ativados. No iPhone isso só existe com o Ritmo instalado na Tela de Início.
const PUSH_ENDPOINT = aiFunctionUrl("lembretes-push");
const PUSH_HORIZON_DAYS = 60;
let pushSyncTimer = null;

function pushEnabledKey() {
  return authUser ? "ritmo-push-endpoint:" + authUser.uid : "";
}

function isPushEnabledHere() {
  try { return Boolean(authUser && localStorage.getItem(pushEnabledKey())); } catch { return false; }
}

function pushSupportedHere() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function isIosDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

async function callPushFunction(body) {
  const response = await fetch(PUSH_ENDPOINT, {
    method: "POST",
    headers: await aiRequestHeaders(),
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data.error || "Erro no servidor de lembretes.") + (data.detail ? " — " + data.detail : ""));
  return data;
}

function base64UrlToUint8Array(value) {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

// Mesma regra do alarme dentro do app: tarefa não concluída com data e horário;
// dispara no horário menos a antecedência escolhida em "Lembrete".
function buildPushReminders() {
  const now = Date.now();
  const horizon = now + PUSH_HORIZON_DAYS * 86400000;
  return tasks
    .filter((task) => !task.done && task.date && task.time)
    .map((task) => {
      const [y, m, d] = task.date.split("-").map(Number);
      const [hh, mm] = task.time.split(":").map(Number);
      const taskTime = new Date(y, m - 1, d, hh, mm);
      const minutesBefore = task.reminder && task.reminder !== "none" ? Number(task.reminder) || 0 : 0;
      const fireAt = new Date(taskTime.getTime() - minutesBefore * 60000);
      const when = minutesBefore ? `às ${task.time} (em ${minutesBefore} min)` : `agora, às ${task.time}`;
      return { taskId: task.id, title: "⏰ " + task.title, body: "Tarefa " + when, fireAt };
    })
    .concat(buildListsPushReminders(new Date()), buildFinancePushReminders(new Date()), buildMorningSummaryReminders(new Date()), buildWeeklyReviewReminders(new Date()))
    .filter((r) => !Number.isNaN(r.fireAt.getTime()) && r.fireAt.getTime() > now && r.fireAt.getTime() < horizon)
    .sort((a, b) => a.fireAt - b.fireAt)
    .slice(0, 500)
    .map((r) => ({ ...r, fireAt: r.fireAt.toISOString() }));
}

// Chamado quando as tarefas mudam. Só envia se a lista realmente mudou desde o
// último envio deste aparelho.
function syncPushRemindersSoon(delay = 4000) {
  if (!authUser) return;
  clearTimeout(pushSyncTimer);
  pushSyncTimer = setTimeout(syncPushReminders, delay);
}

async function syncPushReminders() {
  if (!authUser || !stateHydrated) return;
  const uid = authUser.uid;
  const reminders = buildPushReminders();
  const signatureKey = "ritmo-push-sync-sig:" + uid;
  const signature = stableStringify(reminders);
  if (localStorage.getItem(signatureKey) === signature) return;
  try {
    await callPushFunction({ action: "sync", reminders });
    if (authUser && authUser.uid === uid) localStorage.setItem(signatureKey, signature);
  } catch (error) {
    console.warn("Não foi possível agendar os lembretes push:", error);
  }
}

async function enablePushReminders() {
  if (!authUser) { showToast("Entre na sua conta primeiro."); return; }
  if (!pushSupportedHere()) {
    if (isIosDevice()) {
      alert("No iPhone, os lembretes com o app fechado só funcionam com o Ritmo instalado:\n\n1. Abra o Ritmo no Safari\n2. Toque em Compartilhar (quadrado com seta)\n3. Escolha \"Adicionar à Tela de Início\"\n4. Abra o Ritmo pelo ícone novo e ative os lembretes por lá.");
    } else {
      alert("Este navegador não suporta notificações push.");
    }
    return;
  }
  const button = $("#pushBtn");
  if (button) button.disabled = true;
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      alert("As notificações estão bloqueadas para o Ritmo. Libere nas configurações do navegador/aparelho e tente de novo.");
      return;
    }
    const registration = await navigator.serviceWorker.ready;
    const { publicKey } = await callPushFunction({ action: "config" });
    if (!publicKey) throw new Error("Servidor sem chave de push configurada.");
    let subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      // Inscrição criada com outra chave (ex.: versão antiga) não serve.
      const currentKey = subscription.options && subscription.options.applicationServerKey;
      const expected = base64UrlToUint8Array(publicKey);
      const same = currentKey && new Uint8Array(currentKey).every((b, i) => b === expected[i]);
      if (!same) { await subscription.unsubscribe(); subscription = null; }
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToUint8Array(publicKey)
      });
    }
    await callPushFunction({ action: "subscribe", subscription: subscription.toJSON() });
    localStorage.setItem(pushEnabledKey(), subscription.endpoint);
    localStorage.removeItem("ritmo-push-sync-sig:" + authUser.uid);
    await syncPushReminders();
    updatePushButton();
    const test = await callPushFunction({ action: "test" }).catch(() => null);
    showToast(test && test.sent ? "Lembretes ativados — enviamos uma notificação de teste" : "Lembretes ativados neste aparelho");
  } catch (error) {
    console.error("Erro ao ativar lembretes push:", error);
    alert("Não foi possível ativar os lembretes: " + (error.message || error));
  } finally {
    if (button) button.disabled = false;
    updatePushButton();
  }
}

async function disablePushReminders() {
  if (!confirm("Desativar os lembretes com o app fechado neste aparelho?")) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    const endpoint = (subscription && subscription.endpoint) || localStorage.getItem(pushEnabledKey());
    if (endpoint) await callPushFunction({ action: "unsubscribe", endpoint }).catch(() => {});
    if (subscription) await subscription.unsubscribe();
  } catch (error) {
    console.warn("Erro ao desativar lembretes push:", error);
  }
  localStorage.removeItem(pushEnabledKey());
  updatePushButton();
  showToast("Lembretes push desativados neste aparelho");
}

function updatePushButton() {
  const button = $("#pushBtn");
  if (!button) return;
  button.textContent = isPushEnabledHere() ? "🔔 Lembretes · ativos aqui" : "🔕 Lembretes · desativados aqui";
}

// ===== Preferências, resumo da manhã e revisão da semana =====
function savePreferences() {
  localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(userPreferences));
  syncStateToCloud();
  syncPushRemindersSoon();
}

// Todas as tarefas com data vencida, da mais antiga para a mais nova (sem
// horário por último no dia).
function overdueTasks() {
  const todayIso = today();
  return tasks.filter((t) => !t.done && t.date && t.date < todayIso)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || "99").localeCompare(b.time || "99"));
}

// Resumo da manhã: para cada um dos próximos 7 dias com algo marcado, uma
// notificação no horário escolhido com tarefas, revisões, contas e chuva.
function buildMorningSummaryReminders(now) {
  const time = userPreferences.morningSummary;
  if (!time) return [];
  const [hh, mm] = time.split(":").map(Number);
  const items = [];
  const relativeBuckets = ["Hoje", "Amanhã", "Depois de Amanhã"];
  for (let i = 0; i < 7; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh, mm);
    if (at.getTime() <= now.getTime()) continue;
    const iso = toIsoDate(at);
    const dayTasks = tasks.filter((t) => !t.done && (t.date ? t.date === iso : relativeBuckets[i] && t.bucket === relativeBuckets[i]))
      .sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
    const reviews = estReviewsDueOn(iso) + (i === 0 ? estReviewsLateOn(iso) : 0);
    const monthKey = iso.slice(0, 7);
    const month = financeState.months.find((m) => m.key === monthKey);
    const bills = month ? month.fixed.filter((e) => e.dueDay && !e.paid && toIsoDate(dueDateFor(monthKey, e.dueDay)) === iso) : [];
    const forecast = weatherData && Array.isArray(weatherData.forecast)
      ? weatherData.forecast.find((f) => String(f.date || "").slice(0, 10) === iso)
      : null;
    const rain = forecast && Number(forecast.rainProbability) >= 40 ? Number(forecast.rainProbability) : 0;
    // Eventos da agenda Google que não vieram de tarefas do Ritmo.
    const googleEvents = gcalEventsOn(iso);
    if (!dayTasks.length && !reviews && !bills.length && !rain && !googleEvents.length) continue;

    const lines = [];
    if (googleEvents.length) {
      lines.push("📅 " + googleEvents.slice(0, 3).map((ev) => (ev.allDay ? "" : ev.time + " ") + ev.title).join(" · ") + (googleEvents.length > 3 ? ` e mais ${googleEvents.length - 3}` : ""));
    }
    if (dayTasks.length) {
      const names = dayTasks.slice(0, 3).map((t) => (t.time ? t.time + " " : "") + t.title);
      lines.push(names.join(" · ") + (dayTasks.length > 3 ? ` e mais ${dayTasks.length - 3}` : ""));
    }
    if (reviews) lines.push(`🔁 ${reviews === 1 ? "1 revisão" : reviews + " revisões"}`);
    if (bills.length) lines.push("💸 Vence hoje: " + bills.map((b) => b.name || "conta").join(", "));
    if (rain) lines.push(`🌧 ${rain}% de chuva${forecast.max != null ? `, máx. ${Math.round(forecast.max)}°` : ""}`);
    const title = dayTasks.length
      ? `☀️ Bom dia! ${dayTasks.length === 1 ? "1 tarefa" : dayTasks.length + " tarefas"} para hoje`
      : "☀️ Bom dia! Seu dia";
    items.push({ taskId: "morning-summary-" + iso, title, body: lines.join("\n"), fireAt: at });
  }
  return items;
}

function buildWeeklyReviewReminders(now) {
  const time = userPreferences.weeklyReviewTime;
  if (!time) return [];
  const [hh, mm] = time.split(":").map(Number);
  for (let i = 0; i < 8; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh, mm);
    if (at.getDay() !== userPreferences.weeklyReviewDay || at.getTime() <= now.getTime()) continue;
    const iso = toIsoDate(at);
    if (userPreferences.lastWeeklyReview === iso) continue; // já revisou nesse dia
    const overdue = overdueTasks().length;
    const end = toIsoDate(new Date(at.getFullYear(), at.getMonth(), at.getDate() + 7));
    const nextWeek = tasks.filter((t) => !t.done && t.date && t.date > iso && t.date <= end).length;
    return [{
      taskId: "weekly-review-" + iso,
      title: "🗓 Hora da revisão da semana",
      body: [overdue ? `${overdue} ${overdue === 1 ? "tarefa atrasada" : "tarefas atrasadas"}` : "Nada atrasado", `${nextWeek} ${nextWeek === 1 ? "tarefa" : "tarefas"} na próxima semana`].join(" · ") + "\nToque para revisar e reagendar.",
      fireAt: at
    }];
  }
  return [];
}

// ---- Painel de lembretes ----
function openRemindersPanel() {
  renderRemindersPanel();
  $("#remindersBackdrop")?.classList.remove("hidden");
  $(".sidebar")?.classList.remove("open");
}
function closeRemindersPanel() {
  $("#remindersBackdrop")?.classList.add("hidden");
}
function renderRemindersPanel() {
  const panel = $("#remindersBackdrop");
  if (!panel) return;
  const enabled = isPushEnabledHere();
  $("#remindersDeviceState").textContent = enabled
    ? "Ativados neste aparelho. Chegam mesmo com o app fechado."
    : pushSupportedHere()
      ? "Desativados neste aparelho. Os avisos só aparecem com o app aberto."
      : (isIosDevice() ? "No iPhone, instale o Ritmo na Tela de Início para ativar." : "Este navegador não recebe notificações push.");
  $("#remindersDeviceState").classList.toggle("on", enabled);
  $("#remindersToggleDevice").textContent = enabled ? "Desativar neste aparelho" : "Ativar neste aparelho";
  $("#remindersTestBtn").classList.toggle("hidden", !enabled);
  const morningOn = Boolean(userPreferences.morningSummary);
  $("#morningSummaryOn").checked = morningOn;
  $("#morningSummaryTime").value = userPreferences.morningSummary || "07:00";
  $("#morningSummaryTime").disabled = !morningOn;

  const weeklyOn = Boolean(userPreferences.weeklyReviewTime);
  $("#weeklyReviewOn").checked = weeklyOn;
  $("#weeklyReviewDay").value = String(userPreferences.weeklyReviewDay);
  $("#weeklyReviewTime").value = userPreferences.weeklyReviewTime || "18:00";
  $("#weeklyReviewDay").disabled = !weeklyOn;
  $("#weeklyReviewTime").disabled = !weeklyOn;
  updatePushButton();
}
function initRemindersPanel() {
  $("#pushBtn")?.addEventListener("click", openRemindersPanel);
  $("#remindersClose")?.addEventListener("click", closeRemindersPanel);
  $("#remindersBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeRemindersPanel(); });
  $("#remindersToggleDevice")?.addEventListener("click", async () => {
    if (isPushEnabledHere()) await disablePushReminders();
    else await enablePushReminders();
    renderRemindersPanel();
  });
  $("#remindersTestBtn")?.addEventListener("click", async () => {
    try {
      const result = await callPushFunction({ action: "test" });
      showToast(result.sent ? "Notificação de teste enviada" : "Nenhum aparelho recebeu o teste");
    } catch (error) {
      alert("Não foi possível enviar o teste: " + (error.message || error));
    }
  });
  $("#morningSummaryOn")?.addEventListener("change", (e) => {
    userPreferences.morningSummary = e.target.checked ? ($("#morningSummaryTime").value || "07:00") : "";
    savePreferences(); renderRemindersPanel();
  });
  $("#morningSummaryTime")?.addEventListener("change", (e) => {
    if (!e.target.value) return;
    userPreferences.morningSummary = e.target.value;
    savePreferences();
    showToast(`Resumo da manhã às ${e.target.value}`);
  });
  $("#weeklyReviewOn")?.addEventListener("change", (e) => {
    userPreferences.weeklyReviewTime = e.target.checked ? ($("#weeklyReviewTime").value || "18:00") : "";
    savePreferences(); renderRemindersPanel();
  });
  $("#weeklyReviewDay")?.addEventListener("change", (e) => {
    userPreferences.weeklyReviewDay = Number(e.target.value);
    savePreferences(); render();
  });
  $("#weeklyReviewTime")?.addEventListener("change", (e) => {
    if (!e.target.value) return;
    userPreferences.weeklyReviewTime = e.target.value;
    savePreferences();
  });
  $("#remindersOpenWeekly")?.addEventListener("click", () => { closeRemindersPanel(); openWeeklyReview(); });

}

// ---- Revisão da semana ----
let weeklySelected = new Set();

function openWeeklyReview() {
  weeklySelected = new Set();
  renderWeeklyReview();
  $("#weeklyReviewBackdrop")?.classList.remove("hidden");
  $(".sidebar")?.classList.remove("open");
}
function closeWeeklyReview() {
  $("#weeklyReviewBackdrop")?.classList.add("hidden");
}
function nextWeekdayIso(weekday) {
  const d = new Date();
  const delta = ((weekday - d.getDay() + 7) % 7) || 7;
  return toIsoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta));
}
function renderWeeklyReview() {
  const body = $("#weeklyReviewBody");
  if (!body) return;
  const todayIso = today();
  const weekAgo = Date.now() - 7 * 86400000;
  const doneWeek = tasks.filter((t) => t.done && t.completedAt && t.completedAt >= weekAgo).length;
  const overdue = overdueTasks();
  weeklySelected = new Set([...weeklySelected].filter((id) => overdue.some((t) => t.id === id)));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() + i + 1);
    const iso = toIsoDate(d);
    return { iso, label: new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric" }).format(d).replace(".", ""), items: tasks.filter((t) => !t.done && t.date === iso) };
  });
  const nextWeekCount = days.reduce((n, d) => n + d.items.length, 0);
  const maxDay = Math.max(1, ...days.map((d) => d.items.length));
  const allSelected = overdue.length > 0 && weeklySelected.size === overdue.length;

  body.innerHTML = `
    <div class="weekly-stats">
      <div><b>${doneWeek}</b><span>${doneWeek === 1 ? "concluída" : "concluídas"} nos últimos 7 dias</span></div>
      <div class="${overdue.length ? "alert" : ""}"><b>${overdue.length}</b><span>${overdue.length === 1 ? "atrasada" : "atrasadas"}</span></div>
      <div><b>${nextWeekCount}</b><span>nos próximos 7 dias</span></div>
    </div>

    <section class="weekly-section">
      <div class="weekly-section-head">
        <h3>Atrasadas</h3>
        ${overdue.length ? `<button type="button" class="weekly-link" data-weekly="select-all">${allSelected ? "Desmarcar todas" : "Selecionar todas"}</button>` : ""}
      </div>
      ${overdue.length ? `
        <ul class="weekly-list">${overdue.map((t) => `
          <li><label class="weekly-item">
            <input type="checkbox" data-weekly-task="${escapeHtml(t.id)}" ${weeklySelected.has(t.id) ? "checked" : ""} />
            <span class="weekly-title">${escapeHtml(t.title)}</span>
            <small>${escapeHtml(formatFullDate(t.date))}${t.time ? " · " + escapeHtml(t.time) : ""}${t.bucket && t.bucket !== "Feito!" ? " · " + escapeHtml(t.bucket) : ""}</small>
          </label></li>`).join("")}</ul>
        <div class="weekly-actions${weeklySelected.size ? "" : " is-idle"}">
          <span>${weeklySelected.size ? `${weeklySelected.size} selecionada${weeklySelected.size === 1 ? "" : "s"}` : "Selecione para agir em lote"}</span>
          <button type="button" class="secondary-button" data-weekly="today" ${weeklySelected.size ? "" : "disabled"}>Para hoje</button>
          <button type="button" class="secondary-button" data-weekly="tomorrow" ${weeklySelected.size ? "" : "disabled"}>Amanhã</button>
          <button type="button" class="secondary-button" data-weekly="monday" ${weeklySelected.size ? "" : "disabled"}>Segunda</button>
          <label class="weekly-date">Outra data <input type="date" id="weeklyDateInput" min="${todayIso}" ${weeklySelected.size ? "" : "disabled"} /></label>
          <button type="button" class="secondary-button" data-weekly="done" ${weeklySelected.size ? "" : "disabled"}>Concluir</button>
          <button type="button" class="delete-button" data-weekly="delete" ${weeklySelected.size ? "" : "disabled"}>Excluir</button>
        </div>`
        : `<p class="weekly-empty">Nada atrasado. 🎉</p>`}
    </section>

    <section class="weekly-section">
      <div class="weekly-section-head"><h3>Próximos 7 dias</h3></div>
      <div class="weekly-days">${days.map((d) => `
        <div class="weekly-day">
          <span class="weekly-day-label">${escapeHtml(d.label)}</span>
          <div class="weekly-day-bar"><span style="width:${(d.items.length / maxDay) * 100}%"></span></div>
          <span class="weekly-day-count">${d.items.length}</span>
          <small>${d.items.slice(0, 2).map((t) => escapeHtml((t.time ? t.time + " " : "") + t.title)).join(" · ")}${d.items.length > 2 ? ` e mais ${d.items.length - 2}` : ""}</small>
        </div>`).join("")}</div>
    </section>`;
}
function applyWeeklyAction(action, dateIso) {
  const selected = tasks.filter((t) => weeklySelected.has(t.id));
  if (!selected.length) return;
  if (action === "delete") {
    if (!confirm(`Excluir ${selected.length} ${selected.length === 1 ? "tarefa" : "tarefas"}?`)) return;
    tasks = tasks.filter((t) => !weeklySelected.has(t.id));
    showToast(`${selected.length} excluída${selected.length === 1 ? "" : "s"}`);
  } else if (action === "done") {
    selected.forEach((t) => {
      t.done = true;
      t.lastBucket = t.bucket;
      t.bucket = "Feito!";
      onTaskCompleted(t);
    });
    showToast(`${selected.length} concluída${selected.length === 1 ? "" : "s"}`);
  } else {
    const target = dateIso || (action === "today" ? today() : action === "tomorrow" ? inDays(1) : nextWeekdayIso(1));
    selected.forEach((t) => {
      t.date = target;
      if (["Amanhã", "Depois de Amanhã"].includes(t.bucket)) t.bucket = "Caixa de entrada";
    });
    showToast(`${selected.length} reagendada${selected.length === 1 ? "" : "s"} para ${formatFullDate(target)}`);
  }
  weeklySelected = new Set();
  save();
  render();
  renderWeeklyReview();
}
function initWeeklyReview() {
  $("#weeklyReviewClose")?.addEventListener("click", closeWeeklyReview);
  $("#weeklyReviewBackdrop")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeWeeklyReview(); });
  $("#weeklyReviewFinish")?.addEventListener("click", () => {
    userPreferences.lastWeeklyReview = today();
    savePreferences();
    closeWeeklyReview();
    render();
    showToast("Revisão da semana concluída ✨");
  });
  const body = $("#weeklyReviewBody");
  body?.addEventListener("change", (e) => {
    if (e.target.dataset.weeklyTask) {
      if (e.target.checked) weeklySelected.add(e.target.dataset.weeklyTask);
      else weeklySelected.delete(e.target.dataset.weeklyTask);
      renderWeeklyReview();
    } else if (e.target.id === "weeklyDateInput" && e.target.value) {
      applyWeeklyAction("date", e.target.value);
    }
  });
  body?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-weekly]");
    if (!btn) return;
    if (btn.dataset.weekly === "select-all") {
      const overdue = overdueTasks();
      weeklySelected = weeklySelected.size === overdue.length ? new Set() : new Set(overdue.map((t) => t.id));
      renderWeeklyReview();
      return;
    }
    applyWeeklyAction(btn.dataset.weekly);
  });
  $("#weeklyBannerOpen")?.addEventListener("click", openWeeklyReview);
}
// Chamada no render da tela Hoje: aparece no dia da revisão (se ainda não
// foi feita) ou quando há muitas tarefas atrasadas escondidas.
function renderWeeklyBanner() {
  const banner = $("#weeklyBanner");
  if (!banner) return;
  const overdue = overdueTasks().length;
  const isReviewDay = Boolean(userPreferences.weeklyReviewTime) && new Date().getDay() === userPreferences.weeklyReviewDay && userPreferences.lastWeeklyReview !== today();
  const show = currentView === "today" && (isReviewDay || overdue >= 3);
  banner.classList.toggle("hidden", !show);
  if (!show) return;
  $("#weeklyBannerText").textContent = isReviewDay
    ? `Hoje é dia da revisão da semana${overdue ? ` · ${overdue} ${overdue === 1 ? "tarefa atrasada" : "tarefas atrasadas"}` : ""}.`
    : `${overdue} tarefas atrasadas. Dá para reagendar todas de uma vez.`;
}

// ===== Busca geral =====
// Uma busca só para o app inteiro: tarefas, tópicos da Biblioteca de estudos
// (pelas fontes também), gastos de todos os meses e as Listas (mercado, consumo, resolver). Abre pelo 🔍 do topo, por "/"
// ou Ctrl+K. Senhas ficam de fora de propósito: o cofre é cifrado e nada dele
// deve ser lido fora da tela de Senhas.
const GLOBAL_SEARCH_PER_GROUP = 6;
let globalSearchQuery = "";

function globalSearchMatches(query, parts) {
  const hay = parts.map(normalizeSearchText).join("\n");
  return query.split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

// Grupos de resultados: { label, items: [{ title, sub, open }] }.
function globalSearchResults(raw) {
  const query = normalizeSearchText(raw);
  if (query.length < 2) return [];
  const groups = [];
  const add = (label, items) => { if (items.length) groups.push({ label, items }); };

  add("Tarefas", tasks.filter((t) => globalSearchMatches(query, [t.title, t.notes, t.bucket, ...t.steps.map((s) => s.title)]))
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.date || "9999").localeCompare(b.date || "9999"))
    .map((t) => ({
      title: t.title,
      sub: [t.done ? "concluída" : "", t.date ? formatDate(t.date) : "sem data", t.bucket].filter(Boolean).join(" · "),
      open: () => openTaskModal(t)
    })));

  add("Estudos", estSearch(query).map((s) => ({
    title: "📚 " + s.name,
    sub: [EDITAL_DISCIPLINE_BY_ID.get(s.disciplineId).name, EST_STATUS[estProgress(s.id).status]].join(" · "),
    open: () => { currentView = "studies"; render(); estGoSubject(s.id); }
  })));

  const money = [];
  financeState.months.forEach((m, monthIndex) => {
    [["fixed", "Fixo"], ["variable", "Variável"]].forEach(([kind, label]) => m[kind].forEach((e) => {
      if (!globalSearchMatches(query, [e.name, e.category])) return;
      money.push({
        key: m.key,
        title: e.name || "(sem nome)",
        sub: [formatMoney(e.value), label + (e.category ? " · " + e.category : ""), monthLabelFor(m.key)].join(" · "),
        open: () => {
          currentView = "finance";
          financeJustEntered = false;
          financeActiveMonthIndex = monthIndex;
          render();
          showToast(`"${e.name}" está em ${monthLabelFor(m.key)} (${label.toLowerCase()}).`);
        }
      });
    }));
  });
  add("Finanças", money.sort((a, b) => b.key.localeCompare(a.key)));

  add("Listas", listsState.items.filter((i) => globalSearchMatches(query, [i.name, i.note, i.qty])).map((i) => {
    const list = LISTS.find((l) => l.id === i.list);
    return {
      title: `${list.icon} ${i.name}`,
      sub: [list.name, i.done ? (i.list === "resolver" ? "resolvida" : "comprado") : "pendente", i.note].filter(Boolean).join(" · "),
      open: () => { currentView = "lists"; listsTab = i.list; render(); }
    };
  }));

  const statusName = (s) => (READING_STATUSES.find((x) => x.id === s) || {}).name || "";
  add("Leituras", readingState.books.flatMap((b) => {
    const open = () => { currentView = "reading"; readingTab = b.status; render(); };
    const found = [];
    if (globalSearchMatches(query, [b.title, b.author, b.genre, b.review, b.note])) {
      found.push({ title: "📚 " + b.title, sub: [b.author, statusName(b.status)].filter(Boolean).join(" · "), open });
    }
    b.quotes.filter((q) => globalSearchMatches(query, [q.text])).forEach((q) => {
      found.push({ title: "❝ " + q.text.slice(0, 90) + (q.text.length > 90 ? "…" : ""), sub: [b.title, q.page ? "p. " + q.page : ""].filter(Boolean).join(" · "), open });
    });
    return found;
  }));
  return groups;
}

function ensureGlobalSearchModal() {
  let backdrop = $("#globalSearchBackdrop");
  if (backdrop) return backdrop;
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-backdrop hidden" id="globalSearchBackdrop">
      <section class="task-modal global-search-modal" role="dialog" aria-modal="true" aria-label="Buscar no Ritmo">
        <label class="studies-search gs-input" for="globalSearchInput">
          <svg class="studies-search-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M13 13l4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          <input id="globalSearchInput" type="search" placeholder="Buscar tarefas, estudos, julgados, gastos, produtos…" autocomplete="off" aria-label="Buscar no Ritmo" />
          <button type="button" class="icon-button" data-gs-close aria-label="Fechar">×</button>
        </label>
        <div class="gs-results" id="globalSearchResults" aria-live="polite"></div>
      </section>
    </div>`);
  backdrop = $("#globalSearchBackdrop");
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-gs-close]")) return closeGlobalSearch();
    const btn = e.target.closest("[data-gs]");
    if (!btn) return;
    const [g, i] = btn.dataset.gs.split("|").map(Number);
    const item = globalSearchLast[g] && globalSearchLast[g].items[i];
    closeGlobalSearch();
    if (item) item.open();
  });
  $("#globalSearchInput").addEventListener("input", (e) => { globalSearchQuery = e.target.value; renderGlobalSearch(); });
  $("#globalSearchInput").addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); closeGlobalSearch(); }
    if (e.key === "Enter") { e.preventDefault(); backdrop.querySelector("[data-gs]")?.click(); }
  });
  return backdrop;
}

let globalSearchLast = [];
function renderGlobalSearch() {
  const out = $("#globalSearchResults");
  if (!out) return;
  const q = globalSearchQuery.trim();
  if (normalizeSearchText(q).length < 2) {
    globalSearchLast = [];
    out.innerHTML = `<p class="gs-hint">Digite pelo menos 2 letras. Dica: aperte <kbd>/</kbd> em qualquer tela para buscar. As senhas não entram na busca.</p>`;
    return;
  }
  globalSearchLast = globalSearchResults(q);
  const query = normalizeSearchText(q);
  out.innerHTML = globalSearchLast.length ? globalSearchLast.map((g, gi) => `
    <section class="gs-group">
      <h3>${escapeHtml(g.label)} <span>${g.items.length}</span></h3>
      <ul>${g.items.slice(0, GLOBAL_SEARCH_PER_GROUP).map((it, i) => `
        <li><button type="button" data-gs="${gi}|${i}"><b>${highlightSearch(it.title, query)}</b><small>${escapeHtml(it.sub)}</small></button></li>`).join("")}
      </ul>
      ${g.items.length > GLOBAL_SEARCH_PER_GROUP ? `<p class="gs-more">e mais ${g.items.length - GLOBAL_SEARCH_PER_GROUP}. Refine a busca para ver.</p>` : ""}
    </section>`).join("") : `<p class="gs-hint">Nada encontrado para "${escapeHtml(q)}".</p>`;
}

function openGlobalSearch() {
  if (!passwordReady) return;
  ensureGlobalSearchModal().classList.remove("hidden");
  const input = $("#globalSearchInput");
  input.value = globalSearchQuery;
  renderGlobalSearch();
  setTimeout(() => { input.focus(); input.select(); }, 30);
}
function closeGlobalSearch() {
  $("#globalSearchBackdrop")?.classList.add("hidden");
}

function initGlobalSearch() {
  $("#globalSearchBtn")?.addEventListener("click", openGlobalSearch);
  document.addEventListener("keydown", (e) => {
    const typing = e.target.closest && e.target.closest("input, textarea, select, [contenteditable='true']");
    if ((e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
      if ($(".modal-backdrop:not(.hidden)") && !$("#globalSearchBackdrop:not(.hidden)")) return;
      e.preventDefault();
      openGlobalSearch();
    }
  });
}
// ===== Fechar o dia =====
// Botão na tela Hoje (fica em destaque a partir das 18h). Abre uma janela com
// as tarefas que ficaram pendentes hoje (e as que já estavam atrasadas). Cada item vai, num toque, para amanhã,
// para outro dia ou para "sem data"; tarefa repetida pode "pular" para a
// próxima vez. Em cima, o que foi feito hoje.
const CLOSE_DAY_HOUR = 18;

// Tudo o que está pendente até hoje (os blocos de estudo se adiam na Biblioteca).
function closeDayItems() {
  const now = today();
  const items = [];
  tasks.filter((t) => !t.done && ((t.date && t.date <= now) || (!t.date && t.bucket === "Hoje")))
    .sort((a, b) => (a.date || now).localeCompare(b.date || now) || (a.time || "").localeCompare(b.time || ""))
    .forEach((t) => items.push({ kind: "task", id: t.id, title: t.title, late: Boolean(t.date && t.date < now), repeat: ["daily", "weekly", "monthly"].includes(t.repeat), sub: [t.date && t.date < now ? "atrasada desde " + formatDate(t.date) : "", t.time, t.bucket && !["Hoje", "Caixa de entrada"].includes(t.bucket) ? t.bucket : ""].filter(Boolean).join(" · ") }));
  return items;
}

function closeDayDoneToday() {
  const now = today();
  const isToday = (ms) => ms && toIsoDate(new Date(ms)) === now;
  const doneTasks = tasks.filter((t) => t.done && isToday(t.completedAt)).length;
  return { doneTasks, reviews: estReviewsDoneOn(now) };
}

function updateCloseDayButton() {
  const btn = $("#closeDayBtn");
  if (!btn) return;
  const show = currentView === "today" && passwordReady;
  btn.classList.toggle("hidden", !show);
  if (!show) return;
  const n = closeDayItems().length;
  btn.classList.toggle("evening", new Date().getHours() >= CLOSE_DAY_HOUR);
  btn.textContent = n ? `Fechar o dia · ${plural(n, "pendente", "pendentes")}` : "Fechar o dia";
}

function ensureCloseDayModal() {
  let backdrop = $("#closeDayBackdrop");
  if (backdrop) return backdrop;
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-backdrop hidden" id="closeDayBackdrop">
      <section class="task-modal close-day-modal" role="dialog" aria-modal="true" aria-labelledby="closeDayTitle">
        <div class="modal-header">
          <div><p class="debt-pay-eyebrow" id="closeDayDate"></p><h2 id="closeDayTitle">Fechar o dia</h2></div>
          <button type="button" class="icon-button" data-cd-close aria-label="Fechar">×</button>
        </div>
        <p class="cd-summary" id="closeDaySummary"></p>
        <div id="closeDayList"></div>
        <div class="modal-actions" style="display: flex; justify-content: flex-end; gap: 8px;">
          <button type="button" class="secondary-button" data-cd-close>Fechar</button>
          <button type="button" class="primary-button" data-cd-all>Tudo para amanhã</button>
        </div>
      </section>
    </div>`);
  backdrop = $("#closeDayBackdrop");
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-cd-close]")) return closeCloseDay();
    if (e.target.closest("[data-cd-all]")) return closeDayMoveAll();
    // O campo de data fica invisível sobre o 📅: abre o calendário do aparelho.
    if (e.target.matches("[data-cd-date]")) { try { e.target.showPicker(); } catch {} return; }
    const btn = e.target.closest("[data-cd]");
    if (!btn) return;
    const row = btn.closest("[data-cd-item]");
    const [kind, ...rest] = row.dataset.cdItem.split(":");
    closeDayAct(kind, rest.join(":"), btn.dataset.cd);
  });
  backdrop.addEventListener("change", (e) => {
    const input = e.target.closest("[data-cd-date]");
    if (!input || !input.value) return;
    const row = input.closest("[data-cd-item]");
    const [kind, ...rest] = row.dataset.cdItem.split(":");
    closeDayAct(kind, rest.join(":"), "date", input.value);
  });
  return backdrop;
}

function openCloseDay() {
  ensureCloseDayModal().classList.remove("hidden");
  renderCloseDay();
}
function closeCloseDay() {
  $("#closeDayBackdrop")?.classList.add("hidden");
  render();
}

function renderCloseDay() {
  const backdrop = $("#closeDayBackdrop");
  if (!backdrop || backdrop.classList.contains("hidden")) return;
  const items = closeDayItems();
  const done = closeDayDoneToday();
  const dateLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  $("#closeDayDate").textContent = dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1);
  const doneParts = [done.doneTasks ? plural(done.doneTasks, "tarefa concluída", "tarefas concluídas") : "", done.reviews ? plural(done.reviews, "revisão feita", "revisões feitas") : ""].filter(Boolean);
  $("#closeDaySummary").textContent = (doneParts.length ? `Hoje: ${doneParts.join(" e ")}. ` : "") +
    (items.length ? `${items.length === 1 ? "Ficou 1 item" : `Ficaram ${items.length} itens`} para decidir:` : "Nada pendente. Bom descanso! 🌙");
  const tomorrow = addDaysIso(today(), 1);
  $("#closeDayList").innerHTML = items.length ? `<ul class="cd-list">${items.map((it) => `
    <li data-cd-item="${it.kind}:${escapeHtml(it.id)}" class="${it.late ? "late" : ""}">
      <div class="cd-what"><b>${escapeHtml(it.title)}</b>${it.sub ? `<small>${escapeHtml(it.sub)}</small>` : ""}</div>
      <div class="cd-actions">
        <button type="button" class="hj-btn" data-cd="done" title="Marcar como feita">✓ Feita</button>
        <button type="button" class="hj-btn primary" data-cd="tomorrow">Amanhã</button>
        <label class="cd-date" title="Outro dia"><span>📅</span><input type="date" data-cd-date min="${tomorrow}" aria-label="Outro dia para ${escapeHtml(it.title)}" /></label>
        ${it.repeat ? `<button type="button" class="hj-btn" data-cd="skip">Pular</button>` : ""}
        <button type="button" class="hj-btn" data-cd="nodate">Sem data</button>
      </div>
    </li>`).join("")}</ul>` : "";
  backdrop.querySelector("[data-cd-all]").classList.toggle("hidden", !items.length);
}

// Muda o dia de um item sem salvar nem redesenhar (closeDayAct e "Tudo para
// amanhã" salvam uma vez no fim).
function closeDaySetDate(kind, id, iso) {
  const t = tasks.find((x) => x.id === id);
  if (!t) return false;
  t.date = iso;
  t.slot = "";
  t.routineOrder = undefined;
  if (WEEK_PLAN_TIME_BUCKETS.includes(t.bucket)) t.bucket = iso ? "Esta Semana" : "Caixa de entrada";
  return true;
}

function closeDayAct(kind, id, action, value) {
  const tomorrow = addDaysIso(today(), 1);
  if (action === "done") {
    toggleTask(id);
  } else {
    let iso = action === "tomorrow" ? tomorrow : action === "date" ? value : "";
    if (action === "skip") {
      const t = tasks.find((x) => x.id === id);
      iso = t ? nextRecurrenceDate(t.date || today(), t.repeat) : "";
      for (let guard = 0; iso && iso <= today() && guard < 400; guard++) iso = nextRecurrenceDate(iso, t.repeat);
    }
    if (!closeDaySetDate(kind, id, iso)) return;
    save();
  }
  render();
  renderCalendar();
  renderCloseDay();
}

function closeDayMoveAll() {
  const tomorrow = addDaysIso(today(), 1);
  const items = closeDayItems();
  let changed = false;
  items.forEach((it) => { if (closeDaySetDate(it.kind, it.id, tomorrow)) changed = true; });
  if (changed) save();
  render();
  renderCalendar();
  renderCloseDay();
  showToast(`${plural(items.length, "item foi", "itens foram")} para amanhã. Bom descanso! 🌙`);
}

function initCloseDay() {
  $("#closeDayBtn")?.addEventListener("click", openCloseDay);
}
// ===== Cartão "Seu dia" (tela Hoje) =====
// Junta num lugar só o que está espalhado por várias telas: lembretes das
// Listas, revisões que vencem e contas e parcelas do dia, com os botões para resolver ali mesmo.
function yourDayItems() {
  const iso = today();
  const now = new Date();
  const items = [];

  listsRemindersDue(iso).forEach((i) => {
    const list = LISTS.find((l) => l.id === i.list);
    items.push({
      icon: list.icon,
      kind: "list",
      text: `${i.name} · ${list.name}${i.remindOn < iso ? " · lembrete de " + formatShortDate(i.remindOn) : i.remindAt ? " · " + i.remindAt : ""}`,
      alert: i.remindOn < iso,
      action: { label: i.list === "resolver" ? "Resolvi" : "Comprei", yd: "list", id: i.id }
    });
  });

  const dueToday = estReviewsDueOn(iso);
  const overdue = estReviewsLateOn(iso);
  if (dueToday || overdue) {
    items.push({
      icon: "🔁",
      kind: "reviews",
      text: plural(dueToday + overdue, "revisão", "revisões") + (overdue ? ` (${plural(overdue, "atrasada", "atrasadas")})` : ""),
      action: { label: "Revisar", yd: "reviews" }
    });
  }

  const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
  if (month) {
    month.fixed.forEach((e) => {
      if (!e.dueDay || e.paid) return;
      const due = toIsoDate(financeDueDate(month.key, e.dueDay));
      if (due > iso) return;
      items.push({
        icon: "💸",
        text: `${e.name || "Conta"} · ${formatMoney(e.value)} ${due === iso ? "vence hoje" : "venceu " + formatShortDate(due)}`,
        alert: due < iso,
        action: { label: "Paguei", yd: "bill", id: e.id }
      });
    });
  }
  (financeState.debts || []).forEach((d) => {
    const days = debtDueDays(d);
    if (days === null || days > 0 || !d.installment || debtMatchingFixed(d, month)) return;
    items.push({
      icon: "🧾",
      text: `Parcela ${d.name} · ${formatMoney(d.installment)} ${days === 0 ? "vence hoje" : "atrasada"}`,
      alert: days < 0,
      action: { label: "Paguei", yd: "debt", id: d.id }
    });
  });

  return items;
}

function renderYourDay() {
  const card = $("#yourDayCard");
  if (!card) return;
  let items = currentView === "today" && passwordReady ? yourDayItems() : [];
  // Na tela Hoje em blocos o estudo fica no quadro à parte: aqui ficam
  // lembretes das listas, contas e parcelas.
  if (routineUsesLayout()) items = items.filter((i) => i.kind !== "reviews");
  card.classList.toggle("hidden", !items.length);
  if (!items.length) { card.innerHTML = ""; return; }
  const pending = items.filter((i) => !i.done).length;
  card.innerHTML = `
    <header class="yd-head">
      <span class="focus-label">SEU DIA</span>
      <small>${pending ? plural(pending, "coisa para resolver", "coisas para resolver") : "Tudo em dia ✨"}</small>
    </header>
    <ul class="yd-list">${items.map((i) => `
      <li class="yd-item${i.done ? " done" : ""}${i.alert ? " alert" : ""}">
        <span class="yd-icon" aria-hidden="true">${i.done ? "✓" : i.icon}</span>
        <span class="yd-text">${escapeHtml(i.done ? i.doneText : i.text)}</span>
        ${i.action ? `<button type="button" class="yd-btn" data-yd="${i.action.yd}"${i.action.id ? ` data-id="${escapeHtml(i.action.id)}"` : ""}>${escapeHtml(i.action.label)}</button>` : ""}
      </li>`).join("")}</ul>`;
}

function initYourDay() {
  $("#yourDayCard")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-yd]");
    if (!btn) return;
    const id = btn.dataset.id || "";
    const iso = today();
    switch (btn.dataset.yd) {
      case "list": {
        listsToggle(id, true);
        showToast("Marcado na lista ✓");
        render();
        return;
      }
      case "reviews":
        currentView = "studies";
        studiesTab = "dia";
        render();
        return;
      case "bill": {
        const month = financeState.months.find((m) => m.key === financeMonthKeyNow());
        const entry = month && month.fixed.find((e) => e.id === id);
        if (!entry) return;
        entry.paid = true;
        saveFinance();
        showToast(`"${entry.name || "Conta"}" marcada como paga`);
        break;
      }
      case "debt": {
        const debt = (financeState.debts || []).find((d) => d.id === id);
        if (debt) openDebtPayModal(debt);
        return;
      }
      default:
        return;
    }
    renderYourDay();
  });
}
// ===== Google Agenda =====
// A conexão (refresh token) fica no servidor (função "google-agenda"). O app
// manda as tarefas com data e horário; o servidor cria/atualiza/apaga os eventos,
// devolve os outros eventos da agenda e as edições feitas no Google.
const GCAL_ENDPOINT = aiFunctionUrl("google-agenda");
let gcalSyncTimer = null;
let gcalSyncing = false;
const pendingGoogleStatus = new URLSearchParams(location.search).get("google") || "";

function gcalKey() { return "ritmo-gcal-v1:" + (authUser ? authUser.uid : "anon"); }
function gcalState() {
  try { return JSON.parse(localStorage.getItem(gcalKey()) || "null") || { connected: false, events: [] }; }
  catch { return { connected: false, events: [] }; }
}
function gcalSave(patch) {
  const next = { ...gcalState(), ...patch };
  try { localStorage.setItem(gcalKey(), JSON.stringify(next)); } catch {}
  return next;
}
async function gcalCall(body) {
  const response = await fetch(GCAL_ENDPOINT, { method: "POST", headers: await aiRequestHeaders(), body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || "Erro no Google Agenda."), { code: data.code });
  return data;
}
function gcalEventsOn(iso) {
  const state = gcalState();
  if (!state.connected) return [];
  return (state.events || [])
    .filter((ev) => ev.allDay ? (iso >= ev.date && iso < (ev.endDate || ev.date) || iso === ev.date) : ev.date === iso)
    .sort((a, b) => (a.time || "").localeCompare(b.time || ""));
}

async function gcalRefreshStatus() {
  if (!authUser || isOffline()) return;
  try {
    const status = await gcalCall({ action: "status" });
    gcalSave({ connected: status.connected, email: status.email, lastSync: status.lastSync, error: "" });
    if (status.connected) gcalSyncSoon(3000);
  } catch (error) {
    gcalSave({ error: error.code === "not-configured" ? "not-configured" : "" });
  }
  if (currentView === "calendar") renderGoogleCalendarBar();
}

function gcalSyncSoon(delay = 20000) {
  if (!authUser || !gcalState().connected) return;
  clearTimeout(gcalSyncTimer);
  gcalSyncTimer = setTimeout(gcalSync, delay);
}

async function gcalSync(manual = false) {
  if (gcalSyncing || !authUser || !stateHydrated || isOffline() || !gcalState().connected) return;
  gcalSyncing = true;
  if (currentView === "calendar") renderGoogleCalendarBar();
  try {
    const payload = tasks
      .filter((t) => t.date && t.time && t.title)
      .map((t) => ({ id: t.id, title: t.title, date: t.date, time: t.time, notes: t.notes || "" }));
    const result = await gcalCall({ action: "sync", tasks: payload, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo" });
    if (!result.connected) {
      gcalSave({ connected: false, events: [], error: "revoked" });
      if (manual) showToast("A permissão do Google Agenda foi removida. Conecte de novo.");
      return;
    }
    let changed = 0;
    (result.taskUpdates || []).forEach((u) => {
      const task = tasks.find((t) => t.id === u.id);
      if (!task) return;
      task.title = u.title;
      task.date = u.date;
      task.time = u.time;
      changed++;
    });
    gcalSave({ connected: true, email: result.email, events: result.events || [], lastSync: new Date().toISOString(), error: "" });
    if (changed) {
      save();
      showToast(`${changed === 1 ? "1 tarefa atualizada" : changed + " tarefas atualizadas"} a partir do Google Agenda`);
    } else if (manual) {
      showToast("Google Agenda sincronizado");
    }
    if (result.more) gcalSyncSoon(5000);
    render();
  } catch (error) {
    console.warn("Sincronização com o Google Agenda falhou:", error);
    gcalSave({ error: error.code === "not-configured" ? "not-configured" : "sync" });
    if (manual) alert("Não foi possível sincronizar com o Google Agenda: " + error.message);
  } finally {
    gcalSyncing = false;
    if (currentView === "calendar") renderGoogleCalendarBar();
  }
}

async function gcalConnect() {
  try {
    const { url } = await gcalCall({ action: "auth-url", returnTo: location.origin });
    location.href = url;
  } catch (error) {
    alert(error.code === "not-configured"
      ? "A conexão com o Google Agenda ainda não foi configurada no servidor. Falta cadastrar o app no Google Cloud (passo a passo enviado no chat)."
      : "Não foi possível abrir a conexão com o Google: " + error.message);
  }
}

async function gcalDisconnect() {
  if (!confirm("Desconectar o Google Agenda? Os eventos já criados continuam na sua agenda, mas deixam de ser atualizados pelo Ritmo.")) return;
  try {
    await gcalCall({ action: "disconnect" });
    gcalSave({ connected: false, events: [], email: "", lastSync: null, error: "" });
    render();
    showToast("Google Agenda desconectado");
  } catch (error) {
    alert("Não foi possível desconectar: " + error.message);
  }
}

// Enquanto o app não estiver cadastrado no Google Cloud (segredos no servidor),
// a barra fica escondida em vez de oferecer um "Conectar" que só dá erro.
// A checagem é feita uma vez por sessão.
let gcalServerConfigured = (() => {
  try { const v = sessionStorage.getItem("ritmo-gcal-configured"); return v === null ? null : v === "1"; } catch (e) { return null; }
})();
let gcalProbeTried = false;
async function gcalProbeServer() {
  if (gcalServerConfigured !== null || gcalProbeTried || !authUser || isOffline()) return;
  gcalProbeTried = true;
  try {
    await gcalCall({ action: "status" });
    gcalServerConfigured = true;
  } catch (error) {
    if (error && error.code === "not-configured") gcalServerConfigured = false;
  }
  if (gcalServerConfigured !== null) {
    try { sessionStorage.setItem("ritmo-gcal-configured", gcalServerConfigured ? "1" : "0"); } catch (e) {}
    if (currentView === "calendar") renderGoogleCalendarBar();
  }
}

function renderGoogleCalendarBar() {
  const bar = $("#gcalBar");
  if (!bar) return;
  const state = gcalState();
  const hideBar = !state.connected && gcalServerConfigured !== true;
  bar.classList.toggle("hidden", hideBar);
  if (!state.connected && gcalServerConfigured === null) gcalProbeServer();
  const ago = state.lastSync ? Math.round((Date.now() - Date.parse(state.lastSync)) / 60000) : null;
  const agoText = ago === null ? "" : ago < 1 ? "agora" : ago < 60 ? `há ${ago} min` : `há ${Math.round(ago / 60)} h`;
  if (!state.connected) {
    bar.innerHTML = `
      <span class="gcal-logo" aria-hidden="true">G</span>
      <div class="gcal-text"><strong>Google Agenda</strong><small>${state.error === "revoked" ? "A permissão foi removida na conta Google. Conecte de novo." : "Tarefas com horário viram eventos, e sua agenda aparece aqui."}</small></div>
      <button type="button" class="primary-button gcal-btn" data-gcal="connect">Conectar</button>`;
  } else {
    bar.innerHTML = `
      <span class="gcal-logo on" aria-hidden="true">G</span>
      <div class="gcal-text"><strong>Google Agenda${state.email ? " · " + escapeHtml(state.email) : ""}</strong><small>${gcalSyncing ? "Sincronizando…" : state.error === "sync" ? "Última sincronização falhou." : agoText ? "Sincronizado " + agoText : "Conectado"}</small></div>
      <button type="button" class="secondary-button gcal-btn" data-gcal="sync" ${gcalSyncing ? "disabled" : ""}>Sincronizar</button>
      <button type="button" class="gcal-link" data-gcal="disconnect">Desconectar</button>`;
  }
  const dayWrap = $("#gcalDayEvents");
  if (dayWrap) {
    const events = gcalEventsOn(calSelectedDate);
    dayWrap.classList.toggle("hidden", !events.length);
    dayWrap.innerHTML = events.length ? `
      <h3>Na sua agenda Google · ${escapeHtml(formatFullDate(calSelectedDate))}</h3>
      <ul>${events.map((ev) => `
        <li>
          <span class="gcal-time">${ev.allDay ? "Dia todo" : escapeHtml(ev.time + (ev.endTime && ev.endDate === ev.date ? "–" + ev.endTime : ""))}</span>
          <span class="gcal-title">${escapeHtml(ev.title)}${ev.location ? `<small>${escapeHtml(ev.location)}</small>` : ""}</span>
          ${ev.link ? `<a href="${escapeHtml(ev.link)}" target="_blank" rel="noopener" class="gcal-open">Abrir</a>` : ""}
        </li>`).join("")}</ul>` : "";
  }
}

function initGoogleCalendar() {
  $("#gcalBar")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-gcal]");
    if (!btn) return;
    if (btn.dataset.gcal === "connect") gcalConnect();
    if (btn.dataset.gcal === "sync") gcalSync(true);
    if (btn.dataset.gcal === "disconnect") gcalDisconnect();
  });
  setInterval(() => gcalSyncSoon(1000), 15 * 60 * 1000);
  window.addEventListener("online", () => gcalSyncSoon(4000));
}

// ---- Abrir a tela certa ao tocar numa notificação ----
let pendingDeepLink = new URLSearchParams(location.search).get("abrir") || "";
function openDeepLink(target) {
  if (!target) return;
  if (!passwordReady) { pendingDeepLink = target; return; }
  pendingDeepLink = "";
  if (location.search.includes("abrir=")) history.replaceState(null, "", location.pathname);
  const views = { financas: "finance", listas: "lists", leituras: "reading", beleza: "lists", revisoes: "studies", hoje: "today", senhas: "vault" };
  // Atalhos do ícone do app (manifest.json → shortcuts).
  if (target === "nova-tarefa") { currentView = "today"; render(); openTaskModal(); return; }
  if (target === "novo-gasto") {
    currentView = "finance";
    financeJustEntered = true;
    render();
    // Abre na aba Agora com o cursor no valor do gasto rápido.
    $("#finQuick input[name='value']")?.focus();
    return;
  }
  if (target === "compras") { currentView = "lists"; listsTab = "mercado"; render(); return; }
  if (target === "revisao-semanal") { currentView = "today"; render(); openWeeklyReview(); return; }

  if (target === "agenda") {
    currentView = "calendar";
    render();
    const messages = {
      ok: "Google Agenda conectado. Sincronizando suas tarefas…",
      negado: "A conexão com o Google Agenda foi cancelada.",
      expirado: "O pedido de conexão expirou. Tente conectar de novo.",
      "sem-permissao-offline": "O Google não liberou o acesso contínuo. Remova o Ritmo em myaccount.google.com/permissions e conecte de novo.",
      erro: "Não foi possível concluir a conexão com o Google Agenda."
    };
    if (pendingGoogleStatus === "ok") { gcalSave({ connected: true, error: "" }); gcalRefreshStatus(); gcalSync(); }
    if (messages[pendingGoogleStatus]) showToast(messages[pendingGoogleStatus]);
    return;
  }
  if (views[target]) {
    currentView = views[target];
    if (target === "revisoes") studiesTab = "dia";
    if (target === "financas") financeJustEntered = true;
    render();
  }
}
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data && event.data.type === "OPEN_TARGET") openDeepLink(event.data.target);
  });
}

// Ao entrar: confere se a inscrição deste aparelho ainda existe (o navegador
// pode tê-la descartado) e reenvia ao servidor para mantê-la associada à conta.
async function refreshPushSubscription() {
  updatePushButton();
  if (!authUser || !pushSupportedHere() || !isPushEnabledHere()) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription || Notification.permission !== "granted") {
      localStorage.removeItem(pushEnabledKey());
      updatePushButton();
      return;
    }
    await callPushFunction({ action: "subscribe", subscription: subscription.toJSON() });
    localStorage.setItem(pushEnabledKey(), subscription.endpoint);
  } catch (error) {
    console.warn("Não foi possível atualizar a inscrição de push:", error);
  }
}

function openTaskModal(task, preset) {
  const isEditing = Boolean(task);
  $("#modalTitle").textContent = isEditing ? "Editar tarefa" : "Nova tarefa";
  $("#taskId").value = task?.id || "";
  $("#taskName").value = task?.title || "";
  
  let defaultDate = "";
  if (currentView === "calendar") {
    defaultDate = calSelectedDate;
  } else if (currentView === "today") {
    defaultDate = today();
  }
  
  if (preset && preset.date) defaultDate = preset.date;
  $("#taskDate").value = task?.date || defaultDate;
  $("#taskTime").value = task?.time || "";
  $("#taskPriority").value = task?.priority || "medium";
  $("#taskReminder").value = task?.reminder || "none";

  let defaultBucket = "Hoje";
  if (currentView === "week") {
    defaultBucket = "Esta Semana";
  } else if (currentView === "calendar") {
    defaultBucket = "";
  }

$("#taskBucket").value = task?.bucket || defaultBucket;
  const bucketEl = $("#taskBucket");
  bucketEl.onchange = () => { if (bucketEl.value === "Amanhã") $("#taskDate").value = inDays(1); };
  $("#taskNotes").value = task?.notes || "";
  $("#taskRepeat").value = task?.repeat || "none";
  draftSteps = task ? structuredClone(task.steps) : [];
  renderStepEditor();
  resetTaskSlotPicker(task, preset);
  $("#deleteTaskBtn").classList.toggle("hidden", !isEditing);
  $("#modalBackdrop").classList.remove("hidden");
  setTimeout(() => $("#taskName").focus(), 50);
}

function closeTaskModal() {
  $("#modalBackdrop").classList.add("hidden");
  $("#taskForm").reset();
  draftSteps = [];
}

function addStep() {
  const input = $("#newStepInput");
  const title = input.value.trim();
  if (!title) return input.focus();
  draftSteps.push({ id: makeId(), title, done: false, group: "" });
  input.value = "";
  renderStepEditor();
  input.focus();
}

function submitTask(event) {
  event.preventDefault();
  const id = $("#taskId").value;
  const data = {
    title: $("#taskName").value.trim(),
    date: $("#taskDate").value,
    time: $("#taskTime").value,
    priority: $("#taskPriority").value,
    reminder: $("#taskReminder").value,
    bucket: $("#taskBucket").value.trim() || "Caixa de entrada",
    notes: $("#taskNotes").value.trim(),
    repeat: $("#taskRepeat").value,
    slot: taskSlotValue(),
    steps: draftSteps.map((step) => ({ ...step, title: step.title.trim() })).filter((step) => step.title)
  };
  if (!data.title) return;
  if (data.bucket === "Amanhã" && !data.date) data.date = inDays(1);
  const oldTask = id ? tasks.find((task) => task.id === id) : null;
  if (oldTask) {
    Object.assign(oldTask, data);
  } else if (id) {
    // A tarefa foi excluída em outro aparelho com a janela aberta: o que a
    // pessoa acabou de salvar não se perde (antes dava erro e a janela travava).
    tasks.unshift(normalizeTask({ id, ...data, done: false }));
  } else {
    tasks.unshift(normalizeTask({ id: makeId(), ...data, done: false }));
  }
  save();
  closeTaskModal();
  render();
}

function deleteTask() {
  const id = $("#taskId").value;
  if (!id) return;
  tasks = tasks.filter((task) => task.id !== id);
  save();
  closeTaskModal();
  render();
}

// "Baixar meus dados": um arquivo com todas as seções da conta. Usa a versão
// deste aparelho quando ela já está sincronizada (inclui o que ainda não
// subiu) e busca na nuvem as seções que o app não carrega, como a Saúde
// arquivada. As senhas vão como estão guardadas: cifradas, só abrem com a
// senha mestra.
async function exportAllData() {
  const button = $("#exportBtn");
  if (button) button.disabled = true;
  try {
    const sections = {};
    for (const { id, label } of BACKUP_SECTIONS) {
      let data = SYNCED_DOC_IDS.includes(id) && docHydrated(id) ? localDocData(id) : null;
      if (data == null) data = await fsPull(id).catch(() => null);
      if (data == null && SYNCED_DOC_IDS.includes(id)) data = localDocData(id);
      if (data != null) sections[id] = { label, data };
    }
    const file = {
      app: "Ritmo",
      version: 4,
      exportedAt: new Date().toISOString(),
      note: "Seção 7 (Senhas): conteúdo cifrado; só abre com a senha mestra.",
      sections
    };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
    link.download = "ritmo-meus-dados-" + today() + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    showToast(Object.keys(sections).length + " seções salvas no arquivo");
    return file;
  } finally {
    if (button) button.disabled = false;
  }
}

let toastTimeout;
function showToast(message) {
  const toast = $("#toastNotification");
  if (!toast) return;
  toast.innerHTML = `<span>✅</span> <span>${escapeHtml(message)}</span>`;
  toast.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toast.classList.remove("show");
  }, 2400);
}

function moveTaskToBucket(taskId, targetBucket) {
  const task = tasks.find((item) => item.id === taskId);
  if (!task) return;
  
  const wasDone = task.done;
  if (targetBucket === "Feito!") {
    task.done = true;
    task.lastBucket = task.bucket !== "Feito!" ? task.bucket : (task.lastBucket || "Hoje");
    task.bucket = "Feito!";
  } else {
    task.done = false;
    task.bucket = targetBucket;
  }

  showToast(`Tarefa movida para "${targetBucket}"`);
  if (!wasDone && task.done) onTaskCompleted(task);
  save();
  render();
}

let listDragTaskId = null;

function reorderTaskInList(draggedId, targetId, after) {
  const d = tasks.find((x) => x.id === draggedId);
  const t = tasks.find((x) => x.id === targetId);
  if (!d || !t || d.id === t.id) return;
  // Na tela Hoje em blocos a ordem é a da rotina, sem mexer na lista da tarefa.
  if (routineUsesLayout()) {
    reorderRoutineTask(draggedId, targetId, after);
    return;
  }

  const targetDone = Boolean(t.done);
  const bucket = t.bucket === "Feito!" ? t.bucket : t.bucket;
  const wasDone = Boolean(d.done);
  d.bucket = bucket;
  d.done = t.done;
  if (bucket === "Feito!") d.done = true;
  if (!wasDone && d.done) onTaskCompleted(d);
  if (d.done) d.lastBucket = d.lastBucket || d.bucket;
  else d.lastBucket = "";

  const scope = tasks.filter((x) => x.bucket === bucket && Boolean(x.done) === targetDone);
  scope.sort((a, b) => (Number.isFinite(a.order) ? a.order : Infinity) - (Number.isFinite(b.order) ? b.order : Infinity));
  const idx = scope.findIndex((x) => x.id === draggedId);
  if (idx >= 0) scope.splice(idx, 1);
  const tIdx = scope.findIndex((x) => x.id === targetId);
  if (tIdx < 0) return;
  scope.splice(tIdx + (after ? 1 : 0), 0, d);
  scope.forEach((x, i) => { x.order = i + 1; });

  save();
  render();
}

function setupSidebarDropTargets() {
  $$(".nav-item").forEach((button) => {
    const view = button.dataset.view;
    let targetBucketName = null;
    if (view === "today") targetBucketName = "Hoje";
    else if (view === "week") targetBucketName = "Esta Semana";

    if (!targetBucketName) return;

    button.addEventListener("dragover", (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      button.classList.add("drag-over");
    });

    button.addEventListener("dragleave", (event) => {
      if (!button.contains(event.relatedTarget)) {
        button.classList.remove("drag-over");
      }
    });

    button.addEventListener("drop", (event) => {
      event.preventDefault();
      button.classList.remove("drag-over");
      const taskId = event.dataTransfer.getData("text/plain");
      if (taskId) {
        moveTaskToBucket(taskId, targetBucketName);
      }
    });
  });
}

let touchDragTaskId = null;
let touchGhostEl = null;
let currentTouchTargetBtn = null;
let currentTouchTargetItem = null;
let currentTouchZone = null; // bloco da rotina (tela Hoje) sob o dedo

function setupTouchDrag(item, task) {
  let startX = 0, startY = 0, isDragging = false;

  item.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    startX = touch.clientX;
    startY = touch.clientY;
    isDragging = false;
  }, { passive: true });

  item.addEventListener("touchmove", (event) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;

    if (!isDragging && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
      isDragging = true;
      touchDragTaskId = task.id;
      item.classList.add("dragging");

      touchGhostEl = document.createElement("div");
      touchGhostEl.className = "touch-drag-ghost";
      touchGhostEl.textContent = task.title;
      document.body.appendChild(touchGhostEl);
    }

    if (isDragging && touchGhostEl) {
      touchGhostEl.style.left = touch.clientX + "px";
      touchGhostEl.style.top = touch.clientY + "px";

      const elemBelow = document.elementFromPoint(touch.clientX, touch.clientY);
      const navBtn = elemBelow?.closest(".nav-item");

      if (currentTouchTargetBtn && currentTouchTargetBtn !== navBtn) {
        currentTouchTargetBtn.classList.remove("drag-over");
      }

      if (navBtn && (navBtn.dataset.view === "today" || navBtn.dataset.view === "week" || navBtn.dataset.bucket)) {
        navBtn.classList.add("drag-over");
        currentTouchTargetBtn = navBtn;
      } else {
        currentTouchTargetBtn = null;
      }

      const taskItem = elemBelow?.closest(".task-item");
      if (taskItem && taskItem.dataset.taskid && taskItem.dataset.taskid !== touchDragTaskId) {
        $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
        currentTouchTargetItem = taskItem;
        const rect = taskItem.getBoundingClientRect();
        const after = touch.clientY - rect.top > rect.height / 2;
        taskItem.classList.toggle("drop-after", after);
        taskItem.classList.toggle("drop-before", !after);
      } else if (taskItem && taskItem.dataset.taskid === touchDragTaskId) {
        currentTouchTargetItem = null;
        $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
      }

      currentTouchZone = !taskItem && routineUsesLayout() ? routineDropZone(elemBelow) : null;
      $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
      if (currentTouchZone) {
        currentTouchTargetItem = null;
        $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
        currentTouchZone.el.classList.add("rt-drop-zone");
      }
    }
  }, { passive: true });

  item.addEventListener("touchend", () => {
    if (isDragging) {
      item.classList.remove("dragging");
      if (touchGhostEl) {
        touchGhostEl.remove();
        touchGhostEl = null;
      }
      if (currentTouchTargetItem && touchDragTaskId) {
        const after = currentTouchTargetItem.classList.contains("drop-after");
        reorderTaskInList(touchDragTaskId, currentTouchTargetItem.dataset.taskid, after);
      } else if (currentTouchZone && touchDragTaskId) {
        reorderRoutineTask(touchDragTaskId, null, false, currentTouchZone.slot);
      }
      $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
      $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
      currentTouchTargetItem = null;
      currentTouchZone = null;
      if (currentTouchTargetBtn) {
        currentTouchTargetBtn.classList.remove("drag-over");
        const view = currentTouchTargetBtn.dataset.view;
        let targetBucketName = null;
        if (view === "today") targetBucketName = "Hoje";
        else if (view === "week") targetBucketName = "Esta Semana";

        if (targetBucketName && touchDragTaskId) {
          moveTaskToBucket(touchDragTaskId, targetBucketName);
        }
        currentTouchTargetBtn = null;
      }
      touchDragTaskId = null;
      isDragging = false;
    }
  });

  item.addEventListener("touchcancel", () => {
    if (isDragging) {
      item.classList.remove("dragging");
      if (touchGhostEl) touchGhostEl.remove();
      if (currentTouchTargetBtn) currentTouchTargetBtn.classList.remove("drag-over");
      $$("#taskList .task-item").forEach((n) => n.classList.remove("drop-before", "drop-after"));
      touchDragTaskId = null;
      touchGhostEl = null;
      currentTouchTargetBtn = null;
      currentTouchTargetItem = null;
      currentTouchZone = null;
      $$(".rt-drop-zone").forEach((n) => n.classList.remove("rt-drop-zone"));
      isDragging = false;
    }
  });
}

function syncBucketsWithTasks() {
  const existingNames = new Set(userBuckets.map((b) => b.name));
  const ignored = new Set(["Hoje", "Esta Semana", "Caixa de entrada"]);
  let changed = false;
  tasks.forEach((t) => {
    if (t.bucket && !ignored.has(t.bucket) && !existingNames.has(t.bucket)) {
      const feitoIndex = userBuckets.findIndex((b) => b.name === "Feito!");
      if (feitoIndex !== -1) {
        userBuckets.splice(feitoIndex, 0, { name: t.bucket, icon: "📁" });
      } else {
        userBuckets.push({ name: t.bucket, icon: "📁" });
      }
      existingNames.add(t.bucket);
      changed = true;
    }
  });
  if (changed) saveBuckets();
}

function updateBucketOptions() {
  const datalist = $("#taskBucketOptions");
  if (!datalist) return;
  datalist.innerHTML = "";
  const allNames = ["Hoje", "Esta Semana", ...userBuckets.map((b) => b.name)];
  const unique = [...new Set(allNames)];
  unique.forEach((name) => {
    const opt = document.createElement("option");
    opt.value = name;
    datalist.appendChild(opt);
  });
}

// A lista continua gravada na tarefa (campo oculto no modal, ainda usado para
// sugerir o bloco), mas não aparece mais para editar nem tem telas no menu.
function refreshListOptions() {
  updateBucketOptions();
}
function updateSyncIndicator(isOnline, text) {
  const syncStatus = $("#syncStatus");
  if (!syncStatus) return;
  // Sem internet nada é "sincronizado", mesmo que uma gravação tenha "terminado"
  // (ela só ficou guardada no aparelho).
  if (isOnline && isOffline()) {
    isOnline = false;
    text = pendingDocs().size ? "Sem internet · alterações guardadas aqui" : "Sem internet";
  }
  syncStatus.innerHTML = `<span class="sync-dot ${isOnline ? '' : 'offline'}"></span> ${escapeHtml(text)}`;
}

let cloudSyncTimeout = null;
const STATE_ROW_ID = 1;

// ---- Helpers Firestore (SDK modular) ----
function fsDoc(id) {
  if (!fsDb || !window.__fbModular || !authUser) return null;
  return window.__fbModular.doc(fsDb, "users", authUser.uid, "ritmo_state", String(id));
}

// A assinatura da última escrita (fsLastWritten) é declarada junto das travas de
// sincronização, no topo do arquivo, porque também precisa ser limpa ao trocar
// de conta. Serve para ignorar o "eco" da própria gravação: sem isso, cada campo
// preenchido disparava uma escrita, o eco voltava e o app redesenhava a aba
// inteira — fazendo a rolagem pular para o topo no meio do preenchimento.

// JSON com chaves ordenadas (para comparar dois objetos independente da ordem em
// que o Firestore devolve os campos). Ignora chaves com valor undefined, que é o
// que o Firestore faz ao gravar (ignoreUndefinedProperties).
function stableStringify(value) {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  return "{" + Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort()
    .map((k) => JSON.stringify(k) + ":" + stableStringify(value[k]))
    .join(",") + "}";
}

// ===== Funcionar sem internet =====
// Sem conexão, as gravações NÃO vão para a fila do Firestore: essa fila
// regravaria o documento inteiro ao voltar a rede, apagando o que tivesse sido
// feito em outro aparelho nesse meio-tempo. Em vez disso:
//   1. a alteração fica no aparelho (localStorage, como já acontecia) e o
//      documento é marcado como "pendente";
//   2. guardamos a "base": a última versão que este aparelho sincronizou;
//   3. quando a conexão volta, juntamos base + versão local + versão da nuvem
//      (merge de três vias, item por item nas listas com id) e gravamos o
//      resultado — as mudanças dos dois lados ficam.
const SYNCED_DOC_IDS = [1, 2, 7, 11, 12, 13];
const reconcilingDocs = new Set();
const syncErrors = new Map();
const syncSuccessAt = new Map();
const SYNC_DOC_LABELS = { 1: "Tarefas e listas", 2: "Finanças", 5: "Beleza", 7: "Senhas (cifradas)", 11: "Listas", 12: "Estudos", 13: "Leituras" };

function docHydrated(id) {
  return ({ 1: stateHydrated, 2: financeHydrated, 7: vaultHydrated, 11: listsHydrated, 12: estHydrated, 13: readingHydrated })[Number(id)] === true;
}

// Usado pelo painel "Estado da sincronização" (dentro de Backups).
function syncDiagnostics() {
  return SYNCED_DOC_IDS.map((id) => {
    const error = syncErrors.get(String(id));
    const okAt = syncSuccessAt.get(String(id));
    let status = "ok";
    let detail = okAt ? "Enviado nesta sessão" : "Sem alterações nesta sessão";
    if (error) { status = "error"; detail = "Erro ao salvar: " + error.message; }
    else if (isDocPending(id)) { status = "pending"; detail = isOffline() ? "Alterações guardadas aqui (sem internet)" : "Alterações guardadas aqui, aguardando envio"; }
    else if (!docHydrated(id)) { status = "waiting"; detail = "Aguardando a resposta da nuvem"; }
    return { id, label: SYNC_DOC_LABELS[id] || ("Documento " + id), status, detail };
  });
}

// "Forçar envio agora": junta o que está neste aparelho com o que está na
// nuvem e grava, mesmo que o documento ainda não tenha sido liberado.
async function forceSyncAllDocs() {
  if (!authUser || !fsDb) { showToast("Entre na sua conta para sincronizar."); return; }
  if (isOffline()) { showToast("Sem internet: as alterações sobem sozinhas quando a conexão voltar."); return; }
  updateSyncIndicator(true, "Enviando alterações…");
  for (const id of SYNCED_DOC_IDS) {
    try { await reconcileDoc(id); } catch (error) { console.warn("Força de envio falhou no doc " + id + ":", error); }
  }
  renderSyncDiagnostics();
  const failed = syncDiagnostics().filter((d) => d.status === "error");
  showToast(failed.length ? `Não foi possível enviar: ${failed.map((d) => d.label).join(", ")}` : "Tudo enviado para a nuvem");
  if (!failed.length) updateSyncIndicator(true, "Sincronizado");
}

// Rede de segurança contra o pior defeito possível aqui: um documento que
// nunca recebe a resposta do servidor nunca é liberado para gravar, então
// tudo o que é feito neste aparelho fica só nele — em silêncio. Se depois de
// alguns segundos ainda faltar resposta, perguntamos direto ao servidor. Se a
// pergunta funcionar, o documento é liberado; se falhar, o motivo aparece no
// painel "Estado da sincronização" em vez de sumir no console.
let hydrationWatchdogTimer = null;
async function ensureDocsHydrated() {
  estMigrate(); // tenta de novo se a cópia da biblioteca anterior ficou para depois
  if (!authUser || !fsDb || !window.__fbModular || isOffline()) return;
  const missing = SYNCED_DOC_IDS.filter((id) => !docHydrated(id));
  if (!missing.length) return;
  for (const id of missing) {
    const ref = fsDoc(id);
    if (!ref) continue;
    try {
      const snap = await window.__fbModular.getDocFromServer(ref);
      const data = snap.exists() ? snap.data() && snap.data().data : null;
      syncErrors.delete(String(id));
      if (isDocPending(id)) { markDocHydrated(id); reconcileDoc(id, data); continue; }
      if (data) {
        let serialized = "";
        try { serialized = stableStringify(data); } catch (e) {}
        if (serialized && hasUnsyncedLocalChanges(id, serialized)) {
          markDocHydrated(id);
          fsLastApplied.set(String(id), serialized);
          reconcileDoc(id, data);
          continue;
        }
        let previousBase = null;
        if (serialized) {
          try { previousBase = localStorage.getItem(syncKey("base", id)); } catch (e) {}
          saveSyncBase(id, serialized);
          fsLastApplied.set(String(id), serialized);
        }
        applyDocLocally(id, data, { previousBase });
      }
      markDocHydrated(id);
    } catch (error) {
      syncErrors.set(String(id), { message: (error && error.message) || String(error), at: Date.now() });
      updateSyncIndicator(false, "Erro de sincronização");
    }
  }
  renderSyncDiagnostics();
}
// Alteração feita antes de a nuvem responder (os primeiros segundos depois de
// abrir o app, ou uma conexão lenta): antes a gravação era simplesmente
// descartada em silêncio e só subia se houvesse OUTRA alteração depois. Agora
// a seção fica marcada como pendente — quando a resposta chega, o conteúdo é
// juntado com o da nuvem e enviado.
function deferCloudWrite(id) {
  if (!passwordReady || !fsDb || !authUser) return;
  setDocPending(id, true);
  scheduleHydrationWatchdog(3000);
}
function scheduleHydrationWatchdog(delay) {
  clearTimeout(hydrationWatchdogTimer);
  hydrationWatchdogTimer = setTimeout(() => { ensureDocsHydrated(); }, delay || 10000);
}
// Voltar para o app depois de um tempo com ele em segundo plano é quando a
// conexão em tempo real costuma ter morrido sem aviso.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !passwordReady) return;
  scheduleHydrationWatchdog(3000);
  reconcileAllPending();
});

function syncKey(kind, id) {
  return `ritmo-sync-${kind}:${authUser ? authUser.uid : "anon"}${id === undefined ? "" : ":" + id}`;
}
function pendingDocs() {
  try { return new Set(JSON.parse(localStorage.getItem(syncKey("pending")) || "[]").map(Number)); } catch { return new Set(); }
}
function isDocPending(id) { return pendingDocs().has(Number(id)); }
function setDocPending(id, pending) {
  const set = pendingDocs();
  if (pending) set.add(Number(id)); else set.delete(Number(id));
  try { localStorage.setItem(syncKey("pending"), JSON.stringify([...set])); } catch {}
  updateOfflineIndicator();
}
// Base anterior de cada documento, guardada a cada avanço da base: é a versão
// que a tela tinha antes de receber a nova (ver retryRemoteApplyLater).
const syncBaseBeforeApply = new Map();
function saveSyncBase(id, serialized) {
  let previous = null;
  try { previous = localStorage.getItem(syncKey("base", id)); } catch {}
  if (previous !== serialized) syncBaseBeforeApply.set(syncKey("base", id), previous);
  try { localStorage.setItem(syncKey("base", id), serialized); }
  catch { try { localStorage.removeItem(syncKey("base", id)); } catch {} }
}
// A atualização vinda da nuvem não entrou na tela (adiada): a base volta para a
// versão anterior, que é a que esta tela tem. A próxima gravação daqui então
// vê que a nuvem mudou e junta as duas versões em vez de sobrescrever.
function restoreSyncBaseBeforeApply(id) {
  const key = syncKey("base", Number(id)); // por conta e por documento
  if (!syncBaseBeforeApply.has(key)) return;
  const previous = syncBaseBeforeApply.get(key);
  try {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
  } catch {}
}
function loadSyncBase(id) {
  try { return JSON.parse(localStorage.getItem(syncKey("base", id)) || "null"); } catch { return null; }
}

function isOffline() { return typeof navigator !== "undefined" && navigator.onLine === false; }

function updateOfflineIndicator() {
  if (!passwordReady) return;
  const pending = pendingDocs().size;
  if (isOffline()) updateSyncIndicator(false, pending ? "Sem internet · alterações guardadas aqui" : "Sem internet");
  else if (pending) updateSyncIndicator(false, "Sincronizando alterações…");
}

function localDocData(id) {
  const clone = (v) => JSON.parse(JSON.stringify(v));
  if (id === STATE_ROW_ID) return clone(stateDocData());
  if (id === FINANCE_ROW_ID) return clone(financeState);
  if (id === LISTS_ROW_ID) return clone(listsState);
  if (id === READING_ROW_ID) return clone(readingState);
  if (id === EST_ROW_ID) return clone(estState);
  if (id === VAULT_ROW_ID) return vaultState ? clone(vaultState) : null;
  return null;
}
function applyDocLocally(id, data, options) {
  if (id === STATE_ROW_ID) applyRemoteState(data);
  else if (id === FINANCE_ROW_ID) applyFinanceRemote(data, options);
  else if (id === LISTS_ROW_ID) applyListsRemote(data);
  else if (id === READING_ROW_ID) applyReadingRemote(data);
  else if (id === EST_ROW_ID) applyEstRemote(data);
  else if (id === VAULT_ROW_ID) applyVaultRemote(data);
}
function markDocHydrated(id) {
  if (id === STATE_ROW_ID) stateHydrated = true;
  else if (id === FINANCE_ROW_ID) financeHydrated = true;
  else if (id === LISTS_ROW_ID) listsHydrated = true;
  else if (id === READING_ROW_ID) readingHydrated = true;
  else if (id === EST_ROW_ID) { estHydrated = true; setTimeout(estMigrate, 0); }
  else if (id === VAULT_ROW_ID) vaultHydrated = true;
}

// ---- Merge de três vias ----
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const sameValue = (a, b) => stableStringify(a) === stableStringify(b);
function itemIdentity(item) {
  if (!isPlainObject(item)) return null;
  // `stage` cobre as etapas de revisão (R1, R7, R15...), que não têm id: sem
  // isso, concluir uma revisão em um aparelho criava uma etapa repetida ao
  // juntar com a nuvem, em vez de atualizar a que já existia.
  const key = item.id ?? item.key ?? item.name ?? item.stage;
  return key === undefined || key === null || key === "" ? null : String(key);
}
function mergeValue(base, local, remote) {
  if (sameValue(local, remote)) return local;
  if (sameValue(local, base)) return remote;   // só a nuvem mudou
  if (sameValue(remote, base)) return local;   // só este aparelho mudou
  if (Array.isArray(local) && Array.isArray(remote)) return mergeArrays(Array.isArray(base) ? base : [], local, remote);
  if (isPlainObject(local) && isPlainObject(remote)) {
    const b = isPlainObject(base) ? base : {};
    const out = {};
    new Set([...Object.keys(remote), ...Object.keys(local)]).forEach((key) => {
      const value = mergeValue(b[key], local[key], remote[key]);
      if (value !== undefined) out[key] = value;
    });
    return out;
  }
  return local; // os dois mudaram o mesmo valor simples: vale o deste aparelho
}
function mergeArrays(base, local, remote) {
  const all = [...base, ...local, ...remote];
  const byId = all.length > 0 && all.every((item) => itemIdentity(item) !== null);
  // Itens das etapas de estudo ({ text, done, date... }) não têm id: o item é o
  // texto dele (o 2º com o mesmo texto é "texto#1"). Antes valia o conteúdo
  // inteiro, então o mesmo item marcado ou com outro dia em cada aparelho
  // virava dois — e "Resolver questões" aparecia repetido.
  const byText = !byId && all.length > 0 && all.every((item) => isPlainObject(item) && typeof item.text === "string" && item.text);
  const keyed = byId || byText;
  // Outras listas sem id (datas de uso...): o item é o próprio valor.
  const index = (arr) => {
    const map = new Map(), seen = new Map();
    arr.forEach((item) => {
      let key;
      if (byId) key = itemIdentity(item);
      else if (byText) { const n = seen.get(item.text) || 0; seen.set(item.text, n + 1); key = item.text + "#" + n; }
      else key = stableStringify(item);
      map.set(key, item);
    });
    return map;
  };
  const B = index(base), L = index(local), R = index(remote);
  const order = [...R.keys()];
  L.forEach((_, key) => { if (!R.has(key)) order.push(key); });
  const out = [];
  order.forEach((key) => {
    const b = B.get(key), l = L.get(key), r = R.get(key);
    if (l !== undefined && r !== undefined) out.push(keyed ? mergeValue(b, l, r) : l);
    else if (l !== undefined) { if (b === undefined || !sameValue(l, b)) out.push(l); }      // novo aqui, ou removido lá mas alterado aqui
    else if (r !== undefined) { if (b === undefined || !sameValue(r, b)) out.push(r); }      // novo lá, ou removido aqui mas alterado lá
  });
  return out;
}

async function reconcileDoc(id, remote) {
  if (reconcilingDocs.has(id) || isOffline() || !authUser) return;
  reconcilingDocs.add(id);
  try {
    let serverData = remote;
    if (serverData === undefined) {
      const snap = await window.__fbModular.getDocFromServer(fsDoc(id));
      serverData = snap.exists() ? snap.data() && snap.data().data : null;
    }
    const local = localDocData(id);
    const merged = serverData == null ? local : mergeValue(loadSyncBase(id), local, serverData);
    setDocPending(id, false);
    markDocHydrated(id);
    if (merged == null) return;
    await fsSet(id, merged);
    if (!sameValue(merged, local)) applyDocLocally(id, merged, { merged: true });
    updateSyncIndicator(true, "Sincronizado");
    showToast("Alterações deste aparelho foram sincronizadas com a nuvem");
  } catch (error) {
    console.warn("Não foi possível sincronizar as alterações do doc " + id + ":", error);
    setDocPending(id, true);
  } finally {
    reconcilingDocs.delete(id);
  }
}
function reconcileAllPending() {
  if (isOffline() || !authUser || !fsDb) return;
  pendingDocs().forEach((id) => reconcileDoc(id));
}
window.addEventListener("offline", updateOfflineIndicator);
window.addEventListener("online", () => {
  if (!passwordReady) return;
  updateSyncIndicator(true, "Reconectando…");
  setTimeout(() => {
    reconcileAllPending();
    syncPushRemindersSoon(2000);
    scheduleHydrationWatchdog(4000);
    if (!pendingDocs().size) updateSyncIndicator(true, "Sincronizado");
  }, 1500);
});

// Escreve {data, updated_at} no documento. `data` pode ser objeto ou array.
// Gravações de um mesmo documento saem em fila, uma de cada vez, e as que se
// acumulam enquanto uma está em andamento viram uma só (com o dado mais novo).
const docWriteChains = new Map();
const docLatestData = new Map();

function fsSet(id, data) {
  if (!fsDb || !window.__fbModular) return Promise.resolve();
  const ref = fsDoc(id);
  if (!ref) return Promise.resolve();
  const numericId = Number(id);
  const tracked = SYNCED_DOC_IDS.includes(numericId);
  if (tracked && !reconcilingDocs.has(numericId)) {
    if (isOffline()) { setDocPending(numericId, true); return Promise.resolve(); }
    // Voltou a internet mas ainda há alterações pendentes: junta antes de gravar.
    if (isDocPending(numericId)) { reconcileDoc(numericId); return Promise.resolve(); }
  }
  const key = String(id);
  docLatestData.set(key, data);
  const run = () => {
    if (!docLatestData.has(key)) return undefined; // já gravado junto com uma chamada anterior
    const latest = docLatestData.get(key);
    docLatestData.delete(key);
    return writeDocMerged(id, latest);
  };
  const chain = (docWriteChains.get(key) || Promise.resolve()).catch(() => {}).then(run);
  docWriteChains.set(key, chain);
  return chain;
}

// Grava a seção inteira numa transação: lê a versão da nuvem e, se outro
// aparelho gravou depois da última sincronização deste (a "base"), junta as
// duas versões (merge de três vias) antes de gravar. Antes a última gravação
// simplesmente vencia: mexer na mesma seção no celular e no computador no
// mesmo minuto podia apagar a alteração de um deles.
// Sem { merge: true }: todas as gravações mandam a seção inteira, e o merge
// do Firestore junta mapa por mapa — ou seja, uma chave APAGADA aqui (um
// orçamento excluído, um dia antigo do diário de rotina, um retrato do mês)
// continuava existindo na nuvem e voltava para os outros aparelhos.
async function writeDocMerged(id, data) {
  const fb = window.__fbModular;
  const ref = fsDoc(id);
  if (!ref) return;
  const key = String(id);
  const numericId = Number(id);
  const tracked = SYNCED_DOC_IDS.includes(numericId);
  try { fsLastWritten.set(key, stableStringify(data)); } catch (e) {}
  let finalData = data;
  try {
    if (tracked && typeof fb.runTransaction === "function") {
      const base = loadSyncBase(numericId);
      finalData = await fb.runTransaction(fsDb, async (tx) => {
        const snap = await tx.get(ref);
        const server = snap.exists() ? snap.data() && snap.data().data : null;
        let out = data;
        if (server != null && base != null && data != null && !sameValue(server, base) && !sameValue(server, data)) {
          out = mergeValue(base, data, server);
        }
        tx.set(ref, { data: out, updated_at: new Date().toISOString() });
        return out;
      });
    } else {
      await fb.setDoc(ref, { data, updated_at: new Date().toISOString() });
    }
  } catch (error) {
    // Erros de gravação aparecem no painel "Estado da sincronização" (dentro
    // de Backups) e no indicador do menu. Se foi a conexão (e não permissão),
    // a seção fica pendente e sobe sozinha na próxima oportunidade.
    syncErrors.set(key, { message: (error && error.message) || String(error), at: Date.now() });
    updateSyncIndicator(false, "Erro ao salvar na nuvem");
    if (tracked && !/permission/i.test(String((error && error.code) || ""))) {
      setDocPending(numericId, true);
      setTimeout(reconcileAllPending, 15000);
    }
    throw error;
  }
  let serialized = "";
  try { serialized = stableStringify(finalData); fsLastWritten.set(key, serialized); } catch (e) {}
  if (tracked && serialized) saveSyncBase(numericId, serialized);
  syncErrors.delete(key);
  syncSuccessAt.set(key, Date.now());
  // Houve junção com o que outro aparelho gravou: a tela passa a mostrar o resultado.
  if (tracked && finalData !== data && !sameValue(finalData, localDocData(numericId))) applyDocLocally(numericId, finalData, { merged: true });
}

function fsPull(id) {
  if (!fsDb || !window.__fbModular) return Promise.resolve(null);
  const ref = fsDoc(id);
  if (!ref) return Promise.resolve(null);
  return window.__fbModular.getDoc(ref).then((snap) => (snap.exists() ? snap.data() && snap.data().data : null));
}

// Leitura usada para APLICAR os dados na tela ao entrar. Se este aparelho tem
// alterações pendentes nesse documento, não sobrescreve: devolve null (os
// chamadores só marcam como carregado) e agenda a junção.
function fsPullForApply(id) {
  if (isDocPending(id)) {
    markDocHydrated(Number(id));
    reconcileDoc(Number(id));
    return Promise.resolve(null);
  }
  if (!fsDb || !window.__fbModular) return Promise.resolve(null);
  const ref = fsDoc(id);
  if (!ref) return Promise.resolve(null);
  return window.__fbModular.getDoc(ref).then((snap) => {
    const data = snap.exists() ? snap.data() && snap.data().data : null;
    if (data && !snap.metadata.fromCache) {
      let serialized = "";
      try { serialized = stableStringify(data); } catch (e) {}
      if (serialized && hasUnsyncedLocalChanges(Number(id), serialized)) {
        markDocHydrated(Number(id));
        reconcileDoc(Number(id), data);
        return null;
      }
    }
    return data;
  });
}

// Mudanças locais que nunca subiram: o estado local difere da última versão
// sincronizada ("base") e da nuvem. Checado uma vez por documento por sessão,
// na primeira resposta do servidor. Sem base (navegador que nunca sincronizou
// esse documento), vale a nuvem, como antes.
const sessionSyncedDocs = new Set();
function hasUnsyncedLocalChanges(id, serverSerialized) {
  if (sessionSyncedDocs.has(id)) return false;
  sessionSyncedDocs.add(id);
  let baseStr = null;
  try { baseStr = localStorage.getItem(syncKey("base", id)); } catch (e) {}
  if (baseStr === null) return false;
  let localStr = "";
  try { localStr = stableStringify(localDocData(id)); } catch (e) { return false; }
  return localStr !== baseStr && localStr !== serverSerialized;
}

// Assina resposta em tempo real de um documento. Retorna função de desinscrição.
function fsWatch(id, onData) {
  if (!fsDb || !window.__fbModular) return null;
  const ref = fsDoc(id);
  if (!ref) return null;
  const numericId = Number(id);
  const tracked = SYNCED_DOC_IDS.includes(numericId);
  return window.__fbModular.onSnapshot(
    ref,
    // includeMetadataChanges: true é essencial. Com o cache persistente, o
    // primeiro retrato vem do cache; se o servidor confirma o MESMO conteúdo,
    // só a metadata muda (fromCache: true → false). Sem esta opção esse aviso
    // nunca chegava: o documento não era marcado como carregado e as
    // alterações deste navegador não subiam para a nuvem (bug v80–v85, só nos
    // navegadores que conseguiam guardar o cache).
    { includeMetadataChanges: true },
    (snap) => {
      const fromServer = !snap.metadata.fromCache;
      if (!snap.exists()) {
        if (!fromServer && !isOffline()) return;
        if (tracked && isDocPending(numericId)) {
          if (fromServer) reconcileDoc(numericId, null);
          return;
        }
        // O servidor confirmou que o documento ainda não existe: libera as
        // gravações (a primeira gravação cria o documento).
        if (tracked) markDocHydrated(numericId);
        return;
      }
      // Com internet, espera a versão do servidor: o cache pode estar atrás do
      // que outro aparelho gravou, e aplicá-lo liberaria gravações por cima.
      // Sem internet, o cache é o que temos — e permite usar o app offline.
      if (!fromServer && !isOffline()) return;
      const incoming = snap.data() && snap.data().data;
      let serialized = "";
      try { serialized = stableStringify(incoming); } catch (e) {}
      // Alterações deste aparelho ainda não enviadas: não deixa a versão da
      // nuvem (ou do cache) apagá-las — junta quando houver resposta do servidor.
      if (tracked && isDocPending(numericId)) {
        markDocHydrated(numericId);
        if (fromServer) reconcileDoc(numericId, incoming);
        return;
      }
      // Primeira resposta do servidor nesta sessão: se este navegador tem
      // mudanças que nunca subiram (ex.: feitas durante o bug v80–v85), junta
      // em vez de sobrescrever.
      if (tracked && fromServer && hasUnsyncedLocalChanges(numericId, serialized)) {
        markDocHydrated(numericId);
        fsLastApplied.set(String(id), serialized);
        reconcileDoc(numericId, incoming);
        return;
      }
      // A base anterior (o que este aparelho tinha sincronizado até aqui) segue
      // para quem aplica os dados: é o que permite distinguir "foi excluído em
      // outro aparelho" de "é novo aqui" (ver applyFinanceRemote).
      let previousBase = null;
      if (tracked && serialized && fromServer && !snap.metadata.hasPendingWrites) {
        try { previousBase = localStorage.getItem(syncKey("base", numericId)); } catch (e) {}
        saveSyncBase(numericId, serialized);
      }
      // Eventos só de metadata (ex.: confirmação de gravação, ou o servidor
      // confirmando o que já estava no cache) repetem um conteúdo já tratado:
      // basta garantir que o documento está liberado para gravar.
      if (serialized && serialized === fsLastApplied.get(String(id))) {
        if (tracked) markDocHydrated(numericId);
        return;
      }
      fsLastApplied.set(String(id), serialized);
      // Eco da nossa própria gravação: o conteúdo é idêntico ao que acabamos de
      // enviar, então não há nada novo para aplicar — e redesenhar aqui só
      // atrapalharia quem está preenchendo a tela.
      if (serialized && serialized === fsLastWritten.get(String(id))) return;
      onData(incoming, previousBase);
    },
    (err) => {
      console.warn("Firestore watch error (doc " + id + "):", err.message || err);
      // O erro do listener também deixa de ser invisível: aparece no painel
      // "Estado da sincronização" e dispara a pergunta direta ao servidor.
      if (tracked) {
        syncErrors.set(String(id), { message: (err && err.message) || String(err), at: Date.now() });
        updateSyncIndicator(false, "Erro de sincronização");
        scheduleHydrationWatchdog(2000);
      }
    }
  );
}

function fsUnsubscribeAll() {
  unsubscribeFirestore.forEach((unsub) => { try { if (unsub) unsub(); } catch (e) {} });
  unsubscribeFirestore = [];
  fsLastApplied.clear();
}

// ===== Backup diário na nuvem =====
// O Firestore do plano gratuito (Spark) não tem backup gerenciado nem "voltar no
// tempo" (PITR). Então o próprio app guarda uma cópia por dia de cada seção em
// users/{uid}/ritmo_backups. As regras do Firestore só deixam CRIAR cópias,
// nunca alterar: se um dia os dados forem apagados por engano, a cópia daquele
// dia fica vazia/menor, mas as dos dias anteriores continuam intactas.
//   - "{AAAA-MM-DD}"           → índice do backup (kind: "manifest")
//   - "{AAAA-MM-DD}__{seção}"  → conteúdo de uma seção (kind: "section")
// Tudo é gravado num único lote (writeBatch): ou entra o backup inteiro, ou nada.
const BACKUP_SECTIONS = [
  { id: STATE_ROW_ID, label: "Tarefas e listas" },
  { id: FINANCE_ROW_ID, label: "Finanças" },
  { id: HEALTH_ROW_ID, label: "Saúde (arquivada)" },
  { id: STUDIES_ROW_ID, label: "Estudos antigos (arquivado)" },
  { id: LISTS_ROW_ID, label: "Listas" },
  { id: READING_ROW_ID, label: "Leituras" },
  { id: BEAUTY_ROW_ID, label: "Beleza (arquivada)" },
  { id: STUDY_LIB_ROW_ID, label: "Jurisprudência e provas (arquivado)" },
  { id: BIB_ROW_ID, label: "Biblioteca de estudos (arquivada)" },
  { id: EST_ROW_ID, label: "Estudos" },
  { id: VAULT_ROW_ID, label: "Senhas (cifradas)" },
  { id: WORKOUT_ROW_ID, label: "Treinos (arquivado)" }
];
const BACKUP_KEEP_DAYS = 30;
const BACKUP_KEEP_MIN = 7;
let backupRunning = false;

function backupsCollection() {
  if (!fsDb || !window.__fbModular || !authUser) return null;
  return window.__fbModular.collection(fsDb, "users", authUser.uid, "ritmo_backups");
}

function backupSectionSummary(id, data) {
  if (!data) return "vazio";
  if (id === STATE_ROW_ID) return (Array.isArray(data.tasks) ? data.tasks.length : 0) + " tarefas";
  if (id === FINANCE_ROW_ID) return (Array.isArray(data.months) ? data.months.length : 0) + " meses";
  if (id === STUDIES_ROW_ID) return (Array.isArray(data.tasks) ? data.tasks.length : 0) + " atividades de estudo";
  if (id === STUDY_LIB_ROW_ID) return (Array.isArray(data.jurisprudence) ? data.jurisprudence.length : 0) + " julgados, " + (Array.isArray(data.exams) ? data.exams.length : 0) + " provas";
  if (id === BIB_ROW_ID) return (Array.isArray(data.topics) ? data.topics.length : 0) + " tópicos, " + (Array.isArray(data.blocks) ? data.blocks.length : 0) + " blocos, " + (Array.isArray(data.logs) ? data.logs.length : 0) + " registros";
  if (id === EST_ROW_ID) return (Array.isArray(data.sessions) ? data.sessions.length : 0) + " estudos, " + (Array.isArray(data.errors) ? data.errors.length : 0) + " erros, " + (Array.isArray(data.materials) ? data.materials.length : 0) + " materiais";
  if (id === WORKOUT_ROW_ID) return (Array.isArray(data.plans) ? data.plans.length : 0) + " treinos no cronograma, " + (Array.isArray(data.logs) ? data.logs.length : 0) + " registros";
  if (id === VAULT_ROW_ID) return (Array.isArray(data.items) ? data.items.length : 0) + " senhas cifradas";
  if (id === LISTS_ROW_ID) return (Array.isArray(data.items) ? data.items.length : 0) + " itens";
  if (id === READING_ROW_ID) return (Array.isArray(data.books) ? data.books.length : 0) + " livros";
  if (id === BEAUTY_ROW_ID) return (Array.isArray(data.products) ? data.products.length : 0) + " produtos, " + (Array.isArray(data.perfumes) ? data.perfumes.length : 0) + " perfumes";
  return "salvo";
}

async function createCloudBackup(backupId, reason) {
  const fb = window.__fbModular;
  const col = backupsCollection();
  if (!col) return false;
  // Lê direto do servidor (fonte da verdade), não do estado em memória.
  const sections = await Promise.all(BACKUP_SECTIONS.map(async (s) => ({ ...s, data: await fsPull(s.id) })));
  const filled = sections.filter((s) => s.data);
  if (!filled.length) return false; // conta sem dados: nada a guardar
  const createdAt = new Date().toISOString();
  const batch = fb.writeBatch(fsDb);
  filled.forEach((s) => {
    batch.set(fb.doc(col, backupId + "__" + s.id), { kind: "section", backupId, rowId: s.id, data: s.data, createdAt });
  });
  batch.set(fb.doc(col, backupId), {
    kind: "manifest",
    reason,
    createdAt,
    sections: filled.map((s) => ({ rowId: s.id, label: s.label, summary: backupSectionSummary(s.id, s.data) }))
  });
  await batch.commit();
  return true;
}

async function listCloudBackups() {
  const fb = window.__fbModular;
  const col = backupsCollection();
  if (!col) return [];
  const snap = await fb.getDocs(fb.query(col, fb.where("kind", "==", "manifest")));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

async function pruneCloudBackups(manifests) {
  const fb = window.__fbModular;
  const col = backupsCollection();
  if (!col) return;
  const limit = Date.now() - BACKUP_KEEP_DAYS * 86400000;
  const old = manifests.slice(BACKUP_KEEP_MIN).filter((m) => Date.parse(m.createdAt) < limit);
  for (const m of old) {
    const batch = fb.writeBatch(fsDb);
    (m.sections || []).forEach((s) => batch.delete(fb.doc(col, m.id + "__" + s.rowId)));
    batch.delete(fb.doc(col, m.id));
    await batch.commit();
  }
}

// Roda ao entrar e de hora em hora (para quem deixa o app aberto de um dia para
// o outro). Uma leitura por dia por aparelho: o marcador local evita repetir.
async function runDailyCloudBackup() {
  if (backupRunning || !authUser || !fsDb || !window.__fbModular) return;
  // Sem internet ou com alterações ainda não sincronizadas, a cópia sairia com
  // dados desatualizados: fica para a próxima rodada (de hora em hora).
  if (isOffline() || pendingDocs().size) return;
  const uid = authUser.uid;
  const day = today();
  const markerKey = "ritmo-cloud-backup-day:" + uid;
  if (localStorage.getItem(markerKey) === day) return;
  backupRunning = true;
  try {
    const col = backupsCollection();
    const existing = await window.__fbModular.getDoc(window.__fbModular.doc(col, day));
    if (!existing.exists()) await createCloudBackup(day, "daily");
    if (!authUser || authUser.uid !== uid) return; // trocou de conta no meio
    localStorage.setItem(markerKey, day);
    await pruneCloudBackups(await listCloudBackups());
  } catch (error) {
    console.warn("Backup diário não concluído:", error);
  } finally {
    backupRunning = false;
  }
}

function formatBackupDate(manifest) {
  const date = new Date(manifest.createdAt);
  if (Number.isNaN(date.getTime())) return manifest.id;
  return new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

function renderSyncDiagnostics() {
  const wrap = $("#syncDiagnostics");
  if (!wrap) return;
  const icons = { ok: "✓", waiting: "…", pending: "↑", error: "!" };
  wrap.innerHTML = syncDiagnostics().map((d) => `
    <li class="sync-diag-row is-${d.status}">
      <span class="sync-diag-mark" aria-hidden="true">${icons[d.status]}</span>
      <span class="sync-diag-label">${escapeHtml(d.label)}</span>
      <span class="sync-diag-detail">${escapeHtml(d.detail)}</span>
    </li>`).join("");
}

async function openBackupsModal() {
  const backdrop = $("#backupsBackdrop");
  const list = $("#backupsList");
  if (!backdrop || !list) return;
  renderSyncDiagnostics();
  backdrop.classList.remove("hidden");
  $(".sidebar")?.classList.remove("open");
  if (!authUser) { list.innerHTML = `<p class="backup-empty">Entre na sua conta para ver os backups.</p>`; return; }
  list.innerHTML = `<p class="backup-empty">Carregando backups...</p>`;
  try {
    const manifests = await listCloudBackups();
    if (!manifests.length) {
      list.innerHTML = `<p class="backup-empty">Ainda não há backups. O primeiro é feito automaticamente hoje, alguns segundos depois de entrar.</p>`;
      return;
    }
    list.innerHTML = manifests.map((m) => `
      <div class="backup-row">
        <div class="backup-info">
          <strong>${escapeHtml(formatBackupDate(m))}${m.reason === "pre-restore" ? ` <span class="backup-tag">antes de restaurar</span>` : ""}</strong>
          <small>${(m.sections || []).map((s) => escapeHtml(s.label + ": " + s.summary)).join(" · ")}</small>
        </div>
        <button type="button" class="secondary-button" data-restore-backup="${escapeHtml(m.id)}">Restaurar</button>
      </div>`).join("");
    list.querySelectorAll("[data-restore-backup]").forEach((btn) => {
      btn.addEventListener("click", () => restoreCloudBackup(manifests.find((m) => m.id === btn.dataset.restoreBackup)));
    });
  } catch (error) {
    console.warn("Erro ao listar backups:", error);
    list.innerHTML = `<p class="backup-empty">Não foi possível carregar os backups. Verifique a conexão e tente de novo.</p>`;
  }
}

function closeBackupsModal() {
  $("#backupsBackdrop")?.classList.add("hidden");
}

async function restoreCloudBackup(manifest) {
  if (!manifest || !authUser) return;
  const labels = (manifest.sections || []).map((s) => s.label).join(", ");
  if (!confirm(`Restaurar o backup de ${formatBackupDate(manifest)}?\n\nSeções: ${labels}.\nOs dados atuais dessas seções serão substituídos em todos os aparelhos. Antes disso, uma cópia do estado atual é guardada nesta lista.`)) return;
  const fb = window.__fbModular;
  const col = backupsCollection();
  try {
    updateSyncIndicator(true, "Restaurando...");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await createCloudBackup("antes-restauracao-" + stamp, "pre-restore");
    const appliers = {
      [STATE_ROW_ID]: applyRemoteState,
      [FINANCE_ROW_ID]: applyFinanceRemote,
      [LISTS_ROW_ID]: applyListsRemote,
      [READING_ROW_ID]: applyReadingRemote,
      [EST_ROW_ID]: applyEstRemote,
      [VAULT_ROW_ID]: applyVaultRemote
    };
    for (const s of manifest.sections || []) {
      const snap = await fb.getDoc(fb.doc(col, manifest.id + "__" + s.rowId));
      const data = snap.exists() ? snap.data().data : null;
      if (!data) continue;
      await fsSet(s.rowId, data);
      // O listener ignora o "eco" da própria gravação, então aplicamos aqui.
      if (appliers[s.rowId]) appliers[s.rowId](data);
    }
    updateSyncIndicator(true, "Sincronizado");
    closeBackupsModal();
    render();
    showToast("Backup restaurado");
  } catch (error) {
    console.error("Erro ao restaurar backup:", error);
    updateSyncIndicator(false, "Erro ao restaurar");
    alert("Não foi possível restaurar o backup: " + (error.message || error));
  }
}

// Manda na hora o que ainda está esperando o intervalo de agrupamento (as
// gravações esperam alguns milissegundos para juntar várias edições) e espera
// as gravações em andamento terminarem. Usado antes de sair da conta: sem
// isso, editar e tocar em "Sair" logo em seguida perdia a última alteração.
async function flushCloudWrites() {
  if (financeSaveTimer) {
    clearTimeout(financeSaveTimer);
    financeSaveTimer = null;
    saveFinance();
  }
  if (cloudSyncTimeout) {
    clearTimeout(cloudSyncTimeout);
    cloudSyncTimeout = null;
    if (stateHydrated && !isSyncingFromCloud && fsDb) {
      fsSet(STATE_ROW_ID, stateDocData()).catch(() => {});
    }
  }
  await Promise.allSettled([...docWriteChains.values()]);
}

// Conteúdo do documento das tarefas (STATE_ROW_ID).
function stateDocData() {
  return { tasks, user_buckets: userBuckets, preferences: userPreferences };
}

function syncStateToCloud() {
  if (isSyncingFromCloud || !passwordReady || !fsDb) return;
  if (!stateHydrated) return deferCloudWrite(STATE_ROW_ID);
  updateSyncIndicator(true, "Salvando...");

  clearTimeout(cloudSyncTimeout);
  cloudSyncTimeout = setTimeout(() => {
    cloudSyncTimeout = null;
    fsSet(STATE_ROW_ID, stateDocData()).then(() => {
      updateSyncIndicator(true, "Sincronizado");
    }).catch(() => {
      console.error("Sync error");
      updateSyncIndicator(false, "Offline");
    });
  }, 300);
}

function applyRemoteState(data) {
  stateHydrated = true;
  if (!data) return;
  try {
    if (Array.isArray(data.tasks)) {
      isSyncingFromCloud = true;
      tasks = data.tasks.map(normalizeTask);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    }
    if (Array.isArray(data.user_buckets) && data.user_buckets.length > 0) {
      userBuckets = sanitizeBuckets(data.user_buckets);
      localStorage.setItem(BUCKETS_STORAGE_KEY, JSON.stringify(userBuckets));
      refreshListOptions();
    }
    if (data.preferences && typeof data.preferences === "object") {
      userPreferences = normalizePreferences(data.preferences);
      localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(userPreferences));
      renderRemindersPanel();
    }

  } finally {
    isSyncingFromCloud = false;
  }
  render();
  updateSyncIndicator(true, "Sincronizado");
  syncPushRemindersSoon();
}

function listenToFinance() {
  if (!fsDb) return;
  return fsWatch(FINANCE_ROW_ID, (data, previousBase) => {
    if (data) applyFinanceRemote(data, { previousBase });
    else financeHydrated = true;
  });
}

function pullFinanceFromCloud() {
  if (!fsDb || isSyncingFinanceFromCloud) return;
  fsPullForApply(FINANCE_ROW_ID).then((data) => {
    if (data) applyFinanceRemote(data);
    financeHydrated = true;
  }).catch((error) => console.warn("Finance pull error:", error));
}

function listenToFirestore() {
  if (!fsDb) return;

  // Desinscreve listeners anteriores (ex.: novo unlock sem reload)
  fsUnsubscribeAll();

  // 1) Pull inicial do estado salvo
  fsPullForApply(STATE_ROW_ID).then((data) => {
    if (data) applyRemoteState(data);
    else { stateHydrated = true; updateSyncIndicator(true, "Pronto para sincronizar"); }
  }).catch(() => {
    // Falhou o pull: libera os writes assim mesmo (evita ficar travado pra
    // sempre por causa de um erro de rede pontual), mas não some com dados —
    // o pior caso aqui é sobrescrever com o que já estava local.
    stateHydrated = true;
    updateSyncIndicator(false, "Erro de sincronização");
  });

  // 2) Tempo real: recebe mudanças vindas de outros dispositivos
  unsubscribeFirestore.push(fsWatch(STATE_ROW_ID, (data) => {
    if (data) applyRemoteState(data);
    else stateHydrated = true;
  }));
  const unFin = listenToFinance();
  if (unFin) unsubscribeFirestore.push(unFin);
  const unLists = listenToLists();
  if (unLists) unsubscribeFirestore.push(unLists);
  const unReading = listenToReading();
  if (unReading) unsubscribeFirestore.push(unReading);
  const unEst = listenToEst();
  if (unEst) unsubscribeFirestore.push(unEst);
  const unVault = listenToVault();
  if (unVault) unsubscribeFirestore.push(unVault);

  // Se em 10 s alguma seção ainda não tiver recebido resposta do servidor,
  // pergunta direto (ver ensureDocsHydrated).
  scheduleHydrationWatchdog(10000);
}

function setAuthMessage(message, isError = true) {
  const el = $("#authMessage");
  if (!el) return;
  el.textContent = message || "";
  el.style.color = isError ? "#e9a7a7" : "#9bd6b5";
}

function authErrorMessage(error) {
  const messages = {
    "auth/email-already-in-use": "Este e-mail já possui uma conta.",
    "auth/invalid-email": "Digite um e-mail válido.",
    "auth/weak-password": "A senha precisa ter pelo menos 6 caracteres.",
    "auth/invalid-credential": "E-mail ou senha incorretos.",
    "auth/user-not-found": "E-mail ou senha incorretos.",
    "auth/wrong-password": "E-mail ou senha incorretos.",
    "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos."
  };
  return messages[error?.code] || "Não foi possível acessar sua conta. Tente novamente.";
}

async function submitAuth(event) {
  event.preventDefault();
  await fsReady;
  const email = $("#authEmail").value.trim();
  const password = $("#appPassword").value;
  const button = $("#passwordUnlockBtn");
  if (!fbAuth || !window.__fbModular) {
    setAuthMessage("O serviço de contas ainda não está disponível.", true);
    return;
  }
  button.disabled = true;
  button.querySelector("span").textContent = "Entrando...";
  setAuthMessage("", false);
  try {
    await window.__fbModular.signInWithEmailAndPassword(fbAuth, email, password);
  } catch (error) {
    console.error("Auth error:", error);
    setAuthMessage(authErrorMessage(error), true);
    button.disabled = false;
    button.querySelector("span").textContent = "Entrar";
  }
}

async function completeUnlock(user) {
  if (!user || (authUser && authUser.uid === user.uid && passwordReady)) return;
  // Troca de conta (ou primeiro login): zera os travas de hidratação e o cache
  // de eco, que são por sessão. Sem isso, o estado local vazio da conta nova
  // podia ser gravado por cima dos dados dela na nuvem antes de eles chegarem.
  if (!authUser || authUser.uid !== user.uid) resetSyncGuards();

  prepareLocalStateForUser(user.uid);
  authUser = user;
  passwordReady = true;
  flushPendingWeather();
  await fsReady;
  // (A limpeza única da conta que começou vazia foi feita em set/2026 e ficou
  // registrada na nuvem; o código e o e-mail da conta saíram do app.)
  const isAdmin = isOwnerEmail(user.email);
  document.body.dataset.role = isAdmin ? "admin" : "user";
  $("#authOverlay")?.classList.add("hidden");
  $("#userName").textContent = user.email || "Ritmo";
  render();
  listenToFirestore();
  seedFirestoreFromLocal();
  updateSyncIndicator(true, "Conectado");
  updateOfflineIndicator();
  // Espera a sincronização inicial (e uma eventual migração) assentar antes
  // de copiar o estado do servidor para o backup do dia.
  setTimeout(runDailyCloudBackup, 20000);

  setTimeout(gcalRefreshStatus, 8000);
  openDeepLink(pendingDeepLink);
  refreshPushSubscription();
  syncPushRemindersSoon(10000);
}

// Seções cujo armazenamento local não tem dono na chave (vêm de antes de o app
// ter contas). Senhas já guarda por conta e não entra aqui.
function sharedLocalSectionKeys() {
  return [STORAGE_KEY, BUCKETS_STORAGE_KEY, PREFERENCES_STORAGE_KEY, FINANCE_STORAGE_KEY,
    BIB_STORAGE_KEY, EST_STORAGE_KEY, EST_FOCUS_KEY, LISTS_STORAGE_KEY, READING_STORAGE_KEY, "ritmo-beauty-v1"];
}
// Tira deste navegador os dados das seções (na memória e no localStorage) e
// esquece a sincronização da conta `uid`: a "base" (última versão sincronizada),
// as pendências e a marca de "conta já preparada". Sem apagar a base junto, a
// próxima entrada dessa conta compararia a lista vazia com a base e entenderia
// que tudo foi apagado — e apagaria a nuvem.
function clearLocalSectionData(uid) {
  sharedLocalSectionKeys().forEach((key) => { try { localStorage.removeItem(key); } catch {} });
  tasks = [];
  userBuckets = sanitizeBuckets(structuredClone(DEFAULT_BUCKETS));
  userPreferences = normalizePreferences(null);

  financeState = defaultFinanceState();
  listsState = listsEmpty();
  readingState = readingEmpty();
  estState = estEmpty();
  estCloseFocus();
  if (!uid) return;
  try {
    const prefixes = [`ritmo-sync-base:${uid}`, `ritmo-sync-pending:${uid}`, `ritmo-user-ready-v1:${uid}`];
    Object.keys(localStorage).filter((key) => prefixes.some((p) => key.startsWith(p))).forEach((key) => localStorage.removeItem(key));
  } catch {}
}

function prepareLocalStateForUser(uid) {
  // Os dados guardados neste navegador são de outra conta (duas pessoas no
  // mesmo aparelho): saem antes de qualquer coisa. Antes eles ficavam na tela
  // da conta nova e, desde a v86, podiam ser juntados à nuvem dela.
  const previousUid = localStorage.getItem(AUTH_LOCAL_UID_KEY);
  if (previousUid && previousUid !== uid) clearLocalSectionData(previousUid);
  const userReadyKey = "ritmo-user-ready-v1:" + uid;
  let isNewUser = false;
  if (!localStorage.getItem(userReadyKey)) {
    isNewUser = true;
    tasks = [];
    userBuckets = sanitizeBuckets(structuredClone(DEFAULT_BUCKETS));
    financeState = defaultFinanceState();
    listsState = listsEmpty();
    readingState = readingEmpty();
    estState = estEmpty();
    localStorage.removeItem(EST_STORAGE_KEY);
    localStorage.removeItem(EST_FOCUS_KEY);
    localStorage.removeItem(BIB_STORAGE_KEY);
    userPreferences = normalizePreferences(null);
    localStorage.removeItem(PREFERENCES_STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(BUCKETS_STORAGE_KEY);
    localStorage.removeItem(FINANCE_STORAGE_KEY);
    localStorage.removeItem(LISTS_STORAGE_KEY);
    localStorage.removeItem(READING_STORAGE_KEY);
    localStorage.setItem(userReadyKey, "true");
  }
  localStorage.setItem(AUTH_LOCAL_UID_KEY, uid);
  return isNewUser;
}



async function initFirebaseAuth() {
  await fsReady;
  if (!fbAuth || !window.__fbModular) {
    setAuthMessage("Não foi possível iniciar o serviço de contas.", true);
    return;
  }
  window.__fbModular.onAuthStateChanged(fbAuth, (user) => {
    if (user) {
      completeUnlock(user);
    } else {
      authUser = null;
      passwordReady = false;
      fsUnsubscribeAll();
      resetSyncGuards();
      $("#authOverlay")?.classList.remove("hidden");
      updateSyncIndicator(false, "Entre para sincronizar");
    }
  });
}

// Migração única: quando um documento do Firestore ainda não existe (backend
// novo), copia os dados que já estavam salvos localmente (localStorage) para
// ele. Isso transporta o que estava no Supabase por meio do cache local.
function seedFirestoreFromLocal() {
  if (!fsDb) return;
  const seeds = [
    { id: STATE_ROW_ID, data: stateDocData() },
    { id: FINANCE_ROW_ID, data: financeState },
    { id: LISTS_ROW_ID, data: listsState },
    { id: READING_ROW_ID, data: readingState },
    { id: EST_ROW_ID, data: estState }
  ];
  seeds.forEach((s) => {
    window.__fbModular.getDoc(fsDoc(s.id)).then((snap) => {
      // Só migra se o servidor CONFIRMOU que o documento não existe. Se a leitura
      // veio do cache (offline/conexão instável), "não existe" pode ser mentira —
      // e gravar aqui apagaria os dados reais da conta assim que voltasse a rede.
      if (snap.metadata && snap.metadata.fromCache) return;
      if (!snap.exists()) {
        fsSet(s.id, s.data).catch((e) => console.warn("Seed doc " + s.id + " falhou:", e));
        updateSyncIndicator(true, "Migrando dados...");
      }
    }).catch(() => {});
  });
}

initWeatherEvents();
initYourDay();
initRoutineToday();
initTaskSlotPicker();
initStudiesScreen();
initListsEvents();
initReadingEvents();
initDebts();
initPayees();
initRepeatModal();
initVault();
initCloseDay();
initGlobalSearch();
$("#dateLabel").textContent = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
$$(".nav-item[data-view]").forEach((button) => button.addEventListener("click", () => {
  currentView = button.dataset.view;
  currentFilter = "all";
  if (button.dataset.view === "finance") financeJustEntered = true;
  render();
  $(".sidebar").classList.remove("open");
}));
$$(".filter").forEach((button) => button.addEventListener("click", () => { currentFilter = button.dataset.filter; render(); }));
$$(".new-task-trigger").forEach((button) => button.addEventListener("click", () => openTaskModal()));
$("#quickAddBtn").addEventListener("click", addQuickTask);
$("#quickTaskInput").addEventListener("keydown", (event) => { if (event.key === "Enter") addQuickTask(); });
$("#taskForm").addEventListener("submit", submitTask);
$("#closeModalBtn").addEventListener("click", closeTaskModal);
$("#cancelBtn").addEventListener("click", closeTaskModal);
$("#deleteTaskBtn").addEventListener("click", deleteTask);
$("#taskGoogleCalBtn")?.addEventListener("click", openGoogleCalendarForCurrentTask);
$("#addStepBtn").addEventListener("click", addStep);
$("#newStepInput").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); addStep(); } });
$("#modalBackdrop").addEventListener("click", (event) => { if (event.target === event.currentTarget) closeTaskModal(); });
// Celular: "mais" abre a conta, os dados e os lembretes (o menu fica no topo).
$("#moreNavBtn")?.addEventListener("click", () => {
  const open = $(".sidebar").classList.toggle("open");
  $("#moreNavBtn").setAttribute("aria-expanded", String(open));
});
$("#exportBtn").addEventListener("click", () => exportAllData().catch((error) => alert("Não foi possível gerar o arquivo: " + (error.message || error))));
$("#backupsBtn")?.addEventListener("click", openBackupsModal);
$("#forceSyncBtn")?.addEventListener("click", forceSyncAllDocs);
initRemindersPanel();
initWeeklyReview();

initGoogleCalendar();
updatePushButton();
$("#closeBackupsBtn")?.addEventListener("click", closeBackupsModal);
$("#backupsBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeBackupsModal(); });

$("#addFixedBtn")?.addEventListener("click", () => addFinanceEntry("fixed"));
$("#addVariableBtn")?.addEventListener("click", () => addFinanceEntry("variable"));
document.querySelectorAll("[data-q-add]").forEach((btn) => btn.addEventListener("click", () => {
  const [n, kind] = btn.dataset.qAdd.split("|");
  addFinanceEntry(kind, Number(n));
}));
$("#newMonthBtn")?.addEventListener("click", addNextMonth);
$("#openBoardBtn")?.addEventListener("click", openFinanceBoard);
$("#closeBoardBtn")?.addEventListener("click", closeFinanceBoard);
$("#financeBoardBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeFinanceBoard(); });
initInvestments();
$("#boardDeleteBtn")?.addEventListener("click", () => { if (boardMonthKey) deleteFinanceMonth(boardMonthKey); });
$("#boardGoalInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addBoardGoal(); } });
const boardAddBtns = document.querySelectorAll(".board-add-btn");
if (boardAddBtns[0]) boardAddBtns[0].addEventListener("click", addBoardGoal);
if (boardAddBtns[1]) boardAddBtns[1].addEventListener("click", addBoardCheck);
$("#boardCheckInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addBoardCheck(); } });
$("#boardDescText")?.addEventListener("input", () => {
  const m = boardMonth();
  if (!m) return;
  m.description = $("#boardDescText").value;
  $("#boardDescMeta").textContent = m.description.length + " caracteres";
  saveFinanceSoon();
});
$("#finIncomeInput")?.addEventListener("input", () => {
  const m = financeActiveMonth();
  if (!isMonthEditable(m)) return;
  m.income = parseMoney($("#finIncomeInput").value);
  saveFinanceSoon();
});
$("#finIncomeInput")?.addEventListener("blur", () => {
  $("#finIncomeInput").value = moneyInputDisplay(financeActiveMonth().income);
  renderFinanceSummary();
});
$("#finIncomeInput")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("#finIncomeInput").blur();
});

// Sempre a partir do dia 1: com setMonth() num dia 29, 30 ou 31 o mês
// "transbordava" (31/out + 1 mês = 1/dez) e o calendário pulava ou repetia um mês.
$("#calPrevMonthBtn")?.addEventListener("click", () => {
  calCurrentDate = new Date(calCurrentDate.getFullYear(), calCurrentDate.getMonth() - 1, 1);
  renderCalendar();
});
$("#calNextMonthBtn")?.addEventListener("click", () => {
  calCurrentDate = new Date(calCurrentDate.getFullYear(), calCurrentDate.getMonth() + 1, 1);
  renderCalendar();
});
$("#calTodayBtn")?.addEventListener("click", () => {
  calCurrentDate = new Date();
  calSelectedDate = today();
  render();
});

$("#passwordForm")?.addEventListener("submit", submitAuth);
$("#logoutBtn")?.addEventListener("click", async () => {
  await flushCloudWrites();
  const pending = pendingDocs();
  if (pending.size) {
    const names = [...pending].map((id) => SYNC_DOC_LABELS[id] || "Documento " + id).join(", ");
    if (!confirm(`Ainda há alterações que não chegaram à nuvem (${names}). Se sair agora, elas se perdem.\n\nSair mesmo assim?`)) return;
  }
  const uid = authUser ? authUser.uid : null;
  if (fbAuth && window.__fbModular) await window.__fbModular.signOut(fbAuth);
  // Ao sair, os dados não ficam neste navegador para a próxima pessoa.
  clearLocalSectionData(uid);
  try { localStorage.removeItem(AUTH_LOCAL_UID_KEY); } catch {}
  render();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!$("#modalBackdrop").classList.contains("hidden")) closeTaskModal();
  }
});

syncBucketsWithTasks();
setupSidebarDropTargets();
refreshListOptions();
ensureCurrentMonth();
updateFinanceNavCount();
updateStudiesNavCount();
render();
initFirebaseAuth();

// Pedir permissão para lembretes/alarmes do navegador
if ("Notification" in window && Notification.permission === "default") {
  setTimeout(() => {
    try { Notification.requestPermission(); } catch (e) {}
  }, 3000);
}

// Iniciar verificação de alarmes e lembretes em segundo plano
setInterval(checkAlarmsAndReminders, 30000);
setInterval(runDailyCloudBackup, 60 * 60 * 1000);
checkAlarmsAndReminders();

function scheduleNextMidnight() {
  const nowDate = new Date();
  const next = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 1, 0, 0, 1);
  const delay = next.getTime() - nowDate.getTime();
  setTimeout(() => {
    runDayRollover();
    render();
    scheduleNextMidnight();
  }, delay);
}
scheduleNextMidnight();
