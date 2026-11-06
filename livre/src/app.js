import "./estilo.css";
import * as nuvem from "@nuvem";
import {
  CATEGORIAS, categoria, resumoMes, chaveMes, isoDia, mesVizinho, rotuloMes, rotuloMesTitulo, rotuloDia,
  dinheiro, dinheiroCurto, aplicarTecla, valorDosDigitos, normalizarLivre, diasNoMes
} from "./calculo.js";

const raiz = document.getElementById("app");
const est = {
  usuario: undefined, // undefined = carregando; null = fora da conta
  ritmo: null,
  livre: { gastos: {}, meses: {} },
  aba: "hoje",
  mes: chaveMes(new Date()),
  filtro: "",
  sinc: { offline: false, pendente: false },
  erroEntrar: "",
  entrando: false
};
let desligar = [];
let folha = null; // gasto sendo lançado ou editado
let renderAdiado = false;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const novoId = () => globalThis.crypto?.randomUUID?.() || "g-" + Date.now() + "-" + Math.random().toString(16).slice(2);
function lerDinheiro(texto) {
  const limpo = String(texto || "").replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
  const v = parseFloat(limpo);
  return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0;
}
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// ---------------- Conta e dados ----------------

nuvem.aoMudarUsuario((u) => {
  desligar.forEach((f) => f && f());
  desligar = [];
  est.usuario = u;
  est.ritmo = null;
  est.livre = { gastos: {}, meses: {} };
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
  mes: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M16 14.5h2"/><path d="M6 6l9-3 1.2 3"/></svg>'
};

function montarEstrutura() {
  raiz.innerHTML = `
    ${nuvem.modoDemo ? '<div class="faixa-demo">Demonstração · dados de exemplo, nada é salvo na sua conta</div>' : ""}
    <header class="topo" id="topo"></header>
    <main class="conteudo" id="conteudo"></main>
    <nav class="abas" aria-label="Seções">
      ${botaoAba("hoje", "Hoje")}
      ${botaoAba("gastos", "Gastos")}
      <button type="button" class="botao-novo" data-acao="novo" aria-label="Registrar gasto"><span>+</span></button>
      ${botaoAba("resumo", "Resumo")}
      ${botaoAba("mes", "Mês")}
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
  const chave = est.aba === "hoje" ? chaveMes(agora) : est.mes;
  const r = resumoMes({ ritmo: est.ritmo, livre: est.livre, chave, agora });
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

const TELAS = { hoje: telaHoje, gastos: telaGastos, resumo: telaResumo, mes: telaMes };

function seletorMes() {
  return `<div class="seletor-mes">
    <button type="button" class="seta" data-acao="mes" data-passo="-1" aria-label="Mês anterior">‹</button>
    <strong>${rotuloMesTitulo(est.mes)}</strong>
    <button type="button" class="seta" data-acao="mes" data-passo="1" aria-label="Próximo mês">›</button>
  </div>`;
}

function itemGasto(g, agora, comDia = false) {
  const c = categoria(g.categoria);
  const titulo = g.nota || c.nome;
  const detalhe = [g.nota ? c.nome : "", comDia ? rotuloDia(g.dia, agora) : ""].filter(Boolean).join(" · ");
  return `<button type="button" class="gasto" data-acao="editar" data-id="${esc(g.id)}">
    <span class="ic" data-cat="${c.id}">${c.icone}</span>
    <span class="gasto-txt"><strong>${esc(titulo)}</strong>${detalhe ? `<small>${esc(detalhe)}</small>` : ""}</span>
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

function telaHoje(r, agora) {
  const mes = rotuloMes(r.chave).split(" de ")[0];
  let hero;
  if (r.origem === "nenhuma") {
    hero = `<section class="hero">
      <p class="hero-rot">Dinheiro livre de ${mes}</p>
      <p class="hero-titulo">Falta a renda deste mês</p>
      <p class="hero-sub">Lance a renda e as contas na aba Finanças do Ritmo, ou digite aqui quanto sobra depois das contas.</p>
      <button type="button" class="botao claro" data-acao="aba" data-aba="mes">Definir dinheiro livre</button>
    </section>`;
  } else {
    const mesEstourado = r.restante < 0;
    const passouHoje = r.podeHoje < 0;
    const rot = mesEstourado ? "Passou do dinheiro livre do mês" : passouHoje ? "Passou do limite de hoje" : "Ainda pode gastar hoje";
    const valor = mesEstourado ? -r.restante : Math.abs(r.podeHoje);
    const usado = r.limiteHoje > 0 ? Math.min(1, r.gastoHoje / r.limiteHoje) : 1;
    const ultimo = diasNoMes(r.chave);
    hero = `<section class="hero">
      <p class="hero-rot">${rot}</p>
      <p class="hero-valor${passouHoje || mesEstourado ? " neg" : ""}">${dinheiro(valor)}</p>
      <div class="medidor" role="img" aria-label="${Math.round(usado * 100)}% do limite de hoje usado"><span style="width:${(usado * 100).toFixed(1)}%"></span></div>
      <p class="hero-sub">${dinheiro(r.gastoHoje)} gastos de ${dinheiro(Math.max(0, r.limiteHoje))} para hoje</p>
      <dl class="hero-pares">
        <div><dt>Livre no mês</dt><dd>${dinheiroCurto(r.restante)}</dd><small>de ${dinheiroCurto(r.orcamento)}</small></div>
        <div><dt>Faltam</dt><dd>${plural(r.diasRestantes, "dia", "dias")}</dd><small>contando hoje, até ${ultimo}/${r.chave.slice(5)}</small></div>
      </dl>
    </section>`;
  }

  const hojeIso = isoDia(agora);
  const deHoje = r.gastos.filter((g) => g.dia === hojeIso);
  const lista = deHoje.length
    ? `<div class="lista">${deHoje.map((g) => itemGasto(g, agora)).join("")}</div>`
    : `<p class="vazio">Nenhum gasto hoje. Toque em <b>+</b> para registrar o primeiro.</p>`;
  const amanha = r.porDiaAmanha != null && r.origem !== "nenhuma"
    ? `<p class="nota">Se parar por aqui, amanhã o limite fica em <strong>${dinheiro(Math.max(0, r.porDiaAmanha))}</strong>.</p>` : "";
  const pendentes = [...r.doRitmo.contas, ...r.doRitmo.parcelas].filter((c) => !c.pago);
  const contas = r.origem === "ritmo"
    ? `<button type="button" class="linha-contas" data-acao="aba" data-aba="mes">
        <span><b>Contas do mês já descontadas</b><small>${pendentes.length ? `${plural(pendentes.length, "conta ainda a pagar", "contas ainda a pagar")} · ${dinheiro(r.doRitmo.aPagar)}` : "Todas pagas"}</small></span>
        <span class="seta-dir">›</span>
      </button>` : "";
  const ontemIso = isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1));
  const ontem = r.gastos.filter((g) => g.dia === ontemIso);

  return `${hero}
    ${r.origem !== "nenhuma" ? chipRitmo(r) : ""}
    <section class="bloco">
      <div class="bloco-topo"><h2>Gastos de hoje</h2><span>${dinheiro(r.gastoHoje)}</span></div>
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
  const presentes = CATEGORIAS.filter((c) => r.gastos.some((g) => g.categoria === c.id));
  if (est.filtro && !presentes.some((c) => c.id === est.filtro)) est.filtro = "";
  const lista = est.filtro ? r.gastos.filter((g) => g.categoria === est.filtro) : r.gastos;
  const chips = presentes.length > 1 ? `<div class="chips" role="group" aria-label="Filtrar por categoria">
      <button type="button" class="chip" data-acao="filtro" data-cat="" aria-pressed="${!est.filtro}">Todas</button>
      ${presentes.map((c) => `<button type="button" class="chip" data-acao="filtro" data-cat="${c.id}" aria-pressed="${est.filtro === c.id}">${c.icone} ${c.nome}</button>`).join("")}
    </div>` : "";
  const dias = new Map();
  lista.forEach((g) => { if (!dias.has(g.dia)) dias.set(g.dia, []); dias.get(g.dia).push(g); });
  const total = lista.reduce((n, g) => n + g.valor, 0);
  const grupos = [...dias.entries()].map(([dia, gs]) => {
    const soma = gs.reduce((n, g) => n + g.valor, 0);
    const acima = !est.filtro && r.porDiaPlanejado > 0 && soma > r.porDiaPlanejado;
    return `<section class="dia">
      <div class="dia-topo"><h3>${rotuloDia(dia, agora)}</h3><span${acima ? ' class="acima" title="Acima da média planejada por dia"' : ""}>${dinheiro(soma)}</span></div>
      <div class="lista">${gs.map((g) => itemGasto(g, agora)).join("")}</div>
    </section>`;
  }).join("");
  return `${seletorMes()}
    ${chips}
    <p class="total-linha">${plural(lista.length, "gasto", "gastos")} · <strong>${dinheiro(total)}</strong></p>
    ${grupos || `<p class="vazio">Nenhum gasto em ${rotuloMes(est.mes)}.</p>`}`;
}

function graficoDias(r, agora) {
  const n = r.nDias;
  const passo = 12, larg = n * passo, alt = 120, topo = 14, base = 100;
  const maximo = Math.max(r.porDiaPlanejado * 1.4, ...r.porDia, 1);
  const y = (v) => base - (v / maximo) * (base - topo);
  const hoje = r.fase === "atual" ? r.diaHoje : 0;
  const barras = r.porDia.map((v, i) => {
    const dia = i + 1;
    const h = Math.max(v > 0 ? 2 : 0, base - y(v));
    const tipo = dia === hoje ? "hoje" : r.porDiaPlanejado > 0 && v > r.porDiaPlanejado ? "acima" : "normal";
    return `<rect class="b-${tipo}" x="${i * passo + 2}" y="${base - h}" width="${passo - 4}" height="${h}" rx="2"><title>Dia ${dia}: ${dinheiro(v)}</title></rect>`;
  }).join("");
  const marcas = [1, 10, 20, n].map((d) => `<text x="${(d - 1) * passo + passo / 2}" y="${base + 14}" text-anchor="middle">${d}</text>`).join("");
  const linha = r.porDiaPlanejado > 0
    ? `<line class="meta" x1="0" x2="${larg}" y1="${y(r.porDiaPlanejado)}" y2="${y(r.porDiaPlanejado)}"/>
       <text class="meta-txt" x="${larg}" y="${y(r.porDiaPlanejado) - 4}" text-anchor="end">${dinheiroCurto(r.porDiaPlanejado)}/dia</text>` : "";
  return `<svg class="grafico" viewBox="0 0 ${larg} ${alt}" role="img" aria-label="Gasto por dia em ${rotuloMes(r.chave)}">
    <line class="eixo" x1="0" x2="${larg}" y1="${base}" y2="${base}"/>
    ${barras}${linha}${marcas}
  </svg>`;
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
  return `${seletorMes()}
    <section class="painel">
      <p class="rot">Gasto no mês</p>
      <p class="painel-valor">${dinheiro(r.gasto)}</p>
      <div class="barra-mes"><span style="width:${(parte * 100).toFixed(1)}%"${r.gasto > r.orcamento && r.orcamento > 0 ? ' class="estourou"' : ""}></span></div>
      <p class="painel-sub">${r.orcamento > 0 ? `de ${dinheiro(r.orcamento)} livres · ${r.restante >= 0 ? `sobram ${dinheiro(r.restante)}` : `passou ${dinheiro(-r.restante)}`}` : "Defina o dinheiro livre na aba Mês"}</p>
    </section>
    <dl class="numeros">
      <div><dt>Média por dia</dt><dd>${dinheiro(r.mediaDia)}</dd></div>
      <div><dt>${r.fase === "atual" ? "Projeção do mês" : "Planejado por dia"}</dt><dd${projecaoAcima ? ' class="ruim"' : ""}>${r.fase === "atual" ? dinheiroCurto(r.projecao) : dinheiro(r.porDiaPlanejado)}</dd></div>
      <div><dt>Maior gasto</dt><dd>${r.maior ? dinheiro(r.maior.valor) : "—"}</dd>${r.maior ? `<small>${esc(r.maior.nota || categoria(r.maior.categoria).nome)}</small>` : ""}</div>
    </dl>
    <section class="bloco">
      <div class="bloco-topo"><h2>Dia a dia</h2><span class="legenda"><i class="lg-acima"></i>acima da média planejada</span></div>
      ${graficoDias(r, agora)}
    </section>
    <section class="bloco">
      <div class="bloco-topo"><h2>Por categoria</h2></div>
      ${cats ? `<ul class="cats-lista">${cats}</ul>` : '<p class="vazio">Sem gastos neste mês.</p>'}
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
        <li class="renda"><span class="conta-nome">Renda</span><span class="conta-valor">${dinheiro(d.renda)}</span></li>
      </ul>
      <h3 class="sub">Contas fixas <span>− ${dinheiro(d.totalContas)}</span></h3>
      <ul class="contas">${d.contas.map(linhaConta).join("") || '<li class="vazio-li">Nenhuma conta fixa lançada.</li>'}</ul>
      ${d.parcelas.length ? `<h3 class="sub">Parcelas de dívidas <span>− ${dinheiro(d.totalParcelas)}</span></h3>
      <ul class="contas">${d.parcelas.map(linhaConta).join("")}</ul>` : ""}`
    : `<p class="aviso">O Ritmo ainda não tem renda lançada em ${rotuloMes(r.chave)}. Lance lá na aba Finanças, ou digite abaixo quanto sobra depois das contas.</p>
      <label class="campo" for="campo-manual"><span>Sobra depois das contas</span>
        <span class="campo-dinheiro"><i>R$</i><input id="campo-manual" inputmode="decimal" autocomplete="off" data-campo="orcamentoManual" value="${r.manual ? esc(dinheiro(r.manual).replace(/^R\$\s/, "")) : ""}" placeholder="0,00"></span>
      </label>`;
  const conta = nuvem.modoDemo
    ? `<button type="button" class="botao contorno" data-acao="restaurar">Restaurar dados de exemplo</button>`
    : `<p class="conta-email">Conectado como <b>${esc(est.usuario?.email)}</b></p>
       <button type="button" class="botao contorno" data-acao="sair">Sair da conta</button>`;
  return `${seletorMes()}
    <section class="bloco cartao">
      <div class="bloco-topo"><h2>Vem do Ritmo</h2><span class="so-leitura">só leitura</span></div>
      ${doRitmo}
      <label class="campo" for="campo-guardar"><span>Quero guardar este mês</span>
        <span class="campo-dinheiro"><i>R$</i><input id="campo-guardar" inputmode="decimal" autocomplete="off" data-campo="guardar" value="${r.guardar ? esc(dinheiro(r.guardar).replace(/^R\$\s/, "")) : ""}" placeholder="0,00"></span>
      </label>
      <div class="resultado">
        <span>Dinheiro livre</span>
        <strong>${dinheiro(r.orcamento)}</strong>
        <small>${r.orcamento > 0 ? `${dinheiro(r.porDiaPlanejado)} por dia em ${rotuloMes(r.chave).split(" de ")[0]}` : "Ainda sem valor para dividir pelos dias"}</small>
      </div>
      <p class="nota">Renda, contas e parcelas se alteram no Ritmo. Os gastos que você registra aqui ficam só no Livre.</p>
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

// ---------------- Folha de lançar gasto ----------------

function abrirFolha(gasto) {
  const hoje = isoDia(new Date());
  folha = gasto
    ? { id: gasto.id, digitos: String(Math.round(gasto.valor * 100)), categoria: gasto.categoria, nota: gasto.nota, dia: gasto.dia, criadoEm: gasto.criadoEm, confirmarApagar: false }
    : { id: null, digitos: "", categoria: "", nota: "", dia: hoje, criadoEm: "", confirmarApagar: false };
  const caixa = document.getElementById("folha-raiz");
  const teclas = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "apagar"];
  caixa.innerHTML = `<div class="folha-fundo" data-acao="fechar"></div>
    <section class="folha" role="dialog" aria-modal="true" aria-labelledby="folha-titulo">
      <div class="folha-topo">
        <button type="button" class="link" data-acao="fechar">Cancelar</button>
        <strong id="folha-titulo">${folha.id ? "Editar gasto" : "Novo gasto"}</strong>
        <span class="folha-dia-rot" id="folha-dia-rot"></span>
      </div>
      <p class="valor-grande" id="valor-grande" aria-live="polite"></p>
      <div class="cats-folha" role="radiogroup" aria-label="Categoria">
        ${CATEGORIAS.map((c) => `<button type="button" class="cat" role="radio" data-acao="cat" data-cat="${c.id}"><span class="ic" data-cat="${c.id}">${c.icone}</span><small>${c.nome}</small></button>`).join("")}
      </div>
      <input id="nota" class="nota-campo" maxlength="120" placeholder="Descrição (opcional)" autocomplete="off" value="${esc(folha.nota)}">
      <div class="dias-folha" role="group" aria-label="Dia do gasto">
        <button type="button" class="chip" data-acao="dia" data-dia="hoje">Hoje</button>
        <button type="button" class="chip" data-acao="dia" data-dia="ontem">Ontem</button>
        <label class="chip chip-data" for="dia-outro"><span id="dia-outro-rot">Outro dia</span><input type="date" id="dia-outro" value="${folha.dia}"></label>
      </div>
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

function atualizarFolha() {
  if (!folha) return;
  const valor = valorDosDigitos(folha.digitos);
  const grande = document.getElementById("valor-grande");
  grande.innerHTML = `<span class="moeda">R$</span>${esc(dinheiro(valor).replace(/^R\$\s/, ""))}`;
  grande.classList.toggle("zerado", !valor);
  document.querySelectorAll(".cat").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.cat === folha.categoria)));
  const agora = new Date();
  const hoje = isoDia(agora);
  const ontem = isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1));
  const qual = folha.dia === hoje ? "hoje" : folha.dia === ontem ? "ontem" : "outro";
  document.querySelectorAll(".dias-folha [data-dia]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.dia === qual)));
  document.querySelector(".chip-data").classList.toggle("ativo", qual === "outro");
  document.getElementById("dia-outro-rot").textContent = qual === "outro" ? rotuloDia(folha.dia, agora) : "Outro dia";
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
  const valor = valorDosDigitos(folha.digitos);
  if (!valor) return;
  const gasto = {
    id: folha.id || novoId(),
    valor,
    categoria: folha.categoria || "outros",
    nota: folha.nota.trim().slice(0, 120),
    dia: folha.dia,
    criadoEm: folha.criadoEm || new Date().toISOString()
  };
  nuvem.salvarGasto(gasto);
  const mudouMes = gasto.dia.slice(0, 7) !== est.mes && est.aba !== "hoje";
  const eraEdicao = Boolean(folha.id);
  fecharFolha();
  if (mudouMes) est.mes = gasto.dia.slice(0, 7);
  avisar(`${eraEdicao ? "Atualizado" : "Registrado"}: ${dinheiro(valor)} em ${categoria(gasto.categoria).nome}`);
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
  if (acao === "aba") { est.aba = alvo.dataset.aba; render(); window.scrollTo({ top: 0 }); }
  else if (acao === "novo") abrirFolha(null);
  else if (acao === "editar") { const g = est.livre.gastos[alvo.dataset.id]; if (g) abrirFolha(g); }
  else if (acao === "mes") { est.mes = mesVizinho(est.mes, Number(alvo.dataset.passo)); render(); }
  else if (acao === "filtro") { est.filtro = alvo.dataset.cat; render(); }
  else if (acao === "fechar") fecharFolha();
  else if (acao === "tecla") { folha.digitos = aplicarTecla(folha.digitos, alvo.dataset.tecla); folha.confirmarApagar = false; atualizarFolha(); }
  else if (acao === "cat") { folha.categoria = alvo.dataset.cat; atualizarFolha(); }
  else if (acao === "dia") {
    const agora = new Date();
    folha.dia = alvo.dataset.dia === "ontem" ? isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1)) : isoDia(agora);
    atualizarFolha();
  }
  else if (acao === "salvar") salvarFolha();
  else if (acao === "apagar") {
    if (!folha.confirmarApagar) { folha.confirmarApagar = true; atualizarFolha(); return; }
    nuvem.apagarGasto(folha.id);
    fecharFolha();
    avisar("Gasto excluído");
    render();
  }
  else if (acao === "sair") nuvem.sair();
  else if (acao === "restaurar") { nuvem.restaurarExemplo?.(); avisar("Exemplo restaurado"); }
});

// Valores digitados na aba Mês: gravam ao sair do campo.
document.addEventListener("change", (e) => {
  const campo = e.target.closest("[data-campo]");
  if (!campo) return;
  const chave = est.mes;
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
