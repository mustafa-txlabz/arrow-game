import { useMemo } from 'react';
import { motion } from 'motion/react';
import type { ArrowTile, Difficulty } from '../types/game';
import {
  BOARD_PAD,
  BOARD_VIEWBOX,
  buildArrowGeometry,
  buildHeadPathString,
} from '../utils/arrowGeometry';

interface LevelCompleteModalProps {
  visible: boolean;
  level: number;
  lives: number;
  totalArrows: number;
  gridSize: number;
  difficulty: Difficulty;
  solvedArrows: ArrowTile[];
  onNextLevel: () => void;
  onBackHome: () => void;
}

const BACKDROP_CONFETTI = [
  { x: '11%', y: '10%', w: 12, h: 6, r: '-24deg', color: '#FDE047' },
  { x: '26%', y: '6%', w: 10, h: 6, r: '32deg', color: '#F472B6' },
  { x: '70%', y: '7%', w: 12, h: 6, r: '-40deg', color: '#86EFAC' },
  { x: '88%', y: '13%', w: 11, h: 6, r: '18deg', color: '#A5F3FC' },
  { x: '8%', y: '23%', w: 10, h: 5, r: '48deg', color: '#C4B5FD' },
  { x: '91%', y: '26%', w: 12, h: 6, r: '-15deg', color: '#F472B6' },
  { x: '14%', y: '34%', w: 11, h: 5, r: '-32deg', color: '#67E8F9' },
  { x: '84%', y: '36%', w: 12, h: 6, r: '26deg', color: '#FDE047' },
  { x: '10%', y: '72%', w: 11, h: 6, r: '22deg', color: '#86EFAC' },
  { x: '87%', y: '70%', w: 12, h: 6, r: '-28deg', color: '#F9A8D4' },
  { x: '20%', y: '86%', w: 10, h: 5, r: '-18deg', color: '#FDE047' },
  { x: '80%', y: '88%', w: 11, h: 6, r: '36deg', color: '#67E8F9' },
];

/**
 * Full-screen Blue Sunburst Victory Screen matching classic Arrow Escape:
 * - Radiant blue sunburst backdrop with festive confetti
 * - Clean bold "Level Completed!" heading (no tagline clutter)
 * - White rounded square card displaying the exact solved puzzle vector silhouette
 * - White pill "New Game" primary CTA + "Main" secondary action
 */
export function LevelCompleteModal({
  visible,
  gridSize,
  solvedArrows,
  onNextLevel,
  onBackHome,
}: LevelCompleteModalProps) {
  const puzzlePaths = useMemo(() => {
    if (!visible || solvedArrows.length === 0) {
      return { stemD: '', headD: '', strokeWidth: 3.5, headStrokeWidth: 1 };
    }
    const cellStep = (BOARD_VIEWBOX - BOARD_PAD * 2) / Math.max(1, gridSize);
    const strokeWidth = Math.min(5.2, Math.max(1.85, cellStep * 0.155));
    const arrowTipScale = Math.min(1.24, Math.max(0.36, cellStep / 30));
    const headStrokeWidth = Math.max(0.55, 1.15 * arrowTipScale);

    const stems: string[] = [];
    const heads: string[] = [];

    for (let i = 0; i < solvedArrows.length; i++) {
      const a = solvedArrows[i];
      const geom = buildArrowGeometry(a.cells, a.dir, cellStep);
      stems.push(geom.restD);
      heads.push(
        buildHeadPathString(
          geom.restHead.x,
          geom.restHead.y,
          (geom.restHead.angle * Math.PI) / 180,
          arrowTipScale
        )
      );
    }

    return {
      stemD: stems.join(' '),
      headD: heads.join(' '),
      strokeWidth,
      headStrokeWidth,
    };
  }, [visible, gridSize, solvedArrows]);

  if (!visible) return null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.22 }}
      className="safe-top safe-bottom absolute inset-0 z-30 flex flex-col items-center justify-center overflow-hidden px-6"
      style={{
        background:
          'radial-gradient(circle at 50% 48%, #3EB9FF 0%, #0A84FF 52%, #0066E0 100%)',
      }}
    >
      {/* Crisp Radial Sunburst Rays */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'repeating-conic-gradient(from -7.5deg at 50% 48%, rgba(255,255,255,0.12) 0deg 14deg, transparent 14deg 28deg)',
        }}
      />

      {/* Soft center glow behind puzzle card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 h-[320px] w-[320px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-200/25 blur-2xl"
      />

      {/* Festive Confetti Accents */}
      {BACKDROP_CONFETTI.map((c, idx) => (
        <span
          key={idx}
          aria-hidden="true"
          className="pointer-events-none absolute rounded-[2px] opacity-90"
          style={{
            left: c.x,
            top: c.y,
            width: c.w,
            height: c.h,
            backgroundColor: c.color,
            transform: `rotate(${c.r})`,
          }}
        />
      ))}

      <motion.div
        initial={{ scale: 0.9, opacity: 0, y: 12 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 21 }}
        className="relative z-10 flex w-full max-w-[310px] flex-col items-center text-center"
      >
        <h2 className="font-display text-[32px] font-extrabold tracking-tight text-white drop-shadow-[0_3px_10px_rgba(0,45,120,0.28)]">
          Level Completed!
        </h2>

        {/* Exact Solved Puzzle Snapshot Card */}
        <div className="mt-6 flex aspect-square w-[248px] items-center justify-center rounded-[26px] bg-white p-4 shadow-[0_20px_44px_-10px_rgba(0,38,110,0.36)]">
          <svg
            viewBox={`0 0 ${BOARD_VIEWBOX} ${BOARD_VIEWBOX}`}
            className="h-full w-full"
            role="img"
            aria-label="Solved puzzle preview"
          >
            {puzzlePaths.stemD && (
              <path
                d={puzzlePaths.stemD}
                fill="none"
                stroke="#0F172A"
                strokeWidth={puzzlePaths.strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {puzzlePaths.headD && (
              <path
                d={puzzlePaths.headD}
                fill="#0F172A"
                stroke="#0F172A"
                strokeWidth={puzzlePaths.headStrokeWidth}
                strokeLinejoin="round"
              />
            )}
          </svg>
        </div>

        {/* Primary White Pill "New Game" CTA */}
        <button
          type="button"
          onClick={onNextLevel}
          className="mt-9 flex h-14 w-full items-center justify-center rounded-full bg-white px-6 text-[18px] font-extrabold tracking-tight text-[#0A84FF] shadow-[0_12px_28px_-6px_rgba(0,42,120,0.34)] transition-transform active:scale-96"
        >
          New Game
        </button>

        {/* Secondary "Main" Text Action */}
        <button
          type="button"
          onClick={onBackHome}
          className="mt-3.5 flex h-10 items-center justify-center px-6 text-[17px] font-bold text-white/95 transition-opacity hover:text-white active:opacity-75"
        >
          Main
        </button>
      </motion.div>
    </motion.div>
  );
}
