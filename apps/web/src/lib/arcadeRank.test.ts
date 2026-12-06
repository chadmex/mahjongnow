import { describe, expect, it } from 'vitest';
import type { SeatIndex, SeatParticipant } from '@mahjongnow/engine';
import { computeSeatStandings, formatRankOrdinal, rollRubberBandItem } from './arcadeRank';

function makeSeats(scores: [number, number, number, number]): Record<SeatIndex, SeatParticipant> {
  return {
    0: { seat: 0, seatWind: 'E', kind: 'human', guestId: 'g0', name: 'East', connected: true, isHost: true, score: scores[0] },
    1: { seat: 1, seatWind: 'S', kind: 'bot', guestId: null, name: 'South', connected: true, isHost: false, score: scores[1] },
    2: { seat: 2, seatWind: 'W', kind: 'bot', guestId: null, name: 'West', connected: true, isHost: false, score: scores[2] },
    3: { seat: 3, seatWind: 'N', kind: 'bot', guestId: null, name: 'North', connected: true, isHost: false, score: scores[3] },
  };
}

describe('arcadeRank standings & Mario Kart item roulette', () => {
  it('returns null strictLeaderSeat on a 4-way Hand 1 tie', () => {
    const s = computeSeatStandings(makeSeats([1000, 1000, 1000, 1000]));
    expect(s.strictLeaderSeat).toBeNull();
    expect(s.bySeat[0].rank).toBe(1);
    expect(s.bySeat[3].rank).toBe(1);
    expect(s.crownTransferred).toBe(false);
  });

  it('detects crown transfer & rank climb accurately after a hand swing', () => {
    // Before hand: [1200, 1000, 900, 900] -> Seat 0 led
    // After hand:  [1000, 1000, 1400, 600] -> Seat 2 climbed from 3rd to 1st and stole the crown!
    const s = computeSeatStandings(makeSeats([1000, 1000, 1400, 600]), {
      0: -200,
      1: 0,
      2: 500,
      3: -300,
    });
    expect(s.strictLeaderSeat).toBe(2);
    expect(s.prevLeaderSeat).toBe(0);
    expect(s.crownTransferred).toBe(true);
    expect(s.bySeat[2].rank).toBe(1);
    expect(s.bySeat[2].rankDelta).toBe(2);
    expect(formatRankOrdinal(s.bySeat[2].rank)).toBe('1st');
    expect(formatRankOrdinal(s.bySeat[3].rank)).toBe('4th');
  });

  it('rubber-bands 4th place heavily toward Blue Shell & Lightning vs 1st place', () => {
    let fourthPowerCount = 0;
    let firstPowerCount = 0;
    for (let i = 0; i < 100; i += 1) {
      const f = i / 100;
      const item4 = rollRubberBandItem(4, () => f);
      const item1 = rollRubberBandItem(1, () => f);
      if (item4.id === 'blue_shell' || item4.id === 'lightning_shrink') fourthPowerCount += 1;
      if (item1.id === 'blue_shell' || item1.id === 'lightning_shrink') firstPowerCount += 1;
    }
    expect(fourthPowerCount).toBeGreaterThan(55);
    expect(firstPowerCount).toBeLessThan(18);
  });
});
