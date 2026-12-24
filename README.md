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

## Estudos

Meu dia · Cronograma · Edital (ANPD, Cargo 2) · Caderno de erros · Radar de concursos · Biblioteca.

- Dados: documento 12 do Firestore (`users/{uid}/ritmo_state/12`). Código em `src/app/02-edital-anpd.js` (edital), `02-estudos-dados.js` (dados), `16-estudos-logica.js` (regras) e `16-estudos-tela.js` (telas).
- Cronograma: distribui até a prova as aulas dos oito cursos listados em `src/app/02-cursos-anpd.js`. Só o que foi feito é gravado (`plan.done`); as datas são recalculadas (`16-estudos-cronograma.js`).
- O documento 10 (Biblioteca anterior) fica intacto e nos backups. Na primeira abertura, registros, andamento e fontes são copiados dele; fonte sem assunto correspondente vai para "Triar".
