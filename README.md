# MahjongNOW

Instant, free-play **Hong Kong 136-Tile Mahjong** right in your browser — open a table, optionally pick a guest name, and deal in seconds.

## Highlights
- **Zero-Friction Guest Play**: Immediate **Play Solo** (you + 3 clearly labeled bots) and **Create Private Table** (shareable invite link, 1–4 humans with automatic bot fill). Server-issued `HttpOnly` guest session cookie restores your seat & hand across refreshes.
- **Authoritative HK 136-Tile Ruleset (v1)**: See [docs/RULESET_V1.md](docs/RULESET_V1.md). Three suits, Winds, and Dragons; 0 minimum fan; East starts with 14 tiles; server-side shuffled wall, Chow/Pong/Kong (Exposed, Concealed, Added + Robbing the Kong & Replacement Draws), Win/Pass, priority resolution (`Win > Pong/Kong > Chow`), deterministic counter-clockwise tie-break, and full fan & free-play score breakdown.
- **High-Fidelity Tactile Tile Interaction**: Custom SVG artwork for all 34 tiles with corner indices, visibly separated newly drawn tile, smooth spring selection/hover/discard animations, separate tap-to-select & confirm discard on touch, **flick-to-discard** mobile gesture, and full keyboard controls (`←`/`→`, `Enter`/`Space`, `W`/`K`/`P`/`C`/`X`, `T`).
- **Theme Configuration System**: Switch instantaneously between **Club Mode** (3D-perspective walnut parlor table, emerald felt, soft ambient shadows) and **Zen Mode** (flat, high-contrast porcelain top-down board) while preserving room, hand, turn, and selected tile.

## Environment & Local Run

- **Verified Node.js**: `v24.13.0` (requires `>= 20`)
- **Verified pnpm**: `10.28.2` (requires `>= 9`)

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Build shared rules engine (first time)
pnpm --filter @mahjongnow/engine build

# 3. Start both server (http://127.0.0.1:3001) and Vite client (http://127.0.0.1:5173)
pnpm dev
```

- **App URL (dev)**: `http://127.0.0.1:5173`
- **API / WebSocket server (dev)**: `http://127.0.0.1:3001`
- **Production build & single-port serve**:
  ```bash
  pnpm build
  pnpm start
  # Serves both UI and API/WS on http://127.0.0.1:3001
  ```
- **Testing invite play locally**: Open a regular browser window and a private/incognito window (or separate browser profile) on the same machine, then open the `/room/<CODE>` invite link in the second window.

## Checks & Tests

```bash
pnpm typecheck
pnpm test
pnpm build
```

## Restart recovery

The production server stores private and solo tables together with guest profiles in
`PROFILE_STORE_PATH` (default `data/mahjongnow-profiles.json` under the server working directory).
Use a single server writer and mount persistent storage there for recovery across container replacement.
Keep the file outside the public web directory. It contains session credentials and hidden tiles.
The checked-in free Render configuration has no persistent disk.

Snapshots are batched for 800 ms and flushed on graceful shutdown. An abrupt crash can lose
recent changes. Tables expire after two hours idle. A seated player reconnecting with the
same browser session resumes the hand with fresh timers. Spectators cannot start the clock.
Voice, screen sharing, chat, drawings, temporary party events, rematch consent and AI-only
cage games are intentionally transient. Older profile files load without saved games.
