import {
  ContentItem,
  CastMember,
  EpisodeInfo,
  ImdbRatingResult,
  MovieDetails,
  NsfwCatalogSection,
  PersonCreditItem,
  PersonDetails,
  SearchScope,
  TVSeriesDetails,
  VideoInfo,
  getAllProviderContent,
  getAnimeClassicEra,
  getAnimeContentByGenre,
  getAnimeHiddenGems,
  getAnimeMovies,
  getContentByGenre,
  getContentCredits,
  getContentVideos,
  getCriticallyAcclaimed,
  getCuratedCollection,
  getDiscoverSomethingNew,
  getHiddenGems,
  getImdbRating,
  getKDramaContentByGenre,
  getKDramaContentByKeywords,
  getKDramaHiddenGems,
  getKoreanMovies,
  getMoreProviderContent,
  getMoreSearchResults,
  getMovieDetails,
  getNetflixTop10,
  getNetflixTop10Series,
  getNewAnimeReleases,
  getNewKDramaReleases,
  getNewReleases,
  getNsfwCategoryContent,
  getNsfwDiscoveryCatalog,
  getPersonCredits,
  getPersonDetails,
  getPersonalizedRecommendations,
  getPopularAnime,
  getPopularKDramas,
  getPopularMovies,
  getPopularSeries,
  getRecommendationsForItem,
  getSeasonEpisodes,
  getSectionPage,
  getSimilarContent,
  getSportsContent,
  getTVSeriesDetails,
  getTopAnime,
  getTopAnimeInIndia,
  getTopInIndia,
  getTopKDramas,
  getTopKDramasInIndia,
  getTopRatedAnime,
  getTopRatedKDramas,
  getTrending,
  getTrendingAnime,
  getTrendingKDramas,
  providers as fetchProviders,
  resolveTmdbMatchForAnime,
  searchContent,
} from '@/api/getProviders';
import {
  AniListAnimeTabBatchResult,
  AniListNsfwAnimeBatchResult,
  fetchAniListAnimeTabBatch,
  fetchAniListNsfwAnimeBatch,
  fetchAniListSfwCategory,
  resolveAniListIdsByTitle,
  resolveAniListMetaById,
  ResolvedAniListMeta,
} from '@/api/anilist';
import { isAnimeContentItem, isNsfwFilterEnabled, isNsfwOnlyMode } from '@/utils/contentFilter';
import { ImpressionEntry } from '@/utils/feedRotation';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

const THIRTY_MIN = 1000 * 60 * 30;

function getNsfwCacheScope(): 'sfw' | 'dev-nsfw-only' | 'dev-nsfw' {
  if (isNsfwFilterEnabled()) return 'sfw';
  return isNsfwOnlyMode() ? 'dev-nsfw-only' : 'dev-nsfw';
}

export const providerKeys = {
  get all() {
    return ['providers', getNsfwCacheScope()] as const;
  },
  lists: () => [...providerKeys.all, 'list'] as const,
  list: (filters: string) => [...providerKeys.lists(), { filters }] as const,
  details: () => [...providerKeys.all, 'detail'] as const,
  detail: (id: number) => [...providerKeys.details(), id] as const,
};

export const contentKeys = {
  get all() {
    return ['content', getNsfwCacheScope()] as const;
  },
  provider: (providerId: number) => [...contentKeys.all, 'provider', providerId] as const,
  search: (query: string, scope: SearchScope = 'all') =>
    [...contentKeys.all, 'search', scope, query] as const,
  trending: () => [...contentKeys.all, 'trending'] as const,
  movieDetails: (movieId: number) => [...contentKeys.all, 'movieDetails', movieId] as const,
  tvSeries: (seriesId: number) => [...contentKeys.all, 'tvSeries', seriesId] as const,
  seasonEpisodes: (seriesId: number, seasonNumber: number) =>
    [...contentKeys.tvSeries(seriesId), 'season', seasonNumber] as const,
  credits: (contentId: number, mediaType: string) =>
    [...contentKeys.all, 'credits', contentId, mediaType] as const,
  imdbRating: (contentId: number, mediaType: string) =>
    [...contentKeys.all, 'imdbRating', contentId, mediaType] as const,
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

export function useSearchContent(query: string, scope: SearchScope = 'all') {
  return useInfiniteQuery({
    queryKey: contentKeys.search(query, scope),
    queryFn: async ({ pageParam = 1 }) => {
      if (pageParam === 1) {
        const result = await searchContent(query, 1, scope);
        return {
          items: result.items,
          currentPage: 1,
          hasMore: result.totalPages > 1,
          totalResults: result.totalResults,
        };
      }
      const result = await getMoreSearchResults(query, pageParam - 1, scope);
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

export function useTrending(timeWindow: 'day' | 'week' = 'week', page = 1) {
  return useQuery({
    queryKey: [...contentKeys.trending(), timeWindow, page],
    queryFn: () => getTrending(timeWindow, page),
    staleTime: THIRTY_MIN,
  });
}

export function useNetflixTop10() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'netflix', 'top10'],
    queryFn: () => getNetflixTop10(1),
    staleTime: THIRTY_MIN,
  });
}

export function useNetflixTop10Series() {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'netflix', 'top10Series'],
    queryFn: () => getNetflixTop10Series(1),
    staleTime: THIRTY_MIN,
  });
}

export function useNewReleases(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'newReleases', page],
    queryFn: () => getNewReleases(page),
    staleTime: THIRTY_MIN,
  });
}

export function useTopKDramas(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'top10', page],
    queryFn: () => getTopKDramas(page),
    staleTime: THIRTY_MIN,
  });
}

export function usePopularSeries(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'series', 'popular', page],
    queryFn: () => getPopularSeries(page),
    staleTime: THIRTY_MIN,
  });
}

export function usePopularMovies(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'movies', 'popular', page],
    queryFn: () => getPopularMovies(page),
    staleTime: THIRTY_MIN,
  });
}

export function useTopInIndia(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'india', 'top10', page],
    queryFn: () => getTopInIndia(page),
    staleTime: THIRTY_MIN,
  });
}

export function useTopAnime(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'top', page],
    queryFn: () => getTopAnime(page),
    staleTime: THIRTY_MIN,
  });
}

export function useTrendingKDramas(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'trending', page],
    queryFn: () => getTrendingKDramas(page),
    staleTime: THIRTY_MIN,
  });
}

export function useNewKDramaReleases(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'new', page],
    queryFn: () => getNewKDramaReleases(page),
    staleTime: THIRTY_MIN,
  });
}

export function usePopularKDramas(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'popular', page],
    queryFn: () => getPopularKDramas(page),
    staleTime: THIRTY_MIN,
  });
}

export function useTopKDramasInIndia(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'india', page],
    queryFn: () => getTopKDramasInIndia(page),
    staleTime: THIRTY_MIN,
  });
}

export function useTopRatedKDramas(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'topRated', page],
    queryFn: () => getTopRatedKDramas(page),
    staleTime: THIRTY_MIN,
  });
}

export function useKDramaHiddenGems(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'hiddenGems', page],
    queryFn: () => getKDramaHiddenGems(page),
    staleTime: THIRTY_MIN,
  });
}

export function useTrendingAnime(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'trending', page],
    queryFn: () => getTrendingAnime(page),
    staleTime: THIRTY_MIN,
  });
}

export function useNewAnimeReleases(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'new', page],
    queryFn: () => getNewAnimeReleases(page),
    staleTime: THIRTY_MIN,
  });
}

export function usePopularAnime(page = 1, enabled = true) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'popular', page],
    queryFn: () => getPopularAnime(page),
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useTopAnimeInIndia(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'india', page],
    queryFn: () => getTopAnimeInIndia(page),
    staleTime: THIRTY_MIN,
  });
}

export function useTopRatedAnime(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'topRated', page],
    queryFn: () => getTopRatedAnime(page),
    staleTime: THIRTY_MIN,
  });
}

export function useAnimeHiddenGems(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'hiddenGems', page],
    queryFn: () => getAnimeHiddenGems(page),
    staleTime: THIRTY_MIN,
  });
}

export function useAnimeClassicEra(page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'classicEra', page],
    queryFn: () => getAnimeClassicEra(page),
    staleTime: THIRTY_MIN,
  });
}

export function useAnimeTabFeedsBatch(pages: {
  newPage: number;
  popularPage: number;
  indiaPage: number;
  ratedPage: number;
  gemsPage: number;
  classicPage: number;
}) {
  return useQuery<AniListAnimeTabBatchResult>({
    queryKey: [...contentKeys.all, 'anime', 'tabBatch', pages],
    queryFn: () => fetchAniListAnimeTabBatch(pages),
    staleTime: THIRTY_MIN,
  });
}

export function useNsfwAnimeBatch(enabled = true) {
  return useQuery<AniListNsfwAnimeBatchResult>({
    queryKey: [...contentKeys.all, 'nsfw-only-catalog', 'anime-batch'],
    queryFn: () => fetchAniListNsfwAnimeBatch(),
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useAnimeSfwFilter(
  filter: { genre?: string; tag?: string } | null,
  page = 1
) {
  const genre = filter?.genre?.trim() || '';
  const tag = filter?.tag?.trim() || '';
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'sfw-filter', genre, tag, page],
    queryFn: () =>
      fetchAniListSfwCategory({
        genre: genre || undefined,
        tag: tag || undefined,
        page,
      }),
    staleTime: THIRTY_MIN,
    enabled: Boolean(genre || tag),
  });
}

export function useKDramaSfwKeywordFilter(keywordExpr: string, page = 1) {
  const clean = keywordExpr.trim();
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'sfw-keywords', clean, page],
    queryFn: () => getKDramaContentByKeywords(clean, page),
    staleTime: THIRTY_MIN,
    enabled: clean.length > 0,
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

export function useResolveTmdbForAnime(content: ContentItem | null) {
  const title =
    content?.media_type === 'movie'
      ? content?.title
      : content?.name || content?.title || '';
  return useQuery<{ id: number; media_type: 'movie' | 'tv' } | null>({
    queryKey: [...contentKeys.all, 'resolve-anilist-tmdb', content?.anilist_id ?? 0],
    queryFn: () =>
      resolveTmdbMatchForAnime(
        title || '',
        content?.native_title,
        content?.media_type ?? 'tv'
      ),
    staleTime: 1000 * 60 * 60 * 12,
    enabled: Boolean(content?.anilist_id && title),
  });
}

export function useAnimeMeta(content: ContentItem | null) {
  const title =
    content?.media_type === 'movie'
      ? content?.title
      : content?.name || content?.title || '';
  const isAnime = isAnimeContentItem(content);
  const needsEnrichment =
    isAnime && (!content?.genre_names || content.genre_names.length < 2);

  return useQuery<ResolvedAniListMeta>({
    queryKey: [
      ...contentKeys.all,
      'anilist-meta',
      content?.anilist_id ?? 0,
      title,
    ],
    queryFn: () =>
      content?.anilist_id
        ? resolveAniListMetaById(content.anilist_id)
        : resolveAniListIdsByTitle(content?.native_title || title),
    staleTime: 1000 * 60 * 60 * 12,
    enabled: Boolean(needsEnrichment && (content?.anilist_id || title)),
  });
}

export function useImdbRating(
  contentId: number,
  mediaType: 'movie' | 'tv',
  knownImdbId?: string | null
) {
  return useQuery<ImdbRatingResult | null>({
    queryKey: contentKeys.imdbRating(contentId, mediaType),
    queryFn: () => getImdbRating(contentId, mediaType, knownImdbId),
    staleTime: 1000 * 60 * 60 * 6,
    enabled: contentId > 0,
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
  enabled = true,
  page = 1
) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'genre', genreId, mediaFilter, page],
    queryFn: async () => {
      if (mediaFilter === 'movie' || mediaFilter === 'tv') {
        return getContentByGenre(genreId, mediaFilter, page);
      }

      const [movieResult, tvResult] = await Promise.allSettled([
        getContentByGenre(genreId, 'movie', page),
        getContentByGenre(genreId, 'tv', page),
      ]);

      if (movieResult.status === 'rejected' && tvResult.status === 'rejected') {
        throw movieResult.reason;
      }

      const items: ContentItem[] = [];
      if (movieResult.status === 'fulfilled') items.push(...movieResult.value);
      if (tvResult.status === 'fulfilled') items.push(...tvResult.value);

      return Array.from(
        new Map(items.map((item) => [`${item.media_type}-${item.id}`, item])).values()
      ).slice(0, 15);
    },
    staleTime: THIRTY_MIN,
    enabled: enabled && genreId > 0,
  });
}

export function useSportsContent(enabled = true, page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'sports', page],
    queryFn: () => getSportsContent(page),
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useKDramaContentByGenre(genreId: number, enabled = true, page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'genre', genreId, page],
    queryFn: () => getKDramaContentByGenre(genreId, page),
    staleTime: THIRTY_MIN,
    enabled: enabled && genreId > 0,
  });
}

export function useAnimeContentByGenre(genreId: number, enabled = true, page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'genre', genreId, page],
    queryFn: () => getAnimeContentByGenre(genreId, page),
    staleTime: THIRTY_MIN,
    enabled: enabled && genreId > 0,
  });
}

export function useAnimeMovies(enabled = true, page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'anime', 'movies', page],
    queryFn: () => getAnimeMovies(page),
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
  enabled = true,
  page = 1
) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'criticallyAcclaimed', mediaFilter, page],
    queryFn: () => getCriticallyAcclaimed(mediaFilter, page),
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useHiddenGems(
  mediaFilter: 'all' | 'movie' | 'tv' = 'all',
  enabled = true,
  page = 1
) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'hiddenGems', mediaFilter, page],
    queryFn: () => getHiddenGems(mediaFilter, page),
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useDiscoverSomethingNew(
  excludedGenres: number[] = [],
  mediaFilter: 'all' | 'movie' | 'tv' = 'all',
  enabled = true,
  page = 1
) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'discoverNew', excludedGenres.slice(0, 2).join(','), mediaFilter, page],
    queryFn: () => getDiscoverSomethingNew({ excludedGenres, mediaFilter, page }),
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useCuratedCollection(
  keyName: string,
  movieGenres: string,
  tvGenres: string,
  mediaFilter: 'all' | 'movie' | 'tv' = 'all',
  enabled = true,
  page = 1
) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'curated', keyName, mediaFilter, page],
    queryFn: () => getCuratedCollection(movieGenres, tvGenres, mediaFilter, page),
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useKoreanMovies(enabled = true, page = 1) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'kdrama', 'movies', page],
    queryFn: () => getKoreanMovies(page),
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useInfiniteSectionContent(sectionType: string) {
  return useInfiniteQuery({
    queryKey: [...contentKeys.all, 'viewAll', sectionType],
    queryFn: async ({ pageParam = 1 }) => {
      const result = await getSectionPage(sectionType, pageParam);
      return {
        items: result.items,
        currentPage: pageParam,
        hasMore: result.hasMore,
      };
    },
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? lastPage.currentPage + 1 : undefined,
    initialPageParam: 1,
    enabled:
      sectionType.trim().length > 0 &&
      sectionType !== 'my-list' &&
      sectionType !== 'liked-list' &&
      sectionType !== 'continue-watching',
    staleTime: THIRTY_MIN,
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
  excludeKeys,
  viewedKeys = [],
  shownHistory = {},
  rotationSeed = 1,
  referenceNowMs = 0,
  mediaFilter = 'all',
  scope = 'all',
  enabled = true,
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
  excludeKeys: string[];
  viewedKeys?: string[];
  shownHistory?: Record<string, ImpressionEntry>;
  rotationSeed?: number;
  referenceNowMs?: number;
  mediaFilter?: 'all' | 'movie' | 'tv';
  scope?: 'all' | 'kdrama' | 'anime';
  enabled?: boolean;
}) {
  const anchorKey = anchorItems.map((a) => `${a.media_type}:${a.id}`).join(',');
  const genreKey = favoriteGenres.join(',');
  const pairKey = topGenrePairs.map((p) => `${p[0]}-${p[1]}`).join(',');
  const negKey = Object.keys(dislikedGenreWeights).sort().join(',');
  const langKey = preferredLanguages.join(',');
  const searchKey = recentSearchQueries.join('|');
  const ratioBucket = Math.round(tvRatio * 10);
  const voteBucket = avgPreferredVote ? Math.round(avgPreferredVote * 2) : 'any';

  return useQuery<ContentItem[]>({
    queryKey: [
      ...contentKeys.all,
      'personalized',
      scope,
      anchorKey,
      genreKey,
      pairKey,
      negKey,
      langKey,
      ratioBucket,
      preferredMinYear ?? 'any',
      preferredEraYear ?? 'any',
      voteBucket,
      searchKey,
      rotationSeed,
      mediaFilter,
    ],
    queryFn: () =>
      getPersonalizedRecommendations({
        anchorItems,
        favoriteGenres,
        genreWeights,
        topGenrePairs,
        dislikedGenreWeights,
        preferredLanguages,
        tvRatio,
        preferredMinYear,
        preferredEraYear,
        avgPreferredVote,
        avgPreferredPopularity,
        recentSearchQueries,
        excludeKeys,
        viewedKeys,
        shownHistory,
        rotationSeed,
        referenceNowMs,
        mediaFilter,
        scope,
      }),
    staleTime: THIRTY_MIN,
    enabled,
  });
}

export function useNsfwCatalog(
  scope: 'all' | 'kdrama' | 'anime',
  page = 1,
  enabled = true,
  section?: NsfwCatalogSection
) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'nsfw-only-catalog', scope, section ?? 'default', page],
    queryFn: () => getNsfwDiscoveryCatalog(scope, page, section),
    staleTime: THIRTY_MIN,
    enabled: enabled && !isNsfwFilterEnabled(),
  });
}

export function useNsfwCategoryContent(
  categoryId: string,
  scope: 'all' | 'kdrama' | 'anime',
  page = 1,
  enabled = true
) {
  return useQuery<ContentItem[]>({
    queryKey: [...contentKeys.all, 'nsfw-category', scope, categoryId, page],
    queryFn: () => getNsfwCategoryContent(categoryId, scope, page),
    staleTime: THIRTY_MIN,
    enabled: enabled && !isNsfwFilterEnabled() && categoryId !== 'all' && categoryId.length > 0,
  });
}
