import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// server.json is what the release publishes to the official MCP Registry. The
// registry only accepts it if package.json's `mcpName` matches its `name`, and
// it must describe this npm package. The release sets both version fields, so
// they are not checked here.
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const server = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8"));
const config = readFileSync(new URL("../src/config.ts", import.meta.url), "utf8");

test("server.json name matches package.json mcpName", () => {
  assert.equal(server.name, pkg.mcpName);
});

test("server.json describes this npm package over stdio", () => {
  assert.equal(server.packages.length, 1);
  const [npm] = server.packages;
  assert.equal(npm.registryType, "npm");
  assert.equal(npm.identifier, pkg.name);
  assert.equal(npm.transport.type, "stdio");
});

test("every environment variable in server.json is one the server reads", () => {
  for (const { name } of server.packages[0].environmentVariables) {
    assert.ok(config.includes(`env.${name}`), `${name} is not read in src/config.ts`);
  }
});
