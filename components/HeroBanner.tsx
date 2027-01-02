import { ContentItem, getImageUrl } from '@/api/getProviders';
import { getGenreTags } from '@/constants/Genres';
import { useLibrary } from '@/hooks/useLibrary';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, Play, Plus } from 'lucide-react-native';
import React from 'react';
import { Dimensions, Pressable, StyleSheet, Text, View } from 'react-native';
import { ImdbRatingBadge } from './ImdbRatingBadge';
import { NetflixOriginalTag } from './NetflixBrand';

const { width } = Dimensions.get('window');
const CARD_WIDTH = width - 32;
const HERO_CARD_HEIGHT = Math.min(Math.round(CARD_WIDTH * 1.32), 490);

interface HeroBannerProps {
  item?: ContentItem | null;
  isLoading?: boolean;
  onPress?: (item: ContentItem) => void;
  onPlay?: (item: ContentItem) => void;
  topPadding?: number;
}

export default React.memo(function HeroBanner({
  item,
  isLoading = false,
  onPress,
  onPlay,
  topPadding = 104,
}: HeroBannerProps) {
  const { isInMyList, toggleMyList } = useLibrary();

  if (isLoading && !item) {
    return (
      <View style={[styles.wrapper, { paddingTop: topPadding }]}>
        <View style={[styles.card, styles.skeletonCard]} />
      </View>
    );
  }

  if (!item) return null;

  const title = item.media_type === 'movie' ? item.title : item.name || item.title;
  const posterUrl = getImageUrl(item.poster_path, 'w500');
  const genres =
    item.genre_names && item.genre_names.length > 0
      ? item.genre_names.slice(0, 3)
      : getGenreTags(item.genre_ids, 3);
  const inList = isInMyList(item.id, item.media_type);

  return (
    <View style={[styles.wrapper, { paddingTop: topPadding }]}>
      <LinearGradient
        colors={['#3A0C12', '#17090C', '#000000']}
        locations={[0, 0.45, 1]}
        style={styles.ambientBg}
      />

      <Pressable
        onPress={() => onPress?.(item)}
        style={({ pressed }) => [styles.card, pressed && { opacity: 0.96 }]}
      >
        {posterUrl ? (
          <Image
            source={{ uri: posterUrl }}
            recyclingKey={posterUrl}
            style={styles.poster}
            contentFit="cover"
            priority="high"
            transition={80}
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={[styles.poster, styles.skeletonCard]} />
        )}

        <LinearGradient
          colors={[
            'rgba(0,0,0,0.08)',
            'rgba(0,0,0,0.0)',
            'rgba(0,0,0,0.65)',
            'rgba(0,0,0,0.96)',
          ]}
          locations={[0, 0.35, 0.68, 1]}
          style={styles.scrim}
        />

        <View style={styles.overlay}>
          <NetflixOriginalTag mediaType={item.media_type} />

          <Text style={styles.title} numberOfLines={2}>
            {title}
          </Text>

          {genres.length > 0 && (
            <Text style={styles.genres} numberOfLines={1}>
              {genres.join('  •  ')}
            </Text>
          )}

          <ImdbRatingBadge
            tmdbId={item.id}
            mediaType={item.media_type}
            fallbackVoteAverage={item.vote_average}
            style={styles.imdbWrap}
          />

          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [styles.playButton, pressed && { opacity: 0.85 }]}
              onPress={() => onPlay?.(item)}
            >
              <Play size={18} color="#000000" fill="#000000" />
              <Text style={styles.playText}>Play</Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [styles.listButton, pressed && { opacity: 0.8 }]}
              onPress={() => toggleMyList(item)}
            >
              {inList ? (
                <Check size={19} color="#FFFFFF" strokeWidth={2.5} />
              ) : (
                <Plus size={19} color="#FFFFFF" strokeWidth={2.5} />
              )}
              <Text style={styles.listText}>My List</Text>
            </Pressable>
          </View>
        </View>
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    width,
    alignItems: 'center',
    paddingBottom: 22,
    position: 'relative',
  },
  ambientBg: {
    ...StyleSheet.absoluteFill,
  },
  card: {
    width: CARD_WIDTH,
    height: HERO_CARD_HEIGHT,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: '#161616',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.6,
    shadowRadius: 18,
    elevation: 10,
  },
  skeletonCard: {
    backgroundColor: '#181818',
  },
  poster: {
    width: '100%',
    height: '100%',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
  },
  overlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingBottom: 16,
    alignItems: 'center',
  },
  title: {
    marginTop: 6,
    fontSize: 28,
    fontWeight: '900',
    color: '#FFFFFF',
    textAlign: 'center',
    letterSpacing: -0.5,
    lineHeight: 32,
  },
  genres: {
    marginTop: 8,
    marginBottom: 8,
    fontSize: 12.5,
    fontWeight: '500',
    color: '#E5E5E5',
    textAlign: 'center',
  },
  imdbWrap: {
    marginBottom: 12,
  },
  actions: {
    flexDirection: 'row',
    width: '100%',
    gap: 10,
  },
  playButton: {
    flex: 1,
    height: 40,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  playText: {
    color: '#000000',
    fontSize: 15,
    fontWeight: '700',
  },
  listButton: {
    flex: 1,
    height: 40,
    borderRadius: 4,
    backgroundColor: 'rgba(38,38,38,0.88)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  listText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
