# Livre

App de celular para acompanhar o **dinheiro livre**: o que sobra depois das contas do mês.
Os gastos pequenos do dia a dia são registrados aqui; renda, contas fixas e parcelas vêm da
aba Finanças do Ritmo (só leitura).

- Dinheiro livre: períodos que você cria na aba Períodos, cada um com um valor e as datas de
  início e fim (escolhidas no calendário). O app divide o valor pelos dias. Os períodos não
  podem se sobrepor. O Ritmo (entradas, contas, sobra do mês) aparece só para consulta.
- Limite de hoje = o que sobrou do período até ontem ÷ dias que faltam nele (contando hoje).
- "Ajustar": você diz quanto tem de verdade e a diferença vira um gasto `ajuste: true`
  (gastos de antes do Livre), que reduz a sobra mas não conta como gasto do dia.
- VA e VR têm saldo próprio (créditos − gastos pagos com o vale, acumulando entre meses)
  e não mexem no dinheiro livre. A recarga cai no último dia útil do mês; o saldo é dividido
  por todos os dias até a próxima recarga, e a partir do dia da recarga o app pede o registro.

## Onde ficam os dados

Mesmo projeto Firebase e mesma conta do Ritmo:

- lê `users/{uid}/ritmo_state/2` (Finanças do Ritmo), nunca grava nele;
- grava em `users/{uid}/ritmo_state/livre` (`data.gastos.{id}`, `data.creditos.{id}` dos vales e `data.periodos.{id}` (valor, inicio, fim)), sempre com merge, uma chave por lançamento.

**Não use números para o Livre.** Até a 1.6 o Livre gravava em `ritmo_state/10`; o
Ritmo passou a usar o 10 para a Biblioteca de estudos (v151) e, como grava a seção
inteira, apagava os gastos. O Ritmo só usa ids numéricos, então `livre` não colide.
Na primeira abertura a 1.7 copia (só acrescenta) o que ainda for do Livre no doc 10
e marca `data.migracao.de10`; depois procura nos backups diários do Ritmo
(`ritmo_backups`, `rowId == 10`, só leitura) e oferece recuperar o que faltar
(`data.resgate` guarda a decisão). O Livre nunca grava no doc 10 nem nos backups.

## Comandos

- `npm install` (uma vez)
- `npm test`: testes do cálculo e da conexão com a nuvem (Firebase falso)
- `npm run demo`: abre no navegador com dados de exemplo (sem Firebase)
- `npm run dev`: abre no navegador conectado à sua conta
- `npm run android`: gera o app e abre o projeto no Android Studio

## Gerar o app Android (.apk)

Automação `.github/workflows/livre-apk.yml`:

- cada alteração em `livre/` enviada ao GitHub roda os testes e gera um `.apk` de
  teste, guardado só na página da execução (Actions), sem ir para Releases;
- para publicar: Actions → "Livre - gerar APK" → Run workflow. Publica
  "Livre X.Y" em **Releases** com o nome de versão de `package.json` (`version`),
  que precisa ser novo. No celular, baixe o `livre.apk` e abra.

Assinatura: os segredos do GitHub `LIVRE_KEYSTORE_B64` (a chave em base64) e
`LIVRE_KEYSTORE_SENHA`. Sem eles (escolha atual) a versão sai com uma chave de
teste descartável e, para atualizar, é preciso desinstalar a anterior e entrar de
novo; os dados ficam na nuvem. A chave nunca vai para o repositório; guarde uma
cópia do arquivo e da senha fora do GitHub (perder a chave obriga a desinstalar).
A 1.6 e anteriores foram assinadas com chaves de teste descartáveis: para ir delas
para a 1.7 é preciso desinstalar uma vez.

Pelo computador: `npm run android` abre o projeto no Android Studio.
O ícone vem de `assets/` (`npx @capacitor/assets generate --android`).
