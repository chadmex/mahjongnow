import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { applyAction, createInitialHand } from '@mahjongnow/engine';
import type { OramaSkillLevel, PlayerAction, RulesetId } from '@mahjongnow/engine';
import { advancePractice, nextBot, practiceRoom } from '../lib/practice';
import { GameTable } from './GameTable';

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
  const [actionError, setActionError] = useState<string | null>(null);
  const room = useMemo(() => practiceRoom(state), [state]);

  // Smooth, readable bot pacing: 620ms turn delay, 280ms claim delay so throws & calls never teleport!
  useEffect(() => {
    const delay =
      nextBot(state) !== undefined
        ? state.phase === 'claim'
          ? 280
          : 620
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
  }, [state]);

  const handleClearError = useCallback(() => setActionError(null), []);
  const handleAction = useCallback(async (action: PlayerAction) => {
    setActionError(null);
    setState((current) => {
      try {
        return applyAction(current, 0, action);
      } catch {
        return current;
      }
    });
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
      loadingNext={false}
      onGoHome={onGoHome}
      onOpenLearn={onOpenLearn}
      onOpenSettings={onOpenSettings}
    />
  );
}
