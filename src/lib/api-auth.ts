// Bearer-token auth for the machine-facing API (api/bot/*), used by the
// SMS/Truffle agent. This is intentionally separate from the cookie-based
// admin login (src/middleware.ts): the bot gets its own credential (API_TOKEN)
// that can be rotated or revoked without touching the human admin password.

/** Constant-time string comparison (avoids leaking length-independent timing). */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Returns true when the request carries `Authorization: Bearer <API_TOKEN>`
 * matching the server's configured token. Returns false when no token is
 * configured, so the endpoint is closed by default until API_TOKEN is set.
 */
export function isApiTokenValid(req: Request): boolean {
  const expected = process.env.API_TOKEN;
  if (!expected) return false;
  const header = req.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  return safeEqual(match[1].trim(), expected);
}
