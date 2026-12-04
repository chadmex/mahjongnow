import React, { useState } from 'react';
import { Play, Users, BookOpen, Pencil, Check, SlidersHorizontal } from 'lucide-react';
import { MahjongTile } from './MahjongTile';
import { ThemeSwitcher } from './ThemeSwitcher';

interface LandingViewProps {
  guestName: string;
  onUpdateGuestName: (name: string) => Promise<void>;
  onPlaySolo: () => Promise<void>;
  onCreatePrivate: () => Promise<void>;
  onOpenLearn: () => void;
  onOpenSettings: () => void;
  busyMode: 'solo' | 'private' | null;
  error: string | null;
}

export function LandingView({
  guestName,
  onUpdateGuestName,
  onPlaySolo,
  onCreatePrivate,
  onOpenLearn,
  onOpenSettings,
  busyMode,
  error,
}: LandingViewProps) {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(guestName);

  const startEdit = () => {
    setDraftName(guestName);
    setEditingName(true);
  };

  const commitName = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setEditingName(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== guestName) {
      await onUpdateGuestName(trimmed);
    }
  };

  return (
    <div className="mj-landing">
      <header className="mj-topbar mj-topbar--landing">
        <div className="mj-brand">
          <span className="mj-brand__mark" aria-hidden="true">中</span>
          <span className="mj-brand__word">
            Mahjong<strong>NOW</strong>
          </span>
        </div>

        <div className="mj-topbar__actions">
          <ThemeSwitcher compact />
          <button
            type="button"
            className="mj-btn mj-btn--ghost mj-btn--sm"
            onClick={onOpenSettings}
            aria-label="3D Tile Settings"
          >
            <SlidersHorizontal size={14} />
            <span>3D Tiles</span>
          </button>
          <button type="button" className="mj-btn mj-btn--ghost mj-btn--sm" onClick={onOpenLearn}>
            <BookOpen size={14} />
            <span>Rules</span>
          </button>
        </div>
      </header>

      <main className="mj-landing__main">
        <section className="mj-hero">
          <div className="mj-hero__seal-row">
            <span className="mj-stamp" aria-hidden="true">港式麻雀</span>
            <span className="mj-hero__ruleset">Hong Kong 136-Tile · 0 Min Fan · Free Play</span>
          </div>

          <h1 className="mj-hero__title">
            Pull up a chair.<br />Deal in seconds.
          </h1>

          <p className="mj-hero__sub">
            Instant browser Hong Kong Mahjong — no accounts, no downloads, no chips. Practice solo with three bots or share a private table link with friends.
          </p>

          {/* Direct Play Actions */}
          <div className="mj-hero__ctas">
            <button
              type="button"
              className="mj-btn mj-btn--primary mj-btn--xl"
              onClick={onPlaySolo}
              disabled={busyMode !== null}
            >
              <Play size={16} fill="currentColor" />
              <span>{busyMode === 'solo' ? 'Dealing Table…' : 'Play Solo'}</span>
            </button>

            <button
              type="button"
              className="mj-btn mj-btn--secondary mj-btn--xl"
              onClick={onCreatePrivate}
              disabled={busyMode !== null}
            >
              <Users size={16} />
              <span>{busyMode === 'private' ? 'Opening Table…' : 'Create Private Table'}</span>
            </button>
          </div>

          {/* Quiet optional guest name row */}
          <div className="mj-guest-pill-wrap">
            <span className="mj-guest-pill__label">Seat name</span>
            {editingName ? (
              <form className="mj-guest-form" onSubmit={commitName}>
                <input
                  type="text"
                  className="mj-input mj-input--sm"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  maxLength={24}
                  autoFocus
                  aria-label="Guest display name"
                  placeholder="Optional guest name"
                />
                <button type="submit" className="mj-btn mj-btn--primary mj-btn--sm" aria-label="Save guest name">
                  <Check size={14} />
                  <span>Save</span>
                </button>
              </form>
            ) : (
              <button
                type="button"
                className="mj-guest-inline-btn"
                onClick={startEdit}
                title="Optional — click to change your guest name"
              >
                <strong>{guestName || 'Guest'}</strong>
                <Pencil size={12} />
              </button>
            )}
          </div>

          {error && (
            <div className="mj-banner mj-banner--error" role="alert">
              {error}
            </div>
          )}

          {/* Physical-feeling sculpted Mahjong tiles resting on a miniature parlor felt strip */}
          <div className="mj-hero-tray" aria-hidden="true">
            <div className="mj-hero-tray__felt">
              {(['1m', '2m', '3m', '5p', '1s', 'E', 'C', 'F'] as const).map((kind, i) => (
                <div
                  key={kind}
                  className="mj-hero-tray__tile"
                  style={{ '--tile-i': i } as React.CSSProperties}
                >
                  <MahjongTile kind={kind} size="md" />
                </div>
              ))}
            </div>
          </div>

          <div className="mj-hero__footnote">
            <span>Server-dealt 136-tile wall</span>
            <span aria-hidden="true">·</span>
            <span>Private hands per browser</span>
            <span aria-hidden="true">·</span>
            <button type="button" className="mj-text-link" onClick={onOpenSettings}>
              Customize 3D tiles &amp; sound
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
