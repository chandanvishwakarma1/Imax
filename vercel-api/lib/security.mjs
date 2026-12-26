import crypto from 'node:crypto';

const NSFW_KEYWORDS_REGEX =
  /\b(hentai|ecchi|erotica|erotic|porn|porno|pornography|xxx|nsfw|softcore|hardcore|uncensored|adult\s*video|nc-17|18\+|stripper|brothel|sexually\s+explicit|fetish|bdsm|nudity)\b/i;

const attemptBuckets = new Map();

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str) {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(`${normalized}${pad}`, 'base64').toString('utf8');
}

export function getTokenVersion() {
  const raw = process.env.DEVELOPER_TOKEN_VERSION || '1';
  const num = Number.parseInt(raw, 10);
  return Number.isFinite(num) && num > 0 ? num : 1;
}

export function checkRateLimit(req, limit = 8, windowMs = 15 * 60 * 1000) {
  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') ||
    req.socket?.remoteAddress ||
    'unknown';
  const now = Date.now();
  const entry = attemptBuckets.get(ip);

  if (!entry || now > entry.resetAt) {
    attemptBuckets.set(ip, { count: 1, resetAt: now + windowMs });
    return { allowed: true };
  }

  entry.count += 1;
  if (entry.count > limit) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function verifyPassphrase(passphrase) {
  const stored = (process.env.DEVELOPER_SECRET_HASH || '').trim();
  if (!stored || typeof passphrase !== 'string' || passphrase.length < 4 || passphrase.length > 256) {
    return false;
  }

  // Format: scrypt$<hexSalt>$<hexDerivedKey>
  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const [, saltHex, hashHex] = parts;
    const expected = Buffer.from(hashHex, 'hex');
    const derived = crypto.scryptSync(passphrase, Buffer.from(saltHex, 'hex'), expected.length);
    return expected.length === derived.length && crypto.timingSafeEqual(expected, derived);
  }

  // Format: sha256$<salt>$<hexDigest>
  if (stored.startsWith('sha256$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const [, salt, hashHex] = parts;
    const expected = Buffer.from(hashHex, 'hex');
    const derived = crypto.createHash('sha256').update(`${salt}:${passphrase}`).digest();
    return expected.length === derived.length && crypto.timingSafeEqual(expected, derived);
  }

  return false;
}

export function signDeveloperJwt(ttlSeconds = 60 * 60 * 24 * 30) {
  const secret = (process.env.JWT_SIGNING_SECRET || '').trim();
  if (secret.length < 16) {
    throw new Error('Server misconfigured: JWT_SIGNING_SECRET missing or too short.');
  }

  const now = Math.floor(Date.now() / 1000);
  const exp = now + ttlSeconds;
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: 'imax-developer',
      role: 'developer',
      scope: 'nsfw',
      iss: 'imax-dev-auth',
      ver: getTokenVersion(),
      iat: now,
      exp,
    })
  );

  const signingInput = `${header}.${payload}`;
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(signingInput).digest()
  );

  return {
    token: `${signingInput}.${sig}`,
    expiresAt: exp * 1000,
  };
}

export function verifyDeveloperJwt(token) {
  try {
    const secret = (process.env.JWT_SIGNING_SECRET || '').trim();
    if (!secret || typeof token !== 'string') return null;

    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [headerB64, payloadB64, sigB64] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', secret).update(`${headerB64}.${payloadB64}`).digest()
    );

    const a = Buffer.from(sigB64);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    const payload = JSON.parse(base64UrlDecode(payloadB64));
    const now = Math.floor(Date.now() / 1000);
    if (
      payload?.iss !== 'imax-dev-auth' ||
      payload?.role !== 'developer' ||
      payload?.scope !== 'nsfw' ||
      payload?.ver !== getTokenVersion() ||
      typeof payload?.exp !== 'number' ||
      payload.exp <= now
    ) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export function extractBearerToken(req) {
  const auth = req.headers.authorization || req.headers.Authorization || '';
  if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim() || null;
}

export function sanitizeTmdbPayload(data) {
  if (!data || typeof data !== 'object') return data;
  if (!Array.isArray(data.results)) return data;
  return {
    ...data,
    results: data.results.filter((item) => {
      if (!item || typeof item !== 'object') return false;
      if (item.adult === true) return false;
      const text = `${item.title || ''} ${item.name || ''} ${item.original_title || ''} ${item.original_name || ''} ${item.overview || ''}`;
      return !NSFW_KEYWORDS_REGEX.test(text);
    }),
  };
}
