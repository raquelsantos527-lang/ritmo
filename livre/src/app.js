import "./estilo.css";
import * as nuvem from "@nuvem";
import {
  CATEGORIAS, categoria, chaveMes, isoDia, mesVizinho, rotuloMes, rotuloMesTitulo, rotuloDia,
  dinheiro, dinheiroCurto, aplicarTecla, valorDosDigitos, normalizarLivre,
  VALES, vale, resumoVale, resumoPeriodo, periodoDe, periodoVizinho, rotuloPeriodo, rotuloDatas,
  gastosEntre
} from "./calculo.js";

const raiz = document.getElementById("app");
const est = {
  usuario: undefined, // undefined = carregando; null = fora da conta
  ritmo: null,
  livre: { gastos: {}, creditos: {}, meses: {}, config: { inicio: null } },
  aba: "hoje",
  mes: chaveMes(new Date()), // mês visto na aba VA e VR
  periodo: null, // período visto em Gastos, Resumo e Contas (null = o atual)
  filtro: "",
  valeAberto: "va",
  sinc: { offline: false, pendente: false },
  erroEntrar: "",
  entrando: false
};
let desligar = [];
let folha = null; // gasto ou crédito de vale sendo lançado ou editado
let renderAdiado = false;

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
// Dia em que o controle do dinheiro livre começou. Enquanto não houver um
// escolhido na aba Contas, vale 20/11/2026 (pedido da Raquel: até lá, só VA e VR).
const INICIO_PADRAO = "2026-11-20";
const inicioControle = () => (est.livre.config?.inicio ?? INICIO_PADRAO);
const doPeriodo = (r) => `de ${nomeMes(r.chave)}`;
// Mês escolhido em Gastos, Resumo e Contas (null = o atual). Com duas
// entradas no Ritmo, é o mês financeiro (do 5º dia útil à véspera do próximo).
function periodoVisto() {
  return est.periodo || periodoDe(est.ritmo, new Date());
}

// ---------------- Conta e dados ----------------

nuvem.aoMudarUsuario((u) => {
  desligar.forEach((f) => f && f());
  desligar = [];
  est.usuario = u;
  est.ritmo = null;
  est.livre = { gastos: {}, creditos: {}, meses: {}, config: { inicio: null } };
  if (u) {
    desligar.push(nuvem.ouvirRitmo((dados) => { est.ritmo = dados; render(); }));
    desligar.push(nuvem.ouvirLivre((dados) => { est.livre = normalizarLivre(dados); render(); }));
    desligar.push(nuvem.ouvirSinc((s) => { est.sinc = s; renderTopo(); }));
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
  mes: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M16 14.5h2"/><path d="M6 6l9-3 1.2 3"/></svg>'
};

function montarEstrutura() {
  raiz.innerHTML = `
    ${nuvem.modoDemo ? '<div class="faixa-demo">Demonstração · dados de exemplo, nada é salvo na sua conta</div>' : ""}
    <header class="topo" id="topo"></header>
    <main class="conteudo" id="conteudo"></main>
    <button type="button" class="botao-novo" data-acao="novo" aria-label="Registrar gasto"><span>+</span></button>
    <nav class="abas" aria-label="Seções">
      ${botaoAba("hoje", "Hoje")}
      ${botaoAba("gastos", "Gastos")}
      ${botaoAba("vales", "VA e VR")}
      ${botaoAba("resumo", "Resumo")}
      ${botaoAba("mes", "Contas")}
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
  // Não redesenha embaixo de quem está digitando (ex.: valor a guardar).
  const foco = document.activeElement;
  if (foco && foco.matches("input") && document.getElementById("conteudo").contains(foco)) {
    renderAdiado = true;
    return;
  }
  renderAdiado = false;
  const agora = new Date();
  const id = est.aba === "hoje" ? periodoDe(est.ritmo, agora) : periodoVisto();
  const r = resumoPeriodo({ ritmo: est.ritmo, livre: est.livre, id, agora, inicioControle: inicioControle() });
  document.getElementById("conteudo").innerHTML = TELAS[est.aba](r, agora);
  document.querySelectorAll(".aba").forEach((b) => b.setAttribute("aria-current", String(b.dataset.aba === est.aba)));
  renderTopo();
}

function renderTopo() {
  const topo = document.getElementById("topo");
  if (!topo) return;
  const s = est.sinc;
  const estado = s.offline ? (s.pendente ? "pendente" : "offline") : s.pendente ? "enviando" : "ok";
  const texto = { ok: "Sincronizado", enviando: "Enviando…", offline: "Sem internet", pendente: "Guardado no celular" }[estado];
  topo.innerHTML = `
    <div class="marca"><span class="marca-sinal">L</span><span class="marca-nome">Livre</span></div>
    <span class="sinc" data-estado="${estado}">${texto}</span>`;
}

// ---------------- Telas ----------------

const TELAS = { hoje: telaHoje, gastos: telaGastos, vales: telaVales, resumo: telaResumo, mes: telaMes };

function seletorMes() {
  return `<div class="seletor-mes">
    <button type="button" class="seta" data-acao="mes" data-passo="-1" aria-label="Mês anterior">‹</button>
    <strong>${rotuloMesTitulo(est.mes)}</strong>
    <button type="button" class="seta" data-acao="mes" data-passo="1" aria-label="Próximo mês">›</button>
  </div>`;
}
function seletorPeriodo(r) {
  const anterior = "Mês anterior";
  const proximo = "Próximo mês";
  return `<div class="seletor-mes">
    <button type="button" class="seta" data-acao="periodo" data-passo="-1" aria-label="${anterior}">‹</button>
    <span class="seletor-txt"><strong>${rotuloPeriodo(r.id)}</strong>${r.periodo.ciclo ? `<small>${rotuloDatas(r.periodo)}</small>` : ""}</span>
    <button type="button" class="seta" data-acao="periodo" data-passo="1" aria-label="${proximo}">›</button>
  </div>`;
}

function itemGasto(g, agora, comDia = false) {
  const c = categoria(g.categoria);
  const titulo = g.nota || c.nome;
  const detalhe = [g.nota ? c.nome : "", comDia ? rotuloDia(g.dia, agora) : ""].filter(Boolean).join(" · ");
  const v = vale(g.pagoCom);
  return `<button type="button" class="gasto" data-acao="editar" data-id="${esc(g.id)}">
    <span class="ic" data-cat="${c.id}">${c.icone}</span>
    <span class="gasto-txt"><strong>${esc(titulo)}</strong>${detalhe ? `<small>${esc(detalhe)}</small>` : ""}</span>
    <span class="gasto-valor">${v ? `<span class="selo" data-vale="${v.id}">${v.sigla}</span>` : ""}${dinheiro(g.valor)}</span>
  </button>`;
}

function chipRitmo(r) {
  if (r.orcamento <= 0) return "";
  const folga = Math.abs(r.desvio);
  if (r.desvio <= 0) return `<p class="chip-ritmo" data-tom="bom"><b>No ritmo</b> ${dinheiroCurto(folga)} abaixo do esperado até hoje</p>`;
  const tom = r.desvio <= r.orcamento * 0.08 ? "atencao" : "alerta";
  return `<p class="chip-ritmo" data-tom="${tom}"><b>${tom === "atencao" ? "Um pouco acima" : "Acima do ritmo"}</b> ${dinheiroCurto(folga)} além do esperado até hoje</p>`;
}

function telaHoje(r, agora) {
  let hero;
  let comeco = "";
  if (r.fase === "antes") {
    const ini = inicioControle();
    const [a, m, d] = ini.split("-").map(Number);
    const semana = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][new Date(a, m - 1, d).getDay()];
    hero = `<section class="hero">
      <p class="hero-rot">Dinheiro livre</p>
      <p class="hero-titulo">O controle começa ${semana}, ${ddmm(ini)}</p>
      <p class="hero-sub">Até lá, registre só os gastos com VA e VR. A partir de ${ddmm(ini)}, o Livre divide o que sobrar do mês pelos dias até a próxima renda.</p>
      <button type="button" class="botao claro" data-acao="aba" data-aba="vales">Ir para VA e VR</button>
    </section>`;
  } else if (r.origem === "nenhuma") {
    hero = `<section class="hero">
      <p class="hero-rot">Dinheiro livre ${doPeriodo(r)}</p>
      <p class="hero-titulo">Falta a renda deste mês</p>
      <p class="hero-sub">Lance a renda e as contas na aba Finanças do Ritmo, ou digite aqui quanto sobra depois das contas.</p>
      <button type="button" class="botao claro" data-acao="aba" data-aba="mes">Definir dinheiro livre</button>
    </section>`;
  } else if (r.orcamento <= 0) {
    // As contas do mês (no Ritmo) já passam da renda: não há o que dividir
    // pelos dias. Mostra a conta inteira para achar o que está errado.
    const d = r.doRitmo;
    const partes = r.origem === "ritmo"
      ? [`${d.renda2 ? "entradas" : "renda"} ${dinheiro(d.renda)}`,
        `− contas ${dinheiro(d.totalContas)}`, d.totalVariaveis ? `− variáveis ${dinheiro(d.totalVariaveis)}` : "",
        d.totalParcelas ? `− parcelas ${dinheiro(d.totalParcelas)}` : "", r.guardar ? `− guardar ${dinheiro(r.guardar)}` : ""]
      : [`sobra digitada ${dinheiro(r.manual)}`, r.guardar ? `− guardar ${dinheiro(r.guardar)}` : ""];
    hero = `<section class="hero">
      <p class="hero-rot">Dinheiro livre ${doPeriodo(r)}</p>
      <p class="hero-titulo">${r.orcamento < 0 ? `As contas passam da renda em ${dinheiro(-r.orcamento)}` : "As contas levam a renda inteira"}</p>
      <p class="hero-sub">${partes.filter(Boolean).join(" ")}</p>
      <p class="hero-sub">Confira no Ritmo se a renda está completa e se alguma parcela aparece duas vezes (nas contas fixas e nas dívidas).</p>
      <button type="button" class="botao claro" data-acao="aba" data-aba="mes">Ver as contas</button>
    </section>`;
  } else {
    const mesEstourado = r.restante < 0;
    const passouHoje = r.podeHoje < 0;
    const rot = mesEstourado ? `Passou do dinheiro livre ${doPeriodo(r)}` : passouHoje ? "Passou do limite de hoje" : "Ainda pode gastar hoje";
    const valor = mesEstourado ? -r.restante : Math.abs(r.podeHoje);
    const usado = r.limiteHoje > 0 ? Math.min(1, r.gastoHoje / r.limiteHoje) : 1;
    hero = `<section class="hero">
      <p class="hero-rot">${rot}</p>
      <p class="hero-valor${passouHoje || mesEstourado ? " neg" : ""}">${dinheiro(valor)}</p>
      <div class="medidor" role="img" aria-label="${Math.round(usado * 100)}% do limite de hoje usado"><span style="width:${(usado * 100).toFixed(1)}%"></span></div>
      <p class="hero-sub">${dinheiro(r.gastoHoje)} gastos de ${dinheiro(Math.max(0, r.limiteHoje))} para hoje</p>
      <dl class="hero-pares">
        <div><dt>Livre no mês</dt><dd>${dinheiroCurto(r.restante)}</dd><small>de ${dinheiroCurto(r.orcamento)}</small></div>
        <div><dt>Faltam</dt><dd>${plural(r.diasRestantes, "dia", "dias")}</dd><small>contando hoje, até ${ddmm(r.periodo.fim)}</small></div>
      </dl>
      <button type="button" class="hero-ajuste" data-acao="ajustar">Não bate com o que você tem? Ajustar</button>
    </section>`;
  }

  if (r.fase === "atual" && r.desde > r.periodo.inicio && r.diaHoje <= 3 && !r.ajustes && r.orcamento > 0) {
    comeco = `<button type="button" class="linha-contas destaque" data-acao="ajustar">
      <span><b>Você começou em ${ddmm(r.desde)}. Quanto tem livre hoje?</b><small>O que já saiu antes disso não está no Livre. Informe o valor real para o limite do dia ficar certo.</small></span>
      <span class="seta-dir">›</span>
    </button>`;
  }
  const hojeIso = isoDia(agora);
  const ontemIso = isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1));
  const todos = gastosEntre(est.livre, ontemIso, hojeIso);
  const deHoje = todos.filter((g) => g.dia === hojeIso);
  const valeHoje = deHoje.filter((g) => g.pagoCom !== "livre").reduce((n, g) => n + g.valor, 0);
  const lista = deHoje.length
    ? `<div class="lista">${deHoje.map((g) => itemGasto(g, agora)).join("")}</div>`
    : `<p class="vazio">Nenhum gasto hoje. Toque em <b>+</b> para registrar o primeiro.</p>`;
  const amanha = r.porDiaAmanha != null && r.orcamento > 0
    ? `<p class="nota">Se parar por aqui, amanhã o limite fica em <strong>${dinheiro(Math.max(0, r.porDiaAmanha))}</strong>.</p>` : "";
  const pendentes = [...r.doRitmo.contas, ...r.doRitmo.parcelas].filter((c) => !c.pago);
  const contas = r.origem === "ritmo"
    ? `<button type="button" class="linha-contas" data-acao="aba" data-aba="mes">
        <span><b>Contas do mês já descontadas</b><small>${pendentes.length ? `${plural(pendentes.length, "conta ainda a pagar", "contas ainda a pagar")} · ${dinheiro(r.doRitmo.aPagar)}` : "Todas pagas"}</small></span>
        <span class="seta-dir">›</span>
      </button>` : "";
  const ontem = todos.filter((g) => g.dia === ontemIso);
  const vales = VALES.map((v) => resumoVale({ livre: est.livre, vale: v.id, chave: chaveMes(agora), agora }));
  const cartoesVales = `<div class="vales-mini">${vales.map((rv) => {
    const v = vale(rv.id);
    return `<button type="button" class="vale-mini" data-vale="${v.id}" data-acao="aba" data-aba="vales">
      <span class="vale-sigla">${v.sigla}</span>
      <strong>${rv.usado ? dinheiro(rv.saldo) : "Configurar"}</strong>
      <small>${!rv.usado ? "toque para começar" : rv.id === "vr" && rv.porDiaUtil != null ? `${dinheiro(rv.porDiaUtil)} por dia útil` : "de saldo"}</small>
    </button>`;
  }).join("")}</div>`;

  return `${hero}
    ${comeco}
    ${r.origem !== "nenhuma" && r.fase === "atual" ? chipRitmo(r) : ""}
    ${cartoesVales}
    <section class="bloco">
      <div class="bloco-topo"><h2>Gastos de hoje</h2><span>${dinheiro(r.gastoHoje)}${valeHoje ? ` <em class="mais-vale">+ ${dinheiro(valeHoje)} em vale</em>` : ""}</span></div>
      ${lista}
      ${amanha}
    </section>
    ${ontem.length ? `<section class="bloco">
      <div class="bloco-topo"><h2>Ontem</h2><span>${dinheiro(ontem.reduce((n, g) => n + g.valor, 0))}</span></div>
      <div class="lista">${ontem.map((g) => itemGasto(g, agora)).join("")}</div>
    </section>` : ""}
    ${contas}`;
}

function telaGastos(r, agora) {
  const todos = gastosEntre(est.livre, r.periodo.inicio, r.periodo.fim);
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
  const grupos = [...dias.entries()].map(([dia, gs]) => {
    const soma = gs.reduce((n, g) => n + g.valor, 0);
    const emDinheiro = gs.filter((g) => g.pagoCom === "livre").reduce((n, g) => n + g.valor, 0);
    const acima = !est.filtro && r.porDiaPlanejado > 0 && emDinheiro > r.porDiaPlanejado;
    return `<section class="dia">
      <div class="dia-topo"><h3>${rotuloDia(dia, agora)}</h3><span${acima ? ' class="acima" title="Acima da média planejada por dia"' : ""}>${dinheiro(soma)}</span></div>
      <div class="lista">${gs.map((g) => itemGasto(g, agora)).join("")}</div>
    </section>`;
  }).join("");
  return `${seletorPeriodo(r)}
    ${chips}
    <p class="total-linha">${plural(lista.length, "gasto", "gastos")} · <strong>${dinheiro(total)}</strong></p>
    ${grupos || `<p class="vazio">Nenhum gasto em ${rotuloMes(r.chave)}.</p>`}`;
}

function graficoDias(r, agora) {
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
  return `<svg class="grafico" viewBox="0 0 ${larg} ${alt}" role="img" aria-label="Gasto por dia ${doPeriodo(r)}">
    <line class="eixo" x1="0" x2="${larg}" y1="${base}" y2="${base}"/>
    ${barras}${linha}${marcas}
  </svg>`;
}

function telaVales(r, agora) {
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
        <p class="vale-sub">Olhe no app do cartão quanto tem agora e registre aqui. Depois, a cada mês, registre o crédito que cair.</p>
        <button type="button" class="botao claro" data-acao="novo-credito" data-vale="${atual}">Registrar saldo do ${v.sigla}</button>
      </section>
      <p class="nota">Gastos pagos com ${v.sigla} saem do saldo do vale e não do seu dinheiro livre. Ao lançar um gasto, escolha <b>Pagar com ${v.sigla}</b>.</p>`;
  }
  const usado = rv.saldoInicio + rv.creditadoMes > 0 ? Math.min(1, rv.gastoMes / (rv.saldoInicio + rv.creditadoMes)) : 1;
  const extra = rv.fase === "passado" ? "Saldo no fim do mês"
    : atual === "vr" && rv.porDiaUtil != null ? `${dinheiro(rv.porDiaUtil)} por dia útil · ${plural(rv.uteisRestantes, "dia útil", "dias úteis")} até o fim do mês`
    : rv.porDiaUtil != null ? `${plural(rv.uteisRestantes, "dia útil", "dias úteis")} até o fim do mês` : "";
  const semCredito = rv.fase !== "passado" && !rv.creditadoMes
    ? `<button type="button" class="linha-contas" data-acao="novo-credito" data-vale="${atual}">
        <span><b>O ${v.sigla} de ${rotuloMes(est.mes).split(" de ")[0]} já caiu?</b><small>Toque para registrar${rv.ultimoCredito ? ` ${dinheiro(rv.ultimoCredito)}, como da última vez` : " o crédito"}</small></span>
        <span class="seta-dir">›</span>
      </button>` : "";
  const movimentos = rv.movimentos.map((m) => m.tipo === "credito"
    ? `<button type="button" class="gasto" data-acao="editar-credito" data-id="${esc(m.id)}">
        <span class="ic ic-credito">＋</span>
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

function telaResumo(r, agora) {
  const parte = r.orcamento > 0 ? Math.min(1, r.gasto / r.orcamento) : 0;
  const cats = r.porCategoria.map((c) => {
    const k = categoria(c.id);
    return `<li class="cat-linha">
      <span class="ic" data-cat="${k.id}">${k.icone}</span>
      <span class="cat-info">
        <span class="cat-nome"><b>${k.nome}</b><span>${dinheiro(c.total)}</span></span>
        <span class="cat-barra" data-cat="${k.id}"><span style="width:${(c.parte * 100).toFixed(1)}%"></span></span>
        <small>${plural(c.qtd, "gasto", "gastos")} · ${Math.round(c.parte * 100)}%</small>
      </span>
    </li>`;
  }).join("");
  const projecaoAcima = r.fase === "atual" && r.orcamento > 0 && r.projecao > r.orcamento;
  return `${seletorPeriodo(r)}
    <section class="painel">
      <p class="rot">Gasto ${doPeriodo(r)}</p>
      <p class="painel-valor">${dinheiro(r.gasto)}</p>
      <div class="barra-mes"><span style="width:${(parte * 100).toFixed(1)}%"${r.gasto > r.orcamento && r.orcamento > 0 ? ' class="estourou"' : ""}></span></div>
      ${gastosEntre(est.livre, r.periodo.inicio, r.periodo.fim).some((g) => g.pagoCom !== "livre") ? '<p class="nota">Só o que foi pago com dinheiro. Gastos com VA e VR estão na aba VA e VR.</p>' : ""}
      ${r.ajustes ? `<p class="nota">Inclui ${dinheiro(r.ajustes)} de gastos antes do Livre (ajuste).</p>` : ""}
      <p class="painel-sub">${r.orcamento > 0 ? `de ${dinheiro(r.orcamento)} livres · ${r.restante >= 0 ? `sobram ${dinheiro(r.restante)}` : `passou ${dinheiro(-r.restante)}`}` : "Defina o dinheiro livre na aba Contas"}</p>
    </section>
    <dl class="numeros">
      <div><dt>Média por dia</dt><dd>${dinheiro(r.mediaDia)}</dd></div>
      <div><dt>${r.fase === "atual" ? `Projeção até ${ddmm(r.periodo.fim)}` : "Planejado por dia"}</dt><dd${projecaoAcima ? ' class="ruim"' : ""}>${r.fase === "atual" ? dinheiroCurto(r.projecao) : dinheiro(r.porDiaPlanejado)}</dd></div>
      <div><dt>Maior gasto</dt><dd>${r.maior ? dinheiro(r.maior.valor) : "—"}</dd>${r.maior ? `<small>${esc(r.maior.nota || categoria(r.maior.categoria).nome)}</small>` : ""}</div>
    </dl>
    <section class="bloco">
      <div class="bloco-topo"><h2>Dia a dia</h2><span class="legenda"><i class="lg-acima"></i>acima da média planejada</span></div>
      ${graficoDias(r, agora)}
    </section>
    <section class="bloco">
      <div class="bloco-topo"><h2>Por categoria</h2></div>
      ${cats ? `<ul class="cats-lista">${cats}</ul>` : '<p class="vazio">Sem gastos neste período.</p>'}
    </section>`;
}

function linhaConta(c) {
  const situacao = c.pago ? '<span class="pill" data-tom="bom">paga</span>'
    : c.diaVencimento ? `<span class="pill">vence dia ${c.diaVencimento}</span>` : '<span class="pill">a pagar</span>';
  return `<li><span class="conta-nome">${esc(c.nome)} ${situacao}</span><span class="conta-valor">${dinheiro(c.valor)}</span></li>`;
}

function telaMes(r) {
  const d = r.doRitmo;
  const doRitmo = r.origem === "ritmo"
    ? `<ul class="contas">
        ${d.renda2 ? `<li><span class="conta-nome">1ª entrada <span class="pill">${ddmm(d.inicio)}</span></span><span class="conta-valor">${dinheiro(d.renda1)}</span></li>
        <li><span class="conta-nome">2ª entrada <span class="pill">dia 20</span></span><span class="conta-valor">${dinheiro(d.renda2)}</span></li>` : ""}
        <li class="renda"><span class="conta-nome">${d.renda2 ? "Renda do mês (as duas entradas)" : "Renda"}</span><span class="conta-valor">${dinheiro(d.renda)}</span></li>
      </ul>
      <h3 class="sub">Contas fixas <span>− ${dinheiro(d.totalContas)}</span></h3>
      <ul class="contas">${d.contas.map(linhaConta).join("") || '<li class="vazio-li">Nenhuma conta fixa lançada.</li>'}</ul>
      ${d.variaveis.length ? `<h3 class="sub">Gastos variáveis no Ritmo <span>− ${dinheiro(d.totalVariaveis)}</span></h3>
      <ul class="contas">${d.variaveis.map((c) => `<li><span class="conta-nome">${esc(c.nome)}</span><span class="conta-valor">${dinheiro(c.valor)}</span></li>`).join("")}</ul>` : ""}
      ${d.parcelas.length ? `<h3 class="sub">Parcelas de dívidas <span>− ${dinheiro(d.totalParcelas)}</span></h3>
      <ul class="contas">${d.parcelas.map((p) => {
        // Mesmo valor de uma conta fixa: talvez seja a mesma coisa contada duas vezes.
        const igual = d.contas.find((c) => Math.abs(c.valor - p.valor) < 0.005);
        return linhaConta(p) + (igual ? `<li class="repetida">Mesmo valor de “${esc(igual.nome)}” nas contas fixas. Se for a mesma coisa, ela está sendo contada duas vezes: no Ritmo, deixe o nome da conta fixa igual ao da dívida.</li>` : "");
      }).join("")}</ul>` : ""}
      ${r.orcamento < 0 ? `<p class="aviso">As contas e parcelas passam da renda em ${dinheiro(-r.orcamento)}. Confira se a renda está completa no Ritmo.</p>` : ""}`
    : `<p class="aviso">O Ritmo ainda não tem renda lançada em ${rotuloMes(r.chave)}. Lance lá na aba Finanças, ou digite abaixo quanto sobra depois das contas.</p>
      <label class="campo" for="campo-manual"><span>Sobra depois das contas</span>
        <span class="campo-dinheiro"><i>R$</i><input id="campo-manual" inputmode="decimal" autocomplete="off" data-campo="orcamentoManual" value="${r.manual ? esc(dinheiro(r.manual).replace(/^R\$\s/, "")) : ""}" placeholder="0,00"></span>
      </label>`;
  const conta = nuvem.modoDemo
    ? `<button type="button" class="botao contorno" data-acao="restaurar">Restaurar dados de exemplo</button>`
    : `<p class="conta-email">Conectado como <b>${esc(est.usuario?.email)}</b></p>
       <button type="button" class="botao contorno" data-acao="sair">Sair da conta</button>`;
  return `${seletorPeriodo(r)}
    <section class="bloco cartao">
      <div class="bloco-topo"><h2>Vem do Ritmo</h2><span class="so-leitura">só leitura</span></div>
      ${doRitmo}
      <label class="campo" for="campo-guardar"><span>Quero guardar este mês</span>
        <span class="campo-dinheiro"><i>R$</i><input id="campo-guardar" inputmode="decimal" autocomplete="off" data-campo="guardar" value="${r.guardar ? esc(dinheiro(r.guardar).replace(/^R\$\s/, "")) : ""}" placeholder="0,00"></span>
      </label>
      <div class="resultado">
        <span>Dinheiro livre</span>
        <strong>${dinheiro(r.orcamento)}</strong>
        <small>${r.orcamento > 0 ? `${dinheiro(r.porDiaPlanejado)} por dia de ${ddmm(r.periodo.inicio)} a ${ddmm(r.periodo.fim)}` : "Ainda sem valor para dividir pelos dias"}</small>
      </div>
      ${r.orcamento > 0 && r.fase !== "futuro" ? `<p class="linha-ajuste">Restam ${dinheiro(r.restante)} depois dos gastos do Livre. <button type="button" class="link" data-acao="ajustar">Ajustar</button></p>` : ""}
      <p class="nota">É a sobra do mês no Ritmo${d.renda2 ? ", somando as duas entradas" : ""}. Renda, contas e parcelas se alteram lá. Os gastos que você registra aqui ficam só no Livre.</p>
    </section>
    <section class="bloco cartao">
      <label class="campo" for="campo-inicio"><span>Começar o controle do dinheiro livre em</span>
        <input id="campo-inicio" class="campo-data" type="date" data-config="inicio" value="${esc(inicioControle())}">
      </label>
      <p class="nota">Antes desse dia o Livre não calcula limite: use só VA e VR. No mês do início, os dias contam a partir dele.</p>
    </section>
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
  const id = est.aba === "hoje" ? periodoDe(est.ritmo, agora) : periodoVisto();
  const r = resumoPeriodo({ ritmo: est.ritmo, livre: est.livre, id, agora, inicioControle: inicioControle() });
  const hoje = isoDia(agora);
  const dia = hoje >= r.desde && hoje <= r.periodo.fim ? hoje : r.desde;
  folha = { tipo: "ajuste", digitos: String(Math.max(0, Math.round(r.restante * 100))), restante: r.restante, dia, id };
  const teclas = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "apagar"];
  document.getElementById("folha-raiz").innerHTML = `<div class="folha-fundo" data-acao="fechar"></div>
    <section class="folha" role="dialog" aria-modal="true" aria-labelledby="folha-titulo">
      <div class="folha-topo">
        <button type="button" class="link" data-acao="fechar">Cancelar</button>
        <strong id="folha-titulo">Quanto sobrou de verdade?</strong>
        <span></span>
      </div>
      <p class="ajuste-txt">Pelas contas, ${rotuloMes(r.chave)} ainda tem <b>${dinheiro(r.restante)}</b> livres. Digite quanto você tem de fato; a diferença entra como gasto feito antes do Livre.</p>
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
    : dif < 0 ? "Esse valor é maior do que o previsto: confira a renda e as contas no Ritmo" : "Já está certo, nada a ajustar";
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

// ---------------- Folha de lançar gasto ou crédito de vale ----------------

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
        ${CATEGORIAS.map((c) => `<button type="button" class="cat" role="radio" data-acao="cat" data-cat="${c.id}"><span class="ic" data-cat="${c.id}">${c.icone}</span><small>${c.nome}</small></button>`).join("")}
      </div>`}
      ${formas}
      <input id="nota" class="nota-campo" maxlength="120" placeholder="${credito ? "Descrição (ex.: crédito de novembro)" : "Descrição (opcional)"}" autocomplete="off" value="${esc(folha.nota)}">
      <div class="dias-folha" role="group" aria-label="Dia">
        <button type="button" class="chip" data-acao="dia" data-dia="hoje">Hoje</button>
        <button type="button" class="chip" data-acao="dia" data-dia="ontem">Ontem</button>
        <label class="chip chip-data" for="dia-outro"><span id="dia-outro-rot">Outro dia</span><input type="date" id="dia-outro" value="${folha.dia}"></label>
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
  if (folha.tipo === "ajuste") return atualizarAjuste();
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
  document.getElementById("dia-outro-rot").textContent = qual === "outro" ? rotuloDia(folha.dia, agora) : "Outro dia";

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
  if (folha.tipo === "ajuste") return salvarAjuste();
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
  const [ca, cm, cd] = comum.dia.split("-").map(Number);
  const periodoDoGasto = periodoDe(est.ritmo, new Date(ca, cm - 1, cd));
  // Lançou em outro mês/período: a tela vai para lá, para o lançamento aparecer.
  const ehCredito = folha.tipo === "credito";
  const mudou = est.aba !== "hoje" && (ehCredito ? comum.dia.slice(0, 7) !== est.mes : periodoDoGasto !== periodoVisto());
  fecharFolha();
  if (mudou) { if (ehCredito || est.aba === "vales") est.mes = comum.dia.slice(0, 7); else est.periodo = periodoDoGasto; }
  avisar(aviso);
  render();
}

let avisoTimer = null;
function avisar(texto) {
  if (!texto) return;
  let el = document.getElementById("aviso");
  if (!el) { el = document.createElement("div"); el.id = "aviso"; el.className = "aviso-flutuante"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  el.textContent = texto;
  el.classList.add("visivel");
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => el.classList.remove("visivel"), 2200);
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
  else if (acao === "novo") abrirFolha("gasto", null, est.aba === "vales" ? { pagoCom: est.valeAberto || "va", formaEscolhida: true } : {});
  else if (acao === "editar") { const g = est.livre.gastos[alvo.dataset.id]; if (g) abrirFolha("gasto", g); }
  else if (acao === "editar-credito") { const c = est.livre.creditos[alvo.dataset.id]; if (c) abrirFolha("credito", c); }
  else if (acao === "novo-credito") {
    const rv = resumoVale({ livre: est.livre, vale: alvo.dataset.vale, chave: est.mes });
    const sugestao = rv.ultimoCredito ? String(Math.round(rv.ultimoCredito * 100)) : "";
    const primeiro = !rv.usado;
    abrirFolha("credito", null, { vale: alvo.dataset.vale, digitos: sugestao, nota: primeiro ? "Saldo que já estava no cartão" : `Crédito de ${rotuloMes(est.mes).split(" de ")[0]}` });
  }
  else if (acao === "vale-aberto") { est.valeAberto = alvo.dataset.vale; render(); }
  else if (acao === "forma") { folha.pagoCom = alvo.dataset.forma; folha.formaEscolhida = true; atualizarFolha(); }
  else if (acao === "vale-credito") { folha.vale = alvo.dataset.vale; atualizarFolha(); }
  else if (acao === "mes") { est.mes = mesVizinho(est.mes, Number(alvo.dataset.passo)); render(); }
  else if (acao === "periodo") { est.periodo = periodoVizinho(periodoVisto(), Number(alvo.dataset.passo)); render(); }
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
    if (!folha.confirmarApagar) { folha.confirmarApagar = true; atualizarFolha(); return; }
    const credito = folha.tipo === "credito";
    if (credito) nuvem.apagarCredito(folha.id); else nuvem.apagarGasto(folha.id);
    fecharFolha();
    avisar(credito ? "Crédito excluído" : "Gasto excluído");
    render();
  }
  else if (acao === "sair") nuvem.sair();
  else if (acao === "restaurar") { nuvem.restaurarExemplo?.(); avisar("Exemplo restaurado"); }
});

// Valores digitados na aba Mês: gravam ao sair do campo.
document.addEventListener("change", (e) => {
  const config = e.target.closest("[data-config]");
  if (config) {
    const valor = /^\d{4}-\d{2}-\d{2}$/.test(config.value) ? config.value : "";
    nuvem.salvarConfig({ [config.dataset.config]: valor });
    avisar(valor ? `Controle a partir de ${ddmm(valor)}` : "Controle sem data de início");
    return;
  }
  const campo = e.target.closest("[data-campo]");
  if (!campo) return;
  const chave = periodoVisto();
  const atual = est.livre.meses[chave] || {};
  nuvem.salvarMes(chave, { guardar: atual.guardar || 0, orcamentoManual: atual.orcamentoManual || 0, [campo.dataset.campo]: lerDinheiro(campo.value) });
});
document.addEventListener("focusout", () => { if (renderAdiado) setTimeout(render, 0); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches("[data-campo]")) { e.target.blur(); return; }
  if (!folha) return;
  if (e.key === "Escape") return fecharFolha();
  if (e.target.matches("input")) { if (e.key === "Enter") salvarFolha(); return; }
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
    App.addListener("resume", () => render());
  });
}
// Vira o dia com o app aberto.
setInterval(() => { if (!folha) render(); }, 60 * 1000);

render();
