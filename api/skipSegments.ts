import { getImdbRating } from '@/api/getProviders';

export interface SkipSegment {
  type: 'intro' | 'recap' | 'outro';
  startSec: number;
  endSec: number;
  label: string;
}

const SKIP_CACHE = new Map<string, SkipSegment[]>();

async function fetchWithTimeout(url: string, timeoutMs = 5000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAniSkip(malId: number, episode: number): Promise<SkipSegment[]> {
  try {
    const url = `https://api.aniskip.com/v2/skip-times/${malId}/${Math.max(1, episode)}?types=op&types=ed&types=recap&episodeLength=0`;
    const res = await fetchWithTimeout(url, 4500);
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    if (!data?.found || !Array.isArray(data?.results)) return [];

    const segments: SkipSegment[] = [];
    for (const row of data.results) {
      const start = Number(row?.interval?.startTime);
      const end = Number(row?.interval?.endTime);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < 3) continue;
      const skipType = row.skipType;
      if (skipType === 'op') {
        segments.push({ type: 'intro', startSec: start, endSec: end, label: 'Skip Intro' });
      } else if (skipType === 'recap') {
        segments.push({ type: 'recap', startSec: start, endSec: end, label: 'Skip Recap' });
      } else if (skipType === 'ed') {
        segments.push({ type: 'outro', startSec: start, endSec: end, label: 'Skip Outro' });
      }
    }
    return segments.sort((a, b) => a.startSec - b.startSec);
  } catch {
    return [];
  }
}

async function fetchIntroDb(params: {
  imdbId: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
}): Promise<SkipSegment[]> {
  try {
    const qs =
      params.mediaType === 'movie'
        ? `imdb_id=${encodeURIComponent(params.imdbId)}&is_movie=true`
        : `imdb_id=${encodeURIComponent(params.imdbId)}&season=${Math.max(1, params.season || 1)}&episode=${Math.max(1, params.episode || 1)}`;
    const res = await fetchWithTimeout(`https://api.introdb.app/segments?${qs}`, 4500);
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') return [];

    const out: SkipSegment[] = [];
    const mapSeg = (
      raw: any,
      type: SkipSegment['type'],
      label: string
    ) => {
      if (!raw || typeof raw !== 'object') return;
      const start = Number(raw.start_sec);
      const end = Number(raw.end_sec);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < 3) return;
      out.push({ type, startSec: start, endSec: end, label });
    };

    mapSeg(data.recap, 'recap', 'Skip Recap');
    mapSeg(data.intro, 'intro', 'Skip Intro');
    mapSeg(data.outro, 'outro', 'Skip Credits');

    return out.sort((a, b) => a.startSec - b.startSec);
  } catch {
    return [];
  }
}

/**
 * Fetches exact crowd-sourced intro/recap/outro timestamps (AniSkip for Anime via MAL ID,
 * TheIntroDB for TV/Movies/K-Drama via IMDb ID). Never returns synthetic/guessed timestamps.
 */
export async function fetchSkipSegments(params: {
  mediaType: 'movie' | 'tv';
  malId?: number;
  tmdbId?: number;
  imdbId?: string | null;
  season?: number;
  episode?: number;
}): Promise<SkipSegment[]> {
  const ep = Math.max(1, params.episode || 1);
  const season = Math.max(1, params.season || 1);
  const cacheKey = `${params.mediaType}:${params.malId || 0}:${params.tmdbId || 0}:${params.imdbId || ''}:${season}:${ep}`;

  const cached = SKIP_CACHE.get(cacheKey);
  if (cached) return cached;

  let segments: SkipSegment[] = [];

  if (params.malId && params.malId > 0) {
    segments = await fetchAniSkip(params.malId, ep);
  }

  if (segments.length === 0) {
    let imdbId = params.imdbId?.trim() || null;
    if (!imdbId && params.tmdbId && params.tmdbId > 0) {
      const imdbMeta = await getImdbRating(params.tmdbId, params.mediaType).catch(
        () => null
      );
      imdbId = imdbMeta?.imdbId || null;
    }
    if (imdbId && imdbId.startsWith('tt')) {
      segments = await fetchIntroDb({
        imdbId,
        mediaType: params.mediaType,
        season,
        episode: ep,
      });
    }
  }

  SKIP_CACHE.set(cacheKey, segments);
  return segments;
}
