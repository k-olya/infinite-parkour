/**
 * Atmosphere: owns the day/night cycle, the sun/moon light, hemisphere light,
 * scene fog, and sky-dome colours. Biome changes blend smoothly over ~5s so
 * fog, sky and light morph as the runner crosses biome borders.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { clamp, lerp, smoothstep } from '../core/math';
import { BIOMES, type Biome } from '../world/biomes';
import { SkyDome } from './sky';

const SUNSET_ORANGE = new THREE.Color(0xff7f3f);
const SUNSET_PURPLE = new THREE.Color(0x5a3f66);
const MOON_COLOR = new THREE.Color(0x9db4d6);
// night ambient keeps a visible floor (never pure black) with a hint of biome tint
const NIGHT_HEMI_SKY = new THREE.Color(0x54688f);
const NIGHT_HEMI_GROUND = new THREE.Color(0x333a49);

export class Atmosphere {
  /** Time of day, 0..1 (0 = midnight, 0.5 = noon). */
  time: number = CONFIG.startHour;
  readonly sunDir = new THREE.Vector3();
  dayFactor = 1;
  sunset = 0;

  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly sky: SkyDome;
  readonly fog: THREE.Fog;

  private prevBiome: Biome = BIOMES[0];
  private targetBiome: Biome = BIOMES[0];
  private blend = 1;

  // scratch colours (avoid per-frame allocation)
  private cZenith = new THREE.Color();
  private cHorizon = new THREE.Color();
  private cFog = new THREE.Color();
  private cTmpA = new THREE.Color();
  private cTmpB = new THREE.Color();
  private cTmpC = new THREE.Color();
  private cNightZen = new THREE.Color();
  private cNightHor = new THREE.Color();
  private cBiomeZen = new THREE.Color();
  private cBiomeHor = new THREE.Color();
  private cHemiSky = new THREE.Color();
  private cHemiGround = new THREE.Color();
  private vTmp = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.sky = new SkyDome();
    scene.add(this.sky.mesh);

    this.sunLight = new THREE.DirectionalLight(0xfff2d8, 2.5);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const sc = this.sunLight.shadow.camera;
    sc.left = -36;
    sc.right = 36;
    sc.top = 36;
    sc.bottom = -36;
    sc.near = 10;
    sc.far = 240;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.5;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0xbcd8ff, 0x3e5b2f, 0.7);
    scene.add(this.hemiLight);

    this.fog = new THREE.Fog(0x9fc9e8, CONFIG.fogNear, 100);
    scene.fog = this.fog;
  }

  get isNight(): boolean {
    return this.sunDir.y < 0;
  }

  /** 0 by day, 1 at deep night — used to boost emissive glow after dark. */
  get nightFactor(): number {
    return 1 - this.dayFactor;
  }

  setBiome(biome: Biome) {
    if (biome === this.targetBiome) return;
    this.prevBiome = this.targetBiome;
    this.targetBiome = biome;
    this.blend = 0;
  }

  update(dt: number, playerPos: THREE.Vector3, elapsed: number) {
    this.time = (this.time + dt / CONFIG.dayLength) % 1;
    this.blend = clamp(this.blend + dt / 5, 0, 1);
    const e = smoothstep(0, 1, this.blend);
    const pb = this.prevBiome;
    const tb = this.targetBiome;

    // --- sun path ---
    const a = this.time * Math.PI * 2 - Math.PI / 2;
    this.sunDir.set(Math.cos(a) * 0.4, Math.sin(a), 0.25).normalize();
    const day = smoothstep(-0.08, 0.18, this.sunDir.y);
    this.dayFactor = day;
    this.sunset = clamp(1 - Math.abs(this.sunDir.y) / 0.28, 0, 1);

    // --- sky colours: per-biome night -> per-biome day, tinted by sunset ---
    this.cNightZen.setHex(pb.skyNight.zenith).lerp(this.cTmpB.setHex(tb.skyNight.zenith), e);
    this.cBiomeZen.setHex(pb.sky.zenith).lerp(this.cTmpB.setHex(tb.sky.zenith), e);
    this.cZenith.copy(this.cNightZen).lerp(this.cBiomeZen, day);
    this.cZenith.lerp(this.cTmpB.copy(SUNSET_PURPLE), this.sunset * 0.22);

    this.cNightHor.setHex(pb.skyNight.horizon).lerp(this.cTmpB.setHex(tb.skyNight.horizon), e);
    this.cBiomeHor.setHex(pb.sky.horizon).lerp(this.cTmpB.setHex(tb.sky.horizon), e);
    this.cHorizon.copy(this.cNightHor).lerp(this.cBiomeHor, day);
    this.cHorizon.lerp(this.cTmpB.copy(SUNSET_ORANGE), this.sunset * 0.55);

    // --- fog: horizon colour, biased toward the biome's own fog.
    // The bias fades at night so distant fog matches the dark sky instead
    // of glowing brighter than the scene. ---
    const fogBias = 0.45 * (0.2 + 0.8 * day);
    this.cTmpA.setHex(pb.fog.color).lerp(this.cTmpB.setHex(tb.fog.color), e);
    this.cFog.copy(this.cHorizon).lerp(this.cTmpA, fogBias);
    this.fog.color.copy(this.cFog);
    this.fog.near = lerp(pb.fog.near, tb.fog.near, e);
    this.fog.far = lerp(pb.fog.far, tb.fog.far, e);

    // --- directional light: sun by day, moon by night ---
    const lightScale = lerp(pb.lightScale, tb.lightScale, e);
    const useMoon = this.sunDir.y < -0.02;
    const dir = useMoon ? this.vTmp.copy(this.sunDir).negate() : this.sunDir;

    // snap the shadow frustum to a grid so shadows don't shimmer while moving
    const snap = 0.05;
    const sx = Math.round(playerPos.x / snap) * snap;
    const sy = Math.round(playerPos.y / snap) * snap;
    const sz = Math.round(playerPos.z / snap) * snap;
    this.sunLight.position.set(
      sx + dir.x * 100,
      sy + Math.max(dir.y, 0.12) * 100,
      sz + dir.z * 100,
    );
    this.sunLight.target.position.set(sx, sy, sz);

    if (useMoon) {
      this.sunLight.color.copy(MOON_COLOR);
    } else {
      this.sunLight.color
        .setHex(0xfff2d8)
        .lerp(this.cTmpB.copy(SUNSET_ORANGE), this.sunset * 0.8);
    }
    this.sunLight.intensity = (0.6 + 2.3 * day) * lightScale;

    // --- hemisphere fill: visible ambient floor at night (no pitch black) ---
    this.cHemiSky.setHex(pb.hemi.sky).lerp(this.cTmpB.setHex(tb.hemi.sky), e);
    this.cHemiGround.setHex(pb.hemi.ground).lerp(this.cTmpB.setHex(tb.hemi.ground), e);
    this.cTmpC.copy(NIGHT_HEMI_SKY).lerp(this.cHemiSky, 0.25);
    this.hemiLight.color.copy(this.cTmpC).lerp(this.cHemiSky, day);
    this.cTmpC.copy(NIGHT_HEMI_GROUND).lerp(this.cHemiGround, 0.25);
    this.hemiLight.groundColor.copy(this.cTmpC).lerp(this.cHemiGround, day);
    this.hemiLight.intensity = (0.5 + 0.45 * day) * lightScale;

    // --- sky dome uniforms ---
    const starAmount = lerp(pb.starAmount, tb.starAmount, e);
    const u = this.sky.uniforms;
    u.uSunDir.value.copy(this.sunDir);
    u.uZenith.value.copy(this.cZenith);
    u.uHorizon.value.copy(this.cHorizon);
    u.uNight.value = smoothstep(0.05, -0.12, this.sunDir.y);
    u.uStars.value = u.uNight.value * starAmount;
    u.uSunset.value = this.sunset;
    this.sky.update(playerPos, elapsed);
  }
}
