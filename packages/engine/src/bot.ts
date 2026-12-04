import { getLegalActions } from './game.js';
import {
  ALL_TILE_KINDS,
  SEAT_WINDS,
  TILE_KIND_INDEX,
  getTileRank,
  getTileSuit,
  isDragonTile,
  isHonorTile,
  isSuitTile,
  makeSuitKind,
} from './tiles.js';
import type { HandState, PlayerAction, SeatIndex, TileInstance, TileKind } from './types.js';

/**
 * Heuristic score for how coherent a concealed hand is (higher = closer to winning).
 * Uses ONLY the bot's own tiles and public information (prevalent wind, seat wind, public discards).
 */
function scoreConcealedStructure(
  kinds: readonly TileKind[],
  seatWind: TileKind,
  prevalentWind: TileKind,
  publicCounts: Record<TileKind, number>,
): number {
  const counts = new Array<number>(ALL_TILE_KINDS.length).fill(0);
  for (const k of kinds) {
    counts[TILE_KIND_INDEX[k]]! += 1;
  }

  let score = 0;

  // Greedily reward complete triples and pairs
  const working = [...counts];
  for (let i = 0; i < working.length; i += 1) {
    if (working[i]! >= 3) {
      working[i]! -= 3;
      score += 36;
    }
  }

  // Greedily reward complete sequences
  for (let suitBase = 0; suitBase < 27; suitBase += 9) {
    for (let r = 0; r <= 6; r += 1) {
      while (working[suitBase + r]! > 0 && working[suitBase + r + 1]! > 0 && working[suitBase + r + 2]! > 0) {
        working[suitBase + r]! -= 1;
        working[suitBase + r + 1]! -= 1;
        working[suitBase + r + 2]! -= 1;
        score += 34;
      }
    }
  }

  // Reward pairs (especially value honors)
  let pairs = 0;
  for (let i = 0; i < working.length; i += 1) {
    if (working[i]! >= 2) {
      const k = ALL_TILE_KINDS[i]!;
      working[i]! -= 2;
      pairs += 1;
      const isValueHonor = isDragonTile(k) || k === seatWind || k === prevalentWind;
      score += pairs === 1 ? (isValueHonor ? 19 : 16) : (isValueHonor ? 15 : 11);
    }
  }

  // Reward connected proto-sequences (ryanmen / kanchan / penchan)
  for (let suitBase = 0; suitBase < 27; suitBase += 9) {
    for (let r = 0; r <= 7; r += 1) {
      if (working[suitBase + r]! > 0 && working[suitBase + r + 1]! > 0) {
        working[suitBase + r]! -= 1;
        working[suitBase + r + 1]! -= 1;
        // Open-ended wait (e.g. 4-5) is stronger than edge wait (1-2 / 8-9)
        const isEdge = r === 0 || r === 7;
        score += isEdge ? 7 : 12;
      }
    }
    for (let r = 0; r <= 6; r += 1) {
      if (working[suitBase + r]! > 0 && working[suitBase + r + 2]! > 0) {
        working[suitBase + r]! -= 1;
        working[suitBase + r + 2]! -= 1;
        score += 6;
      }
    }
  }

  // Remaining singletons: prefer flexible middle suit tiles over isolated honors or dead tiles
  for (let i = 0; i < working.length; i += 1) {
    if (working[i]! > 0) {
      const k = ALL_TILE_KINDS[i]!;
      const deadCount = publicCounts[k] ?? 0;
      if (isHonorTile(k)) {
        const isValue = isDragonTile(k) || k === seatWind || k === prevalentWind;
        score += isValue && deadCount === 0 ? 1.5 : -4 - deadCount;
      } else {
        const rank = getTileRank(k)!;
        const centrality = 4 - Math.abs(5 - rank);
        score += centrality * 0.8 - deadCount * 0.4;
      }
    }
  }

  return score;
}

function countPublicTiles(state: HandState): Record<TileKind, number> {
  const counts = {} as Record<TileKind, number>;
  for (const k of ALL_TILE_KINDS) counts[k] = 0;
  for (const s of [0, 1, 2, 3] as SeatIndex[]) {
    const p = state.players[s];
    for (const d of p.discards) {
      counts[d.tile.kind] += 1;
    }
    for (const m of p.melds) {
      if (m.type !== 'kong_concealed') {
        for (const t of m.tiles) {
          counts[t.kind] += 1;
        }
      }
    }
  }
  return counts;
}

function chooseBestDiscard(
  concealed: readonly TileInstance[],
  seatWind: TileKind,
  prevalentWind: TileKind,
  publicCounts: Record<TileKind, number>,
): TileInstance {
  let bestTile = concealed[0]!;
  let bestScore = -Infinity;

  for (let i = 0; i < concealed.length; i += 1) {
    const candidate = concealed[i]!;
    const remaining: TileKind[] = [];
    for (let j = 0; j < concealed.length; j += 1) {
      if (i !== j) remaining.push(concealed[j]!.kind);
    }

    let score = scoreConcealedStructure(remaining, seatWind, prevalentWind, publicCounts);

    // Slight tie-breaker: prefer discarding tiles already seen in discards (safer)
    score += (publicCounts[candidate.kind] ?? 0) * 0.35;

    // Slight penalty for keeping isolated terminals when middle tiles exist
    if (isSuitTile(candidate.kind)) {
      const suit = getTileSuit(candidate.kind)!;
      const rank = getTileRank(candidate.kind)!;
      const left = makeSuitKind(suit, rank - 1);
      const right = makeSuitKind(suit, rank + 1);
      const hasNeighbor = remaining.some((k) => k === left || k === right || k === candidate.kind);
      if (!hasNeighbor && (rank === 1 || rank === 9)) {
        score += 1.2;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestTile = candidate;
    }
  }

  return bestTile;
}

/**
 * Picks a 100% legal action for a bot using ONLY its own concealed hand + public board info.
 */
export function chooseBotAction(state: HandState, seat: SeatIndex): PlayerAction | null {
  const legal = getLegalActions(state, seat);
  if (legal.length === 0) return null;

  const seatWind = SEAT_WINDS[seat];
  const prevalentWind = state.prevalentWind;
  const publicCounts = countPublicTiles(state);
  const player = state.players[seat];

  // 1. Always take a Win immediately!
  const winOpt = legal.find((o) => o.action.type === 'win_tsumo' || o.action.type === 'win_ron');
  if (winOpt) return winOpt.action;

  // 2. Own turn ('discard' phase)
  if (state.phase === 'discard') {
    // Concealed Kong: always worth taking when wall has tiles left
    const concealedKong = legal.find((o) => o.action.type === 'kong_concealed');
    if (concealedKong && state.wall.length >= 4) {
      return concealedKong.action;
    }

    // Added Kong: take when wall has tiles left
    const addedKong = legal.find((o) => o.action.type === 'kong_added');
    if (addedKong && state.wall.length >= 6) {
      return addedKong.action;
    }

    // Discard highest-EV tile
    const discardTile = chooseBestDiscard(player.concealed, seatWind, prevalentWind, publicCounts);
    return { type: 'discard', tileId: discardTile.id };
  }

  // 3. Claim phase: evaluate Exposed Kong, Pong, Chow vs Pass
  if (state.phase === 'claim' && state.pendingClaim) {
    const currentScore = scoreConcealedStructure(
      player.concealed.map((t) => t.kind),
      seatWind,
      prevalentWind,
      publicCounts,
    );

    // Check Exposed Kong
    const kongOpt = legal.find((o) => o.action.type === 'kong_exposed');
    if (kongOpt && state.wall.length >= 6) {
      return kongOpt.action;
    }

    // Check Pong
    const pongOpt = legal.find((o) => o.action.type === 'pong');
    if (pongOpt) {
      const tileKind = state.pendingClaim.tile.kind;
      const isValueHonor = isDragonTile(tileKind) || tileKind === seatWind || tileKind === prevalentWind;
      const afterPong = player.concealed.filter((t) => t.kind !== tileKind);
      // Remove only 2 matching tiles
      const matching = player.concealed.filter((t) => t.kind === tileKind);
      const kept = [...afterPong, ...matching.slice(2)];
      const bestDiscard = chooseBestDiscard(kept, seatWind, prevalentWind, publicCounts);
      const afterDiscardKinds = kept.filter((t) => t.id !== bestDiscard.id).map((t) => t.kind);
      const newScore =
        36 + scoreConcealedStructure(afterDiscardKinds, seatWind, prevalentWind, publicCounts);

      if (isValueHonor || newScore >= currentScore + 8) {
        return pongOpt.action;
      }
    }

    // Check Chow options
    const chowOpts = legal.filter((o) => o.action.type === 'chow');
    let bestChow: { action: PlayerAction; gain: number } | null = null;
    for (const opt of chowOpts) {
      if (opt.action.type !== 'chow') continue;
      const [idA, idB] = opt.action.tileIds;
      const kept = player.concealed.filter((t) => t.id !== idA && t.id !== idB);
      if (kept.length === 0) continue;
      const bestDiscard = chooseBestDiscard(kept, seatWind, prevalentWind, publicCounts);
      const afterDiscardKinds = kept.filter((t) => t.id !== bestDiscard.id).map((t) => t.kind);
      const newScore =
        34 + scoreConcealedStructure(afterDiscardKinds, seatWind, prevalentWind, publicCounts);
      const gain = newScore - currentScore;
      if (gain >= 14 && (!bestChow || gain > bestChow.gain)) {
        bestChow = { action: opt.action, gain };
      }
    }

    if (bestChow) {
      return bestChow.action;
    }

    return { type: 'pass' };
  }

  return legal[0]!.action;
}
