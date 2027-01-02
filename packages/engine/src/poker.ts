/**
 * Authentic 4-Seat No-Limit Texas Hold'em Poker Engine for MahjongNOW VR Poker Parlor.
 * Pure, deterministic-capable TypeScript state machine with exact 7-card hand evaluation,
 * multi-way side-pot resolution, strict chip conservation, and Kowloon parlor AI personalities.
 */

export type PokerSuit = 'S' | 'H' | 'D' | 'C';
/** Rank 2..14 where 11=J, 12=Q, 13=K, 14=A */
export type PokerRank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface PokerCard {
  id: string;
  rank: PokerRank;
  suit: PokerSuit;
}

export type PokerSeatIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type PokerStreet = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
export type PokerActionKind = 'fold' | 'check' | 'call' | 'raise';

export interface PokerAction {
  kind: PokerActionKind;
  /** Target street commitment (raise-to amount) when kind === 'raise' */
  amount?: number;
}

export type PokerHandCategory = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface EvaluatedPokerHand {
  category: PokerHandCategory;
  /** Strictly comparable packed score across all 5-card hands */
  score: number;
  categoryName: string;
  detailLabel: string;
  bestCards: PokerCard[];
  kickers: number[];
}

export type BotPersonality = 'shark' | 'maniac' | 'calling_station';

export interface PokerPlayerState {
  seat: PokerSeatIndex;
  name: string;
  isBot: boolean;
  personality?: BotPersonality;
  chips: number;
  holeCards: PokerCard[];
  /** Number of face-down hole cards when holeCards is masked for non-viewers */
  holeCardCount?: number;
  streetBet: number;
  totalCommitted: number;
  folded: boolean;
  allIn: boolean;
  actedThisStreet: boolean;
  lastActionLabel: string | null;
  banter: string | null;
}

export interface PokerWinnerInfo {
  seat: PokerSeatIndex;
  amount: number;
  handLabel: string;
  bestCardIds: string[];
}

export interface PokerPotInfo {
  name: string;
  amount: number;
  eligibleSeats: PokerSeatIndex[];
  winnerSeats: PokerSeatIndex[];
  isSplit: boolean;
}

export interface PokerLivePot {
  name: string;
  amount: number;
  eligibleSeats: PokerSeatIndex[];
}

export interface PokerActionLogEntry {
  id: number;
  text: string;
  street: PokerStreet;
}

export interface LivePlayerReadout {
  label: string;
  strengthPct: number;
  draws: string[];
  potOdds: {
    callAmount: number;
    potOddsPct: number;
    ratioLabel: string;
  } | null;
}

export interface PokerTableState {
  handNumber: number;
  startingChips: number;
  smallBlind: number;
  bigBlind: number;
  dealerSeat: PokerSeatIndex;
  smallBlindSeat: PokerSeatIndex;
  bigBlindSeat: PokerSeatIndex;
  street: PokerStreet;
  isAllInRunout: boolean;
  isBombPot?: boolean;
  deck: PokerCard[];
  community: PokerCard[];
  secondBoard?: PokerCard[];
  players: PokerPlayerState[];
  pot: number;
  pots: PokerPotInfo[];
  currentBet: number;
  minRaiseDelta: number;
  actionSeat: PokerSeatIndex | null;
  winners: PokerWinnerInfo[];
  actionLog: PokerActionLogEntry[];
  statusLine: string;
  lastEvent: {
    id: number;
    kind: 'deal' | 'flop' | 'turn' | 'river' | 'bet' | 'all_in' | 'fold' | 'check' | 'showdown';
    seat: PokerSeatIndex | null;
    amount?: number;
  };
}

export interface LegalPokerActions {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  callAmount: number;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
  isAllInCall: boolean;
}

export const SUIT_LIST: readonly PokerSuit[] = ['S', 'H', 'D', 'C'] as const;
export const RANK_LIST: readonly PokerRank[] = [
  2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14,
] as const;

export const SUIT_SYMBOLS: Record<PokerSuit, string> = {
  S: '♠',
  H: '♥',
  D: '♦',
  C: '♣',
};

export function formatRankShort(rank: number): string {
  if (rank === 14) return 'A';
  if (rank === 13) return 'K';
  if (rank === 12) return 'Q';
  if (rank === 11) return 'J';
  return String(rank);
}

export function formatRankPlural(rank: number): string {
  if (rank === 14) return 'Aces';
  if (rank === 13) return 'Kings';
  if (rank === 12) return 'Queens';
  if (rank === 11) return 'Jacks';
  if (rank === 10) return 'Tens';
  if (rank === 6) return 'Sixes';
  const words: Record<number, string> = {
    2: 'Twos',
    3: 'Threes',
    4: 'Fours',
    5: 'Fives',
    7: 'Sevens',
    8: 'Eights',
    9: 'Nines',
  };
  return words[rank] ?? `${rank}s`;
}

export function formatRankSingular(rank: number): string {
  if (rank === 14) return 'Ace';
  if (rank === 13) return 'King';
  if (rank === 12) return 'Queen';
  if (rank === 11) return 'Jack';
  return String(rank);
}

export function formatCardLabel(card: PokerCard): string {
  return `${formatRankShort(card.rank)}${SUIT_SYMBOLS[card.suit]}`;
}

export function createStandardDeck(): PokerCard[] {
  const deck: PokerCard[] = [];
  for (const suit of SUIT_LIST) {
    for (const rank of RANK_LIST) {
      deck.push({ id: `${formatRankShort(rank)}${suit}`, rank, suit });
    }
  }
  return deck;
}

/** Deterministic PRNG helper (Mulberry32) for reproducible tests & clean shuffles */
export function makeSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleDeck(deck: readonly PokerCard[], rng: () => number = Math.random): PokerCard[] {
  const out = [...deck];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

// ============================================================================
// Exact 5/6/7-Card Texas Hold'em Hand Evaluator
// ============================================================================

const CATEGORY_NAMES: Record<PokerHandCategory, string> = {
  0: 'High Card',
  1: 'One Pair',
  2: 'Two Pair',
  3: 'Three of a Kind',
  4: 'Straight',
  5: 'Flush',
  6: 'Full House',
  7: 'Four of a Kind',
  8: 'Straight Flush',
  9: 'Royal Flush',
};

function packScore(category: PokerHandCategory, kickers: readonly number[]): number {
  let s = category;
  for (let i = 0; i < 5; i += 1) {
    s = s * 15 + (kickers[i] ?? 0);
  }
  return s;
}

export function evaluateFiveCards(cards: readonly PokerCard[]): EvaluatedPokerHand {
  const sorted = [...cards].sort((a, b) => b.rank - a.rank);
  const ranks = sorted.map((c) => c.rank);
  const isFlush = sorted.every((c) => c.suit === sorted[0]!.suit);

  // Count rank multiplicities
  const counts = new Map<number, number>();
  for (const r of ranks) {
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  // Sort groups by (count desc, rank desc)
  const groups = [...counts.entries()].sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : b[0] - a[0]));

  // Straight detection (including A-5-4-3-2 wheel)
  let isStraight = false;
  let straightHigh = ranks[0]!;
  if (groups.length === 5) {
    if (ranks[0]! - ranks[4]! === 4) {
      isStraight = true;
      straightHigh = ranks[0]!;
    } else if (
      ranks[0] === 14 &&
      ranks[1] === 5 &&
      ranks[2] === 4 &&
      ranks[3] === 3 &&
      ranks[4] === 2
    ) {
      isStraight = true;
      straightHigh = 5;
    }
  }

  let category: PokerHandCategory = 0;
  let kickers: number[] = ranks;
  let detailLabel = `High Card · ${formatRankSingular(ranks[0]!)} · ${formatRankShort(ranks[1]!)} kicker`;

  if (isFlush && isStraight) {
    if (straightHigh === 14) {
      category = 9;
      kickers = [14, 13, 12, 11, 10];
      detailLabel = 'Royal Flush';
    } else {
      category = 8;
      kickers = [straightHigh, 0, 0, 0, 0];
      detailLabel = `Straight Flush · ${formatRankSingular(straightHigh)} High`;
    }
  } else if (groups[0]![1] === 4) {
    category = 7;
    const quad = groups[0]![0];
    const kick = groups[1]![0];
    kickers = [quad, kick, 0, 0, 0];
    detailLabel = `Four of a Kind · ${formatRankPlural(quad)} · ${formatRankShort(kick)} kicker`;
  } else if (groups[0]![1] === 3 && groups[1]![1] === 2) {
    category = 6;
    const trips = groups[0]![0];
    const pair = groups[1]![0];
    kickers = [trips, pair, 0, 0, 0];
    detailLabel = `Full House · ${formatRankPlural(trips)} full of ${formatRankPlural(pair)}`;
  } else if (isFlush) {
    category = 5;
    kickers = ranks;
    detailLabel = `Flush · ${formatRankSingular(ranks[0]!)} High`;
  } else if (isStraight) {
    category = 4;
    kickers = [straightHigh, 0, 0, 0, 0];
    detailLabel = `Straight · ${formatRankSingular(straightHigh)} High`;
  } else if (groups[0]![1] === 3) {
    category = 3;
    const trips = groups[0]![0];
    const k1 = groups[1]![0];
    const k2 = groups[2]![0];
    kickers = [trips, k1, k2, 0, 0];
    detailLabel = `Three of a Kind · ${formatRankPlural(trips)} · ${formatRankShort(k1)} kicker`;
  } else if (groups[0]![1] === 2 && groups[1]![1] === 2) {
    category = 2;
    const hi = groups[0]![0];
    const lo = groups[1]![0];
    const kick = groups[2]![0];
    kickers = [hi, lo, kick, 0, 0];
    detailLabel = `Two Pair · ${formatRankPlural(hi)} & ${formatRankPlural(lo)} · ${formatRankShort(kick)} kicker`;
  } else if (groups[0]![1] === 2) {
    category = 1;
    const pair = groups[0]![0];
    const k1 = groups[1]![0];
    const k2 = groups[2]![0];
    const k3 = groups[3]![0];
    kickers = [pair, k1, k2, k3, 0];
    detailLabel = `Pair of ${formatRankPlural(pair)} · ${formatRankShort(k1)} kicker`;
  }

  return {
    category,
    score: packScore(category, kickers),
    categoryName: CATEGORY_NAMES[category],
    detailLabel,
    bestCards: sorted,
    kickers,
  };
}

/** Evaluates the best 5-card Texas Hold'em hand out of 5, 6, or 7 cards. */
export function evaluateBestHand(cards: readonly PokerCard[]): EvaluatedPokerHand {
  if (cards.length < 5) {
    const sorted = [...cards].sort((a, b) => b.rank - a.rank);
    if (sorted.length >= 2 && sorted[0]!.rank === sorted[1]!.rank) {
      return {
        category: 1,
        score: packScore(1, [sorted[0]!.rank]),
        categoryName: 'Pocket Pair',
        detailLabel: `Pocket ${formatRankPlural(sorted[0]!.rank)}`,
        bestCards: sorted,
        kickers: [sorted[0]!.rank],
      };
    }
    const top = sorted[0]?.rank ?? 2;
    const suited = sorted.length === 2 && sorted[0]!.suit === sorted[1]!.suit;
    return {
      category: 0,
      score: packScore(0, sorted.map((c) => c.rank)),
      categoryName: 'High Card',
      detailLabel:
        sorted.length === 2
          ? `${formatRankShort(sorted[0]!.rank)}-${formatRankShort(sorted[1]!.rank)} ${suited ? 'Suited' : 'Offsuit'}`
          : `${formatRankSingular(top)} High`,
      bestCards: sorted,
      kickers: sorted.map((c) => c.rank),
    };
  }
  if (cards.length === 5) {
    return evaluateFiveCards(cards);
  }

  let best: EvaluatedPokerHand | null = null;
  const n = cards.length;
  const combo: PokerCard[] = new Array(5);

  for (let a = 0; a < n - 4; a += 1) {
    combo[0] = cards[a]!;
    for (let b = a + 1; b < n - 3; b += 1) {
      combo[1] = cards[b]!;
      for (let c = b + 1; c < n - 2; c += 1) {
        combo[2] = cards[c]!;
        for (let d = c + 1; d < n - 1; d += 1) {
          combo[3] = cards[d]!;
          for (let e = d + 1; e < n; e += 1) {
            combo[4] = cards[e]!;
            const res = evaluateFiveCards(combo);
            if (!best || res.score > best.score) {
              best = res;
            }
          }
        }
      }
    }
  }
  return best!;
}

const STRAIGHT_WINDOWS: readonly (readonly number[])[] = [
  [14, 2, 3, 4, 5],
  [2, 3, 4, 5, 6],
  [3, 4, 5, 6, 7],
  [4, 5, 6, 7, 8],
  [5, 6, 7, 8, 9],
  [6, 7, 8, 9, 10],
  [7, 8, 9, 10, 11],
  [8, 9, 10, 11, 12],
  [9, 10, 11, 12, 13],
  [10, 11, 12, 13, 14],
];

function formatBoardAnnotatedLabel(
  best: EvaluatedPokerHand,
  community: readonly PokerCard[],
): string {
  const boardCounts = new Map<number, number>();
  for (const c of community) {
    boardCounts.set(c.rank, (boardCounts.get(c.rank) ?? 0) + 1);
  }

  let pureBoard = false;
  if (best.category === 1) {
    const pair = best.kickers[0]!;
    pureBoard = (boardCounts.get(pair) ?? 0) >= 2;
  } else if (best.category === 2) {
    const hi = best.kickers[0]!;
    const lo = best.kickers[1]!;
    pureBoard = (boardCounts.get(hi) ?? 0) >= 2 && (boardCounts.get(lo) ?? 0) >= 2;
  } else if (best.category === 3) {
    const trips = best.kickers[0]!;
    pureBoard = (boardCounts.get(trips) ?? 0) >= 3;
  } else if (community.length === 5 && best.category >= 4) {
    const boardEval = evaluateBestHand(community);
    pureBoard = boardEval.score === best.score;
  }

  if (!pureBoard) return best.detailLabel;
  const kickerIdx = best.detailLabel.lastIndexOf(' · ');
  if (kickerIdx !== -1 && best.detailLabel.endsWith('kicker')) {
    return `${best.detailLabel.slice(0, kickerIdx)} (on board)${best.detailLabel.slice(kickerIdx)}`;
  }
  return `${best.detailLabel} (on board)`;
}

function detectActiveDraws(
  holeCards: readonly PokerCard[],
  community: readonly PokerCard[],
  best: EvaluatedPokerHand,
): string[] {
  if (holeCards.length < 2 || (community.length !== 3 && community.length !== 4)) {
    return [];
  }
  const all = [...holeCards, ...community];

  // Flush draw: exactly 4 of a suit with at least 1 hole card contributing (and not already a flush+)
  let hasFlushDraw = false;
  if (best.category < 5) {
    const allSuits: Record<PokerSuit, number> = { S: 0, H: 0, D: 0, C: 0 };
    const holeSuits: Record<PokerSuit, number> = { S: 0, H: 0, D: 0, C: 0 };
    for (const c of all) allSuits[c.suit] += 1;
    for (const c of holeCards) holeSuits[c.suit] += 1;
    hasFlushDraw = SUIT_LIST.some((s) => allSuits[s] === 4 && holeSuits[s] >= 1);
  }

  // Exact straight draw out-rank count (not already a straight+)
  let straightOutRanks = 0;
  if (best.category < 4) {
    const allRanks = new Set(all.map((c) => c.rank));
    const boardRanks = new Set(community.map((c) => c.rank));
    for (let r = 2; r <= 14; r += 1) {
      if (allRanks.has(r as PokerRank)) continue;
      let completesWithHole = false;
      for (const win of STRAIGHT_WINDOWS) {
        if (!win.includes(r)) continue;
        let allPresent = true;
        let boardOnly = true;
        for (const req of win) {
          if (req === r) continue;
          if (!allRanks.has(req as PokerRank)) {
            allPresent = false;
            break;
          }
          if (!boardRanks.has(req as PokerRank)) {
            boardOnly = false;
          }
        }
        if (allPresent && !boardOnly) {
          completesWithHole = true;
          break;
        }
      }
      if (completesWithHole) straightOutRanks += 1;
    }
  }

  if (hasFlushDraw && straightOutRanks >= 1) {
    return ['Combo Draw'];
  }
  const draws: string[] = [];
  if (hasFlushDraw) draws.push('Flush Draw');
  if (straightOutRanks >= 2) draws.push('Open-Ended Straight Draw');
  else if (straightOutRanks === 1) draws.push('Gutshot');
  return draws;
}

/** Human-friendly live hand readout for the player HUD (works Pre-Flop through River). */
export function describeLivePlayerHand(
  holeCards: readonly PokerCard[],
  community: readonly PokerCard[],
): { label: string; strengthPct: number } {
  if (holeCards.length < 2) return { label: 'Waiting for deal…', strengthPct: 0 };
  if (community.length < 3) {
    const pre = evaluatePreFlopStrength(holeCards[0]!, holeCards[1]!);
    const evalShort = evaluateBestHand(holeCards);
    return { label: evalShort.detailLabel, strengthPct: Math.round(pre * 100) };
  }
  const best = evaluateBestHand([...holeCards, ...community]);
  // Map category + kicker nicely into an intuitive 15%..100% meter
  const baseByCat = [22, 42, 62, 74, 82, 87, 93, 97, 99, 100];
  const base = baseByCat[best.category] ?? 22;
  const kickerBump = Math.min(8, Math.round(((best.kickers[0] ?? 2) / 14) * 8));
  return {
    label: formatBoardAnnotatedLabel(best, community),
    strengthPct: Math.min(100, base + (best.category < 6 ? kickerBump : 0)),
  };
}

/** Full live readout including board-pair annotation, Flop/Turn active draws, and exact Pot Odds. */
export function describeLivePlayerReadout(
  state: PokerTableState,
  seat: PokerSeatIndex,
): LivePlayerReadout {
  const player = state.players[seat]!;
  if (player.holeCards.length < 2) {
    return { label: 'Waiting for deal…', strengthPct: 0, draws: [], potOdds: null };
  }

  let label: string;
  let strengthPct: number;
  let draws: string[] = [];

  if (state.community.length < 3) {
    const pre = evaluatePreFlopStrength(player.holeCards[0]!, player.holeCards[1]!);
    const evalShort = evaluateBestHand(player.holeCards);
    label = evalShort.detailLabel;
    strengthPct = Math.round(pre * 100);
  } else {
    const best = evaluateBestHand([...player.holeCards, ...state.community]);
    const baseByCat = [22, 42, 62, 74, 82, 87, 93, 97, 99, 100];
    const base = baseByCat[best.category] ?? 22;
    const kickerBump = Math.min(8, Math.round(((best.kickers[0] ?? 2) / 14) * 8));
    label = formatBoardAnnotatedLabel(best, state.community);
    strengthPct = Math.min(100, base + (best.category < 6 ? kickerBump : 0));
    if (!player.folded && state.street !== 'showdown') {
      draws = detectActiveDraws(player.holeCards, state.community, best);
    }
  }

  let potOdds: LivePlayerReadout['potOdds'] = null;
  if (!player.folded && state.street !== 'showdown' && !state.isAllInRunout) {
    const legal = getLegalPokerActions(state, seat);
    if (legal.canCall && legal.callAmount > 0) {
      const totalAfterCall = state.pot + legal.callAmount;
      const potOddsPct = Math.round((legal.callAmount / Math.max(1, totalAfterCall)) * 100);
      const ratio = state.pot / Math.max(1, legal.callAmount);
      potOdds = {
        callAmount: legal.callAmount,
        potOddsPct,
        ratioLabel: `${ratio.toFixed(1)}:1`,
      };
    }
  }

  return { label, strengthPct, draws, potOdds };
}

/** Computes live Main Pot & Side Pot breakdown during active all-in hands. */
export function computeLivePots(players: readonly PokerPlayerState[]): PokerLivePot[] {
  const totalPot = players.reduce((s, p) => s + p.totalCommitted, 0);
  if (totalPot <= 0) return [];
  const nonFolded = players.filter((p) => !p.folded);
  if (nonFolded.length <= 1) {
    return [
      {
        name: 'Main Pot',
        amount: totalPot,
        eligibleSeats: nonFolded.map((p) => p.seat),
      },
    ];
  }

  const maxCommit = Math.max(...players.map((p) => p.totalCommitted));
  const caps = Array.from(
    new Set([
      ...nonFolded.filter((p) => p.allIn && p.totalCommitted > 0).map((p) => p.totalCommitted),
      maxCommit,
    ]),
  )
    .filter((v) => v > 0)
    .sort((a, b) => a - b);

  const rawPots: Array<{ amount: number; eligibleSeats: PokerSeatIndex[] }> = [];
  let prevCap = 0;

  for (const cap of caps) {
    const slice = cap - prevCap;
    let sliceAmt = 0;
    let contributors = 0;
    for (const p of players) {
      if (p.totalCommitted > prevCap) {
        const contrib = Math.min(p.totalCommitted - prevCap, slice);
        if (contrib > 0) {
          sliceAmt += contrib;
          contributors += 1;
        }
      }
    }
    prevCap = cap;
    if (sliceAmt <= 0) continue;

    const eligible = nonFolded
      .filter((p) => !p.allIn || p.totalCommitted >= cap)
      .map((p) => p.seat)
      .sort((a, b) => a - b);

    if (contributors === 1 && rawPots.length > 0 && eligible.length <= 1) {
      continue;
    }

    const key = eligible.join(',');
    const prev = rawPots[rawPots.length - 1];
    if (prev && prev.eligibleSeats.join(',') === key) {
      prev.amount += sliceAmt;
    } else {
      rawPots.push({ amount: sliceAmt, eligibleSeats: eligible });
    }
  }

  return rawPots.map((rp, idx) => ({
    name: idx === 0 ? 'Main Pot' : rawPots.length === 2 ? 'Side Pot' : `Side Pot ${idx}`,
    amount: rp.amount,
    eligibleSeats: rp.eligibleSeats,
  }));
}

// ============================================================================
// Table Setup & Hand Progression State Machine
// ============================================================================

const DEFAULT_STARTING_CHIPS = 2000;

const KOWLOON_BOT_ROSTER: ReadonlyArray<{ name: string; personality: BotPersonality }> = [
  { name: 'Auntie Mei', personality: 'calling_station' },
  { name: 'Uncle Ah Seng', personality: 'shark' },
  { name: 'Kenji Mak', personality: 'maniac' },
  { name: 'Brother Fai', personality: 'shark' },
  { name: 'Siu Ling', personality: 'calling_station' },
  { name: 'Ah Keung', personality: 'maniac' },
  { name: 'Boss Wong', personality: 'shark' },
];

export function createInitialPokerTable(options?: {
  playerName?: string;
  startingChips?: number;
  smallBlind?: number;
  bigBlind?: number;
  seatCount?: number;
  rng?: () => number;
}): PokerTableState {
  const chips = options?.startingChips ?? DEFAULT_STARTING_CHIPS;
  const smallBlind = options?.smallBlind ?? 25;
  const bigBlind = options?.bigBlind ?? 50;
  const playerName = options?.playerName?.trim() || 'You';
  const seatCount = Math.max(2, Math.min(8, Math.round(options?.seatCount ?? 4)));

  const players: PokerPlayerState[] = [
    {
      seat: 0,
      name: playerName,
      isBot: false,
      chips,
      holeCards: [],
      streetBet: 0,
      totalCommitted: 0,
      folded: false,
      allIn: false,
      actedThisStreet: false,
      lastActionLabel: null,
      banter: null,
    },
  ];

  for (let s = 1; s < seatCount; s += 1) {
    const bot = KOWLOON_BOT_ROSTER[(s - 1) % KOWLOON_BOT_ROSTER.length]!;
    players.push({
      seat: s as PokerSeatIndex,
      name: bot.name,
      isBot: true,
      personality: bot.personality,
      chips,
      holeCards: [],
      streetBet: 0,
      totalCommitted: 0,
      folded: false,
      allIn: false,
      actedThisStreet: false,
      lastActionLabel: null,
      banter: null,
    });
  }

  const base: PokerTableState = {
    handNumber: 0,
    startingChips: chips,
    smallBlind,
    bigBlind,
    dealerSeat: (seatCount - 1) as PokerSeatIndex, // Advances to 0 on Hand #1
    smallBlindSeat: 1,
    bigBlindSeat: (seatCount > 2 ? 2 : 0) as PokerSeatIndex,
    street: 'showdown',
    isAllInRunout: false,
    deck: [],
    community: [],
    players,
    pot: 0,
    pots: [],
    currentBet: 0,
    minRaiseDelta: bigBlind,
    actionSeat: null,
    winners: [],
    actionLog: [],
    statusLine: 'Welcome to Kowloon VR Poker',
    lastEvent: { id: 0, kind: 'deal', seat: null },
  };

  return startNextPokerHand(base, options?.rng, { autoRebuyBots: true });
}

function appendActionLog(
  log: readonly PokerActionLogEntry[],
  text: string,
  street: PokerStreet,
): PokerActionLogEntry[] {
  const nextId = (log[log.length - 1]?.id ?? 0) + 1;
  const next = [...log, { id: nextId, text, street }];
  return next.length > 14 ? next.slice(next.length - 14) : next;
}

function nextSeat(seat: PokerSeatIndex, seatCount: number): PokerSeatIndex {
  return ((seat + 1) % seatCount) as PokerSeatIndex;
}

function findNextSeatedWithChips(
  players: readonly PokerPlayerState[],
  afterSeat: PokerSeatIndex,
): PokerSeatIndex {
  const n = players.length;
  let cur = nextSeat(afterSeat, n);
  for (let i = 0; i < n; i += 1) {
    if (players[cur]!.chips > 0) return cur;
    cur = nextSeat(cur, n);
  }
  return afterSeat;
}

function findNextActableSeat(
  players: readonly PokerPlayerState[],
  afterSeat: PokerSeatIndex,
  currentBet: number,
): PokerSeatIndex | null {
  const n = players.length;
  let cur = nextSeat(afterSeat, n);
  for (let i = 0; i < n; i += 1) {
    const p = players[cur]!;
    if (!p.folded && !p.allIn && (!p.actedThisStreet || p.streetBet < currentBet)) {
      return cur;
    }
    cur = nextSeat(cur, n);
  }
  return null;
}

export function startNextPokerHand(
  prev: PokerTableState,
  rng: () => number = Math.random,
  opts?: { autoRebuyBots?: boolean; rebuyPlayerTo?: number },
): PokerTableState {
  const autoRebuyBots = opts?.autoRebuyBots ?? true;
  const deck = shuffleDeck(createStandardDeck(), rng);
  let deckIdx = 0;
  const draw = (): PokerCard => deck[deckIdx++]!;

  const players = prev.players.map((p) => {
    let chips = p.chips;
    if (p.isBot && autoRebuyBots && chips < prev.bigBlind) {
      chips = prev.startingChips;
    }
    if (!p.isBot && opts?.rebuyPlayerTo && chips < prev.bigBlind) {
      chips = opts.rebuyPlayerTo;
    }
    return {
      ...p,
      chips,
      holeCards: [] as PokerCard[],
      streetBet: 0,
      totalCommitted: 0,
      folded: chips <= 0,
      allIn: false,
      actedThisStreet: false,
      lastActionLabel: null as string | null,
      banter: null as string | null,
    };
  });

  const activeCount = players.filter((p) => !p.folded).length;
  if (activeCount < 2) {
    return {
      ...prev,
      players,
      street: 'showdown',
      isAllInRunout: false,
      actionSeat: null,
      statusLine: 'Tap Rebuy Chips to keep playing!',
    };
  }

  const dealerSeat = findNextSeatedWithChips(players, prev.dealerSeat);
  const smallBlindSeat =
    activeCount === 2 ? dealerSeat : findNextSeatedWithChips(players, dealerSeat);
  const bigBlindSeat = findNextSeatedWithChips(players, smallBlindSeat);

  // Deal 2 hole cards to each active seat
  const n = players.length;
  for (let round = 0; round < 2; round += 1) {
    let s = smallBlindSeat;
    for (let i = 0; i < n; i += 1) {
      const p = players[s]!;
      if (!p.folded) {
        p.holeCards.push(draw());
      }
      s = nextSeat(s, n);
    }
  }

  // Post Small Blind & Big Blind cleanly
  let pot = 0;
  const postBlind = (seat: PokerSeatIndex, amount: number, label: string) => {
    const p = players[seat]!;
    const actual = Math.min(p.chips, amount);
    p.chips -= actual;
    p.streetBet += actual;
    p.totalCommitted += actual;
    pot += actual;
    if (p.chips === 0) p.allIn = true;
    p.lastActionLabel = `${label} ${actual}`;
  };

  postBlind(smallBlindSeat, prev.smallBlind, 'SB');
  postBlind(bigBlindSeat, prev.bigBlind, 'BB');

  const currentBet = Math.max(players[smallBlindSeat]!.streetBet, players[bigBlindSeat]!.streetBet);
  const firstToAct = findNextActableSeat(players, bigBlindSeat, currentBet);
  const handNum = prev.handNumber + 1;
  const dealLine = `Hand #${handNum} · Blinds ${prev.smallBlind}/${prev.bigBlind}`;

  const state: PokerTableState = {
    handNumber: handNum,
    startingChips: prev.startingChips,
    smallBlind: prev.smallBlind,
    bigBlind: prev.bigBlind,
    dealerSeat,
    smallBlindSeat,
    bigBlindSeat,
    street: 'preflop',
    isAllInRunout: false,
    deck: deck.slice(deckIdx),
    community: [],
    players,
    pot,
    pots: [],
    currentBet,
    minRaiseDelta: prev.bigBlind,
    actionSeat: firstToAct,
    winners: [],
    actionLog: appendActionLog(prev.actionLog, dealLine, 'preflop'),
    statusLine: dealLine,
    lastEvent: { id: prev.lastEvent.id + 1, kind: 'deal', seat: dealerSeat },
  };

  // Edge case: everyone all-in from blinds alone -> initiate runout / showdown cleanly
  const nonFolded = state.players.filter((p) => !p.folded);
  if (nonFolded.length <= 1 || state.actionSeat === null) {
    return advanceToNextStreetOrShowdown(state);
  }
  if (countCanActPlayers(state.players) === 1) {
    const soleActable = state.players[state.actionSeat]!;
    if (soleActable.streetBet >= state.currentBet) {
      return advanceToNextStreetOrShowdown(state);
    }
  }

  return state;
}

function countCanActPlayers(players: readonly PokerPlayerState[]): number {
  return players.filter((p) => !p.folded && !p.allIn).length;
}

export function getLegalPokerActions(state: PokerTableState, seat: PokerSeatIndex): LegalPokerActions {
  const none: LegalPokerActions = {
    canFold: false,
    canCheck: false,
    canCall: false,
    callAmount: 0,
    canRaise: false,
    minRaiseTo: 0,
    maxRaiseTo: 0,
    isAllInCall: false,
  };
  if (state.street === 'showdown' || state.isAllInRunout || state.actionSeat !== seat) return none;
  const p = state.players[seat]!;
  if (p.folded || p.allIn) return none;

  const toCall = Math.max(0, state.currentBet - p.streetBet);
  const callAmount = Math.min(p.chips, toCall);
  const canCheck = toCall === 0;
  const canCall = toCall > 0 && p.chips > 0;
  const maxRaiseTo = p.streetBet + p.chips;

  // Authentic NLH rule: players who already acted this street cannot re-raise after a non-full short all-in
  // (BB starts preflop with actedThisStreet=false, preserving the BB preflop option).
  const otherNotAllIn = state.players.some((o) => o.seat !== seat && !o.folded && !o.allIn);
  const desiredMinRaiseTo =
    state.currentBet === 0 ? state.bigBlind : state.currentBet + Math.max(state.bigBlind, state.minRaiseDelta);
  const canRaise = !p.actedThisStreet && otherNotAllIn && maxRaiseTo > state.currentBet;
  const minRaiseTo = Math.min(maxRaiseTo, desiredMinRaiseTo);

  return {
    canFold: !canCheck,
    canCheck,
    canCall,
    callAmount,
    canRaise,
    minRaiseTo,
    maxRaiseTo,
    isAllInCall: canCall && callAmount === p.chips,
  };
}

/** Exact main-pot + multi-way side-pot payout resolution (strictly conserves every chip!). */
function resolveShowdownPots(
  players: PokerPlayerState[],
  community: readonly PokerCard[],
  dealerSeat: PokerSeatIndex,
): { winners: PokerWinnerInfo[]; pots: PokerPotInfo[]; statusLine: string } {
  const contenders = players.filter((p) => !p.folded);

  // Everyone folded to one winner -> take entire pot without needing 5 community cards
  if (contenders.length === 1) {
    const sole = contenders[0]!;
    const totalPot = players.reduce((sum, p) => sum + p.totalCommitted, 0);
    sole.chips += totalPot;
    return {
      winners: [
        {
          seat: sole.seat,
          amount: totalPot,
          handLabel: 'Won uncontested',
          bestCardIds: sole.holeCards.map((c) => c.id),
        },
      ],
      pots: [
        {
          name: 'Main Pot',
          amount: totalPot,
          eligibleSeats: [sole.seat],
          winnerSeats: [sole.seat],
          isSplit: false,
        },
      ],
      statusLine: `${sole.name} wins $${totalPot.toLocaleString()} (everyone folded)`,
    };
  }

  // Evaluate every non-folded contender's best 5-card hand
  const evalBySeat = new Map<PokerSeatIndex, EvaluatedPokerHand>();
  for (const p of contenders) {
    evalBySeat.set(p.seat, evaluateBestHand([...p.holeCards, ...community]));
  }

  // Partition pot into exact side-pot buckets by distinct sorted commitment levels,
  // merging consecutive slices that share the exact same eligible contenders.
  const levels = Array.from(
    new Set(players.map((p) => p.totalCommitted).filter((v) => v > 0)),
  ).sort((a, b) => a - b);

  const rawPots: Array<{ amount: number; eligible: PokerPlayerState[]; eligibleKey: string }> = [];
  let prevLevel = 0;

  for (const level of levels) {
    const slice = level - prevLevel;
    const contributors: PokerPlayerState[] = [];
    let slicePot = 0;
    for (const p of players) {
      if (p.totalCommitted > prevLevel) {
        contributors.push(p);
        slicePot += Math.min(p.totalCommitted - prevLevel, slice);
      }
    }
    prevLevel = level;
    if (slicePot <= 0) continue;

    // Pure uncalled overbet slice (only 1 player committed above prevLevel) -> refund directly without marking as pot winner!
    if (contributors.length === 1) {
      contributors[0]!.chips += slicePot;
      continue;
    }

    // Eligible contenders for this pot slice: non-folded players who committed >= level
    const eligible = contenders.filter((p) => p.totalCommitted >= level);
    if (eligible.length === 0) {
      // Uncontested dead slice (all contributors folded) -> return cleanly to contributors
      const share = Math.floor(slicePot / contributors.length);
      let rem = slicePot - share * contributors.length;
      for (const c of contributors) {
        c.chips += share + (rem > 0 ? 1 : 0);
        if (rem > 0) rem -= 1;
      }
      continue;
    }

    const eligibleKey = eligible
      .map((p) => p.seat)
      .sort((a, b) => a - b)
      .join(',');
    const prevBucket = rawPots[rawPots.length - 1];
    if (prevBucket && prevBucket.eligibleKey === eligibleKey) {
      prevBucket.amount += slicePot;
    } else {
      rawPots.push({ amount: slicePot, eligible, eligibleKey });
    }
  }

  const payoutBySeat = new Map<PokerSeatIndex, number>();
  const pots: PokerPotInfo[] = [];

  rawPots.forEach((bucket, idx) => {
    let bestScore = -1;
    for (const p of bucket.eligible) {
      const sc = evalBySeat.get(p.seat)!.score;
      if (sc > bestScore) bestScore = sc;
    }
    const potWinners = bucket.eligible.filter((p) => evalBySeat.get(p.seat)!.score === bestScore);

    // Order winners clockwise starting left of dealer for casino odd-chip distribution
    const n = players.length;
    potWinners.sort((a, b) => {
      const da = (a.seat - dealerSeat + n - 1) % n;
      const db = (b.seat - dealerSeat + n - 1) % n;
      return da - db;
    });

    const share = Math.floor(bucket.amount / potWinners.length);
    let remainder = bucket.amount - share * potWinners.length;
    for (const w of potWinners) {
      const bonus = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder -= 1;
      payoutBySeat.set(w.seat, (payoutBySeat.get(w.seat) ?? 0) + share + bonus);
    }

    const potName =
      idx === 0 ? 'Main Pot' : rawPots.length === 2 ? 'Side Pot' : `Side Pot ${idx}`;
    pots.push({
      name: potName,
      amount: bucket.amount,
      eligibleSeats: bucket.eligible.map((p) => p.seat).sort((a, b) => a - b),
      winnerSeats: potWinners.map((w) => w.seat),
      isSplit: potWinners.length > 1,
    });
  });

  const winners: PokerWinnerInfo[] = [];
  for (const [seat, amount] of payoutBySeat.entries()) {
    if (amount <= 0) continue;
    players[seat]!.chips += amount;
    const ev = evalBySeat.get(seat);
    winners.push({
      seat,
      amount,
      handLabel: ev ? ev.detailLabel : 'Returned bet',
      bestCardIds: ev ? ev.bestCards.map((c) => c.id) : [],
    });
  }
  winners.sort((a, b) => b.amount - a.amount);

  const primary = winners[0];
  let statusLine = 'Showdown complete';
  if (pots.length === 1) {
    const onlyPot = pots[0]!;
    if (onlyPot.isSplit) {
      statusLine = `Split Pot! ${winners
        .map((w) => `${players[w.seat]!.name} (+$${w.amount.toLocaleString()})`)
        .join(' · ')} · ${primary?.handLabel ?? ''}`;
    } else if (primary) {
      statusLine = `${players[primary.seat]!.name} wins $${primary.amount.toLocaleString()} · ${primary.handLabel}`;
    }
  } else if (pots.length > 1) {
    if (winners.length === 1 && primary) {
      statusLine = `${players[primary.seat]!.name} sweeps $${primary.amount.toLocaleString()} · ${primary.handLabel}`;
    } else {
      statusLine = pots
        .map((pot) => {
          if (pot.isSplit) {
            const names = pot.winnerSeats.map((s) => players[s]!.name).join(' & ');
            return `${pot.name} (Split Pot): ${names} ($${pot.amount.toLocaleString()})`;
          }
          const winSeat = pot.winnerSeats[0]!;
          return `${pot.name}: ${players[winSeat]!.name} ($${pot.amount.toLocaleString()})`;
        })
        .join(' · ');
    }
  }

  return { winners, pots, statusLine };
}

function finalizeShowdownState(
  state: PokerTableState,
  players: PokerPlayerState[],
  deck: PokerCard[],
  community: PokerCard[],
): PokerTableState {
  const resolved = resolveShowdownPots(players, community, state.dealerSeat);
  return {
    ...state,
    deck,
    community,
    players,
    pot: 0,
    pots: resolved.pots,
    currentBet: 0,
    street: 'showdown',
    isAllInRunout: false,
    actionSeat: null,
    winners: resolved.winners,
    actionLog: appendActionLog(state.actionLog, resolved.statusLine, 'showdown'),
    statusLine: resolved.statusLine,
    lastEvent: {
      id: state.lastEvent.id + 1,
      kind: 'showdown',
      seat: resolved.winners[0]?.seat ?? null,
      amount: resolved.winners[0]?.amount ?? 0,
    },
  };
}

function advanceToNextStreetOrShowdown(state: PokerTableState): PokerTableState {
  const players = state.players.map((p) => ({
    ...p,
    streetBet: 0,
    actedThisStreet: false,
    lastActionLabel: p.folded ? 'Fold' : p.allIn ? 'ALL-IN' : null,
  }));

  const nonFolded = players.filter((p) => !p.folded);
  if (nonFolded.length <= 1) {
    return finalizeShowdownState(state, players, [...state.deck], [...state.community]);
  }

  let deck = [...state.deck];
  let community = [...state.community];
  let street: PokerStreet = state.street;

  const dealCards = (count: number): PokerCard[] => {
    const dealt: PokerCard[] = [];
    for (let i = 0; i < count; i += 1) {
      const card = deck.shift();
      if (card) {
        community.push(card);
        dealt.push(card);
      }
    }
    return dealt;
  };

  if (street === 'river') {
    if (community.length < 5) {
      dealCards(5 - community.length);
    }
    return finalizeShowdownState(state, players, deck, community);
  }

  // Dramatic Street-by-Street All-In Runout: flip contenders face-up first and sweat Flop -> Turn -> River!
  const canBetCount = countCanActPlayers(players);
  if (canBetCount <= 1) {
    const nextStreetName =
      street === 'preflop' ? 'the Flop' : street === 'flop' ? 'the Turn' : 'the River';
    const runoutBanner = `ALL-IN! Cards up — dealing ${nextStreetName}…`;
    return {
      ...state,
      deck,
      community,
      players,
      currentBet: 0,
      minRaiseDelta: state.bigBlind,
      actionSeat: null,
      isAllInRunout: true,
      actionLog: appendActionLog(state.actionLog, 'All-In! Running out remaining board', street),
      statusLine: runoutBanner,
    };
  }

  let evKind: 'flop' | 'turn' | 'river' = 'flop';
  let dealt: PokerCard[] = [];
  if (street === 'preflop') {
    dealt = dealCards(3);
    street = 'flop';
    evKind = 'flop';
  } else if (street === 'flop') {
    dealt = dealCards(1);
    street = 'turn';
    evKind = 'turn';
  } else {
    dealt = dealCards(1);
    street = 'river';
    evKind = 'river';
  }

  const firstToAct = findNextActableSeat(players, state.dealerSeat, 0);
  const streetTitles: Record<'flop' | 'turn' | 'river', string> = {
    flop: 'The Flop',
    turn: 'The Turn',
    river: 'The River',
  };
  const boardStr = dealt.map(formatCardLabel).join(' ');

  return {
    ...state,
    deck,
    community,
    players,
    street,
    isAllInRunout: false,
    currentBet: 0,
    minRaiseDelta: state.bigBlind,
    actionSeat: firstToAct,
    actionLog: appendActionLog(state.actionLog, `${streetTitles[evKind]}: ${boardStr}`, street),
    statusLine: `${streetTitles[evKind]} · Pot $${state.pot.toLocaleString()}`,
    lastEvent: { id: state.lastEvent.id + 1, kind: evKind, seat: null },
  };
}

/** Starts a PokerNow-style Bomb Pot hand: everyone antes anteMultiplier×BB straight into the Flop! */
export function startBombPotHand(
  prev: PokerTableState,
  anteMultiplier = 5,
  rng: () => number = Math.random,
): PokerTableState {
  const deck = shuffleDeck(createStandardDeck(), rng);
  let deckIdx = 0;
  const draw = (): PokerCard => deck[deckIdx++]!;

  const players = prev.players.map((p) => {
    const chips = p.isBot && p.chips < prev.bigBlind ? prev.startingChips : p.chips;
    return {
      ...p,
      chips,
      holeCards: [] as PokerCard[],
      streetBet: 0,
      totalCommitted: 0,
      folded: chips <= 0,
      allIn: false,
      actedThisStreet: false,
      lastActionLabel: null as string | null,
      banter: null as string | null,
    };
  });

  const active = players.filter((p) => !p.folded);
  if (active.length < 2) {
    return startNextPokerHand(prev, rng, { autoRebuyBots: true });
  }

  const dealerSeat = findNextSeatedWithChips(players, prev.dealerSeat);
  const smallBlindSeat = findNextSeatedWithChips(players, dealerSeat);
  const bigBlindSeat = findNextSeatedWithChips(players, smallBlindSeat);
  const anteAmt = Math.max(prev.bigBlind, prev.bigBlind * anteMultiplier);
  let pot = 0;

  for (const p of players) {
    if (p.folded) continue;
    const paid = Math.min(p.chips, anteAmt);
    p.chips -= paid;
    p.totalCommitted += paid;
    if (p.chips === 0) p.allIn = true;
    p.lastActionLabel = `BOMB $${paid}`;
    pot += paid;
    p.holeCards.push(draw(), draw());
  }

  const community: PokerCard[] = [draw(), draw(), draw()];
  const remainingDeck = deck.slice(deckIdx);
  const canBetCount = countCanActPlayers(players);
  const firstToAct = canBetCount > 1 ? findNextActableSeat(players, dealerSeat, 0) : null;
  const boardStr = community.map(formatCardLabel).join(' ');
  const banner = `💣 BOMB POT! Everyone anted $${anteAmt.toLocaleString()} · Flop: ${boardStr}`;

  return {
    ...prev,
    handNumber: prev.handNumber + 1,
    dealerSeat,
    smallBlindSeat,
    bigBlindSeat,
    street: 'flop',
    isAllInRunout: canBetCount <= 1,
    isBombPot: true,
    deck: remainingDeck,
    community,
    secondBoard: undefined,
    players,
    pot,
    pots: [],
    currentBet: 0,
    minRaiseDelta: prev.bigBlind,
    actionSeat: firstToAct,
    winners: [],
    actionLog: appendActionLog(prev.actionLog, banner, 'flop'),
    statusLine: banner,
    lastEvent: { id: prev.lastEvent.id + 1, kind: 'flop', seat: null, amount: pot },
  };
}

/** Steps an active All-In Runout one dramatic street at a time: preflop -> flop -> turn -> river -> showdown. */
export function advancePokerRunoutStreet(
  state: PokerTableState,
  opts?: { runItTwice?: boolean },
): PokerTableState {
  if (state.street === 'showdown' || !state.isAllInRunout) return state;

  const players = state.players.map((p) => ({
    ...p,
    streetBet: 0,
    actedThisStreet: false,
    lastActionLabel: p.folded ? 'Fold' : p.allIn ? 'ALL-IN' : null,
  }));

  const nonFolded = players.filter((p) => !p.folded);
  const deck = [...state.deck];
  const community = [...state.community];

  const dealCards = (count: number): PokerCard[] => {
    const dealt: PokerCard[] = [];
    for (let i = 0; i < count; i += 1) {
      const card = deck.shift();
      if (card) {
        community.push(card);
        dealt.push(card);
      }
    }
    return dealt;
  };

  if (nonFolded.length <= 1 || state.street === 'river') {
    if (nonFolded.length > 1 && community.length < 5) {
      dealCards(5 - community.length);
    }
    if (opts?.runItTwice && nonFolded.length > 1 && deck.length >= 5) {
      const board2: PokerCard[] = [];
      for (let i = 0; i < 5; i += 1) {
        const c = deck.shift();
        if (c) board2.push(c);
      }
      const totalPot = players.reduce((s, p) => s + p.totalCommitted, 0);
      const half1 = Math.ceil(totalPot / 2);
      const half2 = totalPot - half1;
      const eval1 = nonFolded.map((p) => ({ p, ev: evaluateBestHand([...p.holeCards, ...community]) }));
      const eval2 = nonFolded.map((p) => ({ p, ev: evaluateBestHand([...p.holeCards, ...board2]) }));
      const best1 = Math.max(...eval1.map((x) => x.ev.score));
      const best2 = Math.max(...eval2.map((x) => x.ev.score));
      const w1 = eval1.filter((x) => x.ev.score === best1);
      const w2 = eval2.filter((x) => x.ev.score === best2);
      const payouts = new Map<PokerSeatIndex, { amount: number; label: string; cards: string[] }>();
      const award = (list: typeof w1, pool: number, tag: string) => {
        const share = Math.floor(pool / list.length);
        let rem = pool - share * list.length;
        for (const item of list) {
          const amt = share + (rem > 0 ? 1 : 0);
          if (rem > 0) rem -= 1;
          item.p.chips += amt;
          const prevW = payouts.get(item.p.seat);
          payouts.set(item.p.seat, {
            amount: (prevW?.amount ?? 0) + amt,
            label: prevW ? `${prevW.label} & ${tag}: ${item.ev.detailLabel}` : `${tag}: ${item.ev.detailLabel}`,
            cards: [...(prevW?.cards ?? []), ...item.ev.bestCards.map((c) => c.id)],
          });
        }
      };
      award(w1, half1, 'Board 1');
      award(w2, half2, 'Board 2');
      const winners: PokerWinnerInfo[] = [...payouts.entries()].map(([seat, info]) => ({
        seat,
        amount: info.amount,
        handLabel: info.label,
        bestCardIds: Array.from(new Set(info.cards)),
      }));
      const w1Names = w1.map((x) => x.p.name).join(' & ');
      const w2Names = w2.map((x) => x.p.name).join(' & ');
      const statusLine = `2× RUN IT TWICE! Board 1: ${w1Names} ($${half1.toLocaleString()}) · Board 2: ${w2Names} ($${half2.toLocaleString()})`;
      return {
        ...state,
        deck,
        community,
        secondBoard: board2,
        players,
        pot: 0,
        pots: [
          { name: 'Board 1 (50%)', amount: half1, eligibleSeats: nonFolded.map((p) => p.seat), winnerSeats: w1.map((x) => x.p.seat), isSplit: w1.length > 1 },
          { name: 'Board 2 (50%)', amount: half2, eligibleSeats: nonFolded.map((p) => p.seat), winnerSeats: w2.map((x) => x.p.seat), isSplit: w2.length > 1 },
        ],
        currentBet: 0,
        street: 'showdown',
        isAllInRunout: false,
        actionSeat: null,
        winners,
        actionLog: appendActionLog(state.actionLog, statusLine, 'showdown'),
        statusLine,
        lastEvent: { id: state.lastEvent.id + 1, kind: 'showdown', seat: winners[0]?.seat ?? null, amount: totalPot },
      };
    }
    return finalizeShowdownState(state, players, deck, community);
  }

  let street: PokerStreet = state.street;
  let evKind: 'flop' | 'turn' | 'river' = 'flop';
  let dealt: PokerCard[] = [];

  if (state.street === 'preflop') {
    dealt = dealCards(3);
    street = 'flop';
    evKind = 'flop';
  } else if (state.street === 'flop') {
    dealt = dealCards(1);
    street = 'turn';
    evKind = 'turn';
  } else {
    dealt = dealCards(1);
    street = 'river';
    evKind = 'river';
  }

  const streetTitles: Record<'flop' | 'turn' | 'river', string> = {
    flop: 'The Flop',
    turn: 'The Turn',
    river: 'The River',
  };
  const boardStr = dealt.map(formatCardLabel).join(' ');

  return {
    ...state,
    deck,
    community,
    players,
    street,
    isAllInRunout: true,
    currentBet: 0,
    minRaiseDelta: state.bigBlind,
    actionSeat: null,
    actionLog: appendActionLog(
      state.actionLog,
      `Runout · ${streetTitles[evKind]}: ${boardStr}`,
      street,
    ),
    statusLine: `All-In Runout · ${streetTitles[evKind]} · Pot $${state.pot.toLocaleString()}`,
    lastEvent: { id: state.lastEvent.id + 1, kind: evKind, seat: null },
  };
}

export function applyPokerAction(
  state: PokerTableState,
  seat: PokerSeatIndex,
  action: PokerAction,
  banter?: string | null,
): PokerTableState {
  if (state.street === 'showdown' || state.isAllInRunout || state.actionSeat !== seat) return state;
  const legal = getLegalPokerActions(state, seat);

  const players = state.players.map((p) => ({ ...p }));
  const actor = players[seat]!;
  let pot = state.pot;
  let currentBet = state.currentBet;
  let minRaiseDelta = state.minRaiseDelta;
  let eventKind: PokerTableState['lastEvent']['kind'] = 'check';
  let eventAmount = 0;

  if (action.kind === 'fold') {
    if (!legal.canFold) {
      // If check is free, convert accidental fold into clean check
      actor.actedThisStreet = true;
      actor.lastActionLabel = 'Check';
      eventKind = 'check';
    } else {
      actor.folded = true;
      actor.actedThisStreet = true;
      actor.lastActionLabel = 'Fold';
      eventKind = 'fold';
    }
  } else if (action.kind === 'check') {
    if (!legal.canCheck) return state;
    actor.actedThisStreet = true;
    actor.lastActionLabel = 'Check';
    eventKind = 'check';
  } else if (action.kind === 'call') {
    if (!legal.canCall) {
      if (legal.canCheck) {
        actor.actedThisStreet = true;
        actor.lastActionLabel = 'Check';
        eventKind = 'check';
      } else {
        return state;
      }
    } else {
      const pay = legal.callAmount;
      actor.chips -= pay;
      actor.streetBet += pay;
      actor.totalCommitted += pay;
      pot += pay;
      actor.actedThisStreet = true;
      if (actor.chips === 0) {
        actor.allIn = true;
        actor.lastActionLabel = `ALL-IN ${actor.streetBet}`;
        eventKind = 'all_in';
      } else {
        actor.lastActionLabel = `Call ${pay}`;
        eventKind = 'bet';
      }
      eventAmount = pay;
    }
  } else if (action.kind === 'raise') {
    if (!legal.canRaise) return state;
    const rawTarget = Math.round(action.amount ?? legal.minRaiseTo);
    const targetBet = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, rawTarget));
    const added = Math.max(0, targetBet - actor.streetBet);
    if (added <= 0 || added > actor.chips) return state;

    const raiseIncrease = targetBet - currentBet;
    const isFullRaise = raiseIncrease >= minRaiseDelta;
    if (isFullRaise) {
      minRaiseDelta = raiseIncrease;
    }
    const reopened = targetBet > currentBet;
    if (reopened) {
      currentBet = targetBet;
      // Strict NLH rule: full raises reopen action for everyone; short all-in under-raises only force calls from players facing the extra bet
      if (isFullRaise) {
        for (const other of players) {
          if (other.seat !== seat && !other.folded && !other.allIn) {
            other.actedThisStreet = false;
          }
        }
      }
    }

    actor.chips -= added;
    actor.streetBet = targetBet;
    actor.totalCommitted += added;
    pot += added;
    actor.actedThisStreet = true;
    eventAmount = added;

    if (actor.chips === 0) {
      actor.allIn = true;
      actor.lastActionLabel = `ALL-IN ${targetBet}`;
      eventKind = 'all_in';
    } else {
      actor.lastActionLabel = state.currentBet === 0 ? `Bet ${targetBet}` : `Raise ${targetBet}`;
      eventKind = 'bet';
    }
  }

  if (banter !== undefined) {
    actor.banter = banter;
  }

  const nonFolded = players.filter((p) => !p.folded);
  const actionLine = `${actor.name}: ${actor.lastActionLabel ?? action.kind}`;
  const nextStateBase: PokerTableState = {
    ...state,
    players,
    pot,
    currentBet,
    minRaiseDelta,
    actionLog: appendActionLog(state.actionLog, actionLine, state.street),
    statusLine: actionLine,
    lastEvent: {
      id: state.lastEvent.id + 1,
      kind: eventKind,
      seat,
      amount: eventAmount,
    },
  };

  if (nonFolded.length <= 1) {
    return advanceToNextStreetOrShowdown(nextStateBase);
  }

  const nextAct = findNextActableSeat(players, seat, currentBet);
  if (nextAct === null) {
    return advanceToNextStreetOrShowdown(nextStateBase);
  }

  return {
    ...nextStateBase,
    actionSeat: nextAct,
  };
}

// ============================================================================
// Kowloon Parlor AI Opponents (Expressive, Personality-Driven, Zero-Hang)
// ============================================================================

export function evaluatePreFlopStrength(a: PokerCard, b: PokerCard): number {
  const hi = Math.max(a.rank, b.rank);
  const lo = Math.min(a.rank, b.rank);
  const suited = a.suit === b.suit;
  const gap = hi - lo;

  let score = 0;
  if (hi === lo) {
    // Pocket pairs: 22 ~ 0.56, AA ~ 0.99
    score = 0.5 + (hi / 14) * 0.49;
  } else {
    score = ((hi * 1.55 + lo * 0.85) / (14 * 2.4)) * 0.72;
    if (suited) score += 0.08;
    if (gap === 1) score += 0.06;
    else if (gap === 2) score += 0.03;
    else if (gap >= 5) score -= 0.06;
    if (hi === 14 && lo >= 10) score += 0.1;
  }
  return Math.max(0.12, Math.min(0.99, score));
}

function hasFlushOrStraightDraw(cards: readonly PokerCard[]): boolean {
  if (cards.length < 4 || cards.length >= 7) return false;
  const suitCounts: Record<PokerSuit, number> = { S: 0, H: 0, D: 0, C: 0 };
  for (const c of cards) suitCounts[c.suit] += 1;
  if (Object.values(suitCounts).some((n) => n >= 4)) return true;

  const unique = Array.from(new Set(cards.map((c) => c.rank))).sort((a, b) => a - b);
  for (let i = 0; i <= unique.length - 4; i += 1) {
    if (unique[i + 3]! - unique[i]! <= 4) return true;
  }
  return false;
}

const BOT_BANTER = {
  raise: [
    'Bump it up lah!',
    'Pay to see the river!',
    'No scared money in Kowloon!',
    'Too cheap, raise!',
  ],
  allIn: [
    'ALL-IN!! Show me what you got!',
    'Huat ah! Everything in the middle!',
    'Go big or ride the plastic stool!',
  ],
  call: ['I call you, don’t bluff me.', 'Okay lah, I pay.', 'Let’s see next card…'],
  check: ['Check first.', 'Tap tap, your turn.', 'Free card? Shiok!'],
  fold: ['Aiyoh, rubbish cards.', 'Take it lah, next hand.', 'Too expensive for me!'],
};

function pickLine(list: readonly string[], rng: () => number): string {
  return list[Math.floor(rng() * list.length)]!;
}

export function choosePokerBotAction(
  state: PokerTableState,
  seat: PokerSeatIndex,
  rng: () => number = Math.random,
): { action: PokerAction; banter: string | null } {
  const legal = getLegalPokerActions(state, seat);
  const p = state.players[seat]!;
  const personality = p.personality ?? 'shark';

  const aggression = personality === 'maniac' ? 0.24 : personality === 'shark' ? 0.1 : -0.04;
  const looseness = personality === 'calling_station' ? 0.16 : personality === 'maniac' ? 0.12 : -0.04;

  let strength = 0.45;
  if (state.community.length < 3 && p.holeCards.length === 2) {
    strength = evaluatePreFlopStrength(p.holeCards[0]!, p.holeCards[1]!);
  } else {
    const allCards = [...p.holeCards, ...state.community];
    const ev = evaluateBestHand(allCards);
    const catMap = [0.24, 0.5, 0.72, 0.82, 0.88, 0.92, 0.96, 0.98, 0.99, 1.0];
    strength = (catMap[ev.category] ?? 0.24) + ((ev.kickers[0] ?? 2) / 14) * 0.08;
    if (ev.category <= 1 && hasFlushOrStraightDraw(allCards)) {
      strength += 0.13;
    }
  }

  // Slight noise + personality tilt
  const effective = Math.max(0.05, Math.min(1.0, strength + looseness + (rng() - 0.5) * 0.14));
  const potOdds =
    legal.callAmount > 0 ? legal.callAmount / Math.max(1, state.pot + legal.callAmount) : 0;
  const bluffRoll = rng();
  const wantsBluff =
    legal.canRaise &&
    ((personality === 'maniac' && bluffRoll < 0.22) ||
      (personality === 'shark' && bluffRoll < 0.11));

  const step = Math.max(5, state.smallBlind);
  const roundToStep = (val: number): number =>
    Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.round(val / step) * step));
  const spr = p.chips / Math.max(1, state.pot);
  const isPreflop = state.street === 'preflop';
  const facing3Bet = isPreflop && state.currentBet >= state.bigBlind * 5;

  // Monster hand or bold bluff -> SPR-aware Raise or All-In
  if (legal.canRaise && (effective >= 0.78 - aggression * 0.4 || wantsBluff)) {
    // Gate preflop open-shoves by SPR <= 2.5 or facing a 3-bet+, preventing absurd 40BB open-jams
    const wantsShove = isPreflop
      ? (effective >= 0.93 && (spr <= 2.5 || facing3Bet) && rng() < 0.55) ||
        (spr <= 1.6 && effective >= 0.82 && rng() < 0.65)
      : effective >= 0.93 && (spr <= 2.5 || rng() < 0.35);

    let sizedTarget: number;
    if (isPreflop) {
      if (state.currentBet <= state.bigBlind) {
        // Standard 2.5x–3.5x BB preflop open
        sizedTarget = roundToStep(state.bigBlind * (2.5 + rng() * 1.0));
      } else {
        // 3-bet / 4-bet sizing (~2.8x–3.3x facing bet)
        sizedTarget = roundToStep(state.currentBet * (2.75 + rng() * 0.55));
      }
    } else if (state.currentBet === 0) {
      // Standard 50%–75% pot postflop c-bet / value bet
      sizedTarget = roundToStep(state.pot * (0.5 + rng() * 0.25));
    } else {
      // Postflop raise (~60%–90% pot over current bet)
      sizedTarget = roundToStep(
        state.currentBet + Math.max(state.minRaiseDelta, state.pot * (0.6 + rng() * 0.3)),
      );
    }

    const target = wantsShove ? legal.maxRaiseTo : sizedTarget;
    const isAllIn = target >= legal.maxRaiseTo;
    return {
      action: { kind: 'raise', amount: target },
      banter: isAllIn
        ? pickLine(BOT_BANTER.allIn, rng)
        : rng() < 0.45
          ? pickLine(BOT_BANTER.raise, rng)
          : null,
    };
  }

  // Free check
  if (legal.canCheck) {
    // Occasionally stab-bet with medium strength
    if (legal.canRaise && effective >= 0.62 && rng() < 0.4 + aggression) {
      const stabRaw = isPreflop
        ? state.bigBlind * (2.5 + rng() * 1.0)
        : Math.max(state.bigBlind, state.pot * (0.5 + rng() * 0.22));
      const stab = roundToStep(stabRaw);
      return {
        action: { kind: 'raise', amount: stab },
        banter: rng() < 0.35 ? pickLine(BOT_BANTER.raise, rng) : null,
      };
    }
    return {
      action: { kind: 'check' },
      banter: rng() < 0.25 ? pickLine(BOT_BANTER.check, rng) : null,
    };
  }

  // Facing a bet: compare effective strength vs pot odds
  if (legal.canCall && (effective >= potOdds + 0.16 || legal.callAmount <= state.bigBlind)) {
    return {
      action: { kind: 'call' },
      banter: rng() < 0.3 ? pickLine(BOT_BANTER.call, rng) : null,
    };
  }

  return {
    action: { kind: 'fold' },
    banter: rng() < 0.35 ? pickLine(BOT_BANTER.fold, rng) : null,
  };
}

/**
 * Projects a server-authoritative PokerTableState for a specific viewer seat (or spectator when null).
 * - Always strips `deck` so clients never see undealt cards.
 * - Masks opponents' holeCards to [] during active betting while preserving `holeCardCount`.
 * - Reveals non-folded contenders' holeCards during showdown or all-in runout (folded opponents stay masked).
 */
export function sanitizePokerTableForViewer(
  state: PokerTableState,
  viewerSeat: PokerSeatIndex | null,
): PokerTableState {
  const revealContenders = state.street === 'showdown' || state.isAllInRunout;
  const players = state.players.map((p) => {
    const count = p.holeCardCount ?? p.holeCards.length;
    const canSee = p.seat === viewerSeat || (revealContenders && !p.folded);
    return {
      ...p,
      holeCardCount: count,
      holeCards: canSee ? [...p.holeCards] : [],
    };
  });

  return {
    ...state,
    deck: [],
    players,
  };
}
