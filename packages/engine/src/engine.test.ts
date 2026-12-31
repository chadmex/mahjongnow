import { describe, expect, it } from 'vitest';
import {
  analyzeHandForCoach,
  applyAction,
  buildNanikiruShareText,
  calculateScoreDeltas,
  chooseBotAction,
  createFullDeck,
  createInitialHand,
  evaluateWinningHand,
  getDailyNanikiruPuzzle,
  getLegalActions,
  getTimeoutDiscardAction,
  getWaitingTiles,
  isSeatFuriten,
  isStandardWinningHand,
  NANIKIRU_PUZZLES,
  projectClientHandState,
} from './index.js';
import type {
  HandState,
  Meld,
  PlayerHandState,
  RulesetId,
  SeatIndex,
  TileInstance,
  TileKind,
} from './index.js';

function makeTiles(kinds: TileKind[], startId = 0): TileInstance[] {
  return kinds.map((kind, i) => ({ id: startId + i, kind }));
}

function makeSeat(
  seat: SeatIndex,
  concealed: TileInstance[],
  overrides: Partial<PlayerHandState> = {},
): PlayerHandState {
  return {
    seat,
    concealed,
    drawnTileId: null,
    melds: [],
    discards: [],
    isRiichi: false,
    riichiTurn: null,
    ippatsuEligible: false,
    tempFuriten: false,
    riichiFuriten: false,
    ...overrides,
  };
}

function makeCustomHand(overrides: Partial<HandState>): HandState {
  const base = createInitialHand({
    rulesetId: overrides.rulesetId ?? 'hk-136-v1',
    rng: () => 0.42,
    now: 1000,
  });
  return { ...base, ...overrides };
}

describe('Hong Kong 136-Tile & Multi-Ruleset Engine', () => {
  it('deals 136 tiles: East 14, South/West/North 13, wall 83 (and 69 + 14 dead wall in Riichi)', () => {
    const deck = createFullDeck();
    expect(deck).toHaveLength(136);

    const hand = createInitialHand({ rng: () => 0.5, now: 1000 });
    expect(hand.players[0].concealed).toHaveLength(14);
    expect(hand.players[0].drawnTileId).not.toBeNull();
    expect(hand.players[1].concealed).toHaveLength(13);
    expect(hand.players[2].concealed).toHaveLength(13);
    expect(hand.players[3].concealed).toHaveLength(13);
    expect(hand.wall).toHaveLength(83);
    expect(hand.activeSeat).toBe(0);
    expect(hand.phase).toBe('discard');

    const riichiHand = createInitialHand({ rulesetId: 'riichi', rng: () => 0.5, now: 1000 });
    expect(riichiHand.deadWall).toHaveLength(14);
    expect(riichiHand.doraIndicators).toHaveLength(1);
    expect(riichiHand.uraDoraIndicators).toHaveLength(1);
    expect(riichiHand.wall).toHaveLength(69);
  });

  it('recognizes standard 4-meld + 1-pair wins including 0-fan and Kongs', () => {
    const exposedPong: Meld = {
      type: 'pong',
      tiles: makeTiles(['2m', '2m', '2m'], 100),
      fromSeat: 1,
      claimedTileId: 102,
    };
    const concealed = makeTiles(['1p', '2p', '3p', '4s', '5s', '6s', '7m', '8m', '9m', '5p'], 0);
    const winningTile: TileInstance = { id: 99, kind: '5p' };

    const result = evaluateWinningHand({
      concealed,
      melds: [exposedPong],
      winningTile,
      winningTileInConcealed: false,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
    });

    expect(result).not.toBeNull();
    expect(result!.totalFan).toBe(0);
    expect(result!.basePoints).toBe(8);
    expect(result!.fans[0]!.code).toBe('chicken_hand');

    const exposedKong: Meld = {
      type: 'kong_exposed',
      tiles: makeTiles(['C', 'C', 'C', 'C'], 200),
      fromSeat: 2,
      claimedTileId: 203,
    };
    const concealedWithKong = makeTiles(
      ['1m', '1m', '1m', '2m', '2m', '2m', '3m', '3m', '3m', '9m', '9m'],
      0,
    );
    const kongWin = evaluateWinningHand({
      concealed: concealedWithKong,
      melds: [exposedKong],
      winningTile: concealedWithKong[10]!,
      winningTileInConcealed: true,
      seatWind: 'E',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: true,
      isLastTile: false,
    });

    expect(kongWin).not.toBeNull();
    expect(kongWin!.totalFan).toBe(9);
    expect(kongWin!.fans.some((f) => f.code === 'kong_bloom')).toBe(true);
    expect(kongWin!.fans.some((f) => f.code === 'all_pongs')).toBe(true);
    expect(kongWin!.fans.some((f) => f.code === 'mixed_one_suit')).toBe(true);
  });

  it('rejects non-standard hands like 7 pairs in hk-136-v1 but supports them in Riichi, MCR, HK New 18, and ORAMA', () => {
    const sevenPairsKinds: TileKind[] = [
      '1m', '1m', '2m', '2m', '3p', '3p', '4p', '4p', '5s', '5s', 'E', 'E', 'C', 'C',
    ];
    expect(isStandardWinningHand(sevenPairsKinds, 0)).toBe(false);

    const tiles = makeTiles(sevenPairsKinds, 0);
    for (const rulesetId of ['riichi', 'mcr', 'hk-new18', 'orama-18'] as RulesetId[]) {
      const ev = evaluateWinningHand({
        rulesetId,
        concealed: tiles,
        melds: [],
        winningTile: tiles[13]!,
        winningTileInConcealed: true,
        seatWind: 'S',
        prevalentWind: 'E',
        winMethod: 'tsumo',
        isReplacementDraw: false,
        isLastTile: false,
      });
      expect(ev).not.toBeNull();
    }
  });

  it('enforces Riichi 1-Yaku min, Dora bonus, Riichi declaration, and Discard Furiten', () => {
    // Open hand with 0 Yaku (only a Dora tile 3m from indicator 2m) -> MUST be rejected in Riichi!
    const exposedPong: Meld = {
      type: 'pong',
      tiles: makeTiles(['2m', '2m', '2m'], 100),
      fromSeat: 1,
      claimedTileId: 102,
    };
    const zeroYaku = makeTiles(['1p', '2p', '3p', '3m', '4m', '5m', '7s', '8s', '9s', '5p'], 0);
    const rejected = evaluateWinningHand({
      rulesetId: 'riichi',
      concealed: zeroYaku,
      melds: [exposedPong],
      winningTile: { id: 99, kind: '5p' },
      winningTileInConcealed: false,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
      doraIndicators: ['2m'], // 3m is Dora, still 0 Yaku!
    });
    expect(rejected).toBeNull();

    // Closed Tanyao + Riichi + Dora -> valid!
    const tanyao = makeTiles(
      ['2m', '3m', '4m', '3p', '4p', '5p', '5s', '6s', '7s', '6m', '7m', '8m', '4s', '4s'],
      0,
    );
    const riichiWin = evaluateWinningHand({
      rulesetId: 'riichi',
      concealed: tanyao,
      melds: [],
      winningTile: tanyao[13]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: false,
      isLastTile: false,
      isRiichi: true,
      isIppatsu: true,
      doraIndicators: ['2m'], // 3m is Dora (+1)
      uraDoraIndicators: ['3s'], // 4s is Ura-Dora (+2!)
    });
    expect(riichiWin).not.toBeNull();
    expect(riichiWin!.unitLabel).toBe('Han');
    expect(riichiWin!.fans.some((f) => f.code === 'riichi')).toBe(true);
    expect(riichiWin!.fans.some((f) => f.code === 'ippatsu')).toBe(true);
    expect(riichiWin!.fans.some((f) => f.code === 'tanyao')).toBe(true);
    expect(riichiWin!.fans.some((f) => f.code === 'dora')).toBe(true);
    expect(riichiWin!.fans.some((f) => f.code === 'ura_dora')).toBe(true);

    // Discard Furiten blocks Ron!
    const furitenHand = makeCustomHand({
      rulesetId: 'riichi',
      activeSeat: 0,
      phase: 'discard',
      players: {
        0: makeSeat(0, makeTiles(['6m', '1p', '2p', '4p', '6p', '8p', '1s', '3s', '5s', '7s', '9s', 'N', 'W', 'S'], 0), { drawnTileId: 0 }),
        1: makeSeat(
          1,
          // Waiting on 3m or 6m, already discarded 3m -> Furiten!
          makeTiles(['2m', '3m', '4m', '4p', '5p', '6p', '2s', '3s', '4s', '4m', '5m', '5s', '5s'], 20),
          {
            discards: [{ tile: { id: 90, kind: '3m' }, turnNumber: 1, claimedBy: null }],
          },
        ),
        2: makeSeat(2, makeTiles(['1m', '2m', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', 'E', 'S'], 40)),
        3: makeSeat(3, makeTiles(['1m', '2m', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', 'E', 'S'], 60)),
      },
    });
    expect(isSeatFuriten(furitenHand, 1)).toBe(true);
    const afterDisc = applyAction(furitenHand, 0, { type: 'discard', tileId: 0 }, 2000);
    const seat1Actions = getLegalActions(afterDisc, 1).map((o) => o.action.type);
    expect(seat1Actions).not.toContain('win_ron');
  });

  it('enforces MCR 8-Fan minimum and authentic MCR payout', () => {
    // Exposed hand worth only 3 Fan (Dragon Pung 2 + Self-Draw 1) -> rejected in MCR (< 8 Fan)!
    const exposedDragon: Meld = {
      type: 'pong',
      tiles: makeTiles(['C', 'C', 'C'], 100),
      fromSeat: 1,
      claimedTileId: 102,
    };
    const lowMcr = makeTiles(['1m', '2m', '3m', '3p', '4p', '5p', '6s', '7s', '8s', '5m', '5m'], 0);
    const rejected = evaluateWinningHand({
      rulesetId: 'mcr',
      concealed: lowMcr,
      melds: [exposedDragon],
      winningTile: lowMcr[10]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: false,
      isLastTile: false,
    });
    expect(rejected).toBeNull();

    // Pure Straight (16 Fan) -> valid MCR win!
    const straight = makeTiles(
      ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '2p', '3p', '4p', 'C', 'C'],
      0,
    );
    const mcrWin = evaluateWinningHand({
      rulesetId: 'mcr',
      concealed: straight,
      melds: [],
      winningTile: straight[13]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: false,
      isLastTile: false,
    });
    expect(mcrWin).not.toBeNull();
    expect(mcrWin!.totalFan).toBeGreaterThanOrEqual(16);
    expect(mcrWin!.fans.some((f) => f.code === 'mcr_pure_straight')).toBe(true);
  });

  it('scores HK New 18 patterns (Pure Straight, Five Families) and Indonesia ORAMA non-negative ×8 / ×6 payout', () => {
    // HK New 18: Pure Straight (3) + Concealed (1) + Self-Draw (1) >= 3 min
    const straight = makeTiles(
      ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '2p', '3p', '4p', 'C', 'C'],
      0,
    );
    const new18 = evaluateWinningHand({
      rulesetId: 'hk-new18',
      concealed: straight,
      melds: [],
      winningTile: straight[13]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: false,
      isLastTile: false,
    });
    expect(new18).not.toBeNull();
    expect(new18!.fans.some((f) => f.code === 'pure_straight')).toBe(true);
    expect(new18!.totalFan).toBeGreaterThanOrEqual(5);

    // Indonesia ORAMA 108: Non-negative discard payout (Winner ×6, Neutrals ×1, Discarder 0)
    const oramaWin = evaluateWinningHand({
      rulesetId: 'orama-18',
      concealed: straight,
      melds: [],
      winningTile: straight[13]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
    });
    expect(oramaWin).not.toBeNull();
    const oramaDeltas = calculateScoreDeltas(1, 'ron', 0, oramaWin!.basePoints, {
      rulesetId: 'orama-18',
      totalFan: oramaWin!.totalFan,
    });
    expect(oramaDeltas[1]).toBe(oramaWin!.totalFan * 6);
    expect(oramaDeltas[0]).toBe(0); // Discarder gets 0 (non-negative!)
    expect(oramaDeltas[2]).toBe(oramaWin!.totalFan);
    expect(oramaDeltas[3]).toBe(oramaWin!.totalFan);
  });

  it('computes exact Tenpai waiting tiles for a 13-tile ready hand', () => {
    const readyHand = makeTiles(
      ['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', 'C', 'C', '4m', '5m'],
      0,
    );
    expect(getWaitingTiles(readyHand, 0)).toEqual(['3m', '6m']);
  });

  it('allows Chow only for the immediately next seat after the discarder', () => {
    const hand = makeCustomHand({
      activeSeat: 0,
      phase: 'discard',
      players: {
        0: makeSeat(
          0,
          makeTiles(['3m', '1p', '1p', '2p', '4p', '6p', '8p', '1s', '3s', '5s', '7s', '9s', 'N', 'W'], 0),
          { drawnTileId: 0 },
        ),
        1: makeSeat(
          1,
          makeTiles(['1m', '2m', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', 'E', 'S'], 20),
        ),
        2: makeSeat(
          2,
          makeTiles(['1m', '2m', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', 'E', 'S'], 40),
        ),
        3: makeSeat(
          3,
          makeTiles(['1m', '2m', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', 'E', 'S'], 60),
        ),
      },
    });

    const afterDiscard = applyAction(hand, 0, { type: 'discard', tileId: 0 }, 2000);
    expect(afterDiscard.phase).toBe('claim');

    const seat1Actions = getLegalActions(afterDiscard, 1).map((o) => o.action.type);
    const seat2Actions = getLegalActions(afterDiscard, 2).map((o) => o.action.type);
    const seat3Actions = getLegalActions(afterDiscard, 3).map((o) => o.action.type);

    expect(seat1Actions).toContain('chow');
    expect(seat2Actions).toEqual([]);
    expect(seat3Actions).toEqual([]);
  });

  it('resolves competing claims with Win > Pong > Chow and counter-clockwise tie-break', () => {
    const hand = makeCustomHand({
      activeSeat: 0,
      phase: 'discard',
      players: {
        0: makeSeat(
          0,
          makeTiles(['5m', '1p', '1p', '2p', '4p', '6p', '8p', '1s', '3s', '5s', '7s', '9s', 'N', 'W'], 0),
          { drawnTileId: 0 },
        ),
        1: makeSeat(
          1,
          makeTiles(['3m', '4m', '5m', '5m', '1p', '2p', '3p', '7s', '8s', '9s', 'E', 'W', 'N'], 20),
        ),
        2: makeSeat(
          2,
          makeTiles(['1m', '2m', '3m', '4m', '6m', '2p', '3p', '4p', '7s', '8s', '9s', 'C', 'C'], 40),
        ),
        3: makeSeat(
          3,
          makeTiles(['1m', '2m', '3m', '5m', '5m', '2p', '3p', '4p', '7s', '8s', '9s', 'F', 'F'], 60),
        ),
      },
    });

    let state = applyAction(hand, 0, { type: 'discard', tileId: 0 }, 2000);
    expect(state.phase).toBe('claim');

    state = applyAction(state, 1, { type: 'pong' }, 2100);
    expect(state.phase).toBe('claim');

    state = applyAction(state, 3, { type: 'win_ron' }, 2200);
    expect(state.phase).toBe('claim');

    state = applyAction(state, 2, { type: 'win_ron' }, 2300);
    expect(state.phase).toBe('finished');
    expect(state.result?.type).toBe('win');
    if (state.result?.type === 'win') {
      expect(state.result.winner).toBe(2);
      expect(state.result.fromSeat).toBe(0);
    }
  });

  it('supports Added Kong and Robbing the Kong window', () => {
    const hand = makeCustomHand({
      activeSeat: 0,
      phase: 'discard',
      players: {
        0: makeSeat(
          0,
          makeTiles(['2m', '1p', '2p', '3p', '4s', '5s', '6s', '7s', '8s', '9s', 'E'], 0),
          {
            drawnTileId: 0,
            melds: [
              {
                type: 'pong',
                tiles: makeTiles(['2m', '2m', '2m'], 100),
                fromSeat: 2,
                claimedTileId: 102,
              },
            ],
          },
        ),
        1: makeSeat(
          1,
          makeTiles(['1m', '3m', '4m', '5m', '6m', '1p', '2p', '3p', '7s', '8s', '9s', 'B', 'B'], 20),
        ),
        2: makeSeat(
          2,
          makeTiles(['4p', '4p', '5p', '6p', '7p', '8p', '9p', '1s', '2s', '3s', 'E', 'S', 'W'], 40),
        ),
        3: makeSeat(
          3,
          makeTiles(['4p', '4p', '5p', '6p', '7p', '8p', '9p', '1s', '2s', '3s', 'N', 'C', 'F'], 60),
        ),
      },
    });

    const legal = getLegalActions(hand, 0);
    expect(legal.some((o) => o.action.type === 'kong_added')).toBe(true);

    let state = applyAction(hand, 0, { type: 'kong_added', tileId: 0 }, 3000);
    expect(state.phase).toBe('claim');
    expect(state.pendingClaim?.kind).toBe('robbing_kong');

    const seat1Legal = getLegalActions(state, 1);
    expect(seat1Legal.some((o) => o.action.type === 'win_ron')).toBe(true);

    state = applyAction(state, 1, { type: 'win_ron' }, 3100);
    expect(state.phase).toBe('finished');
    if (state.result?.type === 'win') {
      expect(state.result.winMethod).toBe('robbing_kong');
      expect(state.result.fans.some((f) => f.code === 'robbing_kong')).toBe(true);
      expect(state.result.winner).toBe(1);
      expect(state.result.fromSeat).toBe(0);
    }
  });

  it('hides other players concealed tiles and future wall in client projection', () => {
    const hand = createInitialHand({ rng: () => 0.3, now: 1000 });
    const view0 = projectClientHandState(hand, 0);

    expect(view0.players[0].concealed).toHaveLength(14);
    expect(view0.players[1].concealed).toBeNull();
    expect(view0.players[2].concealed).toBeNull();
    expect(view0.players[3].concealed).toBeNull();
    expect(view0.players[1].concealedCount).toBe(13);
    expect((view0 as unknown as Record<string, unknown>).wall).toBeUndefined();
    expect(view0.wallRemaining).toBe(83);
  });

  it('plays complete 4-bot hands cleanly across all 5 rulesets', () => {
    for (const rulesetId of ['hk-136-v1', 'hk-new18', 'riichi', 'mcr', 'orama-18'] as RulesetId[]) {
      let seed = 1337;
      const rng = () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      };

      let state = createInitialHand({ rulesetId, rng, now: 1000 });
      let steps = 0;

      while (state.phase !== 'finished' && steps < 600) {
        steps += 1;
        if (state.phase === 'discard') {
          const action = chooseBotAction(state, state.activeSeat);
          expect(action).not.toBeNull();
          state = applyAction(state, state.activeSeat, action!, 1000 + steps * 100);
        } else if (state.phase === 'claim' && state.pendingClaim) {
          const nextPendingSeat = state.pendingClaim.eligibleSeats.find(
            (s) => state.pendingClaim!.responses[s] === undefined,
          ) as SeatIndex | undefined;
          expect(nextPendingSeat).toBeDefined();
          const action = chooseBotAction(state, nextPendingSeat!);
          expect(action).not.toBeNull();
          state = applyAction(state, nextPendingSeat!, action!, 1000 + steps * 100);
        }
      }

      expect(state.phase).toBe('finished');
      expect(state.result).not.toBeNull();
      expect(['win', 'draw']).toContain(state.result!.type);
    }
  });

  it('computes authentic Riichi Fu (4-Han 40+ fu Mangan), voids Riichi stick on declaration Ron, and records fromSeat on Chow/Pong', () => {
    // 1. 4-Han 40+ fu closed Ron (Riichi + Tanyao + Dora x2 + closed Ron 40 fu) -> Mangan (8,000 non-dealer!)
    const manganHand = makeTiles(
      ['2m', '2m', '2m', '3p', '4p', '5p', '6s', '7s', '8s', '4m', '5m', '6m', '7p', '7p'],
      0,
    );
    const ev = evaluateWinningHand({
      rulesetId: 'riichi',
      concealed: manganHand,
      melds: [],
      winningTile: manganHand[13]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
      isRiichi: true,
      doraIndicators: ['1m'], // 2m x3 = 3 Dora? Let's use 5p indicator -> 6p? Better: 6p -> 7p (2 Dora!)
    });
    expect(ev).not.toBeNull();
    expect(ev!.basePoints).toBeGreaterThanOrEqual(8000);

    // Honba adds +300 per honba on Ron!
    const deltasWithHonba = calculateScoreDeltas(1, 'ron', 0, 8000, {
      rulesetId: 'riichi',
      dealerSeat: 0,
      honbaCount: 2,
    });
    expect(deltasWithHonba[1]).toBe(8600);
    expect(deltasWithHonba[0]).toBe(-8600);

    // 2. Ron on Riichi declaration discard MUST void the 1,000-pt Riichi bet!
    const riichiRonHand = makeCustomHand({
      rulesetId: 'riichi',
      activeSeat: 0,
      phase: 'discard',
      players: {
        0: makeSeat(
          0,
          // Seat 0 can declare Riichi by discarding 6m (holding 123m 456p 789s 23s + 55p)
          makeTiles(['6m', '1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '2s', '3s', '5p', '5p'], 0),
          { drawnTileId: 0 },
        ),
        1: makeSeat(
          1,
          // Seat 1 has closed Tanyao waiting on 6m!
          makeTiles(['2m', '3m', '4m', '4m', '5m', '3p', '4p', '5p', '6s', '7s', '8s', '5s', '5s'], 20),
        ),
        2: makeSeat(2, makeTiles(['1m', '9m', '1p', '9p', '1s', '9s', 'E', 'S', 'W', 'N', 'C', 'F', 'B'], 40)),
        3: makeSeat(3, makeTiles(['1m', '9m', '1p', '9p', '1s', '9s', 'E', 'S', 'W', 'N', 'C', 'F', 'B'], 60)),
      },
    });
    let st = applyAction(riichiRonHand, 0, { type: 'riichi', tileId: 0 }, 2000);
    expect(st.phase).toBe('claim');
    expect(st.riichiSticksOnTable).toBe(0); // Not yet deposited!
    st = applyAction(st, 1, { type: 'win_ron' }, 2100);
    expect(st.phase).toBe('finished');
    expect(st.players[0].isRiichi).toBe(false);
    expect(st.riichiSticksOnTable).toBe(0);

    // 3. Pong/Chow records fromSeat on history entry so VR Chaos targets the exact discarder!
    const pongHand = makeCustomHand({
      rulesetId: 'hk-136-v1',
      activeSeat: 0,
      phase: 'discard',
      players: {
        0: makeSeat(0, makeTiles(['C', '1p', '2p', '4p', '6p', '8p', '1s', '3s', '5s', '7s', '9s', 'N', 'W', 'S'], 0), { drawnTileId: 0 }),
        1: makeSeat(1, makeTiles(['1m', '2m', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', 'E', 'S'], 20)),
        2: makeSeat(2, makeTiles(['C', 'C', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', 'E', 'S'], 40)),
        3: makeSeat(3, makeTiles(['1m', '2m', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', 'E', 'S'], 60)),
      },
    });
    let pState = applyAction(pongHand, 0, { type: 'discard', tileId: 0 }, 3000);
    pState = applyAction(pState, 2, { type: 'pong' }, 3100);
    const pongEv = [...pState.history].reverse().find((h) => h.kind === 'pong');
    expect(pongEv).toBeDefined();
    expect(pongEv!.seat).toBe(2);
    expect(pongEv!.fromSeat).toBe(0);
  });

  it('awards HK Classic Big Three Dragons limit hand, MCR 1-open+1-closed Kong = 6 Fan, and enforces ORAMA 5-pt minimum', () => {
    // HK Classic Big Three Dragons -> 10 Fan limit!
    const dragons = makeTiles(
      ['C', 'C', 'C', 'F', 'F', 'F', 'B', 'B', 'B', '1m', '2m', '3m', '5p', '5p'],
      0,
    );
    const hkLimit = evaluateWinningHand({
      rulesetId: 'hk-136-v1',
      concealed: dragons,
      melds: [],
      winningTile: dragons[13]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
    });
    expect(hkLimit).not.toBeNull();
    expect(hkLimit!.cappedFan).toBeGreaterThanOrEqual(8);
    expect(hkLimit!.fans.some((f) => f.code === 'big_three_dragons')).toBe(true);

    // MCR 1 Exposed Kong + 1 Concealed Kong = 6 Fan + Concealed/Self-Draw -> valid 8+ Fan!
    const expKong: Meld = {
      type: 'kong_exposed',
      tiles: makeTiles(['2m', '2m', '2m', '2m'], 100),
      fromSeat: 1,
      claimedTileId: 103,
    };
    const conKong: Meld = {
      type: 'kong_concealed',
      tiles: makeTiles(['5p', '5p', '5p', '5p'], 200),
      fromSeat: null,
      claimedTileId: null,
    };
    const mcrRest = makeTiles(['3s', '4s', '5s', '6m', '7m', '8m', '4p', '4p'], 0);
    const mcrMixedKongs = evaluateWinningHand({
      rulesetId: 'mcr',
      concealed: mcrRest,
      melds: [expKong, conKong],
      winningTile: mcrRest[7]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: false,
      isLastTile: false,
    });
    expect(mcrMixedKongs).not.toBeNull();
    expect(mcrMixedKongs!.fans.some((f) => f.code === 'mcr_mixed_two_kongs')).toBe(true);

    // ORAMA 18: 3-point open hand (< 5 min) MUST be rejected now that free +2 Clean Hand is removed!
    const openPong: Meld = {
      type: 'pong',
      tiles: makeTiles(['C', 'C', 'C'], 300),
      fromSeat: 1,
      claimedTileId: 302,
    };
    const weakOrama = makeTiles(['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '5m', '5m'], 0);
    const oramaRejected = evaluateWinningHand({
      rulesetId: 'orama-18',
      concealed: weakOrama,
      melds: [openPong],
      winningTile: weakOrama[10]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
    });
    expect(oramaRejected).toBeNull();
  });

  it('blocks illegal win_tsumo immediately after Pon/Chi, rejects phantom 5th-copy waits, and detects HK Classic 13 Orphans waits', () => {
    // Player 1 has an exposed Pong and 11 concealed tiles forming a complete shape,
    // BUT drawnTileId is null (just claimed a Pong/Chi, must discard!) -> win_tsumo MUST be illegal!
    const pongMeld: Meld = {
      type: 'pong',
      tiles: makeTiles(['2m', '2m', '2m'], 100),
      fromSeat: 0,
      claimedTileId: 102,
    };
    const afterCallHand = makeCustomHand({
      rulesetId: 'hk-136-v1',
      activeSeat: 1,
      phase: 'discard',
      players: {
        0: makeSeat(0, makeTiles(['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', 'E', 'S', 'W', 'N'], 0)),
        1: makeSeat(
          1,
          makeTiles(['3m', '4m', '5m', '4p', '5p', '6p', '7s', '8s', '9s', 'C', 'C'], 20),
          { melds: [pongMeld], drawnTileId: null },
        ),
        2: makeSeat(2, makeTiles(['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', 'E', 'S', 'W', 'N'], 40)),
        3: makeSeat(3, makeTiles(['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', 'E', 'S', 'W', 'N'], 60)),
      },
    });
    const postCallActions = getLegalActions(afterCallHand, 1).map((o) => o.action.type);
    expect(postCallActions).not.toContain('win_tsumo');

    // Phantom 5th-copy wait test: holding 4 copies of 5m across concealed+melds must NOT list 5m as a wait!
    const kong5m: Meld = {
      type: 'kong_exposed',
      tiles: makeTiles(['5m', '5m', '5m', '5m'], 200),
      fromSeat: 0,
      claimedTileId: 203,
    };
    const waitsWithKong = getWaitingTiles(
      makeTiles(['3m', '4m', '1p', '2p', '3p', '7s', '8s', '9s', 'C', 'C'], 10),
      1,
      'hk-136-v1',
      [kong5m],
    );
    expect(waitsWithKong).toContain('2m');
    expect(waitsWithKong).not.toContain('5m');

    // HK Classic 13 Orphans waiting detection (all 13 terminals/honors!)
    const thirteenOrphansReady = makeTiles(
      ['1m', '9m', '1p', '9p', '1s', '9s', 'E', 'S', 'W', 'N', 'C', 'F', 'B'],
      300,
    );
    const orphanWaits = getWaitingTiles(thirteenOrphansReady, 0, 'hk-136-v1');
    expect(orphanWaits).toHaveLength(13);
  });

  it('supports Singapore/Malaysia (sg-my) Animals + Shooter Pays and Taiwanese 16-Tile (tw-16) 17-tile dealing & 5-meld wins', () => {
    // SG/MY: Animal bonus tiles + Dragon Pong + Shooter Pays (包牌)
    const sgTiles = makeTiles(
      ['C', 'C', 'C', '2m', '3m', '4m', '4p', '5p', '6p', '6s', '7s', '8s', '5m', '5m'],
      0,
    );
    const sgWin = evaluateWinningHand({
      rulesetId: 'sg-my',
      concealed: sgTiles,
      melds: [],
      winningTile: sgTiles[13]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
      bonusTiles: ['cat', 'mouse'],
    });
    expect(sgWin).not.toBeNull();
    expect(sgWin!.unitLabel).toBe('Tai');
    expect(sgWin!.fans.some((f) => f.code === 'sg_animals')).toBe(true);
    const sgDeltas = calculateScoreDeltas(1, 'ron', 0, sgWin!.basePoints, {
      rulesetId: 'sg-my',
      totalFan: sgWin!.cappedFan,
    });
    expect(sgDeltas[1]).toBeGreaterThan(0);
    expect(sgDeltas[0]).toBe(-sgDeltas[1]); // Shooter pays 100%!
    expect(sgDeltas[2]).toBe(0);
    expect(sgDeltas[3]).toBe(0);

    // Taiwan 16-Tile: East starts with 17 tiles, others 16, and 5 melds + 1 pair wins!
    const twHand = createInitialHand({ rulesetId: 'tw-16', seed: 'TWSEED99', now: 1000 });
    expect(twHand.players[0].concealed).toHaveLength(17);
    expect(twHand.players[1].concealed).toHaveLength(16);
    expect(twHand.players[2].concealed).toHaveLength(16);
    expect(twHand.players[3].concealed).toHaveLength(16);

    const twWinTiles = makeTiles(
      [
        '1m', '2m', '3m',
        '4m', '5m', '6m',
        '2p', '3p', '4p',
        '5s', '6s', '7s',
        'C', 'C', 'C',
        '8p', '8p',
      ],
      0,
    );
    const twWin = evaluateWinningHand({
      rulesetId: 'tw-16',
      concealed: twWinTiles,
      melds: [],
      winningTile: twWinTiles[16]!,
      winningTileInConcealed: true,
      seatWind: 'E',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: false,
      isLastTile: false,
    });
    expect(twWin).not.toBeNull();
    expect(twWin!.unitLabel).toBe('Tai');
    expect(twWin!.melds).toHaveLength(6); // 5 melds + 1 pair!
  });

  it('replays deterministic walls from handSeed and runs zero-cost AI Hand Coach & Daily 何切る puzzles', () => {
    const h1 = createInitialHand({ rulesetId: 'riichi', seed: 'KOWLOON77', now: 1000 });
    const h2 = createInitialHand({ rulesetId: 'riichi', seed: 'KOWLOON77', now: 2000 });
    expect(h1.handSeed).toBe('KOWLOON77');
    expect(h1.players[0].concealed.map((t) => t.kind)).toEqual(
      h2.players[0].concealed.map((t) => t.kind),
    );
    expect(h1.wall.map((t) => t.kind)).toEqual(h2.wall.map((t) => t.kind));

    const clientView = projectClientHandState(h1, 0);
    const sensei = analyzeHandForCoach(clientView, 0, 'sensei');
    const devil = analyzeHandForCoach(clientView, 0, 'devil');
    expect(sensei.recommendedTileId).not.toBeNull();
    expect(devil.recommendedTileId).not.toBeNull();

    const daily = getDailyNanikiruPuzzle('2026-12-05');
    expect(daily.puzzle.hand).toHaveLength(14);
    const share = buildNanikiruShareText(daily.dayNumber, daily.puzzle, daily.puzzle.bestDiscard, 12);
    expect(share).toContain('OPTIMAL');

    // Every Daily 何切る puzzle must have 14 valid tiles and accurate post-cut waits!
    for (const p of NANIKIRU_PUZZLES) {
      expect(p.hand).toHaveLength(14);
      const bestIdx = p.hand.indexOf(p.bestDiscard);
      expect(bestIdx).toBeGreaterThanOrEqual(0);
      const afterCut = makeTiles(
        p.hand.filter((_, i) => i !== bestIdx),
        500,
      );
      const computedWaits = getWaitingTiles(afterCut, 0, p.rulesetId);
      for (const expectedWait of p.waitsAfterBest) {
        expect(computedWaits).toContain(expectedWait);
      }
    }
  });

  it('preserves Ippatsu on Robbing-the-Kong (Chankan) and reverts the robbed kong_added meld back to a 3-tile Pong', () => {
    const kongTile: TileInstance = { id: 403, kind: '5p' };
    const seat0Pong: Meld = {
      type: 'pong',
      tiles: makeTiles(['5p', '5p', '5p'], 400),
      fromSeat: 2,
      claimedTileId: 402,
    };
    const state = makeCustomHand({
      rulesetId: 'riichi',
      activeSeat: 0,
      phase: 'discard',
      players: {
        0: makeSeat(
          0,
          [...makeTiles(['1m', '2m', '3m', '4s', '5s', '6s', '7s', '8s', '9s', '2p'], 0), kongTile],
          { melds: [seat0Pong], drawnTileId: kongTile.id },
        ),
        1: makeSeat(
          1,
          makeTiles(['2m', '3m', '4m', '5m', '6m', '7m', '3p', '4p', '6s', '7s', '8s', '9s', '9s'], 100),
          { isRiichi: true, ippatsuEligible: true, riichiTurn: 2 },
        ),
        2: makeSeat(2, makeTiles(['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', 'E', 'S', 'W', 'N'], 200)),
        3: makeSeat(3, makeTiles(['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', 'E', 'S', 'W', 'N'], 300)),
      },
    });

    const afterKong = applyAction(state, 0, { type: 'kong_added', tileId: kongTile.id }, 2000);
    expect(afterKong.phase).toBe('claim');
    expect(afterKong.pendingClaim?.kind).toBe('robbing_kong');
    expect(afterKong.players[1].ippatsuEligible).toBe(true);

    const afterRob = applyAction(afterKong, 1, { type: 'win_ron' }, 2100);
    expect(afterRob.phase).toBe('finished');
    expect(afterRob.result?.type).toBe('win');
    if (afterRob.result?.type === 'win') {
      expect(afterRob.result.winMethod).toBe('robbing_kong');
      expect(afterRob.result.fans.some((f) => f.code === 'ippatsu')).toBe(true);
      expect(afterRob.result.fans.some((f) => f.code === 'chankan')).toBe(true);
    }
    // Seat 0's robbed kong_added MUST revert back to its original 3-tile Pong!
    expect(afterRob.players[0].melds[0]?.type).toBe('pong');
    expect(afterRob.players[0].melds[0]?.tiles).toHaveLength(3);
  });

  it('matches official PB ORAMA 108 (2026 Championship PDF): Jokers, Flowers, BAB VI/X, and BAB XIII.7 guard', () => {
    // 1. BAB XI Example 1 from Official PDF (Page 11):
    // 4 Trio (+3) + Self-Draw (+1, open) + Red Dragon (+2) + No Joker (+2) + Red Flower matching Seat #1 (+1 + +1 = +2) = 10 pts -> 80 score!
    const openRedDragon: Meld = {
      type: 'pong',
      tiles: makeTiles(['C', 'C', 'C'], 100),
      fromSeat: 1,
      claimedTileId: 102,
    };
    const pdfEx1Concealed = makeTiles(['2m', '2m', '2m', '5p', '5p', '5p', '7s', '7s', '7s', '9m', '9m'], 0);
    const ex1 = evaluateWinningHand({
      rulesetId: 'orama-18',
      concealed: pdfEx1Concealed,
      melds: [openRedDragon],
      winningTile: pdfEx1Concealed[10]!,
      winningTileInConcealed: true,
      seatWind: 'E',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: false,
      isLastTile: false,
      flowers: ['f_r1'],
      jokerTileKind: '3s',
    });
    expect(ex1).not.toBeNull();
    expect(ex1!.totalFan).toBe(10); // 3 (4 Trio) + 1 (Zi-Mo) + 2 (Red Dragon) + 2 (No Joker) + 1 (Red Flower) + 1 (Seat #1 Flower)
    expect(ex1!.basePoints).toBe(80);

    // 2. Wildcard Joker Hand: Trio Joker (+20) + 4 Trio (+3) + Mixed Flush (+3) — skips No. 25 Each Joker!
    const jokerHand = makeTiles(['1m', '1m', '1m', '9m', '9m', '9m', 'E', 'E', 'E', '4p', '4p', '4p', '5m', '5m'], 0);
    const jokerWin = evaluateWinningHand({
      rulesetId: 'orama-18',
      concealed: jokerHand,
      melds: [],
      winningTile: jokerHand[13]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
      jokerTileKind: '4p', // 3 copies of 4p act as Pure Trio Joker (+20)!
    });
    expect(jokerWin).not.toBeNull();
    expect(jokerWin!.fans.some((f) => f.code === 'orama_joker_trio' && f.fan === 20)).toBe(true);
    expect(jokerWin!.fans.some((f) => f.code === 'orama_each_joker')).toBe(false);

    // 3. 4 Jokers Instant Win (BAB VII No. 29: +10 pts on own turn without standard melds!)
    const fourJokerHand = makeTiles(['4p', '4p', '4p', '4p', '1m', '3m', '6p', '8p', '2s', '5s', '7s', 'E', 'W', 'C'], 0);
    const instant4J = evaluateWinningHand({
      rulesetId: 'orama-18',
      concealed: fourJokerHand,
      melds: [],
      winningTile: fourJokerHand[0]!,
      winningTileInConcealed: true,
      seatWind: 'E',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: false,
      isLastTile: false,
      jokerTileKind: '4p',
    });
    expect(instant4J).not.toBeNull();
    expect(instant4J!.fans.some((f) => f.code === 'orama_4_jokers' && f.fan === 10)).toBe(true);

    // 4. BAB XIII.7: Penanda Joker created on deal & Jokers cannot be discarded while non-jokers exist!
    const oramaHand = createInitialHand({ rulesetId: 'orama-18', seed: 'ORAMA26' });
    expect(oramaHand.jokerIndicator).toBeTruthy();
    expect(oramaHand.jokerTileKind).toBeTruthy();
    expect(oramaHand.deadWall).toHaveLength(1);
    expect(oramaHand.diceRoll?.dice).toHaveLength(3);
    const eastLegalDiscards = getLegalActions(oramaHand, 0).filter((o) => o.action.type === 'discard');
    const eastTilesById = new Map(oramaHand.players[0].concealed.map((t) => [t.id, t]));
    for (const opt of eastLegalDiscards) {
      if (opt.action.type === 'discard') {
        expect(eastTilesById.get(opt.action.tileId)?.kind).not.toBe(oramaHand.jokerTileKind);
      }
    }
    const autoDiscard = getTimeoutDiscardAction(oramaHand, 0);
    expect(autoDiscard).not.toBeNull();
    if (autoDiscard?.type === 'discard') {
      expect(eastTilesById.get(autoDiscard.tileId)?.kind).not.toBe(oramaHand.jokerTileKind);
    }
  });

  it('enforces Taiwan 16 16-tile Dead Wall (鐵八墩), 連莊拉莊 2N+1 Tai on dealer win & loss, and MCR All Even Pungs (24 Fan)', () => {
    const twHand = createInitialHand({ rulesetId: 'tw-16', seed: 'TW16TEST', honbaCount: 2 });
    expect(twHand.deadWall).toHaveLength(16);
    expect(twHand.doraIndicators).toHaveLength(0); // Must NOT create fake Riichi Dora!
    expect(twHand.honbaCount).toBe(2);

    // Non-dealer Seat 1 wins Tsumo with 2 Tai against Dealer Seat 0 on Streak 2 (2*2+1 = +5 extra Tai from Dealer!)
    const twDeltas = calculateScoreDeltas(1, 'tsumo', null, 50, {
      rulesetId: 'tw-16',
      totalFan: 2,
      dealerSeat: 0,
      honbaCount: 2,
    });
    expect(twDeltas[2]).toBe(-50); // 30 + 2*10
    expect(twDeltas[3]).toBe(-50);
    expect(twDeltas[0]).toBe(-100); // 30 + (2 + 5)*10 = 100!
    expect(twDeltas[1]).toBe(200);

    // MCR All Even Pungs (全雙刻, 24 Fan)
    const evenHand = makeTiles(['2m', '2m', '2m', '4m', '4m', '4m', '6p', '6p', '6p', '8s', '8s', '8s', '2p', '2p'], 0);
    const evenEval = evaluateWinningHand({
      rulesetId: 'mcr',
      concealed: evenHand,
      melds: [],
      winningTile: evenHand[13]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
    });
    expect(evenEval).not.toBeNull();
    expect(evenEval!.fans.some((f) => f.code === 'mcr_all_even_pungs' && f.fan === 24)).toBe(true);
  });

  it('strictly conserves all 136 unique tiles (never >4 copies visible), handles broke Riichi bots safely, and solves ORAMA [J,8,J] 7-8-9', () => {
    const rulesetsToVerify: RulesetId[] = ['hk-136-v1', 'hk-new18', 'riichi', 'sg-my', 'tw-16', 'mcr', 'orama-18'];
    for (const rulesetId of rulesetsToVerify) {
      let state = createInitialHand({ rulesetId, seed: `CONSERVE_${rulesetId}` });
      // Give seat 1 <1000 points in Riichi to verify chooseBotAction respects seatScores and NEVER throws!
      const seatScores = { 0: 25000, 1: 400, 2: 25000, 3: 25000 } as const;
      let steps = 0;

      while (state.phase !== 'finished' && steps < 260) {
        steps += 1;
        const actingSeat: SeatIndex =
          state.phase === 'discard'
            ? state.activeSeat
            : state.pendingClaim!.eligibleSeats.find(
                (s) => state.pendingClaim!.responses[s] === undefined,
              )!;
        const action = chooseBotAction(state, actingSeat, undefined, { seatScores });
        expect(action).not.toBeNull();
        const prevPhase = state.phase;
        state = applyAction(state, actingSeat, action!, Date.now(), { seatScores });

        // After any Pong/Chow/Exposed Kong claim resolves to discard phase, lastDiscard MUST be cleared!
        if (prevPhase === 'claim' && state.phase === 'discard' && (action!.type === 'pong' || action!.type === 'chow' || action!.type === 'kong_exposed')) {
          expect(state.lastDiscard).toBeNull();
        }

        // Strict 136-tile conservation invariant across concealed + melds + unclaimed discards + wall + deadWall!
        const seenIds = new Set<number>();
        const kindCounts = new Map<TileKind, number>();
        const addTile = (t: TileInstance) => {
          expect(seenIds.has(t.id)).toBe(false);
          seenIds.add(t.id);
          kindCounts.set(t.kind, (kindCounts.get(t.kind) ?? 0) + 1);
        };
        for (const t of state.wall) addTile(t);
        for (const t of state.deadWall) addTile(t);
        for (const s of [0, 1, 2, 3] as SeatIndex[]) {
          const p = state.players[s];
          for (const t of p.concealed) addTile(t);
          for (const m of p.melds) {
            for (const t of m.tiles) addTile(t);
          }
          for (const d of p.discards) {
            if (d.claimedBy !== null) continue;
            addTile(d.tile);
          }
        }
        expect(seenIds.size).toBe(136);
        for (const cnt of kindCounts.values()) {
          expect(cnt).toBeLessThanOrEqual(4);
        }
      }
      expect(state.phase).toBe('finished');
    }

    // PB ORAMA 108 wildcard solver: 123m 456m 8m J J + 2p2p2p + 5s5s -> [J, 8m, J] completes Pure Straight 1..9!
    const oramaStraightTiles = makeTiles(
      ['1m', '2m', '3m', '4m', '5m', '6m', '8m', '9s', '9s', '2p', '2p', '2p', '5s', '5s'],
      0,
    );
    const oramaStraight = evaluateWinningHand({
      rulesetId: 'orama-18',
      concealed: oramaStraightTiles,
      melds: [],
      winningTile: oramaStraightTiles[13]!,
      winningTileInConcealed: true,
      seatWind: 'E',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: false,
      isLastTile: false,
      jokerTileKind: '9s',
    });
    expect(oramaStraight).not.toBeNull();
    expect(oramaStraight!.fans.some((f) => f.code === 'orama_pure_seq')).toBe(true);
  });

  it('deals and authentically scores Flowers & Animals across SG/MY, HK Classic, HK New 18, Taiwan 16, and MCR (never bypassing MCR 8-Fan min)', () => {
    // 1. SG/MY deals BOTH opening/wall Animals AND Flowers (148-tile set) and logs bonus history entries!
    const sgHand = createInitialHand({ rulesetId: 'sg-my', seed: 'SGFLWR88', now: 1000 });
    const sgOpeningAnimals = ([0, 1, 2, 3] as SeatIndex[]).reduce<number>(
      (sum, s) => sum + (sgHand.players[s].bonusTiles?.length ?? 0),
      0,
    );
    const sgOpeningFlowers = ([0, 1, 2, 3] as SeatIndex[]).reduce<number>(
      (sum, s) => sum + (sgHand.players[s].flowers?.length ?? 0),
      0,
    );
    expect(sgOpeningAnimals).toBeGreaterThanOrEqual(1);
    expect(sgOpeningFlowers).toBeGreaterThanOrEqual(1);
    expect(sgHand.pendingAnimals?.length ?? 0).toBeGreaterThanOrEqual(1);
    expect(sgHand.pendingOramaFlowers?.length ?? 0).toBeGreaterThanOrEqual(1);
    expect(sgHand.history.some((h) => h.kind === 'bonus' && Boolean(h.animalKind))).toBe(true);
    expect(sgHand.history.some((h) => h.kind === 'bonus' && Boolean(h.flowerKind))).toBe(true);

    // SG/MY scoring: Seat Flower (+1 Tai) + Full Season Set (+2 Tai, replaces red seat flower) + Animals (+1 Tai each)
    const sgSimple = makeTiles(
      ['2m', '3m', '4m', '4p', '5p', '6p', '6s', '7s', '8s', '3p', '4p', '5p', '8m', '8m'],
      0,
    );
    const sgSeatFlowerWin = evaluateWinningHand({
      rulesetId: 'sg-my',
      concealed: sgSimple,
      melds: [],
      winningTile: sgSimple[0]!, // 2m completes ryanmen 2-3-4m
      winningTileInConcealed: true,
      seatWind: 'S', // Seat #2
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
      bonusTiles: ['cat'],
      flowers: ['f_r2', 'f_b1'], // f_r2 matches South #2 (+1 Tai); f_b1 does not match South!
    });
    expect(sgSeatFlowerWin).not.toBeNull();
    expect(sgSeatFlowerWin!.fans.some((f) => f.code === 'sg_animals' && f.fan === 1)).toBe(true);
    expect(sgSeatFlowerWin!.fans.some((f) => f.code === 'sg_seat_season' && f.fan === 1)).toBe(true);
    expect(sgSeatFlowerWin!.fans.some((f) => f.code === 'sg_seat_plant')).toBe(false);
    // Pure Ping Hu MUST drop to standard Ping Hu when flowers or animals exist!
    expect(sgSeatFlowerWin!.fans.some((f) => f.code === 'sg_pure_ping_hu')).toBe(false);
    expect(sgSeatFlowerWin!.fans.some((f) => f.code === 'sg_ping_hu')).toBe(true);

    const sgFullSeasonWin = evaluateWinningHand({
      rulesetId: 'sg-my',
      concealed: sgSimple,
      melds: [],
      winningTile: sgSimple[0]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
      flowers: ['f_r1', 'f_r2', 'f_r3', 'f_r4'],
    });
    expect(sgFullSeasonWin).not.toBeNull();
    expect(sgFullSeasonWin!.fans.some((f) => f.code === 'sg_all_seasons' && f.fan === 2)).toBe(true);
    expect(sgFullSeasonWin!.fans.some((f) => f.code === 'sg_seat_season')).toBe(false);

    // SG/MY All 8 Flowers -> 5 Tai Limit!
    const sgEightFlowers = evaluateWinningHand({
      rulesetId: 'sg-my',
      concealed: sgSimple,
      melds: [],
      winningTile: sgSimple[0]!,
      winningTileInConcealed: true,
      seatWind: 'E',
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
      flowers: ['f_r1', 'f_r2', 'f_r3', 'f_r4', 'f_b1', 'f_b2', 'f_b3', 'f_b4'],
    });
    expect(sgEightFlowers).not.toBeNull();
    expect(sgEightFlowers!.fans.some((f) => f.code === 'sg_all_8_flowers' && f.fan === 5)).toBe(true);
    expect(sgEightFlowers!.cappedFan).toBe(5);

    // 2. HK Classic deals flowers & scores Seat Flower (+1), Complete Set (+2), All 8 Flowers (+8)
    const hkHand = createInitialHand({ rulesetId: 'hk-136-v1', seed: 'HKFLWR22', now: 1000 });
    const hkOpeningFlowers = ([0, 1, 2, 3] as SeatIndex[]).reduce<number>(
      (sum, s) => sum + (hkHand.players[s].flowers?.length ?? 0),
      0,
    );
    expect(hkOpeningFlowers).toBeGreaterThanOrEqual(2);
    expect(hkHand.pendingOramaFlowers?.length ?? 0).toBeGreaterThanOrEqual(1);

    const exposedPong: Meld = {
      type: 'pong',
      tiles: makeTiles(['2m', '2m', '2m'], 100),
      fromSeat: 1,
      claimedTileId: 102,
    };
    const hkBase = makeTiles(['1p', '2p', '3p', '4s', '5s', '6s', '7m', '8m', '9m', '5p'], 0);
    const hkFlowerWin = evaluateWinningHand({
      rulesetId: 'hk-136-v1',
      concealed: hkBase,
      melds: [exposedPong],
      winningTile: { id: 99, kind: '5p' },
      winningTileInConcealed: false,
      seatWind: 'W', // Seat #3
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
      flowers: ['f_r3', 'f_b1', 'f_b2', 'f_b3', 'f_b4'], // Seat season #3 (+1) + All 4 Plants (+2) = 3 Fan!
    });
    expect(hkFlowerWin).not.toBeNull();
    expect(hkFlowerWin!.totalFan).toBe(3);
    expect(hkFlowerWin!.fans.some((f) => f.code === 'seat_season' && f.fan === 1)).toBe(true);
    expect(hkFlowerWin!.fans.some((f) => f.code === 'all_plants' && f.fan === 2)).toBe(true);

    // 3. Taiwan 16-Tile deals flowers & scores Seat Flower (+1 Tai) and All 8 Flowers (+8 Tai)
    const twHand = createInitialHand({ rulesetId: 'tw-16', seed: 'TWFLWR16', now: 1000 });
    const twOpeningFlowers = ([0, 1, 2, 3] as SeatIndex[]).reduce<number>(
      (sum, s) => sum + (twHand.players[s].flowers?.length ?? 0),
      0,
    );
    expect(twOpeningFlowers).toBeGreaterThanOrEqual(2);
    const twWinTiles = makeTiles(
      ['1m', '2m', '3m', '4m', '5m', '6m', '2p', '3p', '4p', '5s', '6s', '7s', 'C', 'C', 'C', '8p', '8p'],
      0,
    );
    const twFlowerWin = evaluateWinningHand({
      rulesetId: 'tw-16',
      concealed: twWinTiles,
      melds: [],
      winningTile: twWinTiles[16]!,
      winningTileInConcealed: true,
      seatWind: 'N', // Seat #4
      prevalentWind: 'E',
      winMethod: 'ron',
      isReplacementDraw: false,
      isLastTile: false,
      flowers: ['f_r4', 'f_b4'], // Both match North #4 -> +2 Tai!
    });
    expect(twFlowerWin).not.toBeNull();
    expect(twFlowerWin!.fans.some((f) => f.code === 'tw_seat_season' && f.fan === 1)).toBe(true);
    expect(twFlowerWin!.fans.some((f) => f.code === 'tw_seat_plant' && f.fan === 1)).toBe(true);

    // 4. MCR deals flowers & adds +1 Fan per flower ONLY AFTER meeting the 8-Fan minimum!
    const mcrHand = createInitialHand({ rulesetId: 'mcr', seed: 'MCRFLW08', now: 1000 });
    const mcrOpeningFlowers = ([0, 1, 2, 3] as SeatIndex[]).reduce<number>(
      (sum, s) => sum + (mcrHand.players[s].flowers?.length ?? 0),
      0,
    );
    expect(mcrOpeningFlowers).toBeGreaterThanOrEqual(2);

    // Exposed Dragon (2) + Self-Draw (1) = 3 Fan + 6 Flowers MUST STILL BE REJECTED (<8 Fan base)!
    const exposedDragon: Meld = {
      type: 'pong',
      tiles: makeTiles(['C', 'C', 'C'], 100),
      fromSeat: 1,
      claimedTileId: 102,
    };
    const lowMcr = makeTiles(['1m', '2m', '3m', '3p', '4p', '5p', '6s', '7s', '8s', '5m', '5m'], 0);
    const mcrRejectedEvenWithFlowers = evaluateWinningHand({
      rulesetId: 'mcr',
      concealed: lowMcr,
      melds: [exposedDragon],
      winningTile: lowMcr[10]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: false,
      isLastTile: false,
      flowers: ['f_r1', 'f_r2', 'f_r3', 'f_r4', 'f_b1', 'f_b2'],
    });
    expect(mcrRejectedEvenWithFlowers).toBeNull();

    // Pure Straight (16 Fan >= 8) + 3 Flowers -> adds +3 Fan cleanly!
    const straight = makeTiles(
      ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '2p', '3p', '4p', 'C', 'C'],
      0,
    );
    const mcrBaseWin = evaluateWinningHand({
      rulesetId: 'mcr',
      concealed: straight,
      melds: [],
      winningTile: straight[13]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: false,
      isLastTile: false,
    });
    const mcrWithFlowersWin = evaluateWinningHand({
      rulesetId: 'mcr',
      concealed: straight,
      melds: [],
      winningTile: straight[13]!,
      winningTileInConcealed: true,
      seatWind: 'S',
      prevalentWind: 'E',
      winMethod: 'tsumo',
      isReplacementDraw: false,
      isLastTile: false,
      flowers: ['f_r1', 'f_b2', 'f_b4'],
    });
    expect(mcrBaseWin).not.toBeNull();
    expect(mcrWithFlowersWin).not.toBeNull();
    expect(mcrWithFlowersWin!.totalFan).toBe(mcrBaseWin!.totalFan + 3);
    expect(mcrWithFlowersWin!.fans.some((f) => f.code === 'mcr_flowers' && f.fan === 3)).toBe(true);

    // 5. Riichi MUST have NO flowers & NO animals!
    const riichiCheck = createInitialHand({ rulesetId: 'riichi', seed: 'RIICHI00', now: 1000 });
    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      expect(riichiCheck.players[s].flowers).toBeUndefined();
      expect(riichiCheck.players[s].bonusTiles).toBeUndefined();
    }
  });
});
