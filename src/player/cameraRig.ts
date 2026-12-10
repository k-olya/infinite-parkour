/**
 * First-person camera rig: follows the auto-runner's feet position and adds
 * the things that make it feel like a person — a very subtle head bob while
 * running, a landing dip, FOV kick while airborne, and smooth look-at
 * steering toward the landing platform mid-jump. Also exposes `yawSettled`
 * so the runner can wait for the view to finish turning before jumping.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { clamp } from '../core/math';
import type { AutoPlayer } from './autoPlayer';

export class CameraRig {
  private yaw = 0;
  private pitch = -0.06;
  private bobPhase = 0;
  /** Last wrapped yaw error (rad) — what `yawSettled` reports on. */
  private yawErr = 0;
  private dip = 0;
  private fov = CONFIG.fovBase;
  private readonly lookPoint = new THREE.Vector3();
  private readonly lookDir = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    camera.rotation.order = 'YXZ';
  }

  onLand() {
    this.dip = 1;
  }

  /** True when the yaw has caught up with the desired aim — jumps wait for
   *  this so the runner never launches while the view is still turning. */
  get yawSettled(): boolean {
    return Math.abs(this.yawErr) < 0.03;
  }

  update(dt: number, player: AutoPlayer) {
    const eyeY = player.pos.y + CONFIG.eyeHeight;

    // --- desired aim ---
    let tYaw: number;
    let tPitch = -0.05;

    if (player.phase === 'jump') {
      player.getLookPoint(this.lookPoint);
      const dx = this.lookPoint.x - player.pos.x;
      const dy = this.lookPoint.y - eyeY;
      const dz = this.lookPoint.z - player.pos.z;
      tYaw = Math.atan2(-dx, -dz);
      tPitch = Math.atan2(dy, Math.hypot(dx, dz));
    } else {
      tYaw = Math.atan2(-player.facing.x, -player.facing.y) + player.lookOffset;
      tPitch = -0.05;
    }
    // restrict the angle itself, so the mid-jump look-down at the landing
    // platform stays a subtle glance instead of a head-dip
    tPitch = clamp(tPitch, -CONFIG.pitchDown, CONFIG.pitchUp);

    // --- smooth aim with rate limits: turns become smooth arcs, never snaps ---
    const wrap = (a: number) => {
      let r = a % (Math.PI * 2);
      if (r > Math.PI) r -= Math.PI * 2;
      if (r < -Math.PI) r += Math.PI * 2;
      return r;
    };
    const dyaw = wrap(tYaw - this.yaw);
    const yawStep = clamp(
      dyaw * (1 - Math.exp(-(player.phase === 'jump' ? 5 : 6) * dt)),
      -CONFIG.maxYawRate * dt,
      CONFIG.maxYawRate * dt,
    );
    this.yaw += yawStep;
    this.yawErr = wrap(tYaw - this.yaw);

    const pitchStep = clamp(
      (tPitch - this.pitch) * (1 - Math.exp(-5 * dt)),
      -CONFIG.maxPitchRate * dt,
      CONFIG.maxPitchRate * dt,
    );
    this.pitch += pitchStep;

    // --- head bob + landing dip (deliberately subtle) ---
    let bobY = 0;
    if (player.phase === 'run') {
      this.bobPhase += dt * CONFIG.runSpeed * 1.9;
      bobY = Math.sin(this.bobPhase) * CONFIG.headBob;
    }
    this.dip = Math.max(0, this.dip - dt * 6);
    const dipY = -Math.sin(Math.min(this.dip, 1) * Math.PI) * CONFIG.landDip;

    // --- apply ---
    this.camera.position.set(player.pos.x, eyeY + bobY + dipY, player.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);

    // --- FOV kick while airborne ---
    const speed = player.vel.length();
    const targetFov =
      CONFIG.fovBase +
      (player.phase === 'jump' ? CONFIG.fovJumpBoost * clamp(speed / 9, 0, 1) : 0);
    this.fov += (targetFov - this.fov) * (1 - Math.exp(-8 * dt));
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
