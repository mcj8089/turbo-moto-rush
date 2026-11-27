/**
 * 美术公共件 · 材质缓存 / 几何工具 / 资源释放
 * ------------------------------------------------------------------
 * 全部模型都是**程序化生成的原创几何**（Box/Cylinder/Torus/Sphere 拼装），
 * 不加载任何第三方模型文件；材质走缓存，避免同色重复建 material。
 */

import * as THREE from "three";

const matCache = new Map();
const geoCache = new Map();

/**
 * 取（或建）一个标准 PBR 材质。
 * 同一组参数只创建一次，全场复用 → draw call 不变但显存/编译开销大幅降低。
 */
export function mat(opts) {
  const o = opts || {};
  const key = [
    o.color || "ffffff", o.rough == null ? 0.62 : o.rough, o.metal == null ? 0.05 : o.metal,
    o.emis || "", o.emisInt == null ? 0 : o.emisInt, o.opacity == null ? 1 : o.opacity,
    o.flatShading ? 1 : 0, o.side || 0
  ].join("|");
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(o.color || "#ffffff"),
      roughness: o.rough == null ? 0.62 : o.rough,
      metalness: o.metal == null ? 0.05 : o.metal,
      transparent: o.opacity != null && o.opacity < 1,
      opacity: o.opacity == null ? 1 : o.opacity,
      flatShading: !!o.flatShading
    });
    if (o.emis) {
      m.emissive = new THREE.Color(o.emis);
      m.emissiveIntensity = o.emisInt == null ? 1 : o.emisInt;
    }
    if (o.side) m.side = o.side;
    matCache.set(key, m);
  }
  return m;
}

/** 常用材质（命名一次，到处复用） */
export const MATERIALS = {
  tire: () => mat({ color: "#15161a", rough: 0.94, metal: 0.0 }),
  tireSide: () => mat({ color: "#25262b", rough: 0.88 }),
  chrome: () => mat({ color: "#dfe4ea", rough: 0.12, metal: 0.95 }),
  steel: () => mat({ color: "#8d949d", rough: 0.38, metal: 0.8 }),
  darkMetal: () => mat({ color: "#2c2f35", rough: 0.5, metal: 0.6 }),
  engine: () => mat({ color: "#4a4f57", rough: 0.45, metal: 0.7 }),
  plastic: () => mat({ color: "#1e2126", rough: 0.66 }),
  glass: () => mat({ color: "#9fd6ee", rough: 0.06, metal: 0.1, opacity: 0.42 }),
  headlight: () => mat({ color: "#fff8e0", rough: 0.2, emis: "#fff3c4", emisInt: 2.2 }),
  taillight: () => mat({ color: "#5a0b0b", rough: 0.3, emis: "#ff2d2d", emisInt: 1.6 }),
  indicator: () => mat({ color: "#ffb020", rough: 0.35, emis: "#ff9a1f", emisInt: 0.9 }),
  brakeDisc: () => mat({ color: "#6f757d", rough: 0.42, metal: 0.85 }),
  leather: () => mat({ color: "#1b1d22", rough: 0.78 }),
  leatherBlue: () => mat({ color: "#1f3a63", rough: 0.72 }),
  skin: () => mat({ color: "#c98d68", rough: 0.68 }),
  glove: () => mat({ color: "#101216", rough: 0.7 }),
  visor: () => mat({ color: "#0b1420", rough: 0.08, metal: 0.35, opacity: 0.72 }),
  helmet: (c) => mat({ color: c || "#e8eaed", rough: 0.24, metal: 0.12 }),
  asphalt: () => mat({ color: "#3a3f45", rough: 0.95 }),
  paint: (c, rough) => mat({ color: c, rough: rough == null ? 0.34 : rough, metal: 0.35 })
};

/** 缓存过的几何体（同参数只建一次） */
export function box(w, h, d) {
  const key = `b${w}_${h}_${d}`;
  let g = geoCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    geoCache.set(key, g);
  }
  return g;
}

export function cyl(rt, rb, h, seg) {
  const key = `c${rt}_${rb}_${h}_${seg || 12}`;
  let g = geoCache.get(key);
  if (!g) {
    g = new THREE.CylinderGeometry(rt, rb, h, seg || 12);
    geoCache.set(key, g);
  }
  return g;
}

export function sph(r, seg) {
  const key = `s${r}_${seg || 12}`;
  let g = geoCache.get(key);
  if (!g) {
    g = new THREE.SphereGeometry(r, seg || 12, (seg || 12) >> 1);
    geoCache.set(key, g);
  }
  return g;
}

export function tor(r, tube, seg) {
  const key = `t${r}_${tube}_${seg || 12}`;
  let g = geoCache.get(key);
  if (!g) {
    g = new THREE.TorusGeometry(r, tube, Math.max(6, (seg || 12) >> 1), seg || 12);
    geoCache.set(key, g);
  }
  return g;
}

/** 建一个 mesh 并挂到 parent（链式写模型用的糖） */
export function put(parent, geometry, material, x, y, z, rx, ry, rz) {
  const m = new THREE.Mesh(geometry, material);
  if (x != null) m.position.set(x, y || 0, z || 0);
  if (rx) m.rotation.x = rx;
  if (ry) m.rotation.y = ry;
  if (rz) m.rotation.z = rz;
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** 阴影开关（远景物件关掉，省一半 shadow pass） */
export function setShadow(root, cast, receive) {
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = !!cast;
      o.receiveShadow = !!receive;
    }
  });
  return root;
}

/** 释放一个对象树里「不属于缓存」的几何与材质 */
export function disposeTree(root) {
  if (!root) return;
  root.traverse((o) => {
    if (o.isMesh) {
      if (o.geometry && !Array.from(geoCache.values()).includes(o.geometry)) {
        o.geometry.dispose();
      }
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m && !Array.from(matCache.values()).includes(m)) m.dispose();
      }
    }
  });
}

/** 把 hex 字符串调亮/调暗（0.2 = +20%） */
export function shade(hex, amount) {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, Math.max(-0.6, Math.min(0.6, amount)));
  return "#" + c.getHexString();
}

/** 从数组里按权重取一个（颜色/车型随机） */
export function weightedPick(map) {
  let total = 0;
  for (const k in map) total += map[k];
  let r = Math.random() * total;
  for (const k in map) {
    r -= map[k];
    if (r <= 0) return k;
  }
  return Object.keys(map)[0];
}

/** 可复用的随机数（关卡 seed 固定 → 弯道/道具分布每次一致，方便截图复现） */
export function makeRng(seed) {
  let s = (seed || 1) >>> 0;
  return function rng() {
    // xorshift32
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
