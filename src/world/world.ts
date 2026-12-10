/**
 * World: streams chunks around the runner, bakes terrain + parkour platforms
 * + biome decorations into them, and disposes what falls behind.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { SimplexNoise, hash2i, clamp } from '../core/math';
import { B } from './blocks';
import type { Biome } from './biomes';
import { BIOMES } from './biomes';
import { Route, type RouteNode } from './route';
import { Chunk, buildChunkGeometries } from './chunk';
import type { Atlas } from './atlas';

const CS = CONFIG.chunkSize;
const H = CONFIG.worldHeight;

const GLOW_VERT = /* glsl */ `
attribute float aKind;
varying vec2 vUv;
varying float vKind;
varying vec3 vWorld;
varying float vFogDepth;
void main() {
  vUv = uv;
  vKind = aKind;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const GLOW_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uTime;
uniform float uNight;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
varying vec2 vUv;
varying float vKind;
varying vec3 vWorld;
varying float vFogDepth;
void main() {
  vec3 tex = texture2D(uMap, vUv).rgb;
  // lava churns, glowstone breathes
  float pulse = vKind > 1.5
    ? 0.72 + 0.28 * sin(uTime * 2.2 + vWorld.x * 0.8 + vWorld.z * 1.1)
    : 0.92 + 0.08 * sin(uTime * 1.3 + vWorld.x * 0.7 + vWorld.z * 0.7);
  // emissives burn brighter at night so they read as light sources
  // (kept below clipping — lava must stay saturated orange, never white)
  float nightBoost = 1.0 + uNight * (vKind > 1.5 ? 0.55 : 0.45);
  float boost = (vKind > 1.5 ? 1.35 : 1.3) * nightBoost;
  vec3 col = tex * pulse * boost;
  float fogF = smoothstep(uFogNear, uFogFar, vFogDepth);
  col = mix(col, uFogColor, fogF);
  gl_FragColor = vec4(col, 1.0);
}
`;

export class World {
  readonly group = new THREE.Group();
  readonly route: Route;
  readonly chunks = new Map<string, Chunk>();
  /** Fired when the runner enters a new biome. */
  onBiomeChange: ((biome: Biome) => void) | null = null;

  private noise: SimplexNoise;
  private seed: number;
  private atlas: Atlas;
  private matOpaque: THREE.MeshLambertMaterial;
  private matGlow: THREE.ShaderMaterial;
  private queue: { cx: number; cz: number; d2: number }[] = [];
  private queued = new Set<string>();
  private currentBiome: Biome = BIOMES[0];
  private playerNodeIndex = 0;

  constructor(seed: number, atlas: Atlas) {
    this.seed = seed;
    this.atlas = atlas;
    this.noise = new SimplexNoise(seed);
    this.route = new Route(seed);
    this.group.name = 'world';

    this.matOpaque = new THREE.MeshLambertMaterial({
      map: atlas.texture,
      vertexColors: true,
    });

    this.matGlow = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: atlas.texture },
        uTime: { value: 0 },
        uNight: { value: 0 },
        uFogColor: { value: new THREE.Color(0x9fc9e8) },
        uFogNear: { value: CONFIG.fogNear },
        uFogFar: { value: 100 },
      },
      vertexShader: GLOW_VERT,
      fragmentShader: GLOW_FRAG,
    });
  }

  get biome(): Biome {
    return this.currentBiome;
  }

  chunkCount(): number {
    return this.chunks.size;
  }

  setGlowTime(t: number) {
    this.matGlow.uniforms.uTime.value = t;
  }

  setGlowNight(night: number) {
    this.matGlow.uniforms.uNight.value = night;
  }

  setGlowFog(fog: THREE.Fog) {
    (this.matGlow.uniforms.uFogColor.value as THREE.Color).copy(fog.color);
    this.matGlow.uniforms.uFogNear.value = fog.near;
    this.matGlow.uniforms.uFogFar.value = fog.far;
  }

  getBlock(x: number, y: number, z: number): number {
    const cx = Math.floor(x / CS);
    const cz = Math.floor(z / CS);
    const chunk = this.chunks.get(cx + ',' + cz);
    if (!chunk) return B.air;
    return chunk.get(x - cx * CS, y, z - cz * CS);
  }

  /**
   * Stream chunks around (px, pz). Call once per frame; generation work is
   * spread over a small time budget so the frame rate stays smooth.
   * `genMs` can be raised while the initial load is in progress.
   */
  update(px: number, pz: number, playerNodeIndex: number, genMs = 6) {
    this.playerNodeIndex = playerNodeIndex;
    this.route.ensure(playerNodeIndex + 110);
    this.route.cull(playerNodeIndex - 8);

    const R = CONFIG.viewDistance;
    const pcx = Math.floor(px / CS);
    const pcz = Math.floor(pz / CS);

    // Queue missing chunks inside the render radius.
    for (let dx = -R - 1; dx <= R + 1; dx++) {
      for (let dz = -R - 1; dz <= R + 1; dz++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        const key = cx + ',' + cz;
        if (!this.chunks.has(key) && !this.queued.has(key)) {
          this.queue.push({ cx, cz, d2: dx * dx + dz * dz });
          this.queued.add(key);
        }
      }
    }
    this.queue.sort((a, b) => a.d2 - b.d2);

    // Generate within a time budget.
    const genBudget = performance.now() + genMs;
    while (this.queue.length && performance.now() < genBudget) {
      const item = this.queue.shift()!;
      this.queued.delete(item.cx + ',' + item.cz);
      if (this.chunks.has(item.cx + ',' + item.cz)) continue;
      this.generateChunk(item.cx, item.cz);
    }

    // Rebuild dirty chunks (neighbour changed across a border).
    const rebuildBudget = performance.now() + 3;
    for (const chunk of this.chunks.values()) {
      if (!chunk.dirty) continue;
      if (performance.now() >= rebuildBudget) break;
      this.rebuildChunk(chunk);
    }

    // Unload far chunks.
    for (const [key, chunk] of this.chunks) {
      if (Math.max(Math.abs(chunk.cx - pcx), Math.abs(chunk.cz - pcz)) > R + 2) {
        this.disposeChunk(chunk);
        this.chunks.delete(key);
      }
    }

    // Biome tracking for the atmosphere system.
    const node = this.route.nodeAt(playerNodeIndex);
    if (node && node.biome !== this.currentBiome) {
      this.currentBiome = node.biome;
      this.onBiomeChange?.(node.biome);
    }
  }

  // ------------------------------------------------------------------ chunk

  private generateChunk(cx: number, cz: number) {
    const chunk = new Chunk(cx, cz);
    const baseX = cx * CS;
    const baseZ = cz * CS;

    // Biome reference for this chunk: the route node nearest to the chunk's
    // centre. Chunks are baked from wherever the runner happens to be (which
    // can be far behind in route index — the route may approach a region
    // geometrically long before the runner gets there), so anchoring the
    // biome lookup to the chunk's own route position is what keeps the
    // landscape in the right palette regardless of bake timing.
    const refIndex = this.nearestNodeIndex(baseX + CS / 2, baseZ + CS / 2);

    const heights = new Uint8Array(CS * CS);

    // 1) terrain shell
    for (let lx = 0; lx < CS; lx++) {
      for (let lz = 0; lz < CS; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        const biome = this.route.biomeAt(wx + 0.5, wz + 0.5, refIndex);
        const t = biome.terrain;
        const n =
          this.noise.fbm2(wx * 0.022, wz * 0.022, 4) * t.amp +
          this.noise.noise2D(wx * 0.09 + 37.7, wz * 0.09) * 1.2;
        const h = clamp(Math.round(t.base + n), 1, H - 12);
        heights[lx * CS + lz] = h;

        for (let y = Math.max(0, h - 5); y <= h; y++) {
          let id: number;
          if (y === h) {
            id = t.surface;
            // ice patches in the tundra
            if (biome.decor === 'tundra' && this.noise.noise2D(wx * 0.05, wz * 0.05) > 0.35) {
              id = B.ice;
            }
          } else if (y > h - 4) {
            id = t.sub;
          } else {
            id = t.deep;
          }
          chunk.set(lx, y, lz, id);
        }

        // lava lakes fill the dips in the nether
        if (biome.lavaLevel > 0 && h < biome.lavaLevel) {
          for (let y = h + 1; y <= biome.lavaLevel; y++) chunk.set(lx, y, lz, B.lava);
        }
      }
    }

    // 2) parkour platforms from route nodes overlapping this chunk
    for (const node of this.route.nodes) {
      if (!this.nodeOverlapsChunk(node, baseX, baseZ)) continue;
      this.writePlatform(chunk, node);
    }

    // 3) decorations
    for (let lx = 0; lx < CS; lx++) {
      for (let lz = 0; lz < CS; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        this.decorateColumn(chunk, wx, wz, heights[lx * CS + lz], refIndex);
      }
    }

    this.chunks.set(cx + ',' + cz, chunk);
    this.buildMeshes(chunk);

    // Neighbours may have emitted border faces toward what is now solid space.
    this.markNeighborDirty(cx + 1, cz);
    this.markNeighborDirty(cx - 1, cz);
    this.markNeighborDirty(cx, cz + 1);
    this.markNeighborDirty(cx, cz - 1);
  }

  private markNeighborDirty(cx: number, cz: number) {
    const n = this.chunks.get(cx + ',' + cz);
    if (n && n.mesh) n.dirty = true;
  }

  /** Route index of the node nearest to (x, z) — the biome reference for
   *  baking the chunk that contains it. Falls back to the runner's index if
   *  the node stream is empty. */
  private nearestNodeIndex(x: number, z: number): number {
    let best = this.playerNodeIndex;
    let bd = Infinity;
    for (const n of this.route.nodes) {
      const dx = n.px - x;
      const dz = n.pz - z;
      const d = dx * dx + dz * dz;
      if (d < bd) {
        bd = d;
        best = n.i;
      }
    }
    return best;
  }

  private rebuildChunk(chunk: Chunk) {
    chunk.dirty = false;
    this.buildMeshes(chunk);
  }

  private nodeOverlapsChunk(node: RouteNode, baseX: number, baseZ: number): boolean {
    return (
      node.px + node.hx + 1 > baseX &&
      node.px - node.hx - 1 < baseX + CS &&
      node.pz + node.hz + 1 > baseZ &&
      node.pz - node.hz - 1 < baseZ + CS
    );
  }

  private writePlatform(chunk: Chunk, node: RouteNode) {
    const { main, accent } = node.biome.platform;
    const topY = Math.round(node.py) - 1; // top block layer

    const put = (wx: number, wy: number, wz: number, id: number) => {
      const lx = wx - chunk.cx * CS;
      const lz = wz - chunk.cz * CS;
      if (lx < 0 || lx >= CS || lz < 0 || lz >= CS || wy < 0 || wy >= H) return;
      chunk.set(lx, wy, lz, id);
    };

    if (node.kind === 'pad') {
      const x0 = Math.round(node.px - node.s / 2);
      const z0 = Math.round(node.pz - node.s / 2);
      for (let bx = x0; bx < x0 + node.s; bx++) {
        for (let bz = z0; bz < z0 + node.s; bz++) {
          put(bx, topY, bz, accent);
          put(bx, topY - 1, bz, main);
        }
      }
    } else if (node.kind === 'pillar') {
      const bx = Math.floor(node.px);
      const bz = Math.floor(node.pz);
      put(bx, topY, bz, accent);
      put(bx, topY - 1, bz, main);
      put(bx, topY - 2, bz, main);
    } else {
      // bridge
      const x0 = Math.round(node.px - (node.axis === 0 ? node.len / 2 : 0.5));
      const z0 = Math.round(node.pz - (node.axis === 1 ? node.len / 2 : 0.5));
      const count = node.len;
      for (let k = 0; k < count; k++) {
        const bx = node.axis === 0 ? x0 + k : x0;
        const bz = node.axis === 1 ? z0 + k : z0;
        put(bx, topY, bz, accent);
        put(bx, topY - 1, bz, main);
      }
    }
  }

  /** True if a parkour platform occupies (or nearly occupies) this column. */
  private platformAt(wx: number, wz: number): boolean {
    const cx = wx + 0.5;
    const cz = wz + 0.5;
    for (const node of this.route.nodes) {
      if (
        Math.abs(node.px - cx) < node.hx + 1.2 &&
        Math.abs(node.pz - cz) < node.hz + 1.2
      ) {
        return true;
      }
    }
    return false;
  }

  private decorateColumn(chunk: Chunk, wx: number, wz: number, h: number, refIndex: number) {
    if (h < 2) return;
    if (this.platformAt(wx, wz)) return;

    const biome = this.route.biomeAt(wx + 0.5, wz + 0.5, refIndex);
    const r1 = hash2i(wx, wz, this.seed);
    const r2 = hash2i(wx, wz, this.seed + 777);

    const put = (lx: number, ly: number, lz: number, id: number) => {
      if (ly < 0 || ly >= H) return;
      if (chunk.get(lx, ly, lz) === B.air) chunk.set(lx, ly, lz, id);
    };
    const lx = wx - chunk.cx * CS;
    const lz = wz - chunk.cz * CS;

    if (biome.decor === 'forest' && r1 < 0.007) {
      // oak-ish tree
      const trunkH = 4 + Math.floor(r2 * 3);
      for (let y = 1; y <= trunkH; y++) put(lx, h + y, lz, B.log);
      const top = h + trunkH;
      for (let ox = -2; ox <= 2; ox++) {
        for (let oz = -2; oz <= 2; oz++) {
          if (this.platformAt(wx + ox, wz + oz)) continue;
          for (let oy = -1; oy <= 1; oy++) {
            // tapered canopy: wide skirt, narrow cap
            const rad = oy === 1 ? 1 : 2;
            if (Math.abs(ox) > rad || Math.abs(oz) > rad) continue;
            if (Math.abs(ox) === 2 && Math.abs(oz) === 2 && hash2i(wx + ox, wz + oz, oy) < 0.6) continue;
            if (ox === 0 && oz === 0 && oy < 0) continue;
            put(lx + ox, top + oy, lz + oz, B.leaves);
          }
        }
      }
      if (!this.platformAt(wx, wz)) put(lx, top + 2, lz, B.leaves);
    } else if (biome.decor === 'tundra' && r1 < 0.006) {
      // spruce: tapered cone of leaves
      const trunkH = 5 + Math.floor(r2 * 3);
      for (let y = 1; y <= trunkH; y++) put(lx, h + y, lz, B.log);
      const top = h + trunkH;
      for (let oy = -4; oy <= 1; oy++) {
        const rad = oy <= -3 ? 2 : oy <= -1 ? 1 : 0;
        for (let ox = -rad; ox <= rad; ox++) {
          for (let oz = -rad; oz <= rad; oz++) {
            if (
              rad === 2 &&
              Math.abs(ox) === 2 &&
              Math.abs(oz) === 2 &&
              hash2i(wx + ox, wz + oz, oy) < 0.5
            ) continue;
            if (this.platformAt(wx + ox, wz + oz)) continue;
            put(lx + ox, top + oy, lz + oz, B.leaves);
          }
        }
      }
    } else if (biome.decor === 'desert' && r1 < 0.008) {
      const ch = 2 + Math.floor(r2 * 2);
      for (let y = 1; y <= ch; y++) put(lx, h + y, lz, B.cactus);
    } else if (biome.decor === 'nether' && r1 < 0.007) {
      // glowstone bulb on a short stalk
      put(lx, h + 1, lz, B.netherrack);
      put(lx, h + 2, lz, B.glowstone);
      if (r2 < 0.4) put(lx + 1, h + 1, lz, B.glowstone);
    }
  }

  // ------------------------------------------------------------------ meshes

  private buildMeshes(chunk: Chunk) {
    if (chunk.mesh) {
      this.group.remove(chunk.mesh);
      chunk.mesh.geometry.dispose();
      chunk.mesh = null;
    }
    if (chunk.glowMesh) {
      this.group.remove(chunk.glowMesh);
      chunk.glowMesh.geometry.dispose();
      chunk.glowMesh = null;
    }

    const { opaque, glow } = buildChunkGeometries(this, chunk, this.atlas);

    if (opaque) {
      const mesh = new THREE.Mesh(opaque, this.matOpaque);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      chunk.mesh = mesh;
    }
    if (glow) {
      const mesh = new THREE.Mesh(glow, this.matGlow);
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      chunk.glowMesh = mesh;
    }
  }

  private disposeChunk(chunk: Chunk) {
    if (chunk.mesh) {
      this.group.remove(chunk.mesh);
      chunk.mesh.geometry.dispose();
    }
    if (chunk.glowMesh) {
      this.group.remove(chunk.glowMesh);
      chunk.glowMesh.geometry.dispose();
    }
  }
}
