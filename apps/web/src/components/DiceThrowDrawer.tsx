import React, { useEffect, useRef, useState } from 'react';
import { Dices, Lock, Sparkles, X } from 'lucide-react';
import { SEAT_WINDS, WIND_LABELS, formatTileShort } from '@mahjongnow/engine';
import type {
  DiceMaterialId,
  DiceRollEvent,
  DiceThrowStyle,
  TileKind,
} from '@mahjongnow/engine';
import { useLocale } from '../lib/i18n';
import { soundEngine } from '../lib/sound';

export interface DiceThrowDrawerProps {
  open: boolean;
  onClose: () => void;
  defaultDiceCount: 2 | 3;
  canControlDice: boolean;
  lastRoll: DiceRollEvent | null;
  jokerIndicator?: TileKind | null;
  jokerTileKind?: TileKind | null;
  onThrow: (input: {
    diceCount: 2 | 3;
    power: number;
    angle: number;
    spin: number;
    style: DiceThrowStyle;
    material: DiceMaterialId;
    desiredDice?: number[];
  }) => void;
}

const STYLES: ReadonlyArray<{ id: DiceThrowStyle; en: string; idLabel: string }> = [
  { id: 'flick', en: 'Flick', idLabel: 'Sentil' },
  { id: 'lob', en: 'High Lob', idLabel: 'Lambung' },
  { id: 'slam', en: 'Slam', idLabel: 'Banting' },
];

const MATERIALS: ReadonlyArray<{ id: DiceMaterialId; en: string; idLabel: string }> = [
  { id: 'ivory', en: 'Ivory', idLabel: 'Gading' },
  { id: 'jade', en: 'Jade', idLabel: 'Giok' },
  { id: 'gold', en: 'Brass', idLabel: 'Kuningan' },
];

export const DiceThrowDrawer = React.memo(function DiceThrowDrawer({
  open,
  onClose,
  defaultDiceCount,
  canControlDice,
  lastRoll,
  jokerIndicator,
  jokerTileKind,
  onThrow,
}: DiceThrowDrawerProps) {
  const { isIndo, pick } = useLocale();
  const [diceCount, setDiceCount] = useState<2 | 3>(defaultDiceCount);
  const [style, setStyle] = useState<DiceThrowStyle>('flick');
  const [material, setMaterial] = useState<DiceMaterialId>('ivory');
  const [angle, setAngle] = useState<number>(0);
  const [spin, setSpin] = useState<number>(0.6);
  const [controlEnabled, setControlEnabled] = useState<boolean>(false);
  const [desiredPips, setDesiredPips] = useState<[number, number, number]>([6, 6, 6]);
  const [chargePower, setChargePower] = useState<number>(0);
  const [charging, setCharging] = useState<boolean>(false);

  const chargeStartRef = useRef<number>(0);
  const chargeRafRef = useRef<number>(0);
  const latestPowerRef = useRef<number>(0.68);
  const chargingRef = useRef<boolean>(false);

  useEffect(() => {
    setDiceCount(defaultDiceCount);
  }, [defaultDiceCount]);

  useEffect(() => {
    if (!canControlDice && controlEnabled) {
      setControlEnabled(false);
    }
  }, [canControlDice, controlEnabled]);

  useEffect(() => {
    return () => {
      if (chargeRafRef.current) window.cancelAnimationFrame(chargeRafRef.current);
    };
  }, []);

  if (!open) return null;

  const fireThrow = (power: number) => {
    const safePower = Math.max(0.22, Math.min(1, power));
    soundEngine.playSelect();
    onThrow({
      diceCount,
      power: safePower,
      angle,
      spin,
      style,
      material,
      desiredDice:
        canControlDice && controlEnabled ? desiredPips.slice(0, diceCount) : undefined,
    });
  };

  const startCharge = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    chargeStartRef.current = performance.now();
    latestPowerRef.current = 0.28;
    chargingRef.current = true;
    setCharging(true);
    setChargePower(0.28);

    const step = (now: number) => {
      const elapsed = now - chargeStartRef.current;
      // Smooth triangular oscillation 0.25 -> 1.0 -> 0.25 every 1.4s so player can time exact power!
      const cycle = (elapsed % 1400) / 1400;
      const p = 0.25 + (cycle <= 0.5 ? cycle * 2 : (1 - cycle) * 2) * 0.75;
      latestPowerRef.current = p;
      setChargePower(p);
      chargeRafRef.current = window.requestAnimationFrame(step);
    };
    chargeRafRef.current = window.requestAnimationFrame(step);
  };

  const cancelCharge = () => {
    if (!chargingRef.current) return;
    chargingRef.current = false;
    if (chargeRafRef.current) {
      window.cancelAnimationFrame(chargeRafRef.current);
      chargeRafRef.current = 0;
    }
    setCharging(false);
    setChargePower(0);
  };

  const releaseCharge = () => {
    if (!chargingRef.current) return;
    chargingRef.current = false;
    if (chargeRafRef.current) {
      window.cancelAnimationFrame(chargeRafRef.current);
      chargeRafRef.current = 0;
    }
    const elapsed = performance.now() - chargeStartRef.current;
    const finalPower = elapsed < 160 ? 0.68 : latestPowerRef.current;
    setCharging(false);
    setChargePower(0);
    fireThrow(finalPower);
  };

  const breakWind =
    lastRoll !== null ? WIND_LABELS[SEAT_WINDS[lastRoll.breakSeat]] : null;

  return (
    <div
      className="mj-dice-drawer"
      role="dialog"
      aria-label={pick('Interactive 3D Dice Tray', 'Baki Dadu 3D Interaktif')}
    >
      <div className="mj-dice-drawer__head">
        <span className="mj-dice-drawer__title">
          <Dices size={15} />
          <span>{pick('Throw Dice · 打骰', 'Lempar Dadu · 3D')}</span>
        </span>
        <button
          type="button"
          className="mj-icon-btn mj-icon-btn--xs"
          onClick={onClose}
          aria-label="Close dice tray"
        >
          <X size={13} />
        </button>
      </div>

      {/* Hold-to-Charge or 1-Tap Throw Button */}
      <button
        type="button"
        className="mj-dice-charge-btn"
        onPointerDown={startCharge}
        onPointerUp={releaseCharge}
        onPointerCancel={cancelCharge}
      >
        <span
          className="mj-dice-charge-btn__fill"
          style={{ width: `${Math.round((charging ? chargePower : 0) * 100)}%` }}
        />
        <span className="mj-dice-charge-btn__text">
          {charging
            ? pick(
                `RELEASE TO THROW (${Math.round(chargePower * 100)}%)`,
                `LEPASKAN (${Math.round(chargePower * 100)}%)`,
              )
            : pick('Hold to Charge / Tap to Throw', 'Tahan untuk Tenaga / Ketuk Lempar')}
        </span>
      </button>

      {/* Dice Count & Material */}
      <div className="mj-dice-drawer__row">
        <div className="mj-dice-drawer__label">
          <span>{pick('Dice & Material', 'Jumlah & Bahan Dadu')}</span>
          <span>{diceCount}d6</span>
        </div>
        <div className="mj-dice-drawer__chips">
          {([2, 3] as const).map((cnt) => (
            <button
              key={cnt}
              type="button"
              className={`mj-clock-chip ${diceCount === cnt ? 'is-active' : ''}`}
              onClick={() => setDiceCount(cnt)}
            >
              {cnt} {pick('Dice', 'Dadu')}
            </button>
          ))}
          {MATERIALS.map((mat) => (
            <button
              key={mat.id}
              type="button"
              className={`mj-clock-chip ${material === mat.id ? 'is-active' : ''}`}
              onClick={() => setMaterial(mat.id)}
            >
              {isIndo ? mat.idLabel : mat.en}
            </button>
          ))}
        </div>
      </div>

      {/* Throw Style */}
      <div className="mj-dice-drawer__row">
        <div className="mj-dice-drawer__label">
          <span>{pick('Throw Style', 'Gaya Lemparan')}</span>
        </div>
        <div className="mj-dice-drawer__chips">
          {STYLES.map((st) => (
            <button
              key={st.id}
              type="button"
              className={`mj-clock-chip ${style === st.id ? 'is-active' : ''}`}
              onClick={() => setStyle(st.id)}
            >
              {isIndo ? st.idLabel : st.en}
            </button>
          ))}
        </div>
      </div>

      {/* Aim Angle & Spin */}
      <div className="mj-dice-drawer__row">
        <label className="mj-dice-drawer__label" htmlFor="mj-dice-angle">
          <span>{pick('Aim Angle', 'Sudut Lempar')}</span>
          <span>{angle > 0 ? `+${angle}°` : `${angle}°`}</span>
        </label>
        <input
          id="mj-dice-angle"
          type="range"
          min={-50}
          max={50}
          step={5}
          value={angle}
          onChange={(e) => setAngle(Number(e.target.value))}
          className="mj-dice-drawer__slider"
        />
      </div>

      <div className="mj-dice-drawer__row">
        <label className="mj-dice-drawer__label" htmlFor="mj-dice-spin">
          <span>{pick('Wrist Spin', 'Putaran')}</span>
          <span>{Math.round(spin * 100)}%</span>
        </label>
        <input
          id="mj-dice-spin"
          type="range"
          min={10}
          max={100}
          step={10}
          value={Math.round(spin * 100)}
          onChange={(e) => setSpin(Number(e.target.value) / 100)}
          className="mj-dice-drawer__slider"
        />
      </div>

      {/* Loaded / Controlled Dice (Free / Chaos tables only; strictly fair RNG on Ranked Stakes!) */}
      <div className="mj-dice-control-box">
        <div className="mj-dice-drawer__label">
          <span>
            {canControlDice
              ? pick('Controlled Dice · 出千骰', 'Dadu Kontrol (Pilih Angka)')
              : pick('Fair RNG Enforced', 'RNG Adil (Meja Peringkat)')}
          </span>
          {canControlDice ? (
            <button
              type="button"
              className={`mj-clock-chip ${controlEnabled ? 'is-active' : ''}`}
              onClick={() => setControlEnabled((v) => !v)}
            >
              <Sparkles size={10} style={{ marginRight: 3 }} />
              {controlEnabled ? pick('ON', 'AKTIF') : pick('OFF', 'MATI')}
            </button>
          ) : (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#9ca3af' }}>
              <Lock size={10} />
              <span>{pick('Ranked', 'Resmi')}</span>
            </span>
          )}
        </div>
        {canControlDice && controlEnabled && (
          <div className="mj-dice-control-pips">
            {Array.from({ length: diceCount }).map((_, idx) => (
              <select
                key={idx}
                className="mj-dice-pip-select"
                aria-label={`Die ${idx + 1} face`}
                value={desiredPips[idx]}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDesiredPips((prev) => {
                    const next: [number, number, number] = [...prev];
                    next[idx] = val;
                    return next;
                  });
                }}
              >
                {[1, 2, 3, 4, 5, 6].map((pip) => (
                  <option key={pip} value={pip}>
                    Die {idx + 1}: {pip}
                  </option>
                ))}
              </select>
            ))}
          </div>
        )}
      </div>

      {/* Latest Roll & Wall-Break / ORAMA Penanda Joker Readout */}
      {lastRoll && breakWind && (
        <div className="mj-dice-result-card">
          <div>
            <strong>
              {lastRoll.dice.join(' + ')} = {lastRoll.sum}
            </strong>
            {lastRoll.isControlled ? pick(' · Controlled', ' · Dadu Kontrol') : ''}
          </div>
          <small>
            {lastRoll.rollerName} · {pick('Breaks', 'Buka Tembok')} {breakWind.en} ({breakWind.zh})
          </small>
          {jokerIndicator && jokerTileKind && (
            <small style={{ color: '#fde68a' }}>
              Penanda {formatTileShort(jokerIndicator)} → Joker {formatTileShort(jokerTileKind)}
            </small>
          )}
        </div>
      )}
    </div>
  );
});
