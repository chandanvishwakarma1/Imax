import type { ContentItem } from '@/api/getProviders';
import {
  resolveHentaiMamaSingle,
  resolveMiruroStreamsFallback,
} from '@/api/miruro';
import { resolveAnimeSaltStreams } from '@/api/animesalt';
import { resolveToonStreamStreams } from '@/api/toonstream';
import { getDevAuthBaseUrl } from '@/utils/developerAuth';
import { mapGenreNamesToIds } from '@/constants/Genres';
import type { StreamVerificationSourceMeta } from '@/utils/streamVerification';
import { normalizeSubtitleTracks } from '@/utils/subtitleTracks';
import {
  consumePrefetch,
  getAnimePrefetchKey,
  hasPrefetch,
  registerPrefetch,
} from '@/utils/streamPrefetch';
import {
  filterSafeContent,
  isDeveloperNsfwUnlocked,
  isNsfwFilterEnabled,
  isNsfwOnlyMode,
} from '@/utils/contentFilter';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const MAX_CONCURRENT_ANILIST = 3;
const MAX_STALE_CACHE_ENTRIES = 120;

let activeAniListRequests = 0;
const aniListWaitQueue: (() => void)[] = [];
let aniListRateLimitedUntil = 0;
const ANILIST_INFLIGHT = new Map<string, Promise<unknown>>();
const ANILIST_STALE_CACHE = new Map<string, unknown>();

function acquireAniListSlot(): Promise<void> {
  if (activeAniListRequests < MAX_CONCURRENT_ANILIST) {
    activeAniListRequests += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    aniListWaitQueue.push(() => {
      activeAniListRequests += 1;
      resolve();
    });
  });
}

function releaseAniListSlot(): void {
  activeAniListRequests = Math.max(0, activeAniListRequests - 1);
  const next = aniListWaitQueue.shift();
  if (next) next();
}

function parseRetryAfterMs(headerVal: string | null): number {
  if (!headerVal) return 0;
  const numericSec = Number(headerVal.trim());
  if (Number.isFinite(numericSec) && numericSec > 0) {
    return numericSec * 1000;
  }
  const dateMs = Date.parse(headerVal);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return 0;
}

function setStaleCache(key: string, value: unknown): void {
  if (ANILIST_STALE_CACHE.size >= MAX_STALE_CACHE_ENTRIES) {
    const oldestKey = ANILIST_STALE_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      ANILIST_STALE_CACHE.delete(oldestKey);
    }
  }
  ANILIST_STALE_CACHE.set(key, value);
}

async function postAniListGraphQL<T = any>(
  query: string,
  variables: Record<string, unknown>,
  options?: { throwOnError?: boolean; dedupeKey?: string }
): Promise<T | null> {
  const throwOnError = options?.throwOnError === true;
  const key = options?.dedupeKey ?? `${query}::${JSON.stringify(variables)}`;

  const existing = ANILIST_INFLIGHT.get(key) as Promise<T | null> | undefined;
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<T | null> => {
    if (Date.now() < aniListRateLimitedUntil) {
      if (ANILIST_STALE_CACHE.has(key)) {
        return ANILIST_STALE_CACHE.get(key) as T;
      }
      if (throwOnError) {
        throw new Error('AniList request failed (429)');
      }
      return null;
    }

    const execute = async (): Promise<Response> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8500);
      try {
        return await fetch(ANILIST_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ query, variables }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    };

    await acquireAniListSlot();
    try {
      let res = await execute();
      if (res.status === 429) {
        const retryAfterMs = parseRetryAfterMs(res.headers.get('Retry-After'));
        if (retryAfterMs > 2500) {
          aniListRateLimitedUntil = Date.now() + Math.min(retryAfterMs, 45_000);
        } else {
          await new Promise((resolve) =>
            setTimeout(resolve, Math.min(2500, Math.max(600, retryAfterMs || 900)))
          );
          res = await execute();
          if (res.status === 429) {
            const secondRetryMs = parseRetryAfterMs(res.headers.get('Retry-After'));
            aniListRateLimitedUntil =
              Date.now() + Math.min(Math.max(secondRetryMs, 8000), 45_000);
          }
        }
      } else if (res.status >= 500) {
        await new Promise((resolve) => setTimeout(resolve, 450));
        res = await execute();
      }

      if (!res.ok) {
        if (ANILIST_STALE_CACHE.has(key)) {
          return ANILIST_STALE_CACHE.get(key) as T;
        }
        if (throwOnError) {
          throw new Error(`AniList request failed (${res.status})`);
        }
        return null;
      }

      const json = (await res.json()) as T;
      setStaleCache(key, json);
      return json;
    } catch (err) {
      if (ANILIST_STALE_CACHE.has(key)) {
        return ANILIST_STALE_CACHE.get(key) as T;
      }
      if (throwOnError) {
        throw err instanceof Error ? err : new Error('AniList request failed');
      }
      return null;
    } finally {
      releaseAniListSlot();
    }
  })();

  ANILIST_INFLIGHT.set(key, run);
  try {
    return await run;
  } finally {
    ANILIST_INFLIGHT.delete(key);
  }
}

const ANILIST_MEDIA_FIELDS = `
  id
  idMal
  isAdult
  format
  episodes
  duration
  genres
  tags {
    name
    isMediaSpoiler
  }
  synonyms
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
`;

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
      ${ANILIST_MEDIA_FIELDS}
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
  // All Anime Genres (including 18+ NSFW)
  'anime-genre-action': { genres: ['Action'], sort: ['POPULARITY_DESC'] },
  'anime-genre-adventure': { genres: ['Adventure'], sort: ['POPULARITY_DESC'] },
  'anime-genre-comedy': { genres: ['Comedy'], sort: ['POPULARITY_DESC'] },
  'anime-genre-drama': { genres: ['Drama'], sort: ['POPULARITY_DESC'] },
  'anime-genre-ecchi': { genres: ['Ecchi'], sort: ['POPULARITY_DESC'] },
  'anime-genre-fantasy': { genres: ['Fantasy'], sort: ['POPULARITY_DESC'] },
  'anime-genre-hentai': { isAdult: true, genres: ['Hentai'], sort: ['POPULARITY_DESC'] },
  'anime-genre-horror': { genres: ['Horror'], sort: ['POPULARITY_DESC'] },
  'anime-genre-mahou-shoujo': { genres: ['Mahou Shoujo'], sort: ['POPULARITY_DESC'] },
  'anime-genre-mecha': { genres: ['Mecha'], sort: ['POPULARITY_DESC'] },
  'anime-genre-music': { genres: ['Music'], sort: ['POPULARITY_DESC'] },
  'anime-genre-mystery': { genres: ['Mystery'], sort: ['POPULARITY_DESC'] },
  'anime-genre-psychological': { genres: ['Psychological'], sort: ['POPULARITY_DESC'] },
  'anime-genre-romance': { genres: ['Romance'], sort: ['POPULARITY_DESC'] },
  'anime-genre-scifi': { genres: ['Sci-Fi'], sort: ['POPULARITY_DESC'] },
  'anime-genre-slice-of-life': { genres: ['Slice of Life'], sort: ['POPULARITY_DESC'] },
  'anime-genre-sports': { genres: ['Sports'], sort: ['POPULARITY_DESC'] },
  'anime-genre-supernatural': { genres: ['Supernatural'], sort: ['POPULARITY_DESC'] },
  'anime-genre-thriller': { genres: ['Thriller'], sort: ['POPULARITY_DESC'] },
  // 18+ NSFW AniList Genres & Themes
  'anime-genre-rape': { isAdult: true, tags: ['Rape'], sort: ['POPULARITY_DESC'] },
  'anime-genre-bondage': { isAdult: true, tags: ['Bondage'], sort: ['POPULARITY_DESC'] },
  'anime-genre-sex-toys': { isAdult: true, tags: ['Sex Toys'], sort: ['POPULARITY_DESC'] },
  'anime-genre-female-harem': { isAdult: true, tags: ['Female Harem'], sort: ['POPULARITY_DESC'] },
  'anime-genre-harem': { isAdult: true, tags: ['Female Harem'], sort: ['POPULARITY_DESC'] },
  'anime-genre-large-breasts': { isAdult: true, tags: ['Large Breasts'], sort: ['POPULARITY_DESC'] },
  'anime-genre-flat-chest': { isAdult: true, tags: ['Flat Chest'], sort: ['POPULARITY_DESC'] },
  'anime-genre-nudity': { isAdult: true, tags: ['Nudity'], sort: ['POPULARITY_DESC'] },
  'anime-genre-ahegao': { isAdult: true, tags: ['Ahegao'], sort: ['POPULARITY_DESC'] },
  'anime-genre-anal-sex': { isAdult: true, tags: ['Anal Sex'], sort: ['POPULARITY_DESC'] },
  'anime-genre-boobjob': { isAdult: true, tags: ['Boobjob'], sort: ['POPULARITY_DESC'] },
  'anime-genre-fellatio': { isAdult: true, tags: ['Fellatio'], sort: ['POPULARITY_DESC'] },
  'anime-genre-handjob': { isAdult: true, tags: ['Handjob'], sort: ['POPULARITY_DESC'] },
  'anime-genre-nakadashi': { isAdult: true, tags: ['Nakadashi'], sort: ['POPULARITY_DESC'] },
  'anime-genre-group-sex': { isAdult: true, tags: ['Group Sex'], sort: ['POPULARITY_DESC'] },
  'anime-genre-threesome': { isAdult: true, tags: ['Threesome'], sort: ['POPULARITY_DESC'] },
  'anime-genre-netorare': { isAdult: true, tags: ['Netorare'], sort: ['POPULARITY_DESC'] },
  'anime-genre-defloration': { isAdult: true, tags: ['Defloration'], sort: ['POPULARITY_DESC'] },
  'anime-genre-lactation': { isAdult: true, tags: ['Lactation'], sort: ['POPULARITY_DESC'] },
  'anime-genre-public-sex': { isAdult: true, tags: ['Public Sex'], sort: ['POPULARITY_DESC'] },
  'anime-genre-exhibitionism': { isAdult: true, tags: ['Exhibitionism'], sort: ['POPULARITY_DESC'] },
  'anime-genre-femdom': { isAdult: true, tags: ['Femdom'], sort: ['POPULARITY_DESC'] },
  'anime-genre-swapping': { isAdult: true, tags: ['Swapping'], sort: ['POPULARITY_DESC'] },
  'anime-genre-tentacles': { isAdult: true, tags: ['Tentacles'], sort: ['POPULARITY_DESC'] },
  'anime-genre-futanari': { isAdult: true, tags: ['Futanari'], sort: ['POPULARITY_DESC'] },
  'anime-genre-masturbation': { isAdult: true, tags: ['Masturbation'], sort: ['POPULARITY_DESC'] },
  'anime-genre-prostitution': { isAdult: true, tags: ['Prostitution'], sort: ['POPULARITY_DESC'] },
  'anime-genre-virginity': { isAdult: true, tags: ['Virginity'], sort: ['POPULARITY_DESC'] },
  'anime-genre-milf': { isAdult: true, tags: ['MILF'], sort: ['POPULARITY_DESC'] },
  'anime-genre-succubus': { isAdult: true, tags: ['Succubus'], sort: ['POPULARITY_DESC'] },
  'anime-genre-monster-girl': { isAdult: true, tags: ['Monster Girl'], sort: ['POPULARITY_DESC'] },
  'anime-genre-maids': { isAdult: true, tags: ['Maids'], sort: ['POPULARITY_DESC'] },
  'anime-genre-office-lady': { isAdult: true, tags: ['Office Lady'], sort: ['POPULARITY_DESC'] },
  'anime-genre-yuri': { isAdult: true, tags: ['Yuri'], sort: ['POPULARITY_DESC'] },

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

const IGNORED_ANILIST_META_TAGS = new Set([
  'male protagonist',
  'female protagonist',
  'primarily female cast',
  'primarily male cast',
  'primarily adult cast',
  'primarily teen cast',
  'primarily child cast',
  'ensemble cast',
  'heterosexual',
  'ova',
  'manga',
  'light novel',
  'visual novel',
  'full color',
  'short episodes',
]);

function extractAniListGenreNames(m: any): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw?: string | null) => {
    const clean = (raw || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    if (isNsfwFilterEnabled() && (key === 'hentai' || key === 'ecchi')) return;
    seen.add(key);
    out.push(clean);
  };

  if (Array.isArray(m?.genres)) {
    for (const g of m.genres) {
      if (typeof g === 'string') push(g);
    }
  }

  if (out.length < 3 && Array.isArray(m?.tags)) {
    for (const tag of m.tags) {
      if (!tag || tag.isMediaSpoiler || typeof tag.name !== 'string') continue;
      if (IGNORED_ANILIST_META_TAGS.has(tag.name.trim().toLowerCase())) continue;
      push(tag.name);
      if (out.length >= 4) break;
    }
  }

  return out;
}

function mapAniListMediaToContent(m: any): ContentItem {
  const title = m.title?.english || m.title?.romaji || m.title?.native || 'Untitled Anime';
  const isMovie = m.format === 'MOVIE';
  const date = formatAniListDate(m.startDate);
  const synonyms = Array.isArray(m.synonyms)
    ? m.synonyms
        .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
        .slice(0, 6)
    : undefined;
  const durationMin =
    typeof m.duration === 'number' && m.duration > 0 ? m.duration : undefined;
  const enrichedGenres = extractAniListGenreNames(m);
  const genreNames = enrichedGenres.length > 0 ? enrichedGenres : ['Animation'];
  const genreIds = mapGenreNamesToIds(enrichedGenres, true);

  return {
    id: m.id,
    anilist_id: m.id,
    mal_id: typeof m.idMal === 'number' ? m.idMal : undefined,
    native_title: m.title?.native || m.title?.romaji || undefined,
    english_title: m.title?.english || undefined,
    romaji_title: m.title?.romaji || undefined,
    title_synonyms: synonyms?.length ? synonyms : undefined,
    runtime_minutes: durationMin,
    episode_runtime_minutes: durationMin,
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
    genre_ids: genreIds,
    genre_names: genreNames,
    media_type: isMovie ? 'movie' : 'tv',
    original_language: 'ja',
    popularity: m.popularity || 0,
    adult: Boolean(m.isAdult),
  };
}

async function queryAniListMedia(
  variables: Record<string, unknown>,
  options?: { throwOnError?: boolean }
): Promise<ContentItem[]> {
  const json = await postAniListGraphQL<{ data?: { Page?: { media?: any[] } } }>(
    ANILIST_MEDIA_QUERY,
    variables,
    { throwOnError: options?.throwOnError }
  );
  const rawList: any[] = json?.data?.Page?.media ?? [];
  return rawList
    .filter((m) => m?.id && (m?.coverImage?.extraLarge || m?.coverImage?.large))
    .map(mapAniListMediaToContent);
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

const DISALLOWED_SFW_TAGS = new Set(['hentai', 'ecchi', 'smut', 'nudity']);

/**
 * Fetches strictly SFW anime by exact AniList genre or non-adult thematic tag.
 * Always forces isAdult=false and excludes Hentai/Ecchi regardless of dev mode.
 */
export async function fetchAniListSfwCategory(options: {
  genre?: string;
  tag?: string;
  page?: number;
  perPage?: number;
}): Promise<ContentItem[]> {
  const cleanGenre = options.genre?.trim();
  const cleanTag = options.tag?.trim();
  if (
    (cleanGenre && DISALLOWED_SFW_TAGS.has(cleanGenre.toLowerCase())) ||
    (cleanTag && DISALLOWED_SFW_TAGS.has(cleanTag.toLowerCase()))
  ) {
    return [];
  }
  const items = await queryAniListMedia({
    page: options.page ?? 1,
    perPage: options.perPage ?? 20,
    isAdult: false,
    genresNot: ['Hentai', 'Ecchi'],
    genres: cleanGenre ? [cleanGenre] : undefined,
    tags: cleanTag ? [cleanTag] : undefined,
    sort: ['POPULARITY_DESC'],
  });
  return filterSafeContent(items, { requirePoster: true });
}

export interface AniListAnimeTabBatchResult {
  trending: ContentItem[];
  newReleases: ContentItem[];
  popular: ContentItem[];
  topIndia: ContentItem[];
  topRated: ContentItem[];
  hiddenGems: ContentItem[];
  classicEra: ContentItem[];
}

const ANILIST_ANIME_TAB_BATCH_QUERY = `
query (
  $isAdult: Boolean,
  $genresNot: [String],
  $newPage: Int,
  $popularPage: Int,
  $indiaPage: Int,
  $ratedPage: Int,
  $gemsPage: Int,
  $classicPage: Int
) {
  trending: Page(page: 1, perPage: 12) {
    media(type: ANIME, isAdult: $isAdult, genre_not_in: $genresNot, sort: [TRENDING_DESC]) {
      ${ANILIST_MEDIA_FIELDS}
    }
  }
  newReleases: Page(page: $newPage, perPage: 16) {
    media(type: ANIME, isAdult: $isAdult, genre_not_in: $genresNot, format_in: [TV, ONA], sort: [START_DATE_DESC]) {
      ${ANILIST_MEDIA_FIELDS}
    }
  }
  popular: Page(page: $popularPage, perPage: 16) {
    media(type: ANIME, isAdult: $isAdult, genre_not_in: $genresNot, sort: [POPULARITY_DESC]) {
      ${ANILIST_MEDIA_FIELDS}
    }
  }
  topIndia: Page(page: $indiaPage, perPage: 12) {
    media(type: ANIME, isAdult: $isAdult, genre_not_in: $genresNot, sort: [POPULARITY_DESC]) {
      ${ANILIST_MEDIA_FIELDS}
    }
  }
  topRated: Page(page: $ratedPage, perPage: 16) {
    media(type: ANIME, isAdult: $isAdult, genre_not_in: $genresNot, averageScore_greater: 80, sort: [SCORE_DESC]) {
      ${ANILIST_MEDIA_FIELDS}
    }
  }
  hiddenGems: Page(page: $gemsPage, perPage: 16) {
    media(type: ANIME, isAdult: $isAdult, genre_not_in: $genresNot, averageScore_greater: 74, popularity_lesser: 60000, sort: [SCORE_DESC]) {
      ${ANILIST_MEDIA_FIELDS}
    }
  }
  classicEra: Page(page: $classicPage, perPage: 16) {
    media(type: ANIME, isAdult: $isAdult, genre_not_in: $genresNot, endDate_lesser: 20160101, averageScore_greater: 75, sort: [SCORE_DESC]) {
      ${ANILIST_MEDIA_FIELDS}
    }
  }
}
`;

function mapAndFilterBatchList(rawList: any[] | undefined): ContentItem[] {
  const mapped = (rawList ?? [])
    .filter((m) => m?.id && (m?.coverImage?.extraLarge || m?.coverImage?.large))
    .map(mapAniListMediaToContent);
  return filterSafeContent(mapped, { requirePoster: true });
}

/**
 * Fetches all 7 core Anime tab sections in a single AniList GraphQL request.
 */
export async function fetchAniListAnimeTabBatch(pages: {
  newPage: number;
  popularPage: number;
  indiaPage: number;
  ratedPage: number;
  gemsPage: number;
  classicPage: number;
}): Promise<AniListAnimeTabBatchResult> {
  const safeMode = isNsfwFilterEnabled();
  const json = await postAniListGraphQL<{
    data?: Record<string, { media?: any[] }>;
  }>(ANILIST_ANIME_TAB_BATCH_QUERY, {
    isAdult: safeMode ? false : undefined,
    genresNot: safeMode ? ['Hentai', 'Ecchi'] : undefined,
    newPage: pages.newPage,
    popularPage: pages.popularPage,
    indiaPage: pages.indiaPage + 1,
    ratedPage: pages.ratedPage,
    gemsPage: pages.gemsPage,
    classicPage: pages.classicPage,
  });

  const d = json?.data ?? {};
  return {
    trending: mapAndFilterBatchList(d.trending?.media),
    newReleases: mapAndFilterBatchList(d.newReleases?.media),
    popular: mapAndFilterBatchList(d.popular?.media),
    topIndia: mapAndFilterBatchList(d.topIndia?.media),
    topRated: mapAndFilterBatchList(d.topRated?.media),
    hiddenGems: mapAndFilterBatchList(d.hiddenGems?.media),
    classicEra: mapAndFilterBatchList(d.classicEra?.media),
  };
}

export interface AniListNsfwAnimeBatchResult {
  ecchiTv: ContentItem[];
  r18Films: ContentItem[];
  hentai: ContentItem[];
  r18Classics: ContentItem[];
}

const ANILIST_NSFW_ANIME_BATCH_QUERY = `
query {
  ecchiTv: Page(page: 1, perPage: 20) {
    media(type: ANIME, isAdult: false, genres: ["Ecchi"], format_in: [TV, OVA, ONA], sort: [POPULARITY_DESC]) {
      ${ANILIST_MEDIA_FIELDS}
    }
  }
  r18Films: Page(page: 1, perPage: 20) {
    media(type: ANIME, isAdult: true, format_in: [MOVIE, OVA], sort: [POPULARITY_DESC]) {
      ${ANILIST_MEDIA_FIELDS}
    }
  }
  hentai: Page(page: 1, perPage: 20) {
    media(type: ANIME, isAdult: true, genre_in: ["Hentai"], sort: [POPULARITY_DESC]) {
      ${ANILIST_MEDIA_FIELDS}
    }
  }
  r18Classics: Page(page: 1, perPage: 20) {
    media(type: ANIME, isAdult: true, endDate_lesser: 20160101, sort: [SCORE_DESC]) {
      ${ANILIST_MEDIA_FIELDS}
    }
  }
}
`;

/**
 * Fetches all 4 NSFW Anime tab sections in a single AniList GraphQL request.
 */
export async function fetchAniListNsfwAnimeBatch(): Promise<AniListNsfwAnimeBatchResult> {
  if (!isDeveloperNsfwUnlocked() || isNsfwFilterEnabled()) {
    return { ecchiTv: [], r18Films: [], hentai: [], r18Classics: [] };
  }
  const json = await postAniListGraphQL<{
    data?: Record<string, { media?: any[] }>;
  }>(ANILIST_NSFW_ANIME_BATCH_QUERY, {});
  const d = json?.data ?? {};
  return {
    ecchiTv: mapAndFilterBatchList(d.ecchiTv?.media),
    r18Films: mapAndFilterBatchList(d.r18Films?.media),
    hentai: mapAndFilterBatchList(d.hentai?.media),
    r18Classics: mapAndFilterBatchList(d.r18Classics?.media),
  };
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

/**
 * Searches AniList anime by title.
 * Enforces isNsfwFilterEnabled() strictly: SFW users only receive non-adult, safe results.
 * When developer NSFW is unlocked (especially nsfwOnly mode), isAdult: true anime results
 * are included and prioritized so explicit titles resolve reliably.
 */
export async function searchAniListAnime(
  query: string,
  page = 1
): Promise<{ items: ContentItem[]; hasMore: boolean }> {
  const clean = query.trim();
  if (!clean) {
    return { items: [], hasMore: false };
  }

  const perPage = 20;
  const allowNsfw = isDeveloperNsfwUnlocked() && !isNsfwFilterEnabled();

  if (!allowNsfw) {
    const rawItems = await queryAniListMedia(
      {
        page,
        perPage,
        search: clean,
        isAdult: false,
        genresNot: ['Hentai', 'Ecchi'],
      },
      { throwOnError: true }
    );
    const safeItems = filterSafeContent(rawItems);
    return {
      items: safeItems,
      hasMore: rawItems.length >= perPage,
    };
  }

  const halfPage = 16;
  const [adultSettled, generalSettled] = await Promise.allSettled([
    queryAniListMedia(
      {
        page,
        perPage: halfPage,
        search: clean,
        isAdult: true,
      },
      { throwOnError: true }
    ),
    queryAniListMedia(
      {
        page,
        perPage: halfPage,
        search: clean,
        isAdult: false,
      },
      { throwOnError: true }
    ),
  ]);

  if (adultSettled.status === 'rejected' && generalSettled.status === 'rejected') {
    throw adultSettled.reason instanceof Error
      ? adultSettled.reason
      : new Error('AniList search failed');
  }

  const adultItems = adultSettled.status === 'fulfilled' ? adultSettled.value : [];
  const generalItems = generalSettled.status === 'fulfilled' ? generalSettled.value : [];

  const ordered = isNsfwOnlyMode()
    ? [...adultItems, ...generalItems]
    : [...generalItems, ...adultItems];

  const seen = new Set<number>();
  const deduped: ContentItem[] = [];
  for (const item of ordered) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      deduped.push(item);
    }
  }

  return {
    items: deduped,
    hasMore: adultItems.length >= halfPage || generalItems.length >= halfPage,
  };
}

export interface ResolvedAniListMeta {
  anilistId?: number;
  malId?: number;
  englishTitle?: string;
  romajiTitle?: string;
  nativeTitle?: string;
  synonyms?: string[];
  genres?: string[];
  durationMin?: number;
}

const ANILIST_ID_RESOLVE_CACHE = new Map<string, ResolvedAniListMeta>();

/**
 * Resolves AniList & MyAnimeList IDs plus EN/JP aliases, genres, and runtime by title
 * (used when an anime item originated from TMDB, e.g. Search or Continue Watching).
 */
export async function resolveAniListIdsByTitle(
  title?: string | null
): Promise<ResolvedAniListMeta> {
  const clean = (title || '').trim();
  if (!clean) return {};
  const cacheKey = `${isNsfwFilterEnabled() ? 'sfw' : 'nsfw'}:${clean.toLowerCase()}`;
  const cached = ANILIST_ID_RESOLVE_CACHE.get(cacheKey);
  if (cached) return cached;

  const json = await postAniListGraphQL<{ data?: { Media?: any } }>(
    'query($search:String){Media(search:$search,type:ANIME){id idMal duration genres tags{name isMediaSpoiler} synonyms title{english romaji native}}}',
    { search: clean },
    { dedupeKey: `title:${cacheKey}` }
  );
  const media = json?.data?.Media;
  const resolvedGenres = media ? extractAniListGenreNames(media) : [];
  const result: ResolvedAniListMeta = {
    anilistId: typeof media?.id === 'number' ? media.id : undefined,
    malId: typeof media?.idMal === 'number' ? media.idMal : undefined,
    englishTitle: media?.title?.english || undefined,
    romajiTitle: media?.title?.romaji || undefined,
    nativeTitle: media?.title?.romaji || media?.title?.native || undefined,
    genres: resolvedGenres.length > 0 ? resolvedGenres : undefined,
    synonyms: Array.isArray(media?.synonyms)
      ? media.synonyms
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
          .slice(0, 6)
      : undefined,
    durationMin:
      typeof media?.duration === 'number' && media.duration > 0 ? media.duration : undefined,
  };
  if (result.anilistId || result.malId) {
    ANILIST_ID_RESOLVE_CACHE.set(cacheKey, result);
  }
  return result;
}

const ANILIST_META_BY_ID_CACHE = new Map<string, ResolvedAniListMeta>();

/**
 * Fetches full EN/JP aliases, MAL ID, genres/tags, and episode duration for an AniList ID.
 */
export async function resolveAniListMetaById(
  anilistId?: number | null
): Promise<ResolvedAniListMeta> {
  if (!anilistId || anilistId <= 0) return {};
  const cacheKey = `${isNsfwFilterEnabled() ? 'sfw' : 'nsfw'}:${anilistId}`;
  const cached = ANILIST_META_BY_ID_CACHE.get(cacheKey);
  if (cached) return cached;

  const json = await postAniListGraphQL<{ data?: { Media?: any } }>(
    'query($id:Int){Media(id:$id,type:ANIME){id idMal duration genres tags{name isMediaSpoiler} synonyms title{english romaji native}}}',
    { id: anilistId },
    { dedupeKey: `meta:${cacheKey}` }
  );
  const media = json?.data?.Media;
  if (!media) return {};
  const resolvedGenres = extractAniListGenreNames(media);
  const result: ResolvedAniListMeta = {
    anilistId: typeof media.id === 'number' ? media.id : anilistId,
    malId: typeof media.idMal === 'number' && media.idMal > 0 ? media.idMal : undefined,
    englishTitle: media.title?.english || undefined,
    romajiTitle: media.title?.romaji || undefined,
    nativeTitle: media.title?.romaji || media.title?.native || undefined,
    genres: resolvedGenres.length > 0 ? resolvedGenres : undefined,
    synonyms: Array.isArray(media.synonyms)
      ? media.synonyms
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
          .slice(0, 6)
      : undefined,
    durationMin:
      typeof media.duration === 'number' && media.duration > 0 ? media.duration : undefined,
  };
  ANILIST_META_BY_ID_CACHE.set(cacheKey, result);
  if (result.malId) {
    ANILIST_TO_MAL_CACHE.set(anilistId, result.malId);
  }
  return result;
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

  const json = await postAniListGraphQL<{ data?: { Media?: { idMal?: number } } }>(
    'query($id:Int){Media(id:$id,type:ANIME){idMal}}',
    { id: anilistId },
    { dedupeKey: `mal:${anilistId}` }
  );
  const idMal = json?.data?.Media?.idMal;
  if (typeof idMal === 'number' && idMal > 0) {
    ANILIST_TO_MAL_CACHE.set(anilistId, idMal);
    return idMal;
  }
  return undefined;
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
  probeOk?: boolean;
  verification?: StreamVerificationSourceMeta;
}

export interface ImaxProviderStatus {
  provider: string;
  status: 'ready' | 'empty' | 'error';
  mirrorCount: number;
  healthyCount: number;
  detail?: string;
}

export interface ImaxStreamBundle {
  streams: ImaxDirectStream[];
  subtitles: ImaxSubtitleTrack[];
  providerStatuses?: ImaxProviderStatus[];
}

function attachDefaultAnimeVerification(
  stream: ImaxDirectStream,
  params: { title: string; anilistId?: number; episode?: number }
): ImaxDirectStream {
  if (stream.verification) return stream;
  const prov = (stream.provider || '').toLowerCase();
  if (prov === 'anikoto' && params.anilistId) {
    return {
      ...stream,
      verification: {
        matchedBy: 'id',
        idType: 'anilist',
        matchedId: String(params.anilistId),
        upstreamTitle: params.title,
        upstreamEpisode: Math.max(1, params.episode || 1),
        similarityPct: 100,
      },
    };
  }
  return {
    ...stream,
    verification: {
      matchedBy: 'unverified',
      upstreamEpisode: Math.max(1, params.episode || 1),
    },
  };
}

/**
 * Fetches direct HLS/MP4 anime streams & subtitles from `vercel-api` `/api/anime/streams`,
 * with automatic fallback to direct Miruro resolution if the Vercel route isn't deployed yet.
 */
async function fetchImaxAnimeStreamsUncached(params: {
  title: string;
  englishTitle?: string;
  romajiTitle?: string;
  nativeTitle?: string;
  synonyms?: string[];
  isAdult?: boolean;
  includeAdultServers?: boolean;
  malId?: number;
  anilistId?: number;
  tmdbId?: number;
  episode?: number;
  mode?: 'sub' | 'dub';
}): Promise<ImaxStreamBundle> {
  const allowAdultServers = Boolean(
    params.includeAdultServers && isDeveloperNsfwUnlocked() && !isNsfwFilterEnabled()
  );
  const baseUrl = getDevAuthBaseUrl();
  if (baseUrl) {
    try {
      const query = new URLSearchParams({
        title: params.title,
        ep: String(Math.max(1, params.episode || 1)),
        mode: params.mode === 'dub' ? 'dub' : 'sub',
      });
      if (params.englishTitle) query.set('englishTitle', params.englishTitle);
      if (params.romajiTitle) query.set('romajiTitle', params.romajiTitle);
      if (params.nativeTitle) query.set('nativeTitle', params.nativeTitle);
      if (params.synonyms?.length) query.set('synonyms', params.synonyms.join('||'));
      if (allowAdultServers) query.set('isAdult', '1');
      if (params.malId) query.set('malId', String(params.malId));
      if (params.anilistId) query.set('anilistId', String(params.anilistId));
      if (params.tmdbId) query.set('tmdbId', String(params.tmdbId));

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8500);
      const hmPromise = allowAdultServers
        ? resolveHentaiMamaSingle(params)
            .then((res) => ({ ...res, ok: true as const }))
            .catch((err) => ({
              streams: [] as ImaxDirectStream[],
              subtitles: [] as ImaxSubtitleTrack[],
              ok: false as const,
              error: err instanceof Error ? err.message : 'Request failed',
            }))
        : Promise.resolve(null);

      const [res, hmExtra, animeSaltExtra, toonStreamExtra] = await Promise.all([
        fetch(`${baseUrl}/api/anime/streams?${query.toString()}`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        })
          .catch(() => null)
          .finally(() => clearTimeout(timer)),
        hmPromise,
        resolveAnimeSaltStreams({
          mediaType: 'tv',
          title: params.englishTitle || params.title || params.romajiTitle,
          englishTitle: params.englishTitle,
          romajiTitle: params.romajiTitle,
          synonyms: params.synonyms,
          season: 1,
          episode: params.episode,
        }).catch(() => ({ streams: [] as ImaxDirectStream[], subtitles: [] as ImaxSubtitleTrack[] })),
        resolveToonStreamStreams({
          mediaType: 'tv',
          title: params.englishTitle || params.title || params.romajiTitle,
          englishTitle: params.englishTitle,
          romajiTitle: params.romajiTitle,
          synonyms: params.synonyms,
          season: 1,
          episode: params.episode,
        }).catch(() => ({ streams: [] as ImaxDirectStream[], subtitles: [] as ImaxSubtitleTrack[] })),
      ]);

      const payload = res ? await res.json().catch(() => ({})) : {};
      const serverStreams: ImaxDirectStream[] =
        res?.ok && Array.isArray(payload?.streams)
          ? payload.streams
              .filter(
                (s: ImaxDirectStream) =>
                  (allowAdultServers || s.provider !== 'HentaiMama') &&
                  s.provider !== 'AnimeSalt' &&
                  s.provider !== 'ToonStream'
              )
              .map((s: ImaxDirectStream) => attachDefaultAnimeVerification(s, params))
          : [];
      const serverStatuses: ImaxProviderStatus[] = Array.isArray(payload?.providerStatuses)
        ? payload.providerStatuses.filter(
            (st: ImaxProviderStatus) =>
              (allowAdultServers || st.provider !== 'HentaiMama') &&
              st.provider !== 'AnimeSalt' &&
              st.provider !== 'ToonStream'
          )
        : [];
      const hasServerHm = serverStreams.some((s) => s.provider === 'HentaiMama');
      const baseCombined = allowAdultServers
        ? hasServerHm
          ? serverStreams
          : [...(hmExtra?.streams || []), ...serverStreams]
        : serverStreams;
      const combinedStreams = [
        ...(animeSaltExtra?.streams || []),
        ...(toonStreamExtra?.streams || []),
        ...baseCombined,
      ];

      const combinedStatuses: ImaxProviderStatus[] = [
        ...serverStatuses,
        {
          provider: 'AnimeSalt',
          status: animeSaltExtra.streams.length > 0 ? 'ready' : 'empty',
          mirrorCount: animeSaltExtra.streams.length,
          healthyCount: animeSaltExtra.streams.length,
          detail: animeSaltExtra.streams.length > 0 ? '1/1 online' : 'No mirrors found',
        },
        {
          provider: 'ToonStream',
          status: toonStreamExtra.streams.length > 0 ? 'ready' : 'empty',
          mirrorCount: toonStreamExtra.streams.length,
          healthyCount: toonStreamExtra.streams.length,
          detail: toonStreamExtra.streams.length > 0 ? '1/1 online' : 'No mirrors found',
        },
      ];
      if (
        allowAdultServers &&
        hmExtra &&
        !combinedStatuses.some((st) => st.provider === 'HentaiMama')
      ) {
        const hmCount = hmExtra.streams.length;
        const hmHealthy = hmExtra.streams.filter((s) => s.probeOk !== false).length;
        combinedStatuses.unshift({
          provider: 'HentaiMama',
          status: hmExtra.ok ? (hmCount > 0 ? 'ready' : 'empty') : 'error',
          mirrorCount: hmCount,
          healthyCount: hmHealthy,
          detail: hmExtra.ok
            ? hmCount > 0
              ? `${hmHealthy}/${hmCount} online`
              : 'No mirrors found'
            : hmExtra.error || 'Unavailable',
        });
      }

      if (combinedStreams.length > 0) {
        const seen = new Set<string>();
        const deduped = combinedStreams
          .filter((s) => {
            if (!s?.url || seen.has(s.url)) return false;
            seen.add(s.url);
            return true;
          })
          .sort((a, b) => {
            const aProbe = a.probeOk === false ? 1 : 0;
            const bProbe = b.probeOk === false ? 1 : 0;
            if (aProbe !== bProbe) return aProbe - bProbe;
            const aMismatch =
              a.verification?.matchedBy === 'fallback_first' ||
              (typeof a.verification?.similarityPct === 'number' &&
                a.verification.similarityPct < 70);
            const bMismatch =
              b.verification?.matchedBy === 'fallback_first' ||
              (typeof b.verification?.similarityPct === 'number' &&
                b.verification.similarityPct < 70);
            if (aMismatch !== bMismatch) return aMismatch ? 1 : -1;
            return 0;
          });
        return {
          streams: deduped,
          subtitles: Array.isArray(payload?.subtitles)
            ? normalizeSubtitleTracks(payload.subtitles)
            : [],
          providerStatuses: combinedStatuses,
        };
      }
    } catch {
      // Fall back to direct resolver below
    }
  }

  const [miruroRes, animeSaltRes, toonStreamRes] = await Promise.allSettled([
    resolveMiruroStreamsFallback({
      ...params,
      includeAdultServers: allowAdultServers,
    }),
    resolveAnimeSaltStreams({
      mediaType: 'tv',
      title: params.englishTitle || params.title || params.romajiTitle,
      englishTitle: params.englishTitle,
      romajiTitle: params.romajiTitle,
      synonyms: params.synonyms,
      season: 1,
      episode: params.episode,
    }),
    resolveToonStreamStreams({
      mediaType: 'tv',
      title: params.englishTitle || params.title || params.romajiTitle,
      englishTitle: params.englishTitle,
      romajiTitle: params.romajiTitle,
      synonyms: params.synonyms,
      season: 1,
      episode: params.episode,
    }),
  ]);

  const miruroBundle =
    miruroRes.status === 'fulfilled'
      ? miruroRes.value
      : { streams: [], subtitles: [], providerStatuses: [] };
  const animeSaltBundle =
    animeSaltRes.status === 'fulfilled'
      ? animeSaltRes.value
      : { streams: [], subtitles: [] };
  const toonStreamBundle =
    toonStreamRes.status === 'fulfilled'
      ? toonStreamRes.value
      : { streams: [], subtitles: [] };

  const fallbackStreams = [
    ...miruroBundle.streams,
    ...animeSaltBundle.streams,
    ...toonStreamBundle.streams,
  ];
  const fallbackStatuses: ImaxProviderStatus[] = [
    ...(miruroBundle.providerStatuses || []),
    {
      provider: 'AnimeSalt',
      status:
        animeSaltRes.status === 'rejected'
          ? 'error'
          : animeSaltBundle.streams.length > 0
            ? 'ready'
            : 'empty',
      mirrorCount: animeSaltBundle.streams.length,
      healthyCount: animeSaltBundle.streams.length,
    },
    {
      provider: 'ToonStream',
      status:
        toonStreamRes.status === 'rejected'
          ? 'error'
          : toonStreamBundle.streams.length > 0
            ? 'ready'
            : 'empty',
      mirrorCount: toonStreamBundle.streams.length,
      healthyCount: toonStreamBundle.streams.length,
    },
  ];

  return {
    streams: fallbackStreams,
    subtitles: normalizeSubtitleTracks([
      ...miruroBundle.subtitles,
      ...animeSaltBundle.subtitles,
    ]),
    providerStatuses: fallbackStatuses,
  };
}

export async function fetchImaxAnimeStreams(params: {
  title: string;
  englishTitle?: string;
  romajiTitle?: string;
  nativeTitle?: string;
  synonyms?: string[];
  isAdult?: boolean;
  includeAdultServers?: boolean;
  malId?: number;
  anilistId?: number;
  tmdbId?: number;
  episode?: number;
  mode?: 'sub' | 'dub';
}): Promise<ImaxStreamBundle> {
  const key = getAnimePrefetchKey({
    anilistId: params.anilistId,
    title: params.title,
    episode: params.episode,
    mode: params.mode,
  });
  const prefetched = consumePrefetch<ImaxStreamBundle>(key);
  if (prefetched) return prefetched;
  return fetchImaxAnimeStreamsUncached(params);
}

export function prefetchImaxAnimeStreams(params: {
  title: string;
  englishTitle?: string;
  romajiTitle?: string;
  nativeTitle?: string;
  synonyms?: string[];
  isAdult?: boolean;
  includeAdultServers?: boolean;
  malId?: number;
  anilistId?: number;
  tmdbId?: number;
  episode?: number;
  mode?: 'sub' | 'dub';
}): string {
  const key = getAnimePrefetchKey({
    anilistId: params.anilistId,
    title: params.title,
    episode: params.episode,
    mode: params.mode,
  });
  if (!hasPrefetch(key)) {
    void registerPrefetch(
      key,
      fetchImaxAnimeStreamsUncached(params).catch(() => ({
        streams: [],
        subtitles: [],
      }))
    );
  }
  return key;
}
