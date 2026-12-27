import type { ContentItem } from '@/api/getProviders';
import { resolveMiruroStreamsFallback } from '@/api/miruro';
import { getDevAuthBaseUrl } from '@/utils/developerAuth';
import { normalizeSubtitleTracks } from '@/utils/subtitleTracks';
import {
  filterSafeContent,
  isDeveloperNsfwUnlocked,
  isNsfwFilterEnabled,
} from '@/utils/contentFilter';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

const ANILIST_MEDIA_QUERY = `
query (
  $page: Int,
  $perPage: Int,
  $isAdult: Boolean,
  $genres: [String],
  $tags: [String],
  $formats: [MediaFormat],
  $sort: [MediaSort],
  $endDateLesser: FuzzyDateInt,
  $avgScoreGreater: Int,
  $popularityLesser: Int,
  $genresNot: [String],
  $search: String
) {
  Page(page: $page, perPage: $perPage) {
    media(
      type: ANIME,
      isAdult: $isAdult,
      genre_in: $genres,
      genre_not_in: $genresNot,
      tag_in: $tags,
      format_in: $formats,
      sort: $sort,
      endDate_lesser: $endDateLesser,
      averageScore_greater: $avgScoreGreater,
      popularity_lesser: $popularityLesser,
      search: $search
    ) {
      id
      idMal
      isAdult
      format
      episodes
      genres
      averageScore
      popularity
      description(asHtml: false)
      startDate {
        year
        month
        day
      }
      title {
        english
        romaji
        native
      }
      coverImage {
        extraLarge
        large
      }
      bannerImage
    }
  }
}
`;

export interface AniListQuerySpec {
  isAdult?: boolean;
  genres?: string[];
  tags?: string[];
  formats?: ('TV' | 'MOVIE' | 'OVA' | 'ONA' | 'SPECIAL')[];
  sort?: ('TRENDING_DESC' | 'POPULARITY_DESC' | 'SCORE_DESC' | 'START_DATE_DESC')[];
  endDateLesser?: number;
  avgScoreGreater?: number;
  search?: string;
}

const ANILIST_NSFW_SPECS: Record<string, AniListQuerySpec> = {
  hentai: { isAdult: true, genres: ['Hentai'], sort: ['POPULARITY_DESC'] },
  'uncensored-hentai': { isAdult: true, genres: ['Hentai'], tags: ['Nudity'], sort: ['SCORE_DESC'] },
  ecchi: { isAdult: false, genres: ['Ecchi'], sort: ['POPULARITY_DESC'] },
  'erotic-anime': { isAdult: true, genres: ['Hentai'], sort: ['TRENDING_DESC'] },
  'adult-anime-movies': { isAdult: true, formats: ['MOVIE'], sort: ['POPULARITY_DESC'] },
  'adult-anime-ovas': { isAdult: true, formats: ['OVA'], sort: ['POPULARITY_DESC'] },
  'hentai-anthologies': { isAdult: true, genres: ['Hentai'], tags: ['Anthology'], sort: ['POPULARITY_DESC'] },
  'anime-erotic-romance': { isAdult: true, genres: ['Hentai', 'Romance'], sort: ['POPULARITY_DESC'] },
  'dark-erotic-fantasy': { isAdult: true, genres: ['Fantasy'], tags: ['Demons'], sort: ['POPULARITY_DESC'] },
  'supernatural-erotica': { isAdult: true, genres: ['Supernatural'], sort: ['POPULARITY_DESC'] },
  'adult-scifi-anime': { isAdult: true, genres: ['Sci-Fi'], sort: ['POPULARITY_DESC'] },
  'erotic-horror-anime': { isAdult: true, genres: ['Horror'], sort: ['POPULARITY_DESC'] },
  'adult-comedy-anime': { isAdult: true, genres: ['Comedy'], sort: ['POPULARITY_DESC'] },
  'adult-drama-anime': { isAdult: true, genres: ['Drama'], sort: ['POPULARITY_DESC'] },
  'erotic-thrillers-anime': { isAdult: true, genres: ['Thriller'], sort: ['POPULARITY_DESC'] },

  // Relationship themes
  'yuri-hentai': { isAdult: true, tags: ['Yuri'], sort: ['POPULARITY_DESC'] },
  'yaoi-hentai': { isAdult: true, tags: ['Yaoi'], sort: ['POPULARITY_DESC'] },
  'anime-forbidden-romance': { isAdult: true, genres: ['Romance'], tags: ['Netorare'], sort: ['POPULARITY_DESC'] },
  'anime-secret-affairs': { isAdult: true, tags: ['Office Lady'], sort: ['POPULARITY_DESC'] },
  'anime-taboo-romance': { isAdult: true, tags: ['Incest'], sort: ['POPULARITY_DESC'] },
  'anime-love-triangles': { isAdult: true, tags: ['Harem'], sort: ['POPULARITY_DESC'] },
  'anime-mature-relationships': { isAdult: true, genres: ['Drama', 'Romance'], sort: ['SCORE_DESC'] },
  'anime-seduction-stories': { isAdult: true, tags: ['Succubus'], sort: ['POPULARITY_DESC'] },
  'anime-passionate-romance': { isAdult: true, genres: ['Romance'], sort: ['SCORE_DESC'] },
  'anime-complicated-affairs': { isAdult: true, tags: ['Love Triangle'], sort: ['POPULARITY_DESC'] },

  // Fantasy & settings
  'fantasy-hentai': { isAdult: true, genres: ['Fantasy'], sort: ['POPULARITY_DESC'] },
  'isekai-hentai': { isAdult: true, tags: ['Isekai'], sort: ['POPULARITY_DESC'] },
  'monster-fantasy': { isAdult: true, tags: ['Monster Girl'], sort: ['POPULARITY_DESC'] },
  'demon-fantasy': { isAdult: true, tags: ['Demons'], sort: ['POPULARITY_DESC'] },
  'magical-romance': { isAdult: true, tags: ['Magic'], sort: ['POPULARITY_DESC'] },
  'cyberpunk-erotica': { isAdult: true, tags: ['Cyberpunk'], sort: ['POPULARITY_DESC'] },
  'historical-erotica': { isAdult: true, tags: ['Historical'], sort: ['POPULARITY_DESC'] },
  'gothic-romance': { isAdult: true, tags: ['Vampire'], sort: ['POPULARITY_DESC'] },
  'supernatural-romance': { isAdult: true, genres: ['Supernatural'], sort: ['SCORE_DESC'] },
  'adult-adventure': { isAdult: true, genres: ['Adventure'], sort: ['POPULARITY_DESC'] },

  // Lifecycle & discovery sections
  'anime-ecchi-tv': { isAdult: true, sort: ['TRENDING_DESC'] },
  'anime-r18-films': { isAdult: true, formats: ['MOVIE', 'OVA'], sort: ['POPULARITY_DESC'] },
  'anime-hentai': { isAdult: true, genres: ['Hentai'], sort: ['POPULARITY_DESC'] },
  'anime-r18-classics': { isAdult: true, endDateLesser: 20120101, sort: ['POPULARITY_DESC'] },
  'anime-recently-added': { isAdult: true, sort: ['START_DATE_DESC'] },
  'anime-classic-adult': { isAdult: true, endDateLesser: 20120101, sort: ['SCORE_DESC'] },
  'anime-top-rated-18': { isAdult: true, avgScoreGreater: 65, sort: ['SCORE_DESC'] },
  'anime-hidden-gems-18': { isAdult: true, avgScoreGreater: 60, sort: ['SCORE_DESC'] },
};

function stripAniListHtml(text?: string | null): string {
  if (!text) return 'No description available';
  return text.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() || 'No description available';
}

function formatAniListDate(startDate?: { year?: number; month?: number; day?: number }): string | undefined {
  if (!startDate?.year) return undefined;
  const mm = String(startDate.month || 1).padStart(2, '0');
  const dd = String(startDate.day || 1).padStart(2, '0');
  return `${startDate.year}-${mm}-${dd}`;
}

export function isAniListCategorySupported(categoryId: string): boolean {
  return Boolean(ANILIST_NSFW_SPECS[categoryId]);
}

function mapAniListMediaToContent(m: any): ContentItem {
  const title = m.title?.english || m.title?.romaji || m.title?.native || 'Untitled Anime';
  const isMovie = m.format === 'MOVIE';
  const date = formatAniListDate(m.startDate);
  return {
    id: m.id,
    anilist_id: m.id,
    mal_id: typeof m.idMal === 'number' ? m.idMal : undefined,
    native_title: m.title?.romaji || m.title?.native,
    title,
    name: title,
    overview: stripAniListHtml(m.description),
    poster_path: m.coverImage?.extraLarge || m.coverImage?.large || '',
    thumb_path: m.coverImage?.large || m.coverImage?.extraLarge || '',
    backdrop_path: m.bannerImage || m.coverImage?.extraLarge || null,
    release_date: isMovie ? date : undefined,
    first_air_date: !isMovie ? date : undefined,
    vote_average: typeof m.averageScore === 'number' ? m.averageScore / 10 : 0,
    vote_count: 100,
    genre_ids: [16],
    media_type: isMovie ? 'movie' : 'tv',
    original_language: 'ja',
    popularity: m.popularity || 0,
    adult: Boolean(m.isAdult),
  };
}

async function queryAniListMedia(variables: Record<string, unknown>): Promise<ContentItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8500);
  try {
    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query: ANILIST_MEDIA_QUERY,
        variables,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const json = await res.json();
    const rawList: any[] = json?.data?.Page?.media ?? [];
    return rawList
      .filter((m) => m?.id && (m?.coverImage?.extraLarge || m?.coverImage?.large))
      .map(mapAniListMediaToContent);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export type AniListFeedKind =
  | 'trending'
  | 'new'
  | 'popular'
  | 'india'
  | 'top-rated'
  | 'hidden-gems'
  | 'classic-era'
  | 'movies'
  | 'top'
  | 'genre';

const TMDB_TO_ANILIST_GENRES: Record<number, string[]> = {
  10759: ['Action', 'Adventure'],
  28: ['Action'],
  10765: ['Sci-Fi', 'Fantasy'],
  878: ['Sci-Fi'],
  14: ['Fantasy'],
  35: ['Comedy'],
  18: ['Drama'],
  10749: ['Romance'],
  27: ['Horror'],
  9648: ['Mystery'],
};

/**
 * Fetches standard/SFW Anime feeds for ALL users from AniList GraphQL API.
 * Strictly enforces isNsfwFilterEnabled() (`isAdult: false` + excludes Hentai/Ecchi).
 */
export async function fetchAniListAnimeFeed(
  kind: AniListFeedKind,
  page = 1,
  genreId?: number
): Promise<ContentItem[]> {
  const safeMode = isNsfwFilterEnabled();
  const baseVars: Record<string, unknown> = {
    page,
    perPage: 16,
    isAdult: safeMode ? false : undefined,
    genresNot: safeMode ? ['Hentai', 'Ecchi'] : undefined,
  };

  switch (kind) {
    case 'trending':
      baseVars.sort = ['TRENDING_DESC'];
      baseVars.perPage = page === 1 ? 12 : 18;
      break;
    case 'new':
      baseVars.sort = ['START_DATE_DESC'];
      baseVars.formats = ['TV', 'ONA'];
      break;
    case 'popular':
      baseVars.sort = ['POPULARITY_DESC'];
      break;
    case 'india':
      baseVars.sort = ['POPULARITY_DESC'];
      baseVars.page = page + 1;
      baseVars.perPage = 12;
      break;
    case 'top-rated':
      baseVars.sort = ['SCORE_DESC'];
      baseVars.avgScoreGreater = 80;
      break;
    case 'hidden-gems':
      baseVars.sort = ['SCORE_DESC'];
      baseVars.avgScoreGreater = 74;
      baseVars.popularityLesser = 60000;
      break;
    case 'classic-era':
      baseVars.sort = ['SCORE_DESC'];
      baseVars.endDateLesser = 20160101;
      baseVars.avgScoreGreater = 75;
      break;
    case 'movies':
      baseVars.formats = ['MOVIE'];
      baseVars.sort = ['POPULARITY_DESC'];
      break;
    case 'top':
      baseVars.sort = ['SCORE_DESC', 'POPULARITY_DESC'];
      break;
    case 'genre': {
      const mapped = genreId ? TMDB_TO_ANILIST_GENRES[genreId] : undefined;
      if (mapped && mapped.length > 0) {
        baseVars.genres = mapped;
      }
      baseVars.sort = ['POPULARITY_DESC'];
      break;
    }
  }

  const items = await queryAniListMedia(baseVars);
  return filterSafeContent(items, { requirePoster: true });
}

/**
 * Fetches adult/ecchi anime from AniList GraphQL API (free, zero key required).
 * Enforces isNsfwFilterEnabled() strictly: never returns isAdult items unless
 * a verified developer session is active.
 */
export async function fetchAniListNsfwCategory(
  categoryId: string,
  page = 1,
  perPage = 20
): Promise<ContentItem[]> {
  if (!isDeveloperNsfwUnlocked() || isNsfwFilterEnabled()) {
    return [];
  }

  const spec = ANILIST_NSFW_SPECS[categoryId];
  if (!spec) return [];

  return queryAniListMedia({
    page,
    perPage,
    isAdult: spec.isAdult ?? true,
    genres: spec.genres,
    tags: spec.tags,
    formats: spec.formats,
    sort: spec.sort ?? ['POPULARITY_DESC'],
    endDateLesser: spec.endDateLesser,
    avgScoreGreater: spec.avgScoreGreater,
    search: spec.search,
  });
}

const ANILIST_ID_RESOLVE_CACHE = new Map<string, { anilistId?: number; malId?: number }>();

/**
 * Resolves AniList & MyAnimeList IDs by title (used when an anime item originated from TMDB, e.g. Search).
 */
export async function resolveAniListIdsByTitle(
  title?: string | null
): Promise<{ anilistId?: number; malId?: number }> {
  const clean = (title || '').trim();
  if (!clean) return {};
  const cacheKey = clean.toLowerCase();
  const cached = ANILIST_ID_RESOLVE_CACHE.get(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query:
          'query($search:String){Media(search:$search,type:ANIME){id idMal}}',
        variables: { search: clean },
      }),
    });
    if (!res.ok) return {};
    const json = await res.json();
    const media = json?.data?.Media;
    const result = {
      anilistId: typeof media?.id === 'number' ? media.id : undefined,
      malId: typeof media?.idMal === 'number' ? media.idMal : undefined,
    };
    if (result.anilistId || result.malId) {
      ANILIST_ID_RESOLVE_CACHE.set(cacheKey, result);
    }
    return result;
  } catch {
    return {};
  }
}

const ANILIST_TO_MAL_CACHE = new Map<number, number>();

/**
 * Bridges an AniList ID to its MyAnimeList ID (`idMal`) via AniList GraphQL.
 */
export async function resolveMalIdFromAniListId(
  anilistId?: number | null
): Promise<number | undefined> {
  if (!anilistId || anilistId <= 0) return undefined;
  const cached = ANILIST_TO_MAL_CACHE.get(anilistId);
  if (cached) return cached;

  try {
    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query: 'query($id:Int){Media(id:$id,type:ANIME){idMal}}',
        variables: { id: anilistId },
      }),
    });
    if (!res.ok) return undefined;
    const json = await res.json();
    const idMal = json?.data?.Media?.idMal;
    if (typeof idMal === 'number' && idMal > 0) {
      ANILIST_TO_MAL_CACHE.set(anilistId, idMal);
      return idMal;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export interface ImaxSubtitleTrack {
  url: string;
  language: string;
  label: string;
  isDefault?: boolean;
  headers?: Record<string, string>;
}

export interface ImaxDirectStream {
  url: string;
  format: 'hls' | 'mp4' | string;
  quality?: string | null;
  provider?: string;
  server?: string;
  headers?: Record<string, string>;
}

export interface ImaxStreamBundle {
  streams: ImaxDirectStream[];
  subtitles: ImaxSubtitleTrack[];
}

/**
 * Fetches direct HLS/MP4 anime streams & subtitles from `vercel-api` `/api/anime/streams`,
 * with automatic fallback to direct Miruro resolution if the Vercel route isn't deployed yet.
 */
export async function fetchImaxAnimeStreams(params: {
  title: string;
  malId?: number;
  anilistId?: number;
  tmdbId?: number;
  episode?: number;
  mode?: 'sub' | 'dub';
}): Promise<ImaxStreamBundle> {
  const baseUrl = getDevAuthBaseUrl();
  if (baseUrl) {
    try {
      const query = new URLSearchParams({
        title: params.title,
        ep: String(Math.max(1, params.episode || 1)),
        mode: params.mode === 'dub' ? 'dub' : 'sub',
      });
      if (params.malId) query.set('malId', String(params.malId));
      if (params.anilistId) query.set('anilistId', String(params.anilistId));
      if (params.tmdbId) query.set('tmdbId', String(params.tmdbId));

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8500);
      const res = await fetch(`${baseUrl}/api/anime/streams?${query.toString()}`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      const payload = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(payload?.streams) && payload.streams.length > 0) {
        return {
          streams: payload.streams,
          subtitles: Array.isArray(payload.subtitles)
            ? normalizeSubtitleTracks(payload.subtitles)
            : [],
        };
      }
    } catch {
      // Fall back to direct resolver below
    }
  }

  return resolveMiruroStreamsFallback(params);
}
