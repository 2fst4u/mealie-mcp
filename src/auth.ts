// Resolves the `Authorization` header sent to Mealie. The server supports two
// credential sources: a static long-lived token, or — taking precedence — an
// OAuth2 client-credentials grant whose access token is fetched, cached and
// refreshed against the IdP. Keeping this behind a small interface lets the
// HTTP client stay agnostic about where the bearer value comes from.

import type { Config, OAuthConfig } from "./config.js";
import { redactUrl, safeUrl } from "./utils/url.js";

export interface TokenProvider {
  /**
   * Full `Authorization` header value (e.g. `Bearer <token>`), or undefined when
   * the server is unauthenticated. Pass `forceRefresh` to bypass any cache —
   * used to recover from a 401 caused by an expired/revoked access token.
   */
  authHeader(forceRefresh?: boolean): Promise<string | undefined>;
}

// Refresh a little before the IdP-stated expiry to absorb clock skew / latency.
const EXPIRY_MARGIN_MS = 60_000;
// Fallback lifetime when the token response omits `expires_in`.
const DEFAULT_LIFETIME_S = 3600;

/**
 * Return `value` if it can be sent as an `Authorization` header, else throw.
 *
 * SECURITY: `fetch` quotes an invalid header value verbatim in its error
 * ("Headers.append: "Bearer <token>" is an invalid header value"), so a token
 * pasted with a line break in it would reach the tool result and the logs.
 * Checking here, with the same validation, keeps the value out of the message.
 */
function assertHeaderValue(value: string): string {
  try {
    new Headers({ Authorization: value });
  } catch {
    throw new Error(
      "The Mealie credential contains characters that are not allowed in an HTTP header (such as a line break).",
    );
  }
  return value;
}

const MAX_OAUTH_RESPONSE_SIZE = 1 * 1024 * 1024;

async function readBoundedText(res: Response): Promise<string> {
  const contentLength = res.headers?.get?.("content-length");
  if (contentLength) {
    const size = parseInt(contentLength, 10);
    if (!isNaN(size) && size > MAX_OAUTH_RESPONSE_SIZE) {
      await res.body?.cancel();
      throw new Error(`Response size (${size} bytes) exceeds maximum allowed size of ${MAX_OAUTH_RESPONSE_SIZE} bytes`);
    }
  }

  if (res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let totalBytes = 0;
    let raw = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_OAUTH_RESPONSE_SIZE) {
        await reader.cancel();
        throw new Error(`Response size exceeds maximum allowed size of ${MAX_OAUTH_RESPONSE_SIZE} bytes`);
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
    return raw;
  }

  const raw = await res.text();
  if (raw.length > MAX_OAUTH_RESPONSE_SIZE) {
    throw new Error(`Response size exceeds maximum allowed size of ${MAX_OAUTH_RESPONSE_SIZE} bytes`);
  }
  return raw;
}

interface TokenResponse {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
}

class OAuthTokenProvider implements TokenProvider {
  private cached?: { header: string; expiresAt: number };
  /** In-flight fetch, shared so parallel tool calls don't stampede the token endpoint. */
  private inflight?: Promise<string>;

  constructor(
    private readonly oauth: OAuthConfig,
    private readonly timeoutMs: number,
  ) {}

  async authHeader(forceRefresh = false): Promise<string> {
    if (!forceRefresh && this.cached && Date.now() < this.cached.expiresAt) {
      return this.cached.header;
    }
    if (forceRefresh) this.cached = undefined;
    if (!this.inflight) {
      this.inflight = this.fetchToken().finally(() => {
        this.inflight = undefined;
      });
    }
    return this.inflight;
  }

  private async fetchToken(): Promise<string> {
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: this.oauth.clientId,
      client_secret: this.oauth.clientSecret,
    });
    if (this.oauth.scope) body.append("scope", this.oauth.scope);
    if (this.oauth.audience) body.append("audience", this.oauth.audience);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Response;
    let rawText: string;

    const tokenUrlSafe = safeUrl(this.oauth.tokenUrl);

    try {
      res = await fetch(this.oauth.tokenUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body,
        signal: controller.signal,
        redirect: "error",
      });
      // SECURITY: Ensure body is read within the timeout window
      rawText = await readBoundedText(res);
    } catch (err) {
      const reason = redactUrl(err instanceof Error ? err.message : String(err), this.oauth.tokenUrl);
      throw new Error(`OAuth token request to ${tokenUrlSafe} failed: ${reason}`);
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      // SECURITY: Do not include rawText in the error message to avoid leaking sensitive information.
      throw new Error(
        `OAuth token request to ${tokenUrlSafe} returned HTTP ${res.status} ${res.statusText}`,
      );
    }

    let parsed: TokenResponse;
    try {
      parsed = JSON.parse(rawText) as TokenResponse;
    } catch {
      throw new Error(`OAuth token response from ${tokenUrlSafe} was not valid JSON.`);
    }
    if (!parsed || typeof parsed !== "object" || !parsed.access_token) {
      throw new Error(`OAuth token response from ${tokenUrlSafe} did not include an access_token.`);
    }

    const lifetimeMs = (parsed.expires_in ?? DEFAULT_LIFETIME_S) * 1000;
    const header = assertHeaderValue(`${parsed.token_type?.trim() || "Bearer"} ${parsed.access_token}`);
    this.cached = { header, expiresAt: Date.now() + Math.max(0, lifetimeMs - EXPIRY_MARGIN_MS) };
    return header;
  }
}

class StaticTokenProvider implements TokenProvider {
  private readonly header: string;
  constructor(token: string) {
    this.header = `Bearer ${token}`;
  }
  async authHeader(): Promise<string> {
    return assertHeaderValue(this.header);
  }
}

const ANONYMOUS: TokenProvider = { authHeader: async () => undefined };

/** Build the token provider for the given config. OAuth wins over a static token. */
export function createTokenProvider(config: Config): TokenProvider {
  if (config.oauth) return new OAuthTokenProvider(config.oauth, config.timeoutMs);
  if (config.token) return new StaticTokenProvider(config.token);
  return ANONYMOUS;
}

/** Whether a provider can refresh its credential (so a 401 retry is worth attempting). */
export function isRefreshable(config: Config): boolean {
  return Boolean(config.oauth);
}
