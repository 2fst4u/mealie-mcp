import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const entrypoint = join(__dirname, "..", "src", "index.ts");

function runIndex(envOverrides: Record<string, string>): { stdout: string; stderr: string; status: number | null } {
  // Inherit the ambient environment for PATH and friends, but drop every
  // MEALIE_* var first. Anyone who actually runs this server has MEALIE_API_TOKEN
  // (or MEALIE_TOOLS, or the OAuth trio) exported, and inheriting those makes
  // the child pick up real credentials — the "no credentials set" assertion
  // below fails on a developer machine while passing in clean CI.
  const env: Record<string, string | undefined> = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith("MEALIE_")) delete env[key];
  }

  const result = spawnSync("node", ["--import", "tsx", entrypoint], {
    env: { ...env, ...envOverrides },
    encoding: "utf8",
    input: "", // sends EOF to stdin
  });
  return {
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    status: result.status,
  };
}

test("index.ts executes successfully (happy path) and logs no credentials", () => {
  const { stderr, status } = runIndex({
    MEALIE_BASE_URL: "http://localhost",
  });
  assert.equal(status, 0);
  assert.ok(stderr.includes("[mealie-mcp] Server ready on stdio."));
  assert.ok(stderr.includes("[mealie-mcp] No credentials set — only unauthenticated endpoints will succeed."));
});

test("index.ts logs OAuth authentication", () => {
  const { stderr, status } = runIndex({
    MEALIE_BASE_URL: "http://localhost",
    MEALIE_OAUTH_TOKEN_URL: "http://localhost/token",
    MEALIE_OAUTH_CLIENT_ID: "client",
    MEALIE_OAUTH_CLIENT_SECRET: "secret",
  });
  assert.equal(status, 0);
  assert.ok(stderr.includes("[mealie-mcp] Auth: OAuth2 client credentials"));
});

test("index.ts logs static token authentication", () => {
  const { stderr, status } = runIndex({
    MEALIE_BASE_URL: "http://localhost",
    MEALIE_API_TOKEN: "super-secret-token",
  });
  assert.equal(status, 0);
  assert.ok(stderr.includes("[mealie-mcp] Auth: static MEALIE_API_TOKEN."));
});

test("index.ts handles fatal errors and exits with 1", () => {
  const { stderr, status } = runIndex({
    // MEALIE_BASE_URL is required, omitting it will throw an error in loadConfig
    MEALIE_BASE_URL: "",
  });
  assert.equal(status, 1);
  assert.ok(stderr.includes("[mealie-mcp] Fatal: MEALIE_BASE_URL is required"));
});

test("index.ts logs a warning if no tools match the filters", () => {
  const { stderr, status } = runIndex({
    MEALIE_BASE_URL: "http://localhost",
    MEALIE_TOOLS: "non-existent-tool-12345",
  });
  assert.equal(status, 0);
  assert.ok(stderr.includes("[mealie-mcp] Warning: no tools matched your include/exclude filters. The server will expose nothing."));
});

test("index.ts logs hidden write-only categories when MEALIE_READ_ONLY is set", () => {
  const { stderr, status } = runIndex({
    MEALIE_BASE_URL: "http://localhost",
    MEALIE_READ_ONLY: "true",
  });
  assert.equal(status, 0);
  assert.ok(stderr.includes("MEALIE_READ_ONLY hides"));
  assert.ok(stderr.includes("write-only categories:"));
});

test("index.ts logs hidden categories when MEALIE_TOOLS and MEALIE_EXCLUDE_TOOLS are set", () => {
  const { stderr, status } = runIndex({
    MEALIE_BASE_URL: "http://localhost",
    MEALIE_TOOLS: "recipes",
    MEALIE_EXCLUDE_TOOLS: "households",
  });
  assert.equal(status, 0);
  assert.ok(stderr.includes("MEALIE_TOOLS / MEALIE_EXCLUDE_TOOLS hides"));
  assert.ok(stderr.includes("categories entirely:"));
});

test("index.ts logs note when MEALIE_API_TOKEN is provided alongside OAuth", () => {
  const { stderr, status } = runIndex({
    MEALIE_BASE_URL: "http://localhost",
    MEALIE_OAUTH_TOKEN_URL: "http://localhost/token",
    MEALIE_OAUTH_CLIENT_ID: "client",
    MEALIE_OAUTH_CLIENT_SECRET: "secret",
    MEALIE_API_TOKEN: "static-token",
  });
  assert.equal(status, 0);
  assert.ok(stderr.includes("Note: MEALIE_API_TOKEN is ignored because OAuth is configured."));
});

test("index.ts logs categories with MEALIE_DEBUG enabled", () => {
  const { stderr, status } = runIndex({
    MEALIE_BASE_URL: "http://localhost",
    MEALIE_READ_ONLY: "true",
    MEALIE_DEBUG: "true",
  });
  assert.equal(status, 0);
  assert.ok(stderr.includes("MEALIE_READ_ONLY hides"));
});

test("index.ts keeps credentials in MEALIE_BASE_URL out of the startup log", () => {
  for (const baseUrl of ["http://bob:hunter2@localhost", "bob:hunter2@localhost"]) {
    const { stderr } = runIndex({ MEALIE_BASE_URL: baseUrl, MEALIE_USE_BUNDLED_SPEC: "true" });
    assert.match(stderr, /Server ready on stdio/);
    assert.ok(!stderr.includes("hunter2"), stderr);
  }
  const { stderr } = runIndex({ MEALIE_BASE_URL: "http://localhost/sub", MEALIE_USE_BUNDLED_SPEC: "true" });
  assert.match(stderr, /Mealie: http:\/\/localhost\/sub \|/);
});
