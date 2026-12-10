/**
 * Drifting cloud layers: two large transparent planes with a procedurally
 * generated soft-noise texture, tinted and faded by the day/night cycle.
 */
import * as THREE from 'three';
import { SimplexNoise } from '../core/math';

function makeCloudTexture(seed: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const noise = new SimplexNoise(seed);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // sample on a torus so the texture tiles seamlessly
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const nx = Math.cos(u) * 2.2;
      const ny = Math.sin(u) * 2.2;
      const nz = Math.cos(v) * 2.2;
      const nw = Math.sin(v) * 2.2;
      let f =
        noise.fbm2(nx + 40, ny + nw * 0.6, 4) * 0.6 +
        noise.fbm2(nz * 0.8 + ny * 0.5 + 90, nw * 0.8 + 17, 3) * 0.4;
      f = f * 0.5 + 0.5;
      const alpha = smoothstep(0.52, 0.75, f);
      const i = (y * size + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(alpha * 235);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 2.5);
  return tex;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

interface CloudLayer {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  drift: number;
}

export class Clouds {
  private layers: CloudLayer[] = [];
  private tintDay = new THREE.Color(0xffffff);
  private tintSunset = new THREE.Color(0xffb37a);
  private tintNight = new THREE.Color(0x5a6478);
  private cTmp = new THREE.Color();

  constructor(scene: THREE.Scene, seed: number) {
    const configs = [
      { y: 52, size: 900, opacity: 0.5, drift: 0.0016 },
      { y: 61, size: 1100, opacity: 0.34, drift: 0.0009 },
    ];
    for (const cfg of configs) {
      const tex = makeCloudTexture(seed + cfg.y);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: cfg.opacity,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(cfg.size, cfg.size), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = cfg.y;
      mesh.renderOrder = 5;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.layers.push({ mesh, mat, drift: cfg.drift });
    }
  }

  update(dt: number, cameraPos: THREE.Vector3, dayFactor: number, sunset: number) {
    for (const layer of this.layers) {
      layer.mesh.position.x = cameraPos.x;
      layer.mesh.position.z = cameraPos.z;
      if (layer.mat.map) {
        layer.mat.map.offset.x += layer.drift * dt * 60;
        layer.mat.map.offset.y += layer.drift * dt * 22;
      }
      // tint + fade with the sun
      this.cTmp.copy(this.tintNight).lerp(this.tintDay, dayFactor);
      this.cTmp.lerp(this.tintSunset, sunset * 0.55);
      layer.mat.color.copy(this.cTmp);
      layer.mat.opacity = (0.14 + 0.4 * dayFactor) * (layer === this.layers[0] ? 1 : 0.7);
    }
  }
}
