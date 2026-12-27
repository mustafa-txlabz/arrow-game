import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SplashScreen from 'expo-splash-screen';
import { BrandMark } from './components/BrandMark';
import { GameplayScreen } from './components/GameplayScreen';
import { HomeScreen } from './components/HomeScreen';
import { SettingsModal } from './components/Modals';
import type {
  AdPlacement,
  GameSettings,
  PlayerProgress,
  ScreenView,
} from './types/game';
import {
  initializeAdMob,
  isAdMobSupported,
  showInterstitialAd,
  showRewardedAd,
} from './utils/admobService';
import { feedback } from './utils/soundAndHaptics';

const PROGRESS_STORAGE_KEY = 'arrow_escape_progress_v1';
const SETTINGS_STORAGE_KEY = 'arrow_escape_settings_v1';
const EXIT_CONFIRM_WINDOW_MS = 2000;
const MIN_SPLASH_DURATION_MS = 550;

const DEFAULT_PROGRESS: PlayerProgress = {
  currentLevel: 1,
  highestUnlockedLevel: 1,
  hints: 3,
};

const DEFAULT_SETTINGS: GameSettings = {
  sfx: true,
  music: false,
  haptics: true,
};

function sanitizeProgress(raw: string | null): PlayerProgress {
  if (!raw) return DEFAULT_PROGRESS;
  try {
    const parsed = JSON.parse(raw) as Partial<PlayerProgress>;
    return {
      currentLevel:
        typeof parsed.currentLevel === 'number' && parsed.currentLevel >= 1
          ? parsed.currentLevel
          : DEFAULT_PROGRESS.currentLevel,
      highestUnlockedLevel:
        typeof parsed.highestUnlockedLevel === 'number' &&
        parsed.highestUnlockedLevel >= 1
          ? parsed.highestUnlockedLevel
          : DEFAULT_PROGRESS.highestUnlockedLevel,
      hints:
        typeof parsed.hints === 'number' && parsed.hints >= 0
          ? parsed.hints
          : DEFAULT_PROGRESS.hints,
    };
  } catch {
    return DEFAULT_PROGRESS;
  }
}

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [currentScreen, setCurrentScreen] = useState<ScreenView>('home');
  const [progress, setProgress] = useState<PlayerProgress>(DEFAULT_PROGRESS);
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [homeVisitKey, setHomeVisitKey] = useState(0);
  const [adBusy, setAdBusy] = useState(false);
  const [adNotice, setAdNotice] = useState<string | null>(null);

  const adBusyRef = useRef(false);
  const exitingRef = useRef(false);
  const lastBackPressRef = useRef(0);
  const progressRef = useRef<PlayerProgress>(DEFAULT_PROGRESS);
  const settingsRef = useRef<GameSettings>(DEFAULT_SETTINGS);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  progressRef.current = progress;
  settingsRef.current = settings;

  const showAdNotice = useCallback((message: string, durationMs = 3400) => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    setAdNotice(message);
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setAdNotice(null);
    }, durationMs);
  }, []);

  // Clean up toast timer on unmount
  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  // Defer Google AdMob SDK startup until after initial hydration & first frame render
  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      void initializeAdMob();
    }, 350);
    return () => clearTimeout(timer);
  }, [hydrated]);

  // Load persisted progress and settings from AsyncStorage on startup
  useEffect(() => {
    let active = true;
    const bootStartedAt = Date.now();
    (async () => {
      try {
        const [rawProgress, rawSettings] = await Promise.all([
          AsyncStorage.getItem(PROGRESS_STORAGE_KEY),
          AsyncStorage.getItem(SETTINGS_STORAGE_KEY),
        ]);
        if (!active) return;
        const nextProgress = sanitizeProgress(rawProgress);
        progressRef.current = nextProgress;
        setProgress(nextProgress);
        if (rawSettings) {
          const parsedSettings = JSON.parse(rawSettings) as Partial<GameSettings>;
          const nextSettings = { ...DEFAULT_SETTINGS, ...parsedSettings };
          settingsRef.current = nextSettings;
          setSettings(nextSettings);
        }
      } catch {
        // Fallback cleanly to defaults
      } finally {
        // Keep splash visible briefly so cold launch transitions smoothly
        const elapsed = Date.now() - bootStartedAt;
        const remaining = MIN_SPLASH_DURATION_MS - elapsed;
        if (remaining > 0) {
          await new Promise((resolve) => setTimeout(resolve, remaining));
        }
        if (active) setHydrated(true);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (hydrated) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [hydrated]);

  useEffect(() => {
    feedback.updateSettings(settings);
    if (!hydrated) return;
    AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings)).catch(
      () => {}
    );
  }, [settings, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    AsyncStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress)).catch(
      () => {}
    );
  }, [progress, hydrated]);

  const navigateTo = useCallback((screen: ScreenView) => {
    feedback.unlock();
    feedback.playTap();
    setCurrentScreen(screen);
    if (screen === 'home') {
      setHomeVisitKey((prev) => prev + 1);
    }
  }, []);

  const handleLevelComplete = useCallback(() => {
    setProgress((prev) => {
      const nextLevel = prev.currentLevel + 1;
      return {
        ...prev,
        currentLevel: nextLevel,
        highestUnlockedLevel: Math.max(prev.highestUnlockedLevel, nextLevel),
      };
    });
  }, []);

  const handleConsumeHint = useCallback((): boolean => {
    if (progress.hints <= 0) return false;
    setProgress((prev) => ({
      ...prev,
      hints: Math.max(0, prev.hints - 1),
    }));
    return true;
  }, [progress.hints]);

  const handleGrantHint = useCallback((amount = 1) => {
    feedback.unlock();
    feedback.playReward();
    setProgress((prev) => ({
      ...prev,
      hints: prev.hints + amount,
    }));
  }, []);

  const handleRequestAd = useCallback(
    async (placement: AdPlacement, onRewarded: () => void) => {
      if (adBusyRef.current) return;

      feedback.unlock();
      feedback.playTap();

      if (placement === 'interstitial_level') {
        if (!isAdMobSupported()) {
          // Never block level progression in Expo Go or unsupported runtimes
          onRewarded();
          return;
        }
        adBusyRef.current = true;
        setAdBusy(true);
        try {
          // Allow active RN Modal to dismiss cleanly before presenting native ad
          await new Promise((r) => setTimeout(r, 140));
          await showInterstitialAd();
        } catch {
          // Never block level progression on ad failure
        } finally {
          adBusyRef.current = false;
          setAdBusy(false);
          onRewarded();
        }
        return;
      }

      // Rewarded ad placements: NEVER grant reward unless SDK confirms completion
      adBusyRef.current = true;
      setAdBusy(true);
      try {
        if (isAdMobSupported()) {
          // Allow RN Modal (Level Complete / Out of Lives) to dismiss before native ad opens
          await new Promise((r) => setTimeout(r, 140));
        }
        const result = await showRewardedAd();
        adBusyRef.current = false;
        setAdBusy(false);

        if (result.rewarded === true) {
          onRewarded();
        } else if (result.message) {
          showAdNotice(result.message);
        }
      } catch {
        adBusyRef.current = false;
        setAdBusy(false);
        showAdNotice('Ad could not be shown. No reward granted.');
      }
    },
    [showAdNotice]
  );

  const handleResetProgress = useCallback(() => {
    feedback.playTap();
    setProgress(DEFAULT_PROGRESS);
    setCurrentScreen('home');
    setHomeVisitKey((prev) => prev + 1);
  }, []);

  // Reset double-back exit timer whenever screen or modal state changes
  useEffect(() => {
    lastBackPressRef.current = 0;
  }, [currentScreen, settingsOpen]);

  // Handle Android hardware Back button & Back gesture across all screens/modals
  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        // Ignore back presses while an ad request or exit teardown is in progress
        if (adBusyRef.current || exitingRef.current) {
          return true;
        }

        // 1. Close Settings modal first if open
        if (settingsOpen) {
          feedback.playTap();
          setSettingsOpen(false);
          return true;
        }

        // 2. From Gameplay screen, return to Home while preserving current level progress
        if (currentScreen === 'game') {
          navigateTo('home');
          return true;
        }

        // 3. On Home screen, require double-press Back within 2 seconds to exit cleanly
        const now = Date.now();
        if (now - lastBackPressRef.current <= EXIT_CONFIRM_WINDOW_MS) {
          exitingRef.current = true;
          lastBackPressRef.current = 0;
          if (noticeTimerRef.current) {
            clearTimeout(noticeTimerRef.current);
            noticeTimerRef.current = null;
          }
          setAdNotice(null);

          // Flush latest level progress & settings to disk BEFORE terminating process
          void (async () => {
            try {
              await AsyncStorage.multiSet([
                [PROGRESS_STORAGE_KEY, JSON.stringify(progressRef.current)],
                [SETTINGS_STORAGE_KEY, JSON.stringify(settingsRef.current)],
              ]);
            } catch {
              // Best-effort flush; progress is also persisted on every state change
            } finally {
              BackHandler.exitApp();
            }
          })();

          return true;
        }

        lastBackPressRef.current = now;
        feedback.unlock();
        feedback.playTap();
        showAdNotice('Press back again to exit', EXIT_CONFIRM_WINDOW_MS);
        return true;
      }
    );

    return () => {
      subscription.remove();
    };
  }, [currentScreen, settingsOpen, navigateTo, showAdNotice]);

  if (!hydrated) {
    return (
      <View style={styles.splashFallback}>
        <BrandMark size={112} />
        <Text style={styles.splashTitle}>
          ARROW <Text style={styles.splashTitleAccent}>ESCAPE</Text>
        </Text>
        <ActivityIndicator
          size="small"
          color="#2589FF"
          style={styles.splashSpinner}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {currentScreen === 'home' && (
        <HomeScreen
          progress={progress}
          bannerRefreshKey={homeVisitKey}
          bannerPaused={settingsOpen || adBusy}
          onPlay={() => navigateTo('game')}
          onOpenSettings={() => {
            feedback.unlock();
            feedback.playTap();
            setSettingsOpen(true);
          }}
          onWatchFreeHintAd={() => {
            void handleRequestAd('rewarded_hint', () => handleGrantHint(1));
          }}
        />
      )}

      {currentScreen === 'game' && (
        <GameplayScreen
          level={progress.currentLevel}
          hints={progress.hints}
          isAdShowing={adBusy}
          onBackHome={() => navigateTo('home')}
          onOpenSettings={() => setSettingsOpen(true)}
          onConsumeHint={handleConsumeHint}
          onGrantHint={handleGrantHint}
          onRequestAd={(placement, cb) => {
            void handleRequestAd(placement, cb);
          }}
          onLevelComplete={handleLevelComplete}
        />
      )}

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onUpdateSettings={(next) => {
          feedback.playTap();
          setSettings(next);
        }}
        onResetProgress={handleResetProgress}
        onClose={() => setSettingsOpen(false)}
      />

      {adBusy && (
        <View style={styles.adLoadingBackdrop}>
          <View style={styles.adLoadingCard}>
            <ActivityIndicator size="small" color="#2589FF" />
            <Text style={styles.adLoadingText}>Loading ad...</Text>
          </View>
        </View>
      )}

      {adNotice && (
        <View pointerEvents="none" style={styles.toastWrap}>
          <View style={styles.toastCard}>
            <Text style={styles.toastText}>{adNotice}</Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F8FC',
  },
  splashFallback: {
    flex: 1,
    backgroundColor: '#F5F8FC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashTitle: {
    marginTop: 20,
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: 1.5,
    color: '#0F172A',
  },
  splashTitleAccent: {
    color: '#2589FF',
  },
  splashSpinner: {
    marginTop: 20,
  },
  adLoadingBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.32)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 40,
  },
  adLoadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 16,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
    elevation: 6,
  },
  adLoadingText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  toastWrap: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 96,
    alignItems: 'center',
    zIndex: 50,
  },
  toastCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 14,
    maxWidth: 340,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 6,
  },
  toastText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 18,
  },
});
