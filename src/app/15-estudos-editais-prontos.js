// ==================== Estudos · Editais prontos ====================
// Conteúdo programático dos editais que a usuária mandou (TCE-SP 2026,
// Transpetro 2026 e o PSS 2025 da ANPD), já separado por matéria e com a
// prioridade de cada tema. Entram como um edital salvo comum (aba Edital) e,
// quando há data, como prova agendada ligada a ele. A prioridade é uma
// estimativa pelo peso no edital e pelo histórico da banca.
const EDITAL_PACKS = [
  {
    id: "pack-tcesp-2026-direito",
    short: "TCE-SP",
    examName: "TCE-SP 2026 · Auditor de Controle Externo (Direito)",
    banca: "VUNESP",
    localSubject: "Leis estaduais de SP",
    exam: { name: "TCE-SP · Auditor de Controle Externo (Direito)", board: "VUNESP", date: "2026-10-11", time: "08:00", place: "São Paulo" },
    summary: "Prova em 11/10/2026. Manhã: 80 questões (20 de conhecimentos gerais e 60 específicas). Tarde: prova escrita com 2 estudos de caso, 4 horas. Todas as leis e a jurisprudência com as atualizações até a publicação do edital.",
    topics: [
      ["Língua Portuguesa", "Interpretação de texto, sinônimos e sentido das palavras", "alta", "Maior bloco dos conhecimentos gerais."],
      ["Língua Portuguesa", "Concordância, regência e crase", "alta", "Cobrança constante da VUNESP."],
      ["Língua Portuguesa", "Pontuação, colocação pronominal e classes de palavras", "media", ""],
      ["Raciocínio Lógico", "Proposições, conectivos, quantificadores e negação", "media", ""],
      ["Raciocínio Lógico", "Argumentação e sequências numéricas ou figurais", "baixa", ""],
      ["Ética Pública e Integridade", "Lei 12.813/2013: conflito de interesses e ética no serviço público", "media", ""],
      ["Ética Pública e Integridade", "Integridade e compliance: UNCAC e princípios da OCDE nas contratações", "baixa", ""],
      // Leis locais (estaduais de SP e normas do próprio TCE-SP), uma por assunto.
      ["Leis estaduais de SP", "LC estadual 709/1993: Lei Orgânica do TCE-SP", "alta", "Base do trabalho do auditor e do estudo de caso.",
        { k: ["Ler a LC 709/1993: competências, jurisdição e organização do Tribunal", "Ler a parte de julgamento de contas, sanções e recursos"], r: ["Mapa: tipos de processo, prazos e recursos"], s: ["Questões VUNESP sobre a Lei Orgânica do TCE-SP"] }],
      ["Leis estaduais de SP", "Regimento Interno do TCE-SP", "media", "",
        { k: ["Ler o Regimento Interno: composição, Tribunal Pleno, Câmaras e tramitação"], r: ["Resumo: o que é do Pleno e o que é das Câmaras"], s: ["Questões sobre o Regimento Interno"] }],
      ["Leis estaduais de SP", "Instruções nº 1/2024 do TCE-SP", "media", "",
        { k: ["Ler as Instruções nº 1/2024 do TCE-SP"], r: ["Tabela: o que cada órgão envia ao Tribunal e em que prazo"], s: ["Questões sobre as Instruções"] }],
      ["Leis estaduais de SP", "Lei estadual 10.261/1968: deveres, proibições e responsabilidades do servidor", "media", "Estatuto dos servidores públicos civis de SP.",
        { k: ["Ler os capítulos de deveres, proibições e responsabilidades da Lei 10.261/1968"], r: ["Lista: deveres × proibições × penalidades"], s: ["Questões sobre o Estatuto dos servidores de SP"] }],
      ["Leis estaduais de SP", "Decreto estadual 69.328/2025: Código de Ética da Administração de SP", "media", "",
        { k: ["Ler o Decreto 69.328/2025 (Código de Ética da Administração direta e autárquica)"], r: ["Resumo: deveres, vedações e comissões de ética"], s: ["Questões de ética pública"] }],
      ["Leis estaduais de SP", "Código de Ética do TCE-SP", "media", "",
        { k: ["Ler o Código de Ética do TCE-SP"], r: ["Comparar com o Código de Ética estadual: o que muda"], s: ["Questões de ética no TCE-SP"] }],
      ["Leis estaduais de SP", "Decreto estadual 67.683/2023: Plano Estadual de Promoção de Integridade", "baixa", "",
        { k: ["Ler o Decreto 67.683/2023"], r: ["Resumo: eixos e instrumentos do Plano de Integridade"], s: ["Questões de integridade e compliance"] }],
      ["Leis estaduais de SP", "Lei estadual 10.177/1998: processo administrativo em SP", "media", "Cobrada junto com a Lei federal 9.784/1999.",
        { k: ["Ler a Lei 10.177/1998 (processo administrativo estadual)"], r: ["Quadro comparativo: Lei 10.177/1998 × Lei 9.784/1999 (prazos, recursos, anulação)"], s: ["Questões de processo administrativo"] }],
      ["Leis estaduais de SP", "Constituição de SP: controle de constitucionalidade estadual e controle externo", "media", "",
        { k: ["Ler na Constituição de SP a fiscalização contábil e financeira e a ação direta no TJ-SP"], r: ["Resumo: legitimados, parâmetro e objeto da ADI estadual"], s: ["Questões de controle estadual e de controle externo em SP"] }],
      ["Direito Constitucional", "Sistemas de controle: arts. 70 a 75 da CF", "alta", ""],
      ["Direito Constitucional", "Controle de constitucionalidade: difuso e concentrado", "alta", ""],
      ["Direito Constitucional", "Fiscalização pelo Legislativo e Tribunais de Contas; MP de Contas", "alta", ""],
      ["Direito Constitucional", "Organização do Estado, repartição de competências e intervenção", "alta", ""],
      ["Direito Constitucional", "Administração Pública na CF: princípios, servidores, remuneração e previdência", "alta", ""],
      ["Direito Constitucional", "Processo legislativo e espécies normativas", "media", ""],
      ["Direito Constitucional", "Direitos fundamentais, remédios constitucionais e direitos políticos", "media", ""],
      ["Direito Constitucional", "Poder Executivo, Poder Judiciário, ordem social e ordem econômica", "baixa", ""],
      ["Direito Administrativo", "Licitações e contratos (Lei 14.133/2021) e controle prévio pelos Tribunais de Contas", "alta", "Tema central da fiscalização e do estudo de caso."],
      ["Direito Administrativo", "Terceiro setor: OS, OSCIP, MROSC, convênios e contratos de gestão", "alta", "Repasses ao terceiro setor são foco do TCE-SP."],
      ["Direito Administrativo", "Controle da Administração e responsabilidade civil do Estado", "alta", ""],
      ["Direito Administrativo", "Atos administrativos: elementos, vícios, convalidação, revogação e invalidação", "media", ""],
      ["Direito Administrativo", "Organização administrativa, estatais (Lei 13.303/2016) e consórcios públicos", "media", ""],
      ["Direito Administrativo", "Servidores públicos: concurso, estabilidade, regime disciplinar, PAD e aposentadoria", "media", ""],
      ["Direito Administrativo", "Concessões, permissões e PPPs (Leis 8.987/1995 e 11.079/2004)", "media", ""],
      ["Direito Administrativo", "Processo administrativo federal: Lei 9.784/1999", "media", ""],
      ["Direito Administrativo", "Lei Anticorrupção (12.846/2013) e responsabilidade de prefeitos (DL 201/1967)", "media", ""],
      ["Direito Administrativo", "LINDB, LAI e LGPD na Administração", "media", ""],
      ["Direito Administrativo", "Poderes administrativos, poder de polícia e sanções", "media", ""],
      ["Direito Administrativo", "Intervenção na propriedade, desapropriação e bens públicos", "baixa", ""],
      ["Direito Administrativo", "Serviços públicos: usuário (Lei 13.460/2017), SUS, educação e saneamento", "baixa", ""],
      ["Direito Financeiro", "LRF: despesa com pessoal, limites, metas fiscais e fim de mandato", "alta", ""],
      ["Direito Financeiro", "Lei 4.320/1964: receita, despesa, estágios, restos a pagar e créditos adicionais", "alta", ""],
      ["Direito Financeiro", "Orçamento: PPA, LDO, LOA, princípios e emendas parlamentares impositivas", "alta", ""],
      ["Direito Financeiro", "Controle interno e externo da execução orçamentária", "alta", ""],
      ["Direito Financeiro", "Precatórios: art. 100 da CF e arts. 33 e 97 do ADCT", "media", ""],
      ["Direito Financeiro", "Operações de crédito, dívida pública e transferências voluntárias", "media", ""],
      ["Direito Tributário", "Limitações ao poder de tributar e imunidades", "alta", ""],
      ["Direito Tributário", "Crédito tributário: lançamento, suspensão, extinção e exclusão", "alta", ""],
      ["Direito Tributário", "Obrigação e responsabilidade tributária", "media", ""],
      ["Direito Tributário", "Competência, espécies tributárias e repartição de receitas", "media", ""],
      ["Direito Tributário", "Administração tributária, dívida ativa e certidões", "baixa", ""],
      ["Direito Penal", "Crimes contra a Administração Pública (CP, arts. 312 a 337-A)", "alta", ""],
      ["Direito Penal", "Crimes contra as finanças públicas (CP, arts. 359-A a 359-H) e Lei 10.028", "alta", ""],
      ["Direito Civil e Empresarial", "Negócio jurídico, invalidade, prescrição e decadência", "media", ""],
      ["Direito Civil e Empresarial", "Contratos no Código Civil e boa-fé objetiva", "media", ""],
      ["Direito Civil e Empresarial", "Responsabilidade civil e teorias do dano", "media", ""],
      ["Direito Civil e Empresarial", "LC 95/1998: elaboração e redação das leis", "media", ""],
      ["Direito Civil e Empresarial", "Posse, propriedade, parcelamento do solo, Reurb e condomínios", "baixa", ""],
      ["Direito Civil e Empresarial", "Recuperação judicial, falência e LC 123/2006", "baixa", ""],
      ["Estudo de Caso", "Estudo de caso: estrutura da resposta e treino com casos de fiscalização", "alta", "Prova escrita eliminatória à tarde."]
    ]
  },
  {
    id: "pack-transpetro-2026-advocacia",
    short: "Transpetro",
    examName: "Transpetro 2026 · Profissional Nível Superior (Advocacia)",
    banca: "Cesgranrio",
    exam: { name: "Transpetro · Advocacia", board: "Cesgranrio", date: "2026-12-06", time: "", place: "" },
    summary: "Prova em 06/12/2026. 50 questões específicas, 10 de Língua Portuguesa e 10 de Língua Inglesa, mais 2 questões discursivas (10 pontos cada), no mesmo caderno.",
    topics: [
      ["Língua Portuguesa", "Compreensão de textos e coesão textual", "alta", "10 questões."],
      ["Língua Portuguesa", "Concordância, regência, crase, pontuação e colocação pronominal", "media", ""],
      ["Língua Inglesa", "Compreensão de texto em inglês", "alta", "10 questões; é eliminatória."],
      ["Direito Empresarial", "Sociedade anônima: ações, órgãos, acionista controlador, capital e dividendos", "alta", ""],
      ["Direito Empresarial", "Sociedade de economia mista, alienação de controle, grupos e reorganizações (fusão, cisão, incorporação)", "alta", ""],
      ["Direito Empresarial", "Falência e recuperação judicial e extrajudicial", "alta", ""],
      ["Direito Empresarial", "Teoria geral: empresário, estabelecimento, nome e sociedades", "media", ""],
      ["Direito Empresarial", "Títulos de crédito e contratos mercantis", "media", ""],
      ["Direito Empresarial", "Direito concorrencial (Lei 12.529/2011) e propriedade intelectual", "baixa", ""],
      ["Licitações e Contratações", "Lei 13.303/2016 (arts. 28 a 91): licitações e contratos das estatais", "alta", ""],
      ["Licitações e Contratações", "Dispensa, inexigibilidade, recursos e sanções nas estatais", "alta", ""],
      ["Licitações e Contratações", "Leis anticorrupção: Lei 12.846/2013, Decreto 11.129/2022, FCPA e UK Bribery Act", "alta", ""],
      ["Licitações e Contratações", "Conflito de interesses (Lei 12.813/2013) e nepotismo (Decreto 7.203/2010)", "media", ""],
      ["Licitações e Contratações", "LC 123/2006 (arts. 42 a 49) e Decreto 2.745/1998", "baixa", ""],
      ["Direito Administrativo", "ANP, Lei do Petróleo (9.478/1997), Petrobras e subsidiárias", "alta", ""],
      ["Direito Administrativo", "Estatais, administração indireta e princípios", "alta", ""],
      ["Direito Administrativo", "Atos administrativos: validade, revogação e anulação", "media", ""],
      ["Direito Administrativo", "Lei dos Portos (12.815/2013): arrendamento, autorização e OGMO", "media", ""],
      ["Direito Administrativo", "Controle da Administração, agentes públicos e responsabilidade", "media", ""],
      ["Direito Administrativo", "Desapropriação, bens públicos e intervenção na propriedade", "baixa", ""],
      ["Direito Civil", "Contratos: princípios, revisão, extinção e contratos em espécie", "alta", ""],
      ["Direito Civil", "Responsabilidade civil e desconsideração da personalidade jurídica", "alta", ""],
      ["Direito Civil", "Negócio jurídico, prescrição e decadência", "media", ""],
      ["Direito Civil", "Obrigações: pagamento, mora, inadimplemento e cessão", "media", ""],
      ["Direito Civil", "Direitos reais e garantias (hipoteca, penhor, alienação fiduciária)", "baixa", ""],
      ["Direito Ambiental", "Licenciamento ambiental, EIA e resoluções do CONAMA", "alta", ""],
      ["Direito Ambiental", "Responsabilidade ambiental civil, administrativa e penal (Lei 9.605/1998)", "alta", ""],
      ["Direito Ambiental", "Poluição por óleo (Lei 9.966/2000) e convenções (MARPOL, responsabilidade por óleo)", "alta", "Tema próprio do setor."],
      ["Direito Ambiental", "PNMA, SISNAMA e competências (LC 140/2011)", "media", ""],
      ["Direito Ambiental", "Código Florestal, SNUC, recursos hídricos, resíduos sólidos e clima", "baixa", ""],
      ["Direito Constitucional", "Ordem econômica, monopólio do petróleo e intervenção do Estado", "alta", ""],
      ["Direito Constitucional", "Controle de constitucionalidade", "media", ""],
      ["Direito Constitucional", "Direitos fundamentais e remédios constitucionais", "media", ""],
      ["Direito Constitucional", "Organização dos Poderes, orçamento e fiscalização", "baixa", ""],
      ["Direito Tributário", "Regimes do setor: REPETRO, REPENEC, REIDI, drawback e CIDE-Combustíveis", "alta", ""],
      ["Direito Tributário", "Crédito tributário, decadência e prescrição", "media", ""],
      ["Direito Tributário", "ICMS (CONFAZ e guerra fiscal), ISS e IR", "media", ""],
      ["Direito Tributário", "Processo tributário: execução fiscal, anulatória, MS e repetição de indébito", "media", ""],
      ["Direito Tributário", "Princípios, competência e responsabilidade tributária", "media", ""],
      ["Direito Processual Civil", "Recursos, precedentes e repercussão geral", "alta", ""],
      ["Direito Processual Civil", "Tutelas provisórias e procedimento comum", "media", ""],
      ["Direito Processual Civil", "Execução, execução fiscal e execução contra a Fazenda", "media", ""],
      ["Direito Processual Civil", "Ação civil pública, ação popular, improbidade e mandado de segurança", "media", ""],
      ["Direito Processual Civil", "Intervenção de terceiros, litisconsórcio e arbitragem", "baixa", ""],
      ["Direito Internacional e Marítimo", "Contratos internacionais, Incoterms e arbitragem internacional", "media", ""],
      ["Direito Internacional e Marítimo", "Direito marítimo e portuário: afretamento, Tribunal Marítimo e ANTAQ", "media", ""],
      ["Direito do Trabalho", "Terceirização e responsabilidade subsidiária", "alta", ""],
      ["Direito do Trabalho", "Reforma trabalhista (Lei 13.467/2017) e ADI 5.766", "alta", ""],
      ["Direito do Trabalho", "Lei 5.811/1972 (petroleiros) e Lei 7.064/1982 (trabalho no exterior)", "alta", "Legislação própria do setor."],
      ["Direito do Trabalho", "Jornada, intervalos, férias, remuneração e PLR", "media", ""],
      ["Direito do Trabalho", "Extinção do contrato, estabilidade e FGTS", "media", ""],
      ["Direito do Trabalho", "Direito coletivo: negociação, acordos e greve", "media", ""],
      ["Direito Processual do Trabalho", "Recursos, execução e responsabilidade subsidiária", "media", ""],
      ["Direito Processual do Trabalho", "Competência da Justiça do Trabalho e ações coletivas", "media", ""],
      ["Direito do Trabalho", "Meio ambiente do trabalho: NRs e CAT", "baixa", ""],
      ["Direito Penal", "Crimes contra a Administração Pública e crimes em licitações", "media", ""],
      ["Direito Penal", "Crimes ambientais, tributários e contra a ordem econômica", "media", ""],
      ["Direito Penal", "Parte geral: crime, tipicidade, ilicitude e concurso de pessoas", "baixa", ""],
      ["Discursiva", "Discursiva: resposta a caso prático", "alta", "2 questões de 10 pontos; eliminatória."]
    ]
  },
  {
    id: "pack-anpd-2025-base",
    short: "ANPD",
    examName: "ANPD · base de estudo (edital do PSS 2025)",
    banca: "IADES",
    exam: null,
    summary: "Base para o concurso previsto: edital do Processo Seletivo Simplificado 1/2025 (IADES). 50 questões: Português e Redação Oficial (8), Legislação Administrativa (8), Cidadania (4) e Conhecimentos Específicos (30, peso 2). O edital do concurso pode trazer outro conteúdo.",
    topics: [
      ["Proteção de Dados (LGPD)", "LGPD: conceitos, princípios e hipóteses legais de tratamento", "alta", "Núcleo dos conhecimentos específicos."],
      ["Proteção de Dados (LGPD)", "Direitos dos titulares e obrigações de controladores e operadores", "alta", ""],
      ["Proteção de Dados (LGPD)", "Encarregado, governança de privacidade e RIPD", "alta", ""],
      ["Proteção de Dados (LGPD)", "Incidentes de segurança e comunicação à ANPD e aos titulares", "alta", ""],
      ["Proteção de Dados (LGPD)", "Transferência internacional de dados e cláusulas-padrão", "alta", ""],
      ["Proteção de Dados (LGPD)", "Tratamento de dados pelo Poder Público", "alta", ""],
      ["Proteção de Dados (LGPD)", "Sanções, dosimetria e processo fiscalizatório e sancionador da ANPD", "alta", ""],
      ["Proteção de Dados (LGPD)", "Competências da ANPD, resoluções e guias orientativos", "alta", ""],
      ["Proteção de Dados (LGPD)", "Agentes de tratamento de pequeno porte", "media", ""],
      ["Proteção de Dados (LGPD)", "Marco Civil da Internet, LAI e CDC na interface com a LGPD", "media", ""],
      ["Regulação", "Teoria da regulação, captura e análise de impacto regulatório", "media", ""],
      ["Regulação", "Lei 13.460/2017: direitos dos usuários de serviços públicos", "baixa", ""],
      ["Segurança da Informação", "ISO/IEC 27001, 27002 e 29151, criptografia e resposta a incidentes", "media", ""],
      ["Segurança da Informação", "Gestão de riscos", "baixa", ""],
      ["Inteligência Artificial", "Inteligência artificial e proteção de dados pessoais", "media", ""],
      ["Políticas Públicas", "Ciclo de políticas públicas, indicadores e uso de evidências", "baixa", ""],
      ["Políticas Públicas", "Estatística básica e análise de dados", "baixa", ""],
      ["Língua Portuguesa", "Interpretação, reescrita e coesão", "media", ""],
      ["Língua Portuguesa", "Redação oficial (Manual da Presidência da República)", "media", ""],
      ["Legislação Administrativa", "Lei 9.784/1999 e Lei 8.112/1990", "media", ""],
      ["Legislação Administrativa", "Lei 14.133/2021 e Decretos 11.246/2022 e 10.024/2019", "media", ""],
      ["Cidadania", "CF, Títulos I e II", "baixa", ""],
      ["Cidadania", "Ética, integridade, assédio e discriminação no serviço público federal", "baixa", ""]
    ]
  }
];

// Etapas próprias de um tema (as leis locais têm "ler a lei seca", quadro e
// questões); os demais temas nascem com os itens padrão.
function editalTopicStages(title) {
  const key = normalizeSearchText(title);
  for (const pack of EDITAL_PACKS) {
    const topic = pack.topics.find((t) => t[4] && normalizeSearchText(t[1]) === key);
    if (topic) {
      const items = (list) => list.map((text) => ({ text, done: false }));
      return { conhecimento: items(topic[4].k), reconhecimento: items(topic[4].r), solidificacao: items(topic[4].s) };
    }
  }
  return defaultStudyStages();
}

// Atalho: só as leis locais do edital viram tarefas, sem escolher uma a uma.
function addEditalPackLocalLaws(packId) {
  const pack = EDITAL_PACKS.find((p) => p.id === packId && p.localSubject);
  if (!pack) return 0;
  const edital = addEditalPack(packId);
  let added = 0;
  edital.topics.forEach((t) => {
    if (t.subject !== pack.localSubject) return;
    if (!studyTopicExists(t.subject, t.title)) {
      studiesState.tasks.push({
        id: makeId(), title: t.title, subject: ensureStudySubject(t.subject), date: "", done: false,
        createdAt: Date.now(), planId: "", reviewTopicId: "", questions: [], stages: editalTopicStages(t.title)
      });
      added++;
    }
    t.added = true;
  });
  setActiveEdital(pack.id);
  editalSelectedTopics.clear();
  saveStudies();
  return added;
}

function editalPackAdded(pack) {
  return studiesState.editalHistory.some((h) => h.id === pack.id);
}

// Tópico que já existe como assunto (tarefa ou revisão) volta marcado como
// "já é tarefa", para não duplicar.
function studyTopicExists(subjectName, title) {
  const key = normalizeSearchText(title);
  const subjectId = studiesState.subjects.find((s) => s.name.toLowerCase() === subjectName.toLowerCase())?.id;
  return studiesState.tasks.some((t) => normalizeSearchText(t.title) === key && (!subjectId || t.subject === subjectId))
    || studiesState.reviewTopics.some((t) => normalizeSearchText(t.title) === key);
}

function addEditalPack(packId) {
  const pack = EDITAL_PACKS.find((p) => p.id === packId);
  if (!pack) return null;
  if (!editalPackAdded(pack)) {
    const analysis = normalizeEditalAnalysis({
      banca: pack.banca, examName: pack.examName, short: pack.short, summary: pack.summary, analyzedAt: Date.now(),
      topics: pack.topics.map(([subject, title, priority, reason]) => ({ subject, title, priority, reason, added: studyTopicExists(subject, title) }))
    });
    studiesState.editalHistory = [{ ...analysis, id: pack.id }, ...studiesState.editalHistory].slice(0, EDITAL_HISTORY_MAX);
  }
  setActiveEdital(pack.id);
  const active = activeEdital();
  editalSelectedTopics = new Set(active.topics.map((t, i) => (t.added || t.priority === "baixa" ? -1 : i)).filter((i) => i >= 0));
  if (pack.exam && !studyLibState.exams.some((e) => e.editalId === pack.id)) {
    studyLibState.exams.unshift({
      id: makeId(), status: "agendada", kind: "Prova oficial", ...pack.exam, editalId: pack.id,
      total: 0, correct: 0, wrong: 0, minutes: 0, cutoff: 0, cebraspe: false, subjects: [], notes: "", createdAt: Date.now()
    });
    studyLibState = normalizeStudyLib(studyLibState);
    saveStudyLib();
  }
  saveStudies();
  return active;
}

function renderEditalPacks() {
  const wrap = document.getElementById("editalPacks");
  if (!wrap) return;
  wrap.innerHTML =
    "<div class='edital-history-head'><h3>Editais prontos</h3><span>Temas já separados por matéria e prioridade</span></div>" +
    "<div class='edital-pack-list'>" +
    EDITAL_PACKS.map((pack) => {
      const added = editalPackAdded(pack);
      const high = pack.topics.filter((t) => t[2] === "alta").length;
      const when = pack.exam && pack.exam.date ? "prova em " + formatDate(pack.exam.date) : "sem data (base)";
      return "<div class='edital-pack'>" +
        "<div><strong>" + escapeHtml(pack.examName) + "</strong>" +
        "<small>" + escapeHtml([pack.banca, when, pack.topics.length + " temas", high + " de prioridade alta"].join(" · ")) + "</small></div>" +
        "<div class='edital-pack-actions'>" +
        (pack.localSubject ? "<button type='button' class='secondary-button' data-edital-pack-local='" + pack.id + "'>⚖️ Só as leis de SP como tarefas</button>" : "") +
        "<button type='button' class='" + (added ? "secondary-button" : "primary-button") + "' data-edital-pack='" + pack.id + "'>" + (added ? "Abrir" : "＋ Adicionar") + "</button>" +
        "</div>" +
        "</div>";
    }).join("") +
    "</div>";
  wrap.querySelectorAll("[data-edital-pack-local]").forEach((btn) => btn.addEventListener("click", () => {
    const added = addEditalPackLocalLaws(btn.dataset.editalPackLocal);
    renderEditalPanel();
    renderCalendar();
    showToast(added
      ? `${added} ${added === 1 ? "lei virou tarefa" : "leis viraram tarefas"} em "Leis estaduais de SP", com as 3 etapas.`
      : "As leis de SP já estavam nas suas tarefas.");
  }));
  wrap.querySelectorAll("[data-edital-pack]").forEach((btn) => btn.addEventListener("click", () => {
    const wasAdded = editalPackAdded(EDITAL_PACKS.find((p) => p.id === btn.dataset.editalPack));
    const active = addEditalPack(btn.dataset.editalPack);
    renderEditalPanel();
    document.getElementById("editalResult")?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (!wasAdded && active) showToast("Edital salvo. Os temas de prioridade alta e média já estão marcados: confira e toque em \"Adicionar selecionados\".");
  }));
}

// Selos de prova nos assuntos: título igual a um tema de edital salvo.
function editalTagIndex() {
  const index = new Map();
  studiesState.editalHistory.forEach((h) => {
    const label = h.short || h.banca || (h.examName || "").slice(0, 18);
    if (!label) return;
    h.topics.forEach((t) => {
      const key = normalizeSearchText(t.title);
      const list = index.get(key) || [];
      if (!list.some((x) => x.label === label)) list.push({ label, priority: t.priority, editalId: h.id });
      index.set(key, list);
    });
  });
  return index;
}
function editalTagsHtml(index, title) {
  const tags = index.get(normalizeSearchText(title)) || [];
  return tags.map((t) => `<span class="study-exam-tag${t.priority === "alta" ? " hot" : ""}">${t.priority === "alta" ? "🔥 " : ""}${escapeHtml(t.label)}</span>`).join("");
}
