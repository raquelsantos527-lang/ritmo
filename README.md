# Ritmo

App pessoal (PWA) publicado em https://meuritmo.web.app e https://ritmo-fb9fe.web.app.

## Onde fica cada coisa

- `public/`: o site publicado (index.html, app.js, styles.css, service-worker.js, manifest).
- `supabase/functions/`: funções do servidor (IA de estudos, previsão do tempo, lembretes push, Google Agenda).
- `supabase/sql/`: SQL aplicado à mão com `npx supabase db query --linked -f <arquivo>`.
- `firestore.rules`: regras do banco (dados em `users/{uid}/ritmo_state/{id}`).
- `arquivo-antigo/`: versões antigas (site de antes das contas, app desktop Electron, guias e scripts). Não é usado pelo site.

## Publicar

1. Suba `CACHE_VERSION` em `public/service-worker.js`.
2. `npx firebase deploy --only hosting --project ritmo-fb9fe`
3. Funções: `npx supabase functions deploy <nome> --project-ref oosoumjvauxgwzrzbllw`

## Testar localmente

`npx serve public -l 5173` e abrir http://localhost:5173.
