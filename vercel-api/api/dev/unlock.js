import {
  checkRateLimit,
  signDeveloperJwt,
  verifyPassphrase,
} from '../../lib/security.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const limit = checkRateLimit(req);
  if (!limit.allowed) {
    return res.status(429).json({
      error: `Too many attempts. Retry in ${limit.retryAfterSec}s.`,
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }

  const passphrase = body?.passphrase;
  if (!verifyPassphrase(passphrase)) {
    return res.status(401).json({
      authorized: false,
      allowNsfw: false,
      error: 'Invalid developer passphrase.',
    });
  }

  const { token, expiresAt } = signDeveloperJwt();
  return res.status(200).json({
    authorized: true,
    allowNsfw: true,
    role: 'developer',
    token,
    expiresAt,
  });
}
