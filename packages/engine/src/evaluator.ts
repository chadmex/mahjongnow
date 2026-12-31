import {
  ALL_TILE_KINDS,
  GREEN_TILE_KINDS,
  ORAMA_FLOWER_LABELS,
  REVERSIBLE_TILE_KINDS,
  THIRTEEN_ORPHAN_KINDS,
  TILE_KIND_INDEX,
  WIND_LABELS,
  getNextDoraKind,
  getTileRank,
  getTileSuit,
  isDragonTile,
  isHonorTile,
  isSimpleTile,
  isSuitTile,
  isTerminalOrHonor,
  isTerminalTile,
  isWindTile,
  makeSuitKind,
} from './tiles.js';
import type {
  AnimalKind,
  FanItem,
  Meld,
  OramaFlowerKind,
  OramaSkillLevel,
  RulesetId,
  SeatIndex,
  Suit,
  TileInstance,
  TileKind,
  WindCode,
  WinningMeldGroup,
} from './types.js';

export interface WinEvaluation {
  rulesetId: RulesetId;
  unitLabel: 'Fan' | 'Han' | 'Pts' | 'Tai';
  tierLabel?: string;
  melds: WinningMeldGroup[];
  fans: FanItem[];
  totalFan: number;
  cappedFan: number;
  basePoints: number;
}

export interface EvaluateWinInput {
  rulesetId?: RulesetId;
  concealed: readonly TileInstance[];
  melds: readonly Meld[];
  winningTile: TileInstance;
  /** Whether winningTile is already included inside `concealed` (true for Tsumo, false for Ron/Robbing Kong) */
  winningTileInConcealed: boolean;
  seatWind: WindCode;
  prevalentWind: WindCode;
  winMethod: 'tsumo' | 'ron' | 'robbing_kong';
  isReplacementDraw: boolean;
  isLastTile: boolean;
  /** SG/MY Animal bonus tiles collected by this seat */
  bonusTiles?: readonly AnimalKind[];
  /** PB ORAMA 108 Flower tiles collected by this seat */
  flowers?: readonly OramaFlowerKind[];
  /** PB ORAMA 108 active Wildcard Joker tile kind */
  jokerTileKind?: TileKind | null;
  /** PB ORAMA 108 competitive tier ('kejuaraan' = 5-pt min, 'pemula' = 0-pt min) */
  oramaLevel?: OramaSkillLevel;
  /** Dealer repeat streak count (Riichi Honba & Taiwan 16 連莊拉莊) */
  honbaCount?: number;
  /** Riichi-specific context */
  isRiichi?: boolean;
  isDoubleRiichi?: boolean;
  isIppatsu?: boolean;
  isFirstUninterruptedDraw?: boolean;
  doraIndicators?: readonly TileKind[];
  uraDoraIndicators?: readonly TileKind[];
}

interface ConcealedDecomp {
  melds: { type: 'chow' | 'pong'; kinds: TileKind[] }[];
  pair: TileKind;
}

function buildCounts(kinds: readonly TileKind[]): number[] {
  const counts = new Array<number>(ALL_TILE_KINDS.length).fill(0);
  for (const k of kinds) {
    counts[TILE_KIND_INDEX[k]]! += 1;
  }
  return counts;
}

function findConcealedMelds(
  counts: number[],
  neededMelds: number,
  startIdx: number,
  acc: { type: 'chow' | 'pong'; kinds: TileKind[] }[],
  results: { type: 'chow' | 'pong'; kinds: TileKind[] }[][],
): void {
  if (neededMelds === 0) {
    for (let i = 0; i < counts.length; i += 1) {
      if (counts[i]! !== 0) return;
    }
    results.push([...acc]);
    return;
  }

  let idx = startIdx;
  while (idx < counts.length && counts[idx]! === 0) {
    idx += 1;
  }
  if (idx >= counts.length) return;

  const kind = ALL_TILE_KINDS[idx]!;

  // Option 1: Try Pong
  if (counts[idx]! >= 3) {
    counts[idx]! -= 3;
    acc.push({ type: 'pong', kinds: [kind, kind, kind] });
    findConcealedMelds(counts, neededMelds - 1, idx, acc, results);
    acc.pop();
    counts[idx]! += 3;
  }

  // Option 2: Try Chow (suit tiles rank 1..7)
  if (isSuitTile(kind)) {
    const suit = getTileSuit(kind)!;
    const rank = Number(kind[0]);
    if (rank <= 7) {
      const k2 = makeSuitKind(suit, rank + 1)!;
      const k3 = makeSuitKind(suit, rank + 2)!;
      const i2 = TILE_KIND_INDEX[k2];
      const i3 = TILE_KIND_INDEX[k3];
      if (counts[idx]! >= 1 && counts[i2]! >= 1 && counts[i3]! >= 1) {
        counts[idx]! -= 1;
        counts[i2]! -= 1;
        counts[i3]! -= 1;
        acc.push({ type: 'chow', kinds: [kind, k2, k3] });
        findConcealedMelds(counts, neededMelds - 1, idx, acc, results);
        acc.pop();
        counts[idx]! += 1;
        counts[i2]! += 1;
        counts[i3]! += 1;
      }
    }
  }
}

export function findStandardDecompositions(
  concealedKinds: readonly TileKind[],
  exposedMeldCount: number,
  requiredMelds: number = 4,
): ConcealedDecomp[] {
  const neededMelds = requiredMelds - exposedMeldCount;
  if (neededMelds < 0) return [];
  if (concealedKinds.length !== neededMelds * 3 + 2) return [];

  const counts = buildCounts(concealedKinds);
  const decomps: ConcealedDecomp[] = [];

  for (let i = 0; i < counts.length; i += 1) {
    if (counts[i]! >= 2) {
      counts[i]! -= 2;
      const meldSolutions: { type: 'chow' | 'pong'; kinds: TileKind[] }[][] = [];
      findConcealedMelds(counts, neededMelds, 0, [], meldSolutions);
      for (const melds of meldSolutions) {
        decomps.push({
          melds,
          pair: ALL_TILE_KINDS[i]!,
        });
      }
      counts[i]! += 2;
    }
  }

  return decomps;
}

export function isStandardWinningHand(
  concealedKinds: readonly TileKind[],
  exposedMeldCount: number,
  requiredMelds: number = 4,
): boolean {
  return findStandardDecompositions(concealedKinds, exposedMeldCount, requiredMelds).length > 0;
}

export function isSevenPairsHand(
  concealedKinds: readonly TileKind[],
  exposedMeldCount: number,
  strictDistinctPairs: boolean = false,
): boolean {
  if (exposedMeldCount !== 0 || concealedKinds.length !== 14) return false;
  const counts = buildCounts(concealedKinds);
  let pairs = 0;
  for (const c of counts) {
    if (c === 0) continue;
    if (strictDistinctPairs) {
      if (c !== 2) return false;
      pairs += 1;
    } else {
      if (c % 2 !== 0) return false;
      pairs += c / 2;
    }
  }
  return pairs === 7;
}

export function isThirteenOrphansHand(
  concealedKinds: readonly TileKind[],
  exposedMeldCount: number,
): boolean {
  if (exposedMeldCount !== 0 || concealedKinds.length !== 14) return false;
  const counts = buildCounts(concealedKinds);
  let hasPair = false;
  for (const kind of THIRTEEN_ORPHAN_KINDS) {
    const c = counts[TILE_KIND_INDEX[kind]]!;
    if (c === 0) return false;
    if (c === 2) {
      if (hasPair) return false;
      hasPair = true;
    } else if (c > 2) {
      return false;
    }
  }
  return hasPair;
}

export function isNineGatesHand(
  concealedKinds: readonly TileKind[],
  exposedMeldCount: number,
): boolean {
  if (exposedMeldCount !== 0 || concealedKinds.length !== 14) return false;
  const firstSuit = getTileSuit(concealedKinds[0]!);
  if (!firstSuit) return false;
  const rankCounts = new Array<number>(10).fill(0);
  for (const k of concealedKinds) {
    if (getTileSuit(k) !== firstSuit) return false;
    rankCounts[getTileRank(k)!]! += 1;
  }
  if (rankCounts[1]! < 3 || rankCounts[9]! < 3) return false;
  for (let r = 2; r <= 8; r += 1) {
    if (rankCounts[r]! < 1) return false;
  }
  return true;
}

/**
 * MCR Lesser / Greater Honors & Knitted Tiles (全不靠 / 七星不靠)
 */
export function checkMcrKnittedHand(
  concealedKinds: readonly TileKind[],
  exposedMeldCount: number,
): 'none' | 'lesser' | 'greater' {
  if (exposedMeldCount !== 0 || concealedKinds.length !== 14) return 'none';
  const seen = new Set<TileKind>();
  let honorCount = 0;
  const suitModMap = new Map<Suit, number>();
  const usedMods = new Set<number>();

  for (const k of concealedKinds) {
    if (seen.has(k)) return 'none';
    seen.add(k);
    if (isHonorTile(k)) {
      honorCount += 1;
    } else {
      const suit = getTileSuit(k)!;
      const mod = (getTileRank(k)! - 1) % 3;
      const existing = suitModMap.get(suit);
      if (existing === undefined) {
        if (usedMods.has(mod)) return 'none';
        suitModMap.set(suit, mod);
        usedMods.add(mod);
      } else if (existing !== mod) {
        return 'none';
      }
    }
  }

  if (honorCount === 7) return 'greater';
  if (honorCount >= 5) return 'lesser';
  return 'none';
}

interface OramaWildcardDecomp {
  melds: { type: 'chow' | 'pong'; kinds: TileKind[]; isPureJokerTrio?: boolean }[];
  pair: TileKind;
  isPureJokerPair: boolean;
  hasPureJokerTrio: boolean;
}

function findOramaWildcardMelds(
  counts: number[],
  jokersLeft: number,
  neededMelds: number,
  startIdx: number,
  jokerKind: TileKind,
  acc: { type: 'chow' | 'pong'; kinds: TileKind[]; isPureJokerTrio?: boolean }[],
  results: { type: 'chow' | 'pong'; kinds: TileKind[]; isPureJokerTrio?: boolean }[][],
  maxResults: number,
): void {
  if (results.length >= maxResults) return;
  if (neededMelds === 0) {
    if (jokersLeft !== 0) return;
    for (let i = 0; i < counts.length; i += 1) {
      if (counts[i]! !== 0) return;
    }
    results.push([...acc]);
    return;
  }

  let idx = startIdx;
  while (idx < counts.length && counts[idx]! === 0) {
    idx += 1;
  }

  // Try spending 3 jokers as a Pure Trio Joker (+20 pts!)
  if (jokersLeft >= 3 && !acc.some((m) => m.isPureJokerTrio)) {
    acc.push({ type: 'pong', kinds: [jokerKind, jokerKind, jokerKind], isPureJokerTrio: true });
    findOramaWildcardMelds(counts, jokersLeft - 3, neededMelds - 1, idx, jokerKind, acc, results, maxResults);
    acc.pop();
    if (results.length >= maxResults) return;
  }

  if (idx >= counts.length) return;
  const kind = ALL_TILE_KINDS[idx]!;
  const c0 = counts[idx]!;

  // Natural Pong
  if (c0 >= 3) {
    counts[idx]! -= 3;
    acc.push({ type: 'pong', kinds: [kind, kind, kind] });
    findOramaWildcardMelds(counts, jokersLeft, neededMelds - 1, idx, jokerKind, acc, results, maxResults);
    acc.pop();
    counts[idx]! += 3;
  }
  // 1-Joker Pong
  if (c0 >= 2 && jokersLeft >= 1) {
    counts[idx]! -= 2;
    acc.push({ type: 'pong', kinds: [kind, kind, kind] });
    findOramaWildcardMelds(counts, jokersLeft - 1, neededMelds - 1, idx, jokerKind, acc, results, maxResults);
    acc.pop();
    counts[idx]! += 2;
  }
  // 2-Joker Pong
  if (c0 >= 1 && jokersLeft >= 2) {
    counts[idx]! -= 1;
    acc.push({ type: 'pong', kinds: [kind, kind, kind] });
    findOramaWildcardMelds(counts, jokersLeft - 2, neededMelds - 1, idx, jokerKind, acc, results, maxResults);
    acc.pop();
    counts[idx]! += 1;
  }

  // Suit Chows (0, 1, or 2 jokers)
  if (isSuitTile(kind)) {
    const suit = getTileSuit(kind)!;
    const rank = Number(kind[0]);
    if (rank <= 7) {
      const k2 = makeSuitKind(suit, rank + 1)!;
      const k3 = makeSuitKind(suit, rank + 2)!;
      const i2 = TILE_KIND_INDEX[k2];
      const i3 = TILE_KIND_INDEX[k3];
      // Natural Chow
      if (counts[i2]! >= 1 && counts[i3]! >= 1) {
        counts[idx]! -= 1;
        counts[i2]! -= 1;
        counts[i3]! -= 1;
        acc.push({ type: 'chow', kinds: [kind, k2, k3] });
        findOramaWildcardMelds(counts, jokersLeft, neededMelds - 1, idx, jokerKind, acc, results, maxResults);
        acc.pop();
        counts[idx]! += 1;
        counts[i2]! += 1;
        counts[i3]! += 1;
      }
      // 1-Joker Chow missing middle (r, [J], r+2) — allowed even if r+1 is used in another meld
      if (counts[i3]! >= 1 && jokersLeft >= 1) {
        counts[idx]! -= 1;
        counts[i3]! -= 1;
        acc.push({ type: 'chow', kinds: [kind, k2, k3] });
        findOramaWildcardMelds(counts, jokersLeft - 1, neededMelds - 1, idx, jokerKind, acc, results, maxResults);
        acc.pop();
        counts[idx]! += 1;
        counts[i3]! += 1;
      }
      // 1-Joker Chow missing high (r, r+1, [J])
      if (counts[i2]! >= 1 && jokersLeft >= 1) {
        counts[idx]! -= 1;
        counts[i2]! -= 1;
        acc.push({ type: 'chow', kinds: [kind, k2, k3] });
        findOramaWildcardMelds(counts, jokersLeft - 1, neededMelds - 1, idx, jokerKind, acc, results, maxResults);
        acc.pop();
        counts[idx]! += 1;
        counts[i2]! += 1;
      }
      // 2-Joker Chow (r, [J], [J])
      if (jokersLeft >= 2) {
        counts[idx]! -= 1;
        acc.push({ type: 'chow', kinds: [kind, k2, k3] });
        findOramaWildcardMelds(counts, jokersLeft - 2, neededMelds - 1, idx, jokerKind, acc, results, maxResults);
        acc.pop();
        counts[idx]! += 1;
      }
    }
    // 1-Joker Chow missing low ([J], r, r+1) when rank is 2..8
    if (rank >= 2 && rank <= 8 && jokersLeft >= 1) {
      const kPrev = makeSuitKind(suit, rank - 1)!;
      const kNext = makeSuitKind(suit, rank + 1)!;
      const iNext = TILE_KIND_INDEX[kNext];
      if (counts[iNext]! >= 1) {
        counts[idx]! -= 1;
        counts[iNext]! -= 1;
        acc.push({ type: 'chow', kinds: [kPrev, kind, kNext] });
        findOramaWildcardMelds(counts, jokersLeft - 1, neededMelds - 1, idx, jokerKind, acc, results, maxResults);
        acc.pop();
        counts[idx]! += 1;
        counts[iNext]! += 1;
      }
    }
    // 2-Joker high-end Chow ([J], [J], r) when rank is 8 or 9, plus ([J], 8, [J]) -> 7-8-9!
    if (rank >= 8 && jokersLeft >= 2) {
      const kA = makeSuitKind(suit, rank - 2)!;
      const kB = makeSuitKind(suit, rank - 1)!;
      counts[idx]! -= 1;
      acc.push({ type: 'chow', kinds: [kA, kB, kind] });
      findOramaWildcardMelds(counts, jokersLeft - 2, neededMelds - 1, idx, jokerKind, acc, results, maxResults);
      acc.pop();
      if (rank === 8) {
        const k7 = makeSuitKind(suit, 7)!;
        const k9 = makeSuitKind(suit, 9)!;
        acc.push({ type: 'chow', kinds: [k7, kind, k9] });
        findOramaWildcardMelds(counts, jokersLeft - 2, neededMelds - 1, idx, jokerKind, acc, results, maxResults);
        acc.pop();
      }
      counts[idx]! += 1;
    }
  }
}

function findOramaWildcardDecomps(
  nonJokerKinds: readonly TileKind[],
  jokerCount: number,
  exposedMeldCount: number,
  jokerKind: TileKind,
): OramaWildcardDecomp[] {
  const neededMelds = 4 - exposedMeldCount;
  if (neededMelds < 0 || nonJokerKinds.length + jokerCount !== neededMelds * 3 + 2) return [];
  const counts = buildCounts(nonJokerKinds);
  const out: OramaWildcardDecomp[] = [];
  const seenSig = new Set<string>();

  const pushResults = (
    pair: TileKind,
    isPureJokerPair: boolean,
    meldSets: { type: 'chow' | 'pong'; kinds: TileKind[]; isPureJokerTrio?: boolean }[][],
  ) => {
    for (const melds of meldSets) {
      const hasPureJokerTrio = melds.some((m) => m.isPureJokerTrio);
      const sig = `${pair}:${isPureJokerPair ? 1 : 0}:${hasPureJokerTrio ? 1 : 0}|${melds
        .map((m) => `${m.type}:${m.kinds.join('')}:${m.isPureJokerTrio ? 'J' : ''}`)
        .sort()
        .join(',')}`;
      if (seenSig.has(sig)) continue;
      seenSig.add(sig);
      out.push({ melds, pair, isPureJokerPair, hasPureJokerTrio });
      if (out.length >= 28) return;
    }
  };

  // 1. Pure Joker Pair (+10 pts!)
  if (jokerCount >= 2) {
    const meldSets: { type: 'chow' | 'pong'; kinds: TileKind[]; isPureJokerTrio?: boolean }[][] = [];
    findOramaWildcardMelds(counts, jokerCount - 2, neededMelds, 0, jokerKind, [], meldSets, 12);
    pushResults(jokerKind, true, meldSets);
  }

  // 2. Natural pairs
  for (let i = 0; i < counts.length && out.length < 28; i += 1) {
    if (counts[i]! >= 2) {
      counts[i]! -= 2;
      const meldSets: { type: 'chow' | 'pong'; kinds: TileKind[]; isPureJokerTrio?: boolean }[][] = [];
      findOramaWildcardMelds(counts, jokerCount, neededMelds, 0, jokerKind, [], meldSets, 8);
      counts[i]! += 2;
      pushResults(ALL_TILE_KINDS[i]!, false, meldSets);
    }
  }

  // 3. Single tile + 1 Joker as pair
  if (jokerCount >= 1) {
    for (let i = 0; i < counts.length && out.length < 28; i += 1) {
      if (counts[i]! >= 1) {
        counts[i]! -= 1;
        const meldSets: { type: 'chow' | 'pong'; kinds: TileKind[]; isPureJokerTrio?: boolean }[][] = [];
        findOramaWildcardMelds(counts, jokerCount - 1, neededMelds, 0, jokerKind, [], meldSets, 6);
        counts[i]! += 1;
        pushResults(ALL_TILE_KINDS[i]!, false, meldSets);
      }
    }
  }

  return out;
}

function isOramaWildcardSevenPairs(
  nonJokerKinds: readonly TileKind[],
  jokerCount: number,
  exposedMeldCount: number,
): boolean {
  if (exposedMeldCount !== 0 || nonJokerKinds.length + jokerCount !== 14) return false;
  const counts = buildCounts(nonJokerKinds);
  let odd = 0;
  for (let i = 0; i < counts.length; i += 1) {
    if (counts[i]! % 2 === 1) odd += 1;
  }
  return odd <= jokerCount && (jokerCount - odd) % 2 === 0;
}

function isOramaWildcardThirteenOrphans(
  nonJokerKinds: readonly TileKind[],
  jokerCount: number,
  exposedMeldCount: number,
): boolean {
  if (exposedMeldCount !== 0 || nonJokerKinds.length + jokerCount !== 14) return false;
  const orphanSet = new Set<TileKind>(THIRTEEN_ORPHAN_KINDS);
  const counts = buildCounts(nonJokerKinds);
  let pairs = 0;
  let missingUnique = 0;
  for (const k of nonJokerKinds) {
    if (!orphanSet.has(k)) return false;
  }
  for (const k of THIRTEEN_ORPHAN_KINDS) {
    const c = counts[TILE_KIND_INDEX[k]]!;
    if (c > 2) return false;
    if (c === 2) pairs += 1;
    if (c === 0) missingUnique += 1;
  }
  if (pairs > 1) return false;
  const needForPair = pairs === 1 ? 0 : 1;
  return missingUnique + needForPair <= jokerCount;
}

export function isStructuralWinningHand(
  concealedKinds: readonly TileKind[],
  exposedMeldCount: number,
  rulesetId: RulesetId = 'hk-136-v1',
  jokerTileKind?: TileKind | null,
): boolean {
  if (rulesetId === 'tw-16') {
    return isStandardWinningHand(concealedKinds, exposedMeldCount, 5);
  }
  if (rulesetId === 'orama-18' && jokerTileKind) {
    const nonJokers = concealedKinds.filter((k) => k !== jokerTileKind);
    const jCount = concealedKinds.length - nonJokers.length;
    if (jCount === 4) return true;
    if (jCount > 0) {
      if (isOramaWildcardThirteenOrphans(nonJokers, jCount, exposedMeldCount)) return true;
      if (isOramaWildcardSevenPairs(nonJokers, jCount, exposedMeldCount)) return true;
      if (findOramaWildcardDecomps(nonJokers, jCount, exposedMeldCount, jokerTileKind).length > 0) {
        return true;
      }
    }
  }
  if (isStandardWinningHand(concealedKinds, exposedMeldCount, 4)) return true;
  if (isThirteenOrphansHand(concealedKinds, exposedMeldCount)) return true;
  if (rulesetId === 'hk-136-v1') return false;
  if (isSevenPairsHand(concealedKinds, exposedMeldCount, rulesetId === 'riichi')) return true;
  if (rulesetId === 'mcr' && checkMcrKnittedHand(concealedKinds, exposedMeldCount) !== 'none') {
    return true;
  }
  return false;
}

/**
 * Computes all tile kinds that would complete a structurally valid winning hand (Tenpai / 叫糊 / 聴牌).
 * Operates strictly on a player's own concealed tiles and melds, and rejects impossible 5th-copy waits.
 */
export function getWaitingTiles(
  concealed: readonly TileInstance[],
  exposedMeldCount: number,
  rulesetId: RulesetId = 'hk-136-v1',
  existingMelds?: readonly Meld[],
  jokerTileKind?: TileKind | null,
): TileKind[] {
  const requiredMelds = rulesetId === 'tw-16' ? 5 : 4;
  const expectedCount = (requiredMelds - exposedMeldCount) * 3 + 1;
  if (concealed.length !== expectedCount) return [];

  const baseKinds = concealed.map((t) => t.kind);
  const ownCounts = buildCounts(baseKinds);
  if (existingMelds) {
    for (const m of existingMelds) {
      for (const t of m.tiles) {
        ownCounts[TILE_KIND_INDEX[t.kind]]! += 1;
      }
    }
  }

  const waits: TileKind[] = [];
  for (const candidate of ALL_TILE_KINDS) {
    // You cannot legally wait on a 5th copy of a tile you already hold all 4 copies of!
    if (ownCounts[TILE_KIND_INDEX[candidate]]! >= 4) continue;
    if (isStructuralWinningHand([...baseKinds, candidate], exposedMeldCount, rulesetId, jokerTileKind)) {
      waits.push(candidate);
    }
  }
  return waits;
}

// ============================================================================
// Shared Pattern Helpers
// ============================================================================

function getAllGroups(decomp: ConcealedDecomp, exposedMelds: readonly Meld[]): WinningMeldGroup[] {
  return [
    ...exposedMelds.map<WinningMeldGroup>((m) => ({
      type: m.type === 'chow' ? 'chow' : m.type === 'pong' ? 'pong' : 'kong',
      kinds: m.tiles.map((t) => t.kind),
      exposed: m.type !== 'kong_concealed',
    })),
    ...decomp.melds.map<WinningMeldGroup>((m) => ({
      type: m.type,
      kinds: m.kinds,
      exposed: false,
    })),
    {
      type: 'pair',
      kinds: [decomp.pair, decomp.pair],
      exposed: false,
    },
  ];
}

function buildSevenPairsGroups(kinds: readonly TileKind[]): WinningMeldGroup[] {
  const counts = buildCounts(kinds);
  const groups: WinningMeldGroup[] = [];
  for (let i = 0; i < counts.length; i += 1) {
    const c = counts[i]!;
    const k = ALL_TILE_KINDS[i]!;
    for (let p = 0; p < Math.floor(c / 2); p += 1) {
      groups.push({ type: 'pair', kinds: [k, k], exposed: false });
    }
  }
  return groups;
}

function getSuitStats(allKinds: readonly TileKind[]) {
  const suits = new Set<Suit>();
  let hasHonors = false;
  let hasWinds = false;
  let hasDragons = false;
  for (const k of allKinds) {
    const s = getTileSuit(k);
    if (s) suits.add(s);
    else if (isWindTile(k)) {
      hasHonors = true;
      hasWinds = true;
    } else if (isDragonTile(k)) {
      hasHonors = true;
      hasDragons = true;
    }
  }
  return { suits, hasHonors, hasWinds, hasDragons };
}

interface ChowInfo {
  suit: Suit;
  startRank: number;
  exposed: boolean;
}

interface PongInfo {
  kind: TileKind;
  suit: Suit | null;
  rank: number | null;
  exposed: boolean;
  isKong: boolean;
}

function analyzeFourMelds(fourMelds: readonly WinningMeldGroup[]) {
  const chows: ChowInfo[] = [];
  const pongs: PongInfo[] = [];

  for (const m of fourMelds) {
    if (m.type === 'chow') {
      const suit = getTileSuit(m.kinds[0]!)!;
      const startRank = Math.min(...m.kinds.map((k) => getTileRank(k)!));
      chows.push({ suit, startRank, exposed: m.exposed });
    } else if (m.type === 'pong' || m.type === 'kong') {
      const kind = m.kinds[0]!;
      pongs.push({
        kind,
        suit: getTileSuit(kind),
        rank: getTileRank(kind),
        exposed: m.exposed,
        isKong: m.type === 'kong',
      });
    }
  }

  return { chows, pongs };
}

function analyzeWaitFlags(decomp: ConcealedDecomp, winKind: TileKind) {
  let canRyanmen = false;
  let canEdge = false;
  let canClosed = false;
  let canSingle = decomp.pair === winKind;

  for (const m of decomp.melds) {
    if (m.type !== 'chow') continue;
    if (!m.kinds.includes(winKind)) continue;
    const ranks = m.kinds.map((k) => getTileRank(k)!).sort((a, b) => a - b);
    const wRank = getTileRank(winKind)!;
    if (wRank === ranks[1]) {
      canClosed = true;
    } else if ((ranks[0] === 1 && wRank === 3) || (ranks[2] === 9 && wRank === 7)) {
      canEdge = true;
    } else {
      canRyanmen = true;
    }
  }

  return { canRyanmen, canEdge, canClosed, canSingle };
}

function hasPureStraight(chows: readonly ChowInfo[]): boolean {
  for (const s of ['m', 'p', 's'] as Suit[]) {
    const starts = new Set(chows.filter((c) => c.suit === s).map((c) => c.startRank));
    if (starts.has(1) && starts.has(4) && starts.has(7)) return true;
  }
  return false;
}

function hasMixedStraight(chows: readonly ChowInfo[]): boolean {
  const perms: [Suit, Suit, Suit][] = [
    ['m', 'p', 's'],
    ['m', 's', 'p'],
    ['p', 'm', 's'],
    ['p', 's', 'm'],
    ['s', 'm', 'p'],
    ['s', 'p', 'm'],
  ];
  for (const [s1, s4, s7] of perms) {
    const has1 = chows.some((c) => c.suit === s1 && c.startRank === 1);
    const has4 = chows.some((c) => c.suit === s4 && c.startRank === 4);
    const has7 = chows.some((c) => c.suit === s7 && c.startRank === 7);
    if (has1 && has4 && has7) return true;
  }
  return false;
}

function hasMixedTripleChow(chows: readonly ChowInfo[]): boolean {
  for (let r = 1; r <= 7; r += 1) {
    if (
      chows.some((c) => c.suit === 'm' && c.startRank === r) &&
      chows.some((c) => c.suit === 'p' && c.startRank === r) &&
      chows.some((c) => c.suit === 's' && c.startRank === r)
    ) {
      return true;
    }
  }
  return false;
}

function countIdenticalChowPairs(chows: readonly ChowInfo[]): number {
  const map = new Map<string, number>();
  for (const c of chows) {
    const key = `${c.suit}${c.startRank}`;
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  let pairs = 0;
  for (const count of map.values()) {
    pairs += Math.floor(count / 2);
  }
  return pairs;
}

function hasTriplePong(pongs: readonly PongInfo[]): boolean {
  for (let r = 1; r <= 9; r += 1) {
    if (
      pongs.some((p) => p.suit === 'm' && p.rank === r) &&
      pongs.some((p) => p.suit === 'p' && p.rank === r) &&
      pongs.some((p) => p.suit === 's' && p.rank === r)
    ) {
      return true;
    }
  }
  return false;
}

function maxPureShiftedPongs(pongs: readonly PongInfo[]): number {
  let best = 0;
  for (const s of ['m', 'p', 's'] as Suit[]) {
    const ranks = new Set(pongs.filter((p) => p.suit === s && p.rank !== null).map((p) => p.rank!));
    for (let r = 1; r <= 9; r += 1) {
      let run = 0;
      while (ranks.has(r + run)) run += 1;
      if (run > best) best = run;
    }
  }
  return best;
}

function hasMixedShiftedPongs(pongs: readonly PongInfo[]): boolean {
  const perms: [Suit, Suit, Suit][] = [
    ['m', 'p', 's'],
    ['m', 's', 'p'],
    ['p', 'm', 's'],
    ['p', 's', 'm'],
    ['s', 'm', 'p'],
    ['s', 'p', 'm'],
  ];
  for (let r = 1; r <= 7; r += 1) {
    for (const [s1, s2, s3] of perms) {
      if (
        pongs.some((p) => p.suit === s1 && p.rank === r) &&
        pongs.some((p) => p.suit === s2 && p.rank === r + 1) &&
        pongs.some((p) => p.suit === s3 && p.rank === r + 2)
      ) {
        return true;
      }
    }
  }
  return false;
}

function hasMixedShiftedChows(chows: readonly ChowInfo[]): boolean {
  const perms: [Suit, Suit, Suit][] = [
    ['m', 'p', 's'],
    ['m', 's', 'p'],
    ['p', 'm', 's'],
    ['p', 's', 'm'],
    ['s', 'm', 'p'],
    ['s', 'p', 'm'],
  ];
  for (let r = 1; r <= 5; r += 1) {
    for (const [s1, s2, s3] of perms) {
      if (
        chows.some((c) => c.suit === s1 && c.startRank === r) &&
        chows.some((c) => c.suit === s2 && c.startRank === r + 1) &&
        chows.some((c) => c.suit === s3 && c.startRank === r + 2)
      ) {
        return true;
      }
    }
  }
  return false;
}

function hasPureShiftedChows(chows: readonly ChowInfo[]): number {
  let best = 0;
  for (const s of ['m', 'p', 's'] as Suit[]) {
    const starts = new Set(chows.filter((c) => c.suit === s).map((c) => c.startRank));
    for (let step = 1; step <= 2; step += 1) {
      for (let r = 1; r <= 7; r += 1) {
        let run = 0;
        while (starts.has(r + run * step)) run += 1;
        if (run > best) best = run;
      }
    }
  }
  return best;
}

function countConcealedPongs(
  decomp: ConcealedDecomp,
  exposedMelds: readonly Meld[],
  winMethod: 'tsumo' | 'ron' | 'robbing_kong',
  winningKind: TileKind,
): number {
  let count = exposedMelds.filter((m) => m.type === 'kong_concealed').length;
  // If Ron could complete a concealed Chow or Pair instead of a Pong, keep the triplet concealed!
  const canWinOnNonPong =
    decomp.pair === winningKind ||
    decomp.melds.some((m) => m.type === 'chow' && m.kinds.includes(winningKind));

  let usedRonOnPong = false;
  for (const m of decomp.melds) {
    if (m.type === 'pong') {
      if (winMethod !== 'tsumo' && !canWinOnNonPong && !usedRonOnPong && m.kinds[0] === winningKind) {
        // A concealed triplet necessarily completed by Ron counts as open for Sanankou/Suuankou
        usedRonOnPong = true;
      } else {
        count += 1;
      }
    }
  }
  return count;
}

function countTileHogs(allKinds: readonly TileKind[], melds: readonly Meld[]): number {
  const kongKinds = new Set(
    melds
      .filter((m) => m.type === 'kong_exposed' || m.type === 'kong_concealed' || m.type === 'kong_added')
      .map((m) => m.tiles[0]!.kind),
  );
  const counts = buildCounts(allKinds);
  let hogs = 0;
  for (let i = 0; i < counts.length; i += 1) {
    if (counts[i]! === 4 && !kongKinds.has(ALL_TILE_KINDS[i]!)) {
      hogs += 1;
    }
  }
  return hogs;
}

// ============================================================================
// Payout & Base Point Tables
// ============================================================================

export function getBasePointsForFan(cappedFan: number): number {
  if (cappedFan <= 0) return 8;
  if (cappedFan === 1) return 16;
  if (cappedFan === 2) return 32;
  if (cappedFan === 3) return 64;
  if (cappedFan === 4) return 96;
  if (cappedFan === 5) return 128;
  if (cappedFan === 6) return 160;
  if (cappedFan === 7) return 192;
  if (cappedFan === 8) return 256;
  if (cappedFan === 9) return 320;
  if (cappedFan === 10) return 384;
  if (cappedFan <= 12) return 448;
  if (cappedFan <= 15) return 576;
  return 768;
}

function ceilTo100(n: number): number {
  return Math.ceil(n / 100) * 100;
}

function computeRiichiFu(
  decomp: ConcealedDecomp,
  exposedMelds: readonly Meld[],
  input: EvaluateWinInput,
  isPinfu: boolean,
): number {
  const isClosed = !exposedMelds.some((m) => m.type !== 'kong_concealed');
  if (isPinfu) {
    return input.winMethod === 'tsumo' ? 20 : 30;
  }

  let fu = 20;
  if (isClosed && input.winMethod !== 'tsumo') fu += 10; // Menzen-kafu
  if (input.winMethod === 'tsumo') fu += 2;

  // Value pair (+2; double wind +4)
  if (isDragonTile(decomp.pair)) fu += 2;
  if (decomp.pair === input.seatWind) fu += 2;
  if (decomp.pair === input.prevalentWind) fu += 2;

  // Concealed triplets in decomp
  const canWinOnNonPong =
    decomp.pair === input.winningTile.kind ||
    decomp.melds.some((m) => m.type === 'chow' && m.kinds.includes(input.winningTile.kind));
  let usedRonOnPong = false;
  for (const m of decomp.melds) {
    if (m.type === 'pong') {
      const termOrHon = isTerminalOrHonor(m.kinds[0]!);
      const isOpenByRon =
        input.winMethod !== 'tsumo' && !canWinOnNonPong && !usedRonOnPong && m.kinds[0] === input.winningTile.kind;
      if (isOpenByRon) usedRonOnPong = true;
      const base = termOrHon ? 4 : 2;
      fu += isOpenByRon ? base : base * 2;
    }
  }

  // Exposed melds & kongs
  for (const m of exposedMelds) {
    const k = m.tiles[0]!.kind;
    const termOrHon = isTerminalOrHonor(k);
    if (m.type === 'pong') fu += termOrHon ? 4 : 2;
    else if (m.type === 'kong_exposed' || m.type === 'kong_added') fu += termOrHon ? 16 : 8;
    else if (m.type === 'kong_concealed') fu += termOrHon ? 32 : 16;
  }

  // Wait bonus (edge / closed / single pair wait -> +2 on non-Pinfu hands)
  const wait = analyzeWaitFlags(decomp, input.winningTile.kind);
  if (wait.canEdge || wait.canClosed || wait.canSingle) {
    fu += 2;
  }

  // Open Pinfu-shaped hand floors to 30 fu on Ron
  if (!isClosed && fu === 20) fu = 30;

  return Math.ceil(fu / 10) * 10;
}

function getRiichiTotalPoints(
  han: number,
  isDealer: boolean,
  fu = 30,
  yakumanMultiplier = 0,
): { total: number; tierLabel: string } {
  if (yakumanMultiplier >= 2) {
    return {
      total: (isDealer ? 48000 : 32000) * yakumanMultiplier,
      tierLabel: `${yakumanMultiplier}× Yakuman · 役満`,
    };
  }
  if (yakumanMultiplier === 1 || han >= 13) {
    return { total: isDealer ? 48000 : 32000, tierLabel: 'Yakuman · 役満' };
  }
  if (han >= 11) return { total: isDealer ? 36000 : 24000, tierLabel: 'Sanbaiman · 三倍満' };
  if (han >= 8) return { total: isDealer ? 24000 : 16000, tierLabel: 'Baiman · 倍満' };
  if (han >= 6) return { total: isDealer ? 18000 : 12000, tierLabel: 'Haneman · 跳満' };
  if (han >= 5 || (han === 4 && fu >= 40) || (han === 3 && fu >= 70)) {
    return { total: isDealer ? 12000 : 8000, tierLabel: 'Mangan · 満貫' };
  }

  const basic = fu * Math.pow(2, 2 + han);
  const mult = isDealer ? 6 : 4;
  const total = Math.min(isDealer ? 12000 : 8000, ceilTo100(basic * mult));
  return { total, tierLabel: `${han} Han ${fu} Fu` };
}

export function calculateScoreDeltas(
  winner: SeatIndex,
  winMethod: 'tsumo' | 'ron' | 'robbing_kong',
  fromSeat: SeatIndex | null,
  basePoints: number,
  options?: {
    rulesetId?: RulesetId;
    totalFan?: number;
    dealerSeat?: SeatIndex;
    riichiSticksOnTable?: number;
    honbaCount?: number;
  },
): Record<SeatIndex, number> {
  const rulesetId = options?.rulesetId ?? 'hk-136-v1';
  const deltas: Record<SeatIndex, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };

  // 1. Japanese Riichi Payout (uses authentic Fu-computed basePoints + Riichi pot + Honba repeat bonus!)
  if (rulesetId === 'riichi') {
    const dealerSeat = options?.dealerSeat ?? 0;
    const isDealer = winner === dealerSeat;
    const han = options?.totalFan ?? 1;
    const total = basePoints >= 1000 ? basePoints : getRiichiTotalPoints(han, isDealer).total;
    const potBonus = (options?.riichiSticksOnTable ?? 0) * 1000;
    const honba = options?.honbaCount ?? 0;

    if (winMethod === 'tsumo') {
      if (isDealer) {
        const each = ceilTo100(total / 3) + honba * 100;
        for (const s of [0, 1, 2, 3] as SeatIndex[]) {
          deltas[s] = s === winner ? each * 3 + potBonus : -each;
        }
      } else {
        const dealerPay = ceilTo100(total / 2) + honba * 100;
        const nonDealerPay = ceilTo100(total / 4) + honba * 100;
        let sum = 0;
        for (const s of [0, 1, 2, 3] as SeatIndex[]) {
          if (s === winner) continue;
          const pay = s === dealerSeat ? dealerPay : nonDealerPay;
          deltas[s] = -pay;
          sum += pay;
        }
        deltas[winner] = sum + potBonus;
      }
    } else if (fromSeat !== null) {
      const ronTotal = total + honba * 300;
      deltas[winner] = ronTotal + potBonus;
      deltas[fromSeat] = -ronTotal;
    }
    return deltas;
  }

  // 2. Chinese Official MCR Payout (8-point base + Fan)
  if (rulesetId === 'mcr') {
    const fan = options?.totalFan ?? basePoints;
    if (winMethod === 'tsumo') {
      const each = fan + 8;
      for (const s of [0, 1, 2, 3] as SeatIndex[]) {
        deltas[s] = s === winner ? each * 3 : -each;
      }
    } else if (fromSeat !== null) {
      let sum = 0;
      for (const s of [0, 1, 2, 3] as SeatIndex[]) {
        if (s === winner) continue;
        const pay = s === fromSeat ? fan + 8 : 8;
        deltas[s] = -pay;
        sum += pay;
      }
      deltas[winner] = sum;
    }
    return deltas;
  }

  // 3. Indonesia ORAMA 108 Non-Negative Competitive Sport Payout
  if (rulesetId === 'orama-18') {
    const pts = options?.totalFan ?? basePoints;
    if (winMethod === 'tsumo') {
      deltas[winner] = pts * 8;
    } else if (fromSeat !== null) {
      deltas[winner] = pts * 6;
      for (const s of [0, 1, 2, 3] as SeatIndex[]) {
        if (s !== winner && s !== fromSeat) {
          deltas[s] = pts;
        }
      }
      // Discarder gets 0 (non-negative competitive scoring!)
      deltas[fromSeat] = 0;
    }
    return deltas;
  }

  // 4. Singapore / Malaysia (SG/MY · 1-5 Tai · Shooter Pays 包牌)
  if (rulesetId === 'sg-my') {
    if (winMethod === 'tsumo') {
      for (const s of [0, 1, 2, 3] as SeatIndex[]) {
        deltas[s] = s === winner ? basePoints * 3 : -basePoints;
      }
    } else if (fromSeat !== null) {
      // Shooter Pays (包牌): discarder pays full 2x table payout directly
      const payment = basePoints * 2;
      deltas[winner] = payment;
      deltas[fromSeat] = -payment;
    }
    return deltas;
  }

  // 5. Taiwanese 16-Tile (台灣16張 · Base 30 + Tai × 10 + 連莊拉莊 2N+1 on Dealer Win & Loss!)
  if (rulesetId === 'tw-16') {
    const tai = Math.max(0, options?.totalFan ?? 0);
    const dealerSeat = options?.dealerSeat ?? 0;
    const streak = Math.max(0, options?.honbaCount ?? 0);
    const dealerExtraTai = winner !== dealerSeat ? 2 * streak + 1 : 0;
    const unitPay = 30 + tai * 10;
    const dealerUnitPay = 30 + (tai + dealerExtraTai) * 10;

    if (winMethod === 'tsumo') {
      let sum = 0;
      for (const s of [0, 1, 2, 3] as SeatIndex[]) {
        if (s === winner) continue;
        const pay = s === dealerSeat ? dealerUnitPay : unitPay;
        deltas[s] = -pay;
        sum += pay;
      }
      deltas[winner] = sum;
    } else if (fromSeat !== null) {
      const pay = fromSeat === dealerSeat ? dealerUnitPay : unitPay;
      deltas[winner] = pay;
      deltas[fromSeat] = -pay;
    }
    return deltas;
  }

  // 6. Hong Kong Classic & Hong Kong New 18
  if (winMethod === 'tsumo') {
    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      deltas[s] = s === winner ? basePoints * 3 : -basePoints;
    }
  } else if (fromSeat !== null) {
    const payment = basePoints * 2;
    deltas[winner] = payment;
    deltas[fromSeat] = -payment;
  }
  return deltas;
}

// ============================================================================
// Shared Classic Flower & Season Scoring (HK Classic, HK New 18, SG/MY, TW-16)
// ============================================================================

function appendClassicFlowers(
  fans: FanItem[],
  flowers: readonly OramaFlowerKind[] | undefined,
  seatWind: WindCode,
  opts: { codePrefix: string; allEightFan: number; unitLabel: string },
): void {
  if (!flowers || flowers.length === 0) return;
  const seatNumber: 1 | 2 | 3 | 4 =
    seatWind === 'E' ? 1 : seatWind === 'S' ? 2 : seatWind === 'W' ? 3 : 4;
  const redFlowers = flowers.filter((f) => ORAMA_FLOWER_LABELS[f].color === 'red');
  const blackFlowers = flowers.filter((f) => ORAMA_FLOWER_LABELS[f].color === 'black');

  if (flowers.length >= 8) {
    fans.push({
      code: `${opts.codePrefix}all_8_flowers`,
      name: 'All 8 Flowers',
      chinese: '八仙過海',
      fan: opts.allEightFan,
      description: `Collected all 4 Seasons and 4 Flowers (+${opts.allEightFan} ${opts.unitLabel}).`,
    });
    return;
  }

  if (redFlowers.length === 4) {
    fans.push({
      code: `${opts.codePrefix}all_seasons`,
      name: 'All 4 Seasons',
      chinese: '春夏秋冬',
      fan: 2,
      description: 'Complete Season set (Spring, Summer, Autumn, Winter) — replaces individual seat season.',
    });
  } else {
    const seatSeason = redFlowers.find((f) => ORAMA_FLOWER_LABELS[f].num === seatNumber);
    if (seatSeason) {
      fans.push({
        code: `${opts.codePrefix}seat_season`,
        name: `Seat Season (${ORAMA_FLOWER_LABELS[seatSeason].zh})`,
        chinese: '正花',
        fan: 1,
        description: `Season tile matching your seat wind (${WIND_LABELS[seatWind].en} #${seatNumber}).`,
      });
    }
  }

  if (blackFlowers.length === 4) {
    fans.push({
      code: `${opts.codePrefix}all_plants`,
      name: 'All 4 Flowers',
      chinese: '梅蘭菊竹',
      fan: 2,
      description: 'Complete Flower set (Plum, Orchid, Chrysanthemum, Bamboo) — replaces individual seat flower.',
    });
  } else {
    const seatPlant = blackFlowers.find((f) => ORAMA_FLOWER_LABELS[f].num === seatNumber);
    if (seatPlant) {
      fans.push({
        code: `${opts.codePrefix}seat_plant`,
        name: `Seat Flower (${ORAMA_FLOWER_LABELS[seatPlant].zh})`,
        chinese: '正花',
        fan: 1,
        description: `Flower tile matching your seat wind (${WIND_LABELS[seatWind].en} #${seatNumber}).`,
      });
    }
  }
}

// ============================================================================
// 1. Hong Kong Classic (hk-136-v1 · 0 Min Fan · 10 Cap)
// ============================================================================

function scoreHKClassicDecomp(decomp: ConcealedDecomp, input: EvaluateWinInput): WinEvaluation {
  const allGroups = getAllGroups(decomp, input.melds);
  const fourMelds = allGroups.filter((g) => g.type !== 'pair');
  const allKinds = allGroups.flatMap((g) => g.kinds);
  const { pongs } = analyzeFourMelds(fourMelds);
  const fans: FanItem[] = [];

  const concealedKindsOnly = input.concealed.map((t) => t.kind);
  if (!input.winningTileInConcealed) concealedKindsOnly.push(input.winningTile.kind);
  const hasNineGates = isNineGatesHand(concealedKindsOnly, input.melds.length);
  if (hasNineGates) {
    fans.push({
      code: 'nine_gates',
      name: 'Nine Gates',
      chinese: '九蓮寶燈',
      fan: 10,
      description: 'Concealed 1112345678999 + 1 in a single suit.',
    });
  }

  const concealedPongs = countConcealedPongs(decomp, input.melds, input.winMethod, input.winningTile.kind);
  if (concealedPongs === 4) {
    fans.push({
      code: 'four_concealed',
      name: 'Four Concealed Triplets',
      chinese: '四暗刻',
      fan: 10,
      description: 'Four concealed triplets in one hand.',
    });
  }

  if (input.winMethod === 'tsumo') {
    fans.push({
      code: 'tsumo',
      name: 'Self-Draw',
      chinese: '自摸',
      fan: 1,
      description: 'Won by drawing the winning tile yourself.',
    });
  }

  const hasExposedMeld = input.melds.some((m) => m.type !== 'kong_concealed');
  if (!hasExposedMeld) {
    fans.push({
      code: 'concealed',
      name: 'Concealed Hand',
      chinese: '門前清',
      fan: 1,
      description: 'Completed the hand without any exposed melds.',
    });
  }

  const dragonPongs = pongs.filter((p) => isDragonTile(p.kind));
  const windPongs = pongs.filter((p) => isWindTile(p.kind));
  const hasBigFourWinds = windPongs.length === 4;

  if (dragonPongs.length === 3) {
    fans.push({
      code: 'big_three_dragons',
      name: 'Big Three Dragons',
      chinese: '大三元',
      fan: 8,
      description: 'Triplets of all three Dragons.',
    });
  } else if (dragonPongs.length === 2 && isDragonTile(decomp.pair)) {
    fans.push({
      code: 'little_three_dragons',
      name: 'Little Three Dragons',
      chinese: '小三元',
      fan: 5,
      description: 'Two Dragon triplets plus the third Dragon as pair.',
    });
  } else {
    for (const dp of dragonPongs) {
      const k = dp.kind;
      const label = k === 'C' ? 'Red Dragon' : k === 'F' ? 'Green Dragon' : 'White Dragon';
      const zh = k === 'C' ? '紅中' : k === 'F' ? '發財' : '白板';
      fans.push({
        code: `dragon_${k}`,
        name: `${label} Pong`,
        chinese: zh,
        fan: 1,
        description: `Meld of three or four ${label} tiles.`,
      });
    }
  }

  if (hasBigFourWinds) {
    fans.push({
      code: 'big_four_winds',
      name: 'Big Four Winds',
      chinese: '大四喜',
      fan: 10,
      description: 'Triplets of all four Winds.',
    });
  } else if (windPongs.length === 3 && isWindTile(decomp.pair)) {
    fans.push({
      code: 'little_four_winds',
      name: 'Little Four Winds',
      chinese: '小四喜',
      fan: 8,
      description: 'Three Wind triplets plus the fourth Wind as pair.',
    });
  } else {
    for (const wp of windPongs) {
      if (wp.kind === input.seatWind) {
        fans.push({
          code: 'seat_wind',
          name: `Seat Wind (${WIND_LABELS[input.seatWind].en})`,
          chinese: '門風',
          fan: 1,
          description: `Meld matching your own seat wind (${WIND_LABELS[input.seatWind].en}).`,
        });
      }
      if (wp.kind === input.prevalentWind) {
        fans.push({
          code: 'prevalent_wind',
          name: `Prevalent Wind (${WIND_LABELS[input.prevalentWind].en})`,
          chinese: '圈風',
          fan: 1,
          description: `Meld matching the round's prevalent wind (${WIND_LABELS[input.prevalentWind].en}).`,
        });
      }
    }
  }

  const allChows = fourMelds.every((m) => m.type === 'chow');
  const allPongs = fourMelds.every((m) => m.type === 'pong' || m.type === 'kong');

  if (allChows) {
    fans.push({
      code: 'all_chows',
      name: 'All Chows',
      chinese: '平胡',
      fan: 1,
      description: 'All four melds are suited sequences (Chows).',
    });
  } else if (allPongs && !hasBigFourWinds) {
    fans.push({
      code: 'all_pongs',
      name: 'All Pongs',
      chinese: '對對糊',
      fan: 3,
      description: 'All four melds are Pongs or Kongs.',
    });
  }

  const { suits, hasHonors } = getSuitStats(allKinds);
  if (suits.size === 0 && hasHonors && !hasBigFourWinds) {
    fans.push({
      code: 'all_honors',
      name: 'All Honors',
      chinese: '字一色',
      fan: 10,
      description: 'Hand consists exclusively of Wind and Dragon tiles.',
    });
  } else if (allKinds.every(isTerminalTile)) {
    fans.push({
      code: 'all_terminals',
      name: 'All Terminals',
      chinese: '清么九',
      fan: 10,
      description: 'Hand consists exclusively of 1s and 9s.',
    });
  } else if (suits.size === 1 && !hasHonors && !hasNineGates) {
    fans.push({
      code: 'pure_one_suit',
      name: 'Pure One Suit',
      chinese: '清一色',
      fan: 7,
      description: 'All tiles belong to a single numbered suit with no honors.',
    });
  } else if (suits.size === 1 && hasHonors) {
    fans.push({
      code: 'mixed_one_suit',
      name: 'Mixed One Suit',
      chinese: '混一色',
      fan: 3,
      description: 'Tiles consist of a single numbered suit plus Honor tiles.',
    });
  }

  if (input.winMethod === 'tsumo' && input.isReplacementDraw) {
    fans.push({
      code: 'kong_bloom',
      name: 'Win on Replacement Draw',
      chinese: '槓上開花',
      fan: 1,
      description: 'Won on the replacement tile drawn immediately after a Kong.',
    });
  }
  if (input.winMethod === 'robbing_kong') {
    fans.push({
      code: 'robbing_kong',
      name: 'Robbing the Kong',
      chinese: '搶槓',
      fan: 1,
      description: 'Claimed another player’s Added Kong tile to win.',
    });
  }
  if (input.isLastTile && input.winMethod === 'tsumo') {
    fans.push({
      code: 'last_tile',
      name: 'Last Tile Win',
      chinese: '海底撈月',
      fan: 1,
      description: 'Self-drew the very last tile of the wall.',
    });
  }

  appendClassicFlowers(fans, input.flowers, input.seatWind, {
    codePrefix: '',
    allEightFan: 8,
    unitLabel: 'Fan',
  });

  if (fans.length === 0) {
    fans.push({
      code: 'chicken_hand',
      name: 'Base Win (0-Fan Minimum)',
      chinese: '雞糊',
      fan: 0,
      description: 'Valid 4 melds + 1 pair under the HK 136-tile 0-minimum-fan ruleset.',
    });
  }

  const totalFan = fans.reduce((sum, f) => sum + f.fan, 0);
  const cappedFan = Math.min(10, totalFan);
  return {
    rulesetId: 'hk-136-v1',
    unitLabel: 'Fan',
    melds: allGroups,
    fans,
    totalFan,
    cappedFan,
    basePoints: getBasePointsForFan(cappedFan),
  };
}

// ============================================================================
// 2. Hong Kong New 18 (hk-new18 · 十八番 · 3 Min Fan · 18 Cap)
// ============================================================================

function evaluateHKNew18(
  concealedKinds: readonly TileKind[],
  input: EvaluateWinInput,
): WinEvaluation | null {
  const candidates: WinEvaluation[] = [];
  const exposedCount = input.melds.length;
  const hasExposedMeld = input.melds.some((m) => m.type !== 'kong_concealed');

  const appendSituational = (fans: FanItem[]) => {
    if (input.winMethod === 'tsumo') {
      fans.push({ code: 'tsumo', name: 'Self-Draw', chinese: '自摸', fan: 1, description: 'Self-drawn win.' });
    }
    if (input.winMethod === 'tsumo' && input.isReplacementDraw) {
      fans.push({ code: 'kong_bloom', name: 'Kong Bloom', chinese: '槓上開花', fan: 1, description: 'Won on replacement draw.' });
    }
    if (input.winMethod === 'robbing_kong') {
      fans.push({ code: 'robbing_kong', name: 'Robbing the Kong', chinese: '搶槓', fan: 1, description: 'Robbed an Added Kong.' });
    }
    if (input.isLastTile && input.winMethod === 'tsumo') {
      fans.push({ code: 'last_tile', name: 'Last Tile Win', chinese: '海底撈月', fan: 1, description: 'Self-drew the final tile of the wall.' });
    }
    appendClassicFlowers(fans, input.flowers, input.seatWind, {
      codePrefix: '',
      allEightFan: 8,
      unitLabel: 'Fan',
    });
  };

  // Special A: Thirteen Orphans (十三么)
  if (isThirteenOrphansHand(concealedKinds, exposedCount)) {
    const fans: FanItem[] = [
      {
        code: 'thirteen_orphans',
        name: 'Thirteen Orphans',
        chinese: '十三么',
        fan: 13,
        description: 'All 13 terminal & honor tiles plus a duplicate.',
      },
    ];
    appendSituational(fans);
    const totalFan = fans.reduce((s, f) => s + f.fan, 0);
    const cappedFan = Math.min(18, totalFan);
    candidates.push({
      rulesetId: 'hk-new18',
      unitLabel: 'Fan',
      tierLabel: cappedFan >= 13 ? 'Limit Hand · 滿糊' : undefined,
      melds: [{ type: 'special', kinds: [...concealedKinds], exposed: false }],
      fans,
      totalFan,
      cappedFan,
      basePoints: getBasePointsForFan(cappedFan),
    });
  }

  // Special B: Seven Pairs (七對子)
  if (isSevenPairsHand(concealedKinds, exposedCount, false)) {
    const fans: FanItem[] = [
      {
        code: 'seven_pairs',
        name: 'Seven Pairs',
        chinese: '七對子',
        fan: 4,
        description: 'Seven pairs in a concealed hand.',
      },
    ];
    const { suits, hasHonors, hasWinds, hasDragons } = getSuitStats(concealedKinds);
    if (suits.size === 0 && hasHonors) {
      fans.push({ code: 'all_honors', name: 'All Honors', chinese: '字一色', fan: 10, description: 'Only honor tiles.' });
    } else if (suits.size === 1 && !hasHonors) {
      fans.push({ code: 'pure_one_suit', name: 'Pure One Suit', chinese: '清一色', fan: 7, description: 'Single suit, no honors.' });
    } else if (suits.size === 1 && hasHonors) {
      fans.push({ code: 'mixed_one_suit', name: 'Mixed One Suit', chinese: '混一色', fan: 3, description: 'Single suit plus honors.' });
    }
    if (concealedKinds.every(isTerminalTile)) {
      fans.push({ code: 'all_terminals', name: 'All Terminals', chinese: '清么九', fan: 10, description: 'Only 1s and 9s.' });
    } else if (suits.size > 0 && concealedKinds.every(isTerminalOrHonor)) {
      fans.push({ code: 'mixed_terminals', name: 'Mixed Terminals', chinese: '混么九', fan: 5, description: 'Only 1s, 9s, and Honors.' });
    } else if (concealedKinds.every(isSimpleTile)) {
      fans.push({ code: 'all_simples', name: 'All Simples', chinese: '斷么九', fan: 2, description: 'Only 2–8 tiles.' });
    }
    if (suits.size === 3 && hasWinds && hasDragons) {
      fans.push({ code: 'five_families', name: 'Five Families', chinese: '五門齊', fan: 2, description: 'All 3 suits plus Winds and Dragons.' });
    }
    const hogs = countTileHogs(concealedKinds, []);
    if (hogs > 0) {
      fans.push({
        code: 'four_in_one',
        name: hogs > 1 ? `Four-in-One ×${hogs}` : 'Four-in-One',
        chinese: '四歸一',
        fan: hogs,
        description: 'Four identical tiles used across pairs.',
      });
    }
    appendSituational(fans);
    const totalFan = fans.reduce((s, f) => s + f.fan, 0);
    const cappedFan = Math.min(18, totalFan);
    candidates.push({
      rulesetId: 'hk-new18',
      unitLabel: 'Fan',
      melds: buildSevenPairsGroups(concealedKinds),
      fans,
      totalFan,
      cappedFan,
      basePoints: getBasePointsForFan(cappedFan),
    });
  }

  // Standard 4 Melds + 1 Pair with full HK New 18 pattern suite
  const decomps = findStandardDecompositions(concealedKinds, exposedCount);
  for (const decomp of decomps) {
    const allGroups = getAllGroups(decomp, input.melds);
    const fourMelds = allGroups.filter((g) => g.type !== 'pair');
    const allKinds = allGroups.flatMap((g) => g.kinds);
    const { chows, pongs } = analyzeFourMelds(fourMelds);
    const { suits, hasHonors, hasWinds, hasDragons } = getSuitStats(allKinds);
    const fans: FanItem[] = [];

    const hasNineGates = isNineGatesHand(concealedKinds, exposedCount);
    if (hasNineGates) {
      fans.push({ code: 'nine_gates', name: 'Nine Gates', chinese: '九蓮寶燈', fan: 13, description: 'Concealed 1112345678999 + 1 in one suit.' });
    }

    const concealedPongs = countConcealedPongs(decomp, input.melds, input.winMethod, input.winningTile.kind);
    if (concealedPongs === 4) {
      fans.push({ code: 'four_concealed', name: 'Four Concealed Triplets', chinese: '四暗刻', fan: 10, description: 'Four concealed triplets.' });
    } else if (concealedPongs === 3) {
      fans.push({ code: 'three_concealed', name: 'Three Concealed Triplets', chinese: '三暗刻', fan: 3, description: 'Three concealed triplets.' });
    }

    // Concealed / All Calls
    if (!hasExposedMeld && !hasNineGates) {
      fans.push({ code: 'concealed', name: 'Concealed Hand', chinese: '門前清', fan: 1, description: 'No exposed melds.' });
    } else if (input.melds.filter((m) => m.type !== 'kong_concealed').length === 4 && input.winMethod !== 'tsumo') {
      fans.push({ code: 'all_calls', name: 'All Calls (Melded Hand)', chinese: '全求人', fan: 3, description: 'All 4 melds exposed and won off a discard.' });
    }

    // Dragon & Wind grand patterns
    const dragonPongs = pongs.filter((p) => isDragonTile(p.kind));
    const windPongs = pongs.filter((p) => isWindTile(p.kind));
    const hasBigFourWinds = windPongs.length === 4;
    if (dragonPongs.length === 3) {
      fans.push({ code: 'big_three_dragons', name: 'Big Three Dragons', chinese: '大三元', fan: 8, description: 'Triplets of all three Dragons.' });
    } else if (dragonPongs.length === 2 && isDragonTile(decomp.pair)) {
      fans.push({ code: 'little_three_dragons', name: 'Little Three Dragons', chinese: '小三元', fan: 5, description: 'Two Dragon triplets plus the third Dragon as pair.' });
    } else {
      for (const dp of dragonPongs) {
        const label = dp.kind === 'C' ? 'Red Dragon' : dp.kind === 'F' ? 'Green Dragon' : 'White Dragon';
        const zh = dp.kind === 'C' ? '紅中' : dp.kind === 'F' ? '發財' : '白板';
        fans.push({ code: `dragon_${dp.kind}`, name: `${label} Pong`, chinese: zh, fan: 1, description: `Triplet of ${label}.` });
      }
    }

    if (hasBigFourWinds) {
      fans.push({ code: 'big_four_winds', name: 'Big Four Winds', chinese: '大四喜', fan: 13, description: 'Triplets of all four Winds.' });
    } else if (windPongs.length === 3 && isWindTile(decomp.pair)) {
      fans.push({ code: 'little_four_winds', name: 'Little Four Winds', chinese: '小四喜', fan: 10, description: 'Three Wind triplets plus the fourth Wind as pair.' });
    } else {
      for (const wp of windPongs) {
        if (wp.kind === input.seatWind) {
          fans.push({ code: 'seat_wind', name: `Seat Wind (${WIND_LABELS[input.seatWind].en})`, chinese: '門風', fan: 1, description: 'Seat wind triplet.' });
        }
        if (wp.kind === input.prevalentWind) {
          fans.push({ code: 'prevalent_wind', name: `Prevalent Wind (${WIND_LABELS[input.prevalentWind].en})`, chinese: '圈風', fan: 1, description: 'Prevalent wind triplet.' });
        }
      }
    }

    // All Chows / All Pongs
    if (chows.length === 4) {
      fans.push({ code: 'all_chows', name: 'All Chows', chinese: '平胡', fan: 1, description: 'All four melds are sequences.' });
    } else if (pongs.length === 4 && !hasBigFourWinds) {
      fans.push({ code: 'all_pongs', name: 'All Pongs', chinese: '對對糊', fan: 3, description: 'All four melds are triplets or Kongs.' });
    }

    // Suit purity (prevent Nine Gates + Pure One Suit and Big Four Winds + All Honors double-counting)
    if (suits.size === 0 && hasHonors && !hasBigFourWinds) {
      fans.push({ code: 'all_honors', name: 'All Honors', chinese: '字一色', fan: 10, description: 'Exclusively Wind & Dragon tiles.' });
    } else if (allKinds.every((k) => isTerminalTile(k))) {
      fans.push({ code: 'all_terminals', name: 'All Terminals', chinese: '清么九', fan: 10, description: 'Only 1s and 9s.' });
    } else if (suits.size > 0 && hasHonors && allKinds.every(isTerminalOrHonor)) {
      fans.push({ code: 'mixed_terminals', name: 'Mixed Terminals', chinese: '混老頭', fan: 5, description: 'Only 1s, 9s, and Honors.' });
    } else if (suits.size === 1 && !hasHonors && !hasNineGates) {
      fans.push({ code: 'pure_one_suit', name: 'Pure One Suit', chinese: '清一色', fan: 7, description: 'Single numbered suit with no honors.' });
    } else if (suits.size === 1 && hasHonors) {
      fans.push({ code: 'mixed_one_suit', name: 'Mixed One Suit', chinese: '混一色', fan: 3, description: 'Single suit plus Honor tiles.' });
    }

    if (allKinds.every(isSimpleTile)) {
      fans.push({ code: 'all_simples', name: 'All Simples', chinese: '斷么九', fan: 2, description: 'Only numbered tiles 2–8.' });
    }

    // New 18 (十八番) Signature Patterns!
    const doubleChows = countIdenticalChowPairs(chows);
    if (doubleChows >= 2) {
      fans.push({ code: 'two_double_chows', name: 'Two Double Chows', chinese: '兩般高', fan: 3, description: 'Two pairs of identical chows.' });
    } else if (doubleChows === 1) {
      fans.push({ code: 'pure_double_chow', name: 'Pure Double Chow', chinese: '一般高', fan: 1, description: 'Two identical sequences in the same suit.' });
    }

    if (hasPureStraight(chows)) {
      fans.push({ code: 'pure_straight', name: 'Pure Straight (One Dragon)', chinese: '一條龍', fan: 3, description: '1-2-3, 4-5-6, and 7-8-9 in one suit.' });
    } else {
      // Mixed Terminal Chows (老少副: 1-2-3 & 7-8-9 in same suit)
      const hasOldYoung = (['m', 'p', 's'] as Suit[]).some(
        (s) =>
          chows.some((c) => c.suit === s && c.startRank === 1) &&
          chows.some((c) => c.suit === s && c.startRank === 7),
      );
      if (hasOldYoung) {
        fans.push({ code: 'terminal_chows', name: 'Terminal Chows', chinese: '老少副', fan: 1, description: '1-2-3 and 7-8-9 sequences in the same suit.' });
      }
    }

    if (hasMixedTripleChow(chows)) {
      fans.push({ code: 'mixed_triple_chow', name: 'Mixed Triple Chow', chinese: '三相逢', fan: 3, description: 'Identical sequence across all three suits.' });
    }

    const shiftedPongs = maxPureShiftedPongs(pongs);
    if (shiftedPongs >= 4) {
      fans.push({ code: 'four_shifted_pongs', name: 'Four Consecutive Triplets', chinese: '四連刻', fan: 10, description: 'Four sequential triplets in one suit.' });
    } else if (shiftedPongs === 3) {
      fans.push({ code: 'three_shifted_pongs', name: 'Three Consecutive Triplets', chinese: '三連刻', fan: 4, description: 'Three sequential triplets in one suit.' });
    }

    if (hasTriplePong(pongs)) {
      fans.push({ code: 'triple_pong', name: 'Three-Suit Triplets', chinese: '三色同刻', fan: 6, description: 'Same number triplet across all three suits.' });
    }

    const hasOldYoungPong = (['m', 'p', 's'] as Suit[]).some(
      (s) =>
        pongs.some((p) => p.suit === s && p.rank === 1) &&
        pongs.some((p) => p.suit === s && p.rank === 9),
    );
    if (hasOldYoungPong) {
      fans.push({ code: 'terminal_pongs', name: 'Terminal Triplets', chinese: '老少碰', fan: 1, description: 'Both 1 and 9 triplets in the same suit.' });
    }

    // Outside Hand (混帶么 / 清帶么)
    if (allGroups.every((g) => g.kinds.some((k) => isTerminalTile(k))) && !hasHonors && !allKinds.every(isTerminalTile)) {
      fans.push({ code: 'pure_outside', name: 'Pure Outside Hand', chinese: '清帶么', fan: 5, description: 'Every meld and pair contains a 1 or 9, no honors.' });
    } else if (allGroups.every((g) => g.kinds.some((k) => isTerminalOrHonor(k))) && suits.size > 0 && !allKinds.every(isTerminalOrHonor)) {
      fans.push({ code: 'mixed_outside', name: 'Outside Hand', chinese: '混帶么', fan: 3, description: 'Every meld and pair contains a terminal or honor.' });
    }

    // Five Families (五門齊)
    if (suits.size === 3 && hasWinds && hasDragons) {
      fans.push({ code: 'five_families', name: 'Five Families', chinese: '五門齊', fan: 2, description: 'Contains Characters, Dots, Bamboo, Winds, and Dragons.' });
    }

    // Four-in-One (四歸一)
    const hogs = countTileHogs(allKinds, input.melds);
    if (hogs > 0) {
      fans.push({
        code: 'four_in_one',
        name: hogs > 1 ? `Four-in-One ×${hogs}` : 'Four-in-One',
        chinese: '四歸一',
        fan: hogs,
        description: 'All four copies of a tile used across separate melds.',
      });
    }

    appendSituational(fans);

    const totalFan = fans.reduce((sum, f) => sum + f.fan, 0);
    if (totalFan < 3) continue; // HK New 18 requires 3 Fan minimum!

    const cappedFan = Math.min(18, totalFan);
    candidates.push({
      rulesetId: 'hk-new18',
      unitLabel: 'Fan',
      tierLabel: cappedFan >= 18 ? '18-Fan Max Limit' : cappedFan >= 10 ? 'High Limit Hand' : undefined,
      melds: allGroups,
      fans,
      totalFan,
      cappedFan,
      basePoints: getBasePointsForFan(cappedFan),
    });
  }

  return candidates.sort((a, b) => b.totalFan - a.totalFan)[0] ?? null;
}

// ============================================================================
// 3. Japanese Riichi Mahjong (riichi · 1 Yaku Min · Dora + Ura-Dora + Yakuman)
// ============================================================================

function countDoraInKinds(allKinds: readonly TileKind[], indicators: readonly TileKind[]): number {
  let count = 0;
  for (const ind of indicators) {
    const dora = getNextDoraKind(ind);
    for (const k of allKinds) {
      if (k === dora) count += 1;
    }
  }
  return count;
}

function evaluateRiichi(
  concealedKinds: readonly TileKind[],
  input: EvaluateWinInput,
): WinEvaluation | null {
  const candidates: WinEvaluation[] = [];
  const exposedCount = input.melds.length;
  const isClosed = !input.melds.some((m) => m.type !== 'kong_concealed');
  const doraInds = input.doraIndicators ?? [];
  const uraInds = input.isRiichi ? (input.uraDoraIndicators ?? []) : [];

  const appendDoraAndBuild = (
    groups: WinningMeldGroup[],
    allKinds: TileKind[],
    fans: FanItem[],
    isYakuman: boolean,
    fu = 30,
  ) => {
    const yakuHan = fans.reduce((s, f) => s + f.fan, 0);
    if (yakuHan < 1) return; // Riichi strictly requires >= 1 Yaku (Dora does not count as Yaku!)

    if (!isYakuman) {
      const doraCount = countDoraInKinds(allKinds, doraInds);
      if (doraCount > 0) {
        fans.push({
          code: 'dora',
          name: `Dora ×${doraCount}`,
          chinese: 'ドラ',
          fan: doraCount,
          description: 'Bonus Han from matching revealed Dora indicator(s).',
        });
      }
      const uraCount = countDoraInKinds(allKinds, uraInds);
      if (uraCount > 0) {
        fans.push({
          code: 'ura_dora',
          name: `Ura-Dora ×${uraCount}`,
          chinese: '裏ドラ',
          fan: uraCount,
          description: 'Hidden Riichi bonus Han from Ura-Dora indicator(s).',
        });
      }
    }

    const totalHan = fans.reduce((s, f) => s + f.fan, 0);
    const yakumanMult = isYakuman ? Math.max(1, fans.length) : 0;
    const cappedHan = isYakuman ? Math.max(13, totalHan) : Math.min(13, totalHan);
    const isDealer = input.seatWind === 'E';
    const { total, tierLabel } = getRiichiTotalPoints(cappedHan, isDealer, fu, yakumanMult);

    candidates.push({
      rulesetId: 'riichi',
      unitLabel: 'Han',
      tierLabel,
      melds: groups,
      fans,
      totalFan: totalHan,
      cappedFan: cappedHan,
      basePoints: total,
    });
  };

  const addCommonRiichiSituational = (fans: FanItem[]) => {
    if (input.isDoubleRiichi) {
      fans.push({ code: 'double_riichi', name: 'Double Riichi', chinese: '両立直', fan: 2, description: 'Declared Riichi on first uninterrupted turn.' });
    } else if (input.isRiichi) {
      fans.push({ code: 'riichi', name: 'Riichi', chinese: '立直', fan: 1, description: 'Declared ready hand with a 1,000-pt bet.' });
    }
    if (input.isRiichi && input.isIppatsu) {
      fans.push({ code: 'ippatsu', name: 'Ippatsu', chinese: '一発', fan: 1, description: 'Won within one uninterrupted go-around after Riichi.' });
    }
    if (isClosed && input.winMethod === 'tsumo') {
      fans.push({ code: 'menzen_tsumo', name: 'Fully Concealed Self-Draw', chinese: '門前清自摸和', fan: 1, description: 'Self-drew winning tile with a closed hand.' });
    }
    if (input.winMethod === 'tsumo' && input.isReplacementDraw) {
      fans.push({ code: 'rinshan', name: 'After a Kan', chinese: '嶺上開花', fan: 1, description: 'Won on dead-wall replacement draw.' });
    }
    if (input.winMethod === 'robbing_kong') {
      fans.push({ code: 'chankan', name: 'Robbing a Kan', chinese: '槍槓', fan: 1, description: 'Won by robbing an Added Kan.' });
    }
    if (input.isLastTile) {
      fans.push({
        code: input.winMethod === 'tsumo' ? 'haitei' : 'houtei',
        name: input.winMethod === 'tsumo' ? 'Under the Sea' : 'Under the River',
        chinese: input.winMethod === 'tsumo' ? '海底摸月' : '河底撈魚',
        fan: 1,
        description: 'Won on the final live tile of the hand.',
      });
    }
  };

  // Special A: Kokushi Musou (Thirteen Orphans Yakuman)
  if (isThirteenOrphansHand(concealedKinds, exposedCount)) {
    const fans: FanItem[] = [];
    if (input.isFirstUninterruptedDraw && input.winMethod === 'tsumo') {
      fans.push(
        input.seatWind === 'E'
          ? { code: 'tenhou', name: 'Blessing of Heaven', chinese: '天和', fan: 13, description: 'Dealer won on initial 14-tile deal.' }
          : { code: 'chiihou', name: 'Blessing of Earth', chinese: '地和', fan: 13, description: 'Non-dealer won on first uninterrupted draw.' },
      );
    }
    fans.push({
      code: 'kokushi',
      name: 'Thirteen Orphans (Yakuman)',
      chinese: '国士無双',
      fan: 13,
      description: 'All 13 terminal & honor tiles + 1 pair.',
    });
    appendDoraAndBuild(
      [{ type: 'special', kinds: [...concealedKinds], exposed: false }],
      [...concealedKinds],
      fans,
      true,
    );
  }

  // Special B: Chiitoitsu (Seven Distinct Pairs)
  if (isSevenPairsHand(concealedKinds, exposedCount, true)) {
    if (input.isFirstUninterruptedDraw && input.winMethod === 'tsumo') {
      const yakumanFans: FanItem[] = [
        input.seatWind === 'E'
          ? { code: 'tenhou', name: 'Blessing of Heaven', chinese: '天和', fan: 13, description: 'Dealer won on initial 14-tile deal.' }
          : { code: 'chiihou', name: 'Blessing of Earth', chinese: '地和', fan: 13, description: 'Non-dealer won on first uninterrupted draw.' },
      ];
      if (concealedKinds.every(isHonorTile)) {
        yakumanFans.push({ code: 'tsuuiisou', name: 'All Honors (Yakuman)', chinese: '字一色', fan: 13, description: 'Exclusively Wind & Dragon tiles.' });
      }
      appendDoraAndBuild(buildSevenPairsGroups(concealedKinds), [...concealedKinds], yakumanFans, true);
    } else {
      const fans: FanItem[] = [
        { code: 'chiitoitsu', name: 'Seven Pairs', chinese: '七対子', fan: 2, description: 'Seven distinct pairs in a closed hand.' },
      ];
      addCommonRiichiSituational(fans);
      const { suits, hasHonors } = getSuitStats(concealedKinds);
      if (concealedKinds.every(isSimpleTile)) {
        fans.push({ code: 'tanyao', name: 'All Simples', chinese: '断么九', fan: 1, description: 'Only tiles numbered 2 through 8.' });
      } else if (concealedKinds.every(isTerminalOrHonor)) {
        if (suits.size === 0) {
          fans.length = 0;
          fans.push({ code: 'tsuuiisou', name: 'All Honors (Yakuman)', chinese: '字一色', fan: 13, description: 'Exclusively Wind & Dragon tiles.' });
          appendDoraAndBuild(buildSevenPairsGroups(concealedKinds), [...concealedKinds], fans, true);
        } else {
          fans.push({ code: 'honroutou', name: 'All Terminals & Honors', chinese: '混老頭', fan: 2, description: 'Only 1s, 9s, and Honors.' });
        }
      }
      if (suits.size === 1 && !hasHonors) {
        fans.push({ code: 'chinitsu', name: 'Full Flush', chinese: '清一色', fan: 6, description: 'All tiles in a single suit.' });
      } else if (suits.size === 1 && hasHonors) {
        fans.push({ code: 'honitsu', name: 'Half Flush', chinese: '混一色', fan: 3, description: 'Single suit plus Honors.' });
      }
      if (fans.every((f) => f.fan < 13)) {
        appendDoraAndBuild(buildSevenPairsGroups(concealedKinds), [...concealedKinds], fans, false, 25);
      }
    }
  }

  // Standard 4 Melds + 1 Pair
  const decomps = findStandardDecompositions(concealedKinds, exposedCount);
  for (const decomp of decomps) {
    const allGroups = getAllGroups(decomp, input.melds);
    const fourMelds = allGroups.filter((g) => g.type !== 'pair');
    const allKinds = allGroups.flatMap((g) => g.kinds);
    const { chows, pongs } = analyzeFourMelds(fourMelds);
    const { suits, hasHonors } = getSuitStats(allKinds);

    // Check Yakuman first
    const yakuman: FanItem[] = [];
    const dragonPongs = pongs.filter((p) => isDragonTile(p.kind));
    const windPongs = pongs.filter((p) => isWindTile(p.kind));
    const concealedPongs = countConcealedPongs(decomp, input.melds, input.winMethod, input.winningTile.kind);
    const totalKongs = input.melds.filter(
      (m) => m.type === 'kong_exposed' || m.type === 'kong_concealed' || m.type === 'kong_added',
    ).length;

    if (input.isFirstUninterruptedDraw && input.winMethod === 'tsumo') {
      if (input.seatWind === 'E') {
        yakuman.push({ code: 'tenhou', name: 'Blessing of Heaven', chinese: '天和', fan: 13, description: 'Dealer won on initial 14-tile deal.' });
      } else {
        yakuman.push({ code: 'chiihou', name: 'Blessing of Earth', chinese: '地和', fan: 13, description: 'Non-dealer won on first uninterrupted draw.' });
      }
    }
    if (totalKongs === 4) {
      yakuman.push({ code: 'suukantsu', name: 'Four Kans', chinese: '四槓子', fan: 13, description: 'Four Kans in one hand.' });
    }
    if (dragonPongs.length === 3) {
      yakuman.push({ code: 'daisangen', name: 'Big Three Dragons', chinese: '大三元', fan: 13, description: 'Triplets of all three Dragons.' });
    }
    if (windPongs.length === 4) {
      yakuman.push({ code: 'daisuushii', name: 'Big Four Winds', chinese: '大四喜', fan: 13, description: 'Triplets of all four Winds.' });
    } else if (windPongs.length === 3 && isWindTile(decomp.pair)) {
      yakuman.push({ code: 'shousuushii', name: 'Little Four Winds', chinese: '小四喜', fan: 13, description: 'Three Wind triplets + fourth Wind pair.' });
    }
    if (concealedPongs === 4) {
      yakuman.push({ code: 'suuankou', name: 'Four Concealed Triplets', chinese: '四暗刻', fan: 13, description: 'Four concealed triplets.' });
    }
    if (suits.size === 0 && hasHonors) {
      yakuman.push({ code: 'tsuuiisou', name: 'All Honors', chinese: '字一色', fan: 13, description: 'Only Wind & Dragon tiles.' });
    }
    if (allKinds.every(isTerminalTile)) {
      yakuman.push({ code: 'chinroutou', name: 'All Terminals', chinese: '清老頭', fan: 13, description: 'Only 1s and 9s.' });
    }
    if (allKinds.every((k) => GREEN_TILE_KINDS.has(k))) {
      yakuman.push({ code: 'ryuuiisou', name: 'All Green', chinese: '緑一色', fan: 13, description: 'Only 2/3/4/6/8 Bamboo and Green Dragons.' });
    }
    if (isNineGatesHand(concealedKinds, exposedCount)) {
      yakuman.push({ code: 'chuuren', name: 'Nine Gates', chinese: '九蓮宝燈', fan: 13, description: '1112345678999 + 1 in one closed suit.' });
    }

    if (yakuman.length > 0) {
      appendDoraAndBuild(allGroups, allKinds, yakuman, true);
      continue;
    }

    // Standard Riichi Yaku
    const fans: FanItem[] = [];
    addCommonRiichiSituational(fans);

    // Pinfu (closed, 4 chows, non-value pair, ryanmen wait)
    const isValuePair =
      isDragonTile(decomp.pair) ||
      decomp.pair === input.seatWind ||
      decomp.pair === input.prevalentWind;
    const waitFlags = analyzeWaitFlags(decomp, input.winningTile.kind);
    if (isClosed && chows.length === 4 && !isValuePair && waitFlags.canRyanmen) {
      fans.push({ code: 'pinfu', name: 'Pinfu', chinese: '平和', fan: 1, description: 'Closed all-sequences hand with non-value pair and two-sided wait.' });
    }

    // Tanyao (All Simples)
    if (allKinds.every(isSimpleTile)) {
      fans.push({ code: 'tanyao', name: 'All Simples', chinese: '断么九', fan: 1, description: 'Only numbered tiles 2–8.' });
    }

    // Iipeikou / Ryanpeikou (closed only)
    if (isClosed) {
      const doubleChows = countIdenticalChowPairs(chows);
      if (doubleChows >= 2) {
        fans.push({ code: 'ryanpeikou', name: 'Twice Pure Double Chow', chinese: '二盃口', fan: 3, description: 'Two pairs of identical sequences (closed).' });
      } else if (doubleChows === 1) {
        fans.push({ code: 'iipeikou', name: 'Pure Double Chow', chinese: '一盃口', fan: 1, description: 'Two identical sequences in one suit (closed).' });
      }
    }

    // Yakuhai (Value triplets)
    for (const dp of dragonPongs) {
      const label = dp.kind === 'C' ? 'Red Dragon' : dp.kind === 'F' ? 'Green Dragon' : 'White Dragon';
      const zh = dp.kind === 'C' ? '中' : dp.kind === 'F' ? '發' : '白';
      fans.push({ code: `yakuhai_${dp.kind}`, name: `Yakuhai (${label})`, chinese: `役牌・${zh}`, fan: 1, description: `Triplet of ${label}.` });
    }
    for (const wp of windPongs) {
      if (wp.kind === input.seatWind) {
        fans.push({ code: 'yakuhai_seat', name: `Seat Wind (${WIND_LABELS[input.seatWind].en})`, chinese: '自風', fan: 1, description: 'Seat wind triplet.' });
      }
      if (wp.kind === input.prevalentWind) {
        fans.push({ code: 'yakuhai_round', name: `Round Wind (${WIND_LABELS[input.prevalentWind].en})`, chinese: '場風', fan: 1, description: 'Round wind triplet.' });
      }
    }

    // Shousangen (Little Three Dragons)
    if (dragonPongs.length === 2 && isDragonTile(decomp.pair)) {
      fans.push({ code: 'shousangen', name: 'Little Three Dragons', chinese: '小三元', fan: 2, description: 'Two Dragon triplets + third Dragon pair.' });
    }

    // Toitoi & Sanankou & Sankantsu & Sanshoku Doukou
    if (pongs.length === 4) {
      fans.push({ code: 'toitoi', name: 'All Triplets', chinese: '対々和', fan: 2, description: 'Four triplets or Kans.' });
    }
    if (concealedPongs === 3) {
      fans.push({ code: 'sanankou', name: 'Three Concealed Triplets', chinese: '三暗刻', fan: 2, description: 'Three concealed triplets.' });
    }
    if (totalKongs === 3) {
      fans.push({ code: 'sankantsu', name: 'Three Kans', chinese: '三槓子', fan: 2, description: 'Three Kans in one hand.' });
    }
    if (hasTriplePong(pongs)) {
      fans.push({ code: 'sanshoku_doukou', name: 'Triple Triplets', chinese: '三色同刻', fan: 2, description: 'Same number triplet across all 3 suits.' });
    }

    // Sanshoku Doujun & Ittsuu
    if (hasMixedTripleChow(chows)) {
      fans.push({
        code: 'sanshoku',
        name: 'Mixed Triple Sequence',
        chinese: '三色同順',
        fan: isClosed ? 2 : 1,
        description: 'Same sequence across all 3 suits.',
      });
    }
    if (hasPureStraight(chows)) {
      fans.push({
        code: 'ittsuu',
        name: 'Pure Straight',
        chinese: '一気通貫',
        fan: isClosed ? 2 : 1,
        description: '1-2-3, 4-5-6, and 7-8-9 in one suit.',
      });
    }

    // Honroutou / Junchan / Chanta
    if (allKinds.every(isTerminalOrHonor)) {
      fans.push({ code: 'honroutou', name: 'All Terminals & Honors', chinese: '混老頭', fan: 2, description: 'Every tile is a 1, 9, or Honor.' });
    } else if (!hasHonors && allGroups.every((g) => g.kinds.some(isTerminalTile))) {
      fans.push({ code: 'junchan', name: 'Terminals in All Sets', chinese: '純全帯么九', fan: isClosed ? 3 : 2, description: 'Every set and pair has a 1 or 9.' });
    } else if (hasHonors && allGroups.every((g) => g.kinds.some(isTerminalOrHonor))) {
      fans.push({ code: 'chanta', name: 'Outside Hand', chinese: '混全帯么九', fan: isClosed ? 2 : 1, description: 'Every set and pair has a 1, 9, or Honor.' });
    }

    // Honitsu / Chinitsu
    if (suits.size === 1 && !hasHonors) {
      fans.push({ code: 'chinitsu', name: 'Full Flush', chinese: '清一色', fan: isClosed ? 6 : 5, description: 'Single numbered suit only.' });
    } else if (suits.size === 1 && hasHonors) {
      fans.push({ code: 'honitsu', name: 'Half Flush', chinese: '混一色', fan: isClosed ? 3 : 2, description: 'Single numbered suit plus Honors.' });
    }

    const isPinfu = fans.some((f) => f.code === 'pinfu');
    const handFu = computeRiichiFu(decomp, input.melds, input, isPinfu);
    appendDoraAndBuild(allGroups, allKinds, fans, false, handFu);
  }

  return candidates.sort((a, b) => b.basePoints - a.basePoints || b.totalFan - a.totalFan)[0] ?? null;
}

// ============================================================================
// 4. Chinese Official MCR (mcr · 國標麻將 · 8 Fan Min · Competition Patterns)
// ============================================================================

function evaluateMCR(
  concealedKinds: readonly TileKind[],
  input: EvaluateWinInput,
): WinEvaluation | null {
  const candidates: WinEvaluation[] = [];
  const exposedCount = input.melds.length;
  const isClosed = !input.melds.some((m) => m.type !== 'kong_concealed');

  const finalizeMcr = (groups: WinningMeldGroup[], fans: FanItem[]) => {
    let totalFan = fans.reduce((s, f) => s + f.fan, 0);
    // Official MCR Chicken Hand (無番和 = 8 Fan when literally 0 other fan apply!)
    if (totalFan === 0) {
      fans.push({
        code: 'mcr_chicken_hand',
        name: 'Chicken Hand',
        chinese: '無番和',
        fan: 8,
        description: 'Official MCR 8-Fan bonus for a completed hand with 0 other scoring patterns.',
      });
      totalFan = 8;
    }
    if (totalFan < 8) return; // MCR requires minimum 8 Fan BEFORE flowers!

    const flowers = input.flowers ?? [];
    if (flowers.length > 0) {
      fans.push({
        code: 'mcr_flowers',
        name: flowers.length > 1 ? `Flower Bonus ×${flowers.length}` : 'Flower Bonus',
        chinese: '花牌',
        fan: flowers.length,
        description: '+1 Fan per Flower tile (added only after meeting the 8-Fan minimum).',
      });
      totalFan += flowers.length;
    }

    candidates.push({
      rulesetId: 'mcr',
      unitLabel: 'Fan',
      tierLabel: totalFan >= 88 ? '88-Fan Grand Hand' : totalFan >= 24 ? 'High MCR Hand' : undefined,
      melds: groups,
      fans,
      totalFan,
      cappedFan: totalFan,
      basePoints: totalFan + 8,
    });
  };

  const addMcrSpecialSituational = (fans: FanItem[]) => {
    let excludeSelfDrawn = false;
    if (input.winMethod === 'robbing_kong') {
      fans.push({ code: 'mcr_robbing_kong', name: 'Robbing the Kong', chinese: '搶槓和', fan: 8, description: 'Won by robbing an Added Kong.' });
    }
    if (input.isLastTile) {
      fans.push({
        code: 'mcr_last_tile',
        name: input.winMethod === 'tsumo' ? 'Last Tile Draw' : 'Last Tile Claim',
        chinese: input.winMethod === 'tsumo' ? '妙手回春' : '海底撈月',
        fan: 8,
        description: 'Won on the final tile of the wall.',
      });
      if (input.winMethod === 'tsumo') excludeSelfDrawn = true;
    }
    if (input.winMethod === 'tsumo' && !excludeSelfDrawn) {
      fans.push({ code: 'mcr_tsumo', name: 'Self-Drawn', chinese: '自摸', fan: 1, description: 'Self-drawn win.' });
    }
  };

  // Special A: Thirteen Orphans (88 Fan)
  if (isThirteenOrphansHand(concealedKinds, exposedCount)) {
    const fans: FanItem[] = [
      { code: 'mcr_thirteen_orphans', name: 'Thirteen Orphans', chinese: '十三么', fan: 88, description: 'All 13 terminal & honor tiles + 1 duplicate.' },
    ];
    addMcrSpecialSituational(fans);
    finalizeMcr([{ type: 'special', kinds: [...concealedKinds], exposed: false }], fans);
  }

  // Special B: Greater / Lesser Honors & Knitted Tiles (24 / 12 Fan)
  const knitted = checkMcrKnittedHand(concealedKinds, exposedCount);
  if (knitted !== 'none') {
    const fans: FanItem[] = [
      knitted === 'greater'
        ? { code: 'mcr_greater_knitted', name: 'Greater Honors & Knitted', chinese: '七星不靠', fan: 24, description: 'All 7 honors + 7 knitted suited tiles.' }
        : { code: 'mcr_lesser_knitted', name: 'Lesser Honors & Knitted', chinese: '全不靠', fan: 12, description: '14 distinct knitted suited & honor tiles.' },
    ];
    addMcrSpecialSituational(fans);
    finalizeMcr([{ type: 'special', kinds: [...concealedKinds], exposed: false }], fans);
  }

  // Special C: Seven Pairs (24 Fan) / Seven Shifted Pairs (連七對, 88 Fan)
  if (isSevenPairsHand(concealedKinds, exposedCount, false)) {
    const { suits, hasHonors } = getSuitStats(concealedKinds);
    const pairRanks = Array.from(new Set(concealedKinds.map((k) => getTileRank(k) ?? -1))).sort((a, b) => a - b);
    const isSevenShiftedPairs =
      suits.size === 1 &&
      !hasHonors &&
      pairRanks.length === 7 &&
      pairRanks[6]! - pairRanks[0]! === 6;

    const fans: FanItem[] = isSevenShiftedPairs
      ? [
          {
            code: 'mcr_seven_shifted_pairs',
            name: 'Seven Shifted Pairs',
            chinese: '連七對',
            fan: 88,
            description: 'Seven consecutive pairs in a single suit (excludes Seven Pairs & Full Flush).',
          },
        ]
      : [
          { code: 'mcr_seven_pairs', name: 'Seven Pairs', chinese: '七對', fan: 24, description: 'Seven pairs in a concealed hand.' },
        ];
    if (!isSevenShiftedPairs) {
      if (suits.size === 0 && hasHonors) {
        fans.push({ code: 'mcr_all_honors', name: 'All Honors', chinese: '字一色', fan: 64, description: 'Only Wind & Dragon tiles.' });
      } else if (suits.size === 1 && !hasHonors) {
        fans.push({ code: 'mcr_full_flush', name: 'Full Flush', chinese: '清一色', fan: 24, description: 'Single numbered suit only.' });
      } else if (suits.size === 1 && hasHonors) {
        fans.push({ code: 'mcr_half_flush', name: 'Half Flush', chinese: '混一色', fan: 6, description: 'Single suit plus Honors.' });
      }
      if (concealedKinds.every(isSimpleTile)) {
        fans.push({ code: 'mcr_all_simples', name: 'All Simples', chinese: '斷么', fan: 2, description: 'Only 2–8 tiles.' });
      } else if (!hasHonors && suits.size > 1) {
        fans.push({ code: 'mcr_no_honors', name: 'No Honors', chinese: '無字', fan: 1, description: 'No Winds or Dragons.' });
      }
      const hogs = countTileHogs(concealedKinds, []);
      if (hogs > 0) {
        fans.push({ code: 'mcr_tile_hog', name: `Tile Hog ×${hogs}`, chinese: '四歸一', fan: hogs * 2, description: 'Four identical tiles without a Kong.' });
      }
    }
    addMcrSpecialSituational(fans);
    finalizeMcr(buildSevenPairsGroups(concealedKinds), fans);
  }

  // Standard 4 Melds + 1 Pair
  const decomps = findStandardDecompositions(concealedKinds, exposedCount);
  for (const decomp of decomps) {
    const allGroups = getAllGroups(decomp, input.melds);
    const fourMelds = allGroups.filter((g) => g.type !== 'pair');
    const allKinds = allGroups.flatMap((g) => g.kinds);
    const { chows, pongs } = analyzeFourMelds(fourMelds);
    const { suits, hasHonors, hasWinds, hasDragons } = getSuitStats(allKinds);
    const fans: FanItem[] = [];

    const dragonPongs = pongs.filter((p) => isDragonTile(p.kind));
    const windPongs = pongs.filter((p) => isWindTile(p.kind));
    const concealedPongs = countConcealedPongs(decomp, input.melds, input.winMethod, input.winningTile.kind);
    const exposedKongs = input.melds.filter((m) => m.type === 'kong_exposed' || m.type === 'kong_added').length;
    const concealedKongs = input.melds.filter((m) => m.type === 'kong_concealed').length;
    const totalKongs = exposedKongs + concealedKongs;

    let excludesAllPongs = false;
    let excludesNoHonors = false;
    let excludesVoidedSuit = false;
    let excludesConcealed = false;
    let excludesSelfDrawn = false;
    let excludesSingleWait = false;
    let excludesAllSimples = false;
    let excludesShortAndTwoTerm = false;

    // 88-Fan Patterns
    if (windPongs.length === 4) {
      fans.push({ code: 'mcr_big_four_winds', name: 'Big Four Winds', chinese: '大四喜', fan: 88, description: 'Triplets of all four Winds.' });
      excludesAllPongs = true;
    }
    if (dragonPongs.length === 3) {
      fans.push({ code: 'mcr_big_three_dragons', name: 'Big Three Dragons', chinese: '大三元', fan: 88, description: 'Triplets of all three Dragons.' });
    }
    if (allKinds.every((k) => GREEN_TILE_KINDS.has(k))) {
      fans.push({ code: 'mcr_all_green', name: 'All Green', chinese: '綠一色', fan: 88, description: 'Only 2/3/4/6/8 Bamboo and Green Dragons.' });
    }
    if (isNineGatesHand(concealedKinds, exposedCount)) {
      fans.push({ code: 'mcr_nine_gates', name: 'Nine Gates', chinese: '九蓮寶燈', fan: 88, description: '1112345678999 + 1 in one closed suit.' });
      excludesNoHonors = true;
      excludesVoidedSuit = true;
      excludesConcealed = true;
    }
    if (totalKongs === 4) {
      fans.push({ code: 'mcr_four_kongs', name: 'Four Kongs', chinese: '四槓', fan: 88, description: 'Four Kongs in one hand.' });
      excludesAllPongs = true;
      excludesSingleWait = true;
    }

    // 64-Fan Patterns
    if (allKinds.every(isTerminalTile)) {
      fans.push({ code: 'mcr_all_terminals', name: 'All Terminals', chinese: '清么九', fan: 64, description: 'Only 1s and 9s.' });
      excludesAllPongs = true;
      excludesNoHonors = true;
    } else if (suits.size === 0 && hasHonors) {
      fans.push({ code: 'mcr_all_honors', name: 'All Honors', chinese: '字一色', fan: 64, description: 'Exclusively Winds & Dragons.' });
      excludesAllPongs = true;
    }
    if (windPongs.length === 3 && isWindTile(decomp.pair)) {
      fans.push({ code: 'mcr_little_four_winds', name: 'Little Four Winds', chinese: '小四喜', fan: 64, description: 'Three Wind triplets + fourth Wind pair.' });
    }
    if (dragonPongs.length === 2 && isDragonTile(decomp.pair)) {
      fans.push({ code: 'mcr_little_three_dragons', name: 'Little Three Dragons', chinese: '小三元', fan: 64, description: 'Two Dragon triplets + third Dragon pair.' });
    }
    if (concealedPongs === 4) {
      fans.push({ code: 'mcr_four_concealed', name: 'Four Concealed Pungs', chinese: '四暗刻', fan: 64, description: 'Four concealed triplets.' });
      excludesAllPongs = true;
      excludesConcealed = true;
    }

    // 48 / 32-Fan Patterns
    const maxShiftedPongs = maxPureShiftedPongs(pongs);
    if (maxShiftedPongs >= 4) {
      fans.push({ code: 'mcr_four_pure_shifted_pungs', name: 'Four Pure Shifted Pungs', chinese: '一色四節高', fan: 48, description: 'Four consecutive triplets in one suit.' });
      excludesAllPongs = true;
    }
    const maxShiftedChows = hasPureShiftedChows(chows);
    if (maxShiftedChows >= 4) {
      fans.push({ code: 'mcr_four_shifted_chows', name: 'Four Pure Shifted Chows', chinese: '一色四步高', fan: 32, description: 'Four shifted sequences in one suit.' });
      excludesShortAndTwoTerm = true;
    }
    if (totalKongs === 3) {
      fans.push({ code: 'mcr_three_kongs', name: 'Three Kongs', chinese: '三槓', fan: 32, description: 'Three Kongs.' });
    }
    if (!allKinds.every(isTerminalTile) && suits.size > 0 && allKinds.every(isTerminalOrHonor)) {
      fans.push({ code: 'mcr_all_term_honors', name: 'All Terminals & Honors', chinese: '混么九', fan: 32, description: 'Only 1s, 9s, and Honors.' });
      excludesAllPongs = true;
    }

    // 24-Fan Patterns
    const hasNineGates = fans.some((f) => f.code === 'mcr_nine_gates');
    if (suits.size === 1 && !hasHonors && !hasNineGates) {
      fans.push({ code: 'mcr_full_flush', name: 'Full Flush', chinese: '清一色', fan: 24, description: 'Single numbered suit with no honors.' });
      excludesNoHonors = true;
      excludesVoidedSuit = true;
    }
    if (
      pongs.length === 4 &&
      !hasHonors &&
      allKinds.every((k) => {
        const r = getTileRank(k) ?? 1;
        return r % 2 === 0;
      })
    ) {
      fans.push({ code: 'mcr_all_even_pungs', name: 'All Even Pungs', chinese: '全雙刻', fan: 24, description: 'All triplets and pair consist exclusively of even numbers (2, 4, 6, 8).' });
      excludesAllPongs = true;
      excludesAllSimples = true;
      excludesNoHonors = true;
    }
    if (maxShiftedPongs === 3) {
      fans.push({ code: 'mcr_pure_shifted_pungs', name: 'Pure Shifted Pungs', chinese: '一色三節高', fan: 24, description: 'Three consecutive triplets in one suit.' });
    }
    if (!hasHonors && allKinds.every((k) => (getTileRank(k) ?? 0) >= 7)) {
      fans.push({ code: 'mcr_upper_tiles', name: 'Upper Tiles (7-8-9)', chinese: '全大', fan: 24, description: 'Only 7, 8, and 9 tiles.' });
      excludesNoHonors = true;
    } else if (!hasHonors && allKinds.every((k) => { const r = getTileRank(k) ?? 0; return r >= 4 && r <= 6; })) {
      fans.push({ code: 'mcr_middle_tiles', name: 'Middle Tiles (4-5-6)', chinese: '全中', fan: 24, description: 'Only 4, 5, and 6 tiles.' });
      excludesNoHonors = true;
      excludesAllSimples = true;
    } else if (!hasHonors && allKinds.every((k) => (getTileRank(k) ?? 9) <= 3)) {
      fans.push({ code: 'mcr_lower_tiles', name: 'Lower Tiles (1-2-3)', chinese: '全小', fan: 24, description: 'Only 1, 2, and 3 tiles.' });
      excludesNoHonors = true;
    }

    // 16-Fan Patterns
    if (hasPureStraight(chows)) {
      fans.push({ code: 'mcr_pure_straight', name: 'Pure Straight', chinese: '清龍', fan: 16, description: '1-2-3, 4-5-6, and 7-8-9 in one suit.' });
    }
    if (maxShiftedChows === 3) {
      fans.push({ code: 'mcr_pure_shifted_chows', name: 'Pure Shifted Chows', chinese: '一色三步高', fan: 16, description: 'Three shifted sequences in one suit.' });
    }
    if (allGroups.every((g) => g.kinds.some((k) => getTileRank(k) === 5))) {
      fans.push({ code: 'mcr_all_fives', name: 'All Fives', chinese: '全帶五', fan: 16, description: 'Every set and pair contains a 5.' });
      excludesNoHonors = true;
      excludesAllSimples = true;
    }
    if (hasTriplePong(pongs)) {
      fans.push({ code: 'mcr_triple_pung', name: 'Triple Pung', chinese: '三同刻', fan: 16, description: 'Same number triplet across all 3 suits.' });
    }
    if (concealedPongs === 3) {
      fans.push({ code: 'mcr_three_concealed', name: 'Three Concealed Pungs', chinese: '三暗刻', fan: 16, description: 'Three concealed triplets.' });
    }

    // 12-Fan Patterns
    if (windPongs.length === 3 && !isWindTile(decomp.pair)) {
      fans.push({ code: 'mcr_big_three_winds', name: 'Big Three Winds', chinese: '三風刻', fan: 12, description: 'Triplets of three different Winds.' });
    }
    if (!hasHonors && !fans.some((f) => f.code === 'mcr_upper_tiles') && allKinds.every((k) => (getTileRank(k) ?? 0) >= 6)) {
      fans.push({ code: 'mcr_upper_four', name: 'Upper Four (6–9)', chinese: '大於五', fan: 12, description: 'Only tiles numbered 6–9.' });
      excludesNoHonors = true;
    }
    if (!hasHonors && !fans.some((f) => f.code === 'mcr_lower_tiles') && allKinds.every((k) => (getTileRank(k) ?? 9) <= 4)) {
      fans.push({ code: 'mcr_lower_four', name: 'Lower Four (1–4)', chinese: '小於五', fan: 12, description: 'Only tiles numbered 1–4.' });
      excludesNoHonors = true;
    }

    // 8-Fan Patterns
    if (hasMixedStraight(chows)) {
      fans.push({ code: 'mcr_mixed_straight', name: 'Mixed Straight', chinese: '花龍', fan: 8, description: '1-2-3, 4-5-6, and 7-8-9 across 3 different suits.' });
    }
    if (allKinds.every((k) => REVERSIBLE_TILE_KINDS.has(k))) {
      fans.push({ code: 'mcr_reversible', name: 'Reversible Tiles', chinese: '推不倒', fan: 8, description: 'All tiles are vertically symmetrical.' });
      excludesVoidedSuit = true;
    }
    if (hasMixedTripleChow(chows)) {
      fans.push({ code: 'mcr_mixed_triple_chow', name: 'Mixed Triple Chow', chinese: '三色三同順', fan: 8, description: 'Same sequence in all 3 suits.' });
    }
    if (hasMixedShiftedPongs(pongs)) {
      fans.push({ code: 'mcr_mixed_shifted_pungs', name: 'Mixed Shifted Pungs', chinese: '三色三節高', fan: 8, description: 'Three consecutive triplets across 3 suits.' });
    }
    if (input.winMethod === 'tsumo' && input.isReplacementDraw) {
      fans.push({ code: 'mcr_replacement', name: 'Out with Replacement Tile', chinese: '槓上開花', fan: 8, description: 'Won on replacement draw after a Kong.' });
      excludesSelfDrawn = true;
    }
    if (input.winMethod === 'robbing_kong') {
      fans.push({ code: 'mcr_robbing_kong', name: 'Robbing the Kong', chinese: '搶槓和', fan: 8, description: 'Won by robbing an Added Kong.' });
    }
    if (input.isLastTile) {
      fans.push({
        code: 'mcr_last_tile',
        name: input.winMethod === 'tsumo' ? 'Last Tile Draw' : 'Last Tile Claim',
        chinese: input.winMethod === 'tsumo' ? '妙手回春' : '海底撈月',
        fan: 8,
        description: 'Won on the final tile of the wall.',
      });
      if (input.winMethod === 'tsumo') excludesSelfDrawn = true;
    }

    // 6-Fan Patterns
    if (pongs.length === 4 && !excludesAllPongs) {
      fans.push({ code: 'mcr_all_pungs', name: 'All Pungs', chinese: '碰碰和', fan: 6, description: 'All four melds are triplets or Kongs.' });
    }
    if (suits.size === 1 && hasHonors) {
      fans.push({ code: 'mcr_half_flush', name: 'Half Flush', chinese: '混一色', fan: 6, description: 'Single numbered suit plus Honors.' });
      excludesVoidedSuit = true;
    }
    if (hasMixedShiftedChows(chows)) {
      fans.push({ code: 'mcr_mixed_shifted_chows', name: 'Mixed Shifted Chows', chinese: '三色三步高', fan: 6, description: 'Three stepped sequences across 3 suits.' });
    }
    if (suits.size === 3 && hasWinds && hasDragons) {
      fans.push({ code: 'mcr_all_types', name: 'All Types (5 Families)', chinese: '五門齊', fan: 6, description: 'All 3 suits plus Winds and Dragons.' });
    }
    if (input.melds.filter((m) => m.type !== 'kong_concealed').length === 4 && input.winMethod !== 'tsumo') {
      fans.push({ code: 'mcr_melded_hand', name: 'Melded Hand', chinese: '全求人', fan: 6, description: 'All 4 melds exposed + won on discard.' });
      excludesSingleWait = true;
    }
    if (dragonPongs.length === 2 && !isDragonTile(decomp.pair)) {
      fans.push({ code: 'mcr_two_dragons', name: 'Two Dragon Pungs', chinese: '雙箭刻', fan: 6, description: 'Triplets of two different Dragons.' });
    }

    // 4-Fan Patterns
    if (
      !allKinds.every(isTerminalOrHonor) &&
      allGroups.every((g) => g.kinds.some(isTerminalOrHonor))
    ) {
      fans.push({ code: 'mcr_outside_hand', name: 'Outside Hand', chinese: '全帶么', fan: 4, description: 'Every set and pair contains a terminal or honor.' });
    }
    if (isClosed && input.winMethod === 'tsumo' && !excludesConcealed) {
      fans.push({ code: 'mcr_fully_concealed', name: 'Fully Concealed Hand', chinese: '不求人', fan: 4, description: 'Self-drawn win with no exposed melds.' });
      excludesConcealed = true;
      excludesSelfDrawn = true;
    }
    if (exposedKongs === 2 && totalKongs === 2) {
      fans.push({ code: 'mcr_two_melded_kongs', name: 'Two Melded Kongs', chinese: '雙明槓', fan: 4, description: 'Two exposed Kongs.' });
    } else if (concealedKongs === 2 && totalKongs === 2) {
      fans.push({ code: 'mcr_two_concealed_kongs', name: 'Two Concealed Kongs', chinese: '雙暗槓', fan: 8, description: 'Two concealed Kongs.' });
    } else if (exposedKongs === 1 && concealedKongs === 1 && totalKongs === 2) {
      fans.push({ code: 'mcr_mixed_two_kongs', name: 'Two Kongs (1 Melded + 1 Concealed)', chinese: '明暗槓', fan: 5, description: 'One exposed Kong plus one concealed Kong (2014 MCR 5 Fan).' });
    }

    // 2-Fan Patterns
    if (!hasTriplePong(pongs)) {
      const rankSuitCount = new Map<number, Set<Suit>>();
      for (const p of pongs) {
        const r = getTileRank(p.kind);
        const s = getTileSuit(p.kind);
        if (r !== null && s !== null) {
          let set = rankSuitCount.get(r);
          if (!set) {
            set = new Set();
            rankSuitCount.set(r, set);
          }
          set.add(s);
        }
      }
      let doublePungs = 0;
      for (const set of rankSuitCount.values()) {
        if (set.size === 2) doublePungs += 1;
      }
      if (doublePungs > 0) {
        fans.push({
          code: 'mcr_double_pung',
          name: doublePungs > 1 ? `Double Pung ×${doublePungs}` : 'Double Pung',
          chinese: '雙同刻',
          fan: doublePungs * 2,
          description: 'Two triplets of the same number in different suits.',
        });
      }
    }
    if (dragonPongs.length === 1 && !fans.some((f) => f.code === 'mcr_big_three_dragons' || f.code === 'mcr_little_three_dragons')) {
      fans.push({ code: 'mcr_dragon_pung', name: 'Dragon Pung', chinese: '箭刻', fan: 2, description: 'Triplet of a Dragon tile.' });
    }
    const hasFourWinds = fans.some((f) => f.code === 'mcr_big_four_winds' || f.code === 'mcr_little_four_winds');
    if (!hasFourWinds) {
      if (windPongs.some((w) => w.kind === input.prevalentWind)) {
        fans.push({ code: 'mcr_prevalent_wind', name: `Prevalent Wind (${WIND_LABELS[input.prevalentWind].en})`, chinese: '圈風刻', fan: 2, description: 'Round wind triplet.' });
      }
      if (windPongs.some((w) => w.kind === input.seatWind)) {
        fans.push({ code: 'mcr_seat_wind', name: `Seat Wind (${WIND_LABELS[input.seatWind].en})`, chinese: '門風刻', fan: 2, description: 'Seat wind triplet.' });
      }
    }
    if (isClosed && input.winMethod !== 'tsumo' && !excludesConcealed) {
      fans.push({ code: 'mcr_concealed', name: 'Concealed Hand', chinese: '門前清', fan: 2, description: 'No exposed melds.' });
    }
    if (chows.length === 4 && !hasHonors) {
      fans.push({ code: 'mcr_all_chows', name: 'All Chows', chinese: '平和', fan: 2, description: 'Four sequences and a suited pair.' });
      excludesNoHonors = true;
    }
    const hogs = countTileHogs(allKinds, input.melds);
    if (hogs > 0) {
      fans.push({ code: 'mcr_tile_hog', name: hogs > 1 ? `Tile Hog ×${hogs}` : 'Tile Hog', chinese: '四歸一', fan: hogs * 2, description: 'Four copies of a tile used without a Kong.' });
    }
    if (concealedPongs === 2 && !fans.some((f) => f.code === 'mcr_two_concealed_kongs')) {
      fans.push({ code: 'mcr_two_concealed_pungs', name: 'Two Concealed Pungs', chinese: '雙暗刻', fan: 2, description: 'Two concealed triplets.' });
    }
    if (concealedKongs === 1 && totalKongs === 1) {
      fans.push({ code: 'mcr_concealed_kong', name: 'Concealed Kong', chinese: '暗槓', fan: 2, description: 'One concealed Kong.' });
    }
    if (allKinds.every(isSimpleTile) && !excludesAllSimples) {
      fans.push({ code: 'mcr_all_simples', name: 'All Simples', chinese: '斷么', fan: 2, description: 'No 1s, 9s, or Honors.' });
      excludesNoHonors = true;
    }

    // 1-Fan Building Blocks
    const doubleChows = countIdenticalChowPairs(chows);
    if (doubleChows > 0) {
      fans.push({ code: 'mcr_pure_double_chow', name: doubleChows > 1 ? `Pure Double Chow ×${doubleChows}` : 'Pure Double Chow', chinese: '一般高', fan: doubleChows, description: 'Two identical sequences in one suit.' });
    }
    // Mixed Double Chow (same rank in 2 different suits)
    if (!hasMixedTripleChow(chows)) {
      let mixedPairs = 0;
      for (let r = 1; r <= 7; r += 1) {
        const sSet = new Set(chows.filter((c) => c.startRank === r).map((c) => c.suit));
        if (sSet.size === 2) mixedPairs += 1;
      }
      if (mixedPairs > 0) {
        fans.push({ code: 'mcr_mixed_double_chow', name: 'Mixed Double Chow', chinese: '喜相逢', fan: mixedPairs, description: 'Same sequence in two different suits.' });
      }
    }
    // Short Straight (6 consecutive tiles in one suit, if not Pure Straight or Four Shifted Chows)
    if (!hasPureStraight(chows) && !excludesShortAndTwoTerm) {
      const hasShort = (['m', 'p', 's'] as Suit[]).some((s) =>
        chows.some((c1) => c1.suit === s && chows.some((c2) => c2.suit === s && c2.startRank === c1.startRank + 3)),
      );
      if (hasShort) {
        fans.push({ code: 'mcr_short_straight', name: 'Short Straight', chinese: '連六', fan: 1, description: 'Six consecutive tiles in one suit.' });
      }
      const hasTwoTerm = (['m', 'p', 's'] as Suit[]).some(
        (s) => chows.some((c) => c.suit === s && c.startRank === 1) && chows.some((c) => c.suit === s && c.startRank === 7),
      );
      if (hasTwoTerm) {
        fans.push({ code: 'mcr_two_term_chows', name: 'Two Terminal Chows', chinese: '老少副', fan: 1, description: '1-2-3 and 7-8-9 in one suit.' });
      }
    }
    if (exposedKongs === 1 && totalKongs === 1) {
      fans.push({ code: 'mcr_melded_kong', name: 'Melded Kong', chinese: '明槓', fan: 1, description: 'One exposed Kong.' });
    }
    // Pung of Terminals or Non-Value Winds (only excluded by terminal/honor/4-wind grand hands, not by 4 Concealed Pungs!)
    const excludesTermPung = fans.some((f) =>
      ['mcr_big_four_winds', 'mcr_all_terminals', 'mcr_all_honors', 'mcr_all_term_honors'].includes(f.code),
    );
    const termOrOtherWindPongs = pongs.filter(
      (p) =>
        isTerminalTile(p.kind) ||
        (isWindTile(p.kind) && p.kind !== input.seatWind && p.kind !== input.prevalentWind && windPongs.length < 3),
    ).length;
    if (termOrOtherWindPongs > 0 && !excludesTermPung) {
      fans.push({ code: 'mcr_pung_term', name: 'Pung of Terminals/Honors', chinese: '么九刻', fan: termOrOtherWindPongs, description: 'Triplet of 1s, 9s, or non-value Winds.' });
    }
    if (suits.size === 2 && !excludesVoidedSuit) {
      fans.push({ code: 'mcr_one_voided', name: 'One Voided Suit', chinese: '缺一門', fan: 1, description: 'Missing one of the three numbered suits.' });
    }
    if (!hasHonors && !excludesNoHonors) {
      fans.push({ code: 'mcr_no_honors', name: 'No Honors', chinese: '無字', fan: 1, description: 'No Wind or Dragon tiles.' });
    }

    // Wait fans (Edge / Closed / Single) — MCR strictly requires a TRUE unique single-tile wait!
    const waitingBase = input.winningTileInConcealed
      ? input.concealed.filter((t) => t.id !== input.winningTile.id)
      : [...input.concealed];
    const trueWaits = getWaitingTiles(waitingBase, exposedCount, 'mcr', input.melds);
    const wait = analyzeWaitFlags(decomp, input.winningTile.kind);
    if (trueWaits.length === 1 && !wait.canRyanmen) {
      if (wait.canEdge) {
        fans.push({ code: 'mcr_edge_wait', name: 'Edge Wait', chinese: '邊張', fan: 1, description: 'Won on unique 3 of 1-2-3 or 7 of 7-8-9.' });
      } else if (wait.canClosed) {
        fans.push({ code: 'mcr_closed_wait', name: 'Closed Wait', chinese: '嵌張', fan: 1, description: 'Won on unique middle tile of a sequence.' });
      } else if (wait.canSingle && !excludesSingleWait) {
        fans.push({ code: 'mcr_single_wait', name: 'Single Wait', chinese: '單釣將', fan: 1, description: 'Won by completing a unique pair wait.' });
      }
    }

    if (input.winMethod === 'tsumo' && !excludesSelfDrawn) {
      fans.push({ code: 'mcr_tsumo', name: 'Self-Drawn', chinese: '自摸', fan: 1, description: 'Won by self-draw.' });
    }

    finalizeMcr(allGroups, fans);
  }

  return candidates.sort((a, b) => b.totalFan - a.totalFan)[0] ?? null;
}

// ============================================================================
// 5. Indonesia PB ORAMA 108 (Versi Kejuaraan 2026 - Final · All 35 Patterns)
// ============================================================================

function evaluateOrama(
  concealedKinds: readonly TileKind[],
  input: EvaluateWinInput,
): WinEvaluation | null {
  const candidates: WinEvaluation[] = [];
  const exposedCount = input.melds.length;
  const isClosed = !input.melds.some((m) => m.type !== 'kong_concealed');
  const jokerKind = input.jokerTileKind ?? null;
  const nonJokerConcealed = jokerKind
    ? concealedKinds.filter((k) => k !== jokerKind)
    : [...concealedKinds];
  const jokerCount = concealedKinds.length - nonJokerConcealed.length;
  const hasJoker = jokerCount > 0;
  const flowers = input.flowers ?? [];
  const minPointsRequired = input.oramaLevel === 'pemula' ? 0 : 5;
  const seatNumber: 1 | 2 | 3 | 4 =
    input.seatWind === 'E' ? 1 : input.seatWind === 'S' ? 2 : input.seatWind === 'W' ? 3 : 4;

  const appendOramaFlowers = (
    fans: FanItem[],
    allHandKinds: readonly TileKind[],
    skipInstantEightFlowers: boolean,
  ) => {
    const redFlowers = flowers.filter((f) => ORAMA_FLOWER_LABELS[f].color === 'red');
    const blackFlowers = flowers.filter((f) => ORAMA_FLOWER_LABELS[f].color === 'black');

    if (flowers.length === 8 && !skipInstantEightFlowers) {
      // No. 34: 8 Bunga Lengkap (+10, does NOT stack with 30, 31, 32, 33)
      fans.push({
        code: 'orama_8_flowers',
        name: 'All 8 Flowers (8 Bunga Lengkap)',
        chinese: '八花齊全',
        fan: 10,
        description: 'Collected all 8 Red & Black flowers (+10 pts, replaces individual flower bonuses).',
      });
    } else if (flowers.length > 0) {
      const hasAll4Red = redFlowers.length === 4;
      const hasAll4Black = blackFlowers.length === 4;

      if (hasAll4Red) {
        // No. 33: 4 Bunga Merah (+7, excludes No. 30 and red No. 31)
        fans.push({
          code: 'orama_4_red_flowers',
          name: '4 Red Flowers (4 Bunga Merah)',
          chinese: '四紅花',
          fan: 7,
          description: 'All 4 Red flowers (excludes individual red & red seat flower bonuses).',
        });
      } else if (redFlowers.length > 0) {
        // No. 30: Setiap Bunga Merah (+1 each)
        fans.push({
          code: 'orama_red_flowers',
          name: redFlowers.length > 1 ? `Red Flowers ×${redFlowers.length} (Bunga Merah)` : 'Red Flower (Bunga Merah)',
          chinese: '紅花',
          fan: redFlowers.length,
          description: '+1 pt for each Red flower tile.',
        });
        // No. 31 (Red): Bunga Nomor Sesuai Tempat Duduk (+1, stacks with No. 30)
        if (redFlowers.some((f) => ORAMA_FLOWER_LABELS[f].num === seatNumber)) {
          fans.push({
            code: 'orama_seat_flower_red',
            name: `Seat Red Flower #${seatNumber} (Bunga Duduk)`,
            chinese: '本位紅花',
            fan: 1,
            description: 'Red flower matching your seat wind number (+1 pt, stacks with Red Flower).',
          });
        }
      }

      if (hasAll4Black) {
        // No. 32: 4 Bunga Hitam (+3, excludes black No. 31)
        fans.push({
          code: 'orama_4_black_flowers',
          name: '4 Black Flowers (4 Bunga Hitam)',
          chinese: '四黑花',
          fan: 3,
          description: 'All 4 Black flowers (excludes black seat flower bonus).',
        });
      } else if (blackFlowers.some((f) => ORAMA_FLOWER_LABELS[f].num === seatNumber)) {
        // No. 31 (Black): Bunga Nomor Sesuai Tempat Duduk (+1)
        fans.push({
          code: 'orama_seat_flower_black',
          name: `Seat Black Flower #${seatNumber} (Bunga Duduk)`,
          chinese: '本位黑花',
          fan: 1,
          description: 'Black flower matching your seat wind number (+1 pt).',
        });
      }
    }

    // No. 35: Tanpa Bunga, Tanpa Surat, Tanpa Angin (+2)
    if (flowers.length === 0 && !allHandKinds.some(isHonorTile)) {
      fans.push({
        code: 'orama_no_flower_honor',
        name: 'No Flowers, Winds or Dragons (Tanpa Bunga/Surat/Angin)',
        chinese: '無花無字',
        fan: 2,
        description: 'No flower tiles collected and no Wind or Dragon tiles in winning hand.',
      });
    }
  };

  const finalizeOrama = (
    groups: WinningMeldGroup[],
    fans: FanItem[],
    allHandKinds: readonly TileKind[],
    opts: {
      isInstantSpecial?: boolean;
      skipNoJokerBonus?: boolean;
      skipEachJokerBonus?: boolean;
      skipWinMethod?: boolean;
      skipFlowers?: boolean;
    } = {},
  ) => {
    // BAB V: No. 17 Zi-Mo (+1), No. 18 Closed Hand (+1), No. 19 Pure Win from Wall (+3, excludes 17 & 18)
    if (!opts.skipWinMethod) {
      if (isClosed && input.winMethod === 'tsumo') {
        fans.push({
          code: 'orama_pure_wall',
          name: 'Pure Win from Wall (Menang dari Dinding Seluruhnya)',
          chinese: '門清自摸',
          fan: 3,
          description: 'Closed hand + Self-Draw (+3 pts, replaces Zi-Mo & Closed Hand).',
        });
      } else {
        if (input.winMethod === 'tsumo') {
          fans.push({
            code: 'orama_zimo',
            name: 'Self-Drawn / Zi-Mo (Menang Sendiri)',
            chinese: '自摸',
            fan: 1,
            description: 'Won by drawing your own tile (+1 pt, pays ×8 non-negative).',
          });
        }
        if (isClosed) {
          fans.push({
            code: 'orama_closed',
            name: 'Closed Hand (Tangan Tertutup)',
            chinese: '門前清',
            fan: 1,
            description: 'No exposed calls before winning (+1 pt).',
          });
        }
      }
    }

    // BAB VII: No. 25 Each Joker (+1) / No. 26 No Joker (+2)
    if (!hasJoker && !opts.skipNoJokerBonus) {
      fans.push({
        code: 'orama_no_joker',
        name: 'No Joker (Tanpa Joker)',
        chinese: '無百搭',
        fan: 2,
        description: 'Winning hand contains zero Joker tiles (+2 pts).',
      });
    } else if (hasJoker && !opts.skipEachJokerBonus) {
      fans.push({
        code: 'orama_each_joker',
        name: jokerCount > 1 ? `Jokers ×${jokerCount} (Setiap Joker)` : 'Joker (Setiap Joker)',
        chinese: '百搭',
        fan: jokerCount,
        description: '+1 pt for each Joker tile held in the winning hand.',
      });
    }

    if (!opts.skipFlowers) {
      appendOramaFlowers(fans, allHandKinds, Boolean(opts.isInstantSpecial));
    }

    const totalPts = fans.reduce((s, f) => s + f.fan, 0);
    if (totalPts < minPointsRequired) return;

    const mult = input.winMethod === 'tsumo' ? 8 : 6;
    candidates.push({
      rulesetId: 'orama-18',
      unitLabel: 'Pts',
      tierLabel:
        input.winMethod === 'tsumo'
          ? 'PB ORAMA 108 · ×8 Zi-Mo'
          : 'PB ORAMA 108 · ×6 HU',
      melds: groups,
      fans,
      totalFan: totalPts,
      cappedFan: totalPts,
      basePoints: totalPts * mult,
    });
  };

  // Special Instant Win A — BAB VII No. 29: 4 Jokers (+10, own turn only, no No. 25)
  if (input.winMethod === 'tsumo' && jokerCount === 4) {
    const fans: FanItem[] = [
      {
        code: 'orama_4_jokers',
        name: '4 Jokers Instant Win (4 Joker)',
        chinese: '四百搭直和',
        fan: 10,
        description: 'All 4 Jokers held on your own turn — instant win (+10 pts, excludes No. 25).',
      },
    ];
    finalizeOrama(
      [{ type: 'special', kinds: [...concealedKinds], exposed: false }],
      fans,
      concealedKinds,
      { isInstantSpecial: true, skipEachJokerBonus: true },
    );
  }

  // Special Instant Win B — BAB VIII No. 34: 8 Flowers Instant Win (+10, own turn only, no 30-33)
  if (input.winMethod === 'tsumo' && flowers.length === 8) {
    const fans: FanItem[] = [
      {
        code: 'orama_8_flowers_instant',
        name: 'All 8 Flowers Instant Win (8 Bunga Lengkap)',
        chinese: '八花直和',
        fan: 10,
        description: 'All 8 Red & Black flowers collected — instant win on own turn (+10 pts).',
      },
    ];
    finalizeOrama(
      [{ type: 'special', kinds: [...concealedKinds], exposed: false }],
      fans,
      concealedKinds,
      { isInstantSpecial: true, skipFlowers: true },
    );
  }

  // Special C — BAB IV No. 14: 13 Pusaka / 13 Orphans (+30 with joker / +40 without joker)
  const is13Orphans =
    jokerCount > 0
      ? isOramaWildcardThirteenOrphans(nonJokerConcealed, jokerCount, exposedCount)
      : isThirteenOrphansHand(concealedKinds, exposedCount);
  if (is13Orphans) {
    const fans: FanItem[] = [
      {
        code: 'orama_13_orphans',
        name: '13 Orphans (13 Pusaka)',
        chinese: '十三么',
        fan: hasJoker ? 30 : 40,
        description: hasJoker ? 'PB ORAMA 13 Orphans with Joker (+30 pts).' : 'PB ORAMA pure 13 Orphans (+40 pts).',
      },
    ];
    finalizeOrama(
      [{ type: 'special', kinds: [...concealedKinds], exposed: false }],
      fans,
      concealedKinds,
    );
  }

  // Special D — BAB IV No. 7: Tujuh Pasangan / Seven Pairs (+10 with joker / +20 without joker)
  // Restriction: No-joker +20 does NOT stack with No. 26 (No Joker +2) or No. 24 (Pair 2/8 +1).
  const is7Pairs =
    jokerCount > 0
      ? isOramaWildcardSevenPairs(nonJokerConcealed, jokerCount, exposedCount)
      : isSevenPairsHand(concealedKinds, exposedCount, false);
  if (is7Pairs) {
    const countsNonJ = buildCounts(nonJokerConcealed);
    let oddCount = 0;
    for (let i = 0; i < countsNonJ.length; i += 1) {
      if (countsNonJ[i]! % 2 === 1) oddCount += 1;
    }
    const canPureJokerPair = jokerCount >= 2 && jokerCount - oddCount >= 2;
    const fans: FanItem[] = [
      {
        code: 'orama_seven_pairs',
        name: 'Seven Pairs (Tujuh Pasangan)',
        chinese: '七對子',
        fan: hasJoker ? 10 : 20,
        description: hasJoker
          ? 'Seven pairs using Joker(s) (+10 pts).'
          : 'Pure Seven Pairs without Joker (+20 pts, excludes No Joker +2 & Pair 2/8).',
      },
    ];
    const { suits, hasHonors } = getSuitStats(nonJokerConcealed);
    if (suits.size === 0 && hasHonors) {
      fans.push({
        code: 'orama_all_honors',
        name: 'All Honors (Semua Angin/Surat)',
        chinese: '字一色',
        fan: hasJoker ? 20 : 30,
        description: 'Only Wind & Dragon tiles (+20/+30 pts).',
      });
    } else if (suits.size === 1 && !hasHonors) {
      fans.push({
        code: 'orama_all_flush',
        name: 'All Flush (Seragam Lengkap)',
        chinese: '清一色',
        fan: hasJoker ? 15 : 25,
        description: 'Single suit only (+15/+25 pts).',
      });
    } else if (suits.size === 1 && hasHonors) {
      fans.push({
        code: 'orama_mixed_flush',
        name: 'Mixed Flush (Setengah Seragam)',
        chinese: '混一色',
        fan: 3,
        description: 'Single suit plus Winds/Dragons (+3 pts).',
      });
    }
    if (nonJokerConcealed.every(isTerminalTile) && nonJokerConcealed.length > 0) {
      fans.push({
        code: 'orama_all_terminals',
        name: 'All Terminals (Semua Terminal)',
        chinese: '清么九',
        fan: hasJoker ? 20 : 30,
        description: 'Only 1 and 9 tiles (+20/+30 pts).',
      });
    } else if (suits.size > 0 && hasHonors && nonJokerConcealed.every(isTerminalOrHonor)) {
      fans.push({
        code: 'orama_mixed_terminals',
        name: 'Mixed Terminals (Campuran Terminal)',
        chinese: '混么九',
        fan: 3,
        description: 'Only 1s, 9s, Winds, and Dragons (+3 pts).',
      });
    }
    if (canPureJokerPair) {
      fans.push({
        code: 'orama_joker_pair',
        name: '2 Jokers as Pair (Pasangan Joker)',
        chinese: '雙百搭眼',
        fan: 10,
        description: '2 Jokers used as a pair (+10 pts, excludes No. 24 & No. 25).',
      });
    }
    finalizeOrama(
      hasJoker
        ? [{ type: 'special', kinds: [...concealedKinds], exposed: false }]
        : buildSevenPairsGroups(concealedKinds),
      fans,
      nonJokerConcealed,
      {
        skipNoJokerBonus: !hasJoker,
        skipEachJokerBonus: canPureJokerPair,
      },
    );
  }

  // Standard 4 Melds + 1 Pair (exact 0-joker OR wildcard 1..4-joker decompositions)
  const decomps: OramaWildcardDecomp[] =
    jokerCount > 0 && jokerKind
      ? findOramaWildcardDecomps(nonJokerConcealed, jokerCount, exposedCount, jokerKind)
      : findStandardDecompositions(concealedKinds, exposedCount, 4).map((d) => ({
          melds: d.melds,
          pair: d.pair,
          isPureJokerPair: false,
          hasPureJokerTrio: false,
        }));

  for (const decomp of decomps) {
    const allGroups: WinningMeldGroup[] = [
      ...input.melds.map<WinningMeldGroup>((m) => ({
        type: m.type === 'chow' ? 'chow' : m.type === 'pong' ? 'pong' : 'kong',
        kinds: m.tiles.map((t) => t.kind),
        exposed: m.type !== 'kong_concealed',
      })),
      ...decomp.melds.map<WinningMeldGroup>((m) => ({
        type: m.type,
        kinds: m.kinds,
        exposed: false,
      })),
      {
        type: 'pair',
        kinds: [decomp.pair, decomp.pair],
        exposed: false,
      },
    ];
    const fourMelds = allGroups.filter((g) => g.type !== 'pair');
    const nonPureJokerMelds = [
      ...input.melds.map<WinningMeldGroup>((m) => ({
        type: m.type === 'chow' ? 'chow' : m.type === 'pong' ? 'pong' : 'kong',
        kinds: m.tiles.map((t) => t.kind),
        exposed: m.type !== 'kong_concealed',
      })),
      ...decomp.melds
        .filter((m) => !m.isPureJokerTrio)
        .map<WinningMeldGroup>((m) => ({ type: m.type, kinds: m.kinds, exposed: false })),
    ];
    const naturalKinds = [
      ...nonPureJokerMelds.flatMap((g) => g.kinds),
      ...(decomp.isPureJokerPair ? [] : [decomp.pair, decomp.pair]),
    ];

    const { chows, pongs } = analyzeFourMelds(fourMelds);
    const { pongs: nonJokerTrioPongs } = analyzeFourMelds(nonPureJokerMelds);
    const { suits, hasHonors } = getSuitStats(naturalKinds);
    const fans: FanItem[] = [];

    const dragonPongs = nonJokerTrioPongs.filter((p) => isDragonTile(p.kind));
    const windPongs = nonJokerTrioPongs.filter((p) => isWindTile(p.kind));
    const quadCount = input.melds.filter(
      (m) => m.type === 'kong_exposed' || m.type === 'kong_concealed' || m.type === 'kong_added',
    ).length;

    let excludeAllTriplets = false;
    let excludeDragons = false;
    let excludeWinds = false;
    let excludeAllFlush = false;
    let excludePair28 = false;
    let excludeEachJoker = false;

    // No. 16: Semua Kuartet / All Quads (+40 / +50, excludes No. 2)
    if (quadCount === 4) {
      fans.push({
        code: 'orama_all_quads',
        name: 'All Quads (Semua Kuartet)',
        chinese: '四槓子',
        fan: hasJoker ? 40 : 50,
        description: 'Four Quads in one hand (+40/+50 pts, excludes All Triplets).',
      });
      excludeAllTriplets = true;
    }

    // No. 15: 9 Pintu / 9 Gates (+30 / +40, excludes No. 8 All Flush)
    if (!hasJoker && isNineGatesHand(concealedKinds, exposedCount)) {
      fans.push({
        code: 'orama_nine_gates',
        name: '9 Gates (9 Pintu)',
        chinese: '九蓮寶燈',
        fan: 40,
        description: 'Pure 1112345678999 + 1 in one suit (+40 pts, excludes All Flush).',
      });
      excludeAllFlush = true;
    }

    // No. 13: Empat Angin Besar (+30 / +40) & No. 12: Empat Angin Kecil (+25 / +35)
    if (windPongs.length === 4) {
      fans.push({
        code: 'orama_big_four_winds',
        name: 'Big 4 Winds (Empat Angin Besar)',
        chinese: '大四喜',
        fan: hasJoker ? 30 : 40,
        description: 'All four Wind triplets/quads (+30/+40 pts, excludes All Triplets & Winds).',
      });
      excludeAllTriplets = true;
      excludeWinds = true;
    } else if (windPongs.length === 3 && !decomp.isPureJokerPair && isWindTile(decomp.pair)) {
      fans.push({
        code: 'orama_small_four_winds',
        name: 'Small 4 Winds (Empat Angin Kecil)',
        chinese: '小四喜',
        fan: hasJoker ? 25 : 35,
        description: 'Three Wind triplets/quads + Wind pair (+25/+35 pts, excludes Winds).',
      });
      excludeWinds = true;
    }

    // No. 9: Tiga Surat Besar (+20 / +30) & No. 6: Tiga Surat Kecil (+3)
    if (dragonPongs.length === 3) {
      fans.push({
        code: 'orama_big_three_dragons',
        name: 'Big 3 Dragons (Tiga Surat Besar)',
        chinese: '大三元',
        fan: hasJoker ? 20 : 30,
        description: 'All three Dragon triplets/quads (+20/+30 pts, excludes Dragon triplets).',
      });
      excludeDragons = true;
    } else if (dragonPongs.length === 2 && !decomp.isPureJokerPair && isDragonTile(decomp.pair)) {
      fans.push({
        code: 'orama_small_three_dragons',
        name: 'Small 3 Dragons (Tiga Surat Kecil)',
        chinese: '小三元',
        fan: 3,
        description: 'Two Dragon triplets/quads + third Dragon pair (+3 pts).',
      });
    }

    // No. 10: Semua Angin/Surat (+20 / +30, excludes No. 2, 20/21, 22/23)
    // No. 11: Semua Terminal (+20 / +30)
    // No. 8: Seragam Lengkap (+15 / +25)
    // No. 3: Setengah Seragam (+3)
    // No. 5: Campuran Terminal (+3)
    if (suits.size === 0 && hasHonors && naturalKinds.length > 0) {
      fans.push({
        code: 'orama_all_honors',
        name: 'All Honors (Semua Angin/Surat)',
        chinese: '字一色',
        fan: hasJoker ? 20 : 30,
        description: 'Exclusively Wind & Dragon tiles (+20/+30 pts, excludes All Triplets & Honor sets).',
      });
      excludeAllTriplets = true;
      excludeDragons = true;
      excludeWinds = true;
    } else if (naturalKinds.length > 0 && naturalKinds.every(isTerminalTile)) {
      fans.push({
        code: 'orama_all_terminals',
        name: 'All Terminals (Semua Terminal)',
        chinese: '清么九',
        fan: hasJoker ? 20 : 30,
        description: 'Exclusively 1 and 9 tiles (+20/+30 pts).',
      });
    } else {
      if (suits.size === 1 && !hasHonors && !excludeAllFlush) {
        fans.push({
          code: 'orama_all_flush',
          name: 'All Flush (Seragam Lengkap)',
          chinese: '清一色',
          fan: hasJoker ? 15 : 25,
          description: 'Single suit only (+15/+25 pts).',
        });
      } else if (suits.size === 1 && hasHonors) {
        fans.push({
          code: 'orama_mixed_flush',
          name: 'Mixed Flush (Setengah Seragam)',
          chinese: '混一色',
          fan: 3,
          description: 'Single suit plus Winds/Dragons (+3 pts).',
        });
      }
      if (suits.size > 0 && hasHonors && naturalKinds.every(isTerminalOrHonor)) {
        fans.push({
          code: 'orama_mixed_terminals',
          name: 'Mixed Terminals (Campuran Terminal)',
          chinese: '混么九',
          fan: 3,
          description: 'Only 1s, 9s, Winds, and Dragons (+3 pts).',
        });
      }
    }

    // No. 1: 4 Deret Urut (+2) — PDF note: NO seat/round wind and NO dragons!
    const pairIsForbiddenForAllSeq =
      !decomp.isPureJokerPair &&
      (isDragonTile(decomp.pair) ||
        decomp.pair === input.seatWind ||
        decomp.pair === input.prevalentWind);
    if (chows.length === 4 && !pairIsForbiddenForAllSeq && !naturalKinds.some(isDragonTile)) {
      fans.push({
        code: 'orama_all_seq',
        name: 'All Sequences (4 Deret Urut)',
        chinese: '平胡',
        fan: 2,
        description: '4 sequences with no seat/round wind and no dragons (+2 pts).',
      });
    } else if (pongs.length === 4 && !excludeAllTriplets) {
      // No. 2: 4 Trio (+3)
      fans.push({
        code: 'orama_all_triplets',
        name: 'All Triplets (4 Trio)',
        chinese: '對對糊',
        fan: 3,
        description: 'Four triplets or quads (+3 pts).',
      });
    }

    // No. 4: Urutan Lengkap / Pure Sequence 1-9 (+3)
    if (hasPureStraight(chows)) {
      fans.push({
        code: 'orama_pure_seq',
        name: 'Pure Sequence 1–9 (Urutan Lengkap)',
        chinese: '一條龍',
        fan: 3,
        description: '1-2-3, 4-5-6, 7-8-9 in one suit (+3 pts).',
      });
    }

    // BAB VI: No. 20 Red Dragon (+2), No. 21 White/Green Dragon (+1)
    if (!excludeDragons) {
      for (const dp of dragonPongs) {
        if (dp.kind === 'C') {
          fans.push({
            code: 'orama_red_dragon',
            name: 'Red Dragon Triplet/Quad (Surat Merah)',
            chinese: '紅中',
            fan: 2,
            description: 'Red Dragon triplet or quad (+2 pts).',
          });
        } else {
          const label = dp.kind === 'F' ? 'Green Dragon (Surat Hijau)' : 'White Dragon (Surat Putih)';
          fans.push({
            code: `orama_dragon_${dp.kind}`,
            name: label,
            chinese: dp.kind === 'F' ? '發財' : '白板',
            fan: 1,
            description: `${label} triplet or quad (+1 pt).`,
          });
        }
      }
    }

    // BAB VI: No. 22 Round Wind (+1) & No. 23 Seat Wind (+1, stacks with No. 22!)
    if (!excludeWinds) {
      for (const wp of windPongs) {
        if (wp.kind === input.prevalentWind) {
          fans.push({
            code: 'orama_round_wind',
            name: `Round Wind ${WIND_LABELS[input.prevalentWind].en} (Angin Meja)`,
            chinese: '圈風',
            fan: 1,
            description: 'Prevalent round wind triplet/quad (+1 pt).',
          });
        }
        if (wp.kind === input.seatWind) {
          fans.push({
            code: 'orama_seat_wind',
            name: `Seat Wind ${WIND_LABELS[input.seatWind].en} (Angin Duduk)`,
            chinese: '門風',
            fan: 1,
            description: 'Seat wind triplet/quad (+1 pt, stacks with Round Wind).',
          });
        }
      }
    }

    // BAB VII: No. 27 Pasangan Joker (+10, excludes No. 24 & No. 25)
    // BAB VII: No. 28 Trio Joker (+20, excludes No. 25)
    if (decomp.isPureJokerPair) {
      fans.push({
        code: 'orama_joker_pair',
        name: '2 Jokers as Pair (Pasangan Joker)',
        chinese: '雙百搭眼',
        fan: 10,
        description: '2 Jokers form the pair (+10 pts, excludes No. 24 & No. 25).',
      });
      excludePair28 = true;
      excludeEachJoker = true;
    }
    if (decomp.hasPureJokerTrio) {
      fans.push({
        code: 'orama_joker_trio',
        name: '3 Jokers as Triplet (Trio Joker)',
        chinese: '三百搭刻',
        fan: 20,
        description: '3 Jokers form a triplet (+20 pts, excludes No. 25).',
      });
      excludeEachJoker = true;
    }

    // BAB VI: No. 24 Pasangan Angka 2 atau 8 (+1)
    if (!excludePair28 && !decomp.isPureJokerPair) {
      const pairRank = getTileRank(decomp.pair);
      if (pairRank === 2 || pairRank === 8) {
        fans.push({
          code: 'orama_pair_2_or_8',
          name: `Pair of ${pairRank}s (Pasangan Angka 2/8)`,
          chinese: pairRank === 2 ? '二眼' : '八眼',
          fan: 1,
          description: 'Pair of 2s or 8s in any suit (+1 pt).',
        });
      }
    }

    finalizeOrama(allGroups, fans, naturalKinds, {
      skipEachJokerBonus: excludeEachJoker,
    });
  }

  return candidates.sort((a, b) => b.totalFan - a.totalFan)[0] ?? null;
}

// ============================================================================
// 6. Singapore & Malaysia Mahjong (sg-my · 星馬麻將 · 1–5 Tai + Animals · Shooter Pays)
// ============================================================================

function getSgMyBasePoints(cappedTai: number): number {
  if (cappedTai <= 1) return 20;
  if (cappedTai === 2) return 40;
  if (cappedTai === 3) return 80;
  if (cappedTai === 4) return 160;
  return 320; // 5-Tai Max Limit (滿台)
}

function evaluateSGMY(
  concealedKinds: readonly TileKind[],
  input: EvaluateWinInput,
): WinEvaluation | null {
  const candidates: WinEvaluation[] = [];
  const exposedCount = input.melds.length;
  const isClosed = !input.melds.some((m) => m.type !== 'kong_concealed');
  const animals = input.bonusTiles ?? [];
  const flowers = input.flowers ?? [];

  const appendAnimalsAndSituational = (fans: FanItem[]) => {
    if (animals.length === 4) {
      fans.push({
        code: 'sg_all_animals',
        name: 'All 4 Animals (Full Zoo)',
        chinese: '四獸齊全',
        fan: 5,
        description: 'Collected Cat, Mouse, Rooster & Centipede — Instant Max Tai!',
      });
    } else if (animals.length > 0) {
      fans.push({
        code: 'sg_animals',
        name: `Animal Bonus ×${animals.length}`,
        chinese: '動物台',
        fan: animals.length,
        description: 'Each SG/MY Animal tile awards +1 Tai (predator pairs also trigger Instant Bite cash!).',
      });
    }

    appendClassicFlowers(fans, flowers, input.seatWind, {
      codePrefix: 'sg_',
      allEightFan: 5,
      unitLabel: 'Tai',
    });

    if (isClosed && input.winMethod === 'tsumo') {
      fans.push({
        code: 'sg_concealed_tsumo',
        name: 'Concealed Self-Draw',
        chinese: '門清自摸',
        fan: 1,
        description: 'Self-drew winning tile with no exposed calls.',
      });
    }
    if (input.winMethod === 'tsumo' && input.isReplacementDraw) {
      fans.push({
        code: 'sg_kong_bloom',
        name: 'Win on Kong / Animal Replacement',
        chinese: '槓上開花',
        fan: 1,
        description: 'Won on a replacement tile draw.',
      });
    }
    if (input.winMethod === 'robbing_kong') {
      fans.push({
        code: 'sg_rob_kong',
        name: 'Robbing the Kong',
        chinese: '搶槓',
        fan: 1,
        description: 'Won by robbing an Added Kong.',
      });
    }
    if (input.isLastTile) {
      fans.push({
        code: 'sg_last_tile',
        name: 'Last Tile of Wall',
        chinese: '海底撈月',
        fan: 1,
        description: 'Won on the final wall tile.',
      });
    }
  };

  const pushCandidate = (groups: WinningMeldGroup[], fans: FanItem[]) => {
    const totalTai = fans.reduce((s, f) => s + f.fan, 0);
    if (totalTai < 1) return; // SG/MY requires >= 1 Tai
    const cappedTai = Math.min(5, totalTai);
    candidates.push({
      rulesetId: 'sg-my',
      unitLabel: 'Tai',
      tierLabel: cappedTai >= 5 ? '5-Tai Limit · 滿台' : `${cappedTai} Tai`,
      melds: groups,
      fans,
      totalFan: totalTai,
      cappedFan: cappedTai,
      basePoints: getSgMyBasePoints(cappedTai),
    });
  };

  if (isThirteenOrphansHand(concealedKinds, exposedCount)) {
    pushCandidate(
      [{ type: 'special', kinds: [...concealedKinds], exposed: false }],
      [{ code: 'sg_13_orphans', name: 'Thirteen Orphans', chinese: '十三么', fan: 5, description: 'Instant 5-Tai Limit Hand.' }],
    );
  }

  if (isSevenPairsHand(concealedKinds, exposedCount, false)) {
    const fans: FanItem[] = [
      { code: 'sg_seven_pairs', name: 'Seven Pairs', chinese: '七對子', fan: 5, description: 'Closed Seven Pairs (5-Tai Limit).' },
    ];
    pushCandidate(buildSevenPairsGroups(concealedKinds), fans);
  }

  const decomps = findStandardDecompositions(concealedKinds, exposedCount, 4);
  for (const decomp of decomps) {
    const allGroups = getAllGroups(decomp, input.melds);
    const fourMelds = allGroups.filter((g) => g.type !== 'pair');
    const allKinds = allGroups.flatMap((g) => g.kinds);
    const { chows, pongs } = analyzeFourMelds(fourMelds);
    const { suits, hasHonors } = getSuitStats(allKinds);
    const fans: FanItem[] = [];

    const dragonPongs = pongs.filter((p) => isDragonTile(p.kind));
    const windPongs = pongs.filter((p) => isWindTile(p.kind));

    if (windPongs.length === 4) {
      fans.push({ code: 'sg_big_4_winds', name: 'Big Four Winds', chinese: '大四喜', fan: 5, description: 'All four Wind triplets.' });
    } else if (windPongs.length === 3 && isWindTile(decomp.pair)) {
      fans.push({ code: 'sg_small_4_winds', name: 'Small Four Winds', chinese: '小四喜', fan: 4, description: 'Three Wind triplets + Wind pair.' });
    } else {
      for (const wp of windPongs) {
        if (wp.kind === input.seatWind) {
          fans.push({ code: 'sg_seat_wind', name: `Seat Wind (${WIND_LABELS[input.seatWind].en})`, chinese: '門風', fan: 1, description: 'Seat wind triplet.' });
        }
        if (wp.kind === input.prevalentWind) {
          fans.push({ code: 'sg_round_wind', name: `Round Wind (${WIND_LABELS[input.prevalentWind].en})`, chinese: '圈風', fan: 1, description: 'Round wind triplet.' });
        }
      }
    }

    if (dragonPongs.length === 3) {
      fans.push({ code: 'sg_big_3_dragons', name: 'Big Three Dragons', chinese: '大三元', fan: 5, description: 'All three Dragon triplets.' });
    } else if (dragonPongs.length === 2 && isDragonTile(decomp.pair)) {
      fans.push({ code: 'sg_small_3_dragons', name: 'Small Three Dragons', chinese: '小三元', fan: 3, description: 'Two Dragon triplets + Dragon pair.' });
    } else {
      for (const dp of dragonPongs) {
        const label = dp.kind === 'C' ? 'Red Dragon' : dp.kind === 'F' ? 'Green Dragon' : 'White Dragon';
        fans.push({ code: `sg_dragon_${dp.kind}`, name: `${label} Triplet`, chinese: '箭刻', fan: 1, description: `${label} triplet.` });
      }
    }

    if (suits.size === 0 && hasHonors) {
      fans.push({ code: 'sg_all_honors', name: 'All Honors', chinese: '字一色', fan: 5, description: 'Only Winds & Dragons.' });
    } else if (suits.size === 1 && !hasHonors) {
      fans.push({ code: 'sg_full_flush', name: 'Full Flush', chinese: '清一色', fan: 4, description: 'Single numbered suit only.' });
    } else if (suits.size === 1 && hasHonors) {
      fans.push({ code: 'sg_half_flush', name: 'Half Flush', chinese: '混一色', fan: 2, description: 'Single numbered suit plus Honors.' });
    }

    if (chows.length === 4 && !hasHonors) {
      const sgWaits = analyzeWaitFlags(decomp, input.winningTile.kind);
      if (animals.length === 0 && flowers.length === 0 && sgWaits.canRyanmen) {
        fans.push({ code: 'sg_pure_ping_hu', name: 'Pure Ping Hu (No Flowers/Animals)', chinese: '大平胡', fan: 4, description: 'All sequences, two-sided wait, no honors, flowers & animals (4 Tai!).' });
      } else {
        fans.push({ code: 'sg_ping_hu', name: 'Ping Hu (All Chows)', chinese: '平胡', fan: 1, description: 'All four melds are sequences with no honors.' });
      }
    } else if (pongs.length === 4) {
      fans.push({ code: 'sg_pong_pong_hu', name: 'Pong Pong Hu (All Triplets)', chinese: '碰碰胡', fan: 2, description: 'All four melds are triplets or Kongs.' });
    }

    appendAnimalsAndSituational(fans);
    pushCandidate(allGroups, fans);
  }

  return candidates.sort((a, b) => b.cappedFan - a.cappedFan || b.totalFan - a.totalFan)[0] ?? null;
}

// ============================================================================
// 7. Taiwanese 16-Tile Mahjong (tw-16 · 台灣16張 · 5 Melds + 1 Pair)
// ============================================================================

function evaluateTW16(
  concealedKinds: readonly TileKind[],
  input: EvaluateWinInput,
): WinEvaluation | null {
  const candidates: WinEvaluation[] = [];
  const exposedCount = input.melds.length;
  const isClosed = !input.melds.some((m) => m.type !== 'kong_concealed');

  const decomps = findStandardDecompositions(concealedKinds, exposedCount, 5);
  for (const decomp of decomps) {
    const allGroups = getAllGroups(decomp, input.melds);
    const fiveMelds = allGroups.filter((g) => g.type !== 'pair');
    const allKinds = allGroups.flatMap((g) => g.kinds);
    const { chows, pongs } = analyzeFourMelds(fiveMelds);
    const { suits, hasHonors } = getSuitStats(allKinds);
    const fans: FanItem[] = [];

    if (input.seatWind === 'E') {
      const streak = Math.max(0, input.honbaCount ?? 0);
      if (streak > 0) {
        fans.push({
          code: 'tw_dealer_streak',
          name: `Dealer Streak (連${streak}拉${streak})`,
          chinese: `莊家連${streak}拉${streak}`,
          fan: 2 * streak + 1,
          description: `East Dealer repeat bonus (2×${streak} + 1 = ${2 * streak + 1} Tai).`,
        });
      } else {
        fans.push({ code: 'tw_dealer', name: 'Dealer (Banker)', chinese: '莊家', fan: 1, description: 'East Dealer bonus (+1 Tai).' });
      }
    }

    if (isClosed && input.winMethod === 'tsumo') {
      fans.push({ code: 'tw_menqing_yimosan', name: 'Concealed Self-Draw (1-Draw-3)', chinese: '門清一摸三', fan: 3, description: 'Closed hand + Self-Draw bonus (+3 Tai).' });
    } else {
      if (isClosed) {
        fans.push({ code: 'tw_concealed', name: 'Concealed Hand', chinese: '門清', fan: 1, description: 'No exposed melds.' });
      }
      if (input.winMethod === 'tsumo') {
        fans.push({ code: 'tw_tsumo', name: 'Self-Draw', chinese: '自摸', fan: 1, description: 'Won by self-draw.' });
      }
    }

    const dragonPongs = pongs.filter((p) => isDragonTile(p.kind));
    const windPongs = pongs.filter((p) => isWindTile(p.kind));
    const concealedPongs = countConcealedPongs(decomp, input.melds, input.winMethod, input.winningTile.kind);

    if (windPongs.length === 4) {
      fans.push({ code: 'tw_big_4_winds', name: 'Big Four Winds', chinese: '大四喜', fan: 16, description: 'All four Wind triplets.' });
    } else if (windPongs.length === 3 && isWindTile(decomp.pair)) {
      fans.push({ code: 'tw_small_4_winds', name: 'Small Four Winds', chinese: '小四喜', fan: 8, description: 'Three Wind triplets + Wind pair.' });
    } else {
      for (const wp of windPongs) {
        if (wp.kind === input.seatWind) {
          fans.push({ code: 'tw_seat_wind', name: `Seat Wind (${WIND_LABELS[input.seatWind].en})`, chinese: '門風', fan: 1, description: 'Seat wind triplet.' });
        }
        if (wp.kind === input.prevalentWind) {
          fans.push({ code: 'tw_round_wind', name: `Round Wind (${WIND_LABELS[input.prevalentWind].en})`, chinese: '圈風', fan: 1, description: 'Round wind triplet.' });
        }
      }
    }

    if (dragonPongs.length === 3) {
      fans.push({ code: 'tw_big_3_dragons', name: 'Big Three Dragons', chinese: '大三元', fan: 8, description: 'All three Dragon triplets.' });
    } else if (dragonPongs.length === 2 && isDragonTile(decomp.pair)) {
      fans.push({ code: 'tw_small_3_dragons', name: 'Small Three Dragons', chinese: '小三元', fan: 4, description: 'Two Dragon triplets + Dragon pair.' });
    } else {
      for (const dp of dragonPongs) {
        const label = dp.kind === 'C' ? 'Red Dragon' : dp.kind === 'F' ? 'Green Dragon' : 'White Dragon';
        fans.push({ code: `tw_dragon_${dp.kind}`, name: `${label} Triplet`, chinese: '三元牌', fan: 1, description: `${label} triplet.` });
      }
    }

    if (suits.size === 0 && hasHonors) {
      fans.push({ code: 'tw_all_honors', name: 'All Honors', chinese: '字一色', fan: 16, description: 'Only Wind & Dragon tiles.' });
    } else if (suits.size === 1 && !hasHonors) {
      fans.push({ code: 'tw_full_flush', name: 'Full Flush', chinese: '清一色', fan: 8, description: 'All 17 tiles in a single suit.' });
    } else if (suits.size === 1 && hasHonors) {
      fans.push({ code: 'tw_half_flush', name: 'Half Flush', chinese: '湊一色', fan: 4, description: 'Single numbered suit plus Honors.' });
    }

    if (
      chows.length === 5 &&
      !hasHonors &&
      input.winMethod !== 'tsumo' &&
      analyzeWaitFlags(decomp, input.winningTile.kind).canRyanmen
    ) {
      fans.push({ code: 'tw_ping_hu', name: 'All Chows (Ping Hu)', chinese: '平胡', fan: 2, description: 'All five melds are sequences, no honors, two-sided wait.' });
    } else if (pongs.length === 5) {
      fans.push({ code: 'tw_all_pongs', name: 'All Triplets', chinese: '碰碰胡', fan: 4, description: 'All five melds are triplets or Kongs.' });
    }

    if (concealedPongs === 5) {
      fans.push({ code: 'tw_five_concealed', name: 'Five Concealed Triplets', chinese: '五暗刻', fan: 8, description: 'Five concealed triplets.' });
    } else if (concealedPongs === 4) {
      fans.push({ code: 'tw_four_concealed', name: 'Four Concealed Triplets', chinese: '四暗刻', fan: 5, description: 'Four concealed triplets.' });
    } else if (concealedPongs === 3) {
      fans.push({ code: 'tw_three_concealed', name: 'Three Concealed Triplets', chinese: '三暗刻', fan: 2, description: 'Three concealed triplets.' });
    }

    if (input.melds.filter((m) => m.type !== 'kong_concealed').length === 5 && input.winMethod !== 'tsumo') {
      fans.push({ code: 'tw_all_exposed', name: 'All Melded Hand', chinese: '全求人', fan: 2, description: 'All five melds exposed and won on discard.' });
    }

    if (input.winMethod === 'tsumo' && input.isReplacementDraw) {
      fans.push({ code: 'tw_kong_bloom', name: 'Kong Bloom', chinese: '槓上開花', fan: 1, description: 'Won on Kong replacement draw.' });
    }
    if (input.winMethod === 'robbing_kong') {
      fans.push({ code: 'tw_rob_kong', name: 'Robbing the Kong', chinese: '搶槓', fan: 1, description: 'Won by robbing an Added Kong.' });
    }
    if (input.isLastTile && input.winMethod === 'tsumo') {
      fans.push({ code: 'tw_last_tile', name: 'Last Tile Win', chinese: '海底撈月', fan: 1, description: 'Self-drew the final tile of the wall.' });
    }

    appendClassicFlowers(fans, input.flowers, input.seatWind, {
      codePrefix: 'tw_',
      allEightFan: 8,
      unitLabel: 'Tai',
    });

    if (fans.length === 0) {
      fans.push({ code: 'tw_base_win', name: 'Base Win (Di)', chinese: '底胡', fan: 0, description: 'Standard 16-tile completion (base 30 pts).' });
    }

    const totalTai = fans.reduce((s, f) => s + f.fan, 0);
    candidates.push({
      rulesetId: 'tw-16',
      unitLabel: 'Tai',
      tierLabel: totalTai >= 8 ? 'Big Taiwan Limit' : `${totalTai} Tai + Base`,
      melds: allGroups,
      fans,
      totalFan: totalTai,
      cappedFan: totalTai,
      basePoints: 30 + totalTai * 10,
    });
  }

  return candidates.sort((a, b) => b.totalFan - a.totalFan)[0] ?? null;
}

// ============================================================================
// Main Dispatcher
// ============================================================================

export function evaluateWinningHand(input: EvaluateWinInput): WinEvaluation | null {
  const rulesetId = input.rulesetId ?? 'hk-136-v1';
  const concealedKinds = input.concealed.map((t) => t.kind);
  if (!input.winningTileInConcealed) {
    concealedKinds.push(input.winningTile.kind);
  }

  if (rulesetId === 'hk-new18') {
    return evaluateHKNew18(concealedKinds, input);
  }
  if (rulesetId === 'sg-my') {
    return evaluateSGMY(concealedKinds, input);
  }
  if (rulesetId === 'tw-16') {
    return evaluateTW16(concealedKinds, input);
  }
  if (rulesetId === 'riichi') {
    return evaluateRiichi(concealedKinds, input);
  }
  if (rulesetId === 'mcr') {
    return evaluateMCR(concealedKinds, input);
  }
  if (rulesetId === 'orama-18') {
    return evaluateOrama(concealedKinds, input);
  }

  // Default: HK Classic 136-tile v1 (including iconic Thirteen Orphans limit hand!)
  if (isThirteenOrphansHand(concealedKinds, input.melds.length)) {
    const fans: FanItem[] = [
      {
        code: 'thirteen_orphans',
        name: 'Thirteen Orphans',
        chinese: '十三么',
        fan: 10,
        description: 'All 13 terminal & honor tiles plus a duplicate.',
      },
    ];
    return {
      rulesetId: 'hk-136-v1',
      unitLabel: 'Fan',
      tierLabel: 'Limit Hand · 滿糊',
      melds: [{ type: 'special', kinds: [...concealedKinds], exposed: false }],
      fans,
      totalFan: 10,
      cappedFan: 10,
      basePoints: getBasePointsForFan(10),
    };
  }

  const decomps = findStandardDecompositions(concealedKinds, input.melds.length);
  if (decomps.length === 0) return null;

  let best: WinEvaluation | null = null;
  for (const decomp of decomps) {
    const scored = scoreHKClassicDecomp(decomp, input);
    if (!best || scored.totalFan > best.totalFan) {
      best = scored;
    }
  }
  return best;
}
