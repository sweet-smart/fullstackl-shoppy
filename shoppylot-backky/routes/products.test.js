const assert = require("node:assert/strict");
const express = require("express");
const { test } = require("node:test");

const Product = require("../models/Product");
const productsRouter = require("./products");

test("catalog listing and details are public", async (t) => {
  const product = {
    _id: "public-product",
    title: "Test product",
    description: "<p>Supplier description</p>",
    status: "active",
    stock: 2,
  };
  const publicProduct = { ...product, description: "Supplier description" };
  const originalFind = Product.find;
  const originalFindOne = Product.findOne;
  const originalCountDocuments = Product.countDocuments;

  Product.find = () => ({
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    lean: async () => [product],
  });
  Product.findOne = () => ({ lean: async () => product });
  Product.countDocuments = async () => 1;

  const app = express();
  app.use("/api/products", productsRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    Product.find = originalFind;
    Product.findOne = originalFindOne;
    Product.countDocuments = originalCountDocuments;
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}/api/products`;
  const listResponse = await fetch(`${baseUrl}?page=1`);
  assert.equal(listResponse.status, 200);
  assert.deepEqual((await listResponse.json()).items, [publicProduct]);

  const detailResponse = await fetch(`${baseUrl}/public-product`);
  assert.equal(detailResponse.status, 200);
  assert.deepEqual(await detailResponse.json(), publicProduct);
});
