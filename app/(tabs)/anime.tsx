import { ContentItem } from '@/api/getProviders';
import HeroBanner from '@/components/HeroBanner';
import { HorizontalSection } from '@/components/HorizontalSection';
import { NetflixRibbon } from '@/components/NetflixBrand';
import VideoPlayerModal from '@/components/VideoPlayerModal';
import { useLibrary } from '@/hooks/useLibrary';
import {
  useAnchorRecommendations,
  useAnimeContentByGenre,
  useAnimeMovies,
  useNewAnimeReleases,
  usePersonalizedRecommendations,
  usePopularAnime,
  useTopAnimeInIndia,
  useTrendingAnime,
} from '@/hooks/useProviders';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Search } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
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

const LazyAnimeCuratedRow = React.memo(function LazyAnimeCuratedRow({
  title,
  genreId,
  onContentPress,
}: {
  title: string;
  genreId: number;
  onContentPress: (item: ContentItem) => void;
}) {
  const { data = [], isLoading, isError } = useAnimeContentByGenre(genreId, true);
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

const LazyAnimeFilmsRow = React.memo(function LazyAnimeFilmsRow({
  title,
  onContentPress,
}: {
  title: string;
  onContentPress: (item: ContentItem) => void;
}) {
  const { data = [], isLoading, isError } = useAnimeMovies(true);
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

export default function AnimeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { tasteProfile, recordWatch, recordView } = useLibrary();

  const [activeFilter, setActiveFilter] = useState<AnimeFilter>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [playerState, setPlayerState] = useState<{
    visible: boolean;
    item: ContentItem | null;
  }>({ visible: false, item: null });

  const trendingQuery = useTrendingAnime();
  const newReleasesQuery = useNewAnimeReleases();
  const popularQuery = usePopularAnime();
  const topIndiaQuery = useTopAnimeInIndia();
  const animeMoviesQuery = useAnimeMovies(activeFilter === 'films');
  const animeRecsQuery = usePersonalizedRecommendations({
    anchorItems: tasteProfile.animeAnchorItems,
    favoriteGenres: tasteProfile.favoriteGenres,
    preferredLanguages: tasteProfile.preferredLanguages,
    tvRatio: tasteProfile.tvRatio,
    preferredMinYear: tasteProfile.preferredMinYear,
    recentSearchQueries: tasteProfile.recentSearchQueries,
    excludeKeys: tasteProfile.excludeKeys,
    viewedKeys: tasteProfile.viewedKeys,
    scope: 'anime',
    enabled: tasteProfile.hasSignals,
  });
  const animeAnchorQuery = useAnchorRecommendations(
    tasteProfile.animePrimaryAnchor,
    'anime'
  );

  const selectedFilterMeta = ANIME_FILTERS.find((f) => f.key === activeFilter);
  const selectedGenreQuery = useAnimeContentByGenre(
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
      recordWatch(
        item,
        item.media_type === 'tv' ? 1 : undefined,
        item.media_type === 'tv' ? 1 : undefined
      );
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

  const rows = useMemo<AnimeRow[]>(() => {
    if (activeFilter === 'films') {
      return [
        {
          kind: 'core',
          key: 'anime-films-focus',
          title: 'Popular Anime Feature Films',
          data: animeMoviesQuery.data ?? [],
          isLoading: animeMoviesQuery.isLoading,
          isError: animeMoviesQuery.isError,
          showBrandBadges: true,
        },
        {
          kind: 'core',
          key: 'anime-top10',
          title: 'Top 10 Anime This Week',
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
          key: `anime-filter-${activeFilter}`,
          title: `${selectedFilterMeta.label} Anime`,
          data: selectedGenreQuery.data ?? [],
          isLoading: selectedGenreQuery.isLoading,
          isError: selectedGenreQuery.isError,
          showBrandBadges: true,
        },
        {
          kind: 'core',
          key: 'anime-top10',
          title: 'Top 10 Anime This Week',
          data: trendingQuery.data ?? [],
          isLoading: trendingQuery.isLoading,
          isError: trendingQuery.isError,
          showNumbers: true,
        },
        {
          kind: 'core',
          key: 'anime-popular',
          title: 'Fan Favorites',
          data: popularQuery.data ?? [],
          isLoading: popularQuery.isLoading,
          isError: popularQuery.isError,
        },
      ];
    }

    const baseRows: AnimeRow[] = [];

    if (tasteProfile.hasSignals) {
      baseRows.push({
        kind: 'core',
        key: 'anime-for-you',
        title: 'Top Anime Picks for You',
        data: animeRecsQuery.data ?? [],
        isLoading: animeRecsQuery.isLoading,
        isError: animeRecsQuery.isError,
        showBrandBadges: true,
      });

      if (
        tasteProfile.animePrimaryAnchor &&
        (animeAnchorQuery.isLoading || (animeAnchorQuery.data?.length ?? 0) > 0)
      ) {
        baseRows.push({
          kind: 'core',
          key: `anime-anchor-${tasteProfile.animePrimaryAnchor.id}`,
          title: tasteProfile.animeAnchorReason,
          data: animeAnchorQuery.data ?? [],
          isLoading: animeAnchorQuery.isLoading,
          isError: animeAnchorQuery.isError,
        });
      }
    }

    return [
      ...baseRows,
      {
        kind: 'core',
        key: 'anime-top10',
        title: 'Top 10 Anime This Week',
        data: trendingQuery.data ?? [],
        isLoading: trendingQuery.isLoading,
        isError: trendingQuery.isError,
        showNumbers: true,
      },
      {
        kind: 'core',
        key: 'anime-new',
        title: 'New Anime Episodes',
        data: newReleasesQuery.data ?? [],
        isLoading: newReleasesQuery.isLoading,
        isError: newReleasesQuery.isError,
        showBrandBadges: true,
      },
      {
        kind: 'core',
        key: 'anime-india',
        title: 'Top 10 in India',
        data: topIndiaQuery.data ?? [],
        isLoading: topIndiaQuery.isLoading,
        isError: topIndiaQuery.isError,
        showNumbers: true,
      },
      {
        kind: 'core',
        key: 'anime-popular',
        title: 'Popular Anime Series',
        data: popularQuery.data ?? [],
        isLoading: popularQuery.isLoading,
        isError: popularQuery.isError,
        showBrandBadges: true,
      },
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
    ];
  }, [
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
  ]);

  const headerTop = insets.top + 8;
  const heroTopPadding = headerTop + 92;

  const heroItem = useMemo(() => {
    if (activeFilter === 'films' && animeMoviesQuery.data?.[0]) {
      return animeMoviesQuery.data[0];
    }
    if (selectedFilterMeta?.genreId && selectedGenreQuery.data?.[0]) {
      return selectedGenreQuery.data[0];
    }
    return trendingQuery.data?.[0] ?? popularQuery.data?.[0] ?? null;
  }, [
    activeFilter,
    animeMoviesQuery.data,
    selectedFilterMeta,
    selectedGenreQuery.data,
    trendingQuery.data,
    popularQuery.data,
  ]);

  const heroLoading = trendingQuery.isLoading || popularQuery.isLoading;
  const allFailed = !heroItem && !heroLoading && trendingQuery.isError && popularQuery.isError;

  const renderItem = useCallback(
    ({ item }: { item: AnimeRow }) => {
      if (item.kind === 'genre') {
        return (
          <LazyAnimeCuratedRow
            title={item.title}
            genreId={item.genreId}
            onContentPress={handleContentPress}
          />
        );
      }
      if (item.kind === 'films') {
        return <LazyAnimeFilmsRow title={item.title} onContentPress={handleContentPress} />;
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
            <Text style={styles.headerTitle}>Anime</Text>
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
          {ANIME_FILTERS.map((f) => {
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
