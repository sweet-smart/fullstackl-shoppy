const assert = require("node:assert/strict");
const { test } = require("node:test");
const { cleanProductDescription } = require("./productDescription");

test("description cleanup keeps formatting, measurements, and decoded entities", () => {
  const description = cleanProductDescription(
    "<h2>Features</h2><p>Dog leash &amp; collar<br>Length: 1.5&nbsp;m</p>" +
      "<ul><li>100% nylon</li><li>Size: 10 × 15 cm</li></ul>" +
      "<script>remove this code</script>"
  );

  assert.equal(
    description,
    "Features\nDog leash & collar\nLength: 1.5 m\n• 100% nylon\n• Size: 10 × 15 cm"
  );
});

test("description cleanup decodes escaped markup and removes stray angle brackets", () => {
  assert.equal(
    cleanProductDescription(
      "&lt;p&gt;&lt;strong&gt;Dog leash&lt;/strong&gt;&lt;/p&gt;" +
        "&lt;p&gt;Length: 1.5 m &amp;amp; width: 3 cm&lt;/p&gt;"
    ),
    "Dog leash\nLength: 1.5 m & width: 3 cm"
  );
  assert.equal(cleanProductDescription("<Dog leash>"), "Dog leash");
});

test("description cleanup removes unsafe embedded content and caps output length", () => {
  assert.equal(
    cleanProductDescription("<p>Safe details</p><iframe>hidden text</iframe>"),
    "Safe details"
  );
  assert.equal(cleanProductDescription("x".repeat(12000)).length, 10000);
});
