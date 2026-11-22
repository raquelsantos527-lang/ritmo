import test from "node:test";
import assert from "node:assert/strict";
import {
  ultimoDiaUtil, proximaRecarga, resumoPeriodo, periodoDoRitmo, periodoDe, periodoVizinho, quintoDiaUtil, isoDia,
  usaEntradas, aplicarTecla, valorDosDigitos, normalizarLivre, gastosDoMes, rotuloDia, resumoVale, rotuloDatas,
  sobraDoRitmo, listarPeriodos, periodoNaData, periodoSobreposto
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

const periodo = () => normalizarLivre({ periodos: { p1: { valor: 1048, inicio: "2026-11-20", fim: "2026-12-06" } } });

test("período criado por você: valor dividido pelos dias de/até", () => {
  const livre = periodo();
  const [p] = listarPeriodos(livre);
  assert.equal(p.valor, 1048);
  const agora = new Date(2026, 10, 20, 12);
  const r = resumoPeriodo({ livre, periodo: p, agora });
  assert.equal(r.nDias, 17); // 20/11 a 06/12
  assert.equal(r.diasRestantes, 17);
  assert.equal(r.limiteHoje, 61.64); // 1048 / 17
  assert.equal(r.porDiaPlanejado, 61.64);
  assert.equal(r.diasDoMes[0], 20);
  assert.equal(periodoNaData(livre, "2026-11-19"), null);
  assert.equal(periodoNaData(livre, "2026-12-06").id, "p1");
  assert.equal(resumoPeriodo({ livre, periodo: p, agora: new Date(2026, 10, 15) }).fase, "futuro");
});

test("períodos não podem se sobrepor; datas invertidas são descartadas", () => {
  const livre = periodo();
  assert.equal(periodoSobreposto(livre, "2026-12-01", "2026-12-31").id, "p1");
  assert.equal(periodoSobreposto(livre, "2026-12-07", "2026-12-31"), null);
  assert.equal(periodoSobreposto(livre, "2026-12-01", "2026-12-31", "p1"), null);
  const ruim = normalizarLivre({ periodos: {
    x: { valor: 100, inicio: "2026-12-10", fim: "2026-12-01" },
    y: { valor: 0, inicio: "2026-12-01", fim: "2026-12-10" }
  } });
  assert.deepEqual(listarPeriodos(ruim), []);
});

test("o Ritmo calcula a sobra só para consulta", () => {
  const agora = new Date(2026, 10, 6, 12);
  const p = periodoDoRitmo(ritmoMes, "2026-11", agora);
  assert.equal(p.totalContas, 2400);
  assert.equal(p.totalVariaveis, 100);
  // Nubank já está nas contas fixas; "Pago" foi pago neste mês; "Antiga" está encerrada.
  assert.deepEqual(p.parcelas.map((x) => x.nome), ["Empréstimo"]);
  assert.equal(sobraDoRitmo(p), 2200);
  const e = periodoDoRitmo(ritmoEntradas, "2026-11", new Date(2026, 10, 20));
  assert.equal(e.renda, 5050);
  assert.equal(sobraDoRitmo(e), 1558);
});

test("gastar além do limite deixa o valor de hoje negativo", () => {
  const livre = periodo();
  livre.gastos = normalizarLivre({ gastos: { x: { valor: 3000, categoria: "compras", dia: "2026-11-21" } } }).gastos;
  const r = resumoPeriodo({ livre, periodo: listarPeriodos(livre)[0], agora: new Date(2026, 10, 21) });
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
    periodos: { ok: { valor: 50, inicio: "2026-11-01", fim: "2026-11-30" } }
  });
  const lista = gastosDoMes(livre, "2026-11");
  assert.deepEqual(lista.map((g) => g.id), ["d", "a"]);
  assert.equal(lista[0].categoria, "outros");
  assert.deepEqual(Object.keys(livre.periodos), ["ok"]);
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
  // Recarga no último dia útil: segunda, 30/11. De 6 a 29/11 são 24 dias.
  assert.equal(vr.proximaRecarga, "2026-11-30");
  assert.equal(vr.diasAteRecarga, 24);
  assert.equal(vr.porDia, 31.66); // 760 / 24
  assert.equal(vr.recargaPendente, false);
  const p = { id: "m", inicio: "2026-11-01", fim: "2026-11-30", valor: 1000 };
  assert.equal(resumoPeriodo({ livre, periodo: p, agora }).gasto, 25);
});

test("ajuste de saldo reduz o que sobra mas não conta como gasto de hoje", () => {
  const livre = periodo();
  livre.gastos = normalizarLivre({ gastos: {
    a: { valor: 300, categoria: "outros", dia: "2026-11-22", ajuste: true },
    b: { valor: 20, categoria: "cafe", dia: "2026-11-22" }
  } }).gastos;
  const r = resumoPeriodo({ livre, periodo: listarPeriodos(livre)[0], agora: new Date(2026, 10, 22, 12) });
  assert.equal(r.restante, 728); // 1048 − 300 − 20
  assert.equal(r.gastoHoje, 20);
  assert.equal(r.limiteHoje, 49.86); // (1048 − 300) / 15 dias
  assert.equal(r.porDia[2], 20);
  assert.deepEqual(r.porCategoria.map((c) => c.id), ["cafe"]);
});

test("recarga do vale no último dia útil do mês", () => {
  assert.equal(isoDia(ultimoDiaUtil("2026-11")), "2026-11-30"); // segunda
  assert.equal(isoDia(ultimoDiaUtil("2026-10")), "2026-10-30"); // 31/10 é sábado
  assert.equal(isoDia(ultimoDiaUtil("2027-01")), "2027-01-29"); // 31/01 é domingo
  // No próprio dia da recarga, a próxima já é a do mês seguinte.
  assert.equal(isoDia(proximaRecarga(new Date(2026, 10, 29))), "2026-11-30");
  assert.equal(isoDia(proximaRecarga(new Date(2026, 10, 30))), "2026-12-31");
  // No dia da recarga, sem crédito registrado: pede para registrar.
  const livre = normalizarLivre({ creditos: { c: { vale: "va", valor: 500, dia: "2026-10-30" } } });
  const va = resumoVale({ livre, vale: "va", chave: "2026-11", agora: new Date(2026, 10, 30, 9) });
  assert.equal(va.recargaPendente, true);
  assert.equal(va.diasAteRecarga, 31); // 30/11 a 30/12
});

test("resgate: só o que falta, cópia mais nova vence, períodos sem sobrepor", async () => {
  const { itensParaResgatar } = await import("../src/calculo.js");
  const atual = normalizarLivre({
    gastos: { g1: { id: "g1", valor: 10, dia: "2026-11-20", categoria: "cafe" } },
    periodos: { p1: { id: "p1", valor: 1000, inicio: "2026-11-20", fim: "2026-12-06" } }
  });
  const fontes = [
    { quando: "2026-11-21T10:00:00Z", data: {
      topics: [{ id: "t" }], // dados do Ritmo no mesmo documento: ignorados
      gastos: { g1: { id: "g1", valor: 99, dia: "2026-11-20" }, g2: { id: "g2", valor: 20, dia: "2026-11-21", nota: "antigo" } },
      creditos: { c1: { id: "c1", vale: "va", valor: 650, dia: "2026-11-01" } },
      periodos: {
        p2: { id: "p2", valor: 500, inicio: "2026-11-25", fim: "2026-11-30" },
        p3: { id: "p3", valor: 800, inicio: "2026-12-07", fim: "2026-12-31" }
      }
    } },
    { quando: "2026-11-22T10:00:00Z", data: { gastos: { g2: { id: "g2", valor: 25, dia: "2026-11-21", nota: "novo" }, ruim: { valor: -1 } } } }
  ];
  const r = itensParaResgatar(atual, fontes);
  assert.deepEqual(r.gastos.map((g) => [g.id, g.valor, g.nota]), [["g2", 25, "novo"]], "g1 já existe; g2 vem da cópia mais nova");
  assert.deepEqual(r.creditos.map((c) => c.id), ["c1"]);
  assert.deepEqual(r.periodos.map((p) => p.id), ["p3"]);
  assert.deepEqual(r.conflitos.map((p) => p.id), ["p2"], "p2 encostaria no período atual");
  assert.equal(r.total, 3);
  assert.equal(itensParaResgatar(atual, []).total, 0);
});

test("marcas de migração e resgate não viram lançamentos", () => {
  const n = normalizarLivre({ migracao: { de10: "2026-11-22" }, resgate: { feitoEm: "x" }, gastos: {} });
  assert.equal(n.meta.migrado, true);
  assert.deepEqual(n.meta.resgate, { feitoEm: "x" });
  assert.equal(normalizarLivre(null).meta.migrado, false);
});
