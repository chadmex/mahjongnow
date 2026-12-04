import {
  ALL_TILE_KINDS,
  TILE_KIND_INDEX,
  WIND_LABELS,
  getTileSuit,
  isDragonTile,
  isHonorTile,
  isSuitTile,
  makeSuitKind,
} from './tiles.js';
import type {
  FanItem,
  Meld,
  SeatIndex,
  Suit,
  TileInstance,
  TileKind,
  WindCode,
  WinningMeldGroup,
} from './types.js';

export interface WinEvaluation {
  melds: WinningMeldGroup[];
  fans: FanItem[];
  totalFan: number;
  cappedFan: number;
  basePoints: number;
}

export interface EvaluateWinInput {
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
): ConcealedDecomp[] {
  const neededMelds = 4 - exposedMeldCount;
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
): boolean {
  return findStandardDecompositions(concealedKinds, exposedMeldCount).length > 0;
}

/**
 * Computes all tile kinds that would complete a 4-meld + 1-pair win for a 13-tile-equivalent hand (Tenpai / 叫糊).
 * Operates strictly on a player's own concealed tiles and melds.
 */
export function getWaitingTiles(
  concealed: readonly TileInstance[],
  exposedMeldCount: number,
): TileKind[] {
  const expectedCount = (4 - exposedMeldCount) * 3 + 1;
  if (concealed.length !== expectedCount) return [];

  const baseKinds = concealed.map((t) => t.kind);
  const waits: TileKind[] = [];
  for (const candidate of ALL_TILE_KINDS) {
    if (isStandardWinningHand([...baseKinds, candidate], exposedMeldCount)) {
      waits.push(candidate);
    }
  }
  return waits;
}

export function getBasePointsForFan(cappedFan: number): number {
  if (cappedFan <= 0) return 8;
  if (cappedFan === 1) return 16;
  if (cappedFan === 2) return 32;
  if (cappedFan === 3) return 64;
  if (cappedFan <= 5) return 128;
  if (cappedFan <= 7) return 192;
  if (cappedFan <= 9) return 256;
  return 384;
}

export function calculateScoreDeltas(
  winner: SeatIndex,
  winMethod: 'tsumo' | 'ron' | 'robbing_kong',
  fromSeat: SeatIndex | null,
  basePoints: number,
): Record<SeatIndex, number> {
  const deltas: Record<SeatIndex, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
  if (winMethod === 'tsumo') {
    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      if (s === winner) {
        deltas[s] = basePoints * 3;
      } else {
        deltas[s] = -basePoints;
      }
    }
  } else if (fromSeat !== null) {
    const payment = basePoints * 2;
    deltas[winner] = payment;
    deltas[fromSeat] = -payment;
  }
  return deltas;
}

function scoreDecomposition(
  decomp: ConcealedDecomp,
  input: EvaluateWinInput,
): WinEvaluation {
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
  const allKinds = allGroups.flatMap((g) => g.kinds);

  const fans: FanItem[] = [];

  // 1. Self-Draw
  if (input.winMethod === 'tsumo') {
    fans.push({
      code: 'tsumo',
      name: 'Self-Draw',
      chinese: '自摸',
      fan: 1,
      description: 'Won by drawing the winning tile yourself.',
    });
  }

  // 2. Concealed Hand (no exposed melds; concealed Kong allowed)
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

  // 3. Dragon Pongs/Kongs
  for (const m of fourMelds) {
    if (m.type === 'pong' || m.type === 'kong') {
      const k = m.kinds[0]!;
      if (isDragonTile(k)) {
        const label = k === 'C' ? 'Red Dragon' : k === 'F' ? 'Green Dragon' : 'White Dragon';
        const zh = k === 'C' ? '紅中' : k === 'F' ? '發財' : '白板';
        fans.push({
          code: `dragon_${k}`,
          name: `${label} ${m.type === 'kong' ? 'Kong' : 'Pong'}`,
          chinese: zh,
          fan: 1,
          description: `Meld of three or four ${label} tiles.`,
        });
      }
    }
  }

  // 4. Seat Wind & Prevalent Wind Pongs/Kongs
  for (const m of fourMelds) {
    if (m.type === 'pong' || m.type === 'kong') {
      const k = m.kinds[0]!;
      if (k === input.seatWind) {
        fans.push({
          code: 'seat_wind',
          name: `Seat Wind (${WIND_LABELS[input.seatWind].en})`,
          chinese: '門風',
          fan: 1,
          description: `Meld matching your own seat wind (${WIND_LABELS[input.seatWind].en}).`,
        });
      }
      if (k === input.prevalentWind) {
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

  // 5. All Chows vs All Pongs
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
  } else if (allPongs) {
    fans.push({
      code: 'all_pongs',
      name: 'All Pongs',
      chinese: '對對糊',
      fan: 3,
      description: 'All four melds are Pongs or Kongs.',
    });
  }

  // 6. Suit Purity: All Honors, Pure One Suit, Mixed One Suit
  const suitsPresent = new Set<Suit>();
  let hasHonors = false;
  for (const k of allKinds) {
    const suit = getTileSuit(k);
    if (suit) {
      suitsPresent.add(suit);
    } else if (isHonorTile(k)) {
      hasHonors = true;
    }
  }

  if (suitsPresent.size === 0 && hasHonors) {
    fans.push({
      code: 'all_honors',
      name: 'All Honors',
      chinese: '字一色',
      fan: 10,
      description: 'Hand consists exclusively of Wind and Dragon tiles.',
    });
  } else if (suitsPresent.size === 1 && !hasHonors) {
    fans.push({
      code: 'pure_one_suit',
      name: 'Pure One Suit',
      chinese: '清一色',
      fan: 7,
      description: 'All tiles belong to a single numbered suit with no honors.',
    });
  } else if (suitsPresent.size === 1 && hasHonors) {
    fans.push({
      code: 'mixed_one_suit',
      name: 'Mixed One Suit',
      chinese: '混一色',
      fan: 3,
      description: 'Tiles consist of a single numbered suit plus Honor tiles.',
    });
  }

  // 7. Situational Fans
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

  if (input.isLastTile) {
    fans.push({
      code: 'last_tile',
      name: 'Last Tile Win',
      chinese: '海底撈月',
      fan: 1,
      description: 'Won on the very last tile of the wall.',
    });
  }

  // 0-Fan Chicken Hand descriptor so the UI always explains why a 0-fan hand qualifies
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
  const basePoints = getBasePointsForFan(cappedFan);

  return {
    melds: allGroups,
    fans,
    totalFan,
    cappedFan,
    basePoints,
  };
}

export function evaluateWinningHand(input: EvaluateWinInput): WinEvaluation | null {
  const concealedKinds = input.concealed.map((t) => t.kind);
  if (!input.winningTileInConcealed) {
    concealedKinds.push(input.winningTile.kind);
  }

  const decomps = findStandardDecompositions(concealedKinds, input.melds.length);
  if (decomps.length === 0) return null;

  let best: WinEvaluation | null = null;
  for (const decomp of decomps) {
    const scored = scoreDecomposition(decomp, input);
    if (!best || scored.totalFan > best.totalFan) {
      best = scored;
    }
  }
  return best;
}
