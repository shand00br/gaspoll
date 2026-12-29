import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crown,
  LogOut,
  Play,
  RefreshCw,
  RotateCcw,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  HAT_OPTIONS,
  PLAYER_COLORS,
  type ClientMessage,
  type HatId,
  type RoomSettings,
  type RoomSnapshot,
  type ServerMessage,
  type StateTickPayload,
} from './shared/types.ts';
import { GameEngine } from './game/GameEngine.ts';
import { sfx } from './game/audio.ts';
import { LobbyPanel } from './components/LobbyPanel.tsx';
import { TouchControls } from './components/TouchControls.tsx';

interface PublicRoomSummary {
  code: string;
  phase: string;
  totalPlayers: number;
  humanPlayers: number;
  maxPlayers: number;
  courseName: string;
  round: number;
}

interface ToastItem {
  id: number;
  text: string;
  tone: 'info' | 'win' | 'out';
}

const DEFAULT_NAME_KEY = 'gaspol_party_name';
const DEFAULT_COLOR_KEY = 'gaspol_party_color';
const DEFAULT_HAT_KEY = 'gaspol_party_hat';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const seqRef = useRef(0);
  const toastIdRef = useRef(0);
  const inputRef = useRef({ moveX: 0, moveZ: 0, jump: false, dive: false });
  const touchMoveRef = useRef({ x: 0, z: 0 });
  const keysRef = useRef<Set<string>>(new Set());
  const localIdRef = useRef<string | null>(null);
  const prevCountdownRef = useRef<number>(0);
  const prevPhaseRef = useRef<string>('lobby');

  // Saved profile preferences
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem(DEFAULT_NAME_KEY) || `Pemain${Math.floor(100 + Math.random() * 900)}`;
    } catch {
      return `Pemain${Math.floor(100 + Math.random() * 900)}`;
    }
  });
  const [playerColor, setPlayerColor] = useState<string>(() => {
    try {
      return localStorage.getItem(DEFAULT_COLOR_KEY) || PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)].hex;
    } catch {
      return PLAYER_COLORS[0].hex;
    }
  });
  const [playerHat, setPlayerHat] = useState<HatId>(() => {
    try {
      return (localStorage.getItem(DEFAULT_HAT_KEY) as HatId) || 'party';
    } catch {
      return 'party';
    }
  });

  const [joinCode, setJoinCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase().slice(0, 5);
  });
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [connected, setConnected] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [tickData, setTickData] = useState<StateTickPayload | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [muted, setMuted] = useState(false);
  const [showRankDrawer, setShowRankDrawer] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [spectateId, setSpectateId] = useState<string | null>(null);
  const [showPodiumRest, setShowPodiumRest] = useState(false);

  const selectedColorObj = useMemo(
    () => PLAYER_COLORS.find((c) => c.hex === playerColor) ?? PLAYER_COLORS[0],
    [playerColor]
  );

  const pushToast = useCallback((text: string, tone: ToastItem['tone'] = 'info') => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  // Save preferences
  useEffect(() => {
    try {
      localStorage.setItem(DEFAULT_NAME_KEY, playerName);
      localStorage.setItem(DEFAULT_COLOR_KEY, playerColor);
      localStorage.setItem(DEFAULT_HAT_KEY, playerHat);
    } catch {
      // ignore storage errors
    }
  }, [playerName, playerColor, playerHat]);

  // Mount Three.js engine once
  useEffect(() => {
    if (!mountRef.current) return;
    const engine = new GameEngine(mountRef.current);
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Optional external backend URL when frontend is hosted separately (e.g., https://gaspol-party.onrender.com)
  const rawBackendUrl = (import.meta.env.VITE_BACKEND_URL as string | undefined)?.trim().replace(/\/+$/, '') || '';
  const apiBase = rawBackendUrl;

  // Fetch public active rooms on landing
  const fetchRooms = useCallback(async () => {
    try {
      const res = await fetch(`${apiBase}/api/rooms`);
      if (res.ok) {
        const data = (await res.json()) as { rooms: PublicRoomSummary[] };
        setPublicRooms(data.rooms || []);
      }
    } catch {
      // ignore
    }
  }, [apiBase]);

  useEffect(() => {
    if (room) return;
    fetchRooms();
    const id = setInterval(fetchRooms, 4000);
    return () => clearInterval(id);
  }, [room, fetchRooms]);

  const sendMsg = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const ensureSocket = useCallback((): Promise<WebSocket> => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      return Promise.resolve(wsRef.current);
    }
    return new Promise((resolve, reject) => {
      setConnecting(true);
      let wsUrl: string;
      if (rawBackendUrl) {
        wsUrl = `${rawBackendUrl.replace(/^http/i, 'ws')}/ws`;
      } else {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsUrl = `${protocol}//${window.location.host}/ws`;
      }
      const ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        wsRef.current = ws;
        setConnected(true);
        setConnecting(false);
        setErrorMsg(null);
        resolve(ws);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as ServerMessage;
          switch (msg.type) {
            case 'welcome':
              localIdRef.current = msg.playerId;
              setLocalPlayerId(msg.playerId);
              setRoom(msg.room);
              setErrorMsg(null);
              engineRef.current?.syncRoom(msg.room, msg.playerId);
              // Keep URL shareable
              try {
                const url = new URL(window.location.href);
                url.searchParams.set('room', msg.room.code);
                window.history.replaceState({}, '', url.toString());
              } catch {
                // ignore
              }
              break;
            case 'room:update': {
              const nextRoom = msg.room;
              setRoom(nextRoom);
              engineRef.current?.syncRoom(nextRoom, localIdRef.current);

              // Sound cues on countdown / race start
              if (nextRoom.phase === 'countdown' && nextRoom.countdown !== prevCountdownRef.current && nextRoom.countdown > 0) {
                sfx.playCountdown(false);
              }
              if (nextRoom.phase === 'racing' && prevPhaseRef.current === 'countdown') {
                sfx.playCountdown(true);
              }
              if (nextRoom.phase === 'podium' && prevPhaseRef.current !== 'podium') {
                sfx.playVictory();
              }
              prevCountdownRef.current = nextRoom.countdown;
              prevPhaseRef.current = nextRoom.phase;
              break;
            }
            case 'tick':
              setTickData(msg.tick);
              engineRef.current?.applyTick(msg.tick);
              break;
            case 'event:hit':
              engineRef.current?.triggerHitEffect(msg.playerId, msg.power);
              if (msg.playerId === localIdRef.current) {
                sfx.playHit(msg.power);
              }
              break;
            case 'event:qualified':
              engineRef.current?.triggerQualifyCelebration(msg.playerId);
              if (msg.playerId === localIdRef.current) {
                sfx.playQualify();
                pushToast(`Kamu LOLOS peringkat #${msg.rank}!`, 'win');
              } else {
                pushToast(`${msg.name} lolos (#${msg.rank})`, 'info');
              }
              break;
            case 'event:winner':
              pushToast(`${msg.name} merebut Mahkota Emas!`, 'win');
              break;
            case 'event:respawn':
              if (msg.playerId === localIdRef.current) {
                sfx.playRespawn();
              }
              break;
            case 'error':
              setErrorMsg(msg.message);
              break;
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        setConnected(false);
        setConnecting(false);
      };

      ws.onerror = () => {
        setConnecting(false);
        setErrorMsg(
          `Gagal terhubung ke server permainan (${wsUrl}). Pastikan hosting mendukung Node.js + WebSocket.`
        );
        reject(new Error('WebSocket error'));
      };
    });
  }, [pushToast, rawBackendUrl]);

  // Clean up socket on unmount
  useEffect(() => {
    return () => {
      wsRef.current?.close();
    };
  }, []);

  // Actions
  const handleCreateRoom = async () => {
    sfx.unlock();
    setErrorMsg(null);
    try {
      const ws = await ensureSocket();
      ws.send(
        JSON.stringify({
          type: 'room:create',
          name: playerName.trim() || 'Pemain',
          color: selectedColorObj.hex,
          accent: selectedColorObj.accent,
          hat: playerHat,
        } satisfies ClientMessage)
      );
    } catch {
      // handled in ensureSocket
    }
  };

  const handleJoinRoom = async (codeOverride?: string) => {
    sfx.unlock();
    const targetCode = (codeOverride ?? joinCode).trim().toUpperCase();
    if (targetCode.length < 4) {
      setErrorMsg('Masukkan kode ruangan yang valid.');
      return;
    }
    setErrorMsg(null);
    try {
      const ws = await ensureSocket();
      ws.send(
        JSON.stringify({
          type: 'room:join',
          code: targetCode,
          name: playerName.trim() || 'Pemain',
          color: selectedColorObj.hex,
          accent: selectedColorObj.accent,
          hat: playerHat,
        } satisfies ClientMessage)
      );
    } catch {
      // handled
    }
  };

  const handleQuickJoin = async () => {
    sfx.unlock();
    setErrorMsg(null);
    try {
      const ws = await ensureSocket();
      ws.send(
        JSON.stringify({
          type: 'room:quickjoin',
          name: playerName.trim() || 'Pemain',
          color: selectedColorObj.hex,
          accent: selectedColorObj.accent,
          hat: playerHat,
        } satisfies ClientMessage)
      );
    } catch {
      // handled
    }
  };

  const handleLeaveRoom = () => {
    wsRef.current?.close();
    wsRef.current = null;
    localIdRef.current = null;
    setRoom(null);
    setLocalPlayerId(null);
    setTickData(null);
    setConnected(false);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore
    }
  };

  const handleUpdateAppearance = (name: string, color: string, accent: string, hat: HatId) => {
    setPlayerName(name);
    setPlayerColor(color);
    setPlayerHat(hat);
    engineRef.current?.setLocalPreviewCharacter(color, accent, hat, name);
    sendMsg({ type: 'player:update', name, color, accent, hat });
  };

  const handleUpdateSettings = (settings: Partial<RoomSettings>) => {
    sendMsg({ type: 'room:settings', settings });
  };

  // Keyboard & 25Hz input sender while in race
  useEffect(() => {
    if (!room || (room.phase !== 'racing' && room.phase !== 'countdown')) return;

    const recomputeKeys = () => {
      const k = keysRef.current;
      let mx = touchMoveRef.current.x;
      let mz = touchMoveRef.current.z;
      if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
      if (k.has('KeyW') || k.has('ArrowUp')) mz -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) mz += 1;
      inputRef.current.moveX = Math.max(-1, Math.min(1, mx));
      inputRef.current.moveZ = Math.max(-1, Math.min(1, mz));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      sfx.unlock();
      keysRef.current.add(e.code);
      if (e.code === 'Space' && !inputRef.current.jump) {
        inputRef.current.jump = true;
        sfx.playJump();
      }
      if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') && !inputRef.current.dive) {
        inputRef.current.dive = true;
        sfx.playDive();
      }
      if (e.code === 'Digit1') sendMsg({ type: 'emote', emote: 1 });
      if (e.code === 'Digit2') sendMsg({ type: 'emote', emote: 2 });
      if (e.code === 'KeyQ') engineRef.current?.rotateCameraYaw(-0.18);
      if (e.code === 'KeyR') engineRef.current?.rotateCameraYaw(0.18);
      recomputeKeys();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
      if (e.code === 'Space') inputRef.current.jump = false;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') inputRef.current.dive = false;
      recomputeKeys();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const timer = setInterval(() => {
      recomputeKeys();
      sendMsg({
        type: 'input',
        input: {
          seq: ++seqRef.current,
          moveX: inputRef.current.moveX,
          moveZ: inputRef.current.moveZ,
          jump: inputRef.current.jump,
          dive: inputRef.current.dive,
        },
      });
    }, 40);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      clearInterval(timer);
      keysRef.current.clear();
      inputRef.current = { moveX: 0, moveZ: 0, jump: false, dive: false };
    };
  }, [room?.phase, sendMsg]);

  // Derived leaderboard & local rank
  const localMeta = useMemo(
    () => room?.players.find((p) => p.id === localPlayerId) ?? null,
    [room, localPlayerId]
  );

  const liveRankings = useMemo(() => {
    if (!room || !tickData) return [];
    const byId = new Map(tickData.states.map((s) => [s.id, s]));
    return room.players
      .filter((p) => !p.eliminated)
      .map((p) => {
        const s = byId.get(p.id);
        return {
          ...p,
          prog: s?.prog ?? 0,
        };
      })
      .sort((a, b) => {
        if (a.qualified && b.qualified) return (a.finishRank ?? 99) - (b.finishRank ?? 99);
        if (a.qualified) return -1;
        if (b.qualified) return 1;
        return b.prog - a.prog;
      });
  }, [room, tickData]);

  const localRankIdx = useMemo(() => {
    if (!localPlayerId) return -1;
    return liveRankings.findIndex((p) => p.id === localPlayerId);
  }, [liveRankings, localPlayerId]);

  const isHost = room?.hostId === localPlayerId;
  const remainingTime = room ? Math.max(0, Math.ceil(room.timeLimit - (tickData?.raceElapsed ?? room.raceElapsed))) : 0;

  const isSpectating = Boolean(
    room && room.phase === 'racing' && (localMeta?.qualified || localMeta?.eliminated)
  );

  // Ensure spectateId points at an active opponent whenever spectating
  useEffect(() => {
    if (!isSpectating) {
      if (spectateId !== null) {
        setSpectateId(null);
        engineRef.current?.setSpectateTarget(null);
      }
      return;
    }
    const candidates = liveRankings.filter((p) => p.id !== localPlayerId);
    const pool = candidates.length > 0 ? candidates : liveRankings;
    if (pool.length === 0) return;
    if (!spectateId || !pool.some((p) => p.id === spectateId)) {
      const nextId = pool[0].id;
      setSpectateId(nextId);
      engineRef.current?.setSpectateTarget(nextId);
    } else {
      engineRef.current?.setSpectateTarget(spectateId);
    }
  }, [isSpectating, liveRankings, localPlayerId, spectateId]);

  const spectateTarget = useMemo(() => {
    if (!spectateId) return null;
    return liveRankings.find((p) => p.id === spectateId) ?? room?.players.find((p) => p.id === spectateId) ?? null;
  }, [spectateId, liveRankings, room]);

  const handleCycleSpectate = useCallback((dir: 1 | -1) => {
    const nextId = engineRef.current?.cycleSpectateTarget(dir) ?? null;
    if (nextId) setSpectateId(nextId);
  }, []);

  // Allow Left/Right arrow keys to switch spectated player easily
  useEffect(() => {
    if (!isSpectating) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') handleCycleSpectate(-1);
      if (e.code === 'ArrowRight' || e.code === 'KeyD') handleCycleSpectate(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSpectating, handleCycleSpectate]);

  // Final tournament standings sorted 1..N
  const podiumStandings = useMemo(() => {
    if (!room) return { topThree: [], rest: [] };
    const sorted = [...room.players].sort((a, b) => {
      if (a.finalRank !== null && b.finalRank !== null) return a.finalRank - b.finalRank;
      if (a.finalRank !== null) return -1;
      if (b.finalRank !== null) return 1;
      const aElim = a.eliminatedRound ?? 999;
      const bElim = b.eliminatedRound ?? 999;
      if (aElim !== bElim) return bElim - aElim;
      if (a.qualified && b.qualified) return (a.finishRank ?? 999) - (b.finishRank ?? 999);
      return b.lastProgress - a.lastProgress;
    });
    return {
      topThree: sorted.slice(0, 3),
      rest: sorted.slice(3),
    };
  }, [room]);

  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* Unobstructed Full-Viewport 3D Canvas */}
      <div ref={mountRef} className="fixed inset-0 z-0" />

      {/* Top-Right Global Sound Toggle (landing / always accessible) */}
      {!room && (
        <button
          type="button"
          onClick={() => {
            const next = !muted;
            setMuted(next);
            sfx.setMuted(next);
          }}
          aria-label="Suara"
          className="sign-btn fixed top-4 right-4 z-30 flex h-10 w-10 items-center justify-center rounded-sm bg-[#efeadb] text-[#22272a] hover:bg-[#e2dac6] cursor-pointer"
        >
          {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
        </button>
      )}

      {/* ================================================================= */}
      {/* 1. LANDING / JOIN SIGNBOARD (Nagi Mart Retro Roadside Style)      */}
      {/* ================================================================= */}
      {!room && (
        <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-6">
          {/* Overhead Fascia Title Sign (leaves center 3D snowy cabin view open!) */}
          <div className="sign-panel pointer-events-auto max-w-md overflow-hidden rounded-sm">
            <div className="flex items-center gap-3 px-4 py-3">
              {/* Striped circular retro sun emblem */}
              <svg width="42" height="42" viewBox="0 0 42 42" aria-hidden="true" className="shrink-0">
                <circle cx="21" cy="21" r="19" fill="#c73a2d" />
                <rect x="0" y="21" width="42" height="2.4" fill="#efeadb" />
                <rect x="0" y="26" width="42" height="2.4" fill="#efeadb" />
                <rect x="0" y="31" width="42" height="2.6" fill="#efeadb" />
                <rect x="0" y="36.5" width="42" height="3" fill="#efeadb" />
              </svg>
              <div>
                <h1 className="font-display text-4xl font-extrabold uppercase tracking-[0.06em] text-[#22272a] leading-none">
                  Gaspol Party
                </h1>
                <p className="mt-1 text-[11px] font-bold tracking-[0.08em] text-[#1f4d43] uppercase">
                  Arena Balap Rintangan · 15–32 Pemain
                </p>
              </div>
            </div>
            <div className="sign-stripe" />
          </div>

          {/* Lower-Left Compact Counter Control Panel */}
          <div className="flex flex-col items-start gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="sign-panel pointer-events-auto w-full max-w-lg overflow-hidden rounded-sm">
              <div className="flex items-center justify-between bg-[#22272a] px-4 py-2 text-[#efeadb]">
                <span className="font-display text-sm font-bold tracking-[0.12em] uppercase">
                  Pendaftaran Pemain
                </span>
                <span className="font-mono text-[11px] font-semibold text-[#e0a81e]">
                  OPEN 24H
                </span>
              </div>

              <div className="p-4">
                {errorMsg && (
                  <div className="mb-3 border-2 border-[#c73a2d] bg-[#c73a2d]/10 px-3 py-2 text-xs font-bold text-[#c73a2d]">
                    {errorMsg}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-6">
                    <label
                      htmlFor="player-name"
                      className="mb-1 block font-display text-xs font-bold tracking-wider text-[#1f4d43] uppercase"
                    >
                      Nama Pemain
                    </label>
                    <input
                      id="player-name"
                      type="text"
                      maxLength={16}
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      placeholder="Ketik namamu..."
                      className="w-full rounded-sm border-2 border-[#22272a] bg-[#f8f5ec] px-3 py-2 text-sm font-bold text-[#22272a] outline-none transition focus:bg-white focus:ring-2 focus:ring-[#1f4d43]"
                    />
                  </div>

                  <div className="sm:col-span-6">
                    <p className="mb-1 font-display text-xs font-bold tracking-wider text-[#1f4d43] uppercase">
                      Aksesori
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {HAT_OPTIONS.slice(0, 4).map((h) => (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => setPlayerHat(h.id)}
                          className={`rounded-sm border-2 px-2 py-1 text-[11px] font-bold transition whitespace-nowrap cursor-pointer ${
                            playerHat === h.id
                              ? 'border-[#22272a] bg-[#22272a] text-[#efeadb]'
                              : 'border-[#22272a]/25 bg-[#f8f5ec] text-[#22272a] hover:border-[#22272a]'
                          }`}
                        >
                          {h.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-3">
                  <p className="mb-1 font-display text-xs font-bold tracking-wider text-[#1f4d43] uppercase">
                    Warna Seragam
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {PLAYER_COLORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        title={c.label}
                        onClick={() => setPlayerColor(c.hex)}
                        className={`h-6 w-6 rounded-sm border-2 transition cursor-pointer ${
                          playerColor === c.hex
                            ? 'scale-110 border-[#22272a] shadow-[2px_2px_0_#22272a]'
                            : 'border-[#22272a]/35 hover:border-[#22272a]'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>
                </div>

                {/* Primary Actions */}
                <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={handleCreateRoom}
                    className="sign-btn flex items-center justify-center gap-2 rounded-sm bg-[#c73a2d] px-4 py-2.5 font-display text-lg font-extrabold uppercase tracking-wider text-[#efeadb] hover:bg-[#b23125] cursor-pointer"
                  >
                    <Play className="h-4 w-4 fill-[#efeadb]" />
                    Buat Ruang Baru
                  </button>
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={handleQuickJoin}
                    className="sign-btn flex items-center justify-center gap-2 rounded-sm bg-[#1f4d43] px-4 py-2.5 font-display text-lg font-extrabold uppercase tracking-wider text-[#efeadb] hover:bg-[#163730] cursor-pointer"
                  >
                    <Users className="h-4 w-4" />
                    Gabung Cepat
                  </button>
                </div>

                {/* Join by Room Code */}
                <div className="mt-3 flex items-center gap-2 border-t-2 border-[#22272a]/15 pt-3">
                  <input
                    type="text"
                    maxLength={5}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    onKeyDown={(e) => e.key === 'Enter' && handleJoinRoom()}
                    placeholder="KODE RUANG (AB12C)"
                    className="flex-1 rounded-sm border-2 border-[#22272a] bg-[#f8f5ec] px-3 py-2 font-mono text-xs font-bold uppercase tracking-[0.18em] text-[#22272a] outline-none focus:bg-white"
                  />
                  <button
                    type="button"
                    disabled={connecting || joinCode.trim().length < 4}
                    onClick={() => handleJoinRoom()}
                    className="sign-btn rounded-sm bg-[#22272a] px-4 py-2 font-display text-sm font-bold uppercase tracking-wider text-[#efeadb] whitespace-nowrap cursor-pointer"
                  >
                    Gabung
                  </button>
                </div>
              </div>
            </div>

            {/* Active Public Rooms Board (Right edge when rooms exist) */}
            {publicRooms.length > 0 && (
              <div className="sign-panel pointer-events-auto w-full max-w-xs overflow-hidden rounded-sm">
                <div className="flex items-center justify-between bg-[#1f4d43] px-3 py-1.5 text-[#efeadb]">
                  <span className="font-display text-sm font-bold uppercase tracking-wider">
                    Ruangan Aktif
                  </span>
                  <button
                    type="button"
                    onClick={fetchRooms}
                    className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-[#e0a81e] hover:text-white cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" /> Segarkan
                  </button>
                </div>
                <div className="flex max-h-28 flex-col gap-1.5 overflow-y-auto p-2.5">
                  {publicRooms.map((r) => (
                    <button
                      key={r.code}
                      type="button"
                      onClick={() => handleJoinRoom(r.code)}
                      className="flex items-center justify-between rounded-sm border border-[#22272a]/25 bg-[#f8f5ec] px-2.5 py-1.5 text-left text-xs font-bold text-[#22272a] transition hover:border-[#22272a] hover:bg-[#e2dac6] cursor-pointer"
                    >
                      <span>
                        <span className="font-mono font-bold text-[#c73a2d]">{r.code}</span>
                        {' · '}
                        {r.courseName}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[#1f4d43]">
                        {r.humanPlayers}/{r.maxPlayers}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 2. LOBBY OVERLAY                                                  */}
      {/* ================================================================= */}
      {room && room.phase === 'lobby' && (
        <LobbyPanel
          room={room}
          localPlayerId={localPlayerId}
          playerName={playerName}
          playerColor={playerColor}
          playerHat={playerHat}
          onUpdateAppearance={handleUpdateAppearance}
          onUpdateSettings={handleUpdateSettings}
          onAddBots={(count) => sendMsg({ type: 'room:addBots', count })}
          onClearBots={() => sendMsg({ type: 'room:clearBots' })}
          onStart={() => {
            sfx.unlock();
            sendMsg({ type: 'game:start' });
          }}
          onLeave={handleLeaveRoom}
        />
      )}

      {/* ================================================================= */}
      {/* 3. COUNTDOWN & RACING HUD (Charcoal Signage Plates)               */}
      {/* ================================================================= */}
      {room && (room.phase === 'countdown' || room.phase === 'racing') && (
        <>
          <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-3 sm:p-4">
            {/* Top-Left: Course & Live Position Plate */}
            <div className="sign-panel-dark overflow-hidden rounded-sm">
              <div className="bg-[#1f4d43] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#efeadb]">
                Ronde {room.round}/{room.totalRounds} · {room.courseName}
              </div>
              <div className="px-3.5 py-1.5">
                <p className="font-display text-2xl font-extrabold uppercase tracking-wide leading-tight tabular-nums text-[#efeadb]">
                  {localMeta?.qualified
                    ? `Finis #${localMeta.finishRank}`
                    : localMeta?.eliminated
                    ? spectateTarget
                      ? `Nonton: ${spectateTarget.name}`
                      : 'Menonton'
                    : localRankIdx >= 0
                    ? `Posisi ${localRankIdx + 1}/${liveRankings.length}`
                    : `${room.aliveCount} Pemain`}
                </p>
              </div>
            </div>

            {/* Top-Center: Qualification Slot & Timer Sign */}
            <div className="sign-panel overflow-hidden rounded-sm text-center">
              <div className="px-4 py-1.5">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#1f4d43]">
                  {room.qualifyLimit === 1 ? 'Perebutan Mahkota' : 'Slot Lolos'}
                </p>
                <div className="flex items-baseline justify-center gap-3 font-mono font-bold tabular-nums">
                  <span className="text-xl text-[#1f4d43]">
                    {room.qualifiedCount}/{room.qualifyLimit}
                  </span>
                  <span className="text-[#22272a]/25">|</span>
                  <span className={`text-xl ${remainingTime <= 15 ? 'text-[#c73a2d]' : 'text-[#22272a]'}`}>
                    {remainingTime}s
                  </span>
                </div>
              </div>
              <div className="sign-stripe" />
            </div>

            {/* Top-Right: Utility Buttons */}
            <div className="pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRankDrawer((s) => !s)}
                aria-label="Klasemen"
                className="sign-btn flex h-10 items-center gap-1.5 rounded-sm bg-[#efeadb] px-3 text-xs font-bold text-[#22272a] hover:bg-[#e2dac6] cursor-pointer"
              >
                <Users className="h-4 w-4" />
                <span className="hidden font-mono sm:inline tabular-nums">{room.aliveCount}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !muted;
                  setMuted(next);
                  sfx.setMuted(next);
                }}
                aria-label="Suara"
                className="sign-btn flex h-10 w-10 items-center justify-center rounded-sm bg-[#efeadb] text-[#22272a] hover:bg-[#e2dac6] cursor-pointer"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={handleLeaveRoom}
                aria-label="Keluar"
                className="sign-btn flex h-10 w-10 items-center justify-center rounded-sm bg-[#22272a] text-[#efeadb] hover:bg-[#161a1c] cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Expandable Live Rankings Board */}
          {showRankDrawer && (
            <div className="sign-panel pointer-events-auto fixed top-20 right-4 z-30 w-60 overflow-hidden rounded-sm">
              <div className="bg-[#22272a] px-3 py-1.5 font-display text-sm font-bold uppercase tracking-wider text-[#efeadb]">
                Urutan Balapan ({liveRankings.length})
              </div>
              <div className="flex max-h-64 flex-col gap-1 overflow-y-auto p-2.5">
                {liveRankings.map((p, idx) => (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between rounded-sm border px-2 py-1 text-xs font-bold ${
                      p.id === localPlayerId
                        ? 'border-[#22272a] bg-[#e0a81e] text-[#22272a]'
                        : 'border-[#22272a]/15 bg-[#f8f5ec] text-[#22272a]'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span className="w-4 font-mono tabular-nums text-[#22272a]/50">{idx + 1}</span>
                      <span
                        className="h-2.5 w-2.5 shrink-0 border border-[#22272a]/60"
                        style={{ backgroundColor: p.color }}
                      />
                      <span className="truncate">{p.name}</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums">
                      {p.qualified ? 'LOLOS' : `${Math.round(p.prog * 100)}%`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Countdown Sign */}
          {room.phase === 'countdown' && (
            <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center">
              <div key={room.countdown} className="animate-pop-in text-center">
                <div className="sign-panel-dark inline-block rounded-sm px-10 py-4">
                  <p className="font-display text-8xl font-extrabold uppercase tracking-wider text-[#e0a81e] leading-none sm:text-9xl">
                    {room.countdown > 0 ? room.countdown : 'GAS!'}
                  </p>
                  <p className="mt-1 font-display text-lg font-bold uppercase tracking-[0.18em] text-[#efeadb]">
                    {room.courseName}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Spectator Bar (always shows exact opponent username!) */}
          {room.phase === 'racing' && (localMeta?.qualified || localMeta?.eliminated) && (
            <div className="sign-panel-dark pointer-events-auto fixed bottom-5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-sm px-3 py-2">
              <button
                type="button"
                onClick={() => handleCycleSpectate(-1)}
                className="rounded-sm border border-[#efeadb]/30 bg-[#efeadb]/10 p-1.5 text-[#efeadb] transition hover:bg-[#efeadb]/20 cursor-pointer"
                aria-label="Pemain Sebelumnya"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-2 px-2 text-xs whitespace-nowrap">
                <span className="font-display text-xs font-bold uppercase tracking-wider text-[#e0a81e]">
                  {localMeta?.qualified ? 'Lolos · Nonton' : 'Gugur · Nonton'}
                </span>
                {spectateTarget && (
                  <>
                    <span
                      className="h-3 w-3 shrink-0 border border-[#efeadb]/80"
                      style={{ backgroundColor: spectateTarget.color }}
                    />
                    <span className="font-display text-base font-extrabold uppercase tracking-wide text-[#efeadb]">
                      {spectateTarget.name}
                    </span>
                    <span className="font-mono text-[11px] font-bold tabular-nums text-[#efeadb]/70">
                      {spectateTarget.qualified
                        ? '[LOLOS]'
                        : `${Math.round(((spectateTarget as { prog?: number }).prog ?? 0) * 100)}%`}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleCycleSpectate(1)}
                className="rounded-sm border border-[#efeadb]/30 bg-[#efeadb]/10 p-1.5 text-[#efeadb] transition hover:bg-[#efeadb]/20 cursor-pointer"
                aria-label="Pemain Berikutnya"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Desktop Control Sign Strip */}
          {room.phase === 'racing' && !localMeta?.qualified && !localMeta?.eliminated && (
            <div className="sign-panel-dark pointer-events-none fixed bottom-4 left-1/2 z-10 hidden -translate-x-1/2 items-center gap-3 rounded-sm px-4 py-1.5 font-mono text-[11px] font-semibold text-[#efeadb]/90 sm:flex">
              <span>WASD / PANAH: GERAK</span>
              <span aria-hidden="true">·</span>
              <span>SPASI: LOMPAT</span>
              <span aria-hidden="true">·</span>
              <span>SHIFT / E: TERJANG</span>
              <span aria-hidden="true">·</span>
              <span>Q/R: KAMERA</span>
            </div>
          )}

          {/* Mobile Touch Controls */}
          {room.phase === 'racing' && !localMeta?.qualified && !localMeta?.eliminated && (
            <TouchControls
              onMove={(x, z) => {
                touchMoveRef.current = { x, z };
              }}
              onJump={(pressed) => {
                if (pressed && !inputRef.current.jump) sfx.playJump();
                inputRef.current.jump = pressed;
              }}
              onDive={(pressed) => {
                if (pressed && !inputRef.current.dive) sfx.playDive();
                inputRef.current.dive = pressed;
              }}
            />
          )}
        </>
      )}

      {/* ================================================================= */}
      {/* 4. INTERMISSION QUALIFICATION BOARD                               */}
      {/* ================================================================= */}
      {room && room.phase === 'intermission' && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#181c1e]/60 p-4">
          <div className="sign-panel w-full max-w-2xl overflow-hidden rounded-sm">
            <div className="flex items-center justify-between bg-[#22272a] px-5 py-3 text-[#efeadb]">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#e0a81e]">
                  Ronde {room.round} Selesai · {room.courseName}
                </p>
                <h2 className="font-display text-3xl font-extrabold uppercase tracking-wide leading-tight">
                  {localMeta?.qualified ? 'Lolos ke Ronde Berikutnya' : 'Tereliminasi'}
                </h2>
              </div>
              <div className="text-right font-mono">
                <p className="text-[10px] uppercase text-[#efeadb]/65">Mulai dalam</p>
                <p className="text-3xl font-bold tabular-nums text-[#e0a81e]">{room.intermissionTimer}s</p>
              </div>
            </div>
            <div className="sign-stripe" />

            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
              <div>
                <p className="mb-2 border-b-2 border-[#1f4d43] pb-1 font-display text-sm font-bold uppercase tracking-wider text-[#1f4d43]">
                  Lolos ({room.players.filter((p) => !p.eliminated).length})
                </p>
                <div className="flex max-h-52 flex-col gap-1 overflow-y-auto pr-1">
                  {room.players
                    .filter((p) => !p.eliminated)
                    .sort((a, b) => (a.finishRank ?? 99) - (b.finishRank ?? 99))
                    .map((p) => (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between rounded-sm border px-2.5 py-1.5 text-xs font-bold ${
                          p.id === localPlayerId
                            ? 'border-[#22272a] bg-[#e0a81e] text-[#22272a]'
                            : 'border-[#22272a]/20 bg-[#f8f5ec] text-[#22272a]'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <span
                            className="h-2.5 w-2.5 shrink-0 border border-[#22272a]/60"
                            style={{ backgroundColor: p.color }}
                          />
                          <span className="truncate">{p.name}</span>
                        </span>
                        <span className="font-mono tabular-nums text-[#1f4d43]">#{p.finishRank ?? '-'}</span>
                      </div>
                    ))}
                </div>
              </div>

              <div>
                <p className="mb-2 border-b-2 border-[#c73a2d] pb-1 font-display text-sm font-bold uppercase tracking-wider text-[#c73a2d]">
                  Gugur ({room.players.filter((p) => p.eliminated).length})
                </p>
                <div className="flex max-h-52 flex-col gap-1 overflow-y-auto pr-1">
                  {room.players
                    .filter((p) => p.eliminated)
                    .map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center gap-2 rounded-sm border border-[#c73a2d]/30 bg-[#f8f5ec] px-2.5 py-1.5 text-xs font-semibold text-[#22272a]/75"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 border border-[#22272a]/40 opacity-70"
                          style={{ backgroundColor: p.color }}
                        />
                        <span className="truncate">{p.name}</span>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 5. PODIUM (TOP 3) + SIDE STANDINGS DIRECTORY (4..END)             */}
      {/* ================================================================= */}
      {room && room.phase === 'podium' && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-5">
          {/* Top Signage Title */}
          <div className="sign-panel pointer-events-auto w-fit overflow-hidden rounded-sm">
            <div className="flex items-center gap-3 px-4 py-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-[#e0a81e] text-[#22272a] border-2 border-[#22272a]">
                <Crown className="h-5 w-5 fill-[#22272a]" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#1f4d43]">
                  Hasil Akhir · {room.players.length} Pemain
                </p>
                <h2 className="font-display text-2xl font-extrabold uppercase tracking-wider leading-tight text-[#22272a]">
                  Podium Juara
                </h2>
              </div>
            </div>
            <div className="sign-stripe" />
          </div>

          {/* Bottom Dock: Top 3 Plaques + Actions + Collapsible #4..N List */}
          <div className="mt-auto flex w-full flex-col items-center gap-2.5">
            <div className="pointer-events-auto grid w-full max-w-2xl grid-cols-3 gap-2 sm:gap-3">
              {[
                { idx: 1, label: 'Juara 2', headBg: 'bg-[#5c6870]', accent: '#cbd5e1' },
                { idx: 0, label: 'Juara 1', headBg: 'bg-[#e0a81e] text-[#22272a]', accent: '#e0a81e' },
                { idx: 2, label: 'Juara 3', headBg: 'bg-[#9b5424]', accent: '#d97706' },
              ].map((slot) => {
                const p = podiumStandings.topThree[slot.idx];
                if (!p) return <div key={slot.idx} />;
                return (
                  <div
                    key={p.id}
                    className={`sign-panel overflow-hidden rounded-sm text-center ${
                      slot.idx === 0 ? '-translate-y-1.5 sm:-translate-y-2' : ''
                    }`}
                  >
                    <div
                      className={`${slot.headBg} px-2 py-1 font-display text-xs font-extrabold uppercase tracking-wider ${
                        slot.idx === 0 ? 'text-[#22272a]' : 'text-[#efeadb]'
                      }`}
                    >
                      {slot.label}
                    </div>
                    <div className="flex flex-col items-center p-2">
                      <span
                        className="h-4 w-4 border-2 border-[#22272a]"
                        style={{ backgroundColor: p.color }}
                      />
                      <p className="mt-1 w-full truncate font-display text-base font-extrabold uppercase tracking-wide text-[#22272a]">
                        {p.name}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2">
              {isHost ? (
                <>
                  <button
                    type="button"
                    onClick={() => sendMsg({ type: 'game:start' })}
                    className="sign-btn flex items-center gap-2 rounded-sm bg-[#c73a2d] px-5 py-2 font-display text-base font-extrabold uppercase tracking-wider text-[#efeadb] hover:bg-[#b23125] cursor-pointer"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Main Lagi
                  </button>
                  <button
                    type="button"
                    onClick={() => sendMsg({ type: 'game:returnLobby' })}
                    className="sign-btn rounded-sm bg-[#efeadb] px-4 py-2 font-display text-sm font-bold uppercase tracking-wider text-[#22272a] hover:bg-[#e2dac6] cursor-pointer"
                  >
                    Kembali ke Lobi
                  </button>
                </>
              ) : (
                <p className="sign-panel-dark rounded-sm px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#efeadb]">
                  Menunggu Host memulai balapan...
                </p>
              )}
              <button
                type="button"
                onClick={handleLeaveRoom}
                className="sign-btn rounded-sm bg-[#22272a] px-4 py-2 font-display text-sm font-bold uppercase tracking-wider text-[#efeadb] hover:bg-[#161a1c] cursor-pointer"
              >
                Keluar
              </button>
            </div>

            {/* Collapsible Bottom Standings Directory (#4..#N) */}
            {podiumStandings.rest.length > 0 && (
              <section className="sign-panel pointer-events-auto w-full max-w-4xl overflow-hidden rounded-sm">
                <button
                  type="button"
                  onClick={() => setShowPodiumRest((prev) => !prev)}
                  className="flex w-full items-center justify-between bg-[#22272a] px-4 py-2 text-[#efeadb] hover:bg-[#2c3337] cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 font-display text-sm font-bold uppercase tracking-wider">
                    <span>Peringkat Lainnya</span>
                    <span className="font-mono text-[11px] font-bold text-[#e0a81e] tabular-nums">
                      #4–#{room.players.length} ({podiumStandings.rest.length} Pemain)
                    </span>
                  </span>
                  <span className="flex items-center gap-1 font-mono text-[11px] font-semibold uppercase text-[#efeadb]/80">
                    <span>{showPodiumRest ? 'Sembunyikan' : 'Lihat'}</span>
                    {showPodiumRest ? (
                      <ChevronDown className="h-4 w-4 text-[#e0a81e]" />
                    ) : (
                      <ChevronUp className="h-4 w-4 text-[#e0a81e]" />
                    )}
                  </span>
                </button>
                {showPodiumRest && (
                  <div className="grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto p-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                    {podiumStandings.rest.map((p, idx) => {
                      const rankNum = p.finalRank ?? idx + 4;
                      const stageLabel =
                        p.eliminatedRound !== null ? `R${p.eliminatedRound}` : 'FIN';
                      const isMe = p.id === localPlayerId;
                      return (
                        <div
                          key={p.id}
                          className={`flex items-center justify-between rounded-sm border px-2 py-1 text-[11px] ${
                            isMe
                              ? 'border-[#22272a] bg-[#e0a81e] font-bold text-[#22272a]'
                              : 'border-[#22272a]/15 bg-[#f8f5ec] font-semibold text-[#22272a]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5 truncate">
                            <span className="w-5 shrink-0 text-right font-mono tabular-nums text-[#22272a]/55">
                              {rankNum}.
                            </span>
                            <span
                              className="h-2.5 w-2.5 shrink-0 border border-[#22272a]/60"
                              style={{ backgroundColor: p.color }}
                            />
                            <span className="truncate">{p.name}</span>
                          </span>
                          <span className="ml-1 shrink-0 font-mono text-[9px] font-bold text-[#1f4d43]">
                            {stageLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      )}

      {/* Event Toasts */}
      <div className="pointer-events-none fixed top-20 left-4 z-30 flex flex-col gap-1.5">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`animate-pop-in rounded-sm border-2 border-[#22272a] px-3 py-1.5 text-xs font-bold shadow-[3px_3px_0_#22272a] ${
              t.tone === 'win'
                ? 'bg-[#e0a81e] text-[#22272a]'
                : t.tone === 'out'
                ? 'bg-[#c73a2d] text-[#efeadb]'
                : 'bg-[#22272a] text-[#efeadb]'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>

      {/* Subtle disconnected banner when connection drops during active room */}
      {room && !connected && (
        <div className="fixed bottom-4 right-4 z-40 rounded-sm border-2 border-[#22272a] bg-[#c73a2d] px-4 py-2 text-xs font-bold text-[#efeadb] shadow-[3px_3px_0_#22272a]">
          Koneksi terputus — silakan keluar dan gabung ulang.
        </div>
      )}
    </div>
  );
}
