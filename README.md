# IMAX

A Netflix-inspired streaming, discovery, and offline download Android/Expo React Native app (`com.chandan1v.imax`) built with Expo SDK 58, Expo Router, and a custom native Android stream-grabber & batch download module.

## Features

- **Home, K-Drama, Anime & Search Tabs:** Personalized recommendations, category filtering, provider browsing (`AllProviders`, `ProviderDetail`), cast details (`PersonDetail`), and show/movie detail screens (`ContentDetail`) with season/episode range selection.
- **In-App Player & Redirect Protection:** Embedded multi-source video player (`VideoPlayerModal`) with redirect blocking, trailer playback, and Continue Watching / My List / Liked library sync (`useLibrary`).
- **1DM-Style Stream Grabber & Multi-Thread Downloader:**
  - Custom native Android Kotlin module (`modules/imax-stream-grabber`) + config plugin (`plugins/withNativeStreamGrabber.js`) for WebView stream interception, foreground download service notifications, OkHttp parallel batch/slice downloads, and 256 KB buffered SAF/file exports to the phone `imax` folder (`utils/publicStorage.ts`).
  - Automatic server speed benchmarking (`ServerDownloadRunnerModal`), Pause/Resume, speed limiting, and offline HLS/MP4 playback (`OfflineVideoModal`).
- **Dual Update Distribution:** Background EAS OTA updates (`expo-updates`) + GitHub Releases APK update checker (`expo-application`, `AppUpdateModal`).

## Tech Stack

- **Framework:** Expo SDK 58 (`expo` `~58.1.4`), React Native `0.88.2`, React `19.3.0`, TypeScript
- **Navigation & Data:** `expo-router`, `@tanstack/react-query`, `@react-native-async-storage/async-storage`
- **Styling & Media:** `nativewind`, `tailwindcss`, `lucide-react-native`, `expo-video`, `expo-image`, `react-native-webview`
- **Native Android:** Custom Expo module (`ImaxStreamGrabber`) with OkHttp 4 + Kotlin Coroutines

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Start Metro for Expo Go / development**

   ```bash
   npx expo start
   ```

   > **Note:** Custom native features (WebView subresource stream interception, native OkHttp batch downloader, and in-app OTA/APK update checks) activate in built EAS APKs (`com.chandan1v.imax`) and gracefully fall back or skip in Expo Go.

## Project Structure

```text
app/
  _layout.tsx                  # Root providers, splash overlay, and update modal host
  (tabs)/                      # Home, K-Drama, Anime, Search, and IMAX tabs
  (index)/                     # ContentDetail, PersonDetail, ProviderDetail, Downloads
components/                    # UI cards, VideoPlayerModal, AppUpdateModal, download modals
hooks/                         # useAppUpdates, useDownloadManager, useLibrary, useProviders
modules/imax-stream-grabber/   # Native Android Kotlin OkHttp & WebView interceptor module
plugins/                       # Expo CNG plugin (withNativeStreamGrabber.js)
scripts/                       # release-android.mjs (EAS build -> GitHub Release automation)
utils/                         # apkUpdater, hlsDownloader, nativeStreamGrabber, publicStorage
.github/workflows/             # release-apk.yml (workflow_dispatch APK release publisher)
```

## App Updates (EAS OTA & GitHub APK Releases)

This app supports two independent update paths:

1. **EAS Update (OTA)** for JavaScript, TypeScript, UI, and compatible asset changes (`expo-updates`, `runtimeVersion` policy `appVersion`).
2. **GitHub Releases APK** for native code, permission, or dependency changes (`com.chandan1v.imax`, Android `versionCode` managed remotely by EAS `autoIncrement`).

### 1. One-Time Setup

1. **Repository visibility:** Keep `chandanvishwakarma1/Imax` **public** so the Android app can check `https://api.github.com/repos/chandanvishwakarma1/Imax/releases/latest` without embedding any GitHub token. (Configurable via `expo.extra.apkUpdates` in `app.json` or `EXPO_PUBLIC_GITHUB_UPDATES_OWNER` / `EXPO_PUBLIC_GITHUB_UPDATES_REPO`.)
2. **GitHub Actions permissions:** In GitHub → **Settings → Actions → General → Workflow permissions**, ensure **Read and write permissions** is enabled (the workflow uses `permissions: contents: write` with `GITHUB_TOKEN`).
3. **EAS CLI auth:** Sign in once with `npx eas-cli login`.
4. **GitHub CLI auth (recommended on Windows):** Install [GitHub CLI](https://cli.github.com/) and run `gh auth login`, **or** export `GITHUB_TOKEN` (with `repo` and `actions:write` scope) before running `release:android`.

### 2. Publishing an OTA Update (JS/UI Changes)

```bash
npm run ota:production -- --message "Describe your JS/UI update"
# Or for preview builds:
npm run ota:preview -- --message "Preview update"
```

- In standalone EAS APK builds, `AppUpdatesProvider` (`hooks/useAppUpdates.tsx`) checks on launch and foreground (`15m` cooldown), downloads compatible updates in the background, and shows a non-intrusive **App Update Ready** modal with **Restart Now** / **Later**.
- In Expo Go / local dev mode, OTA API calls are skipped automatically.

### 3. Building & Publishing a New Android APK Release

```bash
# Dry-run validation (no build, no release):
npm run release:android -- --dry-run

# Full production APK build + automatic GitHub Release:
npm run release:android -- --notes "Added native feature X"

# Dispatch release workflow for an already-finished EAS build ID:
npm run release:android -- --build-id <eas-build-id> --notes "Release notes"
```

`npm run release:android` runs `scripts/release-android.mjs`, which:

1. Triggers `eas build --platform android --profile production --wait --json --non-interactive` and aborts if the build fails or is cancelled.
2. Fetches exact metadata (`id`, `artifacts.buildUrl`, `appVersion`, `appBuildVersion`) via `eas build:view <id> --json`.
3. Dispatches `.github/workflows/release-apk.yml` (`workflow_dispatch`).
4. GitHub Actions downloads the APK, validates it is a real `.apk` archive (`unzip -t` + `AndroidManifest.xml` check), and publishes release tag `android-<versionCode>` with `imax.apk` marked as **Latest**.

### 4. Testing the Update Modal & APK Upgrade

- **Preview Modal in Expo Go:** Open the **IMAX** tab → tap **App Updates** → choose **Preview APK Modal** or **Preview OTA Modal**.
- **Test APK Upgrade on Device:**
  1. Install an older EAS `production` APK (`versionCode` N, e.g. `14`) on Android.
  2. Publish a newer release (`android-<N+1>`) with `npm run release:android` (same EAS keystore & `com.chandan1v.imax` package ID).
  3. Launch the installed APK: **Update Available** appears after startup. Tap **Update Now** to download `imax.apk` in Android and confirm the in-place **Update** prompt (app data is preserved).

### 5. Troubleshooting

- **`GitHub authentication required`:** Install `gh` and run `gh auth login`, or set `$env:GITHUB_TOKEN`.
- **`Release tag android-X already exists for a DIFFERENT build`:** The workflow refuses to overwrite an existing tag from another EAS build ID. Increment `versionCode` via a new EAS build rather than reusing an old tag.
- **APK modal not appearing:** Ensure the release on GitHub is published (not Draft/Prerelease), tagged `android-<number>`, includes an `imax.apk` asset, and `remoteVersionCode > installedVersionCode`.
- **Expo Go shows `Expo Go / Dev`:** Expected—both `expo-updates` and `expo-application` native APK checks only activate in built EAS APKs (`com.chandan1v.imax`).
