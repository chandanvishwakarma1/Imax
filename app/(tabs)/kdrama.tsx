import { ContentItem } from '@/api/getProviders';
import { CategoryModal, CategoryOption } from '@/components/CategoryModal';
import HeroBanner from '@/components/HeroBanner';
import { HorizontalSection } from '@/components/HorizontalSection';
import { LazyNsfwRow } from '@/components/LazyNsfwRow';
import { NetflixRibbon } from '@/components/NetflixBrand';
import { NsfwCategoryOption, NSFW_QUICK_CATEGORIES } from '@/components/NsfwCategoryModal';
import { NsfwFilterBar } from '@/components/NsfwFilterBar';
import { NsfwFilterBadge } from '@/components/NsfwFilterBadge';
import VideoPlayerModal from '@/components/VideoPlayerModal';
import {
  KDRAMA_NSFW_ROTATING_ROWS,
  selectDailyNsfwRows,
} from '@/constants/nsfwCatalog';
import { useDeveloperAccess } from '@/hooks/useDeveloperAccess';
import { useLibrary } from '@/hooks/useLibrary';
import { useTabScrollToTop } from '@/hooks/useTabScrollToTop';
import {
  useAnchorRecommendations,
  useKDramaContentByGenre,
  useKDramaHiddenGems,
  useKDramaSfwKeywordFilter,
  useKoreanMovies,
  useNewKDramaReleases,
  useNsfwCatalog,
  useNsfwCategoryContent,
  usePersonalizedRecommendations,
  usePopularKDramas,
  useTopKDramasInIndia,
  useTopRatedKDramas,
  useTrendingKDramas,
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
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type KDramaFilter = 'all' | 'romance' | 'thriller' | 'action' | 'comedy' | 'films';

const KDRAMA_FILTERS: { key: KDramaFilter; label: string; genreId?: number }[] = [
  { key: 'all', label: 'All' },
  { key: 'romance', label: 'Romance', genreId: 10749 },
  { key: 'thriller', label: 'Crime & Mystery', genreId: 80 },
  { key: 'action', label: 'Action & Fantasy', genreId: 10759 },
  { key: 'comedy', label: 'Comedy', genreId: 35 },
  { key: 'films', label: 'Korean Films' },
];

type KDramaRow =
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

const LazyKDramaCuratedRow = React.memo(function LazyKDramaCuratedRow({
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
  const page = getRotatedPage(`kdrama-genre-${genreId}`, rotationSeed, 3);
  const { data = [], isLoading, isError } = useKDramaContentByGenre(genreId, true, page);

  const displayData = useMemo(() => {
    const rotated = prioritizeAndRotateItems(data, {
      rowKey: `kdrama-curated-${genreId}`,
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

const LazyKoreanFilmsRow = React.memo(function LazyKoreanFilmsRow({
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
  const page = getRotatedPage('kdrama-films', rotationSeed, 3);
  const { data = [], isLoading, isError } = useKoreanMovies(true, page);

  const displayData = useMemo(() => {
    const rotated = prioritizeAndRotateItems(data, {
      rowKey: 'kdrama-korean-films',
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

export default function KDramaScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const mainListRef = useTabScrollToTop<FlatList>('kdrama');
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
  const nsfwKoPopular = useNsfwCatalog('kdrama', 1, nsfwEnabled, 'ko-19-popular');
  const nsfwKoRomance = useNsfwCatalog('kdrama', 1, nsfwEnabled, 'ko-19-romance');
  const nsfwKoThriller = useNsfwCatalog('kdrama', 1, nsfwEnabled, 'ko-19-thriller');
  const nsfwKoTop = useNsfwCatalog('kdrama', 1, nsfwEnabled, 'ko-19-top');

  const [activeFilter, setActiveFilter] = useState<KDramaFilter>('all');
  const [selectedCategory, setSelectedCategory] = useState<CategoryOption | null>(null);
  const [categoryModalVisible, setCategoryModalVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [nsfwCategory, setNsfwCategory] = useState<NsfwCategoryOption>(NSFW_QUICK_CATEGORIES[0]);
  const [nsfwModalVisible, setNsfwModalVisible] = useState(false);
  const nsfwCategoryQuery = useNsfwCategoryContent(
    nsfwCategory.id,
    'kdrama',
    1,
    nsfwEnabled && nsfwCategory.id !== 'all'
  );
  const [playerState, setPlayerState] = useState<{
    visible: boolean;
    item: ContentItem | null;
  }>({ visible: false, item: null });

  const newPage = getRotatedPage('kdrama-new', rotationSeed, 2);
  const popularPage = getRotatedPage('kdrama-popular', rotationSeed, 4);
  const indiaPage = getRotatedPage('kdrama-india', rotationSeed, 2);
  const ratedPage = getRotatedPage('kdrama-rated', rotationSeed, 3);
  const gemsPage = getRotatedPage('kdrama-gems', rotationSeed, 3);

  const trendingQuery = useTrendingKDramas(1);
  const newReleasesQuery = useNewKDramaReleases(newPage);
  const popularQuery = usePopularKDramas(popularPage);
  const topIndiaQuery = useTopKDramasInIndia(indiaPage);
  const topRatedQuery = useTopRatedKDramas(ratedPage);
  const hiddenGemsQuery = useKDramaHiddenGems(gemsPage);
  const koreanMoviesQuery = useKoreanMovies(activeFilter === 'films', 1);
  const kdramaRecsQuery = usePersonalizedRecommendations({
    anchorItems: tasteProfile.kdramaAnchorItems,
    favoriteGenres: tasteProfile.kdramaSignals.favoriteGenres,
    genreWeights: tasteProfile.kdramaSignals.genreWeights,
    topGenrePairs: tasteProfile.kdramaSignals.topGenrePairs,
    dislikedGenreWeights: tasteProfile.kdramaSignals.dislikedGenreWeights,
    preferredLanguages: tasteProfile.kdramaSignals.preferredLanguages,
    tvRatio: tasteProfile.kdramaSignals.tvRatio,
    preferredMinYear: tasteProfile.kdramaSignals.preferredMinYear,
    preferredEraYear: tasteProfile.kdramaSignals.preferredEraYear,
    avgPreferredVote: tasteProfile.kdramaSignals.avgPreferredVote,
    avgPreferredPopularity: tasteProfile.kdramaSignals.avgPreferredPopularity,
    recentSearchQueries: tasteProfile.recentSearchQueries,
    excludeKeys: tasteProfile.excludeKeys,
    viewedKeys: tasteProfile.viewedKeys,
    shownHistory: sessionShownSnapshot,
    rotationSeed,
    referenceNowMs: sessionReferenceNowMs,
    scope: 'kdrama',
    enabled: true,
  });
  const kdramaAnchorQuery = useAnchorRecommendations(
    tasteProfile.kdramaPrimaryAnchor,
    'kdrama'
  );

  const selectedFilterMeta = KDRAMA_FILTERS.find((f) => f.key === activeFilter);
  const hasKDramaKeywordFilter = Boolean(selectedCategory?.tmdbKeywords);
  const effectiveGenreId = hasKDramaKeywordFilter
    ? 0
    : (selectedCategory?.genreId ?? selectedFilterMeta?.genreId ?? 0);
  const effectiveGenreLabel = selectedCategory?.label ?? selectedFilterMeta?.label;
  const selectedGenreQuery = useKDramaContentByGenre(
    effectiveGenreId,
    effectiveGenreId > 0
  );
  const selectedKeywordQuery = useKDramaSfwKeywordFilter(
    selectedCategory?.tmdbKeywords ?? '',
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
      recordWatch(item, item.media_type === 'tv' ? 1 : undefined, item.media_type === 'tv' ? 1 : undefined);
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
      kdramaRecsQuery.refetch(),
      trendingQuery.refetch(),
      newReleasesQuery.refetch(),
      hiddenGemsQuery.refetch(),
      topRatedQuery.refetch(),
      popularQuery.refetch(),
      topIndiaQuery.refetch(),
    ]);
    setRefreshing(false);
  }, [
    bumpRotationSession,
    kdramaRecsQuery,
    trendingQuery,
    newReleasesQuery,
    hiddenGemsQuery,
    topRatedQuery,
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
        row: Extract<KDramaRow, { kind: 'core' }>;
        rotationStrength?: number;
      }[] = [];

      if (nsfwCategory.id !== 'all') {
        nsfwEntries.push({
          row: {
            kind: 'core' as const,
            key: `kdrama-nsfw-cat-${nsfwCategory.id}`,
            title: `Top in ${nsfwCategory.label}`,
            data: nsfwCategoryQuery.data ?? [],
            isLoading: nsfwCategoryQuery.isLoading,
            isError: nsfwCategoryQuery.isError,
            showBrandBadges: true,
            viewAllSection: `nsfw-cat:${nsfwCategory.id}:kdrama`,
          },
        });
      }

      nsfwEntries.push({
        row: {
          kind: 'core' as const,
          key: 'kdrama-nsfw-for-you',
          title: 'Recommended K-Dramas for You',
          data: kdramaRecsQuery.data ?? [],
          isLoading: kdramaRecsQuery.isLoading,
          isError: kdramaRecsQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'nsfw:kdrama:ko-19-popular',
        },
        rotationStrength: 3.0,
      });

      if (
        tasteProfile.hasSignals &&
        tasteProfile.kdramaPrimaryAnchor &&
        (kdramaAnchorQuery.isLoading || (kdramaAnchorQuery.data?.length ?? 0) > 0)
      ) {
        nsfwEntries.push({
          row: {
            kind: 'core' as const,
            key: `kdrama-nsfw-anchor-${tasteProfile.kdramaPrimaryAnchor.id}`,
            title: tasteProfile.kdramaAnchorReason,
            data: kdramaAnchorQuery.data ?? [],
            isLoading: kdramaAnchorQuery.isLoading,
            isError: kdramaAnchorQuery.isError,
            viewAllSection: `because:${tasteProfile.kdramaPrimaryAnchor.media_type}:${tasteProfile.kdramaPrimaryAnchor.id}`,
          },
        });
      }

      nsfwEntries.push(
        {
          row: {
            kind: 'core' as const,
            key: 'kdrama-nsfw-popular',
            title: 'Popular Korean 19+ Cinema',
            data: nsfwKoPopular.data ?? [],
            isLoading: nsfwKoPopular.isLoading,
            isError: nsfwKoPopular.isError,
            showBrandBadges: true,
            viewAllSection: 'nsfw:kdrama:ko-19-popular',
          },
        },
        {
          row: {
            kind: 'core' as const,
            key: 'kdrama-nsfw-romance',
            title: 'Korean 19+ Romance & Drama',
            data: nsfwKoRomance.data ?? [],
            isLoading: nsfwKoRomance.isLoading,
            isError: nsfwKoRomance.isError,
            viewAllSection: 'nsfw:kdrama:ko-19-romance',
          },
        },
        {
          row: {
            kind: 'core' as const,
            key: 'kdrama-nsfw-thriller',
            title: 'Korean 19+ Crime & Thrillers',
            data: nsfwKoThriller.data ?? [],
            isLoading: nsfwKoThriller.isLoading,
            isError: nsfwKoThriller.isError,
            viewAllSection: 'nsfw:kdrama:ko-19-thriller',
          },
        },
        {
          row: {
            kind: 'core' as const,
            key: 'kdrama-nsfw-top',
            title: 'Top Rated Korean 19+ Films',
            data: nsfwKoTop.data ?? [],
            isLoading: nsfwKoTop.isLoading,
            isError: nsfwKoTop.isError,
            viewAllSection: 'nsfw:kdrama:ko-19-top',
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
      const rotatedExtra: KDramaRow[] = selectDailyNsfwRows(
        KDRAMA_NSFW_ROTATING_ROWS,
        8,
        rotationSeed
      ).map((spec) => ({
        kind: 'nsfw-lazy' as const,
        key: `kdrama-nsfw-rot-${spec.id}`,
        title: spec.title,
        categoryId: spec.categoryId,
      }));
      return {
        rows: [...(allocatedNsfw as KDramaRow[]), ...rotatedExtra],
        coreSeenKeys: nsfwSeen,
      };
    }

    if (activeFilter === 'films') {
      const filmRows = allocateFeedSections(
        [
          {
            row: {
              kind: 'core' as const,
              key: 'kdrama-films-focus',
              title: 'Popular Korean Films',
              data: koreanMoviesQuery.data ?? [],
              isLoading: koreanMoviesQuery.isLoading,
              isError: koreanMoviesQuery.isError,
              showBrandBadges: true,
              viewAllSection: 'kdrama-films',
            },
          },
          {
            row: {
              kind: 'core' as const,
              key: 'kdrama-top10',
              title: 'Top 10 K-Dramas This Week',
              data: trendingQuery.data ?? [],
              isLoading: trendingQuery.isLoading,
              isError: trendingQuery.isError,
              showNumbers: true,
              viewAllSection: 'kdrama-trending',
            },
            showNumbers: true,
            preserveRankOrder: true,
            minItems: 10,
            maxItems: 10,
          },
        ],
        dedupOptions
      );
      return { rows: filmRows as KDramaRow[], coreSeenKeys: new Set<string>() };
    }

    if (hasKDramaKeywordFilter && selectedCategory) {
      const kwRows = allocateFeedSections(
        [
          {
            row: {
              kind: 'core' as const,
              key: `kdrama-kw-${selectedCategory.id}`,
              title: `${selectedCategory.label} K-Dramas`,
              data: selectedKeywordQuery.data ?? [],
              isLoading: selectedKeywordQuery.isLoading,
              isError: selectedKeywordQuery.isError,
              showBrandBadges: true,
            },
          },
          {
            row: {
              kind: 'core' as const,
              key: 'kdrama-filter-popular',
              title: 'Popular K-Dramas',
              data: popularQuery.data ?? [],
              isLoading: popularQuery.isLoading,
              isError: popularQuery.isError,
            },
          },
        ],
        dedupOptions
      );
      return { rows: kwRows as KDramaRow[], coreSeenKeys: new Set<string>() };
    }

    if (effectiveGenreId > 0 && effectiveGenreLabel) {
      const filterRows = allocateFeedSections(
        [
          {
            row: {
              kind: 'core' as const,
              key: `kdrama-filter-${selectedCategory?.id ?? activeFilter}`,
              title: `${effectiveGenreLabel} K-Dramas`,
              data: selectedGenreQuery.data ?? [],
              isLoading: selectedGenreQuery.isLoading,
              isError: selectedGenreQuery.isError,
              showBrandBadges: true,
              viewAllSection: `kdrama-genre:${effectiveGenreId}`,
            },
          },
          {
            row: {
              kind: 'core' as const,
              key: 'kdrama-top10',
              title: 'Top 10 K-Dramas This Week',
              data: trendingQuery.data ?? [],
              isLoading: trendingQuery.isLoading,
              isError: trendingQuery.isError,
              showNumbers: true,
              viewAllSection: 'kdrama-trending',
            },
            showNumbers: true,
            preserveRankOrder: true,
            minItems: 10,
            maxItems: 10,
          },
          {
            row: {
              kind: 'core' as const,
              key: 'kdrama-popular',
              title: 'Fan Favorites',
              data: popularQuery.data ?? [],
              isLoading: popularQuery.isLoading,
              isError: popularQuery.isError,
              viewAllSection: 'kdrama',
            },
          },
        ],
        dedupOptions
      );
      return { rows: filterRows as KDramaRow[], coreSeenKeys: new Set<string>() };
    }

    const coreEntries: {
      row: Extract<KDramaRow, { kind: 'core' }>;
      showNumbers?: boolean;
      preserveRankOrder?: boolean;
      rotationStrength?: number;
      minItems?: number;
      maxItems?: number;
    }[] = [
      {
        row: {
          kind: 'core',
          key: 'kdrama-for-you',
          title: 'Recommended K-Dramas for You',
          data: kdramaRecsQuery.data ?? [],
          isLoading: kdramaRecsQuery.isLoading,
          isError: kdramaRecsQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'kdrama',
        },
        rotationStrength: 3.0,
      },
    ];

    if (
      tasteProfile.hasSignals &&
      tasteProfile.kdramaPrimaryAnchor &&
      (kdramaAnchorQuery.isLoading || (kdramaAnchorQuery.data?.length ?? 0) > 0)
    ) {
      coreEntries.push({
        row: {
          kind: 'core',
          key: `kdrama-anchor-${tasteProfile.kdramaPrimaryAnchor.id}`,
          title: tasteProfile.kdramaAnchorReason,
          data: kdramaAnchorQuery.data ?? [],
          isLoading: kdramaAnchorQuery.isLoading,
          isError: kdramaAnchorQuery.isError,
          viewAllSection: `because:${tasteProfile.kdramaPrimaryAnchor.media_type}:${tasteProfile.kdramaPrimaryAnchor.id}`,
        },
      });
    }

    coreEntries.push(
      {
        row: {
          kind: 'core',
          key: 'kdrama-top10',
          title: 'Top 10 K-Dramas This Week',
          data: trendingQuery.data ?? [],
          isLoading: trendingQuery.isLoading,
          isError: trendingQuery.isError,
          showNumbers: true,
          viewAllSection: 'kdrama-trending',
        },
        showNumbers: true,
        preserveRankOrder: true,
        minItems: 10,
        maxItems: 10,
      },
      {
        row: {
          kind: 'core',
          key: 'kdrama-new',
          title: 'New K-Drama Releases',
          data: newReleasesQuery.data ?? [],
          isLoading: newReleasesQuery.isLoading,
          isError: newReleasesQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'kdrama-new',
        },
      },
      {
        row: {
          kind: 'core',
          key: 'kdrama-hidden-gems',
          title: 'Hidden Gems from Korea',
          data: hiddenGemsQuery.data ?? [],
          isLoading: hiddenGemsQuery.isLoading,
          isError: hiddenGemsQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'kdrama-hidden-gems',
        },
        rotationStrength: 7.5,
      },
      {
        row: {
          kind: 'core',
          key: 'kdrama-top-rated',
          title: 'Highly Rated K-Dramas',
          data: topRatedQuery.data ?? [],
          isLoading: topRatedQuery.isLoading,
          isError: topRatedQuery.isError,
          viewAllSection: 'kdrama-top-rated',
        },
      },
      {
        row: {
          kind: 'core',
          key: 'kdrama-india',
          title: 'Top 10 in India',
          data: topIndiaQuery.data ?? [],
          isLoading: topIndiaQuery.isLoading,
          isError: topIndiaQuery.isError,
          showNumbers: true,
          viewAllSection: 'kdrama-india',
        },
        showNumbers: true,
        preserveRankOrder: true,
        minItems: 10,
        maxItems: 10,
      },
      {
        row: {
          kind: 'core',
          key: 'kdrama-popular',
          title: 'Popular K-Dramas',
          data: popularQuery.data ?? [],
          isLoading: popularQuery.isLoading,
          isError: popularQuery.isError,
          showBrandBadges: true,
          viewAllSection: 'kdrama',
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
          key: 'kdrama-korean-films',
          title: 'Korean Blockbuster Films',
        },
        {
          kind: 'genre',
          key: 'kdrama-romance',
          title: 'Heart-Fluttering Romance',
          genreId: 10749,
        },
        {
          kind: 'genre',
          key: 'kdrama-thriller',
          title: 'Crime, Mystery & Suspense',
          genreId: 80,
        },
        {
          kind: 'genre',
          key: 'kdrama-action',
          title: 'Action & Fantasy',
          genreId: 10759,
        },
        {
          kind: 'genre',
          key: 'kdrama-comedy',
          title: 'Comedy & Feel-Good',
          genreId: 35,
        },
      ] as KDramaRow[],
      coreSeenKeys: seen,
    };
  }, [
    isDeveloper,
    nsfwOnly,
    nsfwCategory,
    selectedCategory,
    hasKDramaKeywordFilter,
    selectedKeywordQuery.data,
    selectedKeywordQuery.isLoading,
    selectedKeywordQuery.isError,
    effectiveGenreId,
    effectiveGenreLabel,
    nsfwCategoryQuery.data,
    nsfwCategoryQuery.isLoading,
    nsfwCategoryQuery.isError,
    nsfwKoPopular.data,
    nsfwKoPopular.isLoading,
    nsfwKoPopular.isError,
    nsfwKoRomance.data,
    nsfwKoRomance.isLoading,
    nsfwKoRomance.isError,
    nsfwKoThriller.data,
    nsfwKoThriller.isLoading,
    nsfwKoThriller.isError,
    nsfwKoTop.data,
    nsfwKoTop.isLoading,
    nsfwKoTop.isError,
    activeFilter,
    selectedFilterMeta,
    selectedGenreQuery.data,
    selectedGenreQuery.isLoading,
    selectedGenreQuery.isError,
    koreanMoviesQuery.data,
    koreanMoviesQuery.isLoading,
    koreanMoviesQuery.isError,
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
    popularQuery.data,
    popularQuery.isLoading,
    popularQuery.isError,
    topIndiaQuery.data,
    topIndiaQuery.isLoading,
    topIndiaQuery.isError,
    tasteProfile,
    kdramaRecsQuery.data,
    kdramaRecsQuery.isLoading,
    kdramaRecsQuery.isError,
    kdramaAnchorQuery.data,
    kdramaAnchorQuery.isLoading,
    kdramaAnchorQuery.isError,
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
      return nsfwKoPopular.data?.[0] ?? nsfwKoRomance.data?.[0] ?? null;
    }
    if (activeFilter === 'films' && koreanMoviesQuery.data?.[0]) {
      return koreanMoviesQuery.data[0];
    }
    if (hasKDramaKeywordFilter && selectedKeywordQuery.data?.[0]) {
      return selectedKeywordQuery.data[0];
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
    nsfwKoPopular.data,
    nsfwKoRomance.data,
    activeFilter,
    koreanMoviesQuery.data,
    hasKDramaKeywordFilter,
    selectedKeywordQuery.data,
    effectiveGenreId,
    selectedGenreQuery.data,
    trendingQuery.data,
    popularQuery.data,
  ]);

  const heroLoading =
    isDeveloper && nsfwOnly
      ? nsfwKoPopular.isLoading || nsfwKoRomance.isLoading
      : trendingQuery.isLoading || popularQuery.isLoading;
  const allFailed =
    !heroItem &&
    !heroLoading &&
    (isDeveloper && nsfwOnly
      ? nsfwKoPopular.isError && nsfwKoRomance.isError
      : trendingQuery.isError && popularQuery.isError);

  const renderItem = useCallback(
    ({ item }: { item: KDramaRow }) => {
      if (item.kind === 'genre') {
        return (
          <LazyKDramaCuratedRow
            title={item.title}
            genreId={item.genreId}
            rotationSeed={rotationSeed}
            shownSnapshot={sessionShownSnapshot}
            referenceNowMs={sessionReferenceNowMs}
            aboveKeys={coreSeenKeys}
            onItemsDisplayed={recordFeedImpressions}
            onViewAll={() => handleViewAll(`kdrama-genre:${item.genreId}`, item.title)}
            onContentPress={handleContentPress}
          />
        );
      }
      if (item.kind === 'films') {
        return (
          <LazyKoreanFilmsRow
            title={item.title}
            rotationSeed={rotationSeed}
            shownSnapshot={sessionShownSnapshot}
            referenceNowMs={sessionReferenceNowMs}
            aboveKeys={coreSeenKeys}
            onItemsDisplayed={recordFeedImpressions}
            onViewAll={() => handleViewAll('kdrama-films', item.title)}
            onContentPress={handleContentPress}
          />
        );
      }
      if (item.kind === 'nsfw-lazy') {
        return (
          <LazyNsfwRow
            title={item.title}
            categoryId={item.categoryId}
            scope="kdrama"
            rotationSeed={rotationSeed}
            shownSnapshot={sessionShownSnapshot}
            referenceNowMs={sessionReferenceNowMs}
            aboveKeys={coreSeenKeys}
            onItemsDisplayed={recordFeedImpressions}
            onViewAll={() => handleViewAll(`nsfw-cat:${item.categoryId}:kdrama`, item.title)}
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
            <Text style={styles.headerTitle}>K-Drama</Text>
          </View>
          <Pressable
            onPress={() =>
              router.navigate({
                pathname: '/(tabs)/search',
                params: { scope: 'kdrama', ts: String(Date.now()) },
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
            scope="kdrama"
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
            {KDRAMA_FILTERS.map((f) => {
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
                <Text style={styles.errorTitle}>Unable to load K-Dramas</Text>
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
        scope="kdrama"
        selectedId={
          selectedCategory?.id ??
          (activeFilter === 'films' ? 'kdrama-films' : 'kdrama-all')
        }
        onSelect={(cat) => {
          if (cat.id === 'kdrama-all') {
            setSelectedCategory(null);
            setActiveFilter('all');
          } else if (cat.id === 'kdrama-films') {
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
        <VideoPlayerModal
          visible={playerState.visible}
          onClose={() => setPlayerState({ visible: false, item: null })}
          mediaType={playerState.item.media_type}
          contentId={playerState.item.id}
          season={1}
          episode={1}
          title={playerState.item.name || playerState.item.title}
          item={playerState.item}
          isKDrama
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
