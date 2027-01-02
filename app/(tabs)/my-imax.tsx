import { ContentItem } from '@/api/getProviders';
import { CuteAvatar } from '@/components/CuteAvatar';
import { DeveloperUnlockModal } from '@/components/DeveloperUnlockModal';
import EditProfileModal from '@/components/EditProfileModal';
import { HorizontalSection } from '@/components/HorizontalSection';
import OnboardingModal from '@/components/OnboardingModal';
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
  Clock,
  Download,
  Film,
  Heart,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Tv,
} from 'lucide-react-native';
import React, { ComponentRef, useCallback, useMemo, useRef, useState } from 'react';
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
    viewedItems,
    sessionCount,
    userName,
    userGender,
    userAvatarUrl,
    saveUserProfile,
    publicStorageRootUri,
    publicStorageLabel,
    recordWatch,
    removeContinueWatching,
  } = useLibrary();
  const { activeJobs, activeJobCount, totalDownloadSpeedBps } = useDownloadManager();
  const appUpdates = useAppUpdates();
  const [devModalVisible, setDevModalVisible] = useState(false);
  const [editNameVisible, setEditNameVisible] = useState(false);
  const [replayOnboardingVisible, setReplayOnboardingVisible] = useState(false);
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
    viewedItems.length > 0 ||
    activeJobs.length > 0;

  const recentHistoryItems = useMemo(
    () =>
      [...viewedItems]
        .sort((a, b) => b.lastViewedAt - a.lastViewedAt)
        .slice(0, 20)
        .map((v) => v.item),
    [viewedItems]
  );

  const watchTimeLabel = useMemo(() => {
    const totalSec = continueWatching.reduce(
      (acc, entry) => acc + Math.max(0, entry.positionSec ?? 0),
      0
    );
    const totalMin = Math.round(totalSec / 60);
    if (totalMin < 60) return `${totalMin}m`;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }, [continueWatching]);

  const totalPlays = useMemo(
    () => viewedItems.reduce((acc, entry) => acc + Math.max(1, entry.viewCount || 1), 0),
    [viewedItems]
  );

  const trimmedName = userName.trim();
  const displayName = trimmedName ? trimmedName.split(/\s+/)[0] : 'IMAX Member';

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
        <View style={styles.profileBlock}>
          <Pressable onPress={handleProfileSecretTap} style={styles.avatarWrap}>
            <View style={styles.avatarHalo}>
              <View style={styles.avatarRing}>
                <CuteAvatar size={84} avatarUrl={userAvatarUrl} showBorder={false} />
              </View>
            </View>
          </Pressable>
          <Pressable
            onPress={() => setEditNameVisible(true)}
            style={({ pressed }) => [styles.nameRow, pressed && { opacity: 0.72 }]}
          >
            <Text style={styles.profileName}>{displayName}</Text>
            <View style={styles.editNamePill}>
              <Pencil size={11} color="#84CC16" />
            </View>
          </Pressable>
          <Text style={styles.profileMeta}>
            {totalPlays} {totalPlays === 1 ? 'Play' : 'Plays'}  •  {watchTimeLabel} Watched  •  {sessionCount} {sessionCount === 1 ? 'Session' : 'Sessions'}
          </Text>
        </View>

        {/* User & App Statistics */}
        <View style={styles.statsCard}>
          <View style={styles.statsHeaderRow}>
            <Text style={styles.statsCardTitle}>Your Activity</Text>
            <Text style={styles.statsCardSub}>On this device</Text>
          </View>
          <View style={styles.statsGrid}>
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/ViewAll',
                  params: { section: 'watch-history', title: 'Watch History' },
                })
              }
              style={({ pressed }) => [styles.statTile, pressed && styles.tilePressed]}
            >
              <View style={styles.statIconWrap}>
                <Film size={14} color="#84CC16" />
              </View>
              <Text style={styles.statValue}>{viewedItems.length}</Text>
              <Text style={styles.statLabel}>Watched</Text>
            </Pressable>
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/ActivityDetail',
                  params: { metric: 'watch-time' },
                })
              }
              style={({ pressed }) => [styles.statTile, pressed && styles.tilePressed]}
            >
              <View style={styles.statIconWrap}>
                <Clock size={14} color="#84CC16" />
              </View>
              <Text style={styles.statValue}>{watchTimeLabel}</Text>
              <Text style={styles.statLabel}>Watch Time</Text>
            </Pressable>
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/ViewAll',
                  params: { section: 'my-list', title: 'My List' },
                })
              }
              style={({ pressed }) => [styles.statTile, pressed && styles.tilePressed]}
            >
              <View style={styles.statIconWrap}>
                <Bookmark size={14} color="#84CC16" />
              </View>
              <Text style={styles.statValue}>{myList.length}</Text>
              <Text style={styles.statLabel}>My List</Text>
            </Pressable>
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/ViewAll',
                  params: { section: 'liked-list', title: "Titles You've Liked" },
                })
              }
              style={({ pressed }) => [styles.statTile, pressed && styles.tilePressed]}
            >
              <View style={styles.statIconWrap}>
                <Heart size={14} color="#84CC16" />
              </View>
              <Text style={styles.statValue}>{likedItems.length}</Text>
              <Text style={styles.statLabel}>Liked</Text>
            </Pressable>
            <Pressable
              onPress={() => router.push('/Downloads')}
              style={({ pressed }) => [styles.statTile, pressed && styles.tilePressed]}
            >
              <View style={styles.statIconWrap}>
                <Download size={14} color="#84CC16" />
              </View>
              <Text style={styles.statValue}>{downloads.length}</Text>
              <Text style={styles.statLabel}>Downloads</Text>
            </Pressable>
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/ActivityDetail',
                  params: { metric: 'sessions' },
                })
              }
              style={({ pressed }) => [styles.statTile, pressed && styles.tilePressed]}
            >
              <View style={styles.statIconWrap}>
                <Sparkles size={14} color="#84CC16" />
              </View>
              <Text style={styles.statValue}>{sessionCount}</Text>
              <Text style={styles.statLabel}>Sessions</Text>
            </Pressable>
          </View>
        </View>

        {/* Apple-style Grouped Menu Card */}
        <View style={styles.menuGroup}>
          <Pressable
            onPress={() => router.push('/AllProviders')}
            style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
          >
            <View style={styles.menuIconSquareAccent}>
              <Tv size={17} color="#090A07" />
            </View>
            <View style={styles.menuTextCol}>
              <Text style={styles.menuTitle}>Streaming Providers</Text>
              <Text style={styles.menuSubtitle} numberOfLines={1}>
                Netflix, Prime, Apple TV & more
              </Text>
            </View>
            <ChevronRight size={17} color="#636A5D" />
          </Pressable>

          <View style={styles.menuDivider} />

          <Pressable
            onPress={() => router.push('/Downloads')}
            style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
          >
            <View
              style={[
                styles.menuIconSquare,
                activeJobCount > 0 && styles.menuIconSquareAccent,
              ]}
            >
              <Download
                size={17}
                color={activeJobCount > 0 ? '#090A07' : '#84CC16'}
              />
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
                      {activeJobCount > 0
                        ? `${activeJobCount} Active`
                        : `${downloads.length} Saved`}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={styles.menuSubtitle} numberOfLines={1}>
                {totalDownloadSpeedBps > 0
                  ? `Downloading • ${formatSpeed(totalDownloadSpeedBps)}`
                  : `Offline shows & ${storageDisplayLabel}`}
              </Text>
            </View>
            <ChevronRight size={17} color="#636A5D" />
          </Pressable>

          <View style={styles.menuDivider} />

          <Pressable
            onPress={() => void appUpdates.checkForUpdatesManual()}
            style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
          >
            <View
              style={[
                styles.menuIconSquare,
                appUpdates.isUpdateReady && styles.menuIconSquareAccent,
              ]}
            >
              {appUpdates.isBusy ? (
                <ActivityIndicator size="small" color="#84CC16" />
              ) : (
                <RefreshCw
                  size={16}
                  color={appUpdates.isUpdateReady ? '#090A07' : '#84CC16'}
                />
              )}
            </View>
            <View style={styles.menuTextCol}>
              <View style={styles.downloadsTitleRow}>
                <Text style={styles.menuTitle}>App Updates</Text>
                {appUpdates.isUpdateReady && (
                  <View
                    style={[styles.downloadsCountPill, styles.downloadsCountPillActive]}
                  >
                    <Text
                      style={[
                        styles.downloadsCountText,
                        styles.downloadsCountTextActive,
                      ]}
                    >
                      Ready
                    </Text>
                  </View>
                )}
              </View>
              <Text style={styles.menuSubtitle} numberOfLines={1}>
                {appUpdates.statusLabel}
              </Text>
            </View>
            <ChevronRight size={17} color="#636A5D" />
          </Pressable>
        </View>

        {/* Replay Splash & Onboarding (Expo Go only, excluded from standalone/OTA builds) */}
        {IS_EXPO_GO && (
          <View style={styles.menuGroup}>
            <Pressable
              onPress={() => DeviceEventEmitter.emit('imax:replaySplash')}
              style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
            >
              <View style={styles.menuIconSquare}>
                <Play size={15} color="#84CC16" />
              </View>
              <View style={styles.menuTextCol}>
                <Text style={styles.menuTitle}>Replay Splash Animation</Text>
                <Text style={styles.menuSubtitle} numberOfLines={1}>
                  Preview startup animation
                </Text>
              </View>
              <ChevronRight size={17} color="#636A5D" />
            </Pressable>

            <View style={styles.menuDivider} />

            <Pressable
              onPress={() => setReplayOnboardingVisible(true)}
              style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
            >
              <View style={styles.menuIconSquare}>
                <Sparkles size={15} color="#84CC16" />
              </View>
              <View style={styles.menuTextCol}>
                <Text style={styles.menuTitle}>Replay Onboarding</Text>
                <Text style={styles.menuSubtitle} numberOfLines={1}>
                  Preview onboarding slides & avatar picker
                </Text>
              </View>
              <ChevronRight size={17} color="#636A5D" />
            </Pressable>
          </View>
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

        {recentHistoryItems.length > 0 && (
          <HorizontalSection
            title="Watch History"
            data={recentHistoryItems}
            isLoading={false}
            isError={false}
            onViewAll={() =>
              router.push({
                pathname: '/ViewAll',
                params: { section: 'watch-history', title: 'Watch History' },
              })
            }
            onContentPress={handleContentPress}
          />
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
      {editNameVisible && (
        <EditProfileModal
          visible
          initialName={userName}
          initialGender={userGender}
          initialAvatarUrl={userAvatarUrl}
          onSave={(profile) => {
            saveUserProfile(profile);
            setEditNameVisible(false);
          }}
          onClose={() => setEditNameVisible(false)}
        />
      )}
      {replayOnboardingVisible && (
        <OnboardingModal
          visible
          initialStep={0}
          initialName={userName}
          initialGender={userGender}
          initialAvatarUrl={userAvatarUrl}
          onComplete={(profile) => {
            saveUserProfile(profile);
            setReplayOnboardingVisible(false);
          }}
          onClose={() => setReplayOnboardingVisible(false)}
        />
      )}
    </View>
  );
}

const CwSeparator = () => <View style={{ width: POSTER_GAP }} />;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#090A07',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: '#F7F8F3',
  },
  searchBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#13160E',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247, 248, 243, 0.09)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingBottom: 108,
  },
  profileBlock: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 16,
  },
  avatarWrap: {
    marginBottom: 10,
  },
  avatarHalo: {
    padding: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(101, 163, 13, 0.14)',
  },
  avatarRing: {
    padding: 2.5,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: '#84CC16',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  editNamePill: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(101, 163, 13, 0.16)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(132, 204, 22, 0.42)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileName: {
    color: '#F7F8F3',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  profileMeta: {
    color: '#8E9688',
    fontSize: 12.5,
    fontWeight: '500',
    marginTop: 4,
  },
  statsCard: {
    backgroundColor: '#11140C',
    marginHorizontal: 16,
    marginTop: 2,
    marginBottom: 14,
    padding: 14,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247, 248, 243, 0.08)',
  },
  statsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  statsCardTitle: {
    color: '#F7F8F3',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  statsCardSub: {
    color: '#8E9688',
    fontSize: 11.5,
    fontWeight: '500',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statTile: {
    width: '31.5%',
    flexGrow: 1,
    backgroundColor: '#171B10',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247, 248, 243, 0.06)',
    paddingVertical: 11,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 3,
  },
  tilePressed: {
    opacity: 0.72,
    transform: [{ scale: 0.97 }],
  },
  statIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: 'rgba(132, 204, 22, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  statValue: {
    color: '#F7F8F3',
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  statLabel: {
    color: '#8E9688',
    fontSize: 11,
    fontWeight: '600',
  },
  menuGroup: {
    backgroundColor: '#11140C',
    marginHorizontal: 16,
    marginBottom: 18,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247, 248, 243, 0.08)',
    overflow: 'hidden',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  menuRowPressed: {
    backgroundColor: 'rgba(247, 248, 243, 0.04)',
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(247, 248, 243, 0.07)',
    marginLeft: 62,
  },
  menuIconSquare: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(132, 204, 22, 0.14)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  menuIconSquareAccent: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#84CC16',
    justifyContent: 'center',
    alignItems: 'center',
  },
  downloadsTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  downloadsCountPill: {
    backgroundColor: 'rgba(247, 248, 243, 0.08)',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  downloadsCountPillActive: {
    backgroundColor: 'rgba(132, 204, 22, 0.22)',
  },
  downloadsCountText: {
    color: '#D4D9CE',
    fontSize: 10.5,
    fontWeight: '700',
  },
  downloadsCountTextActive: {
    color: '#84CC16',
  },
  menuTextCol: {
    flex: 1,
  },
  menuTitle: {
    color: '#F7F8F3',
    fontSize: 14.5,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  menuSubtitle: {
    color: '#8E9688',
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
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: '#F7F8F3',
  },
  cwList: {
    paddingHorizontal: 16,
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
    backgroundColor: '#13160E',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247, 248, 243, 0.08)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    color: '#F7F8F3',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 6,
  },
  emptySubtitle: {
    color: '#8E9688',
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 20,
  },
  browseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7F8F3',
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 24,
    gap: 8,
  },
  browseBtnText: {
    color: '#090A07',
    fontSize: 14,
    fontWeight: '700',
  },
});
