/**
 * First-person camera rig: follows the auto-runner's feet position and adds
 * the things that make it feel like a person — head bob while running, a
 * landing dip, banking into turns, FOV kick while airborne, and smooth
 * look-at steering toward the landing platform mid-jump.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { clamp } from '../core/math';
import type { AutoPlayer } from './autoPlayer';

export class CameraRig {
  private yaw = 0;
  private pitch = -0.06;
  private roll = 0;
  private bobPhase = 0;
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

    const pitchStep = clamp(
      (tPitch - this.pitch) * (1 - Math.exp(-5 * dt)),
      -CONFIG.maxPitchRate * dt,
      CONFIG.maxPitchRate * dt,
    );
    this.pitch += pitchStep;

    // very subtle bank, derived from the (already limited) turn speed
    const rollTarget = clamp(
      (yawStep / Math.max(dt, 1e-4)) * CONFIG.bankAmount,
      -CONFIG.bankMax,
      CONFIG.bankMax,
    );
    this.roll += (rollTarget - this.roll) * (1 - Math.exp(-3 * dt));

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
    this.camera.rotation.set(this.pitch, this.yaw, this.roll);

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
