import type { RulesetId, RulesetMeta } from './types.js';

export const RULESET_LIST: readonly RulesetMeta[] = [
  {
    id: 'hk-136-v1',
    shortName: 'HK Classic',
    name: 'Hong Kong Classic (136-Tile · 0 Min Fan)',
    chinese: '港式舊章',
    tagline: '0 Min Fan · Fast classic 4 melds + 1 pair · 13 Orphans limit',
    unitLabel: 'Fan',
    startingScore: 1000,
    minScoreToWin: 0,
    supportsRiichi: false,
    supportsSpecialHands: true,
    deadWallSize: 0,
    roundTargetHands: null,
    startingHandSize: 13,
    requiredMelds: 4,
    diceCount: 3,
  },
  {
    id: 'hk-new18',
    shortName: 'HK New 18',
    name: 'Hong Kong New 18 (十八番 · 3 Min Fan)',
    chinese: '港式新章',
    tagline: '3 Min Fan · 18-Fan Cap · Seven Pairs & 13 Orphans',
    unitLabel: 'Fan',
    startingScore: 1000,
    minScoreToWin: 3,
    supportsRiichi: false,
    supportsSpecialHands: true,
    deadWallSize: 0,
    roundTargetHands: null,
    startingHandSize: 13,
    requiredMelds: 4,
    diceCount: 3,
  },
  {
    id: 'sg-my',
    shortName: 'SG / MY',
    name: 'Singapore & Malaysia (星馬麻將 · 1–5 Tai + Animals)',
    chinese: '星馬麻將',
    tagline: '1–5 Tai · Cat/Mouse/Rooster/Centipede Instant Payout · Shooter Pays',
    unitLabel: 'Tai',
    startingScore: 1000,
    minScoreToWin: 1,
    supportsRiichi: false,
    supportsSpecialHands: true,
    deadWallSize: 0,
    roundTargetHands: null,
    startingHandSize: 13,
    requiredMelds: 4,
    diceCount: 3,
    hasAnimals: true,
  },
  {
    id: 'tw-16',
    shortName: 'Taiwan 16',
    name: 'Taiwanese 16-Tile (台灣16張 · 5 Melds + Pair)',
    chinese: '台灣16張',
    tagline: '16-Tile Hand · 16-Tile Dead Wall (鐵八墩) · 連莊拉莊 2N+1 Tai',
    unitLabel: 'Tai',
    startingScore: 1000,
    minScoreToWin: 0,
    supportsRiichi: false,
    supportsSpecialHands: false,
    deadWallSize: 16,
    roundTargetHands: null,
    startingHandSize: 16,
    requiredMelds: 5,
    diceCount: 3,
  },
  {
    id: 'riichi',
    shortName: 'Riichi',
    name: 'Japanese Riichi (立直麻雀 · 1 Yaku Min)',
    chinese: '日本立直',
    tagline: '25k Start · 14-Tile Dead Wall · Riichi, Dora, Ura-Dora & Furiten',
    unitLabel: 'Han',
    startingScore: 25000,
    minScoreToWin: 1,
    supportsRiichi: true,
    supportsSpecialHands: true,
    deadWallSize: 14,
    roundTargetHands: null,
    startingHandSize: 13,
    requiredMelds: 4,
    diceCount: 2,
  },
  {
    id: 'mcr',
    shortName: 'MCR',
    name: 'Chinese Official MCR (國標 · 8 Fan Min)',
    chinese: '國標麻將',
    tagline: '8 Fan Min · Competition 81-Pattern Scoring',
    unitLabel: 'Fan',
    startingScore: 500,
    minScoreToWin: 8,
    supportsRiichi: false,
    supportsSpecialHands: true,
    deadWallSize: 0,
    roundTargetHands: null,
    startingHandSize: 13,
    requiredMelds: 4,
    diceCount: 2,
  },
  {
    id: 'orama-18',
    shortName: 'ORAMA 108',
    name: 'Indonesia PB ORAMA 108 (Kejuaraan 2026 · 5 Pt Min)',
    chinese: '印尼ORAMA 108',
    tagline: '144 Tiles (8 Flowers + Joker) · 8 Games · Non-Negative ×8 / ×6 + Direct Quads',
    unitLabel: 'Pts',
    startingScore: 0,
    minScoreToWin: 5,
    supportsRiichi: false,
    supportsSpecialHands: true,
    deadWallSize: 1,
    roundTargetHands: 8,
    startingHandSize: 13,
    requiredMelds: 4,
    diceCount: 3,
    hasFlowers: true,
    hasJokers: true,
  },
] as const;

export const RULESET_MAP: Record<RulesetId, RulesetMeta> = Object.fromEntries(
  RULESET_LIST.map((r) => [r.id, r]),
) as Record<RulesetId, RulesetMeta>;

export function isValidRulesetId(value: unknown): value is RulesetId {
  return (
    value === 'hk-136-v1' ||
    value === 'hk-new18' ||
    value === 'sg-my' ||
    value === 'tw-16' ||
    value === 'riichi' ||
    value === 'mcr' ||
    value === 'orama-18'
  );
}

export function getRulesetMeta(id: RulesetId): RulesetMeta {
  return RULESET_MAP[id] ?? RULESET_MAP['hk-136-v1'];
}
