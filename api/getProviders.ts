import {
  fetchAniListAnimeFeed,
  fetchAniListNsfwCategory,
  isAniListCategorySupported,
  searchAniListAnime,
} from '@/api/anilist';
import { NSFW_CATEGORY_BY_ID } from '@/constants/nsfwCatalog';
import {
  filterSafeContent,
  getTmdbIncludeAdultParam,
  isAllowedFeedItem,
  isDeveloperNsfwUnlocked,
  isExplicitAdultMetadata,
  isKoreanContentMetadata,
  isNsfwFilterEnabled,
  isNsfwOnlyMode,
  isValidAnimeMetadata,
} from '@/utils/contentFilter';
import {
  getImpressionPenalty,
  getRotatedPage,
  hashString,
  ImpressionEntry,
} from '@/utils/feedRotation';

// TMDB API token
const TMDB_API_TOKEN =
  'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiIyYzNhNGNhMTAwZGFiMjVjYjQ4YmFjNDgxMGRlYjhlZCIsIm5iZiI6MTc3NjkyMTA1Ny43Nywic3ViIjoiNjllOWE5ZTFiNTA1YjFkZTMwNmIxZWQ0Iiwic2NvcGVzIjpbImFwaV9yZWFkIl0sInZlcnNpb24iOjF9.J6m4KIpfPKa9QfjEB-pEZd-Gpv2RZ7ItFcop5LSNurg';

// api.tmdb.org works reliably when api.themoviedb.org is DNS-blocked by ISPs; fall back to themoviedb.org if needed.
const TMDB_HOSTS = ['https://api.tmdb.org/3', 'https://api.themoviedb.org/3'] as const;
let preferredHostIndex = 0;

export const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';

export const getImageUrl = (
  path?: string | null,
  size: 'w185' | 'w200' | 'w300' | 'w342' | 'w500' | 'w780' | 'original' = 'w342'
): string | undefined => {
  if (!path) return undefined;
  if (/^https?:\/\//i.test(path)) return path;
  return `${TMDB_IMAGE_BASE}/${size}${path}`;
};

export interface Provider {
  display_priorities: Record<string, number>;
  display_priority: number;
  logo_path: string;
  provider_name: string;
  provider_id: number;
}

export interface ProvidersResponse {
  results: Provider[];
}

export interface ContentItem {
  id: number;
  title: string;
  overview: string;
  poster_path: string;
  thumb_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  vote_average: number;
  vote_count: number;
  genre_ids: number[];
  genre_names?: string[];
  media_type: 'movie' | 'tv';
  first_air_date?: string;
  name?: string;
  original_language?: string;
  popularity?: number;
  adult?: boolean;
  anilist_id?: number;
  mal_id?: number;
  native_title?: string;
  english_title?: string;
  romaji_title?: string;
  title_synonyms?: string[];
  runtime_minutes?: number;
  episode_runtime_minutes?: number;
}

export interface SeasonInfo {
  id: number;
  name: string;
  overview: string;
  season_number: number;
  episode_count: number;
  air_date?: string;
  poster_path?: string;
}

export interface EpisodeInfo {
  id: number;
  name: string;
  episode_number: number;
  season_number: number;
  overview: string;
  still_path?: string;
  vote_average: number;
  air_date?: string;
  runtime?: number;
}

export interface TVSeriesDetails {
  id: number;
  name: string;
  overview: string;
  poster_path?: string;
  backdrop_path?: string;
  first_air_date?: string;
  vote_average: number;
  genres: { id: number; name: string }[];
  seasons: SeasonInfo[];
  number_of_seasons: number;
  number_of_episodes: number;
  episode_run_time: number[];
  status: string;
  type: string;
  imdb_id?: string | null;
}

export interface MovieDetails {
  id: number;
  title: string;
  overview: string;
  poster_path?: string;
  backdrop_path?: string;
  release_date?: string;
  runtime?: number;
  vote_average: number;
  genres: { id: number; name: string }[];
  tagline?: string;
  status?: string;
  imdb_id?: string | null;
}

export interface CastMember {
  id: number;
  name: string;
  character: string;
  profile_path?: string;
  order: number;
}

export interface CreditsResponse {
  cast: CastMember[];
}

export interface VideoInfo {
  id: string;
  key: string;
  name: string;
  site: string;
  type: string;
  official: boolean;
  published_at: string;
}

export interface PersonDetails {
  id: number;
  name: string;
  biography: string;
  birthday?: string | null;
  deathday?: string | null;
  place_of_birth?: string | null;
  known_for_department?: string;
  profile_path?: string | null;
  popularity: number;
}

export interface PersonCreditItem extends ContentItem {
  character?: string;
  department?: string;
  creditRole?: string;
}

export class APIError extends Error {
  constructor(message: string, public statusCode?: number) {
    super(message);
    this.name = 'APIError';
  }
}

async function fetchFromHost<T>(host: string, path: string, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${host}${path}`, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        Authorization: `Bearer ${TMDB_API_TOKEN}`,
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new APIError(
        errorData.status_message || `HTTP Error: ${response.status}`,
        response.status
      );
    }

    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function tmdbFetch<T>(path: string): Promise<T> {
  const safePath = isNsfwFilterEnabled()
    ? path.replace(/include_adult=true/gi, 'include_adult=false')
    : path;

  const primaryIdx = preferredHostIndex;
  const fallbackIdx = primaryIdx === 0 ? 1 : 0;

  try {
    return await fetchFromHost<T>(TMDB_HOSTS[primaryIdx], safePath);
  } catch (error) {
    // Only retry on network/timeout errors, not explicit 4xx/5xx API errors
    if (error instanceof APIError && error.statusCode) {
      throw error;
    }

    try {
      const data = await fetchFromHost<T>(TMDB_HOSTS[fallbackIdx], safePath);
      preferredHostIndex = fallbackIdx;
      return data;
    } catch (fallbackError) {
      if (fallbackError instanceof APIError) {
        throw fallbackError;
      }
      if (fallbackError instanceof TypeError && fallbackError.message.includes('fetch')) {
        throw new APIError('Network error. Please check your internet connection.');
      }
      throw new APIError('Unable to reach TMDB. Please check your connection and try again.');
    }
  }
}

function mapContentItem(item: any, explicitType?: 'movie' | 'tv'): ContentItem {
  const resolvedType: 'movie' | 'tv' =
    explicitType ?? (item.media_type === 'tv' || (!item.title && item.name) ? 'tv' : 'movie');

  return {
    id: item.id,
    title: item.title || item.name || 'Unknown',
    overview: item.overview || 'No description available',
    poster_path: item.poster_path || '',
    backdrop_path: item.backdrop_path ?? null,
    release_date: item.release_date || item.first_air_date,
    vote_average: item.vote_average || 0,
    vote_count: item.vote_count || 0,
    genre_ids: item.genre_ids || [],
    media_type: resolvedType,
    first_air_date: item.first_air_date,
    name: item.name,
    original_language: item.original_language,
    native_title: item.original_title || item.original_name || undefined,
    english_title: item.title || item.name || undefined,
    popularity: typeof item.popularity === 'number' ? item.popularity : undefined,
    adult: typeof item.adult === 'boolean' ? item.adult : undefined,
  };
}

function deduplicateById(items: ContentItem[]): ContentItem[] {
  return Array.from(new Map(items.map((item) => [`${item.media_type}-${item.id}`, item])).values());
}

/** Fetches movie watch providers from TMDB API */
export const providers = async (): Promise<Provider[]> => {
  const data = await tmdbFetch<ProvidersResponse>('/watch/providers/movie');
  return Array.from(
    new Map(data.results.map((provider) => [provider.provider_id, provider])).values()
  );
};

/** Search providers by name */
export const searchProviders = (allProviders: Provider[], query: string): Provider[] => {
  if (!query.trim()) return allProviders;
  const normalizedQuery = query.toLowerCase().trim();
  return allProviders.filter((provider) =>
    provider.provider_name.toLowerCase().includes(normalizedQuery)
  );
};

/** Fetch content available on a specific provider */
export const getProviderContent = async (
  providerId: number,
  mediaType: 'movie' | 'tv' = 'movie',
  page = 1
): Promise<{ items: ContentItem[]; totalPages: number; totalResults: number }> => {
  const data = await tmdbFetch<any>(
    `/discover/${mediaType}?watch_region=US&with_watch_providers=${providerId}&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );

  return {
    items: (data.results || [])
      .filter((item: any) => isAllowedFeedItem(item))
      .map((item: any) => mapContentItem(item, mediaType)),
    totalPages: data.total_pages || 1,
    totalResults: data.total_results || 0,
  };
};

/** Fetch all content (movies and TV shows) for a provider with pagination */
export const getAllProviderContent = async (
  providerId: number,
  maxPages = 5
): Promise<{ items: ContentItem[]; hasMore: boolean; totalResults: number }> => {
  const [moviesPage1, tvShowsPage1] = await Promise.all([
    getProviderContent(providerId, 'movie', 1),
    getProviderContent(providerId, 'tv', 1),
  ]);

  const totalPages = Math.min(Math.max(moviesPage1.totalPages, tvShowsPage1.totalPages), maxPages);
  const allMovies = [...moviesPage1.items];
  const allTvShows = [...tvShowsPage1.items];

  for (let page = 2; page <= totalPages; page++) {
    const [moviesPage, tvShowsPage] = await Promise.all([
      getProviderContent(providerId, 'movie', page),
      getProviderContent(providerId, 'tv', page),
    ]);
    allMovies.push(...moviesPage.items);
    allTvShows.push(...tvShowsPage.items);
  }

  return {
    items: [...allMovies, ...allTvShows],
    hasMore: moviesPage1.totalPages > maxPages || tvShowsPage1.totalPages > maxPages,
    totalResults: moviesPage1.totalResults + tvShowsPage1.totalResults,
  };
};

/** Fetch more content for a provider (for infinite scroll) */
export const getMoreProviderContent = async (
  providerId: number,
  currentPage: number,
  mediaType: 'movie' | 'tv' | 'all' = 'all'
): Promise<{ items: ContentItem[]; hasMore: boolean }> => {
  const nextPage = currentPage + 1;

  if (mediaType === 'all') {
    const [moviesPage, tvShowsPage] = await Promise.all([
      getProviderContent(providerId, 'movie', nextPage),
      getProviderContent(providerId, 'tv', nextPage),
    ]);

    return {
      items: [...moviesPage.items, ...tvShowsPage.items],
      hasMore: moviesPage.totalPages > nextPage || tvShowsPage.totalPages > nextPage,
    };
  }

  const page = await getProviderContent(providerId, mediaType, nextPage);
  return {
    items: page.items,
    hasMore: page.totalPages > nextPage,
  };
};

export type SearchScope = 'all' | 'movies' | 'tv' | 'kdrama' | 'anime';

/** Search content across the active tab scope (All, Movies, TV, K-Drama, or Anime) */
export const searchContent = async (
  query: string,
  page = 1,
  scope: SearchScope = 'all'
): Promise<{ items: ContentItem[]; totalPages: number; totalResults: number }> => {
  const trimmed = query.trim();
  if (!trimmed) {
    return { items: [], totalPages: 0, totalResults: 0 };
  }

  if (scope === 'anime') {
    const res = await searchAniListAnime(trimmed, page);
    return {
      items: res.items,
      totalPages: res.hasMore ? page + 1 : page,
      totalResults: res.items.length,
    };
  }

  if (scope === 'kdrama') {
    const tvPageA = (page - 1) * 2 + 1;
    const tvPageB = tvPageA + 1;
    const encoded = encodeURIComponent(trimmed);
    const adultParam = getTmdbIncludeAdultParam();

    const [tvA, tvB, movieRes] = await Promise.all([
      tmdbFetch<any>(`/search/tv?query=${encoded}&${adultParam}&language=en-US&page=${tvPageA}`),
      tmdbFetch<any>(`/search/tv?query=${encoded}&${adultParam}&language=en-US&page=${tvPageB}`),
      tmdbFetch<any>(`/search/movie?query=${encoded}&${adultParam}&language=en-US&page=${page}`),
    ]);

    const rawCandidates: { raw: any; mediaType: 'tv' | 'movie' }[] = [
      ...(tvA?.results || []).map((raw: any) => ({ raw, mediaType: 'tv' as const })),
      ...(tvB?.results || []).map((raw: any) => ({ raw, mediaType: 'tv' as const })),
      ...(movieRes?.results || []).map((raw: any) => ({ raw, mediaType: 'movie' as const })),
    ];

    const seen = new Set<string>();
    const items: ContentItem[] = [];
    for (const entry of rawCandidates) {
      if (!entry.raw?.id) continue;
      const key = `${entry.mediaType}:${entry.raw.id}`;
      if (seen.has(key)) continue;
      if (
        !isKoreanContentMetadata(entry.raw) ||
        (isNsfwOnlyMode() && !isExplicitAdultMetadata(entry.raw))
      ) {
        continue;
      }
      seen.add(key);
      items.push(mapContentItem(entry.raw, entry.mediaType));
    }

    const totalPages = Math.max(
      Math.ceil((tvA?.total_pages || 1) / 2),
      movieRes?.total_pages || 1
    );
    return {
      items,
      totalPages,
      totalResults: items.length,
    };
  }

  if (scope === 'movies' || scope === 'tv') {
    const mediaType: 'movie' | 'tv' = scope === 'movies' ? 'movie' : 'tv';
    const data = await tmdbFetch<any>(
      `/search/${mediaType}?query=${encodeURIComponent(trimmed)}&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
    );
    const items: ContentItem[] = (data.results || [])
      .filter(
        (item: any) =>
          isAllowedFeedItem(item) && (!isNsfwOnlyMode() || isExplicitAdultMetadata(item))
      )
      .map((item: any) => mapContentItem(item, mediaType));

    return {
      items,
      totalPages: data.total_pages || 1,
      totalResults: data.total_results || 0,
    };
  }

  const data = await tmdbFetch<any>(
    `/search/multi?query=${encodeURIComponent(trimmed)}&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );

  const items: ContentItem[] = (data.results || [])
    .filter(
      (item: any) =>
        (item.media_type === 'movie' || item.media_type === 'tv') &&
        isAllowedFeedItem(item) &&
        (!isNsfwOnlyMode() || isExplicitAdultMetadata(item))
    )
    .map((item: any) => mapContentItem(item, item.media_type));

  return {
    items,
    totalPages: data.total_pages || 1,
    totalResults: data.total_results || 0,
  };
};

/** Get more search results (for pagination) */
export const getMoreSearchResults = async (
  query: string,
  currentPage: number,
  scope: SearchScope = 'all'
): Promise<{ items: ContentItem[]; hasMore: boolean }> => {
  const result = await searchContent(query, currentPage + 1, scope);
  return {
    items: result.items,
    hasMore: result.totalPages > currentPage + 1,
  };
};

/** Fetch trending movies and TV shows */
export const getTrending = async (
  timeWindow: 'day' | 'week' = 'week',
  page = 1
): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/trending/all/${timeWindow}?${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter(
      (item: any) =>
        (item.media_type === 'movie' || item.media_type === 'tv') && isAllowedFeedItem(item)
    )
    .map((item: any) => mapContentItem(item, item.media_type));
};

/** Fetch top 10 content on Netflix */
export const getNetflixTop10 = async (page = 1): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/discover/movie?with_watch_providers=8&watch_region=US&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isAllowedFeedItem(item))
    .slice(0, page === 1 ? 10 : 20)
    .map((item: any) => mapContentItem(item, 'movie'));
};

/** Fetch top 10 TV series on Netflix */
export const getNetflixTop10Series = async (page = 1): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/discover/tv?with_watch_providers=8&watch_region=US&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isAllowedFeedItem(item))
    .slice(0, page === 1 ? 10 : 20)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch new releases (movies from last 60 days) */
export const getNewReleases = async (page = 1): Promise<ContentItem[]> => {
  const sixtyDaysAgo = new Date();
  sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);
  const dateStr = sixtyDaysAgo.toISOString().split('T')[0];

  const data = await tmdbFetch<any>(
    `/discover/movie?primary_release_date.gte=${dateStr}&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isAllowedFeedItem(item))
    .slice(0, 18)
    .map((item: any) => mapContentItem(item, 'movie'));
};

/** Fetch trending K-Dramas this week */
export const getTrendingKDramas = async (page = 1): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/trending/tv/week?${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  let filtered = (data.results || []).filter((item: any) => isKoreanContentMetadata(item));

  if (filtered.length < 10) {
    const popularData = await tmdbFetch<any>(
      `/discover/tv?with_original_language=ko&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
    );
    const seen = new Set(filtered.map((f: any) => f.id));
    const supplement = (popularData.results || []).filter(
      (item: any) => !seen.has(item.id) && isKoreanContentMetadata(item)
    );
    filtered = [...filtered, ...supplement];
  }

  return filtered.slice(0, page === 1 ? 12 : 20).map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch new K-Drama releases */
export const getNewKDramaReleases = async (page = 1): Promise<ContentItem[]> => {
  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
  const dateStr = ninetyDaysAgo.toISOString().split('T')[0];

  const data = await tmdbFetch<any>(
    `/discover/tv?with_original_language=ko&first_air_date.gte=${dateStr}&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isKoreanContentMetadata(item))
    .slice(0, 15)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch popular K-Dramas */
export const getPopularKDramas = async (page = 1): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/discover/tv?with_original_language=ko&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isKoreanContentMetadata(item))
    .slice(0, 16)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch top K-Dramas in India */
export const getTopKDramasInIndia = async (page = 1): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/discover/tv?with_original_language=ko&watch_region=IN&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isKoreanContentMetadata(item))
    .slice(0, 12)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch highly rated K-Dramas */
export const getTopRatedKDramas = async (page = 1): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/discover/tv?with_original_language=ko&vote_average.gte=8.0&vote_count.gte=80&sort_by=vote_average.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isKoreanContentMetadata(item))
    .slice(0, 15)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch lesser-known but highly acclaimed K-Drama hidden gems */
export const getKDramaHiddenGems = async (page = 1): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/discover/tv?with_original_language=ko&vote_average.gte=7.7&vote_count.gte=25&vote_count.lte=450&sort_by=vote_average.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isKoreanContentMetadata(item))
    .slice(0, 15)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch top K-Dramas */
export const getTopKDramas = getPopularKDramas;

/** Fetch trending Anime this week via AniList */
export const getTrendingAnime = async (page = 1): Promise<ContentItem[]> =>
  fetchAniListAnimeFeed('trending', page);

/** Fetch new Anime releases via AniList */
export const getNewAnimeReleases = async (page = 1): Promise<ContentItem[]> =>
  fetchAniListAnimeFeed('new', page);

/** Fetch popular Anime via AniList */
export const getPopularAnime = async (page = 1): Promise<ContentItem[]> =>
  fetchAniListAnimeFeed('popular', page);

/** Fetch top Anime in India via AniList */
export const getTopAnimeInIndia = async (page = 1): Promise<ContentItem[]> =>
  fetchAniListAnimeFeed('india', page);

/** Fetch highly rated Anime series via AniList */
export const getTopRatedAnime = async (page = 1): Promise<ContentItem[]> =>
  fetchAniListAnimeFeed('top-rated', page);

/** Fetch lesser-known Anime hidden gems via AniList */
export const getAnimeHiddenGems = async (page = 1): Promise<ContentItem[]> =>
  fetchAniListAnimeFeed('hidden-gems', page);

/** Fetch classic-era Anime (pre-2016) for decade diversity via AniList */
export const getAnimeClassicEra = async (page = 1): Promise<ContentItem[]> =>
  fetchAniListAnimeFeed('classic-era', page);

/** Fetch Anime Feature Films via AniList */
export const getAnimeMovies = async (page = 1): Promise<ContentItem[]> =>
  fetchAniListAnimeFeed('movies', page);

/** Fetch top Anime via AniList */
export const getTopAnime = async (page = 1): Promise<ContentItem[]> =>
  fetchAniListAnimeFeed('top', page);

/** Fetch popular TV series */
export const getPopularSeries = async (page = 1): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/tv/popular?${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isAllowedFeedItem(item))
    .slice(0, 18)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch popular movies */
export const getPopularMovies = async (page = 1): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/movie/popular?${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isAllowedFeedItem(item))
    .slice(0, 18)
    .map((item: any) => mapContentItem(item, 'movie'));
};

/** Fetch top 10 content in India */
export const getTopInIndia = async (page = 1): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/movie/popular?region=IN&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isAllowedFeedItem(item))
    .slice(0, page === 1 ? 10 : 18)
    .map((item: any) => mapContentItem(item, 'movie'));
};

/** Fetch movie details (runtime, genres, backdrop, external IDs) */
export const getMovieDetails = async (movieId: number): Promise<MovieDetails> => {
  const data = await tmdbFetch<any>(
    `/movie/${movieId}?append_to_response=external_ids&language=en-US`
  );
  return {
    id: data.id,
    title: data.title,
    overview: data.overview || 'No description available',
    poster_path: data.poster_path,
    backdrop_path: data.backdrop_path,
    release_date: data.release_date,
    runtime: data.runtime,
    vote_average: data.vote_average || 0,
    genres: data.genres || [],
    tagline: data.tagline,
    status: data.status,
    imdb_id: data.external_ids?.imdb_id ?? data.imdb_id ?? null,
  };
};

/** Fetch TV series details including seasons and external IDs */
export const getTVSeriesDetails = async (seriesId: number): Promise<TVSeriesDetails> => {
  const data = await tmdbFetch<any>(
    `/tv/${seriesId}?append_to_response=external_ids&language=en-US`
  );

  return {
    id: data.id,
    name: data.name,
    overview: data.overview || 'No description available',
    poster_path: data.poster_path,
    backdrop_path: data.backdrop_path,
    first_air_date: data.first_air_date,
    vote_average: data.vote_average || 0,
    genres: data.genres || [],
    seasons: (data.seasons || [])
      .map((season: any) => ({
        id: season.id,
        name: season.name,
        overview: season.overview || '',
        season_number: season.season_number,
        episode_count: season.episode_count,
        air_date: season.air_date,
        poster_path: season.poster_path,
      }))
      .filter((season: SeasonInfo) => season.season_number > 0),
    number_of_seasons: data.number_of_seasons,
    number_of_episodes: data.number_of_episodes,
    episode_run_time: data.episode_run_time || [],
    status: data.status || 'Ended',
    type: data.type || 'Scripted',
    imdb_id: data.external_ids?.imdb_id ?? null,
  };
};

export interface ImdbRatingResult {
  imdbId: string;
  rating: string;
}

/** Fetch IMDb rating via TMDB external_ids and Stremio Cinemeta metadata */
export const getImdbRating = async (
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  knownImdbId?: string | null
): Promise<ImdbRatingResult | null> => {
  if (!tmdbId) return null;
  let imdbId = knownImdbId?.trim() || null;

  if (!imdbId) {
    try {
      const ext = await tmdbFetch<{ imdb_id?: string | null }>(
        `/${mediaType}/${tmdbId}/external_ids`
      );
      imdbId = ext?.imdb_id?.trim() || null;
    } catch {
      return null;
    }
  }

  if (!imdbId || !imdbId.startsWith('tt')) return null;

  const cinemetaType = mediaType === 'tv' ? 'series' : 'movie';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`https://v3-cinemeta.strem.io/meta/${cinemetaType}/${imdbId}.json`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data?.meta?.imdbRating;
    const parsed = raw !== null && raw !== undefined ? Number.parseFloat(String(raw)) : NaN;
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10) return null;
    return {
      imdbId,
      rating: parsed.toFixed(1),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/** Fetch episodes for a specific season of a TV series */
export const getSeasonEpisodes = async (
  seriesId: number,
  seasonNumber: number
): Promise<EpisodeInfo[]> => {
  const data = await tmdbFetch<any>(`/tv/${seriesId}/season/${seasonNumber}?language=en-US`);

  return (data.episodes || []).map((episode: any) => ({
    id: episode.id,
    name: episode.name || `Episode ${episode.episode_number}`,
    episode_number: episode.episode_number,
    season_number: episode.season_number,
    overview: episode.overview || 'No description available',
    still_path: episode.still_path,
    vote_average: episode.vote_average || 0,
    air_date: episode.air_date,
    runtime: episode.runtime || (episode.episode_run_time && episode.episode_run_time[0]) || 0,
  }));
};

/** Fetch cast/actors for a movie or TV series */
export const getContentCredits = async (
  contentId: number,
  mediaType: 'movie' | 'tv'
): Promise<CastMember[]> => {
  const data = await tmdbFetch<any>(`/${mediaType}/${contentId}/credits?language=en-US`);

  return (data.cast || []).slice(0, 20).map((person: any) => ({
    id: person.id,
    name: person.name || 'Unknown',
    character: person.character || '',
    profile_path: person.profile_path,
    order: person.order || 0,
  }));
};

/** Fetch recommended / similar titles for ContentDetail "More Like This" */
export const getSimilarContent = async (
  contentId: number,
  mediaType: 'movie' | 'tv'
): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/${mediaType}/${contentId}/recommendations?${getTmdbIncludeAdultParam()}&language=en-US&page=1`
  );
  let results = (data.results || []).filter((item: any) => isAllowedFeedItem(item)).slice(0, 14);
  if (results.length === 0) {
    const similarData = await tmdbFetch<any>(
      `/${mediaType}/${contentId}/similar?${getTmdbIncludeAdultParam()}&language=en-US&page=1`
    );
    results = (similarData.results || []).filter((item: any) => isAllowedFeedItem(item)).slice(0, 14);
  }
  return results.map((item: any) => mapContentItem(item, mediaType));
};

/** Fetch content by genre ID */
export const getContentByGenre = async (
  genreId: number,
  mediaType: 'movie' | 'tv' = 'movie',
  page = 1
): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/discover/${mediaType}?with_genres=${genreId}&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isAllowedFeedItem(item))
    .slice(0, 16)
    .map((item: any) => mapContentItem(item, mediaType));
};

/** Fetch K-Drama content filtered by genre ID (movies + TV) */
export const getKDramaContentByGenre = async (genreId: number, page = 1): Promise<ContentItem[]> => {
  const [tvData, movieData] = await Promise.all([
    tmdbFetch<any>(
      `/discover/tv?with_original_language=ko&with_genres=${genreId}&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
    ),
    tmdbFetch<any>(
      `/discover/movie?with_original_language=ko&with_genres=${genreId}&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
    ),
  ]);

  const combined = [
    ...(tvData.results || [])
      .filter((item: any) => isKoreanContentMetadata(item))
      .map((item: any) => mapContentItem(item, 'tv')),
    ...(movieData.results || [])
      .filter((item: any) => isKoreanContentMetadata(item))
      .map((item: any) => mapContentItem(item, 'movie')),
  ];
  return deduplicateById(combined).slice(0, 16);
};

/**
 * Fetches strictly SFW K-Dramas & Korean films matching verified TMDB keyword IDs.
 */
export const getKDramaContentByKeywords = async (
  keywordExpr: string,
  page = 1
): Promise<ContentItem[]> => {
  const clean = keywordExpr.trim();
  if (!clean) return [];
  const encoded = encodeURIComponent(clean);
  const [tvData, movieData] = await Promise.all([
    tmdbFetch<any>(
      `/discover/tv?with_original_language=ko&with_keywords=${encoded}&sort_by=popularity.desc&include_adult=false&language=en-US&page=${page}`
    ),
    tmdbFetch<any>(
      `/discover/movie?with_original_language=ko&with_keywords=${encoded}&sort_by=popularity.desc&include_adult=false&language=en-US&page=${page}`
    ),
  ]);

  const combined = [
    ...(tvData.results || [])
      .filter((item: any) => isKoreanContentMetadata(item))
      .map((item: any) => mapContentItem(item, 'tv')),
    ...(movieData.results || [])
      .filter((item: any) => isKoreanContentMetadata(item))
      .map((item: any) => mapContentItem(item, 'movie')),
  ];
  return filterSafeContent(deduplicateById(combined), { requirePoster: true }).slice(0, 20);
};

/** Fetch Anime content filtered by genre ID via AniList */
export const getAnimeContentByGenre = async (genreId: number, page = 1): Promise<ContentItem[]> =>
  fetchAniListAnimeFeed('genre', page, genreId);

/** Fetch videos/trailers for a movie or TV show from TMDB */
export const getContentVideos = async (
  contentId: number,
  mediaType: 'movie' | 'tv'
): Promise<VideoInfo[]> => {
  const data = await tmdbFetch<any>(`/${mediaType}/${contentId}/videos?language=en-US`);

  return (data.results || [])
    .filter((video: any) => video.site === 'YouTube' && (video.type === 'Trailer' || video.type === 'Teaser'))
    .map((video: any) => ({
      id: video.id,
      key: video.key,
      name: video.name,
      site: video.site,
      type: video.type,
      official: video.official || false,
      published_at: video.published_at,
    }));
};

/** Fetch sports content */
export const getSportsContent = async (page = 1): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/discover/movie?with_keywords=6075&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isAllowedFeedItem(item))
    .slice(0, 15)
    .map((item: any) => mapContentItem(item, 'movie'));
};

/** Fetch critically acclaimed movies & TV */
export const getCriticallyAcclaimed = async (
  mediaFilter: 'all' | 'movie' | 'tv' = 'all',
  page = 1
): Promise<ContentItem[]> => {
  const fetchMovies = async () => {
    const data = await tmdbFetch<any>(
      `/discover/movie?vote_average.gte=7.8&vote_count.gte=1200&sort_by=vote_average.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
    );
    return (data.results || [])
      .filter((item: any) => isAllowedFeedItem(item))
      .slice(0, 14)
      .map((item: any) => mapContentItem(item, 'movie'));
  };
  const fetchTv = async () => {
    const data = await tmdbFetch<any>(
      `/discover/tv?vote_average.gte=8.0&vote_count.gte=800&sort_by=vote_average.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
    );
    return (data.results || [])
      .filter((item: any) => isAllowedFeedItem(item))
      .slice(0, 14)
      .map((item: any) => mapContentItem(item, 'tv'));
  };

  if (mediaFilter === 'movie') return fetchMovies();
  if (mediaFilter === 'tv') return fetchTv();

  const [movies, tv] = await Promise.all([fetchMovies(), fetchTv()]);
  const mixed: ContentItem[] = [];
  for (let i = 0; i < Math.max(movies.length, tv.length); i++) {
    if (movies[i]) mixed.push(movies[i]);
    if (tv[i]) mixed.push(tv[i]);
  }
  return deduplicateById(mixed).slice(0, 16);
};

/** Fetch high-rated lesser-known Hidden Gems (rating >= 7.5 with lower vote ceiling) */
export const getHiddenGems = async (
  mediaFilter: 'all' | 'movie' | 'tv' = 'all',
  page = 1
): Promise<ContentItem[]> => {
  const fetchMovies = async () => {
    const data = await tmdbFetch<any>(
      `/discover/movie?vote_average.gte=7.5&vote_count.gte=120&vote_count.lte=2200&sort_by=vote_average.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
    );
    return (data.results || [])
      .filter((item: any) => isAllowedFeedItem(item))
      .slice(0, 14)
      .map((item: any) => mapContentItem(item, 'movie'));
  };
  const fetchTv = async () => {
    const data = await tmdbFetch<any>(
      `/discover/tv?vote_average.gte=7.7&vote_count.gte=80&vote_count.lte=1500&sort_by=vote_average.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
    );
    return (data.results || [])
      .filter((item: any) => isAllowedFeedItem(item))
      .slice(0, 14)
      .map((item: any) => mapContentItem(item, 'tv'));
  };

  if (mediaFilter === 'movie') return fetchMovies();
  if (mediaFilter === 'tv') return fetchTv();

  const [movies, tv] = await Promise.all([fetchMovies(), fetchTv()]);
  const mixed: ContentItem[] = [];
  for (let i = 0; i < Math.max(movies.length, tv.length); i++) {
    if (movies[i]) mixed.push(movies[i]);
    if (tv[i]) mixed.push(tv[i]);
  }
  return deduplicateById(mixed).slice(0, 16);
};

/** Fetch exploratory cross-genre/era discovery feed to break repetitive loops */
export const getDiscoverSomethingNew = async ({
  excludedGenres = [],
  mediaFilter = 'all',
  page = 1,
}: {
  excludedGenres?: number[];
  mediaFilter?: 'all' | 'movie' | 'tv';
  page?: number;
} = {}): Promise<ContentItem[]> => {
  const withoutParam =
    excludedGenres.length > 0 ? `&without_genres=${encodeURIComponent(excludedGenres.slice(0, 2).join(','))}` : '';
  const fetchMovies = async () => {
    const data = await tmdbFetch<any>(
      `/discover/movie?vote_average.gte=6.9&vote_count.gte=90&vote_count.lte=5000${withoutParam}&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
    );
    return (data.results || [])
      .filter((item: any) => isAllowedFeedItem(item))
      .slice(0, 14)
      .map((item: any) => mapContentItem(item, 'movie'));
  };
  const fetchTv = async () => {
    const data = await tmdbFetch<any>(
      `/discover/tv?vote_average.gte=7.0&vote_count.gte=60&vote_count.lte=3500${withoutParam}&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
    );
    return (data.results || [])
      .filter((item: any) => isAllowedFeedItem(item))
      .slice(0, 14)
      .map((item: any) => mapContentItem(item, 'tv'));
  };

  if (mediaFilter === 'movie') return fetchMovies();
  if (mediaFilter === 'tv') return fetchTv();

  const [movies, tv] = await Promise.all([fetchMovies(), fetchTv()]);
  const mixed: ContentItem[] = [];
  for (let i = 0; i < Math.max(movies.length, tv.length); i++) {
    if (movies[i]) mixed.push(movies[i]);
    if (tv[i]) mixed.push(tv[i]);
  }
  return deduplicateById(mixed).slice(0, 16);
};

/** Fetch curated genre combo row (supports multi-genre OR via pipe `|` syntax) */
export const getCuratedCollection = async (
  movieGenres: string,
  tvGenres: string,
  mediaFilter: 'all' | 'movie' | 'tv' = 'all',
  page = 1
): Promise<ContentItem[]> => {
  const fetchMovies = async () => {
    const data = await tmdbFetch<any>(
      `/discover/movie?with_genres=${encodeURIComponent(movieGenres)}&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
    );
    return (data.results || [])
      .filter((item: any) => isAllowedFeedItem(item))
      .slice(0, 14)
      .map((item: any) => mapContentItem(item, 'movie'));
  };
  const fetchTv = async () => {
    const data = await tmdbFetch<any>(
      `/discover/tv?with_genres=${encodeURIComponent(tvGenres)}&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
    );
    return (data.results || [])
      .filter((item: any) => isAllowedFeedItem(item))
      .slice(0, 14)
      .map((item: any) => mapContentItem(item, 'tv'));
  };

  if (mediaFilter === 'movie') return fetchMovies();
  if (mediaFilter === 'tv') return fetchTv();

  const [movies, tv] = await Promise.all([fetchMovies(), fetchTv()]);
  const mixed: ContentItem[] = [];
  for (let i = 0; i < Math.max(movies.length, tv.length); i++) {
    if (movies[i]) mixed.push(movies[i]);
    if (tv[i]) mixed.push(tv[i]);
  }
  return deduplicateById(mixed).slice(0, 16);
};

/** Fetch Korean feature films for K-Drama tab */
export const getKoreanMovies = async (page = 1): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/discover/movie?with_original_language=ko&sort_by=popularity.desc&${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => isKoreanContentMetadata(item))
    .slice(0, 15)
    .map((item: any) => mapContentItem(item, 'movie'));
};

const CURATED_GENRE_MAP: Record<string, { movieGenres: string; tvGenres: string }> = {
  'action-scifi': { movieGenres: '28|878', tvGenres: '10759|10765' },
  'crime-thriller': { movieGenres: '80|53|9648', tvGenres: '80|9648' },
  comedy: { movieGenres: '35', tvGenres: '35' },
  'drama-romance': { movieGenres: '18|10749', tvGenres: '18' },
  horror: { movieGenres: '27', tvGenres: '9648,10765' },
};

/** Paginated section loader for ViewAll infinite scroll */
export const getSectionPage = async (
  sectionType: string,
  page = 1
): Promise<{ items: ContentItem[]; hasMore: boolean }> => {
  let items: ContentItem[] = [];

  if (sectionType.startsWith('nsfw-cat:')) {
    const [, catId, scopePart] = sectionType.split(':');
    const validScope: 'all' | 'kdrama' | 'anime' =
      scopePart === 'kdrama' || scopePart === 'anime' ? scopePart : 'all';
    items = await getNsfwCategoryContent(catId, validScope, page);
    return {
      items,
      hasMore: items.length >= 6 && page < 8,
    };
  }

  if (sectionType.startsWith('nsfw:')) {
    const [, scopePart, sectionPart] = sectionType.split(':');
    const validScope: 'all' | 'kdrama' | 'anime' =
      scopePart === 'kdrama' || scopePart === 'anime' ? scopePart : 'all';
    items = await getNsfwDiscoveryCatalog(
      validScope,
      page,
      sectionPart as NsfwCatalogSection
    );
    return {
      items,
      hasMore: items.length >= 6 && page < 8,
    };
  }

  if (sectionType.startsWith('genre:')) {
    const [, gidStr, mediaStr] = sectionType.split(':');
    const gid = Number.parseInt(gidStr, 10);
    if (Number.isFinite(gid) && gid > 0) {
      if (mediaStr === 'movie' || mediaStr === 'tv') {
        items = await getContentByGenre(gid, mediaStr, page);
      } else {
        const [movies, series] = await Promise.all([
          getContentByGenre(gid, 'movie', page),
          getContentByGenre(gid, 'tv', page),
        ]);
        items = [...movies, ...series];
      }
    }
  } else if (sectionType.startsWith('curated:')) {
    const [, keyPart, mediaStr] = sectionType.split(':');
    const cfg = CURATED_GENRE_MAP[keyPart];
    const mediaFilter: 'all' | 'movie' | 'tv' =
      mediaStr === 'movie' || mediaStr === 'tv' ? mediaStr : 'all';
    if (cfg) {
      items = await getCuratedCollection(cfg.movieGenres, cfg.tvGenres, mediaFilter, page);
    }
  } else if (sectionType.startsWith('kdrama-genre:')) {
    const gid = Number.parseInt(sectionType.split(':')[1], 10);
    if (Number.isFinite(gid) && gid > 0) {
      items = await getKDramaContentByGenre(gid, page);
    }
  } else if (sectionType.startsWith('anime-genre:')) {
    const gid = Number.parseInt(sectionType.split(':')[1], 10);
    if (Number.isFinite(gid) && gid > 0) {
      items = await getAnimeContentByGenre(gid, page);
    }
  } else if (sectionType.startsWith('because:')) {
    const [, mType, idStr] = sectionType.split(':');
    const id = Number.parseInt(idStr, 10);
    if ((mType === 'movie' || mType === 'tv') && Number.isFinite(id) && id > 0) {
      items = await getRecommendationsForItem(id, mType, 'all', page);
    }
  } else {
    switch (sectionType) {
      case 'netflix-top10':
        items = await getNetflixTop10(page);
        break;
      case 'netflix-top10-series':
        items = await getNetflixTop10Series(page);
        break;
      case 'trending-today':
        items = await getTrending('day', page);
        break;
      case 'trending-week':
        items = await getTrending('week', page);
        break;
      case 'new-releases':
        items = await getNewReleases(page);
        break;
      case 'hidden-gems':
        items = await getHiddenGems('all', page);
        break;
      case 'discover-new':
        items = await getDiscoverSomethingNew({ page });
        break;
      case 'acclaimed':
        items = await getCriticallyAcclaimed('all', page);
        break;
      case 'sports':
        items = await getSportsContent(page);
        break;
      case 'kdrama':
        items = await getPopularKDramas(page);
        break;
      case 'kdrama-trending':
        items = await getTrendingKDramas(page);
        break;
      case 'kdrama-new':
        items = await getNewKDramaReleases(page);
        break;
      case 'kdrama-hidden-gems':
        items = await getKDramaHiddenGems(page);
        break;
      case 'kdrama-top-rated':
        items = await getTopRatedKDramas(page);
        break;
      case 'kdrama-india':
        items = await getTopKDramasInIndia(page);
        break;
      case 'kdrama-films':
        items = await getKoreanMovies(page);
        break;
      case 'anime-popular':
        items = await getPopularAnime(page);
        break;
      case 'anime-trending':
        items = await getTrendingAnime(page);
        break;
      case 'anime-new':
        items = await getNewAnimeReleases(page);
        break;
      case 'anime-hidden-gems':
        items = await getAnimeHiddenGems(page);
        break;
      case 'anime-top-rated':
        items = await getTopRatedAnime(page);
        break;
      case 'anime-classics':
        items = await getAnimeClassicEra(page);
        break;
      case 'anime-india':
        items = await getTopAnimeInIndia(page);
        break;
      case 'anime-films':
        items = await getAnimeMovies(page);
        break;
      case 'popular-series':
        items = await getPopularSeries(page);
        break;
      case 'popular-movies':
        items = await getPopularMovies(page);
        break;
      case 'top-india':
        items = await getTopInIndia(page);
        break;
      default:
        items = [];
        break;
    }
  }

  const safe = filterSafeContent(items);
  return {
    items: safe,
    hasMore: safe.length >= 6 && page < 8,
  };
};

export type NsfwCatalogSection =
  | 'worldwide-r18'
  | 'nc17-movies'
  | 'erotic-romance'
  | 'european-latin-18'
  | 'indian-asian-18'
  | 'adult-series'
  | 'korean-19'
  | 'anime-18'
  | 'ko-19-popular'
  | 'ko-19-romance'
  | 'ko-19-thriller'
  | 'ko-19-top'
  | 'anime-ecchi-tv'
  | 'anime-r18-films'
  | 'anime-hentai'
  | 'anime-r18-classics';

function inferMediaType(raw: any, fallback?: 'movie' | 'tv'): 'movie' | 'tv' | null {
  if (raw?.media_type === 'movie' || raw?.media_type === 'tv') return raw.media_type;
  if (fallback) return fallback;
  if (raw?.first_air_date && !raw?.release_date) return 'tv';
  if (raw?.release_date || raw?.title) return 'movie';
  if (raw?.name) return 'tv';
  return null;
}

/**
 * Developer-only NSFW catalog fetcher.
 * Uses TMDB 18+/19+/R18+/NC-17 certification endpoints and adult search queries.
 * Strictly returns [] unless a verified developer session is active.
 */
export const getNsfwDiscoveryCatalog = async (
  scope: 'all' | 'kdrama' | 'anime' = 'all',
  page = 1,
  section?: NsfwCatalogSection
): Promise<ContentItem[]> => {
  if (!isDeveloperNsfwUnlocked() || isNsfwFilterEnabled()) {
    return [];
  }

  const targetSection: NsfwCatalogSection =
    section ??
    (scope === 'kdrama'
      ? 'ko-19-popular'
      : scope === 'anime'
        ? 'anime-ecchi-tv'
        : 'nc17-movies');

  if (scope === 'anime' || targetSection === 'anime-18') {
    const aniCategory = targetSection === 'anime-18' ? 'hentai' : targetSection;
    if (isAniListCategorySupported(aniCategory)) {
      const aniItems = await fetchAniListNsfwCategory(aniCategory, page, 20);
      if (aniItems.length > 0) return aniItems;
    }
  }

  type TaggedReq = {
    promise: Promise<any>;
    mediaType?: 'movie' | 'tv';
    requireExplicit?: boolean;
  };

  const requests: TaggedReq[] = [];

  switch (targetSection) {
    case 'worldwide-r18':
      requests.push(
        {
          mediaType: 'movie',
          promise: tmdbFetch<any>(
            `/discover/movie?include_adult=true&certification_country=GB&certification=R18&sort_by=popularity.desc&language=en-US&page=${page}`
          ),
        },
        {
          mediaType: 'movie',
          promise: tmdbFetch<any>(
            `/discover/movie?include_adult=true&certification_country=FR&certification=18&sort_by=popularity.desc&language=en-US&page=${page}`
          ),
        },
        {
          mediaType: 'movie',
          requireExplicit: true,
          promise: tmdbFetch<any>(
            `/search/movie?query=uncensored&include_adult=true&language=en-US&page=${page}`
          ),
        }
      );
      break;
    case 'nc17-movies':
      requests.push(
        {
          mediaType: 'movie',
          promise: tmdbFetch<any>(
            `/discover/movie?include_adult=true&certification_country=US&certification=NC-17&sort_by=popularity.desc&language=en-US&page=${page}`
          ),
        },
        {
          mediaType: 'movie',
          requireExplicit: true,
          promise: tmdbFetch<any>(
            `/search/movie?query=uncensored&include_adult=true&language=en-US&page=${page}`
          ),
        }
      );
      break;
    case 'erotic-romance':
      requests.push(
        {
          mediaType: 'movie',
          promise: tmdbFetch<any>(
            `/discover/movie?include_adult=true&with_keywords=155477|190370|296608&sort_by=popularity.desc&language=en-US&page=${page}`
          ),
        },
        {
          mediaType: 'movie',
          promise: tmdbFetch<any>(
            `/discover/movie?include_adult=true&certification_country=US&certification=NC-17&with_genres=10749|53&sort_by=popularity.desc&language=en-US&page=${page}`
          ),
        },
        {
          requireExplicit: true,
          promise: tmdbFetch<any>(
            `/search/multi?query=erotic&include_adult=true&language=en-US&page=${page}`
          ),
        },
        {
          requireExplicit: true,
          promise: tmdbFetch<any>(
            `/search/multi?query=erotica&include_adult=true&language=en-US&page=${page}`
          ),
        }
      );
      break;
    case 'european-latin-18':
      requests.push(
        {
          mediaType: 'movie',
          promise: tmdbFetch<any>(
            `/discover/movie?include_adult=true&certification_country=ES&certification=18&sort_by=popularity.desc&language=en-US&page=${page}`
          ),
        },
        {
          mediaType: 'movie',
          promise: tmdbFetch<any>(
            `/discover/movie?include_adult=true&certification_country=DE&certification=18&sort_by=popularity.desc&language=en-US&page=${page}`
          ),
        }
      );
      break;
    case 'indian-asian-18':
      requests.push(
        {
          mediaType: 'movie',
          promise: tmdbFetch<any>(
            `/discover/movie?include_adult=true&certification_country=IN&certification=A&sort_by=popularity.desc&language=en-US&page=${page}`
          ),
        },
        {
          mediaType: 'movie',
          promise: tmdbFetch<any>(
            `/discover/movie?include_adult=true&with_original_language=ko&certification_country=KR&certification=19&sort_by=popularity.desc&language=en-US&page=${page}`
          ),
        }
      );
      break;
    case 'adult-series':
      requests.push(
        {
          mediaType: 'tv',
          requireExplicit: true,
          promise: tmdbFetch<any>(
            `/search/tv?query=ecchi&include_adult=true&language=en-US&page=${page}`
          ),
        },
        {
          mediaType: 'tv',
          requireExplicit: true,
          promise: tmdbFetch<any>(
            `/search/tv?query=erotic&include_adult=true&language=en-US&page=${page}`
          ),
        }
      );
      break;
    case 'korean-19':
    case 'ko-19-popular':
      requests.push({
        mediaType: 'movie',
        promise: tmdbFetch<any>(
          `/discover/movie?include_adult=true&with_original_language=ko&certification_country=KR&certification=19&sort_by=popularity.desc&language=en-US&page=${page}`
        ),
      });
      break;
    case 'ko-19-romance':
      requests.push({
        mediaType: 'movie',
        promise: tmdbFetch<any>(
          `/discover/movie?include_adult=true&with_original_language=ko&certification_country=KR&certification=19&with_genres=10749|18&sort_by=popularity.desc&language=en-US&page=${page}`
        ),
      });
      break;
    case 'ko-19-thriller':
      requests.push({
        mediaType: 'movie',
        promise: tmdbFetch<any>(
          `/discover/movie?include_adult=true&with_original_language=ko&certification_country=KR&certification=19&with_genres=53|80&sort_by=popularity.desc&language=en-US&page=${page}`
        ),
      });
      break;
    case 'ko-19-top':
      requests.push({
        mediaType: 'movie',
        promise: tmdbFetch<any>(
          `/discover/movie?include_adult=true&with_original_language=ko&certification_country=KR&certification=19&vote_count.gte=40&sort_by=vote_average.desc&language=en-US&page=${page}`
        ),
      });
      break;
    case 'anime-ecchi-tv':
      requests.push(
        {
          mediaType: 'tv',
          requireExplicit: true,
          promise: tmdbFetch<any>(
            `/search/tv?query=ecchi&include_adult=true&language=en-US&page=${page}`
          ),
        },
        {
          mediaType: 'tv',
          requireExplicit: true,
          promise: tmdbFetch<any>(
            `/search/tv?query=hentai&include_adult=true&language=en-US&page=${page}`
          ),
        }
      );
      break;
    case 'anime-18':
    case 'anime-r18-films':
      requests.push({
        mediaType: 'movie',
        promise: tmdbFetch<any>(
          `/discover/movie?include_adult=true&with_original_language=ja&with_genres=16&certification_country=JP&certification=R18%2B&sort_by=popularity.desc&language=en-US&page=${page}`
        ),
      });
      break;
    case 'anime-hentai':
      requests.push(
        {
          mediaType: 'movie',
          requireExplicit: true,
          promise: tmdbFetch<any>(
            `/search/movie?query=hentai&include_adult=true&language=en-US&page=${page}`
          ),
        },
        {
          mediaType: 'movie',
          requireExplicit: true,
          promise: tmdbFetch<any>(
            `/search/movie?query=ecchi&include_adult=true&language=en-US&page=${page}`
          ),
        }
      );
      break;
    case 'anime-r18-classics':
      requests.push({
        mediaType: 'movie',
        promise: tmdbFetch<any>(
          `/discover/movie?include_adult=true&with_original_language=ja&with_genres=16&certification_country=JP&certification=R18%2B&sort_by=vote_count.desc&language=en-US&page=${page}`
        ),
      });
      break;
  }

  const settled = await Promise.allSettled(requests.map((r) => r.promise));
  const seen = new Set<string>();
  const collected: ContentItem[] = [];

  settled.forEach((res, idx) => {
    if (res.status !== 'fulfilled') return;
    const reqMeta = requests[idx];
    const rawList: any[] = res.value?.results || [];

    for (const raw of rawList) {
      const mediaType = inferMediaType(raw, reqMeta.mediaType);
      if (!mediaType || !raw.poster_path) continue;
      if (reqMeta.requireExplicit && !isExplicitAdultMetadata(raw)) continue;

      if (scope === 'kdrama' && raw.original_language !== 'ko') continue;
      if (scope === 'anime') {
        const genres: number[] = raw.genre_ids || [];
        if (raw.original_language !== 'ja' || !genres.includes(16)) continue;
      }

      const key = `${mediaType}:${raw.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push(mapContentItem(raw, mediaType));
    }
  });

  return collected;
};

/**
 * Developer-only category query for NSFW quick pills and NsfwCategoryModal.
 * Strictly returns [] unless a verified developer session is active.
 */
export const getNsfwCategoryContent = async (
  categoryId: string,
  scope: 'all' | 'kdrama' | 'anime' = 'all',
  page = 1
): Promise<ContentItem[]> => {
  if (!isDeveloperNsfwUnlocked() || isNsfwFilterEnabled() || !categoryId || categoryId === 'all') {
    return [];
  }

  if (isAniListCategorySupported(categoryId)) {
    const aniItems = await fetchAniListNsfwCategory(categoryId, page, 20);
    if (aniItems.length > 0) return aniItems;
  }

  type TaggedReq = {
    promise: Promise<any>;
    mediaType?: 'movie' | 'tv';
    requireExplicit?: boolean;
    strictScope?: 'all' | 'kdrama' | 'anime';
  };
  const requests: TaggedReq[] = [];

  const def = NSFW_CATEGORY_BY_ID[categoryId];
  if (def) {
    if (def.discover) {
      const d = def.discover;
      const params = new URLSearchParams({
        include_adult: 'true',
        sort_by: d.sortBy ?? 'popularity.desc',
        language: 'en-US',
        page: String(page),
      });
      if (d.genres) params.set('with_genres', d.genres);
      if (d.keywords) params.set('with_keywords', d.keywords);
      if (d.language) params.set('with_original_language', d.language);
      if (d.certCountry && d.cert) {
        params.set('certification_country', d.certCountry);
        params.set('certification', d.cert);
      }
      if (d.maxReleaseDate) params.set('primary_release_date.lte', d.maxReleaseDate);
      if (d.minVotes) params.set('vote_count.gte', String(d.minVotes));
      if (d.maxVotes) params.set('vote_count.lte', String(d.maxVotes));
      if (d.minVoteAvg) params.set('vote_average.gte', String(d.minVoteAvg));

      requests.push({
        mediaType: d.media,
        strictScope: def.strictScope,
        promise: tmdbFetch<any>(`/discover/${d.media}?${params.toString()}`),
      });
    }
    if (def.queries && def.queries.length > 0) {
      const searchEndpoint =
        def.discover?.media === 'tv' ? '/search/tv' : '/search/multi';
      for (const q of def.queries) {
        requests.push({
          mediaType: def.discover?.media,
          requireExplicit: def.requireExplicit,
          strictScope: def.strictScope,
          promise: tmdbFetch<any>(
            `${searchEndpoint}?query=${encodeURIComponent(q)}&include_adult=true&language=en-US&page=${page}`
          ),
        });
      }
    }
  } else {
    switch (categoryId) {
      case 'sex':
        requests.push(
          {
            requireExplicit: true,
            promise: tmdbFetch<any>(
              `/search/multi?query=sex&include_adult=true&language=en-US&page=${page}`
            ),
          },
          {
            requireExplicit: true,
            promise: tmdbFetch<any>(
              `/search/multi?query=sexual&include_adult=true&language=en-US&page=${page}`
            ),
          }
        );
        break;
      case 'erotic':
        requests.push(
          {
            requireExplicit: true,
            promise: tmdbFetch<any>(
              `/search/multi?query=erotic&include_adult=true&language=en-US&page=${page}`
            ),
          },
          {
            requireExplicit: true,
            promise: tmdbFetch<any>(
              `/search/multi?query=erotica&include_adult=true&language=en-US&page=${page}`
            ),
          }
        );
        break;
      case 'uncensored':
        return getNsfwCategoryContent('uncensored-cinema', scope, page);
      case '18plus':
        if (scope === 'kdrama') return getNsfwDiscoveryCatalog('kdrama', page, 'ko-19-popular');
        if (scope === 'anime') return getNsfwDiscoveryCatalog('anime', page, 'anime-r18-films');
        return getNsfwDiscoveryCatalog('all', page, 'worldwide-r18');
      default:
        return [];
    }
  }

  const settled = await Promise.allSettled(requests.map((r) => r.promise));
  const seen = new Set<string>();
  const collected: ContentItem[] = [];

  settled.forEach((res, idx) => {
    if (res.status !== 'fulfilled') return;
    const reqMeta = requests[idx];
    const rawList: any[] = res.value?.results || [];
    for (const raw of rawList) {
      const mediaType = inferMediaType(raw, reqMeta.mediaType);
      if (!mediaType || !raw.poster_path) continue;
      if (reqMeta.requireExplicit && !isExplicitAdultMetadata(raw)) continue;

      if (reqMeta.strictScope === 'kdrama' && raw.original_language !== 'ko') continue;
      if (reqMeta.strictScope === 'anime') {
        const genres: number[] = raw.genre_ids || [];
        if (raw.original_language !== 'ja' || !genres.includes(16)) continue;
      }

      const key = `${mediaType}:${raw.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push(mapContentItem(raw, mediaType));
    }
  });

  if (collected.length < 4 && (scope === 'anime' || def?.strictScope === 'anime')) {
    const r18Fallback = await getNsfwDiscoveryCatalog('anime', page, 'anime-r18-films').catch(
      () => [] as ContentItem[]
    );
    for (const item of r18Fallback) {
      const key = `${item.media_type}:${item.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        collected.push(item);
      }
    }
  }

  return collected;
};

/** Resolve an AniList item to its matching TMDB ID/media_type when available */
export const resolveTmdbMatchForAnime = async (
  title: string,
  nativeTitle?: string,
  preferredMediaType: 'movie' | 'tv' = 'tv'
): Promise<{ id: number; media_type: 'movie' | 'tv' } | null> => {
  const queries = [title, nativeTitle].filter(
    (q): q is string => typeof q === 'string' && q.trim().length >= 2
  );
  for (const q of queries) {
    try {
      const data = await tmdbFetch<any>(
        `/search/multi?query=${encodeURIComponent(q.trim())}&${getTmdbIncludeAdultParam()}&language=en-US&page=1`
      );
      const rawList: any[] = data?.results || [];
      const jaAnim = rawList.find(
        (r) =>
          (r.media_type === 'movie' || r.media_type === 'tv') &&
          r.original_language === 'ja' &&
          Array.isArray(r.genre_ids) &&
          r.genre_ids.includes(16)
      );
      if (jaAnim) {
        return { id: jaAnim.id, media_type: jaAnim.media_type };
      }
      const sameType = rawList.find((r) => r.media_type === preferredMediaType);
      if (sameType) {
        return { id: sameType.id, media_type: sameType.media_type };
      }
    } catch {
      // Try next query variant
    }
  }
  return null;
};

/** Fetch person details (actor/director bio, birthday, photo) */
export const getPersonDetails = async (personId: number): Promise<PersonDetails> => {
  const data = await tmdbFetch<any>(`/person/${personId}?language=en-US`);
  return {
    id: data.id,
    name: data.name || 'Unknown',
    biography: data.biography || '',
    birthday: data.birthday ?? null,
    deathday: data.deathday ?? null,
    place_of_birth: data.place_of_birth ?? null,
    known_for_department: data.known_for_department || 'Acting',
    profile_path: data.profile_path ?? null,
    popularity: data.popularity || 0,
  };
};

/** Fetch movies & TV shows a person has worked in */
export const getPersonCredits = async (personId: number): Promise<PersonCreditItem[]> => {
  const data = await tmdbFetch<any>(`/person/${personId}/combined_credits?language=en-US`);

  const rawList: any[] = [...(data.cast || []), ...(data.crew || [])];
  const byKey = new Map<string, PersonCreditItem>();

  for (const raw of rawList) {
    if (raw.media_type !== 'movie' && raw.media_type !== 'tv') continue;
    if (!isAllowedFeedItem(raw)) continue;
    const key = `${raw.media_type}-${raw.id}`;
    const role = raw.character || raw.job || '';

    const existing = byKey.get(key);
    if (existing) {
      if (role && !existing.creditRole?.includes(role)) {
        existing.creditRole = existing.creditRole ? `${existing.creditRole}, ${role}` : role;
      }
      continue;
    }

    const base = mapContentItem(raw, raw.media_type);
    byKey.set(key, {
      ...base,
      character: raw.character || undefined,
      department: raw.department || undefined,
      creditRole: role || undefined,
    });
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const scoreA = (a.vote_count || 0) * 0.6 + (a.vote_average || 0) * 10;
    const scoreB = (b.vote_count || 0) * 0.6 + (b.vote_average || 0) * 10;
    return scoreB - scoreA;
  });
};

/** Fetch TMDB collaborative recommendations for a single movie or TV show */
export const getRecommendationsForItem = async (
  contentId: number,
  mediaType: 'movie' | 'tv',
  scope: 'all' | 'kdrama' | 'anime' = 'all',
  page = 1
): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/${mediaType}/${contentId}/recommendations?${getTmdbIncludeAdultParam()}&language=en-US&page=${page}`
  );
  return (data.results || [])
    .filter((item: any) => {
      if (scope === 'kdrama') return isKoreanContentMetadata(item);
      if (scope === 'anime') return isValidAnimeMetadata(item);
      return isAllowedFeedItem(item);
    })
    .slice(0, 16)
    .map((item: any) => mapContentItem(item, mediaType));
};

/** Multi-parameter hybrid recommendation engine combining collaborative anchors, content similarity, continuous genre weights, genre-pair synergy, negative/dismissal penalties, language & format affinity, Gaussian era matching, Bayesian quality confidence, search intent, cold-start diversity fallback, impression freshness, and MMR diversity reranking */
export const getPersonalizedRecommendations = async ({
  anchorItems,
  favoriteGenres,
  genreWeights = {},
  topGenrePairs = [],
  dislikedGenreWeights = {},
  preferredLanguages = [],
  tvRatio = 0.5,
  preferredMinYear,
  preferredEraYear,
  avgPreferredVote,
  avgPreferredPopularity,
  recentSearchQueries = [],
  excludeKeys = [],
  viewedKeys = [],
  shownHistory = {},
  rotationSeed = 1,
  referenceNowMs = 0,
  mediaFilter = 'all',
  scope = 'all',
}: {
  anchorItems: ContentItem[];
  favoriteGenres: number[];
  genreWeights?: Record<number, number>;
  topGenrePairs?: [number, number][];
  dislikedGenreWeights?: Record<number, number>;
  preferredLanguages?: string[];
  tvRatio?: number;
  preferredMinYear?: number;
  preferredEraYear?: number;
  avgPreferredVote?: number;
  avgPreferredPopularity?: number;
  recentSearchQueries?: string[];
  excludeKeys?: string[];
  viewedKeys?: string[];
  shownHistory?: Record<string, ImpressionEntry>;
  rotationSeed?: number;
  referenceNowMs?: number;
  mediaFilter?: 'all' | 'movie' | 'tv';
  scope?: 'all' | 'kdrama' | 'anime';
}): Promise<ContentItem[]> => {
  const excluded = new Set(excludeKeys);
  const viewed = new Set(viewedKeys);
  const taggedRequests: { weight: number; promise: Promise<ContentItem[]> }[] = [];

  const discoveryPage = getRotatedPage(`rec-discover-${scope}`, rotationSeed, 3);
  const gemPage = getRotatedPage(`rec-gem-${scope}`, rotationSeed + 1, 3);
  const certFilter = isNsfwFilterEnabled()
    ? '&certification_country=US&certification.lte=R'
    : '';

  // 1. Collaborative recommendations from top 3 anchors
  const anchorWeights = [1.65, 1.35, 1.15];
  anchorItems.slice(0, 3).forEach((seed, idx) => {
    taggedRequests.push({
      weight: anchorWeights[idx] ?? 1.1,
      promise: getRecommendationsForItem(seed.id, seed.media_type, scope),
    });
  });

  // 2. Content similarity on top 2 anchors
  anchorItems.slice(0, 2).forEach((seed, idx) => {
    taggedRequests.push({
      weight: idx === 0 ? 1.25 : 1.0,
      promise: getSimilarContent(seed.id, seed.media_type),
    });
  });

  // 3. Domain-scoped or global weighted genre + era + quality discovery (rotated across sessions)
  const yearFilterMovie = preferredMinYear ? `&primary_release_date.gte=${preferredMinYear}-01-01` : '';
  const yearFilterTv = preferredMinYear ? `&first_air_date.gte=${preferredMinYear}-01-01` : '';
  const dynamicVoteFloor =
    typeof avgPreferredVote === 'number' && avgPreferredVote > 0
      ? Math.max(6.2, Math.min(7.5, avgPreferredVote - 0.6)).toFixed(1)
      : '6.6';

  if (scope === 'kdrama') {
    const koGenres = favoriteGenres.length > 0 ? favoriteGenres.slice(0, 3).join('|') : '18|10749|80';
    taggedRequests.push({
      weight: 1.3,
      promise: tmdbFetch<any>(
        `/discover/tv?with_original_language=ko&with_genres=${encodeURIComponent(koGenres)}&vote_average.gte=${dynamicVoteFloor}&vote_count.gte=25${yearFilterTv}&${getTmdbIncludeAdultParam()}&sort_by=popularity.desc&language=en-US&page=${discoveryPage}`
      ).then((d) =>
        (d.results || [])
          .filter((item: any) => isKoreanContentMetadata(item))
          .slice(0, 14)
          .map((item: any) => mapContentItem(item, 'tv'))
      ),
    });
    taggedRequests.push({
      weight: 1.1,
      promise: getKDramaHiddenGems(gemPage),
    });
    taggedRequests.push({
      weight: 1.0,
      promise: getKoreanMovies(discoveryPage),
    });
  } else if (scope === 'anime') {
    const nonAnimGenres = favoriteGenres.filter((g) => g !== 16);
    taggedRequests.push({
      weight: 1.3,
      promise:
        nonAnimGenres.length > 0
          ? fetchAniListAnimeFeed('genre', discoveryPage, nonAnimGenres[0])
          : fetchAniListAnimeFeed('popular', discoveryPage),
    });
    taggedRequests.push({
      weight: 1.1,
      promise: getAnimeHiddenGems(gemPage),
    });
    taggedRequests.push({
      weight: 1.0,
      promise: fetchAniListAnimeFeed('movies', discoveryPage),
    });
  } else if (favoriteGenres.length > 0) {
    const genreParam = encodeURIComponent(favoriteGenres.slice(0, 3).join('|'));
    if (mediaFilter !== 'tv' && tvRatio < 0.85) {
      taggedRequests.push({
        weight: 1.1 + (1 - tvRatio) * 0.25,
        promise: tmdbFetch<any>(
          `/discover/movie?with_genres=${genreParam}&vote_average.gte=${dynamicVoteFloor}&vote_count.gte=180${yearFilterMovie}&${getTmdbIncludeAdultParam()}&sort_by=popularity.desc&language=en-US&page=${discoveryPage}`
        ).then((d) =>
          (d.results || [])
            .filter((item: any) => isAllowedFeedItem(item))
            .slice(0, 12)
            .map((item: any) => mapContentItem(item, 'movie'))
        ),
      });
    }
    if (mediaFilter !== 'movie' && tvRatio > 0.15) {
      taggedRequests.push({
        weight: 1.1 + tvRatio * 0.25,
        promise: tmdbFetch<any>(
          `/discover/tv?with_genres=${genreParam}&vote_average.gte=${dynamicVoteFloor}&vote_count.gte=120${yearFilterTv}&${getTmdbIncludeAdultParam()}&sort_by=popularity.desc&language=en-US&page=${discoveryPage}`
        ).then((d) =>
          (d.results || [])
            .filter((item: any) => isAllowedFeedItem(item))
            .slice(0, 12)
            .map((item: any) => mapContentItem(item, 'tv'))
        ),
      });
    }

    // 4. Genre-pair synergy discovery (AND combination on strongest co-occurring genres)
    if (topGenrePairs[0]) {
      const pairParam = encodeURIComponent(`${topGenrePairs[0][0]},${topGenrePairs[0][1]}`);
      const pairMedia = mediaFilter !== 'all' ? mediaFilter : tvRatio >= 0.5 ? 'tv' : 'movie';
      const pairYearFilter = pairMedia === 'movie' ? yearFilterMovie : yearFilterTv;
      taggedRequests.push({
        weight: 1.2,
        promise: tmdbFetch<any>(
          `/discover/${pairMedia}?with_genres=${pairParam}&vote_average.gte=6.6&vote_count.gte=80${pairYearFilter}&${getTmdbIncludeAdultParam()}&sort_by=popularity.desc&language=en-US&page=1`
        ).then((d) =>
          (d.results || [])
            .filter((item: any) => isAllowedFeedItem(item))
            .slice(0, 10)
            .map((item: any) => mapContentItem(item, pairMedia))
        ),
      });
    }
  }

  // 5. Language-focused discovery (for global Home feed across top non-English languages)
  const nonEnLangs = preferredLanguages.filter((l) => l && l !== 'en').slice(0, 2);
  if (scope === 'all' && nonEnLangs.length > 0) {
    nonEnLangs.forEach((lang, idx) => {
      const langParam = encodeURIComponent(lang);
      const langWeight = idx === 0 ? 1.2 : 0.95;
      if (mediaFilter !== 'movie') {
        taggedRequests.push({
          weight: langWeight,
          promise: tmdbFetch<any>(
            `/discover/tv?with_original_language=${langParam}&vote_average.gte=6.5&vote_count.gte=50&${getTmdbIncludeAdultParam()}&sort_by=popularity.desc&language=en-US&page=${discoveryPage}`
          ).then((d) =>
            (d.results || [])
              .filter((item: any) => isAllowedFeedItem(item))
              .slice(0, 10)
              .map((item: any) => mapContentItem(item, 'tv'))
          ),
        });
      }
      if (mediaFilter !== 'tv') {
        taggedRequests.push({
          weight: langWeight - 0.1,
          promise: tmdbFetch<any>(
            `/discover/movie?with_original_language=${langParam}&vote_average.gte=6.5&vote_count.gte=80&${getTmdbIncludeAdultParam()}&sort_by=popularity.desc&language=en-US&page=${discoveryPage}`
          ).then((d) =>
            (d.results || [])
              .filter((item: any) => isAllowedFeedItem(item))
              .slice(0, 10)
              .map((item: any) => mapContentItem(item, 'movie'))
          ),
        });
      }
    });
  }

  // 6. High-rating / hidden-gem discovery for quality-sensitive profiles or cold start
  if (scope === 'all' && (anchorItems.length === 0 || (typeof avgPreferredVote === 'number' && avgPreferredVote >= 7.3))) {
    taggedRequests.push({
      weight: 1.05,
      promise: getHiddenGems(mediaFilter, gemPage),
    });
  }

  // 7. Recent search intent signal (top 2 recent queries)
  recentSearchQueries.slice(0, 2).forEach((query, idx) => {
    taggedRequests.push({
      weight: idx === 0 ? 1.15 : 0.85,
      promise: searchContent(query, 1).then((res) => res.items.slice(0, 8)),
    });
  });

  // Cold-start enrichment when user has zero/minimal signals
  if (anchorItems.length === 0 && scope === 'all') {
    taggedRequests.push(
      { weight: 1.25, promise: getTrending('day', 1) },
      { weight: 1.1, promise: getPopularMovies(discoveryPage) },
      { weight: 1.1, promise: getPopularSeries(discoveryPage) },
      { weight: 1.05, promise: getDiscoverSomethingNew({ mediaFilter, page: gemPage }) }
    );
  } else if (anchorItems.length === 0 && scope === 'kdrama') {
    taggedRequests.push({ weight: 1.25, promise: getTrendingKDramas(1) });
  } else if (anchorItems.length === 0 && scope === 'anime') {
    taggedRequests.push(
      { weight: 1.25, promise: getTrendingAnime(1) },
      { weight: 1.0, promise: getAnimeClassicEra(gemPage) }
    );
  }

  // Developer-only NSFW-Only mode enrichment: inject adult/18+ candidates so
  // "Recommended for You" remains personalized while prioritizing NSFW content.
  if (isNsfwOnlyMode()) {
    if (scope === 'all') {
      taggedRequests.push(
        { weight: 1.55, promise: getNsfwDiscoveryCatalog('all', discoveryPage, 'worldwide-r18') },
        { weight: 1.45, promise: getNsfwDiscoveryCatalog('all', discoveryPage, 'erotic-romance') },
        { weight: 1.35, promise: getNsfwDiscoveryCatalog('all', discoveryPage, 'adult-series') }
      );
    } else if (scope === 'kdrama') {
      taggedRequests.push(
        { weight: 1.55, promise: getNsfwDiscoveryCatalog('kdrama', discoveryPage, 'ko-19-popular') },
        { weight: 1.45, promise: getNsfwDiscoveryCatalog('kdrama', discoveryPage, 'ko-19-romance') }
      );
    } else if (scope === 'anime') {
      taggedRequests.push(
        { weight: 1.55, promise: getNsfwDiscoveryCatalog('anime', discoveryPage, 'anime-ecchi-tv') },
        { weight: 1.45, promise: getNsfwDiscoveryCatalog('anime', discoveryPage, 'anime-r18-films') }
      );
    }
  }

  if (taggedRequests.length === 0) {
    const trending = await getTrending('week');
    return mediaFilter === 'all'
      ? trending
      : trending.filter((i) => i.media_type === mediaFilter);
  }

  const settled = await Promise.allSettled(taggedRequests.map((r) => r.promise));
  const scoreMap = new Map<string, { item: ContentItem; score: number }>();
  const currentYear = new Date().getFullYear();
  const hasContinuousWeights = Object.keys(genreWeights).length > 0;

  settled.forEach((res, sourceIdx) => {
    if (res.status !== 'fulfilled') return;
    const sourceWeight = taggedRequests[sourceIdx].weight;

    res.value.forEach((item, rank) => {
      if (!isAllowedFeedItem(item)) return;
      if (mediaFilter !== 'all' && item.media_type !== mediaFilter) return;
      if (scope === 'kdrama' && !isKoreanContentMetadata(item)) return;
      if (scope === 'anime' && !isValidAnimeMetadata(item)) return;
      const key = `${item.media_type}:${item.id}`;
      if (excluded.has(key)) return;

      const genres = item.genre_ids || [];

      // Continuous weighted genre affinity + positional fallback
      let genreBonus = 0;
      if (hasContinuousWeights) {
        for (const gid of genres) {
          genreBonus += (genreWeights[gid] ?? 0) * 5.2;
        }
        genreBonus = Math.min(12.5, genreBonus);
      } else {
        if (favoriteGenres[0] && genres.includes(favoriteGenres[0])) genreBonus += 4.5;
        if (favoriteGenres[1] && genres.includes(favoriteGenres[1])) genreBonus += 3.0;
        if (favoriteGenres[2] && genres.includes(favoriteGenres[2])) genreBonus += 2.0;
      }

      // Genre-pair synergy bonus
      let synergyBonus = 0;
      for (const [gA, gB] of topGenrePairs) {
        if (genres.includes(gA) && genres.includes(gB)) {
          synergyBonus += 3.5;
        }
      }

      // Negative / dismissed genre penalty
      let negativePenalty = 0;
      for (const gid of genres) {
        if (dislikedGenreWeights[gid]) {
          negativePenalty += dislikedGenreWeights[gid] * 3.8;
        }
      }
      negativePenalty = Math.min(7.5, negativePenalty);

      // Language affinity
      const langBonus =
        item.original_language === preferredLanguages[0]
          ? 4.2
          : item.original_language === preferredLanguages[1]
            ? 2.2
            : item.original_language === preferredLanguages[2]
              ? 1.0
              : 0;

      // Format ratio alignment
      const formatBonus =
        item.media_type === 'tv' ? (tvRatio - 0.5) * 4.5 : (0.5 - tvRatio) * 4.5;

      // Gaussian era match + recency freshness
      const dateStr = item.media_type === 'movie' ? item.release_date : item.first_air_date;
      const relYear = dateStr ? parseInt(dateStr.split('-')[0], 10) : NaN;
      let eraBonus = 0;
      let freshnessBonus = 0;
      if (Number.isFinite(relYear)) {
        if (preferredEraYear) {
          const diff = relYear - preferredEraYear;
          eraBonus += 2.8 * Math.exp(-(diff * diff) / 128);
        } else if (preferredMinYear && relYear >= preferredMinYear) {
          eraBonus += 1.5;
        }
        if (currentYear - relYear <= 2) {
          freshnessBonus = 1.3;
        }
      }

      // Bayesian quality confidence (vote_average weighted against vote_count prior)
      const votes = Math.max(0, item.vote_count || 0);
      const rawVote = Math.max(0, item.vote_average || 0);
      const bayesianVote =
        votes > 0 ? (votes / (votes + 50)) * rawVote + (50 / (votes + 50)) * 6.5 : 5.8;
      const qualityBonus = bayesianVote * 0.9;

      // Popularity calibration
      const logPop = Math.log10(Math.max(1, item.popularity || 1));
      let popularityBonus = Math.min(2.6, logPop * 0.75);
      if (typeof avgPreferredPopularity === 'number' && avgPreferredPopularity > 0) {
        const popDiff = Math.abs(logPop - avgPreferredPopularity);
        popularityBonus += Math.max(0, 1.2 - popDiff * 0.45);
      }

      const viewedPenalty = viewed.has(key) ? -9.0 : 0;
      const impressionPenalty =
        getImpressionPenalty(shownHistory[key], referenceNowMs) * 0.45;
      const sessionTie = ((hashString(`${rotationSeed}:${scope}:${key}`) % 1000) / 1000) * 2.4;

      const itemScore =
        sourceWeight * Math.max(2, 22 - rank * 0.65) +
        genreBonus +
        synergyBonus -
        negativePenalty +
        langBonus +
        formatBonus +
        eraBonus +
        freshnessBonus +
        qualityBonus +
        popularityBonus +
        viewedPenalty -
        impressionPenalty +
        sessionTie;

      const prev = scoreMap.get(key);
      if (prev) {
        // Multi-source consensus boost
        prev.score += itemScore * 0.55 + 4.5;
      } else {
        scoreMap.set(key, { item, score: itemScore });
      }
    });
  });

  // 8. MMR-lite Diversity Reranking (balances top relevance with genre/era variety)
  const pool = Array.from(scoreMap.values()).sort((a, b) => b.score - a.score);
  const selected: ContentItem[] = [];
  const genreClusterCounts = new Map<string, number>();

  while (pool.length > 0 && selected.length < 20) {
    let bestIdx = 0;
    let bestAdjusted = -Infinity;

    const scanLimit = Math.min(pool.length, 45);
    for (let i = 0; i < scanLimit; i += 1) {
      const candidate = pool[i];
      const primaryGenre = candidate.item.genre_ids?.[0] ?? 0;
      const clusterKey = `${candidate.item.media_type}:${candidate.item.original_language}:${primaryGenre}`;
      const priorCount = genreClusterCounts.get(clusterKey) ?? 0;
      const diversityPenalty = priorCount * 2.2;
      const adjusted = candidate.score - diversityPenalty;
      if (adjusted > bestAdjusted) {
        bestAdjusted = adjusted;
        bestIdx = i;
      }
    }

    const [picked] = pool.splice(bestIdx, 1);
    selected.push(picked.item);
    const pickedCluster = `${picked.item.media_type}:${picked.item.original_language}:${picked.item.genre_ids?.[0] ?? 0}`;
    genreClusterCounts.set(pickedCluster, (genreClusterCounts.get(pickedCluster) ?? 0) + 1);
  }

  return selected;
};
