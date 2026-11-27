/**
 * 界面层（DOM，不是 canvas）
 * ------------------------------------------------------------------
 * 需求明确要「真人 UI」：所有面板是真实 HTML/CSS 控件，不用贴图假按钮。
 * 结构：一次性 build 出全部屏幕，show* 方法只负责切 .active 与填数据。
 *
 * 与游戏层的唯一契约是 this.cb（由 main.js 注入），UI 自己不碰状态机。
 */

import { GAME_CONFIG as CFG } from "../../config/game.config.js";
import { LEVELS, LEVEL_COUNT } from "../../config/levels.js";
import { SHARE_BASE_URL } from "../../config/domains.config.js";

const PLATFORMS = [
  { id: "x", key: "share_platform_x", url: (t, u) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(t)}&url=${encodeURIComponent(u)}` },
  { id: "facebook", key: "share_platform_facebook", url: (t, u) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u)}&quote=${encodeURIComponent(t)}` },
  { id: "whatsapp", key: "share_platform_whatsapp", url: (t, u) => `https://wa.me/?text=${encodeURIComponent(t + " " + u)}` },
  { id: "telegram", key: "share_platform_telegram", url: (t, u) => `https://t.me/share/url?url=${encodeURIComponent(u)}&text=${encodeURIComponent(t)}` },
  { id: "reddit", key: "share_platform_reddit", url: (t, u) => `https://www.reddit.com/submit?url=${encodeURIComponent(u)}&title=${encodeURIComponent(t)}` },
  { id: "email", key: "share_platform_email", url: (t, u) => `mailto:?subject=${encodeURIComponent(t)}&body=${encodeURIComponent("\n" + u)}` }
];

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}

function num(n) {
  return (Math.round(n || 0) || 0).toLocaleString("en-US");
}

function mmss(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export class UI {
  constructor(opts) {
    const o = opts || {};
    this.root = o.root || document.getElementById("ui");
    this.i18n = o.i18n;
    this.audio = o.audio;
    this.save = o.save;
    this.cb = {};
    this.screens = {};
    this.current = null;
    this.toasts = [];
    this._lockTimer = null;
    this._build();
  }

  t(key, vars) {
    return this.i18n ? this.i18n.t(key, vars) : key;
  }

  click(node, fn) {
    node.addEventListener("click", (e) => {
      e.preventDefault();
      if (this.audio && this.audio.play) this.audio.play("ui_click");
      fn(e);
    });
    return node;
  }

  /* ================================================================
     构建
     ================================================================ */
  _build() {
    this._buildLoading();
    this._buildMenu();
    this._buildLevels();
    this._buildHowto();
    this._buildIntro();
    this._buildPause();
    this._buildResult();
    this._buildShop();
    this._buildShare();
    this._buildHud();
    this._buildToastHost();
    this._buildAdOverlay();
    this._buildLock();
    this._buildFatal();
  }

  _screen(id, cls) {
    const s = el("div", "screen " + (cls || ""), "");
    s.id = "scr-" + id;
    s.setAttribute("data-screen", id);
    this.root.appendChild(s);
    this.screens[id] = s;
    return s;
  }

  /* ---------------- 加载 ---------------- */
  _buildLoading() {
    const s = this._screen("loading", "center");
    s.innerHTML = `
      <div class="load-box">
        <div class="load-mark">TURBO<span>MOTO</span>RUSH</div>
        <div class="load-bar"><i></i></div>
        <div class="load-txt">${this.t("loading")}</div>
      </div>`;
    this.loadBar = s.querySelector(".load-bar i");
    this.loadTxt = s.querySelector(".load-txt");
    this.showLoading(0);
  }

  showLoading(p, key) {
    this.loading = true;
    this.screens.loading.classList.add("active");
    if (this.loadBar) this.loadBar.style.width = Math.round(Math.max(0, Math.min(1, p)) * 100) + "%";
    if (this.loadTxt) this.loadTxt.textContent = key ? this.t(key) : this.t("loading");
  }

  hideLoading() {
    this.loading = false;
    this.screens.loading.classList.remove("active");
  }

  /* ---------------- 主菜单 ---------------- */
  _buildMenu() {
    const s = this._screen("menu");
    s.innerHTML = `
      <div class="menu-wrap">
        <header class="brand">
          <div class="brand-mark">TURBO<i>MOTO</i>RUSH</div>
          <div class="brand-sub" data-i18n="menu_tagline"></div>
        </header>
        <div class="menu-actions">
          <button class="btn primary big" data-act="play"><span data-i18n="btn_play"></span></button>
          <div class="menu-row">
            <button class="btn" data-act="quick"><span data-i18n="btn_quick"></span></button>
            <button class="btn" data-act="levels"><span data-i18n="btn_levels"></span></button>
            <button class="btn" data-act="garage"><span data-i18n="btn_garage"></span></button>
          </div>
          <div class="menu-row">
            <button class="btn ghost" data-act="howto"><span data-i18n="btn_howto"></span></button>
            <button class="btn ghost" data-act="share"><span data-i18n="btn_share"></span></button>
            <button class="btn ghost tiny" data-act="reset"><span data-i18n="menu_reset"></span></button>
          </div>
        </div>
        <div class="menu-stats"></div>
        <footer class="menu-foot">
          <span class="ver"></span>
          <button class="icobtn" data-act="sound" title="Sound"></button>
        </footer>
      </div>`;
    this.menuStats = s.querySelector(".menu-stats");
    s.querySelector(".ver").textContent = this.t("version", { v: CFG.meta.version });
    this._bindActions(s);
  }

  _bindActions(scope) {
    scope.querySelectorAll("[data-act]").forEach((b) => {
      this.click(b, () => {
        const act = b.getAttribute("data-act");
        if (this.cb[act]) this.cb[act]();
      });
    });
  }

  showMenu(d) {
    this.hideAll();
    this._activate("menu");
    const st = d || {};
    this.menuStats.innerHTML = `
      <div class="stat"><b>${num(st.cash)}</b><span>${this.t("menu_cash")}</span></div>
      <div class="stat"><b>${st.bestLevel || 1}/${LEVEL_COUNT}</b><span>${this.t("menu_best_route")}</span></div>
      <div class="stat"><b>${num(st.topSpeed)}</b><span>km/h · ${this.t("menu_top_speed")}</span></div>
      <div class="stat"><b>${(num(Math.round((st.totalDistance || 0) / 1000)))} km</b><span>${this.t("menu_total_distance")}</span></div>
      <div class="stat"><b>${num(st.quickBest)}</b><span>m · ${this.t("quick_best")}</span></div>`;
    const play = this.screens.menu.querySelector('[data-act="play"] span');
    play.textContent = st.bestLevel > 1
      ? this.t("menu_continue", { n: st.bestLevel })
      : this.t("btn_play");
    this._setSoundIcon(this.screens.menu.querySelector('[data-act="sound"]'));
  }

  _setSoundIcon(btn) {
    if (!btn) return;
    const on = this.save && this.save.state.sound !== false;
    btn.textContent = on ? "🔊" : "🔇";
    btn.classList.toggle("off", !on);
  }

  /* ---------------- 关卡选择 ---------------- */
  _buildLevels() {
    const s = this._screen("levels");
    s.innerHTML = `
      <div class="panel wide">
        <header class="panel-head">
          <h2 data-i18n="levels_title"></h2>
          <button class="icobtn" data-act="levels_close">✕</button>
        </header>
        <div class="level-grid"></div>
      </div>`;
    this.levelGrid = s.querySelector(".level-grid");
    this._bindActions(s);
  }

  showLevelSelect(state) {
    this.hideAll();
    this._activate("levels");
    const best = (state && state.bestLevel) || 1;
    this.levelGrid.innerHTML = LEVELS.map((L) => {
      const locked = L.id > best;
      const cleared = state && state.cleared && state.cleared[L.id];
      const goal = L.goal === "boss"
        ? this.t("goal_boss", { boss: this.t(CFG.bosses[L.boss].nameKey) })
        : L.goal === "position"
          ? this.t("goal_position", { n: L.topN, r: L.rivals })
          : this.t("goal_distance", { d: num(L.distance) });
      const bestTime = cleared ? mmss(cleared.time) : this.t("levels_notime");
      return `
        <button class="lv ${locked ? "locked" : ""} ${cleared ? "cleared" : ""}" data-level="${L.id}" ${locked ? "disabled" : ""}>
          <div class="lv-top"><span class="lv-n">${L.id}</span><span class="lv-stars">${"★".repeat(cleared ? 3 : 0)}${"☆".repeat(cleared ? 0 : L.stars)}</span></div>
          <div class="lv-name">${this.t(L.nameKey)}</div>
          <div class="lv-goal">${goal}</div>
          <div class="lv-meta"><span>${this.t("theme_" + L.theme)}</span><span>${num(L.distance)} m</span><span>${cleared ? this.t("levels_best") + " " + bestTime : mmss(L.timeLimit)}</span></div>
          ${locked ? `<div class="lv-lock">${this.t("levels_locked")}</div>` : ""}
        </button>`;
    }).join("");
    this.levelGrid.querySelectorAll("[data-level]").forEach((b) => {
      this.click(b, () => {
        if (b.classList.contains("locked")) {
          this.toast("levels_locked");
          return;
        }
        if (this.cb.level_pick) this.cb.level_pick(Number(b.getAttribute("data-level")));
      });
    });
  }

  /* ---------------- 教学 ---------------- */
  _buildHowto() {
    const s = this._screen("howto");
    s.innerHTML = `
      <div class="panel">
        <header class="panel-head">
          <h2 data-i18n="howto_title"></h2>
          <button class="icobtn" data-act="howto_close">✕</button>
        </header>
        <p class="panel-sub" data-i18n="howto_sub"></p>
        <div class="ctrl-list"></div>
        <ul class="tips"></ul>
        <button class="btn primary block" data-act="howto_close"><span data-i18n="howto_close"></span></button>
      </div>`;
    this._bindActions(s);
  }

  showHowto() {
    this.hideAll();
    this._activate("howto");
    const rows = [
      ["key_w", "ctrl_throttle"], ["key_s", "ctrl_brake"], ["key_ad", "ctrl_steer"],
      ["key_shift", "ctrl_nitro"], ["key_space", "ctrl_handbrake"], ["key_esc", "ctrl_pause"], ["key_r", "ctrl_restart"]
    ];
    this.screens.howto.querySelector(".ctrl-list").innerHTML = rows
      .map(([k, l]) => `<div class="ctrl"><kbd>${this.t(k)}</kbd><span>${this.t(l)}</span></div>`)
      .join("") + `<div class="ctrl"><kbd>◈</kbd><span>${this.t("ctrl_touch")}</span></div>`;
    this.screens.howto.querySelector(".tips").innerHTML = ["tip_traffic", "tip_nitro", "tip_damage", "tip_time", "tip_boss"]
      .map((k) => `<li>${this.t(k)}</li>`)
      .join("");
  }

  /* ---------------- 开场简报 ---------------- */
  _buildIntro() {
    const s = this._screen("intro");
    s.innerHTML = `
      <div class="intro-card">
        <div class="intro-eyebrow"></div>
        <h2 class="intro-name"></h2>
        <div class="intro-goal"></div>
        <div class="intro-grid"></div>
        <p class="intro-hint"></p>
        <div class="intro-actions">
          <button class="btn ghost" data-act="intro_back"><span data-i18n="btn_levels"></span></button>
          <button class="btn primary big" data-act="intro_start"><span data-i18n="intro_start"></span></button>
        </div>
      </div>`;
    this._bindActions(s);
  }

  showIntro(d) {
    this.hideAll();
    this._activate("intro");
    const s = this.screens.intro;
    s.querySelector(".intro-eyebrow").textContent = d.mode === "quick"
      ? this.t("quick_title")
      : this.t("intro_route", { n: d.levelId });
    s.querySelector(".intro-name").textContent = d.name;
    s.querySelector(".intro-goal").innerHTML = `<span>${this.t("objective_label")}</span><b>${this.t(d.goalKey, {
      n: d.mode === "quick" ? 0 : d.topN || d.bossOvertakes
    })}</b>`;
    const cells = [
      [this.t("intro_theme"), d.themeName + " · " + this.t("weather_" + (d.weatherKey || "clear"))],
      [this.t("intro_distance"), d.mode === "quick" ? "∞" : num(d.distance) + " m"],
      [this.t("intro_time"), d.timeLimit ? mmss(d.timeLimit) : "—"],
      [this.t("intro_traffic"), num(d.traffic)],
      [this.t("intro_rivals"), num(d.rivals)],
      [this.t("intro_boss"), d.bossName ? d.bossName + " ×" + d.bossOvertakes : "—"]
    ];
    s.querySelector(".intro-grid").innerHTML = cells
      .map(([k, v]) => `<div class="cell"><span>${k}</span><b>${v}</b></div>`)
      .join("");
    s.querySelector(".intro-hint").textContent = d.hint || "";
    s.querySelector('[data-act="intro_back"] span').textContent = this.t("btn_levels");
    s.querySelector('[data-act="intro_start"] span').textContent = this.t("intro_start");
  }

  /* ---------------- 暂停 ---------------- */
  _buildPause() {
    const s = this._screen("pause", "dim");
    s.innerHTML = `
      <div class="panel small">
        <h2 data-i18n="paused_title"></h2>
        <div class="col">
          <button class="btn primary block" data-act="resume"><span data-i18n="btn_resume"></span></button>
          <button class="btn block" data-act="restart"><span data-i18n="btn_restart"></span></button>
          <button class="btn block" data-act="share"><span data-i18n="btn_share"></span></button>
          <button class="btn ghost block" data-act="sound_toggle"><span></span></button>
          <button class="btn danger block" data-act="quit"><span data-i18n="btn_quit"></span></button>
        </div>
      </div>`;
    this._bindActions(s);
  }

  showPause() {
    this._activate("pause", true);
    const b = this.screens.pause.querySelector('[data-act="sound_toggle"] span');
    b.textContent = this.save.state.sound === false ? this.t("btn_sound_off") : this.t("btn_sound_on");
  }

  /* ---------------- 结算（胜 / 负 / 无尽） ---------------- */
  _buildResult() {
    const s = this._screen("result");
    s.innerHTML = `
      <div class="panel result">
        <div class="res-eyebrow"></div>
        <h2 class="res-title"></h2>
        <p class="res-reason"></p>
        <div class="res-stars"></div>
        <div class="res-grid"></div>
        <div class="res-cash"></div>
        <div class="res-actions"></div>
      </div>`;
    this.resBox = s;
  }

  _statRow(k, v) {
    return `<div class="cell"><span>${this.t(k)}</span><b>${v}</b></div>`;
  }

  _fillResult(r, mode) {
    const s = this.screens.result;
    const title = s.querySelector(".res-title");
    const reason = s.querySelector(".res-reason");
    const eyebrow = s.querySelector(".res-eyebrow");
    const stars = s.querySelector(".res-stars");
    const grid = s.querySelector(".res-grid");
    const cash = s.querySelector(".res-cash");
    const actions = s.querySelector(".res-actions");

    s.classList.remove("win", "lose", "quick");
    s.classList.add(mode);

    eyebrow.textContent = r.mode === "quick"
      ? this.t("quick_title")
      : this.t("intro_route", { n: r.levelId }) + " · " + this.t("level_" + r.levelId + "_name");

    if (mode === "win") {
      title.textContent = r.goal === "boss" ? this.t("win_boss_title") : this.t("win_title");
      reason.textContent = r.perfect ? this.t("win_perfect") : "";
      stars.innerHTML = "★".repeat(r.stars) + "☆".repeat(3 - r.stars);
    } else if (mode === "quick") {
      title.textContent = this.t("quick_over_title");
      reason.innerHTML = r.newBest ? `<b class="record">${this.t("quick_new_best")}</b>` : "";
      stars.innerHTML = "";
    } else {
      const map = {
        lose_time: "lose_timeout_title",
        lose_wreck: "lose_wreck_title",
        lose_position: "lose_position_title",
        lose_boss: "lose_boss_title"
      };
      title.textContent = this.t(map[r.reasonKey] || "lose_wreck_title");
      const rm = {
        lose_time: this.t("lose_reason_time", { d: num(Math.max(0, (r.targetDistance || 0) - r.distance)) }),
        lose_wreck: this.t("lose_reason_wreck"),
        lose_position: this.t("lose_reason_position", { p: r.position, n: r.topN || 3 }),
        lose_boss: this.t("lose_reason_boss", { a: r.bossOvertakes, b: r.bossOvertakeGoal })
      };
      reason.textContent = rm[r.reasonKey] || "";
      stars.innerHTML = "";
    }

    const cells = [];
    if (mode === "quick" || mode === "lose") cells.push(this._statRow("win_distance", num(r.distance) + " m"));
    if (mode === "win") cells.push(this._statRow("win_time", mmss(r.time)));
    if (mode === "win" && r.goal === "distance") cells.push(this._statRow("win_distance", num(r.distance) + " m"));
    if (r.goal === "position") cells.push(this._statRow("win_position", "P" + r.position));
    cells.push(this._statRow("win_top_speed", num(r.topSpeed) + " km/h"));
    cells.push(this._statRow("win_nearmiss", num(r.nearMiss)));
    cells.push(this._statRow("win_best_combo", "x" + num(r.comboMax)));
    if (mode === "win" && r.goal === "boss") cells.push(this._statRow("win_overtakes", num(r.bossOvertakes)));
    cells.push(this._statRow("win_lives", num(Math.max(0, 3 + (this.save.state.upgrades.armor >= CFG.economy.armorExtraLife ? 1 : 0) - r.wrecks))));
    grid.innerHTML = cells.join("");

    cash.innerHTML = mode === "win" && r.bonus
      ? `<div class="cash-row"><span>${this.t("win_cash_earned")}</span><b>${num(r.runCash)}</b></div>` +
        Object.keys(r.bonus).filter((k) => r.bonus[k]).map((k) => {
          const labels = { level: "win_route_bonus", time: "win_time_bonus", position: "win_position", boss: "win_boss_title", perfect: "toast_perfect", doubled: "win_doubled" };
          return `<div class="cash-row"><span>${this.t(labels[k] || k)}</span><b>+${num(r.bonus[k])}</b></div>`;
        }).join("") +
        `<div class="cash-row total"><span>${this.t("hud_cash")}</span><b>${num(r.cash)}</b></div>`
      : `<div class="cash-row total"><span>${this.t("lose_cash_kept")}</span><b>${num(r.cash)}</b></div>`;

    const btns = [];
    if (mode === "win") {
      if (r.mode === "career" && r.levelId < LEVEL_COUNT) btns.push(["next", this.t("btn_next"), "primary big"]);
      btns.push(["double", this.t("btn_double"), ""]);
      btns.push(["replay", this.t("btn_replay"), ""]);
      btns.push(["garage", this.t("btn_garage_from_win"), ""]);
      btns.push(["share", this.t("btn_share_win"), "ghost"]);
      btns.push(["quit", this.t("btn_quit"), "ghost"]);
    } else if (mode === "quick") {
      btns.push(["retry", this.t("btn_quick"), "primary big"]);
      btns.push(["share", this.t("btn_share_win"), ""]);
      btns.push(["garage", this.t("btn_garage_from_win"), ""]);
      btns.push(["quit", this.t("btn_quit"), "ghost"]);
    } else {
      btns.push(["revive", this.t("btn_revive"), "primary big"]);
      btns.push(["retry", this.t("btn_retry"), ""]);
      btns.push(["garage", this.t("btn_garage"), ""]);
      btns.push(["share", this.t("btn_share"), "ghost"]);
      btns.push(["quit", this.t("btn_quit"), "ghost"]);
    }
    actions.innerHTML = btns.map(([a, label, cls]) =>
      `<button class="btn ${cls}" data-act="${a}"><span>${label}</span></button>`).join("");
    actions.querySelectorAll("[data-act]").forEach((b) => {
      this.click(b, () => {
        const act = b.getAttribute("data-act");
        if (this.cb[act]) this.cb[act]();
      });
    });
    if (this.cb.revive && mode !== "win") {
      const rv = actions.querySelector('[data-act="revive"]');
      if (rv) rv.insertAdjacentHTML("afterend", `<span class="btn-hint">${this.t("btn_revive_hint")}</span>`);
    }
  }

  showWin(r) {
    this.hideAll();
    this._activate("result");
    this._fillResult(r, "win");
  }

  showLose(r) {
    this.hideAll();
    this._activate("result");
    this._fillResult(r, "lose");
  }

  showQuickOver(r) {
    this.hideAll();
    this._activate("result");
    this._fillResult(r, "quick");
  }

  /* ---------------- 车库 ---------------- */
  _buildShop() {
    const s = this._screen("shop");
    s.innerHTML = `
      <div class="panel wide">
        <header class="panel-head">
          <h2 data-i18n="garage_title"></h2>
          <div class="garage-cash"></div>
          <button class="icobtn" data-act="shop_back">✕</button>
        </header>
        <div class="tabs">
          <button class="tab active" data-tab="bikes" data-i18n="garage_tab_bikes"></button>
          <button class="tab" data-tab="upgrades" data-i18n="garage_tab_upgrades"></button>
        </div>
        <div class="shop-list"></div>
        <p class="panel-sub" data-i18n="garage_hint"></p>
      </div>`;
    this.shopList = s.querySelector(".shop-list");
    this._bindActions(s);
    s.querySelectorAll(".tab").forEach((tab) => {
      this.click(tab, () => {
        s.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === tab));
        this.shopTab = tab.getAttribute("data-tab");
        this._renderShop();
      });
    });
    this.shopTab = "bikes";
  }

  showShop(state) {
    this.hideAll();
    this._activate("shop");
    this.shopState = state;
    this._renderShop();
  }

  _renderShop() {
    const st = this.shopState;
    if (!st) return;
    this.screens.shop.querySelector(".garage-cash").innerHTML =
      `<b>${num(st.cash)}</b> <span>${this.t("garage_cash")}</span>`;
    if (this.shopTab === "bikes") {
      this.shopList.innerHTML = st.bikes.map((b, i) => `
        <div class="row ${b.equipped ? "equipped" : ""} ${b.locked ? "locked" : ""}">
          <span class="swatch" style="background:${b.color};box-shadow:inset 0 0 0 3px ${b.accent}"></span>
          <div class="row-main">
            <div class="row-title">${b.name} ${b.equipped ? `<em>${this.t("garage_equipped")}</em>` : ""}</div>
            <div class="row-desc">${b.desc}</div>
            <div class="row-bars">
              ${[["garage_stat_top", b.topSpeed / 420], ["garage_stat_accel", b.accel / 1.5], ["garage_stat_handling", b.steer / 1.25], ["garage_stat_durability", b.durability], ["garage_stat_nitro", b.nitroMul / 1.35]]
                .map(([k, v]) => `<div class="bar"><span>${this.t(k)}</span><i style="width:${Math.round(Math.min(1, v) * 100)}%"></i></div>`).join("")}
            </div>
          </div>
          <div class="row-side">
            ${b.locked
              ? `<div class="row-lock">${this.t("garage_locked_route", { n: b.unlockLevel })}</div>`
              : b.owned
                ? (b.equipped ? `<div class="owned">${this.t("garage_owned")}</div>`
                  : `<button class="btn" data-equip="${b.id}">${this.t("garage_equipped")}</button>`)
                : `<button class="btn primary" data-buy-bike="${b.id}" ${st.cash < b.cost ? "disabled" : ""}>${this.t("garage_buy")} · ${num(b.cost)}</button>`}
          </div>
        </div>`).join("");
    } else {
      this.shopList.innerHTML = st.upgrades.map((u) => `
        <div class="row ${u.maxed ? "maxed" : ""}">
          <div class="row-main">
            <div class="row-title">${u.name} <em>${this.t("garage_level_n", { n: u.level })} / ${u.max}</em></div>
            <div class="row-desc">${u.desc}</div>
            <div class="pip-row">${Array.from({ length: u.max }, (_, i) => `<i class="${i < u.level ? "on" : ""}"></i>`).join("")}</div>
          </div>
          <div class="row-side">
            ${u.maxed
              ? `<div class="owned">${this.t("garage_max")}</div>`
              : `<button class="btn primary" data-buy-up="${u.key}" ${u.affordable ? "" : "disabled"}>${this.t("garage_upgrade")} · ${num(u.cost)}</button>`}
          </div>
        </div>`).join("");
    }
    this.shopList.querySelectorAll("[data-buy-bike]").forEach((b) =>
      this.click(b, () => this.cb.buy_bike && this.cb.buy_bike(b.getAttribute("data-buy-bike"))));
    this.shopList.querySelectorAll("[data-equip]").forEach((b) =>
      this.click(b, () => this.cb.equip_bike && this.cb.equip_bike(b.getAttribute("data-equip"))));
    this.shopList.querySelectorAll("[data-buy-up]").forEach((b) =>
      this.click(b, () => this.cb.buy_upgrade && this.cb.buy_upgrade(b.getAttribute("data-buy-up"))));
  }

  /* ---------------- 分享（裂变） ---------------- */
  _buildShare() {
    const s = this._screen("share");
    s.innerHTML = `
      <div class="panel">
        <header class="panel-head">
          <h2 data-i18n="share_title"></h2>
          <button class="icobtn" data-act="share_close">✕</button>
        </header>
        <div class="name-row">
          <input class="inp" type="text" maxlength="18" data-i18n-ph="share_name_ph" />
          <button class="btn" data-act="share_save"><span data-i18n="share_save"></span></button>
        </div>
        <p class="panel-sub" data-i18n="share_name_hint"></p>
        <div class="preview"></div>
        <div class="plat-grid"></div>
        <div class="copy-row">
          <button class="btn block" data-act="share_copy"><span data-i18n="share_copy"></span></button>
          <button class="btn ghost" data-act="share_more"><span data-i18n="share_more"></span></button>
        </div>
      </div>`;
    this.shareInput = s.querySelector(".inp");
    this.sharePreview = s.querySelector(".preview");
    this.sharePlats = s.querySelector(".plat-grid");
    this._bindActions(s);
  }

  /** data: { name, distance, speed, combo, levelId, boss, overtakes, mode } */
  showShare(data) {
    const d = data || this._lastShare || {};
    this.shareData = d;
    this._lastShare = d;
    if (!this.screens.share.classList.contains("active")) this._prevScreen = this.current;
    this._activate("share", true);
    this.shareInput.value = d.name || (this.save && this.save.state.name) || "";

    const name = (this.shareInput.value || "").trim();
    const anon = this.t("share_rival_default");
    let text;
    const subject = d.boss || d.route || "";
    if (d.boss && d.cleared) {
      text = this.t("share_tpl_boss", { boss: d.boss, overtakes: d.overtakes || 0, speed: num(d.speed), rival: name || anon });
    } else if (d.mode === "quick") {
      text = this.t("share_tpl_endless", { name: name || anon, distance: num(d.distance), speed: num(d.speed) });
    } else if (subject && d.cleared) {
      text = this.t("share_tpl_route", { route: subject, speed: num(d.speed), combo: d.combo || 1, name: name || anon });
    } else if (subject) {
      text = this.t("share_tpl_run", { route: subject, distance: num(d.distance), speed: num(d.speed), name: name || anon });
    } else {
      text = this.t("share_tpl_generic");
    }
    this.shareText = text;

    const score = d.distance
      ? this.t("share_your_score", { distance: num(d.distance), speed: num(d.speed), combo: d.combo || 1 })
      : this.t("share_no_score");
    this.sharePreview.innerHTML = `<div class="pv-txt">${text}</div><div class="pv-score">${score}</div>`;

    const url = this.shareUrl(name, d);
    this.sharePlats.innerHTML = PLATFORMS.map((p) =>
      `<button class="plat" data-plat="${p.id}">${this.t(p.key)}</button>`).join("");
    this.sharePlats.querySelectorAll("[data-plat]").forEach((b) => {
      this.click(b, () => {
        const p = PLATFORMS.find((x) => x.id === b.getAttribute("data-plat"));
        if (this.cb.share_platform) this.cb.share_platform(p.id, this.shareText, url);
        else window.open(p.url(this.shareText, url), "_blank", "noopener,width=640,height=560");
      });
    });
    this.shareUrlValue = url;
    if (this.cb.share_open) this.cb.share_open(url);
  }

  shareUrl(name, d) {
    const base = SHARE_BASE_URL;
    const q = new URLSearchParams();
    q.set("ref", "share");
    if (name) q.set("from", name);
    if (d && d.levelId) q.set("lv", String(d.levelId));
    if (d && d.mode === "quick") q.set("mode", "quick");
    if (this.i18n && this.i18n.lang !== "en") q.set("lang", this.i18n.lang);
    return base + "?" + q.toString();
  }

  hideShare() {
    this.screens.share.classList.remove("active");
    if (this._prevScreen && this.screens[this._prevScreen]) {
      this.screens[this._prevScreen].classList.add("active");
      this.current = this._prevScreen;
    }
  }

  /* ---------------- HUD ---------------- */
  _buildHud() {
    const s = this._screen("hud", "hud");
    s.innerHTML = `
      <div class="hud-top">
        <div class="hud-left">
          <div class="lbl" data-i18n="hud_distance"></div>
          <div class="val dist"><b>0</b><span class="tgt">/ 0 m</span></div>
          <div class="prog"><i></i></div>
        </div>
        <div class="hud-mid">
          <div class="lbl" data-i18n="hud_time"></div>
          <div class="time"><b>0:00</b></div>
          <div class="pos"></div>
        </div>
        <div class="hud-right">
          <div class="cash"><span data-i18n="hud_cash"></span><b class="cashv">0</b></div>
          <div class="combo"><span data-i18n="hud_combo"></span>x<b>1</b></div>
        </div>
      </div>

      <div class="boss-bar hidden">
        <div class="boss-name"></div>
        <div class="armour"><i></i></div>
        <div class="boss-pass"></div>
      </div>

      <div class="hud-bottom">
        <div class="hud-health">
          <div class="lbl" data-i18n="hud_health"></div>
          <div class="hp"><i></i></div>
          <div class="lives" data-i18n-title="hud_lives"></div>
        </div>
        <div class="hud-speedo">
          <div class="spd"><b>0</b><span data-i18n="hud_speed"></span></div>
          <div class="gear"><span data-i18n="hud_gear"></span><b>1</b></div>
          <div class="nitro-wrap">
            <div class="lbl" data-i18n="hud_nitro"></div>
            <div class="nitro"><i></i></div>
          </div>
        </div>
      </div>

      <div class="countdown"><b></b></div>
      <div class="goal-flash"></div>`;
    this.hud = {
      dist: s.querySelector(".dist b"),
      tgt: s.querySelector(".dist .tgt"),
      prog: s.querySelector(".prog i"),
      time: s.querySelector(".time b"),
      timeWrap: s.querySelector(".time"),
      pos: s.querySelector(".pos"),
      cash: s.querySelector(".cashv"),
      combo: s.querySelector(".combo"),
      comboVal: s.querySelector(".combo b"),
      boss: s.querySelector(".boss-bar"),
      bossName: s.querySelector(".boss-name"),
      armour: s.querySelector(".armour i"),
      bossPass: s.querySelector(".boss-pass"),
      hp: s.querySelector(".hp i"),
      lives: s.querySelector(".lives"),
      spd: s.querySelector(".spd b"),
      gear: s.querySelector(".gear b"),
      nitro: s.querySelector(".nitro i"),
      countdown: s.querySelector(".countdown"),
      countdownVal: s.querySelector(".countdown b"),
      flash: s.querySelector(".goal-flash")
    };
  }

  showHUD() {
    this.screens.hud.classList.add("active");
    // HUD 不走 _activate，标签得单独灌译文
    if (this.i18n) this.i18n.apply(this.screens.hud);
  }

  hideHUD() {
    this.screens.hud.classList.remove("active");
  }

  updateHUD(sn) {
    if (!sn || !this.hud) return;
    const h = this.hud;
    h.dist.textContent = num(sn.distance);
    h.tgt.textContent = sn.targetDistance ? "/ " + num(sn.targetDistance) + " m" : "";
    h.prog.style.width = Math.round(sn.progress01 * 100) + "%";
    h.spd.textContent = num(sn.speedKmh);
    h.gear.textContent = sn.gear;
    h.cash.textContent = num(sn.cash);
    h.hp.style.width = Math.round(sn.health01 * 100) + "%";
    h.hp.classList.toggle("low", sn.health01 < 0.34);
    h.nitro.style.width = Math.round(sn.nitro01 * 100) + "%";
    h.nitro.classList.toggle("hot", sn.boosting);

    if (sn.timeLimit > 0) {
      h.timeWrap.classList.remove("hidden");
      h.time.textContent = mmss(sn.timeLeft);
      h.timeWrap.classList.toggle("warn", sn.timeLeft < CFG.modes.timeWarn);
    } else {
      h.timeWrap.classList.add("hidden");
    }

    if (sn.goal === "position" && sn.rivalCount > 0) {
      h.pos.textContent = `${this.t("hud_position")} ${sn.position}/${sn.rivalCount + 1}` +
        (sn.topN ? ` · TOP ${sn.topN}` : "");
      h.pos.classList.remove("hidden");
    } else if (sn.goal === "boss" && sn.stage === "boss") {
      h.pos.textContent = this.t("hud_boss_overtake", { a: sn.bossOvertakes, b: sn.bossOvertakeGoal });
      h.pos.classList.remove("hidden");
    } else {
      h.pos.classList.add("hidden");
    }

    // 摔倒次数用「几台车」表达，更像真人 UI
    h.lives.innerHTML = Array.from({ length: Math.max(0, sn.lives) }, () => `<i class="pip"></i>`).join("");

    if (sn.combo > 1) {
      h.combo.classList.add("on");
      h.comboVal.textContent = sn.combo;
    } else {
      h.combo.classList.remove("on");
    }

    if (sn.bossActive) {
      h.boss.classList.remove("hidden");
      if (!h.boss.dataset.name) {
        h.boss.dataset.name = "1";
        h.bossName.textContent = this.t("boss_" + ((sn.bossIndex || 0) + 1));
      }
      h.armour.style.width = Math.round(sn.bossHp01 * 100) + "%";
      h.bossPass.textContent = this.t("hud_boss_overtake", { a: sn.bossOvertakes, b: sn.bossOvertakeGoal });
    } else if (!h.boss.classList.contains("hidden")) {
      h.boss.classList.add("hidden");
      h.boss.dataset.name = "";
    }

    if (sn.countdown > 0) {
      h.countdown.classList.add("on");
      h.countdownVal.textContent = Math.ceil(sn.countdown);
    } else {
      h.countdown.classList.remove("on");
    }
  }

  goalFlash(key) {
    const f = this.hud && this.hud.flash;
    if (!f) return;
    f.textContent = this.t(key);
    f.classList.add("on");
    setTimeout(() => f.classList.remove("on"), 900);
  }

  /* ---------------- 提示条 ---------------- */
  _buildToastHost() {
    this.toastHost = el("div", "toast-host");
    this.root.appendChild(this.toastHost);
  }

  toast(key, vars) {
    if (!this.toastHost) return;
    const txt = typeof key === "string" ? this.t(key, vars) : key;
    const n = el("div", "toast", txt);
    this.toastHost.appendChild(n);
    this.toasts.push(n);
    while (this.toasts.length > 4) this.toasts.shift().remove();
    setTimeout(() => {
      n.classList.add("out");
      setTimeout(() => n.remove(), 380);
      const i = this.toasts.indexOf(n);
      if (i >= 0) this.toasts.splice(i, 1);
    }, 1500);
    return n;
  }

  /* ---------------- 广告遮罩 ---------------- */
  _buildAdOverlay() {
    const o = el("div", "ad-overlay hidden");
    o.innerHTML = `<div class="ad-box"><div class="ad-spin"></div><div class="ad-txt"></div></div>`;
    this.root.appendChild(o);
    this.adOverlay = o;
  }

  showAdOverlay(text) {
    this.adOverlay.classList.remove("hidden");
    this.adOverlay.querySelector(".ad-txt").textContent = text || this.t("ad_playing");
  }

  hideAdOverlay() {
    this.adOverlay.classList.add("hidden");
  }

  /* ---------------- 域名锁 ---------------- */
  _buildLock() {
    const l = el("div", "lock hidden");
    l.innerHTML = `
      <div class="lock-box">
        <h3 data-i18n="lock_title"></h3>
        <p data-i18n="lock_desc"></p>
        <div class="lock-host"></div>
        <div class="lock-count"><b>3</b></div>
        <button class="btn primary" data-go>Go</button>
      </div>`;
    this.root.appendChild(l);
    this.lockEl = l;
  }

  showLock(info) {
    const i = info || {};
    const host = i.host || location.hostname || "this site";
    this.lockEl.classList.remove("hidden");
    if (this.i18n) this.i18n.apply(this.lockEl);
    this.lockEl.querySelector(".lock-host").innerHTML =
      this.t("lock_host", { h: host }) + (i.url ? `<br><code>${i.url}</code>` : "");
    const go = this.lockEl.querySelector("[data-go]");
    go.textContent = this.t("lock_go");
    go.onclick = () => { if (i.url) location.replace(i.url); };
    this.updateLock(Math.ceil((i.delayMs || 3000) / 1000));
  }

  updateLock(sec) {
    const b = this.lockEl.querySelector(".lock-count b");
    if (b) b.textContent = this.t("lock_countdown", { s: Math.max(0, Math.ceil(sec)) });
  }

  hideLock() {
    this.lockEl.classList.add("hidden");
  }

  /* ---------------- 致命错误 ---------------- */
  _buildFatal() {
    this.fatalEl = document.getElementById("fatal");
    this.fatalMsg = document.getElementById("fatal-msg");
  }

  showFatal(err) {
    if (this.fatalMsg) this.fatalMsg.textContent = (err && err.message) || String(err || "");
    if (this.fatalEl) this.fatalEl.classList.remove("hidden");
  }

  /* ---------------- 通用 ---------------- */
  _activate(id, keepOthers) {
    if (!keepOthers) {
      Object.keys(this.screens).forEach((k) => {
        if (k !== "hud") this.screens[k].classList.remove("active");
      });
    }
    this.screens[id].classList.add("active");
    this.current = id;
    if (this.i18n) this.i18n.apply(this.screens[id]);
  }

  /** 关掉所有面板 + HUD（暂停面板例外：它自己不会调 hideAll，需要 HUD 留在身后） */
  hideAll() {
    Object.keys(this.screens).forEach((k) => {
      this.screens[k].classList.remove("active");
    });
    this.current = null;
  }

  /** 触屏层：ui 只负责把按键状态写回 game.touch */
  bindTouch(target) {
    const layer = document.getElementById("touch");
    if (!layer) return;
    const isTouch = ("ontouchstart" in window) || navigator.maxTouchPoints > 0;
    if (!isTouch) return;
    layer.classList.remove("hidden");
    const set = (act, on) => {
      target.touch = target.touch || {};
      if (act === "left") target.touch.left = on;
      else if (act === "right") target.touch.right = on;
      else target.touch[act] = on;
    };
    layer.querySelectorAll("[data-act]").forEach((b) => {
      const act = b.getAttribute("data-act");
      const on = (e) => { e.preventDefault(); b.classList.add("down"); set(act, true); };
      const off = (e) => { e.preventDefault(); b.classList.remove("down"); set(act, false); };
      b.addEventListener("touchstart", on, { passive: false });
      b.addEventListener("touchend", off);
      b.addEventListener("touchcancel", off);
      b.addEventListener("pointerdown", on);
      b.addEventListener("pointerup", off);
      b.addEventListener("pointerleave", off);
    });
    this.touchLayer = layer;
  }

  applyI18n() {
    Object.keys(this.screens).forEach((k) => this.i18n.apply(this.screens[k]));
  }
}

export default UI;
