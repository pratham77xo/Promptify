const mongoose = require("mongoose");

const savedNameSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 }
}, { timestamps: true, strict: true });

module.exports = mongoose.models.SavedName || mongoose.model("SavedName", savedNameSchema);
