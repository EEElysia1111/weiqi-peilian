/*
 * 离线围棋 AI（原型）
 * ------------------------------------------------------------
 * 给 9 路 / 13 路用的轻量 MCTS：手机不开电脑时也能下一盘。
 * 棋力大约业余 10~20 级，远不如 KataGo，定位是「打发时间」。
 * 19 路请开电脑用 KataGo。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GoMcts = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var EMPTY = 0, BLACK = 1, WHITE = 2;
  var NB_CACHE = {};

  function nbFor(n) {
    if (NB_CACHE[n]) return NB_CACHE[n];
    var list = new Array(n * n);
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        var a = [];
        if (x > 0) a.push(y * n + x - 1);
        if (x < n - 1) a.push(y * n + x + 1);
        if (y > 0) a.push((y - 1) * n + x);
        if (y < n - 1) a.push((y + 1) * n + x);
        list[y * n + x] = a;
      }
    }
    NB_CACHE[n] = list;
    return list;
  }

  function FastBoard(size) {
    this.n = size;
    this.N = size * size;
    this.g = new Uint8Array(this.N);
    this.ko = -1;
    this.nb = nbFor(size);
    this.mark = new Int32Array(this.N);
    this.stack = new Int32Array(this.N);
    this.stones = new Int32Array(this.N);
    this.stamp = 0;
    this._cnt = 0;
    this._libs = 0;
    this._seen = new Uint8Array(this.N);
  }

  FastBoard.prototype.clone = function () {
    var b = Object.create(FastBoard.prototype);
    b.n = this.n;
    b.N = this.N;
    b.g = this.g.slice();
    b.ko = this.ko;
    b.nb = this.nb;
    b.mark = new Int32Array(this.N);
    b.stack = new Int32Array(this.N);
    b.stones = new Int32Array(this.N);
    b.stamp = 0;
    b._cnt = 0;
    b._libs = 0;
    b._seen = new Uint8Array(this.N);
    return b;
  };

  FastBoard.prototype.fromGoBoard = function (board) {
    this.g.set(board.grid);
    this.ko = -1;
    return this;
  };

  // 扫描一块棋：_cnt 子数，_libs 气数（可能重复计数，只用于判断 0）
  FastBoard.prototype._scan = function (start) {
    var g = this.g, nb = this.nb, mark = this.mark, st = ++this.stamp;
    var stack = this.stack, stones = this.stones;
    var sp = 0, cnt = 0, libs = 0;
    var color = g[start];
    stack[sp++] = start;
    mark[start] = st;
    while (sp > 0) {
      var p = stack[--sp];
      stones[cnt++] = p;
      var ns = nb[p];
      for (var k = 0; k < ns.length; k++) {
        var q = ns[k];
        if (g[q] === EMPTY) libs++;
        else if (g[q] === color && mark[q] !== st) { mark[q] = st; stack[sp++] = q; }
      }
    }
    this._cnt = cnt;
    this._libs = libs;
  };

  FastBoard.prototype.play = function (i, color) {
    var g = this.g;
    if (i < 0 || i >= this.N || g[i] !== EMPTY || i === this.ko) return false;
    var opp = color === BLACK ? WHITE : BLACK;
    var ns = this.nb[i];
    var captured = 0, capPoint = -1;
    g[i] = color;

    for (var k = 0; k < ns.length; k++) {
      var q = ns[k];
      if (g[q] !== opp) continue;
      this._scan(q);
      if (this._libs === 0) {
        var cnt = this._cnt, st = this.stones;
        for (var s = 0; s < cnt; s++) g[st[s]] = EMPTY;
        captured += cnt;
        if (cnt === 1) capPoint = q;
      }
    }

    this._scan(i);
    if (this._libs === 0) { g[i] = EMPTY; return false; }
    this.ko = (captured === 1 && this._cnt === 1) ? capPoint : -1;
    return true;
  };

  FastBoard.prototype.isEye = function (i, color) {
    var g = this.g, ns = this.nb[i];
    for (var k = 0; k < ns.length; k++) if (g[ns[k]] !== color) return false;
    var n = this.n, x = i % n, y = (i / n) | 0, own = 0, off = 0;
    for (var dy = -1; dy <= 1; dy += 2) {
      for (var dx = -1; dx <= 1; dx += 2) {
        var xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= n || yy >= n) { off++; continue; }
        if (g[yy * n + xx] === color) own++;
      }
    }
    return own + off >= 3;
  };

  FastBoard.prototype.score = function (komi) {
    var g = this.g, N = this.N, n = this.n, nb = this.nb;
    var black = 0, white = 0, i;
    for (i = 0; i < N; i++) { if (g[i] === BLACK) black++; else if (g[i] === WHITE) white++; }
    var seen = this._seen; seen.fill(0);
    var stack = this.stack;
    for (i = 0; i < N; i++) {
      if (g[i] !== EMPTY || seen[i]) continue;
      var sp = 0, cnt = 0, bb = false, ww = false;
      stack[sp++] = i; seen[i] = 1;
      while (sp > 0) {
        var p = stack[--sp]; cnt++;
        var ns = nb[p];
        for (var k = 0; k < ns.length; k++) {
          var q = ns[k];
          if (g[q] === EMPTY) { if (!seen[q]) { seen[q] = 1; stack[sp++] = q; } }
          else if (g[q] === BLACK) bb = true;
          else ww = true;
        }
      }
      if (bb && !ww) black += cnt;
      else if (ww && !bb) white += cnt;
    }
    return black - white - komi;
  };

  /* ---------------- MCTS ---------------- */

  function Node(move, parent, player) {
    this.move = move;
    this.parent = parent;
    this.player = player;
    this.children = [];
    this.visits = 0;
    this.wins = 0;
  }

  function bestChild(node, toMove, c) {
    var best = null, bestV = -1, logN = Math.log(node.visits + 1);
    for (var i = 0; i < node.children.length; i++) {
      var ch = node.children[i];
      if (!ch.visits) continue;
      var wr = ch.wins / ch.visits;
      var v = toMove === BLACK ? wr : 1 - wr;
      var u = v + c * Math.sqrt(logN / ch.visits);
      if (u > bestV) { bestV = u; best = ch; }
    }
    return best || node.children[0];
  }

  function expand(node, board, color, cap, rand) {
    if (node.children.length >= cap) return null;
    var N = board.N;
    for (var t = 0; t < 40; t++) {
      var i = (rand() * N) | 0;
      if (board.g[i] !== EMPTY || i === board.ko) continue;
      if (board.isEye(i, color)) continue;
      if (board.play(i, color)) {
        var ch = new Node(i, node, color);
        node.children.push(ch);
        return ch;
      }
    }
    return null;
  }

  function rollout(board, color, komi, rand) {
    var N = board.N, passes = 0;
    for (var step = 0; step < 2 * N; step++) {
      var moved = false;
      var start = (rand() * N) | 0;
      for (var t = 0; t < N; t++) {
        var i = (start + t) % N;
        if (board.g[i] !== EMPTY || i === board.ko) continue;
        if (board.isEye(i, color)) continue;
        if (board.play(i, color)) { moved = true; break; }
      }
      if (!moved) { if (++passes >= 2) break; }
      else passes = 0;
      color = color === BLACK ? WHITE : BLACK;
    }
    return board.score(komi) > 0 ? 1 : 0; // 1 = 黑胜
  }

  function leastVisited(node, min) {
    var pick = null;
    for (var i = 0; i < node.children.length; i++) {
      var c = node.children[i];
      if (c.visits < min && (!pick || c.visits < pick.visits)) pick = c;
    }
    return pick;
  }

  function search(board, color, opts) {
    opts = opts || {};
    var komi = opts.komi == null ? 7.5 : opts.komi;
    var timeMs = opts.timeMs || 600;
    var maxPlayouts = opts.playouts || 1e9;
    var rand = Math.random;
    var root = new Node(-1, null, color);
    var started = Date.now();
    var playouts = 0;

    while (playouts < maxPlayouts && Date.now() - started < timeMs) {
      var b = board.clone();
      var node = root, toMove = color;

      while (node.children.length >= (node === root ? 26 : 8)) {
        var pick = node === root ? leastVisited(node, 8) : null;
        if (!pick) pick = bestChild(node, toMove, 1.2);
        if (!pick || pick.move < 0) break;
        node = pick;
        b.play(node.move, toMove);
        toMove = toMove === BLACK ? WHITE : BLACK;
      }

      var child = expand(node, b, toMove, node === root ? 26 : 8, rand);
      if (child) {
        node = child;
        b.play(child.move, toMove);
        toMove = toMove === BLACK ? WHITE : BLACK;
      }

      var result = rollout(b, toMove, komi, rand);
      playouts++;
      while (node) { node.visits++; node.wins += result; node = node.parent; }
    }

    var cands = root.children
      .filter(function (c) { return c.visits > 0; })
      .sort(function (a, b2) { return b2.visits - a.visits; })
      .slice(0, 6)
      .map(function (c) {
        return { move: c.move, visits: c.visits, winrate: c.wins / c.visits };
      });

    return {
      move: cands.length ? cands[0].move : -1,
      candidates: cands,
      playouts: playouts,
      elapsed: Date.now() - started,
      color: color,
      rootWinrate: root.visits ? root.wins / root.visits : 0.5
    };
  }

  return { FastBoard: FastBoard, search: search };
});
