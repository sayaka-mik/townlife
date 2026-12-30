import { WORLD_CONFIG } from '../config/constants.js';
import { getParcelBounds, parcelKey } from '../world/parcelSystem.js';
import { tileToWorldCenter } from '../world/tileGrid.js';

/**
 * M-key 2D Territory & World Map Modal (1,000 x 1,000 u, 5x5 Parcels).
 */
export class WorldMapModal {
  constructor(macro, terrain, parcelSystem, tileGrid, collision, callbacks) {
    this.macro = macro;
    this.terrain = terrain;
    this.parcelSystem = parcelSystem;
    this.tileGrid = tileGrid;
    this.collision = collision;
    this.callbacks = callbacks || {};
    this.isOpen = false;

    this.backdrop = document.getElementById('world-map-modal');
    this.closeBtn = document.getElementById('map-close-btn');
    this.canvas = document.getElementById('world-map-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.coordsEl = document.getElementById('map-player-coords');
    this.seedEl = document.getElementById('map-seed-label');
    this.obeliskListEl = document.getElementById('map-obelisk-list');
    this.obeliskCountEl = document.getElementById('map-obelisk-count');
    this.homeWarpBtn = document.getElementById('map-home-warp-btn');
    this.newSeedBtn = document.getElementById('map-new-seed-btn');
    this._renderedObelisks = [];

    this.baseLayer = document.createElement('canvas');
    this.baseLayer.width = this.canvas.width;
    this.baseLayer.height = this.canvas.height;
    this.baseBaked = false;
    this.newSeedArmed = false;
    this._newSeedTimer = null;

    this.closeBtn.addEventListener('click', () => this.close());
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });
    if (this.homeWarpBtn) {
      this.homeWarpBtn.addEventListener('click', () => {
        this.close();
        this.callbacks.onWarpHome?.();
      });
    }
    if (this.canvas) {
      this.canvas.addEventListener('click', (e) => {
        if (!this.isOpen || this._renderedObelisks.length === 0) return;
        const rect = this.canvas.getBoundingClientRect();
        const scaleX = this.canvas.width / Math.max(1, rect.width);
        const scaleY = this.canvas.height / Math.max(1, rect.height);
        const mx = (e.clientX - rect.left) * scaleX;
        const my = (e.clientY - rect.top) * scaleY;
        let hit = null;
        let bestDist = 16;
        for (const ob of this._renderedObelisks) {
          const d = Math.hypot(mx - ob.cx, my - ob.cy);
          if (d <= bestDist) {
            bestDist = d;
            hit = ob;
          }
        }
        if (hit) {
          this.close();
          this.callbacks.onWarpToObelisk?.(hit);
        }
      });
    }
    if (this.newSeedBtn) {
      this.newSeedBtn.addEventListener('click', () => {
        if (!this.newSeedArmed) {
          this._armNewSeedConfirm();
          return;
        }
        this._resetNewSeedConfirm();
        this.close();
        this.callbacks.onNewSeedWorld?.();
      });
    }
  }

  _armNewSeedConfirm() {
    this.newSeedArmed = true;
    if (this.newSeedBtn) {
      this.newSeedBtn.textContent = '정말 초기화? 다시 클릭해 확인';
      this.newSeedBtn.classList.add('confirm-armed');
    }
    if (this._newSeedTimer) clearTimeout(this._newSeedTimer);
    this._newSeedTimer = setTimeout(() => this._resetNewSeedConfirm(), 4000);
  }

  _resetNewSeedConfirm() {
    this.newSeedArmed = false;
    if (this._newSeedTimer) {
      clearTimeout(this._newSeedTimer);
      this._newSeedTimer = null;
    }
    if (this.newSeedBtn) {
      this.newSeedBtn.textContent = '새 제약 랜덤 시드 생성';
      this.newSeedBtn.classList.remove('confirm-armed');
    }
  }

  invalidateBase() {
    this.baseBaked = false;
  }

  worldToCanvas(wx, wz) {
    const b = this.macro.bounds;
    const u = (wx - b.minX) / (b.maxX - b.minX);
    const v = (wz - b.minZ) / (b.maxZ - b.minZ);
    return [u * this.canvas.width, v * this.canvas.height];
  }

  _bakeBaseMap() {
    const w = this.baseLayer.width;
    const h = this.baseLayer.height;
    const ctx = this.baseLayer.getContext('2d');
    const b = this.macro.bounds;
    const grid = 140;
    const cellW = w / grid;
    const cellH = h / grid;

    for (let gy = 0; gy < grid; gy++) {
      for (let gx = 0; gx < grid; gx++) {
        const wx = b.minX + ((gx + 0.5) / grid) * (b.maxX - b.minX);
        const wz = b.minZ + ((gy + 0.5) / grid) * (b.maxZ - b.minZ);
        const s = this.terrain.sampleBakedFast(wx, wz);

        let color;
        if (s.hasWater && s.height <= s.waterLevel + 0.15) color = '#468ba3';
        else if (s.roadWeight > 0.35) color = '#c4b393';
        else if (s.height > 28) color = '#696f76';
        else if (s.height > 14) color = '#849e72';
        else if (s.height > 6) color = '#768c64';
        else color = '#5e7e52';

        ctx.fillStyle = color;
        ctx.fillRect(gx * cellW, gy * cellH, Math.ceil(cellW), Math.ceil(cellH));
      }
    }

    // Bridges
    ctx.fillStyle = '#ddb982';
    ctx.strokeStyle = '#3d2e20';
    ctx.lineWidth = 1.5;
    for (const br of this.macro.bridges || []) {
      const [px, py] = this.worldToCanvas(br.x, br.z);
      ctx.fillRect(px - 8, py - 4, 16, 8);
      ctx.strokeRect(px - 8, py - 4, 16, 8);
    }
  }

  open(state) {
    if (!this.baseBaked) {
      this._bakeBaseMap();
      this.baseBaked = true;
    }
    this.isOpen = true;
    this.backdrop.classList.remove('hidden');
    this.render(state);
    this.callbacks.onOpenChange?.(true);
  }

  close() {
    if (!this.isOpen) return;
    this._resetNewSeedConfirm();
    this.isOpen = false;
    this.backdrop.classList.add('hidden');
    this.callbacks.onOpenChange?.(false);
  }

  toggle(state) {
    if (this.isOpen) this.close();
    else this.open(state);
  }

  render(state) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.baseLayer, 0, 0);

    // Draw 5x5 Parcel Grid (200x200u)
    const pSizePx = (WORLD_CONFIG.PARCEL_SIZE / WORLD_CONFIG.WORLD_SIZE) * this.canvas.width;
    for (let px = -2; px <= 2; px++) {
      for (let pz = -2; pz <= 2; pz++) {
        const owned = this.parcelSystem.owned.has(parcelKey(px, pz));
        const b = getParcelBounds(px, pz);
        const [x0, y0] = this.worldToCanvas(b.minX, b.minZ);
        if (!owned) {
          ctx.fillStyle = 'rgba(12, 18, 26, 0.42)';
          ctx.fillRect(x0, y0, pSizePx, pSizePx);
        }
        ctx.strokeStyle = owned ? '#f4df8c' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = owned ? 2.4 : 1;
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, pSizePx - 1, pSizePx - 1);
      }
    }

    // Draw player-modified tiles (tiny colored pixels!)
    for (const [k, t] of this.tileGrid.tiles.entries()) {
      const [tx, tz] = k.split(',').map(Number);
      const [wx, wz] = tileToWorldCenter(tx, tz);
      const [cx, cy] = this.worldToCanvas(wx, wz);
      ctx.fillStyle =
        t.obj === 'wheat'
          ? '#ffd54f'
          : t.obj === 'pumpkin' || t.obj === 'pumpkin_fruit'
            ? '#ff9234'
            : t.obj === 'apple_tree'
              ? '#40a856'
              : t.obj === 'fish_trap'
                ? '#5cd6ff'
                : t.obj === 'street_lamp'
                  ? '#ffd975'
                  : t.obj === 'fence'
                    ? '#a87c50'
                    : t.obj === 'warp_obelisk'
                      ? '#4be8ff'
                      : t.floor === 'wooden_pier'
                        ? '#c9935b'
                        : t.floor === 'stone_path'
                          ? '#d4d8dc'
                          : '#7d5638';
      ctx.fillRect(cx - 1.5, cy - 1.5, 3, 3);
      if (t.obj === 'apple_tree' && t.stage >= 3) {
        ctx.fillStyle = '#ff4f4f';
        ctx.fillRect(cx - 0.5, cy - 0.5, 1.5, 1.5);
      } else if (t.obj === 'fish_trap' && t.stage >= 1) {
        ctx.fillStyle = '#ffe066';
        ctx.fillRect(cx - 0.5, cy - 0.5, 1.5, 1.5);
      }
    }

    // Placed Warp Obelisk Markers (glowing cyan diamonds, clickable on canvas!)
    const obelisks = this.tileGrid.getWarpObelisks ? this.tileGrid.getWarpObelisks(this.collision) : [];
    this._renderedObelisks = obelisks.map((ob) => {
      const [cx, cy] = this.worldToCanvas(ob.wx, ob.wz);
      return { ...ob, cx, cy };
    });
    for (const ob of this._renderedObelisks) {
      ctx.save();
      ctx.translate(ob.cx, ob.cy);
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(7, 0);
      ctx.lineTo(0, 8);
      ctx.lineTo(-7, 0);
      ctx.closePath();
      ctx.fillStyle = '#4be8ff';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#0c2233';
      ctx.stroke();
      ctx.restore();
      ctx.font = '700 10.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#c4f8ff';
      ctx.fillText(ob.name.replace('워프 ', ''), ob.cx, ob.cy - 11);
    }

    if (this.obeliskCountEl) {
      this.obeliskCountEl.textContent = String(obelisks.length);
    }
    if (this.obeliskListEl) {
      this.obeliskListEl.innerHTML = '';
      if (obelisks.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'map-obelisk-empty';
        empty.textContent = '설치된 비석 없음 · [건축] 탭에서 워프 비석을 배치하세요';
        this.obeliskListEl.appendChild(empty);
      } else {
        for (const ob of obelisks) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'map-obelisk-item';
          btn.innerHTML = `
            <span class="ob-dot"></span>
            <span class="ob-name">${ob.name}</span>
            <span class="ob-coord">(${Math.round(ob.wx)}, ${Math.round(ob.wz)})</span>
          `;
          btn.addEventListener('click', () => {
            this.close();
            this.callbacks.onWarpToObelisk?.(ob);
          });
          this.obeliskListEl.appendChild(btn);
        }
      }
    }

    // Hub marker
    const [hx, hy] = this.worldToCanvas(-18, -28);
    ctx.beginPath();
    ctx.arc(hx, hy, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffcb66';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#182028';
    ctx.stroke();
    ctx.font = '700 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('강변 마을 거점', hx, hy - 10);

    // Player Arrow
    const [ppx, ppy] = this.worldToCanvas(state.playerPos.x, state.playerPos.z);
    ctx.save();
    ctx.translate(ppx, ppy);
    ctx.rotate(-state.playerYaw + Math.PI);
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#14202b';
    ctx.stroke();
    ctx.restore();

    if (this.coordsEl) {
      this.coordsEl.textContent = `위치: (${Math.round(state.playerPos.x)}, ${Math.round(state.playerPos.z)}) · 소유 ${this.parcelSystem.getOwnedCount()}/25`;
    }
    if (this.seedEl) {
      this.seedEl.textContent = `월드 시드 #${this.macro.seed} · 1,000×1,000 u`;
    }
  }
}
