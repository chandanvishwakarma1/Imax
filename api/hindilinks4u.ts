import type { ImaxDirectStream, ImaxSubtitleTrack } from '@/api/anilist';
import {
  ANIMESALT_USER_AGENT,
  fetchWithRetry,
  scoreTitleMatch,
} from '@/api/animesalt';

const HINDILINKS4U_BASE = 'https://hindilinks4u.press';

const CACHE_TTL_MS = 90 * 1000;
const hindiLinksCache = new Map<
  string,
  { expiresAt: number; value: { streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] } }
>();
const hindiLinksInFlight = new Map<
  string,
  Promise<{ streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] }>
>();

function cleanPostTitle(raw: string): string {
  return raw
    .replace(/&#\d+;|&amp;|&quot;|&#039;/g, ' ')
    .replace(/\(\d{4}\).*$/i, '')
    .replace(/\b(?:hindi|dubbed|watch|online|full|movie|hd|dual|audio)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSpeedoEmbeds(html: string): string[] {
  const matches = [
    ...html.matchAll(/https?:\/\/speedostream[a-z0-9.-]*\/embed-[a-z0-9]+\.html/gi),
  ].map((m) => m[0]);
  return [...new Set(matches)].slice(0, 3);
}

async function resolveSpeedoEmbed(embedUrl: string): Promise<string | null> {
  const res = await fetchWithRetry(
    embedUrl,
    {
      headers: {
        Accept: 'text/html',
        Referer: `${HINDILINKS4U_BASE}/`,
        'User-Agent': ANIMESALT_USER_AGENT,
      },
    },
    7500,
    1
  );
  if (!res || !res.ok) return null;
  const html = await res.text();
  const m3u8 = html.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i)?.[0];
  if (m3u8) return m3u8;
  const mp4 = html.match(/https?:\/\/[^\s"'<>\\]+\.mp4[^\s"'<>\\]*/i)?.[0];
  return mp4 || null;
}

/**
 * Client-side HindiLinks4U (movies & Hindi-dubbed anime movies) resolver.
 * Must run on the user's device because SpeedoStream locks its .m3u8 token to the caller's IP.
 */
export async function resolveHindiLinks4uStreams(params: {
  mediaType: 'movie' | 'tv';
  title?: string;
  englishTitle?: string;
}): Promise<{ streams: ImaxDirectStream[]; subtitles: ImaxSubtitleTrack[] }> {
  if (params.mediaType !== 'movie') return { streams: [], subtitles: [] };
  const queries = [params.title, params.englishTitle]
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    .map((t) => t.trim());
  const cleanTitle = queries[0] || '';
  if (!cleanTitle) return { streams: [], subtitles: [] };

  const cacheKey = `movie|${cleanTitle.toLowerCase()}`;
  const cached = hindiLinksCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }
  const existing = hindiLinksInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<{
    streams: ImaxDirectStream[];
    subtitles: ImaxSubtitleTrack[];
  }> => {
    try {
      let bestPost: {
        id: number;
        titleText: string;
        link: string;
        contentHtml: string;
      } | null = null;
      let bestScore = 0;

      for (const q of [...new Set(queries)]) {
        const searchRes = await fetchWithRetry(
          `${HINDILINKS4U_BASE}/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&per_page=5`,
          {
            headers: {
              Accept: 'application/json',
              'User-Agent': ANIMESALT_USER_AGENT,
            },
          },
          7500,
          1
        );
        if (!searchRes || !searchRes.ok) continue;
        const posts = (await searchRes.json().catch(() => null)) as
          | {
              id?: number;
              link?: string;
              title?: { rendered?: string };
              content?: { rendered?: string };
            }[]
          | null;
        if (!Array.isArray(posts)) continue;

        for (const post of posts) {
          const rawTitle = post?.title?.rendered || '';
          const link = post?.link || '';
          if (!rawTitle || !link) continue;
          const cleaned = cleanPostTitle(rawTitle);
          const sc = scoreTitleMatch(q, cleaned);
          const hasHindiTag = /\bhindi\b|\bdual\s*audio\b/i.test(rawTitle);
          const rankedScore = sc + (sc >= 70 && hasHindiTag ? 1 : 0);
          if (rankedScore > bestScore) {
            bestScore = rankedScore;
            bestPost = {
              id: Number(post.id || 0),
              titleText: rawTitle,
              link,
              contentHtml: post?.content?.rendered || '',
            };
          }
        }
        if (bestScore >= 85) break;
      }

      if (!bestPost || bestScore < 70) {
        return { streams: [], subtitles: [] };
      }

      let embeds = extractSpeedoEmbeds(bestPost.contentHtml);
      if (embeds.length === 0) {
        const postRes = await fetchWithRetry(
          bestPost.link,
          {
            headers: {
              Accept: 'text/html',
              'User-Agent': ANIMESALT_USER_AGENT,
            },
          },
          7500,
          1
        );
        if (postRes && postRes.ok) {
          embeds = extractSpeedoEmbeds(await postRes.text());
        }
      }
      if (embeds.length === 0) return { streams: [], subtitles: [] };

      const resolvedUrls = (
        await Promise.all(embeds.map((e) => resolveSpeedoEmbed(e)))
      ).filter((u): u is string => Boolean(u));

      if (resolvedUrls.length === 0) return { streams: [], subtitles: [] };

      const streams: ImaxDirectStream[] = resolvedUrls.map((streamUrl, idx) => {
        const embedHost = (() => {
          try {
            return new URL(embeds[0]).origin;
          } catch {
            return 'https://speedostream1.com';
          }
        })();
        return {
          url: streamUrl,
          format: /\.mp4(\?|$)/i.test(streamUrl) ? 'mp4' : 'hls',
          quality: 'HD',
          provider: 'HindiLinks4U',
          server:
            resolvedUrls.length > 1
              ? `HindiLinks4U • Mirror ${idx + 1}`
              : 'HindiLinks4U • Hindi / Multi',
          headers: {
            Referer: `${embedHost}/`,
            Origin: embedHost,
            'User-Agent': ANIMESALT_USER_AGENT,
          },
          verification: {
            matchedBy: 'alias_exact',
            matchedId: String(bestPost.id || bestPost.link),
            upstreamTitle: cleanPostTitle(bestPost.titleText),
            upstreamEpisode: null,
          },
        };
      });

      const result = { streams, subtitles: [] };
      if (hindiLinksCache.size >= 24) {
        const firstKey = hindiLinksCache.keys().next().value;
        if (firstKey) hindiLinksCache.delete(firstKey);
      }
      hindiLinksCache.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        value: result,
      });
      return result;
    } catch {
      return { streams: [], subtitles: [] };
    } finally {
      hindiLinksInFlight.delete(cacheKey);
    }
  })();

  hindiLinksInFlight.set(cacheKey, task);
  return task;
}
