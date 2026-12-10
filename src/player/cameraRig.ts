/**
 * First-person camera rig: follows the auto-runner's feet position. The
 * desired aim may jump instantly (takeoff, landing), but the camera follows
 * it with a critically-damped spring — acceleration + inertia — so jarring
 * snaps are impossible by construction. Also adds a very subtle head bob, a
 * landing dip, an FOV kick while airborne, and exposes `yawSettled` so the
 * runner waits for the view to finish turning before jumping.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { clamp, smoothDamp } from '../core/math';
import type { AutoPlayer } from './autoPlayer';

export class CameraRig {
  private yaw = 0;
  private pitch = -0.06;
  /** Spring velocities (rad/s) — the camera's inertia. */
  private readonly yawVel = { value: 0 };
  private readonly pitchVel = { value: 0 };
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

  /** True when the yaw has caught up with the desired aim *and* the inertia
   *  has decayed — the strict "fully settled" state. */
  get yawSettled(): boolean {
    return Math.abs(this.yawErr) < 0.03 && Math.abs(this.yawVel.value) < 0.2;
  }

  /** True when the view is close enough to the aim to launch a jump without
   *  a perceptible pause — slightly ahead of a full settle (the spring
   *  completes the remaining turn in the air). */
  get yawClose(): boolean {
    return (
      Math.abs(this.yawErr) < CONFIG.jumpYawTolerance &&
      Math.abs(this.yawVel.value) < CONFIG.maxYawRate * 0.5
    );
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

    // --- smooth aim: the target may jump, but the camera follows it with a
    // critically-damped spring (velocity ramps in/out — no snaps, no overshoot) ---
    const wrap = (a: number) => {
      let r = a % (Math.PI * 2);
      if (r > Math.PI) r -= Math.PI * 2;
      if (r < -Math.PI) r += Math.PI * 2;
      return r;
    };
    // express the target in the yaw's own (unwrapped) frame so the spring
    // always takes the short way around
    const dyaw = wrap(tYaw - this.yaw);
    this.yaw = smoothDamp(
      this.yaw,
      this.yaw + dyaw,
      this.yawVel,
      CONFIG.yawSmoothTime,
      dt,
      CONFIG.maxYawRate,
    );
    this.yawErr = wrap(tYaw - this.yaw);

    this.pitch = smoothDamp(
      this.pitch,
      tPitch,
      this.pitchVel,
      CONFIG.pitchSmoothTime,
      dt,
      CONFIG.maxPitchRate,
    );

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
