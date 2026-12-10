/**
 * Engine: renderer, scene, camera, resize handling and the frame loop.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';

export type FrameCallback = (dt: number, elapsed: number) => void;

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  onResize: ((width: number, height: number) => void) | null = null;

  private frameCallback: FrameCallback | null = null;
  private elapsed = 0;
  private lastTime = 0;
  private running = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(
      CONFIG.fovBase,
      window.innerWidth / window.innerHeight,
      0.1,
      600,
    );
    this.camera.rotation.order = 'YXZ';

    window.addEventListener('resize', () => this.handleResize());
  }

  onFrame(cb: FrameCallback) {
    this.frameCallback = cb;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      // clamp dt so a backgrounded tab doesn't teleport the runner
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;
      this.elapsed += dt;
      this.frameCallback?.(dt, this.elapsed);
    };
    requestAnimationFrame(loop);
  }

  private handleResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.onResize?.(w, h);
  }
}
