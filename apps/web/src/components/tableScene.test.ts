import { describe, expect, it } from 'vitest';
import { showVictory, tableScene } from './tableScene';

describe('table scene transitions', () => {
  const initial = { phase: 'discard', version: 1, wallRemaining: 83, result: null } as const;
  it('only introduces a fresh deal, never a mid-hand reconnect', () => {
    expect(tableScene(initial)).toBe('deal');
    expect(tableScene({ ...initial, version: 19 })).toBeNull();
    expect(tableScene(null)).toBeNull();
  });

  it('shows the final stretch only while tiles remain and prioritizes results', () => {
    const late = { ...initial, version: 99, wallRemaining: 16 };
    expect(tableScene(late)).toBe('lastTiles');
    expect(tableScene({ ...late, wallRemaining: 17 })).toBeNull();
    expect(tableScene({ ...late, wallRemaining: 0 })).toBeNull();
    expect(tableScene({ ...late, phase: 'finished', result: { type: 'draw' } })).toBeNull();
    expect(tableScene({ ...late, phase: 'finished', result: { type: 'win' } })).toBe('win');
  });

  it('skips the victory delay for reduced motion and 2D play', () => {
    expect(showVictory('win', true, true)).toBe(false);
    expect(showVictory('win', false, false)).toBe(false);
    expect(showVictory('win', true, false)).toBe(true);
    expect(showVictory('deal', true, false)).toBe(false);
  });
});
