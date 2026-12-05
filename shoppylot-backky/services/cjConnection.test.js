const assert = require("node:assert/strict");
const { test } = require("node:test");
const axios = require("axios");
const { testConnection } = require("./cj");

test("CJ connection test authenticates with the configured server key", async () => {
  const originalPost = axios.post;
  const originalApiKey = process.env.CJ_API_KEY;
  process.env.CJ_API_KEY = "test-api-key";
  axios.post = async (url, body) => {
    assert.match(url, /\/authentication\/getAccessToken$/);
    assert.deepEqual(body, { apiKey: "test-api-key" });
    return {
      data: {
        code: 200,
        data: {
          accessToken: "test-access-token",
          accessTokenExpiryDate: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        },
      },
    };
  };

  try {
    assert.equal(await testConnection(), true);
  } finally {
    axios.post = originalPost;
    if (originalApiKey === undefined) delete process.env.CJ_API_KEY;
    else process.env.CJ_API_KEY = originalApiKey;
  }
});
