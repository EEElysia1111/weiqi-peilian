/*
 * AI 教练（M1）
 * ------------------------------------------------------------
 * 两条路：
 *  1) 本地模板：用离线 MCTS 的候选点 + 简单局面判断，生成不依赖网络的讲解；
 *  2) 大模型：把当前局面、候选点、胜负率喂给 OpenAI 兼容接口（DeepSeek / Kimi /
 *     通义 / GLM / OpenAI / Ollama 等），流式返回「讲棋」内容。
 * 大模型只负责讲，不负责算棋；API Key 只保存在本机浏览器。
 */
(function (global) {
  'use strict';

  var LETTERS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ';
  var BLACK = 1, WHITE = 2;

  /* ---------------- 预设模型 ----------------
   * 任何 OpenAI 兼容接口都可以用「自定义」。默认值只是方便，模型名可改。 */
  var PRESETS = {
    deepseek: { name: 'DeepSeek', base: 'https://api.deepseek.com', model: 'deepseek-flash', hint: 'deepseek-flash（便宜快）或 deepseek-v4-pro' },
    kimi: { name: 'Kimi（月之暗面）', base: 'https://api.moonshot.cn/v1', model: 'kimi-k2-0905-preview', hint: '模型名以 Moonshot 控制台为准' },
    qwen: { name: '通义千问', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', hint: '阿里云百炼兼容模式' },
    glm: { name: '智谱 GLM', base: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.6', hint: '模型名以智谱控制台为准' },
    openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini', hint: '需要能访问 OpenAI 的网络' },
    ollama: { name: '本地 Ollama', base: 'http://localhost:11434/v1', model: 'qwen2.5:7b', hint: '电脑上跑，Key 随便填' },
    custom: { name: '自定义（OpenAI 兼容）', base: '', model: '', hint: '填 base 地址和模型名，Key 可留空' }
  };

  function coordLabel(size, x, y) {
    return LETTERS[x] + (size - y);
  }
  function regionName(size, x, y) {
    var v = y < size / 3 ? '上' : y >= size * 2 / 3 ? '下' : '中';
    var h = x < size / 3 ? '左' : x >= size * 2 / 3 ? '右' : '中';
    if (v === '中' && h === '中') return '中腹';
    if (v === '中') return h + '边';
    if (h === '中') return v + '边';
    return h + v + '角';
  }

  function countStones(grid) {
    var b = 0, w = 0;
    for (var i = 0; i < grid.length; i++) {
      if (grid[i] === BLACK) b++;
      else if (grid[i] === WHITE) w++;
    }
    return { black: b, white: w };
  }

  /* 棋盘越大，布局阶段越长 */
  function openingMoves(size) { return size >= 15 ? 30 : 12; }
  function midgameMoves(size) { return size >= 15 ? 150 : 50; }
  function isKata(analysis) { return !!(analysis && analysis.source === 'katago'); }
  function sourceLabel(analysis) { return isKata(analysis) ? 'KataGo 分析' : '本地 AI 估计'; }
  /* 目差（黑棋视角，正数=黑棋领先）说成人话 */
  function scoreText(sl) {
    if (typeof sl !== 'number' || isNaN(sl)) return '';
    var a = Math.abs(sl).toFixed(1);
    if (sl > 0.05) return '黑棋领先 ' + a + ' 目';
    if (sl < -0.05) return '白棋领先 ' + a + ' 目';
    return '双方接近';
  }

  /* 对候选点做一点「人话」层面的判断：提子 / 救子 / 打吃 / 占角 / 拆边 */
  function moveTags(board, x, y, color) {
    var tags = [];
    if (x < 0 || y < 0) return tags;
    try {
      var size = board.size;
      var before = countStones(board.grid);
      var test = board.clone();
      var res = test.play(x, y, color);
      if (!res.ok) return tags;
      var after = countStones(test.grid);
      var enemy = color === BLACK ? WHITE : BLACK;
      if (after[enemy === BLACK ? 'black' : 'white'] < before[enemy === BLACK ? 'black' : 'white']) {
        tags.push({ type: 'capture', n: before[enemy === BLACK ? 'black' : 'white'] - after[enemy === BLACK ? 'black' : 'white'] });
      }
      // 救子：落子前相邻的己方棋块只有 1 口气
      var nb = board.neighbors(x, y);
      for (var i = 0; i < nb.length; i++) {
        var g = board.get(nb[i][0], nb[i][1]);
        if (g === color) {
          var grp = board.group(nb[i][0], nb[i][1]);
          if (grp.liberties.size === 1) { tags.push({ type: 'save', n: grp.stones.length }); break; }
        }
      }
      // 打吃：落子后相邻的对方棋块只剩 1 口气
      if (!tags.some(function (t) { return t.type === 'capture'; })) {
        for (var j = 0; j < nb.length; j++) {
          var g2 = test.get(nb[j][0], nb[j][1]);
          if (g2 === enemy) {
            var grp2 = test.group(nb[j][0], nb[j][1]);
            if (grp2.liberties.size === 1) { tags.push({ type: 'atari', n: grp2.stones.length }); break; }
          }
        }
      }
      var cx = Math.min(x, size - 1 - x), cy = Math.min(y, size - 1 - y);
      var cornerLine = size >= 15 ? 3 : 2;
      if (cx <= cornerLine && cy <= cornerLine) tags.push({ type: 'corner' });
    } catch (e) {}
    return tags;
  }

  function reasonOf(board, x, y, color, moveNo) {
    var size = board.size;
    var label = coordLabel(size, x, y);
    var region = regionName(size, x, y);
    var tags = moveTags(board, x, y, color);
    var cap = tags.filter(function (t) { return t.type === 'capture'; })[0];
    var save = tags.filter(function (t) { return t.type === 'save'; })[0];
    var atari = tags.filter(function (t) { return t.type === 'atari'; })[0];
    if (cap) return '提掉' + region + '的 ' + cap.n + ' 子，实地直接落袋。';
    if (save) return '接回' + region + '被打吃的 ' + save.n + ' 子，避免损失。';
    if (atari) return '打吃' + region + '的 ' + atari.n + ' 子，逼对方应一手。';
    if (moveNo < openingMoves(size) && tags.some(function (t) { return t.type === 'corner'; })) {
      return region + '还空着，' + label + ' 先占角，布局效率高。';
    }
    if (moveNo < openingMoves(size) + 20) return '在' + region + '展开，' + label + ' 是当前的大场。';
    return '在' + region + '行棋，兼顾联络和实地。';
  }

  /* 把 MCTS 的候选点转成界面/讲解用的形式 */
  function candidatesFromAnalysis(board, color, analysis, moveNo) {
    if (!analysis || !analysis.candidates) return [];
    return analysis.candidates.slice(0, 3).map(function (c) {
      return {
        x: c.move % board.size,
        y: (c.move / board.size) | 0,
        label: c.move < 0 ? '停一手' : coordLabel(board.size, c.move % board.size, (c.move / board.size) | 0),
        winrate: c.winrate,
        visits: c.visits,
        scoreLead: typeof c.scoreLead === 'number' ? c.scoreLead : null,
        pv: Array.isArray(c.pv) ? c.pv : [],
        reason: c.move < 0 ? '没有合适的落点，可以停一手。' : reasonOf(board, c.move % board.size, (c.move / board.size) | 0, color, moveNo)
      };
    });
  }

  /* 本地模板讲解：没有配置 API Key 时也能讲 */
  function explainLocal(board, color, cand, analysis, moveNo) {
    var size = board.size;
    var label = cand.label || coordLabel(size, cand.x, cand.y);
    var region = regionName(size, cand.x, cand.y);
    var blackPct = (cand.winrate * 100).toFixed(1);
    var tags = moveTags(board, cand.x, cand.y, color);
    var cap = tags.filter(function (t) { return t.type === 'capture'; })[0];
    var save = tags.filter(function (t) { return t.type === 'save'; })[0];
    var atari = tags.filter(function (t) { return t.type === 'atari'; })[0];
    var openEnd = openingMoves(size);
    var midEnd = midgameMoves(size);
    var phase = moveNo < openEnd ? '布局' : moveNo < midEnd ? '前中盘' : moveNo < midEnd + 110 ? '中盘' : '收官';
    var why, plan, risk, drill;

    if (cap) {
      why = '对方这块棋只剩一口气，' + label + ' 正好是它的最后一口气。提掉之后，' + region + '的实地落袋，对方外围还会变薄。';
      plan = '提掉以后别急着脱先，先看对方会不会在外面靠、断；对方补棋，你再转身去占大场。';
      risk = '提子最容易看见，但要确认提完之后自己这块棋安全，别为几目棋把外面的厚势丢掉。';
      drill = '这是「吃子·紧气」的基本功，可以找几道一口气的吃子题练一练。';
    } else if (save) {
      why = '你自己这块棋只有一口气了，' + label + ' 是接应点。接回来以后，这块棋至少还有两口气。';
      plan = '接上之后下一手要考虑做眼或者向中央出头；对方继续紧气，你要算清能不能反打。';
      risk = '逃孤棋最忌讳一路低着头跑。接之前先想好：跑出去以后，这块棋对全局有没有帮助？';
      drill = '这是「死活·接不归」的常见形状，重点练「被打吃时该接还是该弃」。';
    } else if (atari) {
      why = label + ' 打吃' + region + '的 ' + atari.n + ' 子，对方必须应一手，你能争到先手。';
      plan = '对方如果接上，你顺势在附近补强或转身抢占大场；对方如果脱先，下一手就提掉。';
      risk = '打吃之前先看看自己周围有没有断点，别为了打吃把先手走成后手。';
      drill = '这是「吃子·打吃」的手筋，练的时候多问一句：对方有没有反打？';
    } else if (moveNo < openEnd && tags.some(function (t) { return t.type === 'corner'; })) {
      why = region + '还是空的，' + label + ' 先占角，守角的同时留下向两翼发展的余地。空角还多的时候，先占角效率最高。';
      plan = '对方来挂角，你可以一间跳或飞压；对方不理，你下一手可以拆边，把角上和边上连成一片。';
      risk = '占角偏重速度和方向，角上的实地还得靠后面的应对来兑现。对方点三三时，提前想好从哪边挡。';
      drill = '这是「布局·占角」的常见下法，记住「先角后边再中腹」。';
    } else if (moveNo < midEnd) {
      why = '轮到在' + region + '一带展开。' + label + ' 能扩张自己的模样，同时和附近的棋保持联络。';
      plan = '对方跟着应，你顺势围；对方脱先，你就再往前推一路，把模样做大，注意别把棋走重。';
      risk = '拆边时容易只顾围空，忘了对方打入。下之前先确认：对方打进来，你有没有反击手段？';
      drill = '这是「布局·拆边」的常见结构，注意拆边的间距。';
    } else {
      why = '进入中后盘，' + label + ' 在' + region + '落子，主要是在抢全局要点，而不是局部小便宜。';
      plan = '下完这手留意对方最强硬的反击点，每一手都问自己：对方最想下在哪里？';
      risk = '最容易犯的错是「跟着对方走」，如果只是被动应，价值可能不如脱先抢占大场。';
      drill = '中盘可以每盘挑 3 个关键处，问自己「如果脱先会怎样」。';
    }

    // KataGo 给的目差与参考变化，比本地模板更具体
    var sl = typeof cand.scoreLead === 'number' ? cand.scoreLead : (analysis && typeof analysis.scoreLead === 'number' ? analysis.scoreLead : null);
    var kata = isKata(analysis);
    var verdict = '推荐 ' + label + '，黑棋胜率 ' + blackPct + '%' +
      (sl != null ? '，' + scoreText(sl) : '') +
      '（' + sourceLabel(analysis) + '）。';
    if (kata && cand.pv && cand.pv.length > 1) {
      plan = 'AI 参考变化：' + cand.pv.slice(0, 6).join(' → ') + '。' + plan;
    }
    if (kata && sl != null) {
      risk += sl >= 0 ? '按引擎估计黑棋目前稍好，但胜率波动大，别因为领先就随手。' : '按引擎估计黑棋目前略落后，别急着一手翻盘，先找最大的地方。';
    }

    return {
      title: phase + ' · 第 ' + (moveNo + 1) + ' 手',
      verdict: verdict,
      sections: [
        { h: '为什么下这里', p: why },
        { h: '接下来怎么走', p: plan },
        { h: '这样下的风险', p: risk },
        { h: '可以练的点', p: drill }
      ],
      source: 'local'
    };
  }

  /* ---------------- 给大模型的上下文 ---------------- */

  function boardAscii(board) {
    var size = board.size;
    var lines = [];
    lines.push('    ' + LETTERS.slice(0, size).split('').join(' '));
    for (var y = 0; y < size; y++) {
      var row = String(size - y).padStart(2, ' ') + '  ';
      for (var x = 0; x < size; x++) {
        var v = board.get(x, y);
        row += (v === BLACK ? 'X' : v === WHITE ? 'O' : '.') + ' ';
      }
      lines.push(row);
    }
    return lines.join('\n');
  }

  function movesText(moves, size, limit) {
    limit = limit || 16;
    var list = (moves || []).slice(-limit).map(function (m) {
      if (m.x < 0 || m.pass) return (m.c === 1 ? '黑' : '白') + ' 停一手';
      return (m.c === 1 ? '黑' : '白') + ' ' + coordLabel(size, m.x, m.y);
    });
    return list.join('，');
  }

  function contextText(ctx) {
    var size = ctx.size;
    var board = ctx.board;
    var human = ctx.humanColor === 2 ? '白' : '黑';
    var ai = human === '黑' ? '白' : '黑';
    var lines = [];
    lines.push('【当前局面】');
    lines.push('棋盘：' + size + ' 路，贴 ' + (ctx.komi == null ? 7.5 : ctx.komi) + ' 目（中国规则）。');
    if (ctx.mode === 'review') {
      lines.push('这是复盘模式，当前停在「第 ' + ctx.moveNo + ' 手之后」的局面。');
    } else if (ctx.mode === 'puzzle') {
      lines.push('这是一道死活/吃子题，黑先。');
    } else if (ctx.engine === 'katago') {
      lines.push('用户执' + human + '，对手是电脑上的 KataGo（' + (ctx.aiRankLabel || '人类棋风档位') + '，19 路）。已下 ' + ctx.moveNo + ' 手。');
      if (!ctx.over) lines.push('现在轮到' + (ctx.turn === 1 ? '黑' : '白') + '方下。');
      else lines.push('对局已经结束。');
    } else {
      lines.push('用户执' + human + '，对手是本地 AI（离线 MCTS，棋力约业余 10~20 级）。已下 ' + ctx.moveNo + ' 手。');
      if (!ctx.over) lines.push('现在轮到' + (ctx.turn === 1 ? '黑' : '白') + '方下。');
      else lines.push('对局已经结束。');
    }
    if (ctx.lastMove) lines.push('最后一手：' + ctx.lastMove + '。');
    lines.push('棋盘（X=黑，O=白，.=空，坐标：列 A-T 跳过 I，行从上到下 ' + size + '→1）：');
    lines.push(boardAscii(board));
    if (ctx.moves && ctx.moves.length) lines.push('最近的手数：' + movesText(ctx.moves, size, 16) + '。');
    if (ctx.analysis && ctx.analysis.candidates && ctx.analysis.candidates.length) {
      var kata = isKata(ctx.analysis);
      var cands = ctx.analysis.candidates.slice(0, 3).map(function (c) {
        var lb = c.move < 0 ? '停一手' : coordLabel(size, c.move % size, (c.move / size) | 0);
        if (kata) {
          return lb + '（黑棋胜率 ' + (c.winrate * 100).toFixed(1) + '%' +
            (typeof c.scoreLead === 'number' ? '，黑棋目差 ' + (c.scoreLead >= 0 ? '+' : '') + c.scoreLead.toFixed(1) : '') +
            (c.pv && c.pv.length ? '，参考变化 ' + c.pv.slice(0, 5).join(' ') : '') + '）';
        }
        return lb + '（黑棋胜率 ' + (c.winrate * 100).toFixed(1) + '%，' + c.visits + ' 次模拟）';
      });
      if (kata) {
        lines.push('KataGo 候选点（胜率与目差都是黑棋视角；目差正数=黑棋领先，负数=黑棋落后）：' + cands.join('；') + '。');
      } else {
        lines.push('本地 MCTS 候选点（胜率是对当前局面的估计，粗糙但可参考）：' + cands.join('；') + '。');
      }
    }
    if (ctx.curveText) {
      lines.push('');
      lines.push(ctx.curveText);
      lines.push('（曲线是逐手粗估，单点有波动；以趋势为准，别把每个点都当成精确结论。）');
    }
    if (ctx.puzzleGoal) lines.push('题目目标：' + ctx.puzzleGoal + '。');
    return lines.join('\n');
  }

  function systemPrompt(ctx) {
    return [
      '你是一位耐心、务实的围棋教练，学生是业余 10~15 级的成年爱好者，学棋是为了开心和慢慢进步。',
      '讲棋规则：',
      '1. 先说结论，再讲原因；用大白话，少用术语，必须用的术语要顺手解释。',
      '2. 只依据给出的棋盘和候选点说话，不要编造没有出现的坐标或变化；不确定就直说。',
      '3. 坐标使用 A-T（跳过 I），例如 D4、Q16。',
      '4. 回答一般控制在 200 字以内；用户明确要求展开时再写长。',
      '5. 你不是对弈引擎，不负责下棋；用户问「怎么下」时，可以结合候选点给出建议。',
      '6. 如果局面里有明显的吃子/被打吃/断点，优先提醒；如果没有，就讲方向和效率。',
      (ctx && ctx.engine === 'katago'
        ? '7. 这盘棋是 19 路，分析来自 KataGo：胜率与目差均为黑棋视角，目差正数表示黑棋领先；参考变化是引擎给出的后续下法，讲的时候可以说「AI 参考变化是…」。'
        : '7. 这盘棋的分析来自手机本地的轻量 MCTS，胜率只是粗略估计，不要把胜率当成绝对结论。'),
      (ctx && ctx.curveText
        ? '8. 如果下面给了「逐手胜率曲线 / 失误手」，点评时先点名最值得改的那一手（第几手、胜率掉了多少），再解释原因；不要从头到尾罗列整条曲线。'
        : ''),
      '',
      contextText(ctx)
    ].join('\n');
  }

  /* ---------------- 流式聊天（OpenAI 兼容） ---------------- */

  function endpoint(cfg) {
    var base = String(cfg.base || '').trim().replace(/\/+$/, '');
    if (!base) throw new Error('还没有填 API 地址');
    if (/\/chat\/completions$/.test(base)) return base;
    return base + '/chat/completions';
  }

  function friendlyError(status, body) {
    var msg = '';
    try {
      var j = JSON.parse(body);
      msg = (j.error && (j.error.message || j.error.code)) || j.message || '';
    } catch (e) { msg = String(body || '').slice(0, 160); }
    if (status === 401) return 'API Key 不对或已失效（401）。' + (msg ? ' ' + msg : '');
    if (status === 402 || status === 429) return '额度不足或请求太频繁（' + status + '）。' + (msg ? ' ' + msg : '');
    if (status === 404) return '接口地址或模型名不对（404）。检查 Base URL 和模型名。' + (msg ? ' ' + msg : '');
    return '请求失败（' + status + '）。' + (msg ? ' ' + msg : '');
  }

  function streamChat(cfg, messages, opts) {
    opts = opts || {};
    var onDelta = opts.onDelta || function () {};
    var signal = opts.signal;
    var url;
    try { url = endpoint(cfg); } catch (e) { return Promise.reject(e); }

    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + (cfg.key || 'token')
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: messages,
        stream: true,
        temperature: 0.6,
        max_tokens: opts.maxTokens || 800
      }),
      signal: signal
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (t) { throw new Error(friendlyError(res.status, t)); });
      }
      var ctype = (res.headers.get('content-type') || '');
      if (ctype.indexOf('text/event-stream') < 0) {
        // 有些代理会忽略 stream，直接返回 JSON
        return res.json().then(function (j) {
          var text = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
          if (!text) throw new Error('模型没有返回内容');
          onDelta(text);
          return text;
        });
      }
      var reader = res.body.getReader();
      var dec = new TextDecoder();
      var buf = '';
      var full = '';
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return full;
          buf += dec.decode(r.value, { stream: true });
          var lines = buf.split('\n');
          buf = lines.pop();
          for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line || line.indexOf('data:') !== 0) continue;
            var data = line.slice(5).trim();
            if (data === '[DONE]') continue;
            try {
              var j = JSON.parse(data);
              var d = j.choices && j.choices[0] && j.choices[0].delta;
              if (d && d.content) { full += d.content; onDelta(d.content); }
            } catch (e) { /* 忽略半行 */ }
          }
          return pump();
        });
      }
      return pump().then(function (t) {
        if (!t) throw new Error('模型没有返回内容');
        return t;
      });
    });
  }

  /* 测试连接：发一条 1 token 的请求 */
  function testConnection(cfg) {
    var url;
    try { url = endpoint(cfg); } catch (e) { return Promise.resolve({ ok: false, msg: e.message }); }
    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + (cfg.key || 'token')
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: 'user', content: 'ping' }],
        stream: false,
        max_tokens: 1
      })
    }).then(function (res) {
      if (!res.ok) return res.text().then(function (t) { return { ok: false, msg: friendlyError(res.status, t) }; });
      return res.text().then(function () { return { ok: true, msg: '连接成功，模型有响应' }; });
    }).catch(function (err) {
      return { ok: false, msg: '连不上：' + (err && err.message ? err.message : '网络错误') + '（可能是网络或跨域限制，可换 DeepSeek / 检查地址）' };
    });
  }

  global.Coach = {
    PRESETS: PRESETS,
    coordLabel: coordLabel,
    regionName: regionName,
    moveTags: moveTags,
    openingMoves: openingMoves,
    sourceLabel: sourceLabel,
    candidatesFromAnalysis: candidatesFromAnalysis,
    explainLocal: explainLocal,
    contextText: contextText,
    systemPrompt: systemPrompt,
    streamChat: streamChat,
    testConnection: testConnection,
    endpoint: endpoint
  };
})(window);
