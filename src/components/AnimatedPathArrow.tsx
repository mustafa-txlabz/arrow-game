import { memo, useEffect, useMemo, useRef } from 'react';
import type { ArrowTile } from '../types/game';
import {
  ARROW_COLLIDE_HIT_FRACTION,
  ARROW_TRAVEL_SPEED_PX_PER_MS,
  buildArrowGeometry,
  sliceArrowGeometry,
} from '../utils/arrowGeometry';

interface AnimatedPathArrowProps {
  arrow: ArrowTile;
  cellStep: number;
  strokeWidth: number;
  arrowTipScale: number;
  baseStrokeColor: string;
  isHinted: boolean;
  isFocused?: boolean;
  onTap: (arrow: ArrowTile) => void;
  onEscapeComplete: (id: string) => void;
  onBlockedComplete: (id: string) => void;
  onPenaltyComplete: (id: string) => void;
}

const BLOCKED_RED = '#EF4444';
const ACTIVE_BLUE = '#2589FF';

/**
 * Renders a meandering/bent SVG path arrow with 60fps flow-along-track animation.
 * - Escaping: entire connected body glides smoothly (~270-380ms) around its bends and exits.
 * - Blocked: slides across empty space to hit the blocker, turns permanently red, and rebounds.
 * - Penalty shake: subtle mini-shake in place when tapping an already-blocked red arrow.
 */
export const AnimatedPathArrow = memo(function AnimatedPathArrow({
  arrow,
  cellStep,
  strokeWidth,
  arrowTipScale,
  baseStrokeColor,
  isHinted,
  isFocused = false,
  onTap,
  onEscapeComplete,
  onBlockedComplete,
  onPenaltyComplete,
}: AnimatedPathArrowProps) {

  const geom = useMemo(
    () => buildArrowGeometry(arrow.cells, arrow.dir, cellStep),
    [arrow.cells, arrow.dir, cellStep]
  );

  const groupRef = useRef<SVGGElement | null>(null);
  const haloRef = useRef<SVGPathElement | null>(null);
  const stemRef = useRef<SVGPathElement | null>(null);
  const hitRef = useRef<SVGPathElement | null>(null);
  const headRef = useRef<SVGGElement | null>(null);
  const headPathRef = useRef<SVGPathElement | null>(null);

  const onEscapeCompleteRef = useRef(onEscapeComplete);
  const onBlockedCompleteRef = useRef(onBlockedComplete);
  const onPenaltyCompleteRef = useRef(onPenaltyComplete);

  useEffect(() => {
    onEscapeCompleteRef.current = onEscapeComplete;
    onBlockedCompleteRef.current = onBlockedComplete;
    onPenaltyCompleteRef.current = onPenaltyComplete;
  }, [onEscapeComplete, onBlockedComplete, onPenaltyComplete]);

  // Persistent red takes precedence over blue hint/focus highlights
  const restColor = arrow.isBlocked
    ? BLOCKED_RED
    : isHinted || isFocused
      ? ACTIVE_BLUE
      : baseStrokeColor;

  const restColorRef = useRef(restColor);
  restColorRef.current = restColor;
  const escapeStartTimeRef = useRef<number | null>(null);
  const escapeDoneRef = useRef(false);

  const applyColor = (color: string) => {
    if (stemRef.current) stemRef.current.setAttribute('stroke', color);
    if (headPathRef.current) {
      headPathRef.current.setAttribute('fill', color);
      headPathRef.current.setAttribute('stroke', color);
    }
  };

  useEffect(() => {
    if (arrow.state === 'idle') {
      applyColor(restColor);
    }
  }, [arrow.state, restColor]);

  const applySlice = (offsetPx: number, opacity: number, updateHit = true) => {
    const slice = sliceArrowGeometry(geom, offsetPx);
    if (haloRef.current) haloRef.current.setAttribute('d', slice.d);
    if (stemRef.current) stemRef.current.setAttribute('d', slice.d);
    if (updateHit && hitRef.current) hitRef.current.setAttribute('d', slice.d);
    if (headRef.current) {
      headRef.current.setAttribute(
        'transform',
        `translate(${slice.headX.toFixed(2)}, ${slice.headY.toFixed(
          2
        )}) rotate(${slice.headAngle.toFixed(2)}) scale(${arrowTipScale})`
      );
    }
    if (groupRef.current) {
      groupRef.current.style.opacity = opacity.toFixed(3);
    }
  };

  useEffect(() => {
    if (arrow.state === 'idle' && groupRef.current) {
      groupRef.current.style.transform = '';
    }
  }, [arrow.state]);

  useEffect(() => {
    if (arrow.state === 'idle') {
      escapeStartTimeRef.current = null;
      escapeDoneRef.current = false;
      applySlice(0, 1);
      applyColor(restColorRef.current);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    if (arrow.state === 'escaping') {
      if (escapeDoneRef.current) return;
      if (escapeStartTimeRef.current === null) {
        escapeStartTimeRef.current = startTime;
      }
      const escStart = escapeStartTimeRef.current;
      applyColor(ACTIVE_BLUE);
      const travelDist = geom.bodyLen + 430;
      const duration = Math.round(travelDist / ARROW_TRAVEL_SPEED_PX_PER_MS);

      const tick = (now: number) => {
        const rawT = Math.min(1, (now - escStart) / duration);
        // Constant velocity matching colliding arrow speed
        const offsetPx = travelDist * rawT;
        // Smoothstep fade as the tail clears the board edge
        const fadeT = rawT > 0.72 ? (rawT - 0.72) / 0.28 : 0;
        const opacity = 1 - fadeT * fadeT * (3 - 2 * fadeT);

        applySlice(offsetPx, opacity, false);

        if (rawT < 1) {
          rafId = requestAnimationFrame(tick);
        } else {
          escapeDoneRef.current = true;
          onEscapeCompleteRef.current(arrow.id);
        }
      };

      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }

    if (arrow.state === 'blocked') {
      const peakBump = arrow.bumpDistancePx ?? Math.max(24, cellStep * 0.65);
      const hitFraction = ARROW_COLLIDE_HIT_FRACTION;
      const duration =
        arrow.bumpDurationMs ??
        Math.max(
          90,
          Math.round(peakBump / ARROW_TRAVEL_SPEED_PX_PER_MS / hitFraction)
        );
      const initialColor = restColorRef.current;

      applyColor(initialColor);

      const tick = (now: number) => {
        const t = Math.min(1, (now - startTime) / duration);
        let offsetPx = 0;

        if (t < hitFraction) {
          const u = t / hitFraction;
          offsetPx = peakBump * u;
          applyColor(initialColor);
        } else {
          // Impact reached: turn permanently red and rebound elastically home
          const u = (t - hitFraction) / (1 - hitFraction);
          const rawRebound =
            peakBump * Math.exp(-3.6 * u) * Math.cos(Math.PI * 1.5 * u);
          offsetPx = Math.max(-7, rawRebound);
          applyColor(BLOCKED_RED);
        }

        applySlice(offsetPx, 1);

        if (t < 1) {
          rafId = requestAnimationFrame(tick);
        } else {
          applySlice(0, 1);
          applyColor(BLOCKED_RED);
          onBlockedCompleteRef.current(arrow.id);
        }
      };

      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }

    if (arrow.state === 'penalty_shake') {
      // Quick subtle mini-shake in place without changing arrow path or routing
      applySlice(0, 1);
      applyColor(BLOCKED_RED);
      const duration = 200;

      const tick = (now: number) => {
        const t = Math.min(1, (now - startTime) / duration);
        const shakeX = Math.sin(t * Math.PI * 5) * (1 - t) * 4.5;
        if (groupRef.current) {
          groupRef.current.style.transform = `translateX(${shakeX.toFixed(2)}px)`;
        }

        if (t < 1) {
          rafId = requestAnimationFrame(tick);
        } else {
          if (groupRef.current) {
            groupRef.current.style.transform = '';
          }
          applyColor(BLOCKED_RED);
          onPenaltyCompleteRef.current(arrow.id);
        }
      };

      rafId = requestAnimationFrame(tick);
      return () => {
        cancelAnimationFrame(rafId);
        if (groupRef.current) {
          groupRef.current.style.transform = '';
        }
      };
    }
  }, [
    arrow.id,
    arrow.state,
    arrow.bumpDistancePx,
    arrow.bumpDurationMs,
    geom,
    arrowTipScale,
    cellStep,
  ]);

  return (
    <g
      ref={groupRef}
      filter={isHinted && arrow.state === 'idle' ? 'url(#hint-glow)' : undefined}
      className={
        arrow.state === 'idle'
          ? 'cursor-pointer transition-transform duration-100'
          : 'cursor-pointer'
      }
      style={{
        transformOrigin: `${geom.restHead.x}px ${geom.restHead.y}px`,
      }}
      onPointerDown={() => {
        if (arrow.state === 'idle' && groupRef.current) {
          groupRef.current.style.transform = 'scale(0.98)';
        }
      }}
      onPointerUp={() => {
        if (arrow.state === 'idle' && groupRef.current) {
          groupRef.current.style.transform = '';
        }
      }}
      onPointerLeave={() => {
        if (arrow.state === 'idle' && groupRef.current) {
          groupRef.current.style.transform = '';
        }
      }}
      onClick={() => onTap(arrow)}
    >
      {/* Subtle electric-blue focus/preview halo for dense-board precision assist */}
      {isFocused && arrow.state === 'idle' && (
        <path
          d={geom.restD}
          fill="none"
          stroke={arrow.isBlocked ? 'rgba(239, 68, 68, 0.22)' : 'rgba(37, 137, 255, 0.26)'}
          strokeWidth={strokeWidth + Math.max(4.5, strokeWidth * 1.9)}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="pointer-events-none"
        />
      )}

      {/* Crisp white backing halo so crossing dots never clutter the line */}
      <path
        ref={haloRef}
        d={geom.restD}
        fill="none"
        stroke="#FFFFFF"
        strokeWidth={strokeWidth + Math.min(4.0, strokeWidth * 0.95)}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.9}
      />

      {/* Sleek minimalist arrow stem */}
      <path
        ref={stemRef}
        d={geom.restD}
        fill="none"
        stroke={restColor}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Solid triangular arrowhead at tip */}
      <g
        ref={headRef}
        transform={`translate(${geom.restHead.x.toFixed(
          2
        )}, ${geom.restHead.y.toFixed(2)}) rotate(${geom.restHead.angle.toFixed(
          2
        )}) scale(${arrowTipScale})`}
      >
        <path
          ref={headPathRef}
          d="M 6 0 L -5.5 -5.8 L -3.5 0 L -5.5 5.8 Z"
          fill={restColor}
          stroke={restColor}
          strokeWidth={Math.max(0.35, 1.15 * arrowTipScale)}
          strokeLinejoin="round"
        />
      </g>

      {/* Proportional invisible touch hit-target along entire bent path */}
      <path
        ref={hitRef}
        d={geom.restD}
        fill="none"
        stroke="transparent"
        strokeWidth={Math.max(7.5, Math.min(28, cellStep * 0.85))}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
});
