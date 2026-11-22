// Cálculo do dinheiro livre. Funções puras (sem tela e sem nuvem) para poderem
// ser testadas com `npm test`.
//
// O dinheiro livre vem de PERÍODOS que você cria no Livre: um valor e as datas
// em que vai ficar com ele (de/até), a seu critério. O app divide pelos dias.
// O Ritmo (renda, contas, sobra) aparece só para consulta. Os gastos do dia a
// dia e os vales também ficam no Livre.

export const CATEGORIAS = [
  { id: "cafe", nome: "Café e lanche", icone: "☕" },
  { id: "mercado", nome: "Mercado", icone: "🛒" },
  { id: "restaurante", nome: "Restaurante", icone: "🍽️" },
  { id: "delivery", nome: "Delivery", icone: "🛵" },
  { id: "transporte", nome: "Transporte", icone: "🚗" },
  { id: "farmacia", nome: "Farmácia", icone: "💊" },
  { id: "beleza", nome: "Beleza", icone: "💅" },
  { id: "lazer", nome: "Lazer", icone: "🎬" },
  { id: "compras", nome: "Compras", icone: "🛍️" },
  { id: "presentes", nome: "Presentes", icone: "🎁" },
  { id: "casa", nome: "Casa", icone: "🏠" },
  { id: "outros", nome: "Outros", icone: "✨" }
];
const IDS_CATEGORIAS = new Set(CATEGORIAS.map((c) => c.id));

// Vales do trabalho. Cada um tem saldo próprio (créditos − gastos pagos com
// ele, acumulando de um mês para o outro) e não mexe no dinheiro livre.
export const VALES = [
  { id: "va", sigla: "VA", nome: "Vale-alimentação", categorias: ["mercado", "casa"] },
  { id: "vr", sigla: "VR", nome: "Vale-refeição", categorias: ["restaurante", "cafe", "delivery"] }
];
export const FORMAS = ["livre", "va", "vr"];
export function vale(id) {
  return VALES.find((v) => v.id === id) || null;
}
export function categoria(id) {
  return CATEGORIAS.find((c) => c.id === id) || CATEGORIAS[CATEGORIAS.length - 1];
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
// Somas em centavos inteiros, para R$ 0,10 + R$ 0,20 dar R$ 0,30.
const cents = (v) => Math.round(num(v) * 100);
const reais = (c) => c / 100;
const somar = (lista, f) => reais(lista.reduce((n, x) => n + cents(f(x)), 0));

export function chaveMes(data) {
  return data.getFullYear() + "-" + String(data.getMonth() + 1).padStart(2, "0");
}
export function isoDia(data) {
  return chaveMes(data) + "-" + String(data.getDate()).padStart(2, "0");
}
export function diasNoMes(chave) {
  const [a, m] = chave.split("-").map(Number);
  return new Date(a, m, 0).getDate();
}
export function mesVizinho(chave, passo) {
  const [a, m] = chave.split("-").map(Number);
  return chaveMes(new Date(a, m - 1 + passo, 1));
}
export function rotuloMes(chave) {
  const [a, m] = chave.split("-").map(Number);
  return `${MESES[m - 1]} de ${a}`;
}
export function rotuloMesTitulo(chave) {
  const t = rotuloMes(chave);
  return t.charAt(0).toUpperCase() + t.slice(1);
}
export function rotuloDia(iso, agora = new Date()) {
  const hoje = isoDia(agora);
  const ontem = isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1));
  if (iso === hoje) return "Hoje";
  if (iso === ontem) return "Ontem";
  const [a, m, d] = iso.split("-").map(Number);
  const data = new Date(a, m - 1, d);
  return `${SEMANA[data.getDay()]}, ${d} de ${MESES_CURTOS[m - 1]}`;
}

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export function dinheiro(v) {
  return moeda.format(reais(cents(v)));
}
// Sem centavos, para números grandes de resumo ("R$ 1.240").
export function dinheiroCurto(v) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(Math.round(num(v)));
}

// Teclado de valor: os dígitos entram pela direita, como numa maquininha
// (1 → 0,01; 12 → 0,12; 1250 → 12,50).
export function aplicarTecla(digitos, tecla) {
  let d = String(digitos || "");
  if (tecla === "apagar") d = d.slice(0, -1);
  else if (/^\d{1,2}$/.test(tecla)) d = (d + tecla).replace(/^0+/, "");
  return d.slice(0, 8);
}
export function valorDosDigitos(digitos) {
  return (Number(digitos) || 0) / 100;
}

// ---------- Dados que chegam da nuvem ----------

export function normalizarGasto(id, g) {
  if (!g || typeof g !== "object") return null;
  const valor = reais(cents(g.valor));
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(g.dia || "")) ? String(g.dia) : "";
  if (!(valor > 0) || !dia) return null;
  return {
    id: String(g.id || id),
    valor,
    categoria: IDS_CATEGORIAS.has(g.categoria) ? g.categoria : "outros",
    nota: String(g.nota || "").slice(0, 120),
    dia,
    pagoCom: FORMAS.includes(g.pagoCom) ? g.pagoCom : "livre",
    // Ajuste "quanto sobrou de verdade": gasto de antes do Livre, que reduz o
    // que sobra mas não conta como gasto do dia.
    ajuste: g.ajuste === true,
    criadoEm: String(g.criadoEm || "")
  };
}
export function normalizarCredito(id, c) {
  if (!c || typeof c !== "object" || !vale(c.vale)) return null;
  const valor = reais(cents(c.valor));
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(c.dia || "")) ? String(c.dia) : "";
  if (!(valor > 0) || !dia) return null;
  return { id: String(c.id || id), vale: c.vale, valor, dia, nota: String(c.nota || "").slice(0, 120), criadoEm: String(c.criadoEm || "") };
}
export function normalizarLivre(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const gastos = {};
  Object.entries(r.gastos && typeof r.gastos === "object" ? r.gastos : {}).forEach(([id, g]) => {
    const n = normalizarGasto(id, g);
    if (n) gastos[n.id] = n;
  });
  const creditos = {};
  Object.entries(r.creditos && typeof r.creditos === "object" ? r.creditos : {}).forEach(([id, c]) => {
    const n = normalizarCredito(id, c);
    if (n) creditos[n.id] = n;
  });
  const periodos = {};
  Object.entries(r.periodos && typeof r.periodos === "object" ? r.periodos : {}).forEach(([id, p]) => {
    const n = normalizarPeriodo(id, p);
    if (n) periodos[n.id] = n;
  });
  // Marcas de controle (não aparecem na tela): cópia do doc antigo e resgate.
  const meta = {
    migrado: Boolean(r.migracao && r.migracao.de10),
    resgate: r.resgate && typeof r.resgate === "object" ? r.resgate : null
  };
  return { gastos, creditos, periodos, meta };
}

// Resgate: lançamentos que existem em outras cópias (o documento antigo, os
// backups diários do Ritmo) e não existem no Livre de agora. Nada é apagado:
// só devolve o que falta. `fontes` = [{ quando, data }], com `data` no formato
// gravado na nuvem. A cópia mais nova de cada lançamento vence. Períodos que
// encostariam em outro ficam de fora (em `conflitos`), para não sobrepor.
export function itensParaResgatar(atual, fontes) {
  const base = atual || { gastos: {}, creditos: {}, periodos: {} };
  const ordenadas = [...(fontes || [])].sort((a, b) => String(b.quando || "").localeCompare(String(a.quando || "")));
  const vistos = {
    gastos: new Set(Object.keys(base.gastos || {})),
    creditos: new Set(Object.keys(base.creditos || {})),
    periodos: new Set(Object.keys(base.periodos || {}))
  };
  const achados = { gastos: [], creditos: [], periodos: [] };
  for (const f of ordenadas) {
    const n = normalizarLivre(f && f.data);
    for (const tipo of ["gastos", "creditos", "periodos"]) {
      for (const item of Object.values(n[tipo])) {
        if (vistos[tipo].has(item.id)) continue;
        vistos[tipo].add(item.id);
        achados[tipo].push(item);
      }
    }
  }
  const aceitos = { periodos: { ...(base.periodos || {}) } };
  const conflitos = [];
  const periodos = achados.periodos.sort((a, b) => a.inicio.localeCompare(b.inicio)).filter((p) => {
    if (periodoSobreposto(aceitos, p.inicio, p.fim, p.id)) { conflitos.push(p); return false; }
    aceitos.periodos[p.id] = p;
    return true;
  });
  const recentes = (a, b) => b.dia.localeCompare(a.dia) || b.criadoEm.localeCompare(a.criadoEm);
  return {
    gastos: achados.gastos.sort(recentes),
    creditos: achados.creditos.sort(recentes),
    periodos,
    conflitos,
    total: achados.gastos.length + achados.creditos.length + periodos.length
  };
}

const ehIso = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
// Período: { id, valor, inicio, fim } (datas "AAAA-MM-DD", inclusive).
export function normalizarPeriodo(id, p) {
  if (!p || typeof p !== "object" || !ehIso(p.inicio) || !ehIso(p.fim) || p.fim < p.inicio) return null;
  const valor = reais(cents(p.valor));
  if (!(valor > 0)) return null;
  return { id: String(p.id || id), valor, inicio: p.inicio, fim: p.fim, criadoEm: String(p.criadoEm || "") };
}
export function listarPeriodos(livre) {
  return Object.values(livre?.periodos || {}).sort((a, b) => a.inicio.localeCompare(b.inicio));
}
export function periodoNaData(livre, iso) {
  return listarPeriodos(livre).find((p) => p.inicio <= iso && iso <= p.fim) || null;
}
// Outro período que ocupa alguma das mesmas datas (para não sobrepor).
export function periodoSobreposto(livre, inicio, fim, menosId = "") {
  return listarPeriodos(livre).find((p) => p.id !== menosId && p.inicio <= fim && inicio <= p.fim) || null;
}
export function diasEntre(inicio, fim) {
  return difDias(dataDeIso(inicio), dataDeIso(fim)) + 1;
}

// Mais recentes primeiro (dia, depois hora em que foi registrado).
// `forma` filtra por "livre", "va" ou "vr"; sem ela, vêm todos.
export function gastosDoMes(livre, chave, forma) {
  return Object.values(livre?.gastos || {})
    .filter((g) => g.dia.startsWith(chave + "-") && (!forma || (g.pagoCom || "livre") === forma))
    .sort((a, b) => b.dia.localeCompare(a.dia) || b.criadoEm.localeCompare(a.criadoEm));
}

// ---------- Período: mês do calendário ou mês financeiro do Ritmo ----------
//
// Quando o Ritmo usa duas entradas (campo income2), o mês financeiro vai do
// 5º dia útil até a véspera do 5º dia útil do mês seguinte, e o Livre soma as
// duas entradas: dinheiro livre = 1ª + 2ª entrada − todas as contas do mês.
// Sem income2, o período é o mês do calendário com uma renda só.
// O 5º dia útil e os feriados seguem as regras do Ritmo (07-financas-dados.js).

const diaSo = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const somarDias = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const difDias = (de, ate) => Math.round((diaSo(ate) - diaSo(de)) / 86400000);
const dataDeIso = (iso) => { const [a, m, d] = iso.split("-").map(Number); return new Date(a, m - 1, d); };

function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  return new Date(ano, mes - 1, ((h + l - 7 * m + 114) % 31) + 1);
}
function feriadoNacional(data) {
  const md = (data.getMonth() + 1) * 100 + data.getDate();
  if ([101, 421, 501, 907, 1012, 1102, 1115, 1120, 1225].includes(md)) return true;
  const sexta = somarDias(pascoa(data.getFullYear()), -2);
  return data.getMonth() === sexta.getMonth() && data.getDate() === sexta.getDate();
}
export function quintoDiaUtil(chave) {
  const [a, m] = chave.split("-").map(Number);
  let n = 0;
  for (let dia = 1; dia <= 31; dia++) {
    const d = new Date(a, m - 1, dia);
    if (d.getDay() === 0 || d.getDay() === 6 || feriadoNacional(d)) continue;
    if (++n === 5) return d;
  }
  return new Date(a, m - 1, 7);
}
function limitesCiclo(chave) {
  const [a, m] = chave.split("-").map(Number);
  return {
    inicio1: quintoDiaUtil(chave), fim1: new Date(a, m - 1, 19),
    inicio2: new Date(a, m - 1, 20), fim2: somarDias(quintoDiaUtil(mesVizinho(chave, 1)), -1)
  };
}
function cicloDe(data) {
  const chave = chaveMes(data);
  return diaSo(data) < quintoDiaUtil(chave) ? mesVizinho(chave, -1) : chave;
}
const mesesDoRitmo = (ritmo) => (Array.isArray(ritmo?.months) ? ritmo.months.filter((m) => m && m.key) : []);
export function usaEntradas(ritmo) {
  return mesesDoRitmo(ritmo).some((m) => num(m.income2) > 0);
}

// Período em que uma data cai ("AAAA-MM"). No mês financeiro, os dias antes
// do 5º dia útil ainda são do mês anterior.
export function periodoDe(ritmo, data) {
  return usaEntradas(ritmo) ? cicloDe(data) : chaveMes(data);
}
export function periodoVizinho(id, passo) {
  return mesVizinho(id, passo);
}

function parcelaJaNasContas(divida, mes) {
  if (!mes) return false;
  const nome = String(divida.name || "").trim().toLowerCase();
  if (!nome) return false;
  return (mes.fixed || []).some((e) => {
    const n = String(e.name || "").trim().toLowerCase();
    return n.length >= 4 && (n.includes(nome) || nome.includes(n));
  });
}
const linha = (e, extra = {}) => ({
  id: String(e.id || ""), nome: String(e.name || "").trim() || "Conta", valor: reais(cents(e.value)),
  pago: Boolean(e.paid), diaVencimento: Number(e.dueDay) >= 1 && Number(e.dueDay) <= 31 ? Math.round(Number(e.dueDay)) : 0, ...extra
});

// O que o Ritmo diz sobre um período: datas, renda, contas, gastos
// variáveis e parcelas. (Os gastos do Livre ficam de fora.)
export function periodoDoRitmo(ritmo, id, agora = new Date()) {
  const chave = id;
  const ciclo = usaEntradas(ritmo);
  const [a, m] = chave.split("-").map(Number);
  const mes = mesesDoRitmo(ritmo).find((x) => x.key === chave) || null;
  const l = limitesCiclo(chave);
  const inicio = ciclo ? l.inicio1 : new Date(a, m - 1, 1);
  const fim = ciclo ? l.fim2 : new Date(a, m, 0);
  const contas = (mes?.fixed || []).map((x) => linha(x));
  const variaveis = (mes?.variable || []).map((x) => linha(x, { pago: true }));
  // Parcelas que ainda vão sair, só no mês em andamento (como o Ritmo faz).
  const emAndamento = (ciclo ? cicloDe(agora) : chaveMes(agora)) === chave;
  const mesCalendario = chaveMes(agora);
  const parcelas = !emAndamento ? [] : (Array.isArray(ritmo?.debts) ? ritmo.debts : [])
    .filter((d) => d && !d.closedAt && num(d.installment) > 0)
    .filter((d) => !(Array.isArray(d.payments) ? d.payments : []).some((p) => String(p?.date || "").slice(0, 7) === mesCalendario))
    .filter((d) => !parcelaJaNasContas(d, mes))
    .map((d) => ({ id: String(d.id || ""), nome: String(d.name || "").trim() || "Parcela", valor: reais(cents(d.installment)), pago: false, diaVencimento: Number(d.dueDay) || 0 }));
  const renda1 = reais(cents(mes?.income));
  const renda2 = reais(cents(mes?.income2));
  const totalContas = somar(contas, (c) => c.valor);
  const totalVariaveis = somar(variaveis, (c) => c.valor);
  const totalParcelas = somar(parcelas, (p) => p.valor);
  const aPagar = somar([...contas, ...parcelas].filter((c) => !c.pago), (c) => c.valor);
  return {
    id, chave, ciclo, temMes: Boolean(mes),
    inicio: isoDia(inicio), fim: isoDia(fim), nDias: difDias(inicio, fim) + 1,
    renda1, renda2, renda: reais(cents(renda1) + cents(renda2)),
    contas, variaveis, parcelas, totalContas, totalVariaveis, totalParcelas, aPagar
  };
}

export function rotuloPeriodo(id) {
  return rotuloMesTitulo(id);
}
export function rotuloDatas(p) {
  const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  return `${dm(p.inicio)} a ${dm(p.fim)}`;
}

// Gastos do Livre entre duas datas (inclusive), mais recentes primeiro.
export function gastosEntre(livre, inicio, fim, forma) {
  return Object.values(livre?.gastos || {})
    .filter((g) => g.dia >= inicio && g.dia <= fim && (!forma || (g.pagoCom || "livre") === forma))
    .sort((a, b) => b.dia.localeCompare(a.dia) || b.criadoEm.localeCompare(a.criadoEm));
}

// Sobra pelo Ritmo (renda − contas − variáveis − parcelas), só para consulta.
export function sobraDoRitmo(p) {
  return p.renda > 0
    ? reais(cents(p.renda) - cents(p.totalContas) - cents(p.totalVariaveis) - cents(p.totalParcelas))
    : null;
}

// Tudo o que as telas mostram sobre um período criado por você.
export function resumoPeriodo({ livre, periodo: p, agora = new Date() }) {
  const orcamento = p.valor;
  const desde = p.inicio;
  const gastos = gastosEntre(livre, desde, p.fim, "livre");
  const gasto = somar(gastos, (g) => g.valor);
  const restante = reais(cents(orcamento) - cents(gasto));
  const nDias = diasEntre(desde, p.fim);
  const hoje = isoDia(agora);
  const fase = hoje < desde ? "futuro" : hoje > p.fim ? "passado" : "atual";
  const diaHoje = fase === "atual" ? difDias(dataDeIso(desde), agora) + 1 : fase === "passado" ? nDias : 0;
  const diasRestantes = fase === "atual" ? nDias - diaHoje + 1 : fase === "futuro" ? nDias : 0;
  const doDia = gastos.filter((g) => !g.ajuste);
  const gastoHoje = fase === "atual" ? somar(doDia.filter((g) => g.dia === hoje), (g) => g.valor) : 0;
  const gastoAntesDeHoje = reais(cents(gasto) - cents(gastoHoje));

  // Limite de hoje: o que sobrou até ontem dividido pelos dias que faltam
  // (contando hoje). Gastar menos hoje aumenta o limite dos próximos dias.
  let limiteHoje = null, podeHoje = null, porDiaAmanha = null;
  if (fase === "atual") {
    limiteHoje = reais(Math.floor((cents(orcamento) - cents(gastoAntesDeHoje)) / diasRestantes));
    podeHoje = reais(cents(limiteHoje) - cents(gastoHoje));
    if (diasRestantes > 1) porDiaAmanha = reais(Math.floor(cents(restante) / (diasRestantes - 1)));
  }
  const porDiaPlanejado = reais(Math.floor(cents(orcamento) / nDias));
  const esperado = fase === "atual" ? reais(Math.round(cents(orcamento) * diaHoje / nDias)) : fase === "passado" ? orcamento : 0;
  const desvio = reais(cents(gasto) - cents(esperado));
  const ajustes = reais(cents(gasto) - cents(somar(doDia, (g) => g.valor)));
  const diasDecorridos = fase === "atual" ? diaHoje : fase === "passado" ? nDias : 0;
  const mediaDia = diasDecorridos ? reais(Math.round((cents(gasto) - cents(ajustes)) / diasDecorridos)) : 0;
  const projecao = fase === "atual" ? reais(Math.round(cents(mediaDia) * nDias) + cents(ajustes)) : gasto;

  // Gasto por dia do período (índice 0 = primeiro dia) e o número do dia no mês.
  const inicio = dataDeIso(desde);
  const diasDoMes = Array.from({ length: nDias }, (_, i) => somarDias(inicio, i).getDate());
  const porDia = Array.from({ length: nDias }, () => 0);
  doDia.forEach((g) => {
    const i = difDias(inicio, dataDeIso(g.dia));
    if (i >= 0 && i < nDias) porDia[i] = reais(cents(porDia[i]) + cents(g.valor));
  });
  const mapa = new Map();
  doDia.forEach((g) => {
    const atual = mapa.get(g.categoria) || { id: g.categoria, total: 0, qtd: 0 };
    atual.total = reais(cents(atual.total) + cents(g.valor));
    atual.qtd += 1;
    mapa.set(g.categoria, atual);
  });
  const porCategoria = [...mapa.values()]
    .map((c) => ({ ...c, parte: gasto - ajustes > 0 ? c.total / (gasto - ajustes) : 0 }))
    .sort((a, c) => c.total - a.total);
  const maior = doDia.reduce((mx, g) => (!mx || g.valor > mx.valor ? g : mx), null);

  return {
    id: p.id, periodo: p, fase, orcamento,
    desde, gastos, gasto, ajustes, restante, nDias, diaHoje, diasRestantes,
    gastoHoje, gastoAntesDeHoje, limiteHoje, podeHoje, porDiaAmanha, porDiaPlanejado,
    esperado, desvio, mediaDia, projecao, porDia, diasDoMes, porCategoria, maior
  };
}

// Recarga do VA e do VR: último dia útil do mês (segunda a sexta, sem
// feriados nacionais).
export function ultimoDiaUtil(chave) {
  const [a, m] = chave.split("-").map(Number);
  for (let dia = new Date(a, m, 0).getDate(); dia >= 1; dia--) {
    const d = new Date(a, m - 1, dia);
    if (d.getDay() !== 0 && d.getDay() !== 6 && !feriadoNacional(d)) return d;
  }
  return new Date(a, m, 0);
}
// Próxima recarga a partir de hoje (no próprio dia da recarga, já é a do mês seguinte).
export function proximaRecarga(agora = new Date()) {
  const desteMes = ultimoDiaUtil(chaveMes(agora));
  return diaSo(agora) < desteMes ? desteMes : ultimoDiaUtil(mesVizinho(chaveMes(agora), 1));
}

// Saldo e movimentos de um vale num mês.
export function resumoVale({ livre, vale: id, chave, agora = new Date() }) {
  const inicio = chave + "-01";
  const fim = chave + "-31";
  const creditos = Object.values(livre?.creditos || {}).filter((c) => c.vale === id);
  const gastos = Object.values(livre?.gastos || {}).filter((g) => g.pagoCom === id);
  const ate = (lista, limite, incluir) => somar(lista.filter((x) => (incluir ? x.dia <= limite : x.dia < limite)), (x) => x.valor);
  const saldoInicio = reais(cents(ate(creditos, inicio, false)) - cents(ate(gastos, inicio, false)));
  const saldo = reais(cents(ate(creditos, fim, true)) - cents(ate(gastos, fim, true)));
  const doMes = (x) => x.dia >= inicio && x.dia <= fim;
  const creditadoMes = somar(creditos.filter(doMes), (c) => c.valor);
  const gastoMes = somar(gastos.filter(doMes), (g) => g.valor);
  const movimentos = [
    ...creditos.filter(doMes).map((c) => ({ ...c, tipo: "credito" })),
    ...gastos.filter(doMes).map((g) => ({ ...g, tipo: "gasto" }))
  ].sort((a, b) => b.dia.localeCompare(a.dia) || String(b.criadoEm).localeCompare(String(a.criadoEm)));

  const nDias = diasNoMes(chave);
  const chaveAtual = chaveMes(agora);
  const fase = chave === chaveAtual ? "atual" : chave < chaveAtual ? "passado" : "futuro";
  // O saldo é dividido por todos os dias (úteis ou não) até a próxima recarga.
  const recarga = fase === "atual" ? proximaRecarga(agora) : null;
  const diasAteRecarga = recarga ? difDias(agora, recarga) : 0;
  const porDia = diasAteRecarga > 0 && saldo > 0 ? reais(Math.floor(cents(saldo) / diasAteRecarga)) : null;
  // A recarga deste mês (último dia útil) já chegou e ainda não foi registrada?
  const recargaDoMes = ultimoDiaUtil(chave);
  const recargaPendente = fase === "atual" && diaSo(agora) >= recargaDoMes && !creditos.some((c) => c.dia >= isoDia(recargaDoMes));
  const ultimo = creditos.filter((c) => c.dia <= fim).sort((a, b) => b.dia.localeCompare(a.dia))[0] || null;

  return {
    id, chave, fase, saldo, saldoInicio, creditadoMes, gastoMes, movimentos,
    proximaRecarga: recarga ? isoDia(recarga) : "", diasAteRecarga, porDia,
    recargaDoMes: isoDia(recargaDoMes), recargaPendente,
    ultimoCredito: ultimo ? ultimo.valor : 0,
    usado: creditos.length > 0 || gastos.length > 0
  };
}
