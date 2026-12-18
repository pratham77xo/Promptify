
let previewImage = document.getElementById("previewImage");

const API_URL = "https://promptify-backend-ruty.onrender.com/api/prompts";

let selectedImageData = "";
let imageRequestId = 0;
let isSaving = false;

const MAX_IMAGE_CHARS = 1000000;

/* LOGIN SYSTEM */
async function checkLogin() {
  const input = document.getElementById("adminCode");
  const error = document.getElementById("error-message");

  if (!input || !error) return;

  const code = input.value;
  error.textContent = "";

  try {
    const response = await fetch("https://promptify-backend-ruty.onrender.com/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code })
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result.token) {
      throw new Error(result.message || "Login failed");
    }

    localStorage.setItem("adminToken", result.token);
    localStorage.setItem("adminLoggedIn", "true");

    window.location.href = "admin-dashboard.html";

  } catch (error) {
    error.textContent = error.message || "Could not connect to the admin server";
  }
}

/* PROTECT DASHBOARD */
if (window.location.pathname.includes("admin-dashboard.html")) {
  const loggedIn = localStorage.getItem("adminLoggedIn");
  const token = localStorage.getItem("adminToken");

  if (loggedIn !== "true" || !token) {
    window.location.href = "admin-login.html";
  }
}

/* LOGOUT */
function logout() {
  localStorage.removeItem("adminLoggedIn");
  localStorage.removeItem("adminToken");
  window.location.href = "admin-login.html";
}

/* SUCCESS / ERROR MESSAGE */
let messageTimer;

function showMessage(text, type) {
  const box = document.getElementById("statusMessage");

  if (!box) return;

  box.textContent = text;
  box.className = type;
  box.style.display = "block";

  clearTimeout(messageTimer);

  if (type === "success") {
    messageTimer = setTimeout(() => {
      box.style.display = "none";
    }, 5000);
  }
}

/* ESCAPE HTML */
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* COMPRESS IMAGE */
function compressImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(url);

      const maxSide = 1200;
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const width = Math.round(img.width * scale);
      const height = Math.round(img.height * scale);

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext("2d");

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      let quality = 0.82;
      let result = canvas.toDataURL("image/jpeg", quality);

      while (result.length > MAX_IMAGE_CHARS && quality > 0.4) {
        quality -= 0.1;
        result = canvas.toDataURL("image/jpeg", quality);
      }

      if (result.length > MAX_IMAGE_CHARS) {
        reject(new Error("This image is too large. Please choose a smaller one."));
        return;
      }

      resolve(result);
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read this image. Try a JPG or PNG file."));
    };

    img.src = url;
  });
}

/* IMAGE PREVIEW */
const imageInput = document.getElementById("imageInput");

if (imageInput) {
  imageInput.addEventListener("change", async function () {
    const file = this.files[0];

    selectedImageData = "";
    const myRequest = ++imageRequestId;

    if (!file) {
      if (previewImage) previewImage.style.display = "none";
      return;
    }

    if (!file.type.startsWith("image/")) {
      showMessage("Please choose an image file (JPG, PNG, WEBP).", "error");
      this.value = "";
      if (previewImage) previewImage.style.display = "none";
      return;
    }

    try {
      const compressed = await compressImage(file);

      if (myRequest !== imageRequestId) return;

      selectedImageData = compressed;

      if (previewImage) {
        previewImage.src = compressed;
        previewImage.style.display = "block";
      }

    } catch (error) {
      if (myRequest !== imageRequestId) return;

      this.value = "";

      if (previewImage) previewImage.style.display = "none";

      showMessage(error.message, "error");
    }
  });
}

/* SAVE NORMAL PROMPT */
async function savePrompt() {
  if (isSaving) return;

  const title = document.getElementById("promptTitle")?.value.trim();
  const promptText = document.getElementById("promptText")?.value.trim();
  const category = document.getElementById("promptCategory")?.value;
  const image = selectedImageData;

  if (!title || !promptText) {
    showMessage("Please enter a title and the prompt text.", "error");
    return;
  }

  if (!image) {
    showMessage("Please choose an image first.", "error");
    return;
  }

  const promptData = {
    title,
    promptText,
    category,
    image,
    contentType: "prompt"
  };

  setSaving(true);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);

  try {
    console.log("PROMPT UPLOAD STARTED");
    console.log("Sending prompt:", title);
    console.log("Image size:", image.length);
    console.log("API URL:", API_URL);

    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${localStorage.getItem("adminToken") || ""}`
      },
      body: JSON.stringify(promptData),
      signal: controller.signal
    });

    const result = await res.json().catch(() => ({}));

    console.log("SERVER RESPONSE STATUS:", res.status);
    console.log("SERVER RESPONSE DATA:", result);

    if (!res.ok) {
      throw new Error(result.message || "Server error (" + res.status + ")");
    }

    if (!result.data || !result.data._id) {
      throw new Error("Server responded without a saved prompt ID. Check Render logs.");
    }

    console.log("PROMPT SAVED ID:", result.data._id);

    const refreshedPrompts = await loadPrompts();

    if (!Array.isArray(refreshedPrompts)) {
      showMessage("Prompt saved, but the dashboard could not refresh. Refresh the page.", "error");
      return;
    }

    const found = refreshedPrompts.some(
      prompt => String(prompt._id) === String(result.data._id)
    );

    clearForm();

    if (found) {
      showMessage("Prompt saved and added to dashboard successfully!", "success");
      console.log("UPLOAD VERIFIED: Prompt is visible in dashboard.");
    } else {
      showMessage("Prompt saved on server, but missing from dashboard list. Check Render logs.", "error");
      console.error("UPLOAD WARNING: Saved ID not found in GET response:", result.data._id);
      console.log("REFRESHED PROMPTS:", refreshedPrompts);
    }

  } catch (error) {
    console.error("PROMPT UPLOAD ERROR:", error);

    if (error.name === "AbortError") {
      showMessage("The server is taking too long. Check the list before saving again.", "error");
    } else if (error instanceof TypeError) {
      showMessage("Cannot reach the server. Check your internet and try again.", "error");
    } else {
      showMessage("Upload failed: " + error.message, "error");
    }

  } finally {
    clearTimeout(timer);
    setSaving(false);
  }
}

function setSaving(saving) {
  isSaving = saving;

  const button = document.getElementById("saveBtn");

  if (button) {
    button.disabled = saving;
    button.textContent = saving ? "SAVING..." : "SAVE PROMPT";
  }
}

/* LOAD NORMAL PROMPTS */
async function loadPrompts() {
  const container = document.getElementById("promptContainer");

  if (!container) return null;

  try {
    const res = await fetch(`${API_URL}?_=${Date.now()}`, {
      method: "GET",
      cache: "no-store"
    });

    if (!res.ok) {
      throw new Error("Server error (" + res.status + ")");
    }

    const data = await res.json();

    if (!Array.isArray(data)) {
      throw new Error("Unexpected response from server");
    }

    console.log("PROMPTS LOADED:", data.length);

    data.sort((a, b) => {
      const getTime = (prompt) => {
        if (prompt.createdAt) {
          return new Date(prompt.createdAt).getTime();
        }

        if (prompt._id && /^[a-f\d]{24}$/i.test(prompt._id)) {
          return parseInt(prompt._id.substring(0, 8), 16) * 1000;
        }

        return 0;
      };

      return getTime(b) - getTime(a);
    });

    container.innerHTML = "";

    if (data.length === 0) {
      container.innerHTML = "<p>No prompts added yet.</p>";
    }

    data.forEach(prompt => {
      try {
        createPromptCard(prompt);
      } catch (error) {
        console.error("Prompt display error:", prompt.title, error);
      }
    });

    try {
      setTrendingState(data);
    } catch (error) {
      console.error("Trending section error:", error);
    }

    return data;

  } catch (error) {
    console.error("LOAD PROMPTS ERROR:", error);
    container.innerHTML = "Failed to load prompts. Please refresh.";
    return null;
  }
}

/* CREATE NORMAL PROMPT CARD */
function createPromptCard(data) {
  const container = document.getElementById("promptContainer");

  if (!container) return;

  const card = document.createElement("div");
  card.classList.add("prompt-card");

  const image = document.createElement("img");
  image.src = data.image || "";
  image.alt = data.title || "";
  image.loading = "lazy";

  const content = document.createElement("div");
  content.className = "prompt-card-content";

  const heading = document.createElement("h3");
  heading.textContent = data.title || "";

  const paragraph = document.createElement("p");
  paragraph.textContent = data.promptText || "";

  const category = document.createElement("span");
  category.textContent = data.category || "";

  const deleteBtn = document.createElement("button");
  deleteBtn.className = "delete-btn";
  deleteBtn.textContent = "DELETE";

  deleteBtn.addEventListener("click", async () => {
    if (!confirm("Delete this prompt permanently?")) return;

    deleteBtn.disabled = true;

    try {
      const res = await fetch(`${API_URL}/${data._id}`, {
        method: "DELETE",
        headers: {
          "Authorization": `Bearer ${localStorage.getItem("adminToken") || ""}`
        }
      });

      const result = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(result.message || "Server error (" + res.status + ")");
      }

      showMessage("Prompt deleted", "success");
      await loadPrompts();

    } catch (error) {
      console.log("DELETE ERROR:", error);
      deleteBtn.disabled = false;
      showMessage("Delete failed: " + error.message, "error");
    }
  });

  content.append(heading, paragraph, category, deleteBtn);
  card.append(image, content);
  container.appendChild(card);
}

/* CLEAR NORMAL PROMPT FORM */
function clearForm() {
  const title = document.getElementById("promptTitle");
  const prompt = document.getElementById("promptText");
  const category = document.getElementById("promptCategory");
  const input = document.getElementById("imageInput");

  if (title) title.value = "";
  if (prompt) prompt.value = "";
  if (category) category.selectedIndex = 0;
  if (input) input.value = "";

  selectedImageData = "";
  imageRequestId++;

  if (previewImage) {
    previewImage.removeAttribute("src");
    previewImage.style.display = "none";
  }
}

/* INIT DASHBOARD */
if (window.location.pathname.includes("admin-dashboard.html")) {
  loadPrompts();
}

/* FESTIVALS + BANNERS MANAGERS */
const CONTENT_API = API_URL.replace(/\/prompts$/, "/admin/content");

const ADMIN_HEADERS = () => ({
  "Authorization": `Bearer ${localStorage.getItem("adminToken") || ""}`
});

const sectionState = {
  festival: { image: "", editingId: "" },
  banner: { image: "", editingId: "" }
};

/* SECTION MESSAGES */
function setSectionMessage(text, type = "success") {
  showMessage(text, type);
}

/* HANDLE FESTIVAL/BANNER IMAGE */
async function handleSectionImage(type, file) {
  const preview = document.getElementById(`${type}Preview`);

  sectionState[type].image = "";

  if (!file) {
    if (preview) preview.style.display = "none";
    return;
  }

  if (!file.type.startsWith("image/")) {
    setSectionMessage("Please choose a valid image file.", "error");
    return;
  }

  try {
    const compressed = await compressImage(file);

    sectionState[type].image = compressed;

    if (preview) {
      preview.src = compressed;
      preview.style.display = "block";
    }

  } catch (error) {
    setSectionMessage(error.message, "error");
  }
}

/* FESTIVAL/BANNER IMAGE INPUTS */
["festival", "banner"].forEach(type => {
  const input = document.getElementById(`${type}ImageInput`);

  if (input) {
    input.addEventListener("change", () => {
      handleSectionImage(type, input.files[0]);
    });
  }
});

/* RESET FESTIVAL/BANNER FORM */
function resetSectionForm(type) {
  const prefix = type;

  document.getElementById(`${prefix}Title`).value = "";
  document.getElementById(`${prefix}Prompt`).value = "";
  document.getElementById(`${prefix}Category`).selectedIndex = 0;
  document.getElementById(`${prefix}Order`).value = "0";

  if (type === "festival") {
    document.getElementById("festivalName").value = "";
  } else {
    document.getElementById("bannerType").selectedIndex = 0;
  }

  document.getElementById(`${prefix}ImageInput`).value = "";

  document.getElementById(`${prefix}Preview`).removeAttribute("src");
  document.getElementById(`${prefix}Preview`).style.display = "none";

  sectionState[type] = { image: "", editingId: "" };

  document.getElementById(`${prefix}SaveBtn`).textContent =
    type === "festival" ? "SAVE FESTIVAL PROMPT" : "SAVE BANNER PROMPT";
}

/* SAVE FESTIVAL/BANNER ITEM */
async function saveSectionItem(type) {
  const prefix = type;

  const title = document.getElementById(`${prefix}Title`).value.trim();
  const promptText = document.getElementById(`${prefix}Prompt`).value.trim();
  const category = document.getElementById(`${prefix}Category`).value;
  const image = sectionState[type].image;
  const displayOrder = Number(document.getElementById(`${prefix}Order`).value || 0);

  const data = {
    title,
    promptText,
    category,
    image,
    contentType: type,
    displayOrder
  };

  if (type === "festival") {
    data.festivalName = document.getElementById("festivalName").value.trim();
  }

  if (type === "banner") {
    data.bannerType = document.getElementById("bannerType").value;
  }

  if (!title || !promptText) {
    return setSectionMessage("Enter a title and prompt text.", "error");
  }

  if (!image && !sectionState[type].editingId) {
    return setSectionMessage("Choose an image first.", "error");
  }

  if (!image && sectionState[type].editingId) {
    data.image = sectionState[type].existingImage;
  }

  const button = document.getElementById(`${prefix}SaveBtn`);

  button.disabled = true;

  const editingId = sectionState[type].editingId;

  try {
    const response = await fetch(editingId ? `${API_URL}/${editingId}` : API_URL, {
      method: editingId ? "PUT" : "POST",
      headers: {
        "Content-Type": "application/json",
        ...ADMIN_HEADERS()
      },
      body: JSON.stringify(data)
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(result.message || `Server error (${response.status})`);
    }

    resetSectionForm(type);
    await loadSectionItems(type);

    setSectionMessage(
      editingId ? "Updated successfully" : "Added successfully",
      "success"
    );

  } catch (error) {
    console.error(`${type.toUpperCase()} SAVE ERROR:`, error);
    setSectionMessage(error.message, "error");

  } finally {
    button.disabled = false;
  }
}

/* LOAD FESTIVAL/BANNER ITEMS - AUTH FIX */
async function loadSectionItems(type) {
  const list = document.getElementById(`${type}ManagerList`);

  if (!list) return;

  try {
    const response = await fetch(
      `${CONTENT_API}?type=${type}&_=${Date.now()}`,
      {
        method: "GET",
        cache: "no-store",
        headers: ADMIN_HEADERS()
      }
    );

    const items = await response.json().catch(() => []);

    if (!response.ok) {
      throw new Error(
        items.message || `Server error (${response.status})`
      );
    }

    if (!Array.isArray(items)) {
      throw new Error("Unexpected response from server");
    }

    console.log(`${type.toUpperCase()} ITEMS LOADED:`, items.length);

    list.innerHTML = "";

    if (!items.length) {
      list.innerHTML = '<p class="manager-empty">No items added yet.</p>';
      return;
    }

    items.forEach(item => {
      const card = document.createElement("div");
      card.className = "manager-item";

      const image = document.createElement("img");
      image.src = item.image;
      image.alt = "";

      const details = document.createElement("div");
      details.className = "manager-item-details";

      const heading = document.createElement("strong");
      heading.textContent = item.title;

      const meta = document.createElement("small");

      meta.textContent = type === "festival"
        ? `${item.festivalName} · Order ${item.displayOrder || 0}`
        : `${item.bannerType} · Order ${item.displayOrder || 0}`;

      details.append(heading, meta);

      const actions = document.createElement("div");
      actions.className = "manager-item-actions";

      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "EDIT";
      edit.addEventListener("click", () => editSectionItem(type, item));

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "DELETE";
      remove.className = "manager-delete";
      remove.addEventListener("click", () => deleteSectionItem(type, item._id));

      actions.append(edit, remove);
      card.append(image, details, actions);

      list.appendChild(card);
    });

  } catch (error) {
    console.error("SECTION LOAD ERROR:", error);
    list.innerHTML = '<p class="manager-empty">Unable to load items.</p>';
  }
}

/* EDIT FESTIVAL/BANNER ITEM */
function editSectionItem(type, item) {
  const prefix = type;

  document.getElementById(`${prefix}Title`).value = item.title || "";
  document.getElementById(`${prefix}Prompt`).value = item.promptText || "";
  document.getElementById(`${prefix}Category`).value = item.category || "ChatGPT";
  document.getElementById(`${prefix}Order`).value = item.displayOrder || 0;

  if (type === "festival") {
    document.getElementById("festivalName").value = item.festivalName || "";
  } else {
    document.getElementById("bannerType").value = item.bannerType || "Political";
  }

  sectionState[type] = {
    image: "",
    existingImage: item.image,
    editingId: item._id
  };

  const preview = document.getElementById(`${prefix}Preview`);

  preview.src = item.image;
  preview.style.display = "block";

  document.getElementById(`${prefix}SaveBtn`).textContent = "UPDATE";

  document.getElementById(`${prefix}Title`).scrollIntoView({
    behavior: "smooth",
    block: "center"
  });
}

/* DELETE FESTIVAL/BANNER ITEM */
async function deleteSectionItem(type, id) {
  if (!confirm("Delete this item permanently?")) return;

  try {
    const response = await fetch(`${API_URL}/${id}`, {
      method: "DELETE",
      headers: ADMIN_HEADERS()
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(result.message || "Delete failed");
    }

    await loadSectionItems(type);
    setSectionMessage("Deleted successfully.", "success");

  } catch (error) {
    console.error(`${type.toUpperCase()} DELETE ERROR:`, error);
    setSectionMessage(error.message, "error");
  }
}

/* SAVED VISITOR NAMES */
async function loadSavedNames() {
  const list = document.getElementById("savedNamesList");

  if (!list) return;

  try {
    const response = await fetch(
      API_URL.replace(/\/prompts$/, "/admin/saved-names"),
      { headers: ADMIN_HEADERS() }
    );

    if (!response.ok) {
      throw new Error("Could not load saved names");
    }

    const names = await response.json();

    list.innerHTML = "";

    if (!names.length) {
      list.innerHTML = '<p class="manager-empty">No visitors have opted to save their names.</p>';
      return;
    }

    names.forEach(entry => {
      const row = document.createElement("div");
      row.className = "saved-name-row";

      const name = document.createElement("span");
      name.textContent = entry.name;

      const date = document.createElement("small");
      date.textContent = entry.createdAt
        ? new Date(entry.createdAt).toLocaleDateString()
        : "";

      const del = document.createElement("button");
      del.textContent = "DELETE";
      del.className = "manager-delete";

      del.addEventListener("click", async () => {
        if (!confirm("Delete this saved name?")) return;

        const r = await fetch(
          `${API_URL.replace(/\/prompts$/, "/admin/saved-names")}/${entry._id}`,
          {
            method: "DELETE",
            headers: ADMIN_HEADERS()
          }
        );

        if (r.ok) {
          loadSavedNames();
        } else {
          setSectionMessage("Could not delete saved name.", "error");
        }
      });

      row.append(name, date, del);
      list.appendChild(row);
    });

  } catch (error) {
    console.error("SAVED NAMES ERROR:", error);
    list.innerHTML = '<p class="manager-empty">Could not load saved names. Check your admin code.</p>';
  }
}

/* INITIALIZE FESTIVAL/BANNER/VISITOR MANAGERS */
if (document.getElementById("festivalManagerList")) {
  loadSectionItems("festival");
}

if (document.getElementById("bannerManagerList")) {
  loadSectionItems("banner");
}

if (document.getElementById("savedNamesList")) {
  loadSavedNames();
}

/* TRENDING MANAGER */
const TRENDING_URL = API_URL.replace(/\/prompts$/, "/trending");

let allPrompts = [];
let trendingIds = [];
let trendingDirty = false;
let trendingSortable = null;
let isSavingTrending = false;

function setTrendingState(data) {
  allPrompts = data;

  const existing = new Set(data.map(p => p._id));

  if (trendingDirty) {
    trendingIds = trendingIds.filter(id => existing.has(id));
  } else {
    trendingIds = data
      .filter(p => p.isTrending)
      .sort((a, b) => (a.trendingOrder ?? 0) - (b.trendingOrder ?? 0))
      .map(p => p._id);
  }

  renderTrending();
}

function renumberTrending() {
  document.querySelectorAll("#trendingList .trend-num").forEach((el, i) => {
    el.textContent = i + 1;
  });
}

function renderTrending() {
  const list = document.getElementById("trendingList");
  const picker = document.getElementById("trendingPicker");
  const empty = document.getElementById("trendingEmpty");

  if (!list || !picker) return;

  const byId = new Map(allPrompts.map(p => [p._id, p]));

  list.innerHTML = trendingIds.map((id, i) => {
    const p = byId.get(id);

    if (!p) return "";

    return `
      <div class="trend-item" data-id="${escapeHtml(id)}">
        <span class="trend-num">${i + 1}</span>
        <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.title)}" draggable="false">
        <button type="button" class="trend-remove" data-remove="${escapeHtml(id)}" aria-label="Remove from trending">&times;</button>
      </div>`;
  }).join("");

  if (empty) {
    empty.style.display = trendingIds.length ? "none" : "block";
  }

  const selected = new Set(trendingIds);

  picker.innerHTML = allPrompts.map(p => `
    <button type="button" class="pick-item${selected.has(p._id) ? " selected" : ""}" data-id="${escapeHtml(p._id)}" aria-pressed="${selected.has(p._id)}">
      <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.title)}">
    </button>
  `).join("");

  if (!trendingSortable && window.Sortable) {
    trendingSortable = Sortable.create(list, {
      animation: 150,
      filter: ".trend-remove",
      preventOnFilter: false,
      delay: 150,
      delayOnTouchOnly: true,
      touchStartThreshold: 5,
      ghostClass: "trend-ghost",
      chosenClass: "trend-chosen",
      dragClass: "trend-drag",

      onEnd: () => {
        trendingIds = [...list.children].map(el => el.dataset.id);
        trendingDirty = true;
        renumberTrending();
      }
    });
  }
}

function toggleTrending(id) {
  const i = trendingIds.indexOf(id);

  if (i === -1) {
    if (trendingIds.length >= 50) {
      showMessage("Trending can hold up to 50 images.", "error");
      return;
    }

    trendingIds.push(id);
  } else {
    trendingIds.splice(i, 1);
  }

  trendingDirty = true;
  renderTrending();
}

const trendingListEl = document.getElementById("trendingList");
const trendingPickerEl = document.getElementById("trendingPicker");

if (trendingListEl) {
  trendingListEl.addEventListener("click", e => {
    const btn = e.target.closest("[data-remove]");

    if (btn) {
      toggleTrending(btn.dataset.remove);
    }
  });
}

if (trendingPickerEl) {
  trendingPickerEl.addEventListener("click", e => {
    const btn = e.target.closest(".pick-item");

    if (btn) {
      toggleTrending(btn.dataset.id);
    }
  });
}

/* SAVE TRENDING */
async function saveTrending() {
  if (isSavingTrending) return;

  const button = document.getElementById("saveTrendingBtn");

  if (!button) return;

  isSavingTrending = true;
  button.disabled = true;
  button.textContent = "SAVING...";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);

  try {
    const res = await fetch(TRENDING_URL, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${localStorage.getItem("adminToken") || ""}`
      },
      body: JSON.stringify({ ids: trendingIds }),
      signal: controller.signal
    });

    const result = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(result.message || "Server error (" + res.status + ")");
    }

    trendingDirty = false;

    await loadPrompts();

    showMessage("Trending order saved", "success");

  } catch (error) {
    console.log(error);

    showMessage(
      error.name === "AbortError"
        ? "The server is taking too long. Try again in a moment."
        : "Could not save trending: " + error.message,
      "error"
    );

  } finally {
    clearTimeout(timer);
    isSavingTrending = false;
    button.disabled = false;
    button.textContent = "SAVE ORDER";
  }
}
