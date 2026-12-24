/* timmy.js — Little Timmy, a ~300 elo bot who bends the rules when he is losing.
   Normal play is noisy material greed. When he is down material he may use one of
   a few limited "rule breaks": rook walks diagonally, bishop stampedes straight,
   queen hops like a knight, pawn slips sideways. Cheats land only on safe squares
   and never leave his own king in check. When he has no legal moves the game is
   already over, so he can always be checkmated. */
(function (global) {
  'use strict';

  const E = global.ChessEngine;
  const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const KNIGHT_STEPS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];

  const MAX_CHEATS = 3;        // per game
  const CHEAT_COOLDOWN = 3;    // fullmoves between cheats (his turns)
  const LOSING_THRESHOLD = -200;
  const NOISE = 260;           // normal-move randomness: keeps him around 300 elo

  const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const opposite = color => (color === 'w' ? 'b' : 'w');

  function materialFor(state, color) {
    let total = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = state.board[r][c];
        if (!piece || piece.type === 'k') continue;
        total += (piece.color === color ? 1 : -1) * E.VALUE[piece.type];
      }
    }
    return total;
  }

  function rawMove(fr, fc, tr, tc) {
    return { from: [fr, fc], to: [tr, tc], promotion: null, castle: null, ep: false, double: false };
  }

  /* ---------- illegal-but-plausible moves ---------- */

  function ruleBreakMoves(state, r, c, piece) {
    const board = state.board;
    const out = [];

    const addSlide = dirs => {
      for (const [dr, dc] of dirs) {
        let nr = r + dr, nc = c + dc;
        while (inside(nr, nc)) {
          const target = board[nr][nc];
          if (target && target.color === piece.color) break;
          if (!target || target.type !== 'k') out.push(rawMove(r, c, nr, nc));
          if (target) break;
          nr += dr;
          nc += dc;
        }
      }
    };

    const addJump = steps => {
      for (const [dr, dc] of steps) {
        const nr = r + dr, nc = c + dc;
        if (!inside(nr, nc)) continue;
        const target = board[nr][nc];
        if (target && target.color === piece.color) continue;
        if (target && target.type === 'k') continue;
        out.push(rawMove(r, c, nr, nc));
      }
    };

    if (piece.type === 'r') addSlide(BISHOP_DIRS);       // rook walks diagonally
    else if (piece.type === 'b') addSlide(ROOK_DIRS);    // bishop stampedes straight
    else if (piece.type === 'q') addJump(KNIGHT_STEPS);  // queen hops like a knight
    else if (piece.type === 'p') {
      for (const dc of [-1, 1]) {
        const nc = c + dc;
        if (inside(r, nc) && !board[r][nc]) out.push(rawMove(r, c, r, nc)); // pawn slips sideways
      }
    }
    return out;
  }

  function pickCheat(state, color) {
    const opp = opposite(color);
    const candidates = [];

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = state.board[r][c];
        if (!piece || piece.color !== color) continue;
        for (const move of ruleBreakMoves(state, r, c, piece)) {
          const ns = E.makeMove(state, move);
          if (E.inCheck(ns, color)) continue;                               // never leave his own king hanging
          if (E.isAttacked(ns.board, move.to[0], move.to[1], opp)) continue; // must land on a safe square
          const score = materialFor(ns, color) + Math.random() * 140;
          candidates.push({ move, score });
        }
      }
    }

    if (!candidates.length) return null;
    candidates.sort((a, b) => b.score - a.score);
    const pool = candidates.slice(0, Math.min(4, candidates.length));
    return pool[Math.floor(Math.random() * pool.length)].move;
  }

  function wantsToCheat(state, color, memory) {
    const used = memory.cheats || 0;
    if (used >= MAX_CHEATS) return false;
    const last = memory.lastCheatMove == null ? -99 : memory.lastCheatMove;
    if (state.fullmove - last < CHEAT_COOLDOWN) return false;
    const balance = materialFor(state, color);
    if (balance > LOSING_THRESHOLD) return false;
    const desperation = Math.min(1, -balance / 600);
    return Math.random() < 0.55 + 0.3 * desperation;
  }

  /* ---------- normal weak play ---------- */

  function pickNormal(state, legal, color) {
    let best = [];
    let bestScore = -Infinity;
    for (const move of legal) {
      const ns = E.makeMove(state, move);
      const score = materialFor(ns, color) + (Math.random() - 0.5) * NOISE;
      if (score > bestScore) {
        bestScore = score;
        best = [move];
      } else if (score === bestScore) {
        best.push(move);
      }
    }
    return best[Math.floor(Math.random() * best.length)];
  }

  /* ---------- entry point ---------- */

  function chooseMove(state, options) {
    const opts = options || {};
    const color = opts.color || state.turn;
    const memory = opts.memory || {};

    const legal = E.legalMoves(state);
    if (!legal.length) return { move: null, cheat: false }; // checkmate/stalemate: he never cheats out of it

    if (wantsToCheat(state, color, memory)) {
      const cheat = pickCheat(state, color);
      if (cheat) {
        memory.cheats = (memory.cheats || 0) + 1;
        memory.lastCheatMove = state.fullmove;
        return { move: cheat, cheat: true };
      }
    }

    return { move: pickNormal(state, legal, color), cheat: false };
  }

  global.TimmyBot = { chooseMove, materialFor, MAX_CHEATS };
})(window);
