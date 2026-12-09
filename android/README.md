# Ritmo para Android (APK)

O APK é um "Trusted Web Activity" (TWA): um app Android que abre https://meuritmo.web.app
em tela cheia, usando o Chrome do celular. Ele não tem código próprio; tudo continua vindo do site.

- Pacote: `app.web.meuritmo.twa`
- Configuração usada para gerar: `twa-manifest.json` (formato do Bubblewrap)
- Ícones: `icon-512.png` e `maskable-512.png` (gerados a partir de `icon.html`)
- Verificação de domínio: `public/.well-known/assetlinks.json` (precisa estar publicado
  no hosting para o app abrir sem a barra de endereço)

## Chave de assinatura
A chave (`ritmo-android.keystore`) e a senha NÃO ficam neste repositório.
Ficam nos arquivos do projeto Ritmo no Claude (`android/chave/`) e devem ter uma cópia
no cofre de senhas. Sem essa chave não é possível atualizar o app instalado nem publicar
na Google Play com o mesmo pacote.

Impressão digital SHA-256 do certificado:
EB:EA:77:81:0B:02:81:0F:0F:63:8A:21:E0:B6:BD:2D:48:7D:D9:87:10:5B:6D:FA:55:57:34:AD:51:DA:DD:87

## Gerar uma nova versão
1. Coloque a keystore nesta pasta e aumente `appVersionCode` (e `appVersion`) no `twa-manifest.json`.
2. `npx @bubblewrap/cli update` e depois `npx @bubblewrap/cli build` (pede a senha da chave).
