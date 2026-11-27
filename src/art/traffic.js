/**
 * 车流载具（原创程序化模型）
 * ------------------------------------------------------------------
 * 5 类真实道路车辆：轿车 / SUV / 面包车 / 卡车（带货厢）/ 巴士。
 * 全部由基础几何拼装，尺寸与 game.config.traffic 的碰撞盒一致。
 *
 * 车头朝 -Z（与玩家同向行驶），返回 { root, wheels, tailLights, headLights }
 */

import * as THREE from "three";
import { box, cyl, sph, tor, put, mat, MATERIALS as M } from "./parts.js";

const WHEEL_CACHE = new Map();

function carWheel(r) {
  if (WHEEL_CACHE.has(r)) return WHEEL_CACHE.get(r);
  const g = new THREE.Group();
  put(g, tor(r - 0.06, 0.075, 14), M.tire(), 0, 0, 0, 0, Math.PI / 2);
  put(g, cyl(r * 0.55, r * 0.55, 0.11, 14), mat({ color: "#6b7280", rough: 0.35, metal: 0.8 }), 0, 0, 0, 0, Math.PI / 2);
  WHEEL_CACHE.set(r, g);
  return g;
}

function addWheels(group, L, W, r, count) {
  const wheels = [];
  const xs = [-W / 2 - 0.02, W / 2 + 0.02];
  const zs = count === 3 ? [L * 0.32, -L * 0.3, -L * 0.42] : [L * 0.33, -L * 0.33];
  for (const z of zs) {
    for (const x of xs) {
      const w = new THREE.Group();
      const src = carWheel(r);
      // 复制一份（Group 不能多处挂载）
      src.traverse((o) => {
        if (o.isMesh) w.add(o.clone());
      });
      w.position.set(x, r, z);
      group.add(w);
      wheels.push(w);
    }
  }
  return wheels;
}

/** 玻璃 + 车灯 + 保险杠等通用细节 */
function addCommon(g, L, W, H, spec) {
  const glass = M.glass();
  // 前后灯
  const tails = [];
  const heads = [];
  for (const s of [-1, 1]) {
    tails.push(put(g, box(0.22, 0.1, 0.05), M.taillight(), s * (W / 2 - 0.16), H * 0.52, L / 2 + 0.02));
    heads.push(put(g, box(0.2, 0.09, 0.05), M.headlight(), s * (W / 2 - 0.16), H * 0.5, -L / 2 - 0.02));
  }
  // 保险杠
  put(g, box(W * 0.96, 0.14, 0.12), M.plastic(), 0, H * 0.34, L / 2 + 0.03);
  put(g, box(W * 0.96, 0.14, 0.12), M.plastic(), 0, H * 0.34, -L / 2 - 0.03);
  // 后视镜
  for (const s of [-1, 1]) {
    put(g, box(0.13, 0.06, 0.04), M.plastic(), s * (W / 2 + 0.07), H * 0.78, -L * 0.16);
  }
  return { tails, heads, glass };
}

/**
 * @param {string} type sedan|suv|van|truck|bus|taxi
 * @param {string} color 车身色
 */
export function buildVehicle(type, color) {
  const body = mat({ color: color || "#c8ced6", rough: 0.3, metal: 0.42 });
  const dark = M.plastic();
  const g = new THREE.Group();
  let wheels = [];
  let L = 4.5, W = 1.86, H = 1.45;

  if (type === "sedan" || type === "taxi") {
    L = 4.5; W = 1.86; H = 1.45;
    // 下车体
    put(g, box(W, 0.5, L), body, 0, 0.72, 0);
    put(g, box(W * 0.98, 0.24, L * 0.94), body, 0, 0.5, 0);
    // 车顶 + 侧围（收腰）
    put(g, box(W * 0.88, 0.42, L * 0.46), body, 0, 1.16, 0.14);
    put(g, box(W * 0.9, 0.34, L * 0.2), body, 0, 1.06, -0.72);
    // 玻璃
    const gl = M.glass();
    put(g, box(W * 0.82, 0.34, 0.04), gl, 0, 1.18, -0.62, -0.5); // 前挡
    put(g, box(W * 0.82, 0.3, 0.04), gl, 0, 1.16, 0.94, 0.42); // 后挡
    for (const s of [-1, 1]) {
      put(g, box(0.03, 0.28, L * 0.4), gl, s * W * 0.45, 1.18, 0.14);
    }
    // 引擎盖线 + 行李箱线
    put(g, box(W * 0.9, 0.03, 0.06), dark, 0, 0.98, -1.5);
    put(g, box(W * 0.9, 0.03, 0.06), dark, 0, 0.98, 1.5);
    if (type === "taxi") {
      put(g, box(0.34, 0.12, 0.2), mat({ color: "#ffd400", rough: 0.4, emis: "#ffca28", emisInt: 0.7 }), 0, 1.44, 0.1);
    }
    wheels = addWheels(g, L, W, 0.33, 2);
  } else if (type === "suv") {
    L = 4.9; W = 2.02; H = 1.82;
    put(g, box(W, 0.72, L), body, 0, 0.86, 0);
    put(g, box(W * 0.94, 0.3, L * 0.96), body, 0, 0.62, 0);
    put(g, box(W * 0.9, 0.56, L * 0.62), body, 0, 1.42, 0.24);
    put(g, box(W * 0.92, 0.4, L * 0.2), body, 0, 1.3, -0.9);
    const gl = M.glass();
    put(g, box(W * 0.84, 0.44, 0.05), gl, 0, 1.44, -0.72, -0.42);
    put(g, box(W * 0.84, 0.4, 0.05), gl, 0, 1.42, 1.16, 0.34);
    for (const s of [-1, 1]) put(g, box(0.03, 0.4, L * 0.56), gl, s * W * 0.46, 1.44, 0.24);
    // 车顶行李架
    for (const s of [-1, 1]) put(g, box(0.06, 0.06, L * 0.5), M.steel(), s * 0.5, 1.74, 0.2);
    put(g, box(W * 0.9, 0.16, 0.16), mat({ color: "#22262b", rough: 0.6, metal: 0.5 }), 0, 0.9, -L / 2 - 0.06); // 护板
    wheels = addWheels(g, L, W, 0.38, 2);
  } else if (type === "van") {
    L = 5.6; W = 2.05; H = 2.25;
    put(g, box(W, 1.5, L * 0.98), body, 0, 1.3, 0.2);
    put(g, box(W * 0.98, 0.4, L * 0.3), body, 0, 0.72, -L * 0.34); // 驾驶舱下沿
    put(g, box(W * 0.94, 0.5, 0.06), M.glass(), 0, 1.62, -L * 0.49, -0.18); // 前挡
    for (const s of [-1, 1]) {
      put(g, box(0.04, 0.6, 1.0), M.glass(), s * W * 0.5, 1.6, -L * 0.32);
      put(g, box(0.04, 0.7, L * 0.5), mat({ color: "#3a3f46", rough: 0.7 }), s * W * 0.5, 1.35, 0.5); // 侧板
    }
    put(g, box(W * 0.96, 0.06, L * 0.9), shadeBody(color), 2.08, 0);
    put(g, box(W * 0.6, 0.4, 0.08), dark, 0, 1.1, L / 2 + 0.02); // 后门
    wheels = addWheels(g, L, W, 0.36, 2);
  } else if (type === "truck") {
    L = 12.5; W = 2.55; H = 3.6;
    // 车头
    put(g, box(W, 1.9, 2.6), body, 0, 1.55, -L / 2 + 1.4);
    put(g, box(W * 0.96, 0.9, 0.9), body, 0, 2.85, -L / 2 + 1.9);
    put(g, box(W * 0.88, 0.8, 0.06), M.glass(), 0, 2.85, -L / 2 + 1.42, -0.12);
    put(g, box(W * 0.94, 0.5, 0.14), M.darkMetal(), 0, 1.5, -L / 2 + 0.06); // 格栅
    for (const s of [-1, 1]) {
      put(g, cyl(0.09, 0.09, 0.9, 8), M.chrome(), s * (W / 2 - 0.16), 3.1, -L / 2 + 2.6); // 立排气管
    }
    // 货厢
    put(g, box(W * 1.02, 2.5, L - 4.4), mat({ color: "#e6e9ee", rough: 0.55 }), 0, 2.35, 1.9);
    put(g, box(W * 1.04, 0.16, L - 4.4), dark, 0, 1.16, 1.9);
    for (let i = 0; i < 5; i++) {
      put(g, box(0.06, 2.4, 0.1), shadeBody(color), -W * 0.52, 2.35, -0.2 + i * 1.6);
    }
    // 侧面防护栏
    for (const s of [-1, 1]) put(g, box(0.08, 0.5, L - 5.2), M.darkMetal(), s * (W / 2 + 0.04), 0.85, 1.9);
    wheels = addWheels(g, L, W, 0.52, 3);
  } else if (type === "bus") {
    L = 11.4; W = 2.5; H = 3.2;
    put(g, box(W, 2.3, L), body, 0, 1.85, 0);
    put(g, box(W * 0.98, 0.3, L * 0.98), shadeBody(color), 0, 3.06, 0);
    put(g, box(W * 0.92, 0.9, 0.06), M.glass(), 0, 2.35, -L / 2 - 0.02, -0.1);
    for (let i = 0; i < 7; i++) {
      for (const s of [-1, 1]) {
        put(g, box(0.05, 0.72, 1.1), M.glass(), s * (W / 2 + 0.01), 2.3, -L * 0.34 + i * 1.35);
      }
    }
    put(g, box(W * 0.96, 0.12, L * 0.98), M.darkMetal(), 0, 1.68, 0); // 下裙
    put(g, box(W * 0.5, 0.1, 0.06), mat({ color: "#111", rough: 0.5 }), 0, 1.2, L / 2 + 0.02);
    wheels = addWheels(g, L, W, 0.5, 2);
  } else {
    // 兜底：当成轿车
    return buildVehicle("sedan", color);
  }

  const common = addCommon(g, L, W, H, { type });
  g.name = "vehicle-" + type;
  return {
    root: g,
    wheels,
    tailLights: common.tails,
    headLights: common.heads,
    dims: { w: W, l: L, h: H }
  };
}

function shadeBody(hex) {
  const c = new THREE.Color(hex || "#ffffff");
  c.offsetHSL(0, 0, -0.12);
  return mat({ color: "#" + c.getHexString(), rough: 0.5 });
}

/** 车辆类型池：按关卡权重随机 */
export function pickType(weights, rng) {
  const r = (rng || Math.random)();
  let total = 0;
  for (const k in weights) total += weights[k];
  let acc = 0;
  for (const k in weights) {
    acc += weights[k];
    if (r <= acc / total) return k;
  }
  return Object.keys(weights)[0];
}

export default buildVehicle;
