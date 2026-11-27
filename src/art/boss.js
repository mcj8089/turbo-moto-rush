/**
 * BOSS · 装甲巨卡（原创程序化模型）
 * ------------------------------------------------------------------
 * 4 台 BOSS 共用一套结构，靠配色 + 尺寸 + 外挂件区分（见 game.config.bosses）。
 * 特征：超高驾驶室、双立排气管、防撞牛栏 + 尖刺、侧推板、装甲货厢（铆钉）、
 *      顶部旋转警灯、后部甩出的液压压板。
 */

import * as THREE from "three";
import { box, cyl, sph, put, mat, MATERIALS as M, shade } from "./parts.js";

/**
 * @param {object} spec { color, accent, w, l, h, index }
 */
export function buildBoss(spec) {
  const color = spec.color || "#2b3a55";
  const accent = spec.accent || "#ff3d8b";
  const body = mat({ color, rough: 0.42, metal: 0.55 });
  const trim = mat({ color: accent, rough: 0.35, metal: 0.5, emis: accent, emisInt: 0.5 });
  const armor = mat({ color: shade(color, -0.14), rough: 0.55, metal: 0.7 });
  const rubber = M.tire();

  const L = spec.l || 17;
  const W = spec.w || 3.6;
  const H = spec.h || 4.4;

  const root = new THREE.Group();
  root.name = "boss";

  /* ---------------- 底盘 ---------------- */
  put(root, box(W * 0.98, 0.5, L * 0.96), M.darkMetal(), 0, 0.95, 0);
  for (const s of [-1, 1]) {
    put(root, box(0.18, 0.7, L * 0.8), armor, s * (W / 2 + 0.06), 1.15, 0.4);
  }

  /* ---------------- 驾驶室 ---------------- */
  const cab = new THREE.Group();
  cab.position.set(0, 0, -L / 2 + 2.2);
  root.add(cab);
  put(cab, box(W, 2.1, 3.4), body, 0, 2.3, 0);
  put(cab, box(W * 0.92, 0.9, 2.4), armor, 0, 3.7, 0.1);
  put(cab, box(W * 0.84, 0.86, 0.08), M.glass(), 0, 3.0, -1.72, -0.16); // 前挡
  for (const s of [-1, 1]) {
    put(cab, box(0.06, 0.7, 1.4), M.glass(), s * (W / 2 + 0.01), 2.9, -0.3);
  }
  // 牛栏 + 尖刺
  put(cab, box(W * 1.02, 1.2, 0.3), M.steel(), 0, 1.5, -1.9);
  for (let i = 0; i < 5; i++) {
    const x = -W * 0.4 + i * (W * 0.2);
    put(cab, cyl(0.05, 0.14, 0.6, 8), M.chrome(), x, 1.6, -2.2, Math.PI / 2);
  }
  // 立排气管（会喷黑烟）
  const stacks = [];
  for (const s of [-1, 1]) {
    const st = put(cab, cyl(0.14, 0.16, 3.0, 12), M.chrome(), s * (W / 2 - 0.24), 4.2, 0.6);
    stacks.push({ mesh: st, tip: new THREE.Vector3(s * (W / 2 - 0.24), 5.7, 0.6) });
    put(cab, sph(0.17, 8), M.darkMetal(), s * (W / 2 - 0.24), 5.7, 0.6);
  }
  // 顶部警灯（旋转）
  const beaconPivot = new THREE.Group();
  beaconPivot.position.set(0, 4.35, 0.1);
  cab.add(beaconPivot);
  put(beaconPivot, box(0.9, 0.16, 0.24), M.darkMetal(), 0, 0, 0);
  const beaconL = put(beaconPivot, sph(0.16, 10), trim, 0.34, 0.1, 0);
  const beaconR = put(beaconPivot, sph(0.16, 10), mat({ color: "#ffe08a", rough: 0.3, emis: "#ffcc44", emisInt: 2.4 }), -0.34, 0.1, 0);
  // 前照灯排
  for (let i = 0; i < 4; i++) {
    put(cab, box(0.24, 0.16, 0.08), M.headlight(), -W * 0.34 + i * (W * 0.227), 3.4, -1.74);
  }
  // 前轮
  const wheels = [];
  for (const s of [-1, 1]) {
    for (const zz of [-L / 2 + 1.4, L / 2 - 2.2, L / 2 - 3.6]) {
      const w = new THREE.Group();
      put(w, cyl(0.86, 0.86, 0.5, 18), rubber, 0, 0, 0, 0, 0, Math.PI / 2);
      put(w, cyl(0.5, 0.5, 0.54, 14), M.darkMetal(), 0, 0, 0, 0, 0, Math.PI / 2);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        put(w, box(0.1, 0.62, 0.12), M.steel(), 0, Math.cos(a) * 0.32, Math.sin(a) * 0.32, a);
      }
      w.position.set(s * (W / 2 + 0.08), 0.86, zz);
      root.add(w);
      wheels.push(w);
    }
  }

  /* ---------------- 装甲货厢 ---------------- */
  const cargo = new THREE.Group();
  cargo.position.set(0, 0, 2.4);
  root.add(cargo);
  put(cargo, box(W * 1.04, 2.9, L * 0.62), body, 0, 2.6, 0);
  put(cargo, box(W * 1.06, 0.3, L * 0.64), armor, 0, 4.15, 0);
  // 铆钉带
  for (let i = 0; i < 8; i++) {
    const z = -L * 0.29 + i * (L * 0.083);
    for (const s of [-1, 1]) {
      put(cargo, sph(0.07, 6), M.chrome(), s * (W * 0.53), 3.4, z);
      put(cargo, box(0.05, 2.6, 0.12), armor, s * (W * 0.53), 2.6, z);
    }
  }
  // 侧面警示条纹
  for (let i = 0; i < 6; i++) {
    const z = -L * 0.26 + i * (L * 0.1);
    for (const s of [-1, 1]) {
      put(cargo, box(0.04, 0.34, 0.5), i % 2 ? trim : mat({ color: "#12151a", rough: 0.6 }), s * (W * 0.545), 1.5, z);
    }
  }
  // 侧推板（撞车用）
  const blades = [];
  for (const s of [-1, 1]) {
    const b = put(cargo, box(0.24, 1.5, 2.6), armor, s * (W * 0.62), 1.4, -L * 0.2);
    put(cargo, box(0.3, 0.24, 2.7), M.chrome(), s * (W * 0.62), 0.72, -L * 0.2);
    blades.push(b);
  }
  // 后部液压压板（会放下来挡路）
  const flap = new THREE.Group();
  flap.position.set(0, 1.3, L * 0.32 + 0.4);
  cargo.add(flap);
  put(flap, box(W * 0.96, 0.2, 1.5), armor, 0, 0, 0.7);
  put(flap, box(W * 0.9, 0.5, 0.16), trim, 0, 0.2, 1.4);
  // 尾灯
  const tails = [];
  for (const s of [-1, 1]) {
    tails.push(put(cargo, box(0.3, 0.2, 0.1), mat({ color: "#5a0b0b", rough: 0.3, emis: "#ff2d2d", emisInt: 2.2 }), s * (W * 0.38), 1.5, L * 0.32 + 0.06));
  }

  return {
    root,
    cab,
    cargo,
    wheels,
    stacks,
    blades,
    flap,
    beaconPivot,
    beacons: [beaconL, beaconR],
    tailLights: tails,
    dims: { w: W, l: L, h: H }
  };
}

/** BOSS 掉落的碎片（油桶 / 木箱 / 钢筋捆） */
export function buildDebris(kind) {
  const g = new THREE.Group();
  if (kind === 0) {
    put(g, cyl(0.34, 0.34, 0.86, 12), mat({ color: "#b8452f", rough: 0.6, metal: 0.4 }), 0, 0.43, 0);
    put(g, cyl(0.35, 0.35, 0.08, 12), M.darkMetal(), 0, 0.62, 0);
    put(g, cyl(0.35, 0.35, 0.08, 12), M.darkMetal(), 0, 0.24, 0);
  } else if (kind === 1) {
    put(g, box(0.8, 0.66, 0.8), mat({ color: "#8a6a3f", rough: 0.85 }), 0, 0.33, 0);
    for (const s of [-1, 1]) put(g, box(0.84, 0.08, 0.08), M.darkMetal(), 0, 0.33, s * 0.3);
  } else {
    for (let i = 0; i < 4; i++) {
      put(g, cyl(0.05, 0.05, 1.5, 6), M.steel(), -0.18 + i * 0.12, 0.2, (i % 2) * 0.12, 0.06, 0, 1.4);
    }
    put(g, box(0.5, 0.06, 0.3), M.darkMetal(), 0, 0.12, 0);
  }
  return g;
}

export default buildBoss;
