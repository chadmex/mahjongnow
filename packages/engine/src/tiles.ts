import type {
  AnimalKind,
  DragonCode,
  OramaFlowerKind,
  SeatIndex,
  Suit,
  TileInstance,
  TileKind,
  WindCode,
} from './types.js';

export const ANIMAL_KINDS: readonly AnimalKind[] = ['cat', 'mouse', 'rooster', 'centipede'] as const;

export const ORAMA_FLOWER_KINDS: readonly OramaFlowerKind[] = [
  'f_r1',
  'f_r2',
  'f_r3',
  'f_r4',
  'f_b1',
  'f_b2',
  'f_b3',
  'f_b4',
] as const;

export const ORAMA_FLOWER_LABELS: Record<
  OramaFlowerKind,
  { color: 'red' | 'black'; num: 1 | 2 | 3 | 4; zh: string; en: string; id: string }
> = {
  f_r1: { color: 'red', num: 1, zh: '春1', en: 'Red Flower 1 (Spring)', id: 'Bunga Merah 1 (Semi)' },
  f_r2: { color: 'red', num: 2, zh: '夏2', en: 'Red Flower 2 (Summer)', id: 'Bunga Merah 2 (Panas)' },
  f_r3: { color: 'red', num: 3, zh: '秋3', en: 'Red Flower 3 (Autumn)', id: 'Bunga Merah 3 (Gugur)' },
  f_r4: { color: 'red', num: 4, zh: '冬4', en: 'Red Flower 4 (Winter)', id: 'Bunga Merah 4 (Dingin)' },
  f_b1: { color: 'black', num: 1, zh: '梅1', en: 'Black Flower 1 (Plum)', id: 'Bunga Hitam 1 (Plum)' },
  f_b2: { color: 'black', num: 2, zh: '蘭2', en: 'Black Flower 2 (Orchid)', id: 'Bunga Hitam 2 (Anggrek)' },
  f_b3: { color: 'black', num: 3, zh: '菊3', en: 'Black Flower 3 (Chrysanthemum)', id: 'Bunga Hitam 3 (Krisan)' },
  f_b4: { color: 'black', num: 4, zh: '竹4', en: 'Black Flower 4 (Bamboo)', id: 'Bunga Hitam 4 (Bambu)' },
};

export const ANIMAL_LABELS: Record<AnimalKind, { emoji: string; en: string; zh: string }> = {
  cat: { emoji: '🐱', en: 'Cat', zh: '貓' },
  mouse: { emoji: '🐭', en: 'Mouse', zh: '鼠' },
  rooster: { emoji: '🐓', en: 'Rooster', zh: '雞' },
  centipede: { emoji: '🐛', en: 'Centipede', zh: '蜈蚣' },
};

export const SUIT_RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export const SUITS: readonly Suit[] = ['m', 'p', 's'] as const;
export const WINDS: readonly WindCode[] = ['E', 'S', 'W', 'N'] as const;
export const DRAGONS: readonly DragonCode[] = ['C', 'F', 'B'] as const;

export const ALL_TILE_KINDS: readonly TileKind[] = [
  '1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m',
  '1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p',
  '1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s',
  'E', 'S', 'W', 'N',
  'C', 'F', 'B',
] as const;

export const TILE_KIND_INDEX: Record<TileKind, number> = /*#__PURE__*/ Object.fromEntries(
  ALL_TILE_KINDS.map((kind, idx) => [kind, idx]),
) as Record<TileKind, number>;

export const SEAT_WINDS: Record<SeatIndex, WindCode> = {
  0: 'E',
  1: 'S',
  2: 'W',
  3: 'N',
};

export const WIND_LABELS: Record<WindCode, { en: string; zh: string }> = {
  E: { en: 'East', zh: '東' },
  S: { en: 'South', zh: '南' },
  W: { en: 'West', zh: '西' },
  N: { en: 'North', zh: '北' },
};

export const DRAGON_LABELS: Record<DragonCode, { en: string; zh: string }> = {
  C: { en: 'Red Dragon', zh: '中' },
  F: { en: 'Green Dragon', zh: '發' },
  B: { en: 'White Dragon', zh: '白' },
};

export function isSuitTile(kind: TileKind): boolean {
  return kind.length === 2;
}

export function isWindTile(kind: TileKind): kind is WindCode {
  return kind === 'E' || kind === 'S' || kind === 'W' || kind === 'N';
}

export function isDragonTile(kind: TileKind): kind is DragonCode {
  return kind === 'C' || kind === 'F' || kind === 'B';
}

export function isHonorTile(kind: TileKind): boolean {
  return !isSuitTile(kind);
}

export function isTerminalTile(kind: TileKind): boolean {
  if (!isSuitTile(kind)) return false;
  const r = Number(kind[0]);
  return r === 1 || r === 9;
}

export function isTerminalOrHonor(kind: TileKind): boolean {
  return isHonorTile(kind) || isTerminalTile(kind);
}

export function isSimpleTile(kind: TileKind): boolean {
  if (!isSuitTile(kind)) return false;
  const r = Number(kind[0]);
  return r >= 2 && r <= 8;
}

export const GREEN_TILE_KINDS = /*#__PURE__*/ new Set<TileKind>(['2s', '3s', '4s', '6s', '8s', 'F']);
export const REVERSIBLE_TILE_KINDS = /*#__PURE__*/ new Set<TileKind>([
  '1p', '2p', '3p', '4p', '5p', '8p', '9p',
  '2s', '4s', '5s', '6s', '8s', '9s',
  'B',
]);
export const THIRTEEN_ORPHAN_KINDS: readonly TileKind[] = [
  '1m', '9m', '1p', '9p', '1s', '9s',
  'E', 'S', 'W', 'N', 'C', 'F', 'B',
] as const;

/** Given a Riichi Dora indicator tile, returns the actual Dora tile kind */
export function getNextDoraKind(indicator: TileKind): TileKind {
  if (isSuitTile(indicator)) {
    const suit = indicator[1] as Suit;
    const rank = Number(indicator[0]);
    const nextRank = rank === 9 ? 1 : rank + 1;
    return `${nextRank}${suit}` as TileKind;
  }
  // Winds: E -> S -> W -> N -> E
  if (indicator === 'E') return 'S';
  if (indicator === 'S') return 'W';
  if (indicator === 'W') return 'N';
  if (indicator === 'N') return 'E';
  // Dragons: White (B) -> Green (F) -> Red (C) -> White (B)
  if (indicator === 'B') return 'F';
  if (indicator === 'F') return 'C';
  return 'B';
}

export function getTileSuit(kind: TileKind): Suit | null {
  if (!isSuitTile(kind)) return null;
  return kind[1] as Suit;
}

export function getTileRank(kind: TileKind): number | null {
  if (!isSuitTile(kind)) return null;
  return Number(kind[0]);
}

export function makeSuitKind(suit: Suit, rank: number): TileKind | null {
  if (rank < 1 || rank > 9) return null;
  return `${rank}${suit}` as TileKind;
}

export function compareTileKind(a: TileKind, b: TileKind): number {
  return TILE_KIND_INDEX[a] - TILE_KIND_INDEX[b];
}

export function sortTiles(tiles: readonly TileInstance[]): TileInstance[] {
  return [...tiles].sort((a, b) => {
    const diff = compareTileKind(a.kind, b.kind);
    return diff !== 0 ? diff : a.id - b.id;
  });
}

export function formatTileName(kind: TileKind): string {
  if (isWindTile(kind)) {
    return `${WIND_LABELS[kind].en} Wind (${WIND_LABELS[kind].zh})`;
  }
  if (isDragonTile(kind)) {
    return `${DRAGON_LABELS[kind].en} (${DRAGON_LABELS[kind].zh})`;
  }
  const rank = getTileRank(kind)!;
  const suit = getTileSuit(kind)!;
  const suitName = suit === 'm' ? 'Char' : suit === 'p' ? 'Dot' : 'Bamboo';
  return `${rank} ${suitName}`;
}

export function formatTileShort(kind: TileKind): string {
  if (isWindTile(kind)) return WIND_LABELS[kind].en;
  if (isDragonTile(kind)) return DRAGON_LABELS[kind].en.replace(' Dragon', '');
  const rank = getTileRank(kind)!;
  const suit = getTileSuit(kind)!;
  return `${rank}${suit === 'm' ? 'W' : suit === 'p' ? 'D' : 'B'}`;
}

export function createFullDeck(): TileInstance[] {
  const deck: TileInstance[] = [];
  let id = 0;
  for (const kind of ALL_TILE_KINDS) {
    for (let copy = 0; copy < 4; copy += 1) {
      deck.push({ id, kind });
      id += 1;
    }
  }
  return deck;
}

export function shuffleWall(rng: () => number = Math.random): TileInstance[] {
  const deck = createFullDeck();
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = deck[i]!;
    deck[i] = deck[j]!;
    deck[j] = tmp;
  }
  return deck;
}

/** Deterministic seeded PRNG (FNV-1a hash + Mulberry32) for "Replay This Exact Wall" share links! */
export function createSeededRng(seed: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = (h >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateWallSeed(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)]!;
  }
  return out;
}

export function nextSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 1) % 4) as SeatIndex;
}

export function seatDistance(from: SeatIndex, to: SeatIndex): number {
  return (to - from + 4) % 4;
}

/** Authentic Mahjong wall-break seat counter-clockwise from Dealer: 1/5/9/13/17=E, 2/6/10/14/18=S, 3/7/11/15=W, 4/8/12/16=N */
export function computeDiceWallBreakSeat(
  dice: readonly number[],
  dealerSeat: SeatIndex = 0,
): SeatIndex {
  const sum = dice.reduce((acc, v) => acc + v, 0);
  if (sum <= 0) return dealerSeat;
  return ((dealerSeat + ((sum - 1) % 4)) % 4) as SeatIndex;
}

/** PB ORAMA 108 Penanda Joker -> active Wildcard Joker tile (one rank/step above indicator in same group) */
export function getOramaJokerKind(indicator: TileKind): TileKind {
  return getNextDoraKind(indicator);
}
