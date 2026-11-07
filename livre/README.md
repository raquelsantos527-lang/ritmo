# Livre

App de celular para acompanhar o **dinheiro livre**: o que sobra depois das contas do mês.
Os gastos pequenos do dia a dia são registrados aqui; renda, contas fixas e parcelas vêm da
aba Finanças do Ritmo (só leitura).

- Dinheiro livre do mês: o valor que você define na aba Contas (já sem as contas, somando outras
  receitas). A sobra pelo Ritmo (renda − contas − variáveis − parcelas) aparece só como referência,
  com um botão para usar esse valor.
- Mês: com duas entradas no Ritmo (campo `income2`), é o mês financeiro de lá (do 5º dia útil
  à véspera do 5º dia útil seguinte) e a renda é a soma das duas entradas. Sem `income2`, é o
  mês do calendário.
- Limite de hoje = o que sobrou até ontem ÷ dias que faltam no mês (contando hoje).
- Início do controle (`data.config.inicio`, aba Contas; padrão 20/11/2026): antes dele o
  Livre não calcula limite (só VA e VR); no mês do início, dias e gastos contam a partir dele.
- "Ajustar": você diz quanto tem de verdade e a diferença vira um gasto `ajuste: true`
  (gastos de antes do Livre), que reduz a sobra mas não conta como gasto do dia.
- VA e VR têm saldo próprio (créditos − gastos pagos com o vale, acumulando entre meses)
  e não mexem no dinheiro livre. A recarga cai no último dia útil do mês; o saldo é dividido
  por todos os dias até a próxima recarga, e a partir do dia da recarga o app pede o registro.

## Onde ficam os dados

Mesmo projeto Firebase e mesma conta do Ritmo:

- lê `users/{uid}/ritmo_state/2` (Finanças do Ritmo), nunca grava nele;
- grava em `users/{uid}/ritmo_state/10` (`data.gastos.{id}`, `data.creditos.{id}` dos vales e `data.meses.{AAAA-MM}`).

## Comandos

- `npm install` (uma vez)
- `npm test`: testes do cálculo
- `npm run demo`: abre no navegador com dados de exemplo (sem Firebase)
- `npm run dev`: abre no navegador conectado à sua conta
- `npm run android`: gera o app e abre o projeto no Android Studio

## Gerar o app Android (.apk)

Automático: cada alteração em `livre/` enviada ao GitHub roda a automação
`.github/workflows/livre-apk.yml`, que testa, gera o `livre.apk` e publica em
**Releases** (a mais nova fica marcada como *Latest*). No celular, baixe o
`livre.apk` e abra; as atualizações instalam por cima da versão anterior.

Assinatura: com os segredos do GitHub `LIVRE_KEYSTORE_B64` (a chave em base64) e
`LIVRE_KEYSTORE_SENHA`, todas as versões saem com a mesma chave e atualizam por cima.
Sem eles, a automação gera um .apk de teste: para atualizar, desinstale o anterior
(os dados ficam na conta do Ritmo). A chave nunca vai para o repositório.

Pelo computador: `npm run android` abre o projeto no Android Studio.
O ícone vem de `assets/` (`npx @capacitor/assets generate --android`).
