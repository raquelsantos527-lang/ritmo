// Copia os nomes do edital da ANPD do app (src/app/02-edital-anpd.js) para o
// conector (supabase/functions/ritmo-conector/edital.mjs). No Firestore só
// fica o id de cada assunto ("pd-2"); o nome está no código do app, e a
// função do Supabase só enxerga a própria pasta. Por isso a cópia fica no git.
//
//   npm run conector:edital          gera/atualiza a cópia
//   (o teste tests/conector-resumo.test.js falha se a cópia ficar velha)
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ORIGEM = path.join(__dirname, "..", "src", "app", "02-edital-anpd.js");
const DESTINO = path.join(__dirname, "..", "supabase", "functions", "ritmo-conector", "edital.mjs");

function montarEdital() {
  const codigo = fs.readFileSync(ORIGEM, "utf8");
  // O arquivo do app declara constantes soltas (não é um módulo). Rodamos o
  // texto numa caixa isolada e pedimos de volta só as duas que interessam.
  const { EDITAL_DISCIPLINES, EDITAL_EXAM_DATE } = vm.runInNewContext(
    codigo + "\n;({ EDITAL_DISCIPLINES, EDITAL_EXAM_DATE })",
    {},
    { filename: "02-edital-anpd.js" }
  );
  const edital = {
    examDate: EDITAL_EXAM_DATE,
    subjects: EDITAL_DISCIPLINES.flatMap((d) => d.subjects.map(([name], i) => ({ id: d.id + "-" + (i + 1), name })))
  };
  return "// Gerado por scripts/copiar-edital-conector.js a partir de src/app/02-edital-anpd.js.\n" +
    "// Não edite à mão: rode `npm run conector:edital`.\n" +
    "export default " + JSON.stringify(edital, null, 2) + ";\n";
}

if (require.main === module) {
  fs.writeFileSync(DESTINO, montarEdital());
  console.log("edital.mjs atualizado.");
}

module.exports = { montarEdital, DESTINO };
