/**
 * 摩托 + 骑手（原创程序化模型）
 * ------------------------------------------------------------------
 * 目标：真实比例的运动摩托（轴距 1.45m / 轮径 0.66m / 座高 0.8m）
 *      + 真人比例骑手（1.78m，皮衣、头盔、护膝、手套、靴子）。
 * 全部用 Box/Cylinder/Torus/Sphere 拼装，零外部模型文件。
 *
 * 坐标约定：车头朝 -Z（车沿 -Z 前进），Y 向上，X 向右。
 * 层级：root → lean(侧倾 Z 轴) → chassis / fork / wheelF / wheelR / rider
 *
 * 返回对象带 .parts 引用，方便 game 层每帧转轮子、侧倾、喷火、刹车灯。
 */

import * as THREE from "three";
import { box, cyl, sph, tor, put, mat, MATERIALS as M, shade } from "./parts.js";

/* 在两点之间放一根「骨头」（圆柱），用于骑手姿态 */
function bone(parent, ax, ay, az, bx, by, bz, r, material, r2) {
  const dir = new THREE.Vector3(bx - ax, by - ay, bz - az);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r2 == null ? r : r2, r, len, 8);
  const m = new THREE.Mesh(g, material);
  m.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  m.castShadow = true;
  parent.add(m);
  return m;
}

function joint(parent, x, y, z, r, material) {
  return put(parent, sph(r, 10), material, x, y, z);
}

/**
 * 造一个轮子（轮胎 + 轮圈 + 辐条 + 刹车盘）
 * @param {number} r 半径 @param {number} w 胎宽
 */
function buildWheel(r, w, dark) {
  const g = new THREE.Group();
  const tire = put(g, tor(r - w * 0.42, w * 0.42, 16), dark || M.tire(), 0, 0, 0, 0, Math.PI / 2);
  tire.castShadow = true;
  // 轮圈
  put(g, cyl(r * 0.62, r * 0.62, w * 0.5, 18), M.darkMetal(), 0, 0, 0, 0, Math.PI / 2);
  // 三叉辐条（有旋转感）
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    put(
      g, box(r * 1.16, w * 0.2, w * 0.26),
      M.darkMetal(),
      0, Math.cos(a) * r * 0.33, Math.sin(a) * r * 0.33, a, 0, 0
    );
  }
  put(g, cyl(w * 0.22, w * 0.22, w * 1.1, 10), M.chrome(), 0, 0, 0, 0, Math.PI / 2);
  return g;
}

/**
 * 造一台摩托
 * @param {object} spec { color, accent, mass, id }
 */
export function buildMotorcycle(spec) {
  const color = (spec && spec.color) || "#d9dee4";
  const accent = (spec && spec.accent) || "#f4b400";
  const bodyMat = mat({ color, rough: 0.26, metal: 0.42 });
  const accentMat = mat({ color: accent, rough: 0.3, metal: 0.4 });

  const root = new THREE.Group();
  const lean = new THREE.Group(); // 侧倾
  root.add(lean);

  const chassis = new THREE.Group();
  lean.add(chassis);

  const WB = 1.45; // 轴距
  const fz = -WB / 2 - 0.32; // 前轴 z
  const rz = WB / 2 - 0.05; // 后轴 z
  const WR = 0.33;

  /* ---------------- 车架 / 发动机 ---------------- */
  // 主脊梁（铝合金双翼梁）
  put(chassis, box(0.2, 0.13, 1.05), M.steel(), 0, 0.62, -0.02, 0.06);
  put(chassis, box(0.34, 0.1, 0.5), M.darkMetal(), 0, 0.5, 0.16, -0.12);
  // 发动机缸体
  put(chassis, box(0.36, 0.34, 0.46), M.engine(), 0, 0.45, -0.06);
  put(chassis, box(0.3, 0.1, 0.3), M.darkMetal(), 0, 0.63, -0.1);
  // 散热片
  for (let i = 0; i < 4; i++) {
    put(chassis, box(0.4, 0.02, 0.06), M.steel(), 0, 0.36 + i * 0.06, 0.06);
  }
  // 排气前段 + 尾段（四出）
  for (const side of [-1, 1]) {
    bone(chassis, 0.1 * side, 0.5, -0.16, 0.22 * side, 0.32, 0.18, 0.035, M.chrome());
    put(
      chassis, cyl(0.075, 0.085, 0.62, 12), M.chrome(),
      0.26 * side, 0.29, 0.5, Math.PI / 2
    );
    put(chassis, sph(0.085, 10), M.darkMetal(), 0.26 * side, 0.29, 0.8, 0, 0, 0);
  }
  // 摇臂
  for (const side of [-1, 1]) {
    bone(chassis, 0.1 * side, 0.46, 0.1, 0.16 * side, 0.33, rz, 0.045, M.steel());
  }
  // 后减震
  bone(chassis, 0.0, 0.9, 0.34, 0.1, 0.4, rz - 0.06, 0.045, mat({ color: accent, rough: 0.4, metal: 0.5 }));

  /* ---------------- 油箱 / 座垫 / 尾部 ---------------- */
  const tank = put(chassis, box(0.34, 0.24, 0.62), bodyMat, 0, 0.83, -0.3);
  tank.geometry = new THREE.BoxGeometry(0.34, 0.24, 0.62, 2, 2, 4);
  put(chassis, box(0.26, 0.06, 0.5), M.plastic(), 0, 0.95, -0.3); // 油箱盖条
  put(chassis, box(0.3, 0.1, 0.52), M.leather(), 0, 0.86, 0.24); // 座垫
  put(chassis, box(0.24, 0.2, 0.34), bodyMat, 0, 0.92, 0.62, -0.34); // 尾部
  put(chassis, box(0.16, 0.05, 0.1), M.taillight(), 0, 0.94, 0.79); // 尾灯
  const tailLight = put(chassis, box(0.14, 0.045, 0.03), M.taillight(), 0, 0.88, 0.8);
  // 前挡泥
  put(chassis, box(0.16, 0.05, 0.42), accentMat, 0, 0.62, fz - 0.06, -0.4);

  /* ---------------- 整流罩（车头） ---------------- */
  const fairing = new THREE.Group();
  chassis.add(fairing);
  put(fairing, box(0.44, 0.36, 0.4), bodyMat, 0, 0.78, -0.62, 0.22);
  put(fairing, box(0.4, 0.26, 0.26), bodyMat, 0, 0.72, -0.82, 0.5);
  put(fairing, box(0.34, 0.14, 0.3), accentMat, 0, 0.62, -0.72, 0.3);
  // 车头灯（双灯）
  const lights = [];
  for (const side of [-1, 1]) {
    lights.push(put(fairing, box(0.11, 0.07, 0.05), M.headlight(), 0.09 * side, 0.76, -0.94));
  }
  // 风挡
  put(fairing, box(0.3, 0.24, 0.03), M.glass(), 0, 0.98, -0.86, -0.5);
  // 后视镜
  for (const side of [-1, 1]) {
    bone(fairing, 0.2 * side, 0.9, -0.72, 0.34 * side, 0.98, -0.62, 0.016, M.darkMetal());
    put(fairing, box(0.09, 0.05, 0.03), M.darkMetal(), 0.35 * side, 1.0, -0.6);
  }
  // 侧整流罩
  for (const side of [-1, 1]) {
    put(chassis, box(0.06, 0.34, 0.7), bodyMat, 0.22 * side, 0.6, -0.24, 0, 0, 0.04 * side);
    put(chassis, box(0.05, 0.14, 0.3), accentMat, 0.24 * side, 0.5, -0.3);
  }
  // 车头导流小翼
  for (const side of [-1, 1]) {
    put(chassis, box(0.22, 0.03, 0.2), accentMat, 0.28 * side, 0.72, -0.66, 0, 0.1 * side, 0.06 * side);
  }

  /* ---------------- 前叉 + 车把 ---------------- */
  const fork = new THREE.Group();
  fork.position.set(0, 0, fz);
  chassis.add(fork);
  const rake = 0.36; // 前叉倾角
  for (const side of [-1, 1]) {
    put(fork, cyl(0.035, 0.04, 0.72, 10), M.chrome(), 0.09 * side, 0.36, -0.12, rake);
    put(fork, cyl(0.048, 0.048, 0.26, 10), M.darkMetal(), 0.09 * side, 0.62, -0.22, rake);
  }
  put(fork, box(0.3, 0.06, 0.1), M.steel(), 0, 0.72, -0.24);
  // 三星连板 + 车把
  const bar = new THREE.Group();
  bar.position.set(0, 0.86, -0.3);
  fork.add(bar);
  put(bar, box(0.62, 0.035, 0.05), M.darkMetal(), 0, 0, 0, 0, 0, 0);
  for (const side of [-1, 1]) {
    put(bar, cyl(0.03, 0.03, 0.16, 8), M.chrome(), 0.3 * side, 0.01, -0.02, 0, 0, Math.PI / 2);
    put(bar, cyl(0.034, 0.034, 0.11, 8), M.leather(), 0.38 * side, 0.01, -0.02, 0, 0, Math.PI / 2);
    put(bar, box(0.06, 0.02, 0.1), M.steel(), 0.24 * side, 0.03, -0.06); // 刹把
  }
  // 前刹车盘
  const discF = put(fork, cyl(0.17, 0.17, 0.015, 20), M.brakeDisc(), -0.14, 0, 0, 0, 0, Math.PI / 2);
  put(fork, box(0.05, 0.11, 0.09), mat({ color: accent, rough: 0.4, metal: 0.5 }), -0.16, 0.12, 0.02);

  /* ---------------- 轮子 ---------------- */
  const wheelF = buildWheel(WR, 0.13);
  wheelF.position.set(0, WR, 0);
  fork.add(wheelF);

  const wheelR = buildWheel(WR + 0.01, 0.16);
  wheelR.position.set(0, WR + 0.01, rz);
  chassis.add(wheelR);
  const discR = put(chassis, cyl(0.14, 0.14, 0.014, 18), M.brakeDisc(), 0.12, WR + 0.01, rz - 0.02, 0, 0, Math.PI / 2);

  // 链条牙盘
  put(chassis, cyl(0.11, 0.11, 0.02, 14), M.steel(), -0.13, WR + 0.01, rz - 0.02, 0, 0, Math.PI / 2);
  put(chassis, cyl(0.05, 0.05, 0.02, 10), M.steel(), -0.12, 0.45, 0.06, 0, 0, Math.PI / 2);

  // 脚踏 + 后脚蹬
  for (const side of [-1, 1]) {
    put(chassis, box(0.11, 0.025, 0.06), M.darkMetal(), 0.22 * side, 0.31, 0.2);
  }

  /* ---------------- 骑手 ---------------- */
  const rider = buildRider({
    suit: shade(color, -0.16),
    suit2: accent,
    helmet: shade(color, 0.08)
  });
  lean.add(rider.root);

  /* ---------------- 氮气喷口 ---------------- */
  const flame = new THREE.Group();
  flame.position.set(0, 0.3, 0.92);
  lean.add(flame);
  const flameCore = put(flame, coneMesh(0.09, 0.5), mat({ color: "#9be7ff", rough: 0.5, emis: "#67d8ff", emisInt: 3.2, opacity: 0.9 }), 0, 0, 0.2, Math.PI / 2);
  const flameOuter = put(flame, coneMesh(0.15, 0.8), mat({ color: "#3aa0ff", rough: 0.6, emis: "#2f7bff", emisInt: 2.0, opacity: 0.42 }), 0, 0, 0.32, Math.PI / 2);
  flame.visible = false;

  return {
    root,
    lean,
    chassis,
    fork,
    bar,
    wheelF,
    wheelR,
    discF,
    discR,
    rider: rider.parts,
    flame,
    flameCore,
    flameOuter,
    tailLight,
    headlights: lights,
    setPaint(hex) {
      bodyMat.color.set(hex);
    }
  };
}

function coneMesh(r, h) {
  return new THREE.ConeGeometry(r, h, 10, 1, true);
}

/**
 * 真人比例骑手（1.78m 坐姿）
 * 皮衣 + 头盔 + 手套 + 靴子 + 护膝，双手握把、身体前倾。
 */
function buildRider(opt) {
  const suit = mat({ color: opt.suit || "#1b1d22", rough: 0.74 });
  const suit2 = mat({ color: opt.suit2 || "#2b2f36", rough: 0.66 });
  const skin = M.skin();
  const glove = M.glove();
  const boot = mat({ color: "#0d0f12", rough: 0.8 });
  const helmet = M.helmet(opt.helmet);
  const visor = M.visor();

  const root = new THREE.Group();
  const parts = {};

  // 坐姿基准：胯在 (0, 0.88, 0.28)
  const hip = { x: 0, y: 0.9, z: 0.3 };

  // 躯干（前倾 ~40°）
  const torsoTop = { x: 0, y: 1.22, z: -0.16 };
  const torso = bone(root, hip.x, hip.y, hip.z, torsoTop.x, torsoTop.y, torsoTop.z, 0.155, suit, 0.185);
  parts.torso = torso;
  // 驼峰（racing hump）
  put(root, sph(0.115, 10), suit2, 0, 1.2, 0.02);
  // 胸腹护甲片
  put(root, box(0.26, 0.16, 0.06), suit2, 0, 1.1, -0.06, -0.5);
  // 护膝滑块的腰侧
  for (const s of [-1, 1]) put(root, box(0.05, 0.16, 0.2), suit2, 0.16 * s, 1.0, 0.06);

  // 头 + 头盔
  const neck = { x: 0, y: 1.28, z: -0.2 };
  bone(root, 0, 1.2, -0.12, neck.x, neck.y, neck.z, 0.05, skin);
  const head = new THREE.Group();
  head.position.set(0, 1.34, -0.24);
  root.add(head);
  put(head, sph(0.135, 14), helmet, 0, 0, 0);
  put(head, box(0.2, 0.09, 0.16), helmet, 0, -0.04, -0.06); // 下巴护
  put(head, box(0.21, 0.09, 0.06), visor, 0, 0.02, -0.12, 0.1); // 面罩
  put(head, box(0.06, 0.05, 0.05), mat({ color: "#0a0a0a", rough: 0.4 }), 0.11, 0.03, -0.1); // 侧通风
  parts.head = head;

  // 手臂：肩 → 肘 → 手（握把在 (±0.3, 0.87, -0.32)）
  const handPos = { y: 0.88, z: -0.3 };
  parts.arms = [];
  for (const s of [-1, 1]) {
    const shoulder = { x: 0.16 * s, y: 1.18, z: -0.1 };
    const elbow = { x: 0.26 * s, y: 1.0, z: -0.2 };
    const hand = { x: 0.3 * s, y: handPos.y, z: handPos.z };
    bone(root, shoulder.x, shoulder.y, shoulder.z, elbow.x, elbow.y, elbow.z, 0.055, suit);
    joint(root, elbow.x, elbow.y, elbow.z, 0.055, suit2);
    bone(root, elbow.x, elbow.y, elbow.z, hand.x, hand.y, hand.z, 0.046, suit);
    put(root, sph(0.058, 8), glove, hand.x, hand.y, hand.z);
    parts.arms.push({ shoulder, elbow, hand });
  }

  // 腿：胯 → 膝（外张）→ 脚蹬
  parts.legs = [];
  for (const s of [-1, 1]) {
    const hipJ = { x: 0.11 * s, y: 0.88, z: 0.24 };
    const knee = { x: 0.2 * s, y: 0.6, z: -0.06 };
    const foot = { x: 0.19 * s, y: 0.34, z: 0.22 };
    bone(root, hipJ.x, hipJ.y, hipJ.z, knee.x, knee.y, knee.z, 0.085, suit, 0.07);
    joint(root, knee.x, knee.y, knee.z, 0.075, suit2); // 护膝
    put(root, box(0.09, 0.1, 0.05), mat({ color: "#c0c6cf", rough: 0.4, metal: 0.4 }), 0.24 * s, 0.6, -0.06); // 滑块
    bone(root, knee.x, knee.y, knee.z, foot.x, foot.y, foot.z, 0.06, suit, 0.05);
    put(root, box(0.11, 0.07, 0.22), boot, foot.x, foot.y - 0.02, foot.z + 0.04);
    parts.legs.push({ hipJ, knee, foot });
  }

  // 背包带 / 拉链细节
  bone(root, -0.1, 1.16, 0.0, 0.1, 1.16, 0.0, 0.02, suit2);

  return { root, parts };
}

/**
 * 对手摩托（简化版：省掉骑手细节层级，颜色不同）
 * 复用 buildMotorcycle 保证外观一致，rider 用低模版本。
 */
export function buildRivalBike(spec) {
  const b = buildMotorcycle(spec);
  return b;
}

export default buildMotorcycle;
