import type { ImaxDirectStream, ImaxSubtitleTrack } from '@/api/anilist';

const ANIMESALT_WEB = 'https://animesalt.pw';
const ANIMESALT_API = 'https://animesalt.streamindia.co.in/api';
const RAVOK_BASE = 'https://ravok.buzz';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 4500
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function slugifyTitle(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeTitleTokens(raw: string): string[] {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function scoreTitleMatch(queryTitle: string, candidateTitle: string): number {
  const qTokens = normalizeTitleTokens(queryTitle);
  const cTokens = normalizeTitleTokens(candidateTitle);
  if (qTokens.length === 0 || cTokens.length === 0) return 0;
  const qJoined = qTokens.join(' ');
  const cJoined = cTokens.join(' ');
  if (qJoined === cJoined) return 100;
  if (cJoined.includes(qJoined) || qJoined.includes(cJoined)) return 88;
  const cSet = new Set(cTokens);
  let hits = 0;
  for (const t of qTokens) {
    if (cSet.has(t)) hits += 1;
  }
  return Math.round((hits / Math.max(qTokens.length, cTokens.length)) * 85);
}

function buildAnimeSaltSlugs(titles: string[]): string[] {
  const slugs = new Set<string>();
  for (const raw of titles) {
    const s = slugifyTitle(raw);
    if (!s) continue;
    slugs.add(s);
    if (s.startsWith('crayon-')) {
      const noCrayon = s.replace(/^crayon-/, '');
      slugs.add(noCrayon);
      slugs.add(noCrayon.replace(/-/g, ''));
    }
    if (s.includes('shin-chan')) {
      slugs.add(s.replace(/shin-chan/g, 'shinchan'));
    }
  }
  return [...slugs].slice(0, 5);
}

async function resolveRavokHash(hash: string): Promise<string | null> {
  if (!hash) return null;
  const body = `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(`${ANIMESALT_WEB}/`)}`;
  const res = await fetchWithTimeout(
    `${RAVOK_BASE}/player/index.php?data=${encodeURIComponent(hash)}&do=getVideo`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: RAVOK_BASE,
        Referer: `${RAVOK_BASE}/video/${hash}`,
        'User-Agent': USER_AGENT,
      },
      body,
    },
    4000
  );
  if (!res.ok) return null;
  const json = (await res.json().catch(() => null)) as {
    videoSource?: string;
    securedLink?: string;
  } | null;
  const url =
    typeof json?.videoSource === 'string' && json.videoSource
      ? json.videoSource
      : typeof json?.securedLink === 'string' && json.securedLink
        ? json.securedLink
        : null;
  return url && /^https?:\/\//i.test(url) ? url : null;
}

/**
 * Client-side AnimeSalt (Hindi / Multi-Audio) resolver.
 * Must run on the user's device because ravok.buzz locks its HLS md5 token to the caller's IP.
 */
export async function resolveAnimeSaltStreams(params: {
  mediaType: 'movie' | 'tv';
  title?: string;
  englishTitle?: string;
  romajiTitle?: string;
  synonyms?: string[];
  season?: number;
  episode?: number;
}): Promise<{ streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] }> {
  const titles = [
    params.title,
    params.englishTitle,
    params.romajiTitle,
    ...(params.synonyms || []),
  ].filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
  const cleanTitle = titles[0]?.trim() || '';
  if (!cleanTitle) return { streams: [], subtitles: [] };

  const season = Math.max(1, Math.floor(params.season || 1));
  const episode = Math.max(1, Math.floor(params.episode || 1));

  try {
    let ravokHash: string | null = null;
    let matchedId = cleanTitle;
    let upstreamTitle = cleanTitle;

    if (params.mediaType === 'tv') {
      const slugs = buildAnimeSaltSlugs(titles);
      const pages = await Promise.all(
        slugs.map(async (s) => {
          const pageUrl = `${ANIMESALT_WEB}/episode/${s}-${season}x${episode}/`;
          const r = await fetchWithTimeout(
            pageUrl,
            { headers: { Accept: 'text/html', 'User-Agent': USER_AGENT } },
            4000
          ).catch(() => null);
          if (!r || !r.ok) return null;
          const html = await r.text();
          const m = html.match(/https:\/\/ravok\.buzz\/video\/([a-f0-9]+)/i);
          return m ? { hash: m[1], pageUrl } : null;
        })
      );
      const hit = pages.find(Boolean);
      if (hit) {
        ravokHash = hit.hash;
        matchedId = hit.pageUrl;
      }
    } else {
      const searchRes = await fetchWithTimeout(
        `${ANIMESALT_API}/search?q=${encodeURIComponent(cleanTitle)}`,
        {
          headers: {
            Accept: 'application/json',
            Origin: 'https://toonplay.in',
            Referer: 'https://toonplay.in/',
            'User-Agent': USER_AGENT,
          },
        },
        4000
      );
      if (searchRes.ok) {
        const searchJson = (await searchRes.json().catch(() => null)) as {
          data?: { id?: string; title?: string; type?: string }[];
        } | null;
        const list = Array.isArray(searchJson?.data) ? searchJson.data : [];
        let best: { id?: string; title?: string; type?: string } | null = null;
        let bestScore = 0;
        for (const item of list) {
          if (item?.type !== 'movie' || !item?.id || !item?.title) continue;
          const sc = scoreTitleMatch(cleanTitle, item.title);
          if (sc > bestScore) {
            bestScore = sc;
            best = item;
          }
        }
        if (best?.id && bestScore >= 70) {
          const infoRes = await fetchWithTimeout(
            `${ANIMESALT_API}/info?id=${encodeURIComponent(best.id)}`,
            {
              headers: {
                Accept: 'application/json',
                Origin: 'https://toonplay.in',
                Referer: 'https://toonplay.in/',
                'User-Agent': USER_AGENT,
              },
            },
            4000
          );
          if (infoRes.ok) {
            const infoJson = (await infoRes.json().catch(() => null)) as {
              anime?: { watchServers?: { url?: string }[] };
            } | null;
            for (const srv of infoJson?.anime?.watchServers || []) {
              const m = String(srv?.url || '').match(
                /https:\/\/ravok\.buzz\/video\/([a-f0-9]+)/i
              );
              if (m) {
                ravokHash = m[1];
                matchedId = String(best.id);
                upstreamTitle = String(best.title || cleanTitle);
                break;
              }
            }
          }
        }
      }
    }

    if (!ravokHash) return { streams: [], subtitles: [] };
    const streamUrl = await resolveRavokHash(ravokHash);
    if (!streamUrl) return { streams: [], subtitles: [] };

    return {
      streams: [
        {
          url: streamUrl,
          format: /\.mp4(\?|$)/i.test(streamUrl) ? 'mp4' : 'hls',
          quality: 'HD',
          provider: 'AnimeSalt',
          server: 'AnimeSalt • Hindi / Multi-Audio',
          headers: {
            Referer: `${RAVOK_BASE}/`,
            Origin: RAVOK_BASE,
            'User-Agent': USER_AGENT,
          },
          verification: {
            matchedBy: 'alias_exact',
            matchedId,
            upstreamTitle,
            upstreamEpisode: params.mediaType === 'tv' ? episode : null,
          },
        },
      ],
      subtitles: [],
    };
  } catch {
    return { streams: [], subtitles: [] };
  }
}
