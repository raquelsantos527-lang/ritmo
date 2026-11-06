import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

// `npm run demo` (ou `vite build --mode demo`) troca a conexão com o Firebase
// por dados de exemplo guardados no próprio navegador.
export default defineConfig(({ mode }) => ({
  base: "./",
  resolve: {
    alias: {
      "@nuvem": fileURLToPath(new URL(mode === "demo" ? "./src/nuvem-demo.js" : "./src/nuvem.js", import.meta.url))
    }
  },
  build: {
    outDir: mode === "demo" ? "dist-demo" : "dist",
    // O Firebase sozinho passa de 600 kB; num app instalado isso não pesa.
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { codeSplitting: false } }
  }
}));
