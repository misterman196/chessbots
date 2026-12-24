/* app.js — board rendering and interaction for the Gambit chess base. */
(function () {
  'use strict';

  const E = window.ChessEngine;
  const PIECE_NAMES = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
  const PROMO_NAMES = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' };
  const AI_DEPTH = 2;
  const AI_DELAY = 260;

  const boardEl = document.getElementById('board');
  const statusEl = document.getElementById('status');
  const turnDot = document.getElementById('turnDot');
  const movesEl = document.getElementById('moves');
  const modeEl = document.getElementById('mode');
  const hintEl = document.getElementById('modeHint');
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

  const ENGINE_MAX_ELO = 3200;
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
      rating: '3200',
      elo: 3200,
      hasElo: false,
      glyph: '♞',
      icon: 'images/engine.png',
      tileClass: 'tile-tiltbot',
      desc: 'every time you make the best move, capture a piece or check the king tiltbot will lose 200 elo',
      tilt: true,
      move: function (state, ctx) {
        return { move: chooseEngineMove(state, (ctx.bot && ctx.bot.elo) || 3200), cheat: false };
      },
    },
    {
      id: 'timmy',
      name: 'Little Timmy',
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
  let mode = modeEl.value;
  let epoch = 0;
  let thinking = false;
  let promoOptions = null;
  let currentBot = null;
  let botMemory = {};
  let playerColor = 'w';
  let aiColor = 'b';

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
          '<img class="bot-tile-img" src="' + bot.icon + '" alt="" draggable="false" />' +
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
  var tiltBest = null;
  var tiltBestToken = -1;

  function moveKey(m) {
    return m.from[0] + ',' + m.from[1] + '-' + m.to[0] + ',' + m.to[1] + (m.promotion || '');
  }

  function isTiltbot() {
    return !!(currentBot && currentBot.id === 'tiltbot');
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

  function scheduleTiltBest() {
    tiltBest = null;
    if (!isTiltbot() || mode !== 'ai' || view.over || state.turn !== playerColor) return;
    if (!window.ChessStockfish) return;
    var snap = state;
    var legal = E.legalMoves(snap);
    if (!legal.length) return;
    var token = epoch;
    var plies = history.length;
    tiltBestToken = token;
    window.ChessStockfish.requestBest(snap, legal, 180).then(function (mv) {
      if (token !== epoch || !mv) return;
      tiltBest = { key: moveKey(mv), plies: plies };
    }).catch(function () {});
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
    modalGlyphEl.innerHTML = '<img class="modal-img" src="' + bot.icon + '" alt="" draggable="false" />';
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
    if ((bot.id === 'engine' || bot.id === 'tiltbot') && window.ChessStockfish) {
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
    modeEl.value = 'ai';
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
    modeEl.value = 'two';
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
    state = E.initialState();
    history = [];
    selected = null;
    botMemory = {};
    tiltBest = null;
    if (isTiltbot()) {
      currentBot.elo = ENGINE_MAX_ELO;
      currentBot.rating = String(ENGINE_MAX_ELO);
      renderBots();
    }
    hidePromotion();
    render();
    scheduleTiltBest();
  }

  function commit(move) {
    var tiltDelta = 0;
    var tiltPlayerMove = isTiltbot() && mode === 'ai' && state.turn === playerColor;
    if (tiltPlayerMove) {
      var captured = state.board[move.to[0]][move.to[1]];
      if (!captured && move.ep) captured = state.board[move.from[0]][move.to[1]];
      if (captured) tiltDelta += 100;
      if (tiltBest && tiltBest.plies === history.length && tiltBest.key === moveKey(move)) tiltDelta += 200;
    }
    const san = E.toSan(state, move, view.moves);
    history.push({ state, move, san });
    state = E.makeMove(state, move);
    if (tiltPlayerMove) {
      if (E.inCheck(state, aiColor)) tiltDelta += 200;
      if (tiltDelta > 0) setTiltElo(currentBot.elo - tiltDelta);
    }
    selected = null;
    hidePromotion();
    render();
    queueAi();
  }

  function queueAi() {
    if (mode !== 'ai' || view.over || state.turn !== aiColor) return;
    const token = epoch;
    thinking = true;
    renderStatus();
    const botAtMove = currentBot;
    const delay = botAtMove && (botAtMove.id === 'engine' || botAtMove.id === 'tiltbot') ? 20 : AI_DELAY;
    window.setTimeout(function () {
      if (token !== epoch) return;

      const applyPick = function (pick) {
        if (token !== epoch) return;
        const move = pick && pick.move;
        const cheat = !!(pick && pick.cheat);
        thinking = false;
        if (!move) {
          render();
          return;
        }
        const legal = E.legalMoves(state);
        const san = E.toSan(state, move, legal);
        history.push({ state, move, san, cheat });
        state = E.makeMove(state, move);
        selected = null;
        render();
        scheduleTiltBest();
      };

      const localEnginePick = function () {
        return { move: chooseEngineMove(state, (botAtMove && botAtMove.elo) || 800), cheat: false };
      };

      const isStockfishBot = botAtMove && (botAtMove.id === 'engine' || botAtMove.id === 'tiltbot');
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
    }
    selected = null;
    hidePromotion();
    render();
    scheduleTiltBest();
  }

  function updateHint() {
    const botName = currentBot ? currentBot.name : 'The computer';
    hintEl.textContent = mode === 'ai'
      ? 'You play ' + (playerColor === 'w' ? 'White' : 'Black') + '. ' + botName + ' plays ' + (aiColor === 'w' ? 'White' : 'Black') + '.'
        + (isTiltbot() ? ' Tiltbot Elo: ' + currentBot.elo : '')
      : 'Two players share this board. White moves first.';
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

        if (last && ((last.from[0] === r && last.from[1] === c) || (last.to[0] === r && last.to[1] === c))) {
          cell.classList.add('last');
        }
        if (selected && selected[0] === r && selected[1] === c) cell.classList.add('selected');
        if (view.check && piece && piece.type === 'k' && piece.color === state.turn) cell.classList.add('check');
        if (target) cell.classList.add(piece || target.ep ? 'capture' : 'target');

        if (piece) {
          const img = document.createElement('img');
          img.className = 'piece ' + (piece.color === 'w' ? 'white' : 'black');
          img.src = 'pieces/' + (piece.color === 'w' ? 'white' : 'black') + '-' + PIECE_NAMES[piece.type] + '.png';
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
        cell.addEventListener('click', function () { onSquareClick(r, c); });
        boardEl.appendChild(cell);
      }
    }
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
      img.src = 'pieces/' + (color === 'w' ? 'white' : 'black') + '-' + PROMO_NAMES[move.promotion] + '.png';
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
  modeEl.addEventListener('change', function () {
    mode = modeEl.value;
    updateHint();
    newGame();
  });

  renderBots();
  state = E.initialState();
  updateHint();
  showScreen('home');
})();
