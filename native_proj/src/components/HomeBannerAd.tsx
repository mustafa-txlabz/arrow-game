import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus, StyleSheet, View } from 'react-native';
import type { BannerAd as BannerAdInstance } from 'react-native-google-mobile-ads';
import {
  getBannerAdModule,
  initializeAdMob,
  isAdMobInitialized,
} from '../utils/admobService';

interface HomeBannerAdProps {
  /** Incremented every time the user navigates to or returns to the Home screen */
  refreshKey: number;
  /** True while modals or fullscreen ads occlude the Home screen */
  paused?: boolean;
}

/**
 * Google AdMob allows banner auto-refresh intervals between 30s and 120s,
 * provided refreshes only occur while the banner is actively visible on screen.
 */
const BANNER_REFRESH_INTERVAL_MS = 45_000;

/**
 * Home screen bottom AdMob Banner.
 * - Expo Go safe: dynamically resolves BannerAd only when native AdMob is linked.
 * - Refreshes on every screen return (`refreshKey` / remount) and every 45 seconds
 *   while active, visible, and unobstructed.
 * - Pauses automatically when the app backgrounds, a modal/ad is open, or the
 *   user taps into the banner overlay.
 */
export function HomeBannerAd({
  refreshKey,
  paused = false,
}: HomeBannerAdProps) {
  const bannerModule = useMemo(() => getBannerAdModule(), []);
  const bannerRef = useRef<BannerAdInstance | null>(null);
  const lastHandledRefreshKeyRef = useRef<number>(refreshKey);

  const [sdkReady, setSdkReady] = useState<boolean>(
    () => Boolean(bannerModule) && isAdMobInitialized()
  );
  const [appActive, setAppActive] = useState<boolean>(
    AppState.currentState === 'active'
  );
  const [adOverlayOpen, setAdOverlayOpen] = useState(false);

  // Wait for MobileAds SDK initialization before rendering the first banner request.
  // Defers briefly on cold launch to match App.tsx's post-hydration startup window.
  useEffect(() => {
    if (!bannerModule || sdkReady) return;
    let mounted = true;

    const timer = setTimeout(() => {
      void initializeAdMob().then((initialized) => {
        if (mounted && initialized) {
          setSdkReady(true);
        }
      });
    }, 400);

    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [bannerModule, sdkReady]);

  // Track foreground/background state so we never refresh while off-screen
  useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      (nextState: AppStateStatus) => {
        const active = nextState === 'active';
        setAppActive(active);
        if (active) {
          // Clear overlay lock if an external ad click left the app without firing onAdClosed
          setAdOverlayOpen(false);
        }
      }
    );
    return () => {
      subscription.remove();
    };
  }, []);

  // Refresh immediately if refreshKey changes while Home remains mounted
  useEffect(() => {
    if (lastHandledRefreshKeyRef.current === refreshKey) {
      return;
    }
    lastHandledRefreshKeyRef.current = refreshKey;

    if (!sdkReady || paused || !appActive || adOverlayOpen) {
      return;
    }

    try {
      bannerRef.current?.load();
    } catch {
      // Best-effort refresh; never crash UI
    }
  }, [refreshKey, sdkReady, paused, appActive, adOverlayOpen]);

  // Policy-compliant 45-second auto-refresh while banner is visible & foregrounded
  useEffect(() => {
    if (!bannerModule || !sdkReady || paused || !appActive || adOverlayOpen) {
      return;
    }

    const intervalId = setInterval(() => {
      try {
        bannerRef.current?.load();
      } catch {
        // Best-effort refresh; never crash UI
      }
    }, BANNER_REFRESH_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
    };
  }, [bannerModule, sdkReady, paused, appActive, adOverlayOpen, refreshKey]);

  const requestOptions = useMemo(
    () => ({
      requestNonPersonalizedAdsOnly: true,
    }),
    []
  );

  // Keep consistent vertical spacing on Expo Go / unsupported runtimes without fake ad UI
  if (!bannerModule || !sdkReady) {
    return <View style={styles.slot} />;
  }

  const { BannerAd, BannerAdSize, unitId } = bannerModule;

  return (
    <View style={styles.slot}>
      <BannerAd
        ref={bannerRef}
        unitId={unitId}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        requestOptions={requestOptions}
        onAdOpened={() => setAdOverlayOpen(true)}
        onAdClosed={() => setAdOverlayOpen(false)}
        onAdFailedToLoad={() => {
          // Do not rapid-retry on error; wait for next 45s cycle or screen revisit
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  slot: {
    width: '100%',
    minHeight: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
