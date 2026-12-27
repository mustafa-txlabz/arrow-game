import { Lightbulb, Play, Settings, Video } from 'lucide-react';
import { BrandMark } from './BrandMark';
import type { PlayerProgress } from '../types/game';

interface HomeScreenProps {
  progress: PlayerProgress;
  onPlay: () => void;
  onOpenSettings: () => void;
  onWatchFreeHintAd: () => void;
}

/**
 * Clean minimalist light-mode Home Screen / Main Menu for Arrow Escape.
 * Matches the active Gameplay Screen's off-white canvas, white card frames,
 * dark navy typography, and electric-blue accents.
 */
export function HomeScreen({
  progress,
  onPlay,
  onOpenSettings,
  onWatchFreeHintAd,
}: HomeScreenProps) {
  const isReturningPlayer = progress.currentLevel > 1;

  return (
    <div className="safe-top safe-bottom relative flex h-full w-full flex-col justify-between overflow-hidden bg-[#F5F8FC] px-5 py-4 text-slate-900">
      {/* Subtle soft ambient tint behind hero */}
      <div
        className="pointer-events-none absolute -top-20 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-sky-200/45 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute bottom-16 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-emerald-100/50 blur-3xl"
        aria-hidden="true"
      />

      {/* Top Header Bar */}
      <header className="relative z-10 mt-4 flex items-center justify-between sm:mt-1">
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open settings"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#2589FF] shadow-[0_6px_18px_-4px_rgba(15,23,42,0.08)] ring-1 ring-slate-200/80 transition-transform active:scale-95"
        >
          <Settings className="h-5 w-5 stroke-[2.2]" />
        </button>

        <button
          type="button"
          onClick={onWatchFreeHintAd}
          aria-label="Watch ad for 1 free hint"
          className={`flex items-center gap-1.5 rounded-full py-1.5 pr-2 pl-3 text-slate-800 shadow-[0_6px_18px_-4px_rgba(15,23,42,0.06)] ring-1 transition-transform active:scale-95 ${
            progress.hints === 0
              ? 'bg-emerald-50 ring-emerald-300'
              : 'bg-white ring-slate-200/80'
          }`}
        >
          <Lightbulb className="h-4 w-4 text-[#2589FF]" aria-hidden="true" />
          <span className="font-mono-tabular text-sm font-bold">
            {progress.hints}
          </span>
          <span className="flex items-center gap-0.5 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
            <Video className="h-2.5 w-2.5 stroke-[2.5]" aria-hidden="true" />
            <span>+1</span>
          </span>
        </button>
      </header>

      {/* Hero / Brand Section */}
      <section className="relative z-10 my-auto flex flex-col items-center text-center">
        <h1 className="font-display text-balance text-4xl font-extrabold tracking-wider text-slate-900">
          ARROW{' '}
          <span className="bg-gradient-to-r from-[#2589FF] via-sky-500 to-emerald-500 bg-clip-text text-transparent drop-shadow-[0_6px_16px_rgba(37,137,255,0.25)]">
            ESCAPE
          </span>
        </h1>

        {/* Unified Arrow Escape brand mark */}
        <div className="animate-float-slow relative mt-7">
          <BrandMark size={160} />
        </div>

        {/* Primary CTA */}
        <div className="mt-8 w-full max-w-[300px]">
          <button
            type="button"
            onClick={onPlay}
            className="animate-pulse-cta flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-[#2589FF] via-sky-500 to-blue-600 px-6 text-base font-extrabold tracking-wider text-white transition-transform active:scale-95"
          >
            <Play className="h-5 w-5 fill-white" aria-hidden="true" />
            <span>
              {isReturningPlayer ? `CONTINUE · LV ${progress.currentLevel}` : 'TAP TO PLAY'}
            </span>
          </button>
        </div>
      </section>

      {/* Bottom layout spacer mirroring native Home banner slot */}
      <div className="relative z-10 min-h-[60px] w-full pt-2" aria-hidden="true" />
    </div>
  );
}
