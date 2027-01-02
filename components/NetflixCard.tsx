import { ContentItem, getImageUrl } from '@/api/getProviders';
import { ContinueWatchingEntry } from '@/hooks/useLibrary';
import { Image } from 'expo-image';
import { Check, Info, Plus, X } from 'lucide-react-native';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Text as SvgText } from 'react-native-svg';
import { NetflixRibbon } from './NetflixBrand';

export const POSTER_WIDTH = 108;
export const POSTER_HEIGHT = 162;
export const POSTER_GAP = 8;

export const TOP10_ITEM_WIDTH = 148;
export const TOP10_POSTER_WIDTH = 104;
export const TOP10_POSTER_HEIGHT = 156;

export const CW_WIDTH = 112;
export const CW_POSTER_HEIGHT = 156;

interface PosterCardProps {
  item: ContentItem;
  onPress: (item: ContentItem) => void;
  showBrandBadge?: boolean;
  inMyList?: boolean;
  onToggleMyList?: (item: ContentItem) => void;
}

export const PosterCard = React.memo(function PosterCard({
  item,
  onPress,
  showBrandBadge = false,
  inMyList = false,
  onToggleMyList,
}: PosterCardProps) {
  const posterUri = getImageUrl(item.thumb_path || item.poster_path, 'w185');
  const title = item.media_type === 'movie' ? item.title : item.name || item.title;

  return (
    <View style={styles.posterCard}>
      <Pressable
        onPress={() => onPress(item)}
        style={({ pressed }) => [styles.posterFill, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={title}
      >
        {posterUri ? (
          <Image
            source={{ uri: posterUri }}
            recyclingKey={posterUri}
            style={styles.posterImage}
            contentFit="cover"
            transition={60}
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={[styles.posterImage, styles.posterFallback]}>
            <Text style={styles.fallbackTitle} numberOfLines={3}>
              {title}
            </Text>
          </View>
        )}
        {showBrandBadge && (
          <View style={styles.cornerBadge}>
            <NetflixRibbon width={11} height={18} />
          </View>
        )}
      </Pressable>

      {onToggleMyList && (
        <Pressable
          onPress={() => onToggleMyList(item)}
          hitSlop={8}
          style={({ pressed }) => [
            styles.myListQuickBtn,
            inMyList && styles.myListQuickBtnActive,
            pressed && { opacity: 0.75 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={inMyList ? `Remove ${title} from My List` : `Add ${title} to My List`}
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

interface Top10CardProps {
  item: ContentItem;
  rank: number;
  onPress: (item: ContentItem) => void;
  inMyList?: boolean;
  onToggleMyList?: (item: ContentItem) => void;
}

export const Top10Card = React.memo(function Top10Card({
  item,
  rank,
  onPress,
  inMyList = false,
  onToggleMyList,
}: Top10CardProps) {
  const posterUri = getImageUrl(item.thumb_path || item.poster_path, 'w185');
  const title = item.media_type === 'movie' ? item.title : item.name || item.title;
  const isTen = rank >= 10;

  return (
    <View style={styles.top10Container}>
      <View style={styles.rankNumberWrap} pointerEvents="none">
        <Svg width={isTen ? 78 : 66} height={112} viewBox="0 0 92 124">
          <SvgText
            x={isTen ? 2 : 12}
            y={108}
            fontSize={isTen ? 82 : 108}
            fontWeight="900"
            fill="#000000"
            stroke="#A3A3A3"
            strokeWidth={3.2}
            letterSpacing={isTen ? -6 : 0}
          >
            {String(rank)}
          </SvgText>
        </Svg>
      </View>

      <View style={styles.top10PosterWrap}>
        <Pressable
          onPress={() => onPress(item)}
          style={({ pressed }) => [styles.posterFill, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Number ${rank}: ${title}`}
        >
          {posterUri ? (
            <Image
              source={{ uri: posterUri }}
              recyclingKey={posterUri}
              style={styles.top10Poster}
              contentFit="cover"
              transition={60}
              cachePolicy="memory-disk"
            />
          ) : (
            <View style={[styles.top10Poster, styles.posterFallback]}>
              <Text style={styles.fallbackTitle} numberOfLines={3}>
                {title}
              </Text>
            </View>
          )}
        </Pressable>

        {onToggleMyList && (
          <Pressable
            onPress={() => onToggleMyList(item)}
            hitSlop={8}
            style={({ pressed }) => [
              styles.myListQuickBtn,
              inMyList && styles.myListQuickBtnActive,
              pressed && { opacity: 0.75 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={inMyList ? `Remove ${title} from My List` : `Add ${title} to My List`}
          >
            {inMyList ? (
              <Check size={13} color="#FFFFFF" strokeWidth={2.8} />
            ) : (
              <Plus size={14} color="#FFFFFF" strokeWidth={2.5} />
            )}
          </Pressable>
        )}
      </View>
    </View>
  );
});

interface ContinueWatchingCardProps {
  entry: ContinueWatchingEntry;
  onPlay: (entry: ContinueWatchingEntry) => void;
  onInfo: (item: ContentItem) => void;
  onRemove: (id: number, mediaType: 'movie' | 'tv') => void;
}

export const ContinueWatchingCard = React.memo(function ContinueWatchingCard({
  entry,
  onPlay,
  onInfo,
  onRemove,
}: ContinueWatchingCardProps) {
  const { item, season, episode, progress } = entry;
  const posterUri = getImageUrl(item.thumb_path || item.poster_path, 'w185');
  const title = item.media_type === 'movie' ? item.title : item.name || item.title;

  return (
    <View style={styles.cwCard}>
      <Pressable
        onPress={() => onPlay(entry)}
        style={({ pressed }) => [styles.cwPosterBox, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Continue watching ${title}`}
      >
        {posterUri ? (
          <Image
            source={{ uri: posterUri }}
            recyclingKey={posterUri}
            style={styles.cwPoster}
            contentFit="cover"
            priority="high"
            transition={60}
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={[styles.cwPoster, styles.posterFallback]}>
            <Text style={styles.fallbackTitle} numberOfLines={2}>
              {title}
            </Text>
          </View>
        )}

        {item.media_type === 'tv' && season && episode ? (
          <View style={styles.cwEpisodeTag}>
            <Text style={styles.cwEpisodeText}>
              S{season}:E{episode}
            </Text>
          </View>
        ) : null}

        <View style={styles.cwProgressTrack}>
          <View style={[styles.cwProgressFill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      </Pressable>

      <View style={styles.cwActionPill}>
        <Pressable
          onPress={() => onInfo(item)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 0 }}
          style={({ pressed }) => [styles.cwActionBtn, pressed && { opacity: 0.65 }]}
          accessibilityRole="button"
          accessibilityLabel={`Details for ${title}`}
        >
          <Info size={14} color="#F7F8F3" strokeWidth={2.2} />
        </Pressable>
        <View style={styles.cwActionDivider} />
        <Pressable
          onPress={() => onRemove(item.id, item.media_type)}
          hitSlop={{ top: 8, bottom: 8, left: 0, right: 8 }}
          style={({ pressed }) => [styles.cwActionBtn, pressed && { opacity: 0.65 }]}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${title} from Continue Watching`}
        >
          <X size={14} color="#F7F8F3" strokeWidth={2.4} />
        </Pressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.97 }],
  },
  posterCard: {
    width: POSTER_WIDTH,
    height: POSTER_HEIGHT,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#1C1C1C',
    position: 'relative',
  },
  posterFill: {
    width: '100%',
    height: '100%',
  },
  posterImage: {
    width: '100%',
    height: '100%',
    backgroundColor: '#1C1C1C',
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
  cornerBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
  },
  myListQuickBtn: {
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
  myListQuickBtnActive: {
    backgroundColor: '#65A30D',
    borderColor: '#65A30D',
  },
  top10Container: {
    width: TOP10_ITEM_WIDTH,
    height: TOP10_POSTER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    position: 'relative',
  },
  rankNumberWrap: {
    position: 'absolute',
    left: 0,
    bottom: -2,
    zIndex: 1,
  },
  top10PosterWrap: {
    width: TOP10_POSTER_WIDTH,
    height: TOP10_POSTER_HEIGHT,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#1C1C1C',
    zIndex: 2,
    position: 'relative',
  },
  top10Poster: {
    width: '100%',
    height: '100%',
    backgroundColor: '#1C1C1C',
  },
  cwCard: {
    width: CW_WIDTH,
    height: CW_POSTER_HEIGHT,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#181818',
    position: 'relative',
  },
  cwPosterBox: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  cwPoster: {
    width: '100%',
    height: '100%',
    backgroundColor: '#1C1C1C',
  },
  cwActionPill: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(9, 10, 7, 0.80)',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247, 248, 243, 0.16)',
    overflow: 'hidden',
    zIndex: 6,
  },
  cwActionDivider: {
    width: StyleSheet.hairlineWidth,
    height: 14,
    backgroundColor: 'rgba(247, 248, 243, 0.22)',
  },
  cwActionBtn: {
    minWidth: 32,
    minHeight: 28,
    paddingHorizontal: 9,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cwEpisodeTag: {
    position: 'absolute',
    bottom: 10,
    left: 8,
    backgroundColor: 'rgba(9, 10, 7, 0.82)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
  },
  cwEpisodeText: {
    color: '#F7F8F3',
    fontSize: 10,
    fontWeight: '700',
  },
  cwProgressTrack: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 3.5,
    backgroundColor: 'rgba(247, 248, 243, 0.24)',
  },
  cwProgressFill: {
    height: '100%',
    backgroundColor: '#84CC16',
  },
});
