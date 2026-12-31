import type { RulesetId, RulesetMeta, TurnTimerPreset, TurnTimerPresetSpec } from './types.js';

export const RULESET_LIST: readonly RulesetMeta[] = [
  {
    id: 'hk-136-v1',
    shortName: 'HK Classic',
    name: 'Hong Kong Classic (144-Tile · Flowers · 0 Min Fan)',
    chinese: '港式舊章',
    tagline: '0 Min Fan · 8 Flowers/Seasons · Fast classic 4 melds + 1 pair · 13 Orphans limit',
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
    hasFlowers: true,
  },
  {
    id: 'hk-new18',
    shortName: 'HK New 18',
    name: 'Hong Kong New 18 (十八番 · Flowers · 3 Min Fan)',
    chinese: '港式新章',
    tagline: '3 Min Fan · 8 Flowers/Seasons · 18-Fan Cap · Seven Pairs & 13 Orphans',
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
    hasFlowers: true,
  },
  {
    id: 'sg-my',
    shortName: 'SG / MY',
    name: 'Singapore & Malaysia (星馬麻將 · Flowers & Animals)',
    chinese: '星馬麻將',
    tagline: '148 Tiles · 8 Flowers + 4 Animals Instant Payout · 1–5 Tai · Shooter Pays',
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
    hasFlowers: true,
  },
  {
    id: 'tw-16',
    shortName: 'Taiwan 16',
    name: 'Taiwanese 16-Tile (台灣16張 · Flowers · 5 Melds + Pair)',
    chinese: '台灣16張',
    tagline: '16-Tile Hand · 8 Flowers/Seasons · 16-Tile Dead Wall (鐵八墩) · 連莊拉莊 2N+1 Tai',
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
    hasFlowers: true,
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
    name: 'Chinese Official MCR (國標 · Flowers · 8 Fan Min)',
    chinese: '國標麻將',
    tagline: '8 Fan Min · 8 Flowers (+1 Fan each) · Competition 81-Pattern Scoring',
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
    hasFlowers: true,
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

export const RULESET_MAP: Record<RulesetId, RulesetMeta> = /*#__PURE__*/ Object.fromEntries(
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

export const TURN_TIMER_PRESETS: Record<TurnTimerPreset, TurnTimerPresetSpec> = {
  off: {
    id: 'off',
    label: 'Unlimited',
    labelId: 'Tanpa Batas',
    chinese: '無限時',
    turnMs: 0,
    claimMs: 12_000,
  },
  blitz: {
    id: 'blitz',
    label: '15s Blitz',
    labelId: '15d Kilat',
    chinese: '15秒快棋',
    turnMs: 15_000,
    claimMs: 8_000,
  },
  standard: {
    id: 'standard',
    label: '25s Classic',
    labelId: '25d Standar',
    chinese: '25秒標準',
    turnMs: 25_000,
    claimMs: 12_000,
  },
  relaxed: {
    id: 'relaxed',
    label: '45s Tea',
    labelId: '45d Santai',
    chinese: '45秒慢茶',
    turnMs: 45_000,
    claimMs: 15_000,
  },
  orama_beginner: {
    id: 'orama_beginner',
    label: 'ORAMA 8s (Pemula)',
    labelId: 'ORAMA 8d Pemula',
    chinese: 'ORAMA 8秒入門',
    turnMs: 8_000,
    claimMs: 4_500,
    extensionCount: 2,
    extensionMs: 15_000,
  },
  orama_pro: {
    id: 'orama_pro',
    label: 'ORAMA 5s (Kejuaraan)',
    labelId: 'ORAMA 5d Kejuaraan',
    chinese: 'ORAMA 5秒賽制',
    turnMs: 5_000,
    claimMs: 3_500,
    extensionCount: 2,
    extensionMs: 15_000,
  },
};

export const TURN_TIMER_PRESET_LIST: readonly TurnTimerPresetSpec[] = [
  TURN_TIMER_PRESETS.blitz,
  TURN_TIMER_PRESETS.standard,
  TURN_TIMER_PRESETS.relaxed,
  TURN_TIMER_PRESETS.orama_beginner,
  TURN_TIMER_PRESETS.orama_pro,
  TURN_TIMER_PRESETS.off,
];

export function isValidTurnTimerPreset(value: unknown): value is TurnTimerPreset {
  return (
    value === 'off' ||
    value === 'blitz' ||
    value === 'standard' ||
    value === 'relaxed' ||
    value === 'orama_beginner' ||
    value === 'orama_pro'
  );
}
