import React, { useEffect, useMemo, useState } from 'react';
import { applyAction, createInitialHand } from '@mahjongnow/engine';
import type { RulesetId, OramaSkillLevel } from '@mahjongnow/engine';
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
  const room = useMemo(() => practiceRoom(state), [state]);
  useEffect(() => {
    const delay = nextBot(state) !== undefined ? (state.phase === 'claim' ? 150 : 540)
      : state.pendingClaim ? Math.max(0, state.pendingClaim.deadlineAt - Date.now()) : null;
    if (delay === null) return;
    const timer = window.setTimeout(() => {
      const next = advancePractice(state);
      setState(current => current === state ? next : current);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [state]);

  return <GameTable key={state.handNumber} room={room}
    mediaControls={<small>Practice · No stakes</small>}
    connectionState="connected" actionError={null} onClearActionError={() => {}}
    onAction={async action => {
      const next = applyAction(state, 0, action);
      setState(current => current === state ? next : current);
    }}
    onNextHand={async () => setState(createInitialHand({ rulesetId, oramaLevel, handNumber: state.handNumber + 1 }))}
    loadingNext={false} onGoHome={onGoHome} onOpenLearn={onOpenLearn} onOpenSettings={onOpenSettings}
  />;
}
