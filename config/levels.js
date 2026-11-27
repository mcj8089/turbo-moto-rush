/**
 * TURBO MOTO RUSH · 16 关布局
 * ------------------------------------------------------------------
 * 每关字段：
 *   id / nameKey     —— 关卡号与文案 key
 *   theme            —— 场景主题（见 game.config.js themes）
 *   weather          —— clear | night | rain | storm | fog | neon
 *   distance         —— 目标里程（米）
 *   timeLimit        —— 限时（秒）；跑完即过关，剩余时间换现金
 *   goal             —— distance（限时跑完）| position（抢名次）| boss（打 BOSS）
 *   topN             —— goal=position 时要求的名次
 *   traffic          —— 同时在屏的社会车辆数
 *   trafficMix       —— 车流构成权重（覆盖 game.config.traffic）
 *   rivals           —— 对手数量；rivalTier 用哪一档 AI
 *   boss             —— BOSS 序号（0-3），非 BOSS 关为 null
 *   curve            —— 弯道生成参数 amp（幅度）/ freq（密度）/ seed（固定种子）
 *   coinMul          —— 金币密度倍率
 *   reward           —— 过关保底现金
 *   stars            —— 难度 1-5
 *   hintKey          —— 关卡开场提示文案
 */

export const LEVELS = [
  {
    id: 1, nameKey: "level_1_name", theme: "coast", weather: "clear",
    distance: 2600, timeLimit: 96, goal: "distance",
    traffic: 8, trafficMix: { sedan: 70, suv: 22, van: 8 }, rivals: 0, boss: null,
    curve: { amp: 0.55, freq: 0.9, seed: 11 }, coinMul: 1.3, reward: 260, stars: 1,
    hintKey: "level_1_hint"
  },
  {
    id: 2, nameKey: "level_2_name", theme: "coast", weather: "clear",
    distance: 3200, timeLimit: 104, goal: "distance",
    traffic: 12, trafficMix: { sedan: 60, suv: 24, van: 10, truck: 6 }, rivals: 0, boss: null,
    curve: { amp: 0.72, freq: 1.0, seed: 23 }, coinMul: 1.2, reward: 300, stars: 1,
    hintKey: "level_2_hint"
  },
  {
    id: 3, nameKey: "level_3_name", theme: "city", weather: "night",
    distance: 3600, timeLimit: 108, goal: "distance",
    traffic: 15, trafficMix: { sedan: 58, suv: 20, van: 12, truck: 10 }, rivals: 2, rivalTier: 0,
    boss: null, curve: { amp: 0.85, freq: 1.15, seed: 31 }, coinMul: 1.1, reward: 340, stars: 2,
    hintKey: "level_3_hint"
  },
  {
    id: 4, nameKey: "level_4_name", theme: "city", weather: "night",
    distance: 4000, timeLimit: 120, goal: "boss", boss: 0,
    traffic: 13, trafficMix: { sedan: 55, suv: 22, van: 13, truck: 10 }, rivals: 0,
    curve: { amp: 0.7, freq: 1.0, seed: 47 }, coinMul: 1.2, reward: 520, stars: 2,
    hintKey: "level_4_hint"
  },
  {
    id: 5, nameKey: "level_5_name", theme: "desert", weather: "clear",
    distance: 4400, timeLimit: 118, goal: "position", topN: 3,
    traffic: 10, trafficMix: { sedan: 52, suv: 26, truck: 14, bus: 8 }, rivals: 4, rivalTier: 1,
    boss: null, curve: { amp: 0.95, freq: 1.2, seed: 53 }, coinMul: 1.15, reward: 480, stars: 3,
    hintKey: "level_5_hint"
  },
  {
    id: 6, nameKey: "level_6_name", theme: "desert", weather: "storm",
    distance: 4800, timeLimit: 126, goal: "distance",
    traffic: 16, trafficMix: { sedan: 48, suv: 24, van: 14, truck: 14 }, rivals: 0, boss: null,
    curve: { amp: 1.05, freq: 1.3, seed: 61 }, coinMul: 1.0, reward: 520, stars: 3,
    hintKey: "level_6_hint"
  },
  {
    id: 7, nameKey: "level_7_name", theme: "alpine", weather: "fog",
    distance: 5000, timeLimit: 128, goal: "distance",
    traffic: 14, trafficMix: { sedan: 46, suv: 28, van: 12, truck: 14 }, rivals: 3, rivalTier: 2,
    boss: null, curve: { amp: 1.2, freq: 1.45, seed: 71 }, coinMul: 1.2, reward: 560, stars: 3,
    hintKey: "level_7_hint"
  },
  {
    id: 8, nameKey: "level_8_name", theme: "dock", weather: "dusk",
    distance: 5200, timeLimit: 132, goal: "boss", boss: 1,
    traffic: 15, trafficMix: { sedan: 40, van: 22, truck: 28, bus: 10 }, rivals: 0,
    curve: { amp: 0.9, freq: 1.15, seed: 83 }, coinMul: 1.1, reward: 700, stars: 4,
    hintKey: "level_8_hint"
  },
  {
    id: 9, nameKey: "level_9_name", theme: "rain", weather: "rain",
    distance: 5600, timeLimit: 132, goal: "distance",
    traffic: 18, trafficMix: { sedan: 52, suv: 22, van: 14, truck: 12 }, rivals: 0, boss: null,
    curve: { amp: 1.0, freq: 1.25, seed: 97 }, coinMul: 1.15, reward: 620, stars: 4,
    hintKey: "level_9_hint"
  },
  {
    id: 10, nameKey: "level_10_name", theme: "rain", weather: "rain",
    distance: 5800, timeLimit: 134, goal: "position", topN: 3,
    traffic: 16, trafficMix: { sedan: 48, suv: 24, van: 14, truck: 14 }, rivals: 5, rivalTier: 2,
    boss: null, curve: { amp: 1.08, freq: 1.3, seed: 103 }, coinMul: 1.1, reward: 680, stars: 4,
    hintKey: "level_10_hint"
  },
  {
    id: 11, nameKey: "level_11_name", theme: "canyon", weather: "sunset",
    distance: 6000, timeLimit: 134, goal: "distance",
    traffic: 17, trafficMix: { sedan: 44, suv: 26, truck: 20, bus: 10 }, rivals: 3, rivalTier: 3,
    boss: null, curve: { amp: 1.3, freq: 1.5, seed: 113 }, coinMul: 1.2, reward: 720, stars: 4,
    hintKey: "level_11_hint"
  },
  {
    id: 12, nameKey: "level_12_name", theme: "canyon", weather: "sunset",
    distance: 6200, timeLimit: 142, goal: "boss", boss: 2,
    traffic: 15, trafficMix: { sedan: 42, suv: 24, van: 14, truck: 20 }, rivals: 0,
    curve: { amp: 1.18, freq: 1.4, seed: 127 }, coinMul: 1.1, reward: 860, stars: 5,
    hintKey: "level_12_hint"
  },
  {
    id: 13, nameKey: "level_13_name", theme: "neon", weather: "neon",
    distance: 6400, timeLimit: 140, goal: "distance",
    traffic: 19, trafficMix: { sedan: 46, suv: 22, van: 14, truck: 10, bus: 8 }, rivals: 0,
    boss: null, curve: { amp: 1.25, freq: 1.55, seed: 139 }, coinMul: 1.25, reward: 780, stars: 5,
    hintKey: "level_13_hint"
  },
  {
    id: 14, nameKey: "level_14_name", theme: "neon", weather: "neon",
    distance: 6600, timeLimit: 142, goal: "position", topN: 2,
    traffic: 18, trafficMix: { sedan: 44, suv: 24, van: 16, truck: 16 }, rivals: 5, rivalTier: 4,
    boss: null, curve: { amp: 1.3, freq: 1.6, seed: 149 }, coinMul: 1.15, reward: 840, stars: 5,
    hintKey: "level_14_hint"
  },
  {
    id: 15, nameKey: "level_15_name", theme: "alpine", weather: "clear",
    distance: 6800, timeLimit: 146, goal: "distance",
    traffic: 20, trafficMix: { sedan: 40, suv: 26, van: 12, truck: 14, bus: 8 }, rivals: 4, rivalTier: 3,
    boss: null, curve: { amp: 1.42, freq: 1.7, seed: 163 }, coinMul: 1.2, reward: 900, stars: 5,
    hintKey: "level_15_hint"
  },
  {
    id: 16, nameKey: "level_16_name", theme: "neon", weather: "neon",
    distance: 7200, timeLimit: 160, goal: "boss", boss: 3,
    traffic: 18, trafficMix: { sedan: 42, suv: 22, van: 16, truck: 20 }, rivals: 2, rivalTier: 4,
    curve: { amp: 1.35, freq: 1.65, seed: 179 }, coinMul: 1.3, reward: 1400, stars: 5,
    hintKey: "level_16_hint"
  }
];

/** 无尽冲刺（Quick Race）：难度分档 */
export const ENDLESS_THEMES = ["coast", "city", "desert", "alpine", "rain", "dock", "canyon", "neon"];

/** 关卡解锁 / 选择界面用的静态数据 */
export const LEVEL_COUNT = LEVELS.length;

export function getLevel(id) {
  return LEVELS.find((l) => l.id === id) || LEVELS[0];
}

export default LEVELS;
