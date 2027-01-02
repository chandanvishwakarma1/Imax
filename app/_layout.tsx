import OnboardingModal from '@/components/OnboardingModal';
import NetflixSplashOverlay from '@/components/NetflixSplashOverlay';
import SafeScreen from '@/components/SafeScreen';
import ServerDownloadRunnerModal from '@/components/ServerDownloadRunnerModal';
import { AppUpdatesProvider } from '@/hooks/useAppUpdates';
import { DeveloperAccessProvider } from '@/hooks/useDeveloperAccess';
import { DownloadManagerProvider } from '@/hooks/useDownloadManager';
import { LibraryProvider, useLibrary } from '@/hooks/useLibrary';
import {
  applyAppNavigationBarTheme,
  getOptionalNavigationBarComponent,
} from '@/utils/systemBars';
import { requireOptionalNativeModule } from 'expo';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { AppState, DeviceEventEmitter } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

SplashScreen.preventAutoHideAsync().catch(() => {});

let hasPlayedStartupSplash = false;
const OptionalNavigationBar = getOptionalNavigationBarComponent();

type ObserveModuleType = typeof import('expo-observe');
const optionalObserveModule: ObserveModuleType | null = (() => {
  try {
    if (!requireOptionalNativeModule('ExpoObserve')) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-observe') as ObserveModuleType;
    mod.Observe.configure({
      dispatchingEnabled: true,
      integrations: {
        'expo-router': true,
        'react-native-reanimated': true,
      },
    });
    return mod;
  } catch {
    return null;
  }
})();
const OptionalObserveRoot = optionalObserveModule?.ObserveRoot ?? null;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      gcTime: 1000 * 60 * 30,
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
});

function StartupNamePromptGate({ splashActive }: { splashActive: boolean }) {
  const {
    isHydrated,
    hasCompletedOnboarding,
    userName,
    userGender,
    userAvatarUrl,
    saveUserProfile,
  } = useLibrary();

  const shouldShow =
    !splashActive && isHydrated && !hasCompletedOnboarding;

  if (!shouldShow) return null;

  return (
    <OnboardingModal
      visible
      initialStep={0}
      initialName={userName}
      initialGender={userGender}
      initialAvatarUrl={userAvatarUrl}
      onComplete={saveUserProfile}
    />
  );
}

export default function RootLayout() {
  const [showStartupSplash, setShowStartupSplash] = useState(
    !hasPlayedStartupSplash
  );
  const [isSplashReplay, setIsSplashReplay] = useState(false);

  useEffect(() => {
    void applyAppNavigationBarTheme();
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void applyAppNavigationBarTheme();
      }
    });
    const replaySub = DeviceEventEmitter.addListener('imax:replaySplash', () => {
      setIsSplashReplay(true);
      setShowStartupSplash(true);
    });
    const fallback = setTimeout(() => {
      SplashScreen.hideAsync().catch(() => {});
    }, 800);
    return () => {
      clearTimeout(fallback);
      appStateSub.remove();
      replaySub.remove();
    };
  }, []);

  const handleSplashFinish = useCallback(() => {
    hasPlayedStartupSplash = true;
    setIsSplashReplay(false);
    setShowStartupSplash(false);
  }, []);

  const appTree = (
    <QueryClientProvider client={queryClient}>
      <DeveloperAccessProvider>
        <LibraryProvider>
          <DownloadManagerProvider>
            <AppUpdatesProvider>
              <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#090A07' }}>
                <SafeScreen>
                  <StatusBar style="light" />
                  {OptionalNavigationBar ? <OptionalNavigationBar style="light" /> : null}
                  <Stack
                    screenOptions={{
                      headerShown: false,
                      contentStyle: { backgroundColor: '#090A07' },
                      animation: 'fade_from_bottom',
                    }}
                  />
                </SafeScreen>
                <ServerDownloadRunnerModal />
                <StartupNamePromptGate splashActive={showStartupSplash} />
                {showStartupSplash && (
                  <NetflixSplashOverlay
                    onFinish={handleSplashFinish}
                    isReplay={isSplashReplay}
                  />
                )}
              </GestureHandlerRootView>
            </AppUpdatesProvider>
          </DownloadManagerProvider>
        </LibraryProvider>
      </DeveloperAccessProvider>
    </QueryClientProvider>
  );

  return OptionalObserveRoot ? (
    <OptionalObserveRoot>{appTree}</OptionalObserveRoot>
  ) : (
    appTree
  );
}
