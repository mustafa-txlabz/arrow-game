import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ChevronLeft,
  Heart,
  Lightbulb,
  Navigation2,
  RotateCcw,
  Settings,
  Video,
} from 'lucide-react';
import type { AdPlacement, ArrowTile, GridPoint } from '../types/game';
import {
  ARROW_COLLIDE_HIT_FRACTION,
  ARROW_TRAVEL_SPEED_PX_PER_MS,
  BOARD_PAD,
  BOARD_VIEWBOX,
  buildGridDotsPath,
  cellCenter,
  computeArrowGuideSegment,
  findNearestArrowAtBoardPoint,
} from '../utils/arrowGeometry';
import {
  buildOccupancyGrid,
  findEscapableArrow,
  generateLevel,
  traceArrowPathFast,
} from '../utils/puzzleGenerator';
import { feedback } from '../utils/soundAndHaptics';
import { AnimatedPathArrow } from './AnimatedPathArrow';
import { ConfettiBurst } from './ConfettiBurst';
import { LevelCompleteModal } from './LevelCompleteModal';

interface GameplayScreenProps {
  level: number;
  hints: number;
  onBackHome: () => void;
  onOpenSettings: () => void;
  onConsumeHint: () => boolean;
  onGrantHint: (amount: number) => void;
  onRequestAd: (placement: AdPlacement, onRewarded: () => void) => void;
  onLevelComplete: () => void;
}

const MAX_LIVES = 3;
const MIN_ZOOM_SCALE = 1;

/**
 * Full-bleed crisp SVG viewBox-camera Gameplay Screen (Web & Capacitor):
 * - Direct SVG viewBox camera zoom & pan (re-tessellated at native DPI with zero bitmap blur)
 * - Edge-to-edge open canvas playfield behind floating bottom Hint & 1.0x Reset controls
 * - Full-distance collision slide + elastic rebound on blocked taps
 */
export function GameplayScreen({
  level,
  hints,
  onBackHome,
  onOpenSettings,
  onConsumeHint,
  onGrantHint,
  onRequestAd,
  onLevelComplete,
}: GameplayScreenProps) {
  const generated = useMemo(() => generateLevel(level), [level]);

  const [arrows, setArrows] = useState<ArrowTile[]>(generated.arrows);
  const [lives, setLives] = useState<number>(MAX_LIVES);
  const [hintTargetId, setHintTargetId] = useState<string | null>(null);
  const [showGuides, setShowGuides] = useState<boolean>(false);
  const [impactFlash, setImpactFlash] = useState<{
    key: number;
    pt: GridPoint;
  } | null>(null);
  const [celebrating, setCelebrating] = useState<boolean>(false);
  const [confettiKey, setConfettiKey] = useState<number>(0);
  const [heartsShakeKey, setHeartsShakeKey] = useState<number>(0);
  const [statusModal, setStatusModal] = useState<'none' | 'cleared' | 'failed'>('none');
  const [focusedArrowId, setFocusedArrowId] = useState<string | null>(null);
  const [tapPulse, setTapPulse] = useState<{
    key: number;
    x: number;
    y: number;
  } | null>(null);

  const timersRef = useRef<number[]>([]);
  const livesRef = useRef<number>(MAX_LIVES);
  const statusModalRef = useRef(statusModal);
  statusModalRef.current = statusModal;
  const arrowsRef = useRef<ArrowTile[]>(generated.arrows);
  arrowsRef.current = arrows;
  const occGridRef = useRef<Uint8Array>(new Uint8Array(0));
  const escapingIdsRef = useRef<Set<string>>(new Set());
  const isAutoEscapingRef = useRef<boolean>(false);
  const autoEscapeSeqRef = useRef<number>(0);
  const holdTimerRef = useRef<number>(0);
  const isPrecisionPreviewRef = useRef<boolean>(false);
  const lastEmptyTapRef = useRef<{ time: number; x: number; y: number }>({
    time: 0,
    x: 0,
    y: 0,
  });
  const suppressSvgClickUntilRef = useRef<number>(0);

  // Direct SVG viewBox camera refs (zero CSS bitmap scaling)
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const layoutRef = useRef<{
    w: number;
    h: number;
    usableH: number;
    baseScale: number;
    baseOx: number;
    baseOy: number;
  }>({
    w: 360,
    h: 520,
    usableH: 430,
    baseScale: 0.9,
    baseOx: 18,
    baseOy: 18,
  });
  const cameraRef = useRef<{ zoom: number; tx: number; ty: number }>({
    zoom: 1,
    tx: 18,
    ty: 18,
  });
  const camAnimRafRef = useRef<number>(0);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{
    mode: 'none' | 'pan' | 'pinch';
    startDist: number;
    startZoom: number;
    startTx: number;
    startTy: number;
    startMidX: number;
    startMidY: number;
    startFocusBx: number;
    startFocusBy: number;
    moved: boolean;
  }>({
    mode: 'none',
    startDist: 0,
    startZoom: 1,
    startTx: 0,
    startTy: 0,
    startMidX: 0,
    startMidY: 0,
    startFocusBx: BOARD_VIEWBOX * 0.5,
    startFocusBy: BOARD_VIEWBOX * 0.5,
    moved: false,
  });
  const suppressTapUntilRef = useRef<number>(0);

  const maxZoomScale = useMemo(
    () => Math.min(8.0, Math.max(2.6, generated.gridSize * 0.25)),
    [generated.gridSize]
  );

  const clampCamera = useCallback(
    (nextZoom: number, nextTx: number, nextTy: number) => {
      const { w, h, usableH, baseScale, baseOx, baseOy } = layoutRef.current;
      const z = Math.min(maxZoomScale, Math.max(MIN_ZOOM_SCALE, nextZoom));
      if (z <= 1.0005) {
        return { zoom: 1, tx: baseOx, ty: baseOy };
      }
      const t = Math.min(1, (z - 1) / 0.25);
      const scaledBoard = BOARD_VIEWBOX * baseScale * z;
      const freeMinTx = Math.min(baseOx, w * 0.36 - scaledBoard);
      const freeMaxTx = Math.max(baseOx, w * 0.64);
      const freeMinTy = Math.min(baseOy, usableH * 0.36 - scaledBoard);
      const freeMaxTy = Math.max(baseOy, h * 0.66);

      const minTx = baseOx + (freeMinTx - baseOx) * t;
      const maxTx = baseOx + (freeMaxTx - baseOx) * t;
      const minTy = baseOy + (freeMinTy - baseOy) * t;
      const maxTy = baseOy + (freeMaxTy - baseOy) * t;

      return {
        zoom: z,
        tx: Math.max(minTx, Math.min(maxTx, nextTx)),
        ty: Math.max(minTy, Math.min(maxTy, nextTy)),
      };
    },
    [maxZoomScale]
  );

  const applyCameraViewBox = useCallback(
    (next: { zoom: number; tx: number; ty: number }) => {
      cameraRef.current = next;
      const { w, h, baseScale } = layoutRef.current;
      const totalScale = Math.max(0.001, baseScale * next.zoom);
      const vbX = -next.tx / totalScale;
      const vbY = -next.ty / totalScale;
      const vbW = w / totalScale;
      const vbH = h / totalScale;
      if (svgRef.current) {
        svgRef.current.setAttribute(
          'viewBox',
          `${vbX.toFixed(3)} ${vbY.toFixed(3)} ${vbW.toFixed(3)} ${vbH.toFixed(3)}`
        );
      }
    },
    []
  );

  const animateCameraTo = useCallback(
    (target: { zoom: number; tx: number; ty: number }, durationMs = 220) => {
      cancelAnimationFrame(camAnimRafRef.current);
      const start = { ...cameraRef.current };
      const t0 = performance.now();
      const tick = (now: number) => {
        const raw = Math.min(1, (now - t0) / durationMs);
        const eased = 1 - Math.pow(1 - raw, 3);
        applyCameraViewBox({
          zoom: start.zoom + (target.zoom - start.zoom) * eased,
          tx: start.tx + (target.tx - start.tx) * eased,
          ty: start.ty + (target.ty - start.ty) * eased,
        });
        if (raw < 1) {
          camAnimRafRef.current = requestAnimationFrame(tick);
        }
      };
      camAnimRafRef.current = requestAnimationFrame(tick);
    },
    [applyCameraViewBox]
  );

  const resetZoomTransform = useCallback(
    (animated = false) => {
      cancelAnimationFrame(camAnimRafRef.current);
      pointersRef.current.clear();
      gestureRef.current.mode = 'none';
      gestureRef.current.moved = false;
      const { baseOx, baseOy } = layoutRef.current;
      if (animated) {
        animateCameraTo({ zoom: 1, tx: baseOx, ty: baseOy }, 220);
      } else {
        applyCameraViewBox({ zoom: 1, tx: baseOx, ty: baseOy });
      }
    },
    [animateCameraTo, applyCameraViewBox]
  );

  // Sync playfield layout dimensions cleanly on mount & resize
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateLayout = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w <= 0 || h <= 0) return;
      const usableH = Math.max(180, h - 84);
      const fit = Math.max(180, Math.min(w - 20, usableH - 12));
      const nextBaseScale = fit / BOARD_VIEWBOX;
      const nextOx = (w - fit) * 0.5;
      const nextOy = Math.max(8, (usableH - fit) * 0.5);

      const prevOx = layoutRef.current.baseOx;
      const prevOy = layoutRef.current.baseOy;
      layoutRef.current = {
        w,
        h,
        usableH,
        baseScale: nextBaseScale,
        baseOx: nextOx,
        baseOy: nextOy,
      };

      const curr = cameraRef.current;
      if (curr.zoom <= 1.005) {
        applyCameraViewBox({ zoom: 1, tx: nextOx, ty: nextOy });
      } else {
        applyCameraViewBox({
          zoom: curr.zoom,
          tx: curr.tx + (nextOx - prevOx),
          ty: curr.ty + (nextOy - prevOy),
        });
      }
    };

    updateLayout();
    const ro = new ResizeObserver(updateLayout);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(camAnimRafRef.current);
    };
  }, [applyCameraViewBox]);

  const scheduleTimeout = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  };

  const clearScheduledTimeouts = () => {
    autoEscapeSeqRef.current += 1;
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = 0;
    }
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  };

  useEffect(() => {
    clearScheduledTimeouts();
    occGridRef.current = buildOccupancyGrid(generated.arrows, generated.gridSize);
    escapingIdsRef.current.clear();
    isAutoEscapingRef.current = false;
    isPrecisionPreviewRef.current = false;
    arrowsRef.current = generated.arrows;
    setArrows(generated.arrows);
    setLives(MAX_LIVES);
    livesRef.current = MAX_LIVES;
    setHintTargetId(null);
    setShowGuides(false);
    setFocusedArrowId(null);
    setTapPulse(null);
    setImpactFlash(null);
    setCelebrating(false);
    setHeartsShakeKey(0);
    setStatusModal('none');
    resetZoomTransform(false);
    return clearScheduledTimeouts;
  }, [generated, resetZoomTransform]);

  // Native non-passive wheel zoom for desktop convenience (crisp SVG viewBox update)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (statusModal !== 'none') return;
      e.preventDefault();
      cancelAnimationFrame(camAnimRafRef.current);
      const rect = el.getBoundingClientRect();
      const fx = e.clientX - rect.left;
      const fy = e.clientY - rect.top;
      const curr = cameraRef.current;
      const { baseScale } = layoutRef.current;
      const curTotalS = baseScale * curr.zoom;
      const bx = (fx - curr.tx) / curTotalS;
      const by = (fy - curr.ty) / curTotalS;

      const factor = Math.exp(-e.deltaY * 0.0022);
      const nextZoom = Math.min(
        maxZoomScale,
        Math.max(MIN_ZOOM_SCALE, curr.zoom * factor)
      );
      const nextTotalS = baseScale * nextZoom;
      const rawTx = fx - bx * nextTotalS;
      const rawTy = fy - by * nextTotalS;
      applyCameraViewBox(clampCamera(nextZoom, rawTx, rawTy));
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [applyCameraViewBox, clampCamera, maxZoomScale, statusModal]);

  const activeArrows = useMemo(
    () => arrows.filter((a) => a.state !== 'escaping'),
    [arrows]
  );

  const cellStep = (BOARD_VIEWBOX - BOARD_PAD * 2) / generated.gridSize;
  const strokeWidth = Math.min(5.0, Math.max(1.1, cellStep * 0.185));
  const arrowTipScale = Math.min(1.22, Math.max(0.24, cellStep / 29));
  const dotRadius = Math.min(2.2, Math.max(0.42, cellStep * 0.044));

  const dotsPathD = useMemo(
    () => buildGridDotsPath(generated.gridSize, cellStep, generated.shapeMask),
    [generated.gridSize, generated.shapeMask, cellStep]
  );

  const guideStrokeWidth = Math.max(0.45, Math.min(0.95, cellStep * 0.055));
  const guidePaths = useMemo(() => {
    if (!showGuides) return null;
    let normalD = '';
    let blockedD = '';
    let activeD = '';
    for (let i = 0; i < arrows.length; i++) {
      const a = arrows[i];
      if (a.state === 'escaping') continue;
      const seg = computeArrowGuideSegment(a, cellStep);
      const chunk = `M ${seg.x1.toFixed(1)} ${seg.y1.toFixed(1)} L ${seg.x2.toFixed(1)} ${seg.y2.toFixed(1)} `;
      if (a.id === hintTargetId || (a.id === focusedArrowId && !a.isBlocked)) {
        activeD += chunk;
      } else if (a.isBlocked) {
        blockedD += chunk;
      } else {
        normalD += chunk;
      }
    }
    return { normalD, blockedD, activeD };
  }, [showGuides, arrows, cellStep, hintTargetId, focusedArrowId]);

  const handleRestartLevel = () => {
    feedback.playTap();
    clearScheduledTimeouts();
    occGridRef.current = buildOccupancyGrid(generated.arrows, generated.gridSize);
    escapingIdsRef.current.clear();
    isAutoEscapingRef.current = false;
    arrowsRef.current = generated.arrows;
    setArrows(generated.arrows);
    setLives(MAX_LIVES);
    livesRef.current = MAX_LIVES;
    setHintTargetId(null);
    setShowGuides(false);
    setImpactFlash(null);
    setCelebrating(false);
    setStatusModal('none');
    resetZoomTransform(false);
  };

  const handleReviveWithFullHearts = useCallback(() => {
    clearScheduledTimeouts();
    isAutoEscapingRef.current = false;
    livesRef.current = MAX_LIVES;
    setLives(MAX_LIVES);
    setImpactFlash(null);
    setArrows((prev) =>
      prev.map((a) => ({
        ...a,
        state: 'idle',
        isBlocked: false,
        bumpDistancePx: undefined,
        bumpDurationMs: undefined,
      }))
    );
    setStatusModal('none');
    feedback.playReward();
  }, []);

  const handleEscapeComplete = useCallback(
    (id: string) => {
      escapingIdsRef.current.delete(id);
      setArrows((prev) => {
        const next = prev.filter((a) => a.id !== id);
        if (next.length === 0) {
          feedback.playLevelClear();
          setCelebrating(true);
          setConfettiKey((k) => k + 1);
          const modalTimer = window.setTimeout(() => {
            setStatusModal('cleared');
            setConfettiKey((k) => k + 1);
          }, 450);
          timersRef.current.push(modalTimer);
        }
        return next;
      });
    },
    []
  );

  const findClearBlockedArrows = useCallback((gridSize: number): ArrowTile[] => {
    const live = arrowsRef.current;
    const occ = occGridRef.current;
    const clearBlocked: ArrowTile[] = [];
    for (let i = 0; i < live.length; i++) {
      const a = live[i];
      if (!a.isBlocked || a.state !== 'idle' || escapingIdsRef.current.has(a.id)) {
        continue;
      }
      if (traceArrowPathFast(occ, a, gridSize).clear) {
        clearBlocked.push(a);
      }
    }
    return clearBlocked;
  }, []);

  const focusArrowInView = useCallback(
    (wave: ArrowTile[]): boolean => {
      const curr = cameraRef.current;
      if (curr.zoom <= 1.08 || wave.length === 0) return false;

      const { w, usableH, baseScale, baseOx, baseOy } = layoutRef.current;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      for (let i = 0; i < wave.length; i++) {
        const a = wave[i];
        for (let j = 0; j < a.cells.length; j++) {
          const c = cellCenter(a.cells[j], cellStep);
          if (c.x < minX) minX = c.x;
          if (c.x > maxX) maxX = c.x;
          if (c.y < minY) minY = c.y;
          if (c.y > maxY) maxY = c.y;
        }
      }

      const curTotalS = baseScale * curr.zoom;
      const sMinX = curr.tx + minX * curTotalS;
      const sMaxX = curr.tx + maxX * curTotalS;
      const sMinY = curr.ty + minY * curTotalS;
      const sMaxY = curr.ty + maxY * curTotalS;

      const pad = 52;
      const fullyVisible =
        sMinX >= pad &&
        sMaxX <= w - pad &&
        sMinY >= pad &&
        sMaxY <= usableH - pad;

      if (fullyVisible && curr.zoom <= 3.0) {
        return false;
      }

      const boxW = (maxX - minX) * curTotalS;
      const boxH = (maxY - minY) * curTotalS;
      if (wave.length > 1 && (boxW > w * 0.72 || boxH > usableH * 0.72)) {
        animateCameraTo({ zoom: 1, tx: baseOx, ty: baseOy }, 320);
        return true;
      }

      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      const targetZoom = Math.min(curr.zoom, 2.35);
      const nextTotalS = baseScale * targetZoom;
      const target = clampCamera(
        targetZoom,
        w * 0.5 - cx * nextTotalS,
        usableH * 0.5 - cy * nextTotalS
      );
      animateCameraTo(target, 320);
      return true;
    },
    [animateCameraTo, cellStep, clampCamera]
  );

  const triggerAutoEscapeCascade = useCallback(
    (delayMs = 360) => {
      const gridSize = generated.gridSize;
      if (statusModalRef.current !== 'none' || livesRef.current <= 0) {
        isAutoEscapingRef.current = false;
        return;
      }

      const initialWave = findClearBlockedArrows(gridSize);
      if (initialWave.length === 0) {
        isAutoEscapingRef.current = false;
        return;
      }

      const cascadeSeq = ++autoEscapeSeqRef.current;
      isAutoEscapingRef.current = true;
      const initialCameraMoved = focusArrowInView(initialWave);
      const initialWait = initialCameraMoved ? Math.max(delayMs, 480) : delayMs;

      const runWave = () => {
        if (cascadeSeq !== autoEscapeSeqRef.current) return;
        if (statusModalRef.current !== 'none' || livesRef.current <= 0) {
          isAutoEscapingRef.current = false;
          return;
        }

        const wave = findClearBlockedArrows(gridSize);
        if (wave.length === 0) {
          scheduleTimeout(() => {
            if (cascadeSeq !== autoEscapeSeqRef.current) return;
            if (findClearBlockedArrows(gridSize).length === 0) {
              isAutoEscapingRef.current = false;
            }
          }, 140);
          return;
        }

        const occ = occGridRef.current;
        const waveIds = new Set<string>();
        for (let i = 0; i < wave.length; i++) {
          const item = wave[i];
          waveIds.add(item.id);
          escapingIdsRef.current.add(item.id);
          for (let j = 0; j < item.cells.length; j++) {
            const pt = item.cells[j];
            occ[pt.r * gridSize + pt.c] = 0;
          }
        }

        feedback.playEscape();
        setHintTargetId((prev) => (prev && waveIds.has(prev) ? null : prev));
        // Clear isBlocked so the arrow turns BLUE as it auto-escapes
        arrowsRef.current = arrowsRef.current.map((a) =>
          waveIds.has(a.id) ? { ...a, isBlocked: false, state: 'escaping' } : a
        );
        setArrows((prev) =>
          prev.map((a) =>
            waveIds.has(a.id) ? { ...a, isBlocked: false, state: 'escaping' } : a
          )
        );

        const nextWave = findClearBlockedArrows(gridSize);
        if (nextWave.length > 0) {
          const nextCameraMoved = focusArrowInView(nextWave);
          scheduleTimeout(runWave, nextCameraMoved ? 400 : 260);
        } else {
          scheduleTimeout(() => {
            if (cascadeSeq !== autoEscapeSeqRef.current) return;
            const delayedWave = findClearBlockedArrows(gridSize);
            if (delayedWave.length === 0) {
              isAutoEscapingRef.current = false;
            } else {
              const moved = focusArrowInView(delayedWave);
              if (moved) {
                scheduleTimeout(runWave, 320);
              } else {
                runWave();
              }
            }
          }, 160);
        }
      };

      scheduleTimeout(runWave, initialWait);
    },
    [findClearBlockedArrows, focusArrowInView, generated.gridSize]
  );

  const handleBlockedComplete = useCallback(
    (id: string) => {
      arrowsRef.current = arrowsRef.current.map((a) =>
        a.id === id
          ? {
              ...a,
              state: 'idle',
              isBlocked: true,
              bumpDistancePx: undefined,
              bumpDurationMs: undefined,
            }
          : a
      );
      setArrows((prev) =>
        prev.map((a) =>
          a.id === id
            ? {
                ...a,
                state: 'idle',
                isBlocked: true,
                bumpDistancePx: undefined,
                bumpDurationMs: undefined,
              }
            : a
        )
      );
      if (livesRef.current === 0) {
        isAutoEscapingRef.current = false;
        setStatusModal('failed');
        return;
      }
      // If the blocker escaped while this arrow was mid-rebound, auto-escape after a short visible beat
      if (findClearBlockedArrows(generated.gridSize).length > 0) {
        triggerAutoEscapeCascade(320);
      }
    },
    [findClearBlockedArrows, generated.gridSize, triggerAutoEscapeCascade]
  );

  const handlePenaltyComplete = useCallback((id: string) => {
    setArrows((prev) =>
      prev.map((a) => (a.id === id ? { ...a, state: 'idle' } : a))
    );
    if (livesRef.current === 0) {
      isAutoEscapingRef.current = false;
      setStatusModal('failed');
    }
  }, []);

  const handleTapArrow = useCallback((arrow: ArrowTile) => {
    if (statusModalRef.current !== 'none') return;
    if (isAutoEscapingRef.current) return;
    if (arrow.state !== 'idle') return;
    if (escapingIdsRef.current.has(arrow.id)) return;
    if (performance.now() < suppressTapUntilRef.current) return;

    feedback.unlock();
    setShowGuides(false);
    const gridSize = generated.gridSize;
    const { clear, blockerCell, freeCells } = traceArrowPathFast(
      occGridRef.current,
      arrow,
      gridSize
    );

    if (clear) {
      escapingIdsRef.current.add(arrow.id);
      const occ = occGridRef.current;
      for (let i = 0; i < arrow.cells.length; i++) {
        const pt = arrow.cells[i];
        occ[pt.r * gridSize + pt.c] = 0;
      }

      feedback.playEscape();
      setHintTargetId((prev) => (prev === arrow.id ? null : prev));

      setArrows((prev) =>
        prev.map((a) => (a.id === arrow.id ? { ...a, state: 'escaping' } : a))
      );

      if (findClearBlockedArrows(gridSize).length > 0) {
        triggerAutoEscapeCascade(360);
      }
      return;
    }

    const isFirstPenalty = !arrow.isBlocked;
    const singleHeadOffset =
      arrow.cells.length === 1 ? Math.min(cellStep * 0.22, 14) : 0;
    const gapCenterDist = (freeCells + 1) * cellStep - singleHeadOffset;
    const tipContactBuffer = Math.max(cellStep * 0.34, strokeWidth * 1.8);
    const bumpDistancePx = Math.max(cellStep * 0.28, gapCenterDist - tipContactBuffer);

    const hitDurationMs = bumpDistancePx / ARROW_TRAVEL_SPEED_PX_PER_MS;
    const bumpDurationMs = Math.max(
      90,
      Math.round(hitDurationMs / ARROW_COLLIDE_HIT_FRACTION)
    );

    feedback.playTap();

    if (blockerCell) {
      scheduleTimeout(() => {
        feedback.playBlocked();
        if (isFirstPenalty) {
          setHeartsShakeKey((k) => k + 1);
        }
        const flashKey = Date.now();
        setImpactFlash({ key: flashKey, pt: blockerCell });
        scheduleTimeout(() => {
          setImpactFlash((curr) =>
            curr && curr.key === flashKey ? null : curr
          );
        }, 360);
      }, Math.round(bumpDurationMs * ARROW_COLLIDE_HIT_FRACTION));
    } else {
      feedback.playBlocked();
      if (isFirstPenalty) {
        setHeartsShakeKey((k) => k + 1);
      }
    }

    if (isFirstPenalty) {
      const nextLives = Math.max(0, livesRef.current - 1);
      livesRef.current = nextLives;
      setLives(nextLives);
    }

    setArrows((prev) =>
      prev.map((a) =>
        a.id === arrow.id
          ? {
              ...a,
              state: 'blocked',
              bumpDistancePx,
              bumpDurationMs,
            }
          : a
      )
    );
  }, [
    cellStep,
    findClearBlockedArrows,
    generated.gridSize,
    strokeWidth,
    triggerAutoEscapeCascade,
  ]);

  const resolveArrowAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const el = viewportRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const curr = cameraRef.current;
      const totalScale = Math.max(0.001, layoutRef.current.baseScale * curr.zoom);
      const vx = (clientX - rect.left - curr.tx) / totalScale;
      const vy = (clientY - rect.top - curr.ty) / totalScale;
      const screenCellPx = cellStep * totalScale;
      const denseAssisted = screenCellPx < 18;
      const maxRadiusBoard = denseAssisted
        ? Math.max(cellStep * 0.9, Math.min(cellStep * 1.55, 22 / totalScale))
        : Math.max(cellStep * 0.72, Math.min(cellStep * 1.1, 18 / totalScale));
      const occ = occGridRef.current;
      const gridSize = generated.gridSize;
      const hit = findNearestArrowAtBoardPoint(
        arrowsRef.current,
        vx,
        vy,
        cellStep,
        maxRadiusBoard,
        (a) => traceArrowPathFast(occ, a, gridSize).clear,
        denseAssisted
      );
      return { hit, vx, vy, denseAssisted, totalScale };
    },
    [cellStep, generated.gridSize]
  );

  const zoomToBoardPoint = useCallback(
    (vx: number, vy: number, targetZoom: number) => {
      const { w, usableH, baseScale } = layoutRef.current;
      const z = Math.min(maxZoomScale, Math.max(MIN_ZOOM_SCALE, targetZoom));
      const totalS = baseScale * z;
      const clamped = clampCamera(z, w * 0.5 - vx * totalS, usableH * 0.5 - vy * totalS);
      animateCameraTo(clamped, 240);
    },
    [animateCameraTo, clampCamera, maxZoomScale]
  );

  const handleSvgArrowTap = useCallback(
    (arrow: ArrowTile) => {
      if (performance.now() < suppressSvgClickUntilRef.current) return;
      handleTapArrow(arrow);
    },
    [handleTapArrow]
  );

  const triggerTapPulse = useCallback((x: number, y: number) => {
    const key = Date.now() + Math.random();
    setTapPulse({ key, x, y });
    scheduleTimeout(() => {
      setTapPulse((curr) => (curr && curr.key === key ? null : curr));
    }, 280);
  }, []);

  const clearHoldTimer = () => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = 0;
    }
  };

  const handleBoardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (statusModal !== 'none') return;
    const el = viewportRef.current;
    if (!el) return;
    cancelAnimationFrame(camAnimRafRef.current);
    clearHoldTimer();

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      const curr = cameraRef.current;
      isPrecisionPreviewRef.current = false;
      gestureRef.current = {
        mode: 'pan',
        startDist: 0,
        startZoom: curr.zoom,
        startTx: curr.tx,
        startTy: curr.ty,
        startMidX: e.clientX,
        startMidY: e.clientY,
        startFocusBx: BOARD_VIEWBOX * 0.5,
        startFocusBy: BOARD_VIEWBOX * 0.5,
        moved: false,
      };

      // Press-and-hold precision preview when zoomed out on big dense boards
      if (curr.zoom <= 1.08 && generated.gridSize >= 18 && !isAutoEscapingRef.current) {
        const downX = e.clientX;
        const downY = e.clientY;
        holdTimerRef.current = window.setTimeout(() => {
          holdTimerRef.current = 0;
          if (pointersRef.current.size !== 1 || gestureRef.current.moved) return;
          isPrecisionPreviewRef.current = true;
          const res = resolveArrowAtClientPoint(downX, downY);
          setFocusedArrowId(res?.hit ? res.hit.arrow.id : null);
        }, 165);
      } else if (e.pointerType === 'mouse') {
        const res = resolveArrowAtClientPoint(e.clientX, e.clientY);
        setFocusedArrowId(res?.hit ? res.hit.arrow.id : null);
      }
    } else if (pointersRef.current.size >= 2) {
      isPrecisionPreviewRef.current = false;
      setFocusedArrowId(null);
      const pts = Array.from(pointersRef.current.values());
      const rect = el.getBoundingClientRect();
      const mx = (pts[0].x + pts[1].x) * 0.5 - rect.left;
      const my = (pts[0].y + pts[1].y) * 0.5 - rect.top;
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const curr = cameraRef.current;
      const totalS = layoutRef.current.baseScale * curr.zoom;

      gestureRef.current = {
        mode: 'pinch',
        startDist: Math.max(10, dist),
        startZoom: curr.zoom,
        startTx: curr.tx,
        startTy: curr.ty,
        startMidX: mx,
        startMidY: my,
        startFocusBx: (mx - curr.tx) / totalS,
        startFocusBy: (my - curr.ty) / totalS,
        moved: true,
      };
      suppressTapUntilRef.current = performance.now() + 120;
    }
  };

  const handleBoardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    // Desktop hover preview highlight (no button held)
    if (!pointersRef.current.has(e.pointerId)) {
      if (e.pointerType === 'mouse' && statusModal === 'none' && !isAutoEscapingRef.current) {
        const res = resolveArrowAtClientPoint(e.clientX, e.clientY);
        const nextId = res?.hit ? res.hit.arrow.id : null;
        setFocusedArrowId((prev) => (prev === nextId ? prev : nextId));
      }
      return;
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const el = viewportRef.current;
    if (!el) return;
    const g = gestureRef.current;

    if (pointersRef.current.size >= 2 && g.mode === 'pinch') {
      clearHoldTimer();
      isPrecisionPreviewRef.current = false;
      setFocusedArrowId(null);
      const pts = Array.from(pointersRef.current.values());
      const rect = el.getBoundingClientRect();
      const mx = (pts[0].x + pts[1].x) * 0.5 - rect.left;
      const my = (pts[0].y + pts[1].y) * 0.5 - rect.top;
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);

      const nextZoom = Math.min(
        maxZoomScale,
        Math.max(MIN_ZOOM_SCALE, g.startZoom * (dist / g.startDist))
      );
      const nextTotalS = layoutRef.current.baseScale * nextZoom;
      const rawTx = mx - g.startFocusBx * nextTotalS;
      const rawTy = my - g.startFocusBy * nextTotalS;

      applyCameraViewBox(clampCamera(nextZoom, rawTx, rawTy));
      suppressTapUntilRef.current = performance.now() + 120;
      return;
    }

    if (pointersRef.current.size === 1 && g.mode === 'pan') {
      const dx = e.clientX - g.startMidX;
      const dy = e.clientY - g.startMidY;

      // Active precision preview: slide thumb smoothly across snakes to highlight target
      if (isPrecisionPreviewRef.current) {
        const res = resolveArrowAtClientPoint(e.clientX, e.clientY);
        const nextId = res?.hit ? res.hit.arrow.id : null;
        setFocusedArrowId((prev) => (prev === nextId ? prev : nextId));
        suppressTapUntilRef.current = performance.now() + 90;
        return;
      }

      if (!g.moved && Math.hypot(dx, dy) > 8) {
        g.moved = true;
        clearHoldTimer();
        setFocusedArrowId(null);
      }

      if (g.moved && cameraRef.current.zoom > MIN_ZOOM_SCALE) {
        applyCameraViewBox(
          clampCamera(g.startZoom, g.startTx + dx, g.startTy + dy)
        );
        suppressTapUntilRef.current = performance.now() + 70;
      }
    }
  };

  const handleBoardPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    clearHoldTimer();
    const wasPinching = gestureRef.current.mode === 'pinch';
    const wasMoved = gestureRef.current.moved;
    const wasPreview = isPrecisionPreviewRef.current;
    isPrecisionPreviewRef.current = false;

    pointersRef.current.delete(e.pointerId);

    if (pointersRef.current.size === 1) {
      const remaining = Array.from(pointersRef.current.values())[0];
      const curr = cameraRef.current;
      gestureRef.current = {
        mode: 'pan',
        startDist: 0,
        startZoom: curr.zoom,
        startTx: curr.tx,
        startTy: curr.ty,
        startMidX: remaining.x,
        startMidY: remaining.y,
        startFocusBx: BOARD_VIEWBOX * 0.5,
        startFocusBy: BOARD_VIEWBOX * 0.5,
        moved: true,
      };
      suppressTapUntilRef.current = performance.now() + 70;
      return;
    }

    if (pointersRef.current.size === 0) {
      gestureRef.current.mode = 'none';
      if (cameraRef.current.zoom < 1.05 && cameraRef.current.zoom > 1) {
        const { baseOx, baseOy } = layoutRef.current;
        animateCameraTo({ zoom: 1, tx: baseOx, ty: baseOy }, 150);
      }

      // Unified smart tap resolver (both quick tap & press-and-hold precision release)
      if (
        e.type === 'pointerup' &&
        statusModal === 'none' &&
        !isAutoEscapingRef.current &&
        !wasPinching &&
        (wasPreview || !wasMoved) &&
        performance.now() >= suppressTapUntilRef.current
      ) {
        suppressSvgClickUntilRef.current = performance.now() + 180;
        const res = resolveArrowAtClientPoint(e.clientX, e.clientY);
        if (res?.hit) {
          if (res.denseAssisted || wasPreview) {
            triggerTapPulse(res.hit.point.x, res.hit.point.y);
          }
          handleTapArrow(res.hit.arrow);
        } else if (res && !wasPreview) {
          // Empty-space double-tap smoothly toggles zoom without interfering with arrow taps
          const now = performance.now();
          const last = lastEmptyTapRef.current;
          if (now - last.time < 320 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 34) {
            lastEmptyTapRef.current = { time: 0, x: 0, y: 0 };
            if (cameraRef.current.zoom > 1.08) {
              resetZoomTransform(true);
            } else {
              zoomToBoardPoint(
                res.vx,
                res.vy,
                generated.gridSize >= 28 ? 2.4 : 2.0
              );
            }
          } else {
            lastEmptyTapRef.current = { time: now, x: e.clientX, y: e.clientY };
          }
        }
      }

      if (e.pointerType !== 'mouse' || wasPreview) {
        setFocusedArrowId(null);
      }
    }
  };

  const handleUseHint = () => {
    if (statusModal !== 'none' || isAutoEscapingRef.current || activeArrows.length === 0) return;
    if (hints <= 0) {
      onRequestAd('rewarded_hint', () => {
        onGrantHint(1);
      });
      return;
    }
    const candidate = findEscapableArrow(
      arrows,
      generated.gridSize,
      occGridRef.current
    );
    if (!candidate) return;
    if (onConsumeHint()) {
      feedback.playHint();
      setHintTargetId(candidate.id);

      const curr = cameraRef.current;
      if (curr.zoom > 1.15) {
        const headCenter = cellCenter(
          candidate.cells[candidate.cells.length - 1],
          cellStep
        );
        const { w, usableH, baseScale } = layoutRef.current;
        const totalS = baseScale * curr.zoom;
        const sx = curr.tx + headCenter.x * totalS;
        const sy = curr.ty + headCenter.y * totalS;
        if (sx < 44 || sx > w - 44 || sy < 44 || sy > usableH - 44) {
          const clamped = clampCamera(
            curr.zoom,
            w * 0.5 - headCenter.x * totalS,
            usableH * 0.5 - headCenter.y * totalS
          );
          animateCameraTo(clamped, 280);
        }
      }
    }
  };

  const difficultyTone =
    generated.difficulty === 'Easy'
      ? 'bg-emerald-50 text-emerald-700'
      : generated.difficulty === 'Normal'
        ? 'bg-[#EAF0F8] text-slate-700'
        : generated.difficulty === 'Hard'
          ? 'bg-amber-50 text-amber-700'
          : 'bg-rose-50 text-rose-700';

  return (
    <div className="safe-top relative flex h-full w-full flex-col overflow-hidden bg-[#F5F8FC] text-slate-900">
      {/* Compact Top HUD Strip */}
      <div className="z-10 border-b border-slate-200/80 bg-[#F5F8FC] px-4 pt-1.5 pb-2.5">
        <header className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              feedback.playTap();
              onBackHome();
            }}
            aria-label="Back to home"
            className="flex h-11 w-11 items-center justify-center rounded-full text-[#2589FF] transition-transform hover:bg-blue-50 active:scale-90"
          >
            <ChevronLeft className="h-6 w-6 stroke-[2.5]" />
          </button>

          <h1 className="font-display text-base font-bold tracking-tight text-slate-900">
            Level {level}
          </h1>

          <button
            type="button"
            onClick={() => {
              feedback.playTap();
              onOpenSettings();
            }}
            aria-label="Open settings"
            className="flex h-11 w-11 items-center justify-center rounded-full text-[#2589FF] transition-transform hover:bg-blue-50 active:scale-90"
          >
            <Settings className="h-5 w-5 stroke-[2.2]" />
          </button>
        </header>

        <div className="mt-0.5 flex items-center justify-between px-1">
          <div className="flex h-7 items-center gap-1.5 rounded-full bg-[#EAF0F8] px-3 text-slate-800">
            <Navigation2
              className="h-3 w-3 rotate-45 fill-slate-700 text-slate-700"
              aria-hidden="true"
            />
            <span className="font-mono-tabular text-xs font-bold">
              {activeArrows.length}
            </span>
          </div>

          <motion.div
            key={heartsShakeKey}
            animate={heartsShakeKey > 0 ? { x: [0, -5, 5, -3, 3, 0] } : { x: 0 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
            className="flex items-center gap-1.5"
            aria-label={`${lives} of ${MAX_LIVES} lives remaining`}
          >
            {Array.from({ length: MAX_LIVES }).map((_, idx) => {
              const active = idx < lives;
              return (
                <Heart
                  key={idx}
                  className={`h-5 w-5 transition-all duration-200 ${
                    active
                      ? 'scale-100 fill-[#EF4444] text-[#EF4444]'
                      : 'scale-90 fill-slate-200 text-slate-300'
                  }`}
                  aria-hidden="true"
                />
              );
            })}
          </motion.div>

          <div
            className={`flex h-7 items-center rounded-full px-3 text-xs font-semibold ${difficultyTone}`}
          >
            {generated.difficulty}
          </div>
        </div>
      </div>

      {/* Full-Bleed Edge-to-Edge Vector Playfield (Direct SVG viewBox camera zoom) */}
      <motion.div
        ref={viewportRef}
        onPointerDown={handleBoardPointerDown}
        onPointerMove={handleBoardPointerMove}
        onPointerUp={handleBoardPointerEnd}
        onPointerCancel={handleBoardPointerEnd}
        onPointerLeave={() => {
          clearHoldTimer();
          if (!isPrecisionPreviewRef.current) setFocusedArrowId(null);
        }}
        animate={
          celebrating
            ? { x: [0, -6, 6, -4, 4, -2, 0] }
            : { x: 0 }
        }
        transition={{ duration: 0.42, ease: 'easeOut' }}
        className={`relative flex-1 w-full touch-none overflow-hidden transition-colors duration-300 select-none ${
          celebrating ? 'bg-[#F6FEF9]' : 'bg-white'
        }`}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${BOARD_VIEWBOX} ${BOARD_VIEWBOX}`}
          className="h-full w-full touch-none select-none"
          role="img"
          aria-label={`Level ${level} Arrow Escape puzzle board`}
        >
          <defs>
            <filter id="hint-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow
                dx="0"
                dy="0"
                stdDeviation="3.5"
                floodColor="#2589FF"
                floodOpacity="0.6"
              />
            </filter>
          </defs>

          {/* Subtle Dotted Grid Matrix (1 SVG path) */}
          <path
            d={dotsPathD}
            fill="none"
            stroke="#CBD5E1"
            strokeWidth={dotRadius * 2}
            strokeLinecap="round"
          />

          {/* Optional Sightline Guide Lines (under arrows for instant path tracing) */}
          {guidePaths && (
            <g className="pointer-events-none">
              {guidePaths.normalD && (
                <path
                  d={guidePaths.normalD}
                  fill="none"
                  stroke="rgba(71, 85, 105, 0.22)"
                  strokeWidth={guideStrokeWidth}
                  strokeLinecap="round"
                />
              )}
              {guidePaths.blockedD && (
                <path
                  d={guidePaths.blockedD}
                  fill="none"
                  stroke="rgba(239, 68, 68, 0.3)"
                  strokeWidth={guideStrokeWidth}
                  strokeLinecap="round"
                />
              )}
              {guidePaths.activeD && (
                <path
                  d={guidePaths.activeD}
                  fill="none"
                  stroke="rgba(37, 137, 255, 0.65)"
                  strokeWidth={guideStrokeWidth * 1.8}
                  strokeLinecap="round"
                />
              )}
            </g>
          )}

          {/* Bent & Custom Path Arrows */}
          {arrows.map((arrow) => (
            <AnimatedPathArrow
              key={arrow.id}
              arrow={arrow}
              cellStep={cellStep}
              strokeWidth={strokeWidth}
              arrowTipScale={arrowTipScale}
              baseStrokeColor="#0F172A"
              isHinted={arrow.id === hintTargetId}
              isFocused={arrow.id === focusedArrowId}
              onTap={handleSvgArrowTap}
              onEscapeComplete={handleEscapeComplete}
              onBlockedComplete={handleBlockedComplete}
              onPenaltyComplete={handlePenaltyComplete}
            />
          ))}

          {/* Subtle electric-blue tap confirmation pulse on dense boards */}
          {tapPulse && (
            <motion.circle
              key={tapPulse.key}
              cx={tapPulse.x}
              cy={tapPulse.y}
              initial={{ r: Math.max(2, cellStep * 0.25), opacity: 0.72 }}
              animate={{ r: Math.max(12, cellStep * 1.15), opacity: 0 }}
              transition={{ duration: 0.26, ease: 'easeOut' }}
              fill="rgba(37, 137, 255, 0.14)"
              stroke="#2589FF"
              strokeWidth={Math.max(1.1, cellStep * 0.12)}
              className="pointer-events-none"
            />
          )}

          {/* Collision ripple flash at obstructing cell on blocked tap */}
          {impactFlash && (() => {
            const center = cellCenter(impactFlash.pt, cellStep);
            return (
              <motion.circle
                key={impactFlash.key}
                cx={center.x}
                cy={center.y}
                initial={{ r: 4, opacity: 0.85 }}
                animate={{ r: Math.max(16, cellStep * 0.45), opacity: 0 }}
                transition={{ duration: 0.34, ease: 'easeOut' }}
                fill="none"
                stroke="#EF4444"
                strokeWidth={2.5}
                className="pointer-events-none"
              />
            );
          })()}
        </svg>

        {/* Floating Bottom Controls over Open Canvas */}
        <div className="safe-bottom pointer-events-none absolute right-4 bottom-4 left-4 flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={handleUseHint}
            aria-label={
              hints > 0
                ? `Use hint (${hints} remaining)`
                : 'Watch ad to earn 1 hint'
            }
            className={`pointer-events-auto relative flex h-14 w-14 items-center justify-center rounded-full bg-white shadow-[0_8px_24px_-4px_rgba(37,137,255,0.22)] transition-transform active:scale-92 ${
              hintTargetId ? 'ring-2 ring-[#2589FF]' : 'ring-1 ring-slate-200/80'
            }`}
          >
            <Lightbulb className="h-6 w-6 text-[#2589FF]" />
            {hints > 0 ? (
              <span className="font-mono-tabular absolute -top-1 -right-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#2589FF] px-1 text-[11px] font-bold text-white shadow-xs">
                {hints}
              </span>
            ) : (
              <span className="absolute -top-1.5 -right-2 flex h-5 items-center gap-0.5 rounded-full border-[1.5px] border-white bg-emerald-500 px-1.5 text-[9px] font-extrabold tracking-wider text-white shadow-xs">
                <Video className="h-2.5 w-2.5 stroke-[2.6]" />
                <span>AD</span>
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              feedback.playTap();
              setShowGuides((prev) => !prev);
            }}
            aria-pressed={showGuides}
            aria-label={showGuides ? 'Hide arrow sightlines' : 'Show arrow sightlines'}
            className={`pointer-events-auto flex h-[54px] w-[54px] items-center justify-center rounded-full transition-all active:scale-92 ${
              showGuides
                ? 'bg-blue-50 ring-2 ring-[#2589FF] shadow-[0_8px_24px_-4px_rgba(37,137,255,0.28)]'
                : 'bg-white ring-1 ring-slate-200/90 shadow-[0_8px_24px_-4px_rgba(15,23,42,0.12)]'
            }`}
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M3.5 7H14.5M17.5 7H20.5M3.5 17H14.5M17.5 17H20.5"
                stroke={showGuides ? '#2589FF' : '#64748B'}
                strokeWidth="1.55"
                strokeLinecap="round"
                opacity={showGuides ? 0.55 : 0.45}
              />
              <path
                d="M7.6 12H9.8M18.4 12H20.6"
                stroke={showGuides ? '#2589FF' : '#64748B'}
                strokeWidth="1.85"
                strokeLinecap="round"
              />
              <circle cx="4.6" cy="12" r="1.65" fill={showGuides ? '#2589FF' : '#334155'} />
              <path
                d="M11.6 7.9L17.9 12L11.6 16.1L13.2 12L11.6 7.9Z"
                fill={showGuides ? '#2589FF' : '#334155'}
                stroke={showGuides ? '#2589FF' : '#334155'}
                strokeWidth="0.75"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </motion.div>

      {/* Celebratory 60fps Confetti Cannons */}
      <ConfettiBurst triggerKey={confettiKey} />

      {/* Level Complete Celebration Screen */}
      <LevelCompleteModal
        visible={statusModal === 'cleared'}
        level={level}
        lives={lives}
        totalArrows={generated.arrows.length}
        gridSize={generated.gridSize}
        difficulty={generated.difficulty}
        solvedArrows={generated.arrows}
        onNextLevel={() => {
          feedback.playTap();
          if (level >= 3 && level % 2 === 1) {
            onRequestAd('interstitial_level', onLevelComplete);
          } else {
            onLevelComplete();
          }
        }}
        onBackHome={() => {
          feedback.playTap();
          onLevelComplete();
          onBackHome();
        }}
      />

      {/* Out of Lives Modal */}
      {statusModal === 'failed' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-900/40 px-6 backdrop-blur-xs">
          <motion.div
            initial={{ scale: 0.92, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="w-full max-w-[320px] rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-2xl"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
              <Heart className="h-6 w-6" />
            </div>
            <h2 className="font-display mt-3 text-2xl font-bold text-slate-900">
              Out of Lives
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Watch a short ad to restore all 3 hearts and continue right where you left off.
            </p>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onRequestAd('rewarded_revive', handleReviveWithFullHearts);
                }}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-600 text-sm font-bold text-white shadow-md shadow-emerald-500/25 transition-transform active:scale-95"
              >
                <Video className="h-4 w-4 stroke-[2.4]" />
                <span>Watch Ad · Revive (3 Hearts)</span>
              </button>
              <button
                type="button"
                onClick={handleRestartLevel}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border-[1.5px] border-blue-200 bg-blue-50 text-sm font-bold text-[#2589FF] transition-transform active:scale-95"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Retry Level {level}</span>
              </button>
              <button
                type="button"
                onClick={onBackHome}
                className="flex h-11 w-full items-center justify-center rounded-2xl border border-slate-200 bg-[#F5F8FC] text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100"
              >
                Back to Home
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
