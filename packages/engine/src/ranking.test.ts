import { describe, expect, it } from 'vitest';
import {
  SOLO_BOT_RP_CAP,
  applyAction,
  applyCompetitiveRpTransition,
  canEnterStakeTier,
  computeHandChipSettlements,
  createInitialHand,
  getRankTierForRp,
  projectClientHandState,
} from './index.js';

describe('Kowloon Parlor Ranking & Zero-Sum Economy', () => {
  it('fixes ORAMA-18 non-negative deltas via relative-to-mean zero-sum settlement', () => {
    const chips = computeHandChipSettlements({
      rulesetId: 'orama-18',
      stakeTier: 'mong_kok',
      integrityMode: 'parlor_stakes',
      rawDeltas: { 0: 96, 1: 12, 2: 12, 3: 0 },
      seatBalances: { 0: 2500, 1: 2500, 2: 2500, 3: 2500 },
      winnerSeat: 0,
    });
    expect(chips[0]).toBeGreaterThan(0);
    expect(chips[3]).toBeLessThan(0);
    // Exact zero-sum on Mong Kok (0% tea fee)
    expect(chips[0] + chips[1] + chips[2] + chips[3]).toBe(0);
  });

  it('normalizes chip stakes evenly across Riichi and HK Classic', () => {
    const hk = computeHandChipSettlements({
      rulesetId: 'hk-136-v1',
      stakeTier: 'mong_kok',
      integrityMode: 'parlor_stakes',
      rawDeltas: { 0: 64, 1: -64, 2: 0, 3: 0 },
      seatBalances: { 0: 2500, 1: 2500, 2: 2500, 3: 2500 },
      winnerSeat: 0,
    });
    const riichi = computeHandChipSettlements({
      rulesetId: 'riichi',
      stakeTier: 'mong_kok',
      integrityMode: 'parlor_stakes',
      rawDeltas: { 0: 3900, 1: -3900, 2: 0, 3: 0 },
      seatBalances: { 0: 2500, 1: 2500, 2: 2500, 3: 2500 },
      winnerSeat: 0,
    });
    expect(hk[0]).toBe(100);
    expect(riichi[0]).toBe(100);
    expect(hk[1]).toBe(-100);
    expect(riichi[1]).toBe(-100);
  });

  it('never drops a player below 0 balance and never charges losers on Street Free Table', () => {
    const street = computeHandChipSettlements({
      rulesetId: 'hk-136-v1',
      stakeTier: 'street',
      integrityMode: 'parlor_stakes',
      rawDeltas: { 0: 128, 1: -128, 2: 0, 3: 0 },
      seatBalances: { 0: 0, 1: 0, 2: 0, 3: 0 },
      winnerSeat: 0,
    });
    expect(street[0]).toBeGreaterThanOrEqual(60);
    expect(street[1]).toBe(0);

    const capped = computeHandChipSettlements({
      rulesetId: 'hk-136-v1',
      stakeTier: 'dragon',
      integrityMode: 'parlor_stakes',
      rawDeltas: { 0: 256, 1: -256, 2: 0, 3: 0 },
      seatBalances: { 0: 20000, 1: 350, 2: 20000, 3: 20000 },
      winnerSeat: 0,
    });
    expect(capped[1]).toBe(-350);
    expect(capped[0]).toBeLessThanOrEqual(350);
  });

  it('enforces Backroom Chaos 0-RP firewall, Solo-vs-Bot cap, Rank Floors, and Rank Shield', () => {
    // 1. Backroom Chaos = 0 RP
    const chaos = applyCompetitiveRpTransition({
      currentRp: 500,
      rankShieldActive: false,
      integrityMode: 'backroom_chaos',
      stakeTier: 'mong_kok',
      humanCount: 4,
      outcome: 'win',
      isWinner: true,
      dealtIn: false,
      isTenpaiOnDraw: false,
      winStreak: 3,
    });
    expect(chaos.rpDelta).toBe(0);

    // 2. Solo bot cap at 1199 RP
    const soloCap = applyCompetitiveRpTransition({
      currentRp: 1190,
      rankShieldActive: false,
      integrityMode: 'parlor_stakes',
      stakeTier: 'mong_kok',
      humanCount: 1,
      outcome: 'win',
      isWinner: true,
      dealtIn: false,
      isTenpaiOnDraw: false,
      winStreak: 2,
      isMatchEnd: true,
      matchPlacement: 1,
    });
    expect(soloCap.rpAfter).toBe(SOLO_BOT_RP_CAP);

    // 3. Rank Shield saves first drop below Table Tactician (1200) and shatters on second drop
    const saved = applyCompetitiveRpTransition({
      currentRp: 1205,
      rankShieldActive: false,
      integrityMode: 'parlor_stakes',
      stakeTier: 'tst_vip',
      humanCount: 4,
      outcome: 'win',
      isWinner: false,
      dealtIn: true,
      isTenpaiOnDraw: false,
      winStreak: 0,
    });
    expect(saved.rpAfter).toBe(1200);
    expect(saved.shieldSaved).toBe(true);
    expect(saved.rankShieldActiveAfter).toBe(true);

    const shattered = applyCompetitiveRpTransition({
      currentRp: 1200,
      rankShieldActive: true,
      integrityMode: 'parlor_stakes',
      stakeTier: 'tst_vip',
      humanCount: 4,
      outcome: 'win',
      isWinner: false,
      dealtIn: true,
      isTenpaiOnDraw: false,
      winStreak: 0,
    });
    expect(shattered.rpAfter).toBeLessThan(1200);
    expect(shattered.shieldBroken).toBe(true);
    expect(shattered.rankShieldActiveAfter).toBe(false);
  });

  it('starts players at Tier 1 Tea Regular, gates VIP/Dragon tables, and tracks isTsumogiri', () => {
    const start = getRankTierForRp(0);
    expect(start.tier.id).toBe('tea_regular');
    expect(canEnterStakeTier('street', 0, 0).allowed).toBe(true);
    expect(canEnterStakeTier('tst_vip', 5000, 100).allowed).toBe(false);
    expect(canEnterStakeTier('tst_vip', 3000, 700).allowed).toBe(true);

    const hand = createInitialHand({ rulesetId: 'hk-136-v1', handNumber: 1, prevalentWind: 'E', seed: 'TSUMO1' });
    const drawnId = hand.players[0].drawnTileId!;
    const afterTsumogiri = applyAction(hand, 0, { type: 'discard', tileId: drawnId }, Date.now());
    expect(afterTsumogiri.players[0].discards[0]?.isTsumogiri).toBe(true);
    // Rabbit hunt tiles are hidden while hand is active
    const projectedActive = projectClientHandState(afterTsumogiri, 0);
    expect(projectedActive.rabbitHuntTiles).toBeUndefined();
  });
});
