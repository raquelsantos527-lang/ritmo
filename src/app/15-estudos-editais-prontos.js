// ==================== Estudos · Editais prontos ====================
// Conteúdo programático dos editais: Transpetro 2026 (o que a usuária mandou)
// e os simulados de ANPD (a partir do PSS 2025) e AGU (concursos de
// 2022/2023), com os temas comuns escritos do mesmo jeito para o cronograma
// mesclado juntar (o do TCE-SP saiu em out/2026),
// já separados por matéria e com a prioridade de cada tema. Entram como um
// edital salvo comum (Provas › Editais) e,
// quando há data, como prova agendada ligada a ele. A prioridade é uma
// estimativa pelo peso no edital e pelo histórico da banca.
const EDITAL_PACKS = [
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
    id: "pack-anpd-2027-simulado",
    short: "ANPD",
    examName: "ANPD 2027 · Especialista em Regulação (edital simulado)",
    banca: "Cebraspe (simulado)",
    exam: { name: "ANPD · Especialista (simulado)", board: "Cebraspe (simulado)", date: "2027-04-18", time: "", place: "" },
    summary: "Edital simulado em out/2026, a partir do PSS 2025 (IADES), da transformação da ANPD em agência reguladora e dos editais recentes de agências federais. Formato estimado: 120 itens certo/errado (50 de conhecimentos gerais e 70 de específicos) e uma discursiva. Banca e data são palpites: troque quando o edital real sair.",
    topics: [
      ["Proteção de Dados (LGPD)", "LGPD: fundamentos, princípios e conceitos", "alta", "Núcleo dos conhecimentos específicos."],
      ["Proteção de Dados (LGPD)", "Hipóteses legais de tratamento, dados sensíveis e dados de crianças e adolescentes", "alta", ""],
      ["Proteção de Dados (LGPD)", "Direitos dos titulares", "alta", ""],
      ["Proteção de Dados (LGPD)", "Controlador, operador e encarregado (Resolução CD/ANPD 18/2024)", "alta", ""],
      ["Proteção de Dados (LGPD)", "Segurança e comunicação de incidentes (Resolução CD/ANPD 15/2024)", "alta", ""],
      ["Proteção de Dados (LGPD)", "Transferência internacional e cláusulas-padrão (Resolução CD/ANPD 19/2024)", "alta", ""],
      ["Proteção de Dados (LGPD)", "Fiscalização, processo sancionador e dosimetria (Resoluções CD/ANPD 1/2021 e 4/2023)", "alta", ""],
      ["Proteção de Dados (LGPD)", "Tratamento pelo Poder Público e compartilhamento de dados (ADI 6.387 e ADI 6.649)", "alta", ""],
      ["Proteção de Dados (LGPD)", "ECA Digital (Lei 15.211/2025): crianças e adolescentes em ambiente digital", "alta", "Tema novo e ligado à ANPD."],
      ["Proteção de Dados (LGPD)", "RIPD, governança e privacidade desde a concepção", "media", ""],
      ["Proteção de Dados (LGPD)", "Agentes de tratamento de pequeno porte (Resolução CD/ANPD 2/2022)", "media", ""],
      ["Proteção de Dados (LGPD)", "Agenda regulatória e guias orientativos da ANPD", "media", ""],
      ["Proteção de Dados (LGPD)", "Marco Civil da Internet, LAI, CDC e Cadastro Positivo na interface com a LGPD", "media", ""],
      ["Proteção de Dados (LGPD)", "Jurisprudência do STF e do STJ sobre dados pessoais", "media", ""],
      ["Proteção de Dados (LGPD)", "GDPR e Convenção 108+ em comparação com a LGPD", "baixa", ""],
      ["Regulação", "Lei Geral das Agências Reguladoras (Lei 13.848/2019)", "alta", ""],
      ["Regulação", "ANPD como agência reguladora: estrutura, Conselho Diretor e CNPD", "alta", ""],
      ["Regulação", "AIR e ARR (Decreto 10.411/2020) e Lei de Liberdade Econômica (Lei 13.874/2019)", "alta", ""],
      ["Regulação", "Teoria da regulação: falhas de mercado, captura e regulação responsiva", "media", ""],
      ["Tecnologia e Segurança", "Segurança da informação: ISO 27001, 27002 e 27701, criptografia e anonimização", "alta", ""],
      ["Tecnologia e Segurança", "IA e dados pessoais: decisões automatizadas (art. 20), PL 2.338/2023 e sandbox regulatório", "alta", ""],
      ["Tecnologia e Segurança", "Noções de TI: bancos de dados, computação em nuvem, cookies e rastreamento", "media", ""],
      ["Tecnologia e Segurança", "Ciência de dados e estatística descritiva", "baixa", ""],
      ["Direito Constitucional", "Direitos fundamentais e proteção de dados como direito fundamental (EC 115/2022)", "alta", ""],
      ["Direito Administrativo", "Processo administrativo federal (Lei 9.784/1999)", "alta", ""],
      ["Direito Constitucional", "Administração Pública na Constituição (arts. 37 a 41)", "media", ""],
      ["Direito Administrativo", "Atos, poderes, agentes públicos e Lei 8.112/1990", "media", ""],
      ["Língua Portuguesa", "Interpretação, reescrita e coesão no estilo Cebraspe", "media", ""],
      ["Língua Inglesa", "Compreensão de textos técnicos em inglês", "media", ""],
      ["Direito Administrativo", "Licitações e contratos (Lei 14.133/2021)", "baixa", ""],
      ["Direito Administrativo", "Improbidade administrativa (Lei 8.429/1992)", "baixa", ""],
      ["Língua Portuguesa", "Redação oficial (Manual da Presidência da República)", "baixa", ""],
      ["Raciocínio Lógico", "Proposições, conectivos e equivalências lógicas", "baixa", ""],
      ["Ética no Serviço Público", "Ética e integridade no serviço público federal", "baixa", ""],
      ["Discursiva", "Discursiva: estudo de caso sobre tratamento de dados ou incidente", "alta", "Treino semanal."]
    ]
  },
  {
    id: "pack-agu-2026-simulado",
    short: "AGU",
    examName: "AGU 2026/2027 · Carreiras jurídicas: Advogado da União, PGFN, Procurador Federal e Procurador do BC (edital simulado)",
    banca: "Cebraspe (simulado)",
    exam: { name: "AGU · Carreiras jurídicas (simulado)", board: "Cebraspe (simulado)", date: "2027-03-07", time: "", place: "" },
    summary: "Edital simulado em out/2026 a partir dos concursos de 2022/2023 (Cebraspe) das carreiras da AGU e do último de Procurador do Banco Central. Concurso autorizado com 170 vagas (previsão: 50 Advogado da União, 50 PGFN, 50 Procurador Federal e 20 Procurador do BC) e edital esperado até o fim de 2026. Formato estimado: objetiva certo/errado, depois discursiva (peça e questões) e oral. Banca e data são palpites: troque quando o edital real sair.",
    topics: [
      ["Legislação da AGU", "Lei Orgânica da AGU (LC 73/1993), PGF (Lei 10.480/2002) e PGFN", "alta", "Cai em todas as carreiras."],
      ["Direito Constitucional", "Controle de constitucionalidade", "alta", ""],
      ["Direito Constitucional", "Organização dos Poderes e funções essenciais à Justiça", "alta", "AGU (art. 131) e Ministério Público."],
      ["Direito Constitucional", "Direitos e garantias fundamentais e remédios constitucionais", "alta", ""],
      ["Direito Constitucional", "Organização do Estado e repartição de competências", "alta", ""],
      ["Direito Constitucional", "Administração Pública na Constituição (arts. 37 a 41)", "media", ""],
      ["Direito Constitucional", "Ordem econômica, financeira e Sistema Financeiro Nacional", "media", "Procurador do BC."],
      ["Direito Administrativo", "Licitações e contratos (Lei 14.133/2021)", "alta", ""],
      ["Direito Administrativo", "Responsabilidade civil do Estado", "alta", ""],
      ["Direito Administrativo", "Improbidade administrativa (Lei 8.429/1992)", "alta", ""],
      ["Direito Administrativo", "Processo administrativo federal (Lei 9.784/1999)", "alta", ""],
      ["Direito Administrativo", "Atos, poderes, agentes públicos e Lei 8.112/1990", "media", ""],
      ["Direito Administrativo", "Serviços públicos, concessões e PPP", "media", ""],
      ["Direito Administrativo", "Intervenção do Estado na propriedade e desapropriação", "media", ""],
      ["Direito Administrativo", "Controle da Administração e TCU", "media", ""],
      ["Direito Tributário", "Sistema tributário nacional, limitações ao poder de tributar e imunidades", "alta", ""],
      ["Direito Tributário", "Obrigação e crédito tributário, lançamento, prescrição e decadência", "alta", ""],
      ["Direito Tributário", "Execução fiscal (Lei 6.830/1980), dívida ativa e transação tributária", "alta", "PGFN."],
      ["Direito Tributário", "Reforma tributária (EC 132/2023 e LC 214/2025): IBS, CBS e Imposto Seletivo", "alta", "Tema novo."],
      ["Direito Tributário", "Tributos federais em espécie e contribuições sociais", "media", ""],
      ["Direito Financeiro", "Orçamento público, LRF e precatórios", "media", ""],
      ["Direito Econômico", "Defesa da concorrência (Lei 12.529/2011) e regulação bancária", "media", "Procurador do BC."],
      ["Direito Civil", "Parte geral: negócio jurídico, prescrição e decadência", "media", ""],
      ["Direito Civil", "Obrigações, contratos e responsabilidade civil", "media", ""],
      ["Direito Civil", "Bens públicos, posse e propriedade", "baixa", ""],
      ["Direito Processual Civil", "Fazenda Pública em juízo: prerrogativas, prazos e remessa necessária", "alta", ""],
      ["Direito Processual Civil", "Precedentes, IRDR e recursos nos tribunais superiores", "alta", ""],
      ["Direito Processual Civil", "Tutela provisória e execução contra a Fazenda Pública (precatórios e RPV)", "alta", ""],
      ["Direito Processual Civil", "Ações coletivas: ação civil pública, ação popular e mandado de segurança", "alta", ""],
      ["Direito Processual Civil", "Juizados Especiais Federais e da Fazenda Pública", "media", ""],
      ["Direito Previdenciário", "Seguridade social e benefícios do RGPS", "alta", "Procurador Federal (INSS)."],
      ["Direito Previdenciário", "Previdência dos servidores públicos (EC 103/2019)", "media", ""],
      ["Direito do Trabalho", "Terceirização, responsabilidade da Administração e processo do trabalho", "media", ""],
      ["Direito Penal", "Crimes contra a Administração Pública", "media", ""],
      ["Direito Penal", "Lavagem de dinheiro e crimes contra o sistema financeiro e a ordem tributária", "baixa", ""],
      ["Direito Internacional", "Tratados, imunidade de jurisdição e cooperação jurídica internacional", "media", ""],
      ["Direito Ambiental", "Competências, licenciamento e responsabilidade ambiental", "media", ""],
      ["Direito Empresarial", "Recuperação judicial e falência: créditos públicos", "baixa", ""],
      ["Direitos Humanos", "Sistema interamericano e controle de convencionalidade", "baixa", ""],
      ["Discursiva", "Discursiva: parecer ou peça judicial da Fazenda Pública", "alta", "Treino semanal: a 2ª fase é peça e questões."]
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
        "<button type='button' class='" + (added ? "secondary-button" : "primary-button") + "' data-edital-pack='" + pack.id + "'>" + (added ? "Abrir" : "＋ Adicionar") + "</button>" +
        "</div>" +
        "</div>";
    }).join("") +
    "</div>";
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
    h.topics.forEach((t) => [t.title, t.aka].filter(Boolean).forEach((title) => {
      const key = normalizeSearchText(title);
      const list = index.get(key) || [];
      if (!list.some((x) => x.label === label)) list.push({ label, priority: t.priority, editalId: h.id });
      index.set(key, list);
    }));
  });
  return index;
}
function editalTagsHtml(index, title) {
  const tags = index.get(normalizeSearchText(title)) || [];
  return tags.map((t) => `<span class="study-exam-tag${t.priority === "alta" ? " hot" : ""}">${t.priority === "alta" ? "🔥 " : ""}${escapeHtml(t.label)}</span>`).join("");
}
