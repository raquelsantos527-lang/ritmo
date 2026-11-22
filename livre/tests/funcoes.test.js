import test from "node:test";
import assert from "node:assert/strict";
import { normalizarLivre, resumoPeriodo } from "../src/calculo.js";
import {
  atalhosFrequentes, buscarGastos, buscaAtiva, compararPeriodos, periodoAnterior,
  backupJSON, planilhaCSV, lerBackup, agendaDiaria, agendaRecarga, dadosWidget
} from "../src/funcoes.js";

const g = (id, dia, valor, categoria, nota = "", pagoCom = "livre", extra = {}) => ({ id, dia, valor, categoria, nota, pagoCom, criadoEm: dia + "T12:00:00Z", ...extra });
const livre = normalizarLivre({
  gastos: Object.fromEntries([
    g("a1", "2026-11-03", 36, "restaurante", "Almoço", "vr"),
    g("a2", "2026-11-04", 36, "restaurante", "almoço", "vr"),
    g("a3", "2026-11-05", 38.5, "restaurante", "Almoço", "vr"),
    g("p1", "2026-11-04", 14.5, "cafe", "Padaria"),
    g("p2", "2026-11-06", 14.5, "cafe", "Padaria"),
    g("u1", "2026-11-06", 89.9, "compras", "Presente"),
    g("aj", "2026-11-02", 300, "outros", "Ajuste", "livre", { ajuste: true }),
    g("aj2", "2026-11-03", 300, "outros", "Ajuste", "livre", { ajuste: true }),
    g("velho", "2026-08-01", 14.5, "cafe", "Padaria")
  ].map((x) => [x.id, x])),
  periodos: {
    p1: { id: "p1", valor: 600, inicio: "2026-10-20", fim: "2026-10-29" },
    p2: { id: "p2", valor: 1000, inicio: "2026-11-01", fim: "2026-11-20" }
  }
});
const agora = new Date(2026, 10, 10, 15, 0);

test("atalhos: o que se repete, mais frequente primeiro, sem ajustes nem coisas antigas", () => {
  const a = atalhosFrequentes(livre, agora);
  assert.deepEqual(a.map((x) => [x.nota, x.qtd]), [["Almoço", 3], ["Padaria", 2]]);
  assert.equal(a[0].pagoCom, "vr");
  assert.equal(a[0].valor, 38.5, "sugere o valor da vez mais recente");
});

test("busca por texto (sem acento), valor e datas", () => {
  assert.deepEqual(buscarGastos(livre, { texto: "almoco" }).map((x) => x.id), ["a3", "a2", "a1"]);
  assert.deepEqual(buscarGastos(livre, { texto: "cafe" }).map((x) => x.id), ["p2", "p1", "velho"], "acha pela categoria");
  assert.deepEqual(buscarGastos(livre, { min: 50, max: 100 }).map((x) => x.id), ["u1"]);
  assert.deepEqual(buscarGastos(livre, { min: 37, max: 40 }).map((x) => x.id), ["a3"]);
  assert.deepEqual(buscarGastos(livre, { texto: "padaria", de: "2026-11-01" }).map((x) => x.id), ["p2", "p1"]);
  assert.equal(buscaAtiva({ texto: " " }), false);
  assert.equal(buscaAtiva({ min: 0 }), true);
});

test("comparar com o período anterior pela média por dia", () => {
  const l = normalizarLivre({
    gastos: {
      x: g("x", "2026-10-21", 100, "mercado"), y: g("y", "2026-11-02", 60, "mercado"), z: g("z", "2026-11-03", 30, "cafe")
    },
    periodos: { p1: { id: "p1", valor: 600, inicio: "2026-10-20", fim: "2026-10-29" }, p2: { id: "p2", valor: 1000, inicio: "2026-11-01", fim: "2026-11-20" } }
  });
  const atual = resumoPeriodo({ livre: l, periodo: l.periodos.p2, agora: new Date(2026, 10, 3, 12) });
  const ant = periodoAnterior(l, l.periodos.p2);
  assert.equal(ant.id, "p1");
  const anterior = resumoPeriodo({ livre: l, periodo: ant, agora: new Date(2026, 10, 3, 12) });
  const c = compararPeriodos(atual, anterior);
  assert.equal(c.mediaDia, 30); // 90 em 3 dias
  assert.equal(c.mediaDiaAnterior, 10); // 100 em 10 dias
  assert.equal(c.variacao, 2);
  assert.equal(c.porCategoria.mercado.diferenca, 10); // 20/dia contra 10/dia
  assert.equal(c.porCategoria.cafe.variacao, null, "categoria nova não tem %");
  assert.equal(periodoAnterior(l, l.periodos.p1), null);
});

test("backup: exporta e lê de volta; recusa arquivo estranho", () => {
  const texto = backupJSON(livre, agora);
  const b = lerBackup(texto);
  assert.equal(b.total, 9 + 2);
  assert.equal(normalizarLivre(b.dados).gastos.a1.valor, 36);
  assert.throws(() => lerBackup("oi"), /não é JSON/);
  assert.throws(() => lerBackup('{"app":"outro"}'), /não é um backup/);
  const csv = planilhaCSV(livre);
  assert.match(csv, /^﻿Data;Tipo;Descrição;Categoria;Pago com;Valor\r\n/);
  assert.match(csv, /03\/11\/2026;Gasto;Almoço;Restaurante;VR;-36,00/);
});

test("lembrete diário pula hoje se já lançou; recarga no último dia útil", () => {
  const cedo = new Date(2026, 10, 6, 10, 0);
  const comGasto = agendaDiaria({ livre, agora: cedo, hora: 21, dias: 3 });
  assert.deepEqual(comGasto.map((x) => x.at.getDate()), [7, 8], "dia 6 já tem gasto");
  const semGasto = agendaDiaria({ livre: normalizarLivre({}), agora: cedo, hora: 21, dias: 3 });
  assert.deepEqual(semGasto.map((x) => x.at.getDate()), [6, 7, 8]);
  const tarde = agendaDiaria({ livre: normalizarLivre({}), agora: new Date(2026, 10, 6, 22), hora: 21, dias: 2 });
  assert.deepEqual(tarde.map((x) => x.at.getDate()), [7]);
  const r = agendaRecarga({ agora: new Date(2026, 10, 10), meses: 3 });
  assert.deepEqual(r.map((x) => x.at.toDateString()), [new Date(2026, 10, 30).toDateString(), new Date(2026, 11, 31).toDateString(), new Date(2027, 0, 29).toDateString()]);
});

test("widget: valor de hoje e de amanhã", () => {
  const w = dadosWidget(livre, agora);
  assert.equal(w.dia, "2026-11-10");
  assert.equal(w.amanha, "2026-11-11");
  assert.match(w.valor, /R\$/);
  assert.match(w.detalhe, /até 20\/11/);
  assert.ok(w.valorAmanha);
  assert.equal(dadosWidget(normalizarLivre({}), agora).detalhe, "Sem período hoje");
});
