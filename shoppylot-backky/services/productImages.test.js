const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mergeProductImages } = require("./productImages");

test("editing a product keeps its gallery and moves a changed primary image first", () => {
  const existing = [
    "https://images.example/main.jpg",
    "https://images.example/side.jpg",
    "https://images.example/detail.jpg",
  ];

  assert.deepEqual(
    mergeProductImages(existing, ["https://images.example/main.jpg"]),
    existing
  );
  assert.deepEqual(
    mergeProductImages(existing, ["https://images.example/new-main.jpg"]),
    [
      "https://images.example/new-main.jpg",
      "https://images.example/main.jpg",
      "https://images.example/side.jpg",
      "https://images.example/detail.jpg",
    ]
  );
});
