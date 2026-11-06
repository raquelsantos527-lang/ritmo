import test from "node:test";
import assert from "node:assert/strict";
import { resumoMes, contasDoRitmo, aplicarTecla, valorDosDigitos, normalizarLivre, gastosDoMes, rotuloDia } from "../src/calculo.js";

const ritmo = {
  months: [{
    key: "2026-11",
    income: 5000,
    fixed: [
      { id: "a", name: "Aluguel", value: 1800, paid: true, dueDay: 5 },
      { id: "b", name: "Luz", value: 200, paid: false, dueDay: 15 },
      { id: "c", name: "Cartão Nubank", value: 400, paid: false, dueDay: 10 }
    ],
    variable: [{ name: "Qualquer coisa", value: 999 }]
  }],
  debts: [
    { id: "d1", name: "Nubank", installment: 400, dueDay: 10, payments: [] },
    { id: "d2", name: "Empréstimo", installment: 300, dueDay: 20, payments: [{ date: "2026-11-02" }] },
    { id: "d3", name: "Antiga", installment: 100, closedAt: "2026-09-10T00:00:00Z", payments: [] }
  ]
};

test("contas do Ritmo: soma fixas, parcelas sem repetir as que já estão nas fixas, ignora variáveis", () => {
  const r = contasDoRitmo(ritmo, "2026-11");
  assert.equal(r.renda, 5000);
  assert.equal(r.totalContas, 2400);
  assert.deepEqual(r.parcelas.map((p) => p.nome), ["Empréstimo"]);
  assert.equal(r.totalParcelas, 300);
  assert.equal(r.parcelas[0].pago, true);
  assert.equal(r.aPagar, 600);
});

test("dinheiro livre e limite do dia no mês atual", () => {
  const livre = normalizarLivre({
    gastos: {
      g1: { valor: 30.5, categoria: "cafe", dia: "2026-11-01" },
      g2: { valor: 69.5, categoria: "mercado", dia: "2026-11-05" },
      g3: { valor: 20, categoria: "transporte", dia: "2026-11-06" },
      g4: { valor: 50, categoria: "lazer", dia: "2026-10-30" }
    },
    meses: { "2026-11": { guardar: 500 } }
  });
  const r = resumoMes({ ritmo, livre, chave: "2026-11", agora: new Date(2026, 10, 6, 12) });
  // 5000 − 2400 − 300 − 500 guardar = 1800
  assert.equal(r.orcamento, 1800);
  assert.equal(r.gasto, 120);
  assert.equal(r.restante, 1680);
  assert.equal(r.diasRestantes, 25);
  // (1800 − 100 gastos antes de hoje) / 25 dias = 68
  assert.equal(r.limiteHoje, 68);
  assert.equal(r.podeHoje, 48);
  // 1680 / 24 dias = 70
  assert.equal(r.porDiaAmanha, 70);
  assert.equal(r.porDia[0], 30.5);
  assert.equal(r.porCategoria[0].id, "mercado");
  assert.equal(r.fase, "atual");
});

test("sem renda no Ritmo usa o valor digitado no Livre", () => {
  const livre = normalizarLivre({ meses: { "2026-12": { orcamentoManual: 900, guardar: 100 } } });
  const r = resumoMes({ ritmo, livre, chave: "2026-12", agora: new Date(2026, 10, 6) });
  assert.equal(r.origem, "manual");
  assert.equal(r.orcamento, 800);
  assert.equal(r.fase, "futuro");
  assert.equal(r.limiteHoje, null);
});

test("gastar além do limite deixa o valor de hoje negativo", () => {
  const livre = normalizarLivre({ gastos: { x: { valor: 3000, categoria: "compras", dia: "2026-11-06" } } });
  const r = resumoMes({ ritmo, livre, chave: "2026-11", agora: new Date(2026, 10, 6) });
  assert.ok(r.podeHoje < 0);
  assert.ok(r.restante < 0);
});

test("teclado de valor entra pela direita", () => {
  let d = "";
  for (const t of ["1", "2", "5", "0"]) d = aplicarTecla(d, t);
  assert.equal(valorDosDigitos(d), 12.5);
  d = aplicarTecla(d, "apagar");
  assert.equal(valorDosDigitos(d), 1.25);
  assert.equal(aplicarTecla("", "0"), "");
  assert.equal(valorDosDigitos(aplicarTecla("3", "00")), 3);
});

test("gastos inválidos são descartados e a ordem é do mais novo", () => {
  const livre = normalizarLivre({
    gastos: {
      a: { valor: 10, dia: "2026-11-02", criadoEm: "1" },
      b: { valor: 0, dia: "2026-11-03" },
      c: { valor: 5, dia: "ontem" },
      d: { valor: 7, dia: "2026-11-04", categoria: "inexistente" }
    }
  });
  const lista = gastosDoMes(livre, "2026-11");
  assert.deepEqual(lista.map((g) => g.id), ["d", "a"]);
  assert.equal(lista[0].categoria, "outros");
});

test("rótulo dos dias", () => {
  const agora = new Date(2026, 10, 6);
  assert.equal(rotuloDia("2026-11-06", agora), "Hoje");
  assert.equal(rotuloDia("2026-11-05", agora), "Ontem");
  assert.equal(rotuloDia("2026-11-02", agora), "seg, 2 de nov");
});
