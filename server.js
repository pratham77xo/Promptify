const express = require("express");
const mongoose = require("mongoose");
const crypto = require("crypto");
const cors = require("cors");
require("dotenv").config();

const Prompt = require("./models/Prompt");
const SavedName = require("./models/SavedName");

const app = express();
const ALLOWED_CATEGORIES = ["ChatGPT", "Leonardo AI", "Gemini", "Midjourney"];
const ALLOWED_BANNER_TYPES = ["Political", "Business", "Personal Wishes"];

app.use(cors());
app.use(express.json({ limit: "2mb" }));

mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB Connected 🔥"))
  .catch(error => console.log("DB ERROR:", error));

function createAdminToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + 12 * 60 * 60 * 1000 })).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.ADMIN_CODE).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function isValidAdminToken(token) {
  if (!process.env.ADMIN_CODE || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, signature] = parts;
  const expected = crypto.createHmac("sha256", process.env.ADMIN_CODE).update(payload).digest();
  let received;
  try { received = Buffer.from(signature, "base64url"); } catch { return false; }
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return Number.isFinite(data.exp) && data.exp > Date.now();
  } catch { return false; }
}

function requireAdmin(req, res, next) {
  const authorization = req.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!isValidAdminToken(token)) return res.status(401).json({ message: "Session expired. Please log in again." });
  next();
}

app.post("/api/admin/login", (req, res) => {
  const code = typeof req.body?.code === "string" ? req.body.code : "";
  if (!process.env.ADMIN_CODE || code !== process.env.ADMIN_CODE) {
    return res.status(401).json({ message: "Incorrect admin code" });
  }
  res.json({ token: createAdminToken(), expiresIn: 12 * 60 * 60 });
});

function validateContent(body) {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const promptText = typeof body.promptText === "string" ? body.promptText.trim() : "";
  const category = typeof body.category === "string" ? body.category.trim() : "ChatGPT";
  const image = typeof body.image === "string" ? body.image.trim() : "";
  const contentType = ["prompt", "festival", "banner"].includes(body.contentType) ? body.contentType : "prompt";
  const festivalName = typeof body.festivalName === "string" ? body.festivalName.trim() : "";
  const bannerType = typeof body.bannerType === "string" ? body.bannerType.trim() : "";
  const displayOrder = Number.isFinite(Number(body.displayOrder)) ? Number(body.displayOrder) : 0;

  if (!title) return { error: "Title is required" };
  if (title.length > 150) return { error: "Title is too long (max 150 characters)" };
  if (!promptText) return { error: "Prompt text is required" };
  if (promptText.length > 5000) return { error: "Prompt text is too long (max 5000 characters)" };
  if (!ALLOWED_CATEGORIES.includes(category)) return { error: "Choose a valid AI tool" };
  if (!image) return { error: "Image is required" };
  if (!(/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(image) || /^https?:\/\//i.test(image))) {
    return { error: "Image is not valid" };
  }
  if (image.length > 1500000) return { error: "Image is too large. Choose a smaller image." };
  if (contentType === "festival" && !festivalName) return { error: "Festival identity is required for admin organization" };
  if (contentType === "banner" && !ALLOWED_BANNER_TYPES.includes(bannerType)) return { error: "Choose Political, Business or Personal Wishes" };

  return { data: { title, promptText, category, image, contentType, festivalName: contentType === "festival" ? festivalName : "", bannerType: contentType === "banner" ? bannerType : "", displayOrder } };
}

app.get("/", (req, res) => res.send("SERVER RUNNING 🔥"));

// Existing endpoint: returns ordinary prompts only, including older records without contentType.
app.get("/api/prompts", async (req, res) => {
  try {
    const prompts = await Prompt.find({ $or: [{ contentType: "prompt" }, { contentType: { $exists: false } }] })
      .sort({ _id: -1 }).lean();
    res.json(prompts);
  } catch (error) {
    console.error("GET PROMPTS ERROR:", error);
    res.status(500).json({ message: "Could not load prompts" });
  }
});

// Public festival and banner collections. Festival identity is never sent to the visitor UI.
app.get("/api/content", async (req, res) => {
  const type = String(req.query.type || "");
  if (!["festival", "banner"].includes(type)) return res.status(400).json({ message: "Invalid content type" });
  try {
    const query = Prompt.find({ contentType: type }).sort({ displayOrder: 1, createdAt: -1, _id: -1 });
    if (type === "festival") query.select("title promptText category image contentType displayOrder createdAt");
    const items = await query.lean();
    res.json(items);
  } catch (error) {
    console.error("GET CONTENT ERROR:", error);
    res.status(500).json({ message: "Could not load this section" });
  }
});

// Admin-only content listing includes private organization metadata such as festivalName.
app.get("/api/admin/content", requireAdmin, async (req, res) => {
  const type = String(req.query.type || "");
  if (!["festival", "banner"].includes(type)) return res.status(400).json({ message: "Invalid content type" });
  try {
    const items = await Prompt.find({ contentType: type }).sort({ displayOrder: 1, createdAt: -1, _id: -1 }).lean();
    res.json(items);
  } catch (error) {
    console.error("ADMIN GET CONTENT ERROR:", error);
    res.status(500).json({ message: "Could not load admin content" });
  }
});

// Admin-only create/update/delete operations.
app.post("/api/prompts", requireAdmin, async (req, res) => {
  try {
    const checked = validateContent(req.body || {});
    if (checked.error) return res.status(400).json({ message: checked.error });
    const saved = await new Prompt(checked.data).save();
    res.status(201).json({ message: "Saved successfully", data: saved });
  } catch (error) {
    console.error("SAVE CONTENT ERROR:", error);
    res.status(500).json({ message: "Could not save. Please try again." });
  }
});

app.put("/api/prompts/:id", requireAdmin, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid item id" });
    const checked = validateContent(req.body || {});
    if (checked.error) return res.status(400).json({ message: checked.error });
    const updated = await Prompt.findByIdAndUpdate(req.params.id, { $set: checked.data }, { new: true, runValidators: true });
    if (!updated) return res.status(404).json({ message: "Item not found" });
    res.json({ message: "Updated successfully", data: updated });
  } catch (error) {
    console.error("UPDATE CONTENT ERROR:", error);
    res.status(500).json({ message: "Could not update this item" });
  }
});

app.delete("/api/prompts/:id", requireAdmin, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid item id" });
    const deleted = await Prompt.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: "Item not found" });
    res.json({ message: "Deleted successfully" });
  } catch (error) {
    console.error("DELETE CONTENT ERROR:", error);
    res.status(500).json({ message: "Delete failed" });
  }
});

app.put("/api/trending", requireAdmin, async (req, res) => {
  try {
    const ids = req.body && req.body.ids;
    const valid = Array.isArray(ids) && ids.length <= 50 &&
      ids.every(id => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id)) &&
      new Set(ids).size === ids.length;
    if (!valid) return res.status(400).json({ message: "Invalid trending list" });

    await Prompt.updateMany(
      { $or: [{ contentType: "prompt" }, { contentType: { $exists: false } }], isTrending: true, _id: { $nin: ids } },
      { $set: { isTrending: false, trendingOrder: null } }
    );
    if (ids.length) {
      await Prompt.bulkWrite(ids.map((id, index) => ({
        updateOne: {
          filter: { _id: id, $or: [{ contentType: "prompt" }, { contentType: { $exists: false } }] },
          update: { $set: { isTrending: true, trendingOrder: index } }
        }
      })));
    }
    res.json({ message: "Trending saved", count: ids.length });
  } catch (error) {
    console.error("TRENDING ERROR:", error);
    res.status(500).json({ message: "Could not save trending" });
  }
});

// A name is saved only when the visitor explicitly opts in. No banner category or political interest is stored here.
app.post("/api/saved-names", async (req, res) => {
  try {
    if (req.body?.consent !== true) return res.status(400).json({ message: "Consent is required" });
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length > 80) return res.status(400).json({ message: "Enter a name (maximum 80 characters)" });
    await SavedName.create({ name });
    res.status(201).json({ message: "Name saved" });
  } catch (error) {
    console.error("SAVE NAME ERROR:", error);
    res.status(500).json({ message: "Could not save the name" });
  }
});

app.get("/api/admin/saved-names", requireAdmin, async (req, res) => {
  try {
    const names = await SavedName.find().sort({ createdAt: -1 }).select("name createdAt").lean();
    res.json(names);
  } catch (error) {
    console.error("GET SAVED NAMES ERROR:", error);
    res.status(500).json({ message: "Could not load saved names" });
  }
});

app.delete("/api/admin/saved-names/:id", requireAdmin, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid record id" });
    const removed = await SavedName.findByIdAndDelete(req.params.id);
    if (!removed) return res.status(404).json({ message: "Saved name not found" });
    res.json({ message: "Saved name deleted" });
  } catch (error) {
    console.error("DELETE SAVED NAME ERROR:", error);
    res.status(500).json({ message: "Could not delete saved name" });
  }
});

app.use((err, req, res, next) => {
  if (err.type === "entity.too.large") return res.status(413).json({ message: "Image is too large. Choose a smaller image." });
  if (err.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid request data" });
  console.error("UNHANDLED ERROR:", err);
  res.status(500).json({ message: "Server Error" });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
