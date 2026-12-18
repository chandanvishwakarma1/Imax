import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

interface NetflixRibbonProps {
  width?: number;
  height?: number;
}

/** Crisp SVG Netflix folded-ribbon "N" monogram */
export const NetflixRibbon = React.memo(function NetflixRibbon({
  width = 22,
  height = 38,
}: NetflixRibbonProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 110 196" fill="none">
      {/* Left vertical bar */}
      <Path d="M0 0H36V196C24 193.5 12 192.5 0 193V0Z" fill="#B1060F" />
      {/* Right vertical bar */}
      <Path d="M74 0H110V193C98 192.5 86 193.5 74 196V0Z" fill="#B1060F" />
      {/* Diagonal ribbon */}
      <Path d="M0 0H36L110 193C97.5 192 85.5 193 74 196L0 0Z" fill="#E50914" />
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
      <NetflixRibbon width={isSmall ? 10 : 12} height={isSmall ? 17 : 21} />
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
    gap: 6,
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
