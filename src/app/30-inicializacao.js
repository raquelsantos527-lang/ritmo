initWeatherEvents();
initYourDay();
initRoutineToday();
initTaskSlotPicker();
initStudiesScreen();
initListsEvents();
initReadingEvents();
initDebts();
initPayees();
initRepeatModal();
initVault();
initCloseDay();
initGlobalSearch();
$("#dateLabel").textContent = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
$$(".nav-item[data-view]").forEach((button) => button.addEventListener("click", () => {
  currentView = button.dataset.view;
  currentFilter = "all";
  if (button.dataset.view === "finance") financeJustEntered = true;
  render();
  $(".sidebar").classList.remove("open");
}));
$$(".filter").forEach((button) => button.addEventListener("click", () => { currentFilter = button.dataset.filter; render(); }));
$$(".new-task-trigger").forEach((button) => button.addEventListener("click", () => openTaskModal()));
$("#quickAddBtn").addEventListener("click", addQuickTask);
$("#quickTaskInput").addEventListener("keydown", (event) => { if (event.key === "Enter") addQuickTask(); });
$("#taskForm").addEventListener("submit", submitTask);
$("#closeModalBtn").addEventListener("click", closeTaskModal);
$("#cancelBtn").addEventListener("click", closeTaskModal);
$("#deleteTaskBtn").addEventListener("click", deleteTask);
$("#taskGoogleCalBtn")?.addEventListener("click", openGoogleCalendarForCurrentTask);
$("#addStepBtn").addEventListener("click", addStep);
$("#newStepInput").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); addStep(); } });
$("#modalBackdrop").addEventListener("click", (event) => { if (event.target === event.currentTarget) closeTaskModal(); });
// Celular: "mais" abre a conta, os dados e os lembretes (o menu fica no topo).
$("#moreNavBtn")?.addEventListener("click", () => {
  const open = $(".sidebar").classList.toggle("open");
  $("#moreNavBtn").setAttribute("aria-expanded", String(open));
});
$("#exportBtn").addEventListener("click", () => exportAllData().catch((error) => alert("Não foi possível gerar o arquivo: " + (error.message || error))));
$("#backupsBtn")?.addEventListener("click", openBackupsModal);
$("#forceSyncBtn")?.addEventListener("click", forceSyncAllDocs);
initRemindersPanel();
initWeeklyReview();

initGoogleCalendar();
updatePushButton();
$("#closeBackupsBtn")?.addEventListener("click", closeBackupsModal);
$("#backupsBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeBackupsModal(); });

$("#addFixedBtn")?.addEventListener("click", () => addFinanceEntry("fixed"));
$("#addVariableBtn")?.addEventListener("click", () => addFinanceEntry("variable"));
document.querySelectorAll("[data-q-add]").forEach((btn) => btn.addEventListener("click", () => {
  const [n, kind] = btn.dataset.qAdd.split("|");
  addFinanceEntry(kind, Number(n));
}));
$("#newMonthBtn")?.addEventListener("click", addNextMonth);
$("#openBoardBtn")?.addEventListener("click", openFinanceBoard);
$("#closeBoardBtn")?.addEventListener("click", closeFinanceBoard);
$("#financeBoardBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeFinanceBoard(); });
initInvestments();
$("#boardDeleteBtn")?.addEventListener("click", () => { if (boardMonthKey) deleteFinanceMonth(boardMonthKey); });
$("#boardGoalInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addBoardGoal(); } });
const boardAddBtns = document.querySelectorAll(".board-add-btn");
if (boardAddBtns[0]) boardAddBtns[0].addEventListener("click", addBoardGoal);
if (boardAddBtns[1]) boardAddBtns[1].addEventListener("click", addBoardCheck);
$("#boardCheckInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addBoardCheck(); } });
$("#boardDescText")?.addEventListener("input", () => {
  const m = boardMonth();
  if (!m) return;
  m.description = $("#boardDescText").value;
  $("#boardDescMeta").textContent = m.description.length + " caracteres";
  saveFinanceSoon();
});
$("#finIncomeInput")?.addEventListener("input", () => {
  const m = financeActiveMonth();
  if (!isMonthEditable(m)) return;
  m.income = parseMoney($("#finIncomeInput").value);
  saveFinanceSoon();
});
$("#finIncomeInput")?.addEventListener("blur", () => {
  $("#finIncomeInput").value = moneyInputDisplay(financeActiveMonth().income);
  renderFinanceSummary();
});
$("#finIncomeInput")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("#finIncomeInput").blur();
});

// Sempre a partir do dia 1: com setMonth() num dia 29, 30 ou 31 o mês
// "transbordava" (31/out + 1 mês = 1/dez) e o calendário pulava ou repetia um mês.
$("#calPrevMonthBtn")?.addEventListener("click", () => {
  calCurrentDate = new Date(calCurrentDate.getFullYear(), calCurrentDate.getMonth() - 1, 1);
  renderCalendar();
});
$("#calNextMonthBtn")?.addEventListener("click", () => {
  calCurrentDate = new Date(calCurrentDate.getFullYear(), calCurrentDate.getMonth() + 1, 1);
  renderCalendar();
});
$("#calTodayBtn")?.addEventListener("click", () => {
  calCurrentDate = new Date();
  calSelectedDate = today();
  render();
});

$("#passwordForm")?.addEventListener("submit", submitAuth);
$("#logoutBtn")?.addEventListener("click", async () => {
  await flushCloudWrites();
  const pending = pendingDocs();
  if (pending.size) {
    const names = [...pending].map((id) => SYNC_DOC_LABELS[id] || "Documento " + id).join(", ");
    if (!confirm(`Ainda há alterações que não chegaram à nuvem (${names}). Se sair agora, elas se perdem.\n\nSair mesmo assim?`)) return;
  }
  const uid = authUser ? authUser.uid : null;
  if (fbAuth && window.__fbModular) await window.__fbModular.signOut(fbAuth);
  // Ao sair, os dados não ficam neste navegador para a próxima pessoa.
  clearLocalSectionData(uid);
  try { localStorage.removeItem(AUTH_LOCAL_UID_KEY); } catch {}
  render();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!$("#modalBackdrop").classList.contains("hidden")) closeTaskModal();
  }
});

syncBucketsWithTasks();
setupSidebarDropTargets();
refreshListOptions();
ensureCurrentMonth();
updateFinanceNavCount();
updateStudiesNavCount();
render();
initFirebaseAuth();

// Pedir permissão para lembretes/alarmes do navegador
if ("Notification" in window && Notification.permission === "default") {
  setTimeout(() => {
    try { Notification.requestPermission(); } catch (e) {}
  }, 3000);
}

// Iniciar verificação de alarmes e lembretes em segundo plano
setInterval(checkAlarmsAndReminders, 30000);
setInterval(runDailyCloudBackup, 60 * 60 * 1000);
checkAlarmsAndReminders();

function scheduleNextMidnight() {
  const nowDate = new Date();
  const next = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 1, 0, 0, 1);
  const delay = next.getTime() - nowDate.getTime();
  setTimeout(() => {
    runDayRollover();
    render();
    scheduleNextMidnight();
  }, delay);
}
scheduleNextMidnight();
