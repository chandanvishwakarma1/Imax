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
import { ArrowLeft, Check, Plus } from 'lucide-react-native';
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
}: {
  item: ContentItem;
  inMyList: boolean;
  onToggleMyList: (item: ContentItem) => void;
  onPress: () => void;
}) {
  const posterUri = getImageUrl(item.poster_path, 'w342');
  const title = item.media_type === 'movie' ? item.title : item.name || item.title;

  return (
    <View style={styles.card}>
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
};

export default function ViewAll() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    myList,
    likedItems,
    continueWatching,
    isInMyList,
    toggleMyList,
    recordView,
    recordWatch,
    removeContinueWatching,
  } = useLibrary();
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
  const isLocalLibrarySection =
    isMyListSection || isLikedListSection || isContinueWatchingSection;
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
    const flattened = pagesData?.pages.flatMap((page) => page.items) ?? [];
    return deduplicateItems(flattened);
  }, [
    isMyListSection,
    isLikedListSection,
    isContinueWatchingSection,
    myList,
    likedItems,
    continueWatching,
    pagesData,
  ]);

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
        <View style={styles.placeholder} />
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
          renderItem={({ item }) => (
            <ContentCard
              item={item}
              inMyList={isInMyList(item.id, item.media_type)}
              onToggleMyList={toggleMyList}
              onPress={() => handleContentPress(item)}
            />
          )}
          keyExtractor={(item) => `viewall-${item.media_type}-${item.id}`}
          numColumns={3}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 28 }]}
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
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#1C1C1C',
    position: 'relative',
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
    bottom: 5,
    right: 5,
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
