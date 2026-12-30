import * as THREE from 'three';
import { getCalendarInfo } from '../gameplay/calendar.js';

const DAY_DURATION_SECONDS = 660; // 11 real minutes = 24h in-game day
const MORNING_TIME = 0.33; // ~07:55 crisp morning after sleeping

const SKY_KEYFRAMES = [
  {
    t: 0.0,
    zenith: 0x070d1e,
    mid: 0x101c38,
    horizon: 0x182744,
    sunGlow: 0x7da4db,
    fog: 0x16243d,
    sunColor: 0x9ac0f2,
    sunIntensity: 0.6,
    hemiSky: 0x344e7d,
    hemiGround: 0x1d2433,
    hemiIntensity: 0.56,
    ambientColor: 0x2c3e5e,
    ambientIntensity: 0.44,
    nightFactor: 1.0,
  },
  {
    t: 0.21,
    zenith: 0x0b1530,
    mid: 0x1a2a4c,
    horizon: 0x383a58,
    sunGlow: 0xffa06b,
    fog: 0x29324b,
    sunColor: 0xffb380,
    sunIntensity: 0.48,
    hemiSky: 0x455880,
    hemiGround: 0x24262e,
    hemiIntensity: 0.48,
    ambientColor: 0x353e54,
    ambientIntensity: 0.36,
    nightFactor: 0.85,
  },
  {
    t: 0.27,
    zenith: 0x27579c,
    mid: 0x6f8ec4,
    horizon: 0xf4b68c,
    sunGlow: 0xffcf87,
    fog: 0xd9b8a3,
    sunColor: 0xffd09b,
    sunIntensity: 1.18,
    hemiSky: 0xc2d4f0,
    hemiGround: 0x5c4f44,
    hemiIntensity: 0.74,
    ambientColor: 0x9995a8,
    ambientIntensity: 0.44,
    nightFactor: 0.2,
  },
  {
    t: 0.35,
    zenith: 0x1e60bf,
    mid: 0x569ee8,
    horizon: 0xb2d8f3,
    sunGlow: 0xfff0cc,
    fog: 0xb8daf2,
    sunColor: 0xfff2d8,
    sunIntensity: 1.72,
    hemiSky: 0xadd8fa,
    hemiGround: 0x5a6d4e,
    hemiIntensity: 0.84,
    ambientColor: 0x92aec8,
    ambientIntensity: 0.46,
    nightFactor: 0.0,
  },
  {
    t: 0.55,
    zenith: 0x1b59b8,
    mid: 0x529ae6,
    horizon: 0xb6dcf6,
    sunGlow: 0xfff2d2,
    fog: 0xbadaf2,
    sunColor: 0xfff4da,
    sunIntensity: 1.82,
    hemiSky: 0xb4dcf9,
    hemiGround: 0x5f7252,
    hemiIntensity: 0.88,
    ambientColor: 0x96b2cc,
    ambientIntensity: 0.48,
    nightFactor: 0.0,
  },
  {
    t: 0.72,
    zenith: 0x265496,
    mid: 0x6c8dbf,
    horizon: 0xf0be8c,
    sunGlow: 0xffc87a,
    fog: 0xdcbca0,
    sunColor: 0xffc985,
    sunIntensity: 1.38,
    hemiSky: 0xc9cde3,
    hemiGround: 0x5e5243,
    hemiIntensity: 0.72,
    ambientColor: 0xa0918c,
    ambientIntensity: 0.44,
    nightFactor: 0.12,
  },
  {
    t: 0.78,
    zenith: 0x1d2b57,
    mid: 0x63486e,
    horizon: 0xe6845e,
    sunGlow: 0xff8c52,
    fog: 0x8c6368,
    sunColor: 0xff8c59,
    sunIntensity: 0.88,
    hemiSky: 0x8b6e8f,
    hemiGround: 0x3b3136,
    hemiIntensity: 0.54,
    ambientColor: 0x5e4d63,
    ambientIntensity: 0.38,
    nightFactor: 0.58,
  },
  {
    t: 0.85,
    zenith: 0x0a1226,
    mid: 0x162444,
    horizon: 0x253352,
    sunGlow: 0x8aaee0,
    fog: 0x1c2b48,
    sunColor: 0x9ac0f2,
    sunIntensity: 0.62,
    hemiSky: 0x3a5687,
    hemiGround: 0x202736,
    hemiIntensity: 0.58,
    ambientColor: 0x304263,
    ambientIntensity: 0.45,
    nightFactor: 0.96,
  },
  {
    t: 1.0,
    zenith: 0x070d1e,
    mid: 0x101c38,
    horizon: 0x182744,
    sunGlow: 0x7da4db,
    fog: 0x16243d,
    sunColor: 0x9ac0f2,
    sunIntensity: 0.6,
    hemiSky: 0x344e7d,
    hemiGround: 0x1d2433,
    hemiIntensity: 0.56,
    ambientColor: 0x2c3e5e,
    ambientIntensity: 0.44,
    nightFactor: 1.0,
  },
];

const PARSED_KEYS = SKY_KEYFRAMES.map((k) => ({
  t: k.t,
  zenith: new THREE.Color(k.zenith),
  mid: new THREE.Color(k.mid),
  horizon: new THREE.Color(k.horizon),
  sunGlow: new THREE.Color(k.sunGlow),
  fog: new THREE.Color(k.fog),
  sunColor: new THREE.Color(k.sunColor),
  sunIntensity: k.sunIntensity,
  hemiSky: new THREE.Color(k.hemiSky),
  hemiGround: new THREE.Color(k.hemiGround),
  hemiIntensity: k.hemiIntensity,
  ambientColor: new THREE.Color(k.ambientColor),
  ambientIntensity: k.ambientIntensity,
  nightFactor: k.nightFactor,
}));

export class DayNightCycle {
  constructor(deps = {}) {
    this.scene = deps.scene;
    this.skyDome = deps.skyDome;
    this.sunLight = deps.sunLight;
    this.hemiLight = deps.hemiLight;
    this.ambientLight = deps.ambientLight;
    this.townPointLight = deps.townPointLight || null;
    this.onNightFactorChange = deps.onNightFactorChange || null;
    this.onSeasonChange = deps.onSeasonChange || null;
    this.onNewDay = deps.onNewDay || null;
    this.onMiddayTick = deps.onMiddayTick || null;

    this.day = 1;
    this.timeOfDay = MORNING_TIME;
    this.timeScale = 1.0;
    this.nightFactor = 0;
    this.middayTriggeredForDay = 0;
    this._lastSeasonId = null;

    this.sunOffset = new THREE.Vector3(60, 95, 48);
    this._dirTmp = new THREE.Vector3();
    this._colorTmp = new THREE.Color();
    this._seasonTmp = new THREE.Color();
  }

  loadState(saved) {
    if (saved && Number.isFinite(saved.day) && saved.day >= 1) {
      this.day = Math.floor(saved.day);
    } else {
      this.day = 1;
    }
    if (saved && Number.isFinite(saved.timeOfDay)) {
      this.timeOfDay = ((saved.timeOfDay % 1) + 1) % 1;
    } else {
      this.timeOfDay = MORNING_TIME;
    }
    this.middayTriggeredForDay = this.timeOfDay >= 0.55 ? this.day : 0;
    this.applyVisuals();
  }

  serialize() {
    const cal = getCalendarInfo(this.day);
    return {
      day: this.day,
      timeOfDay: Number(this.timeOfDay.toFixed(4)),
      calendar: {
        year: cal.year,
        seasonId: cal.seasonId,
        weekOfSeason: cal.weekOfSeason,
      },
    };
  }

  reset() {
    this.day = 1;
    this.timeOfDay = MORNING_TIME;
    this.middayTriggeredForDay = 0;
    this.applyVisuals();
  }

  sleepToNextMorning() {
    this.day += 1;
    this.timeOfDay = MORNING_TIME;
    this.middayTriggeredForDay = 0;
    this.applyVisuals();
    if (this.onNewDay) this.onNewDay(this.day, 'sleep');
    return this.day;
  }

  setTimeOfDay(t) {
    this.timeOfDay = ((t % 1) + 1) % 1;
    this.applyVisuals();
  }

  update(dt) {
    if (dt <= 0) return;
    this.timeOfDay += (dt * this.timeScale) / DAY_DURATION_SECONDS;
    if (this.timeOfDay >= 1.0) {
      this.timeOfDay -= Math.floor(this.timeOfDay);
      this.day += 1;
      this.middayTriggeredForDay = 0;
      if (this.onNewDay) this.onNewDay(this.day, 'natural');
    }
    if (this.timeOfDay >= 0.55 && this.middayTriggeredForDay !== this.day) {
      this.middayTriggeredForDay = this.day;
      if (this.onMiddayTick) this.onMiddayTick(this.day);
    }
    this.applyVisuals();
  }

  getPhaseInfo() {
    const t = this.timeOfDay;
    const totalMinutes = Math.floor(t * 24 * 60);
    const hours = Math.floor(totalMinutes / 60) % 24;
    const mins = totalMinutes % 60;
    const clockStr = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;

    let phase = 'day';
    let label = '낮';
    let icon = '☀';
    if (t >= 0.22 && t < 0.31) {
      phase = 'dawn';
      label = '새벽';
      icon = '☼';
    } else if (t >= 0.31 && t < 0.72) {
      phase = 'day';
      label = '낮';
      icon = '☀';
    } else if (t >= 0.72 && t < 0.83) {
      phase = 'dusk';
      label = '석양';
      icon = '◐';
    } else {
      phase = 'night';
      label = '밤';
      icon = '☾';
    }

    const cal = getCalendarInfo(this.day);
    return {
      day: this.day,
      calendar: cal,
      timeOfDay: t,
      clockStr,
      phase,
      label,
      icon,
      isNight: phase === 'night',
      nightFactor: this.nightFactor,
    };
  }

  applyVisuals() {
    const t = this.timeOfDay;
    let a = PARSED_KEYS[0];
    let b = PARSED_KEYS[PARSED_KEYS.length - 1];
    for (let i = 0; i < PARSED_KEYS.length - 1; i++) {
      if (t >= PARSED_KEYS[i].t && t <= PARSED_KEYS[i + 1].t) {
        a = PARSED_KEYS[i];
        b = PARSED_KEYS[i + 1];
        break;
      }
    }
    const span = Math.max(0.0001, b.t - a.t);
    const rawU = (t - a.t) / span;
    const u = rawU * rawU * (3 - 2 * rawU);

    this.nightFactor = a.nightFactor + (b.nightFactor - a.nightFactor) * u;

    const sunAngle = (t - 0.25) * Math.PI * 2;
    const sunElev = Math.sin(sunAngle);
    const sunHoriz = Math.cos(sunAngle);

    const useMoon = sunElev < 0.08;
    const lightX = useMoon ? -sunHoriz * 72 : sunHoriz * 88;
    const lightY = useMoon
      ? Math.max(38, Math.abs(sunElev) * 84 + 26)
      : Math.max(24, sunElev * 98 + 12);
    const lightZ = useMoon ? -44 : 46;
    this.sunOffset.set(lightX, lightY, lightZ);

    this._dirTmp.set(sunHoriz, Math.max(-0.18, sunElev), 0.36).normalize();

    const cal = getCalendarInfo(this.day);
    const sDef = cal.season;
    const seasonMix = sDef.id === 'autumn' ? 0.34 : sDef.id === 'winter' ? 0.42 : sDef.id === 'summer' ? 0.16 : 0.14;
    if (this._lastSeasonId !== sDef.id) {
      this._lastSeasonId = sDef.id;
      if (this.onSeasonChange) this.onSeasonChange(sDef, cal);
    }

    if (this.skyDome?.material?.uniforms) {
      const uni = this.skyDome.material.uniforms;
      uni.uZenith.value.copy(a.zenith).lerp(b.zenith, u);
      uni.uMid.value.copy(a.mid).lerp(b.mid, u);
      uni.uHorizon.value.copy(a.horizon).lerp(b.horizon, u);
      if (this.nightFactor < 0.55) {
        this._seasonTmp.setHex(sDef.skyHorizonTint);
        uni.uHorizon.value.lerp(this._seasonTmp, seasonMix * (1 - this.nightFactor));
      }
      uni.uSunGlow.value.copy(a.sunGlow).lerp(b.sunGlow, u);
      uni.uSunDir.value.copy(this._dirTmp);
      if (uni.uNightFactor) uni.uNightFactor.value = this.nightFactor;
    }

    this._colorTmp.copy(a.fog).lerp(b.fog, u);
    if (this.nightFactor < 0.6) {
      this._seasonTmp.setHex(sDef.fogTint);
      this._colorTmp.lerp(this._seasonTmp, seasonMix * (1 - this.nightFactor));
    }
    if (this.scene?.fog) this.scene.fog.color.copy(this._colorTmp);
    if (this.scene?.background && this.scene.background.isColor) {
      this.scene.background.copy(this._colorTmp);
    }

    if (this.sunLight) {
      this.sunLight.color.copy(a.sunColor).lerp(b.sunColor, u);
      if (this.nightFactor < 0.5) {
        this._seasonTmp.setHex(sDef.sunTint);
        this.sunLight.color.lerp(this._seasonTmp, seasonMix * (1 - this.nightFactor));
      }
      this.sunLight.intensity = a.sunIntensity + (b.sunIntensity - a.sunIntensity) * u;
    }
    if (this.hemiLight) {
      this.hemiLight.color.copy(a.hemiSky).lerp(b.hemiSky, u);
      this.hemiLight.groundColor.copy(a.hemiGround).lerp(b.hemiGround, u);
      if (this.nightFactor < 0.5) {
        this._seasonTmp.setHex(sDef.hemiSkyTint);
        this.hemiLight.color.lerp(this._seasonTmp, seasonMix * 0.8 * (1 - this.nightFactor));
        this._seasonTmp.setHex(sDef.hemiGroundTint);
        this.hemiLight.groundColor.lerp(this._seasonTmp, seasonMix * 0.85 * (1 - this.nightFactor));
      }
      this.hemiLight.intensity = a.hemiIntensity + (b.hemiIntensity - a.hemiIntensity) * u;
    }
    if (this.ambientLight) {
      this.ambientLight.color.copy(a.ambientColor).lerp(b.ambientColor, u);
      this.ambientLight.intensity = a.ambientIntensity + (b.ambientIntensity - a.ambientIntensity) * u;
    }

    if (this.townPointLight) {
      const glow = Math.max(0, (this.nightFactor - 0.18) / 0.82);
      this.townPointLight.intensity = glow * 3.8;
      this.townPointLight.visible = glow > 0.02;
    }

    if (this.onNightFactorChange) {
      this.onNightFactorChange(this.nightFactor);
    }
  }
}
