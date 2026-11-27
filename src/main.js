/**
 * 启动装配
 * ------------------------------------------------------------------
 * 顺序（需求「SDK 自动植入且无 BUG」就靠这条顺序）：
 *   1. URL 参数 → i18n（?lang=zh 才中文，默认英文，游戏内无切换按钮）
 *   2. 存档 → 音频 → UI → 公共 SDK.init（域名/广告/埋点/防篡改一次性配好）
 *   3. 预加载音频（失败自动退回 WebAudio 合成，绝不卡开局）
 *   4. new Game → 主菜单（背景是自动驾驶的演示赛道）
 *   5. 域名锁放在「加载完毕」之后：未授权域名看完 3 秒倒计时跳 pipygames.com
 *
 * 调试契约（截图 / 录 GIF / 自检脚本只用这些）：
 *   window.TMR = { game, ui, audio, i18n, save, ads, guard, sdk, config }
 *   game.snapshot() / game.autoPlay(seconds, { level | quick })
 */

import { GAME_CONFIG } from "../config/game.config.js";
import { LOCALES } from "../config/locales.js";
import { DOMAIN_CONFIG } from "../config/domains.config.js";
import { ADS_CONFIG } from "../config/ads.config.js";
import { LEVEL_COUNT } from "../config/levels.js";
import { I18n } from "./core/i18n.js";
import { SaveStore } from "./core/save.js";
import { AudioEngine } from "./core/audio.js";
import { AdsBridge } from "./core/ads.js";
import { DomainGuard } from "./core/domain.js";
import { UI } from "./ui/ui.js";
import { Game } from "./game/game.js";

const params = new URLSearchParams(location.search);

/* ------------------------------ 兜底报错 ------------------------------ */
function showFatal(msg) {
  console.error("[fatal]", msg);
  const box = document.getElementById("fatal");
  const m = document.getElementById("fatal-msg");
  if (m) m.textContent = String(msg || "");
  if (box) box.classList.remove("hidden");
}

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(
      window.WebGLRenderingContext &&
      (c.getContext("webgl") || c.getContext("experimental-webgl"))
    );
  } catch (e) {
    return false;
  }
}

/* ============================== 1. 语言 ============================== */
const i18n = new I18n(LOCALES);
i18n.init();
document.title = i18n.t("page_title");
i18n.apply(document); // index.html 里的静态文案（触屏按键 / 报错框）

if (!hasWebGL()) {
  showFatal(i18n.t("fatal_nogl"));
} else {
  boot().catch((e) => {
    window.__lastError = e instanceof Error ? e : null;
    showFatal((e && e.message) || e);
  });
}

/* ============================== 2. 装配 ============================== */
async function boot() {
  const save = new SaveStore(GAME_CONFIG);
  save.load();

  // 社媒链接带 ?from=名字：记下来，下次分享默认带上（裂变闭环）
  const refFrom = String(params.get("from") || "").slice(0, 18);
  if (refFrom && !save.state.name) save.state.name = refFrom;

  const audio = new AudioEngine({ basePath: "assets/audio/" });
  audio.setMuted(save.state.sound === false);

  const ui = new UI({ i18n, audio, save });
  ui.showLoading(0.03);

  /* ---------- 公共 SDK：一次 init 配齐域名锁 / 广告 / 埋点 / 存档守护 ---------- */
  const sdk = typeof window !== "undefined" ? window.GameSDK : null;
  if (sdk && sdk.init) {
    try {
      sdk.init({
        appId: GAME_CONFIG.meta.id,
        appName: GAME_CONFIG.meta.title,
        version: GAME_CONFIG.meta.version,
        domain: DOMAIN_CONFIG,
        ads: Object.assign({}, ADS_CONFIG, { mockText: i18n.t("ad_playing") })
      });
      save.bindSDK(sdk);
    } catch (e) {
      console.warn("[main] SDK 初始化失败，降级为无 SDK 运行", e);
    }
  } else {
    console.warn("[main] 未找到 window.GameSDK，广告 / 埋点走本地降级实现");
  }

  const ads = new AdsBridge(ADS_CONFIG, i18n);
  const guard = new DomainGuard(DOMAIN_CONFIG, i18n);

  const game = new Game({
    canvas: document.getElementById("game-canvas"),
    ui,
    audio,
    i18n,
    ads,
    save,
    sdk,
    lowFx: params.get("lowfx") === "1"
  });

  /* 广告播放期间：盖遮罩 + 静音 + 冻结逻辑（不弹暂停菜单，回来无感继续） */
  ads.init({
    onOverlayShow: (text) => {
      ui.showAdOverlay(text);
      audio.setMuted(true);
      game.setFrozen(true);
    },
    onOverlayHide: () => {
      ui.hideAdOverlay();
      audio.setMuted(save.state.sound === false);
      game.setFrozen(false);
    },
    onStart: () => audio.setMuted(true),
    onEnd: () => audio.setMuted(save.state.sound === false)
  });

  /* ---------- 音频预加载（19 个 wav，缺文件也不阻塞） ---------- */
  audio.ensure();
  try {
    await audio.preload((done, total) => {
      ui.showLoading(0.05 + (done / Math.max(1, total)) * 0.8, "loading_audio");
    });
  } catch (e) {
    /* ignore */
  }

  /* ---------- 调试入口 ---------- */
  window.TMR = { game, ui, audio, i18n, save, ads, guard, sdk, config: GAME_CONFIG, params };
  window.__TMR__ = window.TMR;

  const autoplay = params.get("autoplay") === "1";
  const autoSeconds = Number(params.get("autosecs")) || 24;

  ui.showLoading(0.92);
  game.init();
  bindUi({ game, ui, save, audio, ads, i18n, sdk, guard, autoplay });
  ui.bindTouch(game);

  /* ---------- 进场 ---------- */
  await new Promise((r) => setTimeout(r, 220));
  ui.hideLoading();
  game.quitToMenu();

  // 深链：?level=N（分享链接带回）/ ?mode=quick / ?autoplay=1
  const want = parseInt(params.get("level") || "0", 10) || 0;
  if (want > 0) {
    const lv = Math.max(1, Math.min(LEVEL_COUNT, want));
    if (autoplay) game.autoPlay(autoSeconds, { level: lv });
    else game.startLevel(lv);
  } else if (params.get("mode") === "quick") {
    if (autoplay) game.autoPlay(autoSeconds, { quick: true });
    else game.startQuick();
  } else if (autoplay) {
    game.autoPlay(autoSeconds);
  }

  if (sdk && sdk.trackLoad) {
    try {
      sdk.trackLoad({ lang: i18n.lang, level: game.levelId, ref: params.get("ref") || "" });
    } catch (e) {
      /* ignore */
    }
  }

  /* ---------- 域名锁：加载完毕后才判定，3 秒倒计时后跳转 ---------- */
  guard.guard({
    onLock: (info) => ui.showLock({ host: info.host, delayMs: info.delay, url: info.redirectUrl }),
    onTick: (sec) => ui.updateLock(sec)
  });
}

/* ============================== UI 回调 ============================== */
function bindUi(ctx) {
  const { game, ui, save, audio, i18n, sdk, autoplay } = ctx;
  let shopFrom = "menu"; // 从哪进的车库，返回时就回哪去

  const track = (event, payload) => {
    if (sdk && sdk.track) {
      try {
        sdk.track(event, payload || {});
      } catch (e) {
        /* ignore */
      }
    }
  };

  const showResult = () => {
    const r = game.lastResult;
    if (!r) return ui.showMenu(game.menuData());
    if (r.ok) ui.showWin(r);
    else if (r.mode === "quick") ui.showQuickOver(r);
    else ui.showLose(r);
  };

  const openGarage = (from) => {
    shopFrom = from || "menu";
    ui.showShop(game.garageState());
  };

  const toggleSound = () => {
    save.state.sound = save.state.sound === false;
    save.save();
    audio.setMuted(save.state.sound === false);
    if (!audio.ctx) audio.ensure();
    if (ui.current === "menu") ui.showMenu(game.menuData());
    else if (ui.current === "pause") ui.showPause();
  };

  const startRoute = (id) => game.startLevel(id, { autoStart: autoplay });

  ui.cb = {
    /* 主菜单 */
    play: () => startRoute(Math.max(1, Math.min(LEVEL_COUNT, save.state.bestLevel || 1))),
    quick: () => game.startQuick({ autoStart: autoplay }),
    levels: () => ui.showLevelSelect(save.state),
    levels_close: () => game.quitToMenu(),
    level_pick: startRoute,
    garage: () => openGarage("menu"),
    howto: () => ui.showHowto(),
    howto_close: () => game.quitToMenu(),
    share: () => ui.showShare(game.shareData()),
    sound: toggleSound,
    reset: () => {
      if (!window.confirm(i18n.t("menu_reset_confirm"))) return;
      save.reset();
      game.quitToMenu();
    },

    /* 开场简报 */
    intro_start: () => {
      audio.unlock();
      game.beginPlay();
    },
    intro_back: () => ui.showLevelSelect(save.state),

    /* 暂停 */
    resume: () => game.resume(),
    restart: () => game.restartLevel(),
    sound_toggle: toggleSound,
    quit: () => game.quitToMenu(),

    /* 结算 */
    next: () => game.nextLevel(),
    replay: () => game.restartLevel(),
    retry: () => game.restartLevel(),
    double: async () => {
      const r = await game.doubleCoins();
      if (r && r.ok) ui.toast("ad_reward_ok");
      showResult();
    },
    revive: async () => {
      const r = await game.revive();
      if (r && r.ok) track("revive_used");
    },

    /* 车库 */
    shop_back: () => (game.state === "result" && shopFrom === "result" ? showResult() : ui.showMenu(game.menuData())),
    buy_bike: (id) => {
      const r = game.buyBike(id);
      if (r.ok) {
        ui.toast("toast_new_bike");
        track("buy_bike", { id });
      } else if (r.reason === "cash") {
        ui.toast("toast_shop_locked", { n: r.need.toLocaleString("en-US") });
      } else if (r.reason === "level") {
        ui.toast("garage_locked_route", { n: r.unlockLevel });
      }
      ui.showShop(game.garageState());
    },
    equip_bike: (id) => {
      game.equipBike(id);
      ui.showShop(game.garageState());
    },
    buy_upgrade: (key) => {
      const r = game.buyUpgrade(key);
      if (r.ok) track("buy_upgrade", { key });
      else if (r.reason === "cash") ui.toast("toast_shop_locked", { n: r.need.toLocaleString("en-US") });
      ui.showShop(game.garageState());
    },

    /* 分享（裂变） */
    share_close: () => ui.hideShare(),
    share_save: () => {
      save.state.name = String(ui.shareInput.value || "").slice(0, 18);
      save.save();
      ui.showShare(game.shareData());
    },
    share_copy: async () => {
      const url = ui.shareUrlValue || ui.shareUrl(save.state.name, game.shareData());
      const ok = await copyText(url);
      ui.toast(ok ? "share_copied" : "ad_unavailable");
      if (ok) track("share_copy");
    },
    share_more: async () => {
      const url = ui.shareUrlValue || "";
      if (navigator.share) {
        try {
          await navigator.share({ title: document.title, text: ui.shareText, url });
          track("share_native");
          return;
        } catch (e) {
          /* 用户取消，回落到复制链接 */
        }
      }
      const ok = await copyText(url);
      ui.toast(ok ? "share_copied" : "ad_unavailable");
    },
    share_platform: (id, text, url) => {
      track("share", { platform: id, lv: game.levelId, mode: game.mode });
      window.open(url, "_blank", "noopener,width=680,height=600");
      ui.showShare(Object.assign(game.shareData(), { name: String(ui.shareInput.value || "") }));
    }
  };

  /* 首次交互解锁音频（浏览器策略），之后卸掉 */
  const unlock = () => {
    audio.unlock();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);

  /* 反调试 / 切后台要求暂停时，走游戏自己的暂停菜单 */
  if (sdk && sdk.protect && sdk.protect.onPauseRequest) {
    sdk.protect.onPauseRequest(() => {
      if (game.state === "play") game.pause();
    });
  }
}

/** 剪贴板：HTTPS 走 clipboard API，file:// / 老浏览器走 execCommand */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    /* 继续试老办法 */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch (e) {
    return false;
  }
}

/* 全局错误兜底：白屏最难查，宁可弹一个能重启的框 */
window.addEventListener("error", (e) => {
  window.__lastError = e && e.error;
  if (e && e.message) showFatal(e.message);
});
window.addEventListener("unhandledrejection", (e) => {
  const r = e && e.reason;
  window.__lastError = r instanceof Error ? r : null;
  showFatal((r && (r.message || r)) || "unhandled rejection");
});
