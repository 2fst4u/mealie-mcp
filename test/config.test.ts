import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, bool, list, DEFAULT_TOOL_NAME_MAX } from "../src/config.js";

test("bool function parses truthy values correctly", () => {
  assert.equal(bool("1"), true);
  assert.equal(bool("true"), true);
  assert.equal(bool("yes"), true);
  assert.equal(bool("on"), true);
});

test("bool function handles case-insensitivity and whitespace", () => {
  assert.equal(bool(" TRUE "), true);
  assert.equal(bool("YeS"), true);
  assert.equal(bool("\t1\n"), true);
});

test("bool function parses falsy values correctly", () => {
  assert.equal(bool("0"), false);
  assert.equal(bool("false"), false);
  assert.equal(bool("no"), false);
  assert.equal(bool("off"), false);
  assert.equal(bool(""), false);
  assert.equal(bool("random string"), false);
});

test("bool function handles undefined values with fallbacks", () => {
  assert.equal(bool(undefined), false);
  assert.equal(bool(undefined, true), true);
  assert.equal(bool(undefined, false), false);
});

test("throws when MEALIE_BASE_URL is missing", () => {
  assert.throws(() => loadConfig({} as NodeJS.ProcessEnv), /MEALIE_BASE_URL is required/);
});

test("strips trailing slashes from base url", () => {
  const cfg = loadConfig({ MEALIE_BASE_URL: "https://mealie.example.com///" } as NodeJS.ProcessEnv);
  assert.equal(cfg.baseUrl, "https://mealie.example.com");
});

test("rejects a malformed base url", () => {
  assert.throws(
    () => loadConfig({ MEALIE_BASE_URL: "not a url" } as NodeJS.ProcessEnv),
    /MEALIE_BASE_URL is not a valid URL/,
  );
});

test("parses token, with MEALIE_TOKEN fallback", () => {
  const a = loadConfig({ MEALIE_BASE_URL: "https://x", MEALIE_API_TOKEN: "abc" } as NodeJS.ProcessEnv);
  assert.equal(a.token, "abc");
  const b = loadConfig({ MEALIE_BASE_URL: "https://x", MEALIE_TOKEN: "fallback" } as NodeJS.ProcessEnv);
  assert.equal(b.token, "fallback");
});

test("parses boolean and list options", () => {
  const cfg = loadConfig({
    MEALIE_BASE_URL: "https://x",
    MEALIE_READ_ONLY: "true",
    MEALIE_USE_BUNDLED_SPEC: "1",
    MEALIE_TOOLS: "recipe_crud, households , ",
    MEALIE_EXCLUDE_TOOLS: "admin",
  } as NodeJS.ProcessEnv);
  assert.equal(cfg.readOnly, true);
  assert.equal(cfg.useBundledSpec, true);
  assert.deepEqual(cfg.include, ["recipe_crud", "households"]);
  assert.deepEqual(cfg.exclude, ["admin"]);
});

test("parses and clamps the tool-name cap", () => {
  const def = loadConfig({ MEALIE_BASE_URL: "https://x" } as NodeJS.ProcessEnv);
  assert.equal(def.toolNameMax, 50);
  const low = loadConfig({ MEALIE_BASE_URL: "https://x", MEALIE_TOOL_NAME_MAX: "5" } as NodeJS.ProcessEnv);
  assert.equal(low.toolNameMax, 16); // clamped up
  const high = loadConfig({ MEALIE_BASE_URL: "https://x", MEALIE_TOOL_NAME_MAX: "200" } as NodeJS.ProcessEnv);
  assert.equal(high.toolNameMax, 64); // clamped down
  const ok = loadConfig({ MEALIE_BASE_URL: "https://x", MEALIE_TOOL_NAME_MAX: "30" } as NodeJS.ProcessEnv);
  assert.equal(ok.toolNameMax, 30);
});

test("parses OAuth client-credentials config when the full triplet is present", () => {
  const cfg = loadConfig({
    MEALIE_BASE_URL: "https://x",
    MEALIE_OAUTH_TOKEN_URL: "https://idp.example.com/token",
    MEALIE_OAUTH_CLIENT_ID: "id",
    MEALIE_OAUTH_CLIENT_SECRET: "secret",
    MEALIE_OAUTH_SCOPE: "mealie",
    MEALIE_OAUTH_AUDIENCE: "https://mealie.example.com",
  } as NodeJS.ProcessEnv);
  assert.deepEqual(cfg.oauth, {
    tokenUrl: "https://idp.example.com/token",
    clientId: "id",
    clientSecret: "secret",
    scope: "mealie",
    audience: "https://mealie.example.com",
  });
});

test("ignores partial OAuth config (no token url or secret)", () => {
  const noSecret = loadConfig({
    MEALIE_BASE_URL: "https://x",
    MEALIE_OAUTH_TOKEN_URL: "https://idp.example.com/token",
    MEALIE_OAUTH_CLIENT_ID: "id",
  } as NodeJS.ProcessEnv);
  assert.equal(noSecret.oauth, undefined);
});

test("OAuth and static token can coexist in config (precedence resolved at runtime)", () => {
  const cfg = loadConfig({
    MEALIE_BASE_URL: "https://x",
    MEALIE_API_TOKEN: "static",
    MEALIE_OAUTH_TOKEN_URL: "https://idp.example.com/token",
    MEALIE_OAUTH_CLIENT_ID: "id",
    MEALIE_OAUTH_CLIENT_SECRET: "secret",
  } as NodeJS.ProcessEnv);
  assert.equal(cfg.token, "static");
  assert.ok(cfg.oauth);
});

test("defaults timeout and rejects non-numeric", () => {
  const a = loadConfig({ MEALIE_BASE_URL: "https://x" } as NodeJS.ProcessEnv);
  assert.equal(a.timeoutMs, 60_000);
  const b = loadConfig({ MEALIE_BASE_URL: "https://x", MEALIE_TIMEOUT: "5000" } as NodeJS.ProcessEnv);
  assert.equal(b.timeoutMs, 5000);
  const c = loadConfig({ MEALIE_BASE_URL: "https://x", MEALIE_TIMEOUT: "abc" } as NodeJS.ProcessEnv);
  assert.equal(c.timeoutMs, 60_000);
});

test("parses debug flag and defaults it off", () => {
  const off = loadConfig({ MEALIE_BASE_URL: "https://x" } as NodeJS.ProcessEnv);
  assert.equal(off.debug, false);
  const on = loadConfig({ MEALIE_BASE_URL: "https://x", MEALIE_DEBUG: "true" } as NodeJS.ProcessEnv);
  assert.equal(on.debug, true);
});

test("parses and clamps retries", () => {
  const def = loadConfig({ MEALIE_BASE_URL: "https://x" } as NodeJS.ProcessEnv);
  assert.equal(def.retries, 2);
  const zero = loadConfig({ MEALIE_BASE_URL: "https://x", MEALIE_RETRIES: "0" } as NodeJS.ProcessEnv);
  assert.equal(zero.retries, 0);
  const high = loadConfig({ MEALIE_BASE_URL: "https://x", MEALIE_RETRIES: "99" } as NodeJS.ProcessEnv);
  assert.equal(high.retries, 5); // clamped down
  const bad = loadConfig({ MEALIE_BASE_URL: "https://x", MEALIE_RETRIES: "abc" } as NodeJS.ProcessEnv);
  assert.equal(bad.retries, 2); // falls back to default
});

test("parses the upload allowlist and defaults to empty", () => {
  const def = loadConfig({ MEALIE_BASE_URL: "https://x" } as NodeJS.ProcessEnv);
  assert.deepEqual(def.allowedUploadDirs, []);

  const set = loadConfig({
    MEALIE_BASE_URL: "https://x",
    MEALIE_ALLOWED_UPLOAD_DIRS: " /srv/uploads , /home/me/pics ,",
  } as NodeJS.ProcessEnv);
  assert.deepEqual(set.allowedUploadDirs, ["/srv/uploads", "/home/me/pics"]);
});

test("config list parser behaves correctly on all edge cases", () => {
  assert.deepEqual(list(undefined), []);
  assert.deepEqual(list(""), []);
  assert.deepEqual(list("foo"), ["foo"]);
  assert.deepEqual(list("foo,bar"), ["foo", "bar"]);
  assert.deepEqual(list(" foo , bar "), ["foo", "bar"]);
  assert.deepEqual(list("foo,,bar,"), ["foo", "bar"]);
});

test("exports DEFAULT_TOOL_NAME_MAX as 50", () => {
  assert.equal(DEFAULT_TOOL_NAME_MAX, 50);
});

test("a malformed base url error does not repeat embedded credentials", () => {
  assert.throws(
    () => loadConfig({ MEALIE_BASE_URL: "http://bob:hunter2@host:99999" } as NodeJS.ProcessEnv),
    (err: Error) => /MEALIE_BASE_URL is not a valid URL\./.test(err.message) && !err.message.includes("hunter2"),
  );
});
