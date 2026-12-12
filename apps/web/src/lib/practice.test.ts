import { expect, it } from 'vitest';
import { applyAction, chooseBotAction, createInitialHand, RULESET_LIST } from '@mahjongnow/engine';
import { advancePractice, nextBot, practiceRoom } from './practice';

it.each(RULESET_LIST)('plays a complete $id practice hand with a visible rack', ({ id }) => {
  let state = createInitialHand({ rulesetId: id, seed: 'PRACTICE' });
  const initial = practiceRoom(state);
  expect(initial.viewerSeat).toBe(0);
  expect(initial.hand?.players[0].concealed).toEqual(state.players[0].concealed);
  expect(initial.hand?.players[1].concealed).toBeNull();
  for (let turn = 0; turn < 500 && state.phase !== 'finished'; turn++) {
    if (nextBot(state) !== undefined) {
      state = advancePractice(state);
    } else {
      const action = chooseBotAction(state, 0);
      if (!action) throw new Error('Practice stalled');
      state = applyAction(state, 0, action);
    }
  }
  expect(practiceRoom(state).status).toBe('hand_over');
});
