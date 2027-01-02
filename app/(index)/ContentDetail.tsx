import { prefetchImaxAnimeStreams } from '@/api/anilist';
import { prefetchImaxMediaStreams } from '@/api/vidlink';
import {
  CastMember,
  ContentItem,
  EpisodeInfo,
  SeasonInfo,
  VideoInfo,
  getImageUrl,
} from '@/api/getProviders';
import DownloadModal from '@/components/DownloadModal';
import { ImdbRatingBadge } from '@/components/ImdbRatingBadge';
import { NetflixOriginalTag } from '@/components/NetflixBrand';
import AnimeVideoPlayerModal from '@/components/AnimeVideoPlayerModal';
import VideoPlayerModal from '@/components/VideoPlayerModal';
import { GENRE_NAMES } from '@/constants/Genres';
import { useLibrary } from '@/hooks/useLibrary';
import { isAnimeContentItem } from '@/utils/contentFilter';
import { clearPrefetch } from '@/utils/streamPrefetch';
import {
  useAnimeMeta,
  useContentCredits,
  useContentVideos,
  useMovieDetails,
  useResolveTmdbForAnime,
  useSeasonEpisodes,
  useSimilarContent,
  useTVSeriesDetails,
} from '@/hooks/useProviders';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Play,
  Plus,
  Search,
  Share2,
  ThumbsUp,
  User,
  X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

const { width } = Dimensions.get('window');
const HERO_HEIGHT = Math.round(width * (9 / 16)) + 36;
const TRAILER_BOX_WIDTH = width - 28;
const TRAILER_BOX_HEIGHT = Math.round(TRAILER_BOX_WIDTH * (9 / 16));
const GRID_GAP = 8;
const GRID_PADDING = 14;
const SIMILAR_WIDTH = Math.floor((width - GRID_PADDING * 2 - GRID_GAP * 2) / 3);
const SIMILAR_HEIGHT = Math.round(SIMILAR_WIDTH * 1.5);
const EPISODES_PER_PAGE = 25;
const LARGE_SEASON_THRESHOLD = 50;

type DetailTab = 'episodes' | 'similar' | 'trailers';

function formatRuntime(minutes?: number): string | null {
  if (!minutes || minutes <= 0) return null;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

const CastCard = React.memo(function CastCard({
  member,
  onPress,
}: {
  member: CastMember;
  onPress: (member: CastMember) => void;
}) {
  const avatarUri = getImageUrl(member.profile_path, 'w342');
  return (
    <Pressable
      onPress={() => onPress(member)}
      style={({ pressed }) => [styles.castCard, pressed && { opacity: 0.78 }]}
    >
      <View style={styles.castAvatarBox}>
        {avatarUri ? (
          <Image
            source={{ uri: avatarUri }}
            style={styles.castAvatar}
            contentFit="cover"
            contentPosition="top"
            transition={120}
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={styles.castAvatarFallback}>
            <User size={28} color="#737373" />
          </View>
        )}
      </View>
      <Text style={styles.castRealName} numberOfLines={1}>
        {member.name}
      </Text>
      {!!member.character && (
        <Text style={styles.castCharacter} numberOfLines={2}>
          {member.character}
        </Text>
      )}
    </Pressable>
  );
});

const CastSection = React.memo(function CastSection({
  cast,
  onSelectCast,
}: {
  cast: CastMember[];
  onSelectCast: (member: CastMember) => void;
}) {
  if (cast.length === 0) return null;

  return (
    <View style={styles.castSection}>
      <Text style={styles.castSectionTitle}>Cast</Text>
      <FlatList
        horizontal
        data={cast}
        keyExtractor={(item) => `cast-${item.id}-${item.order}`}
        renderItem={({ item }) => <CastCard member={item} onPress={onSelectCast} />}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.castList}
        ItemSeparatorComponent={CastSeparator}
      />
    </View>
  );
});

const CastSeparator = () => <View style={{ width: 10 }} />;

const EpisodeRow = React.memo(function EpisodeRow({
  episode,
  onPlay,
  onDownload,
}: {
  episode: EpisodeInfo;
  onPlay: (episodeNumber: number) => void;
  onDownload: (episode: EpisodeInfo) => void;
}) {
  const thumbUri = getImageUrl(episode.still_path, 'w300');

  return (
    <View style={styles.episodeCard}>
      <View style={styles.episodeTopRow}>
        <Pressable
          onPress={() => onPlay(episode.episode_number)}
          style={({ pressed }) => [styles.episodeThumbWrap, pressed && { opacity: 0.8 }]}
        >
          {thumbUri ? (
            <Image
              source={{ uri: thumbUri }}
              style={styles.episodeThumb}
              contentFit="cover"
              transition={120}
              cachePolicy="memory-disk"
            />
          ) : (
            <View style={[styles.episodeThumb, styles.thumbFallback]} />
          )}
          <View style={styles.episodePlayCircle}>
            <Play size={16} color="#FFFFFF" fill="#FFFFFF" style={{ marginLeft: 1.5 }} />
          </View>
        </Pressable>

        <View style={styles.episodeMetaCol}>
          <Text style={styles.episodeTitle} numberOfLines={2}>
            {episode.episode_number}. {episode.name}
          </Text>
          <Text style={styles.episodeDuration}>
            {episode.runtime && episode.runtime > 0 ? `${episode.runtime}m` : 'Episode'}
          </Text>
        </View>

        <Pressable
          onPress={() => onDownload(episode)}
          hitSlop={10}
          style={styles.episodeDownloadBtn}
        >
          <Download size={20} color="#D4D4D4" />
        </Pressable>
      </View>

      {!!episode.overview && (
        <Text style={styles.episodeOverview} numberOfLines={3}>
          {episode.overview}
        </Text>
      )}
    </View>
  );
});

const EpisodesTab = React.memo(function EpisodesTab({
  seriesId,
  seasons,
  selectedSeason,
  onOpenSeasonPicker,
  onPlayEpisode,
  onOpenDownload,
}: {
  seriesId: number;
  seasons: SeasonInfo[];
  selectedSeason: number;
  onOpenSeasonPicker: () => void;
  onPlayEpisode: (seasonNumber: number, episodeNumber: number) => void;
  onOpenDownload: (target?: {
    season: number;
    episode: number;
    episodeName?: string;
    stillPath?: string;
  }) => void;
}) {
  const { data: episodes = [], isLoading, isError } = useSeasonEpisodes(seriesId, selectedSeason);
  const [pageBySeason, setPageBySeason] = useState<Record<number, number>>({});
  const currentSeasonObj = seasons.find((s) => s.season_number === selectedSeason);
  const hasMultipleSeasons = seasons.length > 1;

  const totalEpisodes = episodes.length;
  const isLargeSeason = totalEpisodes > LARGE_SEASON_THRESHOLD;
  const totalPages = isLargeSeason ? Math.ceil(totalEpisodes / EPISODES_PER_PAGE) : 1;
  const currentPage = isLargeSeason
    ? Math.min(pageBySeason[selectedSeason] ?? 0, totalPages - 1)
    : 0;

  const visibleEpisodes = useMemo(() => {
    if (!isLargeSeason) return episodes;
    const start = currentPage * EPISODES_PER_PAGE;
    return episodes.slice(start, start + EPISODES_PER_PAGE);
  }, [episodes, isLargeSeason, currentPage]);

  const rangeItems = useMemo(() => {
    if (!isLargeSeason) return [];
    return Array.from({ length: totalPages }, (_, idx) => ({
      index: idx,
      label: `${idx * EPISODES_PER_PAGE + 1}–${Math.min(
        (idx + 1) * EPISODES_PER_PAGE,
        totalEpisodes
      )}`,
    }));
  }, [isLargeSeason, totalPages, totalEpisodes]);

  const setSeasonPage = useCallback(
    (pageIdx: number) => {
      setPageBySeason((prev) => ({ ...prev, [selectedSeason]: pageIdx }));
    },
    [selectedSeason]
  );

  return (
    <View style={styles.tabBody}>
      {seasons.length > 0 && (
        <View style={styles.seasonBarWrap}>
          <View style={styles.seasonHeaderRow}>
            <Pressable
              onPress={hasMultipleSeasons ? onOpenSeasonPicker : undefined}
              disabled={!hasMultipleSeasons}
              style={({ pressed }) => [
                styles.seasonDropdown,
                hasMultipleSeasons && pressed && { opacity: 0.8 },
              ]}
            >
              <Text style={styles.seasonDropdownText}>
                {currentSeasonObj?.name || `Season ${selectedSeason}`}
              </Text>
              {hasMultipleSeasons && <ChevronDown size={16} color="#E5E5E5" />}
            </Pressable>

            <Text style={styles.seasonEpisodeTotal}>
              {totalEpisodes || currentSeasonObj?.episode_count || 0} Episodes
            </Text>
          </View>
        </View>
      )}

      {/* Separate episode-range strip only for mega-seasons (50+ / 1000+ episodes) */}
      {!isLoading && isLargeSeason && (
        <View style={styles.rangeStripWrap}>
          <FlatList
            horizontal
            data={rangeItems}
            keyExtractor={(item) => `ep-range-${selectedSeason}-${item.index}`}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.rangePillsRow}
            initialNumToRender={10}
            windowSize={5}
            renderItem={({ item }) => {
              const active = item.index === currentPage;
              return (
                <Pressable
                  onPress={() => setSeasonPage(item.index)}
                  style={[styles.rangePill, active && styles.rangePillActive]}
                >
                  <Text style={[styles.rangePillText, active && styles.rangePillTextActive]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            }}
          />
        </View>
      )}

      {isLoading ? (
        <View style={styles.loaderBox}>
          <ActivityIndicator size="small" color="#84CC16" />
        </View>
      ) : isError ? (
        <Text style={styles.mutedCenter}>Unable to load episodes.</Text>
      ) : totalEpisodes === 0 ? (
        <Text style={styles.mutedCenter}>No episodes available for this season.</Text>
      ) : (
        <>
          {visibleEpisodes.map((ep) => (
            <EpisodeRow
              key={ep.id}
              episode={ep}
              onPlay={(epNum) => onPlayEpisode(selectedSeason, epNum)}
              onDownload={(clickedEp) =>
                onOpenDownload({
                  season: selectedSeason,
                  episode: clickedEp.episode_number,
                  episodeName: clickedEp.name,
                  stillPath: clickedEp.still_path,
                })
              }
            />
          ))}

          {isLargeSeason && currentPage < totalPages - 1 && (
            <Pressable
              onPress={() => setSeasonPage(currentPage + 1)}
              style={({ pressed }) => [styles.nextRangeBtn, pressed && { opacity: 0.8 }]}
            >
              <Text style={styles.nextRangeText}>
                Next Episodes ({(currentPage + 1) * EPISODES_PER_PAGE + 1}–
                {Math.min((currentPage + 2) * EPISODES_PER_PAGE, totalEpisodes)})
              </Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
});

const MoreLikeThisTab = React.memo(function MoreLikeThisTab({
  contentId,
  mediaType,
  onSelectItem,
}: {
  contentId: number;
  mediaType: 'movie' | 'tv';
  onSelectItem: (item: ContentItem) => void;
}) {
  const { isInMyList, toggleMyList } = useLibrary();
  const { data: similar = [], isLoading } = useSimilarContent(contentId, mediaType);

  if (isLoading) {
    return (
      <View style={styles.loaderBox}>
        <ActivityIndicator size="small" color="#84CC16" />
      </View>
    );
  }

  if (similar.length === 0) {
    return <Text style={styles.mutedCenter}>No similar titles found.</Text>;
  }

  return (
    <View style={styles.similarGrid}>
      {similar.map((item) => {
        const posterUri = getImageUrl(item.poster_path, 'w342');
        const label = item.media_type === 'movie' ? item.title : item.name || item.title;
        const inList = isInMyList(item.id, item.media_type);
        return (
          <View key={`${item.media_type}-${item.id}`} style={styles.similarCard}>
            <Pressable
              onPress={() => onSelectItem(item)}
              style={({ pressed }) => [styles.fullBox, pressed && { opacity: 0.8 }]}
            >
              {posterUri ? (
                <Image
                  source={{ uri: posterUri }}
                  style={styles.similarPoster}
                  contentFit="cover"
                  transition={120}
                  cachePolicy="memory-disk"
                />
              ) : (
                <View style={[styles.similarPoster, styles.thumbFallback]}>
                  <Text style={styles.fallbackTitle} numberOfLines={3}>
                    {label}
                  </Text>
                </View>
              )}
            </Pressable>

            <Pressable
              onPress={() => toggleMyList(item)}
              hitSlop={8}
              style={[styles.myListBadgeBtn, inList && styles.myListBadgeBtnActive]}
            >
              {inList ? (
                <Check size={13} color="#FFFFFF" strokeWidth={2.8} />
              ) : (
                <Plus size={14} color="#FFFFFF" strokeWidth={2.5} />
              )}
            </Pressable>
          </View>
        );
      })}
    </View>
  );
});

const buildYoutubeHtml = (videoKey: string) => `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <style>
    body, html { margin: 0; padding: 0; width: 100%; height: 100%; background-color: #000; overflow: hidden; }
    iframe { width: 100%; height: 100%; border: none; }
  </style>
</head>
<body>
  <iframe
    src="https://www.youtube-nocookie.com/embed/${videoKey}?autoplay=1&rel=0&controls=1&modestbranding=1&playsinline=1"
    allow="autoplay; encrypted-media; gyroscope; picture-in-picture"
    allowfullscreen
    referrerpolicy="strict-origin-when-cross-origin">
  </iframe>
</body>
</html>
`;

const TrailersTab = React.memo(function TrailersTab({
  videos,
  isLoading,
}: {
  videos: VideoInfo[];
  isLoading: boolean;
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null);

  if (isLoading) {
    return (
      <View style={styles.loaderBox}>
        <ActivityIndicator size="small" color="#84CC16" />
      </View>
    );
  }

  if (videos.length === 0) {
    return <Text style={styles.mutedCenter}>No trailers available.</Text>;
  }

  return (
    <View style={styles.trailersList}>
      {videos.map((video) => {
        const isActive = activeKey === video.key;
        const year = video.published_at ? video.published_at.split('-')[0] : '';
        return (
          <View key={video.id} style={styles.trailerCard}>
            <View style={[styles.trailerMediaBox, isActive && styles.trailerMediaBoxActive]}>
              {isActive ? (
                <WebView<object>
                  key={video.key}
                  style={styles.trailerWebView}
                  source={{
                    html: buildYoutubeHtml(video.key),
                    baseUrl: 'https://app.local',
                    headers: { Referer: 'https://app.local' },
                  }}
                  javaScriptEnabled
                  domStorageEnabled
                  allowsFullscreenVideo
                  allowsInlineMediaPlayback
                  mediaPlaybackRequiresUserAction={false}
                  mixedContentMode="always"
                  originWhitelist={['*']}
                  scrollEnabled={false}
                  nestedScrollEnabled={false}
                  overScrollMode="never"
                  androidLayerType="hardware"
                  userAgent="Mozilla/5.0 (Linux; Android 10; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36"
                />
              ) : (
                <Pressable
                  onPress={() => setActiveKey(video.key)}
                  style={styles.trailerThumb}
                >
                  <Image
                    source={{ uri: `https://img.youtube.com/vi/${video.key}/hqdefault.jpg` }}
                    style={styles.trailerThumb}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                  <LinearGradient
                    colors={['transparent', 'rgba(0,0,0,0.72)']}
                    locations={[0.55, 1]}
                    style={StyleSheet.absoluteFill}
                  />
                  <View style={styles.trailerPlayBtnWrap} pointerEvents="none">
                    <View style={styles.trailerPlayBtn}>
                      <Play size={22} color="#FFFFFF" fill="#FFFFFF" style={{ marginLeft: 2 }} />
                    </View>
                  </View>
                  <View style={styles.trailerBottomMeta}>
                    <View style={styles.trailerTypeBadge}>
                      <Text style={styles.trailerTypeText}>
                        {video.official ? 'OFFICIAL' : video.type.toUpperCase()}
                      </Text>
                    </View>
                    {!!year && <Text style={styles.trailerYearText}>{year}</Text>}
                  </View>
                </Pressable>
              )}
            </View>
            <View style={styles.trailerFooter}>
              <Text style={styles.trailerTitle} numberOfLines={2}>
                {video.name}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
});

const ENGLISH_SIGNAL_RE =
  /\b(the|and|of|with|my|your|his|her|their|this|that|from|about|into|over|under|when|where|what|why|how|not|but|for|are|was|were|will|would|could|should|she|he|they|you|our|is|it|its|by|as|all|new|life|world|love|girl|boy|story|wedding|firefly|amazing|chemistry|type|episode|season|part|special|movie)\b/i;

const ROMAJI_WORD_RE =
  /\b(no|wa|ga|wo|ni|de|kara|made|kedo|janai|nai|ane|imouto|otouto|oniichan|oneechan|sensei|senpai|kouhai|desu|masu|suru|naru|iru|aru|boku|ore|watashi|kimi|anata|suki|ecchi|hentai|isekai|mahou|shoujo|shounen|kanojo|kareshi|tsuma|haha|musume|tensei|maou|yuusha|sekai|monogatari|nikki|yomeiri|hotaru|aishou|batsugun|mukatsuku)\b/i;

function isLikelyRomajiWord(word: string): boolean {
  const w = word.toLowerCase().replace(/[^a-zāīūēō]/g, '');
  if (!w) return false;
  if (/[lvqx]/i.test(w)) return false;
  if (/(?:th|wh|sh$|ch$|ck|gh|ph|qu|str|spr|spl)/i.test(w)) return false;
  if (!/[aiueonāīūēō]$/i.test(w)) return false;
  return /^(?:[kstnhmyrwgzdbpjfy]?[aiueoāīūēō]|sh[aiueoāīūēō]|ch[aiueoāīūēō]|ts[uū]|n(?![aiueoāīūēō])|kk|ss|tt|pp|cc)+$/.test(
    w
  );
}

function detectAliasLabel(text: string): string {
  if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(text)) return 'Korean';
  if (/[\u3040-\u30FF\u4E00-\u9FFF]/.test(text)) return 'Japanese';
  if (/[\u0400-\u04FF]/.test(text)) return 'Russian';
  if (/[\u0600-\u06FF]/.test(text)) return 'Arabic';
  if (/[\u0E00-\u0E7F]/.test(text)) return 'Thai';

  if (/[āīūēōĀĪŪĒŌ]/.test(text)) return 'Romaji';

  const romajiHits = (text.match(new RegExp(ROMAJI_WORD_RE.source, 'gi')) ?? []).length;
  const englishHits = (text.match(new RegExp(ENGLISH_SIGNAL_RE.source, 'gi')) ?? []).length;
  if (romajiHits > englishHits) return 'Romaji';
  if (englishHits > romajiHits) return 'English';

  const words = text.split(/\s+/).filter((w) => /[a-z]/i.test(w));
  if (words.length > 0) {
    const romajiWordCount = words.filter(isLikelyRomajiWord).length;
    if (romajiWordCount / words.length >= 0.7) return 'Romaji';
  }
  return 'English';
}

const SeasonPickerModal = React.memo(function SeasonPickerModal({
  visible,
  seasons,
  selectedSeason,
  onSelect,
  onClose,
}: {
  visible: boolean;
  seasons: SeasonInfo[];
  selectedSeason: number;
  onSelect: (seasonNumber: number) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.seasonModalBackdrop}>
        <View style={[styles.seasonSheetContainer, { paddingTop: insets.top + 28 }]}>
          <Text style={styles.seasonSheetTitle}>Select Season</Text>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.seasonModalContent,
              { paddingBottom: insets.bottom + 100 },
            ]}
          >
            {seasons.map((season) => {
              const active = season.season_number === selectedSeason;
              const posterUri = getImageUrl(season.poster_path, 'w200');
              const airYear = season.air_date ? season.air_date.split('-')[0] : null;
              return (
                <Pressable
                  key={season.id}
                  onPress={() => {
                    onSelect(season.season_number);
                    onClose();
                  }}
                  style={({ pressed }) => [
                    styles.seasonCardOption,
                    active && styles.seasonCardOptionActive,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  {posterUri ? (
                    <Image
                      source={{ uri: posterUri }}
                      style={styles.seasonCardPoster}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <View style={[styles.seasonCardPoster, styles.thumbFallback]} />
                  )}

                  <View style={styles.seasonCardInfo}>
                    <Text style={[styles.seasonOptionText, active && styles.seasonOptionActive]}>
                      {season.name || `Season ${season.season_number}`}
                    </Text>
                    <Text style={styles.seasonCardMeta}>
                      {season.episode_count} Episodes{airYear ? `  •  ${airYear}` : ''}
                    </Text>
                  </View>

                  {active && <Check size={20} color="#84CC16" strokeWidth={2.8} />}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <View style={[styles.seasonModalCloseWrap, { bottom: insets.bottom + 24 }]}>
          <Pressable onPress={onClose} style={styles.seasonModalCloseBtn}>
            <X size={24} color="#000000" />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
});

export default function ContentDetail() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();

  const { continueWatching, isInMyList, toggleMyList, isLiked, toggleLike, recordWatch } =
    useLibrary();

  const content: ContentItem | null = useMemo(() => {
    if (!params.content) return null;
    try {
      return JSON.parse(params.content as string) as ContentItem;
    } catch {
      return null;
    }
  }, [params.content]);

  const isAniListItem = Boolean(content?.anilist_id);
  const { data: resolvedTmdb } = useResolveTmdbForAnime(content);
  const { data: animeMeta } = useAnimeMeta(content);
  const tmdbId = isAniListItem ? (resolvedTmdb?.id ?? 0) : (content?.id ?? 0);
  const isSeries = (isAniListItem ? (resolvedTmdb?.media_type ?? content?.media_type) : content?.media_type) === 'tv';
  const [selectedSeason, setSelectedSeason] = useState(1);
  const [seasonPickerVisible, setSeasonPickerVisible] = useState(false);
  const [activeTab, setActiveTab] = useState<DetailTab>(isSeries ? 'episodes' : 'similar');
  const [overviewExpanded, setOverviewExpanded] = useState(false);
  const [aliasesModalVisible, setAliasesModalVisible] = useState(false);
  const [inlineTrailerActive, setInlineTrailerActive] = useState(false);

  const [activeEpisode, setActiveEpisode] = useState({ season: 1, episode: 1 });
  const [playerVisible, setPlayerVisible] = useState(false);
  const [downloadModalVisible, setDownloadModalVisible] = useState(false);
  const [downloadFocusEpisode, setDownloadFocusEpisode] = useState<{
    season: number;
    episode: number;
    episodeName?: string;
    stillPath?: string;
  } | null>(null);

  const { data: seriesDetails } = useTVSeriesDetails(isSeries && tmdbId ? tmdbId : 0);
  const { data: movieDetails } = useMovieDetails(!isSeries && tmdbId ? tmdbId : 0);
  const { data: cast = [] } = useContentCredits(
    tmdbId,
    isSeries ? 'tv' : 'movie'
  );
  const { data: videos = [], isLoading: videosLoading } = useContentVideos(
    tmdbId,
    isSeries ? 'tv' : 'movie'
  );

  const effectiveSeason = useMemo(() => {
    const seasons = seriesDetails?.seasons;
    if (isSeries && seasons && seasons.length > 0) {
      const exists = seasons.some((s) => s.season_number === selectedSeason);
      if (!exists) return seasons[0].season_number;
    }
    return selectedSeason;
  }, [isSeries, seriesDetails, selectedSeason]);

  const cwEntry = useMemo(
    () =>
      content
        ? continueWatching.find(
            (e) => e.item.id === content.id && e.item.media_type === content.media_type
          ) ?? null
        : null,
    [continueWatching, content]
  );

  const primaryResumeSeason = isSeries
    ? (cwEntry?.season ?? effectiveSeason)
    : effectiveSeason;
  const primaryResumeEpisode = isSeries ? (cwEntry?.episode ?? 1) : 1;
  const primaryPlayLabel = cwEntry && ((cwEntry.positionSec ?? 0) >= 5 || (isSeries && (cwEntry.episode ?? 1) > 1))
    ? isSeries
      ? `Resume S${primaryResumeSeason}:E${primaryResumeEpisode}`
      : 'Resume'
    : 'Play';

  const didLaunchPlayerRef = useRef(false);
  const activePrefetchKeyRef = useRef<string | null>(null);

  const handlePlay = useCallback(
    (seasonNum = 1, episodeNum = 1) => {
      if (!content) return;
      didLaunchPlayerRef.current = true;
      setInlineTrailerActive(false);
      setActiveEpisode({ season: seasonNum, episode: episodeNum });
      recordWatch(content, isSeries ? seasonNum : undefined, isSeries ? episodeNum : undefined);
      setPlayerVisible(true);
    },
    [content, isSeries, recordWatch]
  );

  const handleSelectSimilar = useCallback(
    (item: ContentItem) => {
      router.push({
        pathname: '/ContentDetail',
        params: { content: JSON.stringify(item) },
      });
    },
    [router]
  );

  const handleSelectCast = useCallback(
    (member: CastMember) => {
      router.push({
        pathname: '/PersonDetail',
        params: {
          personId: String(member.id),
          name: member.name,
          profilePath: member.profile_path ?? '',
          character: member.character ?? '',
        },
      });
    },
    [router]
  );

  const handleShare = useCallback(async () => {
    if (!content) return;
    const itemTitle =
      content.media_type === 'movie' ? content.title : content.name || content.title;
    try {
      await Share.share({
        message: `Check out "${itemTitle}" on IMAX!`,
      });
    } catch {
      // Share cancelled
    }
  }, [content]);

  const contentGenreNames = content?.genre_names;
  const contentGenreIds = content?.genre_ids;
  const animeMetaGenres = animeMeta?.genres;

  const genreLine = useMemo(() => {
    if (animeMetaGenres && animeMetaGenres.length > 0) {
      return animeMetaGenres.slice(0, 4).join(' • ');
    }
    if (contentGenreNames && contentGenreNames.length > 0) {
      return contentGenreNames.slice(0, 4).join(' • ');
    }
    const detailed = isSeries ? seriesDetails?.genres : movieDetails?.genres;
    if (detailed && detailed.length > 0) {
      return detailed.map((g) => g.name).slice(0, 4).join(' • ');
    }
    return (contentGenreIds || [])
      .map((id) => GENRE_NAMES[id])
      .filter(Boolean)
      .slice(0, 4)
      .join(' • ');
  }, [animeMetaGenres, contentGenreNames, isSeries, seriesDetails, movieDetails, contentGenreIds]);

  const enrichedContent = useMemo(() => {
    if (!content) return null;
    if (!animeMeta) return content;
    return {
      ...content,
      anilist_id: content.anilist_id ?? animeMeta.anilistId,
      mal_id: content.mal_id ?? animeMeta.malId,
      english_title: content.english_title ?? animeMeta.englishTitle,
      romaji_title: content.romaji_title ?? animeMeta.romajiTitle,
      native_title: content.native_title ?? animeMeta.nativeTitle,
      title_synonyms: content.title_synonyms ?? animeMeta.synonyms,
      genre_names: content.genre_names ?? animeMeta.genres,
      runtime_minutes: content.runtime_minutes ?? animeMeta.durationMin,
      episode_runtime_minutes:
        content.episode_runtime_minutes ?? animeMeta.durationMin,
    };
  }, [content, animeMeta]);

  const displayTitle = content
    ? content.media_type === 'movie'
      ? content.title
      : content.name || content.title
    : '';

  useEffect(() => {
    if (!content || playerVisible) return;
    if (isAniListItem && !resolvedTmdb && !animeMeta) return;

    const itemForCheck = enrichedContent ?? content;
    const timer = setTimeout(() => {
      if (didLaunchPlayerRef.current) return;
      if (isAnimeContentItem(itemForCheck)) {
        activePrefetchKeyRef.current = prefetchImaxAnimeStreams({
          title: displayTitle,
          englishTitle: itemForCheck.english_title,
          romajiTitle: itemForCheck.romaji_title,
          nativeTitle: itemForCheck.native_title,
          synonyms: itemForCheck.title_synonyms,
          isAdult: itemForCheck.adult,
          malId: itemForCheck.mal_id,
          anilistId: itemForCheck.anilist_id,
          tmdbId: resolvedTmdb?.id ?? (isAniListItem ? undefined : content.id),
          episode: isSeries ? primaryResumeEpisode : 1,
          mode: 'sub',
        });
      } else if (tmdbId > 0) {
        activePrefetchKeyRef.current = prefetchImaxMediaStreams({
          mediaType: isSeries ? 'tv' : 'movie',
          tmdbId,
          imdbId: isSeries ? seriesDetails?.imdb_id : movieDetails?.imdb_id,
          season: isSeries ? primaryResumeSeason : 1,
          episode: isSeries ? primaryResumeEpisode : 1,
          title: displayTitle,
        });
      }
    }, 700);

    return () => {
      clearTimeout(timer);
    };
  }, [
    content,
    enrichedContent,
    playerVisible,
    isAniListItem,
    resolvedTmdb,
    animeMeta,
    displayTitle,
    isSeries,
    primaryResumeSeason,
    primaryResumeEpisode,
    tmdbId,
    seriesDetails?.imdb_id,
    movieDetails?.imdb_id,
  ]);

  useEffect(() => {
    return () => {
      if (!didLaunchPlayerRef.current && activePrefetchKeyRef.current) {
        clearPrefetch(activePrefetchKeyRef.current);
        activePrefetchKeyRef.current = null;
      }
    };
  }, []);

  const animeAliases = useMemo(() => {
    if (!content) return [] as { label: string; value: string }[];
    const mainKey = (displayTitle || '').trim().toLowerCase();
    const candidates: { label: string; value?: string }[] = [
      { label: 'English', value: enrichedContent?.english_title },
      { label: 'Romaji', value: enrichedContent?.romaji_title },
      { label: 'Japanese', value: enrichedContent?.native_title },
      ...(enrichedContent?.title_synonyms ?? []).map((s) => ({
        label: detectAliasLabel(s),
        value: s,
      })),
    ];
    const seen = new Set<string>();
    const result: { label: string; value: string }[] = [];
    for (const entry of candidates) {
      const cleaned = typeof entry.value === 'string' ? entry.value.trim() : '';
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (key === mainKey || seen.has(key)) continue;
      seen.add(key);
      result.push({ label: entry.label, value: cleaned });
    }
    return result;
  }, [content, displayTitle, enrichedContent]);

  if (!content) {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.errorText}>Content not found</Text>
        <Pressable onPress={() => router.back()} style={styles.retryBtn}>
          <Text style={styles.retryText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  const title = content.media_type === 'movie' ? content.title : content.name || content.title;
  const heroUri =
    getImageUrl(
      seriesDetails?.backdrop_path ?? movieDetails?.backdrop_path ?? content.backdrop_path,
      'w780'
    ) ?? getImageUrl(content.poster_path, 'w780');
  const year = (
    content.media_type === 'movie' ? content.release_date : content.first_air_date
  )?.split('-')[0];
  const runtimeLabel = isSeries
    ? seriesDetails?.number_of_seasons
      ? `${seriesDetails.number_of_seasons} Season${seriesDetails.number_of_seasons > 1 ? 's' : ''}`
      : formatRuntime(
          seriesDetails?.episode_run_time?.[0] ??
            content.episode_runtime_minutes ??
            content.runtime_minutes ??
            animeMeta?.durationMin
        )
    : formatRuntime(movieDetails?.runtime ?? content.runtime_minutes ?? animeMeta?.durationMin);

  const inMyList = isInMyList(content.id, content.media_type);
  const liked = isLiked(content.id, content.media_type);
  const leadTrailer = videos[0];

  const tabs: { key: DetailTab; label: string }[] = isSeries
    ? [
        { key: 'episodes', label: 'Episodes' },
        { key: 'similar', label: 'More Like This' },
        { key: 'trailers', label: 'Trailers & More' },
      ]
    : [
        { key: 'similar', label: 'More Like This' },
        { key: 'trailers', label: 'Trailers & More' },
      ];

  return (
    <View style={styles.container}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 36 }}
      >
        {/* 16:9 Netflix Top Hero / Trailer */}
        <View style={styles.heroBox}>
          {inlineTrailerActive && leadTrailer ? (
            <WebView<object>
              key={leadTrailer.key}
              style={styles.heroWebView}
              source={{
                html: buildYoutubeHtml(leadTrailer.key),
                baseUrl: 'https://app.local',
                headers: { Referer: 'https://app.local' },
              }}
              javaScriptEnabled
              domStorageEnabled
              allowsFullscreenVideo
              allowsInlineMediaPlayback
              mediaPlaybackRequiresUserAction={false}
              mixedContentMode="always"
              originWhitelist={['*']}
              scrollEnabled={false}
              nestedScrollEnabled={false}
              overScrollMode="never"
              androidLayerType="hardware"
              userAgent="Mozilla/5.0 (Linux; Android 10; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36"
            />
          ) : (
            <>
              {heroUri ? (
                <Image
                  source={{ uri: heroUri }}
                  style={styles.heroMedia}
                  contentFit="cover"
                  priority="high"
                  transition={150}
                  cachePolicy="memory-disk"
                />
              ) : (
                <View style={[styles.heroMedia, styles.thumbFallback]} />
              )}
              <LinearGradient
                colors={['rgba(0,0,0,0.55)', 'transparent', 'rgba(0,0,0,0.85)', '#000000']}
                locations={[0, 0.35, 0.78, 1]}
                style={StyleSheet.absoluteFill}
              />
              {leadTrailer && (
                <Pressable
                  onPress={() => setInlineTrailerActive(true)}
                  style={styles.heroPreviewPlay}
                >
                  <Play size={26} color="#FFFFFF" fill="#FFFFFF" style={{ marginLeft: 3 }} />
                </Pressable>
              )}
            </>
          )}

          {/* Top Nav Overlay */}
          <View style={[styles.topNav, { top: insets.top + 8 }]}>
            <Pressable onPress={() => router.back()} style={styles.navCircleBtn} hitSlop={8}>
              <ArrowLeft size={21} color="#FFFFFF" />
            </Pressable>
            <Pressable
              onPress={() => router.navigate('/(tabs)/search')}
              style={styles.navCircleBtn}
              hitSlop={8}
            >
              <Search size={20} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>

        {/* Main Info */}
        <View style={styles.infoBlock}>
          <NetflixOriginalTag mediaType={content.media_type} size="sm" />

          <Text style={styles.title}>{title}</Text>

          {/* Clean Meta Line */}
          <View style={styles.metaRow}>
            {year ? <Text style={styles.metaText}>{year}</Text> : null}
            <View style={styles.maturityPill}>
              <Text style={styles.maturityText}>{isSeries ? 'TV-14' : '16+'}</Text>
            </View>
            {runtimeLabel ? <Text style={styles.metaText}>{runtimeLabel}</Text> : null}
            <View style={styles.hdBadge}>
              <Text style={styles.hdText}>HD</Text>
            </View>
            <ImdbRatingBadge
              tmdbId={content.id}
              mediaType={content.media_type}
              knownImdbId={isSeries ? seriesDetails?.imdb_id : movieDetails?.imdb_id}
              fallbackVoteAverage={
                (isSeries ? seriesDetails?.vote_average : movieDetails?.vote_average) ??
                content.vote_average
              }
            />
          </View>

          {/* Stacked Full-Width Play & Download Buttons */}
          <Pressable
            onPress={() => handlePlay(primaryResumeSeason, primaryResumeEpisode)}
            style={({ pressed }) => [styles.playBtn, pressed && { opacity: 0.85 }]}
          >
            <Play size={20} color="#000000" fill="#000000" />
            <Text style={styles.playBtnText}>{primaryPlayLabel}</Text>
          </Pressable>

          <Pressable
            onPress={() => {
              setDownloadFocusEpisode(null);
              setDownloadModalVisible(true);
            }}
            style={({ pressed }) => [styles.downloadBtn, pressed && { opacity: 0.8 }]}
          >
            <Download size={19} color="#FFFFFF" />
            <Text style={styles.downloadBtnText}>Download</Text>
          </Pressable>

          {/* Overview */}
          {!!(seriesDetails?.overview || movieDetails?.overview || content.overview) && (
            <Pressable onPress={() => setOverviewExpanded((v) => !v)}>
              <Text style={styles.overview} numberOfLines={overviewExpanded ? undefined : 3}>
                {seriesDetails?.overview || movieDetails?.overview || content.overview}
              </Text>
            </Pressable>
          )}

          {animeAliases.length > 0 && (
            <Pressable
              onPress={() => setAliasesModalVisible(true)}
              style={({ pressed }) => [styles.aliasesTriggerRow, pressed && { opacity: 0.72 }]}
            >
              <Text style={styles.aliasesTriggerText}>Aliases</Text>
              <ChevronRight size={16} color="#B3B3B3" />
            </Pressable>
          )}

          {!!genreLine && (
            <Text style={styles.creditLine} numberOfLines={1}>
              {genreLine}
            </Text>
          )}

          {/* Netflix Action Row: My List / Rate / Share */}
          <View style={styles.iconActionsRow}>
            <Pressable
              onPress={() => toggleMyList(content)}
              style={({ pressed }) => [styles.iconActionItem, pressed && { opacity: 0.7 }]}
            >
              {inMyList ? (
                <Check size={22} color="#FFFFFF" strokeWidth={2.4} />
              ) : (
                <Plus size={22} color="#FFFFFF" strokeWidth={2.2} />
              )}
              <Text style={styles.iconActionLabel}>My List</Text>
            </Pressable>

            <Pressable
              onPress={() => toggleLike(content)}
              style={({ pressed }) => [styles.iconActionItem, pressed && { opacity: 0.7 }]}
            >
              <ThumbsUp
                size={21}
                color={liked ? '#84CC16' : '#FFFFFF'}
                fill={liked ? '#84CC16' : 'transparent'}
              />
              <Text style={[styles.iconActionLabel, liked && { color: '#FFFFFF' }]}>
                {liked ? 'Rated' : 'Rate'}
              </Text>
            </Pressable>

            <Pressable
              onPress={handleShare}
              style={({ pressed }) => [styles.iconActionItem, pressed && { opacity: 0.7 }]}
            >
              <Share2 size={21} color="#FFFFFF" />
              <Text style={styles.iconActionLabel}>Share</Text>
            </Pressable>
          </View>
        </View>

        {/* Cast Section with Unclipped Portraits + Real Name + Character Name */}
        <CastSection cast={cast} onSelectCast={handleSelectCast} />

        {/* Netflix Red Top-Line Tab Switcher */}
        <View style={styles.tabBar}>
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <Pressable key={tab.key} onPress={() => setActiveTab(tab.key)} style={styles.tabItem}>
                <View style={[styles.tabIndicator, active && styles.tabIndicatorActive]} />
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{tab.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {activeTab === 'episodes' && isSeries && (
          <EpisodesTab
            seriesId={content.id}
            seasons={seriesDetails?.seasons ?? []}
            selectedSeason={effectiveSeason}
            onOpenSeasonPicker={() => setSeasonPickerVisible(true)}
            onPlayEpisode={handlePlay}
            onOpenDownload={(epTarget) => {
              setDownloadFocusEpisode(epTarget ?? null);
              setDownloadModalVisible(true);
            }}
          />
        )}

        {activeTab === 'similar' && (
          <MoreLikeThisTab
            contentId={content.id}
            mediaType={content.media_type}
            onSelectItem={handleSelectSimilar}
          />
        )}

        {activeTab === 'trailers' && (
          <TrailersTab videos={videos} isLoading={videosLoading} />
        )}
      </ScrollView>

      {isSeries && (
        <SeasonPickerModal
          visible={seasonPickerVisible}
          seasons={seriesDetails?.seasons ?? []}
          selectedSeason={effectiveSeason}
          onSelect={setSelectedSeason}
          onClose={() => setSeasonPickerVisible(false)}
        />
      )}

        <Modal
          visible={aliasesModalVisible}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => setAliasesModalVisible(false)}
        >
          <View style={styles.aliasesModalBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setAliasesModalVisible(false)}
            />
            <View style={[styles.aliasesModalCard, { marginBottom: Math.max(16, insets.bottom) }]}>
              <View style={styles.aliasesModalHeader}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={styles.aliasesModalTitle} numberOfLines={2}>
                    {displayTitle}
                  </Text>
                  <Text style={styles.aliasesModalSubtitle}>
                    All Aliases ({animeAliases.length})
                  </Text>
                </View>
                <Pressable
                  onPress={() => setAliasesModalVisible(false)}
                  hitSlop={10}
                  style={styles.aliasesCloseBtn}
                >
                  <X size={18} color="#FFFFFF" />
                </Pressable>
              </View>

              <ScrollView
                style={styles.aliasesScroll}
                contentContainerStyle={styles.aliasesScrollContent}
                showsVerticalScrollIndicator={false}
              >
                {animeAliases.map((alias, idx) => (
                  <View key={`${alias.label}-${idx}`} style={styles.aliasItemCard}>
                    <Text style={styles.aliasItemLabel}>{alias.label}</Text>
                    <Text style={styles.aliasItemValue} selectable>
                      {alias.value}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>

      {isAnimeContentItem(enrichedContent ?? content) ? (
        <AnimeVideoPlayerModal
          visible={playerVisible}
          onClose={() => setPlayerVisible(false)}
          mediaType={content.media_type}
          contentId={content.id}
          season={activeEpisode.season}
          episode={activeEpisode.episode}
          title={title}
          item={enrichedContent ?? content}
          tmdbId={resolvedTmdb?.id}
          tmdbMediaType={resolvedTmdb?.media_type}
          expectedDurationMin={
            isSeries
              ? (content.episode_runtime_minutes ??
                content.runtime_minutes ??
                animeMeta?.durationMin ??
                seriesDetails?.episode_run_time?.[0])
              : (content.runtime_minutes ?? animeMeta?.durationMin ?? movieDetails?.runtime)
          }
        />
      ) : (
        <VideoPlayerModal
          visible={playerVisible}
          onClose={() => setPlayerVisible(false)}
          mediaType={content.media_type}
          contentId={content.id}
          season={activeEpisode.season}
          episode={activeEpisode.episode}
          title={title}
          item={content}
          imdbId={isSeries ? seriesDetails?.imdb_id : movieDetails?.imdb_id}
          expectedDurationMin={
            isSeries
              ? (content.episode_runtime_minutes ?? seriesDetails?.episode_run_time?.[0])
              : (content.runtime_minutes ?? movieDetails?.runtime)
          }
        />
      )}

      <DownloadModal
        visible={downloadModalVisible}
        onClose={() => {
          setDownloadModalVisible(false);
          setDownloadFocusEpisode(null);
        }}
        contentId={content.id}
        title={title}
        posterPath={content.poster_path}
        isSeries={isSeries}
        seriesDetails={seriesDetails}
        item={content}
        focusedEpisode={downloadFocusEpisode}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  fullBox: {
    width: '100%',
    height: '100%',
  },
  heroBox: {
    width,
    height: HERO_HEIGHT,
    backgroundColor: '#141414',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  heroMedia: {
    width: '100%',
    height: '100%',
  },
  heroWebView: {
    width,
    height: HERO_HEIGHT,
    backgroundColor: '#000000',
    opacity: 0.99,
  },
  heroPreviewPlay: {
    position: 'absolute',
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  topNav: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  navCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  infoBlock: {
    paddingHorizontal: 14,
    paddingTop: 6,
  },
  title: {
    fontSize: 25,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 6,
    letterSpacing: -0.4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
    marginBottom: 14,
  },
  metaText: {
    color: '#A3A3A3',
    fontSize: 13.5,
    fontWeight: '500',
  },
  maturityPill: {
    backgroundColor: '#333333',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 3,
  },
  maturityText: {
    color: '#E5E5E5',
    fontSize: 11,
    fontWeight: '700',
  },
  hdBadge: {
    borderWidth: 1,
    borderColor: '#737373',
    borderRadius: 3,
    paddingHorizontal: 4,
    paddingVertical: 0.5,
  },
  hdText: {
    color: '#D4D4D4',
    fontSize: 10,
    fontWeight: '700',
  },
  playBtn: {
    height: 42,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 8,
  },
  playBtnText: {
    color: '#000000',
    fontSize: 15.5,
    fontWeight: '700',
  },
  downloadBtn: {
    height: 42,
    borderRadius: 4,
    backgroundColor: '#262626',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 14,
  },
  downloadBtnText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '700',
  },
  overview: {
    color: '#EDEDED',
    fontSize: 13.5,
    lineHeight: 20,
    marginBottom: 8,
  },
  creditLine: {
    color: '#8C8C8C',
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 4,
  },
  creditLabel: {
    color: '#A3A3A3',
    fontWeight: '600',
  },
  aliasesTriggerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: 2,
    marginBottom: 4,
    paddingVertical: 2,
  },
  aliasesTriggerText: {
    color: '#D4D4D4',
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  aliasesModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.84)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  aliasesModalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '72%',
    backgroundColor: '#141414',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#2A2A2A',
    padding: 18,
  },
  aliasesModalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  aliasesModalTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  aliasesModalSubtitle: {
    color: '#9CA3AF',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 3,
  },
  aliasesCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#242424',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aliasesScroll: {
    flexGrow: 0,
  },
  aliasesScrollContent: {
    gap: 8,
  },
  aliasItemCard: {
    backgroundColor: '#1C1C1C',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#2E2E2E',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  aliasItemLabel: {
    color: '#84CC16',
    fontSize: 10.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
    marginBottom: 3,
  },
  aliasItemValue: {
    color: '#F5F5F5',
    fontSize: 13.5,
    fontWeight: '500',
    lineHeight: 19,
  },
  iconActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 36,
    paddingVertical: 14,
    paddingHorizontal: 8,
  },
  iconActionItem: {
    alignItems: 'center',
    gap: 6,
  },
  iconActionLabel: {
    color: '#A3A3A3',
    fontSize: 11.5,
    fontWeight: '500',
  },
  castSection: {
    marginBottom: 18,
  },
  castSectionTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  castList: {
    paddingHorizontal: 14,
  },
  castCard: {
    width: 88,
    alignItems: 'center',
  },
  castAvatarBox: {
    width: 86,
    height: 114,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#1A1A1A',
    borderWidth: 1,
    borderColor: '#2A2A2A',
    marginBottom: 6,
  },
  castAvatar: {
    width: '100%',
    height: '100%',
  },
  castAvatarFallback: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  castRealName: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  castCharacter: {
    color: '#8C8C8C',
    fontSize: 10.5,
    textAlign: 'center',
    marginTop: 2,
    lineHeight: 13,
  },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#262626',
    paddingHorizontal: 14,
    gap: 24,
    marginBottom: 14,
  },
  tabItem: {
    paddingBottom: 8,
  },
  tabIndicator: {
    height: 3.5,
    backgroundColor: 'transparent',
    marginBottom: 10,
  },
  tabIndicatorActive: {
    backgroundColor: '#65A30D',
  },
  tabLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#8C8C8C',
  },
  tabLabelActive: {
    color: '#FFFFFF',
  },
  tabBody: {
    paddingHorizontal: 14,
  },
  seasonBarWrap: {
    marginBottom: 14,
  },
  seasonHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  seasonDropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#242424',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 4,
    gap: 8,
  },
  seasonDropdownText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  seasonEpisodeTotal: {
    color: '#8C8C8C',
    fontSize: 13,
    fontWeight: '500',
  },
  rangeStripWrap: {
    marginBottom: 14,
    paddingTop: 2,
  },
  rangePillsRow: {
    gap: 8,
  },
  rangePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#171717',
    borderWidth: 1,
    borderColor: '#292929',
  },
  rangePillActive: {
    backgroundColor: '#65A30D',
    borderColor: '#65A30D',
  },
  rangePillText: {
    color: '#A3A3A3',
    fontSize: 12,
    fontWeight: '700',
  },
  rangePillTextActive: {
    color: '#FFFFFF',
  },
  nextRangeBtn: {
    backgroundColor: '#1A1A1A',
    borderWidth: 1,
    borderColor: '#2C2C2C',
    borderRadius: 6,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 12,
  },
  nextRangeText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  episodeCard: {
    marginBottom: 20,
  },
  episodeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
  },
  episodeThumbWrap: {
    width: 124,
    height: 70,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#1C1C1C',
    justifyContent: 'center',
    alignItems: 'center',
  },
  episodeThumb: {
    width: '100%',
    height: '100%',
  },
  episodePlayCircle: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  episodeMetaCol: {
    flex: 1,
    justifyContent: 'center',
  },
  episodeTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 18,
  },
  episodeDuration: {
    color: '#8C8C8C',
    fontSize: 12,
    marginTop: 4,
  },
  episodeDownloadBtn: {
    padding: 8,
  },
  episodeOverview: {
    color: '#A3A3A3',
    fontSize: 12.5,
    lineHeight: 18,
  },
  similarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: GRID_PADDING,
    gap: GRID_GAP,
  },
  similarCard: {
    width: SIMILAR_WIDTH,
    height: SIMILAR_HEIGHT,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#1C1C1C',
    position: 'relative',
  },
  similarPoster: {
    width: '100%',
    height: '100%',
  },
  myListBadgeBtn: {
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
  myListBadgeBtnActive: {
    backgroundColor: '#65A30D',
    borderColor: '#65A30D',
  },
  thumbFallback: {
    backgroundColor: '#1C1C1C',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 8,
  },
  fallbackTitle: {
    color: '#A3A3A3',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  trailersList: {
    paddingHorizontal: 14,
    gap: 18,
  },
  trailerCard: {
    gap: 8,
  },
  trailerMediaBox: {
    width: TRAILER_BOX_WIDTH,
    height: TRAILER_BOX_HEIGHT,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#1A1A1A',
    justifyContent: 'center',
    alignItems: 'center',
  },
  trailerMediaBoxActive: {
    borderRadius: 0,
    overflow: 'visible',
    backgroundColor: '#000000',
  },
  trailerThumb: {
    width: '100%',
    height: '100%',
  },
  trailerWebView: {
    width: TRAILER_BOX_WIDTH,
    height: TRAILER_BOX_HEIGHT,
    backgroundColor: '#000000',
    opacity: 0.99,
  },
  trailerPlayBtnWrap: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  trailerPlayBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  trailerBottomMeta: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  trailerTypeBadge: {
    backgroundColor: '#65A30D',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 3,
  },
  trailerTypeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  trailerYearText: {
    color: '#D4D4D4',
    fontSize: 11.5,
    fontWeight: '600',
  },
  trailerFooter: {
    paddingHorizontal: 2,
  },
  trailerTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '600',
    lineHeight: 20,
  },
  loaderBox: {
    paddingVertical: 28,
    alignItems: 'center',
  },
  mutedCenter: {
    color: '#8C8C8C',
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 24,
  },
  centerContainer: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  errorText: {
    color: '#84CC16',
    fontSize: 16,
    marginBottom: 14,
  },
  retryBtn: {
    backgroundColor: '#65A30D',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 4,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  seasonModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.94)',
  },
  seasonSheetContainer: {
    flex: 1,
    paddingHorizontal: 18,
  },
  seasonSheetTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 18,
  },
  seasonModalContent: {
    gap: 10,
  },
  seasonCardOption: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#161616',
    borderRadius: 18,
    padding: 10,
    gap: 12,
    borderWidth: 1,
    borderColor: '#262626',
  },
  seasonCardOptionActive: {
    borderColor: '#65A30D',
    backgroundColor: '#1E1113',
  },
  seasonCardPoster: {
    width: 44,
    height: 66,
    borderRadius: 4,
    backgroundColor: '#222222',
  },
  seasonCardInfo: {
    flex: 1,
  },
  seasonOptionText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#E5E5E5',
  },
  seasonOptionActive: {
    fontWeight: '700',
    color: '#FFFFFF',
  },
  seasonCardMeta: {
    color: '#8C8C8C',
    fontSize: 12.5,
    marginTop: 3,
  },
  seasonModalCloseWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  seasonModalCloseBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
