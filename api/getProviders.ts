// TMDB API token
const TMDB_API_TOKEN =
  'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiIyYzNhNGNhMTAwZGFiMjVjYjQ4YmFjNDgxMGRlYjhlZCIsIm5iZiI6MTc3NjkyMTA1Ny43Nywic3ViIjoiNjllOWE5ZTFiNTA1YjFkZTMwNmIxZWQ0Iiwic2NvcGVzIjpbImFwaV9yZWFkIl0sInZlcnNpb24iOjF9.J6m4KIpfPKa9QfjEB-pEZd-Gpv2RZ7ItFcop5LSNurg';

// api.tmdb.org works reliably when api.themoviedb.org is DNS-blocked by ISPs; fall back to themoviedb.org if needed.
const TMDB_HOSTS = ['https://api.tmdb.org/3', 'https://api.themoviedb.org/3'] as const;
let preferredHostIndex = 0;

export const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';

export const getImageUrl = (
  path?: string | null,
  size: 'w200' | 'w300' | 'w342' | 'w500' | 'w780' | 'original' = 'w342'
): string | undefined => {
  if (!path) return undefined;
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
  backdrop_path?: string | null;
  release_date?: string;
  vote_average: number;
  vote_count: number;
  genre_ids: number[];
  media_type: 'movie' | 'tv';
  first_air_date?: string;
  name?: string;
  original_language?: string;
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
  const primaryIdx = preferredHostIndex;
  const fallbackIdx = primaryIdx === 0 ? 1 : 0;

  try {
    return await fetchFromHost<T>(TMDB_HOSTS[primaryIdx], path);
  } catch (error) {
    // Only retry on network/timeout errors, not explicit 4xx/5xx API errors
    if (error instanceof APIError && error.statusCode) {
      throw error;
    }

    try {
      const data = await fetchFromHost<T>(TMDB_HOSTS[fallbackIdx], path);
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
    `/discover/${mediaType}?watch_region=US&with_watch_providers=${providerId}&language=en-US&page=${page}`
  );

  return {
    items: (data.results || []).map((item: any) => mapContentItem(item, mediaType)),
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

/** Search for movies and TV shows by query */
export const searchContent = async (
  query: string,
  page = 1
): Promise<{ items: ContentItem[]; totalPages: number; totalResults: number }> => {
  if (!query.trim()) {
    return { items: [], totalPages: 0, totalResults: 0 };
  }

  const data = await tmdbFetch<any>(
    `/search/multi?query=${encodeURIComponent(query)}&include_adult=false&language=en-US&page=${page}`
  );

  const items: ContentItem[] = (data.results || [])
    .filter(
      (item: any) =>
        (item.media_type === 'movie' || item.media_type === 'tv') &&
        item.adult !== true &&
        !NSFW_ANIME_REGEX.test(
          `${item.title || ''} ${item.name || ''} ${item.original_title || ''} ${item.overview || ''}`
        )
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
  currentPage: number
): Promise<{ items: ContentItem[]; hasMore: boolean }> => {
  const result = await searchContent(query, currentPage + 1);
  return {
    items: result.items,
    hasMore: result.totalPages > currentPage + 1,
  };
};

/** Fetch trending movies and TV shows */
export const getTrending = async (timeWindow: 'day' | 'week' = 'week'): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(`/trending/all/${timeWindow}?language=en-US`);
  return (data.results || [])
    .filter((item: any) => item.media_type === 'movie' || item.media_type === 'tv')
    .map((item: any) => mapContentItem(item, item.media_type));
};

/** Fetch top 10 content on Netflix (Movies + Series blend or Movies) */
export const getNetflixTop10 = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    '/discover/movie?with_watch_providers=8&watch_region=US&sort_by=popularity.desc&language=en-US&page=1'
  );
  return (data.results || [])
    .slice(0, 10)
    .map((item: any) => mapContentItem(item, 'movie'));
};

/** Fetch top 10 TV series on Netflix */
export const getNetflixTop10Series = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    '/discover/tv?with_watch_providers=8&watch_region=US&sort_by=popularity.desc&language=en-US&page=1'
  );
  return (data.results || [])
    .slice(0, 10)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch new releases (movies from last 30 days) */
export const getNewReleases = async (): Promise<ContentItem[]> => {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const dateStr = thirtyDaysAgo.toISOString().split('T')[0];

  const data = await tmdbFetch<any>(
    `/discover/movie?primary_release_date.gte=${dateStr}&sort_by=popularity.desc&language=en-US&page=1`
  );
  return (data.results || [])
    .slice(0, 15)
    .map((item: any) => mapContentItem(item, 'movie'));
};

/** Fetch trending K-Dramas this week */
export const getTrendingKDramas = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>('/trending/tv/week?language=en-US');
  let filtered = (data.results || []).filter((item: any) => item.original_language === 'ko');

  if (filtered.length < 10) {
    const popularData = await tmdbFetch<any>(
      '/discover/tv?with_original_language=ko&sort_by=popularity.desc&language=en-US&page=1'
    );
    const seen = new Set(filtered.map((f: any) => f.id));
    const supplement = (popularData.results || []).filter((item: any) => !seen.has(item.id));
    filtered = [...filtered, ...supplement];
  }

  return filtered.slice(0, 10).map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch new K-Drama releases */
export const getNewKDramaReleases = async (): Promise<ContentItem[]> => {
  const sixtyDaysAgo = new Date();
  sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);
  const dateStr = sixtyDaysAgo.toISOString().split('T')[0];

  const data = await tmdbFetch<any>(
    `/discover/tv?with_original_language=ko&first_air_date.gte=${dateStr}&sort_by=popularity.desc&language=en-US&page=1`
  );
  return (data.results || [])
    .slice(0, 12)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch popular K-Dramas */
export const getPopularKDramas = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    '/discover/tv?with_original_language=ko&sort_by=popularity.desc&language=en-US&page=1'
  );
  return (data.results || [])
    .slice(0, 12)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch top K-Dramas in India */
export const getTopKDramasInIndia = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    '/discover/tv?with_original_language=ko&region=IN&sort_by=popularity.desc&language=en-US&page=1'
  );
  return (data.results || [])
    .slice(0, 10)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch top K-Dramas */
export const getTopKDramas = getPopularKDramas;

const NSFW_ANIME_REGEX =
  /\b(hentai|ecchi|erotica|erotic|porn|porno|pornography|xxx|nsfw|softcore|hardcore|uncensored|adult\s*video|nc-17|18\+|stripper|brothel|sexually\s+explicit|fetish|bdsm|nudity)\b/i;

function isSafeAnimeRaw(raw: any): boolean {
  if (!raw || raw.adult === true) return false;
  if (!raw.poster_path) return false;
  const text = `${raw.title || ''} ${raw.name || ''} ${raw.original_title || ''} ${raw.original_name || ''} ${raw.overview || ''}`;
  if (NSFW_ANIME_REGEX.test(text)) return false;
  if ((raw.vote_count ?? 0) < 10 && (!raw.overview || raw.overview.trim().length < 15)) {
    return false;
  }
  return true;
}

/** Fetch trending Anime this week (SFW filtered) */
export const getTrendingAnime = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>('/trending/tv/week?language=en-US&include_adult=false');
  const trending: ContentItem[] = (data.results || [])
    .filter(
      (item: any) =>
        item.original_language === 'ja' && item.genre_ids?.includes(16) && isSafeAnimeRaw(item)
    )
    .map((item: any) => mapContentItem(item, 'tv'));

  if (trending.length >= 10) return trending.slice(0, 10);

  const fallback = await tmdbFetch<any>(
    '/discover/tv?with_original_language=ja&with_genres=16&without_genres=10763,10764,10767&include_adult=false&sort_by=popularity.desc&language=en-US&page=1'
  );
  const seen = new Set(trending.map((item: ContentItem) => item.id));
  const extra: ContentItem[] = (fallback.results || [])
    .filter((item: any) => !seen.has(item.id) && isSafeAnimeRaw(item))
    .map((item: any) => mapContentItem(item, 'tv'));
  return [...trending, ...extra].slice(0, 10);
};

/** Fetch new Anime releases (SFW filtered) */
export const getNewAnimeReleases = async (): Promise<ContentItem[]> => {
  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
  const dateStr = ninetyDaysAgo.toISOString().split('T')[0];

  const data = await tmdbFetch<any>(
    `/discover/tv?with_original_language=ja&with_genres=16&without_genres=10763,10764,10767&first_air_date.gte=${dateStr}&include_adult=false&sort_by=popularity.desc&language=en-US&page=1`
  );
  return (data.results || [])
    .filter(isSafeAnimeRaw)
    .slice(0, 12)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch popular Anime (SFW filtered) */
export const getPopularAnime = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    '/discover/tv?with_original_language=ja&with_genres=16&without_genres=10763,10764,10767&include_adult=false&sort_by=popularity.desc&language=en-US&page=1'
  );
  return (data.results || [])
    .filter(isSafeAnimeRaw)
    .slice(0, 12)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch top Anime in India (SFW filtered) */
export const getTopAnimeInIndia = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    '/discover/tv?with_original_language=ja&with_genres=16&without_genres=10763,10764,10767&region=IN&include_adult=false&sort_by=popularity.desc&language=en-US&page=1'
  );
  return (data.results || [])
    .filter(isSafeAnimeRaw)
    .slice(0, 10)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch SFW Anime Feature Films (capped at MPAA R to block 18+/NC-17 explicit films) */
export const getAnimeMovies = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    '/discover/movie?with_original_language=ja&with_genres=16&certification_country=US&certification.lte=R&include_adult=false&sort_by=popularity.desc&language=en-US&page=1'
  );
  return (data.results || [])
    .filter(isSafeAnimeRaw)
    .slice(0, 12)
    .map((item: any) => mapContentItem(item, 'movie'));
};

/** Fetch top Anime (SFW filtered) */
export const getTopAnime = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    '/discover/tv?with_original_language=ja&with_genres=16&without_genres=10763,10764,10767&include_adult=false&sort_by=popularity.desc&language=en-US&page=1'
  );
  return (data.results || [])
    .filter(isSafeAnimeRaw)
    .slice(0, 20)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch popular TV series */
export const getPopularSeries = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>('/tv/popular?language=en-US&page=1');
  return (data.results || [])
    .slice(0, 15)
    .map((item: any) => mapContentItem(item, 'tv'));
};

/** Fetch popular movies */
export const getPopularMovies = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>('/movie/popular?language=en-US&page=1');
  return (data.results || [])
    .slice(0, 15)
    .map((item: any) => mapContentItem(item, 'movie'));
};

/** Fetch top 10 content in India */
export const getTopInIndia = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>('/movie/popular?region=IN&language=en-US&page=1');
  return (data.results || [])
    .slice(0, 10)
    .map((item: any) => mapContentItem(item, 'movie'));
};

/** Fetch movie details (runtime, genres, backdrop) */
export const getMovieDetails = async (movieId: number): Promise<MovieDetails> => {
  const data = await tmdbFetch<any>(`/movie/${movieId}?language=en-US`);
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
  };
};

/** Fetch TV series details including seasons */
export const getTVSeriesDetails = async (seriesId: number): Promise<TVSeriesDetails> => {
  const data = await tmdbFetch<any>(`/tv/${seriesId}?language=en-US`);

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
  };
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
    `/${mediaType}/${contentId}/recommendations?language=en-US&page=1`
  );
  let results = (data.results || []).slice(0, 12);
  if (results.length === 0) {
    const similarData = await tmdbFetch<any>(
      `/${mediaType}/${contentId}/similar?language=en-US&page=1`
    );
    results = (similarData.results || []).slice(0, 12);
  }
  return results.map((item: any) => mapContentItem(item, mediaType));
};

/** Fetch content by genre ID */
export const getContentByGenre = async (
  genreId: number,
  mediaType: 'movie' | 'tv' = 'movie'
): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/discover/${mediaType}?with_genres=${genreId}&sort_by=popularity.desc&language=en-US&page=1`
  );
  return (data.results || [])
    .slice(0, 12)
    .map((item: any) => mapContentItem(item, mediaType));
};

/** Fetch K-Drama content filtered by genre ID (movies + TV) */
export const getKDramaContentByGenre = async (genreId: number): Promise<ContentItem[]> => {
  const [tvData, movieData] = await Promise.all([
    tmdbFetch<any>(
      `/discover/tv?with_original_language=ko&with_genres=${genreId}&sort_by=popularity.desc&language=en-US&page=1`
    ),
    tmdbFetch<any>(
      `/discover/movie?with_original_language=ko&with_genres=${genreId}&sort_by=popularity.desc&language=en-US&page=1`
    ),
  ]);

  const combined = [
    ...(tvData.results || []).map((item: any) => mapContentItem(item, 'tv')),
    ...(movieData.results || []).map((item: any) => mapContentItem(item, 'movie')),
  ];
  return deduplicateById(combined).slice(0, 12);
};

/** Fetch Anime content filtered by genre ID (SFW movies + TV) */
export const getAnimeContentByGenre = async (genreId: number): Promise<ContentItem[]> => {
  const [tvData, movieData] = await Promise.all([
    tmdbFetch<any>(
      `/discover/tv?with_original_language=ja&with_genres=16,${genreId}&without_genres=10763,10764,10767&include_adult=false&sort_by=popularity.desc&language=en-US&page=1`
    ),
    tmdbFetch<any>(
      `/discover/movie?with_original_language=ja&with_genres=16,${genreId}&certification_country=US&certification.lte=R&include_adult=false&sort_by=popularity.desc&language=en-US&page=1`
    ),
  ]);

  const combined = [
    ...(tvData.results || []).filter(isSafeAnimeRaw).map((item: any) => mapContentItem(item, 'tv')),
    ...(movieData.results || [])
      .filter(isSafeAnimeRaw)
      .map((item: any) => mapContentItem(item, 'movie')),
  ];
  return deduplicateById(combined).slice(0, 12);
};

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
export const getSportsContent = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    '/discover/movie?with_keywords=6075&sort_by=popularity.desc&language=en-US&page=1'
  );
  return (data.results || [])
    .slice(0, 12)
    .map((item: any) => mapContentItem(item, 'movie'));
};

/** Fetch critically acclaimed movies & TV */
export const getCriticallyAcclaimed = async (
  mediaFilter: 'all' | 'movie' | 'tv' = 'all'
): Promise<ContentItem[]> => {
  const fetchMovies = async () => {
    const data = await tmdbFetch<any>(
      '/discover/movie?vote_average.gte=7.8&vote_count.gte=1200&sort_by=vote_average.desc&language=en-US&page=1'
    );
    return (data.results || []).slice(0, 12).map((item: any) => mapContentItem(item, 'movie'));
  };
  const fetchTv = async () => {
    const data = await tmdbFetch<any>(
      '/discover/tv?vote_average.gte=8.0&vote_count.gte=800&sort_by=vote_average.desc&language=en-US&page=1'
    );
    return (data.results || []).slice(0, 12).map((item: any) => mapContentItem(item, 'tv'));
  };

  if (mediaFilter === 'movie') return fetchMovies();
  if (mediaFilter === 'tv') return fetchTv();

  const [movies, tv] = await Promise.all([fetchMovies(), fetchTv()]);
  const mixed: ContentItem[] = [];
  for (let i = 0; i < Math.max(movies.length, tv.length); i++) {
    if (movies[i]) mixed.push(movies[i]);
    if (tv[i]) mixed.push(tv[i]);
  }
  return deduplicateById(mixed).slice(0, 15);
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
      `/discover/movie?with_genres=${encodeURIComponent(movieGenres)}&sort_by=popularity.desc&language=en-US&page=${page}`
    );
    return (data.results || []).slice(0, 12).map((item: any) => mapContentItem(item, 'movie'));
  };
  const fetchTv = async () => {
    const data = await tmdbFetch<any>(
      `/discover/tv?with_genres=${encodeURIComponent(tvGenres)}&sort_by=popularity.desc&language=en-US&page=${page}`
    );
    return (data.results || []).slice(0, 12).map((item: any) => mapContentItem(item, 'tv'));
  };

  if (mediaFilter === 'movie') return fetchMovies();
  if (mediaFilter === 'tv') return fetchTv();

  const [movies, tv] = await Promise.all([fetchMovies(), fetchTv()]);
  const mixed: ContentItem[] = [];
  for (let i = 0; i < Math.max(movies.length, tv.length); i++) {
    if (movies[i]) mixed.push(movies[i]);
    if (tv[i]) mixed.push(tv[i]);
  }
  return deduplicateById(mixed).slice(0, 15);
};

/** Fetch Korean feature films for K-Drama tab */
export const getKoreanMovies = async (): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    '/discover/movie?with_original_language=ko&sort_by=popularity.desc&language=en-US&page=1'
  );
  return (data.results || []).slice(0, 12).map((item: any) => mapContentItem(item, 'movie'));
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
    if (!raw.poster_path) continue;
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
  scope: 'all' | 'kdrama' | 'anime' = 'all'
): Promise<ContentItem[]> => {
  const data = await tmdbFetch<any>(
    `/${mediaType}/${contentId}/recommendations?include_adult=false&language=en-US&page=1`
  );
  return (data.results || [])
    .filter((item: any) => {
      if (!item.poster_path || item.adult === true) return false;
      if (NSFW_ANIME_REGEX.test(`${item.title || ''} ${item.name || ''} ${item.overview || ''}`)) {
        return false;
      }
      if (scope === 'kdrama') return item.original_language === 'ko';
      if (scope === 'anime') {
        return (
          item.original_language === 'ja' &&
          (item.genre_ids || []).includes(16) &&
          isSafeAnimeRaw(item)
        );
      }
      return true;
    })
    .slice(0, 15)
    .map((item: any) => mapContentItem(item, mediaType));
};

/** Multi-parameter personalized recommendation engine combining collaborative anchors, similarity, weighted genres, language, format ratio, era, quality floor, recent searches, and optional tab scope (kdrama / anime) */
export const getPersonalizedRecommendations = async ({
  anchorItems,
  favoriteGenres,
  preferredLanguages = [],
  tvRatio = 0.5,
  preferredMinYear,
  recentSearchQueries = [],
  excludeKeys = [],
  viewedKeys = [],
  mediaFilter = 'all',
  scope = 'all',
}: {
  anchorItems: ContentItem[];
  favoriteGenres: number[];
  preferredLanguages?: string[];
  tvRatio?: number;
  preferredMinYear?: number;
  recentSearchQueries?: string[];
  excludeKeys?: string[];
  viewedKeys?: string[];
  mediaFilter?: 'all' | 'movie' | 'tv';
  scope?: 'all' | 'kdrama' | 'anime';
}): Promise<ContentItem[]> => {
  const excluded = new Set(excludeKeys);
  const viewed = new Set(viewedKeys);
  const taggedRequests: { weight: number; promise: Promise<ContentItem[]> }[] = [];

  // 1. Collaborative recommendations from top anchors
  anchorItems.slice(0, 2).forEach((seed, idx) => {
    taggedRequests.push({
      weight: idx === 0 ? 1.5 : 1.25,
      promise: getRecommendationsForItem(seed.id, seed.media_type, scope),
    });
  });

  // 2. Content similarity on strongest anchor
  if (anchorItems[0]) {
    taggedRequests.push({
      weight: 1.15,
      promise: getSimilarContent(anchorItems[0].id, anchorItems[0].media_type),
    });
  }

  // 3. Domain-scoped or global weighted genre + era + quality discovery
  const yearFilterMovie = preferredMinYear ? `&primary_release_date.gte=${preferredMinYear}-01-01` : '';
  const yearFilterTv = preferredMinYear ? `&first_air_date.gte=${preferredMinYear}-01-01` : '';

  if (scope === 'kdrama') {
    const koGenres = favoriteGenres.length > 0 ? favoriteGenres.slice(0, 2).join('|') : '18|10749|80';
    taggedRequests.push({
      weight: 1.25,
      promise: tmdbFetch<any>(
        `/discover/tv?with_original_language=ko&with_genres=${encodeURIComponent(koGenres)}&vote_average.gte=6.6&vote_count.gte=25${yearFilterTv}&include_adult=false&sort_by=popularity.desc&language=en-US&page=1`
      ).then((d) => (d.results || []).slice(0, 14).map((item: any) => mapContentItem(item, 'tv'))),
    });
    taggedRequests.push({
      weight: 1.05,
      promise: tmdbFetch<any>(
        `/discover/movie?with_original_language=ko&with_genres=${encodeURIComponent(koGenres)}&vote_average.gte=6.5&vote_count.gte=40${yearFilterMovie}&include_adult=false&sort_by=popularity.desc&language=en-US&page=1`
      ).then((d) => (d.results || []).slice(0, 10).map((item: any) => mapContentItem(item, 'movie'))),
    });
  } else if (scope === 'anime') {
    const nonAnimGenres = favoriteGenres.filter((g) => g !== 16).slice(0, 2);
    const animeGenreFilter =
      nonAnimGenres.length > 0 ? `16,${nonAnimGenres.join('|')}` : '16';
    taggedRequests.push({
      weight: 1.25,
      promise: tmdbFetch<any>(
        `/discover/tv?with_original_language=ja&with_genres=${encodeURIComponent(animeGenreFilter)}&without_genres=10763,10764,10767&vote_average.gte=6.6&vote_count.gte=40${yearFilterTv}&include_adult=false&sort_by=popularity.desc&language=en-US&page=1`
      ).then((d) =>
        (d.results || [])
          .filter(isSafeAnimeRaw)
          .slice(0, 14)
          .map((item: any) => mapContentItem(item, 'tv'))
      ),
    });
    taggedRequests.push({
      weight: 1.05,
      promise: tmdbFetch<any>(
        `/discover/movie?with_original_language=ja&with_genres=${encodeURIComponent(animeGenreFilter)}&certification_country=US&certification.lte=R&vote_average.gte=6.5&vote_count.gte=40${yearFilterMovie}&include_adult=false&sort_by=popularity.desc&language=en-US&page=1`
      ).then((d) =>
        (d.results || [])
          .filter(isSafeAnimeRaw)
          .slice(0, 10)
          .map((item: any) => mapContentItem(item, 'movie'))
      ),
    });
  } else if (favoriteGenres.length > 0) {
    const genreParam = encodeURIComponent(favoriteGenres.slice(0, 2).join('|'));
    if (mediaFilter !== 'tv' && tvRatio < 0.85) {
      taggedRequests.push({
        weight: 1.1 + (1 - tvRatio) * 0.25,
        promise: tmdbFetch<any>(
          `/discover/movie?with_genres=${genreParam}&vote_average.gte=6.6&vote_count.gte=180${yearFilterMovie}&include_adult=false&sort_by=popularity.desc&language=en-US&page=1`
        ).then((d) =>
          (d.results || []).slice(0, 12).map((item: any) => mapContentItem(item, 'movie'))
        ),
      });
    }
    if (mediaFilter !== 'movie' && tvRatio > 0.15) {
      taggedRequests.push({
        weight: 1.1 + tvRatio * 0.25,
        promise: tmdbFetch<any>(
          `/discover/tv?with_genres=${genreParam}&vote_average.gte=6.6&vote_count.gte=120${yearFilterTv}&include_adult=false&sort_by=popularity.desc&language=en-US&page=1`
        ).then((d) =>
          (d.results || []).slice(0, 12).map((item: any) => mapContentItem(item, 'tv'))
        ),
      });
    }
  }

  // 4. Language-focused discovery (for global Home feed)
  const primaryLang = preferredLanguages[0];
  if (scope === 'all' && primaryLang && primaryLang !== 'en') {
    const langParam = encodeURIComponent(primaryLang);
    if (mediaFilter !== 'movie') {
      taggedRequests.push({
        weight: 1.2,
        promise: tmdbFetch<any>(
          `/discover/tv?with_original_language=${langParam}&vote_average.gte=6.5&vote_count.gte=50&include_adult=false&sort_by=popularity.desc&language=en-US&page=1`
        ).then((d) =>
          (d.results || []).slice(0, 10).map((item: any) => mapContentItem(item, 'tv'))
        ),
      });
    }
    if (mediaFilter !== 'tv') {
      taggedRequests.push({
        weight: 1.1,
        promise: tmdbFetch<any>(
          `/discover/movie?with_original_language=${langParam}&vote_average.gte=6.5&vote_count.gte=80&include_adult=false&sort_by=popularity.desc&language=en-US&page=1`
        ).then((d) =>
          (d.results || []).slice(0, 10).map((item: any) => mapContentItem(item, 'movie'))
        ),
      });
    }
  }

  // 5. Recent search intent signal
  if (recentSearchQueries[0]) {
    taggedRequests.push({
      weight: 1.05,
      promise: searchContent(recentSearchQueries[0], 1).then((res) => res.items.slice(0, 8)),
    });
  }

  if (taggedRequests.length === 0) {
    const trending = await getTrending('week');
    return mediaFilter === 'all'
      ? trending
      : trending.filter((i) => i.media_type === mediaFilter);
  }

  const settled = await Promise.allSettled(taggedRequests.map((r) => r.promise));
  const scoreMap = new Map<string, { item: ContentItem; score: number }>();

  settled.forEach((res, sourceIdx) => {
    if (res.status !== 'fulfilled') return;
    const sourceWeight = taggedRequests[sourceIdx].weight;

    res.value.forEach((item, rank) => {
      if (!item.poster_path) return;
      if (mediaFilter !== 'all' && item.media_type !== mediaFilter) return;
      if (scope === 'kdrama' && item.original_language !== 'ko') return;
      if (scope === 'anime') {
        if (
          item.original_language !== 'ja' ||
          !(item.genre_ids || []).includes(16) ||
          !isSafeAnimeRaw(item)
        ) {
          return;
        }
      }
      const key = `${item.media_type}:${item.id}`;
      if (excluded.has(key)) return;

      const genres = item.genre_ids || [];
      let genreBonus = 0;
      if (favoriteGenres[0] && genres.includes(favoriteGenres[0])) genreBonus += 4.5;
      if (favoriteGenres[1] && genres.includes(favoriteGenres[1])) genreBonus += 3.0;
      if (favoriteGenres[2] && genres.includes(favoriteGenres[2])) genreBonus += 2.0;

      const langBonus =
        item.original_language === preferredLanguages[0]
          ? 4.0
          : item.original_language === preferredLanguages[1]
            ? 2.0
            : 0;

      const formatBonus =
        item.media_type === 'tv' ? (tvRatio - 0.5) * 4.0 : (0.5 - tvRatio) * 4.0;

      const dateStr = item.media_type === 'movie' ? item.release_date : item.first_air_date;
      const relYear = dateStr ? parseInt(dateStr.split('-')[0], 10) : NaN;
      const eraBonus =
        preferredMinYear && Number.isFinite(relYear) && relYear >= preferredMinYear ? 1.5 : 0;

      const qualityBonus = (item.vote_average || 0) * 0.65;
      const viewedPenalty = viewed.has(key) ? -8 : 0;

      const itemScore =
        sourceWeight * Math.max(2, 20 - rank * 0.65) +
        genreBonus +
        langBonus +
        formatBonus +
        eraBonus +
        qualityBonus +
        viewedPenalty;

      const prev = scoreMap.get(key);
      if (prev) {
        // Multi-source consensus boost
        prev.score += itemScore * 0.65 + 4;
      } else {
        scoreMap.set(key, { item, score: itemScore });
      }
    });
  });

  return Array.from(scoreMap.values())
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item)
    .slice(0, 20);
};
