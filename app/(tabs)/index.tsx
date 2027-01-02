import { ContentItem } from '@/api/getProviders';
import AnimeVideoPlayerModal from '@/components/AnimeVideoPlayerModal';
import { CategoryModal, CategoryOption, HOME_CATEGORIES } from '@/components/CategoryModal';
import HeroBanner from '@/components/HeroBanner';
import { HorizontalSection } from '@/components/HorizontalSection';
import { LazyNsfwRow } from '@/components/LazyNsfwRow';
import { NetflixRibbon } from '@/components/NetflixBrand';
import { ContinueWatchingCard, POSTER_GAP } from '@/components/NetflixCard';
import { NsfwCategoryOption, NSFW_QUICK_CATEGORIES } from '@/components/NsfwCategoryModal';
import { NsfwFilterBar } from '@/components/NsfwFilterBar';
import { NsfwFilterBadge } from '@/components/NsfwFilterBadge';
import VideoPlayerModal from '@/components/VideoPlayerModal';
import { GENRE_NAMES } from '@/constants/Genres';
import {
  HOME_NSFW_ROTATING_ROWS,
  selectDailyNsfwRows,
} from '@/constants/nsfwCatalog';
import { useDeveloperAccess } from '@/hooks/useDeveloperAccess';
import { ContinueWatchingEntry, useLibrary } from '@/hooks/useLibrary';
import { useTabScrollToTop } from '@/hooks/useTabScrollToTop';
import { isAnimeContentItem } from '@/utils/contentFilter';
import {
  useAnchorRecommendations,
  useContentByGenre,
  useCriticallyAcclaimed,
  useCuratedCollection,
  useDiscoverSomethingNew,
  useHiddenGems,
  useNetflixTop10,
  useNetflixTop10Series,
  useNewReleases,
  useNsfwCatalog,
  useNsfwCategoryContent,
  usePersonalizedRecommendations,
  usePopularAnime,
  usePopularMovies,
  usePopularSeries,
  useSportsContent,
  useTopInIndia,
  useTopKDramas,
  useTrending,
} from '@/hooks/useProviders';
import {
  allocateFeedSections,
  contentKey,
  getRotatedPage,
  ImpressionEntry,
  prioritizeAndRotateItems,
} from '@/utils/feedRotation';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type MediaFilter = 'all' | 'movie' | 'tv';

interface CuratedCollectionConfig {
  key: string;
  title: string;
  movieGenres: string;
  tvGenres: string;
}

const HOME_COLLECTIONS: CuratedCollectionConfig[] = [
  {
    key: 'action-scifi',
    title: 'Action & Sci-Fi Blockbusters',
    movieGenres: '28|878',
    tvGenres: '10759|10765',
  },
  {
    key: 'crime-thriller',
    title: 'Crime, Mystery & Thrillers',
    movieGenres: '80|53|9648',
    tvGenres: '80|9648',
  },
  {
    key: 'comedy',
    title: 'Laugh-Out-Loud Comedies',
    movieGenres: '35',
    tvGenres: '35',
  },
  {
    key: 'drama-romance',
    title: 'Heartfelt Dramas & Romance',
    movieGenres: '18|10749',
    tvGenres: '18',
  },
  {
    key: 'horror',
    title: 'Chills & Supernatural',
    movieGenres: '27',
    tvGenres: '9648,10765',
  },
];

type FeedRowDescriptor =
  | {
      kind: 'core';
      key: string;
      title: string;
      data: ContentItem[];
      isLoading: boolean;
      isError: boolean;
      showNumbers?: boolean;
      showBrandBadges?: boolean;
      viewAllSection?: string;
    }
  | {
      kind: 'acclaimed';
      key: string;
      title: string;
    }
  | {
      kind: 'curated';
      key: string;
      config: CuratedCollectionConfig;
    }
  | {
      kind: 'anime';
      key: string;
      title: string;
    }
  | {
      kind: 'nsfw-lazy';
      key: string;
      title: string;
      categoryId: string;
    };

const LazyAcclaimedRow = React.memo(function LazyAcclaimedRow({
  title,
  mediaFilter,
  rotationSeed,
  shownSnapshot,
  referenceNowMs,
  aboveKeys,
  onItemsDisplayed,
  onContentPress,
  onViewAll,
}: {
  title: string;
  mediaFilter: MediaFilter;
  rotationSeed: number;
  shownSnapshot: Record<string, ImpressionEntry>;
  referenceNowMs: number;
  aboveKeys: Set<string>;
  onItemsDisplayed: (items: ContentItem[]) => void;
  onContentPress: (item: ContentItem) => void;
  onViewAll?: () => void;
}) {
  const page = getRotatedPage('home-acclaimed', rotationSeed, 3);
  const { data = [], isLoading, isError } = useCriticallyAcclaimed(mediaFilter, true, page);

  const displayData = useMemo(() => {
    const rotated = prioritizeAndRotateItems(data, {
      rowKey: 'critically-acclaimed',
      rotationSeed,
      shownSnapshot,
      referenceNowMs,
    });
    const unseen = rotated.filter((item) => !aboveKeys.has(contentKey(item)));
    return (unseen.length >= 6 ? unseen : rotated).slice(0, 14);
  }, [data, rotationSeed, shownSnapshot, referenceNowMs, aboveKeys]);

  useEffect(() => {
    if (displayData.length > 0) onItemsDisplayed(displayData);
  }, [displayData, onItemsDisplayed]);

  return (
    <HorizontalSection
      title={title}
      data={displayData}
      isLoading={isLoading}
      isError={isError}
      showBrandBadges
      onViewAll={onViewAll}
      onContentPress={onContentPress}
    />
  );
});

const LazyCuratedRow = React.memo(function LazyCuratedRow({
  config,
  mediaFilter,
  rotationSeed,
  shownSnapshot,
  referenceNowMs,
  aboveKeys,
  onItemsDisplayed,
  onContentPress,
  onViewAll,
}: {
  config: CuratedCollectionConfig;
  mediaFilter: MediaFilter;
  rotationSeed: number;
  shownSnapshot: Record<string, ImpressionEntry>;
  referenceNowMs: number;
  aboveKeys: Set<string>;
  onItemsDisplayed: (items: ContentItem[]) => void;
  onContentPress: (item: ContentItem) => void;
  onViewAll?: () => void;
}) {
  const page = getRotatedPage(`home-curated-${config.key}`, rotationSeed, 4);
  const { data = [], isLoading, isError } = useCuratedCollection(
    config.key,
    config.movieGenres,
    config.tvGenres,
    mediaFilter,
    true,
    page
  );

  const displayData = useMemo(() => {
    const rotated = prioritizeAndRotateItems(data, {
      rowKey: `curated-${config.key}`,
      rotationSeed,
      shownSnapshot,
      referenceNowMs,
    });
    const unseen = rotated.filter((item) => !aboveKeys.has(contentKey(item)));
    return (unseen.length >= 6 ? unseen : rotated).slice(0, 14);
  }, [data, config.key, rotationSeed, shownSnapshot, referenceNowMs, aboveKeys]);

  useEffect(() => {
    if (displayData.length > 0) onItemsDisplayed(displayData);
  }, [displayData, onItemsDisplayed]);

  return (
    <HorizontalSection
      title={config.title}
      data={displayData}
      isLoading={isLoading}
      isError={isError}
      onViewAll={onViewAll}
      onContentPress={onContentPress}
    />
  );
});

const LazyAnimeRow = React.memo(function LazyAnimeRow({
  title,
  rotationSeed,
  shownSnapshot,
  referenceNowMs,
  aboveKeys,
  onItemsDisplayed,
  onContentPress,
  onViewAll,
}: {
  title: string;
  rotationSeed: number;
  shownSnapshot: Record<string, ImpressionEntry>;
  referenceNowMs: number;
  aboveKeys: Set<string>;
  onItemsDisplayed: (items: ContentItem[]) => void;
  onContentPress: (item: ContentItem) => void;
  onViewAll?: () => void;
}) {
  const page = getRotatedPage('home-anime', rotationSeed, 3);
  const { data = [], isLoading, isError } = usePopularAnime(page);

  const displayData = useMemo(() => {
    const rotated = prioritizeAndRotateItems(data, {
      rowKey: 'anime-row',
      rotationSeed,
      shownSnapshot,
      referenceNowMs,
    });
    const unseen = rotated.filter((item) => !aboveKeys.has(contentKey(item)));
    return (unseen.length >= 6 ? unseen : rotated).slice(0, 14);
  }, [data, rotationSeed, shownSnapshot, referenceNowMs, aboveKeys]);

  useEffect(() => {
    if (displayData.length > 0) onItemsDisplayed(displayData);
  }, [displayData, onItemsDisplayed]);

  return (
    <HorizontalSection
      title={title}
      data={displayData}
      isLoading={isLoading}
      isError={isError}
      showBrandBadges
      onViewAll={onViewAll}
      onContentPress={onContentPress}
    />
  );
});

export default function Index() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const mainListRef = useTabScrollToTop<FlatList>('index');
  const {
    continueWatching,
    tasteProfile,
    rotationSeed,
    sessionShownSnapshot,
    sessionReferenceNowMs,
    bumpRotationSession,
    recordFeedImpressions,
    recordWatch,
    recordView,
    recordCategorySignal,
    removeContinueWatching,
  } = useLibrary();
  const { isDeveloper, nsfwOnly } = useDeveloperAccess();
  const nsfwEnabled = isDeveloper && nsfwOnly;
  const nsfwWorldQuery = useNsfwCatalog('all', 1, nsfwEnabled, 'worldwide-r18');
  const nsfwRomanceQuery = useNsfwCatalog('all', 1, nsfwEnabled, 'erotic-romance');
  const nsfwEuroLatinQuery = useNsfwCatalog('all', 1, nsfwEnabled, 'european-latin-18');
  const nsfwIndianAsianQuery = useNsfwCatalog('all', 1, nsfwEnabled, 'indian-asian-18');
  const nsfwSeriesQuery = useNsfwCatalog('all', 1, nsfwEnabled, 'adult-series');
  const nsfwAnimeQuery = useNsfwCatalog('all', 1, nsfwEnabled, 'anime-18');

  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('all');
  const [selectedCategory, setSelectedCategory] = useState<CategoryOption>(HOME_CATEGORIES[0]);
  const [categoryModalVisible, setCategoryModalVisible] = useState(false);
  const [nsfwCategory, setNsfwCategory] = useState<NsfwCategoryOption>(NSFW_QUICK_CATEGORIES[0]);
  const [nsfwModalVisible, setNsfwModalVisible] = useState(false);
  const nsfwCategoryQuery = useNsfwCategoryContent(
    nsfwCategory.id,
    'all',
    1,
    nsfwEnabled && nsfwCategory.id !== 'all'
  );
  const [scrolledHeader, setScrolledHeader] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [playerState, setPlayerState] = useState<{
    visible: boolean;
    item: ContentItem | null;
    season: number;
    episode: number;
  }>({ visible: false, item: null, season: 1, episode: 1 });

  const newReleasesPage = getRotatedPage('home-new-releases', rotationSeed, 2);
  const popularMoviesPage = getRotatedPage('home-popular-movies', rotationSeed, 4);
  const popularSeriesPage = getRotatedPage('home-popular-series', rotationSeed, 4);
  const indiaPage = getRotatedPage('home-top-india', rotationSeed, 2);
  const kdramaPage = getRotatedPage('home-kdrama', rotationSeed, 3);
  const hiddenGemsPage = getRotatedPage('home-hidden-gems', rotationSeed, 3);
  const discoverNewPage = getRotatedPage('home-discover-new', rotationSeed, 4);
  const genrePage = getRotatedPage('home-top-genre', rotationSeed, 3);

  // Core curated queries (with rotated pages across sessions)
  const trendingDayQuery = useTrending('day', 1);
  const trendingQuery = useTrending('week', 1);
  const netflixTop10Query = useNetflixTop10();
  const netflixSeriesQuery = useNetflixTop10Series();
  const newReleasesQuery = useNewReleases(newReleasesPage);
  const kdramaQuery = useTopKDramas(kdramaPage);
  const popularSeriesQuery = usePopularSeries(popularSeriesPage);
  const popularMoviesQuery = usePopularMovies(popularMoviesPage);
  const topInIndiaQuery = useTopInIndia(indiaPage);
  const hiddenGemsQuery = useHiddenGems(mediaFilter, true, hiddenGemsPage);
  const discoverNewQuery = useDiscoverSomethingNew(
    tasteProfile.favoriteGenres,
    mediaFilter,
    true,
    discoverNewPage
  );
  const topGenreId = tasteProfile.favoriteGenres[0] ?? 0;
  const topGenreName = GENRE_NAMES[topGenreId];
  const personalizedQuery = usePersonalizedRecommendations({
    anchorItems: tasteProfile.anchorItems,
    favoriteGenres: tasteProfile.favoriteGenres,
    genreWeights: tasteProfile.genreWeights,
    topGenrePairs: tasteProfile.topGenrePairs,
    dislikedGenreWeights: tasteProfile.dislikedGenreWeights,
    preferredLanguages: tasteProfile.preferredLanguages,
    tvRatio: tasteProfile.tvRatio,
    preferredMinYear: tasteProfile.preferredMinYear,
    preferredEraYear: tasteProfile.preferredEraYear,
    avgPreferredVote: tasteProfile.avgPreferredVote,
    avgPreferredPopularity: tasteProfile.avgPreferredPopularity,
    recentSearchQueries: tasteProfile.recentSearchQueries,
    excludeKeys: tasteProfile.excludeKeys,
    viewedKeys: tasteProfile.viewedKeys,
    shownHistory: sessionShownSnapshot,
    rotationSeed,
    referenceNowMs: sessionReferenceNowMs,
    mediaFilter,
    enabled: true,
  });
  const anchorRecsQuery = useAnchorRecommendations(tasteProfile.primaryAnchor);
  const topGenrePicksQuery = useContentByGenre(
    topGenreId,
    mediaFilter,
    selectedCategory.id === 'home' && tasteProfile.hasSignals && topGenreId > 0,
    genrePage
  );

  // Active category query when user picks a specific category from Categories modal
  const activeGenreId = selectedCategory.genreId ?? 0;
  const categorySportsQuery = useSportsContent(!!selectedCategory.isSports);
  const categoryAnimeQuery = usePopularAnime(1, !!selectedCategory.isAnime);
  const categoryGenreQuery = useContentByGenre(
    activeGenreId,
    mediaFilter,
    activeGenreId > 0 && !selectedCategory.isSports
  );
  const activeCatData = selectedCategory.isSports
    ? categorySportsQuery.data
    : selectedCategory.isAnime
      ? categoryAnimeQuery.data
      : selectedCategory.isKDrama
        ? kdramaQuery.data
        : categoryGenreQuery.data;
  const activeCatLoading = selectedCategory.isSports
    ? categorySportsQuery.isLoading
    : selectedCategory.isAnime
      ? categoryAnimeQuery.isLoading
      : selectedCategory.isKDrama
        ? kdramaQuery.isLoading
        : categoryGenreQuery.isLoading;
  const activeCatError = selectedCategory.isSports
    ? categorySportsQuery.isError
    : selectedCategory.isAnime
      ? categoryAnimeQuery.isError
      : selectedCategory.isKDrama
        ? kdramaQuery.isError
        : categoryGenreQuery.isError;

  const handleContentPress = useCallback(
    (item: ContentItem) => {
      recordView(item);
      router.push({
        pathname: '/ContentDetail',
        params: { content: JSON.stringify(item) },
      });
    },
    [recordView, router]
  );

  const handlePlayItem = useCallback(
    (item: ContentItem, season = 1, episode = 1) => {
      recordWatch(item, season, episode);
      setPlayerState({ visible: true, item, season, episode });
    },
    [recordWatch]
  );

  const handleContinuePlay = useCallback(
    (entry: ContinueWatchingEntry) => {
      handlePlayItem(entry.item, entry.season ?? 1, entry.episode ?? 1);
    },
    [handlePlayItem]
  );

  const handleViewAll = useCallback(
    (section: string, title?: string) => {
      router.push({
        pathname: '/ViewAll',
        params: title ? { section, title } : { section },
      });
    },
    [router]
  );

  const handleScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offsetY = e.nativeEvent.contentOffset.y;
    setScrolledHeader((prev) => (offsetY > 40 ? true : prev && offsetY > 24));
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    bumpRotationSession();
    await Promise.allSettled([
      personalizedQuery.refetch(),
      trendingDayQuery.refetch(),
      trendingQuery.refetch(),
      netflixTop10Query.refetch(),
      netflixSeriesQuery.refetch(),
      newReleasesQuery.refetch(),
      hiddenGemsQuery.refetch(),
      discoverNewQuery.refetch(),
      popularMoviesQuery.refetch(),
      popularSeriesQuery.refetch(),
      topInIndiaQuery.refetch(),
    ]);
    setRefreshing(false);
  }, [
    bumpRotationSession,
    personalizedQuery,
    trendingDayQuery,
    trendingQuery,
    netflixTop10Query,
    netflixSeriesQuery,
    newReleasesQuery,
    hiddenGemsQuery,
    discoverNewQuery,
    popularMoviesQuery,
    popularSeriesQuery,
    topInIndiaQuery,
  ]);

  const filterByMedia = useCallback(
    (items: ContentItem[] = []) => {
      if (mediaFilter === 'all') return items;
      return items.filter((item) => item.media_type === mediaFilter);
    },
    [mediaFilter]
  );

  const heroItem = useMemo(() => {
    if (isDeveloper && nsfwOnly) {
      if (nsfwCategory.id !== 'all' && nsfwCategoryQuery.data?.[0]) {
        return nsfwCategoryQuery.data[0];
      }
      return nsfwWorldQuery.data?.[0] ?? nsfwRomanceQuery.data?.[0] ?? null;
    }
    if (
      selectedCategory.genreId ||
      selectedCategory.isSports ||
      selectedCategory.isAnime ||
      selectedCategory.isKDrama
    ) {
      if (activeCatData && activeCatData.length > 0) return activeCatData[0];
    }
    if (mediaFilter === 'tv') {
      return netflixSeriesQuery.data?.[0] ?? popularSeriesQuery.data?.[0] ?? null;
    }
    if (mediaFilter === 'movie') {
      return netflixTop10Query.data?.[0] ?? popularMoviesQuery.data?.[0] ?? null;
    }
    return (
      trendingQuery.data?.[0] ??
      netflixTop10Query.data?.[0] ??
      newReleasesQuery.data?.[0] ??
      null
    );
  }, [
    isDeveloper,
    nsfwOnly,
    nsfwCategory.id,
    nsfwCategoryQuery.data,
    nsfwWorldQuery.data,
    nsfwRomanceQuery.data,
    selectedCategory,
    activeCatData,
    mediaFilter,
    netflixSeriesQuery.data,
    popularSeriesQuery.data,
    netflixTop10Query.data,
    popularMoviesQuery.data,
    trendingQuery.data,
    newReleasesQuery.data,
  ]);

  const heroLoading =
    isDeveloper && nsfwOnly
      ? nsfwWorldQuery.isLoading || nsfwRomanceQuery.isLoading
      : trendingQuery.isLoading || netflixTop10Query.isLoading || netflixSeriesQuery.isLoading;

  const allCoreFailed =
    !heroItem &&
    !heroLoading &&
    (isDeveloper && nsfwOnly
      ? nsfwWorldQuery.isError && nsfwRomanceQuery.isError && nsfwSeriesQuery.isError
      : trendingQuery.isError && netflixTop10Query.isError && newReleasesQuery.isError);

  const { feedRows, coreSeenKeys } = useMemo(() => {
    const excludeSet = new Set(tasteProfile.excludeKeys);
    if (isDeveloper && nsfwOnly) {
      const nsfwEntries: {
        row: Extract<FeedRowDescriptor, { kind: 'core' }>;
        rotationStrength?: number;
      }[] = [];

      if (nsfwCategory.id !== 'all') {
        nsfwEntries.push({
          row: {
            kind: 'core' as const,
            key: `all-nsfw-cat-${nsfwCategory.id}`,
            title: `Top in ${nsfwCategory.label}`,
            data: nsfwCategoryQuery.data ?? [],
            isLoading: nsfwCategoryQuery.isLoading,
            isError: nsfwCategoryQuery.isError,
            showBrandBadges: true,
            viewAllSection: `nsfw-cat:${nsfwCategory.id}:all`,
          },
        });
      }

      nsfwEntries.push({
        row: {
          kind: 'core' as const,
          key: 'all-nsfw-personalized',
          title: 'Recommended for You',
          data: personalizedQuery.data ?? [],
          isLoading: personalizedQuery.isLoading,
          isError: personalizedQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'nsfw:all:worldwide-r18',
        },
        rotationStrength: 3.0,
      });

      const nsfwAnchorItems = filterByMedia(anchorRecsQuery.data ?? []);
      if (
        tasteProfile.hasSignals &&
        tasteProfile.primaryAnchor &&
        (anchorRecsQuery.isLoading || nsfwAnchorItems.length > 0)
      ) {
        nsfwEntries.push({
          row: {
            kind: 'core' as const,
            key: `all-nsfw-anchor-${tasteProfile.primaryAnchor.media_type}-${tasteProfile.primaryAnchor.id}`,
            title: tasteProfile.anchorReason,
            data: nsfwAnchorItems,
            isLoading: anchorRecsQuery.isLoading,
            isError: anchorRecsQuery.isError,
            viewAllSection: `because:${tasteProfile.primaryAnchor.media_type}:${tasteProfile.primaryAnchor.id}`,
          },
        });
      }

      if (tasteProfile.hasSignals && topGenreId > 0 && topGenreName) {
        const genrePicks = topGenrePicksQuery.data ?? [];
        if (topGenrePicksQuery.isLoading || genrePicks.length > 0) {
          nsfwEntries.push({
            row: {
              kind: 'core' as const,
              key: `all-nsfw-genre-${topGenreId}`,
              title: `Because You Like ${topGenreName}`,
              data: genrePicks,
              isLoading: topGenrePicksQuery.isLoading,
              isError: topGenrePicksQuery.isError,
              viewAllSection: `genre:${topGenreId}:${mediaFilter}`,
            },
          });
        }
      }

      nsfwEntries.push(
        {
          row: {
            kind: 'core' as const,
            key: 'all-nsfw-worldwide',
            title: 'Worldwide 18+ & Uncensored Cinema',
            data: nsfwWorldQuery.data ?? [],
            isLoading: nsfwWorldQuery.isLoading,
            isError: nsfwWorldQuery.isError,
            showBrandBadges: true,
            viewAllSection: 'nsfw:all:worldwide-r18',
          },
        },
        {
          row: {
            kind: 'core' as const,
            key: 'all-nsfw-romance',
            title: 'Global Erotica & Softcore',
            data: nsfwRomanceQuery.data ?? [],
            isLoading: nsfwRomanceQuery.isLoading,
            isError: nsfwRomanceQuery.isError,
            viewAllSection: 'nsfw:all:erotic-romance',
          },
        },
        {
          row: {
            kind: 'core' as const,
            key: 'all-nsfw-eurolatin',
            title: 'European & Latin 18+ Films',
            data: nsfwEuroLatinQuery.data ?? [],
            isLoading: nsfwEuroLatinQuery.isLoading,
            isError: nsfwEuroLatinQuery.isError,
            viewAllSection: 'nsfw:all:european-latin-18',
          },
        },
        {
          row: {
            kind: 'core' as const,
            key: 'all-nsfw-indianasian',
            title: 'Indian & Asian 18+ Cinema',
            data: nsfwIndianAsianQuery.data ?? [],
            isLoading: nsfwIndianAsianQuery.isLoading,
            isError: nsfwIndianAsianQuery.isError,
            viewAllSection: 'nsfw:all:indian-asian-18',
          },
        },
        {
          row: {
            kind: 'core' as const,
            key: 'all-nsfw-series',
            title: '18+ Adult Series & Ecchi',
            data: nsfwSeriesQuery.data ?? [],
            isLoading: nsfwSeriesQuery.isLoading,
            isError: nsfwSeriesQuery.isError,
            viewAllSection: 'nsfw:all:adult-series',
          },
        },
        {
          row: {
            kind: 'core' as const,
            key: 'all-nsfw-anime',
            title: '18+ Anime & Hentai OVAs',
            data: nsfwAnimeQuery.data ?? [],
            isLoading: nsfwAnimeQuery.isLoading,
            isError: nsfwAnimeQuery.isError,
            viewAllSection: 'nsfw:all:anime-18',
          },
        }
      );

      const allocatedNsfw = allocateFeedSections(nsfwEntries, {
        rotationSeed,
        shownSnapshot: sessionShownSnapshot,
        referenceNowMs: sessionReferenceNowMs,
        excludeKeys: excludeSet,
      });
      const nsfwSeen = new Set<string>();
      for (const row of allocatedNsfw) {
        for (const item of row.data) {
          nsfwSeen.add(contentKey(item));
        }
      }
      const rotatedExtra: FeedRowDescriptor[] = selectDailyNsfwRows(
        HOME_NSFW_ROTATING_ROWS,
        8,
        rotationSeed
      ).map((spec) => ({
        kind: 'nsfw-lazy' as const,
        key: `all-nsfw-rot-${spec.id}`,
        title: spec.title,
        categoryId: spec.categoryId,
      }));
      return { feedRows: [...allocatedNsfw, ...rotatedExtra], coreSeenKeys: nsfwSeen };
    }

    const coreEntries: {
      row: Extract<FeedRowDescriptor, { kind: 'core' }>;
      showNumbers?: boolean;
      preserveRankOrder?: boolean;
      rotationStrength?: number;
      minItems?: number;
      maxItems?: number;
    }[] = [];

    if (
      selectedCategory.genreId ||
      selectedCategory.isSports ||
      selectedCategory.isAnime ||
      selectedCategory.isKDrama
    ) {
      const catViewAll = selectedCategory.isSports
        ? 'sports'
        : selectedCategory.isAnime
          ? 'anime-popular'
          : selectedCategory.isKDrama
            ? 'kdrama'
            : `genre:${selectedCategory.genreId}:${mediaFilter}`;
      coreEntries.push({
        row: {
          kind: 'core',
          key: `selected-cat-${selectedCategory.id}`,
          title: `Top in ${selectedCategory.label}`,
          data: filterByMedia(activeCatData ?? []),
          isLoading: activeCatLoading,
          isError: activeCatError,
          showBrandBadges: true,
          viewAllSection: catViewAll,
        },
      });
    }

    if (selectedCategory.id === 'home') {
      coreEntries.push({
        row: {
          kind: 'core',
          key: 'personalized-top-picks',
          title: 'Recommended for You',
          data: personalizedQuery.data ?? [],
          isLoading: personalizedQuery.isLoading,
          isError: personalizedQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'discover-new',
        },
        rotationStrength: 3.0,
      });

      const anchorItems = filterByMedia(anchorRecsQuery.data ?? []);
      if (
        tasteProfile.hasSignals &&
        tasteProfile.primaryAnchor &&
        (anchorRecsQuery.isLoading || anchorItems.length > 0)
      ) {
        coreEntries.push({
          row: {
            kind: 'core',
            key: `anchor-recs-${tasteProfile.primaryAnchor.media_type}-${tasteProfile.primaryAnchor.id}`,
            title: tasteProfile.anchorReason,
            data: anchorItems,
            isLoading: anchorRecsQuery.isLoading,
            isError: anchorRecsQuery.isError,
            viewAllSection: `because:${tasteProfile.primaryAnchor.media_type}:${tasteProfile.primaryAnchor.id}`,
          },
        });
      }

      if (tasteProfile.hasSignals && topGenreId > 0 && topGenreName) {
        const genrePicks = topGenrePicksQuery.data ?? [];
        if (topGenrePicksQuery.isLoading || genrePicks.length > 0) {
          coreEntries.push({
            row: {
              kind: 'core',
              key: `favorite-genre-${topGenreId}`,
              title: `Because You Like ${topGenreName}`,
              data: genrePicks,
              isLoading: topGenrePicksQuery.isLoading,
              isError: topGenrePicksQuery.isError,
              viewAllSection: `genre:${topGenreId}:${mediaFilter}`,
            },
          });
        }
      }
    }

    if (mediaFilter !== 'tv') {
      coreEntries.push({
        row: {
          kind: 'core',
          key: 'top10-movies',
          title: 'Top 10 Movies Today',
          data: netflixTop10Query.data ?? [],
          isLoading: netflixTop10Query.isLoading,
          isError: netflixTop10Query.isError,
          showNumbers: true,
          viewAllSection: 'netflix-top10',
        },
        showNumbers: true,
        preserveRankOrder: true,
        minItems: 10,
        maxItems: 10,
      });
    }

    coreEntries.push({
      row: {
        kind: 'core',
        key: 'trending-today',
        title: 'Trending Today',
        data: filterByMedia(trendingDayQuery.data ?? []),
        isLoading: trendingDayQuery.isLoading,
        isError: trendingDayQuery.isError,
        showBrandBadges: true,
        viewAllSection: 'trending-today',
      },
      rotationStrength: 4.5,
    });

    coreEntries.push({
      row: {
        kind: 'core',
        key: 'trending-week',
        title: 'Popular This Week',
        data: filterByMedia(trendingQuery.data ?? []),
        isLoading: trendingQuery.isLoading,
        isError: trendingQuery.isError,
        showBrandBadges: true,
        viewAllSection: 'trending-week',
      },
      rotationStrength: 5.5,
    });

    if (mediaFilter !== 'movie') {
      coreEntries.push({
        row: {
          kind: 'core',
          key: 'top10-series',
          title: 'Top 10 TV Shows Today',
          data: netflixSeriesQuery.data ?? [],
          isLoading: netflixSeriesQuery.isLoading,
          isError: netflixSeriesQuery.isError,
          showNumbers: true,
          viewAllSection: 'netflix-top10-series',
        },
        showNumbers: true,
        preserveRankOrder: true,
        minItems: 10,
        maxItems: 10,
      });
    }

    if (mediaFilter !== 'tv') {
      coreEntries.push({
        row: {
          kind: 'core',
          key: 'new-releases',
          title: 'Recently Released',
          data: newReleasesQuery.data ?? [],
          isLoading: newReleasesQuery.isLoading,
          isError: newReleasesQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'new-releases',
        },
      });
    }

    coreEntries.push({
      row: {
        kind: 'core',
        key: 'hidden-gems',
        title: 'Hidden Gems',
        data: hiddenGemsQuery.data ?? [],
        isLoading: hiddenGemsQuery.isLoading,
        isError: hiddenGemsQuery.isError,
        showBrandBadges: true,
        viewAllSection: 'hidden-gems',
      },
      rotationStrength: 7.5,
    });

    coreEntries.push({
      row: {
        kind: 'core',
        key: 'discover-new',
        title: 'Discover Something New',
        data: discoverNewQuery.data ?? [],
        isLoading: discoverNewQuery.isLoading,
        isError: discoverNewQuery.isError,
        viewAllSection: 'discover-new',
      },
      rotationStrength: 8.0,
    });

    if (mediaFilter !== 'tv') {
      coreEntries.push({
        row: {
          kind: 'core',
          key: 'top-india',
          title: 'Top 10 in India',
          data: topInIndiaQuery.data ?? [],
          isLoading: topInIndiaQuery.isLoading,
          isError: topInIndiaQuery.isError,
          showNumbers: true,
          viewAllSection: 'top-india',
        },
        showNumbers: true,
        preserveRankOrder: true,
        minItems: 10,
        maxItems: 10,
      });

      coreEntries.push({
        row: {
          kind: 'core',
          key: 'popular-movies',
          title: 'Popular Movies',
          data: popularMoviesQuery.data ?? [],
          isLoading: popularMoviesQuery.isLoading,
          isError: popularMoviesQuery.isError,
          viewAllSection: 'popular-movies',
        },
      });
    }

    if (mediaFilter !== 'movie') {
      coreEntries.push({
        row: {
          kind: 'core',
          key: 'popular-series',
          title: 'Popular TV Shows',
          data: popularSeriesQuery.data ?? [],
          isLoading: popularSeriesQuery.isLoading,
          isError: popularSeriesQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'popular-series',
        },
      });

      coreEntries.push({
        row: {
          kind: 'core',
          key: 'kdrama-row',
          title: 'K-Dramas',
          data: kdramaQuery.data ?? [],
          isLoading: kdramaQuery.isLoading,
          isError: kdramaQuery.isError,
          viewAllSection: 'kdrama',
        },
      });
    }

    const allocatedCore = allocateFeedSections(coreEntries, {
      rotationSeed,
      shownSnapshot: sessionShownSnapshot,
      referenceNowMs: sessionReferenceNowMs,
      excludeKeys: excludeSet,
    });

    const seenKeys = new Set<string>();
    for (const row of allocatedCore) {
      for (const item of row.data) {
        seenKeys.add(contentKey(item));
      }
    }

    const allRows: FeedRowDescriptor[] = [...allocatedCore];
    if (mediaFilter !== 'movie') {
      allRows.push({
        kind: 'anime',
        key: 'anime-row',
        title: 'Bingeworthy Anime',
      });
    }

    allRows.push({
      kind: 'acclaimed',
      key: 'critically-acclaimed',
      title: 'Critically Acclaimed',
    });

    for (const cfg of HOME_COLLECTIONS) {
      allRows.push({
        kind: 'curated',
        key: `curated-${cfg.key}`,
        config: cfg,
      });
    }

    return { feedRows: allRows, coreSeenKeys: seenKeys };
  }, [
    isDeveloper,
    nsfwOnly,
    nsfwCategory,
    nsfwCategoryQuery.data,
    nsfwCategoryQuery.isLoading,
    nsfwCategoryQuery.isError,
    nsfwWorldQuery.data,
    nsfwWorldQuery.isLoading,
    nsfwWorldQuery.isError,
    nsfwRomanceQuery.data,
    nsfwRomanceQuery.isLoading,
    nsfwRomanceQuery.isError,
    nsfwEuroLatinQuery.data,
    nsfwEuroLatinQuery.isLoading,
    nsfwEuroLatinQuery.isError,
    nsfwIndianAsianQuery.data,
    nsfwIndianAsianQuery.isLoading,
    nsfwIndianAsianQuery.isError,
    nsfwSeriesQuery.data,
    nsfwSeriesQuery.isLoading,
    nsfwSeriesQuery.isError,
    nsfwAnimeQuery.data,
    nsfwAnimeQuery.isLoading,
    nsfwAnimeQuery.isError,
    selectedCategory,
    mediaFilter,
    filterByMedia,
    activeCatData,
    activeCatLoading,
    activeCatError,
    netflixTop10Query.data,
    netflixTop10Query.isLoading,
    netflixTop10Query.isError,
    trendingDayQuery.data,
    trendingDayQuery.isLoading,
    trendingDayQuery.isError,
    netflixSeriesQuery.data,
    netflixSeriesQuery.isLoading,
    netflixSeriesQuery.isError,
    trendingQuery.data,
    trendingQuery.isLoading,
    trendingQuery.isError,
    newReleasesQuery.data,
    newReleasesQuery.isLoading,
    newReleasesQuery.isError,
    hiddenGemsQuery.data,
    hiddenGemsQuery.isLoading,
    hiddenGemsQuery.isError,
    discoverNewQuery.data,
    discoverNewQuery.isLoading,
    discoverNewQuery.isError,
    topInIndiaQuery.data,
    topInIndiaQuery.isLoading,
    topInIndiaQuery.isError,
    popularMoviesQuery.data,
    popularMoviesQuery.isLoading,
    popularMoviesQuery.isError,
    popularSeriesQuery.data,
    popularSeriesQuery.isLoading,
    popularSeriesQuery.isError,
    kdramaQuery.data,
    kdramaQuery.isLoading,
    kdramaQuery.isError,
    tasteProfile,
    personalizedQuery.data,
    personalizedQuery.isLoading,
    personalizedQuery.isError,
    anchorRecsQuery.data,
    anchorRecsQuery.isLoading,
    anchorRecsQuery.isError,
    topGenreId,
    topGenreName,
    topGenrePicksQuery.data,
    topGenrePicksQuery.isLoading,
    topGenrePicksQuery.isError,
    rotationSeed,
    sessionShownSnapshot,
    sessionReferenceNowMs,
  ]);

  useEffect(() => {
    const displayed: ContentItem[] = [];
    for (const row of feedRows) {
      if (row.kind === 'core' && row.data.length > 0) {
        displayed.push(...row.data);
      }
    }
    if (displayed.length > 0) {
      recordFeedImpressions(displayed);
    }
  }, [feedRows, recordFeedImpressions]);

  const filteredContinueWatching = useMemo(() => {
    if (mediaFilter === 'all') return continueWatching;
    return continueWatching.filter((entry) => entry.item.media_type === mediaFilter);
  }, [continueWatching, mediaFilter]);

  const headerTop = insets.top + 8;
  const heroTopPadding = headerTop + 92;

  const ListHeader = useMemo(
    () => (
      <View>
        <HeroBanner
          item={heroItem}
          isLoading={heroLoading}
          onPress={handleContentPress}
          onPlay={(item) => handlePlayItem(item)}
          topPadding={heroTopPadding}
        />

        {allCoreFailed && (
          <View style={[styles.errorStateBox, { paddingTop: heroTopPadding + 48 }]}>
            <Text style={styles.errorStateTitle}>Unable to load catalog</Text>
            <Text style={styles.errorStateSub}>
              {trendingQuery.error instanceof Error
                ? trendingQuery.error.message
                : 'Please check your internet connection and try again.'}
            </Text>
            <Pressable onPress={onRefresh} style={styles.retryBtn}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </Pressable>
          </View>
        )}

        {filteredContinueWatching.length > 0 && (
          <View style={styles.cwSection}>
            <Pressable
              onPress={() => handleViewAll('continue-watching', 'Continue Watching')}
              style={styles.cwHeaderRow}
            >
              <Text style={styles.cwHeaderTitle}>Continue Watching for You</Text>
              <ChevronRight size={18} color="#B3B3B3" />
            </Pressable>
            <FlatList
              horizontal
              data={filteredContinueWatching}
              keyExtractor={(entry) => `cw-${entry.item.media_type}-${entry.item.id}`}
              renderItem={({ item: entry }) => (
                <ContinueWatchingCard
                  entry={entry}
                  onPlay={handleContinuePlay}
                  onInfo={handleContentPress}
                  onRemove={removeContinueWatching}
                />
              )}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.cwList}
              ItemSeparatorComponent={CwSeparator}
            />
          </View>
        )}
      </View>
    ),
    [
      heroItem,
      heroLoading,
      allCoreFailed,
      trendingQuery.error,
      onRefresh,
      handleContentPress,
      handlePlayItem,
      handleViewAll,
      heroTopPadding,
      filteredContinueWatching,
      handleContinuePlay,
      removeContinueWatching,
    ]
  );

  const renderSection = useCallback(
    ({ item }: { item: FeedRowDescriptor }) => {
      if (item.kind === 'acclaimed') {
        return (
          <LazyAcclaimedRow
            title={item.title}
            mediaFilter={mediaFilter}
            rotationSeed={rotationSeed}
            shownSnapshot={sessionShownSnapshot}
            referenceNowMs={sessionReferenceNowMs}
            aboveKeys={coreSeenKeys}
            onItemsDisplayed={recordFeedImpressions}
            onViewAll={() => handleViewAll('acclaimed', item.title)}
            onContentPress={handleContentPress}
          />
        );
      }
      if (item.kind === 'curated') {
        return (
          <LazyCuratedRow
            config={item.config}
            mediaFilter={mediaFilter}
            rotationSeed={rotationSeed}
            shownSnapshot={sessionShownSnapshot}
            referenceNowMs={sessionReferenceNowMs}
            aboveKeys={coreSeenKeys}
            onItemsDisplayed={recordFeedImpressions}
            onViewAll={() =>
              handleViewAll(`curated:${item.config.key}:${mediaFilter}`, item.config.title)
            }
            onContentPress={handleContentPress}
          />
        );
      }
      if (item.kind === 'anime') {
        return (
          <LazyAnimeRow
            title={item.title}
            rotationSeed={rotationSeed}
            shownSnapshot={sessionShownSnapshot}
            referenceNowMs={sessionReferenceNowMs}
            aboveKeys={coreSeenKeys}
            onItemsDisplayed={recordFeedImpressions}
            onViewAll={() => handleViewAll('anime-popular', item.title)}
            onContentPress={handleContentPress}
          />
        );
      }
      if (item.kind === 'nsfw-lazy') {
        return (
          <LazyNsfwRow
            title={item.title}
            categoryId={item.categoryId}
            scope="all"
            rotationSeed={rotationSeed}
            shownSnapshot={sessionShownSnapshot}
            referenceNowMs={sessionReferenceNowMs}
            aboveKeys={coreSeenKeys}
            onItemsDisplayed={recordFeedImpressions}
            onViewAll={() => handleViewAll(`nsfw-cat:${item.categoryId}:all`, item.title)}
            onContentPress={handleContentPress}
          />
        );
      }

      return (
        <HorizontalSection
          title={item.title}
          data={item.data}
          isLoading={item.isLoading}
          isError={item.isError}
          showNumbers={item.showNumbers}
          showBrandBadges={item.showBrandBadges}
          onViewAll={
            item.viewAllSection
              ? () => handleViewAll(item.viewAllSection!, item.title)
              : undefined
          }
          onContentPress={handleContentPress}
        />
      );
    },
    [
      mediaFilter,
      rotationSeed,
      sessionShownSnapshot,
      sessionReferenceNowMs,
      coreSeenKeys,
      recordFeedImpressions,
      handleContentPress,
      handleViewAll,
    ]
  );

  const hasActiveFilter = mediaFilter !== 'all' || selectedCategory.id !== 'home';

  const resetFilters = () => {
    setMediaFilter('all');
    setSelectedCategory(HOME_CATEGORIES[0]);
  };

  return (
    <View style={styles.container}>
      {/* Sticky Netflix translucent top header + filter pills */}
      <View
        style={[
          styles.stickyHeader,
          { paddingTop: headerTop },
          scrolledHeader && styles.stickyHeaderSolid,
        ]}
      >
        {!scrolledHeader && (
          <LinearGradient
            colors={['rgba(0,0,0,0.88)', 'rgba(0,0,0,0.5)', 'transparent']}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        )}

        <View style={styles.topRow}>
          <View style={styles.brandRow}>
            <NetflixRibbon width={20} height={34} />
            <Text style={styles.brandLabel}>
              {mediaFilter === 'tv'
                ? 'TV Shows'
                : mediaFilter === 'movie'
                  ? 'Movies'
                  : selectedCategory.id !== 'home'
                    ? selectedCategory.label
                    : 'For You'}
            </Text>
          </View>

          <Pressable
            onPress={() =>
              router.navigate({
                pathname: '/(tabs)/search',
                params: { scope: 'all', ts: String(Date.now()) },
              })
            }
            style={({ pressed }) => [styles.searchBtn, pressed && { opacity: 0.7 }]}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Search"
          >
            <Search size={23} color="#FFFFFF" strokeWidth={2.2} />
          </Pressable>
        </View>

        {isDeveloper && nsfwOnly ? (
          <NsfwFilterBar
            scope="all"
            selectedCategory={nsfwCategory}
            onSelectCategory={setNsfwCategory}
            modalVisible={nsfwModalVisible}
            onOpenModal={() => setNsfwModalVisible(true)}
            onCloseModal={() => setNsfwModalVisible(false)}
          />
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pillRow}
          >
            {hasActiveFilter && (
              <Pressable onPress={resetFilters} style={styles.clearPill}>
                <X size={15} color="#FFFFFF" />
              </Pressable>
            )}

            {mediaFilter !== 'movie' && (
              <Pressable
                onPress={() => setMediaFilter((prev) => (prev === 'tv' ? 'all' : 'tv'))}
                style={[styles.pill, mediaFilter === 'tv' && styles.pillActive]}
              >
                <Text style={[styles.pillText, mediaFilter === 'tv' && styles.pillTextActive]}>
                  TV Shows
                </Text>
              </Pressable>
            )}

            {mediaFilter !== 'tv' && (
              <Pressable
                onPress={() => setMediaFilter((prev) => (prev === 'movie' ? 'all' : 'movie'))}
                style={[styles.pill, mediaFilter === 'movie' && styles.pillActive]}
              >
                <Text style={[styles.pillText, mediaFilter === 'movie' && styles.pillTextActive]}>
                  Movies
                </Text>
              </Pressable>
            )}

            <Pressable
              onPress={() => setCategoryModalVisible(true)}
              style={[
                styles.pill,
                styles.categoryPill,
                selectedCategory.id !== 'home' && styles.pillActive,
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  selectedCategory.id !== 'home' && styles.pillTextActive,
                ]}
              >
                {selectedCategory.id === 'home' ? 'Categories' : selectedCategory.label}
              </Text>
              <ChevronDown
                size={14}
                color={selectedCategory.id !== 'home' ? '#000000' : '#E5E5E5'}
              />
            </Pressable>

            <NsfwFilterBadge />
          </ScrollView>
        )}
      </View>

      <FlatList
        ref={mainListRef}
        data={feedRows}
        keyExtractor={(item) => item.key}
        renderItem={renderSection}
        ListHeaderComponent={ListHeader}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.feedContent}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        initialNumToRender={5}
        maxToRenderPerBatch={3}
        windowSize={5}
        removeClippedSubviews
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#84CC16"
            colors={['#84CC16']}
            progressViewOffset={heroTopPadding}
          />
        }
      />

      <CategoryModal
        visible={categoryModalVisible}
        selectedId={selectedCategory.id}
        onSelect={(cat) => {
          setSelectedCategory(cat);
          if (cat.genreId) recordCategorySignal(cat.genreId);
        }}
        onClose={() => setCategoryModalVisible(false)}
      />

      {playerState.item &&
        (isAnimeContentItem(playerState.item) ? (
          <AnimeVideoPlayerModal
            visible={playerState.visible}
            onClose={() => setPlayerState((prev) => ({ ...prev, visible: false }))}
            mediaType={playerState.item.media_type}
            contentId={playerState.item.id}
            season={playerState.season}
            episode={playerState.episode}
            title={
              playerState.item.media_type === 'movie'
                ? playerState.item.title
                : playerState.item.name || playerState.item.title
            }
            item={playerState.item}
          />
        ) : (
          <VideoPlayerModal
            visible={playerState.visible}
            onClose={() => setPlayerState((prev) => ({ ...prev, visible: false }))}
            mediaType={playerState.item.media_type}
            contentId={playerState.item.id}
            season={playerState.season}
            episode={playerState.episode}
            title={
              playerState.item.media_type === 'movie'
                ? playerState.item.title
                : playerState.item.name || playerState.item.title
            }
            item={playerState.item}
          />
        ))}
    </View>
  );
}

const CwSeparator = () => <View style={{ width: POSTER_GAP }} />;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  stickyHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  stickyHeaderSolid: {
    backgroundColor: 'rgba(10, 10, 10, 0.94)',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  brandLabel: {
    fontSize: 21,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  searchBtn: {
    padding: 4,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  clearPill: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pill: {
    height: 30,
    paddingHorizontal: 14,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.38)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  categoryPill: {
    flexDirection: 'row',
    gap: 4,
  },
  pillActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  pillText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#E5E5E5',
  },
  pillTextActive: {
    color: '#000000',
  },
  feedContent: {
    paddingBottom: 98,
  },
  cwSection: {
    marginBottom: 24,
  },
  cwHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  cwHeaderTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  cwList: {
    paddingHorizontal: 14,
  },
  errorStateBox: {
    paddingHorizontal: 32,
    paddingBottom: 48,
    alignItems: 'center',
  },
  errorStateTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 6,
  },
  errorStateSub: {
    color: '#A3A3A3',
    fontSize: 13.5,
    textAlign: 'center',
    marginBottom: 18,
  },
  retryBtn: {
    backgroundColor: '#65A30D',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 4,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
