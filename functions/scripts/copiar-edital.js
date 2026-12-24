// Copia os nomes do edital da ANPD do app (src/app/02-edital-anpd.js) para
// functions/edital.json. No Firestore só fica o id de cada assunto ("pd-2");
// o nome está no código do app. A função não enxerga a pasta src/ depois de
// publicada, então este script roda antes dos testes e de cada deploy e gera
// uma cópia só com o que o conector precisa: id e nome.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const origem = path.join(__dirname, "..", "..", "src", "app", "02-edital-anpd.js");
const destino = path.join(__dirname, "..", "edital.json");

const codigo = fs.readFileSync(origem, "utf8");
// O arquivo do app declara constantes soltas (não é um módulo). Rodamos o
// texto numa caixa isolada e pedimos de volta só as duas que interessam.
const { EDITAL_DISCIPLINES, EDITAL_EXAM_DATE } = vm.runInNewContext(
  codigo + "\n;({ EDITAL_DISCIPLINES, EDITAL_EXAM_DATE })",
  {},
  { filename: "02-edital-anpd.js" }
);

const edital = {
  examDate: EDITAL_EXAM_DATE,
  disciplines: EDITAL_DISCIPLINES.map((d) => ({ id: d.id, name: d.name })),
  subjects: EDITAL_DISCIPLINES.flatMap((d) =>
    d.subjects.map(([name], i) => ({ id: d.id + "-" + (i + 1), disciplineId: d.id, name }))
  )
};

fs.writeFileSync(destino, JSON.stringify(edital, null, 2) + "\n");
console.log(`edital.json: ${edital.subjects.length} assuntos em ${edital.disciplines.length} disciplinas`);
