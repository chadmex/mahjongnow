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
import { useLocale } from '../lib/i18n';
import { MahjongTile } from './MahjongTile';

interface LearnModalProps {
  open: boolean;
  onClose: () => void;
  activeRuleset?: RulesetId;
}

type GuideTab = 'scoring' | 'modes' | 'tiles' | 'flow' | 'claims' | 'controls';

interface CheatSheet {
  minRule: string;
  minRuleIndo?: string;
  rows: { name: string; zh: string; val: string; note: string; noteIndo?: string }[];
}

const SCORING_CHEAT_SHEETS: Record<RulesetId, CheatSheet> = {
  'hk-136-v1': {
    minRule: '0 Fan minimum · 10 Fan cap · 4 melds + 1 pair (plus 13 Orphans!) · Dealer retains on draw',
    minRuleIndo: 'Minimal 0 Fan · Batas 10 Fan · 4 set + 1 pasang (termasuk 13 Yatim) · Bandar tetap saat seri',
    rows: [
      { name: 'Self-Draw / Concealed / Last Tile Draw', zh: '自摸 / 門前清 / 海底撈月', val: '+1 Fan', note: 'Sea-Bottom Moon applies to Self-Draw off the final tile' },
      { name: 'Dragon / Seat / Round Wind', zh: '三元牌 / 風牌', val: '+1 Fan', note: 'Triplet or Kong of Dragons or active Wind' },
      { name: 'All Chows', zh: '平糊', val: '+1 Fan', note: '4 sequences + non-honor pair' },
      { name: 'All Pongs / Half Flush', zh: '對對糊 / 混一色', val: '+3 Fan', note: '4 triplets/kongs or one suit + honors' },
      { name: 'Pure Flush', zh: '清一色', val: '+7 Fan', note: 'Single numbered suit only' },
      { name: 'Limit Hands (13 Orphans, Big 3 Dragons, 4 Winds, 9 Gates)', zh: '例牌 / 爆棚', val: '10 Fan', note: 'Instant maximum 10-Fan limit payout' },
    ],
  },
  'hk-new18': {
    minRule: '3 Fan minimum · 18 Fan cap · Seven Pairs (4 Fan, stacks with Flush/Honors) & 13 Orphans',
    minRuleIndo: 'Minimal 3 Fan · Batas 18 Fan · 7 Pasang (4 Fan, bisa ditumpuk) & 13 Yatim',
    rows: [
      { name: 'All Simples / Concealed / Self-Draw', zh: '斷么九 / 門清 / 自摸', val: '+1–2 Fan', note: 'Fast building blocks toward the 3-Fan minimum' },
      { name: 'All Pongs / Half Flush / Pure Straight', zh: '對對糊 / 混一色 / 一條龍', val: '+3 Fan', note: 'Meets the 3-Fan minimum on its own' },
      { name: 'Seven Pairs / Five Families / 3-Suit Seq', zh: '七對子 / 五門齊 / 三相逢', val: '+3–4 Fan', note: 'Seven Pairs scores 4 Fan and stacks with Flushes & All Honors' },
      { name: '3 Concealed Triplets / 3 Consecutive', zh: '三暗刻 / 三連刻', val: '+3–4 Fan', note: 'High-value triplet builders' },
      { name: 'Pure Flush / All Honors', zh: '清一色 / 字一色', val: '+7–10 Fan', note: 'Premium flush & honor hands' },
      { name: '13 Orphans / 4 Concealed / Big 4 Winds', zh: '十三么 / 四暗刻 / 大四喜', val: '13–18 Fan', note: 'Grand limit hands up to 18 Fan' },
    ],
  },
  riichi: {
    minRule: '1 Yaku min (Dora alone cannot win) · 1,000+ pts to Riichi · Furiten & 0-Yaku Temp Furiten · Authentic Fu + Han',
    minRuleIndo: 'Minimal 1 Yaku (Dora saja tidak sah) · Butuh ≥1.000 poin untuk Riichi · Furiten berlaku penuh',
    rows: [
      { name: 'Riichi / Double Riichi / Ippatsu', zh: '立直 / 雙立直 / 一發', val: '1–2 Han', note: 'Closed Tenpai bet 1,000 pts (adds Ura-Dora on win)' },
      { name: 'Tanyao / Pinfu / Yakuhai / Menzen Tsumo', zh: '斷么九 / 平和 / 役牌', val: '1 Han', note: 'Core 1-Yaku openers (Pinfu needs ryanmen wait)' },
      { name: 'Chiitoitsu / Toitoi / Sanshoku / Ittsuu', zh: '七對子 / 對對和 / 三色 / 一氣', val: '2 Han', note: '7 Pairs (25 fu), All Triplets, 3-Suit Seq, Pure Straight' },
      { name: 'Honitsu / Chinitsu', zh: '混一色 / 清一色', val: '3 / 6 Han', note: 'Half Flush (-1 open) / Pure Flush (-1 open)' },
      { name: 'Mangan / Haneman / Baiman / Sanbaiman', zh: '滿貫 ～ 三倍滿', val: '5–12 Han', note: '4-Han 40+ fu also pays Mangan (8,000 / 12,000)' },
      { name: 'Yakuman (Kokushi, Suuankou, Daisangen, Suukantsu)', zh: '役滿', val: '13+ Han', note: '32,000 / 48,000 — Kokushi can rob Concealed Kan!' },
    ],
  },
  mcr: {
    minRule: '8 Fan minimum (Chinese Official MCR) · Non-stacking exclusions enforced · Mandatory dealer rotation',
    minRuleIndo: 'Minimal 8 Fan (Resmi MCR Tiongkok) · Aturan non-stacking berlaku · Bandar selalu bergilir',
    rows: [
      { name: 'Chicken Hand (exact 0-fan hand)', zh: '無番和', val: '8 Fan', note: 'Only valid if NO other scoring pattern applies' },
      { name: 'Double Pung / Mixed Two Kongs', zh: '雙同刻 / 雙明槓', val: '2–5 Fan', note: 'Handy MCR combinators to bridge from 6 to 8 Fan' },
      { name: 'Mixed Straight / Reversible Tiles / Mixed Shifted Chows', zh: '花龍 / 推不倒 / 三色三步高', val: '6–8 Fan', note: 'Signature 8-Fan competition shortcuts' },
      { name: 'All Pungs / Half Flush / Melded+Concealed Kong', zh: '碰碰和 / 混一色 / 明暗槓', val: '6 Fan', note: 'Combine with 2+ pts (Dragon / Concealed / All Simples)' },
      { name: 'Lesser / Greater Honors & Knitted Tiles', zh: '全不靠 / 七星不靠', val: '12 / 24 Fan', note: 'Special non-standard 14-tile knitted wins' },
      { name: 'Seven Pairs / Pure Flush / All Even Pungs', zh: '七對 / 清一色 / 全雙刻', val: '24 Fan', note: 'All Even Pungs = 4 triplets + pair of 2/4/6/8 tiles' },
      { name: '13 Orphans / 7 Shifted Pairs / Big 3 Dragons / 9 Gates', zh: '十三么 / 連七對 / 大三元', val: '88 Fan', note: 'Top-tier 88-Fan MCR hands' },
    ],
  },
  'orama-18': {
    minRule: 'PB ORAMA 108 (Kejuaraan 2026 - Final) · 144 Tiles (8 Flowers + 4 Wildcard Jokers) · 8-Game Match · Kejuaraan 5-pt (5s) / Pemula 0-pt (8s) + 2×15s Ext',
    minRuleIndo: 'PB ORAMA 108 Resmi (Versi Kejuaraan 2026 - Final) · 144 Ubin (8 Bunga + 4 Joker) · 8 Permainan · Kejuaraan min 5 Poin (5d) / Pemula 0 Poin (8d) + 2×15d Ekstensi',
    rows: [
      {
        name: 'Non-Negative Conversion (BAB IX)',
        zh: 'Zi-Mo ×8 · HU ×6 / ×1 / 0',
        val: '×8 / ×6',
        note: 'Zi-Mo = Total Pts × 8. HU = Winner ×6, Discarder 0, both neutral defenders ×1 each!',
        noteIndo: 'Zi-Mo = Total Poin × 8. HU = Pemenang ×6, Pembuang 0, 2 pemain netral masing-masing ×1!',
      },
      {
        name: 'Penanda Joker & BAB XIII.7 Guard',
        zh: '4 Wildcard Jokers',
        val: 'A / B',
        note: '1 tail tile reveals Penanda Joker → next cyclic tile is Wildcard! Jokers CANNOT be discarded or exposed. Pattern points use Column A (with Joker) or Column B (No Joker).',
        noteIndo: '1 ubin ekor jadi Penanda Joker → ubin berikutnya jadi 4 Joker Wildcard! Joker DILARANG dibuang/dibuka (BAB XIII.7). Nilai pola: Kolom A (pakai Joker) / Kolom B (tanpa Joker).',
      },
      {
        name: '8 Official Flowers (4 Red + 4 Black)',
        zh: '春夏秋冬 · 梅蘭菊竹',
        val: '+1 / +4 / +10',
        note: 'Each Flower = +1 pt (B). 4 Flowers of same color = +4 pts. All 8 Flowers = +10 pts!',
        noteIndo: '1 Bunga = +1 poin. 4 Bunga Merah (春夏秋冬) atau 4 Hitam (梅蘭菊竹) = +4 poin. 8 Bunga lengkap = +10 poin!',
      },
      {
        name: 'Direct Instant Quad Bonus (BAB X)',
        zh: 'Kuartet Tertutup / Terbuka',
        val: '+6 / +3',
        note: 'Concealed Quad = +6 pts, Open/Promoted Quad = +3 pts — added DIRECTLY to Match Score even if you do not win the hand!',
        noteIndo: 'Kuartet Tertutup = +6 poin, Kuartet Terbuka/Promosi = +3 poin — langsung masuk Skor Akhir meski tidak menang!',
      },
      {
        name: 'Core Patterns (BAB XI — 35 Official)',
        zh: 'Pola A (Joker) / B (Tanpa Joker)',
        val: '1–20 Pts',
        note: 'Self-Draw (1/2), All Triplets (2/4), Half Flush (3/6), Pure Straight (3/6), 7 Pairs (4/8), Pure Flush (6/12), 13 Orphans (10/20), Trio Joker (20), 4 Jokers Instant Win (10)!',
        noteIndo: 'Zi-Mo (1/2), Semua Triple (2/4), Setengah Warna (3/6), Deret 1-9 (3/6), 7 Pasang (4/8), Satu Warna (6/12), 13 Yatim (10/20), Trio Joker (20), 4 Joker Langsung Menang (10)!',
      },
      {
        name: 'Missed HU Furiten & 8-Game Rotation',
        zh: 'BAB XII.8 · 108 Format',
        val: '8 Games',
        note: 'Skipping a legal HU blocks claiming HU until your next draw (Zi-Mo still allowed). Dealer rotates strictly every game across 8 hands.',
        noteIndo: 'Melewatkan HU melarang klaim HU buangan hingga ambil berikutnya (Zi-Mo tetap sah). Bandar selalu bergilir tiap permainan (8 ronde).',
      },
    ],
  },
  'sg-my': {
    minRule: '1 Tai min · 5 Tai Shooter-Pays (包牌) · 4 Seeded Animals (🐱🐭🐓🐛) w/ tail draw & +30/+60 instant bites!',
    minRuleIndo: 'Minimal 1 Tai · Batas 5 Tai Shooter-Pays (包牌) · 4 Kartu Hewan (🐱🐭🐓🐛) bayar gigitan instan!',
    rows: [
      { name: 'Animal Bonus & Predator Bite', zh: '動物牌 (貓鼠雞蜈蚣)', val: '+1 Tai · +30/+60', note: 'Seeded random draws replace from wall tail. Matching predator pair pays +30 (+60 Hidden Bite!). No double-counted Tai.' },
      { name: 'Dragon / Seat Wind / Round Wind', zh: '三元 / 風牌', val: '+1 Tai', note: 'Quickest ways to hit the 1-Tai minimum' },
      { name: 'All Pongs / Half Flush', zh: '對對糊 / 混一色', val: '+2 Tai', note: 'Classic Singapore & Malaysia kopitiam staples' },
      { name: 'Pure Flush / Lesser 3 Dragons / Big Pinfu', zh: '清一色 / 小三元 / 大平胡', val: '+4 Tai', note: 'Big Pinfu requires two-sided wait (ryanmen) with no honors' },
      { name: 'Shooter Pays (Bao Pai) on Discard Win', zh: '放銃包牌', val: 'Full Payout', note: 'Discarder pays the entire table’s share' },
      { name: '5 Tai Limit (13 Orphans / Big 3 Dragons / All Honors)', zh: '滿台 / 爆台', val: '5 Tai Max', note: 'Instant 5-Tai ceiling!' },
    ],
  },
  'tw-16': {
    minRule: '16-Tile Hand (17 on draw) · 5 Melds + 1 Pair · 16-Tile Dead Wall (鐵八墩) · 連莊拉莊 (2N+1 Tai win & loss!)',
    minRuleIndo: '16 Ubin (17 saat ambil) · 5 Set + 1 Pasang · Tembok Mati 16 Ubin · Bonus Beruntun Bandar (2N+1 Tai)',
    rows: [
      { name: 'Dealer Streak (Lian Zhuang La Zhuang)', zh: '連莊拉莊', val: '2N+1 Tai', note: 'Dealer streak N adds (2N+1) Tai both when Dealer wins AND when Dealer pays out!' },
      { name: 'Self-Draw / Concealed / Menzen Tsumo', zh: '自摸 / 門清 / 門清一摸三', val: '+1–3 Tai', note: 'Concealed Self-Draw awards +3 Tai total' },
      { name: 'Dragon / Wind / Ping Hu (Two-Sided Wait)', zh: '三元 / 風牌 / 平糊', val: '+1–2 Tai', note: 'Ping Hu requires all chows, non-value pair, and 2-sided wait' },
      { name: 'All Pongs / Half Flush', zh: '碰碰糊 / 湊一色', val: '+4 Tai', note: 'Five triplets or single suit + honors' },
      { name: 'Pure Flush / Small Three Dragons', zh: '清一色 / 小三元', val: '+4–8 Tai', note: 'Massive Taiwanese 16-tile payouts' },
      { name: 'Big 3 Dragons / 4 Winds / 5 Concealed', zh: '大三元 / 大四喜 / 五暗刻', val: '+8–16 Tai', note: 'Legendary 16-tile monster hands' },
    ],
  },
};

export function LearnModal({ open, onClose, activeRuleset = 'hk-136-v1' }: LearnModalProps) {
  const { isIndo, pick } = useLocale();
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
      aria-label={pick('How to Play MahjongNOW', 'Panduan Bermain MahjongNOW')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mj-modal mj-learn-modal">
        <div className="mj-modal-header">
          <div className="mj-modal-title">
            <BookOpen size={18} />
            <div>
              <h2>{pick('Parlor House Rules — 7 Regional Rulesets', 'Panduan Resmi — 7 Aturan Mahjong')}</h2>
              <p>
                {pick(
                  'HK Classic · HK New 18 · Riichi · MCR · PB ORAMA 108 · SG/MY · Taiwan 16',
                  'PB ORAMA 108 (Kejuaraan 2026) · HK Classic · HK 18 · Riichi · MCR · SG/MY · Taiwan 16',
                )}
              </p>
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
            <Trophy size={14} /> {activeMeta.shortName} {pick('Scoring', 'Poin')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'modes'}
            className={`mj-tab ${tab === 'modes' ? 'is-active' : ''}`}
            onClick={() => setTab('modes')}
          >
            <Globe size={14} /> {pick('7 Modes', '7 Aturan')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'tiles'}
            className={`mj-tab ${tab === 'tiles' ? 'is-active' : ''}`}
            onClick={() => setTab('tiles')}
          >
            <Layers size={14} /> {pick('Tiles', 'Ubin')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'flow'}
            className={`mj-tab ${tab === 'flow' ? 'is-active' : ''}`}
            onClick={() => setTab('flow')}
          >
            <ArrowRightCircle size={14} /> {pick('Turn & Win', 'Giliran')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'claims'}
            className={`mj-tab ${tab === 'claims' ? 'is-active' : ''}`}
            onClick={() => setTab('claims')}
          >
            <Sparkles size={14} /> {pick('Claims & Kongs', 'Klaim & Kuartet')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'controls'}
            className={`mj-tab ${tab === 'controls' ? 'is-active' : ''}`}
            onClick={() => setTab('controls')}
          >
            <Keyboard size={14} /> {pick('Controls', 'Kontrol')}
          </button>
        </div>

        <div className="mj-learn-body">
          {tab === 'scoring' && (
            <div className="mj-guide-stack">
              <div className="mj-guide-card is-highlighted-rule">
                <h4>
                  {activeMeta.name} ({activeMeta.chinese})
                </h4>
                <p>{isIndo && cheatSheet.minRuleIndo ? cheatSheet.minRuleIndo : cheatSheet.minRule}</p>
              </div>
              <div className="mj-cheat-table">
                {cheatSheet.rows.map((row) => (
                  <div key={row.name} className="mj-cheat-row">
                    <div>
                      <strong>
                        {row.name} <span className="mj-fan-zh">{row.zh}</span>
                      </strong>
                      <span>{isIndo && row.noteIndo ? row.noteIndo : row.note}</span>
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
                      pick(
                        'Fast, approachable classic 136-tile Hong Kong rules. 0 min fan, 10-fan cap, 4 melds + pair (plus 13 Orphans), dealer retains on draw, and 3-dice wall break.',
                        'Aturan klasik Hong Kong 136 ubin. Minimal 0 Fan, batas 10 Fan, 4 set + pasang (plus 13 Yatim), bandar tetap saat seri.',
                      )}
                    {r.id === 'hk-new18' &&
                      'Batam & SEA Hong Kong New Style (十八番). 3-fan min, 18-fan cap, Seven Pairs (4 Fan, stackable with Flush/Honors), 13 Orphans, Pure Straight, Five Families, and Consecutive Triplets.'}
                    {r.id === 'riichi' &&
                      'Authentic Japanese Riichi Mahjong (25,000 start). 14-tile dead wall with Dora & Ura-Dora, 1,000+ pts to Riichi, Ippatsu, Furiten & 0-Yaku Temp Furiten, Kokushi robbing Concealed Kan, and 2-dice break.'}
                    {r.id === 'mcr' &&
                      'Official Chinese Competition Rules (國標麻將). Strictly 8 Fan min (including 8-Fan Chicken Hand), non-stacking exclusions, All Even Pungs (24), Seven Shifted Pairs (88), Knitted Honors (12/24), and 2-dice break.'}
                    {r.id === 'orama-18' &&
                      pick(
                        'Official Indonesia PB ORAMA 108 (Versi Kejuaraan 2026 - Final). 144 tiles (8 Flowers + 4 Wildcard Jokers via Penanda Joker), 35 official A/B patterns, +6/+3 direct instant Quad points, 8-game rotation, Zi-Mo ×8 & HU ×6/×1/0 non-negative scoring, and 5s Kejuaraan / 8s Pemula clock + 2×15s extensions.',
                        'Resmi Majiang Sport Indonesia PB ORAMA 108 (Versi Kejuaraan 2026 - Final). 144 ubin (8 Bunga + 4 Joker dari Penanda Joker), 35 pola resmi Kolom A/B, bonus Kuartet langsung +6/+3, 8 permainan bandar bergilir, skor non-negatif Zi-Mo ×8 & HU ×6/×1/0, timer 5d Kejuaraan / 8d Pemula + 2×15d ekstensi.',
                      )}
                    {r.id === 'sg-my' &&
                      'Singapore & Malaysia 1–5 Tai rules. 4 seeded Animal tiles (Cat 🐱, Mouse 🐭, Rooster 🐓, Centipede 🐛) with tail replacement draws, +30/+60 instant bites, two-sided Big Pinfu, and Shooter Pays (包牌).'}
                    {r.id === 'tw-16' &&
                      'Authentic Taiwanese 16-Tile Mahjong (台灣十六張). 16-tile hand (17 on draw) building 5 Melds + 1 Pair, 16-tile Iron Eight Stacks (鐵八墩) dead wall, 連莊拉莊 2N+1 Tai streak (both win & loss), and Menzen Tsumo (+3 Tai).'}
                  </p>
                </div>
              ))}
              <div className="mj-guide-card">
                <h4>{pick('Backroom Chaos & Interactive 3D Dice', 'Mode Backroom Chaos & Dadu 3D Interaktif')}</h4>
                <p>
                  {pick(
                    'Flip to Backroom in the topbar for slapstick 3D parlor props, Boss Ah Fatt, and table flips — or open the Dice tray anytime to charge, aim, and throw 2 or 3 Ivory / Jade / Brass 3D dice (with Controlled Dice unlocked on Free & Chaos tables, while Ranked Stakes enforce 100% fair RNG!).',
                    'Klik Backroom di bilah atas untuk mode seru 3D dengan properti komedi — atau buka menu Dadu kapan saja untuk menahan tenaga, mengarahkan sudut, dan melempar 2/3 dadu 3D Gading/Giok/Kuningan (Dadu Kontrol terbuka di meja Gratis & Chaos; meja Peringkat 100% RNG adil!).',
                  )}
                </p>
              </div>
            </div>
          )}

          {tab === 'tiles' && (
            <div className="mj-guide-stack">
              <p className="mj-guide-lead">
                {pick(
                  'Standard tables use 136 tiles (4 copies of 34 tiles). PB ORAMA 108 adds 8 official Flowers (4 Red 春夏秋冬 + 4 Black 梅蘭菊竹 = 144 tiles) plus 4 Wildcard Jokers revealed by the Penanda Joker tail tile. SG/MY adds 4 Animal tiles.',
                  'Meja standar memakai 136 ubin. PB ORAMA 108 memakai 144 ubin (termasuk 8 Bunga resmi: 4 Merah 春夏秋冬 + 4 Hitam 梅蘭菊竹) serta 4 Joker Wildcard yang ditentukan oleh ubin ekor Penanda Joker!',
                )}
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
                <h4>{pick('Turn Order & Official Shot Clock', 'Urutan Giliran & Timer Resmi')}</h4>
                <p>
                  {pick(
                    'Play moves counter-clockwise: East (東) → South (南) → West (西) → North (北). Every table runs an authoritative turn shot clock (15s Blitz / 25s Classic / 45s Tea / ORAMA 8s Pemula / ORAMA 5s Kejuaraan + 2×15s extensions / Unlimited). Running out of time safely auto-discards your drawn tile (Tsumogiri).',
                    'Giliran berlawanan arah jarum jam: Timur (東) → Selatan (南) → Barat (西) → Utara (北). Timer giliran resmi aktif (ORAMA 8d Pemula / 5d Kejuaraan + 2×15d ekstensi, atau 15d/25d/45d/Bebas). Jika waktu habis, ubin terbaru otomatis dibuang dengan aman.',
                  )}
                </p>
              </div>
              <div className="mj-guide-card">
                <h4>{pick('Winning Shapes', 'Susunan Menang')}</h4>
                <p>
                  {pick(
                    '13-tile modes win with 4 melds + 1 pair (Taiwan 16 uses 5 melds + 1 pair). HK New 18, Riichi, MCR, and PB ORAMA 108 also support Seven Pairs and Thirteen Orphans (plus HK Classic 13 Orphans, MCR Knitted Honors, and ORAMA 4-Joker Instant Win!).',
                    'Mode 13 ubin butuh 4 set + 1 pasang (Taiwan 16 butuh 5 set + 1 pasang). PB ORAMA 108, HK 18, Riichi, dan MCR juga mendukung 7 Pasang & 13 Yatim (ditambah 4 Joker Langsung Menang khusus ORAMA 108!).',
                  )}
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
                <h4>{pick('Claiming a Discard', 'Klaim Ubin Buangan')}</h4>
                <ul className="mj-guide-list">
                  <li><strong>Win / HU / Ron (食糊 / 榮和)</strong> — Complete a valid hand meeting minimum points (blocked by Furiten in Riichi or Missed HU in ORAMA BAB XII.8).</li>
                  <li><strong>Pong / Triple (碰)</strong> — Claim a matching tile when holding 2 identical tiles (from any seat).</li>
                  <li><strong>Kong / Kuartet (槓)</strong> — Claim a 4th matching tile &amp; draw a replacement (in PB ORAMA 108, scores instant +3 Open / +6 Concealed direct points!).</li>
                  <li><strong>Chow / Seri (上)</strong> — Form a 3-tile suit sequence from the immediately preceding player.</li>
                </ul>
              </div>
              <div className="mj-guide-card">
                <h4>{pick('Priority & Tie-Break', 'Prioritas Klaim')}</h4>
                <p>
                  {pick(
                    'Strict server-side priority: Win > Pong / Kong > Chow. If two players call Win on the same tile, the player closest counter-clockwise after the discarder wins.',
                    'Prioritas mutlak server: HU (Menang) > Pong / Kuartet > Seri (Chow). Jika 2 pemain klaim HU bersamaan, pemain terdekat berlawanan arah jarum jam dari pembuang yang menang.',
                  )}
                </p>
              </div>
            </div>
          )}

          {tab === 'controls' && (
            <div className="mj-guide-stack">
              <div className="mj-guide-card">
                <h4>{pick('Touch, Dice & Language Controls', 'Kontrol Sentuh, Dadu & Bahasa')}</h4>
                <ul className="mj-guide-list">
                  <li><strong>Tap or Flick-Up:</strong> Tap a tile to lift it &amp; see live Tenpai waits, or swipe upward to discard immediately!</li>
                  <li><strong>3D Dice Tray (Dadu):</strong> Click the topbar <strong>Dice / Dadu</strong> pill or click the 3D dice on the center compass to hold-charge power, adjust aim/spin, and throw 2 or 3 dice!</li>
                  <li><strong>Language Toggle:</strong> Tap <strong>ID · EN</strong> / <strong>EN · 中文</strong> in the topbar anytime to switch between Bahasa Indonesia/English and English/中文.</li>
                </ul>
              </div>
              <div className="mj-guide-card">
                <h4>{pick('Desktop Keyboard Shortcuts', 'Pintasan Keyboard Desktop')}</h4>
                <ul className="mj-guide-list">
                  <li><kbd>←</kbd> / <kbd>→</kbd> — Select tiles · <kbd>Enter</kbd> / <kbd>Space</kbd> — Confirm discard</li>
                  <li><kbd>W</kbd> Win · <kbd>R</kbd> Riichi · <kbd>K</kbd> Kong · <kbd>P</kbd> Pong · <kbd>C</kbd> Chow · <kbd>X</kbd> / <kbd>Esc</kbd> Pass</li>
                  <li><kbd>T</kbd> Cycle 3D / Backroom / Club / Zen · <kbd>M</kbd> Mute · <kbd>V</kbd> Voice Mute · <kbd>,</kbd> Settings</li>
                </ul>
              </div>
            </div>
          )}
        </div>

        <div className="mj-modal-footer">
          <button type="button" className="mj-btn mj-btn--primary" onClick={onClose}>
            {pick('Got It — Back to Table', 'Mengerti — Kembali ke Meja')}
          </button>
        </div>
      </div>
    </div>
  );
}
