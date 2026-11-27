/**
 * 键盘输入
 * ------------------------------------------------------------------
 * WASD / 方向键油门刹车转向，Shift 氮气，空格侧滑刹车，Esc/P 暂停，R 重开。
 * 只记录「按键状态」，不在事件里改游戏逻辑（避免掉帧时输入丢失）。
 */

const MAP = {
  KeyW: "throttle", ArrowUp: "throttle",
  KeyS: "brake", ArrowDown: "brake",
  KeyA: "left", ArrowLeft: "left",
  KeyD: "right", ArrowRight: "right",
  ShiftLeft: "nitro", ShiftRight: "nitro",
  Space: "slide"
};

export class Input {
  constructor(target) {
    this.el = target || window;
    this.state = {
      throttle: false, brake: false, left: false, right: false,
      nitro: false, slide: false
    };
    this.pressed = { pause: false, restart: false };
    this.enabled = true;
    this._onKey = this._onKey.bind(this);
    this._onBlur = this._onBlur.bind(this);
    this.anyKeyFlag = false;
  }

  attach() {
    this.el.addEventListener("keydown", this._onKey, { passive: false });
    this.el.addEventListener("keyup", this._onKey);
    this.el.addEventListener("blur", this._onBlur);
    return this;
  }

  detach() {
    this.el.removeEventListener("keydown", this._onKey);
    this.el.removeEventListener("keyup", this._onKey);
    this.el.removeEventListener("blur", this._onBlur);
    return this;
  }

  _onKey(e) {
    this.anyKeyFlag = true;
    const act = MAP[e.code];
    if (act) {
      if (!this.enabled) return;
      this.state[act] = e.type === "keydown";
      if (act === "slide" || act === "nitro") e.preventDefault(); // 别滚动页面
    }
    if (e.type === "keydown") {
      if (e.code === "Escape" || e.code === "KeyP") this.pressed.pause = true;
      if (e.code === "KeyR") this.pressed.restart = true;
    }
  }

  _onBlur() {
    this.clear();
  }

  clear() {
    for (const k in this.state) this.state[k] = false;
  }

  /** 覆盖一份输入（自动演示 / 截图脚本用） */
  applyOverride(o) {
    if (!o) return this.state;
    for (const k of ["throttle", "brake", "left", "right", "nitro", "slide"]) {
      if (o[k] != null) this.state[k] = !!o[k];
    }
    return this.state;
  }

  get steer() {
    // 正 = 向右压（与 x 轴正方向一致）
    return (this.state.right ? 1 : 0) - (this.state.left ? 1 : 0);
  }
}

export default Input;
