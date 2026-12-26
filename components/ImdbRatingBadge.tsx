import { useImdbRating } from '@/hooks/useProviders';
import { Star } from 'lucide-react-native';
import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';

interface ImdbRatingBadgeProps {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  knownImdbId?: string | null;
  fallbackVoteAverage?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Displays the IMDb score badge (fetched via TMDB external_ids + Cinemeta)
 * with a clean TMDB star fallback when no IMDb rating is available.
 */
export function ImdbRatingBadge({
  tmdbId,
  mediaType,
  knownImdbId,
  fallbackVoteAverage,
  style,
}: ImdbRatingBadgeProps) {
  const { data } = useImdbRating(tmdbId, mediaType, knownImdbId);

  if (data?.rating) {
    return (
      <View style={[styles.row, style]} accessibilityLabel={`IMDb rating ${data.rating} out of 10`}>
        <View style={styles.imdbTag}>
          <Text style={styles.imdbTagText}>IMDb</Text>
        </View>
        <Text style={styles.scoreText}>
          {data.rating}
          <Text style={styles.outOfText}>/10</Text>
        </Text>
      </View>
    );
  }

  if (typeof fallbackVoteAverage === 'number' && fallbackVoteAverage > 0) {
    return (
      <View
        style={[styles.row, style]}
        accessibilityLabel={`Rating ${fallbackVoteAverage.toFixed(1)} out of 10`}
      >
        <Star size={12.5} color="#F5C518" fill="#F5C518" />
        <Text style={styles.fallbackScoreText}>{fallbackVoteAverage.toFixed(1)}</Text>
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 20,
  },
  imdbTag: {
    backgroundColor: '#F5C518',
    borderRadius: 3,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  imdbTagText: {
    color: '#000000',
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: -0.2,
  },
  scoreText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  outOfText: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '600',
  },
  fallbackScoreText: {
    color: '#E5E5E5',
    fontSize: 12.5,
    fontWeight: '600',
  },
});
