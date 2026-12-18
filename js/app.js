/* 围棋陪练 M1：对弈 / 本地 AI / 记录复盘 / AI 教练 / 设置 */
(function () {
  'use strict';

  var BLACK = 1, WHITE = 2;
  var LETTERS = 'ABCDEFGHJKLMNOPQRST';
  var STARS = { 9: [2, 4, 6], 13: [3, 6, 9], 19: [3, 9, 15] };
  var FONT = '-apple-system, "PingFang SC", "Microsoft YaHei", "HarmonyOS Sans SC", sans-serif';
  var SPEED_MS = { fast: 320, normal: 600, slow: 1100 };
  var EVAL_MS = { fast: 150, normal: 250, slow: 420 };
  var HINT_MS = { fast: 280, normal: 450, slow: 700 };
  var AI_VISITS = { fast: 180, normal: 420, slow: 900 };   // 19 路 KataGo 每手思考量
  var ANALYZE_VISITS = { fast: 240, normal: 480, slow: 800 };
  var RANKS = ['rank_25k', 'rank_20k', 'rank_15k', 'rank_12k', 'rank_9k', 'rank_6k', 'rank_3k', 'rank_1k', 'rank_1d', 'rank_3d'];
  var RANK_LABELS = { rank_25k: '25 级', rank_20k: '20 级', rank_15k: '15 级', rank_12k: '12 级', rank_9k: '9 级', rank_6k: '6 级', rank_3k: '3 级', rank_1k: '1 级', rank_1d: '1 段', rank_3d: '3 段' };
  function rankLabel(rank) { return RANK_LABELS[rank] || '20 级'; }
  // 本地 9 / 13 路难度：入门 / 简单 / 标准（下标 0 最弱）
  var LOCAL_LEVELS = [
    { v: 'rookie', b: '入门', s: '很菜也能赢' },
    { v: 'easy', b: '简单', s: '会随手' },
    { v: 'normal', b: '标准', s: '约 15~20 级' }
  ];
  var LEVEL_LABELS = { rookie: '入门', easy: '简单', normal: '标准' };
  function levelLabel(level) { return LEVEL_LABELS[level] || '标准'; }
  var CHAT_KEY = 'weiqi.chat.v1';
  var SOUND_KEY = 'weiqi.sound.v1';
  function isApk() { return !!window.__WEIQI_APK__; }

  /* ---------------- 小工具 ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtWhen(ts) {
    var d = new Date(ts || Date.now());
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function uid() { return 'g' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36); }
  function randStr() { return Math.floor(Math.random() * 1e6).toString(36); }
  function sizeFactor(size) { return size > 9 ? 1.35 : 1; }
  // 本地 AI 难度：入门会更快、更常在候选里挑次选；标准 = 原样
  var LEVEL_FACTOR = { rookie: 0.45, easy: 0.7, normal: 1 };
  function levelOf(g) {
    if (!g || g.size === 19) return 'normal';
    var lv = g.level || (state.settings && state.settings.localLevel) || 'normal';
    return LEVEL_LABELS[lv] ? lv : 'normal';
  }
  // 从本地 MCTS 候选里按难度挑一手（move 是棋盘下标）
  function pickLocalMove(res, level) {
    if (!res || res.move == null || res.move < 0) return -1;
    if (level === 'normal') return res.move;
    var cands = (res.candidates || []).filter(function (c) { return c && c.move != null && c.move >= 0; });
    if (cands.length < 2) return res.move;
    var pick;
    if (level === 'rookie') pick = Math.random() < 0.3 ? 0 : (Math.random() < 0.55 ? 1 : 2);
    else pick = Math.random() < 0.5 ? 0 : (Math.random() < 0.62 ? 1 : 2);
    pick = Math.min(pick, cands.length - 1);
    return cands[pick].move;
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }

  function download(name, text) {
    try {
      // 安卓 APK：WebView 不支持 <a download>，交给原生保存到「下载/Weiqi」
      if (window.WeiqiNative && typeof window.WeiqiNative.saveFile === 'function') {
        var saved = window.WeiqiNative.saveFile(String(name || 'weiqi.sgf'), String(text || ''));
        if (saved) return true;
      }
      var blob = new Blob([text], { type: 'application/x-go-sgf;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 600);
      return true;
    } catch (e) { return false; }
  }

  /* ---------------- 落子声 ---------------- */
  var audioCtx = null;
  function playClick() {
    if (!state.settings || !state.settings.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      var t = audioCtx.currentTime;
      var o = audioCtx.createOscillator();
      var g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(330, t);
      o.frequency.exponentialRampToValueAtTime(120, t + 0.07);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t); o.stop(t + 0.13);
    } catch (e) { /* 静音失败无所谓 */ }
  }

  /* ---------------- 本地引擎（Worker，失败回退主线程） ---------------- */
  var Engine = (function () {
    var worker = null, seq = 0, pending = {};
    function ensure() {
      if (worker || typeof Worker === 'undefined') return worker;
      try {
        worker = new Worker('./js/mcts-worker.js');
        worker.onmessage = function (e) {
          var d = e.data || {};
          var cb = pending[d.id];
          if (cb) { delete pending[d.id]; cb(d.res || null); }
        };
        worker.onerror = function () {
          worker = null;
          Object.keys(pending).forEach(function (k) { var cb = pending[k]; delete pending[k]; cb(null); });
        };
      } catch (e) { worker = null; }
      return worker;
    }
    function search(size, grid, color, opts) {
      opts = opts || {};
      var timeMs = opts.timeMs || 600;
      return new Promise(function (resolve) {
        var done = false, timer = null;
        function runMain() {
          if (done) return; done = true;
          if (timer) clearTimeout(timer);
          setTimeout(function () {
            try {
              var fb = new GoMcts.FastBoard(size);
              fb.g.set(grid);
              resolve(GoMcts.search(fb, color, { timeMs: timeMs, komi: opts.komi }));
            } catch (e) { resolve(null); }
          }, 0);
        }
        var w = ensure();
        if (!w) { runMain(); return; }
        var id = ++seq;
        timer = setTimeout(function () {
          if (pending[id]) { delete pending[id]; runMain(); }
        }, timeMs + 3500);
        pending[id] = function (res) {
          if (done) return; done = true;
          if (timer) clearTimeout(timer);
          if (res) resolve(res); else runMain();
        };
        try {
          w.postMessage({ id: id, size: size, grid: Array.prototype.slice.call(grid), color: color, timeMs: timeMs, komi: opts.komi });
        } catch (e) { delete pending[id]; runMain(); }
      });
    }
    return { search: search, init: ensure };
  })();

  /* ---------------- 电脑引擎桥（KataGo / 19 路） ---------------- */
  var Bridge = (function () {
    var status = { host: false, ready: false, human: false, error: '', version: '', url: '', lan: '', authError: false };
    var listeners = [];
    var pollTimer = null;
    var watchTimer = null;
    var lastSnap = '';
    function onChange(fn) { listeners.push(fn); }
    function emit() { listeners.forEach(function (fn) { try { fn(status); } catch (e) {} }); }
    function snapshot() { return [status.host, status.ready, status.human, status.error, status.version, status.url, status.lan, status.authError].join('|'); }
    function token() { return (state.settings && state.settings.bridge && state.settings.bridge.token) || ''; }
    // 电脑引擎地址：电脑桥托管页面用同源；APK / 在线版用「我的 → 电脑 KataGo」里填的地址；没填就不探测
    function baseUrl() {
      if (window.__WEIQI_BRIDGE__) return '';
      var u = state.settings && state.settings.bridge && state.settings.bridge.url;
      return u ? String(u).replace(/\/+$/, '') : '';
    }
    function watchable() { return !!window.__WEIQI_BRIDGE__ || !!baseUrl(); }
    function headers() {
      var h = { 'Content-Type': 'application/json' };
      var tk = token();
      if (tk) h['X-Bridge-Token'] = tk;
      return h;
    }
    function request(path, body, timeoutMs) {
      var ctrl = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 20000);
      var opts = body
        ? { method: 'POST', headers: headers(), body: JSON.stringify(body), signal: ctrl.signal }
        : { headers: headers(), signal: ctrl.signal };
      return fetch(baseUrl() + path, opts).then(function (res) {
        clearTimeout(timer);
        return res.text().then(function (txt) {
          var j = null;
          try { j = JSON.parse(txt); } catch (e) {}
          if (!res.ok || !j || !j.ok) {
            var err = new Error((j && j.error) || ('请求失败（HTTP ' + res.status + '）'));
            err.status = res.status;
            throw err;
          }
          return j;
        });
      }).catch(function (err) {
        clearTimeout(timer);
        if (err && err.name === 'AbortError') { var e2 = new Error('电脑引擎响应超时'); e2.status = 0; throw e2; }
        throw err;
      });
    }
    function ping() {
      var base = baseUrl();
      if (!base && !window.__WEIQI_BRIDGE__) {
        if (status.host || status.ready || status.human || status.authError || status.error) {
          status.host = false; status.ready = false; status.human = false; status.error = ''; status.authError = false;
          var snap0 = snapshot();
          if (snap0 !== lastSnap) { lastSnap = snap0; emit(); }
        }
        return Promise.resolve(status);
      }
      var h = {};
      var tk = token();
      if (tk) h['X-Bridge-Token'] = tk;
      return fetch(base + '/api/ping', { cache: 'no-store', headers: h }).then(function (r) {
        if (r.status === 401) return { __auth: true };
        return r.ok ? r.json() : null;
      }).catch(function () { return null; })
        .then(function (j) {
          status.authError = !!(j && j.__auth);
          if (j && j.ok) {
            status.host = true;
            status.version = j.version || '';
            status.url = base || j.url || '';
            status.lan = j.lan || '';
            status.error = (j.engine && j.engine.error) || '';
            status.ready = !!(j.engine && j.engine.ready);
            status.human = !!(j.engine && j.engine.humanModel);
          } else {
            status.host = false; status.ready = false; status.human = false;
            status.error = status.authError ? '令牌不对：重新复制配对页上带 ?t= 的完整地址' : '';
          }
          var snap = snapshot();
          if (snap !== lastSnap) { lastSnap = snap; emit(); }
          if (status.host && !status.ready && !status.error) {
            if (!pollTimer) pollTimer = setTimeout(function () { pollTimer = null; ping(); }, 1500);
          }
          return status;
        });
    }
    // 常驻巡检：电脑桥断开 / 恢复时界面能自动跟上（每 6 秒一次；页面在后台不打扰）
    function startWatch() {
      if (watchTimer) return;
      if (!watchable()) return;
      watchTimer = setInterval(function () { if (!document.hidden && watchable()) ping(); }, 6000);
      window.addEventListener('online', function () { if (watchable()) ping(); });
      document.addEventListener('visibilitychange', function () { if (!document.hidden && watchable()) ping(); });
    }
    function init() {
      // 电脑桥托管的页面会注入 __WEIQI_BRIDGE__；APK 用填写的地址；在线 PWA / 离线不探测，避免 404
      if (window.__WEIQI_BRIDGE__) { startWatch(); return ping(); }
      if (baseUrl()) { startWatch(); return ping(); }
      status.host = false; status.ready = false; status.human = false; status.error = ''; status.authError = false;
      var s0 = snapshot();
      if (s0 !== lastSnap) { lastSnap = s0; emit(); }
      return Promise.resolve(status);
    }
    // 设置里改了地址/令牌后重新探测（先清状态再 ping）
    function reconfigure() {
      status.host = false; status.ready = false; status.human = false; status.error = ''; status.authError = false;
      lastSnap = snapshot();
      emit();
      if (!watchable()) return Promise.resolve(status);
      startWatch();
      return ping();
    }
    // 测试一组地址/令牌（不写入设置）
    function probe(url, tk) {
      var base = String(url || '').replace(/\/+$/, '');
      if (!base) return Promise.resolve({ ok: false, error: '请先填电脑地址', authError: false, ready: false, human: false });
      var h = {};
      if (tk) h['X-Bridge-Token'] = tk;
      return fetch(base + '/api/ping', { cache: 'no-store', headers: h }).then(function (r) {
        if (r.status === 401) return { ok: false, error: '令牌不对：把配对页上带 ?t= 的整条地址粘进来，或重新复制令牌', authError: true };
        return r.json().catch(function () { return null; }).then(function (j) {
          if (!r.ok || !j || !j.ok) return { ok: false, error: '对方不是「围棋陪练」电脑桥（HTTP ' + r.status + '）', authError: false };
          return { ok: true, ready: !!(j.engine && j.engine.ready), human: !!(j.engine && j.engine.humanModel), error: (j.engine && j.engine.error) || '', version: j.version || '', lan: j.lan || '' };
        });
      }).catch(function () {
    return { ok: false, error: '连不上：确认手机和电脑连同一个 Wi-Fi、电脑上的黑窗口还开着、地址里的端口（默认 8787）没写错；手机开着 VPN / 代理时局域网可能被拦，先关掉再试', authError: false };
      });
    }
    function isHost() { return status.host; }
    function isReady() { return status.host && status.ready; }
    function analyze(size, komi, moves, maxVisits) {
      return request('/api/analyze', { size: size, komi: komi, moves: moves, maxVisits: maxVisits || 480 }, 120000);
    }
    function move(size, komi, moves, rank, maxVisits) {
      return request('/api/move', { size: size, komi: komi, moves: moves, rank: rank, maxVisits: maxVisits || 420 }, 120000);
    }
    function review(size, komi, moves, opts) {
      opts = opts || {};
      return request('/api/review', { size: size, komi: komi, moves: moves, visits: opts.visits || 60, maxPoints: opts.maxPoints || 110 }, 300000);
    }
    function toAnalysis(res) {
      return {
        source: 'katago',
        color: res.color,
        rootWinrate: res.rootWinrate,
        scoreLead: res.scoreLead,
        rootVisits: res.rootVisits,
        moveNumber: res.moveNumber,
        candidates: (res.candidates || []).map(function (c) {
          return { move: c.move, visits: c.visits, winrate: c.winrate, scoreLead: c.scoreLead, pv: c.pv || [] };
        })
      };
    }
    return { status: status, init: init, ping: ping, onChange: onChange, isHost: isHost, isReady: isReady, analyze: analyze, move: move, review: review, toAnalysis: toAnalysis, reconfigure: reconfigure, probe: probe };
  })();

  /* ---------------- 棋盘绘制 ---------------- */
  function BoardView(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.size = 9;
    this.board = null;
    this.marks = [];
    this.lastMove = null;
    this.ghost = null;
    this.showCoords = true;
    this.onPoint = null;
    this.cssW = 0; this.cssH = 0; this.cell = 0; this.margin = 0; this.dpr = 1;
    var self = this;
    window.addEventListener('resize', function () { self.resize(); });
    canvas.addEventListener('click', function (ev) {
      if (!self.onPoint) return;
      var p = self.pointAt(ev.clientX, ev.clientY);
      if (p) self.onPoint(p.x, p.y);
    });
  }

  BoardView.prototype.resize = function () {
    var w = Math.round(this.canvas.getBoundingClientRect().width);
    if (!w) { this.resizePending = true; return; }
    this.resizePending = false;
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.dpr = dpr;
    this.cssW = w; this.cssH = w;
    var px = Math.round(w * dpr);
    if (this.canvas.width !== px || this.canvas.height !== px) {
      this.canvas.width = px; this.canvas.height = px;
    }
    this.canvas.style.height = w + 'px';
    this.draw();
  };

  BoardView.prototype.pointAt = function (clientX, clientY) {
    var rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !this.cell) return null;
    var px = (clientX - rect.left) * (this.cssW / rect.width);
    var py = (clientY - rect.top) * (this.cssH / rect.height);
    var x = Math.round((px - this.margin) / this.cell);
    var y = Math.round((py - this.margin) / this.cell);
    if (x < 0 || y < 0 || x >= this.size || y >= this.size) return null;
    var dx = px - (this.margin + x * this.cell);
    var dy = py - (this.margin + y * this.cell);
    if (Math.sqrt(dx * dx + dy * dy) > this.cell * 0.62) return null;
    return { x: x, y: y };
  };

  function drawStone(ctx, cx, cy, r, color) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx + r * 0.04, cy + r * 0.16, r * 0.98, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(18,10,2,.34)';
    ctx.shadowColor = 'rgba(0,0,0,.5)';
    ctx.shadowBlur = r * 0.55;
    ctx.shadowOffsetY = r * 0.26;
    ctx.fill();
    ctx.restore();

    var g = ctx.createRadialGradient(cx - r * 0.34, cy - r * 0.38, r * 0.1, cx, cy, r * 1.05);
    if (color === BLACK) {
      g.addColorStop(0, '#77776f');
      g.addColorStop(0.38, '#33332f');
      g.addColorStop(1, '#090909');
    } else {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.52, '#f4f1ea');
      g.addColorStop(1, '#c6c0b2');
    }
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = Math.max(0.6, r * 0.06);
    ctx.strokeStyle = color === BLACK ? 'rgba(0,0,0,.65)' : 'rgba(120,105,80,.38)';
    ctx.stroke();
  }

  BoardView.prototype.draw = function () {
    var ctx = this.ctx, W = this.cssW;
    if (!ctx || !W || !this.board) return;
    var H = this.cssH, dpr = this.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // 木盘
    var wood = ctx.createLinearGradient(0, 0, W * 0.9, H);
    wood.addColorStop(0, '#ecd093');
    wood.addColorStop(0.42, '#e0b97c');
    wood.addColorStop(1, '#c9964f');
    ctx.fillStyle = wood;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.strokeStyle = 'rgba(120,80,30,.07)';
    ctx.lineWidth = 1.2;
    for (var k = 0; k < 8; k++) {
      var gy = H * (0.07 + k * 0.125);
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(W * 0.3, gy + 6 * ((k % 3) - 1), W * 0.7, gy - 5 * (k % 2), W, gy + 2);
      ctx.stroke();
    }
    ctx.restore();

    var n = this.size;
    var cell = W / (n + 1.9);
    var margin = (W - (n - 1) * cell) / 2;
    this.cell = cell;
    this.margin = margin;

    // 网格
    ctx.strokeStyle = 'rgba(72,46,16,.56)';
    ctx.lineWidth = Math.max(0.8, Math.min(1.15, cell * 0.06));
    ctx.lineCap = 'round';
    for (var i = 0; i < n; i++) {
      var pos = margin + i * cell;
      var end = margin + (n - 1) * cell;
      ctx.beginPath(); ctx.moveTo(margin, pos); ctx.lineTo(end, pos); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pos, margin); ctx.lineTo(pos, end); ctx.stroke();
    }

    // 星位
    var stars = STARS[n] || STARS[19];
    ctx.fillStyle = 'rgba(62,38,10,.82)';
    for (var sx = 0; sx < stars.length; sx++) {
      for (var sy = 0; sy < stars.length; sy++) {
        ctx.beginPath();
        ctx.arc(margin + stars[sx] * cell, margin + stars[sy] * cell, Math.max(1.7, cell * 0.085), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 坐标
    if (this.showCoords) {
      ctx.fillStyle = 'rgba(74,48,16,.6)';
      ctx.font = '500 ' + Math.max(8, Math.min(12, cell * 0.42)) + 'px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (var c = 0; c < n; c++) {
        ctx.fillText(LETTERS[c], margin + c * cell, margin * 0.46);
        ctx.fillText(String(n - c), margin * 0.46, margin + c * cell);
      }
    }

    // 棋子
    var r = cell * 0.47;
    var b = this.board;
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        var v = b.get(x, y);
        if (v) drawStone(ctx, margin + x * cell, margin + y * cell, r, v);
      }
    }

    // 最后一手
    if (this.lastMove && !this.lastMove.pass && this.lastMove.x >= 0) {
      var lv = b.get(this.lastMove.x, this.lastMove.y);
      var lx = margin + this.lastMove.x * cell, ly = margin + this.lastMove.y * cell;
      if (lv) {
        ctx.beginPath();
        ctx.arc(lx, ly, Math.max(2, r * 0.24), 0, Math.PI * 2);
        ctx.fillStyle = lv === BLACK ? 'rgba(216,178,106,.95)' : 'rgba(86,58,12,.82)';
        ctx.fill();
      }
    }

    // 确认落子虚影
    if (this.ghost) {
      ctx.save();
      ctx.globalAlpha = 0.62;
      drawStone(ctx, margin + this.ghost.x * cell, margin + this.ghost.y * cell, r, this.ghost.color);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(margin + this.ghost.x * cell, margin + this.ghost.y * cell, r * 1.12, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(99,194,160,.95)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 候选点 / 目标标记
    for (var m = 0; m < this.marks.length; m++) {
      var mk = this.marks[m];
      if (!mk || mk.x < 0 || mk.y < 0) continue;
      var cx = margin + mk.x * cell, cy = margin + mk.y * cell;
      if (mk.type === 'cand') {
        ctx.save();
        ctx.shadowColor = 'rgba(40,22,2,.35)';
        ctx.shadowBlur = 6;
        ctx.shadowOffsetY = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
        ctx.fillStyle = mk.active ? 'rgba(255,246,224,.98)' : 'rgba(255,248,232,.86)';
        ctx.fill();
        ctx.restore();
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
        ctx.strokeStyle = mk.active ? 'rgba(150,96,20,.98)' : 'rgba(120,74,16,.7)';
        ctx.lineWidth = mk.active ? 2 : 1.3;
        if (mk.active) {
          ctx.beginPath();
          ctx.arc(cx, cy, r * 1.08, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(99,194,160,.9)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
        ctx.strokeStyle = mk.active ? 'rgba(150,96,20,.98)' : 'rgba(120,74,16,.7)';
        ctx.lineWidth = mk.active ? 2 : 1.3;
        ctx.stroke();
        ctx.font = '700 ' + Math.max(9, cell * 0.52) + 'px ' + FONT;
        ctx.fillStyle = mk.active ? '#5a3606' : 'rgba(74,47,8,.8)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(mk.label, cx, cy + 0.5);
      } else if (mk.type === 'hint') {
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.18, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(99,194,160,.95)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  };

  /* ---------------- 全局状态 ---------------- */
  var state = {
    tab: 'game',
    settings: null,
    game: null,
    board: null,
    gameToken: 0,
    thinking: false,
    evalBusy: false,
    wantHint: false,
    wantExplain: false,
    analysis: null,
    cands: [],
    hintShown: false,
    activeCand: 0,
    lastEval: 0.5,
    pending: null,
    review: null,
    coachCtx: null,
    chat: [],
    chatStreaming: false,
    chatAbort: null,
    explain: null,
    installPrompt: null,
    newOpts: { size: 9, color: 1, rank: 'rank_12k' },
    reviewAnalysis: null,
    dialogOk: null,
    reviewCurve: null,
    reviewCurveToken: 0,
    aiError: ''
  };

  var view = null;
  var reviewView = null;

  /* ---------------- 判定辅助 ---------------- */
  function turn() {
    if (!state.game) return BLACK;
    return state.game.moves.length % 2 === 0 ? BLACK : WHITE;
  }
  function lastMoveOfGame() {
    var g = state.game;
    if (!g || !g.moves.length) return null;
    return g.moves[g.moves.length - 1];
  }
  function humanHasMove() {
    return !!(state.game && state.game.moves.some(function (m) { return m.c === state.game.humanColor; }));
  }
  function llmConfigured() {
    var cfg = state.settings && state.settings.llm;
    if (!cfg || !cfg.base || !cfg.model) return false;
    if (cfg.key) return true;
    return cfg.preset === 'ollama' || cfg.preset === 'custom';
  }
  function llmLabel() {
    var cfg = state.settings.llm;
    var p = Coach.PRESETS[cfg.preset];
    return (p ? p.name : '自定义') + ' · ' + cfg.model;
  }
  function moveText(size, m) {
    if (!m) return '';
    return (m.c === 1 ? '黑' : '白') + ' ' + (m.pass || m.x < 0 ? '停一手' : Coach.coordLabel(size, m.x, m.y));
  }
  function resultBadge(g) {
    if (!g) return { cls: 'unfinished', text: '未完成' };
    if (g.result === 'win') return { cls: 'win', text: '胜' };
    if (g.result === 'lose' || g.result === 'resign') return { cls: 'lose', text: '负' };
    if (g.result === 'imported') return { cls: 'imported', text: '导入' };
    return { cls: 'unfinished', text: '未完成' };
  }
  function scoreOf(g) {
    if (!g) return '';
    if (g.scoreText) return g.scoreText;
    if (g.result === 'resign') return '认输';
    if (g.sgfResult) return g.sgfResult;
    if (g.result === 'unfinished') return '—';
    return '';
  }
  function replayBoard(game, step) {
    var b = new GoBoard(game.size);
    var n = Math.min(step == null ? game.moves.length : step, game.moves.length);
    for (var i = 0; i < n; i++) {
      var m = game.moves[i];
      if (m.pass || m.x < 0) b.pass(m.c || 1);
      else b.play(m.x, m.y, m.c || 1);
    }
    return b;
  }

  /* ---------------- 渲染：对弈页 ---------------- */
  function renderPlayers() {
    var g = state.game;
    if (!g) return;
    var humanDot = $('.players .player:first-child .stone-dot');
    var aiDot = $('#ai-dot');
    if (humanDot) humanDot.className = 'stone-dot ' + (g.humanColor === 1 ? 'black' : 'white');
    if (aiDot) aiDot.className = 'stone-dot ' + (g.aiColor === 1 ? 'black' : 'white');
    $('#player-info').textContent = '执' + (g.humanColor === 1 ? '黑' : '白') + ' · 贴 ' + g.komi + ' 目';
    if (g.size === 19) {
      $('#ai-name').textContent = 'KataGo';
      $('#ai-info').textContent = Bridge.isReady() ? '电脑引擎 · 约 ' + rankLabel(g.rank || state.settings.aiRank19 || 'rank_20k') : '电脑引擎 · 未连接';
    } else {
      $('#ai-name').textContent = '本地 AI';
      $('#ai-info').textContent = '离线 · ' + levelLabel(levelOf(g));
    }
    $('#top-chip').textContent = g.size + ' 路';
  }

  function renderTurn() {
    var g = state.game;
    var pill = $('#turn-pill');
    if (!g) return;
    pill.classList.remove('ai', 'over');
    if (g.result) {
      pill.textContent = '对局结束';
      pill.classList.add('over');
      return;
    }
    if (turn() !== g.humanColor) {
      pill.textContent = state.thinking ? 'AI 思考中' : 'AI 准备落子';
      pill.classList.add('ai');
    } else if (state.thinking) {
      pill.textContent = 'AI 思考中';
      pill.classList.add('ai');
    } else {
      pill.textContent = '轮到你 · 第 ' + (g.moves.length + 1) + ' 手';
    }
  }

  function renderEval() {
    var pct = Math.max(0, Math.min(100, (state.lastEval || 0.5) * 100));
    var fill = $('#eval-fill'), mark = $('#eval-mark');
    if (fill) fill.style.width = pct + '%';
    if (mark) mark.style.left = pct + '%';
    var el = $('#eval-pct'); if (el) el.textContent = pct.toFixed(1) + '%';
    var note = $('#eval-note');
    if (note) {
      if (state.evalBusy) note.textContent = '计算中…';
      else if (state.game && state.game.size === 19) {
        if (Bridge.isReady()) note.textContent = 'KataGo 估计';
        else if (Bridge.status.host) note.textContent = '电脑引擎启动中…';
        else note.textContent = '电脑引擎未连接';
      }
      else note.textContent = '本地 AI 估计';
    }
  }

  function renderCoach() {
    var g = state.game;
    var body = $('#coach-body');
    var tag = $('#coach-tag');
    var link = $('#btn-explain');
    if (!g) return;
    var llm = llmConfigured();
    if (g.size === 19) tag.textContent = Bridge.isReady() ? 'KataGo' : '电脑未连';
    else tag.textContent = llm ? '本地 + 大模型' : '本地';
    tag.classList.toggle('llm', llm);

    if (g.result) {
      body.innerHTML = '<p class="coach-text">' + (g.result === 'resign' ? '这盘你认输了。' : '这盘下完了。') +
        ' 复盘看看关键处，或者再来一局。</p>' +
        '<div class="coach-actions"><button class="pill-btn primary" data-act="result-review">复盘这盘</button>' +
        '<button class="pill-btn" data-act="new-game">新对局</button>' +
        (llm ? '<button class="pill-btn" data-act="ask-coach">问 AI 教练</button>' : '') + '</div>';
    } else if (state.aiError) {
      body.innerHTML = '<p class="coach-text danger">' + esc(state.aiError) + '</p>' +
        '<div class="coach-actions"><button class="pill-btn primary" data-act="ai-retry">重试这一手</button>' +
        '<button class="pill-btn" data-act="new-game">新对局</button></div>';
    } else if (state.thinking || turn() !== g.humanColor) {
      body.innerHTML = '<p class="coach-text dim"><span class="dots"><i></i><i></i><i></i></span> AI 正在想这一步…</p>';
    } else if (state.hintShown && state.cands.length) {
      var row = state.cands.slice(0, 3).map(function (c, i) {
        return '<button class="cand' + (i === state.activeCand ? ' active' : '') + '" data-act="pick-cand" data-i="' + i + '">' +
          '<span class="k">' + String.fromCharCode(65 + i) + '</span>' +
          '<span class="pt">' + esc(c.label) + '</span>' +
          '<span class="pc">' + (c.winrate * 100).toFixed(1) + '%</span></button>';
      }).join('');
      var cur = state.cands[state.activeCand] || state.cands[0];
      body.innerHTML = '<div class="cand-row">' + row + '</div>' +
        '<p class="coach-line"><b>' + esc(cur.label) + '</b> · ' + esc(cur.reason) + '</p>' +
        '<div class="coach-actions"><button class="pill-btn primary" data-act="explain">完整讲解</button>' +
        (llm ? '<button class="pill-btn" data-act="ask-coach">问 AI 教练</button>' : '') + '</div>';
    } else {
      body.innerHTML = '<p class="coach-text">轮到你。先自己看一眼全局，再决定要不要看提示。</p>' +
        '<div class="coach-actions"><button class="pill-btn primary" data-act="hint">看三个候选点</button>' +
        (llm ? '<button class="pill-btn" data-act="ask-coach">问 AI 教练</button>' : '') + '</div>';
    }
    if (link) {
      link.disabled = !!(g.result || state.thinking || turn() !== g.humanColor);
      link.style.visibility = (state.hintShown && state.cands.length) ? 'hidden' : '';
    }
  }

  function renderGame() {
    var g = state.game;
    if (!g) return;
    renderPlayers();
    renderTurn();
    renderEval();
    renderCoach();
    var thinkingEl = $('#thinking');
    if (thinkingEl) thinkingEl.classList.toggle('show', !!state.thinking);
    var over = !!g.result;
    var myTurn = !over && turn() === g.humanColor && !state.thinking;
    var hintBtn = $('#btn-hint');
    if (hintBtn) hintBtn.disabled = !myTurn;
    var undoBtn = $('#btn-undo');
    if (undoBtn) undoBtn.disabled = !!state.thinking || !humanHasMove();
    view.size = g.size;
    view.board = state.board;
    view.showCoords = !!state.settings.showCoords;
    view.lastMove = lastMoveOfGame();
    view.marks = state.hintShown ? state.cands.slice(0, 3).map(function (c, i) {
      return { x: c.x, y: c.y, type: 'cand', label: String.fromCharCode(65 + i), active: i === state.activeCand };
    }) : [];
    if (!state.pending) view.ghost = null;
    view.draw();
  }

  function applyMarks() {
    view.marks = state.hintShown ? state.cands.slice(0, 3).map(function (c, i) {
      return { x: c.x, y: c.y, type: 'cand', label: String.fromCharCode(65 + i), active: i === state.activeCand };
    }) : [];
    view.draw();
  }

  function revealHint(notify) {
    if (!state.cands.length) return;
    state.hintShown = true;
    state.activeCand = 0;
    applyMarks();
    renderCoach();
    if (notify) toast('三个候选点已标在棋盘上');
  }

  /* ---------------- 引擎请求 ---------------- */
  function evalMs() { return Math.round((EVAL_MS[state.settings.aiSpeed] || 250) * sizeFactor(state.game.size)); }
  function hintMs() { return Math.round((HINT_MS[state.settings.aiSpeed] || 450) * sizeFactor(state.game.size)); }
  function aiMs() {
    var f = sizeFactor(state.game.size);
    if (state.game.size < 19) f *= (LEVEL_FACTOR[levelOf(state.game)] || 1);
    return Math.round((SPEED_MS[state.settings.aiSpeed] || 600) * f);
  }

  function posEval(res) {
    if (res && res.candidates && res.candidates.length) return res.candidates[0].winrate;
    return res && typeof res.rootWinrate === 'number' ? res.rootWinrate : 0.5;
  }

  function applyAnalysis(res, color, purpose) {
    state.analysis = res;
    state.lastEval = posEval(res);
    state.cands = Coach.candidatesFromAnalysis(state.board, color, res, state.game.moves.length);
    renderEval();
    if (purpose === 'hint' || state.wantHint) {
      state.wantHint = false;
      revealHint(true);
    } else if (state.hintShown) {
      renderCoach();
      applyMarks();
    }
    if (state.wantExplain) {
      state.wantExplain = false;
      openExplainSheet();
    }
  }

  function runAnalysis(color, timeMs, purpose) {
    var token = state.gameToken;
    var g = state.game;
    if (!g) return;
    state.evalBusy = true;
    renderEval();
    if (g.size === 19) {
      if (!Bridge.isReady()) {
        state.evalBusy = false;
        state.analysis = null;
        state.cands = [];
        state.lastEval = 0.5;
        if (purpose === 'hint' || state.wantHint) { state.wantHint = false; state.wantExplain = false; toast('19 路需要先连上电脑上的 KataGo'); }
        renderEval();
        return;
      }
      var visits = ANALYZE_VISITS[state.settings.aiSpeed] || 480;
      Bridge.analyze(g.size, g.komi, g.moves, visits).then(function (res) {
        if (token !== state.gameToken) return;
        state.evalBusy = false;
        var game = state.game;
        if (!game || game.result || turn() !== color) { renderEval(); return; }
        var a = Bridge.toAnalysis(res);
        if (!a.candidates.length) { renderEval(); return; }
        applyAnalysis(a, color, purpose);
      }).catch(function (err) {
        if (token !== state.gameToken) return;
        state.evalBusy = false;
        state.lastEval = 0.5;
        renderEval();
        var msg = (err && err.message) || '电脑引擎连接失败';
        var note = $('#eval-note');
        if (note) note.textContent = '电脑引擎：' + msg;
        if (purpose === 'hint' || state.wantHint) { state.wantHint = false; state.wantExplain = false; toast(msg); }
        if (err && err.status === 401) toast('这个页面还没配对：重新扫电脑上的二维码');
      });
      return;
    }
    Engine.search(state.board.size, state.board.grid, color, { timeMs: timeMs, komi: state.game.komi }).then(function (res) {
      if (token !== state.gameToken) return;
      state.evalBusy = false;
      if (!state.game || state.game.result || turn() !== color || !res || !res.candidates || !res.candidates.length) {
        renderEval();
        return;
      }
      applyAnalysis(res, color, purpose);
    });
  }

  function requestHint() {
    if (!state.game || state.game.result) { toast('这盘已经结束了'); return; }
    if (state.thinking || turn() !== state.game.humanColor) { toast('等 AI 下完这一手'); return; }
    if (state.game.size === 19 && !Bridge.isReady()) { openBridgeHelpSheet(); return; }
    if (state.hintShown && state.cands.length) { toast('三个候选点已标在棋盘上'); return; }
    if (state.cands.length) { revealHint(true); return; }
    state.wantHint = true;
    if (state.evalBusy) { toast('正在计算候选点…'); return; }
    toast('正在计算候选点…');
    runAnalysis(state.game.humanColor, hintMs(), 'hint');
  }

  /* ---------------- 落子与回合 ---------------- */
  function cancelPending() {
    state.pending = null;
    view.ghost = null;
    var bar = $('#confirm-bar');
    if (bar) bar.remove();
    view.draw();
  }
  function showConfirmBar() {
    var bar = $('#confirm-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'confirm-bar';
      bar.className = 'confirm-bar';
      bar.innerHTML = '<button class="yes" data-act="confirm-yes">确认落子</button><button class="no" data-act="confirm-no">取消</button>';
      $('.board-shell').appendChild(bar);
    }
  }
  function commitPending() {
    var p = state.pending;
    if (!p) return;
    state.pending = null;
    var bar = $('#confirm-bar');
    if (bar) bar.remove();
    view.ghost = null;
    commitHuman(p.x, p.y);
  }

  function illegalMsg(reason) {
    if (reason === 'occupied') return '这里已经有棋子了';
    if (reason === 'suicide') return '这里不能下：下完自己没气了（自杀）';
    if (reason === 'ko') return '这里是劫，不能马上提回';
    return '不能下在这里';
  }

  function onBoardPoint(x, y) {
    var g = state.game;
    if (!g) return;
    if (state.review) return;
    if (g.result) { toast('这盘已经结束了，点「新对局」再来一盘'); return; }
    if (state.thinking) { toast('AI 正在想，稍等一下'); return; }
    if (turn() !== g.humanColor) { toast('现在轮到 AI'); return; }
    var color = g.humanColor;
    var legal = state.board.isLegal(x, y, color);
    if (!legal.ok) { toast(illegalMsg(legal.reason)); return; }

    if (state.pending) {
      if (state.pending.x === x && state.pending.y === y) { commitPending(); return; }
      state.pending = { x: x, y: y };
      view.ghost = { x: x, y: y, color: color };
      view.draw();
      return;
    }
    if (state.settings.confirmMove) {
      state.pending = { x: x, y: y };
      view.ghost = { x: x, y: y, color: color };
      view.draw();
      showConfirmBar();
      return;
    }
    commitHuman(x, y);
  }

  function commitHuman(x, y) {
    var g = state.game;
    if (!g || g.result || state.thinking || turn() !== g.humanColor) return;
    var r = state.board.play(x, y, g.humanColor);
    if (!r.ok) { toast(illegalMsg(r.reason)); return; }
    state.game.moves.push({ x: x, y: y, c: g.humanColor, captured: (r.captured && r.captured.length) || 0 });
    playClick();
    state.coachCtx = null;
    afterMove();
  }

  function doPass(color) {
    state.board.pass(color);
    state.game.moves.push({ x: -1, y: -1, c: color, pass: 1 });
    state.thinking = false;
    state.coachCtx = null;
    afterMove();
  }

  function requestPass() {
    var g = state.game;
    if (!g || g.result) return;
    if (state.thinking || turn() !== g.humanColor) { toast('还没轮到你'); return; }
    closeSheet();
    cancelPending();
    state.thinking = true; // 防止重复点击
    doPass(g.humanColor);
  }

  function afterMove() {
    var g = state.game;
    state.aiError = '';
    state.analysis = null;
    state.cands = [];
    state.hintShown = false;
    state.activeCand = 0;
    state.wantHint = false;
    state.wantExplain = false;
    state.evalBusy = false;
    state.pending = null;
    view.ghost = null;
    view.marks = [];
    view.lastMove = lastMoveOfGame();
    view.draw();
    Store.saveCurrent(g);

    if (state.board.consecutivePasses() >= 2 && !g.result) {
      endGameByScore();
      return;
    }
    if (turn() === g.humanColor) {
      state.thinking = false;
      renderGame();
      runAnalysis(g.humanColor, evalMs(), 'eval');
    } else {
      state.thinking = true;
      renderGame();
      var token = state.gameToken;
      setTimeout(function () { if (token === state.gameToken) aiMove(); }, 200);
    }
  }

  function finishAi(token, move, analysis) {
    if (token !== state.gameToken) return;
    var game = state.game;
    if (!game || game.result || turn() === game.humanColor) return;
    state.thinking = false;
    if (!move || move.pass || move.x == null || move.x < 0 || move.y < 0) { doPass(game.aiColor); return; }
    var legal = state.board.isLegal(move.x, move.y, game.aiColor);
    if (!legal.ok) { doPass(game.aiColor); return; }
    var r = state.board.play(move.x, move.y, game.aiColor);
    if (!r.ok) { doPass(game.aiColor); return; }
    game.moves.push({ x: move.x, y: move.y, c: game.aiColor, captured: (r.captured && r.captured.length) || 0 });
    if (analysis) state.lastEval = posEval(analysis);
    playClick();
    afterMove();
  }

  function aiMove() {
    var g = state.game;
    if (!g || g.result || turn() === g.humanColor) return;
    var token = state.gameToken;
    state.aiError = '';
    state.thinking = true;
    renderGame();
    if (g.size === 19) {
      if (!Bridge.isReady()) {
        state.thinking = false;
        state.aiError = '电脑引擎断开了：检查电脑上的黑窗口是否还开着，再点重试。';
        renderGame();
        toast('电脑引擎断开了：检查电脑上的黑窗口是否还开着');
        return;
      }
      var visits = AI_VISITS[state.settings.aiSpeed] || 420;
      Bridge.move(g.size, g.komi, g.moves, g.rank || state.settings.aiRank19, visits).then(function (res) {
        if (token !== state.gameToken) return;
        var analysis = Bridge.toAnalysis(res);
        finishAi(token, res.move || {}, analysis);
      }).catch(function (err) {
        if (token !== state.gameToken) return;
        state.thinking = false;
        state.aiError = '电脑引擎没响应：' + ((err && err.message) || '请检查电脑上的黑窗口') + '。';
        renderGame();
        toast('电脑引擎没响应：' + ((err && err.message) || '请检查电脑上的黑窗口'));
        Bridge.ping();
      });
      return;
    }
    Engine.search(state.board.size, state.board.grid, g.aiColor, { timeMs: aiMs(), komi: g.komi }).then(function (res) {
      if (token !== state.gameToken) return;
      var game = state.game;
      if (!game || game.result || turn() === game.humanColor) return;
      var mv = pickLocalMove(res, levelOf(game));
      if (mv == null || mv < 0) {
        state.thinking = false;
        doPass(game.aiColor);
        return;
      }
      var x = mv % game.size;
      var y = (mv / game.size) | 0;
      finishAi(token, { x: x, y: y }, res);
    }).catch(function (err) {
      if (token !== state.gameToken) return;
      state.thinking = false;
      state.aiError = '本地 AI 这一步出错了：' + ((err && err.message) || '请重试') + '。';
      renderGame();
    });
  }

  function retryAi() {
    var g = state.game;
    if (!g || g.result) return;
    if (state.thinking) return;
    if (turn() === g.humanColor) { state.aiError = ''; renderCoach(); return; }
    if (g.size === 19 && !Bridge.isReady()) { Bridge.ping(); toast('正在重新连接电脑引擎…'); }
    aiMove();
  }

  function endGameByScore() {
    var g = state.game;
    var score = state.board.areaScore(g.komi);
    var diff = score.black - score.white;
    var winner = diff > 0 ? BLACK : WHITE;
    var margin = Math.abs(diff);
    g.score = score;
    g.scoreText = (winner === BLACK ? '黑' : '白') + ' +' + margin.toFixed(1) + ' 目';
    g.result = winner === g.humanColor ? 'win' : 'lose';
    g.endedAt = Date.now();
    finishGame();
  }

  function finishGame() {
    var g = state.game;
    Store.removeGame(g.id);
    Store.addGame(g);
    Store.clearCurrent();
    state.thinking = false;
    state.hintShown = false;
    state.cands = [];
    state.analysis = null;
    renderGame();
    showResult();
    renderHistory();
    renderSettings();
  }

  function requestResign() {
    var g = state.game;
    if (!g || g.result) return;
    confirmSheet({
      title: '认输这盘？',
      text: '认输后这盘会记为「负」存进记录，可以随时复盘。',
      okLabel: '认输', danger: true,
      onOk: function () {
        g.result = 'resign';
        g.scoreText = '认输';
        g.endedAt = Date.now();
        finishGame();
      }
    });
  }

  function undo() {
    var g = state.game;
    if (!g) return;
    if (state.thinking) { toast('等 AI 下完这一手再悔棋'); return; }
    cancelPending();
    if (g.result === 'resign') {
      // 认输不算落子：悔棋 = 重新打开这盘
      g.result = null; g.scoreText = ''; g.endedAt = null;
      Store.removeGame(g.id);
      Store.saveCurrent(g);
      state.analysis = null; state.cands = []; state.hintShown = false;
      renderGame();
      runAnalysis(g.humanColor, evalMs(), 'eval');
      toast('已重新打开这盘棋');
      return;
    }
    if (!g.moves.length) { toast('还没有可以悔的棋'); return; }
    var removed = 0;
    while (g.moves.length) {
      var m = g.moves.pop();
      state.board.undo();
      removed++;
      if (m.c === g.humanColor) break;
    }
    if (g.result) {
      g.result = null; g.score = null; g.scoreText = ''; g.endedAt = null;
      Store.removeGame(g.id);
    }
    state.analysis = null; state.cands = []; state.hintShown = false; state.activeCand = 0;
    state.thinking = false; state.evalBusy = false; state.wantHint = false; state.wantExplain = false;
    state.coachCtx = null;
    view.ghost = null; view.marks = []; view.lastMove = lastMoveOfGame();
    Store.saveCurrent(g);
    renderGame();
    toast(removed > 1 ? '已悔棋（连同 AI 的应手）' : '已悔棋');
    if (removed > 0) runAnalysis(g.humanColor, evalMs(), 'eval');
  }

  /* ---------------- 新局 / 恢复 ---------------- */
  function newGame(size, humanColor, rank, level) {
    var rk = rank || state.settings.aiRank19 || 'rank_20k';
    if (RANKS.indexOf(rk) < 0) rk = 'rank_20k';
    var lv = level || state.settings.localLevel || 'normal';
    if (!LEVEL_LABELS[lv]) lv = 'normal';
    state.gameToken++;
    state.thinking = false;
    state.evalBusy = false;
    state.wantHint = false;
    state.wantExplain = false;
    state.analysis = null;
    state.cands = [];
    state.hintShown = false;
    state.activeCand = 0;
    state.pending = null;
    state.lastEval = 0.5;
    state.coachCtx = null;
    state.newOpts = { size: size, color: humanColor, rank: rk, level: lv };
    state.settings.lastSize = size === 19 ? 9 : size;
    state.settings.lastColor = humanColor;
    if (size === 19) state.settings.aiRank19 = rk;
    else state.settings.localLevel = lv;
    Store.saveSettings(state.settings);
    state.game = {
      id: uid(),
      size: size,
      komi: 7.5,
      humanColor: humanColor,
      aiColor: humanColor === 1 ? 2 : 1,
      rank: size === 19 ? rk : '',
      level: size === 19 ? '' : lv,
      moves: [],
      result: null,
      score: null,
      scoreText: '',
      source: 'local',
      startedAt: Date.now(),
      endedAt: null
    };
    state.board = new GoBoard(size);
    Store.saveCurrent(state.game);
    view.size = size; view.board = state.board; view.lastMove = null; view.ghost = null; view.marks = [];
    renderGame();
    requestAnimationFrame(function () { view.resize(); });
    if (state.game.aiColor === 1) {
      state.thinking = true;
      renderGame();
      var token = state.gameToken;
      setTimeout(function () { if (token === state.gameToken) aiMove(); }, 300);
    } else {
      runAnalysis(humanColor, evalMs(), 'eval');
    }
  }

  function saveUnfinished() {
    var g = state.game;
    if (!g || g.result || !g.moves.length) return;
    g.result = 'unfinished';
    g.endedAt = Date.now();
    Store.removeGame(g.id);
    Store.addGame(g);
    Store.clearCurrent();
  }

  function restoreGame(g) {
    if (g.size === 19 && RANKS.indexOf(g.rank) < 0) g.rank = state.settings.aiRank19 || 'rank_20k';
    if (g.size !== 19 && !LEVEL_LABELS[g.level]) g.level = state.settings.localLevel || 'normal';
    state.gameToken++;
    state.game = g;
    state.board = new GoBoard(g.size);
    (g.moves || []).forEach(function (m) {
      if (m.pass || m.x < 0) state.board.pass(m.c || 1);
      else state.board.play(m.x, m.y, m.c || 1);
    });
    state.thinking = false;
    state.evalBusy = false;
    state.wantHint = false;
    state.wantExplain = false;
    state.analysis = null;
    state.cands = [];
    state.hintShown = false;
    state.activeCand = 0;
    state.pending = null;
    state.lastEval = 0.5;
    state.coachCtx = null;
    state.newOpts = { size: g.size, color: g.humanColor, rank: g.rank || state.settings.aiRank19 || 'rank_20k', level: g.level || state.settings.localLevel || 'normal' };
    view.size = g.size;
    view.board = state.board;
    view.lastMove = lastMoveOfGame();
    view.ghost = null;
    view.marks = [];
    renderGame();
    requestAnimationFrame(function () { view.resize(); });
    if (!g.result && turn() === g.humanColor) {
      runAnalysis(g.humanColor, evalMs(), 'eval');
    } else if (!g.result) {
      state.thinking = true;
      renderGame();
      var token = state.gameToken;
      setTimeout(function () { if (token === state.gameToken) aiMove(); }, 350);
    }
  }

  function resumeFromHistory(id) {
    var g = Store.getGame(id);
    if (!g) { toast('没找到这盘棋'); return; }
    var cur = JSON.parse(JSON.stringify(g));
    cur.result = null;
    cur.endedAt = null;
    Store.removeGame(id);
    Store.saveCurrent(cur);
    restoreGame(cur);
    switchTab('game');
    toast('已继续这盘棋');
  }

  /* ---------------- 弹层 ---------------- */
  function openSheet(html, onOpen) {
    closeConfirmOnly();
    var toastEl = $('#toast'); if (toastEl) toastEl.classList.remove('show');
    var body = $('#sheet-body');
    body.innerHTML = html;
    body.scrollTop = 0;
    $('#sheet').classList.add('open');
    $('#scrim').classList.add('show');
    if (onOpen) onOpen();
  }
  function closeConfirmOnly() {
    state.dialogOk = null;
    if (state.explain && state.explain.abort) {
      try { state.explain.abort.abort(); } catch (e) {}
    }
    state.explain = null;
  }
  function closeSheet() {
    closeConfirmOnly();
    $('#sheet').classList.remove('open');
    $('#scrim').classList.remove('show');
  }
  function confirmSheet(opts) {
    openSheet(
      '<div class="sheet-title">' + esc(opts.title) + '</div>' +
      '<div class="dialog-text">' + opts.text + '</div>' +
      '<div class="dialog-actions">' +
      '<button class="big-btn ghost" data-act="close">' + esc(opts.cancelLabel || '取消') + '</button>' +
      '<button class="big-btn ' + (opts.danger ? 'danger' : 'primary') + '" data-act="dialog-ok">' + esc(opts.okLabel || '确定') + '</button>' +
      '</div>'
    );
    state.dialogOk = opts.onOk || null;
  }

  /* ---------- 新对局弹层 ---------- */
  function openNewSheet() {
    var opts = state.newOpts || { size: state.settings.lastSize, color: state.settings.lastColor, rank: state.settings.aiRank19, level: state.settings.localLevel };
    var ready = Bridge.isReady();
    if (opts.size === 19 && !ready) opts.size = 9;
    var rk = opts.rank || state.settings.aiRank19 || 'rank_20k';
    if (RANKS.indexOf(rk) < 0) rk = 'rank_20k';
    var lv = opts.level || state.settings.localLevel || 'normal';
    if (!LEVEL_LABELS[lv]) lv = 'normal';
    state.newOpts = { size: opts.size, color: opts.color, rank: rk, level: lv };
    var sizeOpts = [
      { v: 9, b: '9 路', s: '2~5 分钟' },
      { v: 13, b: '13 路', s: '8~15 分钟' },
      { v: 19, b: '19 路', s: ready ? '电脑 KataGo' : '需电脑引擎', locked: !ready }
    ].map(function (o) {
      var on = !o.locked && state.newOpts.size === o.v;
      return '<button class="opt' + (on ? ' on' : '') + (o.locked ? ' locked' : '') + '" data-act="' + (o.locked ? 'locked-size' : 'pick-size') + '" data-v="' + o.v + '"><b>' + o.b + '</b><small>' + o.s + '</small></button>';
    }).join('');
    var colorOpts = [
      { v: 1, b: '执黑', s: '先手' },
      { v: 2, b: '执白', s: '后手' }
    ].map(function (o) {
      return '<button class="opt' + (state.newOpts.color === o.v ? ' on' : '') + '" data-act="pick-color" data-v="' + o.v + '"><b>' + o.b + '</b><small>' + o.s + '</small></button>';
    }).join('');
    var rankHtml = '';
    if (state.newOpts.size === 19) {
      rankHtml = '<div class="sheet-h">AI 水平 <span class="hint-inline">KataGo 人类棋风 · 像这个段位的人陪你下</span></div>' +
        '<div class="rank-grid">' + RANKS.map(function (r) {
          return '<button class="opt' + (state.newOpts.rank === r ? ' on' : '') + '" data-act="pick-rank" data-v="' + r + '"><b>' + rankLabel(r) + '</b></button>';
        }).join('') + '</div>';
    }
    var levelHtml = '';
    if (state.newOpts.size !== 19) {
      levelHtml = '<div class="sheet-h">AI 难度 <span class="hint-inline">本地 AI · 越简单越会随手，入门也能赢</span></div>' +
        '<div class="opt-row level-row">' + LOCAL_LEVELS.map(function (o) {
          return '<button class="opt' + (state.newOpts.level === o.v ? ' on' : '') + '" data-act="pick-level" data-v="' + o.v + '"><b>' + o.b + '</b><small>' + o.s + '</small></button>';
        }).join('') + '</div>';
    }
    openSheet(
      '<div class="sheet-title">开始新对局</div>' +
      '<div class="sheet-sub">9 / 13 路用手机本地 AI，难度可选，离线也能下；19 路用电脑上的 KataGo，棋力可选。</div>' +
      '<div class="sheet-h">棋盘</div><div class="opt-grid">' + sizeOpts + '</div>' +
      '<div class="sheet-h">执子</div><div class="opt-row">' + colorOpts + '</div>' +
      levelHtml + rankHtml +
      '<div class="dialog-actions" style="margin-top:18px">' +
      '<button class="big-btn ghost" data-act="close">取消</button>' +
      '<button class="big-btn primary" data-act="start-game">开始对局</button>' +
      '</div>'
    );
  }

  // 连接电脑引擎：由当前运行方式决定是「说明」还是「配置」
  function openBridgeSheet() {
    if (window.__WEIQI_BRIDGE__) openBridgeHelpSheet();
    else openBridgeConfigSheet();
  }
  function bridgeParseInput(url, token) {
    var u = String(url || '').trim();
    var tk = String(token || '').trim();
    if (!u) return { url: '', token: tk };
    if (u.indexOf('://') < 0) u = 'http://' + u;
    try {
      var p = new URL(u);
      var q = p.searchParams.get('t');
      if (q) tk = q;
      return { url: p.origin, token: tk };
    } catch (e) { return { url: u.replace(/\/+$/, ''), token: tk }; }
  }

  // 电脑桥托管的页面：只能看说明与状态
  function openBridgeHelpSheet() {
    var st = Bridge.status;
    var statusLine;
    if (st.host && st.ready) {
      statusLine = '已连上电脑引擎' + (st.human ? '（人类棋风模型已加载）。' : '（人类棋风模型未加载，AI 棋力会偏强）。');
    } else if (st.host) {
      statusLine = st.error ? '已连上，但引擎出错了：' + st.error : '已连上，电脑引擎还在启动，稍等几秒…';
    } else {
      statusLine = '还没有连上电脑引擎。';
    }
    openSheet(
      '<div class="sheet-title">19 路需要电脑引擎</div>' +
      '<div class="sheet-sub">19 路棋盘太大，手机算不动。让电脑上的 KataGo 来算，手机只负责显示和落子。</div>' +
      '<div class="exp-sec"><h4>三步连上</h4><p>1. 在电脑上打开「围棋陪练」文件夹，双击「启动引擎.bat」，等黑窗口里出现「引擎就绪」。</p><p>2. 电脑会弹出配对页' + (isApk() ? '，把上面的地址复制下来。' : '，用手机扫上面的二维码。') + '</p><p>3. ' + (isApk() ? '回到这里点「电脑 KataGo」，把地址粘进去保存。' : '手机和电脑连同一个 Wi-Fi；扫码打开的页面里就能选 19 路。') + '</p></div>' +
      '<div class="exp-sec"><h4>现在的状态</h4><p>' + esc(statusLine) + '</p></div>' +
      '<div class="exp-sec"><h4>注意</h4><p>电脑引擎要用到电脑的显卡，第一次启动要等几秒到十几秒；黑窗口关掉就断了。9 / 13 路和 AI 教练不受影响，随时能下。</p></div>' +
      '<div class="dialog-actions" style="margin-top:14px">' +
      (isApk() ? '<button class="big-btn primary" data-act="open-bridge-config">去填写地址</button><button class="big-btn ghost" data-act="close">先不连</button>' : '<button class="big-btn primary" data-act="open-bridge-config">手动填地址</button><button class="big-btn ghost" data-act="close">知道了</button>') +
      '</div>'
    );
  }

  // APK / 在线 PWA：填写电脑地址与配对令牌
  function openBridgeConfigSheet() {
    var cfg = state.settings.bridge || { url: '', token: '' };
    var st = Bridge.status;
    var statusLine;
    if (st.host && st.ready) statusLine = '已连接电脑引擎' + (st.human ? '（人类棋风模型已加载）。' : '（人类棋风模型未加载）。');
    else if (st.host) statusLine = st.error ? '已连上，但引擎出错了：' + st.error : '已连上，电脑引擎还在启动，稍等几秒…';
    else if (st.authError) statusLine = '令牌不对：把配对页上带 ?t= 的整条地址粘进来。';
    else if (st.error) statusLine = st.error;
    else statusLine = '还没有连上电脑引擎。';
    openSheet(
      '<div class="sheet-title">连接电脑 KataGo</div>' +
      '<div class="sheet-sub">19 路和更强的人类棋风对手，要用电脑上运行的 KataGo 来算。手机和电脑连同一个 Wi-Fi；手机开着 VPN / 代理时可能连不上局域网，先关掉再试。</div>' +
      '<div class="exp-sec"><h4>三步</h4><p>1. 电脑上双击「启动引擎.bat」，等黑窗口出现「引擎就绪」。</p><p>2. 电脑会弹出配对页，上面有地址和二维码；' + (isApk() ? '把地址复制下来（带 ?t= 的整条链接也行）。' : '可以直接用手机浏览器扫码打开（最简单）；也可以把地址复制下来填在下面。') + '</p><p>3. 点测试连接，成功后保存。</p></div>' +
      '<div class="exp-sec"><h4>现在的状态</h4><p>' + esc(statusLine) + '</p></div>' +
      '<div class="field"><label for="bridge-url">电脑地址</label><input id="bridge-url" type="url" autocomplete="off" spellcheck="false" value="' + esc(cfg.url || '') + '" placeholder="http://192.168.1.5:8787（可粘贴配对页整条链接）"></div>' +
      '<div class="field"><label for="bridge-token">配对令牌</label><input id="bridge-token" type="text" autocomplete="off" spellcheck="false" value="' + esc(cfg.token || '') + '" placeholder="配对页 ?t= 后面那串；粘贴整条链接会自动填"><div class="hint">令牌只保存在本机，电脑桥用它确认是你自己；如果粘贴的是带 ?t= 的整条地址，会自动拆出来。</div></div>' +
      '<div class="test-result" id="bridge-test"></div>' +
      '<div class="dialog-actions" style="margin-top:14px">' +
      '<button class="big-btn ghost" id="bridge-test-btn">测试连接</button>' +
      '<button class="big-btn primary" id="bridge-save-btn">保存</button>' +
      '</div>' +
      '<button class="big-btn ghost" data-act="close" style="width:100%;margin-top:8px">取消</button>',
      function () {
        var urlEl = $('#bridge-url'), tkEl = $('#bridge-token'), testEl = $('#bridge-test');
        if (!urlEl || !tkEl || !testEl) return;
        function readCfg() {
          var p = bridgeParseInput(urlEl.value, tkEl.value);
          urlEl.value = p.url;
          if (p.token && !tkEl.value.trim()) tkEl.value = p.token;
          return p;
        }
        urlEl.addEventListener('blur', function () {
          var p = bridgeParseInput(urlEl.value, tkEl.value);
          if (p.url) urlEl.value = p.url;
          if (p.token && !tkEl.value.trim()) tkEl.value = p.token;
        });
        // 粘贴配对页整条链接（带 ?t=）时立刻拆出地址与令牌
        urlEl.addEventListener('input', function () {
          var raw = urlEl.value.trim();
          if (raw.indexOf('t=') < 0) return;
          var p = bridgeParseInput(raw, tkEl.value);
          if (p.url && p.token) { urlEl.value = p.url; tkEl.value = p.token; }
        });
        $('#bridge-test-btn').addEventListener('click', function () {
          var p = readCfg();
          testEl.className = 'test-result';
          testEl.textContent = '正在测试连接…';
          Bridge.probe(p.url, p.token).then(function (r) {
            if (r.ok) {
              testEl.className = 'test-result ok';
              testEl.textContent = r.ready
                ? ('连接成功：KataGo 就绪' + (r.human ? '，人类棋风模型已加载' : '') + '。点保存即可。')
                : ('连上了，但电脑引擎还没就绪：' + (r.error || '稍等几秒再测一次'));
            } else {
              testEl.className = 'test-result err';
              testEl.textContent = r.error || '连接失败';
            }
          });
        });
        $('#bridge-save-btn').addEventListener('click', function () {
          var p = readCfg();
          if (!p.url) { testEl.className = 'test-result err'; testEl.textContent = '请先填电脑地址'; return; }
          state.settings.bridge = { url: p.url, token: p.token };
          Store.saveSettings(state.settings);
          testEl.className = 'test-result';
          testEl.textContent = '已保存，正在连接…';
          Bridge.reconfigure().then(function () {
            renderSettings();
            var bs = Bridge.status;
            if (bs.host && bs.ready) { toast('已连接电脑引擎'); closeSheet(); }
            else if (bs.host) { toast('已连上，电脑引擎还在启动'); closeSheet(); }
            else {
              testEl.className = 'test-result err';
              testEl.textContent = bs.authError ? '令牌不对：检查配对页上带 ?t= 的整条地址' : '保存了，但暂时连不上：检查电脑黑窗口、Wi-Fi 和地址';
            }
          });
        });
      }
    );
  }
  function startGameFromSheet() {
    var o = state.newOpts;
    var g = state.game;
    if (o.size === 19 && !Bridge.isReady()) { openBridgeSheet(); return; }
    if (g && !g.result && g.moves.length) {
      confirmSheet({
        title: '开始新对局？',
        text: '当前这盘还没下完，会先存进记录（标记为未完成），以后可以在「记录」里继续。',
        okLabel: '保存并开始',
        onOk: function () { saveUnfinished(); newGame(o.size, o.color, o.rank, o.level); switchTab('game'); }
      });
    } else {
      closeSheet();
      newGame(o.size, o.color, o.rank, o.level);
      switchTab('game');
    }
  }

  /* ---------- 更多菜单 ---------- */
  function openMoreSheet() {
    var g = state.game;
    var over = !g || !!g.result;
    openSheet(
      '<div class="sheet-title">对局操作</div>' +
      '<div class="group">' +
      '<button class="row" data-act="new-game"><span class="row-ico">＋</span><span class="row-main"><b>新对局</b><small>9 / 13 路离线，19 路连电脑</small></span><span class="row-arrow">›</span></button>' +
      '<button class="row" data-act="pass"' + (over ? ' disabled' : '') + '><span class="row-ico">⊘</span><span class="row-main"><b>停一手</b><small>双方连续停一手就数子</small></span><span class="row-arrow">›</span></button>' +
      '<button class="row" data-act="resign"' + (over ? ' disabled' : '') + '><span class="row-ico">⚑</span><span class="row-main"><b>认输</b><small>放弃这盘，记为负</small></span><span class="row-arrow">›</span></button>' +
      '<button class="row" data-act="review-current"' + (!g || !g.moves.length ? ' disabled' : '') + '><span class="row-ico">◷</span><span class="row-main"><b>复盘这盘</b><small>逐手看棋盘变化</small></span><span class="row-arrow">›</span></button>' +
      '<button class="row" data-act="export-current"' + (!g || !g.moves.length ? ' disabled' : '') + '><span class="row-ico">⇩</span><span class="row-main"><b>导出 SGF</b><small>可以拿到电脑的软件里打开</small></span><span class="row-arrow">›</span></button>' +
      '</div>' +
      '<div class="group" style="margin-top:10px">' +
      '<button class="row" data-act="rules"><span class="row-ico">?</span><span class="row-main"><b>规则与说明</b><small>怎么下、怎么数子、AI 有多强</small></span><span class="row-arrow">›</span></button>' +
      '</div>' +
      '<div class="dialog-actions" style="margin-top:14px"><button class="big-btn ghost" data-act="close">关闭</button></div>'
    );
  }

  function openRulesSheet() {
    openSheet(
      '<div class="sheet-title">规则与说明</div>' +
      '<div class="sheet-sub">中国规则 · 子空皆地 · 黑贴 7.5 目</div>' +
      '<div class="exp-sec"><h4>怎么下</h4><p>点棋盘交叉点落子。横竖相邻的同色棋子是一块棋，一块棋周围的气被对方占完就会被提掉。不能下在没气的地方（自杀），也不能马上提回刚被提掉的那颗子（劫）。</p></div>' +
      '<div class="exp-sec"><h4>什么时候结束</h4><p>双方连续停一手，或者你认输。停一手在「更多」里。</p></div>' +
      '<div class="exp-sec"><h4>怎么数子</h4><p>数子时，棋盘上活着的棋子 + 围住的空都算地。黑棋减 7.5 目（贴目）后，多的一方赢。本地 AI 和 KataGo 的终局边界都可能不太准，数子结果只当参考。</p></div>' +
      '<div class="exp-sec"><h4>AI 有多强</h4><p>9 / 13 路本地 AI 有「入门 / 简单 / 标准」三档：入门会明显随手、也能赢；标准大约 15~20 级（随机模拟 MCTS，不会背定式，特点是离线、免费、每手不到 1 秒）。19 路用电脑上的 KataGo，棋力可以按人类棋风档位选（25 级到 3 段），提示和讲解也由它来算。</p></div>' +
      '<div class="exp-sec"><h4>提示与讲解</h4><p>「提示」会标出三个候选点（A/B/C）和估计胜率，点候选点看一句理由；「完整讲解」有四段：为什么下这里、接下来怎么走、风险、可以练的点。配置了 API 模型后，AI 教练还能展开讲、继续追问。</p></div>' +
      '<div class="dialog-actions" style="margin-top:14px"><button class="big-btn primary" data-act="close">知道了</button></div>'
    );
  }

  function openAboutSheet() {
    openSheet(
      '<div class="sheet-title">关于与更新</div>' +
      '<div class="sheet-sub">围棋陪练 M4 · 自用版（安卓 APK / PWA）</div>' +
      '<div class="exp-sec"><h4>这一版有什么</h4><p>9 / 13 路离线对弈（本地 MCTS，<b>入门 / 简单 / 标准</b> 三档难度）、19 路对弈（电脑上的 KataGo，25 级到 3 段人类棋风可选）、悔棋、停一手、认输、数子、记录与 SGF 导入导出、逐手胜率曲线与失误手标注、三个候选点提示、本地模板讲解、KataGo 目差与参考变化、可选的 AI 教练（DeepSeek / Kimi / 通义 / 智谱 / OpenAI / Ollama / 自定义 OpenAI 兼容接口）。</p></div>' +
      '<div class="exp-sec"><h4>M4 的优化</h4><p>新增安卓 APK：装到手机后，连上同一个 Wi-Fi 里电脑上的 KataGo 就能下 19 路；本地 AI 多了「入门 / 简单 / 标准」三档难度，入门会随手、也能赢；19 路棋力往下降到了 25 级、20 级；引擎断线后界面自动重连，提示和讲解支持一键重试。</p></div>' +
      '<div class="exp-sec"><h4>还没有什么</h4><p>关卡与错题本、段位测试、专业级变化图、在线对战。这一版只求「打开就能下、下完能问一句、复盘看得懂」。</p></div>' +
      '<div class="exp-sec"><h4>数据在哪</h4><p>设置、棋谱、未下完的对局都存在这台设备上（浏览器 / APK 各自独立）；API Key 和电脑配对令牌也只存在本机。清除数据或卸载会一起清掉，重要棋谱请导出 SGF。</p></div>' +
      '<div class="exp-sec"><h4>离线与安装</h4><p>APK 版装好后，9 / 13 路、提示、本地讲解和复盘曲线完全离线可用；19 路和 AI 教练需要电脑引擎 / 网络。PWA 版用手机 Chrome / Edge 打开后可以「添加到主屏幕」，装过一次后断网也能下 9 / 13 路。</p></div>' +
      '<div class="dialog-actions" style="margin-top:14px"><button class="big-btn ghost" data-act="reload-app">刷新 / 检查更新</button><button class="big-btn primary" data-act="close">关闭</button></div>'
    );
  }

  function openInstallSheet() {
    openSheet(
      '<div class="sheet-title">安装到手机</div>' +
      '<div class="sheet-sub">像 App 一样从桌面打开，装过一次后离线可用</div>' +
      '<div class="exp-sec"><h4>安卓 Chrome / Edge</h4><p>点浏览器右上角菜单 → 「添加到主屏幕」或「安装应用」→ 确认。之后桌面会出现「围棋陪练」图标。</p></div>' +
      '<div class="exp-sec"><h4>iPhone Safari</h4><p>点底部分享按钮 → 「添加到主屏幕」→ 添加。iOS 上离线缓存和后台能力弱一些，建议用 Safari。</p></div>' +
      '<div class="exp-sec"><h4>微信 / QQ 里打开的</h4><p>先点右上角「…」→ 在浏览器中打开，再按上面的方法添加。</p></div>' +
      '<div class="exp-sec"><h4>用电脑浏览器下</h4><p>直接把这个页面加到书签也行，电脑上棋盘会大一些。手机和电脑的记录不互通（各自存在本机）。</p></div>' +
      '<div class="dialog-actions" style="margin-top:14px"><button class="big-btn primary" data-act="close">知道了</button></div>'
    );
  }

  /* ---------- 模型与 Key ---------- */
  function openApiSheet(note) {
    var cfg = state.settings.llm;
    var preset = Coach.PRESETS[cfg.preset] || Coach.PRESETS.custom;
    var opts = Object.keys(Coach.PRESETS).map(function (k) {
      return '<option value="' + k + '"' + (k === cfg.preset ? ' selected' : '') + '>' + esc(Coach.PRESETS[k].name) + '</option>';
    }).join('');
    openSheet(
      '<div class="sheet-title">AI 教练 · 模型与 Key</div>' +
      (note ? '<div class="chat-notice" style="margin-bottom:10px">' + esc(note) + '</div>' : '') +
      '<div class="sheet-sub">AI 教练负责讲思路、答问题；下棋由本地 AI 或电脑 KataGo 算。Key 只保存在这台设备上，不会上传到别处。</div>' +
      '<div class="field"><label for="llm-preset">模型服务</label><select id="llm-preset">' + opts + '</select><div class="hint" id="llm-hint">' + esc(preset.hint || '') + '</div></div>' +
      '<div class="field"><label for="llm-base">Base URL</label><input id="llm-base" type="url" autocomplete="off" spellcheck="false" value="' + esc(cfg.base) + '" placeholder="https://api.deepseek.com"></div>' +
      '<div class="field"><label for="llm-model">模型名</label><input id="llm-model" autocomplete="off" spellcheck="false" value="' + esc(cfg.model) + '" placeholder="deepseek-flash"></div>' +
      '<div class="field"><label for="llm-key">API Key</label><input id="llm-key" type="password" autocomplete="off" spellcheck="false" value="' + esc(cfg.key) + '" placeholder="sk-..."><div class="hint">本地 Ollama 可以留空；DeepSeek / Kimi / 通义 / 智谱 / OpenAI 填各自控制台的 Key。</div></div>' +
      '<div class="test-result" id="api-test"></div>' +
      '<div class="dialog-actions" style="margin-top:14px">' +
      '<button class="big-btn ghost" id="api-test-btn">测试连接</button>' +
      '<button class="big-btn primary" id="api-save-btn">保存</button>' +
      '</div>' +
      '<button class="big-btn ghost" data-act="close" style="width:100%;margin-top:8px">取消</button>',
      function () {
        var presetEl = $('#llm-preset'), baseEl = $('#llm-base'), modelEl = $('#llm-model'), keyEl = $('#llm-key'), hintEl = $('#llm-hint'), testEl = $('#api-test');
        function readCfg() {
          return { preset: presetEl.value, base: baseEl.value.trim(), model: modelEl.value.trim(), key: keyEl.value.trim() };
        }
        presetEl.addEventListener('change', function () {
          var p = Coach.PRESETS[presetEl.value];
          if (!p) return;
          if (presetEl.value !== 'custom') { baseEl.value = p.base; modelEl.value = p.model; }
          hintEl.textContent = p.hint || '';
          testEl.textContent = ''; testEl.className = 'test-result';
        });
        $('#api-test-btn').addEventListener('click', function () {
          var btn = this;
          var c = readCfg();
          if (!c.base || !c.model) { testEl.className = 'test-result err'; testEl.textContent = '先把 Base URL 和模型名填上。'; return; }
          btn.disabled = true;
          testEl.className = 'test-result';
          testEl.textContent = '正在测试连接…';
          Coach.testConnection(c).then(function (r) {
            btn.disabled = false;
            testEl.className = 'test-result ' + (r.ok ? 'ok' : 'err');
            testEl.textContent = (r.ok ? '✓ ' : '✗ ') + r.msg;
          });
        });
        $('#api-save-btn').addEventListener('click', function () {
          var c = readCfg();
          if (!c.base || !c.model) { toast('Base URL 和模型名都要填'); return; }
          state.settings.llm = c;
          Store.saveSettings(state.settings);
          closeSheet();
          refreshAll();
          toast('已保存，AI 教练可以用了');
        });
      }
    );
  }

  /* ---------------- 讲解 ---------------- */
  function localExplain(cand, moveNo) {
    if (cand.x < 0 || cand.y < 0) {
      return {
        title: '第 ' + (moveNo + 1) + ' 手 · 停一手',
        verdict: '没有合适的落点，可以停一手。',
        sections: [
          { h: '为什么停一手', p: '棋盘上暂时没有值得下的地方，或者自己的空已经围好，停一手把选择权交给对方。' },
          { h: '接下来怎么走', p: '对方如果也停一手，就进入数子；对方如果落子，你再根据新局势判断要不要应。' },
          { h: '这样下的风险', p: '停一手会让对方多一次选择。如果盘面还很空，通常不要停，先去占大场。' },
          { h: '可以练的点', p: '学会判断「哪里还有大棋」，是入段路上很重要的一课。' }
        ],
        source: 'local'
      };
    }
    return Coach.explainLocal(state.board, state.game.humanColor, cand, state.analysis, moveNo);
  }

  function showExplain() {
    var g = state.game;
    if (!g || g.result) { toast('这盘已经结束了'); return; }
    if (state.thinking || turn() !== g.humanColor) { toast('等 AI 下完这一手再看讲解'); return; }
    if (!state.cands.length) {
      state.wantExplain = true;
      if (state.evalBusy) { toast('正在计算候选点…'); return; }
      state.wantHint = true;
      toast('正在计算候选点…');
      runAnalysis(g.humanColor, hintMs(), 'hint');
      return;
    }
    openExplainSheet();
  }

  function openExplainSheet() {
    var g = state.game;
    if (!g || !state.cands.length) return;
    var cand = state.cands[state.activeCand] || state.cands[0];
    var moveNo = g.moves.length;
    var local = localExplain(cand, moveNo);
    var llm = llmConfigured();
    var kata = !!(state.analysis && state.analysis.source === 'katago');
    var exp = { cand: cand, local: local, llmText: '', busy: false, abort: null, msgs: null, error: '', asked: [] };

    var secs = local.sections.map(function (s) {
      return '<div class="exp-sec"><h4>' + esc(s.h) + '</h4><p>' + esc(s.p) + '</p></div>';
    }).join('');
    var html =
      '<div class="sheet-title">' + esc(local.title) + '</div>' +
      '<div class="sheet-sub">候选点与胜率来自' + (kata ? '电脑 KataGo（19 路）' : '本地 MCTS') + '，讲解先由本地模板生成' + (llm ? '；配置了 AI 教练，会自动展开讲得更细。' : '。') + '</div>' +
      '<div class="exp-verdict">' + esc(local.verdict) + '</div>' +
      secs +
      '<div class="exp-llm" id="exp-llm"></div>' +
      '<div id="exp-qa-log"></div>' +
      '<div class="exp-follow" id="exp-follow"></div>' +
      '<div class="exp-actions" id="exp-actions"></div>';
    openSheet(html);
    state.explain = exp;
    renderExplainActions();
    if (llm) startExplainLLM();
  }

  function explainPrompt() {
    var ex = state.explain;
    var ctx = buildCtx();
    var kata = !!(state.analysis && state.analysis.source === 'katago');
    var cands = state.cands.map(function (c, i) {
      var s = String.fromCharCode(65 + i) + ' ' + c.label + '（黑棋胜率 ' + (c.winrate * 100).toFixed(1) + '%';
      if (kata) {
        if (typeof c.scoreLead === 'number') s += '，' + (c.scoreLead >= 0 ? '黑棋领先 ' : '白棋领先 ') + Math.abs(c.scoreLead).toFixed(1) + ' 目';
        if (c.pv && c.pv.length) s += '，参考变化 ' + c.pv.slice(0, 5).join(' ');
      } else {
        s += '，' + c.visits + ' 次模拟';
      }
      return s + '）';
    }).join('；');
    var text = '请你结合上面的局面，把这一步讲透，让我（业余 10~15 级）真正听懂。\n';
    text += (kata ? 'KataGo 给的候选点：' : '本地引擎给的候选点：') + cands + '。\n';
    text += '本地模板讲解（供参考，不要照抄）：\n' + ex.local.verdict + '\n' + ex.local.sections.map(function (s) { return s.h + '：' + s.p; }).join('\n') + '\n';
    text += '请用 250 字左右，分「为什么下这里 / 接下来怎么走 / 风险」三点讲，并给一个我可以马上记住的原则。坐标必须与候选点一致，不要编造。';
    return text;
  }

  function startExplainLLM() {
    var ex = state.explain;
    if (!ex || ex.busy) return;
    if (!ex.msgs) {
      var ctx = buildCtx();
      ex.msgs = [
        { role: 'system', content: Coach.systemPrompt(ctx) },
        { role: 'user', content: explainPrompt() }
      ];
    }
    ex.busy = true;
    ex.error = '';
    ex.llmText = '';
    renderExplainLLM();
    renderExplainFollow();
    var ctrl = new AbortController();
    ex.abort = ctrl;
    var self = ex;
    Coach.streamChat(state.settings.llm, ex.msgs, {
      signal: ctrl.signal, maxTokens: 700,
      onDelta: function (d) {
        if (self !== state.explain) return;
        self.llmText += d;
        renderExplainLLM();
      }
    }).then(function (full) {
      if (self !== state.explain) return;
      self.busy = false;
      self.llmText = full || self.llmText;
      self.msgs.push({ role: 'assistant', content: self.llmText });
      renderExplainLLM();
      renderExplainFollow();
    }).catch(function (err) {
      if (self !== state.explain) return;
      self.busy = false;
      if (err && err.name === 'AbortError') return;
      self.error = (err && err.message) || '连接失败';
      renderExplainLLM();
      renderExplainFollow();
    });
  }

  function renderExplainLLM() {
    var ex = state.explain;
    var box = $('#exp-llm');
    if (!ex || !box) return;
    if (!llmConfigured()) { box.innerHTML = ''; return; }
    var body;
    if (ex.error) {
      body = '<div class="exp-llm-body" style="color:var(--red)">' + esc(ex.error) + '</div>' +
        '<div class="exp-actions" style="margin-top:10px"><button class="pill-btn" data-act="exp-retry">再试一次</button>' +
        '<button class="pill-btn" data-act="open-api">检查 Key / 模型</button></div>';
    } else if (ex.busy && !ex.llmText) {
      body = '<div class="exp-llm-body"><span class="dots"><i></i><i></i><i></i></span> AI 教练正在展开讲…</div>';
    } else {
      body = '<div class="exp-llm-body">' + esc(ex.llmText).replace(/\n/g, '<br>') + (ex.busy ? '<span class="cursor"></span>' : '') + '</div>';
    }
    box.innerHTML = '<div class="exp-llm-card"><h4>✦ AI 教练 · 展开讲</h4>' + body + '</div>';
  }

  function renderExplainFollow() {
    var ex = state.explain;
    var box = $('#exp-follow');
    if (!ex || !box) return;
    if (!llmConfigured() || !ex.llmText || ex.busy || ex.error) { box.innerHTML = ''; return; }
    var qs = ['不这样下会怎样？', '这块棋活了吗？', '我下一步该干什么？'];
    box.innerHTML = qs.map(function (q) {
      return '<button data-act="exp-follow" data-q="' + esc(q) + '">' + esc(q) + '</button>';
    }).join('');
  }

  function renderExplainActions() {
    var box = $('#exp-actions');
    if (!box) return;
    var llm = llmConfigured();
    var html = '';
    if (llm) {
      html += '<button class="big-btn ghost" data-act="explain-coach">在教练页继续问</button>';
    } else {
      html += '<button class="big-btn primary" data-act="open-api">配置 AI 教练，展开讲得更细</button>' +
        '<button class="big-btn ghost" data-act="explain-coach">在教练页继续问（需先配置）</button>';
    }
    html += '<button class="big-btn ghost" data-act="close">关闭</button>';
    box.innerHTML = html;
  }

  function renderExplainQA() {
    var ex = state.explain;
    var box = $('#exp-qa-log');
    if (!ex || !box) return;
    box.innerHTML = ex.asked.map(function (it) {
      var a = it.typing ? '<span class="dots"><i></i><i></i><i></i></span>' : esc(it.a).replace(/\n/g, '<br>');
      return '<div class="exp-qa"><div class="q">你问：' + esc(it.q) + '</div><div class="a">' + a + '</div></div>';
    }).join('');
  }

  function askExplainFollowup(q) {
    var ex = state.explain;
    if (!ex || ex.busy) return;
    if (!llmConfigured() || !ex.msgs || !ex.llmText) {
      closeSheet();
      switchTab('coach');
      var input = $('#chat-input');
      input.value = q;
      autoGrow();
      input.focus();
      toast('已在教练页填好问题');
      return;
    }
    ex.busy = true;
    ex.error = '';
    ex.asked.push({ q: q, a: '', typing: true });
    ex.msgs.push({ role: 'user', content: q });
    renderExplainQA();
    renderExplainFollow();
    var ctrl = new AbortController();
    ex.abort = ctrl;
    var self = ex;
    Coach.streamChat(state.settings.llm, ex.msgs, {
      signal: ctrl.signal, maxTokens: 500,
      onDelta: function (d) {
        if (self !== state.explain) return;
        var last = self.asked[self.asked.length - 1];
        if (!last) return;
        last.a += d;
        renderExplainQA();
      }
    }).then(function (full) {
      if (self !== state.explain) return;
      self.busy = false;
      var last = self.asked[self.asked.length - 1];
      last.a = full || last.a;
      last.typing = false;
      self.msgs.push({ role: 'assistant', content: last.a });
      renderExplainQA();
      renderExplainFollow();
    }).catch(function (err) {
      if (self !== state.explain) return;
      self.busy = false;
      if (err && err.name === 'AbortError') return;
      var last = self.asked[self.asked.length - 1];
      if (last) { last.a = '没能连上教练：' + ((err && err.message) || '网络错误'); last.typing = false; }
      renderExplainQA();
      renderExplainFollow();
    });
  }

  /* ---------------- 结果与复盘 ---------------- */
  function showResult() {
    var g = state.game;
    if (!g) return;
    var won = g.result === 'win';
    var resigned = g.result === 'resign';
    var isKata = g.size === 19;
    var title = resigned ? '已认输' : won ? '你赢了' : '惜败';
    var sub = resigned ? '这盘先放下，下次再来。' : (g.scoreText ? g.scoreText + (isKata ? ' · KataGo 估算' : ' · 本地 AI 估算') : '');
    var html =
      '<div class="res-hero' + (won ? ' win' : '') + '"><b>' + title + '</b><small>' + esc(sub) + '</small></div>' +
      '<div class="result-grid">' +
      '<div class="result-cell"><b>' + g.size + ' 路</b><small>棋盘</small></div>' +
      '<div class="result-cell"><b>' + g.moves.length + '</b><small>手数</small></div>' +
      '<div class="result-cell"><b>' + esc(g.scoreText || (resigned ? '认输' : '—')) + '</b><small>结果</small></div>' +
      '</div>' +
      '<div class="dialog-text">数子按中国规则（子空皆地，黑贴 7.5 目）。' + (isKata
        ? '19 路对手是电脑上的 KataGo（人类棋风），复盘曲线来自 KataGo 逐手分析；重点看复盘里有没有能改的地方。'
        : '本地 AI 很弱，赢了也别太当回事，重点看复盘里有没有能改的地方。') + '</div>' +
      '<div class="dialog-actions"><button class="big-btn primary" data-act="result-again">再来一局</button><button class="big-btn ghost" data-act="result-review">复盘这盘</button></div>' +
      '<div class="dialog-actions" style="margin-top:8px">' +
      (llmConfigured() ? '<button class="big-btn ghost" data-act="result-ask">问 AI 教练</button>' : '') +
      '<button class="big-btn ghost" data-act="close">关闭</button></div>';
    openSheet(html);
  }

  /* ---------------- 复盘：逐手胜率曲线 ---------------- */
  function startReviewCurve(game) {
    var token = ++state.reviewCurveToken;
    var N = game.moves.length;
    var cv = state.reviewCurve = {
      gameId: game.id, status: 'loading', source: game.size === 19 ? 'katago' : 'local',
      points: [], data: null, error: '', note: '', total: N
    };
    refreshReviewCurve();
    if (game.size === 19) {
      if (!Bridge.isReady()) {
        cv.status = 'unavailable';
        cv.error = '连上电脑上的 KataGo 后，可以看这盘的逐手胜率曲线';
        refreshReviewCurve();
        return;
      }
      cv.note = 'KataGo 正在逐手分析…';
      refreshReviewCurve();
      Bridge.review(game.size, game.komi, game.moves, { visits: 60, maxPoints: 110 }).then(function (res) {
        if (token !== state.reviewCurveToken) return;
        cv.points = (res && res.points) || [];
        cv.data = ReviewCurve.analyze(game, cv.points);
        cv.status = 'ready';
        cv.note = 'KataGo 逐手分析 · 共 ' + N + ' 手';
        refreshReviewCurve();
        if (state.review && state.review.game === game) reviewAt(state.review.step);
      }).catch(function (err) {
        if (token !== state.reviewCurveToken) return;
        cv.status = 'error';
        cv.error = '曲线分析失败：' + ((err && err.message) || '电脑引擎没响应');
        refreshReviewCurve();
      });
      return;
    }
    // 9 / 13 路：本地 MCTS 逐手估算，离线可用
    var per = Math.max(28, Math.min(75, Math.round((N <= 40 ? 3600 : 5200) / (N + 1))));
    cv.note = '本地逐手估算… 0/' + (N + 1);
    refreshReviewCurve();
    var i = 0, collected = [];
    function nextPos() {
      if (token !== state.reviewCurveToken) return;
      if (i > N) {
        cv.points = collected;
        cv.data = ReviewCurve.analyze(game, collected);
        cv.status = 'ready';
        cv.note = '本地 AI 逐手估算 · 共 ' + N + ' 手';
        refreshReviewCurve();
        if (state.review && state.review.game === game) reviewAt(state.review.step);
        return;
      }
      var b = replayBoard(game, i);
      var color = i % 2 === 0 ? BLACK : WHITE;
      Engine.search(game.size, b.grid, color, { timeMs: per, komi: game.komi }).then(function (res) {
        if (token !== state.reviewCurveToken) return;
        var pt = { step: i, winrate: res && typeof res.rootWinrate === 'number' ? res.rootWinrate : 0.5, scoreLead: null, best: '' };
        if (res && res.move != null && res.move >= 0) pt.best = Coach.coordLabel(game.size, res.move % game.size, (res.move / game.size) | 0);
        collected.push(pt);
        i++;
        cv.points = collected;
        cv.note = '本地逐手估算… ' + i + '/' + (N + 1);
        refreshReviewCurve();
        setTimeout(nextPos, 0);
      });
    }
    nextPos();
  }

  function refreshReviewCurve() {
    var cv = state.reviewCurve;
    var r = state.review;
    var canvas = $('#review-chart');
    if (!canvas || !cv || !r) return;
    var step = r.step, total = r.game.moves.length;
    var ready = cv.status === 'ready' && cv.points && cv.points.length;
    ReviewCurve.draw(canvas, cv.points || [], cv.data || null, {
      step: step, total: total,
      emptyText: cv.status === 'unavailable' ? '连上电脑引擎后显示曲线' : (cv.status === 'error' ? '曲线分析失败' : '正在准备胜率曲线…')
    });
    var note = $('#review-chart-note');
    if (note) note.textContent = cv.status === 'loading' ? (cv.note || '逐手分析中…') : (ready ? (cv.note || '') : '');
    var box = $('#review-insights');
    if (!box) return;
    if (cv.status === 'loading') {
      box.innerHTML = '<span class="rci-note">' + esc(cv.note || '逐手分析中…') + '</span>';
      return;
    }
    if (cv.status === 'unavailable' || cv.status === 'error') {
      box.innerHTML = '<span class="rci-note">' + esc(cv.error || '暂时看不了曲线') + '</span>' +
        (cv.status === 'error' ? ' <button class="rci retry" data-act="curve-retry">重试</button>' : '');
      return;
    }
    if (!ready || !cv.data) { box.innerHTML = ''; return; }
    var html = '';
    cv.data.mistakes.slice(0, 3).forEach(function (s) {
      html += '<button class="rci ' + s.cls + (s.step === step ? ' on' : '') + '" data-step="' + s.step + '">' +
        (s.cls === 'bad' ? '失误' : '小失') + ' · 第 ' + s.step + ' 手 ' + esc(s.moveLabel) + ' ' + ReviewCurve.deltaText(s.delta) + '</button>';
    });
    cv.data.goods.slice(0, 2).forEach(function (s) {
      html += '<button class="rci good' + (s.step === step ? ' on' : '') + '" data-step="' + s.step + '">好手 · 第 ' + s.step + ' 手 ' + esc(s.moveLabel) + ' ' + ReviewCurve.deltaText(s.delta) + '</button>';
    });
    if (cv.data.mistakes.length > 3) html += '<span class="rci-note">另有 ' + (cv.data.mistakes.length - 3) + ' 处波动未列出</span>';
    if (!html) html = '<span class="rci-note">这盘没有明显的胜率波动（单步变化都在 6% 以内）</span>';
    box.innerHTML = html;
  }

  function reviewMetaExtra(step) {
    var cv = state.reviewCurve;
    if (!cv || cv.status !== 'ready' || !cv.data || !state.review) return '';
    var g = state.review.game;
    var pt = cv.data.byPoint[step];
    if (!pt) return '';
    var src = cv.source === 'katago' ? 'KataGo 分析' : '本地 AI 估算';
    if (step === 0) return '<br>黑棋胜率 <b>' + ReviewCurve.pct(pt.winrate) + '</b>（' + src + '）';
    var info = cv.data.byStep[step];
    if (!info) return '';
    var out = '<br>黑棋胜率 <b>' + ReviewCurve.pct(pt.winrate) + '</b>（' + src + '）';
    if (info.delta != null) {
      out += ' · ' + (info.mover === 2 ? '白方' : '黑方') + '胜率 <b>' + ReviewCurve.deltaText(info.delta) + '</b>';
      if (info.cls) out += '（' + ReviewCurve.label[info.cls] + '）';
    }
    var actual = g.moves[step - 1] || {};
    var actualLabel = actual.pass || actual.x < 0 ? '停一手' : Coach.coordLabel(g.size, actual.x, actual.y);
    if (info.recommended && info.recommended !== actualLabel && (info.cls === 'bad' || info.cls === 'warn')) {
      out += '<br>AI 更推荐 <b>' + esc(info.recommended) + '</b>（上一局面的首选）';
    }
    return out;
  }

  function openReview(game) {
    if (!game || !game.moves || !game.moves.length) { toast('这盘还没有落子'); return; }
    closeSheet();
    state.reviewAnalysis = null;
    state.reviewCurve = null;
    state.review = { game: game, step: game.moves.length, asked: '' };
    var badge = resultBadge(game);
    var dateText = game.source === 'import' && game.date ? game.date : fmtWhen(game.startedAt);
    var names = game.source === 'import' ? ' · ' + (game.blackName || '黑') + ' vs ' + (game.whiteName || '白') : '';
    $('#review-title').textContent = game.size + ' 路 · ' + badge.text + names;
    $('#review-sub').textContent = dateText + ' · 共 ' + game.moves.length + ' 手';
    var range = $('#review-range');
    range.min = 0; range.max = game.moves.length; range.value = game.moves.length;
    $('#review').classList.add('open');
    $('#review').setAttribute('aria-hidden', 'false');
    requestAnimationFrame(function () {
      reviewView.resize();
      reviewAt(game.moves.length);
      startReviewCurve(game);
    });
  }
  function closeReview() {
    state.reviewCurveToken++;
    $('#review').classList.remove('open');
    $('#review').setAttribute('aria-hidden', 'true');
    state.review = null;
  }
  function reviewAt(step) {
    var r = state.review;
    if (!r) return;
    var g = r.game;
    step = Math.max(0, Math.min(g.moves.length, step | 0));
    r.step = step;
    r.board = replayBoard(g, step);
    reviewView.size = g.size;
    reviewView.board = r.board;
    reviewView.showCoords = !!state.settings.showCoords;
    reviewView.lastMove = step > 0 ? g.moves[step - 1] : null;
    reviewView.marks = [];
    reviewView.ghost = null;
    reviewView.draw();
    state.reviewAnalysis = null;
    $('#review-step').textContent = step === 0 ? '开局' : '第 ' + step + ' 手';
    $('#review-range').value = step;
    $('#review-first').disabled = step <= 0;
    $('#review-prev').disabled = step <= 0;
    $('#review-next').disabled = step >= g.moves.length;
    $('#review-last').disabled = step >= g.moves.length;
    var meta = '';
    if (step === 0) {
      meta = '<b>开局</b> · 黑先' + (g.komi != null ? ' · 贴 ' + g.komi + ' 目' : '');
    } else {
      var m = g.moves[step - 1];
      meta = '<b>第 ' + step + ' 手</b> · ' + esc(moveText(g.size, m));
      if (m.captured) meta += ' · 提 ' + m.captured + ' 子';
      if (step === g.moves.length) {
        var sc = scoreOf(g);
        if (sc) meta += '<br>结果：<b>' + esc(sc) + '</b>';
        if (g.result === 'imported' && g.sgfResult) meta += '（棋谱记录）';
      }
    }
    $('#review-meta').innerHTML = meta + reviewMetaExtra(step);
    refreshReviewCurve();
    var askBtn = $('#review-ask');
    askBtn.textContent = g.source === 'import' || g.result === 'unfinished' ? '问教练这盘棋' : '问教练复盘';
  }
  function reviewAsk() {
    var r = state.review;
    if (!r) return;
    var g = r.game, step = r.step;
    state.coachCtx = { mode: 'review', game: g, step: step };
    var q;
    if (g.result === 'imported') {
      q = '帮我看看这盘棋（' + g.size + ' 路，导入的棋谱，共 ' + g.moves.length + ' 手）：关键处在哪里？这是业余 10~15 级能学到的什么？';
    } else {
      q = '帮我复盘这盘棋（' + g.size + ' 路，共 ' + g.moves.length + ' 手，' + (scoreOf(g) || '未下完') + '，现在停在' + (step === 0 ? '开局' : '第 ' + step + ' 手') + '）：我哪里下得不好？先说一个最值得改的重点。';
    }
    closeReview();
    switchTab('coach');
    if (llmConfigured()) {
      if (g.size === 19 && Bridge.isReady() && step > 0) {
        toast('正在让电脑引擎看这盘棋…');
        Bridge.analyze(g.size, g.komi, g.moves.slice(0, step), 400).then(function (res) {
          state.reviewAnalysis = Bridge.toAnalysis(res);
          sendChat(q);
        }).catch(function () {
          state.reviewAnalysis = null;
          sendChat(q);
        });
      } else {
        sendChat(q);
      }
    } else {
      var input = $('#chat-input');
      input.value = q;
      autoGrow();
      input.focus();
      toast('配置 AI 教练后就能问复盘');
      openApiSheet('要问复盘，先配置一个模型和 Key（DeepSeek 最便宜，也够用）。');
    }
  }
  function reviewExport() {
    var r = state.review;
    if (!r) return;
    var g = r.game;
    if (g.source === 'import') {
      // 导入的棋谱没有原始 SGF，直接从局面重新写一份
      var tmp = { size: g.size, komi: g.komi, moves: g.moves, humanColor: g.humanColor || 1, result: '', startedAt: g.startedAt, score: g.score };
      if (download('weiqi-' + g.size + '-' + g.moves.length + '.sgf', Sgf.write(tmp))) toast('已导出 SGF');
      return;
    }
    if (download('weiqi-' + g.size + '-' + g.moves.length + '.sgf', Sgf.write(g))) toast('已导出 SGF');
  }
  function reviewDelete() {
    var r = state.review;
    if (!r) return;
    var g = r.game;
    confirmSheet({
      title: '删除这盘棋？',
      text: '删除后无法恢复，建议先「导出」SGF 留一份。',
      okLabel: '删除', danger: true,
      onOk: function () {
        Store.removeGame(g.id);
        if (state.game && state.game.id === g.id) {
          Store.clearCurrent();
          state.game = null;
          state.board = null;
          closeReview();
          newGame(state.settings.lastSize, state.settings.lastColor);
          switchTab('game');
        } else {
          closeReview();
        }
        renderHistory();
        renderSettings();
        toast('已删除');
      }
    });
  }

  /* ---------------- 记录页 ---------------- */
  function renderHistory() {
    var cur = Store.getCurrent();
    var resume = $('#resume-card');
    if (resume) {
      if (cur && cur.moves && cur.moves.length) {
        resume.hidden = false;
        $('#resume-title').textContent = cur.size + ' 路 · 第 ' + cur.moves.length + ' 手';
        $('#resume-sub').textContent = fmtWhen(cur.startedAt) + ' · 点击继续这盘棋';
      } else {
        resume.hidden = true;
      }
    }
    var games = Store.listGames();
    var list = $('#history-list');
    var empty = $('#history-empty');
    if (!list) return;
    if (!games.length) {
      list.innerHTML = '';
      if (empty) empty.hidden = false;
      return;
    }
    if (empty) empty.hidden = true;
    list.innerHTML = games.map(function (g) {
      var b = resultBadge(g);
      var title, sub;
      if (g.source === 'import') {
        title = g.size + ' 路 · 导入棋谱';
        sub = (g.date || fmtWhen(g.startedAt)) + ' · ' + (g.blackName || '黑') + ' vs ' + (g.whiteName || '白') + ' · 共 ' + g.moves.length + ' 手';
      } else {
        title = g.size + ' 路 · ' + (g.size === 19 ? '电脑 KataGo' : '本地 AI');
        sub = fmtWhen(g.startedAt) + ' · 共 ' + g.moves.length + ' 手';
      }
      var foot = g.result === 'unfinished'
        ? '<span>还没下完</span><span class="go" data-act="resume-id" data-id="' + esc(g.id) + '">继续对弈 →</span>'
        : '<span>点击查看复盘</span><span class="go">复盘 →</span>';
      return '<div class="game-card" data-act="review-id" data-id="' + esc(g.id) + '">' +
        '<div class="game-top"><span class="g-badge ' + b.cls + '">' + b.text + '</span>' +
        '<div class="game-title"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></div>' +
        '<span class="game-score">' + esc(scoreOf(g) || '—') + '</span></div>' +
        '<div class="game-foot">' + foot + '</div></div>';
    }).join('');
  }

  function importSgfFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var p = Sgf.parse(String(reader.result || ''));
        if (p.size !== 9 && p.size !== 13 && p.size !== 19) { toast('只支持 9 / 13 / 19 路的棋谱'); return; }
        var game = {
          id: uid(),
          size: p.size,
          komi: p.komi,
          humanColor: 1,
          aiColor: 2,
          moves: p.moves.map(function (m) { return { x: m.x, y: m.y, c: m.c, pass: m.pass ? 1 : 0, captured: 0 }; }),
          result: 'imported',
          score: null,
          scoreText: '',
          sgfResult: p.result || '',
          source: 'import',
          blackName: p.blackName,
          whiteName: p.whiteName,
          date: p.date,
          startedAt: Date.now(),
          endedAt: Date.now()
        };
        Store.removeGame(game.id);
        Store.addGame(game);
        renderHistory();
        toast('已导入棋谱（' + p.size + ' 路 · ' + p.moves.length + ' 手）');
        openReview(game);
      } catch (e) {
        toast('导入失败：' + ((e && e.message) || '文件格式不对'));
      }
    };
    reader.onerror = function () { toast('读取文件失败'); };
    reader.readAsText(file);
  }

  /* ---------------- 教练页 ---------------- */
  function loadChat() {
    try {
      var raw = localStorage.getItem(CHAT_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      state.chat = Array.isArray(arr) ? arr.filter(function (m) { return m && (m.role === 'user' || m.role === 'ai') && typeof m.text === 'string'; }) : [];
    } catch (e) { state.chat = []; }
  }
  function saveChat() {
    try {
      localStorage.setItem(CHAT_KEY, JSON.stringify(state.chat.filter(function (m) { return !m.typing && m.text; }).slice(-60)));
    } catch (e) {}
  }
  function renderChatNotice() {
    var el = $('#coach-notice');
    if (!el) return;
    if (llmConfigured()) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = '<span>还没有配置 AI 教练，现在只能看本地讲解。</span><button data-act="open-api">去配置 →</button>';
  }
  function renderChatChips() {
    var box = $('#chat-chips');
    if (!box) return;
    var qs = ['这步为什么？', '下一步该下哪？', '帮我看看这盘棋的问题', '讲个吃子技巧'];
    box.innerHTML = qs.map(function (q) {
      return '<button data-act="chip" data-q="' + esc(q) + '">' + esc(q) + '</button>';
    }).join('');
  }
  function renderChat() {
    var list = $('#chat-list');
    if (!list) return;
    if (!state.chat.length) {
      list.innerHTML = '<div class="chat-empty"><p>关于这盘棋，有什么想问的都可以说。</p><b>它会先说结论，再讲原因。</b>' +
        '<div class="examples"><span>· 这一步为什么推荐下这里？</span><span>· 我现在该补哪块棋？</span><span>· 帮我复盘刚才哪里下亏了</span></div></div>';
      return;
    }
    list.innerHTML = state.chat.map(function (m) {
      var cls = m.role === 'user' ? 'user' : 'ai';
      var body;
      if (m.typing) body = '<span class="dots"><i></i><i></i><i></i></span>';
      else body = esc(m.text).replace(/\n/g, '<br>') + (m.streaming ? '<span class="cursor"></span>' : '');
      return '<div class="msg ' + cls + '"><div class="bubble' + (m.typing ? ' typing' : '') + '">' + body + '</div></div>';
    }).join('');
  }
  function scrollChat() {
    var sc = $('#chat-scroll');
    if (sc) sc.scrollTop = sc.scrollHeight;
  }
  function updateSendBtn() {
    var btn = $('#btn-send');
    if (btn) btn.disabled = state.chatStreaming;
  }
  function autoGrow() {
    var ta = $('#chat-input');
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(96, ta.scrollHeight || 22) + 'px';
  }
  function buildCtx() {
    var g = state.game;
    var cc = state.coachCtx;
    if (cc && cc.mode === 'review') {
      var rg = cc.game;
      var step = Math.min(cc.step, rg.moves.length);
    var rb = replayBoard(rg, step);
    var last = step > 0 ? rg.moves[step - 1] : null;
    var cv = state.reviewCurve;
    var curveText = '';
    if (cv && cv.status === 'ready' && cv.points && cv.points.length && cv.gameId === rg.id) {
      curveText = ReviewCurve.summary(rg, cv.points, cv.source === 'katago' ? '电脑 KataGo' : '本地 AI（粗略）');
    }
    return {
      mode: 'review', size: rg.size, komi: rg.komi, board: rb, humanColor: rg.humanColor || 1,
      moves: rg.moves.slice(0, step), moveNo: step,
      lastMove: last ? moveText(rg.size, last) : null,
      over: step >= rg.moves.length,
      turn: step % 2 === 0 ? 1 : 2,
      engine: rg.size === 19 ? 'katago' : 'local',
      aiRankLabel: rg.size === 19 ? rankLabel(rg.rank || state.settings.aiRank19) + '（KataGo 人类棋风档位）' : '',
      analysis: state.reviewAnalysis || null,
      curveText: curveText
    };
  }
  if (!g) return null;
  var lm = g.moves.length ? g.moves[g.moves.length - 1] : null;
  var is19 = g.size === 19;
  return {
    mode: 'game', size: g.size, komi: g.komi, board: state.board, humanColor: g.humanColor,
    moves: g.moves, moveNo: g.moves.length,
    lastMove: lm ? moveText(g.size, lm) : null,
    over: !!g.result, turn: turn(),
    engine: is19 ? 'katago' : 'local',
    aiRankLabel: is19 ? rankLabel(g.rank || state.settings.aiRank19) + '（KataGo 人类棋风档位）' : '',
    analysis: state.analysis
  };
}

  function sendChat(text) {
    text = String(text || '').trim();
    if (!text) return;
    if (state.chatStreaming) { toast('教练还在回答，稍等一下'); return; }
    if (!llmConfigured()) {
      openApiSheet('要问 AI 教练，先配置一个模型和 Key。DeepSeek 最便宜；也可以在电脑上跑 Ollama。');
      return;
    }
    var ctx = buildCtx();
    if (!ctx) { toast('还没有对局可以聊'); return; }
    var input = $('#chat-input');
    if (input) { input.value = ''; autoGrow(); }

    var userMsg = { role: 'user', text: text };
    state.chat.push(userMsg);
    var aiMsg = { role: 'ai', text: '', typing: true, streaming: true };
    state.chat.push(aiMsg);
    state.chatStreaming = true;
    updateSendBtn();
    renderChat();
    scrollChat();

    var prior = state.chat.slice(0, -2).slice(-10).map(function (m) {
      return { role: m.role === 'user' ? 'user' : 'assistant', content: m.text };
    });
    var messages = [{ role: 'system', content: Coach.systemPrompt(ctx) }].concat(prior, [{ role: 'user', content: text }]);
    var ctrl = new AbortController();
    state.chatAbort = ctrl;
    var self = aiMsg;
    Coach.streamChat(state.settings.llm, messages, {
      signal: ctrl.signal, maxTokens: 700,
      onDelta: function (d) {
        self.text += d;
        if (state.chat[state.chat.length - 1] === self) {
          renderChat();
          scrollChat();
        }
      }
    }).then(function (full) {
      state.chatStreaming = false;
      state.chatAbort = null;
      self.typing = false;
      self.streaming = false;
      self.text = full || self.text;
      saveChat();
      renderChat();
      updateSendBtn();
      scrollChat();
    }).catch(function (err) {
      state.chatStreaming = false;
      state.chatAbort = null;
      self.typing = false;
      self.streaming = false;
      if (err && err.name === 'AbortError') {
        if (!self.text) {
          var idx = state.chat.indexOf(self);
          if (idx >= 0) state.chat.splice(idx, 1);
        }
      } else {
        self.text = self.text ? self.text + '\n\n（中途断了：' + ((err && err.message) || '网络错误') + '）' : '没能连上教练：' + ((err && err.message) || '网络错误') + '\n\n点右上角「我的 → 模型与 Key」检查配置，或稍后再试。';
      }
      saveChat();
      renderChat();
      updateSendBtn();
      scrollChat();
    });
  }

  function switchTab(name) {
    state.tab = name;
    $$('.view').forEach(function (v) { v.classList.toggle('is-active', v.id === 'view-' + name); });
    $$('#tabbar .tab').forEach(function (t) { t.classList.toggle('is-active', t.dataset.tab === name); });
    var views = $('#views');
    if (views) views.scrollTop = 0;
    if (name === 'game') {
      requestAnimationFrame(function () { view.resize(); });
    } else if (name === 'history') {
      renderHistory();
    } else if (name === 'coach') {
      renderChatNotice();
      renderChatChips();
      renderChat();
      scrollChat();
    } else if (name === 'me') {
      renderSettings();
    }
  }

  /* ---------------- 我的页 ---------------- */
  function renderSettings() {
    var s = state.settings;
    var st = Store.stats();
    $('#st-total').textContent = st.total;
    $('#st-wins').textContent = st.wins;
    $('#st-losses').textContent = st.losses;
    $('#st-rate').textContent = st.total ? st.winRate + '%' : '—';
    var llm = llmConfigured();
    $('#api-sub').textContent = llm ? llmLabel() : '未配置 · 只能看本地讲解';
    $('#api-val').textContent = llm ? '已配置' : '未配置';
    $('#api-val').classList.toggle('off', !llm);
    $$('#seg-speed button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === s.aiSpeed); });
    $('#sw-confirm').setAttribute('aria-checked', s.confirmMove ? 'true' : 'false');
    $('#sw-sound').setAttribute('aria-checked', s.sound ? 'true' : 'false');
    $('#sw-coords').setAttribute('aria-checked', s.showCoords ? 'true' : 'false');
    var standalone = false;
    try { standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; } catch (e) {}
    var inst = $('#install-sub');
    if (inst) {
      if (standalone) inst.textContent = '已安装：正在以 App 模式运行';
      else if (state.installPrompt) inst.textContent = '点击安装到桌面';
      else inst.textContent = '添加到主屏幕，像 App 一样打开';
    }
    var bval = $('#bridge-val'), bsub = $('#bridge-sub');
    if (bval && bsub) {
      var bs = Bridge.status;
      var hosted = !!window.__WEIQI_BRIDGE__;
      if (bs.host && bs.ready) {
        bval.textContent = '已连接';
        bval.classList.remove('off');
        bsub.textContent = 'KataGo 19 路' + (bs.human ? ' · 人类棋风' : ' · 基础模型') + (hosted ? ' · 点这里看连接方法' : ' · 点这里改地址');
      } else if (bs.host) {
        bval.textContent = '启动中';
        bval.classList.add('off');
        bsub.textContent = bs.error ? '引擎出错：' + bs.error : '电脑引擎正在启动…';
      } else {
        bval.textContent = '未连接';
        bval.classList.add('off');
        if (hosted) bsub.textContent = '19 路需要电脑上的 KataGo，点这里看步骤';
        else if (state.settings.bridge && state.settings.bridge.url) bsub.textContent = bs.authError ? '令牌不对，点这里改地址' : '连不上电脑引擎，点这里改地址或看步骤';
        else bsub.textContent = isApk() ? '19 路需要电脑上的 KataGo，点这里填地址' : '19 路需要电脑上的 KataGo，点这里看步骤';
      }
    }
    if (isApk()) { var ri = $('#row-install'); if (ri) ri.style.display = 'none'; }
  }

  function refreshAll() {
    renderGame();
    renderChatNotice();
    renderSettings();
    if (state.tab === 'history') renderHistory();
  }

  /* ---------------- 事件绑定 ---------------- */
  function bindEvents() {
    // 底部 tab
    $('#tabbar').addEventListener('click', function (e) {
      var t = e.target.closest('.tab');
      if (t) switchTab(t.dataset.tab);
    });
    // 顶栏菜单
    $('#btn-menu').addEventListener('click', openMoreSheet);

    // 棋盘
    view = new BoardView($('#board'));
    view.onPoint = onBoardPoint;
    reviewView = new BoardView($('#review-board'));
    reviewView.onPoint = null;

    // 棋盘上的确认条（事件委托）
    $('.board-shell').addEventListener('click', function (e) {
      var el = e.target.closest('[data-act]');
      if (!el) return;
      if (el.dataset.act === 'confirm-yes') commitPending();
      else if (el.dataset.act === 'confirm-no') { cancelPending(); toast('已取消'); }
    });

    // 对弈页按钮
    $('#btn-hint').addEventListener('click', requestHint);
    $('#btn-explain').addEventListener('click', showExplain);
    $('#btn-undo').addEventListener('click', undo);
    $('#btn-ask').addEventListener('click', function () { askFromGame(); });
    $('#btn-more2').addEventListener('click', openMoreSheet);

    // 教练页
    $('#btn-send').addEventListener('click', function () { sendChat($('#chat-input').value); });
    $('#chat-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendChat(this.value);
      }
    });
    $('#chat-input').addEventListener('input', autoGrow);
    $('#btn-coach-clear').addEventListener('click', function () {
      if (state.chatAbort) { try { state.chatAbort.abort(); } catch (e) {} }
      state.chatStreaming = false;
      state.chat = [];
      state.chatAbort = null;
      saveChat();
      updateSendBtn();
      renderChat();
      toast('已清空对话');
    });

    // 我的页
    $('#row-api').addEventListener('click', function () { openApiSheet(); });
    var rowBridge = $('#row-bridge');
    if (rowBridge) rowBridge.addEventListener('click', openBridgeSheet);
    $('#seg-speed').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-v]');
      if (!b) return;
      state.settings.aiSpeed = b.dataset.v;
      Store.saveSettings(state.settings);
      renderSettings();
      toast('AI 速度：' + b.textContent);
    });
    bindSwitch('#sw-confirm', 'confirmMove', function (v) {
      state.settings.confirmMove = v;
      if (!v) cancelPending();
      if (v && state.game && !state.game.result) toast('已开启：第一次点棋盘出虚影，再点一次才落子');
    });
    bindSwitch('#sw-sound', 'sound', function (v) {
      state.settings.sound = v;
      if (v) playClick();
    });
    bindSwitch('#sw-coords', 'showCoords', function (v) {
      state.settings.showCoords = v;
      view.showCoords = v;
      view.draw();
    });
    $('#row-install').addEventListener('click', onInstallClick);
    $('#row-about').addEventListener('click', openAboutSheet);
    $('#row-clear').addEventListener('click', function () {
      confirmSheet({
        title: '清空记录与当前对局？',
        text: '会删掉所有棋谱、未下完的对局和教练对话，<b>不影响设置和 API Key</b>。此操作不能撤销。',
        okLabel: '清空', danger: true,
        onOk: function () {
          Store.clearAll();
          try { localStorage.removeItem(CHAT_KEY); } catch (e) {}
          state.chat = [];
          state.coachCtx = null;
          saveChat();
          newGame(state.settings.lastSize, state.settings.lastColor);
          switchTab('game');
          renderHistory();
          renderSettings();
          renderChat();
          toast('已清空');
        }
      });
    });

    // 记录页
    $('#resume-card').addEventListener('click', function () {
      var cur = Store.getCurrent();
      if (cur && cur.moves && cur.moves.length) {
        restoreGame(cur);
        switchTab('game');
        toast('已继续这盘棋');
      }
    });
    $('#history-list').addEventListener('click', function (e) {
      var resume = e.target.closest('[data-act="resume-id"]');
      if (resume) { e.stopPropagation(); resumeFromHistory(resume.dataset.id); return; }
      var card = e.target.closest('.game-card');
      if (card && card.dataset.id) {
        var g = Store.getGame(card.dataset.id);
        if (g) openReview(g);
      }
    });
    $('#btn-import').addEventListener('click', function () {
      var input = $('#sgf-file');
      if (!input) {
        input = document.createElement('input');
        input.type = 'file';
        input.id = 'sgf-file';
        input.accept = '.sgf,application/x-go-sgf,text/plain';
        input.style.display = 'none';
        document.body.appendChild(input);
        input.addEventListener('change', function () {
          if (input.files && input.files[0]) importSgfFile(input.files[0]);
          input.value = '';
        });
      }
      input.click();
    });

    // 复盘层
    $('#review-close').addEventListener('click', closeReview);
    $('#review-first').addEventListener('click', function () { if (state.review) reviewAt(0); });
    $('#review-prev').addEventListener('click', function () { if (state.review) reviewAt(state.review.step - 1); });
    $('#review-next').addEventListener('click', function () { if (state.review) reviewAt(state.review.step + 1); });
    $('#review-last').addEventListener('click', function () { if (state.review) reviewAt(state.review.game.moves.length); });
    $('#review-range').addEventListener('input', function () { if (state.review) reviewAt(+this.value); });
    $('#review-ask').addEventListener('click', reviewAsk);
    $('#review-export').addEventListener('click', reviewExport);
    $('#review-delete').addEventListener('click', reviewDelete);
    $('#review-insights').addEventListener('click', function (e) {
      var retry = e.target.closest('[data-act="curve-retry"]');
      if (retry) {
        if (state.review && state.review.game) startReviewCurve(state.review.game);
        return;
      }
      var chip = e.target.closest('[data-step]');
      if (chip && state.review) reviewAt(+chip.dataset.step);
    });
    $('#review-chart').addEventListener('click', function (e) {
      if (!state.review) return;
      var step = ReviewCurve.stepFromEvent(this, e.clientX, state.review.game.moves.length);
      reviewAt(step);
    });
    window.addEventListener('resize', function () {
      if (state.review && state.reviewCurve) refreshReviewCurve();
    });

    // 弹层内事件委托
    $('#sheet-body').addEventListener('click', onSheetClick);
    // 教练卡、教练页提示条、快捷问题共用同一套 data-act 处理
    $('#coach-body').addEventListener('click', onSheetClick);
    $('#chat-chips').addEventListener('click', onSheetClick);
    $('#coach-notice').addEventListener('click', onSheetClick);
    $('#scrim').addEventListener('click', closeSheet);

    // 键盘
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if ($('#review').classList.contains('open')) closeReview();
        else if ($('#sheet').classList.contains('open')) closeSheet();
      }
    });

    // PWA
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      state.installPrompt = e;
      renderSettings();
    });
    window.addEventListener('appinstalled', function () {
      state.installPrompt = null;
      renderSettings();
      toast('已安装到主屏幕');
    });
    if ('serviceWorker' in navigator && !isApk() && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      });
    }
  }

  function bindSwitch(sel, key, cb) {
    $(sel).addEventListener('click', function () {
      var v = !state.settings[key];
      state.settings[key] = v;
      Store.saveSettings(state.settings);
      renderSettings();
      cb(v);
    });
  }

  function askFromGame() {
    var g = state.game;
    if (!g) return;
    state.coachCtx = null;
    switchTab('coach');
    var q;
    if (g.result) {
      q = '帮我复盘这盘棋（' + g.size + ' 路，共 ' + g.moves.length + ' 手，' + (scoreOf(g) || '已结束') + '）：我哪里下得不好？先说一个最值得改的重点。';
    } else {
      q = '帮我看一下现在这盘棋：轮到我（执' + (g.humanColor === 1 ? '黑' : '白') + '）下了，我该下哪里？为什么？';
    }
    if (!llmConfigured()) {
      var input = $('#chat-input');
      input.value = q;
      autoGrow();
      input.focus();
      toast('配置 AI 教练后就能问了');
      openApiSheet('问 AI 教练需要先配置一个模型和 Key。DeepSeek 最便宜；也可以在电脑上跑 Ollama。');
      return;
    }
    sendChat(q);
  }

  function onInstallClick() {
    var standalone = false;
    try { standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; } catch (e) {}
    if (standalone) { toast('已经在主屏幕运行了'); return; }
    if (state.installPrompt) {
      state.installPrompt.prompt();
      state.installPrompt.userChoice.then(function (r) {
        state.installPrompt = null;
        renderSettings();
        toast(r && r.outcome === 'accepted' ? '正在安装…' : '已取消安装');
      }).catch(function () { state.installPrompt = null; renderSettings(); });
      return;
    }
    openInstallSheet();
  }

  function onSheetClick(e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.dataset.act;
    if (act === 'close') { closeSheet(); return; }
    if (act === 'dialog-ok') {
      var f = state.dialogOk;
      state.dialogOk = null;
      closeSheet();
      if (f) f();
      return;
    }
    if (act === 'locked-size') { openBridgeSheet(); return; }
    if (act === 'open-bridge-config') { openBridgeConfigSheet(); return; }
    if (act === 'pick-size') {
      state.newOpts.size = +el.dataset.v;
      openNewSheet();
      return;
    }
    if (act === 'pick-rank') {
      state.newOpts.rank = el.dataset.v || 'rank_20k';
      openNewSheet();
      return;
    }
    if (act === 'pick-level') {
      state.newOpts.level = LEVEL_LABELS[el.dataset.v] ? el.dataset.v : 'normal';
      openNewSheet();
      return;
    }
    if (act === 'pick-color') {
      state.newOpts.color = +el.dataset.v;
      $$('#sheet-body [data-act="pick-color"]').forEach(function (b) { b.classList.toggle('on', +b.dataset.v === state.newOpts.color); });
      return;
    }
    if (act === 'start-game') { startGameFromSheet(); return; }
    if (act === 'new-game') { openNewSheet(); return; }
    if (act === 'pass') { requestPass(); return; }
    if (act === 'resign') { requestResign(); return; }
    if (act === 'review-current') {
      closeSheet();
      if (state.game && state.game.moves.length) openReview(state.game);
      return;
    }
    if (act === 'export-current') {
      closeSheet();
      if (state.game && state.game.moves.length) {
        if (download('weiqi-' + state.game.size + '-' + state.game.moves.length + '.sgf', Sgf.write(state.game))) toast('已导出 SGF');
      }
      return;
    }
    if (act === 'rules') { openRulesSheet(); return; }
    if (act === 'reload-app') { location.reload(); return; }
    if (act === 'result-again') {
      var g = state.game;
      closeSheet();
      if (g) { newGame(g.size, g.humanColor, g.rank || state.settings.aiRank19, g.level); switchTab('game'); }
      return;
    }
    if (act === 'result-review') {
      closeSheet();
      if (state.game) openReview(state.game);
      return;
    }
    if (act === 'result-ask') {
      closeSheet();
      state.coachCtx = null;
      switchTab('coach');
      askFromGame();
      return;
    }
    if (act === 'hint') { requestHint(); return; }
    if (act === 'explain') { showExplain(); return; }
    if (act === 'pick-cand') {
      state.activeCand = +el.dataset.i || 0;
      if (state.tab !== 'game') switchTab('game');
      applyMarks();
      renderCoach();
      return;
    }
    if (act === 'ask-coach') { askFromGame(); return; }
    if (act === 'open-api') { openApiSheet(); return; }
    if (act === 'exp-retry') { startExplainLLM(); return; }
    if (act === 'ai-retry') { retryAi(); return; }
    if (act === 'curve-retry') {
      if (state.review && state.review.game) startReviewCurve(state.review.game);
      return;
    }
    if (act === 'exp-follow') { askExplainFollowup(el.dataset.q || ''); return; }
    if (act === 'explain-coach') {
      var gg = state.game;
      closeSheet();
      state.coachCtx = null;
      switchTab('coach');
      var input = $('#chat-input');
      input.value = '刚才那步' + (gg && state.cands[state.activeCand] ? ' ' + state.cands[state.activeCand].label : '') + '，我还不太懂。能换个说法再讲一遍吗？';
      autoGrow();
      input.focus();
      if (!llmConfigured()) toast('配置 AI 教练后就能问了');
      return;
    }
    if (act === 'chip') {
      var q = el.dataset.q || '';
      var inp = $('#chat-input');
      if (inp) inp.value = q;
      sendChat(q);
      return;
    }
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    state.settings = Store.getSettings();
    try {
      var qs = new URLSearchParams(location.search);
      var tk = qs.get('t');
      if (tk && tk.length >= 8) {
        if (state.settings.bridge.token !== tk) {
          state.settings.bridge.token = tk;
          Store.saveSettings(state.settings);
        }
        if (window.history && history.replaceState) history.replaceState(null, '', location.pathname);
      }
    } catch (e) {}
    if (state.settings.lastSize !== 9 && state.settings.lastSize !== 13) state.settings.lastSize = 9;
    if (state.settings.lastColor !== 1 && state.settings.lastColor !== 2) state.settings.lastColor = 1;
    if (RANKS.indexOf(state.settings.aiRank19 || 'rank_20k') < 0) state.settings.aiRank19 = 'rank_20k';
    if (!LEVEL_LABELS[state.settings.localLevel]) state.settings.localLevel = 'normal';
    loadChat();
    Engine.init();
    bindEvents();
    Bridge.onChange(function () {
      if (state.game && state.game.size === 19) {
        renderPlayers(); renderEval(); renderCoach();
        // 引擎连上/恢复时，如果正等它应手，自动续下
        if (state.game && state.game.size === 19 && !state.game.result && Bridge.isReady() &&
            !state.thinking && !state.confirmPending && state.aiError && turn() === state.game.aiColor) {
          state.aiError = '';
          renderCoach();
          aiMove();
        }
      }
      renderSettings();
    });
    Bridge.init();
    renderChatChips();
    renderChatNotice();
    renderSettings();
    renderChat();
    updateSendBtn();

    var cur = Store.getCurrent();
    if (cur && cur.moves && cur.moves.length) {
      restoreGame(cur);
    } else {
      newGame(state.settings.lastSize, state.settings.lastColor);
    }
    switchTab('game');
    requestAnimationFrame(function () { view.resize(); });

    window.__weiqi = { state: state, view: view, newGame: newGame, sendChat: sendChat, openReview: openReview, Store: Store, Coach: Coach, Sgf: Sgf, Bridge: Bridge, ReviewCurve: ReviewCurve };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
