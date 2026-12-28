/* stockfish-bridge.js — lazy Web Worker wrapper around Stockfish 19 (lite, single-threaded).
   Static files live in engine/; no server, no COOP/COEP headers needed.
   Exposes window.ChessStockfish.requestMove(state, elo, legalMoves) -> Promise<move|null>. */
(function (global) {
  'use strict';

  var WORKER_URL = 'engine/stockfish-19-lite-single.js';
  var INIT_TIMEOUT_MS = 12000;
  var MOVE_TIMEOUT_MS = 4000;
  var MAX_ELO = 3200;
  var MIN_ELO = 100;

  var worker = null;
  var readyResolve = null;
  var readyReject = null;
  var readyPromise = null;
  var lines = [];
  var waiters = [];
  var chain = Promise.resolve();

  function enqueue(task) {
    var run = function () { return task(); };
    var p = chain.then(run, run);
    chain = p.then(function () {}, function () {});
    return p;
  }

  function emitLine(line) {
    lines.push(line);
    if (lines.length > 200) lines.shift();
    for (var i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].test(line)) {
        var w = waiters.splice(i, 1)[0];
        w.resolve(line);
      }
    }
  }

  function ensureWorker() {
    if (readyPromise) return readyPromise;
    readyPromise = new Promise(function (resolve, reject) {
      readyResolve = resolve;
      readyReject = reject;
      try {
        worker = new Worker(WORKER_URL);
      } catch (err) {
        reject(err);
        return;
      }
      worker.onmessage = function (ev) {
        var data = ev && ev.data;
        var text = typeof data === 'string' ? data : (data && data.line) || '';
        if (typeof text !== 'string' || !text) return;
        emitLine(text.trim());
        if (text.indexOf('uciok') !== -1 && readyResolve) {
          var r = readyResolve;
          readyResolve = null;
          readyReject = null;
          r(worker);
        }
      };
      worker.onerror = function (err) {
        if (readyReject) {
          var rj = readyReject;
          readyResolve = null;
          readyReject = null;
          rj(err);
        }
        waiters.forEach(function (w) { w.resolve(''); });
        waiters = [];
      };
      worker.postMessage('uci');
    });
    var timer = new Promise(function (_, reject) {
      setTimeout(function () { reject(new Error('stockfish init timeout')); }, INIT_TIMEOUT_MS);
    });
    readyPromise = Promise.race([readyPromise, timer]);
    readyPromise.catch(function () { /* caller handles fallback */ });
    return readyPromise;
  }

  function waitFor(test, ms) {
    for (var i = lines.length - 1; i >= 0; i--) {
      if (test(lines[i])) return Promise.resolve(lines[i]);
    }
    return new Promise(function (resolve) {
      var entry = { test: test, resolve: resolve };
      waiters.push(entry);
      setTimeout(function () {
        var idx = waiters.indexOf(entry);
        if (idx !== -1) {
          waiters.splice(idx, 1);
          resolve('');
        }
      }, ms);
    });
  }

  function stateToFen(state) {
    var rows = [];
    for (var r = 0; r < 8; r++) {
      var row = '';
      var empty = 0;
      for (var c = 0; c < 8; c++) {
        var p = state.board[r][c];
        if (!p) { empty++; continue; }
        if (empty) { row += empty; empty = 0; }
        row += p.color === 'w' ? p.type.toUpperCase() : p.type;
      }
      if (empty) row += empty;
      rows.push(row);
    }
    var castling = '';
    if (state.castling.wK) castling += 'K';
    if (state.castling.wQ) castling += 'Q';
    if (state.castling.bK) castling += 'k';
    if (state.castling.bQ) castling += 'q';
    if (!castling) castling = '-';
    var ep = state.ep ? ('abcdefgh'[state.ep.c] + (8 - state.ep.r)) : '-';
    return rows.join('/') + ' ' + state.turn + ' ' + castling + ' ' + ep + ' ' +
           (state.halfmove || 0) + ' ' + (state.fullmove || 1);
  }

  function parseUciMove(uci, legalMoves) {
    if (!uci || uci.length < 4) return null;
    var fc = uci.charCodeAt(0) - 97;
    var fr = 8 - parseInt(uci[1], 10);
    var tc = uci.charCodeAt(2) - 97;
    var tr = 8 - parseInt(uci[3], 10);
    var promo = uci.length > 4 ? uci[4].toLowerCase() : null;
    for (var i = 0; i < legalMoves.length; i++) {
      var m = legalMoves[i];
      if (m.from[0] !== fr || m.from[1] !== fc || m.to[0] !== tr || m.to[1] !== tc) continue;
      if (promo) {
        if (m.promotion !== promo) continue;
      } else if (m.promotion) {
        continue;
      }
      return m;
    }
    return null;
  }

  function strengthFor(elo) {
    elo = Math.max(MIN_ELO, Math.min(MAX_ELO, elo));
    if (elo >= 3150) {
      return { limit: false, skill: 20, movetime: 900, blunder: 0 };
    }
    if (elo >= 1320) {
      var t = (elo - 1320) / (3150 - 1320);
      return { limit: true, elo: Math.min(3190, Math.round(elo / 10) * 10), skill: 20, movetime: Math.round(450 + 350 * t), blunder: 0 };
    }
    var k = (elo - MIN_ELO) / (1320 - MIN_ELO); // 0..1
    return { limit: false, skill: Math.max(0, Math.round(k * 6)), movetime: 120, blunder: 0.7 * (1 - k) };
  }

  function runSearch(state, legalMoves, configs, movetime) {
    return ensureWorker().then(function (w) {
      configs.forEach(function (cmd) { w.postMessage(cmd); });
      lines.length = 0; // drop any previous bestmove so the waiter sees only this search
      w.postMessage('position fen ' + stateToFen(state));
      w.postMessage('go movetime ' + movetime);
      return waitFor(function (line) { return line.indexOf('bestmove ') === 0; }, MOVE_TIMEOUT_MS)
        .then(function (line) {
          var parts = line.split(/\s+/);
          if (parts.length < 2 || parts[1] === '(none)') return null;
          return parseUciMove(parts[1], legalMoves);
        });
    });
  }

  function parseInfoScore(line, legalMoves) {
    if (line.indexOf('info ') !== 0) return null;
    var tokens = line.split(/\s+/);
    var multipv = 1;
    var score = null;
    var uci = null;
    for (var i = 1; i < tokens.length; i++) {
      if (tokens[i] === 'multipv') {
        multipv = parseInt(tokens[i + 1], 10) || 1;
      } else if (tokens[i] === 'score') {
        var kind = tokens[i + 1];
        var value = parseInt(tokens[i + 2], 10);
        if (isNaN(value)) continue;
        if (kind === 'cp') {
          score = value;
        } else if (kind === 'mate') {
          score = value > 0 ? 100000 - value * 100 : -(100000 - (-value) * 100);
        }
      } else if (tokens[i] === 'pv') {
        if (i + 1 < tokens.length) uci = tokens[i + 1];
        break;
      }
    }
    if (score === null || !uci) return null;
    var move = parseUciMove(uci, legalMoves);
    if (!move) return null;
    return { multipv: multipv, score: score, move: move };
  }

  function runMultiSearch(state, legalMoves, configs, movetime) {
    return ensureWorker().then(function (w) {
      configs.forEach(function (cmd) { w.postMessage(cmd); });
      lines.length = 0;
      w.postMessage('position fen ' + stateToFen(state));
      w.postMessage('go movetime ' + movetime);
      return waitFor(function (line) { return line.indexOf('bestmove ') === 0; }, MOVE_TIMEOUT_MS)
        .then(function () {
          var byRank = {};
          for (var i = 0; i < lines.length; i++) {
            var info = parseInfoScore(lines[i], legalMoves);
            if (info) byRank[info.multipv] = info;
          }
          return byRank;
        });
    });
  }

  function requestMove(state, elo, legalMoves) {
    if (!legalMoves || !legalMoves.length) return Promise.resolve(null);
    return enqueue(function () {
      var cfg = strengthFor(elo);
      if (Math.random() < cfg.blunder) {
        return legalMoves[Math.floor(Math.random() * legalMoves.length)];
      }
      var cmds = [
        'setoption name UCI_LimitStrength value ' + (cfg.limit ? 'true' : 'false'),
        'setoption name MultiPV value 1',
      ];
      if (cfg.limit) cmds.push('setoption name UCI_Elo value ' + cfg.elo);
      cmds.push('setoption name Skill Level value ' + cfg.skill);
      return runSearch(state, legalMoves, cmds, cfg.movetime).then(function (mv) {
        return mv || legalMoves[Math.floor(Math.random() * legalMoves.length)];
      });
    });
  }

  // Full-strength best move for the position, used by Tiltfish to judge the player's move.
  function requestBest(state, legalMoves, movetime) {
    if (!legalMoves || !legalMoves.length) return Promise.resolve(null);
    return enqueue(function () {
      var cmds = [
        'setoption name UCI_LimitStrength value false',
        'setoption name MultiPV value 1',
        'setoption name Skill Level value 20',
      ];
      return runSearch(state, legalMoves, cmds, movetime || 200);
    });
  }

  // Scores every legal root move with MultiPV and returns the lowest-scoring one.
  function requestWorst(state, legalMoves, movetime) {
    if (!legalMoves || !legalMoves.length) return Promise.resolve(null);
    if (legalMoves.length === 1) return Promise.resolve(legalMoves[0]);
    return enqueue(function () {
      var cmds = [
        'setoption name UCI_LimitStrength value false',
        'setoption name Skill Level value 20',
        'setoption name MultiPV value ' + legalMoves.length,
      ];
      return runMultiSearch(state, legalMoves, cmds, movetime || 450).then(function (byRank) {
        var worst = null;
        for (var key in byRank) {
          if (!Object.prototype.hasOwnProperty.call(byRank, key)) continue;
          var info = byRank[key];
          if (!worst || info.score < worst.score) worst = info;
        }
        if (worker) worker.postMessage('setoption name MultiPV value 1');
        return worst ? worst.move : null;
      });
    });
  }

  function preload() {
    return ensureWorker().catch(function () { return null; });
  }

  global.ChessStockfish = {
    requestMove: requestMove,
    requestBest: requestBest,
    requestWorst: requestWorst,
    preload: preload,
    strengthFor: strengthFor,
    stateToFen: stateToFen,
  };
})(window);
