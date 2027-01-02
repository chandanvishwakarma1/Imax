import {
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import * as SplashScreen from 'expo-splash-screen';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

const MARK_BOX_W = 10;
const MARK_BOX_H = 35;

// Final lowercase "i" dimensions (never animated via width/height -> 0 layout passes)
const CAP_W = 9.5;
const CAP_H = 35;
const DOT_SIZE = 9;
const STEM_W = 8;
const STEM_H = 21;

const GLIDE_EASING = Easing.bezier(0.16, 1, 0.3, 1);
const MORPH_EASING = Easing.bezier(0.37, 0, 0.63, 1);

interface NetflixSplashOverlayProps {
  onFinish: () => void;
}

/**
 * UI-thread ~2.15s "imax" startup splash animation matching imax-cap-i-splash.webm:
 * Stage 1 (0–300ms): Capital "I" fades & scales smoothly 0.55 -> 1.45 (no harsh bounce), holds until 610ms.
 * Stage 2 (610–920ms): Splits into #84CC16 dot (gentle -2px bounce 680–960ms) + lowercase stem.
 * Stage 3 (1060–1590ms): "i" glides left (450ms expo-out, 1.45->1.0) as m, a, x rise at 1040/1135/1230ms.
 * Exit (2150ms): Smooth 400ms ease fade out into Home.
 */
export default function NetflixSplashOverlay({
  onFinish,
}: NetflixSplashOverlayProps) {
  const reduceMotion = useReducedMotion();
  const [fontsLoaded] = useFonts({
    PlusJakartaSans_800ExtraBold,
  });

  const [isReadyToAnimate, setIsReadyToAnimate] = useState(false);
  const didStartRef = useRef(false);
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

  const containerOpacity = useSharedValue(1);
  const glowOpacity = useSharedValue(0);
  const markOpacity = useSharedValue(0);
  const markScale = useSharedValue(0.55);
  const morphProgress = useSharedValue(0); // 0 = Capital "I", 1 = lowercase "i"
  const dotBounceY = useSharedValue(0);
  const centerOffsetX = useSharedValue(0);
  const slideToWordProgress = useSharedValue(0);

  const letterM = useSharedValue(0);
  const letterA = useSharedValue(0);
  const letterX = useSharedValue(0);

  const rowMeasuredRef = useRef(false);
  const layoutReadyRef = useRef(false);
  const rowOffsetRef = useRef(0);

  const tryActivate = useCallback(() => {
    if (didStartRef.current) return;
    if (!layoutReadyRef.current || !rowMeasuredRef.current) return;
    didStartRef.current = true;
    SplashScreen.hideAsync().catch(() => {});
    setIsReadyToAnimate(true);
  }, []);

  const handleRootLayout = useCallback(() => {
    layoutReadyRef.current = true;
    tryActivate();
  }, [tryActivate]);

  const handleWordmarkRowLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const rowWidth = e.nativeEvent.layout.width;
      if (rowWidth > MARK_BOX_W) {
        rowOffsetRef.current = (rowWidth - MARK_BOX_W) / 2;
        rowMeasuredRef.current = true;
        tryActivate();
      }
    },
    [tryActivate]
  );

  useEffect(() => {
    const t = setTimeout(() => {
      if (!didStartRef.current) {
        rowMeasuredRef.current = true;
        layoutReadyRef.current = true;
        tryActivate();
      }
    }, 120);
    return () => clearTimeout(t);
  }, [tryActivate]);

  useEffect(() => {
    if (!isReadyToAnimate) return;

    centerOffsetX.value = rowOffsetRef.current;
    const safetyTimer = setTimeout(completeOnce, 3000);

    if (reduceMotion) {
      markOpacity.value = 1;
      markScale.value = 1;
      morphProgress.value = 1;
      dotBounceY.value = 0;
      slideToWordProgress.value = 1;
      glowOpacity.value = 1;
      letterM.value = 1;
      letterA.value = 1;
      letterX.value = 1;
      containerOpacity.value = withDelay(
        300,
        withTiming(
          0,
          { duration: 280, easing: Easing.out(Easing.quad) },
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

    // Soft radial olive glow behind the mark, blooming slightly as wordmark locks
    glowOpacity.value = withSequence(
      withTiming(0.8, {
        duration: 560,
        easing: Easing.out(Easing.quad),
      }),
      withDelay(
        480,
        withTiming(1, {
          duration: 500,
          easing: Easing.inOut(Easing.quad),
        })
      )
    );

    // Stage 1 (0–300ms): Capital "I" fades & scales smoothly 0.55 -> 1.45 (matching video),
    // holds steady until 1060ms, then scales 1.45 -> 1.0 during Stage 3 glide
    markOpacity.value = withTiming(1, {
      duration: 180,
      easing: Easing.out(Easing.quad),
    });

    markScale.value = withSequence(
      withTiming(1.45, {
        duration: 300,
        easing: GLIDE_EASING,
      }),
      withDelay(
        760,
        withTiming(1.0, {
          duration: 450,
          easing: GLIDE_EASING,
        })
      )
    );

    // Stage 2 (610–920ms): Splits cleanly into #84CC16 dot + stem (exact video window 0.62s–0.92s)
    morphProgress.value = withDelay(
      610,
      withTiming(1, {
        duration: 310,
        easing: MORPH_EASING,
      })
    );

    // Subtle smooth micro-bounce on the dot as it separates and settles (680–960ms)
    dotBounceY.value = withDelay(
      680,
      withSequence(
        withTiming(-2.0, {
          duration: 130,
          easing: Easing.out(Easing.quad),
        }),
        withTiming(0, {
          duration: 170,
          easing: Easing.inOut(Easing.sin),
        })
      )
    );

    // Stage 3 (1060–1590ms): "i" glides left (450ms expo-out) while m, a, x rise (95ms stagger, 360ms each)
    slideToWordProgress.value = withDelay(
      1060,
      withTiming(1, {
        duration: 450,
        easing: GLIDE_EASING,
      })
    );

    letterM.value = withDelay(
      1040,
      withTiming(1, { duration: 360, easing: GLIDE_EASING })
    );
    letterA.value = withDelay(
      1135,
      withTiming(1, { duration: 360, easing: GLIDE_EASING })
    );
    letterX.value = withDelay(
      1230,
      withTiming(1, { duration: 360, easing: GLIDE_EASING })
    );

    // Exit (2150ms): Smooth 400ms ease fade out into Home
    containerOpacity.value = withDelay(
      2150,
      withTiming(
        0,
        { duration: 400, easing: Easing.out(Easing.cubic) },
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
    centerOffsetX,
    completeOnce,
    containerOpacity,
    dotBounceY,
    glowOpacity,
    isReadyToAnimate,
    letterA,
    letterM,
    letterX,
    markOpacity,
    markScale,
    morphProgress,
    reduceMotion,
    slideToWordProgress,
  ]);

  const containerStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
  }));

  const glowStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
    transform: [{ scale: 0.85 + glowOpacity.value * 0.15 }],
  }));

  const markContainerStyle = useAnimatedStyle(() => ({
    opacity: markOpacity.value,
    transform: [
      { translateX: (1 - slideToWordProgress.value) * centerOffsetX.value },
      { scale: markScale.value },
    ],
  }));

  // Single seamless Capital "I" visible until split begins (0 -> 0.18)
  const solidCapStyle = useAnimatedStyle(() => ({
    opacity: interpolate(morphProgress.value, [0, 0.18], [1, 0], 'clamp'),
  }));

  const dotGlowStyle = useAnimatedStyle(() => ({
    opacity: interpolate(morphProgress.value, [0.15, 1], [0, 1], 'clamp'),
    transform: [
      { translateY: dotBounceY.value },
      { scale: 0.65 + morphProgress.value * 0.35 },
    ],
  }));

  // Pure transform-only morph for the dot (9x9 final): lifts from inside top of "I" + micro-bounce
  const dotTransformStyle = useAnimatedStyle(() => {
    const p = morphProgress.value;
    const translateY = (1 - p) * 3 + dotBounceY.value;
    const scaleX = 1 + (1 - p) * (CAP_W / DOT_SIZE - 1);
    const scaleY = 1 + (1 - p) * 0.25;
    return {
      opacity: p > 0.01 ? 1 : 0,
      transform: [{ translateY }, { scaleX }, { scaleY }],
    };
  });

  // White-to-olive crossfade using pure GPU opacity (zero backgroundColor layout/paint churn)
  const dotWhiteCoverStyle = useAnimatedStyle(() => ({
    opacity: interpolate(morphProgress.value, [0.12, 0.88], [1, 0], 'clamp'),
  }));

  // Pure transform-only morph for the stem (8x21 final), bottom-anchored via translateY offset
  const stemTransformStyle = useAnimatedStyle(() => {
    const p = morphProgress.value;
    const scaleX = 1 + (1 - p) * (CAP_W / STEM_W - 1);
    const scaleY = 1 + (1 - p) * (24 / STEM_H - 1);
    const anchorOffsetY = -((STEM_H * (scaleY - 1)) / 2);
    return {
      opacity: p > 0.01 ? 1 : 0,
      transform: [{ translateY: anchorOffsetY }, { scaleX }, { scaleY }],
    };
  });

  const mStyle = useAnimatedStyle(() => {
    const t = letterM.value;
    return {
      opacity: interpolate(t, [0, 0.3, 1], [0, 0.55, 1], 'clamp'),
      transform: [{ translateY: (1 - t) * 9 }, { scale: 0.96 + t * 0.04 }],
    };
  });

  const aStyle = useAnimatedStyle(() => {
    const t = letterA.value;
    return {
      opacity: interpolate(t, [0, 0.3, 1], [0, 0.55, 1], 'clamp'),
      transform: [{ translateY: (1 - t) * 9 }, { scale: 0.96 + t * 0.04 }],
    };
  });

  const xStyle = useAnimatedStyle(() => {
    const t = letterX.value;
    return {
      opacity: interpolate(t, [0, 0.3, 1], [0, 0.55, 1], 'clamp'),
      transform: [{ translateY: (1 - t) * 9 }, { scale: 0.96 + t * 0.04 }],
    };
  });

  const wordmarkFont = fontsLoaded ? 'PlusJakartaSans_800ExtraBold' : undefined;

  return (
    <View onLayout={handleRootLayout} pointerEvents="none" style={styles.overlay}>
      <Animated.View style={[styles.backdrop, containerStyle]}>
        {/* Soft radial olive glow centered behind the mark */}
        <Animated.View style={[styles.radialGlowWrap, glowStyle]}>
          <Svg width={360} height={360} viewBox="0 0 360 360">
            <Defs>
              <RadialGradient id="oliveGlow" cx="50%" cy="50%" r="50%">
                <Stop offset="0%" stopColor="#65A30D" stopOpacity="0.18" />
                <Stop offset="50%" stopColor="#65A30D" stopOpacity="0.06" />
                <Stop offset="100%" stopColor="#090A07" stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="360" height="360" fill="url(#oliveGlow)" />
          </Svg>
        </Animated.View>

        <View onLayout={handleWordmarkRowLayout} style={styles.wordmarkRow}>
          {/* Morphing "I" -> "i" that becomes the "i" of "imax" */}
          <Animated.View style={[styles.markBox, markContainerStyle]}>
            {/* Very faint radial dot glow */}
            <Animated.View style={[styles.dotGlowWrap, dotGlowStyle]}>
              <Svg width={22} height={22} viewBox="0 0 22 22">
                <Defs>
                  <RadialGradient id="dotGlow" cx="50%" cy="50%" r="50%">
                    <Stop offset="0%" stopColor="#84CC16" stopOpacity="0.18" />
                    <Stop offset="45%" stopColor="#65A30D" stopOpacity="0.05" />
                    <Stop offset="100%" stopColor="#65A30D" stopOpacity="0" />
                  </RadialGradient>
                </Defs>
                <Rect x="0" y="0" width="22" height="22" fill="url(#dotGlow)" />
              </Svg>
            </Animated.View>

            <Animated.View style={[styles.dotBase, dotTransformStyle]}>
              <Animated.View style={[styles.dotWhiteCover, dotWhiteCoverStyle]} />
            </Animated.View>
            <Animated.View style={[styles.stemBase, stemTransformStyle]} />
            <Animated.View style={[styles.solidCap, solidCapStyle]} />
          </Animated.View>

          <View style={styles.lettersRow}>
            <Animated.Text
              style={[
                styles.wordmarkLetter,
                wordmarkFont ? { fontFamily: wordmarkFont } : null,
                mStyle,
              ]}
            >
              m
            </Animated.Text>
            <Animated.Text
              style={[
                styles.wordmarkLetter,
                wordmarkFont ? { fontFamily: wordmarkFont } : null,
                aStyle,
              ]}
            >
              a
            </Animated.Text>
            <Animated.Text
              style={[
                styles.wordmarkLetter,
                wordmarkFont ? { fontFamily: wordmarkFont } : null,
                xStyle,
              ]}
            >
              x
            </Animated.Text>
          </View>
        </View>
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
    backgroundColor: '#090A07',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radialGlowWrap: {
    position: 'absolute',
    width: 360,
    height: 360,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  markBox: {
    width: MARK_BOX_W,
    height: MARK_BOX_H,
    alignItems: 'center',
    marginBottom: 6.5,
    marginRight: 9,
  },
  solidCap: {
    position: 'absolute',
    top: 0,
    width: CAP_W,
    height: CAP_H,
    borderRadius: 3.5,
    backgroundColor: '#F7F8F3',
  },
  dotGlowWrap: {
    position: 'absolute',
    top: -6.5,
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotBase: {
    position: 'absolute',
    top: 0,
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
    backgroundColor: '#84CC16',
  },
  dotWhiteCover: {
    ...StyleSheet.absoluteFill,
    borderRadius: DOT_SIZE / 2,
    backgroundColor: '#F7F8F3',
  },
  stemBase: {
    position: 'absolute',
    bottom: 0,
    width: STEM_W,
    height: STEM_H,
    borderRadius: 3.6,
    backgroundColor: '#F7F8F3',
  },
  lettersRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  wordmarkLetter: {
    color: '#F7F8F3',
    fontSize: 48,
    fontWeight: '800',
    letterSpacing: -2.4,
    lineHeight: 54,
    includeFontPadding: false,
  },
});
