import * as SplashScreen from 'expo-splash-screen';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

const N_WIDTH = 88;
const N_HEIGHT = 157;
const DIAG_DX = (74 / 110) * N_WIDTH;
const DIAG_DY = N_HEIGHT;

interface NetflixSplashOverlayProps {
  onFinish: () => void;
}

/**
 * UI-thread Netflix folded-ribbon "N" startup animation.
 * Animates only native transform and opacity on pre-rasterized hardware layers
 * for consistent 60fps performance during app cold launch.
 */
export default function NetflixSplashOverlay({
  onFinish,
}: NetflixSplashOverlayProps) {
  const reduceMotion = useReducedMotion();
  const [isReadyToAnimate, setIsReadyToAnimate] = useState(false);

  const didLayoutRef = useRef(false);
  const didCompleteRef = useRef(false);
  const onFinishRef = useRef(onFinish);

  useEffect(() => {
    onFinishRef.current = onFinish;
  }, [onFinish]);

  const completeOnce = useCallback(() => {
    if (didCompleteRef.current) return;
    didCompleteRef.current = true;
    SplashScreen.hideAsync().catch(() => {});
    onFinishRef.current();
  }, []);

  const leftProgress = useSharedValue(0);
  const diagProgress = useSharedValue(0);
  const rightProgress = useSharedValue(0);
  const baseGhostOpacity = useSharedValue(0.6);
  const glowOpacity = useSharedValue(0);
  const stageScale = useSharedValue(1);
  const containerOpacity = useSharedValue(1);

  const handleLayout = useCallback(() => {
    if (didLayoutRef.current) return;
    didLayoutRef.current = true;
    SplashScreen.hideAsync().catch(() => {});
    setIsReadyToAnimate(true);
  }, []);

  useEffect(() => {
    if (!isReadyToAnimate) return;

    const safetyTimer = setTimeout(completeOnce, 1850);

    if (reduceMotion) {
      leftProgress.value = 1;
      diagProgress.value = 1;
      rightProgress.value = 1;
      baseGhostOpacity.value = 0;
      containerOpacity.value = withDelay(
        180,
        withTiming(
          0,
          { duration: 220, easing: Easing.out(Easing.quad) },
          (finished) => {
            'worklet';
            if (finished) {
              scheduleOnRN(completeOnce);
            }
          }
        )
      );
      return () => clearTimeout(safetyTimer);
    }

    baseGhostOpacity.value = withDelay(
      100,
      withTiming(0, { duration: 340, easing: Easing.out(Easing.quad) })
    );

    leftProgress.value = withTiming(1, {
      duration: 240,
      easing: Easing.out(Easing.cubic),
    });

    diagProgress.value = withDelay(
      150,
      withTiming(1, {
        duration: 280,
        easing: Easing.inOut(Easing.cubic),
      })
    );

    rightProgress.value = withDelay(
      310,
      withTiming(1, {
        duration: 240,
        easing: Easing.out(Easing.cubic),
      })
    );

    glowOpacity.value = withDelay(
      420,
      withSequence(
        withTiming(0.32, { duration: 260, easing: Easing.out(Easing.quad) }),
        withTiming(0, { duration: 360, easing: Easing.in(Easing.quad) })
      )
    );

    stageScale.value = withDelay(
      480,
      withSequence(
        withTiming(1.06, { duration: 220, easing: Easing.out(Easing.cubic) }),
        withTiming(2.3, { duration: 380, easing: Easing.in(Easing.cubic) })
      )
    );

    containerOpacity.value = withDelay(
      740,
      withTiming(
        0,
        { duration: 360, easing: Easing.out(Easing.quad) },
        (finished) => {
          'worklet';
          if (finished) {
            scheduleOnRN(completeOnce);
          }
        }
      )
    );

    return () => clearTimeout(safetyTimer);
  }, [
    baseGhostOpacity,
    completeOnce,
    containerOpacity,
    diagProgress,
    glowOpacity,
    isReadyToAnimate,
    leftProgress,
    reduceMotion,
    rightProgress,
    stageScale,
  ]);

  const containerStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
  }));

  const stageStyle = useAnimatedStyle(() => ({
    transform: [{ scale: stageScale.value }],
  }));

  const baseGhostStyle = useAnimatedStyle(() => ({
    opacity: baseGhostOpacity.value,
  }));

  const glowStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
    transform: [{ scale: 0.85 + glowOpacity.value * 0.8 }],
  }));

  const leftBarStyle = useAnimatedStyle(() => ({
    opacity: leftProgress.value > 0.01 ? 1 : 0,
    transform: [{ translateY: (1 - leftProgress.value) * N_HEIGHT }],
  }));

  const rightBarStyle = useAnimatedStyle(() => ({
    opacity: rightProgress.value > 0.01 ? 1 : 0,
    transform: [{ translateY: (1 - rightProgress.value) * N_HEIGHT }],
  }));

  const diagonalStyle = useAnimatedStyle(() => {
    const t = diagProgress.value - 1;
    return {
      opacity: diagProgress.value > 0.01 ? 1 : 0,
      transform: [{ translateX: t * DIAG_DX }, { translateY: t * DIAG_DY }],
    };
  });

  return (
    <View onLayout={handleLayout} pointerEvents="none" style={styles.overlay}>
      <Animated.View style={[styles.backdrop, containerStyle]}>
        <Animated.View style={[styles.glowOuter, glowStyle]} />
        <Animated.View style={[styles.glowInner, glowStyle]} />

        <Animated.View style={[styles.stage, stageStyle]}>
          <Animated.View
            renderToHardwareTextureAndroid
            style={[styles.layer, baseGhostStyle]}
          >
            <Svg width={N_WIDTH} height={N_HEIGHT} viewBox="0 0 110 196" fill="none">
              <Path d="M0 0H36V196C24 193.5 12 192.5 0 193V0Z" fill="#2A0306" />
              <Path d="M74 0H110V193C98 192.5 86 193.5 74 196V0Z" fill="#2A0306" />
              <Path
                d="M0 0H36L110 193C97.5 192 85.5 193 74 196L0 0Z"
                fill="#3B0408"
              />
            </Svg>
          </Animated.View>

          <View style={styles.clipBox}>
            <Animated.View
              renderToHardwareTextureAndroid
              style={[styles.layer, leftBarStyle]}
            >
              <Svg width={N_WIDTH} height={N_HEIGHT} viewBox="0 0 110 196" fill="none">
                <Path d="M0 0H36V196C24 193.5 12 192.5 0 193V0Z" fill="#B1060F" />
              </Svg>
            </Animated.View>
          </View>

          <View style={styles.clipBox}>
            <Animated.View
              renderToHardwareTextureAndroid
              style={[styles.layer, rightBarStyle]}
            >
              <Svg width={N_WIDTH} height={N_HEIGHT} viewBox="0 0 110 196" fill="none">
                <Path d="M74 0H110V193C98 192.5 86 193.5 74 196V0Z" fill="#B1060F" />
              </Svg>
            </Animated.View>
          </View>

          <View style={styles.clipBox}>
            <Animated.View
              renderToHardwareTextureAndroid
              style={[styles.layer, diagonalStyle]}
            >
              <Svg width={N_WIDTH} height={N_HEIGHT} viewBox="0 0 110 196" fill="none">
                <Path
                  d="M0 0H36L110 193C97.5 192 85.5 193 74 196L0 0Z"
                  fill="#E50914"
                />
              </Svg>
            </Animated.View>
          </View>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 9999,
    elevation: 9999,
  },
  backdrop: {
    flex: 1,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glowOuter: {
    position: 'absolute',
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(229, 9, 20, 0.14)',
  },
  glowInner: {
    position: 'absolute',
    width: 148,
    height: 148,
    borderRadius: 74,
    backgroundColor: 'rgba(229, 9, 20, 0.22)',
  },
  stage: {
    width: N_WIDTH,
    height: N_HEIGHT,
  },
  clipBox: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
  },
  layer: {
    width: N_WIDTH,
    height: N_HEIGHT,
  },
});
