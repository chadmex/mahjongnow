import type { ClientRoomState, SeatIndex, SeatParticipant } from '@mahjongnow/engine';
import type { ChaosEventKind } from './useRoomSocket';

export type RankOrdinal = 1 | 2 | 3 | 4;

export interface SeatStanding {
  seat: SeatIndex;
  rank: RankOrdinal;
  score: number;
  prevRank: RankOrdinal;
  rankDelta: number;
  isLeader: boolean;
}

export interface TableStandings {
  bySeat: Record<SeatIndex, SeatStanding>;
  ordered: SeatStanding[];
  strictLeaderSeat: SeatIndex | null;
  crownTransferred: boolean;
  crownDefended: boolean;
  prevLeaderSeat: SeatIndex | null;
}

export function formatRankOrdinal(rank: RankOrdinal): string {
  return rank === 1 ? '1st' : rank === 2 ? '2nd' : rank === 3 ? '3rd' : '4th';
}

export function formatRankNumeral(rank: RankOrdinal): string {
  return rank === 1 ? 'I' : rank === 2 ? 'II' : rank === 3 ? 'III' : 'IV';
}

function rankScores(scores: Record<SeatIndex, number>): {
  ranks: Record<SeatIndex, RankOrdinal>;
  leader: SeatIndex | null;
} {
  const ordered = ([0, 1, 2, 3] as SeatIndex[]).sort((a, b) => {
    const diff = scores[b] - scores[a];
    return diff !== 0 ? diff : a - b;
  });
  const ranks = { 0: 1, 1: 2, 2: 3, 3: 4 } as Record<SeatIndex, RankOrdinal>;
  for (let i = 0; i < ordered.length; i += 1) {
    const s = ordered[i]!;
    if (i > 0 && scores[s] === scores[ordered[i - 1]!]!) {
      ranks[s] = ranks[ordered[i - 1]!]!;
    } else {
      ranks[s] = (i + 1) as RankOrdinal;
    }
  }
  const topSeat = ordered[0]!;
  const secondSeat = ordered[1]!;
  const leader = scores[topSeat] > scores[secondSeat] ? topSeat : null;
  return { ranks, leader };
}

export function computeSeatStandings(
  seats: Record<SeatIndex, SeatParticipant>,
  handDeltas?: Record<SeatIndex, number> | null,
): TableStandings {
  const curScores: Record<SeatIndex, number> = {
    0: seats[0].score,
    1: seats[1].score,
    2: seats[2].score,
    3: seats[3].score,
  };
  const prevScores: Record<SeatIndex, number> = handDeltas
    ? {
        0: seats[0].score - handDeltas[0],
        1: seats[1].score - handDeltas[1],
        2: seats[2].score - handDeltas[2],
        3: seats[3].score - handDeltas[3],
      }
    : curScores;

  const cur = rankScores(curScores);
  const prev = rankScores(prevScores);

  const bySeat = {} as Record<SeatIndex, SeatStanding>;
  for (const s of [0, 1, 2, 3] as SeatIndex[]) {
    const rank = cur.ranks[s];
    const prevRank = prev.ranks[s];
    bySeat[s] = {
      seat: s,
      rank,
      score: curScores[s],
      prevRank,
      rankDelta: prevRank - rank,
      isLeader: cur.leader === s,
    };
  }

  const ordered = ([0, 1, 2, 3] as SeatIndex[])
    .map((s) => bySeat[s])
    .sort((a, b) => a.rank - b.rank || b.score - a.score || a.seat - b.seat);

  const crownTransferred = cur.leader !== null && prev.leader !== cur.leader;
  const crownDefended = cur.leader !== null && prev.leader === cur.leader && Boolean(handDeltas);

  return {
    bySeat,
    ordered,
    strictLeaderSeat: cur.leader,
    crownTransferred,
    crownDefended,
    prevLeaderSeat: prev.leader,
  };
}

export interface PartySuperlative {
  id: string;
  sealChar: string;
  title: string;
  winnerName: string;
  detail: string;
  tone: 'gold' | 'crimson' | 'emerald' | 'chaos';
}

export function computeHandSuperlatives(
  room: ClientRoomState,
  standings: TableStandings,
): PartySuperlative[] {
  const awards: PartySuperlative[] = [];
  const hand = room.hand;
  const result = hand?.result;

  if (result?.type === 'win') {
    const winSeat = result.winner;
    const winName = room.seats[winSeat].name;
    const winStanding = standings.bySeat[winSeat];

    if (winStanding.rankDelta >= 2) {
      awards.push({
        id: 'comeback',
        sealChar: '逆',
        title: 'Table Surge',
        winnerName: winName,
        detail: `Climbed +${winStanding.rankDelta} places in one hand`,
        tone: 'gold',
      });
    } else if (result.winMethod === 'tsumo') {
      awards.push({
        id: 'tsumo_wizard',
        sealChar: '摸',
        title: 'Clean Self-Draw',
        winnerName: winName,
        detail: 'Pulled the winning tile straight off the wall',
        tone: 'emerald',
      });
    }

    if (result.fromSeat !== null) {
      awards.push({
        id: 'donor',
        sealChar: '銃',
        title: 'Tab Settler',
        winnerName: room.seats[result.fromSeat].name,
        detail: 'Dealt the winning discard across the felt',
        tone: 'crimson',
      });
    }

    if (hand) {
      const meldKing = ([0, 1, 2, 3] as SeatIndex[])
        .map((s) => ({ seat: s, count: hand.players[s].melds.length }))
        .sort((a, b) => b.count - a.count)[0];
      if (meldKing && meldKing.count >= 2) {
        awards.push({
          id: 'meld_gremlin',
          sealChar: '副',
          title: 'Open-Hand Driver',
          winnerName: room.seats[meldKing.seat].name,
          detail: `Exposed ${meldKing.count} open sets this hand`,
          tone: 'chaos',
        });
      }

      const riichiLoser = ([0, 1, 2, 3] as SeatIndex[]).find(
        (s) => s !== winSeat && hand.players[s].isRiichi,
      );
      if (riichiLoser !== undefined) {
        awards.push({
          id: 'riichi_sponsor',
          sealChar: '立',
          title: 'Stick Contributor',
          winnerName: room.seats[riichiLoser].name,
          detail: 'Left a fresh 1,000-pt Riichi stick in the pot',
          tone: 'crimson',
        });
      }
    }
  }

  return awards.slice(0, 2);
}

export type ArcadeItemId =
  | 'blue_shell'
  | 'lightning_shrink'
  | 'blooper_ink'
  | 'rainbow_star'
  | 'banana_slip'
  | 'golden_cat';

export interface ArcadeItemDef {
  id: ArcadeItemId;
  chaosKind: ChaosEventKind;
  sealChar: string;
  chinese: string;
  name: string;
  shortDesc: string;
  rarity: 'common' | 'rare' | 'jackpot';
  autoLeaderTarget?: boolean;
  selfBuff?: boolean;
  /** Rubber-band fortune-stick weights by standing rank (1st -> 4th) */
  weightsByRank: Record<RankOrdinal, number>;
}

/**
 * Kowloon Parlor Kau Cim Fortune Stick Pool (籤筒) — authentic Hong Kong cinema mischief,
 * zero borrowed Nintendo/GTA names or raw OS emojis.
 */
export const ARCADE_ITEMS: readonly ArcadeItemDef[] = [
  {
    id: 'blue_shell',
    chaosKind: 'blue_shell',
    sealChar: '追',
    chinese: '追數紅封',
    name: 'Debt Collector Envelope',
    shortDesc: 'Tracks down 1st place and collects a parlor surcharge.',
    rarity: 'jackpot',
    autoLeaderTarget: true,
    weightsByRank: { 1: 4, 2: 18, 3: 32, 4: 38 },
  },
  {
    id: 'lightning_shrink',
    chaosKind: 'lightning_shrink',
    sealChar: '雷',
    chinese: '雷公符',
    name: 'Thunder Talisman',
    shortDesc: 'Jolts the room and shrinks rival regulars to pint-size.',
    rarity: 'jackpot',
    weightsByRank: { 1: 6, 2: 14, 3: 24, 4: 28 },
  },
  {
    id: 'rainbow_star',
    chaosKind: 'rainbow_star',
    sealChar: '護',
    chinese: '護身玉牌',
    name: 'Temple Jade Ward',
    shortDesc: '10s golden incense barrier that deflects incoming props.',
    rarity: 'rare',
    selfBuff: true,
    weightsByRank: { 1: 14, 2: 18, 3: 20, 4: 18 },
  },
  {
    id: 'blooper_ink',
    chaosKind: 'blooper_ink',
    sealChar: '辣',
    chinese: '特辣辣椒油',
    name: 'Hot Chili Oil Splash',
    shortDesc: 'Splatters dim sum chili oil across rivals’ view.',
    rarity: 'rare',
    weightsByRank: { 1: 22, 2: 20, 3: 12, 4: 8 },
  },
  {
    id: 'banana_slip',
    chaosKind: 'banana_slip',
    sealChar: '茶',
    chinese: '倒瀉絲襪奶茶',
    name: 'Spilled Milk Tea',
    shortDesc: 'Spins a rival’s lacquer chair and tilts their camera.',
    rarity: 'common',
    weightsByRank: { 1: 30, 2: 16, 3: 6, 4: 4 },
  },
  {
    id: 'golden_cat',
    chaosKind: 'golden_cat',
    sealChar: '財',
    chinese: '銅鑄招財貓',
    name: 'Brass Beckoning Cat',
    shortDesc: 'Triggers a house brass-coin shower for your seat.',
    rarity: 'rare',
    selfBuff: true,
    weightsByRank: { 1: 24, 2: 14, 3: 6, 4: 4 },
  },
];

export function rollRubberBandItem(rank: RankOrdinal, rng = Math.random): ArcadeItemDef {
  let total = 0;
  for (const item of ARCADE_ITEMS) {
    total += item.weightsByRank[rank];
  }
  let cursor = rng() * total;
  for (const item of ARCADE_ITEMS) {
    cursor -= item.weightsByRank[rank];
    if (cursor <= 0) return item;
  }
  return ARCADE_ITEMS[0]!;
}
