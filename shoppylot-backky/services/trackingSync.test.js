const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  buildTimeline,
  getTrackingEmailFingerprint,
  timelineProgressPercent,
} = require("./trackingSync");

test("tracking timeline reflects the latest fulfilment stage", () => {
  const timeline = buildTimeline({ status: "shipped" });
  assert.deepEqual(timeline.map((step) => step.state), [
    "done",
    "done",
    "done",
    "active",
    "pending",
    "pending",
  ]);
  assert.equal(timelineProgressPercent({ status: "shipped" }), 60);
});

test("tracking timeline handles pending and delivered orders", () => {
  assert.equal(timelineProgressPercent({ status: "pending" }), 0);
  assert.equal(timelineProgressPercent({ status: "delivered" }), 100);
});

test("tracking email fingerprints change when tracking details change", () => {
  const order = {
    status: "shipped",
    tracking: {
      carrier: "CJ Dropshipping",
      number: "TRACK123",
      url: "https://t.17track.net/en#nums=TRACK123",
      lastEvent: "Departed facility",
      lastEventAt: new Date("2026-12-01T10:00:00.000Z"),
    },
  };
  const fingerprint = getTrackingEmailFingerprint(order);

  assert.equal(getTrackingEmailFingerprint(structuredClone(order)), fingerprint);
  assert.notEqual(
    getTrackingEmailFingerprint({
      ...order,
      tracking: { ...order.tracking, lastEvent: "Arrived at facility" },
    }),
    fingerprint
  );
});
