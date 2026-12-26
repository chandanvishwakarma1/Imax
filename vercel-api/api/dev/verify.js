import { extractBearerToken, verifyDeveloperJwt } from '../../lib/security.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const token = extractBearerToken(req);
  const claims = verifyDeveloperJwt(token);

  if (!claims) {
    return res.status(200).json({
      authorized: false,
      allowNsfw: false,
      role: 'user',
    });
  }

  return res.status(200).json({
    authorized: true,
    allowNsfw: true,
    role: 'developer',
    expiresAt: claims.exp * 1000,
  });
}
