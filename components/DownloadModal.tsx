import {
  ContentItem,
  EpisodeInfo,
  SeasonInfo,
  TVSeriesDetails,
  getImageUrl,
} from '@/api/getProviders';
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

interface DownloadModalProps {
  visible: boolean;
  onClose: () => void;
  contentId: number;
  title: string;
  posterPath?: string;
  isSeries: boolean;
  seriesDetails?: TVSeriesDetails | null;
  item?: ContentItem;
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
}: DownloadModalProps) {
  const insets = useSafeAreaInsets();
  const { isDownloaded, addDownload, removeDownload } = useLibrary();
  const [selectedQuality, setSelectedQuality] = useState<QualityOption>('720p');
  const [expandedSeasons, setExpandedSeasons] = useState<Record<number, boolean>>({});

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

  const handleDownloadMovie = () => {
    if (isDownloaded(contentId, 'movie')) {
      removeDownload(buildDownloadId(contentId, 'movie'));
      return;
    }
    addDownload({
      item: resolvedItem,
      quality: selectedQuality,
      sizeLabel: activeSizeLabel,
    });
  };

  const handleDownloadEpisode = (
    seasonNum: number,
    episodeNum: number,
    episodeName?: string
  ) => {
    if (isDownloaded(contentId, 'tv', seasonNum, episodeNum)) {
      removeDownload(buildDownloadId(contentId, 'tv', seasonNum, episodeNum));
      return;
    }
    addDownload({
      item: resolvedItem,
      quality: selectedQuality,
      season: seasonNum,
      episode: episodeNum,
      episodeName,
      sizeLabel: activeSizeLabel,
    });
  };

  const posterUri = getImageUrl(posterPath, 'w200');
  const movieQueued = !isSeries && isDownloaded(contentId, 'movie');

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
            <HardDrive size={20} color="#E50914" />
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
              <Text style={styles.typeText}>{isSeries ? 'TV Series' : 'Movie'}</Text>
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
              style={[styles.downloadButton, movieQueued && styles.queuedButton]}
              onPress={handleDownloadMovie}
            >
              {movieQueued ? (
                <Check size={20} color="#FFFFFF" />
              ) : (
                <Download size={20} color="#FFFFFF" />
              )}
              <Text style={styles.downloadButtonText}>
                {movieQueued ? `Downloaded (${selectedQuality})` : `Download (${selectedQuality})`}
              </Text>
            </Pressable>
          )}

          {isSeries && seriesDetails && (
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
  onDownloadEpisode,
}: {
  season: SeasonInfo;
  contentId: number;
  expanded: boolean;
  onToggle: () => void;
  isEpisodeDownloaded: (seasonNum: number, episodeNum: number) => boolean;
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
            <ActivityIndicator size="small" color="#E50914" style={styles.loader} />
          ) : (
            <>
              <FlatList
                data={visibleEpisodes}
                renderItem={({ item }) => (
                  <EpisodeDownloadItem
                    episode={item}
                    queued={isEpisodeDownloaded(season.season_number, item.episode_number)}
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
  onDownload,
}: {
  episode: EpisodeInfo;
  queued: boolean;
  onDownload: () => void;
}) {
  const thumbUri = getImageUrl(episode.still_path, 'w200');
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
          {episode.overview}
        </Text>
      </View>
      <Pressable
        style={[styles.episodeDownloadBtn, queued && { backgroundColor: '#E50914' }]}
        onPress={onDownload}
      >
        {queued ? (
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
    borderColor: '#E50914',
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
    borderColor: '#E50914',
  },
  qualityRadioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: 'transparent',
  },
  qualityRadioInnerActive: {
    backgroundColor: '#E50914',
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
    backgroundColor: '#E50914',
    paddingVertical: 13,
    borderRadius: 4,
    gap: 8,
    marginBottom: 22,
  },
  queuedButton: {
    backgroundColor: '#262626',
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
