import {
  AUTO_SHIP_PRODUCE_IDS,
  AUTO_SHIP_PROTECTED_IDS,
  INTERIOR_RECIPES,
  ITEM_UNLOCK_RANKS,
  ITEM_WOOD_RECIPES,
  ITEMS,
  OUTPOST_HUB_DEF,
  OUTPOST_HUB_ESCALATION,
  PARCEL_BUILDINGS,
  PARCEL_BUILDING_ESCALATION,
  PARCEL_MONUMENT_GLOBAL_CAP,
  QUEST_POOL,
  SELLABLE_ITEM_IDS,
  TOOL_UPGRADES,
  TRADE_TIERS,
  VILLAGE_DECOR_UPGRADES,
  calcEscalatedBuildCost,
  calcEscalatedParcelPrice,
} from '../config/constants.js';
import { getCalendarInfo, getEventEffects, getEventSellMultiplier } from './calendar.js';

const PARCEL_BARN_SHIPPING_BONUS =
  PARCEL_BUILDINGS.find((b) => b.id === 'parcel_barn')?.shippingBonus ?? 0.1;

/**
 * Economy, Inventory, Shipping Bin Settlement, Daily High-Price Featured Item & Trade Tier State.
 */
export class EconomySystem {
  constructor() {
    this.reset();
  }

  reset() {
    this.gold = 150;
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
      wood: 4,
      stone_path: 16,
      wooden_pier: 12,
      shipping_bin: 1,
      fish_trap: 2,
      fence: 20,
      street_lamp: 2,
      warp_obelisk: 0,
      wood_bench: 0,
      flower_planter: 0,
      stone_well: 0,
      wooden_arch: 0,
      scarecrow: 0,
    };
    this.shippingQueue = {}; // itemId -> count waiting for morning settlement
    this.shippingBarnBonusByItem = {}; // itemId -> qty deposited at a bin with parcel_barn (+10%)
    this.parcelBuildingBonusProvider = null;
    this.featuredItemId = 'wheat';
    this.dailyQuests = [];
    this.questDay = 1;
    this.currentDay = 1;
    this.villageUpgrades = [];
    this.stats = {
      totalEarned: 0,
      totalHarvests: 0,
      totalMined: 0,
      totalFished: 0,
      totalChopped: 0,
      miyoHarvests: 0,
      miyoMined: 0,
      miyoFished: 0,
      miyoChopped: 0,
      totalShipped: 0,
      totalQuests: 0,
      questStreak: 0,
      lastAllQuestsDay: 0,
      questScore: 0,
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
    if (saved.shippingBarnBonusByItem && typeof saved.shippingBarnBonusByItem === 'object') {
      this.shippingBarnBonusByItem = { ...saved.shippingBarnBonusByItem };
    }
    if (saved.featuredItemId && ITEMS[saved.featuredItemId]) {
      this.featuredItemId = saved.featuredItemId;
    }
    if (Array.isArray(saved.dailyQuests)) {
      this.dailyQuests = saved.dailyQuests
        .filter((q) => q && q.id && ITEMS[q.itemId] && Number.isFinite(q.qty) && q.qty > 0)
        .map((q) => ({
          id: String(q.id),
          day: Number(q.day) || 1,
          category: q.category || 'crop',
          categoryLabel: q.categoryLabel || '납품',
          itemId: q.itemId,
          qty: Math.max(1, Math.floor(q.qty)),
          baseGold: Math.max(0, Math.floor(Number(q.baseGold) || ITEMS[q.itemId].sellPrice * q.qty)),
          rewardGold: Math.max(10, Math.floor(Number(q.rewardGold) || Math.round(ITEMS[q.itemId].sellPrice * q.qty * 1.3))),
          bonusScore: Math.max(25, Math.floor(Number(q.bonusScore) || 45)),
          isSpecialFestival: Boolean(q.isSpecialFestival),
          completed: Boolean(q.completed),
        }));
    }
    if (Number.isFinite(saved.questDay)) {
      this.questDay = Math.max(1, Math.floor(saved.questDay));
      this.currentDay = this.questDay;
    }
    if (Array.isArray(saved.villageUpgrades)) {
      const validIds = new Set(VILLAGE_DECOR_UPGRADES.map((u) => u.id));
      this.villageUpgrades = [...new Set(saved.villageUpgrades.filter((id) => validIds.has(id)))];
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
      shippingBarnBonusByItem: { ...this.shippingBarnBonusByItem },
      featuredItemId: this.featuredItemId,
      dailyQuests: this.dailyQuests.map((q) => ({ ...q })),
      questDay: this.questDay,
      villageUpgrades: [...this.villageUpgrades],
      stats: { ...this.stats },
    };
  }

  getTradeScore() {
    const playerHarvests = this.stats.totalHarvests || 0;
    const playerMined = this.stats.totalMined || 0;
    const playerFished = this.stats.totalFished || 0;
    const playerChopped = this.stats.totalChopped || 0;
    const miyoHarvests = this.stats.miyoHarvests || 0;
    const miyoMined = this.stats.miyoMined || 0;
    const miyoFished = this.stats.miyoFished || 0;
    const miyoChopped = this.stats.miyoChopped || 0;
    return Math.floor(
      (this.stats.totalEarned || 0) +
        (playerHarvests + miyoHarvests * 0.5) * 12 +
        (playerMined + miyoMined * 0.5) * 15 +
        (playerFished + miyoFished * 0.5) * 16 +
        (playerChopped + miyoChopped * 0.5) * 12 +
        (this.stats.questScore || 0)
    );
  }

  getTradeTier() {
    const score = this.getTradeScore();
    let cur = TRADE_TIERS[0];
    let next = TRADE_TIERS[1] || null;
    for (let i = TRADE_TIERS.length - 1; i >= 0; i--) {
      if (score >= TRADE_TIERS[i].minScore) {
        cur = TRADE_TIERS[i];
        next = TRADE_TIERS[i + 1] || null;
        break;
      }
    }
    const progress = next
      ? Math.max(0, Math.min(1, (score - cur.minScore) / Math.max(1, next.minScore - cur.minScore)))
      : 1;
    return {
      ...cur,
      score,
      nextLabel: next ? next.label : null,
      nextThreshold: next ? next.minScore : null,
      progress,
    };
  }

  isItemUnlocked(itemId) {
    const req = ITEM_UNLOCK_RANKS[itemId] || 1;
    return this.getTradeTier().rank >= req;
  }

  getItemUnlockRank(itemId) {
    return ITEM_UNLOCK_RANKS[itemId] || 1;
  }

  hasVillageUpgrade(id) {
    return this.villageUpgrades.includes(id);
  }

  setParcelBuildingBonusProvider(fn) {
    this.parcelBuildingBonusProvider = fn;
  }

  getGlobalMonumentBonus() {
    if (!this.parcelBuildingBonusProvider) {
      return { count: 0, pct: 0, cap: PARCEL_MONUMENT_GLOBAL_CAP };
    }
    const info = this.parcelBuildingBonusProvider();
    const cap = info?.cap ?? PARCEL_MONUMENT_GLOBAL_CAP;
    return {
      count: info?.count || 0,
      pct: Math.min(cap, Math.max(0, info?.pct || 0)),
      cap,
    };
  }

  canAffordCost(costObj = {}) {
    const missing = [];
    for (const [k, req] of Object.entries(costObj || {})) {
      const need = Math.max(0, Math.floor(Number(req) || 0));
      if (need <= 0) continue;
      if (k === 'gold') {
        if ((this.gold || 0) < need) missing.push(`골드 ${need - (this.gold || 0)}G`);
      } else {
        const have = this.inventory[k] || 0;
        if (have < need) missing.push(`${ITEMS[k]?.short || k} ${need - have}개`);
      }
    }
    return { ok: missing.length === 0, missing };
  }

  payCost(costObj = {}) {
    const check = this.canAffordCost(costObj);
    if (!check.ok) {
      return { ok: false, reason: `재료 부족 (${check.missing.join(', ')})` };
    }
    for (const [k, req] of Object.entries(costObj || {})) {
      const need = Math.max(0, Math.floor(Number(req) || 0));
      if (need <= 0) continue;
      if (k === 'gold') this.gold -= need;
      else this.inventory[k] = (this.inventory[k] || 0) - need;
    }
    return { ok: true };
  }

  formatCost(costObj = {}) {
    const parts = [];
    for (const [k, req] of Object.entries(costObj || {})) {
      const need = Math.max(0, Math.floor(Number(req) || 0));
      if (need <= 0) continue;
      if (k === 'gold') parts.push(`${need.toLocaleString()}G`);
      else parts.push(`${ITEMS[k]?.short || k}${need}`);
    }
    return parts.join(' · ');
  }

  getOutpostCost(existingOutpostCount = 0) {
    return calcEscalatedBuildCost(
      OUTPOST_HUB_DEF.cost,
      existingOutpostCount,
      OUTPOST_HUB_ESCALATION.goldRate,
      OUTPOST_HUB_ESCALATION.matRate
    ).cost;
  }

  getParcelBuildingDef(buildingId) {
    return PARCEL_BUILDINGS.find((b) => b.id === buildingId) || null;
  }

  getParcelBuildingCost(buildingId, existingKindCount = 0) {
    const def = this.getParcelBuildingDef(buildingId);
    if (!def) return null;
    return calcEscalatedBuildCost(
      def.cost,
      existingKindCount,
      PARCEL_BUILDING_ESCALATION.goldRate,
      PARCEL_BUILDING_ESCALATION.matRate
    ).cost;
  }

  setCalendarDay(day = 1) {
    this.currentDay = Math.max(1, Math.floor(Number(day) || 1));
  }

  getCalendarEffects(day = this.currentDay) {
    return getEventEffects(day);
  }

  getParcelDiscountedPrice(basePrice, day = this.currentDay, ownedCount = 1) {
    const escalated = calcEscalatedParcelPrice(basePrice, ownedCount);
    const disc = this.getCalendarEffects(day).parcelDiscount || 0;
    if (disc <= 0) return escalated;
    return Math.max(1, Math.round((escalated * (1 - disc)) / 10) * 10);
  }

  getDecorDiscountedCost(baseCost, day = this.currentDay) {
    const base = Math.max(0, Math.floor(Number(baseCost) || 0));
    const disc = this.getCalendarEffects(day).decorDiscount || 0;
    if (disc <= 0) return base;
    return Math.max(1, Math.round((base * (1 - disc)) / 5) * 5);
  }

  buyVillageUpgrade(id, day = this.currentDay) {
    const def = VILLAGE_DECOR_UPGRADES.find((u) => u.id === id);
    if (!def) return { ok: false, reason: '존재하지 않는 꾸미기 항목입니다.' };
    if (this.hasVillageUpgrade(id)) return { ok: false, reason: '이미 설치한 거점 업그레이드입니다.' };
    const price = this.getDecorDiscountedCost(def.cost, day);
    if (this.gold < price) {
      return { ok: false, reason: `골드가 부족합니다 (필요: ${price.toLocaleString()} G)` };
    }
    this.gold -= price;
    this.villageUpgrades.push(id);
    return { ok: true, upgrade: def, paid: price };
  }

  getVillageBonuses() {
    let shippingBonusPct = 0;
    let cropBonusChance = 0;
    let troutBonusChance = 0;
    let mineBonusChance = 0;
    let buyDiscount = 0;
    let questBonusMultAdd = 0;
    for (const def of VILLAGE_DECOR_UPGRADES) {
      if (!this.villageUpgrades.includes(def.id)) continue;
      shippingBonusPct += def.shippingBonusPct || 0;
      cropBonusChance += def.cropBonusChance || 0;
      troutBonusChance += def.troutBonusChance || 0;
      mineBonusChance += def.mineBonusChance || 0;
      buyDiscount += def.buyDiscount || 0;
      questBonusMultAdd += def.questBonusMultAdd || 0;
    }
    return {
      shippingBonusPct,
      cropBonusChance,
      troutBonusChance,
      mineBonusChance,
      buyDiscount,
      questBonusMultAdd,
      ownedCount: this.villageUpgrades.length,
      totalCount: VILLAGE_DECOR_UPGRADES.length,
    };
  }

  getBuyUnitPrice(itemId, day = this.currentDay) {
    const base = ITEMS[itemId]?.buyPrice || 0;
    if (base <= 0) return 0;
    const evDisc = this.getCalendarEffects(day).buyDiscount || 0;
    // Cap combined discount at 35% so early/mid-game economy stays balanced
    const discount = Math.min(
      0.35,
      (this.getTradeTier().buyDiscount || 0) + this.getVillageBonuses().buyDiscount + evDisc
    );
    if (discount <= 0) return base;
    return Math.max(1, Math.floor(base * (1 - discount)));
  }

  getBuyDiscountInfo(day = this.currentDay) {
    const evEffects = this.getCalendarEffects(day);
    const tierDisc = this.getTradeTier().buyDiscount || 0;
    const villageDisc = this.getVillageBonuses().buyDiscount || 0;
    const eventDisc = evEffects.buyDiscount || 0;
    const totalDisc = Math.min(0.35, tierDisc + villageDisc + eventDisc);
    return { tierDisc, villageDisc, eventDisc, totalDisc, isFairActive: eventDisc > 0 };
  }

  _seededRand(seed) {
    let s = (seed >>> 0) || 1;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  refreshDailyQuests(day = 1, seed = 202604) {
    const safeDay = Math.max(1, Math.floor(day));
    this.currentDay = safeDay;
    const cal = getCalendarInfo(safeDay);
    const isGrandHarvest = Boolean(cal.effects.specialHarvestQuest);
    const rng = this._seededRand((safeDay * 7919) ^ (seed * 104729));
    const catPairs = [
      ['crop', 'fish'],
      ['crop', 'ore'],
      ['fish', 'ore'],
    ];
    const pair = isGrandHarvest
      ? ['crop', 'crop']
      : safeDay === 1
        ? catPairs[0]
        : catPairs[Math.abs(safeDay + (seed % 3)) % catPairs.length];
    const rank = this.getTradeTier().rank;

    this.dailyQuests = pair.map((category, idx) => {
      const pool = QUEST_POOL[category] || QUEST_POOL.crop;
      let pick = pool[Math.floor(rng() * pool.length)];
      if (safeDay === 1) {
        pick = category === 'crop' ? QUEST_POOL.crop[0] : QUEST_POOL.fish[0];
      }
      if (isGrandHarvest && idx === 0) {
        // Special Harvest Festival Request (high quantity, huge payout!)
        pick = rng() < 0.5 ? QUEST_POOL.crop[0] : QUEST_POOL.crop[1];
      }
      const maxCap = rank >= 2 ? pick.maxQty : Math.max(pick.minQty, pick.maxQty - 1);
      const qtySpan = Math.max(1, maxCap - pick.minQty + 1);
      let qty = pick.minQty + Math.floor(rng() * qtySpan);
      if (safeDay === 1 && pick.itemId === 'wheat') qty = 4;
      if (safeDay === 1 && pick.itemId === 'river_fish') qty = 1;
      const isSpecialFestival = isGrandHarvest && idx === 0;
      if (isSpecialFestival) {
        qty = Math.max(qty + 2, pick.itemId === 'wheat' ? 8 : 3);
      }

      const baseGold = (ITEMS[pick.itemId]?.sellPrice || 20) * qty;
      const rewardMult = isSpecialFestival ? 1.65 : 1.3;
      const rewardGold = Math.max(25, Math.round((baseGold * rewardMult) / 5) * 5);
      const bonusScore = (isSpecialFestival ? 80 : 40) + Math.min(60, Math.round(baseGold * 0.2));

      return {
        id: `q_${safeDay}_${idx}`,
        day: safeDay,
        category,
        categoryLabel: isSpecialFestival ? '수확제 특의' : pick.label,
        itemId: pick.itemId,
        qty,
        baseGold,
        rewardGold,
        bonusScore,
        isSpecialFestival,
        completed: false,
      };
    });
    this.questDay = safeDay;
    return this.dailyQuests;
  }

  ensureDailyQuests(day = 1, seed = 202604) {
    if (!Array.isArray(this.dailyQuests) || this.dailyQuests.length !== 2 || this.questDay !== day) {
      return this.refreshDailyQuests(day, seed);
    }
    return this.dailyQuests;
  }

  getQuestRewardGold(quest) {
    if (!quest) return 0;
    const mult = (this.getTradeTier().questBonusMult || 1) + this.getVillageBonuses().questBonusMultAdd;
    return Math.round((quest.rewardGold * mult) / 5) * 5;
  }

  getDailyQuestSummary() {
    const quests = Array.isArray(this.dailyQuests) ? this.dailyQuests : [];
    const completedCount = quests.filter((q) => q.completed).length;
    const allCompleted = quests.length > 0 && completedCount === quests.length;
    const readyCount = quests.filter((q) => !q.completed && (this.inventory[q.itemId] || 0) >= q.qty).length;
    return {
      quests,
      completedCount,
      totalCount: quests.length,
      allCompleted,
      readyCount,
      streak: this.stats.questStreak || 0,
    };
  }

  completeDailyQuest(questId, currentDay = this.questDay) {
    const quest = this.dailyQuests.find((q) => q.id === questId);
    if (!quest) return { ok: false, reason: '존재하지 않는 의뢰입니다.' };
    if (quest.completed) return { ok: false, reason: '이미 완료한 의뢰입니다.' };
    const have = this.inventory[quest.itemId] || 0;
    if (have < quest.qty) {
      return {
        ok: false,
        reason: `${ITEMS[quest.itemId]?.name || quest.itemId} 부족 (${have}/${quest.qty})`,
      };
    }

    this.inventory[quest.itemId] -= quest.qty;
    quest.completed = true;
    const payout = this.getQuestRewardGold(quest);
    let earnedScore = quest.bonusScore || 140;
    let streakBonus = 0;

    const allCompleted = this.dailyQuests.every((q) => q.completed);
    if (allCompleted) {
      if (this.stats.lastAllQuestsDay === currentDay - 1) {
        this.stats.questStreak = (this.stats.questStreak || 0) + 1;
      } else if (this.stats.lastAllQuestsDay !== currentDay) {
        this.stats.questStreak = 1;
      }
      this.stats.lastAllQuestsDay = currentDay;
      streakBonus = Math.min(this.stats.questStreak, 5) * 20;
      earnedScore += 25;
    }

    const totalGold = payout + streakBonus;
    this.gold += totalGold;
    this.stats.totalEarned += totalGold;
    this.stats.totalQuests = (this.stats.totalQuests || 0) + 1;
    this.stats.questScore = (this.stats.questScore || 0) + earnedScore;

    return {
      ok: true,
      quest,
      item: ITEMS[quest.itemId],
      payout,
      streakBonus,
      totalGold,
      allCompleted,
      newStreak: this.stats.questStreak || 0,
      earnedScore,
    };
  }

  refreshDailyFeatured(day, seed = 202604) {
    const idx = Math.abs(day * 7 + (seed % 13)) % SELLABLE_ITEM_IDS.length;
    this.featuredItemId = SELLABLE_ITEM_IDS[idx];
    return this.featuredItemId;
  }

  getSellMultiplierInfo(itemId, day = this.currentDay) {
    const def = ITEMS[itemId];
    if (!def) return { mult: 1.0, source: null, isFeatured: false, isEventBoost: false };
    const isFeatured = itemId === this.featuredItemId;
    const featMult = isFeatured ? 1.5 : 1.0;
    const evMult = getEventSellMultiplier(def.category, day);
    // Use the highest multiplier (event 1.65x/1.5x overrides 1.5x featured) to avoid runaway inflation
    if (evMult >= featMult && evMult > 1.01) {
      const ev = getCalendarInfo(day).activeEvent;
      return {
        mult: evMult,
        source: ev ? `${ev.shortName} ${evMult}×` : `행사 ${evMult}×`,
        isFeatured,
        isEventBoost: true,
      };
    }
    if (isFeatured) {
      return { mult: 1.5, source: '시세 1.5×', isFeatured: true, isEventBoost: false };
    }
    return { mult: 1.0, source: null, isFeatured: false, isEventBoost: false };
  }

  getSellUnitPrice(itemId, day = this.currentDay) {
    const base = ITEMS[itemId]?.sellPrice || 0;
    const info = this.getSellMultiplierInfo(itemId, day);
    return Math.round(base * info.mult);
  }

  addItem(itemId, count = 1) {
    if (!ITEMS[itemId] || count <= 0) return;
    this.inventory[itemId] = (this.inventory[itemId] || 0) + count;
  }

  getWoodRecipe(itemId) {
    return ITEM_WOOD_RECIPES[itemId] || null;
  }

  getInteriorRecipe(itemId) {
    return INTERIOR_RECIPES[itemId] || null;
  }

  craftInteriorItem(itemId) {
    const def = ITEMS[itemId];
    const recipe = this.getInteriorRecipe(itemId);
    if (!def || !recipe) return { ok: false, reason: '제작 레시피가 없는 조경 품목입니다.' };
    const paid = this.payCost(recipe.cost);
    if (!paid.ok) return paid;
    this.addItem(itemId, recipe.batch || 1);
    return { ok: true, item: def, recipe, batch: recipe.batch || 1 };
  }

  craftItemWithWood(itemId) {
    const def = ITEMS[itemId];
    const recipe = this.getWoodRecipe(itemId);
    if (!def || !recipe) return { ok: false, reason: '목재 제작 레시피가 없는 품목입니다.' };
    if (!this.isItemUnlocked(itemId)) {
      const reqRank = this.getItemUnlockRank(itemId);
      const reqLabel = TRADE_TIERS.find((t) => t.rank === reqRank)?.label || `Lv.${reqRank}`;
      return { ok: false, reason: `거래 등급 [${reqLabel}] 이상에서 제작 가능합니다.` };
    }
    const haveWood = this.inventory.wood || 0;
    if (haveWood < recipe.wood) {
      return { ok: false, reason: `목재가 부족합니다 (필요: ${recipe.wood}, 보유: ${haveWood})` };
    }
    if (this.gold < recipe.gold) {
      return { ok: false, reason: `골드가 부족합니다 (필요: ${recipe.gold} G)` };
    }
    this.inventory.wood -= recipe.wood;
    this.gold -= recipe.gold;
    this.addItem(itemId, recipe.batch);
    return { ok: true, item: def, recipe, batch: recipe.batch };
  }

  buyItem(itemId, count = 1) {
    const def = ITEMS[itemId];
    if (!def || !def.buyPrice || count <= 0) return { ok: false, reason: '구매할 수 없는 품목입니다.' };
    if (!this.isItemUnlocked(itemId)) {
      const reqRank = this.getItemUnlockRank(itemId);
      const reqLabel = TRADE_TIERS.find((t) => t.rank === reqRank)?.label || `Lv.${reqRank}`;
      return { ok: false, reason: `거래 등급 [${reqLabel}] 이상에서 구매 가능합니다.` };
    }
    const unit = this.getBuyUnitPrice(itemId);
    const total = unit * count;
    if (this.gold < total) return { ok: false, reason: `골드가 부족합니다 (필요: ${total} G)` };
    this.gold -= total;
    this.addItem(itemId, count);
    return { ok: true, total, unit, item: def };
  }

  sellItem(itemId, count = 1, day = this.currentDay) {
    const have = this.inventory[itemId] || 0;
    const qty = Math.min(have, count);
    if (qty <= 0) return { ok: false, reason: '보유 수량이 없습니다.' };
    const unit = this.getSellUnitPrice(itemId, day);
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
   * Returns a map of itemId -> required quantity for all incomplete daily quests today.
   */
  getActiveQuestReserveMap() {
    const reserve = {};
    for (const q of this.dailyQuests || []) {
      if (!q || q.completed) continue;
      reserve[q.itemId] = (reserve[q.itemId] || 0) + (q.qty || 0);
    }
    return reserve;
  }

  /**
   * Moves `qty` of a specific sellable item from bag -> shipping bin.
   */
  depositItemToShippingBin(itemId, qty, parcelShipBonusPct = 0) {
    if (!SELLABLE_ITEM_IDS.includes(itemId)) return { ok: false, moved: 0 };
    const have = this.inventory[itemId] || 0;
    const move = Math.max(0, Math.min(have, Math.floor(Number(qty) || 0)));
    if (move <= 0) return { ok: false, moved: 0 };
    this.inventory[itemId] = have - move;
    this.shippingQueue[itemId] = (this.shippingQueue[itemId] || 0) + move;
    if (parcelShipBonusPct > 0) {
      this.shippingBarnBonusByItem[itemId] = (this.shippingBarnBonusByItem[itemId] || 0) + move;
    }
    return { ok: true, moved: move, hasBarnBonus: parcelShipBonusPct > 0 };
  }

  /**
   * Moves `qty` of a specific item BACK from shipping bin -> bag before sleep!
   */
  withdrawItemFromShippingBin(itemId, qty) {
    const inBin = this.shippingQueue[itemId] || 0;
    const move = Math.max(0, Math.min(inBin, Math.floor(Number(qty) || 0)));
    if (move <= 0) return { ok: false, moved: 0 };
    this.shippingQueue[itemId] = inBin - move;
    if (this.shippingQueue[itemId] <= 0) delete this.shippingQueue[itemId];
    if (this.shippingBarnBonusByItem[itemId]) {
      this.shippingBarnBonusByItem[itemId] = Math.min(
        this.shippingQueue[itemId] || 0,
        this.shippingBarnBonusByItem[itemId]
      );
      if (this.shippingBarnBonusByItem[itemId] <= 0) delete this.shippingBarnBonusByItem[itemId];
    }
    this.inventory[itemId] = (this.inventory[itemId] || 0) + move;
    return { ok: true, moved: move };
  }

  /**
   * Sets exact target quantity in shipping bin for `itemId` (moves delta between bag & bin).
   * Used by the slider (gauge bar) in the Shipping Bin modal.
   */
  setShippingQuantity(itemId, targetShippingQty, parcelShipBonusPct = 0) {
    if (!SELLABLE_ITEM_IDS.includes(itemId)) return { ok: false, inBin: 0, inBag: 0 };
    const inBin = this.shippingQueue[itemId] || 0;
    const inBag = this.inventory[itemId] || 0;
    const total = inBin + inBag;
    const clamped = Math.max(0, Math.min(total, Math.floor(Number(targetShippingQty) || 0)));
    if (clamped > inBin) {
      this.depositItemToShippingBin(itemId, clamped - inBin, parcelShipBonusPct);
    } else if (clamped < inBin) {
      this.withdrawItemFromShippingBin(itemId, inBin - clamped);
    }
    return {
      ok: true,
      inBin: this.shippingQueue[itemId] || 0,
      inBag: this.inventory[itemId] || 0,
    };
  }

  /**
   * Deposits ONLY crops & fish into shipping bin while protecting:
   *  1) Construction/cloning materials (wood, stone, iron_ore, crystal)
   *  2) Quantities needed for incomplete daily quests today!
   */
  depositSafeProduceToShippingBin(parcelShipBonusPct = 0) {
    const reserve = this.getActiveQuestReserveMap();
    let count = 0;
    let estGold = 0;
    let reservedCount = 0;
    const hasBarnBonus = parcelShipBonusPct > 0;
    for (const id of AUTO_SHIP_PRODUCE_IDS) {
      const have = this.inventory[id] || 0;
      if (have <= 0) continue;
      const keep = reserve[id] || 0;
      const shippable = Math.max(0, have - keep);
      if (keep > 0) reservedCount += Math.min(have, keep);
      if (shippable <= 0) continue;
      this.depositItemToShippingBin(id, shippable, parcelShipBonusPct);
      count += shippable;
      estGold += shippable * this.getSellUnitPrice(id) * (hasBarnBonus ? 1 + parcelShipBonusPct : 1);
    }
    return { count, estGold: Math.round(estGold), hasBarnBonus, reservedCount };
  }

  /**
   * Deposits ONLY items that Miyo herself freshly gathered (`events: [{ itemId, count }]`).
   * Never touches player-gathered items, never ships build materials (wood/stone/iron/crystal),
   * and always preserves active daily quest requirements in the bag!
   */
  depositMiyoGatheredToShippingBin(events = [], parcelShipBonusPct = 0) {
    if (!Array.isArray(events) || events.length === 0) {
      return { count: 0, estGold: 0, hasBarnBonus: false };
    }
    const protectedSet = new Set(AUTO_SHIP_PROTECTED_IDS);
    const reserve = this.getActiveQuestReserveMap();
    let count = 0;
    let estGold = 0;
    const hasBarnBonus = parcelShipBonusPct > 0;
    for (const ev of events) {
      const id = ev?.itemId;
      const gathered = Math.max(0, Math.floor(Number(ev?.count) || 0));
      if (!id || gathered <= 0) continue;
      if (protectedSet.has(id) || !SELLABLE_ITEM_IDS.includes(id)) continue;
      const have = this.inventory[id] || 0;
      const keep = reserve[id] || 0;
      const excessInBag = Math.max(0, have - keep);
      const shipQty = Math.min(gathered, excessInBag);
      if (shipQty <= 0) continue;
      this.depositItemToShippingBin(id, shipQty, parcelShipBonusPct);
      count += shipQty;
      estGold += shipQty * this.getSellUnitPrice(id) * (hasBarnBonus ? 1 + parcelShipBonusPct : 1);
    }
    return { count, estGold: Math.round(estGold), hasBarnBonus };
  }

  /**
   * Safe default deposit helper (protects build materials and active daily quest reserves).
   */
  depositAllToShippingBin(parcelShipBonusPct = 0) {
    return this.depositSafeProduceToShippingBin(parcelShipBonusPct);
  }

  getShippingSummary() {
    let totalCount = 0;
    let baseEstGold = 0;
    let barnBonusGold = 0;
    for (const [id, qty] of Object.entries(this.shippingQueue)) {
      if (qty <= 0) continue;
      totalCount += qty;
      const unit = this.getSellUnitPrice(id);
      baseEstGold += qty * unit;
      const barnQty = Math.min(qty, this.shippingBarnBonusByItem[id] || 0);
      if (barnQty > 0) barnBonusGold += barnQty * unit * PARCEL_BARN_SHIPPING_BONUS;
    }
    barnBonusGold = Math.round(barnBonusGold);
    const villageShipPct = this.getVillageBonuses().shippingBonusPct;
    const monumentInfo = this.getGlobalMonumentBonus();
    const monumentShipPct = monumentInfo.pct || 0;
    const villageBonusGold = villageShipPct > 0 ? Math.round(baseEstGold * villageShipPct) : 0;
    const monumentBonusGold = monumentShipPct > 0 ? Math.round(baseEstGold * monumentShipPct) : 0;
    return {
      totalCount,
      estGold: baseEstGold + barnBonusGold + villageBonusGold + monumentBonusGold,
      barnBonusGold,
      villageBonusGold,
      villageShipPct,
      monumentBonusGold,
      monumentShipPct,
      monumentCount: monumentInfo.count,
    };
  }

  settleShippingBinOnSleep(settlementDay = this.currentDay) {
    let totalGold = 0;
    let totalBaseGold = 0;
    let totalBonusGold = 0;
    let barnBonusGoldRaw = 0;
    let totalItems = 0;
    const items = [];
    const breakdown = [];
    for (const [id, qty] of Object.entries(this.shippingQueue)) {
      if (qty <= 0) continue;
      const def = ITEMS[id];
      const baseUnit = def?.sellPrice || 0;
      const multInfo = this.getSellMultiplierInfo(id, settlementDay);
      const unitPrice = this.getSellUnitPrice(id, settlementDay);
      const isFeatured = id === this.featuredItemId;
      const baseTotal = baseUnit * qty;
      const earned = unitPrice * qty;
      const bonusTotal = earned - baseTotal;
      const barnQty = Math.min(qty, this.shippingBarnBonusByItem[id] || 0);
      if (barnQty > 0) barnBonusGoldRaw += barnQty * unitPrice * PARCEL_BARN_SHIPPING_BONUS;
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
        isEventBoost: multInfo.isEventBoost,
        multSource: multInfo.source,
      });
      breakdown.push(`${def?.short || id} ×${qty} (${earned}G)`);
    }
    const barnBonusGold = Math.round(barnBonusGoldRaw);
    const villageShipPct = this.getVillageBonuses().shippingBonusPct;
    const monumentInfo = this.getGlobalMonumentBonus();
    const monumentShipPct = monumentInfo.pct || 0;
    const villageBonusGold = totalGold > 0 && villageShipPct > 0 ? Math.round(totalGold * villageShipPct) : 0;
    const monumentBonusGold = totalGold > 0 && monumentShipPct > 0 ? Math.round(totalGold * monumentShipPct) : 0;
    totalGold += barnBonusGold + villageBonusGold + monumentBonusGold;
    const settledFeaturedId = this.featuredItemId;
    const settledEvent = getCalendarInfo(settlementDay).activeEvent;
    this.shippingQueue = {};
    this.shippingBarnBonusByItem = {};
    if (totalGold > 0) {
      this.gold += totalGold;
      this.stats.totalEarned += totalGold;
      this.stats.totalShipped += totalItems;
    }
    return {
      totalGold,
      totalBaseGold,
      totalBonusGold,
      barnBonusGold,
      villageBonusGold,
      villageShipPct,
      monumentBonusGold,
      monumentShipPct,
      monumentCount: monumentInfo.count,
      totalItems,
      featuredItemId: settledFeaturedId,
      settledEvent,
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
