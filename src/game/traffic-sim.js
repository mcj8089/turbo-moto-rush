/**
 * 车流模拟（社会车辆 AI）
 * ------------------------------------------------------------------
 * 规则：
 *   - 在玩家前方 90~drawDistance 米之间补车，掉到身后 40 米就回收复用；
 *   - 每辆车有自己的车道与巡航速度，会偶发变道（先检查目标车道是否有空档）；
 *   - 同车道跟前车太近就减速（避免车流互相穿模）；
 *   - 与玩家做「纵向区间 + 横向距离」的盒碰撞判定，得到相对速度 → 伤害；
 *   - 玩家贴着它超过去 = 近失（连击来源），变道插到玩家前面 = 鸣笛警告。
 *
 * 性能：车型模板按「类型+颜色」合并成 2~3 个 mesh 后缓存，路上 20 台车
 *      只是 clone（共享几何与材质），draw call 与内存都可控。
 */

import * as THREE from "three";
import { buildVehicle, pickType } from "../art/traffic.js";
import { mergeGroup } from "../art/batch.js";
import { makeRng } from "../art/parts.js";
import { GAME_CONFIG as CFG } from "../../config/game.config.js";
import { BIKE_LEN, BIKE_W } from "./racer.js";

const templates = new Map();

function getTemplate(type, color) {
  const key = type + "|" + color;
  let t = templates.get(key);
  if (!t) {
    const built = buildVehicle(type, color);
    t = mergeGroup(built.root, { cast: true, receive: false });
    built.root.parent && built.root.parent.remove(built.root);
    t.userData.dims = built.dims;
    templates.set(key, t);
  }
  return t;
}

export class Traffic {
  constructor(scene, cfg) {
    this.scene = scene;
    this.cfg = cfg || CFG;
    this.group = new THREE.Group();
    this.group.name = "traffic";
    scene.add(this.group);
    this.pool = [];
    this.active = [];
    this.count = 12;
    this.mix = { sedan: 60, suv: 24, van: 10, truck: 6 };
    this.tier = 0;
    this.rng = makeRng(2026);
    this.enabled = true;
    this.night = false;
  }

  configure(opts) {
    const o = opts || {};
    this.count = o.count == null ? this.count : o.count;
    this.mix = o.mix || this.mix;
    this.tier = o.tier || 0;
    this.night = !!o.night;
  }

  reset(path) {
    for (const v of this.pool) {
      v.active = false;
      v.root.visible = false;
    }
    this.active.length = 0;
    this.path = path;
  }

  _acquire(type, color) {
    let v = this.pool.find((p) => !p.active && p.type === type && p.color === color);
    if (!v) {
      const spare = this.pool.find((p) => !p.active);
      const tpl = getTemplate(type, color);
      let root;
      if (spare && spare.type === type && spare.color === color) {
        root = spare.root;
      } else {
        if (spare) {
          this.group.remove(spare.root);
        }
        root = tpl.clone(true);
        v = spare || { root: null };
        v.root = root;
        v.type = type;
        v.color = color;
        v.dims = tpl.userData.dims || { w: 1.9, l: 4.6, h: 1.5 };
        this.group.add(root);
        this.pool.push(v);
      }
    }
    v.active = true;
    v.root.visible = true;
    return v;
  }

  _laneX(lane) {
    const R = this.cfg.road;
    const laneW = (R.halfWidth * 2) / R.lanes;
    return -R.halfWidth + laneW * (lane + 0.5);
  }

  _spawn(playerS, path) {
    const lanes = this.cfg.road.lanes;
    for (let tries = 0; tries < 6; tries++) {
      const lane = Math.floor(this.rng() * lanes);
      const s = playerS + 70 + this.rng() * Math.max(60, this.cfg.world.drawDistance - 150);
      let clash = false;
      for (const v of this.pool) {
        if (!v.active) continue;
        if (v.lane === lane && Math.abs(v.s - s) < this.cfg.traffic.minGap * 1.4) clash = true;
      }
      if (clash) continue;
      const type = pickType(this.mix, this.rng);
      const spec = this.cfg.traffic[type] || this.cfg.traffic.sedan;
      const colors = spec.colors || ["#c8ced6"];
      const color = colors[Math.floor(this.rng() * colors.length)];
      const v = this._acquire(type, color);
      const speedMul = 1 + this.tier * 0.02;
      v.lane = lane;
      v.x = this._laneX(lane);
      v.targetX = v.x;
      v.s = s;
      v.speed = (spec.speed[0] + this.rng() * (spec.speed[1] - spec.speed[0])) * speedMul;
      v.cruise = v.speed;
      v.mass = spec.mass;
      v.len = v.dims ? v.dims.l : spec.l;
      v.w = v.dims ? v.dims.w : spec.w;
      v.passed = false;
      v.nearMissed = false;
      v.changeTimer = 1.5 + this.rng() * 5;
      v.braking = false;
      return v;
    }
    return null;
  }

  /**
   * @param {number} dt
   * @param {Racer} player
   * @param {RoadPath} path
   * @param {object} ev { onImpact(v, rel, side), onNearMiss(v), onHorn(v) }
   */
  update(dt, player, path, ev) {
    if (!this.enabled) return;
    const e = ev || {};
    const behind = player.s - this.cfg.world.recycleBehind;

    /* 回收 */
    for (const v of this.pool) {
      if (!v.active) continue;
      if (v.s < behind || v.s > player.s + this.cfg.world.drawDistance + 200) {
        v.active = false;
        v.root.visible = false;
      }
    }
    this.active.length = 0;
    for (const v of this.pool) if (v.active) this.active.push(v);

    /* 补车 */
    let guard = 0;
    while (this.active.length < this.count && guard++ < 8) {
      const v = this._spawn(player.s, path);
      if (v) this.active.push(v);
      else break;
    }

    const lanes = this.cfg.road.lanes;
    for (const v of this.active) {
      /* 变道决策 */
      v.changeTimer -= dt;
      if (v.changeTimer <= 0) {
        v.changeTimer = 2.4 + this.rng() * 6;
        if (this.rng() < this.cfg.traffic.laneChangeChance) {
          const dir = this.rng() < 0.5 ? -1 : 1;
          const nl = v.lane + dir;
          if (nl >= 0 && nl < lanes) {
            const nx = this._laneX(nl);
            let blocked = false;
            for (const o of this.active) {
              if (o === v || !o.active) continue;
              if (Math.abs(o.x - nx) < 1.6 && Math.abs(o.s - v.s) < 26) blocked = true;
            }
            if (!blocked) {
              v.lane = nl;
              v.targetX = nx;
              // 正插到玩家旁边 → 鸣笛
              const ds = v.s - player.s;
              if (ds > -6 && ds < 22 && Math.abs(v.x - player.x) < 4.5 && e.onHorn) e.onHorn(v);
            }
          }
        }
      }
      v.x += (v.targetX - v.x) * Math.min(1, 2.4 * dt);

      /* 跟车减速 */
      let lead = null;
      let leadGap = 1e9;
      for (const o of this.active) {
        if (o === v || !o.active) continue;
        if (Math.abs(o.x - v.x) < 1.9 && o.s > v.s && o.s - v.s < leadGap) {
          lead = o;
          leadGap = o.s - v.s;
        }
      }
      const want = lead && leadGap < this.cfg.traffic.minGap ? Math.max(6, lead.speed - 1.5) : v.cruise;
      v.speed += (want - v.speed) * Math.min(1, 1.6 * dt);
      v.braking = want < v.cruise - 0.5;
      v.s += v.speed * dt;

      /* 摆放 */
      const p = path.sample(v.s, v.x);
      v.root.position.set(p.x, 0, p.z);
      v.root.rotation.y = -path.heading(v.s);

      /* 与玩家的关系 */
      const ds = v.s - player.s;
      const dx = v.x - player.x;
      const rel = player.speed - v.speed;

      // 近失：玩家从车侧后方掠到前方
      if (!v.nearMissed && ds < 0 && ds > -6 && Math.abs(dx) < this.cfg.traffic.nearMissDist + v.w * 0.5 && rel > 2) {
        v.nearMissed = true;
        if (e.onNearMiss) e.onNearMiss(v, Math.abs(dx));
      }
      if (ds > 6) v.nearMissed = false;

      // 碰撞
      const overlapZ = Math.abs(ds) < (v.len + BIKE_LEN) * 0.5;
      const overlapX = Math.abs(dx) < (v.w + BIKE_W) * 0.5;
      if (overlapZ && overlapX && player.invuln <= 0 && !player.crashed) {
        const impactRel = Math.abs(rel);
        const side = Math.abs(dx) > (v.w * 0.5) * 0.6;
        if (e.onImpact) e.onImpact(v, impactRel, side, ds);
        // 把车推开一点，避免连续判定
        v.x += Math.sign(dx || 1) * 0.9;
        v.targetX = v.x;
        v.speed = Math.max(4, v.speed - 3);
        player.s = Math.min(player.s, v.s - (v.len + BIKE_LEN) * 0.5 - 0.2);
        player.x += Math.sign(dx || 1) * 0.35;
      }
    }
  }

  /** 关卡里清空（换关时调用） */
  clear() {
    for (const v of this.pool) {
      v.active = false;
      v.root.visible = false;
    }
    this.active.length = 0;
  }

  /** BOSS 关：把某段里程内的车清掉，给 boss 让位 */
  sweepRange(s0, s1) {
    for (const v of this.pool) {
      if (v.active && v.s > s0 && v.s < s1) {
        v.active = false;
        v.root.visible = false;
      }
    }
  }

  get onScreen() {
    return this.active.length;
  }
}

export default Traffic;
