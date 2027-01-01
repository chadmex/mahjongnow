import { describe, expect, it } from 'vitest';
import {
  applyPokerAction,
  choosePokerBotAction,
  createInitialPokerTable,
  evaluateBestHand,
  makeSeededRng,
  startNextPokerHand,
  type PokerCard,
  type PokerRank,
  type PokerSuit,
} from './pokerEngine';

function c(rank: PokerRank, suit: PokerSuit): PokerCard {
  return { id: `${rank}${suit}`, rank, suit };
}

describe('pokerEngine — Texas Hold’em Evaluator & Pot Conservation', () => {
  it('ranks all 10 Texas Hold’em hand categories in strict order including A-5 wheel straight', () => {
    const royal = evaluateBestHand([
      c(14, 'S'), c(13, 'S'), c(12, 'S'), c(11, 'S'), c(10, 'S'), c(2, 'H'), c(3, 'D'),
    ]);
    const sfWheel = evaluateBestHand([
      c(14, 'H'), c(2, 'H'), c(3, 'H'), c(4, 'H'), c(5, 'H'), c(13, 'S'), c(12, 'C'),
    ]);
    const quads = evaluateBestHand([
      c(9, 'S'), c(9, 'H'), c(9, 'D'), c(9, 'C'), c(14, 'S'), c(2, 'D'), c(3, 'C'),
    ]);
    const fullHouse = evaluateBestHand([
      c(13, 'S'), c(13, 'H'), c(13, 'D'), c(10, 'C'), c(10, 'S'), c(10, 'H'), c(2, 'D'),
    ]);
    const flush = evaluateBestHand([
      c(14, 'D'), c(11, 'D'), c(9, 'D'), c(6, 'D'), c(2, 'D'), c(13, 'S'), c(12, 'C'),
    ]);
    const wheelStraight = evaluateBestHand([
      c(14, 'S'), c(2, 'H'), c(3, 'D'), c(4, 'C'), c(5, 'S'), c(13, 'H'), c(9, 'C'),
    ]);
    const trips = evaluateBestHand([
      c(8, 'S'), c(8, 'H'), c(8, 'D'), c(14, 'C'), c(11, 'S'), c(4, 'H'), c(2, 'C'),
    ]);
    const twoPair = evaluateBestHand([
      c(12, 'S'), c(12, 'H'), c(7, 'D'), c(7, 'C'), c(14, 'S'), c(4, 'H'), c(2, 'C'),
    ]);
    const onePair = evaluateBestHand([
      c(11, 'S'), c(11, 'H'), c(14, 'D'), c(9, 'C'), c(5, 'S'), c(3, 'H'), c(2, 'C'),
    ]);
    const highCard = evaluateBestHand([
      c(14, 'S'), c(12, 'H'), c(9, 'D'), c(7, 'C'), c(4, 'S'), c(3, 'H'), c(2, 'C'),
    ]);

    expect(royal.category).toBe(9);
    expect(sfWheel.category).toBe(8);
    expect(quads.category).toBe(7);
    expect(fullHouse.category).toBe(6);
    expect(flush.category).toBe(5);
    expect(wheelStraight.category).toBe(4);
    expect(trips.category).toBe(3);
    expect(twoPair.category).toBe(2);
    expect(onePair.category).toBe(1);
    expect(highCard.category).toBe(0);

    const scores = [
      royal.score,
      sfWheel.score,
      quads.score,
      fullHouse.score,
      flush.score,
      wheelStraight.score,
      trips.score,
      twoPair.score,
      onePair.score,
      highCard.score,
    ];
    for (let i = 0; i < scores.length - 1; i += 1) {
      expect(scores[i]!).toBeGreaterThan(scores[i + 1]!);
    }
  });

  it('conserves exact total table chips across 60 full simulated hands with raises, folds & all-in side pots', () => {
    const rng = makeSeededRng(20270101);
    let table = createInitialPokerTable({
      playerName: 'Boss',
      startingChips: 2000,
      smallBlind: 25,
      bigBlind: 50,
      rng,
    });

    for (let h = 0; h < 60; h += 1) {
      const startTotal =
        table.pot + table.players.reduce((sum, p) => sum + p.chips, 0);

      let safety = 0;
      while (table.street !== 'showdown' && safety < 80) {
        safety += 1;
        const seat = table.actionSeat;
        expect(seat).not.toBeNull();
        const choice = choosePokerBotAction(table, seat!, rng);
        table = applyPokerAction(table, seat!, choice.action, choice.banter);

        const midTotal =
          table.pot + table.players.reduce((sum, p) => sum + p.chips, 0);
        expect(midTotal).toBe(startTotal);
      }

      expect(table.street).toBe('showdown');
      expect(table.pot).toBe(0);
      expect(table.winners.length).toBeGreaterThan(0);

      const endTotal = table.players.reduce((sum, p) => sum + p.chips, 0);
      expect(endTotal).toBe(startTotal);

      // Prepare next hand (rebuying busted players cleanly so simulation continues)
      table = startNextPokerHand(table, rng, { autoRebuyBots: true, rebuyPlayerTo: 2000 });
    }
  });

  it('refunds an uncalled overbet cleanly without declaring a Split Pot or celebrating the loser', () => {
    const base = createInitialPokerTable({
      playerName: 'You',
      startingChips: 1000,
      smallBlind: 25,
      bigBlind: 50,
      rng: makeSeededRng(42),
    });
    // Set up heads-up river showdown where Seat 0 overbets 500 with 3s 4h and Seat 1 calls all-in for 200 with As Ah
    const players = base.players.map((p) => ({
      ...p,
      folded: p.seat === 2 || p.seat === 3,
      allIn: false,
      streetBet: 0,
      totalCommitted: 0,
      actedThisStreet: false,
      chips: p.seat === 0 ? 1000 : p.seat === 1 ? 200 : 1000,
    })) as typeof base.players;
    players[0].holeCards = [c(3, 'S'), c(4, 'H')];
    players[1].holeCards = [c(14, 'S'), c(14, 'H')];

    let st: typeof base = {
      ...base,
      street: 'river',
      community: [c(13, 'C'), c(9, 'D'), c(7, 'S'), c(2, 'C'), c(10, 'H')],
      players,
      pot: 0,
      currentBet: 0,
      minRaiseDelta: 50,
      actionSeat: 0,
      winners: [],
    };
    const totalBefore = st.players.reduce((s, p) => s + p.chips, 0);

    st = applyPokerAction(st, 0, { kind: 'raise', amount: 500 });
    st = applyPokerAction(st, 1, { kind: 'call' });

    expect(st.street).toBe('showdown');
    expect(st.winners).toHaveLength(1);
    expect(st.winners[0]!.seat).toBe(1);
    expect(st.winners[0]!.amount).toBe(400);
    expect(st.statusLine).not.toContain('Split Pot');
    // Seat 1 won 400; Seat 0 received 300 uncalled refund (1000 - 500 + 300 = 800)
    expect(st.players[1].chips).toBe(400);
    expect(st.players[0].chips).toBe(800);
    expect(st.players.reduce((s, p) => s + p.chips, 0)).toBe(totalBefore);
  });
});
