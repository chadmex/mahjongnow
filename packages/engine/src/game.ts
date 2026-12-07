import {
  calculateScoreDeltas,
  evaluateWinningHand,
  getWaitingTiles,
} from './evaluator.js';
import { getRulesetMeta } from './rulesets.js';
import {
  ANIMAL_KINDS,
  ANIMAL_LABELS,
  SEAT_WINDS,
  WIND_LABELS,
  createSeededRng,
  formatTileName,
  generateWallSeed,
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
  AnimalKind,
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
  RulesetId,
  SeatIndex,
  TileInstance,
  TileKind,
  WindCode,
} from './types.js';

export const CLAIM_WINDOW_MS = 12_000;

export interface CreateHandOptions {
  rulesetId?: RulesetId;
  handNumber?: number;
  prevalentWind?: WindCode;
  carryoverRiichiSticks?: number;
  honbaCount?: number;
  seed?: string;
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

function makePlayerState(
  seat: SeatIndex,
  concealed: TileInstance[],
  drawnTileId: number | null,
  bonusTiles?: AnimalKind[],
): PlayerHandState {
  return {
    seat,
    concealed,
    drawnTileId,
    melds: [],
    discards: [],
    isRiichi: false,
    isDoubleRiichi: false,
    riichiTurn: null,
    ippatsuEligible: false,
    tempFuriten: false,
    riichiFuriten: false,
    bonusTiles: bonusTiles && bonusTiles.length > 0 ? bonusTiles : undefined,
    instantBonusPoints: 0,
  };
}

function computeAnimalBiteCount(animals: readonly AnimalKind[]): number {
  let bites = 0;
  if (animals.includes('cat') && animals.includes('mouse')) bites += 1;
  if (animals.includes('rooster') && animals.includes('centipede')) bites += 1;
  return bites;
}

export function createInitialHand(options: CreateHandOptions = {}): HandState {
  const now = options.now ?? Date.now();
  const rulesetId: RulesetId = options.rulesetId ?? 'hk-136-v1';
  const meta = getRulesetMeta(rulesetId);
  const handSeed = options.seed?.trim().toUpperCase() || generateWallSeed();
  const effectiveRng = options.rng ?? createSeededRng(handSeed);
  const wall = options.customWall ? [...options.customWall] : shuffleWall(effectiveRng);
  const wallInitialCount = wall.length;

  // For Riichi mode, reserve 14 tiles from the back as the Dead Wall (only if wall is large enough)
  let deadWall: TileInstance[] = [];
  const doraIndicators: TileInstance[] = [];
  const uraDoraIndicators: TileInstance[] = [];
  const dealCount = meta.startingHandSize;
  const minLiveForDeal = dealCount * 4 + 1;
  if (meta.deadWallSize > 0 && wall.length >= minLiveForDeal + meta.deadWallSize) {
    deadWall = wall.splice(wall.length - meta.deadWallSize, meta.deadWallSize);
    if (deadWall[4]) doraIndicators.push(deadWall[4]);
    if (deadWall[5]) uraDoraIndicators.push(deadWall[5]);
  }

  const dealTiles = (count: number): TileInstance[] => {
    const taken = wall.splice(0, count);
    return sortTiles(taken);
  };

  // Deal 13 (or 16 for Taiwan 16-Tile) to each, then opening draw to East (seat 0)
  const p0Base = dealTiles(dealCount);
  const p1Base = dealTiles(dealCount);
  const p2Base = dealTiles(dealCount);
  const p3Base = dealTiles(dealCount);
  const eastOpeningDraw = wall.shift()!;

  // SG/MY 4 Animal Bonus Tiles (Cat, Mouse, Rooster, Centipede): reveal up to 2 on opening deal, rest in wall!
  let pendingAnimals: AnimalKind[] | undefined;
  const openingAnimals: Record<SeatIndex, AnimalKind[]> = { 0: [], 1: [], 2: [], 3: [] };
  if (meta.hasAnimals) {
    const shuffledAnimals: AnimalKind[] = [...ANIMAL_KINDS];
    for (let i = shuffledAnimals.length - 1; i > 0; i -= 1) {
      const j = Math.floor(effectiveRng() * (i + 1));
      const tmp = shuffledAnimals[i]!;
      shuffledAnimals[i] = shuffledAnimals[j]!;
      shuffledAnimals[j] = tmp;
    }
    const dealAnimalCount = Math.min(2, shuffledAnimals.length);
    for (let i = 0; i < dealAnimalCount; i += 1) {
      const seat = Math.floor(effectiveRng() * 4) as SeatIndex;
      openingAnimals[seat].push(shuffledAnimals.shift()!);
    }
    pendingAnimals = shuffledAnimals;
  }

  const players: Record<SeatIndex, PlayerHandState> = {
    0: makePlayerState(0, sortTiles([...p0Base, eastOpeningDraw]), eastOpeningDraw.id, openingAnimals[0]),
    1: makePlayerState(1, p1Base, null, openingAnimals[1]),
    2: makePlayerState(2, p2Base, null, openingAnimals[2]),
    3: makePlayerState(3, p3Base, null, openingAnimals[3]),
  };

  const handNumber = options.handNumber ?? 1;
  const prevalentWind = options.prevalentWind ?? 'E';
  const riichiSticksOnTable = rulesetId === 'riichi' ? (options.carryoverRiichiSticks ?? 0) : 0;
  const honbaCount = rulesetId === 'riichi' ? (options.honbaCount ?? 0) : 0;

  let history = addHistory(
    [],
    {
      turnNumber: 1,
      seat: 0,
      kind: 'deal',
      text: `Hand #${handNumber} dealt (${meta.shortName} · ${WIND_LABELS[prevalentWind].en} Round · Wall #${handSeed}). East starts with ${dealCount + 1} tiles.`,
    },
    now,
  );

  if (meta.hasAnimals) {
    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      const caught = openingAnimals[s];
      if (caught.length > 0) {
        const bites = computeAnimalBiteCount(caught);
        if (bites > 0) {
          players[s].instantBonusPoints = bites * 30;
        }
        const label = caught.map((a) => `${ANIMAL_LABELS[a].emoji} ${ANIMAL_LABELS[a].en}`).join(' & ');
        history = addHistory(
          history,
          {
            turnNumber: 1,
            seat: s,
            kind: 'system',
            text: `${WIND_LABELS[SEAT_WINDS[s]].en} revealed Animal bonus: ${label}${bites > 0 ? ' (Instant Bite +30!)' : ''}.`,
          },
          now,
        );
      }
    }
  }

  return {
    rulesetId,
    handNumber,
    handSeed,
    prevalentWind,
    dealerSeat: 0,
    phase: 'discard',
    activeSeat: 0,
    turnNumber: 1,
    wall,
    wallInitialCount,
    pendingAnimals,
    deadWall,
    doraIndicators,
    uraDoraIndicators,
    riichiSticksOnTable,
    honbaCount,
    hadAnyCall: false,
    drawCountBySeat: { 0: 1, 1: 0, 2: 0, 3: 0 },
    players,
    pendingClaim: null,
    lastDiscard: null,
    lastDrawWasReplacement: false,
    result: null,
    history,
    version: 1,
  };
}

function getLegalChowCombos(
  concealed: readonly TileInstance[],
  discardKind: TileKind,
): [TileInstance, TileInstance][] {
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

export function isSeatFuriten(state: HandState, seat: SeatIndex): boolean {
  if (state.rulesetId !== 'riichi') return false;
  const player = state.players[seat];
  if (player.tempFuriten || player.riichiFuriten) return true;

  const expectedReady = (4 - player.melds.length) * 3 + 1;
  let waitingHand: readonly TileInstance[] | null = null;
  if (player.concealed.length === expectedReady) {
    waitingHand = player.concealed;
  } else if (player.concealed.length === expectedReady + 1 && player.drawnTileId !== null) {
    // Keep Furiten badge steady on 14-tile draw turn instead of flickering false!
    waitingHand = player.concealed.filter((t) => t.id !== player.drawnTileId);
  }
  if (!waitingHand) return false;

  const waits = getWaitingTiles(waitingHand, player.melds.length, 'riichi', player.melds);
  if (waits.length === 0) return false;

  return player.discards.some((d) => waits.includes(d.tile.kind));
}

function canDeclareRiichiWithTile(state: HandState, seat: SeatIndex, tileId: number): boolean {
  if (state.rulesetId !== 'riichi') return false;
  const player = state.players[seat];
  if (player.isRiichi) return false;
  // Must have a closed hand (only concealed kongs allowed)
  if (player.melds.some((m) => m.type !== 'kong_concealed')) return false;
  // Must have at least 4 live tiles left in wall so the player gets another turn
  if (state.wall.length < 4) return false;

  const remaining = player.concealed.filter((t) => t.id !== tileId);
  return getWaitingTiles(remaining, player.melds.length, 'riichi', player.melds).length > 0;
}

function buildEvalInput(
  state: HandState,
  seat: SeatIndex,
  winningTile: TileInstance,
  winMethod: 'tsumo' | 'ron' | 'robbing_kong',
  winningTileInConcealed: boolean,
) {
  const player = state.players[seat];
  const isRepl = winMethod === 'tsumo' && state.lastDrawWasReplacement;
  return {
    rulesetId: state.rulesetId,
    concealed: player.concealed,
    melds: player.melds,
    winningTile,
    winningTileInConcealed,
    seatWind: SEAT_WINDS[seat],
    prevalentWind: state.prevalentWind,
    winMethod,
    isReplacementDraw: isRepl,
    isLastTile: state.wall.length === 0 && !isRepl,
    bonusTiles: player.bonusTiles,
    isRiichi: player.isRiichi,
    isDoubleRiichi: Boolean(player.isDoubleRiichi),
    isIppatsu: player.isRiichi && player.ippatsuEligible,
    isFirstUninterruptedDraw:
      !state.hadAnyCall &&
      (state.drawCountBySeat[seat] ?? 0) === 1 &&
      player.discards.length === 0,
    doraIndicators: state.doraIndicators.map((d) => d.kind),
    uraDoraIndicators: state.uraDoraIndicators.map((d) => d.kind),
  };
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

  // 1. Win (Ron / Robbing the Kong) — enforces ruleset minimum Fan/Yaku & Riichi Furiten
  const furitenBlocked = state.rulesetId === 'riichi' && isSeatFuriten(state, seat);
  if (!furitenBlocked) {
    const winMethod = claimKind === 'robbing_kong' ? 'robbing_kong' : 'ron';
    const evalWin = evaluateWinningHand(buildEvalInput(state, seat, tile, winMethod, false));
    if (evalWin) {
      const labelBase =
        claimKind === 'robbing_kong'
          ? 'Rob Kong & Win'
          : state.rulesetId === 'riichi'
            ? 'Ron (榮和)'
            : 'Win';
      options.push({
        action: { type: 'win_ron' },
        label: labelBase,
      });
    }
  }

  // Players in Riichi cannot call Exposed Kong, Pong, or Chow — and no Pon/Chi on final live tile!
  if (claimKind === 'discard' && !player.isRiichi && state.wall.length > 0) {
    const matching = player.concealed.filter((t) => t.kind === tile.kind);
    const totalKongs = ([0, 1, 2, 3] as SeatIndex[]).reduce<number>(
      (sum, s) =>
        sum +
        state.players[s].melds.filter(
          (m) =>
            m.type === 'kong_exposed' ||
            m.type === 'kong_concealed' ||
            m.type === 'kong_added',
        ).length,
      0,
    );
    const canKanMore = state.rulesetId !== 'riichi' || totalKongs < 4;

    // 2. Exposed Kong (requires 3 matching in hand + wall tile for replacement)
    if (matching.length >= 3 && state.wall.length > 0 && canKanMore) {
      options.push({
        action: { type: 'kong_exposed' },
        label: state.rulesetId === 'riichi' ? 'Kan' : 'Kong',
        previewKinds: [tile.kind, tile.kind, tile.kind, tile.kind],
      });
    }

    // 3. Pong (requires 2 matching in hand)
    if (matching.length >= 2) {
      options.push({
        action: { type: 'pong' },
        label: state.rulesetId === 'riichi' ? 'Pon' : 'Pong',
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
          label: `${state.rulesetId === 'riichi' ? 'Chi' : 'Chow'} (${preview.join(' ')})`,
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

    // 1. Self-Draw Win (Tsumo) — strictly requires an actual drawn tile (never legal right after Pon/Chi!)
    const winningTile =
      player.drawnTileId !== null
        ? player.concealed.find((t) => t.id === player.drawnTileId)
        : undefined;
    if (winningTile) {
      const evalTsumo = evaluateWinningHand(buildEvalInput(state, seat, winningTile, 'tsumo', true));
      if (evalTsumo) {
        options.push({
          action: { type: 'win_tsumo' },
          label: state.rulesetId === 'riichi' ? 'Tsumo (自摸)' : 'Win (Self-Draw)',
        });
      }
    }

    // Count total table kongs (Riichi caps at 4 kans because dead wall has 4 replacement tiles)
    const totalKongs = ([0, 1, 2, 3] as SeatIndex[]).reduce<number>(
      (sum, s) =>
        sum +
        state.players[s].melds.filter(
          (m) =>
            m.type === 'kong_exposed' ||
            m.type === 'kong_concealed' ||
            m.type === 'kong_added',
        ).length,
      0,
    );
    const canKanMore = state.rulesetId !== 'riichi' || totalKongs < 4;

    // 2. If in Riichi lock, can only discard newly drawn tile (or wait-preserving concealed Kan)
    if (player.isRiichi) {
      const drawn =
        (player.drawnTileId !== null
          ? player.concealed.find((t) => t.id === player.drawnTileId)
          : undefined) ?? player.concealed[player.concealed.length - 1];

      // Allow Concealed Kan in Riichi ONLY if it doesn't alter waits (including rejecting phantom 5th-copy waits!)
      if (drawn && state.wall.length > 0 && canKanMore) {
        const copies = player.concealed.filter((t) => t.kind === drawn.kind);
        if (copies.length === 4) {
          const waitsBefore = getWaitingTiles(
            player.concealed.filter((t) => t.id !== drawn.id),
            player.melds.length,
            'riichi',
            player.melds,
          );
          const remainingAfterKan = player.concealed.filter((t) => t.kind !== drawn.kind);
          const hypotheticalKanMeld: Meld = {
            type: 'kong_concealed',
            tiles: copies,
            fromSeat: null,
            claimedTileId: null,
          };
          const waitsAfter = getWaitingTiles(
            remainingAfterKan,
            player.melds.length + 1,
            'riichi',
            [...player.melds, hypotheticalKanMeld],
          );
          if (
            waitsBefore.length > 0 &&
            waitsBefore.length === waitsAfter.length &&
            waitsBefore.every((w, idx) => w === waitsAfter[idx])
          ) {
            options.push({
              action: { type: 'kong_concealed', kind: drawn.kind },
              label: `Concealed Kan (${formatTileName(drawn.kind)})`,
              previewKinds: [drawn.kind, drawn.kind, drawn.kind, drawn.kind],
            });
          }
        }
      }

      if (drawn) {
        options.push({
          action: { type: 'discard', tileId: drawn.id },
          label: `Discard ${formatTileName(drawn.kind)}`,
        });
      }
      return options;
    }

    // 3. Concealed Kong & Added Kong (not in Riichi; in Riichi mode, cannot Kan immediately after Pon/Chi!)
    const canKanThisTurn = state.rulesetId !== 'riichi' || player.drawnTileId !== null;
    if (state.wall.length > 0 && canKanMore && canKanThisTurn) {
      const countByKind = new Map<TileKind, number>();
      for (const t of player.concealed) {
        countByKind.set(t.kind, (countByKind.get(t.kind) ?? 0) + 1);
      }
      for (const [kind, count] of countByKind) {
        if (count === 4) {
          options.push({
            action: { type: 'kong_concealed', kind },
            label: `${state.rulesetId === 'riichi' ? 'Concealed Kan' : 'Concealed Kong'} (${formatTileName(kind)})`,
            previewKinds: [kind, kind, kind, kind],
          });
        }
      }

      for (const meld of player.melds) {
        if (meld.type === 'pong') {
          const pongKind = meld.tiles[0]!.kind;
          const fourth = player.concealed.find((t) => t.kind === pongKind);
          if (fourth) {
            options.push({
              action: { type: 'kong_added', tileId: fourth.id },
              label: `${state.rulesetId === 'riichi' ? 'Add Kan' : 'Add Kong'} (${formatTileName(pongKind)})`,
              previewKinds: [pongKind, pongKind, pongKind, pongKind],
            });
          }
        }
      }
    }

    // 4. Riichi Declaration Options (Riichi mode only, closed hand, Tenpai after discard)
    if (state.rulesetId === 'riichi') {
      for (const tile of player.concealed) {
        if (canDeclareRiichiWithTile(state, seat, tile.id)) {
          options.push({
            action: { type: 'riichi', tileId: tile.id },
            label: `Riichi · Discard ${formatTileName(tile.kind)}`,
          });
        }
      }
    }

    // 5. Discard any concealed tile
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
  if (a.type === 'riichi' && b.type === 'riichi') return a.tileId === b.tileId;
  if (a.type === 'kong_concealed' && b.type === 'kong_concealed') return a.kind === b.kind;
  if (a.type === 'kong_added' && b.type === 'kong_added') return a.tileId === b.tileId;
  if (a.type === 'chow' && b.type === 'chow') {
    const [a1, a2] = [...a.tileIds].sort((x, y) => x - y);
    const [b1, b2] = [...b.tileIds].sort((x, y) => x - y);
    return a1 === b1 && a2 === b2;
  }
  return true;
}

function clonePlayers(
  players: Record<SeatIndex, PlayerHandState>,
): Record<SeatIndex, PlayerHandState> {
  const cloneSeat = (s: SeatIndex): PlayerHandState => ({
    ...players[s],
    concealed: [...players[s].concealed],
    melds: players[s].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
    discards: [...players[s].discards],
    bonusTiles: players[s].bonusTiles ? [...players[s].bonusTiles] : undefined,
  });
  return {
    0: cloneSeat(0),
    1: cloneSeat(1),
    2: cloneSeat(2),
    3: cloneSeat(3),
  };
}

function clearAllIppatsu(players: Record<SeatIndex, PlayerHandState>): void {
  for (const s of [0, 1, 2, 3] as SeatIndex[]) {
    players[s].ippatsuEligible = false;
  }
}

function revealNextKanDora(state: HandState): {
  doraIndicators: TileInstance[];
  uraDoraIndicators: TileInstance[];
} {
  if (state.rulesetId !== 'riichi') {
    return {
      doraIndicators: state.doraIndicators,
      uraDoraIndicators: state.uraDoraIndicators,
    };
  }
  const idx = state.doraIndicators.length; // 1..4
  if (idx >= 5) {
    return {
      doraIndicators: state.doraIndicators,
      uraDoraIndicators: state.uraDoraIndicators,
    };
  }
  const nextDoraSlot = 4 + idx * 2;
  const nextUraSlot = 5 + idx * 2;
  const doraIndicators = [...state.doraIndicators];
  const uraDoraIndicators = [...state.uraDoraIndicators];
  if (state.deadWall[nextDoraSlot]) doraIndicators.push(state.deadWall[nextDoraSlot]!);
  if (state.deadWall[nextUraSlot]) uraDoraIndicators.push(state.deadWall[nextUraSlot]!);
  return { doraIndicators, uraDoraIndicators };
}

function drawNextTurnTile(
  state: HandState,
  seat: SeatIndex,
  fromBack: boolean,
  now: number,
): HandState {
  const wall = [...state.wall];
  if (wall.length === 0) {
    return finishAsDraw(state, now);
  }

  const drawn = fromBack ? wall.pop()! : wall.shift()!;
  const players = clonePlayers(state.players);
  const player = players[seat];
  player.concealed = sortTiles([...player.concealed, drawn]);
  player.drawnTileId = drawn.id;
  // Temporary furiten resets on your own draw
  player.tempFuriten = false;

  const drawCountBySeat = { ...state.drawCountBySeat };
  if (!fromBack) {
    drawCountBySeat[seat] = (drawCountBySeat[seat] ?? 0) + 1;
  }

  const turnNumber = fromBack ? state.turnNumber : state.turnNumber + 1;
  const seatLabel = WIND_LABELS[SEAT_WINDS[seat]].en;
  let history = addHistory(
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

  // SG/MY Animal Bonus Draw: reveal remaining Cat/Mouse/Rooster/Centipede on deterministic cadence!
  let nextPendingAnimals = state.pendingAnimals ? [...state.pendingAnimals] : undefined;
  let becameReplacement = fromBack;
  if (
    state.rulesetId === 'sg-my' &&
    nextPendingAnimals &&
    nextPendingAnimals.length > 0 &&
    !fromBack &&
    wall.length > 4 &&
    wall.length % 12 === 0
  ) {
    const caught = nextPendingAnimals.shift()!;
    const prevList = player.bonusTiles ?? [];
    const prevBites = computeAnimalBiteCount(prevList);
    const nextList = [...prevList, caught];
    const nextBites = computeAnimalBiteCount(nextList);
    player.bonusTiles = nextList;
    if (nextBites > prevBites) {
      player.instantBonusPoints = (player.instantBonusPoints ?? 0) + (nextBites - prevBites) * 30;
    }
    becameReplacement = true;
    const animalInfo = ANIMAL_LABELS[caught];
    history = addHistory(
      history,
      {
        turnNumber,
        seat,
        kind: 'system',
        text: `${seatLabel} drew ${animalInfo.emoji} ${animalInfo.en} Animal (+1 Tai)${nextBites > prevBites ? ' — Instant Bite Pair (+30)!' : ''}!`,
      },
      now,
    );
  }

  return {
    ...state,
    phase: 'discard',
    activeSeat: seat,
    turnNumber,
    wall,
    pendingAnimals: nextPendingAnimals,
    drawCountBySeat,
    players,
    pendingClaim: null,
    lastDrawWasReplacement: becameReplacement,
    history,
    version: state.version + 1,
  };
}

function applyRiichiDepositDeltas(
  state: HandState,
  deltas: Record<SeatIndex, number>,
): Record<SeatIndex, number> {
  if (state.rulesetId !== 'riichi') return deltas;
  const adjusted = { ...deltas };
  for (const s of [0, 1, 2, 3] as SeatIndex[]) {
    if (state.players[s].isRiichi) {
      adjusted[s] -= 1000;
    }
  }
  return adjusted;
}

function applyHandBonusOffsets(
  state: HandState,
  deltas: Record<SeatIndex, number>,
): Record<SeatIndex, number> {
  const adjusted = applyRiichiDepositDeltas(state, deltas);
  if (state.rulesetId === 'sg-my') {
    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      const biteBonus = state.players[s].instantBonusPoints ?? 0;
      if (biteBonus > 0) {
        const eachPay = Math.round(biteBonus / 3);
        for (const o of [0, 1, 2, 3] as SeatIndex[]) {
          adjusted[o] += o === s ? eachPay * 3 : -eachPay;
        }
      }
    }
  }
  return adjusted;
}

function finishAsDraw(state: HandState, now: number): HandState {
  let scoreDeltas: Record<SeatIndex, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
  let tenpaiSeats: SeatIndex[] | undefined;
  let tenpaiHands: Partial<Record<SeatIndex, TileKind[]>> | undefined;
  let summary = 'Exhaustive Draw — no tiles remain in the wall.';

  if (state.rulesetId === 'riichi') {
    tenpaiSeats = [];
    tenpaiHands = {};
    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      const p = state.players[s];
      if (getWaitingTiles(p.concealed, p.melds.length, 'riichi', p.melds).length > 0) {
        tenpaiSeats.push(s);
        tenpaiHands[s] = p.concealed.map((t) => t.kind);
      }
    }
    const n = tenpaiSeats.length;
    if (n > 0 && n < 4) {
      const gain = Math.round(3000 / n);
      const loss = Math.round(3000 / (4 - n));
      for (const s of [0, 1, 2, 3] as SeatIndex[]) {
        scoreDeltas[s] = tenpaiSeats.includes(s) ? gain : -loss;
      }
      summary = `Exhaustive Draw — ${n} player${n > 1 ? 's' : ''} in Tenpai (3,000-pt Tenpai split).`;
    } else {
      summary =
        n === 4
          ? 'Exhaustive Draw — all 4 players in Tenpai (0 pts exchanged).'
          : 'Exhaustive Draw — no players in Tenpai.';
    }
  }
  scoreDeltas = applyHandBonusOffsets(state, scoreDeltas);

  const history = addHistory(
    state.history,
    {
      turnNumber: state.turnNumber,
      seat: null,
      kind: 'draw_game',
      text: summary,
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
      tenpaiSeats,
      tenpaiHands,
      scoreDeltas,
      summary,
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
  if (pc.eligibleSeats.every((s) => pc.responses[s] !== undefined)) {
    return true;
  }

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
  // Record Furiten for any Riichi seat that passed a legal win_ron!
  const playersWithFuriten = clonePlayers(state.players);
  if (state.rulesetId === 'riichi') {
    for (const s of pc.eligibleSeats) {
      if (pc.responses[s]?.type === 'pass') {
        const legal = getLegalClaimActionsForSeat(state, s, pc.tile, pc.fromSeat, pc.kind);
        if (legal.some((opt) => opt.action.type === 'win_ron')) {
          playersWithFuriten[s].tempFuriten = true;
          if (playersWithFuriten[s].isRiichi) {
            playersWithFuriten[s].riichiFuriten = true;
          }
        }
      }
    }
  }

  const stateAfterPassCheck: HandState = { ...state, players: playersWithFuriten };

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
      // Added Kan survived Robbing-the-Kong -> NOW cancel Ippatsu, reveal Kan Dora & draw replacement tile!
      const survivedPlayers = clonePlayers(stateAfterPassCheck.players);
      clearAllIppatsu(survivedPlayers);
      const survivedState: HandState = { ...stateAfterPassCheck, players: survivedPlayers };
      const { doraIndicators, uraDoraIndicators } = revealNextKanDora(survivedState);
      return drawNextTurnTile(
        { ...survivedState, doraIndicators, uraDoraIndicators, pendingClaim: null },
        pc.fromSeat,
        true,
        now,
      );
    }

    // If this discard was a pending Riichi declaration that passed without Ron, commit the 1,000-pt Riichi stick!
    let settled = stateAfterPassCheck;
    if (pc.isRiichiDeclaration) {
      const committedPlayers = clonePlayers(settled.players);
      const decl = committedPlayers[pc.fromSeat];
      decl.isRiichi = true;
      decl.riichiTurn = settled.drawCountBySeat[pc.fromSeat] ?? 1;
      decl.isDoubleRiichi = !settled.hadAnyCall && decl.riichiTurn === 1;
      decl.ippatsuEligible = true;
      decl.tempFuriten = false;
      settled = {
        ...settled,
        players: committedPlayers,
        riichiSticksOnTable: settled.riichiSticksOnTable + 1,
      };
    }

    if (settled.wall.length === 0) {
      return finishAsDraw({ ...settled, pendingClaim: null }, now);
    }
    return drawNextTurnTile(
      { ...settled, pendingClaim: null },
      nextSeat(pc.fromSeat),
      false,
      now,
    );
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
    const winMethod = pc.kind === 'robbing_kong' ? 'robbing_kong' : 'ron';
    const evaluated = evaluateWinningHand(
      buildEvalInput(stateAfterPassCheck, winner.seat, pc.tile, winMethod, false),
    );
    if (!evaluated) {
      throw new Error('Internal error: legal win_ron failed evaluation');
    }

    const rawDeltas = calculateScoreDeltas(
      winner.seat,
      winMethod,
      pc.fromSeat,
      evaluated.basePoints,
      {
        rulesetId: state.rulesetId,
        totalFan: evaluated.totalFan,
        dealerSeat: state.dealerSeat,
        riichiSticksOnTable: state.riichiSticksOnTable,
        honbaCount: state.honbaCount,
      },
    );
    const scoreDeltas = applyHandBonusOffsets(stateAfterPassCheck, rawDeltas);
    const fromLabel = WIND_LABELS[SEAT_WINDS[pc.fromSeat]].en;
    const summary =
      winMethod === 'robbing_kong'
        ? `${seatLabel} robbed ${fromLabel}'s Kong on ${formatTileName(pc.tile.kind)} (${evaluated.cappedFan} ${evaluated.unitLabel}).`
        : `${seatLabel} won off ${fromLabel}'s ${formatTileName(pc.tile.kind)} (${evaluated.cappedFan} ${evaluated.unitLabel}).`;

    const history = addHistory(
      stateAfterPassCheck.history,
      {
        turnNumber: state.turnNumber,
        seat: winner.seat,
        fromSeat: pc.fromSeat,
        kind: 'win',
        text: summary,
        tileKind: pc.tile.kind,
      },
      now,
    );

    // If this win robbed an Added Kong (Chankan), revert the robbed kong_added meld back to its original 3-tile Pong!
    let finalStateForWin = stateAfterPassCheck;
    if (winMethod === 'robbing_kong') {
      const revertedPlayers = clonePlayers(stateAfterPassCheck.players);
      const kongOwner = revertedPlayers[pc.fromSeat];
      const robbedIdx = kongOwner.melds.findIndex(
        (m) => m.type === 'kong_added' && m.tiles.some((t) => t.id === pc.tile.id),
      );
      if (robbedIdx >= 0) {
        const robbedMeld = kongOwner.melds[robbedIdx]!;
        kongOwner.melds[robbedIdx] = {
          ...robbedMeld,
          type: 'pong',
          tiles: robbedMeld.tiles.filter((t) => t.id !== pc.tile.id),
        };
      }
      finalStateForWin = { ...stateAfterPassCheck, players: revertedPlayers };
    }

    const winnerPlayer = finalStateForWin.players[winner.seat];
    return {
      ...finalStateForWin,
      phase: 'finished',
      activeSeat: winner.seat,
      pendingClaim: null,
      result: {
        type: 'win',
        rulesetId: state.rulesetId,
        unitLabel: evaluated.unitLabel,
        tierLabel: evaluated.tierLabel,
        winner: winner.seat,
        winMethod,
        fromSeat: pc.fromSeat,
        winningTile: pc.tile,
        melds: evaluated.melds,
        fans: evaluated.fans,
        totalFan: evaluated.totalFan,
        cappedFan: evaluated.cappedFan,
        basePoints: evaluated.basePoints,
        doraIndicators:
          state.rulesetId === 'riichi' ? state.doraIndicators.map((d) => d.kind) : undefined,
        uraDoraIndicators:
          state.rulesetId === 'riichi' && winnerPlayer.isRiichi
            ? state.uraDoraIndicators.map((d) => d.kind)
            : undefined,
        riichiPotWon:
          state.rulesetId === 'riichi' && state.riichiSticksOnTable > 0
            ? state.riichiSticksOnTable * 1000
            : undefined,
        scoreDeltas,
        summary,
      },
      history,
      version: state.version + 1,
    };
  }

  // Mark discard as claimed in discarder's discard river + cancel Ippatsu for all seats
  const players = clonePlayers(stateAfterPassCheck.players);
  let committedRiichiSticks = stateAfterPassCheck.riichiSticksOnTable;
  if (pc.isRiichiDeclaration) {
    // Discard was claimed by Pon/Chi/Kan (not Ron) -> Riichi declaration still succeeds, but Ippatsu is broken below!
    const decl = players[pc.fromSeat];
    decl.isRiichi = true;
    decl.riichiTurn = stateAfterPassCheck.drawCountBySeat[pc.fromSeat] ?? 1;
    decl.isDoubleRiichi = !stateAfterPassCheck.hadAnyCall && decl.riichiTurn === 1;
    decl.tempFuriten = false;
    committedRiichiSticks += 1;
  }
  clearAllIppatsu(players);
  const discarderDiscards = players[pc.fromSeat].discards;
  const lastDisc = discarderDiscards[discarderDiscards.length - 1];
  if (lastDisc && lastDisc.tile.id === pc.tile.id) {
    discarderDiscards[discarderDiscards.length - 1] = {
      ...lastDisc,
      claimedBy: winner.seat,
    };
  }

  const claimer = players[winner.seat];
  // Temporary furiten clears upon making a call
  claimer.tempFuriten = false;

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

    const { doraIndicators, uraDoraIndicators } = revealNextKanDora(stateAfterPassCheck);
    const history = addHistory(
      stateAfterPassCheck.history,
      {
        turnNumber: state.turnNumber + 1,
        seat: winner.seat,
        fromSeat: pc.fromSeat,
        kind: 'kong',
        text: `${seatLabel} claimed ${state.rulesetId === 'riichi' ? 'Kan' : 'Kong'} on ${formatTileName(pc.tile.kind)}.`,
        tileKind: pc.tile.kind,
      },
      now,
    );

    const updatedState: HandState = {
      ...stateAfterPassCheck,
      activeSeat: winner.seat,
      turnNumber: state.turnNumber + 1,
      hadAnyCall: true,
      riichiSticksOnTable: committedRiichiSticks,
      doraIndicators,
      uraDoraIndicators,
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
      stateAfterPassCheck.history,
      {
        turnNumber: state.turnNumber + 1,
        seat: winner.seat,
        fromSeat: pc.fromSeat,
        kind: 'pong',
        text: `${seatLabel} claimed ${state.rulesetId === 'riichi' ? 'Pon' : 'Pong'} on ${formatTileName(pc.tile.kind)}.`,
        tileKind: pc.tile.kind,
      },
      now,
    );

    return {
      ...stateAfterPassCheck,
      phase: 'discard',
      activeSeat: winner.seat,
      turnNumber: state.turnNumber + 1,
      hadAnyCall: true,
      riichiSticksOnTable: committedRiichiSticks,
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
      stateAfterPassCheck.history,
      {
        turnNumber: state.turnNumber + 1,
        seat: winner.seat,
        fromSeat: pc.fromSeat,
        kind: 'chow',
        text: `${seatLabel} claimed ${state.rulesetId === 'riichi' ? 'Chi' : 'Chow'} (${meldTiles.map((t) => t.kind).join(' ')}).`,
        tileKind: pc.tile.kind,
      },
      now,
    );

    return {
      ...stateAfterPassCheck,
      phase: 'discard',
      activeSeat: winner.seat,
      turnNumber: state.turnNumber + 1,
      hadAnyCall: true,
      riichiSticksOnTable: committedRiichiSticks,
      players,
      pendingClaim: null,
      lastDrawWasReplacement: false,
      history,
      version: state.version + 1,
    };
  }

  return stateAfterPassCheck;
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

    // 1. Self-Draw Win (Tsumo) — strictly requires player.drawnTileId !== null!
    if (action.type === 'win_tsumo') {
      const winningTile =
        player.drawnTileId !== null
          ? player.concealed.find((t) => t.id === player.drawnTileId)
          : undefined;
      if (!winningTile) {
        throw new Error('Cannot declare Self-Draw without a drawn tile.');
      }

      const evaluated = evaluateWinningHand(buildEvalInput(state, seat, winningTile, 'tsumo', true));
      if (!evaluated) {
        throw new Error('Internal error: legal win_tsumo failed evaluation');
      }

      const rawDeltas = calculateScoreDeltas(seat, 'tsumo', null, evaluated.basePoints, {
        rulesetId: state.rulesetId,
        totalFan: evaluated.totalFan,
        dealerSeat: state.dealerSeat,
        riichiSticksOnTable: state.riichiSticksOnTable,
        honbaCount: state.honbaCount,
      });
      const scoreDeltas = applyHandBonusOffsets(state, rawDeltas);
      const summary = `${seatLabel} won by Self-Draw on ${formatTileName(winningTile.kind)} (${evaluated.cappedFan} ${evaluated.unitLabel}).`;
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
          rulesetId: state.rulesetId,
          unitLabel: evaluated.unitLabel,
          tierLabel: evaluated.tierLabel,
          winner: seat,
          winMethod: 'tsumo',
          fromSeat: null,
          winningTile,
          melds: evaluated.melds,
          fans: evaluated.fans,
          totalFan: evaluated.totalFan,
          cappedFan: evaluated.cappedFan,
          basePoints: evaluated.basePoints,
          doraIndicators:
            state.rulesetId === 'riichi' ? state.doraIndicators.map((d) => d.kind) : undefined,
          uraDoraIndicators:
            state.rulesetId === 'riichi' && player.isRiichi
              ? state.uraDoraIndicators.map((d) => d.kind)
              : undefined,
          riichiPotWon:
            state.rulesetId === 'riichi' && state.riichiSticksOnTable > 0
              ? state.riichiSticksOnTable * 1000
              : undefined,
          scoreDeltas,
          summary,
        },
        history,
        version: state.version + 1,
      };
    }

    // 2. Concealed Kong
    if (action.type === 'kong_concealed') {
      clearAllIppatsu(players);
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

      const { doraIndicators, uraDoraIndicators } = revealNextKanDora(state);
      const history = addHistory(
        state.history,
        {
          turnNumber: state.turnNumber,
          seat,
          kind: 'kong',
          text: `${seatLabel} declared a Concealed ${state.rulesetId === 'riichi' ? 'Kan' : 'Kong'} (${formatTileName(action.kind)}).`,
          tileKind: action.kind,
        },
        now,
      );

      const updated: HandState = {
        ...state,
        hadAnyCall: true,
        doraIndicators,
        uraDoraIndicators,
        players,
        history,
        version: state.version + 1,
      };
      return drawNextTurnTile(updated, seat, true, now);
    }

    // 3. Added Kong (upgrade existing exposed Pong -> check Robbing the Kong BEFORE breaking Ippatsu!)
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
          fromSeat: null,
          kind: 'kong',
          text: `${seatLabel} upgraded Pong to an Added ${state.rulesetId === 'riichi' ? 'Kan' : 'Kong'} (${formatTileName(tile.kind)}).`,
          tileKind: tile.kind,
        },
        now,
      );

      // Do NOT reveal Kan Dora before checking Robbing-the-Kong (Chankan)!
      const intermediate: HandState = {
        ...state,
        hadAnyCall: true,
        players,
        history,
        version: state.version + 1,
      };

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

      clearAllIppatsu(players);
      const { doraIndicators, uraDoraIndicators } = revealNextKanDora(intermediate);
      return drawNextTurnTile(
        { ...intermediate, players, doraIndicators, uraDoraIndicators },
        seat,
        true,
        now,
      );
    }

    // 4. Discard OR Riichi Declaration Discard
    if (action.type === 'discard' || action.type === 'riichi') {
      const isRiichiDecl = action.type === 'riichi';
      const isTsumogiri = player.drawnTileId !== null && player.drawnTileId === action.tileId;
      const tile = player.concealed.find((t) => t.id === action.tileId)!;
      player.concealed = sortTiles(player.concealed.filter((t) => t.id !== action.tileId));
      player.drawnTileId = null;

      if (!isRiichiDecl && player.isRiichi) {
        // Player discarded without winning after their Riichi draw -> Ippatsu window expires
        player.ippatsuEligible = false;
      }

      player.discards.push({
        tile,
        turnNumber: state.turnNumber,
        claimedBy: null,
        isRiichiDeclaration: isRiichiDecl || undefined,
        isTsumogiri: isTsumogiri || undefined,
      });

      const history = addHistory(
        state.history,
        {
          turnNumber: state.turnNumber,
          seat,
          kind: isRiichiDecl ? 'riichi' : 'discard',
          text: isRiichiDecl
            ? `${seatLabel} declared RIICHI (立直) with ${formatTileName(tile.kind)}!`
            : `${seatLabel} discarded ${formatTileName(tile.kind)}.`,
          tileKind: tile.kind,
        },
        now,
      );

      // Keep Riichi stick pending until claim window clears without Ron (so Ron voids the 1,000-pt bet!)
      const preClaimState: HandState = {
        ...state,
        players,
        lastDiscard: { seat, tile, turnNumber: state.turnNumber },
        lastDrawWasReplacement: false,
        history,
        version: state.version + 1,
      };

      const eligibleSeats: SeatIndex[] = [];
      for (const other of [0, 1, 2, 3] as SeatIndex[]) {
        if (other === seat) continue;
        const opts = getLegalClaimActionsForSeat(preClaimState, other, tile, seat, 'discard');
        if (opts.length > 0) {
          eligibleSeats.push(other);
        }
      }

      if (eligibleSeats.length > 0) {
        return {
          ...preClaimState,
          phase: 'claim',
          pendingClaim: {
            kind: 'discard',
            tile,
            fromSeat: seat,
            isRiichiDeclaration: isRiichiDecl || undefined,
            eligibleSeats,
            responses: {},
            openedAt: now,
            deadlineAt: now + CLAIM_WINDOW_MS,
          },
        };
      }

      // No claims -> commit Riichi status & 1,000-pt stick immediately!
      let postDiscard = preClaimState;
      if (isRiichiDecl) {
        const committedPlayers = clonePlayers(postDiscard.players);
        const decl = committedPlayers[seat];
        decl.isRiichi = true;
        decl.riichiTurn = state.drawCountBySeat[seat] ?? 1;
        decl.isDoubleRiichi = !state.hadAnyCall && decl.riichiTurn === 1;
        decl.ippatsuEligible = true;
        decl.tempFuriten = false;
        postDiscard = {
          ...postDiscard,
          players: committedPlayers,
          riichiSticksOnTable: state.riichiSticksOnTable + 1,
        };
      }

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
      concealed: isViewer ? p.concealed : null,
      drawnTileId: isViewer ? p.drawnTileId : null,
      melds: p.melds,
      discards: p.discards,
      isRiichi: p.isRiichi,
      isFuriten: isViewer ? isSeatFuriten(state, seat) : false,
      bonusTiles: p.bonusTiles,
      instantBonusPoints: p.instantBonusPoints,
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
    rulesetId: state.rulesetId,
    handNumber: state.handNumber,
    handSeed: state.handSeed,
    prevalentWind: state.prevalentWind,
    dealerSeat: state.dealerSeat,
    phase: state.phase,
    activeSeat: state.activeSeat,
    turnNumber: state.turnNumber,
    wallRemaining: state.wall.length,
    wallInitialCount: state.wallInitialCount,
    doraIndicators: state.doraIndicators.map((d) => d.kind),
    riichiSticksOnTable: state.riichiSticksOnTable,
    honbaCount: state.honbaCount,
    players,
    pendingClaim,
    lastDiscard: state.lastDiscard,
    legalActions,
    result: state.result,
    rabbitHuntTiles:
      state.phase === 'finished' ? state.wall.slice(0, 3).map((t) => t.kind) : undefined,
    history: state.history,
    version: state.version,
  };
}
