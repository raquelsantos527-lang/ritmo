// Cálculo do dinheiro livre. Funções puras (sem tela e sem nuvem) para poderem
// ser testadas com `npm test`.
//
// Dinheiro livre do mês = renda − contas fixas − parcelas de dívidas − o que
// você quer guardar. Renda, contas e parcelas vêm da aba Finanças do Ritmo
// (só leitura); o "guardar" e os gastos do dia a dia ficam no Livre.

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
    if (!/^\d{4}-\d{2}$/.test(chave) || !m || typeof m !== "object") return;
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

// Mesma regra do Ritmo (debtMatchingFixed): se a parcela já aparece entre as
// contas fixas do mês, não conta duas vezes.
function parcelaJaNasContas(divida, mes) {
  if (!mes) return false;
  const nome = String(divida.name || "").trim().toLowerCase();
  if (!nome) return false;
  return (mes.fixed || []).some((e) => {
    const n = String(e.name || "").trim().toLowerCase();
    return n.length >= 4 && (n.includes(nome) || nome.includes(n));
  });
}

// O que vem do Ritmo para um mês: renda, contas fixas e parcelas.
export function contasDoRitmo(ritmo, chave) {
  const mes = (Array.isArray(ritmo?.months) ? ritmo.months : []).find((m) => m && m.key === chave) || null;
  const contas = (Array.isArray(mes?.fixed) ? mes.fixed : []).map((e) => ({
    id: String(e.id || ""),
    nome: String(e.name || "").trim() || "Conta",
    valor: reais(cents(e.value)),
    pago: Boolean(e.paid),
    diaVencimento: Number(e.dueDay) >= 1 && Number(e.dueDay) <= 31 ? Math.round(Number(e.dueDay)) : 0
  }));
  const parcelas = (Array.isArray(ritmo?.debts) ? ritmo.debts : [])
    .filter((d) => d && num(d.installment) > 0)
    .filter((d) => !d.closedAt || String(d.closedAt).slice(0, 7) >= chave)
    .filter((d) => !parcelaJaNasContas(d, mes))
    .map((d) => ({
      id: String(d.id || ""),
      nome: String(d.name || "").trim() || "Parcela",
      valor: reais(cents(d.installment)),
      pago: (Array.isArray(d.payments) ? d.payments : []).some((p) => String(p?.date || "").slice(0, 7) === chave),
      diaVencimento: Number(d.dueDay) >= 1 && Number(d.dueDay) <= 31 ? Math.round(Number(d.dueDay)) : 0
    }));
  const renda = reais(cents(mes?.income));
  const totalContas = somar(contas, (c) => c.valor);
  const totalParcelas = somar(parcelas, (p) => p.valor);
  const aPagar = somar([...contas, ...parcelas].filter((c) => !c.pago), (c) => c.valor);
  return { temMes: Boolean(mes), renda, contas, parcelas, totalContas, totalParcelas, aPagar };
}

// Tudo o que as telas mostram sobre um mês.
export function resumoMes({ ritmo, livre, chave, agora = new Date() }) {
  const doRitmo = contasDoRitmo(ritmo, chave);
  const cfg = livre?.meses?.[chave] || {};
  const guardar = num(cfg.guardar);
  const manual = num(cfg.orcamentoManual);
  // Com renda no Ritmo, a conta é automática. Sem ela (mês ainda não lançado
  // lá), vale o valor que você digitar no Livre.
  const origem = doRitmo.renda > 0 ? "ritmo" : manual > 0 ? "manual" : "nenhuma";
  const base = origem === "ritmo"
    ? reais(cents(doRitmo.renda) - cents(doRitmo.totalContas) - cents(doRitmo.totalParcelas))
    : origem === "manual" ? manual : 0;
  const orcamento = reais(cents(base) - cents(guardar));

  // Só o que foi pago com dinheiro conta aqui; VA e VR têm saldo próprio.
  const gastos = gastosDoMes(livre, chave, "livre");
  const gasto = somar(gastos, (g) => g.valor);
  const restante = reais(cents(orcamento) - cents(gasto));
  const nDias = diasNoMes(chave);

  const chaveAtual = chaveMes(agora);
  const fase = chave === chaveAtual ? "atual" : chave < chaveAtual ? "passado" : "futuro";
  const hoje = isoDia(agora);
  const diaHoje = fase === "atual" ? agora.getDate() : fase === "passado" ? nDias : 0;
  const diasRestantes = fase === "atual" ? nDias - diaHoje + 1 : fase === "futuro" ? nDias : 0;

  const gastoHoje = fase === "atual" ? somar(gastos.filter((g) => g.dia === hoje), (g) => g.valor) : 0;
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

  // Ritmo: compara o gasto até hoje com o que seria gasto num ritmo constante.
  const esperado = fase === "atual" ? reais(Math.round(cents(orcamento) * diaHoje / nDias)) : fase === "passado" ? orcamento : 0;
  const desvio = reais(cents(gasto) - cents(esperado));
  const diasDecorridos = fase === "atual" ? diaHoje : fase === "passado" ? nDias : 0;
  const mediaDia = diasDecorridos ? reais(Math.round(cents(gasto) / diasDecorridos)) : 0;
  const projecao = fase === "atual" ? reais(Math.round(cents(mediaDia) * nDias)) : gasto;

  const porDia = Array.from({ length: nDias }, () => 0);
  gastos.forEach((g) => {
    const d = Number(g.dia.slice(8, 10));
    if (d >= 1 && d <= nDias) porDia[d - 1] = reais(cents(porDia[d - 1]) + cents(g.valor));
  });

  const mapa = new Map();
  gastos.forEach((g) => {
    const atual = mapa.get(g.categoria) || { id: g.categoria, total: 0, qtd: 0 };
    atual.total = reais(cents(atual.total) + cents(g.valor));
    atual.qtd += 1;
    mapa.set(g.categoria, atual);
  });
  const porCategoria = [...mapa.values()]
    .map((c) => ({ ...c, parte: gasto > 0 ? c.total / gasto : 0 }))
    .sort((a, b) => b.total - a.total);
  const maior = gastos.reduce((m, g) => (!m || g.valor > m.valor ? g : m), null);

  return {
    chave, fase, origem, doRitmo, guardar, manual, orcamento,
    gastos, gasto, restante, nDias, diaHoje, diasRestantes,
    gastoHoje, gastoAntesDeHoje, limiteHoje, podeHoje, porDiaAmanha, porDiaPlanejado,
    esperado, desvio, mediaDia, projecao, porDia, porCategoria, maior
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
