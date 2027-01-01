import React from 'react';
import { getTileRank, getTileSuit, isDragonTile, isWindTile } from '@mahjongnow/engine/tiles';
import type { TileKind } from '@mahjongnow/engine';

const CHINESE_NUMERALS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;

const INK = '#12100e';
const RED = '#8e1612';
const GREEN = '#0b5336';
const BLUE = '#0e3263';

function renderDot(cx: number, cy: number, r: number, color: string, key: string) {
  return (
    <g key={key}>
      <circle cx={cx} cy={cy} r={r} fill={color} />
      <circle cx={cx} cy={cy} r={r * 0.62} fill="none" stroke="#fbf7ee" strokeWidth={r * 0.19} />
      <circle cx={cx} cy={cy} r={r * 0.25} fill="#fbf7ee" />
    </g>
  );
}

function renderDots(rank: number) {
  if (rank === 1) {
    return (
      <g>
        <circle cx={32} cy={44} r={19.5} fill={RED} opacity={0.08} />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg, i) => {
          const rad = (deg * Math.PI) / 180;
          const px = 32 + Math.cos(rad) * 14.5;
          const py = 44 + Math.sin(rad) * 14.5;
          return (
            <g key={deg}>
              <circle cx={px} cy={py} r={3.4} fill={i % 2 === 0 ? GREEN : BLUE} />
              <circle cx={px} cy={py} r={1.4} fill="#fbf7ee" />
            </g>
          );
        })}
        <circle cx={32} cy={44} r={12.8} fill="none" stroke={GREEN} strokeWidth={1.3} />
        <circle cx={32} cy={44} r={10.8} fill={RED} />
        <circle cx={32} cy={44} r={6.6} fill="none" stroke="#fbf7ee" strokeWidth={1.5} />
        <circle cx={32} cy={44} r={2.8} fill="#fbf7ee" />
      </g>
    );
  }

  const layouts: Record<number, [number, number, number, string][]> = {
    2: [
      [32, 30, 8.4, BLUE],
      [32, 58, 8.4, GREEN],
    ],
    3: [
      [20, 26, 7.3, BLUE],
      [32, 44, 7.3, RED],
      [44, 62, 7.3, GREEN],
    ],
    4: [
      [21, 30, 7.5, BLUE],
      [43, 30, 7.5, GREEN],
      [21, 58, 7.5, GREEN],
      [43, 58, 7.5, BLUE],
    ],
    5: [
      [19, 26, 6.8, BLUE],
      [45, 26, 6.8, GREEN],
      [32, 44, 7.0, RED],
      [19, 62, 6.8, GREEN],
      [45, 62, 6.8, BLUE],
    ],
    6: [
      [21, 24, 6.5, GREEN],
      [43, 24, 6.5, GREEN],
      [21, 46, 6.5, RED],
      [43, 46, 6.5, RED],
      [21, 64, 6.5, RED],
      [43, 64, 6.5, RED],
    ],
    7: [
      [18, 22, 5.7, GREEN],
      [32, 26, 5.7, GREEN],
      [46, 30, 5.7, GREEN],
      [21, 48, 6.2, RED],
      [43, 48, 6.2, RED],
      [21, 64, 6.2, RED],
      [43, 64, 6.2, RED],
    ],
    8: [
      [21, 22, 5.7, BLUE],
      [43, 22, 5.7, BLUE],
      [21, 37, 5.7, BLUE],
      [43, 37, 5.7, BLUE],
      [21, 52, 5.7, BLUE],
      [43, 52, 5.7, BLUE],
      [21, 67, 5.7, BLUE],
      [43, 67, 5.7, BLUE],
    ],
    9: [
      [17, 24, 5.7, GREEN],
      [32, 24, 5.7, GREEN],
      [47, 24, 5.7, GREEN],
      [17, 44, 5.7, RED],
      [32, 44, 5.7, RED],
      [47, 44, 5.7, RED],
      [17, 64, 5.7, BLUE],
      [32, 64, 5.7, BLUE],
      [47, 64, 5.7, BLUE],
    ],
  };

  return <g>{(layouts[rank] ?? []).map(([x, y, r, c], i) => renderDot(x, y, r, c, `d-${i}`))}</g>;
}

function renderStalk(x: number, y: number, h: number, color: string, key: string, rotate = 0) {
  const w = 6.4;
  const cx = x;
  const cy = y + h / 2;
  return (
    <g key={key} transform={rotate ? `rotate(${rotate} ${cx} ${cy})` : undefined}>
      <rect x={x - w / 2} y={y} width={w} height={h} rx={3} fill={color} />
      <rect x={x - w / 2 - 1} y={y + h * 0.44} width={w + 2} height={2.2} rx={1} fill="#fbf7ee" />
      <line x1={x} y1={y + 2.5} x2={x} y2={y + h - 2.5} stroke="#fbf7ee" strokeWidth={0.9} opacity={0.45} />
    </g>
  );
}

function renderBamboo(rank: number) {
  if (rank === 1) {
    return (
      <g>
        <circle cx={32} cy={45} r={17.5} fill={GREEN} opacity={0.1} />
        <path
          d="M21 56 C22 43, 29 35, 40 33 C44 32, 47 34, 45 38 C43 42, 39 45, 39 50 C39 56, 33 61, 24 61 Z"
          fill={GREEN}
        />
        <path
          d="M28 53 C32 48, 37 45, 43 45 C40 52, 34 57, 26 58 Z"
          fill={RED}
        />
        <circle cx={36.5} cy={37.5} r={1.8} fill="#fbf7ee" />
        <path d="M44 34 L50 32 L45 37 Z" fill={RED} />
        <path d="M17 59 L25 56 L22 63 Z" fill={BLUE} />
      </g>
    );
  }

  const layouts: Record<number, [number, number, number, string, number?][]> = {
    2: [
      [32, 20, 22, BLUE],
      [32, 48, 22, GREEN],
    ],
    3: [
      [32, 19, 21, BLUE],
      [21, 47, 22, GREEN],
      [43, 47, 22, GREEN],
    ],
    4: [
      [21, 20, 21, BLUE],
      [43, 20, 21, GREEN],
      [21, 48, 21, GREEN],
      [43, 48, 21, BLUE],
    ],
    5: [
      [18, 20, 21, GREEN],
      [46, 20, 21, BLUE],
      [32, 34, 21, RED],
      [18, 48, 21, BLUE],
      [46, 48, 21, GREEN],
    ],
    6: [
      [18, 21, 20, GREEN],
      [32, 21, 20, GREEN],
      [46, 21, 20, GREEN],
      [18, 48, 20, BLUE],
      [32, 48, 20, BLUE],
      [46, 48, 20, BLUE],
    ],
    7: [
      [32, 17, 15, RED],
      [18, 36, 15, BLUE],
      [32, 36, 15, GREEN],
      [46, 36, 15, BLUE],
      [18, 55, 15, GREEN],
      [32, 55, 15, BLUE],
      [46, 55, 15, GREEN],
    ],
    8: [
      [17, 18, 17, GREEN],
      [32, 21, 16, GREEN, -24],
      [32, 21, 16, GREEN, 24],
      [47, 18, 17, GREEN],
      [17, 51, 17, BLUE],
      [32, 49, 16, BLUE, 24],
      [32, 49, 16, BLUE, -24],
      [47, 51, 17, BLUE],
    ],
    9: [
      [17, 18, 15, RED],
      [32, 18, 15, BLUE],
      [47, 18, 15, GREEN],
      [17, 37, 15, RED],
      [32, 37, 15, BLUE],
      [47, 37, 15, GREEN],
      [17, 56, 15, RED],
      [32, 56, 15, BLUE],
      [47, 56, 15, GREEN],
    ],
  };

  return (
    <g>
      {(layouts[rank] ?? []).map(([x, y, h, c, rot], i) => renderStalk(x, y, h, c, `b-${i}`, rot))}
    </g>
  );
}

function renderCharacter(rank: number) {
  return (
    <g textAnchor="middle">
      <text
        x={32}
        y={39}
        fill={INK}
        fontSize={22.5}
        fontWeight={700}
        fontFamily="'Noto Serif TC', 'Songti SC', Georgia, serif"
      >
        {CHINESE_NUMERALS[rank]}
      </text>
      <text
        x={32}
        y={67}
        fill={RED}
        fontSize={23.5}
        fontWeight={700}
        fontFamily="'Noto Serif TC', 'Songti SC', Georgia, serif"
      >
        萬
      </text>
    </g>
  );
}

function renderWind(kind: 'E' | 'S' | 'W' | 'N') {
  const glyph = kind === 'E' ? '東' : kind === 'S' ? '南' : kind === 'W' ? '西' : '北';
  return (
    <g textAnchor="middle">
      <text
        x={32}
        y={56}
        fill={INK}
        fontSize={35}
        fontWeight={700}
        fontFamily="'Noto Serif TC', 'Songti SC', Georgia, serif"
      >
        {glyph}
      </text>
    </g>
  );
}

function renderDragon(kind: 'C' | 'F' | 'B') {
  if (kind === 'B') {
    return (
      <g>
        <rect
          x={13}
          y={20}
          width={38}
          height={48}
          rx={4.5}
          fill="rgba(14, 50, 99, 0.05)"
          stroke={BLUE}
          strokeWidth={3.8}
        />
        <rect
          x={18.5}
          y={25.5}
          width={27}
          height={37}
          rx={2.5}
          fill="none"
          stroke={BLUE}
          strokeWidth={1.85}
          strokeDasharray="4.2 2.4"
          opacity={0.9}
        />
        <path
          d="M21 33 V28 H26 M38 28 H43 V33 M21 55 V60 H26 M38 60 H43 V55"
          fill="none"
          stroke={BLUE}
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.88}
        />
      </g>
    );
  }

  const glyph = kind === 'C' ? '中' : '發';
  const color = kind === 'C' ? RED : GREEN;
  return (
    <g textAnchor="middle">
      <text
        x={32}
        y={57}
        fill={color}
        fontSize={37}
        fontWeight={700}
        fontFamily="'Noto Serif TC', 'Songti SC', Georgia, serif"
      >
        {glyph}
      </text>
    </g>
  );
}

export function getCornerLabel(kind: TileKind): { text: string; color: string } {
  if (isWindTile(kind)) return { text: kind, color: INK };
  if (isDragonTile(kind)) {
    return kind === 'C'
      ? { text: 'R', color: RED }
      : kind === 'F'
        ? { text: 'G', color: GREEN }
        : { text: 'Wh', color: BLUE };
  }
  const rank = getTileRank(kind)!;
  const suit = getTileSuit(kind)!;
  if (suit === 'm') return { text: `${rank}W`, color: RED };
  if (suit === 'p') return { text: `${rank}D`, color: BLUE };
  return { text: `${rank}B`, color: GREEN };
}

export const TileSvg = React.memo(function TileSvg({
  kind,
  showIndex = true,
}: {
  kind: TileKind;
  showIndex?: boolean;
}) {
  const suit = getTileSuit(kind);
  const rank = getTileRank(kind);
  const corner = getCornerLabel(kind);

  return (
    <svg viewBox="0 0 64 84" className="mj-tile-svg" aria-hidden="true">
      {showIndex && (
        <text
          x={5.5}
          y={14.5}
          fill={corner.color}
          fontSize={12}
          fontWeight={700}
          fontFamily="'IBM Plex Mono', var(--font-mono), ui-monospace, monospace"
          opacity={0.92}
        >
          {corner.text}
        </text>
      )}
      <g transform={showIndex ? undefined : 'translate(0, -1.5)'}>
        {suit === 'm' && rank !== null && renderCharacter(rank)}
        {suit === 'p' && rank !== null && renderDots(rank)}
        {suit === 's' && rank !== null && renderBamboo(rank)}
        {isWindTile(kind) && renderWind(kind)}
        {isDragonTile(kind) && renderDragon(kind)}
      </g>
    </svg>
  );
});
