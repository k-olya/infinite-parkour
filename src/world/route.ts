/**
 * Procedural parkour route: an endless chain of jump nodes winding through
 * the world in 45°/90° turns, changing biome every ~16-30 platforms.
 *
 * Every node stores everything needed to (a) build its blocks into chunks and
 * (b) drive the auto-runner across it (footprint, exit direction, top height).
 */
import { CONFIG } from '../config';
import { makeRng, clamp } from '../core/math';
import { BIOMES, type Biome } from './biomes';

export type NodeKind = 'pad' | 'pillar' | 'bridge';

export interface RouteNode {
  /** Absolute index in the (cullable) node stream. */
  i: number;
  kind: NodeKind;
  /** World-space top-center of the platform (py = walkable surface). */
  px: number;
  py: number;
  pz: number;
  /** Footprint half-extents. */
  hx: number;
  hz: number;
  /** Unit direction toward the next node. */
  dx: number;
  dz: number;
  /** Pad size in blocks (pad only). */
  s: number;
  /** Bridge length in blocks (bridge only). */
  len: number;
  /** Bridge axis: 0 = x, 1 = z. */
  axis: 0 | 1;
  biome: Biome;
  /** Wide rest pad — the runner pauses here to look around. */
  rest: boolean;
}

/** 8 compass directions in the XZ plane (index 0 = +Z). */
const DIRS8: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1],
];

const DY_TABLE = [-3, -2, -2, -1, -1, 0, 0, 0, 0, 0, 1, 1, 2];
const PAD_SIZES = [2, 2, 3, 4];

export class Route {
  nodes: RouteNode[] = [];
  /** Sparse 2D samples for biome lookup — kept forever, never culled. */
  samples: { x: number; z: number; biome: Biome; i: number }[] = [];

  private rng: () => number;
  private nextIndex = 0;
  private dirIdx = 0;
  private biome: Biome = BIOMES[0];
  private biomeIdx = 0;
  private biomeLeft = 20;
  private nodesSinceTurn = 0;
  private turnEvery = 5;
  private nodesSinceRest = 0;
  private restEvery = 10;

  constructor(seed: number) {
    this.rng = makeRng((seed ^ 0x9e3779b9) >>> 0);
  }

  /** Generate nodes until index `uptoIndex` exists. */
  ensure(uptoIndex: number) {
    while (this.nextIndex <= uptoIndex) this.pushNode();
  }

  nodeAt(i: number): RouteNode | undefined {
    if (this.nodes.length === 0) return undefined;
    const off = i - this.nodes[0].i;
    return off >= 0 && off < this.nodes.length ? this.nodes[off] : undefined;
  }

  /**
   * Biome lookup in 2D. `refIndex` (the runner's route index) penalises
   * samples that are far away *along the route*, so geographically-close but
   * route-distant segments (e.g. an old loop passing overhead) cannot spawn
   * stray biome pockets; only neighbouring route segments blend.
   */
  biomeAt(x: number, z: number, refIndex?: number): Biome {
    let best: { x: number; z: number; biome: Biome; i: number } | undefined;
    let bs = Infinity;
    for (const s of this.samples) {
      const dx = s.x - x;
      const dz = s.z - z;
      const score =
        Math.sqrt(dx * dx + dz * dz) +
        (refIndex === undefined ? 0 : Math.abs(s.i - refIndex) * 10);
      if (score < bs) {
        bs = score;
        best = s;
      }
    }
    return best ? best.biome : BIOMES[0];
  }

  /** Drop nodes far behind the runner (they are already baked into chunks). */
  cull(beforeIndex: number) {
    while (this.nodes.length && this.nodes[0].i < beforeIndex) this.nodes.shift();
  }

  private pushNode() {
    const r = this.rng;
    const i = this.nextIndex++;

    // --- biome bookkeeping ---
    if (this.biomeLeft <= 0) {
      this.biomeIdx = (this.biomeIdx + 1) % BIOMES.length;
      this.biome = BIOMES[this.biomeIdx];
      this.biomeLeft = 16 + Math.floor(r() * 14);
    }
    this.biomeLeft--;

    const prev = this.nodes.length ? this.nodes[this.nodes.length - 1] : null;

    // --- turning ---
    let turn = false;
    this.nodesSinceTurn++;
    if (prev && this.nodesSinceTurn >= this.turnEvery) {
      turn = true;
      this.nodesSinceTurn = 0;
      this.turnEvery = 4 + Math.floor(r() * 5);
      const step = r() < 0.62 ? (r() < 0.5 ? 2 : -2) : r() < 0.5 ? 1 : -1;
      this.dirIdx = (this.dirIdx + step + 8) % 8;
    }
    if (prev && this.biomeLeft === 0 && r() < 0.7) {
      turn = true;
      const step = r() < 0.5 ? 2 : -2;
      this.dirIdx = (this.dirIdx + step + 8) % 8;
    }

    const [dx, dz] = DIRS8[this.dirIdx];

    // --- shape selection ---
    let kind: NodeKind = 'pad';
    let s = 2;
    let len = 0;
    let axis: 0 | 1 = 0;
    let rest = false;

    this.nodesSinceRest++;
    if (!prev) {
      kind = 'pad';
      s = 4;
    } else if (this.nodesSinceRest >= this.restEvery) {
      rest = true;
      this.nodesSinceRest = 0;
      this.restEvery = 8 + Math.floor(r() * 6);
      kind = 'pad';
      s = 4;
    } else if (!turn) {
      const roll = r();
      const cardinal = this.dirIdx % 2 === 0;
      if (roll < 0.2 && cardinal) {
        kind = 'bridge';
        len = 3 + Math.floor(r() * 3);
        axis = dx !== 0 ? 0 : 1;
      } else if (roll < 0.4) {
        kind = 'pillar';
      } else {
        kind = 'pad';
        s = PAD_SIZES[Math.floor(r() * PAD_SIZES.length)];
      }
    } else {
      kind = 'pad';
      s = r() < 0.5 ? 3 : 4;
    }

    // --- footprint extents ---
    let hx = 0.5;
    let hz = 0.5;
    if (kind === 'pad') {
      hx = s / 2;
      hz = s / 2;
    } else if (kind === 'bridge') {
      if (axis === 0) {
        hx = len / 2;
        hz = 0.5;
      } else {
        hx = 0.5;
        hz = len / 2;
      }
    }

    // --- placement ---
    let px = 0;
    let py = 14;
    let pz = 0;
    if (prev) {
      let dy = DY_TABLE[Math.floor(r() * DY_TABLE.length)];
      dy = clamp(dy, CONFIG.routeMinY - prev.py, CONFIG.routeMaxY - prev.py);

      // edge-to-edge gap; tighter when jumping upward
      let gap = 1.8 + r() * 1.6;
      if (dy > 0.8) gap = Math.min(gap, 2.3);

      const prevExt = Math.abs(dx) * prev.hx + Math.abs(dz) * prev.hz;
      const newExt = Math.abs(dx) * hx + Math.abs(dz) * hz;
      const dist = prevExt + gap + newExt;

      px = prev.px + dx * dist;
      pz = prev.pz + dz * dist;
      py = prev.py + dy;
    }

    this.nodes.push({
      i, kind, px, py, pz, hx, hz, dx, dz,
      s, len, axis,
      biome: this.biome,
      rest,
    });

    if (i % 4 === 0) this.samples.push({ x: px, z: pz, biome: this.biome, i });
  }
}
