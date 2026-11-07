// Cálculo do dinheiro livre. Funções puras (sem tela e sem nuvem) para poderem
// ser testadas com `npm test`.
//
// Dinheiro livre de um período = renda − contas fixas − gastos variáveis do
// Ritmo − parcelas de dívidas − o que você quer guardar: a mesma "sobra" que
// o Ritmo mostra. Tudo isso vem da aba Finanças do Ritmo (só leitura); o
// "guardar" e os gastos do dia a dia ficam no Livre.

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
  const meses = {};
  Object.entries(r.meses && typeof r.meses === "object" ? r.meses : {}).forEach(([chave, m]) => {
    if (!/^\d{4}-\d{2}(-[12])?$/.test(chave) || !m || typeof m !== "object") return;
    meses[chave] = { guardar: Math.max(0, reais(cents(m.guardar))), orcamentoManual: Math.max(0, reais(cents(m.orcamentoManual))) };
  });
  return { gastos, creditos, meses };
}

// Mais recentes primeiro (dia, depois hora em que foi registrado).
// `forma` filtra por "livre", "va" ou "vr"; sem ela, vêm todos.
export function gastosDoMes(livre, chave, forma) {
  return Object.values(livre?.gastos || {})
    .filter((g) => g.dia.startsWith(chave + "-") && (!forma || (g.pagoCom || "livre") === forma))
    .sort((a, b) => b.dia.localeCompare(a.dia) || b.criadoEm.localeCompare(a.criadoEm));
}

// ---------- Períodos: mês do calendário ou duas entradas (como no Ritmo) ----------
//
// Quando o Ritmo usa duas entradas (campo income2), o mês financeiro começa
// no 5º dia útil e se divide em dois períodos:
//   1ª entrada: do 5º dia útil até o dia 19;
//   2ª entrada: do dia 20 até a véspera do 5º dia útil do mês seguinte.
// O que sobra da 1ª passa para a 2ª. Sem income2, o período é o mês inteiro.
// As regras abaixo copiam as do Ritmo (07-financas-dados.js) para os números
// baterem com a "sobra" que ele mostra.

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
// Vencimento: um dia antes do 5º dia útil é o do mês seguinte.
function vencimentoNoCiclo(chave, diaVenc) {
  const alvo = diaVenc < quintoDiaUtil(chave).getDate() ? mesVizinho(chave, 1) : chave;
  const [a, m] = alvo.split("-").map(Number);
  return new Date(a, m - 1, Math.min(diaVenc, new Date(a, m, 0).getDate()));
}
function entradaAutomatica(chave, diaVenc) {
  if (!diaVenc) return 1;
  return vencimentoNoCiclo(chave, diaVenc) < limitesCiclo(chave).inicio2 ? 1 : 2;
}
function entradaDe(e, chave, tipo) {
  if (e.entrada === 1 || e.entrada === 2) return e.entrada;
  return tipo === "fixo" ? entradaAutomatica(chave, Number(e.dueDay) || 0) : 1;
}

const mesesDoRitmo = (ritmo) => (Array.isArray(ritmo?.months) ? ritmo.months.filter((m) => m && m.key) : []);
export function usaEntradas(ritmo) {
  return mesesDoRitmo(ritmo).some((m) => num(m.income2) > 0);
}

// Período em que uma data cai: "AAAA-MM" (mês) ou "AAAA-MM-1"/"AAAA-MM-2".
export function periodoDe(ritmo, data) {
  if (!usaEntradas(ritmo)) return chaveMes(data);
  const ciclo = cicloDe(data);
  return `${ciclo}-${diaSo(data) >= limitesCiclo(ciclo).inicio2 ? 2 : 1}`;
}
export function periodoVizinho(id, passo) {
  const [a, m, e] = id.split("-");
  const chave = `${a}-${m}`;
  if (!e) return mesVizinho(chave, passo);
  let ciclo = chave, entrada = Number(e);
  for (let i = 0; i < Math.abs(passo); i++) {
    if (passo > 0) { if (entrada === 1) entrada = 2; else { entrada = 1; ciclo = mesVizinho(ciclo, 1); } }
    else { if (entrada === 2) entrada = 1; else { entrada = 2; ciclo = mesVizinho(ciclo, -1); } }
  }
  return `${ciclo}-${entrada}`;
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
// variáveis e parcelas que saem dele. (Os gastos do Livre ficam de fora.)
export function periodoDoRitmo(ritmo, id, agora = new Date()) {
  const [a, m, e] = id.split("-");
  const chave = `${a}-${m}`;
  const entrada = e ? Number(e) : 0;
  const mes = mesesDoRitmo(ritmo).find((x) => x.key === chave) || null;
  let inicio, fim;
  if (entrada) {
    const l = limitesCiclo(chave);
    inicio = entrada === 1 ? l.inicio1 : l.inicio2;
    fim = entrada === 1 ? l.fim1 : l.fim2;
  } else {
    inicio = new Date(Number(a), Number(m) - 1, 1);
    fim = new Date(Number(a), Number(m), 0);
  }
  const daEntrada = (x, tipo) => !entrada || entradaDe(x, chave, tipo) === entrada;
  const contas = (mes?.fixed || []).filter((x) => daEntrada(x, "fixo")).map((x) => linha(x));
  const variaveis = (mes?.variable || []).filter((x) => daEntrada(x, "variavel")).map((x) => linha(x, { pago: true }));
  // Parcelas que ainda vão sair, só no período em andamento (como o Ritmo faz).
  const emAndamento = entrada ? cicloDe(agora) === chave : chaveMes(agora) === chave;
  const mesCalendario = chaveMes(agora);
  const parcelas = !emAndamento ? [] : (Array.isArray(ritmo?.debts) ? ritmo.debts : [])
    .filter((d) => d && !d.closedAt && num(d.installment) > 0)
    .filter((d) => !(Array.isArray(d.payments) ? d.payments : []).some((p) => String(p?.date || "").slice(0, 7) === mesCalendario))
    .filter((d) => !parcelaJaNasContas(d, mes))
    .filter((d) => !entrada || entradaAutomatica(chave, Number(d.dueDay) || 0) === entrada)
    .map((d) => ({ id: String(d.id || ""), nome: String(d.name || "").trim() || "Parcela", valor: reais(cents(d.installment)), pago: false, diaVencimento: Number(d.dueDay) || 0 }));
  const renda = reais(cents(entrada === 2 ? mes?.income2 : mes?.income));
  const totalContas = somar(contas, (c) => c.valor);
  const totalVariaveis = somar(variaveis, (c) => c.valor);
  const totalParcelas = somar(parcelas, (p) => p.valor);
  const aPagar = somar([...contas, ...parcelas].filter((c) => !c.pago), (c) => c.valor);
  return {
    id, chave, entrada, temMes: Boolean(mes),
    inicio: isoDia(inicio), fim: isoDia(fim), nDias: difDias(inicio, fim) + 1,
    renda, contas, variaveis, parcelas, totalContas, totalVariaveis, totalParcelas, aPagar
  };
}

export function rotuloPeriodo(id) {
  const [a, m, e] = id.split("-");
  const mes = MESES[Number(m) - 1];
  return e ? `${e}ª entrada de ${mes}` : `${mes.charAt(0).toUpperCase() + mes.slice(1)} de ${a}`;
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

// Dinheiro livre do período antes dos gastos do Livre: renda − contas −
// variáveis do Ritmo − parcelas − guardar (+ o que sobrou da 1ª entrada, na 2ª).
function baseDoPeriodo(ritmo, livre, id, agora, profundidade = 0) {
  const p = periodoDoRitmo(ritmo, id, agora);
  const cfg = livre?.meses?.[id] || {};
  const guardar = num(cfg.guardar);
  const manual = num(cfg.orcamentoManual);
  let sobraAnterior = 0;
  if (p.entrada === 2 && profundidade === 0) {
    const ant = baseDoPeriodo(ritmo, livre, periodoVizinho(id, -1), agora, 1);
    if (ant.origem !== "nenhuma") {
      const gastoAnt = somar(gastosEntre(livre, ant.p.inicio, ant.p.fim, "livre"), (g) => g.valor);
      sobraAnterior = reais(cents(ant.orcamento) - cents(gastoAnt));
    }
  }
  const origem = p.renda > 0 ? "ritmo" : manual > 0 ? "manual" : sobraAnterior !== 0 ? "ritmo" : "nenhuma";
  const base = origem === "manual" ? manual
    : origem === "ritmo" ? reais(cents(p.renda) + cents(sobraAnterior) - cents(p.totalContas) - cents(p.totalVariaveis) - cents(p.totalParcelas))
    : 0;
  return { p, guardar, manual, sobraAnterior, origem, orcamento: reais(cents(base) - cents(guardar)) };
}

// Tudo o que as telas mostram sobre um período.
export function resumoPeriodo({ ritmo, livre, id, agora = new Date() }) {
  const b = baseDoPeriodo(ritmo, livre, id, agora);
  const { p, orcamento } = b;
  const gastos = gastosEntre(livre, p.inicio, p.fim, "livre");
  const gasto = somar(gastos, (g) => g.valor);
  const restante = reais(cents(orcamento) - cents(gasto));
  const nDias = p.nDias;
  const hoje = isoDia(agora);
  const fase = hoje < p.inicio ? "futuro" : hoje > p.fim ? "passado" : "atual";
  const diaHoje = fase === "atual" ? difDias(dataDeIso(p.inicio), agora) + 1 : fase === "passado" ? nDias : 0;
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
  const inicio = dataDeIso(p.inicio);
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
    id, chave: p.chave, periodo: p, doRitmo: p, fase, origem: b.origem, guardar: b.guardar, manual: b.manual,
    sobraAnterior: b.sobraAnterior, orcamento,
    gastos, gasto, ajustes, restante, nDias, diaHoje, diasRestantes,
    gastoHoje, gastoAntesDeHoje, limiteHoje, podeHoje, porDiaAmanha, porDiaPlanejado,
    esperado, desvio, mediaDia, projecao, porDia, diasDoMes, porCategoria, maior
  };
}

// Dias de segunda a sexta entre dois dias do mês (inclusive). Feriados não
// são descontados.
function diasUteis(chave, de, ate) {
  const [a, m] = chave.split("-").map(Number);
  let n = 0;
  for (let d = de; d <= ate; d++) {
    const s = new Date(a, m - 1, d).getDay();
    if (s !== 0 && s !== 6) n++;
  }
  return n;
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
  const uteisRestantes = fase === "atual" ? diasUteis(chave, agora.getDate(), nDias) : fase === "futuro" ? diasUteis(chave, 1, nDias) : 0;
  const porDiaUtil = uteisRestantes > 0 && saldo > 0 ? reais(Math.floor(cents(saldo) / uteisRestantes)) : null;
  const ultimo = creditos.filter((c) => c.dia <= fim).sort((a, b) => b.dia.localeCompare(a.dia))[0] || null;

  return {
    id, chave, fase, saldo, saldoInicio, creditadoMes, gastoMes, movimentos,
    uteisRestantes, porDiaUtil,
    ultimoCredito: ultimo ? ultimo.valor : 0,
    usado: creditos.length > 0 || gastos.length > 0
  };
}
