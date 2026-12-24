import React from 'react';
import { formatTileName } from '@mahjongnow/engine/tiles';
import type { TileKind } from '@mahjongnow/engine';
import { useTheme } from '../theme/ThemeContext';
import { TileSvg } from './TileSvg';

export interface MahjongTileProps {
  kind?: TileKind;
  faceDown?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'rack';
  selected?: boolean;
  highlighted?: boolean;
  claimed?: boolean;
  drawn?: boolean;
  entering?: boolean;
  interactive?: boolean;
  /** Undefined inherits global user preference from Table Settings */
  showIndex?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export const MahjongTile = React.memo(function MahjongTile({
  kind,
  faceDown = false,
  size = 'md',
  selected = false,
  highlighted = false,
  claimed = false,
  drawn = false,
  entering = false,
  interactive = false,
  showIndex,
  className = '',
  style,
}: MahjongTileProps) {
  const { prefs } = useTheme();
  const effectiveShowIndex = showIndex ?? prefs.showTileIndices;

  const classes = [
    'mj-tile',
    `mj-tile--${size}`,
    faceDown ? 'mj-tile--back' : 'mj-tile--face',
    selected ? 'is-selected' : '',
    highlighted ? 'is-highlighted' : '',
    claimed ? 'is-claimed' : '',
    drawn ? 'is-drawn' : '',
    entering ? 'is-entering' : '',
    interactive ? 'is-interactive' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span
      className={classes}
      style={style}
      aria-label={faceDown ? 'Hidden tile' : kind ? formatTileName(kind) : undefined}
    >
      {/* Colored acrylic backing slab (bottom layer of authentic 2-tone HK tile) */}
      <span className="mj-tile__back-slab" aria-hidden="true" />
      {/* Bone-ivory extruded body layer */}
      <span className="mj-tile__ivory-slab" aria-hidden="true" />
      {/* Carved & polished face */}
      <span className="mj-tile__body">
        {faceDown || !kind ? (
          <span className="mj-tile__back-inner" aria-hidden="true" />
        ) : (
          <TileSvg kind={kind} showIndex={effectiveShowIndex} />
        )}
      </span>
    </span>
  );
});
