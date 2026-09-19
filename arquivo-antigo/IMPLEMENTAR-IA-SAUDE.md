# Assistente de IA (Gemini) na aba Saúde — Ritmo

**Status: FUNCIONANDO.** ✅
A Edge Function `assistente-saude` está implantada no Supabase e respondendo com o
modelo **`gemini-3.6-flash`**. O front (SW v22) já está no ar.

A integração usa **Google Gemini**: a chave da API fica protegida **no servidor**
(Edge Function do Supabase), nunca no navegador.

---

## O que está configurado hoje

| Item | Valor |
|---|---|
| Edge Function | `assistente-saude` (implantada) |
| URL da função | `https://oosoumjvauxgwzrzbllw.supabase.co/functions/v1/assistente-saude` |
| Segredo `GEMINI_API_KEY` | definido |
| Segredo `GEMINI_MODEL` | `gemini-3.6-flash` |
| Segredo `APP_SECRET` | `ritmo-shoyu-2026-saude` (igual à constante `HEALTH_APP_SECRET` no app.js) |
| Dados de saúde | na tabela `ritmo_state`, linha `id = 3` (sincroniza entre dispositivos) |

---

## Como recriar do zero (se precisar)

Os arquivos do backend estão em:
- `supabase/functions/assistente-saude/index.ts` → função proxy p/ Gemini
- `supabase/config.toml` → config do projeto (CLI)

1. **Login** no CLI (abre o navegador):
   ```
   npx supabase login
   ```

2. **Vincular** o projeto:
   ```
   npx supabase link --project-ref oosoumjvauxgwzrzbllw
   ```

3. **Definir segredos**:
   ```
   npx supabase secrets set GEMINI_API_KEY=sua-chave-do-gemini
   npx supabase secrets set GEMINI_MODEL=gemini-3.6-flash
   npx supabase secrets set APP_SECRET=ritmo-shoyu-2026-saude
   ```
   > O `APP_SECRET` **precisa** ser `ritmo-shoyu-2026-saude` — é o mesmo valor que o
   > app envia no cabeçalho `x-app-secret` (constante `HEALTH_APP_SECRET` no app.js).

4. **Implantar** a função:
   ```
   npx supabase functions deploy assistente-saude --no-verify-jwt
   ```

---

## Notas / solução de problemas

- **502 com `detail`** → o erro aparece na resposta; costuma ser modelo inválido
  (ex.: `gemini-2.0-flash` está descontinuado) ou chave sem permissão.
- **401 Acesso negado** → o `x-app-secret` não bate com o `APP_SECRET`.
- **"Não consegui me conectar"** → a função não está no ar (rode o passo 4).

---

## O módulo Saúde (front, já no ar)

- Item **Saúde** (❤) na barra lateral.
- **Peso**: registrar e gráfico das últimas pesagens.
- **Calorias**: meta diária editável, anel de progresso, macros.
- **Alimentação**: registro rápido de refeições (nome + hora).
- **Chat com IA**: histórico local e chamada à Edge Function do Supabase.
- Sincronização multi-dispositivo via `ritmo_state` (linha `id = 3`).
