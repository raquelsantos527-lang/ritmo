/* ============================= DESAFIOS ============================= */
// Períodos com foco especial numa área da vida (ou no aprimoramento pessoal
// como um todo): cada desafio tem início e fim, hábitos para cumprir nos dias
// escolhidos da semana, metas opcionais para o período, o "porquê" e um diário.
// Fica no documento das tarefas (STATE_ROW_ID), no campo `challenges`: sincroniza,
// entra no merge offline e no backup diário junto com as tarefas.
const CHALLENGES_STORAGE_KEY = "ritmo-challenges-v1";
const CHALLENGE_AREAS = [
  { key: "geral", icon: "✨", label: "Aprimoramento pessoal", color: "#7c5cd6" },
  { key: "saude", icon: "💪", label: "Saúde e corpo", color: "#d0602a" },
  { key: "mente", icon: "🧠", label: "Mente e emoções", color: "#4f7cc9" },
  { key: "estudos", icon: "📚", label: "Estudos e carreira", color: "#2f8f83" },
  { key: "financas", icon: "💰", label: "Finanças", color: "#059669" },
  { key: "relacoes", icon: "💞", label: "Relacionamentos", color: "#db2777" },
  { key: "casa", icon: "🏠", label: "Casa e organização", color: "#a16207" },
  { key: "autocuidado", icon: "🌸", label: "Autocuidado", color: "#c2417a" },
  { key: "espiritual", icon: "🕊️", label: "Espiritualidade", color: "#6b7fa8" },
  { key: "criatividade", icon: "🎨", label: "Criatividade e lazer", color: "#c05621" }
];
const CHALLENGE_LENGTHS = [7, 14, 21, 30, 66, 90];
const CHALLENGE_MAX_DAYS = 366;
const CHALLENGE_TEMPLATES = [
  { title: "66 dias: nova versão de mim", area: "geral", days: 66, habits: ["Acordar no horário combinado", "Ler 10 páginas", "Mexer o corpo por 20 min", "Anotar 3 gratidões"], why: "Construir hábitos que fiquem depois do desafio." },
  { title: "30 dias de movimento", area: "saude", days: 30, habits: ["Treinar ou caminhar 30 min", "Beber 2 L de água"] },
  { title: "21 dias de leitura", area: "mente", days: 21, habits: ["Ler 15 páginas"] },
  { title: "7 dias de detox digital", area: "mente", days: 7, habits: ["Sem celular na primeira hora do dia", "Telas desligadas 1 h antes de dormir"] },
  { title: "30 dias sem compras por impulso", area: "financas", days: 30, habits: ["Não comprar nada fora da lista", "Anotar todos os gastos do dia"], goals: ["Guardar o que sobrar no fim do mês"] },
  { title: "21 dias de estudo diário", area: "estudos", days: 21, weekdays: [1, 2, 3, 4, 5], habits: ["Estudar 1 h com foco", "Revisar o conteúdo do dia anterior"] },
  { title: "14 dias de presença", area: "relacoes", days: 14, habits: ["Mandar mensagem para alguém querido", "Uma refeição sem celular"] },
  { title: "30 dias de casa em ordem", area: "casa", days: 30, habits: ["Arrumar por 15 min", "Louça zerada antes de dormir"] },
  { title: "21 dias de autocuidado", area: "autocuidado", days: 21, habits: ["Rotina de skin care completa", "Dormir antes das 23 h"] }
];
const CHALLENGE_WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function normalizeChallenges(raw) {
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const isIso = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
  const areaKeys = CHALLENGE_AREAS.map((a) => a.key);
  return (Array.isArray(raw) ? raw : []).map((c) => {
    if (!c || typeof c !== "object") return null;
    const title = str(c.title, 80).trim();
    const start = isIso(c.start) ? String(c.start) : "";
    if (!title || !start) return null;
    let end = isIso(c.end) && String(c.end) >= start ? String(c.end) : start;
    const [y, m, d] = start.split("-").map(Number);
    const maxEnd = toIsoDate(new Date(y, m - 1, d + CHALLENGE_MAX_DAYS - 1));
    if (end > maxEnd) end = maxEnd;
    const weekdays = [...new Set((Array.isArray(c.weekdays) ? c.weekdays : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
    const habits = (Array.isArray(c.habits) ? c.habits : [])
      .map((h) => ({ id: str(h && h.id, 80) || makeId(), title: str(h && h.title, 80).trim() }))
      .filter((h) => h.title).slice(0, 12);
    const habitIds = new Set(habits.map((h) => h.id));
    const log = {};
    Object.entries(c.log && typeof c.log === "object" ? c.log : {}).forEach(([iso, marks]) => {
      if (!isIso(iso) || !marks || typeof marks !== "object") return;
      const day = {};
      Object.keys(marks).forEach((hid) => { if (habitIds.has(hid) && marks[hid]) day[hid] = true; });
      if (Object.keys(day).length) log[iso] = day;
    });
    const notes = {};
    Object.entries(c.notes && typeof c.notes === "object" ? c.notes : {}).forEach(([iso, text]) => {
      const clean = str(text, 1000).trim();
      if (isIso(iso) && clean) notes[iso] = clean;
    });
    return {
      id: str(c.id, 80) || makeId(),
      title,
      area: areaKeys.includes(c.area) ? c.area : "geral",
      why: str(c.why, 500).trim(),
      start,
      end,
      weekdays: weekdays.length ? weekdays : [0, 1, 2, 3, 4, 5, 6],
      habits,
      goals: (Array.isArray(c.goals) ? c.goals : [])
        .map((g) => ({ id: str(g && g.id, 80) || makeId(), title: str(g && g.title, 120).trim(), done: Boolean(g && g.done) }))
        .filter((g) => g.title).slice(0, 20),
      log,
      notes,
      reminder: /^\d{2}:\d{2}$/.test(String(c.reminder || "")) ? String(c.reminder) : "",
      reflection: str(c.reflection, 3000),
      endedAt: isIso(c.endedAt) ? String(c.endedAt) : "",
      createdAt: Number(c.createdAt) > 0 ? Number(c.createdAt) : Date.now()
    };
  }).filter(Boolean).slice(0, 200);
}
let challengeState = (() => {
  try { return normalizeChallenges(JSON.parse(localStorage.getItem(CHALLENGES_STORAGE_KEY) || "null")); }
  catch { return []; }
})();
let challengeOpenId = null;
let challengeSelectedDay = null;
let challengeEditingId = null;

function saveChallenges() {
  challengeState = normalizeChallenges(challengeState);
  try { localStorage.setItem(CHALLENGES_STORAGE_KEY, JSON.stringify(challengeState)); } catch (e) { console.warn("localStorage desafios:", e); }
  syncStateToCloud();
  syncPushRemindersSoon();
  updateChallengeNavCount();
}

// ---- Cálculos ----
function challengeArea(key) {
  return CHALLENGE_AREAS.find((a) => a.key === key) || CHALLENGE_AREAS[0];
}
function challengeAddDays(iso, amount) {
  const [y, m, d] = iso.split("-").map(Number);
  return toIsoDate(new Date(y, m - 1, d + amount));
}
function challengeDaysBetween(a, b) {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}
function challengeWeekday(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getDay();
}
// Encerrado antes do fim: o último dia passa a ser o do encerramento.
function challengeLastDay(c) {
  return c.endedAt && c.endedAt < c.end ? c.endedAt : c.end;
}
function challengeStatus(c, iso = today()) {
  if (c.start > iso) return "upcoming";
  if (challengeLastDay(c) < iso || (c.endedAt && c.endedAt <= iso)) return "finished";
  return "active";
}
function challengeDates(c) {
  const last = challengeLastDay(c);
  const out = [];
  for (let iso = c.start; iso <= last && out.length < CHALLENGE_MAX_DAYS; iso = challengeAddDays(iso, 1)) out.push(iso);
  return out;
}
function challengeScheduled(c, iso) {
  return iso >= c.start && iso <= challengeLastDay(c) && c.weekdays.includes(challengeWeekday(iso));
}
function challengeDoneCount(c, iso) {
  const marks = c.log[iso] || {};
  return c.habits.filter((h) => marks[h.id]).length;
}
function challengeDayPerfect(c, iso) {
  return c.habits.length > 0 && challengeDoneCount(c, iso) === c.habits.length;
}
function challengeStats(c, iso = today()) {
  const dates = challengeDates(c);
  const scheduled = dates.filter((d) => c.weekdays.includes(challengeWeekday(d)));
  // Dias que já "valem": os que passaram, e hoje só quando já foi cumprido
  // (senão o aproveitamento cairia toda manhã, antes de dar tempo de fazer).
  const counted = scheduled.filter((d) => d < iso || (d === iso && challengeDayPerfect(c, d)));
  const perfect = counted.filter((d) => challengeDayPerfect(c, d)).length;
  let best = 0;
  let run = 0;
  counted.forEach((d) => {
    run = challengeDayPerfect(c, d) ? run + 1 : 0;
    best = Math.max(best, run);
  });
  let streak = 0;
  for (let i = scheduled.length - 1; i >= 0; i--) {
    const d = scheduled[i];
    if (d > iso) continue;
    if (d === iso && !challengeDayPerfect(c, d)) continue; // hoje ainda dá tempo
    if (challengeDayPerfect(c, d)) streak++; else break;
  }
  const checks = counted.reduce((n, d) => n + challengeDoneCount(c, d), 0);
  return {
    calendarTotal: dates.length,
    dayNumber: Math.min(dates.length, Math.max(0, challengeDaysBetween(c.start, iso) + 1)),
    scheduledTotal: scheduled.length,
    countedDays: counted.length,
    perfectDays: perfect,
    rate: counted.length && c.habits.length ? Math.round((checks / (counted.length * c.habits.length)) * 100) : 0,
    streak,
    bestStreak: best,
    remaining: Math.max(0, challengeDaysBetween(iso, challengeLastDay(c))),
    habitRates: c.habits.map((h) => ({ habit: h, done: counted.filter((d) => (c.log[d] || {})[h.id]).length, of: counted.length }))
  };
}
function challengesSorted() {
  const iso = today();
  const rank = { active: 0, upcoming: 1, finished: 2 };
  return [...challengeState].sort((a, b) => {
    const sa = challengeStatus(a, iso);
    const sb = challengeStatus(b, iso);
    if (sa !== sb) return rank[sa] - rank[sb];
    if (sa === "finished") return challengeLastDay(b).localeCompare(challengeLastDay(a));
    return a.start.localeCompare(b.start) || a.title.localeCompare(b.title);
  });
}
// Desafios em andamento com hábito pendente hoje (número no menu e "Seu dia").
function challengesPendingToday() {
  const iso = today();
  return challengeState.filter((c) => challengeStatus(c, iso) === "active" && challengeScheduled(c, iso) && !challengeDayPerfect(c, iso));
}
function updateChallengeNavCount() {
  const el = $("#challengeCount");
  if (!el) return;
  const n = challengesPendingToday().length;
  el.textContent = n;
  el.classList.toggle("hidden", !n);
}
function toggleChallengeHabit(c, iso, habitId) {
  if (!c || iso > today() || !challengeScheduled(c, iso)) return;
  const wasPerfect = challengeDayPerfect(c, iso);
  const day = { ...(c.log[iso] || {}) };
  if (day[habitId]) delete day[habitId]; else day[habitId] = true;
  if (Object.keys(day).length) c.log[iso] = day; else delete c.log[iso];
  saveChallenges();
  if (!wasPerfect && challengeDayPerfect(c, iso)) {
    const stats = challengeStats(c);
    showToast(iso === today() && stats.streak > 1 ? `Dia cumprido! 🔥 ${stats.streak} seguidos` : "Dia cumprido! ✨");
  }
}
function challengePeriodLabel(c) {
  const last = challengeLastDay(c);
  const days = challengeDaysBetween(c.start, last) + 1;
  return `${formatShortDate(c.start)} → ${formatShortDate(last)} · ${days} ${days === 1 ? "dia" : "dias"}`;
}
function challengeWeekdaysLabel(c) {
  if (c.weekdays.length === 7) return "todos os dias";
  if (c.weekdays.join() === "1,2,3,4,5") return "dias úteis";
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => c.weekdays.includes(d)).map((d) => CHALLENGE_WEEKDAYS[d]).join(", ");
}

// ---- Tela ----
function renderChallenges() {
  const wrap = $("#challengeSection");
  if (!wrap) return;
  updateChallengeNavCount();
  // Atualização vinda da nuvem enquanto a pessoa escreve no diário/reflexão:
  // redesenhar apagaria o que ela está digitando.
  const active = document.activeElement;
  if (active && active.tagName === "TEXTAREA" && wrap.contains(active)) return;
  const open = challengeState.find((c) => c.id === challengeOpenId);
  if (!open) challengeOpenId = null;
  wrap.innerHTML = open ? renderChallengeDetail(open) : renderChallengeList();
}
function challengeHabitButtons(c, iso) {
  const marks = c.log[iso] || {};
  const locked = iso > today();
  return `<ul class="ch-habits">${c.habits.map((h) => `
    <li><button type="button" class="ch-habit${marks[h.id] ? " done" : ""}" data-ch="toggle" data-id="${escapeHtml(c.id)}" data-habit="${escapeHtml(h.id)}" data-day="${iso}" aria-pressed="${Boolean(marks[h.id])}"${locked ? " disabled" : ""}>
      <span class="ch-check" aria-hidden="true">${marks[h.id] ? "✓" : ""}</span><span>${escapeHtml(h.title)}</span>
    </button></li>`).join("")}</ul>`;
}
function renderChallengeList() {
  const iso = today();
  const list = challengesSorted();
  const active = list.filter((c) => challengeStatus(c, iso) === "active");
  const upcoming = list.filter((c) => challengeStatus(c, iso) === "upcoming");
  const finished = list.filter((c) => challengeStatus(c, iso) === "finished");
  const activeCard = (c) => {
    const area = challengeArea(c.area);
    const stats = challengeStats(c, iso);
    const pct = stats.calendarTotal ? Math.round((stats.dayNumber / stats.calendarTotal) * 100) : 0;
    const done = challengeDoneCount(c, iso);
    return `
      <article class="ch-card" style="--ch:${area.color}">
        <div class="ch-card-top">
          <span class="ch-icon" aria-hidden="true">${area.icon}</span>
          <button type="button" class="ch-card-title" data-ch="open" data-id="${escapeHtml(c.id)}"><strong>${escapeHtml(c.title)}</strong><small>${escapeHtml(area.label)} · dia ${stats.dayNumber} de ${stats.calendarTotal}</small></button>
          ${stats.streak ? `<span class="ch-badge" title="Dias seguidos cumpridos">🔥 ${stats.streak}</span>` : ""}
        </div>
        <div class="ch-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Tempo do desafio"><i style="width:${pct}%"></i></div>
        <p class="ch-muted">${stats.remaining ? `${plural(stats.remaining, "dia", "dias")} para terminar` : "Último dia!"}${stats.countedDays ? ` · ${stats.perfectDays} de ${stats.countedDays} ${stats.countedDays === 1 ? "dia cumprido" : "dias cumpridos"}` : ""}</p>
        ${challengeScheduled(c, iso)
          ? `<div class="ch-today-head"><span>Hoje</span><small>${done}/${c.habits.length}</small></div>${challengeHabitButtons(c, iso)}`
          : `<p class="ch-rest">Hoje é folga neste desafio (${escapeHtml(challengeWeekdaysLabel(c))}).</p>`}
        <div class="ch-actions"><button type="button" class="ch-link" data-ch="open" data-id="${escapeHtml(c.id)}">Ver desafio →</button></div>
      </article>`;
  };
  const smallCard = (c, kind) => {
    const area = challengeArea(c.area);
    let meta;
    if (kind === "upcoming") {
      const inN = challengeDaysBetween(iso, c.start);
      meta = `começa ${inN === 1 ? "amanhã" : `em ${inN} dias`} · ${challengePeriodLabel(c)}`;
    } else {
      const stats = challengeStats(c, iso);
      meta = `${challengePeriodLabel(c)} · ${stats.rate}% dos hábitos${c.endedAt && c.endedAt < c.end ? " · encerrado antes" : ""}`;
    }
    return `<li><button type="button" class="ch-row" data-ch="open" data-id="${escapeHtml(c.id)}" style="--ch:${area.color}">
      <span class="ch-icon sm" aria-hidden="true">${area.icon}</span>
      <span class="ch-row-main"><strong>${escapeHtml(c.title)}</strong><small>${escapeHtml(meta)}</small></span>
      ${kind === "finished" && !c.reflection ? `<span class="ch-badge soft">Como foi?</span>` : ""}
    </button></li>`;
  };
  const templates = `
    <section class="ch-templates">
      <h3 class="ch-h3">${challengeState.length ? "Ideias para o próximo" : "Comece por uma ideia"}</h3>
      <div class="ch-template-list">${CHALLENGE_TEMPLATES.map((t, i) => {
        const area = challengeArea(t.area);
        return `<button type="button" class="ch-template" data-ch="template" data-index="${i}" style="--ch:${area.color}"><span aria-hidden="true">${area.icon}</span><span><strong>${escapeHtml(t.title)}</strong><small>${escapeHtml(t.habits.join(" · "))}</small></span></button>`;
      }).join("")}</div>
    </section>`;
  return `
    <div class="ch-head">
      <div><h2>${active.length ? "Em andamento" : "Desafios"}</h2><p class="ch-muted">${!active.length ? "Períodos de foco numa área da vida — ou em você como um todo."
        : challengesPendingToday().length ? `${plural(challengesPendingToday().length, "desafio", "desafios")} com hábito para marcar hoje` : "Tudo marcado por hoje ✨"}</p></div>
      <button type="button" class="primary-button ch-primary" data-ch="new">+ Novo desafio</button>
    </div>
    ${active.length ? `<div class="ch-list">${active.map(activeCard).join("")}</div>` : `
      <div class="ch-empty">
        <strong>${challengeState.length ? "Nenhum desafio em andamento" : "Que tal um desafio?"}</strong>
        <p>Escolha uma área, defina quanto tempo vai durar e os hábitos de cada dia. O Ritmo acompanha a sequência, os dias cumpridos e guarda o seu diário do período.</p>
        <button type="button" class="primary-button ch-primary" data-ch="new">+ Criar desafio</button>
      </div>`}
    ${upcoming.length ? `<section><h3 class="ch-h3">Vão começar</h3><ul class="ch-rows">${upcoming.map((c) => smallCard(c, "upcoming")).join("")}</ul></section>` : ""}
    ${active.length < 2 ? templates : ""}
    ${finished.length ? `<section><h3 class="ch-h3">Encerrados</h3><ul class="ch-rows">${finished.map((c) => smallCard(c, "finished")).join("")}</ul></section>` : ""}`;
}
function challengeDefaultDay(c) {
  const iso = today();
  if (iso < c.start) return c.start;
  const last = challengeLastDay(c);
  return iso > last ? last : iso;
}
function renderChallengeDetail(c) {
  const iso = today();
  const area = challengeArea(c.area);
  const status = challengeStatus(c, iso);
  const stats = challengeStats(c, iso);
  if (!challengeSelectedDay || challengeSelectedDay < c.start || challengeSelectedDay > challengeLastDay(c) || challengeSelectedDay > iso) challengeSelectedDay = challengeDefaultDay(c);
  const sel = challengeSelectedDay;
  const statusLabel = status === "active" ? `Dia ${stats.dayNumber} de ${stats.calendarTotal}` : status === "upcoming" ? `Começa em ${formatShortDate(c.start)}` : c.endedAt && c.endedAt < c.end ? "Encerrado antes do fim" : "Concluído";
  // Grade do período, alinhada por semana (começando na segunda).
  const dates = challengeDates(c);
  const pad = (challengeWeekday(c.start) + 6) % 7;
  const cells = dates.map((d) => {
    const scheduled = c.weekdays.includes(challengeWeekday(d));
    const doneN = challengeDoneCount(c, d);
    let cls = "rest";
    if (scheduled) {
      if (d > iso) cls = "future";
      else if (challengeDayPerfect(c, d)) cls = "full";
      else if (doneN) cls = "partial";
      else cls = d === iso ? "open" : "miss";
    }
    const clickable = scheduled && d <= iso;
    const label = `${formatShortDate(d)}: ${scheduled ? (d > iso ? "ainda não chegou" : `${doneN} de ${c.habits.length} hábitos`) : "folga"}${c.notes[d] ? " · tem anotação" : ""}`;
    return `<button type="button" class="ch-cell ${cls}${d === iso ? " today" : ""}${d === sel ? " selected" : ""}${c.notes[d] ? " noted" : ""}" ${clickable ? `data-ch="day" data-day="${d}"` : "disabled"} title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${Number(d.slice(8))}</button>`;
  });
  const selScheduled = challengeScheduled(c, sel);
  const noteList = Object.keys(c.notes).sort().reverse();
  return `
    <button type="button" class="ch-back" data-ch="back">← Desafios</button>
    <article class="ch-hero" style="--ch:${area.color}">
      <div class="ch-card-top">
        <span class="ch-icon lg" aria-hidden="true">${area.icon}</span>
        <div class="ch-hero-title"><small>${escapeHtml(area.label)}</small><h2>${escapeHtml(c.title)}</h2><p class="ch-muted">${escapeHtml(challengePeriodLabel(c))} · ${escapeHtml(challengeWeekdaysLabel(c))}</p></div>
        <span class="ch-badge">${escapeHtml(statusLabel)}</span>
      </div>
      ${c.why ? `<blockquote class="ch-why">${escapeHtml(c.why)}</blockquote>` : ""}
      ${status !== "upcoming" ? `<div class="ch-progress" aria-hidden="true"><i style="width:${stats.calendarTotal ? Math.round((stats.dayNumber / stats.calendarTotal) * 100) : 0}%"></i></div>` : ""}
    </article>
    ${status !== "upcoming" ? `
      <div class="ch-stats">
        <div><span>Sequência</span><strong>${stats.streak ? `🔥 ${stats.streak}` : "—"}</strong><small>${stats.streak === 1 ? "dia seguido" : "dias seguidos"}</small></div>
        <div><span>Melhor</span><strong>${stats.bestStreak || "—"}</strong><small>maior sequência</small></div>
        <div><span>Cumpridos</span><strong>${stats.perfectDays}<em>/${stats.countedDays}</em></strong><small>dias com tudo feito</small></div>
        <div><span>Hábitos</span><strong>${stats.rate}%</strong><small>do que foi marcado</small></div>
      </div>` : ""}
    <div class="ch-detail-grid">
      <section class="ch-panel" style="--ch:${area.color}">
        ${status === "upcoming" ? `<h3 class="ch-h3">Ainda não começou</h3><p class="ch-muted">Os hábitos aparecem aqui a partir de ${escapeHtml(formatFullDate(c.start))}.</p>${challengeHabitButtons(c, c.start)}` : `
          <div class="ch-today-head"><span>${sel === iso ? "Hoje" : escapeHtml(formatFullDate(sel))}</span>${selScheduled ? `<small>${challengeDoneCount(c, sel)}/${c.habits.length}</small>` : ""}</div>
          ${selScheduled ? challengeHabitButtons(c, sel) : `<p class="ch-rest">Dia de folga neste desafio.</p>`}
          <label class="ch-note-label">Diário do dia
            <textarea rows="3" maxlength="1000" data-ch-note="${escapeHtml(c.id)}" data-day="${sel}" placeholder="Como foi? O que ajudou, o que atrapalhou…">${escapeHtml(c.notes[sel] || "")}</textarea>
          </label>`}
      </section>
      <section class="ch-panel" style="--ch:${area.color}">
        <h3 class="ch-h3">O período <small>toque num dia para marcar ou escrever</small></h3>
        <div class="ch-cal-head">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<span>${CHALLENGE_WEEKDAYS[d].slice(0, 1)}</span>`).join("")}</div>
        <div class="ch-cal">${"<span></span>".repeat(pad)}${cells.join("")}</div>
        <div class="ch-legend"><span><i class="full"></i>cumprido</span><span><i class="partial"></i>em parte</span><span><i class="miss"></i>não feito</span><span><i class="rest"></i>folga</span></div>
      </section>
    </div>
    ${status !== "upcoming" && stats.countedDays ? `
      <section class="ch-panel" style="--ch:${area.color}">
        <h3 class="ch-h3">Cada hábito</h3>
        <ul class="ch-bars">${stats.habitRates.map((r) => {
          const pct = r.of ? Math.round((r.done / r.of) * 100) : 0;
          return `<li><span>${escapeHtml(r.habit.title)}</span><b>${r.done}/${r.of}</b><div class="ch-progress"><i style="width:${pct}%"></i></div></li>`;
        }).join("")}</ul>
      </section>` : ""}
    <section class="ch-panel" style="--ch:${area.color}">
      <h3 class="ch-h3">Metas do período <small>${c.goals.length ? `${c.goals.filter((g) => g.done).length} de ${c.goals.length}` : "o que quero ter conquistado no fim"}</small></h3>
      ${c.goals.length ? `<ul class="ch-goals">${c.goals.map((g) => `
        <li class="${g.done ? "done" : ""}">
          <button type="button" class="ch-goal" data-ch="goal" data-id="${escapeHtml(c.id)}" data-goal="${escapeHtml(g.id)}" aria-pressed="${g.done}"><span class="ch-check" aria-hidden="true">${g.done ? "✓" : ""}</span><span>${escapeHtml(g.title)}</span></button>
          <button type="button" class="icon-button ch-goal-del" data-ch="goal-del" data-id="${escapeHtml(c.id)}" data-goal="${escapeHtml(g.id)}" aria-label="Remover meta">×</button>
        </li>`).join("")}</ul>` : ""}
      <form class="ch-goal-add" data-ch-goal-form="${escapeHtml(c.id)}">
        <input name="goal" maxlength="120" placeholder="Ex.: terminar um livro, juntar R$ 500…" aria-label="Nova meta" />
        <button type="submit" class="secondary-button">Adicionar</button>
      </form>
    </section>
    ${status === "finished" ? `
      <section class="ch-panel ch-reflection" style="--ch:${area.color}">
        <h3 class="ch-h3">Como foi o desafio?</h3>
        <p class="ch-muted">${stats.perfectDays} de ${stats.countedDays} dias cumpridos · ${stats.rate}% dos hábitos · melhor sequência de ${plural(stats.bestStreak, "dia", "dias")}${c.goals.length ? ` · ${c.goals.filter((g) => g.done).length} de ${plural(c.goals.length, "meta", "metas")}` : ""}.</p>
        <textarea rows="4" maxlength="3000" data-ch-reflection="${escapeHtml(c.id)}" placeholder="O que mudou em você? O que quer levar daqui para frente?">${escapeHtml(c.reflection)}</textarea>
      </section>` : ""}
    ${noteList.length ? `
      <section class="ch-panel" style="--ch:${area.color}">
        <h3 class="ch-h3">Diário <small>${plural(noteList.length, "anotação", "anotações")}</small></h3>
        <ul class="ch-notes">${noteList.map((d) => `<li><button type="button" class="ch-note-day" data-ch="day" data-day="${d}">${escapeHtml(formatShortDate(d))}</button><p>${escapeHtml(c.notes[d])}</p></li>`).join("")}</ul>
      </section>` : ""}
    <div class="ch-footer">
      <button type="button" class="secondary-button" data-ch="edit" data-id="${escapeHtml(c.id)}">Editar</button>
      <button type="button" class="secondary-button" data-ch="repeat" data-id="${escapeHtml(c.id)}">${status === "finished" ? "Fazer de novo" : "Duplicar"}</button>
      ${status === "active" ? `<button type="button" class="secondary-button" data-ch="end" data-id="${escapeHtml(c.id)}">Encerrar hoje</button>` : ""}
      ${c.endedAt && c.endedAt < c.end && c.end >= iso ? `<button type="button" class="secondary-button" data-ch="resume" data-id="${escapeHtml(c.id)}">Retomar</button>` : ""}
    </div>`;
}

// ---- Modal ----
function challengeRowHtml(kind, item) {
  return `<div class="ch-form-row" data-row-id="${escapeHtml(item.id || makeId())}">
    <input class="ch-row-input" maxlength="${kind === "goal" ? 120 : 80}" placeholder="${kind === "goal" ? "Ex.: correr 5 km sem parar" : "Ex.: ler 10 páginas"}" value="${escapeHtml(item.title || "")}" aria-label="${kind === "goal" ? "Meta" : "Hábito"}" />
    <button type="button" class="icon-button ch-row-del" aria-label="Remover">×</button>
  </div>`;
}
function readChallengeRows(container) {
  return [...container.querySelectorAll(".ch-form-row")].map((row) => ({ id: row.dataset.rowId, title: row.querySelector(".ch-row-input").value.trim() })).filter((r) => r.title);
}
function updateChallengeEndHint() {
  const f = $("#challengeForm");
  if (!f) return;
  const start = f.elements.namedItem("start").value;
  const days = Math.round(Number(f.elements.namedItem("days").value));
  const hint = $("#challengeEndHint");
  $$("#challengeLengths [data-len]").forEach((b) => b.classList.toggle("active", Number(b.dataset.len) === days));
  if (!hint) return;
  hint.textContent = start && days >= 1 && days <= CHALLENGE_MAX_DAYS ? `Termina em ${formatFullDate(challengeAddDays(start, days - 1))}` : `De 1 a ${CHALLENGE_MAX_DAYS} dias`;
}
function openChallengeModal(challenge, template) {
  const f = $("#challengeForm");
  if (!f) return;
  challengeEditingId = challenge ? challenge.id : null;
  const src = challenge || template || {};
  $("#challengeModalTitle").textContent = challenge ? "Editar desafio" : "Novo desafio";
  f.elements.namedItem("title").value = src.title || "";
  f.elements.namedItem("area").innerHTML = CHALLENGE_AREAS.map((a) => `<option value="${a.key}"${a.key === (src.area || "geral") ? " selected" : ""}>${a.icon} ${escapeHtml(a.label)}</option>`).join("");
  f.elements.namedItem("start").value = challenge ? challenge.start : today();
  f.elements.namedItem("days").value = challenge ? challengeDaysBetween(challenge.start, challenge.end) + 1 : src.days || 30;
  f.elements.namedItem("why").value = src.why || "";
  f.elements.namedItem("reminder").value = challenge ? challenge.reminder : "";
  const weekdays = src.weekdays || [0, 1, 2, 3, 4, 5, 6];
  $("#challengeWeekdays").innerHTML = [1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="ch-daychk"><input type="checkbox" value="${d}" ${weekdays.includes(d) ? "checked" : ""} /><span>${CHALLENGE_WEEKDAYS[d]}</span></label>`).join("");
  $("#challengeLengths").innerHTML = CHALLENGE_LENGTHS.map((n) => `<button type="button" class="ch-len" data-len="${n}">${n} dias</button>`).join("");
  const habits = challenge ? challenge.habits : (src.habits || []).map((title) => ({ id: makeId(), title }));
  const goals = challenge ? challenge.goals : (src.goals || []).map((title) => ({ id: makeId(), title }));
  $("#challengeHabits").innerHTML = (habits.length ? habits : [{ id: makeId(), title: "" }]).map((h) => challengeRowHtml("habit", h)).join("");
  $("#challengeGoals").innerHTML = goals.map((g) => challengeRowHtml("goal", g)).join("");
  $("#challengeDelete").classList.toggle("hidden", !challenge);
  updateChallengeEndHint();
  $("#challengeBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("title").focus(), 30);
}
function closeChallengeModal() {
  $("#challengeBackdrop")?.classList.add("hidden");
  challengeEditingId = null;
}
function submitChallenge(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const title = f.elements.namedItem("title").value.trim();
  const start = f.elements.namedItem("start").value;
  const days = Math.round(Number(f.elements.namedItem("days").value));
  const habits = readChallengeRows($("#challengeHabits"));
  const weekdays = [...$("#challengeWeekdays").querySelectorAll("input:checked")].map((i) => Number(i.value));
  if (!title || !start) return;
  if (!(days >= 1 && days <= CHALLENGE_MAX_DAYS)) { showToast(`A duração vai de 1 a ${CHALLENGE_MAX_DAYS} dias.`); return; }
  if (!habits.length) { showToast("Coloque pelo menos um hábito para cumprir nos dias do desafio."); return; }
  if (!weekdays.length) { showToast("Escolha pelo menos um dia da semana."); return; }
  const existing = challengeState.find((c) => c.id === challengeEditingId);
  const goals = readChallengeRows($("#challengeGoals")).map((g) => ({ ...g, done: Boolean(existing && existing.goals.find((x) => x.id === g.id)?.done) }));
  const data = {
    title,
    area: f.elements.namedItem("area").value,
    start,
    end: challengeAddDays(start, days - 1),
    weekdays,
    habits,
    goals,
    why: f.elements.namedItem("why").value.trim(),
    reminder: f.elements.namedItem("reminder").value
  };
  if (existing) {
    Object.assign(existing, data);
    if (existing.endedAt && existing.endedAt >= existing.end) existing.endedAt = "";
  } else {
    const created = { id: makeId(), createdAt: Date.now(), log: {}, notes: {}, reflection: "", endedAt: "", ...data };
    challengeState.push(created);
    challengeOpenId = created.id;
  }
  saveChallenges();
  closeChallengeModal();
  challengeSelectedDay = null;
  renderChallenges();
  showToast(existing ? "Desafio atualizado." : start > today() ? `Desafio marcado para começar em ${formatShortDate(start)}.` : "Desafio começou! Bora 💜");
}
function deleteChallenge() {
  const c = challengeState.find((x) => x.id === challengeEditingId);
  if (!c || !confirm(`Excluir o desafio "${c.title}"? As marcações e o diário dele somem junto.`)) return;
  challengeState = challengeState.filter((x) => x.id !== c.id);
  if (challengeOpenId === c.id) challengeOpenId = null;
  saveChallenges();
  closeChallengeModal();
  renderChallenges();
}

// Lembrete diário no horário escolhido, nos dias do desafio em que ainda falta
// algo (o de hoje sai da lista quando o dia é cumprido).
function buildChallengePushReminders(now) {
  const items = [];
  challengeState.forEach((c) => {
    if (!c.reminder) return;
    const [hh, mm] = c.reminder.split(":").map(Number);
    for (let i = 0; i < 7; i++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const iso = toIsoDate(day);
      if (!challengeScheduled(c, iso) || challengeDayPerfect(c, iso)) continue;
      const fireAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm);
      if (fireAt.getTime() <= now.getTime()) continue;
      const missing = c.habits.filter((h) => !(c.log[iso] || {})[h.id]).map((h) => h.title);
      items.push({
        taskId: `challenge-${c.id}-${iso}`,
        title: `${challengeArea(c.area).icon} ${c.title}`,
        body: missing.length ? "Hoje: " + missing.slice(0, 3).join(" · ") + (missing.length > 3 ? "…" : "") : "Marque o seu dia no Ritmo.",
        fireAt
      });
    }
  });
  return items;
}

function openChallengeView(id) {
  currentView = "challenges";
  challengeOpenId = id || null;
  challengeSelectedDay = null;
  render();
}

function initChallenges() {
  const wrap = $("#challengeSection");
  if (!wrap) return;
  wrap.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-ch]");
    if (!btn) return;
    const action = btn.dataset.ch;
    const c = challengeState.find((x) => x.id === (btn.dataset.id || challengeOpenId));
    if (action === "new") return openChallengeModal(null);
    if (action === "template") return openChallengeModal(null, CHALLENGE_TEMPLATES[Number(btn.dataset.index)]);
    if (action === "back") { challengeOpenId = null; return renderChallenges(); }
    if (action === "open" && c) { challengeOpenId = c.id; challengeSelectedDay = null; renderChallenges(); window.scrollTo?.({ top: 0 }); return; }
    if (!c) return;
    if (action === "toggle") { toggleChallengeHabit(c, btn.dataset.day, btn.dataset.habit); return renderChallenges(); }
    if (action === "day") { challengeSelectedDay = btn.dataset.day; return renderChallenges(); }
    if (action === "edit") return openChallengeModal(c);
    if (action === "goal") {
      const g = c.goals.find((x) => x.id === btn.dataset.goal);
      if (!g) return;
      g.done = !g.done;
      saveChallenges();
      if (g.done) showToast("Meta alcançada! 🎉");
      return renderChallenges();
    }
    if (action === "goal-del") {
      c.goals = c.goals.filter((x) => x.id !== btn.dataset.goal);
      saveChallenges();
      return renderChallenges();
    }
    if (action === "end") {
      if (!confirm(`Encerrar "${c.title}" hoje? O que foi marcado fica guardado e você pode escrever como foi.`)) return;
      c.endedAt = today();
      // Encerrar hoje conta hoje como último dia; sem nada marcado, termina ontem.
      if (!challengeDoneCount(c, c.endedAt) && c.endedAt > c.start) c.endedAt = challengeAddDays(c.endedAt, -1);
      saveChallenges();
      return renderChallenges();
    }
    if (action === "resume") {
      c.endedAt = "";
      saveChallenges();
      return renderChallenges();
    }
    if (action === "repeat") {
      const length = challengeDaysBetween(c.start, c.end) + 1;
      return openChallengeModal(null, { title: c.title, area: c.area, days: length, weekdays: c.weekdays, why: c.why, habits: c.habits.map((h) => h.title), goals: c.goals.map((g) => g.title) });
    }
  });
  // Diário e reflexão: salvam ao sair do campo (sem redesenhar enquanto digita).
  wrap.addEventListener("change", (event) => {
    const el = event.target;
    if (el.dataset.chNote) {
      const c = challengeState.find((x) => x.id === el.dataset.chNote);
      if (!c) return;
      const text = el.value.trim();
      if (text) c.notes[el.dataset.day] = text; else delete c.notes[el.dataset.day];
      saveChallenges();
      // Sem redesenhar: o change vem do blur, e trocar a tela aqui engoliria o
      // toque que a pessoa acabou de dar em outro dia ou botão.
      $$(`#challengeSection .ch-cell[data-day="${el.dataset.day}"]`).forEach((cell) => cell.classList.toggle("noted", Boolean(text)));
      showToast("Anotação guardada.");
    } else if (el.dataset.chReflection) {
      const c = challengeState.find((x) => x.id === el.dataset.chReflection);
      if (!c) return;
      c.reflection = el.value.trim();
      saveChallenges();
      showToast("Reflexão guardada.");
    }
  });
  wrap.addEventListener("submit", (event) => {
    const form = event.target.closest("[data-ch-goal-form]");
    if (!form) return;
    event.preventDefault();
    const c = challengeState.find((x) => x.id === form.dataset.chGoalForm);
    const title = form.elements.namedItem("goal").value.trim();
    if (!c || !title) return;
    c.goals.push({ id: makeId(), title, done: false });
    saveChallenges();
    renderChallenges();
    $("#challengeSection [data-ch-goal-form] input")?.focus();
  });

  const f = $("#challengeForm");
  f?.addEventListener("submit", submitChallenge);
  f?.addEventListener("input", (event) => { if (["start", "days"].includes(event.target.name)) updateChallengeEndHint(); });
  $("#challengeLengths")?.addEventListener("click", (event) => {
    const b = event.target.closest("[data-len]");
    if (!b) return;
    f.elements.namedItem("days").value = b.dataset.len;
    updateChallengeEndHint();
  });
  const bindRows = (containerId, addId, kind) => {
    $(addId)?.addEventListener("click", () => {
      $(containerId).insertAdjacentHTML("beforeend", challengeRowHtml(kind, { id: makeId(), title: "" }));
      $(containerId).lastElementChild.querySelector("input").focus();
    });
    $(containerId)?.addEventListener("click", (event) => {
      const del = event.target.closest(".ch-row-del");
      if (del) del.closest(".ch-form-row").remove();
    });
  };
  bindRows("#challengeHabits", "#challengeAddHabit", "habit");
  bindRows("#challengeGoals", "#challengeAddGoal", "goal");
  $("#challengeClose")?.addEventListener("click", closeChallengeModal);
  $("#challengeCancel")?.addEventListener("click", closeChallengeModal);
  $("#challengeDelete")?.addEventListener("click", deleteChallenge);
  $("#challengeBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeChallengeModal(); });
}
