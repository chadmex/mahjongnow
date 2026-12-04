import { getWaitingTiles } from './evaluator.js';
import { getLegalActions } from './game.js';
import {
  ALL_TILE_KINDS,
  SEAT_WINDS,
  TILE_KIND_INDEX,
  getNextDoraKind,
  getTileRank,
  getTileSuit,
  isDragonTile,
  isHonorTile,
  isSimpleTile,
  isSuitTile,
  makeSuitKind,
} from './tiles.js';
import type {
  HandState,
  PlayerAction,
  RulesetId,
  SeatIndex,
  Suit,
  TileInstance,
  TileKind,
} from './types.js';

/**
 * Computes tiles guaranteed safe (Genbutsu) against all active Riichi opponents:
 * tiles already discarded by each Riichi player, or discarded by anyone after their Riichi turn.
 */
function computeGenbutsuSafeTiles(state: HandState, selfSeat: SeatIndex): Set<TileKind> {
  const riichiOppSeats = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) => s !== selfSeat && state.players[s].isRiichi,
  );
  if (riichiOppSeats.length === 0) return new Set();

  let intersection: Set<TileKind> | null = null;
  for (const opp of riichiOppSeats) {
    const oppPlayer = state.players[opp];
    const safeForOpp = new Set<TileKind>();
    let declTurn = Infinity;
    for (const d of oppPlayer.discards) {
      safeForOpp.add(d.tile.kind);
      if (d.isRiichiDeclaration && d.turnNumber < declTurn) {
        declTurn = d.turnNumber;
      }
    }
    if (declTurn < Infinity) {
      for (const s of [0, 1, 2, 3] as SeatIndex[]) {
        for (const d of state.players[s].discards) {
          if (d.turnNumber >= declTurn) safeForOpp.add(d.tile.kind);
        }
      }
    }
    if (intersection === null) {
      intersection = safeForOpp;
    } else {
      const next = new Set<TileKind>();
      for (const k of intersection) {
        if (safeForOpp.has(k)) next.add(k);
      }
      intersection = next;
    }
  }
  return intersection ?? new Set();
}

/**
 * Heuristic score for how coherent, high-value, and ruleset-aligned a concealed hand is.
 * Uses ONLY the bot's own tiles and public information.
 */
function scoreConcealedStructure(
  kinds: readonly TileKind[],
  seatWind: TileKind,
  prevalentWind: TileKind,
  publicCounts: Record<TileKind, number>,
  rulesetId: RulesetId,
  doraKinds: ReadonlySet<TileKind>,
): number {
  const counts = new Array<number>(ALL_TILE_KINDS.length).fill(0);
  for (const k of kinds) {
    counts[TILE_KIND_INDEX[k]]! += 1;
  }

  let score = 0;

  // Value Dora tiles in Riichi mode!
  if (rulesetId === 'riichi' && doraKinds.size > 0) {
    for (const k of kinds) {
      if (doraKinds.has(k)) score += 9;
    }
  }

  // Flush bias for higher-minimum rulesets (MCR / HK New 18 / ORAMA)
  if (rulesetId === 'mcr' || rulesetId === 'hk-new18' || rulesetId === 'orama-18') {
    const suitTotals: Record<Suit, number> = { m: 0, p: 0, s: 0 };
    for (const k of kinds) {
      const s = getTileSuit(k);
      if (s) suitTotals[s] += 1;
    }
    const maxSuitCount = Math.max(suitTotals.m, suitTotals.p, suitTotals.s);
    if (maxSuitCount >= 7) {
      score += (maxSuitCount - 6) * 5;
    }
  }

  // Greedily reward complete triples
  const working = [...counts];
  for (let i = 0; i < working.length; i += 1) {
    if (working[i]! >= 3) {
      const k = ALL_TILE_KINDS[i]!;
      working[i]! -= 3;
      const isValueHonor = isDragonTile(k) || k === seatWind || k === prevalentWind;
      score += isValueHonor ? 46 : 36;
    }
  }

  // Greedily reward complete sequences
  for (let suitBase = 0; suitBase < 27; suitBase += 9) {
    for (let r = 0; r <= 6; r += 1) {
      while (
        working[suitBase + r]! > 0 &&
        working[suitBase + r + 1]! > 0 &&
        working[suitBase + r + 2]! > 0
      ) {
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
      score += pairs === 1 ? (isValueHonor ? 21 : 16) : isValueHonor ? 16 : 11;
    }
  }

  // Reward connected proto-sequences
  for (let suitBase = 0; suitBase < 27; suitBase += 9) {
    for (let r = 0; r <= 7; r += 1) {
      if (working[suitBase + r]! > 0 && working[suitBase + r + 1]! > 0) {
        working[suitBase + r]! -= 1;
        working[suitBase + r + 1]! -= 1;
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

  // Remaining singletons
  for (let i = 0; i < working.length; i += 1) {
    if (working[i]! > 0) {
      const k = ALL_TILE_KINDS[i]!;
      const deadCount = publicCounts[k] ?? 0;
      if (isHonorTile(k)) {
        const isValue = isDragonTile(k) || k === seatWind || k === prevalentWind;
        score += isValue && deadCount === 0 ? 2 : -4.5 - deadCount;
      } else {
        const rank = getTileRank(k)!;
        const centrality = 4 - Math.abs(5 - rank);
        score += centrality * 0.85 - deadCount * 0.4;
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
  rulesetId: RulesetId,
  doraKinds: ReadonlySet<TileKind>,
  safeAgainstRiichi: ReadonlySet<TileKind>,
  defenseMode: boolean,
): TileInstance {
  let bestTile = concealed[0]!;
  let bestScore = -Infinity;

  for (let i = 0; i < concealed.length; i += 1) {
    const candidate = concealed[i]!;
    const remaining: TileKind[] = [];
    for (let j = 0; j < concealed.length; j += 1) {
      if (i !== j) remaining.push(concealed[j]!.kind);
    }

    let score = scoreConcealedStructure(
      remaining,
      seatWind,
      prevalentWind,
      publicCounts,
      rulesetId,
      doraKinds,
    );

    const deadCount = publicCounts[candidate.kind] ?? 0;
    score += deadCount * 0.35;

    // Riichi fold/defense mode: heavily prefer Genbutsu safe tiles & dead honors over live middle/Dora tiles!
    if (defenseMode) {
      if (safeAgainstRiichi.has(candidate.kind)) {
        score += 55;
      } else if (isHonorTile(candidate.kind) && deadCount >= 2) {
        score += 24;
      } else if (isSuitTile(candidate.kind)) {
        const rank = getTileRank(candidate.kind)!;
        if (rank >= 3 && rank <= 7 && deadCount === 0) {
          score -= 22;
        }
      }
      if (doraKinds.has(candidate.kind) && !safeAgainstRiichi.has(candidate.kind)) {
        score -= 28;
      }
    }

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

  const doraKinds = new Set<TileKind>(
    state.rulesetId === 'riichi'
      ? state.doraIndicators.map((d) => getNextDoraKind(d.kind))
      : [],
  );
  const anyOppRiichi = ([0, 1, 2, 3] as SeatIndex[]).some(
    (s) => s !== seat && state.players[s].isRiichi,
  );
  const safeAgainstRiichi = anyOppRiichi ? computeGenbutsuSafeTiles(state, seat) : new Set<TileKind>();

  // 1. Always take a Win immediately!
  const winOpt = legal.find((o) => o.action.type === 'win_tsumo' || o.action.type === 'win_ron');
  if (winOpt) return winOpt.action;

  // 2. Own turn ('discard' phase)
  if (state.phase === 'discard') {
    // In Riichi mode, pick the BEST Riichi discard (maximizing live non-Furiten wait outs!)
    const riichiOpts = legal.filter((o) => o.action.type === 'riichi');
    if (riichiOpts.length > 0) {
      let bestRiichi = riichiOpts[0]!.action;
      let bestOuts = -Infinity;
      const ownDiscardKinds = new Set(player.discards.map((d) => d.tile.kind));

      for (const opt of riichiOpts) {
        if (opt.action.type !== 'riichi') continue;
        const discId = opt.action.tileId;
        const remaining = player.concealed.filter((t) => t.id !== discId);
        const waits = getWaitingTiles(remaining, player.melds.length, 'riichi');
        const isFuriten = waits.some((w) => ownDiscardKinds.has(w));
        let outs = 0;
        for (const w of waits) {
          const ownHolding = remaining.filter((t) => t.kind === w).length;
          const live = Math.max(0, 4 - (publicCounts[w] ?? 0) - ownHolding);
          outs += live + (doraKinds.has(w) ? 1.5 : 0);
        }
        const total = outs - (isFuriten ? 6 : 0);
        if (total > bestOuts) {
          bestOuts = total;
          bestRiichi = opt.action;
        }
      }
      return bestRiichi;
    }

    // If locked in Riichi, only legal discard is the newly drawn tile
    if (player.isRiichi) {
      const onlyDiscard = legal.find((o) => o.action.type === 'discard');
      return onlyDiscard ? onlyDiscard.action : legal[0]!.action;
    }

    // Concealed Kong: avoid gifting Kan Dora when an opponent is already in Riichi!
    const concealedKong = legal.find((o) => o.action.type === 'kong_concealed');
    if (concealedKong && state.wall.length >= 4 && !anyOppRiichi) {
      return concealedKong.action;
    }

    // Added Kong: skip if an opponent is in Riichi (high Chankan + Kan Dora risk!)
    const addedKong = legal.find((o) => o.action.type === 'kong_added');
    if (addedKong && state.wall.length >= 6 && !anyOppRiichi) {
      return addedKong.action;
    }

    // Check if bot is already Tenpai (if Tenpai, keep pushing; otherwise fold defensively against Riichi!)
    const isAlreadyTenpai = player.concealed.some((cand) => {
      const rem = player.concealed.filter((t) => t.id !== cand.id);
      return getWaitingTiles(rem, player.melds.length, state.rulesetId).length > 0;
    });
    const defenseMode = anyOppRiichi && !isAlreadyTenpai;

    const discardTile = chooseBestDiscard(
      player.concealed,
      seatWind,
      prevalentWind,
      publicCounts,
      state.rulesetId,
      doraKinds,
      safeAgainstRiichi,
      defenseMode,
    );
    return { type: 'discard', tileId: discardTile.id };
  }

  // 3. Claim phase: evaluate Exposed Kong, Pong, Chow vs Pass
  if (state.phase === 'claim' && state.pendingClaim) {
    const tileKind = state.pendingClaim.tile.kind;
    const isValueHonor =
      isDragonTile(tileKind) || tileKind === seatWind || tileKind === prevalentWind;

    // Don't carelessly open hands while an opponent is in Riichi unless calling a Value Honor
    if (anyOppRiichi && !isValueHonor) {
      return { type: 'pass' };
    }

    // In Riichi mode, stay closed unless calling a guaranteed Yaku (Yakuhai or Tanyao)
    const alreadyHasOpenYaku =
      player.melds.some(
        (m) =>
          (m.type === 'pong' || m.type === 'kong_exposed' || m.type === 'kong_added') &&
          (isDragonTile(m.tiles[0]!.kind) ||
            m.tiles[0]!.kind === seatWind ||
            m.tiles[0]!.kind === prevalentWind),
      ) ||
      (player.concealed.every((t) => isSimpleTile(t.kind)) && isSimpleTile(tileKind));

    if (state.rulesetId === 'riichi' && !isValueHonor && !alreadyHasOpenYaku) {
      return { type: 'pass' };
    }

    // High-minimum-fan discipline for MCR (8 Fan) / HK New 18 (3 Fan): avoid opening weak directionless hands!
    const suitCounts: Record<Suit, number> = { m: 0, p: 0, s: 0 };
    for (const t of player.concealed) {
      const s = getTileSuit(t.kind);
      if (s) suitCounts[s] += 1;
    }
    const dominantSuitCount = Math.max(suitCounts.m, suitCounts.p, suitCounts.s);
    const hasHighValuePlan =
      isValueHonor ||
      alreadyHasOpenYaku ||
      dominantSuitCount >= 8 ||
      player.melds.length >= 2;

    if (state.rulesetId === 'mcr' && !hasHighValuePlan) {
      return { type: 'pass' };
    }

    const currentScore = scoreConcealedStructure(
      player.concealed.map((t) => t.kind),
      seatWind,
      prevalentWind,
      publicCounts,
      state.rulesetId,
      doraKinds,
    );

    // Check Exposed Kong (avoid against Riichi)
    const kongOpt = legal.find((o) => o.action.type === 'kong_exposed');
    if (kongOpt && state.wall.length >= 6 && !anyOppRiichi && (state.rulesetId !== 'riichi' || isValueHonor)) {
      return kongOpt.action;
    }

    // Check Pong
    const pongOpt = legal.find((o) => o.action.type === 'pong');
    if (pongOpt) {
      const afterPong = player.concealed.filter((t) => t.kind !== tileKind);
      const matching = player.concealed.filter((t) => t.kind === tileKind);
      const kept = [...afterPong, ...matching.slice(2)];
      const bestDiscard = chooseBestDiscard(
        kept,
        seatWind,
        prevalentWind,
        publicCounts,
        state.rulesetId,
        doraKinds,
        safeAgainstRiichi,
        false,
      );
      const afterDiscardKinds = kept.filter((t) => t.id !== bestDiscard.id).map((t) => t.kind);
      const newScore =
        36 +
        scoreConcealedStructure(
          afterDiscardKinds,
          seatWind,
          prevalentWind,
          publicCounts,
          state.rulesetId,
          doraKinds,
        );

      const pongThreshold = state.rulesetId === 'hk-new18' || state.rulesetId === 'mcr' ? 14 : 8;
      if (isValueHonor || newScore >= currentScore + pongThreshold) {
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
      const bestDiscard = chooseBestDiscard(
        kept,
        seatWind,
        prevalentWind,
        publicCounts,
        state.rulesetId,
        doraKinds,
        safeAgainstRiichi,
        false,
      );
      const afterDiscardKinds = kept.filter((t) => t.id !== bestDiscard.id).map((t) => t.kind);
      const newScore =
        34 +
        scoreConcealedStructure(
          afterDiscardKinds,
          seatWind,
          prevalentWind,
          publicCounts,
          state.rulesetId,
          doraKinds,
        );
      const gain = newScore - currentScore;
      const threshold = state.rulesetId === 'mcr' || state.rulesetId === 'hk-new18' ? 20 : 14;
      if (gain >= threshold && (!bestChow || gain > bestChow.gain)) {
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
