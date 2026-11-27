/**
 * TURBO MOTO RUSH · 全局数值配置
 * ------------------------------------------------------------------
 * 只放「可调参数」，不放逻辑。改手感 / 难度 / 经济 / 配色都只动这一个文件。
 *   meta      —— 游戏标识
 *   camera    —— 追尾相机（视野随速度拉伸、震屏）
 *   physics   —— 摩托物理（功率曲线、风阻、侧倾、抓地、重力）
 *   road      —— 道路几何（车道宽、路肩、护栏、弯道生成）
 *   nitro     —— 氮气（容量、消耗、倍率、拾取补充）
 *   damage    —— 碰撞伤害（相对速度 → 伤害、生命数、摔倒惩罚）
 *   economy   —— 经济（金币、近失连击、过关奖励、商店升级价格）
 *   world     —— 世界（雾、太阳、天气）
 *   themes    —— 16 关的场景主题配色
 *   bikes     —— 5 台摩托（解锁条件 + 性能差异）
 *   traffic   —— 车流（轿车 / SUV / 卡车 / 巴士 的质量、速度、体型）
 *   rivals    —— AI 对手摩托（速度曲线、侵略性）
 *   bosses    —— 4 个 BOSS 关的巨型装甲货车数值
 *   pickups   —— 路面拾取物（金币 / 氮气 / 维修包）
 *   modes     —— 模式参数（关卡目标 / 无尽冲刺缩放）
 */

export const GAME_CONFIG = {
  meta: {
    id: "turbo-moto-rush",
    title: "Turbo Moto Rush",
    titleZh: "狂飙摩托",
    version: "1.0.0"
  },

  /* ============================ 相机 ============================ */
  camera: {
    fov: 68, // 基础视野
    fovSpeedAdd: 16, // 满速时额外视野（速度感）
    near: 0.15,
    far: 620,
    back: 8.2, // 相机在骑手后方距离
    height: 3.15,
    lookAhead: 14, // 注视点前移
    steerFollow: 0.055, // 横向跟随（越大越贴车）
    speedFollow: 9.0,
    shakeDecay: 6.5,
    shakeMax: 0.55,
    nitroFovAdd: 7
  },

  /* ============================ 物理 ============================ */
  // 速度单位一律 m/s，UI 显示 km/h（x3.6）
  physics: {
    gravity: -9.81,
    baseTopSpeed: 62, // ≈223 km/h（新手车基准，车库存覆盖）
    accelTime: 6.4, // 0→topSpeed 大致秒数（基础车）
    dragCoef: 0.00052, // 平方风阻（越小极速越高）
    rollResist: 1.15, // 滚动阻力 m/s^2
    brakeDecel: 26, // 捏闸减速 m/s^2
    engineBrake: 4.2,
    steerRate: 11.6, // 横向 m/s 上限系数（满抓地时）
    steerGrip: 0.72, // 转向响应一阶滤波
    leanMax: 0.52, // 侧倾角（弧度，视觉 + 判定）
    leanFollow: 7.4,
    offroadDrag: 9.5, // 压路肩的额外减速
    offroadShake: 0.18,
    slipAngleFail: 1.0, // 超过此横向速度比 → 打滑摔车
    minSteerSpeed: 3.0, // 低于此速度转向几乎无效（推车）
    boostGripLoss: 0.12
  },

  /* ============================ 道路 ============================ */
  road: {
    lanes: 4,
    laneWidth: 3.7, // = halfWidth * 2 / lanes，仅作说明
    halfWidth: 7.4, // 可行车区域（超出算路肩）
    shoulder: 2.6,
    barrier: 10.4, // 护栏位置（撞上判定）
    // 峰值曲率（弧度/米）：0.0034 ≈ 半径 294 m，配 401 km/h 的离心还能控住。
    // 关卡 curve.amp 再乘一遍，所以第 16 关（amp 1.42）最紧约 207 m 半径。
    maxCurve: 0.0034,
    tunnelChance: 0.12
  },

  /* ============================ 氮气 ============================ */
  nitro: {
    capacity: 100,
    startFill: 40,
    drainRate: 34, // 每秒消耗
    regenRate: 3.2, // 缓慢自回
    multiplier: 1.42, // 极速倍率
    accelMultiplier: 1.55,
    pickupFill: 28,
    minUseSpeed: 8, // 低于此速度按氮气不给力
    comboBonusFill: 6 // 每次连击额外回充
  },

  /* ============================ 伤害 / 生命 ============================ */
  damage: {
    maxHealth: 100,
    // 伤害 = (相对速度差 - 阈值) × 系数 × 质量比
    relSpeedThreshold: 4,
    perSpeedDamage: 2.6,
    massPower: 0.75,
    grazeDamage: 5, // 蹭到护栏
    sideDamageScale: 0.55, // 侧面擦挂减伤
    crashLives: 3, // 每关摔倒次数上限（升级可 +1）
    crashStopTime: 2.2, // 摔倒惩罚时间（秒）
    crashSpeedKeep: 0.12, // 爬起来时保留的速度比例
    crashInvuln: 2.6, // 起身无敌
    wreckTimePenalty: 6, // 每次摔倒扣的计时（秒）
    survivMinRelSpeed: 30 // 相对速度超此 → 直接摔（致命撞击）
  },

  /* ============================ 经济 ============================ */
  economy: {
    coinValue: 8, // 一枚金币 = 8 现金
    nearMissBonus: 12, // 近失基础分/现金
    comboStep: 0.25, // 每层连击 +25% 收益
    comboMax: 8,
    comboWindow: 2.4, // 连击保持秒数
    distanceCashRate: 0.02, // 每米现金
    levelBonus: (level) => 300 + level * 90,
    timeBonusRate: 22, // 剩余 1 秒 = 22 现金
    positionBonus: { 1: 400, 2: 250, 3: 150, 4: 80 },
    bossBonus: 900,
    perfectBonus: 500, // 零摔倒过关
    // 商店升级（车库存）
    upgrades: {
      engine: { max: 5, cost: (n) => 500 + n * 420, step: 0.05 }, // 每级 +5% 功率
      grip: { max: 5, cost: (n) => 420 + n * 360, step: 0.06 }, // 每级 +6% 转向
      armor: { max: 4, cost: (n) => 620 + n * 480, step: 0.12 }, // 每级 -12% 伤害
      nitro: { max: 4, cost: (n) => 560 + n * 430, step: 0.18 } // 每级 +18% 容量/时长
    },
    armorExtraLife: 4, // 装甲满级额外 +1 摔倒次数
    repairKitValue: 34
  },

  /* ============================ 世界 ============================ */
  world: {
    fogNear: 60,
    fogFar: 460,
    sunDir: [0.45, 0.85, -0.3],
    drawDistance: 420, // 前方生成距离
    recycleBehind: 60 // 车后多少米回收物件
  },

  /* ============================ 主题配色 ============================ */
  // sky:[天顶,地平] asphalt:路面 line:标线 ground:地表 prop:建筑/植被 fog:雾 sun:光色 accent:霓虹
  themes: {
    coast: {
      sky: ["#2f7fc4", "#bfe4f5"], asphalt: "#4a4f55", line: "#f3f4f6", ground: "#c9b47a",
      prop: "#e8e2d5", fog: "#a9d3e8", sun: "#fff2d0", accent: "#38bdf8", env: "day"
    },
    city: {
      sky: ["#0a1022", "#26365c"], asphalt: "#2b2f36", line: "#ffe9a8", ground: "#1b2130",
      prop: "#33405e", fog: "#141d33", sun: "#9fc6ff", accent: "#ff3d8b", env: "night"
    },
    desert: {
      sky: ["#b9642a", "#ffd08a"], asphalt: "#5a5348", line: "#fff3cd", ground: "#d8a768",
      prop: "#b3763f", fog: "#e0a86a", sun: "#ffe1a8", accent: "#ff9f43", env: "sunset"
    },
    alpine: {
      sky: ["#2c4a72", "#dceefb"], asphalt: "#474b52", line: "#eef3f7", ground: "#7f9a6b",
      prop: "#3f5a3c", fog: "#c5dcee", sun: "#f2f8ff", accent: "#7ce0c4", env: "day"
    },
    rain: {
      sky: ["#26313c", "#5f7383"], asphalt: "#2f363d", line: "#f7e39a", ground: "#3e4a52",
      prop: "#5b6a76", fog: "#3c4a55", sun: "#c8dbe8", accent: "#67e8f9", env: "overcast"
    },
    dock: {
      sky: ["#12263a", "#3f6f86"], asphalt: "#383c41", line: "#ffd9a0", ground: "#2a3640",
      prop: "#8b5e3c", fog: "#22415a", sun: "#ffd9a8", accent: "#ffa62b", env: "dusk"
    },
    canyon: {
      sky: ["#3b2340", "#c86a56"], asphalt: "#4b4245", line: "#ffe6b3", ground: "#8c4f3c",
      prop: "#a55c40", fog: "#6c3a34", sun: "#ffb87a", accent: "#f472b6", env: "sunset"
    },
    neon: {
      sky: ["#0b0620", "#3a1268"], asphalt: "#1f1c2c", line: "#7dffcf", ground: "#150f26",
      prop: "#2d1f52", fog: "#1a0f33", sun: "#c4a8ff", accent: "#b026ff", env: "night"
    }
  },

  /* ============================ 摩托（车库） ============================ */
  // topSpeed 单位 km/h；power/steer/durability 是相对系数
  bikes: [
    {
      id: "commuter", nameKey: "bike_commuter", cost: 0, unlockLevel: 1,
      topSpeed: 208, accel: 0.86, steer: 1.0, durability: 1.0, nitroMul: 1.0,
      color: "#d9dee4", accent: "#f4b400", mass: 205, descKey: "bike_commuter_desc"
    },
    {
      id: "sport", nameKey: "bike_sport", cost: 1800, unlockLevel: 3,
      topSpeed: 262, accel: 1.0, steer: 1.06, durability: 0.92, nitroMul: 1.05,
      color: "#1e6ef2", accent: "#7dd3fc", mass: 182, descKey: "bike_sport_desc"
    },
    {
      id: "superbike", nameKey: "bike_superbike", cost: 4200, unlockLevel: 6,
      topSpeed: 312, accel: 1.16, steer: 1.1, durability: 0.86, nitroMul: 1.12,
      color: "#e11d2a", accent: "#ffd166", mass: 176, descKey: "bike_superbike_desc"
    },
    {
      id: "hyper", nameKey: "bike_hyper", cost: 8200, unlockLevel: 10,
      topSpeed: 358, accel: 1.3, steer: 1.14, durability: 0.8, nitroMul: 1.2,
      color: "#0f0f14", accent: "#22d3ee", mass: 168, descKey: "bike_hyper_desc"
    },
    {
      id: "concept", nameKey: "bike_concept", cost: 14000, unlockLevel: 14,
      topSpeed: 401, accel: 1.46, steer: 1.2, durability: 0.74, nitroMul: 1.3,
      color: "#c7ccd4", accent: "#a3e635", mass: 158, descKey: "bike_concept_desc"
    }
  ],

  /* ============================ 车流 ============================ */
  // mass 用于伤害计算；w/l 为碰撞盒（米）
  traffic: {
    sedan: {
      speed: [16, 27], mass: 1.0, w: 1.86, l: 4.5, h: 1.45, weight: 46,
      colors: ["#c8ced6", "#2f6bd8", "#b3261e", "#1f2429", "#7a8492", "#e4e7eb", "#2f7d5b"]
    },
    suv: {
      speed: [15, 25], mass: 1.55, w: 2.02, l: 4.9, h: 1.82, weight: 24,
      colors: ["#f5f5f4", "#3b3f46", "#7c5a3a", "#1c3f2c"]
    },
    van: {
      speed: [13, 22], mass: 1.9, w: 2.05, l: 5.6, h: 2.25, weight: 14,
      colors: ["#eef1f4", "#2b4a7a", "#c9ccd1"]
    },
    truck: {
      speed: [11, 19], mass: 4.2, w: 2.55, l: 12.5, h: 3.6, weight: 11,
      colors: ["#d7dbe0", "#1f4d8f", "#b0413e", "#374151"]
    },
    bus: {
      speed: [12, 18], mass: 5.0, w: 2.5, l: 11.4, h: 3.2, weight: 5,
      colors: ["#f2b705", "#1d6fa8", "#e2e8f0"]
    },
    // 近失判定：横向距离小于此且对向/同向通过 → 连击
    nearMissDist: 2.35,
    laneChangeChance: 0.14, // 社会车辆变道倾向
    minGap: 22 // 同车道最小间距
  },

  /* ============================ AI 对手 ============================ */
  rivals: {
    // 每档对手的目标速度比例（相对玩家车极速）与横向攻击性
    profiles: [
      { name: "Rookie", speed: 0.82, aggression: 0.25, color: "#8b5cf6" },
      { name: "Roadie", speed: 0.9, aggression: 0.42, color: "#10b981" },
      { name: "Pro", speed: 0.97, aggression: 0.6, color: "#f59e0b" },
      { name: "Elite", speed: 1.04, aggression: 0.78, color: "#ef4444" },
      { name: "Legend", speed: 1.1, aggression: 0.92, color: "#22d3ee" }
    ],
    rubberBandMin: 0.86, // 落后太多时提速
    rubberBandMax: 1.08, // 领先太多时收敛
    overtakeGap: 40, // 判定「超越」的距离（米）
    bumpDamage: 12 // 对手挤撞伤害
  },

  /* ============================ BOSS（巨型装甲货车） ============================ */
  bosses: [
    {
      nameKey: "boss_1", theme: "city", hp: 100, overtakes: 3, speed: 0.72,
      mass: 8.5, w: 3.4, l: 15.5, h: 4.2, color: "#2b3a55", accent: "#ff3d8b",
      debrisEvery: 3.4, slamEvery: 6.2
    },
    {
      nameKey: "boss_2", theme: "dock", hp: 130, overtakes: 3, speed: 0.76,
      mass: 9.5, w: 3.6, l: 16.5, h: 4.4, color: "#4a3626", accent: "#ffa62b",
      debrisEvery: 3.0, slamEvery: 5.6
    },
    {
      nameKey: "boss_3", theme: "canyon", hp: 165, overtakes: 4, speed: 0.8,
      mass: 10.5, w: 3.8, l: 17.5, h: 4.6, color: "#6b2f2f", accent: "#f472b6",
      debrisEvery: 2.6, slamEvery: 5.0
    },
    {
      nameKey: "boss_4", theme: "neon", hp: 210, overtakes: 4, speed: 0.85,
      mass: 12.0, w: 4.0, l: 19.0, h: 5.0, color: "#241a3d", accent: "#b026ff",
      debrisEvery: 2.2, slamEvery: 4.4
    }
  ],
  boss: {
    // 「超越」判定：从 boss 后方到前方并拉开这个距离
    passDistance: 26,
    ramDamage: 30, // 正面撞上 boss
    ramSelfDamage: 18, // 玩家用氮气撞 boss 装甲条时自己也掉
    ramNitroDamage: 26, // 氮气撞击对 boss 的伤害
    ramMinSpeed: 34, // 有效撞击的最低速度 m/s
    slamShift: 3.6, // boss 横甩占道幅度
    debrisDamage: 22,
    zoneLength: 900, // BOSS 段长度（米），到时进入结算
    cameraShake: 0.4
  },

  /* ============================ 拾取物 ============================ */
  pickups: {
    coinEvery: 34, // 平均每多少米一枚金币
    nitroEvery: 190,
    kitEvery: 420,
    magnetRadius: 3.4,
    spinSpeed: 3.2
  },

  /* ============================ 模式 ============================ */
  modes: {
    // 关卡：目标类型 distance（限定时间内跑完里程）/ position（名次）/ boss
    timeWarn: 12, // 剩余多少秒开始红色警告
    // 无尽冲刺：每多少米难度 +1 档
    endless: { stepDistance: 900, maxTier: 12, trafficBase: 12, trafficPerTier: 4 },
    countdown: 3.0,
    goalFlash: 1.2
  }
};

export default GAME_CONFIG;
