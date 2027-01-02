import React, { useEffect, useState } from 'react';
import { GraduationCap, Users, Volume2, VolumeX, X } from 'lucide-react';
import { useTheme } from '../theme/ThemeContext';
import type { GraphicsQualityPref } from '../lib/graphicsTier';
import { soundEngine } from '../lib/sound';

export type PokerFeltThemeId = 'emerald' | 'crimson' | 'navy' | 'obsidian';

export const POKER_FELT_THEMES: Record<
  PokerFeltThemeId,
  { label: string; centerHex: string; midHex: string; edgeHex: string; sheenHex: string; swatch: string }
> = {
  emerald: {
    label: 'Emerald Kowloon',
    centerHex: '#1e684b',
    midHex: '#144d37',
    edgeHex: '#09291c',
    sheenHex: '#3c8a66',
    swatch: '#1a5e42',
  },
  crimson: {
    label: 'Macau Crimson',
    centerHex: '#6c1e24',
    midHex: '#4f1419',
    edgeHex: '#2c090d',
    sheenHex: '#a33842',
    swatch: '#6c1e24',
  },
  navy: {
    label: 'Monte Carlo Navy',
    centerHex: '#1a3f6b',
    midHex: '#122d4f',
    edgeHex: '#08182e',
    sheenHex: '#3e74b5',
    swatch: '#1a3f6b',
  },
  obsidian: {
    label: 'Obsidian VIP',
    centerHex: '#2a2c32',
    midHex: '#1c1e23',
    edgeHex: '#0e1014',
    sheenHex: '#686458',
    swatch: '#26282e',
  },
};

export interface CustomPokerGameConfig {
  startingChips: number;
  smallBlind: number;
  bigBlind: number;
  seatCount: number;
}

export interface PokerSettingsModalProps {
  open: boolean;
  onClose: () => void;
  feltTheme: PokerFeltThemeId;
  onChangeFeltTheme: (theme: PokerFeltThemeId) => void;
  fourColorDeck: boolean;
  onToggleFourColor: () => void;
  highRoller: boolean;
  onToggleStakes: () => void;
  topDownFocus: boolean;
  onToggleTopDown: () => void;
  showPotOdds: boolean;
  onTogglePotOdds: () => void;
  coachEnabled: boolean;
  onToggleCoach: () => void;
  runItTwice: boolean;
  onToggleRunItTwice: () => void;
  isMultiplayer: boolean;
  currentStartingChips: number;
  currentSmallBlind: number;
  currentBigBlind: number;
  currentSeatCount: number;
  onApplyCustomGame: (cfg: CustomPokerGameConfig) => void;
}

const QUALITY_OPTIONS: Array<{ id: GraphicsQualityPref; label: string; hint: string }> = [
  { id: 'auto', label: 'Auto', hint: 'Adapts to GPU' },
  { id: 'high', label: 'High', hint: 'Max sharpness & shadows' },
  { id: 'balanced', label: 'Balanced', hint: 'Smooth 60fps' },
  { id: 'potato', label: 'Potato', hint: 'Ultra-lightweight' },
];

const STACK_PRESETS = [500, 1000, 2000, 5000, 10000];
const BLIND_PRESETS: Array<{ sb: number; bb: number }> = [
  { sb: 5, bb: 10 },
  { sb: 10, bb: 20 },
  { sb: 25, bb: 50 },
  { sb: 50, bb: 100 },
  { sb: 100, bb: 200 },
];
const SEAT_PRESETS = [4, 6, 8];

export function PokerSettingsModal({
  open,
  onClose,
  feltTheme,
  onChangeFeltTheme,
  fourColorDeck,
  onToggleFourColor,
  topDownFocus,
  onToggleTopDown,
  showPotOdds,
  onTogglePotOdds,
  coachEnabled,
  onToggleCoach,
  runItTwice,
  onToggleRunItTwice,
  isMultiplayer,
  currentStartingChips,
  currentSmallBlind,
  currentBigBlind,
  currentSeatCount,
  onApplyCustomGame,
}: PokerSettingsModalProps) {
  const { prefs, updatePrefs } = useTheme();
  const [draftStack, setDraftStack] = useState(currentStartingChips);
  const [draftSb, setDraftSb] = useState(currentSmallBlind);
  const [draftBb, setDraftBb] = useState(currentBigBlind);
  const [draftSeats, setDraftSeats] = useState(currentSeatCount);

  useEffect(() => {
    if (open) {
      setDraftStack(currentStartingChips);
      setDraftSb(currentSmallBlind);
      setDraftBb(currentBigBlind);
      setDraftSeats(currentSeatCount);
    }
  }, [open, currentStartingChips, currentSmallBlind, currentBigBlind, currentSeatCount]);

  if (!open) return null;

  return (
    <div
      className="mj-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Poker Table Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mj-modal-card pk-settings-card">
        <div className="mj-modal-head">
          <div>
            <strong>Poker Table Settings · 德州撲克設定</strong>
            <div style={{ fontSize: '12px', color: 'rgba(244, 232, 210, 0.7)', marginTop: 2 }}>
              Custom stacks, blinds, 4–8 seats, Run It Twice, Poker Coach &amp; 3D visuals
            </div>
          </div>
          <button type="button" className="mj-icon-btn" onClick={onClose} aria-label="Close settings">
            <X size={16} />
          </button>
        </div>

        <div className="pk-settings-body">
          {/* Custom Poker Game (PokerNow-Style — works in Solo AND Multiplayer Host!) */}
          <section className="pk-settings-section">
            <div className="pk-settings-label">Custom Poker Game (PokerNow Style)</div>
            <div className="pk-custom-game-box">
              <div className="pk-custom-row">
                <span className="pk-custom-row__label">
                  <Users size={12} /> Table Size
                </span>
                <div className="pk-custom-pills">
                  {SEAT_PRESETS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`pk-settings-chip ${draftSeats === n ? 'is-active' : ''}`}
                      onClick={() => {
                        soundEngine.playSelect();
                        setDraftSeats(n);
                      }}
                    >
                      <span>{n}-Max{n === 8 ? ' (Full Ring)' : ''}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pk-custom-row">
                <span className="pk-custom-row__label">Starting Stack</span>
                <div className="pk-custom-pills">
                  {STACK_PRESETS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      className={`pk-settings-chip ${draftStack === amt ? 'is-active' : ''}`}
                      onClick={() => {
                        soundEngine.playSelect();
                        setDraftStack(amt);
                      }}
                    >
                      <span>${amt.toLocaleString()}</span>
                    </button>
                  ))}
                  <input
                    type="number"
                    min={100}
                    max={1000000}
                    step={100}
                    value={draftStack}
                    onChange={(e) => setDraftStack(Math.max(100, Number(e.target.value) || 1000))}
                    className="pk-custom-num-input"
                    aria-label="Custom starting stack"
                    title="Custom starting stack"
                  />
                </div>
              </div>

              <div className="pk-custom-row">
                <span className="pk-custom-row__label">Blinds (SB / BB)</span>
                <div className="pk-custom-pills">
                  {BLIND_PRESETS.map((b) => {
                    const active = draftSb === b.sb && draftBb === b.bb;
                    return (
                      <button
                        key={`${b.sb}-${b.bb}`}
                        type="button"
                        className={`pk-settings-chip ${active ? 'is-active' : ''}`}
                        onClick={() => {
                          soundEngine.playSelect();
                          setDraftSb(b.sb);
                          setDraftBb(b.bb);
                        }}
                      >
                        <span>${b.sb}/${b.bb}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                className="pk-settings-chip pk-settings-chip--apply is-active"
                onClick={() => {
                  soundEngine.playSelect();
                  onApplyCustomGame({
                    startingChips: Math.max(100, Math.round(draftStack)),
                    smallBlind: Math.max(5, Math.round(draftSb)),
                    bigBlind: Math.max(10, Math.round(draftBb)),
                    seatCount: draftSeats,
                  });
                  onClose();
                }}
              >
                <span>
                  {isMultiplayer ? 'Sync Room Rules: ' : 'Start '}
                  {draftSeats}-Seat Table · ${draftStack.toLocaleString()} Stack · ${draftSb}/${draftBb}
                </span>
              </button>
            </div>
          </section>

          {/* Felt Theme */}
          <section className="pk-settings-section">
            <div className="pk-settings-label">Poker Table Felt</div>
            <div className="pk-settings-grid pk-settings-grid--2">
              {(Object.keys(POKER_FELT_THEMES) as PokerFeltThemeId[]).map((id) => {
                const t = POKER_FELT_THEMES[id];
                const active = feltTheme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`pk-settings-chip ${active ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playSelect();
                      onChangeFeltTheme(id);
                    }}
                  >
                    <span className="pk-swatch" style={{ background: t.swatch }} />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Deck, Coach, Run It Twice & HUD */}
          <section className="pk-settings-section">
            <div className="pk-settings-label">Deck, House Rules &amp; HUD</div>
            <div className="pk-settings-grid pk-settings-grid--2">
              <button
                type="button"
                className={`pk-settings-chip ${coachEnabled ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.playSelect();
                  onToggleCoach();
                }}
              >
                <GraduationCap size={14} />
                <span>Poker Teacher Coach: {coachEnabled ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                className={`pk-settings-chip ${runItTwice ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.playSelect();
                  onToggleRunItTwice();
                }}
              >
                <span>2× Run It Twice (All-In): {runItTwice ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                className={`pk-settings-chip ${fourColorDeck ? 'is-active' : ''}`}
                onClick={onToggleFourColor}
              >
                <span>{fourColorDeck ? '♠ ♥ ♦ ♣ 4-Color Pro Deck' : '♠ ♥ 2-Color Classic Deck'}</span>
              </button>
              <button
                type="button"
                className={`pk-settings-chip ${showPotOdds ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.playSelect();
                  onTogglePotOdds();
                }}
              >
                <span>Pot Odds &amp; Hand Meter: {showPotOdds ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                className={`pk-settings-chip ${topDownFocus ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.playSelect();
                  onToggleTopDown();
                }}
              >
                <span>Camera: {topDownFocus ? 'Overhead' : 'VR Seat'}</span>
              </button>
            </div>
          </section>

          {/* 3D Graphics Quality */}
          <section className="pk-settings-section">
            <div className="pk-settings-label">3D Graphics &amp; Performance</div>
            <div className="pk-settings-grid pk-settings-grid--4">
              {QUALITY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`pk-settings-chip pk-settings-chip--col ${
                    prefs.graphicsQuality === opt.id ? 'is-active' : ''
                  }`}
                  onClick={() => {
                    soundEngine.playSelect();
                    updatePrefs({ graphicsQuality: opt.id });
                  }}
                >
                  <strong>{opt.label}</strong>
                  <small>{opt.hint}</small>
                </button>
              ))}
            </div>
          </section>

          {/* Audio */}
          <section className="pk-settings-section">
            <div className="pk-settings-label">Table Audio</div>
            <button
              type="button"
              className={`pk-settings-chip ${prefs.soundEnabled ? 'is-active' : ''}`}
              onClick={() => {
                const next = !prefs.soundEnabled;
                updatePrefs({ soundEnabled: next });
                soundEngine.setEnabled(next);
              }}
            >
              {prefs.soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              <span>Poker Sound Effects: {prefs.soundEnabled ? 'ON' : 'MUTED'}</span>
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
