import type { CourseId } from './types.ts';

export type PlatformKind = 'start' | 'deck' | 'moving' | 'spinnerFloor' | 'boost' | 'slope' | 'finish' | 'pedestal' | 'blink';

export interface PlatformDef {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  kind: PlatformKind;
  color: string;
  /** Pitch slope angle around X axis (radians). Positive rises along -Z. */
  slopeX?: number;
  /** For moving platforms */
  moveAxis?: 'x' | 'y' | 'z';
  moveAmp?: number;
  moveSpeed?: number;
  movePhase?: number;
  /** For rotating turntable floors (adds tangential drift) */
  spinSpeed?: number;
  /** For boost conveyor strips (pushes along -Z) */
  boostSpeed?: number;
  /** For blinking/disappearing step tiles */
  blinkPeriod?: number;
  blinkPhase?: number;
  blinkDuty?: number;
}

export interface SweeperDef {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  barRadius: number;
  speed: number;
  phase: number;
  arms: 2 | 4;
  color: string;
}

export interface PendulumDef {
  id: string;
  pivotX: number;
  pivotY: number;
  pivotZ: number;
  length: number;
  headRadius: number;
  maxAngle: number;
  speed: number;
  phase: number;
  color: string;
}

export interface BumperDef {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  color: string;
  moveAxis?: 'x' | 'z';
  moveAmp?: number;
  moveSpeed?: number;
  movePhase?: number;
}

export interface PusherWallDef {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  side: -1 | 1;
  travel: number;
  speed: number;
  phase: number;
  color: string;
}

export interface BallSpawnerDef {
  id: string;
  x: number;
  y: number;
  zStart: number;
  zEnd: number;
  radius: number;
  speed: number;
  interval: number;
  phase: number;
  color: string;
  /** Optional wave amplitude in X */
  waveAmp?: number;
}

export interface CheckpointDef {
  z: number;
  respawnY: number;
  respawnX?: number;
  halfWidth: number;
}

export interface CourseDef {
  id: CourseId;
  name: string;
  subtitle: string;
  timeLimit: number;
  finishZ: number;
  finishY: number;
  /** If true, touching the floating crown wins immediately (final round) */
  hasCrown: boolean;
  crownPos?: { x: number; y: number; z: number };
  spawnZ: number;
  spawnY: number;
  fallY: number;
  skyTop: string;
  skyBottom: string;
  fogColor: string;
  platforms: PlatformDef[];
  sweepers: SweeperDef[];
  pendulums: PendulumDef[];
  bumpers: BumperDef[];
  pusherWalls: PusherWallDef[];
  ballSpawners: BallSpawnerDef[];
  checkpoints: CheckpointDef[];
}

// =========================================================================
// Deterministic time-based kinematics (identical on server and client)
// =========================================================================

export function getPlatformTransform(p: PlatformDef, t: number): {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  visible: boolean;
  spinAngle: number;
} {
  let x = p.x;
  let y = p.y;
  let z = p.z;
  let vx = 0;
  let vy = 0;
  let vz = 0;

  if (p.moveAxis && p.moveAmp && p.moveSpeed) {
    const ph = p.movePhase ?? 0;
    const w = p.moveSpeed;
    const offset = Math.sin(t * w + ph) * p.moveAmp;
    const vel = Math.cos(t * w + ph) * p.moveAmp * w;
    if (p.moveAxis === 'x') {
      x += offset;
      vx = vel;
    } else if (p.moveAxis === 'y') {
      y += offset;
      vy = vel;
    } else {
      z += offset;
      vz = vel;
    }
  }

  let visible = true;
  if (p.kind === 'blink' && p.blinkPeriod) {
    const duty = p.blinkDuty ?? 0.65;
    const norm = (((t + (p.blinkPhase ?? 0)) % p.blinkPeriod) + p.blinkPeriod) % p.blinkPeriod;
    visible = norm < p.blinkPeriod * duty;
  }

  const spinAngle = p.spinSpeed ? t * p.spinSpeed : 0;
  return { x, y, z, vx, vy, vz, visible, spinAngle };
}

export function getSweeperAngle(s: SweeperDef, t: number): number {
  return t * s.speed + s.phase;
}

export function getPendulumPose(h: PendulumDef, t: number): {
  angle: number;
  angVel: number;
  headX: number;
  headY: number;
  headZ: number;
} {
  const phase = t * h.speed + h.phase;
  const angle = Math.sin(phase) * h.maxAngle;
  const angVel = Math.cos(phase) * h.maxAngle * h.speed;
  const headX = h.pivotX + Math.sin(angle) * h.length;
  const headY = h.pivotY - Math.cos(angle) * h.length;
  return { angle, angVel, headX, headY, headZ: h.pivotZ };
}

export function getBumperPos(b: BumperDef, t: number): { x: number; y: number; z: number } {
  let x = b.x;
  let z = b.z;
  if (b.moveAxis && b.moveAmp && b.moveSpeed) {
    const off = Math.sin(t * b.moveSpeed + (b.movePhase ?? 0)) * b.moveAmp;
    if (b.moveAxis === 'x') x += off;
    else z += off;
  }
  return { x, y: b.y, z };
}

export function getPusherWallPos(w: PusherWallDef, t: number): { x: number; vx: number } {
  // Smooth sharp punch out, slower retract
  const s = (Math.sin(t * w.speed + w.phase) + 1) * 0.5;
  const eased = s * s * (3 - 2 * s);
  const x = w.x + w.side * eased * w.travel;
  const dsdt = Math.cos(t * w.speed + w.phase) * w.speed * 0.5;
  const deased = 6 * s * (1 - s) * dsdt;
  const vx = w.side * deased * w.travel;
  return { x, vx };
}

export interface ActiveBall {
  x: number;
  y: number;
  z: number;
  rotX: number;
  active: boolean;
}

export function getBallStates(spawner: BallSpawnerDef, t: number): ActiveBall[] {
  const dist = Math.abs(spawner.zEnd - spawner.zStart);
  const dir = Math.sign(spawner.zEnd - spawner.zStart) || 1;
  const travelTime = dist / spawner.speed;
  const maxBalls = Math.ceil(travelTime / spawner.interval) + 1;
  const out: ActiveBall[] = [];

  for (let i = 0; i < maxBalls; i++) {
    const cycle = t + spawner.phase - i * spawner.interval;
    if (cycle < 0) continue;
    const period = maxBalls * spawner.interval;
    const localT = ((cycle % period) + period) % period;
    if (localT > travelTime) continue;

    const z = spawner.zStart + dir * localT * spawner.speed;
    const bounce = Math.abs(Math.sin(localT * 3.8 + i * 1.1)) * 0.45;
    const waveX = spawner.waveAmp ? Math.sin(localT * 2.1 + i) * spawner.waveAmp : 0;
    const x = spawner.x + waveX;
    const y = spawner.y + spawner.radius + bounce;
    const rotX = (localT * spawner.speed) / spawner.radius * dir;
    out.push({ x, y, z, rotX, active: true });
  }
  return out;
}

// Helper for surface height on a flat or X-sloped platform
export function getPlatformTopY(p: PlatformDef, worldY: number, worldZ: number, centerZ: number): number {
  const baseTop = worldY + p.h * 0.5;
  if (!p.slopeX) return baseTop;
  // Positive slopeX raises -Z edge, lowers +Z edge
  const dz = worldZ - centerZ;
  return baseTop - dz * Math.tan(p.slopeX);
}

// =========================================================================
// Course 1: Taman Rintangan (Classic Stumble Dash)
// =========================================================================
const COURSE_TAMAN: CourseDef = {
  id: 'taman',
  name: 'Taman Rintangan',
  subtitle: 'Lari, hindari palu ayun dan bola raksasa menuju garis finis!',
  timeLimit: 95,
  finishZ: -178,
  finishY: 6.5,
  hasCrown: false,
  spawnZ: 8,
  spawnY: 1.5,
  fallY: -12,
  skyTop: '#d7cfc1',
  skyBottom: '#efe9de',
  fogColor: '#e7e0d4',
  platforms: [
    // Wide Starting Grid (fits 32 players easily)
    { id: 't_start', x: 0, y: 0, z: 4, w: 24, h: 1.6, d: 20, kind: 'start', color: '#ede7db' },
    // Entry Boost Strips
    { id: 't_boost1', x: -5, y: 0.08, z: -14, w: 6, h: 1.5, d: 18, kind: 'boost', color: '#3f5a4a', boostSpeed: 10 },
    { id: 't_boost2', x: 5, y: 0.08, z: -14, w: 6, h: 1.5, d: 18, kind: 'boost', color: '#3f5a4a', boostSpeed: 10 },
    { id: 't_mid1', x: 0, y: 0, z: -14, w: 4, h: 1.4, d: 18, kind: 'deck', color: '#c8a679' },

    // Sweeper Plaza
    { id: 't_sweep_deck', x: 0, y: 0, z: -38, w: 22, h: 1.6, d: 30, kind: 'spinnerFloor', color: '#dfd6c7' },

    // Checkpoint 1 Deck
    { id: 't_cp1', x: 0, y: 0.4, z: -59, w: 20, h: 1.6, d: 10, kind: 'deck', color: '#cfd3bf' },

    // Moving Stepping Bridges
    { id: 't_mv1', x: 0, y: 0.6, z: -70, w: 8.5, h: 1.4, d: 7, kind: 'moving', color: '#bd9667', moveAxis: 'x', moveAmp: 5.5, moveSpeed: 1.6, movePhase: 0 },
    { id: 't_mv2', x: 0, y: 1.0, z: -80, w: 8.5, h: 1.4, d: 7, kind: 'moving', color: '#e6dfd2', moveAxis: 'x', moveAmp: 6.0, moveSpeed: 1.9, movePhase: 2.1 },
    { id: 't_mv3', x: 0, y: 1.4, z: -90, w: 9.0, h: 1.4, d: 7, kind: 'moving', color: '#b48a5c', moveAxis: 'x', moveAmp: 5.5, moveSpeed: 1.5, movePhase: 4.0 },

    // Checkpoint 2 + Pendulum Hammer Bridge
    { id: 't_cp2', x: 0, y: 1.5, z: -100, w: 20, h: 1.6, d: 10, kind: 'deck', color: '#cfd3bf' },
    { id: 't_ham_deck', x: 0, y: 1.5, z: -119, w: 15, h: 1.6, d: 28, kind: 'deck', color: '#d8c5aa' },

    // Checkpoint 3 + Uphill Mega-Ball Ramp
    { id: 't_cp3', x: 0, y: 1.5, z: -137, w: 20, h: 1.6, d: 8, kind: 'deck', color: '#cfd3bf' },
    { id: 't_ramp', x: 0, y: 3.7, z: -154.5, w: 16, h: 1.6, d: 27, kind: 'slope', color: '#e5ddd0', slopeX: 0.16 },

    // Finish Plaza
    { id: 't_fin', x: 0, y: 5.8, z: -179, w: 24, h: 1.8, d: 24, kind: 'finish', color: '#ede7db' },
  ],
  sweepers: [
    { id: 'ts1', x: -5.2, y: 1.65, z: -31, radius: 5.6, barRadius: 0.55, speed: 2.2, phase: 0, arms: 2, color: '#b84b3c' },
    { id: 'ts2', x: 5.2, y: 1.65, z: -31, radius: 5.6, barRadius: 0.55, speed: -2.2, phase: 1.2, arms: 2, color: '#58663a' },
    { id: 'ts3', x: 0, y: 1.65, z: -45, radius: 8.6, barRadius: 0.62, speed: 1.75, phase: 0.6, arms: 4, color: '#c48f3d' },
  ],
  pendulums: [
    { id: 'tp1', pivotX: 0, pivotY: 12.2, pivotZ: -112, length: 9.0, headRadius: 1.55, maxAngle: 0.9, speed: 2.2, phase: 0, color: '#a84738' },
    { id: 'tp2', pivotX: 0, pivotY: 12.2, pivotZ: -120, length: 9.0, headRadius: 1.55, maxAngle: 0.9, speed: 2.5, phase: 2.0, color: '#5c6a3d' },
    { id: 'tp3', pivotX: 0, pivotY: 12.2, pivotZ: -128, length: 9.0, headRadius: 1.55, maxAngle: 0.9, speed: 2.3, phase: 4.1, color: '#b48a46' },
  ],
  bumpers: [
    { id: 'tb1', x: -5.5, y: 2.0, z: -138, radius: 1.35, height: 2.0, color: '#5a683b' },
    { id: 'tb2', x: 5.5, y: 2.0, z: -138, radius: 1.35, height: 2.0, color: '#e2d9c9' },
    { id: 'tb3', x: 0, y: 1.5, z: -59, radius: 1.3, height: 2.0, color: '#b85c48', moveAxis: 'x', moveAmp: 5.0, moveSpeed: 2.0 },
  ],
  pusherWalls: [
    { id: 'tw1', x: -11.5, y: 3.6, z: -116, w: 6, h: 3.2, d: 2.8, side: 1, travel: 5.6, speed: 2.0, phase: 0, color: '#3f5a4a' },
    { id: 'tw2', x: 11.5, y: 3.6, z: -124, w: 6, h: 3.2, d: 2.8, side: -1, travel: 5.6, speed: 2.2, phase: 1.5, color: '#bd874e' },
  ],
  ballSpawners: [
    { id: 'tbl1', x: -4.4, y: 6.4, zStart: -168, zEnd: -139, radius: 1.5, speed: 12, interval: 2.5, phase: 0, color: '#b45240' },
    { id: 'tbl2', x: 0.2, y: 6.4, zStart: -168, zEnd: -139, radius: 1.6, speed: 13.5, interval: 2.8, phase: 1.1, color: '#566439' },
    { id: 'tbl3', x: 4.6, y: 6.4, zStart: -168, zEnd: -139, radius: 1.45, speed: 11.5, interval: 2.6, phase: 2.0, color: '#c49655' },
  ],
  checkpoints: [
    { z: 4, respawnY: 1.5, halfWidth: 9 },
    { z: -59, respawnY: 2.2, halfWidth: 8 },
    { z: -100, respawnY: 3.2, halfWidth: 8 },
    { z: -137, respawnY: 3.2, halfWidth: 8 },
  ],
};

// =========================================================================
// Course 2: Lintasan Putar (Spin & Bounce Chaos)
// =========================================================================
const COURSE_PUTAR: CourseDef = {
  id: 'putar',
  name: 'Lintasan Putar',
  subtitle: 'Lompati bar berputar dan jembatan berkedip tanpa terjatuh!',
  timeLimit: 90,
  finishZ: -170,
  finishY: 3.5,
  hasCrown: false,
  spawnZ: 8,
  spawnY: 1.5,
  fallY: -12,
  skyTop: '#d2c9ba',
  skyBottom: '#ebe4d8',
  fogColor: '#e2dacd',
  platforms: [
    { id: 'p_start', x: 0, y: 0, z: 4, w: 24, h: 1.6, d: 18, kind: 'start', color: '#ede6d8' },

    // Turntable Trio
    { id: 'p_spin1', x: 0, y: 0, z: -16, w: 18, h: 1.6, d: 18, kind: 'spinnerFloor', color: '#d7cab6', spinSpeed: 1.2 },
    { id: 'p_spin2', x: 0, y: 0.4, z: -36, w: 18, h: 1.6, d: 18, kind: 'spinnerFloor', color: '#c8ccb8', spinSpeed: -1.45 },

    // Checkpoint 1
    { id: 'p_cp1', x: 0, y: 0.6, z: -54, w: 20, h: 1.6, d: 12, kind: 'deck', color: '#cbd1bc' },

    // Blinking Stepper Lanes (3 lanes so crowds spread out!)
    { id: 'p_bl1a', x: -6.2, y: 0.8, z: -67, w: 5.5, h: 1.3, d: 10, kind: 'blink', color: '#56643a', blinkPeriod: 4.0, blinkPhase: 0, blinkDuty: 0.68 },
    { id: 'p_bl1b', x: 0, y: 0.8, z: -67, w: 5.5, h: 1.3, d: 10, kind: 'blink', color: '#c4a47a', blinkPeriod: 4.0, blinkPhase: 1.4, blinkDuty: 0.68 },
    { id: 'p_bl1c', x: 6.2, y: 0.8, z: -67, w: 5.5, h: 1.3, d: 10, kind: 'blink', color: '#b85c48', blinkPeriod: 4.0, blinkPhase: 2.6, blinkDuty: 0.68 },

    { id: 'p_bl2a', x: -6.2, y: 1.0, z: -80, w: 5.5, h: 1.3, d: 10, kind: 'blink', color: '#c9a66b', blinkPeriod: 4.0, blinkPhase: 2.0, blinkDuty: 0.7 },
    { id: 'p_bl2b', x: 0, y: 1.0, z: -80, w: 5.5, h: 1.3, d: 10, kind: 'blink', color: '#3f5a4a', blinkPeriod: 4.0, blinkPhase: 0.5, blinkDuty: 0.7 },
    { id: 'p_bl2c', x: 6.2, y: 1.0, z: -80, w: 5.5, h: 1.3, d: 10, kind: 'blink', color: '#e3d9c8', blinkPeriod: 4.0, blinkPhase: 3.1, blinkDuty: 0.7 },

    // Checkpoint 2 + Bumper Pinball Arena
    { id: 'p_cp2', x: 0, y: 1.2, z: -96, w: 22, h: 1.6, d: 14, kind: 'deck', color: '#cbd1bc' },
    { id: 'p_pin', x: 0, y: 1.2, z: -120, w: 22, h: 1.6, d: 34, kind: 'deck', color: '#e4dac9' },

    // Conveyor Sprint Bridge + Sweeper Finale
    { id: 'p_boost', x: 0, y: 1.8, z: -146, w: 14, h: 1.6, d: 18, kind: 'boost', color: '#3f5a4a', boostSpeed: 12 },
    { id: 'p_fin', x: 0, y: 2.4, z: -170, w: 24, h: 1.8, d: 28, kind: 'finish', color: '#ede6d8' },
  ],
  sweepers: [
    { id: 'ps1', x: 0, y: 1.65, z: -16, radius: 8.5, barRadius: 0.58, speed: -2.0, phase: 0, arms: 2, color: '#b44d3e' },
    { id: 'ps2', x: 0, y: 2.05, z: -36, radius: 8.5, barRadius: 0.58, speed: 2.35, phase: 1.4, arms: 4, color: '#58663a' },
    { id: 'ps3', x: 0, y: 3.45, z: -162, radius: 7.2, barRadius: 0.56, speed: 2.6, phase: 0.5, arms: 2, color: '#c48f3d' },
  ],
  pendulums: [
    { id: 'pp1', pivotX: 0, pivotY: 12.6, pivotZ: -145, length: 9.2, headRadius: 1.5, maxAngle: 0.85, speed: 2.4, phase: 0.2, color: '#b44d3e' },
  ],
  bumpers: [
    { id: 'pb1', x: -5.5, y: 2.8, z: -108, radius: 1.8, height: 2.4, color: '#56643a' },
    { id: 'pb2', x: 5.5, y: 2.8, z: -108, radius: 1.8, height: 2.4, color: '#e4dac9' },
    { id: 'pb3', x: 0, y: 2.8, z: -115, radius: 2.0, height: 2.6, color: '#c7974d', moveAxis: 'x', moveAmp: 5.5, moveSpeed: 2.1 },
    { id: 'pb4', x: -6.5, y: 2.8, z: -123, radius: 1.75, height: 2.4, color: '#3f5a4a' },
    { id: 'pb5', x: 6.5, y: 2.8, z: -123, radius: 1.75, height: 2.4, color: '#b85c48' },
    { id: 'pb6', x: 0, y: 2.8, z: -131, radius: 2.1, height: 2.6, color: '#56643a', moveAxis: 'x', moveAmp: 6.0, moveSpeed: -2.5, movePhase: 1.2 },
  ],
  pusherWalls: [
    { id: 'pw_p1', x: -12.5, y: 3.4, z: -54, w: 6, h: 3.0, d: 2.8, side: 1, travel: 6.0, speed: 2.3, phase: 0, color: '#3f5a4a' },
    { id: 'pw_p2', x: 12.5, y: 3.4, z: -96, w: 6, h: 3.0, d: 2.8, side: -1, travel: 6.0, speed: 2.4, phase: 1.2, color: '#b85c48' },
  ],
  ballSpawners: [],
  checkpoints: [
    { z: 4, respawnY: 1.5, halfWidth: 9 },
    { z: -54, respawnY: 2.3, halfWidth: 8 },
    { z: -96, respawnY: 3.0, halfWidth: 9 },
  ],
};

// =========================================================================
// Course 3: Puncak Mahkota (Final Crown Summit)
// =========================================================================
const COURSE_MAHKOTA: CourseDef = {
  id: 'mahkota',
  name: 'Puncak Mahkota',
  subtitle: 'Babak final! Jadi yang pertama menyentuh Mahkota Emas di puncak!',
  timeLimit: 90,
  finishZ: -164,
  finishY: 11.4,
  hasCrown: true,
  crownPos: { x: 0, y: 12.2, z: -164 },
  spawnZ: 8,
  spawnY: 1.5,
  fallY: -12,
  skyTop: '#cbc0ad',
  skyBottom: '#eae2d3',
  fogColor: '#e0d7c7',
  platforms: [
    { id: 'm_start', x: 0, y: 0, z: 4, w: 22, h: 1.6, d: 18, kind: 'start', color: '#ede6d7' },

    // Uphill Boulder Gauntlet
    { id: 'm_r1', x: 0, y: 2.2, z: -22, w: 16, h: 1.6, d: 34, kind: 'slope', color: '#d9c4a6', slopeX: 0.13 },
    { id: 'm_cp1', x: 0, y: 4.5, z: -45, w: 18, h: 1.6, d: 12, kind: 'deck', color: '#cfd3bf' },

    // Split Sky Bridges with moving elevators
    { id: 'm_sideL', x: -7, y: 4.6, z: -64, w: 5.5, h: 1.4, d: 24, kind: 'boost', color: '#3f5a4a', boostSpeed: 10 },
    { id: 'm_sideR', x: 7, y: 4.6, z: -64, w: 5.5, h: 1.4, d: 24, kind: 'boost', color: '#3f5a4a', boostSpeed: 10 },
    { id: 'm_midMv', x: 0, y: 5.1, z: -64, w: 6.5, h: 1.4, d: 10, kind: 'moving', color: '#b85c48', moveAxis: 'z', moveAmp: 8.5, moveSpeed: 1.7 },

    // Checkpoint 2 + Hammer Ridge
    { id: 'm_cp2', x: 0, y: 4.9, z: -83, w: 20, h: 1.6, d: 12, kind: 'deck', color: '#cfd3bf' },
    { id: 'm_r2', x: 0, y: 7.4, z: -108, w: 14, h: 1.6, d: 38, kind: 'slope', color: '#e5dac7', slopeX: 0.13 },

    // Moving Step to Final Pedestal
    { id: 'm_step1', x: 0, y: 9.8, z: -135, w: 10, h: 1.5, d: 8, kind: 'moving', color: '#c4985b', moveAxis: 'x', moveAmp: 5.5, moveSpeed: 2.1 },
    { id: 'm_step2', x: 0, y: 10.4, z: -146, w: 12, h: 1.6, d: 9, kind: 'spinnerFloor', color: '#d7cab4', spinSpeed: 1.3 },

    // Crown Pedestal!
    { id: 'm_ped', x: 0, y: 10.5, z: -164, w: 18, h: 1.8, d: 20, kind: 'pedestal', color: '#eae0cb' },
  ],
  sweepers: [
    { id: 'ms1', x: 0, y: 6.0, z: -45, radius: 7.5, barRadius: 0.56, speed: 2.2, phase: 0, arms: 4, color: '#b44d3e' },
    { id: 'ms2', x: 0, y: 11.9, z: -146, radius: 5.8, barRadius: 0.52, speed: -2.4, phase: 0.8, arms: 2, color: '#58663a' },
  ],
  pendulums: [
    { id: 'mp1', pivotX: 0, pivotY: 16.5, pivotZ: -98, length: 9.2, headRadius: 1.55, maxAngle: 0.88, speed: 2.5, phase: 0, color: '#b44d3e' },
    { id: 'mp2', pivotX: 0, pivotY: 18.0, pivotZ: -110, length: 9.2, headRadius: 1.55, maxAngle: 0.88, speed: 2.7, phase: 1.8, color: '#56643a' },
    { id: 'mp3', pivotX: 0, pivotY: 19.6, pivotZ: -122, length: 9.2, headRadius: 1.55, maxAngle: 0.88, speed: 2.6, phase: 3.4, color: '#c49655' },
  ],
  bumpers: [
    { id: 'mb1', x: -7, y: 6.0, z: -64, radius: 1.4, height: 2.2, color: '#c49655' },
    { id: 'mb2', x: 7, y: 6.0, z: -64, radius: 1.4, height: 2.2, color: '#c49655' },
    { id: 'mb3', x: -4.8, y: 6.3, z: -83, radius: 1.55, height: 2.2, color: '#56643a' },
    { id: 'mb4', x: 4.8, y: 6.3, z: -83, radius: 1.55, height: 2.2, color: '#e4dac9' },
  ],
  pusherWalls: [
    { id: 'mw1', x: -11, y: 7.0, z: -83, w: 6, h: 3.2, d: 2.6, side: 1, travel: 5.5, speed: 2.4, phase: 0, color: '#3f5a4a' },
    { id: 'mw2', x: 11, y: 7.0, z: -83, w: 6, h: 3.2, d: 2.6, side: -1, travel: 5.5, speed: 2.4, phase: 3.1, color: '#b85c48' },
  ],
  ballSpawners: [
    { id: 'mbl1', x: -4.2, y: 5.5, zStart: -41, zEnd: -4, radius: 1.65, speed: 13.5, interval: 2.5, phase: 0, color: '#b44d3e' },
    { id: 'mbl2', x: 0.4, y: 5.5, zStart: -41, zEnd: -4, radius: 1.55, speed: 12.0, interval: 2.7, phase: 1.0, color: '#56643a', waveAmp: 1.8 },
    { id: 'mbl3', x: 4.5, y: 5.5, zStart: -41, zEnd: -4, radius: 1.65, speed: 14.0, interval: 2.4, phase: 1.8, color: '#c49655' },
  ],
  checkpoints: [
    { z: 4, respawnY: 1.5, halfWidth: 8 },
    { z: -45, respawnY: 6.0, halfWidth: 7 },
    { z: -83, respawnY: 6.4, halfWidth: 8 },
  ],
};

export const COURSES: Record<CourseId, CourseDef> = {
  taman: COURSE_TAMAN,
  putar: COURSE_PUTAR,
  mahkota: COURSE_MAHKOTA,
};

export const COURSE_LIST: CourseDef[] = [COURSE_TAMAN, COURSE_PUTAR, COURSE_MAHKOTA];
