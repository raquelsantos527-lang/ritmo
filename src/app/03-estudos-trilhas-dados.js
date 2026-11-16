// ==================== Estudos · Preparação ANPD · Dados ====================
// Plataforma de preparação para o concurso da ANPD: três trilhas independentes
// (Proteção de Dados e Direito Digital; Regulação, Administração e Direito
// Público; Conhecimentos Gerais) num cronograma único. Tudo fica em
// studiesState.anpd (mesmo documento de Estudos, então autenticação, nuvem,
// sincronização e backups continuam os mesmos). Os assuntos da matriz viram
// tarefas de Estudos (task.anpdSubject = id do assunto) só quando a pessoa começa a estudar,
// e é nelas que ficam as etapas, as questões, as recuperações ativas e as
// revisões espaçadas já existentes — nada é duplicado.
//
// ATENÇÃO À ORDEM DE CARREGAMENTO: normalizeStudies() roda ao carregar, antes
// dos arquivos seguintes. Este arquivo só pode usar funções (que sobem para o
// topo), nunca constantes declaradas em arquivos posteriores.

function anpdTrackDefs() {
  return [
    { id: "t1", name: "Proteção de Dados e Direito Digital", short: "Proteção de Dados" },
    { id: "t2", name: "Regulação, Administração e Direito Público", short: "Regulação e Administração" },
    { id: "t3", name: "Conhecimentos Gerais e Complementares", short: "Conhecimentos Gerais" }
  ];
}
function anpdDefaultConfig() {
  return {
    // % do tempo diário de cada trilha (cronograma) e % de cada trilha no indicador geral.
    timeShare: { t1: 60, t2: 30, t3: 10 },
    readyWeight: { t1: 60, t2: 30, t3: 10 },
    // Minutos disponíveis por dia da semana (0 = domingo).
    minutesByWeekday: [60, 180, 180, 180, 180, 180, 180],
    // Teto do tempo do dia reservado às revisões (sobe para o dobro se houver muitas atrasadas).
    reviewCapPct: 30,
    // Para o domínio de uma trilha valer: % mínima de assuntos (por peso) e nº mínimo de assuntos com dados.
    minCoveragePct: 25,
    minSubjects: 5
  };
}

function anpdStatuses() { return ["confirmado", "previsto", "complementar"]; }
function anpdPriorities() { return ["alta", "media", "baixa"]; }

function normalizeAnpd(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const num = (v, min, max, dflt) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const dflt = anpdDefaultConfig();
  const trackIds = anpdTrackDefs().map((t) => t.id);
  const pct = (src, fallback) => {
    const out = {};
    trackIds.forEach((id) => { out[id] = num(src && src[id], 0, 100, fallback[id]); });
    return out;
  };
  const tracks = anpdTrackDefs().map((t) => {
    const saved = (Array.isArray(r.tracks) ? r.tracks : []).find((x) => x && x.id === t.id);
    return { id: t.id, name: str(saved && saved.name, 80).trim() || t.name, short: str(saved && saved.short, 40).trim() || t.short };
  });
  const modules = (Array.isArray(r.modules) ? r.modules : []).map((m, i) => ({
    id: str(m && m.id, 60) || makeId(),
    track: trackIds.includes(m && m.track) ? m.track : "t1",
    name: str(m && m.name, 120).trim(),
    discipline: str(m && m.discipline, 80).trim(),
    weight: num(m && m.weight, 1, 5, 3),
    order: Number.isFinite(Number(m && m.order)) ? Number(m.order) : i,
    active: !(m && m.active === false)
  })).filter((m) => m.name);
  const moduleIds = new Set(modules.map((m) => m.id));
  const subjects = (Array.isArray(r.subjects) ? r.subjects : []).map((s, i) => ({
    id: str(s && s.id, 60) || makeId(),
    module: str(s && s.module, 60),
    title: str(s && s.title, 200).trim(),
    // Referência normativa e alterações registradas (nada é preenchido por inferência).
    ref: str(s && s.ref, 300).trim(),
    norm: (Array.isArray(s && s.norm) ? s.norm : []).map((n) => ({ date: iso(n && n.date) || today(), note: str(n && n.note, 400).trim() })).filter((n) => n.note).slice(-30),
    status: anpdStatuses().includes(s && s.status) ? s.status : "previsto",
    priority: anpdPriorities().includes(s && s.priority) ? s.priority : "media",
    difficulty: Math.round(num(s && s.difficulty, 1, 3, 2)),
    minutes: Math.round(num(s && s.minutes, 0, 240, 0)),
    // Frequência de cobrança: questões em provas anteriores. Só vale se a pessoa preencher.
    freq: s && s.freq !== undefined && s.freq !== null && s.freq !== "" && Number.isFinite(Number(s.freq)) ? Math.max(0, Math.round(Number(s.freq))) : null,
    order: Number.isFinite(Number(s && s.order)) ? Number(s.order) : i,
    active: !(s && s.active === false)
  })).filter((s) => s.title && moduleIds.has(s.module));
  // Plano de cada dia: { "aaaa-mm-dd": { items: [...], minutes, createdAt } }
  const plan = {};
  const keepFrom = addDaysIso(today(), -150);
  Object.entries(r.plan && typeof r.plan === "object" ? r.plan : {}).forEach(([day, p]) => {
    if (!iso(day) || day < keepFrom || !p || !Array.isArray(p.items)) return;
    const items = p.items.map((it) => ({
      id: str(it && it.id, 120),
      kind: ["estudo", "recuperacao", "questoes", "revisao"].includes(it && it.kind) ? it.kind : "estudo",
      track: trackIds.includes(it && it.track) ? it.track : "t1",
      module: str(it && it.module, 60),
      subject: str(it && it.subject, 60),
      title: str(it && it.title, 200),
      stage: str(it && it.stage, 20),
      reason: str(it && it.reason, 160),
      minutes: Math.round(num(it && it.minutes, 0, 480, 15)),
      topicId: str(it && it.topicId, 80),
      reviewIdx: Math.round(num(it && it.reviewIdx, 0, 20, 0)),
      done: Boolean(it && it.done),
      doneAt: iso(it && it.doneAt),
      perf: it && it.perf && Number(it.perf.total) > 0 ? { total: Math.round(Number(it.perf.total)), correct: Math.min(Math.round(Number(it.perf.total)), Math.max(0, Math.round(Number(it.perf.correct) || 0))) } : null,
      pinned: Boolean(it && it.pinned),
      // Parte do dia escolhida na tela Hoje (manhã, trabalho, tarde, noite); "" = sem bloco.
      slot: ["manha", "trabalho", "tarde", "noite"].includes(it && it.slot) ? it.slot : "",
      // Horário livre escolhido na tela Hoje (HH:MM); "" = sem horário.
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(it && it.time) ? it.time : ""
    })).filter((it) => it.id);
    // `carry`: dia que só tem atividades adiadas de outro dia; o resto do plano é montado quando o dia chegar.
    plan[day] = { minutes: Math.round(num(p.minutes, 0, 1440, 0)), createdAt: Number(p.createdAt) || Date.now(), items, ...(p.carry ? { carry: true } : {}) };
  });
  // Estudo feito fora do plano (registro avulso de desempenho): { date, subject, track, minutes, kind }.
  const log = (Array.isArray(r.log) ? r.log : []).map((l) => ({
    id: str(l && l.id, 60) || makeId(),
    date: iso(l && l.date) || today(),
    track: trackIds.includes(l && l.track) ? l.track : "t1",
    subject: str(l && l.subject, 60),
    kind: str(l && l.kind, 20),
    minutes: Math.round(num(l && l.minutes, 0, 480, 0))
  })).filter((l) => l.date >= keepFrom).slice(-500);
  return {
    v: 1,
    legacyPurged: Boolean(r.legacyPurged),
    seed: Math.round(num(r.seed, 0, 1000, 0)),
    // ids da matriz inicial que a pessoa excluiu: uma atualização da matriz não os traz de volta.
    removed: (Array.isArray(r.removed) ? r.removed : []).map((x) => str(x, 60)).filter(Boolean).slice(0, 600),
    tracks,
    config: {
      timeShare: pct(r.config && r.config.timeShare, dflt.timeShare),
      readyWeight: pct(r.config && r.config.readyWeight, dflt.readyWeight),
      minutesByWeekday: Array.from({ length: 7 }, (_, d) => Math.round(num(r.config && Array.isArray(r.config.minutesByWeekday) ? r.config.minutesByWeekday[d] : undefined, 0, 720, dflt.minutesByWeekday[d]))),
      reviewCapPct: Math.round(num(r.config && r.config.reviewCapPct, 5, 70, dflt.reviewCapPct)),
      minCoveragePct: Math.round(num(r.config && r.config.minCoveragePct, 5, 100, dflt.minCoveragePct)),
      minSubjects: Math.round(num(r.config && r.config.minSubjects, 1, 50, dflt.minSubjects))
    },
    modules,
    subjects,
    plan,
    log
  };
}

// ---- Matriz inicial (preliminar, a confirmar pelo edital) ----
// Cada módulo: [id curto, nome, disciplina, referência comum, [assuntos]].
// Um assunto é um texto, ou [texto, referência] quando a referência é só dele.
// Só entram referências que a própria usuária citou ou dispositivos básicos e
// conhecidos da LGPD; normas da ANPD ficam SEM referência (a conferir): nada
// de resolução, número ou artigo inventado.
function anpdSeedMatrix() {
  const LGPD = "Lei nº 13.709/2018 (LGPD)";
  return [
    { track: "t1", modules: [
      ["m1", "Fundamentos da LGPD", "Proteção de Dados", LGPD, [
        ["Lei nº 13.709/2018: estrutura e fundamentos", LGPD + ", arts. 1º e 2º"], ["Conceitos fundamentais", LGPD + ", art. 5º"],
        ["Princípios", LGPD + ", art. 6º"], ["Âmbito de aplicação", LGPD + ", arts. 3º e 4º"],
        ["Bases legais", LGPD + ", art. 7º"], ["Direitos dos titulares", LGPD + ", arts. 17 a 22"]] ],
      ["m2", "Tratamento de dados pessoais", "Proteção de Dados", LGPD, [
        ["Hipóteses legais de tratamento", LGPD + ", arts. 7º e 11"], ["Consentimento", LGPD + ", art. 8º"],
        ["Legítimo interesse", LGPD + ", art. 10"], ["Dados pessoais sensíveis", LGPD + ", arts. 11 a 13"],
        ["Dados de crianças e adolescentes", LGPD + ", art. 14"], ["Tratamento pelo Poder Público", LGPD + ", arts. 23 a 32"],
        ["Término do tratamento", LGPD + ", arts. 15 e 16"]] ],
      ["m3", "Agentes de tratamento e responsabilidade", "Proteção de Dados", LGPD, [
        "Controlador", "Operador", "Encarregado", ["Responsabilidade civil", LGPD + ", arts. 42 a 45"],
        ["Reparação de danos", LGPD + ", arts. 42 a 45"], ["Governança e boas práticas", LGPD + ", arts. 50 e 51"]] ],
      ["m4", "Regulamentação da ANPD", "Proteção de Dados", "", [
        "Estrutura e competências da ANPD", "Poder normativo da ANPD", "Fiscalização", "Processo administrativo sancionador",
        "Regulamentação sobre incidentes de segurança", "Regulamentação sobre transferência internacional",
        "Regulamentação sobre o encarregado", "Regulamentos e guias orientativos", "Dosimetria e aplicação de sanções"] ],
      ["m5", "ECA Digital", "Direito Digital", "Lei nº 15.211/2025 (ECA Digital)", [
        "Lei nº 15.211/2025: visão geral", "Proteção de crianças e adolescentes no ambiente digital", "Deveres dos fornecedores",
        "Verificação de idade", "Supervisão parental", "Proteção de dados de crianças e adolescentes",
        "Responsabilidade das plataformas", "Fiscalização e regulamentação do ECA Digital", "Relação entre ECA Digital, LGPD e ECA"] ],
      ["m6", "Segurança da informação e governança", "Segurança da Informação", "", [
        "Segurança da informação", ["Incidentes de segurança", LGPD + ", art. 48"], "Relatório de impacto à proteção de dados",
        "Gestão de riscos", "Governança de dados", "Privacidade desde a concepção", ["Transferência internacional de dados", LGPD + ", arts. 33 a 36"],
        "Segurança cibernética"] ],
      ["m7", "Direito Digital e novas tecnologias", "Direito Digital", "", [
        ["Marco Civil da Internet", "Lei nº 12.965/2014 (Marco Civil da Internet)"], "Direitos digitais", "Responsabilidade das plataformas",
        "Inteligência Artificial", ["Decisões automatizadas", LGPD + ", art. 20"], "Vieses algorítmicos", "Governança de IA",
        "Proteção de dados na economia digital"] ]
    ] },
    { track: "t2", modules: [
      ["m1", "Teoria da Regulação", "Regulação", "", [
        "Conceito de regulação", "Estado regulador", "Falhas de mercado", "Assimetria informacional", "Externalidades",
        "Captura regulatória", "Regulação econômica e social", "Poder normativo"] ],
      ["m2", "Agências Reguladoras", "Regulação", "Lei nº 13.848/2019", [
        "Regime jurídico das agências", "Autonomia e independência", "Competências", "Poder normativo das agências",
        "Poder fiscalizatório", "Processo decisório", ["Lei nº 13.848/2019", "Lei nº 13.848/2019"],
        ["Lei nº 10.871/2004 (atribuições e carreira, quando pertinente)", "Lei nº 10.871/2004"]] ],
      ["m3", "Direito Administrativo", "Direito Administrativo", "", [
        "Organização administrativa", "Administração direta e indireta", "Atos administrativos", "Poderes administrativos",
        "Poder de polícia", "Serviços públicos", "Responsabilidade civil do Estado", "Controle da Administração Pública"] ],
      ["m4", "Processo Administrativo", "Direito Administrativo", "Lei nº 9.784/1999", [
        ["Lei nº 9.784/1999", "Lei nº 9.784/1999"], "Princípios do processo administrativo", "Competência", "Instrução processual",
        "Decisão administrativa", "Recursos administrativos", "Anulação e revogação", "Contraditório e ampla defesa"] ],
      ["m5", "Direito Administrativo Sancionador", "Direito Administrativo", "", [
        "Princípios do direito sancionador", "Tipicidade", "Culpabilidade", "Proporcionalidade", "Dosimetria",
        "Sanções administrativas", "Processo sancionador", "Prescrição", "Segurança jurídica"] ],
      ["m6", "Direito Constitucional", "Direito Constitucional", "", [
        "Direitos e garantias fundamentais", "Privacidade e intimidade", ["Proteção de dados pessoais como direito fundamental", "CF/1988, art. 5º, LXXIX (EC 115/2022)"],
        ["Art. 5º da Constituição Federal", "CF/1988, art. 5º"], ["Art. 21, XXVI, e art. 22, XXX, da Constituição", "CF/1988, art. 21, XXVI, e art. 22, XXX"],
        "Competências legislativas", "Administração Pública", "Direitos fundamentais na sociedade digital"] ],
      ["m7", "Transparência e Administração Pública", "Direito Administrativo", "", [
        ["Lei de Acesso à Informação", "Lei nº 12.527/2011 (LAI)"], "Transparência pública", "Sigilo", "Relação entre LAI e LGPD",
        "Ética pública", "Integridade", "Governança pública", ["Lei nº 8.112/1990, conforme pertinência ao edital", "Lei nº 8.112/1990"]] ],
      ["m8", "Legislação institucional da ANPD", "Regulação", "Lei nº 15.352/2026", [
        "Natureza jurídica da ANPD", "Estrutura institucional", "Competências da ANPD", "Autonomia",
        "Organização e funcionamento", "Regime jurídico da Agência"] ]
    ] },
    { track: "t3", modules: [
      ["m1", "Língua Portuguesa", "Língua Portuguesa", "", [
        "Interpretação de textos", "Gramática", "Sintaxe", "Concordância", "Regência", "Pontuação", "Coesão e coerência"] ],
      ["m2", "Redação Oficial", "Língua Portuguesa", "", [
        "Comunicação oficial", "Documentos administrativos", "Padrão ofício", "Clareza, objetividade e impessoalidade"] ],
      ["m3", "Ética e Integridade", "Ética", "", [
        "Ética no serviço público", "Conduta do servidor", "Conflito de interesses", "Integridade pública", "Responsabilidade funcional"] ],
      ["m4", "Administração Pública e Políticas Públicas", "Administração Pública", "", [
        "Modelos de Administração Pública", "Governança", "Planejamento", "Ciclo de políticas públicas", "Avaliação de políticas públicas"] ],
      ["m5", "Economia da Regulação", "Economia", "", [
        "Microeconomia básica", "Oferta e demanda", "Monopólios", "Concorrência", "Externalidades", "Assimetria informacional", "Falhas de mercado"] ],
      ["m6", "Tecnologia e Dados", "Tecnologia da Informação", "", [
        "Fundamentos de tecnologia da informação", "Banco de dados", "Computação em nuvem", "Conceitos de redes", "Segurança digital",
        "Análise de dados", "Estatística básica"] ],
      ["m7", "Inglês Instrumental", "Língua Inglesa", "", [
        "Interpretação de textos em inglês", "Vocabulário técnico", "Textos sobre tecnologia, privacidade e regulação"] ]
    ] }
  ];
}
function anpdSeedVersion() { return 1; }

// Acrescenta à matriz o que falta da matriz inicial (por id estável), sem mexer
// no que a pessoa editou e sem trazer de volta o que ela excluiu. Devolve true
// se mudou algo (para salvar).
function anpdEnsureSeed() {
  let a = studiesState.anpd;
  let changed = false;
  if (!a) { a = studiesState.anpd = normalizeAnpd(null); changed = true; }
  const removed = new Set(a.removed);
  const modIds = new Set(a.modules.map((m) => m.id));
  const subIds = new Set(a.subjects.map((s) => s.id));
  anpdSeedMatrix().forEach((t) => {
    t.modules.forEach(([short, name, discipline, ref, subjects], mi) => {
      const mid = `${t.track}.${short}`;
      if (!modIds.has(mid) && !removed.has(mid)) {
        a.modules.push({ id: mid, track: t.track, name, discipline, weight: 3, order: mi, active: true });
        modIds.add(mid);
        changed = true;
      }
      if (!modIds.has(mid)) return;
      subjects.forEach((entry, si) => {
        const sid = `${mid}.s${si + 1}`;
        if (subIds.has(sid) || removed.has(sid)) return;
        const [title, own] = Array.isArray(entry) ? entry : [entry, ""];
        a.subjects.push({
          id: sid, module: mid, title, ref: own || ref || "", norm: [], status: "previsto", priority: "media",
          difficulty: 2, minutes: 0, freq: null, order: si, active: true
        });
        subIds.add(sid);
        changed = true;
      });
    });
  });
  if (a.seed !== anpdSeedVersion()) { a.seed = anpdSeedVersion(); changed = true; }
  return changed;
}

// Limpeza única do conteúdo anterior (AGU, Transpetro e cronogramas antigos):
// some tudo o que não está ligado a um assunto da matriz da ANPD. Provas,
// jurisprudência e caderno ficam. Roda dentro de normalizeStudies, então vale
// para dados locais e para os que chegam da nuvem; função declarada (hoistada)
// porque normalizeStudies roda no carregamento.
function anpdPurgeLegacy(state) {
  if (!state.anpd || state.anpd.legacyPurged) return state;
  state.tasks = state.tasks.filter((t) => t.anpdSubject || t.kind === "juris");
  const topicIds = new Set(state.tasks.map((t) => t.reviewTopicId).filter(Boolean));
  state.reviewTopics = state.reviewTopics.filter((t) => topicIds.has(t.id));
  const subjectIds = new Set(state.tasks.map((t) => t.subject));
  state.subjects = state.subjects.filter((s) => subjectIds.has(s.id));
  state.studyPlans = [];
  state.schedule = null;
  state.editalAnalysis = null;
  state.editalHistory = [];
  state.editalActiveId = "";
  state.anpd.legacyPurged = true;
  return state;
}
