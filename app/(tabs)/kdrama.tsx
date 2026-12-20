import { ContentItem } from '@/api/getProviders';
import HeroBanner from '@/components/HeroBanner';
import { HorizontalSection } from '@/components/HorizontalSection';
import { NetflixRibbon } from '@/components/NetflixBrand';
import VideoPlayerModal from '@/components/VideoPlayerModal';
import { useLibrary } from '@/hooks/useLibrary';
import {
  useAnchorRecommendations,
  useKDramaContentByGenre,
  useKoreanMovies,
  useNewKDramaReleases,
  usePersonalizedRecommendations,
  usePopularKDramas,
  useTopKDramasInIndia,
  useTrendingKDramas,
} from '@/hooks/useProviders';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Search } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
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
    };

const LazyKDramaCuratedRow = React.memo(function LazyKDramaCuratedRow({
  title,
  genreId,
  onContentPress,
}: {
  title: string;
  genreId: number;
  onContentPress: (item: ContentItem) => void;
}) {
  const { data = [], isLoading, isError } = useKDramaContentByGenre(genreId, true);
  return (
    <HorizontalSection
      title={title}
      data={data}
      isLoading={isLoading}
      isError={isError}
      onContentPress={onContentPress}
    />
  );
});

const LazyKoreanFilmsRow = React.memo(function LazyKoreanFilmsRow({
  title,
  onContentPress,
}: {
  title: string;
  onContentPress: (item: ContentItem) => void;
}) {
  const { data = [], isLoading, isError } = useKoreanMovies(true);
  return (
    <HorizontalSection
      title={title}
      data={data}
      isLoading={isLoading}
      isError={isError}
      showBrandBadges
      onContentPress={onContentPress}
    />
  );
});

export default function KDramaScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { tasteProfile, recordWatch, recordView } = useLibrary();

  const [activeFilter, setActiveFilter] = useState<KDramaFilter>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [playerState, setPlayerState] = useState<{
    visible: boolean;
    item: ContentItem | null;
  }>({ visible: false, item: null });

  const trendingQuery = useTrendingKDramas();
  const newReleasesQuery = useNewKDramaReleases();
  const popularQuery = usePopularKDramas();
  const topIndiaQuery = useTopKDramasInIndia();
  const koreanMoviesQuery = useKoreanMovies(activeFilter === 'films');
  const kdramaRecsQuery = usePersonalizedRecommendations({
    anchorItems: tasteProfile.kdramaAnchorItems,
    favoriteGenres: tasteProfile.favoriteGenres,
    preferredLanguages: tasteProfile.preferredLanguages,
    tvRatio: tasteProfile.tvRatio,
    preferredMinYear: tasteProfile.preferredMinYear,
    recentSearchQueries: tasteProfile.recentSearchQueries,
    excludeKeys: tasteProfile.excludeKeys,
    viewedKeys: tasteProfile.viewedKeys,
    scope: 'kdrama',
    enabled: tasteProfile.hasSignals,
  });
  const kdramaAnchorQuery = useAnchorRecommendations(
    tasteProfile.kdramaPrimaryAnchor,
    'kdrama'
  );

  const selectedFilterMeta = KDRAMA_FILTERS.find((f) => f.key === activeFilter);
  const selectedGenreQuery = useKDramaContentByGenre(
    selectedFilterMeta?.genreId ?? 0,
    !!selectedFilterMeta?.genreId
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

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled([
      trendingQuery.refetch(),
      newReleasesQuery.refetch(),
      popularQuery.refetch(),
      topIndiaQuery.refetch(),
    ]);
    setRefreshing(false);
  }, [trendingQuery, newReleasesQuery, popularQuery, topIndiaQuery]);

  const rows = useMemo<KDramaRow[]>(() => {
    if (activeFilter === 'films') {
      return [
        {
          kind: 'core',
          key: 'kdrama-films-focus',
          title: 'Popular Korean Films',
          data: koreanMoviesQuery.data ?? [],
          isLoading: koreanMoviesQuery.isLoading,
          isError: koreanMoviesQuery.isError,
          showBrandBadges: true,
        },
        {
          kind: 'core',
          key: 'kdrama-top10',
          title: 'Top 10 K-Dramas This Week',
          data: trendingQuery.data ?? [],
          isLoading: trendingQuery.isLoading,
          isError: trendingQuery.isError,
          showNumbers: true,
        },
      ];
    }

    if (selectedFilterMeta?.genreId) {
      return [
        {
          kind: 'core',
          key: `kdrama-filter-${activeFilter}`,
          title: `${selectedFilterMeta.label} K-Dramas`,
          data: selectedGenreQuery.data ?? [],
          isLoading: selectedGenreQuery.isLoading,
          isError: selectedGenreQuery.isError,
          showBrandBadges: true,
        },
        {
          kind: 'core',
          key: 'kdrama-top10',
          title: 'Top 10 K-Dramas This Week',
          data: trendingQuery.data ?? [],
          isLoading: trendingQuery.isLoading,
          isError: trendingQuery.isError,
          showNumbers: true,
        },
        {
          kind: 'core',
          key: 'kdrama-popular',
          title: 'Fan Favorites',
          data: popularQuery.data ?? [],
          isLoading: popularQuery.isLoading,
          isError: popularQuery.isError,
        },
      ];
    }

    const baseRows: KDramaRow[] = [];

    if (tasteProfile.hasSignals) {
      baseRows.push({
        kind: 'core',
        key: 'kdrama-for-you',
        title: 'Top K-Drama Picks for You',
        data: kdramaRecsQuery.data ?? [],
        isLoading: kdramaRecsQuery.isLoading,
        isError: kdramaRecsQuery.isError,
        showBrandBadges: true,
      });

      if (
        tasteProfile.kdramaPrimaryAnchor &&
        (kdramaAnchorQuery.isLoading || (kdramaAnchorQuery.data?.length ?? 0) > 0)
      ) {
        baseRows.push({
          kind: 'core',
          key: `kdrama-anchor-${tasteProfile.kdramaPrimaryAnchor.id}`,
          title: tasteProfile.kdramaAnchorReason,
          data: kdramaAnchorQuery.data ?? [],
          isLoading: kdramaAnchorQuery.isLoading,
          isError: kdramaAnchorQuery.isError,
        });
      }
    }

    return [
      ...baseRows,
      {
        kind: 'core',
        key: 'kdrama-top10',
        title: 'Top 10 K-Dramas This Week',
        data: trendingQuery.data ?? [],
        isLoading: trendingQuery.isLoading,
        isError: trendingQuery.isError,
        showNumbers: true,
      },
      {
        kind: 'core',
        key: 'kdrama-new',
        title: 'New K-Drama Releases',
        data: newReleasesQuery.data ?? [],
        isLoading: newReleasesQuery.isLoading,
        isError: newReleasesQuery.isError,
        showBrandBadges: true,
      },
      {
        kind: 'core',
        key: 'kdrama-india',
        title: 'Top 10 in India',
        data: topIndiaQuery.data ?? [],
        isLoading: topIndiaQuery.isLoading,
        isError: topIndiaQuery.isError,
        showNumbers: true,
      },
      {
        kind: 'core',
        key: 'kdrama-popular',
        title: 'Popular K-Dramas',
        data: popularQuery.data ?? [],
        isLoading: popularQuery.isLoading,
        isError: popularQuery.isError,
        showBrandBadges: true,
      },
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
    ];
  }, [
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
  ]);

  const headerTop = insets.top + 8;
  const heroTopPadding = headerTop + 92;

  const heroItem = useMemo(() => {
    if (activeFilter === 'films' && koreanMoviesQuery.data?.[0]) {
      return koreanMoviesQuery.data[0];
    }
    if (selectedFilterMeta?.genreId && selectedGenreQuery.data?.[0]) {
      return selectedGenreQuery.data[0];
    }
    return trendingQuery.data?.[0] ?? popularQuery.data?.[0] ?? null;
  }, [
    activeFilter,
    koreanMoviesQuery.data,
    selectedFilterMeta,
    selectedGenreQuery.data,
    trendingQuery.data,
    popularQuery.data,
  ]);

  const heroLoading = trendingQuery.isLoading || popularQuery.isLoading;
  const allFailed = !heroItem && !heroLoading && trendingQuery.isError && popularQuery.isError;

  const renderItem = useCallback(
    ({ item }: { item: KDramaRow }) => {
      if (item.kind === 'genre') {
        return (
          <LazyKDramaCuratedRow
            title={item.title}
            genreId={item.genreId}
            onContentPress={handleContentPress}
          />
        );
      }
      if (item.kind === 'films') {
        return <LazyKoreanFilmsRow title={item.title} onContentPress={handleContentPress} />;
      }
      return (
        <HorizontalSection
          title={item.title}
          data={item.data}
          isLoading={item.isLoading}
          isError={item.isError}
          showNumbers={item.showNumbers}
          showBrandBadges={item.showBrandBadges}
          onContentPress={handleContentPress}
        />
      );
    },
    [handleContentPress]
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
            onPress={() => router.navigate('/(tabs)/search')}
            hitSlop={10}
            style={styles.searchBtn}
          >
            <Search size={22} color="#FFFFFF" />
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.pillRow}
        >
          {KDRAMA_FILTERS.map((f) => {
            const active = f.key === activeFilter;
            return (
              <Pressable
                key={f.key}
                onPress={() => setActiveFilter(f.key)}
                style={[styles.pill, active && styles.pillActive]}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <FlatList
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
            tintColor="#E50914"
            colors={['#E50914']}
            progressViewOffset={heroTopPadding}
          />
        }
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
    paddingBottom: 28,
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
    backgroundColor: '#E50914',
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
