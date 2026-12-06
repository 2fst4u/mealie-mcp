import { test } from "node:test";
import assert from "node:assert/strict";
import { safeUrl } from "../../src/utils/url.js";

test("safeUrl returns origin and pathname for a valid URL", () => {
  assert.equal(safeUrl("https://example.com/api/v1/test"), "https://example.com/api/v1/test");
});

test("safeUrl strips query parameters and fragments", () => {
  assert.equal(safeUrl("https://example.com/api/v1/test?q=hello&foo=bar"), "https://example.com/api/v1/test");
  assert.equal(safeUrl("https://example.com/api/v1/test#hash123"), "https://example.com/api/v1/test");
  assert.equal(safeUrl("https://example.com/api/v1/test?q=hello#hash123"), "https://example.com/api/v1/test");
});

test("safeUrl removes credentials (username/password)", () => {
  assert.equal(safeUrl("https://user:pass@example.com/api/v1/test"), "https://example.com/api/v1/test");
  assert.equal(safeUrl("https://user@example.com/api/v1/test"), "https://example.com/api/v1/test");
});

test("safeUrl preserves port numbers", () => {
  assert.equal(safeUrl("http://localhost:8080/api/v1/test"), "http://localhost:8080/api/v1/test");
  assert.equal(safeUrl("https://example.com:8443/api/v1/test"), "https://example.com:8443/api/v1/test");
});

test("safeUrl handles root paths", () => {
  assert.equal(safeUrl("http://localhost:3000/"), "http://localhost:3000/");
});

test("safeUrl returns the fallback for invalid URL strings", () => {
  assert.equal(safeUrl("not-a-valid-url"), "<invalid url>");
  assert.equal(safeUrl(""), "<invalid url>");
  // Malformed URL that would throw in `new URL()`
  assert.equal(safeUrl("http://:80"), "<invalid url>");
});

test("redactUrl replaces every occurrence of the URL with its safe form", async () => {
  const { redactUrl } = await import("../../src/utils/url.js");
  const url = "https://user:s3cret@example.com/api/x?q=1";
  assert.equal(
    redactUrl(`a ${url} b ${url}`, url),
    "a https://example.com/api/x b https://example.com/api/x",
  );
  assert.equal(redactUrl("no url here", url), "no url here");
  assert.equal(redactUrl("unchanged", ""), "unchanged");
});
