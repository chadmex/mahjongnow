import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyAction, createInitialHand } from '@mahjongnow/engine';
import type { BotSpeedMode, OramaSkillLevel, PlayerAction, RulesetId } from '@mahjongnow/engine';
import { advancePractice, nextBot, practiceRoom } from '../lib/practice';
import { GameTable } from './GameTable';

const BOT_PACING_MS: Record<BotSpeedMode, { turn: number; claim: number }> = {
  chill: { turn: 1050, claim: 480 },
  snappy: { turn: 620, claim: 280 },
  turbo: { turn: 210, claim: 110 },
};

export function PracticeTable({
  rulesetId,
  oramaLevel,
  onlineReady = false,
  switchingOnline = false,
  onSwitchOnline,
  onGoHome,
  onOpenLearn,
  onOpenSettings,
}: {
  rulesetId: RulesetId;
  oramaLevel: OramaSkillLevel;
  onlineReady?: boolean;
  switchingOnline?: boolean;
  onSwitchOnline?: () => void;
  onGoHome: () => void;
  onOpenLearn: () => void;
  onOpenSettings: () => void;
}) {
  const [state, setState] = useState(() => createInitialHand({ rulesetId, oramaLevel }));
  const stateRef = useRef(state);
  stateRef.current = state;
  const [botSpeed, setBotSpeed] = useState<BotSpeedMode>('snappy');
  const [actionError, setActionError] = useState<string | null>(null);
  const room = useMemo(() => ({ ...practiceRoom(state), botSpeed }), [state, botSpeed]);

  // Smooth, tunable bot pacing so throws & calls never teleport!
  useEffect(() => {
    const pacing = BOT_PACING_MS[botSpeed];
    const delay =
      nextBot(state) !== undefined
        ? state.phase === 'claim'
          ? pacing.claim
          : pacing.turn
        : state.pendingClaim
          ? Math.max(0, state.pendingClaim.deadlineAt - Date.now())
          : null;
    if (delay === null) return;
    const timer = window.setTimeout(() => {
      try {
        const next = advancePractice(state);
        setState((current) => (current === state ? next : current));
      } catch {
        // ignore stale timer race
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [state, botSpeed]);

  // Auto-dismiss transient illegal-move banners after 3.5s
  useEffect(() => {
    if (!actionError) return;
    const timer = window.setTimeout(() => setActionError(null), 3500);
    return () => window.clearTimeout(timer);
  }, [actionError]);

  const handleClearError = useCallback(() => setActionError(null), []);
  const handleAction = useCallback(async (action: PlayerAction) => {
    setActionError(null);
    try {
      const next = applyAction(stateRef.current, 0, action);
      setState(next);
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : 'That move is not legal right now.';
      setActionError(message);
    }
  }, []);
  const handleNextHand = useCallback(async () => {
    setActionError(null);
    setState((current) =>
      createInitialHand({ rulesetId, oramaLevel, handNumber: current.handNumber + 1 }),
    );
  }, [rulesetId, oramaLevel]);

  const mediaControls = useMemo(
    () =>
      onlineReady && onSwitchOnline ? (
        <button
          type="button"
          className="mj-practice-online-pill"
          disabled={switchingOnline}
          onClick={onSwitchOnline}
          title="Online server is awake — switch to a staked online solo table"
        >
          <span className="mj-practice-online-dot" aria-hidden="true" />
          <span>{switchingOnline ? 'Connecting…' : 'Online server ready · Go Online'}</span>
        </button>
      ) : (
        <small className="mj-practice-pill">Practice · No stakes</small>
      ),
    [onlineReady, onSwitchOnline, switchingOnline],
  );

  return (
    <GameTable
      key="practice"
      room={room}
      mediaControls={mediaControls}
      connectionState="connected"
      actionError={actionError}
      onClearActionError={handleClearError}
      onAction={handleAction}
      onNextHand={handleNextHand}
      onChangeBotSpeed={setBotSpeed}
      loadingNext={false}
      onGoHome={onGoHome}
      onOpenLearn={onOpenLearn}
      onOpenSettings={onOpenSettings}
    />
  );
}
