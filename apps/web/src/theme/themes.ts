export type ThemeId = 'table-3d' | 'vr-chaos' | 'club' | 'zen';

export type TileStyleId = 'sculpted-3d' | 'classic-flat';
export type TileBackMaterial = 'jade' | 'cobalt' | 'amber' | 'obsidian';
export type FeltMaterial = 'crimson' | 'emerald' | 'navy' | 'charcoal'
  | 'jade-palace' | 'midnight-tokyo' | 'golden-macau';
export type DepthLevel = 'subtle' | 'standard' | 'deep';
export type TextScaleId = 'normal' | 'large' | 'xlarge';

export const MIN_TABLE_ZOOM = 0.75;
export const MAX_TABLE_ZOOM = 1.6;

export function clampTableZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.round(Math.min(MAX_TABLE_ZOOM, Math.max(MIN_TABLE_ZOOM, value)) * 100) / 100;
}

export const TEXT_SCALE_VARS: Record<TextScaleId, { scale: number; label: string }> = {
  normal: { scale: 1.0, label: 'Standard' },
  large: { scale: 1.14, label: 'Large' },
  xlarge: { scale: 1.28, label: 'XL' },
};

export interface TablePreferences {
  tileStyle: TileStyleId;
  tileBack: TileBackMaterial;
  feltColor: FeltMaterial;
  depthLevel: DepthLevel;
  showTileIndices: boolean;
  soundEnabled: boolean;
  textScale: TextScaleId;
  tableZoom: number;
}

export const DEFAULT_THEME_ID: ThemeId = 'vr-chaos';

export const DEFAULT_TABLE_PREFERENCES: TablePreferences = {
  tileStyle: 'sculpted-3d',
  tileBack: 'amber',
  feltColor: 'crimson',
  depthLevel: 'standard',
  showTileIndices: true,
  soundEnabled: true,
  textScale: 'normal',
  tableZoom: 1,
};

export interface FeltPreset {
  id: FeltMaterial;
  label: string;
  swatch: string;
  centerHex: string;
  edgeHex: string;
  woodHex: string;
}

export const SIGNATURE_TABLES = {
  'jade-palace': {
    id: 'jade-palace', label: 'Jade Palace', tileBack: 'jade',
    swatch: '#11564c', centerHex: '#208273', edgeHex: '#062e2b',
    woodHex: '#985837', trimHex: '#a1ead1',
  },
  'midnight-tokyo': {
    id: 'midnight-tokyo', label: 'Midnight Tokyo', tileBack: 'cobalt',
    swatch: '#282958', centerHex: '#454989', edgeHex: '#12132d',
    woodHex: '#43415e', trimHex: '#f3afdf',
  },
  'golden-macau': {
    id: 'golden-macau', label: 'Golden Macau', tileBack: 'obsidian',
    swatch: '#682137', centerHex: '#912f49', edgeHex: '#390f24',
    woodHex: '#d5a04e', trimHex: '#ffdb80',
  },
} as const satisfies Record<string, FeltPreset & { tileBack: TileBackMaterial; trimHex: string }>;

export const FELT_PRESETS: Record<FeltMaterial, FeltPreset> = {
  ...SIGNATURE_TABLES,
  crimson: {
    id: 'crimson',
    label: 'Red Room',
    swatch: '#7d2f27',
    centerHex: '#8d362d',
    edgeHex: '#5a1e18',
    woodHex: '#c89e64',
  },
  emerald: {
    id: 'emerald',
    label: 'Imperial Jade',
    swatch: '#16523d',
    centerHex: '#1b644b',
    edgeHex: '#0e3729',
    woodHex: '#7e5232',
  },
  navy: {
    id: 'navy',
    label: 'Midnight Navy',
    swatch: '#1c3756',
    centerHex: '#24476e',
    edgeHex: '#12243a',
    woodHex: '#946b42',
  },
  charcoal: {
    id: 'charcoal',
    label: 'Obsidian Felt',
    swatch: '#2c2b29',
    centerHex: '#383633',
    edgeHex: '#1f1e1c',
    woodHex: '#a98253',
  },
};

export function tableSurfaceTokens(theme: ThemeId, material: FeltMaterial): Record<string, string> {
  const felt = FELT_PRESETS[material];
  const signature = Object.values(SIGNATURE_TABLES).find(table => table.id === material);
  // Keep the original paper and baize surfaces for standard 2D boards.
  if (!signature && (theme === 'zen' || theme === 'club')) return {};
  const tokens: Record<string, string> = {
    '--table-felt-bg': felt.swatch,
    '--table-felt-pattern':
      `radial-gradient(ellipse at 50% 42%, ${felt.centerHex} 0%, ${felt.swatch} 58%, ${felt.edgeHex} 100%)`,
  };
  if (signature) {
    tokens['--table-frame-bg'] = `linear-gradient(135deg, ${felt.woodHex}, #211720 45%, ${felt.woodHex})`;
    tokens['--table-frame-border'] = signature.trimHex;
    tokens['--rack-border'] = signature.trimHex;
    tokens['--table-center-border'] = signature.trimHex;
  }
  return tokens;
}

export const FELT_LIST: FeltPreset[] = [
  FELT_PRESETS.crimson,
  FELT_PRESETS.emerald,
  FELT_PRESETS.navy,
  FELT_PRESETS.charcoal,
];

export interface TileBackPreset {
  id: TileBackMaterial;
  label: string;
  swatch: string;
  depthColor: string;
  depthEdge: string;
  backTop: string;
  backBottom: string;
  backBorder: string;
}

export const TILE_BACK_PRESETS: Record<TileBackMaterial, TileBackPreset> = {
  amber: {
    id: 'amber',
    label: 'Walnut Amber',
    swatch: '#7a4b2a',
    depthColor: '#86522d',
    depthEdge: '#5a351b',
    backTop: '#9c6238',
    backBottom: '#6a3f20',
    backBorder: '#492a14',
  },
  jade: {
    id: 'jade',
    label: 'Imperial Jade',
    swatch: '#19694f',
    depthColor: '#19694f',
    depthEdge: '#104936',
    backTop: '#217c5f',
    backBottom: '#134e3b',
    backBorder: '#0d3b2c',
  },
  cobalt: {
    id: 'cobalt',
    label: 'Porcelain Blue',
    swatch: '#1e4e82',
    depthColor: '#1e4e82',
    depthEdge: '#133459',
    backTop: '#2963a1',
    backBottom: '#183e69',
    backBorder: '#102b4a',
  },
  obsidian: {
    id: 'obsidian',
    label: 'Matte Obsidian',
    swatch: '#2a2e33',
    depthColor: '#2d3238',
    depthEdge: '#191c20',
    backTop: '#3c4249',
    backBottom: '#21252a',
    backBorder: '#14171a',
  },
};

export const TILE_BACK_LIST: TileBackPreset[] = [
  TILE_BACK_PRESETS.amber,
  TILE_BACK_PRESETS.jade,
  TILE_BACK_PRESETS.cobalt,
  TILE_BACK_PRESETS.obsidian,
];

export const DEPTH_LEVEL_VARS: Record<
  DepthLevel,
  { rackDepth: string; tableDepth: string; tiltDeg: string; camPitch: number; label: string }
> = {
  subtle: {
    rackDepth: '5px',
    tableDepth: '3px',
    tiltDeg: '6deg',
    camPitch: 0.92,
    label: 'Subtle',
  },
  standard: {
    rackDepth: '8px',
    tableDepth: '4.5px',
    tiltDeg: '12deg',
    camPitch: 0.78,
    label: 'Standard',
  },
  deep: {
    rackDepth: '11px',
    tableDepth: '6px',
    tiltDeg: '17deg',
    camPitch: 0.64,
    label: 'Deep',
  },
};

export interface ThemeConfig {
  id: ThemeId;
  name: string;
  shortLabel: string;
  viewLabel: string;
  perspective: 'webgl-3d' | 'perspective-3d' | 'top-down';
  description: string;
  badge: string;
  /** CSS variables applied directly to :root so adding future themes is purely declarative */
  tokens: Record<string, string>;
}

const SHARED_PARLOR_TOKENS: Record<string, string> = {
  '--bg-app': '#0c0907',
  '--bg-app-radial':
    'radial-gradient(ellipse at 50% 20%, #1d1510 0%, #120d0a 54%, #0a0705 100%)',
  '--bg-surface': '#16110e',
  '--bg-surface-elevated': '#211914',
  '--bg-surface-muted': '#100c09',
  '--border-subtle': 'rgba(212, 166, 83, 0.16)',
  '--border-strong': 'rgba(212, 166, 83, 0.34)',
  '--text-primary': '#f3ead8',
  '--text-secondary': '#c5b8a2',
  '--text-muted': '#8f816d',
  '--accent-primary': '#c43025',
  '--accent-primary-hover': '#ab271d',
  '--accent-primary-fg': '#fbf5ea',
  '--accent-warm': '#c43025',
  '--accent-gold': '#d4a653',
  '--accent-gold-bg': 'rgba(212, 166, 83, 0.14)',
  '--stamp-ink': '#c43025',
  '--stamp-bg': 'rgba(196, 48, 37, 0.14)',
  '--landing-card-bg': '#17110d',
  '--landing-card-hover': '#221a14',
  '--landing-card-highlight': 'rgba(243, 234, 216, 0.06)',
  '--landing-aura-primary': 'rgba(196, 48, 37, 0.11)',
  '--landing-aura-secondary': 'rgba(30, 117, 86, 0.10)',
  '--landing-brass-line': 'rgba(212, 166, 83, 0.24)',
  '--landing-chaos-glow': 'rgba(196, 48, 37, 0.18)',
  '--table-frame-bg':
    'linear-gradient(155deg, #633e22 0%, #432714 38%, #54331b 68%, #2a170b 100%)',
  '--table-frame-border': 'rgba(212, 166, 83, 0.42)',
  '--table-felt-bg': '#6e2620',
  '--table-felt-pattern':
    'radial-gradient(ellipse at 50% 42%, rgba(154, 58, 46, 0.36) 0%, rgba(102, 34, 27, 0.74) 66%, rgba(62, 19, 15, 0.96) 100%)',
  '--table-center-bg': '#17120e',
  '--table-center-border': 'rgba(212, 166, 83, 0.38)',
  '--tile-face-bg': 'linear-gradient(180deg, #fcf7ec 0%, #eee2cb 100%)',
  '--tile-face-border': '#d2c4a8',
  '--tile-ivory-side': '#dfd0b3',
  '--tile-shadow': '0 4px 10px rgba(0, 0, 0, 0.48), 0 1px 2px rgba(0, 0, 0, 0.36)',
  '--tile-shadow-hover': '0 14px 26px rgba(0, 0, 0, 0.6)',
  '--tile-shadow-selected':
    '0 18px 34px rgba(0, 0, 0, 0.68), 0 0 0 1.5px rgba(212, 166, 83, 0.85)',
  '--rack-bg': 'linear-gradient(180deg, #241b15 0%, #140f0b 100%)',
  '--rack-border': 'rgba(212, 166, 83, 0.28)',
  '--hud-bg': 'rgba(16, 12, 9, 0.94)',
  '--modal-backdrop': 'rgba(8, 6, 5, 0.82)',
  '--focus-ring': '#d4a653',
};

const VR_CHAOS_TOKENS: Record<string, string> = {
  ...SHARED_PARLOR_TOKENS,
  '--bg-app': '#0f0a09',
  '--bg-app-radial':
    'radial-gradient(ellipse at 50% 22%, #221412 0%, #110b0a 58%, #090605 100%)',
  '--accent-primary': '#c43025',
  '--accent-primary-hover': '#ab271d',
  '--landing-aura-primary': 'rgba(196, 48, 37, 0.16)',
  '--landing-aura-secondary': 'rgba(212, 166, 83, 0.10)',
  '--landing-chaos-glow': 'rgba(196, 48, 37, 0.24)',
};

export const THEME_CONFIGS: Record<ThemeId, ThemeConfig> = {
  'table-3d': {
    id: 'table-3d',
    name: 'Parlor Classic',
    shortLabel: 'Classic',
    viewLabel: 'Classic 3D',
    perspective: 'webgl-3d',
    description:
      'Focused 1990s Kowloon 3D mahogany table with steady overhead camera, carved tiles, and crisp acoustics.',
    badge: 'Classic · 3D',
    tokens: SHARED_PARLOR_TOKENS,
  },
  'vr-chaos': {
    id: 'vr-chaos',
    name: 'Backroom Chaos',
    shortLabel: 'Chaos',
    viewLabel: 'Backroom 3D',
    perspective: 'webgl-3d',
    description:
      'Interactive 3D parlor with seated regulars, table flips, grabbable props, chalkboard, and freeroam.',
    badge: 'Default · Backroom',
    tokens: VR_CHAOS_TOKENS,
  },
  club: {
    id: 'club',
    name: 'Club Mode',
    shortLabel: 'Club',
    viewLabel: 'Parlor',
    perspective: 'perspective-3d',
    description: 'Clean walnut parlor board with emerald baize felt and rectangular perimeter.',
    badge: 'Optional · Parlor',
    tokens: {
      '--bg-app': '#0f1412',
      '--bg-app-radial':
        'radial-gradient(ellipse at 50% 18%, #1d2b24 0%, #121815 58%, #0b0e0d 100%)',
      '--bg-surface': '#191f1c',
      '--bg-surface-elevated': '#212925',
      '--bg-surface-muted': '#131815',
      '--border-subtle': 'rgba(218, 198, 158, 0.14)',
      '--border-strong': 'rgba(218, 198, 158, 0.28)',
      '--text-primary': '#f2ece0',
      '--text-secondary': '#bfb9ab',
      '--text-muted': '#8f9184',
      '--accent-primary': '#1e7256',
      '--accent-primary-hover': '#175c45',
      '--accent-primary-fg': '#f7f4ec',
      '--accent-warm': '#c43a2d',
      '--accent-gold': '#cfa556',
      '--accent-gold-bg': 'rgba(207, 165, 86, 0.14)',
      '--stamp-ink': '#eb6354',
      '--stamp-bg': 'rgba(214, 58, 43, 0.13)',
      '--landing-card-bg': 'rgba(23, 30, 26, 0.85)',
      '--landing-card-hover': 'rgba(30, 39, 34, 0.95)',
      '--landing-card-highlight': 'rgba(235, 248, 240, 0.08)',
      '--landing-aura-primary': 'rgba(33, 121, 92, 0.24)',
      '--landing-aura-secondary': 'rgba(207, 165, 86, 0.1)',
      '--landing-brass-line': 'rgba(207, 165, 86, 0.36)',
      '--landing-chaos-glow': 'rgba(216, 102, 52, 0.16)',
      '--table-frame-bg':
        'linear-gradient(155deg, #5c3a23 0%, #3d2414 38%, #4c2d19 68%, #2a170c 100%)',
      '--table-frame-border': 'rgba(207, 165, 86, 0.36)',
      '--table-felt-bg': '#154a38',
      '--table-felt-pattern':
        'radial-gradient(ellipse at 50% 42%, rgba(36, 114, 86, 0.34) 0%, rgba(16, 61, 45, 0.72) 66%, rgba(9, 38, 28, 0.96) 100%)',
      '--table-center-bg': '#10241c',
      '--table-center-border': 'rgba(207, 165, 86, 0.32)',
      '--tile-face-bg': 'linear-gradient(180deg, #fffdf7 0%, #f3ead7 100%)',
      '--tile-face-border': '#d7ccb4',
      '--tile-ivory-side': '#e2d5bc',
      '--tile-shadow': '0 4px 9px rgba(0, 0, 0, 0.44), 0 1px 2px rgba(0, 0, 0, 0.32)',
      '--tile-shadow-hover': '0 14px 26px rgba(0, 0, 0, 0.56)',
      '--tile-shadow-selected':
        '0 18px 34px rgba(0, 0, 0, 0.64), 0 0 0 1.5px rgba(207, 165, 86, 0.65)',
      '--rack-bg': 'linear-gradient(180deg, #362113 0%, #24150c 100%)',
      '--rack-border': 'rgba(207, 165, 86, 0.34)',
      '--hud-bg': 'rgba(18, 22, 20, 0.9)',
      '--modal-backdrop': 'rgba(8, 10, 9, 0.74)',
      '--focus-ring': '#cfa556',
    },
  },
  zen: {
    id: 'zen',
    name: 'Zen Mode',
    shortLabel: 'Zen',
    viewLabel: 'Top-Down',
    perspective: 'top-down',
    description: 'Warm washi paper surface, crisp sumi ink typography, flat top-down geometry.',
    badge: 'Optional · 2D',
    tokens: {
      '--bg-app': '#f2ede3',
      '--bg-app-radial':
        'radial-gradient(circle at 50% 0%, #faf7f0 0%, #efe9dc 78%, #e8e0d0 100%)',
      '--bg-surface': '#fbf9f4',
      '--bg-surface-elevated': '#f4efe5',
      '--bg-surface-muted': '#e6dfd2',
      '--border-subtle': 'rgba(34, 30, 24, 0.12)',
      '--border-strong': 'rgba(34, 30, 24, 0.24)',
      '--text-primary': '#1c1915',
      '--text-secondary': '#4f4940',
      '--text-muted': '#6e665b',
      '--accent-primary': '#1b5e47',
      '--accent-primary-hover': '#134936',
      '--accent-primary-fg': '#faf8f3',
      '--accent-warm': '#b63125',
      '--accent-gold': '#8c5f14',
      '--accent-gold-bg': 'rgba(140, 95, 20, 0.11)',
      '--stamp-ink': '#a82419',
      '--stamp-bg': 'rgba(168, 36, 25, 0.08)',
      '--landing-card-bg': 'rgba(252, 250, 245, 0.92)',
      '--landing-card-hover': '#ffffff',
      '--landing-card-highlight': 'rgba(255, 255, 255, 0.95)',
      '--landing-aura-primary': 'rgba(212, 178, 120, 0.16)',
      '--landing-aura-secondary': 'rgba(27, 94, 71, 0.07)',
      '--landing-brass-line': 'rgba(140, 95, 20, 0.28)',
      '--landing-chaos-glow': 'rgba(182, 49, 37, 0.1)',
      '--table-frame-bg':
        'linear-gradient(155deg, #e7dcc8 0%, #d4c6ac 52%, #c7b699 100%)',
      '--table-frame-border': 'rgba(34, 30, 24, 0.18)',
      '--table-felt-bg': '#f6f2e9',
      '--table-felt-pattern':
        'radial-gradient(circle at 50% 45%, rgba(255, 255, 255, 0.55) 0%, rgba(196, 187, 171, 0.14) 100%)',
      '--table-center-bg': '#fbf9f4',
      '--table-center-border': 'rgba(34, 30, 24, 0.16)',
      '--tile-face-bg': 'linear-gradient(180deg, #fffefb 0%, #f5efe3 100%)',
      '--tile-face-border': '#d4cbb9',
      '--tile-ivory-side': '#e4dac7',
      '--tile-shadow': '0 2px 4px rgba(28, 24, 18, 0.12)',
      '--tile-shadow-hover': '0 9px 18px rgba(28, 24, 18, 0.18)',
      '--tile-shadow-selected': '0 13px 24px rgba(27, 94, 71, 0.24)',
      '--rack-bg': 'rgba(247, 243, 234, 0.96)',
      '--rack-border': 'rgba(34, 30, 24, 0.18)',
      '--hud-bg': 'rgba(248, 245, 238, 0.92)',
      '--modal-backdrop': 'rgba(24, 21, 17, 0.52)',
      '--focus-ring': '#1b5e47',
    },
  },
};

export const THEME_LIST: ThemeConfig[] = [
  THEME_CONFIGS['table-3d'],
  THEME_CONFIGS['vr-chaos'],
  THEME_CONFIGS.club,
  THEME_CONFIGS.zen,
];
