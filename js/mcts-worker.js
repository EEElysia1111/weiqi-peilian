/* 离线 AI 的 Web Worker 包装：页面不卡，思考时动画照常跑 */
importScripts('mcts.js');

self.onmessage = function (e) {
  var d = e.data;
  try {
    var fb = new GoMcts.FastBoard(d.size);
    fb.g.set(d.grid);
    var res = GoMcts.search(fb, d.color, { timeMs: d.timeMs, komi: d.komi });
    self.postMessage({ id: d.id, res: res, error: null });
  } catch (err) {
    self.postMessage({ id: d.id, res: null, error: String(err && err.message || err) });
  }
};
