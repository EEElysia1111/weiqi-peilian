/* 本地存储：设置、当前对局、历史棋谱、统计（全部只存在本机浏览器） */
(function (global) {
  'use strict';

  var KEY = {
    settings: 'weiqi.settings.v1',
    games: 'weiqi.games.v1',
    current: 'weiqi.current.v1'
  };

  var DEFAULT_SETTINGS = {
    aiSpeed: 'normal',      // fast | normal | slow
    confirmMove: false,     // 落子二次确认
    sound: true,
    showCoords: true,
    lastSize: 9,
    lastColor: 1,
    localLevel: 'rookie',   // 本地 AI 难度：rookie 入门 | easy 简单 | normal 标准
    aiRank19: 'rank_20k',   // 19 路电脑 AI 的人类棋风档位
    bridge: { url: '', token: '' },  // 电脑引擎地址（APK 用）与配对令牌
    llm: {
      preset: 'deepseek',
      base: 'https://api.deepseek.com',
      model: 'deepseek-flash',
      key: ''
    }
  };

  function read(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function mergeSettings(saved) {
    var s = clone(DEFAULT_SETTINGS);
    if (!saved || typeof saved !== 'object') return s;
    Object.keys(s).forEach(function (k) {
      if (k === 'llm' || k === 'bridge') return;
      if (saved[k] !== undefined) s[k] = saved[k];
    });
    if (saved.llm && typeof saved.llm === 'object') {
      Object.keys(DEFAULT_SETTINGS.llm).forEach(function (k) {
        if (saved.llm[k] !== undefined) s.llm[k] = saved.llm[k];
      });
    }
    if (saved.bridge && typeof saved.bridge === 'object') {
      Object.keys(DEFAULT_SETTINGS.bridge).forEach(function (k) {
        if (saved.bridge[k] !== undefined) s.bridge[k] = saved.bridge[k];
      });
    }
    return s;
  }

  var Store = {
    KEY: KEY,
    defaultSettings: DEFAULT_SETTINGS,

    getSettings: function () {
      return mergeSettings(read(KEY.settings, null));
    },
    saveSettings: function (settings) {
      write(KEY.settings, settings);
    },

    listGames: function () {
      var list = read(KEY.games, []);
      return Array.isArray(list) ? list : [];
    },
    saveGames: function (list) {
      write(KEY.games, list.slice(0, 80));
    },
    addGame: function (game) {
      var list = Store.listGames();
      list.unshift(game);
      Store.saveGames(list);
    },
    getGame: function (id) {
      return Store.listGames().filter(function (g) { return g.id === id; })[0] || null;
    },
    removeGame: function (id) {
      Store.saveGames(Store.listGames().filter(function (g) { return g.id !== id; }));
    },

    getCurrent: function () {
      var cur = read(KEY.current, null);
      return cur && cur.moves ? cur : null;
    },
    saveCurrent: function (game) {
      write(KEY.current, game);
    },
    clearCurrent: function () {
      try { localStorage.removeItem(KEY.current); } catch (e) {}
    },

    stats: function () {
      var games = Store.listGames();
      var finished = games.filter(function (g) {
        return g.result === 'win' || g.result === 'lose' || g.result === 'resign';
      });
      var wins = finished.filter(function (g) { return g.result === 'win'; }).length;
      var losses = finished.length - wins;
      return {
        total: finished.length,
        wins: wins,
        losses: losses,
        winRate: finished.length ? Math.round(wins / finished.length * 100) : 0
      };
    },

    clearAll: function () {
      try {
        localStorage.removeItem(KEY.games);
        localStorage.removeItem(KEY.current);
      } catch (e) {}
    }
  };

  global.Store = Store;
})(window);
