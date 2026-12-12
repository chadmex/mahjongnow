import type { ClientHandState } from '@mahjongnow/engine';

type Snapshot = Pick<ClientHandState, 'phase' | 'version' | 'wallRemaining'> & {
  result: Pick<NonNullable<ClientHandState['result']>, 'type'> | null;
};

export function showVictory(scene: ReturnType<typeof tableScene>, is3D: boolean, reducedMotion: boolean) {
  return scene === 'win' && is3D && !reducedMotion;
}

export function tableScene(hand: Snapshot | null | undefined) {
  if (!hand) return null;
  if (hand.phase === 'finished') return hand.result?.type === 'win' ? 'win' : null;
  if (hand.version === 1) return 'deal';
  if (hand.wallRemaining > 0 && hand.wallRemaining <= 16) return 'lastTiles';
  return null;
}
