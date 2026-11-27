/**
 * BOSS 战 · 装甲巨卡追逐
 * ------------------------------------------------------------------
 * 玩法：不是「打血条」，而是「超越 N 次」。
 *   - boss 用橡皮筋维持在玩家前方 25~70 米，逼你不断贴近；
 *   - 玩家用氮气撞它尾部 → 掉装甲条；装甲清零 → boss 瘸速 25%，容易超；
 *   - boss 周期性横甩侧推板（slam）占道、从尾部掉碎片（油桶/木箱/钢筋）；
 *   - 每完成一次「超越并拉开 passDistance」计 1 次，boss 立刻提速反超回来，
 *     阶段递增（碎片更密、甩尾更狠），直到达到规定次数 = 过关。
 */

import * as THREE from "three";
import { buildBoss, buildDebris } from "../art/boss.js";
import { GAME_CONFIG as CFG } from "../../config/game.config.js";
import { BIKE_LEN } from "./racer.js";

export class BossFight {
  constructor(scene, cfg) {
    this.scene = scene;
    this.cfg = cfg || CFG;
    this.group = new THREE.Group();
    this.group.name = "boss";
    scene.add(this.group);
    this.model = null;
    this.debrisPool = [];
    this.active = false;
    this.rng = Math.random;
  }

  /** 装载某台 boss */
  load(index, path) {
    this.unload();
    const spec = this.cfg.bosses[Math.max(0, Math.min(this.cfg.bosses.length - 1, index | 0))];
    this.spec = spec;
    this.model = buildBoss(spec);
    this.group.add(this.model.root);
    this.index = index | 0;
    this.path = path;

    this.hp = spec.hp;
    this.maxHp = spec.hp;
    this.overtakes = 0;
    this.goal = spec.overtakes;
    this.speed = 0;
    this.x = 0;
    this.targetX = 0;
    this.s = 0;
    this.phase = 0;
    this.slamTimer = spec.slamEvery;
    this.debrisTimer = spec.debrisEvery;
    this.crippled = false;
    this.contactCd = 0;
    this.flash = 0;
    this.lead = 45; // 期望领先距离
    this.active = true;
    this._beacon = 0;
    return this;
  }

  start(playerS) {
    this.s = playerS + 60;
    this.x = 0;
    this.speed = this.spec.speed * 40;
    this.debrisPool.forEach((d) => {
      d.root.visible = false;
      d.active = false;
    });
  }

  /**
   * @param {Racer} player
   * @param {object} ev { onDebrisHit(d), onSlam(), onArmourHit(v), onOvertake(n), onCripple(), onRammed(dmg) }
   */
  update(dt, player, ev) {
    if (!this.active || !this.model) return;
    const e = ev || {};
    const B = this.cfg.boss;
    const spec = this.spec;

    /* --- 橡皮筋：始终维持在玩家前方一个可追的距离 --- */
    const gap = this.s - player.s;
    const crippleMul = this.crippled ? 0.75 : 1;
    const phaseBoost = 1 + this.phase * 0.045;
    const base = player.bikeTopSpeed * spec.speed * phaseBoost * crippleMul;
    let want = base;
    if (gap > this.lead + 26) want = base * 1.16; // 玩家追太狠 → boss 加速拉开
    else if (gap < this.lead - 18) want = base * 0.88; // 玩家贴上来 → boss 稍慢，给你机会
    if (gap < -B.passDistance * 0.4) want = base * 1.3; // 被超了 → 反追
    this.speed += (want - this.speed) * Math.min(1, 1.4 * dt);
    this.s += this.speed * dt;

    /* --- 横甩占道 --- */
    this.slamTimer -= dt;
    if (this.slamTimer <= 0) {
      this.slamTimer = Math.max(2.2, spec.slamEvery - this.phase * 0.6);
      const lanes = this.cfg.road.lanes;
      const laneW = (this.cfg.road.halfWidth * 2) / lanes;
      const pick = Math.floor(Math.random() * lanes);
      this.targetX = -this.cfg.road.halfWidth + laneW * (pick + 0.5);
      this._slamAnim = 1;
      if (e.onSlam) e.onSlam(this);
    }
    this.x += (this.targetX - this.x) * Math.min(1, (this._slamAnim ? 4.2 : 1.6) * dt);
    if (this._slamAnim) this._slamAnim = Math.max(0, this._slamAnim - dt * 1.4);

    /* --- 掉碎片 --- */
    this.debrisTimer -= dt;
    if (this.debrisTimer <= 0) {
      this.debrisTimer = Math.max(1.3, spec.debrisEvery - this.phase * 0.4);
      this._spawnDebris();
    }
    this._updateDebris(dt, player, e);

    /* --- 与玩家的碰撞 / 撞击装甲 --- */
    this.contactCd -= dt;
    const ds = this.s - player.s;
    const dx = this.x - player.x;
    const halfL = spec.l * 0.5;
    const halfW = spec.w * 0.5;
    const inZone = Math.abs(ds) < halfL + BIKE_LEN * 0.5 && Math.abs(dx) < halfW + 0.55;
    if (inZone && player.invuln <= 0 && !player.crashed) {
      if (ds > 0 && player.speed - this.speed > B.ramMinSpeed * 0.55) {
        // 从正后方高速顶上来 = 撞装甲
        const usingNitro = player.boosting;
        const dmg = (usingNitro ? B.ramNitroDamage : B.ramNitroDamage * 0.45) * (1 + this.phase * 0.1);
        this.hp = Math.max(0, this.hp - dmg);
        this.flash = 0.28;
        player.speed *= 0.62;
        player.s = this.s - halfL - BIKE_LEN * 0.5 - 0.3;
        if (!this.crippled && this.hp <= 0) {
          this.crippled = true;
          if (e.onCripple) e.onCripple();
        }
        if (e.onArmourHit) e.onArmourHit(dmg, usingNitro);
        if (usingNitro) {
          const self = B.ramSelfDamage * player.damageMul;
          player.health -= self;
        }
      } else if (ds < 0 && Math.abs(dx) < halfW) {
        // 被侧面碾到
        if (this.contactCd <= 0) {
          this.contactCd = 0.5;
          if (e.onRammed) e.onRammed(B.ramDamage * player.damageMul);
        }
      } else if (this.contactCd <= 0) {
        this.contactCd = 0.4;
        if (e.onRammed) e.onRammed(B.ramDamage * 0.6 * player.damageMul);
      }
    }

    /* --- 超越计数 --- */
    if (ds < -B.passDistance) {
      this.overtakes++;
      this.phase = Math.min(6, this.phase + 1);
      this.lead = 40 + this.phase * 6;
      this.slamTimer = Math.min(this.slamTimer, 1.4);
      if (e.onOvertake) e.onOvertake(this.overtakes, this.goal);
      // boss 反追回来：把它拉回玩家前方，形成「再来一次」的循环
      this.s = player.s + 24;
      this.speed = player.speed * 0.92;
    }

    /* --- 摆放 + 动画 --- */
    const p = this.path ? this.path.sample(this.s, this.x) : { x: this.x, z: -this.s };
    this.model.root.position.set(p.x, 0, p.z);
    const h = this.path ? this.path.heading(this.s) : 0;
    this.model.root.rotation.y = -h + (this.targetX - this.x) * 0.02;
    this._beacon += dt * 7.5;
    this.model.beaconPivot.rotation.y = Math.sin(this._beacon) * 2.2;
    const spin = (this.speed / 0.86) * dt;
    for (const w of this.model.wheels) w.rotation.x += spin;
    this.model.flap.rotation.x = (this.crippled ? 0.55 : 0.12) + Math.sin(this._beacon * 0.4) * 0.05;
    if (this.flash > 0) {
      this.flash -= dt;
      const k = Math.max(0, this.flash / 0.28);
      for (const b of this.model.beacons) b.material.emissiveIntensity = 1.5 + k * 6;
    }
    this.model.root.visible = this.s - player.s < this.cfg.world.drawDistance && player.s - this.s < 80;
  }

  _spawnDebris() {
    let d = this.debrisPool.find((x) => !x.active);
    if (!d) {
      if (this.debrisPool.length > 26) return;
      const kind = Math.floor(Math.random() * 3);
      const root = buildDebris(kind);
      this.group.add(root);
      d = { root, active: false, kind, spin: 0 };
      this.debrisPool.push(d);
    }
    d.active = true;
    d.root.visible = true;
    d.s = this.s - this.spec.l * 0.5 - 2;
    d.x = this.x + (Math.random() - 0.5) * this.spec.w * 0.8;
    d.y = 1.6;
    d.vy = -1.2;
    d.vx = (Math.random() - 0.5) * 2.4;
    d.spin = Math.random() * 0.4;
    d.kind = Math.floor(Math.random() * 3);
  }

  _updateDebris(dt, player, e) {
    for (const d of this.debrisPool) {
      if (!d.active) continue;
      d.vy -= 16 * dt;
      d.y += d.vy * dt;
      d.x += d.vx * dt;
      if (d.y <= 0.3) {
        d.y = 0.3;
        d.vy = Math.abs(d.vy) * 0.32;
        if (d.vy < 0.6) d.vy = 0;
        d.vx *= 0.6;
      }
      d.root.position.y = d.y;
      d.root.rotation.z += (0.6 + d.spin) * dt * 3;
      d.root.rotation.x += dt * 1.4;
      const p = this.path ? this.path.sample(d.s, d.x) : { x: d.x, z: -d.s };
      d.root.position.x = p.x;
      d.root.position.z = p.z;
      const ds = d.s - player.s;
      const dx = d.x - player.x;
      if (Math.abs(ds) < 1.6 && Math.abs(dx) < 1.2 && player.invuln <= 0 && !player.crashed) {
        d.active = false;
        d.root.visible = false;
        if (e.onDebrisHit) e.onDebrisHit(d);
      }
      if (d.s < player.s - this.cfg.world.recycleBehind) {
        d.active = false;
        d.root.visible = false;
      }
    }
  }

  get hp01() {
    return this.maxHp ? Math.max(0, this.hp / this.maxHp) : 0;
  }

  get done() {
    return this.overtakes >= this.goal;
  }

  unload() {
    if (this.model) {
      this.group.remove(this.model.root);
      this.model = null;
    }
    for (const d of this.debrisPool) this.group.remove(d.root);
    this.debrisPool.length = 0;
    this.active = false;
  }
}

export default BossFight;
