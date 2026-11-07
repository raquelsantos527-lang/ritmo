import test from "node:test";
import assert from "node:assert/strict";
import {
  resumoPeriodo, periodoDoRitmo, periodoDe, periodoVizinho, quintoDiaUtil, isoDia, usaEntradas,
  aplicarTecla, valorDosDigitos, normalizarLivre, gastosDoMes, rotuloDia, resumoVale, rotuloDatas
} from "../src/calculo.js";

// Mês com uma renda só (contas de quem não usa as duas entradas).
const ritmoMes = {
  months: [{
    key: "2026-11",
    income: 5000,
    fixed: [
      { id: "a", name: "Aluguel", value: 1800, paid: true, dueDay: 5 },
      { id: "b", name: "Luz", value: 200, paid: false, dueDay: 15 },
      { id: "c", name: "Cartão Nubank", value: 400, paid: false, dueDay: 10 }
    ],
    variable: [{ name: "Farmácia do mês", value: 100 }]
  }],
  debts: [
    { id: "d1", name: "Nubank", installment: 400, dueDay: 10, payments: [] },
    { id: "d2", name: "Empréstimo", installment: 300, dueDay: 20, payments: [] },
    { id: "d3", name: "Pago", installment: 50, dueDay: 3, payments: [{ date: "2026-11-02" }] },
    { id: "d4", name: "Antiga", installment: 100, closedAt: "2026-09-10T00:00:00Z", payments: [] }
  ]
};

// Novembro da Raquel, como está no Ritmo (duas entradas).
const ritmoEntradas = {
  months: [{
    key: "2026-11",
    income: 1360,
    income2: 3690,
    fixed: [
      { id: "f1", name: "Conta 1", value: 300, paid: true, dueDay: 10 },
      { id: "f2", name: "Conta 2", value: 200, paid: true, dueDay: 12 },
      { id: "f3", name: "Conta 3", value: 150, paid: true, dueDay: 15 },
      { id: "f4", name: "Conta 4", value: 120, paid: false, dueDay: 18 },
      { id: "f5", name: "Conta 5", value: 1200, paid: false, dueDay: 25 },
      { id: "f6", name: "Conta 6", value: 467, paid: false, dueDay: 5 }, // dia 5 = o de dezembro
      { id: "f7", name: "Conta 7", value: 200, paid: false, dueDay: 10, entrada: 2 }
    ],
    variable: [
      { id: "v1", name: "Variável 1", value: 80 },
      { id: "v2", name: "Variável 2", value: 775, entrada: 2 }
    ]
  }],
  debts: []
};

test("um mês só: renda − contas − variáveis do Ritmo − parcelas que ainda vão sair", () => {
  const agora = new Date(2026, 10, 6, 12);
  const p = periodoDoRitmo(ritmoMes, "2026-11", agora);
  assert.equal(p.totalContas, 2400);
  assert.equal(p.totalVariaveis, 100);
  // Nubank já está nas contas fixas; "Pago" foi pago neste mês; "Antiga" está encerrada.
  assert.deepEqual(p.parcelas.map((x) => x.nome), ["Empréstimo"]);
  const livre = normalizarLivre({
    gastos: {
      g1: { valor: 30.5, categoria: "cafe", dia: "2026-11-01" },
      g2: { valor: 69.5, categoria: "mercado", dia: "2026-11-05" },
      g3: { valor: 20, categoria: "transporte", dia: "2026-11-06" },
      g4: { valor: 50, categoria: "lazer", dia: "2026-10-30" }
    },
    meses: { "2026-11": { guardar: 400 } }
  });
  const r = resumoPeriodo({ ritmo: ritmoMes, livre, id: "2026-11", agora });
  // 5000 − 2400 − 100 − 300 − 400 guardar = 1800
  assert.equal(r.orcamento, 1800);
  assert.equal(r.gasto, 120);
  assert.equal(r.diasRestantes, 25);
  assert.equal(r.limiteHoje, 68); // (1800 − 100) / 25
  assert.equal(r.podeHoje, 48);
  assert.equal(r.porDiaAmanha, 70); // 1680 / 24
  assert.equal(r.porDia[0], 30.5);
  assert.equal(r.diasDoMes[29], 30);
});

test("duas entradas: o mês vai do 5º dia útil à véspera do próximo", () => {
  assert.ok(usaEntradas(ritmoEntradas));
  // 2/11/2026 é feriado (Finados): o 5º dia útil é segunda, 9/11.
  assert.equal(isoDia(quintoDiaUtil("2026-11")), "2026-11-09");
  assert.equal(periodoDe(ritmoEntradas, new Date(2026, 10, 7)), "2026-10");
  assert.equal(periodoDe(ritmoEntradas, new Date(2026, 10, 9)), "2026-11");
  assert.equal(periodoDe(ritmoEntradas, new Date(2026, 11, 6)), "2026-11");
  assert.equal(periodoDe(ritmoMes, new Date(2026, 10, 7)), "2026-11");
  assert.equal(periodoVizinho("2026-11", 1), "2026-12");
  const p = periodoDoRitmo(ritmoEntradas, "2026-11");
  assert.equal(rotuloDatas(p), "09/11 a 06/12"); // "Sobra até 06/12" no Ritmo
  assert.equal(p.nDias, 28);
});

test("duas entradas: soma as entradas e desconta todas as contas do mês", () => {
  const agora = new Date(2026, 10, 20, 12);
  const r = resumoPeriodo({ ritmo: ritmoEntradas, livre: normalizarLivre({}), id: "2026-11", agora });
  assert.equal(r.periodo.renda, 5050); // 1360 + 3690
  // 5050 − 3237 de contas fixas − 855 de variáveis = 1558, a sobra final do Ritmo
  assert.equal(r.orcamento, 1558);
  assert.equal(r.diasRestantes, 17); // 20/11 a 06/12

  // Começou a usar o Livre na 2ª entrada: os 510 da 1ª já foram gastos.
  const ajustado = normalizarLivre({ gastos: { x: { valor: 510, categoria: "outros", dia: "2026-11-20", ajuste: true } } });
  const r2 = resumoPeriodo({ ritmo: ritmoEntradas, livre: ajustado, id: "2026-11", agora });
  assert.equal(r2.restante, 1048);
  assert.equal(r2.gastoHoje, 0);
  assert.equal(r2.limiteHoje, 61.64); // 1048 / 17
});

test("sem renda no Ritmo usa o valor digitado no Livre", () => {
  const livre = normalizarLivre({ meses: { "2026-12": { orcamentoManual: 900, guardar: 100 } } });
  const r = resumoPeriodo({ ritmo: ritmoMes, livre, id: "2026-12", agora: new Date(2026, 10, 6) });
  assert.equal(r.origem, "manual");
  assert.equal(r.orcamento, 800);
  assert.equal(r.fase, "futuro");
  assert.equal(r.limiteHoje, null);
});

test("gastar além do limite deixa o valor de hoje negativo", () => {
  const livre = normalizarLivre({ gastos: { x: { valor: 3000, categoria: "compras", dia: "2026-11-06" } } });
  const r = resumoPeriodo({ ritmo: ritmoMes, livre, id: "2026-11", agora: new Date(2026, 10, 6) });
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
    },
    meses: { "2026-11": { guardar: 50 }, "2026-11-1": { guardar: 1 } }
  });
  const lista = gastosDoMes(livre, "2026-11");
  assert.deepEqual(lista.map((g) => g.id), ["d", "a"]);
  assert.equal(lista[0].categoria, "outros");
  assert.deepEqual(Object.keys(livre.meses), ["2026-11"]);
});

test("rótulo dos dias", () => {
  const agora = new Date(2026, 10, 6);
  assert.equal(rotuloDia("2026-11-06", agora), "Hoje");
  assert.equal(rotuloDia("2026-11-05", agora), "Ontem");
  assert.equal(rotuloDia("2026-11-02", agora), "seg, 2 de nov");
});

test("VA e VR: saldo acumula entre meses e não entra no dinheiro livre", () => {
  const livre = normalizarLivre({
    creditos: {
      c1: { vale: "vr", valor: 700, dia: "2026-10-01" },
      c2: { vale: "vr", valor: 700, dia: "2026-11-03" },
      c3: { vale: "va", valor: 500, dia: "2026-11-03" },
      c4: { vale: "xx", valor: 1, dia: "2026-11-03" }
    },
    gastos: {
      g1: { valor: 600, categoria: "restaurante", dia: "2026-10-20", pagoCom: "vr" },
      g2: { valor: 40, categoria: "restaurante", dia: "2026-11-05", pagoCom: "vr" },
      g3: { valor: 25, categoria: "cafe", dia: "2026-11-05" }
    }
  });
  assert.equal(Object.keys(livre.creditos).length, 3);
  const agora = new Date(2026, 10, 6); // sexta, 6/11
  const vr = resumoVale({ livre, vale: "vr", chave: "2026-11", agora });
  assert.equal(vr.saldoInicio, 100);
  assert.equal(vr.creditadoMes, 700);
  assert.equal(vr.gastoMes, 40);
  assert.equal(vr.saldo, 760);
  // Dias úteis de 6 a 30/11/2026: 6 (sex) + 3 semanas cheias + 30 (seg) = 17
  assert.equal(vr.uteisRestantes, 17);
  assert.equal(vr.porDiaUtil, 44.7);
  const r = resumoPeriodo({ ritmo: ritmoMes, livre, id: "2026-11", agora });
  assert.equal(r.gasto, 25);
});

test("ajuste de saldo reduz o que sobra mas não conta como gasto de hoje", () => {
  const agora = new Date(2026, 10, 10, 12);
  const livre = normalizarLivre({ gastos: {
    a: { valor: 300, categoria: "outros", dia: "2026-11-10", ajuste: true },
    b: { valor: 20, categoria: "cafe", dia: "2026-11-10" }
  } });
  const r = resumoPeriodo({ ritmo: ritmoMes, livre, id: "2026-11", agora });
  // 5000 − 2400 − 100 − 300 (Empréstimo) = 2200 livres
  assert.equal(r.restante, 1880); // 2200 − 300 − 20
  assert.equal(r.gastoHoje, 20);
  assert.equal(r.limiteHoje, 90.47); // (2200 − 300) / 21 dias
  assert.equal(r.porDia[9], 20);
  assert.deepEqual(r.porCategoria.map((c) => c.id), ["cafe"]);
});

test("controle começando no meio do mês (20/11)", () => {
  const livre = normalizarLivre({ gastos: {
    antes: { valor: 99, categoria: "cafe", dia: "2026-11-15" },
    depois: { valor: 10, categoria: "cafe", dia: "2026-11-20" }
  } });
  const base = { ritmo: ritmoEntradas, livre, id: "2026-11", inicioControle: "2026-11-20" };
  // Antes de 20/11: ainda não começou.
  assert.equal(resumoPeriodo({ ...base, agora: new Date(2026, 10, 15) }).fase, "antes");
  assert.equal(resumoPeriodo({ ...base, id: "2026-10", agora: new Date(2026, 10, 7) }).fase, "antes");
  // A partir de 20/11: só os dias e os gastos de 20/11 a 06/12 contam.
  const r = resumoPeriodo({ ...base, agora: new Date(2026, 10, 20, 12) });
  assert.equal(r.fase, "atual");
  assert.equal(r.desde, "2026-11-20");
  assert.equal(r.nDias, 17);
  assert.equal(r.diasRestantes, 17);
  assert.equal(r.gasto, 10);
  assert.equal(r.diasDoMes[0], 20);
  assert.equal(normalizarLivre({}).config.inicio, null);
  assert.equal(normalizarLivre({ config: { inicio: "" } }).config.inicio, "");
});
