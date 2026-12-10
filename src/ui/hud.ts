/**
 * Minimal DOM HUD: biome name, clock, stats, loading overlay, respawn fade.
 */
import type { Biome } from '../world/biomes';

function el(id: string): HTMLElement {
  const e = document.getElementById(id);
  if (!e) throw new Error(`missing HUD element #${id}`);
  return e;
}

export class Hud {
  private biomeName = el('biome-name');
  private biomeSub = el('biome-sub');
  private clockIcon = el('clock-icon');
  private clockText = el('clock-text');
  private statFps = el('stat-fps');
  private statJumps = el('stat-jumps');
  private statSpeed = el('stat-speed');
  private hint = el('hud-hint');
  private loading = el('loading');
  private loadingFill = el('loading-fill');
  private loadingText = el('loading-text');
  private fade = el('fade');

  private biomeVisible = true;

  constructor(seed: number) {
    this.biomeSub.textContent = `auto-runner · seed ${seed}`;
    setTimeout(() => this.hint.classList.add('hidden'), 7000);
  }

  setBiome(biome: Biome) {
    if (!this.biomeVisible) return;
    this.biomeVisible = false;
    this.biomeName.style.opacity = '0';
    setTimeout(() => {
      this.biomeName.textContent = biome.name;
      this.biomeName.style.opacity = '1';
      this.biomeVisible = true;
    }, 350);
  }

  setStats(fps: number, jumps: number, speed: number, time01: number, isNight: boolean) {
    this.statFps.textContent = `${Math.round(fps)} fps`;
    this.statJumps.textContent = `${jumps} jumps`;
    this.statSpeed.textContent = `${speed.toFixed(1)} m/s`;

    const hours = Math.floor(time01 * 24);
    const minutes = Math.floor((time01 * 24 - hours) * 60);
    this.clockText.textContent =
      `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
    this.clockIcon.textContent = isNight ? '☾' : '☀';
  }

  setLoading(progress: number) {
    this.loadingFill.style.width = `${Math.round(progress * 100)}%`;
  }

  hideLoading() {
    this.loading.classList.add('hidden');
  }

  setLoadingText(text: string) {
    this.loadingText.textContent = text;
  }

  fadeFlash() {
    this.fade.classList.add('on');
    setTimeout(() => this.fade.classList.remove('on'), 300);
  }
}
