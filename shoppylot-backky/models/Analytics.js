const mongoose = require("mongoose");
const TTL = 60 * 60 * 24 * (Number(process.env.ANALYTICS_RETENTION_DAYS) || 180);
const session = new mongoose.Schema({
  _id: String, visitorId: { type: String, index: true }, userId: String,
  startedAt: { type: Date, default: Date.now, expires: TTL }, lastAt: { type: Date, index: true },
  path: String, source: String, utm: Object,
});
const event = new mongoose.Schema({
  visitorId: String, sessionId: String, type: String, path: String, productId: String, label: String,
  at: { type: Date, default: Date.now, expires: TTL },
});
event.index({ visitorId: 1, at: 1 });
module.exports = { Session: mongoose.model("VisitorSession", session), Event: mongoose.model("VisitorEvent", event) };
