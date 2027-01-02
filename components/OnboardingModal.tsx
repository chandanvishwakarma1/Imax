import { CuteAvatar } from '@/components/CuteAvatar';
import {
  AvatarOption,
  GENERAL_AVATAR_STYLES,
  getAvatarsForStyle,
  getDefaultJonnaAvatar,
  getJonnaAvatarsForGender,
  UserGender,
} from '@/utils/dicebear';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronLeft, Mars, Venus } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Dimensions,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

const { height: SCREEN_HEIGHT } = Dimensions.get('screen');

const MARQUEE_CARD_W = 100;
const MARQUEE_CARD_H = 144;
const MARQUEE_GAP = 10;

const MARQUEE_ROWS: readonly (readonly string[])[] = [
  [
    'https://image.tmdb.org/t/p/w342/8cdWjvZQUExUUTzyp4t6EDMubfO.jpg',
    'https://image.tmdb.org/t/p/w342/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    'https://image.tmdb.org/t/p/w342/vpnVM9B6NMmQpWeZvzLvDESb2QY.jpg',
    'https://image.tmdb.org/t/p/w342/qhb1qOilapbapxWQn9jtRCMwXJF.jpg',
    'https://image.tmdb.org/t/p/w342/kDp1vUBnMpe8ak4rjgl3cLELqjU.jpg',
    'https://image.tmdb.org/t/p/w342/gKkl37BQuKTanygYQG1pyYgLVgf.jpg',
  ],
  [
    'https://image.tmdb.org/t/p/w342/sh7Rg8Er3tFcN9BpKIPOMvALgZd.jpg',
    'https://image.tmdb.org/t/p/w342/dDlEmu3EZ0Pgg93K2SVNLCjCSvE.jpg',
    'https://image.tmdb.org/t/p/w342/a47JQFl9L7VDa79tEvnTOJe0rPa.jpg',
    'https://image.tmdb.org/t/p/w342/3bhkrj58Vtu7enYsRolD1fZdja1.jpg',
    'https://image.tmdb.org/t/p/w342/qJ2tW6WMUDux911r6m7haRef0WH.jpg',
    'https://image.tmdb.org/t/p/w342/A6mxBwvvv63JXZm3xXKv4SugE0L.jpg',
  ],
  [
    'https://image.tmdb.org/t/p/w342/eX1wf1DLKCIQmVM66kpKWcjYojA.jpg',
    'https://image.tmdb.org/t/p/w342/kqeKlSd7o9BCbTraZsDnksRSfxm.jpg',
    'https://image.tmdb.org/t/p/w342/lbg43t7mslXskfuWpLeMz1NEQGR.jpg',
    'https://image.tmdb.org/t/p/w342/Aan9h4TRapgXeqi4IQLfZZ2Hpyv.jpg',
    'https://image.tmdb.org/t/p/w342/bD80ugDX7krshLcWxnqRYCOQPoo.jpg',
    'https://image.tmdb.org/t/p/w342/bxLr3VzoSq0G4CSWUCnZBNS8Eeh.jpg',
  ],
  [
    'https://image.tmdb.org/t/p/w342/t6HIqrRAclMCA60NsSmeqe9RmNV.jpg',
    'https://image.tmdb.org/t/p/w342/r2J02Z2OpNTctfOSN1Ydgii51I3.jpg',
    'https://image.tmdb.org/t/p/w342/fiVW06jE7z9YnO4trhaMEdclSiC.jpg',
    'https://image.tmdb.org/t/p/w342/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg',
    'https://image.tmdb.org/t/p/w342/iuFNMS8U5cb6xfzi51Dbkovj7vM.jpg',
    'https://image.tmdb.org/t/p/w342/qNBAXBIQlnOThrVvA6mA2B5ggV6.jpg',
  ],
  [
    'https://image.tmdb.org/t/p/w342/vZloFAK7NmvMGKE7VkF5UHaz0I.jpg',
    'https://image.tmdb.org/t/p/w342/A4j8S6moJS2zNtRR8oWF08gRnL5.jpg',
    'https://image.tmdb.org/t/p/w342/kXfqcdQKsToO0OUXHcrrNCHDBzO.jpg',
    'https://image.tmdb.org/t/p/w342/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg',
    'https://image.tmdb.org/t/p/w342/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg',
    'https://image.tmdb.org/t/p/w342/u3bZgnGQ9T01sWNhyveQz0wH0Hl.jpg',
  ],
];

function MarqueePosterRow({
  posters,
  direction,
  durationMs,
}: {
  posters: readonly string[];
  direction: 'left' | 'right';
  durationMs: number;
}) {
  const cycleWidth = posters.length * (MARQUEE_CARD_W + MARQUEE_GAP);
  const translateX = useSharedValue(direction === 'left' ? 0 : -cycleWidth);

  useEffect(() => {
    translateX.value = direction === 'left' ? 0 : -cycleWidth;
    translateX.value = withRepeat(
      withTiming(direction === 'left' ? -cycleWidth : 0, {
        duration: durationMs,
        easing: Easing.linear,
      }),
      -1,
      false
    );
  }, [cycleWidth, direction, durationMs, translateX]);

  const rowAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const doubled = useMemo(() => [...posters, ...posters], [posters]);

  return (
    <View style={styles.marqueeRowClip}>
      <Animated.View style={[styles.marqueeTrack, rowAnimStyle]}>
        {doubled.map((uri, idx) => (
          <View key={`${idx}-${uri}`} style={styles.marqueeCard}>
            <Image
              source={{ uri }}
              style={styles.marqueeImg}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={uri}
            />
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

const AvatarTile = React.memo(function AvatarTile({
  url,
  selected,
  onSelect,
}: {
  url: string;
  selected: boolean;
  onSelect: (url: string) => void;
}) {
  return (
    <TouchableOpacity
      activeOpacity={0.78}
      delayPressIn={0}
      pressRetentionOffset={{ top: 18, bottom: 18, left: 18, right: 18 }}
      onPress={() => onSelect(url)}
      style={[styles.avatarTile, selected && styles.avatarTileSelected]}
    >
      <Image
        source={{ uri: url }}
        style={styles.avatarImg}
        contentFit="cover"
        cachePolicy="memory-disk"
        recyclingKey={url}
      />
    </TouchableOpacity>
  );
});

const AvatarStyleCard = React.memo(function AvatarStyleCard({
  label,
  items,
  selectedUrl,
  onSelect,
}: {
  label: string;
  items: AvatarOption[];
  selectedUrl: string;
  onSelect: (url: string) => void;
}) {
  const columns = useMemo(() => {
    const cols: [AvatarOption, AvatarOption | undefined][] = [];
    for (let i = 0; i < items.length; i += 2) {
      cols.push([items[i], items[i + 1]]);
    }
    return cols;
  }, [items]);

  return (
    <View style={styles.styleBox}>
      <Text style={styles.styleBoxTitle}>{label}</Text>
      <View style={styles.styleHorizontalWrap}>
        <ScrollView
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          contentContainerStyle={styles.styleHorizontalContent}
        >
          {columns.map(([topItem, bottomItem], colIdx) => (
            <View key={colIdx} style={styles.avatarColumn}>
              <AvatarTile
                url={topItem.url}
                selected={selectedUrl === topItem.url}
                onSelect={onSelect}
              />
              {bottomItem ? (
                <AvatarTile
                  url={bottomItem.url}
                  selected={selectedUrl === bottomItem.url}
                  onSelect={onSelect}
                />
              ) : null}
            </View>
          ))}
        </ScrollView>
        {Platform.OS === 'ios' && (
          <LinearGradient
            pointerEvents="none"
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            colors={['rgba(14, 16, 10, 0)', '#0E100A']}
            style={styles.styleHorizontalFadeRight}
          />
        )}
      </View>
    </View>
  );
});

interface OnboardingModalProps {
  visible: boolean;
  initialStep?: number;
  initialName?: string;
  initialGender?: UserGender;
  initialAvatarUrl?: string;
  isEditing?: boolean;
  onComplete: (profile: {
    name: string;
    gender: UserGender;
    avatarUrl: string;
  }) => void;
  onClose?: () => void;
}

const MOOD_CHIPS = [
  'Sci-Fi & Action',
  'Bollywood Hits',
  'K-Drama',
  'Late-Night Anime',
  'Cartoons',
  '4K Originals',
] as const;

const TOTAL_STEPS = 6;

export default function OnboardingModal({
  visible,
  initialStep = 0,
  initialName = '',
  initialGender = 'female',
  initialAvatarUrl = '',
  isEditing = false,
  onComplete,
  onClose,
}: OnboardingModalProps) {
  const insets = useSafeAreaInsets();
  const normalizedInitialGender: UserGender =
    initialGender === 'male' ? 'male' : 'female';

  const [step, setStep] = useState<number>(initialStep);
  const [selectedMood, setSelectedMood] = useState<string>('Sci-Fi & Action');
  const [nameInput, setNameInput] = useState(initialName);
  const [isNameFocused, setIsNameFocused] = useState(false);
  const [gender, setGender] = useState<UserGender>(normalizedInitialGender);
  const [selectedAvatarUrl, setSelectedAvatarUrl] = useState<string>(
    initialAvatarUrl || getDefaultJonnaAvatar(normalizedInitialGender).url
  );

  const jonnaAvatars = useMemo(
    () => getJonnaAvatarsForGender(gender),
    [gender]
  );
  const generalStyleSections = useMemo(
    () =>
      GENERAL_AVATAR_STYLES.map((meta) => ({
        key: meta.style,
        label: meta.label,
        items: getAvatarsForStyle(meta.style),
      })),
    []
  );
  const avatarSections = useMemo(
    () => [
      { key: 'jonna', label: 'Jonna', items: jonnaAvatars },
      ...generalStyleSections,
    ],
    [jonnaAvatars, generalStyleSections]
  );

  const handleSelectGenderAndContinue = (nextGender: UserGender) => {
    setGender(nextGender);
    const isCurrentlyGeneral = generalStyleSections.some((sec) =>
      sec.items.some((a) => a.url === selectedAvatarUrl)
    );
    if (!isCurrentlyGeneral) {
      setSelectedAvatarUrl(getDefaultJonnaAvatar(nextGender).url);
    }
    setStep(4);
  };

  const handleContinueFromGender = () => {
    const validJonna = jonnaAvatars.some((a) => a.url === selectedAvatarUrl);
    const validGeneral = generalStyleSections.some((sec) =>
      sec.items.some((a) => a.url === selectedAvatarUrl)
    );
    if (!validJonna && !validGeneral) {
      setSelectedAvatarUrl(getDefaultJonnaAvatar(gender).url);
    }
    setStep(4);
  };

  const handleSkip = () => {
    if (isEditing && onClose) {
      onClose();
      return;
    }
    onComplete({
      name: nameInput.trim(),
      gender,
      avatarUrl: selectedAvatarUrl || getDefaultJonnaAvatar(gender).url,
    });
  };

  const handleFinish = () => {
    onComplete({
      name: nameInput.trim(),
      gender,
      avatarUrl: selectedAvatarUrl || getDefaultJonnaAvatar(gender).url,
    });
  };

  const handleSelectAvatar = useCallback((url: string) => {
    setSelectedAvatarUrl(url);
  }, []);

  const progressRatio = isEditing
    ? Math.max(0.25, Math.min(1, (step - 1) / 3))
    : Math.max(0.16, Math.min(1, step / (TOTAL_STEPS - 1)));

  const progressAnim = useSharedValue(progressRatio);
  useEffect(() => {
    progressAnim.value = withTiming(progressRatio, {
      duration: 280,
      easing: Easing.out(Easing.cubic),
    });
  }, [progressAnim, progressRatio]);

  const progressFillStyle = useAnimatedStyle(() => ({
    width: `${Math.round(progressAnim.value * 100)}%`,
  }));

  const displayWelcomeName = nameInput.trim() || 'Friend';

  return (
    <Modal
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={isEditing ? onClose : undefined}
    >
      <View
        style={[
          styles.screen,
          {
            paddingTop: Math.max(18, insets.top + 8),
            paddingBottom: Math.max(20, insets.bottom + 12),
          },
        ]}
      >
        {/* Ambient radial olive glow */}
        <View pointerEvents="none" style={styles.ambientGlow}>
          <Svg width="100%" height="100%" viewBox="0 0 400 400">
            <Defs>
              <RadialGradient id="onboardGlow" cx="50%" cy="42%" r="55%">
                <Stop offset="0%" stopColor="#65A30D" stopOpacity="0.16" />
                <Stop offset="55%" stopColor="#65A30D" stopOpacity="0.05" />
                <Stop offset="100%" stopColor="#090A07" stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="400" height="400" fill="url(#onboardGlow)" />
          </Svg>
        </View>

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.flexOne}
        >
          {/* Top navigation bar for Steps >= 1 */}
          {step > 0 && (
            <View style={styles.topBar}>
              <Pressable
                onPress={() =>
                  setStep((s) => Math.max(isEditing ? 2 : 0, s - 1))
                }
                hitSlop={10}
                style={({ pressed }) => [
                  styles.backCircle,
                  pressed && { opacity: 0.72 },
                ]}
              >
                <ChevronLeft size={18} color="#F7F8F3" />
              </Pressable>

              <View style={styles.progressTrack}>
                <Animated.View style={[styles.progressFill, progressFillStyle]} />
              </View>

              {step < TOTAL_STEPS - 1 ? (
                <Pressable onPress={handleSkip} hitSlop={10}>
                  <Text style={styles.skipHeaderText}>
                    {isEditing ? 'Close' : 'Skip'}
                  </Text>
                </Pressable>
              ) : (
                <View style={styles.skipPlaceholder} />
              )}
            </View>
          )}

          {/* STEP 0: Intro Slide 1 */}
          {step === 0 && (
            <View style={styles.slideContainer}>
              <View style={styles.marqueeWallWrap}>
                <MarqueePosterRow
                  posters={MARQUEE_ROWS[0]}
                  direction="left"
                  durationMs={26000}
                />
                <MarqueePosterRow
                  posters={MARQUEE_ROWS[1]}
                  direction="right"
                  durationMs={29000}
                />
                <MarqueePosterRow
                  posters={MARQUEE_ROWS[2]}
                  direction="left"
                  durationMs={25000}
                />
                <MarqueePosterRow
                  posters={MARQUEE_ROWS[3]}
                  direction="right"
                  durationMs={28000}
                />
                <MarqueePosterRow
                  posters={MARQUEE_ROWS[4]}
                  direction="left"
                  durationMs={30000}
                />
                <LinearGradient
                  pointerEvents="none"
                  colors={[
                    '#090A07',
                    'rgba(9, 10, 7, 0.85)',
                    'rgba(9, 10, 7, 0)',
                    'rgba(9, 10, 7, 0)',
                    'rgba(9, 10, 7, 0.82)',
                    '#090A07',
                  ]}
                  locations={[0, 0.09, 0.27, 0.65, 0.87, 0.98]}
                  style={StyleSheet.absoluteFill}
                />
              </View>

              <View style={[styles.bottomCopyBlock, styles.introBottomCopyBlock]}>
                <Text style={styles.eyebrow}>STREAM WITHOUT BORDERS</Text>
                <Text style={[styles.heroTitle, styles.heroTitleLarge]}>
                  One app. Endless worlds.
                </Text>
                <Text style={styles.heroSubtitle}>
                  Hollywood, Bollywood, K-Drama, Anime and Cartoons
                </Text>

                <Pressable
                  onPress={() => setStep(1)}
                  style={({ pressed }) => [
                    styles.primaryCta,
                    pressed && styles.primaryCtaPressed,
                  ]}
                >
                  <Text style={styles.primaryCtaText}>Continue</Text>
                </Pressable>
              </View>
            </View>
          )}

          {/* STEP 1: Intro Slide 2 (Mood Chips) */}
          {step === 1 && (
            <View style={styles.slideContainer}>
              <View style={styles.slideHeroArea}>
                <View style={styles.moodCluster}>
                  {MOOD_CHIPS.map((chip) => {
                    const active = selectedMood === chip;
                    return (
                      <Pressable
                        key={chip}
                        onPress={() => setSelectedMood(chip)}
                        style={[
                          styles.moodPill,
                          active && styles.moodPillActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.moodPillText,
                            active && styles.moodPillTextActive,
                          ]}
                        >
                          {chip}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.bottomCopyBlock}>
                <Text style={styles.eyebrow}>CURATED FOR TONIGHT</Text>
                <Text style={[styles.heroTitle, styles.heroTitleLarge]}>
                  Whatever you&apos;re in the mood for.
                </Text>
                <Text style={styles.heroSubtitle}>
                  Jump from blockbusters to animated classics in a single tap
                </Text>

                <Pressable
                  onPress={() => setStep(2)}
                  style={({ pressed }) => [
                    styles.primaryCta,
                    pressed && styles.primaryCtaPressed,
                  ]}
                >
                  <Text style={styles.primaryCtaText}>Continue</Text>
                </Pressable>
              </View>
            </View>
          )}

          {/* STEP 2: Name */}
          {step === 2 && (
            <Pressable
              onPress={Keyboard.dismiss}
              onPressIn={() => setIsNameFocused(false)}
              accessible={false}
              style={styles.formContainer}
            >
              <View style={styles.formTopContent}>
                <Text style={[styles.heroTitle, styles.heroTitleLarge]}>
                  What should we call you?
                </Text>
                <Text style={styles.heroSubtitle}>
                  Personalize your watchlist, greetings, and Hub profile
                </Text>

                <TextInput
                  value={nameInput}
                  onChangeText={setNameInput}
                  placeholder="Enter your name"
                  placeholderTextColor="#6E7568"
                  maxLength={32}
                  autoCapitalize="words"
                  autoFocus
                  cursorColor="#84CC16"
                  selectionColor="#84CC16"
                  onPressIn={() => setIsNameFocused(true)}
                  onFocus={() => setIsNameFocused(true)}
                  onBlur={() => setIsNameFocused(false)}
                  returnKeyType="done"
                  onSubmitEditing={() => {
                    if (nameInput.trim()) setStep(3);
                  }}
                  style={[styles.nameInput, isNameFocused && styles.nameInputFocused]}
                />
              </View>

              <Pressable
                onPress={() => setStep(3)}
                disabled={!nameInput.trim()}
                style={({ pressed }) => [
                  styles.primaryCta,
                  !nameInput.trim() && styles.primaryCtaDisabled,
                  pressed && nameInput.trim() && styles.primaryCtaPressed,
                ]}
              >
                <Text style={styles.primaryCtaText}>Continue</Text>
              </Pressable>
            </Pressable>
          )}

          {/* STEP 3: Gender (tapping pill also continues) */}
          {step === 3 && (
            <View style={styles.formContainer}>
              <View style={styles.formTopContent}>
                <Text style={[styles.heroTitle, styles.heroTitleLarge]}>
                  Select your gender
                </Text>
                <Text style={styles.heroSubtitle}>
                  We&apos;ll tailor your Jonna avatar presets to match
                </Text>

                <View style={styles.genderRow}>
                  <Pressable
                    onPress={() => handleSelectGenderAndContinue('female')}
                    style={({ pressed }) => [
                      styles.genderPill,
                      gender === 'female' && styles.genderPillActive,
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Venus
                      size={16}
                      color={gender === 'female' ? '#84CC16' : '#9CA396'}
                    />
                    <Text
                      style={[
                        styles.genderPillText,
                        gender === 'female' && styles.genderPillTextActive,
                      ]}
                    >
                      Female
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => handleSelectGenderAndContinue('male')}
                    style={({ pressed }) => [
                      styles.genderPill,
                      gender === 'male' && styles.genderPillActive,
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Mars
                      size={16}
                      color={gender === 'male' ? '#84CC16' : '#9CA396'}
                    />
                    <Text
                      style={[
                        styles.genderPillText,
                        gender === 'male' && styles.genderPillTextActive,
                      ]}
                    >
                      Male
                    </Text>
                  </Pressable>
                </View>
              </View>

              <Pressable
                onPress={handleContinueFromGender}
                style={({ pressed }) => [
                  styles.primaryCta,
                  pressed && styles.primaryCtaPressed,
                ]}
              >
                <Text style={styles.primaryCtaText}>Continue</Text>
              </Pressable>
            </View>
          )}

          {/* STEP 4: Avatar Picker (Jonna preselected + Shape Face) */}
          {step === 4 && (
            <View style={styles.avatarContainer}>
              <View style={styles.avatarTopPreview}>
                <View style={styles.previewHalo}>
                  <View style={styles.previewRing}>
                    <CuteAvatar
                      size={102}
                      avatarUrl={selectedAvatarUrl}
                      showBorder={false}
                    />
                  </View>
                </View>
                <Text style={styles.avatarTitle}>Choose your look</Text>
                <Text style={styles.avatarSub}>
                  Pick an avatar from any style below
                </Text>
              </View>

              <View style={styles.avatarScrollWrap}>
                <FlatList
                  data={avatarSections}
                  extraData={selectedAvatarUrl}
                  keyExtractor={(section) => section.key}
                  style={styles.avatarScroll}
                  contentContainerStyle={styles.avatarScrollContent}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  fadingEdgeLength={72}
                  initialNumToRender={4}
                  maxToRenderPerBatch={4}
                  windowSize={6}
                  renderItem={({ item: section }) => (
                    <AvatarStyleCard
                      label={section.label}
                      items={section.items}
                      selectedUrl={selectedAvatarUrl}
                      onSelect={handleSelectAvatar}
                    />
                  )}
                />
                {Platform.OS === 'ios' && (
                  <>
                    <LinearGradient
                      pointerEvents="none"
                      colors={[
                        '#090A07',
                        'rgba(9, 10, 7, 0.85)',
                        'rgba(9, 10, 7, 0.35)',
                        'rgba(9, 10, 7, 0)',
                      ]}
                      locations={[0, 0.25, 0.65, 1]}
                      style={styles.avatarFadeTop}
                    />
                    <LinearGradient
                      pointerEvents="none"
                      colors={[
                        'rgba(9, 10, 7, 0)',
                        'rgba(9, 10, 7, 0.35)',
                        'rgba(9, 10, 7, 0.85)',
                        '#090A07',
                      ]}
                      locations={[0, 0.35, 0.75, 1]}
                      style={styles.avatarFadeBottom}
                    />
                  </>
                )}
              </View>

              <Pressable
                onPress={() => setStep(5)}
                style={({ pressed }) => [
                  styles.primaryCta,
                  { marginTop: 12 },
                  pressed && styles.primaryCtaPressed,
                ]}
              >
                <Text style={styles.primaryCtaText}>Continue</Text>
              </Pressable>
            </View>
          )}

          {/* STEP 5: Ready / All Set */}
          {step === 5 && (
            <View style={styles.slideContainer}>
              <View style={styles.slideHeroArea}>
                <View style={styles.readyAvatarHalo}>
                  <View style={styles.readyAvatarSquare}>
                    <Image
                      source={{ uri: selectedAvatarUrl }}
                      style={styles.readyAvatarImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  </View>
                </View>
                <View style={styles.welcomePill}>
                  <Text style={styles.welcomePillText}>
                    Welcome, {displayWelcomeName}
                  </Text>
                </View>
              </View>

              <View style={styles.bottomCopyBlock}>
                <Text style={styles.eyebrow}>ALL SET</Text>
                <Text style={[styles.heroTitle, styles.heroTitleLarge]}>
                  Ready when you are.
                </Text>
                <Text style={styles.heroSubtitle}>
                  Jump straight into blockbusters, anime, and everything between
                </Text>

                <Pressable
                  onPress={handleFinish}
                  style={({ pressed }) => [
                    styles.primaryCta,
                    pressed && styles.primaryCtaPressed,
                  ]}
                >
                  <Text style={styles.primaryCtaText}>Take Me In</Text>
                </Pressable>
              </View>
            </View>
          )}
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#090A07',
    paddingHorizontal: 22,
    overflow: 'hidden',
  },
  flexOne: {
    flex: 1,
  },
  ambientGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: SCREEN_HEIGHT,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 10,
    marginBottom: 20,
  },
  backCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#151811',
    borderWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    flex: 1,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#1F2418',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#84CC16',
    borderRadius: 3,
  },
  skipHeaderText: {
    color: '#9CA396',
    fontSize: 13.5,
    fontWeight: '600',
  },
  skipPlaceholder: {
    width: 28,
  },
  slideContainer: {
    flex: 1,
    justifyContent: 'space-between',
  },
  slideHeroArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  marqueeWallWrap: {
    flex: 1,
    justifyContent: 'center',
    gap: 10,
    marginHorizontal: -22,
    marginBottom: -28,
    overflow: 'hidden',
  },
  introBottomCopyBlock: {
    zIndex: 2,
  },
  marqueeRowClip: {
    width: '100%',
    overflow: 'hidden',
  },
  marqueeTrack: {
    flexDirection: 'row',
    gap: MARQUEE_GAP,
  },
  marqueeCard: {
    width: MARQUEE_CARD_W,
    height: MARQUEE_CARD_H,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#12150E',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247, 248, 243, 0.14)',
  },
  marqueeImg: {
    width: '100%',
    height: '100%',
  },
  moodCluster: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    maxWidth: 310,
  },
  moodPill: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 22,
    backgroundColor: '#12150E',
    borderWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.1)',
  },
  moodPillActive: {
    backgroundColor: 'rgba(101, 163, 13, 0.2)',
    borderColor: '#84CC16',
  },
  moodPillText: {
    color: '#D4D9CE',
    fontSize: 13.5,
    fontWeight: '600',
  },
  moodPillTextActive: {
    color: '#F7F8F3',
    fontWeight: '700',
  },
  bottomCopyBlock: {
    paddingBottom: 6,
  },
  eyebrow: {
    color: '#65A30D',
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 1.6,
    marginBottom: 6,
  },
  heroTitle: {
    color: '#F7F8F3',
    fontSize: 29,
    fontWeight: '800',
    lineHeight: 36,
    letterSpacing: -0.6,
    marginBottom: 10,
  },
  heroTitleLarge: {
    fontSize: 38,
    lineHeight: 47,
    letterSpacing: -1,
    paddingBottom: 2,
  },
  heroSubtitle: {
    color: '#9CA396',
    fontSize: 13.5,
    lineHeight: 19,
    marginBottom: 22,
  },
  buttonStack: {
    gap: 10,
  },
  primaryCta: {
    width: '100%',
    height: 50,
    borderRadius: 25,
    backgroundColor: '#F7F8F3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryCtaPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.99 }],
  },
  primaryCtaDisabled: {
    opacity: 0.42,
  },
  primaryCtaText: {
    color: '#090A07',
    fontSize: 15.5,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  secondaryCta: {
    width: '100%',
    height: 50,
    borderRadius: 25,
    backgroundColor: '#161911',
    borderWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryCtaText: {
    color: '#F7F8F3',
    fontSize: 15.5,
    fontWeight: '600',
  },
  formContainer: {
    flex: 1,
    justifyContent: 'space-between',
    paddingBottom: 6,
  },
  formTopContent: {
    paddingTop: 4,
  },
  stepHeading: {
    color: '#F7F8F3',
    fontSize: 25,
    fontWeight: '800',
    letterSpacing: -0.4,
    marginBottom: 6,
  },
  stepSub: {
    color: '#9CA396',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 22,
  },
  nameInput: {
    width: '100%',
    height: 52,
    borderRadius: 14,
    backgroundColor: '#11140D',
    borderWidth: 1.5,
    borderColor: 'rgba(247, 248, 243, 0.14)',
    paddingHorizontal: 16,
    color: '#F7F8F3',
    fontSize: 16,
    fontWeight: '600',
  },
  nameInputFocused: {
    borderWidth: 2,
    borderColor: '#84CC16',
  },
  genderRow: {
    flexDirection: 'row',
    gap: 12,
  },
  genderPill: {
    paddingHorizontal: 18,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#11140D',
    borderWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.12)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  genderPillActive: {
    backgroundColor: 'rgba(101, 163, 13, 0.16)',
    borderColor: '#84CC16',
  },
  genderPillText: {
    color: '#9CA396',
    fontSize: 14.5,
    fontWeight: '600',
  },
  genderPillTextActive: {
    color: '#F7F8F3',
    fontWeight: '700',
  },
  avatarContainer: {
    flex: 1,
    paddingBottom: 6,
  },
  avatarTopPreview: {
    alignItems: 'center',
    marginBottom: 8,
  },
  previewHalo: {
    padding: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(101, 163, 13, 0.14)',
    marginBottom: 12,
  },
  previewRing: {
    padding: 3,
    borderRadius: 999,
    borderWidth: 2.5,
    borderColor: '#84CC16',
  },
  avatarTitle: {
    color: '#F7F8F3',
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  avatarSub: {
    color: '#9CA396',
    fontSize: 13.5,
    marginTop: 4,
  },
  avatarScrollWrap: {
    flex: 1,
    position: 'relative',
  },
  avatarScroll: {
    flex: 1,
  },
  avatarScrollContent: {
    gap: 12,
    paddingTop: 16,
    paddingBottom: 28,
  },
  avatarFadeTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 54,
  },
  avatarFadeBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 54,
  },
  styleBox: {
    backgroundColor: '#0E100A',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247, 248, 243, 0.045)',
    padding: 12,
    overflow: 'hidden',
  },
  styleBoxTitle: {
    color: '#F7F8F3',
    fontSize: 13.5,
    fontWeight: '700',
    marginBottom: 10,
  },
  styleHorizontalWrap: {
    position: 'relative',
    marginHorizontal: -12,
  },
  styleHorizontalContent: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
  },
  styleHorizontalFadeRight: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: 38,
  },
  avatarColumn: {
    gap: 8,
  },
  avatarTile: {
    width: 62,
    height: 62,
    padding: 4,
    borderRadius: 16,
    backgroundColor: '#13160E',
    borderWidth: 2,
    borderColor: 'rgba(247, 248, 243, 0.06)',
  },
  avatarTileSelected: {
    borderColor: '#84CC16',
    backgroundColor: 'rgba(101, 163, 13, 0.14)',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
    borderRadius: 11,
  },
  readyAvatarHalo: {
    padding: 6,
    borderRadius: 30,
    backgroundColor: 'rgba(101, 163, 13, 0.14)',
    marginBottom: 14,
  },
  readyAvatarSquare: {
    width: 104,
    height: 104,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#84CC16',
    backgroundColor: '#13170D',
  },
  readyAvatarImg: {
    width: '100%',
    height: '100%',
  },
  welcomePill: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: '#14170F',
    borderWidth: 1,
    borderColor: 'rgba(247, 248, 243, 0.1)',
  },
  welcomePillText: {
    color: '#F7F8F3',
    fontSize: 13.5,
    fontWeight: '700',
  },
});
