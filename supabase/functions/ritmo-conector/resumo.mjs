// ===== Resumo do Ritmo em texto =====
// Recebe os dados já lidos do Firestore e devolve texto em Markdown, uma
// função por seção. Aqui não tem internet nem banco: só regras de formato.
// Por isso dá para testar tudo com dados de exemplo (tests/conector-resumo.test.js).
//
// As regras de data das Finanças (5º dia útil, dia 20, feriados) são cópias
// das do app (src/app/07-financas-dados.js e 17-financas-tela.js). Se mudar
// lá, mude aqui também.

import { limpar, primeiraLinha } from "./filtro.mjs";
import EDITAL from "./edital.mjs";

// ---------- Relógio de Brasília ----------
// As datas do app são "do relógio de São Paulo", mas o servidor do Supabase
// roda em UTC: lá, às 22h de Brasília já seria amanhã. relogioSP() pega um
// instante e devolve uma data cujos dia/hora (getDate, getHours…) são os de
// Brasília. Todo o resto do arquivo trabalha só com essas datas.
const FORMATO_SP = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Sao_Paulo", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"
});
function relogioSP(instante = Date.now()) {
  const p = Object.fromEntries(FORMATO_SP.formatToParts(new Date(instante)).map((x) => [x.type, x.value]));
  return new Date(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}

// ---------- Datas ----------
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const pad = (n) => String(n).padStart(2, "0");
const isoDe = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dataDe = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
const somaDias = (iso, n) => { const d = dataDe(iso); d.setDate(d.getDate() + n); return isoDe(d); };
const ehIso = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
const ddmm = (iso) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const ddmmaaaa = (iso) => ddmm(iso) + "/" + iso.slice(0, 4);
const diaComSemana = (iso) => `${ddmm(iso)}, ${DIAS[dataDe(iso).getDay()]}`;
const diasEntre = (de, ate) => Math.round((dataDe(ate) - dataDe(de)) / 86400000);
function dataHora(agora) {
  return `${pad(agora.getDate())}/${pad(agora.getMonth() + 1)}/${agora.getFullYear()} ${pad(agora.getHours())}:${pad(agora.getMinutes())}`;
}

// ---------- Dinheiro ----------
const reais = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
const soma = (lista) => (lista || []).reduce((n, e) => n + (Number(e.value) || 0), 0);
const pct = (parte, todo) => (todo > 0 ? Math.round((parte / todo) * 100) : 0);

const lista = (v) => (Array.isArray(v) ? v : []);
// Linha que já começa com espaço é subitem do item de cima: fica como está.
const marcadores = (linhas) => linhas.map((l) => (l.startsWith("  ") ? l : "- " + l)).join("\n");
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// =====================================================================
// TAREFAS (doc 1): agenda, pendências e hábitos
// =====================================================================
// Tarefa sem data em "Hoje"/"Amanhã"/"Depois de Amanhã" vale para esse dia,
// como na tela do app (isTodayTask). Com data, a data manda.
const BANDEJA_DIA = { "Hoje": 0, "Amanhã": 1, "Depois de Amanhã": 2 };
function dataDaTarefa(t, hoje) {
  if (ehIso(t.date)) return t.date;
  if (Object.prototype.hasOwnProperty.call(BANDEJA_DIA, t.bucket)) return somaDias(hoje, BANDEJA_DIA[t.bucket]);
  return "";
}
const tarefaAberta = (t) => t && !t.done && t.bucket !== "Feito!" && String(t.title || "").trim();
// Hábito = tarefa que se repete todo dia (o Ritmo não tem módulo de hábitos).
const ehHabito = (t) => t && t.repeat === "daily";

function datasDosConcursos(est) {
  return lista(est && est.contests).flatMap((c) =>
    lista(c.dates).filter((d) => ehIso(d.date)).map((d) => ({ date: d.date, label: d.label, concurso: c.name }))
  );
}

function agenda(dados, agora, dias = 7) {
  const hoje = isoDe(agora);
  const fim = somaDias(hoje, dias);
  const itens = [];
  lista(dados.tarefas && dados.tarefas.tasks).forEach((t) => {
    if (!tarefaAberta(t) || ehHabito(t)) return;
    const data = dataDaTarefa(t, hoje);
    if (!data || data < hoje || data > fim) return;
    itens.push({ data, hora: /^\d{2}:\d{2}$/.test(t.time || "") ? t.time : "", titulo: primeiraLinha(t.title, 120), obs: primeiraLinha(t.notes) });
  });
  datasDosConcursos(dados.estudos).forEach((d) => {
    if (d.date < hoje || d.date > fim) return;
    itens.push({ data: d.date, hora: "", titulo: "Concurso: " + primeiraLinha(d.label, 120), obs: primeiraLinha(d.concurso) });
  });
  // Por dia; no mesmo dia, "dia todo" antes dos horários.
  itens.sort((a, b) => a.data.localeCompare(b.data) || a.hora.localeCompare(b.hora) || a.titulo.localeCompare(b.titulo));
  const titulo = `## Agenda (hoje até ${ddmm(fim)})`;
  if (!itens.length) return `${titulo}\nNada marcado.`;
  return `${titulo}\n` + marcadores(itens.map((i) =>
    [diaComSemana(i.data), i.hora || "dia todo", i.titulo, i.obs].filter(Boolean).join(" · ")
  ));
}

// Tudo o que está em aberto e NÃO aparece na agenda dos próximos 7 dias:
// atrasadas, sem data e com data mais longe.
function pendencias(dados, agora) {
  const hoje = isoDe(agora);
  const fim = somaDias(hoje, 7);
  const itens = [];
  lista(dados.tarefas && dados.tarefas.tasks).forEach((t) => {
    if (!tarefaAberta(t) || ehHabito(t)) return;
    const data = dataDaTarefa(t, hoje);
    if (data && data >= hoje && data <= fim) return; // já está na agenda
    const prazo = !data ? "" : data < hoje ? `atrasada desde ${ddmm(data)}` : `prazo ${ddmmaaaa(data)}`;
    // ordem: atrasadas (mais antigas primeiro), depois com data, depois sem data
    itens.push({ ordem: !data ? "9" : (data < hoje ? "0" : "1") + data, texto: [primeiraLinha(t.title, 120), prazo].filter(Boolean).join(" · ") });
  });
  itens.sort((a, b) => a.ordem.localeCompare(b.ordem) || a.texto.localeCompare(b.texto));
  if (!itens.length) return "## Pendências\nNenhuma pendência fora da agenda.";
  return "## Pendências\n" + marcadores(itens.map((i) => i.texto));
}

// Cada vez que uma tarefa diária é concluída, o app cria a do dia seguinte.
// Então "feito num dia" = uma tarefa com esse título concluída naquele dia
// (pelo horário em que foi marcada; nas antigas, pela data da tarefa).
function habitos(dados, agora) {
  const hoje = isoDe(agora);
  const inicio = somaDias(hoje, -6);
  const desde30 = somaDias(hoje, -30);
  const grupos = new Map();
  lista(dados.tarefas && dados.tarefas.tasks).forEach((t) => {
    if (!ehHabito(t) || !String(t.title || "").trim()) return;
    const chave = String(t.title).trim().toLowerCase();
    if (!grupos.has(chave)) grupos.set(chave, { titulo: primeiraLinha(t.title, 120), dias: new Set(), ativo: false });
    const g = grupos.get(chave);
    if (t.done) {
      const dia = Number(t.completedAt) > 0 ? isoDe(relogioSP(Number(t.completedAt))) : ehIso(t.date) ? t.date : "";
      if (dia) g.dias.add(dia);
      if (dia >= desde30) g.ativo = true;
    } else if (t.bucket !== "Feito!") {
      g.ativo = true;
    }
  });
  const linhas = [...grupos.values()].filter((g) => g.ativo).sort((a, b) => a.titulo.localeCompare(b.titulo)).map((g) => {
    const n = [...g.dias].filter((d) => d >= inicio && d <= hoje).length;
    return `${g.titulo}: ${n} de 7 dias · hoje: ${g.dias.has(hoje) ? "feito" : "não feito"}`;
  });
  if (!linhas.length) return "## Hábitos (últimos 7 dias)\nNenhuma tarefa diária ativa.";
  return "## Hábitos (últimos 7 dias)\n" + marcadores(linhas);
}

// =====================================================================
// LISTAS (doc 11)
// =====================================================================
const LISTAS = [["mercado", "Mercado"], ["consumo", "Consumo"], ["resolver", "Resolver"]];
function listas(dados) {
  const itens = lista(dados.listas && dados.listas.items).filter((i) => i && !i.done && String(i.name || "").trim());
  const partes = LISTAS.map(([id, nome]) => {
    const daLista = itens.filter((i) => (i.list || "mercado") === id).sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    if (!daLista.length) return `- ${nome}: nada pendente`;
    const textos = daLista.map((i) => {
      const qtd = String(i.qty || "").trim() ? ` (${primeiraLinha(i.qty, 20)})` : "";
      const lembrete = ehIso(i.remindOn) ? ` · lembrete ${ddmm(i.remindOn)}${/^\d{2}:\d{2}$/.test(i.remindAt || "") ? " " + i.remindAt : ""}` : "";
      return primeiraLinha(i.name, 80) + qtd + lembrete;
    });
    // Compras numa linha só; "Resolver" uma por linha (costuma ter lembrete).
    if (id === "resolver") return `- ${nome}:\n` + textos.map((t) => "  - " + t).join("\n");
    return `- ${nome} (${textos.length}): ${textos.join(" · ")}`;
  });
  return "## Listas\n" + partes.join("\n");
}

// =====================================================================
// ESTUDOS (doc 12)
// =====================================================================
const STATUS_CONCURSO = { previsto: "Previsto", edital: "Edital publicado", inscricoes: "Inscrições abertas", prova: "Prova marcada", nomeacao: "Aguardando nomeação" };
const NOME_ASSUNTO = new Map(EDITAL.subjects.map((s) => [s.id, s.name]));

function estudos(dados, agora) {
  const est = dados.estudos || {};
  const hoje = isoDe(agora);
  const linhas = [];

  const prova = ehIso(est.examDate) ? est.examDate : EDITAL.examDate;
  const faltam = diasEntre(hoje, prova);
  linhas.push(`Prova ANPD: ${ddmmaaaa(prova)}` + (faltam >= 0 ? ` · faltam ${faltam} dias` : ""));

  const assuntos = lista(est.subjects).filter((s) => NOME_ASSUNTO.has(s.id));
  const estudados = assuntos.filter((s) => s.status === "estudado" || s.status === "revisado").length;
  const revisados = assuntos.filter((s) => s.status === "revisado").length;
  const andamento = assuntos.filter((s) => s.status === "andamento").length;
  const total = EDITAL.subjects.length;
  linhas.push(`Edital: ${estudados} de ${total} assuntos estudados (${pct(estudados, total)}%) · ${plural(revisados, "revisado", "revisados")} · ${andamento} em andamento`);

  // Revisões dos assuntos (1, 7 e 30 dias depois de estudar).
  const revisoes = [];
  assuntos.forEach((s) => lista(s.reviews).forEach((r) => {
    if (!r.done && ehIso(r.due)) revisoes.push({ due: r.due, nome: NOME_ASSUNTO.get(s.id), dias: Number(r.days) || 0 });
  }));
  const fim7 = somaDias(hoje, 7);
  const atrasadas = revisoes.filter((r) => r.due < hoje).length;
  const deHoje = revisoes.filter((r) => r.due === hoje).length;
  const proximas = revisoes.filter((r) => r.due > hoje && r.due <= fim7).length;
  linhas.push(`Revisões: ${deHoje} hoje · ${plural(atrasadas, "atrasada", "atrasadas")} · ${proximas} nos próximos 7 dias`);
  revisoes.filter((r) => r.due <= fim7).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 20).forEach((r) => {
    const quando = r.due < hoje ? `atrasada desde ${ddmm(r.due)}` : ddmm(r.due);
    linhas.push(`  - ${quando} · ${r.nome} · revisão de ${r.dias} dia${r.dias === 1 ? "" : "s"}`);
  });

  // Sessões dos últimos 7 dias (hoje incluído).
  const inicio = somaDias(hoje, -6);
  const sessoes = lista(est.sessions).filter((s) => ehIso(s.date) && s.date >= inicio && s.date <= hoje);
  const minutos = sessoes.reduce((n, s) => n + (Number(s.minutes) || 0), 0);
  const questoes = sessoes.reduce((n, s) => n + (Number(s.questions) || 0), 0);
  const acertos = sessoes.reduce((n, s) => n + (Number(s.correct) || 0), 0);
  const horas = `${Math.floor(minutos / 60)}h${pad(minutos % 60)}`;
  linhas.push(`Últimos 7 dias: ${horas} de estudo · ${questoes} questões` + (questoes ? `, ${pct(acertos, questoes)}% de acerto` : ""));

  // Caderno de erros: só a contagem (o enunciado pode ser longo).
  const erros = lista(est.errors);
  const errosHoje = erros.filter((e) => ehIso(e.due) && e.due <= hoje && (Number(e.stage) || 0) < 3).length;
  linhas.push(`Caderno de erros: ${erros.length} anotados · ${errosHoje} para revisar hoje`);

  const materiais = lista(est.materials).filter((m) => !m.archived).length;
  linhas.push(`Materiais salvos: ${materiais}`);

  const concursos = lista(est.contests).filter((c) => String(c.name || "").trim()).map((c) => {
    const proxima = lista(c.dates).filter((d) => ehIso(d.date) && d.date >= hoje).sort((a, b) => a.date.localeCompare(b.date))[0];
    return [primeiraLinha(c.name, 120), STATUS_CONCURSO[c.status] || "Previsto", proxima ? `próxima data: ${primeiraLinha(proxima.label, 100)}, ${ddmmaaaa(proxima.date)}` : ""].filter(Boolean).join(" · ");
  });
  if (concursos.length) linhas.push("Concursos:\n" + concursos.map((c) => "  - " + c).join("\n"));

  return "## Estudos\n" + marcadores(linhas);
}

// =====================================================================
// FINANÇAS (doc 2)
// =====================================================================
// Cópia das regras do mês financeiro (só na sua conta): o mês começa no dia
// em que a 1ª entrada caiu (ou no 5º dia útil) e se divide em 1ª entrada
// (até o dia 19) e 2ª entrada (do dia 20 até a véspera do próximo mês).
const chaveDe = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1);
const proximaChave = (k) => { const [y, m] = k.split("-").map(Number); return chaveDe(new Date(y, m, 1)); };
const chaveAnterior = (k) => { const [y, m] = k.split("-").map(Number); return chaveDe(new Date(y, m - 2, 1)); };
function nomeDoMes(k) {
  const [y, m] = k.split("-").map(Number);
  const t = new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function domingoDePascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  return new Date(ano, mes - 1, ((h + l - 7 * m + 114) % 31) + 1);
}
function feriadoNacional(d) {
  const md = (d.getMonth() + 1) * 100 + d.getDate();
  if ([101, 421, 501, 907, 1012, 1102, 1115, 1120, 1225].includes(md)) return true;
  const p = domingoDePascoa(d.getFullYear());
  const sexta = new Date(p.getFullYear(), p.getMonth(), p.getDate() - 2);
  return d.getMonth() === sexta.getMonth() && d.getDate() === sexta.getDate();
}
function quintoDiaUtil(k) {
  const [y, m] = k.split("-").map(Number);
  let n = 0;
  for (let dia = 1; dia <= 31; dia++) {
    const d = new Date(y, m - 1, dia);
    if (d.getDay() === 0 || d.getDay() === 6 || feriadoNacional(d)) continue;
    if (++n === 5) return d;
  }
  return new Date(y, m - 1, 7);
}
function vencimentoNoMes(k, dia) {
  const [y, m] = k.split("-").map(Number);
  return new Date(y, m - 1, Math.min(dia, new Date(y, m, 0).getDate()));
}
function dataDaEntradaValida(k, iso) {
  if (!ehIso(iso)) return false;
  const [y, m] = k.split("-").map(Number);
  const d = dataDe(iso);
  return d >= new Date(y, m - 1, 1 - 15) && d <= new Date(y, m - 1, 25);
}

function criarFinancas(fin) {
  const meses = lista(fin.months).filter((m) => m && /^\d{4}-\d{2}$/.test(String(m.key)) && !(fin.startKey && String(m.key) < String(fin.startKey)));
  const mesDe = (k) => meses.find((m) => m.key === k) || null;
  function inicioDoMes(k) {
    const m = mesDe(k);
    if (m && dataDaEntradaValida(k, m.incomeDate)) return dataDe(m.incomeDate);
    return quintoDiaUtil(k);
  }
  // Igual a financeSecondStart do app: a 2ª anotada (income2Date), se cair
  // depois da 1ª e antes da 1ª do mês seguinte; sem anotação, o dia 20; e, se a
  // 1ª entrou no dia 20 ou depois, o mês não tem 2ª (ela começa com o seguinte).
  function inicioDaSegunda(k) {
    const [y, m] = k.split("-").map(Number);
    const mes = mesDe(k);
    const inicio = inicioDoMes(k);
    const prox = inicioDoMes(proximaChave(k));
    if (mes && ehIso(mes.income2Date)) {
      const d = dataDe(mes.income2Date);
      if (d >= new Date(y, m - 1, 2) && d <= new Date(y, m, 20) && d > inicio && d < prox) return d;
    }
    const dia20 = new Date(y, m - 1, 20);
    return dia20 > inicio ? dia20 : prox;
  }
  function limites(k) {
    const prox = inicioDoMes(proximaChave(k));
    const inicio2 = inicioDaSegunda(k);
    return {
      inicio1: inicioDoMes(k),
      fim1: new Date(inicio2.getFullYear(), inicio2.getMonth(), inicio2.getDate() - 1),
      inicio2,
      fim2: new Date(prox.getFullYear(), prox.getMonth(), prox.getDate() - 1),
      temSegunda: inicio2 < prox
    };
  }
  // "Começar em" (startKey): nada antes desse mês; até lá ele vale como o atual.
  const comeco = /^\d{4}-\d{2}$/.test(String(fin.startKey || "")) ? fin.startKey : "";
  function chaveDoCiclo(d) {
    const k = chaveDe(d);
    const dia = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const ciclo = dia >= inicioDoMes(proximaChave(k)) ? proximaChave(k) : dia < inicioDoMes(k) ? chaveAnterior(k) : k;
    return comeco && comeco > ciclo ? comeco : ciclo;
  }
  const chaveDoIso = (iso) => chaveDoCiclo(dataDe(iso));
  // A conta do dia 5 de outubro, quando o mês começa no dia 7, é a de 05/11.
  function vencimento(k, dia) {
    const inicio = inicioDoMes(k);
    if (chaveDe(inicio) === k && dia < inicio.getDate()) return vencimentoNoMes(proximaChave(k), dia);
    return vencimentoNoMes(k, dia);
  }
  const entradaAuto = (k, dia) => (!dia ? 1 : vencimento(k, dia) < limites(k).inicio2 ? 1 : 2);
  const entradaDe = (e, k, tipo) => ([1, 2, 3].includes(e.entrada) ? e.entrada : tipo === "fixed" ? entradaAuto(k, Number(e.dueDay) || 0) : 1);
  function dividaPagaNoMes(d, k) { return lista(d.payments).some((p) => ehIso(p.date) && chaveDoIso(p.date) === k); }
  function dividaJaNasFixas(d, m) {
    const nome = String(d.name || "").trim().toLowerCase();
    return lista(m.fixed).some((e) => { const n = String(e.name || "").trim().toLowerCase(); return n.length >= 4 && (n.includes(nome) || nome.includes(n)); });
  }
  // Igual a financeSplitTotals do app: cada entrada com a sua sobra.
  function totais(m, agora) {
    const p = {};
    [1, 2, 3].forEach((n) => { p[n] = { entrada: Number(n === 1 ? m.income : n === 2 ? m.income2 : m.income3) || 0, fixas: 0, variaveis: 0, dividas: 0 }; });
    lista(m.fixed).forEach((e) => { p[entradaDe(e, m.key, "fixed")].fixas += Number(e.value) || 0; });
    lista(m.variable).forEach((e) => { p[entradaDe(e, m.key, "variable")].variaveis += Number(e.value) || 0; });
    const atual = m.key === chaveDoCiclo(agora);
    if (atual) {
      lista(fin.debts).filter((d) => !d.closedAt && Number(d.installment) > 0 && !dividaPagaNoMes(d, m.key) && !dividaJaNasFixas(d, m))
        .forEach((d) => { p[entradaAuto(m.key, Number(d.dueDay) || 0)].dividas += Number(d.installment); });
    }
    [1, 2, 3].forEach((n) => { p[n].saidas = p[n].fixas + p[n].variaveis + p[n].dividas; p[n].sobra = p[n].entrada - p[n].saidas; });
    const separado = Math.max(0, Number(m.move12) || 0);
    p[1].sobra -= separado;
    p[2].sobra += separado;
    const lim = limites(m.key);
    const ativa = !atual ? 0 : agora < lim.inicio2 ? 1 : 2;
    return { p, separado, lim, ativa };
  }
  return { meses, mesDe, chaveDoCiclo, vencimento, totais };
}

function financas(dados, agora, chavePedida) {
  const fin = dados.financas || {};
  const F = criarFinancas(fin);
  const chave = /^\d{4}-\d{2}$/.test(String(chavePedida || "")) ? chavePedida : F.chaveDoCiclo(agora);
  const m = F.mesDe(chave);
  const hoje = isoDe(agora);
  const partes = [];

  if (!m) {
    partes.push(`${nomeDoMes(chave)}: mês ainda não criado no Ritmo.`);
  } else {
    const { p, separado, lim, ativa } = F.totais(m, agora);
    partes.push(`**${nomeDoMes(chave)}** · 1ª entrada de ${ddmm(isoDe(lim.inicio1))} a ${ddmm(isoDe(lim.fim1))} · ` + (lim.temSegunda ? `2ª de ${ddmm(isoDe(lim.inicio2))} a ${ddmm(isoDe(lim.fim2))}` : "sem 2ª entrada neste mês"));
    const nomes = { 1: "1ª entrada", 2: "2ª entrada", 3: "Renda extra" };
    const saldo = [1, 2, 3].filter((n) => n !== 3 || p[3].entrada > 0 || p[3].saidas > 0).map((n) => {
      const x = p[n];
      const det = [x.fixas && `fixas ${reais(x.fixas)}`, x.variaveis && `variáveis ${reais(x.variaveis)}`, x.dividas && `parcelas ${reais(x.dividas)}`].filter(Boolean).join(", ");
      const mov = n === 1 && separado ? ` · separado para a 2ª: ${reais(separado)}` : n === 2 && separado ? ` · recebeu da 1ª: ${reais(separado)}` : "";
      return `${nomes[n]}${ativa === n ? " (agora)" : ""}: ${reais(x.entrada)} · saídas ${reais(x.saidas)}${det ? ` (${det})` : ""}${mov} · sobra ${reais(x.sobra)}`;
    });
    partes.push("### Saldos\n" + marcadores(saldo));

    const fixas = lista(m.fixed).map((e) => {
      let venc = "";
      let situacao = e.paid ? "paga" : "em aberto";
      if (Number(e.dueDay) > 0) {
        const v = isoDe(F.vencimento(m.key, Number(e.dueDay)));
        venc = `vence ${ddmm(v)}`;
        if (!e.paid && v < hoje) situacao = "atrasada";
      }
      return [primeiraLinha(e.name, 80) || "Sem nome", reais(e.value), venc, situacao].filter(Boolean).join(" · ");
    });
    partes.push("### Contas fixas do mês\n" + (fixas.length ? marcadores(fixas) : "Nenhuma."));

    const porCategoria = {};
    lista(m.variable).forEach((e) => { const c = e.category || "Sem categoria"; porCategoria[c] = (porCategoria[c] || 0) + (Number(e.value) || 0); });
    const orc = fin.budgets && typeof fin.budgets === "object" ? fin.budgets : {};
    const cats = [...new Set([...Object.keys(porCategoria), ...Object.keys(orc)])].sort();
    const linhasCat = cats.map((c) => {
      const gasto = porCategoria[c] || 0;
      const limite = Number(orc[c]) || 0;
      return limite > 0 ? `${c}: ${reais(gasto)} de ${reais(limite)} (${pct(gasto, limite)}%)` : `${c}: ${reais(gasto)}`;
    });
    const gastos = lista(m.variable).map((e) => [primeiraLinha(e.name, 80) || "Sem nome", reais(e.value), e.category || ""].filter(Boolean).join(" · "));
    partes.push(`### Gastos variáveis (total ${reais(soma(m.variable))})\n` +
      (linhasCat.length ? "Por categoria:\n" + marcadores(linhasCat) + "\n" : "") +
      (gastos.length ? "Lançamentos:\n" + marcadores(gastos) : "Nenhum gasto lançado."));

    const metasMes = lista(m.goals).map((g) => primeiraLinha(typeof g === "string" ? g : g && (g.title || g.text), 120)).filter(Boolean);
    const checklist = lista(m.checklist).filter((c) => c && c.title).map((c) => `[${c.done ? "x" : " "}] ${primeiraLinha(c.title, 120)}`);
    const nota = limpar(m.description);
    if (metasMes.length || checklist.length || nota) {
      partes.push("### Planos do mês\n" + [metasMes.length && marcadores(metasMes), checklist.length && marcadores(checklist), nota && "Anotação: " + nota].filter(Boolean).join("\n"));
    }
  }

  const dividas = lista(fin.debts).filter((d) => d && d.name && !d.closedAt).map((d) => [
    primeiraLinha(d.name, 80), d.kind || "", d.creditor ? primeiraLinha(d.creditor, 60) : "",
    `saldo ${reais(d.balance)}`,
    Number(d.installment) > 0 ? `parcela ${reais(d.installment)}` + (Number(d.installmentsTotal) > 0 ? ` (${Number(d.installmentsPaid) || 0} de ${d.installmentsTotal} pagas)` : "") : "",
    Number(d.dueDay) > 0 ? `vence dia ${d.dueDay}` : ""
  ].filter(Boolean).join(" · "));
  partes.push("### Dívidas\n" + (dividas.length ? marcadores(dividas) : "Nenhuma em aberto."));

  const inv = fin.investments || {};
  const guardar = [inv.emergency, inv.challenge, ...lista(inv.reserves)].filter((i) => i && i.enabled !== false).map((i) => {
    const nome = primeiraLinha(i.name, 80) || (i.id === "emergency" ? "Reserva de emergência" : i.id === "challenge" ? "Desafio Itaú" : "Investimento");
    const alvo = Number(i.target) > 0 ? ` de ${reais(i.target)} (${pct(Number(i.saved) || 0, Number(i.target))}%)` : "";
    return [`${nome}: ${reais(i.saved)}${alvo}`, Number(i.monthly) > 0 ? `${reais(i.monthly)}/mês` : "", primeiraLinha(i.institution, 60), primeiraLinha(i.modality, 60)].filter(Boolean).join(" · ");
  });
  partes.push("### Guardar (reservas e investimentos)\n" + (guardar.length ? marcadores(guardar) : "Nada cadastrado."));

  const todosInv = [inv.emergency, inv.challenge, ...lista(inv.reserves)].filter(Boolean);
  const metas = lista(inv.goals).filter((g) => g && g.title).map((g) => {
    const ligado = g.investmentId ? todosInv.find((i) => i.id === g.investmentId) : null;
    const atual = ligado ? Number(ligado.saved) || 0 : Number(g.saved) || 0;
    const prazo = /^\d{4}-\d{2}$/.test(String(g.deadline || "")) ? `até ${g.deadline.slice(5)}/${g.deadline.slice(0, 4)}` : "";
    return [primeiraLinha(g.title, 100), Number(g.value) > 0 ? `${reais(atual)} de ${reais(g.value)} (${pct(atual, Number(g.value))}%)` : reais(atual), prazo, g.done ? "concluída" : ""].filter(Boolean).join(" · ");
  });
  if (metas.length) partes.push("### Metas\n" + marcadores(metas));

  // Desafios de depósitos (aba Guardar): meta, guardado, falta, depósitos
  // feitos e as faixas que ainda têm quadradinhos livres.
  lista(fin.challenges).filter((d) => d && d.id).forEach((d) => {
    const faixas = lista(d.faixas).filter((f) => Number(f && f.valor) > 0 && Number(f.quantidade) > 0)
      .map((f) => ({ valor: Number(f.valor), quantidade: Math.floor(Number(f.quantidade)) }))
      .sort((a, b) => a.valor - b.valor);
    const deps = lista(d.depositos).filter((x) => x && faixas.some((f) => f.valor === Number(x.valor)));
    const guardado = deps.reduce((n, x) => n + Number(x.valor), 0);
    const total = faixas.reduce((n, f) => n + f.quantidade, 0);
    const meta = Number(d.meta) > 0 ? Number(d.meta) : faixas.reduce((n, f) => n + f.valor * f.quantidade, 0);
    const livres = faixas.map((f) => ({ f, livres: f.quantidade - deps.filter((x) => Number(x.valor) === f.valor).length })).filter((x) => x.livres > 0)
      .map(({ f, livres }) => `${reais(f.valor)}: ${livres} de ${f.quantidade} livres`);
    const ultimo = deps.map((x) => String(x.data || "")).filter(ehIso).sort().pop();
    partes.push(`### ${primeiraLinha(d.nome, 80) || "Desafio dos depósitos"}\n` + marcadores([
      `Meta: ${reais(meta)} · guardado ${reais(guardado)} (${pct(guardado, meta)}%) · falta ${reais(Math.max(0, meta - guardado))}`,
      `Depósitos feitos: ${deps.length} de ${total}` + (ultimo ? ` · último em ${ddmm(ultimo)}` : ""),
      livres.length ? "Faixas com quadradinhos livres: " + livres.join("; ") : "Todos os quadradinhos marcados."
    ]));
  });

  // Cadastro de contas e prestadores: sem Pix, telefone, "como pagar" e
  // observações (podem ter CPF, conta ou código de barras).
  const cadastradas = lista(fin.payees).filter((p) => p && p.name && p.active !== false).map((p) => [
    primeiraLinha(p.name, 80), primeiraLinha(p.service, 60), Number(p.value) > 0 ? reais(p.value) : "", Number(p.dueDay) > 0 ? `dia ${p.dueDay}` : "", p.category || ""
  ].filter(Boolean).join(" · "));
  if (cadastradas.length) partes.push("### Contas e prestadores cadastrados\n" + marcadores(cadastradas));

  const anteriores = [];
  for (let k = chaveAnterior(chave), n = 0; n < 3; k = chaveAnterior(k), n++) {
    const x = F.mesDe(k);
    if (!x) continue;
    const entrou = (Number(x.income) || 0) + (Number(x.income2) || 0) + (Number(x.income3) || 0);
    const saiu = soma(x.fixed) + soma(x.variable);
    anteriores.push(`${nomeDoMes(k)}: entrou ${reais(entrou)} · saiu ${reais(saiu)} · sobrou ${reais(entrou - saiu)}`);
  }
  if (anteriores.length) partes.push("### Meses anteriores\n" + marcadores(anteriores));

  return "## Finanças\n" + partes.join("\n\n");
}

// =====================================================================
// RESUMO COMPLETO
// =====================================================================
function cabecalho(agora) {
  return `# Ritmo · Resumo\nAtualizado em ${dataHora(agora)}`;
}
// Todas as seções, sem o cabeçalho.
function todasAsSecoes(dados, agora) {
  return [agenda(dados, agora), habitos(dados, agora), pendencias(dados, agora), listas(dados), estudos(dados, agora), financas(dados, agora)].join("\n\n");
}
function resumoGeral(dados, agora) {
  return cabecalho(agora) + "\n\n" + todasAsSecoes(dados, agora);
}

export { relogioSP, cabecalho, resumoGeral, todasAsSecoes, agenda, pendencias, habitos, listas, estudos, financas };
