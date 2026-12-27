import { test } from "node:test";
import assert from "node:assert/strict";
import { createTokenProvider, isRefreshable } from "../src/auth.js";
import type { Config } from "../src/config.js";
import { makeConfig } from "./helpers.js";


const oauthConfig = (overrides: Partial<Config> = {}): Config =>
  makeConfig({
    oauth: {
      tokenUrl: "https://idp.example.com/token",
      clientId: "id",
      clientSecret: "secret",
      scope: "mealie",
      audience: "aud",
    },
    ...overrides,
  });

/** Install a fake global fetch that returns the given token responses in order. */
function stubFetch(responses: Array<{ status?: number; headers?: Record<string, string>; body: unknown }>) {
  const calls: Array<{ url: string; body: string; redirect?: string }> = [];
  let i = 0;
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const params = init?.body as URLSearchParams;
    calls.push({ url: String(url), body: params?.toString() ?? "", redirect: init?.redirect });
    const r = responses[Math.min(i, responses.length - 1)];
    i += 1;
    if (r.status === -1) {
      throw new Error("Network error");
    }
    const headersMap = new Map<string, string>(Object.entries(r.headers ?? {}));
    const textBody = typeof r.body === "string" ? r.body : JSON.stringify(r.body);
    return {
      ok: (r.status ?? 200) < 400,
      status: r.status ?? 200,
      statusText: "",
      headers: {
        get: (name: string) => headersMap.get(name.toLowerCase()) ?? null,
      },
      text: async () => textBody,
    } as unknown as Response;
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

test("OAuth provider fetches a bearer token and sends the client-credentials grant", async () => {
  const fetchStub = stubFetch([{ body: { access_token: "abc", token_type: "Bearer", expires_in: 3600 } }]);
  try {
    const provider = createTokenProvider(oauthConfig());
    const header = await provider.authHeader();
    assert.equal(header, "Bearer abc");
    assert.equal(fetchStub.calls.length, 1);
    assert.equal(fetchStub.calls[0].url, "https://idp.example.com/token");
    assert.match(fetchStub.calls[0].body, /grant_type=client_credentials/);
    assert.match(fetchStub.calls[0].body, /client_id=id/);
    assert.match(fetchStub.calls[0].body, /scope=mealie/);
    assert.match(fetchStub.calls[0].body, /audience=aud/);
    assert.equal(fetchStub.calls[0].redirect, "error");
  } finally {
    fetchStub.restore();
  }
});

test("OAuth provider rejects responses exceeding Content-Length limit", async () => {
  const fetchStub = stubFetch([
    {
      status: 200,
      headers: { "content-length": "2097152" },
      body: "{}",
    },
  ]);
  try {
    const provider = createTokenProvider(oauthConfig());
    await assert.rejects(
      () => provider.authHeader(),
      /OAuth token request to https:\/\/idp\.example\.com\/token failed: Response size \(2097152 bytes\) exceeds maximum allowed size of 1048576 bytes/,
    );
  } finally {
    fetchStub.restore();
  }
});

test("OAuth provider rejects response bodies exceeding maximum byte limit", async () => {
  const fetchStub = stubFetch([
    {
      status: 200,
      body: "a".repeat(1024 * 1024 + 1),
    },
  ]);
  try {
    const provider = createTokenProvider(oauthConfig());
    await assert.rejects(
      () => provider.authHeader(),
      /OAuth token request to https:\/\/idp\.example\.com\/token failed: Response size exceeds maximum allowed size of 1048576 bytes/,
    );
  } finally {
    fetchStub.restore();
  }
});

test("OAuth provider surfaces a clear error when token response is missing access_token", async () => {
  const fetchStub = stubFetch([{ status: 200, body: { token_type: "Bearer" } }]);
  try {
    const provider = createTokenProvider(oauthConfig());
    await assert.rejects(() => provider.authHeader(), /OAuth token response from https:\/\/idp\.example\.com\/token did not include an access_token\./);
  } finally {
    fetchStub.restore();
  }
});

test("OAuth provider surfaces a clear error when token response is invalid JSON", async () => {
  const fetchStub = stubFetch([{ status: 200, body: "not valid json" }]);
  try {
    const provider = createTokenProvider(oauthConfig());
    await assert.rejects(() => provider.authHeader(), /OAuth token response from https:\/\/idp\.example\.com\/token was not valid JSON\./);
  } finally {
    fetchStub.restore();
  }
});

test("OAuth provider surfaces a clear error when token response is null JSON", async () => {
  const fetchStub = stubFetch([{ status: 200, body: "null" }]);
  try {
    const provider = createTokenProvider(oauthConfig());
    await assert.rejects(() => provider.authHeader(), /OAuth token response from https:\/\/idp\.example\.com\/token did not include an access_token\./);
  } finally {
    fetchStub.restore();
  }
});

test("OAuth provider caches the token within its lifetime", async () => {
  const fetchStub = stubFetch([{ body: { access_token: "abc", expires_in: 3600 } }]);
  try {
    const provider = createTokenProvider(oauthConfig());
    await provider.authHeader();
    await provider.authHeader();
    assert.equal(fetchStub.calls.length, 1, "second call should be served from cache");
  } finally {
    fetchStub.restore();
  }
});

test("OAuth provider re-fetches on forceRefresh", async () => {
  const fetchStub = stubFetch([
    { body: { access_token: "abc", expires_in: 3600 } },
    { body: { access_token: "def", expires_in: 3600 } },
  ]);
  try {
    const provider = createTokenProvider(oauthConfig());
    assert.equal(await provider.authHeader(), "Bearer abc");
    assert.equal(await provider.authHeader(true), "Bearer def");
    assert.equal(fetchStub.calls.length, 2);
  } finally {
    fetchStub.restore();
  }
});

test("OAuth provider re-fetches once a token has expired", async () => {
  // expires_in below the safety margin => already expired => never cached.
  const fetchStub = stubFetch([
    { body: { access_token: "abc", expires_in: 1 } },
    { body: { access_token: "def", expires_in: 1 } },
  ]);
  try {
    const provider = createTokenProvider(oauthConfig());
    await provider.authHeader();
    await provider.authHeader();
    assert.equal(fetchStub.calls.length, 2, "expired token should trigger a refetch");
  } finally {
    fetchStub.restore();
  }
});

test("concurrent first calls share a single token fetch", async () => {
  const fetchStub = stubFetch([{ body: { access_token: "abc", expires_in: 3600 } }]);
  try {
    const provider = createTokenProvider(oauthConfig());
    const [a, b] = await Promise.all([provider.authHeader(), provider.authHeader()]);
    assert.equal(a, "Bearer abc");
    assert.equal(b, "Bearer abc");
    assert.equal(fetchStub.calls.length, 1, "parallel calls should not stampede the token endpoint");
  } finally {
    fetchStub.restore();
  }
});

test("OAuth provider surfaces a clear error on a non-2xx token response", async () => {
  const fetchStub = stubFetch([{ status: 401, body: "nope" }]);
  try {
    const provider = createTokenProvider(oauthConfig());
    await assert.rejects(() => provider.authHeader(), /HTTP 401/);
  } finally {
    fetchStub.restore();
  }
});

test("OAuth provider surfaces a clear error when fetch rejects (e.g., network error)", async () => {
  const fetchStub = stubFetch([{ status: -1, body: "" }]);
  try {
    const provider = createTokenProvider(oauthConfig());
    await assert.rejects(() => provider.authHeader(), /OAuth token request to https:\/\/idp\.example\.com\/token failed: Network error/);
  } finally {
    fetchStub.restore();
  }
});

test("static provider returns the bearer token and never fetches", async () => {
  const fetchStub = stubFetch([{ body: {} }]);
  try {
    const provider = createTokenProvider(makeConfig({ token: "static" }));
    assert.equal(await provider.authHeader(true), "Bearer static");
    assert.equal(fetchStub.calls.length, 0);
  } finally {
    fetchStub.restore();
  }
});

test("anonymous provider returns undefined", async () => {
  const provider = createTokenProvider(makeConfig());
  assert.equal(await provider.authHeader(), undefined);
});

test("isRefreshable is true only for OAuth", () => {
  assert.equal(isRefreshable(oauthConfig()), true);
  assert.equal(isRefreshable(makeConfig({ token: "static" })), false);
  assert.equal(isRefreshable(makeConfig()), false);
});

test("OAuth provider masks invalid token URL in error messages", async () => {
  const fetchStub = stubFetch([{ status: -1, body: "" }]);
  try {
    const provider = createTokenProvider(oauthConfig({ oauth: { tokenUrl: "not-a-valid-url", clientId: "id", clientSecret: "secret", scope: "mealie", audience: "aud" } }));
    await assert.rejects(() => provider.authHeader(), /OAuth token request to <invalid url> failed:/);
  } finally {
    fetchStub.restore();
  }
});

test("OAuth token URL credentials are not echoed in the error when fetch refuses the URL", async () => {
  // Real fetch: undici's refusal message quotes the URL including userinfo.
  const provider = createTokenProvider(
    makeConfig({
      oauth: { tokenUrl: "https://user:s3cretpw@idp.example.com/token", clientId: "id", clientSecret: "secret" },
    }),
  );
  await assert.rejects(
    () => provider.authHeader(),
    (err: Error) => {
      assert.match(err.message, /includes credentials/);
      assert.doesNotMatch(err.message, /s3cretpw/);
      return true;
    },
  );
});

test("a credential that cannot be a header value is rejected without quoting it", async () => {
  const rejectsSafely = (err: Error) =>
    /not allowed in an HTTP header/.test(err.message) && !err.message.includes("SECRET");

  await assert.rejects(createTokenProvider(makeConfig({ token: "SECRET\nPART" })).authHeader(), rejectsSafely);

  const fetchStub = stubFetch([{ body: { access_token: "SECRET\nPART" } }]);
  try {
    await assert.rejects(createTokenProvider(oauthConfig()).authHeader(), rejectsSafely);
  } finally {
    fetchStub.restore();
  }
});
