import { ContentItem, getImageUrl } from '@/api/getProviders';
import AnimeVideoPlayerModal from '@/components/AnimeVideoPlayerModal';
import { ContinueWatchingCard } from '@/components/NetflixCard';
import VideoPlayerModal from '@/components/VideoPlayerModal';
import { useDeveloperAccess } from '@/hooks/useDeveloperAccess';
import { ContinueWatchingEntry, useLibrary } from '@/hooks/useLibrary';
import { useInfiniteSectionContent } from '@/hooks/useProviders';
import { isAnimeContentItem } from '@/utils/contentFilter';
import { deduplicateItems } from '@/utils/feedRotation';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Check, Plus, Trash2 } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width } = Dimensions.get('window');
const GRID_GAP = 8;
const GRID_PADDING = 14;
const POSTER_WIDTH = Math.floor((width - GRID_PADDING * 2 - GRID_GAP * 2) / 3);
const POSTER_HEIGHT = Math.round(POSTER_WIDTH * 1.5);

const ContentCard = React.memo(function ContentCard({
  item,
  inMyList,
  onToggleMyList,
  onPress,
  selectionMode,
  selected,
}: {
  item: ContentItem;
  inMyList: boolean;
  onToggleMyList: (item: ContentItem) => void;
  onPress: () => void;
  selectionMode?: boolean;
  selected?: boolean;
}) {
  const posterUri = getImageUrl(item.poster_path, 'w342');
  const title = item.media_type === 'movie' ? item.title : item.name || item.title;

  return (
    <View style={[styles.card, selectionMode && selected && styles.cardSelected]}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.fullBox, pressed && { opacity: 0.8 }]}
      >
        {posterUri ? (
          <Image
            source={{ uri: posterUri }}
            style={styles.poster}
            contentFit="cover"
            transition={120}
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={[styles.poster, styles.posterFallback]}>
            <Text style={styles.fallbackTitle} numberOfLines={3}>
              {title}
            </Text>
          </View>
        )}
      </Pressable>
      {selectionMode ? (
        <View
          pointerEvents="none"
          style={[styles.selectCircle, selected && styles.selectCircleActive]}
        >
          {selected && <Check size={12} color="#090A07" strokeWidth={3} />}
        </View>
      ) : (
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
      )}
    </View>
  );
});

const SECTION_TITLES: Record<string, string> = {
  'netflix-top10': 'Top 10 Movies Today',
  'netflix-top10-series': 'Top 10 TV Shows Today',
  'trending-today': 'Trending Today',
  'trending-week': 'Popular This Week',
  'new-releases': 'Recently Released',
  'hidden-gems': 'Hidden Gems',
  'discover-new': 'Discover Something New',
  kdrama: 'Popular K-Dramas',
  'kdrama-trending': 'Trending K-Dramas',
  'kdrama-hidden-gems': 'Hidden Gems from Korea',
  'anime-popular': 'Popular Anime Series',
  'anime-trending': 'Trending Anime',
  'anime-hidden-gems': 'Hidden Anime Gems',
  'popular-series': 'Popular TV Shows',
  'popular-movies': 'Popular Movies',
  'top-india': 'Top 10 in India',
  'my-list': 'My List',
  'liked-list': "Titles You've Liked",
  'continue-watching': 'Continue Watching',
  'watch-history': 'Watch History',
};

export default function ViewAll() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    myList,
    likedItems,
    continueWatching,
    viewedItems,
    isInMyList,
    toggleMyList,
    recordView,
    recordWatch,
    removeContinueWatching,
    removeFromWatchHistory,
  } = useLibrary();
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedHistoryKeys, setSelectedHistoryKeys] = useState<string[]>([]);
  const [playerState, setPlayerState] = useState<{
    visible: boolean;
    item: ContentItem | null;
    season: number;
    episode: number;
  }>({ visible: false, item: null, season: 1, episode: 1 });

  const handleContinuePlay = useCallback(
    (entry: ContinueWatchingEntry) => {
      recordWatch(entry.item, entry.season ?? 1, entry.episode ?? 1);
      setPlayerState({
        visible: true,
        item: entry.item,
        season: entry.season ?? 1,
        episode: entry.episode ?? 1,
      });
    },
    [recordWatch]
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
  useDeveloperAccess();
  const { section, title: customTitle } = useLocalSearchParams();
  const sectionType = (section as string) || 'trending-week';
  const isMyListSection = sectionType === 'my-list';
  const isLikedListSection = sectionType === 'liked-list';
  const isContinueWatchingSection = sectionType === 'continue-watching';
  const isWatchHistorySection = sectionType === 'watch-history';
  const isLocalLibrarySection =
    isMyListSection ||
    isLikedListSection ||
    isContinueWatchingSection ||
    isWatchHistorySection;
  const title =
    (typeof customTitle === 'string' && customTitle.trim()) ||
    SECTION_TITLES[sectionType] ||
    'Discover Titles';

  const {
    data: pagesData,
    isLoading: remoteLoading,
    isError: remoteError,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    refetch,
  } = useInfiniteSectionContent(sectionType);

  const isLoading = isLocalLibrarySection ? false : remoteLoading;
  const isError = isLocalLibrarySection ? false : remoteError;

  const data = useMemo(() => {
    if (isMyListSection) return myList;
    if (isLikedListSection) return likedItems;
    if (isContinueWatchingSection) return continueWatching.map((entry) => entry.item);
    if (isWatchHistorySection) {
      return [...viewedItems]
        .sort((a, b) => b.lastViewedAt - a.lastViewedAt)
        .map((entry) => entry.item);
    }
    const flattened = pagesData?.pages.flatMap((page) => page.items) ?? [];
    return deduplicateItems(flattened);
  }, [
    isMyListSection,
    isLikedListSection,
    isContinueWatchingSection,
    isWatchHistorySection,
    myList,
    likedItems,
    continueWatching,
    viewedItems,
    pagesData,
  ]);

  const toggleHistorySelection = useCallback((item: ContentItem) => {
    const key = `${item.media_type}:${item.id}`;
    setSelectedHistoryKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }, []);

  const handleRemoveSelectedHistory = useCallback(() => {
    if (selectedHistoryKeys.length === 0) return;
    const keys = selectedHistoryKeys.map((raw) => {
      const [mediaType, idStr] = raw.split(':');
      return {
        mediaType: (mediaType === 'tv' ? 'tv' : 'movie') as 'movie' | 'tv',
        id: Number(idStr),
      };
    });
    removeFromWatchHistory(keys);
    setSelectedHistoryKeys([]);
    setSelectionMode(false);
  }, [selectedHistoryKeys, removeFromWatchHistory]);

  const handleLoadMore = useCallback(() => {
    if (!isLocalLibrarySection && hasNextPage && !isFetchingNextPage) {
      void fetchNextPage();
    }
  }, [isLocalLibrarySection, hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (isLoading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#84CC16" />
      </View>
    );
  }

  if (isError && data.length === 0) {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.errorText}>Failed to load content</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable onPress={() => void refetch()} style={styles.backButton}>
            <Text style={styles.backButtonText}>Retry</Text>
          </Pressable>
          <Pressable onPress={() => router.back()} style={[styles.backButton, { backgroundColor: '#262626' }]}>
            <Text style={styles.backButtonText}>Go Back</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top + 6 }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <ArrowLeft size={24} color="#FFFFFF" />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {title}
        </Text>
        {isWatchHistorySection && data.length > 0 ? (
          <Pressable
            onPress={() => {
              if (selectionMode) {
                setSelectionMode(false);
                setSelectedHistoryKeys([]);
              } else {
                setSelectionMode(true);
              }
            }}
            hitSlop={8}
            style={({ pressed }) => [
              styles.selectHeaderBtn,
              pressed && { opacity: 0.75 },
            ]}
          >
            <Text style={styles.selectHeaderText}>
              {selectionMode ? 'Cancel' : 'Select'}
            </Text>
          </Pressable>
        ) : (
          <View style={styles.placeholder} />
        )}
      </View>

      {isContinueWatchingSection ? (
        <FlatList
          data={continueWatching}
          renderItem={({ item: entry }) => (
            <ContinueWatchingCard
              entry={entry}
              onPlay={handleContinuePlay}
              onInfo={handleContentPress}
              onRemove={removeContinueWatching}
            />
          )}
          keyExtractor={(entry) => `viewall-cw-${entry.item.media_type}-${entry.item.id}`}
          numColumns={3}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 28 }]}
          columnWrapperStyle={styles.columnWrapper}
          showsVerticalScrollIndicator={false}
          removeClippedSubviews
          ListEmptyComponent={
            <View style={styles.centerContainer}>
              <Text style={styles.emptyText}>No content found</Text>
            </View>
          }
        />
      ) : (
        <FlatList
          data={data}
          extraData={selectionMode ? selectedHistoryKeys : undefined}
          renderItem={({ item }) => {
            const itemKey = `${item.media_type}:${item.id}`;
            const isSelected = selectedHistoryKeys.includes(itemKey);
            return (
              <ContentCard
                item={item}
                inMyList={isInMyList(item.id, item.media_type)}
                onToggleMyList={toggleMyList}
                selectionMode={isWatchHistorySection && selectionMode}
                selected={isSelected}
                onPress={() =>
                  isWatchHistorySection && selectionMode
                    ? toggleHistorySelection(item)
                    : handleContentPress(item)
                }
              />
            );
          }}
          keyExtractor={(item) => `viewall-${item.media_type}-${item.id}`}
          numColumns={3}
          contentContainerStyle={[
            styles.list,
            { paddingBottom: insets.bottom + (selectionMode ? 96 : 28) },
          ]}
          columnWrapperStyle={styles.columnWrapper}
          showsVerticalScrollIndicator={false}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.5}
          removeClippedSubviews
          ListFooterComponent={
            isFetchingNextPage ? (
              <View style={{ paddingVertical: 18 }}>
                <ActivityIndicator size="small" color="#84CC16" />
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <View style={styles.centerContainer}>
              <Text style={styles.emptyText}>No content found</Text>
            </View>
          }
        />
      )}

      {isWatchHistorySection && selectionMode && (
        <View
          style={[
            styles.selectionBar,
            { paddingBottom: Math.max(14, insets.bottom + 8) },
          ]}
        >
          <Text style={styles.selectionCount}>
            {selectedHistoryKeys.length} selected
          </Text>
          <Pressable
            onPress={handleRemoveSelectedHistory}
            disabled={selectedHistoryKeys.length === 0}
            style={({ pressed }) => [
              styles.removeBtn,
              selectedHistoryKeys.length === 0 && styles.removeBtnDisabled,
              pressed && selectedHistoryKeys.length > 0 && { opacity: 0.85 },
            ]}
          >
            <Trash2 size={15} color="#090A07" />
            <Text style={styles.removeBtnText}>Remove</Text>
          </Pressable>
        </View>
      )}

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

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: '#000000',
  },
  backBtn: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: '#FFFFFF',
    flex: 1,
    marginLeft: 12,
  },
  placeholder: {
    width: 32,
  },
  list: {
    paddingHorizontal: GRID_PADDING,
    paddingTop: 4,
  },
  columnWrapper: {
    gap: GRID_GAP,
    marginBottom: GRID_GAP,
  },
  card: {
    width: POSTER_WIDTH,
    height: POSTER_HEIGHT,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#1C1C1C',
    position: 'relative',
  },
  cardSelected: {
    borderWidth: 2,
    borderColor: '#84CC16',
  },
  selectHeaderBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: '#161A11',
  },
  selectHeaderText: {
    color: '#84CC16',
    fontSize: 13.5,
    fontWeight: '700',
  },
  selectCircle: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 6,
  },
  selectCircleActive: {
    backgroundColor: '#84CC16',
    borderColor: '#84CC16',
  },
  selectionBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#0E100A',
    borderTopWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.1)',
    paddingHorizontal: 16,
    paddingTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectionCount: {
    color: '#F7F8F3',
    fontSize: 14.5,
    fontWeight: '700',
  },
  removeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#84CC16',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
  },
  removeBtnDisabled: {
    opacity: 0.4,
  },
  removeBtnText: {
    color: '#090A07',
    fontSize: 14,
    fontWeight: '700',
  },
  fullBox: {
    width: '100%',
    height: '100%',
  },
  poster: {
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
  posterFallback: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 8,
    backgroundColor: '#1F1F1F',
  },
  fallbackTitle: {
    color: '#A3A3A3',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    backgroundColor: '#000000',
  },
  errorText: {
    fontSize: 16,
    color: '#84CC16',
    marginBottom: 16,
  },
  backButton: {
    backgroundColor: '#65A30D',
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 4,
  },
  backButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  emptyText: {
    fontSize: 15,
    color: '#8C8C8C',
  },
});
