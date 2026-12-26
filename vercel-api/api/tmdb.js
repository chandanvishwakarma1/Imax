import {
  extractBearerToken,
  sanitizeTmdbPayload,
  verifyDeveloperJwt,
} from '../lib/security.mjs';

const TMDB_BASE = 'https://api.tmdb.org/3';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const tmdbToken = (process.env.TMDB_API_TOKEN || '').trim();
  if (!tmdbToken) {
    return res.status(500).json({ error: 'TMDB_API_TOKEN not configured on server.' });
  }

  const rawPath = typeof req.query?.path === 'string' ? req.query.path : '';
  if (!rawPath.startsWith('/') || rawPath.startsWith('//') || rawPath.includes('://')) {
    return res.status(400).json({ error: 'Invalid TMDB path parameter.' });
  }

  const claims = verifyDeveloperJwt(extractBearerToken(req));
  const isDeveloper = Boolean(claims);

  const url = new URL(`${TMDB_BASE}${rawPath}`);
  // Server-enforced filter: regular/unauthorized clients can NEVER request include_adult=true
  if (!isDeveloper) {
    url.searchParams.set('include_adult', 'false');
  }

  const upstream = await fetch(url.toString(), {
    headers: {
      accept: 'application/json',
      Authorization: `Bearer ${tmdbToken}`,
    },
  });

  const payload = await upstream.json().catch(() => ({}));
  if (!upstream.ok) {
    return res.status(upstream.status).json(payload);
  }

  return res.status(200).json(isDeveloper ? payload : sanitizeTmdbPayload(payload));
}
