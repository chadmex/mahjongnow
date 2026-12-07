import type {
  MatchIntegrityMode,
  ParlorStampSpec,
  RankTierId,
  RankTierInfo,
  RivalRecord,
  RulesetId,
  SeatIndex,
  ShopChipPack,
  StakeTierId,
  StakeTierSpec,
} from './types.js';

export const STARTING_CHIP_BALANCE = 2500;
export const STARTING_RANK_POINTS = 0;
export const AD_REPLENISH_CHIPS = 1500;
export const AD_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const AD_WATCH_DURATION_SEC = 12;
export const DAILY_PUZZLE_REWARD_CHIPS = 200;
export const DAILY_PUZZLE_RUNNERUP_CHIPS = 75;
export const DAILY_PUZZLE_STREAK_DAY7_BONUS = 300;
export const MIN_LOW_CHIPS_THRESHOLD = 400;
export const SOLO_BOT_RP_CAP = 1199;
export const PROMOTION_MATCH_WINDOW_RP = 35;

/**
 * 7 Bespoke Kowloon Parlor Seals (段位) — zero OS emojis.
 * Players start at Tier 1 (Tea Regular, 0 RP) so their very first wins earn a real promotion!
 * Tiers 2 & 3 act as Rank Floors to kill ladder anxiety; Tier 4+ requires real human competition.
 */
export const RANK_TIERS: readonly RankTierInfo[] = [
  {
    id: 'tea_regular',
    label: 'Tea Regular',
    chinese: '街坊茶客',
    sealChar: '茶',
    minRp: 0,
    isFloor: true,
    colorHex: '#a39683',
    accentHex: '#7d705e',
  },
  {
    id: 'parlor_hand',
    label: 'Parlor Hand',
    chinese: '竹館牌友',
    sealChar: '竹',
    minRp: 250,
    isFloor: true,
    colorHex: '#5ca987',
    accentHex: '#256e52',
  },
  {
    id: 'mong_kok_sharp',
    label: 'Mong Kok Sharp',
    chinese: '旺角快手',
    sealChar: '旺',
    minRp: 650,
    isFloor: true,
    colorHex: '#d4a653',
    accentHex: '#946e2b',
  },
  {
    id: 'table_tactician',
    label: 'Table Tactician',
    chinese: '執位師傅',
    sealChar: '師',
    minRp: 1200,
    colorHex: '#d46348',
    accentHex: '#9b3520',
  },
  {
    id: 'kowloon_boss',
    label: 'Kowloon Boss',
    chinese: '尖東雀霸',
    sealChar: '霸',
    minRp: 1900,
    colorHex: '#e09f3e',
    accentHex: '#8d5918',
  },
  {
    id: 'crimson_master',
    label: 'Crimson Master',
    chinese: '紅中宗師',
    sealChar: '中',
    minRp: 2800,
    colorHex: '#d43f33',
    accentHex: '#7f1d1d',
  },
  {
    id: 'kowloon_saint',
    label: 'Kowloon Saint',
    chinese: '九龍雀聖',
    sealChar: '聖',
    minRp: 3900,
    colorHex: '#f1c76e',
    accentHex: '#b37e1c',
  },
];

/**
 * 4 Authentic Kowloon Stake Rooms (雀館底注).
 * Gives bankroll real gameplay weight while guaranteeing zero hard-lockout via Street Free Table.
 */
export const STAKE_TIERS: readonly StakeTierSpec[] = [
  {
    id: 'street',
    name: 'Street Free Table',
    chinese: '街坊免費枱',
    subtitle: 'Zero risk · Starter chip payouts on wins',
    baseStake: 40,
    minBankroll: 0,
    minSealId: 'tea_regular',
    teaFeePct: 0,
    fourthPlaceRpPenalty: -5,
    accentHex: '#5ca987',
  },
  {
    id: 'mong_kok',
    name: 'Mong Kok Parlor',
    chinese: '旺角竹館',
    subtitle: 'Classic Kowloon stakes · Zero-sum seat settlement',
    baseStake: 100,
    minBankroll: 400,
    minSealId: 'tea_regular',
    teaFeePct: 0,
    fourthPlaceRpPenalty: -18,
    accentHex: '#d4a653',
  },
  {
    id: 'tst_vip',
    name: 'Tsim Sha Tsui VIP',
    chinese: '尖東貴賓廳',
    subtitle: 'High-stakes baize · Mong Kok Sharp Seal required',
    baseStake: 300,
    minBankroll: 2500,
    minSealId: 'mong_kok_sharp',
    teaFeePct: 5,
    fourthPlaceRpPenalty: -34,
    accentHex: '#d46348',
  },
  {
    id: 'dragon',
    name: 'Kowloon Dragon Room',
    chinese: '九龍龍頭局',
    subtitle: 'Top parlor stakes · Kowloon Boss Seal required',
    baseStake: 900,
    minBankroll: 12000,
    minSealId: 'kowloon_boss',
    teaFeePct: 5,
    fourthPlaceRpPenalty: -50,
    accentHex: '#f1c76e',
  },
];

/**
 * The Cashier Cage (帳房換碼) — mathematically honest value bonuses, zero emojis,
 * and optional tactile table craft unlocks (never pay-to-win Rank Seals!).
 */
export const SHOP_CHIP_PACKS: readonly ShopChipPack[] = [
  {
    id: 'tea_stake',
    name: 'Tea Stake Rack',
    chinese: '茶資碼盤',
    chips: 2500,
    bonusPct: 0,
    priceUsdCents: 199,
    priceDisplay: '$1.99',
  },
  {
    id: 'parlor_tray',
    name: 'Mong Kok Tray',
    chinese: '旺角碼盤',
    chips: 7500,
    bonusPct: 20,
    bonusLabel: '+20% Chips',
    priceUsdCents: 499,
    priceDisplay: '$4.99',
    popular: true,
  },
  {
    id: 'rosewood_box',
    name: 'VIP Rosewood Box',
    chinese: '貴賓木盒',
    chips: 18000,
    bonusPct: 44,
    bonusLabel: '+44% · Rosewood Felt',
    unlockCosmetic: { id: 'felt_rosewood', label: 'VIP Rosewood Felt' },
    priceUsdCents: 999,
    priceDisplay: '$9.99',
  },
  {
    id: 'dragon_case',
    name: 'Dragon Lacquer Case',
    chinese: '龍頭金匣',
    chips: 50000,
    bonusPct: 60,
    bonusLabel: '+60% · Gold Chip Stack',
    unlockCosmetic: { id: 'stack_gold', label: 'Engraved Gold 3D Chip Stack' },
    priceUsdCents: 2499,
    priceDisplay: '$24.99',
  },
];

/**
 * Parlor Seal Stamp Book (牌譜印章) — permanent collector vermilion ink stamps
 * earned strictly through live play feats (pinnable on player nameplates).
 */
export const PARLOR_STAMPS: readonly ParlorStampSpec[] = [
  { id: 'first_blood', chinese: '開門', label: 'Opening Hand', desc: 'Win your first hand at a parlor table' },
  { id: 'self_draw_ace', chinese: '自摸', label: 'Clean Self-Draw', desc: 'Win a hand by Tsumo self-draw' },
  { id: 'limit_hand', chinese: '滿貫', label: 'Limit Finisher', desc: 'Score an 8+ Fan / Mangan or higher hand' },
  { id: 'full_flush', chinese: '清一色', label: 'Pure Suit', desc: 'Complete a Full Flush hand' },
  { id: 'thirteen_orphans', chinese: '國士', label: 'Thirteen Orphans', desc: 'Win with Thirteen Orphans (國士無雙)' },
  { id: 'last_tile', chinese: '海底', label: 'Sea Bottom', desc: 'Win on the final draw or discard of the wall' },
  { id: 'hot_streak', chinese: '連莊', label: 'Three-Peat', desc: 'Win 3 hands in a row' },
  { id: 'iron_wall', chinese: '鐵壁', label: 'Iron Wall', desc: 'Finish an East-Wind match with 0 deal-ins' },
  { id: 'dragon_slayer', chinese: '屠龍', label: 'Dragon Slayer', desc: 'Win a hand in Tsim Sha Tsui VIP or Dragon Room' },
  { id: 'daily_scholar', chinese: '何切', label: 'Daily Scholar', desc: 'Solve 3 Daily 何切る puzzles in a row' },
];

/**
 * Ruleset Unit Normalizer: maps ~1 Standard Winning Hand Unit (1U) per ruleset
 * so HK Classic, Riichi, MCR, Taiwan-16, SG/MY, and ORAMA-18 settle to identical chip stakes!
 */
export const RULESET_UNIT_BASE: Record<RulesetId, number> = {
  'hk-136-v1': 64,
  'hk-new18': 64,
  'riichi': 3900,
  'tw-16': 100,
  'sg-my': 96,
  'mcr': 32,
  'orama-18': 48,
};

export function getShopPackById(packId: string): ShopChipPack | null {
  return SHOP_CHIP_PACKS.find((p) => p.id === packId) ?? null;
}

export function getStakeTier(id?: StakeTierId | string | null): StakeTierSpec {
  return STAKE_TIERS.find((t) => t.id === id) ?? STAKE_TIERS[0]!;
}

export function isValidStakeTierId(raw: unknown): raw is StakeTierId {
  return typeof raw === 'string' && STAKE_TIERS.some((t) => t.id === raw);
}

export function getRankTierIndex(id: RankTierId): number {
  const idx = RANK_TIERS.findIndex((t) => t.id === id);
  return idx >= 0 ? idx : 0;
}

export function getRankTierById(id: RankTierId): RankTierInfo {
  return RANK_TIERS.find((t) => t.id === id) ?? RANK_TIERS[0]!;
}

export function getRankTierForRp(rankPoints: number): {
  tier: RankTierInfo;
  nextTier: RankTierInfo | null;
  progressPct: number;
  isPromotionMatch: boolean;
} {
  const safeRp = Math.max(0, Math.floor(rankPoints));
  let idx = 0;
  for (let i = 0; i < RANK_TIERS.length; i += 1) {
    if (safeRp >= RANK_TIERS[i]!.minRp) {
      idx = i;
    }
  }
  const tier = RANK_TIERS[idx]!;
  const nextTier = RANK_TIERS[idx + 1] ?? null;
  if (!nextTier) {
    return { tier, nextTier: null, progressPct: 100, isPromotionMatch: false };
  }
  const span = Math.max(1, nextTier.minRp - tier.minRp);
  const progressPct = Math.max(0, Math.min(100, Math.round(((safeRp - tier.minRp) / span) * 100)));
  const isPromotionMatch = nextTier.minRp - safeRp <= PROMOTION_MATCH_WINDOW_RP;
  return { tier, nextTier, progressPct, isPromotionMatch };
}

export function canEnterStakeTier(
  tierId: StakeTierId,
  balance: number,
  rankPoints: number,
): { allowed: boolean; reason?: string } {
  const spec = getStakeTier(tierId);
  if (spec.id === 'street') return { allowed: true };
  const playerTier = getRankTierForRp(rankPoints).tier;
  const reqIdx = getRankTierIndex(spec.minSealId);
  const curIdx = getRankTierIndex(playerTier.id);
  if (curIdx < reqIdx) {
    const reqSpec = getRankTierById(spec.minSealId);
    return {
      allowed: false,
      reason: `Requires ${reqSpec.chinese} (${reqSpec.label}) Seal (${reqSpec.minRp.toLocaleString()} RP).`,
    };
  }
  if (balance < spec.minBankroll) {
    return {
      allowed: false,
      reason: `Requires at least ${spec.minBankroll.toLocaleString()} chips to sit at ${spec.name}.`,
    };
  }
  return { allowed: true };
}

/**
 * Computes normalized, zero-sum seat-to-seat Parlor Chip deltas across all 4 seats for one finished hand.
 * - Normalizes every ruleset via `RULESET_UNIT_BASE` so Riichi, HK, MCR, TW, SG, and ORAMA-18 share fair stakes.
 * - Fixes ORAMA-18's non-negative table scoring by settling relative to the 4-seat hand mean (`rawDelta - mean`).
 * - Street Free Table: zero risk for losers (`0` loss), modest starter payout for winner (`+60..+180`) so broke players can always grind back.
 * - Backroom Chaos rooms: capped playful chips (max ±120) so slapstick mechanics never break the parlor economy.
 */
export function computeHandChipSettlements(input: {
  rulesetId: RulesetId;
  stakeTier: StakeTierId;
  integrityMode: MatchIntegrityMode;
  stakeMultiplier?: 1 | 2;
  rawDeltas: Record<SeatIndex, number>;
  seatBalances: Record<SeatIndex, number>;
  winnerSeat: SeatIndex | null;
}): Record<SeatIndex, number> {
  const seats: SeatIndex[] = [0, 1, 2, 3];
  const spec = getStakeTier(input.stakeTier);
  const mult = input.stakeMultiplier === 2 ? 2 : 1;
  const unitBase = RULESET_UNIT_BASE[input.rulesetId] || 64;

  // 1. Normalize raw deltas (and center ORAMA-18 around its 4-seat mean to preserve zero-sum!)
  let centered: Record<SeatIndex, number> = { ...input.rawDeltas };
  if (input.rulesetId === 'orama-18') {
    const mean = (centered[0] + centered[1] + centered[2] + centered[3]) / 4;
    centered = {
      0: centered[0] - mean,
      1: centered[1] - mean,
      2: centered[2] - mean,
      3: centered[3] - mean,
    };
  }

  // 2. Backroom Chaos party mode: modest fun chips capped tightly
  if (input.integrityMode === 'backroom_chaos') {
    const out: Record<SeatIndex, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    for (const s of seats) {
      const units = centered[s] / unitBase;
      const clamped = Math.max(-60, Math.min(120, Math.round(units * 30)));
      out[s] = clamped < 0 ? -Math.min(Math.max(0, input.seatBalances[s]), Math.abs(clamped)) : clamped;
    }
    return out;
  }

  // 3. Street Free Table: never deduct chips from losers, still reward winner with modest starter chips
  if (spec.id === 'street') {
    const out: Record<SeatIndex, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    if (input.winnerSeat !== null) {
      const winUnits = Math.max(0.5, Math.min(4.5, Math.abs(centered[input.winnerSeat]) / unitBase));
      out[input.winnerSeat] = Math.round(Math.max(60, Math.min(180, winUnits * spec.baseStake)));
    }
    return out;
  }

  // 4. Staked Parlor Rooms (Mong Kok, TST VIP, Kowloon Dragon): exact zero-sum capped by losers' stacks
  const effectiveStake = spec.baseStake * mult;
  const proposed: Record<SeatIndex, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const s of seats) {
    const units = centered[s] / unitBase;
    // Cap extreme limit-hand swings at 8x baseStake per hand so one freak hand doesn't wipe a VIP bankroll
    const cappedUnits = Math.max(-8, Math.min(8, units));
    proposed[s] = Math.round(cappedUnits * effectiveStake);
  }

  // Clamp every loser at their actual available bankroll (never go negative)
  let totalCollectedFromLosers = 0;
  let totalPositiveDemand = 0;
  const finalDeltas: Record<SeatIndex, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const s of seats) {
    if (proposed[s] < 0) {
      const actualLoss = Math.min(Math.max(0, input.seatBalances[s]), Math.abs(proposed[s]));
      finalDeltas[s] = -actualLoss;
      totalCollectedFromLosers += actualLoss;
    } else if (proposed[s] > 0) {
      totalPositiveDemand += proposed[s];
    }
  }

  // Distribute collected pot proportionally to winners, applying optional parlor tea fee on VIP/Dragon
  if (totalPositiveDemand > 0 && totalCollectedFromLosers > 0) {
    const feeRate = spec.teaFeePct > 0 ? spec.teaFeePct / 100 : 0;
    const distributable = Math.floor(totalCollectedFromLosers * (1 - feeRate));
    for (const s of seats) {
      if (proposed[s] > 0) {
        finalDeltas[s] = Math.round((proposed[s] / totalPositiveDemand) * distributable);
      }
    }
  }

  return finalDeltas;
}

/**
 * Computes Competitive Rank Points (RP) change for a hand or East-Wind match completion.
 * - Backroom Chaos rooms always award 0 RP (competitive integrity firewall).
 * - Solo vs Bots scales RP by 0.45x and hard-caps at SOLO_BOT_RP_CAP (1,199 RP).
 * - Respects Rank Floors (Tea Regular, Parlor Hand, Mong Kok Sharp) and 1-match Rank Shield (保段符).
 */
export function applyCompetitiveRpTransition(input: {
  currentRp: number;
  rankShieldActive: boolean;
  integrityMode: MatchIntegrityMode;
  stakeTier: StakeTierId;
  humanCount: number;
  outcome: 'win' | 'draw';
  isWinner: boolean;
  dealtIn: boolean;
  isTenpaiOnDraw: boolean;
  winStreak: number;
  isMatchEnd?: boolean;
  matchPlacement?: 1 | 2 | 3 | 4;
  cleanDefenseMatch?: boolean;
}): {
  rpAfter: number;
  rpDelta: number;
  rankShieldActiveAfter: boolean;
  shieldSaved: boolean;
  shieldBroken: boolean;
} {
  if (input.integrityMode === 'backroom_chaos') {
    return {
      rpAfter: input.currentRp,
      rpDelta: 0,
      rankShieldActiveAfter: input.rankShieldActive,
      shieldSaved: false,
      shieldBroken: false,
    };
  }

  const tierInfo = getRankTierForRp(input.currentRp).tier;
  const stakeSpec = getStakeTier(input.stakeTier);
  const isSolo = input.humanCount < 2;
  const humanFactor = isSolo ? 0.45 : input.humanCount === 4 ? 1.25 : 1.0;
  // Starter momentum helps newcomers earn their first promotion smoothly in Tea Regular
  const starterMomentum = tierInfo.id === 'tea_regular' ? 1.4 : 1.0;

  let rawDelta = 0;
  if (input.outcome === 'draw') {
    rawDelta = input.isTenpaiOnDraw ? 8 : -2;
  } else if (input.isWinner) {
    const streakBonus = input.winStreak >= 2 ? Math.min(14, (input.winStreak - 1) * 5) : 0;
    rawDelta = Math.round((26 + streakBonus) * humanFactor * starterMomentum);
  } else if (input.dealtIn) {
    rawDelta = Math.round(Math.min(-10, stakeSpec.fourthPlaceRpPenalty * 0.6) * (isSolo ? 0.6 : 1));
  } else {
    rawDelta = -4;
  }

  // Match-End East-Wind Uma bonus/penalty (the real PvP climax!)
  if (input.isMatchEnd && input.matchPlacement) {
    const umaTable: Record<1 | 2 | 3 | 4, number> = {
      1: Math.round(42 * humanFactor * starterMomentum),
      2: Math.round(14 * humanFactor),
      3: -8,
      4: Math.round(stakeSpec.fourthPlaceRpPenalty * (isSolo ? 0.55 : 1)),
    };
    rawDelta += umaTable[input.matchPlacement];
    if (input.cleanDefenseMatch && input.matchPlacement <= 2) {
      rawDelta += 8; // Iron Wall clean defense reward
    }
  }

  let candidate = Math.max(0, input.currentRp + rawDelta);

  // Enforce Solo-vs-Bot cap: bots cannot push a player into Table Tactician (1,200+)
  if (isSolo && candidate > SOLO_BOT_RP_CAP && input.currentRp <= SOLO_BOT_RP_CAP) {
    candidate = SOLO_BOT_RP_CAP;
  }

  // Enforce Rank Floors & 1-Match Rank Shield (保段符)
  let shieldSaved = false;
  let shieldBroken = false;
  let nextShield = input.rankShieldActive;

  if (candidate < tierInfo.minRp) {
    if (tierInfo.isFloor) {
      candidate = tierInfo.minRp;
    } else if (!input.rankShieldActive) {
      // First time touching tier floor -> activate Rank Shield instead of instant demotion!
      candidate = tierInfo.minRp;
      nextShield = true;
      shieldSaved = true;
    } else {
      // Shield was already active and player lost again -> shield shatters, demote cleanly
      nextShield = false;
      shieldBroken = true;
    }
  } else if (input.rankShieldActive && candidate >= tierInfo.minRp + 15) {
    // Player climbed back above safety margin -> mend shield back to dormant ready state
    nextShield = false;
  }

  return {
    rpAfter: candidate,
    rpDelta: candidate - input.currentRp,
    rankShieldActiveAfter: nextShield,
    shieldSaved,
    shieldBroken,
  };
}

export function formatRivalWhisper(rival: RivalRecord | null | undefined): string | null {
  if (!rival) return null;
  const totalHands = rival.handsWonAgainst + rival.handsLostAgainst;
  if (totalHands < 2) return null;
  if (rival.netChips <= -300 || rival.fedRonCount >= rival.takenRonCount + 2) {
    return `Nemesis · ${rival.netChips >= 0 ? '+' : ''}${rival.netChips.toLocaleString()}`;
  }
  if (rival.netChips >= 300 || rival.takenRonCount >= rival.fedRonCount + 2) {
    return `Favored · +${rival.netChips.toLocaleString()}`;
  }
  return `H2H ${rival.handsWonAgainst}-${rival.handsLostAgainst}`;
}
