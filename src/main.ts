/**
 * Infinite Parkour — entry point.
 *
 * Wires together: engine, world streaming, auto-playing runner, first-person
 * camera rig, atmosphere (day/night + biome blending), clouds, post-FX and HUD.
 */
import { CONFIG } from './config';
import { Engine } from './core/engine';
import { buildAtlasTexture } from './world/atlas';
import { World } from './world/world';
import { AutoPlayer } from './player/autoPlayer';
import { CameraRig } from './player/cameraRig';
import { Atmosphere } from './sky/atmosphere';
import { Clouds } from './fx/clouds';
import { createPostFX } from './fx/postfx';
import { Hud } from './ui/hud';

function main() {
  const canvas = document.getElementById('scene') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('missing #scene canvas');

  // Dev query params: ?seed=123&t=0.85 (time of day 0..1) — handy for iteration.
  const params = new URLSearchParams(window.location.search);
  const seedParam = params.get('seed');
  const parsedSeed = seedParam !== null ? parseInt(seedParam, 10) : NaN;
  // ?seed= forces a reproducible world (for testing); every other load gets a
  // fresh random one. The HUD shows the active seed so a world can be re-entered.
  const seed = Number.isFinite(parsedSeed)
    ? parsedSeed >>> 0
    : (Math.random() * 0x100000000) >>> 0;
  const timeParam = params.get('t');

  const engine = new Engine(canvas);
  const hud = new Hud(seed);

  // --- world ---
  const atlas = buildAtlasTexture(seed);
  const world = new World(seed, atlas);
  engine.scene.add(world.group);

  // --- atmosphere / sky ---
  const atmosphere = new Atmosphere(engine.scene);
  if (timeParam !== null) {
    const t = parseFloat(timeParam);
    if (Number.isFinite(t)) atmosphere.time = ((t % 1) + 1) % 1;
  }
  const clouds = new Clouds(engine.scene, seed);

  // --- runner + camera ---
  const player = new AutoPlayer(world.route);
  const rig = new CameraRig(engine.camera);

  player.onLand = () => rig.onLand();
  // Jump-launch policy: most jumps fire within a small tolerance of the aim
  // (no perceptible pause at the edge — the spring finishes the turn in the
  // air); occasionally (~10%) the runner waits for the view to fully settle,
  // which reads as a natural composed beat. Walking is never gated — only
  // jumps consult this, and lateral camera offset while running is fine.
  let patientJump = false;
  let policyRolled = false;
  player.jumpGate = () => {
    if (!policyRolled) {
      patientJump = Math.random() < 0.1;
      policyRolled = true;
    }
    const ok = patientJump ? rig.yawSettled : rig.yawClose;
    if (ok) policyRolled = false; // launching — roll fresh for the next jump
    return ok;
  };
  player.onRespawn = () => hud.fadeFlash();
  // Biome changes drive both the HUD caption and the atmosphere blend (sky,
  // fog, light morph over ~5s). Both fire when the runner lands on the first
  // node of the new biome — the terrain there is already baked in the new
  // palette, so caption and landscape agree.
  world.onBiomeChange = (biome) => {
    hud.setBiome(biome);
    atmosphere.setBiome(biome);
  };

  // initial biome label
  const startNode = world.route.nodeAt(0)!;
  hud.setBiome(startNode.biome);
  atmosphere.setBiome(startNode.biome);
  // snap the biome blend so the first frames don't fade in from a default
  (atmosphere as unknown as { blend: number }).blend = 1;

  // --- post processing ---
  const postfx = createPostFX(
    engine.renderer,
    engine.scene,
    engine.camera,
    window.innerWidth,
    window.innerHeight,
  );
  engine.onResize = (w, h) => postfx.setSize(w, h);

  // --- frame loop ---
  let loadingDone = false;
  const loadStart = performance.now();
  let fpsAccum = 0;
  let fpsFrames = 0;
  let fps = 0;
  let hudTimer = 0;

  engine.onFrame((dt, elapsed) => {
    // 1) stream world around the runner (bigger budget while loading)
    world.update(player.pos.x, player.pos.z, player.nodeIndex, loadingDone ? 6 : 16);

    // 2) simulate the auto-runner + camera
    player.update(dt);
    rig.update(dt, player);

    // 3) atmosphere, sky, clouds
    atmosphere.update(dt, player.pos, elapsed);
    clouds.update(dt, engine.camera.position, atmosphere.dayFactor, atmosphere.sunset);

    // 4) sync emissive shader + render
    world.setGlowTime(elapsed);
    world.setGlowNight(atmosphere.nightFactor);
    world.setGlowFog(atmosphere.fog);
    postfx.composer.render();

    // 5) loading overlay (real-time based so slow GPUs still finish)
    if (!loadingDone) {
      const progress = Math.min(world.chunkCount() / 50, 1);
      hud.setLoading(progress);
      if (progress >= 1 || performance.now() - loadStart > 12000) {
        loadingDone = true;
        hud.hideLoading();
      }
    }

    // 6) HUD (throttled to ~4 Hz)
    fpsAccum += dt;
    fpsFrames++;
    hudTimer += dt;
    if (fpsAccum >= 0.5) {
      fps = fpsFrames / fpsAccum;
      fpsAccum = 0;
      fpsFrames = 0;
    }
    if (hudTimer >= 0.25) {
      hudTimer = 0;
      hud.setStats(
        fps,
        player.jumps,
        Math.hypot(player.vel.x, player.vel.z),
        atmosphere.time,
        atmosphere.isNight,
      );
    }
  });

  // Debug / iteration handle — usable from devtools or automated tests.
  // postfx/hud included so headless capture scripts can drive the sim with a
  // fixed timestep and still render + refresh the HUD themselves.
  (window as unknown as { __game?: unknown }).__game = {
    engine,
    world,
    player,
    rig,
    atmosphere,
    clouds,
    postfx,
    hud,
  };

  engine.start();
}

main();
