import {
  ContentItem,
  EpisodeInfo,
  SeasonInfo,
  TVSeriesDetails,
  getImageUrl,
} from '@/api/getProviders';
import {
  ActiveDownloadJob,
  useDownloadManager,
} from '@/hooks/useDownloadManager';
import { VIDEO_SOURCES } from '@/constants/videoSources';
import { buildDownloadId, useLibrary } from '@/hooks/useLibrary';
import { useSeasonEpisodes } from '@/hooks/useProviders';
import { Image } from 'expo-image';
import { Check, ChevronDown, ChevronUp, Download, HardDrive, X } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface FocusedEpisodeTarget {
  season: number;
  episode: number;
  episodeName?: string;
  stillPath?: string;
}

interface DownloadModalProps {
  visible: boolean;
  onClose: () => void;
  contentId: number;
  title: string;
  posterPath?: string;
  isSeries: boolean;
  seriesDetails?: TVSeriesDetails | null;
  item?: ContentItem;
  focusedEpisode?: FocusedEpisodeTarget | null;
}

type QualityOption = '480p' | '720p' | '1080p';

const QUALITY_OPTIONS: { label: QualityOption; size: string }[] = [
  { label: '480p', size: '~400 MB' },
  { label: '720p', size: '~800 MB' },
  { label: '1080p', size: '~1.5 GB' },
];

export default function DownloadModal({
  visible,
  onClose,
  contentId,
  title,
  posterPath,
  isSeries,
  seriesDetails,
  item,
  focusedEpisode = null,
}: DownloadModalProps) {
  const insets = useSafeAreaInsets();
  const { isDownloaded, removeDownload } = useLibrary();
  const { startSmartDownload, openJobModal, getJobForItem } = useDownloadManager();
  const [selectedQuality, setSelectedQuality] = useState<QualityOption>('720p');
  const [expandedSeasons, setExpandedSeasons] = useState<Record<number, boolean>>({});
  const [browseAllSeasons, setBrowseAllSeasons] = useState(false);

  const focusedKey = focusedEpisode
    ? `${contentId}-${focusedEpisode.season}-${focusedEpisode.episode}`
    : `${contentId}-all`;
  const [prevFocusedKey, setPrevFocusedKey] = useState(focusedKey);
  if (prevFocusedKey !== focusedKey) {
    setPrevFocusedKey(focusedKey);
    setBrowseAllSeasons(false);
  }

  const toggleSeason = useCallback((seasonNumber: number) => {
    setExpandedSeasons((prev) => ({
      ...prev,
      [seasonNumber]: !prev[seasonNumber],
    }));
  }, []);

  const mediaType: 'movie' | 'tv' = isSeries ? 'tv' : 'movie';
  const resolvedItem: ContentItem = item ?? {
    id: contentId,
    title,
    name: isSeries ? title : undefined,
    overview: seriesDetails?.overview ?? '',
    poster_path: posterPath ?? seriesDetails?.poster_path ?? '',
    backdrop_path: seriesDetails?.backdrop_path,
    vote_average: seriesDetails?.vote_average ?? 0,
    vote_count: 0,
    genre_ids: [],
    media_type: mediaType,
  };
  const activeSizeLabel =
    QUALITY_OPTIONS.find((opt) => opt.label === selectedQuality)?.size ?? '~800 MB';

  const activeMovieJob = !isSeries
    ? getJobForItem(contentId, 'movie')
    : undefined;
  const movieRunning =
    activeMovieJob &&
    (activeMovieJob.phase === 'probing' ||
      activeMovieJob.phase === 'downloading' ||
      activeMovieJob.phase === 'saving_storage');

  const handleDownloadMovie = () => {
    if (activeMovieJob) {
      openJobModal(activeMovieJob.jobId);
      return;
    }
    if (isDownloaded(contentId, 'movie')) {
      removeDownload(buildDownloadId(contentId, 'movie'));
      return;
    }
    void startSmartDownload({
      contentId,
      mediaType: 'movie',
      title,
      quality: selectedQuality,
      sizeLabel: activeSizeLabel,
      item: resolvedItem,
    });
  };

  const handleDownloadEpisode = (
    seasonNum: number,
    episodeNum: number,
    episodeName?: string
  ) => {
    const existingEpJob = getJobForItem(contentId, 'tv', seasonNum, episodeNum);
    if (existingEpJob) {
      openJobModal(existingEpJob.jobId);
      return;
    }
    if (isDownloaded(contentId, 'tv', seasonNum, episodeNum)) {
      removeDownload(buildDownloadId(contentId, 'tv', seasonNum, episodeNum));
      return;
    }
    void startSmartDownload({
      contentId,
      mediaType: 'tv',
      title,
      season: seasonNum,
      episode: episodeNum,
      episodeName,
      quality: selectedQuality,
      sizeLabel: activeSizeLabel,
      item: resolvedItem,
    });
  };

  const posterUri = getImageUrl(posterPath, 'w200');
  const movieQueued = !isSeries && isDownloaded(contentId, 'movie');

  const isDirectEpisodeMode = Boolean(isSeries && focusedEpisode && !browseAllSeasons);
  const directEpJob =
    isDirectEpisodeMode && focusedEpisode
      ? getJobForItem(contentId, 'tv', focusedEpisode.season, focusedEpisode.episode)
      : undefined;
  const directEpRunning = Boolean(
    directEpJob &&
      (directEpJob.phase === 'probing' ||
        directEpJob.phase === 'downloading' ||
        directEpJob.phase === 'saving_storage')
  );
  const directEpQueued = Boolean(
    isDirectEpisodeMode &&
      focusedEpisode &&
      isDownloaded(contentId, 'tv', focusedEpisode.season, focusedEpisode.episode)
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.container,
          { paddingTop: insets.top, paddingBottom: insets.bottom },
        ]}
      >
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <HardDrive size={20} color="#84CC16" />
            <Text style={styles.headerTitle}>Download</Text>
          </View>
          <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
            <X size={24} color="#FFFFFF" />
          </Pressable>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          <View style={styles.contentHeader}>
            {posterUri && (
              <Image
                source={{ uri: posterUri }}
                style={styles.poster}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            )}
            <View style={styles.contentInfo}>
              <Text style={styles.title} numberOfLines={2}>
                {title}
              </Text>
              <Text style={styles.typeText} numberOfLines={2}>
                {isDirectEpisodeMode && focusedEpisode
                  ? `Season ${focusedEpisode.season} • Episode ${focusedEpisode.episode}${
                      focusedEpisode.episodeName ? ` — ${focusedEpisode.episodeName}` : ''
                    }`
                  : isSeries
                    ? 'TV Series'
                    : 'Movie'}
              </Text>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Video Quality</Text>
            <View style={styles.qualityList}>
              {QUALITY_OPTIONS.map((option) => {
                const active = selectedQuality === option.label;
                return (
                  <Pressable
                    key={option.label}
                    style={[styles.qualityItem, active && styles.qualityItemActive]}
                    onPress={() => setSelectedQuality(option.label)}
                  >
                    <View style={[styles.qualityRadio, active && styles.qualityRadioActive]}>
                      <View
                        style={[
                          styles.qualityRadioInner,
                          active && styles.qualityRadioInnerActive,
                        ]}
                      />
                    </View>
                    <View>
                      <Text style={[styles.qualityLabel, active && styles.qualityLabelActive]}>
                        {option.label}
                      </Text>
                      <Text style={styles.qualitySize}>{option.size}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {!isSeries && (
            <Pressable
              style={[
                styles.downloadButton,
                movieQueued && styles.queuedButton,
                movieRunning && styles.runningButton,
              ]}
              onPress={handleDownloadMovie}
            >
              {movieRunning ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : movieQueued ? (
                <Check size={20} color="#FFFFFF" />
              ) : (
                <Download size={20} color="#FFFFFF" />
              )}
              <Text style={styles.downloadButtonText}>
                {movieRunning
                  ? activeMovieJob.phase === 'probing'
                    ? `Testing Servers (${activeMovieJob.probeIndex + 1}/${
                        activeMovieJob.rows.length || VIDEO_SOURCES.length
                      })...`
                    : `${activeMovieJob.progress?.percent ?? 0}% Downloading — View`
                  : movieQueued
                    ? `Downloaded (${selectedQuality})`
                    : `Download (${selectedQuality})`}
              </Text>
            </Pressable>
          )}

          {isDirectEpisodeMode && focusedEpisode && (
            <View style={styles.section}>
              <Pressable
                style={[
                  styles.downloadButton,
                  directEpQueued && styles.queuedButton,
                  directEpRunning && styles.runningButton,
                  { marginBottom: 10 },
                ]}
                onPress={() =>
                  handleDownloadEpisode(
                    focusedEpisode.season,
                    focusedEpisode.episode,
                    focusedEpisode.episodeName
                  )
                }
              >
                {directEpRunning ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : directEpQueued ? (
                  <Check size={20} color="#FFFFFF" />
                ) : (
                  <Download size={20} color="#FFFFFF" />
                )}
                <Text style={styles.downloadButtonText}>
                  {directEpRunning && directEpJob
                    ? directEpJob.phase === 'probing'
                      ? `Testing Servers (${directEpJob.probeIndex + 1}/${
                          directEpJob.rows.length || VIDEO_SOURCES.length
                        })...`
                      : `${directEpJob.progress?.percent ?? 0}% Downloading — View`
                    : directEpQueued
                      ? `Downloaded S${focusedEpisode.season} E${focusedEpisode.episode}`
                      : `Download S${focusedEpisode.season} E${focusedEpisode.episode} (${selectedQuality})`}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setExpandedSeasons((prev) => ({
                    ...prev,
                    [focusedEpisode.season]: true,
                  }));
                  setBrowseAllSeasons(true);
                }}
                style={styles.browseAllBtn}
              >
                <Text style={styles.browseAllText}>
                  Or browse all seasons & episodes
                </Text>
              </Pressable>
            </View>
          )}

          {isSeries && seriesDetails && !isDirectEpisodeMode && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                Seasons & Episodes{' '}
                <Text style={styles.seasonCount}>
                  ({seriesDetails.number_of_seasons} Season
                  {seriesDetails.number_of_seasons !== 1 ? 's' : ''})
                </Text>
              </Text>

              {seriesDetails.seasons.map((season) => (
                <SeasonDownloadList
                  key={season.id}
                  season={season}
                  contentId={contentId}
                  expanded={!!expandedSeasons[season.season_number]}
                  onToggle={() => toggleSeason(season.season_number)}
                  isEpisodeDownloaded={(seasonNum, episodeNum) =>
                    isDownloaded(contentId, 'tv', seasonNum, episodeNum)
                  }
                  getEpisodeJob={(seasonNum, episodeNum) =>
                    getJobForItem(contentId, 'tv', seasonNum, episodeNum)
                  }
                  onDownloadEpisode={handleDownloadEpisode}
                />
              ))}
            </View>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

function SeasonDownloadList({
  season,
  contentId,
  expanded,
  onToggle,
  isEpisodeDownloaded,
  getEpisodeJob,
  onDownloadEpisode,
}: {
  season: SeasonInfo;
  contentId: number;
  expanded: boolean;
  onToggle: () => void;
  isEpisodeDownloaded: (seasonNum: number, episodeNum: number) => boolean;
  getEpisodeJob: (seasonNum: number, episodeNum: number) => ActiveDownloadJob | undefined;
  onDownloadEpisode: (seasonNum: number, episodeNum: number, episodeName?: string) => void;
}) {
  const [visibleCount, setVisibleCount] = useState(25);
  const { data: episodes = [], isLoading } = useSeasonEpisodes(
    expanded ? contentId : 0,
    season.season_number
  );
  const isLargeSeason = episodes.length > 50;
  const visibleEpisodes = isLargeSeason ? episodes.slice(0, visibleCount) : episodes;
  const seasonPosterUri = getImageUrl(season.poster_path, 'w200');

  return (
    <View style={styles.seasonItem}>
      <Pressable style={styles.seasonHeader} onPress={onToggle}>
        {seasonPosterUri ? (
          <Image
            source={{ uri: seasonPosterUri }}
            style={styles.seasonPoster}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={styles.seasonPoster} />
        )}
        <View style={styles.seasonInfo}>
          <Text style={styles.seasonName}>{season.name}</Text>
          <Text style={styles.episodeCount}>{season.episode_count} Episodes</Text>
          {season.air_date && (
            <Text style={styles.seasonAirDate}>
              Aired: {new Date(season.air_date).getFullYear()}
            </Text>
          )}
        </View>
        {expanded ? (
          <ChevronUp size={20} color="#A3A3A3" />
        ) : (
          <ChevronDown size={20} color="#A3A3A3" />
        )}
      </Pressable>

      {expanded && (
        <View style={styles.episodesContainer}>
          {isLoading ? (
            <ActivityIndicator size="small" color="#84CC16" style={styles.loader} />
          ) : (
            <>
              <FlatList
                data={visibleEpisodes}
                renderItem={({ item }) => (
                  <EpisodeDownloadItem
                    episode={item}
                    queued={isEpisodeDownloaded(season.season_number, item.episode_number)}
                    activeJob={getEpisodeJob(season.season_number, item.episode_number)}
                    onDownload={() =>
                      onDownloadEpisode(season.season_number, item.episode_number, item.name)
                    }
                  />
                )}
                keyExtractor={(item) => `dl-ep-${item.id}`}
                scrollEnabled={false}
              />
              {isLargeSeason && visibleCount < episodes.length && (
                <Pressable
                  onPress={() => setVisibleCount((c) => c + 25)}
                  style={styles.showMoreBtn}
                >
                  <Text style={styles.showMoreText}>
                    Show More ({visibleEpisodes.length} of {episodes.length})
                  </Text>
                </Pressable>
              )}
            </>
          )}
        </View>
      )}
    </View>
  );
}

function EpisodeDownloadItem({
  episode,
  queued,
  activeJob,
  onDownload,
}: {
  episode: EpisodeInfo;
  queued: boolean;
  activeJob?: ActiveDownloadJob;
  onDownload: () => void;
}) {
  const thumbUri = getImageUrl(episode.still_path, 'w200');
  const isRunning =
    activeJob &&
    (activeJob.phase === 'probing' ||
      activeJob.phase === 'downloading' ||
      activeJob.phase === 'saving_storage');
  return (
    <View style={styles.episodeItem}>
      {thumbUri ? (
        <Image
          source={{ uri: thumbUri }}
          style={styles.episodeThumb}
          contentFit="cover"
          cachePolicy="memory-disk"
        />
      ) : (
        <View style={styles.episodeThumb} />
      )}
      <View style={styles.episodeInfo}>
        <Text style={styles.episodeNumber}>E{episode.episode_number}</Text>
        <Text style={styles.episodeName} numberOfLines={1}>
          {episode.name}
        </Text>
        <Text style={styles.episodeOverview} numberOfLines={1}>
          {isRunning
            ? activeJob.phase === 'probing'
              ? `Testing server ${activeJob.probeIndex + 1}/${
                  activeJob.rows.length || VIDEO_SOURCES.length
                }...`
              : `Downloading ${activeJob.progress?.percent ?? 0}%`
            : episode.overview}
        </Text>
      </View>
      <Pressable
        style={[
          styles.episodeDownloadBtn,
          queued && { backgroundColor: '#65A30D' },
          isRunning && { backgroundColor: 'rgba(101, 163, 13, 0.18)', borderWidth: 1, borderColor: '#65A30D' },
        ]}
        onPress={onDownload}
      >
        {isRunning ? (
          <Text style={styles.epProgressPct}>{activeJob.progress?.percent ?? '…'}%</Text>
        ) : queued ? (
          <Check size={16} color="#FFFFFF" />
        ) : (
          <Download size={16} color="#FFFFFF" />
        )}
      </Pressable>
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
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#242424',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  closeBtn: {
    padding: 4,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 40,
  },
  contentHeader: {
    flexDirection: 'row',
    gap: 14,
    marginBottom: 22,
  },
  poster: {
    width: 74,
    height: 110,
    borderRadius: 5,
    backgroundColor: '#1C1C1C',
  },
  contentInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  typeText: {
    fontSize: 13.5,
    color: '#A3A3A3',
  },
  section: {
    marginBottom: 22,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 12,
  },
  seasonCount: {
    fontSize: 14,
    fontWeight: '400',
    color: '#8C8C8C',
  },
  qualityList: {
    gap: 8,
  },
  qualityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#171717',
    padding: 13,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#242424',
  },
  qualityItemActive: {
    borderColor: '#65A30D',
  },
  qualityRadio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#737373',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qualityRadioActive: {
    borderColor: '#65A30D',
  },
  qualityRadioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: 'transparent',
  },
  qualityRadioInnerActive: {
    backgroundColor: '#65A30D',
  },
  qualityLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#D4D4D4',
  },
  qualityLabelActive: {
    color: '#FFFFFF',
  },
  qualitySize: {
    fontSize: 12,
    color: '#8C8C8C',
    marginTop: 2,
  },
  downloadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#65A30D',
    paddingVertical: 13,
    borderRadius: 4,
    gap: 8,
    marginBottom: 22,
  },
  queuedButton: {
    backgroundColor: '#262626',
  },
  runningButton: {
    backgroundColor: 'rgba(101, 163, 13, 0.18)',
    borderWidth: 1,
    borderColor: '#65A30D',
  },
  epProgressPct: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  browseAllBtn: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  browseAllText: {
    color: '#A3A3A3',
    fontSize: 12.5,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  downloadButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
  seasonItem: {
    marginBottom: 12,
  },
  seasonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#171717',
    borderRadius: 6,
    padding: 10,
    gap: 12,
  },
  seasonPoster: {
    width: 48,
    height: 72,
    borderRadius: 4,
    backgroundColor: '#262626',
  },
  seasonInfo: {
    flex: 1,
  },
  seasonName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  episodeCount: {
    fontSize: 13,
    color: '#A3A3A3',
    marginTop: 2,
  },
  seasonAirDate: {
    fontSize: 12,
    color: '#737373',
    marginTop: 3,
  },
  episodesContainer: {
    marginTop: 8,
  },
  loader: {
    paddingVertical: 16,
  },
  episodeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    backgroundColor: '#121212',
    borderRadius: 6,
    marginBottom: 8,
    gap: 10,
  },
  episodeThumb: {
    width: 82,
    height: 46,
    borderRadius: 4,
    backgroundColor: '#262626',
  },
  episodeInfo: {
    flex: 1,
  },
  episodeNumber: {
    fontSize: 11,
    color: '#A3A3A3',
    fontWeight: '600',
  },
  episodeName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
    marginTop: 1,
  },
  episodeOverview: {
    fontSize: 11,
    color: '#737373',
    marginTop: 2,
  },
  episodeDownloadBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#262626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  showMoreBtn: {
    backgroundColor: '#1A1A1A',
    borderRadius: 6,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 4,
  },
  showMoreText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
});
