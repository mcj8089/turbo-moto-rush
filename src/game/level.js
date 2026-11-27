/**
 * 关卡运行时
 * ------------------------------------------------------------------
 * 只管「这一局要打什么、赚多少」，不碰渲染和输入。
 * 三种目标：
 *   distance —— 限时跑完 def.distance 米（过终点门）
 *   position —— 在 def.distance 米内抢到 topN 名次
 *   boss     —— 跑到 bossStart 触发 BOSS，打空装甲或完成 N 次超越后
 *               终点门出现在前方 320 米，骑过去即过关
 *   endless  —— 无尽冲刺：没有终点，摔倒次数用完即结束，难度按里程升档
 */

import { GAME_CONFIG as CFG } from "../../config/game.config.js";
import { RoadPath } from "./road.js";
import { ENDLESS_THEMES, getLevel } from "../../config/levels.js";

const CHECKPOINT_RATIOS = [0.25, 0.5, 0.75];
const PICKUP_AHEAD = 240;
const FINISH_AFTER_BOSS = 320;

export class Level {
  constructor() {
    this.def = getLevel(1);
    this.mode = "career"; // career | quick
    this.goal = "distance";
    this.path = null;
    this.theme = "coast";
    this.weather = "clear";

    this.finishS = 0;
    this.timeLimit = 0;
    this.timeLeft = 0;
    this.stage = "cruise"; // cruise | boss | victory | over

    /* 经济 / 统计 */
    this.cash = 0;
    this.coins = 0;
    this.nearMiss = 0;
    this.combo = 0;
    this.comboMax = 0;
    this.comboTimer = 0;
    this.overtakes = 0;
    this.repairs = 0;

    /* BOSS */
    this.bossIndex = null;
    this.bossStart = 0;
    this.bossTriggered = false;
    this.bossOvertakes = 0;
    this.bossOvertakeGoal = 0;

    /* 内部游标 */
    this._gates = [];
    this._coinS = 0;
    this._nitroS = 0;
    this._kitS = 0;
    this._tier = 0;
    this._distanceCash = 0;
    this.outcome = null;
    this.result = null;
    this.elapsed = 0;
    this._savedStage = null;
  }

  /* ------------------------------ 装载 ------------------------------ */
  /**
   * @param {object} def 关卡数据（levels.js 的对象，或 quick 模式的合成对象）
   * @param {object} opts { mode }
   */
  load(def, opts) {
    const o = opts || {};
    this.def = def;
    this.mode = o.mode || "career";
    this.goal = def.goal || "distance";
    this.theme = def.theme || "coast";
    this.weather = def.weather || "clear";

    const endless = this.mode === "quick";
    this.finishS = endless ? Infinity : def.distance;
    this.timeLimit = endless ? 0 : def.timeLimit;
    this.timeLeft = this.timeLimit;
    this.bossIndex = this.goal === "boss" ? def.boss || 0 : null;
    this.bossStart = this.goal === "boss"
      ? Math.round(def.distance * 0.52)
      : Infinity;

    const curve = def.curve || { amp: 1, freq: 1, seed: 7 };
    // BOSS 在 distance 的一半处，打完还要跑 FINISH_AFTER_BOSS，所以按终点算就够
    const span = endless ? 2600 : def.distance + FINISH_AFTER_BOSS;
    this.path = new RoadPath({
      amp: curve.amp,
      freq: curve.freq,
      seed: curve.seed || def.id * 13,
      maxCurve: CFG.road.maxCurve,
      length: span
    });

    this.resetRun();
    return this;
  }

  resetRun() {
    this.cash = 0;
    this.coins = 0;
    this.nearMiss = 0;
    this.combo = 0;
    this.comboMax = 0;
    this.comboTimer = 0;
    this.overtakes = 0;
    this.repairs = 0;
    this.stage = "cruise";
    this.bossTriggered = false;
    this.bossOvertakes = 0;
    this.bossOvertakeGoal = this.bossIndex != null
      ? CFG.bosses[this.bossIndex].overtakes
      : 0;
    this._coinS = 60;
    this._nitroS = 120;
    this._kitS = 260;
    this._tier = 0;
    this._distanceCash = 0;
    this.outcome = null;
    this.result = null;
    this.elapsed = 0;
    this._savedStage = null;
    this.timeLeft = this.timeLimit;
  }

  /** 检查点 / 终点门（env 必须先 setTheme） */
  placeGates(env) {
    env.clearGates();
    this._gates = [];
    if (this.mode === "quick") return;
    if (this.goal === "boss") {
      CHECKPOINT_RATIOS.slice(0, 2).forEach((r) => {
        const s = Math.round(this.bossStart * r);
        this._gates.push({ s, kind: "checkpoint", done: false });
        env.addGate(s, "checkpoint");
      });
      return; // 终点门等 BOSS 打完再放
    }
    CHECKPOINT_RATIOS.forEach((r) => {
      const s = Math.round(this.finishS * r);
      this._gates.push({ s, kind: "checkpoint", done: false });
      env.addGate(s, "checkpoint");
    });
    this._gates.push({ s: this.finishS, kind: "finish", done: false });
    env.addGate(this.finishS, "finish");
  }

  /* ------------------------------ 每帧 ------------------------------ */
  /**
   * @param {number} dt
   * @param {Racer} player
   * @param {object} ctx { env, traffic, rivals, boss, pickups, toast, sfx, music, shake, burst }
   */
  update(dt, player, ctx) {
    if (this.stage === "over") return;
    this.elapsed += dt;

    /* 连击窗口 */
    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    /* 里程换现金 */
    const earned = player.speed * dt * CFG.economy.distanceCashRate;
    this._distanceCash += earned;
    if (this._distanceCash >= 1) {
      const add = Math.floor(this._distanceCash);
      this._distanceCash -= add;
      this.cash += add;
    }

    /* 计时 */
    if (this.timeLimit > 0) {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
    }

    this._extendPath(player);
    this._spawnPickups(player, ctx);
    this._checkGates(player, ctx);

    if (this.goal === "boss") this._updateBossPhase(player, ctx);
    else if (this.mode === "quick") this._updateEndless(player, ctx);
    else this._updateNormalGoal(player, ctx);

    if (player.lives <= 0 && !player.crashed) {
      this._lose("lose_wreck", player, ctx);
    }
  }

  _extendPath(player) {
    if (this.mode === "quick") this.path.extend(player.s + 2600);
  }

  /* ---------------- 拾取物生成与吸附 ---------------- */
  _spawnPickups(player, ctx) {
    const P = CFG.pickups;
    const ahead = player.s + PICKUP_AHEAD;
    const mul = this.def.coinMul || 1;
    const coinGap = P.coinEvery / mul;
    let guard = 0;
    while (this._coinS < ahead && guard++ < 24) {
      ctx.pickups.spawn("coin", this._coinS, this._laneX(this._coinS), this.path);
      this._coinS += coinGap * (0.65 + Math.random() * 0.9);
    }
    guard = 0;
    while (this._nitroS < ahead && guard++ < 6) {
      ctx.pickups.spawn("nitro", this._nitroS, this._laneX(this._nitroS), this.path);
      this._nitroS += P.nitroEvery * (0.75 + Math.random() * 0.7);
    }
    guard = 0;
    while (this._kitS < ahead && guard++ < 4) {
      ctx.pickups.spawn("kit", this._kitS, this._laneX(this._kitS), this.path);
      this._kitS += P.kitEvery * (0.8 + Math.random() * 0.6);
    }
  }

  _laneX(s) {
    const R = CFG.road;
    const laneW = (R.halfWidth * 2) / R.lanes;
    const lane = Math.floor(Math.random() * R.lanes);
    // 让金币偶尔排成一条斜线，视觉上更「有路线」
    const wob = Math.sin(s * 0.03) * laneW * 0.3;
    return Math.max(-R.halfWidth + 1, Math.min(R.halfWidth - 1, -R.halfWidth + laneW * (lane + 0.5) + wob));
  }

  /** 拾取判定 + 磁吸，由 game.js 每帧调用（PickupPool.update 的回调） */
  collectPickup(it, player, ctx) {
    const P = CFG.pickups;
    const ds = it.s - player.s;
    if (ds > P.magnetRadius * 3 && ds < 26 && Math.abs(it.x - player.x) < P.magnetRadius * 1.8) {
      it.x += (player.x - it.x) * 0.16;
    }
    if (Math.abs(ds) < 2.1 && Math.abs(it.x - player.x) < 1.5) {
      this._take(it, player, ctx);
      return true;
    }
    return false;
  }

  _take(it, player, ctx) {
    it.alive = false;
    it.root.visible = false;
    const E = CFG.economy;
    const mul = 1 + this.combo * E.comboStep;
    const p = this.path.sample(it.s, it.x);
    if (it.kind === "coin") {
      this.coins++;
      this.cash += Math.round(E.coinValue * mul);
      ctx.sfx("coin", { rate: 1 + Math.min(6, this.combo) * 0.05 });
      ctx.burst(p.x, 0.7, p.z, { color: "#ffd54a", count: 6, up: 3.2, life: 0.5, size: 0.16 });
    } else if (it.kind === "nitro") {
      player.addNitro(CFG.nitro.pickupFill);
      ctx.sfx("pickup_nitro");
      ctx.burst(p.x, 0.8, p.z, { color: "#22d3ee", count: 10, up: 4.2, life: 0.6, size: 0.2 });
    } else {
      player.repair(CFG.economy.repairKitValue);
      this.repairs++;
      ctx.sfx("repair");
      ctx.burst(p.x, 0.8, p.z, { color: "#ffffff", count: 8, up: 3.6, life: 0.55, size: 0.18 });
    }
  }

  /* ---------------- 龙门架 / 检查点 ---------------- */
  _checkGates(player, ctx) {
    for (const g of this._gates) {
      if (g.done || player.s < g.s) continue;
      g.done = true;
      if (g.kind === "finish") {
        this._finish(player, ctx);
        return;
      }
      player.addNitro(CFG.nitro.capacity * 0.18);
      const bonus = Math.round((this.def.reward || 300) * 0.12);
      this.cash += bonus;
      ctx.sfx("checkpoint");
      ctx.toast("toast_checkpoint", { v: bonus });
      ctx.shake(0.12);
    }
  }

  /* ---------------- 各目标推进 ---------------- */
  _updateNormalGoal(player, ctx) {
    if (this.timeLimit > 0 && this.timeLeft <= 0) {
      this._lose("lose_time", player, ctx);
    }
  }

  _updateEndless(player, ctx) {
    const E = CFG.modes.endless;
    const tier = Math.min(E.maxTier, Math.floor(player.s / E.stepDistance));
    if (tier !== this._tier) {
      this._tier = tier;
      ctx.traffic.configure({
        count: E.trafficBase + tier * E.trafficPerTier,
        tier,
        night: this.theme === "city" || this.theme === "neon"
      });
      const theme = ENDLESS_THEMES[tier % ENDLESS_THEMES.length];
      if (theme !== this.theme) {
        this.theme = theme;
        ctx.env.setTheme(theme, tier % 4 === 2 ? "night" : "clear", { lowFx: ctx.lowFx });
      }
      ctx.toast("quick_tier_up", { n: tier + 1 });
      ctx.shake(0.1);
    }
  }

  _updateBossPhase(player, ctx) {
    if (!this.bossTriggered) {
      if (player.s < this.bossStart) {
        if (this.timeLimit > 0 && this.timeLeft <= 0) this._lose("lose_time", player, ctx);
        return;
      }
      this.bossTriggered = true;
      this.stage = "boss";
      ctx.boss.load(this.bossIndex, this.path);
      ctx.boss.start(player.s);
      this.bossOvertakeGoal = ctx.boss.goal;
      ctx.traffic.enabled = false;
      ctx.traffic.clear();
      ctx.music("bgm_boss");
      ctx.toast("toast_boss_intro", { name: ctx.i18nText(CFG.bosses[this.bossIndex].nameKey) });
      ctx.shake(0.3);
      return;
    }

    if (this.stage === "boss") {
      this.bossOvertakes = ctx.boss.overtakes;
      if (ctx.boss.done || ctx.boss.crippled) {
        this.stage = "victory";
        ctx.boss.crippled = true;
        ctx.boss.speed = 0;
        ctx.env.addGate(player.s + FINISH_AFTER_BOSS, "finish");
        this._gates.push({ s: player.s + FINISH_AFTER_BOSS, kind: "finish", done: false });
        ctx.toast("toast_boss_beat");
        ctx.sfx("checkpoint");
        ctx.music("bgm_race");
        ctx.traffic.enabled = true;
        ctx.traffic.configure({ count: Math.round((this.def.traffic || 10) * 0.6) });
      } else if (this.timeLimit > 0 && this.timeLeft <= 0) {
        this._lose("lose_time", player, ctx);
      }
      return;
    }

    if (this.stage === "victory" && this.timeLimit > 0 && this.timeLeft <= 0) {
      this._lose("lose_time", player, ctx);
    }
  }

  /* ---------------- 复活（看广告后继续） ---------------- */
  /** 保留里程、掉一半现金、给回车命；时间关卡补一点钟 */
  resumeAfterRevive(player) {
    this.outcome = null;
    this.result = null;
    this.cash = Math.round(this.cash * 0.5);
    this.combo = 0;
    this.stage = this._savedStage || (this.goal === "boss" && this.bossTriggered ? "boss" : "cruise");
    this._savedStage = null;
    if (this.timeLimit > 0) this.timeLeft = Math.max(this.timeLeft, 10);
    player.reviveFull();
  }

  /* ---------------- 结算 ---------------- */
  progress01(player) {
    if (this.mode === "quick") return Math.min(1, player.s / (CFG.modes.endless.stepDistance * 4));
    if (this.goal === "boss") {
      const total = this.bossStart + FINISH_AFTER_BOSS;
      return Math.max(0, Math.min(1, player.s / total));
    }
    return Math.max(0, Math.min(1, player.s / this.finishS));
  }

  _finish(player, ctx) {
    if (this.stage === "over") return;
    this._savedStage = this.stage;
    this.stage = "over";
    const E = CFG.economy;
    const D = this.def;
    const position = this.goal === "position" && ctx.rivals.list.length
      ? ctx.rivals.positionOf(player)
      : 1;
    const perfect = player.wreckCount === 0;

    if (this.goal === "position" && D.topN && position > D.topN) {
      this._lose("lose_position", player, ctx, { position });
      return;
    }

    let bonus = { level: D.reward || 200, time: 0, position: 0, boss: 0, perfect: 0 };
    if (this.timeLimit > 0) bonus.time = Math.round(this.timeLeft * E.timeBonusRate);
    bonus.position = E.positionBonus[position] || 0;
    if (this.goal === "boss") bonus.boss = E.bossBonus;
    if (perfect) bonus.perfect = E.perfectBonus;
    const total = this.cash + Object.values(bonus).reduce((a, b) => a + b, 0);

    let stars = 1;
    if (this.timeLimit > 0 && this.timeLeft > this.timeLimit * 0.28) stars++;
    if (perfect || this.comboMax >= 4) stars++;
    if (this.goal === "position" && position === 1) stars = Math.min(3, stars + 1);

    this.result = {
      ok: true,
      mode: this.mode,
      levelId: D.id,
      goal: this.goal,
      distance: Math.round(player.s),
      time: this.elapsed,
      timeLeft: this.timeLeft,
      cash: total,
      runCash: this.cash,
      bonus,
      coins: this.coins,
      nearMiss: this.nearMiss,
      comboMax: this.comboMax,
      position,
      topSpeed: Math.round(player.topSpeedSeen),
      wrecks: player.wreckCount,
      perfect,
      stars: Math.min(3, stars),
      overtakes: this.overtakes,
      bossOvertakes: this.bossOvertakes
    };
    this.cash = total;
    this.outcome = { ok: true };
    ctx.sfx("checkpoint");
  }

  _lose(reasonKey, player, ctx, extra) {
    if (this.stage === "over") return;
    this._savedStage = this.stage;
    this.stage = "over";
    const E = CFG.economy;
    this.result = Object.assign({
      ok: false,
      mode: this.mode,
      levelId: this.def.id,
      goal: this.goal,
      reasonKey,
      distance: Math.round(player.s),
      time: this.elapsed,
      cash: this.cash,
      coins: this.coins,
      nearMiss: this.nearMiss,
      comboMax: this.comboMax,
      topSpeed: Math.round(player.topSpeedSeen),
      wrecks: player.wreckCount,
      position: this.goal === "position" && ctx.rivals.list.length ? ctx.rivals.positionOf(player) : 1,
      progress: this.progress01(player),
      overtakes: this.overtakes,
      bossOvertakes: this.bossOvertakes,
      bossHp: ctx.boss.maxHp ? ctx.boss.hp01 : 0
    }, extra || {});
    this.outcome = { ok: false, reasonKey };
    ctx.sfx("wipeout");
  }

  /* ---------------- 事件回调（game.js 把 collision 事件转过来） ---------------- */
  /** 近失：擦着车身过去 */
  onNearMiss(strength, ctx) {
    const E = CFG.economy;
    this.nearMiss++;
    this.combo = Math.min(E.comboMax, this.combo + 1);
    this.comboMax = Math.max(this.comboMax, this.combo);
    this.comboTimer = E.comboWindow;
    const gain = Math.round(E.nearMissBonus * (1 + this.combo * E.comboStep));
    this.cash += gain;
    ctx.toast(this.combo > 1 ? "toast_combo" : "toast_nearmiss", {
      m: this.combo,
      v: gain
    });
    ctx.sfx("nearmiss", { rate: 1 + this.combo * 0.06 });
    const p = ctx.playerPos();
    ctx.burst(p.x, 0.9, p.z, { color: "#fff3b0", count: 5, up: 2.4, life: 0.42, size: 0.14 });
  }

  onOvertake(name, ctx) {
    this.overtakes++;
    const gain = Math.round(CFG.economy.nearMissBonus * 1.5);
    ctx.toast("toast_overtake", { name: name || "rider", v: gain });
    this.cash += gain;
    ctx.sfx("nearmiss", { rate: 1.35, vol: 0.7 });
  }

  /** 摔倒 / 大撞 */
  onWreck(player, ctx, kind) {
    const p = ctx.playerPos();
    ctx.sfx(kind === "boss" ? "crash" : "wipeout");
    ctx.burst(p.x, 1.0, p.z, { color: "#ff7043", count: 26, up: 6.5, life: 1.1, size: 0.34, spread: 3.2 });
    ctx.burst(p.x, 0.4, p.z, { color: "#2a2a2e", count: 16, up: 2.2, life: 1.4, size: 0.5, gravity: -1 });
    ctx.shake(0.5);
    ctx.toast("toast_wreck", { left: player.lives });    if (this.timeLimit > 0) {
      this.timeLeft = Math.max(0, this.timeLeft - CFG.damage.wreckTimePenalty);
    }
  }

  /** 小刮蹭 */
  onGraze(ctx) {
    ctx.sfx("scrape", { vol: 0.6 });
    const p = ctx.playerPos();
    ctx.burst(p.x, 0.6, p.z, { color: "#ffd0a0", count: 4, up: 1.6, life: 0.3, size: 0.12 });
    ctx.shake(0.08);
  }

  onImpactDamage(rel, ctx) {
    ctx.sfx("crash");
    const p = ctx.playerPos();
    ctx.burst(p.x, 0.9, p.z, { color: "#ffb0a0", count: 12, up: 3.4, life: 0.6, size: 0.22, spread: 2 });
    ctx.shake(Math.min(0.4, rel * 0.012));
  }
}

export default Level;
