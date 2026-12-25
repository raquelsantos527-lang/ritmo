// ==================== Estudos · Cronograma ====================
// Distribui as aulas dos oito cursos (02-cursos-anpd.js) até a prova.
//
// As datas não são gravadas: só o que foi feito (estState.plan.done). O resto é
// recalculado a partir de hoje, então atrasar ou adiantar não exige remarcar.
//   1ª volta: aulas intercaladas e o simulado de cada bloco concluído; a vaga que
//   sobrar na revisão adianta a 2ª volta de blocos já vistos há duas semanas;
//   2ª volta: letra da lei e simulado de cada bloco, de novo;
//   reta final (14 dias): simulados gerais e discursivas, mais o que faltar da
//   2ª volta no tempo que sobrar; na véspera, só revisão.
// O tempo por dia e os dias sem estudo vêm de "Metas".
const PLAN_SLOT = 30;           // aula, simulado de bloco, segunda volta
const PLAN_LONG = 60;           // simulado geral, discursiva completa
const PLAN_ERRORS = 30;         // revisão diária dos erros nos cursos
const PLAN_FINAL_DAYS = 14;
const PLAN_GAP = 14;            // dias entre o simulado do bloco e a segunda volta adiantada
const PLAN_ESSAYS = 4;          // discursivas completas na reta final

const PLAN_COURSES = CURSOS_ANPD.map((c) => ({
  ...c,
  blocks: c.blocks.map(([name, subjects, lessons], i) => ({ n: i + 1, name, subjects, lessons: lessons.map((title, j) => ({ id: `${c.id}:${i + 1}.${j + 1}`, code: `${i + 1}.${j + 1}`, title })) }))
}));
// Todas as atividades possíveis, pelo id gravado em plan.done.
const PLAN_ITEMS = new Map();
PLAN_COURSES.forEach((c) => {
  c.blocks.forEach((b) => {
    b.lessons.forEach((l) => PLAN_ITEMS.set(l.id, { id: l.id, type: "aula", minutes: PLAN_SLOT, course: c, block: b, label: `Aula ${l.code}: ${l.title}` }));
    PLAN_ITEMS.set(`${c.id}:s${b.n}`, { id: `${c.id}:s${b.n}`, type: "simulado", minutes: PLAN_SLOT, course: c, block: b, label: `Simulado do bloco ${b.n}: ${b.name}` });
    PLAN_ITEMS.set(`${c.id}:v${b.n}`, { id: `${c.id}:v${b.n}`, type: "volta", minutes: PLAN_SLOT, course: c, block: b, label: `Segunda volta do bloco ${b.n}: ${b.name}` });
  });
  for (let n = 1; n <= c.finals; n++) PLAN_ITEMS.set(`${c.id}:g${n}`, { id: `${c.id}:g${n}`, type: "geral", minutes: PLAN_LONG, course: c, label: `Simulado geral ${n}, com 40 itens` });
});
for (let n = 1; n <= PLAN_ESSAYS; n++) PLAN_ITEMS.set(`disc:${n}`, { id: `disc:${n}`, type: "discursiva", minutes: PLAN_LONG, label: `Discursiva completa ${n}, com tempo marcado` });
// Treino curto, um por semana na 1ª volta (id pela segunda-feira da semana).
function planItem(id) {
  if (PLAN_ITEMS.has(id)) return PLAN_ITEMS.get(id);
  return /^disc:\d{4}-\d{2}-\d{2}$/.test(id) ? { id, type: "discursiva", minutes: PLAN_SLOT, label: "Treino de discursiva: roteiro e um parágrafo" } : null;
}

// Minutos do dia: conteúdo novo e revisão (já sem os erros).
function planBudget(iso) {
  const s = estState.settings;
  if (s.restDays.includes(dateOfIsoSafe(iso).getDay())) return null;
  const total = estIsLongDay(iso) ? s.longMinutes : s.newMinutes + s.reviewMinutes;
  const share = s.newMinutes + s.reviewMinutes ? s.newMinutes / (s.newMinutes + s.reviewMinutes) : 1;
  const fresh = Math.floor((total * share) / PLAN_SLOT);
  const rest = Math.max(0, total - fresh * PLAN_SLOT);
  const errors = Math.min(PLAN_ERRORS, rest);
  return { total, errors, fresh, extra: Math.floor((rest - errors) / PLAN_SLOT) };
}

// Aulas alternando as matérias: a próxima é sempre a do curso mais atrasado em
// proporção, sem repetir matéria no dia enquanto houver outra.
function planBuild(iso) {
  const now = iso || today();
  const first = estState.plan.start > now ? estState.plan.start : now;
  const exam = estState.examDate;
  const eve = addDaysIso(exam, -1);
  const finalStart = addDaysIso(exam, -PLAN_FINAL_DAYS);
  // O que foi feito hoje continua na lista de hoje, marcado.
  const doneToday = new Set(estState.plan.done.filter((x) => first === now && x.date >= now).map((x) => x.id));
  const gone = new Set(estState.plan.done.map((x) => x.id).filter((id) => !doneToday.has(id)));

  const courses = PLAN_COURSES.map((c) => {
    const lessons = c.blocks.flatMap((b) => b.lessons.map((l) => l.id));
    return { c, lessons, taken: lessons.filter((id) => gone.has(id)).length };
  });
  const queue = (kind) => {
    // Um bloco de cada matéria por vez, na ordem dos cursos.
    const out = [];
    for (let i = 0; i < 20; i++) PLAN_COURSES.forEach((c) => { const id = `${c.id}:${kind}${i + 1}`; if (PLAN_ITEMS.has(id) && !gone.has(id)) out.push(id); });
    return out;
  };
  const seconds = queue("v");
  const finals = [];
  const generals = queue("g");
  const essays = Array.from({ length: PLAN_ESSAYS }, (_, i) => `disc:${i + 1}`).filter((id) => !gone.has(id));
  const step = Math.max(1, Math.ceil(generals.length / Math.max(1, essays.length)));
  generals.forEach((id, i) => { finals.push(id); if ((i + 1) % step === 0 && essays.length) finals.push(essays.shift()); });
  finals.push(...essays);

  const use = (id, items) => { gone.add(id); items.push(planItem(id)); };
  const nextLesson = (used) => {
    const open = courses.filter((x) => x.taken < x.lessons.length);
    const pool = open.filter((x) => !used.has(x.c.id));
    return (pool.length ? pool : open).sort((a, b) => (a.taken + 0.5) / a.lessons.length - (b.taken + 0.5) / b.lessons.length)[0];
  };
  const nextSim = () => {
    for (const c of PLAN_COURSES) for (const b of c.blocks) {
      const id = `${c.id}:s${b.n}`;
      if (!gone.has(id) && b.lessons.every((l) => gone.has(l.id))) return id;
    }
    return "";
  };
  const drop = (list) => { while (list.length && gone.has(list[0])) list.shift(); return list[0] || ""; };

  // Segunda volta adiantada: só de bloco com simulado feito há PLAN_GAP dias ou mais.
  const simOn = new Map(estState.plan.done.map((x) => [x.id, x.date]));
  const ripe = (id, d) => { const at = simOn.get(id.replace(":v", ":s")); return !!at && at <= addDaysIso(d, -PLAN_GAP); };

  const days = [];
  let firstEnd = "", essayWeek = "";
  for (let d = first; d < exam; d = addDaysIso(d, 1)) {
    if (d > now) doneToday.forEach((id) => gone.add(id));
    courses.forEach((x) => { x.taken = x.lessons.filter((id) => gone.has(id)).length; });
    const budget = planBudget(d);
    if (!budget) { days.push({ date: d, rest: true, items: [], errors: 0 }); continue; }
    const items = [];
    const day = { date: d, items, errors: budget.errors, phase: "final" };
    days.push(day);
    if (d === eve) { day.eve = true; continue; }
    const pendingLessons = courses.some((x) => x.taken < x.lessons.length);
    if (pendingLessons) {
      day.phase = "primeira";
      const used = new Set();
      for (let i = 0; i < budget.fresh; i++) {
        const x = nextLesson(used);
        if (!x) break;
        // Aulas podem ter sido marcadas fora de ordem: pega a primeira que falta.
        use(x.lessons.find((id) => !gone.has(id)), items);
        x.taken++;
        used.add(x.c.id);
      }
      if (!courses.some((x) => x.taken < x.lessons.length)) firstEnd = d;
      for (let i = 0; i < budget.extra; i++) {
        const sim = nextSim();
        const essay = "disc:" + estWeekStart(d);
        if (sim) { use(sim, items); simOn.set(sim, d); }
        else if (essayWeek !== essay && !gone.has(essay)) { essayWeek = essay; use(essay, items); }
        else {
          const early = seconds.find((id) => !gone.has(id) && ripe(id, d));
          if (!early) break;
          use(early, items);
        }
      }
      continue;
    }
    const slots = budget.fresh + budget.extra;
    let left = slots * PLAN_SLOT;
    if (d < finalStart) day.phase = "segunda";
    while (left >= PLAN_SLOT) {
      const id = nextSim() || (d < finalStart ? drop(seconds) : "");
      if (id) { use(id, items); left -= PLAN_SLOT; continue; }
      const last = d >= finalStart && left >= PLAN_LONG ? drop(finals) : "";
      if (last) { use(last, items); left -= PLAN_LONG; continue; }
      // O tempo que sobra na reta final recebe a segunda volta que não coube antes.
      const late = drop(seconds);
      if (!late) break;
      use(late, items);
      left -= PLAN_SLOT;
    }
  }
  const missing = (type) => [...PLAN_ITEMS.values()].filter((x) => x.type === type && !gone.has(x.id)).length;
  return { days, firstEnd, finalStart, eve, first, doneToday,
    missing: { lessons: missing("aula"), sims: missing("simulado"), seconds: missing("volta"), finals: missing("geral") + missing("discursiva") } };
}

const planDone = (id) => estState.plan.done.some((x) => x.id === id);
function planStats() {
  const count = (type) => { const all = [...PLAN_ITEMS.values()].filter((x) => x.type === type); return { total: all.length, done: all.filter((x) => planDone(x.id)).length }; };
  return { lessons: count("aula"), sims: count("simulado"), seconds: count("volta"), finals: count("geral") };
}
// Marcar uma aula também anda com o assunto do edital: o primeiro toque põe "em
// andamento"; com todas as aulas dele feitas, vira "estudado".
function planToggle(id, done) {
  const item = planItem(id);
  if (!item) return;
  estState.plan.done = estState.plan.done.filter((x) => x.id !== id);
  if (done) {
    estState.plan.done.push({ id, date: today() });
    if (item.type === "aula") item.block.subjects.forEach((sid) => {
      estStartSubject(sid);
      const all = PLAN_COURSES.flatMap((c) => c.blocks).filter((b) => b.subjects.includes(sid)).flatMap((b) => b.lessons);
      if (estProgress(sid).status === "andamento" && all.every((l) => planDone(l.id))) estSetStatusQuiet(sid, "estudado");
    });
  }
  estCommit();
}

// ---------------- Telas ----------------
const planWeekday = (iso) => ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][dateOfIsoSafe(iso).getDay()];
const planShort = (iso) => iso.slice(8) + "/" + iso.slice(5, 7);
const planColor = (item) => (item.course ? (EDITAL_DISCIPLINE_BY_ID.get(item.course.id) || { color: "#5d6fb0" }).color : "#8a8094");
function planItemHtml(item, withFocus) {
  const done = planDone(item.id);
  const sid = item.block && item.block.subjects[0];
  const materials = withFocus && sid ? estMaterialsOf(sid) : [];
  const hint = item.type === "volta" ? " · letra da lei e simulado de novo" : "";
  return `<li class="es-plan-item${done ? " done" : ""}" style="--d:${planColor(item)}">
    <label class="es-check"><input type="checkbox" data-es-plan="${estEsc(item.id)}"${done ? " checked" : ""}/> <span><b>${estEsc(item.label)}</b><small>${estEsc(item.course ? item.course.name : "Prova discursiva")} · ${item.minutes} min${hint}</small></span></label>
    <span class="es-row">${item.course ? `<a class="es-btn" href="${item.course.url}" target="_blank" rel="noopener noreferrer">Abrir curso ↗</a>` : ""}${withFocus && !done ? estBtn("focus", "▶ Foco", `data-id="${sid || ""}" data-kind="${item.type === "aula" ? "novo" : "revisao"}"`) : ""}</span>
    ${materials.length ? `<ul class="es-mats">${materials.map((m) => estMaterialHtml(m)).join("")}</ul>` : ""}</li>`;
}
const planErrorsHtml = (day) => (day.errors ? `<li class="es-plan-item" style="--d:#c9b6d3"><span><b>${day.eve ? "Véspera: só revisão leve dos erros" : "Erros vencidos, na aba Revisão dos cursos"}</b><small>${day.errors} min</small></span></li>` : "");
const planMinutes = (day) => day.errors + day.items.reduce((n, x) => n + x.minutes, 0);

function planTodayCard(iso) {
  const plan = planBuild(iso);
  const day = plan.days.find((d) => d.date === iso);
  const more = `<div class="es-row">${estBtn("tab", "Ver o cronograma", `data-tab="plano"`)}</div>`;
  if (!day) return iso < plan.first ? estCard("Cronograma dos cursos", `começa em ${estDate(plan.first)}`, `<p class="es-muted">Para adiantar, marque qualquer aula no cronograma: as datas se ajustam.</p>${more}`) : "";
  if (day.rest) return estCard("Cronograma de hoje", "dia sem estudo", `<p class="es-muted">Descanso. O cronograma segue no próximo dia de estudo.</p>${more}`);
  return estCard("Cronograma de hoje", estMin(planMinutes(day)), `<ul class="es-plan">${planErrorsHtml(day)}${day.items.map((x) => planItemHtml(x, true)).join("")}</ul>${more}`);
}

function estPlanHtml() {
  const iso = today();
  const plan = planBuild(iso);
  const stats = planStats();
  const m = plan.missing;
  const stat = (label, x) => `<div class="es-stat"><small>${label}</small><b>${x.done}/${x.total}</b></div>`;
  const warn = [m.lessons && plural(m.lessons, "aula", "aulas"), m.sims && plural(m.sims, "simulado de bloco", "simulados de bloco"), m.seconds && plural(m.seconds, "bloco sem segunda volta", "blocos sem segunda volta"), m.finals && plural(m.finals, "simulado ou discursiva da reta final", "simulados ou discursivas da reta final")].filter(Boolean);
  const rest = estState.settings.restDays;
  let html = `<div class="es-hero"><div><h2>Cronograma</h2><p>${plan.firstEnd ? `1ª volta até ${estDate(plan.firstEnd)}` : m.lessons ? "A 1ª volta não cabe antes da prova" : "1ª volta concluída"} · prova em ${estDate(estState.examDate)}</p></div>${estBtn("settings", "⚙ Horas e dias")}</div>`;
  if (warn.length) html += estCard("Neste ritmo não cabe tudo", "", `<p class="es-muted">Ficam de fora: ${warn.join(", ")}. Aumente as horas ou os dias em “Horas e dias”.</p>`, "es-alert");
  html += estCard("Como está dividido", "", `<div class="es-stats">${stat("Aulas", stats.lessons)}${stat("Simulados de bloco", stats.sims)}${stat("Segunda volta", stats.seconds)}${stat("Simulados gerais", stats.finals)}</div>
    <p class="es-muted">Reta final de ${planShort(plan.finalStart)} a ${planShort(plan.eve)}. ${rest.length ? `Sem estudo: ${rest.map((n) => ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][n]).join(", ")}.` : "Todos os dias da semana têm estudo."} Se atrasar ou adiantar, o que falta é redistribuído a partir de hoje.</p>
    <label class="es-field">Começar em<input type="date" data-es-plan-start value="${estState.plan.start}" max="${plan.eve}"/></label>`);
  const phases = { primeira: "1ª volta", segunda: "2ª volta", final: "reta final" };
  const weeks = new Map();
  plan.days.forEach((d) => { const w = estWeekStart(d.date); if (!weeks.has(w)) weeks.set(w, []); weeks.get(w).push(d); });
  [...weeks].forEach(([w, days], i) => {
    const key = "w:" + w;
    const names = [...new Set(days.filter((d) => d.phase).map((d) => phases[d.phase]))].join(" e ");
    // A primeira semana já vem aberta; fechar fica lembrado como "!w:".
    const open = estOpen.has(key) || (i === 0 && !estOpen.has("!" + key));
    html += `<details class="es-card" data-es-open="${key}"${open ? " open" : ""}><summary><b>Semana de ${planShort(w)}</b><small>${names} · ${estMin(days.reduce((n, d) => n + planMinutes(d), 0))}</small></summary>
      ${days.map((d) => `<h4>${d.date === iso ? "Hoje, " : ""}${planWeekday(d.date)} ${planShort(d.date)}${d.rest ? " · sem estudo" : ""}</h4>${d.rest ? "" : `<ul class="es-plan">${planErrorsHtml(d)}${d.items.map((x) => planItemHtml(x, d.date === iso)).join("")}</ul>`}`).join("")}</details>`;
  });
  const done = estState.plan.done.slice().sort((a, b) => b.date.localeCompare(a.date)).filter((x) => !plan.doneToday.has(x.id)).slice(0, 200);
  if (done.length) html += `<details class="es-card" data-es-open="plan-done"${estOpen.has("plan-done") ? " open" : ""}><summary><b>Já feitos</b><small>${done.length}</small></summary><ul class="es-plan">${done.map((x) => planItemHtml(planItem(x.id))).join("")}</ul></details>`;
  return html;
}
