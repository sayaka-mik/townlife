import { worldToChunkCoord } from '../engine/terrain.js';
import { worldToParcel } from '../world/parcelSystem.js';
import { worldToTile } from '../world/tileGrid.js';

export class DebugOverlay {
  constructor(onToggleAnchors) {
    this.container = document.getElementById('debug-overlay');
    this.contentEl = document.getElementById('debug-content');
    this.onToggleAnchors = onToggleAnchors;
    this.visible = false;
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this.fps = 60;
    this.avgFrameMs = 16.7;
    this.uiTimer = 0;
  }

  toggle(forceState = null) {
    this.visible = typeof forceState === 'boolean' ? forceState : !this.visible;
    if (this.container) this.container.classList.toggle('hidden', !this.visible);
    if (this.onToggleAnchors) this.onToggleAnchors(this.visible);
  }

  update(dt, info) {
    const safeDt = Math.max(0.001, dt);
    this.fpsAccum += safeDt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.3) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.avgFrameMs = (this.fpsAccum / this.fpsFrames) * 1000;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (!this.visible || !this.contentEl) return;
    this.uiTimer += safeDt;
    if (this.uiTimer < 0.12) return;
    this.uiTimer = 0;

    const {
      playerPos,
      terrain,
      renderOrigin,
      activeChunkCount,
      renderer,
      dayNight,
      tileGrid,
      parcelSystem,
      seed,
      bgmLabel,
    } = info;

    const [cx, cz] = worldToChunkCoord(playerPos.x, playerPos.z);
    const [px, pz] = worldToParcel(playerPos.x, playerPos.z);
    const [tx, tz] = worldToTile(playerPos.x, playerPos.z);
    const slope = terrain.getSlopeDeg(playerPos.x, playerPos.z);
    const owned = parcelSystem.isParcelOwned(px, pz) ? 'OWNED' : 'LOCKED';
    const calls = renderer?.info?.render?.calls ?? 0;
    const tris = renderer?.info?.render?.triangles ?? 0;
    const phaseInfo = dayNight ? dayNight.getPhaseInfo() : null;

    this.contentEl.textContent = [
      `Perf   : ${this.fps} FPS (${this.avgFrameMs.toFixed(1)} ms) | Calls: ${calls} | Tris: ${tris.toLocaleString()}`,
      `World  : Seed #${seed} | Chunks: ${activeChunkCount} | Cur (${cx},${cz}) | Bake: ${terrain.bakeTimeMs}ms`,
      `Pos    : (${playerPos.x.toFixed(1)}, ${playerPos.y.toFixed(2)}, ${playerPos.z.toFixed(1)}) | Origin (${renderOrigin.x},${renderOrigin.z})`,
      `Grid   : Tile (${tx},${tz}) | Parcel (${px},${pz}) [${owned}] | ModTiles: ${tileGrid.tiles.size}`,
      `Slope  : ${slope.toFixed(1)} deg | Time: Day ${phaseInfo?.day ?? 1} ${phaseInfo?.clockStr ?? '07:55'} (${phaseInfo?.label ?? '낮'})`,
      `Audio  : ${bgmLabel}`,
    ].join('\n');
  }
}
