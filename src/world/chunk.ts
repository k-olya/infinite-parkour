/**
 * Chunk storage + greedy-ish mesher.
 *
 * Each chunk emits two geometries:
 *  - opaque: MeshLambertMaterial with the texture atlas, per-vertex ambient
 *    occlusion and Minecraft-style directional face shading baked in.
 *  - glow:   emissive blocks (glowstone / lava) rendered with a custom
 *    animated shader (pulsing lava, fog-aware).
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { B, BLOCKS } from './blocks';
import type { Atlas, TileName } from './atlas';

const CS = CONFIG.chunkSize;
const H = CONFIG.worldHeight;

export interface BlockProvider {
  getBlock(x: number, y: number, z: number): number;
}

export class Chunk {
  data = new Uint8Array(CS * CS * H);
  mesh: THREE.Mesh | null = null;
  glowMesh: THREE.Mesh | null = null;
  dirty = false;

  constructor(readonly cx: number, readonly cz: number) {}

  idx(lx: number, ly: number, lz: number): number {
    return (lx * CS + lz) * H + ly;
  }

  get(lx: number, ly: number, lz: number): number {
    if (lx < 0 || lx >= CS || lz < 0 || lz >= CS || ly < 0 || ly >= H) return B.air;
    return this.data[this.idx(lx, ly, lz)];
  }

  set(lx: number, ly: number, lz: number, id: number): void {
    if (lx < 0 || lx >= CS || lz < 0 || lz >= CS || ly < 0 || ly >= H) return;
    this.data[this.idx(lx, ly, lz)] = id;
  }
}

/**
 * Face table. Corners are ordered so triangles (0,1,2),(2,1,3) wind CCW when
 * viewed from outside; uv corners match the corner order.
 */
const FACES = [
  { n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], shade: 0.86 },
  { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], shade: 0.86 },
  { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], shade: 1.0 },
  { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], shade: 0.72 },
  { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], shade: 0.8 },
  { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], shade: 0.8 },
] as const;

const UV_CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
const AO_LEVELS = [0.5, 0.68, 0.84, 1.0];

/** Tiles whose pixel content survives a quarter turn. Directional tiles keep
 *  their orientation: the grass lip on `grass_side`, vertical bark on
 *  `log_side`, cactus ridges, plank courses, sandstone strata and brick
 *  courses all read wrong when rotated. */
const ROTATABLE: ReadonlySet<TileName> = new Set([
  'grass_top', 'dirt', 'stone', 'sand', 'snow', 'ice', 'log_top', 'leaves',
  'cactus_top', 'netherrack', 'glowstone', 'lava', 'concrete_white',
  'concrete_yellow', 'concrete_blue', 'concrete_red', 'concrete_lime',
]);

/** Deterministic 0..3 quarter-turn for one block face, from its world
 *  position and face index. Shuffling identical neighbours is what stops
 *  large flat surfaces from reading as a perfect grid of tiles. */
function faceRotation(x: number, y: number, z: number, f: number): number {
  let h =
    (Math.imul(x, 374761393) +
      Math.imul(y, 668265263) +
      Math.imul(z, 144665) +
      Math.imul(f + 1, 104729)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return h & 3;
}

export interface ChunkGeometries {
  opaque: THREE.BufferGeometry | null;
  glow: THREE.BufferGeometry | null;
}

export function buildChunkGeometries(
  world: BlockProvider,
  chunk: Chunk,
  atlas: Atlas,
): ChunkGeometries {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const ind: number[] = [];

  const gPos: number[] = [];
  const gUv: number[] = [];
  const gKind: number[] = [];
  const gInd: number[] = [];

  const baseX = chunk.cx * CS;
  const baseZ = chunk.cz * CS;
  const solidAt = (x: number, y: number, z: number): number =>
    y < 0 || y >= H ? 0 : world.getBlock(x, y, z);

  for (let lx = 0; lx < CS; lx++) {
    for (let lz = 0; lz < CS; lz++) {
      const wx = baseX + lx;
      const wz = baseZ + lz;
      for (let ly = 0; ly < H; ly++) {
        const id = chunk.data[chunk.idx(lx, ly, lz)];
        if (id === B.air) continue;
        const def = BLOCKS[id];

        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const nx = wx + face.n[0];
          const ny = ly + face.n[1];
          const nz = wz + face.n[2];
          const neighbor = solidAt(nx, ny, nz);
          if (neighbor !== B.air && BLOCKS[neighbor].solid) continue;

          const tileName = f === 2 ? def.top : f === 3 ? def.bottom : def.side;
          const [u0, v0, u1, v1] = atlas.uvTable[tileName];
          const du = u1 - u0;
          const dv = v1 - v0;
          // random quarter-turn so repeated tiles never align into a grid
          const rot = ROTATABLE.has(tileName) ? faceRotation(wx, ly, wz, f) : 0;

          if (def.glow > 0) {
            // ---- emissive geometry (no AO, no normals) ----
            const base = gPos.length / 3;
            for (let k = 0; k < 4; k++) {
              const c = face.c[k];
              gPos.push(wx + c[0], ly + c[1], wz + c[2]);
              const uc = UV_CORNERS[(k + rot) & 3];
              gUv.push(u0 + du * uc[0], v0 + dv * uc[1]);
              gKind.push(def.glow);
            }
            gInd.push(base, base + 1, base + 2, base + 2, base + 3, base);
            continue;
          }

          // ---- opaque geometry with baked AO ----
          const base = pos.length / 3;
          // tangent axes for AO sampling (the two axes that are not the normal)
          const axis = face.n[0] !== 0 ? 0 : face.n[1] !== 0 ? 1 : 2;
          const t1 = (axis + 1) % 3;
          const t2 = (axis + 2) % 3;

          for (let k = 0; k < 4; k++) {
            const c = face.c[k];
            pos.push(wx + c[0], ly + c[1], wz + c[2]);
            nor.push(face.n[0], face.n[1], face.n[2]);
            const uc = UV_CORNERS[(k + rot) & 3];
            uv.push(u0 + du * uc[0], v0 + dv * uc[1]);

            // ambient occlusion from the three blocks touching this corner
            const o1 = c[t1] * 2 - 1;
            const o2 = c[t2] * 2 - 1;
            const p = [wx + face.n[0], ly + face.n[1], wz + face.n[2]];
            const s1 = [p[0], p[1], p[2]];
            s1[t1] += o1;
            const s2 = [p[0], p[1], p[2]];
            s2[t2] += o2;
            const cr = [p[0], p[1], p[2]];
            cr[t1] += o1;
            cr[t2] += o2;

            const b1 = solidAt(s1[0], s1[1], s1[2]) !== B.air ? 1 : 0;
            const b2 = solidAt(s2[0], s2[1], s2[2]) !== B.air ? 1 : 0;
            const bc = solidAt(cr[0], cr[1], cr[2]) !== B.air ? 1 : 0;
            const level = b1 && b2 ? 0 : 3 - (b1 + b2 + bc);
            const brightness = face.shade * AO_LEVELS[level];
            col.push(brightness, brightness, brightness);
          }
          ind.push(base, base + 1, base + 2, base + 2, base + 3, base);
        }
      }
    }
  }

  const makeGeo = (
    positions: number[],
    indices: number[],
    extra: { nor?: number[]; uv?: number[]; col?: number[]; kind?: number[] },
  ): THREE.BufferGeometry | null => {
    if (indices.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (extra.nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(extra.nor, 3));
    if (extra.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(extra.uv, 2));
    if (extra.col) g.setAttribute('color', new THREE.Float32BufferAttribute(extra.col, 3));
    if (extra.kind) g.setAttribute('aKind', new THREE.Float32BufferAttribute(extra.kind, 1));
    g.setIndex(indices);
    g.computeBoundingSphere();
    return g;
  };

  return {
    opaque: makeGeo(pos, ind, { nor, uv, col }),
    glow: makeGeo(gPos, gInd, { uv: gUv, kind: gKind }),
  };
}
