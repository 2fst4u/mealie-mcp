# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue or pull
request. Use GitHub's private reporting form:

**[Report a vulnerability](https://github.com/2fst4u/mealie-mcp/security/advisories/new)**

(also under the repository's **Security** tab, **Report a vulnerability**).
Only the maintainer sees the report. Include what you found, how to reproduce
it, and what an attacker could do with it.

This is a one-person project, so replies come on a best-effort basis. You
should hear back within a week. Once a fix ships, the advisory is published
with credit to you, unless you'd rather stay anonymous.

## Supported versions

Only the latest release on npm is supported. Fixes ship as a new release;
older versions are not patched, so update to the latest.

## Scope

This MCP server: how it handles Mealie credentials, the requests it sends, and
what it passes back to the client. A flaw in Mealie itself belongs with the
[Mealie project](https://github.com/mealie-recipes/mealie).
