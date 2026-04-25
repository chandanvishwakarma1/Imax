import SafeScreen from "@/components/SafeScreen";
import {  Stack } from "expo-router";
import * as SplashScreen from 'expo-splash-screen'
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../global.css';
import { useEffect } from "react";

SplashScreen.preventAutoHideAsync();

// Create a client
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      gcTime: 1000 * 60 * 30, // 30 minutes
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
});

export default function RootLayout() {
  
  useEffect(()=>{
    SplashScreen.hideAsync();
  },[])
  return (
    <QueryClientProvider client={queryClient}>
      <GestureHandlerRootView style={{flex : 1}}>
        <SafeScreen>
          <Stack screenOptions={{ headerShown: false }} />
        </SafeScreen>
      </GestureHandlerRootView>
    </QueryClientProvider>
  );
}