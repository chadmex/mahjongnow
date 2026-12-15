import {
  applyAction, chooseBotAction, expirePendingClaim, getRulesetMeta, projectClientHandState, SEAT_WINDS,
} from '@mahjongnow/engine';
import type { ClientRoomState, HandState, SeatIndex, SeatParticipant } from '@mahjongnow/engine';

export function nextBot(state: HandState) {
  if (state.phase === 'discard') return state.activeSeat === 0 ? undefined : state.activeSeat;
  const claim = state.pendingClaim;
  return claim?.eligibleSeats.find(seat => seat !== 0 && !claim.responses[seat]);
}

export function advancePractice(state: HandState, now = Date.now()) {
  const seat = nextBot(state);
  if (seat === undefined) {
    return state.pendingClaim && now >= state.pendingClaim.deadlineAt ? expirePendingClaim(state, now) : state;
  }
  const action = chooseBotAction(state, seat);
  if (!action) throw new Error('No legal bot move');
  return applyAction(state, seat, action, now);
}

// Each practice hand starts fresh. Never submit local results to a wallet or leaderboard.
export function practiceRoom(state: HandState): ClientRoomState {
  const rules = getRulesetMeta(state.rulesetId);
  const seat = (index: SeatIndex, name: string): SeatParticipant => ({
    seat: index, name, seatWind: SEAT_WINDS[index], kind: index ? 'bot' : 'human',
    guestId: index ? null : 'local', connected: true, isHost: !index,
    score: rules.startingScore + (state.result?.scoreDeltas[index] ?? 0),
  });
  const idle = { source: 'none', url: '', title: '', isPlaying: false, positionSec: 0,
    startedAt: 0, updatedBy: '', version: 0 } as const;
  return {
    roomCode: 'PRACTICE', mode: 'solo', status: state.phase === 'finished' ? 'hand_over' : 'playing',
    rulesetId: state.rulesetId, rulesetShortName: rules.shortName, rulesetName: rules.name,
    roundTargetHands: null, matchComplete: false, honbaCount: 0, handLedger: [], chaosStats: [],
    seats: { 0: seat(0, 'You'), 1: seat(1, 'Mei'), 2: seat(2, 'Seng'), 3: seat(3, 'Kenji') },
    viewerSeat: 0, viewerIsHost: true, viewerGuestId: 'local', viewerName: 'You',
    hand: projectClientHandState(state, 0), music: idle, watch: idle, voiceParticipants: [],
    chatMessages: [], invitePath: '', canJoin: false, joinBlockedReason: 'started', stakeTier: 'street',
  };
}
