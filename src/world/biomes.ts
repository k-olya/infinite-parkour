/**
 * Biome definitions. The route cycles through these in order; the atmosphere
 * system smoothly blends fog/sky/light between them as the runner crosses
 * biome boundaries.
 */
import { B } from './blocks';

export interface Biome {
  id: string;
  name: string;
  terrain: {
    base: number;
    amp: number;
    surface: number;
    sub: number;
    deep: number;
  };
  /** Parkour platform materials: structural block + accent top. */
  platform: { main: number; accent: number };
  fog: { color: number; near: number; far: number };
  sky: { zenith: number; horizon: number };
  /** Night-time sky colours (per biome — the nether stays red at night). */
  skyNight: { zenith: number; horizon: number };
  /** 0..1 — stars & moon visibility (the nether gets neither). */
  starAmount: number;
  hemi: { sky: number; ground: number };
  /** Multiplies sun/hemisphere intensity (nether is gloomy). */
  lightScale: number;
  /** Y level lava fills up to in low terrain (0 = no lava). */
  lavaLevel: number;
  decor: 'forest' | 'desert' | 'tundra' | 'nether';
}

export const BIOMES: Biome[] = [
  {
    id: 'forest',
    name: 'Verdant Reach',
    terrain: { base: 5, amp: 4, surface: B.grass, sub: B.dirt, deep: B.stone },
    platform: { main: B.dirt, accent: B.concreteWhite },
    fog: { color: 0x9fc9e8, near: 26, far: 105 },
    sky: { zenith: 0x2f66c4, horizon: 0xbfe3f2 },
    skyNight: { zenith: 0x04070f, horizon: 0x0c1424 },
    starAmount: 1,
    hemi: { sky: 0xbcd8ff, ground: 0x3e5b2f },
    lightScale: 1.0,
    lavaLevel: 0,
    decor: 'forest',
  },
  {
    id: 'desert',
    name: 'Sunscar Dunes',
    terrain: { base: 4, amp: 5, surface: B.sand, sub: B.sandstone, deep: B.stone },
    platform: { main: B.sandstone, accent: B.concreteYellow },
    fog: { color: 0xe8d9a8, near: 30, far: 120 },
    sky: { zenith: 0x4a86d8, horizon: 0xf2ddb0 },
    skyNight: { zenith: 0x050810, horizon: 0x131a2c },
    starAmount: 1,
    hemi: { sky: 0xffe9c4, ground: 0xb09355 },
    lightScale: 1.0,
    lavaLevel: 0,
    decor: 'desert',
  },
  {
    id: 'tundra',
    name: 'Pale Frostreach',
    terrain: { base: 6, amp: 5, surface: B.snow, sub: B.stone, deep: B.stone },
    platform: { main: B.stone, accent: B.concreteBlue },
    fog: { color: 0xcfe2ef, near: 18, far: 82 },
    sky: { zenith: 0x3a6ea8, horizon: 0xdcecf5 },
    skyNight: { zenith: 0x060a14, horizon: 0x122036 },
    starAmount: 1,
    hemi: { sky: 0xdfeeff, ground: 0x6c7a86 },
    lightScale: 0.95,
    lavaLevel: 0,
    decor: 'tundra',
  },
  {
    id: 'nether',
    name: 'Ember Hollows',
    terrain: { base: 6, amp: 5, surface: B.netherrack, sub: B.netherrack, deep: B.stone },
    platform: { main: B.netherrack, accent: B.concreteRed },
    fog: { color: 0x4a1410, near: 14, far: 72 },
    sky: { zenith: 0x120303, horizon: 0x8a2a12 },
    skyNight: { zenith: 0x0a0202, horizon: 0x300b04 },
    starAmount: 0,
    hemi: { sky: 0xff6a3d, ground: 0x3a0f08 },
    lightScale: 0.75,
    lavaLevel: 5,
    decor: 'nether',
  },
];

export const BIOME_BY_ID: Record<string, Biome> = Object.fromEntries(
  BIOMES.map((b) => [b.id, b]),
);
