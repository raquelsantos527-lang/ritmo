// ==================== Estudos · Cursos da ANPD ====================
// Os oito cursos (artefatos do Claude) que o cronograma segue: blocos e aulas,
// na ordem de cada curso. O id da aula ("pd:1.1") é o que fica marcado como
// feito: não mude ids nem a ordem dos blocos.
// blocks: [nome curto, assuntos do edital em 02-edital-anpd.js, aulas]
// finals: quantos simulados gerais do curso entram na reta final.
// A ordem dos cursos desempata quem vem antes no dia.
const CURSOS_ANPD = [
  { id: "pd", name: "Proteção de Dados Pessoais", url: "https://claude.ai/artifact/6YC9uwtqkQ1GZjubsF5yRC", finals: 4, blocks: [
    ["Aspectos gerais", ["pd-1"], ["Origem e histórico no Brasil", "Objetivo e fundamentos", "Âmbito de aplicação", "Quando a LGPD não se aplica", "Anonimização e pseudonimização", "Ciclo de vida dos dados", "Princípios"]],
    ["Hipóteses legais", ["pd-2"], ["As dez hipóteses do art. 7º", "Consentimento", "Legítimo interesse", "Dados sensíveis: art. 11", "Saúde, pesquisa e dados públicos"]],
    ["Direitos do titular", ["pd-3"], ["O rol do art. 18", "Confirmação e acesso", "Requerimento, resposta e oposição", "Decisões automatizadas", "Petição e denúncia à ANPD"]],
    ["Agentes e encarregado", ["pd-4"], ["Controlador, operador e controladoria conjunta", "Encarregado: indicação", "Encarregado: atividades e conflito de interesse", "Tratamento irregular e responsabilidade civil", "Agente de pequeno porte: Resolução 2/2022"]],
    ["Governança e segurança", ["pd-5"], ["Prestação de contas e programa de governança", "Registro das operações e relatório de impacto", "Segurança desde a concepção e por padrão", "Incidentes: visão geral"]],
    ["Transferência internacional", ["pd-6"], ["Conceito e hipóteses do art. 33", "Nível adequado e a decisão sobre a União Europeia", "Cláusulas, normas corporativas e garantias", "Resolução 19: alcance, deveres e dados vindos de fora (arts. 1º a 9º)", "Resolução 19: adequação, cláusulas-padrão e transparência (arts. 10 a 20)", "Resolução 19: cláusulas específicas, normas globais e aprovação (arts. 21 a 34)"]],
    ["Poder Público", ["pd-7"], ["Regras gerais: arts. 23 a 25", "Compartilhamento: arts. 26 e 27", "Transparência e controle pela ANPD"]],
    ["Fiscalização e sanções", ["pd-8","adm-8","adm-9"], ["Fiscalização responsiva: Resolução 1/2021", "Processo administrativo sancionador", "As sanções do art. 52", "Dosimetria: Resolução 4/2023", "Resolução 1: prazos, ciência e interessados (arts. 1º a 14)", "Resolução 1: requerimentos, orientação e prevenção (arts. 15 a 36)", "Resolução 1: da apuração ao relatório (arts. 37 a 54)", "Resolução 1: decisão, recurso e revisão (arts. 55 a 69)", "Escolha da sanção: LGPD, arts. 52 a 54, e Resolução 4 (arts. 1º a 10)", "Resolução 4: a conta da multa simples (arts. 11 a 19)", "Resolução 4: multa diária e sanções não pecuniárias (arts. 16 a 26)"]],
    ["Incidentes", ["pd-9"], ["Conceito e avaliação de risco", "Comunicação à ANPD e aos titulares", "Registro, prevenção e processo de comunicação"]],
    ["Crianças e adolescentes", ["pd-10"], ["Art. 14: o melhor interesse"]],
    ["Enunciado nº 1", ["pd-11"], ["Enunciado nº 1: que base usar para crianças e adolescentes"]],
    ["A ANPD", [], ["Natureza, estrutura e diretoria", "Competências e atuação regulatória", "O CNPD", "Regimento Interno: Resolução 36/2026", "Regimento: finalidade, estrutura e vacância (arts. 1º a 6º)", "Regimento: Conselho, Presidente e Diretores (arts. 7º a 9º)", "Regimento: CNPD, seccionais e assessorias (arts. 10 a 19)", "Regimento: as seis superintendências (arts. 20 a 27)", "Regimento: quórum, relatoria e ad referendum (arts. 28 a 42)", "Regimento: reuniões, vista, circuito e prazos (arts. 43 a 71)", "Regimento: atos, delegação, recursos e transição (arts. 72 a 91)", "Art. 55-J, parte 1: proteger, normatizar e fiscalizar", "Art. 55-J, parte 2: educar, cooperar e administrar"]]
  ] },
  { id: "adm", name: "Direito Administrativo", url: "https://claude.ai/artifact/GGrRaGP3PxFy71QoqVU9nj", finals: 3, blocks: [
    ["Princípios", ["adm-4"], ["Conceito, objeto e fontes", "Regime jurídico-administrativo", "Princípios expressos: LIMPE", "Princípios implícitos e da Lei 9.784", "Princípios na jurisprudência do STF e do STJ"]],
    ["Ato", ["adm-1"], ["Fato, ato e atos da administração", "Conceito, elementos e formação", "Atributos, validade e eficácia", "Classificação dos atos", "Vinculação, discricionariedade e mérito", "Espécies, silêncio e ato inexistente"]],
    ["Nulidades", ["adm-1"], ["Vícios e teoria das nulidades", "Anulação, revogação e cassação", "Convalidação", "Decadência administrativa", "Motivos determinantes e LINDB"]],
    ["Agentes", ["adm-3"], ["Espécies de agentes, cargo, emprego e função", "Constituição: acesso, concurso e acumulação", "Constituição: estabilidade, greve, mandato e temas do STF", "Provimento, posse e vacância", "Remoção, vantagens, licenças e afastamentos", "Deveres, proibições e responsabilidades", "Penalidades e processo disciplinar", "Lei 8.112: indenizações, gratificações e adicionais (arts. 51 a 76-A)", "Lei 8.112: férias, substituição, concessões e afastamentos (arts. 38, 77 a 80 e 93 a 103)", "Lei 8.112: seguridade social do servidor (arts. 183 a 230)"]],
    ["Poderes", ["adm-7"], ["Poderes hierárquico e disciplinar", "Poder regulamentar", "Poder de polícia", "Deveres e abuso de poder"]],
    ["Organização", [], ["Centralização, descentralização e desconcentração", "Autarquias, agências e fundações", "Empresas públicas e sociedades de economia mista"]],
    ["Controle", ["adm-2"], ["Classificação e controle administrativo", "Controle legislativo e tribunais de contas", "Controle judicial", "Responsabilidade civil do Estado: regra geral", "Responsabilidade do Estado: omissão, atos típicos e prazos"]],
    ["Improbidade", [], ["Dolo, sujeitos e sucessão", "As três categorias de atos", "Sanções e medidas patrimoniais", "Ação, acordo e prescrição"]],
    ["Processo", ["adm-6"], ["Alcance, critérios, direitos e interessados", "Competência, delegação e avocação", "Impedimento, comunicação, prazos e instrução", "Motivação, decisão coordenada, recursos e revisão"]],
    ["LAI", [], ["Alcance, diretrizes e transparência ativa", "Pedido de acesso, prazos e recursos", "Classificação e reavaliação do sigilo", "Informações pessoais, responsabilidade e Decreto 7.845"]]
  ] },
  { id: "eca", name: "ECA Digital", url: "https://claude.ai/artifact/Cp8dD2ER5px21kjHhQxL9K", finals: 3, blocks: [
    ["Origem e âmbito", ["eca-1"], ["De onde veio o ECA Digital", "A quem a lei se aplica: direcionado e acesso provável", "Os conceitos do art. 2º"]],
    ["Direitos", ["eca-2"], ["Proteção integral e melhor interesse", "Os nove fundamentos do art. 4º", "Direitos, participação e autonomia progressiva", "Quem responde: família, empresas, sociedade e Estado"]],
    ["Desenvolvimento", ["eca-3"], ["Desenvolvimento cognitivo, emocional e comportamental", "Como o design afeta crianças e adolescentes", "Coleta de dados, monitoramento e personalização"]],
    ["Prevenção e riscos", ["eca-4"], ["Prevenção e padrão mais protetivo (arts. 6º a 8º)", "Direcionado e de acesso provável na prática", "Gestão e classificação de riscos"]],
    ["Aferição de idade", ["eca-5"], ["Aferição: um gênero, três mecanismos", "Quando a verificação é obrigatória", "Sinal de idade e credenciais etárias", "Proporcionalidade, minimização e o cronograma da ANPD"]],
    ["Supervisão parental", ["eca-6"], ["O que o fornecedor deve oferecer (arts. 16 a 18)", "Autoridade parental, contas vinculadas e monitoramento"]],
    ["Publicidade e jogos", ["eca-7"], ["Publicidade e exploração da vulnerabilidade", "Jogos eletrônicos e caixas de recompensa", "Redes sociais e influenciadores mirins"]],
    ["Design manipulativo", ["eca-8"], ["Arquiteturas de escolha e práticas manipulativas", "Uso excessivo, problemático e compulsivo"]],
    ["Violências", ["eca-9"], ["Aliciamento, exploração e abuso sexual", "Assédio on-line e cyberbullying", "Notificação e retirada de conteúdo (arts. 28 a 30)", "Conteúdo proibido, impróprio e inadequado"]],
    ["IA e crianças", ["eca-10"], ["IA conversacional: riscos e deveres", "Deepfakes, recomendação e a atuação da ANPD"]],
    ["Governança e sanções", [], ["Transparência e prestação de contas", "Governança: ANPD e demais autoridades", "Sanções do art. 35"]]
  ] },
  { id: "const", name: "Direito Constitucional", url: "https://claude.ai/artifact/NSCJ5cS2V17Vh7NFBMrrdn", finals: 3, blocks: [
    ["Noções gerais", ["const-1"], ["Conceito e sentidos de constituição", "Constitucionalismo e seus ciclos", "As constituições brasileiras", "Estrutura, elementos e eficácia das normas"]],
    ["Classificações", ["const-2"], ["Origem, forma, elaboração, extensão e conteúdo", "Estabilidade, finalidade e correspondência com a realidade"]],
    ["Poder constituinte", ["const-3"], ["Fundamentos e titularidade", "Poder constituinte originário", "Derivado, decorrente e difuso", "Reforma e revisão: diferenças", "Emendas: iniciativa, votação e circunstâncias", "Cláusulas pétreas e controle das emendas", "Poder constituinte e revolução"]],
    ["Controle", ["const-4"], ["Conceito, pressupostos e sistemas", "Tipos de inconstitucionalidade", "Omissão: ADO e mandado de injunção", "Sistema brasileiro e controle por momento", "Controle difuso", "ADI e ADC: objeto e legitimados", "Procedimento, decisão e efeitos", "ADPF", "Desconstitucionalização, recepção e repristinação"]],
    ["Interpretação", ["const-5"], ["Métodos de interpretação", "Princípios de interpretação", "Técnicas de decisão e mutação"]],
    ["Direitos fundamentais", ["const-6"], ["Teoria geral dos direitos fundamentais", "Titulares, aplicação imediata e tratados", "Vida e igualdade", "Liberdades: ação, crença, profissão, reunião e associação", "Liberdade de expressão", "Intimidade, domicílio e sigilos", "Proteção de dados pessoais na Constituição", "Propriedade e segurança jurídica", "Segurança e garantias penais e processuais", "Remédios constitucionais", "Limitação aos direitos fundamentais", "Colisão, ponderação e proporcionalidade"]],
    ["Administração pública", ["const-7"], ["Princípios, acesso a cargos e concurso", "Remuneração, teto e acumulação", "Parágrafos do art. 37", "Servidores: mandato, regime e remuneração", "Previdência do servidor e estabilidade"]],
    ["Finanças e economia", ["const-8"], ["Finanças públicas: normas gerais", "EC 143/2026: sustentabilidade dos orçamentos", "Princípios gerais da atividade econômica", "O Estado como empresário e como regulador", "Serviços públicos e concessões", "Recursos minerais, monopólios e economia digital", "Política urbana, agrária e sistema financeiro"]]
  ] },
  { id: "reg", name: "Regulação e Agências Reguladoras", url: "https://claude.ai/artifact/RwggZ1HYxfWAcD5XVUevRL", finals: 3, blocks: [
    ["Falhas de mercado", [], ["O Estado que regula", "Regulação econômica, social e seus instrumentos", "Externalidades, bens públicos e bens comuns", "Assimetria de informação e barreiras de entrada"]],
    ["Falhas de governo", [], ["Falhas de governo e captura", "Teorias da regulação", "Regulação, desregulação e re-regulação"]],
    ["Lei 13.848", [], ["Quem se submete e o que é natureza especial", "Processo decisório: motivação, AIR e reuniões", "Controle externo, relatório anual e ouvidoria", "Planos estratégico e de gestão anual", "Articulação com concorrência, consumidor e estados"]],
    ["Governança", [], ["Governança regulatória", "Estratégias: do comando à autorregulação", "Consenso, assimetria e sandbox"]],
    ["Agenda e participação", [], ["Agenda regulatória na lei", "Consulta e audiência públicas", "Monitorar e revisar a agenda: o caso da ANPD"]],
    ["AIR e ARR", [], ["AIR: conceito e quando se exige", "Dispensa de AIR", "Relatório de AIR e metodologias", "ARR: avaliar depois", "Métodos de avaliação de resultado"]],
    ["Responsiva", [], ["A teoria: Ayres e Braithwaite", "A responsividade na ANPD", "Limites, críticas e outros modelos"]],
    ["Agências", ["adm-5"], ["Histórico, conceito e características", "As entidades reguladoras federais", "Poder normativo e seus limites", "Controle das agências"]],
    ["Lei 9.986", ["adm-5"], ["Investidura e mandato", "Vedações, perda e quarentena", "Vacância, lista e substituição"]],
    ["Digital e IA", [], ["IA no processo regulatório: benefícios e casos", "IA: riscos, desafios e limites", "Novas demandas e infraestruturas de dados"]],
    ["LINDB", [], ["Decidir com consequências: arts. 20 a 22", "Transição, orientações da época e compromisso: arts. 23, 24, 26 e 27", "Responsabilidade do agente: art. 28", "Consulta pública e segurança jurídica: arts. 29 e 30"]],
    ["Liberdade Econômica", [], ["Alcance, princípios e direitos", "Liberação e aprovação tácita", "Abuso regulatório, fiscalização e contratos"]]
  ] },
  { id: "dig", name: "Direito Digital", url: "https://claude.ai/artifact/2bwUoNHh3xv1br5SsjMUjY", finals: 2, blocks: [
    ["Introdução", ["dig-1"], ["A sociedade da tecnologia e da informação", "O direito na sociedade atual", "Direito digital: multi e interdisciplinar"]],
    ["Direitos", ["dig-2"], ["Fundamentos, princípios e objetivos", "Conceitos que decidem a questão", "Direitos e garantias dos usuários", "Neutralidade de rede", "Guarda e fornecimento de registros", "Lei brasileira, sanções e segurança dos registros"]],
    ["Responsabilidade", ["dig-2"], ["O texto do Marco Civil: arts. 18 a 20", "Conteúdo íntimo e hipóteses especiais", "A tese do STF: regra geral e honra", "Presunção de culpa e dever de cuidado", "Deveres adicionais e efeitos da decisão"]],
    ["Decretos e ANPD", ["dig-2","dig-3"], ["Riscos sistêmicos em plataformas", "Decreto 12.975: deveres gerais e falha sistêmica", "Notificação e devido processo", "Anúncios, impulsionamento e publicidade", "Decreto 12.976: proteção de mulheres", "Os prazos: 2 horas, 6 horas e 24 horas", "A ANPD no Marco Civil"]],
    ["Cível e consumo", ["dig-4"], ["Intimidade, privacidade, honra e imagem", "Esquecimento e desindexação", "Responsabilidade civil e novas relações digitais", "Comércio eletrônico e arrependimento", "Marketplaces, publicidade e jurisprudência"]],
    ["Processo", ["dig-5"], ["Lei 11.419: a prática do ato", "Intimação e citação eletrônicas", "CPC, prova digital e IA no Judiciário"]],
    ["IA", ["dig-6"], ["Dados pessoais em sistemas de IA", "Governança, transparência e prestação de contas", "A ANPD e a regulação da IA", "Crianças: recomendação, perfilamento e publicidade", "Técnicas de influência e IA que conversa"]]
  ] },
  { id: "pt", name: "Língua Portuguesa", url: "https://claude.ai/artifact/BNRHwanNnHwdRYsgLEvojG", finals: 3, blocks: [
    ["Interpretação", ["pt-1"], ["Compreender e interpretar: o que está dito e o que se deduz", "As armadilhas de interpretação do Cebraspe", "Tese, argumentos e intenção do autor", "Texto literário e linguagem figurada", "Dados, notícias e textos normativos"]],
    ["Tipos e gêneros", ["pt-2"], ["Os tipos textuais", "Os gêneros textuais", "Vozes do texto e funções da linguagem"]],
    ["Ortografia", ["pt-3"], ["Acentuação gráfica", "Hífen", "Porquês, há e a, mal e mau, senão e se não", "Emprego de letras, formas variantes e maiúsculas"]],
    ["Coesão e verbos", ["pt-4"], ["Referenciação: quem retoma quem", "Substituição, repetição e elipse", "Pronomes relativos: que, quem, cujo, onde", "Conectores: o mapa dos sentidos", "“À medida que” e “na medida em que”", "Conectores que mudam de sentido", "Tempos do indicativo", "Subjuntivo, imperativo e correlação verbal", "Verbos que derrubam: ver, vir, pôr, ter, haver"]],
    ["Classes e período", ["pt-5"], ["Classes de palavras no contexto", "As funções do “que” e do “se”", "Termos da oração", "Coordenação", "Subordinadas substantivas", "Subordinadas adjetivas", "Subordinadas adverbiais e orações reduzidas"]],
    ["Pontuação", ["pt-5"], ["Vírgula dentro da oração", "Vírgula entre orações", "Quando a vírgula muda o sentido", "Dois-pontos, ponto e vírgula, travessão, parênteses e aspas"]],
    ["Concordância e crase", ["pt-5"], ["Concordância verbal: regra geral e sujeito composto", "Concordância verbal: casos que o Cebraspe repete", "Concordância nominal", "Regência verbal e nominal", "Crase: a regra e os casos obrigatórios", "Crase: proibida, facultativa e as pegadinhas", "Colocação dos pronomes átonos"]],
    ["Reescrita", ["pt-6"], ["Significação das palavras", "Substituição de palavras e trechos", "Voz verbal, orações reduzidas e nominalização", "Deslocar, juntar e separar períodos", "Níveis de formalidade e mudança de gênero", "Da reescrita à sua prova discursiva", "Discursiva: as regras e o plano da redação", "Discursiva: treino de redação, com modelo", "Discursiva: treino da situação-problema, com modelo"]],
    ["Redação oficial", ["pt-7"], ["Redação oficial: conceito e atributos", "Tratamento, vocativo e endereçamento", "O padrão ofício, parte por parte", "Formatação e apresentação", "Finalidade de cada expediente", "Linguagem adequada e Linguagem Simples"]]
  ] },
  { id: "etica", name: "Ética Pública", url: "https://claude.ai/artifact/H8FtjD9dY47si2E4S7Ancr", finals: 1, blocks: [
    ["Fundamentos", ["etica-1"], ["Ética e moral: dever, consequência e virtude", "Regras deontológicas (incisos I a XIII)", "Interesse público, dignidade, justiça e conflito de valores", "Deveres fundamentais (inciso XIV)", "Vedações (inciso XV)", "Comissão de Ética, censura e a Comissão da ANPD"]],
    ["Deveres", ["etica-2"], ["Os doze deveres do art. 116", "Obediência hierárquica, autonomia técnica e representação", "Uso adequado de informação e de recursos públicos", "Imparcialidade: parentes, empresa, intermediação e presentes", "Consequências do descumprimento"]],
    ["Conflito", ["etica-3"], ["Conceitos e alcance (arts. 3º e 10)", "Prevenir, consultar e independência do dano (art. 4º)", "Situações de conflito I a IV (art. 5º)", "Situações V a VII e o regime dos presentes", "CEP e CGU: competências e consulta (art. 8º)", "Complemento: quarentena, agenda e sanções"]],
    ["Impedimento", ["etica-3"], ["Impedimento (art. 18)", "Comunicar e abster-se (art. 19)", "Suspeição e recurso (arts. 20 e 21)", "Quadro final: qual norma se aplica"]]
  ] }
];
