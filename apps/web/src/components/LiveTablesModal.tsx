import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, Plus, RefreshCw, Sparkles, UserPlus, Users, X } from 'lucide-react';
import { SEAT_WINDS, getStakeTier } from '@mahjongnow/engine';
import type { PublicRoomSummary } from '@mahjongnow/engine';
import { fetchLiveRooms } from '../lib/api';
import { fetchLivePokerRooms, type PublicPokerRoomSummary } from '../lib/usePokerRoom';
import { useLocale } from '../lib/i18n';
import { soundEngine } from '../lib/sound';

interface LiveTablesModalProps {
  open: boolean;
  onClose: () => void;
  onSpectateRoom: (code: string) => void;
  onJoinLobbyRoom: (code: string) => Promise<void>;
  onTakeBotSeatInRoom: (code: string) => Promise<void>;
  onJoinPokerRoom?: (code: string) => void;
  onCreatePrivate?: () => Promise<void>;
  onStartCageMatch?: () => Promise<void>;
  onRoomsCountChange?: (count: number) => void;
}

type LiveFilter = 'all' | 'joinable' | 'playing' | 'poker';

export const LiveTablesModal: React.FC<LiveTablesModalProps> = ({
  open,
  onClose,
  onSpectateRoom,
  onJoinLobbyRoom,
  onTakeBotSeatInRoom,
  onJoinPokerRoom,
  onCreatePrivate,
  onStartCageMatch,
  onRoomsCountChange,
}) => {
  const { t } = useLocale();
  const [rooms, setRooms] = useState<PublicRoomSummary[]>([]);
  const [pokerRooms, setPokerRooms] = useState<PublicPokerRoomSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<LiveFilter>('all');
  const [joiningCode, setJoiningCode] = useState<string | null>(null);

  const loadRooms = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [mjRes, pkRes] = await Promise.allSettled([fetchLiveRooms(), fetchLivePokerRooms()]);
        const nextMj = mjRes.status === 'fulfilled' ? mjRes.value.rooms : [];
        const nextPk = pkRes.status === 'fulfilled' ? pkRes.value.rooms : [];
        setRooms(nextMj);
        setPokerRooms(nextPk);
        onRoomsCountChange?.(nextMj.length + nextPk.length);
        if (mjRes.status === 'rejected' && pkRes.status === 'rejected') {
          setError(mjRes.reason instanceof Error ? mjRes.reason.message : 'Unable to load live tables.');
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to load live tables.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [onRoomsCountChange],
  );

  useEffect(() => {
    if (!open) return;
    void loadRooms(false);
    const id = window.setInterval(() => {
      void loadRooms(true);
    }, 6000);
    return () => window.clearInterval(id);
  }, [open, loadRooms]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filteredRooms = useMemo(() => {
    if (filter === 'poker') return [];
    if (filter === 'joinable') {
      return rooms.filter((r) => r.canJoinSeat || r.canTakeBotSeat || r.viewerInRoom);
    }
    if (filter === 'playing') {
      return rooms.filter((r) => r.status === 'playing' || r.status === 'hand_over');
    }
    return rooms;
  }, [rooms, filter]);

  const filteredPokerRooms = useMemo(() => {
    if (filter === 'joinable') {
      return pokerRooms.filter((r) => r.canTakeBotSeat || r.viewerInRoom);
    }
    return pokerRooms;
  }, [pokerRooms, filter]);

  if (!open) return null;

  const handleJoinClick = async (room: PublicRoomSummary) => {
    soundEngine.playSelect();
    if (room.viewerInRoom) {
      onSpectateRoom(room.roomCode);
      return;
    }
    setJoiningCode(room.roomCode);
    setError(null);
    try {
      if (room.canJoinSeat) {
        await onJoinLobbyRoom(room.roomCode);
      } else if (room.canTakeBotSeat) {
        await onTakeBotSeatInRoom(room.roomCode);
      } else {
        onSpectateRoom(room.roomCode);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to enter table.');
    } finally {
      setJoiningCode(null);
    }
  };

  return (
    <div
      className="mj-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('Live Tables', 'Meja Aktif', '進行中牌桌')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mj-modal mj-modal--live-tables">
        <div className="mj-modal-header">
          <div className="mj-live-modal__title">
            <span className="mj-live-dot" aria-hidden="true" />
            <div>
              <h2>{t('Live Tables', 'Meja Aktif', '進行中牌桌')}</h2>
              <p className="mj-live-modal__sub">
                {t(
                  'Jump into an open seat, replace a bot mid-hand, or spectate live.',
                  'Masuk kursi kosong, gantikan bot di tengah ronde, atau tonton langsung.',
                  '加入空位、中途接手電腦位，或即時觀戰正在開打的牌局。',
                )}
              </p>
            </div>
          </div>
          <div className="mj-live-modal__head-actions">
            <button
              type="button"
              className="mj-icon-btn"
              onClick={() => void loadRooms(false)}
              disabled={loading}
              aria-label={t('Refresh live tables', 'Segarkan daftar meja', '刷新牌桌列表')}
              title={t('Refresh', 'Segarkan', '刷新')}
            >
              <RefreshCw size={15} className={loading ? 'mj-spin' : ''} />
            </button>
            <button type="button" className="mj-icon-btn" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="mj-live-modal__filters" role="tablist" aria-label="Filter live tables">
          {(
            [
              { id: 'all', label: t('All', 'Semua', '全部'), count: rooms.length + pokerRooms.length },
              {
                id: 'poker',
                label: t('🃏 Poker', '🃏 Poker', '🃏 德州撲克'),
                count: pokerRooms.length,
              },
              {
                id: 'joinable',
                label: t('Open Seats', 'Kursi Terbuka', '可加入'),
                count:
                  rooms.filter((r) => r.canJoinSeat || r.canTakeBotSeat || r.viewerInRoom).length +
                  pokerRooms.filter((r) => r.canTakeBotSeat || r.viewerInRoom).length,
              },
              {
                id: 'playing',
                label: t('In Play', 'Sedang Main', '對戰中'),
                count:
                  rooms.filter((r) => r.status === 'playing' || r.status === 'hand_over').length +
                  pokerRooms.length,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              className={`mj-live-filter-btn ${filter === tab.id ? 'is-active' : ''}`}
              onClick={() => {
                soundEngine.playSelect();
                setFilter(tab.id);
              }}
            >
              <span>{tab.label}</span>
              <span className="mj-live-filter-btn__count mj-tabular">{tab.count}</span>
            </button>
          ))}
        </div>

        {error && (
          <div className="mj-error-banner" role="alert" style={{ marginBottom: 12 }}>
            {error}
          </div>
        )}

        <div className="mj-live-modal__body">
          {loading && rooms.length === 0 && pokerRooms.length === 0 ? (
            <div className="mj-live-empty">
              <p>{t('Scanning active tables…', 'Mencari meja aktif…', '正在掃描進行中的牌桌…')}</p>
            </div>
          ) : filteredRooms.length === 0 && filteredPokerRooms.length === 0 ? (
            <div className="mj-live-empty">
              <strong>
                {rooms.length === 0 && pokerRooms.length === 0
                  ? t('No live public tables yet', 'Belum ada meja publik aktif', '目前沒有公開牌桌')
                  : t('No tables match this filter', 'Tidak ada meja sesuai filter', '沒有符合篩選的牌桌')}
              </strong>
              <p>
                {t(
                  'Open a public room so friends and players can join or spectate right away.',
                  'Buka meja publik agar teman & pemain bisa langsung bergabung atau menonton.',
                  '立即開設公開牌桌，讓好友與玩家隨時加入或觀戰。',
                )}
              </p>
              <div className="mj-live-empty__actions">
                {onCreatePrivate && (
                  <button
                    type="button"
                    className="mj-btn mj-btn--primary"
                    onClick={() => {
                      onClose();
                      void onCreatePrivate();
                    }}
                  >
                    <Plus size={15} />
                    <span>{t('Open Public Room', 'Buka Meja Publik', '開設公開房')}</span>
                  </button>
                )}
                {onStartCageMatch && (
                  <button
                    type="button"
                    className="mj-btn mj-btn--secondary"
                    onClick={() => {
                      onClose();
                      void onStartCageMatch();
                    }}
                  >
                    <Sparkles size={14} />
                    <span>{t('Watch AI Cage Match', 'Tonton AI Cage', '觀看 AI 對戰')}</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <ul className="mj-live-room-list">
              {filteredPokerRooms.map((pk) => (
                <li key={`pk-${pk.code}`} className="mj-live-room-card">
                  <div className="mj-live-room-card__main">
                    <div className="mj-live-room-card__top">
                      <span className="mj-live-room-code mj-tabular">#{pk.code}</span>
                      <span className="mj-live-status-pill is-live">
                        🃏 Poker · Hand {Math.max(1, pk.handNumber)}
                      </span>
                      <span className="mj-live-meta-pill">
                        {pk.highRoller ? 'High Roller' : 'Standard'} ({pk.smallBlind}/{pk.bigBlind})
                      </span>
                      <span className="mj-live-meta-pill mj-tabular">Pot ${pk.pot}</span>
                      {pk.spectatorCount > 0 && (
                        <span className="mj-live-meta-pill mj-tabular">
                          <Eye size={11} /> {pk.spectatorCount}
                        </span>
                      )}
                    </div>
                    <div className="mj-live-room-card__seats">
                      {pk.seats.map((seat) => (
                        <span
                          key={seat.seat}
                          className={`mj-live-seat-chip is-${seat.isBot ? 'bot' : 'human'}`}
                          title={`Seat ${seat.seat + 1}: ${seat.name}`}
                        >
                          <span className="mj-live-seat-chip__wind">S{seat.seat + 1}</span>
                          <span>{seat.name}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="mj-live-room-card__actions">
                    <button
                      type="button"
                      className="mj-btn mj-btn--primary mj-btn--sm"
                      onClick={() => {
                        soundEngine.playSelect();
                        onJoinPokerRoom?.(pk.code);
                      }}
                    >
                      <UserPlus size={13} />
                      <span>{pk.viewerInRoom ? t('Rejoin', 'Masuk Lagi', '回到牌桌') : t('Join Poker', 'Gabung Poker', '加入撲克')}</span>
                    </button>
                  </div>
                </li>
              ))}
              {filteredRooms.map((room) => {
                const stake = getStakeTier(room.stakeTier);
                const busy = joiningCode === room.roomCode;
                const statusLabel =
                  room.status === 'lobby'
                    ? t('Waiting', 'Menunggu', '等待中')
                    : room.mode === 'cage'
                      ? t(`AI Cage · H${Math.max(1, room.handNumber)}`, `AI Cage · R${Math.max(1, room.handNumber)}`, `AI對戰 · 第${Math.max(1, room.handNumber)}局`)
                      : t(`Live · Hand ${Math.max(1, room.handNumber)}`, `Aktif · Ronde ${Math.max(1, room.handNumber)}`, `進行中 · 第${Math.max(1, room.handNumber)}局`);

                return (
                  <li key={room.roomCode} className="mj-live-room-card">
                    <div className="mj-live-room-card__main">
                      <div className="mj-live-room-card__top">
                        <span className="mj-live-room-code mj-tabular">#{room.roomCode}</span>
                        <span
                          className={`mj-live-status-pill ${
                            room.status === 'lobby' ? 'is-open' : 'is-live'
                          }`}
                        >
                          {statusLabel}
                        </span>
                        <span className="mj-live-meta-pill">{room.rulesetShortName}</span>
                        <span className="mj-live-meta-pill">{stake.name}</span>
                        {room.spectatorCount > 0 && (
                          <span className="mj-live-meta-pill mj-tabular">
                            <Eye size={11} /> {room.spectatorCount}
                          </span>
                        )}
                      </div>

                      <div className="mj-live-room-card__seats">
                        {room.seats.map((seat) => {
                          const wind = SEAT_WINDS[seat.seat];
                          return (
                            <span
                              key={seat.seat}
                              className={`mj-live-seat-chip is-${seat.kind}`}
                              title={`${wind}: ${seat.name}`}
                            >
                              <span className="mj-live-seat-chip__wind">{wind}</span>
                              <span>
                                {seat.kind === 'empty'
                                  ? t('Open', 'Kosong', '空位')
                                  : seat.name}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    <div className="mj-live-room-card__actions">
                      {room.viewerInRoom ? (
                        <button
                          type="button"
                          className="mj-btn mj-btn--primary mj-btn--sm"
                          onClick={() => onSpectateRoom(room.roomCode)}
                        >
                          <span>{t('Rejoin', 'Masuk Lagi', '回到牌桌')}</span>
                        </button>
                      ) : (
                        <>
                          {(room.canJoinSeat || room.canTakeBotSeat) && (
                            <button
                              type="button"
                              className="mj-btn mj-btn--primary mj-btn--sm"
                              disabled={busy}
                              onClick={() => void handleJoinClick(room)}
                            >
                              <UserPlus size={13} />
                              <span>
                                {busy
                                  ? t('Joining…', 'Masuk…', '加入中…')
                                  : room.canJoinSeat
                                    ? t('Join', 'Gabung', '加入')
                                    : t('Take Seat', 'Ambil Kursi', '接手座位')}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            className={`mj-btn ${
                              room.canJoinSeat || room.canTakeBotSeat
                                ? 'mj-btn--secondary'
                                : 'mj-btn--primary'
                            } mj-btn--sm`}
                            onClick={() => {
                              soundEngine.playSelect();
                              onSpectateRoom(room.roomCode);
                            }}
                          >
                            <Eye size={13} />
                            <span>{t('Spectate', 'Tonton', '觀戰')}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="mj-live-modal__footer">
          <span className="mj-live-modal__foot-note">
            <Users size={13} />
            <span>
              {t(
                'Concealed hands stay hidden while spectating.',
                'Kartu tertutup pemain lain tetap tersembunyi saat menonton.',
                '觀戰模式下所有玩家暗牌均保持隱藏以確保公平。',
              )}
            </span>
          </span>
          <div className="mj-live-modal__foot-actions">
            {onStartCageMatch && rooms.length > 0 && (
              <button
                type="button"
                className="mj-btn mj-btn--ghost mj-btn--sm"
                onClick={() => {
                  onClose();
                  void onStartCageMatch();
                }}
              >
                <Sparkles size={13} />
                <span>{t('AI Cage', 'AI Cage', 'AI 對戰')}</span>
              </button>
            )}
            {onCreatePrivate && rooms.length > 0 && (
              <button
                type="button"
                className="mj-btn mj-btn--secondary mj-btn--sm"
                onClick={() => {
                  onClose();
                  void onCreatePrivate();
                }}
              >
                <Plus size={13} />
                <span>{t('New Public Room', 'Meja Baru', '開新公開房')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
