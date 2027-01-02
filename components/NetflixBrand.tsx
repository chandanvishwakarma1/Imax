import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';

interface NetflixRibbonProps {
  width?: number;
  height?: number;
}

/** Crisp SVG "imax" lowercase "i" monogram with #84CC16 olive dot & #F7F8F3 stem */
export const NetflixRibbon = React.memo(function NetflixRibbon({
  width = 16,
  height = 38,
}: NetflixRibbonProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 16 38" fill="none">
      <Circle cx="8" cy="6.25" r="4.5" fill="#84CC16" />
      <Rect x="4.1" y="15.2" width="7.8" height="20.8" rx="3.5" fill="#F7F8F3" />
    </Svg>
  );
});

interface NetflixOriginalTagProps {
  mediaType: 'movie' | 'tv';
  size?: 'sm' | 'md';
}

export const NetflixOriginalTag = React.memo(function NetflixOriginalTag({
  mediaType,
  size = 'md',
}: NetflixOriginalTagProps) {
  const isSmall = size === 'sm';
  return (
    <View style={styles.tagRow}>
      <NetflixRibbon width={isSmall ? 9 : 11} height={isSmall ? 18 : 22} />
      <Text style={[styles.tagLabel, isSmall && styles.tagLabelSmall]}>
        {mediaType === 'tv' ? 'S E R I E S' : 'F I L M'}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  tagLabel: {
    color: '#D4D4D4',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2.2,
  },
  tagLabelSmall: {
    fontSize: 10,
    letterSpacing: 1.8,
  },
});
