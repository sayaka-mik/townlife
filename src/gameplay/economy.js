import { ITEMS, SELLABLE_ITEM_IDS, TOOL_UPGRADES } from '../config/constants.js';

/**
 * Economy, Inventory, Shipping Bin Settlement, Daily High-Price Featured Item & Trade Tier State.
 */
export class EconomySystem {
  constructor() {
    this.reset();
  }

  reset() {
    this.gold = 180;
    this.toolLevel = 1; // 1: 1x1, 2: 1x3, 3: 3x3
    this.inventory = {
      wheat_seed: 12,
      wheat: 2,
      pumpkin_seed: 4,
      pumpkin: 0,
      apple_sapling: 2,
      apple: 0,
      river_fish: 0,
      silver_trout: 0,
      stone: 6,
      iron_ore: 0,
      crystal: 0,
      stone_path: 16,
      wooden_pier: 12,
      shipping_bin: 1,
      fish_trap: 2,
      fence: 8,
      street_lamp: 2,
      warp_obelisk: 1,
    };
    this.shippingQueue = {}; // itemId -> count waiting for morning settlement
    this.featuredItemId = 'wheat';
    this.stats = {
      totalEarned: 0,
      totalHarvests: 0,
      totalMined: 0,
      totalFished: 0,
      totalShipped: 0,
    };
  }

  loadState(saved) {
    this.reset();
    if (!saved) return;
    if (Number.isFinite(saved.gold)) this.gold = Math.max(0, Math.floor(saved.gold));
    if (Number.isFinite(saved.toolLevel)) {
      this.toolLevel = Math.max(1, Math.min(3, Math.floor(saved.toolLevel)));
    }
    if (saved.inventory && typeof saved.inventory === 'object') {
      for (const k of Object.keys(this.inventory)) {
        if (Number.isFinite(saved.inventory[k])) {
          this.inventory[k] = Math.max(0, Math.floor(saved.inventory[k]));
        }
      }
    }
    if (saved.shippingQueue && typeof saved.shippingQueue === 'object') {
      this.shippingQueue = { ...saved.shippingQueue };
    }
    if (saved.featuredItemId && ITEMS[saved.featuredItemId]) {
      this.featuredItemId = saved.featuredItemId;
    }
    if (saved.stats && typeof saved.stats === 'object') {
      this.stats = { ...this.stats, ...saved.stats };
    }
  }

  serialize() {
    return {
      gold: this.gold,
      toolLevel: this.toolLevel,
      inventory: { ...this.inventory },
      shippingQueue: { ...this.shippingQueue },
      featuredItemId: this.featuredItemId,
      stats: { ...this.stats },
    };
  }

  getTradeTier() {
    const score =
      this.stats.totalEarned +
      this.stats.totalHarvests * 12 +
      this.stats.totalMined * 15 +
      (this.stats.totalFished || 0) * 16;
    if (score >= 2400) return { rank: 3, label: 'VIP 개척자' };
    if (score >= 800) return { rank: 2, label: '단골 개척자' };
    return { rank: 1, label: '신입 개척자' };
  }

  refreshDailyFeatured(day, seed = 202604) {
    const idx = Math.abs(day * 7 + (seed % 13)) % SELLABLE_ITEM_IDS.length;
    this.featuredItemId = SELLABLE_ITEM_IDS[idx];
    return this.featuredItemId;
  }

  getSellUnitPrice(itemId) {
    const base = ITEMS[itemId]?.sellPrice || 0;
    return itemId === this.featuredItemId ? Math.round(base * 1.5) : base;
  }

  addItem(itemId, count = 1) {
    if (!ITEMS[itemId] || count <= 0) return;
    this.inventory[itemId] = (this.inventory[itemId] || 0) + count;
  }

  buyItem(itemId, count = 1) {
    const def = ITEMS[itemId];
    if (!def || !def.buyPrice || count <= 0) return { ok: false, reason: '구매할 수 없는 품목입니다.' };
    const total = def.buyPrice * count;
    if (this.gold < total) return { ok: false, reason: `골드가 부족합니다 (필요: ${total} G)` };
    this.gold -= total;
    this.addItem(itemId, count);
    return { ok: true, total, item: def };
  }

  sellItem(itemId, count = 1) {
    const have = this.inventory[itemId] || 0;
    const qty = Math.min(have, count);
    if (qty <= 0) return { ok: false, reason: '보유 수량이 없습니다.' };
    const unit = this.getSellUnitPrice(itemId);
    const earned = unit * qty;
    this.inventory[itemId] -= qty;
    this.gold += earned;
    this.stats.totalEarned += earned;
    return { ok: true, qty, earned, isFeatured: itemId === this.featuredItemId };
  }

  sellAllProduce() {
    let totalGold = 0;
    let totalCount = 0;
    for (const id of SELLABLE_ITEM_IDS) {
      const qty = this.inventory[id] || 0;
      if (qty <= 0) continue;
      const res = this.sellItem(id, qty);
      if (res.ok) {
        totalGold += res.earned;
        totalCount += res.qty;
      }
    }
    return { totalGold, totalCount };
  }

  /**
   * Deposits all sellable crops & ores into the shipping bin queue for morning settlement!
   */
  depositAllToShippingBin() {
    let count = 0;
    let estGold = 0;
    for (const id of SELLABLE_ITEM_IDS) {
      const qty = this.inventory[id] || 0;
      if (qty <= 0) continue;
      this.inventory[id] = 0;
      this.shippingQueue[id] = (this.shippingQueue[id] || 0) + qty;
      count += qty;
      estGold += qty * this.getSellUnitPrice(id);
    }
    return { count, estGold };
  }

  getShippingSummary() {
    let totalCount = 0;
    let estGold = 0;
    for (const [id, qty] of Object.entries(this.shippingQueue)) {
      if (qty <= 0) continue;
      totalCount += qty;
      estGold += qty * this.getSellUnitPrice(id);
    }
    return { totalCount, estGold };
  }

  settleShippingBinOnSleep() {
    let totalGold = 0;
    let totalBaseGold = 0;
    let totalBonusGold = 0;
    let totalItems = 0;
    const items = [];
    const breakdown = [];
    for (const [id, qty] of Object.entries(this.shippingQueue)) {
      if (qty <= 0) continue;
      const def = ITEMS[id];
      const baseUnit = def?.sellPrice || 0;
      const unitPrice = this.getSellUnitPrice(id);
      const isFeatured = id === this.featuredItemId;
      const baseTotal = baseUnit * qty;
      const earned = unitPrice * qty;
      const bonusTotal = earned - baseTotal;
      totalGold += earned;
      totalBaseGold += baseTotal;
      totalBonusGold += bonusTotal;
      totalItems += qty;
      items.push({
        id,
        name: def?.name || id,
        short: def?.short || id,
        qty,
        baseUnit,
        unitPrice,
        baseTotal,
        bonusTotal,
        total: earned,
        isFeatured,
      });
      breakdown.push(`${def?.short || id} ×${qty} (${earned}G)`);
    }
    const settledFeaturedId = this.featuredItemId;
    this.shippingQueue = {};
    if (totalGold > 0) {
      this.gold += totalGold;
      this.stats.totalEarned += totalGold;
      this.stats.totalShipped += totalItems;
    }
    return {
      totalGold,
      totalBaseGold,
      totalBonusGold,
      totalItems,
      featuredItemId: settledFeaturedId,
      items,
      breakdown,
    };
  }

  getNextToolUpgrade() {
    return TOOL_UPGRADES.find((u) => u.level === this.toolLevel + 1) || null;
  }

  upgradeTool() {
    const next = this.getNextToolUpgrade();
    if (!next) return { ok: false, reason: '이미 최고 등급 도구입니다.' };
    if (this.gold < next.cost) return { ok: false, reason: `골드가 부족합니다 (필요: ${next.cost} G)` };
    this.gold -= next.cost;
    this.toolLevel = next.level;
    return { ok: true, upgrade: next };
  }
}
