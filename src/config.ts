/**
 * Central configuration. Tweak these values to iterate on the feel of the demo
 * without touching system code.
 */
export const CONFIG = {
  /** World seed — change for a different infinite world. */
  seed: 1337,

  /** Chunk footprint (blocks) and world height. */
  chunkSize: 16,
  worldHeight: 64,

  /** How many chunks (of 16 blocks) are kept around the runner. */
  viewDistance: 6,

  /** Seconds for a full day/night cycle. */
  dayLength: 150,
  /** Start time of day, 0..1 (0.25 = sunrise, 0.5 = noon). */
  startHour: 0.3,

  /** Runner physics. */
  gravity: 26,
  runSpeed: 5.0,
  eyeHeight: 1.62,
  fovBase: 72,
  fovJumpBoost: 9,

  /** First-person camera motion amounts (keep small — motion sickness). */
  headBob: 0.002,
  landDip: 0.01,
  /** Max camera follow speed (rad/s) — hard cap on how fast the view pans. */
  maxYawRate: 1.4,
  maxPitchRate: 1.2,
  /** Camera follow inertia (seconds) — the view accelerates gradually toward
   *  its target, so even instant target jumps can't jerk the camera.
   *  Larger = more inertia. */
  yawSmoothTime: 0.25,
  pitchSmoothTime: 0.2,
  /** Camera pitch window (rad below/above horizontal) — restricts how far
   *  the view dips to look at the landing platform mid-jump. */
  pitchDown: 0.2,
  pitchUp: 0.1,
  /** Jump launch tolerance (rad) — the runner may jump while the view is
   *  still within this much of its aim, so there's no pause at the edge;
   *  the spring finishes the turn in the air. */
  jumpYawTolerance: 0.12,

  /** Platform vertical range the route may use. */
  routeMinY: 13,
  routeMaxY: 36,

  /** Rendering. */
  fogNear: 24,
  bloom: { strength: 0.55, radius: 0.45, threshold: 1.05 },
  vignette: 0.42,

  /** Atlas texture: pixels per tile, tiles per atlas row/column. */
  texTile: 16,
  texGrid: 8,
} as const;
