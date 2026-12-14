import { createHmac, randomBytes } from 'node:crypto';
import { safeEqual } from './security.mjs';

// Shared across Function instances; this is a same-origin session token, not a login.
export function sessions(secret, ttl = 24 * 60 * 60 * 1000) {
  const sign = (value) => createHmac('sha256', secret).update(value).digest('base64url');
  return {
    issue(host, now = Date.now()) {
      const value = Buffer.from(JSON.stringify({ host, expires: now + ttl, nonce: randomBytes(16).toString('hex') })).toString('base64url');
      return `${value}.${sign(value)}`;
    },
    verify(token, host, now = Date.now()) {
      if (typeof token !== 'string' || token.length > 1024) return false;
      const [value, signature, extra] = token.split('.');
      if (extra || !signature || !safeEqual(signature, sign(value))) return false;
      try {
        const data = JSON.parse(Buffer.from(value, 'base64url').toString());
        return data.host === host && data.expires > now && data.expires <= now + ttl;
      } catch { return false; }
    },
  };
}

export function allowedHost(host, cloud, env = process.env) {
  if (typeof host !== 'string') return false;
  if (!cloud) return ['127.0.0.1', 'localhost', '[::1]'].includes(host.split(/:(?=\d+$)/)[0]);
  return [env.VERCEL_URL, env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_BRANCH_URL,
    ...(env.ELAINA_ALLOWED_HOSTS || '').split(',')].filter(Boolean).includes(host);
}

// Per-instance defence, complemented by the deployment's distributed WAF rule.
export function rateLimiter(limit = 20, windowMs = 60000, capacity = 10000) {
  const entries = new Map();
  return (key, now = Date.now()) => {
    for (const [id, item] of entries) if (item.reset <= now) entries.delete(id);
    let item = entries.get(key);
    if (!item) {
      if (entries.size >= capacity) return false;
      item = { count: 0, reset: now + windowMs };
      entries.set(key, item);
    }
    return ++item.count <= limit;
  };
}
