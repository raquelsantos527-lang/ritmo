# Livre

App de celular para acompanhar o **dinheiro livre**: o que sobra depois das contas do mês.
Os gastos pequenos do dia a dia são registrados aqui; renda, contas fixas e parcelas vêm da
aba Finanças do Ritmo (só leitura).

- Dinheiro livre do mês = renda − contas fixas − parcelas − o que você quer guardar.
- Limite de hoje = o que sobrou até ontem ÷ dias que faltam (contando hoje).

## Onde ficam os dados

Mesmo projeto Firebase e mesma conta do Ritmo:

- lê `users/{uid}/ritmo_state/2` (Finanças do Ritmo), nunca grava nele;
- grava em `users/{uid}/ritmo_state/10` (`data.gastos.{id}` e `data.meses.{AAAA-MM}`).

## Comandos

- `npm install` (uma vez)
- `npm test`: testes do cálculo
- `npm run demo`: abre no navegador com dados de exemplo (sem Firebase)
- `npm run dev`: abre no navegador conectado à sua conta
- `npm run android`: gera o app e abre o projeto no Android Studio
