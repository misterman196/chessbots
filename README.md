# Gambit — chess website base

A static, dependency-free chess board. Open `index.html` in any modern browser — no build step, no server required.

## Features

- **Home screen with opponent picker:** square bot tiles labelled `Name (Elo)`. Clicking a tile opens a small chooser with **White / Black / Random**; the board auto-flips when you play Black. A muted "More bots � Coming soon" tile marks the slot. Current opponents: **The Engine** (300–3200 Elo slider, Stockfish WASM with JS fallback), **Tiltfish** (starts 3200 Elo, loses 200 per player's best move or check, 100 per captured piece), **Little Timmy** (300, bends rules when losing) **Little Timmy** (300, bends rules when losing) and **1v1** (local two-player).
- **Little Timmy** (`timmy.js`): plays noisy material-greed (~300 elo). When down ≥2 pawns of material he may spend one of **3 rule breaks per game** (cooldown 2 of his turns): rook moves diagonally, bishop moves straight, queen hops like a knight, pawn slips sideways. Every cheat must land on a square safe from immediate capture and cannot leave his own king in check. He never cheats when he has no legal moves, so checkmate and stalemate always end the game — he is annoying, not invincible. Cheated moves are marked with `*` in the move list and a footnote.
- Full legal move generation: castling, en passant, promotion (with a picker), check, checkmate, stalemate.
- Click-to-move board with legal-move dots, capture rings, last-move highlight, and a check indicator.
- Two modes: **Computer** (you are White, the bot replies as Black) or **Two players** (local hot-seat).
- Move list in algebraic notation (SAN), turn indicator, flip board, undo, new game.
- Draw detection for stalemate, fifty-move rule, and insufficient material.
- Responsive layout, keyboard-focusable squares, and `Escape` to cancel a selection or promotion.
- Simple built-in AI: 2-ply negamax with alpha-beta pruning, material + centralisation evaluation, capture-first move ordering.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page shell: board container, promotion dialog, side panel. |
| `styles.css` | Theme, board grid, piece rendering, highlights, responsive layout. |
| `engine.js` | Rules engine: state, pseudo/legal moves, attack detection, `makeMove`, SAN, status, evaluation, search. Exposed as `window.ChessEngine`. |
| `timmy.js` | Little Timmy bot: weak noisy material play, rule-break move generator, cheat budget/cooldown logic. Exposed as `window.TimmyBot`. |
| `app.js` | DOM rendering, click handling, promotion flow, AI scheduling, undo/flip/reset. |

## Extending it

- **Stronger bot:** raise `AI_DEPTH` in `app.js` (3 is noticeably slower), or move `chooseAiMove` into a Web Worker and add iterative deepening / quiescence search.
- **Game records:** the engine state is plain JSON — add FEN/PGN import and export around `initialState` and `history` in `app.js`.
- **Online play:** swap the local `commit`/`queueAi` flow for a WebSocket relay; moves are already serialisable (`{ from, to, promotion, ... }`).
- **Polish:** drag-and-drop movement, sound effects, clocks, and persisted game state via `localStorage`.
