import { getWaitingTiles } from './evaluator.js';
import {
  ALL_TILE_KINDS,
  SEAT_WINDS,
  formatTileName,
  getNextDoraKind,
  getTileRank,
  getTileSuit,
  isDragonTile,
  isHonorTile,
  isSuitTile,
  makeSuitKind,
} from './tiles.js';
import type {
  BotPersonaId,
  ClientHandState,
  RulesetId,
  SeatIndex,
  TileKind,
  VrAvatarStyle,
  WindCode,
} from './types.js';

export interface BotPersonaProfile {
  id: BotPersonaId;
  name: string;
  title: string;
  avatar: VrAvatarStyle;
  playstyle: string;
  quips: {
    win: string[];
    fedRon: string[];
    hitByProp: string[];
    revenge: string[];
    pongOrChi: string[];
    grudge: string[];
  };
}

export const BOT_PERSONAS: Record<BotPersonaId, BotPersonaProfile> = {
  auntie_mei: {
    id: 'auntie_mei',
    name: 'Auntie Mei',
    title: 'Kowloon Speed Demon',
    avatar: { hat: 'crown', face: 'shades', shirtHex: '#b8324c' },
    playstyle: 'Fast Dragons & merciless slipper throws',
    quips: {
      win: [
        'AIYA! Pay up lah, Auntie never misses! 💅',
        'Eat that! Been waiting since turn 3, lah!',
        'Dim sum is on YOU tonight! 🥟',
      ],
      fedRon: [
        'WAH LAO EH!! Who threw that cursed tile?! 🩴',
        'Remember this face. Auntie is coming for your tiles next hand!',
        'Chey! Lucky draw only, next hand I cook you!',
      ],
      hitByProp: [
        'OI! You dare throw that at Auntie Mei?! Watch your back! 🩴',
        'Disrespecting your elders?! Slipper incoming!',
        'Hold my milk tea — you just made the grudge list! ☕',
      ],
      revenge: [
        'TAKE THAT BACK! Auntie Mei remembers EVERYTHING! 🩴💥',
        'Kowloon express delivery right to your forehead!',
        'Touch my hair again and I flip the whole parlor!',
      ],
      pongOrChi: [
        'PONG! Thank you very much, sweetie! 💨',
        'Mine now! Keep feeding Auntie!',
      ],
      grudge: [
        'Still staring at you for last round… 👀',
        'Auntie holds a grudge longer than a 10-hour mahjong marathon.',
      ],
    },
  },
  uncle_seng: {
    id: 'uncle_seng',
    name: 'Uncle Ah Seng',
    title: 'Superstitious Kopitiam Legend',
    avatar: { hat: 'straw', face: 'stache', shirtHex: '#2e7d52' },
    playstyle: 'Aggressive Pongs, 180° bad-luck chair spins',
    quips: {
      win: [
        'HUAT AH!! My incense blessed this whole table! 🪔🔥',
        'Told you sitting North brings pure feng shui, boy!',
        'Kopi-O kosong tastes sweeter when I collect your chips! ☕',
      ],
      fedRon: [
        'SIAO LIAO! Need to spin my chair 180° to reset the feng shui! 🪑',
        'Who touched my shoulder?! Bad juju!!',
        'Aiyo my wallet crying louder than a rooster! 🐓',
      ],
      hitByProp: [
        'EH BOY! My lucky straw hat!! Now my luck ruined!!',
        'You throw one more time, I call the Parlor Boss! 😤',
        'Wah, disrespectful young punk — eat my chicken! 🐔',
      ],
      revenge: [
        'OLD MAN STILL GOT AIM!! BOOM!! 💥',
        'Kopitiam justice served PIPING HOT! ☕',
        'Respect Uncle Seng’s feng shui!!',
      ],
      pongOrChi: [
        'PONG LAH! Full flush coming, tremble!!',
        'HO SEH! Exactly the tile Uncle prayed for!',
      ],
      grudge: [
        'Don’t think Uncle forgot your little stunt earlier… 🤨',
        'My chair is spinning and my anger is rising!',
      ],
    },
  },
  crypto_kenji: {
    id: 'crypto_kenji',
    name: 'Crypto-Bro Kenji',
    title: '100× Leverage Riichi Yoloer',
    avatar: { hat: 'propeller', face: 'shades', shirtHex: '#2563eb' },
    playstyle: 'All-in Riichi, chases Yakuman & throws cash',
    quips: {
      win: [
        'TO THE MOON!! Diamond hands NEVER fold! 🚀💎',
        'Get liquidated!! +1000% APY on that Tsumo!',
        'WAGMI — except whoever just fed me! 💸',
      ],
      fedRon: [
        'BRO I JUST GOT RUGPULLED!! 💀📉',
        'Stop-loss didn’t trigger!! Rigged wall!!',
        'Sending a bearish tomato straight to your portfolio! 🍅',
      ],
      hitByProp: [
        'Yo chill!! Not the designer shades!! 🕶️',
        'Shorting your entire bloodline right now!',
        'That’s FUD! Counter-slap deploying on-chain!',
      ],
      revenge: [
        'LIQUIDATED!! Margin call to your face! 💸💥',
        'Ratio + L + Slipper diff!! 🩴',
        'Never fade Kenji, bro!!',
      ],
      pongOrChi: [
        'Sniped that tile like a floor-price NFT! ⚡',
        'Buying the dip — CHI!',
      ],
      grudge: [
        'You’re on my liquidation watchlist, bro. 📉',
        'Revenge pump loading…',
      ],
    },
  },
  zen_siu: {
    id: 'zen_siu',
    name: 'Zen Siu',
    title: 'Calm Tea-House Tactician',
    avatar: { hat: 'frog', face: 'googly', shirtHex: '#5b4b8a' },
    playstyle: 'Ice-cold Genbutsu defense & silent Ron traps',
    quips: {
      win: [
        'Like still water… your discard flowed straight into my Ron. 🍵',
        'Breathe in. Breathe out. Hand over your points.',
        'Inner peace achieved (by emptying your stack). 🐸',
      ],
      fedRon: [
        'Fascinating. My third eye temporarily blinked. 👁️',
        'Even a calm pond ripples when someone plays THAT recklessly.',
        'I release my attachment to those points… mostly.',
      ],
      hitByProp: [
        'My zen aura is cracked. Expect a serene plunger soon. 🪠',
        'Peace was an option. You declined it.',
        'Namaste — now catch this flying tile. 🀄',
      ],
      revenge: [
        'Karma travels at 80 mph. 🪷💥',
        'Balanced the universe right across your cheek.',
        'Serenity restored.',
      ],
      pongOrChi: [
        'Mindfully claiming that tile. 🍵',
        'The tiles align in quiet harmony.',
      ],
      grudge: [
        'Quietly plotting your downfall over oolong tea… 🍵',
        'Karma has a long memory.',
      ],
    },
  },
  chef_gordon: {
    id: 'chef_gordon',
    name: 'Chef Gordon',
    title: 'Furious Michelin Trash-Talker',
    avatar: { hat: 'cone', face: 'clown', shirtHex: '#c0392b' },
    playstyle: 'Maximum loudness, merciless roasts & cream pies',
    quips: {
      win: [
        'FINALLY!! Some delicious bloody Mahjong!! 👨‍🍳🔥',
        'THAT HAND WAS MICHELIN THREE-STAR PERFECTION!',
        'Pack your knives and hand over your points!!',
      ],
      fedRon: [
        'IT’S BLOODY RAW!! HOW DID YOU DEAL INTO THAT?! 🤬',
        'WHAT ARE YOU?! AN IDIOT SANDWICH!! 🥪',
        'Shut the parlor down! Disgraceful tile!!',
      ],
      hitByProp: [
        'OH COME ON!! RIGHT IN THE FACE?! YOU DONKEY!!',
        'WHO THREW THAT PIE?! GET OUT OF MY KITCHEN!! 🥧',
        'That’s it — rubber chicken incoming!! 🐔',
      ],
      revenge: [
        'SEASONED TO PERFECTION!! RIGHT ON YOUR FOREHEAD!! 🥧💥',
        'THERE’S YOUR LAMB SAUCE!!',
        'DON’T MESS WITH THE HEAD CHEF!!',
      ],
      pongOrChi: [
        'YES CHEF!! PONG!! 🔥',
        'SERVICE!! Taking that tile NOW!',
      ],
      grudge: [
        'I’m watching every single discard you make, donkey… 👀',
        'You’re one bad tile away from a cream pie!',
      ],
    },
  },
};

export const DEFAULT_BOT_PERSONA_ORDER: readonly BotPersonaId[] = [
  'auntie_mei',
  'uncle_seng',
  'crypto_kenji',
  'zen_siu',
];

export const CAGE_MATCH_PERSONAS: readonly BotPersonaId[] = [
  'auntie_mei',
  'chef_gordon',
  'crypto_kenji',
  'uncle_seng',
];

export interface CoachSuggestion {
  mode: 'sensei' | 'devil';
  recommendedTileId: number | null;
  recommendedKind: TileKind | null;
  headline: string;
  advice: string;
  waits: TileKind[];
  liveOuts: number;
  safetyTag: 'SAFE' | 'NEUTRAL' | 'SPICY';
}

/**
 * Zero-cost local AI Hand Coach ("Pro Sensei" vs "Shoulder Devil") reading the real concealed hand,
 * melds, visible discards, and Riichi threats in 0ms with zero external API keys!
 */
export function analyzeHandForCoach(
  hand: ClientHandState,
  viewerSeat: SeatIndex,
  mode: 'sensei' | 'devil',
): CoachSuggestion {
  const me = hand.players[viewerSeat];
  const concealed = me?.concealed ?? [];
  if (!me || concealed.length === 0) {
    return {
      mode,
      recommendedTileId: null,
      recommendedKind: null,
      headline: mode === 'sensei' ? '🥋 Waiting for Hand' : '😈 Ready for Chaos',
      advice:
        mode === 'sensei'
          ? 'Observing opponents’ discards for safe tiles and suit reads.'
          : 'Throw a slipper while you wait — keep everyone tilted!',
      waits: [],
      liveOuts: 0,
      safetyTag: 'NEUTRAL',
    };
  }

  // Count visible non-claimed discards + exposed melds + dora indicators
  const visible = new Map<TileKind, number>();
  for (const s of [0, 1, 2, 3] as SeatIndex[]) {
    for (const d of hand.players[s].discards) {
      if (d.claimedBy !== null) continue;
      visible.set(d.tile.kind, (visible.get(d.tile.kind) ?? 0) + 1);
    }
    for (const m of hand.players[s].melds) {
      if (m.type !== 'kong_concealed' || s === viewerSeat) {
        for (const t of m.tiles) {
          visible.set(t.kind, (visible.get(t.kind) ?? 0) + 1);
        }
      }
    }
  }
  for (const ind of hand.doraIndicators) {
    visible.set(ind, (visible.get(ind) ?? 0) + 1);
  }

  const doraKinds = new Set(
    hand.rulesetId === 'riichi' ? hand.doraIndicators.map(getNextDoraKind) : [],
  );
  const riichiOpps = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) => s !== viewerSeat && hand.players[s].isRiichi,
  );
  // True multi-Riichi Genbutsu: must be safe against EVERY opponent currently in Riichi!
  const genbutsu = new Set<TileKind>();
  if (riichiOpps.length > 0) {
    const oppSafeSets = riichiOpps.map((oppSeat) => {
      const safe = new Set<TileKind>();
      for (const d of hand.players[oppSeat].discards) {
        safe.add(d.tile.kind);
      }
      return safe;
    });
    const first = oppSafeSets[0]!;
    for (const kind of first) {
      if (oppSafeSets.every((s) => s.has(kind))) {
        genbutsu.add(kind);
      }
    }
  }

  const requiredMelds = hand.rulesetId === 'tw-16' ? 5 : 4;
  const expectedReady = (requiredMelds - me.melds.length) * 3 + 1;

  // If currently waiting (13 or 16 tiles), report live Tenpai waits!
  if (concealed.length === expectedReady) {
    const waits = getWaitingTiles(concealed, me.melds.length, hand.rulesetId, me.melds);
    let liveOuts = 0;
    for (const w of waits) {
      const own = concealed.filter((t) => t.kind === w).length;
      liveOuts += Math.max(0, 4 - (visible.get(w) ?? 0) - own);
    }
    if (waits.length > 0) {
      const waitStr = waits.slice(0, 4).map(formatTileName).join(', ');
      return {
        mode,
        recommendedTileId: null,
        recommendedKind: null,
        headline:
          mode === 'sensei'
            ? `🥋 TENPAI! ${liveOuts} Live Out${liveOuts === 1 ? '' : 's'}`
            : `😈 ONE AWAY — SMELL BLOOD!`,
        advice:
          mode === 'sensei'
            ? `Waiting on ${waitStr} (${liveOuts} live remaining in wall/hands). Stay sharp for Ron or Tsumo!`
            : `You’re waiting on ${waitStr}! Stare aggressively at the table and manifest that Ron!`,
        waits,
        liveOuts,
        safetyTag: 'SAFE',
      };
    }
    return {
      mode,
      recommendedTileId: null,
      recommendedKind: null,
      headline: mode === 'sensei' ? '🥋 Building Shape' : '😈 Stir the Pot',
      advice:
        mode === 'sensei'
          ? 'Watch for middle-tile discards and track dead honors before deciding whether to call.'
          : 'Nobody suspects a reckless Pong! Call loudly to assert psychological dominance.',
      waits: [],
      liveOuts: 0,
      safetyTag: 'NEUTRAL',
    };
  }

  // If Tsumo win is immediately legal, tell the player to slam WIN right now!
  if (hand.legalActions.some((opt) => opt.action.type === 'win_tsumo')) {
    return {
      mode,
      recommendedTileId: null,
      recommendedKind: null,
      headline: mode === 'sensei' ? '🥋 TSUMO AVAILABLE — WIN NOW!' : '😈 SLAM THAT TSUMO!!',
      advice:
        mode === 'sensei'
          ? 'Your hand is complete! Hit Self-Draw (Tsumo) immediately to claim the pot.'
          : 'STOP THINKING AND HIT TSUMO!! Take everyone’s points and throw a cream pie!',
      waits: [],
      liveOuts: 0,
      safetyTag: 'SAFE',
    };
  }

  // Own discard turn (14 or 17 tiles): respect legal discard actions (e.g. Riichi locked drawn tile!)
  const legalDiscardIds = new Set<number>();
  for (const opt of hand.legalActions) {
    if (opt.action.type === 'discard' || opt.action.type === 'riichi') {
      legalDiscardIds.add(opt.action.tileId);
    }
  }
  const filtered =
    legalDiscardIds.size > 0
      ? concealed.filter((t) => legalDiscardIds.has(t.id))
      : concealed;
  const candidates = filtered.length > 0 ? filtered : concealed;

  const seatWind = SEAT_WINDS[viewerSeat];
  const scored = candidates.map((tile) => {
    const rem = concealed.filter((t) => t.id !== tile.id);
    const waits = getWaitingTiles(rem, me.melds.length, hand.rulesetId, me.melds);
    let liveOuts = 0;
    for (const w of waits) {
      const own = rem.filter((t) => t.kind === w).length;
      liveOuts += Math.max(0, 4 - (visible.get(w) ?? 0) - own);
    }

    // Simple connectedness / value score for non-tenpai hands
    let shape = waits.length > 0 ? 120 + liveOuts * 18 : 0;
    const kindCounts = new Map<TileKind, number>();
    for (const r of rem) kindCounts.set(r.kind, (kindCounts.get(r.kind) ?? 0) + 1);
    for (const [k, c] of kindCounts) {
      if (c >= 3) shape += 30;
      else if (c === 2) shape += 13;
      if (isSuitTile(k)) {
        const suit = getTileSuit(k)!;
        const rank = getTileRank(k)!;
        const n1 = makeSuitKind(suit, rank + 1);
        const n2 = makeSuitKind(suit, rank + 2);
        if (n1 && kindCounts.has(n1)) shape += 8;
        if (n2 && kindCounts.has(n2)) shape += 4;
      } else if (c === 1 && (isDragonTile(k) || k === seatWind || k === hand.prevalentWind)) {
        shape += 2;
      }
      if (doraKinds.has(k)) shape += 9 * c;
    }

    const deadSeen = visible.get(tile.kind) ?? 0;
    const isSafe = genbutsu.has(tile.kind) || (isHonorTile(tile.kind) && deadSeen >= 2);
    const isSpicy =
      !isSafe &&
      (doraKinds.has(tile.kind) ||
        (isSuitTile(tile.kind) &&
          (getTileRank(tile.kind) ?? 0) >= 4 &&
          (getTileRank(tile.kind) ?? 0) <= 6 &&
          deadSeen === 0));

    let senseiScore = shape + deadSeen * 0.6;
    if (riichiOpps.length > 0 && waits.length === 0) {
      senseiScore += isSafe ? 48 : isSpicy ? -22 : 0;
    }

    // Devil loves throwing spicy / chaotic tiles or pushing Tenpai recklessly
    const devilScore = (waits.length > 0 ? 90 + liveOuts * 10 : 0) + (isSpicy ? 35 : 0) - (isSafe ? 15 : 0);

    return {
      tile,
      waits,
      liveOuts,
      senseiScore,
      devilScore,
      safetyTag: (isSafe ? 'SAFE' : isSpicy ? 'SPICY' : 'NEUTRAL') as 'SAFE' | 'NEUTRAL' | 'SPICY',
    };
  });

  if (mode === 'sensei') {
    scored.sort((a, b) => b.senseiScore - a.senseiScore);
    const best = scored[0]!;
    const tileLabel = formatTileName(best.tile.kind);
    if (best.waits.length > 0) {
      const waitList = best.waits.slice(0, 4).map(formatTileName).join(', ');
      return {
        mode,
        recommendedTileId: best.tile.id,
        recommendedKind: best.tile.kind,
        headline: `🥋 Cut ${tileLabel} → TENPAI!`,
        advice: `Leaves ${best.liveOuts} live out${best.liveOuts === 1 ? '' : 's'} waiting on ${waitList}.${riichiOpps.length > 0 && best.safetyTag === 'SAFE' ? ' Bonus: Genbutsu safe!' : ''}`,
        waits: best.waits,
        liveOuts: best.liveOuts,
        safetyTag: best.safetyTag,
      };
    }
    return {
      mode,
      recommendedTileId: best.tile.id,
      recommendedKind: best.tile.kind,
      headline: `🥋 Cut ${tileLabel}`,
      advice:
        riichiOpps.length > 0 && best.safetyTag === 'SAFE'
          ? `Safe defensive cut against Riichi while preserving your strongest connected blocks.`
          : `Highest tile efficiency — drops an isolated tile while keeping your pairs, sequences, and Dora alive.`,
      waits: [],
      liveOuts: 0,
      safetyTag: best.safetyTag,
    };
  }

  // Shoulder Devil mode 😈
  scored.sort((a, b) => b.devilScore - a.devilScore);
  const spicyPick = scored[0]!;
  const tileLabel = formatTileName(spicyPick.tile.kind);
  return {
    mode,
    recommendedTileId: spicyPick.tile.id,
    recommendedKind: spicyPick.tile.kind,
    headline: spicyPick.waits.length > 0 ? `😈 Slam ${tileLabel} & PRAY!` : `😈 Yeet ${tileLabel} Right Now!`,
    advice:
      spicyPick.waits.length > 0
        ? `Cut ${tileLabel} to lock in Tenpai! Cowards fold — legends slam tiles and throw a slipper right after!`
        : riichiOpps.length > 0
          ? `Ignore that Riichi! Slam ${tileLabel} dead-center like you fear NOTHING! (Also slap them in VR Fun.)`
          : `Throw ${tileLabel} with maximum disrespect — assert alpha parlor energy!`,
    waits: spicyPick.waits,
    liveOuts: spicyPick.liveOuts,
    safetyTag: spicyPick.safetyTag,
  };
}

// ============================================================================
// Daily 60-Second "What Would You Discard?" (何切る / Nanikiru) Puzzles
// ============================================================================

export interface NanikiruPuzzle {
  id: number;
  title: string;
  rulesetId: RulesetId;
  seatWind: WindCode;
  roundWind: WindCode;
  doraIndicator?: TileKind;
  turn: number;
  hand: TileKind[];
  bestDiscard: TileKind;
  runnerUp?: TileKind;
  waitsAfterBest: TileKind[];
  explanation: string;
}

export const NANIKIRU_PUZZLES: readonly NanikiruPuzzle[] = [
  {
    id: 1,
    title: 'Classic Ryanmen vs Pair Trap',
    rulesetId: 'riichi',
    seatWind: 'S',
    roundWind: 'E',
    doraIndicator: '4p',
    turn: 6,
    hand: ['2m', '3m', '4m', '5p', '5p', '6p', '7p', '8p', '3s', '4s', '5s', '7s', '8s', '9m'],
    bestDiscard: '9m',
    runnerUp: '5p',
    waitsAfterBest: ['6s', '9s'],
    explanation:
      'Cutting isolated 9 Char gives instant Riichi Pinfu Tenpai waiting on 6s & 9s while keeping your Dora 5 Dot pair intact!',
  },
  {
    id: 2,
    title: 'Three-Sided Sanmenchan Breakthrough',
    rulesetId: 'riichi',
    seatWind: 'E',
    roundWind: 'E',
    doraIndicator: '2s',
    turn: 7,
    hand: ['2m', '3m', '4m', '5m', '6m', '2p', '3p', '4p', '6p', '6p', '3s', '4s', '5s', 'C'],
    bestDiscard: 'C',
    runnerUp: '2m',
    waitsAfterBest: ['1m', '4m', '7m'],
    explanation:
      'Dropping the lone Red Dragon unlocks a monster 3-sided 1m-4m-7m wait (up to 11 live outs!) with Pinfu + Dora 3s.',
  },
  {
    id: 3,
    title: 'Don’t Kill Your Flush!',
    rulesetId: 'hk-new18',
    seatWind: 'W',
    roundWind: 'E',
    turn: 8,
    hand: ['1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', 'F', 'F', 'F', '5p', '8s'],
    bestDiscard: '8s',
    waitsAfterBest: ['5p'],
    explanation:
      'Cut the stray 8 Bamboo immediately! You lock in Half Flush + Pure Straight + Green Dragon (7+ Fan!) waiting on 5p.',
  },
  {
    id: 4,
    title: 'Tanyao All-Simples Discipline',
    rulesetId: 'riichi',
    seatWind: 'N',
    roundWind: 'E',
    doraIndicator: '6m',
    turn: 5,
    hand: ['3m', '4m', '5m', '7m', '7m', '2p', '3p', '4p', '5p', '6p', '7p', '4s', '5s', '1s'],
    bestDiscard: '1s',
    runnerUp: '7m',
    waitsAfterBest: ['3s', '6s'],
    explanation:
      'Cut 1 Bamboo! Keeping 1s ruins All Simples (Tanyao); cutting it yields closed Tanyao + Pinfu + 2 Dora (7m pair) on 3s-6s!',
  },
  {
    id: 5,
    title: 'Hidden Seven Pairs vs Standard Wait',
    rulesetId: 'riichi',
    seatWind: 'S',
    roundWind: 'S',
    doraIndicator: '8s',
    turn: 9,
    hand: ['2m', '2m', '5m', '5m', '8m', '8m', '3p', '3p', '7p', '7p', '9s', '9s', 'B', '4s'],
    bestDiscard: '4s',
    runnerUp: 'B',
    waitsAfterBest: ['B'],
    explanation:
      'Cut 4 Bamboo and wait on the White Dragon for Seven Pairs + 2 Dora (9s)! Honor single-tile Chiitoi waits win Ron way more often than middle 4s.',
  },
  {
    id: 6,
    title: 'Big Three Dragons Ambition',
    rulesetId: 'sg-my',
    seatWind: 'E',
    roundWind: 'E',
    turn: 6,
    hand: ['C', 'C', 'C', 'F', 'F', 'F', 'B', 'B', '3m', '4m', '5m', '7p', '8p', '2s'],
    bestDiscard: '2s',
    runnerUp: '7p',
    waitsAfterBest: ['6p', '9p'],
    explanation:
      'Cut isolated 2 Bamboo! You stay Tenpai on 6p-9p for Small Three Dragons (3+ Tai), AND if you draw the 3rd White Dragon you can pivot to 5-Tai Max Big Three Dragons!',
  },
  {
    id: 7,
    title: 'Protect the Pure Double Chow (Iipeikou)',
    rulesetId: 'riichi',
    seatWind: 'W',
    roundWind: 'E',
    doraIndicator: '1m',
    turn: 7,
    hand: ['2m', '2m', '3m', '3m', '4m', '4m', '5p', '6p', '7p', '4s', '5s', '8s', '8s', 'W'],
    bestDiscard: 'W',
    waitsAfterBest: ['3s', '6s'],
    explanation:
      'Cut the lone West Wind! Your 223344m is both Pure Double Chow (Iipeikou) AND holds 2 Dora (2m), giving a huge 3s-6s Pinfu wait.',
  },
];

export function getDailyNanikiruPuzzle(dateKey?: string): {
  puzzle: NanikiruPuzzle;
  dayNumber: number;
  dateLabel: string;
} {
  const now = new Date();
  const key =
    dateKey ??
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  const idx = hash % NANIKIRU_PUZZLES.length;
  const epochDays = Math.floor(now.getTime() / 86_400_000) - 20_000;
  return {
    puzzle: NANIKIRU_PUZZLES[idx]!,
    dayNumber: Math.max(1, epochDays),
    dateLabel: key,
  };
}

export function buildNanikiruShareText(
  dayNumber: number,
  puzzle: NanikiruPuzzle,
  picked: TileKind,
  elapsedSec: number,
): string {
  const exact = picked === puzzle.bestDiscard;
  const close = !exact && puzzle.runnerUp === picked;
  const grade = exact ? '🟩 OPTIMAL!' : close ? '🟨 PLAYABLE' : '🟥 CHONBO!';
  const bar = exact ? '🀄🟩🟩🟩🏆' : close ? '🀄🟩🟨⬜✨' : '🀄🟥🟥⬜🩴';
  return [
    `MahjongNOW Daily 何切る #${dayNumber} (${elapsedSec}s)`,
    `${bar} ${grade}`,
    `My Cut: ${formatTileName(picked)}`,
    `Play free: https://mahjongnow.vercel.app`,
  ].join('\n');
}
