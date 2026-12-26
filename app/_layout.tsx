import NetflixSplashOverlay from '@/components/NetflixSplashOverlay';
import SafeScreen from '@/components/SafeScreen';
import ServerDownloadRunnerModal from '@/components/ServerDownloadRunnerModal';
import { AppUpdatesProvider } from '@/hooks/useAppUpdates';
import { DeveloperAccessProvider } from '@/hooks/useDeveloperAccess';
import { DownloadManagerProvider } from '@/hooks/useDownloadManager';
import { LibraryProvider } from '@/hooks/useLibrary';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

SplashScreen.preventAutoHideAsync().catch(() => {});

let hasPlayedStartupSplash = false;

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

export default function RootLayout() {
  const [showStartupSplash, setShowStartupSplash] = useState(
    !hasPlayedStartupSplash
  );

  useEffect(() => {
    const fallback = setTimeout(() => {
      SplashScreen.hideAsync().catch(() => {});
    }, 800);
    return () => clearTimeout(fallback);
  }, []);

  const handleSplashFinish = useCallback(() => {
    hasPlayedStartupSplash = true;
    setShowStartupSplash(false);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <DeveloperAccessProvider>
        <LibraryProvider>
          <DownloadManagerProvider>
            <AppUpdatesProvider>
              <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#000000' }}>
                <SafeScreen>
                  <StatusBar style="light" />
                  <Stack
                    screenOptions={{
                      headerShown: false,
                      contentStyle: { backgroundColor: '#000000' },
                      animation: 'fade_from_bottom',
                    }}
                  />
                </SafeScreen>
                <ServerDownloadRunnerModal />
                {showStartupSplash && (
                  <NetflixSplashOverlay onFinish={handleSplashFinish} />
                )}
              </GestureHandlerRootView>
            </AppUpdatesProvider>
          </DownloadManagerProvider>
        </LibraryProvider>
      </DeveloperAccessProvider>
    </QueryClientProvider>
  );
}
