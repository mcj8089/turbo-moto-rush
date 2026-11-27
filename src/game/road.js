/**
 * 道路中心线（路径数学）
 * ------------------------------------------------------------------
 * 世界坐标约定：里程 s 增加 = 沿 -Z 前进；横向偏移 x 相对中心线（右为正）。
 *
 * 关键约束：center(s) 必须由 heading(s) 积分得到，两者不能各自限幅。
 * 曾经给 heading/center 各加一个 Math.max/min 钳位，结果 center 钳到边界后
 * 停止横移、heading 却还停在 0.42 rad —— 路的实际走向变成直线，而零件、
 * 车辆、镜头仍按 heading 转 24°，整段路就「断断续续、接不上」。
 * 现在 heading 直接写成有界零均值的正弦和（天然不会漂），center 只做积分。
 *
 * 无尽模式可以 extend() 动态加长表。
 */

import { makeRng } from "../art/parts.js";

const STEP = 4; // 中心线采样步长（米）

/** 三组弯：主长弯 + 中弯 + 短弯。lambda = 波长（米），rel = 曲率权重 */
const HARMONICS = [
  { lambda: 330, rel: 1.0 },
  { lambda: 195, rel: 0.55 },
  { lambda: 640, rel: 0.35 }
];
const REL_SUM = HARMONICS.reduce((a, h) => a + h.rel, 0);

export class RoadPath {
  /**
   * @param {object} opts { amp, freq, seed, maxCurve, length }
   *   maxCurve = 峰值曲率（弧度/米），amp/freq 来自关卡 curve 配置
   */
  constructor(opts) {
    const o = opts || {};
    this.amp = o.amp == null ? 1 : o.amp;
    this.freq = o.freq == null ? 1 : o.freq;
    this.maxCurve = o.maxCurve || 0.0034;
    this.step = STEP;
    this.rng = makeRng(o.seed || 1);

    // 每组分量的曲率幅值固定为 maxCurve·rel/REL_SUM → 峰值曲率 ≈ maxCurve·amp；
    // 幅值除以角频率换算成 heading，所以波长越短、摆角越小，heading 天然有界。
    this.waves = [];
    for (const h of HARMONICS) {
      const w = (Math.PI * 2) / ((h.lambda * (0.8 + this.rng() * 0.45)) / this.freq);
      this.waves.push({
        w,
        a: (this.maxCurve * h.rel) / REL_SUM / w,
        phase: this.rng() * Math.PI * 2
      });
    }

    this.cent = [0]; // 中心线横向偏移表（heading 是解析式，无需查表）
    this._build((o.length || 4000) + 600);
  }

  /** 该里程处的路向（弧度）：0 = 正 -Z */
  heading(s) {
    let h = 0;
    for (const w of this.waves) h += Math.sin(s * w.w + w.phase) * w.a;
    return h * this.amp;
  }

  /** 该里程处的曲率（弧度/米）= dheading/ds */
  curvature(s) {
    let k = 0;
    for (const w of this.waves) k += Math.cos(s * w.w + w.phase) * w.a * w.w;
    return k * this.amp;
  }

  _build(targetLen) {
    const n = Math.ceil(targetLen / this.step) + 2;
    const half = this.step * 0.5;
    for (let i = this.cent.length; i < n; i++) {
      const s0 = (i - 1) * this.step;
      // 中点积分：sin(heading) 在格点间近似线性，取中点比左端点准一个量级
      this.cent.push(this.cent[i - 1] + Math.sin(this.heading(s0 + half)) * this.step);
    }
    this.len = (this.cent.length - 1) * this.step;
  }

  /** 需要更长的路（无尽模式） */
  extend(targetLen) {
    if (targetLen > this.len) this._build(targetLen);
  }

  center(s) {
    const t = Math.max(0, s) / this.step;
    const i = Math.floor(t);
    const f = t - i;
    const a = this.cent[i] != null ? this.cent[i] : this.cent[this.cent.length - 1];
    const b = this.cent[i + 1] != null ? this.cent[i + 1] : a;
    return a + (b - a) * f;
  }

  /** 世界坐标：里程 s + 横向偏移 x → Vector3-ish（避免每帧 new） */
  sample(s, x, out) {
    const o = out || { x: 0, y: 0, z: 0 };
    const h = this.heading(s);
    o.x = this.center(s) + x * Math.cos(h);
    o.z = -s + x * Math.sin(h);
    o.y = 0;
    return o;
  }

  /** 该里程处「路朝向」的单位向量（xz 平面） */
  forward(s, out) {
    const h = this.heading(s);
    const o = out || { x: 0, z: 0 };
    o.x = Math.sin(h);
    o.z = -Math.cos(h);
    return o;
  }
}

export default RoadPath;
