import type { ArrowTile, Direction, GridPoint } from '../types/game';

export const BOARD_VIEWBOX = 360;
export const BOARD_PAD = 16;
export const ARROW_TRAVEL_SPEED_PX_PER_MS = 0.7;
export const ARROW_COLLIDE_HIT_FRACTION = 0.5;
const BACK_EXT_LEN = 16;
const EXIT_EXT_LEN = 640;

interface Point2D {
  x: number;
  y: number;
}

export interface ArrowPolylineGeometry {
  pts: Point2D[];
  ptsX: number[];
  ptsY: number[];
  cumLen: number[];
  totalLen: number;
  backLen: number;
  bodyLen: number;
  tipTrim: number;
  restD: string;
  restPtsX: number[];
  restPtsY: number[];
  restHeadD: string;
  restHead: { x: number; y: number; angle: number };
}

export function buildHeadPathString(
  hx: number,
  hy: number,
  rad: number,
  tipScale: number
): string {
  const cos = Math.cos(rad) * tipScale;
  const sin = Math.sin(rad) * tipScale;
  const p0x = (hx + 6 * cos).toFixed(2);
  const p0y = (hy + 6 * sin).toFixed(2);
  const p1x = (hx - 5.5 * cos + 5.8 * sin).toFixed(2);
  const p1y = (hy - 5.5 * sin - 5.8 * cos).toFixed(2);
  const p2x = (hx - 3.5 * cos).toFixed(2);
  const p2y = (hy - 3.5 * sin).toFixed(2);
  const p3x = (hx - 5.5 * cos - 5.8 * sin).toFixed(2);
  const p3y = (hy - 5.5 * sin + 5.8 * cos).toFixed(2);
  return `M ${p0x} ${p0y} L ${p1x} ${p1y} L ${p2x} ${p2y} L ${p3x} ${p3y} Z`;
}

/**
 * Builds a single compound SVG path for all gridSize x gridSize dots
 * using round-capped micro-strokes (`M x y h 0.01`) so Android renders
 * 1,024+ matrix dots in 1 draw call instead of 1,024 native Circle views.
 */
export function buildGridDotsPath(
  gridSize: number,
  cellStep: number,
  shapeMask?: Uint8Array
): string {
  const parts: string[] = [];
  for (let r = 0; r < gridSize; r++) {
    const y = (BOARD_PAD + r * cellStep + cellStep * 0.5).toFixed(2);
    const rowOff = r * gridSize;
    for (let c = 0; c < gridSize; c++) {
      if (shapeMask && shapeMask[rowOff + c] !== 1) continue;
      const x = (BOARD_PAD + c * cellStep + cellStep * 0.5).toFixed(2);
      parts.push(`M ${x} ${y} h 0.01`);
    }
  }
  return parts.join(' ');
}

export function cellCenter(pt: GridPoint, cellStep: number): Point2D {
  return {
    x: BOARD_PAD + pt.c * cellStep + cellStep * 0.5,
    y: BOARD_PAD + pt.r * cellStep + cellStep * 0.5,
  };
}

function dist2D(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Builds a densely sampled rounded-corner polyline extending slightly behind the tail
 * (for elastic rebound overshoot) and far past the head (for smooth flow escape).
 */
export function buildArrowGeometry(
  cells: GridPoint[],
  dir: Direction,
  cellStep: number,
  arrowTipScale = 1
): ArrowPolylineGeometry {
  const centers = cells.map((pt) => cellCenter(pt, cellStep));
  const tipTrim = Math.min(8, cellStep * 0.16);
  const cornerRadius = Math.min(14, cellStep * 0.34);

  const dirX = dir === 'LEFT' ? -1 : dir === 'RIGHT' ? 1 : 0;
  const dirY = dir === 'UP' ? -1 : dir === 'DOWN' ? 1 : 0;

  if (centers.length === 1) {
    const center = centers[0];
    const tailOffset = Math.min(cellStep * 0.3, 22);
    const headOffset = Math.min(cellStep * 0.22, 14);
    const pStart: Point2D = {
      x: center.x - dirX * tailOffset,
      y: center.y - dirY * tailOffset,
    };
    const pHead: Point2D = {
      x: center.x + dirX * headOffset,
      y: center.y + dirY * headOffset,
    };
    const backPt: Point2D = {
      x: pStart.x - dirX * BACK_EXT_LEN,
      y: pStart.y - dirY * BACK_EXT_LEN,
    };
    const exitPt: Point2D = {
      x: pHead.x + dirX * EXIT_EXT_LEN,
      y: pHead.y + dirY * EXIT_EXT_LEN,
    };
    const bodyLen = tailOffset + headOffset;
    const pts: Point2D[] = [backPt, pStart, pHead, exitPt];
    const ptsX = pts.map((p) => p.x);
    const ptsY = pts.map((p) => p.y);
    const cumLen: number[] = [0];
    for (let i = 1; i < pts.length; i++) {
      cumLen.push(cumLen[i - 1] + dist2D(pts[i - 1], pts[i]));
    }
    const totalLen = cumLen[cumLen.length - 1];
    const baseGeometry: ArrowPolylineGeometry = {
      pts,
      ptsX,
      ptsY,
      cumLen,
      totalLen,
      backLen: BACK_EXT_LEN,
      bodyLen,
      tipTrim,
      restD: '',
      restPtsX: [],
      restPtsY: [],
      restHeadD: '',
      restHead: { x: pHead.x, y: pHead.y, angle: 0 },
    };
    const restSlice = sliceArrowGeometry(baseGeometry, 0);
    baseGeometry.restD = restSlice.d;
    baseGeometry.restPtsX = restSlice.ptsX;
    baseGeometry.restPtsY = restSlice.ptsY;
    baseGeometry.restHead = {
      x: restSlice.headX,
      y: restSlice.headY,
      angle: restSlice.headAngle,
    };
    baseGeometry.restHeadD = buildHeadPathString(
      restSlice.headX,
      restSlice.headY,
      (restSlice.headAngle * Math.PI) / 180,
      arrowTipScale
    );
    return baseGeometry;
  }

  // Back extension behind tail along initial segment
  const p0 = centers[0];
  const p1 = centers[1];
  const backDx = p0.x - p1.x;
  const backDy = p0.y - p1.y;
  const backMag = Math.hypot(backDx, backDy) || 1;
  const backPt: Point2D = {
    x: p0.x + (backDx / backMag) * BACK_EXT_LEN,
    y: p0.y + (backDy / backMag) * BACK_EXT_LEN,
  };

  // Sample body with rounded quadratic bends
  const bodyPts: Point2D[] = [p0];
  const lastIdx = centers.length - 1;

  for (let i = 1; i < lastIdx; i++) {
    const prev = centers[i - 1];
    const curr = centers[i];
    const next = centers[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const len1 = Math.hypot(v1x, v1y) || 1;

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y) || 1;

    // Straight continuation
    if (Math.abs(v1x * v2y - v1y * v2x) < 0.01) {
      bodyPts.push(curr);
      continue;
    }

    const r1 = Math.min(cornerRadius, len1 * 0.44);
    const r2 = Math.min(cornerRadius, len2 * 0.44);

    const before: Point2D = {
      x: curr.x - (v1x / len1) * r1,
      y: curr.y - (v1y / len1) * r1,
    };
    const after: Point2D = {
      x: curr.x + (v2x / len2) * r2,
      y: curr.y + (v2y / len2) * r2,
    };

    bodyPts.push(before);
    const steps = 8;
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const omt = 1 - t;
      bodyPts.push({
        x: omt * omt * before.x + 2 * omt * t * curr.x + t * t * after.x,
        y: omt * omt * before.y + 2 * omt * t * curr.y + t * t * after.y,
      });
    }
    bodyPts.push(after);
  }

  const head = centers[lastIdx];
  bodyPts.push(head);

  // Compute exact body arc length
  let bodyLen = 0;
  for (let i = 1; i < bodyPts.length; i++) {
    bodyLen += dist2D(bodyPts[i - 1], bodyPts[i]);
  }

  // Forward exit extension along head's escape direction
  const exitPt: Point2D = {
    x: head.x + dirX * EXIT_EXT_LEN,
    y: head.y + dirY * EXIT_EXT_LEN,
  };

  // Assemble full continuous polyline: [backPt, ...bodyPts, exitPt]
  const pts: Point2D[] = [backPt, ...bodyPts, exitPt];
  const ptsX = pts.map((p) => p.x);
  const ptsY = pts.map((p) => p.y);
  const cumLen: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cumLen.push(cumLen[i - 1] + dist2D(pts[i - 1], pts[i]));
  }
  const totalLen = cumLen[cumLen.length - 1];

  const baseGeometry: ArrowPolylineGeometry = {
    pts,
    ptsX,
    ptsY,
    cumLen,
    totalLen,
    backLen: BACK_EXT_LEN,
    bodyLen,
    tipTrim,
    restD: '',
    restPtsX: [],
    restPtsY: [],
    restHeadD: '',
    restHead: { x: head.x, y: head.y, angle: 0 },
  };

  const restSlice = sliceArrowGeometry(baseGeometry, 0);
  baseGeometry.restD = restSlice.d;
  baseGeometry.restPtsX = restSlice.ptsX;
  baseGeometry.restPtsY = restSlice.ptsY;
  baseGeometry.restHead = {
    x: restSlice.headX,
    y: restSlice.headY,
    angle: restSlice.headAngle,
  };
  baseGeometry.restHeadD = buildHeadPathString(
    restSlice.headX,
    restSlice.headY,
    (restSlice.headAngle * Math.PI) / 180,
    arrowTipScale
  );

  return baseGeometry;
}

function samplePointAt(
  geom: ArrowPolylineGeometry,
  targetDist: number
): { x: number; y: number; angle: number } {
  const { pts, cumLen, totalLen } = geom;
  const d = Math.max(0, Math.min(totalLen, targetDist));

  // Binary search segment containing d
  let lo = 0;
  let hi = cumLen.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumLen[mid] <= d) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const segStart = cumLen[lo];
  const segEnd = cumLen[lo + 1];
  const segLen = segEnd - segStart || 1;
  const t = Math.max(0, Math.min(1, (d - segStart) / segLen));

  const a = pts[lo];
  const b = pts[lo + 1];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
  };
}

/**
 * Slices the arrow along its own path at travel offset `offsetPx`.
 * - `offsetPx = 0`: resting state on its grid cells.
 * - `offsetPx > 0`: arrow flows forward around its bends and out along its exit vector.
 * - `offsetPx < 0`: elastic backward recoil during blocked bump.
 */
export function sliceArrowGeometry(
  geom: ArrowPolylineGeometry,
  offsetPx: number
): {
  d: string;
  ptsX: number[];
  ptsY: number[];
  headX: number;
  headY: number;
  headAngle: number;
} {
  const startDist = Math.max(0, geom.backLen + offsetPx);
  const headDist = Math.min(geom.totalLen, geom.backLen + offsetPx + geom.bodyLen);
  const stemEndDist = Math.max(startDist + 0.5, headDist - geom.tipTrim);

  const startPt = samplePointAt(geom, startDist);
  const endPt = samplePointAt(geom, stemEndDist);
  const headPt = samplePointAt(geom, headDist);

  const outX: number[] = [startPt.x];
  const outY: number[] = [startPt.y];
  let d = `M ${startPt.x.toFixed(2)} ${startPt.y.toFixed(2)}`;

  const { pts, cumLen } = geom;
  for (let i = 1; i < pts.length - 1; i++) {
    const len = cumLen[i];
    if (len > startDist && len < stemEndDist) {
      outX.push(pts[i].x);
      outY.push(pts[i].y);
      d += ` L ${pts[i].x.toFixed(2)} ${pts[i].y.toFixed(2)}`;
    }
  }

  outX.push(endPt.x);
  outY.push(endPt.y);
  d += ` L ${endPt.x.toFixed(2)} ${endPt.y.toFixed(2)}`;

  return {
    d,
    ptsX: outX,
    ptsY: outY,
    headX: headPt.x,
    headY: headPt.y,
    headAngle: headPt.angle,
  };
}

export interface ArrowHitResult {
  arrow: ArrowTile;
  dist: number;
  point: Point2D;
}

/**
 * Exact point-to-polyline hit-tester tuned for dense zoomed-out boards.
 * Computes perpendicular distance to every segment (and head offset), and when
 * `denseAssisted` is true and a tap lands ambiguously between two adjacent arrows,
 * breaks the thumb-edge tie in favor of a clear/escapable arrow so players don't
 * suffer unfair accidental mis-taps on 30–44×44 grids.
 */
export function findNearestArrowAtBoardPoint(
  arrows: ArrowTile[],
  vx: number,
  vy: number,
  cellStep: number,
  maxRadiusBoard: number,
  isClearFn?: (arrow: ArrowTile) => boolean,
  denseAssisted = false
): ArrowHitResult | null {
  const maxRadSq = maxRadiusBoard * maxRadiusBoard;
  const halfCell = cellStep * 0.5;
  const tieBand = denseAssisted
    ? Math.min(cellStep * 0.58, maxRadiusBoard * 0.62)
    : 0;
  const directHitThreshold = cellStep * 0.22;

  let bestArrow: ArrowTile | null = null;
  let bestDistSq = maxRadSq;
  let bestClear = false;
  let bestPx = vx;
  let bestPy = vy;

  let bestClearArrow: ArrowTile | null = null;
  let bestClearDistSq = maxRadSq;
  let bestClearPx = vx;
  let bestClearPy = vy;

  for (let i = 0; i < arrows.length; i++) {
    const a = arrows[i];
    if (a.state !== 'idle') continue;
    const cells = a.cells;
    const len = cells.length;
    if (len === 0) continue;

    let minSq = Infinity;
    let closeX = vx;
    let closeY = vy;

    if (len === 1) {
      const cx = BOARD_PAD + cells[0].c * cellStep + halfCell;
      const cy = BOARD_PAD + cells[0].r * cellStep + halfCell;
      const dx = vx - cx;
      const dy = vy - cy;
      minSq = dx * dx + dy * dy;
      closeX = cx;
      closeY = cy;
    } else {
      for (let j = 0; j < len - 1; j++) {
        const p0 = cells[j];
        const p1 = cells[j + 1];
        const ax = BOARD_PAD + p0.c * cellStep + halfCell;
        const ay = BOARD_PAD + p0.r * cellStep + halfCell;
        const bx = BOARD_PAD + p1.c * cellStep + halfCell;
        const by = BOARD_PAD + p1.r * cellStep + halfCell;

        const segDx = bx - ax;
        const segDy = by - ay;
        const segLenSq = segDx * segDx + segDy * segDy;
        const t =
          segLenSq > 0
            ? Math.max(0, Math.min(1, ((vx - ax) * segDx + (vy - ay) * segDy) / segLenSq))
            : 0;
        const px = ax + segDx * t;
        const py = ay + segDy * t;
        const dx = vx - px;
        const dy = vy - py;
        const dSq = dx * dx + dy * dy;
        if (dSq < minSq) {
          minSq = dSq;
          closeX = px;
          closeY = py;
        }
      }
    }

    if (minSq >= maxRadSq) continue;

    const clear = isClearFn ? isClearFn(a) : false;

    if (minSq < bestDistSq) {
      bestDistSq = minSq;
      bestArrow = a;
      bestClear = clear;
      bestPx = closeX;
      bestPy = closeY;
    }

    if (denseAssisted && clear && minSq < bestClearDistSq) {
      bestClearDistSq = minSq;
      bestClearArrow = a;
      bestClearPx = closeX;
      bestClearPy = closeY;
    }
  }

  if (!bestArrow) return null;

  const bestDist = Math.sqrt(bestDistSq);

  if (
    denseAssisted &&
    !bestClear &&
    bestClearArrow &&
    bestDist > directHitThreshold
  ) {
    const clearDist = Math.sqrt(bestClearDistSq);
    const deltaAllowance = bestArrow.isBlocked ? tieBand * 1.15 : tieBand;
    if (clearDist - bestDist <= deltaAllowance) {
      return {
        arrow: bestClearArrow,
        dist: clearDist,
        point: { x: bestClearPx, y: bestClearPy },
      };
    }
  }

  return {
    arrow: bestArrow,
    dist: bestDist,
    point: { x: bestPx, y: bestPy },
  };
}

export interface GuideLineSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const GUIDE_EXT_LEN = 1200;

/**
 * Computes a straight sightline segment from an arrow's head cell
 * outward along its escape direction far past the screen borders.
 */
export function computeArrowGuideSegment(
  arrow: ArrowTile,
  cellStep: number
): GuideLineSegment {
  const head = arrow.cells[arrow.cells.length - 1];
  const start = cellCenter(head, cellStep);
  let x2 = start.x;
  let y2 = start.y;
  if (arrow.dir === 'RIGHT') x2 = start.x + GUIDE_EXT_LEN;
  else if (arrow.dir === 'LEFT') x2 = start.x - GUIDE_EXT_LEN;
  else if (arrow.dir === 'DOWN') y2 = start.y + GUIDE_EXT_LEN;
  else y2 = start.y - GUIDE_EXT_LEN;
  return { x1: start.x, y1: start.y, x2, y2 };
}
