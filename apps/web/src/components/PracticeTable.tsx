import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { applyAction, createInitialHand } from '@mahjongnow/engine';
import type { OramaSkillLevel, PlayerAction, RulesetId } from '@mahjongnow/engine';
import { advancePractice, nextBot, practiceRoom } from '../lib/practice';
import { GameTable } from './GameTable';

export function PracticeTable({ rulesetId, oramaLevel, onGoHome, onOpenLearn, onOpenSettings }: {
  rulesetId: RulesetId;
  oramaLevel: OramaSkillLevel;
  onGoHome: () => void;
  onOpenLearn: () => void;
  onOpenSettings: () => void;
}) {
  const [state, setState] = useState(() => createInitialHand({ rulesetId, oramaLevel }));
  const [actionError, setActionError] = useState<string | null>(null);
  const room = useMemo(() => practiceRoom(state), [state]);
  useEffect(() => {
    const delay = nextBot(state) !== undefined ? (state.phase === 'claim' ? 150 : 540)
      : state.pendingClaim ? Math.max(0, state.pendingClaim.deadlineAt - Date.now()) : null;
    if (delay === null) return;
    const timer = window.setTimeout(() => {
      try {
        const next = advancePractice(state);
        setState(current => current === state ? next : current);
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
    () => <small className="mj-practice-pill">Practice · No stakes</small>,
    [],
  );

  return <GameTable key="practice" room={room}
    mediaControls={mediaControls}
    connectionState="connected" actionError={actionError} onClearActionError={handleClearError}
    onAction={handleAction}
    onNextHand={handleNextHand}
    loadingNext={false} onGoHome={onGoHome} onOpenLearn={onOpenLearn} onOpenSettings={onOpenSettings}
  />;
}
