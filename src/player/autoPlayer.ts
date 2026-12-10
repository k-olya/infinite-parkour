/**
 * The auto-playing runner.
 *
 * State machine: run along the current platform toward its exit edge ->
 * launch a ballistic jump computed to land exactly on the next platform ->
 * land (with a little camera dip) -> repeat. Rest pads trigger a short
 * "look around" pause. A failsafe respawn covers any impossible situation.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { clamp, makeRng } from '../core/math';
import type { Route, RouteNode } from '../world/route';

export type PlayerPhase = 'idle' | 'run' | 'jump' | 'land';

export class AutoPlayer {
  /** Feet position. */
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  nodeIndex = 0;
  phase: PlayerPhase = 'run';
  jumps = 0;
  /** Yaw offset applied by the camera rig while idling on rest pads. */
  lookOffset = 0;
  /** Optional gate consulted before launching a jump (e.g. camera settled). */
  jumpGate: (() => boolean) | null = null;
  /** Normalised horizontal facing direction (for the camera). */
  readonly facing = new THREE.Vector2(0, 1);

  onRespawn: (() => void) | null = null;
  onLand: (() => void) | null = null;

  private route: Route;
  private rng = makeRng(0xbeef);
  private idleTimer = 0;
  private idleT = 0;
  private landTimer = 0;
  private flightT = 0;
  private flightDuration = 0.6;
  private readonly target = new THREE.Vector3();
  private readonly visitedRest = new Set<number>();

  constructor(route: Route) {
    this.route = route;
    route.ensure(8);
    const n = route.nodeAt(0)!;
    this.pos.set(n.px, n.py, n.pz);
  }

  get currentNode(): RouteNode {
    return this.route.nodeAt(this.nodeIndex)!;
  }

  get nextNode(): RouteNode {
    return this.route.nodeAt(this.nodeIndex + 1)!;
  }

  get flightProgress(): number {
    return clamp(this.flightT / this.flightDuration, 0, 1);
  }

  /** Point the camera should look at while airborne. */
  getLookPoint(out: THREE.Vector3): THREE.Vector3 {
    const next = this.nextNode;
    out.copy(this.target);
    if (this.flightProgress > 0.72) {
      // near the end, glance toward the platform after the landing one
      const after = this.route.nodeAt(this.nodeIndex + 2);
      if (after) {
        out.x = lerp(out.x, after.px, 0.5);
        out.z = lerp(out.z, after.pz, 0.5);
        out.y = after.py + 0.5;
      }
    }
    return out;
  }

  update(dt: number) {
    // sub-step so landing detection stays reliable at any frame rate
    let remaining = dt;
    while (remaining > 1e-6) {
      const step = Math.min(remaining, 1 / 90);
      this.step(step);
      remaining -= step;
    }
  }

  private step(dt: number) {
    const node = this.currentNode;

    switch (this.phase) {
      case 'idle': {
        this.idleTimer -= dt;
        this.idleT += dt;
        this.lookOffset = Math.sin(this.idleT * 1.4) * 0.55;
        if (this.idleTimer <= 0) {
          this.phase = 'run';
          this.lookOffset = 0;
        }
        break;
      }

      case 'run': {
        const next = this.nextNode;
        const exit = this.exitPoint(node, next);
        const dx = exit.x - this.pos.x;
        const dz = exit.z - this.pos.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 0.12) {
          // wait at the edge until the camera has finished turning, so the
          // launch is never sideways
          if (!this.jumpGate || this.jumpGate()) this.startJump();
          break;
        }

        const move = Math.min(CONFIG.runSpeed * dt, dist);
        this.pos.x += (dx / dist) * move;
        this.pos.z += (dz / dist) * move;
        this.pos.y = node.py;
        this.facing.set(dx / dist, dz / dist);

        // pause briefly on rest pads to look around
        if (node.rest && !this.visitedRest.has(node.i)) {
          this.visitedRest.add(node.i);
          this.phase = 'idle';
          this.idleTimer = 0.5 + this.rng() * 0.8;
          this.idleT = 0;
        }
        break;
      }

      case 'jump': {
        this.flightT += dt;
        const prevY = this.pos.y;
        this.vel.y -= CONFIG.gravity * dt;
        this.pos.addScaledVector(this.vel, dt);

        const next = this.nextNode;
        // crossing the top plane of the target platform?
        if (this.vel.y < 0 && prevY >= next.py && this.pos.y <= next.py) {
          const ox = Math.abs(this.pos.x - next.px);
          const oz = Math.abs(this.pos.z - next.pz);
          if (ox <= next.hx + 0.35 && oz <= next.hz + 0.35) {
            this.pos.y = next.py;
            this.pos.x = clamp(this.pos.x, next.px - next.hx + 0.15, next.px + next.hx - 0.15);
            this.pos.z = clamp(this.pos.z, next.pz - next.hz + 0.15, next.pz + next.hz - 0.15);
            this.vel.set(0, 0, 0);
            this.nodeIndex++;
            this.jumps++;
            this.phase = 'land';
            this.landTimer = 0.13;
            this.onLand?.();
            break;
          }
        }

        // failsafe: missed the platform or fell too far
        if (this.pos.y < next.py - 9 || this.flightT > this.flightDuration * 3) {
          this.respawn(node);
        }
        break;
      }

      case 'land': {
        this.landTimer -= dt;
        this.pos.y = node.py;
        if (this.landTimer <= 0) this.phase = 'run';
        break;
      }
    }
  }

  /** Point on the current platform's edge, heading toward the next node. */
  private exitPoint(node: RouteNode, next: RouteNode): { x: number; z: number } {
    let dx = next.px - node.px;
    let dz = next.pz - node.pz;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const tx = dx !== 0 ? node.hx / Math.abs(dx) : Infinity;
    const tz = dz !== 0 ? node.hz / Math.abs(dz) : Infinity;
    const t = Math.min(tx, tz, Math.max(node.hx, node.hz));
    return { x: node.px + dx * (t - 0.12), z: node.pz + dz * (t - 0.12) };
  }

  /** Compute a ballistic velocity that lands exactly on the next platform. */
  private startJump() {
    const next = this.nextNode;
    const ox = (this.rng() - 0.5) * next.hx * 0.5;
    const oz = (this.rng() - 0.5) * next.hz * 0.5;
    this.target.set(next.px + ox, next.py, next.pz + oz);

    const dx = this.target.x - this.pos.x;
    const dz = this.target.z - this.pos.z;
    const dy = this.target.y - this.pos.y;
    const dist = Math.hypot(dx, dz);

    // flight time grows with distance and upward steps
    const T = clamp(0.38 + dist * 0.075 + Math.max(0, dy) * 0.09, 0.42, 0.82);

    this.vel.set(dx / T, dy / T + 0.5 * CONFIG.gravity * T, dz / T);
    this.facing.set(dx / (dist || 1), dz / (dist || 1));
    this.flightDuration = T;
    this.flightT = 0;
    this.phase = 'jump';
  }

  private respawn(node: RouteNode) {
    this.pos.set(node.px, node.py, node.pz);
    this.vel.set(0, 0, 0);
    this.phase = 'run';
    this.onRespawn?.();
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
