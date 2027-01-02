import type { ImaxDirectStream, ImaxSubtitleTrack } from '@/api/anilist';

const ANIMESALT_WEB = 'https://animesalt.pw';
const ANIMESALT_BACKUP_WEB = 'https://animesalt.at';
const ANIMESALT_API = 'https://animesalt.streamindia.co.in/api';
const RAVOK_BASE = 'https://ravok.buzz';
export const ANIMESALT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
const USER_AGENT = ANIMESALT_USER_AGENT;

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 7500
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchWithRetry(
  url: string,
  options: RequestInit = {},
  timeoutMs = 7500,
  retries = 1
): Promise<Response | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchWithTimeout(url, options, timeoutMs);
      if (res.ok || (res.status < 500 && res.status !== 429)) {
        return res;
      }
    } catch {
      // Retry transient network / timeout errors
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  return null;
}

const ANIMESALT_CACHE_TTL_MS = 90 * 1000;
const animeSaltCache = new Map<
  string,
  { expiresAt: number; value: { streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] } }
>();
const animeSaltInFlight = new Map<
  string,
  Promise<{ streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] }>
>();

export function extractRavokHashes(html: string): string[] {
  const matches = [...html.matchAll(/https:\/\/ravok\.buzz\/video\/([a-f0-9]+)/gi)];
  const unique = new Set<string>();
  for (const m of matches) {
    if (m[1]) unique.add(m[1]);
  }
  return [...unique].slice(0, 3);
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

export function scoreTitleMatch(queryTitle: string, candidateTitle: string): number {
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

export function buildAnimeSaltSlugs(titles: string[]): string[] {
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

export async function resolveRavokHash(
  hash: string,
  refererBase = ANIMESALT_WEB
): Promise<string | null> {
  if (!hash) return null;
  const body = `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(`${refererBase}/`)}`;
  const res = await fetchWithRetry(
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
    7500,
    1
  );
  if (!res || !res.ok) return null;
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

async function fetchTvEpisodeHashes(
  slug: string,
  season: number,
  episode: number
): Promise<{ hashes: string[]; pageUrl: string } | null> {
  for (const base of [ANIMESALT_WEB, ANIMESALT_BACKUP_WEB]) {
    const pageUrl = `${base}/episode/${slug}-${season}x${episode}/`;
    const r = await fetchWithRetry(
      pageUrl,
      { headers: { Accept: 'text/html', 'User-Agent': USER_AGENT } },
      7500,
      1
    );
    if (!r || !r.ok) continue;
    const html = await r.text();
    const hashes = extractRavokHashes(html);
    if (hashes.length > 0) return { hashes, pageUrl };
  }
  return null;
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
  const cacheKey = `${params.mediaType}|${cleanTitle.toLowerCase()}|${season}|${episode}`;

  const cached = animeSaltCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }
  const existing = animeSaltInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<{
    streams: ImaxDirectStream[];
    subtitles: ImaxSubtitleTrack[];
  }> => {
    try {
      let ravokHashes: string[] = [];
      let matchedId = cleanTitle;
      let upstreamTitle = cleanTitle;

      if (params.mediaType === 'tv') {
        const slugs = buildAnimeSaltSlugs(titles);
        const pages = await Promise.all(
          slugs.map((s) => fetchTvEpisodeHashes(s, season, episode))
        );
        let hit = pages.find(Boolean) ?? null;

        if (!hit) {
          let searchHtml = '';
          for (const base of [ANIMESALT_WEB, ANIMESALT_BACKUP_WEB]) {
            const searchRes = await fetchWithRetry(
              `${base}/?s=${encodeURIComponent(cleanTitle)}`,
              { headers: { Accept: 'text/html', 'User-Agent': USER_AGENT } },
              7500,
              1
            );
            if (searchRes && searchRes.ok) {
              searchHtml = await searchRes.text();
              if (searchHtml) break;
            }
          }
          if (searchHtml) {
            const seriesSlugs = [
              ...new Set(
                [
                  ...searchHtml.matchAll(
                    /https:\/\/animesalt\.(?:pw|at)\/series\/([a-z0-9-]+)\//gi
                  ),
                ].map((m) => m[1])
              ),
            ];
            let bestSlug: string | null = null;
            let bestScore = 0;
            for (const cand of seriesSlugs) {
              if (slugs.includes(cand)) continue;
              const sc = scoreTitleMatch(cleanTitle, cand.replace(/-/g, ' '));
              if (sc > bestScore) {
                bestScore = sc;
                bestSlug = cand;
              }
            }
            if (bestSlug && bestScore >= 60) {
              hit = await fetchTvEpisodeHashes(bestSlug, season, episode);
            }
          }
        }

        if (hit) {
          ravokHashes = hit.hashes;
          matchedId = hit.pageUrl;
        }
      } else {
        const searchRes = await fetchWithRetry(
          `${ANIMESALT_API}/search?q=${encodeURIComponent(cleanTitle)}`,
          {
            headers: {
              Accept: 'application/json',
              Origin: 'https://toonplay.in',
              Referer: 'https://toonplay.in/',
              'User-Agent': USER_AGENT,
            },
          },
          7500,
          1
        );
        if (searchRes && searchRes.ok) {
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
            const infoRes = await fetchWithRetry(
              `${ANIMESALT_API}/info?id=${encodeURIComponent(best.id)}`,
              {
                headers: {
                  Accept: 'application/json',
                  Origin: 'https://toonplay.in',
                  Referer: 'https://toonplay.in/',
                  'User-Agent': USER_AGENT,
                },
              },
              7500,
              1
            );
            if (infoRes && infoRes.ok) {
              const infoJson = (await infoRes.json().catch(() => null)) as {
                anime?: { watchServers?: { url?: string }[] };
              } | null;
              for (const srv of infoJson?.anime?.watchServers || []) {
                const hashes = extractRavokHashes(String(srv?.url || ''));
                if (hashes.length > 0) {
                  ravokHashes = hashes;
                  matchedId = String(best.id);
                  upstreamTitle = String(best.title || cleanTitle);
                  break;
                }
              }
            }
          }
        }
      }

      if (ravokHashes.length === 0) return { streams: [], subtitles: [] };

      let streamUrl: string | null = null;
      for (const hash of ravokHashes) {
        streamUrl = await resolveRavokHash(hash);
        if (streamUrl) break;
      }
      if (!streamUrl) return { streams: [], subtitles: [] };

      const result = {
        streams: [
          {
            url: streamUrl,
            format: (/\.mp4(\?|$)/i.test(streamUrl) ? 'mp4' : 'hls') as
              | 'mp4'
              | 'hls',
            quality: 'HD',
            provider: 'AnimeSalt',
            server: 'AnimeSalt • Hindi / Multi-Audio',
            headers: {
              Referer: `${RAVOK_BASE}/`,
              Origin: RAVOK_BASE,
              'User-Agent': USER_AGENT,
            },
            verification: {
              matchedBy: 'alias_exact' as const,
              matchedId,
              upstreamTitle,
              upstreamEpisode: params.mediaType === 'tv' ? episode : null,
            },
          },
        ],
        subtitles: [],
      };
      if (animeSaltCache.size >= 24) {
        const firstKey = animeSaltCache.keys().next().value;
        if (firstKey) animeSaltCache.delete(firstKey);
      }
      animeSaltCache.set(cacheKey, {
        expiresAt: Date.now() + ANIMESALT_CACHE_TTL_MS,
        value: result,
      });
      return result;
    } catch {
      return { streams: [], subtitles: [] };
    } finally {
      animeSaltInFlight.delete(cacheKey);
    }
  })();

  animeSaltInFlight.set(cacheKey, task);
  return task;
}
