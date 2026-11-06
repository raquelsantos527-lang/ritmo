// Modo demonstração: mesma interface de nuvem.js, com dados de exemplo
// guardados só neste navegador. Usado por `npm run demo` e pela página de
// prévia. Nada aqui fala com o Firebase.
import { chaveMes, isoDia } from "./calculo.js";

export const modoDemo = true;
const CHAVE_LOCAL = "livre-demo-v2";

function ritmoExemplo(agora = new Date()) {
  const chave = chaveMes(agora);
  return {
    months: [{
      key: chave,
      income: 6800,
      fixed: [
        { id: "f1", name: "Aluguel", value: 2100, paid: true, dueDay: 5 },
        { id: "f2", name: "Condomínio", value: 480, paid: true, dueDay: 5 },
        { id: "f3", name: "Plano de saúde", value: 640, paid: true, dueDay: 3 },
        { id: "f4", name: "Luz", value: 185.4, paid: false, dueDay: 15 },
        { id: "f5", name: "Internet", value: 119.9, paid: true, dueDay: 8 },
        { id: "f6", name: "Celular", value: 59.9, paid: false, dueDay: 18 },
        { id: "f7", name: "Curso de inglês", value: 390, paid: false, dueDay: 20 }
      ],
      variable: []
    }],
    debts: [
      { id: "d1", name: "Notebook parcelado", installment: 312.5, dueDay: 12, payments: [] }
    ]
  };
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
  const deHoje = [["cafe", "Padaria", 14.5], ["restaurante", "Almoço perto do trabalho", 38]];
  for (let dia = 1; dia <= agora.getDate(); dia++) {
    const hoje = dia === agora.getDate();
    const quantos = hoje ? 2 : Math.floor(aleatorio() * 3);
    for (let i = 0; i < quantos; i++) {
      const [categoria, nota, base] = hoje ? deHoje[i] : modelos[Math.floor(aleatorio() * modelos.length)];
      const id = `ex-${dia}-${i}`;
      const valor = hoje ? base : Math.round(base * (0.8 + aleatorio() * 0.4) * 100) / 100;
      const data = new Date(agora.getFullYear(), agora.getMonth(), dia, 9 + i * 4);
      gastos[id] = { id, valor, categoria, nota, dia: isoDia(data), criadoEm: data.toISOString() };
    }
  }
  return { gastos, meses: { [chaveMes(agora)]: { guardar: 600 } } };
}

let dados = null;
try { dados = JSON.parse(localStorage.getItem(CHAVE_LOCAL) || "null"); } catch {}
if (!dados || dados.mes !== chaveMes(new Date())) dados = { mes: chaveMes(new Date()), ...livreExemplo() };
const ouvintes = new Set();
function mudou() {
  try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(dados)); } catch {}
  ouvintes.forEach((cb) => cb(structuredClone(dados)));
}

export function aoMudarUsuario(cb) {
  setTimeout(() => cb({ email: "demonstração" }), 0);
  return () => {};
}
export async function entrar() {}
export function sair() {}
export function ouvirSinc(cb) { cb({ offline: false, pendente: false }); return () => {}; }
export function ouvirRitmo(cb) { cb(ritmoExemplo()); return () => {}; }
export function ouvirLivre(cb) {
  ouvintes.add(cb);
  cb(structuredClone(dados));
  return () => ouvintes.delete(cb);
}
export function salvarGasto(g) { dados.gastos[g.id] = g; mudou(); }
export function apagarGasto(id) { delete dados.gastos[id]; mudou(); }
export function salvarMes(chave, campos) { dados.meses[chave] = { ...(dados.meses[chave] || {}), ...campos }; mudou(); }
export function restaurarExemplo() { dados = { mes: chaveMes(new Date()), ...livreExemplo() }; mudou(); }
