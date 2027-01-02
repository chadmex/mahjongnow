import React, { useMemo, useState } from 'react';
import { Check, Copy, RotateCcw, X } from 'lucide-react';

export interface PokerLedgerPlayerRow {
  name: string;
  buyIn: number;
  currentStack: number;
  net: number;
  handsWon: number;
}

export interface PokerLedgerModalProps {
  open: boolean;
  onClose: () => void;
  roomLabel: string;
  handsPlayed: number;
  rows: PokerLedgerPlayerRow[];
  onResetLedger?: () => void;
}

interface SettlementTransfer {
  from: string;
  to: string;
  amount: number;
}

/** Greedy minimal-transfer settlement algorithm (just like PokerNow Ledger!). */
function computeSettlements(rows: PokerLedgerPlayerRow[]): SettlementTransfer[] {
  const debtors = rows
    .filter((r) => r.net < 0)
    .map((r) => ({ name: r.name, amt: Math.abs(r.net) }))
    .sort((a, b) => b.amt - a.amt);
  const creditors = rows
    .filter((r) => r.net > 0)
    .map((r) => ({ name: r.name, amt: r.net }))
    .sort((a, b) => b.amt - a.amt);

  const transfers: SettlementTransfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const d = debtors[i]!;
    const c = creditors[j]!;
    const pay = Math.min(d.amt, c.amt);
    if (pay > 0) {
      transfers.push({ from: d.name, to: c.name, amount: Math.round(pay) });
    }
    d.amt -= pay;
    c.amt -= pay;
    if (d.amt <= 0.5) i += 1;
    if (c.amt <= 0.5) j += 1;
  }
  return transfers;
}

export function PokerLedgerModal({
  open,
  onClose,
  roomLabel,
  handsPlayed,
  rows,
  onResetLedger,
}: PokerLedgerModalProps) {
  const [copied, setCopied] = useState(false);

  const sortedRows = useMemo(() => [...rows].sort((a, b) => b.net - a.net), [rows]);
  const transfers = useMemo(() => computeSettlements(sortedRows), [sortedRows]);
  const totalBuyIn = useMemo(() => rows.reduce((s, r) => s + r.buyIn, 0), [rows]);
  const totalOnTable = useMemo(() => rows.reduce((s, r) => s + r.currentStack, 0), [rows]);

  if (!open) return null;

  const handleCopySummary = async () => {
    const lines = [
      `♠ KOWLOON POKER LEDGER (${roomLabel}) — ${handsPlayed} Hands`,
      ...sortedRows.map(
        (r) =>
          `• ${r.name}: Buy-in $${r.buyIn.toLocaleString()} | Stack $${r.currentStack.toLocaleString()} | Net ${
            r.net >= 0 ? `+$${r.net.toLocaleString()}` : `-$${Math.abs(r.net).toLocaleString()}`
          }`,
      ),
      '',
      transfers.length > 0 ? 'FINAL SETTLEMENT:' : 'FINAL SETTLEMENT: All even ($0 owed)',
      ...transfers.map((t) => `→ ${t.from} pays ${t.to} $${t.amount.toLocaleString()}`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="mj-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Poker Session Ledger"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mj-modal-card pk-ledger-card">
        <div className="mj-modal-head">
          <div>
            <strong>Poker Room Ledger · 籌碼結算表</strong>
            <div style={{ fontSize: '12px', color: 'rgba(244, 232, 210, 0.72)', marginTop: 2 }}>
              {roomLabel} · {handsPlayed} Hands · Total In Play ${totalOnTable.toLocaleString()} (Buy-Ins ${totalBuyIn.toLocaleString()})
            </div>
          </div>
          <button type="button" className="mj-icon-btn" onClick={onClose} aria-label="Close ledger">
            <X size={16} />
          </button>
        </div>

        <div className="pk-ledger-table-wrap">
          <table className="pk-ledger-table">
            <thead>
              <tr>
                <th>Player</th>
                <th>Buy-In</th>
                <th>Stack</th>
                <th>Net P/L</th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((r) => (
                <tr key={r.name}>
                  <td>
                    <strong>{r.name}</strong>
                    {r.handsWon > 0 && <small className="pk-ledger-wins"> · {r.handsWon}W</small>}
                  </td>
                  <td>${r.buyIn.toLocaleString()}</td>
                  <td>${r.currentStack.toLocaleString()}</td>
                  <td className={r.net > 0 ? 'is-up' : r.net < 0 ? 'is-down' : ''}>
                    {r.net >= 0 ? `+$${r.net.toLocaleString()}` : `-$${Math.abs(r.net).toLocaleString()}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="pk-settlement-box">
          <div className="pk-settings-label">Final Settlement (Minimal Transfers)</div>
          {transfers.length === 0 ? (
            <div className="pk-settlement-empty">Everyone is square — no transfers needed yet.</div>
          ) : (
            <ul className="pk-settlement-list">
              {transfers.map((t, idx) => (
                <li key={`${t.from}-${t.to}-${idx}`}>
                  <span className="pk-settle-from">{t.from}</span>
                  <span className="pk-settle-arrow">pays</span>
                  <span className="pk-settle-to">{t.to}</span>
                  <strong className="pk-settle-amt">${t.amount.toLocaleString()}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="pk-ledger-footer">
          <button type="button" className="pk-settings-chip is-active" onClick={() => void handleCopySummary()}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span>{copied ? 'Copied Settlement!' : 'Copy Final Tally'}</span>
          </button>
          {onResetLedger && (
            <button type="button" className="pk-settings-chip" onClick={onResetLedger}>
              <RotateCcw size={13} />
              <span>Reset Ledger</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
