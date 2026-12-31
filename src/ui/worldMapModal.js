import { WORLD_CONFIG } from '../config/constants.js';
import { getParcelBounds, getParcelMeta, parcelKey, worldToParcel } from '../world/parcelSystem.js';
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
    this.parcelNameEl = document.getElementById('map-parcel-name');
    this.parcelStatusEl = document.getElementById('map-parcel-status');
    this.parcelBiomeEl = document.getElementById('map-parcel-biome');
    this.parcelExtraEl = document.getElementById('map-parcel-extra');
    this.parcelToggleBtn = document.getElementById('map-parcel-toggle-btn');
    this.parcelForestBtn = document.getElementById('map-parcel-forest-btn');
    this.parcelOutpostBtn = document.getElementById('map-parcel-outpost-btn');
    this.obeliskListEl = document.getElementById('map-obelisk-list');
    this.obeliskCountEl = document.getElementById('map-obelisk-count');
    this.homeWarpBtn = document.getElementById('map-home-warp-btn');
    this.saveTransferBtn = document.getElementById('map-save-transfer-btn');
    this.newSeedBtn = document.getElementById('map-new-seed-btn');
    this._renderedObelisks = [];
    this._renderedOutposts = [];
    this.selectedParcel = [0, 0];
    this._lastRenderState = null;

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
    if (this.parcelToggleBtn) {
      this.parcelToggleBtn.addEventListener('click', () => {
        if (!this.isOpen) return;
        const [px, pz] = this.selectedParcel;
        const owned = this.parcelSystem.isParcelOwned(px, pz);
        const meta = getParcelMeta(px, pz);
        if (owned) {
          const cleared = this.parcelSystem.isParcelCleared(px, pz);
          this.callbacks.onToggleParcelClear?.(px, pz, !cleared, meta);
        } else {
          const isAdj = this.parcelSystem
            .getAdjacentPurchasableParcels()
            .some((c) => c.px === px && c.pz === pz);
          if (isAdj) {
            this.callbacks.onUnlockParcel?.({
              px,
              pz,
              key: parcelKey(px, pz),
              ...meta,
              basePrice: meta.price,
            });
          }
        }
        if (this._lastRenderState) this.render(this._lastRenderState);
      });
    }
    if (this.parcelForestBtn) {
      this.parcelForestBtn.addEventListener('click', () => {
        if (!this.isOpen) return;
        const [px, pz] = this.selectedParcel;
        if (!this.parcelSystem.isParcelOwned(px, pz)) return;
        const meta = getParcelMeta(px, pz);
        this.callbacks.onStartForestProject?.(px, pz, meta);
        if (this._lastRenderState) this.render(this._lastRenderState);
      });
    }
    if (this.parcelOutpostBtn) {
      this.parcelOutpostBtn.addEventListener('click', () => {
        if (!this.isOpen) return;
        const [px, pz] = this.selectedParcel;
        const outposts = this._renderedOutposts || [];
        const target = outposts.find((o) => o.px === px && o.pz === pz);
        if (target) {
          this.close();
          this.callbacks.onWarpToOutpost?.(target);
        }
      });
    }
    if (this.homeWarpBtn) {
      this.homeWarpBtn.addEventListener('click', () => {
        this.close();
        this.callbacks.onWarpHome?.();
      });
    }
    if (this.saveTransferBtn) {
      this.saveTransferBtn.addEventListener('click', () => {
        this.close();
        this.callbacks.onOpenSaveTransfer?.();
      });
    }
    if (this.canvas) {
      this.canvas.addEventListener('click', (e) => {
        if (!this.isOpen) return;
        const rect = this.canvas.getBoundingClientRect();
        const scaleX = this.canvas.width / Math.max(1, rect.width);
        const scaleY = this.canvas.height / Math.max(1, rect.height);
        const mx = (e.clientX - rect.left) * scaleX;
        const my = (e.clientY - rect.top) * scaleY;
        let hit = null;
        let hitKind = null;
        let bestDist = 16;
        for (const op of this._renderedOutposts || []) {
          const d = Math.hypot(mx - op.cx, my - op.cy);
          if (d <= bestDist) {
            bestDist = d;
            hit = op;
            hitKind = 'outpost';
          }
        }
        for (const ob of this._renderedObelisks) {
          const d = Math.hypot(mx - ob.cx, my - ob.cy);
          if (d <= bestDist) {
            bestDist = d;
            hit = ob;
            hitKind = 'obelisk';
          }
        }
        if (hit) {
          this.close();
          if (hitKind === 'outpost') this.callbacks.onWarpToOutpost?.(hit);
          else this.callbacks.onWarpToObelisk?.(hit);
          return;
        }
        // Otherwise select the clicked 5x5 parcel to inspect biome bonus & clear/flatten
        const b = this.macro.bounds;
        const wx = b.minX + (mx / this.canvas.width) * (b.maxX - b.minX);
        const wz = b.minZ + (my / this.canvas.height) * (b.maxZ - b.minZ);
        this.selectedParcel = worldToParcel(wx, wz);
        if (this._lastRenderState) this.render(this._lastRenderState);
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
    const grid = 200;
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

    // Smooth branching watershed overlay (sandy banks -> crisp river channel -> subtle sheen)
    const pxPerU = w / Math.max(1, b.maxX - b.minX);
    const drawRiverPass = (extraWorldW, color, minPx = 1) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color;
      for (const r of this.macro.rivers || []) {
        const pts = r.points || [];
        const baseW = r.width || 10;
        for (let i = 0; i < pts.length - 1; i++) {
          const pA = pts[i];
          const pB = pts[i + 1];
          const wA = typeof pA[2] === 'number' ? pA[2] : baseW;
          const wB = typeof pB[2] === 'number' ? pB[2] : baseW;
          const segW = (wA + wB) * 0.5;
          ctx.lineWidth = Math.max(minPx, (segW + extraWorldW) * pxPerU);
          const [x0, y0] = this.worldToCanvas(pA[0], pA[1]);
          const [x1, y1] = this.worldToCanvas(pB[0], pB[1]);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
      }
      ctx.restore();
    };
    drawRiverPass(7.0, 'rgba(198, 184, 146, 0.42)', 2.5);
    drawRiverPass(2.5, '#468ba3', 2.0);
    drawRiverPass(-4.2, 'rgba(116, 194, 222, 0.48)', 1.0);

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
    if (state?.playerPos) {
      this.selectedParcel = worldToParcel(state.playerPos.x, state.playerPos.z);
    }
    this.isOpen = true;
    this.backdrop.classList.remove('hidden');
    const legendDetails = document.getElementById('map-legend-details');
    if (legendDetails) {
      legendDetails.open = window.innerHeight > 520;
    }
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
    this._lastRenderState = state;
    if (!this.baseBaked) {
      this._bakeBaseMap();
      this.baseBaked = true;
    }
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.baseLayer, 0, 0);

    // Draw 5x5 Parcel Grid (200x200u) with biome short badges & cleared markers
    const pSizePx = (WORLD_CONFIG.PARCEL_SIZE / WORLD_CONFIG.WORLD_SIZE) * this.canvas.width;
    const adjSet = new Set(
      this.parcelSystem.getAdjacentPurchasableParcels().map((c) => c.key)
    );
    const [selX, selZ] = this.selectedParcel || [0, 0];

    for (let px = -2; px <= 2; px++) {
      for (let pz = -2; pz <= 2; pz++) {
        const key = parcelKey(px, pz);
        const owned = this.parcelSystem.owned.has(key);
        const cleared = this.parcelSystem.isParcelCleared(px, pz);
        const isSelected = px === selX && pz === selZ;
        const meta = getParcelMeta(px, pz);
        const b = getParcelBounds(px, pz);
        const [x0, y0] = this.worldToCanvas(b.minX, b.minZ);
        if (!owned) {
          ctx.fillStyle = adjSet.has(key)
            ? 'rgba(18, 28, 38, 0.34)'
            : 'rgba(12, 18, 26, 0.5)';
          ctx.fillRect(x0, y0, pSizePx, pSizePx);
        } else if (cleared) {
          ctx.fillStyle = 'rgba(244, 223, 140, 0.09)';
          ctx.fillRect(x0, y0, pSizePx, pSizePx);
        }

        ctx.strokeStyle = isSelected
          ? '#6cf0ff'
          : owned
            ? '#f4df8c'
            : adjSet.has(key)
              ? 'rgba(255,230,158,0.45)'
              : 'rgba(255,255,255,0.18)';
        ctx.lineWidth = isSelected ? 3.0 : owned ? 2.2 : 1;
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, pSizePx - 1, pSizePx - 1);

        // Biome short badge in top corner of non-hub parcels
        if (!(px === 0 && pz === 0)) {
          ctx.font = '700 10.5px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = owned ? meta.bonusColor : adjSet.has(key) ? '#ffe8a8' : 'rgba(220,232,244,0.58)';
          ctx.fillText(meta.shortBadge, x0 + pSizePx * 0.5, y0 + 16);
          if (!owned && adjSet.has(key)) {
            const ownedCnt = this.parcelSystem.getOwnedCount();
            const dynPrice = this.callbacks.getParcelPrice
              ? this.callbacks.getParcelPrice(meta.price, ownedCnt)
              : this.parcelSystem.getEscalatedParcelPrice(meta.price, ownedCnt);
            ctx.font = '700 10px sans-serif';
            ctx.fillStyle = 'rgba(255,238,180,0.9)';
            ctx.fillText(`${dynPrice}G`, x0 + pSizePx * 0.5, y0 + pSizePx - 8);
          } else if (owned) {
            const pb = this.callbacks.getParcelBuildings?.(px, pz) || [];
            const fp = this.parcelSystem.getForestProject?.(px, pz);
            if (pb.length > 0) {
              const tagMap = { parcel_barn: '창', parcel_mill: '가', parcel_monument: '기' };
              const tagStr = pb.map((id) => tagMap[id] || '').filter(Boolean).join('·');
              ctx.font = '700 9px sans-serif';
              ctx.fillStyle = '#ffe599';
              ctx.fillText(`[${tagStr}]`, x0 + pSizePx * 0.5, y0 + 28);
            }
            if (fp && fp.stage === 1 && fp.weeksLeft > 0) {
              ctx.font = '700 9.5px sans-serif';
              ctx.fillStyle = '#a4ff9e';
              ctx.fillText(`숲재건 ${fp.weeksLeft}주`, x0 + pSizePx * 0.5, y0 + pSizePx - 8);
            } else if (cleared) {
              ctx.font = '700 9.5px sans-serif';
              ctx.fillStyle = '#a8ffd0';
              ctx.fillText('평탄', x0 + pSizePx * 0.5, y0 + pSizePx - 8);
            } else if (fp && fp.regrownBoost) {
              ctx.font = '700 9.5px sans-serif';
              ctx.fillStyle = '#8cf274';
              ctx.fillText('목재보너스', x0 + pSizePx * 0.5, y0 + pSizePx - 8);
            }
          }
        } else if (cleared) {
          ctx.font = '700 9.5px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#a8ffd0';
          ctx.fillText('외곽평탄', x0 + pSizePx * 0.5, y0 + pSizePx - 8);
        }
      }
    }

    // Prepare Outpost Hub markers before inspector panel so button state is synced
    const outposts = Array.isArray(state?.outposts) ? state.outposts : [];
    this._renderedOutposts = outposts.map((op) => {
      const [cx, cy] = this.worldToCanvas(op.x, op.z);
      return { ...op, cx, cy };
    });

    // Update Selected Parcel Inspector Panel
    this._renderSelectedParcelPanel(selX, selZ, adjSet, state);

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

    // Draw Built Outpost Hub Markers (warm coral-gold cottage icons)
    for (const op of this._renderedOutposts) {
      ctx.save();
      ctx.translate(op.cx, op.cy);
      ctx.fillStyle = '#e07250';
      ctx.strokeStyle = '#fff0c2';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(8, -1);
      ctx.lineTo(6, -1);
      ctx.lineTo(6, 7);
      ctx.lineTo(-6, 7);
      ctx.lineTo(-6, -1);
      ctx.lineTo(-8, -1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.font = '700 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe3b3';
      ctx.fillText('지부', op.cx, op.cy - 11);
    }

    if (this.obeliskCountEl) {
      this.obeliskCountEl.textContent = String(obelisks.length + outposts.length);
    }
    if (this.obeliskListEl) {
      this.obeliskListEl.innerHTML = '';
      if (obelisks.length === 0 && outposts.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'map-obelisk-empty';
        empty.textContent = '설치된 지부·비석 없음 · 세라에게 지부 건설 또는 비석 구매';
        this.obeliskListEl.appendChild(empty);
      } else {
        for (const op of outposts) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'map-obelisk-item map-outpost-item';
          const staffTag = op.staffMiyoId ? `직원 ${op.staffMiyoId}` : '직원 없음';
          btn.innerHTML = `
            <span class="ob-dot ob-dot-outpost"></span>
            <span class="ob-name">${op.name}</span>
            <span class="ob-coord">${staffTag}</span>
          `;
          btn.addEventListener('click', () => {
            this.close();
            this.callbacks.onWarpToOutpost?.(op);
          });
          this.obeliskListEl.appendChild(btn);
        }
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

    // Miyo A~Z Helper Location Markers
    const miyos = Array.isArray(state?.miyos) ? state.miyos : [];
    for (const m of miyos) {
      const [mx, my] = this.worldToCanvas(m.x, m.z);
      ctx.beginPath();
      ctx.arc(mx, my, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = m.color || '#7eb2f5';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#111827';
      ctx.stroke();
      ctx.font = '800 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0e1420';
      ctx.fillText(m.id || 'A', mx, my + 0.5);
    }
    ctx.textBaseline = 'alphabetic';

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
      const miyoCount = Array.isArray(state?.miyos) ? state.miyos.length : 0;
      const miyoSuffix = miyoCount > 0 ? ` · 미요 ${miyoCount}명` : '';
      this.coordsEl.textContent = `위치: (${Math.round(state.playerPos.x)}, ${Math.round(state.playerPos.z)}) · 소유 ${this.parcelSystem.getOwnedCount()}/25${miyoSuffix}`;
    }
    if (this.seedEl) {
      this.seedEl.textContent = `월드 시드 #${this.macro.seed} · 1,000×1,000 u`;
    }
  }

  _renderSelectedParcelPanel(px, pz, adjSet, state = null) {
    if (!this.parcelNameEl || !this.parcelStatusEl || !this.parcelBiomeEl || !this.parcelToggleBtn) {
      return;
    }
    const key = parcelKey(px, pz);
    const meta = getParcelMeta(px, pz);
    const owned = this.parcelSystem.isParcelOwned(px, pz);
    const cleared = this.parcelSystem.isParcelCleared(px, pz);
    const isAdj = adjSet.has(key);

    this.parcelNameEl.textContent = meta.name;
    const miyosHere = (Array.isArray(state?.miyos) ? state.miyos : []).filter(
      (m) => m.assignedParcel === key
    );
    const outpostHere = (this._renderedOutposts || []).find((o) => o.px === px && o.pz === pz) || null;
    const builtIds = this.callbacks.getParcelBuildings?.(px, pz) || [];
    const bLabelMap = {
      parcel_barn: '창고',
      parcel_mill: '가공소',
      parcel_monument: '기념비',
    };

    if (this.parcelExtraEl) {
      const chips = [];
      if (outpostHere) {
        chips.push(
          `<span class="mpp-chip chip-outpost">지부${outpostHere.staffMiyoId ? `(직원 ${outpostHere.staffMiyoId})` : ''}</span>`
        );
      }
      for (const id of builtIds) {
        chips.push(`<span class="mpp-chip chip-bldg">${bLabelMap[id] || id}</span>`);
      }
      if (miyosHere.length > 0) {
        for (const m of miyosHere) {
          chips.push(
            `<span class="mpp-chip chip-miyo" style="border-color:${m.color || '#7eb2f5'}">${m.name}(${m.modeShort})</span>`
          );
        }
      }
      if (chips.length > 0) {
        this.parcelExtraEl.innerHTML = chips.join('');
        this.parcelExtraEl.classList.remove('hidden');
      } else {
        this.parcelExtraEl.innerHTML = '';
        this.parcelExtraEl.classList.add('hidden');
      }
    }

    if (this.parcelOutpostBtn) {
      if (owned && outpostHere) this.parcelOutpostBtn.classList.remove('hidden');
      else this.parcelOutpostBtn.classList.add('hidden');
    }
    if (owned) {
      const isMineBiome = meta.biomeId === 'highland_mine' || meta.biomeId === 'outer_plateau';
      const choppedCnt = this.callbacks.getChoppedCount ? this.callbacks.getChoppedCount(px, pz) : 0;
      this.parcelStatusEl.textContent = '소유';
      this.parcelStatusEl.className = 'mpp-status owned';
      const biomePrefix =
        meta.name === meta.biome
          ? ''
          : `<span style="color:${meta.bonusColor};font-weight:700">${meta.biome}</span> · `;
      const fProj = this.parcelSystem.getForestProject?.(px, pz);
      const forestHint = fProj
        ? fProj.stage === 1 && fProj.weeksLeft > 0
          ? ` · 숲 재건 ${fProj.weeksLeft}주`
          : ' · 재건 목재 보너스'
        : choppedCnt > 0
          ? ` · 벌목 ${choppedCnt}그루`
          : '';
      this.parcelBiomeEl.innerHTML = `${biomePrefix}${meta.bonusLabel}${forestHint}${isMineBiome ? ' <span class="mpp-protect-note">(광맥 지대)</span>' : ''}`;
      // Terrain flattening removed (natural terrain preserved cleanly)
      this.parcelToggleBtn.classList.add('hidden');
      if (this.parcelForestBtn) {
        const spec = this.parcelSystem.getForestRebuildSpec?.(px, pz) || { cost: 180, weeks: 2 };
        const active = Boolean(fProj && fProj.stage === 1 && fProj.weeksLeft > 0);
        const canRebuild = !active && choppedCnt > 0;
        this.parcelForestBtn.classList.remove('hidden');
        this.parcelForestBtn.disabled = !canRebuild;
        this.parcelForestBtn.textContent = active
          ? `숲 재건 중 (${fProj.weeksLeft}주)`
          : choppedCnt <= 0
            ? '숲 온전 (벌목 0)'
            : `숲 재건 (${choppedCnt}그루·${spec.cost}G)`;
      }
    } else if (isAdj) {
      this.parcelToggleBtn.classList.remove('hidden');
      const ownedCount = this.parcelSystem.getOwnedCount();
      const escMult = this.parcelSystem.getParcelEscalationMultiplier(ownedCount);
      const escalatedPrice = this.parcelSystem.getEscalatedParcelPrice(meta.price, ownedCount);
      const finalPrice = this.callbacks.getParcelPrice
        ? this.callbacks.getParcelPrice(meta.price, ownedCount)
        : escalatedPrice;
      const discSuffix = finalPrice < escalatedPrice ? ' (-20%)' : '';
      const escNote = `영토 ${ownedCount}/25 체증 적용${ownedCount > 1 ? ` (×${escMult.toFixed(2)})` : ''}`;
      this.parcelStatusEl.textContent = `인접 · ${finalPrice}G${discSuffix}`;
      this.parcelStatusEl.title = escNote;
      this.parcelStatusEl.className = 'mpp-status adj';
      this.parcelBiomeEl.innerHTML = `<span style="color:${meta.bonusColor};font-weight:700">${meta.biome}</span> · ${meta.bonusDesc} <span class="mpp-protect-note">[${escNote}]</span>`;
      this.parcelToggleBtn.disabled = false;
      this.parcelToggleBtn.className = 'accent-btn compact-btn';
      this.parcelToggleBtn.textContent = `소유권 해금 (${finalPrice}G${discSuffix})`;
      this.parcelToggleBtn.title = escNote;
      this.parcelForestBtn?.classList.add('hidden');
    } else {
      this.parcelToggleBtn.classList.remove('hidden');
      this.parcelStatusEl.textContent = '미소유';
      this.parcelStatusEl.className = 'mpp-status locked';
      this.parcelBiomeEl.innerHTML = `<span style="color:${meta.bonusColor};font-weight:700">${meta.biome}</span> · ${meta.bonusDesc}`;
      this.parcelToggleBtn.disabled = true;
      this.parcelToggleBtn.className = 'secondary-btn compact-btn';
      this.parcelToggleBtn.textContent = '인접 구획부터 구매 가능';
      this.parcelForestBtn?.classList.add('hidden');
    }
  }
}
