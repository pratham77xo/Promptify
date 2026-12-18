const mongoose = require("mongoose");

const promptSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 150 },
  promptText: { type: String, required: true, trim: true, maxlength: 5000 },
  category: { type: String, default: "ChatGPT", trim: true },
  image: { type: String, required: true },
  // Existing documents without this field are treated as ordinary prompts by the API.
  contentType: { type: String, enum: ["prompt", "festival", "banner"], default: "prompt", index: true },
  festivalName: { type: String, default: "", trim: true, maxlength: 80 },
  bannerType: { type: String, enum: ["", "Political", "Business", "Personal Wishes"], default: "" },
  displayOrder: { type: Number, default: 0 },
  isTrending: { type: Boolean, default: false },
  trendingOrder: { type: Number, default: null }
}, { timestamps: true, strict: true });

module.exports = mongoose.models.Prompt || mongoose.model("Prompt", promptSchema);
