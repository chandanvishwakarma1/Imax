# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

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
4. GitHub Actions downloads the APK, validates it is a real `.apk` archive (`unzip -t` + `AndroidManifest.xml` check), and publishes release tag `android-<versionCode>` with `app.apk` marked as **Latest**.

### 4. Testing the Update Modal & APK Upgrade

- **Preview Modal in Expo Go:** Open the **IMAX** tab → tap **App Updates** → choose **Preview APK Modal** or **Preview OTA Modal**.
- **Test APK Upgrade on Device:**
  1. Install an older EAS `production` APK (`versionCode` N, e.g. `14`) on Android.
  2. Publish a newer release (`android-<N+1>`) with `npm run release:android` (same EAS keystore & `com.chandan1v.imax` package ID).
  3. Launch the installed APK: **Update Available** appears after startup. Tap **Update Now** to download `app.apk` in Android and confirm the in-place **Update** prompt (app data is preserved).

### 5. Troubleshooting

- **`GitHub authentication required`:** Install `gh` and run `gh auth login`, or set `$env:GITHUB_TOKEN`.
- **`Release tag android-X already exists for a DIFFERENT build`:** The workflow refuses to overwrite an existing tag from another EAS build ID. Increment `versionCode` via a new EAS build rather than reusing an old tag.
- **APK modal not appearing:** Ensure the release on GitHub is published (not Draft/Prerelease), tagged `android-<number>`, includes an `app.apk` asset, and `remoteVersionCode > installedVersionCode`.
- **Expo Go shows `Expo Go / Dev`:** Expected—both `expo-updates` and `expo-application` native APK checks only activate in built EAS APKs (`com.chandan1v.imax`).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
