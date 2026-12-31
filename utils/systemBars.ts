import { requireOptionalNativeModule } from 'expo';
import { setStatusBarHidden, setStatusBarStyle } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import type { ComponentType } from 'react';
import { Platform } from 'react-native';

type NavigationBarModule = typeof import('expo-navigation-bar');
let cachedNavBarModule: NavigationBarModule | null | undefined;

function getNavigationBarModule(): NavigationBarModule | null {
  if (cachedNavBarModule !== undefined) return cachedNavBarModule;
  try {
    if (!requireOptionalNativeModule('ExpoNavigationBar')) {
      cachedNavBarModule = null;
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedNavBarModule = require('expo-navigation-bar') as NavigationBarModule;
  } catch {
    cachedNavBarModule = null;
  }
  return cachedNavBarModule;
}

export function getOptionalNavigationBarComponent(): ComponentType<{
  style?: 'auto' | 'inverted' | 'light' | 'dark';
}> | null {
  const mod = getNavigationBarModule();
  return mod?.NavigationBar ?? null;
}

const APP_BAR_BG = '#000000';
let restoreTimers: ReturnType<typeof setTimeout>[] = [];

function clearRestoreTimers(): void {
  for (const t of restoreTimers) clearTimeout(t);
  restoreTimers = [];
}

/**
 * Applies the dark OLED/Netflix aesthetic to Android's system bars
 * (for 3-button and gesture navigation devices alike).
 * Note: In expo-navigation-bar's Kotlin implementation, `'light'` sets light icons
 * on a dark bar (`hasLightBackground = false`), matching expo-status-bar `'light'`.
 */
export async function applyAppNavigationBarTheme(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await SystemUI.setBackgroundColorAsync(APP_BAR_BG);
  } catch {
    // Ignore if unsupported
  }
  try {
    setStatusBarHidden(false, 'none');
    setStatusBarStyle('light');
  } catch {
    // Ignore if unsupported
  }
  try {
    const navBar = getNavigationBarModule()?.NavigationBar;
    navBar?.setStyle('light');
    navBar?.setHidden(false);
  } catch {
    // Safe fallback if native module is unavailable in an older binary
  }
}

/**
 * Hides Android's system bars while watching video and restores
 * the dark app bar theme when returning to the app (including after Modal
 * dismissal & orientation change settle).
 */
export function setVideoImmersiveMode(immersive: boolean): void {
  if (Platform.OS !== 'android') return;
  clearRestoreTimers();
  try {
    const navBar = getNavigationBarModule()?.NavigationBar;
    if (immersive) {
      setStatusBarHidden(true, 'fade');
      navBar?.setHidden(true);
    } else {
      void applyAppNavigationBarTheme();
      // Re-apply after Android Modal dismiss & orientation rotation finish
      restoreTimers.push(
        setTimeout(() => {
          void applyAppNavigationBarTheme();
        }, 200),
        setTimeout(() => {
          void applyAppNavigationBarTheme();
        }, 550)
      );
    }
  } catch {
    // Safe fallback if native module is unavailable in an older binary
  }
}
