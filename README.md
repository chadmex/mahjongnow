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

## Passwordless accounts

Guest play stays available without an email. The homepage shows **Sign in / Register**
when the server has both email settings. First verification links the current guest.
An existing email restores its original profile without merging a second guest's chips.
Signing in elsewhere revokes the previous login. Sign-out creates a fresh guest.

Use a single server process with a durable, private `PROFILE_STORE_PATH` as described above.
Store these values in the game server's environment, outside Git and the Vite frontend.

| Setting | Value |
| --- | --- |
| `RESEND_API_KEY` | A Resend sending-only key authorized for the sender domain |
| `MAHJONG_EMAIL_FROM` | A sender on your verified domain, for example `MahjongNOW <login@example.com>` |
| `CORS_ORIGIN` | Optional, comma-separated exact frontend origins. The default production site is `https://mahjongnow.vercel.app` |

For a private delivery test, Resend's test sender `onboarding@resend.dev` can only
deliver to the Resend account owner. Use a verified domain before inviting players.
The server does not require a Render API key at runtime.

Codes expire after ten minutes and allow five attempts. They are scoped to one
browser session. A resend replaces that session's prior code. Requests are
limited per address, session, IP and server. Pending codes and rate limits are
in memory and reset on restart. Stored profiles include email addresses and
session credentials. Restrict access to the storage directory and its backups.

### Owner-only preview

With the Resend test sender, set `MAHJONG_PREVIEW_INBOX_SHA256` to the lowercase hex
SHA-256 digest of the trimmed, lowercased Resend account email address. The server
checks that restriction before sending any code. Open `/?login=preview` and select
**Sign in / Register**. The link alone grants no access. The test sender stays
disabled without the restriction. For public launch, configure durable storage,
switch to a verified sender, and remove the preview hash.

### Optional Brevo delivery

The default provider is Resend. To switch, verify the sender in Brevo and enable
transactional email. Set server variables `MAHJONG_EMAIL_PROVIDER=brevo`,
`BREVO_API_KEY` and `MAHJONG_EMAIL_FROM` (a plain verified address).
Keep the preview hash while testing. Remove it only when public delivery and
durable account storage are ready. The provider does not automatically fail
over to another service. Brevo may rewrite a free sender address.
