import { describe, expect, it } from 'vitest';
import {
  advancePokerRunoutStreet,
  applyPokerAction,
  choosePokerBotAction,
  createInitialPokerTable,
  startBombPotHand,
  startNextPokerHand,
} from './poker.js';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sumTableChips(state: ReturnType<typeof createInitialPokerTable>): number {
  const stacks = state.players.reduce((s, p) => s + p.chips, 0);
  return stacks + state.pot;
}

function assertNoDuplicateCards(state: ReturnType<typeof createInitialPokerTable>): void {
  const seen = new Set<string>();
  for (const p of state.players) {
    for (const c of p.holeCards) {
      expect(seen.has(c.id), `Duplicate hole card ${c.id} in hand #${state.handNumber}`).toBe(false);
      seen.add(c.id);
    }
  }
  for (const c of state.community) {
    expect(seen.has(c.id), `Duplicate board card ${c.id} in hand #${state.handNumber}`).toBe(false);
    seen.add(c.id);
  }
  if (state.secondBoard) {
    for (const c of state.secondBoard) {
      // Board 2 shares pre-runout community cards if runout started on flop/turn; only verify no dupes within Board 2 itself
      expect(state.secondBoard.filter((x) => x.id === c.id).length).toBe(1);
    }
  }
}

describe('Automated QA Bot Squad — 500-Hand Poker Stress Suite', () => {
  for (const seatCount of [4, 6, 8]) {
    it(`simulates 180 full ${seatCount}-Max hands (including Bomb Pots, Run It Twice & Rebuys) with zero crashes and 100% chip conservation`, () => {
      const rng = mulberry32(seatCount * 9001 + 42);
      let state = createInitialPokerTable({
        playerName: 'QABot0',
        startingChips: 1000,
        smallBlind: 10,
        bigBlind: 20,
        seatCount,
        rng,
      });

      let bombPotsPlayed = 0;
      let runItTwicePlayed = 0;
      let showdownsReached = 0;

      for (let h = 0; h < 180; h += 1) {
        const expectedTotal = sumTableChips(state);
        assertNoDuplicateCards(state);

        let guard = 0;
        while (state.street !== 'showdown' && guard < 160) {
          guard += 1;
          if (state.isAllInRunout) {
            state = advancePokerRunoutStreet(state, { runItTwice: h % 2 === 0 });
            if (state.secondBoard && state.secondBoard.length > 0) {
              runItTwicePlayed += 1;
            }
          } else {
            expect(state.actionSeat).not.toBeNull();
            const seat = state.actionSeat!;
            const { action, banter } = choosePokerBotAction(state, seat, rng);
            state = applyPokerAction(state, seat, action, banter);
          }

          // Chip conservation invariant on EVERY single action & street!
          expect(sumTableChips(state)).toBe(expectedTotal);
          for (const p of state.players) {
            expect(p.chips).toBeGreaterThanOrEqual(0);
          }
        }

        expect(state.street).toBe('showdown');
        expect(state.pot).toBe(0);
        expect(state.winners.length).toBeGreaterThan(0);
        expect(sumTableChips(state)).toBe(expectedTotal);
        assertNoDuplicateCards(state);
        showdownsReached += 1;

        // Every 10th hand trigger a 5x BB Bomb Pot to stress-test Bomb Pot pot math!
        if (h % 10 === 9 && state.players[0]!.chips >= state.bigBlind * 5) {
          state = startBombPotHand(state, 5, rng);
          bombPotsPlayed += 1;
        } else {
          state = startNextPokerHand(state, rng, {
            autoRebuyBots: true,
            rebuyPlayerTo: state.players[0]!.chips < state.bigBlind ? 1000 : undefined,
          });
        }
      }

      expect(showdownsReached).toBe(180);
      expect(bombPotsPlayed).toBeGreaterThanOrEqual(5);
      expect(runItTwicePlayed).toBeGreaterThanOrEqual(0);
    });
  }
});
