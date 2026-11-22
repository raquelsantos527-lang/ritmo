import "./estilo.css";
import * as nuvem from "@nuvem";
import {
  CATEGORIAS, categoria, chaveMes, isoDia, mesVizinho, rotuloMes, rotuloMesTitulo, rotuloDia,
  dinheiro, dinheiroCurto, aplicarTecla, valorDosDigitos, normalizarLivre,
  VALES, vale, resumoVale, resumoPeriodo, periodoDe, periodoDoRitmo, sobraDoRitmo,
  gastosEntre, gastosDoMes, listarPeriodos, periodoNaData, periodoSobreposto, diasEntre, itensParaResgatar
} from "./calculo.js";
import {
  atalhosFrequentes, buscarGastos, buscaAtiva, compararPeriodos, periodoAnterior, backupJSON, planilhaCSV, lerBackup
} from "./funcoes.js";
import {
  ehApp, exportarArquivo, lerLembretes, salvarLembretes, pedirPermissaoAvisos, agendarLembretes, aoTocarLembrete, atualizarWidget
} from "./nativo.js";

const raiz = document.getElementById("app");
const est = {
  usuario: undefined, // undefined = carregando; null = fora da conta
  ritmo: null,
  livre: { gastos: {}, creditos: {}, periodos: {}, meta: {} },
  aba: "hoje",
  mes: chaveMes(new Date()), // mês visto em Gastos e em VA e VR
  periodoSel: null, // período visto em Resumo (null = o atual)
  filtro: "",
  valeAberto: "va",
  sinc: { online: true, daNuvem: false, pendente: false, erroLeitura: "", erroGravar: "", cacheNoAparelho: true, ultimaSinc: null },
  resgate: null, // lançamentos achados (backups do Ritmo ou arquivo importado), esperando você decidir
  busca: { texto: "", min: null, max: null, de: "", ate: "" }, // busca em Gastos
  filtrosAbertos: false,
  atalhos: [], // gastos que você repete (tela Hoje)
  erroEntrar: "",
  entrando: false
};
let desligar = [];
let folha = null; // gasto, crédito de vale, ajuste ou formulário aberto embaixo
let renderAdiado = false;
let resgateProcurado = false; // procura automática: uma vez por abertura

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const novoId = () => globalThis.crypto?.randomUUID?.() || "g-" + Date.now() + "-" + Math.random().toString(16).slice(2);
function lerDinheiro(texto) {
  const limpo = String(texto || "").replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
  const v = parseFloat(limpo);
  return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0;
}
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const nomeMes = (chave) => rotuloMes(chave).split(" de ")[0];
const semValorR$ = (v) => (v ? dinheiro(v).replace(/^R\$\s/, "") : "");
const datasPeriodo = (p) => `${ddmm(p.inicio)} a ${ddmm(p.fim)}`;

// Períodos de dinheiro livre que você cria (valor + de/até).
const periodoAtual = (agora = new Date()) => periodoNaData(est.livre, isoDia(agora));
function proximoPeriodo(agora = new Date()) {
  const hoje = isoDia(agora);
  return listarPeriodos(est.livre).find((p) => p.inicio > hoje) || null;
}
// Período visto no Resumo: o escolhido, o de hoje, o último que já passou ou o primeiro.
function periodoVisto(agora = new Date()) {
  const lista = listarPeriodos(est.livre);
  const escolhido = lista.find((p) => p.id === est.periodoSel);
  if (escolhido) return escolhido;
  const hoje = isoDia(agora);
  return periodoAtual(agora) || [...lista].reverse().find((p) => p.fim < hoje) || lista[0] || null;
}
// O que o Ritmo mostra para o mês financeiro de hoje (só para consulta).
function ritmoDeHoje(agora = new Date()) {
  const p = periodoDoRitmo(est.ritmo, periodoDe(est.ritmo, agora), agora);
  return { ...p, sobra: sobraDoRitmo(p) };
}

// ---------------- Conta e dados ----------------

nuvem.aoMudarUsuario((u) => {
  desligar.forEach((f) => f && f());
  desligar = [];
  est.usuario = u;
  est.ritmo = null;
  est.livre = { gastos: {}, creditos: {}, periodos: {}, meta: {} };
  est.resgate = null;
  resgateProcurado = false;
  if (u) {
    desligar.push(nuvem.ouvirRitmo((dados) => { est.ritmo = dados; render(); }));
    desligar.push(nuvem.ouvirLivre((dados, info) => {
      est.livre = normalizarLivre(dados);
      render();
      efeitosNativos();
      if (info && info.daNuvem) talvezProcurarResgate();
    }));
    desligar.push(nuvem.ouvirSinc((s) => {
      // Gravação recusada pela nuvem: avisa na hora, não só no topo.
      if (s.erroGravar && s.erroGravar !== est.sinc.erroGravar) avisar(`Não foi salvo na nuvem. ${s.erroGravar}`, 6000);
      est.sinc = s;
      renderTopo();
    }));
    montarEstrutura();
  }
  render();
});

// ---------------- Estrutura fixa ----------------

const ICONES = {
  hoje: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>',
  gastos: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6.5h12M8 12h12M8 17.5h12"/><circle cx="4" cy="6.5" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="17.5" r="1"/></svg>',
  resumo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V11M10 20V5M16 20v-7M21 20H3"/></svg>',
  vales: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 9.5h19M6 15h4"/></svg>',
  mes: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4M7.5 14h3M13.5 14h3M7.5 17.5h3"/></svg>'
};
// Ícones pequenos da interface, no mesmo traço dos das abas.
const icone = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  esquerda: icone('<path d="M15 5l-7 7 7 7"/>'),
  direita: icone('<path d="M9 5l7 7-7 7"/>'),
  mais: icone('<path d="M12 5v14M5 12h14"/>'),
  calendario: icone('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  feito: icone('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  lupa: icone('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  filtro: icone('<path d="M4 6h16M7 12h10M10 18h4"/>'),
  sobe: icone('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  desce: icone('<path d="M12 5v14M6 13l6 6 6-6"/>')
};

// Widget e lembretes acompanham os dados (com uma pequena espera, para não
// refazer a cada gravação).
let efeitosTimer = null;
function efeitosNativos() {
  clearTimeout(efeitosTimer);
  efeitosTimer = setTimeout(() => {
    atualizarWidget(est.livre);
    agendarLembretes(est.livre).catch((e) => console.warn("Lembretes:", e));
  }, 1500);
}

function montarEstrutura() {
  raiz.innerHTML = `
    ${nuvem.modoDemo ? '<div class="faixa-demo">Demonstração · dados de exemplo, nada é salvo na sua conta</div>' : ""}
    <header class="topo" id="topo"></header>
    <main class="conteudo" id="conteudo"></main>
    <button type="button" class="botao-novo" data-acao="novo" aria-label="Registrar gasto">${I.mais}</button>
    <nav class="abas" aria-label="Seções">
      ${botaoAba("hoje", "Hoje")}
      ${botaoAba("gastos", "Gastos")}
      ${botaoAba("vales", "VA e VR")}
      ${botaoAba("resumo", "Resumo")}
      ${botaoAba("mes", "Períodos")}
    </nav>
    <div id="folha-raiz"></div>`;
}
function botaoAba(id, nome) {
  return `<button type="button" class="aba" data-acao="aba" data-aba="${id}">${ICONES[id]}<span>${nome}</span></button>`;
}

function render() {
  if (est.usuario === undefined) {
    raiz.innerHTML = '<div class="carregando"><span class="marca-sinal">L</span></div>';
    return;
  }
  if (est.usuario === null) return renderEntrar();
  const conteudo = document.getElementById("conteudo");
  if (!conteudo) montarEstrutura();
  // Não redesenha embaixo de quem está digitando.
  const foco = document.activeElement;
  if (foco && foco.matches("input:not([type=checkbox]):not([type=radio]):not([type=file])") && document.getElementById("conteudo").contains(foco)) {
    renderAdiado = true;
    return;
  }
  renderAdiado = false;
  const agora = new Date();
  document.getElementById("conteudo").innerHTML = TELAS[est.aba](agora);
  document.querySelectorAll(".aba").forEach((b) => b.setAttribute("aria-current", String(b.dataset.aba === est.aba)));
  renderTopo();
}

// Estado da sincronização em palavras. O mais grave aparece primeiro.
function estadoSinc(s = est.sinc) {
  if (s.erroGravar) return { estado: "erro", texto: "Erro ao salvar · toque" };
  if (s.erroLeitura) return { estado: "erro", texto: "Sem conexão com a nuvem · toque" };
  if (!s.online) return s.pendente
    ? { estado: "pendente", texto: "Offline — envia quando a conexão voltar" }
    : { estado: "offline", texto: "Offline" };
  if (!s.daNuvem) return { estado: "enviando", texto: "Conectando…" };
  if (s.pendente) return { estado: "enviando", texto: "Salvando…" };
  return { estado: "ok", texto: "Sincronizado" };
}
function renderTopo() {
  const topo = document.getElementById("topo");
  if (!topo) return;
  const { estado, texto } = estadoSinc();
  topo.innerHTML = `
    <div class="marca"><span class="marca-sinal">L</span><span class="marca-nome">Livre</span></div>
    <button type="button" class="sinc" data-estado="${estado}" data-acao="sincronizar" aria-label="${texto}. Toque para sincronizar agora">${texto}</button>`;
}
async function sincronizarAgora() {
  const antes = est.sinc.erroGravar || est.sinc.erroLeitura;
  avisar("Sincronizando…");
  const r = await nuvem.sincronizarAgora();
  if (r === "ok") avisar(antes ? "Conexão refeita. Tudo sincronizado." : "Tudo sincronizado");
  else if (r === "offline") avisar("Sem internet. O que você lançou fica guardado no celular e sobe quando a conexão voltar, com o app aberto.", 6000);
  else avisar("Ainda enviando. Deixe o app aberto com internet por alguns segundos.", 5000);
}

// ---------------- Resgate pelos backups do Ritmo ----------------
// Até a versão 1.6 o Livre gravava no mesmo documento que a Biblioteca de
// estudos do Ritmo, e o Ritmo apagava os gastos. Os backups diários do Ritmo
// podem ter pegado alguns. Aqui o Livre procura (só lendo) e você escolhe o
// que volta. Procura sozinho uma vez; depois, só pelo botão na aba Períodos.
function talvezProcurarResgate() {
  if (resgateProcurado || !est.livre.meta?.migrado || est.livre.meta?.resgate) return;
  resgateProcurado = true;
  procurarResgate(false);
}
const chaveItem = (tipo, id) => `${tipo}:${id}`;
async function procurarResgate(manual) {
  if (manual) avisar("Procurando nos backups do Ritmo…");
  try {
    const fontes = await nuvem.procurarNosBackups();
    const r = itensParaResgatar(est.livre, fontes);
    if (r.total) {
      const marcados = new Set([
        ...r.gastos.map((g) => chaveItem("gastos", g.id)),
        ...r.creditos.map((c) => chaveItem("creditos", c.id)),
        ...r.periodos.map((p) => chaveItem("periodos", p.id))
      ]);
      est.resgate = { ...r, marcados, backups: fontes.length, origem: "ritmo" };
      render();
      if (manual) abrirResgate();
    } else {
      est.resgate = null;
      if (manual) avisar(fontes.length ? "Nada a recuperar: o que está nos backups já está no Livre." : "Nenhum backup do Ritmo com dados do Livre.", 4000);
      else nuvem.marcarResgate({ verificado: true, encontrados: 0, backups: fontes.length });
      render();
    }
  } catch (e) {
    console.warn("Backups do Ritmo:", e);
    resgateProcurado = false; // tenta de novo na próxima leitura
    if (manual) avisar("Não consegui ler os backups agora. Tente de novo com internet.", 4000);
  }
}
function abrirResgate() {
  const r = est.resgate;
  if (!r) return;
  const agora = new Date();
  folha = { tipo: "resgate" };
  const linha = (tipo, item, ic, titulo, detalhe, valor) => `<label class="gasto resgate-item">
      <input type="checkbox" data-acao="resgate-marcar" data-chave="${esc(chaveItem(tipo, item.id))}"${r.marcados.has(chaveItem(tipo, item.id)) ? " checked" : ""}>
      ${ic}
      <span class="gasto-txt"><strong>${esc(titulo)}</strong><small>${esc(detalhe)}</small></span>
      <span class="gasto-valor">${valor}</span>
    </label>`;
  const itens = [
    ...r.periodos.map((p) => linha("periodos", p, `<span class="ic ic-periodo">${I.calendario}</span>`, `Período ${datasPeriodo(p)}`, plural(diasEntre(p.inicio, p.fim), "dia", "dias"), dinheiro(p.valor))),
    ...r.creditos.map((c) => linha("creditos", c, `<span class="ic ic-credito">${I.mais}</span>`, c.nota || `Crédito no ${vale(c.vale).sigla}`, `${vale(c.vale).sigla} · ${rotuloDia(c.dia, agora)}`, `+ ${dinheiro(c.valor)}`)),
    ...r.gastos.map((g) => {
      const c = categoria(g.categoria);
      const v = vale(g.pagoCom);
      return linha("gastos", g, `<span class="ic" data-cat="${c.id}">${c.icone}</span>`, g.nota || c.nome, [rotuloDia(g.dia, agora), v ? v.sigla : "Dinheiro"].join(" · "), dinheiro(g.valor));
    })
  ].join("");
  document.getElementById("folha-raiz").innerHTML = `<div class="folha-fundo" data-acao="fechar"></div>
    <section class="folha" role="dialog" aria-modal="true" aria-labelledby="folha-titulo">
      <div class="folha-topo">
        <button type="button" class="link" data-acao="fechar">${r.origem === "backup" ? "Cancelar" : "Depois"}</button>
        <strong id="folha-titulo">${r.origem === "backup" ? "Importar backup" : "Recuperar lançamentos"}</strong>
        <span></span>
      </div>
      <p class="ajuste-txt">${r.origem === "backup"
        ? `O arquivo${r.exportadoEm ? ` de ${new Date(r.exportadoEm).toLocaleDateString("pt-BR")}` : ""} tem ${plural(r.total, "lançamento que não está", "lançamentos que não estão")} no Livre. Só entra o que você deixar marcado; nada do que já está no Livre muda.`
        : `Encontrei nos backups do Ritmo ${plural(r.total, "lançamento que não está", "lançamentos que não estão")} no Livre. Desmarque o que você já lançou de novo ou tinha excluído de propósito.`}</p>
      <div class="lista">${itens}</div>
      ${r.conflitos.length ? `<p class="nota">${plural(r.conflitos.length, "período ficou", "períodos ficaram")} de fora porque ${r.conflitos.length === 1 ? "encosta" : "encostam"} nas datas de um período que você já tem: ${r.conflitos.map((p) => `${datasPeriodo(p)} (${dinheiro(p.valor)})`).join(", ")}.</p>` : ""}
      <div class="folha-acoes">
        <button type="button" class="botao contorno" data-acao="resgate-ignorar">${r.origem === "backup" ? "Cancelar" : "Não recuperar"}</button>
        <button type="button" class="botao primario" data-acao="resgate-ok" id="botao-resgate"></button>
      </div>
    </section>`;
  document.body.classList.add("com-folha");
  atualizarResgate();
}
function atualizarResgate() {
  const b = document.getElementById("botao-resgate");
  if (!b || !est.resgate) return;
  const n = est.resgate.marcados.size;
  b.disabled = !n;
  b.textContent = n ? `${est.resgate.origem === "backup" ? "Importar" : "Recuperar"} ${n}` : "Nada marcado";
}
function confirmarResgate() {
  const r = est.resgate;
  if (!r || !r.marcados.size) return;
  const escolhidos = (tipo) => r[tipo].filter((x) => r.marcados.has(chaveItem(tipo, x.id)));
  const itens = { gastos: escolhidos("gastos"), creditos: escolhidos("creditos"), periodos: escolhidos("periodos") };
  const n = itens.gastos.length + itens.creditos.length + itens.periodos.length;
  const doBackup = r.origem === "backup";
  if (doBackup) nuvem.adicionarItens(itens); else nuvem.recuperarItens(itens);
  est.resgate = null;
  fecharFolha();
  avisar(`${plural(n, doBackup ? "lançamento importado" : "lançamento recuperado", doBackup ? "lançamentos importados" : "lançamentos recuperados")}`);
  render();
}

// ---------------- Telas ----------------

const TELAS = { hoje: telaHoje, gastos: telaGastos, vales: telaVales, resumo: telaResumo, mes: telaPeriodos };

function seletorMes() {
  return `<div class="seletor-mes">
    <button type="button" class="seta" data-acao="mes" data-passo="-1" aria-label="Mês anterior">${I.esquerda}</button>
    <strong>${rotuloMesTitulo(est.mes)}</strong>
    <button type="button" class="seta" data-acao="mes" data-passo="1" aria-label="Próximo mês">${I.direita}</button>
  </div>`;
}
function seletorPeriodo(p) {
  const lista = listarPeriodos(est.livre);
  const i = lista.findIndex((x) => x.id === p.id);
  return `<div class="seletor-mes">
    <button type="button" class="seta" data-acao="periodo" data-id="${i > 0 ? esc(lista[i - 1].id) : ""}" aria-label="Período anterior"${i > 0 ? "" : " disabled"}>${I.esquerda}</button>
    <span class="seletor-txt"><strong>${datasPeriodo(p)}</strong><small>${dinheiro(p.valor)} · ${plural(diasEntre(p.inicio, p.fim), "dia", "dias")}</small></span>
    <button type="button" class="seta" data-acao="periodo" data-id="${i < lista.length - 1 ? esc(lista[i + 1].id) : ""}" aria-label="Próximo período"${i < lista.length - 1 ? "" : " disabled"}>${I.direita}</button>
  </div>`;
}

function itemGasto(g, agora, comDia = false) {
  const c = categoria(g.categoria);
  const titulo = g.nota || c.nome;
  const detalhe = [g.nota ? c.nome : "", comDia ? rotuloDia(g.dia, agora) : ""].filter(Boolean).join(" · ");
  const v = vale(g.pagoCom);
  return `<button type="button" class="gasto" data-acao="editar" data-id="${esc(g.id)}">
    <span class="ic" data-cat="${c.id}">${c.icone}</span>
    <span class="gasto-txt"><strong>${esc(titulo)}</strong>${detalhe || v ? `<small>${v ? `<span class="selo" data-vale="${v.id}">${v.sigla}</span>` : ""}${esc(detalhe)}</small>` : ""}</span>
    <span class="gasto-valor">${dinheiro(g.valor)}</span>
  </button>`;
}

function chipRitmo(r) {
  if (r.orcamento <= 0) return "";
  const folga = Math.abs(r.desvio);
  if (r.desvio <= 0) return `<p class="chip-ritmo" data-tom="bom"><b>No ritmo</b> ${dinheiroCurto(folga)} abaixo do esperado até hoje</p>`;
  const tom = r.desvio <= r.orcamento * 0.08 ? "atencao" : "alerta";
  return `<p class="chip-ritmo" data-tom="${tom}"><b>${tom === "atencao" ? "Um pouco acima" : "Acima do ritmo"}</b> ${dinheiroCurto(folga)} além do esperado até hoje</p>`;
}

function telaHoje(agora) {
  const pa = periodoAtual(agora);
  const r = pa ? resumoPeriodo({ livre: est.livre, periodo: pa, agora }) : null;
  let hero;
  if (!r) {
    const prox = proximoPeriodo(agora);
    hero = prox
      ? `<section class="hero">
          <p class="hero-rot">Dinheiro livre</p>
          <p class="hero-titulo">O próximo período começa ${rotuloDia(prox.inicio, agora).toLowerCase()}</p>
          <p class="hero-sub">${dinheiro(prox.valor)} de ${datasPeriodo(prox)}, ${dinheiro(prox.valor / diasEntre(prox.inicio, prox.fim))} por dia. Até lá, use o VA e o VR.</p>
          <button type="button" class="botao claro" data-acao="aba" data-aba="mes">Ver períodos</button>
        </section>`
      : `<section class="hero">
          <p class="hero-rot">Dinheiro livre</p>
          <p class="hero-titulo">Quanto você tem e até quando?</p>
          <p class="hero-sub">Defina um valor e as datas de início e fim. O Livre divide pelos dias e mostra quanto pode gastar em cada um.</p>
          <button type="button" class="botao claro" data-acao="novo-periodo">Criar período</button>
        </section>`;
  } else {
    const estourou = r.restante < 0;
    const passouHoje = r.podeHoje < 0;
    const rot = estourou ? "Passou do dinheiro livre do período" : passouHoje ? "Passou do limite de hoje" : "Ainda pode gastar hoje";
    const valor = estourou ? -r.restante : Math.abs(r.podeHoje);
    const usado = r.limiteHoje > 0 ? Math.min(1, r.gastoHoje / r.limiteHoje) : 1;
    hero = `<section class="hero">
      <p class="hero-rot">${rot}</p>
      <p class="hero-valor${passouHoje || estourou ? " neg" : ""}">${dinheiro(valor)}</p>
      <div class="medidor" role="img" aria-label="${Math.round(usado * 100)}% do limite de hoje usado"><span style="width:${(usado * 100).toFixed(1)}%"></span></div>
      <p class="hero-sub">${dinheiro(r.gastoHoje)} gastos de ${dinheiro(Math.max(0, r.limiteHoje))} para hoje</p>
      <dl class="hero-pares">
        <div><dt>Livre no período</dt><dd>${dinheiroCurto(r.restante)}</dd><small>de ${dinheiroCurto(r.orcamento)}</small></div>
        <div><dt>Faltam</dt><dd>${plural(r.diasRestantes, "dia", "dias")}</dd><small>contando hoje, até ${ddmm(pa.fim)}</small></div>
      </dl>
      <button type="button" class="hero-ajuste" data-acao="ajustar">Não bate com o que você tem? Ajustar</button>
    </section>`;
  }

  const hojeIso = isoDia(agora);
  const ontemIso = isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1));
  const todos = gastosEntre(est.livre, ontemIso, hojeIso);
  const deHoje = todos.filter((g) => g.dia === hojeIso);
  const emDinheiroHoje = deHoje.filter((g) => g.pagoCom === "livre" && !g.ajuste).reduce((n, g) => n + g.valor, 0);
  const valeHoje = deHoje.filter((g) => g.pagoCom !== "livre").reduce((n, g) => n + g.valor, 0);
  const lista = deHoje.length
    ? `<div class="lista">${deHoje.map((g) => itemGasto(g, agora)).join("")}</div>`
    : `<p class="vazio">Nenhum gasto hoje. Toque em <b>+</b> para registrar o primeiro.</p>`;
  const amanha = r && r.porDiaAmanha != null && r.orcamento > 0
    ? `<p class="nota">Se parar por aqui, amanhã o limite fica em <strong>${dinheiro(Math.max(0, r.porDiaAmanha))}</strong>.</p>` : "";
  const rt = ritmoDeHoje(agora);
  const pendentes = [...rt.contas, ...rt.parcelas].filter((c) => !c.pago);
  const contas = rt.temMes && rt.contas.length
    ? `<button type="button" class="linha-contas" data-acao="aba" data-aba="mes">
        <span><b>Contas do mês no Ritmo</b><small>${pendentes.length ? `${plural(pendentes.length, "conta ainda a pagar", "contas ainda a pagar")} · ${dinheiro(rt.aPagar)}` : "Todas pagas"}</small></span>
        <span class="seta-dir">${I.direita}</span>
      </button>` : "";
  const ontem = todos.filter((g) => g.dia === ontemIso);
  const vales = VALES.map((v) => resumoVale({ livre: est.livre, vale: v.id, chave: chaveMes(agora), agora }));
  const cartoesVales = `<div class="vales-mini">${vales.map((rv) => {
    const v = vale(rv.id);
    return `<button type="button" class="vale-mini" data-vale="${v.id}" data-acao="aba" data-aba="vales">
      <span class="vale-sigla">${v.sigla}</span>
      <strong>${rv.usado ? dinheiro(rv.saldo) : "Configurar"}</strong>
      <small>${!rv.usado ? "toque para começar" : rv.recargaPendente ? "a recarga já caiu?" : rv.porDia != null ? `${dinheiro(rv.porDia)} por dia` : "de saldo"}</small>
    </button>`;
  }).join("")}</div>`;

  const resgate = est.resgate && est.resgate.total && est.resgate.origem === "ritmo"
    ? `<button type="button" class="linha-contas destaque" data-acao="abrir-resgate">
        <span><b>Encontrei ${plural(est.resgate.total, "lançamento", "lançamentos")} nos backups do Ritmo</b><small>Coisas que o Ritmo apagou do Livre. Toque para revisar e recuperar.</small></span>
        <span class="seta-dir">${I.direita}</span>
      </button>` : "";
  est.atalhos = atalhosFrequentes(est.livre, agora);
  const atalhos = est.atalhos.length ? `<section class="bloco">
      <div class="bloco-topo"><h2>Lançar de novo</h2><span>um toque lança hoje</span></div>
      <div class="atalhos">${est.atalhos.map((a, i) => {
        const c = categoria(a.categoria);
        const v = vale(a.pagoCom);
        return `<button type="button" class="atalho" data-acao="atalho" data-i="${i}" aria-label="Lançar ${esc(a.nota || c.nome)}, ${dinheiro(a.valor)}${v ? ` no ${v.sigla}` : ""}, hoje">
          <span class="ic">${c.icone}</span>
          <span class="atalho-txt"><b>${esc(a.nota || c.nome)}</b><small>${v ? `<span class="selo" data-vale="${v.id}">${v.sigla}</span>` : ""}${dinheiro(a.valor)}</small></span>
        </button>`;
      }).join("")}</div>
    </section>` : "";
  return `${resgate}${hero}
    ${r && r.fase === "atual" ? chipRitmo(r) : ""}
    ${cartoesVales}
    ${atalhos}
    <section class="bloco">
      <div class="bloco-topo"><h2>Gastos de hoje</h2><span>${dinheiro(r ? r.gastoHoje : emDinheiroHoje)}${valeHoje ? ` <em class="mais-vale">+ ${dinheiro(valeHoje)} em vale</em>` : ""}</span></div>
      ${lista}
      ${amanha}
    </section>
    ${ontem.length ? `<section class="bloco">
      <div class="bloco-topo"><h2>Ontem</h2><span>${dinheiro(ontem.reduce((n, g) => n + g.valor, 0))}</span></div>
      <div class="lista">${ontem.map((g) => itemGasto(g, agora)).join("")}</div>
    </section>` : ""}
    ${contas}`;
}

function telaGastos(agora) {
  const b = est.busca;
  const extras = b.min != null || b.max != null || b.de || b.ate;
  const valorCampo = (v) => (v == null ? "" : semValorR$(v));
  return `<div class="busca">
      <label class="campo-busca">${I.lupa}<input id="busca-texto" type="search" enterkeyhint="search" placeholder="Buscar em todos os gastos" aria-label="Buscar gastos" autocomplete="off" value="${esc(b.texto)}"></label>
      <button type="button" class="seta${extras ? " ativo" : ""}" data-acao="filtros" aria-expanded="${est.filtrosAbertos}" aria-label="Filtrar por valor e datas">${I.filtro}</button>
    </div>
    ${est.filtrosAbertos ? `<div class="painel-filtros">
      <div class="datas-periodo">
        <label class="campo" for="busca-min"><span>Valor de</span><span class="campo-dinheiro"><i>R$</i><input id="busca-min" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(valorCampo(b.min))}"></span></label>
        <label class="campo" for="busca-max"><span>Até</span><span class="campo-dinheiro"><i>R$</i><input id="busca-max" inputmode="decimal" autocomplete="off" placeholder="sem limite" value="${esc(valorCampo(b.max))}"></span></label>
      </div>
      <div class="datas-periodo">
        <label class="campo" for="busca-de"><span>De</span><input id="busca-de" class="campo-data" type="date" value="${esc(b.de)}"></label>
        <label class="campo" for="busca-ate"><span>Até</span><input id="busca-ate" class="campo-data" type="date" value="${esc(b.ate)}"></label>
      </div>
      <button type="button" class="link" data-acao="limpar-busca">Limpar busca e filtros</button>
    </div>` : ""}
    <div id="mes-gastos">${buscaAtiva(b) ? "" : seletorMes()}</div>
    <div id="lista-gastos" class="bloco">${listaGastos(agora)}</div>`;
}
// Só a lista (com filtros e total): é redesenhada a cada letra da busca, sem
// mexer no campo em que você está digitando.
function listaGastos(agora) {
  const buscando = buscaAtiva(est.busca);
  const todos = buscando ? buscarGastos(est.livre, est.busca) : gastosDoMes(est.livre, est.mes);
  const presentes = CATEGORIAS.filter((c) => todos.some((g) => g.categoria === c.id));
  const formas = VALES.filter((v) => todos.some((g) => g.pagoCom === v.id));
  const filtroValido = !est.filtro || presentes.some((c) => c.id === est.filtro) || formas.some((v) => v.id === est.filtro);
  if (!filtroValido) est.filtro = "";
  const lista = !est.filtro ? todos : vale(est.filtro) ? todos.filter((g) => g.pagoCom === est.filtro) : todos.filter((g) => g.categoria === est.filtro);
  const chips = presentes.length > 1 || formas.length ? `<div class="chips" role="group" aria-label="Filtrar gastos">
      <button type="button" class="chip" data-acao="filtro" data-cat="" aria-pressed="${!est.filtro}">Todos</button>
      ${formas.map((v) => `<button type="button" class="chip" data-acao="filtro" data-cat="${v.id}" aria-pressed="${est.filtro === v.id}">Pagos com ${v.sigla}</button>`).join("")}
      ${presentes.map((c) => `<button type="button" class="chip" data-acao="filtro" data-cat="${c.id}" aria-pressed="${est.filtro === c.id}">${c.icone} ${c.nome}</button>`).join("")}
    </div>` : "";
  const dias = new Map();
  lista.forEach((g) => { if (!dias.has(g.dia)) dias.set(g.dia, []); dias.get(g.dia).push(g); });
  const total = lista.reduce((n, g) => n + g.valor, 0);
  const ano = String(agora.getFullYear());
  const grupos = [...dias.entries()].map(([dia, gs]) => {
    const soma = gs.reduce((n, g) => n + g.valor, 0);
    // Dia acima do "por dia" do período em que ele cai (só o que foi pago com dinheiro).
    const p = periodoNaData(est.livre, dia);
    const porDia = p ? p.valor / diasEntre(p.inicio, p.fim) : 0;
    const emDinheiro = gs.filter((g) => g.pagoCom === "livre" && !g.ajuste).reduce((n, g) => n + g.valor, 0);
    const acima = !est.filtro && !buscando && porDia > 0 && emDinheiro > porDia;
    const rotulo = rotuloDia(dia, agora) + (buscando && !dia.startsWith(ano) ? ` de ${dia.slice(0, 4)}` : "");
    return `<section class="dia">
      <div class="dia-topo"><h3>${rotulo}</h3><span${acima ? ' class="acima" title="Acima do valor por dia do período"' : ""}>${dinheiro(soma)}</span></div>
      <div class="lista">${gs.map((g) => itemGasto(g, agora)).join("")}</div>
    </section>`;
  }).join("");
  const onde = buscando ? (est.busca.de || est.busca.ate ? " no intervalo escolhido" : " em todos os meses") : "";
  return `${chips}
    <p class="total-linha">${plural(lista.length, buscando ? "resultado" : "gasto", buscando ? "resultados" : "gastos")}${onde} · <strong>${dinheiro(total)}</strong></p>
    ${grupos || `<p class="vazio">${buscando ? "Nenhum gasto encontrado. Tente outra palavra ou limpe os filtros." : `Nenhum gasto em ${rotuloMes(est.mes)}.`}</p>`}`;
}
function atualizarListaGastos() {
  const lista = document.getElementById("lista-gastos");
  if (!lista) return;
  const agora = new Date();
  lista.innerHTML = listaGastos(agora);
  document.getElementById("mes-gastos").innerHTML = buscaAtiva(est.busca) ? "" : seletorMes();
  document.querySelector("[data-acao='filtros']")?.classList.toggle("ativo", est.busca.min != null || est.busca.max != null || Boolean(est.busca.de || est.busca.ate));
}

function graficoDias(r) {
  const n = r.nDias;
  const passo = 12, larg = n * passo, alt = 120, topo = 14, base = 100;
  const maximo = Math.max(r.porDiaPlanejado * 1.4, ...r.porDia, 1);
  const y = (v) => base - (v / maximo) * (base - topo);
  const hoje = r.fase === "atual" ? r.diaHoje : 0;
  const barras = r.porDia.map((v, i) => {
    const dia = i + 1; // posição no período (1 = primeiro dia)
    const h = Math.max(v > 0 ? 2 : 0, base - y(v));
    const tipo = dia === hoje ? "hoje" : r.porDiaPlanejado > 0 && v > r.porDiaPlanejado ? "acima" : "normal";
    return `<rect class="b-${tipo}" x="${i * passo + 2}" y="${base - h}" width="${passo - 4}" height="${h}" rx="2"><title>Dia ${r.diasDoMes[i]}: ${dinheiro(v)}</title></rect>`;
  }).join("");
  const indices = [...new Set([0, Math.round((n - 1) / 3), Math.round((2 * (n - 1)) / 3), n - 1])];
  const marcas = indices.map((i) => `<text x="${i * passo + passo / 2}" y="${base + 14}" text-anchor="middle">${r.diasDoMes[i]}</text>`).join("");
  const linha = r.porDiaPlanejado > 0
    ? `<line class="meta" x1="0" x2="${larg}" y1="${y(r.porDiaPlanejado)}" y2="${y(r.porDiaPlanejado)}"/>
       <text class="meta-txt" x="${larg}" y="${y(r.porDiaPlanejado) - 4}" text-anchor="end">${dinheiroCurto(r.porDiaPlanejado)}/dia</text>` : "";
  return `<svg class="grafico" viewBox="0 0 ${larg} ${alt}" role="img" aria-label="Gasto por dia no período">
    <line class="eixo" x1="0" x2="${larg}" y1="${base}" y2="${base}"/>
    ${barras}${linha}${marcas}
  </svg>`;
}

function telaVales(agora) {
  const atual = vale(est.valeAberto) ? est.valeAberto : "va";
  const v = vale(atual);
  const rv = resumoVale({ livre: est.livre, vale: atual, chave: est.mes, agora });
  const abas = `<div class="segmento grande" role="tablist" aria-label="Qual vale">
    ${VALES.map((x) => {
      const s = resumoVale({ livre: est.livre, vale: x.id, chave: est.mes, agora });
      return `<button type="button" role="tab" data-acao="vale-aberto" data-vale="${x.id}" aria-selected="${x.id === atual}">
        <b>${x.sigla}</b><small>${s.usado ? dinheiro(s.saldo) : "sem saldo"}</small>
      </button>`;
    }).join("")}
  </div>`;
  if (!rv.usado) {
    return `${seletorMes()}${abas}
      <section class="vale-cartao" data-vale="${atual}">
        <p class="vale-nome">${v.nome}</p>
        <p class="vale-titulo">Comece pelo saldo de hoje</p>
        <p class="vale-sub">Olhe no app do cartão quanto tem agora e registre aqui. Depois, registre cada recarga (cai no último dia útil do mês).</p>
        <button type="button" class="botao claro" data-acao="novo-credito" data-vale="${atual}">Registrar saldo do ${v.sigla}</button>
      </section>
      <p class="nota">Gastos pagos com ${v.sigla} saem do saldo do vale e não do seu dinheiro livre. Ao lançar um gasto, escolha <b>Pagar com ${v.sigla}</b>.</p>`;
  }
  const usado = rv.saldoInicio + rv.creditadoMes > 0 ? Math.min(1, rv.gastoMes / (rv.saldoInicio + rv.creditadoMes)) : 1;
  const extra = rv.fase === "passado" ? "Saldo no fim do mês"
    : rv.porDia != null ? `${dinheiro(rv.porDia)} por dia · ${plural(rv.diasAteRecarga, "dia", "dias")} até a recarga de ${rotuloDia(rv.proximaRecarga, agora).toLowerCase()}`
    : rv.proximaRecarga ? `Próxima recarga: ${rotuloDia(rv.proximaRecarga, agora).toLowerCase()}` : "";
  // A recarga cai no último dia útil do mês; a partir desse dia, pede para registrar.
  const semCredito = rv.recargaPendente
    ? `<button type="button" class="linha-contas destaque" data-acao="novo-credito" data-vale="${atual}">
        <span><b>A recarga do ${v.sigla} de ${ddmm(rv.recargaDoMes)} já caiu?</b><small>Toque para registrar${rv.ultimoCredito ? ` ${dinheiro(rv.ultimoCredito)}, como da última vez` : " o valor"}</small></span>
        <span class="seta-dir">${I.direita}</span>
      </button>` : "";
  const movimentos = rv.movimentos.map((m) => m.tipo === "credito"
    ? `<button type="button" class="gasto" data-acao="editar-credito" data-id="${esc(m.id)}">
        <span class="ic ic-credito">${I.mais}</span>
        <span class="gasto-txt"><strong>${esc(m.nota || "Crédito")}</strong><small>${rotuloDia(m.dia, agora)}</small></span>
        <span class="gasto-valor positivo">+ ${dinheiro(m.valor)}</span>
      </button>`
    : itemGasto(m, agora, true).replace(/<span class="selo"[^>]*>[^<]*<\/span>/, "")).join("");
  return `${seletorMes()}${abas}
    <section class="vale-cartao" data-vale="${atual}">
      <p class="vale-nome">${v.nome} · ${rv.fase === "passado" ? "fim do mês" : "saldo"}</p>
      <p class="vale-saldo${rv.saldo < 0 ? " neg" : ""}">${dinheiro(rv.saldo)}</p>
      <div class="medidor" role="img" aria-label="${Math.round(usado * 100)}% do saldo do mês usado"><span style="width:${(usado * 100).toFixed(1)}%"></span></div>
      ${extra ? `<p class="vale-sub">${extra}</p>` : ""}
      <dl class="hero-pares tres">
        <div><dt>Mês passado</dt><dd>${dinheiroCurto(rv.saldoInicio)}</dd></div>
        <div><dt>Creditado</dt><dd>${dinheiroCurto(rv.creditadoMes)}</dd></div>
        <div><dt>Gasto</dt><dd>${dinheiroCurto(rv.gastoMes)}</dd></div>
      </dl>
    </section>
    ${semCredito}
    <div class="acoes-vale">
      <button type="button" class="botao contorno" data-acao="novo-credito" data-vale="${atual}">+ Crédito no ${v.sigla}</button>
      <button type="button" class="botao primario" data-acao="novo">− Gasto com ${v.sigla}</button>
    </div>
    <section class="bloco">
      <div class="bloco-topo"><h2>Movimentos do mês</h2></div>
      ${movimentos ? `<div class="lista">${movimentos}</div>` : `<p class="vazio">Nada no ${v.sigla} em ${rotuloMes(est.mes)}.</p>`}
    </section>`;
}

function telaResumo(agora) {
  const p = periodoVisto(agora);
  if (!p) {
    return `<p class="vazio">O resumo aparece quando você tiver um período de dinheiro livre.</p>
      <button type="button" class="botao primario" data-acao="novo-periodo">Criar período</button>`;
  }
  const r = resumoPeriodo({ livre: est.livre, periodo: p, agora });
  const parte = r.orcamento > 0 ? Math.min(1, r.gasto / r.orcamento) : 0;
  // Comparação com o período anterior, pela média por dia.
  const ant = periodoAnterior(est.livre, p);
  const comparado = ant ? compararPeriodos(r, resumoPeriodo({ livre: est.livre, periodo: ant, agora })) : null;
  // Sem gastos no período anterior não há o que comparar.
  const cmp = comparado && comparado.mediaDiaAnterior > 0 ? comparado : null;
  let comparacao = "";
  if (cmp) {
    const v = cmp.variacao;
    const tom = v == null ? "" : v > 0.05 ? "ruim" : v < -0.05 ? "bom" : "";
    const frase = Math.abs(v) < 0.005 ? "igual à do período anterior"
      : `${Math.round(Math.abs(v) * 100)}% ${v > 0 ? "maior" : "menor"} que no período anterior`;
    comparacao = `<p class="comparacao" data-tom="${tom}">${v > 0.005 ? I.sobe : v < -0.005 ? I.desce : ""}<span>Média por dia ${frase} <small>(${datasPeriodo(ant)}: ${dinheiro(cmp.mediaDiaAnterior)} por dia)</small></span></p>`;
  }
  const difCat = (id) => {
    const d = cmp?.porCategoria[id];
    if (!d || Math.abs(d.diferenca) < 0.01) return "";
    return ` · <span class="dif" data-tom="${d.diferenca > 0 ? "ruim" : "bom"}">${d.diferenca > 0 ? "+" : "−"}${dinheiro(Math.abs(d.diferenca))}/dia que no anterior</span>`;
  };
  const cats = r.porCategoria.map((c) => {
    const k = categoria(c.id);
    return `<li class="cat-linha">
      <span class="ic" data-cat="${k.id}">${k.icone}</span>
      <span class="cat-info">
        <span class="cat-nome"><b>${k.nome}</b><span>${dinheiro(c.total)}</span></span>
        <span class="cat-barra" data-cat="${k.id}"><span style="width:${(c.parte * 100).toFixed(1)}%"></span></span>
        <small>${plural(c.qtd, "gasto", "gastos")} · ${Math.round(c.parte * 100)}%${difCat(c.id)}</small>
      </span>
    </li>`;
  }).join("");
  const projecaoAcima = r.fase === "atual" && r.orcamento > 0 && r.projecao > r.orcamento;
  return `${seletorPeriodo(p)}
    <section class="painel">
      <p class="rot">Gasto no período</p>
      <p class="painel-valor">${dinheiro(r.gasto)}</p>
      <div class="barra-mes"><span style="width:${(parte * 100).toFixed(1)}%"${r.gasto > r.orcamento && r.orcamento > 0 ? ' class="estourou"' : ""}></span></div>
      ${gastosEntre(est.livre, p.inicio, p.fim).some((g) => g.pagoCom !== "livre") ? '<p class="nota">Só o que foi pago com dinheiro. Gastos com VA e VR estão na aba VA e VR.</p>' : ""}
      ${r.ajustes ? `<p class="nota">Inclui ${dinheiro(r.ajustes)} de gastos antes do Livre (ajuste).</p>` : ""}
      <p class="painel-sub">de ${dinheiro(r.orcamento)} livres · ${r.restante >= 0 ? `sobram ${dinheiro(r.restante)}` : `passou ${dinheiro(-r.restante)}`}</p>
    </section>
    <dl class="numeros">
      <div><dt>Média por dia</dt><dd>${dinheiro(r.mediaDia)}</dd></div>
      <div><dt>${r.fase === "atual" ? `Projeção até ${ddmm(p.fim)}` : "Planejado por dia"}</dt><dd${projecaoAcima ? ' class="ruim"' : ""}>${r.fase === "atual" ? dinheiroCurto(r.projecao) : dinheiro(r.porDiaPlanejado)}</dd></div>
      <div><dt>Maior gasto</dt><dd>${r.maior ? dinheiro(r.maior.valor) : "—"}</dd>${r.maior ? `<small>${esc(r.maior.nota || categoria(r.maior.categoria).nome)}</small>` : ""}</div>
    </dl>
    ${comparacao}
    <section class="bloco">
      <div class="bloco-topo"><h2>Dia a dia</h2><span class="legenda"><i class="lg-acima"></i>acima do valor por dia</span></div>
      ${graficoDias(r)}
    </section>
    <section class="bloco">
      <div class="bloco-topo"><h2>Por categoria</h2></div>
      ${cats ? `<ul class="cats-lista">${cats}</ul>` : '<p class="vazio">Sem gastos neste período.</p>'}
    </section>`;
}

function linhaConta(c) {
  const situacao = c.semSituacao ? "" : c.pago ? '<span class="pill" data-tom="bom">paga</span>'
    : c.diaVencimento ? `<span class="pill">vence dia ${c.diaVencimento}</span>` : '<span class="pill">a pagar</span>';
  return `<li><span class="conta-nome">${esc(c.nome)} ${situacao}</span><span class="conta-valor">${dinheiro(c.valor)}</span></li>`;
}

// Aba Períodos: os seus períodos de dinheiro livre e, só para consulta, o Ritmo.
function telaPeriodos(agora) {
  const hoje = isoDia(agora);
  const lista = listarPeriodos(est.livre);
  const pa = periodoAtual(agora);
  let atual = "";
  if (pa) {
    const r = resumoPeriodo({ livre: est.livre, periodo: pa, agora });
    atual = `<section class="bloco cartao periodo-atual">
      <div class="bloco-topo"><h2>Período atual</h2><span class="pill" data-tom="bom">agora</span></div>
      <ul class="contas">
        <li><span class="conta-nome">Datas</span><span class="conta-valor">${datasPeriodo(pa)} · ${plural(r.nDias, "dia", "dias")}</span></li>
        <li><span class="conta-nome">Valor</span><span class="conta-valor">${dinheiro(pa.valor)}</span></li>
        <li><span class="conta-nome">Restam</span><span class="conta-valor">${dinheiro(r.restante)} para ${plural(r.diasRestantes, "dia", "dias")}</span></li>
      </ul>
      <div class="resultado">
        <span>Por dia</span>
        <strong>${dinheiro(r.porDiaPlanejado)}</strong>
        <small>${dinheiro(pa.valor)} ÷ ${plural(r.nDias, "dia", "dias")}</small>
      </div>
      <button type="button" class="botao contorno" data-acao="editar-periodo" data-periodo="${esc(pa.id)}">Editar valor ou datas</button>
      <p class="linha-ajuste">Já gastou algo que não está no Livre? <button type="button" class="link" data-acao="ajustar">Ajustar</button></p>
    </section>`;
  }
  const outros = lista.filter((p) => !pa || p.id !== pa.id);
  const linhas = outros.length ? `<section class="bloco">
      <div class="bloco-topo"><h2>${pa ? "Outros períodos" : "Seus períodos"}</h2></div>
      <div class="lista">${[...outros].reverse().map((p) => `<button type="button" class="gasto" data-acao="editar-periodo" data-periodo="${esc(p.id)}">
        <span class="ic ic-periodo">${p.inicio > hoje ? I.calendario : I.feito}</span>
        <span class="gasto-txt"><strong>${datasPeriodo(p)}</strong><small>${plural(diasEntre(p.inicio, p.fim), "dia", "dias")} · ${p.inicio > hoje ? "ainda vai começar" : "encerrado"}</small></span>
        <span class="gasto-valor">${dinheiro(p.valor)}</span>
      </button>`).join("")}</div>
    </section>` : "";
  const vazio = !lista.length ? `<section class="hero">
      <p class="hero-rot">Dinheiro livre</p>
      <p class="hero-titulo">Crie seu primeiro período</p>
      <p class="hero-sub">Digite um valor e escolha no calendário de quando até quando vai ficar com ele. O Livre divide pelos dias.</p>
    </section>` : "";

  // Ritmo, só para consulta.
  const rt = ritmoDeHoje(agora);
  const listaContas = (itens) => `<ul class="contas">${itens.map(linhaConta).join("")}</ul>`;
  const referencia = rt.temMes && rt.renda > 0
    ? `<section class="bloco cartao ritmo-ref">
        <div class="bloco-topo"><h2>No Ritmo</h2><span class="so-leitura">só para consultar</span></div>
        <p class="nota">${rotuloMesTitulo(rt.chave)}${rt.ciclo ? ` · ${ddmm(rt.inicio)} a ${ddmm(rt.fim)}` : ""}</p>
        <ul class="contas">
          ${rt.renda2 ? `<li><span class="conta-nome">1ª entrada</span><span class="conta-valor">${dinheiro(rt.renda1)}</span></li>
          <li><span class="conta-nome">2ª entrada</span><span class="conta-valor">${dinheiro(rt.renda2)}</span></li>`
            : `<li><span class="conta-nome">Renda</span><span class="conta-valor">${dinheiro(rt.renda)}</span></li>`}
          <li><span class="conta-nome">Contas fixas <span class="pill">${plural(rt.contas.length, "conta", "contas")}</span></span><span class="conta-valor">− ${dinheiro(rt.totalContas)}</span></li>
          ${rt.totalVariaveis ? `<li><span class="conta-nome">Gastos variáveis</span><span class="conta-valor">− ${dinheiro(rt.totalVariaveis)}</span></li>` : ""}
          ${rt.totalParcelas ? `<li><span class="conta-nome">Parcelas de dívidas</span><span class="conta-valor">− ${dinheiro(rt.totalParcelas)}</span></li>` : ""}
          <li class="renda"><span class="conta-nome">Sobra pelo Ritmo</span><span class="conta-valor">${dinheiro(rt.sobra)}</span></li>
        </ul>
        <details class="detalhes">
          <summary>Ver as contas</summary>
          <h3 class="sub">Contas fixas</h3>
          ${listaContas(rt.contas)}
          ${rt.variaveis.length ? `<h3 class="sub">Gastos variáveis</h3>${listaContas(rt.variaveis.map((c) => ({ ...c, semSituacao: true })))}` : ""}
          ${rt.parcelas.length ? `<h3 class="sub">Parcelas de dívidas</h3>${listaContas(rt.parcelas)}` : ""}
        </details>
      </section>`
    : `<section class="bloco cartao ritmo-ref">
        <div class="bloco-topo"><h2>No Ritmo</h2><span class="so-leitura">só para consultar</span></div>
        <p class="nota">O Ritmo ainda não tem renda lançada em ${rotuloMes(rt.chave)}.</p>
      </section>`;

  const s = est.sinc;
  const hora = s.ultimaSinc ? new Date(s.ultimaSinc).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
  const sincronia = `<div class="sinc-detalhe">
      <p><b>${estadoSinc().texto.replace(" · toque", "")}</b>${hora ? ` · última vez às ${hora}` : ""}</p>
      ${s.erroGravar || s.erroLeitura ? `<p class="erro">${esc(s.erroGravar || s.erroLeitura)}</p>` : ""}
      ${s.cacheNoAparelho ? "" : '<p class="aviso">Este celular não deixou o Livre guardar dados no aparelho. Sem internet, o que você lançar se perde ao fechar o app.</p>'}
      <p class="nota">Sem internet, os lançamentos ficam guardados no celular e sobem sozinhos quando a conexão volta, com o app aberto.</p>
      <button type="button" class="botao contorno" data-acao="sincronizar">Sincronizar agora</button>
      <button type="button" class="botao contorno" data-acao="procurar-backups">Procurar lançamentos nos backups do Ritmo</button>
    </div>`;
  const conta = nuvem.modoDemo
    ? `${sincronia}<button type="button" class="botao contorno" data-acao="restaurar">Restaurar dados de exemplo</button>`
    : `${sincronia}<p class="conta-email">Conectado como <b>${esc(est.usuario?.email)}</b></p>
       <button type="button" class="botao contorno" data-acao="sair">Sair da conta</button>`;
  const l = lerLembretes();
  const lembretes = `<section class="bloco cartao">
      <div class="bloco-topo"><h2>Lembretes</h2></div>
      ${ehApp() ? "" : '<p class="nota">Os lembretes funcionam no app instalado no celular.</p>'}
      <label class="interruptor"><span><b>Lembrar de lançar</b><small>Só nos dias em que você ainda não lançou nada</small></span><input type="checkbox" role="switch" data-acao="lembrete" data-tipo="diario"${l.diario ? " checked" : ""}></label>
      ${l.diario ? `<label class="campo" for="lembrete-hora"><span>Horário</span><input id="lembrete-hora" class="campo-data" type="time" value="${esc(l.hora)}"></label>` : ""}
      <label class="interruptor"><span><b>Dia da recarga do VA e VR</b><small>No último dia útil do mês, às 9h</small></span><input type="checkbox" role="switch" data-acao="lembrete" data-tipo="recarga"${l.recarga ? " checked" : ""}></label>
    </section>`;
  let ultimoBackup = "";
  try { ultimoBackup = localStorage.getItem("livre-ultimo-backup") || ""; } catch {}
  const dadosCartao = `<section class="bloco cartao">
      <div class="bloco-topo"><h2>Seus dados</h2></div>
      <p class="nota">O backup diário do Ritmo não inclui o Livre. Exporte de vez em quando e guarde no Drive. ${ultimoBackup ? `Último backup: ${new Date(ultimoBackup).toLocaleDateString("pt-BR")}.` : "Você ainda não exportou nenhum."}</p>
      <button type="button" class="botao contorno" data-acao="exportar-json">Exportar backup</button>
      <button type="button" class="botao contorno" data-acao="exportar-csv">Exportar planilha (CSV)</button>
      <button type="button" class="botao contorno" data-acao="importar">Importar backup</button>
      <input type="file" id="importar-arquivo" accept="application/json,.json,text/plain" hidden>
    </section>`;
  return `${vazio}
    ${atual}
    <button type="button" class="botao primario largo" data-acao="novo-periodo">+ Novo período</button>
    ${linhas}
    ${referencia}
    ${lembretes}
    ${dadosCartao}
    <section class="bloco conta">${conta}</section>`;
}

// ---------------- Entrar ----------------

function renderEntrar() {
  raiz.innerHTML = `<main class="entrar">
    <span class="marca-sinal grande">L</span>
    <h1>Livre</h1>
    <p>Entre com a mesma conta do Ritmo. As contas do mês vêm de lá; aqui você acompanha o dinheiro que sobra, dia a dia.</p>
    <form id="form-entrar" novalidate>
      <label for="email">E-mail</label>
      <input id="email" type="email" autocomplete="email" required>
      <label for="senha">Senha</label>
      <input id="senha" type="password" autocomplete="current-password" required>
      <p class="erro" role="alert">${esc(est.erroEntrar)}</p>
      <button class="botao primario" type="submit"${est.entrando ? " disabled" : ""}>${est.entrando ? "Entrando…" : "Entrar"}</button>
    </form>
  </main>`;
  document.getElementById("form-entrar").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("email").value.trim();
    const senha = document.getElementById("senha").value;
    if (!email || !senha) { est.erroEntrar = "Preencha e-mail e senha."; return renderEntrar(); }
    est.entrando = true; est.erroEntrar = ""; renderEntrar();
    try { await nuvem.entrar(email, senha); }
    catch (err) { est.erroEntrar = err.message; }
    est.entrando = false;
    if (est.usuario === null) { renderEntrar(); document.getElementById("email").value = email; }
  });
}

// ---------------- Ajustar o que sobrou ----------------
// Para quando o período começou antes de você registrar tudo no Livre: você
// diz quanto tem de verdade e a diferença vira um gasto "antes do Livre".
function abrirAjuste() {
  const agora = new Date();
  const p = periodoAtual(agora) || periodoVisto(agora);
  if (!p) return abrirFormPeriodo(null);
  const r = resumoPeriodo({ livre: est.livre, periodo: p, agora });
  const hoje = isoDia(agora);
  const dia = hoje >= p.inicio && hoje <= p.fim ? hoje : p.inicio;
  folha = { tipo: "ajuste", digitos: String(Math.max(0, Math.round(r.restante * 100))), restante: r.restante, dia };
  const teclas = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "apagar"];
  document.getElementById("folha-raiz").innerHTML = `<div class="folha-fundo" data-acao="fechar"></div>
    <section class="folha" role="dialog" aria-modal="true" aria-labelledby="folha-titulo">
      <div class="folha-topo">
        <button type="button" class="link" data-acao="fechar">Cancelar</button>
        <strong id="folha-titulo">Quanto sobrou de verdade?</strong>
        <span></span>
      </div>
      <p class="ajuste-txt">Pelas contas, o período de ${datasPeriodo(p)} ainda tem <b>${dinheiro(r.restante)}</b> livres. Digite quanto você tem de fato; a diferença entra como gasto feito antes do Livre.</p>
      <p class="valor-grande" id="valor-grande" aria-live="polite"></p>
      <p class="saldo-vale" id="ajuste-dif"></p>
      <div class="teclado">
        ${teclas.map((t) => `<button type="button" class="tecla" data-acao="tecla" data-tecla="${t}" aria-label="${t === "apagar" ? "Apagar" : t}">${t === "apagar" ? "⌫" : t}</button>`).join("")}
      </div>
      <div class="folha-acoes"><button type="button" class="botao primario" data-acao="salvar" id="botao-salvar"></button></div>
    </section>`;
  document.body.classList.add("com-folha");
  atualizarFolha();
}
function atualizarAjuste() {
  const real = valorDosDigitos(folha.digitos);
  const dif = Math.round((folha.restante - real) * 100) / 100;
  const grande = document.getElementById("valor-grande");
  grande.innerHTML = `<span class="moeda">R$</span>${esc(dinheiro(real).replace(/^R\$\s/, ""))}`;
  grande.classList.remove("zerado");
  document.getElementById("ajuste-dif").textContent = dif > 0
    ? `Vai registrar ${dinheiro(dif)} como gasto antes do Livre`
    : dif < 0 ? "Esse valor é maior do que o previsto: para aumentar, edite o valor do período" : "Já está certo, nada a ajustar";
  const salvar = document.getElementById("botao-salvar");
  salvar.disabled = !(dif > 0);
  salvar.textContent = dif > 0 ? `Ajustar para ${dinheiro(real)}` : "Nada a ajustar";
}
function salvarAjuste() {
  const dif = Math.round((folha.restante - valorDosDigitos(folha.digitos)) * 100) / 100;
  if (!(dif > 0)) return;
  nuvem.salvarGasto({
    id: novoId(), valor: dif, categoria: "outros", nota: "Gastos antes do Livre (ajuste)",
    dia: folha.dia, pagoCom: "livre", ajuste: true, criadoEm: new Date().toISOString()
  });
  fecharFolha();
  avisar(`Ajustado: ${dinheiro(dif)} registrados como gastos antes do Livre`);
  render();
}

// ---------------- Período: valor e datas ----------------
// Formulário com o calendário do próprio celular para escolher as datas.
function abrirFormPeriodo(periodo) {
  const agora = new Date();
  const hoje = isoDia(agora);
  const ultimo = listarPeriodos(est.livre).slice(-1)[0];
  // Novo período: começa hoje (ou no dia seguinte ao último período) e vai até o fim do mês.
  const diaSeguinte = (iso) => { const [a, m, d] = iso.split("-").map(Number); return isoDia(new Date(a, m - 1, d + 1)); };
  const inicio = periodo ? periodo.inicio : ultimo && ultimo.fim >= hoje ? diaSeguinte(ultimo.fim) : hoje;
  const [ia, im] = inicio.split("-").map(Number);
  const fim = periodo ? periodo.fim : isoDia(new Date(ia, im, 0));
  const rt = ritmoDeHoje(agora);
  folha = { tipo: "periodo", id: periodo ? periodo.id : null, confirmarApagar: false, erro: "" };
  document.getElementById("folha-raiz").innerHTML = `<div class="folha-fundo" data-acao="fechar"></div>
    <section class="folha" role="dialog" aria-modal="true" aria-labelledby="folha-titulo">
      <div class="folha-topo">
        <button type="button" class="link" data-acao="fechar">Cancelar</button>
        <strong id="folha-titulo">${periodo ? "Editar período" : "Novo período"}</strong>
        <span></span>
      </div>
      <label class="campo" for="per-valor"><span>Valor para gastar</span>
        <span class="campo-dinheiro"><i>R$</i><input id="per-valor" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(semValorR$(periodo?.valor))}"></span>
      </label>
      ${rt.sobra > 0 ? `<p class="nota">Para comparar: pelo Ritmo, sobram ${dinheiro(rt.sobra)} em ${nomeMes(rt.chave)}.</p>` : ""}
      <div class="datas-periodo">
        <label class="campo" for="per-inicio"><span>De</span><input id="per-inicio" class="campo-data" type="date" value="${inicio}"></label>
        <label class="campo" for="per-fim"><span>Até</span><input id="per-fim" class="campo-data" type="date" value="${fim}"></label>
      </div>
      <div class="resultado">
        <span>Por dia</span>
        <strong id="per-por-dia">—</strong>
        <small id="per-dias"></small>
      </div>
      <p class="erro" id="per-erro" role="alert"></p>
      <div class="folha-acoes">
        ${periodo ? '<button type="button" class="botao perigo" data-acao="apagar" id="botao-apagar">Excluir</button>' : ""}
        <button type="button" class="botao primario" data-acao="salvar" id="botao-salvar">Salvar período</button>
      </div>
    </section>`;
  document.body.classList.add("com-folha");
  ["per-valor", "per-inicio", "per-fim"].forEach((id) => document.getElementById(id).addEventListener("input", atualizarFormPeriodo));
  atualizarFormPeriodo();
}
function lerFormPeriodo() {
  return {
    valor: lerDinheiro(document.getElementById("per-valor").value),
    inicio: document.getElementById("per-inicio").value,
    fim: document.getElementById("per-fim").value
  };
}
function atualizarFormPeriodo() {
  const f = lerFormPeriodo();
  const datasOk = /^\d{4}-\d{2}-\d{2}$/.test(f.inicio) && /^\d{4}-\d{2}-\d{2}$/.test(f.fim) && f.inicio <= f.fim;
  const n = datasOk ? diasEntre(f.inicio, f.fim) : 0;
  document.getElementById("per-por-dia").textContent = n && f.valor ? dinheiro(Math.floor((f.valor * 100) / n) / 100) : "—";
  document.getElementById("per-dias").textContent = !datasOk ? "Escolha as datas: o fim não pode vir antes do início"
    : f.valor ? `${dinheiro(f.valor)} ÷ ${plural(n, "dia", "dias")}` : plural(n, "dia", "dias");
  document.getElementById("per-erro").textContent = folha.erro || "";
  const apagar = document.getElementById("botao-apagar");
  if (apagar) apagar.textContent = folha.confirmarApagar ? "Toque de novo para excluir" : "Excluir";
}
function salvarFormPeriodo() {
  const f = lerFormPeriodo();
  const erro = !f.valor ? "Digite o valor."
    : !(f.inicio && f.fim) || f.inicio > f.fim ? "Confira as datas: o fim não pode vir antes do início."
    : (() => {
        const outro = periodoSobreposto(est.livre, f.inicio, f.fim, folha.id || "");
        return outro ? `Essas datas encostam no período de ${datasPeriodo(outro)}. Ajuste as datas de um deles.` : "";
      })();
  if (erro) { folha.erro = erro; atualizarFormPeriodo(); return; }
  const anterior = folha.id ? est.livre.periodos[folha.id] : null;
  nuvem.salvarPeriodo({ id: folha.id || novoId(), valor: f.valor, inicio: f.inicio, fim: f.fim, criadoEm: anterior?.criadoEm || new Date().toISOString() });
  fecharFolha();
  avisar(`Período salvo: ${dinheiro(f.valor)} de ${ddmm(f.inicio)} a ${ddmm(f.fim)}`);
  render();
}

// ---------------- Folha de lançar gasto ou crédito de vale ----------------

// Categorias na ordem das mais usadas nos últimos 90 dias (empate: ordem padrão).
function categoriasPorUso(agora = new Date()) {
  const desde = isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 90));
  const uso = {};
  Object.values(est.livre.gastos).forEach((g) => { if (g.dia >= desde && !g.ajuste) uso[g.categoria] = (uso[g.categoria] || 0) + 1; });
  return CATEGORIAS.map((c, i) => ({ c, i, n: uso[c.id] || 0 })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => x.c);
}

// tipo "gasto": valor, categoria, pagar com (dinheiro/VA/VR), descrição, dia.
// tipo "credito": valor que entrou no VA ou no VR, descrição, dia.
function abrirFolha(tipo, item, opcoes = {}) {
  const hoje = isoDia(new Date());
  const base = { tipo, id: null, digitos: "", categoria: "", nota: "", dia: hoje, criadoEm: "", pagoCom: "livre", vale: "va", formaEscolhida: false, confirmarApagar: false };
  folha = item
    ? { ...base, id: item.id, digitos: String(Math.round(item.valor * 100)), categoria: item.categoria || "", nota: item.nota, dia: item.dia, criadoEm: item.criadoEm, pagoCom: item.pagoCom || "livre", vale: item.vale || "va", formaEscolhida: true }
    : { ...base, ...opcoes };
  const credito = tipo === "credito";
  const caixa = document.getElementById("folha-raiz");
  const teclas = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "apagar"];
  const titulo = credito ? (folha.id ? "Editar crédito" : "Crédito no vale") : folha.id ? "Editar gasto" : "Novo gasto";
  const formas = credito
    ? `<div class="segmento" role="radiogroup" aria-label="Qual vale">
        ${VALES.map((v) => `<button type="button" role="radio" data-acao="vale-credito" data-vale="${v.id}">${v.sigla} · ${v.nome}</button>`).join("")}
      </div>`
    : `<div class="segmento" role="radiogroup" aria-label="Pagar com">
        <button type="button" role="radio" data-acao="forma" data-forma="livre">Dinheiro</button>
        ${VALES.map((v) => `<button type="button" role="radio" data-acao="forma" data-forma="${v.id}">${v.sigla}</button>`).join("")}
      </div>`;
  caixa.innerHTML = `<div class="folha-fundo" data-acao="fechar"></div>
    <section class="folha" role="dialog" aria-modal="true" aria-labelledby="folha-titulo">
      <div class="folha-topo">
        <button type="button" class="link" data-acao="fechar">Cancelar</button>
        <strong id="folha-titulo">${titulo}</strong>
        <span></span>
      </div>
      <p class="valor-grande" id="valor-grande" aria-live="polite"></p>
      ${credito ? "" : `<div class="cats-folha" role="radiogroup" aria-label="Categoria">
        ${categoriasPorUso().map((c) => `<button type="button" class="cat" role="radio" data-acao="cat" data-cat="${c.id}"><span class="ic">${c.icone}</span><small>${c.nome}</small></button>`).join("")}
      </div>`}
      ${formas}
      <div class="linha-dia-nota">
        <div class="segmento dias-folha" role="group" aria-label="Dia">
          <button type="button" data-acao="dia" data-dia="hoje">Hoje</button>
          <button type="button" data-acao="dia" data-dia="ontem">Ontem</button>
          <label class="chip-data" for="dia-outro" aria-label="Escolher outro dia"><span id="dia-outro-rot">Outro</span><input type="date" id="dia-outro" value="${folha.dia}"></label>
        </div>
        <input id="nota" class="nota-campo" maxlength="120" placeholder="Descrição" aria-label="Descrição" autocomplete="off" value="${esc(folha.nota)}">
      </div>
      <p class="saldo-vale" id="saldo-vale"></p>
      <div class="teclado">
        ${teclas.map((t) => `<button type="button" class="tecla" data-acao="tecla" data-tecla="${t}" aria-label="${t === "apagar" ? "Apagar" : t}">${t === "apagar" ? "⌫" : t}</button>`).join("")}
      </div>
      <div class="folha-acoes">
        ${folha.id ? '<button type="button" class="botao perigo" data-acao="apagar" id="botao-apagar">Excluir</button>' : ""}
        <button type="button" class="botao primario" data-acao="salvar" id="botao-salvar"></button>
      </div>
    </section>`;
  document.body.classList.add("com-folha");
  document.getElementById("nota").addEventListener("input", (e) => { folha.nota = e.target.value; });
  // Editando: a categoria escolhida aparece na fila, mesmo se estiver lá no fim.
  document.querySelector(".cat[data-cat='" + folha.categoria + "']")?.scrollIntoView({ inline: "center", block: "nearest" });
  document.getElementById("dia-outro").addEventListener("change", (e) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) { folha.dia = e.target.value; atualizarFolha(); }
  });
  atualizarFolha();
}

// Ao escolher a categoria, sugere o vale certo (mercado → VA; restaurante,
// café, delivery → VR), mas só se aquele vale está em uso e você ainda não
// escolheu "pagar com" nesta folha.
function sugerirForma() {
  if (folha.tipo !== "gasto" || folha.formaEscolhida) return;
  const v = VALES.find((x) => x.categorias.includes(folha.categoria));
  const emUso = v && resumoVale({ livre: est.livre, vale: v.id, chave: folha.dia.slice(0, 7) }).saldo > 0;
  folha.pagoCom = emUso ? v.id : "livre";
}

function atualizarFolha() {
  if (!folha) return;
  if (folha.tipo === "resgate") return atualizarResgate();
  if (folha.tipo === "ajuste") return atualizarAjuste();
  if (folha.tipo === "periodo") return atualizarFormPeriodo();
  const valor = valorDosDigitos(folha.digitos);
  const grande = document.getElementById("valor-grande");
  grande.innerHTML = `<span class="moeda">R$</span>${esc(dinheiro(valor).replace(/^R\$\s/, ""))}`;
  grande.classList.toggle("zerado", !valor);
  grande.classList.toggle("credito", folha.tipo === "credito");
  document.querySelectorAll(".cat").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.cat === folha.categoria)));
  document.querySelectorAll("[data-acao='forma']").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.forma === folha.pagoCom)));
  document.querySelectorAll("[data-acao='vale-credito']").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.vale === folha.vale)));
  const agora = new Date();
  const hoje = isoDia(agora);
  const ontem = isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1));
  const qual = folha.dia === hoje ? "hoje" : folha.dia === ontem ? "ontem" : "outro";
  document.querySelectorAll(".dias-folha [data-dia]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.dia === qual)));
  document.querySelector(".chip-data").classList.toggle("ativo", qual === "outro");
  document.getElementById("dia-outro-rot").textContent = qual === "outro" ? ddmm(folha.dia) : "Outro";

  // Saldo do vale escolhido, já contando este lançamento.
  const qualVale = folha.tipo === "credito" ? folha.vale : folha.pagoCom;
  const saldoEl = document.getElementById("saldo-vale");
  if (vale(qualVale)) {
    const rv = resumoVale({ livre: est.livre, vale: qualVale, chave: folha.dia.slice(0, 7), agora });
    const original = folha.id ? (folha.tipo === "credito" ? est.livre.creditos[folha.id] : est.livre.gastos[folha.id]) : null;
    const jaContado = original && (original.vale || original.pagoCom) === qualVale ? original.valor : 0;
    const sinal = folha.tipo === "credito" ? 1 : -1;
    const depois = rv.saldo + sinal * (valor - jaContado);
    saldoEl.hidden = false;
    saldoEl.classList.toggle("neg", depois < 0);
    saldoEl.textContent = `Saldo do ${vale(qualVale).sigla} depois deste lançamento: ${dinheiro(depois)}`;
  } else {
    saldoEl.hidden = true;
  }

  const salvar = document.getElementById("botao-salvar");
  salvar.disabled = !valor;
  salvar.textContent = !valor ? "Digite o valor" : `Salvar ${dinheiro(valor)}`;
  const apagar = document.getElementById("botao-apagar");
  if (apagar) apagar.textContent = folha.confirmarApagar ? "Toque de novo para excluir" : "Excluir";
}

function fecharFolha() {
  folha = null;
  document.getElementById("folha-raiz").innerHTML = "";
  document.body.classList.remove("com-folha");
}

function salvarFolha() {
  if (folha.tipo === "resgate") return confirmarResgate();
  if (folha.tipo === "ajuste") return salvarAjuste();
  if (folha.tipo === "periodo") return salvarFormPeriodo();
  const valor = valorDosDigitos(folha.digitos);
  if (!valor) return;
  const comum = {
    id: folha.id || novoId(),
    valor,
    nota: folha.nota.trim().slice(0, 120),
    dia: folha.dia,
    criadoEm: folha.criadoEm || new Date().toISOString()
  };
  const eraEdicao = Boolean(folha.id);
  let aviso;
  if (folha.tipo === "credito") {
    nuvem.salvarCredito({ ...comum, vale: folha.vale });
    aviso = `${eraEdicao ? "Atualizado" : "Crédito registrado"}: ${dinheiro(valor)} no ${vale(folha.vale).sigla}`;
  } else {
    const gasto = { ...comum, categoria: folha.categoria || "outros", pagoCom: folha.pagoCom };
    if (folha.id && est.livre.gastos[folha.id]?.ajuste) gasto.ajuste = true;
    nuvem.salvarGasto(gasto);
    const onde = vale(gasto.pagoCom) ? ` (${vale(gasto.pagoCom).sigla})` : "";
    aviso = `${eraEdicao ? "Atualizado" : "Registrado"}: ${dinheiro(valor)} em ${categoria(gasto.categoria).nome}${onde}`;
  }
  // Lançou em outro mês: Gastos e VA e VR vão para lá, para o lançamento aparecer.
  fecharFolha();
  if ((est.aba === "gastos" || est.aba === "vales") && comum.dia.slice(0, 7) !== est.mes) est.mes = comum.dia.slice(0, 7);
  avisar(aviso);
  render();
}

let avisoTimer = null;
let desfazerAcao = null;
// Aviso que some sozinho. Com `desfazer`, ganha o botão "Desfazer" por 6 s.
function avisar(texto, duracao = 2200, desfazer = null) {
  if (!texto) return;
  let el = document.getElementById("aviso");
  if (!el) { el = document.createElement("div"); el.id = "aviso"; el.className = "aviso-flutuante"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  desfazerAcao = desfazer;
  el.classList.toggle("com-acao", Boolean(desfazer));
  el.innerHTML = `<span>${esc(texto)}</span>${desfazer ? '<button type="button" class="aviso-acao" data-acao="desfazer">Desfazer</button>' : ""}`;
  el.classList.add("visivel");
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => { el.classList.remove("visivel"); desfazerAcao = null; }, desfazer ? Math.max(duracao, 6000) : duracao);
}

// ---------------- Toques ----------------

document.addEventListener("click", (e) => {
  const alvo = e.target.closest("[data-acao]");
  if (!alvo) return;
  const acao = alvo.dataset.acao;
  if (acao === "aba") {
    est.aba = alvo.dataset.aba;
    if (alvo.dataset.vale) est.valeAberto = alvo.dataset.vale;
    render();
    window.scrollTo({ top: 0 });
  }
  else if (acao === "ajustar") abrirAjuste();
  else if (acao === "desfazer") {
    const f = desfazerAcao;
    desfazerAcao = null;
    document.getElementById("aviso")?.classList.remove("visivel");
    if (f) { f(); avisar("Desfeito"); render(); }
  }
  else if (acao === "atalho") {
    const a = est.atalhos[Number(alvo.dataset.i)];
    if (!a) return;
    const agora = new Date();
    const gasto = { id: novoId(), valor: a.valor, categoria: a.categoria, nota: a.nota, dia: isoDia(agora), pagoCom: a.pagoCom, criadoEm: agora.toISOString() };
    nuvem.salvarGasto(gasto);
    const v = vale(a.pagoCom);
    avisar(`Lançado hoje: ${a.nota || categoria(a.categoria).nome} ${dinheiro(a.valor)}${v ? ` (${v.sigla})` : ""}`, 6000, () => nuvem.apagarGasto(gasto.id));
    render();
  }
  else if (acao === "filtros") { est.filtrosAbertos = !est.filtrosAbertos; render(); }
  else if (acao === "limpar-busca") { est.busca = { texto: "", min: null, max: null, de: "", ate: "" }; est.filtrosAbertos = false; render(); }
  else if (acao === "exportar-json" || acao === "exportar-csv") exportar(acao === "exportar-json" ? "json" : "csv");
  else if (acao === "importar") document.getElementById("importar-arquivo")?.click();
  else if (acao === "lembrete") alternarLembrete(alvo);
  else if (acao === "sincronizar") sincronizarAgora();
  else if (acao === "abrir-resgate") abrirResgate();
  else if (acao === "procurar-backups") procurarResgate(true);
  else if (acao === "resgate-marcar") {
    if (!est.resgate) return;
    if (alvo.checked) est.resgate.marcados.add(alvo.dataset.chave); else est.resgate.marcados.delete(alvo.dataset.chave);
    atualizarResgate();
  }
  else if (acao === "resgate-ok") confirmarResgate();
  else if (acao === "resgate-ignorar" && est.resgate?.origem === "backup") { est.resgate = null; fecharFolha(); }
  else if (acao === "resgate-ignorar") {
    nuvem.marcarResgate({ ignorado: true, encontrados: est.resgate?.total || 0 });
    est.resgate = null;
    fecharFolha();
    avisar("Ok, nada foi recuperado. Dá para procurar de novo na aba Períodos.", 4000);
    render();
  }
  else if (acao === "novo-periodo") abrirFormPeriodo(null);
  else if (acao === "editar-periodo") { const p = est.livre.periodos[alvo.dataset.periodo]; if (p) abrirFormPeriodo(p); }
  else if (acao === "novo") abrirFolha("gasto", null, est.aba === "vales" ? { pagoCom: est.valeAberto || "va", formaEscolhida: true } : {});
  else if (acao === "editar") { const g = est.livre.gastos[alvo.dataset.id]; if (g) abrirFolha("gasto", g); }
  else if (acao === "editar-credito") { const c = est.livre.creditos[alvo.dataset.id]; if (c) abrirFolha("credito", c); }
  else if (acao === "novo-credito") {
    const rv = resumoVale({ livre: est.livre, vale: alvo.dataset.vale, chave: est.mes });
    const sugestao = rv.ultimoCredito ? String(Math.round(rv.ultimoCredito * 100)) : "";
    const primeiro = !rv.usado;
    const hoje = isoDia(new Date());
    const dia = rv.recargaPendente && rv.recargaDoMes <= hoje ? rv.recargaDoMes : hoje;
    abrirFolha("credito", null, { vale: alvo.dataset.vale, digitos: sugestao, dia, nota: primeiro ? "Saldo que já estava no cartão" : `Recarga de ${ddmm(dia)}` });
  }
  else if (acao === "vale-aberto") { est.valeAberto = alvo.dataset.vale; render(); }
  else if (acao === "forma") { folha.pagoCom = alvo.dataset.forma; folha.formaEscolhida = true; atualizarFolha(); }
  else if (acao === "vale-credito") { folha.vale = alvo.dataset.vale; atualizarFolha(); }
  else if (acao === "mes") { est.mes = mesVizinho(est.mes, Number(alvo.dataset.passo)); render(); }
  else if (acao === "periodo") { if (alvo.dataset.id) { est.periodoSel = alvo.dataset.id; render(); } }
  else if (acao === "filtro") { est.filtro = alvo.dataset.cat; render(); }
  else if (acao === "fechar") fecharFolha();
  else if (acao === "tecla") { folha.digitos = aplicarTecla(folha.digitos, alvo.dataset.tecla); folha.confirmarApagar = false; atualizarFolha(); }
  else if (acao === "cat") { folha.categoria = alvo.dataset.cat; sugerirForma(); atualizarFolha(); }
  else if (acao === "dia") {
    const agora = new Date();
    folha.dia = alvo.dataset.dia === "ontem" ? isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1)) : isoDia(agora);
    atualizarFolha();
  }
  else if (acao === "salvar") salvarFolha();
  else if (acao === "apagar") {
    if (folha.tipo !== "periodo" && !folha.confirmarApagar) { folha.confirmarApagar = true; atualizarFolha(); return; }
    if (folha.tipo === "periodo") {
      if (!folha.confirmarApagar) { folha.confirmarApagar = true; atualizarFormPeriodo(); return; }
      const copia = est.livre.periodos[folha.id];
      nuvem.apagarPeriodo(folha.id);
      fecharFolha();
      avisar("Período excluído", 6000, copia ? () => nuvem.salvarPeriodo(copia) : null);
      render();
      return;
    }
    const credito = folha.tipo === "credito";
    const copia = credito ? est.livre.creditos[folha.id] : est.livre.gastos[folha.id];
    if (credito) nuvem.apagarCredito(folha.id); else nuvem.apagarGasto(folha.id);
    fecharFolha();
    avisar(credito ? "Crédito excluído" : "Gasto excluído", 6000, copia ? () => (credito ? nuvem.salvarCredito(copia) : nuvem.salvarGasto(copia)) : null);
    render();
  }
  else if (acao === "sair") nuvem.sair();
  else if (acao === "restaurar") { nuvem.restaurarExemplo?.(); avisar("Exemplo restaurado"); }
});

// Busca em Gastos: filtra a cada letra.
const CAMPOS_BUSCA = { "busca-texto": "texto", "busca-min": "min", "busca-max": "max", "busca-de": "de", "busca-ate": "ate" };
document.addEventListener("input", (e) => {
  const campo = CAMPOS_BUSCA[e.target.id];
  if (!campo) return;
  const v = e.target.value;
  est.busca[campo] = campo === "min" || campo === "max" ? (lerDinheiro(v) || null) : campo === "texto" ? v : (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  atualizarListaGastos();
});
document.addEventListener("change", (e) => {
  if (e.target.id === "lembrete-hora" && /^\d{2}:\d{2}$/.test(e.target.value)) {
    const prefs = { ...lerLembretes(), hora: e.target.value };
    salvarLembretes(prefs);
    agendarLembretes(est.livre, prefs).catch(() => {});
    avisar(`Lembrete às ${e.target.value}`);
  }
  if (e.target.id === "importar-arquivo" && e.target.files?.[0]) importar(e.target.files[0]).finally(() => { e.target.value = ""; });
});

// ---------------- Backup ----------------
async function exportar(tipo) {
  const dia = isoDia(new Date());
  try {
    const r = tipo === "json"
      ? await exportarArquivo(`livre-backup-${dia}.json`, backupJSON(est.livre), "application/json")
      : await exportarArquivo(`livre-gastos-${dia}.csv`, planilhaCSV(est.livre), "text/csv");
    if (r !== "cancelado" && tipo === "json") { try { localStorage.setItem("livre-ultimo-backup", new Date().toISOString()); } catch {} render(); }
    if (r === "baixado") avisar("Arquivo baixado");
  } catch (e) {
    console.error("Exportar:", e);
    avisar("Não consegui gerar o arquivo. Tente de novo.", 4000);
  }
}
async function importar(arquivo) {
  try {
    const b = lerBackup(await arquivo.text());
    const r = itensParaResgatar(est.livre, [{ quando: b.exportadoEm, data: b.dados }]);
    if (!r.total) return avisar("Tudo o que está nesse backup já está no Livre.", 4000);
    est.resgate = {
      ...r, origem: "backup", exportadoEm: b.exportadoEm,
      marcados: new Set([...r.gastos.map((g) => chaveItem("gastos", g.id)), ...r.creditos.map((c) => chaveItem("creditos", c.id)), ...r.periodos.map((p) => chaveItem("periodos", p.id))])
    };
    abrirResgate();
  } catch (e) {
    avisar(e.message || "Não consegui ler esse arquivo.", 5000);
  }
}

// ---------------- Lembretes ----------------
async function alternarLembrete(caixa) {
  const prefs = lerLembretes();
  const ligar = caixa.checked;
  if (ligar && ehApp() && !(await pedirPermissaoAvisos())) {
    caixa.checked = false;
    return avisar("Sem permissão de notificações. Ative em Configurações > Apps > Livre > Notificações.", 6000);
  }
  prefs[caixa.dataset.tipo] = ligar;
  salvarLembretes(prefs);
  agendarLembretes(est.livre, prefs).catch((e) => console.warn("Lembretes:", e));
  if (!ehApp() && ligar) avisar("Guardado. Os avisos aparecem no app instalado.", 4000);
  else avisar(ligar ? "Lembrete ligado" : "Lembrete desligado");
  render();
}
// Tocar no aviso: o diário abre "Novo gasto"; o da recarga abre VA e VR.
aoTocarLembrete((tipo) => {
  if (!est.usuario) return;
  if (tipo === "recarga") { est.aba = "vales"; render(); }
  else if (tipo === "diario") { est.aba = "hoje"; render(); abrirFolha("gasto", null, {}); }
});

document.addEventListener("focusout", () => { if (renderAdiado) setTimeout(render, 0); });
document.addEventListener("keydown", (e) => {
  if (!folha) return;
  if (e.key === "Escape") return fecharFolha();
  if (e.target.matches("input")) { if (e.key === "Enter" && folha.tipo !== "resgate") salvarFolha(); return; }
  if (folha.tipo === "periodo" || folha.tipo === "resgate") return;
  if (/^\d$/.test(e.key)) { folha.digitos = aplicarTecla(folha.digitos, e.key); atualizarFolha(); }
  else if (e.key === "Backspace") { folha.digitos = aplicarTecla(folha.digitos, "apagar"); atualizarFolha(); }
  else if (e.key === "Enter") salvarFolha();
});

// Botão "voltar" do Android: fecha a folha, depois volta para Hoje, depois sai.
if (globalThis.Capacitor?.isNativePlatform?.()) {
  import("@capacitor/app").then(({ App }) => {
    App.addListener("backButton", () => {
      if (folha) fecharFolha();
      else if (est.aba !== "hoje") { est.aba = "hoje"; render(); }
      else App.exitApp();
    });
    // Ao voltar para o app num dia novo, o "hoje" muda.
    App.addListener("resume", () => { nuvem.aoVoltar?.(); render(); efeitosNativos(); });
  });
}
// Vira o dia com o app aberto.
setInterval(() => { if (!folha) render(); }, 60 * 1000);

render();
