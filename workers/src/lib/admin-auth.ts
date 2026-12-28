import type { MiddlewareHandler } from 'hono';
import type { Env } from '../types';

async function sha256(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}

/**
 * Requires "Authorization: Bearer <ADMIN_TOKEN>". ADMIN_TOKEN is a Worker secret
 * (npx wrangler secret put ADMIN_TOKEN). With no secret set, every request is refused.
 */
export const requireAdmin: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const given = c.req.header('Authorization')?.match(/^Bearer (.+)$/)?.[1];
  const expected = c.env.ADMIN_TOKEN;
  let ok = false;
  if (given && expected) {
    // Compare digests in full, so timing says nothing about the token
    const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    ok = diff === 0;
  }
  if (!ok) {
    return c.json({ error: 'unauthorized' }, 401, {
      'WWW-Authenticate': 'Bearer',
      'Cache-Control': 'no-store',
    });
  }
  return next();
};
