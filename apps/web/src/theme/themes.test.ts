import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TABLE_PREFERENCES,
  DEFAULT_THEME_ID,
  DEPTH_LEVEL_VARS,
  FELT_LIST,
  FELT_PRESETS,
  SIGNATURE_TABLES,
  tableSurfaceTokens,
  THEME_CONFIGS,
  THEME_LIST,
  TILE_BACK_LIST,
} from './themes';

describe('MahjongNOW Theme & 3D Tile Configuration System', () => {
  it('provides distinct felt, frame and tile finishes for all four views', () => {
    const tables = Object.values(SIGNATURE_TABLES);
    expect(tables.map(table => table.label)).toEqual(['Jade Palace', 'Midnight Tokyo', 'Golden Macau']);
    expect(new Set(tables.map(table => table.woodHex)).size).toBe(3);
    for (const table of tables) {
      expect(FELT_PRESETS[table.id]).toEqual(table);
      expect(TILE_BACK_LIST.some(back => back.id === table.tileBack)).toBe(true);
      for (const { id } of THEME_LIST) {
        const surface = tableSurfaceTokens(id, table.id);
        expect(surface['--table-felt-pattern']).toContain(table.centerHex);
        expect(surface['--table-frame-bg']).toContain(table.woodHex);
      }
    }
  });

  it('restores original 2D surfaces and trims after a signature finish', () => {
    expect(tableSurfaceTokens('club', 'crimson')).toEqual({});
    expect(tableSurfaceTokens('zen', 'emerald')).toEqual({});
    for (const view of THEME_LIST) {
      for (const table of Object.values(SIGNATURE_TABLES)) {
        const custom = tableSurfaceTokens(view.id, table.id);
        for (const felt of FELT_LIST) {
          const restored = { ...custom, ...view.tokens, ...tableSurfaceTokens(view.id, felt.id) };
          expect(restored).toEqual({ ...view.tokens, ...tableSurfaceTokens(view.id, felt.id) });
          for (const border of ['--table-frame-border', '--rack-border', '--table-center-border']) {
            expect(restored[border]).toBe(view.tokens[border]);
          }
        }
      }
    }
  });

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
