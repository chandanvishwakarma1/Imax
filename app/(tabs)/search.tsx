import { ContentItem, SearchScope, getImageUrl } from '@/api/getProviders';
import { NetflixRibbon } from '@/components/NetflixBrand';
import { NsfwFilterBadge } from '@/components/NsfwFilterBadge';
import { useDeveloperAccess } from '@/hooks/useDeveloperAccess';
import { useLibrary } from '@/hooks/useLibrary';
import { useTabScrollToTop } from '@/hooks/useTabScrollToTop';
import {
  useNsfwCatalog,
  usePopularAnime,
  usePopularKDramas,
  usePopularMovies,
  usePopularSeries,
  useSearchContent,
  useTrending,
} from '@/hooks/useProviders';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Check, Plus, Search, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width } = Dimensions.get('window');
const GRID_GAP = 8;
const GRID_PADDING = 14;
const GRID_ITEM_WIDTH = Math.floor((width - GRID_PADDING * 2 - GRID_GAP * 2) / 3);
const GRID_ITEM_HEIGHT = Math.round(GRID_ITEM_WIDTH * 1.5);

type BrowseFilter = 'trending' | 'movies' | 'tv' | 'kdrama' | 'anime';

const BROWSE_FILTERS: { key: BrowseFilter; label: string }[] = [
  { key: 'trending', label: 'All' },
  { key: 'movies', label: 'Movies' },
  { key: 'tv', label: 'TV' },
  { key: 'kdrama', label: 'K-Drama' },
  { key: 'anime', label: 'Anime' },
];

const PosterGridCard = React.memo(function PosterGridCard({
  item,
  showBadge = false,
  inMyList = false,
  onToggleMyList,
  onPress,
}: {
  item: ContentItem;
  showBadge?: boolean;
  inMyList?: boolean;
  onToggleMyList: (item: ContentItem) => void;
  onPress: (item: ContentItem) => void;
}) {
  const posterUri = getImageUrl(item.thumb_path || item.poster_path, 'w185');
  const title = item.media_type === 'movie' ? item.title : item.name || item.title;

  return (
    <View style={styles.gridCard}>
      <Pressable
        onPress={() => onPress(item)}
        style={({ pressed }) => [styles.gridFill, pressed && { opacity: 0.8 }]}
      >
        {posterUri ? (
          <Image
            source={{ uri: posterUri }}
            recyclingKey={posterUri}
            style={styles.gridPoster}
            contentFit="cover"
            transition={120}
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={[styles.gridPoster, styles.gridFallback]}>
            <Text style={styles.gridFallbackText} numberOfLines={3}>
              {title}
            </Text>
          </View>
        )}
        {showBadge && (
          <View style={styles.cardBadge}>
            <NetflixRibbon width={10} height={16} />
          </View>
        )}
      </Pressable>

      <Pressable
        onPress={() => onToggleMyList(item)}
        hitSlop={8}
        style={[styles.myListBtn, inMyList && styles.myListBtnActive]}
      >
        {inMyList ? (
          <Check size={13} color="#FFFFFF" strokeWidth={2.8} />
        ) : (
          <Plus size={14} color="#FFFFFF" strokeWidth={2.5} />
        )}
      </Pressable>
    </View>
  );
});

export default function SearchScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const resultsListRef = useTabScrollToTop<FlatList>('search');
  const browseListRef = useTabScrollToTop<FlatList>('search');
  const {
    recentSearches,
    addRecentSearch,
    removeRecentSearch,
    clearRecentSearches,
    isInMyList,
    toggleMyList,
    recordView,
  } = useLibrary();
  const { scope, ts } = useLocalSearchParams<{ scope?: string; ts?: string }>();
  const { isDeveloper, nsfwOnly } = useDeveloperAccess();

  const paramToken = `${scope ?? ''}:${ts ?? ''}`;
  const [inputText, setInputText] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [filterOverride, setFilterOverride] = useState<{
    token: string;
    filter: BrowseFilter;
  } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const filterScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const browseFilter: BrowseFilter = useMemo(() => {
    if (filterOverride && filterOverride.token === paramToken) {
      return filterOverride.filter;
    }
    if (scope === 'kdrama') return 'kdrama';
    if (scope === 'anime') return 'anime';
    return 'trending';
  }, [filterOverride, paramToken, scope]);

  const setBrowseFilter = useCallback(
    (next: BrowseFilter) => {
      setFilterOverride({ token: paramToken, filter: next });
    },
    [paramToken]
  );

  const nsfwCatalogScope: 'all' | 'kdrama' | 'anime' =
    browseFilter === 'anime' ? 'anime' : browseFilter === 'kdrama' ? 'kdrama' : 'all';
  const nsfwBrowseQuery = useNsfwCatalog(nsfwCatalogScope, 1, isDeveloper && nsfwOnly);
  const searchScope: SearchScope = browseFilter === 'trending' ? 'all' : browseFilter;

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      const trimmed = inputText.trim();
      setDebouncedQuery(trimmed);
      if (trimmed.length >= 2) {
        addRecentSearch(trimmed);
      }
    }, 350);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [inputText, addRecentSearch]);

  const {
    data: searchData,
    isLoading: searchLoading,
    isError: searchError,
    error: searchErrorMsg,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    refetch,
  } = useSearchContent(debouncedQuery, searchScope);

  const trendingQuery = useTrending('week');
  const moviesQuery = usePopularMovies();
  const seriesQuery = usePopularSeries();
  const kdramaQuery = usePopularKDramas();
  const animeQuery = usePopularAnime();

  const browseData = useMemo(() => {
    if (isDeveloper && nsfwOnly) {
      const nsfwItems = nsfwBrowseQuery.data ?? [];
      if (browseFilter === 'anime') {
        return {
          title: 'Anime 18+ Catalog',
          items: nsfwItems,
          isLoading: nsfwBrowseQuery.isLoading,
          isError: nsfwBrowseQuery.isError,
          refetch: nsfwBrowseQuery.refetch,
        };
      }
      if (browseFilter === 'kdrama') {
        return {
          title: 'K-Drama 18+ Catalog',
          items: nsfwItems,
          isLoading: nsfwBrowseQuery.isLoading,
          isError: nsfwBrowseQuery.isError,
          refetch: nsfwBrowseQuery.refetch,
        };
      }
      if (browseFilter === 'movies') {
        return {
          title: 'NSFW Movies Catalog',
          items: nsfwItems.filter((item) => item.media_type === 'movie'),
          isLoading: nsfwBrowseQuery.isLoading,
          isError: nsfwBrowseQuery.isError,
          refetch: nsfwBrowseQuery.refetch,
        };
      }
      if (browseFilter === 'tv') {
        return {
          title: 'NSFW TV Catalog',
          items: nsfwItems.filter((item) => item.media_type === 'tv'),
          isLoading: nsfwBrowseQuery.isLoading,
          isError: nsfwBrowseQuery.isError,
          refetch: nsfwBrowseQuery.refetch,
        };
      }
      return {
        title: 'NSFW Only Catalog',
        items: nsfwItems,
        isLoading: nsfwBrowseQuery.isLoading,
        isError: nsfwBrowseQuery.isError,
        refetch: nsfwBrowseQuery.refetch,
      };
    }

    switch (browseFilter) {
      case 'movies':
        return {
          title: 'Popular Movies',
          items: moviesQuery.data ?? [],
          isLoading: moviesQuery.isLoading,
          isError: moviesQuery.isError,
          refetch: moviesQuery.refetch,
        };
      case 'tv':
        return {
          title: 'Popular TV Shows',
          items: seriesQuery.data ?? [],
          isLoading: seriesQuery.isLoading,
          isError: seriesQuery.isError,
          refetch: seriesQuery.refetch,
        };
      case 'kdrama':
        return {
          title: 'Popular K-Dramas',
          items: kdramaQuery.data ?? [],
          isLoading: kdramaQuery.isLoading,
          isError: kdramaQuery.isError,
          refetch: kdramaQuery.refetch,
        };
      case 'anime':
        return {
          title: 'Popular Anime',
          items: animeQuery.data ?? [],
          isLoading: animeQuery.isLoading,
          isError: animeQuery.isError,
          refetch: animeQuery.refetch,
        };
      default:
        return {
          title: 'Trending Movies & TV',
          items: trendingQuery.data ?? [],
          isLoading: trendingQuery.isLoading,
          isError: trendingQuery.isError,
          refetch: trendingQuery.refetch,
        };
    }
  }, [
    isDeveloper,
    nsfwOnly,
    nsfwBrowseQuery.data,
    nsfwBrowseQuery.isLoading,
    nsfwBrowseQuery.isError,
    nsfwBrowseQuery.refetch,
    browseFilter,
    trendingQuery.data,
    trendingQuery.isLoading,
    trendingQuery.isError,
    trendingQuery.refetch,
    moviesQuery.data,
    moviesQuery.isLoading,
    moviesQuery.isError,
    moviesQuery.refetch,
    seriesQuery.data,
    seriesQuery.isLoading,
    seriesQuery.isError,
    seriesQuery.refetch,
    kdramaQuery.data,
    kdramaQuery.isLoading,
    kdramaQuery.isError,
    kdramaQuery.refetch,
    animeQuery.data,
    animeQuery.isLoading,
    animeQuery.isError,
    animeQuery.refetch,
  ]);

  const results = useMemo(() => {
    const items = searchData?.pages.flatMap((page) => page.items) ?? [];
    return Array.from(
      new Map(items.map((item) => [`${item.media_type}-${item.id}`, item])).values()
    );
  }, [searchData]);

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

  const handleRecentPress = useCallback((term: string) => {
    setInputText(term);
    setDebouncedQuery(term);
  }, []);

  const showSearchResults = debouncedQuery.length > 0;

  const searchPlaceholder = useMemo(() => {
    switch (browseFilter) {
      case 'anime':
        return 'Search anime...';
      case 'kdrama':
        return 'Search K-Dramas...';
      case 'movies':
        return 'Search movies...';
      case 'tv':
        return 'Search TV shows...';
      default:
        return 'Search shows, movies...';
    }
  }, [browseFilter]);

  const searchHeaderTitle = useMemo(() => {
    switch (browseFilter) {
      case 'anime':
        return 'Anime Results';
      case 'kdrama':
        return 'K-Drama Results';
      case 'movies':
        return 'Movie Results';
      case 'tv':
        return 'TV Show Results';
      default:
        return 'Top Results';
    }
  }, [browseFilter]);

  useEffect(() => {
    const id = setTimeout(() => {
      if (browseFilter === 'anime' || browseFilter === 'kdrama') {
        filterScrollRef.current?.scrollToEnd({ animated: false });
      } else if (browseFilter === 'trending') {
        filterScrollRef.current?.scrollTo({ x: 0, animated: false });
      }
    }, 30);
    return () => clearTimeout(id);
  }, [browseFilter, showSearchResults, isDeveloper, nsfwOnly]);

  const renderFilterPills = useCallback(
    () => (
      <ScrollView
        ref={filterScrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterPillsRow}
      >
        <NsfwFilterBadge />
        {BROWSE_FILTERS.map((f) => {
          const active = f.key === browseFilter;
          return (
            <Pressable
              key={f.key}
              onPress={() => setBrowseFilter(f.key)}
              style={[styles.filterPill, active && styles.filterPillActive]}
            >
              <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    ),
    [browseFilter, setBrowseFilter]
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top + 6 }]}>
      {/* Netflix Search Header */}
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn}>
          <ArrowLeft size={24} color="#FFFFFF" />
        </Pressable>

        <View style={styles.searchBar}>
          <Search size={18} color="#9CA3AF" />
          <TextInput
            style={styles.searchInput}
            placeholder={searchPlaceholder}
            placeholderTextColor="#8C8C8C"
            value={inputText}
            onChangeText={setInputText}
            returnKeyType="search"
            autoCorrect={false}
          />
          {inputText.length > 0 && (
            <Pressable
              onPress={() => {
                setInputText('');
                setDebouncedQuery('');
              }}
              hitSlop={8}
            >
              <X size={18} color="#9CA3AF" />
            </Pressable>
          )}
        </View>
      </View>

      {showSearchResults ? (
        searchLoading && results.length === 0 ? (
          <View style={{ flex: 1 }}>
            <View style={{ paddingHorizontal: 12 }}>{renderFilterPills()}</View>
            <View style={styles.centerState}>
              <ActivityIndicator size="large" color="#84CC16" />
            </View>
          </View>
        ) : searchError ? (
          <View style={{ flex: 1 }}>
            <View style={{ paddingHorizontal: 12 }}>{renderFilterPills()}</View>
            <View style={styles.centerState}>
              <Text style={styles.errorText}>
                {searchErrorMsg instanceof Error ? searchErrorMsg.message : 'Search failed'}
              </Text>
              <Pressable onPress={() => refetch()} style={styles.retryBtn}>
                <Text style={styles.retryText}>Try Again</Text>
              </Pressable>
            </View>
          </View>
        ) : results.length === 0 ? (
          <View style={{ flex: 1 }}>
            <View style={{ paddingHorizontal: 12 }}>{renderFilterPills()}</View>
            <View style={styles.centerState}>
              <Text style={styles.emptyTitle}>Oh darn. We don&apos;t have that.</Text>
              <Text style={styles.emptySubtitle}>
                {browseFilter === 'anime'
                  ? 'Try searching for another anime title.'
                  : browseFilter === 'kdrama'
                    ? 'Try searching for another K-Drama or Korean film.'
                    : 'Try searching for another movie, show, or actor.'}
              </Text>
            </View>
          </View>
        ) : (
          <FlatList
            ref={resultsListRef}
            data={results}
            numColumns={3}
            keyExtractor={(item) => `search-${searchScope}-${item.media_type}-${item.id}`}
            renderItem={({ item }) => (
              <PosterGridCard
                item={item}
                inMyList={isInMyList(item.id, item.media_type)}
                onToggleMyList={toggleMyList}
                onPress={handleContentPress}
              />
            )}
            ListHeaderComponent={
              <View>
                {renderFilterPills()}
                <Text style={styles.resultsHeader}>{searchHeaderTitle}</Text>
              </View>
            }
            columnWrapperStyle={styles.gridColumnWrap}
            contentContainerStyle={styles.gridList}
            showsVerticalScrollIndicator={false}
            removeClippedSubviews
            onEndReached={() => {
              if (hasNextPage && !isFetchingNextPage) {
                fetchNextPage();
              }
            }}
            onEndReachedThreshold={0.4}
            ListFooterComponent={
              isFetchingNextPage ? (
                <View style={styles.footerLoader}>
                  <ActivityIndicator size="small" color="#84CC16" />
                </View>
              ) : undefined
            }
          />
        )
      ) : (
        <FlatList
          ref={browseListRef}
          data={browseData.items}
          numColumns={3}
          keyExtractor={(item) => `browse-${browseFilter}-${item.media_type}-${item.id}`}
          renderItem={({ item, index }) => (
            <PosterGridCard
              item={item}
              showBadge={index % 4 === 0}
              inMyList={isInMyList(item.id, item.media_type)}
              onToggleMyList={toggleMyList}
              onPress={handleContentPress}
            />
          )}
          columnWrapperStyle={styles.gridColumnWrap}
          contentContainerStyle={styles.gridList}
          showsVerticalScrollIndicator={false}
          removeClippedSubviews
          ListHeaderComponent={
            <View>
              {recentSearches.length > 0 && (
                <View style={styles.recentSection}>
                  <View style={styles.recentHeader}>
                    <Text style={styles.sectionHeading}>Recent Searches</Text>
                    <Pressable onPress={clearRecentSearches} hitSlop={8}>
                      <Text style={styles.clearLink}>Clear</Text>
                    </Pressable>
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.recentChips}
                  >
                    {recentSearches.map((term) => (
                      <View key={term} style={styles.recentChip}>
                        <Pressable onPress={() => handleRecentPress(term)}>
                          <Text style={styles.recentChipText}>{term}</Text>
                        </Pressable>
                        <Pressable onPress={() => removeRecentSearch(term)} hitSlop={6}>
                          <X size={13} color="#A3A3A3" />
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                </View>
              )}

              {renderFilterPills()}

              <Text style={styles.resultsHeader}>{browseData.title}</Text>
            </View>
          }
          ListEmptyComponent={
            browseData.isLoading ? (
              <View style={styles.centerMini}>
                <ActivityIndicator size="large" color="#84CC16" />
              </View>
            ) : browseData.isError ? (
              <View style={styles.centerMini}>
                <Text style={styles.errorText}>Unable to load titles.</Text>
                <Pressable onPress={() => browseData.refetch()} style={styles.retryBtn}>
                  <Text style={styles.retryText}>Retry</Text>
                </Pressable>
              </View>
            ) : undefined
          }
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 12,
    gap: 10,
  },
  backBtn: {
    padding: 4,
  },
  searchBar: {
    flex: 1,
    height: 42,
    borderRadius: 18,
    backgroundColor: '#262626',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: '#FFFFFF',
    paddingVertical: 0,
  },
  recentSection: {
    marginBottom: 14,
  },
  recentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  clearLink: {
    color: '#A3A3A3',
    fontSize: 13,
    fontWeight: '600',
  },
  recentChips: {
    gap: 8,
  },
  recentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E1E1E',
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 12,
    gap: 6,
  },
  recentChipText: {
    color: '#E5E5E5',
    fontSize: 13,
    fontWeight: '500',
  },
  filterPillsRow: {
    gap: 6,
    paddingBottom: 14,
  },
  filterPill: {
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 16,
    backgroundColor: '#1A1A1A',
    borderWidth: 1,
    borderColor: '#2E2E2E',
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterPillActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  filterPillText: {
    color: '#D4D4D4',
    fontSize: 12.5,
    fontWeight: '600',
  },
  filterPillTextActive: {
    color: '#000000',
  },
  sectionHeading: {
    fontSize: 17,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  resultsHeader: {
    fontSize: 17,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 12,
  },
  gridList: {
    paddingHorizontal: GRID_PADDING,
    paddingBottom: 98,
  },
  gridColumnWrap: {
    gap: GRID_GAP,
    marginBottom: GRID_GAP,
  },
  gridCard: {
    width: GRID_ITEM_WIDTH,
    height: GRID_ITEM_HEIGHT,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#1C1C1C',
    position: 'relative',
  },
  gridFill: {
    width: '100%',
    height: '100%',
  },
  gridPoster: {
    width: '100%',
    height: '100%',
  },
  myListBtn: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 5,
  },
  myListBtnActive: {
    backgroundColor: '#65A30D',
    borderColor: '#65A30D',
  },
  cardBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
  },
  gridFallback: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 8,
    backgroundColor: '#1F1F1F',
  },
  gridFallbackText: {
    color: '#A3A3A3',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  centerState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  centerMini: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
  },
  emptySubtitle: {
    color: '#9CA3AF',
    fontSize: 14,
    textAlign: 'center',
  },
  errorText: {
    color: '#84CC16',
    fontSize: 15,
    textAlign: 'center',
    marginBottom: 12,
  },
  retryBtn: {
    backgroundColor: '#65A30D',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 4,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  footerLoader: {
    paddingVertical: 18,
    alignItems: 'center',
  },
});
