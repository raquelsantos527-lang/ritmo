// Modo demonstração: mesma interface de nuvem.js, com dados de exemplo
// guardados só neste navegador. Usado por `npm run demo` e pela página de
// prévia. Nada aqui fala com o Firebase.
import { chaveMes, isoDia } from "./calculo.js";

export const modoDemo = true;
const CHAVE_LOCAL = "livre-demo-v9";

// Ritmo de exemplo com duas entradas (5º dia útil e dia 20), como na conta
// da Raquel, para o mês anterior, o atual e o próximo.
function ritmoExemplo(agora = new Date()) {
  const mes = (passo) => {
    const key = chaveMes(new Date(agora.getFullYear(), agora.getMonth() + passo, 1));
    const pago = passo < 0;
    return {
      key,
      income: 1360,
      income2: 3690,
      fixed: [
        { id: `${key}-f1`, name: "Plano de saúde", value: 320, paid: true, dueDay: 10 },
        { id: `${key}-f2`, name: "Internet", value: 120, paid: true, dueDay: 12 },
        { id: `${key}-f3`, name: "Celular", value: 60, paid: true, dueDay: 15 },
        { id: `${key}-f4`, name: "Luz", value: 270, paid: pago, dueDay: 18 },
        { id: `${key}-f5`, name: "Aluguel", value: 1400, paid: pago, dueDay: 5 },
        { id: `${key}-f6`, name: "Condomínio", value: 280, paid: pago, dueDay: 25 },
        { id: `${key}-f7`, name: "Curso de inglês", value: 187, paid: pago, dueDay: 28 }
      ],
      variable: [
        { id: `${key}-v1`, name: "Farmácia do mês", value: 80, entrada: 1 },
        { id: `${key}-v2`, name: "Fatura do cartão", value: 775, entrada: 2 }
      ]
    };
  };
  return { months: [mes(-1), mes(0), mes(1)], debts: [] };
}

// Gastos de exemplo do dia 1 até hoje, sempre iguais para o mesmo mês.
function livreExemplo(agora = new Date()) {
  const modelos = [
    ["cafe", "Padaria", 14.5], ["mercado", "Hortifruti", 46.8], ["transporte", "Uber", 18.9],
    ["restaurante", "Almoço perto do trabalho", 38], ["delivery", "Pizza de sexta", 72.9],
    ["farmacia", "Farmácia", 27.35], ["cafe", "Café da tarde", 9.5], ["beleza", "Esmalte", 16],
    ["lazer", "Cinema", 34], ["compras", "Presente de aniversário", 89.9], ["mercado", "Mercado da semana", 128.4],
    ["transporte", "Combustível", 120], ["cafe", "Cafeteria", 12], ["casa", "Lâmpadas", 22.9],
    ["restaurante", "Jantar", 64], ["outros", "Estacionamento", 15]
  ];
  let semente = agora.getFullYear() * 100 + agora.getMonth();
  const aleatorio = () => ((semente = (semente * 9301 + 49297) % 233280) / 233280);
  const gastos = {};
  // Hoje: um café e um almoço, para o exemplo abrir com folga no dia.
  const deHoje = [["cafe", "Padaria", 14.5, "livre"], ["restaurante", "Almoço perto do trabalho", 38, "vr"]];
  const lancar = (dia, i, [categoria, nota, base, pagoCom], exato) => {
    const id = `ex-${dia}-${i}`;
    const valor = exato ? base : Math.round(base * (0.8 + aleatorio() * 0.4) * 100) / 100;
    const data = new Date(agora.getFullYear(), agora.getMonth(), dia, 9 + i * 3);
    gastos[id] = { id, valor, categoria, nota, dia: isoDia(data), pagoCom, criadoEm: data.toISOString() };
  };
  for (let dia = 1; dia <= agora.getDate(); dia++) {
    if (dia === agora.getDate()) { deHoje.forEach((m, i) => lancar(dia, i, m, true)); continue; }
    const util = ![0, 6].includes(new Date(agora.getFullYear(), agora.getMonth(), dia).getDay());
    let i = 0;
    // Compra do mês no VA, logo no começo.
    if (dia === 2) lancar(dia, i++, ["mercado", "Mercado do mês", 214.6, "va"], true);
    // Dia útil: almoço no VR quase sempre.
    if (util && aleatorio() < 0.85) lancar(dia, i++, ["restaurante", "Almoço perto do trabalho", 36, "vr"]);
    const extras = Math.floor(aleatorio() * (util ? 2 : 3));
    for (let k = 0; k < extras; k++) {
      const [categoria, nota, base] = modelos[Math.floor(aleatorio() * modelos.length)];
      lancar(dia, i++, [categoria, nota, base, categoria === "mercado" ? "va" : "livre"]);
    }
  }
  const primeiro = isoDia(new Date(agora.getFullYear(), agora.getMonth(), 1));
  const creditos = {
    "cr-va": { id: "cr-va", vale: "va", valor: 650, dia: primeiro, nota: "Crédito do mês", criadoEm: primeiro },
    "cr-vr": { id: "cr-vr", vale: "vr", valor: 880, dia: primeiro, nota: "Crédito do mês", criadoEm: primeiro },
    "cr-vr-sobra": { id: "cr-vr-sobra", vale: "vr", valor: 46.3, dia: primeiro, nota: "Saldo que já estava no cartão", criadoEm: primeiro }
  };
  // Período de exemplo: do dia 1º até o dia 5 do mês seguinte.
  const fimPeriodo = isoDia(new Date(agora.getFullYear(), agora.getMonth() + 1, 5));
  const periodos = { "per-1": { id: "per-1", valor: 1400, inicio: primeiro, fim: fimPeriodo, criadoEm: primeiro } };
  return { gastos, creditos, periodos, migracao: { de10: "exemplo" } };
}

let dados = null;
try { dados = JSON.parse(localStorage.getItem(CHAVE_LOCAL) || "null"); } catch {}
if (!dados || dados.mes !== chaveMes(new Date())) dados = { mes: chaveMes(new Date()), ...livreExemplo() };
const ouvintes = new Set();
function mudou() {
  try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(dados)); } catch {}
  ouvintes.forEach((cb) => cb(structuredClone(dados), { daNuvem: true }));
}

export function aoMudarUsuario(cb) {
  setTimeout(() => cb({ email: "demonstração" }), 0);
  return () => {};
}
export async function entrar() {}
export function sair() {}
const sinc = { online: true, daNuvem: true, pendente: false, erroLeitura: "", erroGravar: "", cacheNoAparelho: true, ultimaSinc: new Date().toISOString() };
export function ouvirSinc(cb) { cb({ ...sinc }); return () => {}; }
export function ouvirRitmo(cb) { cb(ritmoExemplo()); return () => {}; }
export function ouvirLivre(cb) {
  ouvintes.add(cb);
  cb(structuredClone(dados), { daNuvem: true });
  return () => ouvintes.delete(cb);
}
export function salvarGasto(g) { dados.gastos[g.id] = g; mudou(); }
export function apagarGasto(id) { delete dados.gastos[id]; mudou(); }
export function salvarCredito(c) { dados.creditos = dados.creditos || {}; dados.creditos[c.id] = c; mudou(); }
export function apagarCredito(id) { delete dados.creditos?.[id]; mudou(); }
export function salvarPeriodo(p) { dados.periodos = { ...(dados.periodos || {}), [p.id]: p }; mudou(); }
export function apagarPeriodo(id) { delete dados.periodos?.[id]; mudou(); }
// Resgate de exemplo: um "backup" com dois gastos e um crédito que não estão
// nos dados de exemplo, para ver a tela de recuperar.
export async function procurarNosBackups() {
  const ontem = new Date(); ontem.setDate(ontem.getDate() - 1);
  const dia = isoDia(ontem);
  return [{ quando: new Date().toISOString(), data: {
    topics: [{ id: "estudo" }],
    gastos: {
      "bk-1": { id: "bk-1", valor: 23.9, categoria: "cafe", nota: "Café com bolo", dia, pagoCom: "livre", criadoEm: ontem.toISOString() },
      "bk-2": { id: "bk-2", valor: 41.5, categoria: "restaurante", nota: "Almoço", dia, pagoCom: "vr", criadoEm: ontem.toISOString() }
    },
    creditos: { "bk-c": { id: "bk-c", vale: "va", valor: 120, dia, nota: "Crédito extra", criadoEm: ontem.toISOString() } }
  } }];
}
export function recuperarItens(itens) {
  for (const t of ["gastos", "creditos", "periodos"]) (itens[t] || []).forEach((x) => { dados[t] = { ...(dados[t] || {}), [x.id]: x }; });
  dados.resgate = { feitoEm: new Date().toISOString() };
  mudou();
  return Promise.resolve();
}
export function adicionarItens(itens) {
  for (const t of ["gastos", "creditos", "periodos"]) (itens[t] || []).forEach((x) => { dados[t] = { ...(dados[t] || {}), [x.id]: x }; });
  mudou();
  return Promise.resolve();
}
export function marcarResgate(info) { dados.resgate = { ...info, em: new Date().toISOString() }; mudou(); return Promise.resolve(); }
export async function sincronizarAgora() { return "ok"; }
export function aoVoltar() {}
export function restaurarExemplo() { dados = { mes: chaveMes(new Date()), ...livreExemplo() }; mudou(); }
