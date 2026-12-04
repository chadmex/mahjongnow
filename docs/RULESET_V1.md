# MahjongNOW — Hong Kong 136-Tile House Profile (v1)

This document is the authoritative ruleset for MahjongNOW v1.

## 1. Tile Set (136 Tiles)
- **Three Suits** (1–9, four copies each = 108 tiles):
  - **Characters (Wan / 萬)**: `1m`–`9m`
  - **Dots (Tong / 筒)**: `1p`–`9p`
  - **Bamboos (Tiao / 索)**: `1s`–`9s`
- **Honors** (four copies each = 28 tiles):
  - **Winds**: East (`E` / 東), South (`S` / 南), West (`W` / 西), North (`N` / 北)
  - **Dragons**: Red (`C` / 中), Green (`F` / 發), White (`B` / 白)
- **Excluded in v1**: Flowers, Seasons, and special non-standard hands (such as Thirteen Orphans or Seven Pairs).

## 2. Deal & Turn Order
- Four seats: **East (0) → South (1) → West (2) → North (3)**.
- **East** is the initial dealer, receives **14 tiles**, and discards first without drawing.
- **South, West, and North** each start with **13 tiles**.
- Normal play proceeds counter-clockwise: **East → South → West → North → East**.
- On a player's turn, they draw 1 tile from the live wall (kept visually separated from their concealed rack) and either declare a Self-Draw Win (**Tsumo**), declare a Concealed or Added **Kong**, or **Discard** one tile.
- If the live wall reaches **0 remaining tiles** after a discard with no winning claim, the hand ends in an **Exhaustive Draw**.

## 3. Winning Hand (Standard 4 Melds + 1 Pair)
- **Minimum Fan**: **0 Fan** (Chicken Hand / 平胡 or any valid 4 melds + 1 pair is legal to win).
- A valid winning hand consists of **4 melds + 1 pair (eyes)** across concealed and exposed tiles:
  - **Chow (上)**: 3 consecutive numbered tiles of the same suit (e.g., `3m 4m 5m`). Honors cannot form a Chow.
  - **Pong (碰)**: 3 identical tiles (suit or honor).
  - **Kong (槓)**: 4 identical tiles (exposed, concealed, or added). A Kong counts as **one meld**.
  - **Pair (眼)**: 2 identical tiles.

## 4. Claims & Priority Resolution
When a player discards a tile, other players with legal claims are offered only their valid options:
1. **Win (食糊 / Ron)**: Completes 4 melds + 1 pair with the discarded tile.
2. **Pong (碰)** / **Exposed Kong (明槓)**: Any other player holding 2 identical tiles (for Pong) or 3 identical tiles (for Exposed Kong).
3. **Chow (上)**: **Only the immediately next player in turn order** `(discarder + 1) % 4` may claim a Chow, using two concealed tiles to form a 3-tile sequence with the discard.
4. **Pass (過)**: Decline the claim.

### Server-Side Priority & Deterministic Tie-Break
- **Priority**: `Win` > `Pong / Exposed Kong` > `Chow`.
- **Deterministic Tie-Break**: If multiple players declare `Win` on the same discard, the claimant **closest in counter-clockwise turn order** after the discarder wins (`distance = (seat - discarder + 4) % 4`, smallest distance wins: `1 < 2 < 3`).
- Competing claims are resolved server-side once all eligible higher-or-equal-priority seats have acted (or timed out to Pass).

## 5. Kongs, Added Kongs, & Replacement Draws
- **Exposed Kong (明槓)**: Claim a discard when holding 3 identical tiles. Immediately draw a **replacement tile** from the back of the wall (if tiles remain) before discarding.
- **Concealed Kong (暗槓)**: On your own turn (with 14 tiles), declare 4 identical concealed tiles. Placed face-down/marked as concealed meld, then immediately draw a **replacement tile** from the back of the wall.
- **Added Kong (加槓)**: On your own turn, if you already have an exposed **Pong** and hold the 4th matching tile in your concealed hand, you may upgrade that Pong into an Added Kong.
  - **Robbing the Kong (搶槓)**: Before the replacement draw resolves, other players who can complete a valid winning hand with that 4th tile are given a Win-only claim window. If nobody robs the Kong, the declarer draws a **replacement tile**.
- **Win on Replacement Draw (槓上開花)**: Winning on the tile drawn immediately after a Kong awards bonus Fan.

## 6. Free-Play Scoring (Hong Kong 0-Min-Fan Profile)
All points are **valueless free-play scores** (starting bankroll: `1000` pts per player).

| Pattern | Fan | Description |
|---|---:|---|
| Base Win (0 Fan / Chicken Hand) | 0 | Any valid 4 melds + 1 pair |
| Self-Draw (自摸) | +1 | Winning on your own draw |
| Concealed Hand (門前清) | +1 | No exposed melds (concealed Kongs allowed) |
| Dragon Pong/Kong (三元牌) | +1 each | Pong or Kong of Red, Green, or White Dragon |
| Seat Wind Pong/Kong (門風) | +1 | Pong or Kong of your own seat wind |
| Prevalent Wind Pong/Kong (圈風) | +1 | Pong or Kong of the round's prevalent wind |
| All Chows (平胡) | +1 | All 4 melds are Chows (no honor melds) |
| Win on Replacement Draw (槓上開花) | +1 | Self-draw win from a Kong replacement tile |
| Robbing the Kong (搶槓) | +1 | Winning on another player's Added Kong tile |
| Last Tile Win (海底撈月) | +1 | Winning on the final draw or final discard |
| All Pongs (對對糊) | +3 | All 4 melds are Pongs or Kongs |
| Mixed One Suit (混一色) | +3 | Only one numbered suit plus Honor tiles |
| Pure One Suit (清一色) | +7 | Only one numbered suit, no Honors |
| All Honors (字一色) | +10 | Exclusively Wind and Dragon tiles |

- **Cap**: 10 Fan (Limit Hand).
- **Base Point Table** (per fan):
  - `0 Fan`: 8 pts · `1 Fan`: 16 pts · `2 Fan`: 32 pts · `3 Fan`: 64 pts · `4–5 Fan`: 128 pts · `6–7 Fan`: 192 pts · `8–9 Fan`: 256 pts · `10+ Fan`: 384 pts.
- **Payout**:
  - **Discard Win (Ron)**: The discarder pays `2 × base` points to the winner (other players pay 0).
  - **Self-Draw (Tsumo)**: Each of the 3 other players pays `base` points to the winner (`3 × base` total).
  - **Robbing the Kong**: The player who declared the Added Kong pays `2 × base` points to the winner.
- **Exhaustive Draw**: No points change hands.
- **Next Hand Dealer Rotation**: If East wins, East retains dealership; otherwise dealership rotates counter-clockwise (`South` becomes new East, etc.).
