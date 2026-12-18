/* 复盘胜率曲线：纯计算 + Canvas 绘制，不依赖其它脚本。
   坐标与读数约定：winrate 一律是「黑棋视角」的胜率（0~1）；某一步对行棋方的好坏，
   用「行棋方视角的胜率变化」计算（黑走 = 黑胜率变化；白走 = (1-黑胜率) 的变化）。 */
(function (root) {
  'use strict';

  var LETTERS = 'ABCDEFGHJKLMNOPQRST';
  var FONT = '"PingFang SC","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif';
  var BAD = -0.12;   // 行棋方胜率下降 ≥12% → 失误
  var WARN = -0.06;  // 下降 ≥6% → 小失误
  var GOOD = 0.08;   // 上升 ≥8% → 好手
  var LBL = { bad: '失误', warn: '小失误', good: '好手' };

  function coord(size, x, y) {
    if (x < 0 || y < 0) return '停一手';
    return LETTERS.charAt(x) + (size - y);
  }
  function moveLabel(size, m) {
    if (!m) return '';
    return (m.c === 1 ? '黑' : '白') + ' ' + (m.pass || m.x < 0 ? '停一手' : coord(size, m.x, m.y));
  }
  function pct(v) { return (Math.max(0, Math.min(1, v)) * 100).toFixed(1) + '%'; }
  function deltaText(d) {
    var v = d * 100;
    return (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
  }

  /* 把原始 points（每个 point 是某一步之后的局面）变成逐手评价：
     byStep[k] = { step, mover, moveLabel, winrate, delta, cls, recommended, recWinrate }
     delta 为行棋方视角的胜率变化；recommended 是该手之前局面的 AI 首选。 */
  function analyze(game, rawPoints) {
    var size = (game && game.size) || 19;
    var moves = (game && game.moves) || [];
    var pts = (rawPoints || []).filter(function (p) { return p && typeof p.step === 'number' && typeof p.winrate === 'number'; })
      .slice().sort(function (a, b) { return a.step - b.step; });
    var map = {};
    pts.forEach(function (p) { map[p.step] = p; });
    var byStep = {};
    for (var k = 1; k <= moves.length; k++) {
      var m = moves[k - 1] || {};
      var mover = m.c || (k % 2 === 1 ? 1 : 2);
      var prev = map[k - 1];
      var cur = map[k];
      var item = {
        step: k, mover: mover, moveLabel: moveLabel(size, m),
        winrate: cur && typeof cur.winrate === 'number' ? cur.winrate : null,
        delta: null, cls: '', recommended: '', recWinrate: null
      };
      if (prev) {
        item.recommended = prev.best || '';
        item.recWinrate = typeof prev.winrate === 'number' ? prev.winrate : null;
      }
      if (prev && cur) {
        var before = mover === 1 ? prev.winrate : 1 - prev.winrate;
        var after = mover === 1 ? cur.winrate : 1 - cur.winrate;
        item.delta = after - before;
        if (item.delta <= BAD) item.cls = 'bad';
        else if (item.delta <= WARN) item.cls = 'warn';
        else if (item.delta >= GOOD) item.cls = 'good';
      }
      byStep[k] = item;
    }
    var steps = Object.keys(byStep).map(function (k) { return byStep[k]; });
    var mistakes = steps.filter(function (s) { return s.cls === 'bad' || s.cls === 'warn'; })
      .sort(function (a, b) { return a.delta - b.delta; });
    var goods = steps.filter(function (s) { return s.cls === 'good'; })
      .sort(function (a, b) { return b.delta - a.delta; });
    return { byStep: byStep, steps: steps, mistakes: mistakes, goods: goods, byPoint: map, points: pts };
  }

  /* 给 AI 教练的紧凑文字版曲线（放在 system 消息里） */
  function summary(game, rawPoints, source) {
    if (!game || !rawPoints || !rawPoints.length) return '';
    var an = analyze(game, rawPoints);
    var pts = an.points;
    var N = game.moves.length;
    var lines = [];
    lines.push('【逐手胜率曲线】黑棋视角，共 ' + N + ' 手，' + (source || '引擎') + ' 逐手粗估（单点有波动，看趋势即可）。');
    lines.push('各手胜率（步:黑胜率）：' + pts.map(function (p) { return p.step + ':' + pct(p.winrate); }).join(' '));
    if (an.mistakes.length) {
      lines.push('【失误手（按行棋方视角的胜率损失排序）】');
      an.mistakes.slice(0, 5).forEach(function (s) {
        var line = '第 ' + s.step + ' 手 ' + s.moveLabel + '：行棋方胜率 ' + deltaText(s.delta) +
          '（走后黑棋胜率 ' + pct(s.winrate) + '）';
        if (s.recommended && s.recommended !== s.moveLabel.replace(/^[黑白]\s*/, '') && s.recommended !== '停一手') line += '；此局面 AI 更推荐 ' + s.recommended;
        lines.push('- ' + line);
      });
    } else {
      lines.push('【失误手】没有单步损失 ≥6% 的明显失误。');
    }
    if (an.goods.length) {
      lines.push('【好手】' + an.goods.slice(0, 3).map(function (s) {
        return '第 ' + s.step + ' 手 ' + s.moveLabel + '（+' + (s.delta * 100).toFixed(1) + '%）';
      }).join('；'));
    }
    return lines.join('\n');
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  /* 绘制图表：canvas 的 CSS 尺寸由样式决定（高约 104px），这里自动按 DPR 缩放。
     opts = { step, total }。points 为空时画占位提示。 */
  function draw(canvas, rawPoints, an, opts) {
    if (!canvas || !canvas.getContext) return;
    opts = opts || {};
    var W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    var dpr = Math.min(root.devicePixelRatio || 1, 3);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    var total = opts.total || 0;
    var step = opts.step || 0;
    var pts = (rawPoints || []).filter(function (p) { return p && typeof p.step === 'number' && typeof p.winrate === 'number'; })
      .slice().sort(function (a, b) { return a.step - b.step; });

    var padL = 32, padR = 10, padT = 10, padB = 18;
    var pw = W - padL - padR, ph = H - padT - padB;
    if (pw <= 10 || ph <= 10) return;
    function X(s) { return padL + (total ? Math.max(0, Math.min(1, s / total)) : 0) * pw; }
    function Y(v) { return padT + (1 - Math.max(0, Math.min(1, v))) * ph; }

    // 网格
    ctx.font = '9px ' + FONT;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    [0.25, 0.5, 0.75].forEach(function (v) {
      var y = Y(v);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.strokeStyle = v === 0.5 ? 'rgba(255,255,255,.13)' : 'rgba(255,255,255,.06)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = 'rgba(233,228,216,.38)';
      ctx.fillText(Math.round(v * 100) + '%', padL - 5, y + 0.5);
    });

    // X 轴标注
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(233,228,216,.38)';
    ctx.textAlign = 'left';
    ctx.fillText('0', padL, H - 4);
    ctx.textAlign = 'right';
    ctx.fillText(total + ' 手', W - padR, H - 4);
    if (total >= 40) {
      ctx.textAlign = 'center';
      ctx.fillText(Math.round(total / 2) + '', X(total / 2), H - 4);
    }

    if (!pts.length) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(233,228,216,.45)';
      ctx.font = '11px ' + FONT;
      ctx.fillText(opts.emptyText || '正在准备胜率曲线…', padL + pw / 2, padT + ph / 2);
      return;
    }

    // 面积 + 折线
    ctx.beginPath();
    pts.forEach(function (p, i) {
      var x = X(p.step), y = Y(p.winrate);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    var grad = ctx.createLinearGradient(0, padT, 0, padT + ph);
    grad.addColorStop(0, 'rgba(216,178,106,.18)');
    grad.addColorStop(1, 'rgba(216,178,106,.01)');
    ctx.save();
    ctx.lineTo(X(pts[pts.length - 1].step), padT + ph);
    ctx.lineTo(X(pts[0].step), padT + ph);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    pts.forEach(function (p, i) {
      var x = X(p.step), y = Y(p.winrate);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#d8b26a';
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    // 普通采样点（短棋/密采样时才画，避免长棋糊成一片）
    if (total <= 50) {
      ctx.fillStyle = 'rgba(216,178,106,.85)';
      pts.forEach(function (p) {
        ctx.beginPath();
        ctx.arc(X(p.step), Y(p.winrate), 1.6, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 失误 / 好手标记（横轴位置按「走后」的点：step）
    if (an && an.steps) {
      an.steps.forEach(function (s) {
        var pt = an.byPoint[s.step];
        if (!pt || !s.cls) return;
        var x = X(s.step), y = Y(pt.winrate);
        var col = s.cls === 'good' ? '#63c2a0' : (s.cls === 'bad' ? '#e07a6c' : '#e8b06a');
        ctx.beginPath();
        ctx.arc(x, y, s.cls === 'bad' || s.cls === 'good' ? 3.2 : 2.5, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = 'rgba(12,16,13,.9)';
        ctx.stroke();
      });
    }

    // 当前步
    var curPt = an && an.byPoint ? an.byPoint[step] : null;
    if (curPt) {
      var cx = X(step), cy = Y(curPt.winrate);
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, padT + ph);
      ctx.strokeStyle = 'rgba(255,255,255,.22)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#fff8e8';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#d8b26a';
      ctx.stroke();
    }
  }

  /* 点击图表 → 返回手数（用于跳转） */
  function stepFromEvent(canvas, clientX, total) {
    if (!canvas || !total) return null;
    var rect = canvas.getBoundingClientRect();
    if (!rect.width) return null;
    var W = canvas.clientWidth || rect.width;
    var padL = 32, padR = 10;
    var pw = W - padL - padR;
    if (pw <= 0) return null;
    var px = (clientX - rect.left) * (W / rect.width);
    var t = (px - padL) / pw;
    t = Math.max(0, Math.min(1, t));
    return Math.round(t * total);
  }

  var api = {
    analyze: analyze, summary: summary, draw: draw, stepFromEvent: stepFromEvent,
    pct: pct, deltaText: deltaText, moveLabel: moveLabel, coord: coord, label: LBL
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ReviewCurve = api;
})(typeof window !== 'undefined' ? window : this);
