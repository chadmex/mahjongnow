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
    title: 'Kowloon Speed Regular',
    avatar: { hat: 'crown', face: 'shades', shirtHex: '#b8324c' },
    playstyle: 'Fast Dragons and ruthless early pressure',
    quips: {
      win: [
        'Pay up lah — Auntie read that wait three turns ago.',
        'Tea and dim sum are on your tab tonight.',
        'Never leave a middle tile hanging in Kowloon.',
      ],
      fedRon: [
        'Aiyo, that tile had a curse on it. Remember this face.',
        'Lucky draw only. Next hand Auntie collects double.',
        'One slip and you act like you own the street.',
      ],
      hitByProp: [
        'You dare throw that across Auntie Mei’s table? Watch your slippers.',
        'Respect your elders, or the whole rack flies next.',
        'Hold my milk tea — you just made the ledger.',
      ],
      revenge: [
        'Kowloon express delivery, straight across the felt.',
        'Auntie forgets nothing. Consider the ledger balanced.',
        'Touch my lacquer chair again and see what happens.',
      ],
      pongOrChi: [
        'Pong. Thank you kindly for the service.',
        'Mine now. Keep feeding this side of the table.',
      ],
      grudge: [
        'Still keeping score from last round.',
        'Auntie holds a grudge longer than a midnight marathon.',
      ],
    },
  },
  uncle_seng: {
    id: 'uncle_seng',
    name: 'Uncle Ah Seng',
    title: 'Kopitiam Feng Shui Veteran',
    avatar: { hat: 'straw', face: 'stache', shirtHex: '#2e7d52' },
    playstyle: 'Heavy Pongs and superstitious chair spins',
    quips: {
      win: [
        'Huat ah. The incense blessed this seat from turn one.',
        'Told you sitting North turns the wind in my favor.',
        'Kopi-O kosong tastes sweeter off your stack.',
      ],
      fedRon: [
        'Siao liao — time to spin the chair 180 degrees and reset the luck.',
        'Who tapped my shoulder? Ruined the whole wind.',
        'Bad feng shui. Next hand I tighten the wall.',
      ],
      hitByProp: [
        'Careful with the straw hat — that is forty years of luck.',
        'One more stunt and I summon the parlor boss.',
        'No manners at the table, young punk.',
      ],
      revenge: [
        'Old hands still have sharp aim.',
        'Kopitiam justice, served piping hot.',
        'Respect Uncle Seng’s wind next time.',
      ],
      pongOrChi: [
        'Pong lah. Half flush coming down the rail.',
        'Ho seh — the exact tile Uncle prayed for.',
      ],
      grudge: [
        'Uncle remembers every tile and every stunt.',
        'Chair is spun. Luck is coming back with interest.',
      ],
    },
  },
  crypto_kenji: {
    id: 'crypto_kenji',
    name: 'Kenji Mak',
    title: 'Causeway Bay High-Roller',
    avatar: { hat: 'propeller', face: 'shades', shirtHex: '#2563eb' },
    playstyle: 'Fearless Riichi pushes and big-hand gambles',
    quips: {
      win: [
        'All-in pressure always cracks a timid table.',
        'Read the river, pushed the edge, collected the pot.',
        'No fear on a live tile — that is how you climb.',
      ],
      fedRon: [
        'Walked right into the ambush. Fair play.',
        'Aggressive line, expensive receipt. Deal the next one.',
        'You caught me pushing. Won’t happen twice.',
      ],
      hitByProp: [
        'Easy on the sunglasses — custom frame from Central.',
        'If we are settling this outside the tiles, I oblige.',
        'Bold move. Return parcel incoming.',
      ],
      revenge: [
        'Settled in full, with interest.',
        'Never fade a Causeway Bay regular.',
        'Clean counter. Back to business.',
      ],
      pongOrChi: [
        'Snatched on tempo. Chi.',
        'Good tile — I will take the initiative.',
      ],
      grudge: [
        'You are at the top of my target list this round.',
        'Next push is aimed straight at your seat.',
      ],
    },
  },
  zen_siu: {
    id: 'zen_siu',
    name: 'Zen Siu',
    title: 'Quiet Tea-House Tactician',
    avatar: { hat: 'frog', face: 'googly', shirtHex: '#5b4b8a' },
    playstyle: 'Ice-cold Genbutsu defense and silent Ron traps',
    quips: {
      win: [
        'Like still water, your discard flowed straight into the trap.',
        'Breathe in. Breathe out. Slide the chips across.',
        'Patience always outlasts a noisy table.',
      ],
      fedRon: [
        'A rare lapse in focus. Well read.',
        'Even a calm pond ripples when a hand moves that fast.',
        'I release my attachment to those chips — mostly.',
      ],
      hitByProp: [
        'Peace was offered. You declined.',
        'Disturb the tea, accept the consequences.',
        'Calm mind, swift return.',
      ],
      revenge: [
        'Balance restored across the table.',
        'Quiet karma travels fast.',
        'Serenity returns.',
      ],
      pongOrChi: [
        'Taking that tile with quiet intent.',
        'The hand aligns on schedule.',
      ],
      grudge: [
        'Observing every discard over oolong tea.',
        'Still water keeps a long ledger.',
      ],
    },
  },
  chef_gordon: {
    id: 'chef_gordon',
    name: 'Master Leung',
    title: 'Midnight Wok-Hei Boss',
    avatar: { hat: 'cone', face: 'clown', shirtHex: '#c0392b' },
    playstyle: 'Thunderous calls, big flushes, zero patience',
    quips: {
      win: [
        'Clean wok-hei finish — crisp, hot, and expensive.',
        'Three-star hand. Settle the bill before the tea cools.',
        'That is how a parlor master closes a round.',
      ],
      fedRon: [
        'Raw discard. Terrible discipline on my part.',
        'Served that tile on a silver platter. Unacceptable.',
        'Kitchen is furious. Deal the next hand.',
      ],
      hitByProp: [
        'Right across the apron? Watch the return serve.',
        'Who threw that in my dining room?',
        'Bold stunt. Hope you can dodge.',
      ],
      revenge: [
        'Seasoned to perfection, straight across the felt.',
        'Order up — right on target.',
        'Never test the midnight kitchen boss.',
      ],
      pongOrChi: [
        'Pong. Service on the rail.',
        'Taking that tile while it is hot.',
      ],
      grudge: [
        'Watching every discard from your side of the felt.',
        'One careless tile and you pay the house bill.',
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
      for (const t of m.tiles) {
        visible.set(t.kind, (visible.get(t.kind) ?? 0) + 1);
      }
    }
  }
  for (const ind of hand.doraIndicators) {
    visible.set(ind, (visible.get(ind) ?? 0) + 1);
  }
  if (hand.jokerIndicator) {
    visible.set(hand.jokerIndicator, (visible.get(hand.jokerIndicator) ?? 0) + 1);
  }

  const doraKinds = new Set(
    hand.rulesetId === 'riichi' ? hand.doraIndicators.map(getNextDoraKind) : [],
  );
  const riichiOpps = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) => s !== viewerSeat && hand.players[s].isRiichi,
  );
  // True multi-Riichi Genbutsu: own discards + every table discard thrown after that opponent declared Riichi!
  const genbutsu = new Set<TileKind>();
  if (riichiOpps.length > 0) {
    const oppSafeSets = riichiOpps.map((oppSeat) => {
      const safe = new Set<TileKind>();
      let riichiDeclTurn = Infinity;
      for (const d of hand.players[oppSeat].discards) {
        safe.add(d.tile.kind);
        if (d.isRiichiDeclaration && d.turnNumber < riichiDeclTurn) {
          riichiDeclTurn = d.turnNumber;
        }
      }
      if (Number.isFinite(riichiDeclTurn)) {
        for (const s of [0, 1, 2, 3] as SeatIndex[]) {
          for (const d of hand.players[s].discards) {
            if (d.turnNumber >= riichiDeclTurn) {
              safe.add(d.tile.kind);
            }
          }
        }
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
    const waits = getWaitingTiles(
      concealed,
      me.melds.length,
      hand.rulesetId,
      me.melds,
      hand.jokerTileKind ?? null,
    );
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
    const waits = getWaitingTiles(
      rem,
      me.melds.length,
      hand.rulesetId,
      me.melds,
      hand.jokerTileKind ?? null,
    );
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
          ? `Ignore that Riichi warning — slam ${tileLabel} center-river and dare them to call it.`
          : `Push ${tileLabel} straight down the felt and force the table to blink first.`,
    waits: spicyPick.waits,
    liveOuts: spicyPick.liveOuts,
    safetyTag: spicyPick.safetyTag,
  };
}

export interface HandTurningPoint {
  grade: 'brilliant' | 'solid' | 'blunder' | 'variance';
  stampChinese: string;
  stampMark: string;
  headline: string;
  detail: string;
  safeAlternatives?: TileKind[];
  viewerWaitsAtEnd?: TileKind[];
}

/**
 * 0ms Post-Hand "Turning Point" Analyzer (Chess.com Game Review for Mahjong).
 * Reads the finished ClientHandState and stamps one concrete takeaway so every loss turns into mastery.
 */
export function analyzeHandTurningPoint(
  hand: ClientHandState,
  viewerSeat: SeatIndex | null,
): HandTurningPoint | null {
  if (!hand.result || viewerSeat === null) return null;
  const viewer = hand.players[viewerSeat];
  const res = hand.result;

  const viewerWaits =
    viewer.concealed && viewer.concealed.length > 0
      ? getWaitingTiles(
          viewer.concealed,
          viewer.melds.length,
          hand.rulesetId,
          viewer.melds,
          hand.jokerTileKind ?? null,
        )
      : [];

  if (res.type === 'win') {
    if (res.winner === viewerSeat) {
      const isTsumo = res.winMethod === 'tsumo';
      const isHighFan = res.cappedFan >= 5;
      return {
        grade: 'brilliant',
        stampChinese: isHighFan ? '神手' : '妙手',
        stampMark: isHighFan ? '!!' : '!',
        headline: isTsumo
          ? `Self-Draw Finish (${res.cappedFan} ${res.unitLabel})`
          : `Precision Ambush on ${formatTileName(res.winningTile.kind)}`,
        detail:
          hand.wallRemaining <= 16
            ? `Closed the hand under late-wall pressure with only ${hand.wallRemaining} tiles remaining.`
            : isTsumo
              ? `Drew your own winning ${formatTileName(res.winningTile.kind)} without relying on opponent discards.`
              : `Read the river tempo and punished an open discard cleanly.`,
      };
    }

    if (res.fromSeat === viewerSeat) {
      // Check if the player had 100% Genbutsu safe tiles against the winner!
      const winnerDiscards = new Set(hand.players[res.winner].discards.map((d) => d.tile.kind));
      const safeInHand = (viewer.concealed ?? [])
        .map((t) => t.kind)
        .filter((k) => winnerDiscards.has(k));
      const uniqueSafe = Array.from(new Set(safeInHand)).slice(0, 3);
      const winnerWasRiichi = hand.players[res.winner].isRiichi;
      const viewerWasTenpai = viewerWaits.length > 0;

      if (uniqueSafe.length > 0) {
        return {
          grade: 'blunder',
          stampChinese: '失著',
          stampMark: '??',
          headline: `Dealt ${formatTileName(res.winningTile.kind)} into ${res.cappedFan} ${res.unitLabel}`,
          detail: winnerWasRiichi
            ? `Winner was in Riichi and you held ${uniqueSafe.map(formatTileName).join(', ')} — 100% Genbutsu safe against their river.`
            : viewerWasTenpai
              ? `Aggressive push while in Tenpai (${viewerWaits.map(formatTileName).join(', ')}), though ${uniqueSafe.map(formatTileName).join(', ')} was already safe in their river.`
              : `Holding ${uniqueSafe.map(formatTileName).join(', ')} offered a safe fold line instead of cutting a live ${formatTileName(res.winningTile.kind)}.`,
          safeAlternatives: uniqueSafe,
          viewerWaitsAtEnd: viewerWaits,
        };
      }

      return {
        grade: 'variance',
        stampChinese: '放銃',
        stampMark: '?!',
        headline: `Caught on ${formatTileName(res.winningTile.kind)}`,
        detail: viewerWasTenpai
          ? `You were already Tenpai waiting on ${viewerWaits.map(formatTileName).join(', ')} with no river-safe fold — a fair race.`
          : `Zero guaranteed safe discards were left in your rack against that seat's river.`,
        viewerWaitsAtEnd: viewerWaits,
      };
    }

    // Bystander to someone else's Ron or Tsumo
    if (viewerWaits.length > 0) {
      return {
        grade: 'solid',
        stampChinese: '惜敗',
        stampMark: '!',
        headline: `Reached Tenpai — Outraced on the Wall`,
        detail: `Your hand was live and ready on ${viewerWaits.map(formatTileName).join(', ')} without dealing in.`,
        viewerWaitsAtEnd: viewerWaits,
      };
    }

    return {
      grade: 'solid',
      stampChinese: '穩守',
      stampMark: '✓',
      headline: `Avoided the Deal-In`,
      detail:
        res.winMethod === 'tsumo'
          ? `Opponent self-drew ${formatTileName(res.winningTile.kind)} — unavoidable table variance.`
          : `Kept your stack clear of a ${res.cappedFan}-${res.unitLabel} ambush.`,
    };
  }

  // Draw hand
  const wasTenpai = viewerWaits.length > 0 || Boolean(res.tenpaiSeats?.includes(viewerSeat));
  return {
    grade: wasTenpai ? 'solid' : 'variance',
    stampChinese: wasTenpai ? '聽牌' : '流局',
    stampMark: wasTenpai ? '!' : '—',
    headline: wasTenpai ? 'Finished in Tenpai at Exhaustion' : 'Exhaustive Wall Draw',
    detail: wasTenpai
      ? `Waiting on ${viewerWaits.map(formatTileName).join(', ')} when the wall ran dry — peek the next 3 tiles below.`
      : 'Wall emptied cleanly. Check the Wall Rabbit-Hunt to see how close the draw order ran.',
    viewerWaitsAtEnd: viewerWaits,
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
  const grade = exact ? 'OPTIMAL' : close ? 'PLAYABLE' : 'MISS';
  const bar = exact ? '[+++]' : close ? '[++-]' : '[---]';
  return [
    `MahjongNOW Daily 何切る #${dayNumber} (${elapsedSec}s)`,
    `${bar} ${grade} · Cut: ${formatTileName(picked)}`,
  ].join('\n');
}
