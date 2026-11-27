/**
 * 存档（现金 / 路线进度 / 车辆 / 改装 / 最佳成绩 / 分享名字）
 * ------------------------------------------------------------------
 * 全部存 localStorage，并交给公共 SDK 的 shield 做校验和 + 数值上限守护：
 *   - 存档被手改成天文数字 → SDK 上报 tamper 事件，本地也会夹回合法范围；
 *   - 没有 SDK（文件缺失）时自动降级为纯 localStorage，不崩。
 */

import { LEVEL_COUNT } from "../../config/levels.js";

const KEY = "tmr.save.v1";
const BIKE_IDS = ["commuter", "sport", "superbike", "hyper", "concept"];

const DEFAULT_STATE = {
  v: 1,
  cash: 0,
  bestLevel: 1, // 已解锁到第几路线
  lastLevel: 1,
  cleared: {}, // { [levelId]: { time: 用时秒, perfect: bool } }
  bike: "commuter",
  bikes: ["commuter"],
  upgrades: { engine: 0, grip: 0, armor: 0, nitro: 0 },
  totalDistance: 0, // 累计里程（米）
  totalRuns: 0,
  totalWins: 0,
  totalWrecks: 0,
  totalNearMiss: 0,
  topSpeed: 0, // 历史最高时速 km/h
  quickBest: 0, // 无尽冲刺最远距离（米）
  sound: true,
  name: "",
  seenHowto: false
};

function clampInt(v, min, max, def) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export class SaveStore {
  constructor(config) {
    this.config = config || {};
    this.state = this._clone(DEFAULT_STATE);
    this.sdk = null;
  }

  _clone(o) {
    return JSON.parse(JSON.stringify(o));
  }

  bindSDK(sdk) {
    this.sdk = sdk || null;
  }

  load() {
    let raw = null;
    try {
      raw = localStorage.getItem(KEY);
    } catch (e) {
      raw = null;
    }
    let data = null;
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch (e) {
        data = null;
      }
    }
    if (data && typeof data === "object") {
      const s = this.state;
      const MAXD = 1e8;
      s.cash = clampInt(data.cash, 0, 1e9, 0);
      s.bestLevel = clampInt(data.bestLevel, 1, LEVEL_COUNT, 1);
      s.lastLevel = clampInt(data.lastLevel, 1, LEVEL_COUNT, 1);
      s.totalDistance = clampInt(data.totalDistance, 0, MAXD, 0);
      s.totalRuns = clampInt(data.totalRuns, 0, 1e7, 0);
      s.totalWins = clampInt(data.totalWins, 0, 1e6, 0);
      s.totalWrecks = clampInt(data.totalWrecks, 0, 1e7, 0);
      s.totalNearMiss = clampInt(data.totalNearMiss, 0, 1e8, 0);
      s.topSpeed = clampInt(data.topSpeed, 0, 600, 0);
      s.quickBest = clampInt(data.quickBest, 0, MAXD, 0);
      s.sound = data.sound !== false;
      s.seenHowto = !!data.seenHowto;
      s.name = typeof data.name === "string" ? data.name.slice(0, 18) : "";

      if (data.upgrades && typeof data.upgrades === "object") {
        s.upgrades.engine = clampInt(data.upgrades.engine, 0, 5, 0);
        s.upgrades.grip = clampInt(data.upgrades.grip, 0, 5, 0);
        s.upgrades.armor = clampInt(data.upgrades.armor, 0, 4, 0);
        s.upgrades.nitro = clampInt(data.upgrades.nitro, 0, 4, 0);
      }
      if (Array.isArray(data.bikes)) {
        s.bikes = ["commuter"].concat(
          data.bikes.filter((b) => BIKE_IDS.includes(b) && b !== "commuter")
        );
      }
      if (!s.bikes.includes(s.bike)) s.bike = "commuter";
      if (BIKE_IDS.includes(data.bike) && s.bikes.includes(data.bike)) s.bike = data.bike;

      if (data.cleared && typeof data.cleared === "object") {
        for (const k of Object.keys(data.cleared)) {
          const id = clampInt(k, 1, LEVEL_COUNT, 0);
          const rec = data.cleared[k];
          if (!id || !rec || typeof rec !== "object") continue;
          const time = Number(rec.time);
          if (!Number.isFinite(time) || time <= 0 || time > 7200) continue;
          s.cleared[id] = { time: Math.round(time), perfect: !!rec.perfect };
        }
      }
      // SDK 存档校验（被改过会触发 tamper 埋点）
      if (this.sdk && this.sdk.shield) {
        try {
          this.sdk.shield.verify(data, KEY);
        } catch (e) {
          /* ignore */
        }
      }
    }
    return this.state;
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.state));
      if (this.sdk && this.sdk.shield) this.sdk.shield.save(this.state, KEY);
    } catch (e) {
      /* 隐私模式 / file:// 下可能失败，忽略 */
    }
    return this.state;
  }

  reset() {
    this.state = this._clone(DEFAULT_STATE);
    this.save();
    return this.state;
  }

  /* ------------------------------ 数值 ------------------------------ */
  addCash(n) {
    this.state.cash = Math.max(0, Math.min(1e9, this.state.cash + (n | 0)));
    return this.state.cash;
  }

  spend(n) {
    n = n | 0;
    if (this.state.cash < n) return false;
    this.state.cash -= n;
    this.save();
    return true;
  }

  unlockLevel(level) {
    if (level > this.state.bestLevel) {
      this.state.bestLevel = Math.min(LEVEL_COUNT, level);
      this.save();
      return true;
    }
    return false;
  }

  /** 记录通关用时；返回是否刷新了该路线的个人最佳 */
  recordClear(level, timeSec, perfect) {
    const prev = this.state.cleared[level];
    const t = Math.max(1, Math.round(timeSec));
    let isNewBest = false;
    if (!prev || t < prev.time) {
      this.state.cleared[level] = { time: t, perfect: perfect || (prev && prev.perfect) };
      isNewBest = true;
    } else if (perfect && !prev.perfect) {
      this.state.cleared[level].perfect = true;
    }
    this.state.totalWins++;
    this.save();
    return isNewBest;
  }

  bestTime(level) {
    const rec = this.state.cleared[level];
    return rec ? rec.time : 0;
  }

  isCleared(level) {
    return !!this.state.cleared[level];
  }

  clearedCount() {
    return Object.keys(this.state.cleared).length;
  }

  setQuickBest(distance) {
    if (distance > this.state.quickBest) {
      this.state.quickBest = distance;
      this.save();
      return true;
    }
    return false;
  }

  /** 刷新历史最高时速（km/h） */
  setTopSpeed(kmh) {
    if (kmh > this.state.topSpeed) {
      this.state.topSpeed = Math.round(kmh);
      return true;
    }
    return false;
  }

  addDistance(meters) {
    this.state.totalDistance = Math.min(1e8, this.state.totalDistance + Math.max(0, Math.round(meters)));
  }

  buyBike(id) {
    if (!BIKE_IDS.includes(id) || this.state.bikes.includes(id)) return false;
    this.state.bikes.push(id);
    this.state.bike = id;
    this.save();
    return true;
  }

  equipBike(id) {
    if (!this.state.bikes.includes(id)) return false;
    this.state.bike = id;
    this.save();
    return true;
  }

  upgrade(type) {
    if (!this.state.upgrades.hasOwnProperty(type)) return false;
    this.state.upgrades[type] = clampInt(this.state.upgrades[type] + 1, 0, 5, 0);
    this.save();
    return true;
  }
}

export default SaveStore;
