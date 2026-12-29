import { useState } from 'react';
import { Check, Copy, Link2, Play, Plus, Trash2, Users } from 'lucide-react';
import {
  HAT_OPTIONS,
  PLAYER_COLORS,
  type CourseId,
  type HatId,
  type RoomSettings,
  type RoomSnapshot,
} from '../shared/types.ts';
import { COURSE_LIST } from '../shared/course.ts';

interface LobbyPanelProps {
  room: RoomSnapshot;
  localPlayerId: string | null;
  playerName: string;
  playerColor: string;
  playerHat: HatId;
  onUpdateAppearance: (name: string, color: string, accent: string, hat: HatId) => void;
  onUpdateSettings: (settings: Partial<RoomSettings>) => void;
  onAddBots: (count: number) => void;
  onClearBots: () => void;
  onStart: () => void;
  onLeave: () => void;
}

export function LobbyPanel({
  room,
  localPlayerId,
  playerName,
  playerColor,
  playerHat,
  onUpdateAppearance,
  onUpdateSettings,
  onAddBots,
  onClearBots,
  onStart,
  onLeave,
}: LobbyPanelProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const isHost = room.hostId === localPlayerId;
  const humanCount = room.players.filter((p) => !p.isBot).length;
  const botCount = room.players.filter((p) => p.isBot).length;
  const totalCount = room.players.length;
  const canStart = totalCount >= 2;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const copyLink = async () => {
    try {
      const url = `${window.location.origin}${window.location.pathname}?room=${room.code}`;
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-5">
      {/* Top Fascia Bar: Room Code Signboard + Share + Exit */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="sign-panel pointer-events-auto overflow-hidden rounded-sm">
          <div className="flex flex-wrap items-center gap-3 px-4 py-2.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-sm bg-[#c73a2d] text-[#efeadb] font-display text-lg font-extrabold leading-none">
                G
              </div>
              <div>
                <p className="text-[10px] font-bold tracking-[0.14em] text-[#1f4d43] uppercase leading-none">
                  Kode Ruang
                </p>
                <p className="font-mono text-2xl font-bold tracking-[0.2em] text-[#22272a] tabular-nums leading-tight">
                  {room.code}
                </p>
              </div>
            </div>
            <div className="h-8 w-[2px] bg-[#22272a]/20" />
            <button
              type="button"
              onClick={copyCode}
              className="sign-btn flex items-center gap-1.5 rounded-sm bg-[#e2dac6] px-3 py-1.5 text-xs font-bold text-[#22272a] hover:bg-[#d8ceae] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 text-[#1f4d43]" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedCode ? 'Tersalin' : 'Salin Kode'}
            </button>
            <button
              type="button"
              onClick={copyLink}
              className="sign-btn flex items-center gap-1.5 rounded-sm bg-[#1f4d43] px-3 py-1.5 text-xs font-bold text-[#efeadb] hover:bg-[#163730] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5 text-[#e0a81e]" /> : <Link2 className="h-3.5 w-3.5" />}
              {copiedLink ? 'Tautan Disalin' : 'Salin Tautan'}
            </button>
          </div>
          <div className="sign-stripe" />
        </div>

        <button
          type="button"
          onClick={onLeave}
          className="sign-btn pointer-events-auto rounded-sm bg-[#22272a] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#efeadb] hover:bg-[#161a1c] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Keluar
        </button>
      </div>

      {/* Bottom Dock Split: Players Directory + Setup & Start */}
      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 gap-3 lg:grid-cols-12 lg:items-end">
        {/* Players Roster Board */}
        <div className="sign-panel pointer-events-auto overflow-hidden rounded-sm lg:col-span-5">
          <div className="flex items-center justify-between bg-[#22272a] px-3.5 py-2 text-[#efeadb]">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold tracking-wider uppercase leading-none">
              <Users className="h-4 w-4 text-[#e0a81e]" />
              Daftar Pemain
            </h2>
            <p className="font-mono text-[11px] font-semibold text-[#efeadb]/85 tabular-nums">
              {humanCount} Asli · {botCount} Bot · {totalCount}/{room.settings.maxPlayers}
            </p>
          </div>
          <div className="p-3">
            <div className="grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3">
              {room.players.map((p) => {
                const isMe = p.id === localPlayerId;
                return (
                  <div
                    key={p.id}
                    className={`flex items-center gap-1.5 rounded-sm border px-2 py-1 text-xs font-bold ${
                      isMe
                        ? 'border-[#22272a] bg-[#e0a81e] text-[#22272a]'
                        : 'border-[#22272a]/20 bg-[#f6f3ea] text-[#22272a]'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 border border-[#22272a]/60"
                      style={{ backgroundColor: p.color }}
                    />
                    <span className="truncate">{p.name}</span>
                    {p.isHost && (
                      <span className="ml-auto text-[9px] font-extrabold uppercase tracking-wider text-[#c73a2d]">
                        Host
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            {isHost && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t-2 border-[#22272a]/15 pt-2.5">
                <button
                  type="button"
                  onClick={() => onAddBots(5)}
                  disabled={totalCount >= room.settings.maxPlayers}
                  className="sign-btn flex items-center gap-1 rounded-sm bg-[#22272a] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-[#efeadb] whitespace-nowrap cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> 5 Bot
                </button>
                <button
                  type="button"
                  onClick={onClearBots}
                  disabled={botCount === 0}
                  className="sign-btn flex items-center gap-1 rounded-sm bg-[#e2dac6] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-[#22272a] whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Hapus Bot
                </button>
                <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-[#22272a]">
                  <input
                    type="checkbox"
                    checked={room.settings.autoFillBots}
                    onChange={(e) => onUpdateSettings({ autoFillBots: e.target.checked })}
                    className="h-3.5 w-3.5 accent-[#1f4d43]"
                  />
                  Min. 15 pemain
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Character Selector & Match Counter */}
        <div className="sign-panel pointer-events-auto overflow-hidden rounded-sm lg:col-span-7">
          <div className="sign-stripe" />
          <div className="grid grid-cols-1 gap-4 p-3.5 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 font-display text-sm font-bold tracking-wider text-[#1f4d43] uppercase">
                Warna Seragam
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PLAYER_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    title={c.label}
                    onClick={() => onUpdateAppearance(playerName, c.hex, c.accent, playerHat)}
                    className={`h-6 w-6 rounded-sm border-2 transition cursor-pointer ${
                      playerColor === c.hex
                        ? 'border-[#22272a] scale-110 shadow-[2px_2px_0_#22272a]'
                        : 'border-[#22272a]/35 hover:border-[#22272a]'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
              <p className="mt-3 mb-1.5 font-display text-sm font-bold tracking-wider text-[#1f4d43] uppercase">
                Aksesori Kepala
              </p>
              <div className="flex flex-wrap gap-1">
                {HAT_OPTIONS.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => {
                      const colObj = PLAYER_COLORS.find((c) => c.hex === playerColor) ?? PLAYER_COLORS[0];
                      onUpdateAppearance(playerName, colObj.hex, colObj.accent, h.id);
                    }}
                    className={`rounded-sm border-2 px-2 py-0.5 text-[11px] font-bold transition whitespace-nowrap cursor-pointer ${
                      playerHat === h.id
                        ? 'border-[#22272a] bg-[#22272a] text-[#efeadb]'
                        : 'border-[#22272a]/25 bg-[#f6f3ea] text-[#22272a] hover:border-[#22272a]'
                    }`}
                  >
                    {h.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col justify-between gap-3">
              {isHost ? (
                <>
                  <div>
                    <p className="mb-1.5 font-display text-sm font-bold tracking-wider text-[#1f4d43] uppercase">
                      Pilih Arena
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {COURSE_LIST.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onUpdateSettings({ selectedCourse: c.id as CourseId })}
                          className={`rounded-sm border-2 px-2.5 py-1 text-[11px] font-bold transition whitespace-nowrap cursor-pointer ${
                            room.settings.selectedCourse === c.id
                              ? 'border-[#22272a] bg-[#1f4d43] text-[#efeadb]'
                              : 'border-[#22272a]/25 bg-[#f6f3ea] text-[#22272a] hover:border-[#22272a]'
                          }`}
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                    <div className="mt-2 grid grid-cols-2 border-2 border-[#22272a] bg-[#e2dac6]">
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ tournamentMode: true })}
                        className={`px-2 py-1 text-[11px] font-bold transition whitespace-nowrap cursor-pointer ${
                          room.settings.tournamentMode
                            ? 'bg-[#22272a] text-[#efeadb]'
                            : 'text-[#22272a] hover:bg-[#d8ceae]'
                        }`}
                      >
                        Turnamen 3 Ronde
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ tournamentMode: false })}
                        className={`px-2 py-1 text-[11px] font-bold transition whitespace-nowrap cursor-pointer ${
                          !room.settings.tournamentMode
                            ? 'bg-[#22272a] text-[#efeadb]'
                            : 'text-[#22272a] hover:bg-[#d8ceae]'
                        }`}
                      >
                        1 Ronde Cepat
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onStart}
                    disabled={!canStart}
                    className="sign-btn flex w-full items-center justify-center gap-2 rounded-sm bg-[#c73a2d] px-5 py-2.5 font-display text-xl font-extrabold uppercase tracking-wider text-[#efeadb] hover:bg-[#b23125] cursor-pointer"
                  >
                    <Play className="h-5 w-5 fill-[#efeadb]" />
                    Mulai Balapan
                  </button>
                </>
              ) : (
                <div className="flex h-full flex-col items-center justify-center border-2 border-[#22272a]/25 bg-[#f6f3ea] p-4 text-center">
                  <p className="font-display text-lg font-extrabold uppercase tracking-wide text-[#22272a]">
                    Menunggu Host
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[#22272a]/70">
                    Bagikan kode <span className="font-mono font-bold text-[#c73a2d]">{room.code}</span> ke teman lain.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
