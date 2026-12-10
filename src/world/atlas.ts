/**
 * Procedural pixel-art texture atlas.
 * Every texture is painted at runtime onto a canvas (16x16 tiles in an 8x8
 * grid) — no external assets needed. Tiles are indexed by name and exposed
 * with pre-computed UV ranges (half-texel inset to avoid atlas bleeding).
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { makeRng } from '../core/math';

export const TILE_NAMES = [
  'grass_top', 'grass_side', 'dirt', 'stone', 'sand', 'sandstone',
  'snow', 'ice', 'log_side', 'log_top', 'leaves', 'cactus_side',
  'cactus_top', 'planks', 'stonebrick', 'netherrack', 'glowstone', 'lava',
  'concrete_white', 'concrete_yellow', 'concrete_blue', 'concrete_red', 'concrete_lime',
] as const;

export type TileName = (typeof TILE_NAMES)[number];

export interface Atlas {
  texture: THREE.CanvasTexture;
  tileIndex: Record<TileName, number>;
  /** [u0, v0, u1, v1] per tile, inset by half a texel. */
  uvTable: Record<TileName, [number, number, number, number]>;
}

type RGB = [number, number, number];

interface TileCtx {
  set: (x: number, y: number, c: RGB) => void;
  rng: () => number;
}

const T = CONFIG.texTile;
const G = CONFIG.texGrid;

function jitter(c: RGB, amount: number, rng: () => number): RGB {
  const d = (rng() - 0.5) * 2 * amount;
  return [c[0] + d, c[1] + d, c[2] + d];
}

/** Painters for each tile. Each fills a 16x16 grid. */
const PAINTERS: Record<TileName, (t: TileCtx) => void> = {
  grass_top(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([98, 158, 62], 15, t.rng);
        if (t.rng() < 0.07) c = [80, 132, 48];
        t.set(x, y, c);
      }
  },
  grass_side(t) {
    const depth: number[] = [];
    for (let x = 0; x < T; x++) depth.push(3 + Math.floor(t.rng() * 3));
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB;
        if (y < depth[x]) c = jitter([98, 158, 62], 14, t.rng);
        else {
          c = jitter([134, 96, 67], 12, t.rng);
          if (t.rng() < 0.06) c = [104, 74, 50];
        }
        t.set(x, y, c);
      }
  },
  dirt(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([134, 96, 67], 13, t.rng);
        const r = t.rng();
        if (r < 0.07) c = [104, 74, 50];
        else if (r < 0.11) c = [150, 110, 78];
        t.set(x, y, c);
      }
  },
  stone(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([128, 128, 128], 10, t.rng);
        const r = t.rng();
        if (r < 0.06) c = [102, 102, 102];
        else if (r < 0.1) c = [148, 148, 148];
        t.set(x, y, c);
      }
  },
  sand(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([223, 211, 166], 9, t.rng);
        if (t.rng() < 0.06) c = [206, 192, 146];
        t.set(x, y, c);
      }
  },
  sandstone(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([219, 206, 159], 5, t.rng);
        if (y < 2) c = jitter([230, 219, 174], 4, t.rng);
        else if (y === 7 || y === 8) c = jitter([196, 182, 134], 4, t.rng);
        else if (y > 13) c = jitter([206, 192, 146], 4, t.rng);
        t.set(x, y, c);
      }
  },
  snow(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([240, 247, 255], 5, t.rng);
        if (t.rng() < 0.05) c = [222, 232, 248];
        t.set(x, y, c);
      }
  },
  ice(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) t.set(x, y, jitter([168, 206, 238], 7, t.rng));
    for (let i = 0; i < 5; i++) {
      let x = Math.floor(t.rng() * T);
      let y = Math.floor(t.rng() * T);
      for (let k = 0; k < 4; k++) {
        t.set((x + T) % T, (y + T) % T, [206, 230, 250]);
        x += 1; y += 1;
      }
    }
  },
  log_side(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([106, 84, 52], 7, t.rng);
        if (x % 4 === 0) c = jitter([90, 70, 42], 5, t.rng);
        else if (x % 4 === 1) c = jitter([118, 94, 58], 5, t.rng);
        t.set(x, y, c);
      }
    for (let i = 0; i < 3; i++) {
      const x = Math.floor(t.rng() * (T - 2));
      const y = Math.floor(t.rng() * (T - 1));
      t.set(x, y, [78, 60, 36]);
      t.set(x + 1, y, [78, 60, 36]);
    }
  },
  log_top(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        const r = Math.hypot(x - 7.5, y - 7.5);
        let c: RGB;
        if (r > 6.6) c = jitter([88, 68, 42], 6, t.rng);
        else c = jitter([158, 126, 78] as RGB, 4, t.rng).map((v, i) => v + Math.sin(r * 2.4) * 9) as RGB;
        t.set(x, y, c);
      }
  },
  leaves(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([56, 120, 40], 18, t.rng);
        const r = t.rng();
        if (r < 0.12) c = [34, 80, 26];
        else if (r < 0.19) c = [78, 144, 52];
        t.set(x, y, c);
      }
  },
  cactus_side(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([96, 144, 54], 6, t.rng);
        if (x === 0 || x === T - 1) c = jitter([70, 110, 40], 4, t.rng);
        else if (x === 4 || x === 11) c = jitter([86, 130, 48], 4, t.rng);
        if (t.rng() < 0.05) c = [58, 92, 34];
        t.set(x, y, c);
      }
  },
  cactus_top(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([110, 158, 64], 6, t.rng);
        if (x >= 6 && x <= 9 && y >= 6 && y <= 9) c = jitter([130, 178, 80], 5, t.rng);
        if (x === 0 || x === T - 1 || y === 0 || y === T - 1) c = jitter([74, 114, 42], 4, t.rng);
        t.set(x, y, c);
      }
  },
  planks(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        const plank = Math.floor(y / 4);
        let c: RGB = jitter([164, 132, 80], 6, t.rng);
        if (plank % 2 === 0) c = [c[0] - 6, c[1] - 6, c[2] - 6];
        if (y % 4 === 3) c = jitter([120, 94, 56], 4, t.rng);
        t.set(x, y, c);
      }
  },
  stonebrick(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([126, 126, 126], 9, t.rng);
        const mortarY = y % 8 === 7;
        const mortarX = (x + (Math.floor(y / 8) % 2) * 4) % 8 === 0;
        if (mortarY || mortarX) c = jitter([88, 88, 88], 5, t.rng);
        t.set(x, y, c);
      }
  },
  netherrack(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([118, 50, 44], 15, t.rng);
        const r = t.rng();
        if (r < 0.08) c = [86, 34, 30];
        else if (r < 0.13) c = [152, 68, 56];
        t.set(x, y, c);
      }
  },
  glowstone(t) {
    const centers: [number, number][] = [];
    for (let i = 0; i < 7; i++) centers.push([t.rng() * T, t.rng() * T]);
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        let c: RGB = jitter([224, 170, 86], 12, t.rng);
        for (const [cx, cy] of centers) {
          const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
          if (d2 < 1.6) { c = [255, 244, 190]; break; }
          if (d2 < 4.2) { c = [255, 228, 142]; break; }
        }
        t.set(x, y, c);
      }
  },
  lava(t) {
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) t.set(x, y, jitter([206, 86, 22], 14, t.rng));
    for (let i = 0; i < 12; i++) {
      let x = t.rng() * T;
      let y = t.rng() * T;
      for (let k = 0; k < 6; k++) {
        t.set(Math.floor(x) % T, Math.floor(y) % T, [255, 178, 48]);
        x += t.rng() * 2 - 0.7;
        y += t.rng() * 2 - 0.7;
      }
    }
    for (let i = 0; i < 8; i++) t.set(Math.floor(t.rng() * T), Math.floor(t.rng() * T), [128, 44, 12]);
  },
  concrete_white(t) { paintConcrete(t, [233, 236, 239]); },
  concrete_yellow(t) { paintConcrete(t, [243, 196, 52]); },
  concrete_blue(t) { paintConcrete(t, [64, 92, 222]); },
  concrete_red(t) { paintConcrete(t, [177, 48, 40]); },
  concrete_lime(t) { paintConcrete(t, [99, 171, 46]); },
};

function paintConcrete(t: TileCtx, base: RGB) {
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      let c = jitter(base, 3, t.rng);
      if (t.rng() < 0.05) c = [c[0] - 9, c[1] - 9, c[2] - 9];
      t.set(x, y, c);
    }
}

export function buildAtlasTexture(seed: number = CONFIG.seed): Atlas {
  const canvas = document.createElement('canvas');
  canvas.width = T * G;
  canvas.height = T * G;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const tileIndex = {} as Record<TileName, number>;
  const uvTable = {} as Record<TileName, [number, number, number, number]>;
  const inset = 0.5 / (T * G); // half texel in UV space

  TILE_NAMES.forEach((name, i) => {
    tileIndex[name] = i;
    const tx = i % G;
    const ty = Math.floor(i / G);
    // Canvas row 0 is the top; with flipY=true that maps to high V.
    const u0 = tx / G + inset;
    const u1 = (tx + 1) / G - inset;
    const v1 = 1 - ty / G - inset;
    const v0 = 1 - (ty + 1) / G + inset;
    uvTable[name] = [u0, v0, u1, v1];

    const ox = tx * T;
    const oy = ty * T;
    const rng = makeRng(seed * 7919 + i * 104729);
    const tileCtx: TileCtx = {
      rng,
      set(x, y, c) {
        ctx.fillStyle = `rgb(${Math.max(0, Math.min(255, c[0])) | 0},${Math.max(0, Math.min(255, c[1])) | 0},${Math.max(0, Math.min(255, c[2])) | 0})`;
        ctx.fillRect(ox + x, oy + y, 1, 1);
      },
    };
    PAINTERS[name](tileCtx);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  return { texture, tileIndex, uvTable };
}
