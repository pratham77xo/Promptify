/* Promptify public website script */
const API_BASE = "https://promptify-backend-ruty.onrender.com/api";
const API_URL = `${API_BASE}/prompts`;

const AI_TOOLS = {
  chatgpt: { name: "ChatGPT", url: "https://chatgpt.com/" },
  gemini: { name: "Gemini", url: "https://gemini.google.com/" },
  leonardoai: { name: "Leonardo AI", url: "https://leonardo.ai/" },
  midjourney: { name: "Midjourney", url: "https://www.midjourney.com/" }
};

const promptGrid = document.getElementById("promptGrid");
const trendingGrid = document.getElementById("trendingGrid");
const festivalGrid = document.getElementById("festivalGrid");
const bannerGrid = document.getElementById("bannerGrid");
const searchInput = document.getElementById("searchInput");
const bannerTypeFilter = document.getElementById("bannerTypeFilter");
const bannerModal = document.getElementById("bannerModal");
const bannerNameInput = document.getElementById("bannerNameInput");
const saveNameConsent = document.getElementById("saveNameConsent");
const bannerModalError = document.getElementById("bannerModalError");

let prompts = [];
let festivals = [];
let banners = [];
let selectedBanner = null;

function normalize(value) { return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, ""); }
function getTool(category) { return AI_TOOLS[normalize(category)] || null; }
function getPromptText(item) { return typeof item?.promptText === "string" ? item.promptText : ""; }
function safeImage(value) {
  if (typeof value !== "string") return "";
  const source = value.trim();
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(source)) return source;
  try { const url = new URL(source, window.location.href); return ["http:", "https:"].includes(url.protocol) ? url.href : ""; }
  catch { return ""; }
}

function createCard(item, type = "prompt") {
  const card = document.createElement("article");
  card.className = "prompt-card";
  const media = document.createElement("div");
  media.className = "card-media";
  const img = document.createElement("img");
  img.src = safeImage(item.image);
  img.alt = type === "banner" ? "Banner prompt preview" : type === "festival" ? "Festival prompt preview" : "AI prompt preview";
  img.loading = "lazy";
  img.decoding = "async";
  media.appendChild(img);

  const tool = getTool(item.category);
  if (tool) {
    const link = document.createElement("a");
    link.className = "tool-label";
    link.href = tool.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = `${tool.name} ↗`;
    media.appendChild(link);
  }

  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy-btn";
  button.dataset.id = String(item._id || "");
  if (type === "banner") {
    button.textContent = "Personalize & Copy";
    button.dataset.action = "banner";
  } else {
    button.textContent = "Copy Prompt";
    button.dataset.action = "copy";
  }
  card.append(media, button);
  return card;
}

function showList(container, items, type, emptyMessage, searchTerm = "") {
  if (!container) return;
  container.replaceChildren();
  const term = searchTerm.trim().toLowerCase();
  const filtered = items.filter(item => !term || [item.title, item.category, item.bannerType, item.promptText]
    .some(value => String(value ?? "").toLowerCase().includes(term)));
  if (!filtered.length) {
    const message = document.createElement("p");
    message.className = "message";
    message.textContent = emptyMessage;
    container.appendChild(message);
    return;
  }
  const fragment = document.createDocumentFragment();
  filtered.forEach(item => fragment.appendChild(createCard(item, type)));
  container.appendChild(fragment);
}

function render() {
  const term = searchInput?.value || "";
  if (promptGrid) showList(promptGrid, prompts, "prompt", "No prompts found.", term);
  if (trendingGrid) {
    const trending = prompts.filter(item => item.isTrending === true).slice()
      .sort((a, b) => Number(a.trendingOrder ?? 999999) - Number(b.trendingOrder ?? 999999));
    showList(trendingGrid, trending, "prompt", "No trending prompts yet.", term);
  }
  if (festivalGrid) showList(festivalGrid, festivals, "festival", "No festival prompts have been added yet.", term);
  if (bannerGrid) {
    const selectedType = bannerTypeFilter?.value || "";
    const categoryItems = selectedType ? banners.filter(item => item.bannerType === selectedType) : banners;
    showList(bannerGrid, categoryItems, "banner", "No banner prompts in this category yet.", term);
  }
}

async function fetchArray(url) {
  const response = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" });
  if (!response.ok) throw new Error(`Server error (${response.status})`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error("Unexpected API response");
  return data;
}

async function loadContent(showLoading = false) {
  try {
    const tasks = [];
    if (promptGrid || trendingGrid) tasks.push(fetchArray(API_URL).then(data => { prompts = data; }));
    if (festivalGrid) tasks.push(fetchArray(`${API_BASE}/content?type=festival`).then(data => { festivals = data; }));
    if (bannerGrid) tasks.push(fetchArray(`${API_BASE}/content?type=banner`).then(data => { banners = data; }));
    await Promise.all(tasks);
    render();
  } catch (error) {
    console.error("Promptify load error:", error);
    const active = promptGrid || trendingGrid || festivalGrid || bannerGrid;
    if (active && (showLoading || !active.childElementCount)) {
      active.innerHTML = '<p class="message">Unable to load content. Please refresh the page.</p>';
    }
  }
}

function fallbackCopy(text) {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.left = "-9999px";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { ok = false; }
  area.remove();
  return ok;
}
async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch { return fallbackCopy(text); }
  }
  return fallbackCopy(text);
}

function openBannerModal(banner) {
  selectedBanner = banner;
  bannerNameInput.value = "";
  saveNameConsent.checked = false;
  bannerModalError.textContent = "";
  bannerModal.hidden = false;
  bannerNameInput.focus();
}
function closeBannerModal() {
  bannerModal.hidden = true;
  selectedBanner = null;
}

async function personalizeBanner() {
  if (!selectedBanner) return;
  const name = bannerNameInput.value.trim();
  if (!name) { bannerModalError.textContent = "Please enter your name."; bannerNameInput.focus(); return; }
  if (name.length > 80) { bannerModalError.textContent = "Name must be 80 characters or fewer."; return; }

  const personalized = getPromptText(selectedBanner).replace(/\{\{\s*name\s*\}\}/gi, name);
  const copied = await copyText(personalized);
  if (!copied) { bannerModalError.textContent = "Copy failed. Please try again."; return; }

  if (saveNameConsent.checked) {
    try {
      await fetch(`${API_BASE}/saved-names`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, consent: true })
      });
    } catch (error) { console.warn("Optional name save failed:", error); }
  }

  closeBannerModal();
  const message = document.getElementById("copyToast");
  if (message) {
    message.textContent = saveNameConsent.checked ? "Personalized prompt copied!" : "Personalized prompt copied!";
    message.hidden = false;
    window.setTimeout(() => { message.hidden = true; }, 2200);
  }
}

document.addEventListener("click", async event => {
  const button = event.target.closest(".copy-btn");
  if (!button) return;
  const id = button.dataset.id;
  if (button.dataset.action === "banner") {
    const item = banners.find(entry => String(entry._id) === id);
    if (item) openBannerModal(item);
    return;
  }
  const item = [...prompts, ...festivals].find(entry => String(entry._id) === id);
  const text = getPromptText(item);
  if (!text) return;
  const ok = await copyText(text);
  button.textContent = ok ? "Copied!" : "Copy failed";
  window.setTimeout(() => { if (button.isConnected) button.textContent = "Copy Prompt"; }, 1600);
});

if (searchInput) searchInput.addEventListener("input", render);
if (bannerTypeFilter) bannerTypeFilter.addEventListener("change", render);
if (bannerModal) {
  document.getElementById("bannerModalClose")?.addEventListener("click", closeBannerModal);
  document.getElementById("bannerModalCancel")?.addEventListener("click", closeBannerModal);
  document.getElementById("bannerModalCopy")?.addEventListener("click", personalizeBanner);
  bannerModal.addEventListener("click", event => { if (event.target === bannerModal) closeBannerModal(); });
}

if (promptGrid || trendingGrid || festivalGrid || bannerGrid) {
  loadContent(true);
  window.setInterval(() => { if (!document.hidden) loadContent(false); }, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) loadContent(false); });
}
