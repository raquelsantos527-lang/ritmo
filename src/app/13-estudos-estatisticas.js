// ==================== Estudos · Estatísticas ====================
function last7Days() {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    days.push(d.getFullYear() + "-" + mm + "-" + dd);
  }
  return days;
}

function pomodorosOn(dateKey) {
  return studiesState.pomodoroLog.filter((p) => p.date === dateKey);
}

function studyStreak() {
  let streak = 0;
  const d = new Date();
  for (;;) {
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const key = d.getFullYear() + "-" + mm + "-" + dd;
    if (pomodorosOn(key).length > 0) {
      streak++;
      d.setDate(d.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

function studySubjectStats() {
  return studiesState.subjects.map((sub) => {
    const tasks = studiesState.tasks.filter((t) => t.subject === sub.id);
    const done = tasks.filter((t) => t.done).length;
    let stageItems = 0, stageDone = 0;
    tasks.forEach((t) => {
      STUDY_STAGE_KEYS.forEach((k) => {
        const items = t.stages[k] || [];
        stageItems += items.length;
        stageDone += items.filter((i) => i.done).length;
      });
    });
    return {
      id: sub.id, name: sub.name,
      tasksDone: done, tasksTotal: tasks.length,
      pct: stageItems > 0 ? Math.round((stageDone / stageItems) * 100) : 0
    };
  });
}

function renderStudyStats() {
  const today = pomodorosOn(todayKey());
  const week = last7Days().flatMap((d) => pomodorosOn(d));
  const todayMin = today.reduce((s, p) => s + p.minutes, 0);
  const weekMin = week.reduce((s, p) => s + p.minutes, 0);

  const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  setText("statPomosToday", String(today.length));
  setText("statMinutesToday", todayMin + " min focados hoje");
  setText("statPomosWeek", String(week.length));
  setText("statMinutesWeek", weekMin + " min focados na semana");
  setText("statStreak", String(studyStreak()));
  setText("statStreakLabel", studyStreak() === 1 ? "dia seguido" : "dias seguidos");

  const allTasks = studiesState.tasks;
  const doneTasks = allTasks.filter((t) => t.done).length;
  setText("statTasksDone", doneTasks + "/" + allTasks.length + " tarefas concluídas");

  const chart = document.getElementById("statWeekChart");
  if (chart) {
    chart.innerHTML = "";
    const days = last7Days();
    const maxCount = Math.max(1, ...days.map((d) => pomodorosOn(d).length));
    days.forEach((d) => {
      const count = pomodorosOn(d).length;
      const col = document.createElement("div");
      col.className = "stat-bar-col";
      const bar = document.createElement("div");
      bar.className = "stat-bar";
      bar.style.height = (count > 0 ? Math.max(8, (count / maxCount) * 60) : 2) + "px";
      const label = document.createElement("span");
      label.textContent = new Intl.DateTimeFormat("pt-BR", { weekday: "narrow" }).format(new Date(d + "T12:00:00"));
      col.appendChild(bar);
      col.appendChild(label);
      chart.appendChild(col);
    });
  }

  const subjectsWrap = document.getElementById("statSubjects");
  if (subjectsWrap) {
    subjectsWrap.innerHTML = "";
    const stats = studySubjectStats();
    if (!stats.length) {
      subjectsWrap.innerHTML = "<p class='food-empty'>Adicione matérias na aba Tarefas para ver o progresso por matéria.</p>";
    } else {
      stats.forEach((s) => {
        const row = document.createElement("div");
        row.className = "stat-subject-row";
        row.innerHTML =
          "<span class='stat-subject-name'>" + escapeHtml(s.name) + "</span>" +
          "<div class='track'><div class='fill' style='width:" + s.pct + "%;background:#d97706;'></div></div>" +
          "<span class='stat-subject-val'>" + s.tasksDone + "/" + s.tasksTotal + "</span>";
        subjectsWrap.appendChild(row);
      });
    }
  }
}

