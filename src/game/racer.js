/**
 * 玩家摩托物理
 * ------------------------------------------------------------------
 * 坐标系：里程 s（沿 -Z 前进）+ 横向偏移 x（相对道路中心线，右为正）。
 * 这是「arcade 赛道」常用的一维推进 + 横向滑移模型：稳定、好调、易做碰撞。
 *
 * 关键手感：
 *   - 功率曲线 (1 - v/vmax)：越接近极速加速越弱，氮气抬高 vmax；
 *   - 离心漂移：弯道会把车往外侧推（vx += -k·curv·v²），必须反向压把，
 *     这样「弯道」才有操作，而不是自动跟着路走；
 *   - 横向权限随速度下降：高速只能微调，低速能大角度穿插车流；
 *   - 侧滑刹车（空格）：横向权限↑、抓地↓、掉速、冒烟，用于急弯救场。
 */

import { GAME_CONFIG as CFG } from "../../config/game.config.js";

const BIKE_LEN = 2.2;
const BIKE_W = 0.85;

export class Racer {
  constructor() {
    const P = CFG.physics;
    this.s = 0;
    this.x = 0;
    this.vx = 0;
    this.speed = 0;
    this.lean = 0;
    this.yaw = 0;
    this.boosting = false;
    this.offroad = false;
    this.sliding = false;

    this.health = CFG.damage.maxHealth;
    this.maxHealth = CFG.damage.maxHealth;
    this.lives = CFG.damage.crashLives;
    this.nitro = CFG.nitro.startFill;
    this.nitroMax = CFG.nitro.capacity;

    this.crashed = false;
    this.crashTimer = 0;
    this.invuln = 0;
    this.wreckCount = 0;
    this.topSpeedSeen = 0;
    this.distance = 0;
    this.time = 0;
    this.engineRpm = 0;
    this.gear = 1;

    this.bike = null;
    this.upgrades = { engine: 0, grip: 0, armor: 0, nitro: 0 };
    this.gripMul = 1;
    this.damageMul = 1;
    this.gearTimer = 0;
    this.wheelSpin = 0;
  }

  /* ---------------------------- 配置 ---------------------------- */
  configure(bikeSpec, upgrades, weatherKey) {
    this.bike = bikeSpec;
    this.upgrades = Object.assign({ engine: 0, grip: 0, armor: 0, nitro: 0 }, upgrades || {});
    const u = this.upgrades;
    this.powerMul = 1 + u.engine * CFG.economy.upgrades.engine.step;
    this.gripMul = 1 + u.grip * CFG.economy.upgrades.grip.step;
    this.damageMul = Math.max(0.3, 1 - u.armor * CFG.economy.upgrades.armor.step);
    this.nitroMax = CFG.nitro.capacity * (1 + u.nitro * CFG.economy.upgrades.nitro.step);
    this.maxHealth = CFG.damage.maxHealth;
    this.lives = CFG.damage.crashLives + (u.armor >= CFG.economy.armorExtraLife ? 1 : 0);

    // 天气改抓地
    this.weatherGrip = 1;
    if (weatherKey === "rain") this.weatherGrip = 0.82;
    else if (weatherKey === "storm") this.weatherGrip = 0.74;
    else if (weatherKey === "fog") this.weatherGrip = 0.93;
  }

  reset(startX) {
    this.s = 0;
    this.x = startX || 0;
    this.vx = 0;
    this.speed = 0;
    this.lean = 0;
    this.yaw = 0;
    this.health = this.maxHealth;
    this.nitro = CFG.nitro.startFill * (this.nitroMax / CFG.nitro.capacity);
    this.crashed = false;
    this.crashTimer = 0;
    this.invuln = 0;
    this.wreckCount = 0;
    this.topSpeedSeen = 0;
    this.distance = 0;
    this.time = 0;
    this.offroad = false;
    this.sliding = false;
    this.boosting = false;
  }

  /* ---------------------------- 派生数值 ---------------------------- */
  get bikeTopSpeed() {
    const b = this.bike || { topSpeed: 208, accel: 0.86 };
    return (b.topSpeed / 3.6) * this.powerMul;
  }

  get accelRef() {
    const b = this.bike || { accel: 0.86 };
    return CFG.physics.accelTime / b.accel;
  }

  get speedKmh() {
    return this.speed * 3.6;
  }

  /** 当前有效极速（含氮气） */
  effectiveTop(boost) {
    const top = this.bikeTopSpeed;
    return boost ? top * CFG.nitro.multiplier * (this.bike ? this.bike.nitroMul : 1) : top;
  }

  /* ---------------------------- 每帧 ---------------------------- */
  /**
   * @param {number} dt
   * @param {object} input { throttle, brake, left, right, nitro, slide, steer }
   * @param {RoadPath} path
   * @param {object} out 收集事件 { onWreck, onGraze, onSlide }
   */
  update(dt, input, path, out) {
    const o = out || {};
    const P = CFG.physics;
    const D = CFG.damage;
    this.time += dt;
    if (this.invuln > 0) this.invuln -= dt;

    if (this.crashed) {
      this._updateCrash(dt, path, o);
      return this;
    }

    /* ---------- 氮气 ---------- */
    const wantBoost =
      !!input.nitro && this.nitro > 0.5 && this.speed > CFG.nitro.minUseSpeed && !this.crashed;
    this.boosting = wantBoost;
    if (wantBoost) {
      this.nitro = Math.max(0, this.nitro - CFG.nitro.drainRate * dt);
    } else {
      this.nitro = Math.min(this.nitroMax, this.nitro + CFG.nitro.regenRate * dt);
    }

    /* ---------- 纵向 ---------- */
    const top = this.effectiveTop(this.boosting);
    const kP = (2.3 * this.bikeTopSpeed) / this.accelRef;
    let a = 0;
    if (input.throttle) {
      const boostAccel = this.boosting ? CFG.nitro.accelMultiplier : 1;
      a += kP * this.powerMul * boostAccel * Math.max(0, 1 - this.speed / Math.max(1, top));
    } else if (!input.brake) {
      a -= P.engineBrake * Math.min(1, this.speed / Math.max(1, top)) * 2.2;
    }
    if (input.brake) a -= P.brakeDecel;
    if (input.slide) a -= P.brakeDecel * 0.42;
    a -= P.dragCoef * this.speed * this.speed * (this.boosting ? 0.82 : 1);
    if (this.speed > 0.2) a -= P.rollResist * 0.4;

    /* ---------- 横向 ---------- */
    const speedRatio = Math.min(1, this.speed / Math.max(1, this.bikeTopSpeed));
    this.offroad = Math.abs(this.x) > CFG.road.halfWidth;
    const slide = !!input.slide && this.speed > 8;
    this.sliding = slide;

    let auth = P.steerRate * this.gripMul * this.weatherGrip * (1 - 0.44 * speedRatio);
    if (slide) auth *= 1.55;
    if (this.offroad) auth *= 0.62;
    if (this.boosting) auth *= 1 - P.boostGripLoss;
    const targetVx = input.steer * auth;
    const resp = 1 - Math.exp(-(slide ? 9.5 : 6.4) * dt);
    this.vx += (targetVx - this.vx) * resp;

    // 离心：弯道把车往外推（曲率现在是真实半径，系数相应放大才有手感）
    const curv = path.curvature(this.s);
    const centrifugal = curv * this.speed * this.speed * 0.2 / (this.gripMul * this.weatherGrip);
    this.vx -= centrifugal * dt;
    // 侧滑时抓地更差，甩尾更狠
    if (slide) this.vx *= 1 - 0.6 * dt;

    if (this.offroad) {
      a -= P.offroadDrag * Math.min(1, (Math.abs(this.x) - CFG.road.halfWidth) / 2.2);
      if (this.speed > 6 && Math.random() < dt * 22 && o.onDust) o.onDust(this);
    }

    this.speed = Math.max(0, this.speed + a * dt);
    this.s += this.speed * dt;
    this.x += this.vx * dt;
    this.distance = this.s;
    if (this.speedKmh > this.topSpeedSeen) this.topSpeedSeen = this.speedKmh;

    /* ---------- 护栏 ---------- */
    const lim = CFG.road.barrier - 0.5;
    if (Math.abs(this.x) > lim) {
      const hitSpeed = Math.abs(this.vx) + this.speed * 0.12;
      this.x = Math.sign(this.x) * lim;
      this.vx = -this.vx * 0.34;
      if (this.invuln <= 0 && hitSpeed > 3.2) {
        const dmg = (hitSpeed - 2) * D.perSpeedDamage * 0.5 * this.damageMul;
        this.health -= dmg;
        if (o.onGraze) o.onGraze(this, dmg);
        if (this.health <= 0) this._beginWreck(o);
      }
    }

    /* ---------- 姿态 ---------- */
    const leanTarget =
      Math.max(-1, Math.min(1, this.vx / Math.max(6, auth) + input.steer * 0.16)) * P.leanMax *
      (this.offroad ? 0.6 : 1);
    this.lean += (leanTarget - this.lean) * Math.min(1, P.leanFollow * dt);
    this.yaw = -this.lean * 0.42;

    /* ---------- 转速 / 挡位（给引擎音和 HUD 用） ---------- */
    const gearCount = 6;
    const ratio = Math.min(1, this.speed / Math.max(1, this.bikeTopSpeed));
    this.gear = Math.max(1, Math.min(gearCount, Math.floor(ratio * gearCount) + 1));
    const inGear = (ratio * gearCount) % 1;
    this.engineRpm = 0.16 + inGear * 0.7 + ratio * 0.18 + (this.boosting ? 0.14 : 0);
    this.wheelSpin += (this.speed / 0.33) * dt;

    return this;
  }

  /* ---------------------------- 伤害 ---------------------------- */
  /**
   * 撞击伤害。relSpeed = 与障碍的相对速度差（m/s）。
   * 返回 true 表示这次撞导致摔车。
   */
  applyImpact(relSpeed, massRatio, opts) {
    const D = CFG.damage;
    const o = opts || {};
    if (this.crashed || this.invuln > 0) return false;
    let rel = Math.max(0, relSpeed - D.relSpeedThreshold);
    if (o.side) rel *= D.sideDamageScale;
    if (rel <= 0) return false;
    const dmg = rel * D.perSpeedDamage * Math.pow(massRatio == null ? 1 : massRatio, D.massPower) * this.damageMul;
    this.health -= dmg;
    // 掉速
    this.speed = Math.max(4, this.speed * (1 - Math.min(0.62, rel * 0.022)));
    this.vx += (Math.random() - 0.5) * 5;
    if (relSpeed > D.survivMinRelSpeed || this.health <= 0) {
      return true; // 由调用方触发 wreck
    }
    return false;
  }

  wreck(o) {
    this._beginWreck(o || {});
  }

  _beginWreck(o) {
    if (this.crashed) return;
    this.crashed = true;
    this.crashTimer = CFG.damage.crashStopTime;
    this.wreckCount++;
    this.lives = Math.max(0, this.lives - 1);
    this.boosting = false;
    this.health = 0;
    if (o.onWreck) o.onWreck(this);
  }

  _updateCrash(dt, path, o) {
    const D = CFG.damage;
    this.speed = Math.max(0, this.speed - 22 * dt);
    this.s += this.speed * dt;
    this.x += this.vx * dt;
    this.vx *= 1 - 2.4 * dt;
    this.lean += (Math.sign(this.lean || 0.2) * 1.35 - this.lean) * Math.min(1, 4.2 * dt);
    this.engineRpm = Math.max(0, this.engineRpm - dt * 2);
    this.crashTimer -= dt;
    if (this.crashTimer <= 0) {
      this.crashed = false;
      this.health = this.maxHealth * 0.62;
      this.invuln = D.crashInvuln;
      this.speed = this.speed * D.crashSpeedKeep;
      this.vx = 0;
      this.lean = 0;
      // 回到路中间，避免一起身又撞
      this.x = Math.max(-CFG.road.halfWidth * 0.6, Math.min(CFG.road.halfWidth * 0.6, this.x));
      if (o.onRecover) o.onRecover(this);
    }
  }

  /** 复活（看广告）：清状态、留里程 */
  reviveFull() {
    this.crashed = false;
    this.crashTimer = 0;
    this.health = this.maxHealth * 0.7;
    this.lives = Math.max(1, this.lives);
    this.invuln = CFG.damage.crashInvuln;
    this.speed = this.bikeTopSpeed * 0.28;
    this.vx = 0;
    this.lean = 0;
    this.x = 0;
  }

  addNitro(amount) {
    this.nitro = Math.min(this.nitroMax, this.nitro + amount);
  }

  repair(amount) {
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  get health01() {
    return Math.max(0, Math.min(1, this.health / this.maxHealth));
  }

  get nitro01() {
    return Math.max(0, Math.min(1, this.nitro / this.nitroMax));
  }
}

export { BIKE_LEN, BIKE_W };
export default Racer;
