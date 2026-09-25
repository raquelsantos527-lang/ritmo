/* ============================= BELEZA ============================= */
// Skin care (rotina, armário, testes) e perfumes (coleção, desejos/amostras).
// Um documento só no Firestore (BEAUTY_ROW_ID), sincronizado como Estudos e
// incluído no backup diário. Nada aqui depende de IA.
const BEAUTY_STORAGE_KEY = "ritmo-beauty-v1";
const BEAUTY_ROW_ID = 5;
const BEAUTY_WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];
const BEAUTY_WEEKDAY_NAMES = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const BEAUTY_CATEGORIES = ["Limpeza", "Tônico", "Sérum", "Hidratante", "Protetor solar", "Esfoliante", "Máscara", "Área dos olhos", "Demaquilante", "Cabelo", "Outro"];
const BEAUTY_LEVELS = [["cheio", "Cheio"], ["metade", "Metade"], ["fim", "No fim"]];
const BEAUTY_HAIR_ACTIONS = ["Lavar cabelo", "Hidratação", "Nutrição", "Reconstrução", "Umectação", "Finalização"];
const PERFUME_FAMILIES = ["Cítrico", "Aquático", "Verde", "Floral", "Frutado", "Fougère", "Chipre", "Amadeirado", "Oriental / Âmbar", "Gourmand", "Couro", "Especiado"];
const PERFUME_CONCENTRATIONS = ["Body splash", "Colônia", "EDT", "EDP", "Parfum", "Extrait"];
const PERFUME_FORMATS = [["frasco", "Frasco"], ["decant", "Decant"], ["amostra", "Amostra"]];
const TRIAL_DAYS = 28;
const SHOPPING_CATEGORIES = ["Skin care", "Cabelo", "Corpo", "Maquiagem", "Perfume", "Unhas", "Outro"];
const TRIAL_METRICS = [["oil", "Oleosidade"], ["irritation", "Irritação"], ["breakouts", "Espinhas"]];
// Teste de cabelo: registro por lavagem. O terceiro valor diz se nota alta é
// boa (1) ou ruim (-1), para a comparação com o "antes".
const HAIR_TRIAL_METRICS = [["shine", "Brilho", 1], ["softness", "Maciez", 1], ["definition", "Definição", 1], ["frizz", "Frizz", -1], ["rootOil", "Oleosidade na raiz", -1]];
const HAIR_TRIAL_WASHES = 8;
let beautyTab = "routine";
let beautyEditingRoutine = false;
let beautyEditingProductId = null;
let beautyEditingPerfumeId = null;

function defaultBeautyState() {
  return {
    steps: [
      { id: "am-limpeza", name: "Limpeza", period: "am", days: [] },
      { id: "am-hidratante", name: "Hidratante", period: "am", days: [] },
      { id: "am-protetor", name: "Protetor solar", period: "am", days: [] },
      { id: "pm-limpeza", name: "Limpeza", period: "pm", days: [] },
      { id: "pm-hidratante", name: "Hidratante", period: "pm", days: [] }
    ],
    routineLog: {},
    nightReminder: "",
    hairLog: {},
    depilation: { lastDate: "", intervalDays: 30, method: "", notes: "" },
    products: [],
    trials: [],
    perfumes: [],
    wishlist: [],
    shopping: [],
    shoppingSkip: [],
    priceHistory: []
  };
}

function normalizeBeauty(raw) {
  const base = defaultBeautyState();
  if (!raw || typeof raw !== "object") return base;
  const str = (v, max = 200) => String(v == null ? "" : v).slice(0, max);
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
  const levelKeys = BEAUTY_LEVELS.map((l) => l[0]);

  const steps = Array.isArray(raw.steps)
    ? raw.steps.map((s) => ({
        id: str(s && s.id, 80) || makeId(),
        name: str(s && s.name, 80).trim(),
        period: s && s.period === "pm" ? "pm" : "am",
        days: (Array.isArray(s && s.days) ? s.days : []).map(Number).filter((d) => d >= 0 && d <= 6)
      })).filter((s) => s.name)
    : base.steps;

  // Guarda só os últimos 120 dias de marcações da rotina.
  const cutoff = toIsoDate(new Date(Date.now() - 120 * 86400000));
  const routineLog = {};
  Object.entries(raw.routineLog && typeof raw.routineLog === "object" ? raw.routineLog : {}).forEach(([date, ids]) => {
    if (isoDate(date) && date >= cutoff && Array.isArray(ids)) routineLog[date] = ids.map((id) => str(id, 80)).filter(Boolean);
  });

  const hairLog = {};
  Object.entries(raw.hairLog && typeof raw.hairLog === "object" ? raw.hairLog : {}).forEach(([date, actions]) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Array.isArray(actions)) {
      hairLog[date] = actions.filter((action) => BEAUTY_HAIR_ACTIONS.includes(action));
    }
  });
  const depilation = raw.depilation && typeof raw.depilation === "object" ? raw.depilation : {};
  return {
    steps,
    routineLog,
    nightReminder: /^\d{2}:\d{2}$/.test(String(raw.nightReminder || "")) ? raw.nightReminder : "",
    hairLog,
    depilation: {
      lastDate: isoDate(depilation.lastDate),
      intervalDays: Math.max(1, Math.min(365, Math.round(num(depilation.intervalDays) || 30))),
      method: str(depilation.method, 80),
      notes: str(depilation.notes, 300)
    },
    products: (Array.isArray(raw.products) ? raw.products : []).map((p) => ({
      id: str(p && p.id, 80) || makeId(),
      name: str(p && p.name, 120).trim(),
      brand: str(p && p.brand, 80),
      category: oneOf(p && p.category, BEAUTY_CATEGORIES, "Outro"),
      active: str(p && p.active, 120),
      openedAt: isoDate(p && p.openedAt),
      paoMonths: Math.max(0, Math.min(60, Math.round(num(p && p.paoMonths)))),
      level: oneOf(p && p.level, levelKeys, "cheio"),
      price: Math.max(0, num(p && p.price)),
      store: str(p && p.store, 120),
      createdAt: num(p && p.createdAt) || Date.now()
    })).filter((p) => p.name),
    trials: (Array.isArray(raw.trials) ? raw.trials : []).map((t) => {
      // kind: "skin" (diário, 28 dias) ou "hair" (por lavagem). Testes antigos
      // não tinham o campo e eram todos de pele.
      const kind = t && t.kind === "hair" ? "hair" : "skin";
      const metrics = kind === "hair" ? HAIR_TRIAL_METRICS : TRIAL_METRICS;
      const scores = (e) => {
        const out = {};
        metrics.forEach(([key]) => { const v = Math.round(num(e && e[key])); if (v >= 1 && v <= 5) out[key] = v; });
        return out;
      };
      const entries = {};
      Object.entries(t && t.entries && typeof t.entries === "object" ? t.entries : {}).forEach(([date, e]) => {
        if (!isoDate(date) || !e) return;
        entries[date] = scores(e);
        if (kind === "hair") {
          const lasted = Math.round(num(e.lasted));
          if (lasted >= 1 && lasted <= 7) entries[date].lasted = lasted;
          if (e.note) entries[date].note = str(e.note, 200);
        }
      });
      return {
        id: str(t && t.id, 80) || makeId(),
        productId: str(t && t.productId, 80),
        kind,
        startDate: isoDate(t && t.startDate) || today(),
        baseline: kind === "hair" ? scores(t && t.baseline) : {},
        entries,
        decision: oneOf(t && t.decision, ["", "fica", "sai"], ""),
        verdict: str(t && t.verdict, 300)
      };
    }).filter((t) => t.productId),
    perfumes: (Array.isArray(raw.perfumes) ? raw.perfumes : []).map((p) => ({
      id: str(p && p.id, 80) || makeId(),
      name: str(p && p.name, 120).trim(),
      brand: str(p && p.brand, 80),
      concentration: oneOf(p && p.concentration, PERFUME_CONCENTRATIONS, ""),
      family: oneOf(p && p.family, PERFUME_FAMILIES, ""),
      notesTop: str(p && p.notesTop, 200),
      notesHeart: str(p && p.notesHeart, 200),
      notesBase: str(p && p.notesBase, 200),
      format: oneOf(p && p.format, PERFUME_FORMATS.map((f) => f[0]), "frasco"),
      level: oneOf(p && p.level, levelKeys, "cheio"),
      price: Math.max(0, num(p && p.price)),
      wears: [...new Set((Array.isArray(p && p.wears) ? p.wears : []).filter(isoDate))].sort().slice(-400),
      createdAt: num(p && p.createdAt) || Date.now()
    })).filter((p) => p.name),
    wishlist: (Array.isArray(raw.wishlist) ? raw.wishlist : []).map((w) => ({
      id: str(w && w.id, 80) || makeId(),
      name: str(w && w.name, 120).trim(),
      brand: str(w && w.brand, 80),
      kind: w && w.kind === "amostra" ? "amostra" : "desejo",
      tested: Boolean(w && w.tested),
      rating: Math.max(0, Math.min(5, Math.round(num(w && w.rating)))),
      notes: str(w && w.notes, 300)
    })).filter((w) => w.name),
    // Lista de compras. productId/perfumeId ligam o item ao armário/coleção:
    // ao marcar como comprado, o produto volta a "Cheio".
    shopping: (Array.isArray(raw.shopping) ? raw.shopping : []).map((i) => ({
      id: str(i && i.id, 80) || makeId(),
      name: str(i && i.name, 120).trim(),
      brand: str(i && i.brand, 80),
      category: oneOf(i && i.category, SHOPPING_CATEGORIES, "Outro"),
      qty: Math.max(1, Math.min(99, Math.round(num(i && i.qty)) || 1)),
      price: Math.max(0, num(i && i.price)),
      store: str(i && i.store, 80).trim(),
      productId: str(i && i.productId, 80),
      perfumeId: str(i && i.perfumeId, 80),
      done: Boolean(i && i.done),
      doneAt: isoDate(i && i.doneAt),
      launched: Boolean(i && i.launched),
      createdAt: num(i && i.createdAt) || Date.now()
    })).filter((i) => i.name),
    // Sugestões que a pessoa dispensou ("não vou recomprar"). A chave inclui o
    // motivo, então a sugestão volta se o produto acabar de novo no futuro.
    shoppingSkip: [...new Set((Array.isArray(raw.shoppingSkip) ? raw.shoppingSkip : []).map((k) => str(k, 200)).filter(Boolean))].slice(-200),
    // Histórico de preços: uma linha por compra marcada (preço por unidade).
    priceHistory: (Array.isArray(raw.priceHistory) ? raw.priceHistory : []).map((h) => ({
      id: str(h && h.id, 80) || makeId(),
      name: str(h && h.name, 120).trim(),
      brand: str(h && h.brand, 80),
      price: Math.max(0, num(h && h.price)),
      store: str(h && h.store, 80).trim(),
      date: isoDate(h && h.date)
    })).filter((h) => h.name && h.price > 0).slice(-400)
  };
}

let beautyState = (() => {
  try {
    const stored = JSON.parse(localStorage.getItem(BEAUTY_STORAGE_KEY) || "null");
    if (stored) return normalizeBeauty(stored);
  } catch {}
  return defaultBeautyState();
})();

function saveBeauty() {
  try { localStorage.setItem(BEAUTY_STORAGE_KEY, JSON.stringify(beautyState)); }
  catch (e) { console.warn("localStorage beleza cheio/quota:", e); }
  syncBeautyToCloud();
  updateBeautyNavCount();
  syncPushRemindersSoon();
}

function syncBeautyToCloud() {
  if (!passwordReady || !fsDb) return;
  if (!beautyHydrated) return deferCloudWrite(BEAUTY_ROW_ID);
  fsSet(BEAUTY_ROW_ID, beautyState).catch((error) => console.warn("Beauty sync error:", error));
}

function applyBeautyRemote(data) {
  beautyHydrated = true;
  if (!data) return;
  if (isTypingNow()) { retryRemoteApplyLater("beauty", () => applyBeautyRemote(data)); return; }
  beautyState = normalizeBeauty(data);
  localStorage.setItem(BEAUTY_STORAGE_KEY, JSON.stringify(beautyState));
  updateBeautyNavCount();
  if (currentView === "beauty") {
    const scrollBefore = window.scrollY;
    renderBeauty();
    if (scrollBefore > 0) window.scrollTo({ top: scrollBefore });
  }
  syncPushRemindersSoon();
}

function listenToBeauty() {
  if (!fsDb) return;
  return fsWatch(BEAUTY_ROW_ID, (data) => {
    if (data) applyBeautyRemote(data);
    else beautyHydrated = true;
  });
}

// ---- Rotina ----
function beautyIsoDay(date) { return toIsoDate(date); }
function beautyDateFromIso(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function beautyStepsFor(period, date) {
  const weekday = date.getDay();
  return beautyState.steps.filter((s) => s.period === period && (!s.days.length || s.days.includes(weekday)));
}
function beautyDoneIds(iso) { return beautyState.routineLog[iso] || []; }
function beautyPeriodComplete(period, iso) {
  const steps = beautyStepsFor(period, beautyDateFromIso(iso));
  if (!steps.length) return false;
  const done = beautyDoneIds(iso);
  return steps.every((s) => done.includes(s.id));
}
function beautyStreak(period) {
  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);
  // Se hoje ainda não está completo, a sequência conta até ontem.
  if (!beautyPeriodComplete(period, beautyIsoDay(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  for (let i = 0; i < 120; i++) {
    const iso = beautyIsoDay(cursor);
    const steps = beautyStepsFor(period, cursor);
    if (steps.length) {
      if (!beautyPeriodComplete(period, iso)) break;
      streak++;
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}
function beautyPendingToday() {
  const iso = today();
  const done = beautyDoneIds(iso);
  return ["am", "pm"].reduce((n, p) => n + beautyStepsFor(p, new Date()).filter((s) => !done.includes(s.id)).length, 0);
}
function updateBeautyNavCount() {
  const el = $("#beautyCount");
  if (!el) return;
  const pending = beautyPendingToday();
  el.textContent = pending;
  el.dataset.empty = pending === 0 ? "true" : "false";
}
function beautyDaysLabel(days) {
  if (!days.length || days.length === 7) return "todos os dias";
  return [...days].sort((a, b) => a - b).map((d) => BEAUTY_WEEKDAY_NAMES[d]).join(" · ");
}

// ---- Armário ----
function beautyAddMonths(iso, months) {
  const d = beautyDateFromIso(iso);
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() < day) d.setDate(0); // 31/jan + 1 mês = 28/fev
  return beautyIsoDay(d);
}
function beautyProductExpiry(p) {
  if (!p.openedAt || !p.paoMonths) return null;
  const expiresAt = beautyAddMonths(p.openedAt, p.paoMonths);
  const days = Math.round((beautyDateFromIso(expiresAt) - beautyDateFromIso(today())) / 86400000);
  return { expiresAt, days };
}
function beautyExpiryChip(p) {
  if (!p.openedAt) return `<span class="beauty-chip">Fechado</span>`;
  const exp = beautyProductExpiry(p);
  if (!exp) return `<span class="beauty-chip">Aberto em ${escapeHtml(formatDateWithYear(p.openedAt))}</span>`;
  if (exp.days < 0) return `<span class="beauty-chip danger">Venceu há ${Math.abs(exp.days)} ${Math.abs(exp.days) === 1 ? "dia" : "dias"}</span>`;
  if (exp.days <= 30) return `<span class="beauty-chip warn">Vence em ${exp.days} ${exp.days === 1 ? "dia" : "dias"}</span>`;
  return `<span class="beauty-chip ok">Válido até ${escapeHtml(formatDateWithYear(exp.expiresAt))}</span>`;
}
// Com o ano: validades, testes de produto e quitações podem cruzar o ano.
function formatDateWithYear(iso) {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" }).format(beautyDateFromIso(iso));
}
function formatMoneyBRL(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value || 0);
}
function beautyProductName(id) {
  const p = beautyState.products.find((x) => x.id === id);
  return p ? p.name + (p.brand ? " · " + p.brand : "") : "Produto removido";
}

// ---- Perfumes ----
function perfumeLastWorn(p) { return p.wears.length ? p.wears[p.wears.length - 1] : ""; }
function perfumeDaysSinceWorn(p) {
  const last = perfumeLastWorn(p);
  if (!last) return null;
  return Math.round((beautyDateFromIso(today()) - beautyDateFromIso(last)) / 86400000);
}
function perfumeWeatherBand(temp) {
  if (temp >= 26) return { label: "calor", families: ["Cítrico", "Aquático", "Verde", "Frutado", "Floral"] };
  if (temp >= 18) return { label: "temperatura amena", families: ["Floral", "Frutado", "Fougère", "Chipre", "Verde", "Amadeirado"] };
  return { label: "frio", families: ["Oriental / Âmbar", "Gourmand", "Amadeirado", "Couro", "Especiado"] };
}
// Temperatura usada para escolher o perfume: a média do dia de hoje, não a da
// hora (de manhã cedo estaria sempre "frio", à tarde sempre "calor"). Ordem:
// média informada pela previsão → média entre mínima e máxima → a de agora.
function perfumeDayTemperature() {
  if (!weatherData) return null;
  const finite = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
  const days = Array.isArray(weatherData.forecast) ? weatherData.forecast : [];
  const day = days.find((f) => String(f.date || "").slice(0, 10) === today());
  if (day) {
    const min = finite(day.min);
    const max = finite(day.max);
    const mean = finite(day.mean);
    if (mean !== null) return { temp: mean, min, max, fromDay: true };
    if (min !== null && max !== null) return { temp: (min + max) / 2, min, max, fromDay: true };
  }
  const now = finite(weatherData.current && weatherData.current.temperature);
  return now === null ? null : { temp: now, min: null, max: null, fromDay: false };
}
function perfumeSuggestions() {
  const day = perfumeDayTemperature();
  if (!day) return { temp: null, band: null, list: [] };
  const band = perfumeWeatherBand(day.temp);
  const list = beautyState.perfumes
    .filter((p) => band.families.includes(p.family))
    .sort((a, b) => (perfumeLastWorn(a) || "0").localeCompare(perfumeLastWorn(b) || "0"))
    .slice(0, 3);
  return { temp: day.temp, min: day.min, max: day.max, fromDay: day.fromDay, band, list };
}

// ---- Render ----
function renderBeauty() {
  if (currentView !== "beauty") return;
  updateBeautyNavCount();
  $$("#beautyTabs .beauty-tab").forEach((t) => {
    const active = t.dataset.beautyTab === beautyTab;
    t.classList.toggle("active", active);
    t.setAttribute("aria-selected", active ? "true" : "false");
  });
  const shopTab = $("#beautyTabs [data-beauty-tab='shopping']");
  if (shopTab) {
    const n = beautyShoppingPendingCount();
    shopTab.innerHTML = "Compras" + (n ? ` <span class="beauty-tab-count">${n}</span>` : "");
  }
  const panel = $("#beautyPanel");
  if (!panel) return;
  const renderers = {
    routine: renderBeautyRoutine,
    hair: renderBeautyHair,
    closet: renderBeautyCloset,
    trials: renderBeautyTrials,
    perfumes: renderBeautyPerfumes,
    wishlist: renderBeautyWishlist,
    shopping: renderBeautyShopping
  };
  panel.innerHTML = (renderers[beautyTab] || renderBeautyRoutine)();
}

function beautyAddDays(iso, days) {
  const date = beautyDateFromIso(iso);
  date.setDate(date.getDate() + Number(days || 0));
  return beautyIsoDay(date);
}

function renderBeautyHair() {
  const iso = today();
  const done = new Set(beautyState.hairLog[iso] || []);
  const depilation = beautyState.depilation || {};
  const nextDate = depilation.lastDate ? beautyAddDays(depilation.lastDate, depilation.intervalDays || 30) : "";
  const daysToNext = nextDate ? Math.round((beautyDateFromIso(nextDate) - beautyDateFromIso(iso)) / 86400000) : null;
  const hairProducts = beautyState.products.filter((p) => p.category === "Cabelo");
  const depilationStatus = !nextDate ? "Ainda não há uma data registrada." : daysToNext < 0 ? `Atrasada há ${Math.abs(daysToNext)} dias.` : daysToNext === 0 ? "Está prevista para hoje." : `Próxima em ${daysToNext} dias.`;

  return `
    <div class="beauty-panel-head">
      <div><h2>Cabelo &amp; corpo</h2><p>Cuidados capilares e acompanhamento da depilação em um só lugar.</p></div>
    </div>
    <div class="beauty-grid-2">
      <article class="beauty-card beauty-hair-care">
        <header class="beauty-card-head"><h3>💆 Cuidados com o cabelo</h3><span class="beauty-progress">${done.size}/${BEAUTY_HAIR_ACTIONS.length}</span></header>
        <p class="beauty-muted">Marque o que você fez hoje para acompanhar sua rotina.</p>
        <ul class="beauty-checklist">${BEAUTY_HAIR_ACTIONS.map((action) => `
          <li><label class="beauty-check${done.has(action) ? " done" : ""}">
            <input type="checkbox" data-beauty-hair-care="${escapeHtml(action)}" ${done.has(action) ? "checked" : ""} />
            <span>${escapeHtml(action)}</span>
          </label></li>`).join("")}</ul>
      </article>
      <form class="beauty-card beauty-depilation" id="beautyDepilationForm">
        <header class="beauty-card-head"><h3>✨ Depilação</h3><span class="beauty-progress">${nextDate ? formatShortDate(nextDate) : "Sem data"}</span></header>
        <p class="beauty-muted">${depilationStatus}</p>
        <div class="beauty-inline-fields">
          <label>Última depilação<input name="lastDate" type="date" value="${escapeHtml(depilation.lastDate || "")}" /></label>
          <label>Intervalo em dias<input name="intervalDays" type="number" min="1" max="365" value="${depilation.intervalDays || 30}" /></label>
        </div>
        <label>Método
          <select name="method"><option value="">Não informado</option>${["Cera", "Lâmina", "Creme depilatório", "Laser", "Linha", "Outro"].map((method) => `<option${depilation.method === method ? " selected" : ""}>${method}</option>`).join("")}</select>
        </label>
        <label>Observações<textarea name="notes" maxlength="300" placeholder="Ex.: pernas, axilas, próxima sessão...">${escapeHtml(depilation.notes || "")}</textarea></label>
        <button type="submit" class="primary-button beauty-primary">Salvar depilação</button>
      </form>
    </div>
    ${beautyState.trials.filter((t) => t.kind === "hair" && !t.decision).map((t) => {
      const washes = hairTrialWashes(t);
      const washedToday = washes.includes(iso);
      return `<article class="beauty-card hair-trial-mini">
        <div><strong>🧪 Em teste: ${escapeHtml(beautyProductName(t.productId))}</strong><small>${washes.length ? `Lavagem ${Math.min(washes.length, HAIR_TRIAL_WASHES)} de ${HAIR_TRIAL_WASHES}` : "Ainda sem lavagem"}${washedToday ? " · a de hoje já foi registrada" : ""}</small></div>
        <button type="button" class="${washedToday ? "secondary-button" : "primary-button beauty-primary"}" data-beauty-goto="trials">${washedToday ? "Ver teste" : "Registrar lavagem"}</button>
      </article>`;
    }).join("")}
    <section class="beauty-group beauty-hair-products">
      <div class="beauty-panel-head"><div><h3 class="beauty-group-title">Produtos de cabelo no armário</h3><p class="beauty-muted">Shampoos, máscaras, óleos e finalizadores ficam junto dos demais produtos.</p></div><button type="button" class="primary-button beauty-primary" data-beauty-action="new-hair-product">+ Produto de cabelo</button></div>
      ${hairProducts.length ? `<div class="beauty-cards">${hairProducts.map((p) => `<article class="beauty-card beauty-item"><div class="beauty-item-top"><div class="beauty-item-name"><strong>${escapeHtml(p.name)}</strong>${p.brand ? `<small>${escapeHtml(p.brand)}</small>` : ""}</div><button type="button" class="beauty-link" data-beauty-edit-product="${escapeHtml(p.id)}">Editar</button></div><div class="beauty-chips">${beautyExpiryChip(p)}${p.active ? `<span class="beauty-chip">${escapeHtml(p.active)}</span>` : ""}</div><div class="beauty-item-foot"><div class="beauty-seg" role="group" aria-label="Quanto resta de ${escapeHtml(p.name)}">${BEAUTY_LEVELS.map(([key, label]) => `<button type="button" data-beauty-level="${key}" data-product-id="${escapeHtml(p.id)}" aria-pressed="${p.level === key}">${label}</button>`).join("")}</div>${p.openedAt ? "" : `<button type="button" class="beauty-link" data-beauty-opened="${escapeHtml(p.id)}">Abri hoje</button>`}</div></article>`).join("")}</div>` : `<div class="beauty-empty"><strong>Nenhum produto de cabelo cadastrado</strong><p>Adicione shampoo, máscara, óleo, creme ou outro produto pela opção acima.</p></div>`}
    </section>`;
}

function renderBeautyRoutine() {
  const now = new Date();
  const iso = today();
  const done = beautyDoneIds(iso);
  const weekdayName = new Intl.DateTimeFormat("pt-BR", { weekday: "long" }).format(now);
  const periodCard = (period, title, icon) => {
    const steps = beautyStepsFor(period, now);
    const doneCount = steps.filter((s) => done.includes(s.id)).length;
    const streak = beautyStreak(period);
    return `<article class="beauty-card beauty-routine-card">
      <header class="beauty-card-head">
        <h3>${icon} ${title}</h3>
        <span class="beauty-progress">${doneCount}/${steps.length}</span>
      </header>
      ${steps.length ? `<ul class="beauty-checklist">${steps.map((s) => `
        <li><label class="beauty-check${done.includes(s.id) ? " done" : ""}">
          <input type="checkbox" data-beauty-step="${escapeHtml(s.id)}" ${done.includes(s.id) ? "checked" : ""} />
          <span>${escapeHtml(s.name)}</span>
          ${s.days.length && s.days.length < 7 ? `<small>${escapeHtml(beautyDaysLabel(s.days))}</small>` : ""}
        </label></li>`).join("")}</ul>`
        : `<p class="beauty-muted">Nenhum passo para ${escapeHtml(weekdayName)}.</p>`}
      <p class="beauty-streak">${streak > 0 ? `🔥 ${streak} ${streak === 1 ? "dia seguido" : "dias seguidos"} completos` : "Complete hoje para começar uma sequência"}</p>
    </article>`;
  };

  const editor = beautyEditingRoutine ? `
    <article class="beauty-card beauty-editor">
      <header class="beauty-card-head"><h3>Passos da rotina</h3><button type="button" class="secondary-button" data-beauty-action="close-routine-editor">Concluir edição</button></header>
      <p class="beauty-muted">Deixe os dias em branco para usar todos os dias. Ex.: retinol só em S, Q, S à noite; esfoliação só no sábado.</p>
      ${["am", "pm"].map((period) => `
        <h4>${period === "am" ? "☀ Manhã" : "🌙 Noite"}</h4>
        <div class="beauty-step-rows">
          ${beautyState.steps.filter((s) => s.period === period).map((s) => `
            <div class="beauty-step-row">
              <input type="text" value="${escapeHtml(s.name)}" maxlength="80" data-beauty-step-name="${escapeHtml(s.id)}" aria-label="Nome do passo" />
              <div class="beauty-weekdays" role="group" aria-label="Dias de ${escapeHtml(s.name)}">
                ${BEAUTY_WEEKDAYS.map((letter, d) => `<button type="button" class="beauty-day${s.days.includes(d) ? " on" : ""}" data-beauty-day="${d}" data-step-id="${escapeHtml(s.id)}" aria-pressed="${s.days.includes(d)}" title="${BEAUTY_WEEKDAY_NAMES[d]}">${letter}</button>`).join("")}
              </div>
              <div class="beauty-step-tools">
                <button type="button" class="icon-button" data-beauty-move="${escapeHtml(s.id)}" data-dir="-1" aria-label="Subir">↑</button>
                <button type="button" class="icon-button" data-beauty-move="${escapeHtml(s.id)}" data-dir="1" aria-label="Descer">↓</button>
                <button type="button" class="icon-button" data-beauty-remove-step="${escapeHtml(s.id)}" aria-label="Remover passo">×</button>
              </div>
            </div>`).join("")}
        </div>
        <button type="button" class="beauty-link" data-beauty-add-step="${period}">+ Adicionar passo ${period === "am" ? "da manhã" : "da noite"}</button>`).join("")}
      <label class="beauty-reminder-field">Lembrete da rotina da noite
        <input type="time" value="${escapeHtml(beautyState.nightReminder)}" data-beauty-night-reminder />
        <small>${isPushEnabledHere() ? "Chega por notificação só se a rotina da noite ainda não estiver marcada." : "Para receber com o app fechado, ative \"Lembretes no aparelho\" no menu."}</small>
      </label>
    </article>` : "";

  return `
    <div class="beauty-panel-head">
      <div><h2>Rotina de hoje</h2><p>${escapeHtml(weekdayName.charAt(0).toUpperCase() + weekdayName.slice(1))} · os passos mudam conforme o dia da semana</p></div>
      ${beautyEditingRoutine ? "" : `<button type="button" class="secondary-button" data-beauty-action="open-routine-editor">Editar rotina</button>`}
    </div>
    <div class="beauty-grid-2">
      ${periodCard("am", "Manhã", "☀")}
      ${periodCard("pm", "Noite", "🌙")}
    </div>
    ${editor}`;
}

function renderBeautyCloset() {
  const products = [...beautyState.products];
  const restock = products.filter((p) => p.level === "fim");
  const expiring = products.filter((p) => { const e = beautyProductExpiry(p); return e && e.days <= 30; });
  products.sort((a, b) => BEAUTY_CATEGORIES.indexOf(a.category) - BEAUTY_CATEGORIES.indexOf(b.category) || a.name.localeCompare(b.name));
  const byCategory = {};
  products.forEach((p) => { (byCategory[p.category] = byCategory[p.category] || []).push(p); });

  return `
    <div class="beauty-panel-head">
      <div><h2>Armário</h2><p>${products.length} ${products.length === 1 ? "produto" : "produtos"}${expiring.length ? ` · ${expiring.length} perto de vencer ou vencido${expiring.length === 1 ? "" : "s"}` : ""}</p></div>
      <button type="button" class="primary-button beauty-primary" data-beauty-action="new-product">+ Produto</button>
    </div>
    ${restock.length ? `
      <article class="beauty-card beauty-restock">
        <header class="beauty-card-head"><h3>🛒 Lista de recompra</h3><button type="button" class="beauty-link" data-beauty-goto="shopping">Ver lista de compras →</button></header>
        <ul class="beauty-list">${restock.map((p) => `
          <li class="beauty-list-row">
            <div><strong>${escapeHtml(p.name)}</strong><small>${[p.brand, p.price ? formatMoneyBRL(p.price) : "", p.store].filter(Boolean).map(escapeHtml).join(" · ") || "Sem preço ou loja anotados"}</small></div>
            <button type="button" class="secondary-button" data-beauty-bought="${escapeHtml(p.id)}">Comprei</button>
          </li>`).join("")}</ul>
      </article>` : ""}
    ${products.length ? Object.entries(byCategory).map(([category, items]) => `
      <section class="beauty-group">
        <h3 class="beauty-group-title">${escapeHtml(category)}</h3>
        <div class="beauty-cards">${items.map((p) => `
          <article class="beauty-card beauty-item">
            <div class="beauty-item-top">
              <div class="beauty-item-name"><strong>${escapeHtml(p.name)}</strong>${p.brand ? `<small>${escapeHtml(p.brand)}</small>` : ""}</div>
              <button type="button" class="beauty-link" data-beauty-edit-product="${escapeHtml(p.id)}">Editar</button>
            </div>
            <div class="beauty-chips">
              ${beautyExpiryChip(p)}
              ${p.active ? `<span class="beauty-chip">${escapeHtml(p.active)}</span>` : ""}
              ${p.paoMonths ? `<span class="beauty-chip pao" title="Validade depois de aberto">${p.paoMonths}M</span>` : ""}
            </div>
            <div class="beauty-item-foot">
              <div class="beauty-seg" role="group" aria-label="Quanto resta de ${escapeHtml(p.name)}">
                ${BEAUTY_LEVELS.map(([key, label]) => `<button type="button" data-beauty-level="${key}" data-product-id="${escapeHtml(p.id)}" aria-pressed="${p.level === key}">${label}</button>`).join("")}
              </div>
              ${p.openedAt ? "" : `<button type="button" class="beauty-link" data-beauty-opened="${escapeHtml(p.id)}">Abri hoje</button>`}
            </div>
          </article>`).join("")}</div>
      </section>`).join("")
    : `<div class="beauty-empty"><strong>Seu armário está vazio</strong><p>Cadastre os produtos com a data em que abriu e a validade depois de aberto (o potinho "6M" ou "12M" no rótulo). O Ritmo avisa quando estiverem perto de vencer.</p></div>`}`;
}

function renderBeautyTrials() {
  const iso = today();
  const active = beautyState.trials.filter((t) => !t.decision);
  const finished = beautyState.trials.filter((t) => t.decision);
  const testable = beautyState.products.filter((p) => !active.some((t) => t.productId === p.id));

  const trialCard = (t) => {
    if (t.kind === "hair") return hairTrialCard(t);
    const day = Math.floor((beautyDateFromIso(iso) - beautyDateFromIso(t.startDate)) / 86400000) + 1;
    const entry = t.entries[iso] || {};
    const weeks = [0, 1, 2, 3].map((w) => {
      const dates = Object.keys(t.entries).filter((d) => {
        const idx = Math.floor((beautyDateFromIso(d) - beautyDateFromIso(t.startDate)) / 86400000);
        return idx >= w * 7 && idx < (w + 1) * 7;
      });
      const avg = {};
      TRIAL_METRICS.forEach(([key]) => {
        const values = dates.map((d) => t.entries[d][key]).filter(Boolean);
        avg[key] = values.length ? (values.reduce((a, b) => a + b, 0) / values.length) : null;
      });
      return avg;
    });
    return `<article class="beauty-card beauty-trial">
      <header class="beauty-card-head">
        <h3>${escapeHtml(beautyProductName(t.productId))}</h3>
        <span class="beauty-progress">Dia ${Math.max(1, Math.min(day, TRIAL_DAYS))} de ${TRIAL_DAYS}</span>
      </header>
      <div class="beauty-trial-today">
        <p class="beauty-muted">Como está a pele hoje? 1 = nada, 5 = muito</p>
        ${TRIAL_METRICS.map(([key, label]) => `
          <div class="beauty-scale-row">
            <span>${label}</span>
            <div class="beauty-scale" role="group" aria-label="${label} hoje">
              ${[1, 2, 3, 4, 5].map((v) => `<button type="button" data-trial="${escapeHtml(t.id)}" data-metric="${key}" data-value="${v}" aria-pressed="${entry[key] === v}">${v}</button>`).join("")}
            </div>
          </div>`).join("")}
      </div>
      <div class="beauty-table-wrap">
        <table class="beauty-table">
          <thead><tr><th scope="col">Média</th>${weeks.map((_, i) => `<th scope="col">Sem. ${i + 1}</th>`).join("")}</tr></thead>
          <tbody>${TRIAL_METRICS.map(([key, label]) => `<tr><th scope="row">${label}</th>${weeks.map((w) => `<td>${w[key] == null ? "–" : w[key].toFixed(1).replace(".", ",")}</td>`).join("")}</tr>`).join("")}</tbody>
        </table>
      </div>
      <div class="beauty-trial-actions">
        ${day >= TRIAL_DAYS ? `<p class="beauty-muted">As 4 semanas terminaram. O produto fica?</p>` : ""}
        <button type="button" class="secondary-button" data-trial-decide="${escapeHtml(t.id)}" data-decision="fica">Fica na rotina</button>
        <button type="button" class="secondary-button" data-trial-decide="${escapeHtml(t.id)}" data-decision="sai">Não ficou</button>
        <button type="button" class="beauty-link danger" data-trial-remove="${escapeHtml(t.id)}">Cancelar teste</button>
      </div>
    </article>`;
  };

  return `
    <div class="beauty-panel-head">
      <div><h2>Teste de produto novo</h2><p>Decida com base no que aconteceu, e não na memória. Pele: registro diário por 4 semanas. Cabelo: notas a cada lavagem, comparadas com o antes.</p></div>
    </div>
    <article class="beauty-card beauty-inline-form">
      ${testable.length ? `
        <label>Produto
          <select id="beautyTrialProduct">${testable.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml((p.category === "Cabelo" ? "💇 " : "") + p.name + (p.brand ? " · " + p.brand : ""))}</option>`).join("")}</select>
        </label>
        <button type="button" class="primary-button beauty-primary" data-beauty-action="start-trial">Começar teste hoje</button>
        <p class="beauty-muted beauty-trial-kinds">Pele: registro diário por 4 semanas. Cabelo (💇, categoria Cabelo no Armário): registro a cada lavagem, por ${HAIR_TRIAL_WASHES} lavagens, comparando com o cabelo antes do produto.</p>`
        : `<p class="beauty-muted">Cadastre o produto no Armário para começar um teste.</p>`}
      <button type="button" class="beauty-link" data-beauty-action="new-hair-product">+ Cadastrar produto de cabelo</button>
    </article>
    ${active.map(trialCard).join("")}
    ${finished.length ? `
      <section class="beauty-group">
        <h3 class="beauty-group-title">Testes concluídos</h3>
        <ul class="beauty-list">${finished.map((t) => `
          <li class="beauty-list-row">
            <div><strong>${t.kind === "hair" ? "💇 " : ""}${escapeHtml(beautyProductName(t.productId))}</strong><small>Começou em ${escapeHtml(formatDateWithYear(t.startDate))} · ${t.kind === "hair" ? hairTrialWashes(t).length + (hairTrialWashes(t).length === 1 ? " lavagem" : " lavagens") + escapeHtml(hairTrialSummary(t)) : Object.keys(t.entries).length + " registros"}</small>${t.verdict ? `<small class="beauty-trial-verdict">“${escapeHtml(t.verdict)}”</small>` : ""}</div>
            <span class="beauty-chip ${t.decision === "fica" ? "ok" : "danger"}">${t.decision === "fica" ? "Ficou" : "Não ficou"}</span>
          </li>`).join("")}</ul>
      </section>` : ""}`;
}

// ---- Teste de produto de cabelo ----
function hairTrialWashes(t) {
  return Object.keys(t.entries).filter((d) => HAIR_TRIAL_METRICS.some(([k]) => t.entries[d][k])).sort();
}
function hairTrialAverage(t, dates, key) {
  const values = dates.map((d) => t.entries[d][key]).filter(Boolean);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}
// Comparação com o "antes": positivo = melhorou, negativo = piorou (já
// considerando se nota alta é boa ou ruim no critério).
function hairTrialDelta(t, key, dir) {
  const before = t.baseline[key];
  const after = hairTrialAverage(t, hairTrialWashes(t), key);
  if (!before || after == null) return null;
  return (after - before) * dir;
}
function hairTrialSummary(t) {
  const better = HAIR_TRIAL_METRICS.filter(([k, , dir]) => (hairTrialDelta(t, k, dir) || 0) >= 0.5).map(([, label]) => label.toLowerCase());
  const worse = HAIR_TRIAL_METRICS.filter(([k, , dir]) => (hairTrialDelta(t, k, dir) || 0) <= -0.5).map(([, label]) => label.toLowerCase());
  const parts = [];
  if (better.length) parts.push("melhorou " + better.join(", "));
  if (worse.length) parts.push("piorou " + worse.join(", "));
  return parts.length ? " · " + parts.join("; ") : "";
}
function hairTrialCard(t) {
  const iso = today();
  const washes = hairTrialWashes(t);
  const washedToday = washes.includes(iso);
  const count = washes.length;
  const entry = t.entries[iso] || {};
  const hasBaseline = HAIR_TRIAL_METRICS.some(([k]) => t.baseline[k]);
  const lastPast = [...washes].reverse().find((d) => d < iso) || "";
  const firstHalf = washes.slice(0, HAIR_TRIAL_WASHES / 2);
  const secondHalf = washes.slice(HAIR_TRIAL_WASHES / 2);
  const fmt = (v) => (v == null ? "–" : v.toFixed(1).replace(".", ","));
  const scaleRow = (key, label, attr, current) => `
    <div class="beauty-scale-row">
      <span>${label}</span>
      <div class="beauty-scale" role="group" aria-label="${label}">
        ${[1, 2, 3, 4, 5].map((v) => `<button type="button" ${attr} data-metric="${key}" data-value="${v}" aria-pressed="${current[key] === v}">${v}</button>`).join("")}
      </div>
    </div>`;
  const lastedAvg = hairTrialAverage(t, washes, "lasted");
  const trend = (key, dir) => {
    const delta = hairTrialDelta(t, key, dir);
    if (delta == null) return "–";
    return delta >= 0.5 ? `<span class="hair-trend up">▲ melhor</span>` : delta <= -0.5 ? `<span class="hair-trend down">▼ pior</span>` : `<span class="hair-trend same">= igual</span>`;
  };
  const summary = hairTrialSummary(t);
  return `<article class="beauty-card beauty-trial hair-trial">
    <header class="beauty-card-head">
      <h3>💇 ${escapeHtml(beautyProductName(t.productId))}</h3>
      <span class="beauty-progress">${count ? `Lavagem ${Math.min(count, HAIR_TRIAL_WASHES)} de ${HAIR_TRIAL_WASHES}` : "Ainda sem lavagem"}</span>
    </header>
    ${!count ? `
      <div class="beauty-trial-today hair-baseline">
        <p class="beauty-muted"><strong>Antes de começar:</strong> como está seu cabelo sem o produto? (1 = pouco, 5 = muito)</p>
        ${HAIR_TRIAL_METRICS.map(([key, label]) => scaleRow(key, label, `data-trial-baseline="${escapeHtml(t.id)}"`, t.baseline)).join("")}
      </div>` : ""}
    <div class="beauty-trial-today">
      <p class="beauty-muted">${washedToday ? "Lavagem de hoje registrada. Ajuste se quiser." : hasBaseline || count ? "Lavou com o produto hoje? Dê as notas depois de secar (1 = pouco, 5 = muito)." : "Depois da primeira lavagem com o produto, dê as notas aqui (1 = pouco, 5 = muito)."}</p>
      ${HAIR_TRIAL_METRICS.map(([key, label]) => scaleRow(key, label, `data-trial="${escapeHtml(t.id)}"`, entry)).join("")}
      ${washedToday ? `<label class="hair-trial-field">Como usou (opcional)
        <input type="text" maxlength="200" data-trial-note="${escapeHtml(t.id)}" value="${escapeHtml(entry.note || "")}" placeholder="Ex.: com leave-in, secagem natural, fitagem" />
      </label>` : ""}
    </div>
    ${lastPast ? `
      <div class="beauty-scale-row hair-lasted">
        <span>Quantos dias o cabelo ficou bom depois da lavagem de ${escapeHtml(formatShortDate(lastPast))}?</span>
        <div class="beauty-scale" role="group" aria-label="Dias que durou">
          ${[1, 2, 3, 4, 5, 6, 7].map((v) => `<button type="button" data-trial-lasted="${escapeHtml(t.id)}" data-date="${lastPast}" data-value="${v}" aria-pressed="${t.entries[lastPast].lasted === v}">${v === 7 ? "7+" : v}</button>`).join("")}
        </div>
      </div>` : ""}
    <div class="beauty-table-wrap">
      <table class="beauty-table">
        <thead><tr><th scope="col">Média</th><th scope="col">Antes</th><th scope="col">Lav. 1–4</th><th scope="col">Lav. 5–8</th><th scope="col">Resultado</th></tr></thead>
        <tbody>${HAIR_TRIAL_METRICS.map(([key, label, dir]) => `<tr><th scope="row">${label}${dir < 0 ? " <small>(menos é melhor)</small>" : ""}</th><td>${t.baseline[key] || "–"}</td><td>${fmt(hairTrialAverage(t, firstHalf, key))}</td><td>${fmt(hairTrialAverage(t, secondHalf, key))}</td><td>${trend(key, dir)}</td></tr>`).join("")}
        <tr><th scope="row">Dias bom depois de lavar</th><td>–</td><td>${fmt(hairTrialAverage(t, firstHalf, "lasted"))}</td><td>${fmt(hairTrialAverage(t, secondHalf, "lasted"))}</td><td>${lastedAvg == null ? "–" : fmt(lastedAvg) + " em média"}</td></tr></tbody>
      </table>
    </div>
    ${count ? `<details class="hair-trial-history"><summary>Lavagens registradas (${count})</summary><ul>${[...washes].reverse().map((d) => {
      const e = t.entries[d];
      return `<li><strong>${escapeHtml(formatShortDate(d))}</strong> ${HAIR_TRIAL_METRICS.filter(([k]) => e[k]).map(([k, label]) => `${escapeHtml(label.split(" ")[0])} ${e[k]}`).join(" · ")}${e.lasted ? ` · durou ${e.lasted === 7 ? "7+" : e.lasted} ${e.lasted === 1 ? "dia" : "dias"}` : ""}${e.note ? `<small>${escapeHtml(e.note)}</small>` : ""}</li>`;
    }).join("")}</ul></details>` : ""}
    <div class="beauty-trial-actions">
      ${count >= HAIR_TRIAL_WASHES ? `<p class="beauty-muted">As ${HAIR_TRIAL_WASHES} lavagens terminaram${summary ? ": " + escapeHtml(summary.slice(3)) : ""}. O produto fica?</p>` : ""}
      <label class="hair-trial-field">Veredito (opcional)
        <input type="text" maxlength="300" data-trial-verdict="${escapeHtml(t.id)}" value="${escapeHtml(t.verdict)}" placeholder="Ex.: ótimo no day-after, pesa na raiz" />
      </label>
      <button type="button" class="secondary-button" data-trial-decide="${escapeHtml(t.id)}" data-decision="fica">Fica na rotina</button>
      <button type="button" class="secondary-button" data-trial-decide="${escapeHtml(t.id)}" data-decision="sai">Não ficou</button>
      <button type="button" class="beauty-link danger" data-trial-remove="${escapeHtml(t.id)}">Cancelar teste</button>
    </div>
  </article>`;
}

function renderBeautyPerfumes() {
  const suggestion = perfumeSuggestions();
  const perfumes = [...beautyState.perfumes].sort((a, b) => a.name.localeCompare(b.name));
  const forgotten = perfumes
    .map((p) => ({ p, days: perfumeDaysSinceWorn(p) }))
    .filter(({ days }) => days === null || days >= 45)
    .sort((a, b) => (b.days === null ? 99999 : b.days) - (a.days === null ? 99999 : a.days))
    .slice(0, 5);
  const iso = today();
  const wornToday = (p) => p.wears.includes(iso);
  const wearButton = (p) => `<button type="button" class="beauty-wear${wornToday(p) ? " on" : ""}" data-perfume-wear="${escapeHtml(p.id)}" aria-pressed="${wornToday(p)}">${wornToday(p) ? "✓ Usei hoje" : "Usei hoje"}</button>`;

  const suggestionCard = suggestion.temp === null
    ? `<article class="beauty-card beauty-suggest"><h3>Sugestão pelo clima</h3><p class="beauty-muted">Busque sua cidade na previsão do tempo, na tela Hoje, para receber sugestões da sua coleção.</p></article>`
    : `<article class="beauty-card beauty-suggest">
        <header class="beauty-card-head"><h3>Para hoje: ${suggestion.fromDay ? "média de " : ""}${Math.round(suggestion.temp)} °C, ${escapeHtml(suggestion.band.label)}</h3></header>
        <p class="beauty-muted">${suggestion.fromDay && suggestion.min !== null && suggestion.max !== null
          ? `Mínima de ${Math.round(suggestion.min)}° e máxima de ${Math.round(suggestion.max)}°. `
          : suggestion.fromDay ? "" : "Temperatura de agora (a previsão do dia não está disponível). "}Famílias que costumam funcionar: ${escapeHtml(suggestion.band.families.join(", "))}.</p>
        ${suggestion.list.length ? `<ul class="beauty-list">${suggestion.list.map((p) => {
          const days = perfumeDaysSinceWorn(p);
          return `<li class="beauty-list-row"><div><strong>${escapeHtml(p.name)}</strong><small>${[p.brand, p.family, days === null ? "ainda não usado" : days === 0 ? "usado hoje" : `usado há ${days} ${days === 1 ? "dia" : "dias"}`].filter(Boolean).map(escapeHtml).join(" · ")}</small></div>${wearButton(p)}</li>`;
        }).join("")}</ul>` : `<p class="beauty-muted">Nenhum perfume da coleção nessas famílias. Informe a família olfativa de cada perfume para receber sugestões.</p>`}
      </article>`;

  return `
    <div class="beauty-panel-head">
      <div><h2>Perfumes</h2><p>${perfumes.length} na coleção</p></div>
      <button type="button" class="primary-button beauty-primary" data-beauty-action="new-perfume">+ Perfume</button>
    </div>
    <div class="beauty-grid-2">
      ${suggestionCard}
      <article class="beauty-card">
        <header class="beauty-card-head"><h3>Esquecidos na prateleira</h3></header>
        ${forgotten.length ? `<ul class="beauty-list">${forgotten.map(({ p, days }) => `
          <li class="beauty-list-row"><div><strong>${escapeHtml(p.name)}</strong><small>${days === null ? "Nunca marcado como usado" : `Faz ${days} dias que você não usa`}</small></div>${wearButton(p)}</li>`).join("")}</ul>`
          : `<p class="beauty-muted">${perfumes.length ? "Todos os perfumes foram usados nos últimos 45 dias." : "Cadastre sua coleção para ver aqui o que está parado."}</p>`}
      </article>
    </div>
    ${perfumes.length ? `<div class="beauty-cards">${perfumes.map((p) => {
      const days = perfumeDaysSinceWorn(p);
      const costPerUse = p.price && p.wears.length ? p.price / p.wears.length : 0;
      return `<article class="beauty-card beauty-item beauty-perfume">
        <div class="beauty-item-top">
          <div class="beauty-item-name"><strong>${escapeHtml(p.name)}</strong>${p.brand ? `<small>${escapeHtml(p.brand)}</small>` : ""}</div>
          <button type="button" class="beauty-link" data-beauty-edit-perfume="${escapeHtml(p.id)}">Editar</button>
        </div>
        <div class="beauty-chips">
          ${p.concentration ? `<span class="beauty-chip">${escapeHtml(p.concentration)}</span>` : ""}
          ${p.family ? `<span class="beauty-chip family">${escapeHtml(p.family)}</span>` : ""}
          ${p.format !== "frasco" ? `<span class="beauty-chip">${escapeHtml(PERFUME_FORMATS.find((f) => f[0] === p.format)[1])}</span>` : ""}
        </div>
        ${p.notesTop || p.notesHeart || p.notesBase ? `<dl class="perfume-notes">
          ${p.notesTop ? `<div><dt>Saída</dt><dd>${escapeHtml(p.notesTop)}</dd></div>` : ""}
          ${p.notesHeart ? `<div><dt>Coração</dt><dd>${escapeHtml(p.notesHeart)}</dd></div>` : ""}
          ${p.notesBase ? `<div><dt>Fundo</dt><dd>${escapeHtml(p.notesBase)}</dd></div>` : ""}
        </dl>` : ""}
        <p class="beauty-muted perfume-usage">${p.wears.length} ${p.wears.length === 1 ? "uso" : "usos"}${days === 0 ? " · usado hoje" : days !== null ? ` · último há ${days} ${days === 1 ? "dia" : "dias"}` : ""}${costPerUse ? ` · ${escapeHtml(formatMoneyBRL(costPerUse))} por uso` : ""}</p>
        <div class="beauty-item-foot">
          <div class="beauty-seg" role="group" aria-label="Quanto resta de ${escapeHtml(p.name)}">
            ${BEAUTY_LEVELS.map(([key, label]) => `<button type="button" data-perfume-level="${key}" data-perfume-id="${escapeHtml(p.id)}" aria-pressed="${p.level === key}">${label}</button>`).join("")}
          </div>
          ${wearButton(p)}
        </div>
      </article>`;
    }).join("")}</div>`
    : `<div class="beauty-empty"><strong>Nenhum perfume cadastrado</strong><p>Adicione cada perfume com a família olfativa: é ela que alimenta a sugestão pelo clima.</p></div>`}`;
}

function renderBeautyWishlist() {
  const samples = beautyState.wishlist.filter((w) => w.kind === "amostra");
  const wishes = beautyState.wishlist.filter((w) => w.kind === "desejo");
  const row = (w) => `
    <li class="beauty-list-row beauty-wish">
      <div>
        <strong>${escapeHtml(w.name)}</strong>
        <small>${[w.brand, w.kind === "desejo" ? (w.tested ? "já testei" : "nunca testei") : ""].filter(Boolean).map(escapeHtml).join(" · ")}</small>
        ${w.kind === "amostra" ? `<div class="beauty-stars" role="group" aria-label="Nota de ${escapeHtml(w.name)}">${[1, 2, 3, 4, 5].map((v) => `<button type="button" data-wish-rate="${escapeHtml(w.id)}" data-value="${v}" aria-pressed="${w.rating >= v}" aria-label="${v} de 5">★</button>`).join("")}</div>` : ""}
      </div>
      <div class="beauty-wish-tools">
        ${w.kind === "desejo" ? `<button type="button" class="beauty-link" data-wish-tested="${escapeHtml(w.id)}">${w.tested ? "Marcar como não testado" : "Já testei"}</button>` : ""}
        <button type="button" class="secondary-button" data-wish-to-collection="${escapeHtml(w.id)}">Comprei</button>
        <button type="button" class="icon-button" data-wish-remove="${escapeHtml(w.id)}" aria-label="Remover ${escapeHtml(w.name)}">×</button>
      </div>
    </li>`;
  return `
    <div class="beauty-panel-head">
      <div><h2>Desejos e amostras</h2><p>O que quer testar, as amostras que recebeu e o que compraria.</p></div>
    </div>
    <form class="beauty-card beauty-inline-form" id="beautyWishForm">
      <label>Perfume<input name="name" maxlength="120" required placeholder="Ex.: Libre" /></label>
      <label>Marca<input name="brand" maxlength="80" placeholder="Ex.: YSL" /></label>
      <label>Tipo<select name="kind"><option value="desejo">Desejo</option><option value="amostra">Amostra que tenho</option></select></label>
      <button type="submit" class="primary-button beauty-primary">Adicionar</button>
    </form>
    <div class="beauty-grid-2">
      <article class="beauty-card">
        <header class="beauty-card-head"><h3>Amostras</h3><span class="beauty-progress">${samples.length}</span></header>
        ${samples.length ? `<ul class="beauty-list">${samples.map(row).join("")}</ul>` : `<p class="beauty-muted">Anote as amostras e dê uma nota depois de usar.</p>`}
      </article>
      <article class="beauty-card">
        <header class="beauty-card-head"><h3>Desejos</h3><span class="beauty-progress">${wishes.length}</span></header>
        ${wishes.length ? `<ul class="beauty-list">${wishes.map(row).join("")}</ul>` : `<p class="beauty-muted">Perfumes que você quer conhecer ou comprar.</p>`}
      </article>
    </div>`;
}

// ---- Modais ----
function openBeautyProductModal(product) {
  beautyEditingProductId = product ? product.id : null;
  const f = $("#beautyProductForm");
  if (!f) return;
  $("#beautyProductTitle").textContent = product ? "Editar produto" : "Novo produto";
  f.elements.namedItem("name").value = product ? product.name : "";
  f.elements.namedItem("brand").value = product ? product.brand : "";
  f.elements.namedItem("category").value = product ? product.category : "Hidratante";
  f.elements.namedItem("active").value = product ? product.active : "";
  f.elements.namedItem("openedAt").value = product ? product.openedAt : "";
  f.elements.namedItem("paoMonths").value = product ? String(product.paoMonths || "") : "";
  f.elements.namedItem("price").value = product && product.price ? String(product.price) : "";
  f.elements.namedItem("store").value = product ? product.store : "";
  $("#beautyProductDelete").classList.toggle("hidden", !product);
  $("#beautyProductBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("name").focus(), 30);
}
function closeBeautyProductModal() {
  $("#beautyProductBackdrop")?.classList.add("hidden");
  beautyEditingProductId = null;
}
function submitBeautyProduct(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const data = {
    name: f.elements.namedItem("name").value.trim(), brand: f.elements.namedItem("brand").value.trim(), category: f.elements.namedItem("category").value,
    active: f.elements.namedItem("active").value.trim(), openedAt: f.elements.namedItem("openedAt").value, paoMonths: Number(f.elements.namedItem("paoMonths").value) || 0,
    price: Number(String(f.elements.namedItem("price").value).replace(",", ".")) || 0, store: f.elements.namedItem("store").value.trim()
  };
  if (!data.name) return;
  const existing = beautyState.products.find((p) => p.id === beautyEditingProductId);
  if (existing) Object.assign(existing, data);
  else beautyState.products.push({ id: makeId(), level: "cheio", createdAt: Date.now(), ...data });
  beautyState = normalizeBeauty(beautyState);
  saveBeauty();
  closeBeautyProductModal();
  renderBeauty();
  showToast(existing ? "Produto atualizado" : "Produto adicionado ao armário");
}
function deleteBeautyProduct() {
  const p = beautyState.products.find((x) => x.id === beautyEditingProductId);
  if (!p || !confirm(`Excluir "${p.name}" do armário?`)) return;
  beautyState.products = beautyState.products.filter((x) => x.id !== p.id);
  beautyState.trials = beautyState.trials.filter((t) => t.productId !== p.id);
  saveBeauty();
  closeBeautyProductModal();
  renderBeauty();
}

function openBeautyPerfumeModal(perfume) {
  beautyEditingPerfumeId = perfume ? perfume.id : null;
  const f = $("#beautyPerfumeForm");
  if (!f) return;
  $("#beautyPerfumeTitle").textContent = perfume ? "Editar perfume" : "Novo perfume";
  f.elements.namedItem("name").value = perfume ? perfume.name : "";
  f.elements.namedItem("brand").value = perfume ? perfume.brand : "";
  f.elements.namedItem("concentration").value = perfume ? perfume.concentration : "";
  f.elements.namedItem("family").value = perfume ? perfume.family : "";
  f.elements.namedItem("format").value = perfume ? perfume.format : "frasco";
  f.elements.namedItem("price").value = perfume && perfume.price ? String(perfume.price) : "";
  f.elements.namedItem("notesTop").value = perfume ? perfume.notesTop : "";
  f.elements.namedItem("notesHeart").value = perfume ? perfume.notesHeart : "";
  f.elements.namedItem("notesBase").value = perfume ? perfume.notesBase : "";
  $("#beautyPerfumeDelete").classList.toggle("hidden", !perfume);
  $("#beautyPerfumeBackdrop").classList.remove("hidden");
  setTimeout(() => f.elements.namedItem("name").focus(), 30);
}
function closeBeautyPerfumeModal() {
  $("#beautyPerfumeBackdrop")?.classList.add("hidden");
  beautyEditingPerfumeId = null;
}
function submitBeautyPerfume(event) {
  event.preventDefault();
  const f = event.currentTarget;
  const data = {
    name: f.elements.namedItem("name").value.trim(), brand: f.elements.namedItem("brand").value.trim(), concentration: f.elements.namedItem("concentration").value,
    family: f.elements.namedItem("family").value, format: f.elements.namedItem("format").value, price: Number(String(f.elements.namedItem("price").value).replace(",", ".")) || 0,
    notesTop: f.elements.namedItem("notesTop").value.trim(), notesHeart: f.elements.namedItem("notesHeart").value.trim(), notesBase: f.elements.namedItem("notesBase").value.trim()
  };
  if (!data.name) return;
  const existing = beautyState.perfumes.find((p) => p.id === beautyEditingPerfumeId);
  if (existing) Object.assign(existing, data);
  else beautyState.perfumes.push({ id: makeId(), level: "cheio", wears: [], createdAt: Date.now(), ...data });
  beautyState = normalizeBeauty(beautyState);
  saveBeauty();
  closeBeautyPerfumeModal();
  renderBeauty();
  showToast(existing ? "Perfume atualizado" : "Perfume adicionado à coleção");
}
function deleteBeautyPerfume() {
  const p = beautyState.perfumes.find((x) => x.id === beautyEditingPerfumeId);
  if (!p || !confirm(`Excluir "${p.name}" da coleção?`)) return;
  beautyState.perfumes = beautyState.perfumes.filter((x) => x.id !== p.id);
  saveBeauty();
  closeBeautyPerfumeModal();
  renderBeauty();
}

// ---- Lista de compras ----
// Sugestões automáticas: produtos do armário no fim, vencidos ou perto de
// vencer, e perfumes (frasco) no fim — que ainda não estejam na lista.
function beautyShoppingSuggestions() {
  const pending = beautyState.shopping.filter((i) => !i.done);
  const listed = (key, id) => pending.some((i) => i[key] === id);
  const skip = new Set(beautyState.shoppingSkip);
  const out = [];
  beautyState.products.forEach((p) => {
    if (listed("productId", p.id)) return;
    const exp = beautyProductExpiry(p);
    let key = "";
    let reason = "";
    if (p.level === "fim") { key = `p:${p.id}:fim`; reason = "No fim"; }
    else if (exp && exp.days < 0) { key = `p:${p.id}:${exp.expiresAt}`; reason = "Vencido"; }
    else if (exp && exp.days <= 30) { key = `p:${p.id}:${exp.expiresAt}`; reason = exp.days === 0 ? "Vence hoje" : `Vence em ${exp.days} ${exp.days === 1 ? "dia" : "dias"}`; }
    if (!key || skip.has(key)) return;
    out.push({ key, reason, name: p.name, brand: p.brand, category: p.category === "Cabelo" ? "Cabelo" : "Skin care", price: p.price, store: p.store, productId: p.id, perfumeId: "" });
  });
  beautyState.perfumes.forEach((p) => {
    const key = `f:${p.id}:fim`;
    if (p.level !== "fim" || p.format !== "frasco" || listed("perfumeId", p.id) || skip.has(key)) return;
    out.push({ key, reason: "Perfume no fim", name: p.name, brand: p.brand, category: "Perfume", price: p.price, store: "", productId: "", perfumeId: p.id });
  });
  return out;
}
function beautyShoppingPendingCount() {
  return beautyState.shopping.filter((i) => !i.done).length;
}
function beautyShoppingItemFrom(src) {
  return {
    id: makeId(), name: src.name, brand: src.brand || "", category: src.category || "Outro", qty: 1,
    price: src.price || 0, store: src.store || "", productId: src.productId || "", perfumeId: src.perfumeId || "",
    done: false, doneAt: "", launched: false, createdAt: Date.now()
  };
}
// ---- Histórico de preços ----
// O mesmo produto é reconhecido pelo nome + marca, sem diferenciar
// maiúsculas nem acentos.
function beautyPriceKey(item) {
  return normalizeSearchText(item.name) + "|" + normalizeSearchText(item.brand);
}
function beautyPriceInfo(item) {
  const key = beautyPriceKey(item);
  const list = beautyState.priceHistory.filter((h) => beautyPriceKey(h) === key);
  if (!list.length) return null;
  const last = list.reduce((a, b) => ((b.date || "") >= (a.date || "") ? b : a));
  const cheapest = list.reduce((a, b) => (b.price < a.price ? b : a));
  return { last, cheapest, count: list.length };
}
function beautyPriceHint(item) {
  const info = beautyPriceInfo(item);
  if (!info) return "";
  const where = (h) => (h.store ? " na " + h.store : "");
  let text = `Última: ${formatMoneyBRL(info.last.price)}${where(info.last)}`;
  if (info.cheapest !== info.last && info.cheapest.price < info.last.price) text += ` · mais barato: ${formatMoneyBRL(info.cheapest.price)}${where(info.cheapest)}`;
  return text;
}
function beautyRecordPrice(item) {
  if (!(item.price > 0)) return;
  beautyState.priceHistory.push({ id: makeId(), name: item.name, brand: item.brand || "", price: item.price, store: item.store || "", date: today() });
  if (beautyState.priceHistory.length > 400) beautyState.priceHistory = beautyState.priceHistory.slice(-400);
}

function renderBeautyShopping() {
  const items = beautyState.shopping;
  const pending = items.filter((i) => !i.done);
  const bought = items.filter((i) => i.done).sort((a, b) => (b.doneAt || "").localeCompare(a.doneAt || ""));
  const total = (list) => list.reduce((n, i) => n + i.price * i.qty, 0);
  const suggestions = beautyShoppingSuggestions();
  const toLaunch = bought.filter((i) => i.price > 0 && !i.launched);
  const byStore = {};
  pending.forEach((i) => { (byStore[i.store] = byStore[i.store] || []).push(i); });
  const stores = Object.keys(byStore).sort((a, b) => (a === "") - (b === "") || a.localeCompare(b));
  const storeNames = [...new Set([...items.map((i) => i.store), ...beautyState.products.map((x) => x.store)].filter(Boolean))].sort();

  const row = (i) => `
    <li class="shop-row">
      <label class="beauty-check${i.done ? " done" : ""}">
        <input type="checkbox" data-shop-check="${escapeHtml(i.id)}" ${i.done ? "checked" : ""} />
        <span>${i.qty > 1 ? `<b class="shop-qty">${i.qty}×</b> ` : ""}${escapeHtml(i.name)}
          <small class="shop-meta">${[i.brand, i.category, i.price ? formatMoneyBRL(i.price * i.qty) : ""].filter(Boolean).map(escapeHtml).join(" · ")}</small>
          ${!i.done && beautyPriceHint(i) ? `<small class="shop-price-hint">${escapeHtml(beautyPriceHint(i))}</small>` : ""}
        </span>
      </label>
      <button type="button" class="icon-button" data-shop-remove="${escapeHtml(i.id)}" aria-label="Remover ${escapeHtml(i.name)}">×</button>
    </li>`;

  return `
    <div class="beauty-panel-head">
      <div><h2>Lista de compras</h2><p>${pending.length ? `${pending.length} ${pending.length === 1 ? "item" : "itens"} para comprar${total(pending) ? ` · cerca de ${formatMoneyBRL(total(pending))}` : ""}` : "Nada pendente por aqui."}</p></div>
    </div>
    <form class="beauty-card beauty-inline-form shop-form" id="beautyShopForm">
      <label class="shop-name">Item<input name="name" maxlength="120" required placeholder="Ex.: Protetor solar FPS 50" /></label>
      <label>Marca<input name="brand" maxlength="80" placeholder="Ex.: La Roche-Posay" /></label>
      <label>Categoria<select name="category">${SHOPPING_CATEGORIES.map((c) => `<option>${escapeHtml(c)}</option>`).join("")}</select></label>
      <label class="shop-small">Qtd.<input name="qty" type="number" min="1" max="99" value="1" inputmode="numeric" /></label>
      <label class="shop-small">Preço (R$)<input name="price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0,00" /></label>
      <label>Loja<input name="store" maxlength="80" list="shopStoreList" placeholder="Ex.: farmácia" /></label>
      <datalist id="shopStoreList">${storeNames.map((n) => `<option value="${escapeHtml(n)}"></option>`).join("")}</datalist>
      <button type="submit" class="primary-button beauty-primary">Adicionar</button>
    </form>
    ${suggestions.length ? `
      <article class="beauty-card beauty-restock">
        <header class="beauty-card-head"><h3>💡 Sugestões do armário</h3>${suggestions.length > 1 ? `<button type="button" class="beauty-link" data-shop-add-all>Adicionar todas</button>` : ""}</header>
        <ul class="beauty-list">${suggestions.map((sg) => `
          <li class="beauty-list-row">
            <div><strong>${escapeHtml(sg.name)}</strong><small>${[sg.reason, sg.brand, sg.price ? formatMoneyBRL(sg.price) : ""].filter(Boolean).map(escapeHtml).join(" · ")}</small></div>
            <div class="beauty-wish-tools">
              <button type="button" class="beauty-link" data-shop-skip="${escapeHtml(sg.key)}">Não recomprar</button>
              <button type="button" class="secondary-button" data-shop-suggest="${escapeHtml(sg.key)}">+ Lista</button>
            </div>
          </li>`).join("")}</ul>
      </article>` : ""}
    ${pending.length ? stores.map((store) => `
      <article class="beauty-card">
        <header class="beauty-card-head"><h3>${store ? "🏬 " + escapeHtml(store) : "🛒 Sem loja definida"}</h3><span class="beauty-progress">${byStore[store].length}</span></header>
        <ul class="beauty-checklist">${byStore[store].sort((a, b) => SHOPPING_CATEGORIES.indexOf(a.category) - SHOPPING_CATEGORIES.indexOf(b.category) || a.name.localeCompare(b.name)).map(row).join("")}</ul>
      </article>`).join("")
    : `<div class="beauty-empty"><strong>Lista vazia</strong><p>Anote o que precisa comprar — skin care, cabelo, maquiagem, perfume. Os produtos do armário que estão no fim ou perto de vencer aparecem como sugestão.</p></div>`}
    ${bought.length ? `
      <article class="beauty-card shop-bought">
        <header class="beauty-card-head"><h3>✓ Comprados</h3><span class="beauty-progress">${bought.length}</span></header>
        <ul class="beauty-checklist">${bought.map(row).join("")}</ul>
        <div class="shop-bought-tools">
          ${toLaunch.length ? `<button type="button" class="secondary-button" data-shop-launch>Lançar ${formatMoneyBRL(total(toLaunch))} em Finanças</button>` : ""}
          <button type="button" class="beauty-link" data-shop-clear>Limpar comprados</button>
        </div>
      </article>` : ""}`;
}
function beautyShoppingToggle(id, done) {
  const item = beautyState.shopping.find((i) => i.id === id);
  if (!item) return;
  if (done && !(item.price > 0)) {
    const info = beautyPriceInfo(item);
    const answer = prompt(`Quanto custou "${item.name}" (por unidade)? Fica no histórico de preços. Deixe vazio para pular.`, info ? String(info.last.price).replace(".", ",") : "");
    const value = answer == null ? 0 : Number(String(answer).replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
    if (value > 0) item.price = Math.round(value * 100) / 100;
  }
  item.done = done;
  item.doneAt = done ? today() : "";
  if (done) beautyRecordPrice(item);
  else {
    // Desmarcou: tira a compra de hoje desse item do histórico.
    const key = beautyPriceKey(item);
    const idx = beautyState.priceHistory.map((h) => beautyPriceKey(h) === key && h.date === today()).lastIndexOf(true);
    if (idx >= 0) beautyState.priceHistory.splice(idx, 1);
  }
  let note = "";
  if (done && item.productId) {
    const product = beautyState.products.find((x) => x.id === item.productId);
    if (product) { product.level = "cheio"; product.openedAt = ""; note = " No armário ele voltou para \"Cheio\"."; }
  }
  if (done && item.perfumeId) {
    const perfume = beautyState.perfumes.find((x) => x.id === item.perfumeId);
    if (perfume) { perfume.level = "cheio"; note = " Na coleção ele voltou para \"Cheio\"."; }
  }
  saveBeauty();
  renderBeauty();
  if (done) showToast(`"${item.name}" comprado.${note}`);
}
function beautyShoppingLaunch() {
  const list = beautyState.shopping.filter((i) => i.done && i.price > 0 && !i.launched);
  if (!list.length) return;
  const sum = list.reduce((n, i) => n + i.price * i.qty, 0);
  const month = financeActiveMonth();
  if (!isMonthEditable(month)) { showToast("O mês atual de Finanças não está editável; nada foi lançado."); return; }
  if (!confirm(`Lançar ${list.length} ${list.length === 1 ? "compra" : "compras"} (${formatMoneyBRL(sum)}) nos gastos variáveis deste mês, na categoria Beleza?`)) return;
  list.forEach((i) => {
    month.variable.push({ id: makeId(), name: "Beleza · " + (i.qty > 1 ? i.qty + "× " : "") + i.name, value: Math.round(i.price * i.qty * 100) / 100, paid: true, category: "Beleza" });
    i.launched = true;
  });
  saveFinance();
  saveBeauty();
  renderBeauty();
  showToast("Compras lançadas em Finanças.");
}

// ---- Ações ----
function beautyMarkBought(product) {
  if (product.price > 0 && confirm(`Lançar ${formatMoneyBRL(product.price)} em Finanças, nos gastos variáveis deste mês?`)) {
    const month = financeActiveMonth();
    if (isMonthEditable(month)) {
      month.variable.push({ id: makeId(), name: "Skin care · " + product.name, value: product.price, paid: true, category: "Beleza" });
      saveFinance();
    } else {
      showToast("O mês atual de Finanças não está editável; o gasto não foi lançado.");
    }
  }
  product.level = "cheio";
  product.openedAt = "";
  saveBeauty();
  renderBeauty();
  showToast(`"${product.name}" saiu da lista de recompra. Toque em "Abri hoje" quando abrir.`);
}

function initBeautyEvents() {
  $("#beautyTabs")?.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-beauty-tab]");
    if (!tab) return;
    beautyTab = tab.dataset.beautyTab;
    renderBeauty();
  });

  const panel = $("#beautyPanel");
  if (!panel) return;

  panel.addEventListener("click", (event) => {
    const el = event.target.closest("button");
    if (!el) return;
    const d = el.dataset;
    const findStep = (id) => beautyState.steps.find((s) => s.id === id);

    if (d.beautyAction === "open-routine-editor") { beautyEditingRoutine = true; return renderBeauty(); }
    if (d.beautyAction === "close-routine-editor") { beautyEditingRoutine = false; return renderBeauty(); }
    if (d.beautyAction === "new-product") return openBeautyProductModal(null);
    if (d.beautyAction === "new-hair-product") {
      openBeautyProductModal(null);
      $("#beautyProductForm")?.elements.namedItem("category") && ($("#beautyProductForm").elements.namedItem("category").value = "Cabelo");
      return;
    }
    if (d.beautyAction === "new-perfume") return openBeautyPerfumeModal(null);
    if (d.beautyAction === "start-trial") {
      const productId = $("#beautyTrialProduct")?.value;
      if (!productId) return;
      const product = beautyState.products.find((p) => p.id === productId);
      const kind = product && product.category === "Cabelo" ? "hair" : "skin";
      beautyState.trials.push({ id: makeId(), productId, kind, startDate: today(), baseline: {}, entries: {}, decision: "", verdict: "" });
      if (kind === "hair") showToast("Teste de cabelo criado. Antes de usar, dê as notas de como o cabelo está hoje.");
      saveBeauty();
      return renderBeauty();
    }

    if (d.beautyDay !== undefined) {
      const step = findStep(d.stepId);
      if (!step) return;
      const day = Number(d.beautyDay);
      step.days = step.days.includes(day) ? step.days.filter((x) => x !== day) : [...step.days, day].sort((a, b) => a - b);
      saveBeauty();
      return renderBeauty();
    }
    if (d.beautyMove) {
      const step = findStep(d.beautyMove);
      if (!step) return;
      const same = beautyState.steps.filter((s) => s.period === step.period);
      const idx = same.indexOf(step);
      const target = same[idx + Number(d.dir)];
      if (!target) return;
      const a = beautyState.steps.indexOf(step);
      const b = beautyState.steps.indexOf(target);
      [beautyState.steps[a], beautyState.steps[b]] = [beautyState.steps[b], beautyState.steps[a]];
      saveBeauty();
      return renderBeauty();
    }
    if (d.beautyRemoveStep) {
      const step = findStep(d.beautyRemoveStep);
      if (!step || !confirm(`Remover o passo "${step.name}"?`)) return;
      beautyState.steps = beautyState.steps.filter((s) => s.id !== step.id);
      saveBeauty();
      return renderBeauty();
    }
    if (d.beautyAddStep) {
      beautyState.steps.push({ id: makeId(), name: "Novo passo", period: d.beautyAddStep, days: [] });
      saveBeauty();
      renderBeauty();
      const inputs = panel.querySelectorAll("[data-beauty-step-name]");
      const last = [...inputs].filter((i) => findStep(i.dataset.beautyStepName)?.period === d.beautyAddStep).pop();
      if (last) { last.focus(); last.select(); }
      return;
    }

    if (d.beautyEditProduct) return openBeautyProductModal(beautyState.products.find((p) => p.id === d.beautyEditProduct));
    if (d.beautyLevel) {
      const p = beautyState.products.find((x) => x.id === d.productId);
      if (!p) return;
      p.level = d.beautyLevel;
      saveBeauty();
      return renderBeauty();
    }
    if (d.beautyOpened) {
      const p = beautyState.products.find((x) => x.id === d.beautyOpened);
      if (!p) return;
      p.openedAt = today();
      saveBeauty();
      renderBeauty();
      return showToast(p.paoMonths ? `Validade depois de aberto: até ${formatDateWithYear(beautyAddMonths(p.openedAt, p.paoMonths))}` : "Data de abertura anotada");
    }
    if (d.beautyBought) {
      const p = beautyState.products.find((x) => x.id === d.beautyBought);
      if (p) beautyMarkBought(p);
      return;
    }

    if (d.beautyGoto) { beautyTab = d.beautyGoto; return renderBeauty(); }
    if (d.trial) {
      const t = beautyState.trials.find((x) => x.id === d.trial);
      if (!t) return;
      const iso = today();
      const entry = t.entries[iso] = { ...(t.entries[iso] || {}) };
      const value = Number(d.value);
      if (entry[d.metric] === value) delete entry[d.metric]; else entry[d.metric] = value;
      if (t.kind === "hair") {
        // Registrar a lavagem também marca "Lavar cabelo" no dia.
        if (HAIR_TRIAL_METRICS.some(([k]) => entry[k])) {
          const done = new Set(beautyState.hairLog[iso] || []);
          done.add("Lavar cabelo");
          beautyState.hairLog[iso] = [...done];
        } else if (!entry.note && !entry.lasted) {
          delete t.entries[iso];
        }
      }
      saveBeauty();
      return renderBeauty();
    }
    if (d.trialBaseline) {
      const t = beautyState.trials.find((x) => x.id === d.trialBaseline);
      if (!t) return;
      const value = Number(d.value);
      t.baseline = { ...t.baseline };
      if (t.baseline[d.metric] === value) delete t.baseline[d.metric]; else t.baseline[d.metric] = value;
      saveBeauty();
      return renderBeauty();
    }
    if (d.trialLasted) {
      const t = beautyState.trials.find((x) => x.id === d.trialLasted);
      const entry = t && t.entries[d.date];
      if (!entry) return;
      const value = Number(d.value);
      if (entry.lasted === value) delete entry.lasted; else entry.lasted = value;
      saveBeauty();
      return renderBeauty();
    }
    if (d.trialDecide) {
      const t = beautyState.trials.find((x) => x.id === d.trialDecide);
      if (!t) return;
      t.decision = d.decision;
      saveBeauty();
      renderBeauty();
      return showToast(d.decision === "fica" ? "Anotado: o produto fica na rotina" : "Anotado: o produto não ficou");
    }
    if (d.trialRemove) {
      if (!confirm("Cancelar este teste e apagar os registros dele?")) return;
      beautyState.trials = beautyState.trials.filter((x) => x.id !== d.trialRemove);
      saveBeauty();
      return renderBeauty();
    }

    if (d.beautyEditPerfume) return openBeautyPerfumeModal(beautyState.perfumes.find((p) => p.id === d.beautyEditPerfume));
    if (d.perfumeLevel) {
      const p = beautyState.perfumes.find((x) => x.id === d.perfumeId);
      if (!p) return;
      p.level = d.perfumeLevel;
      saveBeauty();
      return renderBeauty();
    }
    if (d.perfumeWear) {
      const p = beautyState.perfumes.find((x) => x.id === d.perfumeWear);
      if (!p) return;
      const iso = today();
      p.wears = p.wears.includes(iso) ? p.wears.filter((w) => w !== iso) : [...p.wears, iso].sort();
      saveBeauty();
      return renderBeauty();
    }

    if (d.wishRate) {
      const w = beautyState.wishlist.find((x) => x.id === d.wishRate);
      if (!w) return;
      const value = Number(d.value);
      w.rating = w.rating === value ? 0 : value;
      saveBeauty();
      return renderBeauty();
    }
    if (d.wishTested) {
      const w = beautyState.wishlist.find((x) => x.id === d.wishTested);
      if (!w) return;
      w.tested = !w.tested;
      saveBeauty();
      return renderBeauty();
    }
    if (d.wishToCollection) {
      const w = beautyState.wishlist.find((x) => x.id === d.wishToCollection);
      if (!w) return;
      beautyState.wishlist = beautyState.wishlist.filter((x) => x.id !== w.id);
      const perfume = { id: makeId(), name: w.name, brand: w.brand, level: "cheio", wears: [], createdAt: Date.now(), format: "frasco" };
      beautyState.perfumes.push(perfume);
      beautyState = normalizeBeauty(beautyState);
      saveBeauty();
      beautyTab = "perfumes";
      renderBeauty();
      openBeautyPerfumeModal(beautyState.perfumes.find((p) => p.id === perfume.id));
      return showToast("Foi para a coleção. Complete família e notas.");
    }
    if (d.shopSuggest !== undefined || d.shopAddAll !== undefined) {
      const all = beautyShoppingSuggestions();
      const chosen = d.shopAddAll !== undefined ? all : all.filter((sg) => sg.key === d.shopSuggest);
      if (!chosen.length) return;
      chosen.forEach((sg) => beautyState.shopping.push(beautyShoppingItemFrom(sg)));
      saveBeauty();
      renderBeauty();
      return showToast(chosen.length === 1 ? `"${chosen[0].name}" foi para a lista.` : `${chosen.length} itens foram para a lista.`);
    }
    if (d.shopSkip) {
      beautyState.shoppingSkip.push(d.shopSkip);
      saveBeauty();
      return renderBeauty();
    }
    if (d.shopRemove) {
      beautyState.shopping = beautyState.shopping.filter((i) => i.id !== d.shopRemove);
      saveBeauty();
      return renderBeauty();
    }
    if (d.shopClear !== undefined) {
      const pendingLaunch = beautyState.shopping.some((i) => i.done && i.price > 0 && !i.launched);
      if (pendingLaunch && !confirm("Alguns comprados ainda não foram lançados em Finanças. Limpar mesmo assim?")) return;
      beautyState.shopping = beautyState.shopping.filter((i) => !i.done);
      saveBeauty();
      return renderBeauty();
    }
    if (d.shopLaunch !== undefined) return beautyShoppingLaunch();
    if (d.beautyGoto) { beautyTab = d.beautyGoto; return renderBeauty(); }
    if (d.wishRemove) {
      beautyState.wishlist = beautyState.wishlist.filter((x) => x.id !== d.wishRemove);
      saveBeauty();
      return renderBeauty();
    }
  });

  panel.addEventListener("change", (event) => {
    const el = event.target;
    if (el.dataset.shopCheck) return beautyShoppingToggle(el.dataset.shopCheck, el.checked);
    if (el.dataset.trialNote || el.dataset.trialVerdict) {
      const t = beautyState.trials.find((x) => x.id === (el.dataset.trialNote || el.dataset.trialVerdict));
      if (!t) return;
      const value = el.value.trim();
      if (el.dataset.trialVerdict) t.verdict = value.slice(0, 300);
      else if (t.entries[today()]) {
        if (value) t.entries[today()].note = value.slice(0, 200); else delete t.entries[today()].note;
      }
      saveBeauty();
      return showToast(el.dataset.trialVerdict ? "Veredito salvo" : "Anotação da lavagem salva");
    }
    if (el.dataset.beautyHairCare) {
      const iso = today();
      const done = new Set(beautyState.hairLog[iso] || []);
      if (el.checked) done.add(el.dataset.beautyHairCare); else done.delete(el.dataset.beautyHairCare);
      beautyState.hairLog[iso] = [...done];
      saveBeauty();
      return renderBeauty();
    }
    if (el.dataset.beautyStep) {
      const iso = today();
      const done = new Set(beautyDoneIds(iso));
      if (el.checked) done.add(el.dataset.beautyStep); else done.delete(el.dataset.beautyStep);
      beautyState.routineLog[iso] = [...done];
      saveBeauty();
      renderBeauty();
      if (el.checked && ["am", "pm"].some((p) => beautyPeriodComplete(p, iso) && beautyStepsFor(p, new Date()).some((s) => s.id === el.dataset.beautyStep))) {
        showToast("Rotina completa ✨");
      }
      return;
    }
    if (el.dataset.beautyStepName) {
      const step = beautyState.steps.find((s) => s.id === el.dataset.beautyStepName);
      const name = el.value.trim();
      if (step && name) { step.name = name; saveBeauty(); }
      return;
    }
    if (el.dataset.beautyNightReminder !== undefined) {
      beautyState.nightReminder = el.value || "";
      saveBeauty();
      showToast(beautyState.nightReminder ? `Lembrete da noite às ${beautyState.nightReminder}` : "Lembrete da noite desligado");
    }
  });

  panel.addEventListener("submit", (event) => {
    if (event.target.id === "beautyDepilationForm") {
      event.preventDefault();
      const form = event.target;
      beautyState.depilation = {
        lastDate: form.elements.namedItem("lastDate").value,
        intervalDays: Math.max(1, Math.min(365, Number(form.elements.namedItem("intervalDays").value) || 30)),
        method: form.elements.namedItem("method").value,
        notes: form.elements.namedItem("notes").value.trim()
      };
      beautyState = normalizeBeauty(beautyState);
      saveBeauty();
      renderBeauty();
      showToast("Data de depilação salva.");
      return;
    }
    if (event.target.id === "beautyShopForm") {
      event.preventDefault();
      const f = event.target;
      const name = f.elements.namedItem("name").value.trim();
      if (!name) return;
      const item = beautyShoppingItemFrom({
        name,
        brand: f.elements.namedItem("brand").value.trim(),
        category: f.elements.namedItem("category").value,
        price: Math.max(0, Number(f.elements.namedItem("price").value) || 0),
        store: f.elements.namedItem("store").value.trim()
      });
      item.qty = Math.max(1, Math.min(99, Math.round(Number(f.elements.namedItem("qty").value)) || 1));
      const known = beautyPriceInfo(item);
      if (known && !item.price) item.price = known.last.price;
      if (known && !item.store) item.store = known.cheapest.store;
      const category = item.category;
      beautyState.shopping.push(item);
      beautyState = normalizeBeauty(beautyState);
      saveBeauty();
      renderBeauty();
      const form = $("#beautyShopForm");
      if (form) { form.elements.namedItem("category").value = category; form.elements.namedItem("name").focus(); }
      return;
    }
    if (event.target.id !== "beautyWishForm") return;
    event.preventDefault();
    const f = event.target;
    const name = f.elements.namedItem("name").value.trim();
    if (!name) return;
    beautyState.wishlist.push({ id: makeId(), name, brand: f.elements.namedItem("brand").value.trim(), kind: f.elements.namedItem("kind").value, tested: false, rating: 0, notes: "" });
    saveBeauty();
    renderBeauty();
    $("#beautyWishForm input[name='name']")?.focus();
  });

  $("#beautyProductForm")?.addEventListener("submit", submitBeautyProduct);
  $("#beautyProductClose")?.addEventListener("click", closeBeautyProductModal);
  $("#beautyProductCancel")?.addEventListener("click", closeBeautyProductModal);
  $("#beautyProductDelete")?.addEventListener("click", deleteBeautyProduct);
  $("#beautyProductBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeBeautyProductModal(); });
  $("#beautyPerfumeForm")?.addEventListener("submit", submitBeautyPerfume);
  $("#beautyPerfumeClose")?.addEventListener("click", closeBeautyPerfumeModal);
  $("#beautyPerfumeCancel")?.addEventListener("click", closeBeautyPerfumeModal);
  $("#beautyPerfumeDelete")?.addEventListener("click", deleteBeautyPerfume);
  $("#beautyPerfumeBackdrop")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeBeautyPerfumeModal(); });
}

// Lembretes push do módulo (entram na mesma lista das tarefas).
function buildBeautyPushReminders(now) {
  const items = [];
  if (beautyState.nightReminder) {
    const [hh, mm] = beautyState.nightReminder.split(":").map(Number);
    for (let i = 0; i < 7; i++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh, mm);
      const iso = beautyIsoDay(day);
      const steps = beautyStepsFor("pm", day);
      if (!steps.length || day.getTime() <= now.getTime()) continue;
      const done = beautyDoneIds(iso);
      const pending = steps.filter((s) => !done.includes(s.id));
      if (!pending.length) continue; // já fez a rotina desse dia
      items.push({
        taskId: "beauty-pm-" + iso,
        title: "🌙 Rotina da noite",
        body: pending.map((s) => s.name).join(" · "),
        fireAt: day
      });
    }
  }
  beautyState.products.forEach((p) => {
    const exp = beautyProductExpiry(p);
    if (!exp || exp.days < 7) return;
    const at = beautyDateFromIso(exp.expiresAt);
    at.setDate(at.getDate() - 7);
    at.setHours(9, 0, 0, 0);
    items.push({
      taskId: "beauty-exp-" + p.id,
      title: "🧴 Produto perto de vencer",
      body: `${p.name} vence em 7 dias (${formatDateWithYear(exp.expiresAt)})`,
      fireAt: at
    });
  });
  return items;
}

