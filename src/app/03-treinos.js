/* ============================= TREINOS ============================= */
// Cronograma semanal (treinos planejados por dia da semana, com exercícios,
// séries, repetições e carga) + registro do que foi feito. Documento próprio
// no Firestore (WORKOUT_ROW_ID), sincronizado e com backup diário como os
// outros módulos. Lembrete push no horário de cada treino planejado.
const WORKOUT_ROW_ID = 8;
const WORKOUT_TYPES = ["Musculação", "Corrida", "Caminhada", "Bicicleta", "Natação", "Funcional", "Yoga / Pilates", "Luta", "Esporte", "Outro"];
const WORKOUT_TYPE_ICONS = { "Musculação": "🏋️", "Corrida": "🏃", "Caminhada": "🚶", "Bicicleta": "🚴", "Natação": "🏊", "Funcional": "🤸", "Yoga / Pilates": "🧘", "Luta": "🥊", "Esporte": "⚽", "Outro": "💪" };
const WORKOUT_WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const WORKOUT_EFFORT = ["", "Muito leve", "Leve", "Moderado", "Puxado", "Máximo"];
let workoutState = defaultWorkoutState();
let workoutTab = "today";
let workoutEditingPlanId = null;
let workoutEditingLogId = null;

function defaultWorkoutState() {
  return { plans: [], logs: [], skips: [], reminders: true, weeklyGoal: 0 };
}
function workoutStorageKey() {
  return "ritmo-workouts-v1:" + (authUser ? authUser.uid : "anon");
}
function normalizeWorkouts(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const str = (v, max) => String(v == null ? "" : v).slice(0, max);
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const type = (v) => (WORKOUT_TYPES.includes(v) ? v : "Outro");
  const exercise = (e) => ({
    id: str(e && e.id, 80) || makeId(),
    name: str(e && e.name, 80).trim(),
    sets: Math.max(0, Math.min(50, Math.round(num(e && e.sets)))),
    reps: str(e && e.reps, 20).trim(),          // texto: "10", "8-12", "30 s"
    load: str(e && e.load, 20).trim(),          // texto: "20 kg", "elástico"
    done: e && e.done === false ? false : true
  });
  return {
    plans: (Array.isArray(r.plans) ? r.plans : []).map((p) => ({
      id: str(p && p.id, 80) || makeId(),
      name: str(p && p.name, 80).trim(),
      type: type(p && p.type),
      days: [...new Set((Array.isArray(p && p.days) ? p.days : []).map(Number).filter((d) => d >= 0 && d <= 6))].sort(),
      time: /^\d{2}:\d{2}$/.test(String((p && p.time) || "")) ? p.time : "",
      minutes: Math.max(0, Math.min(600, Math.round(num(p && p.minutes)))),
      exercises: (Array.isArray(p && p.exercises) ? p.exercises : []).map(exercise).filter((e) => e.name).slice(0, 40),
      notes: str(p && p.notes, 500),
      active: !(p && p.active === false),
      createdAt: num(p && p.createdAt) || Date.now()
    })).filter((p) => p.name),
    logs: (Array.isArray(r.logs) ? r.logs : []).map((l) => ({
      id: str(l && l.id, 80) || makeId(),
      date: isoDate(l && l.date),
      planId: str(l && l.planId, 80),
      name: str(l && l.name, 80).trim(),
      type: type(l && l.type),
      minutes: Math.max(0, Math.min(1440, Math.round(num(l && l.minutes)))),
      effort: Math.max(0, Math.min(5, Math.round(num(l && l.effort)))),
      distance: Math.max(0, Math.round(num(l && l.distance) * 100) / 100),
      exercises: (Array.isArray(l && l.exercises) ? l.exercises : []).map(exercise).filter((e) => e.name).slice(0, 40),
      notes: str(l && l.notes, 1000),
      createdAt: num(l && l.createdAt) || Date.now()
    })).filter((l) => l.date && l.name).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 1500),
    // Treinos planejados que a pessoa marcou como "pular" em um dia.
    skips: (Array.isArray(r.skips) ? r.skips : []).map((s) => ({ date: isoDate(s && s.date), planId: str(s && s.planId, 80) }))
      .filter((s) => s.date && s.planId && s.date >= toIsoDate(new Date(Date.now() - 60 * 86400000))),
    reminders: r.reminders !== false,
    weeklyGoal: Math.max(0, Math.min(21, Math.round(num(r.weeklyGoal))))
  };
}
function saveWorkouts() {
  try { localStorage.setItem(workoutStorageKey(), JSON.stringify(workoutState)); } catch (e) { console.warn("localStorage treinos:", e); }
  syncWorkoutsToCloud();
  syncPushRemindersSoon();
}
function syncWorkoutsToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!workoutHydrated) return deferCloudWrite(WORKOUT_ROW_ID);
  fsSet(WORKOUT_ROW_ID, workoutState).catch((error) => console.warn("Workout sync error:", error));
}
function applyWorkoutsRemote(data) {
  workoutHydrated = true;
  if (!data) return;
  if (isTypingNow()) { retryRemoteApplyLater("workouts", () => applyWorkoutsRemote(data)); return; }
  workoutState = normalizeWorkouts(data);
  try { localStorage.setItem(workoutStorageKey(), JSON.stringify(workoutState)); } catch {}
  if (currentView === "workout") renderWorkouts();
  syncPushRemindersSoon();
}
function listenToWorkouts() {
  if (!fsDb) return;
  try { workoutState = normalizeWorkouts(JSON.parse(localStorage.getItem(workoutStorageKey()) || "null")); } catch { workoutState = defaultWorkoutState(); }
  return fsWatch(WORKOUT_ROW_ID, (data) => {
    if (data) applyWorkoutsRemote(data);
    else workoutHydrated = true;
  });
}

// ---- Cálculos ----
function workoutWeekStart(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // segunda-feira
  return d;
}
function workoutWeekDays(offset = 0) {
  const start = workoutWeekStart();
  start.setDate(start.getDate() + offset * 7);
  return Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}
function workoutPlansOn(date) {
  const wd = date.getDay();
  return workoutState.plans.filter((p) => p.active && p.days.includes(wd))
    .sort((a, b) => (a.time || "99").localeCompare(b.time || "99") || a.name.localeCompare(b.name));
}
function workoutLogsOn(iso) {
  return workoutState.logs.filter((l) => l.date === iso);
}
function workoutPlanStatus(plan, iso) {
  const log = workoutState.logs.find((l) => l.date === iso && l.planId === plan.id);
  if (log) return { state: "done", log };
  if (workoutState.skips.some((s) => s.date === iso && s.planId === plan.id)) return { state: "skipped" };
  return { state: iso < today() ? "missed" : "pending" };
}
function workoutPlannedPerWeek() {
  return workoutState.plans.filter((p) => p.active).reduce((n, p) => n + p.days.length, 0);
}
function workoutWeeklyTarget() {
  return workoutState.weeklyGoal || workoutPlannedPerWeek();
}
function workoutWeekStats(offset = 0) {
  const days = workoutWeekDays(offset).map(toIsoDate);
  const logs = workoutState.logs.filter((l) => l.date >= days[0] && l.date <= days[6]);
  return { days, count: logs.length, minutes: logs.reduce((n, l) => n + l.minutes, 0), activeDays: new Set(logs.map((l) => l.date)).size };
}
// Semanas seguidas batendo a meta (a semana atual conta se já bateu).
function workoutWeekStreak() {
  const target = workoutWeeklyTarget();
  if (!target) return 0;
  let streak = workoutWeekStats(0).count >= target ? 1 : 0;
  for (let offset = -1; offset > -104; offset--) {
    if (workoutWeekStats(offset).count >= target) streak++; else break;
  }
  return streak;
}
// Última carga registrada de cada exercício (pelo nome), para sugerir na próxima vez.
function workoutLastLoads() {
  const map = new Map();
  [...workoutState.logs].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt).forEach((l) => {
    l.exercises.forEach((e) => { if (e.load && e.done) map.set(e.name.toLowerCase(), e.load); });
  });
  return map;
}
function workoutLoadHistory() {
  const map = new Map();
  [...workoutState.logs].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt).forEach((l) => {
    l.exercises.forEach((e) => {
      if (!e.load || !e.done) return;
      const key = e.name.toLowerCase();
      const entry = map.get(key) || { name: e.name, loads: [] };
      if (entry.loads[entry.loads.length - 1] !== e.load) entry.loads.push(e.load);
      map.set(key, entry);
    });
  });
  return [...map.values()].filter((e) => e.loads.length > 1).sort((a, b) => a.name.localeCompare(b.name));
}
// Exercícios cuja carga subiu no período: compara a última carga antes do
// período com a última dentro dele. Carga é texto ("20 kg", "12,5"); só entra
// quando as duas têm número.
function workoutLoadNumber(load) {
  const m = String(load || "").replace(",", ".").match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}
function workoutLoadIncreases(startIso, endIso) {
  const before = new Map();
  const within = new Map();
  [...workoutState.logs].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt).forEach((l) => {
    if (l.date > endIso) return;
    const target = l.date < startIso ? before : within;
    l.exercises.forEach((e) => {
      if (e.done && workoutLoadNumber(e.load) != null) target.set(e.name.toLowerCase(), { name: e.name, load: e.load });
    });
  });
  const ups = [];
  within.forEach((now, key) => {
    const prev = before.get(key);
    if (prev && workoutLoadNumber(now.load) > workoutLoadNumber(prev.load)) ups.push({ name: now.name, from: prev.load, to: now.load });
  });
  return ups.sort((a, b) => a.name.localeCompare(b.name));
}
function workoutMinutesLabel(min) {
  if (!min) return "";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}h${m ? String(m).padStart(2, "0") : ""}` : `${m} min`;
}
function workoutExerciseLine(e) {
  const detail = [e.sets && e.reps ? `${e.sets}×${e.reps}` : e.sets ? `${e.sets} séries` : e.reps, e.load].filter(Boolean).join(" · ");
  return detail ? `${e.name} (${detail})` : e.name;
}

// ---- Tela ----
function renderWorkouts() {
  const wrap = $("#workoutSection");
  if (!wrap) return;
  const tabs = [["today", "Hoje"], ["plan", "Cronograma"], ["history", "Histórico"]];
  const body = workoutTab === "plan" ? renderWorkoutPlanTab() : workoutTab === "history" ? renderWorkoutHistoryTab() : renderWorkoutTodayTab();
  wrap.innerHTML = `
    <div class="workout-tabs" role="tablist">${tabs.map(([key, label]) => `<button type="button" class="workout-tab${workoutTab === key ? " active" : ""}" data-workout-tab="${key}" role="tab" aria-selected="${workoutTab === key}">${label}</button>`).join("")}</div>
    ${body}`;
}
function renderWorkoutTodayTab() {
  const iso = today();
  const week = workoutWeekDays(0);
  const stats = workoutWeekStats(0);
  const target = workoutWeeklyTarget();
  const streak = workoutWeekStreak();
  const plans = workoutPlansOn(new Date());
  const extraLogs = workoutLogsOn(iso).filter((l) => !plans.some((p) => p.id === l.planId));
  const dayDot = (d) => {
    const dIso = toIsoDate(d);
    const dayPlans = workoutPlansOn(d);
    const done = workoutLogsOn(dIso).length;
    const cls = done ? "done" : dayPlans.length ? (dIso < iso ? "missed" : "planned") : "rest";
    return `<div class="workout-day ${cls}${dIso === iso ? " today" : ""}"><span>${WORKOUT_WEEKDAYS[d.getDay()]}</span><b>${d.getDate()}</b><i>${done ? "✓" : dayPlans.length ? "•" : ""}</i></div>`;
  };
  const planCard = (p) => {
    const st = workoutPlanStatus(p, iso);
    return `
      <article class="workout-card ${st.state}">
        <div class="workout-card-top">
          <span class="workout-icon" aria-hidden="true">${WORKOUT_TYPE_ICONS[p.type] || "💪"}</span>
          <div class="workout-card-title"><strong>${escapeHtml(p.name)}</strong><small>${[p.type, p.time, workoutMinutesLabel(p.minutes)].filter(Boolean).map(escapeHtml).join(" · ")}</small></div>
          ${st.state === "done" ? `<span class="workout-badge done">✓ Feito${st.log.minutes ? " · " + escapeHtml(workoutMinutesLabel(st.log.minutes)) : ""}</span>` : st.state === "skipped" ? `<span class="workout-badge">Pulado</span>` : ""}
        </div>
        ${p.exercises.length ? `<ul class="workout-ex">${p.exercises.map((e) => `<li>${escapeHtml(workoutExerciseLine(e))}</li>`).join("")}</ul>` : ""}
        <div class="workout-actions">
          ${st.state === "done"
            ? `<button type="button" class="workout-link" data-workout="edit-log" data-id="${escapeHtml(st.log.id)}">Ver registro</button>`
            : st.state === "skipped"
              ? `<button type="button" class="workout-link" data-workout="unskip" data-id="${escapeHtml(p.id)}">Desfazer</button>`
              : `<button type="button" class="workout-link" data-workout="skip" data-id="${escapeHtml(p.id)}">Pular hoje</button>
                 <button type="button" class="primary-button workout-primary" data-workout="log-plan" data-id="${escapeHtml(p.id)}">Registrar treino</button>`}
        </div>
      </article>`;
  };
  return `
    <div class="workout-head">
      <div><h2>Treinos de hoje</h2><p class="workout-muted">${escapeHtml(formatFullDate(iso))}</p></div>
      <button type="button" class="secondary-button" data-workout="log-free">+ Treino avulso</button>
    </div>
    <div class="workout-week">${week.map(dayDot).join("")}</div>
    <div class="workout-stats">
      <div><span>Nesta semana</span><strong>${stats.count}${target ? ` de ${target}` : ""}</strong><small>${stats.count === 1 ? "treino" : "treinos"}</small></div>
      <div><span>Tempo</span><strong>${escapeHtml(workoutMinutesLabel(stats.minutes) || "0 min")}</strong><small>${stats.activeDays} ${stats.activeDays === 1 ? "dia ativo" : "dias ativos"}</small></div>
      <div><span>Sequência</span><strong>${streak ? `🔥 ${streak}` : "—"}</strong><small>${streak === 1 ? "semana na meta" : streak ? "semanas na meta" : target ? "bata a meta desta semana" : "monte seu cronograma"}</small></div>
    </div>
    ${plans.length || extraLogs.length ? `
      <div class="workout-list">${plans.map(planCard).join("")}${extraLogs.map((l) => `
        <article class="workout-card done">
          <div class="workout-card-top">
            <span class="workout-icon" aria-hidden="true">${WORKOUT_TYPE_ICONS[l.type] || "💪"}</span>
            <div class="workout-card-title"><strong>${escapeHtml(l.name)}</strong><small>${[l.type, workoutMinutesLabel(l.minutes)].filter(Boolean).map(escapeHtml).join(" · ")}</small></div>
            <span class="workout-badge done">✓ Avulso</span>
          </div>
          <div class="workout-actions"><button type="button" class="workout-link" data-workout="edit-log" data-id="${escapeHtml(l.id)}">Ver registro</button></div>
        </article>`).join("")}</div>`
      : `<div class="workout-empty">${workoutState.plans.length
          ? `<strong>Dia de descanso 😌</strong><p>Nada planejado para hoje. Se treinar mesmo assim, registre como treino avulso.</p>`
          : `<strong>Monte seu cronograma</strong><p>Cadastre seus treinos e os dias da semana de cada um. Eles aparecem aqui no dia certo, com lembrete no horário.</p><button type="button" class="primary-button workout-primary" data-workout="new-plan">+ Criar primeiro treino</button>`}</div>`}`;
}
function renderWorkoutPlanTab() {
  const plans = [...workoutState.plans].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const order = [1, 2, 3, 4, 5, 6, 0];
  return `
    <div class="workout-head">
      <div><h2>Cronograma semanal</h2><p class="workout-muted">${workoutPlannedPerWeek()} ${workoutPlannedPerWeek() === 1 ? "treino planejado" : "treinos planejados"} por semana</p></div>
      <button type="button" class="primary-button workout-primary" data-workout="new-plan">+ Novo treino</button>
    </div>
    <div class="workout-grid">${order.map((wd) => {
      const dayPlans = workoutState.plans.filter((p) => p.active && p.days.includes(wd)).sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
      return `<div class="workout-grid-day${new Date().getDay() === wd ? " today" : ""}"><h4>${WORKOUT_WEEKDAYS[wd]}</h4>${dayPlans.length
        ? dayPlans.map((p) => `<button type="button" class="workout-pill" data-workout="edit-plan" data-id="${escapeHtml(p.id)}">${WORKOUT_TYPE_ICONS[p.type] || "💪"} ${escapeHtml(p.name)}${p.time ? `<small>${escapeHtml(p.time)}</small>` : ""}</button>`).join("")
        : `<span class="workout-rest">descanso</span>`}</div>`;
    }).join("")}</div>
    ${plans.length ? `<div class="workout-plans">${plans.map((p) => `
      <article class="workout-card${p.active ? "" : " paused"}">
        <div class="workout-card-top">
          <span class="workout-icon" aria-hidden="true">${WORKOUT_TYPE_ICONS[p.type] || "💪"}</span>
          <div class="workout-card-title"><strong>${escapeHtml(p.name)}${p.active ? "" : " (pausado)"}</strong><small>${[p.days.length ? p.days.map((d) => WORKOUT_WEEKDAYS[d]).join(", ") : "sem dia definido", p.time, workoutMinutesLabel(p.minutes)].filter(Boolean).map(escapeHtml).join(" · ")}</small></div>
          <button type="button" class="workout-link" data-workout="edit-plan" data-id="${escapeHtml(p.id)}">Editar</button>
        </div>
        ${p.exercises.length ? `<ul class="workout-ex">${p.exercises.map((e) => `<li>${escapeHtml(workoutExerciseLine(e))}</li>`).join("")}</ul>` : ""}
      </article>`).join("")}</div>` : ""}
    <div class="workout-settings">
      <label class="workout-toggle"><input type="checkbox" data-workout-setting="reminders" ${workoutState.reminders ? "checked" : ""} /> <span>Lembrete no horário de cada treino (quando o treino tem horário)</span></label>
      <label class="workout-goal">Meta de treinos por semana
        <input type="number" min="0" max="21" inputmode="numeric" data-workout-setting="weeklyGoal" value="${workoutState.weeklyGoal || ""}" placeholder="${workoutPlannedPerWeek() || "—"}" />
      </label>
      <p class="workout-muted">Sem meta, vale o número de treinos do cronograma.</p>
    </div>`;
}
function renderWorkoutHistoryTab() {
  const logs = workoutState.logs.slice(0, 120);
  const groups = [];
  logs.forEach((l) => {
    const start = toIsoDate(workoutWeekStart(dateOfIso(l.date)));
    let g = groups[groups.length - 1];
    if (!g || g.start !== start) { g = { start, logs: [] }; groups.push(g); }
    g.logs.push(l);
  });
  const loads = workoutLoadHistory();
  return `
    <div class="workout-head">
      <div><h2>Histórico</h2><p class="workout-muted">${workoutState.logs.length} ${workoutState.logs.length === 1 ? "treino registrado" : "treinos registrados"}</p></div>
      <button type="button" class="secondary-button" data-workout="log-free">+ Registrar treino</button>
    </div>
    ${loads.length ? `
      <article class="workout-card">
        <h3 class="workout-h3">📈 Evolução das cargas</h3>
        <ul class="workout-loads">${loads.map((e) => `<li><b>${escapeHtml(e.name)}</b><span>${e.loads.slice(-5).map(escapeHtml).join(" → ")}</span></li>`).join("")}</ul>
      </article>` : ""}
    ${groups.length ? groups.map((g) => {
      const minutes = g.logs.reduce((n, l) => n + l.minutes, 0);
      const end = dateOfIso(g.start); end.setDate(end.getDate() + 6);
      return `<section class="workout-week-group">
        <h3 class="workout-h3">Semana de ${escapeHtml(formatShortDate(g.start))} a ${escapeHtml(formatShortDate(toIsoDate(end)))} <small>${g.logs.length} ${g.logs.length === 1 ? "treino" : "treinos"}${minutes ? " · " + escapeHtml(workoutMinutesLabel(minutes)) : ""}</small></h3>
        <ul class="workout-log-list">${g.logs.map((l) => `
          <li><button type="button" class="workout-log" data-workout="edit-log" data-id="${escapeHtml(l.id)}">
            <span class="workout-icon" aria-hidden="true">${WORKOUT_TYPE_ICONS[l.type] || "💪"}</span>
            <span class="workout-log-main"><strong>${escapeHtml(l.name)}</strong><small>${[formatShortDate(l.date), workoutMinutesLabel(l.minutes), l.distance ? String(l.distance).replace(".", ",") + " km" : "", l.effort ? WORKOUT_EFFORT[l.effort] : ""].filter(Boolean).map(escapeHtml).join(" · ")}</small></span>
          </button></li>`).join("")}</ul>
      </section>`;
    }).join("") : `<div class="workout-empty"><strong>Nenhum treino registrado ainda</strong><p>Registre pela aba Hoje, direto do cronograma, ou como treino avulso.</p></div>`}`;
}

// ---- Modais ----
function workoutExerciseRowsHtml(list, withDone) {
  return list.map((e) => `
    <div class="workout-ex-row${withDone ? " with-done" : ""}" data-ex-id="${escapeHtml(e.id || makeId())}">
      ${withDone ? `<input type="checkbox" class="wx-done" ${e.done === false ? "" : "checked"} aria-label="Feito" />` : ""}
      <input class="wx-name" maxlength="80" placeholder="Exercício" value="${escapeHtml(e.name || "")}" />
      <input class="wx-sets" type="number" min="0" max="50" inputmode="numeric" placeholder="Séries" value="${e.sets || ""}" aria-label="Séries" />
      <input class="wx-reps" maxlength="20" placeholder="Reps" value="${escapeHtml(e.reps || "")}" aria-label="Repetições" />
      <input class="wx-load" maxlength="20" placeholder="Carga" value="${escapeHtml(e.load || "")}" aria-label="Carga" />
      <button type="button" class="icon-button wx-del" aria-label="Remover exercício">×</button>
    </div>`).join("");
}
function readWorkoutExerciseRows(container) {
  return [...container.querySelectorAll(".workout-ex-row")].map((row) => ({
    id: row.dataset.exId,
    name: row.querySelector(".wx-name").value.trim(),
    sets: Number(row.querySelector(".wx-sets").value) || 0,
    reps: row.querySelector(".wx-reps").value.trim(),
    load: row.querySelector(".wx-load").value.trim(),
    done: row.querySelector(".wx-done") ? row.querySelector(".wx-done").checked : true
  })).filter((e) => e.name);
}
function workoutTypeOptions(selected) {
  return WORKOUT_TYPES.map((t) => `<option${t === selected ? " selected" : ""}>${escapeHtml(t)}</option>`).join("");
}

function openWorkoutPlanModal(plan) {
  const f = $("#workoutPlanForm");
  if (!f) return;
  workoutEditingPlanId = plan ? plan.id : null;
  $("#workoutPlanTitle").textContent = plan ? "Editar treino" : "Novo treino";
  f.elements.namedItem("name").value = plan ? plan.name : "";
  f.elements.namedItem("type").innerHTML = workoutTypeOptions(plan ? plan.type : "Musculação");
  f.elements.namedItem("time").value = plan ? plan.time : "";
  f.elements.namedItem("minutes").value = plan && plan.minutes ? plan.minutes : "";
  f.elements.namedItem("notes").value = plan ? plan.notes : "";
  f.elements.namedItem("active").checked = plan ? plan.active : true;
  $("#workoutPlanDays").innerHTML = [1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="workout-daychk"><input type="checkbox" value="${d}" ${plan && plan.days.includes(d) ? "checked" : ""} /><span>${WORKOUT_WEEKDAYS[d]}</span></label>`).join("");
  $("#workoutPlanExercises").innerHTML = workoutExerciseRowsHtml(plan ? plan.exercises : [], false);
  $("#workoutPlanDelete").classList.toggle("hidden", !plan);
  $("#workoutPlanBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("name").focus(), 30);
}
function closeWorkoutPlanModal() {
  $("#workoutPlanBackdrop")?.classList.add("hidden");
  workoutEditingPlanId = null;
}
function submitWorkoutPlan(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const name = f.elements.namedItem("name").value.trim();
  if (!name) return;
  const data = {
    name,
    type: f.elements.namedItem("type").value,
    days: [...$("#workoutPlanDays").querySelectorAll("input:checked")].map((i) => Number(i.value)),
    time: f.elements.namedItem("time").value,
    minutes: Number(f.elements.namedItem("minutes").value) || 0,
    notes: f.elements.namedItem("notes").value.trim(),
    active: f.elements.namedItem("active").checked,
    exercises: readWorkoutExerciseRows($("#workoutPlanExercises"))
  };
  const existing = workoutState.plans.find((p) => p.id === workoutEditingPlanId);
  if (existing) Object.assign(existing, data);
  else workoutState.plans.push({ id: makeId(), createdAt: Date.now(), ...data });
  workoutState = normalizeWorkouts(workoutState);
  saveWorkouts();
  closeWorkoutPlanModal();
  renderWorkouts();
  showToast(data.days.length ? "Treino salvo no cronograma." : "Treino salvo. Escolha os dias da semana para ele aparecer no cronograma.");
}
function deleteWorkoutPlan() {
  const plan = workoutState.plans.find((p) => p.id === workoutEditingPlanId);
  if (!plan || !confirm(`Excluir o treino "${plan.name}" do cronograma? Os registros já feitos continuam no histórico.`)) return;
  workoutState.plans = workoutState.plans.filter((p) => p.id !== plan.id);
  saveWorkouts();
  closeWorkoutPlanModal();
  renderWorkouts();
}

function openWorkoutLogModal({ plan = null, log = null } = {}) {
  const f = $("#workoutLogForm");
  if (!f) return;
  workoutEditingLogId = log ? log.id : null;
  const lastLoads = workoutLastLoads();
  const source = log || plan;
  $("#workoutLogTitle").textContent = log ? "Registro de treino" : plan ? "Registrar: " + plan.name : "Treino avulso";
  f.elements.namedItem("name").value = source ? source.name : "";
  f.elements.namedItem("type").innerHTML = workoutTypeOptions(source ? source.type : "Musculação");
  f.elements.namedItem("date").value = log ? log.date : today();
  f.elements.namedItem("minutes").value = log ? (log.minutes || "") : plan && plan.minutes ? plan.minutes : "";
  f.elements.namedItem("distance").value = log && log.distance ? String(log.distance).replace(".", ",") : "";
  f.elements.namedItem("notes").value = log ? log.notes : "";
  f.elements.namedItem("planId").value = log ? log.planId : plan ? plan.id : "";
  [...f.querySelectorAll("input[name='effort']")].forEach((r) => { r.checked = Number(r.value) === (log ? log.effort : 0); });
  // Do cronograma: já vem com os exercícios e a última carga usada em cada um.
  const exercises = log ? log.exercises : plan ? plan.exercises.map((e) => ({ ...e, id: makeId(), load: lastLoads.get(e.name.toLowerCase()) || e.load, done: true })) : [];
  $("#workoutLogExercises").innerHTML = workoutExerciseRowsHtml(exercises, true);
  $("#workoutLogDelete").classList.toggle("hidden", !log);
  $("#workoutLogBackdrop").classList.remove("hidden");
  setTimeout(() => (source ? f.elements.namedItem("minutes") : f.elements.namedItem("name")).focus(), 30);
}
function closeWorkoutLogModal() {
  $("#workoutLogBackdrop")?.classList.add("hidden");
  workoutEditingLogId = null;
}
function submitWorkoutLog(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const name = f.elements.namedItem("name").value.trim();
  if (!name) return;
  const effortInput = f.querySelector("input[name='effort']:checked");
  const data = {
    name,
    type: f.elements.namedItem("type").value,
    date: f.elements.namedItem("date").value || today(),
    minutes: Number(f.elements.namedItem("minutes").value) || 0,
    distance: Number(String(f.elements.namedItem("distance").value).replace(",", ".")) || 0,
    effort: effortInput ? Number(effortInput.value) : 0,
    notes: f.elements.namedItem("notes").value.trim(),
    planId: f.elements.namedItem("planId").value,
    exercises: readWorkoutExerciseRows($("#workoutLogExercises"))
  };
  const existing = workoutState.logs.find((l) => l.id === workoutEditingLogId);
  if (existing) Object.assign(existing, data);
  else workoutState.logs.push({ id: makeId(), createdAt: Date.now(), ...data });
  workoutState.skips = workoutState.skips.filter((s) => !(s.date === data.date && s.planId === data.planId));
  workoutState = normalizeWorkouts(workoutState);
  saveWorkouts();
  closeWorkoutLogModal();
  renderWorkouts();
  if (!existing) {
    const stats = workoutWeekStats(0);
    const target = workoutWeeklyTarget();
    showToast(target && stats.count === target ? `Meta da semana batida: ${stats.count} de ${target}! 🔥` : "Treino registrado 💪");
  }
}
function deleteWorkoutLog() {
  const log = workoutState.logs.find((l) => l.id === workoutEditingLogId);
  if (!log || !confirm(`Excluir o registro "${log.name}" de ${formatShortDate(log.date)}?`)) return;
  workoutState.logs = workoutState.logs.filter((l) => l.id !== log.id);
  saveWorkouts();
  closeWorkoutLogModal();
  renderWorkouts();
}

// Lembrete push no horário de cada treino planejado dos próximos 7 dias que
// ainda não foi feito nem pulado.
function buildWorkoutPushReminders(now) {
  if (!workoutState.reminders) return [];
  const items = [];
  for (let i = 0; i < 7; i++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const iso = toIsoDate(day);
    workoutPlansOn(day).forEach((p) => {
      if (!p.time || workoutPlanStatus(p, iso).state === "done" || workoutPlanStatus(p, iso).state === "skipped") return;
      const [hh, mm] = p.time.split(":").map(Number);
      const fireAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm);
      if (fireAt.getTime() <= now.getTime()) return;
      const names = p.exercises.slice(0, 3).map((e) => e.name).join(", ");
      items.push({
        taskId: `workout-${p.id}-${iso}`,
        title: `${WORKOUT_TYPE_ICONS[p.type] || "💪"} Hora do treino: ${p.name}`,
        body: [workoutMinutesLabel(p.minutes), names].filter(Boolean).join(" · ") || "Bora? Registre no Ritmo quando terminar.",
        fireAt
      });
    });
  }
  return items;
}

function initWorkouts() {
  const wrap = $("#workoutSection");
  if (!wrap) return;
  wrap.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-workout-tab]");
    if (tab) { workoutTab = tab.dataset.workoutTab; return renderWorkouts(); }
    const btn = event.target.closest("[data-workout]");
    if (!btn) return;
    const action = btn.dataset.workout;
    const plan = workoutState.plans.find((p) => p.id === btn.dataset.id);
    const log = workoutState.logs.find((l) => l.id === btn.dataset.id);
    if (action === "new-plan") return openWorkoutPlanModal(null);
    if (action === "edit-plan" && plan) return openWorkoutPlanModal(plan);
    if (action === "log-plan" && plan) return openWorkoutLogModal({ plan });
    if (action === "log-free") return openWorkoutLogModal({});
    if (action === "edit-log" && log) return openWorkoutLogModal({ log });
    if (action === "skip" && plan) {
      workoutState.skips.push({ date: today(), planId: plan.id });
      saveWorkouts();
      renderWorkouts();
      return showToast(`"${plan.name}" pulado hoje.`);
    }
    if (action === "unskip" && plan) {
      workoutState.skips = workoutState.skips.filter((s) => !(s.date === today() && s.planId === plan.id));
      saveWorkouts();
      return renderWorkouts();
    }
  });
  wrap.addEventListener("change", (event) => {
    const setting = event.target.dataset.workoutSetting;
    if (setting === "reminders") workoutState.reminders = event.target.checked;
    else if (setting === "weeklyGoal") workoutState.weeklyGoal = Math.max(0, Math.min(21, Math.round(Number(event.target.value) || 0)));
    else return;
    saveWorkouts();
    renderWorkouts();
  });
  const bindExerciseList = (containerId, addId, withDone) => {
    $(addId)?.addEventListener("click", () => {
      $(containerId).insertAdjacentHTML("beforeend", workoutExerciseRowsHtml([{ id: makeId(), name: "", sets: 0, reps: "", load: "", done: true }], withDone));
      $(containerId).lastElementChild.querySelector(".wx-name").focus();
    });
    $(containerId)?.addEventListener("click", (event) => {
      const del = event.target.closest(".wx-del");
      if (del) del.closest(".workout-ex-row").remove();
    });
  };
  bindExerciseList("#workoutPlanExercises", "#workoutPlanAddEx", false);
  bindExerciseList("#workoutLogExercises", "#workoutLogAddEx", true);
  $("#workoutPlanForm")?.addEventListener("submit", submitWorkoutPlan);
  $("#workoutPlanClose")?.addEventListener("click", closeWorkoutPlanModal);
  $("#workoutPlanCancel")?.addEventListener("click", closeWorkoutPlanModal);
  $("#workoutPlanDelete")?.addEventListener("click", deleteWorkoutPlan);
  $("#workoutPlanBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeWorkoutPlanModal(); });
  $("#workoutLogForm")?.addEventListener("submit", submitWorkoutLog);
  $("#workoutLogClose")?.addEventListener("click", closeWorkoutLogModal);
  $("#workoutLogCancel")?.addEventListener("click", closeWorkoutLogModal);
  $("#workoutLogDelete")?.addEventListener("click", deleteWorkoutLog);
  $("#workoutLogBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeWorkoutLogModal(); });
}

