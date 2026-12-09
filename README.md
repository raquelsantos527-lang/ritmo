# Ritmo

App pessoal (PWA) publicado em https://meuritmo.web.app e https://ritmo-fb9fe.web.app.

## Onde fica cada coisa

- `src/app/`: o código do app, um arquivo por módulo (01-base, 05-listas, 17-financas-tela...). **Edite aqui.**
- `public/`: o site publicado (index.html, styles.css, service-worker.js, manifest). O `public/app.js` é gerado a partir de `src/app/` por `npm run build`; não edite direto.
- `tests/`: testes que abrem o app num navegador simulado com uma nuvem falsa (troca de conta, gravação simultânea, ordem de carregamento, merge...).
- `supabase/functions/`: funções do servidor (previsão do tempo, lembretes push, Google Agenda).
- `supabase/sql/`: SQL aplicado à mão com `npx supabase db query --linked -f <arquivo>`.
- `firestore.rules`: regras do banco (dados em `users/{uid}/ritmo_state/{id}`).

## Publicar

1. `npm install` (uma vez) e `npm test`.
2. Suba `CACHE_VERSION` em `public/service-worker.js`.
3. `npx firebase deploy --only hosting --project ritmo-fb9fe` — antes de enviar, ele gera o app.js e roda os testes; se algum falhar, nada é publicado.
4. Funções: `npx supabase functions deploy <nome> --project-ref oosoumjvauxgwzrzbllw`

## Testar localmente

`npx serve public -l 5173` e abrir http://localhost:5173.

## Estudos: Biblioteca

Estudos é só a Biblioteca: disciplina › matéria › tópico › fontes, cronograma de blocos, registros e painel.

- Dados: documento 10 do Firestore (`users/{uid}/ritmo_state/10`), código em `src/app/02-estudos-dados-biblioteca.js` (dados), `16-biblioteca-logica.js` (regras), `16-biblioteca-tela.js` (telas) e `16-biblioteca-painel.js` (indicadores).
- Conteúdo inicial: `seeds/seed-biblioteca-anpd.json`, importado pela tela Estudos › Biblioteca › Importar JSON (junta por `id`, sem apagar nem duplicar).
- Regra dos 80%: o acerto vem do último registro com questões de cada tópico. Abaixo de 80%, o tópico ganha um reforço em 3 dias (no máximo 3 seguidos); depois disso, o bloco de revisões do modelo semanal puxa o tópico mais fraco. Ao bater 80%, os reforços saem.
- Um tópico novo por dia: no dia com dois blocos de "próximo tópico" no modelo, eles se alternam de semana em semana.
- No Hoje, os blocos de estudo com horário entram no bloco do dia em que o horário cai.
- Inglês e Programação saíram em dez/2026 (ficam arquivadas, com o histórico).
- O sistema anterior (assuntos com etapas, cronograma de 3 h, preparação ANPD, Provas e Caderno) saiu em dez/2026. Os documentos 4 (Estudos antigos) e 6 (Jurisprudência e provas) continuam na nuvem, intactos, e seguem em "Baixar meus dados" e nos backups diários como arquivados, como Saúde (3) e Treinos (8). Para ver o código antigo, volte o git para a v153.
