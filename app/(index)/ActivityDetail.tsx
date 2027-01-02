import { ContentItem, getImageUrl } from '@/api/getProviders';
import { useLibrary } from '@/hooks/useLibrary';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Bookmark,
  ChevronRight,
  Clock,
  Download,
  Film,
  Heart,
  Sparkles,
} from 'lucide-react-native';
import React, { useMemo } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

function formatDurationSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const mins = Math.round(safe / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export default function ActivityDetail() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { metric } = useLocalSearchParams<{ metric?: string }>();
  const {
    myList,
    likedItems,
    continueWatching,
    downloads,
    viewedItems,
    sessionCount,
  } = useLibrary();

  const isWatchTime = metric === 'watch-time';

  const totalWatchSec = useMemo(
    () =>
      continueWatching.reduce(
        (acc, entry) => acc + Math.max(0, entry.positionSec ?? 0),
        0
      ),
    [continueWatching]
  );

  const totalPlays = useMemo(
    () =>
      viewedItems.reduce(
        (acc, entry) => acc + Math.max(1, entry.viewCount || 1),
        0
      ),
    [viewedItems]
  );

  const avgWatchMin = useMemo(() => {
    if (continueWatching.length === 0) return '0m';
    return formatDurationSeconds(totalWatchSec / continueWatching.length);
  }, [continueWatching.length, totalWatchSec]);

  const sortedProgress = useMemo(
    () =>
      [...continueWatching].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)),
    [continueWatching]
  );

  const openDetail = (item: ContentItem) => {
    router.push({
      pathname: '/ContentDetail',
      params: { content: JSON.stringify(item) },
    });
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + 6 }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backBtn}
          hitSlop={8}
        >
          <ArrowLeft size={24} color="#F7F8F3" />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {isWatchTime ? 'Watch Time' : 'Sessions'}
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 28 },
        ]}
      >
        {/* Hero Summary Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroIconWrap}>
            {isWatchTime ? (
              <Clock size={22} color="#84CC16" />
            ) : (
              <Sparkles size={22} color="#84CC16" />
            )}
          </View>
          <Text style={styles.heroValue}>
            {isWatchTime ? formatDurationSeconds(totalWatchSec) : sessionCount}
          </Text>
          <Text style={styles.heroLabel}>
            {isWatchTime
              ? 'Total Tracked Watch Time'
              : sessionCount === 1
                ? 'App Session on This Device'
                : 'App Sessions on This Device'}
          </Text>
        </View>

        {isWatchTime ? (
          <>
            <View style={styles.miniGrid}>
              <View style={styles.miniTile}>
                <Text style={styles.miniValue}>{continueWatching.length}</Text>
                <Text style={styles.miniLabel}>In Progress</Text>
              </View>
              <View style={styles.miniTile}>
                <Text style={styles.miniValue}>{avgWatchMin}</Text>
                <Text style={styles.miniLabel}>Avg / Title</Text>
              </View>
              <View style={styles.miniTile}>
                <Text style={styles.miniValue}>{totalPlays}</Text>
                <Text style={styles.miniLabel}>Total Plays</Text>
              </View>
            </View>

            <Text style={styles.sectionHeading}>Title Breakdown</Text>
            {sortedProgress.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>
                  Start watching any movie or series to track per-title watch
                  time here.
                </Text>
              </View>
            ) : (
              <View style={styles.listStack}>
                {sortedProgress.map((entry) => {
                  const title =
                    entry.item.media_type === 'movie'
                      ? entry.item.title
                      : entry.item.name || entry.item.title;
                  const posterUri = getImageUrl(entry.item.poster_path, 'w185');
                  const watched = formatDurationSeconds(entry.positionSec ?? 0);
                  const pct =
                    entry.durationSec && entry.durationSec > 0
                      ? Math.min(
                          100,
                          Math.round(
                            ((entry.positionSec ?? 0) / entry.durationSec) * 100
                          )
                        )
                      : null;

                  return (
                    <Pressable
                      key={`wt-${entry.item.media_type}-${entry.item.id}`}
                      onPress={() => openDetail(entry.item)}
                      style={({ pressed }) => [
                        styles.rowCard,
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      {posterUri ? (
                        <Image
                          source={{ uri: posterUri }}
                          style={styles.rowPoster}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                        />
                      ) : (
                        <View style={[styles.rowPoster, styles.rowPosterEmpty]} />
                      )}
                      <View style={styles.rowInfo}>
                        <Text style={styles.rowTitle} numberOfLines={1}>
                          {title}
                        </Text>
                        <Text style={styles.rowMeta}>
                          {watched} watched
                          {pct !== null ? ` • ${pct}%` : ''}
                          {entry.item.media_type === 'tv' &&
                          entry.season &&
                          entry.episode
                            ? ` • S${entry.season}E${entry.episode}`
                            : ''}
                        </Text>
                        {pct !== null && (
                          <View style={styles.progressTrack}>
                            <View
                              style={[
                                styles.progressFill,
                                { width: `${pct}%` },
                              ]}
                            />
                          </View>
                        )}
                      </View>
                      <ChevronRight size={17} color="#7A8273" />
                    </Pressable>
                  );
                })}
              </View>
            )}
          </>
        ) : (
          <>
            <Text style={styles.sectionHeading}>Device Activity Summary</Text>
            <View style={styles.listStack}>
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/ViewAll',
                    params: { section: 'watch-history', title: 'Watch History' },
                  })
                }
                style={({ pressed }) => [
                  styles.metricRow,
                  pressed && { opacity: 0.82 },
                ]}
              >
                <View style={styles.metricLeft}>
                  <Film size={16} color="#84CC16" />
                  <Text style={styles.metricLabel}>Watched Titles</Text>
                </View>
                <View style={styles.metricRight}>
                  <Text style={styles.metricValue}>{viewedItems.length}</Text>
                  <ChevronRight size={16} color="#7A8273" />
                </View>
              </Pressable>

              <View style={styles.metricRow}>
                <View style={styles.metricLeft}>
                  <Clock size={16} color="#84CC16" />
                  <Text style={styles.metricLabel}>Total Plays</Text>
                </View>
                <Text style={styles.metricValue}>{totalPlays}</Text>
              </View>

              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/ViewAll',
                    params: { section: 'my-list', title: 'My List' },
                  })
                }
                style={({ pressed }) => [
                  styles.metricRow,
                  pressed && { opacity: 0.82 },
                ]}
              >
                <View style={styles.metricLeft}>
                  <Bookmark size={16} color="#84CC16" />
                  <Text style={styles.metricLabel}>Saved to My List</Text>
                </View>
                <View style={styles.metricRight}>
                  <Text style={styles.metricValue}>{myList.length}</Text>
                  <ChevronRight size={16} color="#7A8273" />
                </View>
              </Pressable>

              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/ViewAll',
                    params: {
                      section: 'liked-list',
                      title: "Titles You've Liked",
                    },
                  })
                }
                style={({ pressed }) => [
                  styles.metricRow,
                  pressed && { opacity: 0.82 },
                ]}
              >
                <View style={styles.metricLeft}>
                  <Heart size={16} color="#84CC16" />
                  <Text style={styles.metricLabel}>Liked Titles</Text>
                </View>
                <View style={styles.metricRight}>
                  <Text style={styles.metricValue}>{likedItems.length}</Text>
                  <ChevronRight size={16} color="#7A8273" />
                </View>
              </Pressable>

              <Pressable
                onPress={() => router.push('/Downloads')}
                style={({ pressed }) => [
                  styles.metricRow,
                  pressed && { opacity: 0.82 },
                ]}
              >
                <View style={styles.metricLeft}>
                  <Download size={16} color="#84CC16" />
                  <Text style={styles.metricLabel}>Saved Downloads</Text>
                </View>
                <View style={styles.metricRight}>
                  <Text style={styles.metricValue}>{downloads.length}</Text>
                  <ChevronRight size={16} color="#7A8273" />
                </View>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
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
  },
  backBtn: {
    padding: 4,
  },
  headerTitle: {
    flex: 1,
    marginLeft: 12,
    fontSize: 19,
    fontWeight: '700',
    color: '#F7F8F3',
  },
  headerSpacer: {
    width: 32,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 6,
  },
  heroCard: {
    alignItems: 'center',
    backgroundColor: '#0E100A',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(132, 204, 22, 0.22)',
    paddingVertical: 22,
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  heroIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(101, 163, 13, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  heroValue: {
    color: '#F7F8F3',
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  heroLabel: {
    color: '#9CA396',
    fontSize: 13,
    marginTop: 4,
  },
  miniGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 18,
  },
  miniTile: {
    flex: 1,
    backgroundColor: '#0E100A',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.06)',
    paddingVertical: 12,
    alignItems: 'center',
  },
  miniValue: {
    color: '#F7F8F3',
    fontSize: 17,
    fontWeight: '800',
  },
  miniLabel: {
    color: '#9CA396',
    fontSize: 11.5,
    marginTop: 2,
  },
  sectionHeading: {
    color: '#F7F8F3',
    fontSize: 15.5,
    fontWeight: '700',
    marginBottom: 10,
  },
  listStack: {
    gap: 10,
  },
  emptyCard: {
    backgroundColor: '#0E100A',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.06)',
  },
  emptyText: {
    color: '#9CA396',
    fontSize: 13.5,
    lineHeight: 19,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#0E100A',
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.06)',
  },
  rowPoster: {
    width: 48,
    height: 68,
    borderRadius: 8,
    backgroundColor: '#171A12',
  },
  rowPosterEmpty: {
    backgroundColor: '#1B1F15',
  },
  rowInfo: {
    flex: 1,
  },
  rowTitle: {
    color: '#F7F8F3',
    fontSize: 14.5,
    fontWeight: '700',
    marginBottom: 4,
  },
  rowMeta: {
    color: '#9CA396',
    fontSize: 12.5,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: '#1E2318',
    marginTop: 8,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#84CC16',
    borderRadius: 2,
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0E100A',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.06)',
  },
  metricLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  metricLabel: {
    color: '#F7F8F3',
    fontSize: 14.5,
    fontWeight: '600',
  },
  metricRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metricValue: {
    color: '#84CC16',
    fontSize: 15,
    fontWeight: '700',
  },
});
