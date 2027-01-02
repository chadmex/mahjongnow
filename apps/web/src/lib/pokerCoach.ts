import {
  evaluateBestHand,
  formatRankShort,
  type LegalPokerActions,
  type PokerCard,
  type PokerTableState,
} from './pokerEngine';

export interface PokerCoachAdvice {
  action: 'FOLD' | 'CHECK' | 'CALL' | 'BET / RAISE' | 'ALL-IN';
  badgeTone: 'fold' | 'check' | 'call' | 'raise' | 'allin';
  recommendedAmount: number | null;
  headline: string;
  reason: string;
  cheatTip: string;
  handTier: string;
  equityPct: number;
}

function estimatePreflopStrength(c1: PokerCard, c2: PokerCard): { score: number; tier: string; tip: string } {
  const hi = Math.max(c1.rank, c2.rank);
  const lo = Math.min(c1.rank, c2.rank);
  const suited = c1.suit === c2.suit;
  const pair = hi === lo;
  const gap = hi - lo;

  if (pair) {
    if (hi >= 12) return { score: 92, tier: 'Tier 1 · Monster Pair', tip: 'Always raise/3-bet for value & build the pot!' };
    if (hi >= 9) return { score: 78, tier: 'Tier 2 · Strong Pair', tip: 'Raise for value; play cautiously if overcards hit the board.' };
    if (hi >= 6) return { score: 62, tier: 'Tier 3 · Medium Pair', tip: 'Open-raise or call a single raise to flop a set (3 of a kind).' };
    return { score: 52, tier: 'Tier 4 · Set-Mining Pair', tip: 'Call cheap raises to hit trips; fold to huge 3-bets.' };
  }
  if (hi === 14 && lo === 13) {
    return { score: suited ? 88 : 83, tier: 'Tier 1 · Big Slick (AK)', tip: 'Premium drawing & top-pair hand — raise aggressively!' };
  }
  if (hi === 14 && lo >= 11) {
    return { score: suited ? 79 : 72, tier: 'Tier 2 · Strong Ace', tip: 'Strong opener; watch out for bigger Aces if 3-bet heavily.' };
  }
  if (hi >= 12 && lo >= 10) {
    return { score: suited ? 74 : 65, tier: 'Tier 2 · Broadway', tip: 'Great top-pair and straight potential — open-raise or call.' };
  }
  if (suited && hi === 14) {
    return { score: 64, tier: 'Tier 3 · Suited Ace', tip: 'Nut-flush potential! Playable in position or against modest raises.' };
  }
  if (suited && gap <= 2 && lo >= 5) {
    return { score: 60, tier: 'Tier 3 · Suited Connector', tip: 'High implied odds for straights & flushes — best in multi-way pots.' };
  }
  if (hi >= 11 && lo >= 9) {
    return { score: 50, tier: 'Tier 4 · Speculative', tip: 'Playable cheaply in position; easy fold vs big raises.' };
  }
  return { score: 28, tier: 'Tier 5 · Trash / Fold', tip: 'Save your chips! Wait for pairs, big Aces, or suited connectors.' };
}

function detectPostflopDrawBonus(hole: PokerCard[], board: PokerCard[]): { outs: number; drawLabel: string | null } {
  if (board.length >= 5) return { outs: 0, drawLabel: null };
  const all = [...hole, ...board];
  const suitCounts = new Map<string, number>();
  for (const c of all) suitCounts.set(c.suit, (suitCounts.get(c.suit) ?? 0) + 1);
  let flushDraw = false;
  for (const cnt of suitCounts.values()) {
    if (cnt === 4) flushDraw = true;
  }

  const ranks: number[] = Array.from(new Set(all.map((c) => c.rank))).sort((a, b) => a - b);
  if (ranks.includes(14)) ranks.unshift(1);
  let maxRun = 1;
  let curRun = 1;
  for (let i = 1; i < ranks.length; i += 1) {
    if (ranks[i]! === ranks[i - 1]! + 1) {
      curRun += 1;
      if (curRun > maxRun) maxRun = curRun;
    } else {
      curRun = 1;
    }
  }
  const oesd = maxRun === 4;
  if (flushDraw && oesd) return { outs: 15, drawLabel: 'Combo Flush + Straight Draw (~54% equity!)' };
  if (flushDraw) return { outs: 9, drawLabel: 'Flush Draw (9 outs · ~35% on flop / ~19% on turn)' };
  if (oesd) return { outs: 8, drawLabel: 'Open-Ended Straight Draw (8 outs · ~32% flop / ~17% turn)' };
  return { outs: 0, drawLabel: null };
}

export function getPokerCoachAdvice(
  table: PokerTableState,
  legal: LegalPokerActions,
): PokerCoachAdvice | null {
  const me = table.players[0];
  if (!me || me.folded || me.holeCards.length < 2 || table.street === 'showdown') return null;

  const [c1, c2] = me.holeCards;
  const potAfterCall = Math.max(1, table.pot + legal.callAmount);
  const potOddsPct = legal.callAmount > 0 ? Math.round((legal.callAmount / potAfterCall) * 100) : 0;
  const clampRaise = (amt: number) =>
    Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, Math.round(amt / Math.max(5, table.smallBlind)) * Math.max(5, table.smallBlind)));

  // PREFLOP COACHING
  if (table.community.length === 0) {
    const pre = estimatePreflopStrength(c1!, c2!);
    const handTag = `${formatRankShort(c1!.rank)}${formatRankShort(c2!.rank)}${c1!.rank === c2!.rank ? '' : c1!.suit === c2!.suit ? 's' : 'o'}`;

    if (pre.score >= 82) {
      if (legal.canRaise) {
        const target = legal.callAmount === 0 ? table.bigBlind * 3 : Math.max(legal.minRaiseTo, table.currentBet * 2.75);
        const rec = clampRaise(target);
        const isAllIn = rec >= legal.maxRaiseTo;
        return {
          action: isAllIn ? 'ALL-IN' : 'BET / RAISE',
          badgeTone: isAllIn ? 'allin' : 'raise',
          recommendedAmount: rec,
          headline: isAllIn ? `Shove ALL-IN ($${rec.toLocaleString()}) with ${handTag}` : `Raise to $${rec.toLocaleString()} with ${handTag}`,
          reason: `${handTag} is a top-5% monster hand. Raising builds the pot and punishes weaker callers.`,
          cheatTip: pre.tip,
          handTier: pre.tier,
          equityPct: Math.min(85, pre.score - 8),
        };
      }
      return {
        action: 'CALL',
        badgeTone: 'call',
        recommendedAmount: legal.callAmount,
        headline: `Call $${legal.callAmount.toLocaleString()} with ${handTag}`,
        reason: `Premium starting hand — happily call to see the board.`,
        cheatTip: pre.tip,
        handTier: pre.tier,
        equityPct: 78,
      };
    }

    if (pre.score >= 62) {
      if (legal.callAmount <= table.bigBlind * 3 && legal.canRaise && legal.callAmount === 0) {
        const rec = clampRaise(table.bigBlind * 2.5);
        return {
          action: 'BET / RAISE',
          badgeTone: 'raise',
          recommendedAmount: rec,
          headline: `Open-Raise to $${rec.toLocaleString()} (${handTag})`,
          reason: `Strong playable hand — open for 2.5× BB instead of limping to take initiative.`,
          cheatTip: pre.tip,
          handTier: pre.tier,
          equityPct: pre.score - 12,
        };
      }
      if (legal.canCheck) {
        return {
          action: 'CHECK',
          badgeTone: 'check',
          recommendedAmount: null,
          headline: `Check free with ${handTag}`,
          reason: `You already have a free flop — keep the pot controlled.`,
          cheatTip: pre.tip,
          handTier: pre.tier,
          equityPct: pre.score - 14,
        };
      }
      if (legal.callAmount <= me.chips * 0.25) {
        return {
          action: 'CALL',
          badgeTone: 'call',
          recommendedAmount: legal.callAmount,
          headline: `Call $${legal.callAmount.toLocaleString()} to see the Flop`,
          reason: `Solid hand vs a reasonable raise (Pot Odds ${potOddsPct}%).`,
          cheatTip: pre.tip,
          handTier: pre.tier,
          equityPct: pre.score - 14,
        };
      }
      return {
        action: 'FOLD',
        badgeTone: 'fold',
        recommendedAmount: null,
        headline: `Fold ${handTag} vs huge shove`,
        reason: `Too much of your stack at risk preflop without a Tier 1 monster.`,
        cheatTip: pre.tip,
        handTier: pre.tier,
        equityPct: pre.score - 20,
      };
    }

    if (legal.canCheck) {
      return {
        action: 'CHECK',
        badgeTone: 'check',
        recommendedAmount: null,
        headline: `Check (Free Flop) with ${handTag}`,
        reason: `Never fold when Check is free! See if you spike two pair or a draw.`,
        cheatTip: pre.tip,
        handTier: pre.tier,
        equityPct: pre.score,
      };
    }
    if (pre.score >= 50 && legal.callAmount <= table.bigBlind * 2 && potOddsPct <= 28) {
      return {
        action: 'CALL',
        badgeTone: 'call',
        recommendedAmount: legal.callAmount,
        headline: `Cheap Call $${legal.callAmount.toLocaleString()} (${handTag})`,
        reason: `Getting great pot odds (${potOddsPct}%) to try to flop big.`,
        cheatTip: pre.tip,
        handTier: pre.tier,
        equityPct: 38,
      };
    }
    return {
      action: 'FOLD',
      badgeTone: 'fold',
      recommendedAmount: null,
      headline: `Fold ${handTag} — Save Your Chips`,
      reason: `Weak starting hand facing a $${legal.callAmount.toLocaleString()} bet. Discipline wins poker!`,
      cheatTip: pre.tip,
      handTier: pre.tier,
      equityPct: 24,
    };
  }

  // POSTFLOP COACHING (Flop / Turn / River)
  const evalHand = evaluateBestHand([...me.holeCards, ...table.community]);
  const draw = detectPostflopDrawBonus(me.holeCards, table.community);
  const cardsToCome = table.community.length === 3 ? 2 : table.community.length === 4 ? 1 : 0;
  const drawEquity = draw.outs * (cardsToCome === 2 ? 4 : 2);
  const madeEquity =
    evalHand.category >= 6
      ? 95
      : evalHand.category >= 4
        ? 86
        : evalHand.category === 3
          ? 80
          : evalHand.category === 2
            ? 72
            : evalHand.category === 1
              ? 54
              : 22;
  const equityPct = Math.min(96, Math.max(madeEquity, drawEquity));

  // Monster / Strong Made Hand (Two Pair+)
  if (evalHand.category >= 2) {
    if (legal.canRaise) {
      const valueBet = clampRaise(
        legal.callAmount === 0
          ? Math.max(table.bigBlind, table.pot * (evalHand.category >= 4 ? 0.75 : 0.65))
          : Math.max(legal.minRaiseTo, table.currentBet * 2.5),
      );
      const isAllIn = valueBet >= legal.maxRaiseTo;
      return {
        action: isAllIn ? 'ALL-IN' : 'BET / RAISE',
        badgeTone: isAllIn ? 'allin' : 'raise',
        recommendedAmount: valueBet,
        headline: isAllIn
          ? `Value Shove ALL-IN ($${valueBet.toLocaleString()})!`
          : `${legal.callAmount === 0 ? 'Value Bet' : 'Raise'} to $${valueBet.toLocaleString()}`,
        reason: `You have ${evalHand.detailLabel} (~${equityPct}% equity). Extract max value from weaker pairs & draws!`,
        cheatTip: 'Strong hands (2 Pair+) should bet 60–75% of the pot to get paid.',
        handTier: evalHand.detailLabel,
        equityPct,
      };
    }
    return {
      action: 'CALL',
      badgeTone: 'call',
      recommendedAmount: legal.callAmount,
      headline: `Snap Call $${legal.callAmount.toLocaleString()} with ${evalHand.detailLabel}`,
      reason: `You hold a monster (${evalHand.detailLabel}) — never folding here!`,
      cheatTip: 'Always call down with Two Pair or better against normal sizing.',
      handTier: evalHand.detailLabel,
      equityPct,
    };
  }

  // One Pair or Strong Draw
  if (evalHand.category === 1 || draw.outs >= 8) {
    if (legal.canCheck) {
      if (legal.canRaise && (evalHand.category === 1 || draw.outs >= 9)) {
        const probeBet = clampRaise(Math.max(table.bigBlind, table.pot * 0.5));
        return {
          action: 'BET / RAISE',
          badgeTone: 'raise',
          recommendedAmount: probeBet,
          headline:
            draw.outs >= 8
              ? `Semi-Bluff Bet $${probeBet.toLocaleString()} (½ Pot)`
              : `Value / Protection Bet $${probeBet.toLocaleString()} (½ Pot)`,
          reason: draw.drawLabel
            ? `${draw.drawLabel}. Betting gives you two ways to win: fold equity or hitting your draw!`
            : `You have ${evalHand.detailLabel}. A ½-pot bet protects against draws and gets called by worse.`,
          cheatTip: 'Rule of 2 & 4: Multiply outs by 4 on the Flop (or 2 on the Turn) for hit %.',
          handTier: draw.drawLabel ?? evalHand.detailLabel,
          equityPct,
        };
      }
      return {
        action: 'CHECK',
        badgeTone: 'check',
        recommendedAmount: null,
        headline: `Check & Control Pot (${evalHand.detailLabel})`,
        reason: `Keep the pot small and see the next card safely.`,
        cheatTip: 'Check medium-strength pairs to avoid getting blown off your hand.',
        handTier: draw.drawLabel ?? evalHand.detailLabel,
        equityPct,
      };
    }

    if (equityPct >= potOddsPct) {
      return {
        action: 'CALL',
        badgeTone: 'call',
        recommendedAmount: legal.callAmount,
        headline: `Profitable Call $${legal.callAmount.toLocaleString()}`,
        reason: `Your estimated equity (~${equityPct}%) beats the Pot Odds needed (${potOddsPct}%).`,
        cheatTip: draw.drawLabel ?? 'Call when your hand equity % is higher than the Pot Odds %.',
        handTier: draw.drawLabel ?? evalHand.detailLabel,
        equityPct,
      };
    }
    return {
      action: 'FOLD',
      badgeTone: 'fold',
      recommendedAmount: null,
      headline: `Disciplined Fold vs $${legal.callAmount.toLocaleString()}`,
      reason: `Pot Odds require ${potOddsPct}% equity, which is too pricey for ${draw.drawLabel ?? evalHand.detailLabel} (~${equityPct}%).`,
      cheatTip: 'Folding when priced out saves your bankroll for better spots.',
      handTier: draw.drawLabel ?? evalHand.detailLabel,
      equityPct,
    };
  }

  // High Card / Missed Board
  if (legal.canCheck) {
    return {
      action: 'CHECK',
      badgeTone: 'check',
      recommendedAmount: null,
      headline: `Check (Missed Board · ${evalHand.detailLabel})`,
      reason: `Take the free card — don’t burn chips without a pair or strong draw.`,
      cheatTip: 'Check missed hands unless you have a high-equity semi-bluff draw.',
      handTier: evalHand.detailLabel,
      equityPct,
    };
  }
  return {
    action: 'FOLD',
    badgeTone: 'fold',
    recommendedAmount: null,
    headline: `Fold (${evalHand.detailLabel})`,
    reason: `Facing $${legal.callAmount.toLocaleString()} with no pair and no strong draw — easy fold.`,
    cheatTip: 'Wait for a better spot; winning players fold 70%+ of missed boards.',
    handTier: evalHand.detailLabel,
    equityPct,
  };
}
