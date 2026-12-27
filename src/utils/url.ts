export function safeUrl(urlStr: string): string {
  try {
    // ⚡ Bolt: Use try/catch instead of URL.canParse followed by new URL to avoid double-parsing the URL.
    const parsed = new URL(urlStr);
    // SECURITY: `user:pass@host` with the scheme left off parses as scheme `user:`
    // and path `pass@host`. Its origin is opaque, so there is nothing safe to show.
    if (parsed.origin === "null") return "<invalid url>";
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    // fall through to invalid url handling
  }
  // SECURITY: Do not return the raw urlStr here, as it may contain sensitive credentials.
  // This is a deliberate mitigation for the "Sensitive Data Exposure in Request URL Logging Fallback"
  // vulnerability to ensure credentials are never leaked if URL parsing fails.
  return "<invalid url>";
}

/**
 * Replace every occurrence of `urlStr` inside `message` with its `safeUrl` form.
 *
 * SECURITY: `fetch` (undici) quotes the URL it was given verbatim in some error
 * messages — notably "Request cannot be constructed from a URL that includes
 * credentials: <url>" — so a `user:pass@` in MEALIE_BASE_URL or the OAuth token
 * URL would otherwise reach the tool result and the logs through `err.message`.
 */
export function redactUrl(message: string, urlStr: string): string {
  return urlStr ? message.split(urlStr).join(safeUrl(urlStr)) : message;
}
