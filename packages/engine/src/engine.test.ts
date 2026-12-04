import { describe, expect, it } from 'vitest';
import {
  applyAction,
  chooseBotAction,
  createFullDeck,
  createInitialHand,
  evaluateWinningHand,
  getLegalActions,
  getWaitingTiles,
  isStandardWinningHand,
  projectClientHandState,
} from './index.js';
import type { HandState, Meld, SeatIndex, TileInstance, TileKind } from './index.js';

function makeTiles(kinds: TileKind[], startId = 0): TileInstance[] {
  return kinds.map((kind, i) => ({ id: startId + i, kind }));
}

function makeCustomHand(overrides: Partial<HandState>): HandState {
  const base = createInitialHand({ rng: () => 0.42, now: 1000 });
  return { ...base, ...overrides };
}

describe('Hong Kong 136-Tile Rules Engine', () => {
  it('deals 136 tiles: East 14, South/West/North 13, wall 83', () => {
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
  });

  it('recognizes standard 4-meld + 1-pair wins including 0-fan and Kongs', () => {
    // 0-fan hand with 1 exposed pong, 3 chows, 1 pair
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

    // Kong counts as 1 meld (4 tiles in meld + 3 concealed melds + 1 pair = 11 concealed tiles)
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
    // Self-Draw (1) + Red Dragon Kong (1) + All Pongs (3) + Mixed One Suit (3) + Replacement Draw (1) = 9 Fan
    expect(kongWin!.totalFan).toBe(9);
    expect(kongWin!.fans.some((f) => f.code === 'kong_bloom')).toBe(true);
    expect(kongWin!.fans.some((f) => f.code === 'all_pongs')).toBe(true);
    expect(kongWin!.fans.some((f) => f.code === 'mixed_one_suit')).toBe(true);
  });

  it('rejects non-standard hands like 7 pairs in v1', () => {
    const sevenPairs: TileKind[] = [
      '1m', '1m', '2m', '2m', '3p', '3p', '4p', '4p', '5s', '5s', 'E', 'E', 'C', 'C',
    ];
    expect(isStandardWinningHand(sevenPairs, 0)).toBe(false);
  });

  it('computes exact Tenpai waiting tiles for a 13-tile ready hand', () => {
    // 1m 2m 3m | 4p 5p 6p | 7s 8s 9s | C C | 4m 5m -> waiting on 3m or 6m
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
        0: {
          seat: 0,
          concealed: makeTiles(
            ['3m', '1p', '1p', '2p', '4p', '6p', '8p', '1s', '3s', '5s', '7s', '9s', 'N', 'W'],
            0,
          ),
          drawnTileId: 0,
          melds: [],
          discards: [],
        },
        1: {
          seat: 1,
          concealed: makeTiles(
            ['1m', '2m', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', 'E', 'S'],
            20,
          ),
          drawnTileId: null,
          melds: [],
          discards: [],
        },
        2: {
          seat: 2,
          concealed: makeTiles(
            ['1m', '2m', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', 'E', 'S'],
            40,
          ),
          drawnTileId: null,
          melds: [],
          discards: [],
        },
        3: {
          seat: 3,
          concealed: makeTiles(
            ['1m', '2m', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', 'E', 'S'],
            60,
          ),
          drawnTileId: null,
          melds: [],
          discards: [],
        },
      },
    });

    // Seat 0 discards 3m
    const afterDiscard = applyAction(hand, 0, { type: 'discard', tileId: 0 }, 2000);
    expect(afterDiscard.phase).toBe('claim');

    // Only Seat 1 (South) gets Chow; Seat 2 and Seat 3 do NOT
    const seat1Actions = getLegalActions(afterDiscard, 1).map((o) => o.action.type);
    const seat2Actions = getLegalActions(afterDiscard, 2).map((o) => o.action.type);
    const seat3Actions = getLegalActions(afterDiscard, 3).map((o) => o.action.type);

    expect(seat1Actions).toContain('chow');
    expect(seat2Actions).toEqual([]);
    expect(seat3Actions).toEqual([]);
  });

  it('resolves competing claims with Win > Pong > Chow and counter-clockwise tie-break', () => {
    // Seat 0 discards 5m.
    // Seat 1 can Chow (3m 4m) AND Pong (5m 5m)
    // Seat 2 can Win (Ron on 5m)
    // Seat 3 can Win (Ron on 5m)
    const hand = makeCustomHand({
      activeSeat: 0,
      phase: 'discard',
      players: {
        0: {
          seat: 0,
          concealed: makeTiles(
            ['5m', '1p', '1p', '2p', '4p', '6p', '8p', '1s', '3s', '5s', '7s', '9s', 'N', 'W'],
            0,
          ),
          drawnTileId: 0,
          melds: [],
          discards: [],
        },
        1: {
          seat: 1,
          concealed: makeTiles(
            ['3m', '4m', '5m', '5m', '1p', '2p', '3p', '7s', '8s', '9s', 'E', 'W', 'N'],
            20,
          ),
          drawnTileId: null,
          melds: [],
          discards: [],
        },
        2: {
          seat: 2,
          concealed: makeTiles(
            ['1m', '2m', '3m', '4m', '6m', '2p', '3p', '4p', '7s', '8s', '9s', 'C', 'C'],
            40,
          ),
          drawnTileId: null,
          melds: [],
          discards: [],
        },
        3: {
          seat: 3,
          concealed: makeTiles(
            ['1m', '2m', '3m', '5m', '5m', '2p', '3p', '4p', '7s', '8s', '9s', 'F', 'F'],
            60,
          ),
          drawnTileId: null,
          melds: [],
          discards: [],
        },
      },
    });

    let state = applyAction(hand, 0, { type: 'discard', tileId: 0 }, 2000);
    expect(state.phase).toBe('claim');

    // Seat 1 chooses Pong, Seat 3 chooses Win, Seat 2 chooses Win
    state = applyAction(state, 1, { type: 'pong' }, 2100);
    expect(state.phase).toBe('claim'); // Still waiting on win claimants

    state = applyAction(state, 3, { type: 'win_ron' }, 2200);
    expect(state.phase).toBe('claim'); // Seat 2 is closer to discarder (seat 0) and can also win!

    state = applyAction(state, 2, { type: 'win_ron' }, 2300);
    expect(state.phase).toBe('finished');
    expect(state.result?.type).toBe('win');
    if (state.result?.type === 'win') {
      // Seat 2 (West, distance 2) beats Seat 3 (North, distance 3) and Seat 1's Pong!
      expect(state.result.winner).toBe(2);
      expect(state.result.fromSeat).toBe(0);
    }
  });

  it('supports Added Kong and Robbing the Kong window', () => {
    const hand = makeCustomHand({
      activeSeat: 0,
      phase: 'discard',
      players: {
        0: {
          seat: 0,
          concealed: makeTiles(['2m', '1p', '2p', '3p', '4s', '5s', '6s', '7s', '8s', '9s', 'E'], 0),
          drawnTileId: 0,
          melds: [
            {
              type: 'pong',
              tiles: makeTiles(['2m', '2m', '2m'], 100),
              fromSeat: 2,
              claimedTileId: 102,
            },
          ],
          discards: [],
        },
        1: {
          seat: 1,
          // Needs 2m to complete 1m-2m-3m chow and win!
          concealed: makeTiles(
            ['1m', '3m', '4m', '5m', '6m', '1p', '2p', '3p', '7s', '8s', '9s', 'B', 'B'],
            20,
          ),
          drawnTileId: null,
          melds: [],
          discards: [],
        },
        2: {
          seat: 2,
          concealed: makeTiles(
            ['4p', '4p', '5p', '6p', '7p', '8p', '9p', '1s', '2s', '3s', 'E', 'S', 'W'],
            40,
          ),
          drawnTileId: null,
          melds: [],
          discards: [],
        },
        3: {
          seat: 3,
          concealed: makeTiles(
            ['4p', '4p', '5p', '6p', '7p', '8p', '9p', '1s', '2s', '3s', 'N', 'C', 'F'],
            60,
          ),
          drawnTileId: null,
          melds: [],
          discards: [],
        },
      },
    });

    const legal = getLegalActions(hand, 0);
    expect(legal.some((o) => o.action.type === 'kong_added')).toBe(true);

    // Seat 0 upgrades Pong to Added Kong -> triggers Robbing the Kong for Seat 1
    let state = applyAction(hand, 0, { type: 'kong_added', tileId: 0 }, 3000);
    expect(state.phase).toBe('claim');
    expect(state.pendingClaim?.kind).toBe('robbing_kong');

    const seat1Legal = getLegalActions(state, 1);
    expect(seat1Legal.some((o) => o.action.type === 'win_ron')).toBe(true);

    // Seat 1 robs the Kong!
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

  it('plays a complete 4-bot hand cleanly to a win or exhaustive draw', () => {
    let seed = 1337;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    let state = createInitialHand({ rng, now: 1000 });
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
  });
});
