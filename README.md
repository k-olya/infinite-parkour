# Infinite Parkour

An infinite, procedurally generated Minecraft-style parkour world with a
**self-playing first-person runner**. Built with **Three.js + TypeScript +
Vite** — no external assets, everything (textures, terrain, level, sky) is
generated at runtime from a seed.

![stack](https://img.shields.io/badge/three.js-0.182-blue) ![vite](https://img.shields.io/badge/vite-7-purple) ![ts](https://img.shields.io/badge/typescript-5.9-blue)

![Infinite Parkour — running through the Pale Frostreach tundra](docs/screenshot.png)

**▶ [Play in your browser](https://k-olya.github.io/infinite-parkour/)** — served
from the [`gh-pages`](https://github.com/k-olya/infinite-parkour/tree/gh-pages)
branch, nothing to install.

## Demo

Crossing the desert → tundra biome border (seed `1337`): the caption flips on
landing while terrain, fog and sky cross-fade over ~5 s.

![demo: desert to tundra border crossing](docs/demo.gif)

## Run it

```bash
npm install
npm run dev        # dev server with HMR
npm run build      # typecheck + production build -> dist/
npm run preview    # serve the production build
```

Open the printed URL and sit back — the runner plays itself forever.

### Query params (handy for iteration)

| param    | meaning                              | example     |
| -------- | ------------------------------------ | ----------- |
| `seed`   | world seed (random per load by default) | `?seed=42` |
| `t`      | start time of day (0..1, .5 = noon)  | `?t=0.85`   |

## What's inside

- **Infinite procedural parkour route** — pads, pillars, bridges, stairs-like
  step chains, 45°/90° turns, varying gap sizes and height changes. Every jump
  is generated to be physically makeable, and the runner solves each hop with
  an exact ballistic trajectory.
- **Auto-playing first-person character** — runs to platform edges, leaps,
  lands (with camera dip), FOV-kicks mid-air, aims with a critically-damped
  spring (no snapping, no sideways jolts), and pauses on rest pads to look
  around. Failsafe respawn if anything goes wrong.
- **Four biomes that blend into each other** — Verdant Reach (forest),
  Sunscar Dunes (desert), Pale Frostreach (tundra), Ember Hollows (nether-ish,
  with lava lakes and glowing glowstone). Fog, sky, lighting and decorations
  cross-fade over ~5 s at every border.
- **Day/night cycle** — moving sun & moon, procedural twinkling stars, sunset
  tinting, shadow-casting directional light that follows the runner.
- **High-quality-ish rendering, all procedural**:
  - pixel-art texture atlas painted on a canvas at startup (16×16 tiles,
    nearest filtering + mipmaps, half-texel UV inset against atlas bleeding)
  - per-vertex ambient occlusion + Minecraft-style directional face shading
    baked into chunk meshes
  - per-face random 90° texture rotation (isotropic tiles only) so repeated
    blocks never read as a perfect grid
  - custom sky-dome shader (gradient, HDR sun disc & glow, moon, stars)
  - animated emissive shader for lava/glowstone (pulsing, fog-aware)
  - post-processing: bloom → saturation/vignette grade → ACES tone mapping
  - drifting procedural cloud layers tinted by time of day
- **Chunk streaming** — 16×16 columns generated/unloaded around the runner
  with a per-frame time budget, so the frame rate stays smooth.

## Project layout

```
src/
  main.ts               # wires everything together, frame loop
  config.ts             # all tunables in one place (start here!)
  core/
    engine.ts           # renderer, scene, camera, resize, RAF loop
    math.ts             # seeded RNG, simplex noise, fbm, helpers
  world/
    atlas.ts            # procedural texture atlas (canvas pixel art)
    blocks.ts           # block registry (id -> face tiles, glow flags)
    biomes.ts           # biome definitions (colors, terrain, decor)
    route.ts            # infinite parkour route generator
    chunk.ts            # chunk storage + mesher (AO, UVs, glow layer)
    world.ts            # chunk streaming, terrain, decorations
  player/
    autoPlayer.ts       # the self-playing runner (state machine + physics)
    cameraRig.ts        # first-person camera (bob, dip, FOV kick, spring aim)
  sky/
    sky.ts              # sky dome shader (sun, moon, stars)
    atmosphere.ts       # day/night cycle, biome blending, lights, fog
  fx/
    clouds.ts           # drifting cloud layers
    postfx.ts           # bloom + grade + output passes
  ui/
    hud.ts              # biome label, clock, stats, loading overlay
```

## Iteration ideas

- Use `?seed=N` for a reproducible world — every load gets a random one
  otherwise, and the HUD shows the active seed.
- Tweak `CONFIG.runSpeed`, `gravity`, `dayLength`, `viewDistance`.
- Reduce/increase camera motion: `CONFIG.headBob` (run bob) and `CONFIG.landDip`.
- Add a biome: append to `BIOMES` in `world/biomes.ts` — terrain, fog, sky,
  lights and platform accents all pick it up automatically; add a `decor`
  branch in `world.ts#decorateColumn` for its decorations.
- Add blocks: paint a tile in `world/atlas.ts`, register it in `blocks.ts`,
  reference it from a biome palette.
- Longer day: `CONFIG.dayLength`. Different start: `CONFIG.startHour`.
