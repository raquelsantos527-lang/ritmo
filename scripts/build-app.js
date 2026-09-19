// Gera public/app.js juntando src/app/*.js em ordem (01-, 02-, ...).
//
// O navegador continua recebendo um arquivo só, como antes: os módulos são
// scripts comuns que compartilham o mesmo escopo, então a ordem importa —
// código que roda ao carregar (as inicializações de estado, por exemplo) só
// pode usar o que vem antes dele ou no mesmo arquivo.
//
// Uso:
//   node scripts/build-app.js          gera public/app.js
//   node scripts/build-app.js --check  só confere se public/app.js está atualizado
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = path.join(__dirname, "..");
const srcDir = path.join(root, "src", "app");
const outFile = path.join(root, "public", "app.js");
const hashFile = path.join(__dirname, ".app-build-hash");
const HEADER = "// Arquivo gerado por scripts/build-app.js a partir de src/app/. Não edite aqui: edite src/app/ e rode `npm run build`.\n";

const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");

function build() {
  const files = fs.readdirSync(srcDir).filter((f) => /^\d{2}-.+\.js$/.test(f)).sort();
  if (!files.length) throw new Error("Nenhum módulo em src/app/");
  return HEADER + files.map((f) => fs.readFileSync(path.join(srcDir, f), "utf8")).join("");
}

const output = build();
const current = fs.existsSync(outFile) ? fs.readFileSync(outFile, "utf8") : null;

if (process.argv.includes("--check")) {
  if (current !== output) {
    console.error("public/app.js está desatualizado em relação a src/app/. Rode `npm run build`.");
    process.exit(1);
  }
  console.log("public/app.js está em dia com src/app/.");
  process.exit(0);
}

// Trava: se public/app.js mudou desde a última geração, alguém editou o
// arquivo gerado e essa alteração seria perdida.
if (current !== null && fs.existsSync(hashFile)) {
  const expected = fs.readFileSync(hashFile, "utf8").trim();
  if (sha(current) !== expected && current !== output) {
    console.error("public/app.js foi editado à mão desde a última geração. Leve a alteração para src/app/ antes de gerar de novo.");
    process.exit(1);
  }
}

fs.writeFileSync(outFile, output);
fs.writeFileSync(hashFile, sha(output) + "\n");
console.log(`public/app.js gerado a partir de ${fs.readdirSync(srcDir).filter((f) => f.endsWith(".js")).length} módulos.`);
