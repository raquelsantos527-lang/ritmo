// Funções das novidades da versão 1.8 (atalhos, busca, comparação, backup,
// lembretes e widget). Todas puras: sem tela e sem nuvem, testadas em
// tests/funcoes.test.js.
import {
  categoria, isoDia, chaveMes, normalizarLivre, ultimoDiaUtil, listarPeriodos, resumoPeriodo, periodoNaData, vale
} from "./calculo.js";

const cents = (v) => Math.round(Number(v || 0) * 100);
const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// ---------- Atalhos: gastos que você repete ----------
// Mesma descrição (ou categoria, sem descrição) e mesma forma de pagar, pelo
// menos 2 vezes nos últimos 60 dias. O valor sugerido é o da vez mais recente
// (o almoço não custa sempre o mesmo). Os mais repetidos primeiro.
export function atalhosFrequentes(livre, agora = new Date(), max = 4) {
  const desde = isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 60));
  const grupos = new Map();
  Object.values(livre?.gastos || {}).forEach((g) => {
    if (g.ajuste || g.dia < desde) return;
    const chave = [semAcento(g.nota.trim()), g.categoria, g.pagoCom].join("|");
    const grupo = grupos.get(chave) || { qtd: 0, ultimo: "", modelo: g };
    grupo.qtd += 1;
    const quando = g.dia + (g.criadoEm || "");
    if (quando > grupo.ultimo) { grupo.ultimo = quando; grupo.modelo = g; }
    grupos.set(chave, grupo);
  });
  return [...grupos.values()]
    .filter((x) => x.qtd >= 2)
    .sort((a, b) => b.qtd - a.qtd || b.ultimo.localeCompare(a.ultimo))
    .slice(0, max)
    .map(({ modelo: g, qtd }) => ({ chave: [g.categoria, g.pagoCom, cents(g.valor), semAcento(g.nota)].join("|"), valor: g.valor, categoria: g.categoria, pagoCom: g.pagoCom, nota: g.nota, qtd }));
}

// ---------- Busca ----------
// texto: procura na descrição e no nome da categoria (sem diferenciar acento).
// min/max: faixa de valor. de/ate: datas "AAAA-MM-DD" (inclusive).
export function buscarGastos(livre, { texto = "", min = null, max = null, de = "", ate = "" } = {}) {
  const termos = semAcento(texto).split(/\s+/).filter(Boolean);
  return Object.values(livre?.gastos || {})
    .filter((g) => {
      if (de && g.dia < de) return false;
      if (ate && g.dia > ate) return false;
      if (min != null && g.valor < min) return false;
      if (max != null && g.valor > max) return false;
      if (!termos.length) return true;
      const alvo = semAcento(`${g.nota} ${categoria(g.categoria).nome} ${vale(g.pagoCom)?.sigla || "dinheiro"}`);
      return termos.every((t) => alvo.includes(t));
    })
    .sort((a, b) => b.dia.localeCompare(a.dia) || b.criadoEm.localeCompare(a.criadoEm));
}
export function buscaAtiva(b) {
  return Boolean(b && (String(b.texto || "").trim() || b.min != null || b.max != null || b.de || b.ate));
}

// ---------- Comparar com o período anterior ----------
// Compara a média por dia (justo mesmo com períodos de tamanhos diferentes e
// com o período atual ainda no meio). Por categoria: média por dia também.
export function periodoAnterior(livre, periodo) {
  const lista = listarPeriodos(livre);
  const i = lista.findIndex((p) => p.id === periodo.id);
  return i > 0 ? lista[i - 1] : null;
}
export function compararPeriodos(atual, anterior) {
  if (!atual || !anterior) return null;
  const dias = (r) => (r.fase === "atual" ? r.diaHoje : r.fase === "passado" ? r.nDias : 0);
  const da = dias(atual), db = dias(anterior);
  if (!da || !db) return null;
  const variacao = (a, b) => (b > 0 ? (a - b) / b : null);
  const mediaCat = (r, d) => Object.fromEntries(r.porCategoria.map((c) => [c.id, c.total / d]));
  const ma = mediaCat(atual, da), mb = mediaCat(anterior, db);
  const ids = new Set([...Object.keys(ma), ...Object.keys(mb)]);
  const porCategoria = {};
  ids.forEach((id) => {
    const a = ma[id] || 0, b = mb[id] || 0;
    porCategoria[id] = { porDia: Math.round(a * 100) / 100, anterior: Math.round(b * 100) / 100, diferenca: Math.round((a - b) * 100) / 100, variacao: variacao(a, b) };
  });
  return {
    mediaDia: atual.mediaDia,
    mediaDiaAnterior: anterior.mediaDia,
    variacao: variacao(atual.mediaDia, anterior.mediaDia),
    porCategoria
  };
}

// ---------- Backup ----------
export function backupJSON(livre, agora = new Date()) {
  const limpar = (obj) => Object.fromEntries(Object.entries(obj || {}).map(([id, x]) => [id, { ...x }]));
  return JSON.stringify({
    app: "livre",
    formato: 1,
    exportadoEm: agora.toISOString(),
    dados: { gastos: limpar(livre.gastos), creditos: limpar(livre.creditos), periodos: limpar(livre.periodos) }
  }, null, 2);
}
// Planilha (abre no Excel/Google Planilhas): separador ";" e vírgula decimal.
export function planilhaCSV(livre) {
  const campo = (v) => { const s = String(v ?? ""); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const valor = (v) => v.toFixed(2).replace(".", ",");
  const linhas = [["Data", "Tipo", "Descrição", "Categoria", "Pago com", "Valor"]];
  const dataBR = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  const itens = [
    ...Object.values(livre.gastos || {}).map((g) => ({ dia: g.dia, linha: [dataBR(g.dia), g.ajuste ? "Ajuste" : "Gasto", g.nota, categoria(g.categoria).nome, vale(g.pagoCom)?.sigla || "Dinheiro", valor(-g.valor)] })),
    ...Object.values(livre.creditos || {}).map((c) => ({ dia: c.dia, linha: [dataBR(c.dia), "Crédito", c.nota, "", vale(c.vale)?.sigla || "", valor(c.valor)] }))
  ].sort((a, b) => a.dia.localeCompare(b.dia));
  itens.forEach((x) => linhas.push(x.linha));
  return "﻿" + linhas.map((l) => l.map(campo).join(";")).join("\r\n") + "\r\n";
}
// Lê um arquivo de backup do Livre. Devolve os dados no formato da nuvem ou
// lança um erro com mensagem em português.
export function lerBackup(texto) {
  let obj;
  try { obj = JSON.parse(String(texto || "").replace(/^﻿/, "")); }
  catch { throw new Error("Esse arquivo não é um backup do Livre (não é JSON)."); }
  if (!obj || obj.app !== "livre" || typeof obj.dados !== "object") throw new Error("Esse arquivo não é um backup do Livre.");
  if (obj.formato > 1) throw new Error("Esse backup é de uma versão mais nova do Livre. Atualize o app.");
  const n = normalizarLivre(obj.dados);
  return { dados: obj.dados, exportadoEm: obj.exportadoEm || "", total: Object.keys(n.gastos).length + Object.keys(n.creditos).length + Object.keys(n.periodos).length };
}

// ---------- Lembretes ----------
// Lembrete diário só nos dias em que nada foi lançado: agenda os próximos
// `dias` dias no horário escolhido e pula hoje se já tem gasto hoje (ou se o
// horário já passou). Ids 1000-1099.
export function agendaDiaria({ livre, agora = new Date(), hora = 21, minuto = 0, dias = 14 }) {
  const hoje = isoDia(agora);
  const lancouHoje = Object.values(livre?.gastos || {}).some((g) => g.dia === hoje && !g.ajuste);
  const lista = [];
  for (let d = 0; d < dias; d++) {
    const at = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + d, hora, minuto);
    if (at <= agora) continue;
    if (d === 0 && lancouHoje) continue;
    lista.push({ id: 1000 + d, at, titulo: "Lançou os gastos de hoje?", texto: "Toque para registrar no Livre. Leva segundos." });
  }
  return lista;
}
// Aviso de recarga do VA/VR no último dia útil de cada mês, às 9h. Ids 2000-2099.
export function agendaRecarga({ agora = new Date(), meses = 6, hora = 9 }) {
  const lista = [];
  for (let m = 0; m < meses + 1 && lista.length < meses; m++) {
    const chave = chaveMes(new Date(agora.getFullYear(), agora.getMonth() + m, 1));
    const dia = ultimoDiaUtil(chave);
    const at = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), hora, 0);
    if (at <= agora) continue;
    lista.push({ id: 2000 + m, at, titulo: "Dia de recarga do VA e do VR", texto: "Quando cair, registre no Livre para o saldo por dia ficar certo." });
  }
  return lista;
}

// ---------- Widget ----------
// O que o widget da tela inicial mostra. Ele não roda o app: guarda o valor de
// hoje e o de amanhã (se você não gastar mais nada), para virar o dia sozinho.
export function dadosWidget(livre, agora = new Date()) {
  const hoje = isoDia(agora);
  const amanha = isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1));
  const p = periodoNaData(livre, hoje);
  if (!p) {
    return { dia: hoje, titulo: "Dinheiro livre", valor: "—", detalhe: "Sem período hoje", amanha, valorAmanha: "", detalheAmanha: "" };
  }
  const r = resumoPeriodo({ livre, periodo: p, agora });
  const fmt = (v) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
  const passou = r.podeHoje < 0;
  const temAmanha = r.porDiaAmanha != null && amanha <= p.fim;
  return {
    dia: hoje,
    titulo: passou ? "Passou do limite de hoje" : "Pode gastar hoje",
    valor: fmt(Math.abs(r.podeHoje)),
    detalhe: `${fmt(r.restante)} até ${p.fim.slice(8, 10)}/${p.fim.slice(5, 7)}`,
    amanha,
    valorAmanha: temAmanha ? fmt(Math.max(0, r.porDiaAmanha)) : "",
    detalheAmanha: temAmanha ? `${fmt(r.restante)} até ${p.fim.slice(8, 10)}/${p.fim.slice(5, 7)}` : ""
  };
}
