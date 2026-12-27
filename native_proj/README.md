# Arrow Escape — React Native (`native_proj`)

Standalone React Native (Expo SDK 58 / React Native 0.88) build of **Arrow Escape**, preserving 100% of the deterministic procedural puzzle generator, collision/rebound physics, and clean minimalist UI using native components.

> **Web Version Reference:** For the web browser and PWA version of Arrow Escape (built with React, Vite, and Tailwind CSS), please see the [Root README](../README.md).

---

## Architecture & Features

- **100% Preserved Puzzle Engine (`src/utils/puzzleGenerator.ts`, `src/utils/arrowGeometry.ts`)**:
  - Deterministic **Mulberry32** seeded level generation keyed strictly by level number.
  - **Infinite seeded progression** scaling rapidly from `6x6` (~11 arrows) through `24x24` (`Lv 76–100`), then expanding every 40 levels up to a `32x32` cap (`Lv 221+`, ~300–330+ arrows at ~90–95% fill).
  - Labyrinthine mix of long winding pipes, C-clamps, S-curves, and short strategic blockers with guaranteed deadlock-free solvability.
- **GPU-Accelerated Skia Canvas & 120fps Path Physics (`src/components/AnimatedPathArrow.tsx`)**:
  - Built with `@shopify/react-native-skia` (`Canvas`, `Group`, `Path`, `SkPathBuilder`) and Reanimated UI-thread `usePathValue` worklets for razor-sharp vector rendering at any zoom level, smooth flow-along-track escapes, and full-distance blocked rebounds (turning permanently red after collision while deducting a heart only on the first blocked tap).
- **Full-Bleed Pinch-to-Zoom, Pan & O(1) Tap (`src/components/GameplayScreen.tsx`)**:
  - Powered by `react-native-gesture-handler` (`Gesture.Simultaneous(Pinch, Pan, Tap)`) and Skia GPU matrix transforms (`useDerivedValue`) across a full-bleed open canvas with focal-anchored zooming, smart hint auto-panning, and O(1) `Int32Array` cell hit-testing.
- **Google AdMob Integration (`src/utils/admobService.ts`, `src/components/HomeBannerAd.tsx`)**:
  - Uses `react-native-google-mobile-ads` with strict Expo Go safety guards (zero crashes when native AdMob modules are absent).
  - Includes Home screen **Anchored Adaptive Banner** (refreshes on every screen return + policy-compliant 45-second foreground-only refresh), **Rewarded Ads** (free hints, revive with 3 hearts, victory bonus hint — strictly gated on SDK `EARNED_REWARD` + `CLOSED`), and **Interstitial Ads** between levels.
- **Native Persistence, Hardware Back Navigation & Feedback**:
  - Uses `@react-native-async-storage/async-storage` for saving level progress, hints, and settings.
  - Full Android hardware Back button / gesture stack: closes open modals, navigates from Gameplay back to Home without losing level progress, and uses **double-press Back on Home** (with AsyncStorage flush and clean process teardown) so reopening the app launches freshly with the native Splash Screen.
  - Uses `expo-haptics` for tactile feedback and `expo-audio` with synthesized WAV tones for audio SFX / ambient chords.
- **Portrait Orientation Lock**: Configured in `app.json` (`"orientation": "portrait"`).

---

## Prerequisites

- **Node.js** `v20.x` LTS or newer (`npm` `v10.x`+)
- **Expo Go** mobile app on iOS/Android (for quick UI preview without native ads), **or**
- **EAS CLI** (`npx eas-cli`) / **Android Studio** (JDK 21, Android SDK) / **Xcode** (macOS, for iOS) for full native builds with Google AdMob.

---

## Quick Start (Expo Go)

```bash
cd native_proj

# 1. Install dependencies
npm install

# 2. Start Metro bundler
npx expo start
```

- Scan the QR code with **Expo Go** (Android) or the **Camera app** (iOS), or press **`a`** for Android Emulator / **`i`** for iOS Simulator.
- Note: Real AdMob ads only render in native builds (`eas build` / `expo run:android` / `expo run:ios`); Expo Go safely skips native AdMob calls without crashing.

---

## Building Android APK / AAB with EAS

```bash
cd native_proj
npm install

# Preview APK (sideloadable on Android devices with test ads)
npx eas build --platform android --profile preview

# Production AAB (Google Play Store release)
npx eas build --platform android --profile production
```

### Local Native Build

```bash
cd native_proj
npm install

npx expo run:android
npx expo run:ios
```

### TypeScript Check

```bash
cd native_proj
npm run lint
```

---

## Google AdMob Production Setup

Currently, the app is configured with **official Google AdMob Test App IDs and Test Ad Unit IDs** so development and preview builds never trigger invalid-traffic policy issues. Before publishing to Google Play Store / App Store, follow every step below to switch to your live AdMob account cleanly.

### 1. Create Your App & Ad Units in Google AdMob Console

In [Google AdMob Console](https://apps.admob.com/), create your app (`Arrow Escape`, package `com.arrowescape.game`) and create **3 Ad Units**:
1. **Banner** (Anchored Adaptive Banner — Home screen)
2. **Rewarded** (Free Hints, Revive 3 Hearts, Victory Bonus Hint)
3. **Interstitial** (Between levels)

### 2. Disable Server-Side Automatic Refresh on Your Banner Ad Unit (CRITICAL)

> **Production Note:** When you replace the test Banner Unit ID with your live AdMob Banner Unit ID in the AdMob Console, set **Automatic refresh** to **Disabled** in your AdMob ad unit settings so Google's server-side refresh and the app's 45-second timer do not overlap.

Follow these exact steps in **Google AdMob Console**:
1. Open **Apps** → select **Arrow Escape**.
2. Go to **Ad units** and click your **Home Banner** ad unit.
3. Expand **Advanced settings**.
4. Find **Automatic refresh** and select **Disabled** (instead of *Google optimized* or *Custom*).
5. Click **Save**.

**Why this matters:**
- `src/components/HomeBannerAd.tsx` already refreshes the banner on every screen return to Home and every **45 seconds** (`BANNER_REFRESH_INTERVAL_MS = 45_000`), strictly within Google's permitted **30–120 second** refresh policy.
- The in-app timer automatically pauses whenever the app is backgrounded (`AppState !== 'active'`), a modal or fullscreen ad is open, or a banner click overlay is active, and never rapid-retries on load failure.
- Leaving AdMob Console's **Automatic refresh** enabled alongside the in-app 45-second timer can cause overlapping refreshes shorter than 30 seconds, which violates AdMob policy. Always keep Console Automatic Refresh **Disabled** when using the in-app timer (or remove the in-app 45-second interval if you prefer Console-managed refresh instead).

### 3. Replace Test App IDs in `app.json` and `AndroidManifest.xml`

1. In `native_proj/app.json`, replace the Google test App IDs (`ca-app-pub-3940256099942544~3347511713` for Android and `ca-app-pub-3940256099942544~1458002511` for iOS) in **both** places:
   - Inside `expo.plugins` → `["react-native-google-mobile-ads", { "androidAppId": "...", "iosAppId": "..." }]`
   - Inside the top-level `"react-native-google-mobile-ads"` block (`"android_app_id"` and `"ios_app_id"`).
2. In `native_proj/android/app/src/main/AndroidManifest.xml`, update:
   ```xml
   <meta-data
     android:name="com.google.android.gms.ads.APPLICATION_ID"
     android:value="ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY"
     tools:replace="android:value"
   />
   ```

### 4. Replace Test Ad Unit IDs in `src/utils/admobService.ts`

In `native_proj/src/utils/admobService.ts`:
- Replace the test unit ID constants (`TEST_ADAPTIVE_BANNER_UNIT_ID`, `TEST_REWARDED_UNIT_ID`, `TEST_INTERSTITIAL_UNIT_ID`) with your live production Ad Unit IDs (use `__DEV__` to keep `sdk.TestIds.*` during local development and your live IDs only in release builds):
  - **Banner**: `getBannerAdModule()` — return `sdk.TestIds.ADAPTIVE_BANNER` when `__DEV__` is true, and your live Banner Unit ID in production.
  - **Rewarded**: `startRewardedPreload()` — return `sdk.TestIds.REWARDED` when `__DEV__` is true, and your live Rewarded Unit ID in production.
  - **Interstitial**: `startInterstitialPreload()` — return `sdk.TestIds.INTERSTITIAL` when `__DEV__` is true, and your live Interstitial Unit ID in production.

### 5. Pre-Release Checklist (Google Play Store)

- Host your legal HTML pages (`privacy-policy.html`, `terms-of-service.html`, `data-safety.html`, `support.html`) and replace the `#` placeholders in `src/components/Modals.tsx` (`LEGAL_LINKS`).
- Publish an `app-ads.txt` file on your developer website matching your AdMob Publisher ID (`pub-XXXXXXXXXXXXXXXX`).
- Complete the **App Content → Data Safety** and **Advertising ID** declarations in Google Play Console.
- Build a release AAB (`npx eas build --platform android --profile production`) and verify ads on a test device before rollout.

---

## Project Structure

```text
native_proj/
├── App.tsx                             # Root ErrorBoundary, GestureHandlerRootView & SafeAreaProvider
├── app.json                            # Expo & AdMob configuration (portrait lock, package ID)
├── eas.json                            # EAS preview & production build profiles
├── babel.config.js                     # Expo SDK 58 Babel preset
├── package.json                        # React Native & Expo dependencies
├── tsconfig.json                       # TypeScript configuration
├── README.md                           # Setup, build & AdMob production guide
├── android/                            # Native Android project (MainActivity clean exit, ProGuard rules)
└── src/
    ├── App.tsx                         # AsyncStorage persistence, navigation, BackHandler, modals
    ├── types/
    │   └── game.ts                     # Arrow, level, settings, progress & ad placement types
    ├── utils/
    │   ├── admobService.ts             # Expo Go-safe AdMob SDK wrapper (Banner, Rewarded, Interstitial)
    │   ├── puzzleGenerator.ts          # Mulberry32 seeded generator & solvability solver
    │   ├── arrowGeometry.ts            # Rounded bend polyline builder & path slicer
    │   └── soundAndHaptics.ts          # expo-haptics + expo-audio WAV sound synthesizer
    └── components/
        ├── HomeScreen.tsx              # Home menu with floating SVG board preview & bottom banner
        ├── HomeBannerAd.tsx            # Anchored Adaptive Banner (screen-change + 45s foreground refresh)
        ├── GameplayScreen.tsx          # Full-bleed Skia Canvas, pinch/pan/tap gestures, HUD, modals
        ├── LevelCompleteModal.tsx      # Victory celebration screen with back-button & bonus ad support
        ├── AnimatedPathArrow.tsx       # UI-thread Skia PathBuilder arrow escape/rebound runner
        ├── ConfettiBurst.tsx           # Native-driver celebratory confetti overlay
        └── Modals.tsx                  # Settings modal (audio/haptics toggles, legal links, reset)
```
