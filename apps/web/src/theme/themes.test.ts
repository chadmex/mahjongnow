import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TABLE_PREFERENCES,
  DEFAULT_THEME_ID,
  DEPTH_LEVEL_VARS,
  FELT_LIST,
  THEME_CONFIGS,
  THEME_LIST,
  TILE_BACK_LIST,
} from './themes';

describe('MahjongNOW Theme & 3D Tile Configuration System', () => {
  it('sets VR Chaos Parlor as default with 3D Table, Club, and Zen themes sharing token keys', () => {
    expect(DEFAULT_THEME_ID).toBe('vr-chaos');
    expect(THEME_LIST.map((t) => t.id)).toEqual(['table-3d', 'vr-chaos', 'club', 'zen']);
    expect(THEME_CONFIGS['table-3d'].perspective).toBe('webgl-3d');
    expect(THEME_CONFIGS['vr-chaos'].perspective).toBe('webgl-3d');
    expect(THEME_CONFIGS.club.perspective).toBe('perspective-3d');
    expect(THEME_CONFIGS.zen.perspective).toBe('top-down');

    const keys3d = Object.keys(THEME_CONFIGS['table-3d'].tokens).sort();
    const clubKeys = Object.keys(THEME_CONFIGS.club.tokens).sort();
    const zenKeys = Object.keys(THEME_CONFIGS.zen.tokens).sort();
    expect(keys3d).toEqual(clubKeys);
    expect(zenKeys).toEqual(clubKeys);
    expect(zenKeys.length).toBeGreaterThan(20);
  });

  it('defines 3D sculpted tile defaults, 4 felt materials, 4 tile back materials, and 3 depth levels', () => {
    expect(DEFAULT_TABLE_PREFERENCES.tileStyle).toBe('sculpted-3d');
    expect(DEFAULT_TABLE_PREFERENCES.feltColor).toBe('crimson');
    expect(DEFAULT_TABLE_PREFERENCES.tileBack).toBe('amber');
    expect(DEFAULT_TABLE_PREFERENCES.soundEnabled).toBe(true);
    expect(FELT_LIST.map((f) => f.id)).toEqual(['crimson', 'emerald', 'navy', 'charcoal']);
    expect(TILE_BACK_LIST.map((m) => m.id)).toEqual(['amber', 'jade', 'cobalt', 'obsidian']);
    expect(Object.keys(DEPTH_LEVEL_VARS)).toEqual(['subtle', 'standard', 'deep']);
  });
});
