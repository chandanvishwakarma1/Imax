import { ContentItem } from '@/api/getProviders';
import { DeveloperUnlockModal } from '@/components/DeveloperUnlockModal';
import { HorizontalSection } from '@/components/HorizontalSection';
import { NetflixRibbon } from '@/components/NetflixBrand';
import { ContinueWatchingCard, POSTER_GAP } from '@/components/NetflixCard';
import AnimeVideoPlayerModal from '@/components/AnimeVideoPlayerModal';
import VideoPlayerModal from '@/components/VideoPlayerModal';
import { useAppUpdates } from '@/hooks/useAppUpdates';
import { useDownloadManager } from '@/hooks/useDownloadManager';
import { ContinueWatchingEntry, useLibrary } from '@/hooks/useLibrary';
import { useTabScrollToTop } from '@/hooks/useTabScrollToTop';
import { isAnimeContentItem } from '@/utils/contentFilter';
import { formatSpeed } from '@/utils/hlsDownloader';
import { formatPublicFolderLabel, isPublicDirectoryAccessible } from '@/utils/publicStorage';
import * as Application from 'expo-application';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { useRouter } from 'expo-router';
import {
  Bookmark,
  ChevronRight,
  Download,
  Play,
  RefreshCw,
  Search,
  Tv,
} from 'lucide-react-native';
import React, { ComponentRef, useCallback, useRef, useState } from 'react';
import { ActivityIndicator, DeviceEventEmitter, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const IS_EXPO_GO =
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
  Constants.appOwnership === 'expo' ||
  Application.applicationId === 'host.exp.exponent';

export default function ImaxProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const scrollRef = useTabScrollToTop<ComponentRef<typeof ScrollView>>('my-imax');
  const {
    myList,
    continueWatching,
    likedItems,
    downloads,
    publicStorageRootUri,
    publicStorageLabel,
    recordWatch,
    removeContinueWatching,
  } = useLibrary();
  const { activeJobs, activeJobCount, totalDownloadSpeedBps } = useDownloadManager();
  const appUpdates = useAppUpdates();
  const [devModalVisible, setDevModalVisible] = useState(false);
  const devTapCountRef = useRef(0);
  const devTapResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleProfileSecretTap = useCallback(() => {
    devTapCountRef.current += 1;
    if (devTapResetTimerRef.current) {
      clearTimeout(devTapResetTimerRef.current);
    }
    if (devTapCountRef.current >= 7) {
      devTapCountRef.current = 0;
      devTapResetTimerRef.current = null;
      setDevModalVisible(true);
      return;
    }
    devTapResetTimerRef.current = setTimeout(() => {
      devTapCountRef.current = 0;
      devTapResetTimerRef.current = null;
    }, 2500);
  }, []);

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

  const hasPublicStorage = Boolean(
    publicStorageRootUri && isPublicDirectoryAccessible(publicStorageRootUri)
  );
  const storageDisplayLabel = hasPublicStorage
    ? publicStorageLabel || formatPublicFolderLabel(publicStorageRootUri)
    : 'App storage only';

  const hasAnyContent =
    myList.length > 0 ||
    continueWatching.length > 0 ||
    likedItems.length > 0 ||
    downloads.length > 0 ||
    activeJobs.length > 0;

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <NetflixRibbon width={18} height={30} />
          <Text style={styles.headerTitle}>IMAX</Text>
        </View>
        <Pressable
          onPress={() =>
            router.navigate({
              pathname: '/(tabs)/search',
              params: { scope: 'all', ts: String(Date.now()) },
            })
          }
          hitSlop={10}
          style={styles.searchBtn}
        >
          <Search size={22} color="#FFFFFF" />
        </Pressable>
      </View>

      <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* Profile Summary */}
        <Pressable onPress={handleProfileSecretTap} style={styles.profileBlock}>
          <View style={styles.avatarBox}>
            <NetflixRibbon width={24} height={40} />
          </View>
          <Text style={styles.profileName}>IMAX Member</Text>
          <Text style={styles.profileMeta}>
            {myList.length} in My List  •  {downloads.length} Downloads  •  {likedItems.length} Liked
          </Text>
        </Pressable>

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

        {/* Downloads Entry Card (matches Netflix IMAX menu rows) */}
        <Pressable
          onPress={() => router.push('/Downloads')}
          style={({ pressed }) => [
            styles.menuCard,
            pressed && { opacity: 0.84 },
          ]}
        >
          <View
            style={[
              styles.downloadsLaunchIcon,
              activeJobCount > 0 && styles.downloadsLaunchIconActive,
            ]}
          >
            <Download size={18} color="#FFFFFF" />
          </View>
          <View style={styles.menuTextCol}>
            <View style={styles.downloadsTitleRow}>
              <Text style={styles.menuTitle}>Downloads</Text>
              {activeJobCount + downloads.length > 0 && (
                <View
                  style={[
                    styles.downloadsCountPill,
                    activeJobCount > 0 && styles.downloadsCountPillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.downloadsCountText,
                      activeJobCount > 0 && styles.downloadsCountTextActive,
                    ]}
                  >
                    {activeJobCount > 0 ? `${activeJobCount} Active` : `${downloads.length} Saved`}
                  </Text>
                </View>
              )}
            </View>
            <Text style={styles.menuSubtitle} numberOfLines={1}>
              {totalDownloadSpeedBps > 0
                ? `Downloading • ${formatSpeed(totalDownloadSpeedBps)}`
                : `Offline shows, web grabber & ${storageDisplayLabel}`}
            </Text>
          </View>
          <ChevronRight size={18} color="#8C8C8C" />
        </Pressable>

        {/* OTA & APK App Updates Row */}
        <Pressable
          onPress={() => void appUpdates.checkForUpdatesManual()}
          style={({ pressed }) => [
            styles.downloadsLaunchCard,
            pressed && { opacity: 0.84 },
          ]}
        >
          <View
            style={[
              styles.downloadsLaunchIcon,
              appUpdates.isUpdateReady && styles.downloadsLaunchIconActive,
            ]}
          >
            {appUpdates.isBusy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <RefreshCw size={17} color="#FFFFFF" />
            )}
          </View>
          <View style={styles.menuTextCol}>
            <View style={styles.downloadsTitleRow}>
              <Text style={styles.menuTitle}>App Updates</Text>
              {appUpdates.isUpdateReady && (
                <View style={[styles.downloadsCountPill, styles.downloadsCountPillActive]}>
                  <Text style={[styles.downloadsCountText, styles.downloadsCountTextActive]}>
                    Ready
                  </Text>
                </View>
              )}
            </View>
            <Text style={styles.menuSubtitle} numberOfLines={1}>
              {appUpdates.statusLabel}
            </Text>
          </View>
          <ChevronRight size={18} color="#8C8C8C" />
        </Pressable>

        {/* Replay Splash Animation (Expo Go only, excluded from standalone/OTA builds) */}
        {IS_EXPO_GO && (
          <Pressable
            onPress={() => DeviceEventEmitter.emit('imax:replaySplash')}
            style={({ pressed }) => [
              styles.downloadsLaunchCard,
              pressed && { opacity: 0.84 },
            ]}
          >
            <View style={styles.downloadsLaunchIcon}>
              <Play size={16} color="#84CC16" />
            </View>
            <View style={styles.menuTextCol}>
              <Text style={styles.menuTitle}>Replay Splash Animation</Text>
              <Text style={styles.menuSubtitle} numberOfLines={1}>
                Preview the imax startup animation anytime
              </Text>
            </View>
            <ChevronRight size={18} color="#8C8C8C" />
          </Pressable>
        )}

        {continueWatching.length > 0 && (
          <View style={styles.cwSection}>
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/ViewAll',
                  params: { section: 'continue-watching', title: 'Continue Watching' },
                })
              }
              style={styles.cwHeaderRow}
            >
              <Text style={styles.sectionTitle}>Continue Watching</Text>
              <ChevronRight size={18} color="#B3B3B3" />
            </Pressable>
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
            onViewAll={() =>
              router.push({
                pathname: '/ViewAll',
                params: { section: 'my-list', title: 'My List' },
              })
            }
            onContentPress={handleContentPress}
          />
        )}

        {likedItems.length > 0 && (
          <HorizontalSection
            title="Titles You've Liked"
            data={likedItems}
            isLoading={false}
            isError={false}
            onViewAll={() =>
              router.push({
                pathname: '/ViewAll',
                params: { section: 'liked-list', title: "Titles You've Liked" },
              })
            }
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

      <DeveloperUnlockModal
        visible={devModalVisible}
        onClose={() => setDevModalVisible(false)}
      />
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
    paddingBottom: 102,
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
    marginBottom: 12,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#242424',
    gap: 12,
  },
  downloadsLaunchCard: {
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
  downloadsLaunchIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#262626',
    justifyContent: 'center',
    alignItems: 'center',
  },
  downloadsLaunchIconActive: {
    backgroundColor: '#65A30D',
  },
  downloadsTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  downloadsCountPill: {
    backgroundColor: '#242424',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  downloadsCountPillActive: {
    backgroundColor: 'rgba(101, 163, 13, 0.22)',
  },
  downloadsCountText: {
    color: '#D4D4D4',
    fontSize: 10.5,
    fontWeight: '700',
  },
  downloadsCountTextActive: {
    color: '#FFFFFF',
  },
  menuIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#65A30D',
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
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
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
