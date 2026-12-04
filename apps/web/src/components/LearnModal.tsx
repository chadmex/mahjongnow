import React, { useState } from 'react';
import { X, BookOpen, Layers, ArrowRightCircle, Keyboard, Sparkles } from 'lucide-react';
import { MahjongTile } from './MahjongTile';

interface LearnModalProps {
  open: boolean;
  onClose: () => void;
}

type GuideTab = 'tiles' | 'flow' | 'claims' | 'controls';

export function LearnModal({ open, onClose }: LearnModalProps) {
  const [tab, setTab] = useState<GuideTab>('tiles');

  if (!open) return null;

  return (
    <div className="mj-modal-backdrop" role="dialog" aria-modal="true" aria-label="How to Play Hong Kong Mahjong">
      <div className="mj-modal mj-learn-modal">
        <div className="mj-modal-header">
          <div className="mj-modal-title">
            <BookOpen size={18} />
            <div>
              <h2>How to Play — Hong Kong Mahjong (136-Tile v1)</h2>
              <p>Zero minimum fan · 4 melds + 1 pair · No flowers or seasons</p>
            </div>
          </div>
          <button type="button" className="mj-icon-btn" onClick={onClose} aria-label="Close guide">
            <X size={18} />
          </button>
        </div>

        <div className="mj-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'tiles'}
            className={`mj-tab ${tab === 'tiles' ? 'is-active' : ''}`}
            onClick={() => setTab('tiles')}
          >
            <Layers size={14} /> Tiles
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'flow'}
            className={`mj-tab ${tab === 'flow' ? 'is-active' : ''}`}
            onClick={() => setTab('flow')}
          >
            <ArrowRightCircle size={14} /> Turn & Win
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'claims'}
            className={`mj-tab ${tab === 'claims' ? 'is-active' : ''}`}
            onClick={() => setTab('claims')}
          >
            <Sparkles size={14} /> Claims & Kongs
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'controls'}
            className={`mj-tab ${tab === 'controls' ? 'is-active' : ''}`}
            onClick={() => setTab('controls')}
          >
            <Keyboard size={14} /> Controls
          </button>
        </div>

        <div className="mj-learn-body">
          {tab === 'tiles' && (
            <div className="mj-guide-stack">
              <p className="mj-guide-lead">
                There are <strong>136 tiles</strong> (4 copies of each of 34 unique tiles): three numbered suits plus Winds and Dragons. Corner labels help you read every tile at a glance.
              </p>

              <div className="mj-tile-showcase">
                <div>
                  <h4>Characters (Wan · 1W–9W)</h4>
                  <div className="mj-showcase-row">
                    {(['1m', '2m', '3m', '5m', '9m'] as const).map((k) => (
                      <MahjongTile key={k} kind={k} size="sm" />
                    ))}
                  </div>
                </div>
                <div>
                  <h4>Dots (Tong · 1D–9D)</h4>
                  <div className="mj-showcase-row">
                    {(['1p', '2p', '3p', '5p', '9p'] as const).map((k) => (
                      <MahjongTile key={k} kind={k} size="sm" />
                    ))}
                  </div>
                </div>
                <div>
                  <h4>Bamboos (Tiao · 1B–9B)</h4>
                  <div className="mj-showcase-row">
                    {(['1s', '2s', '3s', '5s', '9s'] as const).map((k) => (
                      <MahjongTile key={k} kind={k} size="sm" />
                    ))}
                  </div>
                </div>
                <div>
                  <h4>Winds (East · South · West · North) & Dragons (Red · Green · White)</h4>
                  <div className="mj-showcase-row">
                    {(['E', 'S', 'W', 'N', 'C', 'F', 'B'] as const).map((k) => (
                      <MahjongTile key={k} kind={k} size="sm" />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'flow' && (
            <div className="mj-guide-stack">
              <div className="mj-guide-card">
                <h4>Turn Order</h4>
                <p>
                  Play moves counter-clockwise: <strong>East (東) → South (南) → West (西) → North (北)</strong>.
                  <strong> East</strong> starts with <strong>14 tiles</strong> and discards first. All other seats start with <strong>13 tiles</strong>.
                </p>
              </div>
              <div className="mj-guide-card">
                <h4>Your Turn</h4>
                <p>
                  You draw 1 tile (shown separated with a <strong>NEW</strong> badge on the right of your rack). Then you either declare a <strong>Win (Self-Draw)</strong>, declare a <strong>Kong</strong>, or <strong>Discard</strong> 1 tile. If the wall hits 0 tiles with no winner, the hand ends in an <strong>Exhaustive Draw</strong>.
                </p>
              </div>
              <div className="mj-guide-card">
                <h4>How to Win (4 Melds + 1 Pair)</h4>
                <p>
                  Form <strong>4 melds</strong> (any mix of Chows, Pongs, or Kongs — each Kong counts as 1 meld) plus <strong>1 pair</strong> (2 identical tiles). MahjongNOW v1 uses <strong>0 minimum fan</strong>, so any complete 4-meld + 1-pair hand can win immediately, while bonus patterns (Self-Draw, Dragon Pong, All Pongs, Pure One Suit, etc.) award higher free-play points!
                </p>
                <div className="mj-showcase-row" style={{ marginTop: 10, gap: 10, flexWrap: 'wrap' }}>
                  <div className="mj-mini-meld">
                    <MahjongTile kind="2m" size="xs" />
                    <MahjongTile kind="3m" size="xs" />
                    <MahjongTile kind="4m" size="xs" />
                    <span>Chow</span>
                  </div>
                  <div className="mj-mini-meld">
                    <MahjongTile kind="7p" size="xs" />
                    <MahjongTile kind="7p" size="xs" />
                    <MahjongTile kind="7p" size="xs" />
                    <span>Pong</span>
                  </div>
                  <div className="mj-mini-meld">
                    <MahjongTile kind="C" size="xs" />
                    <MahjongTile kind="C" size="xs" />
                    <MahjongTile kind="C" size="xs" />
                    <MahjongTile kind="C" size="xs" />
                    <span>Kong (1 meld)</span>
                  </div>
                  <div className="mj-mini-meld">
                    <MahjongTile kind="5s" size="xs" />
                    <MahjongTile kind="5s" size="xs" />
                    <span>Pair</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'claims' && (
            <div className="mj-guide-stack">
              <div className="mj-guide-card">
                <h4>Claiming a Discard</h4>
                <p>
                  When another player discards, only legal action buttons appear for you:
                </p>
                <ul className="mj-guide-list">
                  <li><strong>Win (食糊)</strong> — Complete 4 melds + 1 pair off any player’s discard.</li>
                  <li><strong>Pong (碰)</strong> — Claim a matching tile when you hold 2 of it (from any player).</li>
                  <li><strong>Exposed Kong (明槓)</strong> — Claim a matching tile when you hold 3 of it.</li>
                  <li><strong>Chow (上)</strong> — Form a 3-tile suit sequence, allowed <strong>only from the immediately preceding discarder</strong>.</li>
                  <li><strong>Pass (過)</strong> — Decline and let play continue normally.</li>
                </ul>
              </div>
              <div className="mj-guide-card">
                <h4>Priority & Deterministic Tie-Break</h4>
                <p>
                  Competing claims resolve server-side in strict priority order: <strong>Win &gt; Pong / Kong &gt; Chow</strong>. If two players both call <strong>Win</strong> on the same discard, the player <strong>closest in counter-clockwise turn order</strong> after the discarder wins the tie.
                </p>
              </div>
              <div className="mj-guide-card">
                <h4>Replacement Draws & Added Kongs</h4>
                <p>
                  After any Kong (Exposed, Concealed, or Added), you immediately draw a <strong>replacement tile</strong> from the back of the wall before discarding. If you upgrade an exposed Pong with the 4th tile on your turn (<strong>Added Kong</strong>), opponents who need that tile to win get a brief <strong>Robbing the Kong</strong> window before your replacement draw.
                </p>
              </div>
            </div>
          )}

          {tab === 'controls' && (
            <div className="mj-guide-stack">
              <div className="mj-guide-card">
                <h4>Touch & Mobile Controls</h4>
                <ul className="mj-guide-list">
                  <li><strong>Tap + Confirm:</strong> Tap any tile to lift & inspect it, then tap the <strong>Discard</strong> button to confirm. Selecting and confirming are always separate taps.</li>
                  <li><strong>Flick-to-Discard:</strong> On your turn, swipe/flick any tile smoothly upward into the launch zone to toss it directly into your discard river!</li>
                </ul>
              </div>
              <div className="mj-guide-card">
                <h4>Desktop & Keyboard Shortcuts</h4>
                <ul className="mj-guide-list">
                  <li><kbd>←</kbd> / <kbd>→</kbd> — Move selection across your rack</li>
                  <li><kbd>Enter</kbd> or <kbd>Space</kbd> — Select tile, or discard the selected tile on your turn</li>
                  <li><kbd>W</kbd> Win · <kbd>K</kbd> Kong · <kbd>P</kbd> Pong · <kbd>C</kbd> Chow · <kbd>X</kbd> / <kbd>Esc</kbd> Pass or Deselect</li>
                  <li><kbd>T</kbd> — Switch between <strong>Club (3D Table)</strong> and <strong>Zen (Top-Down)</strong> views anytime without losing your turn or selection</li>
                </ul>
              </div>
            </div>
          )}
        </div>

        <div className="mj-modal-footer">
          <button type="button" className="mj-btn mj-btn--primary" onClick={onClose}>
            Got It — Back to Table
          </button>
        </div>
      </div>
    </div>
  );
}
