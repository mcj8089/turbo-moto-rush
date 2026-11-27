/**
 * TURBO MOTO RUSH · 广告位配置（预留，随时可开）
 * ------------------------------------------------------------------
 * 现在没有广告账号 → enabled:false，所有广告调用自动降级成「不发广告、不阻塞」，
 * 游戏逻辑不变（复活直接成功、插屏直接跳过）。
 *
 * 拿到账号后只改三处：
 *   1) enabled: true
 *   2) provider: "poki" | "crazygames" | "custom"
 *   3) 各广告位的 id（平台后台给的 ad unit id）
 * 其余代码一行都不用动。
 *
 * 本作广告位（与公共 SDK 约定一致）：
 *   revive        激励视频：摔车后原地继续（每局最多 1 次）
 *   doubleCoins   激励视频：过关现金翻倍
 *   stageClear    插屏：每 3 关插一次
 *   gameOver      插屏：失败结算时插（默认关，避免打断重试）
 */

export const ADS_CONFIG = {
  enabled: false, // ← 拿到账号改 true

  // none | mock | poki | crazygames | custom
  // mock = 本地假广告（会走一次遮罩，方便联调暂停/静音逻辑）
  provider: "mock",
  testMode: true,

  global: {
    pauseGameDuringAd: true,
    muteAudioDuringAd: true,
    fillTimeoutMs: 9000,
    simulateMs: 1300
  },

  placements: {
    revive: {
      format: "rewarded", id: "", enabled: true,
      maxPerRun: 1, cooldownMs: 0
    },
    doubleCoins: {
      format: "rewarded", id: "", enabled: true,
      maxPerRun: 1, cooldownMs: 0
    },
    stageClear: {
      format: "interstitial", id: "", enabled: true,
      everyNLevels: 3, cooldownMs: 45000
    },
    gameOver: {
      format: "interstitial", id: "", enabled: false,
      everyNPlays: 2, cooldownMs: 60000
    }
  },

  providerConfig: {
    poki: {
      sdkUrl: "https://game-cdn.poki.com/scripts/v2/poki-sdk.js",
      gameId: ""
    },
    crazygames: {
      sdkUrl: "https://sdk.crazygames.com/crazygames-sdk-v3.js"
    },
    custom: {
      scriptUrl: "",
      adapterGlobal: "GameAdAdapter"
    }
  },

  mockTextKey: "ad_playing"
};

export default ADS_CONFIG;
