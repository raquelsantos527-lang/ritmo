# Ritmo

App pessoal (PWA) publicado em https://meuritmo.web.app e https://ritmo-fb9fe.web.app.

## Onde fica cada coisa

- `src/app/`: o código do app, um arquivo por módulo (01-base, 05-beleza, 17-financas-tela...). **Edite aqui.**
- `public/`: o site publicado (index.html, styles.css, service-worker.js, manifest). O `public/app.js` é gerado a partir de `src/app/` por `npm run build`; não edite direto.
- `tests/`: testes que abrem o app num navegador simulado com uma nuvem falsa (troca de conta, gravação simultânea, ordem de carregamento, merge...).
- `supabase/functions/`: funções do servidor (IA de estudos, previsão do tempo, lembretes push, Google Agenda).
- `supabase/sql/`: SQL aplicado à mão com `npx supabase db query --linked -f <arquivo>`.
- `firestore.rules`: regras do banco (dados em `users/{uid}/ritmo_state/{id}`).
- `arquivo-antigo/`: versões antigas (site de antes das contas, app desktop Electron, guias e scripts). Não é usado pelo site.

## Publicar

1. `npm install` (uma vez) e `npm test`.
2. Suba `CACHE_VERSION` em `public/service-worker.js`.
3. `npx firebase deploy --only hosting --project ritmo-fb9fe` — antes de enviar, ele gera o app.js e roda os testes; se algum falhar, nada é publicado.
4. Funções: `npx supabase functions deploy <nome> --project-ref oosoumjvauxgwzrzbllw`

## Testar localmente

`npx serve public -l 5173` e abrir http://localhost:5173.

## Biblioteca de estudos (v151)

Núcleo novo de Estudos: disciplina › matéria › tópico › fontes, cronograma de blocos, registros e painel.

- Dados: documento 10 do Firestore (`users/{uid}/ritmo_state/10`), código em `src/app/02-estudos-dados-biblioteca.js` (dados), `16-biblioteca-logica.js` (regras), `16-biblioteca-tela.js` (telas) e `16-biblioteca-painel.js` (indicadores).
- Conteúdo inicial: `seeds/seed-biblioteca-anpd.json`, importado pela tela Estudos › Biblioteca › Importar JSON (junta por `id`, sem apagar nem duplicar).
- Abas antigas (preparação ANPD, Provas, Caderno) continuam em Estudos › Anteriores, sem alteração nos dados.
- Para reverter: restaurar o backup do dia em Backups (o doc 10 é novo, os docs antigos não foram alterados) ou voltar o código para a v150.
