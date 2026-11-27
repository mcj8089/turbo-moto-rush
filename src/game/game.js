/**
 * 主循环与状态机
 * ------------------------------------------------------------------
 * 把「美术层 + 物理层 + 关卡规则」装配成一局可玩的游戏：
 *   menu（吸引模式，自动演示）→ intro（任务简报）→ countdown → play
 *        ↘ paused / result(win|lose|quick)
 *
 * 对外契约（tools/verify.cjs、tools/capture*.cjs 依赖这些，改名要同步）：
 *   window.TMR = { game, ui, audio, i18n, save, ads, guard, sdk, config }
 *   game.snapshot() → 见方法注释
 *   game.autoPlay(seconds, {level|quick}) → 无人操作自动跑，用于截图 / 录 GIF
 */

import * as THREE from "three";
import { GAME_CONFIG as CFG } from "../../config/game.config.js";
import { getLevel, LEVEL_COUNT } from "../../config/levels.js";
import { Racer } from "./racer.js";
import { Input } from "./input.js";
import { Level } from "./level.js";
import { Traffic } from "./traffic-sim.js";
import { Rivals } from "./rivals.js";
import { BossFight } from "./boss-fight.js";
import { Environment } from "../art/scene.js";
import { ParticlePool, SpeedLines, PickupPool, SkidMarks } from "../art/effects.js";
import { buildMotorcycle } from "../art/bike.js";

const ATTRACT_KEY = "attract";

export class Game {
  constructor(opts) {
    const o = opts || {};
    this.canvas = o.canvas;
    this.ui = o.ui;
    this.audio = o.audio;
    this.i18n = o.i18n;
    this.save = o.save;
    this.sdk = o.sdk || null;
    this.ads = o.ads || {
      resetRun() {}, onLevelCleared() {},
      rewarded: async () => true, interstitial: async () => false
    };
    this.lowFx = !!o.lowFx;
    this.config = CFG;

    /* ---------- 渲染 ---------- */
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !this.lowFx,
      alpha: false,
      powerPreference: "high-performance"
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.lowFx ? 1.25 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = !this.lowFx;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      CFG.camera.fov,
      window.innerWidth / Math.max(1, window.innerHeight),
      CFG.camera.near,
      CFG.camera.far
    );

    /* ---------- 世界 ---------- */
    this.env = new Environment(this.scene, CFG);
    this.traffic = new Traffic(this.scene, CFG);
    this.rivals = new Rivals(this.scene, CFG);
    this.boss = new BossFight(this.scene, CFG);
    this.pickups = new PickupPool(this.scene);
    this.particles = new ParticlePool(this.scene, this.lowFx ? 220 : 420);
    this.speedLines = new SpeedLines(this.camera, this.lowFx ? 24 : 46);
    this.skids = new SkidMarks(this.scene, this.lowFx ? 24 : 60);

    /* ---------- 玩家 ---------- */
    this.player = new Racer();
    this.level = new Level();
    this.input = new Input(window);
    this.bike = null;

    /* ---------- 状态 ---------- */
    this.state = "menu"; // menu | intro | countdown | play | paused | result
    this.levelId = 1;
    this.mode = "career";
    this.attract = true;
    this.uiMuted = true;
    this.frozen = false;
    this.autopilotTime = 0;
    this.countdown = 0;
    this.shakeAmp = 0;
    this.touch = null;
    this.lastResult = null;
    this.doubled = false;
    this.reviveUsed = 0;
    this._resultDelay = 0;
    this._warnedTime = false;
    this._lastCountInt = -1;
    this._engineOn = false;
    this._tailMat = null;
    this._time = 0;
    this._camX = 0;
    this._fpsAvg = 60;
    this._sample = { x: 0, y: 0, z: 0 };
    this._sample2 = { x: 0, y: 0, z: 0 };
    this._ctx = this._makeCtx();
  }

  /* ============================ 初始化 ============================ */
  init() {
    this.input.attach();
    window.addEventListener("resize", () => this._onResize());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.state === "play") this.pause();
    });
    this._onResize();
    this._startAttract();
    this._lastFrame = performance.now();
    this._raf = requestAnimationFrame((t) => this._frame(t));
    return this;
  }

  _onResize() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  /** 菜单背景：随机挑一条路线自动演示 */
  _startAttract() {
    const n = Math.max(1, Math.min(LEVEL_COUNT, this.save?.state?.bestLevel || LEVEL_COUNT));
    const id = 1 + Math.floor(Math.random() * n);
    this.attract = true;
    this.uiMuted = true;
    this.autopilotTime = Infinity;
    this._prepareRun(getLevel(id), "career", { attract: true });
    this.state = "menu";
    this.audio.stopMusic(true);
    this.audio.playMusic("bgm_menu");
    this.audio.stopEngine();
  }

  /** 组装一局的所有子系统 */
  _prepareRun(def, mode, extra) {
    const ex = extra || {};
    const st = this.save.state;
    this.mode = mode;
    this.levelId = def.id;
    this.doubled = false;
    this.reviveUsed = 0;
    this.lastResult = null;
    this._warnedTime = false;
    this._resultDelay = 0;
    this.shakeAmp = 0;
    this.attract = !!ex.attract;
    this.uiMuted = !!ex.attract;
    this.autopilotTime = ex.attract ? Infinity : 0;

    /* 关卡 + 道路 */
    this.level.load(def, { mode });
    const path = this.level.path;

    /* 场景 */
    this.env.setTheme(this.level.theme, this.level.weather, { lowFx: this.lowFx });
    this.level.placeGates(this.env);

    /* 玩家 */
    const bikeSpec = this._bikeSpec();
    this.player.configure(bikeSpec, st.upgrades, this.level.weather);
    this.player.reset(0);
    if (ex.attract) {
      this.player.speed = bikeSpec.topSpeed / 3.6 * 0.6;
    }
    this._rebuildBike(bikeSpec);
    this._camX = 0;

    /* 车流 / 对手 / BOSS / 拾取 */
    const night = this.level.theme === "city" || this.level.theme === "neon" || this.level.weather === "night";
    this.traffic.enabled = true;
    this.traffic.reset(path);
    this.traffic.configure({
      count: def.traffic || 12,
      mix: def.trafficMix || null,
      tier: 0,
      night
    });
    this.rivals.enabled = (def.rivals || 0) > 0;
    this.rivals.build(def.rivals || 0, def.rivalTier || 0, bikeSpec);
    this.rivals.reset(0);
    this.boss.unload();
    this.pickups.clear();
    this.particles.reset();
    this.skids.clear();
    this.env.positionGates(0, path);

    /* 相机先对齐，避免第一帧乱飞 */
    this._snapCamera();

    if (!ex.attract) {
      this.ads.resetRun();
      this.audio.stopMusic(true);
      this.audio.playMusic("bgm_race");
    }
    return this;
  }

  _bikeSpec() {
    const st = this.save.state;
    const list = CFG.bikes;
    return list.find((b) => b.id === st.bike) || list[0];
  }

  _rebuildBike(spec) {
    if (this.bike) {
      this.scene.remove(this.bike.root);
      this.bike = null;
    }
    if (this._tailMat) {
      this._tailMat.dispose();
      this._tailMat = null;
    }
    this.bike = buildMotorcycle(spec);
    this.bike.root.visible = true;
    // 刹车灯材质要每台车独立（mat() 是全局缓存，直接改会影响对手车）
    this._tailMat = this.bike.tailLight.material.clone();
    this.bike.tailLight.material = this._tailMat;
    this.scene.add(this.bike.root);
  }

  /* ============================ 对外流程 ============================ */
  startLevel(id, opts) {
    const o = opts || {};
    const def = getLevel(id);
    this.attract = false;
    this.uiMuted = false;
    this._prepareRun(def, "career");
    this.save.state.lastLevel = def.id;
    this.save.save();
    if (o.autoStart) {
      this._beginCountdown();
    } else {
      this.state = "intro";
      this.ui.hideAll();
      this.ui.showIntro(this._introData(def));
    }
    return this;
  }

  startQuick(opts) {
    const o = opts || {};
    const rnd = Math.floor(Math.random() * 9999) + 1;
    const def = {
      id: 0, nameKey: "quick_title", theme: "coast", weather: "clear",
      distance: Infinity, timeLimit: 0, goal: "endless",
      traffic: CFG.modes.endless.trafficBase, trafficMix: null,
      rivals: 0, boss: null, curve: { amp: 0.95, freq: 1.15, seed: rnd },
      coinMul: 1.2, reward: 0, stars: 1, hintKey: "quick_desc"
    };
    this.attract = false;
    this.uiMuted = false;
    this._prepareRun(def, "quick");
    if (o.autoStart) this._beginCountdown();
    else {
      this.state = "intro";
      this.ui.hideAll();
      this.ui.showIntro(this._introData(def));
    }
    return this;
  }

  _introData(def) {
    return {
      levelId: def.id,
      mode: this.mode,
      name: this.i18n.t(def.nameKey),
      hint: this.i18n.t(def.hintKey),
      goalKey: def.goal === "boss" ? "intro_goal_boss" : def.goal === "position" ? "intro_goal_position" : "intro_goal_distance",
      distance: def.goal === "boss" ? Math.round(this.level.bossStart) : def.distance,
      timeLimit: def.timeLimit,
      traffic: def.traffic,
      rivals: def.rivals || 0,
      topN: def.topN || 0,
      bossName: def.goal === "boss" ? this.i18n.t(CFG.bosses[def.boss].nameKey) : "",
      bossOvertakes: def.goal === "boss" ? CFG.bosses[def.boss].overtakes : 0,
      stars: def.stars,
      themeName: this.i18n.t("theme_" + def.theme),
      weatherKey: def.weather
    };
  }

  /** 简报界面点「开始」 */
  beginPlay() {
    if (this.state !== "intro") return this;
    this._beginCountdown();
    return this;
  }

  _beginCountdown() {
    this.ui.hideAll();
    this.ui.showHUD();
    this.state = "countdown";
    this.countdown = CFG.modes.countdown;
    this._lastCountInt = -1;
    this.player.reset(this.attract ? this.player.x : 0);
    if (this.attract) this.player.speed = this.player.bikeTopSpeed * 0.55;
    this.audio.unlock();
    return this;
  }

  pause() {
    if (this.state !== "play") return this;
    this.state = "paused";
    this.input.clear();
    this.audio.stopEngine();
    this.ui.showPause(this.snapshot());
    return this;
  }

  resume() {
    if (this.state !== "paused") return this;
    this.ui.hideAll();
    this.ui.showHUD();
    this.state = "play";
    return this;
  }

  togglePause() {
    if (this.state === "play") this.pause();
    else if (this.state === "paused") this.resume();
    return this.state;
  }

  restartLevel() {
    if (this.mode === "quick") return this.startQuick({ autoStart: true });
    return this.startLevel(this.levelId, { autoStart: true });
  }

  quitToMenu() {
    if (this.level && this.level.mode === "career") {
      this.save.addDistance(Math.round(this.player.s));
    }
    this.boss.unload();
    this._startAttract();
    this.ui.hideAll();
    this.ui.showMenu(this.menuData());
    return this;
  }

  nextLevel() {
    const next = Math.min(LEVEL_COUNT, this.levelId + 1);
    return this.startLevel(next, { autoStart: false });
  }

  /** 广告期间冻结（SDK 遮罩触发） */
  setFrozen(b) {
    this.frozen = !!b;
    if (this.frozen && this.state === "play") this.audio.stopEngine();
    return this;
  }

  /** 自动演示：截图 / 录 GIF 用。hud:true 则照常显示 HUD 并允许出结算 */
  autoPlay(seconds, opts) {
    const o = opts || {};
    this.autopilotTime = seconds == null ? 20 : seconds;
    this.uiMuted = true;
    if (o.quick) {
      this.attract = false;
      this.startQuick({ autoStart: true });
    } else if (o.level != null) {
      this.attract = false;
      this.startLevel(o.level, { autoStart: true });
    } else if (this.state !== "play" && this.state !== "countdown") {
      this.attract = false;
      this.startLevel(this.levelId || 1, { autoStart: true });
    }
    this.uiMuted = !o.hud;
    if (this.state === "countdown") {
      this.countdown = 0.001; // 立刻 GO，方便脚本掐时间
    }
    return this;
  }

  /* ============================ 广告 ============================ */
  /** 看激励视频复活 */
  async revive() {
    const L = this.level;
    if (!L || L.stage !== "over") return { ok: false };
    this.track("revive_request");
    const ok = await this.ads.rewarded("revive");
    if (!ok) {
      this.ui.toast("ad_unavailable");
      return { ok: false };
    }
    this.reviveUsed++;
    L.resumeAfterRevive(this.player);
    // BOSS 战期间车流本来就是关的，复活后保持原状
    this.state = "play";
    this.ui.hideAll();
    this.ui.showHUD();
    this.ui.toast("toast_revive");
    this.track("revive_done", { n: this.reviveUsed });
    return { ok: true };
  }

  /** 过关现金翻倍（激励视频） */
  async doubleCoins() {
    const r = this.lastResult;
    if (!r || this.doubled) return { ok: false };
    const ok = await this.ads.rewarded("doubleCoins");
    if (!ok) {
      this.ui.toast("ad_unavailable");
      return { ok: false };
    }
    const add = r.cash;
    r.cash += add;
    r.bonus = r.bonus || {};
    r.bonus.doubled = add;
    this.doubled = true;
    this.save.addCash(add);
    this.save.save();
    this.track("double_coins", { v: add });
    return { ok: true, cash: r.cash };
  }

  /* ============================ 车库 ============================ */
  garageState() {
    const st = this.save.state;
    const E = CFG.economy;
    return {
      cash: st.cash,
      bikes: CFG.bikes.map((b) => ({
        id: b.id,
        name: this.i18n.t(b.nameKey),
        desc: this.i18n.t(b.descKey),
        color: b.color,
        accent: b.accent,
        topSpeed: b.topSpeed,
        accel: b.accel,
        steer: b.steer,
        durability: b.durability,
        nitroMul: b.nitroMul,
        cost: b.cost,
        owned: st.bikes.includes(b.id),
        equipped: st.bike === b.id,
        locked: st.bestLevel < b.unlockLevel,
        unlockLevel: b.unlockLevel
      })),
      upgrades: Object.keys(E.upgrades).map((k) => {
        const u = E.upgrades[k];
        const lv = st.upgrades[k] || 0;
        const maxed = lv >= u.max;
        const cost = maxed ? 0 : u.cost(lv);
        return {
          key: k,
          name: this.i18n.t("up_" + k),
          desc: this.i18n.t("up_" + k + "_desc"),
          level: lv,
          max: u.max,
          cost,
          maxed,
          affordable: !maxed && st.cash >= cost
        };
      })
    };
  }

  buyBike(id) {
    const st = this.save.state;
    const spec = CFG.bikes.find((b) => b.id === id);
    if (!spec) return { ok: false, reason: "unknown" };
    if (st.bikes.includes(id)) return { ok: false, reason: "owned" };
    if (st.bestLevel < spec.unlockLevel) {
      return { ok: false, reason: "level", unlockLevel: spec.unlockLevel };
    }
    if (st.cash < spec.cost) return { ok: false, reason: "cash", need: spec.cost };
    this.save.spend(spec.cost);
    this.save.buyBike(id);
    this.audio.play("ui_buy");
    return { ok: true };
  }

  equipBike(id) {
    const res = this.save.equipBike(id);
    this.audio.play("ui_click");
    return res;
  }

  buyUpgrade(type) {
    const u = CFG.economy.upgrades[type];
    if (!u) return { ok: false, reason: "unknown" };
    const lv = this.save.state.upgrades[type] || 0;
    if (lv >= u.max) return { ok: false, reason: "maxed" };
    const cost = u.cost(lv);
    if (this.save.state.cash < cost) return { ok: false, reason: "cash", need: cost };
    this.save.spend(cost);
    this.save.upgrade(type);
    this.audio.play("ui_buy");
    return { ok: true };
  }

  menuData() {
    const st = this.save.state;
    return {
      cash: st.cash,
      bestLevel: st.bestLevel,
      cleared: this.save.clearedCount(),
      quickBest: st.quickBest,
      topSpeed: st.topSpeed,
      totalDistance: st.totalDistance,
      totalRuns: st.totalRuns,
      totalWrecks: st.totalWrecks,
      totalNearMiss: st.totalNearMiss,
      bikeName: this.i18n.t(this._bikeSpec().nameKey),
      name: st.name
    };
  }

  /** 分享面板要的数据：优先用刚结束的这局成绩 */
  shareData() {
    const r = this.lastResult || {};
    const L = this.level;
    const goal = r.goal || L.goal;
    const d = {
      name: this.save.state.name,
      cleared: this.lastResult ? !!this.lastResult.ok : false,
      mode: r.mode || L.mode,
      levelId: r.levelId != null ? r.levelId : L.def.id,
      distance: r.distance != null ? r.distance : Math.round(this.player.s),
      speed: r.topSpeed || Math.round(this.player.topSpeedSeen),
      combo: r.comboMax || L.comboMax
    };
    if (goal === "boss") {
      const bi = L.bossIndex != null ? L.bossIndex : L.def.boss || 0;
      d.boss = this.i18n.t(CFG.bosses[bi].nameKey);
      d.overtakes = r.bossOvertakes != null ? r.bossOvertakes : L.bossOvertakes;
    } else if (d.mode !== "quick") {
      d.route = this.i18n.t(L.def.nameKey);
    }
    return d;
  }

  /* ============================ 埋点 ============================ */
  track(event, data) {
    try {
      if (this.sdk && this.sdk.trackCustom) this.sdk.trackCustom(event, data || {});
    } catch (e) {
      /* 埋点绝不干扰游戏 */
    }
  }

  /* ============================ 主循环 ============================ */
  _frame(now) {
    this._raf = requestAnimationFrame((t) => this._frame(t));
    let dt = (now - this._lastFrame) / 1000;
    this._lastFrame = now;
    if (!(dt > 0)) dt = 0.016;
    dt = Math.min(dt, 1 / 20); // 掉帧时锁步长，避免穿模
    this._fpsAvg += ((1 / Math.max(0.0001, dt)) - this._fpsAvg) * 0.05;
    this._time += dt;

    if (!this.frozen) this._step(dt);
    this._render();
  }

  _step(dt) {
    const st = this.state;
    const keys = this.input.pressed;
    if (keys.pause) {
      keys.pause = false;
      if (st === "play") return this.pause();
      if (st === "paused") return this.resume();
    }
    if (keys.restart && (st === "play" || st === "paused") && !this.attract) {
      keys.restart = false;
      return this.restartLevel();
    }

    if (st === "intro" || st === "paused" || st === "result") {
      // 背景继续慢慢跑，但不推进关卡逻辑
      this.env.update(this.player.s, this.level.path, this.camera.position, dt * 0.15);
      this.particles.update(dt);
      return;
    }

    if (st === "countdown") {
      this.countdown -= dt;
      const ci = Math.ceil(this.countdown);
      if (ci !== this._lastCountInt && ci > 0) {
        this._lastCountInt = ci;
        this.audio.play("countdown");
      }
      if (this.countdown <= 0) {
        this.state = "play";
        this.ui.toast("countdown_go");
      }
      this._updateWorld(dt, false); // 起步前世界静止
      this._updateCamera(dt);
      this._updateHud();
      return;
    }

    /* play / menu（吸引模式） */
    this._updateWorld(dt, true);
    this._updateCamera(dt);
    this._updateHud();
    this._checkOutcome();
  }

  _updateWorld(dt, advance) {
    const path = this.level.path;
    const inp = this._readInput(dt);
    const ctx = this._ctx;

    if (advance) {
      this.player.update(dt, inp, path, {
        onWreck: (p) => this._onWreck(p),
        onGraze: () => {
          if (this.attract) this.audio.play("scrape", { vol: 0.2 });
          else this.level.onGraze(ctx);
        },
        onDust: () => this._dustPuff()
      });
    }

    /* 摆放玩家车 */
    const p = path.sample(this.player.s, this.player.x, this._sample);
    this.bike.root.position.set(p.x, 0, p.z);
    this.bike.root.rotation.y = -path.heading(this.player.s) + this.player.yaw;
    this.bike.lean.rotation.z = this.player.lean;
    const spin = this.player.wheelSpin;
    this.bike.wheelF.rotation.x = spin;
    this.bike.wheelR.rotation.x = spin;
    const braking = !!inp.brake || this.player.crashed;
    if (this.bike.tailLight.material) {
      this.bike.tailLight.material.emissiveIntensity = braking ? 3.2 : 0.5;
    }
    const boosting = this.player.boosting;
    this.bike.flame.visible = boosting && !this.player.crashed;
    if (boosting) {
      const k = 0.75 + Math.sin(this._time * 44) * 0.25;
      this.bike.flame.scale.set(k, k, 1 + k * 0.6);
    }

    /* 实体（倒计时期间全部冻结，避免起步就被撞） */
    if (advance) {
      this.traffic.update(dt, this.player, path, {
        onImpact: (v, rel, side) => this._onTrafficHit(v, rel, side),
        onNearMiss: (v) => this._onNearMiss(v),
        onHorn: () => this.audio.play("horn", { vol: 0.5 })
      });
      if (this.rivals.enabled) {
        this.rivals.update(dt, this.player, path, this.traffic, {
          onBump: (r, rel) => this._onRivalBump(r, rel),
          onOvertake: (r) => {
            if (this.attract) this.level.overtakes++;
            else this.level.onOvertake(r.name, ctx);
          }
        });
      }
      if (this.boss.active && this.level.stage !== "over") {
        this.boss.update(dt, this.player, this._bossEvents());
      }

      /* 拾取物：吸引模式吃掉但不计分 */
      this.pickups.update(dt, path, this.player.s, (it) => {
        if (!it.alive) return;
        if (this.attract) {
          if (Math.abs(it.s - this.player.s) < 2.1 && Math.abs(it.x - this.player.x) < 1.5) {
            it.alive = false;
            it.root.visible = false;
          }
          return;
        }
        this.level.collectPickup(it, this.player, ctx);
      });

      // 菜单演示也跑规则（会触发 BOSS / 检查点），但 UI 与结算静音
      this.level.update(dt, this.player, ctx);

      if (this.player.sliding && this.player.speed > 12 && !this.attract) this._skidTrail();
    }

    /* 特效 */
    this.particles.update(dt);
    this.skids.update(dt);
    const sr = Math.min(1, this.player.speed / Math.max(1, this.player.bikeTopSpeed));
    this.speedLines.update(Math.max(0, sr - 0.62) * 2.6 + (boosting ? 0.35 : 0), this._time);
    this.env.update(this.player.s, path, this.camera.position, dt);
    this.env.positionGates(this.player.s, path);

    /* 引擎音 */
    const running = this.state === "play" || this.state === "countdown";
    if (running && this.player.speed > 0.5) {
      if (!this._engineOn) {
        this.audio.startEngine();
        this._engineOn = true;
      }
      this.audio.setEngine(this.player.engineRpm, advance && inp.throttle ? 1 : 0.32);
    } else if (this._engineOn) {
      this.audio.stopEngine();
      this._engineOn = false;
    }
  }

  /* ---------------- 输入合成 ---------------- */
  _readInput(dt) {
    if (this.autopilotTime > 0) {
      if (Number.isFinite(this.autopilotTime)) {
        this.autopilotTime -= dt;
        if (this.autopilotTime <= 0) {
          this.autopilotTime = 0;
          this.uiMuted = this.attract;
        }
      }
      return this._autoInput();
    }
    const s = this.input.state;
    const t = this.touch || {};
    const left = s.left || !!t.left;
    const right = s.right || !!t.right;
    let steer = (right ? 1 : 0) - (left ? 1 : 0);
    if (t.steer) steer = Math.max(-1, Math.min(1, steer + t.steer));
    return {
      throttle: s.throttle || !!t.throttle || (t.autoThrottle !== false),
      brake: s.brake || !!t.brake,
      nitro: s.nitro || !!t.nitro,
      slide: s.slide || !!t.slide,
      left, right, steer
    };
  }

  /** 自动驾驶：选最空的车道，躲车、用氮气 */
  _autoInput() {
    const path = this.level.path;
    const pl = this.player;
    const R = CFG.road;
    const laneW = (R.halfWidth * 2) / R.lanes;
    const look = 18 + pl.speed * 0.75;

    /* 每条车道前方「最近障碍」距离 */
    const dist = new Array(R.lanes).fill(999);
    const mark = (s, x, len) => {
      const ds = s - pl.s;
      if (ds < -2 || ds > look + 40) return;
      const lane = Math.max(0, Math.min(R.lanes - 1, Math.floor((x + R.halfWidth) / laneW)));
      dist[lane] = Math.min(dist[lane], Math.abs(ds) + len * 0.5);
      const near = (lane + 1 < R.lanes && x - laneXOf(lane + 1) < 2.2) ? lane + 1 : lane;
      if (near !== lane) dist[near] = Math.min(dist[near], Math.abs(ds) + len * 0.4);
    };
    const laneXOf = (l) => -R.halfWidth + laneW * (l + 0.5);
    for (const v of this.traffic.active) mark(v.s, v.x, v.len);
    for (const r of this.rivals.list) mark(r.s, r.x, 2.2);
    if (this.boss.active) mark(this.boss.s, this.boss.x, this.boss.spec.l);

    /* 目标车道：优先前方通畅且离自己近的 */
    const curLane = Math.max(0, Math.min(R.lanes - 1, Math.floor((pl.x + R.halfWidth) / laneW)));
    let bestLane = curLane;
    let bestScore = -1e9;
    for (let l = 0; l < R.lanes; l++) {
      const score = Math.min(look + 40, dist[l]) - Math.abs(l - curLane) * 9 +
        (l > 0 && l < R.lanes - 1 ? 4 : 0);
      if (score > bestScore) { bestScore = score; bestLane = l; }
    }
    /* 弯道：往内侧靠一点，避免被离心甩到护栏 */
    const curv = path.curvature(pl.s + 12);
    const targetX = laneXOf(bestLane) - Math.sign(curv) * 1.0;
    const dx = targetX - pl.x;
    const steer = Math.max(-1, Math.min(1, dx * 0.5 - pl.vx * 0.16));

    /* 油门：找正前方同车道最近的车，贴太近且还在逼近就收油 */
    let aheadD = 999;
    let aheadSpeed = pl.speed;
    for (const v of this.traffic.active) {
      const ds = v.s - pl.s;
      if (ds > 0 && ds < aheadD && Math.abs(v.x - pl.x) < 3.2) {
        aheadD = ds;
        aheadSpeed = v.speed;
      }
    }
    const closing = pl.speed - aheadSpeed;
    const brake = aheadD < 8 + pl.speed * 0.3 && closing > 6;

    return {
      throttle: !brake,
      brake,
      nitro: !brake && pl.nitro > 18 && aheadD > 55,
      slide: Math.abs(curv) > 0.012 && pl.speed > pl.bikeTopSpeed * 0.8,
      steer,
      left: steer < -0.25,
      right: steer > 0.25
    };
  }

  /* ---------------- 碰撞处理 ---------------- */
  _onTrafficHit(v, rel, side) {
    const fatal = this.player.applyImpact(rel, v.mass, { side });
    if (this.attract) {
      this.player.speed *= 0.82;
      this.shakeAmp = Math.min(CFG.camera.shakeMax, this.shakeAmp + 0.12);
      return;
    }
    if (fatal) {
      this.player.wreck({ onWreck: (p) => this._onWreck(p) });
    } else if (rel > 2) {
      this._hitFx(rel);
    }
  }

  _onRivalBump(r, rel) {
    if (this.attract) {
      this.player.speed *= 0.9;
      return;
    }
    const fatal = this.player.applyImpact(rel + 4, 1.1, { side: true });
    this._hitFx(rel + 4);
    if (fatal) this.player.wreck({ onWreck: (p) => this._onWreck(p) });
    r.speed *= 0.9;
  }

  _onNearMiss(v) {
    if (this.uiMuted) return;
    this.level.onNearMiss(v.w, this._ctx);
  }

  _hitFx(rel) {
    this.audio.play("crash", { vol: Math.min(1, 0.35 + rel * 0.02) });
    this.shakeAmp = Math.min(CFG.camera.shakeMax, this.shakeAmp + Math.min(0.32, rel * 0.01));
    const p = this._playerWorld(this._sample2);
    this.particles.emit(p.x, 0.9, p.z, 10, {
      color: "#ffd0a0", spread: 1.6, up: 3.2, life: 0.5, size: 0.2
    });
  }

  _onWreck(p) {
    if (this.attract) return;
    this.level.onWreck(p, this._ctx);
    this.track("wreck", { s: Math.round(p.s) });
  }

  _bossEvents() {
    const ctx = this._ctx;
    return {
      onDebrisHit: () => {
        const D = CFG.boss.debrisDamage * this.player.damageMul;
        this.player.health -= D;
        this.audio.play("crash", { vol: 0.8 });
        this.shakeAmp = 0.3;
        if (this.player.health <= 0 && !this.player.crashed) {
          this.player.wreck({ onWreck: (p) => this._onWreck(p) });
        }
      },
      onSlam: () => {
        this.audio.play("boss_slam", { vol: 0.8 });
        this.shakeAmp = Math.max(this.shakeAmp, 0.22);
      },
      onArmourHit: (dmg, usingNitro) => {
        this.audio.play("crash", { vol: 1 });
        this.shakeAmp = Math.max(this.shakeAmp, usingNitro ? 0.34 : 0.18);
        const p = this._playerWorld(this._sample2);
        this.particles.emit(p.x, 1.6, p.z, usingNitro ? 22 : 12, {
          color: usingNitro ? "#ffe08a" : "#ff8a60", spread: 2.2, up: 4.4, life: 0.6, size: 0.26
        });
        if (!this.uiMuted) this.ui.toast("toast_boss_hit", { v: Math.round(dmg) });
      },
      onOvertake: (n, goal) => {
        this.level.bossOvertakes = n;
        this.audio.play("nearmiss", { rate: 1.4 });
        if (!this.uiMuted) this.ui.toast("toast_boss_pass", { a: n, b: goal });
      },
      onCripple: () => {
        this.shakeAmp = 0.5;
        this.audio.play("crash", { vol: 1 });
      },
      onRammed: (dmg) => {
        this.player.health -= dmg * this.player.damageMul;
        this.audio.play("crash", { vol: 1 });
        this.shakeAmp = Math.max(this.shakeAmp, 0.4);
        if (this.player.health <= 0 && !this.player.crashed) {
          this.player.wreck({ onWreck: (p) => this._onWreck(p) });
        }
      }
    };
  }

  /* ---------------- 视觉小工具 ---------------- */
  _playerWorld(out) {
    const p = this.level.path.sample(this.player.s, this.player.x, out);
    return p;
  }

  _dustPuff() {
    const p = this._playerWorld(this._sample2);
    this.particles.emit(p.x, 0.25, p.z, 3, {
      color: this.env.th ? this.env.th.ground : "#cbb890",
      spread: 1.1, up: 1.6, life: 0.5, size: 0.3, gravity: 0.4
    });
  }

  _skidTrail() {
    const p = this._playerWorld(this._sample2);
    const h = this.level.path.heading(this.player.s);
    this.skids.drop(p.x, 0.02, p.z, -h, 1 + Math.abs(this.player.lean));
    if (Math.random() < 0.4) {
      this.particles.emit(p.x, 0.3, p.z, 2, {
        color: "#dfe6ee", spread: 0.8, up: 1.2, life: 0.7, size: 0.4, gravity: 0.6
      });
    }
  }

  /* ---------------- 相机 ---------------- */
  _snapCamera() {
    const C = CFG.camera;
    const path = this.level.path;
    const p = path.sample(this.player.s - C.back, this.player.x * 0.7, this._sample);
    this._camX = this.player.x * 0.7;
    this.camera.position.set(p.x, C.height, p.z);
    const t = path.sample(this.player.s + C.lookAhead, this.player.x, this._sample2);
    this.camera.lookAt(t.x, 1.4, t.z);
  }

  _updateCamera(dt) {
    const C = CFG.camera;
    const path = this.level.path;
    const pl = this.player;
    const sr = Math.min(1, pl.speed / Math.max(1, pl.bikeTopSpeed));

    const wantX = pl.x * (this.attract ? 0.55 : 0.72);
    this._camX += (wantX - this._camX) * Math.min(1, C.steerFollow * 55 * dt);
    const back = C.back + sr * 1.4;
    const p = path.sample(pl.s - back, this._camX, this._sample);

    /* 震屏 */
    this.shakeAmp = Math.max(0, this.shakeAmp - C.shakeDecay * dt * (0.35 + this.shakeAmp));
    if (pl.offroad && pl.speed > 8) this.shakeAmp = Math.max(this.shakeAmp, CFG.physics.offroadShake * 0.6);
    const sh = this.shakeAmp;
    const jx = (Math.sin(this._time * 61) + Math.sin(this._time * 27)) * 0.5 * sh;
    const jy = (Math.cos(this._time * 71) + Math.sin(this._time * 33)) * 0.5 * sh;

    this.camera.position.set(
      p.x + jx,
      C.height + Math.sin(this._time * 2.2) * 0.05 + jy + (pl.crashed ? -0.6 : 0),
      p.z
    );

    const look = path.sample(pl.s + C.lookAhead + sr * 6, pl.x * 0.85, this._sample2);
    this.camera.lookAt(look.x + jx * 0.4, 1.35 + sh * 0.6, look.z);

    const targetFov = C.fov + sr * C.fovSpeedAdd + (pl.boosting ? C.nitroFovAdd : 0);
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, 4.5 * dt);
    this.camera.updateProjectionMatrix();
  }

  /* ---------------- HUD ---------------- */
  _updateHud() {
    if (this.uiMuted) return;
    const snap = this.snapshot();
    this.ui.updateHUD(snap);
    if (!this._warnedTime && snap.timeLeft > 0 && snap.timeLeft < CFG.modes.timeWarn) {
      this._warnedTime = true;
      this.ui.toast("warning_time");
    }
  }

  /* ---------------- 结算 ---------------- */
  _checkOutcome() {
    const L = this.level;
    if (!L.outcome) return;
    if (this.attract || this.uiMuted) {
      // 演示模式：不出结算页，直接满血继续跑
      L.resumeAfterRevive(this.player);
      if (Number.isFinite(this.autopilotTime)) this.autopilotTime = Math.max(this.autopilotTime, 5);
      return;
    }
    if (this._resultDelay <= 0) {
      if (this.player.crashed && L.outcome.ok === false && L.outcome.reasonKey === "lose_wreck") {
        this._resultDelay = 1.1; // 等摔车动画播完
        return;
      }
      this._finishRun();
      return;
    }
    this._resultDelay -= 1 / 60;
    if (this._resultDelay <= 0) this._finishRun();
  }

  _finishRun() {
    const L = this.level;
    const r = L.result;
    this.level.outcome = null;
    this.state = "result";
    this.lastResult = r;
    this.input.clear();
    if (this._engineOn) {
      this.audio.stopEngine();
      this._engineOn = false;
    }
    this.audio.stopMusic(false);
    if (r.ok) this.audio.playMusic("bgm_victory");

    const st = this.save.state;
    st.totalRuns++;
    st.totalWrecks += r.wrecks;
    st.totalNearMiss += r.nearMiss;
    this.save.addDistance(r.distance);
    this.save.setTopSpeed(r.topSpeed);
    if (r.ok) {
      if (r.mode === "career") {
        this.save.recordClear(r.levelId, r.time, r.perfect);
        this.save.unlockLevel(r.levelId + 1);
        this.ads.onLevelCleared();
      }
    } else if (r.mode === "quick") {
      r.newBest = this.save.setQuickBest(r.distance);
    }
    this.save.addCash(r.cash);
    this.save.save();

    if (r.ok) {
      this.track("win", { level: r.levelId, distance: r.distance, cash: r.cash, time: Math.round(r.time) });
      this.ui.showWin(r);
    } else if (r.mode === "quick") {
      this.track("fail", { mode: "quick", distance: r.distance });
      this.ui.showQuickOver(r);
    } else {
      this.track("fail", { level: r.levelId, reason: r.reasonKey, distance: r.distance });
      this.ui.showLose(r);
    }
    this._maybeInterstitial(r);
  }

  async _maybeInterstitial(r) {
    if (!r.ok || this.mode === "quick") return;
    try {
      await this.ads.interstitial("stageClear", { level: r.levelId });
    } catch (e) {
      /* 插屏失败不影响结算 */
    }
  }

  /* ============================ 快照 ============================ */
  snapshot() {
    const L = this.level;
    const pl = this.player;
    const sr = Math.min(1, pl.speed / Math.max(1, pl.bikeTopSpeed));
    return {
      state: this.state,
      mode: L.mode,
      levelId: L.def.id,
      levelName: this.i18n.t(L.def.nameKey),
      goal: L.goal,
      theme: L.theme,
      weather: L.weather,
      distance: Math.round(pl.s),
      targetDistance: Number.isFinite(L.finishS) ? L.finishS : 0,
      speedKmh: Math.round(pl.speedKmh),
      topSpeedKmh: Math.round(pl.topSpeedSeen),
      speed01: sr,
      gear: pl.gear,
      rpm: pl.engineRpm,
      timeLeft: L.timeLeft,
      timeLimit: L.timeLimit,
      nitro01: pl.nitro01,
      health01: pl.health01,
      lives: pl.lives,
      crashed: pl.crashed,
      invuln: pl.invuln > 0,
      offroad: pl.offroad,
      sliding: pl.sliding,
      boosting: pl.boosting,
      cash: L.cash,
      coins: L.coins,
      combo: L.combo,
      comboMax: L.comboMax,
      nearMiss: L.nearMiss,
      overtakes: L.overtakes,
      position: L.goal === "position" && this.rivals.list.length ? this.rivals.positionOf(pl) : 1,
      topN: L.def.topN || 0,
      rivalCount: this.rivals.list.length,
      trafficCount: this.traffic.active.length,
      progress01: L.progress01(pl),
      wrecked: pl.wreckCount,
      countdown: this.state === "countdown" ? Math.max(0, this.countdown) : 0,
      bossActive: L.goal === "boss" && L.bossTriggered && L.stage !== "over",
      bossIndex: L.bossIndex == null ? 0 : L.bossIndex,
      bossHp: this.boss.hp || 0,
      bossMaxHp: this.boss.spec ? this.boss.spec.hp : 0,
      bossHp01: this.boss.maxHp ? this.boss.hp01 : 0,
      bossOvertakes: L.bossOvertakes,
      bossOvertakeGoal: L.bossOvertakeGoal,
      stage: L.stage,
      fps: Math.round(this._fpsAvg),
      name: this.save.state.name
    };
  }

  _render() {
    this.renderer.render(this.scene, this.camera);
  }

  /* ============================ ctx 给 level 用 ============================ */
  _makeCtx() {
    const self = this;
    return {
      get env() { return self.env; },
      get traffic() { return self.traffic; },
      get rivals() { return self.rivals; },
      get boss() { return self.boss; },
      get pickups() { return self.pickups; },
      get lowFx() { return self.lowFx; },
      get i18n() { return self.i18n; },
      playerPos() {
        return self._playerWorld(self._sample2);
      },
      toast(key, vars) {
        if (self.uiMuted) return;
        self.ui.toast(key, vars);
      },
      sfx(name, opts) {
        if (self.uiMuted) return;
        self.audio.play(name, opts);
      },
      music(name) {
        if (self.uiMuted) return;
        self.audio.playMusic(name);
      },
      shake(v) {
        self.shakeAmp = Math.min(CFG.camera.shakeMax, self.shakeAmp + v);
      },
      burst(x, y, z, opts) {
        self.particles.emit(x, y, z, (opts && opts.count) || 8, opts);
      },
      i18nText(key) {
        return self.i18n.t(key);
      }
    };
  }
}

export default Game;
