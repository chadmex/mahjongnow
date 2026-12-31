export type RulesetId =
  | 'hk-136-v1'
  | 'hk-new18'
  | 'riichi'
  | 'mcr'
  | 'orama-18'
  | 'sg-my'
  | 'tw-16';

export type AnimalKind = 'cat' | 'mouse' | 'rooster' | 'centipede';

export type OramaFlowerKind =
  | 'f_r1'
  | 'f_r2'
  | 'f_r3'
  | 'f_r4'
  | 'f_b1'
  | 'f_b2'
  | 'f_b3'
  | 'f_b4';

export type OramaSkillLevel = 'kejuaraan' | 'pemula';

export type TurnTimerPreset =
  | 'off'
  | 'blitz'
  | 'standard'
  | 'relaxed'
  | 'orama_pro'
  | 'orama_beginner';

export interface TurnTimerPresetSpec {
  id: TurnTimerPreset;
  label: string;
  labelId: string;
  chinese: string;
  /** Per-turn discard shot clock in ms (0 = unlimited) */
  turnMs: number;
  /** Paired claim-window duration in ms */
  claimMs: number;
  /** Optional per-hand thinking extensions (PB ORAMA BAB III.5: 2 × 15s) */
  extensionCount?: number;
  extensionMs?: number;
}

export type DiceMaterialId = 'ivory' | 'jade' | 'gold';
export type DiceThrowStyle = 'flick' | 'lob' | 'slam';

export interface DiceRollEvent {
  id: string;
  seat: SeatIndex;
  rollerName: string;
  dice: number[];
  sum: number;
  breakSeat: SeatIndex;
  power: number;
  angle: number;
  spin: number;
  style: DiceThrowStyle;
  material: DiceMaterialId;
  isControlled?: boolean;
  jokerIndicator?: TileKind | null;
  jokerTileKind?: TileKind | null;
  timestamp: number;
}

export type LocalePair = 'en-zh' | 'id-en';
export type AppLanguage = 'en' | 'id' | 'zh';

export interface PublicRoomSeatPreview {
  seat: SeatIndex;
  kind: 'human' | 'bot' | 'empty';
  name: string;
  connected: boolean;
}

export interface PublicRoomSummary {
  roomCode: string;
  mode: RoomMode;
  status: RoomStatus;
  isPublic: boolean;
  rulesetId: RulesetId;
  rulesetShortName: string;
  rulesetName: string;
  stakeTier: StakeTierId;
  integrityMode: MatchIntegrityMode;
  turnTimerPreset: TurnTimerPreset;
  oramaLevel?: OramaSkillLevel;
  handNumber: number;
  roundTargetHands: number | null;
  wallRemaining: number | null;
  hostName: string;
  humanCount: number;
  botCount: number;
  emptySeatCount: number;
  spectatorCount: number;
  canJoinSeat: boolean;
  canTakeBotSeat: boolean;
  viewerInRoom: boolean;
  seats: PublicRoomSeatPreview[];
  updatedAt: number;
}

export type BotPersonaId = 'auntie_mei' | 'uncle_seng' | 'crypto_kenji' | 'zen_siu' | 'chef_gordon';
export type BotSpeedMode = 'chill' | 'snappy' | 'turbo';

export interface PartyModifiers {
  luckyWild?: boolean;
  blitzClock?: boolean;
  bankerBomb?: boolean;
}

export interface ParlorRaidState {
  id: string;
  kind: 'police_raid' | 'blackout' | 'musical_chairs' | 'hot_bomb';
  startedAt: number;
  endsAt: number;
  hiddenSeats: SeatIndex[];
  triggeredBy: string;
  /** Fall Guys Hot Potato Bomb fields when kind === 'hot_bomb' */
  bombHolderSeat?: SeatIndex;
  bombPassCount?: number;
  bombLockedUntil?: number;
}

export interface ParlorRouletteState {
  id: string;
  chambersTotal: number;
  currentIndex: number;
  turnSeat: SeatIndex;
  pot: number;
  turnDeadlineAt: number;
  startedBy: string;
  finished?: boolean;
  lastShot?: {
    seq: number;
    actorSeat: SeatIndex;
    actorName: string;
    targetSeat: SeatIndex;
    targetName: string;
    wasLive: boolean;
    delta: number;
  } | null;
}

export type TableJokerId =
  | 'red_dragon'
  | 'speed_demon'
  | 'chaotic_menace'
  | 'underdog_miracle'
  | 'silent_assassin'
  | 'final_lap_clutch'
  | 'leader_tax'
  | 'self_draw_magic';

export interface TableJokerState {
  id: TableJokerId;
  emoji: string;
  title: string;
  desc: string;
  bonusPoints: number;
  awardedToSeat?: SeatIndex | null;
  awardedName?: string | null;
}

export interface LoanSharkOffer {
  id: string;
  targetSeat: SeatIndex;
  amount: number;
  message: string;
  expiresAt: number;
  accepted: boolean;
}

export interface RulesetMeta {
  id: RulesetId;
  shortName: string;
  name: string;
  chinese: string;
  tagline: string;
  unitLabel: 'Fan' | 'Han' | 'Pts' | 'Tai';
  startingScore: number;
  minScoreToWin: number;
  supportsRiichi: boolean;
  supportsSpecialHands: boolean;
  deadWallSize: number;
  roundTargetHands: number | null;
  startingHandSize: 13 | 16;
  requiredMelds: 4 | 5;
  diceCount: 2 | 3;
  hasAnimals?: boolean;
  hasFlowers?: boolean;
  hasJokers?: boolean;
}

export type Suit = 'm' | 'p' | 's'; // m = Characters (Wan), p = Dots (Tong), s = Bamboos (Tiao)
export type WindCode = 'E' | 'S' | 'W' | 'N';
export type DragonCode = 'C' | 'F' | 'B'; // C = Red (中), F = Green (發), B = White (白)

export type TileKind =
  | '1m' | '2m' | '3m' | '4m' | '5m' | '6m' | '7m' | '8m' | '9m'
  | '1p' | '2p' | '3p' | '4p' | '5p' | '6p' | '7p' | '8p' | '9p'
  | '1s' | '2s' | '3s' | '4s' | '5s' | '6s' | '7s' | '8s' | '9s'
  | WindCode
  | DragonCode;

export interface TileInstance {
  /** Unique ID from 0..135 for this hand */
  id: number;
  kind: TileKind;
}

/** 0 = East, 1 = South, 2 = West, 3 = North */
export type SeatIndex = 0 | 1 | 2 | 3;

export type MeldType = 'chow' | 'pong' | 'kong_exposed' | 'kong_concealed' | 'kong_added';

export interface Meld {
  type: MeldType;
  tiles: TileInstance[];
  /** Which seat provided the claimed tile (null for concealed kong) */
  fromSeat: SeatIndex | null;
  /** The specific claimed tile ID if exposed */
  claimedTileId: number | null;
}

export interface DiscardEntry {
  tile: TileInstance;
  turnNumber: number;
  claimedBy: SeatIndex | null;
  /** True when this tile was discarded to declare Riichi (shown sideways in Riichi) */
  isRiichiDeclaration?: boolean;
  /** True when the player immediately discarded the exact tile just drawn (Tsumogiri / 摸切) */
  isTsumogiri?: boolean;
}

export interface PlayerHandState {
  seat: SeatIndex;
  concealed: TileInstance[];
  /** Currently drawn tile kept visually separated on the right of the rack */
  drawnTileId: number | null;
  melds: Meld[];
  discards: DiscardEntry[];
  /** Riichi-mode state */
  isRiichi: boolean;
  isDoubleRiichi?: boolean;
  riichiTurn: number | null;
  ippatsuEligible: boolean;
  tempFuriten: boolean;
  riichiFuriten: boolean;
  /** SG/MY Animal bonus tiles revealed by this seat during the hand */
  bonusTiles?: AnimalKind[];
  /** Flower & Season bonus tiles revealed by this seat (4 Red Seasons 春夏秋冬 + 4 Black Plants 梅蘭菊竹) */
  flowers?: OramaFlowerKind[];
  /** Instant animal-bite bonus points accrued during this hand */
  instantBonusPoints?: number;
  /** PB ORAMA 108 BAB X direct instant quad match-score points (+6 concealed, +3 open/promoted) */
  oramaQuadPoints?: number;
  /** PB ORAMA 108 BAB XII.8: passed a legal HU -> blocked from HU until after own next turn */
  missedHuFuriten?: boolean;
  /** Remaining 15s thinking extensions for this hand (PB ORAMA BAB III.5) */
  extensionsLeft?: number;
}

export type HandPhase = 'discard' | 'claim' | 'finished';

export type ClaimKind = 'discard' | 'robbing_kong';

export interface PendingClaim {
  kind: ClaimKind;
  tile: TileInstance;
  fromSeat: SeatIndex;
  /** True when the discard being claimed was a Riichi declaration (voided if Ron'd!) */
  isRiichiDeclaration?: boolean;
  /** Eligible seats and their available claim actions (excluding 'pass' implicitly added) */
  eligibleSeats: SeatIndex[];
  /** Recorded claim choices per seat (kept server-side only) */
  responses: Partial<Record<SeatIndex, ClaimAction>>;
  openedAt: number;
  deadlineAt: number;
}

export type TurnAction =
  | { type: 'discard'; tileId: number }
  | { type: 'riichi'; tileId: number }
  | { type: 'win_tsumo' }
  | { type: 'kong_concealed'; kind: TileKind }
  | { type: 'kong_added'; tileId: number };

export type ClaimAction =
  | { type: 'win_ron' }
  | { type: 'kong_exposed' }
  | { type: 'pong' }
  | { type: 'chow'; tileIds: [number, number] }
  | { type: 'pass' };

export type PlayerAction = TurnAction | ClaimAction;

export interface LegalActionOption {
  action: PlayerAction;
  label: string;
  /** For chow choices, the two concealed tiles used with the discard */
  previewKinds?: TileKind[];
}

export interface FanItem {
  code: string;
  name: string;
  chinese: string;
  fan: number;
  description: string;
}

export interface WinningMeldGroup {
  type: 'chow' | 'pong' | 'kong' | 'pair' | 'special';
  kinds: TileKind[];
  exposed: boolean;
}

export interface WinResult {
  type: 'win';
  rulesetId: RulesetId;
  unitLabel: 'Fan' | 'Han' | 'Pts' | 'Tai';
  tierLabel?: string;
  winner: SeatIndex;
  winMethod: 'tsumo' | 'ron' | 'robbing_kong';
  fromSeat: SeatIndex | null;
  winningTile: TileInstance;
  melds: WinningMeldGroup[];
  fans: FanItem[];
  totalFan: number;
  cappedFan: number;
  basePoints: number;
  doraIndicators?: TileKind[];
  uraDoraIndicators?: TileKind[];
  riichiPotWon?: number;
  scoreDeltas: Record<SeatIndex, number>;
  summary: string;
}

export interface DrawResult {
  type: 'draw';
  reason: 'wall_exhausted';
  tenpaiSeats?: SeatIndex[];
  /** Revealed concealed tiles for Tenpai players in Riichi exhaustive draws */
  tenpaiHands?: Partial<Record<SeatIndex, TileKind[]>>;
  scoreDeltas: Record<SeatIndex, number>;
  summary: string;
}

export type HandResult = WinResult | DrawResult;

export interface HistoryEntry {
  id: number;
  turnNumber: number;
  seat: SeatIndex | null;
  /** Victim/provider seat for Chow/Pong/Kong/Ron so VR Chaos targets the exact seat! */
  fromSeat?: SeatIndex | null;
  kind:
    | 'deal'
    | 'draw'
    | 'discard'
    | 'riichi'
    | 'chow'
    | 'pong'
    | 'kong'
    | 'bonus'
    | 'win'
    | 'draw_game'
    | 'system';
  text: string;
  tileKind?: TileKind;
  flowerKind?: OramaFlowerKind;
  animalKind?: AnimalKind;
  timestamp: number;
}

export interface HandState {
  rulesetId: RulesetId;
  handNumber: number;
  handSeed?: string;
  prevalentWind: WindCode;
  /** Dealer seat index (always 0 = East in seat-wind coordinates) */
  dealerSeat: SeatIndex;
  phase: HandPhase;
  activeSeat: SeatIndex;
  turnNumber: number;
  wall: TileInstance[];
  wallInitialCount: number;
  /** Remaining SG/MY Animal bonus triggers attached to future wall draws */
  pendingAnimals?: AnimalKind[];
  /** Seeded wall-length trigger indices for SG/MY wall animals */
  pendingAnimalWallTargets?: number[];
  /** PB ORAMA 108 remaining wall flower triggers */
  pendingOramaFlowers?: { wallLen: number; flower: OramaFlowerKind }[];
  /** PB ORAMA 108 Penanda Joker (indicator tile kept at wall tail, never drawn) */
  jokerIndicator?: TileKind | null;
  /** PB ORAMA 108 active Wildcard Joker tile kind (next tile after indicator) */
  jokerTileKind?: TileKind | null;
  /** PB ORAMA 108 competitive tier ('kejuaraan' = 5-pt min, 'pemula' = 0-pt min) */
  oramaLevel?: OramaSkillLevel;
  /** Latest dice roll for wall break / Penanda Joker reveal */
  diceRoll?: DiceRollEvent | null;
  /** Riichi dead wall (14 tiles in Riichi; 16 in Taiwan 16; 1 Penanda Joker in ORAMA 108) */
  deadWall: TileInstance[];
  doraIndicators: TileInstance[];
  uraDoraIndicators: TileInstance[];
  riichiSticksOnTable: number;
  honbaCount: number;
  hadAnyCall: boolean;
  drawCountBySeat: Record<SeatIndex, number>;
  players: Record<SeatIndex, PlayerHandState>;
  pendingClaim: PendingClaim | null;
  lastDiscard: { seat: SeatIndex; tile: TileInstance; turnNumber: number } | null;
  lastDrawWasReplacement: boolean;
  result: HandResult | null;
  /** Next 3 undealt wall tiles revealed ONLY after phase === 'finished' for Wall Rabbit-Hunt (睇壁尾) */
  rabbitHuntTiles?: TileKind[];
  history: HistoryEntry[];
  version: number;
}

export interface ClientPlayerHandView {
  seat: SeatIndex;
  seatWind: WindCode;
  concealedCount: number;
  /** Only populated for the viewing player's own seat */
  concealed: TileInstance[] | null;
  drawnTileId: number | null;
  melds: Meld[];
  discards: DiscardEntry[];
  isRiichi: boolean;
  isFuriten: boolean;
  bonusTiles?: AnimalKind[];
  flowers?: OramaFlowerKind[];
  instantBonusPoints?: number;
  oramaQuadPoints?: number;
  extensionsLeft?: number;
}

export interface ClientPendingClaimView {
  kind: ClaimKind;
  tile: TileInstance;
  fromSeat: SeatIndex;
  deadlineAt: number;
  durationMs: number;
  /** Whether the viewing seat can act right now */
  canViewerAct: boolean;
  /** Whether the viewer already submitted their claim and is waiting for others */
  viewerSubmitted: boolean;
}

export interface ClientHandState {
  rulesetId: RulesetId;
  handNumber: number;
  handSeed?: string;
  prevalentWind: WindCode;
  dealerSeat: SeatIndex;
  phase: HandPhase;
  activeSeat: SeatIndex;
  turnNumber: number;
  wallRemaining: number;
  wallInitialCount: number;
  doraIndicators: TileKind[];
  jokerIndicator?: TileKind | null;
  jokerTileKind?: TileKind | null;
  oramaLevel?: OramaSkillLevel;
  diceRoll?: DiceRollEvent | null;
  /** Server epoch ms when the active human turn auto-discards (null if timer off / bot / claim / finished) */
  turnDeadlineAt: number | null;
  /** Full duration in ms of the active turn shot clock */
  turnDurationMs: number | null;
  riichiSticksOnTable: number;
  honbaCount: number;
  players: Record<SeatIndex, ClientPlayerHandView>;
  pendingClaim: ClientPendingClaimView | null;
  lastDiscard: { seat: SeatIndex; tile: TileInstance; turnNumber: number } | null;
  legalActions: LegalActionOption[];
  result: HandResult | null;
  /** Next 3 undealt wall tiles revealed ONLY after phase === 'finished' for Wall Rabbit-Hunt (睇壁尾) */
  rabbitHuntTiles?: TileKind[];
  history: HistoryEntry[];
  version: number;
}

export type VrAvatarHat = 'propeller' | 'straw' | 'cone' | 'dragon_tile' | 'crown' | 'frog' | 'pot';
export type VrAvatarFace = 'shades' | 'stache' | 'clown' | 'googly';

export interface VrAvatarStyle {
  hat: VrAvatarHat;
  face: VrAvatarFace;
  shirtHex: string;
}

export interface ChaosSeatStats {
  seat: SeatIndex;
  name: string;
  hitsDealt: number;
  hitsTaken: number;
  parries: number;
  tableFlips: number;
  maxCombo: number;
}

export interface HandLedgerEntry {
  handNumber: number;
  prevalentWind: WindCode;
  outcome: 'win' | 'draw';
  winnerName: string | null;
  loserName: string | null;
  method: 'tsumo' | 'ron' | 'robbing_kong' | 'draw';
  scoreLabel: string;
  deltas: { name: string; delta: number; total: number }[];
}

export interface SeatWalletBadge {
  balance: number;
  rankPoints: number;
  tierId: RankTierId;
  tierLabel: string;
  tierChinese: string;
  sealChar: string;
  tierColorHex: string;
  isPromotionMatch?: boolean;
  rankShieldActive?: boolean;
  pinnedStamp?: string | null;
  rivalWhisper?: string | null;
}

export interface SeatParticipant {
  seat: SeatIndex;
  seatWind: WindCode;
  kind: 'human' | 'bot' | 'empty';
  guestId: string | null;
  name: string;
  connected: boolean;
  isHost: boolean;
  score: number;
  avatarStyle?: VrAvatarStyle;
  personaId?: BotPersonaId;
  grudgeLevel?: number;
  hasMetalPot?: boolean;
  seatWallet?: SeatWalletBadge;
}

export type RoomMode = 'solo' | 'private' | 'cage';
export type RoomStatus = 'lobby' | 'playing' | 'hand_over';

export type MusicSource =
  | 'none'
  | 'soundcloud'
  | 'youtube'
  | 'spotify'
  | 'spotify_jam'
  | 'tab_stream'
  | 'ambient';
export type AmbientPresetId = 'hk-lofi' | 'teahouse-rain' | 'midnight-jazz';

export interface RoomMusicState {
  source: MusicSource;
  url: string;
  title: string;
  presetId?: AmbientPresetId;
  /** Guest ID of the player broadcasting live browser tab audio when source === 'tab_stream' */
  djGuestId?: string;
  isPlaying: boolean;
  /** Playback position in seconds at `startedAt` */
  positionSec: number;
  /** Server epoch ms when `isPlaying` last started/resumed or seeked */
  startedAt: number;
  updatedBy: string;
  version: number;
}

export interface VoiceParticipant {
  guestId: string;
  name: string;
  seat: SeatIndex | null;
  muted: boolean;
}

export type WatchSource = 'none' | 'youtube' | 'screen_share';

export interface RoomWatchState {
  source: WatchSource;
  url: string;
  title: string;
  hostGuestId?: string;
  isPlaying: boolean;
  positionSec: number;
  startedAt: number;
  updatedBy: string;
  version: number;
}

export interface ChatMessage {
  id: number;
  guestId: string;
  name: string;
  seat: SeatIndex | null;
  text: string;
  timestamp: number;
}

export interface WhiteboardStroke {
  id: string;
  guestId: string;
  name: string;
  color: string;
  width: number;
  /** Normalized 0..1 coordinates on the 2:1 back-wall whiteboard */
  points: [number, number][];
  /** Optional stamp character/emoji instead of freehand line */
  stamp?: string;
}

export type VrEmoteKind = 'dance' | 'tpose' | 'ragdoll' | 'rude_finger';

export type SeatActivityKind =
  | 'idle'
  | 'thinking'
  | 'picking_tile'
  | 'grabbing_prop'
  | 'drawing'
  | 'typing'
  | 'peeking'
  | 'slapping'
  | 'roaming'
  | 'ranting'
  | 'emoting';

export interface SeatPresence {
  guestId: string;
  seat: SeatIndex | null;
  name: string;
  activity: SeatActivityKind;
  detail?: string | null;
  holdingProp?: string | null;
  aimTargetSeat?: SeatIndex | null;
  lookX?: number;
  lookY?: number;
  /** Live 3D freeroam coordinates in sender's local parlor frame (rotated per viewer seat!) */
  roamX?: number;
  roamY?: number;
  roamZ?: number;
  roamRotY?: number;
  emote?: VrEmoteKind | null;
  /** Index (0..13) of the tile the player is currently hovering in their rack (position only, never tile face) */
  hoverSlot?: number | null;
  updatedAt: number;
}

export interface ClientRoomState {
  roomCode: string;
  mode: RoomMode;
  status: RoomStatus;
  rulesetId: RulesetId;
  rulesetShortName: string;
  rulesetName: string;
  roundTargetHands: number | null;
  matchComplete: boolean;
  honbaCount: number;
  handLedger: HandLedgerEntry[];
  chaosStats: ChaosSeatStats[];
  seats: Record<SeatIndex, SeatParticipant>;
  viewerSeat: SeatIndex | null;
  viewerIsHost: boolean;
  viewerGuestId: string;
  viewerName: string;
  hand: ClientHandState | null;
  music: RoomMusicState;
  watch: RoomWatchState;
  voiceParticipants: VoiceParticipant[];
  chatMessages: ChatMessage[];
  invitePath: string;
  canJoin: boolean;
  joinBlockedReason: 'full' | 'started' | null;
  /** True when listed in the Live Tables public browser so others can spectate or join */
  isPublic?: boolean;
  spectatorCount?: number;
  canTakeOverBotSeats?: SeatIndex[];
  botSpeed?: BotSpeedMode;
  turnTimerPreset?: TurnTimerPreset;
  oramaLevel?: OramaSkillLevel;
  serverNow?: number;
  lastDiceRoll?: DiceRollEvent | null;
  partyModifiers?: PartyModifiers;
  activeRaid?: ParlorRaidState | null;
  roulette?: ParlorRouletteState | null;
  tableJoker?: TableJokerState | null;
  bluffCalledSeats?: SeatIndex[];
  loanSharkOffer?: LoanSharkOffer | null;
  whiteboardStrokes?: WhiteboardStroke[];
  stakeTier?: StakeTierId;
  integrityMode?: MatchIntegrityMode;
  stakeMultiplier?: 1 | 2;
  rematchState?: RematchState | null;
  viewerWallet?: WalletSummary | null;
  lastHandSettlement?: WalletSettlement | null;
}

export type StakeTierId = 'street' | 'mong_kok' | 'tst_vip' | 'dragon';
export type MatchIntegrityMode = 'parlor_stakes' | 'backroom_chaos';

export interface StakeTierSpec {
  id: StakeTierId;
  name: string;
  chinese: string;
  subtitle: string;
  baseStake: number;
  minBankroll: number;
  minSealId: RankTierId;
  teaFeePct: number;
  fourthPlaceRpPenalty: number;
  accentHex: string;
}

export type RankTierId =
  | 'tea_regular'
  | 'parlor_hand'
  | 'mong_kok_sharp'
  | 'table_tactician'
  | 'kowloon_boss'
  | 'crimson_master'
  | 'kowloon_saint';

export interface RankTierInfo {
  id: RankTierId;
  label: string;
  chinese: string;
  sealChar: string;
  minRp: number;
  isFloor?: boolean;
  colorHex: string;
  accentHex: string;
}

export interface ShopChipPack {
  id: string;
  name: string;
  chinese: string;
  chips: number;
  bonusPct: number;
  bonusLabel?: string;
  unlockCosmetic?: { id: string; label: string };
  priceUsdCents: number;
  priceDisplay: string;
  popular?: boolean;
}

export interface ParlorStampSpec {
  id: string;
  chinese: string;
  label: string;
  desc: string;
}

export interface RivalRecord {
  opponentId: string;
  opponentName: string;
  handsWonAgainst: number;
  handsLostAgainst: number;
  fedRonCount: number;
  takenRonCount: number;
  netChips: number;
  lastPlayedAt: number;
}

export interface RematchState {
  readyGuestIds: string[];
  doubleStakesGuestIds: string[];
  humanCount: number;
  nextStakeMultiplier: 1 | 2;
}

export interface WalletSummary {
  guestId: string;
  name: string;
  balance: number;
  rankPoints: number;
  tier: RankTierInfo;
  nextTier: RankTierInfo | null;
  progressPct: number;
  isPromotionMatch: boolean;
  rankShieldActive: boolean;
  handsPlayed: number;
  handsWon: number;
  winStreak: number;
  bestStreak: number;
  lifetimeEarned: number;
  canClaimAdReplenish: boolean;
  nextAdReplenishAt: number | null;
  adReplenishChips: number;
  adReplenishCount: number;
  dailyPuzzleClaimedToday: boolean;
  dailyPuzzleStreak: number;
  isLowChips: boolean;
  isBroke: boolean;
  earnedStamps: string[];
  pinnedStamp: string | null;
  unlockedCosmetics: string[];
  rivals: RivalRecord[];
}

export interface WalletSettlement {
  handNumber: number;
  chipDelta: number;
  balanceBefore: number;
  balanceAfter: number;
  rpDelta: number;
  rpBefore: number;
  rpAfter: number;
  tierBefore: RankTierInfo;
  tierAfter: RankTierInfo;
  promoted: boolean;
  demoted: boolean;
  shieldSaved?: boolean;
  shieldBroken?: boolean;
  winStreak: number;
  multiplayerBoost: boolean;
  isMatchEnd?: boolean;
  stakeTier: StakeTierId;
  integrityMode: MatchIntegrityMode;
  newlyEarnedStamps?: string[];
}

export interface LeaderboardEntry {
  rank: number;
  guestId: string;
  name: string;
  balance: number;
  rankPoints: number;
  tier: RankTierInfo;
  handsWon: number;
  handsPlayed: number;
  bestStreak: number;
  pinnedStamp?: string | null;
  isNpc?: boolean;
  isViewer?: boolean;
}
