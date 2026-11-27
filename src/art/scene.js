/**
 * 场景 · 真实世界道路环境
 * ------------------------------------------------------------------
 * 组成：
 *   SkyDome      —— 自定义 GLSL 渐变天穹（含太阳/月亮/星空），无外部贴图
 *   Environment  —— 路面 tile 池（沿路径弯曲铺设 + 回收）、护栏、路灯、
 *                   楼群/树木/岩石/集装箱/广告牌等主题道具、检查点龙门架
 *   Weather      —— 雨/沙尘粒子 + 雾 + 湿地面反光
 *
 * 性能策略：
 *   1. 一个 tile 内同材质零件全部合批（见 art/batch.js）→ 每 tile 只有几个 draw call；
 *   2. tile 按里程索引循环复用，内容用「tileIndex 派生的确定性随机」重建，
 *      所以同一条路线每次跑看到的楼和树都一样（截图可复现）；
 *   3. 只有近处 tile 投影，远处靠雾遮住。
 */

import * as THREE from "three";
import { box, cyl, sph, put, mat, makeRng } from "./parts.js";
import { Batcher } from "./batch.js";

const TILE = 24; // 每块路面长度（米）
const RSEG = 4; // 路面纵向分段数：一条带跨 RSEG 段贴合弯道

/* ============================ 天穹 ============================ */
export function createSky() {
  const geo = new THREE.SphereGeometry(1, 24, 16);
  const uniforms = {
    uTop: { value: new THREE.Color("#2f7fc4") },
    uBottom: { value: new THREE.Color("#bfe4f5") },
    uSun: { value: new THREE.Vector3(0.4, 0.6, -0.7) },
    uSunColor: { value: new THREE.Color("#fff2d0") },
    uNight: { value: 0 },
    uTime: { value: 0 }
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop; uniform vec3 uBottom; uniform vec3 uSun; uniform vec3 uSunColor;
      uniform float uNight; uniform float uTime;
      varying vec3 vDir;
      float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
      void main() {
        float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
        float t = smoothstep(0.34, 0.86, h);
        vec3 col = mix(uBottom, uTop, t);
        // 地平线亮带
        float band = exp(-abs(vDir.y) * 7.0);
        col += uSunColor * band * (0.18 + 0.22 * (1.0 - uNight));
        // 太阳/月亮
        vec3 sd = normalize(uSun);
        float d = max(dot(normalize(vDir), sd), 0.0);
        col += uSunColor * pow(d, 220.0) * 2.4;
        col += uSunColor * pow(d, 8.0) * 0.16;
        // 夜空星点
        if (uNight > 0.01) {
          vec3 g = floor(vDir * 140.0);
          float s = hash(g);
          float star = step(0.9965, s) * smoothstep(0.02, 0.4, vDir.y);
          float tw = 0.6 + 0.4 * sin(uTime * 2.0 + s * 40.0);
          col += vec3(0.9, 0.95, 1.0) * star * tw * uNight * 1.6;
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
  const mesh = new THREE.Mesh(geo, material);
  // 半径必须小于相机 far（CFG.camera.far = 620），否则整个天穹被裁掉 → 天空全黑
  mesh.scale.setScalar(500);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms, material };
}

/* ============================ 广告牌贴图（原创标语） ============================ */
const SLOGANS = [
  ["TURBO MOTO RUSH", "#ff3d8b"], ["RIDE THE LINE", "#22d3ee"], ["PIPY GAMES", "#ffd166"],
  ["NITRO OR NOTHING", "#a3e635"], ["HIGHWAY IS HONEST", "#ff9f43"], ["GEAR UP · GO FAST", "#7dd3fc"],
  ["NEON MILE 88", "#b026ff"], ["OIL & ADRENALINE", "#f472b6"]
];
const billboardCache = new Map();

function billboardTexture(index) {
  if (billboardCache.has(index)) return billboardCache.get(index);
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d");
  const [text, color] = SLOGANS[index % SLOGANS.length];
  g.fillStyle = "#0d1016";
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = color;
  g.lineWidth = 6;
  g.strokeRect(8, 8, 240, 112);
  g.fillStyle = color;
  g.font = "bold 30px Arial, Helvetica, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const words = text.split(" ");
  if (words.length > 2) {
    g.fillText(words.slice(0, 2).join(" "), 128, 50);
    g.fillText(words.slice(2).join(" "), 128, 86);
  } else {
    g.fillText(text, 128, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  billboardCache.set(index, tex);
  return tex;
}

/* ============================ 主题配方 ============================ */
// 每种主题：楼/树/石/路灯/屏障/隧道/海 的开关与密度
const RECIPES = {
  coast: { buildings: 0.25, palms: 1.0, rocks: 0.5, lamps: 0.5, sea: true, wall: 0, containers: 0, pines: 0, neon: 0 },
  city: { buildings: 1.0, palms: 0, rocks: 0.1, lamps: 1.0, sea: false, wall: 0.3, containers: 0, pines: 0, neon: 0.7 },
  desert: { buildings: 0.15, palms: 0, rocks: 1.0, lamps: 0.4, sea: false, wall: 0.1, containers: 0, pines: 0, neon: 0, cacti: 1 },
  alpine: { buildings: 0.12, palms: 0, rocks: 0.8, lamps: 0.35, sea: false, wall: 0.7, containers: 0, pines: 1.2, neon: 0 },
  rain: { buildings: 0.5, palms: 0, rocks: 0.2, lamps: 1.0, sea: false, wall: 0.8, containers: 0, pines: 0.3, neon: 0.2 },
  dock: { buildings: 0.4, palms: 0, rocks: 0.1, lamps: 0.9, sea: true, wall: 0, containers: 1.2, pines: 0, neon: 0.2, cranes: 0.5 },
  canyon: { buildings: 0.05, palms: 0, rocks: 1.3, lamps: 0.3, sea: false, wall: 1.0, containers: 0, pines: 0.1, neon: 0 },
  neon: { buildings: 1.1, palms: 0, rocks: 0.1, lamps: 1.2, sea: false, wall: 0.25, containers: 0, pines: 0, neon: 1.0 }
};

/* ============================ 环境主体 ============================ */
export class Environment {
  constructor(scene, cfg) {
    this.scene = scene;
    this.cfg = cfg;
    this.tileGroup = new THREE.Group();
    this.tileGroup.name = "road-tiles";
    scene.add(this.tileGroup);

    this.sky = createSky();
    scene.add(this.sky.mesh);

    this.tiles = new Map(); // index -> Group
    this.gates = [];
    this.gateGroup = new THREE.Group();
    scene.add(this.gateGroup);

    this.themeName = "coast";
    this.weatherKey = "clear";
    this.lowFx = false;
    this.batcher = new Batcher();

    // 地面（跟随玩家的大平面）
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      mat({ color: "#c9b47a", rough: 0.95 })
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.ground.scale.set(1400, 1400, 1);
    this.ground.frustumCulled = false;
    this.scene.add(this.ground);

    // 海面（coast / dock 用）
    // 必须浮在大地平面之上、且近边离路 60 m 以外，否则会被地面整块盖住看不见
    this.sea = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      mat({ color: "#1d6fa8", rough: 0.24, metal: 0.35, opacity: 0.92, side: THREE.DoubleSide })
    );
    this.sea.rotation.x = -Math.PI / 2;
    this.sea.position.y = -0.02;
    this.sea.scale.set(1200, 1600, 1);
    this.sea.visible = false;
    this.sea.frustumCulled = false;
    this.scene.add(this.sea);

    this.fog = new THREE.Fog("#a9d3e8", cfg.world.fogNear, cfg.world.fogFar);
    this.scene.fog = this.fog;

    this.weather = null;
    this.lastPlayerTile = -9999;
  }

  /* ---------------------------- 主题切换 ---------------------------- */
  setTheme(themeName, weatherKey, opts) {
    const themes = this.cfg.themes;
    const th = themes[themeName] || themes.coast;
    this.themeName = themes[themeName] ? themeName : "coast";
    this.weatherKey = weatherKey || "clear";
    this.lowFx = !!(opts && opts.lowFx);
    this.recipe = RECIPES[this.themeName] || RECIPES.coast;
    this.th = th;

    // 天穹
    this.sky.uniforms.uTop.value.set(th.sky[0]);
    this.sky.uniforms.uBottom.value.set(th.sky[1]);
    const sun = this.cfg.world.sunDir;
    const night = th.env === "night" || this.weatherKey === "neon";
    this.sky.uniforms.uSun.value.set(sun[0], sun[1] * (night ? 0.5 : 1), sun[2]);
    this.sky.uniforms.uSunColor.value.set(th.sun);
    this.sky.uniforms.uNight.value = night ? 1 : 0;

    // 雾
    this.fog.color.set(th.fog);
    const wet = this.weatherKey === "rain" || this.weatherKey === "storm";
    this.fog.near = this.cfg.world.fogNear * (this.weatherKey === "fog" ? 0.5 : 1);
    this.fog.far = this.cfg.world.fogFar * (this.weatherKey === "fog" ? 0.55 : wet ? 0.78 : 1);

    // 材质
    // side:DoubleSide —— 同一条带的左右两侧是镜像铺设的，三角形绕向相反
    this.mats = {
      asphalt: mat({
        color: th.asphalt,
        rough: wet ? 0.28 : 0.92,
        metal: wet ? 0.42 : 0.04,
        side: THREE.DoubleSide
      }),
      line: mat({ color: th.line, rough: 0.55, emis: th.line, emisInt: night ? 0.25 : 0.05, side: THREE.DoubleSide }),
      shoulder: mat({ color: th.ground, rough: 0.98, side: THREE.DoubleSide }),
      rail: mat({ color: "#9aa3ad", rough: 0.44, metal: 0.72, side: THREE.DoubleSide }),
      railPost: mat({ color: "#5c646e", rough: 0.6, metal: 0.5, side: THREE.DoubleSide }),
      rumbleA: mat({ color: "#e2e6ea", rough: 0.7 }),
      rumbleB: mat({ color: "#c0392b", rough: 0.7 }),
      ground: mat({ color: th.ground, rough: 0.96 }),
      prop: mat({ color: th.prop, rough: 0.8 }),
      propDark: mat({ color: shadeHex(th.prop, -0.16), rough: 0.82 }),
      concrete: mat({ color: "#8d9199", rough: 0.9 }),
      glass: mat({
        color: night ? "#1a2438" : "#7f97ad",
        rough: 0.14, metal: 0.6,
        emis: night ? th.accent : "#000000", emisInt: night ? 0.35 : 0
      }),
      neon: mat({ color: th.accent, rough: 0.4, emis: th.accent, emisInt: 1.8 }),
      lamp: mat({ color: night ? "#fff0c0" : "#cfd6dd", rough: 0.4, emis: night ? "#ffe9a8" : "#000000", emisInt: night ? 2.4 : 0 }),
      lampPole: mat({ color: "#4a5058", rough: 0.55, metal: 0.6 }),
      rock: mat({ color: shadeHex(th.prop, -0.05), rough: 0.95, flatShading: true }),
      foliage: mat({ color: this.themeName === "alpine" ? "#27432c" : "#3f7a3a", rough: 0.9 }),
      trunk: mat({ color: "#5a4630", rough: 0.92 }),
      container: mat({ color: "#b8452f", rough: 0.72, metal: 0.2 }),
      container2: mat({ color: "#1d6fa8", rough: 0.72, metal: 0.2 }),
      container3: mat({ color: "#2f7d5b", rough: 0.72, metal: 0.2 }),
      gate: mat({ color: "#39404a", rough: 0.5, metal: 0.7 }),
      gateGlow: mat({ color: th.accent, rough: 0.4, emis: th.accent, emisInt: 2.2 }),
      check: mat({ color: "#f2f4f7", rough: 0.6 })
    };
    this.ground.material = this.mats.ground;
    this.sea.visible = !!this.recipe.sea;

    // 灯光（跟随太阳方向）
    this._setupLights(night);
    // 天气
    this._buildWeather();

    // 已有 tile 全部重建
    for (const g of this.tiles.values()) {
      disposeGroup(g);
    }
    this.tiles.clear();
    this.lastPlayerTile = -9999;
  }

  _setupLights(night) {
    if (this.lightRig) {
      this.scene.remove(this.lightRig);
      disposeGroup(this.lightRig);
    }
    const rig = new THREE.Group();
    const sun = this.cfg.world.sunDir;
    const dir = new THREE.DirectionalLight(new THREE.Color(this.th.sun), night ? 0.55 : 1.5);
    dir.position.set(sun[0] * 60, sun[1] * 60, sun[2] * 60);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.near = 4;
    dir.shadow.camera.far = 120;
    const S = 26;
    dir.shadow.camera.left = -S;
    dir.shadow.camera.right = S;
    dir.shadow.camera.top = S;
    dir.shadow.camera.bottom = -S;
    dir.shadow.bias = -0.0008;
    dir.target.position.set(0, 0, 0);
    rig.add(dir);
    rig.add(dir.target);
    this.sunLight = dir;

    const hemi = new THREE.HemisphereLight(
      new THREE.Color(this.th.sky[1]), new THREE.Color(this.th.ground), night ? 0.75 : 1.0
    );
    rig.add(hemi);
    const amb = new THREE.AmbientLight(new THREE.Color(this.th.accent), night ? 0.35 : 0.22);
    rig.add(amb);
    this.ambLight = amb;
    this.hemiLight = hemi;
    this.scene.add(rig);
    this.lightRig = rig;
  }

  /* ---------------------------- 天气 ---------------------------- */
  _buildWeather() {
    if (this.weather) {
      this.scene.remove(this.weather.points);
      this.weather.geometry.dispose();
      this.weather = null;
    }
    const key = this.weatherKey;
    if (key !== "rain" && key !== "storm") return;
    const count = this.lowFx ? 500 : key === "storm" ? 1500 : 1100;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const spread = { x: 70, y: 46, z: 150 };
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * spread.x;
      pos[i * 3 + 1] = Math.random() * spread.y;
      pos[i * 3 + 2] = (Math.random() - 0.5) * spread.z;
    }
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const material = new THREE.PointsMaterial({
      color: new THREE.Color(key === "storm" ? "#d8b98a" : "#cfe4f2"),
      size: key === "storm" ? 0.16 : 0.1,
      sizeAttenuation: true,
      transparent: true,
      opacity: key === "storm" ? 0.55 : 0.75,
      depthWrite: false
    });
    const points = new THREE.Points(geo, material);
    points.frustumCulled = false;
    this.scene.add(points);
    this.weather = { points, geometry: geo, count, spread, speed: key === "storm" ? 26 : 62, slant: key === "storm" ? 0.7 : 0.12 };
  }

  /* ---------------------------- 每帧更新 ---------------------------- */
  update(playerS, path, cameraPos, dt) {
    const t = performance.now() / 1000;
    this.sky.uniforms.uTime.value = t;
    this.sky.mesh.position.set(path.center(playerS), 0, -playerS);

    // 地面/海跟随
    this.ground.position.set(path.center(playerS), -0.06, -playerS);
    if (this.sea.visible) this.sea.position.set(path.center(playerS) - 660, -0.02, -playerS);

    // 灯光跟着车走（保证 shadow camera 覆盖玩家附近）
    if (this.sunLight) {
      const sun = this.cfg.world.sunDir;
      this.sunLight.position.set(
        path.center(playerS) + sun[0] * 60,
        sun[1] * 60,
        -playerS + sun[2] * 60
      );
      this.sunLight.target.position.set(path.center(playerS), 0, -playerS);
      this.sunLight.target.updateMatrixWorld();
    }

    // tile 生成 / 回收
    const idx = Math.floor(playerS / TILE);
    const ahead = this.lowFx ? 12 : Math.ceil(this.cfg.world.drawDistance / TILE) + 1;
    if (idx !== this.lastPlayerTile) {
      this.lastPlayerTile = idx;
      // 起点之前不铺 tile：center() 对 s<0 会钳到 0，而 heading() 是解析式，
      // 两者一不一致，那几块路面就会歪着叠在起跑线上
      const keepFrom = Math.max(0, idx - 3);
      const keepTo = idx + ahead;
      for (const [i, g] of this.tiles) {
        if (i < keepFrom || i > keepTo) {
          this.tileGroup.remove(g);
          disposeGroup(g);
          this.tiles.delete(i);
        }
      }
      for (let i = keepFrom; i <= keepTo; i++) {
        if (!this.tiles.has(i)) {
          const g = this._buildTile(i, path);
          this.tiles.set(i, g);
          this.tileGroup.add(g);
        }
        const g = this.tiles.get(i);
        const sMid = i * TILE + TILE / 2;
        g.position.set(path.center(sMid), 0, -sMid);
        g.rotation.y = -path.heading(sMid);
      }
    }

    // 天气粒子跟随 + 下落
    if (this.weather && cameraPos) {
      const w = this.weather;
      w.points.position.set(cameraPos.x, 0, cameraPos.z);
      const arr = w.geometry.attributes.position.array;
      const fall = w.speed * Math.min(1.6, 0.6 + Math.abs(dt) * 60);
      for (let i = 0; i < w.count; i++) {
        const j = i * 3;
        arr[j + 1] -= fall * dt * (w.speed > 40 ? 1 : 1.4);
        arr[j] += w.slant * fall * dt * 0.4;
        arr[j + 2] += (w.speed > 40 ? 0.5 : 0) + 26 * dt;
        if (arr[j + 1] < 0) {
          arr[j + 1] = w.spread.y;
          arr[j] = (Math.random() - 0.5) * w.spread.x;
          arr[j + 2] = (Math.random() - 0.5) * w.spread.z;
        }
        if (arr[j + 2] > w.spread.z * 0.5) arr[j + 2] = -w.spread.z * 0.5;
      }
      w.geometry.attributes.position.needsUpdate = true;
    }
  }

  /* ---------------------------- 单块路面 ---------------------------- */
  /**
   * 把「里程 s、横向偏移 x」处的零件换算到 tile 的局部坐标系。
   * tile 组整体按 heading(sMid)  rigid 旋转，而中心线的 z 恒等于 -s，
   * 所以直盒子铺在弯道上既横向错位又纵向留缝 —— 必须逐段回投。
   */
  _local(path, sMid, s, x) {
    const hm = path.heading(sMid);
    const hs = path.heading(s);
    const dx = path.center(s) + x * Math.cos(hs) - path.center(sMid);
    const dz = -(s - sMid) + x * Math.sin(hs);
    const ch = Math.cos(hm);
    const sh = Math.sin(hm);
    return { x: dx * ch + dz * sh, z: -dx * sh + dz * ch, rot: hm - hs };
  }

  /**
   * 沿弯道铺设的连续三角带。
   * section = 横截面折线 [{x:横向偏移, y:高度}...]，相邻两点之间拉成一个面。
   * 直盒子铺在弯道上既错位留缝、又必须靠重叠掩盖缝隙（共面重叠 = z-fighting），
   * 路面/边线/护栏这类长条零件全部改用这种逐段回投的带子。
   */
  _ribbon(path, sMid, seg, section) {
    const pos = [];
    const pt = (s, p) => {
      const f = this._local(path, sMid, s, p.x);
      return [f.x, p.y, f.z];
    };
    for (let k = 0; k < seg; k++) {
      const a = sMid - TILE / 2 + (TILE * k) / seg;
      const c = sMid - TILE / 2 + (TILE * (k + 1)) / seg;
      for (let i = 0; i + 1 < section.length; i++) {
        const p0 = pt(a, section[i]);
        const p1 = pt(a, section[i + 1]);
        const p2 = pt(c, section[i + 1]);
        const p3 = pt(c, section[i]);
        pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
        pos.push(p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }

  _buildTile(index, path) {
    const g = new THREE.Group();
    const b = this.batcher;
    const rng = makeRng(index * 2654435761 + this.themeName.length * 7919 + 17);
    const R = this.cfg.road;
    const m = this.mats;
    const hw = R.halfWidth;
    const laneW = (hw * 2) / R.lanes;
    const sMid = index * TILE + TILE / 2;

    /** 用 tile 局部坐标 (x, z) 放一个贴弯道的零件 */
    const put = (geo, material, x, y, z) => {
      const f = this._local(path, sMid, sMid + z, x);
      b.add(geo, material, [f.x, y, f.z], [0, f.rot, 0]);
    };
    /** 铺一条贴弯道的带子（横截面见 _ribbon） */
    const band = (material, section) => b.add(this._ribbon(path, sMid, RSEG, section), material);

    /* --- 主路面：y=0，左右各多铺 0.3 m 压住路肩 --- */
    band(m.asphalt, [{ x: -(hw + 0.3), y: 0 }, { x: hw + 0.3, y: 0 }]);

    /* --- 路肩 + 边线 + 护栏：分高度铺，靠重叠保证无缝且不共面 --- */
    for (const s of [-1, 1]) {
      band(m.shoulder, [
        { x: s * (hw + 0.1), y: -0.02 },
        { x: s * (hw + R.shoulder), y: -0.02 }
      ]);
      band(m.line, [
        { x: s * (hw - 0.31), y: 0.008 },
        { x: s * (hw - 0.09), y: 0.008 }
      ]);
      band(m.rail, [
        { x: s * R.barrier, y: 0.63 },
        { x: s * R.barrier, y: 0.93 }
      ]);
      band(m.railPost, [
        { x: s * R.barrier, y: 0.5 },
        { x: s * R.barrier, y: 0.62 }
      ]);
    }

    /* --- 车道虚线 + 红白 rumble + 护栏立柱 --- */
    for (let lane = 1; lane < R.lanes; lane++) {
      const x = -hw + lane * laneW;
      for (let k = 0; k < 3; k++) {
        put(box(0.16, 0.03, 4.2), m.line, x, 0.012, -TILE / 2 + 2 + k * 8 + (index % 3));
      }
    }
    for (const s of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        // 压在路面边上、首尾相接：留出间隔会像路边搁了几块木板
        put(box(0.55, 0.05, 4), k % 2 ? m.rumbleA : m.rumbleB,
          s * (hw + 0.05), 0.0, -TILE / 2 + k * 4 + 2);
      }
      for (let k = 0; k < 3; k++) {
        put(box(0.14, 0.9, 0.14), m.railPost, s * R.barrier, 0.42, -TILE / 2 + k * 8 + 4);
      }
    }

    /* --- 路灯（夜间/城区密，其他稀） --- */
    const lampDensity = this.recipe.lamps;
    if (rng() < lampDensity) {
      const s = index % 2 === 0 ? 1 : -1;
      const poleZ = (rng() - 0.5) * TILE * 0.5;
      const arm = 1.9;
      put(cyl(0.09, 0.13, 7.4, 8), m.lampPole, s * (R.barrier + 1.4), 3.7, poleZ);
      put(box(arm, 0.12, 0.12), m.lampPole, s * (R.barrier + 1.4 - arm / 2), 7.3, poleZ);
      put(box(0.7, 0.14, 0.3), m.lamp, s * (R.barrier + 1.4 - arm), 7.2, poleZ);
      // 灯下光池（贴地亮片，比真点光源便宜得多）
      put(box(4.2, 0.02, 6.2), mat({
        color: "#000000", emis: this.th.accent, emisInt: 0.28, opacity: 0.16
      }), s * (R.barrier - 1.5), 0.02, poleZ);
    }

    /* --- 主题道具 --- */
    this._addProps(b, g, rng, index, R, m);

    /* --- 隧道/龙门架（部分主题偶发） --- */
    if (this.recipe.wall > 0.5 && rng() < 0.1) {
      for (let k = 0; k < 3; k++) {
        const z = -TILE / 2 + k * 10 + 5;
        for (const s of [-1, 1]) {
          put(box(1.2, 6.4, 1.2), m.concrete, s * (R.barrier + 1.6), 3.2, z);
        }
        put(box(R.barrier * 2 + 5, 1.2, 1.2), m.concrete, 0, 6.6, z);
      }
    }

    const meshes = b.build(g, { cast: false, receive: true });
    // 路面接收阴影，近处道具投影
    for (const mesh of meshes) mesh.receiveShadow = true;
    return g;
  }

  _addProps(b, g, rng, index, R, m) {
    const rec = this.recipe;
    const far = R.barrier + 4;

    /* 楼群 */
    const bn = rec.buildings > 0 ? Math.round(rec.buildings * (1 + rng() * 2)) : 0;
    for (let i = 0; i < bn; i++) {
      const s = rng() < 0.5 ? -1 : 1;
      const h = 6 + rng() * (this.themeName === "neon" ? 46 : 26);
      const w = 7 + rng() * 11;
      const d = 7 + rng() * 10;
      const x = s * (far + 8 + rng() * 42);
      const z = (rng() - 0.5) * TILE;
      b.add(box(w, h, d), rng() < 0.5 ? m.prop : m.propDark, [x, h / 2 - 0.2, z]);
      // 窗带（夜间发光）：必须比楼体略大一圈，否则整条被包在楼里看不见
      const floors = Math.max(1, Math.floor(h / 3.4));
      for (let f = 0; f < floors; f++) {
        if (rng() < 0.35) continue;
        b.add(box(w + 0.24, 0.9, d + 0.24), m.glass, [x, 1.8 + f * 3.4, z]);
      }
      if (rec.neon > 0 && rng() < rec.neon * 0.55) {
        b.add(box(w * 0.7, 0.35, 0.35), m.neon, [x, h * (0.4 + rng() * 0.5), z - d / 2 - 0.2]);
        b.add(box(0.35, h * 0.5, 0.35), m.neon, [x + w * 0.4, h * 0.6, z - d / 2 - 0.1]);
      }
      if (this.themeName === "city" || this.themeName === "neon") {
        b.add(box(0.5, 3 + rng() * 4, 0.5), m.railPost, [x, h + 1.5, z]); // 天线
      }
    }

    /* 声屏障（雨城/高速） */
    if (rec.wall > 0.4) {
      for (const s of [-1, 1]) {
        if (rng() < rec.wall) {
          b.add(box(0.6, 3.4, TILE), m.concrete, [s * (R.barrier + 1.2), 1.7, 0]);
        }
      }
    }

    /* 山壁（峡谷/山地） */
    if (rec.wall > 0.6) {
      for (const s of [-1, 1]) {
        if (rng() < 0.85) {
          const h = 12 + rng() * 26;
          b.add(box(14, h, TILE + 2), m.rock, [s * (far + 12 + rng() * 8), h / 2 - 1, (rng() - 0.5) * 4]);
        }
      }
    }

    /* 棕榈 / 针叶树 / 仙人掌 / 岩石 */
    const trees = Math.round((rec.palms + rec.pines) * (0.4 + rng() * 1.6));
    for (let i = 0; i < trees; i++) {
      const s = rng() < 0.5 ? -1 : 1;
      const x = s * (far + 3 + rng() * 26);
      const z = (rng() - 0.5) * TILE;
      if (rec.pines > 0.5 && (rng() < 0.7 || rec.palms === 0)) {
        b.add(cyl(0.22, 0.3, 3.2, 6), m.trunk, [x, 1.6, z]);
        for (let k = 0; k < 3; k++) {
          b.add(cyl(0.05, 2.1 - k * 0.5, 2.4 - k * 0.4, 7), m.foliage, [x, 3.2 + k * 1.5, z]);
        }
      } else if (rec.cacti) {
        b.add(cyl(0.24, 0.28, 3.0, 8), m.foliage, [x, 1.5, z]);
        b.add(cyl(0.16, 0.16, 1.2, 6), m.foliage, [x + 0.6, 1.9, z], [0, 0, -0.9]);
        b.add(cyl(0.14, 0.14, 0.9, 6), m.foliage, [x - 0.5, 2.3, z], [0, 0, 0.9]);
      } else {
        const h = 5 + rng() * 4;
        b.add(cyl(0.16, 0.3, h, 6), m.trunk, [x, h / 2, z], [(rng() - 0.5) * 0.1, 0, (rng() - 0.5) * 0.1]);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + rng();
          b.add(box(2.6, 0.14, 0.5), m.foliage, [x + Math.cos(a) * 1.1, h - 0.2, z + Math.sin(a) * 1.1], [0, -a, 0.28]);
        }
      }
    }
    const rocks = Math.round(rec.rocks * (rng() < 0.7 ? 1 : 2));
    for (let i = 0; i < rocks; i++) {
      const s = rng() < 0.5 ? -1 : 1;
      const sz = 0.8 + rng() * 3.2;
      b.add(sph(sz, 6), m.rock, [s * (far + 2 + rng() * 30), sz * 0.4, (rng() - 0.5) * TILE], [rng(), rng(), rng()], [1, 0.6 + rng() * 0.5, 1]);
    }

    /* 集装箱 / 吊车（港口） */
    if (rec.containers > 0) {
      const n = Math.round(rec.containers * (1 + rng() * 2));
      for (let i = 0; i < n; i++) {
        const s = rng() < 0.5 ? -1 : 1;
        const x = s * (far + 6 + rng() * 26);
        const z = (rng() - 0.5) * TILE;
        const stack = 1 + Math.floor(rng() * 3);
        for (let k = 0; k < stack; k++) {
          const cm = rng() < 0.4 ? m.container : rng() < 0.6 ? m.container2 : m.container3;
          b.add(box(6, 2.6, 2.5), cm, [x, 1.3 + k * 2.6, z], [0, rng() < 0.3 ? Math.PI / 2 : 0, 0]);
        }
      }
    }
    if (rec.cranes > 0 && rng() < rec.cranes * 0.35) {
      const s = rng() < 0.5 ? -1 : 1;
      const x = s * (far + 18 + rng() * 18);
      const z = (rng() - 0.5) * TILE;
      b.add(box(1.2, 26, 1.2), m.railPost, [x, 13, z]);
      b.add(box(24, 1.2, 1.2), m.railPost, [x - s * 8, 25.4, z]);
      b.add(box(1.2, 6, 1.2), m.railPost, [x, 22.6, z]);
      b.add(box(3, 3, 3), m.container, [x - s * 16, 18, z]);
    }

    /* 广告牌 */
    if (rng() < 0.16 + rec.buildings * 0.05) {
      const s = rng() < 0.5 ? -1 : 1;
      const x = s * (far + 4 + rng() * 12);
      const z = (rng() - 0.5) * TILE * 0.6;
      const h = 8 + rng() * 5;
      const bi = Math.floor(rng() * SLOGANS.length);
      b.add(box(0.4, h, 0.4), m.railPost, [x - 1.6, h / 2, z]);
      b.add(box(0.4, h, 0.4), m.railPost, [x + 1.6, h / 2, z]);
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(9, 4.5),
        new THREE.MeshBasicMaterial({ map: billboardTexture(bi), side: THREE.DoubleSide })
      );
      panel.position.set(x, h + 2.2, z);
      // 法线必须留在 +Z（来车方向）附近，否则牌面背对玩家，
      // DoubleSide 会把文字镜像显示出来。向内偏一点做出立体感。
      panel.rotation.y = -0.4 * s;
      g.add(panel);
    }
  }

  /* ---------------------------- 检查点龙门架 ---------------------------- */
  addGate(s, kind) {
    const m = this.mats;
    const R = this.cfg.road;
    const g = new THREE.Group();
    const b = new Batcher();
    const glow = kind === "finish"
      ? mat({ color: "#f2f4f7", rough: 0.5, emis: "#ffffff", emisInt: 1.2 })
      : m.gateGlow;
    for (const side of [-1, 1]) {
      b.add(box(0.9, 8.4, 0.9), m.gate, [side * (R.halfWidth + 1.6), 4.2, 0]);
      b.add(box(0.5, 0.5, 2.4), m.gate, [side * (R.halfWidth + 1.6), 8.2, 0]);
    }
    b.add(box(R.halfWidth * 2 + 4.4, 1.3, 0.9), m.gate, [0, 8.6, 0]);
    b.add(box(R.halfWidth * 2 + 3.2, 0.5, 0.4), glow, [0, 7.8, 0]);
    b.add(box(R.halfWidth * 2 + 3.2, 0.16, 0.5), glow, [0, 0.08, 0]);
    if (kind === "finish") {
      for (let i = 0; i < 12; i++) {
        b.add(box(1.2, 0.06, 1.2), i % 2 ? m.check : mat({ color: "#14161a", rough: 0.7 }), [-6.6 + i * 1.2, 0.05, 0]);
      }
    }
    b.build(g, { cast: false, receive: false });
    g.userData.kind = kind;
    g.userData.s = s;
    this.gateGroup.add(g);
    this.gates.push(g);
    return g;
  }

  positionGates(playerS, path) {
    for (const g of this.gates) {
      const s = g.userData.s;
      const near = Math.abs(s - playerS) < this.cfg.world.drawDistance;
      g.visible = near;
      if (!near) continue;
      g.position.set(path.center(s), 0, -s);
      g.rotation.y = -path.heading(s);
    }
  }

  clearGates() {
    for (const g of this.gates) {
      this.gateGroup.remove(g);
      disposeGroup(g);
    }
    this.gates.length = 0;
  }

  dispose() {
    for (const g of this.tiles.values()) disposeGroup(g);
    this.tiles.clear();
    this.clearGates();
    if (this.weather) {
      this.scene.remove(this.weather.points);
      this.weather.geometry.dispose();
      this.weather.material.dispose();
    }
    if (this.sky) {
      this.scene.remove(this.sky.mesh);
      this.sky.mesh.geometry.dispose();
      this.sky.material.dispose();
    }
  }
}

function shadeHex(hex, amount) {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, amount);
  return "#" + c.getHexString();
}

function disposeGroup(group) {
  group.traverse((o) => {
    if (o.isMesh || o.isPoints) {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const mm of mats) {
        // 共享缓存材质不释放（由 mat() 统一管理）
        if (mm && mm.userData && mm.userData.shared) continue;
      }
    }
  });
  group.clear();
}

export default Environment;
