import {
  BOT_NAMES,
  MAX_PLAYERS,
  MIN_RECOMMENDED_PLAYERS,
  PLAYER_COLORS,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  type ClientMessage,
  type CourseId,
  type HatId,
  type InputPayload,
  type PlayerMeta,
  type PlayerSnapshot,
  type RoomPhase,
  type RoomSettings,
  type RoomSnapshot,
  type ServerMessage,
} from '../shared/types.ts';
import {
  COURSES,
  getBallStates,
  getBumperPos,
  getPendulumPose,
  getPlatformTopY,
  getPlatformTransform,
  getPusherWallPos,
  getSweeperAngle,
  type CourseDef,
} from '../shared/course.ts';

export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
}

const SOCKET_OPEN = 1;

interface ServerPlayer {
  meta: PlayerMeta;
  ws: SocketLike | null;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  grounded: boolean;
  coyoteTimer: number;
  diveTimer: number;
  diveCooldown: number;
  stunTimer: number;
  hitCooldown: number;
  checkpointIdx: number;
  emote: number;
  emoteTimer: number;
  lastSeq: number;
  input: InputPayload;
  prevJumpPressed: boolean;
  prevDivePressed: boolean;
  // Bot AI parameters
  botLaneOffset: number;
  botSkill: number;
  botJumpDelay: number;
  botWanderPhase: number;
}

interface Room {
  code: string;
  phase: RoomPhase;
  round: number;
  totalRounds: number;
  courseId: CourseId;
  countdown: number;
  raceElapsed: number;
  intermissionTimer: number;
  qualifyLimit: number;
  qualifiedCount: number;
  winnerId: string | null;
  hostId: string;
  settings: RoomSettings;
  players: Map<string, ServerPlayer>;
  createdAt: number;
  lastActivity: number;
  botCounter: number;
  tickAccum: number;
  roundOrder: CourseId[];
}

const GRAVITY = -32;
const MOVE_SPEED = 10.6;
const JUMP_VEL = 13.0;
const DIVE_SPEED = 15.2;
const DIVE_UP = 5.4;
const SIM_DT = 1 / 30;
const TICK_SEND_INTERVAL = 1 / 20;

const HATS: HatId[] = ['none', 'party', 'crown', 'bunny', 'horns', 'visor', 'shades'];

function sanitizeName(name: string | undefined): string {
  const cleaned = (name ?? '').trim().replace(/[^\p{L}\p{N}\s._-]/gu, '').slice(0, 16);
  return cleaned || 'Pemain';
}

function generateRoomCode(existing: Set<string>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!existing.has(code)) return code;
  }
  return `G${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function generateId(prefix = 'p'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export class GameServer {
  private rooms = new Map<string, Room>();
  private socketToPlayer = new Map<SocketLike, { roomCode: string; playerId: string }>();
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private lastTickTime = Date.now();
  private simAccum = 0;

  start(): void {
    if (this.intervalId) return;
    this.lastTickTime = Date.now();
    this.intervalId = setInterval(() => this.loop(), Math.round(SIM_DT * 1000));
  }

  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  getPublicRooms() {
    const list: Array<{
      code: string;
      phase: RoomPhase;
      totalPlayers: number;
      humanPlayers: number;
      maxPlayers: number;
      courseName: string;
      round: number;
    }> = [];
    for (const room of this.rooms.values()) {
      const humans = Array.from(room.players.values()).filter((p) => !p.meta.isBot && p.meta.connected).length;
      if (humans === 0) continue;
      list.push({
        code: room.code,
        phase: room.phase,
        totalPlayers: room.players.size,
        humanPlayers: humans,
        maxPlayers: room.settings.maxPlayers,
        courseName: COURSES[room.courseId].name,
        round: room.round,
      });
    }
    return list.sort((a, b) => b.humanPlayers - a.humanPlayers).slice(0, 12);
  }

  handleConnection(ws: SocketLike): void {
    if (typeof ws.on === 'function') {
      ws.on('message', (raw: unknown) => {
        this.handleRawMessage(ws, String(raw));
      });
      ws.on('close', () => {
        this.handleSocketClose(ws);
      });
      ws.on('error', () => {
        this.handleSocketClose(ws);
      });
    }
  }

  handleRawMessage(ws: SocketLike, raw: string): void {
    try {
      const msg = JSON.parse(raw) as ClientMessage;
      this.handleMessage(ws, msg);
    } catch {
      this.send(ws, { type: 'error', message: 'Format pesan tidak valid.' });
    }
  }

  handleSocketClose(ws: SocketLike): void {
    this.handleDisconnect(ws);
  }

  hasActiveRooms(): boolean {
    return this.rooms.size > 0;
  }

  private send(ws: SocketLike | null, msg: ServerMessage): void {
    if (ws && ws.readyState === SOCKET_OPEN) {
      try {
        ws.send(JSON.stringify(msg));
      } catch {
        // Ignore closed socket errors
      }
    }
  }

  private broadcast(room: Room, msg: ServerMessage): void {
    const data = JSON.stringify(msg);
    for (const p of room.players.values()) {
      if (p.ws && p.ws.readyState === SOCKET_OPEN) {
        try {
          p.ws.send(data);
        } catch {
          // ignore
        }
      }
    }
  }

  private buildRoomSnapshot(room: Room): RoomSnapshot {
    const players = Array.from(room.players.values()).map((p) => ({ ...p.meta }));
    const aliveCount = players.filter((p) => !p.eliminated).length;
    return {
      code: room.code,
      phase: room.phase,
      round: room.round,
      totalRounds: room.totalRounds,
      courseId: room.courseId,
      courseName: COURSES[room.courseId].name,
      countdown: Math.max(0, Math.ceil(room.countdown)),
      raceElapsed: Number(room.raceElapsed.toFixed(2)),
      timeLimit: COURSES[room.courseId].timeLimit,
      intermissionTimer: Math.max(0, Math.ceil(room.intermissionTimer)),
      qualifyLimit: room.qualifyLimit,
      qualifiedCount: room.qualifiedCount,
      aliveCount,
      winnerId: room.winnerId,
      hostId: room.hostId,
      settings: { ...room.settings },
      players,
    };
  }

  private broadcastRoom(room: Room): void {
    this.broadcast(room, { type: 'room:update', room: this.buildRoomSnapshot(room) });
  }

  private createRoom(courseId: CourseId = 'taman'): Room {
    const code = generateRoomCode(new Set(this.rooms.keys()));
    const room: Room = {
      code,
      phase: 'lobby',
      round: 1,
      totalRounds: 3,
      courseId,
      countdown: 0,
      raceElapsed: 0,
      intermissionTimer: 0,
      qualifyLimit: 10,
      qualifiedCount: 0,
      winnerId: null,
      hostId: '',
      settings: {
        maxPlayers: MAX_PLAYERS,
        minFillPlayers: MIN_RECOMMENDED_PLAYERS,
        autoFillBots: true,
        tournamentMode: true,
        selectedCourse: courseId,
      },
      players: new Map(),
      createdAt: Date.now(),
      lastActivity: Date.now(),
      botCounter: 0,
      tickAccum: 0,
      roundOrder: ['taman', 'putar', 'mahkota'],
    };
    this.rooms.set(code, room);
    return room;
  }

  private createPlayer(
    id: string,
    ws: SocketLike | null,
    name: string,
    color: string,
    accent: string,
    hat: HatId,
    isBot: boolean,
    isHost: boolean
  ): ServerPlayer {
    return {
      meta: {
        id,
        name,
        color,
        accent,
        hat,
        isBot,
        isHost,
        connected: true,
        eliminated: false,
        qualified: false,
        finishTime: null,
        finishRank: null,
        eliminatedRound: null,
        lastProgress: 0,
        finalRank: null,
        wins: 0,
        points: 0,
      },
      ws,
      x: 0,
      y: 1.5,
      z: 8,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      grounded: true,
      coyoteTimer: 0,
      diveTimer: 0,
      diveCooldown: 0,
      stunTimer: 0,
      hitCooldown: 0,
      checkpointIdx: 0,
      emote: 0,
      emoteTimer: 0,
      lastSeq: 0,
      input: { seq: 0, moveX: 0, moveZ: 0, jump: false, dive: false },
      prevJumpPressed: false,
      prevDivePressed: false,
      botLaneOffset: (Math.random() - 0.5) * 10,
      botSkill: 0.72 + Math.random() * 0.28,
      botJumpDelay: 0,
      botWanderPhase: Math.random() * Math.PI * 2,
    };
  }

  private addBotsToReach(room: Room, targetTotal: number): void {
    const clampedTarget = Math.min(room.settings.maxPlayers, Math.max(0, targetTotal));
    while (room.players.size < clampedTarget) {
      this.spawnSingleBot(room);
    }
  }

  private spawnSingleBot(room: Room): void {
    if (room.players.size >= room.settings.maxPlayers) return;
    const idx = room.botCounter++;
    const baseName = BOT_NAMES[idx % BOT_NAMES.length];
    const suffix = idx >= BOT_NAMES.length ? ` ${Math.floor(idx / BOT_NAMES.length) + 1}` : '';
    const colorObj = PLAYER_COLORS[idx % PLAYER_COLORS.length];
    const hat = HATS[(idx * 3 + 1) % HATS.length];
    const id = generateId('bot');
    const bot = this.createPlayer(
      id,
      null,
      `${baseName}${suffix}`,
      colorObj.hex,
      colorObj.accent,
      hat,
      true,
      false
    );
    room.players.set(id, bot);
  }

  private evictOneBot(room: Room): boolean {
    for (const [id, p] of room.players) {
      if (p.meta.isBot) {
        room.players.delete(id);
        return true;
      }
    }
    return false;
  }

  private removeExistingBinding(ws: SocketLike): void {
    const existing = this.socketToPlayer.get(ws);
    if (existing) {
      this.handleDisconnect(ws);
    }
  }

  private placePlayersOnSpawn(room: Room): void {
    const course = COURSES[room.courseId];
    const alive = Array.from(room.players.values()).filter((p) => !p.meta.eliminated);
    const cols = Math.min(8, Math.max(4, Math.ceil(Math.sqrt(alive.length * 1.8))));
    const spacingX = 2.25;
    const spacingZ = 2.1;

    alive.forEach((p, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const rowCount = Math.min(cols, alive.length - row * cols);
      const startX = -((rowCount - 1) * spacingX) * 0.5;
      p.x = startX + col * spacingX;
      p.y = course.spawnY;
      p.z = course.spawnZ + (row - 1) * spacingZ;
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
      p.yaw = 0; // facing -Z
      p.grounded = true;
      p.coyoteTimer = 0;
      p.diveTimer = 0;
      p.diveCooldown = 0;
      p.stunTimer = 0;
      p.hitCooldown = 0;
      p.checkpointIdx = 0;
      p.emote = 0;
      p.emoteTimer = 0;
      p.meta.qualified = false;
      p.meta.finishTime = null;
      p.meta.finishRank = null;
      p.botLaneOffset = (Math.random() - 0.5) * 9.5;
    });
  }

  private handleMessage(ws: SocketLike, msg: ClientMessage): void {
    switch (msg.type) {
      case 'room:create': {
        this.removeExistingBinding(ws);
        const courseId: CourseId = msg.courseId && COURSES[msg.courseId] ? msg.courseId : 'taman';
        const room = this.createRoom(courseId);
        const id = generateId('p');
        const player = this.createPlayer(
          id,
          ws,
          sanitizeName(msg.name),
          msg.color || PLAYER_COLORS[0].hex,
          msg.accent || PLAYER_COLORS[0].accent,
          msg.hat || 'none',
          false,
          true
        );
        room.hostId = id;
        room.players.set(id, player);
        this.socketToPlayer.set(ws, { roomCode: room.code, playerId: id });
        // Pre-fill bots to reach minimum 15 so lobby immediately shows a bustling party crowd
        if (room.settings.autoFillBots) {
          this.addBotsToReach(room, room.settings.minFillPlayers);
        }
        this.placePlayersOnSpawn(room);
        this.send(ws, { type: 'welcome', playerId: id, room: this.buildRoomSnapshot(room) });
        return;
      }

      case 'room:join': {
        this.removeExistingBinding(ws);
        const code = (msg.code || '').trim().toUpperCase();
        const room = this.rooms.get(code);
        if (!room) {
          this.send(ws, { type: 'error', message: `Ruangan "${code}" tidak ditemukan. Periksa lagi kodenya.` });
          return;
        }
        this.joinRoom(room, ws, msg);
        return;
      }

      case 'room:quickjoin': {
        this.removeExistingBinding(ws);
        // Prefer lobby rooms with real players and space
        let target: Room | null = null;
        for (const r of this.rooms.values()) {
          const humans = Array.from(r.players.values()).filter((p) => !p.meta.isBot).length;
          if (r.phase === 'lobby' && humans > 0 && humans < r.settings.maxPlayers) {
            target = r;
            break;
          }
        }
        if (!target) {
          // Next, any room with space for humans
          for (const r of this.rooms.values()) {
            const humans = Array.from(r.players.values()).filter((p) => !p.meta.isBot).length;
            if (humans > 0 && humans < r.settings.maxPlayers) {
              target = r;
              break;
            }
          }
        }
        if (!target) {
          target = this.createRoom('taman');
        }
        this.joinRoom(target, ws, msg);
        return;
      }

      case 'player:update': {
        const ctx = this.getPlayerContext(ws);
        if (!ctx) return;
        const { room, player } = ctx;
        if (msg.name !== undefined) player.meta.name = sanitizeName(msg.name);
        if (msg.color) player.meta.color = msg.color;
        if (msg.accent) player.meta.accent = msg.accent;
        if (msg.hat && HATS.includes(msg.hat)) player.meta.hat = msg.hat;
        room.lastActivity = Date.now();
        this.broadcastRoom(room);
        return;
      }

      case 'room:settings': {
        const ctx = this.getPlayerContext(ws);
        if (!ctx || ctx.room.hostId !== ctx.player.meta.id) return;
        const { room } = ctx;
        if (room.phase !== 'lobby') return;
        const s = msg.settings;
        if (typeof s.autoFillBots === 'boolean') {
          room.settings.autoFillBots = s.autoFillBots;
        }
        if (typeof s.tournamentMode === 'boolean') {
          room.settings.tournamentMode = s.tournamentMode;
          room.totalRounds = s.tournamentMode ? 3 : 1;
        }
        if (typeof s.minFillPlayers === 'number') {
          room.settings.minFillPlayers = Math.max(15, Math.min(MAX_PLAYERS, Math.round(s.minFillPlayers)));
        }
        if (s.selectedCourse && COURSES[s.selectedCourse]) {
          room.settings.selectedCourse = s.selectedCourse;
          room.courseId = s.selectedCourse;
        }
        if (room.settings.autoFillBots) {
          this.addBotsToReach(room, room.settings.minFillPlayers);
        }
        room.lastActivity = Date.now();
        this.broadcastRoom(room);
        return;
      }

      case 'room:addBots': {
        const ctx = this.getPlayerContext(ws);
        if (!ctx || ctx.room.hostId !== ctx.player.meta.id) return;
        const { room } = ctx;
        if (room.phase !== 'lobby') return;
        const count = Math.max(1, Math.min(MAX_PLAYERS, msg.count ?? 5));
        for (let i = 0; i < count; i++) {
          this.spawnSingleBot(room);
        }
        this.placePlayersOnSpawn(room);
        this.broadcastRoom(room);
        return;
      }

      case 'room:clearBots': {
        const ctx = this.getPlayerContext(ws);
        if (!ctx || ctx.room.hostId !== ctx.player.meta.id) return;
        const { room } = ctx;
        if (room.phase !== 'lobby') return;
        room.settings.autoFillBots = false;
        for (const [id, p] of room.players) {
          if (p.meta.isBot) room.players.delete(id);
        }
        this.placePlayersOnSpawn(room);
        this.broadcastRoom(room);
        return;
      }

      case 'game:start': {
        const ctx = this.getPlayerContext(ws);
        if (!ctx || ctx.room.hostId !== ctx.player.meta.id) return;
        const { room } = ctx;
        if (room.phase !== 'lobby' && room.phase !== 'podium') return;
        this.startTournament(room);
        return;
      }

      case 'game:returnLobby': {
        const ctx = this.getPlayerContext(ws);
        if (!ctx || ctx.room.hostId !== ctx.player.meta.id) return;
        this.returnToLobby(ctx.room);
        return;
      }

      case 'input': {
        const ctx = this.getPlayerContext(ws);
        if (!ctx) return;
        const inp = msg.input;
        const mx = Math.max(-1, Math.min(1, Number(inp.moveX) || 0));
        const mz = Math.max(-1, Math.min(1, Number(inp.moveZ) || 0));
        ctx.player.input = {
          seq: inp.seq | 0,
          moveX: mx,
          moveZ: mz,
          jump: Boolean(inp.jump),
          dive: Boolean(inp.dive),
        };
        ctx.player.lastSeq = inp.seq | 0;
        ctx.room.lastActivity = Date.now();
        return;
      }

      case 'emote': {
        const ctx = this.getPlayerContext(ws);
        if (!ctx) return;
        const em = Math.max(1, Math.min(4, Number(msg.emote) || 1));
        ctx.player.emote = em;
        ctx.player.emoteTimer = 1.6;
        this.broadcast(ctx.room, { type: 'event:emote', playerId: ctx.player.meta.id, emote: em });
        return;
      }
    }
  }

  private joinRoom(
    room: Room,
    ws: SocketLike,
    msg: { name: string; color: string; accent: string; hat: HatId }
  ): void {
    const humanCount = Array.from(room.players.values()).filter((p) => !p.meta.isBot).length;
    if (humanCount >= room.settings.maxPlayers) {
      this.send(ws, { type: 'error', message: 'Ruangan sudah penuh (32 pemain asli).' });
      return;
    }
    if (room.players.size >= room.settings.maxPlayers) {
      this.evictOneBot(room);
    }

    const id = generateId('p');
    const isHost = room.players.size === 0 || !room.hostId;
    const player = this.createPlayer(
      id,
      ws,
      sanitizeName(msg.name),
      msg.color || PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)].hex,
      msg.accent || '#ffffff',
      msg.hat || 'none',
      false,
      isHost
    );
    if (isHost) room.hostId = id;

    // If joining mid-race, start them eliminated until next tournament OR active if countdown/lobby
    if (room.phase === 'racing' || room.phase === 'intermission' || room.phase === 'podium') {
      player.meta.eliminated = true;
    }

    room.players.set(id, player);
    this.socketToPlayer.set(ws, { roomCode: room.code, playerId: id });
    room.lastActivity = Date.now();

    if (room.phase === 'lobby') {
      if (room.settings.autoFillBots) {
        this.addBotsToReach(room, room.settings.minFillPlayers);
      }
      this.placePlayersOnSpawn(room);
    }

    this.send(ws, { type: 'welcome', playerId: id, room: this.buildRoomSnapshot(room) });
    this.broadcastRoom(room);
  }

  private getPlayerContext(ws: SocketLike): { room: Room; player: ServerPlayer } | null {
    const binding = this.socketToPlayer.get(ws);
    if (!binding) return null;
    const room = this.rooms.get(binding.roomCode);
    if (!room) return null;
    const player = room.players.get(binding.playerId);
    if (!player) return null;
    return { room, player };
  }

  private handleDisconnect(ws: SocketLike): void {
    const binding = this.socketToPlayer.get(ws);
    if (!binding) return;
    this.socketToPlayer.delete(ws);

    const room = this.rooms.get(binding.roomCode);
    if (!room) return;
    const player = room.players.get(binding.playerId);
    if (!player) return;

    room.players.delete(binding.playerId);

    // Reassign host if needed
    if (room.hostId === binding.playerId) {
      const nextHuman = Array.from(room.players.values()).find((p) => !p.meta.isBot);
      if (nextHuman) {
        room.hostId = nextHuman.meta.id;
        nextHuman.meta.isHost = true;
      } else {
        // No humans left — clean up empty room
        this.rooms.delete(room.code);
        return;
      }
    }

    room.lastActivity = Date.now();
    this.broadcastRoom(room);
  }

  private startTournament(room: Room): void {
    if (room.settings.autoFillBots && room.players.size < room.settings.minFillPlayers) {
      this.addBotsToReach(room, room.settings.minFillPlayers);
    }
    for (const p of room.players.values()) {
      p.meta.eliminated = false;
      p.meta.qualified = false;
      p.meta.finishTime = null;
      p.meta.finishRank = null;
      p.meta.eliminatedRound = null;
      p.meta.lastProgress = 0;
      p.meta.finalRank = null;
    }

    room.winnerId = null;
    room.round = 1;
    room.totalRounds = room.settings.tournamentMode ? 3 : 1;

    if (room.settings.tournamentMode) {
      // Selected course goes first, then the others, ending with mahkota
      const others = (['taman', 'putar', 'mahkota'] as CourseId[]).filter((c) => c !== 'mahkota');
      if (room.settings.selectedCourse === 'mahkota') {
        room.roundOrder = ['taman', 'putar', 'mahkota'];
      } else {
        const first = room.settings.selectedCourse;
        const second = others.find((c) => c !== first) ?? 'putar';
        room.roundOrder = [first, second, 'mahkota'];
      }
      room.courseId = room.roundOrder[0];
    } else {
      room.roundOrder = [room.settings.selectedCourse];
      room.courseId = room.settings.selectedCourse;
    }

    this.beginRound(room);
  }

  private beginRound(room: Room): void {
    const aliveCount = Array.from(room.players.values()).filter((p) => !p.meta.eliminated).length;
    const isFinal = room.round >= room.totalRounds || COURSES[room.courseId].hasCrown || aliveCount <= 2;

    if (isFinal) {
      room.qualifyLimit = 1;
    } else if (room.round === 1) {
      room.qualifyLimit = Math.max(2, Math.min(aliveCount - 1, Math.ceil(aliveCount * 0.6)));
    } else {
      room.qualifyLimit = Math.max(2, Math.min(aliveCount - 1, Math.min(6, Math.ceil(aliveCount * 0.55))));
    }

    room.qualifiedCount = 0;
    room.raceElapsed = 0;
    room.countdown = 3.2;
    room.phase = 'countdown';
    this.placePlayersOnSpawn(room);
    this.broadcastRoom(room);
  }

  private returnToLobby(room: Room): void {
    room.phase = 'lobby';
    room.round = 1;
    room.winnerId = null;
    room.qualifiedCount = 0;
    room.raceElapsed = 0;
    room.courseId = room.settings.selectedCourse;
    for (const p of room.players.values()) {
      p.meta.eliminated = false;
      p.meta.qualified = false;
      p.meta.finishTime = null;
      p.meta.finishRank = null;
      p.meta.eliminatedRound = null;
      p.meta.lastProgress = 0;
      p.meta.finalRank = null;
    }
    if (room.settings.autoFillBots) {
      this.addBotsToReach(room, room.settings.minFillPlayers);
    }
    this.placePlayersOnSpawn(room);
    this.broadcastRoom(room);
  }

  private loop(): void {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTickTime) / 1000);
    this.lastTickTime = now;
    this.simAccum += dt;

    while (this.simAccum >= SIM_DT) {
      this.simAccum -= SIM_DT;
      for (const room of this.rooms.values()) {
        this.stepRoom(room, SIM_DT);
      }
    }
  }

  private stepRoom(room: Room, dt: number): void {
    if (room.phase === 'lobby' || room.phase === 'podium') {
      room.tickAccum += dt;
      if (room.tickAccum >= 0.2) {
        room.tickAccum = 0;
        this.sendStateTick(room);
      }
      return;
    }

    if (room.phase === 'countdown') {
      const prevCeil = Math.ceil(room.countdown);
      room.countdown -= dt;
      if (Math.ceil(room.countdown) !== prevCeil) {
        this.broadcastRoom(room);
      }
      if (room.countdown <= 0) {
        room.countdown = 0;
        room.phase = 'racing';
        room.raceElapsed = 0;
        this.broadcastRoom(room);
      }
      room.tickAccum += dt;
      if (room.tickAccum >= TICK_SEND_INTERVAL) {
        room.tickAccum = 0;
        this.sendStateTick(room);
      }
      return;
    }

    if (room.phase === 'intermission') {
      const prevCeil = Math.ceil(room.intermissionTimer);
      room.intermissionTimer -= dt;
      if (Math.ceil(room.intermissionTimer) !== prevCeil) {
        this.broadcastRoom(room);
      }
      if (room.intermissionTimer <= 0) {
        room.round += 1;
        room.courseId = room.roundOrder[Math.min(room.round - 1, room.roundOrder.length - 1)] ?? 'mahkota';
        this.beginRound(room);
      }
      return;
    }

    // Active Racing Simulation
    const course = COURSES[room.courseId];
    room.raceElapsed += dt;
    const t = room.raceElapsed;

    const alive = Array.from(room.players.values()).filter((p) => !p.meta.eliminated);
    for (const p of alive) {
      if (p.emoteTimer > 0) {
        p.emoteTimer -= dt;
        if (p.emoteTimer <= 0) p.emote = 0;
      }
      if (p.meta.qualified) {
        // Gentle celebratory hop near finish area
        p.vx *= 0.88;
        p.vz *= 0.88;
        continue;
      }
      if (p.meta.isBot) {
        this.updateBotInput(p, course, t, dt);
      }
      this.stepPlayerPhysics(room, p, course, t, dt);
    }

    // Player-to-player soft bump collisions
    this.resolvePlayerCollisions(alive);

    // Check round end conditions
    const remaining = alive.filter((p) => !p.meta.qualified).length;
    if (
      room.qualifiedCount >= room.qualifyLimit ||
      remaining === 0 ||
      room.raceElapsed >= course.timeLimit
    ) {
      this.finishRound(room, course);
    }

    room.tickAccum += dt;
    if (room.tickAccum >= TICK_SEND_INTERVAL) {
      room.tickAccum = 0;
      this.sendStateTick(room);
    }
  }

  private finishRound(room: Room, course: CourseDef): void {
    const alive = Array.from(room.players.values()).filter((p) => !p.meta.eliminated);
    const totalLen = Math.max(1, course.spawnZ - course.finishZ);

    // Record exact progress for every active runner in this round
    for (const p of alive) {
      const prog = Math.max(0, Math.min(1, (course.spawnZ - p.z) / totalLen));
      p.meta.lastProgress = p.meta.qualified ? 1 : Number(prog.toFixed(4));
    }

    // If nobody finished (e.g. timer ran out), auto-qualify those furthest forward!
    if (room.qualifiedCount === 0 && alive.length > 0) {
      const sorted = [...alive].sort((a, b) => a.z - b.z);
      const count = Math.min(room.qualifyLimit, sorted.length);
      for (let i = 0; i < count; i++) {
        sorted[i].meta.qualified = true;
        sorted[i].meta.finishRank = i + 1;
        sorted[i].meta.finishTime = room.raceElapsed;
        sorted[i].meta.lastProgress = 1;
        room.qualifiedCount += 1;
      }
    }

    const isFinal = room.round >= room.totalRounds || course.hasCrown || room.qualifyLimit === 1;
    if (isFinal) {
      // Rank EVERY player from 1st to last for the podium and full standings list
      const allPlayers = Array.from(room.players.values());
      allPlayers.sort((a, b) => {
        const aElim = a.meta.eliminatedRound ?? 999;
        const bElim = b.meta.eliminatedRound ?? 999;
        // Finalists (999) come before eliminated players; later rounds rank higher
        if (aElim !== bElim) return bElim - aElim;
        // Within the same round, qualified players sort by finishRank
        if (a.meta.qualified && b.meta.qualified) {
          return (a.meta.finishRank ?? 999) - (b.meta.finishRank ?? 999);
        }
        if (a.meta.qualified) return -1;
        if (b.meta.qualified) return 1;
        // Otherwise sort by distance progress in that round
        return b.meta.lastProgress - a.meta.lastProgress;
      });

      allPlayers.forEach((p, idx) => {
        p.meta.finalRank = idx + 1;
      });

      const winner = allPlayers[0];
      if (winner) {
        room.winnerId = winner.meta.id;
        winner.meta.wins += 1;
        winner.meta.points += 100;
        this.broadcast(room, { type: 'event:winner', playerId: winner.meta.id, name: winner.meta.name });
      }
      if (allPlayers[1]) allPlayers[1].meta.points += 60;
      if (allPlayers[2]) allPlayers[2].meta.points += 35;

      room.phase = 'podium';
      this.broadcastRoom(room);
      return;
    }

    // Mark unqualified players eliminated with round info
    for (const p of alive) {
      if (p.meta.qualified) {
        p.meta.points += Math.max(10, 40 - (p.meta.finishRank ?? 10) * 2);
      } else {
        p.meta.eliminated = true;
        p.meta.eliminatedRound = room.round;
        this.broadcast(room, { type: 'event:eliminated', playerId: p.meta.id, name: p.meta.name });
      }
    }

    room.phase = 'intermission';
    room.intermissionTimer = 5.5;
    this.broadcastRoom(room);
  }

  private updateBotInput(p: ServerPlayer, course: CourseDef, t: number, dt: number): void {
    p.botJumpDelay = Math.max(0, p.botJumpDelay - dt);
    const wander = Math.sin(t * 0.9 + p.botWanderPhase) * 2.1;
    let targetX = Math.max(-7.5, Math.min(7.5, p.botLaneOffset + wander));
    let targetZ = course.finishZ;

    // Look ahead for moving or blinking platforms to aim accurately
    for (const pl of course.platforms) {
      const tr = getPlatformTransform(pl, t);
      if (pl.z < p.z - 1 && pl.z > p.z - 16) {
        if (pl.kind === 'moving' || pl.kind === 'boost') {
          targetX = tr.x + Math.sin(p.botWanderPhase) * 1.4;
          targetZ = tr.z;
          break;
        }
        if (pl.kind === 'blink' && tr.visible && Math.abs(pl.x - p.x) < 6) {
          targetX = pl.x;
          targetZ = pl.z;
          break;
        }
      }
    }

    // Dodge close rolling balls
    for (const sp of course.ballSpawners) {
      const balls = getBallStates(sp, t);
      for (const b of balls) {
        const dz = p.z - b.z;
        if (dz > 0 && dz < 8 && Math.abs(p.x - b.x) < b.y * 0 + sp.radius + 1.2) {
          targetX = p.x > b.x ? b.x + 3.8 : b.x - 3.8;
        }
      }
    }

    const dx = targetX - p.x;
    const dz = targetZ - p.z;
    const len = Math.hypot(dx, dz) || 1;
    const speedFactor = 0.8 + p.botSkill * 0.24;
    const moveX = (dx / len) * speedFactor;
    const moveZ = (dz / len) * speedFactor;

    let wantJump = false;
    // Jump near gaps
    let aheadHasFloor = false;
    const probeZ = p.z - 2.3;
    const probeX = p.x + moveX * 0.9;
    for (const pl of course.platforms) {
      const tr = getPlatformTransform(pl, t);
      if (!tr.visible) continue;
      if (
        probeX >= tr.x - pl.w * 0.5 &&
        probeX <= tr.x + pl.w * 0.5 &&
        probeZ >= tr.z - pl.d * 0.5 &&
        probeZ <= tr.z + pl.d * 0.5
      ) {
        aheadHasFloor = true;
        break;
      }
    }
    if (!aheadHasFloor && p.grounded && p.botJumpDelay <= 0) {
      wantJump = true;
      p.botJumpDelay = 0.6;
    }

    // Jump near sweeping bars
    for (const s of course.sweepers) {
      const dist = Math.hypot(p.x - s.x, p.z - s.z);
      if (dist < s.radius + 1.0 && Math.abs(p.y - s.y) < 1.8 && p.grounded && p.botJumpDelay <= 0) {
        if (Math.random() < 0.16 * p.botSkill) {
          wantJump = true;
          p.botJumpDelay = 0.5;
        }
      }
    }

    p.input = {
      seq: 0,
      moveX: Math.max(-1, Math.min(1, moveX)),
      moveZ: Math.max(-1, Math.min(1, moveZ)),
      jump: wantJump,
      dive: !p.grounded && p.vy < -1 && p.vz < -5 && Math.random() < 0.04 * p.botSkill,
    };
  }

  private stepPlayerPhysics(
    room: Room,
    p: ServerPlayer,
    course: CourseDef,
    t: number,
    dt: number
  ): void {
    p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
    p.diveCooldown = Math.max(0, p.diveCooldown - dt);
    p.hitCooldown = Math.max(0, p.hitCooldown - dt);

    const jumpEdge = p.input.jump && !p.prevJumpPressed;
    const diveEdge = p.input.dive && !p.prevDivePressed;
    p.prevJumpPressed = p.input.jump;
    p.prevDivePressed = p.input.dive;

    let ix = p.input.moveX;
    let iz = p.input.moveZ;
    const ilen = Math.hypot(ix, iz);
    if (ilen > 1) {
      ix /= ilen;
      iz /= ilen;
    }

    if (p.stunTimer > 0) {
      p.stunTimer -= dt;
      p.vx *= Math.pow(0.25, dt);
      p.vz *= Math.pow(0.25, dt);
    } else if (p.diveTimer > 0) {
      p.diveTimer -= dt;
      p.vx *= Math.pow(0.55, dt);
      p.vz *= Math.pow(0.55, dt);
    } else {
      const targetVx = ix * MOVE_SPEED;
      const targetVz = iz * MOVE_SPEED;
      const accel = p.grounded ? 14 : 7.5;
      const blend = 1 - Math.exp(-accel * dt);
      p.vx += (targetVx - p.vx) * blend;
      p.vz += (targetVz - p.vz) * blend;

      if (ilen > 0.12) {
        p.yaw = Math.atan2(-ix, -iz);
      }

      if ((jumpEdge || p.input.jump) && (p.grounded || p.coyoteTimer > 0)) {
        p.vy = JUMP_VEL;
        p.grounded = false;
        p.coyoteTimer = 0;
      }

      if (diveEdge && p.diveCooldown <= 0) {
        const dirX = ilen > 0.1 ? ix : -Math.sin(p.yaw);
        const dirZ = ilen > 0.1 ? iz : -Math.cos(p.yaw);
        p.yaw = Math.atan2(-dirX, -dirZ);
        p.vx = dirX * DIVE_SPEED;
        p.vz = dirZ * DIVE_SPEED;
        p.vy = Math.max(p.vy, DIVE_UP);
        p.grounded = false;
        p.diveTimer = 0.42;
        p.diveCooldown = 0.9;
      }
    }

    // Apply gravity
    p.vy += GRAVITY * dt;

    // Integrate position
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;

    // Platform grounding
    let onGround = false;
    let rideVx = 0;
    let rideVz = 0;
    let bestTop = -Infinity;

    for (const pl of course.platforms) {
      const tr = getPlatformTransform(pl, t);
      if (!tr.visible) continue;

      const halfW = pl.w * 0.5 + PLAYER_RADIUS * 0.55;
      const halfD = pl.d * 0.5 + PLAYER_RADIUS * 0.55;
      if (Math.abs(p.x - tr.x) <= halfW && Math.abs(p.z - tr.z) <= halfD) {
        const topY = getPlatformTopY(pl, tr.y, p.z, tr.z);
        if (p.vy <= 0.5 && p.y <= topY + 0.18 && p.y >= topY - 1.35) {
          if (topY > bestTop) {
            bestTop = topY;
            onGround = true;
            rideVx = tr.vx;
            rideVz = tr.vz;
            if (pl.kind === 'boost' && pl.boostSpeed) {
              rideVz -= pl.boostSpeed;
            }
            if (pl.kind === 'spinnerFloor' && pl.spinSpeed) {
              const rx = p.x - tr.x;
              const rz = p.z - tr.z;
              // Tangential drift matching visual counter-clockwise rotation
              rideVx += rz * pl.spinSpeed * 0.72;
              rideVz += -rx * pl.spinSpeed * 0.72;
            }
          }
        }
      }
    }

    if (onGround) {
      p.y = bestTop;
      p.vy = 0;
      p.grounded = true;
      p.coyoteTimer = 0.12;
      p.x += rideVx * dt;
      p.z += rideVz * dt;
    } else {
      p.grounded = false;
    }

    // Sweeper obstacle hits
    for (const s of course.sweepers) {
      const ang = getSweeperAngle(s, t);
      const centerDistY = p.y + PLAYER_HEIGHT * 0.45 - s.y;
      if (Math.abs(centerDistY) > s.barRadius + 0.85) continue;

      const armCount = s.arms;
      for (let a = 0; a < armCount; a++) {
        const theta = ang + (a * Math.PI * 2) / armCount;
        const dx = Math.cos(theta);
        const dz = Math.sin(theta);
        const rx = p.x - s.x;
        const rz = p.z - s.z;
        const proj = Math.max(0, Math.min(s.radius, rx * dx + rz * dz));
        const cx = s.x + dx * proj;
        const cz = s.z + dz * proj;
        const dist = Math.hypot(p.x - cx, p.z - cz);
        if (dist < s.barRadius + PLAYER_RADIUS) {
          // Tangential push direction based on rotation speed
          const tx = -dz * Math.sign(s.speed);
          const tz = dx * Math.sign(s.speed);
          const pushPower = 12 + proj * 0.9;
          this.applyKnockback(room, p, tx * pushPower, 8.5, tz * pushPower, 'sweeper', 0.48);
          break;
        }
      }
    }

    // Pendulum hammers
    for (const h of course.pendulums) {
      const pose = getPendulumPose(h, t);
      const dx = p.x - pose.headX;
      const dy = p.y + 0.8 - pose.headY;
      const dz = p.z - pose.headZ;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < h.headRadius + PLAYER_RADIUS + 0.25) {
        const dirX = Math.sign(pose.angVel) || (dx >= 0 ? 1 : -1);
        const mag = 13 + Math.abs(pose.angVel) * 5.2;
        this.applyKnockback(room, p, dirX * mag, 9.2, (dz / (dist || 1)) * 5, 'hammer', 0.62);
      }
    }

    // Bouncy Bumpers
    for (const b of course.bumpers) {
      const pos = getBumperPos(b, t);
      const dy = p.y + 0.8 - pos.y;
      if (Math.abs(dy) > b.height * 0.75 + 0.7) continue;
      const dx = p.x - pos.x;
      const dz = p.z - pos.z;
      const dist = Math.hypot(dx, dz);
      const minD = b.radius + PLAYER_RADIUS;
      if (dist < minD) {
        const nx = dist > 0.001 ? dx / dist : 0;
        const nz = dist > 0.001 ? dz / dist : 1;
        p.x = pos.x + nx * (minD + 0.05);
        p.z = pos.z + nz * (minD + 0.05);
        this.applyKnockback(room, p, nx * 15, 7.2, nz * 15, 'bumper', 0.35);
      }
    }

    // Pusher walls
    for (const w of course.pusherWalls) {
      const { x: wx, vx: wvx } = getPusherWallPos(w, t);
      if (p.y + PLAYER_HEIGHT < w.y - w.h * 0.5 || p.y > w.y + w.h * 0.5) continue;
      const hw = w.w * 0.5 + PLAYER_RADIUS;
      const hd = w.d * 0.5 + PLAYER_RADIUS;
      if (Math.abs(p.x - wx) < hw && Math.abs(p.z - w.z) < hd) {
        const pushDir = w.side;
        p.x = wx + pushDir * (hw + 0.06);
        const speed = Math.abs(wvx);
        if (speed > 2.2) {
          this.applyKnockback(room, p, pushDir * (11 + speed * 0.9), 6.2, 0, 'wall', 0.42);
        } else {
          p.vx = wvx;
        }
      }
    }

    // Rolling mega-balls
    for (const sp of course.ballSpawners) {
      const balls = getBallStates(sp, t);
      for (const b of balls) {
        const dx = p.x - b.x;
        const dy = p.y + 0.85 - b.y;
        const dz = p.z - b.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < sp.radius + PLAYER_RADIUS) {
          const nx = dx / (dist || 1);
          const nz = dz / (dist || 1);
          this.applyKnockback(room, p, nx * 11, 8.8, nz * 13.5, 'ball', 0.58);
        }
      }
    }

    // Update checkpoints
    for (let i = p.checkpointIdx + 1; i < course.checkpoints.length; i++) {
      if (p.z <= course.checkpoints[i].z + 1.5 && p.y > course.fallY + 4) {
        p.checkpointIdx = i;
      }
    }

    // Respawn if fallen into the sky void
    if (p.y < course.fallY) {
      const cp = course.checkpoints[p.checkpointIdx] ?? course.checkpoints[0];
      p.x = (cp.respawnX ?? 0) + (Math.random() - 0.5) * Math.min(8, cp.halfWidth);
      p.y = cp.respawnY + 1.6;
      p.z = cp.z;
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
      p.stunTimer = 0.2;
      this.broadcast(room, { type: 'event:respawn', playerId: p.meta.id });
    }

    // Check Finish Line / Golden Crown!
    let reachedGoal = false;
    if (course.hasCrown && course.crownPos) {
      const dist = Math.hypot(p.x - course.crownPos.x, p.y + 0.9 - course.crownPos.y, p.z - course.crownPos.z);
      if (dist < 2.25) reachedGoal = true;
    } else if (p.z <= course.finishZ && p.y >= course.finishY - 3.5) {
      reachedGoal = true;
    }

    if (reachedGoal && !p.meta.qualified && room.qualifiedCount < room.qualifyLimit) {
      room.qualifiedCount += 1;
      p.meta.qualified = true;
      p.meta.finishRank = room.qualifiedCount;
      p.meta.finishTime = Number(room.raceElapsed.toFixed(2));
      this.broadcast(room, {
        type: 'event:qualified',
        playerId: p.meta.id,
        name: p.meta.name,
        rank: room.qualifiedCount,
        time: p.meta.finishTime,
        qualifiedCount: room.qualifiedCount,
        qualifyLimit: room.qualifyLimit,
      });
      this.broadcastRoom(room);
    }
  }

  private applyKnockback(
    room: Room,
    p: ServerPlayer,
    vx: number,
    vy: number,
    vz: number,
    kind: 'hammer' | 'sweeper' | 'ball' | 'bumper' | 'wall',
    stun: number
  ): void {
    if (p.hitCooldown > 0) return;
    p.vx = vx;
    p.vy = Math.max(p.vy, vy);
    p.vz = vz;
    p.grounded = false;
    p.stunTimer = stun;
    p.hitCooldown = 0.38;
    p.diveTimer = 0;
    const power = Math.hypot(vx, vy, vz);
    this.broadcast(room, { type: 'event:hit', playerId: p.meta.id, power, kind });
  }

  private resolvePlayerCollisions(alive: ServerPlayer[]): void {
    const minDist = PLAYER_RADIUS * 1.92;
    for (let i = 0; i < alive.length; i++) {
      const a = alive[i];
      if (a.meta.qualified) continue;
      for (let j = i + 1; j < alive.length; j++) {
        const b = alive[j];
        if (b.meta.qualified) continue;
        if (Math.abs(a.y - b.y) > 1.3) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist && distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          const overlap = (minDist - dist) * 0.45;
          const nx = dx / dist;
          const nz = dz / dist;
          a.x -= nx * overlap;
          a.z -= nz * overlap;
          b.x += nx * overlap;
          b.z += nz * overlap;
          // Light bounce impulse
          a.vx -= nx * 1.1;
          a.vz -= nz * 1.1;
          b.vx += nx * 1.1;
          b.vz += nz * 1.1;
        }
      }
    }
  }

  private sendStateTick(room: Room): void {
    const course = COURSES[room.courseId];
    const totalLen = Math.max(1, course.spawnZ - course.finishZ);
    const states: PlayerSnapshot[] = [];

    for (const p of room.players.values()) {
      if (p.meta.eliminated) continue;
      let state = 0;
      if (p.meta.qualified) state = 4;
      else if (p.stunTimer > 0) state = 3;
      else if (p.diveTimer > 0) state = 2;
      else if (!p.grounded) state = 1;

      const prog = Math.max(0, Math.min(1, (course.spawnZ - p.z) / totalLen));
      states.push({
        id: p.meta.id,
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        z: Number(p.z.toFixed(2)),
        vx: Number(p.vx.toFixed(1)),
        vy: Number(p.vy.toFixed(1)),
        vz: Number(p.vz.toFixed(1)),
        yaw: Number(p.yaw.toFixed(2)),
        state,
        prog: Number(prog.toFixed(3)),
        emote: p.emote,
      });
    }

    this.broadcast(room, {
      type: 'tick',
      tick: {
        t: Date.now(),
        raceElapsed: Number(room.raceElapsed.toFixed(2)),
        countdown: Math.max(0, Number(room.countdown.toFixed(2))),
        qualifiedCount: room.qualifiedCount,
        phase: room.phase,
        states,
      },
    });
  }
}
