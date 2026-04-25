import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import { 
  providers as fetchProviders, 
  getAllProviderContent, 
  getMoreProviderContent,
  searchContent,
  getMoreSearchResults,
  getTrending,
  getNetflixTop10,
  getNewReleases,
  getTopKDramas,
  getPopularSeries,
  getPopularMovies,
  getTopInIndia,
  getTVSeriesDetails,
  getSeasonEpisodes,
  getContentCredits,
  getTopAnime,
  getTrendingKDramas,
  getNewKDramaReleases,
  getPopularKDramas,
  getTopKDramasInIndia,
  getTrendingAnime,
  getNewAnimeReleases,
  getPopularAnime,
  getTopAnimeInIndia,
  APIError,
  TVSeriesDetails,
  EpisodeInfo,
  CastMember,
  ContentItem
} from '@/api/getProviders';

// Query keys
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
  tvSeries: (seriesId: number) => [...contentKeys.all, 'tvSeries', seriesId] as const,
  seasonEpisodes: (seriesId: number, seasonNumber: number) => [...contentKeys.tvSeries(seriesId), 'season', seasonNumber] as const,
  credits: (contentId: number, mediaType: string) => [...contentKeys.all, 'credits', contentId, mediaType] as const,
};

// Hook to fetch all providers
export function useProviders() {
  return useQuery({
    queryKey: providerKeys.lists(),
    queryFn: fetchProviders,
    staleTime: 1000 * 60 * 5, // 5 minutes
  });
}

// Hook to fetch provider content with infinite scroll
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
      } else {
        const result = await getMoreProviderContent(providerId, pageParam - 1, 'all');
        return {
          items: result.items,
          currentPage: pageParam,
          hasMore: result.hasMore,
        };
      }
    },
    getNextPageParam: (lastPage) => {
      if (lastPage.hasMore) {
        return lastPage.currentPage + 1;
      }
      return undefined;
    },
    initialPageParam: 1,
    enabled: providerId > 0,
    staleTime: 1000 * 60 * 5, // 5 minutes
  });
}

// Hook to search content with infinite scroll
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
      } else {
        const result = await getMoreSearchResults(query, pageParam - 1);
        return {
          items: result.items,
          currentPage: pageParam,
          hasMore: result.hasMore,
          totalResults: 0,
        };
      }
    },
    getNextPageParam: (lastPage) => {
      if (lastPage.hasMore) {
        return lastPage.currentPage + 1;
      }
      return undefined;
    },
    initialPageParam: 1,
    enabled: query.trim().length > 0,
    staleTime: 1000 * 60 * 2, // 2 minutes
  });
}

// Hook to fetch trending content
export function useTrending(timeWindow: 'day' | 'week' = 'week') {
  return useQuery({
    queryKey: [...contentKeys.trending(), timeWindow],
    queryFn: () => getTrending(timeWindow),
    staleTime: 1000 * 60 * 30, // 30 minutes
  });
}

// Hook to fetch Netflix top 10
export function useNetflixTop10() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'netflix', 'top10'],
    queryFn: getNetflixTop10,
    staleTime: 1000 * 60 * 30, // 30 minutes
  });
}

// Hook to fetch new releases
export function useNewReleases() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'newReleases'],
    queryFn: getNewReleases,
    staleTime: 1000 * 60 * 30, // 30 minutes
  });
}

// Hook to fetch top K-Dramas
export function useTopKDramas() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'top10'],
    queryFn: getTopKDramas,
    staleTime: 1000 * 60 * 30, // 30 minutes
  });
}

// Hook to fetch popular series
export function usePopularSeries() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'series', 'popular'],
    queryFn: getPopularSeries,
    staleTime: 1000 * 60 * 30, // 30 minutes
  });
}

// Hook to fetch popular movies
export function usePopularMovies() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'movies', 'popular'],
    queryFn: getPopularMovies,
    staleTime: 1000 * 60 * 30, // 30 minutes
  });
}

// Hook to fetch top content in India
export function useTopInIndia() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'india', 'top10'],
    queryFn: getTopInIndia,
    staleTime: 1000 * 60 * 30, // 30 minutes
  });
}

// Hook to fetch top Anime
export function useTopAnime() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'top'],
    queryFn: getTopAnime,
    staleTime: 1000 * 60 * 30, // 30 minutes
  });
}

// Hook to fetch trending K-Dramas this week
export function useTrendingKDramas() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'trending'],
    queryFn: getTrendingKDramas,
    staleTime: 1000 * 60 * 30,
  });
}

// Hook to fetch new K-Drama releases
export function useNewKDramaReleases() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'new'],
    queryFn: getNewKDramaReleases,
    staleTime: 1000 * 60 * 30,
  });
}

// Hook to fetch popular K-Dramas
export function usePopularKDramas() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'popular'],
    queryFn: getPopularKDramas,
    staleTime: 1000 * 60 * 30,
  });
}

// Hook to fetch top K-Dramas in India
export function useTopKDramasInIndia() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'india'],
    queryFn: getTopKDramasInIndia,
    staleTime: 1000 * 60 * 30,
  });
}

// Hook to fetch trending Anime this week
export function useTrendingAnime() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'trending'],
    queryFn: getTrendingAnime,
    staleTime: 1000 * 60 * 30,
  });
}

// Hook to fetch new Anime releases
export function useNewAnimeReleases() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'new'],
    queryFn: getNewAnimeReleases,
    staleTime: 1000 * 60 * 30,
  });
}

// Hook to fetch popular Anime
export function usePopularAnime() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'popular'],
    queryFn: getPopularAnime,
    staleTime: 1000 * 60 * 30,
  });
}

// Hook to fetch top Anime in India
export function useTopAnimeInIndia() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'india'],
    queryFn: getTopAnimeInIndia,
    staleTime: 1000 * 60 * 30,
  });
}

// Hook to fetch TV series details (seasons)
export function useTVSeriesDetails(seriesId: number) {
  return useQuery<TVSeriesDetails>({
    queryKey: contentKeys.tvSeries(seriesId),
    queryFn: () => getTVSeriesDetails(seriesId),
    staleTime: 1000 * 60 * 30, // 30 minutes
    enabled: seriesId > 0,
  });
}

// Hook to fetch episodes for a specific season
export function useSeasonEpisodes(seriesId: number, seasonNumber: number) {
  return useQuery<EpisodeInfo[]>({
    queryKey: contentKeys.seasonEpisodes(seriesId, seasonNumber),
    queryFn: () => getSeasonEpisodes(seriesId, seasonNumber),
    staleTime: 1000 * 60 * 30, // 30 minutes
    enabled: seriesId > 0 && seasonNumber > 0,
  });
}

// Hook to fetch cast/credits for a movie or TV series
export function useContentCredits(contentId: number, mediaType: 'movie' | 'tv') {
  return useQuery<CastMember[]>({
    queryKey: contentKeys.credits(contentId, mediaType),
    queryFn: () => getContentCredits(contentId, mediaType),
    staleTime: 1000 * 60 * 30, // 30 minutes
    enabled: contentId > 0,
  });
}
