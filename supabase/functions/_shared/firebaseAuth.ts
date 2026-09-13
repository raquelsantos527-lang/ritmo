// Verificação do login do Ritmo (Firebase Auth) dentro das Edge Functions.
//
// O app manda o "ID token" do usuário logado no cabeçalho `x-firebase-token`.
// Aqui conferimos a assinatura com as chaves públicas do Google e se o token
// foi emitido para o projeto do Ritmo. Assim só quem está logado no app
// consegue usar as funções — sem segredo fixo escrito no código do site.
import { createRemoteJWKSet, jwtVerify } from "https://deno.land/x/jose@v5.9.6/index.ts";

const FIREBASE_PROJECT_ID = Deno.env.get("FIREBASE_PROJECT_ID") || "ritmo-fb9fe";

const JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"),
);

export const AUTH_HEADERS = "authorization, x-client-info, apikey, content-type, x-firebase-token";

export type FirebaseUser = { uid: string; email?: string };

export async function verifyFirebaseRequest(req: Request): Promise<FirebaseUser | null> {
  const token = req.headers.get("x-firebase-token") || "";
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
      audience: FIREBASE_PROJECT_ID,
      algorithms: ["RS256"],
    });
    if (!payload.sub) return null;
    return { uid: payload.sub, email: typeof payload.email === "string" ? payload.email : undefined };
  } catch (error) {
    console.warn("Token do Firebase recusado:", error instanceof Error ? error.message : error);
    return null;
  }
}
