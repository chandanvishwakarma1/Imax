import type { ImaxDirectStream, ImaxSubtitleTrack } from '@/api/anilist';
import {
  ANIMESALT_USER_AGENT,
  buildAnimeSaltSlugs,
  extractRavokHashes,
  fetchWithRetry,
  resolveRavokHash,
  scoreTitleMatch,
} from '@/api/animesalt';

const TOONIBOY_WEB = 'https://tooniboy.xyz';
const RAVOK_BASE = 'https://ravok.buzz';

const CACHE_TTL_MS = 90 * 1000;
const toonStreamCache = new Map<
  string,
  { expiresAt: number; value: { streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] } }
>();
const toonStreamInFlight = new Map<
  string,
  Promise<{ streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] }>
>();

async function fetchPageRavokHashes(
  pageUrl: string
): Promise<{ hashes: string[]; pageUrl: string } | null> {
  const r = await fetchWithRetry(
    pageUrl,
    {
      headers: {
        Accept: 'text/html',
        Referer: 'https://toonstream.us/',
        'User-Agent': ANIMESALT_USER_AGENT,
      },
    },
    7500,
    1
  );
  if (!r || !r.ok) return null;
  const html = await r.text();
  const hashes = extractRavokHashes(html);
  return hashes.length > 0 ? { hashes, pageUrl } : null;
}

/**
 * Client-side ToonStream (via tooniboy.xyz) resolver.
 * Must run on the user's device because ravok.buzz locks its HLS md5 token to the caller's IP.
 */
export async function resolveToonStreamStreams(params: {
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

  const cached = toonStreamCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }
  const existing = toonStreamInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<{
    streams: ImaxDirectStream[];
    subtitles: ImaxSubtitleTrack[];
  }> => {
    try {
      let ravokHashes: string[] = [];
      let matchedId = cleanTitle;
      const upstreamTitle = cleanTitle;

      const slugs = buildAnimeSaltSlugs(titles);

      if (params.mediaType === 'tv') {
        const pages = await Promise.all(
          slugs.map((s) =>
            fetchPageRavokHashes(`${TOONIBOY_WEB}/episode/${s}-${season}x${episode}/`)
          )
        );
        let hit = pages.find(Boolean) ?? null;

        if (!hit) {
          const searchRes = await fetchWithRetry(
            `${TOONIBOY_WEB}/?s=${encodeURIComponent(cleanTitle)}`,
            { headers: { Accept: 'text/html', 'User-Agent': ANIMESALT_USER_AGENT } },
            7500,
            1
          );
          if (searchRes && searchRes.ok) {
            const searchHtml = await searchRes.text();
            const seriesSlugs = [
              ...new Set(
                [
                  ...searchHtml.matchAll(
                    /https?:\/\/tooniboy\.xyz\/series\/([a-z0-9-]+)\/?/gi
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
              hit = await fetchPageRavokHashes(
                `${TOONIBOY_WEB}/episode/${bestSlug}-${season}x${episode}/`
              );
            }
          }
        }

        if (hit) {
          ravokHashes = hit.hashes;
          matchedId = hit.pageUrl;
        }
      } else {
        const pages = await Promise.all(
          slugs.slice(0, 3).map((s) =>
            fetchPageRavokHashes(`${TOONIBOY_WEB}/movies/${s}/`)
          )
        );
        let hit = pages.find(Boolean) ?? null;

        if (!hit) {
          const searchRes = await fetchWithRetry(
            `${TOONIBOY_WEB}/?s=${encodeURIComponent(cleanTitle)}`,
            { headers: { Accept: 'text/html', 'User-Agent': ANIMESALT_USER_AGENT } },
            7500,
            1
          );
          if (searchRes && searchRes.ok) {
            const searchHtml = await searchRes.text();
            const movieUrls = [
              ...new Set(
                [
                  ...searchHtml.matchAll(
                    /https?:\/\/tooniboy\.xyz\/movies?\/([a-z0-9-]+)\/?/gi
                  ),
                ].map((m) => ({ url: m[0], slug: m[1] }))
              ),
            ];
            let bestUrl: string | null = null;
            let bestScore = 0;
            for (const cand of movieUrls) {
              const sc = scoreTitleMatch(cleanTitle, cand.slug.replace(/-/g, ' '));
              if (sc > bestScore) {
                bestScore = sc;
                bestUrl = cand.url;
              }
            }
            if (bestUrl && bestScore >= 65) {
              hit = await fetchPageRavokHashes(bestUrl);
            }
          }
        }

        if (hit) {
          ravokHashes = hit.hashes;
          matchedId = hit.pageUrl;
        }
      }

      if (ravokHashes.length === 0) return { streams: [], subtitles: [] };

      let streamUrl: string | null = null;
      for (const hash of ravokHashes) {
        streamUrl = await resolveRavokHash(hash, TOONIBOY_WEB);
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
            provider: 'ToonStream',
            server: 'ToonStream • Hindi / Multi-Audio',
            headers: {
              Referer: `${RAVOK_BASE}/`,
              Origin: RAVOK_BASE,
              'User-Agent': ANIMESALT_USER_AGENT,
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
      if (toonStreamCache.size >= 24) {
        const firstKey = toonStreamCache.keys().next().value;
        if (firstKey) toonStreamCache.delete(firstKey);
      }
      toonStreamCache.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        value: result,
      });
      return result;
    } catch {
      return { streams: [], subtitles: [] };
    } finally {
      toonStreamInFlight.delete(cacheKey);
    }
  })();

  toonStreamInFlight.set(cacheKey, task);
  return task;
}
