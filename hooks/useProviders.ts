import {
  ContentItem,
  CastMember,
  EpisodeInfo,
  MovieDetails,
  PersonCreditItem,
  PersonDetails,
  TVSeriesDetails,
  VideoInfo,
  getAllProviderContent,
  getAnimeContentByGenre,
  getAnimeMovies,
  getContentByGenre,
  getContentCredits,
  getContentVideos,
  getCriticallyAcclaimed,
  getCuratedCollection,
  getKDramaContentByGenre,
  getKoreanMovies,
  getMoreProviderContent,
  getMoreSearchResults,
  getMovieDetails,
  getNetflixTop10,
  getNetflixTop10Series,
  getNewAnimeReleases,
  getNewKDramaReleases,
  getNewReleases,
  getPersonCredits,
  getPersonDetails,
  getPersonalizedRecommendations,
  getPopularAnime,
  getPopularKDramas,
  getPopularMovies,
  getPopularSeries,
  getRecommendationsForItem,
  getSeasonEpisodes,
  getSimilarContent,
  getSportsContent,
  getTVSeriesDetails,
  getTopAnime,
  getTopAnimeInIndia,
  getTopInIndia,
  getTopKDramas,
  getTopKDramasInIndia,
  getTrending,
  getTrendingAnime,
  getTrendingKDramas,
  providers as fetchProviders,
  searchContent,
} from '@/api/getProviders';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

const THIRTY_MIN = 1000 * 60 * 30;

export const providerKeys = {
  all: ['providers'] as const,
  lists: () => [...providerKeys.all, 'list'] as const,
  list: (filters: string) => [...providerKeys.lists(), { filters }] as const,
  details: () => [...providerKeys.all, 'detail'] as const,
  detail: (id: number) => [...providerKeys.details(), id] as const,
};

export const contentKeys = {
  all: ['content'] as const,
  provider: (providerId: number) => [...contentKeys.all, 'provider', providerId] as const,
  search: (query: string) => [...contentKeys.all, 'search', query] as const,
  trending: () => [...contentKeys.all, 'trending'] as const,
  movieDetails: (movieId: number) => [...contentKeys.all, 'movieDetails', movieId] as const,
  tvSeries: (seriesId: number) => [...contentKeys.all, 'tvSeries', seriesId] as const,
  seasonEpisodes: (seriesId: number, seasonNumber: number) =>
    [...contentKeys.tvSeries(seriesId), 'season', seasonNumber] as const,
  credits: (contentId: number, mediaType: string) =>
    [...contentKeys.all, 'credits', contentId, mediaType] as const,
  similar: (contentId: number, mediaType: string) =>
    [...contentKeys.all, 'similar', contentId, mediaType] as const,
  personDetails: (personId: number) => [...contentKeys.all, 'person', personId] as const,
  personCredits: (personId: number) => [...contentKeys.all, 'personCredits', personId] as const,
};

export function useProviders() {
  return useQuery({
    queryKey: providerKeys.lists(),
    queryFn: fetchProviders,
    staleTime: 1000 * 60 * 5,
  });
}

export function useProviderContent(providerId: number) {
  return useInfiniteQuery({
    queryKey: contentKeys.provider(providerId),
    queryFn: async ({ pageParam = 1 }) => {
      if (pageParam === 1) {
        const result = await getAllProviderContent(providerId, 1);
        return {
          items: result.items,
          currentPage: 1,
          hasMore: result.hasMore,
        };
      }
      const result = await getMoreProviderContent(providerId, pageParam - 1, 'all');
      return {
        items: result.items,
        currentPage: pageParam,
        hasMore: result.hasMore,
      };
    },
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? lastPage.currentPage + 1 : undefined,
    initialPageParam: 1,
    enabled: providerId > 0,
    staleTime: 1000 * 60 * 5,
  });
}

export function useSearchContent(query: string) {
  return useInfiniteQuery({
    queryKey: contentKeys.search(query),
    queryFn: async ({ pageParam = 1 }) => {
      if (pageParam === 1) {
        const result = await searchContent(query, 1);
        return {
          items: result.items,
          currentPage: 1,
          hasMore: result.totalPages > 1,
          totalResults: result.totalResults,
        };
      }
      const result = await getMoreSearchResults(query, pageParam - 1);
      return {
        items: result.items,
        currentPage: pageParam,
        hasMore: result.hasMore,
        totalResults: 0,
      };
    },
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? lastPage.currentPage + 1 : undefined,
    initialPageParam: 1,
    enabled: query.trim().length > 0,
    staleTime: 1000 * 60 * 2,
  });
}

export function useTrending(timeWindow: 'day' | 'week' = 'week') {
  return useQuery({
    queryKey: [...contentKeys.trending(), timeWindow],
    queryFn: () => getTrending(timeWindow),
    staleTime: THIRTY_MIN,
  });
}

export function useNetflixTop10() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'netflix', 'top10'],
    queryFn: getNetflixTop10,
    staleTime: THIRTY_MIN,
  });
}

export function useNetflixTop10Series() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'netflix', 'top10Series'],
    queryFn: getNetflixTop10Series,
    staleTime: THIRTY_MIN,
  });
}

export function useNewReleases() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'newReleases'],
    queryFn: getNewReleases,
    staleTime: THIRTY_MIN,
  });
}

export function useTopKDramas() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'top10'],
    queryFn: getTopKDramas,
    staleTime: THIRTY_MIN,
  });
}

export function usePopularSeries() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'series', 'popular'],
    queryFn: getPopularSeries,
    staleTime: THIRTY_MIN,
  });
}

export function usePopularMovies() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'movies', 'popular'],
    queryFn: getPopularMovies,
    staleTime: THIRTY_MIN,
  });
}

export function useTopInIndia() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'india', 'top10'],
    queryFn: getTopInIndia,
    staleTime: THIRTY_MIN,
  });
}

export function useTopAnime() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'top'],
    queryFn: getTopAnime,
    staleTime: THIRTY_MIN,
  });
}

export function useTrendingKDramas() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'trending'],
    queryFn: getTrendingKDramas,
    staleTime: THIRTY_MIN,
  });
}

export function useNewKDramaReleases() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'new'],
    queryFn: getNewKDramaReleases,
    staleTime: THIRTY_MIN,
  });
}

export function usePopularKDramas() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'popular'],
    queryFn: getPopularKDramas,
    staleTime: THIRTY_MIN,
  });
}

export function useTopKDramasInIndia() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'india'],
    queryFn: getTopKDramasInIndia,
    staleTime: THIRTY_MIN,
  });
}

export function useTrendingAnime() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'trending'],
    queryFn: getTrendingAnime,
    staleTime: THIRTY_MIN,
  });
}

export function useNewAnimeReleases() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'new'],
    queryFn: getNewAnimeReleases,
    staleTime: THIRTY_MIN,
  });
}

export function usePopularAnime() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'popular'],
    queryFn: getPopularAnime,
    staleTime: THIRTY_MIN,
  });
}

export function useTopAnimeInIndia() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'india'],
    queryFn: getTopAnimeInIndia,
    staleTime: THIRTY_MIN,
  });
}

export function useMovieDetails(movieId: number) {
  return useQuery<MovieDetails>({
    queryKey: contentKeys.movieDetails(movieId),
    queryFn: () => getMovieDetails(movieId),
    staleTime: THIRTY_MIN,
    enabled: movieId > 0,
  });
}

export function useTVSeriesDetails(seriesId: number) {
  return useQuery<TVSeriesDetails>({
    queryKey: contentKeys.tvSeries(seriesId),
    queryFn: () => getTVSeriesDetails(seriesId),
    staleTime: THIRTY_MIN,
    enabled: seriesId > 0,
  });
}

export function useSeasonEpisodes(seriesId: number, seasonNumber: number) {
  return useQuery<EpisodeInfo[]>({
    queryKey: contentKeys.seasonEpisodes(seriesId, seasonNumber),
    queryFn: () => getSeasonEpisodes(seriesId, seasonNumber),
    staleTime: THIRTY_MIN,
    enabled: seriesId > 0 && seasonNumber > 0,
  });
}

export function useContentCredits(contentId: number, mediaType: 'movie' | 'tv') {
  return useQuery<CastMember[]>({
    queryKey: contentKeys.credits(contentId, mediaType),
    queryFn: () => getContentCredits(contentId, mediaType),
    staleTime: THIRTY_MIN,
    enabled: contentId > 0,
  });
}

export function useSimilarContent(contentId: number, mediaType: 'movie' | 'tv') {
  return useQuery<ContentItem[]>({
    queryKey: contentKeys.similar(contentId, mediaType),
    queryFn: () => getSimilarContent(contentId, mediaType),
    staleTime: THIRTY_MIN,
    enabled: contentId > 0,
  });
}

export function useContentByGenre(
  genreId: number,
  mediaFilter: 'all' | 'movie' | 'tv' = 'all',
  enabled = true
) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'genre', genreId, mediaFilter],
    queryFn: async () => {
      if (mediaFilter === 'movie' || mediaFilter === 'tv') {
        return getContentByGenre(genreId, mediaFilter);
      }

      const [movieResult, tvResult] = await Promise.allSettled([
        getContentByGenre(genreId, 'movie'),
        getContentByGenre(genreId, 'tv'),
      ]);

      if (movieResult.status === 'rejected' && tvResult.status === 'rejected') {
        throw movieResult.reason;
      }

      const items: ContentItem[] = [];
      if (movieResult.status === 'fulfilled') items.push(...movieResult.value);
      if (tvResult.status === 'fulfilled') items.push(...tvResult.value);

      return Array.from(
        new Map(items.map((item) => [`${item.media_type}-${item.id}`, item])).values()
      ).slice(0, 12);
    },
    staleTime: THIRTY_MIN,
    enabled: enabled && genreId > 0,
  });
}

export function useSportsContent(enabled = true) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'sports'],
    queryFn: getSportsContent,
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useKDramaContentByGenre(genreId: number, enabled = true) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'genre', genreId],
    queryFn: () => getKDramaContentByGenre(genreId),
    staleTime: THIRTY_MIN,
    enabled: enabled && genreId > 0,
  });
}

export function useAnimeContentByGenre(genreId: number, enabled = true) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'genre', genreId],
    queryFn: () => getAnimeContentByGenre(genreId),
    staleTime: THIRTY_MIN,
    enabled: enabled && genreId > 0,
  });
}

export function useAnimeMovies(enabled = true) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'movies'],
    queryFn: getAnimeMovies,
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useContentVideos(contentId: number, mediaType: 'movie' | 'tv') {
  return useQuery<VideoInfo[]>({
    queryKey: [...contentKeys.all, 'videos', contentId, mediaType],
    queryFn: () => getContentVideos(contentId, mediaType),
    staleTime: THIRTY_MIN,
    enabled: contentId > 0,
  });
}

export function useCriticallyAcclaimed(
  mediaFilter: 'all' | 'movie' | 'tv' = 'all',
  enabled = true
) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'criticallyAcclaimed', mediaFilter],
    queryFn: () => getCriticallyAcclaimed(mediaFilter),
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useCuratedCollection(
  keyName: string,
  movieGenres: string,
  tvGenres: string,
  mediaFilter: 'all' | 'movie' | 'tv' = 'all',
  enabled = true
) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'curated', keyName, mediaFilter],
    queryFn: () => getCuratedCollection(movieGenres, tvGenres, mediaFilter),
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useKoreanMovies(enabled = true) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'movies'],
    queryFn: getKoreanMovies,
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function usePersonDetails(personId: number) {
  return useQuery<PersonDetails>({
    queryKey: contentKeys.personDetails(personId),
    queryFn: () => getPersonDetails(personId),
    staleTime: THIRTY_MIN,
    enabled: personId > 0,
  });
}

export function usePersonCredits(personId: number) {
  return useQuery<PersonCreditItem[]>({
    queryKey: contentKeys.personCredits(personId),
    queryFn: () => getPersonCredits(personId),
    staleTime: THIRTY_MIN,
    enabled: personId > 0,
  });
}

export function useAnchorRecommendations(
  anchor?: ContentItem | null,
  scope: 'all' | 'kdrama' | 'anime' = 'all'
) {
  return useQuery<ContentItem[]>({
    queryKey: [
      ...contentKeys.all,
      'anchorRecs',
      scope,
      anchor?.media_type ?? 'none',
      anchor?.id ?? 0,
    ],
    queryFn: () => getRecommendationsForItem(anchor!.id, anchor!.media_type, scope),
    staleTime: THIRTY_MIN,
    enabled: !!anchor && anchor.id > 0,
  });
}

export function usePersonalizedRecommendations({
  anchorItems,
  favoriteGenres,
  preferredLanguages = [],
  tvRatio = 0.5,
  preferredMinYear,
  recentSearchQueries = [],
  excludeKeys,
  viewedKeys = [],
  mediaFilter = 'all',
  scope = 'all',
  enabled = true,
}: {
  anchorItems: ContentItem[];
  favoriteGenres: number[];
  preferredLanguages?: string[];
  tvRatio?: number;
  preferredMinYear?: number;
  recentSearchQueries?: string[];
  excludeKeys: string[];
  viewedKeys?: string[];
  mediaFilter?: 'all' | 'movie' | 'tv';
  scope?: 'all' | 'kdrama' | 'anime';
  enabled?: boolean;
}) {
  const anchorKey = anchorItems.map((a) => `${a.media_type}:${a.id}`).join(',');
  const genreKey = favoriteGenres.join(',');
  const langKey = preferredLanguages.join(',');
  const searchKey = recentSearchQueries.join('|');
  const ratioBucket = Math.round(tvRatio * 10);

  return useQuery<ContentItem[]>({
    queryKey: [
      ...contentKeys.all,
      'personalized',
      scope,
      anchorKey,
      genreKey,
      langKey,
      ratioBucket,
      preferredMinYear ?? 'any',
      searchKey,
      mediaFilter,
    ],
    queryFn: () =>
      getPersonalizedRecommendations({
        anchorItems,
        favoriteGenres,
        preferredLanguages,
        tvRatio,
        preferredMinYear,
        recentSearchQueries,
        excludeKeys,
        viewedKeys,
        mediaFilter,
        scope,
      }),
    staleTime: THIRTY_MIN,
    enabled,
  });
}
