const mongoose = require("mongoose");

/** Flexible site content / settings documents (homepage, support, etc.) */
const siteContentSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
  },
  { timestamps: true, strict: false }
);

module.exports = mongoose.model("SiteContent", siteContentSchema);
