# Arrow Escape

A minimalist, mobile-first Tap Away puzzle game built with React, TypeScript, Tailwind CSS, Motion, and a standalone **React Native / Expo SDK 58** (`native_proj`) companion app for native iOS & Android release.

---

## 1. Project Overview

**Arrow Escape** challenges players to untangle densely packed, procedurally generated arrow mazes step by step without running out of lives.

- **App Name:** Arrow Escape
- **Package ID / Bundle ID:** `com.arrowescape.game`
- **Orientation:** Strictly locked to **Portrait** mode.
- **Core Features & Unique Mechanics:**
  - **Procedural Auto-Generated Levels (`Mulberry32` PRNG):** Infinite seeded progression scaling rapidly from `6x6` (~11 arrows) through `24x24` (`Lv 76–100`), then expanding every 40 levels up to a `32x32` cap (`Lv 221+`, ~300–330+ arrows at ~90–95% fill) with guaranteed deadlock-free solvability.
  - **Physics Escape & Collision Mechanics:** Smooth escaping animations along rounded L/U tracks, collision forward-bump and backward penalty shake with expanding impact ripple rings, and permanent red coloring for blocked arrows after the first penalty.
  - **Sightline Guide Lines Toggle:** Interactive button next to Hint that extends laser-straight guide lines past screen borders when toggled, auto-deactivating on the next arrow tap.
  - **Unified Brand Identity:** Crisp minimalist electric-blue squircle tile with interlocking white and mint-emerald escaping arrows, applied across Home Screen, Splash Screen, Web Favicons, PWA Manifest, and native launchers.
  - **Linkable Legal & Support Pages:** Fully integrated static HTML pages in `/public/` (`privacy-policy.html`, `terms-of-service.html`, `data-safety.html`, `support.html`) linked directly from the in-game Settings modal.
  - **Monetization & Feedback:** Google AdMob integration (Adaptive Banners, Rewarded Ads for hints/revives, Interstitial Ads between levels), synthesized audio SFX, and tactile haptic feedback.

---

## 2. Local Development & Testing (Web)

Install dependencies and launch the Vite development server on port `3000`:

```bash
# 1. Install dependencies
npm install

# 2. Start local dev server
npm run dev
```

Open `http://localhost:3000` in your browser to playtest levels, audio/UI flows, and pinch-to-zoom interactions.

To verify TypeScript types and build:

```bash
npm run lint
npm run build
```

---

## 3. Native App Companion (`native_proj`)

For native iOS and Android deployment, Arrow Escape includes a dedicated **React Native / Expo SDK 58** codebase located in `/native_proj/`. 

Instead of Capacitor, the native app uses `@shopify/react-native-skia` and `react-native-reanimated` for 120fps GPU-accelerated rendering and fluid pinch/pan gestures.

- **For full setup, EAS build instructions, local Expo Go running, and AdMob production configuration**, please refer to the [Native Project README](./native_proj/README.md).
