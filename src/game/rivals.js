/**
 * AI 对手摩托（竞速用）
 * ------------------------------------------------------------------
 * 目标：让「抢名次」类关卡真的需要跑赢人，而不是只看时间。
 *   - 速度 = 玩家车的极速 × 档位系数 × 橡皮筋修正（落后提速、领先收敛）；
 *   - 横向：优先选「最近车最少」的车道，会主动避车；
 *   - 会挤玩家：贴近且速度差大时对玩家造成 bump 伤害（配置 rivals.bumpDamage）。
 * 模型直接复用玩家那套 buildMotorcycle（含真人骑手），只换配色。
 */

import * as THREE from "three";
import { buildMotorcycle } from "../art/bike.js";
import { GAME_CONFIG as CFG } from "../../config/game.config.js";
import { BIKE_LEN, BIKE_W } from "./racer.js";

export class Rivals {
  constructor(scene, cfg) {
    this.scene = scene;
    this.cfg = cfg || CFG;
    this.group = new THREE.Group();
    this.group.name = "rivals";
    scene.add(this.group);
    this.list = [];
    this.enabled = true;
  }

  /**
   * @param {number} count 对手数量
   * @param {number} tier 起始档位（0-4）
   * @param {object} playerBike 玩家车 spec（用于算相对速度）
   */
  build(count, tier, playerBike) {
    this.clear();
    const n = Math.max(0, count | 0);
    const profiles = this.cfg.rivals.profiles;
    for (let i = 0; i < n; i++) {
      const p = profiles[Math.min(profiles.length - 1, (tier || 0) + Math.floor(i / 2))];
      const spec = {
        color: p.color,
        accent: "#0f1216",
        topSpeed: playerBike ? playerBike.topSpeed : 240,
        accel: 1,
        nitroMul: 1
      };
      const m = buildMotorcycle(spec);
      this.group.add(m.root);
      this.list.push({
        name: p.name,
        profile: p,
        mesh: m,
        s: -10 - i * 6,
        x: ((i % 2) - 0.5) * 3.4,
        targetX: 0,
        speed: 0,
        lean: 0,
        wheelSpin: 0,
        bumpCd: 0,
        passedOnce: false
      });
    }
  }

  reset(startS) {
    for (let i = 0; i < this.list.length; i++) {
      const r = this.list[i];
      r.s = (startS || 0) - 2 - i * 5;
      r.x = ((i % this.cfg.road.lanes) - (this.cfg.road.lanes - 1) / 2) *
        ((this.cfg.road.halfWidth * 2) / this.cfg.road.lanes);
      r.targetX = r.x;
      r.speed = 0;
      r.wheelSpin = 0;
      r.passedOnce = false;
      r.bumpCd = 0;
      r.mesh.root.visible = true;
    }
  }

  /**
   * @param {Racer} player
   * @param {Traffic} traffic 用来选空车道（可空）
   */
  update(dt, player, path, traffic, ev) {
    if (!this.enabled) return;
    const e = ev || {};
    const lanes = this.cfg.road.lanes;
    const laneW = (this.cfg.road.halfWidth * 2) / lanes;
    const playerTop = player.bikeTopSpeed || 60;

    for (const r of this.list) {
      /* 橡皮筋：目标速度 */
      const base = playerTop * r.profile.speed;
      const gap = r.s - player.s; // 正 = 对手领先
      const band = gap > 0
        ? Math.max(this.cfg.rivals.rubberBandMin, 1 - gap / 900)
        : Math.min(this.cfg.rivals.rubberBandMax, 1 + -gap / 700);
      const target = base * band * (0.86 + 0.14 * Math.min(1, player.speed / playerTop));
      const accel = target > r.speed ? 9 : -12;
      r.speed = Math.max(0, r.speed + accel * dt);
      r.s += r.speed * dt;

      /* 选车道：哪条道前方最空就走哪条 */
      if ((r.laneTimer = (r.laneTimer || 0) - dt) <= 0) {
        r.laneTimer = 0.7 + Math.random() * 0.9;
        let bestLane = Math.round((r.x + this.cfg.road.halfWidth) / laneW - 0.5);
        let bestScore = -1;
        for (let l = 0; l < lanes; l++) {
          const lx = -this.cfg.road.halfWidth + laneW * (l + 0.5);
          let score = 1e5;
          if (traffic && traffic.active) {
            for (const v of traffic.active) {
              const ds = v.s - r.s;
              if (ds > -4 && ds < 120 && Math.abs(v.x - lx) < 2.2) {
                score = Math.min(score, ds);
              }
            }
          }
          // 别贴太边
          score += 26 - Math.abs(Math.abs(lx) - this.cfg.road.halfWidth) * 3.2;
          if (score > bestScore) {
            bestScore = score;
            bestLane = l;
          }
        }
        r.targetX = -this.cfg.road.halfWidth + laneW * (bestLane + 0.5);
      }
      const dxl = r.targetX - r.x;
      r.x += Math.max(-6 * dt, Math.min(6 * dt, dxl * 2.2 * dt * 30));
      r.lean += ((Math.max(-0.45, Math.min(0.45, dxl * 0.16))) - r.lean) * Math.min(1, 6 * dt);

      /* 摆放 */
      const p = path.sample(r.s, r.x);
      r.mesh.root.position.set(p.x, 0, p.z);
      r.mesh.root.rotation.y = -path.heading(r.s) + r.lean * 0.3;
      r.mesh.lean.rotation.z = r.lean;
      r.wheelSpin += (r.speed / 0.33) * dt;
      r.mesh.wheelF.rotation.x = r.wheelSpin;
      r.mesh.wheelR.rotation.x = r.wheelSpin;
      r.mesh.root.visible = r.s > player.s - this.cfg.world.recycleBehind && r.s < player.s + this.cfg.world.drawDistance;

      /* 与玩家的交互 */
      const ds = r.s - player.s;
      const dx = r.x - player.x;
      if (Math.abs(ds) < (BIKE_LEN + 2.0) * 0.5 && Math.abs(dx) < (BIKE_W + 0.9) * 0.62 && player.invuln <= 0) {
        r.bumpCd -= dt;
        if (r.bumpCd <= 0) {
          r.bumpCd = 0.9;
          if (e.onBump) e.onBump(r, Math.abs(player.speed - r.speed), Math.sign(dx || 1));
        }
        r.x += Math.sign(dx || 1) * 0.5;
      }
      // 超越提示：玩家从落后到领先
      if (ds < -this.cfg.rivals.overtakeGap && !r.passedOnce) {
        r.passedOnce = true;
        if (e.onOvertake) e.onOvertake(r);
      }
      if (ds > 8) r.passedOnce = false;
    }
  }

  /** 名次（1 = 第一）：按里程排序 */
  positionOf(player) {
    let ahead = 0;
    for (const r of this.list) if (r.s > player.s) ahead++;
    return ahead + 1;
  }

  /** 终点线前最后一次判定用的成绩表 */
  standings(player) {
    const rows = this.list.map((r) => ({ name: r.name, s: r.s, isPlayer: false }));
    rows.push({ name: "YOU", s: player.s, isPlayer: true });
    rows.sort((a, b) => b.s - a.s);
    return rows;
  }

  clear() {
    for (const r of this.list) {
      this.group.remove(r.mesh.root);
    }
    this.list.length = 0;
  }
}

export default Rivals;
