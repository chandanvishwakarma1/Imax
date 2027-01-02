import { ContentItem } from '@/api/getProviders';
import { CategoryModal, CategoryOption } from '@/components/CategoryModal';
import HeroBanner from '@/components/HeroBanner';
import { HorizontalSection } from '@/components/HorizontalSection';
import { LazyNsfwRow } from '@/components/LazyNsfwRow';
import { NetflixRibbon } from '@/components/NetflixBrand';
import { NsfwCategoryOption, NSFW_QUICK_CATEGORIES } from '@/components/NsfwCategoryModal';
import { NsfwFilterBar } from '@/components/NsfwFilterBar';
import { NsfwFilterBadge } from '@/components/NsfwFilterBadge';
import AnimeVideoPlayerModal from '@/components/AnimeVideoPlayerModal';
import {
  ANIME_NSFW_ROTATING_ROWS,
  selectDailyNsfwRows,
} from '@/constants/nsfwCatalog';
import { useDeveloperAccess } from '@/hooks/useDeveloperAccess';
import { useLibrary } from '@/hooks/useLibrary';
import { useTabScrollToTop } from '@/hooks/useTabScrollToTop';
import {
  useAnchorRecommendations,
  useAnimeContentByGenre,
  useAnimeMovies,
  useAnimeSfwFilter,
  useAnimeTabFeedsBatch,
  useNsfwAnimeBatch,
  useNsfwCategoryContent,
  usePersonalizedRecommendations,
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
import { ChevronDown, Search } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type AnimeFilter = 'all' | 'action' | 'fantasy' | 'comedy' | 'drama' | 'films';

const ANIME_FILTERS: { key: AnimeFilter; label: string; genreId?: number }[] = [
  { key: 'all', label: 'All' },
  { key: 'action', label: 'Action & Adventure', genreId: 10759 },
  { key: 'fantasy', label: 'Sci-Fi & Fantasy', genreId: 10765 },
  { key: 'comedy', label: 'Comedy', genreId: 35 },
  { key: 'drama', label: 'Drama & Mystery', genreId: 18 },
  { key: 'films', label: 'Anime Films' },
];

type AnimeRow =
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
      kind: 'genre';
      key: string;
      title: string;
      genreId: number;
    }
  | {
      kind: 'films';
      key: string;
      title: string;
    }
  | {
      kind: 'nsfw-lazy';
      key: string;
      title: string;
      categoryId: string;
    };

const LazyAnimeCuratedRow = React.memo(function LazyAnimeCuratedRow({
  title,
  genreId,
  rotationSeed,
  shownSnapshot,
  referenceNowMs,
  aboveKeys,
  onItemsDisplayed,
  onContentPress,
  onViewAll,
}: {
  title: string;
  genreId: number;
  rotationSeed: number;
  shownSnapshot: Record<string, ImpressionEntry>;
  referenceNowMs: number;
  aboveKeys: Set<string>;
  onItemsDisplayed: (items: ContentItem[]) => void;
  onContentPress: (item: ContentItem) => void;
  onViewAll?: () => void;
}) {
  const page = getRotatedPage(`anime-genre-${genreId}`, rotationSeed, 3);
  const { data = [], isLoading, isError } = useAnimeContentByGenre(genreId, true, page);

  const displayData = useMemo(() => {
    const rotated = prioritizeAndRotateItems(data, {
      rowKey: `anime-curated-${genreId}`,
      rotationSeed,
      shownSnapshot,
      referenceNowMs,
    });
    const unseen = rotated.filter((item) => !aboveKeys.has(contentKey(item)));
    return (unseen.length >= 6 ? unseen : rotated).slice(0, 14);
  }, [data, genreId, rotationSeed, shownSnapshot, referenceNowMs, aboveKeys]);

  useEffect(() => {
    if (displayData.length > 0) onItemsDisplayed(displayData);
  }, [displayData, onItemsDisplayed]);

  return (
    <HorizontalSection
      title={title}
      data={displayData}
      isLoading={isLoading}
      isError={isError}
      onViewAll={onViewAll}
      onContentPress={onContentPress}
    />
  );
});

const LazyAnimeFilmsRow = React.memo(function LazyAnimeFilmsRow({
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
  const page = getRotatedPage('anime-films', rotationSeed, 3);
  const { data = [], isLoading, isError } = useAnimeMovies(true, page);

  const displayData = useMemo(() => {
    const rotated = prioritizeAndRotateItems(data, {
      rowKey: 'anime-feature-films',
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

export default function AnimeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const mainListRef = useTabScrollToTop<FlatList>('anime');
  const {
    tasteProfile,
    rotationSeed,
    sessionShownSnapshot,
    sessionReferenceNowMs,
    bumpRotationSession,
    recordFeedImpressions,
    recordWatch,
    recordView,
    recordCategorySignal,
  } = useLibrary();
  const { isDeveloper, nsfwOnly } = useDeveloperAccess();
  const nsfwEnabled = isDeveloper && nsfwOnly;
  const nsfwAnimeBatchQuery = useNsfwAnimeBatch(nsfwEnabled);
  const nsfwAnimeEcchi = useMemo(
    () => ({
      data: nsfwAnimeBatchQuery.data?.ecchiTv ?? [],
      isLoading: nsfwAnimeBatchQuery.isLoading,
      isError: nsfwAnimeBatchQuery.isError,
      refetch: nsfwAnimeBatchQuery.refetch,
    }),
    [nsfwAnimeBatchQuery.data?.ecchiTv, nsfwAnimeBatchQuery.isLoading, nsfwAnimeBatchQuery.isError, nsfwAnimeBatchQuery.refetch]
  );
  const nsfwAnimeR18 = useMemo(
    () => ({
      data: nsfwAnimeBatchQuery.data?.r18Films ?? [],
      isLoading: nsfwAnimeBatchQuery.isLoading,
      isError: nsfwAnimeBatchQuery.isError,
      refetch: nsfwAnimeBatchQuery.refetch,
    }),
    [nsfwAnimeBatchQuery.data?.r18Films, nsfwAnimeBatchQuery.isLoading, nsfwAnimeBatchQuery.isError, nsfwAnimeBatchQuery.refetch]
  );
  const nsfwAnimeHentai = useMemo(
    () => ({
      data: nsfwAnimeBatchQuery.data?.hentai ?? [],
      isLoading: nsfwAnimeBatchQuery.isLoading,
      isError: nsfwAnimeBatchQuery.isError,
      refetch: nsfwAnimeBatchQuery.refetch,
    }),
    [nsfwAnimeBatchQuery.data?.hentai, nsfwAnimeBatchQuery.isLoading, nsfwAnimeBatchQuery.isError, nsfwAnimeBatchQuery.refetch]
  );
  const nsfwAnimeClassics = useMemo(
    () => ({
      data: nsfwAnimeBatchQuery.data?.r18Classics ?? [],
      isLoading: nsfwAnimeBatchQuery.isLoading,
      isError: nsfwAnimeBatchQuery.isError,
      refetch: nsfwAnimeBatchQuery.refetch,
    }),
    [nsfwAnimeBatchQuery.data?.r18Classics, nsfwAnimeBatchQuery.isLoading, nsfwAnimeBatchQuery.isError, nsfwAnimeBatchQuery.refetch]
  );

  const [activeFilter, setActiveFilter] = useState<AnimeFilter>('all');
  const [selectedCategory, setSelectedCategory] = useState<CategoryOption | null>(null);
  const [categoryModalVisible, setCategoryModalVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [nsfwCategory, setNsfwCategory] = useState<NsfwCategoryOption>(NSFW_QUICK_CATEGORIES[0]);
  const [nsfwModalVisible, setNsfwModalVisible] = useState(false);
  const nsfwCategoryQuery = useNsfwCategoryContent(
    nsfwCategory.id,
    'anime',
    1,
    nsfwEnabled && nsfwCategory.id !== 'all'
  );
  const [playerState, setPlayerState] = useState<{
    visible: boolean;
    item: ContentItem | null;
  }>({ visible: false, item: null });

  const newPage = getRotatedPage('anime-new', rotationSeed, 2);
  const popularPage = getRotatedPage('anime-popular', rotationSeed, 4);
  const indiaPage = getRotatedPage('anime-india', rotationSeed, 2);
  const ratedPage = getRotatedPage('anime-rated', rotationSeed, 3);
  const gemsPage = getRotatedPage('anime-gems', rotationSeed, 3);
  const classicPage = getRotatedPage('anime-classics', rotationSeed, 3);

  const animeTabBatchQuery = useAnimeTabFeedsBatch({
    newPage,
    popularPage,
    indiaPage,
    ratedPage,
    gemsPage,
    classicPage,
  });

  const trendingQuery = useMemo(
    () => ({
      data: animeTabBatchQuery.data?.trending,
      isLoading: animeTabBatchQuery.isLoading,
      isError: animeTabBatchQuery.isError,
      refetch: animeTabBatchQuery.refetch,
    }),
    [animeTabBatchQuery.data?.trending, animeTabBatchQuery.isLoading, animeTabBatchQuery.isError, animeTabBatchQuery.refetch]
  );
  const newReleasesQuery = useMemo(
    () => ({
      data: animeTabBatchQuery.data?.newReleases,
      isLoading: animeTabBatchQuery.isLoading,
      isError: animeTabBatchQuery.isError,
      refetch: animeTabBatchQuery.refetch,
    }),
    [animeTabBatchQuery.data?.newReleases, animeTabBatchQuery.isLoading, animeTabBatchQuery.isError, animeTabBatchQuery.refetch]
  );
  const popularQuery = useMemo(
    () => ({
      data: animeTabBatchQuery.data?.popular,
      isLoading: animeTabBatchQuery.isLoading,
      isError: animeTabBatchQuery.isError,
      refetch: animeTabBatchQuery.refetch,
    }),
    [animeTabBatchQuery.data?.popular, animeTabBatchQuery.isLoading, animeTabBatchQuery.isError, animeTabBatchQuery.refetch]
  );
  const topIndiaQuery = useMemo(
    () => ({
      data: animeTabBatchQuery.data?.topIndia,
      isLoading: animeTabBatchQuery.isLoading,
      isError: animeTabBatchQuery.isError,
      refetch: animeTabBatchQuery.refetch,
    }),
    [animeTabBatchQuery.data?.topIndia, animeTabBatchQuery.isLoading, animeTabBatchQuery.isError, animeTabBatchQuery.refetch]
  );
  const topRatedQuery = useMemo(
    () => ({
      data: animeTabBatchQuery.data?.topRated,
      isLoading: animeTabBatchQuery.isLoading,
      isError: animeTabBatchQuery.isError,
      refetch: animeTabBatchQuery.refetch,
    }),
    [animeTabBatchQuery.data?.topRated, animeTabBatchQuery.isLoading, animeTabBatchQuery.isError, animeTabBatchQuery.refetch]
  );
  const hiddenGemsQuery = useMemo(
    () => ({
      data: animeTabBatchQuery.data?.hiddenGems,
      isLoading: animeTabBatchQuery.isLoading,
      isError: animeTabBatchQuery.isError,
      refetch: animeTabBatchQuery.refetch,
    }),
    [animeTabBatchQuery.data?.hiddenGems, animeTabBatchQuery.isLoading, animeTabBatchQuery.isError, animeTabBatchQuery.refetch]
  );
  const classicEraQuery = useMemo(
    () => ({
      data: animeTabBatchQuery.data?.classicEra,
      isLoading: animeTabBatchQuery.isLoading,
      isError: animeTabBatchQuery.isError,
      refetch: animeTabBatchQuery.refetch,
    }),
    [animeTabBatchQuery.data?.classicEra, animeTabBatchQuery.isLoading, animeTabBatchQuery.isError, animeTabBatchQuery.refetch]
  );
  const animeMoviesQuery = useAnimeMovies(activeFilter === 'films', 1);
  const animeRecsQuery = usePersonalizedRecommendations({
    anchorItems: tasteProfile.animeAnchorItems,
    favoriteGenres: tasteProfile.animeSignals.favoriteGenres,
    genreWeights: tasteProfile.animeSignals.genreWeights,
    topGenrePairs: tasteProfile.animeSignals.topGenrePairs,
    dislikedGenreWeights: tasteProfile.animeSignals.dislikedGenreWeights,
    preferredLanguages: tasteProfile.animeSignals.preferredLanguages,
    tvRatio: tasteProfile.animeSignals.tvRatio,
    preferredMinYear: tasteProfile.animeSignals.preferredMinYear,
    preferredEraYear: tasteProfile.animeSignals.preferredEraYear,
    avgPreferredVote: tasteProfile.animeSignals.avgPreferredVote,
    avgPreferredPopularity: tasteProfile.animeSignals.avgPreferredPopularity,
    recentSearchQueries: tasteProfile.recentSearchQueries,
    excludeKeys: tasteProfile.excludeKeys,
    viewedKeys: tasteProfile.viewedKeys,
    shownHistory: sessionShownSnapshot,
    rotationSeed,
    referenceNowMs: sessionReferenceNowMs,
    scope: 'anime',
    enabled: true,
  });
  const animeAnchorQuery = useAnchorRecommendations(
    tasteProfile.animePrimaryAnchor,
    'anime'
  );

  const selectedFilterMeta = ANIME_FILTERS.find((f) => f.key === activeFilter);
  const hasAniListSfwCategory = Boolean(
    selectedCategory?.anilistGenre || selectedCategory?.anilistTag
  );
  const effectiveGenreId = hasAniListSfwCategory
    ? 0
    : (selectedCategory?.genreId ?? selectedFilterMeta?.genreId ?? 0);
  const effectiveGenreLabel = selectedCategory?.label ?? selectedFilterMeta?.label;
  const selectedGenreQuery = useAnimeContentByGenre(
    effectiveGenreId,
    effectiveGenreId > 0
  );
  const selectedSfwCategoryQuery = useAnimeSfwFilter(
    hasAniListSfwCategory
      ? {
          genre: selectedCategory?.anilistGenre,
          tag: selectedCategory?.anilistTag,
        }
      : null,
    1
  );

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

  const handlePlay = useCallback(
    (item: ContentItem) => {
      recordWatch(
        item,
        item.media_type === 'tv' ? 1 : undefined,
        item.media_type === 'tv' ? 1 : undefined
      );
      setPlayerState({ visible: true, item });
    },
    [recordWatch]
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

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    bumpRotationSession();
    await Promise.allSettled([
      animeRecsQuery.refetch(),
      trendingQuery.refetch(),
      newReleasesQuery.refetch(),
      hiddenGemsQuery.refetch(),
      topRatedQuery.refetch(),
      classicEraQuery.refetch(),
      popularQuery.refetch(),
      topIndiaQuery.refetch(),
    ]);
    setRefreshing(false);
  }, [
    bumpRotationSession,
    animeRecsQuery,
    trendingQuery,
    newReleasesQuery,
    hiddenGemsQuery,
    topRatedQuery,
    classicEraQuery,
    popularQuery,
    topIndiaQuery,
  ]);

  const { rows, coreSeenKeys } = useMemo(() => {
    const excludeSet = new Set(tasteProfile.excludeKeys);
    const dedupOptions = {
      rotationSeed,
      shownSnapshot: sessionShownSnapshot,
      referenceNowMs: sessionReferenceNowMs,
      excludeKeys: excludeSet,
    };

    if (isDeveloper && nsfwOnly) {
      const nsfwEntries: {
        row: Extract<AnimeRow, { kind: 'core' }>;
        rotationStrength?: number;
      }[] = [];

      if (nsfwCategory.id !== 'all') {
        nsfwEntries.push({
          row: {
            kind: 'core' as const,
            key: `anime-nsfw-cat-${nsfwCategory.id}`,
            title: `Top in ${nsfwCategory.label}`,
            data: nsfwCategoryQuery.data ?? [],
            isLoading: nsfwCategoryQuery.isLoading,
            isError: nsfwCategoryQuery.isError,
            showBrandBadges: true,
            viewAllSection: `nsfw-cat:${nsfwCategory.id}:anime`,
          },
        });
      }

      nsfwEntries.push({
        row: {
          kind: 'core' as const,
          key: 'anime-nsfw-for-you',
          title: 'Recommended Anime for You',
          data: animeRecsQuery.data ?? [],
          isLoading: animeRecsQuery.isLoading,
          isError: animeRecsQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'nsfw:anime:anime-ecchi-tv',
        },
        rotationStrength: 3.0,
      });

      if (
        tasteProfile.hasSignals &&
        tasteProfile.animePrimaryAnchor &&
        (animeAnchorQuery.isLoading || (animeAnchorQuery.data?.length ?? 0) > 0)
      ) {
        nsfwEntries.push({
          row: {
            kind: 'core' as const,
            key: `anime-nsfw-anchor-${tasteProfile.animePrimaryAnchor.id}`,
            title: tasteProfile.animeAnchorReason,
            data: animeAnchorQuery.data ?? [],
            isLoading: animeAnchorQuery.isLoading,
            isError: animeAnchorQuery.isError,
            viewAllSection: `because:${tasteProfile.animePrimaryAnchor.media_type}:${tasteProfile.animePrimaryAnchor.id}`,
          },
        });
      }

      nsfwEntries.push(
        {
          row: {
            kind: 'core' as const,
            key: 'anime-nsfw-ecchi',
            title: 'Ecchi & 18+ Anime Series',
            data: nsfwAnimeEcchi.data ?? [],
            isLoading: nsfwAnimeEcchi.isLoading,
            isError: nsfwAnimeEcchi.isError,
            showBrandBadges: true,
            viewAllSection: 'nsfw:anime:anime-ecchi-tv',
          },
        },
        {
          row: {
            kind: 'core' as const,
            key: 'anime-nsfw-r18',
            title: 'R18+ Anime Films',
            data: nsfwAnimeR18.data ?? [],
            isLoading: nsfwAnimeR18.isLoading,
            isError: nsfwAnimeR18.isError,
            viewAllSection: 'nsfw:anime:anime-r18-films',
          },
        },
        {
          row: {
            kind: 'core' as const,
            key: 'anime-nsfw-hentai',
            title: 'Uncensored & Hentai OVAs',
            data: nsfwAnimeHentai.data ?? [],
            isLoading: nsfwAnimeHentai.isLoading,
            isError: nsfwAnimeHentai.isError,
            viewAllSection: 'nsfw:anime:anime-hentai',
          },
        },
        {
          row: {
            kind: 'core' as const,
            key: 'anime-nsfw-classics',
            title: 'Classic R18+ Anime',
            data: nsfwAnimeClassics.data ?? [],
            isLoading: nsfwAnimeClassics.isLoading,
            isError: nsfwAnimeClassics.isError,
            viewAllSection: 'nsfw:anime:anime-r18-classics',
          },
        }
      );

      const allocatedNsfw = allocateFeedSections(nsfwEntries, dedupOptions);
      const nsfwSeen = new Set<string>();
      for (const r of allocatedNsfw) {
        for (const item of r.data) {
          nsfwSeen.add(contentKey(item));
        }
      }
      const rotatedExtra: AnimeRow[] = selectDailyNsfwRows(
        ANIME_NSFW_ROTATING_ROWS,
        8,
        rotationSeed
      ).map((spec) => ({
        kind: 'nsfw-lazy' as const,
        key: `anime-nsfw-rot-${spec.id}`,
        title: spec.title,
        categoryId: spec.categoryId,
      }));
      return {
        rows: [...(allocatedNsfw as AnimeRow[]), ...rotatedExtra],
        coreSeenKeys: nsfwSeen,
      };
    }

    if (activeFilter === 'films') {
      const filmRows = allocateFeedSections(
        [
          {
            row: {
              kind: 'core' as const,
              key: 'anime-films-focus',
              title: 'Popular Anime Feature Films',
              data: animeMoviesQuery.data ?? [],
              isLoading: animeMoviesQuery.isLoading,
              isError: animeMoviesQuery.isError,
              showBrandBadges: true,
              viewAllSection: 'anime-films',
            },
          },
          {
            row: {
              kind: 'core' as const,
              key: 'anime-top10',
              title: 'Top 10 Anime This Week',
              data: trendingQuery.data ?? [],
              isLoading: trendingQuery.isLoading,
              isError: trendingQuery.isError,
              showNumbers: true,
              viewAllSection: 'anime-trending',
            },
            showNumbers: true,
            preserveRankOrder: true,
            minItems: 10,
            maxItems: 10,
          },
        ],
        dedupOptions
      );
      return { rows: filmRows as AnimeRow[], coreSeenKeys: new Set<string>() };
    }

    if (hasAniListSfwCategory && selectedCategory) {
      const sfwRows = allocateFeedSections(
        [
          {
            row: {
              kind: 'core' as const,
              key: `anime-sfw-${selectedCategory.id}`,
              title: `${selectedCategory.label} Anime`,
              data: selectedSfwCategoryQuery.data ?? [],
              isLoading: selectedSfwCategoryQuery.isLoading,
              isError: selectedSfwCategoryQuery.isError,
              showBrandBadges: true,
            },
          },
          {
            row: {
              kind: 'core' as const,
              key: 'anime-filter-popular',
              title: 'Popular Anime',
              data: popularQuery.data ?? [],
              isLoading: popularQuery.isLoading,
              isError: popularQuery.isError,
            },
          },
        ],
        dedupOptions
      );
      return { rows: sfwRows as AnimeRow[], coreSeenKeys: new Set<string>() };
    }

    if (effectiveGenreId > 0 && effectiveGenreLabel) {
      const filterRows = allocateFeedSections(
        [
          {
            row: {
              kind: 'core' as const,
              key: `anime-filter-${selectedCategory?.id ?? activeFilter}`,
              title: `${effectiveGenreLabel} Anime`,
              data: selectedGenreQuery.data ?? [],
              isLoading: selectedGenreQuery.isLoading,
              isError: selectedGenreQuery.isError,
              showBrandBadges: true,
              viewAllSection: `anime-genre:${effectiveGenreId}`,
            },
          },
          {
            row: {
              kind: 'core' as const,
              key: 'anime-top10',
              title: 'Top 10 Anime This Week',
              data: trendingQuery.data ?? [],
              isLoading: trendingQuery.isLoading,
              isError: trendingQuery.isError,
              showNumbers: true,
              viewAllSection: 'anime-trending',
            },
            showNumbers: true,
            preserveRankOrder: true,
            minItems: 10,
            maxItems: 10,
          },
          {
            row: {
              kind: 'core' as const,
              key: 'anime-popular',
              title: 'Fan Favorites',
              data: popularQuery.data ?? [],
              isLoading: popularQuery.isLoading,
              isError: popularQuery.isError,
              viewAllSection: 'anime-popular',
            },
          },
        ],
        dedupOptions
      );
      return { rows: filterRows as AnimeRow[], coreSeenKeys: new Set<string>() };
    }

    const coreEntries: {
      row: Extract<AnimeRow, { kind: 'core' }>;
      showNumbers?: boolean;
      preserveRankOrder?: boolean;
      rotationStrength?: number;
      minItems?: number;
      maxItems?: number;
    }[] = [
      {
        row: {
          kind: 'core',
          key: 'anime-for-you',
          title: 'Recommended Anime for You',
          data: animeRecsQuery.data ?? [],
          isLoading: animeRecsQuery.isLoading,
          isError: animeRecsQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'anime-popular',
        },
        rotationStrength: 3.0,
      },
    ];

    if (
      tasteProfile.hasSignals &&
      tasteProfile.animePrimaryAnchor &&
      (animeAnchorQuery.isLoading || (animeAnchorQuery.data?.length ?? 0) > 0)
    ) {
      coreEntries.push({
        row: {
          kind: 'core',
          key: `anime-anchor-${tasteProfile.animePrimaryAnchor.id}`,
          title: tasteProfile.animeAnchorReason,
          data: animeAnchorQuery.data ?? [],
          isLoading: animeAnchorQuery.isLoading,
          isError: animeAnchorQuery.isError,
          viewAllSection: `because:${tasteProfile.animePrimaryAnchor.media_type}:${tasteProfile.animePrimaryAnchor.id}`,
        },
      });
    }

    coreEntries.push(
      {
        row: {
          kind: 'core',
          key: 'anime-top10',
          title: 'Top 10 Anime This Week',
          data: trendingQuery.data ?? [],
          isLoading: trendingQuery.isLoading,
          isError: trendingQuery.isError,
          showNumbers: true,
          viewAllSection: 'anime-trending',
        },
        showNumbers: true,
        preserveRankOrder: true,
        minItems: 10,
        maxItems: 10,
      },
      {
        row: {
          kind: 'core',
          key: 'anime-new',
          title: 'New Anime Episodes',
          data: newReleasesQuery.data ?? [],
          isLoading: newReleasesQuery.isLoading,
          isError: newReleasesQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'anime-new',
        },
      },
      {
        row: {
          kind: 'core',
          key: 'anime-hidden-gems',
          title: 'Hidden Anime Gems',
          data: hiddenGemsQuery.data ?? [],
          isLoading: hiddenGemsQuery.isLoading,
          isError: hiddenGemsQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'anime-hidden-gems',
        },
        rotationStrength: 7.5,
      },
      {
        row: {
          kind: 'core',
          key: 'anime-top-rated',
          title: 'Top Rated Anime',
          data: topRatedQuery.data ?? [],
          isLoading: topRatedQuery.isLoading,
          isError: topRatedQuery.isError,
          viewAllSection: 'anime-top-rated',
        },
      },
      {
        row: {
          kind: 'core',
          key: 'anime-classic-era',
          title: 'Classic Anime Essentials',
          data: classicEraQuery.data ?? [],
          isLoading: classicEraQuery.isLoading,
          isError: classicEraQuery.isError,
          viewAllSection: 'anime-classics',
        },
        rotationStrength: 6.5,
      },
      {
        row: {
          kind: 'core',
          key: 'anime-india',
          title: 'Top 10 in India',
          data: topIndiaQuery.data ?? [],
          isLoading: topIndiaQuery.isLoading,
          isError: topIndiaQuery.isError,
          showNumbers: true,
          viewAllSection: 'anime-india',
        },
        showNumbers: true,
        preserveRankOrder: true,
        minItems: 10,
        maxItems: 10,
      },
      {
        row: {
          kind: 'core',
          key: 'anime-popular',
          title: 'Popular Anime Series',
          data: popularQuery.data ?? [],
          isLoading: popularQuery.isLoading,
          isError: popularQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'anime-popular',
        },
      }
    );

    const allocated = allocateFeedSections(coreEntries, dedupOptions);
    const seen = new Set<string>();
    for (const r of allocated) {
      for (const item of r.data) {
        seen.add(contentKey(item));
      }
    }

    return {
      rows: [
        ...allocated,
        {
          kind: 'films',
          key: 'anime-feature-films',
          title: 'Anime Feature Films',
        },
        {
          kind: 'genre',
          key: 'anime-action',
          title: 'Action & Shounen Hits',
          genreId: 10759,
        },
        {
          kind: 'genre',
          key: 'anime-fantasy',
          title: 'Sci-Fi & Isekai Worlds',
          genreId: 10765,
        },
        {
          kind: 'genre',
          key: 'anime-comedy',
          title: 'Comedy & Slice of Life',
          genreId: 35,
        },
        {
          kind: 'genre',
          key: 'anime-drama',
          title: 'Drama & Supernatural',
          genreId: 18,
        },
      ] as AnimeRow[],
      coreSeenKeys: seen,
    };
  }, [
    isDeveloper,
    nsfwOnly,
    nsfwCategory,
    selectedCategory,
    hasAniListSfwCategory,
    selectedSfwCategoryQuery.data,
    selectedSfwCategoryQuery.isLoading,
    selectedSfwCategoryQuery.isError,
    effectiveGenreId,
    effectiveGenreLabel,
    nsfwCategoryQuery.data,
    nsfwCategoryQuery.isLoading,
    nsfwCategoryQuery.isError,
    nsfwAnimeEcchi.data,
    nsfwAnimeEcchi.isLoading,
    nsfwAnimeEcchi.isError,
    nsfwAnimeR18.data,
    nsfwAnimeR18.isLoading,
    nsfwAnimeR18.isError,
    nsfwAnimeHentai.data,
    nsfwAnimeHentai.isLoading,
    nsfwAnimeHentai.isError,
    nsfwAnimeClassics.data,
    nsfwAnimeClassics.isLoading,
    nsfwAnimeClassics.isError,
    activeFilter,
    selectedFilterMeta,
    selectedGenreQuery.data,
    selectedGenreQuery.isLoading,
    selectedGenreQuery.isError,
    animeMoviesQuery.data,
    animeMoviesQuery.isLoading,
    animeMoviesQuery.isError,
    trendingQuery.data,
    trendingQuery.isLoading,
    trendingQuery.isError,
    newReleasesQuery.data,
    newReleasesQuery.isLoading,
    newReleasesQuery.isError,
    hiddenGemsQuery.data,
    hiddenGemsQuery.isLoading,
    hiddenGemsQuery.isError,
    topRatedQuery.data,
    topRatedQuery.isLoading,
    topRatedQuery.isError,
    classicEraQuery.data,
    classicEraQuery.isLoading,
    classicEraQuery.isError,
    popularQuery.data,
    popularQuery.isLoading,
    popularQuery.isError,
    topIndiaQuery.data,
    topIndiaQuery.isLoading,
    topIndiaQuery.isError,
    tasteProfile,
    animeRecsQuery.data,
    animeRecsQuery.isLoading,
    animeRecsQuery.isError,
    animeAnchorQuery.data,
    animeAnchorQuery.isLoading,
    animeAnchorQuery.isError,
    rotationSeed,
    sessionShownSnapshot,
    sessionReferenceNowMs,
  ]);

  useEffect(() => {
    const displayed: ContentItem[] = [];
    for (const r of rows) {
      if (r.kind === 'core' && r.data.length > 0) {
        displayed.push(...r.data);
      }
    }
    if (displayed.length > 0) {
      recordFeedImpressions(displayed);
    }
  }, [rows, recordFeedImpressions]);

  const headerTop = insets.top + 8;
  const heroTopPadding = headerTop + 92;

  const heroItem = useMemo(() => {
    if (isDeveloper && nsfwOnly) {
      if (nsfwCategory.id !== 'all' && nsfwCategoryQuery.data?.[0]) {
        return nsfwCategoryQuery.data[0];
      }
      return nsfwAnimeEcchi.data?.[0] ?? nsfwAnimeR18.data?.[0] ?? null;
    }
    if (activeFilter === 'films' && animeMoviesQuery.data?.[0]) {
      return animeMoviesQuery.data[0];
    }
    if (hasAniListSfwCategory && selectedSfwCategoryQuery.data?.[0]) {
      return selectedSfwCategoryQuery.data[0];
    }
    if (effectiveGenreId > 0 && selectedGenreQuery.data?.[0]) {
      return selectedGenreQuery.data[0];
    }
    return trendingQuery.data?.[0] ?? popularQuery.data?.[0] ?? null;
  }, [
    isDeveloper,
    nsfwOnly,
    nsfwCategory.id,
    nsfwCategoryQuery.data,
    nsfwAnimeEcchi.data,
    nsfwAnimeR18.data,
    activeFilter,
    animeMoviesQuery.data,
    hasAniListSfwCategory,
    selectedSfwCategoryQuery.data,
    effectiveGenreId,
    selectedGenreQuery.data,
    trendingQuery.data,
    popularQuery.data,
  ]);

  const heroLoading =
    isDeveloper && nsfwOnly
      ? nsfwAnimeEcchi.isLoading || nsfwAnimeR18.isLoading
      : trendingQuery.isLoading || popularQuery.isLoading;
  const allFailed =
    !heroItem &&
    !heroLoading &&
    (isDeveloper && nsfwOnly
      ? nsfwAnimeEcchi.isError && nsfwAnimeR18.isError
      : trendingQuery.isError && popularQuery.isError);

  const renderItem = useCallback(
    ({ item }: { item: AnimeRow }) => {
      if (item.kind === 'genre') {
        return (
          <LazyAnimeCuratedRow
            title={item.title}
            genreId={item.genreId}
            rotationSeed={rotationSeed}
            shownSnapshot={sessionShownSnapshot}
            referenceNowMs={sessionReferenceNowMs}
            aboveKeys={coreSeenKeys}
            onItemsDisplayed={recordFeedImpressions}
            onViewAll={() => handleViewAll(`anime-genre:${item.genreId}`, item.title)}
            onContentPress={handleContentPress}
          />
        );
      }
      if (item.kind === 'films') {
        return (
          <LazyAnimeFilmsRow
            title={item.title}
            rotationSeed={rotationSeed}
            shownSnapshot={sessionShownSnapshot}
            referenceNowMs={sessionReferenceNowMs}
            aboveKeys={coreSeenKeys}
            onItemsDisplayed={recordFeedImpressions}
            onViewAll={() => handleViewAll('anime-films', item.title)}
            onContentPress={handleContentPress}
          />
        );
      }
      if (item.kind === 'nsfw-lazy') {
        return (
          <LazyNsfwRow
            title={item.title}
            categoryId={item.categoryId}
            scope="anime"
            rotationSeed={rotationSeed}
            shownSnapshot={sessionShownSnapshot}
            referenceNowMs={sessionReferenceNowMs}
            aboveKeys={coreSeenKeys}
            onItemsDisplayed={recordFeedImpressions}
            onViewAll={() => handleViewAll(`nsfw-cat:${item.categoryId}:anime`, item.title)}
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
      handleContentPress,
      handleViewAll,
      rotationSeed,
      sessionShownSnapshot,
      sessionReferenceNowMs,
      coreSeenKeys,
      recordFeedImpressions,
    ]
  );

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: headerTop }]}>
        <LinearGradient
          colors={['rgba(0,0,0,0.88)', 'rgba(0,0,0,0.52)', 'transparent']}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.topRow}>
          <View style={styles.headerLeft}>
            <NetflixRibbon width={18} height={30} />
            <Text style={styles.headerTitle}>Anime</Text>
          </View>
          <Pressable
            onPress={() =>
              router.navigate({
                pathname: '/(tabs)/search',
                params: { scope: 'anime', ts: String(Date.now()) },
              })
            }
            hitSlop={10}
            style={styles.searchBtn}
          >
            <Search size={22} color="#FFFFFF" />
          </Pressable>
        </View>

        {isDeveloper && nsfwOnly ? (
          <NsfwFilterBar
            scope="anime"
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
            {ANIME_FILTERS.map((f) => {
              const active = !selectedCategory && f.key === activeFilter;
              return (
                <Pressable
                  key={f.key}
                  onPress={() => {
                    setSelectedCategory(null);
                    setActiveFilter(f.key);
                    if (f.genreId) recordCategorySignal(f.genreId);
                  }}
                  style={[styles.pill, active && styles.pillActive]}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>
                    {f.label}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable
              onPress={() => setCategoryModalVisible(true)}
              style={[
                styles.pill,
                styles.categoryPill,
                Boolean(selectedCategory) && styles.pillActive,
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  Boolean(selectedCategory) && styles.pillTextActive,
                ]}
              >
                {selectedCategory ? selectedCategory.label : 'Categories'}
              </Text>
              <ChevronDown
                size={14}
                color={selectedCategory ? '#000000' : '#E5E5E5'}
              />
            </Pressable>
            <NsfwFilterBadge />
          </ScrollView>
        )}
      </View>

      <FlatList
        ref={mainListRef}
        data={rows}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        ListHeaderComponent={
          <View>
            <HeroBanner
              item={heroItem}
              isLoading={heroLoading}
              onPress={handleContentPress}
              onPlay={handlePlay}
              topPadding={heroTopPadding}
            />
            {allFailed && (
              <View style={[styles.errorBox, { paddingTop: heroTopPadding + 48 }]}>
                <Text style={styles.errorTitle}>Unable to load Anime</Text>
                <Text style={styles.errorSub}>
                  Please check your internet connection and try again.
                </Text>
                <Pressable onPress={onRefresh} style={styles.retryBtn}>
                  <Text style={styles.retryText}>Retry</Text>
                </Pressable>
              </View>
            )}
          </View>
        }
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        initialNumToRender={4}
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
        scope="anime"
        selectedId={
          selectedCategory?.id ??
          (activeFilter === 'films' ? 'anime-films' : 'anime-all')
        }
        onSelect={(cat) => {
          if (cat.id === 'anime-all') {
            setSelectedCategory(null);
            setActiveFilter('all');
          } else if (cat.id === 'anime-films') {
            setSelectedCategory(null);
            setActiveFilter('films');
          } else {
            setSelectedCategory(cat);
            setActiveFilter('all');
            if (cat.genreId) recordCategorySignal(cat.genreId);
          }
        }}
        onClose={() => setCategoryModalVisible(false)}
      />

      {playerState.item && (
        <AnimeVideoPlayerModal
          visible={playerState.visible}
          onClose={() => setPlayerState({ visible: false, item: null })}
          mediaType={playerState.item.media_type}
          contentId={playerState.item.id}
          season={1}
          episode={1}
          title={playerState.item.name || playerState.item.title}
          item={playerState.item}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    paddingBottom: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerTitle: {
    fontSize: 21,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  searchBtn: {
    padding: 4,
  },
  pillRow: {
    paddingHorizontal: 14,
    gap: 8,
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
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
  scrollContent: {
    paddingBottom: 98,
  },
  errorBox: {
    paddingHorizontal: 32,
    paddingBottom: 48,
    alignItems: 'center',
  },
  errorTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 6,
  },
  errorSub: {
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
  retryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
