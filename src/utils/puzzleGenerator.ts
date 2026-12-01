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

export const MAX_GRID_SIZE = 32;
export const POST_100_GRID_INTERVAL = 40;

/**
 * Infinite-level progressive grid scaling:
 * - Lv 1–100: fast progression from 6x6 (~11 arrows) through 18x18 (100+ arrows) to 24x24 (~175 arrows).
 * - Lv 101+: widens at 40-level intervals (26x26 -> 28x28 -> 30x30 -> 32x32 max cap at Lv 221+).
 */
export function getGridSizeForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel <= 2) return 6;
  if (safeLevel <= 5) return 8;
  if (safeLevel <= 9) return 10;
  if (safeLevel <= 15) return 12;
  if (safeLevel <= 22) return 14;
  if (safeLevel <= 30) return 16;
  if (safeLevel <= 40) return 18;
  if (safeLevel <= 55) return 20;
  if (safeLevel <= 75) return 22;
  if (safeLevel <= 100) return 24;

  const post100Step = Math.floor((safeLevel - 101) / POST_100_GRID_INTERVAL) + 1;
  return Math.min(MAX_GRID_SIZE, 24 + post100Step * 2);
}

const SMALL_GRID_SHAPES: Array<{ shape: PuzzleShape; weight: number }> = [
  { shape: 'square', weight: 1.5 },
  { shape: 'rect_horizontal', weight: 1.3 },
  { shape: 'rect_vertical', weight: 1.3 },
  { shape: 'diamond', weight: 1.3 },
  { shape: 'triangle', weight: 1.3 },
  { shape: 'circle', weight: 1.1 },
  { shape: 'hexagon', weight: 1.0 },
  { shape: 'cross', weight: 0.9 },
];

const ALL_SHAPES: Array<{ shape: PuzzleShape; weight: number }> = [
  { shape: 'square', weight: 1.45 },
  { shape: 'rect_horizontal', weight: 1.3 },
  { shape: 'rect_vertical', weight: 1.3 },
  { shape: 'triangle', weight: 1.3 },
  { shape: 'diamond', weight: 1.25 },
  { shape: 'circle', weight: 1.1 },
  { shape: 'hexagon', weight: 1.0 },
  { shape: 'cross', weight: 0.9 },
  { shape: 'leaf', weight: 1.15 },
  { shape: 'apple', weight: 1.05 },
  { shape: 'pear', weight: 1.0 },
  { shape: 'strawberry', weight: 1.0 },
  { shape: 'cherry', weight: 1.0 },
  { shape: 'pineapple', weight: 0.95 },
  { shape: 'heart', weight: 1.15 },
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
 * - Lv 1–9 introduce core geometric & classic silhouettes (square, horizontal/vertical rectangles, diamond, triangle, circle, leaf, heart, apple).
 * - Lv 10+ draws deterministically from geometric, fruit/nature, and procedural random shapes without repeating within 4 consecutive levels,
 *   so shapes like square, diamond, rectangles, triangles, or fruits return naturally at irregular ~8–25 level intervals.
 */
export function getShapeForLevel(level: number): PuzzleShape {
  const safeLevel = Math.max(1, Math.floor(level));
  const cached = shapeCache.get(safeLevel);
  if (cached) return cached;

  const startLevel = safeLevel > 5000 ? safeLevel - 20 : 1;
  let maxComputed = 0;
  if (startLevel === 1) {
    // Seed curated levels fast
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

    const baseGrid = getGridSizeForLevel(l);
    const pool = baseGrid <= 8 ? SMALL_GRID_SHAPES : ALL_SHAPES;
    const recent = new Set<PuzzleShape>();
    for (let prev = 1; prev <= 4; prev++) {
      const prevShape = shapeCache.get(l - prev);
      if (prevShape) recent.add(prevShape);
    }

    const eligible = pool.filter((entry) => !recent.has(entry.shape));
    const candidates = eligible.length > 0 ? eligible : pool;
    const totalWeight = candidates.reduce((sum, item) => sum + item.weight, 0);

    const rng = mulberry32((l * 0x45d9f3b + 0x27d4eb2d) >>> 0);
    // Mix extra step so low bits vary smoothly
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
 * Generates a clean, 4-connected silhouette mask on a `gridSize x gridSize` board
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

  // Exact crisp pixel bands for horizontal & vertical rectangles
  if (shape === 'rect_horizontal' || shape === 'rect_vertical') {
    const band = Math.max(4, Math.min(gridSize - 2, Math.round(gridSize * 0.62)));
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

  // Normalized thickness >= 1.52 / gridSize guarantees any diagonal line/stem is strictly 4-connected
  const stemHalfW = Math.max(0.085, 1.54 / gridSize);
  const rng = mulberry32((level * 0x9e3779b1 + 0x3c6ef372) >>> 0);

  // Precompute seeded parameters for procedural shapes once per board
  const triInverted = rng() < 0.22;
  const blobA2 = (rng() * 2 - 1) * 0.16;
  const blobA3 = (rng() * 2 - 1) * 0.11;
  const blobA4 = (rng() * 2 - 1) * 0.065;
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
          const pad = gridSize <= 8 ? 1.04 : 0.99;
          inside = Math.abs(nx) + Math.abs(ny) <= pad;
          break;
        }

        case 'triangle': {
          const yCoord = triInverted ? -ny : ny;
          if (yCoord >= -0.92 && yCoord <= 0.92) {
            const t = (yCoord + 0.92) / 1.84;
            const halfW = Math.max(1.05 / gridSize, 0.1 + 0.84 * t);
            inside = Math.abs(nx) <= halfW;
          }
          break;
        }

        case 'circle': {
          const rad = gridSize <= 8 ? 0.97 : 0.94;
          inside = nx * nx + ny * ny <= rad * rad;
          break;
        }

        case 'hexagon': {
          const ax = Math.abs(nx);
          const ay = Math.abs(ny);
          inside = Math.max(ax * 1.05, ax * 0.525 + ay * 0.91) <= 0.94;
          break;
        }

        case 'cross': {
          const armW = gridSize <= 10 ? 0.42 : 0.37;
          inside =
            (Math.abs(nx) <= armW && Math.abs(ny) <= 0.94) ||
            (Math.abs(ny) <= armW && Math.abs(nx) <= 0.94);
          break;
        }

        case 'leaf': {
          // Diagonal leaf blade (pointing upper-left) with curved stem (lower-right)
          const u = (nx + ny) * 0.70710678;
          const v = (ny - nx) * 0.70710678;
          if (u >= -0.92 && u <= 0.54) {
            const s = (u + 0.92) / 1.46;
            const bladeHalfW =
              0.72 * Math.sin(Math.pow(s, 0.76) * Math.PI) + 0.1 * (1 - s);
            if (Math.abs(v) <= bladeHalfW) inside = true;
          }
          if (!inside && u >= 0.44 && u <= 0.98) {
            const curveCenter = 0.06 * Math.sin((u - 0.44) * 5.2);
            if (Math.abs(v - curveCenter) <= stemHalfW) inside = true;
          }
          break;
        }

        case 'apple': {
          const ax = Math.abs(nx);
          const ay = ny - 0.1;
          const cleft =
            ay < 0
              ? 0.17 * Math.exp(-(ax * ax) / 0.045)
              : -0.1 * Math.exp(-(ax * ax) / 0.032);
          const scaleX = 0.8 - 0.14 * Math.max(-0.55, ay);
          if (
            (ax * ax) / (scaleX * scaleX) +
              ((ay + cleft) * (ay + cleft)) / (0.68 * 0.68) <=
            1.0
          ) {
            inside = true;
          }
          // Curved top stem
          if (
            !inside &&
            pointToSegmentDist(nx, ny, 0.0, -0.38, 0.1, -0.84) <= stemHalfW
          ) {
            inside = true;
          }
          // Small accent leaf
          if (
            !inside &&
            rotatedEllipseInside(nx, ny, 0.28, -0.68, 0.24, 0.12, -0.45)
          ) {
            inside = true;
          }
          break;
        }

        case 'pear': {
          const dBelly = Math.hypot(nx, ny - 0.28) - 0.62;
          const dNeck = Math.hypot(nx, ny + 0.2) - 0.37;
          const k = 0.34;
          const h = Math.max(k - Math.abs(dBelly - dNeck), 0) / k;
          const smoothD = Math.min(dBelly, dNeck) - h * h * k * 0.25;
          if (smoothD <= 0) inside = true;
          if (
            !inside &&
            pointToSegmentDist(nx, ny, 0.0, -0.46, 0.08, -0.88) <= stemHalfW
          ) {
            inside = true;
          }
          break;
        }

        case 'strawberry': {
          // Crown leaves + short top stem
          if (
            pointToSegmentDist(nx, ny, 0.0, -0.5, 0.0, -0.88) <= stemHalfW ||
            (ny >= -0.66 && ny <= -0.38 && Math.abs(nx) <= 0.54)
          ) {
            inside = true;
          }
          // Berry body
          if (!inside && ny >= -0.52 && ny <= 0.86) {
            const topRound =
              ny < -0.2
                ? Math.sqrt(Math.max(0, 1 - Math.pow((-0.2 - ny) / 0.34, 2)))
                : 1;
            const taper =
              ny >= -0.2
                ? Math.pow(Math.max(0, 1 - (ny + 0.2) / 1.08), 0.6)
                : 1;
            const halfW = Math.max(
              ny <= 0.78 ? 1.05 / gridSize : 0,
              0.74 * topRound * taper
            );
            if (Math.abs(nx) <= halfW) inside = true;
          }
          break;
        }

        case 'cherry': {
          // Twin plump round cherries
          if (
            Math.hypot(nx + 0.42, ny - 0.42) <= 0.39 ||
            Math.hypot(nx - 0.42, ny - 0.42) <= 0.39
          ) {
            inside = true;
          }
          // Twin Y-stems meeting at top peak
          if (
            !inside &&
            (pointToSegmentDist(nx, ny, -0.4, 0.14, 0.02, -0.78) <= stemHalfW ||
              pointToSegmentDist(nx, ny, 0.4, 0.14, 0.02, -0.78) <= stemHalfW)
          ) {
            inside = true;
          }
          // Top side leaf
          if (
            !inside &&
            rotatedEllipseInside(nx, ny, 0.28, -0.66, 0.25, 0.125, 0.35)
          ) {
            inside = true;
          }
          break;
        }

        case 'pineapple': {
          // Oval pineapple fruit body
          if ((nx * nx) / (0.58 * 0.58) + ((ny - 0.26) * (ny - 0.26)) / (0.62 * 0.62) <= 1) {
            inside = true;
          }
          // 3-frond spiky crown
          if (
            !inside &&
            (pointToSegmentDist(nx, ny, 0, -0.26, 0, -0.9) <= stemHalfW * 1.15 ||
              pointToSegmentDist(nx, ny, -0.08, -0.26, -0.46, -0.78) <= stemHalfW * 1.05 ||
              pointToSegmentDist(nx, ny, 0.08, -0.26, 0.46, -0.78) <= stemHalfW * 1.05)
          ) {
            inside = true;
          }
          break;
        }

        case 'heart': {
          const hx = nx * 1.2;
          const hy = (-ny + 0.08) * 1.16;
          const t = hx * hx + hy * hy - 1;
          inside = t * t * t - hx * hx * (hy * hy * hy) <= 0;
          break;
        }

        case 'random_blob': {
          const theta = Math.atan2(ny, nx) + blobTilt;
          const r =
            0.73 +
            blobA2 * Math.cos(2 * theta + blobP2) +
            blobA3 * Math.cos(3 * theta + blobP3) +
            blobA4 * Math.cos(4 * theta + blobP4);
          inside = Math.hypot(nx, ny) <= Math.min(0.95, Math.max(0.42, r));
          break;
        }

        case 'random_poly':
        default: {
          if (polyVariant === 0) {
            // Thick hollow ring / frame
            const d = Math.hypot(nx, ny);
            inside = d >= 0.34 && d <= 0.94;
          } else if (polyVariant === 1) {
            // 4-point rounded star
            const val =
              Math.pow(Math.abs(nx), 0.78) + Math.pow(Math.abs(ny), 0.78);
            inside = val <= 0.96 || Math.hypot(nx, ny) <= 0.34;
          } else if (polyVariant === 2) {
            // Hourglass / butterfly
            inside =
              Math.abs(ny) <= 0.9 &&
              Math.abs(nx) <= 0.28 + 0.62 * Math.abs(ny);
          } else if (polyVariant === 3) {
            // Heraldic shield
            if (ny >= -0.88 && ny <= 0.9) {
              const halfW =
                ny <= 0.04
                  ? 0.82
                  : Math.max(
                      ny <= 0.82 ? 1.05 / gridSize : 0,
                      0.82 * Math.pow(Math.max(0, 1 - (ny - 0.04) / 0.88), 0.62)
                    );
              inside = Math.abs(nx) <= halfW;
            }
          } else if (polyVariant === 4) {
            // Stepped ziggurat pyramid
            if (ny >= -0.9 && ny <= 0.9) {
              const halfW = ny < -0.32 ? 0.34 : ny < 0.3 ? 0.62 : 0.9;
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
              rx >= -0.9 &&
              rx <= 0.9 &&
              ry >= -0.9 &&
              ry <= 0.9 &&
              (rx <= -0.02 || ry >= 0.02);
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

  // Prune any isolated 0-neighbor cell just in case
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

  if (playableCells < 12) {
    mask.fill(1);
    return { mask, playableCells: totalCells };
  }

  return { mask, playableCells };
}

function getTierProgress(level: number): { tier: number; tierProgress: number } {
  const safeLevel = Math.max(1, Math.floor(level));
  const bounds: Array<[number, number]> = [
    [1, 2],
    [3, 5],
    [6, 9],
    [10, 15],
    [16, 22],
    [23, 30],
    [31, 40],
    [41, 55],
    [56, 75],
    [76, 100],
  ];
  for (let i = 0; i < bounds.length; i++) {
    const [lo, hi] = bounds[i];
    if (safeLevel <= hi) {
      const span = Math.max(1, hi - lo);
      return {
        tier: i,
        tierProgress: Math.min(1, Math.max(0, (safeLevel - lo) / span)),
      };
    }
  }
  const postIdx = Math.floor((safeLevel - 101) / POST_100_GRID_INTERVAL);
  const posInPost = (safeLevel - 101) % POST_100_GRID_INTERVAL;
  const maxPostIdx = Math.floor((MAX_GRID_SIZE - 26) / 2);
  if (postIdx >= maxPostIdx) {
    // Cap tier at 32x32 while oscillating/climbing complexity within every 40-level infinite cycle
    return {
      tier: bounds.length + maxPostIdx,
      tierProgress: posInPost / (POST_100_GRID_INTERVAL - 1),
    };
  }
  return {
    tier: bounds.length + postIdx,
    tierProgress: posInPost / (POST_100_GRID_INTERVAL - 1),
  };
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
  | 'short_key';

export function getShapeRulesForLevel(level: number): ShapeRules {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel === 1) {
    return { maxBends: 3, allowUTurns: false };
  }
  if (safeLevel <= 4) {
    return { maxBends: 5, allowUTurns: true };
  }
  if (safeLevel <= 12) {
    return { maxBends: 8, allowUTurns: true };
  }
  if (safeLevel <= 30) {
    return { maxBends: 10, allowUTurns: true };
  }
  return { maxBends: 14, allowUTurns: true };
}

interface LevelProgressionTargets {
  gridSize: number;
  playableCells: number;
  tier: number;
  tierProgress: number;
  complexityFactor: number;
  targetOccupied: number;
  targetArrows: number;
  idealInitFree: number;
  maxOneCell: number;
}

function getLevelTargets(
  level: number,
  gridSize: number,
  playableCells: number
): LevelProgressionTargets {
  const safeLevel = Math.max(1, Math.floor(level));
  const { tier, tierProgress } = getTierProgress(safeLevel);
  const complexityFactor = Math.min(1, (safeLevel - 1) / 220);

  // High-density silhouette-filling labyrinth occupancy: ~90% on Lv 1 climbing cleanly to ~95%-96.5%
  const baseFill =
    safeLevel === 1
      ? 0.9
      : safeLevel === 2
        ? 0.92
        : Math.min(0.965, 0.93 + tierProgress * 0.02 + Math.min(0.015, tier * 0.0012));
  const targetOccupied = Math.min(playableCells, Math.round(playableCells * baseFill));

  // Balanced average length (~3.4–3.8) to sustain rich arrow density across both square & shaped silhouettes
  const avgArrowLen =
    safeLevel === 1
      ? 3.35
      : Math.min(3.82, 3.45 + tierProgress * 0.14 + complexityFactor * 0.22);
  const targetArrows = Math.max(
    6,
    Math.round(targetOccupied / avgArrowLen)
  );

  // Tighter opening bottlenecks on higher grids so players genuinely hunt for entry points
  const idealInitFree =
    safeLevel <= 2 ? 3 : Math.max(2, Math.floor(gridSize * 0.34));

  // Keep 1-cell blockers minimal just to seal rare isolated pockets on large/curved masks
  const maxOneCell = gridSize <= 8 ? 0 : Math.min(6, Math.floor(gridSize / 5));

  return {
    gridSize,
    playableCells,
    tier,
    tierProgress,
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

  // Visual clarity check: exit vector from head must never cross own body cells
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
  placedCount: number,
  occupiedCount: number,
  longCount: number,
  mediumCount: number,
  shortCount: number,
  rand: () => number
): { archetype: ArrowArchetype; desiredLen: number } {
  const { gridSize, playableCells, targetOccupied, targetArrows, complexityFactor } = targets;
  const cellsLeft = Math.max(1, playableCells - occupiedCount);
  const targetCellsLeft = Math.max(2, targetOccupied - occupiedCount);
  const arrowsRemaining = Math.max(1, targetArrows - placedCount);
  const avgNeeded = targetCellsLeft / arrowsRemaining;

  const maxLongLen = Math.min(16, Math.max(6, Math.floor(gridSize * 0.72) + 2));
  const maxLongTarget = Math.max(3, Math.floor(targetArrows * 0.48));
  const fillRatioNow = occupiedCount / playableCells;

  const pickComplexLong = (): { archetype: ArrowArchetype; desiredLen: number } => {
    const r = rand();
    const len = Math.min(
      cellsLeft,
      5 + Math.floor(rand() * Math.max(2, maxLongLen - 4))
    );
    if (rules.allowUTurns && r < 0.3) {
      return { archetype: 'spiral_coil', desiredLen: len };
    }
    if (r < 0.62) {
      return { archetype: 'zigzag_snake', desiredLen: len };
    }
    return { archetype: 'winding_pipe', desiredLen: len };
  };

  const pickMediumBend = (): { archetype: ArrowArchetype; desiredLen: number } => {
    const r = rand();
    const len = Math.min(cellsLeft, 3 + Math.floor(rand() * (rules.allowUTurns ? 4 : 2)));
    if (rules.allowUTurns && r < 0.48) {
      return { archetype: 'u_hook', desiredLen: Math.max(3, len) };
    }
    return { archetype: 's_curve', desiredLen: Math.max(3, len) };
  };

  // Early phase: anchor the board with sweeping multi-bend coils, zigzags, and U-hooks
  if (fillRatioNow < 0.5 && cellsLeft >= 5) {
    if (longCount < maxLongTarget && (rand() < 0.62 + complexityFactor * 0.16 || longCount === 0)) {
      return pickComplexLong();
    }
    return pickMediumBend();
  }

  // Budget-aware scheduling so arrow count AND rich bend diversity both thrive
  if (avgNeeded >= 3.85 && cellsLeft >= 5 && longCount < maxLongTarget) {
    return pickComplexLong();
  }

  // Mid phase: dense weave of snakes, zigzags, U-hooks, S-curves, and tactical 2-cell keys
  if (fillRatioNow < 0.85 && cellsLeft >= 2) {
    if (shortCount < Math.floor(placedCount * 0.2) && rand() < 0.48) {
      return { archetype: 'short_key', desiredLen: 2 };
    }
    if (avgNeeded <= 2.25) {
      return { archetype: 'short_key', desiredLen: 2 };
    }
    const r = rand();
    if (
      longCount < maxLongTarget &&
      r < 0.36 + complexityFactor * 0.16 &&
      cellsLeft >= 5 &&
      avgNeeded >= 3.05
    ) {
      return pickComplexLong();
    }
    if ((r < 0.78 || mediumCount < Math.floor(placedCount * 0.32)) && cellsLeft >= 3) {
      return pickMediumBend();
    }
    return { archetype: 'short_key', desiredLen: 2 };
  }

  // Late phase: tightly pack remaining winding cavities with 3-5 cell hooks or 2-cell keys
  if (cellsLeft >= 3 && avgNeeded >= 2.55 && rand() < 0.52) {
    return pickMediumBend();
  }
  return {
    archetype: 'short_key',
    desiredLen: Math.min(cellsLeft, 2),
  };
}

function buildBoardAttempt(
  level: number,
  targets: LevelProgressionTargets,
  rules: ShapeRules,
  mask: Uint8Array,
  rand: () => number
): AttemptMetrics {
  const { gridSize, playableCells, targetOccupied, complexityFactor, maxOneCell } = targets;
  const totalCells = gridSize * gridSize;

  // Flat typed-array grid representation (zero string allocations inside inner search)
  const occ = new Int32Array(totalCells).fill(-1);
  const minRayOrder = new Float64Array(totalCells).fill(Infinity);
  const unblockedHotspot = new Uint16Array(totalCells);
  const arrowOrder: number[] = [];
  const arrowHeadIdx: number[] = [];
  const arrowDirIdx: number[] = [];
  const arrowBlocked = new Uint8Array(totalCells);
  const placed: ArrowTile[] = [];

  let occupiedCount = 0;
  let longCount = 0;
  let mediumCount = 0;
  let shortCount = 0;
  let oneCellCount = 0;

  const inwardTargetLen = Math.max(2, Math.floor(gridSize * 0.42));
  const maxGuards = totalCells * 4;
  let guard = 0;

  const refreshUnblockedHotspots = () => {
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

  /**
   * Re-normalizes all arrow orders cleanly via topological sort whenever rank intervals get tight,
   * guaranteeing numerical headroom across even 180+ deeply nested arrows.
   */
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
    // Safety invariant check: M < m prevents 100% of dependency cycles across arbitrary concave masks
    let M = maxBlockerOrder;
    let m = minBlockedRayOrder;
    if (m - M < 1e-4) {
      rebalanceOrders();
      // Recompute M and m under rebalanced scale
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
      occ[pt.r * gridSize + pt.c] = idx;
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

    if (cells.length >= 4) longCount += 1;
    else if (cells.length === 3) mediumCount += 1;
    else {
      shortCount += 1;
      if (cells.length === 1) oneCellCount += 1;
    }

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
    canExtend: boolean;
    score: number;
  }

  // Phase 1: High-speed ranked labyrinth routing strictly inside shape `mask`
  while (occupiedCount < targetOccupied && guard < maxGuards) {
    guard += 1;
    refreshUnblockedHotspots();

    const fillRatioNow = occupiedCount / playableCells;
    const { archetype, desiredLen } = pickArchetypeAndLength(
      targets,
      rules,
      placed.length,
      occupiedCount,
      longCount,
      mediumCount,
      shortCount,
      rand
    );

    const candidates: HeadCandidate[] = [];
    const allowBlockedPoints = fillRatioNow >= 0.4;

    // Collect empty active shape cells and sample up to sampleLimit on huge grids
    const emptyNow: number[] = [];
    for (let i = 0; i < totalCells; i++) {
      if (mask[i] === 1 && occ[i] === -1) emptyNow.push(i);
    }
    const sampleLimit = gridSize <= 14 ? emptyNow.length : gridSize <= 22 ? 120 : 100;
    const scanCount = Math.min(emptyNow.length, sampleLimit);
    if (emptyNow.length > sampleLimit) {
      for (let i = 0; i < scanCount; i++) {
        const swapIdx = i + Math.floor(rand() * (emptyNow.length - i));
        const tmp = emptyNow[i];
        emptyNow[i] = emptyNow[swapIdx];
        emptyNow[swapIdx] = tmp;
      }
    }

    for (let sIdx = 0; sIdx < scanCount; sIdx++) {
      const headIdx = emptyNow[sIdx];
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

        // Ray MUST traverse full board (including masked-out gaps) to catch cross-lobe blockers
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
        let canExtend = false;
        let hotspotPre = 0;
        if (pr >= 0 && pr < gridSize && pc >= 0 && pc < gridSize) {
          const preIdx = pr * gridSize + pc;
          if (
            mask[preIdx] === 1 &&
            occ[preIdx] === -1 &&
            minRayOrder[preIdx] > maxBlockerOrder + 1e-4
          ) {
            canExtend = true;
            hotspotPre = unblockedHotspot[preIdx];
          }
        }

        if (!canExtend) continue;

        const rayScore =
          rayLen === 0
            ? -24
            : rayLen === 1 && fillRatioNow < 0.72
              ? -10
              : Math.min(gridSize - 1, rayLen) * (fillRatioNow < 0.7 ? 2.4 : 1.1) +
                (rayLen >= inwardTargetLen ? 4 : 0);

        const unblockedBonus =
          (hotspotHead + hotspotPre) *
          (archetype === 'short_key' ? 8.0 : 5.0 + complexityFactor * 3.5);
        // Pointing into an existing earlier arrow adds depth without increasing initialFreeCount
        const alreadyBlockedBonus = blockerCount > 0 ? 11 + complexityFactor * 6 : 0;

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
          canExtend: true,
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
    let m = Math.min(
      minRayOrder[start.hr * gridSize + start.hc],
      minRayOrder[start.pr * gridSize + start.pc]
    );

    const reversedCells: GridPoint[] = [
      { r: start.hr, c: start.hc },
      { r: start.pr, c: start.pc },
    ];
    const localUsed = new Set<number>([
      start.hr * gridSize + start.hc,
      start.pr * gridSize + start.pc,
    ]);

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
        if (mask[nIdx] !== 1 || occ[nIdx] !== -1 || localUsed.has(nIdx)) continue;

        // O(1) check: never step onto own exit ray
        if (
          (nr - start.hr) * dcExit === (nc - start.hc) * drExit &&
          (nr - start.hr) * drExit + (nc - start.hc) * dcExit > 0
        ) {
          continue;
        }

        // Preserve strict M < m cycle-free invariant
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

        // Hug adjacent occupied cells and silhouette boundaries tightly so curved edges read crisply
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
            } else if (occ[aIdx] !== -1 || localUsed.has(aIdx)) {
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
              ? 4.6
              : 0.75
            : preferTurnFirst
              ? 0.7
              : 1.05;
        } else if (archetype === 'zigzag_snake') {
          shapeWeight = !isStraight
            ? lastTurnSign === 0 || turnSign !== lastTurnSign
              ? 4.8
              : 0.85
            : 0.72;
        } else if (archetype === 'u_hook') {
          shapeWeight = !isStraight
            ? bendCount < 2 && (lastTurnSign === 0 || turnSign === lastTurnSign)
              ? 4.4
              : 0.9
            : bendCount >= 2
              ? 2.2
              : 0.85;
        } else if (archetype === 's_curve') {
          shapeWeight = !isStraight
            ? bendCount === 0 || !isUTurn
              ? 3.8
              : 0.7
            : 0.95;
        } else if (archetype === 'winding_pipe') {
          shapeWeight = isStraight ? 0.95 : 3.4;
        } else {
          shapeWeight = isStraight ? 1.15 : 2.1;
        }

        const continuationBonus =
          reversedCells.length + 1 < desiredLen
            ? onwardOpen > 0
              ? 2.4
              : -0.75
            : 0;
        const hotspotBonus = unblockedHotspot[nIdx] * (4.2 + complexityFactor * 3.5);
        const hugBonus = adjOccupied * (1.25 + complexityFactor * 0.65);

        neighbors.push({
          r: nr,
          c: nc,
          dr,
          dc,
          isBend: !isStraight,
          turnSign,
          minOrd: cellMinOrd,
          weight: Math.max(0.15, shapeWeight + continuationBonus + hotspotBonus + hugBonus),
        });
      }

      if (neighbors.length === 0) break;

      const totalWeight = neighbors.reduce((sum, n) => sum + n.weight, 0);
      let roll = rand() * totalWeight;
      let picked = neighbors[0];
      for (const n of neighbors) {
        roll -= n.weight;
        if (roll <= 0) {
          picked = n;
          break;
        }
      }

      if (picked.isBend) {
        bendCount += 1;
        lastTurnSign = picked.turnSign;
      }

      if (picked.minOrd < m) m = picked.minOrd;
      reversedCells.push({ r: picked.r, c: picked.c });
      localUsed.add(picked.r * gridSize + picked.c);
      prevDr = picked.dr;
      prevDc = picked.dc;
      curR = picked.r;
      curC = picked.c;
    }

    const cells = reversedCells.reverse();
    if (!isCleanArrowShape(cells, DIRECTIONS[start.dIdx], gridSize, rules)) {
      continue;
    }

    commitArrow(cells, start.dIdx, M, m);
  }

  // Phase 2: Deterministic Pocket-Filler Pass (packs remaining 2-cell corridors inside shape up to 94-97%)
  if (occupiedCount < targetOccupied) {
    const emptyIndices: number[] = [];
    for (let i = 0; i < totalCells; i++) {
      if (mask[i] === 1 && occ[i] === -1) emptyIndices.push(i);
    }
    // Deterministic shuffle
    for (let i = emptyIndices.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = emptyIndices[i];
      emptyIndices[i] = emptyIndices[j];
      emptyIndices[j] = tmp;
    }

    for (const hrIdx of emptyIndices) {
      if (occupiedCount >= targetOccupied) break;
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
        const pr = hr - dr;
        const pc = hc - dc;
        if (pr < 0 || pr >= gridSize || pc < 0 || pc >= gridSize) continue;
        const prIdx = pr * gridSize + pc;
        if (mask[prIdx] !== 1 || occ[prIdx] !== -1) continue;

        let rr = hr + dr;
        let cc = hc + dc;
        let M = -Infinity;
        while (rr >= 0 && rr < gridSize && cc >= 0 && cc < gridSize) {
          const o = occ[rr * gridSize + cc];
          if (o !== -1 && arrowOrder[o] > M) M = arrowOrder[o];
          rr += dr;
          cc += dc;
        }

        const m = Math.min(minRayOrder[hrIdx], minRayOrder[prIdx]);
        if (m <= M + 1e-4) continue;

        const score = (M > -Infinity ? 10 : 0) + rand() * 2;
        if (!bestFill || score > bestFill.score) {
          bestFill = {
            cells: [
              { r: pr, c: pc },
              { r: hr, c: hc },
            ],
            dIdx,
            M,
            m,
            score,
          };
        }
      }

      if (bestFill) {
        commitArrow(bestFill.cells, bestFill.dIdx, bestFill.M, bestFill.m);
      }
    }

    // Rare 1-cell cap pocket fill only on large boards if still below target
    if (occupiedCount < targetOccupied && oneCellCount < maxOneCell) {
      for (const hrIdx of emptyIndices) {
        if (occupiedCount >= targetOccupied || oneCellCount >= maxOneCell) break;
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
    gridSize,
    complexityFactor,
    targetOccupied,
    targetArrows,
    idealInitFree,
    maxOneCell,
  } = targets;

  const occDeficit = Math.max(0, targetOccupied - attempt.occupiedCount);
  const arrowDeficit = Math.max(0, targetArrows - attempt.arrows.length);
  const arrowDelta = Math.abs(attempt.arrows.length - targetArrows);

  const hasLong = attempt.longPipeCount >= Math.max(2, Math.floor(gridSize * 0.4)) ? 1 : 0;
  const hasMedium = attempt.mediumCurveCount >= Math.max(2, Math.floor(gridSize * 0.4)) ? 1 : 0;
  const hasShort = attempt.shortKeyCount >= Math.max(2, Math.floor(gridSize * 0.4)) ? 1 : 0;
  const diversityBonus = (hasLong + hasMedium + hasShort) * 35;

  const oneCellPenalty = Math.max(0, attempt.oneCellCount - maxOneCell) * 60;

  const densityScore =
    attempt.occupiedCount * 9 -
    occDeficit * 32 -
    arrowDeficit * 26 -
    arrowDelta * 10 -
    oneCellPenalty +
    attempt.longPipeCount * (14 + complexityFactor * 10) +
    attempt.mediumCurveCount * 7 +
    attempt.multiBendCount * (9 + complexityFactor * 8) +
    attempt.deepBendCount * (15 + complexityFactor * 12) +
    attempt.totalBends * (4.5 + complexityFactor * 5.5) +
    diversityBonus;

  const excessFree = Math.max(0, attempt.initialFreeCount - idealInitFree);
  const interlockScore =
    attempt.waveCount * (32 + complexityFactor * 36) -
    excessFree * (28 + complexityFactor * 30);

  return densityScore + interlockScore;
}

/**
 * Generates a deterministic, progressive, shaped, guaranteed-solvable infinite-level puzzle seeded strictly by `level`.
 * - Features classic geometric shapes (square, horizontal/vertical rectangles, diamond, triangle, circle, hexagon, cross),
 *   fruit/nature silhouettes (leaf, apple, pear, strawberry, cherry, pineapple, heart), and procedural random shapes.
 * - Shapes recur naturally at organic ~8–25 level intervals without back-to-back repeats.
 */
export function generateLevel(level: number): GeneratedLevel {
  const safeLevel = Math.max(1, Math.floor(level));
  const shape = getShapeForLevel(safeLevel);
  let gridSize = getGridSizeForLevel(safeLevel);
  let { mask, playableCells } = buildShapeMask(safeLevel, shape, gridSize);

  // Give sparse/curvy silhouettes (+2 grid steps, capped at 32) so stems & curves stay sharp and arrow counts stay rich
  if (
    shape !== 'square' &&
    gridSize >= 8 &&
    playableCells / (gridSize * gridSize) < 0.64 &&
    gridSize < MAX_GRID_SIZE
  ) {
    const bumpedGridSize = Math.min(MAX_GRID_SIZE, gridSize + 2);
    const bumped = buildShapeMask(safeLevel, shape, bumpedGridSize);
    if (bumped.playableCells > playableCells) {
      gridSize = bumpedGridSize;
      mask = bumped.mask;
      playableCells = bumped.playableCells;
    }
  }

  const targets = getLevelTargets(safeLevel, gridSize, playableCells);
  const difficulty = getLevelDifficulty(safeLevel);
  const rules = getShapeRulesForLevel(safeLevel);

  const baseSeed = (safeLevel * 0x9e3779b1 + 0x85ebca6b) >>> 0;
  let best = buildBoardAttempt(safeLevel, targets, rules, mask, mulberry32(baseSeed));
  let bestScore = scoreAttempt(best, targets);

  const attemptCount =
    targets.gridSize <= 10
      ? 12
      : targets.gridSize <= 16
        ? 7
        : targets.gridSize <= 24
          ? 4
          : 3;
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
  };
}
