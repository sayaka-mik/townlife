import { getCalendarInfo } from '../gameplay/calendar.js';

const SAVE_KEY = 'townlife_save_v1';
const SAVE_CODE_PREFIX = 'TL1:';

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToUtf8(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function summarizeSavePayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return {
      seed: 0,
      day: 1,
      calendarLabel: 'Y1 봄 W1',
      gold: 0,
      ownedParcels: 1,
      tileCount: 0,
      miyoCount: 1,
      outpostCount: 0,
      line: '세이브 정보 없음',
    };
  }
  const seed = Number.isFinite(Number(payload.seed)) ? Math.floor(Number(payload.seed)) : 0;
  const day = Math.max(1, Math.floor(Number(payload.dayNight?.day ?? payload.economy?.currentDay ?? 1) || 1));
  const cal = getCalendarInfo(day);
  const gold = Math.max(0, Math.floor(Number(payload.economy?.gold ?? 0) || 0));
  const ownedParcels = Array.isArray(payload.ownedParcels) ? Math.max(1, payload.ownedParcels.length) : 1;
  const tileCount =
    payload.modifiedTiles && typeof payload.modifiedTiles === 'object'
      ? Object.keys(payload.modifiedTiles).length
      : 0;
  const miyoCount = Array.isArray(payload.miyos?.clones)
    ? payload.miyos.clones.length
    : payload.miyo?.joined
      ? 1
      : 1;
  const outpostCount =
    payload.parcelBuildings && typeof payload.parcelBuildings === 'object'
      ? Object.values(payload.parcelBuildings).filter((b) => b?.outpost).length
      : 0;

  return {
    seed,
    day,
    calendarLabel: cal.shortLabel,
    seasonId: cal.seasonId,
    year: cal.year,
    weekOfSeason: cal.weekOfSeason,
    gold,
    ownedParcels,
    tileCount,
    miyoCount,
    outpostCount,
    line: `시드 #${seed} · ${cal.shortLabel} · ${gold.toLocaleString()} G · 영토 ${ownedParcels}/25 · 타일 ${tileCount}칸 · 미요 ${miyoCount}명`,
  };
}

export class SaveSystem {
  load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  save(payload) {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  clear() {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      // Ignore storage error
    }
  }

  exportBundle(payload = null) {
    const data = payload || this.load();
    if (!data || typeof data !== 'object') return null;
    return {
      format: 'townlife_save',
      version: 1,
      exportedAt: new Date().toISOString(),
      data,
    };
  }

  exportJsonText(payload = null) {
    const bundle = this.exportBundle(payload);
    if (!bundle) return '';
    return JSON.stringify(bundle, null, 2);
  }

  encodeSaveCode(payload = null) {
    const bundle = this.exportBundle(payload);
    if (!bundle) return '';
    return SAVE_CODE_PREFIX + utf8ToBase64(JSON.stringify(bundle));
  }

  parseAndValidateImport(rawText) {
    const text = String(rawText || '').trim();
    if (!text) {
      return { ok: false, reason: '세이브 파일 또는 코드가 비어 있습니다.' };
    }
    let jsonText = text;
    if (text.startsWith(SAVE_CODE_PREFIX)) {
      try {
        jsonText = base64ToUtf8(text.slice(SAVE_CODE_PREFIX.length));
      } catch {
        return { ok: false, reason: '세이브 코드(TL1:) 디코딩에 실패했습니다. 전체 문자가 복사되었는지 확인하세요.' };
      }
    }
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      return { ok: false, reason: '올바른 JSON 또는 TL1 세이브 코드 형식이 아닙니다.' };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, reason: '세이브 데이터 구조가 손상되었습니다.' };
    }

    let data = parsed;
    if (parsed.format === 'townlife_save') {
      if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
        return { ok: false, reason: 'townlife_save 묶음 안에 실제 세이브 데이터가 없습니다.' };
      }
      data = parsed.data;
    }

    const hasSeed = Number.isFinite(Number(data.seed)) && Number(data.seed) > 0;
    const hasEconomy = data.economy && typeof data.economy === 'object' && !Array.isArray(data.economy);
    const hasParcels = Array.isArray(data.ownedParcels);
    if (!hasSeed && !hasEconomy && !hasParcels) {
      return { ok: false, reason: 'TownLife 세이브 항목(seed / economy / ownedParcels)을 찾을 수 없습니다.' };
    }
    if (data.economy !== undefined && (!data.economy || typeof data.economy !== 'object' || Array.isArray(data.economy))) {
      return { ok: false, reason: 'economy 데이터가 올바르지 않습니다.' };
    }
    if (data.ownedParcels !== undefined && !Array.isArray(data.ownedParcels)) {
      return { ok: false, reason: 'ownedParcels 데이터가 올바르지 않습니다.' };
    }
    if (
      data.modifiedTiles !== undefined &&
      (!data.modifiedTiles || typeof data.modifiedTiles !== 'object' || Array.isArray(data.modifiedTiles))
    ) {
      return { ok: false, reason: 'modifiedTiles 데이터가 올바르지 않습니다.' };
    }

    return {
      ok: true,
      data,
      summary: summarizeSavePayload(data),
    };
  }

  importPayload(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    return this.save(data);
  }
}
