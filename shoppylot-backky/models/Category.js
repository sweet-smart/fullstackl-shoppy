const mongoose = require("mongoose");
const categorySchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true, index: true },
  description: { type: String, default: "" },
  imageUrl: { type: String, default: "" },
  productCategory: { type: String, default: "", index: true }, // maps to Product.category filter
  displayOrder: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
}, { timestamps: true });
module.exports = mongoose.model("Category", categorySchema);
