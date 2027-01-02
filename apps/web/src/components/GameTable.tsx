import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  Copy,
  Dices,
  Flame,
  Hand,
  History,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MoreVertical,
  Music,
  Palette,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  Tv,
  UserPlus,
  Video,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ORAMA_FLOWER_LABELS,
  SEAT_WINDS,
  TURN_TIMER_PRESET_LIST,
  WIND_LABELS,
  evaluateWinningHand,
  formatTileName,
  formatTileShort,
  getNextDoraKind,
  getRulesetMeta,
  getWaitingTiles,
} from '@mahjongnow/engine';
import type { analyzeHandForCoach } from '@mahjongnow/engine/coach';
import type {
  AnimalKind,
  BotSpeedMode,
  ClientRoomState,
  DiceMaterialId,
  DiceRollEvent,
  DiceThrowStyle,
  LegalActionOption,
  Meld,
  OramaFlowerKind,
  OramaSkillLevel,
  PlayerAction,
  RulesetId,
  SeatActivityKind,
  SeatIndex,
  SeatPresence,
  TileInstance,
  TileKind,
  TurnTimerPreset,
  VrAvatarStyle,
  VrEmoteKind,
  WalletSummary,
  WhiteboardStroke,
  WindCode,
} from '@mahjongnow/engine';
import { getStakeTier } from '@mahjongnow/engine';
import { useTheme } from '../theme/ThemeContext';
import { useFullscreen } from '../lib/useFullscreen';
import { useLocale } from '../lib/i18n';
import {
  MAX_TABLE_ZOOM,
  MIN_TABLE_ZOOM,
  TEXT_SCALE_VARS,
  clampTableZoom,
} from '../theme/themes';
import type { TextScaleId } from '../theme/themes';
import { soundEngine } from '../lib/sound';
import type {
  ChaosEventKind,
  ConnectionState,
  IncomingChaosEvent,
  IncomingTableReaction,
} from '../lib/useRoomSocket';
import { MahjongTile } from './MahjongTile';
import { BonusMahjongTile, isSeatMatchingFlower } from './BonusTile';
import { PlayerRack } from './PlayerRack';
import { ShotClock } from './ShotClock';
import { ThemeSwitcher } from './ThemeSwitcher';
import { ArcadeItemBox } from './ArcadeItemBox';
import { AvatarVideoBubble } from './AvatarVideoBubble';
import { ChipStackGlyph, HankoStamp, KowloonSealBadge, RankTabletBadge } from './icons/ParlorGlyphs';
import type { ParlorLedgerTab } from './ParlorLedgerModal';
import { ParlorSponsorSlot } from './ParlorSponsorSlot';
import { computeSeatStandings, formatRankOrdinal } from '../lib/arcadeRank';
import type { ArcadeItemDef, RankOrdinal } from '../lib/arcadeRank';

const DiceThrowDrawer = React.lazy(() =>
  import('./DiceThrowDrawer').then((m) => ({ default: m.DiceThrowDrawer })),
);
const RoundResultModal = React.lazy(() =>
  import('./RoundResultModal').then((m) => ({ default: m.RoundResultModal })),
);
const LazyWhiteboardOverlay = React.lazy(() =>
  import('./WhiteboardOverlay').then((m) => ({ default: m.WhiteboardOverlay })),
);

type Renderer = typeof import('./three/MahjongTable3D').MahjongTable3D;
const MahjongTable3D = React.lazy<React.ComponentType<React.ComponentProps<Renderer>>>(() =>
  import('./three/MahjongTable3D').then(m => ({ default: m.MahjongTable3D }))
    .catch(() => ({ default: RendererFallback })));

function RendererFallback({ onFallbackToClub }: { onFallbackToClub?: () => void }) {
  useEffect(() => { onFallbackToClub?.(); }, [onFallbackToClub]);
  return null;
}

interface GameTableProps {
  room: ClientRoomState;
  wallet?: WalletSummary | null;
  onOpenLedger?: (tab?: ParlorLedgerTab) => void;
  onVoteRematch?: (ready: boolean, doubleStakes?: boolean) => void;
  connectionState: ConnectionState;
  actionError: string | null;
  onClearActionError: () => void;
  onAction: (action: PlayerAction) => Promise<void>;
  onNextHand: () => Promise<void>;
  onGoHome: () => void;
  onOpenLearn: () => void;
  onOpenSettings: () => void;
  mediaControls?: React.ReactNode;
  speakingGuestIds?: Set<string>;
  videoStreamsByGuestId?: Record<string, MediaStream>;
  seatReactions?: Record<string, IncomingTableReaction>;
  seatPresences?: Record<string, SeatPresence>;
  chaosEvents?: IncomingChaosEvent[];
  liveDiceRoll?: DiceRollEvent | null;
  avatarStyle?: VrAvatarStyle;
  onUpdateAvatarStyle?: (style: VrAvatarStyle) => Promise<void>;
  onSendChat?: (text: string) => Promise<boolean> | void;
  onSendReaction?: (emoji: string, label: string) => void;
  onSendChaos?: (
    kind: ChaosEventKind,
    targetSeat: SeatIndex | null,
    tileKind?: TileKind,
    extra?: {
      stingerId?: string;
      comboCount?: number;
      rantText?: string;
      originPos?: [number, number, number];
    },
  ) => void;
  onSendPresence?: (payload: {
    activity: SeatActivityKind;
    detail?: string | null;
    holdingProp?: string | null;
    aimTargetSeat?: SeatIndex | null;
    lookX?: number;
    lookY?: number;
    roamX?: number;
    roamY?: number;
    roamZ?: number;
    roamRotY?: number;
    emote?: VrEmoteKind | null;
    hoverSlot?: number | null;
  }) => void;
  onSendWhiteboardStroke?: (stroke: Omit<WhiteboardStroke, 'guestId' | 'name'>) => void;
  onSendWhiteboardClear?: () => void;
  onTakeOverBotSeat?: (seat?: SeatIndex) => Promise<void>;
  onTriggerRaid?: (kind: 'police_raid' | 'blackout' | 'musical_chairs' | 'hot_bomb') => void;
  onRaidHide?: () => void;
  onPassRaidBomb?: (targetSeat: SeatIndex) => void;
  onStartRoulette?: () => void;
  onPullRoulette?: (target: SeatIndex | 'self') => void;
  onCallBluff?: (targetSeat: SeatIndex, claim: 'tenpai' | 'bluff') => void;
  onAcceptLoanShark?: () => void;
  onChangeBotSpeed?: (speed: BotSpeedMode) => void;
  onChangeTurnTimer?: (preset: TurnTimerPreset, oramaLevel?: OramaSkillLevel) => void;
  onExtendTurn?: () => void;
  onThrowDice?: (input: {
    diceCount?: 2 | 3;
    power?: number;
    angle?: number;
    spin?: number;
    style?: DiceThrowStyle;
    material?: DiceMaterialId;
    desiredDice?: number[];
  }) => void;
  onVoiceEffect?: (effect: 'normal' | 'helium' | 'demon', durationMs?: number) => void;
  onReplaySeed?: (seed: string, rulesetId: RulesetId) => void;
  onToggleVoiceMute?: () => void;
  loadingNext: boolean;
  takingSeat?: boolean;
  hideSponsor?: boolean;
}

const QUICK_REACTIONS = [
  { emoji: '糊', label: 'Hu' },
  { emoji: '發', label: 'Huat' },
  { emoji: '妙', label: 'Sharp' },
  { emoji: '驚', label: 'Close' },
  { emoji: '銃', label: 'Ouch' },
  { emoji: '茶', label: 'Tea' },
] as const;

const COMMENTATOR_QUIPS = {
  pong: [
    'Sharp Pong — snatched straight across the baize.',
    'Exposed Pong. Someone is accelerating the tempo.',
  ],
  chow: [
    'Clean Chow — smooth as Kowloon silk milk tea.',
    'Opened the hand early. Watch the remaining walls.',
  ],
  kong: [
    'Four of a kind — Kong declared, replacement tile coming off the tail.',
    'Kong on the felt. The house stakes just climbed.',
  ],
  riichi: [
    'Riichi on the baize — 1,000 points committed, no retreat.',
    'Ready hand declared. Every discard from here is live.',
  ],
  win: [
    'Clean finish. Settle the ledger across the felt.',
    'That tile walked straight into the ambush.',
  ],
  flip: [
    'Table overturned — tiles across the backroom floor.',
  ],
} as const;

interface CallBannerState {
  id: number;
  zh: string;
  en: string;
  actor: string;
  tone: 'claim' | 'kong' | 'win' | 'bonus';
  tileKind?: TileKind;
  bonusKind?: AnimalKind | OramaFlowerKind;
}

function BonusStrip({
  animals,
  flowers,
  seatWind,
}: {
  animals?: AnimalKind[];
  flowers?: OramaFlowerKind[];
  seatWind: WindCode;
}) {
  const hasAnimals = Boolean(animals && animals.length > 0);
  const hasFlowers = Boolean(flowers && flowers.length > 0);
  if (!hasAnimals && !hasFlowers) return null;
  return (
    <div className="mj-seat-bonuses" aria-label="Revealed flowers and animals">
      {(animals ?? []).map((animal, idx) => (
        <BonusMahjongTile key={`a-${animal}-${idx}`} kind={animal} size="xs" />
      ))}
      {(flowers ?? []).map((flower, idx) => (
        <BonusMahjongTile
          key={`f-${flower}-${idx}`}
          kind={flower}
          size="xs"
          isSeatMatch={isSeatMatchingFlower(flower, seatWind)}
        />
      ))}
    </div>
  );
}

function MeldStrip({ melds }: { melds: Meld[] }) {
  if (melds.length === 0) return null;
  return (
    <div className="mj-meld-strip" aria-label="Exposed melds">
      {melds.map((meld, idx) => (
        <div
          key={`${meld.type}-${idx}`}
          className={`mj-meld-group mj-meld-group--${meld.type}`}
          title={meld.type.replace('_', ' ')}
        >
          {meld.tiles.map((tile, ti) => {
            const isHiddenConcealed =
              meld.type === 'kong_concealed' && (ti === 0 || ti === 3);
            return (
              <MahjongTile
                key={tile.id}
                kind={tile.kind}
                faceDown={isHiddenConcealed}
                size="xs"
                claimed={meld.claimedTileId === tile.id}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

const EMPTY_TILES: TileInstance[] = [];
const EMPTY_LEGAL_ACTIONS: LegalActionOption[] = [];
const EMPTY_CHAOS_EVENTS: IncomingChaosEvent[] = [];
const TOPBAR_MINI_TILE_STYLE = {
  '--tile-w': '18px',
  '--tile-h': '24px',
  '--tile-radius': '3.5px',
  '--slab-ivory': '0.75px',
  '--slab-back': '1px',
} as React.CSSProperties;

const TableChatInputForm = React.memo(function TableChatInputForm({
  onSendChat,
  onSendPresence,
}: {
  onSendChat: (text: string) => Promise<boolean> | void;
  onSendPresence?: GameTableProps['onSendPresence'];
}) {
  const [chatInput, setChatInput] = useState('');
  const typingTimerRef = useRef<number | null>(null);
  const lastTypingSentAtRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    };
  }, []);

  return (
    <form
      className="mj-chat-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const trimmed = chatInput.trim();
        if (!trimmed) return;
        setChatInput('');
        if (typingTimerRef.current) {
          window.clearTimeout(typingTimerRef.current);
          typingTimerRef.current = null;
        }
        onSendPresence?.({ activity: 'idle' });
        const ok = await onSendChat(trimmed);
        if (ok === false) {
          setChatInput((cur) => (cur.length === 0 ? trimmed : cur));
        }
      }}
    >
      <input
        type="text"
        className="mj-input mj-input--sm"
        placeholder="Message the table…"
        value={chatInput}
        maxLength={200}
        onChange={(e) => {
          const val = e.target.value;
          setChatInput(val);
          if (onSendPresence) {
            if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
            if (val.trim().length > 0) {
              const now = Date.now();
              if (now - lastTypingSentAtRef.current > 1200) {
                lastTypingSentAtRef.current = now;
                onSendPresence({ activity: 'typing', detail: 'Typing…' });
              }
              typingTimerRef.current = window.setTimeout(() => {
                onSendPresence({ activity: 'idle' });
              }, 2400);
            } else {
              onSendPresence({ activity: 'idle' });
            }
          }
        }}
        aria-label="Table chat message"
      />
      <button type="submit" className="mj-btn mj-btn--primary mj-btn--sm" aria-label="Send chat">
        <Send size={13} />
      </button>
    </form>
  );
});

export function GameTable({
  room,
  wallet,
  onOpenLedger,
  onVoteRematch,
  connectionState,
  actionError,
  onClearActionError,
  onAction,
  onNextHand,
  onGoHome,
  onOpenLearn,
  onOpenSettings,
  mediaControls,
  speakingGuestIds,
  videoStreamsByGuestId,
  seatReactions,
  seatPresences,
  chaosEvents = EMPTY_CHAOS_EVENTS,
  liveDiceRoll = null,
  avatarStyle,
  onUpdateAvatarStyle,
  onSendChat,
  onSendReaction,
  onSendChaos,
  onSendPresence,
  onSendWhiteboardStroke,
  onSendWhiteboardClear,
  onTakeOverBotSeat,
  onTriggerRaid,
  onRaidHide,
  onPassRaidBomb,
  onStartRoulette,
  onPullRoulette,
  onCallBluff,
  onAcceptLoanShark,
  onChangeBotSpeed,
  onChangeTurnTimer,
  onExtendTurn,
  onThrowDice,
  onVoiceEffect,
  onReplaySeed,
  onToggleVoiceMute,
  loadingNext,
  takingSeat = false,
  hideSponsor = false,
}: GameTableProps) {
  const { theme, themeId, setThemeId, toggleTheme, prefs, updatePrefs } = useTheme();
  const { isIndo, pick, t } = useLocale();
  const hand = room.hand;
  const rulesetMeta = getRulesetMeta(room.rulesetId);
  const [diceDrawerOpen, setDiceDrawerOpen] = useState(false);
  const diceMenuRef = useRef<HTMLDivElement | null>(null);
  const clockOffsetMs = useMemo(
    () => (typeof room.serverNow === 'number' ? room.serverNow - Date.now() : 0),
    [room.serverNow],
  );

  const [selectedTileId, setSelectedTileId] = useState<number | null>(null);
  const [hoveredTileId, setHoveredTileId] = useState<number | null>(null);
  const [hovered3dKind, setHovered3dKind] = useState<TileKind | null>(null);
  const [preDiscardTileId, setPreDiscardTileId] = useState<number | null>(null);
  const [claimPreviewTileIds, setClaimPreviewTileIds] = useState<Set<number> | null>(null);
  const [optimisticDiscard, setOptimisticDiscard] = useState<{
    tileId: number;
    kind: TileKind;
    startedAt: number;
  } | null>(null);
  const [introRitualOpen, setIntroRitualOpen] = useState<boolean>(false);
  const [highlightedWaitKind, setHighlightedWaitKind] = useState<TileKind | null>(null);
  const [riichiArmed, setRiichiArmed] = useState(false);
  const [autoPassClaims, setAutoPassClaims] = useState(false);
  const [autoWin, setAutoWin] = useState(false);
  const [autoRiichiDiscard, setAutoRiichiDiscard] = useState(false);
  const [showWaitHints, setShowWaitHints] = useState(true);
  const [voiceCallouts, setVoiceCallouts] = useState(() => soundEngine.isVoiceCalloutsEnabled());
  const [autoPopoverOpen, setAutoPopoverOpen] = useState(false);
  const [coachMode, setCoachMode] = useState<'off' | 'sensei' | 'devil'>('off');
  const [commentatorLine, setCommentatorLine] = useState<{ id: number; text: string } | null>(null);
  const [dismissedLoanId, setDismissedLoanId] = useState<string | null>(null);
  const [loanExpiredTick, setLoanExpiredTick] = useState(0);
  const [celebratingHandNum, setCelebratingHandNum] = useState<number | null>(null);
  const [winStreak, setWinStreak] = useState(0);
  const lastStreakHandRef = useRef<number | null>(null);
  const [dopamineFlash, setDopamineFlash] = useState<'gold' | 'crimson' | null>(null);
  const [winPopup, setWinPopup] = useState<{ id: number; text: string; sub: string } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tableSponsorMinimized, setTableSponsorMinimized] = useState(false);
  const [externalFlipNonce, setExternalFlipNonce] = useState(0);
  // Start with the 3D table completely unobstructed (chat drawer opens on tap; toasts + unread badge keep you synced!)
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerTab, setDrawerTab] = useState<'chat' | 'scores' | 'log'>('chat');
  const [seenLastChatId, setSeenLastChatId] = useState<number>(
    () => room.chatMessages[room.chatMessages.length - 1]?.id ?? 0,
  );
  const [chatToast, setChatToast] = useState<{
    id: number;
    author: string;
    text: string;
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [callBanner, setCallBanner] = useState<CallBannerState | null>(null);
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);
  const [localWbStrokes, setLocalWbStrokes] = useState<WhiteboardStroke[]>([]);
  const effectiveWbStrokes = onSendWhiteboardStroke ? (room.whiteboardStrokes ?? []) : localWbStrokes;
  const handleWbStroke = useCallback(
    (stroke: Omit<WhiteboardStroke, 'guestId' | 'name'>) => {
      if (onSendWhiteboardStroke) {
        onSendWhiteboardStroke(stroke);
      } else {
        setLocalWbStrokes((prev) => [
          ...prev.slice(-149),
          { ...stroke, guestId: room.viewerGuestId, name: room.viewerName },
        ]);
      }
    },
    [onSendWhiteboardStroke, room.viewerGuestId, room.viewerName],
  );
  const handleWbClear = useCallback(() => {
    if (onSendWhiteboardClear) onSendWhiteboardClear();
    else setLocalWbStrokes([]);
  }, [onSendWhiteboardClear]);
  const [itemCharge, setItemCharge] = useState<number>(2);
  const [finalLapRibbon, setFinalLapRibbon] = useState<{ id: number; remaining: number } | null>(null);
  const [roundRibbon, setRoundRibbon] = useState<{
    id: number;
    handNum: number;
    windZh: string;
    jokerLine: string | null;
  } | null>(null);
  const [floatCallouts, setFloatCallouts] = useState<
    { id: number; text: string; tone: 'gold' | 'crimson' | 'emerald' | 'chaos' }[]
  >([]);

  const lastHandNumRef = useRef<number>(hand?.handNumber ?? 0);
  const lastHistoryIdRef = useRef<number>(0);
  const sentPickingPresenceRef = useRef<boolean>(false);
  const lastAutoActionKeyRef = useRef<string>('');
  const lastCelebratedHandRef = useRef<number>(0);
  const lastChaosFlipIdRef = useRef<number>(0);
  const finalLapShownHandRef = useRef<number>(0);
  const roundRibbonHandRef = useRef<number>(0);
  const prevViewerRankRef = useRef<RankOrdinal | null>(null);
  const externalChaosActionRef = useRef<
    ((kind: ChaosEventKind, targetSeat: SeatIndex | null) => void) | null
  >(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const { isFullscreen, toggleFullscreen } = useFullscreen();
  const topbarRef = useRef<HTMLElement | null>(null);
  const bottomHudRef = useRef<HTMLDivElement | null>(null);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const autoMenuRef = useRef<HTMLDivElement | null>(null);
  const lastSeenChatIdRef = useRef<number>(
    room.chatMessages[room.chatMessages.length - 1]?.id ?? 0,
  );
  const chatListRef = useRef<HTMLOListElement | null>(null);
  const lastChatMsgId = room.chatMessages[room.chatMessages.length - 1]?.id ?? 0;

  // Reset per-hand automations cleanly whenever a new hand is dealt!
  useEffect(() => {
    setAutoPassClaims(false);
    setAutoRiichiDiscard(false);
    setHighlightedWaitKind(null);
    setHovered3dKind(null);
    setRiichiArmed(false);
    setPreDiscardTileId(null);
    setClaimPreviewTileIds(null);
    setOptimisticDiscard(null);
  }, [hand?.handNumber]);

  // Outside-click & Escape dismiss for mobile overflow menu, Auto popover & Dice tray
  useEffect(() => {
    if (!mobileMenuOpen && !autoPopoverOpen && !diceDrawerOpen) return;
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (mobileMenuOpen && mobileMenuRef.current && target && !mobileMenuRef.current.contains(target)) {
        setMobileMenuOpen(false);
      }
      if (autoPopoverOpen && autoMenuRef.current && target && !autoMenuRef.current.contains(target)) {
        setAutoPopoverOpen(false);
      }
      if (diceDrawerOpen && diceMenuRef.current && target && !diceMenuRef.current.contains(target)) {
        setDiceDrawerOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setAutoPopoverOpen(false);
        setDiceDrawerOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onEsc);
    };
  }, [mobileMenuOpen, autoPopoverOpen, diceDrawerOpen]);

  // Auto-hide expired Loan Shark bailout toast right at expiresAt
  useEffect(() => {
    const offer = room.loanSharkOffer;
    if (!offer || offer.accepted) return;
    const remaining = offer.expiresAt - Date.now();
    if (remaining <= 0) {
      setLoanExpiredTick((t) => t + 1);
      return;
    }
    const timer = window.setTimeout(() => setLoanExpiredTick((t) => t + 1), remaining + 60);
    return () => window.clearTimeout(timer);
  }, [room.loanSharkOffer?.id, room.loanSharkOffer?.expiresAt, room.loanSharkOffer?.accepted]);

  const isWebGl3D = themeId === 'table-3d' || themeId === 'vr-chaos';

  // 1.6s Celebration Beat + Anime Win Cut-In in 3D before popping RoundResultModal so confetti & reactions shine!
  useEffect(() => {
    if (!isWebGl3D || !hand || hand.phase !== 'finished' || !hand.result) {
      setCelebratingHandNum(null);
      return;
    }
    if (hand.result.type !== 'win') return;
    if (lastCelebratedHandRef.current === hand.handNumber) return;
    lastCelebratedHandRef.current = hand.handNumber;
    setCelebratingHandNum(hand.handNumber);
    const t = window.setTimeout(() => setCelebratingHandNum(null), 1600);
    return () => window.clearTimeout(t);
  }, [isWebGl3D, hand?.handNumber, hand?.phase, hand?.result]);

  // Gen-Z Dopamine Win-Streak + Floating +PTS Popup + Gold/Crimson Vignette Flash
  useEffect(() => {
    if (!hand || hand.phase !== 'finished' || !hand.result) return;
    if (lastStreakHandRef.current === hand.handNumber) return;
    lastStreakHandRef.current = hand.handNumber;
    const mySeat = room.viewerSeat ?? 0;
    if (hand.result.type === 'win' && hand.result.winner === mySeat) {
      const ptsWon = Math.max(0, hand.result.scoreDeltas?.[mySeat] ?? hand.result.basePoints);
      const methodLabel = hand.result.winMethod === 'tsumo' ? 'TSUMO' : 'RON';
      setWinStreak((s) => {
        const nextS = s + 1;
        const hype =
          nextS >= 3 ? `👑 ${nextS}× ON FIRE!` : nextS === 2 ? '🔥 BACK-TO-BACK!' : '🧧 HUAT AH!!';
        const popId = Date.now();
        setWinPopup({
          id: popId,
          text: `+${ptsWon.toLocaleString()} PTS`,
          sub: `${methodLabel} · ${hype}`,
        });
        window.setTimeout(() => setWinPopup((cur) => (cur?.id === popId ? null : cur)), 2200);
        return nextS;
      });
      setDopamineFlash('gold');
      window.setTimeout(() => setDopamineFlash((cur) => (cur === 'gold' ? null : cur)), 650);
    } else {
      setWinStreak(0);
      if (hand.result.type === 'win') {
        setDopamineFlash('crimson');
        window.setTimeout(() => setDopamineFlash((cur) => (cur === 'crimson' ? null : cur)), 500);
      }
    }
  }, [hand?.handNumber, hand?.phase, hand?.result, room.viewerSeat]);

  // Stephen Chow commentator reaction to VR table flips
  useEffect(() => {
    if (chaosEvents.length === 0) return;
    const latest = chaosEvents[chaosEvents.length - 1]!;
    if (latest.id === lastChaosFlipIdRef.current) return;
    if (latest.kind === 'table_flip') {
      lastChaosFlipIdRef.current = latest.id;
      setCommentatorLine({ id: Date.now(), text: COMMENTATOR_QUIPS.flip[0] });
    }
  }, [chaosEvents]);

  useEffect(() => {
    if (!commentatorLine) return;
    const t = window.setTimeout(() => setCommentatorLine(null), 3800);
    return () => window.clearTimeout(t);
  }, [commentatorLine]);

  useEffect(() => {
    if (drawerOpen && drawerTab === 'chat') {
      setSeenLastChatId(lastChatMsgId);
      setChatToast(null);
    }
  }, [drawerOpen, drawerTab, lastChatMsgId]);

  // Auto-scroll chat list keyed off lastChatMsgId (works even past the 50-message sliding buffer!)
  useEffect(() => {
    if (drawerOpen && drawerTab === 'chat' && chatListRef.current) {
      chatListRef.current.scrollTop = chatListRef.current.scrollHeight;
    }
  }, [drawerOpen, drawerTab, lastChatMsgId]);

  // Pop a quick floating chat preview toast when a friend messages while the drawer is closed!
  useEffect(() => {
    const latest = room.chatMessages[room.chatMessages.length - 1];
    if (!latest || latest.id === lastSeenChatIdRef.current) return;
    lastSeenChatIdRef.current = latest.id;
    if (latest.guestId === room.viewerGuestId) return;
    if (drawerOpen && drawerTab === 'chat') return;

    setChatToast({
      id: latest.id,
      author: latest.name,
      text: latest.text,
    });
  }, [room.chatMessages, room.viewerGuestId, drawerOpen, drawerTab]);

  useEffect(() => {
    if (!chatToast) return;
    const t = window.setTimeout(() => setChatToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [chatToast]);

  const unreadChat = useMemo(
    () =>
      room.chatMessages.filter(
        (m) => m.id > seenLastChatId && m.guestId !== room.viewerGuestId,
      ).length,
    [room.chatMessages, seenLastChatId, room.viewerGuestId],
  );

  const bottomSeat: SeatIndex = room.viewerSeat ?? 0;
  const rightSeat = ((bottomSeat + 1) % 4) as SeatIndex;
  const topSeat = ((bottomSeat + 2) % 4) as SeatIndex;
  const leftSeat = ((bottomSeat + 3) % 4) as SeatIndex;

  const standings = useMemo(() => computeSeatStandings(room.seats), [room.seats]);
  const seatRanks = useMemo<Record<SeatIndex, RankOrdinal>>(
    () => ({
      0: standings.bySeat[0].rank,
      1: standings.bySeat[1].rank,
      2: standings.bySeat[2].rank,
      3: standings.bySeat[3].rank,
    }),
    [standings],
  );
  const viewerRank: RankOrdinal = standings.bySeat[bottomSeat].rank;

  const pushFloatCallout = (
    text: string,
    tone: 'gold' | 'crimson' | 'emerald' | 'chaos' = 'gold',
  ) => {
    const id = Date.now() + Math.random();
    setFloatCallouts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setFloatCallouts((prev) => prev.filter((c) => c.id !== id));
    }, 1750);
  };

  // Detect live Mario Kart standings climbs / drops & fire rank-change audio + perimeter toast!
  useEffect(() => {
    if (room.viewerSeat === null) return;
    const prev = prevViewerRankRef.current;
    prevViewerRankRef.current = viewerRank;
    if (prev === null || prev === viewerRank) return;
    const climbed = viewerRank < prev;
    soundEngine.playRankChange(climbed ? 'up' : 'down', viewerRank);
    if (viewerRank === 1 && standings.strictLeaderSeat === room.viewerSeat) {
      pushFloatCallout('Took 1st Place', 'gold');
    } else if (climbed) {
      pushFloatCallout(`Climbed to ${formatRankOrdinal(viewerRank)}`, 'emerald');
    } else {
      pushFloatCallout(`Dropped to ${formatRankOrdinal(viewerRank)}`, 'crimson');
    }
  }, [viewerRank, room.viewerSeat, standings.strictLeaderSeat]);

  // Pre-Match 執位 & 打骰 1.1s crisp intro ritual auto-dismiss (tap anywhere to skip immediately!)
  useEffect(() => {
    if (!introRitualOpen) return;
    const t = window.setTimeout(() => setIntroRitualOpen(false), 1100);
    return () => window.clearTimeout(t);
  }, [introRitualOpen]);

  // Keep --mj-topbar-h synced live on .mj-game-shell so drawers & popovers never drift on mobile or XL text scale.
  useEffect(() => {
    const shell = shellRef.current;
    const bar = topbarRef.current;
    if (!shell || !bar) return;
    const sync = () => {
      const h = Math.round(bar.getBoundingClientRect().height);
      if (h > 0) shell.style.setProperty('--mj-topbar-h', `${h}px`);
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(sync);
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);

  // Clear optimistic discard once server confirms turn moved past it (or after 2.6s timeout if a move dropped).
  useEffect(() => {
    if (!optimisticDiscard) return;
    const stillInHand = (room.hand?.players[bottomSeat]?.concealed ?? []).some(
      (t) => t.id === optimisticDiscard.tileId,
    );
    const elapsed = Date.now() - optimisticDiscard.startedAt;
    if (!stillInHand || elapsed > 2600) {
      setOptimisticDiscard(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setOptimisticDiscard((cur) => (cur?.tileId === optimisticDiscard.tileId ? null : cur));
    }, Math.max(120, 2600 - elapsed));
    return () => window.clearTimeout(timer);
  }, [room.hand?.version, room.hand?.players, bottomSeat, optimisticDiscard]);

  // Clear optimistic discard immediately if server rejects an action
  useEffect(() => {
    if (actionError) {
      setOptimisticDiscard(null);
    }
  }, [actionError]);

  // Non-blocking Round-Start Broadcast Ribbon announcing Hand # + active Table Bounty
  useEffect(() => {
    if (!hand || hand.phase === 'finished') return;
    if (roundRibbonHandRef.current === hand.handNumber) return;
    roundRibbonHandRef.current = hand.handNumber;
    if (hand.handNumber > 1) {
      soundEngine.playRoundStartGong();
    }
    const joker = room.tableJoker;
    setRoundRibbon({
      id: Date.now() + hand.handNumber,
      handNum: hand.handNumber,
      windZh: WIND_LABELS[hand.prevalentWind].zh,
      jokerLine: joker
        ? `Table Bounty · ${joker.title}: ${joker.desc} (+${joker.bonusPoints})`
        : null,
    });
    const t = window.setTimeout(() => setRoundRibbon(null), 2200);
    return () => window.clearTimeout(t);
  }, [hand?.handNumber, hand?.phase, hand?.prevalentWind, room.tableJoker]);

  // Mario Kart "FINAL LAP" warning at <= 16 tiles remaining (once per hand!)
  const isFinalLap = Boolean(
    hand && hand.wallRemaining <= 16 && hand.wallRemaining > 0 && hand.phase !== 'finished',
  );
  const isLastFour = Boolean(
    hand && hand.wallRemaining <= 4 && hand.wallRemaining > 0 && hand.phase !== 'finished',
  );
  useEffect(() => {
    if (!isFinalLap || !hand) return;
    if (finalLapShownHandRef.current === hand.handNumber) return;
    finalLapShownHandRef.current = hand.handNumber;
    soundEngine.playFinalLapFanfare();
    setFinalLapRibbon({ id: Date.now(), remaining: hand.wallRemaining });
    const t = window.setTimeout(() => setFinalLapRibbon(null), 2100);
    return () => window.clearTimeout(t);
  }, [isFinalLap, hand?.handNumber, hand?.wallRemaining]);

  const handleUseArcadeItem = (item: ArcadeItemDef) => {
    let targetSeat: SeatIndex | null = null;
    if (!item.selfBuff && item.id !== 'lightning_shrink') {
      const oppSeats = ([0, 1, 2, 3] as SeatIndex[]).filter((s) => s !== bottomSeat);
      if (item.autoLeaderTarget) {
        if (standings.strictLeaderSeat !== null && standings.strictLeaderSeat !== bottomSeat) {
          targetSeat = standings.strictLeaderSeat;
        } else {
          targetSeat = [...oppSeats].sort((a, b) => room.seats[b].score - room.seats[a].score)[0] ?? topSeat;
        }
      } else {
        targetSeat = [...oppSeats].sort((a, b) => room.seats[b].score - room.seats[a].score)[0] ?? topSeat;
      }
    }
    if (externalChaosActionRef.current) {
      externalChaosActionRef.current(item.chaosKind, targetSeat);
    } else {
      onSendChaos?.(item.chaosKind, targetSeat);
    }
    pushFloatCallout(
      `${item.chinese} · ${item.name}`,
      item.rarity === 'jackpot' ? 'gold' : 'chaos',
    );
  };

  const myHandView = hand ? hand.players[bottomSeat] : null;
  const myTiles = myHandView?.concealed ?? EMPTY_TILES;

  useEffect(() => {
    if (selectedTileId !== null && !myTiles.some((t) => t.id === selectedTileId)) {
      setSelectedTileId(null);
    }
  }, [myTiles, selectedTileId]);

  // Broadcast live diegetic tile-hover slot index (0..13) — never reveals tile face!
  const lastHoverSentAtRef = useRef<number>(0);
  useEffect(() => {
    if (!onSendPresence || room.viewerSeat === null || !hand || hand.phase === 'finished') return;
    const activeId = hoveredTileId ?? selectedTileId;
    const slotIdx = activeId !== null ? myTiles.findIndex((t) => t.id === activeId) : -1;
    const now = Date.now();
    if (slotIdx >= 0) {
      if (now - lastHoverSentAtRef.current < 90) return;
      lastHoverSentAtRef.current = now;
      sentPickingPresenceRef.current = true;
      onSendPresence({ activity: 'picking_tile', hoverSlot: slotIdx });
    } else if (sentPickingPresenceRef.current) {
      sentPickingPresenceRef.current = false;
      onSendPresence({ activity: 'idle', hoverSlot: null });
    }
  }, [hoveredTileId, selectedTileId, myTiles, hand?.phase, room.viewerSeat, onSendPresence]);

  // Scan EVERY new history entry (not just the last one!) so KONG banners aren't skipped by immediate replacement draws!
  useEffect(() => {
    if (!hand || hand.history.length === 0) return;
    if (lastHandNumRef.current !== hand.handNumber) {
      lastHandNumRef.current = hand.handNumber;
      lastHistoryIdRef.current = 0;
    }
    const latestId = hand.history[hand.history.length - 1]!.id;
    if (latestId === lastHistoryIdRef.current) return;

    const prevId = lastHistoryIdRef.current;
    lastHistoryIdRef.current = latestId;
    if (prevId === 0) return;

    const newEntries = hand.history.filter((h) => h.id > prevId);
    const isRiichi = room.rulesetId === 'riichi';

    for (const entry of newEntries) {
      const actorName = entry.seat !== null ? room.seats[entry.seat].name : '';
      if (entry.kind === 'discard') {
        if (entry.seat !== room.viewerSeat && theme.perspective !== 'webgl-3d') {
          soundEngine.playDiscard();
        }
      } else if (entry.kind === 'riichi') {
        if (entry.seat !== room.viewerSeat) {
          soundEngine.playRiichi();
        }
        soundEngine.speakCallout('riichi');
        setDopamineFlash('crimson');
        window.setTimeout(() => setDopamineFlash((cur) => (cur === 'crimson' ? null : cur)), 480);
        setCallBanner({
          id: entry.id,
          zh: '立直',
          en: 'RIICHI',
          actor: actorName,
          tone: 'kong',
          tileKind: entry.tileKind,
        });
        const q = COMMENTATOR_QUIPS.riichi[entry.id % COMMENTATOR_QUIPS.riichi.length]!;
        setCommentatorLine({ id: entry.id, text: q });
      } else if (entry.kind === 'bonus') {
        if (entry.animalKind) {
          const isBite = entry.text.includes('Bite');
          if (isBite) soundEngine.playClaim();
          else soundEngine.playSelect();
          setCallBanner({
            id: entry.id,
            zh: isBite ? '咬!' : '動物',
            en: isBite ? 'ANIMAL BITE!' : 'ANIMAL',
            actor: actorName,
            tone: 'bonus',
            bonusKind: entry.animalKind,
          });
        } else if (entry.flowerKind) {
          soundEngine.playSelect();
          setCallBanner({
            id: entry.id,
            zh: '補花',
            en: 'FLOWER',
            actor: actorName,
            tone: 'bonus',
            bonusKind: entry.flowerKind,
          });
        }
      } else if (entry.kind === 'draw') {
        if (entry.seat === room.viewerSeat) {
          soundEngine.playDraw();
          // Mario Kart rubber-band charge: +2 pips in 3rd/4th place, +1 pip in 1st/2nd!
          setItemCharge((c) => Math.min(3, c + (viewerRank >= 3 ? 2 : 1)));
        }
      } else if (entry.kind === 'chow' || entry.kind === 'pong' || entry.kind === 'kong') {
        soundEngine.playClaim();
        soundEngine.speakCallout(entry.kind);
        if (entry.kind === 'kong') {
          setDopamineFlash('crimson');
          window.setTimeout(() => setDopamineFlash((cur) => (cur === 'crimson' ? null : cur)), 450);
        }
        if (entry.seat === room.viewerSeat) {
          setItemCharge((c) => Math.min(3, c + 1));
        }
        const map = {
          chow: { zh: isRiichi ? 'チー' : '上', en: isRiichi ? 'CHI' : 'CHOW', tone: 'claim' as const },
          pong: { zh: isRiichi ? 'ポン' : '碰', en: isRiichi ? 'PON' : 'PONG', tone: 'claim' as const },
          kong: { zh: isRiichi ? 'カン' : '槓', en: isRiichi ? 'KAN' : 'KONG', tone: 'kong' as const },
        }[entry.kind];
        const actorLastMeldTile =
          entry.seat !== null
            ? hand.players[entry.seat]?.melds[hand.players[entry.seat]!.melds.length - 1]?.tiles[0]?.kind
            : undefined;
        setCallBanner({
          id: entry.id,
          zh: map.zh,
          en: map.en,
          actor: actorName,
          tone: map.tone,
          tileKind: entry.tileKind ?? actorLastMeldTile ?? hand.lastDiscard?.tile.kind,
        });
        if (themeId === 'vr-chaos' && (entry.kind === 'kong' || entry.id % 2 === 0)) {
          const list = COMMENTATOR_QUIPS[entry.kind];
          setCommentatorLine({ id: entry.id, text: list[entry.id % list.length]! });
        }
      } else if (entry.kind === 'win') {
        soundEngine.playWin();
        soundEngine.speakCallout('win');
        setCallBanner({
          id: entry.id,
          zh: isRiichi ? '和了' : '食糊',
          en: 'MAHJONG',
          actor: actorName,
          tone: 'win',
          tileKind: entry.tileKind ?? (hand.result?.type === 'win' ? hand.result.winningTile.kind : undefined),
        });
        const q = COMMENTATOR_QUIPS.win[entry.id % COMMENTATOR_QUIPS.win.length]!;
        setCommentatorLine({ id: entry.id, text: q });
      }
    }
  }, [hand, room.seats, room.viewerSeat, room.rulesetId]);

  useEffect(() => {
    if (!callBanner) return;
    const timer = window.setTimeout(() => setCallBanner(null), 1350);
    return () => window.clearTimeout(timer);
  }, [callBanner]);

  const legalActions = hand?.legalActions ?? EMPTY_LEGAL_ACTIONS;

  const categorizedLegal = useMemo(() => {
    const canDiscard = legalActions.some((o) => o.action.type === 'discard');
    const winOption = legalActions.find(
      (o) => o.action.type === 'win_tsumo' || o.action.type === 'win_ron',
    );
    const riichiOptions = legalActions.filter((o) => o.action.type === 'riichi');
    const kongOptions = legalActions.filter(
      (o) =>
        o.action.type === 'kong_exposed' ||
        o.action.type === 'kong_concealed' ||
        o.action.type === 'kong_added',
    );
    const pongOption = legalActions.find((o) => o.action.type === 'pong');
    const chowOptions = legalActions.filter((o) => o.action.type === 'chow');
    const passOption = legalActions.find((o) => o.action.type === 'pass');
    return { canDiscard, winOption, riichiOptions, kongOptions, pongOption, chowOptions, passOption };
  }, [legalActions]);

  // Clear Riichi arming whenever turn moves or Riichi is no longer legal
  useEffect(() => {
    if (categorizedLegal.riichiOptions.length === 0 && riichiArmed) {
      setRiichiArmed(false);
    }
  }, [categorizedLegal.riichiOptions.length, riichiArmed]);

  const riichiAllowedTileIds = useMemo(() => {
    if (!riichiArmed || categorizedLegal.riichiOptions.length === 0) return null;
    const set = new Set<number>();
    for (const opt of categorizedLegal.riichiOptions) {
      if (opt.action.type === 'riichi') set.add(opt.action.tileId);
    }
    return set;
  }, [riichiArmed, categorizedLegal.riichiOptions]);

  // PB ORAMA 108 BAB XIII.7: Wildcard Jokers cannot be discarded (unless hand is 100% Jokers)
  const illegalDiscardTileIds = useMemo(() => {
    if (!categorizedLegal.canDiscard || !hand?.jokerTileKind || room.rulesetId !== 'orama-18') {
      return null;
    }
    const legalDiscardIds = new Set<number>();
    for (const opt of legalActions) {
      if (opt.action.type === 'discard') legalDiscardIds.add(opt.action.tileId);
    }
    const blocked = new Set<number>();
    for (const t of myTiles) {
      if (!legalDiscardIds.has(t.id)) blocked.add(t.id);
    }
    return blocked.size > 0 ? blocked : null;
  }, [categorizedLegal.canDiscard, hand?.jokerTileKind, legalActions, myTiles, room.rulesetId]);

  const selectedTile = useMemo(
    () => myTiles.find((t) => t.id === selectedTileId) ?? null,
    [myTiles, selectedTileId],
  );

  const previewTile = useMemo(() => {
    if (selectedTile) return selectedTile;
    if (hoveredTileId !== null) return myTiles.find((t) => t.id === hoveredTileId) ?? null;
    if (hovered3dKind !== null) return myTiles.find((t) => t.kind === hovered3dKind) ?? null;
    return null;
  }, [selectedTile, hoveredTileId, hovered3dKind, myTiles]);

  // Count publicly visible tiles + viewer's own tiles (skipping claimed discards so they are NEVER double-counted!)
  const visibleTileCounts = useMemo(() => {
    const map = new Map<TileKind, number>();
    if (!hand) return map;
    const add = (k: TileKind) => map.set(k, (map.get(k) ?? 0) + 1);
    for (const t of myTiles) add(t.kind);
    for (const k of hand.doraIndicators) add(k);
    if (hand.jokerIndicator) add(hand.jokerIndicator);
    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      const p = hand.players[s];
      for (const d of p.discards) {
        if (d.claimedBy !== null) continue;
        add(d.tile.kind);
      }
      for (const m of p.melds) {
        // Concealed kongs reveal 2 face-up tiles on the table (all 4 copies publicly known)
        for (const t of m.tiles) add(t.kind);
      }
    }
    return map;
  }, [hand, myTiles]);

  // Active tile kind to highlight across 3D/2D discards & melds (wait chip OR hovered/selected rack/3D tile = Instant Dead-Tile Highlighting!)
  const activeHighlightKind: TileKind | null =
    highlightedWaitKind ?? previewTile?.kind ?? hovered3dKind ?? null;

  // Active Riichi Dora tile kinds for subtle Dora pips on tiles in hand
  const doraKinds = useMemo(() => {
    if (!hand || room.rulesetId !== 'riichi' || hand.doraIndicators.length === 0) return null;
    return new Set(hand.doraIndicators.map((ind) => getNextDoraKind(ind)));
  }, [hand, room.rulesetId]);

  // Zero-cost local Hand Advisor (lazy-loaded ONLY when enabled; locked off during Ranked Parlor Stakes!)
  const coachLockedByRanked = (room.integrityMode ?? 'parlor_stakes') === 'parlor_stakes';
  const [coachFn, setCoachFn] = useState<typeof analyzeHandForCoach | null>(null);
  useEffect(() => {
    if (coachLockedByRanked || coachMode === 'off' || coachFn) return;
    let cancelled = false;
    void import('@mahjongnow/engine/coach')
      .then((m) => {
        if (!cancelled) setCoachFn(() => m.analyzeHandForCoach);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [coachLockedByRanked, coachMode, coachFn]);

  const coachSuggestion = useMemo(() => {
    if (
      coachLockedByRanked ||
      coachMode === 'off' ||
      !coachFn ||
      !hand ||
      room.viewerSeat === null ||
      hand.phase === 'finished'
    ) {
      return null;
    }
    return coachFn(hand, room.viewerSeat, coachMode);
  }, [coachLockedByRanked, coachMode, coachFn, hand, room.viewerSeat]);

  // Cache tenpai calculations per (hand.version, previewTileKind) so sweeping the mouse across 14 tiles
  // never recalculates getWaitingTiles + evaluateWinningHand redundantly on potato CPUs!
  const tenpaiCacheRef = useRef<{
    versionKey: string;
    entries: Map<
      string,
      { mode: 'none' | 'ready' | 'preview'; items: { kind: TileKind; validRon: boolean; validTsumo: boolean }[] }
    >;
  }>({ versionKey: '', entries: new Map() });
  const previewTileKind = previewTile?.kind ?? null;
  const previewTileIdForTenpai = previewTile?.id ?? null;

  // Yaku & Min-Fan Aware Tenpai / Ready-hand waiting tiles helper (flags No-Yaku / <Min Fan waits in amber!)
  const tenpaiWaits = useMemo(() => {
    if (!hand || !myHandView || room.viewerSeat === null || !showWaitHints) {
      return {
        mode: 'none' as const,
        items: [] as { kind: TileKind; validRon: boolean; validTsumo: boolean }[],
      };
    }
    const versionKey = `${hand.handNumber}:${hand.version}:${room.viewerSeat}:${myTiles.length}:${myHandView.melds.length}:${myHandView.isRiichi ? 1 : 0}`;
    if (tenpaiCacheRef.current.versionKey !== versionKey) {
      tenpaiCacheRef.current = { versionKey, entries: new Map() };
    }
    const cacheKey = previewTileKind ?? '__ready__';
    const cached = tenpaiCacheRef.current.entries.get(cacheKey);
    if (cached) return cached;

    const meldsCount = myHandView.melds.length;
    const requiredMelds = room.rulesetId === 'tw-16' ? 5 : 4;
    const expectedReadyCount = (requiredMelds - meldsCount) * 3 + 1;
    const seatWind = SEAT_WINDS[room.viewerSeat];

    const annotate = (baseTiles: typeof myTiles, waits: TileKind[]) =>
      waits.map((k) => {
        const testTiles = [...baseTiles, { id: -999, kind: k }];
        const ronEval = evaluateWinningHand({
          rulesetId: room.rulesetId,
          concealed: testTiles,
          melds: myHandView.melds,
          winningTile: { id: -999, kind: k },
          winningTileInConcealed: true,
          winMethod: 'ron',
          isReplacementDraw: false,
          isLastTile: false,
          seatWind,
          prevalentWind: hand.prevalentWind,
          isRiichi: myHandView.isRiichi,
          doraIndicators: hand.doraIndicators,
          bonusTiles: myHandView.bonusTiles,
          flowers: myHandView.flowers,
          jokerTileKind: hand.jokerTileKind ?? null,
          oramaLevel: hand.oramaLevel ?? room.oramaLevel,
        });
        const tsumoEval = evaluateWinningHand({
          rulesetId: room.rulesetId,
          concealed: testTiles,
          melds: myHandView.melds,
          winningTile: { id: -999, kind: k },
          winningTileInConcealed: true,
          winMethod: 'tsumo',
          isReplacementDraw: false,
          isLastTile: false,
          seatWind,
          prevalentWind: hand.prevalentWind,
          isRiichi: myHandView.isRiichi,
          doraIndicators: hand.doraIndicators,
          bonusTiles: myHandView.bonusTiles,
          flowers: myHandView.flowers,
          jokerTileKind: hand.jokerTileKind ?? null,
          oramaLevel: hand.oramaLevel ?? room.oramaLevel,
        });
        return {
          kind: k,
          validRon: ronEval !== null,
          validTsumo: tsumoEval !== null,
        };
      });

    let result: {
      mode: 'none' | 'ready' | 'preview';
      items: { kind: TileKind; validRon: boolean; validTsumo: boolean }[];
    } = { mode: 'none', items: [] };

    if (myTiles.length === expectedReadyCount) {
      const waits = getWaitingTiles(
        myTiles,
        meldsCount,
        room.rulesetId,
        myHandView.melds,
        hand.jokerTileKind ?? null,
      );
      if (waits.length > 0) {
        result = { mode: 'ready', items: annotate(myTiles, waits) };
      }
    } else if (previewTileKind && previewTileIdForTenpai !== null && myTiles.length === expectedReadyCount + 1) {
      const remaining = myTiles.filter((t) => t.id !== previewTileIdForTenpai);
      const waits = getWaitingTiles(
        remaining,
        meldsCount,
        room.rulesetId,
        myHandView.melds,
        hand.jokerTileKind ?? null,
      );
      if (waits.length > 0) {
        result = { mode: 'preview', items: annotate(remaining, waits) };
      }
    }

    tenpaiCacheRef.current.entries.set(cacheKey, result);
    return result;
  }, [
    hand,
    myHandView,
    myTiles,
    room.viewerSeat,
    room.rulesetId,
    room.oramaLevel,
    previewTileKind,
    previewTileIdForTenpai,
    showWaitHints,
  ]);

  // Guaranteed-safe (Genbutsu) tiles in hand when any opponent is in Riichi!
  const safeTileKinds = useMemo(() => {
    if (!hand || room.rulesetId !== 'riichi' || room.viewerSeat === null) return null;
    const riichiOpps = ([0, 1, 2, 3] as SeatIndex[]).filter(
      (s) => s !== room.viewerSeat && hand.players[s].isRiichi,
    );
    if (riichiOpps.length === 0) return null;

    let intersection: Set<TileKind> | null = null;
    for (const opp of riichiOpps) {
      const safe = new Set<TileKind>();
      for (const d of hand.players[opp].discards) safe.add(d.tile.kind);
      // Also any tile discarded globally AFTER this opponent's Riichi declaration is Genbutsu!
      const riichiDisc = hand.players[opp].discards.find((d) => d.isRiichiDeclaration);
      if (riichiDisc) {
        for (const s of [0, 1, 2, 3] as SeatIndex[]) {
          for (const d of hand.players[s].discards) {
            if (d.turnNumber >= riichiDisc.turnNumber) safe.add(d.tile.kind);
          }
        }
      }
      if (intersection === null) {
        intersection = safe;
      } else {
        const next = new Set<TileKind>();
        for (const k of intersection) {
          if (safe.has(k)) next.add(k);
        }
        intersection = next;
      }
    }
    return intersection && intersection.size > 0 ? intersection : null;
  }, [hand, room.rulesetId, room.viewerSeat]);

  // Pro Table Automations: Auto-Win, No-Call (Auto-Pass), and Auto-Riichi Drawn Discard!
  // Stamp lastAutoActionKeyRef INSIDE the timer so canceled effects never permanently suppress firing!
  useEffect(() => {
    if (!hand || hand.phase === 'finished' || room.viewerSeat === null) return;
    const actionKey = `${hand.handNumber}:${hand.version}:${hand.phase}`;
    if (lastAutoActionKeyRef.current === actionKey) return;

    if (autoWin && categorizedLegal.winOption) {
      const winAction = categorizedLegal.winOption.action;
      const t = window.setTimeout(() => {
        if (lastAutoActionKeyRef.current === actionKey) return;
        lastAutoActionKeyRef.current = actionKey;
        void onAction(winAction);
      }, 180);
      return () => window.clearTimeout(t);
    }

    if (
      autoPassClaims &&
      hand.phase === 'claim' &&
      hand.pendingClaim?.canViewerAct &&
      !categorizedLegal.winOption &&
      categorizedLegal.passOption
    ) {
      const passAction = categorizedLegal.passOption.action;
      const t = window.setTimeout(() => {
        if (lastAutoActionKeyRef.current === actionKey) return;
        lastAutoActionKeyRef.current = actionKey;
        void onAction(passAction);
      }, 150);
      return () => window.clearTimeout(t);
    }

    if (
      autoRiichiDiscard &&
      myHandView?.isRiichi &&
      hand.phase === 'discard' &&
      hand.activeSeat === room.viewerSeat &&
      !categorizedLegal.winOption &&
      categorizedLegal.kongOptions.length === 0
    ) {
      const drawnId = myHandView.drawnTileId ?? myTiles[myTiles.length - 1]?.id ?? null;
      if (drawnId !== null) {
        const t = window.setTimeout(() => {
          if (lastAutoActionKeyRef.current === actionKey) return;
          lastAutoActionKeyRef.current = actionKey;
          soundEngine.playDiscard();
          void onAction({ type: 'discard', tileId: drawnId });
        }, 360);
        return () => window.clearTimeout(t);
      }
    }
  }, [
    hand,
    room.viewerSeat,
    autoWin,
    autoPassClaims,
    autoRiichiDiscard,
    categorizedLegal,
    myHandView,
    myTiles,
    onAction,
  ]);

  const isMyTurn = Boolean(hand && hand.phase === 'discard' && hand.activeSeat === room.viewerSeat);
  const isRiichiLocked = Boolean(myHandView?.isRiichi);
  const lockedTileId =
    isRiichiLocked && isMyTurn
      ? (myHandView?.drawnTileId ?? myTiles[myTiles.length - 1]?.id ?? null)
      : null;

  const handleDiscardOrRiichi = useCallback((tileId: number) => {
    setSelectedTileId(null);
    setHovered3dKind(null);
    setPreDiscardTileId(null);
    const tileObj = myTiles.find((t) => t.id === tileId);
    if (riichiArmed && riichiAllowedTileIds?.has(tileId)) {
      setRiichiArmed(false);
      if (tileObj && theme.perspective === 'webgl-3d') {
        setOptimisticDiscard({ tileId, kind: tileObj.kind, startedAt: Date.now() });
      }
      soundEngine.playRiichi();
      void onAction({ type: 'riichi', tileId });
      return;
    }
    if (tileObj && theme.perspective === 'webgl-3d') {
      // Frame-0 optimistic launch — 3D table plays spatial ceramic clack on exact impact frame (rawT=0.82)!
      setOptimisticDiscard({ tileId, kind: tileObj.kind, startedAt: Date.now() });
      soundEngine.playSelect();
    } else {
      soundEngine.playDiscard();
    }
    void onAction({ type: 'discard', tileId });
  }, [myTiles, riichiArmed, riichiAllowedTileIds, theme.perspective, onAction]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      // Suppress global gameplay hotkeys (especially Escape -> Pass!) whenever ANY visible modal/dialog or popover is open!
      if (
        mobileMenuOpen ||
        autoPopoverOpen ||
        document.querySelector('[role="dialog"]:not([aria-hidden="true"]):not(.is-hidden-keep-audio)')
      ) {
        return;
      }

      if (celebratingHandNum !== null && (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape')) {
        e.preventDefault();
        setCelebratingHandNum(null);
        return;
      }

      const key = e.key.toLowerCase();
      // While walking in 360° VR Parlor Freeroam, WASD / Escape / Arrows belong to movement — never hijack W for Win or Escape for Pass!
      if (document.body.dataset.mjFreeroam === '1') {
        if (
          key === 'w' ||
          key === 'a' ||
          key === 's' ||
          key === 'd' ||
          key === 'escape' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight'
        ) {
          return;
        }
      }

      // Keyboard hand navigation when it's your turn to discard: ArrowLeft/ArrowRight cycle discardable tiles, Enter discards!
      if (
        categorizedLegal.canDiscard &&
        document.body.dataset.mjFreeroam !== '1' &&
        !e.shiftKey &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Enter')
      ) {
        const drawnId = myHandView?.drawnTileId ?? null;
        const drawnTile = drawnId !== null ? myTiles.find((t) => t.id === drawnId) ?? null : null;
        const orderedMyTiles = drawnTile
          ? [...myTiles.filter((t) => t.id !== drawnTile.id), drawnTile]
          : myTiles;
        const discardable = orderedMyTiles.filter((t) => {
          if (optimisticDiscard?.tileId === t.id) return false;
          if (riichiAllowedTileIds && !riichiAllowedTileIds.has(t.id)) return false;
          if (lockedTileId !== null && t.id !== lockedTileId) return false;
          if (illegalDiscardTileIds && illegalDiscardTileIds.has(t.id)) return false;
          return true;
        });

        if (discardable.length > 0) {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            const curIdx =
              selectedTileId !== null
                ? discardable.findIndex((t) => t.id === selectedTileId)
                : -1;
            const nextIdx =
              curIdx < 0
                ? e.key === 'ArrowRight'
                  ? 0
                  : discardable.length - 1
                : (curIdx + (e.key === 'ArrowRight' ? 1 : -1) + discardable.length) %
                  discardable.length;
            const nextTile = discardable[nextIdx];
            if (nextTile) {
              soundEngine.playSelect();
              setSelectedTileId(nextTile.id);
            }
            return;
          }
          if (
            e.key === 'Enter' &&
            (!target ||
              (target.tagName !== 'BUTTON' &&
                target.tagName !== 'A' &&
                target.tagName !== 'SELECT'))
          ) {
            e.preventDefault();
            const selValid =
              selectedTileId !== null && discardable.some((t) => t.id === selectedTileId);
            if (selValid && selectedTileId !== null) {
              handleDiscardOrRiichi(selectedTileId);
            } else {
              const targetTile =
                (drawnTile && discardable.find((t) => t.id === drawnTile.id)) ??
                discardable[discardable.length - 1];
              if (targetTile) {
                setSelectedTileId(targetTile.id);
                handleDiscardOrRiichi(targetTile.id);
              }
            }
            return;
          }
        }
      }

      if (key === 't') {
        e.preventDefault();
        toggleTheme();
        return;
      }
      if (e.shiftKey && key === 'm' && onToggleVoiceMute) {
        e.preventDefault();
        onToggleVoiceMute();
        return;
      }
      if (!e.shiftKey && key === 'm') {
        e.preventDefault();
        updatePrefs({ soundEnabled: !prefs.soundEnabled });
        return;
      }
      if (key === ',') {
        e.preventDefault();
        onOpenSettings();
        return;
      }
      if (key === '+' || key === '=') {
        e.preventDefault();
        updatePrefs({ tableZoom: clampTableZoom(prefs.tableZoom + 0.1) });
        return;
      }
      if (key === '-' || key === '_') {
        e.preventDefault();
        updatePrefs({ tableZoom: clampTableZoom(prefs.tableZoom - 0.1) });
        return;
      }
      if (key === '0') {
        e.preventDefault();
        updatePrefs({ tableZoom: 1 });
        return;
      }
      if (key === 'r' && categorizedLegal.riichiOptions.length > 0) {
        e.preventDefault();
        setRiichiArmed((prev) => !prev);
        soundEngine.playSelect();
        return;
      }
      if (key === 'w' && categorizedLegal.winOption) {
        e.preventDefault();
        void onAction(categorizedLegal.winOption.action);
        return;
      }
      if (key === 'k' && categorizedLegal.kongOptions[0]) {
        e.preventDefault();
        void onAction(categorizedLegal.kongOptions[0].action);
        return;
      }
      if (key === 'p' && categorizedLegal.pongOption) {
        e.preventDefault();
        void onAction(categorizedLegal.pongOption.action);
        return;
      }
      if (key === 'c' && categorizedLegal.chowOptions[0]) {
        e.preventDefault();
        void onAction(categorizedLegal.chowOptions[0].action);
        return;
      }
      if ((key === 'x' || key === 'escape') && riichiArmed) {
        e.preventDefault();
        setRiichiArmed(false);
        return;
      }
      if ((key === 'x' || key === 'escape') && categorizedLegal.passOption) {
        e.preventDefault();
        void onAction(categorizedLegal.passOption.action);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    categorizedLegal,
    celebratingHandNum,
    handleDiscardOrRiichi,
    illegalDiscardTileIds,
    lockedTileId,
    myHandView?.drawnTileId,
    myTiles,
    onAction,
    onOpenSettings,
    optimisticDiscard?.tileId,
    mobileMenuOpen,
    autoPopoverOpen,
    onToggleVoiceMute,
    prefs.soundEnabled,
    prefs.tableZoom,
    riichiAllowedTileIds,
    riichiArmed,
    selectedTileId,
    toggleTheme,
    updatePrefs,
  ]);

  // Lichess-style Pre-Discard execution: fires instantaneously on turn flip unless Win/Kong/Riichi interrupts!
  useEffect(() => {
    if (
      !hand ||
      preDiscardTileId === null ||
      hand.phase !== 'discard' ||
      hand.activeSeat !== room.viewerSeat
    ) {
      return;
    }
    const hasInterrupt =
      Boolean(categorizedLegal.winOption) ||
      categorizedLegal.kongOptions.length > 0 ||
      categorizedLegal.riichiOptions.length > 0;
    if (hasInterrupt) {
      setPreDiscardTileId(null);
      return;
    }
    const targetTile = myTiles.find((t) => t.id === preDiscardTileId);
    setPreDiscardTileId(null);
    if (!targetTile) return;
    // Safety guard: never fire an illegal pre-discard (e.g. Riichi locked tile or ORAMA protected Joker!)
    const isLegalPreDiscard = legalActions.some(
      (opt) => opt.action.type === 'discard' && opt.action.tileId === targetTile.id,
    );
    if (!isLegalPreDiscard) return;
    if (theme.perspective === 'webgl-3d') {
      setOptimisticDiscard({ tileId: targetTile.id, kind: targetTile.kind, startedAt: Date.now() });
      soundEngine.playSelect();
    } else {
      soundEngine.playDiscard();
    }
    void onAction({ type: 'discard', tileId: targetTile.id });
  }, [
    hand,
    preDiscardTileId,
    room.viewerSeat,
    categorizedLegal.winOption,
    categorizedLegal.kongOptions.length,
    categorizedLegal.riichiOptions.length,
    legalActions,
    myTiles,
    theme.perspective,
    onAction,
  ]);

  // Clear pre-discard if the queued tile leaves hand (e.g. via claim)
  useEffect(() => {
    if (preDiscardTileId !== null && !myTiles.some((t) => t.id === preDiscardTileId)) {
      setPreDiscardTileId(null);
    }
  }, [preDiscardTileId, myTiles]);

  const togglePreDiscard = useCallback((tileId: number) => {
    soundEngine.playSelect();
    setPreDiscardTileId(prev => prev === tileId ? null : tileId);
  }, []);

  const handleRequestDiceRoll = useCallback(() => {
    if (onThrowDice) {
      setDrawerOpen(false);
      setMobileMenuOpen(false);
      setDiceDrawerOpen((v) => !v);
    }
  }, [onThrowDice]);

  const handleEnterChaos = useCallback(() => {
    setThemeId('vr-chaos');
    soundEngine.playSlap();
  }, [setThemeId]);

  const handleExitChaos = useCallback(() => {
    setThemeId('table-3d');
  }, [setThemeId]);

  // Transient WebGL fallback: never overwrite the player's saved 3D theme in localStorage!
  const handleFallbackToClub = useCallback(() => {
    setThemeId('club', { persist: false });
  }, [setThemeId]);

  const triggerTopbarMedia = useCallback((kind: 'music' | 'watch' | 'cam') => {
    setMobileMenuOpen(false);
    setDrawerOpen(false);
    setDiceDrawerOpen(false);
    const btn = topbarRef.current?.querySelector<HTMLButtonElement>(`[data-media-trigger="${kind}"]`);
    btn?.click();
  }, []);

  const handleConsumeItemCharge = useCallback(() => setItemCharge(0), []);

  const showTableJokerPill = Boolean(
    hand &&
      room.tableJoker &&
      themeId === 'vr-chaos' &&
      hand.phase !== 'finished' &&
      !hand.pendingClaim?.canViewerAct &&
      !(hand.phase === 'discard' && hand.activeSeat === room.viewerSeat),
  );
  const memoItemBoxNode = useMemo(() => {
    if (!hand || themeId !== 'vr-chaos' || room.viewerSeat === null) return null;
    return (
      <ArcadeItemBox
        chargeCount={itemCharge}
        maxCharges={3}
        viewerRank={viewerRank}
        enabled={hand.phase !== 'finished'}
        onUseItem={handleUseArcadeItem}
        onConsumeCharge={handleConsumeItemCharge}
      />
    );
  }, [hand?.phase, themeId, room.viewerSeat, itemCharge, viewerRank, handleUseArcadeItem, handleConsumeItemCharge]);

  const loanOfferActive =
    Boolean(room.loanSharkOffer) &&
    !room.loanSharkOffer!.accepted &&
    room.loanSharkOffer!.targetSeat === room.viewerSeat &&
    dismissedLoanId !== room.loanSharkOffer!.id &&
    Date.now() <= room.loanSharkOffer!.expiresAt &&
    loanExpiredTick >= 0;

  const memoRightColumnExtra = useMemo(() => {
    if (!hand || (!showTableJokerPill && !(loanOfferActive && room.loanSharkOffer))) return null;
    return (
      <>
        {showTableJokerPill && room.tableJoker && (
          <div
            className="mj-joker-mini-pill"
            title={`Hand #${hand.handNumber} Table Bounty: ${room.tableJoker.title} — ${room.tableJoker.desc} (+${room.tableJoker.bonusPoints})`}
          >
            <HankoStamp char="賞" tone="brass" size={20} />
            <span className="mj-joker-mini-pill__text">
              <strong>{room.tableJoker.title}</strong>
              <small className="mj-tabular">+{room.tableJoker.bonusPoints}</small>
            </span>
          </div>
        )}
        {loanOfferActive && room.loanSharkOffer ? (
          <div className="mj-loanshark-toast" role="alert">
            <div className="mj-loanshark-toast__body">
              <strong>Boss Ah Fatt · House Credit</strong>
              <span>
                Take <strong>+{room.loanSharkOffer.amount} pts</strong> credit
                (wears the Lucky Metal Pot).
              </span>
            </div>
            <div className="mj-loanshark-toast__actions">
              <button
                type="button"
                className="mj-btn mj-btn--primary mj-btn--sm"
                onClick={() => {
                  soundEngine.playLuckyCatBell();
                  onAcceptLoanShark?.();
                }}
              >
                Take +{room.loanSharkOffer.amount}
              </button>
              <button
                type="button"
                className="mj-icon-btn"
                aria-label="Decline loan offer"
                onClick={() => setDismissedLoanId(room.loanSharkOffer?.id ?? null)}
              >
                <X size={14} />
              </button>
            </div>
          </div>
        ) : null}
      </>
    );
  }, [hand?.handNumber, showTableJokerPill, room.tableJoker, loanOfferActive, room.loanSharkOffer, onAcceptLoanShark]);

  if (!hand) return null;

  const isClaimWindowForMe = Boolean(hand.pendingClaim?.canViewerAct);
  const canControlDice =
    room.stakeTier === 'street' || (room.integrityMode ?? 'parlor_stakes') === 'backroom_chaos';
  const activeParticipant = room.seats[hand.activeSeat];

  const handleCopyInvite = async () => {
    const url = `${window.location.origin}${room.invitePath}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // ignore
    }
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 1800);
  };

  const renderSeatZone = (seatIdx: SeatIndex, position: 'top' | 'left' | 'right' | 'bottom') => {
    const participant = room.seats[seatIdx];
    const pHand = hand.players[seatIdx];
    const wind = WIND_LABELS[SEAT_WINDS[seatIdx]];
    const isActive = hand.phase === 'discard' && hand.activeSeat === seatIdx;
    const isDealer = hand.dealerSeat === seatIdx;
    const isMe = seatIdx === room.viewerSeat;
    const lastDiscId =
      hand.lastDiscard && hand.lastDiscard.seat === seatIdx ? hand.lastDiscard.tile.id : null;

    const voicePeer = participant.guestId
      ? room.voiceParticipants.find((v) => v.guestId === participant.guestId)
      : undefined;
    const isSpeaking = Boolean(participant.guestId && speakingGuestIds?.has(participant.guestId));
    const reactionKey =
      participant.guestId ?? (participant.personaId ? `bot:${participant.personaId}` : null);
    const reaction = reactionKey ? seatReactions?.[reactionKey] : undefined;
    const videoStream = participant.guestId ? videoStreamsByGuestId?.[participant.guestId] : undefined;

    const plateEl = (
      <div className={`mj-seat-plate ${isSpeaking ? 'is-speaking' : ''}`}>
        {videoStream && (
          <AvatarVideoBubble
            stream={videoStream}
            name={participant.name}
            isSelf={isMe}
            isSpeaking={isSpeaking}
            isMuted={Boolean(voicePeer?.muted)}
            position={position}
          />
        )}
        {reaction && (
          <div key={reaction.id} className="mj-reaction-bubble" aria-live="polite">
            <span>{reaction.emoji}</span>
            {reaction.label && <strong>{reaction.label}</strong>}
          </div>
        )}
        <span className={`mj-wind-medallion ${isActive ? 'is-lit' : ''}`} title={`${wind.en} Wind`}>
          {wind.zh}
          <span
            className={`mj-rank-pill is-rank-${seatRanks[seatIdx]}`}
            aria-label={`Rank ${formatRankOrdinal(seatRanks[seatIdx])}`}
          >
            {formatRankOrdinal(seatRanks[seatIdx])}
          </span>
        </span>
        <div className="mj-seat-plate__info">
          <div className="mj-seat-plate__name-row">
            <span className="mj-seat-plate__name">
              {participant.name}
              {isMe && <span className="mj-pill-you">YOU</span>}
              {participant.kind === 'bot' && (
                <span className="mj-pill-bot">
                  <Bot size={10} /> BOT
                </span>
              )}
            </span>
            {voicePeer && (
              <span
                className={`mj-seat-voice-tag ${isSpeaking ? 'is-speaking' : ''} ${voicePeer.muted ? 'is-muted' : ''}`}
                title={voicePeer.muted ? 'In voice (muted)' : 'In voice'}
              >
                {voicePeer.muted ? <MicOff size={10} /> : <Mic size={10} />}
              </span>
            )}
            {isDealer && (
              <span className="mj-dealer-badge" title="East / Dealer">
                莊
              </span>
            )}
            {pHand.isRiichi && <span className="mj-riichi-tag">立直</span>}
          </div>
          <div className="mj-seat-plate__meta">
            <span className="mj-seat-score">{participant.score} pts</span>
            {!isMe && <span className="mj-seat-count">{pHand.concealedCount} tiles</span>}
          </div>
        </div>
        {isActive && <span className="mj-turn-beacon" aria-label="Active turn" />}
      </div>
    );

    const wallEl =
      position !== 'bottom' ? (
        <div
          className={`mj-opp-rack mj-opp-rack--${position}`}
          aria-label={`${participant.name} holds ${pHand.concealedCount} concealed tiles`}
        >
          {Array.from({ length: Math.min(pHand.concealedCount, 17) }).map((_, i) => (
            <span key={i} className="mj-opp-tile-back" />
          ))}
        </div>
      ) : null;

    const bonusesEl = (
      <BonusStrip
        animals={pHand.bonusTiles}
        flowers={pHand.flowers}
        seatWind={SEAT_WINDS[seatIdx]}
      />
    );
    const meldsEl =
      pHand.melds.length > 0 ||
      (pHand.bonusTiles && pHand.bonusTiles.length > 0) ||
      (pHand.flowers && pHand.flowers.length > 0) ? (
        <div className="mj-seat-melds-row">
          <MeldStrip melds={pHand.melds} />
          {bonusesEl}
        </div>
      ) : null;

    const discardsEl = (
      <div className="mj-discard-river" aria-label={`${participant.name} discards`}>
        {(() => {
          // Skip claimed discards so a Ponged/Konged tile NEVER appears in both the river and exposed meld!
          // Authentic Riichi rule: if a Riichi declaration discard was claimed, rotate the NEXT unclaimed discard sideways.
          let pendingRiichiSideways = false;
          const visibleEntries: Array<{ entry: (typeof pHand.discards)[number]; sideways: boolean }> = [];
          for (const entry of pHand.discards) {
            if (entry.isRiichiDeclaration) pendingRiichiSideways = true;
            if (entry.claimedBy !== null) continue;
            if (
              hand.result?.type === 'win' &&
              hand.result.winMethod === 'ron' &&
              entry.tile.id === hand.result.winningTile.id
            ) {
              continue;
            }
            visibleEntries.push({ entry, sideways: pendingRiichiSideways });
            pendingRiichiSideways = false;
          }
          return visibleEntries.map(({ entry, sideways }) => {
            const isLatest = lastDiscId === entry.tile.id;
            return (
              <span
                key={entry.tile.id}
                className={sideways ? 'mj-riichi-disc-wrap' : undefined}
              >
                <MahjongTile
                  kind={entry.tile.kind}
                  size="xs"
                  className={entry.isTsumogiri ? 'is-tsumogiri' : undefined}
                  highlighted={isLatest || activeHighlightKind === entry.tile.kind}
                  entering={isLatest}
                  showIndex={false}
                />
              </span>
            );
          });
        })()}
      </div>
    );

    const isSide = position === 'left' || position === 'right';

    return (
      <div
        className={[
          'mj-seat-zone',
          `mj-seat-zone--${position}`,
          isActive ? 'is-active-turn' : '',
          isMe ? 'is-viewer' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        data-seat={seatIdx}
      >
        {isSide ? (
          <>
            {wallEl}
            <div className="mj-seat-side-inner">
              {plateEl}
              <div className="mj-seat-side-tiles">
                {meldsEl}
                {discardsEl}
              </div>
            </div>
          </>
        ) : position === 'top' ? (
          <>
            <div className="mj-seat-top-rail">
              {plateEl}
              {wallEl}
            </div>
            <div className="mj-seat-horiz-tiles">
              {meldsEl}
              {discardsEl}
            </div>
          </>
        ) : (
          <>
            <div className="mj-seat-horiz-tiles">
              {discardsEl}
              {meldsEl}
            </div>
            <div className="mj-seat-bottom-rail">{plateEl}</div>
          </>
        )}
      </div>
    );
  };

  const computeClaimPreviewIds = (opt: LegalActionOption): Set<number> | null => {
    if (opt.action.type === 'chow' && opt.action.tileIds) {
      return new Set(opt.action.tileIds);
    }
    if (
      (opt.action.type === 'pong' || opt.action.type === 'kong_exposed') &&
      hand.pendingClaim
    ) {
      const need = opt.action.type === 'kong_exposed' ? 3 : 2;
      const matches = myTiles
        .filter((t) => t.kind === hand.pendingClaim!.tile.kind)
        .slice(0, need)
        .map((t) => t.id);
      return matches.length > 0 ? new Set(matches) : null;
    }
    if (opt.action.type === 'kong_concealed') {
      const targetKind = opt.action.kind;
      const matches = myTiles.filter((t) => t.kind === targetKind).map((t) => t.id);
      return matches.length > 0 ? new Set(matches) : null;
    }
    if (opt.action.type === 'kong_added' || opt.action.type === 'riichi') {
      return new Set([opt.action.tileId]);
    }
    return null;
  };

  const defaultMobileClaimPreviewIds = (() => {
    if (!isClaimWindowForMe || !hand.pendingClaim) return null;
    const primary =
      categorizedLegal.kongOptions[0] ??
      categorizedLegal.pongOption ??
      categorizedLegal.chowOptions[0];
    return primary ? computeClaimPreviewIds(primary) : null;
  })();
  const effectiveClaimPreviewTileIds = claimPreviewTileIds ?? defaultMobileClaimPreviewIds;

  const renderCalloutBanner = () =>
    callBanner ? (
      <div
        key={callBanner.id}
        className={`mj-call-stamp mj-action-callout is-${callBanner.tone}`}
        aria-live="polite"
      >
        {callBanner.bonusKind ? (
          <BonusMahjongTile kind={callBanner.bonusKind} size="sm" />
        ) : callBanner.tileKind ? (
          <MahjongTile kind={callBanner.tileKind} size="sm" showIndex={false} />
        ) : null}
        <span className="mj-call-stamp__zh">{callBanner.zh}</span>
        <span className="mj-call-stamp__meta">
          <strong>{callBanner.en}</strong>
          {callBanner.actor && <span>{callBanner.actor}</span>}
        </span>
      </div>
    ) : null;

  const renderActionOptionBtn = (opt: LegalActionOption, variant: string, shortcut: string) => (
    <button
      key={`${opt.action.type}-${opt.label}`}
      type="button"
      className={`mj-btn mj-action-btn ${variant}`}
      onMouseEnter={() => setClaimPreviewTileIds(computeClaimPreviewIds(opt))}
      onMouseLeave={() => setClaimPreviewTileIds(null)}
      onFocus={() => setClaimPreviewTileIds(computeClaimPreviewIds(opt))}
      onBlur={() => setClaimPreviewTileIds(null)}
      onClick={() => {
        setClaimPreviewTileIds(null);
        void onAction(opt.action);
      }}
    >
      <span className="mj-action-btn__main">
        <strong>{opt.label}</strong>
        {opt.previewKinds && opt.previewKinds.length > 0 && (
          <span
            className={`mj-action-preview ${
              opt.action.type === 'chow' && categorizedLegal.chowOptions.length > 1 ? 'is-chow-multi' : ''
            }`}
          >
            {opt.previewKinds.map((k, idx) => (
              <MahjongTile key={idx} kind={k} size="xs" showIndex={false} />
            ))}
          </span>
        )}
      </span>
      <kbd className="mj-kbd-hint">{shortcut}</kbd>
    </button>
  );

  return (
    <div
      ref={shellRef}
      className={`mj-game-shell mj-view--${theme.perspective} ${isClaimWindowForMe ? 'is-claim-open' : ''}`}
      data-theme={theme.id}
    >
      {/* Compact Top HUD (Streamlined for both Desktop & Mobile!) */}
      <header ref={topbarRef} className="mj-topbar mj-topbar--game">
        <div className="mj-topbar__left">
          <button
            type="button"
            className="mj-icon-btn"
            onClick={onGoHome}
            aria-label="Leave to home"
            title="Home"
          >
            <ArrowLeft size={17} />
          </button>

          <div className="mj-hud-pills">
            <div
              className={`mj-hud-capsule ${isFinalLap ? 'is-final-lap' : ''} ${isLastFour ? 'is-last-four' : ''}`}
              title={room.rulesetName}
            >
              <span className="mj-hud-capsule__seg is-ruleset">
                <strong>{room.rulesetShortName}</strong>
              </span>
              <span className="mj-hud-capsule__sep" aria-hidden="true">·</span>
              <span className="mj-hud-capsule__seg">
                <strong>{WIND_LABELS[hand.prevalentWind].zh}</strong> #{hand.handNumber}
                {room.roundTargetHands ? `/${room.roundTargetHands}` : ''}
              </span>
              <span className="mj-hud-capsule__sep" aria-hidden="true">·</span>
              <span className="mj-hud-capsule__seg" data-testid="wall-remaining">
                {isFinalLap ? 'Last ' : 'Wall '}
                <strong>{hand.wallRemaining}</strong>
              </span>
            </div>

            {onChangeBotSpeed && (
              <button
                type="button"
                className={`mj-hud-turbo-pill ${(room.botSpeed ?? 'turbo') === 'turbo' ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.playSelect();
                  onChangeBotSpeed((room.botSpeed ?? 'turbo') === 'turbo' ? 'snappy' : 'turbo');
                }}
                title="Toggle Turbo 2× Bot Pace"
              >
                {(room.botSpeed ?? 'turbo') === 'turbo' ? '⚡ Turbo' : '🐢 Chill'}
              </button>
            )}

            {winStreak >= 2 && (
              <span className="mj-hud-streak-pill" aria-live="polite">
                {winStreak >= 3 ? `👑 ${winStreak}× ON FIRE` : `🔥 ${winStreak}× STREAK`}
              </span>
            )}

            {/* Riichi Mode: Revealed Dora Indicator(s) + Riichi Sticks Pot */}
            {room.rulesetId === 'riichi' && hand.doraIndicators.length > 0 && (
              <span
                className="mj-hud-pill mj-hud-pill--dora"
                title={`Dora: ${hand.doraIndicators.map((d) => formatTileName(getNextDoraKind(d))).join(', ')}`}
              >
                <span>Dora</span>
                {hand.doraIndicators.map((ind, idx) => {
                  const doraKind = getNextDoraKind(ind);
                  return (
                    <strong
                      key={idx}
                      className="mj-dora-chip"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '1px 5px 1px 2px',
                      }}
                    >
                      <MahjongTile
                        kind={doraKind}
                        size="xs"
                        showIndex={false}
                        style={TOPBAR_MINI_TILE_STYLE}
                      />
                      <span>{formatTileShort(doraKind)}</span>
                    </strong>
                  );
                })}
                {hand.riichiSticksOnTable > 0 && (
                  <span className="mj-riichi-pot">· {hand.riichiSticksOnTable * 1000}</span>
                )}
                {hand.honbaCount > 0 && (
                  <span className="mj-riichi-pot" title={`${hand.honbaCount} Honba bonus counter (+${hand.honbaCount * 300} pts)`}>
                    · {hand.honbaCount}本場
                  </span>
                )}
              </span>
            )}

            {/* PB ORAMA 108: Live Penanda Joker -> Active Wildcard + Viewer's Collected Flowers */}
            {room.rulesetId === 'orama-18' && hand.jokerIndicator && hand.jokerTileKind && (
              <span
                className="mj-orama-joker-hud"
                title={pick(
                  `Penanda Joker: ${formatTileName(hand.jokerIndicator)} → Active Wildcard Joker: ${formatTileName(hand.jokerTileKind)} (cannot be discarded per BAB XIII.7)`,
                  `Penanda Joker: ${formatTileName(hand.jokerIndicator)} → Joker Aktif: ${formatTileName(hand.jokerTileKind)} (dilarang dibuang · BAB XIII.7)`,
                )}
              >
                <span
                  className="mj-orama-joker-hud__penanda"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <span>Penanda</span>
                  <MahjongTile
                    kind={hand.jokerIndicator}
                    size="xs"
                    showIndex={false}
                    style={TOPBAR_MINI_TILE_STYLE}
                  />
                  <span>{formatTileShort(hand.jokerIndicator)}</span>
                </span>
                <span className="mj-orama-joker-hud__arrow" aria-hidden="true">→</span>
                <strong
                  className="mj-orama-joker-hud__active"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <span>Joker</span>
                  <MahjongTile
                    kind={hand.jokerTileKind}
                    size="xs"
                    showIndex={false}
                    highlighted
                    style={TOPBAR_MINI_TILE_STYLE}
                  />
                  <span>{formatTileShort(hand.jokerTileKind)}</span>
                </strong>
                {myHandView?.flowers && myHandView.flowers.length > 0 && (
                  <span
                    className="mj-orama-joker-hud__flowers"
                    title={myHandView.flowers.map((f) => ORAMA_FLOWER_LABELS[f].id).join(', ')}
                  >
                    {myHandView.flowers.map((f) => ORAMA_FLOWER_LABELS[f].zh).join('')}
                  </span>
                )}
              </span>
            )}

            {room.mode === 'private' && (
              <button
                type="button"
                className="mj-hud-pill mj-hud-pill--btn mj-desktop-only-pill"
                onClick={handleCopyInvite}
                title="Copy private room invite link"
              >
                {copiedInvite ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedInvite ? 'Copied' : room.roomCode}</span>
              </button>
            )}
          </div>
        </div>

        <div className="mj-topbar__actions">
          {/* Crisp 1-tap 2D ↔ 3D toggle so mobile players default to instant 2D and opt into 3D anytime */}
          <button
            type="button"
            className={`mj-vr-toggle-pill mj-view-mode-pill ${isWebGl3D ? 'is-active' : ''}`}
            onClick={() => {
              const next = isWebGl3D ? 'club' : 'vr-chaos';
              setThemeId(next);
              soundEngine.playSelect();
            }}
            aria-pressed={isWebGl3D}
            title={
              isWebGl3D
                ? 'Switch to Fast 2D Parlor (0 WebGL, 60fps mobile)'
                : 'Switch to Interactive 3D Table'
            }
          >
            <span>{isWebGl3D ? '3D' : '2D'}</span>
          </button>

          {/* Backroom vs Classic 3D atmosphere toggle (only shown when in 3D so 2D topbar stays clean) */}
          {isWebGl3D && (
            <button
              type="button"
              className={`mj-vr-toggle-pill ${themeId === 'vr-chaos' ? 'is-active' : ''}`}
              onClick={() => {
                const next = themeId === 'vr-chaos' ? 'table-3d' : 'vr-chaos';
                setThemeId(next);
                soundEngine.playSelect();
              }}
              aria-pressed={themeId === 'vr-chaos'}
              title={
                themeId === 'vr-chaos'
                  ? 'Backroom Chaos Active — switch to Parlor Classic'
                  : 'Switch to Backroom Chaos 3D Parlor'
              }
            >
              <Hand size={13} />
              <span className="mj-vr-toggle-pill__full">
                {themeId === 'vr-chaos' ? 'Backroom' : 'Classic'}
              </span>
              <span className="mj-vr-toggle-pill__short" aria-hidden="true">
                {themeId === 'vr-chaos' ? '亂' : '雅'}
              </span>
            </button>
          )}

          {mediaControls}

          {/* 1-Tap Shared Parlor Whiteboard (Works in 2D, 3D Classic, 3D VR & Potato PC!) */}
          <button
            type="button"
            className={`mj-media-pill ${whiteboardOpen ? 'is-open' : ''}`}
            onClick={() => {
              soundEngine.playSelect();
              setDrawerOpen(false);
              setMobileMenuOpen(false);
              setDiceDrawerOpen(false);
              setWhiteboardOpen((v) => !v);
            }}
            aria-pressed={whiteboardOpen}
            title={pick('Open Shared Parlor Whiteboard', 'Buka Papan Tulis Bersama')}
          >
            <Palette size={14} />
            <span className="mj-media-pill__label">{pick('Board', 'Papan')}</span>
          </button>

          {/* Interactive 3D Dice Throw / Control Tray */}
          {onThrowDice && (
            <div ref={diceMenuRef} className="mj-media-anchor mj-media-anchor--dice">
              <button
                type="button"
                className={`mj-media-pill ${diceDrawerOpen ? 'is-open' : ''}`}
                onClick={() => {
                  soundEngine.playSelect();
                  setDrawerOpen(false);
                  setMobileMenuOpen(false);
                  setDiceDrawerOpen((v) => !v);
                }}
                aria-expanded={diceDrawerOpen}
                title={pick('Throw 3D Dice & Control Tray', 'Baki Lempar Dadu 3D')}
              >
                <Dices size={14} />
                <span className="mj-media-pill__label">{pick('Dice', 'Dadu')}</span>
              </button>
              {diceDrawerOpen && (
                <div className="mj-media-popover" style={{ padding: 0, border: 'none', background: 'transparent' }}>
                  <React.Suspense fallback={null}>
                    <DiceThrowDrawer
                      open={diceDrawerOpen}
                      onClose={() => setDiceDrawerOpen(false)}
                      defaultDiceCount={rulesetMeta.diceCount}
                      canControlDice={canControlDice}
                      lastRoll={liveDiceRoll ?? hand.diceRoll ?? null}
                      jokerIndicator={hand.jokerIndicator}
                      jokerTileKind={hand.jokerTileKind}
                      onThrow={(input) => onThrowDice(input)}
                    />
                  </React.Suspense>
                </div>
              )}
            </div>
          )}

          {/* Only show connection pill when degraded so healthy tables stay clean */}
          {connectionState !== 'connected' && (
            <span
              className={`mj-conn-pill is-${connectionState}`}
              title={`Connection: ${connectionState}`}
            >
              <WifiOff size={13} />
              <span className="mj-conn-pill__text">{connectionState}</span>
            </span>
          )}

          <div className="mj-desktop-controls">
            <button
              type="button"
              className="mj-icon-btn mj-mute-btn"
              onClick={() => {
                const next = !prefs.soundEnabled;
                updatePrefs({ soundEnabled: next });
                if (next) {
                  soundEngine.setEnabled(true);
                  soundEngine.playSelect();
                }
              }}
              aria-label={prefs.soundEnabled ? 'Mute table sounds' : 'Unmute table sounds'}
              title={prefs.soundEnabled ? 'Sound On (M)' : 'Sound Muted (M)'}
            >
              {prefs.soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>

            <button
              type="button"
              className="mj-icon-btn"
              onClick={onOpenSettings}
              aria-label={t('Settings', 'Pengaturan', '設定')}
              title={t('Settings & Language (,)', 'Pengaturan & Bahasa (,)', '設定與語言 (,)')}
            >
              <SlidersHorizontal size={16} />
            </button>

            <button
              type="button"
              className="mj-icon-btn"
              onClick={onOpenLearn}
              aria-label={t('Rules & Guide', 'Aturan & Panduan', '規則與說明')}
              title={t('Rules & Guide', 'Aturan & Panduan', '規則與說明')}
            >
              <BookOpen size={16} />
            </button>
          </div>

          {/* 1-Tap Fullscreen (always visible on Mobile & Desktop; locks landscape on phones!) */}
          <button
            type="button"
            className={`mj-icon-btn mj-fullscreen-btn ${isFullscreen ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playSelect();
              void toggleFullscreen();
            }}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter landscape fullscreen'}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen / Landscape Mode'}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>

          <button
            type="button"
            className={`mj-icon-btn mj-chat-toggle-btn ${drawerOpen ? 'is-active' : ''}`}
            onClick={() => {
              setMobileMenuOpen(false);
              setDiceDrawerOpen(false);
              setDrawerOpen((o) => !o);
            }}
            aria-label="Toggle table chat and hand log"
            title="Table Chat & Hand Log"
          >
            <MessageSquare size={16} />
            {unreadChat > 0 && !drawerOpen && (
              <span className="mj-unread-badge" aria-label={`${unreadChat} unread messages`}>
                {unreadChat > 9 ? '9+' : unreadChat}
              </span>
            )}
          </button>

          {/* Compact Mobile Overflow Menu (keeps mobile topbar uncluttered!) */}
          <div ref={mobileMenuRef} className="mj-mobile-more-wrap">
            <button
              type="button"
              className={`mj-icon-btn ${mobileMenuOpen ? 'is-active' : ''}`}
              onClick={() => {
                setDrawerOpen(false);
                setDiceDrawerOpen(false);
                setMobileMenuOpen((o) => !o);
              }}
              aria-label="Table menu"
              aria-expanded={mobileMenuOpen}
            >
              <MoreVertical size={16} />
            </button>

            {mobileMenuOpen && (
              <div className="mj-mobile-menu" role="menu">
                <div className="mj-mobile-menu__label">Table View</div>
                <ThemeSwitcher compact />
                <div className="mj-mobile-menu__label">Zoom &amp; Text Size</div>
                <div className="mj-mobile-zoom-row">
                  <button
                    type="button"
                    className="mj-btn mj-btn--secondary mj-btn--sm"
                    disabled={prefs.tableZoom <= MIN_TABLE_ZOOM}
                    onClick={() => {
                      updatePrefs({ tableZoom: clampTableZoom(prefs.tableZoom - 0.1) });
                      soundEngine.playSelect();
                    }}
                    aria-label="Zoom out"
                  >
                    <ZoomOut size={14} />
                  </button>
                  <button
                    type="button"
                    className="mj-btn mj-btn--ghost mj-btn--sm"
                    onClick={() => {
                      updatePrefs({ tableZoom: 1 });
                      soundEngine.playSelect();
                    }}
                  >
                    {Math.round(prefs.tableZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    className="mj-btn mj-btn--secondary mj-btn--sm"
                    disabled={prefs.tableZoom >= MAX_TABLE_ZOOM}
                    onClick={() => {
                      updatePrefs({ tableZoom: clampTableZoom(prefs.tableZoom + 0.1) });
                      soundEngine.playSelect();
                    }}
                    aria-label="Zoom in"
                  >
                    <ZoomIn size={14} />
                  </button>
                </div>
                <div className="mj-seg-control mj-mobile-text-scale" role="radiogroup" aria-label="Text Size">
                  {(['normal', 'large', 'xlarge'] as TextScaleId[]).map((scaleId) => (
                    <button
                      key={scaleId}
                      type="button"
                      role="radio"
                      aria-checked={prefs.textScale === scaleId}
                      className={`mj-seg-btn ${prefs.textScale === scaleId ? 'is-active' : ''}`}
                      onClick={() => {
                        updatePrefs({ textScale: scaleId });
                        soundEngine.playSelect();
                      }}
                    >
                      {TEXT_SCALE_VARS[scaleId].label}
                    </button>
                  ))}
                </div>
                <div className="mj-mobile-menu__grid">
                  <button
                    type="button"
                    className={`mj-btn mj-btn--secondary mj-btn--sm ${isFullscreen ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playSelect();
                      setMobileMenuOpen(false);
                      void toggleFullscreen();
                    }}
                  >
                    {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    <span>{isFullscreen ? 'Exit Full' : 'Fullscreen'}</span>
                  </button>
                  <button
                    type="button"
                    className="mj-btn mj-btn--secondary mj-btn--sm"
                    onClick={() => {
                      soundEngine.playSelect();
                      setMobileMenuOpen(false);
                      setWhiteboardOpen((v) => !v);
                    }}
                  >
                    <Palette size={14} />
                    <span>{pick('Whiteboard', 'Papan Tulis')}</span>
                  </button>
                  {onThrowDice && (
                    <button
                      type="button"
                      className="mj-btn mj-btn--secondary mj-btn--sm"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setDiceDrawerOpen((v) => !v);
                      }}
                    >
                      <Dices size={14} />
                      <span>{pick('Dice Tray', 'Dadu 3D')}</span>
                    </button>
                  )}
                  {onSendChat && (
                    <>
                      <button
                        type="button"
                        className="mj-btn mj-btn--secondary mj-btn--sm"
                        onClick={() => triggerTopbarMedia('music')}
                      >
                        <Music size={14} />
                        <span>Music</span>
                      </button>
                      <button
                        type="button"
                        className="mj-btn mj-btn--secondary mj-btn--sm"
                        onClick={() => triggerTopbarMedia('watch')}
                      >
                        <Tv size={14} />
                        <span>Watch</span>
                      </button>
                      <button
                        type="button"
                        className="mj-btn mj-btn--secondary mj-btn--sm"
                        onClick={() => triggerTopbarMedia('cam')}
                      >
                        <Video size={14} />
                        <span>Camera</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="mj-btn mj-btn--secondary mj-btn--sm"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenSettings();
                    }}
                  >
                    <SlidersHorizontal size={14} />
                    <span>3D Settings</span>
                  </button>
                  <button
                    type="button"
                    className="mj-btn mj-btn--secondary mj-btn--sm"
                    onClick={() => {
                      const next = !prefs.soundEnabled;
                      updatePrefs({ soundEnabled: next });
                      soundEngine.setEnabled(next);
                      if (next) soundEngine.playSelect();
                    }}
                  >
                    {prefs.soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                    <span>{prefs.soundEnabled ? 'Sound On' : 'Muted'}</span>
                  </button>
                  <button
                    type="button"
                    className="mj-btn mj-btn--secondary mj-btn--sm"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenLearn();
                    }}
                  >
                    <BookOpen size={14} />
                    <span>Rules</span>
                  </button>
                  {room.mode === 'private' && (
                    <button
                      type="button"
                      className="mj-btn mj-btn--secondary mj-btn--sm"
                      onClick={() => void handleCopyInvite()}
                    >
                      {copiedInvite ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedInvite ? 'Copied!' : room.roomCode}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Play Stage */}
      <div className="mj-stage-layout">
        {(() => {
          const bottomHudContent = (
            <>
              {/* Contextual Legal Action Bar */}
              {room.viewerSeat !== null && <div className="mj-action-dock">
                {isClaimWindowForMe && hand.pendingClaim ? (
                  <div className="mj-claim-bar" role="region" aria-label="Claim discard actions">
                    <div className="mj-claim-bar__info">
                      <MahjongTile kind={hand.pendingClaim.tile.kind} size="md" showIndex highlighted />
                      <div>
                        <div className="mj-claim-bar__eyebrow">
                          {(() => {
                            const from = hand.pendingClaim.fromSeat;
                            const dir =
                              from === rightSeat
                                ? '→ Right'
                                : from === topSeat
                                  ? '↑ Across'
                                  : from === leftSeat
                                    ? '← Left'
                                    : '';
                            return `${dir} · ${WIND_LABELS[SEAT_WINDS[from]].en} (${WIND_LABELS[SEAT_WINDS[from]].zh})`;
                          })()}
                        </div>
                        <div className="mj-claim-bar__title">
                          {hand.pendingClaim.kind === 'robbing_kong'
                            ? pick(
                                `Rob ${room.seats[hand.pendingClaim.fromSeat].name}’s Kong?`,
                                `Rampas Kuartet ${room.seats[hand.pendingClaim.fromSeat].name}?`,
                              )
                            : pick(
                                `${room.seats[hand.pendingClaim.fromSeat].name} threw ${formatTileName(hand.pendingClaim.tile.kind)}`,
                                `${room.seats[hand.pendingClaim.fromSeat].name} membuang ${formatTileName(hand.pendingClaim.tile.kind)}`,
                              )}
                        </div>
                      </div>
                      <ShotClock
                        deadlineAt={hand.pendingClaim.deadlineAt}
                        durationMs={hand.pendingClaim.durationMs ?? 12000}
                        clockOffsetMs={clockOffsetMs}
                        isMyTurn={true}
                        compact
                      />
                    </div>

                    <div className="mj-claim-bar__buttons">
                      {categorizedLegal.winOption &&
                        renderActionOptionBtn(categorizedLegal.winOption, 'mj-btn--win', 'W')}
                      {categorizedLegal.kongOptions.map((opt) =>
                        renderActionOptionBtn(opt, 'mj-btn--gold', 'K'),
                      )}
                      {categorizedLegal.pongOption &&
                        renderActionOptionBtn(categorizedLegal.pongOption, 'mj-btn--primary', 'P')}
                      {categorizedLegal.chowOptions.map((opt) =>
                        renderActionOptionBtn(opt, 'mj-btn--secondary', 'C'),
                      )}
                      {categorizedLegal.passOption &&
                        renderActionOptionBtn(categorizedLegal.passOption, 'mj-btn--ghost', 'X')}
                    </div>
                  </div>
                ) : (
                  <div className={`mj-turn-bar ${isMyTurn ? 'is-my-turn' : ''}`} role="region" aria-label="Turn actions">
                    <div className="mj-turn-bar__status">
                      {/* Compact Inline Viewer Identity Chip in Full-Bleed 3D (replaces the old floating YOU box over the table!) */}
                      {isWebGl3D && room.viewerSeat !== null && (() => {
                        const me = room.seats[bottomSeat];
                        const myWind = WIND_LABELS[SEAT_WINDS[bottomSeat]];
                        const myReaction = me.guestId ? seatReactions?.[me.guestId] : undefined;
                        const myVoice = me.guestId
                          ? room.voiceParticipants.find((v) => v.guestId === me.guestId)
                          : undefined;
                        const mySpeaking = Boolean(me.guestId && speakingGuestIds?.has(me.guestId));
                        return (
                          <div
                            className={`mj-viewer-inline-chip ${isMyTurn ? 'is-active' : ''} ${mySpeaking ? 'is-speaking' : ''}`}
                            title={`${me.name} · ${me.score} pts`}
                          >
                            {myReaction && (
                              <div key={myReaction.id} className="mj-reaction-bubble" aria-live="polite">
                                <span>{myReaction.emoji}</span>
                                {myReaction.label && <strong>{myReaction.label}</strong>}
                              </div>
                            )}
                            <span className={`mj-wind-medallion is-xs ${isMyTurn ? 'is-lit' : ''}`}>
                              {myWind.zh}
                            </span>
                            <RankTabletBadge rank={viewerRank} />
                            <span className="mj-viewer-inline-chip__name">{me.name}</span>
                            {hand.dealerSeat === bottomSeat && <span className="mj-dealer-badge">莊</span>}
                            {myHandView?.isRiichi && <span className="mj-riichi-tag">立直</span>}
                            {myVoice && (
                              <span
                                className={`mj-seat-voice-tag ${mySpeaking ? 'is-speaking' : ''} ${myVoice.muted ? 'is-muted' : ''}`}
                              >
                                {myVoice.muted ? <MicOff size={10} /> : <Mic size={10} />}
                              </span>
                            )}
                            <span className="mj-viewer-inline-chip__pts">{me.score}</span>
                          </div>
                        );
                      })()}

                      {/* Viewer's own carved Flowers & Animals tray right in the turn bar (visible in both 2D & 3D!) */}
                      {myHandView &&
                        ((myHandView.bonusTiles && myHandView.bonusTiles.length > 0) ||
                          (myHandView.flowers && myHandView.flowers.length > 0)) && (
                          <div className="mj-viewer-bonuses" aria-label="Your revealed flowers and animals">
                            {(myHandView.bonusTiles ?? []).map((animal, idx) => (
                              <BonusMahjongTile key={`my-a-${animal}-${idx}`} kind={animal} size="xs" />
                            ))}
                            {(myHandView.flowers ?? []).map((flower, idx) => (
                              <BonusMahjongTile
                                key={`my-f-${flower}-${idx}`}
                                kind={flower}
                                size="xs"
                                isSeatMatch={isSeatMatchingFlower(flower, SEAT_WINDS[bottomSeat])}
                              />
                            ))}
                          </div>
                        )}

                      {riichiArmed ? (
                        <span className="mj-riichi-prompt">
                          <Flame size={14} />
                          <span>Pick a highlighted tile to declare Riichi (立直)</span>
                        </span>
                      ) : isMyTurn ? (
                        <>
                          <span className="mj-live-dot" />
                          <span className="mj-turn-prompt">
                            {isRiichiLocked
                              ? 'In Riichi — tap drawn tile or flick up'
                              : selectedTile
                                ? `${formatTileName(selectedTile.kind)} selected — tap again to throw`
                                : 'Your turn — tap a tile to select, tap again or flick up to throw'}
                          </span>
                        </>
                      ) : hand.phase === 'claim' && hand.pendingClaim?.viewerSubmitted ? (
                        <span>Choice locked in — resolving…</span>
                      ) : hand.phase === 'claim' ? (
                        <span>Checking table…</span>
                      ) : hand.phase === 'finished' ? (
                        <span>Hand complete — view results.</span>
                      ) : (
                        <span className="mj-wait-ticker">
                          <span>
                            Waiting for <strong>{activeParticipant.name}</strong> ({WIND_LABELS[SEAT_WINDS[hand.activeSeat]].zh})…
                          </span>
                          {hand.lastDiscard && (
                            <span className="mj-last-throw-ticker">
                              <span className="mj-last-throw-ticker__sep" aria-hidden="true">·</span>
                              <MahjongTile kind={hand.lastDiscard.tile.kind} size="xs" showIndex={false} />
                              <span>
                                {room.seats[hand.lastDiscard.seat].name} threw{' '}
                                <strong>{formatTileName(hand.lastDiscard.tile.kind)}</strong>
                              </span>
                            </span>
                          )}
                        </span>
                      )}

                      {previewTile && (
                        <span className="mj-seen-inline" title="Copies visible across table discards, melds, and your hand">
                          {formatTileShort(previewTile.kind)} · {visibleTileCounts.get(previewTile.kind) ?? 0}/4 seen
                        </span>
                      )}

                      {hand.phase === 'discard' && hand.turnDeadlineAt && hand.turnDurationMs ? (
                        <ShotClock
                          deadlineAt={hand.turnDeadlineAt}
                          durationMs={hand.turnDurationMs}
                          clockOffsetMs={clockOffsetMs}
                          isMyTurn={isMyTurn}
                          extensionsLeft={myHandView?.extensionsLeft ?? 0}
                          onExtendTurn={onExtendTurn}
                        />
                      ) : null}

                      {myHandView?.isFuriten && room.rulesetId === 'riichi' && (
                        <span
                          className="mj-furiten-pill"
                          title="Furiten: you cannot Ron off discards; win by Self-Draw (Tsumo) instead!"
                        >
                          <AlertTriangle size={12} />
                          <strong>振聴 Furiten</strong>
                        </span>
                      )}

                      {myHandView?.isFuriten && room.rulesetId === 'orama-18' && (
                        <span
                          className="mj-furiten-pill"
                          title={pick(
                            'BAB XII.8 Missed HU: cannot claim HU on discards until your next draw; Zi-Mo still allowed!',
                            'BAB XII.8 Lewat HU: tidak boleh klaim HU hingga giliran ambil berikutnya; Zi-Mo tetap sah!',
                          )}
                        >
                          <AlertTriangle size={12} />
                          <strong>{pick('Missed HU', 'Lewat HU')}</strong>
                        </span>
                      )}

                      {tenpaiWaits.mode !== 'none' && (
                        <span className="mj-tenpai-pill" title="1 tile away from a complete hand — hover/tap a wait to highlight discards!">
                          <strong>{room.rulesetId === 'riichi' ? '聴牌' : '叫糊'}</strong>
                          <span className="mj-wait-chips">
                            {tenpaiWaits.items.slice(0, 5).map((item) => {
                              const rem = Math.max(0, 4 - (visibleTileCounts.get(item.kind) ?? 0));
                              const noYaku = !item.validRon && !item.validTsumo;
                              const tsumoOnly = !item.validRon && item.validTsumo;
                              return (
                                <button
                                  key={item.kind}
                                  type="button"
                                  className={`mj-wait-chip ${noYaku ? 'is-warn' : tsumoOnly ? 'is-tsumo-only' : ''} ${highlightedWaitKind === item.kind ? 'is-active' : ''}`}
                                  onMouseEnter={() => setHighlightedWaitKind(item.kind)}
                                  onMouseLeave={() => setHighlightedWaitKind(null)}
                                  onClick={() =>
                                    setHighlightedWaitKind((prev) => (prev === item.kind ? null : item.kind))
                                  }
                                  title={
                                    noYaku
                                      ? `${formatTileName(item.kind)}: ${rem} left — Warning: No Yaku / below minimum Fan!`
                                      : tsumoOnly
                                        ? `${formatTileName(item.kind)}: ${rem} left — Tsumo (self-draw) only!`
                                        : `${formatTileName(item.kind)}: ${rem} left — Tap to highlight matching discards`
                                  }
                                >
                                  {formatTileShort(item.kind)}({rem})
                                  {noYaku ? '⚠' : tsumoOnly ? '*' : ''}
                                </button>
                              );
                            })}
                            {tenpaiWaits.items.length > 5 ? '…' : ''}
                          </span>
                        </span>
                      )}

                      {/* Compact Pro Table Automation, Bot Speed & Hand Advisor Controls */}
                      {room.viewerSeat !== null && hand.phase !== 'finished' && (
                        <span className="mj-auto-toggles" role="group" aria-label="Quick table tools">
                          {/* Quick 1-Tap No-Call toggle right on the rail (Mahjong Soul ergonomics!) */}
                          <button
                            type="button"
                            className={`mj-auto-pill ${autoPassClaims ? 'is-on' : ''}`}
                            onClick={() => {
                              setAutoPassClaims((v) => !v);
                              soundEngine.playSelect();
                            }}
                            title="No Call: automatically skip Pong/Chow prompts"
                          >
                            <span>No Call</span>
                          </button>

                          <div ref={autoMenuRef} className="mj-auto-menu-anchor">
                            <button
                              type="button"
                              className={`mj-auto-pill ${autoWin || autoRiichiDiscard || !showWaitHints || coachMode !== 'off' ? 'is-on' : ''}`}
                              onClick={() => setAutoPopoverOpen((v) => !v)}
                              aria-expanded={autoPopoverOpen}
                              title="Automations, Advisor, Bot Pace & Clock"
                            >
                              <Zap size={11} />
                              <span>{t('Tools', 'Alat', '工具')}</span>
                            </button>

                            {autoPopoverOpen && (
                              <>
                                <div
                                  className="mj-popover-scrim"
                                  aria-hidden="true"
                                  onClick={() => setAutoPopoverOpen(false)}
                                />
                                <div className="mj-auto-popover" role="menu">
                                <div className="mj-auto-popover__section">Table Automations</div>
                                {!coachLockedByRanked && (
                                  <button
                                    type="button"
                                    className={`mj-auto-row ${coachMode !== 'off' ? 'is-on' : ''}`}
                                    onClick={() => {
                                      setCoachMode((prev) =>
                                        prev === 'off' ? 'sensei' : prev === 'sensei' ? 'devil' : 'off',
                                      );
                                      soundEngine.playSelect();
                                    }}
                                  >
                                    <span>Hand Advisor</span>
                                    <strong>
                                      {coachMode === 'off'
                                        ? 'OFF'
                                        : coachMode === 'sensei'
                                          ? 'Scholar'
                                          : 'Gambler'}
                                    </strong>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className={`mj-auto-row ${autoWin ? 'is-on' : ''}`}
                                  onClick={() => setAutoWin((v) => !v)}
                                >
                                  <span>Auto-Win (Ron / Tsumo)</span>
                                  <strong>{autoWin ? 'ON' : 'OFF'}</strong>
                                </button>
                                {myHandView?.isRiichi && (
                                  <button
                                    type="button"
                                    className={`mj-auto-row ${autoRiichiDiscard ? 'is-on' : ''}`}
                                    onClick={() => setAutoRiichiDiscard((v) => !v)}
                                  >
                                    <span>Auto-Draw (Riichi)</span>
                                    <strong>{autoRiichiDiscard ? 'ON' : 'OFF'}</strong>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className={`mj-auto-row ${showWaitHints ? 'is-on' : ''}`}
                                  onClick={() => setShowWaitHints((v) => !v)}
                                >
                                  <span>Tenpai Wait Hints</span>
                                  <strong>{showWaitHints ? 'ON' : 'PRO'}</strong>
                                </button>
                                <button
                                  type="button"
                                  className={`mj-auto-row ${voiceCallouts ? 'is-on' : ''}`}
                                  onClick={() => {
                                    const next = !voiceCallouts;
                                    setVoiceCallouts(next);
                                    soundEngine.setVoiceCalloutsEnabled(next);
                                    if (next) soundEngine.speakCallout('pong');
                                  }}
                                >
                                  <span>Voice Callouts (“Pong!”)</span>
                                  <strong>{voiceCallouts ? 'ON' : 'OFF'}</strong>
                                </button>
                                {onChangeBotSpeed && (
                                  <>
                                    <div className="mj-auto-popover__section">
                                      {pick('Bot Speed', 'Kecepatan Bot')}
                                    </div>
                                    <div className="mj-speed-pills">
                                      {(['chill', 'snappy', 'turbo'] as BotSpeedMode[]).map((spd) => (
                                        <button
                                          key={spd}
                                          type="button"
                                          className={`mj-speed-pill ${(room.botSpeed ?? 'snappy') === spd ? 'is-active' : ''}`}
                                          onClick={() => onChangeBotSpeed(spd)}
                                        >
                                          {spd === 'chill' ? '慢 Slow' : spd === 'snappy' ? '穩 Steady' : '疾 Blitz'}
                                        </button>
                                      ))}
                                    </div>
                                  </>
                                )}
                                {onChangeTurnTimer && (
                                  <>
                                    <div className="mj-auto-popover__section">
                                      {pick('Shot Clock', 'Timer Giliran')}
                                    </div>
                                    <div className="mj-speed-pills" style={{ flexWrap: 'wrap' }}>
                                      {TURN_TIMER_PRESET_LIST.map((preset) => (
                                        <button
                                          key={preset.id}
                                          type="button"
                                          className={`mj-speed-pill ${room.turnTimerPreset === preset.id ? 'is-active' : ''}`}
                                          onClick={() => onChangeTurnTimer(preset.id)}
                                        >
                                          {isIndo ? preset.labelId : preset.label}
                                        </button>
                                      ))}
                                    </div>
                                  </>
                                )}
                                </div>
                              </>
                            )}
                          </div>
                        </span>
                      )}
                    </div>

                    <div className="mj-turn-bar__buttons">
                      {categorizedLegal.winOption && (
                        <button
                          type="button"
                          className="mj-btn mj-btn--win"
                          onClick={() => void onAction(categorizedLegal.winOption!.action)}
                        >
                          <span>{categorizedLegal.winOption.label}</span>
                          <kbd className="mj-kbd-hint">W</kbd>
                        </button>
                      )}

                      {categorizedLegal.riichiOptions.length > 0 && (
                        <button
                          type="button"
                          className={`mj-btn ${riichiArmed ? 'mj-btn--ghost' : 'mj-btn--win'}`}
                          onClick={() => {
                            if (riichiArmed) {
                              setRiichiArmed(false);
                            } else if (
                              selectedTile &&
                              categorizedLegal.riichiOptions.some(
                                (o) => o.action.type === 'riichi' && o.action.tileId === selectedTile.id,
                              )
                            ) {
                              setSelectedTileId(null);
                              soundEngine.playRiichi();
                              void onAction({ type: 'riichi', tileId: selectedTile.id });
                            } else {
                              setSelectedTileId(null);
                              setRiichiArmed(true);
                              soundEngine.playSelect();
                            }
                          }}
                        >
                          <Flame size={14} />
                          <span>{riichiArmed ? 'Cancel Riichi' : 'Riichi (立直)'}</span>
                          <kbd className="mj-kbd-hint">R</kbd>
                        </button>
                      )}

                      {categorizedLegal.kongOptions.map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          className="mj-btn mj-btn--gold"
                          onClick={() => void onAction(opt.action)}
                        >
                          <span>{opt.label}</span>
                          <kbd className="mj-kbd-hint">K</kbd>
                        </button>
                      ))}

                      {categorizedLegal.canDiscard && (selectedTile || riichiArmed) && (
                        <button
                          type="button"
                          className={`mj-btn ${riichiArmed ? 'mj-btn--win' : 'mj-btn--primary'} mj-discard-confirm-btn`}
                          disabled={
                            !selectedTile ||
                            (riichiArmed && !riichiAllowedTileIds?.has(selectedTile.id))
                          }
                          data-testid="confirm-discard-btn"
                          onClick={() => {
                            if (selectedTile) handleDiscardOrRiichi(selectedTile.id);
                          }}
                        >
                          <Send size={14} />
                          <span>
                            {selectedTile
                              ? riichiArmed
                                ? `Riichi ${formatTileShort(selectedTile.kind)}`
                                : `Discard ${formatTileName(selectedTile.kind)}`
                              : 'Select Riichi Tile'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>}

              {/* Local AI Hand Coach Floating Advice Bar ("Pro Sensei" vs "Shoulder Devil") */}
              {coachSuggestion && room.viewerSeat !== null && (
                <div className={`mj-coach-banner is-${coachSuggestion.mode}`} role="status">
                  <div className="mj-coach-banner__main">
                    <strong>{coachSuggestion.headline}</strong>
                    <span>{coachSuggestion.advice}</span>
                  </div>
                  <div className="mj-coach-banner__actions">
                    <button
                      type="button"
                      className="mj-coach-switch-btn"
                      onClick={() => setCoachMode((m) => (m === 'sensei' ? 'devil' : 'sensei'))}
                    >
                      {coachSuggestion.mode === 'sensei' ? '賭 Gambler Line' : '師 Scholar Line'}
                    </button>
                    <button
                      type="button"
                      className="mj-icon-btn"
                      aria-label="Hide AI coach"
                      onClick={() => setCoachMode('off')}
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              )}

              {/* Player's Concealed Hand Rack OR 5th-Friend Spectator Hot-Swap Rail */}
              {room.viewerSeat !== null ? (
                <PlayerRack
                  tiles={myTiles}
                  drawnTileId={myHandView?.drawnTileId ?? null}
                  selectedTileId={selectedTileId}
                  pendingDiscardTileId={optimisticDiscard?.tileId ?? null}
                  preDiscardTileId={preDiscardTileId}
                  claimPreviewTileIds={effectiveClaimPreviewTileIds}
                  canDiscard={categorizedLegal.canDiscard}
                  riichiAllowedTileIds={riichiAllowedTileIds}
                  lockedTileId={lockedTileId}
                  jokerTileKind={hand.jokerTileKind ?? null}
                  illegalDiscardTileIds={illegalDiscardTileIds}
                  doraKinds={doraKinds}
                  safeTileKinds={safeTileKinds}
                  coachRecommendedTileId={coachSuggestion?.recommendedTileId ?? null}
                  coachMode={coachMode === 'off' ? null : coachMode}
                  visibleTileCounts={visibleTileCounts}
                  isSixteenTile={room.rulesetId === 'tw-16'}
                  onSelectTile={setSelectedTileId}
                  onHoverTile={setHoveredTileId}
                  onTogglePreDiscard={isRiichiLocked ? undefined : togglePreDiscard}
                  onDiscardTile={handleDiscardOrRiichi}
                />
              ) : (
                <div className="mj-spectator-bar">
                  <div className="mj-spectator-bar__info">
                    <strong>
                      {room.mode === 'cage'
                        ? 'AI Cage Match — Live Parlor Table'
                        : `Watching table #${room.roomCode}`}
                    </strong>
                    <span>
                      {room.spectatorCount && room.spectatorCount > 1
                        ? `${room.spectatorCount} watching · `
                        : ''}
                      {room.canTakeOverBotSeats?.length
                        ? t('Take a bot seat to see your tiles and play.', 'Ambil kursi bot untuk bermain.', '接手電腦座位即可看牌並遊玩。')
                        : room.mode === 'solo'
                          ? t('Solo game. Ask for a private table invite.', 'Meja solo. Minta undangan meja privat.', '這是單人牌局，請好友開設私人牌桌。')
                          : t('All seats are taken. Reopen the invite in the browser you joined with.', 'Meja penuh. Buka kembali di browser semula.', '座位已滿。請用原本入座的瀏覽器重新開啟。')}
                    </span>
                  </div>
                  <div className="mj-spectator-bar__actions">
                    {onSendReaction && !room.canTakeOverBotSeats?.length && (
                      <button
                        type="button"
                        className="mj-btn mj-btn--secondary mj-btn--sm"
                        onClick={() => onSendReaction('茶', 'Heckle')}
                        title="Send a taunt from the spectator rail"
                      >
                        Rail Taunt
                      </button>
                    )}
                    {onChangeBotSpeed && room.mode === 'cage' && (
                      <button
                        type="button"
                        className="mj-btn mj-btn--secondary mj-btn--sm"
                        onClick={() =>
                          onChangeBotSpeed(room.botSpeed === 'turbo' ? 'snappy' : 'turbo')
                        }
                      >
                        {room.botSpeed === 'turbo' ? 'Steady Pace' : 'Blitz Pace'}
                      </button>
                    )}
                    {onTakeOverBotSeat &&
                      (room.canTakeOverBotSeats ?? []).slice(0, 2).map((botSeat) => (
                        <button
                          key={botSeat}
                          type="button"
                          disabled={takingSeat}
                          className="mj-btn mj-btn--primary mj-btn--sm"
                          onClick={() => void onTakeOverBotSeat(botSeat)}
                          title={`Hot-swap into ${room.seats[botSeat].name}'s seat mid-hand!`}
                        >
                          <UserPlus size={13} />
                          <span>{takingSeat ? 'Joining…' : `Take ${WIND_LABELS[SEAT_WINDS[botSeat]].en} seat`}</span>
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </>
          );

          return (
            <main className={`mj-table-viewport ${isWebGl3D ? 'is-full-room-stage' : ''}`}>
              {isWebGl3D ? (
                <div className="mj-table-3d-wrap">
                  <React.Suspense
                    fallback={<div className="mj-3d-loading-felt" aria-hidden="true" />}
                  >
                  <MahjongTable3D
                    room={room}
                    selectedTileId={selectedTileId}
                    canDiscard={categorizedLegal.canDiscard}
                    chaosMode={themeId === 'vr-chaos'}
                    chaosEvents={chaosEvents}
                    externalFlipNonce={externalFlipNonce}
                    avatarStyle={avatarStyle}
                    onUpdateAvatarStyle={onUpdateAvatarStyle}
                    riichiAllowedTileIds={riichiAllowedTileIds}
                    lockedTileId={lockedTileId}
                    illegalDiscardTileIds={illegalDiscardTileIds}
                    highlightedTileKind={activeHighlightKind}
                    speakingGuestIds={speakingGuestIds}
                    videoStreamsByGuestId={videoStreamsByGuestId}
                    seatReactions={seatReactions}
                    seatPresences={seatPresences}
                    onSelectTile={setSelectedTileId}
                    onHoverTile={setHovered3dKind}
                    onDiscardTile={handleDiscardOrRiichi}
                    onSendChaos={onSendChaos}
                    onSendPresence={onSendPresence}
                    onSendWhiteboardStroke={handleWbStroke}
                    onSendWhiteboardClear={handleWbClear}
                    whiteboardOpen={whiteboardOpen}
                    onToggleWhiteboard={setWhiteboardOpen}
                    whiteboardStrokes={effectiveWbStrokes}
                    onSendReaction={onSendReaction}
                    onTriggerRaid={onTriggerRaid}
                    onRaidHide={onRaidHide}
                    onPassRaidBomb={onPassRaidBomb}
                    onStartRoulette={onStartRoulette}
                    onPullRoulette={onPullRoulette}
                    onCallBluff={onCallBluff}
                    onVoiceEffect={onVoiceEffect}
                    seatRanks={seatRanks}
                    leaderSeat={standings.strictLeaderSeat}
                    isFinalLap={isFinalLap}
                    optimisticDiscard={optimisticDiscard}
                    liveDiceRoll={liveDiceRoll ?? hand.diceRoll ?? null}
                    onRequestDiceRoll={handleRequestDiceRoll}
                    clockOffsetMs={clockOffsetMs}
                    externalChaosActionRef={externalChaosActionRef}
                    itemBoxNode={memoItemBoxNode}
                    onEnterChaos={handleEnterChaos}
                    onExitChaos={handleExitChaos}
                    onFallbackToClub={handleFallbackToClub}
                    bottomHudRef={bottomHudRef}
                    rightColumnExtra={memoRightColumnExtra}
                  />
                  </React.Suspense>

                  {/* Sibling Bottom HUD Stack: never unmounts when 3D chunk loads and never re-renders MahjongTable3D on rack changes! */}
                  <div ref={bottomHudRef} className="mj-fullroom-bottom-stack">
                    {bottomHudContent}
                  </div>

                  {/* Non-blocking Round-Start Broadcast Ribbon + Table Joker Reveal */}
                  {roundRibbon && !finalLapRibbon && (
                    <div key={roundRibbon.id} className="mj-round-ribbon" aria-live="polite">
                      <span className="mj-round-ribbon__hand">
                        {roundRibbon.windZh} · HAND #{roundRibbon.handNum}
                      </span>
                      {roundRibbon.jokerLine && (
                        <span className="mj-round-ribbon__joker">{roundRibbon.jokerLine}</span>
                      )}
                    </div>
                  )}

                  {/* Pre-Match 執位 & 打骰 Opening Ceremony (2.2s, tap to skip immediately) */}
                  {introRitualOpen && hand.handNumber === 1 && (
                    <button
                      type="button"
                      className="mj-intro-ritual"
                      onClick={() => setIntroRitualOpen(false)}
                      aria-label="Skip opening ceremony"
                    >
                      <div className="mj-intro-ritual__winds" aria-hidden="true">
                        <span>東</span>
                        <span>南</span>
                        <span>西</span>
                        <span>北</span>
                      </div>
                      <div className="mj-intro-ritual__title">
                        {getStakeTier(room.stakeTier).chinese} · {room.rulesetShortName}
                      </div>
                      <div className="mj-intro-ritual__sub">
                        East Dealer: <strong>{room.seats[hand.dealerSeat].name}</strong> ·{' '}
                        {room.integrityMode === 'backroom_chaos'
                          ? 'Backroom Chaos'
                          : 'Parlor Stakes'}
                      </div>
                    </button>
                  )}

                  {/* Sea-Bottom Warning Ribbon (海底撈月 · Last 16 Tiles) */}
                  {finalLapRibbon && (
                    <div key={finalLapRibbon.id} className="mj-final-lap-ribbon" role="status">
                      <span>海底撈月 · LAST {finalLapRibbon.remaining} TILES</span>
                    </div>
                  )}

                  {/* Floating Arcade Perimeter Callouts (VR Chaos only, suppressed during claims) */}
                  {themeId === 'vr-chaos' && !isClaimWindowForMe && floatCallouts.length > 0 && (
                    <div className="mj-float-callout-layer" aria-hidden="true">
                      {floatCallouts.map((c) => (
                        <div key={c.id} className={`mj-float-callout is-${c.tone}`}>
                          {c.text}
                        </div>
                      ))}
                    </div>
                  )}
                  {renderCalloutBanner()}

                  {/* Stephen Chow-Style Live Commentator Caption (VR Chaos only, suppressed during claims) */}
                  {themeId === 'vr-chaos' && !isClaimWindowForMe && commentatorLine && (
                    <div key={commentatorLine.id} className="mj-commentator-bar" aria-live="polite">
                      {commentatorLine.text}
                    </div>
                  )}

                  {/* High-Dopamine Screen-Edge Vignette Flash + Floating +PTS Win Popup */}
                  {dopamineFlash && (
                    <div className={`mj-dopamine-flash is-${dopamineFlash}`} aria-hidden="true" />
                  )}
                  {winPopup && (
                    <div key={winPopup.id} className="mj-win-popup" aria-live="polite">
                      <span className="mj-win-popup__amt">{winPopup.text}</span>
                      <span className="mj-win-popup__sub">{winPopup.sub}</span>
                    </div>
                  )}

                  {/* Non-obscuring Kowloon Cinema Win Banner floating cleanly while 3D Taopai reveals below! */}
                  {celebratingHandNum === hand.handNumber &&
                    hand.phase === 'finished' &&
                    hand.result?.type === 'win' && (
                      <button
                        type="button"
                        className="mj-win-cutin mj-win-cutin--cinema"
                        onClick={() => setCelebratingHandNum(null)}
                        aria-label="Continue to settlement ledger"
                      >
                        <div className="mj-win-cutin__badge">
                          {hand.result.winMethod === 'tsumo' ? '自摸 · SELF-DRAW' : '榮和 · RON'}
                        </div>
                        <div className="mj-win-cutin__winner">
                          {room.seats[hand.result.winner].name}
                        </div>
                        <div className="mj-win-cutin__score mj-tabular">
                          {hand.result.cappedFan} {hand.result.unitLabel} · {hand.result.basePoints} PTS
                          {hand.result.tierLabel ? ` · ${hand.result.tierLabel}` : ''}
                        </div>
                        <span className="mj-win-cutin__skip">Tap or Space for full ledger</span>
                      </button>
                    )}
                </div>
              ) : (
                <div className="mj-table-perspective">
                  <div className="mj-table-frame">
                    <div className="mj-table-felt">
                      {renderSeatZone(topSeat, 'top')}
                      {renderSeatZone(leftSeat, 'left')}

                      <div className="mj-center-hub">
                        <div
                          className={`mj-compass-ring ${
                            hand.phase === 'finished'
                              ? ''
                              : hand.activeSeat === topSeat
                                ? 'is-pointing-top'
                                : hand.activeSeat === rightSeat
                                  ? 'is-pointing-right'
                                  : hand.activeSeat === leftSeat
                                    ? 'is-pointing-left'
                                    : 'is-pointing-bottom'
                          }`}
                        >
                          <span className={`mj-compass-dir is-top ${hand.activeSeat === topSeat ? 'is-active' : ''}`}>
                            {WIND_LABELS[SEAT_WINDS[topSeat]].zh}
                          </span>
                          <span className={`mj-compass-dir is-right ${hand.activeSeat === rightSeat ? 'is-active' : ''}`}>
                            {WIND_LABELS[SEAT_WINDS[rightSeat]].zh}
                          </span>
                          <span className={`mj-compass-dir is-bottom ${hand.activeSeat === bottomSeat ? 'is-active' : ''}`}>
                            {WIND_LABELS[SEAT_WINDS[bottomSeat]].zh}
                          </span>
                          <span className={`mj-compass-dir is-left ${hand.activeSeat === leftSeat ? 'is-active' : ''}`}>
                            {WIND_LABELS[SEAT_WINDS[leftSeat]].zh}
                          </span>

                          <div className="mj-center-core">
                            <div className="mj-center-wall-num">{hand.wallRemaining}</div>
                            <div className="mj-center-wall-label">WALL LEFT</div>
                            <div className={`mj-center-turn-pill ${isMyTurn ? 'is-my-turn' : ''}`}>
                              {hand.phase === 'finished'
                                ? 'Hand Complete'
                                : hand.phase === 'claim'
                                  ? 'Claim Open'
                                  : isMyTurn
                                    ? 'Your Turn'
                                    : `${activeParticipant.name}`}
                            </div>
                          </div>
                        </div>
                      </div>

                      {renderSeatZone(rightSeat, 'right')}
                      {renderSeatZone(bottomSeat, 'bottom')}

                      {renderCalloutBanner()}
                    </div>
                  </div>
                </div>
              )}

              {chatToast && !drawerOpen && (
                <button
                  type="button"
                  key={chatToast.id}
                  className="mj-chat-toast"
                  onClick={() => {
                    setDrawerTab('chat');
                    setDrawerOpen(true);
                    setChatToast(null);
                  }}
                  aria-live="polite"
                >
                  <MessageSquare size={13} />
                  <strong>{chatToast.author}:</strong>
                  <span>{chatToast.text}</span>
                </button>
              )}

              {actionError && (
                <div className="mj-floating-toast" role="alert">
                  <span>{actionError}</span>
                  <button
                    type="button"
                    className="mj-toast-close"
                    onClick={onClearActionError}
                    aria-label="Dismiss message"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {!isWebGl3D && bottomHudContent}
            </main>
          );
        })()}

        {/* Mobile/Landscape tap-outside scrim for Side Chat Drawer */}
        {drawerOpen && (
          <div
            className="mj-drawer-backdrop"
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
        )}

        {/* Collapsible Table Chat, Quick Banter Reactions & Hand Log Drawer */}
        <aside className={`mj-history-drawer ${drawerOpen ? 'is-open' : ''}`} aria-label="Table Chat and Hand Log">
          <div className="mj-history-header">
            <div className="mj-drawer-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={drawerTab === 'chat'}
                className={`mj-drawer-tab ${drawerTab === 'chat' ? 'is-active' : ''}`}
                onClick={() => setDrawerTab('chat')}
              >
                <MessageSquare size={13} />
                <span>Chat</span>
                {unreadChat > 0 && drawerTab !== 'chat' && (
                  <span className="mj-tab-unread-dot" aria-label={`${unreadChat} unread`} />
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={drawerTab === 'scores'}
                className={`mj-drawer-tab ${drawerTab === 'scores' ? 'is-active' : ''}`}
                onClick={() => setDrawerTab('scores')}
              >
                <Trophy size={13} />
                <span>Scores</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={drawerTab === 'log'}
                className={`mj-drawer-tab ${drawerTab === 'log' ? 'is-active' : ''}`}
                onClick={() => setDrawerTab('log')}
              >
                <History size={13} />
                <span>Log</span>
              </button>
            </div>
            <button
              type="button"
              className="mj-icon-btn"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close side drawer"
            >
              <X size={16} />
            </button>
          </div>

          {drawerOpen && (drawerTab === 'chat' ? (
            <div className="mj-chat-body">
              <ol ref={chatListRef} className="mj-chat-list">
                {room.chatMessages.length === 0 ? (
                  <li className="mj-chat-empty">
                    No messages yet — say hi or drop a quick reaction below!
                  </li>
                ) : (
                  room.chatMessages.map((m) => (
                    <li
                      key={m.id}
                      className={`mj-chat-msg ${m.guestId === room.viewerGuestId ? 'is-me' : ''}`}
                    >
                      <span className="mj-chat-author">
                        {m.seat !== null ? `${WIND_LABELS[SEAT_WINDS[m.seat]].zh} ` : ''}
                        {m.name}
                      </span>
                      <span className="mj-chat-text">{m.text}</span>
                    </li>
                  ))
                )}
              </ol>

              {onSendReaction && (
                <div className="mj-reaction-strip mj-reaction-strip--docked" aria-label="Quick reactions">
                  {QUICK_REACTIONS.map((r) => (
                    <button
                      key={r.label}
                      type="button"
                      className="mj-react-chip"
                      onClick={() => onSendReaction(r.emoji, r.label)}
                      title={`Send ${r.label} reaction`}
                    >
                      <span>{r.emoji}</span>
                      <span>{r.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {onSendChat && (
                <TableChatInputForm onSendChat={onSendChat} onSendPresence={onSendPresence} />
              )}
            </div>
          ) : drawerTab === 'scores' ? (
            <div className="mj-ledger-body">
              <div className="mj-ledger-standings">
                {([0, 1, 2, 3] as SeatIndex[])
                  .sort((a, b) => room.seats[b].score - room.seats[a].score)
                  .map((s, idx) => (
                    <div key={s} className={`mj-ledger-standing ${idx === 0 ? 'is-lead' : ''}`}>
                      <span>
                        #{idx + 1} {WIND_LABELS[SEAT_WINDS[s]].zh} {room.seats[s].name}
                      </span>
                      <strong>{room.seats[s].score}</strong>
                    </div>
                  ))}
              </div>
              <ol className="mj-ledger-list">
                {(room.handLedger ?? []).length === 0 ? (
                  <li className="mj-chat-empty">Completed hands will appear here with per-hand deltas.</li>
                ) : (
                  [...(room.handLedger ?? [])].reverse().map((entry) => (
                    <li key={entry.handNumber} className="mj-ledger-item">
                      <div className="mj-ledger-item__top">
                        <strong>
                          #{entry.handNumber} · {WIND_LABELS[entry.prevalentWind].zh}
                        </strong>
                        <span>
                          {entry.winnerName
                            ? `${entry.winnerName} (${entry.scoreLabel})`
                            : entry.scoreLabel || 'Draw'}
                        </span>
                      </div>
                      <div className="mj-ledger-deltas">
                        {entry.deltas.map((d, idx) => (
                          <span
                            key={`${d.name}-${idx}`}
                            className={d.delta > 0 ? 'is-pos' : d.delta < 0 ? 'is-neg' : 'is-zero'}
                          >
                            {d.name.split(' ')[0]} {d.delta > 0 ? `+${d.delta}` : d.delta}
                          </span>
                        ))}
                      </div>
                    </li>
                  ))
                )}
              </ol>
            </div>
          ) : (
            <ol className="mj-history-list">
              {[...hand.history].reverse().map((item) => (
                <li key={item.id} className={`mj-history-item is-${item.kind}`}>
                  <span className="mj-history-turn">T{item.turnNumber}</span>
                  <span className="mj-history-text">{item.text}</span>
                </li>
              ))}
            </ol>
          ))}

          {/* Dedicated Sidebar Sponsor Dock (zero overlap with 2D/3D table or player rack) */}
          {drawerOpen &&
            !hideSponsor &&
            !(hand.phase === 'finished' && hand.result && celebratingHandNum !== hand.handNumber) && (
              <div className="mj-drawer-sponsor-dock">
                {tableSponsorMinimized ? (
                  <button
                    type="button"
                    className="mj-table-sponsor-pill"
                    onClick={() => setTableSponsorMinimized(false)}
                    title="Show parlor sponsor"
                  >
                    <span>SPONSOR · 雀館贊助</span>
                  </button>
                ) : (
                  <ParlorSponsorSlot
                    variant="table"
                    onMinimize={() => setTableSponsorMinimized(true)}
                  />
                )}
              </div>
            )}
        </aside>
      </div>

      {!isWebGl3D && whiteboardOpen && (
        <React.Suspense fallback={null}>
          <LazyWhiteboardOverlay
            open={whiteboardOpen}
            strokes={effectiveWbStrokes}
            localGuestId={room.viewerGuestId}
            localName={room.viewerName}
            onStroke={handleWbStroke}
            onClear={handleWbClear}
            onClose={() => setWhiteboardOpen(false)}
          />
        </React.Suspense>
      )}

      {hand.phase === 'finished' && hand.result && celebratingHandNum !== hand.handNumber && (
        <React.Suspense fallback={null}>
          <RoundResultModal
            room={room}
            wallet={wallet}
            onOpenLedger={onOpenLedger}
            onVoteRematch={onVoteRematch}
            chaosMode={themeId === 'vr-chaos'}
            onFlipTable={() => setExternalFlipNonce((n) => n + 1)}
            onReplaySeed={onReplaySeed}
            onNextHand={() => void onNextHand()}
            onExit={onGoHome}
            loadingNext={loadingNext}
            hideSponsor={hideSponsor}
          />
        </React.Suspense>
      )}
    </div>
  );
}
