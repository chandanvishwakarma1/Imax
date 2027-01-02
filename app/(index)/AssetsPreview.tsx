import OnboardingModal from '@/components/OnboardingModal';
import { useLibrary } from '@/hooks/useLibrary';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  ChevronRight,
  Layers,
  Play,
  Smartphone,
  Sparkles,
} from 'lucide-react-native';
import React, { useState } from 'react';
import {
  DeviceEventEmitter,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function AssetsPreview() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { userName, userGender, userAvatarUrl, saveUserProfile } = useLibrary();
  const [replayOnboardingVisible, setReplayOnboardingVisible] = useState(false);

  return (
    <View style={[styles.container, { paddingTop: insets.top + 6 }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backBtn}
          hitSlop={8}
        >
          <ArrowLeft size={24} color="#F7F8F3" />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          Preview App Assets
        </Text>
        <View style={styles.expoPill}>
          <Text style={styles.expoPillText}>Expo Go</Text>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 32 },
        ]}
      >
        {/* Interactive Replays */}
        <Text style={styles.sectionHeading}>Interactive Previews</Text>
        <View style={styles.menuGroup}>
          <Pressable
            onPress={() => DeviceEventEmitter.emit('imax:replaySplash')}
            style={({ pressed }) => [styles.menuRow, pressed && styles.rowPressed]}
          >
            <View style={styles.menuIconAccent}>
              <Play size={16} color="#090A07" fill="#090A07" />
            </View>
            <View style={styles.menuTextCol}>
              <Text style={styles.menuTitle}>Replay Splash Animation</Text>
              <Text style={styles.menuSubtitle}>
                Preview the startup Cap I → imax animation
              </Text>
            </View>
            <ChevronRight size={17} color="#636A5D" />
          </Pressable>

          <View style={styles.menuDivider} />

          <Pressable
            onPress={() => setReplayOnboardingVisible(true)}
            style={({ pressed }) => [styles.menuRow, pressed && styles.rowPressed]}
          >
            <View style={styles.menuIconOlive}>
              <Sparkles size={16} color="#84CC16" />
            </View>
            <View style={styles.menuTextCol}>
              <Text style={styles.menuTitle}>Replay Onboarding</Text>
              <Text style={styles.menuSubtitle}>
                Preview all 6 onboarding screens & avatar picker
              </Text>
            </View>
            <ChevronRight size={17} color="#636A5D" />
          </Pressable>
        </View>

        {/* APK Install Visual Preview */}
        <Text style={styles.sectionHeading}>How the Installed APK Will Look</Text>

        <View style={styles.previewCard}>
          <View style={styles.previewCardHeader}>
            <Smartphone size={15} color="#84CC16" />
            <Text style={styles.previewCardTitle}>Home Screen & App Icon</Text>
          </View>
          <Text style={styles.previewCardSub}>
            Launcher icon, adaptive foreground, and Android themed monochrome icon baked into the APK.
          </Text>

          <View style={styles.launcherMock}>
            <View style={styles.launcherItem}>
              <View style={styles.appIconFrame}>
                <Image
                  source={require('../../assets/icon/icon.png')}
                  style={styles.appIconImg}
                  contentFit="cover"
                />
              </View>
              <Text style={styles.launcherLabel}>imax</Text>
            </View>

            <View style={styles.launcherItem}>
              <View style={[styles.appIconFrame, styles.adaptiveBg]}>
                <Image
                  source={require('../../assets/icon/adaptive-icon.png')}
                  style={styles.adaptiveIconImg}
                  contentFit="contain"
                />
              </View>
              <Text style={styles.launcherLabel}>Adaptive</Text>
            </View>

            <View style={styles.launcherItem}>
              <View style={[styles.appIconFrame, styles.monoBg]}>
                <Image
                  source={require('../../assets/icon/monochrome-icon.png')}
                  style={styles.monoIconImg}
                  contentFit="contain"
                />
              </View>
              <Text style={styles.launcherLabel}>Themed</Text>
            </View>
          </View>
        </View>

        <View style={styles.previewCard}>
          <View style={styles.previewCardHeader}>
            <Layers size={15} color="#84CC16" />
            <Text style={styles.previewCardTitle}>Native Android Boot Splash</Text>
          </View>
          <Text style={styles.previewCardSub}>
            Displayed by Android before JS loads (#090A07 background + transparent splash PNG so your JS animation starts cleanly from scratch).
          </Text>

          <View style={styles.phoneBootMock}>
            <View style={styles.phoneNotch} />
            <View style={styles.phoneBootBody}>
              <Image
                source={require('../../assets/splash-icon-dark.png')}
                style={styles.bootSplashImg}
                contentFit="contain"
              />
              <Text style={styles.bootHint}>#090A07 → imax Animation</Text>
            </View>
          </View>
        </View>
      </ScrollView>

      {replayOnboardingVisible && (
        <OnboardingModal
          visible
          initialStep={0}
          initialName={userName}
          initialGender={userGender}
          initialAvatarUrl={userAvatarUrl}
          onComplete={(profile) => {
            saveUserProfile(profile);
            setReplayOnboardingVisible(false);
          }}
          onClose={() => setReplayOnboardingVisible(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#090A07',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  backBtn: {
    padding: 4,
  },
  headerTitle: {
    flex: 1,
    marginLeft: 12,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: '#F7F8F3',
  },
  expoPill: {
    backgroundColor: 'rgba(132, 204, 22, 0.16)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(132, 204, 22, 0.4)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  expoPillText: {
    color: '#84CC16',
    fontSize: 11,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
  },
  sectionHeading: {
    color: '#8E9688',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: 10,
    marginLeft: 4,
  },
  menuGroup: {
    backgroundColor: '#11140C',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247, 248, 243, 0.08)',
    overflow: 'hidden',
    marginBottom: 22,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  rowPressed: {
    backgroundColor: 'rgba(247, 248, 243, 0.04)',
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(247, 248, 243, 0.07)',
    marginLeft: 62,
  },
  menuIconAccent: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#84CC16',
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuIconOlive: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(132, 204, 22, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTextCol: {
    flex: 1,
  },
  menuTitle: {
    color: '#F7F8F3',
    fontSize: 14.5,
    fontWeight: '700',
  },
  menuSubtitle: {
    color: '#8E9688',
    fontSize: 12,
    marginTop: 2,
  },
  previewCard: {
    backgroundColor: '#11140C',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247, 248, 243, 0.08)',
    padding: 16,
    marginBottom: 14,
  },
  previewCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  previewCardTitle: {
    color: '#F7F8F3',
    fontSize: 15,
    fontWeight: '700',
  },
  previewCardSub: {
    color: '#8E9688',
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 16,
  },
  launcherMock: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: '#181C12',
    borderRadius: 16,
    paddingVertical: 18,
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247, 248, 243, 0.07)',
  },
  launcherItem: {
    alignItems: 'center',
    gap: 8,
  },
  appIconFrame: {
    width: 60,
    height: 60,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#090A07',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247, 248, 243, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  adaptiveBg: {
    backgroundColor: '#090A07',
  },
  monoBg: {
    backgroundColor: '#1F2617',
  },
  appIconImg: {
    width: '100%',
    height: '100%',
  },
  adaptiveIconImg: {
    width: '100%',
    height: '100%',
    transform: [{ scale: 1.5 }],
  },
  monoIconImg: {
    width: '100%',
    height: '100%',
    transform: [{ scale: 1.5 }],
  },
  launcherLabel: {
    color: '#D4D9CE',
    fontSize: 11.5,
    fontWeight: '600',
  },
  phoneBootMock: {
    alignSelf: 'center',
    width: 156,
    height: 270,
    borderRadius: 24,
    backgroundColor: '#090A07',
    borderWidth: 2,
    borderColor: 'rgba(247, 248, 243, 0.14)',
    alignItems: 'center',
    paddingTop: 10,
    overflow: 'hidden',
  },
  phoneNotch: {
    width: 42,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(247, 248, 243, 0.16)',
  },
  phoneBootBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bootSplashImg: {
    width: 82,
    height: 82,
  },
  bootHint: {
    color: '#6E7568',
    fontSize: 10.5,
    fontWeight: '600',
    marginTop: 8,
  },
});
