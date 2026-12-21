const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, wait } = require("./helpers/load-app");

// Outro aparelho grava nos Estudos enquanto este está com algo em foco.
const subjectNames = (s) => Array.from(s.estState.materials, (m) => m.title).sort();
const material = (id, title) => ({ id, title });
function cloudFromOtherDevice(app, path, change) {
  const next = structuredClone(app.cloud.get(path));
  change(next.data);
  app.fb._silentSet(path, next);
  app.fb._notify(path);
}

test("sincronização: caixa de seleção marcada (em foco) não segura a mudança do outro aparelho", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const path = "users/A/ritmo_state/12";
    app.state.estState.materials.push(material("m1", "Penal"));
    app.state.saveEst();
    await wait(150);
    // Clicar numa caixa de seleção deixa o foco nela (no celular também).
    const box = app.document.createElement("input");
    box.type = "checkbox";
    app.document.body.appendChild(box);
    box.focus();
    cloudFromOtherDevice(app, path, (d) => d.materials.push(material("m2", "Civil")));
    await wait(200);
    assert.deepEqual(subjectNames(app.state), ["Civil", "Penal"], "a mudança do outro aparelho aparece");
  } finally {
    app.close();
  }
});

test("sincronização: gravar aqui enquanto a mudança do outro aparelho espera (digitando) não apaga a dela", async () => {
  const app = await loadApp();
  try {
    await app.login("A");
    const path = "users/A/ritmo_state/12";
    app.state.estState.materials.push(material("m1", "Penal"));
    app.state.saveEst();
    await wait(150);
    const field = app.document.createElement("input");
    field.type = "text";
    app.document.body.appendChild(field);
    field.focus();
    // O celular cria "Civil"; este aparelho está digitando, então a tela espera...
    cloudFromOtherDevice(app, path, (d) => d.materials.push(material("m2", "Civil")));
    await wait(100);
    // ...e grava outra mudança daqui nesse meio-tempo.
    app.state.estState.materials.push(material("m3", "Tributário"));
    app.state.saveEst();
    await wait(200);
    const inCloud = Array.from(app.cloud.get(path).data.materials, (m) => m.title).sort();
    assert.deepEqual(inCloud, ["Civil", "Penal", "Tributário"], "a nuvem fica com as duas mudanças");
    field.blur();
    await wait(1500);
    assert.deepEqual(subjectNames(app.state), ["Civil", "Penal", "Tributário"], "a tela também");
  } finally {
    app.close();
  }
});
