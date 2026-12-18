/* 极简 SGF 读写：只处理线性对局（无变化分支），够手机自用 */
(function (global) {
  'use strict';

  var LETTERS = 'abcdefghijklmnopqrstuvwxyz';

  function esc(s) {
    return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/\]/g, '\\]');
  }

  function fmtDate(ts) {
    var d = new Date(ts || Date.now());
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function coord(x, y) {
    if (x < 0 || y < 0) return '';
    if (x > 25 || y > 25) return '';
    return LETTERS[x] + LETTERS[y];
  }

  function write(game) {
    var size = game.size || 9;
    var human = game.humanColor === 2 ? 'W' : 'B';
    var ai = human === 'B' ? 'W' : 'B';
    var re = '';
    if (game.result === 'resign') re = human === 'B' ? 'W+R' : 'B+R';
    else if (game.result === 'win') re = human + '+';
    else if (game.result === 'lose') re = ai + '+';
    if (game.score && game.result !== 'resign') {
      var diff = Math.abs(game.score.black - game.score.white).toFixed(1);
      re = (game.score.black > game.score.white ? 'B+' : 'W+') + diff;
    }

    var head = '(;GM[1]FF[4]CA[UTF-8]AP[YiWeiqi:1.0]SZ[' + size + ']KM[' + (game.komi == null ? 7.5 : game.komi) + ']' +
      'PB[' + esc(game.humanColor === 1 ? '你' : '本地AI') + ']' +
      'PW[' + esc(game.humanColor === 1 ? '本地AI' : '你') + ']' +
      'DT[' + fmtDate(game.startedAt) + ']' +
      (re ? 'RE[' + esc(re) + ']' : '') + '';

    var body = (game.moves || []).map(function (m) {
      var c = m.c === 2 ? 'W' : 'B';
      if (m.pass || m.x < 0) return ';' + c + '[]';
      return ';' + c + '[' + coord(m.x, m.y) + ']';
    }).join('');

    return head + body + ')';
  }

  function parse(text) {
    if (!text || typeof text !== 'string') throw new Error('空文件');
    var s = text.replace(/\r/g, '');
    var size = 19, komi = 7.5, pb = '', pw = '', dt = '', re = '';
    var m;
    if ((m = /SZ\[(\d+)\]/.exec(s))) size = parseInt(m[1], 10);
    if (size < 2 || size > 19) throw new Error('只支持 2～19 路棋盘');
    if ((m = /KM\[(-?[\d.]+)\]/.exec(s))) komi = parseFloat(m[1]);
    if ((m = /PB\[([^\]]*)\]/.exec(s))) pb = m[1].replace(/\\\]/g, ']');
    if ((m = /PW\[([^\]]*)\]/.exec(s))) pw = m[1].replace(/\\\]/g, ']');
    if ((m = /DT\[([^\]]*)\]/.exec(s))) dt = m[1];
    if ((m = /RE\[([^\]]*)\]/.exec(s))) re = m[1];

    var moves = [];
    var moveRe = /;\s*([BW])\s*\[([a-zA-Z]{0,2})\]/g;
    while ((m = moveRe.exec(s))) {
      var c = m[1] === 'W' ? 2 : 1;
      var v = m[2];
      if (!v || v.length < 2) { moves.push({ x: -1, y: -1, c: c, pass: true }); continue; }
      var x = LETTERS.indexOf(v[0].toLowerCase());
      var y = LETTERS.indexOf(v[1].toLowerCase());
      if (x < 0 || y < 0 || x >= size || y >= size) { moves.push({ x: -1, y: -1, c: c, pass: true }); continue; }
      moves.push({ x: x, y: y, c: c, pass: false });
    }
    if (!moves.length) throw new Error('没有找到落子记录');

    return {
      size: size, komi: komi, moves: moves,
      blackName: pb || '黑方', whiteName: pw || '白方',
      date: dt, result: re
    };
  }

  global.Sgf = { write: write, parse: parse };
})(window);
