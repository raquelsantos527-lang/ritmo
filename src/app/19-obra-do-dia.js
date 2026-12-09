// Obra do dia e relógio do dia (design Cadência).
//
// Uma pintura em domínio público do The Met por dia, escolhida de uma lista
// fixa (sem busca na hora: a API de busca do museu muda e limita acessos).
// Só a imagem vem da internet; sem rede, o relógio mostra a contagem no centro.
const ARTWORKS = [
  [436083, "Paisagem de rio com cegonhas", "Charles-François Daubigny", "1864", "DP-19020-001.jpg"],
  [922227, "Buquê de flores num copo", "Ambrosius Bosschaert, o Velho", "c. 1620", "DP-41727-001.jpg"],
  [437096, "Cena de jardim", "Jean-François Millet", "1854", "DP-22841-001.jpg"],
  [437462, "Um jardim espanhol", "Martín Rico y Ortega", "1871", "DP267027.jpg"],
  [437301, "O jardim público em Pontoise", "Camille Pissarro", "1874", "DT1868.jpg"],
  [438010, "Nini no jardim", "Auguste Renoir", "1876", "DT1874.jpg"],
  [436177, "O jardim de George Sand em Nohant", "Eugène Delacroix", "c. 1842–43", "DP-14092-001.jpg"],
  [671456, "Crisântemos no jardim em Petit-Gennevilliers", "Gustave Caillebotte", "1893", "DP341200.jpg"],
  [438031, "Flores de verão", "Henri Fantin-Latour", "1880", "DT4204.jpg"],
  [436175, "Cesta de flores", "Eugène Delacroix", "1848–49", "DP-14347-001.jpg"],
  [816523, "Frutas e flores", "Orsola Maddalena Caccia", "c. 1630", "DP-19715-001.jpg"],
  [436634, "Um vaso de flores", "Margareta Haverman", "1716", "DP-15788-001.jpg"],
  [437381, "Vaso etrusco com flores", "Odilon Redon", "1900–1910", "DT323419.jpg"],
  [437920, "Um vaso com flores", "Jacob Vosmaer", "1613", "DP145940.jpg"],
  [827660, "Um buquê de flores", "Clara Peeters", "c. 1612", "DP-19451-001.jpg"],
  [435814, "Uma cesta de flores", "Jan Brueghel, o Jovem", "década de 1620", "DT2134.jpg"],
  [437382, "Vaso de flores (fundo rosa)", "Odilon Redon", "c. 1906", "DT2159.jpg"],
  [437148, "Flores num vaso azul", "Adolphe Monticelli", "1879–1883", "DT2791.jpg"],
  [438849, "Paisagem", "Carl Rottmann", "c. 1835–45", "DP136056.jpg"],
  [436594, "Paisagem fantástica", "Francesco Guardi", "c. 1765", "DT4562.jpg"],
  [437429, "Natureza-morta com pêssegos", "Auguste Renoir", "1881", "DT1140.jpg"],
  [436294, "Natureza-morta com amores-perfeitos", "Henri Fantin-Latour", "1874", "DT1576.jpg"],
  [436345, "Natureza-morta com morangos", "Pintor italiano", "", "DP-23426-001.jpg"],
  [437914, "Mar calmo", "Simon de Vlieger", "depois de 1640", "DP147592.jpg"],
  [436005, "O mar calmo", "Gustave Courbet", "1869", "DT1973.jpg"],
  [436081, "Paisagem à beira do rio", "Charles-François Daubigny", "1863", "DP-19584-001.jpg"],
  [436832, "Ampla paisagem de rio", "Philips Koninck", "c. 1648–49", "DP146493.jpg"],
  [437519, "Uma paisagem de rio", "Théodore Rousseau", "c. 1845–50", "DP274261.jpg"],
  [438380, "Barcos de pesca num rio", "Salomon van Ruysdael", "início da década de 1660", "DP120419.jpg"],
  [437838, "Mulher no jardim do senhor Forest", "Henri de Toulouse-Lautrec", "1889–91", "DP124056.jpg"]
].map(([id, title, artist, date, file]) => ({
  id, title, artist, date,
  image: "https://images.metmuseum.org/CRDImages/ep/web-large/" + file,
  url: "https://www.metmuseum.org/art/collection/search/" + id
}));

// Mesmo dia, mesma obra, em qualquer aparelho: o índice vem da data.
function artworkOfDay(iso = today()) {
  const [y, m, d] = iso.split("-").map(Number);
  const dayNumber = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  return ARTWORKS[((dayNumber % ARTWORKS.length) + ARTWORKS.length) % ARTWORKS.length];
}

const DIAL_DOTS = 48;
function dialPeriodAt(hour, blocks) {
  const minutes = hour * 60;
  const block = blocks.find((b) => !b.untimed && minutes >= routineMinutes(b.start) && minutes < routineMinutes(b.end));
  if (block) return block.id;
  // Fim de semana (blocos sem horário): manhã, tarde e noite fixas.
  if (blocks.some((b) => b.untimed)) {
    if (hour >= 6 && hour < 12) return "manha";
    if (hour >= 12 && hour < 18) return "tarde";
    if (hour >= 18 && hour < 23) return "noite";
  }
  return "";
}

let dialArtFailed = "";
function renderDayDial(done, total) {
  const host = document.getElementById("dayDial");
  if (!host) return;
  const now = new Date();
  const nowHour = now.getHours() + now.getMinutes() / 60;
  let blocks = [];
  try { blocks = routineBlocksFor(today()); } catch (e) { blocks = []; }
  const art = artworkOfDay();
  const showArt = dialArtFailed !== art.image;
  let dots = "";
  for (let i = 0; i < DIAL_DOTS; i++) {
    const hour = i / 2;
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / DIAL_DOTS;
    const x = 50 + 46 * Math.cos(angle);
    const y = 50 + 46 * Math.sin(angle);
    const period = dialPeriodAt(hour, blocks);
    const cls = period ? `dial-dot p-${period}${hour > nowHour ? " later" : ""}${i % 2 ? " small" : ""}` : "dial-dot rest";
    dots += `<span class="${cls}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%"></span>`;
  }
  const a = -Math.PI / 2 + (2 * Math.PI * nowHour) / 24;
  dots += `<span class="dial-now" style="left:${(50 + 46 * Math.cos(a)).toFixed(2)}%;top:${(50 + 46 * Math.sin(a)).toFixed(2)}%"></span>`;
  const center = showArt
    ? `<button type="button" class="dial-art" id="dialArtBtn" aria-label="Ver a obra do dia: ${escapeHtml(art.title)}, de ${escapeHtml(art.artist)}"><img src="${art.image}" alt="" loading="lazy" decoding="async"></button>`
    : `<span class="dial-count"><b>${done}/${total}</b><small>feitas</small></span>`;
  const key = `${art.id}|${showArt}|${done}|${total}|${dots.length}|${Math.floor(nowHour * 2)}`;
  if (host.dataset.key === key) return;
  host.dataset.key = key;
  host.setAttribute("aria-label", `Relógio do dia: ${done} de ${total} feitas`);
  host.innerHTML = dots + center;
  const img = host.querySelector(".dial-art img");
  if (img) img.addEventListener("error", () => { dialArtFailed = art.image; host.dataset.key = ""; renderDayDial(done, total); }, { once: true });
  host.querySelector("#dialArtBtn")?.addEventListener("click", openArtworkModal);
  const caption = document.getElementById("artworkCaption");
  if (caption) {
    caption.hidden = !showArt;
    caption.innerHTML = `no centro: ${escapeHtml(art.title)}, ${escapeHtml(art.artist)} ›`;
  }
}

function openArtworkModal() {
  const art = artworkOfDay();
  let modal = document.getElementById("artworkModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "artworkModal";
    modal.className = "artwork-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Obra do dia");
    document.body.appendChild(modal);
    modal.addEventListener("click", (event) => {
      if (event.target === modal || event.target.closest("[data-art-close]")) closeArtworkModal();
    });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !modal.classList.contains("hidden")) closeArtworkModal(); });
  }
  modal.innerHTML = `<div class="artwork-sheet">
    <div class="artwork-top"><button type="button" class="artwork-back" data-art-close>← voltar</button><span>obra do dia · ${escapeHtml(formatFullDate(today()))}</span></div>
    <figure class="artwork-frame"><img src="${art.image}" alt="${escapeHtml(art.title)}, de ${escapeHtml(art.artist)}"><span class="artwork-dots" aria-hidden="true"><i></i><i></i><i></i></span></figure>
    <h2>${escapeHtml(art.title)}</h2>
    <p class="artwork-artist">${escapeHtml(art.artist)}${art.date ? " · " + escapeHtml(art.date) : ""}</p>
    <p class="artwork-meta">The Metropolitan Museum of Art · domínio público</p>
    <a class="artwork-link" href="${art.url}" target="_blank" rel="noopener noreferrer">Ver no museu ↗</a>
  </div>`;
  modal.classList.remove("hidden");
  modal.querySelector("[data-art-close]")?.focus();
}
function closeArtworkModal() {
  document.getElementById("artworkModal")?.classList.add("hidden");
}

// Relógio de pontos decorativo da tela de entrada.
function renderAuthDial() {
  const host = document.querySelector(".auth-dial");
  if (!host || host.childElementCount) return;
  let html = "";
  for (let i = 0; i < DIAL_DOTS; i++) {
    const hour = i / 2;
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / DIAL_DOTS;
    const period = hour >= 6 && hour < 12 ? "manha" : hour >= 12 && hour < 18 ? "tarde" : hour >= 18 && hour < 23 ? "noite" : "";
    const cls = period ? `dial-dot p-${period}${i % 2 ? " small" : ""}` : "dial-dot rest";
    html += `<span class="${cls}" style="left:${(50 + 46 * Math.cos(angle)).toFixed(2)}%;top:${(50 + 46 * Math.sin(angle)).toFixed(2)}%"></span>`;
  }
  const art = artworkOfDay();
  html += `<span class="dial-art auth-art"><img src="${art.image}" alt="" decoding="async"></span>`;
  host.innerHTML = html;
  host.querySelector("img")?.addEventListener("error", () => host.querySelector(".auth-art")?.remove(), { once: true });
}
renderAuthDial();
