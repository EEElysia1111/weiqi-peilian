/*
 * 围棋规则引擎（原型版）
 * ------------------------------------------------------------
 * 支持：19/13/9 路、提子、自杀禁手、简单劫、停一手、悔棋、数子。
 * 说明：正式版会替换为带「超级劫 / 双活 / 局面判定」的完整规则库，
 *       这里先把交互跑通，规则部分有单元测试兜底。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GoBoard = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var LETTERS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ'; // 围棋坐标跳过 I
  var EMPTY = 0, BLACK = 1, WHITE = 2;

  function GoBoard(size) {
    this.size = size || 19;
    var n = this.size * this.size;
    this.grid = new Uint8Array(n);
    this.moves = [];
    this.hashes = [this.hash()];
    this.snapshots = [this.grid.slice()];
  }

  GoBoard.EMPTY = EMPTY;
  GoBoard.BLACK = BLACK;
  GoBoard.WHITE = WHITE;

  GoBoard.prototype.idx = function (x, y) { return y * this.size + x; };
  GoBoard.prototype.inBounds = function (x, y) {
    return x >= 0 && y >= 0 && x < this.size && y < this.size;
  };
  GoBoard.prototype.get = function (x, y) {
    if (!this.inBounds(x, y)) return -1;
    return this.grid[y * this.size + x];
  };
  GoBoard.prototype.hash = function () {
    var s = '';
    for (var i = 0; i < this.grid.length; i++) s += String.fromCharCode(48 + this.grid[i]);
    return s;
  };

  GoBoard.prototype.clone = function () {
    var b = new GoBoard(this.size);
    b.grid.set(this.grid);
    b.moves = this.moves.slice();
    b.hashes = this.hashes.slice();
    b.snapshots = this.snapshots.slice();
    return b;
  };

  GoBoard.prototype.neighbors = function (x, y) {
    var out = [];
    if (x > 0) out.push([x - 1, y]);
    if (x < this.size - 1) out.push([x + 1, y]);
    if (y > 0) out.push([x, y - 1]);
    if (y < this.size - 1) out.push([x, y + 1]);
    return out;
  };

  // 返回同色连通块：{ color, stones:[idx], liberties:Set(idx) }
  GoBoard.prototype.group = function (x, y) {
    var color = this.get(x, y);
    if (color <= 0) return { color: EMPTY, stones: [], liberties: new Set() };
    var size = this.size, g = this.grid;
    var stones = [], libs = new Set(), seen = new Set();
    var start = y * size + x;
    var stack = [start];
    seen.add(start);
    while (stack.length) {
      var i = stack.pop();
      stones.push(i);
      var sx = i % size, sy = (i / size) | 0;
      var nb = this.neighbors(sx, sy);
      for (var k = 0; k < nb.length; k++) {
        var nx = nb[k][0], ny = nb[k][1], j = ny * size + nx;
        if (g[j] === EMPTY) libs.add(j);
        else if (g[j] === color && !seen.has(j)) { seen.add(j); stack.push(j); }
      }
    }
    return { color: color, stones: stones, liberties: libs };
  };

  // 直接在棋盘上落子（含提子）。自杀返回 null。不做劫争判断。
  GoBoard.prototype._apply = function (x, y, color) {
    var size = this.size, g = this.grid, i = y * size + x;
    if (g[i] !== EMPTY) return null;
    var backup = g.slice();
    var opp = color === BLACK ? WHITE : BLACK;
    var captured = [];
    g[i] = color;

    var nb = this.neighbors(x, y);
    for (var k = 0; k < nb.length; k++) {
      var nx = nb[k][0], ny = nb[k][1];
      if (g[ny * size + nx] !== opp) continue;
      var grp = this.group(nx, ny);
      if (grp.liberties.size === 0) {
        for (var s = 0; s < grp.stones.length; s++) {
          g[grp.stones[s]] = EMPTY;
          captured.push(grp.stones[s]);
        }
      }
    }

    var own = this.group(x, y);
    if (own.liberties.size === 0) { g.set(backup); return null; }
    return captured;
  };

  // 合法性：越界 / 已有子 / 自杀 / 简单劫
  GoBoard.prototype.isLegal = function (x, y, color) {
    if (!this.inBounds(x, y)) return { ok: false, reason: 'out' };
    if (this.get(x, y) !== EMPTY) return { ok: false, reason: 'occupied' };
    var test = this.clone();
    var captured = test._apply(x, y, color);
    if (captured === null) return { ok: false, reason: 'suicide' };
    var h = test.hash();
    var len = this.hashes.length;
    if (len >= 2 && h === this.hashes[len - 2]) return { ok: false, reason: 'ko' };
    return { ok: true, captured: captured };
  };

  GoBoard.prototype.play = function (x, y, color) {
    var check = this.isLegal(x, y, color);
    if (!check.ok) return check;
    var captured = this._apply(x, y, color);
    this.moves.push({ x: x, y: y, color: color, pass: false, captured: captured });
    this.hashes.push(this.hash());
    this.snapshots.push(this.grid.slice());
    return { ok: true, captured: captured };
  };

  GoBoard.prototype.pass = function (color) {
    this.moves.push({ x: -1, y: -1, color: color, pass: true, captured: [] });
    this.hashes.push(this.hash());
    this.snapshots.push(this.grid.slice());
    return { ok: true };
  };

  GoBoard.prototype.undo = function () {
    if (!this.moves.length) return false;
    this.moves.pop();
    this.hashes.pop();
    this.snapshots.pop();
    this.grid.set(this.snapshots[this.snapshots.length - 1]);
    return true;
  };

  GoBoard.prototype.lastMove = function () {
    return this.moves.length ? this.moves[this.moves.length - 1] : null;
  };

  GoBoard.prototype.consecutivePasses = function () {
    var n = 0;
    for (var i = this.moves.length - 1; i >= 0; i--) {
      if (!this.moves[i].pass) break;
      n++;
    }
    return n;
  };

  // 中国规则数子（简化：单色围空计子，双方交界处为单官）
  GoBoard.prototype.areaScore = function (komi) {
    komi = komi == null ? 7.5 : komi;
    var size = this.size, g = this.grid, n = size * size;
    var seen = new Uint8Array(n);
    var black = 0, white = 0, dame = 0;
    for (var i = 0; i < n; i++) {
      if (g[i] === BLACK) { black++; continue; }
      if (g[i] === WHITE) { white++; continue; }
      if (seen[i]) continue;
      var region = [], stack = [i], border = { 1: false, 2: false };
      seen[i] = 1;
      while (stack.length) {
        var p = stack.pop();
        region.push(p);
        var px = p % size, py = (p / size) | 0;
        var nb = this.neighbors(px, py);
        for (var k = 0; k < nb.length; k++) {
          var q = nb[k][1] * size + nb[k][0];
          if (g[q] === EMPTY) { if (!seen[q]) { seen[q] = 1; stack.push(q); } }
          else border[g[q]] = true;
        }
      }
      if (border[1] && !border[2]) black += region.length;
      else if (border[2] && !border[1]) white += region.length;
      else dame += region.length;
    }
    return { black: black, white: white + komi, dame: dame, komi: komi };
  };

  GoBoard.prototype.label = function (x, y) {
    if (x < 0 || y < 0) return 'pass';
    return LETTERS[x] + (this.size - y);
  };

  GoBoard.prototype.pointFromLabel = function (label) {
    if (!label || label === 'pass') return null;
    var m = /^([A-HJ-T])(\d{1,2})$/i.exec(label.trim());
    if (!m) return null;
    var x = LETTERS.indexOf(m[1].toUpperCase());
    var y = this.size - parseInt(m[2], 10);
    if (x < 0 || !this.inBounds(x, y)) return null;
    return { x: x, y: y };
  };

  // 直接载入一个题面（不计入手数历史）
  GoBoard.prototype.load = function (stones) {
    this.grid.fill(EMPTY);
    for (var i = 0; i < stones.length; i++) {
      var s = stones[i];
      if (this.inBounds(s[0], s[1])) this.grid[s[1] * this.size + s[0]] = s[2];
    }
    this.moves = [];
    this.hashes = [this.hash()];
    this.snapshots = [this.grid.slice()];
    return this;
  };

  GoBoard.prototype.serialize = function () {
    return {
      size: this.size,
      moves: this.moves.map(function (m) { return { x: m.x, y: m.y, color: m.color, pass: !!m.pass }; })
    };
  };

  GoBoard.prototype.toString = function () {
    var out = [];
    for (var y = 0; y < this.size; y++) {
      var row = '';
      for (var x = 0; x < this.size; x++) row += '.XO'[this.grid[y * this.size + x]];
      out.push(row);
    }
    return out.join('\n');
  };

  return GoBoard;
});
