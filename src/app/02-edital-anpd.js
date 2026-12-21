// ==================== Estudos · Edital ANPD ====================
// Conteúdo programático do Edital nº 1 - ANPD, de 18/12/2026 (DOU 21/12/2026),
// Cargo 2: Especialista em Regulação de Proteção de Dados, formação Direito
// (conhecimentos básicos + específicos). Banca Cebraspe.
//
// O texto do edital fica no código; no Firestore só vai o andamento de cada
// assunto, pelo id ("pd-2"). Se sair retificação, mude aqui e mantenha os ids.
const EDITAL_EXAM_DATE = "2027-04-18";
const EDITAL_LINK = "http://www.cebraspe.org.br/concursos/anpd_26";

// hours = peso da disciplina: horas sugeridas para a 1ª volta (estimativa; o
// edital só informa 50 itens básicos e 70 específicos). Editável em "Metas".
const EDITAL_DISCIPLINES = [
  { id: "pd", name: "Proteção de Dados Pessoais", block: "específicos", hours: 45, color: "#b0447a", subjects: [
    ["Aspectos gerais da LGPD", ["1.1 Origem e histórico da proteção de dados pessoais no Brasil", "1.2 Fundamentos da proteção de dados pessoais", "1.3 Âmbito de aplicação material, territorial e extraterritorial", "1.4 Hipóteses de inaplicabilidade e regimes especiais", "1.5 Dados anonimizados, pseudonimização e anonimização", "1.6 Ciclo de vida dos dados pessoais", "1.7 Princípios da LGPD"]],
    ["Hipóteses legais de tratamento", ["2.1 Aplicação, requisitos, limites e salvaguardas das hipóteses legais", "2.2 Tratamento de dados pessoais sensíveis"]],
    ["Direitos dos titulares", ["3.1 Exercício de direitos", "3.2 Confirmação da existência de tratamento", "3.3 Revisão de decisões automatizadas", "3.4 Requisições de titulares", "3.5 Requerimentos (denúncias e petições) apresentados à ANPD"]],
    ["Agentes de tratamento e responsabilização", ["4.1 Controlador, operador e controladoria conjunta", "4.2 Encarregado pelo tratamento de dados pessoais", "4.3 Resolução CD/ANPD nº 18/2024", "4.4 Tratamento irregular de dados pessoais", "4.5 Agente de tratamento de pequeno porte", "4.6 Resolução CD/ANPD nº 2/2022"]],
    ["Governança, prestação de contas e segurança", ["5.1 Accountability e responsabilização", "5.2 Registros das operações de tratamento", "5.3 Relatório de Impacto à Proteção de Dados Pessoais", "5.4 Medidas técnicas e administrativas de segurança", "5.5 Segurança desde a concepção e por padrão", "5.6 Incidentes de segurança", "5.7 Comunicação de incidentes", "5.8 Resolução CD/ANPD nº 15/2024"]],
    ["Transferência internacional de dados", ["6.1 Hipóteses autorizativas", "6.2 Nível adequado de proteção", "6.3 Cláusulas contratuais e garantias apropriadas", "6.4 Resolução CD/ANPD nº 19/2024"]],
    ["Proteção de dados pelo Poder Público", ["7.1 Regras aplicáveis ao tratamento pelo Poder Público", "7.2 Compartilhamento e uso compartilhado de dados", "7.3 Transparência e finalidade pública"]],
    ["Fiscalização e sanções administrativas", ["8.1 Fiscalização e Processo Administrativo Sancionador", "8.2 Medidas preventivas", "8.3 Infrações e sanções administrativas", "8.4 Dosimetria e individualização das sanções"]],
    ["Incidentes de segurança com dados pessoais", ["9.1 Conceito", "9.2 Avaliação de risco e dano relevante aos titulares", "9.3 Comunicação à ANPD e aos titulares", "9.4 Conteúdo, prazos e procedimentos de notificação", "9.5 Prevenção, mitigação e reversão", "9.6 Registro, documentação e acompanhamento"]],
    ["Tratamento de dados de crianças e adolescentes", []],
    ["Enunciado CD/ANPD nº 1/2023", []]
  ] },
  { id: "adm", name: "Direito Administrativo", block: "específicos", hours: 35, color: "#7b52ab", subjects: [
    ["Atos administrativos", ["1.1 Conceitos, requisitos, elementos, pressupostos e classificação", "1.2 Fato e ato administrativo", "1.3 Atos administrativos em espécie", "1.4 O silêncio no direito administrativo", "1.5 Cassação", "1.6 Revogação e anulação", "1.7 Processo administrativo", "1.8 Atos da administração e fatos administrativos", "1.9 Formação do ato: elementos e procedimento", "1.10 Validade, eficácia e autoexecutoriedade", "1.11 Atos simples, complexos e compostos", "1.12 Atos unilaterais, bilaterais e multilaterais", "1.13 Atos gerais e individuais", "1.14 Atos vinculados e discricionários", "1.15 Mérito e discricionariedade", "1.16 Ato inexistente", "1.17 Teoria das nulidades", "1.18 Atos nulos e anuláveis", "1.19 Vícios do ato administrativo", "1.20 Teoria dos motivos determinantes", "1.21 Revogação, anulação e convalidação"]],
    ["Controle e responsabilização da administração (administrativo, judicial e legislativo)", []],
    ["Agentes públicos", ["3.1 Espécies e classificação", "3.2 Cargo, emprego e função", "3.3 Provimento e vacância", "3.4 Responsabilidade civil, penal e administrativa"]],
    ["Regime jurídico-administrativo", ["4.1 Conceito", "4.2 Supremacia e indisponibilidade do interesse público", "4.3 Princípios expressos e implícitos", "4.4 Jurisprudência aplicada dos tribunais superiores"]],
    ["Agências reguladoras", []],
    ["Processo administrativo", []],
    ["Poderes e deveres da administração", ["7.1 Poder regulamentar", "7.2 Dever de agir", "7.3 Dever de eficiência", "7.4 Dever de probidade", "7.5 Dever de prestação de contas", "7.6 Uso e abuso do poder", "7.7 Jurisprudência aplicada dos tribunais superiores"]],
    ["Fiscalização e processo sancionador na ANPD (Resolução CD/ANPD nº 1/2021)", []],
    ["Dosimetria e aplicação de sanções (Resolução CD/ANPD nº 4/2023)", []]
  ] },
  { id: "eca", name: "Crianças e Adolescentes no Ambiente Digital", block: "específicos", hours: 28, color: "#c2577a", subjects: [
    ["ECA Digital (Lei 15.211/2025 e Decreto 12.880/2026): aspectos gerais", ["1.1 Origem e histórico no Brasil"]],
    ["Direitos de crianças e adolescentes no ambiente digital", ["2.1 Doutrina da proteção integral", "2.2 Fundamentos para o uso de produtos e serviços de TI", "2.3 Melhor interesse da criança e do adolescente", "2.4 Responsabilidade compartilhada (família, sociedade, empresas e Estado)", "2.5 Obrigações dos fornecedores de produto ou serviço de TI", "2.6 Direitos fundamentais no ambiente digital", "2.7 Participação, autonomia progressiva e autodeterminação"]],
    ["Desenvolvimento infantojuvenil e ambiente digital", ["3.1 Desenvolvimento cognitivo, emocional e comportamental", "3.2 Impactos do design de produtos e serviços digitais", "3.3 Riscos da coleta de dados, monitoramento e personalização"]],
    ["Medidas de proteção no ambiente digital", ["4.1 Produtos e serviços direcionados a crianças e adolescentes", "4.2 Produtos e serviços de acesso provável", "4.3 Identificação e classificação de riscos", "4.4 Avaliação, mitigação e monitoramento de riscos", "4.5 Abordagem baseada em risco"]],
    ["Verificação e aferição de idade", ["5.1 Estimativa de idade", "5.2 Inferência de idade", "5.3 Verificação de idade", "5.4 Credenciais etárias", "5.5 Limitações da autodeclaração", "5.6 Proporcionalidade e minimização de dados"]],
    ["Supervisão parental e autoridade parental", []],
    ["Publicidade digital e exploração comercial", ["7.1 Exploração da vulnerabilidade de crianças e adolescentes"]],
    ["Arquiteturas persuasivas e design manipulativo", ["8.1 Arquiteturas de escolha", "8.2 Uso excessivo, problemático e compulsivo", "8.3 Práticas manipulativas, enganosas ou coercitivas"]],
    ["Violências e riscos no ambiente digital", ["9.1 Aliciamento online", "9.2 Exploração e abuso sexual", "9.3 Assédio online", "9.4 Cyberbullying", "9.5 Conteúdos, produtos ou serviços proibidos ou impróprios"]],
    ["Inteligência artificial: risco à saúde e segurança de crianças e adolescentes", []]
  ] },
  { id: "const", name: "Direito Constitucional", block: "específicos", hours: 22, color: "#8a4f9e", subjects: [
    ["Noções gerais e ciclos constitucionais", ["1.1 Noções gerais, ciclos constitucionais"]],
    ["Classificações das constituições", []],
    ["Poder constituinte", ["3.1 Fundamentos", "3.2 Originário e derivado", "3.3 Reforma e revisão constitucionais", "3.4 Limitação do poder de revisão", "3.5 Emendas à Constituição", "3.6 Poder constituinte e revolução"]],
    ["Controle de constitucionalidade", ["4.1 Conceito e sistemas de controle", "4.2 Inconstitucionalidade por ação e por omissão", "4.3 Sistema brasileiro de controle", "4.4 ADPF", "4.5 Desconstitucionalização"]],
    ["Interpretação constitucional", []],
    ["Direitos e deveres fundamentais", ["6.1 Direitos individuais e coletivos", "6.2 Vida, liberdade, igualdade, segurança, propriedade, expressão, intimidade e proteção de dados", "6.3 Colisão, ponderação, limitação, proporcionalidade e razoabilidade"]],
    ["Administração pública na Constituição", ["7.1 Disposições gerais", "7.2 Servidores públicos"]],
    ["Finanças públicas e ordem econômica", ["8.1 Normas gerais", "8.2 Ordem econômica e financeira", "8.3 Princípios gerais da atividade econômica"]]
  ] },
  { id: "dig", name: "Direito Digital", block: "específicos", hours: 16, color: "#9c5fb5", subjects: [
    ["Introdução ao Direito Digital", ["1.1 A sociedade da tecnologia e informação", "1.2 O direito na sociedade atual", "1.3 Direito digital multi e interdisciplinar"]],
    ["Marco Civil da Internet", ["2.1 Fundamentos e princípios", "2.2 Direitos e garantias dos usuários", "2.3 Responsabilidade no Marco Civil", "2.4 Conteúdos gerados por terceiros", "2.5 Hipóteses especiais de responsabilização", "2.6 Interpretação constitucional do regime de responsabilidade", "2.7 Riscos sistêmicos em plataformas digitais", "2.8 Competências da ANPD no ambiente digital"]],
    ["Decretos 12.975/2026 e 12.976/2026", []],
    ["Direito digital no âmbito cível e consumerista", ["4.1 Intimidade, privacidade, honra e imagem", "4.2 Responsabilidade civil e novas relações digitais", "4.3 Consumidor e relações comerciais pela internet"]],
    ["Direito digital no campo processual", ["5.1 Processo eletrônico"]],
    ["Inteligência artificial", ["6.1 Dados pessoais em sistemas de IA: governança, transparência e riscos", "6.2 IA e proteção de crianças e adolescentes: recomendação, perfilamento e publicidade"]]
  ] },
  { id: "pt", name: "Língua Portuguesa", block: "básicos", hours: 18, color: "#d0668f", subjects: [
    ["Compreensão e interpretação de textos", []],
    ["Tipos e gêneros textuais", []],
    ["Ortografia oficial", []],
    ["Coesão textual", ["4.1 Referenciação, substituição, repetição e conectores", "4.2 Tempos e modos verbais"]],
    ["Estrutura morfossintática do período", ["5.1 Classes de palavras", "5.2 Coordenação", "5.3 Subordinação", "5.4 Pontuação", "5.5 Concordância verbal e nominal", "5.6 Regência verbal e nominal", "5.7 Crase", "5.8 Colocação dos pronomes átonos"]],
    ["Reescrita de frases e parágrafos", ["6.1 Significação das palavras", "6.2 Substituição de palavras ou trechos", "6.3 Reorganização de orações e períodos", "6.4 Gêneros e níveis de formalidade"]],
    ["Correspondência oficial (Manual de Redação da Presidência)", ["7.1 Aspectos gerais", "7.2 Finalidade dos expedientes", "7.3 Adequação da linguagem", "7.4 Adequação do formato"]]
  ] },
  { id: "etica", name: "Ética Pública e Responsabilidade Profissional", block: "básicos", hours: 6, color: "#a86b8f", subjects: [
    ["Decreto 1.171/1994: fundamentos da ética pública", ["1.1 Interesse público, dignidade, justiça, responsabilidade e conflitos de valores"]],
    ["Lei 8.112/1990: deveres profissionais", ["2.1 Imparcialidade, probidade, diligência, autonomia técnica e obediência hierárquica"]],
    ["Conflito de interesses e imparcialidade", ["3.1 Lei 12.813/2013, arts. 3º a 5º, 8º e 10", "3.2 Impedimento e suspeição (Lei 9.784/1999, arts. 18 a 21)"]]
  ] }
];

// Lista plana dos assuntos, na ordem do edital.
const EDITAL_SUBJECTS = EDITAL_DISCIPLINES.flatMap((d) => d.subjects.map(([name, subs], i) => ({
  id: d.id + "-" + (i + 1), disciplineId: d.id, number: i + 1, name,
  subs: subs.map((s) => ({ id: s.slice(0, s.indexOf(" ")), text: s }))
})));
const EDITAL_SUBJECT_BY_ID = new Map(EDITAL_SUBJECTS.map((s) => [s.id, s]));
const EDITAL_DISCIPLINE_BY_ID = new Map(EDITAL_DISCIPLINES.map((d) => [d.id, d]));

// Biblioteca antiga (seed da ANPD) -> assunto do edital, para a migração.
// O que não está aqui vai para a caixa "Triar".
const EDITAL_FROM_OLD_TOPIC = {
  "pd-lgpd-01": "pd-1", "pd-lgpd-02": "pd-1", "pd-lgpd-03": "pd-2", "pd-lgpd-04": "pd-2", "pd-lgpd-05": "pd-10",
  "pd-lgpd-06": "pd-1", "pd-lgpd-07": "pd-3", "pd-lgpd-08": "pd-7", "pd-lgpd-09": "pd-6", "pd-lgpd-10": "pd-4",
  "pd-lgpd-11": "pd-4", "pd-lgpd-12": "pd-4", "pd-lgpd-13": "pd-5", "pd-lgpd-14": "pd-8", "pd-lgpd-16": "pd-1",
  "pd-regs-01": "adm-8", "pd-regs-02": "pd-4", "pd-corr-01": "eca-2", "pd-corr-02": "dig-2",
  "pd-const-01": "const-6", "pd-const-02": "const-6", "reg-01": "adm-5",
  "adm-01": "adm-4", "adm-02": "adm-6", "adm-03": "adm-3", "adm-06": "etica-3",
  "const-01": "const-1", "const-02": "const-6", "const-03": "const-6", "const-05": "const-7", "const-09": "const-4", "const-10": "const-8",
  "si-01": "pd-5", "si-02": "pd-1", "si-03": "pd-9",
  "pt-01": "pt-1", "pt-02": "pt-6", "pt-03": "pt-5", "pt-04": "pt-4", "pt-05": "pt-5", "pt-06": "pt-5"
};
