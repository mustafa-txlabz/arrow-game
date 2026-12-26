import type {
  ArrowTile,
  Difficulty,
  Direction,
  GeneratedLevel,
  GridPoint,
  PuzzleShape,
} from '../types/game';

const DIRECTIONS: Direction[] = ['UP', 'RIGHT', 'DOWN', 'LEFT'];

const DIR_DELTA: Record<Direction, { dr: number; dc: number }> = {
  UP: { dr: -1, dc: 0 },
  RIGHT: { dr: 0, dc: 1 },
  DOWN: { dr: 1, dc: 0 },
  LEFT: { dr: 0, dc: -1 },
};

const DIR_DR = [-1, 0, 1, 0];
const DIR_DC = [0, 1, 0, -1];

/** Deterministic Mulberry32 PRNG so each level number generates a consistent puzzle */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function keyOf(r: number, c: number): string {
  return `${r},${c}`;
}

function getRayCells(
  row: number,
  col: number,
  dir: Direction,
  gridSize: number
): GridPoint[] {
  const cells: GridPoint[] = [];
  const { dr, dc } = DIR_DELTA[dir];
  let r = row + dr;
  let c = col + dc;

  while (r >= 0 && r < gridSize && c >= 0 && c < gridSize) {
    cells.push({ r, c });
    r += dr;
    c += dc;
  }
  return cells;
}

/**
 * Builds a flat occupancy bitmap (1 = occupied by a non-escaping arrow) in O(N).
 */
export function buildOccupancyGrid(
  arrows: ArrowTile[],
  gridSize: number
): Uint8Array {
  const occ = new Uint8Array(gridSize * gridSize);
  for (let i = 0; i < arrows.length; i++) {
    const a = arrows[i];
    if (a.state === 'escaping') continue;
    for (let j = 0; j < a.cells.length; j++) {
      const pt = a.cells[j];
      occ[pt.r * gridSize + pt.c] = 1;
    }
  }
  return occ;
}

/**
 * O(rayLen) zero-allocation path trace against a prebuilt/live occupancy grid.
 * Because valid arrows never cross their own exit vector, `target` itself in `occ`
 * never falsely blocks its own exit ray.
 */
export function traceArrowPathFast(
  occ: Uint8Array,
  target: ArrowTile,
  gridSize: number
): { clear: boolean; blockerCell: GridPoint | null; freeCells: number } {
  const head = target.cells[target.cells.length - 1];
  const { dr, dc } = DIR_DELTA[target.dir];
  let r = head.r + dr;
  let c = head.c + dc;
  let freeCells = 0;

  while (r >= 0 && r < gridSize && c >= 0 && c < gridSize) {
    if (occ[r * gridSize + c] === 1) {
      return { clear: false, blockerCell: { r, c }, freeCells };
    }
    freeCells += 1;
    r += dr;
    c += dc;
  }
  return { clear: true, blockerCell: null, freeCells };
}

/**
 * Traces an arrow's pointing ray to the outer board boundary.
 * Returns whether the path is unobstructed and the first blocking cell if obstructed.
 */
export function traceArrowPath(
  arrows: ArrowTile[],
  target: ArrowTile,
  gridSize: number
): { clear: boolean; blockerCell: GridPoint | null; freeCells: number } {
  const occ = new Uint8Array(gridSize * gridSize);
  for (let i = 0; i < arrows.length; i++) {
    const a = arrows[i];
    if (a.id === target.id || a.state === 'escaping') continue;
    for (let j = 0; j < a.cells.length; j++) {
      const pt = a.cells[j];
      occ[pt.r * gridSize + pt.c] = 1;
    }
  }
  return traceArrowPathFast(occ, target, gridSize);
}

/**
 * Checks whether an arrow's head has an unobstructed ray to the border of the grid.
 */
export function isArrowClear(
  arrows: ArrowTile[],
  target: ArrowTile,
  gridSize: number
): boolean {
  return traceArrowPath(arrows, target, gridSize).clear;
}

/**
 * Finds a currently escapable arrow for the Hint system in O(N * gridSize)
 * (builds occupancy once instead of scanning the full board per arrow).
 */
export function findEscapableArrow(
  arrows: ArrowTile[],
  gridSize: number,
  prebuiltOcc?: Uint8Array
): ArrowTile | null {
  const occ = prebuiltOcc ?? buildOccupancyGrid(arrows, gridSize);
  for (let i = 0; i < arrows.length; i++) {
    const arrow = arrows[i];
    if (arrow.state === 'escaping') continue;
    if (traceArrowPathFast(occ, arrow, gridSize).clear) {
      return arrow;
    }
  }
  return null;
}

/** Hard ceiling for arrows per level (strictly capped under 300) */
export const MAX_ARROWS = 290;
/** Minimum arrow floor once past the initial ramp (Lv 16+) */
export const MIN_ARROWS_POST_RAMP = 115;
/** Upper grid resolution allowing 110-260 long winding arrows even on curved silhouettes */
export const MAX_GRID_SIZE = 44;

const SMALL_GRID_SHAPES: Array<{ shape: PuzzleShape; weight: number }> = [
  { shape: 'square', weight: 1.4 },
  { shape: 'rect_horizontal', weight: 1.3 },
  { shape: 'rect_vertical', weight: 1.3 },
  { shape: 'diamond', weight: 1.25 },
  { shape: 'triangle', weight: 1.25 },
  { shape: 'circle', weight: 1.15 },
  { shape: 'hexagon', weight: 1.05 },
  { shape: 'cross', weight: 0.95 },
];

const ALL_SHAPES: Array<{ shape: PuzzleShape; weight: number }> = [
  { shape: 'square', weight: 1.4 },
  { shape: 'rect_horizontal', weight: 1.3 },
  { shape: 'rect_vertical', weight: 1.3 },
  { shape: 'triangle', weight: 1.3 },
  { shape: 'diamond', weight: 1.25 },
  { shape: 'circle', weight: 1.15 },
  { shape: 'hexagon', weight: 1.05 },
  { shape: 'cross', weight: 0.95 },
  { shape: 'leaf', weight: 1.15 },
  { shape: 'apple', weight: 1.1 },
  { shape: 'pear', weight: 1.0 },
  { shape: 'strawberry', weight: 1.05 },
  { shape: 'cherry', weight: 0.95 },
  { shape: 'pineapple', weight: 1.0 },
  { shape: 'heart', weight: 1.2 },
  { shape: 'random_blob', weight: 1.2 },
  { shape: 'random_poly', weight: 1.2 },
];

const CURATED_INTRO_SHAPES: PuzzleShape[] = [
  'square',
  'rect_horizontal',
  'diamond',
  'rect_vertical',
  'triangle',
  'circle',
  'leaf',
  'heart',
  'apple',
];

const shapeCache = new Map<number, PuzzleShape>();

/**
 * Deterministic shape selector across levels:
 * - Lv 1–9 introduce core geometric & classic silhouettes.
 * - Lv 10+ draws deterministically from geometric, fruit/nature, and procedural random shapes
 *   without repeating within 4 consecutive levels.
 */
export function getShapeForLevel(level: number): PuzzleShape {
  const safeLevel = Math.max(1, Math.floor(level));
  const cached = shapeCache.get(safeLevel);
  if (cached) return cached;

  const startLevel = safeLevel > 5000 ? safeLevel - 20 : 1;
  let maxComputed = 0;
  if (startLevel === 1) {
    for (let l = 1; l <= CURATED_INTRO_SHAPES.length; l++) {
      if (!shapeCache.has(l)) {
        shapeCache.set(l, CURATED_INTRO_SHAPES[l - 1]);
      }
    }
    maxComputed = CURATED_INTRO_SHAPES.length;
  } else {
    maxComputed = startLevel - 1;
  }

  for (let l = maxComputed + 1; l <= safeLevel; l++) {
    if (shapeCache.has(l)) continue;

    if (l <= CURATED_INTRO_SHAPES.length) {
      shapeCache.set(l, CURATED_INTRO_SHAPES[l - 1]);
      continue;
    }

    const pool = l <= 5 ? SMALL_GRID_SHAPES : ALL_SHAPES;
    const recent = new Set<PuzzleShape>();
    for (let prev = 1; prev <= 4; prev++) {
      const prevShape = shapeCache.get(l - prev);
      if (prevShape) recent.add(prevShape);
    }

    const eligible = pool.filter((entry) => !recent.has(entry.shape));
    const candidates = eligible.length > 0 ? eligible : pool;
    const totalWeight = candidates.reduce((sum, item) => sum + item.weight, 0);

    const rng = mulberry32((l * 0x45d9f3b + 0x27d4eb2d) >>> 0);
    rng();
    let roll = rng() * totalWeight;
    let picked = candidates[candidates.length - 1].shape;
    for (let i = 0; i < candidates.length; i++) {
      roll -= candidates[i].weight;
      if (roll <= 0) {
        picked = candidates[i].shape;
        break;
      }
    }
    shapeCache.set(l, picked);
  }

  return shapeCache.get(safeLevel) ?? 'square';
}

/**
 * Dynamic, full-board target arrow count per level:
 * - Lv 1–5: Easy difficulty, yet full & satisfying boards (24 → 52 arrows).
 * - Lv 6–15: Full-board ramp straight into 100+ arrows (Lv 6 ≈ 70, Lv 10 ≈ 115, Lv 13 ≈ 135–155).
 * - Lv 16+: ALWAYS > 100 arrows, varying deterministically inside ~118–282 arrows (hard cap <= 290).
 */
export function getTargetArrowCountForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));

  // Lv 1–5: Easy & approachable, yet filled with satisfying long curved arrows (no tiny stub spam)
  if (safeLevel === 1) return 22;
  if (safeLevel === 2) return 27;
  if (safeLevel === 3) return 33;
  if (safeLevel === 4) return 39;
  if (safeLevel === 5) return 45;

  const rng = mulberry32((safeLevel * 0x2c1b3c6d + 0x165667b1) >>> 0);
  rng();
  const r = rng();

  // Lv 6–15: Rapid ramp into rich, labyrinthine full-board puzzles
  if (safeLevel === 6) return 58 + Math.floor(r * 10); // 58–67
  if (safeLevel === 7) return 68 + Math.floor(r * 12); // 68–79
  if (safeLevel === 8) return 78 + Math.floor(r * 14); // 78–91
  if (safeLevel === 9) return 88 + Math.floor(r * 14); // 88–101
  if (safeLevel === 10) return 96 + Math.floor(r * 16); // 96–111
  if (safeLevel === 11) return 104 + Math.floor(r * 18); // 104–121
  if (safeLevel === 12) return 110 + Math.floor(r * 22); // 110–131
  if (safeLevel === 13) return 116 + Math.floor(r * 24); // 116–139
  if (safeLevel === 14) return 118 + Math.floor(r * 30); // 118–147
  if (safeLevel === 15) return 122 + Math.floor(r * 38); // 122–159

  // Lv 16+: Always > 100 arrows, varying organically across ~115–265 (hard cap 290)
  // Balances high arrow count with long, meandering multi-turn labyrinth arrows
  const rampT = Math.min(1, (safeLevel - 16) / 16);
  const maxForLevel = Math.round(180 + rampT * 82); // 180 → 262
  const minForLevel = Math.round(MIN_ARROWS_POST_RAMP + rampT * 5); // 115 → 120

  const bucketPhase = (safeLevel + Math.floor(r * 3)) % 3;
  const r2 = rng();
  const span = Math.max(20, maxForLevel - minForLevel);
  let target: number;
  if (bucketPhase === 0) {
    target = minForLevel + Math.floor(r2 * span * 0.4);
  } else if (bucketPhase === 1) {
    target = minForLevel + Math.floor(span * (0.32 + r2 * 0.36));
  } else {
    target = minForLevel + Math.floor(span * (0.62 + r2 * 0.38));
  }

  return Math.max(MIN_ARROWS_POST_RAMP, Math.min(MAX_ARROWS - 6, target));
}

function getBaseAverageArrowLen(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel <= 2) return 4.6;
  if (safeLevel <= 5) return 5.3;
  if (safeLevel <= 15) return 6.1;
  return 6.7;
}

function getBaseFillForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel <= 2) return 0.945;
  if (safeLevel <= 5) return 0.96;
  return 0.97;
}

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-8) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function rotatedEllipseInside(
  px: number,
  py: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angleRad: number
): boolean {
  const dx = px - cx;
  const dy = py - cy;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const u = dx * cos + dy * sin;
  const v = -dx * sin + dy * cos;
  return (u * u) / (rx * rx) + (v * v) / (ry * ry) <= 1;
}

/**
 * Generates a bold, plump, 4-connected silhouette mask on a `gridSize x gridSize` board
 * with zero isolated 1-cell orphans.
 */
function buildShapeMask(
  level: number,
  shape: PuzzleShape,
  gridSize: number
): { mask: Uint8Array; playableCells: number } {
  const totalCells = gridSize * gridSize;
  const mask = new Uint8Array(totalCells);

  if (shape === 'square') {
    mask.fill(1);
    return { mask, playableCells: totalCells };
  }

  // Bold horizontal & vertical rectangles filling most of the viewport
  if (shape === 'rect_horizontal' || shape === 'rect_vertical') {
    const band = Math.max(4, Math.min(gridSize - 2, Math.round(gridSize * 0.68)));
    const start = Math.floor((gridSize - band) / 2);
    const end = start + band - 1;
    let count = 0;
    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        const inside =
          shape === 'rect_horizontal'
            ? r >= start && r <= end
            : c >= start && c <= end;
        if (inside) {
          mask[r * gridSize + c] = 1;
          count += 1;
        }
      }
    }
    return { mask, playableCells: count };
  }

  const stemHalfW = Math.max(0.095, 1.56 / gridSize);
  const rng = mulberry32((level * 0x9e3779b1 + 0x3c6ef372) >>> 0);

  const triInverted = rng() < 0.22;
  const blobA2 = (rng() * 2 - 1) * 0.14;
  const blobA3 = (rng() * 2 - 1) * 0.1;
  const blobA4 = (rng() * 2 - 1) * 0.06;
  const blobP2 = rng() * Math.PI * 2;
  const blobP3 = rng() * Math.PI * 2;
  const blobP4 = rng() * Math.PI * 2;
  const blobTilt = rng() * Math.PI * 2;

  const polyVariant = Math.floor(rng() * 6);
  const polyRotQuarter = Math.floor(rng() * 4);

  for (let r = 0; r < gridSize; r++) {
    const ny = ((r + 0.5) / gridSize) * 2 - 1;
    for (let c = 0; c < gridSize; c++) {
      const nx = ((c + 0.5) / gridSize) * 2 - 1;
      let inside = false;

      switch (shape) {
        case 'diamond': {
          const pad = gridSize <= 10 ? 1.06 : 1.02;
          inside = Math.abs(nx) + Math.abs(ny) <= pad;
          break;
        }

        case 'triangle': {
          const yCoord = triInverted ? -ny : ny;
          if (yCoord >= -0.94 && yCoord <= 0.94) {
            const t = (yCoord + 0.94) / 1.88;
            const halfW = Math.max(1.08 / gridSize, 0.12 + 0.86 * t);
            inside = Math.abs(nx) <= halfW;
          }
          break;
        }

        case 'circle': {
          const rad = gridSize <= 10 ? 0.98 : 0.96;
          inside = nx * nx + ny * ny <= rad * rad;
          break;
        }

        case 'hexagon': {
          const ax = Math.abs(nx);
          const ay = Math.abs(ny);
          inside = Math.max(ax * 1.02, ax * 0.51 + ay * 0.89) <= 0.96;
          break;
        }

        case 'cross': {
          const armW = 0.44;
          inside =
            (Math.abs(nx) <= armW && Math.abs(ny) <= 0.96) ||
            (Math.abs(ny) <= armW && Math.abs(nx) <= 0.96);
          break;
        }

        case 'leaf': {
          // Bold diagonal leaf blade with thick curved stem
          const u = (nx + ny) * 0.70710678;
          const v = (ny - nx) * 0.70710678;
          if (u >= -0.94 && u <= 0.58) {
            const s = (u + 0.94) / 1.52;
            const bladeHalfW =
              0.78 * Math.sin(Math.pow(s, 0.74) * Math.PI) + 0.11 * (1 - s);
            if (Math.abs(v) <= bladeHalfW) inside = true;
          }
          if (!inside && u >= 0.44 && u <= 1.0) {
            const curveCenter = 0.055 * Math.sin((u - 0.44) * 5.0);
            if (Math.abs(v - curveCenter) <= stemHalfW * 1.1) inside = true;
          }
          break;
        }

        case 'apple': {
          const ax = Math.abs(nx);
          const ay = ny - 0.09;
          const cleft =
            ay < 0
              ? 0.16 * Math.exp(-(ax * ax) / 0.048)
              : -0.09 * Math.exp(-(ax * ax) / 0.036);
          const scaleX = 0.86 - 0.13 * Math.max(-0.55, ay);
          if (
            (ax * ax) / (scaleX * scaleX) +
              ((ay + cleft) * (ay + cleft)) / (0.72 * 0.72) <=
            1.0
          ) {
            inside = true;
          }
          if (
            !inside &&
            pointToSegmentDist(nx, ny, 0.0, -0.38, 0.09, -0.86) <= stemHalfW
          ) {
            inside = true;
          }
          if (
            !inside &&
            rotatedEllipseInside(nx, ny, 0.3, -0.68, 0.27, 0.135, -0.42)
          ) {
            inside = true;
          }
          break;
        }

        case 'pear': {
          const dBelly = Math.hypot(nx, ny - 0.27) - 0.67;
          const dNeck = Math.hypot(nx, ny + 0.2) - 0.42;
          const k = 0.36;
          const h = Math.max(k - Math.abs(dBelly - dNeck), 0) / k;
          const smoothD = Math.min(dBelly, dNeck) - h * h * k * 0.25;
          if (smoothD <= 0) inside = true;
          if (
            !inside &&
            pointToSegmentDist(nx, ny, 0.0, -0.48, 0.08, -0.9) <= stemHalfW
          ) {
            inside = true;
          }
          break;
        }

        case 'strawberry': {
          if (
            pointToSegmentDist(nx, ny, 0.0, -0.5, 0.0, -0.9) <= stemHalfW ||
            (ny >= -0.68 && ny <= -0.36 && Math.abs(nx) <= 0.6)
          ) {
            inside = true;
          }
          if (!inside && ny >= -0.54 && ny <= 0.89) {
            const topRound =
              ny < -0.2
                ? Math.sqrt(Math.max(0, 1 - Math.pow((-0.2 - ny) / 0.36, 2)))
                : 1;
            const taper =
              ny >= -0.2
                ? Math.pow(Math.max(0, 1 - (ny + 0.2) / 1.11), 0.56)
                : 1;
            const halfW = Math.max(
              ny <= 0.8 ? 1.08 / gridSize : 0,
              0.8 * topRound * taper
            );
            if (Math.abs(nx) <= halfW) inside = true;
          }
          break;
        }

        case 'cherry': {
          // Plump twin cherries filling the lower frame cleanly
          if (
            Math.hypot(nx + 0.43, ny - 0.4) <= 0.45 ||
            Math.hypot(nx - 0.43, ny - 0.4) <= 0.45
          ) {
            inside = true;
          }
          if (
            !inside &&
            (pointToSegmentDist(nx, ny, -0.42, 0.14, 0.0, -0.8) <= stemHalfW * 1.1 ||
              pointToSegmentDist(nx, ny, 0.42, 0.14, 0.0, -0.8) <= stemHalfW * 1.1)
          ) {
            inside = true;
          }
          if (
            !inside &&
            rotatedEllipseInside(nx, ny, 0.3, -0.67, 0.29, 0.145, 0.34)
          ) {
            inside = true;
          }
          break;
        }

        case 'pineapple': {
          if ((nx * nx) / (0.64 * 0.64) + ((ny - 0.25) * (ny - 0.25)) / (0.66 * 0.66) <= 1) {
            inside = true;
          }
          if (
            !inside &&
            (pointToSegmentDist(nx, ny, 0, -0.26, 0, -0.92) <= stemHalfW * 1.35 ||
              pointToSegmentDist(nx, ny, -0.1, -0.26, -0.48, -0.78) <= stemHalfW * 1.2 ||
              pointToSegmentDist(nx, ny, 0.1, -0.26, 0.48, -0.78) <= stemHalfW * 1.2)
          ) {
            inside = true;
          }
          break;
        }

        case 'heart': {
          const hx = nx * 1.14;
          const hy = (-ny + 0.08) * 1.11;
          const t = hx * hx + hy * hy - 1;
          inside = t * t * t - hx * hx * (hy * hy * hy) <= 0;
          break;
        }

        case 'random_blob': {
          const theta = Math.atan2(ny, nx) + blobTilt;
          const r =
            0.79 +
            blobA2 * Math.cos(2 * theta + blobP2) +
            blobA3 * Math.cos(3 * theta + blobP3) +
            blobA4 * Math.cos(4 * theta + blobP4);
          inside = Math.hypot(nx, ny) <= Math.min(0.97, Math.max(0.48, r));
          break;
        }

        case 'random_poly':
        default: {
          if (polyVariant === 0) {
            // Bold hollow ring / frame
            const d = Math.hypot(nx, ny);
            inside = d >= 0.3 && d <= 0.96;
          } else if (polyVariant === 1) {
            // 4-point rounded star
            const val =
              Math.pow(Math.abs(nx), 0.78) + Math.pow(Math.abs(ny), 0.78);
            inside = val <= 1.02 || Math.hypot(nx, ny) <= 0.38;
          } else if (polyVariant === 2) {
            // Hourglass / butterfly
            inside =
              Math.abs(ny) <= 0.94 &&
              Math.abs(nx) <= 0.32 + 0.62 * Math.abs(ny);
          } else if (polyVariant === 3) {
            // Heraldic shield
            if (ny >= -0.92 && ny <= 0.94) {
              const halfW =
                ny <= 0.05
                  ? 0.88
                  : Math.max(
                      ny <= 0.84 ? 1.08 / gridSize : 0,
                      0.88 * Math.pow(Math.max(0, 1 - (ny - 0.05) / 0.9), 0.58)
                    );
              inside = Math.abs(nx) <= halfW;
            }
          } else if (polyVariant === 4) {
            // Stepped ziggurat pyramid
            if (ny >= -0.92 && ny <= 0.92) {
              const halfW = ny < -0.32 ? 0.38 : ny < 0.3 ? 0.66 : 0.94;
              inside = Math.abs(nx) <= halfW;
            }
          } else {
            // Rotated bold L-bracket
            let rx = nx;
            let ry = ny;
            for (let q = 0; q < polyRotQuarter; q++) {
              const tmp = rx;
              rx = -ry;
              ry = tmp;
            }
            inside =
              rx >= -0.94 &&
              rx <= 0.94 &&
              ry >= -0.94 &&
              ry <= 0.94 &&
              (rx <= 0.04 || ry >= -0.04);
          }
          break;
        }
      }

      if (inside) {
        mask[r * gridSize + c] = 1;
      }
    }
  }

  // Keep only the largest 4-connected component so stems/details are never stranded
  const visited = new Uint8Array(totalCells);
  let bestComponent: number[] = [];
  const queue = new Int32Array(totalCells);

  for (let i = 0; i < totalCells; i++) {
    if (mask[i] !== 1 || visited[i] !== 0) continue;
    let qHead = 0;
    let qTail = 0;
    queue[qTail++] = i;
    visited[i] = 1;
    const comp: number[] = [];

    while (qHead < qTail) {
      const cur = queue[qHead++];
      comp.push(cur);
      const cr = Math.floor(cur / gridSize);
      const cc = cur % gridSize;
      for (let d = 0; d < 4; d++) {
        const nr = cr + DIR_DR[d];
        const nc = cc + DIR_DC[d];
        if (nr < 0 || nr >= gridSize || nc < 0 || nc >= gridSize) continue;
        const nIdx = nr * gridSize + nc;
        if (mask[nIdx] === 1 && visited[nIdx] === 0) {
          visited[nIdx] = 1;
          queue[qTail++] = nIdx;
        }
      }
    }

    if (comp.length > bestComponent.length) {
      bestComponent = comp;
    }
  }

  mask.fill(0);
  for (let i = 0; i < bestComponent.length; i++) {
    mask[bestComponent[i]] = 1;
  }

  // Prune any isolated 0-neighbor cell
  for (let i = 0; i < totalCells; i++) {
    if (mask[i] !== 1) continue;
    const cr = Math.floor(i / gridSize);
    const cc = i % gridSize;
    let deg = 0;
    for (let d = 0; d < 4; d++) {
      const nr = cr + DIR_DR[d];
      const nc = cc + DIR_DC[d];
      if (
        nr >= 0 &&
        nr < gridSize &&
        nc >= 0 &&
        nc < gridSize &&
        mask[nr * gridSize + nc] === 1
      ) {
        deg += 1;
      }
    }
    if (deg === 0) mask[i] = 0;
  }

  let playableCells = 0;
  for (let i = 0; i < totalCells; i++) {
    if (mask[i] === 1) playableCells += 1;
  }

  if (playableCells < 16) {
    mask.fill(1);
    return { mask, playableCells: totalCells };
  }

  return { mask, playableCells };
}

/**
 * Dynamically solves the minimum grid resolution so the level's shape holds
 * the target arrow count densely without wasting empty outer cells.
 */
function solveGridAndMask(level: number, shape: PuzzleShape, targetArrows: number): {
  gridSize: number;
  mask: Uint8Array;
  playableCells: number;
} {
  const safeLevel = Math.max(1, Math.floor(level));
  const avgLen = getBaseAverageArrowLen(safeLevel);
  const fill = getBaseFillForLevel(safeLevel);
  const neededPlayable = Math.ceil((targetArrows * avgLen) / fill);
  const minStart = safeLevel <= 2 ? 8 : safeLevel <= 5 ? 10 : 12;

  let gridSize = Math.max(minStart, Math.ceil(Math.sqrt(neededPlayable)));
  if (gridSize > MAX_GRID_SIZE) gridSize = MAX_GRID_SIZE;

  let result = buildShapeMask(safeLevel, shape, gridSize);
  while (result.playableCells < neededPlayable && gridSize < MAX_GRID_SIZE) {
    gridSize += 1;
    result = buildShapeMask(safeLevel, shape, gridSize);
  }

  return {
    gridSize,
    mask: result.mask,
    playableCells: result.playableCells,
  };
}

/** Returns the dynamic grid dimension chosen for `level`. */
export function getGridSizeForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  const shape = getShapeForLevel(safeLevel);
  const targetArrows = getTargetArrowCountForLevel(safeLevel);
  return solveGridAndMask(safeLevel, shape, targetArrows).gridSize;
}

export function getLevelDifficulty(level: number): Difficulty {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel <= 5) return 'Easy';
  if (safeLevel <= 15) return 'Normal';
  if (safeLevel <= 35) return 'Hard';
  return 'Master';
}

export interface ShapeRules {
  maxBends: number;
  allowUTurns: boolean;
}

type ArrowArchetype =
  | 'spiral_coil'
  | 'zigzag_snake'
  | 'u_hook'
  | 's_curve'
  | 'winding_pipe'
  | 'long_corridor';

export function getShapeRulesForLevel(level: number): ShapeRules {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel <= 2) {
    return { maxBends: 4, allowUTurns: false };
  }
  if (safeLevel === 3) {
    return { maxBends: 6, allowUTurns: true };
  }
  if (safeLevel <= 5) {
    return { maxBends: 8, allowUTurns: true };
  }
  if (safeLevel <= 12) {
    return { maxBends: 14, allowUTurns: true };
  }
  if (safeLevel <= 30) {
    return { maxBends: 18, allowUTurns: true };
  }
  return { maxBends: 22, allowUTurns: true };
}

interface LevelProgressionTargets {
  level: number;
  gridSize: number;
  playableCells: number;
  complexityFactor: number;
  targetOccupied: number;
  targetArrows: number;
  idealInitFree: number;
  maxOneCell: number;
}

function getLevelTargets(
  level: number,
  gridSize: number,
  playableCells: number,
  rawTargetArrows: number
): LevelProgressionTargets {
  const safeLevel = Math.max(1, Math.floor(level));
  const complexityFactor =
    safeLevel <= 5 ? 0.1 : Math.min(1, 0.22 + (safeLevel - 5) / 60);

  const baseFill = getBaseFillForLevel(safeLevel);
  const targetOccupied = Math.min(
    playableCells,
    Math.round(playableCells * baseFill)
  );

  // Allow rich long labyrinth arrows while ensuring every level stays tightly packed
  const maxByCells = Math.floor(targetOccupied / 3.8);
  const minByCells = Math.max(6, Math.ceil(targetOccupied / 11.5));
  const targetArrows = Math.max(
    minByCells,
    Math.min(MAX_ARROWS, maxByCells, rawTargetArrows)
  );

  // Friendly, generous openings on Easy Lv 1–5; tighter satisfying bottlenecks after Lv 5
  const idealInitFree =
    safeLevel <= 5
      ? Math.max(5, Math.min(9, Math.round(targetArrows * 0.2)))
      : Math.max(3, Math.floor(gridSize * 0.3));

  // Zero 1-cell dot stubs across the entire game (clean labyrinth aesthetic)
  const maxOneCell = 0;

  return {
    level: safeLevel,
    gridSize,
    playableCells,
    complexityFactor,
    targetOccupied,
    targetArrows,
    idealInitFree,
    maxOneCell,
  };
}

/**
 * Validates that an arrow has clean, non-self-crossing geometry:
 * - 1 cell (compact blocker) or >= 2 orthogonally connected distinct in-bounds cells
 * - Final segment enters the head along `dir`
 * - Bend count <= `rules.maxBends`
 * - Exit vector from the head is completely unobstructed by the arrow's own body
 */
export function isCleanArrowShape(
  cells: GridPoint[],
  dir: Direction,
  gridSize: number,
  rules: ShapeRules = { maxBends: 12, allowUTurns: true }
): boolean {
  if (cells.length === 0) return false;

  const seen = new Set<string>();
  for (const pt of cells) {
    if (pt.r < 0 || pt.r >= gridSize || pt.c < 0 || pt.c >= gridSize) {
      return false;
    }
    const k = keyOf(pt.r, pt.c);
    if (seen.has(k)) return false;
    seen.add(k);
  }

  if (cells.length === 1) {
    return true;
  }

  const exitDelta = DIR_DELTA[dir];
  const preHead = cells[cells.length - 2];
  const head = cells[cells.length - 1];
  if (head.r - preHead.r !== exitDelta.dr || head.c - preHead.c !== exitDelta.dc) {
    return false;
  }

  let bends = 0;
  let lastTurnSign = 0;
  let prevDr = 0;
  let prevDc = 0;

  for (let i = 1; i < cells.length; i++) {
    const dr = cells[i].r - cells[i - 1].r;
    const dc = cells[i].c - cells[i - 1].c;

    if (Math.abs(dr) + Math.abs(dc) !== 1) return false;

    if (!rules.allowUTurns && dr * exitDelta.dr + dc * exitDelta.dc < 0) {
      return false;
    }

    if (i > 1 && (dr !== prevDr || dc !== prevDc)) {
      bends += 1;
      if (bends > rules.maxBends) return false;

      const turnSign = Math.sign(prevDr * dc - prevDc * dr);
      if (turnSign === 0) return false;
      if (!rules.allowUTurns && bends === 2 && turnSign === lastTurnSign) {
        return false;
      }
      lastTurnSign = turnSign;
    }

    prevDr = dr;
    prevDc = dc;
  }

  const exitRay = getRayCells(head.r, head.c, dir, gridSize);
  for (const rayPt of exitRay) {
    if (seen.has(keyOf(rayPt.r, rayPt.c))) {
      return false;
    }
  }

  return true;
}

interface AttemptMetrics {
  arrows: ArrowTile[];
  occupiedCount: number;
  waveCount: number;
  initialFreeCount: number;
  longPipeCount: number;
  mediumCurveCount: number;
  shortKeyCount: number;
  oneCellCount: number;
  multiBendCount: number;
  deepBendCount: number;
  totalBends: number;
}

function countBends(cells: GridPoint[]): number {
  if (cells.length < 3) return 0;
  let bends = 0;
  let prevDr = cells[1].r - cells[0].r;
  let prevDc = cells[1].c - cells[0].c;
  for (let i = 2; i < cells.length; i++) {
    const dr = cells[i].r - cells[i - 1].r;
    const dc = cells[i].c - cells[i - 1].c;
    if (dr !== prevDr || dc !== prevDc) {
      bends += 1;
    }
    prevDr = dr;
    prevDc = dc;
  }
  return bends;
}

/**
 * Fast O(W * N * G) flat-array complexity evaluator with zero Set/string allocations.
 */
function evaluatePuzzleComplexityFast(
  arrows: ArrowTile[],
  gridSize: number
): Omit<AttemptMetrics, 'arrows' | 'occupiedCount'> {
  const totalCells = gridSize * gridSize;
  const occ = new Uint8Array(totalCells);
  const n = arrows.length;
  const active = new Uint8Array(n);
  const headR = new Int16Array(n);
  const headC = new Int16Array(n);
  const dirIdx = new Uint8Array(n);

  let longPipeCount = 0;
  let mediumCurveCount = 0;
  let shortKeyCount = 0;
  let oneCellCount = 0;
  let multiBendCount = 0;
  let deepBendCount = 0;
  let totalBends = 0;

  for (let i = 0; i < n; i++) {
    const a = arrows[i];
    active[i] = 1;
    for (const pt of a.cells) {
      occ[pt.r * gridSize + pt.c] = 1;
    }
    const head = a.cells[a.cells.length - 1];
    headR[i] = head.r;
    headC[i] = head.c;
    dirIdx[i] =
      a.dir === 'UP' ? 0 : a.dir === 'RIGHT' ? 1 : a.dir === 'DOWN' ? 2 : 3;

    const bends = countBends(a.cells);
    totalBends += bends;
    if (bends >= 2) multiBendCount += 1;
    if (bends >= 4) deepBendCount += 1;

    if (a.cells.length >= 5) longPipeCount += 1;
    else if (a.cells.length >= 3) mediumCurveCount += 1;
    else {
      shortKeyCount += 1;
      if (a.cells.length === 1) oneCellCount += 1;
    }
  }

  let remainingCount = n;
  let waveCount = 0;
  let initialFreeCount = 0;
  const freeIndices: number[] = [];

  while (remainingCount > 0) {
    freeIndices.length = 0;
    for (let i = 0; i < n; i++) {
      if (active[i] === 0) continue;
      const d = dirIdx[i];
      const dr = DIR_DR[d];
      const dc = DIR_DC[d];
      let r = headR[i] + dr;
      let c = headC[i] + dc;
      let clear = true;
      while (r >= 0 && r < gridSize && c >= 0 && c < gridSize) {
        if (occ[r * gridSize + c] !== 0) {
          clear = false;
          break;
        }
        r += dr;
        c += dc;
      }
      if (clear) {
        freeIndices.push(i);
      }
    }

    if (freeIndices.length === 0) break;
    if (waveCount === 0) {
      initialFreeCount = freeIndices.length;
    }
    waveCount += 1;

    for (const idx of freeIndices) {
      active[idx] = 0;
      for (const pt of arrows[idx].cells) {
        occ[pt.r * gridSize + pt.c] = 0;
      }
    }
    remainingCount -= freeIndices.length;
  }

  return {
    waveCount,
    initialFreeCount,
    longPipeCount,
    mediumCurveCount,
    shortKeyCount,
    oneCellCount,
    multiBendCount,
    deepBendCount,
    totalBends,
  };
}

function pickArchetypeAndLength(
  targets: LevelProgressionTargets,
  rules: ShapeRules,
  occupiedCount: number,
  rand: () => number
): { archetype: ArrowArchetype; desiredLen: number; minLen: number } {
  const { level, gridSize, playableCells } = targets;
  const cellsLeft = Math.max(1, playableCells - occupiedCount);
  const fillRatioNow = occupiedCount / playableCells;

  // Dramatic long winding snakes sized proportionally to board resolution
  const capLong = Math.min(
    level <= 2 ? 12 : level <= 5 ? 18 : 30,
    Math.max(8, Math.floor(gridSize * (level <= 5 ? 0.72 : 0.92)))
  );

  const pickLongSnake = (): {
    archetype: ArrowArchetype;
    desiredLen: number;
    minLen: number;
  } => {
    const r = rand();
    const minGoal = Math.min(cellsLeft, level <= 2 ? 5 : level <= 5 ? 6 : 8);
    const desired = Math.min(
      cellsLeft,
      minGoal + Math.floor(rand() * Math.max(2, capLong - minGoal + 1))
    );
    const minLen = level <= 5 ? 3 : fillRatioNow < 0.75 ? 4 : 3;

    if (rules.allowUTurns && r < 0.28) {
      return { archetype: 'spiral_coil', desiredLen: desired, minLen };
    }
    if (r < 0.64) {
      return { archetype: 'zigzag_snake', desiredLen: desired, minLen };
    }
    if (r < 0.9) {
      return { archetype: 'winding_pipe', desiredLen: desired, minLen };
    }
    // Occasional dramatic long corridor run with a crisp hook, just like top puzzles
    return {
      archetype: 'long_corridor',
      desiredLen: Math.min(cellsLeft, Math.max(6, Math.floor(desired * 0.8))),
      minLen,
    };
  };

  const pickMediumSnake = (): {
    archetype: ArrowArchetype;
    desiredLen: number;
    minLen: number;
  } => {
    const r = rand();
    const baseMin = level <= 2 ? 4 : 5;
    const desired = Math.min(
      cellsLeft,
      baseMin + Math.floor(rand() * (rules.allowUTurns ? 7 : 4))
    );
    const minLen = level <= 5 ? 3 : fillRatioNow < 0.72 ? 4 : 3;
    if (rules.allowUTurns && r < 0.45) {
      return { archetype: 'u_hook', desiredLen: desired, minLen };
    }
    if (r < 0.82) {
      return { archetype: 's_curve', desiredLen: desired, minLen };
    }
    return { archetype: 'zigzag_snake', desiredLen: desired, minLen };
  };

  // Early & mid board: overwhelmingly long meandering multi-turn snakes & coils
  if (fillRatioNow < 0.58 && cellsLeft >= 6) {
    return rand() < (level <= 2 ? 0.62 : 0.8) ? pickLongSnake() : pickMediumSnake();
  }

  // Dense mid-late weave: still strongly favor winding 5–18 cell paths
  if (fillRatioNow < 0.86 && cellsLeft >= 4) {
    return rand() < 0.56 ? pickLongSnake() : pickMediumSnake();
  }

  // Late pocket routing: curvy 3–10 cell snakes before any short fallback
  return {
    archetype: rules.allowUTurns && rand() < 0.5 ? 'zigzag_snake' : 's_curve',
    desiredLen: Math.min(cellsLeft, 4 + Math.floor(rand() * 6)),
    minLen: 3,
  };
}

function buildBoardAttempt(
  level: number,
  targets: LevelProgressionTargets,
  rules: ShapeRules,
  mask: Uint8Array,
  rand: () => number
): AttemptMetrics {
  const {
    gridSize,
    playableCells,
    targetOccupied,
    complexityFactor,
    maxOneCell,
  } = targets;
  const totalCells = gridSize * gridSize;

  // Flat typed-array representation with zero Set allocations inside inner search
  const occ = new Int32Array(totalCells).fill(-1);
  const minRayOrder = new Float64Array(totalCells).fill(Infinity);
  const unblockedHotspot = new Uint16Array(totalCells);
  const usedStamp = new Int32Array(totalCells);
  let stampId = 0;

  // O(1) swap-remove free list of empty active silhouette cells
  const freeCells = new Int32Array(playableCells);
  const freePos = new Int32Array(totalCells).fill(-1);
  let freeCount = 0;
  for (let i = 0; i < totalCells; i++) {
    if (mask[i] === 1) {
      freePos[i] = freeCount;
      freeCells[freeCount++] = i;
    }
  }

  const arrowOrder: number[] = [];
  const arrowHeadIdx: number[] = [];
  const arrowDirIdx: number[] = [];
  const arrowBlocked = new Uint8Array(MAX_ARROWS + 8);
  const placed: ArrowTile[] = [];

  let occupiedCount = 0;
  let oneCellCount = 0;

  const inwardTargetLen = Math.max(2, Math.floor(gridSize * 0.42));
  const maxGuards = Math.min(3600, playableCells * 3 + 180);
  let guard = 0;
  let rejectStreak = 0;
  let hotspotsDirty = true;

  const removeFreeCell = (cellIdx: number) => {
    const pos = freePos[cellIdx];
    if (pos < 0) return;
    freeCount -= 1;
    const lastIdx = freeCells[freeCount];
    freeCells[pos] = lastIdx;
    freePos[lastIdx] = pos;
    freePos[cellIdx] = -1;
  };

  const refreshUnblockedHotspots = () => {
    if (!hotspotsDirty) return;
    hotspotsDirty = false;
    unblockedHotspot.fill(0);
    for (let i = 0; i < placed.length; i++) {
      if (arrowBlocked[i] !== 0) continue;
      const hi = arrowHeadIdx[i];
      const hr = Math.floor(hi / gridSize);
      const hc = hi % gridSize;
      const d = arrowDirIdx[i];
      const dr = DIR_DR[d];
      const dc = DIR_DC[d];
      let r = hr + dr;
      let c = hc + dc;
      let isBlocked = false;
      while (r >= 0 && r < gridSize && c >= 0 && c < gridSize) {
        if (occ[r * gridSize + c] !== -1) {
          isBlocked = true;
          break;
        }
        r += dr;
        c += dc;
      }
      if (isBlocked) {
        arrowBlocked[i] = 1;
        continue;
      }
      r = hr + dr;
      c = hc + dc;
      while (r >= 0 && r < gridSize && c >= 0 && c < gridSize) {
        unblockedHotspot[r * gridSize + c] += 1;
        r += dr;
        c += dc;
      }
    }
  };

  const rebalanceOrders = () => {
    const n = placed.length;
    if (n === 0) return;
    const indices = Array.from({ length: n }, (_, i) => i);
    indices.sort((a, b) => arrowOrder[a] - arrowOrder[b]);
    for (let rank = 0; rank < n; rank++) {
      arrowOrder[indices[rank]] = (rank + 1) * 1_000_000;
    }
    minRayOrder.fill(Infinity);
    for (let i = 0; i < n; i++) {
      const ord = arrowOrder[i];
      const hi = arrowHeadIdx[i];
      const hr = Math.floor(hi / gridSize);
      const hc = hi % gridSize;
      const d = arrowDirIdx[i];
      const dr = DIR_DR[d];
      const dc = DIR_DC[d];
      let r = hr + dr;
      let c = hc + dc;
      while (r >= 0 && r < gridSize && c >= 0 && c < gridSize) {
        const cellIdx = r * gridSize + c;
        if (ord < minRayOrder[cellIdx]) minRayOrder[cellIdx] = ord;
        r += dr;
        c += dc;
      }
    }
  };

  const commitArrow = (
    cells: GridPoint[],
    dIdx: number,
    maxBlockerOrder: number,
    minBlockedRayOrder: number
  ): boolean => {
    if (placed.length >= MAX_ARROWS) return false;

    let M = maxBlockerOrder;
    let m = minBlockedRayOrder;
    if (m - M < 1e-4) {
      rebalanceOrders();
      const head = cells[cells.length - 1];
      const dr = DIR_DR[dIdx];
      const dc = DIR_DC[dIdx];
      M = -Infinity;
      let rr = head.r + dr;
      let cc = head.c + dc;
      while (rr >= 0 && rr < gridSize && cc >= 0 && cc < gridSize) {
        const o = occ[rr * gridSize + cc];
        if (o !== -1 && arrowOrder[o] > M) M = arrowOrder[o];
        rr += dr;
        cc += dc;
      }
      m = Infinity;
      for (const pt of cells) {
        const ro = minRayOrder[pt.r * gridSize + pt.c];
        if (ro < m) m = ro;
      }
      if (m <= M + 1e-4) return false;
    }

    let newOrder: number;
    if (M === -Infinity && m === Infinity) {
      newOrder = 1_000_000_000 + placed.length * 1_000_000;
    } else if (M === -Infinity) {
      newOrder = m - 1_000_000;
    } else if (m === Infinity) {
      newOrder = M + 1_000_000;
    } else {
      newOrder = (M + m) * 0.5;
    }

    const idx = placed.length;
    const head = cells[cells.length - 1];
    const headIdx = head.r * gridSize + head.c;

    arrowOrder.push(newOrder);
    arrowHeadIdx.push(headIdx);
    arrowDirIdx.push(dIdx);

    for (const pt of cells) {
      const cellIdx = pt.r * gridSize + pt.c;
      occ[cellIdx] = idx;
      removeFreeCell(cellIdx);
    }
    occupiedCount += cells.length;

    const dr = DIR_DR[dIdx];
    const dc = DIR_DC[dIdx];
    let rr = head.r + dr;
    let cc = head.c + dc;
    while (rr >= 0 && rr < gridSize && cc >= 0 && cc < gridSize) {
      const cellIdx = rr * gridSize + cc;
      if (newOrder < minRayOrder[cellIdx]) {
        minRayOrder[cellIdx] = newOrder;
      }
      rr += dr;
      cc += dc;
    }

    if (cells.length === 1) oneCellCount += 1;
    hotspotsDirty = true;

    placed.push({
      id: `L${level}-A${idx}`,
      cells,
      dir: DIRECTIONS[dIdx],
      state: 'idle',
    });
    return true;
  };

  interface HeadCandidate {
    hr: number;
    hc: number;
    pr: number;
    pc: number;
    dIdx: number;
    maxBlockerOrder: number;
    score: number;
  }

  const easyOpening = targets.level <= 5;
  const blockedThreshold = easyOpening ? 0.36 : 0.16;
  const sampleBase = gridSize <= 16 ? 999 : gridSize <= 28 ? 84 : 60;

  // Phase 1: Ranked labyrinth routing producing long, multi-turn interlocking snakes inside `mask`
  while (
    occupiedCount < targetOccupied &&
    freeCount > 1 &&
    placed.length < MAX_ARROWS &&
    guard < maxGuards
  ) {
    guard += 1;
    refreshUnblockedHotspots();

    const fillRatioNow = occupiedCount / playableCells;
    const { archetype, desiredLen, minLen } = pickArchetypeAndLength(
      targets,
      rules,
      occupiedCount,
      rand
    );

    const candidates: HeadCandidate[] = [];
    const allowBlockedPoints = fillRatioNow >= blockedThreshold;
    const expandedCap = freeCount <= 180 ? freeCount : 150;
    const scanCount =
      freeCount <= sampleBase
        ? freeCount
        : fillRatioNow >= 0.78 || rejectStreak >= 8
          ? expandedCap
          : sampleBase;

    if (scanCount < freeCount) {
      // Partial Fisher-Yates shuffle on active freeCells subset
      for (let i = 0; i < scanCount; i++) {
        const swapIdx = i + Math.floor(rand() * (freeCount - i));
        const a = freeCells[i];
        const b = freeCells[swapIdx];
        freeCells[i] = b;
        freePos[b] = i;
        freeCells[swapIdx] = a;
        freePos[a] = swapIdx;
      }
    }

    for (let sIdx = 0; sIdx < scanCount; sIdx++) {
      const headIdx = freeCells[sIdx];
      const r = Math.floor(headIdx / gridSize);
      const c = headIdx % gridSize;
      const mHead = minRayOrder[headIdx];
      const hotspotHead = unblockedHotspot[headIdx];

      for (let dIdx = 0; dIdx < 4; dIdx++) {
        const dr = DIR_DR[dIdx];
        const dc = DIR_DC[dIdx];

        let rr = r + dr;
        let cc = c + dc;
        let maxBlockerOrder = -Infinity;
        let rayLen = 0;
        let blockerCount = 0;

        // Ray scans full board (including masked-out gaps) to catch cross-lobe blockers
        while (rr >= 0 && rr < gridSize && cc >= 0 && cc < gridSize) {
          const o = occ[rr * gridSize + cc];
          if (o !== -1) {
            blockerCount += 1;
            const ord = arrowOrder[o];
            if (ord > maxBlockerOrder) maxBlockerOrder = ord;
          }
          rayLen += 1;
          rr += dr;
          cc += dc;
        }

        if (!allowBlockedPoints && blockerCount > 0) continue;
        if (mHead <= maxBlockerOrder + 1e-4) continue;

        const pr = r - dr;
        const pc = c - dc;
        if (pr < 0 || pr >= gridSize || pc < 0 || pc >= gridSize) continue;
        const preIdx = pr * gridSize + pc;
        if (
          mask[preIdx] !== 1 ||
          occ[preIdx] !== -1 ||
          minRayOrder[preIdx] <= maxBlockerOrder + 1e-4
        ) {
          continue;
        }

        const hotspotPre = unblockedHotspot[preIdx];
        const rayScore =
          rayLen === 0
            ? -24
            : rayLen === 1 && fillRatioNow < 0.72
              ? -10
              : Math.min(gridSize - 1, rayLen) * (fillRatioNow < 0.7 ? 2.2 : 1.0) +
                (rayLen >= inwardTargetLen ? 4 : 0);

        const unblockedBonus =
          (hotspotHead + hotspotPre) * (5.2 + complexityFactor * 3.6);
        const alreadyBlockedBonus =
          blockerCount > 0
            ? easyOpening
              ? 6
              : 12 + complexityFactor * 7
            : 0;

        const score =
          rayScore +
          unblockedBonus +
          alreadyBlockedBonus +
          rand() * 2.2;

        candidates.push({
          hr: r,
          hc: c,
          pr,
          pc,
          dIdx,
          maxBlockerOrder,
          score,
        });
      }
    }

    if (candidates.length === 0) break;

    candidates.sort((a, b) => b.score - a.score);
    const topSlice = Math.min(
      candidates.length,
      Math.max(2, Math.ceil(candidates.length * 0.16))
    );
    const start = candidates[Math.floor(rand() * topSlice)];

    const drExit = DIR_DR[start.dIdx];
    const dcExit = DIR_DC[start.dIdx];
    const M = start.maxBlockerOrder;
    const headIdx = start.hr * gridSize + start.hc;
    const preIdx = start.pr * gridSize + start.pc;
    let m = Math.min(minRayOrder[headIdx], minRayOrder[preIdx]);

    const reversedCells: GridPoint[] = [
      { r: start.hr, c: start.hc },
      { r: start.pr, c: start.pc },
    ];
    stampId += 1;
    usedStamp[headIdx] = stampId;
    usedStamp[preIdx] = stampId;

    let curR = start.pr;
    let curC = start.pc;
    let prevDr = start.pr - start.hr;
    let prevDc = start.pc - start.hc;
    let bendCount = 0;
    let lastTurnSign = 0;

    while (reversedCells.length < desiredLen) {
      const neighbors: Array<{
        r: number;
        c: number;
        dr: number;
        dc: number;
        isBend: boolean;
        turnSign: number;
        minOrd: number;
        weight: number;
      }> = [];

      for (let ndIdx = 0; ndIdx < 4; ndIdx++) {
        const dr = DIR_DR[ndIdx];
        const dc = DIR_DC[ndIdx];
        const nr = curR + dr;
        const nc = curC + dc;
        if (nr < 0 || nr >= gridSize || nc < 0 || nc >= gridSize) continue;

        const nIdx = nr * gridSize + nc;
        if (mask[nIdx] !== 1 || occ[nIdx] !== -1 || usedStamp[nIdx] === stampId) {
          continue;
        }

        // O(1) check: never step onto own exit ray
        if (
          (nr - start.hr) * dcExit === (nc - start.hc) * drExit &&
          (nr - start.hr) * drExit + (nc - start.hc) * dcExit > 0
        ) {
          continue;
        }

        const cellMinOrd = minRayOrder[nIdx];
        if (cellMinOrd <= M + 1e-4) continue;

        if (!rules.allowUTurns && -dr * drExit + -dc * dcExit < 0) {
          continue;
        }

        const isStraight = dr === prevDr && dc === prevDc;
        const isReverse = dr === -prevDr && dc === -prevDc;
        if (isReverse) continue;

        let turnSign = 0;
        let isUTurn = false;
        if (!isStraight) {
          if (bendCount >= rules.maxBends) continue;
          turnSign = Math.sign(prevDr * dc - prevDc * dr);
          if (turnSign === 0) continue;
          isUTurn = bendCount >= 1 && turnSign === lastTurnSign;
          if (!rules.allowUTurns && isUTurn) continue;
        }

        let adjOccupied = 0;
        let onwardOpen = 0;
        for (let ad = 0; ad < 4; ad++) {
          const ar = nr + DIR_DR[ad];
          const ac = nc + DIR_DC[ad];
          if (ar < 0 || ar >= gridSize || ac < 0 || ac >= gridSize) {
            adjOccupied += 0.65;
          } else {
            const aIdx = ar * gridSize + ac;
            if (mask[aIdx] === 0) {
              adjOccupied += 0.65;
            } else if (occ[aIdx] !== -1 || usedStamp[aIdx] === stampId) {
              adjOccupied += 1;
            } else if (minRayOrder[aIdx] > M + 1e-4) {
              onwardOpen += 1;
            }
          }
        }

        const preferTurnFirst = reversedCells.length <= 3;
        let shapeWeight = 1.0;
        if (archetype === 'spiral_coil') {
          shapeWeight = !isStraight
            ? lastTurnSign === 0 || turnSign === lastTurnSign
              ? 6.4
              : 0.7
            : preferTurnFirst
              ? 0.55
              : 0.9;
        } else if (archetype === 'zigzag_snake') {
          shapeWeight = !isStraight
            ? lastTurnSign === 0 || turnSign !== lastTurnSign
              ? 6.8
              : 1.15
            : 0.52;
        } else if (archetype === 'u_hook') {
          shapeWeight = !isStraight
            ? bendCount < 2 && (lastTurnSign === 0 || turnSign === lastTurnSign)
              ? 5.8
              : 1.8
            : bendCount >= 2
              ? 1.55
              : 0.7;
        } else if (archetype === 's_curve') {
          shapeWeight = !isStraight
            ? bendCount === 0 || !isUTurn
              ? 5.2
              : 1.1
            : 0.75;
        } else if (archetype === 'winding_pipe') {
          shapeWeight = isStraight ? 0.62 : 5.0;
        } else {
          // long_corridor: crisp long straight spine with occasional right-angle hook
          shapeWeight =
            bendCount === 0 && reversedCells.length < 7
              ? isStraight
                ? 4.6
                : 1.3
              : isStraight
                ? 1.5
                : 3.4;
        }

        const continuationBonus =
          reversedCells.length + 1 < desiredLen
            ? onwardOpen > 0
              ? 3.2
              : -1.1
            : 0;
        const hotspotBonus =
          unblockedHotspot[nIdx] * (4.4 + complexityFactor * 3.5);
        const hugBonus = adjOccupied * (1.85 + complexityFactor * 0.85);

        neighbors.push({
          r: nr,
          c: nc,
          dr,
          dc,
          isBend: !isStraight,
          turnSign,
          minOrd: cellMinOrd,
          weight: Math.max(
            0.15,
            shapeWeight + continuationBonus + hotspotBonus + hugBonus
          ),
        });
      }

      if (neighbors.length === 0) break;

      let totalWeight = 0;
      for (let i = 0; i < neighbors.length; i++) {
        totalWeight += neighbors[i].weight;
      }
      let roll = rand() * totalWeight;
      let picked = neighbors[0];
      for (let i = 0; i < neighbors.length; i++) {
        roll -= neighbors[i].weight;
        if (roll <= 0) {
          picked = neighbors[i];
          break;
        }
      }

      if (picked.isBend) {
        bendCount += 1;
        lastTurnSign = picked.turnSign;
      }

      if (picked.minOrd < m) m = picked.minOrd;
      reversedCells.push({ r: picked.r, c: picked.c });
      usedStamp[picked.r * gridSize + picked.c] = stampId;
      prevDr = picked.dr;
      prevDc = picked.dc;
      curR = picked.r;
      curC = picked.c;
    }

    const effectiveMinLen =
      fillRatioNow < 0.86 && rejectStreak < 32 ? minLen : 3;
    if (
      (reversedCells.length < effectiveMinLen ||
        (reversedCells.length === 3 &&
          bendCount === 0 &&
          fillRatioNow < 0.86 &&
          rejectStreak < 24)) &&
      rejectStreak < 65
    ) {
      rejectStreak += 1;
      continue;
    }

    const cells = reversedCells.reverse();
    if (commitArrow(cells, start.dIdx, M, m)) {
      rejectStreak = 0;
    } else {
      rejectStreak += 1;
    }
  }

  // Phase 2: Winding Cavity-Snake Filler (grows 3–10 cell bent snakes in remaining corridors
  // instead of flooding the board with short 2-cell straight stubs!)
  const growWindingFromCell = (
    hr: number,
    hc: number,
    dIdx: number,
    M: number,
    mInit: number,
    maxLen: number
  ): GridPoint[] | null => {
    const drExit = DIR_DR[dIdx];
    const dcExit = DIR_DC[dIdx];
    const pr = hr - drExit;
    const pc = hc - dcExit;
    if (pr < 0 || pr >= gridSize || pc < 0 || pc >= gridSize) return null;
    const preIdx = pr * gridSize + pc;
    if (mask[preIdx] !== 1 || occ[preIdx] !== -1) return null;
    if (minRayOrder[preIdx] <= M + 1e-4) return null;

    const headIdx = hr * gridSize + hc;
    let m = Math.min(mInit, minRayOrder[preIdx]);
    const rev: GridPoint[] = [
      { r: hr, c: hc },
      { r: pr, c: pc },
    ];
    stampId += 1;
    usedStamp[headIdx] = stampId;
    usedStamp[preIdx] = stampId;

    let curR = pr;
    let curC = pc;
    let prevDr = pr - hr;
    let prevDc = pc - hc;
    let bendCount = 0;
    let lastTurnSign = 0;

    while (rev.length < maxLen) {
      let bestR = -1;
      let bestC = -1;
      let bestDr = 0;
      let bestDc = 0;
      let bestBend = false;
      let bestTurn = 0;
      let bestOrd = Infinity;
      let bestScore = -1e9;

      for (let nd = 0; nd < 4; nd++) {
        const dr = DIR_DR[nd];
        const dc = DIR_DC[nd];
        const nr = curR + dr;
        const nc = curC + dc;
        if (nr < 0 || nr >= gridSize || nc < 0 || nc >= gridSize) continue;
        const nIdx = nr * gridSize + nc;
        if (mask[nIdx] !== 1 || occ[nIdx] !== -1 || usedStamp[nIdx] === stampId) {
          continue;
        }
        if (
          (nr - hr) * dcExit === (nc - hc) * drExit &&
          (nr - hr) * drExit + (nc - hc) * dcExit > 0
        ) {
          continue;
        }
        const ord = minRayOrder[nIdx];
        if (ord <= M + 1e-4) continue;
        if (!rules.allowUTurns && -dr * drExit + -dc * dcExit < 0) continue;

        const isStraight = dr === prevDr && dc === prevDc;
        if (dr === -prevDr && dc === -prevDc) continue;

        let turnSign = 0;
        if (!isStraight) {
          if (bendCount >= rules.maxBends) continue;
          turnSign = Math.sign(prevDr * dc - prevDc * dr);
          if (turnSign === 0) continue;
          if (!rules.allowUTurns && bendCount >= 1 && turnSign === lastTurnSign) {
            continue;
          }
        }

        const sc = (isStraight ? 0.8 : 4.2) + rand() * 1.4;
        if (sc > bestScore) {
          bestScore = sc;
          bestR = nr;
          bestC = nc;
          bestDr = dr;
          bestDc = dc;
          bestBend = !isStraight;
          bestTurn = turnSign;
          bestOrd = ord;
        }
      }

      if (bestR === -1) break;
      if (bestBend) {
        bendCount += 1;
        lastTurnSign = bestTurn;
      }
      if (bestOrd < m) m = bestOrd;
      rev.push({ r: bestR, c: bestC });
      usedStamp[bestR * gridSize + bestC] = stampId;
      prevDr = bestDr;
      prevDc = bestDc;
      curR = bestR;
      curC = bestC;
    }

    return rev.reverse();
  };

  if (occupiedCount < targetOccupied && placed.length < MAX_ARROWS && freeCount > 0) {
    // First pass of Phase 2: strictly grow >= 3-cell winding snakes inside leftover pockets
    for (const minFillLen of [3, 2]) {
      for (
        let pass = 0;
        pass < 2 && occupiedCount < targetOccupied && placed.length < MAX_ARROWS;
        pass++
      ) {
        const snapshot = Array.from(freeCells.subarray(0, freeCount));
        for (let i = snapshot.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          const tmp = snapshot[i];
          snapshot[i] = snapshot[j];
          snapshot[j] = tmp;
        }
        let addedInPass = 0;

        for (const hrIdx of snapshot) {
          if (occupiedCount >= targetOccupied || placed.length >= MAX_ARROWS) break;
          if (occ[hrIdx] !== -1) continue;
          const hr = Math.floor(hrIdx / gridSize);
          const hc = hrIdx % gridSize;

          let bestFill: {
            cells: GridPoint[];
            dIdx: number;
            M: number;
            m: number;
            score: number;
          } | null = null;

          for (let dIdx = 0; dIdx < 4; dIdx++) {
            const dr = DIR_DR[dIdx];
            const dc = DIR_DC[dIdx];
            let rr = hr + dr;
            let cc = hc + dc;
            let M = -Infinity;
            while (rr >= 0 && rr < gridSize && cc >= 0 && cc < gridSize) {
              const o = occ[rr * gridSize + cc];
              if (o !== -1 && arrowOrder[o] > M) M = arrowOrder[o];
              rr += dr;
              cc += dc;
            }
            const mHead = minRayOrder[hrIdx];
            if (mHead <= M + 1e-4) continue;

            const grown = growWindingFromCell(hr, hc, dIdx, M, mHead, 10);
            if (!grown || grown.length < minFillLen) continue;

            let mFinal = mHead;
            for (const pt of grown) {
              const ord = minRayOrder[pt.r * gridSize + pt.c];
              if (ord < mFinal) mFinal = ord;
            }
            if (mFinal <= M + 1e-4) continue;

            const score = grown.length * 10 + (M > -Infinity ? 6 : 0) + rand() * 2;
            if (!bestFill || score > bestFill.score) {
              bestFill = { cells: grown, dIdx, M, m: mFinal, score };
            }
          }

          if (
            bestFill &&
            commitArrow(bestFill.cells, bestFill.dIdx, bestFill.M, bestFill.m)
          ) {
            addedInPass += 1;
          }
        }

        if (addedInPass === 0) break;
      }

      // Phase 2.5: Fast O(1) Zero-deadlock Tail Extension — absorb lonely empty pockets
      // directly into neighboring arrows' tails BEFORE resorting to 2-cell fallback stubs!
      if (freeCount > 0 && occupiedCount < targetOccupied) {
        let extended = true;
        let extPass = 0;
        while (extended && extPass < 4 && freeCount > 0) {
          extended = false;
          extPass += 1;
          const snapshot = Array.from(freeCells.subarray(0, freeCount));
          for (const pIdx of snapshot) {
            if (occ[pIdx] !== -1 || mask[pIdx] !== 1) continue;
            const pr = Math.floor(pIdx / gridSize);
            const pc = pIdx % gridSize;
            const pMinRayOrd = minRayOrder[pIdx];

            let bestArrowIdx = -1;
            let bestLen = Infinity;

            for (let d = 0; d < 4; d++) {
              const nr = pr + DIR_DR[d];
              const nc = pc + DIR_DC[d];
              if (nr < 0 || nr >= gridSize || nc < 0 || nc >= gridSize) continue;
              const aIdx = occ[nr * gridSize + nc];
              if (aIdx === -1) continue;
              const arrow = placed[aIdx];
              const tail = arrow.cells[0];
              if (tail.r !== nr || tail.c !== nc) continue;

              // Safety guarantee: every ray crossing `p` escapes strictly AFTER `arrow`
              if (pMinRayOrd <= arrowOrder[aIdx] + 1e-4) continue;

              const hDir = arrowDirIdx[aIdx];
              const hdr = DIR_DR[hDir];
              const hdc = DIR_DC[hDir];
              const head = arrow.cells[arrow.cells.length - 1];
              // Cannot step onto arrow's own exit ray
              if (
                (pr - head.r) * hdc === (pc - head.c) * hdr &&
                (pr - head.r) * hdr + (pc - head.c) * hdc > 0
              ) {
                continue;
              }

              // Fast O(len) turn/UTurn legality check (no Set/string allocations!)
              const newDr = tail.r - pr;
              const newDc = tail.c - pc;
              if (!rules.allowUTurns && newDr * hdr + newDc * hdc < 0) continue;

              let bends = 0;
              let prevDr = newDr;
              let prevDc = newDc;
              let lastTurnSign = 0;
              let legal = true;
              for (let k = 1; k < arrow.cells.length; k++) {
                const dr = arrow.cells[k].r - arrow.cells[k - 1].r;
                const dc = arrow.cells[k].c - arrow.cells[k - 1].c;
                if (dr !== prevDr || dc !== prevDc) {
                  bends += 1;
                  if (bends > rules.maxBends) {
                    legal = false;
                    break;
                  }
                  const ts = Math.sign(prevDr * dc - prevDc * dr);
                  if (ts === 0 || (!rules.allowUTurns && bends === 2 && ts === lastTurnSign)) {
                    legal = false;
                    break;
                  }
                  lastTurnSign = ts;
                }
                prevDr = dr;
                prevDc = dc;
              }
              if (!legal) continue;

              // Prefer extending shorter arrows first to eliminate tiny stubs!
              if (arrow.cells.length < bestLen) {
                bestLen = arrow.cells.length;
                bestArrowIdx = aIdx;
              }
            }

            if (bestArrowIdx !== -1) {
              const targetArrow = placed[bestArrowIdx];
              targetArrow.cells.unshift({ r: pr, c: pc });
              occ[pIdx] = bestArrowIdx;
              removeFreeCell(pIdx);
              occupiedCount += 1;
              extended = true;
            }
          }
        }
      }
    }

    // Ultra-rare 1-cell cap fill only for unreachable holes on curved silhouettes
    if (
      occupiedCount < targetOccupied &&
      oneCellCount < maxOneCell &&
      placed.length < MAX_ARROWS &&
      freeCount > 0
    ) {
      const snapshot = Array.from(freeCells.subarray(0, freeCount));
      for (const hrIdx of snapshot) {
        if (
          occupiedCount >= targetOccupied ||
          oneCellCount >= maxOneCell ||
          placed.length >= MAX_ARROWS
        ) {
          break;
        }
        if (occ[hrIdx] !== -1) continue;
        const hr = Math.floor(hrIdx / gridSize);
        const hc = hrIdx % gridSize;
        for (let dIdx = 0; dIdx < 4; dIdx++) {
          const dr = DIR_DR[dIdx];
          const dc = DIR_DC[dIdx];
          let rr = hr + dr;
          let cc = hc + dc;
          let M = -Infinity;
          while (rr >= 0 && rr < gridSize && cc >= 0 && cc < gridSize) {
            const o = occ[rr * gridSize + cc];
            if (o !== -1 && arrowOrder[o] > M) M = arrowOrder[o];
            rr += dr;
            cc += dc;
          }
          const m = minRayOrder[hrIdx];
          if (m > M + 1e-4) {
            if (commitArrow([{ r: hr, c: hc }], dIdx, M, m)) break;
          }
        }
      }
    }
  }

  const metrics = evaluatePuzzleComplexityFast(placed, gridSize);
  return {
    arrows: placed,
    occupiedCount,
    ...metrics,
  };
}

function scoreAttempt(
  attempt: AttemptMetrics,
  targets: LevelProgressionTargets
): number {
  const {
    complexityFactor,
    targetOccupied,
    targetArrows,
    idealInitFree,
    maxOneCell,
  } = targets;

  const arrowCount = Math.max(1, attempt.arrows.length);
  const avgLen = attempt.occupiedCount / arrowCount;
  const occDeficit = Math.max(0, targetOccupied - attempt.occupiedCount);
  const arrowDeficit = Math.max(0, targetArrows - attempt.arrows.length);

  // Strongly penalize tiny 1-cell & 2-cell short straight stubs (matching rich labyrinth puzzles)
  const oneCellPenalty = Math.max(0, attempt.oneCellCount - maxOneCell) * 140;
  const shortRatio = attempt.shortKeyCount / arrowCount;
  const shortStubPenalty = Math.max(0, shortRatio - 0.14) * arrowCount * 42;

  const densityScore =
    attempt.occupiedCount * 14 -
    occDeficit * 44 -
    arrowDeficit * 18 -
    oneCellPenalty -
    shortStubPenalty +
    avgLen * 120 +
    attempt.longPipeCount * (28 + complexityFactor * 16) +
    attempt.mediumCurveCount * 10 +
    attempt.multiBendCount * (22 + complexityFactor * 14) +
    attempt.deepBendCount * (34 + complexityFactor * 22) +
    attempt.totalBends * (9 + complexityFactor * 8);

  const excessFree = Math.max(0, attempt.initialFreeCount - idealInitFree);
  const interlockScore =
    targets.level <= 5
      ? attempt.waveCount * 20 + Math.min(attempt.initialFreeCount, idealInitFree) * 18
      : attempt.waveCount * (34 + complexityFactor * 38) -
        excessFree * (22 + complexityFactor * 24);

  return densityScore + interlockScore;
}

/**
 * Generates a deterministic, densely packed, shaped, guaranteed-solvable puzzle seeded strictly by `level`.
 * - Lv 1–5: Easy difficulty, yet full and balanced silhouettes (24–52 arrows).
 * - Lv 6–15: Immediate full-board ramp reaching 100+ arrows cleanly (Lv 13 ≈ 128–161 arrows).
 * - Lv 16+: Always > 100 arrows, varying deterministically within ~118–282 arrows (hard cap <= 290).
 */
export function generateLevel(level: number): GeneratedLevel {
  const safeLevel = Math.max(1, Math.floor(level));
  const shape = getShapeForLevel(safeLevel);
  const rawTargetArrows = getTargetArrowCountForLevel(safeLevel);
  const { gridSize, mask, playableCells } = solveGridAndMask(
    safeLevel,
    shape,
    rawTargetArrows
  );

  const targets = getLevelTargets(safeLevel, gridSize, playableCells, rawTargetArrows);
  const difficulty = getLevelDifficulty(safeLevel);
  const rules = getShapeRulesForLevel(safeLevel);

  const baseSeed = (safeLevel * 0x9e3779b1 + 0x85ebca6b) >>> 0;
  let best = buildBoardAttempt(safeLevel, targets, rules, mask, mulberry32(baseSeed));
  let bestScore = scoreAttempt(best, targets);

  const attemptCount =
    targets.gridSize <= 12
      ? 4
      : targets.gridSize <= 20
        ? 3
        : targets.gridSize <= 32
          ? 2
          : 1;

  for (let attempt = 1; attempt < attemptCount; attempt++) {
    const candidate = buildBoardAttempt(
      safeLevel,
      targets,
      rules,
      mask,
      mulberry32((baseSeed + attempt * 7919) >>> 0)
    );
    const candidateScore = scoreAttempt(candidate, targets);
    if (candidateScore > bestScore) {
      best = candidate;
      bestScore = candidateScore;
    }
  }

  return {
    level: safeLevel,
    gridSize: targets.gridSize,
    difficulty,
    shape,
    arrows: best.arrows,
    shapeMask: mask,
  };
}
