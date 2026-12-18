import { ContentItem, getImageUrl } from '@/api/getProviders';
import { HorizontalSection } from '@/components/HorizontalSection';
import { NetflixRibbon } from '@/components/NetflixBrand';
import { ContinueWatchingCard, POSTER_GAP } from '@/components/NetflixCard';
import VideoPlayerModal from '@/components/VideoPlayerModal';
import { ContinueWatchingEntry, DownloadEntry, useLibrary } from '@/hooks/useLibrary';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import {
  Bookmark,
  ChevronRight,
  Download,
  Play,
  Search,
  Trash2,
  Tv,
} from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function ImaxProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    myList,
    continueWatching,
    likedItems,
    downloads,
    recordWatch,
    removeContinueWatching,
    removeDownload,
  } = useLibrary();

  const [playerState, setPlayerState] = useState<{
    visible: boolean;
    item: ContentItem | null;
    season: number;
    episode: number;
  }>({ visible: false, item: null, season: 1, episode: 1 });

  const handleContentPress = useCallback(
    (item: ContentItem) => {
      router.push({
        pathname: '/ContentDetail',
        params: { content: JSON.stringify(item) },
      });
    },
    [router]
  );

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

  const handlePlayDownload = useCallback(
    (entry: DownloadEntry) => {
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

  const hasAnyContent =
    myList.length > 0 ||
    continueWatching.length > 0 ||
    likedItems.length > 0 ||
    downloads.length > 0;

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <NetflixRibbon width={18} height={30} />
          <Text style={styles.headerTitle}>IMAX</Text>
        </View>
        <Pressable
          onPress={() => router.navigate('/(tabs)/search')}
          hitSlop={10}
          style={styles.searchBtn}
        >
          <Search size={22} color="#FFFFFF" />
        </Pressable>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* Profile Summary */}
        <View style={styles.profileBlock}>
          <View style={styles.avatarBox}>
            <NetflixRibbon width={24} height={40} />
          </View>
          <Text style={styles.profileName}>IMAX Member</Text>
          <Text style={styles.profileMeta}>
            {myList.length} in My List  •  {downloads.length} Downloads  •  {likedItems.length} Liked
          </Text>
        </View>

        {/* Streaming Providers Shortcut */}
        <Pressable
          onPress={() => router.push('/AllProviders')}
          style={({ pressed }) => [styles.menuCard, pressed && { opacity: 0.8 }]}
        >
          <View style={styles.menuIconCircle}>
            <Tv size={18} color="#FFFFFF" />
          </View>
          <View style={styles.menuTextCol}>
            <Text style={styles.menuTitle}>Browse Streaming Providers</Text>
            <Text style={styles.menuSubtitle}>Explore catalogs by Netflix, Prime, Apple TV & more</Text>
          </View>
          <ChevronRight size={18} color="#8C8C8C" />
        </Pressable>

        {/* Downloads Section */}
        <View style={styles.downloadsSection}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <Download size={18} color="#FFFFFF" />
              <Text style={styles.sectionTitleInline}>Downloads</Text>
            </View>
            {downloads.length > 0 && (
              <Text style={styles.countBadge}>{downloads.length}</Text>
            )}
          </View>

          {downloads.length === 0 ? (
            <View style={styles.downloadEmptyCard}>
              <View style={styles.downloadEmptyIcon}>
                <Download size={20} color="#A3A3A3" />
              </View>
              <View style={styles.downloadEmptyCopy}>
                <Text style={styles.downloadEmptyTitle}>No Downloads Yet</Text>
                <Text style={styles.downloadEmptySub}>
                  Tap Download on any movie or TV episode to save it to your IMAX downloads list.
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.downloadList}>
              {downloads.map((entry) => {
                const posterUri = getImageUrl(entry.item.poster_path, 'w200');
                const title =
                  entry.item.media_type === 'movie'
                    ? entry.item.title
                    : entry.item.name || entry.item.title;
                const episodeTag =
                  entry.item.media_type === 'tv' && entry.season && entry.episode
                    ? `S${entry.season} • E${entry.episode}${
                        entry.episodeName ? ` — ${entry.episodeName}` : ''
                      }`
                    : 'Movie';

                return (
                  <Pressable
                    key={entry.id}
                    onPress={() => handleContentPress(entry.item)}
                    style={({ pressed }) => [styles.downloadCard, pressed && { opacity: 0.86 }]}
                  >
                    {posterUri ? (
                      <Image
                        source={{ uri: posterUri }}
                        style={styles.downloadPoster}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <View style={[styles.downloadPoster, styles.posterFallback]} />
                    )}

                    <View style={styles.downloadInfo}>
                      <Text style={styles.downloadTitle} numberOfLines={1}>
                        {title}
                      </Text>
                      <Text style={styles.downloadMeta} numberOfLines={1}>
                        {episodeTag}
                      </Text>
                      <View style={styles.qualityTagRow}>
                        <View style={styles.qualityPill}>
                          <Text style={styles.qualityPillText}>{entry.quality}</Text>
                        </View>
                        <Text style={styles.sizeText}>{entry.sizeLabel}</Text>
                      </View>
                    </View>

                    <View style={styles.downloadActions}>
                      <Pressable
                        onPress={() => handlePlayDownload(entry)}
                        hitSlop={8}
                        style={styles.downloadPlayBtn}
                        accessibilityLabel={`Play ${title}`}
                      >
                        <Play size={14} color="#000000" fill="#000000" style={{ marginLeft: 1.5 }} />
                      </Pressable>
                      <Pressable
                        onPress={() => removeDownload(entry.id)}
                        hitSlop={8}
                        style={styles.downloadDeleteBtn}
                        accessibilityLabel={`Remove ${title} from downloads`}
                      >
                        <Trash2 size={16} color="#A3A3A3" />
                      </Pressable>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {continueWatching.length > 0 && (
          <View style={styles.cwSection}>
            <Text style={styles.sectionTitle}>Continue Watching</Text>
            <FlatList
              horizontal
              data={continueWatching}
              keyExtractor={(entry) => `my-cw-${entry.item.media_type}-${entry.item.id}`}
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

        {myList.length > 0 && (
          <HorizontalSection
            title="My List"
            data={myList}
            isLoading={false}
            isError={false}
            onContentPress={handleContentPress}
          />
        )}

        {likedItems.length > 0 && (
          <HorizontalSection
            title="Titles You've Liked"
            data={likedItems}
            isLoading={false}
            isError={false}
            onContentPress={handleContentPress}
          />
        )}

        {!hasAnyContent && (
          <View style={styles.emptyBox}>
            <View style={styles.emptyIconCircle}>
              <Bookmark size={28} color="#FFFFFF" />
            </View>
            <Text style={styles.emptyTitle}>Your IMAX hub is empty</Text>
            <Text style={styles.emptySubtitle}>
              Tap + My List, Rate, or Download on any movie or TV series to save titles here.
            </Text>
            <Pressable
              onPress={() => router.navigate('/(tabs)')}
              style={({ pressed }) => [styles.browseBtn, pressed && { opacity: 0.85 }]}
            >
              <Play size={16} color="#000000" fill="#000000" />
              <Text style={styles.browseBtnText}>Find Something to Watch</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>

      {playerState.item && (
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
        />
      )}
    </View>
  );
}

const CwSeparator = () => <View style={{ width: POSTER_GAP }} />;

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
    paddingBottom: 14,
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
  },
  searchBtn: {
    padding: 4,
  },
  scrollContent: {
    paddingBottom: 32,
  },
  profileBlock: {
    alignItems: 'center',
    paddingVertical: 14,
    marginBottom: 8,
  },
  avatarBox: {
    width: 68,
    height: 68,
    borderRadius: 8,
    backgroundColor: '#181818',
    borderWidth: 1,
    borderColor: '#2E2E2E',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  profileName: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  profileMeta: {
    color: '#A3A3A3',
    fontSize: 12.5,
    marginTop: 4,
  },
  menuCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#141414',
    marginHorizontal: 14,
    marginBottom: 22,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#242424',
    gap: 12,
  },
  menuIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#E50914',
    justifyContent: 'center',
    alignItems: 'center',
  },
  menuTextCol: {
    flex: 1,
  },
  menuTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
  menuSubtitle: {
    color: '#8C8C8C',
    fontSize: 12,
    marginTop: 2,
  },
  downloadsSection: {
    marginBottom: 24,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitleInline: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  countBadge: {
    color: '#D4D4D4',
    fontSize: 12,
    fontWeight: '700',
    backgroundColor: '#242424',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  downloadEmptyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111111',
    marginHorizontal: 14,
    padding: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#222222',
    gap: 12,
  },
  downloadEmptyIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1E1E1E',
    justifyContent: 'center',
    alignItems: 'center',
  },
  downloadEmptyCopy: {
    flex: 1,
  },
  downloadEmptyTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  downloadEmptySub: {
    color: '#8C8C8C',
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
  downloadList: {
    paddingHorizontal: 14,
    gap: 10,
  },
  downloadCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#141414',
    borderRadius: 8,
    padding: 10,
    gap: 12,
    borderWidth: 1,
    borderColor: '#232323',
  },
  downloadPoster: {
    width: 52,
    height: 76,
    borderRadius: 4,
    backgroundColor: '#222222',
  },
  posterFallback: {
    backgroundColor: '#1F1F1F',
  },
  downloadInfo: {
    flex: 1,
  },
  downloadTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
  downloadMeta: {
    color: '#A3A3A3',
    fontSize: 12,
    marginTop: 3,
  },
  qualityTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  qualityPill: {
    backgroundColor: '#262626',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 3,
  },
  qualityPillText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },
  sizeText: {
    color: '#8C8C8C',
    fontSize: 11.5,
    fontWeight: '500',
  },
  downloadActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  downloadPlayBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  downloadDeleteBtn: {
    padding: 6,
  },
  cwSection: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  cwList: {
    paddingHorizontal: 14,
  },
  emptyBox: {
    marginTop: 10,
    paddingHorizontal: 32,
    alignItems: 'center',
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#191919',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 6,
  },
  emptySubtitle: {
    color: '#9CA3AF',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  browseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 4,
    gap: 8,
  },
  browseBtnText: {
    color: '#000000',
    fontSize: 14,
    fontWeight: '700',
  },
});
