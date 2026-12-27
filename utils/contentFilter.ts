import { CONTENT_FILTERS } from '@/constants/contentFilters';

const NSFW_KEYWORDS_REGEX =
  /\b(hentai|ecchi|erotica|erotic|porn|porno|pornography|xxx|nsfw|softcore|hardcore|uncensored|adult\s*video|nc-17|18\+|stripper|brothel|sexually\s+explicit|fetish|bdsm|nudity)\b/i;

const EXCLUDED_ANIME_TV_GENRES = new Set([10763, 10764, 10767]); // News, Reality, Talk

export interface FilterableRawItem {
  id?: number;
  adult?: boolean;
  poster_path?: string | null;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  overview?: string;
  original_language?: string;
  origin_country?: string[];
  genre_ids?: number[];
  vote_count?: number;
}

// Runtime developer authorization state, controlled strictly by verified JWT sessions.
// Never defaults to true and cannot be granted by OTA bundles or static JS flags.
let activeDeveloperToken: string | null = null;
let activeDeveloperVerified = false;
let activeNsfwOnly = false;

export function setDeveloperNsfwSession(token: string | null, verified: boolean): void {
  if (verified && typeof token === 'string' && token.split('.').length === 3) {
    activeDeveloperToken = token;
    activeDeveloperVerified = true;
  } else {
    activeDeveloperToken = null;
    activeDeveloperVerified = false;
    activeNsfwOnly = false;
  }
}

export function setDeveloperNsfwOnly(enabled: boolean): void {
  activeNsfwOnly = Boolean(enabled) && isDeveloperNsfwUnlocked();
}

export function isNsfwOnlyMode(): boolean {
  return activeNsfwOnly && isDeveloperNsfwUnlocked() && !isNsfwFilterEnabled();
}

export function getDeveloperSessionToken(): string | null {
  return activeDeveloperVerified ? activeDeveloperToken : null;
}

export function isDeveloperNsfwUnlocked(): boolean {
  return activeDeveloperVerified && activeDeveloperToken !== null;
}

/** Single centralized check: true (filtered) for all users unless verified developer session is active. */
export function isNsfwFilterEnabled(): boolean {
  return CONTENT_FILTERS.NSFW_FILTER_ENABLED && !isDeveloperNsfwUnlocked();
}

/** TMDB query flag aligned with verified authorization state. */
export function getTmdbIncludeAdultParam(): 'include_adult=false' | 'include_adult=true' {
  return isNsfwFilterEnabled() ? 'include_adult=false' : 'include_adult=true';
}

/** Checks raw metadata (`adult` flag and explicit keywords) independent of toggle state. */
export function isExplicitAdultMetadata(raw: FilterableRawItem | null | undefined): boolean {
  if (!raw) return false;
  if (raw.adult === true) return true;
  const text = `${raw.title || ''} ${raw.name || ''} ${raw.original_title || ''} ${raw.original_name || ''} ${raw.overview || ''}`;
  return NSFW_KEYWORDS_REGEX.test(text);
}

/**
 * Evaluates available metadata (`adult` flag and explicit keywords in titles/overview).
 * Note: TMDB metadata is imperfect and cannot guarantee detection of all mature content.
 */
export function isAdultOrNsfwMetadata(raw: FilterableRawItem | null | undefined): boolean {
  if (!isNsfwFilterEnabled()) return false;
  if (!raw) return true;
  return isExplicitAdultMetadata(raw);
}

/** Centralized content filter applied across all TMDB feeds, search, recommendations, and ViewAll pages. */
export function isAllowedFeedItem(
  raw: FilterableRawItem | null | undefined,
  options: { requirePoster?: boolean } = {}
): boolean {
  if (!raw) return false;
  if (options.requirePoster !== false && !raw.poster_path) return false;
  return !isAdultOrNsfwMetadata(raw);
}

export function filterSafeContent<T extends FilterableRawItem>(
  items: T[],
  options: { requirePoster?: boolean } = {}
): T[] {
  return items.filter((item) => isAllowedFeedItem(item, options));
}

/** Strict K-Drama metadata validation (prevents non-Korean titles leaking in). */
export function isKoreanContentMetadata(raw: FilterableRawItem | null | undefined): boolean {
  if (!isAllowedFeedItem(raw)) return false;
  if (raw?.original_language === 'ko') return true;
  if (Array.isArray(raw?.origin_country) && raw.origin_country.includes('KR') && !raw.original_language) {
    return true;
  }
  return false;
}

/**
 * Strict Anime metadata validation (Japanese Animation excluding news/talk/reality)
 * paired with centralized NSFW filtering when enabled.
 */
export function isValidAnimeMetadata(
  raw: FilterableRawItem | null | undefined,
  options: { requirePoster?: boolean } = {}
): boolean {
  if (!isAllowedFeedItem(raw, options)) return false;
  if (!raw) return false;

  const isJapanese =
    raw.original_language === 'ja' ||
    (Array.isArray(raw.origin_country) && raw.origin_country.includes('JP') && !raw.original_language);
  if (!isJapanese) return false;

  const genres = raw.genre_ids || [];
  if (!genres.includes(16)) return false;
  if (genres.some((g) => EXCLUDED_ANIME_TV_GENRES.has(g))) return false;

  return true;
}

/**
 * Returns true when an item represents Anime (AniList/MAL IDs or Japanese Animation metadata)
 * so Continue Watching and detail views route to `AnimeVideoPlayerModal`.
 */
export function isAnimeContentItem(
  raw: (FilterableRawItem & { anilist_id?: number; mal_id?: number }) | null | undefined
): boolean {
  if (!raw) return false;
  if (Boolean(raw.anilist_id) || Boolean(raw.mal_id)) return true;
  const genres = raw.genre_ids || [];
  if (!genres.includes(16)) return false;
  if (genres.some((g) => EXCLUDED_ANIME_TV_GENRES.has(g))) return false;
  return (
    raw.original_language === 'ja' ||
    (Array.isArray(raw.origin_country) && raw.origin_country.includes('JP'))
  );
}
