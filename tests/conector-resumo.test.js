// Conector do Claude (supabase/functions/ritmo-conector): formatos do resumo
// e filtro de dados sensíveis, com dados de exemplo e relógio fixo.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { AGORA, SENSIVEIS, dadosDeExemplo } = require("./conector-exemplo");
const { montarEdital, DESTINO } = require("../scripts/copiar-edital-conector");

const PASTA = "../supabase/functions/ritmo-conector/";
let R, limpar, DOCUMENTOS;
test.before(async () => {
  R = await import(PASTA + "resumo.mjs");
  ({ limpar } = await import(PASTA + "filtro.mjs"));
  ({ DOCUMENTOS } = await import(PASTA + "firestore.mjs"));
});

test("a cópia do edital no conector está igual à do app", () => {
  assert.equal(fs.readFileSync(DESTINO, "utf8"), montarEdital(), "rode: npm run conector:edital");
});

test("relógio de Brasília independe do fuso do servidor", () => {
  // 01:30 de 25/12 em UTC = 22:30 de 24/12 em Brasília.
  const sp = R.relogioSP(Date.UTC(2026, 11, 25, 1, 30));
  assert.deepEqual([sp.getDate(), sp.getMonth() + 1, sp.getHours(), sp.getMinutes()], [24, 12, 22, 30]);
});

test("filtro: some com senha, login, e-mail e números longos", () => {
  assert.equal(limpar("senha: abc123"), "[trecho oculto]");
  assert.equal(limpar("Login do portal"), "[trecho oculto]");
  assert.equal(limpar("PIN 4321"), "[trecho oculto]");
  assert.equal(limpar("código de acesso 998877"), "[trecho oculto]");
  assert.equal(limpar("falar com maria@exemplo.com"), "falar com [e-mail]");
  assert.equal(limpar("cartão 4111 1111 1111 1111"), "cartão •••• 1111");
  assert.equal(limpar("CPF 123.456.789-00"), "CPF •••• 8900");
  assert.equal(limpar("conta 98765-4"), "conta •••• 7654");
  assert.equal(limpar("tel (35) 99999-1234"), "tel (35) •••• 1234");
  // Só a linha com senha some; as outras ficam.
  assert.equal(limpar("comprar pão\nsenha 1234"), "comprar pão\n[trecho oculto]");
});

test("filtro: datas, dinheiro e leis continuam", () => {
  assert.equal(limpar("Prova em 18/04/2027"), "Prova em 18/04/2027");
  assert.equal(limpar("2026-12-24"), "2026-12-24");
  assert.equal(limpar("custou R$ 1.234.567"), "custou R$ 1.234.567");
  assert.equal(limpar("1.234.567,89 no total"), "1.234.567,89 no total");
  assert.equal(limpar("Lei 13.709/2018, art. 7º"), "Lei 13.709/2018, art. 7º");
  assert.equal(limpar("Código Civil, art. 186"), "Código Civil, art. 186");
  assert.equal(limpar("Pinterest"), "Pinterest");
});

test("o documento 7 (Senhas) não está entre os lidos", () => {
  assert.deepEqual(Object.values(DOCUMENTOS).sort(), ["1", "11", "12", "2"]);
});

test("nenhum dado sensível do exemplo aparece no resumo completo", () => {
  const texto = R.resumoGeral(dadosDeExemplo(), AGORA);
  SENSIVEIS.forEach((s) => assert.ok(!texto.includes(s), `vazou: ${s}`));
  assert.ok(!/\bsenha\b/i.test(texto), "a palavra senha apareceu");
  assert.ok(!/@/.test(texto), "apareceu um e-mail");
});

test("cabeçalho com data e hora de Brasília", () => {
  assert.equal(R.cabecalho(AGORA), "# Ritmo · Resumo\nAtualizado em 24/12/2026 14:00");
});

test("agenda: hoje até 7 dias, sem hábitos, com datas de concurso", () => {
  const t = R.agenda(dadosDeExemplo(), AGORA);
  assert.equal(t, [
    "## Agenda (hoje até 31/12)",
    "- 24/12, quinta · 09:00 · Ligar para o banco · Levar comprovante",
    "- 25/12, sexta · dia todo · Comprar presente",
    "- 26/12, sábado · dia todo · Faxina",
    "- 28/12, segunda · dia todo · Concurso: Abrem as inscrições · ANPD · Especialista em Regulação (Direito)"
  ].join("\n"));
  assert.ok(R.agenda(dadosDeExemplo(), AGORA, 1).endsWith("Comprar presente"));
});

test("pendências: atrasadas, depois com prazo, depois sem data", () => {
  assert.equal(R.pendencias(dadosDeExemplo(), AGORA), [
    "## Pendências",
    "- Renovar seguro · atrasada desde 20/12",
    "- Consulta · prazo 10/01/2027",
    "- [trecho oculto]",
    "- Organizar armário"
  ].join("\n"));
});

test("hábitos: x de 7 dias e se foi feito hoje; parados há mais de 30 dias somem", () => {
  assert.equal(R.habitos(dadosDeExemplo(), AGORA), [
    "## Hábitos (últimos 7 dias)",
    "- Alongar: 4 de 7 dias · hoje: feito",
    "- Ler 20 páginas: 1 de 7 dias · hoje: não feito"
  ].join("\n"));
});

test("listas: só o que está em aberto", () => {
  assert.equal(R.listas(dadosDeExemplo()), [
    "## Listas",
    "- Mercado (2): café · leite (2)",
    "- Consumo: nada pendente",
    "- Resolver:",
    "  - Renovar a CNH · lembrete 27/12 10:00",
    "  - Mandar CPF •••• 8900 para o RH"
  ].join("\n"));
});

test("estudos: prova, edital, revisões, semana, erros e concursos", () => {
  const t = R.estudos(dadosDeExemplo(), AGORA);
  assert.match(t, /Prova ANPD: 18\/04\/2027 · faltam 115 dias/);
  assert.match(t, /Edital: 3 de 54 assuntos estudados \(6%\) · 1 revisado · 1 em andamento/);
  assert.match(t, /Revisões: 1 hoje · 1 atrasada · 1 nos próximos 7 dias/);
  assert.match(t, /\n  - atrasada desde 23\/12 · Hipóteses legais de tratamento · revisão de 1 dia/);
  assert.match(t, /Últimos 7 dias: 3h20 de estudo · 60 questões, 80% de acerto/);
  assert.match(t, /Caderno de erros: 3 anotados · 1 para revisar hoje/);
  assert.match(t, /ANPD · Especialista em Regulação \(Direito\) · Edital publicado · próxima data: Abrem as inscrições, 28\/12\/2026/);
});

test("finanças: ciclo de dezembro, saldos por entrada e vencimentos", () => {
  const t = R.financas(dadosDeExemplo(), AGORA);
  // 5º dia útil: 07/12/2026; o de janeiro é 08/01/2027 (1º/01 é feriado).
  assert.match(t, /\*\*Dezembro de 2026\*\* · 1ª entrada de 07\/12 a 19\/12 · 2ª de 20\/12 a 07\/01/);
  // Luz (dia 10) e Internet (dia 15) saem da 1ª; Aluguel (dia 5) vence em
  // 05/01 e sai da 2ª. A parcela do empréstimo (dia 15) entra na 1ª.
  assert.match(t, /1ª entrada: R\$ 5\.000,00 · saídas R\$ 1\.390,00 \(fixas R\$ 280,00, variáveis R\$ 760,00, parcelas R\$ 350,00\) · separado para a 2ª: R\$ 200,00 · sobra R\$ 3\.410,00/);
  assert.match(t, /2ª entrada \(agora\): R\$ 3\.000,00 · saídas R\$ 1\.545,50/);
  assert.match(t, /Luz · R\$ 180,00 · vence 10\/12 · atrasada/);
  assert.match(t, /Aluguel · R\$ 1\.500,00 · vence 05\/01 · em aberto/);
  assert.match(t, /Mercado: R\$ 640,00 de R\$ 800,00 \(80%\)/);
  assert.match(t, /Empréstimo pessoal · Empréstimo · Banco X · saldo R\$ 4\.000,00 · parcela R\$ 350,00 \(8 de 24 pagas\) · vence dia 15/);
  assert.match(t, /Reserva de emergência: R\$ 3\.000,00 de R\$ 10\.000,00 \(30%\) · R\$ 500,00\/mês · Nubank · CDB/);
  assert.match(t, /Viagem para Salvador · R\$ 1\.000,00 de R\$ 4\.000,00 \(25%\) · até 07\/2027/);
  assert.match(t, /Cemig · Luz · R\$ 180,00 · dia 10/);
  assert.match(t, /Novembro de 2026: entrou R\$ 8\.000,00 · saiu R\$ 870,00 · sobrou R\$ 7\.130,00/);
  assert.match(t, /Anotação: Cartão •••• 1111 vence dia 15/);
  assert.ok(!t.includes("Desafio Itaú"), "investimento desligado não aparece");
  assert.ok(!t.includes("Antiga"), "dívida quitada não aparece");
});

test("finanças: desafio dos depósitos, mês sem 2ª entrada e começo em janeiro", () => {
  const dados = dadosDeExemplo();
  dados.financas.challenges = [{
    id: "deposito5000", nome: "Desafio dos depósitos", meta: 5000,
    faixas: [{ valor: 10, quantidade: 10 }, { valor: 200, quantidade: 5 }, { valor: 150, quantidade: 10 }],
    depositos: [
      { id: "10-1", valor: 10, data: "2026-12-20" },
      { id: "10-2", valor: 10, data: "2026-12-27" },
      { id: "200-1", valor: 200, data: "2026-12-22" },
      { id: "200-2", valor: 200, data: "2026-12-23" },
      { id: "200-3", valor: 200, data: "2026-12-24" },
      { id: "200-4", valor: 200, data: "2026-12-25" },
      { id: "200-5", valor: 200, data: "2026-12-26" }
    ]
  }];
  const t = R.financas(dados, AGORA);
  assert.match(t, /### Desafio dos depósitos\n- Meta: R\$ 5\.000,00 · guardado R\$ 1\.020,00 \(20%\) · falta R\$ 3\.980,00/);
  assert.match(t, /Depósitos feitos: 7 de 25 · último em 27\/12/);
  assert.match(t, /Faixas com quadradinhos livres: R\$ 10,00: 8 de 10 livres; R\$ 150,00: 10 de 10 livres/);
  assert.ok(!/R\$ 200,00: \d+ de 5 livres/.test(t), "faixa completa não aparece como livre");

  // Janeiro/2027: começa em janeiro (startKey), 1ª anotada em 20/01, sem 2ª.
  dados.financas.startKey = "2027-01";
  dados.financas.months.push({ key: "2027-01", income: 3690, incomeDate: "2027-01-20", fixed: [], variable: [] });
  const j = R.financas(dados, AGORA);
  assert.match(j, /\*\*Janeiro de 2027\*\* · 1ª entrada de 20\/01 a 04\/02 · sem 2ª entrada neste mês/);
  assert.ok(!j.includes("Dezembro de 2026: entrou"), "meses antes do começo não aparecem");
});

test("finanças: outro mês pelo parâmetro", () => {
  const t = R.financas(dadosDeExemplo(), AGORA, "2026-11");
  assert.match(t, /\*\*Novembro de 2026\*\*/);
  assert.ok(!t.includes("(agora)"));
  assert.match(R.financas(dadosDeExemplo(), AGORA, "2030-01"), /Janeiro de 2030: mês ainda não criado no Ritmo\./);
});

test("dados vazios não quebram nenhuma seção", () => {
  const t = R.resumoGeral({}, AGORA);
  assert.match(t, /Nada marcado\./);
  assert.match(t, /Nenhuma pendência fora da agenda\./);
  assert.match(t, /Dezembro de 2026: mês ainda não criado no Ritmo\./);
});
