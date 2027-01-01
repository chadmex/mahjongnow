import React from 'react';
import { ANIMAL_LABELS, ORAMA_FLOWER_LABELS } from '@mahjongnow/engine/tiles';
import type { AnimalKind, OramaFlowerKind, WindCode } from '@mahjongnow/engine';

export type BonusTileKind = AnimalKind | OramaFlowerKind;

const INK = '#12100e';
const RED = '#8e1612';
const GREEN = '#0b5336';
const BLUE = '#0e3263';
const GOLD = '#9c6314';
const IVORY = '#f5eee0';

export function isAnimalBonusKind(kind: BonusTileKind): kind is AnimalKind {
  return kind === 'cat' || kind === 'mouse' || kind === 'rooster' || kind === 'centipede';
}

export function isSeatMatchingFlower(flower: OramaFlowerKind, seatWind?: WindCode | null): boolean {
  if (!seatWind) return false;
  const seatNum = seatWind === 'E' ? 1 : seatWind === 'S' ? 2 : seatWind === 'W' ? 3 : 4;
  return ORAMA_FLOWER_LABELS[flower].num === seatNum;
}

export function getBonusTileTooltip(kind: BonusTileKind, isSeatMatch = false): string {
  if (isAnimalBonusKind(kind)) {
    const info = ANIMAL_LABELS[kind];
    return `${info.en} (${info.zh}) · Animal Bonus (+1 Tai)`;
  }
  const info = ORAMA_FLOWER_LABELS[kind];
  return `${info.zh} · ${info.en}${isSeatMatch ? ' ★ Seat Match (+1)' : ''}`;
}

function renderAnimalArtwork(kind: AnimalKind) {
  if (kind === 'cat') {
    return (
      <g>
        {/* Subtle porcelain halo */}
        <circle cx={32} cy={47} r={18.5} fill={GREEN} opacity={0.09} />
        {/* Curled upright tail */}
        <path
          d="M44 59 C52 58, 55 48, 50 40 C48 37, 45 38, 46 41 C49 46, 48 53, 42 54"
          fill="none"
          stroke={GREEN}
          strokeWidth={3.6}
          strokeLinecap="round"
        />
        {/* Seated body */}
        <path
          d="M20 62 C19 52, 23 44, 32 44 C41 44, 45 52, 44 62 Z"
          fill={GREEN}
        />
        {/* Head + pointed ears */}
        <path
          d="M22 39 L21 29 L28 34 C30.5 33.2, 33.5 33.2, 36 34 L43 29 L42 39 C43.5 42, 42 47, 32 48 C22 47, 20.5 42, 22 39 Z"
          fill={BLUE}
        />
        {/* Inner ears */}
        <polygon points="23.2,36 22.8,31.5 26.8,34.5" fill={RED} opacity={0.85} />
        <polygon points="40.8,36 41.2,31.5 37.2,34.5" fill={RED} opacity={0.85} />
        {/* Carved ivory eyes & vermilion nose */}
        <circle cx={27.5} cy={40.2} r={2} fill={IVORY} />
        <circle cx={27.8} cy={40.2} r={0.95} fill={INK} />
        <circle cx={36.5} cy={40.2} r={2} fill={IVORY} />
        <circle cx={36.2} cy={40.2} r={0.95} fill={INK} />
        <polygon points="30.4,43 33.6,43 32,44.9" fill={RED} />
        {/* Whiskers */}
        <path d="M16 41 L23 42 M16 44.5 L23 44 M41 42 L48 41 M41 44 L48 44.5" stroke={INK} strokeWidth={1.05} strokeLinecap="round" opacity={0.78} />
        {/* Cinnabar collar & gold bell */}
        <path d="M24 47.5 Q32 50.5 40 47.5" fill="none" stroke={RED} strokeWidth={2.5} strokeLinecap="round" />
        <circle cx={32} cy={50.5} r={2.3} fill={GOLD} />
      </g>
    );
  }

  if (kind === 'mouse') {
    return (
      <g>
        <circle cx={32} cy={48} r={18.5} fill={BLUE} opacity={0.09} />
        {/* Long curling tail */}
        <path
          d="M44 57 C52 57, 54 49, 49 46 C46 44.5, 45 47.5, 48 49"
          fill="none"
          stroke={RED}
          strokeWidth={2.4}
          strokeLinecap="round"
        />
        {/* Round mouse ears */}
        <circle cx={26} cy={35} r={6.4} fill={BLUE} />
        <circle cx={26} cy={35} r={3.6} fill={RED} opacity={0.75} />
        <circle cx={36} cy={35.5} r={5.4} fill={BLUE} />
        <circle cx={36} cy={35.5} r={2.9} fill={RED} opacity={0.75} />
        {/* Plump arched body & tapered snout */}
        <path
          d="M15 51 C19 44, 24 40, 32 41 C42 41, 47 48, 46 57 C45 61, 38 62, 28 62 C21 62, 16 58, 15 51 Z"
          fill={BLUE}
        />
        {/* Ivory belly highlight */}
        <ellipse cx={33} cy={55.5} rx={7.5} ry={4} fill={IVORY} opacity={0.28} />
        {/* Bright eye & vermilion nose */}
        <circle cx={23.5} cy={47.5} r={2} fill={IVORY} />
        <circle cx={23} cy={47.5} r={1} fill={INK} />
        <circle cx={15} cy={51.5} r={2.2} fill={RED} />
        {/* Whiskers */}
        <path d="M11 49.5 L16 51 M11.5 54 L16.5 52.8" stroke={INK} strokeWidth={1} strokeLinecap="round" />
        {/* Tiny paws */}
        <ellipse cx={24} cy={62.2} rx={3.2} ry={1.6} fill={GOLD} />
        <ellipse cx={38} cy={62.2} rx={3.2} ry={1.6} fill={GOLD} />
      </g>
    );
  }

  if (kind === 'rooster') {
    return (
      <g>
        <circle cx={32} cy={48} r={18.5} fill={RED} opacity={0.08} />
        {/* Sweeping emerald & cobalt tail plumes */}
        <path d="M39 46 C49 34, 54 37, 50 47 C47 52, 43 52, 39 51 Z" fill={GREEN} />
        <path d="M40 49 C51 42, 55 48, 49 54 C46 57, 42 56, 39 54 Z" fill={BLUE} />
        {/* Bold crimson comb */}
        <path
          d="M21 35 C20 30, 24 28, 26 32 C27 27, 32 28, 32 33 C34 30, 37 32, 34 37 Z"
          fill={RED}
        />
        {/* Arched rooster body & neck */}
        <path
          d="M21 43 C21 36, 28 34, 31 39 C33 44, 38 45, 43 47 C44 54, 38 60, 29 60 C22 60, 18 54, 21 43 Z"
          fill={GREEN}
        />
        {/* Crimson wing accent */}
        <path d="M26 48 C31 46, 38 48, 40 53 C35 56, 28 56, 25 52 Z" fill={RED} />
        {/* Golden beak & crimson wattle */}
        <polygon points="14.5,41 21.5,38.5 21.5,43" fill={GOLD} />
        <ellipse cx={21} cy={45.2} rx={2.2} ry={3} fill={RED} />
        {/* Eye */}
        <circle cx={24.5} cy={39.5} r={1.8} fill={IVORY} />
        <circle cx={24.2} cy={39.5} r={0.9} fill={INK} />
        {/* Legs */}
        <path d="M28 59.5 L27 65 M24 65 L30 65 M34 59.5 L35 65 M32 65 L38 65" stroke={GOLD} strokeWidth={1.8} strokeLinecap="round" />
      </g>
    );
  }

  // centipede (蜈蚣)
  return (
    <g>
      <circle cx={32} cy={48} r={18.5} fill={GOLD} opacity={0.11} />
      {/* S-curved body spine & alternating carved segments */}
      {[
        { cx: 24, cy: 33, r: 4.5, c: RED },
        { cx: 30, cy: 36.5, r: 4.2, c: GOLD },
        { cx: 36, cy: 40.5, r: 4.4, c: RED },
        { cx: 38.5, cy: 46.5, r: 4.5, c: GOLD },
        { cx: 34, cy: 52, r: 4.3, c: RED },
        { cx: 27.5, cy: 55.5, r: 4.1, c: GOLD },
        { cx: 24.5, cy: 60.5, r: 3.6, c: RED },
      ].map((seg, i) => (
        <g key={i}>
          {/* Paired fine carved legs */}
          <line
            x1={seg.cx - seg.r - 4.2}
            y1={seg.cy - 1.5}
            x2={seg.cx + seg.r + 4.2}
            y2={seg.cy + 1.5}
            stroke={INK}
            strokeWidth={1.25}
            strokeLinecap="round"
            opacity={0.72}
          />
          <circle cx={seg.cx} cy={seg.cy} r={seg.r} fill={seg.c} stroke={IVORY} strokeWidth={0.9} />
          <circle cx={seg.cx} cy={seg.cy} r={1.3} fill={IVORY} opacity={0.7} />
        </g>
      ))}
      {/* Curved antennae on head */}
      <path
        d="M21 30 Q16 25 18 22 M25 29 Q27 23 32 23"
        fill="none"
        stroke={RED}
        strokeWidth={1.6}
        strokeLinecap="round"
      />
      {/* Eyes on head segment */}
      <circle cx={22.2} cy={32.4} r={1.1} fill={IVORY} />
      <circle cx={25.2} cy={31.6} r={1.1} fill={IVORY} />
      {/* Twin tail pincers */}
      <path d="M23 63.5 L20 67.5 M26 63.5 L29.5 67" stroke={RED} strokeWidth={1.5} strokeLinecap="round" />
    </g>
  );
}

function renderFlowerArtwork(kind: OramaFlowerKind) {
  switch (kind) {
    case 'f_r1': // 春 Spring — 5-petal vermilion peach/plum blossom + sprouting green leaf
      return (
        <g>
          <circle cx={32} cy={50} r={18} fill={RED} opacity={0.08} />
          {/* Sprouting jade leaves */}
          <path d="M18 61 C18 53, 25 51, 29 55 C26 60, 21 62, 18 61 Z" fill={GREEN} />
          <path d="M46 61 C46 53, 39 51, 35 55 C38 60, 43 62, 46 61 Z" fill={GREEN} />
          {/* 5 carved petals */}
          {[0, 72, 144, 216, 288].map((deg) => {
            const rad = ((deg - 90) * Math.PI) / 180;
            const px = 32 + Math.cos(rad) * 10.2;
            const py = 49 + Math.sin(rad) * 10.2;
            return <circle key={deg} cx={px} cy={py} r={6.8} fill={RED} stroke={IVORY} strokeWidth={1} />;
          })}
          <circle cx={32} cy={49} r={5.2} fill={GOLD} />
          <circle cx={32} cy={49} r={2.2} fill={IVORY} />
        </g>
      );

    case 'f_r2': // 夏 Summer — Sacred crimson lotus above jade lily pad
      return (
        <g>
          <circle cx={32} cy={50} r={18} fill={GREEN} opacity={0.08} />
          {/* Jade lily pad */}
          <ellipse cx={32} cy={60} rx={16.5} ry={6} fill={GREEN} />
          <path d="M32 60 L45 57" stroke={IVORY} strokeWidth={1.3} opacity={0.7} />
          {/* Outer lotus petals */}
          <path d="M32 57 C21 56, 15 47, 19 40 C24 44, 28 49, 32 57 Z" fill={RED} opacity={0.85} />
          <path d="M32 57 C43 56, 49 47, 45 40 C40 44, 36 49, 32 57 Z" fill={RED} opacity={0.85} />
          {/* Inner lotus petals */}
          <path d="M32 57 C24 52, 23 41, 27 36 C30 41, 32 48, 32 57 Z" fill={RED} stroke={IVORY} strokeWidth={0.8} />
          <path d="M32 57 C40 52, 41 41, 37 36 C34 41, 32 48, 32 57 Z" fill={RED} stroke={IVORY} strokeWidth={0.8} />
          {/* Center crown petal */}
          <path d="M32 33 C37 40, 37 50, 32 57 C27 50, 27 40, 32 33 Z" fill="#c73228" stroke={IVORY} strokeWidth={0.9} />
          <circle cx={32} cy={49} r={2.4} fill={GOLD} />
        </g>
      );

    case 'f_r3': // 秋 Autumn — Carved amber/vermilion maple leaf & harvest moon
      return (
        <g>
          <circle cx={32} cy={48} r={16.5} fill={GOLD} opacity={0.14} />
          <path
            d="M32 32 L35.5 41.5 L44.5 38 L40.5 46.5 L48 51.5 L38.5 54 L40 60 L32 56 L24 60 L25.5 54 L16 51.5 L23.5 46.5 L19.5 38 L28.5 41.5 Z"
            fill={RED}
            stroke={GOLD}
            strokeWidth={1.1}
            strokeLinejoin="round"
          />
          {/* Leaf veins & stem */}
          <path
            d="M32 37 L32 66 M32 48 L22 44 M32 48 L42 44 M32 52 L24 54 M32 52 L40 54"
            stroke={IVORY}
            strokeWidth={1.15}
            strokeLinecap="round"
            opacity={0.85}
          />
          <line x1={32} y1={56} x2={32} y2={66.5} stroke={GOLD} strokeWidth={2.2} strokeLinecap="round" />
        </g>
      );

    case 'f_r4': // 冬 Winter — Carved crimson & cobalt snow-blossom crystal
      return (
        <g>
          <circle cx={32} cy={50} r={17.5} fill={BLUE} opacity={0.09} />
          {[0, 60, 120].map((deg) => (
            <g key={deg} transform={`rotate(${deg} 32 50)`}>
              <line x1={32} y1={33} x2={32} y2={67} stroke={BLUE} strokeWidth={2.4} strokeLinecap="round" />
              <path d="M27.5 38 L32 42 L36.5 38 M27.5 62 L32 58 L36.5 62" fill="none" stroke={BLUE} strokeWidth={1.7} strokeLinecap="round" />
            </g>
          ))}
          <polygon points="32,42.5 38.5,50 32,57.5 25.5,50" fill={RED} stroke={IVORY} strokeWidth={1} />
          <circle cx={32} cy={50} r={2.6} fill={IVORY} />
        </g>
      );

    case 'f_b1': // 梅 Plum — Curved branch with porcelain-blue & crimson-heart plum blossoms
      return (
        <g>
          <circle cx={32} cy={50} r={17.5} fill={BLUE} opacity={0.08} />
          {/* Curved ink twig */}
          <path d="M16 63 Q28 56 36 45 T48 36" fill="none" stroke={INK} strokeWidth={2.4} strokeLinecap="round" />
          {/* Lower blossom */}
          {[0, 72, 144, 216, 288].map((deg) => {
            const rad = ((deg - 90) * Math.PI) / 180;
            return (
              <circle
                key={`p1-${deg}`}
                cx={25 + Math.cos(rad) * 6.4}
                cy={51 + Math.sin(rad) * 6.4}
                r={4.3}
                fill={BLUE}
                stroke={IVORY}
                strokeWidth={0.8}
              />
            );
          })}
          <circle cx={25} cy={51} r={2.8} fill={RED} />
          {/* Upper blossom */}
          {[0, 72, 144, 216, 288].map((deg) => {
            const rad = ((deg - 90) * Math.PI) / 180;
            return (
              <circle
                key={`p2-${deg}`}
                cx={40 + Math.cos(rad) * 5.2}
                cy={41 + Math.sin(rad) * 5.2}
                r={3.5}
                fill={GREEN}
                stroke={IVORY}
                strokeWidth={0.7}
              />
            );
          })}
          <circle cx={40} cy={41} r={2.2} fill={GOLD} />
        </g>
      );

    case 'f_b2': // 蘭 Orchid — Graceful arching jade blades + cobalt orchid flower
      return (
        <g>
          <circle cx={32} cy={50} r={17.5} fill={GREEN} opacity={0.09} />
          {/* Sweeping orchid leaves */}
          <path d="M32 65 Q20 55 16 40 Q24 50 32 61 Z" fill={GREEN} />
          <path d="M32 65 Q44 55 48 41 Q40 51 32 61 Z" fill={GREEN} />
          <path d="M32 65 Q28 48 32 34" fill="none" stroke={GREEN} strokeWidth={2.2} strokeLinecap="round" />
          {/* 3 cobalt orchid petals + crimson lip */}
          <ellipse cx={32} cy={38} rx={4.2} ry={6.5} fill={BLUE} stroke={IVORY} strokeWidth={0.8} />
          <ellipse cx={25} cy={44} rx={5.8} ry={3.4} transform="rotate(-24 25 44)" fill={BLUE} stroke={IVORY} strokeWidth={0.8} />
          <ellipse cx={39} cy={44} rx={5.8} ry={3.4} transform="rotate(24 39 44)" fill={BLUE} stroke={IVORY} strokeWidth={0.8} />
          <circle cx={32} cy={44.5} r={3.2} fill={RED} />
          <circle cx={32} cy={44.5} r={1.3} fill={GOLD} />
        </g>
      );

    case 'f_b3': // 菊 Chrysanthemum — Radial 12-petal medallion
      return (
        <g>
          <circle cx={32} cy={50} r={17.5} fill={GOLD} opacity={0.11} />
          <line x1={32} y1={58} x2={32} y2={67} stroke={GREEN} strokeWidth={2.4} strokeLinecap="round" />
          <path d="M22 65 Q27 61 32 64 Q27 67 22 65 Z" fill={GREEN} />
          <path d="M42 65 Q37 61 32 64 Q37 67 42 65 Z" fill={GREEN} />
          {Array.from({ length: 12 }).map((_, idx) => (
            <ellipse
              key={idx}
              cx={32}
              cy={37.8}
              rx={2.7}
              ry={7.6}
              fill={idx % 2 === 0 ? BLUE : GREEN}
              stroke={IVORY}
              strokeWidth={0.6}
              transform={`rotate(${idx * 30} 32 49)`}
            />
          ))}
          <circle cx={32} cy={49} r={5.4} fill={GOLD} stroke={IVORY} strokeWidth={0.9} />
          <circle cx={32} cy={49} r={2.2} fill={RED} />
        </g>
      );

    case 'f_b4': // 竹 Bamboo — Twin jade bamboo stalks with brush leaves
    default:
      return (
        <g>
          <circle cx={32} cy={50} r={17.5} fill={GREEN} opacity={0.09} />
          {/* Left & right bamboo culms */}
          <rect x={22.5} y={35} width={5.2} height={30} rx={2.5} fill={GREEN} />
          <rect x={21.5} y={45} width={7.2} height={2.1} rx={1} fill={IVORY} />
          <rect x={21.5} y={55} width={7.2} height={2.1} rx={1} fill={IVORY} />

          <rect x={35.5} y={32} width={5.2} height={33} rx={2.5} fill={BLUE} />
          <rect x={34.5} y={42} width={7.2} height={2.1} rx={1} fill={IVORY} />
          <rect x={34.5} y={53} width={7.2} height={2.1} rx={1} fill={IVORY} />

          {/* Sharp brush-painted bamboo leaves */}
          <path d="M24 44 C18 40, 15 36, 14 34 C19 36, 23 39, 25 43 Z" fill={GREEN} />
          <path d="M27 45 C32 40, 34 37, 35 35 C31 37, 28 40, 26 44 Z" fill={GREEN} />
          <path d="M40 42 C45 38, 49 35, 51 34 C48 39, 44 42, 39 44 Z" fill={BLUE} />
          <path d="M37 52 C43 49, 48 48, 50 48 C46 52, 41 54, 37 54 Z" fill={GREEN} />
        </g>
      );
  }
}

export interface BonusMahjongTileProps {
  kind: BonusTileKind;
  size?: 'xs' | 'sm' | 'md';
  isSeatMatch?: boolean;
  className?: string;
}

export const BonusMahjongTile = React.memo(function BonusMahjongTile({
  kind,
  size = 'sm',
  isSeatMatch = false,
  className = '',
}: BonusMahjongTileProps) {
  const isAnimal = isAnimalBonusKind(kind);
  const label = getBonusTileTooltip(kind, isSeatMatch);

  const animalShort = isAnimal
    ? kind === 'cat'
      ? { zh: '貓', en: 'CAT', color: GREEN }
      : kind === 'mouse'
        ? { zh: '鼠', en: 'MOUSE', color: BLUE }
        : kind === 'rooster'
          ? { zh: '雞', en: 'ROOST', color: RED }
          : { zh: '蚣', en: 'CENTI', color: RED }
    : null;

  const flowerMeta = !isAnimal ? ORAMA_FLOWER_LABELS[kind] : null;
  const flowerChar = flowerMeta ? flowerMeta.zh[0]! : '';
  const flowerColor = flowerMeta?.color === 'red' ? RED : GREEN;
  const flowerNumColor = flowerMeta?.color === 'red' ? RED : BLUE;

  const classes = [
    'mj-tile',
    `mj-tile--${size}`,
    'mj-tile--face',
    'mj-bonus-tile',
    isAnimal ? 'is-animal-tile' : flowerMeta?.color === 'red' ? 'is-season-tile' : 'is-flower-tile',
    isSeatMatch ? 'is-seat-match' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes} title={label} aria-label={label}>
      <span className="mj-tile__back-slab" aria-hidden="true" />
      <span className="mj-tile__ivory-slab" aria-hidden="true" />
      <span className="mj-tile__body">
        <svg viewBox="0 0 64 84" className="mj-tile-svg" aria-hidden="true">
          {/* Carved corner border accent */}
          <rect
            x={3.2}
            y={3.2}
            width={57.6}
            height={77.6}
            rx={4.5}
            fill="none"
            stroke={isSeatMatch ? GOLD : isAnimal ? GOLD : flowerNumColor}
            strokeWidth={isSeatMatch ? 2.1 : 1.1}
            opacity={isSeatMatch ? 0.78 : 0.28}
          />

          {isAnimal && animalShort ? (
            <>
              <text
                x={7}
                y={19}
                fill={animalShort.color}
                fontSize={15}
                fontWeight={800}
                fontFamily="'Noto Serif TC', 'Songti SC', Georgia, serif"
              >
                {animalShort.zh}
              </text>
              <text
                x={57}
                y={15}
                textAnchor="end"
                fill={GOLD}
                fontSize={9}
                fontWeight={800}
                fontFamily="'IBM Plex Mono', monospace"
              >
                +1
              </text>
              {renderAnimalArtwork(kind)}
              {size !== 'xs' && (
                <text
                  x={32}
                  y={77.5}
                  textAnchor="middle"
                  fill={INK}
                  fontSize={7.8}
                  fontWeight={800}
                  letterSpacing={0.5}
                  fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                  opacity={0.78}
                >
                  {animalShort.en}
                </text>
              )}
            </>
          ) : flowerMeta ? (
            <>
              {/* Corner numeral 1-4 (red for Seasons, blue/emerald for Plants) */}
              <text
                x={7.5}
                y={18.5}
                fill={flowerNumColor}
                fontSize={15.5}
                fontWeight={800}
                fontFamily="'IBM Plex Mono', ui-monospace, monospace"
              >
                {flowerMeta.num}
              </text>
              {/* Carved calligraphy character top-right */}
              <text
                x={56.5}
                y={20}
                textAnchor="end"
                fill={flowerColor}
                fontSize={16.5}
                fontWeight={800}
                fontFamily="'Noto Serif TC', 'Songti SC', Georgia, serif"
              >
                {flowerChar}
              </text>
              {renderFlowerArtwork(kind as OramaFlowerKind)}
              {size !== 'xs' && (
                <text
                  x={32}
                  y={77.5}
                  textAnchor="middle"
                  fill={flowerColor}
                  fontSize={7.5}
                  fontWeight={800}
                  letterSpacing={0.4}
                  fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                  opacity={0.82}
                >
                  {kind === 'f_r1'
                    ? 'SPRING'
                    : kind === 'f_r2'
                      ? 'SUMMER'
                      : kind === 'f_r3'
                        ? 'AUTUMN'
                        : kind === 'f_r4'
                          ? 'WINTER'
                          : kind === 'f_b1'
                            ? 'PLUM'
                            : kind === 'f_b2'
                              ? 'ORCHID'
                              : kind === 'f_b3'
                                ? 'MUM'
                                : 'BAMBOO'}
                </text>
              )}
            </>
          ) : null}
        </svg>
      </span>
      {isSeatMatch && (
        <span
          className="mj-bonus-tile__star"
          aria-hidden="true"
          style={
            size === 'xs'
              ? {
                  top: 'auto',
                  bottom: '-3px',
                  right: '-3px',
                  width: '11px',
                  height: '11px',
                  fontSize: '7.5px',
                  lineHeight: '11px',
                }
              : undefined
          }
        >
          ★
        </span>
      )}
    </span>
  );
});
