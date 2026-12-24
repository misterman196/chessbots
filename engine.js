/* engine.js — chess rules, legal move generation, SAN, and a small search.
   Pure functions over a plain state object: no DOM.
   State: { board[8][8] of {type,color}|null, turn, castling{wK,wQ,bK,bQ}, ep{r,c}|null, halfmove, fullmove }
   Board indexing: row 0 = rank 8, row 7 = rank 1, col 0 = file a. */
(function (global) {
  'use strict';

  const FILES = 'abcdefgh';
  const BACK_RANK = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  const KNIGHT_STEPS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  const KING_STEPS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const QUEEN_DIRS = ROOK_DIRS.concat(BISHOP_DIRS);
  const PROMOTIONS = ['q', 'r', 'b', 'n'];
  const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

  const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const opposite = color => (color === 'w' ? 'b' : 'w');
  const squareName = (r, c) => FILES[c] + (8 - r);

  function mkMove(fr, fc, tr, tc, extra) {
    return Object.assign(
      { from: [fr, fc], to: [tr, tc], promotion: null, castle: null, ep: false, double: false },
      extra || {}
    );
  }

  /* ---------- setup ---------- */

  function initialState() {
    const board = Array.from({ length: 8 }, () => Array(8).fill(null));
    for (let c = 0; c < 8; c++) {
      board[0][c] = { type: BACK_RANK[c], color: 'b' };
      board[1][c] = { type: 'p', color: 'b' };
      board[6][c] = { type: 'p', color: 'w' };
      board[7][c] = { type: BACK_RANK[c], color: 'w' };
    }
    return {
      board,
      turn: 'w',
      castling: { wK: true, wQ: true, bK: true, bQ: true },
      ep: null,
      halfmove: 0,
      fullmove: 1,
    };
  }

  function cloneState(s) {
    return {
      board: s.board.map(row => row.map(p => (p ? { type: p.type, color: p.color } : null))),
      turn: s.turn,
      castling: { wK: s.castling.wK, wQ: s.castling.wQ, bK: s.castling.bK, bQ: s.castling.bQ },
      ep: s.ep ? { r: s.ep.r, c: s.ep.c } : null,
      halfmove: s.halfmove,
      fullmove: s.fullmove,
    };
  }

  /* ---------- attack detection ---------- */

  function isAttacked(board, r, c, by) {
    // Pawns: a pawn of colour `by` sits one step "behind" the target square.
    const pawnRow = r + (by === 'w' ? 1 : -1);
    for (const dc of [-1, 1]) {
      const pc = c + dc;
      if (inside(pawnRow, pc)) {
        const p = board[pawnRow][pc];
        if (p && p.color === by && p.type === 'p') return true;
      }
    }

    for (const [dr, dc] of KNIGHT_STEPS) {
      const nr = r + dr, nc = c + dc;
      if (!inside(nr, nc)) continue;
      const p = board[nr][nc];
      if (p && p.color === by && p.type === 'n') return true;
    }

    for (const [dr, dc] of KING_STEPS) {
      const nr = r + dr, nc = c + dc;
      if (!inside(nr, nc)) continue;
      const p = board[nr][nc];
      if (p && p.color === by && p.type === 'k') return true;
    }

    const slide = (dirs, types) => {
      for (const [dr, dc] of dirs) {
        let nr = r + dr, nc = c + dc;
        while (inside(nr, nc)) {
          const p = board[nr][nc];
          if (p) {
            if (p.color === by && types.includes(p.type)) return true;
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
      return false;
    };

    if (slide(ROOK_DIRS, ['r', 'q'])) return true;
    if (slide(BISHOP_DIRS, ['b', 'q'])) return true;
    return false;
  }

  function findKing(board, color) {
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (p && p.color === color && p.type === 'k') return [r, c];
      }
    }
    return null;
  }

  function inCheck(state, color) {
    const king = findKing(state.board, color);
    if (!king) return false;
    return isAttacked(state.board, king[0], king[1], opposite(color));
  }

  /* ---------- pseudo-legal move generation ---------- */

  function pawnPush(moves, fr, fc, tr, tc, promoRow, extra) {
    if (tr === promoRow) {
      for (const promotion of PROMOTIONS) {
        moves.push(mkMove(fr, fc, tr, tc, Object.assign({ promotion }, extra || {})));
      }
    } else {
      moves.push(mkMove(fr, fc, tr, tc, extra));
    }
  }

  function pawnMoves(state, r, c, color, moves) {
    const board = state.board;
    const dir = color === 'w' ? -1 : 1;
    const startRow = color === 'w' ? 6 : 1;
    const promoRow = color === 'w' ? 0 : 7;
    const oneR = r + dir;

    if (inside(oneR, c) && !board[oneR][c]) {
      pawnPush(moves, r, c, oneR, c, promoRow, {});
      const twoR = r + 2 * dir;
      if (r === startRow && inside(twoR, c) && !board[twoR][c]) {
        moves.push(mkMove(r, c, twoR, c, { double: true }));
      }
    }

    for (const dc of [-1, 1]) {
      const nc = c + dc;
      if (!inside(oneR, nc)) continue;
      const target = board[oneR][nc];
      if (target && target.color !== color) {
        pawnPush(moves, r, c, oneR, nc, promoRow, {});
      } else if (!target && state.ep && state.ep.r === oneR && state.ep.c === nc) {
        const adjacent = board[r][nc];
        if (adjacent && adjacent.type === 'p' && adjacent.color !== color) {
          moves.push(mkMove(r, c, oneR, nc, { ep: true }));
        }
      }
    }
  }

  function stepMoves(board, r, c, color, steps, moves) {
    for (const [dr, dc] of steps) {
      const nr = r + dr, nc = c + dc;
      if (!inside(nr, nc)) continue;
      const target = board[nr][nc];
      if (!target || target.color !== color) moves.push(mkMove(r, c, nr, nc, {}));
    }
  }

  function slideMoves(board, r, c, color, dirs, moves) {
    for (const [dr, dc] of dirs) {
      let nr = r + dr, nc = c + dc;
      while (inside(nr, nc)) {
        const target = board[nr][nc];
        if (!target) {
          moves.push(mkMove(r, c, nr, nc, {}));
        } else {
          if (target.color !== color) moves.push(mkMove(r, c, nr, nc, {}));
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  }

  function kingMoves(state, r, c, color, moves) {
    const board = state.board;
    stepMoves(board, r, c, color, KING_STEPS, moves);

    const home = color === 'w' ? 7 : 0;
    if (r !== home || c !== 4) return;
    const enemy = opposite(color);

    const empty = (rr, cc) => !board[rr][cc];
    const rook = (rr, cc) => {
      const p = board[rr][cc];
      return p && p.type === 'r' && p.color === color;
    };

    if (state.castling[color + 'K'] &&
        empty(home, 5) && empty(home, 6) && rook(home, 7) &&
        !isAttacked(board, home, 4, enemy) &&
        !isAttacked(board, home, 5, enemy) &&
        !isAttacked(board, home, 6, enemy)) {
      moves.push(mkMove(r, c, home, 6, { castle: 'K' }));
    }
    if (state.castling[color + 'Q'] &&
        empty(home, 1) && empty(home, 2) && empty(home, 3) && rook(home, 0) &&
        !isAttacked(board, home, 4, enemy) &&
        !isAttacked(board, home, 3, enemy) &&
        !isAttacked(board, home, 2, enemy)) {
      moves.push(mkMove(r, c, home, 2, { castle: 'Q' }));
    }
  }

  function pseudoMoves(state, color) {
    const board = state.board;
    const moves = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (!piece || piece.color !== color) continue;
        switch (piece.type) {
          case 'p': pawnMoves(state, r, c, color, moves); break;
          case 'n': stepMoves(board, r, c, color, KNIGHT_STEPS, moves); break;
          case 'b': slideMoves(board, r, c, color, BISHOP_DIRS, moves); break;
          case 'r': slideMoves(board, r, c, color, ROOK_DIRS, moves); break;
          case 'q': slideMoves(board, r, c, color, QUEEN_DIRS, moves); break;
          case 'k': kingMoves(state, r, c, color, moves); break;
        }
      }
    }
    return moves;
  }

  /* ---------- state transitions ---------- */

  function makeMove(s, move) {
    const ns = cloneState(s);
    const fr = move.from[0], fc = move.from[1];
    const tr = move.to[0], tc = move.to[1];
    const piece = ns.board[fr][fc];
    if (!piece) return ns;

    const captured = ns.board[tr][tc];
    const moved = { type: move.promotion ? move.promotion : piece.type, color: piece.color };
    ns.board[fr][fc] = null;
    ns.board[tr][tc] = moved;

    if (move.ep) ns.board[fr][tc] = null;

    if (move.castle) {
      const row = piece.color === 'w' ? 7 : 0;
      if (move.castle === 'K') {
        ns.board[row][5] = ns.board[row][7];
        ns.board[row][7] = null;
      } else {
        ns.board[row][3] = ns.board[row][0];
        ns.board[row][0] = null;
      }
    }

    if (piece.type === 'k') {
      ns.castling[piece.color + 'K'] = false;
      ns.castling[piece.color + 'Q'] = false;
    }
    if (piece.type === 'r') {
      if (fr === 7 && fc === 0) ns.castling.wQ = false;
      if (fr === 7 && fc === 7) ns.castling.wK = false;
      if (fr === 0 && fc === 0) ns.castling.bQ = false;
      if (fr === 0 && fc === 7) ns.castling.bK = false;
    }
    if (captured && captured.type === 'r') {
      if (tr === 7 && tc === 0) ns.castling.wQ = false;
      if (tr === 7 && tc === 7) ns.castling.wK = false;
      if (tr === 0 && tc === 0) ns.castling.bQ = false;
      if (tr === 0 && tc === 7) ns.castling.bK = false;
    }

    ns.ep = move.double ? { r: (fr + tr) / 2, c: fc } : null;
    ns.halfmove = (piece.type === 'p' || captured || move.ep) ? 0 : s.halfmove + 1;
    if (s.turn === 'b') ns.fullmove = s.fullmove + 1;
    ns.turn = opposite(s.turn);
    return ns;
  }

  /* ---------- legal moves ---------- */

  function legalMoves(s, color) {
    const mover = color || s.turn;
    const legal = [];
    for (const move of pseudoMoves(s, mover)) {
      const ns = makeMove(s, move);
      if (!inCheck(ns, mover)) legal.push(move);
    }
    return legal;
  }

  /* ---------- status ---------- */

  function insufficientMaterial(state) {
    const board = state.board;
    let minors = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (!piece || piece.type === 'k') continue;
        if (piece.type === 'p' || piece.type === 'r' || piece.type === 'q') return false;
        minors++;
      }
    }
    return minors <= 1;
  }

  function gameStatus(state) {
    const moves = legalMoves(state);
    const check = inCheck(state, state.turn);
    let over = false, result = null, reason = null;

    if (moves.length === 0) {
      over = true;
      if (check) {
        reason = 'checkmate';
        result = state.turn === 'w' ? '0-1' : '1-0';
      } else {
        reason = 'stalemate';
        result = '1/2-1/2';
      }
    } else if (state.halfmove >= 100) {
      over = true;
      reason = 'fifty-move';
      result = '1/2-1/2';
    } else if (insufficientMaterial(state)) {
      over = true;
      reason = 'insufficient';
      result = '1/2-1/2';
    }

    return { moves, check, over, result, reason };
  }

  /* ---------- SAN ---------- */

  function toSan(s, move, legal) {
    const piece = s.board[move.from[0]][move.from[1]];
    let san = '';

    if (move.castle === 'K') {
      san = 'O-O';
    } else if (move.castle === 'Q') {
      san = 'O-O-O';
    } else if (piece.type === 'p') {
      if (s.board[move.to[0]][move.to[1]] || move.ep) san += FILES[move.from[1]] + 'x';
      san += squareName(move.to[0], move.to[1]);
      if (move.promotion) san += '=' + move.promotion.toUpperCase();
    } else {
      const letter = piece.type.toUpperCase();
      const rivals = (legal || []).filter(other => {
        if (other.from[0] === move.from[0] && other.from[1] === move.from[1]) return false;
        if (other.to[0] !== move.to[0] || other.to[1] !== move.to[1]) return false;
        const p = s.board[other.from[0]][other.from[1]];
        return p && p.type === piece.type && p.color === piece.color;
      });

      let disambiguation = '';
      if (rivals.length) {
        const sameFile = rivals.some(other => other.from[1] === move.from[1]);
        const sameRank = rivals.some(other => other.from[0] === move.from[0]);
        if (!sameFile) disambiguation = FILES[move.from[1]];
        else if (!sameRank) disambiguation = String(8 - move.from[0]);
        else disambiguation = squareName(move.from[0], move.from[1]);
      }

      const capture = s.board[move.to[0]][move.to[1]] ? 'x' : '';
      san = letter + disambiguation + capture + squareName(move.to[0], move.to[1]);
    }

    const ns = makeMove(s, move);
    if (inCheck(ns, ns.turn)) {
      san += legalMoves(ns).length === 0 ? '#' : '+';
    }
    return san;
  }

  /* ---------- evaluation + search ---------- */

  function evaluate(state) {
    const board = state.board;
    let score = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (!piece) continue;
        const sign = piece.color === 'w' ? 1 : -1;
        let value = VALUE[piece.type];
        const centre = (3.5 - Math.abs(r - 3.5)) + (3.5 - Math.abs(c - 3.5)); // 0..7
        if (piece.type === 'n' || piece.type === 'b') value += centre * 4;
        else if (piece.type === 'p') value += (piece.color === 'w' ? 6 - r : r - 1) * 4;
        else if (piece.type === 'q') value += centre * 1;
        score += sign * value;
      }
    }
    return score;
  }

  function orderMoves(state, moves) {
    const board = state.board;
    const scoreOf = move => {
      let score = 0;
      const victim = board[move.to[0]][move.to[1]];
      const mover = board[move.from[0]][move.from[1]];
      if (victim) score += 10 * VALUE[victim.type] - VALUE[mover.type];
      if (move.ep) score += 10 * VALUE.p - VALUE[mover.type];
      if (move.promotion) score += VALUE[move.promotion];
      if (move.castle) score += 60;
      return score;
    };
    moves.sort((a, b) => scoreOf(b) - scoreOf(a));
  }

  function negamax(state, depth, alpha, beta) {
    const moves = legalMoves(state);
    if (moves.length === 0) {
      return inCheck(state, state.turn) ? -(100000 + depth) : 0;
    }
    if (depth === 0) {
      return evaluate(state) * (state.turn === 'w' ? 1 : -1);
    }

    orderMoves(state, moves);
    let best = -Infinity;
    for (const move of moves) {
      const score = -negamax(makeMove(state, move), depth - 1, -beta, -alpha);
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  function chooseAiMove(state, depth) {
    const rootDepth = depth == null ? 2 : depth;
    const moves = legalMoves(state);
    if (moves.length === 0) return null;
    orderMoves(state, moves);

    let best = -Infinity;
    let bestMoves = [];
    for (const move of moves) {
      const score = -negamax(makeMove(state, move), rootDepth - 1, -Infinity, Infinity);
      if (score > best + 1e-6) {
        best = score;
        bestMoves = [move];
      } else if (Math.abs(score - best) <= 1e-6) {
        bestMoves.push(move);
      }
    }
    return bestMoves[Math.floor(Math.random() * bestMoves.length)];
  }

  global.ChessEngine = {
    initialState,
    cloneState,
    pseudoMoves,
    legalMoves,
    makeMove,
    inCheck,
    isAttacked,
    findKing,
    gameStatus,
    toSan,
    evaluate,
    chooseAiMove,
    squareName,
    VALUE,
  };
})(window);
