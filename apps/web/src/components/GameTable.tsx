import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  Copy,
  Flame,
  Hand,
  History,
  MessageSquare,
  Mic,
  MicOff,
  MoreVertical,
  Send,
  SlidersHorizontal,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  SEAT_WINDS,
  WIND_LABELS,
  evaluateWinningHand,
  formatTileName,
  formatTileShort,
  getNextDoraKind,
  getWaitingTiles,
} from '@mahjongnow/engine';
import type {
  ClientRoomState,
  LegalActionOption,
  Meld,
  PlayerAction,
  SeatIndex,
  TileKind,
  VrAvatarStyle,
} from '@mahjongnow/engine';
import { useTheme } from '../theme/ThemeContext';
import { soundEngine } from '../lib/sound';
import type {
  ChaosEventKind,
  ConnectionState,
  IncomingChaosEvent,
  IncomingTableReaction,
} from '../lib/useRoomSocket';
import { MahjongTile } from './MahjongTile';
import { PlayerRack } from './PlayerRack';
import { ThemeSwitcher } from './ThemeSwitcher';
import { RoundResultModal } from './RoundResultModal';
import { MahjongTable3D } from './three/MahjongTable3D';

interface GameTableProps {
  room: ClientRoomState;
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
  seatReactions?: Record<string, IncomingTableReaction>;
  chaosEvents?: IncomingChaosEvent[];
  avatarStyle?: VrAvatarStyle;
  onUpdateAvatarStyle?: (style: VrAvatarStyle) => Promise<void>;
  onSendChat?: (text: string) => Promise<boolean> | void;
  onSendReaction?: (emoji: string, label: string) => void;
  onSendChaos?: (
    kind: ChaosEventKind,
    targetSeat: SeatIndex | null,
    tileKind?: TileKind,
    extra?: { stingerId?: string; comboCount?: number },
  ) => void;
  onToggleVoiceMute?: () => void;
  loadingNext: boolean;
}

const QUICK_REACTIONS = [
  { emoji: '🔥', label: 'Hu!' },
  { emoji: '🧧', label: 'Huat!' },
  { emoji: '👏', label: 'Nice!' },
  { emoji: '😅', label: 'Sweating' },
  { emoji: '💀', label: 'Nooo' },
  { emoji: '🍵', label: 'Tea' },
] as const;

interface CallBannerState {
  id: number;
  zh: string;
  en: string;
  actor: string;
  tone: 'claim' | 'kong' | 'win';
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

export function GameTable({
  room,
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
  seatReactions,
  chaosEvents = [],
  avatarStyle,
  onUpdateAvatarStyle,
  onSendChat,
  onSendReaction,
  onSendChaos,
  onToggleVoiceMute,
  loadingNext,
}: GameTableProps) {
  const { theme, themeId, setThemeId, toggleTheme, prefs, updatePrefs } = useTheme();
  const hand = room.hand;

  const [selectedTileId, setSelectedTileId] = useState<number | null>(null);
  const [hoveredTileId, setHoveredTileId] = useState<number | null>(null);
  const [highlightedWaitKind, setHighlightedWaitKind] = useState<TileKind | null>(null);
  const [riichiArmed, setRiichiArmed] = useState(false);
  const [autoPassClaims, setAutoPassClaims] = useState(false);
  const [autoWin, setAutoWin] = useState(false);
  const [autoRiichiDiscard, setAutoRiichiDiscard] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [externalFlipNonce, setExternalFlipNonce] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'chat' | 'scores' | 'log'>('chat');
  const [chatInput, setChatInput] = useState('');
  const [seenLastChatId, setSeenLastChatId] = useState<number>(
    () => room.chatMessages[room.chatMessages.length - 1]?.id ?? 0,
  );
  const [chatToast, setChatToast] = useState<{
    id: number;
    author: string;
    text: string;
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [callBanner, setCallBanner] = useState<CallBannerState | null>(null);

  const lastHistoryIdRef = useRef<number>(0);
  const lastAutoActionKeyRef = useRef<string>('');
  const lastSeenChatIdRef = useRef<number>(
    room.chatMessages[room.chatMessages.length - 1]?.id ?? 0,
  );
  const chatListRef = useRef<HTMLOListElement | null>(null);
  const lastChatMsgId = room.chatMessages[room.chatMessages.length - 1]?.id ?? 0;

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

  const myHandView = hand ? hand.players[bottomSeat] : null;
  const myTiles = myHandView?.concealed ?? [];

  useEffect(() => {
    if (selectedTileId !== null && !myTiles.some((t) => t.id === selectedTileId)) {
      setSelectedTileId(null);
    }
  }, [myTiles, selectedTileId]);

  useEffect(() => {
    if (!hand || hand.history.length === 0) return;
    const latest = hand.history[hand.history.length - 1]!;
    if (latest.id === lastHistoryIdRef.current) return;

    const prevId = lastHistoryIdRef.current;
    lastHistoryIdRef.current = latest.id;
    if (prevId === 0) return;

    const actorName = latest.seat !== null ? room.seats[latest.seat].name : '';

    if (latest.kind === 'discard') {
      if (latest.seat !== room.viewerSeat) {
        soundEngine.playDiscard();
      }
    } else if (latest.kind === 'riichi') {
      soundEngine.playRiichi();
      setCallBanner({
        id: latest.id,
        zh: '立直',
        en: 'RIICHI',
        actor: actorName,
        tone: 'kong',
      });
    } else if (latest.kind === 'draw') {
      if (latest.seat === room.viewerSeat) {
        soundEngine.playDraw();
      }
    } else if (latest.kind === 'chow' || latest.kind === 'pong' || latest.kind === 'kong') {
      soundEngine.playClaim();
      const isRiichi = room.rulesetId === 'riichi';
      const map = {
        chow: { zh: isRiichi ? 'チー' : '上', en: isRiichi ? 'CHI' : 'CHOW', tone: 'claim' as const },
        pong: { zh: isRiichi ? 'ポン' : '碰', en: isRiichi ? 'PON' : 'PONG', tone: 'claim' as const },
        kong: { zh: isRiichi ? 'カン' : '槓', en: isRiichi ? 'KAN' : 'KONG', tone: 'kong' as const },
      }[latest.kind];
      setCallBanner({ id: latest.id, zh: map.zh, en: map.en, actor: actorName, tone: map.tone });
    } else if (latest.kind === 'win') {
      soundEngine.playWin();
      setCallBanner({
        id: latest.id,
        zh: room.rulesetId === 'riichi' ? '和了' : '食糊',
        en: 'MAHJONG',
        actor: actorName,
        tone: 'win',
      });
    }
  }, [hand, room.seats, room.viewerSeat, room.rulesetId]);

  useEffect(() => {
    if (!callBanner) return;
    const timer = window.setTimeout(() => setCallBanner(null), 1350);
    return () => window.clearTimeout(timer);
  }, [callBanner]);

  useEffect(() => {
    if (!hand?.pendingClaim) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 120);
    return () => window.clearInterval(id);
  }, [hand?.pendingClaim?.deadlineAt]);

  const legalActions = hand?.legalActions ?? [];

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

  const selectedTile = useMemo(
    () => myTiles.find((t) => t.id === selectedTileId) ?? null,
    [myTiles, selectedTileId],
  );

  const previewTile = useMemo(() => {
    if (selectedTile) return selectedTile;
    if (hoveredTileId !== null) return myTiles.find((t) => t.id === hoveredTileId) ?? null;
    return null;
  }, [selectedTile, hoveredTileId, myTiles]);

  // Count publicly visible tiles + viewer's own tiles so Tenpai waits display exact remaining count!
  const visibleTileCounts = useMemo(() => {
    const map = new Map<TileKind, number>();
    if (!hand) return map;
    const add = (k: TileKind) => map.set(k, (map.get(k) ?? 0) + 1);
    for (const t of myTiles) add(t.kind);
    for (const k of hand.doraIndicators) add(k);
    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      const p = hand.players[s];
      for (const d of p.discards) add(d.tile.kind);
      for (const m of p.melds) {
        if (m.type !== 'kong_concealed' || s === bottomSeat) {
          for (const t of m.tiles) add(t.kind);
        }
      }
    }
    return map;
  }, [hand, myTiles, bottomSeat]);

  // Yaku & Min-Fan Aware Tenpai / Ready-hand waiting tiles helper (flags No-Yaku / <Min Fan waits in amber!)
  const tenpaiWaits = useMemo(() => {
    if (!hand || !myHandView || room.viewerSeat === null) {
      return {
        mode: 'none' as const,
        items: [] as { kind: TileKind; validRon: boolean; validTsumo: boolean }[],
      };
    }
    const meldsCount = myHandView.melds.length;
    const expectedReadyCount = (4 - meldsCount) * 3 + 1;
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
        });
        return {
          kind: k,
          validRon: ronEval !== null,
          validTsumo: tsumoEval !== null,
        };
      });

    if (myTiles.length === expectedReadyCount) {
      const waits = getWaitingTiles(myTiles, meldsCount, room.rulesetId);
      return waits.length > 0
        ? { mode: 'ready' as const, items: annotate(myTiles, waits) }
        : { mode: 'none' as const, items: [] };
    }

    if (previewTile && myTiles.length === expectedReadyCount + 1) {
      const remaining = myTiles.filter((t) => t.id !== previewTile.id);
      const waits = getWaitingTiles(remaining, meldsCount, room.rulesetId);
      return waits.length > 0
        ? { mode: 'preview' as const, items: annotate(remaining, waits) }
        : { mode: 'none' as const, items: [] };
    }

    return { mode: 'none' as const, items: [] };
  }, [hand, myHandView, myTiles, room.viewerSeat, room.rulesetId, previewTile]);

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
  useEffect(() => {
    if (!hand || hand.phase === 'finished' || room.viewerSeat === null) return;
    const actionKey = `${hand.handNumber}:${hand.version}:${hand.phase}`;
    if (lastAutoActionKeyRef.current === actionKey) return;

    if (autoWin && categorizedLegal.winOption) {
      lastAutoActionKeyRef.current = actionKey;
      const t = window.setTimeout(() => void onAction(categorizedLegal.winOption!.action), 180);
      return () => window.clearTimeout(t);
    }

    if (
      autoPassClaims &&
      hand.phase === 'claim' &&
      hand.pendingClaim?.canViewerAct &&
      !categorizedLegal.winOption &&
      categorizedLegal.passOption
    ) {
      lastAutoActionKeyRef.current = actionKey;
      const t = window.setTimeout(() => void onAction(categorizedLegal.passOption!.action), 150);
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
        lastAutoActionKeyRef.current = actionKey;
        const t = window.setTimeout(() => {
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      const key = e.key.toLowerCase();
      if (key === 't') {
        e.preventDefault();
        toggleTheme();
        return;
      }
      if (key === 'm') {
        e.preventDefault();
        updatePrefs({ soundEnabled: !prefs.soundEnabled });
        return;
      }
      if (key === 'v' && onToggleVoiceMute) {
        e.preventDefault();
        onToggleVoiceMute();
        return;
      }
      if (key === ',') {
        e.preventDefault();
        onOpenSettings();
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
    onAction,
    onOpenSettings,
    onToggleVoiceMute,
    prefs.soundEnabled,
    riichiArmed,
    toggleTheme,
    updatePrefs,
  ]);

  if (!hand) return null;

  const isClaimWindowForMe = Boolean(hand.pendingClaim?.canViewerAct);
  const claimRemainingSec = hand.pendingClaim
    ? Math.max(0, Math.ceil((hand.pendingClaim.deadlineAt - nowMs) / 1000))
    : 0;
  const claimProgressPct = hand.pendingClaim
    ? Math.max(0, Math.min(100, ((hand.pendingClaim.deadlineAt - nowMs) / 12000) * 100))
    : 0;

  const activeParticipant = room.seats[hand.activeSeat];
  const isMyTurn = hand.phase === 'discard' && hand.activeSeat === room.viewerSeat;
  const isRiichiLocked = Boolean(myHandView?.isRiichi);
  const lockedTileId =
    isRiichiLocked && isMyTurn
      ? (myHandView?.drawnTileId ?? myTiles[myTiles.length - 1]?.id ?? null)
      : null;

  const handleDiscardOrRiichi = (tileId: number) => {
    setSelectedTileId(null);
    if (riichiArmed && riichiAllowedTileIds?.has(tileId)) {
      setRiichiArmed(false);
      soundEngine.playRiichi();
      void onAction({ type: 'riichi', tileId });
      return;
    }
    soundEngine.playDiscard();
    void onAction({ type: 'discard', tileId });
  };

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
    const reaction = participant.guestId ? seatReactions?.[participant.guestId] : undefined;

    const plateEl = (
      <div className={`mj-seat-plate ${isSpeaking ? 'is-speaking' : ''}`}>
        {reaction && (
          <div key={reaction.id} className="mj-reaction-bubble" aria-live="polite">
            <span>{reaction.emoji}</span>
            {reaction.label && <strong>{reaction.label}</strong>}
          </div>
        )}
        <span className={`mj-wind-medallion ${isActive ? 'is-lit' : ''}`} title={`${wind.en} Wind`}>
          {wind.zh}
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
          {Array.from({ length: Math.min(pHand.concealedCount, 14) }).map((_, i) => (
            <span key={i} className="mj-opp-tile-back" />
          ))}
        </div>
      ) : null;

    const meldsEl = <MeldStrip melds={pHand.melds} />;

    const discardsEl = (
      <div className="mj-discard-river" aria-label={`${participant.name} discards`}>
        {pHand.discards.map((entry) => {
          const isLatest = lastDiscId === entry.tile.id;
          return (
            <span
              key={entry.tile.id}
              className={entry.isRiichiDeclaration ? 'mj-riichi-disc-wrap' : undefined}
            >
              <MahjongTile
                kind={entry.tile.kind}
                size="xs"
                highlighted={isLatest || highlightedWaitKind === entry.tile.kind}
                claimed={entry.claimedBy !== null}
                entering={isLatest}
                showIndex={false}
              />
            </span>
          );
        })}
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

  const renderActionOptionBtn = (opt: LegalActionOption, variant: string, shortcut: string) => (
    <button
      key={`${opt.action.type}-${opt.label}`}
      type="button"
      className={`mj-btn mj-action-btn ${variant}`}
      onClick={() => void onAction(opt.action)}
    >
      <span className="mj-action-btn__main">
        <strong>{opt.label}</strong>
        {opt.previewKinds && opt.previewKinds.length > 0 && (
          <span className="mj-action-preview">
            {opt.previewKinds.map((k, idx) => (
              <MahjongTile key={idx} kind={k} size="xs" showIndex={false} />
            ))}
          </span>
        )}
      </span>
      <kbd className="mj-kbd-hint">{shortcut}</kbd>
    </button>
  );

  const isWebGl3D = themeId === 'table-3d' || themeId === 'vr-chaos';

  return (
    <div className={`mj-game-shell mj-view--${theme.perspective}`} data-theme={theme.id}>
      {/* Compact Top HUD (Streamlined for both Desktop & Mobile!) */}
      <header className="mj-topbar mj-topbar--game">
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

          <div className="mj-brand mj-brand--compact">
            <span className="mj-brand__mark" aria-hidden="true">中</span>
            <span className="mj-brand__word">
              Mahjong<strong>NOW</strong>
            </span>
          </div>

          <div className="mj-hud-pills">
            <span className="mj-hud-pill mj-hud-pill--ruleset" title={room.rulesetName}>
              <strong>{room.rulesetShortName}</strong>
            </span>
            <span className="mj-hud-pill mj-hud-pill--hand">
              <strong>{WIND_LABELS[hand.prevalentWind].zh}</strong> #
              {hand.handNumber}
              {room.roundTargetHands ? `/${room.roundTargetHands}` : ''}
            </span>
            <span className="mj-hud-pill mj-hud-pill--wall" data-testid="wall-remaining">
              Wall <strong>{hand.wallRemaining}</strong>
            </span>

            {/* Riichi Mode: Revealed Dora Indicator(s) + Riichi Sticks Pot */}
            {room.rulesetId === 'riichi' && hand.doraIndicators.length > 0 && (
              <span
                className="mj-hud-pill mj-hud-pill--dora"
                title={`Dora: ${hand.doraIndicators.map((d) => formatTileName(getNextDoraKind(d))).join(', ')}`}
              >
                <span>Dora</span>
                {hand.doraIndicators.map((ind, idx) => (
                  <strong key={idx} className="mj-dora-chip">
                    {formatTileShort(getNextDoraKind(ind))}
                  </strong>
                ))}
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
          {/* Always-visible 1-tap VR Chaos toggle on BOTH Mobile & Desktop! */}
          <button
            type="button"
            className={`mj-vr-toggle-pill ${themeId === 'vr-chaos' ? 'is-active' : ''}`}
            onClick={() => {
              const next = themeId === 'vr-chaos' ? 'table-3d' : 'vr-chaos';
              setThemeId(next);
              if (next === 'vr-chaos') soundEngine.playSlap();
              else soundEngine.playSelect();
            }}
            aria-pressed={themeId === 'vr-chaos'}
            title={
              themeId === 'vr-chaos'
                ? 'VR Chaos Active — tap to return to calm Normal 3D'
                : 'Switch to VR Chaos Slapstick Mode (slap & throw tiles!)'
            }
          >
            <Hand size={14} />
            <span>{themeId === 'vr-chaos' ? 'VR ON' : 'VR Fun'}</span>
          </button>

          {mediaControls}

          <span
            className={`mj-conn-pill is-${connectionState}`}
            title={`Connection: ${connectionState}`}
          >
            {connectionState === 'connected' ? <Wifi size={13} /> : <WifiOff size={13} />}
            <span className="mj-conn-pill__text">
              {connectionState === 'connected' ? 'Live' : connectionState}
            </span>
          </span>

          <div className="mj-desktop-controls">
            <ThemeSwitcher compact />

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
              aria-label="3D Tile Settings"
              title="3D Tiles & Table Settings (,)"
            >
              <SlidersHorizontal size={16} />
            </button>

            <button
              type="button"
              className="mj-icon-btn"
              onClick={onOpenLearn}
              aria-label="How to Play"
              title="Rules & Guide"
            >
              <BookOpen size={16} />
            </button>
          </div>

          <button
            type="button"
            className={`mj-icon-btn mj-chat-toggle-btn ${drawerOpen ? 'is-active' : ''}`}
            onClick={() => {
              setMobileMenuOpen(false);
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
          <div className="mj-mobile-more-wrap">
            <button
              type="button"
              className={`mj-icon-btn ${mobileMenuOpen ? 'is-active' : ''}`}
              onClick={() => setMobileMenuOpen((o) => !o)}
              aria-label="Table menu"
              aria-expanded={mobileMenuOpen}
            >
              <MoreVertical size={16} />
            </button>

            {mobileMenuOpen && (
              <div className="mj-mobile-menu" role="menu">
                <div className="mj-mobile-menu__label">Table View</div>
                <ThemeSwitcher compact />
                <div className="mj-mobile-menu__grid">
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
        <main className="mj-table-viewport">
          {isWebGl3D ? (
            <div className="mj-table-3d-wrap">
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
                highlightedTileKind={highlightedWaitKind}
                speakingGuestIds={speakingGuestIds}
                seatReactions={seatReactions}
                onSelectTile={setSelectedTileId}
                onDiscardTile={handleDiscardOrRiichi}
                onSendChaos={onSendChaos}
                onSendReaction={onSendReaction}
                onEnterChaos={() => {
                  setThemeId('vr-chaos');
                  soundEngine.playSlap();
                }}
                onExitChaos={() => setThemeId('table-3d')}
                onFallbackToClub={() => setThemeId('club')}
              />
              {callBanner && (
                <div
                  key={callBanner.id}
                  className={`mj-call-stamp is-${callBanner.tone}`}
                  aria-live="polite"
                >
                  <span className="mj-call-stamp__zh">{callBanner.zh}</span>
                  <span className="mj-call-stamp__meta">
                    <strong>{callBanner.en}</strong>
                    {callBanner.actor && <span>{callBanner.actor}</span>}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="mj-table-perspective">
              <div className="mj-table-frame">
                <div className="mj-table-felt">
                  {renderSeatZone(topSeat, 'top')}
                  {renderSeatZone(leftSeat, 'left')}

                  <div className="mj-center-hub">
                    <div className="mj-compass-ring">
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
                        <div className="mj-center-turn-pill">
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

                  {callBanner && (
                    <div
                      key={callBanner.id}
                      className={`mj-call-stamp is-${callBanner.tone}`}
                      aria-live="polite"
                    >
                      <span className="mj-call-stamp__zh">{callBanner.zh}</span>
                      <span className="mj-call-stamp__meta">
                        <strong>{callBanner.en}</strong>
                        {callBanner.actor && <span>{callBanner.actor}</span>}
                      </span>
                    </div>
                  )}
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

          {/* Contextual Legal Action Bar */}
          <div className="mj-action-dock">
            {isClaimWindowForMe && hand.pendingClaim ? (
              <div className="mj-claim-bar" role="region" aria-label="Claim discard actions">
                <div className="mj-claim-bar__info">
                  <MahjongTile kind={hand.pendingClaim.tile.kind} size="xs" highlighted />
                  <div>
                    <div className="mj-claim-bar__title">
                      {hand.pendingClaim.kind === 'robbing_kong'
                        ? `Rob ${room.seats[hand.pendingClaim.fromSeat].name}’s Kong?`
                        : `${room.seats[hand.pendingClaim.fromSeat].name} discarded ${formatTileName(hand.pendingClaim.tile.kind)}`}
                    </div>
                    <div className="mj-claim-timer-track">
                      <div
                        className="mj-claim-timer-fill"
                        style={{ width: `${claimProgressPct}%` }}
                      />
                    </div>
                  </div>
                  <span className="mj-claim-sec">{claimRemainingSec}s</span>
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
              <div className="mj-turn-bar" role="region" aria-label="Turn actions">
                <div className="mj-turn-bar__status">
                  {riichiArmed ? (
                    <span className="mj-riichi-prompt">
                      <Flame size={14} />
                      <span>Pick a highlighted tile to declare Riichi (立直)</span>
                    </span>
                  ) : isMyTurn ? (
                    <>
                      <span className="mj-live-dot" />
                      <span>
                        {isRiichiLocked
                          ? 'In Riichi — tap newly drawn tile, then Discard or flick up'
                          : selectedTile
                            ? `${formatTileName(selectedTile.kind)} selected`
                            : 'Your turn — tap tile then Discard, or flick up'}
                      </span>
                    </>
                  ) : hand.phase === 'claim' && hand.pendingClaim?.viewerSubmitted ? (
                    <span>Choice locked in — resolving claims…</span>
                  ) : hand.phase === 'claim' ? (
                    <span>Other seats considering claim…</span>
                  ) : hand.phase === 'finished' ? (
                    <span>Hand complete — view results.</span>
                  ) : (
                    <span>
                      Waiting for <strong>{activeParticipant.name}</strong> ({WIND_LABELS[SEAT_WINDS[hand.activeSeat]].en})…
                    </span>
                  )}

                  {myHandView?.isFuriten && room.rulesetId === 'riichi' && (
                    <span
                      className="mj-furiten-pill"
                      title="Furiten: you cannot Ron off discards; win by Self-Draw (Tsumo) instead!"
                    >
                      <AlertTriangle size={12} />
                      <strong>振聴 Furiten</strong>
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

                  {/* Pro Table Automation Toggles */}
                  {room.viewerSeat !== null && hand.phase !== 'finished' && (
                    <span className="mj-auto-toggles" role="group" aria-label="Quick table automations">
                      <button
                        type="button"
                        className={`mj-auto-pill ${autoPassClaims ? 'is-on' : ''}`}
                        onClick={() => setAutoPassClaims((v) => !v)}
                        title="Auto-pass Chow / Pong / Kong calls (never skips Win!)"
                      >
                        No Call
                      </button>
                      <button
                        type="button"
                        className={`mj-auto-pill ${autoWin ? 'is-on' : ''}`}
                        onClick={() => setAutoWin((v) => !v)}
                        title="Automatically declare Win (Ron / Tsumo) when available"
                      >
                        Auto-Win
                      </button>
                      {myHandView?.isRiichi && (
                        <button
                          type="button"
                          className={`mj-auto-pill ${autoRiichiDiscard ? 'is-on' : ''}`}
                          onClick={() => setAutoRiichiDiscard((v) => !v)}
                          title="Auto-discard drawn tiles while locked in Riichi"
                        >
                          Auto-Draw
                        </button>
                      )}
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

                  {categorizedLegal.canDiscard && (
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
                          : riichiArmed
                            ? 'Select Riichi Tile'
                            : 'Select Tile'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Player's Concealed Hand Rack */}
          {room.viewerSeat !== null ? (
            <PlayerRack
              tiles={myTiles}
              drawnTileId={myHandView?.drawnTileId ?? null}
              selectedTileId={selectedTileId}
              canDiscard={categorizedLegal.canDiscard}
              riichiAllowedTileIds={riichiAllowedTileIds}
              lockedTileId={lockedTileId}
              safeTileKinds={safeTileKinds}
              onSelectTile={setSelectedTileId}
              onHoverTile={setHoveredTileId}
              onDiscardTile={handleDiscardOrRiichi}
            />
          ) : (
            <div className="mj-spectator-bar">
              Spectating Room {room.roomCode} — Concealed hands are hidden for fair play.
            </div>
          )}
        </main>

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

          {drawerTab === 'chat' ? (
            <div className="mj-chat-body">
              {onSendReaction && (
                <div className="mj-reaction-strip" aria-label="Quick reactions">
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

              <ol ref={chatListRef} className="mj-chat-list">
                {room.chatMessages.length === 0 ? (
                  <li className="mj-chat-empty">
                    No messages yet — say hi or drop a quick reaction above!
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

              {onSendChat && (
                <form
                  className="mj-chat-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = chatInput.trim();
                    if (!trimmed) return;
                    setChatInput('');
                    void onSendChat(trimmed);
                  }}
                >
                  <input
                    type="text"
                    className="mj-input mj-input--sm"
                    placeholder="Message the table…"
                    value={chatInput}
                    maxLength={200}
                    onChange={(e) => setChatInput(e.target.value)}
                    aria-label="Table chat message"
                  />
                  <button type="submit" className="mj-btn mj-btn--primary mj-btn--sm" aria-label="Send chat">
                    <Send size={13} />
                  </button>
                </form>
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
          )}
        </aside>
      </div>

      {hand.phase === 'finished' && hand.result && (
        <RoundResultModal
          room={room}
          chaosMode={themeId === 'vr-chaos'}
          onFlipTable={() => setExternalFlipNonce((n) => n + 1)}
          onNextHand={() => void onNextHand()}
          onExit={onGoHome}
          loadingNext={loadingNext}
        />
      )}
    </div>
  );
}
