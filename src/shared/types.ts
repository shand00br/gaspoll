export type HatId = 'none' | 'crown' | 'party' | 'horns' | 'bunny' | 'visor' | 'shades';

export type RoomPhase = 'lobby' | 'countdown' | 'racing' | 'intermission' | 'podium';

export type CourseId = 'taman' | 'putar' | 'mahkota';

export interface PlayerColorOption {
  id: string;
  label: string;
  hex: string;
  accent: string;
}

export const PLAYER_COLORS: PlayerColorOption[] = [
  { id: 'moss', label: 'Lumut', hex: '#556337', accent: '#ede5d5' },
  { id: 'cream', label: 'Krem', hex: '#e2d9c9', accent: '#363d3a' },
  { id: 'vermilion', label: 'Merah', hex: '#b84232', accent: '#f2eadb' },
  { id: 'pine', label: 'Pinus', hex: '#285449', accent: '#e0b354' },
  { id: 'oak', label: 'Oker', hex: '#c7974d', accent: '#2b302e' },
  { id: 'terracotta', label: 'Terakota', hex: '#b86850', accent: '#f3ede0' },
  { id: 'slate', label: 'Batu', hex: '#496574', accent: '#efe8da' },
  { id: 'sage', label: 'Sage', hex: '#83916e', accent: '#2d3330' },
  { id: 'charcoal', label: 'Arang', hex: '#303638', accent: '#e0a81e' },
  { id: 'clay', label: 'Mawar', hex: '#b4786e', accent: '#f5efe4' },
  { id: 'indigo', label: 'Nila', hex: '#454e68', accent: '#e8dec9' },
  { id: 'walnut', label: 'Kayu', hex: '#825d3c', accent: '#efe7d8' },
];

export const HAT_OPTIONS: { id: HatId; label: string }[] = [
  { id: 'none', label: 'Polos' },
  { id: 'party', label: 'Topi Pesta' },
  { id: 'crown', label: 'Mahkota' },
  { id: 'bunny', label: 'Kelinci' },
  { id: 'horns', label: 'Tanduk' },
  { id: 'visor', label: 'Helm Balap' },
  { id: 'shades', label: 'Kacamata' },
];

export interface PlayerMeta {
  id: string;
  name: string;
  color: string;
  accent: string;
  hat: HatId;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  eliminated: boolean;
  qualified: boolean;
  finishTime: number | null;
  finishRank: number | null;
  eliminatedRound: number | null;
  lastProgress: number;
  finalRank: number | null;
  wins: number;
  points: number;
}

export interface PlayerSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  /** 0 = idle/ground, 1 = air, 2 = diving, 3 = stunned, 4 = qualified/dancing */
  state: number;
  /** Progress z/length for rankings */
  prog: number;
  emote: number;
}

export interface RoomSettings {
  maxPlayers: number;
  minFillPlayers: number;
  autoFillBots: boolean;
  tournamentMode: boolean;
  selectedCourse: CourseId;
}

export interface RoomSnapshot {
  code: string;
  phase: RoomPhase;
  round: number;
  totalRounds: number;
  courseId: CourseId;
  courseName: string;
  countdown: number;
  raceElapsed: number;
  timeLimit: number;
  intermissionTimer: number;
  qualifyLimit: number;
  qualifiedCount: number;
  aliveCount: number;
  winnerId: string | null;
  hostId: string;
  settings: RoomSettings;
  players: PlayerMeta[];
}

export interface StateTickPayload {
  t: number;
  raceElapsed: number;
  countdown: number;
  qualifiedCount: number;
  phase: RoomPhase;
  states: PlayerSnapshot[];
}

export interface InputPayload {
  seq: number;
  moveX: number;
  moveZ: number;
  jump: boolean;
  dive: boolean;
}

export type ServerMessage =
  | { type: 'welcome'; playerId: string; room: RoomSnapshot }
  | { type: 'room:update'; room: RoomSnapshot }
  | { type: 'tick'; tick: StateTickPayload }
  | { type: 'event:hit'; playerId: string; power: number; kind: 'hammer' | 'sweeper' | 'ball' | 'bumper' | 'wall' }
  | { type: 'event:qualified'; playerId: string; name: string; rank: number; time: number; qualifiedCount: number; qualifyLimit: number }
  | { type: 'event:eliminated'; playerId: string; name: string }
  | { type: 'event:respawn'; playerId: string }
  | { type: 'event:emote'; playerId: string; emote: number }
  | { type: 'event:winner'; playerId: string; name: string }
  | { type: 'error'; message: string };

export type ClientMessage =
  | { type: 'room:create'; name: string; color: string; accent: string; hat: HatId; courseId?: CourseId }
  | { type: 'room:join'; code: string; name: string; color: string; accent: string; hat: HatId }
  | { type: 'room:quickjoin'; name: string; color: string; accent: string; hat: HatId }
  | { type: 'player:update'; name?: string; color?: string; accent?: string; hat?: HatId }
  | { type: 'room:settings'; settings: Partial<RoomSettings> }
  | { type: 'room:addBots'; count?: number }
  | { type: 'room:clearBots' }
  | { type: 'game:start' }
  | { type: 'game:returnLobby' }
  | { type: 'input'; input: InputPayload }
  | { type: 'emote'; emote: number };

export const MAX_PLAYERS = 32;
export const MIN_RECOMMENDED_PLAYERS = 15;
export const PLAYER_RADIUS = 0.56;
export const PLAYER_HEIGHT = 1.65;

export const BOT_NAMES = [
  'Budi', 'Siti', 'Raka', 'Dina', 'Agus', 'Maya', 'Fajar', 'Lina',
  'Rizky', 'Nadia', 'Bima', 'Putri', 'Dimas', 'Ayu', 'Galih', 'Tika',
  'Hendra', 'Dewi', 'Arif', 'Sari', 'Yoga', 'Wulan', 'Taufik', 'Rina',
  'Bagas', 'Citra', 'Ilham', 'Nisa', 'Bayu', 'Kiki', 'Doni', 'Eka',
];
