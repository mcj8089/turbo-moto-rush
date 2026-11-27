/**
 * 特效 · 粒子 / 速度线 / 拾取物 / 胎痕
 * ------------------------------------------------------------------
 * 全部对象池化：一次分配、反复复用，主循环里不 new（避免 GC 抖动）。
 *   ParticlePool —— 火花 / 烟尘 / 碎片 / 水花 共用一套 Points
 *   SpeedLines   —— 相机空间的加色线条，速度越高越明显（速度感核心）
 *   PickupPool   —— 金币 / 氮气罐 / 维修包
 *   SkidMarks    —— 地面胎痕（贴地 quad，池满回收最旧的）
 */

import * as THREE from "three";
import { box, cyl, sph, tor, put, mat } from "./parts.js";

/* ============================ 粒子池 ============================ */
export class ParticlePool {
  constructor(scene, max) {
    this.max = max || 420;
    this.pos = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 3);
    this.size = new Float32Array(this.max);
    this.vel = new Float32Array(this.max * 3);
    this.life = new Float32Array(this.max);
    this.maxLife = new Float32Array(this.max);
    this.grav = new Float32Array(this.max);
    this.drag = new Float32Array(this.max);
    this.cursor = 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute("size", new THREE.BufferAttribute(this.size, 1));
    this.geometry = geo;
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 520 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float size; attribute vec3 color; varying vec3 vColor; uniform float uScale;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = max(1.0, size * uScale / max(0.001, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float r = dot(d, d);
          if (r > 0.25) discard;
          float a = smoothstep(0.25, 0.0, r);
          gl_FragColor = vec4(vColor, a);
        }
      `
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    scene.add(this.points);
    this._c = new THREE.Color();
  }

  /** 发射一簇粒子 */
  emit(x, y, z, count, opts) {
    const o = opts || {};
    this._c.set(o.color || "#ffd166");
    const spread = o.spread == null ? 3.2 : o.spread;
    const up = o.up == null ? 2.2 : o.up;
    for (let i = 0; i < count; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const j = idx * 3;
      this.pos[j] = x + (Math.random() - 0.5) * 0.4;
      this.pos[j + 1] = y + (Math.random() - 0.5) * 0.3;
      this.pos[j + 2] = z + (Math.random() - 0.5) * 0.4;
      const rel = o.baseVel || 0;
      this.vel[j] = (Math.random() - 0.5) * spread - rel * 0.2;
      this.vel[j + 1] = Math.random() * up + 0.4;
      this.vel[j + 2] = (Math.random() - 0.5) * spread + rel;
      const lf = (o.life || 0.6) * (0.6 + Math.random() * 0.8);
      this.life[idx] = lf;
      this.maxLife[idx] = lf;
      this.size[idx] = (o.size || 0.16) * (0.6 + Math.random() * 0.9);
      this.grav[idx] = o.gravity == null ? -9 : o.gravity;
      this.drag[idx] = o.drag == null ? 1.2 : o.drag;
      const cv = o.colorVar == null ? 0.15 : o.colorVar;
      this.col[j] = Math.min(1, this._c.r + (Math.random() - 0.5) * cv);
      this.col[j + 1] = Math.min(1, this._c.g + (Math.random() - 0.5) * cv);
      this.col[j + 2] = Math.min(1, this._c.b + (Math.random() - 0.5) * cv);
    }
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        this.size[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const j = i * 3;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      this.vel[j + 1] += this.grav[i] * dt;
      const damp = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[j] *= damp;
      this.vel[j + 1] *= damp;
      this.vel[j + 2] *= damp;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] < 0.05) {
        this.pos[j + 1] = 0.05;
        this.vel[j + 1] *= -0.25;
      }
      this.size[i] = Math.max(0, this.size[i]) * 1;
      this.size[i] *= 0.94 + 0.06 * k;
      if (this.life[i] <= 0) this.size[i] = 0;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
    this.geometry.attributes.size.needsUpdate = true;
  }

  reset() {
    this.life.fill(0);
    this.size.fill(0);
    this.geometry.attributes.size.needsUpdate = true;
  }
}

/* ============================ 速度线 ============================ */
export class SpeedLines {
  constructor(camera, count) {
    const n = count || 70;
    this.n = n;
    const geo = new THREE.BufferGeometry();
    this.arr = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.5 + Math.random() * 0.7;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r * 0.62;
      const z = -0.5 - Math.random() * 1.4;
      const j = i * 6;
      this.arr[j] = x; this.arr[j + 1] = y; this.arr[j + 2] = z;
      this.arr[j + 3] = x * 1.12; this.arr[j + 4] = y * 1.12; this.arr[j + 5] = z * 1.9;
    }
    geo.setAttribute("position", new THREE.BufferAttribute(this.arr, 3));
    this.material = new THREE.LineBasicMaterial({
      color: new THREE.Color("#ffffff"),
      transparent: true,
      opacity: 0,
      depthTest: false,
      blending: THREE.AdditiveBlending
    });
    this.lines = new THREE.LineSegments(geo, this.material);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 8;
    camera.add(this.lines);
    this.geometry = geo;
  }

  update(strength01, t) {
    const o = Math.max(0, Math.min(1, strength01));
    this.material.opacity = o * 0.5;
    this.lines.visible = o > 0.02;
    if (!this.lines.visible) return;
    const arr = this.arr;
    for (let i = 0; i < this.n; i++) {
      const j = i * 6;
      arr[j + 2] += (1.6 + o * 5.2);
      arr[j + 5] += (1.6 + o * 5.2);
      if (arr[j + 5] > -0.35) {
        const a = Math.random() * Math.PI * 2;
        const r = 0.42 + Math.random() * 0.75;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r * 0.62;
        const z = -1.4 - Math.random() * 1.6;
        arr[j] = x; arr[j + 1] = y; arr[j + 2] = z;
        arr[j + 3] = x * 1.1; arr[j + 4] = y * 1.1; arr[j + 5] = z * 0.62;
      }
    }
    this.geometry.attributes.position.needsUpdate = true;
  }
}

/* ============================ 拾取物 ============================ */
const PICKUP_KINDS = { coin: 0, nitro: 1, kit: 2 };

export class PickupPool {
  constructor(scene, size) {
    this.scene = scene;
    this.items = [];
    this.geo = {
      coin: cyl(0.34, 0.34, 0.07, 14),
      nitro: box(0.42, 0.72, 0.42),
      kit: box(0.66, 0.44, 0.66)
    };
    this.mat = {
      coin: mat({ color: "#ffd54a", rough: 0.22, metal: 0.9, emis: "#ffca28", emisInt: 0.7 }),
      nitro: mat({ color: "#37d5ff", rough: 0.3, metal: 0.4, emis: "#22d3ee", emisInt: 2.0 }),
      kit: mat({ color: "#f0f3f7", rough: 0.5, emis: "#ff5a5a", emisInt: 0.5 }),
      cross: mat({ color: "#e11d2a", rough: 0.5, emis: "#ff2d2d", emisInt: 0.8 })
    };
  }

  /** 在里程 s、横向 x 放一个拾取物 */
  spawn(kind, s, x, path) {
    let mesh = this.items.find((i) => !i.alive);
    if (!mesh) {
      const g = new THREE.Group();
      if (kind === "coin") {
        put(g, this.geo.coin, this.mat.coin, 0, 0, 0, Math.PI / 2);
      } else if (kind === "nitro") {
        put(g, this.geo.nitro, this.mat.nitro, 0, 0.6, 0);
        put(g, cyl(0.1, 0.1, 0.24, 8), mat({ color: "#0d1b22", rough: 0.5 }), 0, 1.02, 0);
      } else {
        put(g, this.geo.kit, this.mat.kit, 0, 0.4, 0);
        put(g, box(0.4, 0.1, 0.02), this.mat.cross, 0, 0.44, 0.34);
        put(g, box(0.1, 0.4, 0.02), this.mat.cross, 0, 0.44, 0.34);
      }
      this.scene.add(g);
      mesh = { root: g, alive: false, kind, s: 0, x: 0, spin: 0 };
      this.items.push(mesh);
    }
    mesh.kind = kind;
    mesh.alive = true;
    mesh.s = s;
    mesh.x = x;
    mesh.root.visible = true;
    return mesh;
  }

  update(dt, path, playerS, onPickup) {
    for (const it of this.items) {
      if (!it.alive) continue;
      if (it.s < playerS - 12) {
        it.alive = false;
        it.root.visible = false;
        continue;
      }
      if (it.s - playerS > 260) {
        it.root.visible = false;
        continue;
      }
      it.root.visible = true;
      it.spin += dt * 3.2;
      const p = path.sample(it.s, it.x);
      it.root.position.set(p.x, 0.55 + Math.sin(it.spin * 1.6) * 0.12, p.z);
      it.root.rotation.y = it.spin;
      if (onPickup) onPickup(it);
    }
  }

  clear() {
    for (const it of this.items) {
      it.alive = false;
      it.root.visible = false;
    }
  }
}

/* ============================ 胎痕 ============================ */
export class SkidMarks {
  constructor(scene, count) {
    this.pool = [];
    this.cursor = 0;
    const geo = new THREE.PlaneGeometry(0.24, 2.2);
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color("#0a0a0d"),
      transparent: true,
      opacity: 0.34,
      depthWrite: false
    });
    for (let i = 0; i < (count || 60); i++) {
      const m = new THREE.Mesh(geo, material);
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      scene.add(m);
      this.pool.push({ mesh: m, life: 0 });
    }
    this.geometry = geo;
    this.material = material;
  }

  drop(x, y, z, rot, width) {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    p.mesh.visible = true;
    p.mesh.position.set(x, 0.02, z);
    p.mesh.rotation.set(-Math.PI / 2, 0, rot);
    p.mesh.scale.x = width || 1;
    p.life = 3.4;
  }

  update(dt) {
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) p.mesh.visible = false;
    }
  }

  clear() {
    for (const p of this.pool) {
      p.life = 0;
      p.mesh.visible = false;
    }
  }
}

/* ============================ 氮气尾焰网格 ============================ */
export function makeFlameMesh() {
  const g = new THREE.Group();
  const core = put(g, new THREE.ConeGeometry(0.12, 0.9, 10, 1, true), mat({
    color: "#e8fbff", rough: 0.5, emis: "#bff3ff", emisInt: 3.4
  }), 0, 0, 0.45, Math.PI / 2);
  const outer = put(g, new THREE.ConeGeometry(0.24, 1.6, 10, 1, true), mat({
    color: "#2f7bff", rough: 0.6, emis: "#2f7bff", emisInt: 2.2, opacity: 0.4
  }), 0, 0, 0.8, Math.PI / 2);
  return { root: g, core, outer };
}

export default ParticlePool;
