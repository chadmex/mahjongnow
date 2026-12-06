import React, { useEffect, useState } from 'react';
import {
  X,
  BookOpen,
  Layers,
  ArrowRightCircle,
  Keyboard,
  Sparkles,
  Globe,
  Trophy,
} from 'lucide-react';
import { RULESET_LIST, getRulesetMeta } from '@mahjongnow/engine';
import type { RulesetId } from '@mahjongnow/engine';
import { MahjongTile } from './MahjongTile';

interface LearnModalProps {
  open: boolean;
  onClose: () => void;
  activeRuleset?: RulesetId;
}

type GuideTab = 'scoring' | 'modes' | 'tiles' | 'flow' | 'claims' | 'controls';

const SCORING_CHEAT_SHEETS: Record<
  RulesetId,
  { minRule: string; rows: { name: string; zh: string; val: string; note: string }[] }
> = {
  'hk-136-v1': {
    minRule: '0 Fan minimum · 10 Fan limit · 4 melds + 1 pair',
    rows: [
      { name: 'Self-Draw / Concealed', zh: '自摸 / 門前清', val: '+1 Fan', note: 'Win off wall or no exposed melds' },
      { name: 'Dragon / Seat / Round Wind', zh: '三元牌 / 風牌', val: '+1 Fan', note: 'Triplet or Kong of Dragons or active Wind' },
      { name: 'All Chows', zh: '平糊', val: '+1 Fan', note: '4 sequences + non-honor pair' },
      { name: 'All Pongs', zh: '對對糊', val: '+3 Fan', note: '4 triplets/kongs + pair' },
      { name: 'Half Flush', zh: '混一色', val: '+3 Fan', note: 'One suit + honors only' },
      { name: 'Pure Flush', zh: '清一色', val: '+7 Fan', note: 'Single numbered suit only' },
      { name: 'Limit Hands (13 Orphans, Big 3 Dragons, 4 Winds, 9 Gates)', zh: '例牌 / 爆棚', val: '10 Fan', note: 'Instant maximum limit payout' },
    ],
  },
  'hk-new18': {
    minRule: '3 Fan minimum · 18 Fan cap · Supports 7 Pairs & 13 Orphans',
    rows: [
      { name: 'All Simples / Concealed / Self-Draw', zh: '斷么九 / 門清 / 自摸', val: '+1–2 Fan', note: 'Fast building blocks toward 3 Fan' },
      { name: 'All Pongs / Half Flush', zh: '對對糊 / 混一色', val: '+3 Fan', note: 'Meets 3-Fan minimum on its own!' },
      { name: 'Pure Straight / Mixed Sequences', zh: '一條龍 / 三相逢', val: '+3–4 Fan', note: '1–9 in one suit or matching sequence in all 3 suits' },
      { name: 'Five Families / Seven Pairs', zh: '五門齊 / 七對子', val: '+3–4 Fan', note: 'All 5 tile groups or 7 distinct pairs' },
      { name: '3 Concealed Triplets / 3 Consecutive', zh: '三暗刻 / 三連刻', val: '+3–4 Fan', note: 'High-value triplet builders' },
      { name: 'Pure Flush / All Honors', zh: '清一色 / 字一色', val: '+7–10 Fan', note: 'Premium flush & honor hands' },
      { name: '13 Orphans / 4 Concealed / Big 4 Winds', zh: '十三么 / 四暗刻 / 大四喜', val: '13–18 Fan', note: 'Grand limit hands!' },
    ],
  },
  riichi: {
    minRule: '1 Yaku minimum (Dora alone cannot win!) · Furiten enforced · Authentic Fu + Han',
    rows: [
      { name: 'Riichi / Double Riichi / Ippatsu', zh: '立直 / 雙立直 / 一發', val: '1–2 Han', note: 'Closed Tenpai bet 1,000 pts (adds Ura-Dora!)' },
      { name: 'Tanyao / Pinfu / Yakuhai / Menzen Tsumo', zh: '斷么九 / 平和 / 役牌', val: '1 Han', note: 'Bread-and-butter 1-Yaku openers' },
      { name: 'Chiitoitsu / Toitoi / Sanshoku / Ittsuu', zh: '七對子 / 對對和 / 三色 / 一氣', val: '2 Han', note: '7 Pairs (25 fu), All Triplets, 3-Suit Seq, Straight' },
      { name: 'Honitsu / Chinitsu', zh: '混一色 / 清一色', val: '3 / 6 Han', note: 'Half Flush (-1 open) / Pure Flush (-1 open)' },
      { name: 'Mangan / Haneman / Baiman / Sanbaiman', zh: '滿貫 ～ 三倍滿', val: '5–12 Han', note: '4-Han 40+ fu also pays Mangan (8,000 / 12,000)!' },
      { name: 'Yakuman (Kokushi, Suuankou, Daisangen, Suukantsu, Tenhou)', zh: '役滿', val: '13+ Han', note: '32,000 / 48,000 (stacks multiple Yakuman!)' },
    ],
  },
  mcr: {
    minRule: '8 Fan minimum (strict Chinese Official MCR) · Non-stacking exclusions enforced',
    rows: [
      { name: 'Chicken Hand (exact 0-fan hand)', zh: '無番和', val: '8 Fan', note: 'Only valid if NO other scoring pattern applies' },
      { name: 'Mixed Straight / Reversible Tiles / Mixed Shifted Chows', zh: '花龍 / 推不倒 / 三色三步高', val: '6–8 Fan', note: 'Signature 8-Fan MCR shortcuts!' },
      { name: 'All Pungs / Half Flush / Melded+Concealed Kong', zh: '碰碰和 / 混一色 / 明暗槓', val: '6 Fan', note: 'Combine with 2+ pts (Dragon/Concealed/All Simples)' },
      { name: 'Lesser / Greater Honors & Knitted Tiles', zh: '全不靠 / 七星不靠', val: '12 / 24 Fan', note: 'Special non-standard 14-tile knitted wins' },
      { name: 'Seven Pairs / Pure Flush / All Even Pungs', zh: '七對 / 清一色 / 全雙刻', val: '24 Fan', note: 'Heavy tournament hitters' },
      { name: '13 Orphans / Big 3 Dragons / Big 4 Winds / 9 Gates', zh: '十三么 / 大三元 / 大四喜', val: '88 Fan', note: 'Top-tier 88-Fan MCR monsters!' },
    ],
  },
  'orama-18': {
    minRule: '5 Points minimum · 8-Hand Match · Non-negative sport scoring (start at 0)',
    rows: [
      { name: 'Self-Draw Payout (×8)', zh: '自摸', val: 'Pts × 8', note: 'Winner gains pts × 8; opponents stay non-negative' },
      { name: 'Discard Win Payout (×6 / ×1 / 0)', zh: '點炮', val: 'Pts × 6', note: 'Winner ×6, two neutral players +1× each, discarder 0' },
      { name: 'All Simples / Pinfu / Dragon or Wind', zh: '斷么 / 平糊 / 番牌', val: '1–2 Pts', note: 'Stack patterns to hit the 5-pt minimum!' },
      { name: 'All Pongs / Half Flush / Pure Straight', zh: '對對 / 混一色 / 一條龍', val: '3–4 Pts', note: 'Reliable tournament builders' },
      { name: 'Seven Pairs / Pure Flush / Little 3 Dragons', zh: '七對 / 清一色 / 小三元', val: '5–8 Pts', note: 'Instant 5+ point qualifiers!' },
      { name: 'Limit Hands (13 Orphans / Big 3 Dragons / 4 Winds)', zh: '例牌滿分', val: '18 Pts', note: 'Maximum 18-point cap per hand!' },
    ],
  },
  'sg-my': {
    minRule: '1 Tai minimum · 5 Tai Shooter-Pays Limit (包牌) · 4 Animals (🐱🐭🐓🐛) instant bite payouts!',
    rows: [
      { name: 'Animal Bonus (Cat / Mouse / Rooster / Centipede)', zh: '動物牌', val: '+1 Tai each', note: 'Auto-revealed on draw! Matching predator pair triggers instant bite payout!' },
      { name: 'Dragon / Seat Wind / Round Wind / All Chows', zh: '三元 / 風牌 / 平糊', val: '+1 Tai', note: 'Quickest ways to reach the 1-Tai minimum' },
      { name: 'All Pongs / Half Flush', zh: '對對糊 / 混一色', val: '+2 Tai', note: 'Classic Singapore & Malaysia kopitiam staples' },
      { name: 'Pure Flush / Lesser Three Dragons', zh: '清一色 / 小三元', val: '+4 Tai', note: 'Heavy 4-Tai punishers' },
      { name: 'Shooter Pays (Bao Pai) on Discard Win', zh: '放銃包牌', val: 'Full Payout', note: 'Whoever feeds Ron pays the entire table’s share!' },
      { name: '5 Tai Limit (13 Orphans / Big 3 Dragons / All Honors)', zh: '滿台 / 爆台', val: '5 Tai Max', note: 'Instant 5-Tai ceiling!' },
    ],
  },
  'tw-16': {
    minRule: '16-Tile Hand (17 on draw!) · 5 Melds + 1 Pair · Base + Per-Tai Scoring',
    rows: [
      { name: 'Dealer / Streak / Self-Draw / Concealed', zh: '莊家 / 自摸 / 門清', val: '+1–3 Tai', note: 'Menzen Tsumo (門清一摸三) awards +3 Tai!' },
      { name: 'Dragon / Seat Wind / Round Wind / All Chows', zh: '三元 / 風牌 / 平糊', val: '+1–2 Tai', note: 'Stackable across 5 full melds!' },
      { name: 'All Pongs / Half Flush', zh: '碰碰糊 / 湊一色', val: '+4 Tai', note: 'Five triplets or single suit + honors' },
      { name: 'Pure Flush / Small Three Dragons', zh: '清一色 / 小三元', val: '+4–8 Tai', note: 'Massive Taiwanese 16-tile payouts' },
      { name: 'Big Three Dragons / Four Winds / Five Concealed', zh: '大三元 / 大四喜 / 五暗刻', val: '+8–16 Tai', note: 'Legendary 16-tile monster hands!' },
    ],
  },
};

export function LearnModal({ open, onClose, activeRuleset = 'hk-136-v1' }: LearnModalProps) {
  const [tab, setTab] = useState<GuideTab>('scoring');
  const activeMeta = getRulesetMeta(activeRuleset);
  const cheatSheet = SCORING_CHEAT_SHEETS[activeRuleset];

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="mj-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="How to Play MahjongNOW"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mj-modal mj-learn-modal">
        <div className="mj-modal-header">
          <div className="mj-modal-title">
            <BookOpen size={18} />
            <div>
              <h2>How to Play — 7 Rulesets &amp; VR Fun Mode</h2>
              <p>HK Classic · HK New 18 · Riichi · MCR · ORAMA 18 · SG/MY Animals · Taiwan 16</p>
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
            aria-selected={tab === 'scoring'}
            className={`mj-tab ${tab === 'scoring' ? 'is-active' : ''}`}
            onClick={() => setTab('scoring')}
          >
            <Trophy size={14} /> {activeMeta.shortName} Scoring
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'modes'}
            className={`mj-tab ${tab === 'modes' ? 'is-active' : ''}`}
            onClick={() => setTab('modes')}
          >
            <Globe size={14} /> 7 Modes
          </button>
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
            <ArrowRightCircle size={14} /> Turn &amp; Win
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'claims'}
            className={`mj-tab ${tab === 'claims' ? 'is-active' : ''}`}
            onClick={() => setTab('claims')}
          >
            <Sparkles size={14} /> Claims &amp; Kongs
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
          {tab === 'scoring' && (
            <div className="mj-guide-stack">
              <div className="mj-guide-card is-highlighted-rule">
                <h4>
                  {activeMeta.name} ({activeMeta.chinese})
                </h4>
                <p>{cheatSheet.minRule}</p>
              </div>
              <div className="mj-cheat-table">
                {cheatSheet.rows.map((row) => (
                  <div key={row.name} className="mj-cheat-row">
                    <div>
                      <strong>
                        {row.name} <span className="mj-fan-zh">{row.zh}</span>
                      </strong>
                      <span>{row.note}</span>
                    </div>
                    <em className="mj-cheat-val">{row.val}</em>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'modes' && (
            <div className="mj-guide-stack">
              {RULESET_LIST.map((r) => (
                <div
                  key={r.id}
                  className={`mj-guide-card ${r.id === activeRuleset ? 'is-highlighted-rule' : ''}`}
                >
                  <h4>
                    {r.shortName} ({r.chinese})
                    {r.id === activeRuleset && <span className="mj-pill-you" style={{ marginLeft: 8 }}>ACTIVE</span>}
                  </h4>
                  <p>
                    {r.id === 'hk-136-v1' &&
                      'Fast, approachable classic 136-tile Hong Kong rules. 0 minimum fan, 10-fan cap, standard 4 melds + 1 pair.'}
                    {r.id === 'hk-new18' &&
                      'Popular Batam & SEA Hong Kong New Style (十八番). 3-fan minimum, 18-fan cap, Seven Pairs, 13 Orphans, Pure Straight (一條龍), Five Families (五門齊), Three-Suit Sequences (三相逢), All Calls (全求人), and Consecutive Triplets (三連刻/四連刻).'}
                    {r.id === 'riichi' &&
                      'Authentic Japanese Riichi Mahjong (25,000 start). 14-tile dead wall with live Dora & Ura-Dora, Riichi (立直) 1,000-pt declaration, Ippatsu, Furiten (振聴) enforcement, 1-Yaku minimum (Dora alone cannot win), Chiitoitsu, Kokushi Musou, Yakuman tiers, and 3,000-pt Tenpai draw split.'}
                    {r.id === 'mcr' &&
                      'Official Chinese Competition Rules (國標麻將). Strictly requires 8 Fan minimum (with official 8-Fan Chicken Hand for pure 0-fan shapes), 81-pattern competition scoring including Mixed Straight, Reversible Tiles, Seven Pairs (24), Knitted Honors (12/24), and 8-pt base payout.'}
                    {r.id === 'orama-18' &&
                      'Indonesia PB ORAMA 108 competitive sport format. 8-hand rounds, 5-point minimum, non-negative scoring starting from 0: Self-Draw pays Winner ×8, Discard Win pays Winner ×6, neutral players ×1 each, and discarder 0.'}
                    {r.id === 'sg-my' &&
                      'Beloved Singapore & Malaysia rules (1–5 Tai cap). Features 4 live Animal bonus tiles (Cat 🐱, Mouse 🐭, Rooster 🐓, Centipede 🐛) with instant predator bite payouts and classic Shooter Pays (包牌) discard liability!'}
                    {r.id === 'tw-16' &&
                      'Authentic Taiwanese 16-Tile Mahjong (台灣十六張). Every player starts with 16 tiles (17 on draw!) and builds 5 Melds + 1 Pair with Base + stackable Tai scoring and Menzen Tsumo (+3 Tai)!'}
                  </p>
                </div>
              ))}
              <div className="mj-guide-card">
                <h4>VR Fun (Slapstick 3D Mode)</h4>
                <p>
                  Want PokerStars-VR comedy? Flip the topbar view to <strong>VR Fun</strong>! Goofy avatars sit across the table — click their face to <strong>backhand slap</strong> them, select a tile on your turn and click their head to <strong>yeet your discard into their forehead</strong>, or toss rubber ducks, boba tea, and slam the table. Flip back to <strong>3D</strong> anytime for calm steady play.
                </p>
              </div>
            </div>
          )}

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
                  <h4>Winds (East · South · West · North) &amp; Dragons (Red · Green · White)</h4>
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
                  Draw 1 tile (separated with a <strong>NEW</strong> badge on the right of your rack), then declare a <strong>Win</strong>, <strong>Riichi</strong> (in Riichi mode when closed &amp; Tenpai), <strong>Kong / Kan</strong>, or <strong>Discard</strong> 1 tile.
                </p>
              </div>
              <div className="mj-guide-card">
                <h4>Winning Shapes</h4>
                <p>
                  Standard hands require <strong>4 melds + 1 pair</strong>. In <strong>HK New 18, Riichi, MCR, and ORAMA 18</strong>, you can also win with <strong>Seven Pairs</strong> and <strong>Thirteen Orphans</strong> (plus MCR Knitted Honors!).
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
                    <span>Kong</span>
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
                <ul className="mj-guide-list">
                  <li><strong>Win / Ron (食糊 / 榮和)</strong> — Complete a valid hand meeting your mode’s minimum Fan/Yaku (blocked by Furiten in Riichi).</li>
                  <li><strong>Pong / Pon (碰)</strong> — Claim a matching tile when holding 2 identical tiles (from any seat).</li>
                  <li><strong>Exposed Kong / Kan (明槓)</strong> — Claim a 4th matching tile and draw a replacement tile.</li>
                  <li><strong>Chow / Chi (上)</strong> — Form a 3-tile suit sequence, only from the immediately preceding player.</li>
                </ul>
              </div>
              <div className="mj-guide-card">
                <h4>Priority &amp; Tie-Break</h4>
                <p>
                  Strict server-side priority: <strong>Win &gt; Pong / Kong &gt; Chow</strong>. If two players call Win on the same tile, the player closest counter-clockwise after the discarder wins.
                </p>
              </div>
            </div>
          )}

          {tab === 'controls' && (
            <div className="mj-guide-stack">
              <div className="mj-guide-card">
                <h4>Mobile &amp; Touch Controls</h4>
                <ul className="mj-guide-list">
                  <li><strong>Tap + Discard:</strong> Tap a tile to lift it &amp; see live 叫糊/Tenpai waits, then tap <strong>Discard</strong>.</li>
                  <li><strong>Flick-Up Discard:</strong> Swipe any tile smoothly upward to toss it immediately!</li>
                  <li><strong>Topbar ⋮ Menu:</strong> Quickly switch between 3D, VR Fun, Club, Zen, Sound, and 3D Settings without cluttering your screen.</li>
                </ul>
              </div>
              <div className="mj-guide-card">
                <h4>Desktop Keyboard Shortcuts</h4>
                <ul className="mj-guide-list">
                  <li><kbd>←</kbd> / <kbd>→</kbd> — Select tiles · <kbd>Enter</kbd> / <kbd>Space</kbd> — Confirm discard</li>
                  <li><kbd>W</kbd> Win · <kbd>R</kbd> Riichi · <kbd>K</kbd> Kong · <kbd>P</kbd> Pong · <kbd>C</kbd> Chow · <kbd>X</kbd> / <kbd>Esc</kbd> Pass</li>
                  <li><kbd>T</kbd> Cycle 3D / VR Fun / Club / Zen · <kbd>M</kbd> Mute · <kbd>V</kbd> Voice Mute · <kbd>,</kbd> 3D Settings</li>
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
