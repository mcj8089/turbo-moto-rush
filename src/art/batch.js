/**
 * 合批工具 · 把一个 tile 里同材质的几十个零件压成 1 个 mesh
 * ------------------------------------------------------------------
 * 3D 竞速场景里，路面 / 护栏 / 路灯 / 楼群会重复上百次，逐个 add mesh
 * 会把 draw call 推到 1000+ 直接掉帧。这里在生成 tile 时就把同材质几何
 * 合并（顶点写进一个大 buffer），一个 tile 只剩 3~5 个 draw call。
 *
 * 用法：
 *   const b = new Batcher();
 *   b.add(box(1,1,1), asphaltMat, pos, euler, scale);
 *   b.build(group);   // 生成合并后的 mesh 并 reset
 */

import * as THREE from "three";

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

export class Batcher {
  constructor() {
    this.buckets = new Map(); // material -> geometry[]
  }

  /**
   * @param {THREE.BufferGeometry} src 源几何（可以是缓存的，内部会克隆）
   * @param {THREE.Material} material
   * @param {number[]|THREE.Vector3} pos
   * @param {number[]|THREE.Euler} rot 欧拉角（弧度）
   * @param {number|number[]} scale
   */
  add(src, material, pos, rot, scale) {
    if (!src || !material) return null;
    const g = src.index ? src.toNonIndexed() : src.clone();
    _v.set(pos ? pos[0] || 0 : 0, pos ? pos[1] || 0 : 0, pos ? pos[2] || 0 : 0);
    if (Array.isArray(rot) || rot) {
      _e.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
      _q.setFromEuler(_e);
    } else {
      _q.identity();
    }
    const sc = scale == null ? 1 : scale;
    _s.set(Array.isArray(sc) ? sc[0] : sc, Array.isArray(sc) ? sc[1] : sc, Array.isArray(sc) ? sc[2] : sc);
    _m4.compose(_v, _q, _s);
    g.applyMatrix4(_m4);
    let list = this.buckets.get(material);
    if (!list) {
      list = [];
      this.buckets.set(material, list);
    }
    list.push(g);
    return g;
  }

  /** 合并并挂到 parent 下 */
  build(parent, opts) {
    const o = opts || {};
    const meshes = [];
    for (const [material, list] of this.buckets) {
      if (!list.length) continue;
      let total = 0;
      for (const g of list) total += g.attributes.position.count;
      const pos = new Float32Array(total * 3);
      const nor = new Float32Array(total * 3);
      const uv = new Float32Array(total * 2);
      let p = 0;
      let n = 0;
      let u = 0;
      for (const g of list) {
        const pa = g.attributes.position.array;
        const na = g.attributes.normal ? g.attributes.normal.array : null;
        const ua = g.attributes.uv ? g.attributes.uv.array : null;
        const cnt = g.attributes.position.count;
        pos.set(pa, p);
        if (na) nor.set(na, p);
        if (ua) uv.set(ua, n);
        p += cnt * 3;
        n += cnt * 2;
        g.dispose();
      }
      const merged = new THREE.BufferGeometry();
      merged.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      merged.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      merged.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = o.cast !== false;
      mesh.receiveShadow = !!o.receive;
      mesh.name = o.name || "batched";
      if (parent) parent.add(mesh);
      meshes.push(mesh);
    }
    this.buckets.clear();
    return meshes;
  }

  clear() {
    for (const list of this.buckets.values()) list.forEach((g) => g.dispose());
    this.buckets.clear();
  }
}

/** 更直观的一次性合并：给定 [{geo, mat, pos, rot, scale}] 输出按材质分组的 mesh */
export function batchAll(parent, items, opts) {
  const b = new Batcher();
  for (const it of items) b.add(it.geo, it.mat, it.pos, it.rot, it.scale);
  return b.build(parent, opts);
}

const _pm = new THREE.Matrix4();

/**
 * 把一个「零件群」压扁：按材质合并成极少的 mesh，返回新的 holder Group。
 * 车流这种「同结构重复 20 次」的模型用它把 draw call 从 20×15 降到 20×3。
 * 需要单独动的零件（例如会转的轮子）打 obj.userData.keepSeparate = true 即可保留。
 * @param {THREE.Group} group 已摆好局部坐标的模型组
 * @param {object} opts { cast, receive }
 */
export function mergeGroup(group, opts) {
  const o = opts || {};
  group.updateMatrixWorld(true);
  const keep = [];
  group.traverse((n) => {
    if (n !== group && n.userData && n.userData.keepSeparate) keep.push(n);
  });
  const isKept = (node) => {
    for (const k of keep) {
      let p = node;
      while (p && p !== group) {
        if (p === k) return true;
        p = p.parent;
      }
    }
    return false;
  };

  const b = new Batcher();
  group.traverse((node) => {
    if (!node.isMesh || isKept(node)) return;
    _pm.copy(group.matrixWorld).invert().multiply(node.matrixWorld);
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const m of mats) {
      const src = node.geometry;
      const g = src.index ? src.toNonIndexed() : src.clone();
      g.applyMatrix4(_pm);
      let list = b.buckets.get(m);
      if (!list) {
        list = [];
        b.buckets.set(m, list);
      }
      list.push(g);
    }
  });

  const holder = new THREE.Group();
  holder.name = group.name + "-merged";
  const merged = b.build(holder, { cast: o.cast !== false, receive: !!o.receive });
  for (const mesh of merged) mesh.frustumCulled = true;
  for (const k of keep) {
    k.parent && k.parent.remove(k);
    holder.add(k);
  }
  if (group.parent) {
    holder.position.copy(group.position);
    holder.rotation.copy(group.rotation);
    holder.scale.copy(group.scale);
    group.parent.add(holder);
  }
  return holder;
}

export default Batcher;
