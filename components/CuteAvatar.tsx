import { Image } from 'expo-image';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

interface CuteAvatarProps {
  size?: number;
  avatarUrl?: string;
  showBorder?: boolean;
}

/**
 * Displays the user's selected DiceBear avatar if set, with a cute olive-themed
 * cinema mascot SVG fallback.
 */
export const CuteAvatar = React.memo(function CuteAvatar({
  size = 76,
  avatarUrl,
  showBorder = true,
}: CuteAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(avatarUrl && avatarUrl !== failedUrl);

  return (
    <View
      style={[
        styles.wrap,
        !showBorder && styles.noBorder,
        { width: size, height: size, borderRadius: size / 2 },
      ]}
    >
      {showImage ? (
        <Image
          source={{ uri: avatarUrl }}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          contentFit="cover"
          cachePolicy="memory-disk"
          recyclingKey={avatarUrl}
          onError={() => setFailedUrl(avatarUrl ?? null)}
        />
      ) : (
        <Svg width={size} height={size} viewBox="0 0 80 80" fill="none">
          <Defs>
            <RadialGradient id="avatarGlow" cx="50%" cy="42%" r="55%">
              <Stop offset="0%" stopColor="#84CC16" stopOpacity="0.28" />
              <Stop offset="70%" stopColor="#65A30D" stopOpacity="0.08" />
              <Stop offset="100%" stopColor="#0E100A" stopOpacity="0" />
            </RadialGradient>
          </Defs>

          <Rect x="0" y="0" width="80" height="80" rx="40" fill="#13170D" />
          <Rect x="0" y="0" width="80" height="80" rx="40" fill="url(#avatarGlow)" />

          <Path d="M19 30 C16 17, 26 14, 32 23 Z" fill="#65A30D" />
          <Path d="M61 30 C64 17, 54 14, 48 23 Z" fill="#65A30D" />
          <Path d="M21 28 C20 20, 26 19, 30 24 Z" fill="#A3E635" opacity="0.7" />
          <Path d="M59 28 C60 20, 54 19, 50 24 Z" fill="#A3E635" opacity="0.7" />

          <Ellipse cx="40" cy="45" rx="22" ry="20" fill="#F7F8F3" />

          <Ellipse cx="26.5" cy="48.5" rx="3.4" ry="2" fill="#84CC16" opacity="0.35" />
          <Ellipse cx="53.5" cy="48.5" rx="3.4" ry="2" fill="#84CC16" opacity="0.35" />

          <Circle cx="31.5" cy="43" r="3.4" fill="#14170E" />
          <Circle cx="48.5" cy="43" r="3.4" fill="#14170E" />
          <Circle cx="30.5" cy="41.8" r="1.15" fill="#FFFFFF" />
          <Circle cx="47.5" cy="41.8" r="1.15" fill="#FFFFFF" />

          <Path
            d="M36 49.5 Q40 53.5 44 49.5"
            stroke="#14170E"
            strokeWidth="2.1"
            strokeLinecap="round"
            fill="none"
          />

          <Circle cx="40" cy="31" r="2.6" fill="#84CC16" />
        </Svg>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(132, 204, 22, 0.45)',
    backgroundColor: '#13170D',
  },
  noBorder: {
    borderWidth: 0,
  },
});
