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
  { title: "30 dias de movimento", area: "saude", days: 30, habits: [{ title: "Treinar ou caminhar 30 min", freq: "weekly", times: 4 }, "Beber 2 L de água"] },
  { title: "21 dias de leitura", area: "mente", days: 21, habits: ["Ler 15 páginas"] },
  { title: "7 dias de detox digital", area: "mente", days: 7, habits: ["Sem celular na primeira hora do dia", "Telas desligadas 1 h antes de dormir"] },
  { title: "30 dias sem compras por impulso", area: "financas", days: 30, habits: ["Não comprar nada fora da lista", "Anotar todos os gastos do dia"], goals: ["Guardar o que sobrar no fim do mês"] },
  { title: "21 dias de estudo diário", area: "estudos", days: 21, weekdays: [1, 2, 3, 4, 5], habits: ["Estudar 1 h com foco", "Revisar o conteúdo do dia anterior"] },
  { title: "14 dias de presença", area: "relacoes", days: 14, habits: ["Mandar mensagem para alguém querido", "Uma refeição sem celular"] },
  { title: "30 dias de casa em ordem", area: "casa", days: 30, habits: ["Louça zerada antes de dormir", { title: "Faxina de 1 h", freq: "weekly", times: 1 }, { title: "Arrumar por 15 min", freq: "weekdays", days: [1, 2, 3, 4, 5] }] },
  { title: "21 dias de autocuidado", area: "autocuidado", days: 21, habits: ["Rotina de skin care completa", "Dormir antes das 23 h"] }
];
const CHALLENGE_WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
// Com que frequência cada hábito vale: todo dia do desafio, só em certos dias
// da semana, ou um número de vezes por semana (sem dia marcado — "3x na semana").
const CHALLENGE_FREQS = ["daily", "weekdays", "weekly"];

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
    const activeWeekdays = weekdays.length ? weekdays : [0, 1, 2, 3, 4, 5, 6];
    const habits = (Array.isArray(c.habits) ? c.habits : []).map((h) => {
      const days = [...new Set((Array.isArray(h && h.days) ? h.days : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
      // Sem frequência (desafios criados antes dos hábitos semanais): todo dia.
      let freq = CHALLENGE_FREQS.includes(h && h.freq) ? h.freq : "daily";
      if (freq === "weekdays" && !days.length) freq = "daily";
      return {
        id: str(h && h.id, 80) || makeId(),
        title: str(h && h.title, 80).trim(),
        freq,
        days: freq === "weekdays" ? days : [],
        // Mais vezes do que os dias que o desafio tem na semana seria meta
        // impossível (ficaria sempre "atrasada").
        times: freq === "weekly" ? Math.max(1, Math.min(activeWeekdays.length, Math.round(Number(h && h.times) || 1))) : 0
      };
    }).filter((h) => h.title).slice(0, 12);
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
      weekdays: activeWeekdays,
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
// Dia dentro do período e que não é folga do desafio.
function challengeOnDay(c, iso) {
  return iso >= c.start && iso <= challengeLastDay(c) && c.weekdays.includes(challengeWeekday(iso));
}
// Hábitos que vencem NESTE dia (os semanais não vencem em dia nenhum: valem
// pela conta da semana).
function challengeHabitDueOn(c, h, iso) {
  if (!challengeOnDay(c, iso)) return false;
  if (h.freq === "weekly") return false;
  if (h.freq === "weekdays") return h.days.includes(challengeWeekday(iso));
  return true;
}
function challengeDueHabits(c, iso) {
  return c.habits.filter((h) => challengeHabitDueOn(c, h, iso));
}
function challengeWeeklyHabits(c) {
  return c.habits.filter((h) => h.freq === "weekly");
}
function challengeDoneCount(c, iso) {
  const marks = c.log[iso] || {};
  return challengeDueHabits(c, iso).filter((h) => marks[h.id]).length;
}
// "Dia cumprido" olha só o que vencia no dia (hábito semanal não estraga o dia).
function challengeDayPerfect(c, iso) {
  const due = challengeDueHabits(c, iso);
  return due.length > 0 && due.every((h) => (c.log[iso] || {})[h.id]);
}
// ---- Semana (segunda a domingo) ----
function challengeWeekStart(iso) {
  return challengeAddDays(iso, -((challengeWeekday(iso) + 6) % 7));
}
function challengeWeekDays(c, iso) {
  const start = challengeWeekStart(iso);
  const last = challengeLastDay(c);
  const out = [];
  for (let i = 0; i < 7; i++) {
    const d = challengeAddDays(start, i);
    if (d >= c.start && d <= last) out.push(d);
  }
  return out;
}
function challengeWeeklyDone(c, h, iso) {
  return challengeWeekDays(c, iso).filter((d) => (c.log[d] || {})[h.id]).length;
}
// Semana pela metade (a primeira e a última do desafio, ou com folgas): a meta
// cai na mesma proporção, nunca abaixo de 1.
function challengeWeeklyTarget(c, h, iso) {
  const days = challengeWeekDays(c, iso).filter((d) => c.weekdays.includes(challengeWeekday(d))).length;
  const full = c.weekdays.length || 7;
  if (!days) return 0;
  return Math.max(1, Math.min(h.times, Math.round((h.times * days) / full)));
}
function challengeWeeklyMet(c, h, iso) {
  const target = challengeWeeklyTarget(c, h, iso);
  return target === 0 || challengeWeeklyDone(c, h, iso) >= target;
}
// Falta mais do que os dias que ainda restam na semana: precisa ser hoje.
function challengeWeeklyUrgent(c, h, iso) {
  if (challengeWeeklyMet(c, h, iso)) return false;
  if ((c.log[iso] || {})[h.id]) return false; // já marcado hoje: não dá para fazer de novo
  const missing = challengeWeeklyTarget(c, h, iso) - challengeWeeklyDone(c, h, iso);
  const left = challengeWeekDays(c, iso).filter((d) => d >= iso && c.weekdays.includes(challengeWeekday(d)) && !(c.log[d] || {})[h.id]).length;
  return missing >= left;
}
function challengeWeeklyPending(c, iso, onlyUrgent) {
  return challengeWeeklyHabits(c).filter((h) => (onlyUrgent ? challengeWeeklyUrgent(c, h, iso) : !challengeWeeklyMet(c, h, iso)));
}
// Pode marcar/desmarcar este hábito neste dia?
function challengeCanMark(c, h, iso) {
  if (iso > today()) return false;
  return h.freq === "weekly" ? challengeOnDay(c, iso) : challengeHabitDueOn(c, h, iso);
}
// Semanas do desafio que já valem (as que passaram e a atual quando batida).
function challengeCountedWeeks(c, h, iso) {
  const starts = [...new Set(challengeDates(c).map(challengeWeekStart))].sort();
  return starts.filter((w) => {
    const days = challengeWeekDays(c, w);
    const ended = days[days.length - 1] < iso;
    return challengeWeeklyTarget(c, h, w) > 0 && (ended || challengeWeeklyMet(c, h, w));
  });
}
function challengeStats(c, iso = today()) {
  const dates = challengeDates(c);
  const scheduled = dates.filter((d) => challengeDueHabits(c, d).length > 0);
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
  const dueTotal = counted.reduce((n, d) => n + challengeDueHabits(c, d).length, 0);
  // Semanas já valendo dos hábitos "x vezes por semana" (entram na conta geral:
  // sem isso, um desafio só de hábitos semanais mostrava 0%).
  let weeklyMet = 0;
  let weeklyTotal = 0;
  let weeklyChecks = 0;
  let weeklyTargets = 0;
  challengeWeeklyHabits(c).forEach((h) => {
    challengeCountedWeeks(c, h, iso).forEach((w) => {
      const target = challengeWeeklyTarget(c, h, w);
      weeklyTotal++;
      weeklyTargets += target;
      weeklyChecks += Math.min(challengeWeeklyDone(c, h, w), target);
      if (challengeWeeklyMet(c, h, w)) weeklyMet++;
    });
  });
  return {
    calendarTotal: dates.length,
    dayNumber: Math.min(dates.length, Math.max(0, challengeDaysBetween(c.start, iso) + 1)),
    scheduledTotal: scheduled.length,
    countedDays: counted.length,
    perfectDays: perfect,
    rate: dueTotal + weeklyTargets ? Math.round(((checks + weeklyChecks) / (dueTotal + weeklyTargets)) * 100) : 0,
    weeklyMet,
    weeklyTotal,
    hasWeekly: challengeWeeklyHabits(c).length > 0,
    streak,
    bestStreak: best,
    remaining: Math.max(0, challengeDaysBetween(iso, challengeLastDay(c))),
    habitRates: c.habits.map((h) => {
      if (h.freq === "weekly") {
        const weeks = challengeCountedWeeks(c, h, iso);
        return { habit: h, weekly: true, done: weeks.filter((w) => challengeWeeklyMet(c, h, w)).length, of: weeks.length, unit: "semanas na meta" };
      }
      const days = counted.filter((d) => challengeHabitDueOn(c, h, d));
      return { habit: h, weekly: false, done: days.filter((d) => (c.log[d] || {})[h.id]).length, of: days.length, unit: "dias" };
    })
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
  return challengeState.filter((c) => {
    if (challengeStatus(c, iso) !== "active" || !challengeOnDay(c, iso)) return false;
    const due = challengeDueHabits(c, iso);
    return (due.length > 0 && !challengeDayPerfect(c, iso)) || challengeWeeklyPending(c, iso, true).length > 0;
  });
}
function updateChallengeNavCount() {
  const el = $("#challengeCount");
  if (!el) return;
  const n = challengesPendingToday().length;
  el.textContent = n;
  el.classList.toggle("hidden", !n);
}
function toggleChallengeHabit(c, iso, habitId) {
  const habit = c && c.habits.find((h) => h.id === habitId);
  if (!habit || !challengeCanMark(c, habit, iso)) return;
  const wasPerfect = challengeDayPerfect(c, iso);
  const weekWasMet = habit.freq === "weekly" && challengeWeeklyMet(c, habit, iso);
  const day = { ...(c.log[iso] || {}) };
  if (day[habitId]) delete day[habitId]; else day[habitId] = true;
  if (Object.keys(day).length) c.log[iso] = day; else delete c.log[iso];
  saveChallenges();
  if (habit.freq === "weekly" && !weekWasMet && challengeWeeklyMet(c, habit, iso)) {
    showToast(`Meta da semana batida: ${habit.title} ✅`);
  } else if (!wasPerfect && challengeDayPerfect(c, iso)) {
    const stats = challengeStats(c);
    showToast(iso === today() && stats.streak > 1 ? `Dia cumprido! 🔥 ${stats.streak} seguidos` : "Dia cumprido! ✨");
  }
}
function challengePeriodLabel(c) {
  const last = challengeLastDay(c);
  const days = challengeDaysBetween(c.start, last) + 1;
  return `${formatShortDate(c.start)} → ${formatShortDate(last)} · ${days} ${days === 1 ? "dia" : "dias"}`;
}
// "21 a 27 de set": a semana (segunda a domingo) recortada pelo período.
function challengeWeekLabel(c, iso) {
  const days = challengeWeekDays(c, iso);
  if (!days.length) return "";
  const first = formatShortDate(days[0]);
  const last = formatShortDate(days[days.length - 1]);
  return first === last ? first : `${first} a ${last}`;
}
function challengeHabitFreqLabel(h) {
  if (h.freq === "weekly") return `${h.times}× por semana`;
  if (h.freq === "weekdays") return [1, 2, 3, 4, 5, 6, 0].filter((d) => h.days.includes(d)).map((d) => CHALLENGE_WEEKDAYS[d]).join(", ");
  return "todo dia";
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
function challengeHabitButton(c, h, iso, extra) {
  const marked = Boolean((c.log[iso] || {})[h.id]);
  const locked = !challengeCanMark(c, h, iso);
  return `<li><button type="button" class="ch-habit${marked ? " done" : ""}" data-ch="toggle" data-id="${escapeHtml(c.id)}" data-habit="${escapeHtml(h.id)}" data-day="${iso}" aria-pressed="${marked}"${locked ? " disabled" : ""}>
    <span class="ch-check" aria-hidden="true">${marked ? "✓" : ""}</span><span class="ch-habit-name">${escapeHtml(h.title)}</span>${extra || ""}
  </button></li>`;
}
// Hábitos que vencem no dia.
function challengeHabitButtons(c, iso) {
  const due = challengeDueHabits(c, iso);
  if (!due.length) return "";
  return `<ul class="ch-habits">${due.map((h) => challengeHabitButton(c, h, iso, h.freq === "weekdays" ? `<span class="ch-freq-tag">${escapeHtml(challengeHabitFreqLabel(h))}</span>` : "")).join("")}</ul>`;
}
// Hábitos "x vezes por semana": marcam no dia escolhido e contam na semana.
function challengeWeeklyBlock(c, iso) {
  const weekly = challengeWeeklyHabits(c);
  if (!weekly.length) return "";
  const canMark = challengeOnDay(c, iso) && iso <= today();
  return `
    <div class="ch-today-head"><span>Na semana</span><small>${escapeHtml(challengeWeekLabel(c, iso))}</small></div>
    <ul class="ch-habits">${weekly.map((h) => {
      const done = challengeWeeklyDone(c, h, iso);
      const target = challengeWeeklyTarget(c, h, iso);
      const met = challengeWeeklyMet(c, h, iso);
      const urgent = challengeWeeklyUrgent(c, h, iso);
      const tag = `<span class="ch-freq-tag${met ? " met" : urgent ? " urgent" : ""}">${done}/${target || h.times} na semana</span>`;
      return canMark ? challengeHabitButton(c, h, iso, tag) : `<li><span class="ch-habit static">
        <span class="ch-check${met ? " on" : ""}" aria-hidden="true">${met ? "✓" : ""}</span><span class="ch-habit-name">${escapeHtml(h.title)}</span>${tag}
      </span></li>`;
    }).join("")}</ul>`;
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
    const dueToday = challengeDueHabits(c, iso);
    return `
      <article class="ch-card" style="--ch:${area.color}">
        <div class="ch-card-top">
          <span class="ch-icon" aria-hidden="true">${area.icon}</span>
          <button type="button" class="ch-card-title" data-ch="open" data-id="${escapeHtml(c.id)}"><strong>${escapeHtml(c.title)}</strong><small>${escapeHtml(area.label)} · dia ${stats.dayNumber} de ${stats.calendarTotal}</small></button>
          ${stats.streak ? `<span class="ch-badge" title="Dias seguidos cumpridos">🔥 ${stats.streak}</span>` : ""}
        </div>
        <div class="ch-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Tempo do desafio"><i style="width:${pct}%"></i></div>
        <p class="ch-muted">${stats.remaining ? `${plural(stats.remaining, "dia", "dias")} para terminar` : "Último dia!"}${stats.countedDays ? ` · ${stats.perfectDays} de ${stats.countedDays} ${stats.countedDays === 1 ? "dia cumprido" : "dias cumpridos"}` : ""}</p>
        ${dueToday.length ? `<div class="ch-today-head"><span>Hoje</span><small>${done}/${dueToday.length}</small></div>${challengeHabitButtons(c, iso)}` : ""}
        ${challengeWeeklyBlock(c, iso)}
        ${!challengeOnDay(c, iso) ? `<p class="ch-rest">Hoje é folga neste desafio (${escapeHtml(challengeWeekdaysLabel(c))}).</p>`
          : !dueToday.length && !challengeWeeklyHabits(c).length ? `<p class="ch-rest">Nada para marcar hoje.</p>` : ""}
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
    const onDay = challengeOnDay(c, d);
    const due = challengeDueHabits(c, d);
    const doneN = challengeDoneCount(c, d);
    const weekMarks = challengeWeeklyHabits(c).filter((h) => (c.log[d] || {})[h.id]).length;
    let cls = "rest";
    if (onDay) {
      if (d > iso) cls = "future";
      else if (!due.length) cls = weekMarks ? "week" : "free";   // dia sem hábito vencendo
      else if (challengeDayPerfect(c, d)) cls = "full";
      else if (doneN) cls = "partial";
      else cls = d === iso ? "open" : "miss";
    }
    const clickable = onDay && d <= iso;
    const dayInfo = !onDay ? "folga"
      : d > iso ? "ainda não chegou"
      : due.length ? `${doneN} de ${due.length} ${due.length === 1 ? "hábito" : "hábitos"}`
      : weekMarks ? plural(weekMarks, "hábito da semana", "hábitos da semana") + " marcado"
      : "nada vencia neste dia";
    const label = `${formatShortDate(d)}: ${dayInfo}${c.notes[d] ? " · tem anotação" : ""}`;
    return `<button type="button" class="ch-cell ${cls}${d === iso ? " today" : ""}${d === sel ? " selected" : ""}${c.notes[d] ? " noted" : ""}" ${clickable ? `data-ch="day" data-day="${d}"` : "disabled"} title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${Number(d.slice(8))}</button>`;
  });
  const selDue = challengeDueHabits(c, sel);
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
        ${stats.scheduledTotal ? `
          <div><span>Sequência</span><strong>${stats.streak ? `🔥 ${stats.streak}` : "—"}</strong><small>${stats.streak === 1 ? "dia seguido" : "dias seguidos"}</small></div>
          <div><span>Melhor</span><strong>${stats.bestStreak || "—"}</strong><small>maior sequência</small></div>
          <div><span>Cumpridos</span><strong>${stats.perfectDays}<em>/${stats.countedDays}</em></strong><small>dias com tudo feito</small></div>` : ""}
        ${stats.hasWeekly ? `<div><span>Semanas</span><strong>${stats.weeklyMet}<em>/${stats.weeklyTotal}</em></strong><small>na meta da semana</small></div>` : ""}
        <div><span>Hábitos</span><strong>${stats.rate}%</strong><small>do que foi marcado</small></div>
      </div>` : ""}
    <div class="ch-detail-grid">
      <section class="ch-panel" style="--ch:${area.color}">
        ${status === "upcoming" ? `<h3 class="ch-h3">Ainda não começou</h3><p class="ch-muted">Os hábitos aparecem aqui a partir de ${escapeHtml(formatFullDate(c.start))}.</p><ul class="ch-habits">${c.habits.map((h) => `<li><span class="ch-habit static"><span class="ch-check" aria-hidden="true"></span><span class="ch-habit-name">${escapeHtml(h.title)}</span><span class="ch-freq-tag">${escapeHtml(challengeHabitFreqLabel(h))}</span></span></li>`).join("")}</ul>` : `
          <div class="ch-today-head"><span>${sel === iso ? "Hoje" : escapeHtml(formatFullDate(sel))}</span>${selDue.length ? `<small>${challengeDoneCount(c, sel)}/${selDue.length}</small>` : ""}</div>
          ${selDue.length ? challengeHabitButtons(c, sel) : `<p class="ch-rest">${challengeOnDay(c, sel) ? "Nada marcado para este dia." : "Dia de folga neste desafio."}</p>`}
          ${challengeWeeklyBlock(c, sel)}
          <label class="ch-note-label">Diário do dia
            <textarea rows="3" maxlength="1000" data-ch-note="${escapeHtml(c.id)}" data-day="${sel}" placeholder="Como foi? O que ajudou, o que atrapalhou…">${escapeHtml(c.notes[sel] || "")}</textarea>
          </label>`}
      </section>
      <section class="ch-panel" style="--ch:${area.color}">
        <h3 class="ch-h3">O período <small>toque num dia para marcar ou escrever</small></h3>
        <div class="ch-cal-head">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<span>${CHALLENGE_WEEKDAYS[d].slice(0, 1)}</span>`).join("")}</div>
        <div class="ch-cal">${"<span></span>".repeat(pad)}${cells.join("")}</div>
        <div class="ch-legend"><span><i class="full"></i>cumprido</span><span><i class="partial"></i>em parte</span><span><i class="miss"></i>não feito</span>${stats.hasWeekly ? `<span><i class="week"></i>hábito da semana</span>` : ""}<span><i class="rest"></i>folga</span></div>
      </section>
    </div>
    ${status !== "upcoming" && (stats.countedDays || stats.weeklyTotal) ? `
      <section class="ch-panel" style="--ch:${area.color}">
        <h3 class="ch-h3">Cada hábito</h3>
        <ul class="ch-bars">${stats.habitRates.map((r) => {
          const pct = r.of ? Math.round((r.done / r.of) * 100) : 0;
          return `<li><span>${escapeHtml(r.habit.title)} <em>${escapeHtml(challengeHabitFreqLabel(r.habit))}</em></span><b>${r.done}/${r.of} ${escapeHtml(r.unit)}</b><div class="ch-progress"><i style="width:${pct}%"></i></div></li>`;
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
        <p class="ch-muted">${stats.scheduledTotal ? `${stats.perfectDays} de ${stats.countedDays} dias cumpridos · ` : ""}${stats.hasWeekly ? `${stats.weeklyMet} de ${plural(stats.weeklyTotal, "semana", "semanas")} na meta · ` : ""}${stats.rate}% dos hábitos${stats.scheduledTotal ? ` · melhor sequência de ${plural(stats.bestStreak, "dia", "dias")}` : ""}${c.goals.length ? ` · ${c.goals.filter((g) => g.done).length} de ${plural(c.goals.length, "meta", "metas")}` : ""}.</p>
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
  const freq = CHALLENGE_FREQS.includes(item.freq) ? item.freq : "daily";
  const days = Array.isArray(item.days) ? item.days : [];
  const rowId = escapeHtml(item.id || makeId());
  return `<div class="ch-form-row${kind === "habit" ? " with-freq" : ""}" data-row-id="${rowId}" data-freq="${freq}">
    <input class="ch-row-input" maxlength="${kind === "goal" ? 120 : 80}" placeholder="${kind === "goal" ? "Ex.: correr 5 km sem parar" : "Ex.: ler 10 páginas"}" value="${escapeHtml(item.title || "")}" aria-label="${kind === "goal" ? "Meta" : "Hábito"}" />
    <button type="button" class="icon-button ch-row-del" aria-label="Remover">×</button>
    ${kind === "habit" ? `<div class="ch-freq-row">
      <select class="ch-freq" aria-label="Com que frequência">
        <option value="daily"${freq === "daily" ? " selected" : ""}>Todo dia</option>
        <option value="weekdays"${freq === "weekdays" ? " selected" : ""}>Em dias certos</option>
        <option value="weekly"${freq === "weekly" ? " selected" : ""}>Vezes por semana</option>
      </select>
      <div class="ch-freq-days">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="ch-daychk sm"><input type="checkbox" value="${d}" ${days.includes(d) ? "checked" : ""} /><span>${CHALLENGE_WEEKDAYS[d].slice(0, 1)}</span></label>`).join("")}</div>
      <label class="ch-freq-times">
        <input type="number" class="ch-times" min="1" max="7" inputmode="numeric" value="${Number(item.times) > 0 ? Number(item.times) : 3}" aria-label="Vezes por semana" /> <span>× por semana</span>
      </label>
    </div>` : ""}
  </div>`;
}
function readChallengeRows(container) {
  return [...container.querySelectorAll(".ch-form-row")].map((row) => {
    const select = row.querySelector(".ch-freq");
    const freq = select ? select.value : "daily";
    const days = [...row.querySelectorAll(".ch-freq-days input:checked")].map((i) => Number(i.value));
    return {
      id: row.dataset.rowId,
      title: row.querySelector(".ch-row-input").value.trim(),
      ...(select ? { freq: freq === "weekdays" && !days.length ? "daily" : freq, days, times: Number(row.querySelector(".ch-times").value) || 1 } : {})
    };
  }).filter((r) => r.title);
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
  const habits = challenge ? challenge.habits : (src.habits || []).map((h) => (typeof h === "string" ? { id: makeId(), title: h } : { id: makeId(), ...h }));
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
      if (challengeStatus(c, iso) !== "active" || !challengeOnDay(c, iso)) continue;
      const fireAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm);
      if (fireAt.getTime() <= now.getTime()) continue;
      const missing = challengeDueHabits(c, iso).filter((h) => !(c.log[iso] || {})[h.id]).map((h) => h.title)
        .concat(challengeWeeklyPending(c, iso, false).map((h) => `${h.title} (${challengeWeeklyDone(c, h, iso)}/${challengeWeeklyTarget(c, h, iso)} na semana)`));
      if (!missing.length) continue;
      items.push({
        taskId: `challenge-${c.id}-${iso}`,
        title: `${challengeArea(c.area).icon} ${c.title}`,
        body: "Falta: " + missing.slice(0, 3).join(" · ") + (missing.length > 3 ? "…" : ""),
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
      if (!Object.keys(c.log[c.endedAt] || {}).length && c.endedAt > c.start) c.endedAt = challengeAddDays(c.endedAt, -1);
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
      return openChallengeModal(null, { title: c.title, area: c.area, days: length, weekdays: c.weekdays, why: c.why, habits: c.habits.map((h) => ({ title: h.title, freq: h.freq, days: h.days, times: h.times })), goals: c.goals.map((g) => g.title) });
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
  $("#challengeHabits")?.addEventListener("change", (event) => {
    const select = event.target.closest(".ch-freq");
    if (select) select.closest(".ch-form-row").dataset.freq = select.value;
  });
  bindRows("#challengeHabits", "#challengeAddHabit", "habit");
  bindRows("#challengeGoals", "#challengeAddGoal", "goal");
  $("#challengeClose")?.addEventListener("click", closeChallengeModal);
  $("#challengeCancel")?.addEventListener("click", closeChallengeModal);
  $("#challengeDelete")?.addEventListener("click", deleteChallenge);
  $("#challengeBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeChallengeModal(); });
}
