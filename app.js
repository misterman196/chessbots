/* app.js — board rendering and interaction for the Gambit chess base. */
(function () {
  'use strict';

  const E = window.ChessEngine;
  const PIECE_NAMES = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
  const PROMO_NAMES = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' };
  const AI_DEPTH = 2;
  const AI_DELAY = 500;
  const BOT_MIN_DELAY = 500;
  const SLIDE_MS = 190;

  const boardEl = document.getElementById('board');
  const statusEl = document.getElementById('status');
  const statusRow = statusEl.closest('.status-row');
  const turnDot = document.getElementById('turnDot');
  const movesEl = document.getElementById('moves');
  const hintEl = document.getElementById('modeHint');
  const eloBadge = document.getElementById('eloBadge');
  const promoEl = document.getElementById('promo');
  const promoChoices = document.getElementById('promoChoices');
  const cheatNoteEl = document.getElementById('cheatNote');
  const modalEl = document.getElementById('botModal');
  const modalArtEl = document.getElementById('modalArt');
  const modalGlyphEl = document.getElementById('modalGlyph');
  const modalNameEl = document.getElementById('modalName');
  const modalDescEl = document.getElementById('modalDesc');
  const modalPlayWhite = document.getElementById('modalPlayWhite');
  const modalPlayBlack = document.getElementById('modalPlayBlack');
  const modalPlayRandom = document.getElementById('modalPlayRandom');
  const modalCloseBtn = document.getElementById('modalClose');
  const eloRow = document.getElementById('eloRow');
  const eloSlider = document.getElementById('eloSlider');
  const eloValue = document.getElementById('eloValue');
  const homeEl = document.getElementById('home');
  const gameEl = document.getElementById('game');
  const botListEl = document.getElementById('botList');
  const homeBtn = document.getElementById('homeBtn');
  const flipBtn = document.getElementById('flip');
  const undoBtn = document.getElementById('undo');
  const newGameBtn = document.getElementById('newGame');
  const resultEl = document.getElementById('result');
  const resultTitle = document.getElementById('resultTitle');
  const resultLine = document.getElementById('resultLine');
  const resultTurns = document.getElementById('resultTurns');
  const resultTime = document.getElementById('resultTime');
  const resultMoves = document.getElementById('resultMoves');
  const resultCaptures = document.getElementById('resultCaptures');
  const resultImg = document.getElementById('resultImg');
  const resultClose = document.getElementById('resultClose');
  const resultRematch = document.getElementById('resultRematch');
  const resultHome = document.getElementById('resultHome');

  const ENGINE_MAX_ELO = 3200;
  const MATERIAL_VICTIM = { p: 100, n: 320, b: 330, r: 500, q: 900 };

  // Material Bot always grabs: highest-value victim first, cheapest attacker
  // on ties. It never checks whether the capture is safe.
  function chooseMaterialCapture(state, legal) {
    let best = null;
    let bestScore = -Infinity;
    for (const move of legal) {
      const victim = move.ep ? 'p' : (state.board[move.to[0]][move.to[1]] || null);
      if (!victim) continue;
      const attacker = state.board[move.from[0]][move.from[1]];
      const victimType = move.ep ? 'p' : victim.type;
      const score = MATERIAL_VICTIM[victimType] * 100 - MATERIAL_VICTIM[attacker.type];
      if (score > bestScore) {
        bestScore = score;
        best = move;
      }
    }
    return best;
  }

  function chooseWorstByEval(state, legal) {
    if (!legal.length) return null;
    const sign = state.turn === 'w' ? 1 : -1;
    let worst = legal[0];
    let worstScore = Infinity;
    for (const move of legal) {
      const score = E.evaluate(E.makeMove(state, move)) * sign;
      if (score < worstScore) {
        worstScore = score;
        worst = move;
      }
    }
    return worst;
  }

  const BOTS = [
    {
      id: 'engine',
      name: 'The Engine',
      rating: '800',
      elo: 800,
      minElo: 300,
      maxElo: ENGINE_MAX_ELO,
      hasElo: true,
      glyph: '♞',
      icon: 'images/engine.png',
      tileClass: 'tile-engine',
      desc: 'engine',
      move: function (state, ctx) {
        return { move: chooseEngineMove(state, (ctx.bot && ctx.bot.elo) || 800), cheat: false };
      },
    },
    {
      id: 'tiltbot',
      name: 'Tiltbot',
      rating: '3000',
      elo: 3000,
      hasElo: false,
      glyph: '♞',
      icon: 'images/tiltbot.png',
      tileClass: 'tile-tiltbot',
      desc: 'every time you capture a piece or check the king tiltbot will lose 300 elo',
      tilt: true,
      move: function (state, ctx) {
        return { move: chooseEngineMove(state, (ctx.bot && ctx.bot.elo) || 3000), cheat: false };
      },
    },
    {
      id: 'studybot',
      name: 'Studybot',
      rating: '100',
      elo: 100,
      hasElo: false,
      glyph: '',
      icon: 'images/studybot.png',
      tileClass: 'tile-studybot',
      desc: 'starts at 100 elo and gains 100 elo every turn',
      study: true,
      move: function (state, ctx) {
        return { move: chooseEngineMove(state, (ctx.bot && ctx.bot.elo) || 100), cheat: false };
      },
    },
    {
      id: 'copybot',
      name: 'Copybot',
      rating: '?',
      hasElo: false,
      glyph: '',
      icon: 'images/copybot.png',
      tileClass: 'tile-copybot',
      desc: 'copies the piece you just moved, or plays its best move if it cannot',
      move: function (state, ctx) {
        const legal = E.legalMoves(state);
        if (!legal.length) return { move: null, cheat: false };
        let options = legal;
        if (lastPlayerPieceType) {
          options = legal.filter(function (m) {
            const p = state.board[m.from[0]][m.from[1]];
            return p && p.type === lastPlayerPieceType;
          });
        }
        if (!options.length) {
          return { move: E.chooseAiMove(state, AI_DEPTH), cheat: false };
        }
        const sign = ctx.color === 'w' ? 1 : -1;
        let best = options[0], bestScore = -Infinity;
        for (const m of options) {
          const score = E.evaluate(E.makeMove(state, m)) * sign;
          if (score > bestScore) { bestScore = score; best = m; }
        }
        return { move: best, cheat: false };
      },
    },
    {
      id: 'pacifist',
      name: 'Pacifist',
      rating: '?',
      hasElo: false,
      glyph: '',
      icon: 'images/pacifist.png',
      tileClass: 'tile-pacifist',
      desc: 'never captures a piece unless forced to escape check',
      move: function (state, ctx) {
        const legal = E.legalMoves(state);
        if (!legal.length) return { move: null, cheat: false };
        const inCheck = E.inCheck(state, ctx.color);
        let options = inCheck
          ? legal
          : legal.filter(function (m) {
              return !state.board[m.to[0]][m.to[1]] && !m.ep;
            });
        if (!options.length) options = legal;
        const sign = ctx.color === 'w' ? 1 : -1;
        let best = options[0], bestScore = -Infinity;
        for (const m of options) {
          const score = E.evaluate(E.makeMove(state, m)) * sign;
          if (score > bestScore) { bestScore = score; best = m; }
        }
        return { move: best, cheat: false };
      },
    },
    {
      id: 'material',
      name: 'Material Bot',
      rating: '?',
      hasElo: false,
      glyph: '',
      icon: 'images/materialbot.png',
      tileClass: 'tile-material',
      desc: 'plays at max Elo, but will always take a piece if it can',
      move: function (state, ctx) {
        const legal = E.legalMoves(state);
        if (!legal.length) return { move: null, cheat: false };
        const capture = chooseMaterialCapture(state, legal);
        return { move: capture || chooseEngineMove(state, ENGINE_MAX_ELO), cheat: false };
      },
    },
    {
      id: 'roulette',
      name: 'Roulette Bot',
      rating: '?',
      hasElo: false,
      glyph: '',
      icon: 'images/roulettebot.png',
      tileClass: 'tile-roulette',
      desc: 'plays the best move 90% of the time and the worst move 10% of the time',
      move: function (state, ctx) {
        const legal = E.legalMoves(state);
        if (!legal.length) return { move: null, cheat: false };
        const worst = Math.random() < 0.1;
        return {
          move: worst ? chooseWorstByEval(state, legal) : chooseEngineMove(state, ENGINE_MAX_ELO),
          cheat: false,
        };
      },
    },
    {
      id: 'timmy',      name: 'Little Timmy',
      rating: '300',
      glyph: '♟',
      icon: 'images/littletimmy.png',
      tileClass: 'tile-timmy',
      desc: "he'll try to cheat to win",
      move: function (state, ctx) {
        return window.TimmyBot.chooseMove(state, ctx);
      },
    },
    {
      id: 'local',
      name: '1v1',
      rating: 'Local',
      glyph: '⚔',
      icon: 'images/1v1.png',
      tileClass: 'tile-local',
      desc: 'play a friend on this device',
      local: true,
    },
  ];

  let state;
  let history = [];
  let view;
  let selected = null;
  let flipped = false;
  let mode = 'two';
  let epoch = 0;
  let thinking = false;
  let promoOptions = null;
  let currentBot = null;
  let botMemory = {};
  let playerColor = 'w';
  let aiColor = 'b';
  let pendingSlide = null;
  let lastPlayerPieceType = null;
  let gameStart = Date.now();
  let playerCaptures = 0;
  let resultShownFor = null;

  /* ---------- screens + bot picker ---------- */

  function showScreen(name) {
    const onHome = name === 'home';
    homeEl.classList.toggle('hidden', !onHome);
    gameEl.classList.toggle('hidden', onHome);
    homeEl.setAttribute('aria-hidden', String(!onHome));
    gameEl.setAttribute('aria-hidden', String(onHome));
    window.scrollTo(0, 0);
  }

  function renderBots() {
    botListEl.innerHTML = '';

    for (const bot of BOTS) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'bot-tile';
      tile.setAttribute('aria-label', bot.name + ' (' + bot.rating + ')');
      tile.innerHTML =
        '<span class="bot-tile-art ' + bot.tileClass + '">' +
          '<img class="bot-tile-img" src="' + bot.icon + '" alt="" draggable="false" onerror="this.onerror=null;this.src=\'images/engine.png\'" />' +
          '<span class="bot-tile-caption">' +
            '<span class="bot-tile-name">' + bot.name + ' (' + bot.rating + ')</span>' +
          '</span>' +
        '</span>';
      tile.addEventListener('click', function () {
        if (bot.local) enterLocalGame();
        else openBotModal(bot, tile);
      });
      botListEl.appendChild(tile);
    }
  }

  // Map Elo to search strength: low Elo searches shallow and blunders often;
  // high Elo searches deeper and stops giving pieces away.
  function isTiltbot() {
    return !!(currentBot && currentBot.id === 'tiltbot');
  }

  function isStudybot() {
    return !!(currentBot && currentBot.id === 'studybot');
  }

  function setStudyElo(value) {
    if (!currentBot) return;
    currentBot.elo = Math.max(100, Math.min(ENGINE_MAX_ELO, value));
    currentBot.rating = String(currentBot.elo);
    updateHint();
    renderBots();
    if (modalBot === currentBot && !modalEl.classList.contains('hidden')) {
      modalNameEl.textContent = currentBot.name + ' (' + currentBot.rating + ')';
    }
  }

  function setTiltElo(value) {
    if (!currentBot) return;
    currentBot.elo = Math.max(100, Math.min(ENGINE_MAX_ELO, value));
    currentBot.rating = String(currentBot.elo);
    updateHint();
    renderBots();
    if (modalBot === currentBot && !modalEl.classList.contains('hidden')) {
      modalNameEl.textContent = currentBot.name + ' (' + currentBot.rating + ')';
    }
  }

  function chooseEngineMove(state, elo) {
    const min = 300;
    const max = ENGINE_MAX_ELO;
    const t = Math.max(0, Math.min(1, (elo - min) / (max - min)));
    const depth = elo < 500 ? 1 : elo < 1100 ? 2 : 3;
    const blunderChance = 0.42 * Math.pow(1 - t, 1.6);
    if (Math.random() < blunderChance) {
      const moves = E.legalMoves(state);
      if (moves.length) return moves[Math.floor(Math.random() * moves.length)];
    }
    return E.chooseAiMove(state, depth);
  }

  /* ---------- bot details modal ---------- */

  let modalBot = null;
  let modalReturnFocus = null;

  function openBotModal(bot, opener) {
    modalBot = bot;
    modalReturnFocus = opener || null;
    modalArtEl.className = 'modal-art ' + bot.tileClass;
    modalGlyphEl.innerHTML = '<img class="modal-img" src="' + bot.icon + '" alt="" draggable="false" onerror="this.onerror=null;this.src=\'images/engine.png\'" />';
    modalNameEl.textContent = bot.name + ' (' + bot.rating + ')';
    modalDescEl.textContent = bot.desc || '';
    modalDescEl.classList.toggle('hidden', !bot.desc);

    if (bot.hasElo) {
      eloRow.classList.remove('hidden');
      eloSlider.value = bot.elo;
      eloValue.textContent = bot.elo;
    } else {
      eloRow.classList.add('hidden');
    }

    modalEl.classList.remove('hidden');
    if ((bot.id === 'engine' || bot.id === 'tiltbot' || bot.id === 'studybot') && window.ChessStockfish) {
      window.ChessStockfish.preload();
    }
    modalPlayWhite.focus();
  }

  function closeBotModal(restoreFocus) {
    if (modalEl.classList.contains('hidden')) return;
    modalEl.classList.add('hidden');
    modalBot = null;
    if (restoreFocus && modalReturnFocus && typeof modalReturnFocus.focus === 'function') {
      modalReturnFocus.focus();
    }
    modalReturnFocus = null;
  }

  function enterGame(bot, colorChoice) {
    closeBotModal(false);
    currentBot = bot;
    mode = 'ai';
    playerColor = colorChoice === 'b' ? 'b' : colorChoice === 'w' ? 'w' : (Math.random() < 0.5 ? 'w' : 'b');
    aiColor = playerColor === 'w' ? 'b' : 'w';
    flipped = playerColor === 'b';
    showScreen('game');
    updateHint();
    newGame();
  }

  function enterLocalGame() {
    closeBotModal(false);
    currentBot = null;
    mode = 'two';
    flipped = false;
    showScreen('game');
    updateHint();
    newGame();
  }

  function goHome() {
    epoch++;
    thinking = false;
    hidePromotion();
    selected = null;
    closeBotModal(false);
    showScreen('home');
  }

  /* ---------- game flow ---------- */

  function hidePromotion() {
    promoOptions = null;
    promoEl.classList.add('hidden');
  }

  function newGame() {
    epoch++;
    thinking = false;
    pendingSlide = null;
    lastPlayerPieceType = null;
    resultShownFor = null;
    gameStart = Date.now();
    playerCaptures = 0;
    resultEl.classList.add('hidden');
    state = E.initialState();
    history = [];
    selected = null;
    botMemory = {};
    if (isTiltbot()) {
      currentBot.elo = 3000;
      currentBot.rating = '3000';
      renderBots();
    }
    if (isStudybot()) {
      currentBot.elo = 100;
      currentBot.rating = '100';
      renderBots();
    }
    hidePromotion();
    render();
    queueAi();
  }

  function commit(move) {
    var tiltDelta = 0;
    var tiltPlayerMove = isTiltbot() && mode === 'ai' && state.turn === playerColor;
    if (tiltPlayerMove) {
      var captured = state.board[move.to[0]][move.to[1]];
      if (!captured && move.ep) captured = state.board[move.from[0]][move.to[1]];
      if (captured) tiltDelta += 300;
    }
    const san = E.toSan(state, move, view.moves);
    const moverColor = state.turn;
    const movedPiece = state.board[move.from[0]][move.from[1]];
    if (movedPiece) lastPlayerPieceType = movedPiece.type;
    const taken = state.board[move.to[0]][move.to[1]] || (move.ep ? state.board[move.from[0]][move.to[1]] : null);
    if (taken && (mode !== 'ai' || moverColor === playerColor)) playerCaptures++;
    pendingSlide = { from: move.from, to: move.to, color: moverColor, type: state.board[move.from[0]][move.from[1]].type, castle: move.castle || null };
    history.push({ state, move, san });
    state = E.makeMove(state, move);
    if (tiltPlayerMove) {
      if (E.inCheck(state, aiColor)) tiltDelta += 300;
      if (tiltDelta > 0) setTiltElo(currentBot.elo - tiltDelta);
    }
    selected = null;
    hidePromotion();
    resultEl.classList.add('hidden');
    render();
    queueAi();
  }

  function queueAi() {
    if (mode !== 'ai' || view.over || state.turn !== aiColor) return;
    const token = epoch;
    thinking = true;
    renderStatus();
    const botAtMove = currentBot;
    const delay = botAtMove && (botAtMove.id === 'engine' || botAtMove.id === 'tiltbot') ? 0 : AI_DELAY;
    const startedAt = Date.now();
    window.setTimeout(function () {
      if (token !== epoch) return;

      const applyPick = function (pick) {
        if (token !== epoch) return;
        const wait = BOT_MIN_DELAY - (Date.now() - startedAt);
        if (wait > 0) {
          window.setTimeout(function () { applyPick(pick); }, wait);
          return;
        }
        const move = pick && pick.move;
        const cheat = !!(pick && pick.cheat);
        thinking = false;
        if (!move) {
          render();
          return;
        }
        const legal = E.legalMoves(state);
        const san = E.toSan(state, move, legal);
        const moverColor = state.turn;
        const taken = state.board[move.to[0]][move.to[1]] || (move.ep ? state.board[move.from[0]][move.from[1]] : null);
        if (taken && (mode !== 'ai' || moverColor === playerColor)) playerCaptures++;
        pendingSlide = { from: move.from, to: move.to, color: moverColor, type: state.board[move.from[0]][move.from[1]].type, castle: move.castle || null };
        history.push({ state, move, san, cheat });
        state = E.makeMove(state, move);
        selected = null;
        resultEl.classList.add('hidden');
        render();
        if (botAtMove && botAtMove.id === 'studybot' && !view.over) {
          setStudyElo((botAtMove.elo || 100) + 100);
        }
      };

      const localEnginePick = function () {
        return { move: chooseEngineMove(state, (botAtMove && botAtMove.elo) || 800), cheat: false };
      };

      if (botAtMove && botAtMove.id === 'material') {
        const legal = E.legalMoves(state);
        const capture = chooseMaterialCapture(state, legal);
        if (capture) {
          applyPick({ move: capture, cheat: false });
          return;
        }
        if (window.ChessStockfish) {
          window.ChessStockfish.requestMove(state, ENGINE_MAX_ELO, legal)
            .then(function (move) {
              applyPick({ move: move || chooseEngineMove(state, ENGINE_MAX_ELO), cheat: false });
            })
            .catch(function () {
              applyPick({ move: chooseEngineMove(state, ENGINE_MAX_ELO), cheat: false });
            });
          return;
        }
        applyPick({ move: chooseEngineMove(state, ENGINE_MAX_ELO), cheat: false });
        return;
      }

      if (botAtMove && botAtMove.id === 'roulette') {
        const legal = E.legalMoves(state);
        const wantWorst = Math.random() < 0.1;
        const fallback = function () {
          return wantWorst ? chooseWorstByEval(state, legal) : chooseEngineMove(state, ENGINE_MAX_ELO);
        };
        if (!window.ChessStockfish) {
          applyPick({ move: fallback(), cheat: false });
          return;
        }
        const request = wantWorst
          ? window.ChessStockfish.requestWorst(state, legal)
          : window.ChessStockfish.requestMove(state, ENGINE_MAX_ELO, legal);
        request
          .then(function (move) {
            applyPick({ move: move || fallback(), cheat: false });
          })
          .catch(function () {
            applyPick({ move: fallback(), cheat: false });
          });
        return;
      }

      const isStockfishBot = botAtMove && (botAtMove.id === 'engine' || botAtMove.id === 'tiltbot' || botAtMove.id === 'studybot');
      if (isStockfishBot && window.ChessStockfish) {
        const legal = E.legalMoves(state);
        window.ChessStockfish.requestMove(state, botAtMove.elo || 800, legal)
          .then(function (move) {
            applyPick({ move: move || chooseEngineMove(state, botAtMove.elo || 800), cheat: false });
          })
          .catch(function () {
            applyPick(localEnginePick());
          });
        return;
      }

      const pick = botAtMove && botAtMove.move
        ? botAtMove.move(state, { memory: botMemory, color: aiColor, bot: botAtMove })
        : localEnginePick();
      applyPick(pick);
    }, delay);
  }

  function undo() {
    if (!history.length) return;
    epoch++;
    thinking = false;
    let entry = history.pop();
    state = entry.state;
    if (mode === 'ai' && state.turn === aiColor && history.length) {
      entry = history.pop();
      state = entry.state;
      if (isStudybot()) setStudyElo((currentBot.elo || 100) - 100);
    }
    selected = null;
    resultEl.classList.add('hidden');
    resultShownFor = null;
    hidePromotion();
    render();
    queueAi();
  }

  function updateHint() {
    const botName = currentBot ? currentBot.name : 'The computer';
    if (mode !== 'ai') {
      hintEl.textContent = 'Two players share this board. White moves first.';
      eloBadge.classList.add('hidden');
      return;
    }
    hintEl.textContent = "You're " + (playerColor === 'w' ? 'White' : 'Black');
    if (currentBot && currentBot.elo) {
      eloBadge.textContent = 'Elo: ' + currentBot.elo;
      eloBadge.classList.remove('hidden');
    } else {
      eloBadge.classList.add('hidden');
    }
  }

  /* ---------- rendering ---------- */

  function render() {
    view = E.gameStatus(state);
    if (selected) {
      const piece = state.board[selected[0]][selected[1]];
      if (!piece || piece.color !== state.turn) selected = null;
    }
    renderBoard();
    renderStatus();
    renderMoves();
    renderResult();
  }

  function describeSquare(r, c, piece, target) {
    let label = 'abcdefgh'[c] + (8 - r) + ', ';
    label += piece ? ((piece.color === 'w' ? 'white ' : 'black ') + PIECE_NAMES[piece.type]) : 'empty';
    if (target) label += (piece || target.ep) ? ', capture' : ', legal move';
    return label;
  }

  function renderBoard() {
    const last = history.length ? history[history.length - 1].move : null;
    const targets = new Map();
    if (selected) {
      for (const move of view.moves) {
        if (move.from[0] === selected[0] && move.from[1] === selected[1]) {
          targets.set(move.to[0] * 8 + move.to[1], move);
        }
      }
    }

    boardEl.innerHTML = '';
    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const r = flipped ? 7 - vr : vr;
        const c = flipped ? 7 - vc : vc;
        const piece = state.board[r][c];
        const target = targets.get(r * 8 + c);

        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'cell ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
        cell.dataset.r = String(r);
        cell.dataset.c = String(c);

        if (last && ((last.from[0] === r && last.from[1] === c) || (last.to[0] === r && last.to[1] === c))) {
          cell.classList.add('last');
        }
        if (selected && selected[0] === r && selected[1] === c) cell.classList.add('selected');
        if (view.check && piece && piece.type === 'k' && piece.color === state.turn) cell.classList.add('check');
        if (target) cell.classList.add(piece || target.ep ? 'capture' : 'target');

        if (piece) {
          const img = document.createElement('img');
          img.className = 'piece ' + (piece.color === 'w' ? 'white' : 'black');
          img.src = 'pieces/' + (piece.color === 'w' ? 'w' : 'b') + PIECE_NAMES[piece.type] + '.png';
          img.alt = '';
          img.draggable = false;
          img.setAttribute('aria-hidden', 'true');
          cell.appendChild(img);
        }

        if (vc === 0) {
          const rank = document.createElement('span');
          rank.className = 'coord rank';
          rank.textContent = String(8 - r);
          rank.setAttribute('aria-hidden', 'true');
          cell.appendChild(rank);
        }
        if (vr === 7) {
          const file = document.createElement('span');
          file.className = 'coord file';
          file.textContent = 'abcdefgh'[c];
          file.setAttribute('aria-hidden', 'true');
          cell.appendChild(file);
        }

        cell.setAttribute('aria-label', describeSquare(r, c, piece, target));
        cell.addEventListener('click', function () {
          if (suppressClick) return;
          onSquareClick(r, c);
        });
        cell.addEventListener('pointerdown', function (ev) { startDrag(ev, r, c); });
        boardEl.appendChild(cell);
      }
    }
    animateSlide();
  }

  function boardCell(r, c) {
    return boardEl.querySelector('.cell[data-r="' + r + '"][data-c="' + c + '"]');
  }

  function animateSlide() {
    if (!pendingSlide) return;
    const slide = pendingSlide;
    pendingSlide = null;
    const fromCell = boardCell(slide.from[0], slide.from[1]);
    const toCell = boardCell(slide.to[0], slide.to[1]);
    if (!fromCell || !toCell) return;
    const a = fromCell.getBoundingClientRect();
    const b = toCell.getBoundingClientRect();
    const destImg = toCell.querySelector('.piece');
    if (destImg) destImg.style.opacity = '0';
    const ghost = document.createElement('img');
    ghost.className = 'piece slide-ghost';
    ghost.src = 'pieces/' + (slide.color === 'w' ? 'w' : 'b') + PIECE_NAMES[slide.type] + '.png';
    ghost.alt = '';
    ghost.draggable = false;
    ghost.style.left = a.left + 'px';
    ghost.style.top = a.top + 'px';
    ghost.style.width = a.width + 'px';
    ghost.style.height = a.height + 'px';
    document.body.appendChild(ghost);
    void ghost.offsetWidth;
    ghost.style.left = b.left + 'px';
    ghost.style.top = b.top + 'px';
    if (slide.castle) {
      const rookFromC = slide.castle === 'K' ? 7 : 0;
      const rookToC = slide.castle === 'K' ? 5 : 3;
      const rf = boardCell(slide.from[0], rookFromC);
      const rt = boardCell(slide.from[0], rookToC);
      if (rf && rt) {
        const ra = rf.getBoundingClientRect();
        const rb = rt.getBoundingClientRect();
        const destRook = rt.querySelector('.piece');
        if (destRook) destRook.style.opacity = '0';
        const rg = document.createElement('img');
        rg.className = 'piece slide-ghost';
        rg.src = 'pieces/' + (slide.color === 'w' ? 'w' : 'b') + 'rook.png';
        rg.alt = '';
        rg.draggable = false;
        rg.style.left = ra.left + 'px';
        rg.style.top = ra.top + 'px';
        rg.style.width = ra.width + 'px';
        rg.style.height = ra.height + 'px';
        document.body.appendChild(rg);
        void rg.offsetWidth;
        rg.style.left = rb.left + 'px';
        rg.style.top = rb.top + 'px';
        window.setTimeout(function () {
          rg.remove();
          if (destRook) destRook.style.opacity = '';
        }, SLIDE_MS + 20);
      }
    }
    window.setTimeout(function () {
      ghost.remove();
      if (destImg) destImg.style.opacity = '';
    }, SLIDE_MS + 20);
  }

  function renderResult() {
    if (!view.over) {
      resultEl.classList.add('hidden');
      resultShownFor = null;
      return;
    }
    const key = history.length + ':' + (view.reason || view.result || 'over');
    if (resultShownFor === key) return;
    resultShownFor = key;
    const reason = view.reason || (view.check ? 'checkmate' : 'draw');
    const isMate = reason === 'checkmate';
    let title = isMate ? 'CHECKMATE' : (reason === 'stalemate' ? 'STALEMATE' : 'DRAW');
    let line = '';
    const botName = mode === 'ai' && currentBot ? currentBot.name : 'your opponent';
    if (isMate) {
      const winnerWhite = view.result === '1-0';
      if (mode === 'ai') {
        const playerWon = (winnerWhite && playerColor === 'w') || (!winnerWhite && playerColor === 'b');
        line = playerWon ? ('you checkmated ' + botName) : (botName + ' checkmated you');
      } else {
        line = (winnerWhite ? 'White' : 'Black') + ' checkmated ' + (winnerWhite ? 'Black' : 'White');
      }
    } else if (reason === 'stalemate') {
      line = 'stalemate — nobody can move';
    } else {
      line = String(reason).replace(/-/g, ' ');
    }
    const turns = Math.max(1, Math.floor(history.length / 2)) || 1;
    const plies = history.length;
    const icon = mode === 'ai' && currentBot ? currentBot.icon : 'images/1v1.png';
    resultImg.src = icon;
    resultImg.className = 'result-img' + (icon === 'images/1v1.png' ? ' result-img-local' : '');
    resultTitle.textContent = title;
    resultLine.textContent = line;
    resultTurns.textContent = isMate ? ('in ' + turns + (turns === 1 ? ' turn!' : ' turns!')) : ('after ' + turns + (turns === 1 ? ' turn' : ' turns'));
    const secs = Math.max(0, Math.round((Date.now() - gameStart) / 1000));
    const mm = Math.floor(secs / 60), ss = secs % 60;
    resultTime.textContent = mm + ':' + (ss < 10 ? '0' : '') + ss;
    resultMoves.textContent = String(plies);
    resultCaptures.textContent = String(playerCaptures);
    resultEl.classList.remove('hidden');
  }
  function renderStatus() {
    let text;
    let dot;

    if (view.over) {
      if (view.reason === 'checkmate') {
        text = state.turn === 'w' ? 'Checkmate — Black wins' : 'Checkmate — White wins';
      } else if (view.reason === 'stalemate') {
        text = 'Stalemate — draw';
      } else if (view.reason === 'fifty-move') {
        text = 'Draw — fifty-move rule';
      } else {
        text = 'Draw — insufficient material';
      }
      dot = 'hidden';
    } else if (thinking) {
      text = 'Computer is thinking…';
      dot = aiColor;
    } else {
      text = (state.turn === 'w' ? 'White' : 'Black') + ' to move' + (view.check ? ' — check!' : '');
      dot = state.turn;
    }

    statusEl.textContent = text;
    statusEl.classList.toggle('over', view.over);
    if (statusRow) statusRow.classList.toggle('hidden', view.over);
    if (statusRow && statusRow.parentElement) statusRow.parentElement.classList.toggle('over', view.over);
    turnDot.className = 'turn-dot ' + dot;
    undoBtn.disabled = history.length === 0;
  }

  function sanSpan(entry) {
    return '<span class="san' + (entry.cheat ? ' cheat' : '') + '"' +
      (entry.cheat ? ' title="Rule bent"' : '') + '>' +
      entry.san + (entry.cheat ? '*' : '') + '</span>';
  }

  function renderMoves() {
    const hasCheat = history.some(entry => entry.cheat);
    cheatNoteEl.classList.toggle('hidden', !hasCheat);
    if (hasCheat) cheatNoteEl.textContent = '* ' + (currentBot ? currentBot.name : 'The bot') + ' bent the rules.';

    if (!history.length) {
      movesEl.innerHTML = '<li class="empty">No moves yet.</li>';
      return;
    }

    let html = '';
    for (let i = 0; i < history.length; i += 2) {
      html += '<li>';
      html += '<span class="num">' + (i / 2 + 1) + '.</span>';
      html += sanSpan(history[i]);
      html += history[i + 1] ? sanSpan(history[i + 1]) : '<span class="san"></span>';
      html += '</li>';
    }
    movesEl.innerHTML = html;
    movesEl.scrollTop = movesEl.scrollHeight;
  }

  /* ---------- interaction ---------- */

  let suppressClick = false;
  let dragState = null;

  function startDrag(ev, r, c) {
    if (ev.button !== 0) return;
    if (promoOptions || view.over) return;
    if (mode === 'ai' && state.turn === aiColor) return;
    const piece = state.board[r][c];
    if (!piece || piece.color !== state.turn) return;

    const cell = ev.currentTarget;
    const rect = cell.getBoundingClientRect();
    dragState = {
      r: r, c: c, pointerId: ev.pointerId, startX: ev.clientX, startY: ev.clientY,
      rect: rect, cell: cell, imgEl: cell.querySelector('.piece'), dragging: false, ghost: null,
    };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragUp);
    window.addEventListener('pointercancel', onDragCancel);
  }

  function onDragMove(ev) {
    if (!dragState || ev.pointerId !== dragState.pointerId) return;
    const dx = ev.clientX - dragState.startX;
    const dy = ev.clientY - dragState.startY;
    if (!dragState.dragging) {
      if (dx * dx + dy * dy < 16) return;
      dragState.dragging = true;
      selected = [dragState.r, dragState.c];
      render();
      const freshCell = boardCell(dragState.r, dragState.c);
      if (freshCell) {
        dragState.cell = freshCell;
        dragState.imgEl = freshCell.querySelector('.piece');
        dragState.rect = freshCell.getBoundingClientRect();
      }
      const size = dragState.rect.width * 0.9;
      const ghost = document.createElement('img');
      ghost.className = 'piece drag-ghost';
      ghost.src = dragState.imgEl ? dragState.imgEl.src : '';
      ghost.alt = '';
      ghost.draggable = false;
      ghost.style.width = size + 'px';
      ghost.style.height = size + 'px';
      document.body.appendChild(ghost);
      dragState.ghost = ghost;
      if (dragState.imgEl) dragState.imgEl.style.visibility = 'hidden';
      dragState.cell.classList.add('dragging-from');
    }
    dragState.ghost.style.left = ev.clientX + 'px';
    dragState.ghost.style.top = ev.clientY + 'px';
  }

  function endDragCleanup() {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragUp);
    window.removeEventListener('pointercancel', onDragCancel);
    if (!dragState) return null;
    const st = dragState;
    dragState = null;
    if (st.ghost) st.ghost.remove();
    if (st.imgEl) st.imgEl.style.visibility = '';
    st.cell.classList.remove('dragging-from');
    return st;
  }

  function onDragUp(ev) {
    if (!dragState || ev.pointerId !== dragState.pointerId) return;
    const st = endDragCleanup();
    if (!st || !st.dragging) return;
    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 0);

    const el = document.elementFromPoint(ev.clientX, ev.clientY);
    const targetCell = el && el.closest ? el.closest('.cell') : null;
    if (!targetCell) return;
    const tr = parseInt(targetCell.dataset.r, 10);
    const tc = parseInt(targetCell.dataset.c, 10);
    if (isNaN(tr) || isNaN(tc)) return;
    if (tr === st.r && tc === st.c) { render(); return; }

    const matching = view.moves.filter(move =>
      move.from[0] === st.r && move.from[1] === st.c &&
      move.to[0] === tr && move.to[1] === tc
    );
    if (!matching.length) {
      selected = null;
      render();
      return;
    }
    selected = [st.r, st.c];
    if (matching[0].promotion) {
      render();
      openPromotion(matching);
      return;
    }
    commit(matching[0]);
  }

  function onDragCancel(ev) {
    if (!dragState || ev.pointerId !== dragState.pointerId) return;
    endDragCleanup();
  }
  function onSquareClick(r, c) {
    if (promoOptions) return;
    if (view.over) return;
    if (mode === 'ai' && state.turn === aiColor) return;

    if (selected) {
      const matching = view.moves.filter(move =>
        move.from[0] === selected[0] && move.from[1] === selected[1] &&
        move.to[0] === r && move.to[1] === c
      );
      if (matching.length) {
        if (matching[0].promotion) {
          openPromotion(matching);
          return;
        }
        commit(matching[0]);
        return;
      }
    }

    const piece = state.board[r][c];
    if (piece && piece.color === state.turn) {
      selected = (selected && selected[0] === r && selected[1] === c) ? null : [r, c];
    } else {
      selected = null;
    }
    render();
  }

  function openPromotion(options) {
    promoOptions = options;
    const color = state.turn;
    promoChoices.innerHTML = '';

    for (const move of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-choice';
      btn.setAttribute('aria-label', 'Promote to ' + PROMO_NAMES[move.promotion]);

      const img = document.createElement('img');
      img.className = 'piece ' + (color === 'w' ? 'white' : 'black');
      img.src = 'pieces/' + (color === 'w' ? 'w' : 'b') + PROMO_NAMES[move.promotion] + '.png';
      img.alt = '';
      img.draggable = false;
      img.setAttribute('aria-hidden', 'true');
      btn.appendChild(img);

      btn.addEventListener('click', function () {
        if (!promoOptions) return;
        const picked = promoOptions.find(m => m.promotion === move.promotion);
        if (picked) commit(picked);
      });

      promoChoices.appendChild(btn);
    }

    promoEl.classList.remove('hidden');
  }

  function closePromotion() {
    hidePromotion();
    selected = null;
    render();
  }

  function onKeyDown(ev) {
    if (ev.key !== 'Escape') return;
    if (!modalEl.classList.contains('hidden')) {
      closeBotModal(true);
      return;
    }
    if (promoOptions) closePromotion();
    else if (selected) {
      selected = null;
      render();
    }
  }

  /* ---------- wiring ---------- */

  promoEl.addEventListener('click', function (ev) {
    if (ev.target === promoEl) closePromotion();
  });
  modalEl.addEventListener('click', function (ev) {
    if (ev.target === modalEl) closeBotModal(true);
  });
  modalCloseBtn.addEventListener('click', function () { closeBotModal(true); });
  eloSlider.addEventListener('input', function () {
    const v = parseInt(eloSlider.value, 10) || 800;
    eloValue.textContent = v;
    if (modalBot && modalBot.hasElo) {
      modalBot.elo = v;
      modalBot.rating = String(v);
      modalNameEl.textContent = modalBot.name + ' (' + modalBot.rating + ')';
      renderBots();
    }
  });
  modalPlayWhite.addEventListener('click', function () {
    if (modalBot) enterGame(modalBot, 'w');
  });
  modalPlayBlack.addEventListener('click', function () {
    if (modalBot) enterGame(modalBot, 'b');
  });
  modalPlayRandom.addEventListener('click', function () {
    if (modalBot) enterGame(modalBot, 'r');
  });
  document.addEventListener('keydown', onKeyDown);

  homeBtn.addEventListener('click', goHome);
  flipBtn.addEventListener('click', function () {
    flipped = !flipped;
    render();
  });
  undoBtn.addEventListener('click', undo);
  newGameBtn.addEventListener('click', newGame);
  resultClose.addEventListener('click', function () { resultEl.classList.add('hidden'); });
  resultRematch.addEventListener('click', newGame);
  resultHome.addEventListener('click', function () { resultEl.classList.add('hidden'); goHome(); });


  /* ---------- background mouse parallax ---------- */

  (function () {
    const root = document.documentElement;
    let raf = 0;
    let targetX = 0, targetY = 0;
    function apply() {
      raf = 0;
      root.style.setProperty('--bg-x', (targetX / 10).toFixed(2) + 'px');
      root.style.setProperty('--bg-y', (targetY / 10).toFixed(2) + 'px');
    }
    window.addEventListener('pointermove', function (ev) {
      targetX = ev.clientX - window.innerWidth / 2;
      targetY = ev.clientY - window.innerHeight / 2;
      if (!raf) raf = window.requestAnimationFrame(apply);
    }, { passive: true });
    window.addEventListener('pointerleave', function () {
      targetX = 0; targetY = 0;
      if (!raf) raf = window.requestAnimationFrame(apply);
    });
  })();
  renderBots();
  state = E.initialState();
  updateHint();
  showScreen('home');
})();
