// Dados de exemplo no formato dos documentos do Ritmo, com dados sensíveis
// de propósito (CPF, cartão, e-mail, senha) para provar que não saem.
process.env.TZ = "America/Sao_Paulo";

// "Agora" fixo: quinta, 24/12/2026, 14:00 em Brasília.
const AGORA = new Date(2026, 11, 24, 14, 0);
const ms = (y, m, d, h = 9) => new Date(y, m - 1, d, h).getTime();

const SENSIVEIS = ["123.456.789-00", "4111 1111 1111 1111", "maria@exemplo.com", "minhaSenha123", "chave-pix-cpf", "(35) 99999-1234", "id-secreto", "Lj9#k2"];

function dadosDeExemplo() {
  return {
    tarefas: {
      tasks: [
        { id: "id-secreto", title: "Ligar para o banco", date: "2026-12-24", time: "09:00", bucket: "Hoje", notes: "Levar comprovante\nconta 12345-6 ag 0001", done: false, repeat: "none" },
        { id: "t2", title: "Faxina", date: "2026-12-26", time: "", bucket: "Caixa de entrada", notes: "", done: false, repeat: "none" },
        { id: "t3", title: "Comprar presente", date: "", bucket: "Amanhã", notes: "", done: false },
        { id: "t4", title: "Renovar seguro", date: "2026-12-20", bucket: "Caixa de entrada", done: false },
        { id: "t5", title: "Organizar armário", date: "", bucket: "Casa", done: false },
        { id: "t6", title: "Consulta", date: "2027-01-10", time: "15:30", bucket: "Caixa de entrada", done: false },
        { id: "t7", title: "Trocar senha do e-mail", date: "", bucket: "Caixa de entrada", notes: "senha: minhaSenha123", done: false },
        { id: "t8", title: "Pagar boleto antigo", date: "2026-12-23", bucket: "Feito!", done: true, completedAt: ms(2026, 12, 23) },
        // Hábito "Alongar": feito em 20, 21, 22 e 24 (hoje); aberto amanhã.
        ...[20, 21, 22, 24].map((d) => ({ id: "a" + d, title: "Alongar", date: `2026-12-${d}`, repeat: "daily", done: true, completedAt: ms(2026, 12, d), bucket: "Feito!" })),
        { id: "a25", title: "Alongar", date: "2026-12-25", repeat: "daily", done: false, bucket: "Caixa de entrada" },
        // Hábito "Ler 20 páginas": última vez em 22 (concluída com atraso, contou no dia 22); hoje ainda aberto.
        { id: "l1", title: "Ler 20 páginas", date: "2026-12-21", repeat: "daily", done: true, completedAt: ms(2026, 12, 22), bucket: "Feito!" },
        { id: "l2", title: "Ler 20 páginas", date: "2026-12-24", repeat: "daily", done: false, bucket: "Hoje" },
        // Hábito abandonado há meses: não aparece.
        { id: "x1", title: "Meditar", date: "2026-08-01", repeat: "daily", done: true, completedAt: ms(2026, 8, 1), bucket: "Feito!" }
      ],
      user_buckets: [{ name: "Casa", icon: "🏠" }],
      preferences: { morningSummary: "07:00" }
    },
    listas: {
      version: 1,
      items: [
        { id: "i1", list: "mercado", name: "café", qty: "", done: false, order: 1 },
        { id: "i2", list: "mercado", name: "leite", qty: "2", done: false, order: 2 },
        { id: "i3", list: "mercado", name: "pão", done: true, order: 3 },
        { id: "i4", list: "resolver", name: "Renovar a CNH", remindOn: "2026-12-27", remindAt: "10:00", done: false },
        { id: "i5", list: "resolver", name: "Mandar CPF 123.456.789-00 para o RH", done: false }
      ]
    },
    estudos: {
      examDate: "2027-04-18",
      subjects: [
        { id: "pd-1", status: "revisado", reviews: [{ id: "r1", days: 1, due: "2026-12-20", done: "2026-12-20" }] },
        { id: "pd-2", status: "estudado", reviews: [{ id: "r1", days: 1, due: "2026-12-23", done: "" }, { id: "r7", days: 7, due: "2026-12-29", done: "" }] },
        { id: "pd-3", status: "estudado", reviews: [{ id: "r1", days: 1, due: "2026-12-24", done: "" }] },
        { id: "pd-4", status: "andamento", reviews: [] }
      ],
      sessions: [
        { id: "s1", date: "2026-12-22", minutes: 120, questions: 40, correct: 30 },
        { id: "s2", date: "2026-12-24", minutes: 80, questions: 20, correct: 18 },
        { id: "s3", date: "2026-12-10", minutes: 300, questions: 0, correct: 0 }
      ],
      errors: [
        { id: "e1", statement: "x", due: "2026-12-24", stage: 1 },
        { id: "e2", statement: "y", due: "2026-12-30", stage: 0 },
        { id: "e3", statement: "z", due: "2026-12-01", stage: 3 }
      ],
      contests: [
        { id: "anpd", name: "ANPD · Especialista em Regulação (Direito)", status: "edital", dates: [
          { id: "anpd-ini", label: "Abrem as inscrições", date: "2026-12-28" },
          { id: "anpd-prova", label: "Provas objetivas e discursiva", date: "2027-04-18" }
        ] },
        { id: "agu", name: "AGU", status: "previsto", dates: [] }
      ],
      materials: [{ id: "m1", title: "Aula 1", archived: false }, { id: "m2", title: "Velha", archived: true }]
    },
    financas: {
      months: [
        {
          key: "2026-12", income: 5000, income2: 3000, move12: 200,
          fixed: [
            { id: "f1", name: "Luz", value: 180, paid: false, dueDay: 10, seriesId: "id-secreto" },
            { id: "f2", name: "Aluguel", value: 1500, paid: false, dueDay: 5 },
            { id: "f3", name: "Internet", value: 100, paid: true, dueDay: 15 }
          ],
          variable: [
            { id: "v1", name: "Supermercado", value: 640, category: "Mercado" },
            { id: "v2", name: "Uber", value: 45.5, category: "Transporte", entrada: 2 },
            { id: "v3", name: "Presente", value: 120, category: "" }
          ],
          goals: ["Não pedir delivery"],
          checklist: [{ id: "c1", title: "Pagar IPVA", done: true }, { id: "c2", title: "Rever plano do celular", done: false }],
          description: "Cartão 4111 1111 1111 1111 vence dia 15"
        },
        { key: "2026-11", income: 5000, income2: 3000, fixed: [{ name: "Luz", value: 170 }], variable: [{ name: "Mercado", value: 700 }] }
      ],
      budgets: { Mercado: 800, Lazer: 300 },
      debts: [
        { id: "d1", name: "Empréstimo pessoal", creditor: "Banco X", kind: "Empréstimo", balance: 4000, installment: 350, installmentsTotal: 24, installmentsPaid: 8, dueDay: 15, payments: [] },
        { id: "d2", name: "Antiga", kind: "Outro", balance: 0, closedAt: "2026-10-01" }
      ],
      investments: {
        emergency: { id: "emergency", name: "Reserva de emergência", enabled: true, target: 10000, saved: 3000, monthly: 500, institution: "Nubank", modality: "CDB", notes: "senha do app Lj9#k2" },
        challenge: { id: "challenge", name: "Desafio Itaú", enabled: false, saved: 0 },
        reserves: [{ id: "r1", name: "Viagem", enabled: true, target: 4000, saved: 1000 }],
        goals: [{ id: "g1", title: "Viagem para Salvador", value: 4000, investmentId: "r1", deadline: "2027-07" }]
      },
      payees: [
        { id: "p1", kind: "conta", name: "Cemig", service: "Luz", value: 180, dueDay: 10, pix: "chave-pix-cpf", phone: "(35) 99999-1234", pay: "agência 1234 conta 98765-4", notes: "maria@exemplo.com", active: true }
      ]
    }
  };
}

module.exports = { AGORA, SENSIVEIS, dadosDeExemplo };
