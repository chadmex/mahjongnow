import { describe, expect, it } from 'vitest';
import {
  advancePokerRunoutStreet,
  applyPokerAction,
  choosePokerBotAction,
  computeLivePots,
  createInitialPokerTable,
  describeLivePlayerReadout,
  evaluateBestHand,
  getLegalPokerActions,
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
      while (table.street !== 'showdown' && safety < 100) {
        safety += 1;
        if (table.isAllInRunout) {
          expect(table.actionSeat).toBeNull();
          table = advancePokerRunoutStreet(table);
        } else {
          const seat = table.actionSeat;
          expect(seat).not.toBeNull();
          const choice = choosePokerBotAction(table, seat!, rng);
          table = applyPokerAction(table, seat!, choice.action, choice.banter);
        }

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
    players[0]!.holeCards = [c(3, 'S'), c(4, 'H')];
    players[1]!.holeCards = [c(14, 'S'), c(14, 'H')];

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
    expect(st.players[1]!.chips).toBe(400);
    expect(st.players[0]!.chips).toBe(800);
    expect(st.players.reduce((s, p) => s + p.chips, 0)).toBe(totalBefore);
  });

  it('blocks illegal re-raise after a non-full short all-in while letting unacted seats still raise', () => {
    const base = createInitialPokerTable({
      playerName: 'Boss',
      startingChips: 2000,
      smallBlind: 25,
      bigBlind: 50,
      rng: makeSeededRng(101),
    });
    const players = base.players.map((p) => ({
      ...p,
      folded: p.seat === 3,
      allIn: false,
      streetBet: 0,
      totalCommitted: 0,
      actedThisStreet: false,
      chips: p.seat === 1 ? 250 : 2000,
    })) as typeof base.players;

    let st: typeof base = {
      ...base,
      street: 'flop',
      isAllInRunout: false,
      community: [c(14, 'C'), c(8, 'D'), c(3, 'S')],
      players,
      pot: 100,
      pots: [],
      currentBet: 0,
      minRaiseDelta: 50,
      actionSeat: 0,
      winners: [],
    };

    // Seat 0 bets 200 (sets minRaiseDelta = 200, actedThisStreet = true)
    st = applyPokerAction(st, 0, { kind: 'raise', amount: 200 });
    expect(st.actionSeat).toBe(1);
    expect(st.minRaiseDelta).toBe(200);

    // Seat 1 shoves short all-in to 250 (+50 < 200 -> NOT a full raise)
    st = applyPokerAction(st, 1, { kind: 'raise', amount: 250 });
    expect(st.players[1]!.allIn).toBe(true);
    expect(st.actionSeat).toBe(2);

    // Seat 2 has NOT acted yet this street -> Seat 2 IS still allowed to raise
    const seat2Legal = getLegalPokerActions(st, 2);
    expect(seat2Legal.canRaise).toBe(true);

    // Seat 2 simply calls 250 -> action returns to Seat 0 facing +50 from the short all-in
    st = applyPokerAction(st, 2, { kind: 'call' });
    expect(st.actionSeat).toBe(0);

    const seat0Legal = getLegalPokerActions(st, 0);
    expect(seat0Legal.canCall).toBe(true);
    expect(seat0Legal.callAmount).toBe(50);
    expect(seat0Legal.canFold).toBe(true);
    expect(seat0Legal.canRaise).toBe(false);

    // Attempting an illegal re-raise is rejected without mutating state
    const afterIllegal = applyPokerAction(st, 0, { kind: 'raise', amount: 500 });
    expect(afterIllegal).toBe(st);
  });

  it('appends accurate kickers, board-pair annotations, draw detection, and exact pot odds', () => {
    const pairAceKingKicker = evaluateBestHand([
      c(14, 'S'), c(14, 'H'), c(13, 'D'), c(9, 'C'), c(5, 'S'), c(3, 'H'), c(2, 'C'),
    ]);
    const pairAceQueenKicker = evaluateBestHand([
      c(14, 'S'), c(14, 'H'), c(12, 'D'), c(9, 'C'), c(5, 'S'), c(3, 'H'), c(2, 'C'),
    ]);
    expect(pairAceKingKicker.detailLabel).toBe('Pair of Aces · K kicker');
    expect(pairAceQueenKicker.detailLabel).toBe('Pair of Aces · Q kicker');
    expect(pairAceKingKicker.score).toBeGreaterThan(pairAceQueenKicker.score);

    const twoPair = evaluateBestHand([
      c(13, 'S'), c(13, 'H'), c(10, 'D'), c(10, 'C'), c(12, 'S'), c(4, 'H'), c(2, 'C'),
    ]);
    expect(twoPair.detailLabel).toBe('Two Pair · Kings & Tens · Q kicker');

    const trips = evaluateBestHand([
      c(11, 'S'), c(11, 'H'), c(11, 'D'), c(14, 'C'), c(6, 'S'), c(4, 'H'), c(2, 'C'),
    ]);
    expect(trips.detailLabel).toBe('Three of a Kind · Jacks · A kicker');

    const highCard = evaluateBestHand([
      c(14, 'S'), c(13, 'H'), c(9, 'D'), c(7, 'C'), c(4, 'S'), c(3, 'H'), c(2, 'C'),
    ]);
    expect(highCard.detailLabel).toBe('High Card · Ace · K kicker');

    // Verify board-pair clarity, Combo Draw, and Pot Odds in describeLivePlayerReadout
    const base = createInitialPokerTable({
      playerName: 'Boss',
      startingChips: 2000,
      smallBlind: 25,
      bigBlind: 50,
      rng: makeSeededRng(77),
    });
    const players = base.players.map((p) => ({
      ...p,
      folded: p.seat === 2 || p.seat === 3,
      allIn: false,
      streetBet: p.seat === 1 ? 100 : 0,
      totalCommitted: p.seat === 1 ? 200 : 100,
      actedThisStreet: p.seat === 1,
      chips: 1800,
    })) as typeof base.players;
    // Hole: 8h 9h on board 7h 6h Ks -> Combo Draw (Flush + Open-Ended Straight Draw)
    players[0]!.holeCards = [c(8, 'H'), c(9, 'H')];
    const comboState: typeof base = {
      ...base,
      street: 'flop',
      isAllInRunout: false,
      community: [c(7, 'H'), c(6, 'H'), c(13, 'S')],
      players,
      pot: 300,
      currentBet: 100,
      actionSeat: 0,
    };
    const comboReadout = describeLivePlayerReadout(comboState, 0);
    expect(comboReadout.draws).toContain('Combo Draw');
    expect(comboReadout.potOdds).toEqual({
      callAmount: 100,
      potOddsPct: 25,
      ratioLabel: '3.0:1',
    });

    // Pure board pair annotation
    players[0]!.holeCards = [c(14, 'S'), c(4, 'C')];
    const boardPairState: typeof base = {
      ...comboState,
      community: [c(13, 'D'), c(13, 'H'), c(7, 'S')],
    };
    const boardPairReadout = describeLivePlayerReadout(boardPairState, 0);
    expect(boardPairReadout.label).toContain('(on board)');
  });

  it('resolves multi-way Main Pot + Side Pot distinct winners without false Split Pot and runs out streets one by one', () => {
    const base = createInitialPokerTable({
      playerName: 'Boss',
      startingChips: 1000,
      smallBlind: 25,
      bigBlind: 50,
      rng: makeSeededRng(303),
    });
    const players = base.players.map((p) => ({
      ...p,
      folded: p.seat === 3,
      allIn: false,
      streetBet: 0,
      totalCommitted: 0,
      actedThisStreet: false,
      chips: p.seat === 0 ? 200 : p.seat === 1 ? 600 : p.seat === 2 ? 600 : 1000,
    })) as typeof base.players;
    // Seat 0 (Boss, short stack 200): AA -> wins Main Pot ($600)
    // Seat 1 (Auntie Mei, 600): KK -> wins Side Pot ($800)
    // Seat 2 (Uncle Ah Seng, 600): QQ -> loses both
    players[0]!.holeCards = [c(14, 'S'), c(14, 'H')];
    players[1]!.holeCards = [c(13, 'S'), c(13, 'H')];
    players[2]!.holeCards = [c(12, 'S'), c(12, 'H')];

    let st: typeof base = {
      ...base,
      street: 'flop',
      isAllInRunout: false,
      deck: [c(4, 'C'), c(8, 'D'), c(3, 'S')],
      community: [c(2, 'C'), c(7, 'D'), c(9, 'S')],
      players,
      pot: 0,
      pots: [],
      currentBet: 0,
      minRaiseDelta: 50,
      actionSeat: 0,
      winners: [],
    };
    const totalChips = st.players.reduce((s, p) => s + p.chips, 0);

    st = applyPokerAction(st, 0, { kind: 'raise', amount: 200 });
    st = applyPokerAction(st, 1, { kind: 'raise', amount: 600 });
    st = applyPokerAction(st, 2, { kind: 'call' });

    // All three contenders are all-in on the Flop -> enters dramatic street-by-street runout!
    expect(st.isAllInRunout).toBe(true);
    expect(st.street).toBe('flop');
    expect(st.actionSeat).toBeNull();
    expect(st.community).toHaveLength(3);

    // Live Main Pot & Side Pot badges should reflect $600 Main + $800 Side
    const livePots = computeLivePots(st.players);
    expect(livePots).toHaveLength(2);
    expect(livePots[0]!.name).toBe('Main Pot');
    expect(livePots[0]!.amount).toBe(600);
    expect(livePots[1]!.name).toBe('Side Pot');
    expect(livePots[1]!.amount).toBe(800);

    // Step Turn -> River -> Showdown one street at a time
    st = advancePokerRunoutStreet(st);
    expect(st.street).toBe('turn');
    expect(st.community).toHaveLength(4);
    expect(st.isAllInRunout).toBe(true);

    st = advancePokerRunoutStreet(st);
    expect(st.street).toBe('river');
    expect(st.community).toHaveLength(5);
    expect(st.isAllInRunout).toBe(true);

    st = advancePokerRunoutStreet(st);
    expect(st.street).toBe('showdown');
    expect(st.isAllInRunout).toBe(false);
    expect(st.pot).toBe(0);
    expect(st.pots).toHaveLength(2);
    expect(st.pots[0]!.isSplit).toBe(false);
    expect(st.pots[0]!.winnerSeats).toEqual([0]);
    expect(st.pots[0]!.amount).toBe(600);
    expect(st.pots[1]!.isSplit).toBe(false);
    expect(st.pots[1]!.winnerSeats).toEqual([1]);
    expect(st.pots[1]!.amount).toBe(800);

    // Distinct Main/Side pot winners must NOT falsely claim "Split Pot!"
    expect(st.statusLine).not.toContain('Split Pot');
    expect(st.statusLine).toContain('Main Pot: Boss ($600)');
    expect(st.statusLine).toContain('Side Pot: Auntie Mei ($800)');

    expect(st.players[0]!.chips).toBe(600);
    expect(st.players[1]!.chips).toBe(800);
    expect(st.players[2]!.chips).toBe(0);
    expect(st.players.reduce((s, p) => s + p.chips, 0)).toBe(totalChips);
  });
});
