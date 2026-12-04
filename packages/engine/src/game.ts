import { calculateScoreDeltas, evaluateWinningHand, isStandardWinningHand } from './evaluator.js';
import {
  SEAT_WINDS,
  WIND_LABELS,
  formatTileName,
  getTileRank,
  getTileSuit,
  isSuitTile,
  makeSuitKind,
  nextSeat,
  seatDistance,
  shuffleWall,
  sortTiles,
} from './tiles.js';
import type {
  ClaimAction,
  ClientHandState,
  ClientPlayerHandView,
  HandState,
  HistoryEntry,
  LegalActionOption,
  Meld,
  PendingClaim,
  PlayerAction,
  PlayerHandState,
  SeatIndex,
  TileInstance,
  TileKind,
  WindCode,
} from './types.js';

export const CLAIM_WINDOW_MS = 12_000;

export interface CreateHandOptions {
  handNumber?: number;
  prevalentWind?: WindCode;
  rng?: () => number;
  customWall?: TileInstance[];
  now?: number;
}

function addHistory(
  history: HistoryEntry[],
  entry: Omit<HistoryEntry, 'id' | 'timestamp'>,
  now: number,
): HistoryEntry[] {
  const nextId = (history[history.length - 1]?.id ?? 0) + 1;
  const trimmed = history.length >= 60 ? history.slice(history.length - 59) : history;
  return [...trimmed, { ...entry, id: nextId, timestamp: now }];
}

export function createInitialHand(options: CreateHandOptions = {}): HandState {
  const now = options.now ?? Date.now();
  const wall = options.customWall ? [...options.customWall] : shuffleWall(options.rng);
  const wallInitialCount = wall.length;

  const dealTiles = (count: number): TileInstance[] => {
    const taken = wall.splice(0, count);
    return sortTiles(taken);
  };

  // Deal 13 to each, then 14th drawn tile to East (seat 0)
  const p0Base = dealTiles(13);
  const p1Base = dealTiles(13);
  const p2Base = dealTiles(13);
  const p3Base = dealTiles(13);
  const eastOpeningDraw = wall.shift()!;

  const players: Record<SeatIndex, PlayerHandState> = {
    0: {
      seat: 0,
      concealed: sortTiles([...p0Base, eastOpeningDraw]),
      drawnTileId: eastOpeningDraw.id,
      melds: [],
      discards: [],
    },
    1: { seat: 1, concealed: p1Base, drawnTileId: null, melds: [], discards: [] },
    2: { seat: 2, concealed: p2Base, drawnTileId: null, melds: [], discards: [] },
    3: { seat: 3, concealed: p3Base, drawnTileId: null, melds: [], discards: [] },
  };

  const handNumber = options.handNumber ?? 1;
  const prevalentWind = options.prevalentWind ?? 'E';

  const history = addHistory(
    [],
    {
      turnNumber: 1,
      seat: 0,
      kind: 'deal',
      text: `Hand #${handNumber} dealt (${WIND_LABELS[prevalentWind].en} Round). East starts with 14 tiles.`,
    },
    now,
  );

  return {
    handNumber,
    prevalentWind,
    dealerSeat: 0,
    phase: 'discard',
    activeSeat: 0,
    turnNumber: 1,
    wall,
    wallInitialCount,
    players,
    pendingClaim: null,
    lastDiscard: null,
    lastDrawWasReplacement: false,
    result: null,
    history,
    version: 1,
  };
}

function getLegalChowCombos(concealed: readonly TileInstance[], discardKind: TileKind): [TileInstance, TileInstance][] {
  if (!isSuitTile(discardKind)) return [];
  const suit = getTileSuit(discardKind)!;
  const rank = getTileRank(discardKind)!;

  const patterns: [number, number][] = [
    [rank - 2, rank - 1],
    [rank - 1, rank + 1],
    [rank + 1, rank + 2],
  ];

  const combos: [TileInstance, TileInstance][] = [];
  for (const [rA, rB] of patterns) {
    const kA = makeSuitKind(suit, rA);
    const kB = makeSuitKind(suit, rB);
    if (!kA || !kB) continue;
    const tA = concealed.find((t) => t.kind === kA);
    const tB = concealed.find((t) => t.kind === kB);
    if (tA && tB) {
      combos.push([tA, tB]);
    }
  }
  return combos;
}

export function getLegalClaimActionsForSeat(
  state: HandState,
  seat: SeatIndex,
  tile: TileInstance,
  fromSeat: SeatIndex,
  claimKind: 'discard' | 'robbing_kong',
): LegalActionOption[] {
  if (seat === fromSeat) return [];
  const player = state.players[seat];
  const options: LegalActionOption[] = [];

  // 1. Win (Ron / Robbing the Kong)
  const testKinds = [...player.concealed.map((t) => t.kind), tile.kind];
  if (isStandardWinningHand(testKinds, player.melds.length)) {
    options.push({
      action: { type: 'win_ron' },
      label: claimKind === 'robbing_kong' ? 'Rob Kong & Win' : 'Win',
    });
  }

  if (claimKind === 'discard') {
    const matching = player.concealed.filter((t) => t.kind === tile.kind);

    // 2. Exposed Kong (requires 3 matching in hand + wall tile for replacement)
    if (matching.length >= 3 && state.wall.length > 0) {
      options.push({
        action: { type: 'kong_exposed' },
        label: 'Kong',
        previewKinds: [tile.kind, tile.kind, tile.kind, tile.kind],
      });
    }

    // 3. Pong (requires 2 matching in hand)
    if (matching.length >= 2) {
      options.push({
        action: { type: 'pong' },
        label: 'Pong',
        previewKinds: [tile.kind, tile.kind, tile.kind],
      });
    }

    // 4. Chow (only immediately next seat in counter-clockwise order)
    if (seat === nextSeat(fromSeat)) {
      const chowCombos = getLegalChowCombos(player.concealed, tile.kind);
      for (const [tA, tB] of chowCombos) {
        const preview = sortTiles([tA, tB, tile]).map((t) => t.kind);
        options.push({
          action: { type: 'chow', tileIds: [tA.id, tB.id] },
          label: `Chow (${preview.join(' ')})`,
          previewKinds: preview,
        });
      }
    }
  }

  if (options.length > 0) {
    options.push({
      action: { type: 'pass' },
      label: 'Pass',
    });
  }

  return options;
}

export function getLegalActions(state: HandState, seat: SeatIndex): LegalActionOption[] {
  if (state.phase === 'finished') return [];

  if (state.phase === 'discard') {
    if (state.activeSeat !== seat) return [];
    const player = state.players[seat];
    const options: LegalActionOption[] = [];

    // 1. Self-Draw Win (Tsumo)
    const concealedKinds = player.concealed.map((t) => t.kind);
    if (isStandardWinningHand(concealedKinds, player.melds.length)) {
      options.push({
        action: { type: 'win_tsumo' },
        label: 'Win (Self-Draw)',
      });
    }

    // 2. Concealed Kong (4 of a kind in concealed hand, requires replacement tile available)
    if (state.wall.length > 0) {
      const countByKind = new Map<TileKind, number>();
      for (const t of player.concealed) {
        countByKind.set(t.kind, (countByKind.get(t.kind) ?? 0) + 1);
      }
      for (const [kind, count] of countByKind) {
        if (count === 4) {
          options.push({
            action: { type: 'kong_concealed', kind },
            label: `Concealed Kong (${formatTileName(kind)})`,
            previewKinds: [kind, kind, kind, kind],
          });
        }
      }

      // 3. Added Kong (holding 4th tile matching an existing exposed Pong)
      for (const meld of player.melds) {
        if (meld.type === 'pong') {
          const pongKind = meld.tiles[0]!.kind;
          const fourth = player.concealed.find((t) => t.kind === pongKind);
          if (fourth) {
            options.push({
              action: { type: 'kong_added', tileId: fourth.id },
              label: `Add Kong (${formatTileName(pongKind)})`,
              previewKinds: [pongKind, pongKind, pongKind, pongKind],
            });
          }
        }
      }
    }

    // 4. Discard any concealed tile
    for (const tile of player.concealed) {
      options.push({
        action: { type: 'discard', tileId: tile.id },
        label: `Discard ${formatTileName(tile.kind)}`,
      });
    }

    return options;
  }

  if (state.phase === 'claim' && state.pendingClaim) {
    const pc = state.pendingClaim;
    if (!pc.eligibleSeats.includes(seat)) return [];
    if (pc.responses[seat] !== undefined) return [];
    return getLegalClaimActionsForSeat(state, seat, pc.tile, pc.fromSeat, pc.kind);
  }

  return [];
}

function actionMatches(a: PlayerAction, b: PlayerAction): boolean {
  if (a.type !== b.type) return false;
  if (a.type === 'discard' && b.type === 'discard') return a.tileId === b.tileId;
  if (a.type === 'kong_concealed' && b.type === 'kong_concealed') return a.kind === b.kind;
  if (a.type === 'kong_added' && b.type === 'kong_added') return a.tileId === b.tileId;
  if (a.type === 'chow' && b.type === 'chow') {
    const [a1, a2] = [...a.tileIds].sort((x, y) => x - y);
    const [b1, b2] = [...b.tileIds].sort((x, y) => x - y);
    return a1 === b1 && a2 === b2;
  }
  return true;
}

function clonePlayers(players: Record<SeatIndex, PlayerHandState>): Record<SeatIndex, PlayerHandState> {
  return {
    0: { ...players[0], concealed: [...players[0].concealed], melds: players[0].melds.map((m) => ({ ...m, tiles: [...m.tiles] })), discards: [...players[0].discards] },
    1: { ...players[1], concealed: [...players[1].concealed], melds: players[1].melds.map((m) => ({ ...m, tiles: [...m.tiles] })), discards: [...players[1].discards] },
    2: { ...players[2], concealed: [...players[2].concealed], melds: players[2].melds.map((m) => ({ ...m, tiles: [...m.tiles] })), discards: [...players[2].discards] },
    3: { ...players[3], concealed: [...players[3].concealed], melds: players[3].melds.map((m) => ({ ...m, tiles: [...m.tiles] })), discards: [...players[3].discards] },
  };
}

function drawNextTurnTile(state: HandState, seat: SeatIndex, fromBack: boolean, now: number): HandState {
  const wall = [...state.wall];
  if (wall.length === 0) {
    return finishAsDraw(state, now);
  }

  const drawn = fromBack ? wall.pop()! : wall.shift()!;
  const players = clonePlayers(state.players);
  const player = players[seat];
  player.concealed = sortTiles([...player.concealed, drawn]);
  player.drawnTileId = drawn.id;

  const turnNumber = fromBack ? state.turnNumber : state.turnNumber + 1;
  const seatLabel = WIND_LABELS[SEAT_WINDS[seat]].en;
  const history = addHistory(
    state.history,
    {
      turnNumber,
      seat,
      kind: 'draw',
      text: fromBack
        ? `${seatLabel} drew a replacement tile from the wall.`
        : `${seatLabel} drew a tile.`,
    },
    now,
  );

  return {
    ...state,
    phase: 'discard',
    activeSeat: seat,
    turnNumber,
    wall,
    players,
    pendingClaim: null,
    lastDrawWasReplacement: fromBack,
    history,
    version: state.version + 1,
  };
}

function finishAsDraw(state: HandState, now: number): HandState {
  const history = addHistory(
    state.history,
    {
      turnNumber: state.turnNumber,
      seat: null,
      kind: 'draw_game',
      text: 'Wall exhausted — hand ended in an exhaustive draw.',
    },
    now,
  );

  return {
    ...state,
    phase: 'finished',
    pendingClaim: null,
    result: {
      type: 'draw',
      reason: 'wall_exhausted',
      scoreDeltas: { 0: 0, 1: 0, 2: 0, 3: 0 },
      summary: 'Exhaustive Draw — no tiles remain in the wall.',
    },
    history,
    version: state.version + 1,
  };
}

function claimPriority(action: ClaimAction): number {
  switch (action.type) {
    case 'win_ron':
      return 3;
    case 'kong_exposed':
    case 'pong':
      return 2;
    case 'chow':
      return 1;
    case 'pass':
      return 0;
  }
}

function canResolvePendingClaim(state: HandState, pc: PendingClaim): boolean {
  // Check if all eligible seats have responded
  if (pc.eligibleSeats.every((s) => pc.responses[s] !== undefined)) {
    return true;
  }

  // Early resolution: if someone declared win_ron, check whether any closer seat
  // still hasn't responded AND actually has win_ron legal.
  const ronSeats = pc.eligibleSeats
    .filter((s) => pc.responses[s]?.type === 'win_ron')
    .sort((a, b) => seatDistance(pc.fromSeat, a) - seatDistance(pc.fromSeat, b));

  if (ronSeats.length > 0) {
    const bestRonSeat = ronSeats[0]!;
    const bestDist = seatDistance(pc.fromSeat, bestRonSeat);
    const unresolvedCloserWin = pc.eligibleSeats.some((s) => {
      if (pc.responses[s] !== undefined) return false;
      if (seatDistance(pc.fromSeat, s) >= bestDist) return false;
      const legal = getLegalClaimActionsForSeat(state, s, pc.tile, pc.fromSeat, pc.kind);
      return legal.some((opt) => opt.action.type === 'win_ron');
    });
    if (!unresolvedCloserWin) return true;
  }

  return false;
}

function resolvePendingClaim(state: HandState, pc: PendingClaim, now: number): HandState {
  const activeChoices: { seat: SeatIndex; action: ClaimAction }[] = [];
  for (const seat of pc.eligibleSeats) {
    const resp = pc.responses[seat];
    if (resp && resp.type !== 'pass') {
      activeChoices.push({ seat, action: resp });
    }
  }

  // Everyone passed
  if (activeChoices.length === 0) {
    if (pc.kind === 'robbing_kong') {
      // No one robbed the Kong: declarer draws replacement tile
      return drawNextTurnTile({ ...state, pendingClaim: null }, pc.fromSeat, true, now);
    }
    // Discard claim: if wall empty -> exhaustive draw, else next seat draws
    if (state.wall.length === 0) {
      return finishAsDraw({ ...state, pendingClaim: null }, now);
    }
    return drawNextTurnTile({ ...state, pendingClaim: null }, nextSeat(pc.fromSeat), false, now);
  }

  // Sort by priority desc, then counter-clockwise distance from discarder asc
  activeChoices.sort((a, b) => {
    const pDiff = claimPriority(b.action) - claimPriority(a.action);
    if (pDiff !== 0) return pDiff;
    return seatDistance(pc.fromSeat, a.seat) - seatDistance(pc.fromSeat, b.seat);
  });

  const winner = activeChoices[0]!;
  const seatLabel = WIND_LABELS[SEAT_WINDS[winner.seat]].en;

  // 1. Win (Ron or Robbing the Kong)
  if (winner.action.type === 'win_ron') {
    const player = state.players[winner.seat];
    const winMethod = pc.kind === 'robbing_kong' ? 'robbing_kong' : 'ron';
    const evaluated = evaluateWinningHand({
      concealed: player.concealed,
      melds: player.melds,
      winningTile: pc.tile,
      winningTileInConcealed: false,
      seatWind: SEAT_WINDS[winner.seat],
      prevalentWind: state.prevalentWind,
      winMethod,
      isReplacementDraw: false,
      isLastTile: state.wall.length === 0,
    });
    if (!evaluated) {
      throw new Error('Internal error: legal win_ron failed evaluation');
    }

    const scoreDeltas = calculateScoreDeltas(winner.seat, winMethod, pc.fromSeat, evaluated.basePoints);
    const fromLabel = WIND_LABELS[SEAT_WINDS[pc.fromSeat]].en;
    const summary =
      winMethod === 'robbing_kong'
        ? `${seatLabel} robbed ${fromLabel}'s Kong on ${formatTileName(pc.tile.kind)} (${evaluated.cappedFan} Fan).`
        : `${seatLabel} won off ${fromLabel}'s ${formatTileName(pc.tile.kind)} (${evaluated.cappedFan} Fan).`;

    const history = addHistory(
      state.history,
      {
        turnNumber: state.turnNumber,
        seat: winner.seat,
        kind: 'win',
        text: summary,
        tileKind: pc.tile.kind,
      },
      now,
    );

    return {
      ...state,
      phase: 'finished',
      activeSeat: winner.seat,
      pendingClaim: null,
      result: {
        type: 'win',
        winner: winner.seat,
        winMethod,
        fromSeat: pc.fromSeat,
        winningTile: pc.tile,
        melds: evaluated.melds,
        fans: evaluated.fans,
        totalFan: evaluated.totalFan,
        cappedFan: evaluated.cappedFan,
        basePoints: evaluated.basePoints,
        scoreDeltas,
        summary,
      },
      history,
      version: state.version + 1,
    };
  }

  // Mark the discard as claimed in discarder's discard river
  const players = clonePlayers(state.players);
  const discarderDiscards = players[pc.fromSeat].discards;
  const lastDisc = discarderDiscards[discarderDiscards.length - 1];
  if (lastDisc && lastDisc.tile.id === pc.tile.id) {
    discarderDiscards[discarderDiscards.length - 1] = {
      ...lastDisc,
      claimedBy: winner.seat,
    };
  }

  const claimer = players[winner.seat];

  // 2. Exposed Kong
  if (winner.action.type === 'kong_exposed') {
    const matching = claimer.concealed.filter((t) => t.kind === pc.tile.kind).slice(0, 3);
    const removeIds = new Set(matching.map((t) => t.id));
    claimer.concealed = claimer.concealed.filter((t) => !removeIds.has(t.id));
    claimer.drawnTileId = null;
    const newMeld: Meld = {
      type: 'kong_exposed',
      tiles: sortTiles([...matching, pc.tile]),
      fromSeat: pc.fromSeat,
      claimedTileId: pc.tile.id,
    };
    claimer.melds.push(newMeld);

    const history = addHistory(
      state.history,
      {
        turnNumber: state.turnNumber + 1,
        seat: winner.seat,
        kind: 'kong',
        text: `${seatLabel} claimed Kong on ${formatTileName(pc.tile.kind)}.`,
        tileKind: pc.tile.kind,
      },
      now,
    );

    const updatedState: HandState = {
      ...state,
      activeSeat: winner.seat,
      turnNumber: state.turnNumber + 1,
      players,
      pendingClaim: null,
      history,
      version: state.version + 1,
    };

    return drawNextTurnTile(updatedState, winner.seat, true, now);
  }

  // 3. Pong
  if (winner.action.type === 'pong') {
    const matching = claimer.concealed.filter((t) => t.kind === pc.tile.kind).slice(0, 2);
    const removeIds = new Set(matching.map((t) => t.id));
    claimer.concealed = claimer.concealed.filter((t) => !removeIds.has(t.id));
    claimer.drawnTileId = null;
    const newMeld: Meld = {
      type: 'pong',
      tiles: sortTiles([...matching, pc.tile]),
      fromSeat: pc.fromSeat,
      claimedTileId: pc.tile.id,
    };
    claimer.melds.push(newMeld);

    const history = addHistory(
      state.history,
      {
        turnNumber: state.turnNumber + 1,
        seat: winner.seat,
        kind: 'pong',
        text: `${seatLabel} claimed Pong on ${formatTileName(pc.tile.kind)}.`,
        tileKind: pc.tile.kind,
      },
      now,
    );

    return {
      ...state,
      phase: 'discard',
      activeSeat: winner.seat,
      turnNumber: state.turnNumber + 1,
      players,
      pendingClaim: null,
      lastDrawWasReplacement: false,
      history,
      version: state.version + 1,
    };
  }

  // 4. Chow
  if (winner.action.type === 'chow') {
    const [idA, idB] = winner.action.tileIds;
    const tileA = claimer.concealed.find((t) => t.id === idA)!;
    const tileB = claimer.concealed.find((t) => t.id === idB)!;
    claimer.concealed = claimer.concealed.filter((t) => t.id !== idA && t.id !== idB);
    claimer.drawnTileId = null;
    const meldTiles = sortTiles([tileA, tileB, pc.tile]);
    const newMeld: Meld = {
      type: 'chow',
      tiles: meldTiles,
      fromSeat: pc.fromSeat,
      claimedTileId: pc.tile.id,
    };
    claimer.melds.push(newMeld);

    const history = addHistory(
      state.history,
      {
        turnNumber: state.turnNumber + 1,
        seat: winner.seat,
        kind: 'chow',
        text: `${seatLabel} claimed Chow (${meldTiles.map((t) => t.kind).join(' ')}).`,
        tileKind: pc.tile.kind,
      },
      now,
    );

    return {
      ...state,
      phase: 'discard',
      activeSeat: winner.seat,
      turnNumber: state.turnNumber + 1,
      players,
      pendingClaim: null,
      lastDrawWasReplacement: false,
      history,
      version: state.version + 1,
    };
  }

  return state;
}

export function applyAction(
  state: HandState,
  seat: SeatIndex,
  action: PlayerAction,
  now: number = Date.now(),
): HandState {
  const legal = getLegalActions(state, seat);
  const matched = legal.find((opt) => actionMatches(opt.action, action));
  if (!matched) {
    throw new Error(`Illegal action "${action.type}" for seat ${seat} in phase "${state.phase}"`);
  }

  const seatLabel = WIND_LABELS[SEAT_WINDS[seat]].en;

  // Phase: Claim
  if (state.phase === 'claim' && state.pendingClaim) {
    const pc: PendingClaim = {
      ...state.pendingClaim,
      responses: {
        ...state.pendingClaim.responses,
        [seat]: action as ClaimAction,
      },
    };
    const nextState: HandState = {
      ...state,
      pendingClaim: pc,
      version: state.version + 1,
    };
    if (canResolvePendingClaim(nextState, pc)) {
      return resolvePendingClaim(nextState, pc, now);
    }
    return nextState;
  }

  // Phase: Discard
  if (state.phase === 'discard') {
    const players = clonePlayers(state.players);
    const player = players[seat];

    // 1. Self-Draw Win (Tsumo)
    if (action.type === 'win_tsumo') {
      const winningTile =
        (player.drawnTileId !== null
          ? player.concealed.find((t) => t.id === player.drawnTileId)
          : undefined) ?? player.concealed[player.concealed.length - 1]!;

      const evaluated = evaluateWinningHand({
        concealed: player.concealed,
        melds: player.melds,
        winningTile,
        winningTileInConcealed: true,
        seatWind: SEAT_WINDS[seat],
        prevalentWind: state.prevalentWind,
        winMethod: 'tsumo',
        isReplacementDraw: state.lastDrawWasReplacement,
        isLastTile: state.wall.length === 0,
      });
      if (!evaluated) {
        throw new Error('Internal error: legal win_tsumo failed evaluation');
      }

      const scoreDeltas = calculateScoreDeltas(seat, 'tsumo', null, evaluated.basePoints);
      const summary = `${seatLabel} won by Self-Draw on ${formatTileName(winningTile.kind)} (${evaluated.cappedFan} Fan).`;
      const history = addHistory(
        state.history,
        {
          turnNumber: state.turnNumber,
          seat,
          kind: 'win',
          text: summary,
          tileKind: winningTile.kind,
        },
        now,
      );

      return {
        ...state,
        phase: 'finished',
        pendingClaim: null,
        result: {
          type: 'win',
          winner: seat,
          winMethod: 'tsumo',
          fromSeat: null,
          winningTile,
          melds: evaluated.melds,
          fans: evaluated.fans,
          totalFan: evaluated.totalFan,
          cappedFan: evaluated.cappedFan,
          basePoints: evaluated.basePoints,
          scoreDeltas,
          summary,
        },
        history,
        version: state.version + 1,
      };
    }

    // 2. Concealed Kong
    if (action.type === 'kong_concealed') {
      const matching = player.concealed.filter((t) => t.kind === action.kind);
      const removeIds = new Set(matching.map((t) => t.id));
      player.concealed = player.concealed.filter((t) => !removeIds.has(t.id));
      player.drawnTileId = null;
      player.melds.push({
        type: 'kong_concealed',
        tiles: sortTiles(matching),
        fromSeat: null,
        claimedTileId: null,
      });

      const history = addHistory(
        state.history,
        {
          turnNumber: state.turnNumber,
          seat,
          kind: 'kong',
          text: `${seatLabel} declared a Concealed Kong (${formatTileName(action.kind)}).`,
          tileKind: action.kind,
        },
        now,
      );

      const updated: HandState = {
        ...state,
        players,
        history,
        version: state.version + 1,
      };
      return drawNextTurnTile(updated, seat, true, now);
    }

    // 3. Added Kong (upgrade existing exposed Pong -> check Robbing the Kong)
    if (action.type === 'kong_added') {
      const tile = player.concealed.find((t) => t.id === action.tileId)!;
      player.concealed = player.concealed.filter((t) => t.id !== action.tileId);
      player.drawnTileId = null;

      const pongIdx = player.melds.findIndex(
        (m) => m.type === 'pong' && m.tiles[0]?.kind === tile.kind,
      );
      const existingPong = player.melds[pongIdx]!;
      player.melds[pongIdx] = {
        ...existingPong,
        type: 'kong_added',
        tiles: sortTiles([...existingPong.tiles, tile]),
      };

      const history = addHistory(
        state.history,
        {
          turnNumber: state.turnNumber,
          seat,
          kind: 'kong',
          text: `${seatLabel} upgraded Pong to an Added Kong (${formatTileName(tile.kind)}).`,
          tileKind: tile.kind,
        },
        now,
      );

      const intermediate: HandState = {
        ...state,
        players,
        history,
        version: state.version + 1,
      };

      // Check if any other seat can rob this Added Kong
      const robbingSeats: SeatIndex[] = [];
      for (const other of [0, 1, 2, 3] as SeatIndex[]) {
        if (other === seat) continue;
        const opts = getLegalClaimActionsForSeat(intermediate, other, tile, seat, 'robbing_kong');
        if (opts.length > 0) {
          robbingSeats.push(other);
        }
      }

      if (robbingSeats.length > 0) {
        return {
          ...intermediate,
          phase: 'claim',
          pendingClaim: {
            kind: 'robbing_kong',
            tile,
            fromSeat: seat,
            eligibleSeats: robbingSeats,
            responses: {},
            openedAt: now,
            deadlineAt: now + CLAIM_WINDOW_MS,
          },
        };
      }

      return drawNextTurnTile(intermediate, seat, true, now);
    }

    // 4. Discard
    if (action.type === 'discard') {
      const tile = player.concealed.find((t) => t.id === action.tileId)!;
      player.concealed = sortTiles(player.concealed.filter((t) => t.id !== action.tileId));
      player.drawnTileId = null;
      player.discards.push({
        tile,
        turnNumber: state.turnNumber,
        claimedBy: null,
      });

      const history = addHistory(
        state.history,
        {
          turnNumber: state.turnNumber,
          seat,
          kind: 'discard',
          text: `${seatLabel} discarded ${formatTileName(tile.kind)}.`,
          tileKind: tile.kind,
        },
        now,
      );

      const postDiscard: HandState = {
        ...state,
        players,
        lastDiscard: { seat, tile, turnNumber: state.turnNumber },
        lastDrawWasReplacement: false,
        history,
        version: state.version + 1,
      };

      // Check for legal claims from other seats
      const eligibleSeats: SeatIndex[] = [];
      for (const other of [0, 1, 2, 3] as SeatIndex[]) {
        if (other === seat) continue;
        const opts = getLegalClaimActionsForSeat(postDiscard, other, tile, seat, 'discard');
        if (opts.length > 0) {
          eligibleSeats.push(other);
        }
      }

      if (eligibleSeats.length > 0) {
        return {
          ...postDiscard,
          phase: 'claim',
          pendingClaim: {
            kind: 'discard',
            tile,
            fromSeat: seat,
            eligibleSeats,
            responses: {},
            openedAt: now,
            deadlineAt: now + CLAIM_WINDOW_MS,
          },
        };
      }

      // No claims available -> check wall exhaustion or draw for next player
      if (postDiscard.wall.length === 0) {
        return finishAsDraw(postDiscard, now);
      }

      return drawNextTurnTile(postDiscard, nextSeat(seat), false, now);
    }
  }

  return state;
}

export function expirePendingClaim(state: HandState, now: number = Date.now()): HandState {
  if (state.phase !== 'claim' || !state.pendingClaim) return state;
  const pc: PendingClaim = {
    ...state.pendingClaim,
    responses: { ...state.pendingClaim.responses },
  };
  for (const seat of pc.eligibleSeats) {
    if (pc.responses[seat] === undefined) {
      pc.responses[seat] = { type: 'pass' };
    }
  }
  return resolvePendingClaim({ ...state, pendingClaim: pc }, pc, now);
}

export function projectClientHandState(
  state: HandState,
  viewerSeat: SeatIndex | null,
): ClientHandState {
  const players = {} as Record<SeatIndex, ClientPlayerHandView>;

  for (const seat of [0, 1, 2, 3] as SeatIndex[]) {
    const p = state.players[seat];
    const isViewer = viewerSeat === seat;
    players[seat] = {
      seat,
      seatWind: SEAT_WINDS[seat],
      concealedCount: p.concealed.length,
      // Strictly hide other seats' concealed hands!
      concealed: isViewer ? p.concealed : null,
      drawnTileId: isViewer ? p.drawnTileId : null,
      melds: p.melds,
      discards: p.discards,
    };
  }

  const legalActions = viewerSeat !== null ? getLegalActions(state, viewerSeat) : [];

  const pendingClaim = state.pendingClaim
    ? {
        kind: state.pendingClaim.kind,
        tile: state.pendingClaim.tile,
        fromSeat: state.pendingClaim.fromSeat,
        deadlineAt: state.pendingClaim.deadlineAt,
        canViewerAct:
          viewerSeat !== null &&
          state.pendingClaim.eligibleSeats.includes(viewerSeat) &&
          state.pendingClaim.responses[viewerSeat] === undefined,
        viewerSubmitted:
          viewerSeat !== null &&
          state.pendingClaim.eligibleSeats.includes(viewerSeat) &&
          state.pendingClaim.responses[viewerSeat] !== undefined,
      }
    : null;

  return {
    handNumber: state.handNumber,
    prevalentWind: state.prevalentWind,
    dealerSeat: state.dealerSeat,
    phase: state.phase,
    activeSeat: state.activeSeat,
    turnNumber: state.turnNumber,
    wallRemaining: state.wall.length,
    wallInitialCount: state.wallInitialCount,
    players,
    pendingClaim,
    lastDiscard: state.lastDiscard,
    legalActions,
    result: state.result,
    history: state.history,
    version: state.version,
  };
}
