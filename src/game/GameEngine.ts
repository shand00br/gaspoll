import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { CourseId, HatId, PlayerMeta, PlayerSnapshot, RoomPhase, RoomSnapshot, StateTickPayload } from '../shared/types.ts';
import { COURSES } from '../shared/course.ts';
import { createCharacterRig, type CharacterRig } from './characterMesh.ts';
import { buildCourse3D, type BuiltCourse } from './courseBuilder.ts';
import { createProceduralTextures, type ProceduralTexturePack } from './textures.ts';

interface RemoteActor {
  rig: CharacterRig;
  targetPos: THREE.Vector3;
  currPos: THREE.Vector3;
  targetYaw: number;
  currYaw: number;
  vx: number;
  vy: number;
  vz: number;
  state: number;
  emote: number;
  prog: number;
  isLocal: boolean;
}

interface ConfettiParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
}

// Reusable math helpers outside render loop (zero GC)
const _tmpVec = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private keyLight: THREE.DirectionalLight;
  private textures: ProceduralTexturePack;
  private builtCourse: BuiltCourse | null = null;
  private currentCourseId: CourseId = 'taman';

  private actors = new Map<string, RemoteActor>();
  private confetti: ConfettiParticle[] = [];
  private confettiGeo: THREE.BoxGeometry;
  private confettiMats: THREE.MeshStandardMaterial[];

  private localPlayerId: string | null = null;
  private spectatePlayerId: string | null = null;
  private localEliminated = false;
  private roomPhase: RoomPhase = 'lobby';
  private winnerId: string | null = null;
  private podiumTopIds: string[] = [];
  private podiumGroup: THREE.Group | null = null;
  private podiumCrown: THREE.Group | null = null;
  private podiumConfettiTimer = 0;
  private raceElapsed = 0;
  private lastTickRaceTime = 0;
  private lastTickWall = 0;
  private wallTime = 0;
  private shakeIntensity = 0;
  private cameraYawOffset = 0;

  private isSoftwareGl: boolean;
  private frameId = 0;
  private disposed = false;
  private lastFrameTime = performance.now();
  private onResizeBound: () => void;

  constructor(container: HTMLElement) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // Context loss safety
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#eae3d7');
    this.scene.fog = new THREE.Fog('#e7e0d4', 56, 215);

    // Studio environment reflections (PMREM)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Camera
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(56, w / h, 0.2, 600);
    this.camera.position.set(0, 12, 26);

    // Warm diffused architectural studio daylight (soft linen sky + oatmeal ground bounce)
    const hemi = new THREE.HemisphereLight('#fbf7ef', '#cabfa9', 1.25);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight('#fff6e8', 1.38);
    this.keyLight.position.set(34, 52, 28);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.width = 2048;
    this.keyLight.shadow.mapSize.height = 2048;
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 160;
    const d = 38;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.025;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    const rim = new THREE.DirectionalLight('#e8dfd1', 0.48);
    rim.position.set(-28, 22, -45);
    this.scene.add(rim);

    // Textures & initial course
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.loadCourse('taman');

    // Warm retro confetti pool
    this.confettiGeo = new THREE.BoxGeometry(0.28, 0.08, 0.42);
    const colors = ['#c73a2d', '#e0a81e', '#58663a', '#1f4d43', '#efeadb', '#b87654'];
    this.confettiMats = colors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72 }));

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.onResizeBound = () => this.handleResize();
    window.addEventListener('resize', this.onResizeBound);

    this.lastFrameTime = performance.now();
    this.tick();
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  loadCourse(courseId: CourseId): void {
    if (this.builtCourse && this.currentCourseId === courseId) return;
    if (this.builtCourse) {
      this.scene.remove(this.builtCourse.group);
      this.builtCourse.dispose();
    }
    this.currentCourseId = courseId;
    const def = COURSES[courseId];
    this.scene.fog = new THREE.Fog(def.fogColor, 52, 205);
    this.scene.background = new THREE.Color(def.skyBottom);
    this.builtCourse = buildCourse3D(def, this.textures);
    this.scene.add(this.builtCourse.group);
  }

  setLocalPreviewCharacter(color: string, accent: string, hat: HatId, name: string): void {
    if (this.localPlayerId && this.actors.has(this.localPlayerId)) {
      const a = this.actors.get(this.localPlayerId)!;
      a.rig.setAppearance(color, accent, hat, name, true, false);
    }
  }

  private ensurePodiumScene(): THREE.Group {
    if (this.podiumGroup) return this.podiumGroup;
    const g = new THREE.Group();
    g.position.set(0, 44, -120);

    // Warm light-oak circular stage + ceramic rim
    const stageMat = new THREE.MeshStandardMaterial({
      map: this.textures.lightOak,
      color: '#cfa97a',
      roughness: 0.72,
      metalness: 0.02,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      map: this.textures.matteCeramic,
      color: '#efeadb',
      roughness: 0.72,
    });
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.8, 0.9, 36), stageMat);
    stage.position.y = -0.45;
    stage.receiveShadow = true;
    g.add(stage);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(7.15, 0.18, 10, 44), trimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.02;
    g.add(rim);

    // Step 1 (Center - Brushed Brass / Oak Gold)
    const goldMat = new THREE.MeshStandardMaterial({ color: '#cfa14b', roughness: 0.38, metalness: 0.42 });
    const s1 = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.4, 2.4), goldMat);
    s1.position.set(0, 1.2, 0);
    s1.castShadow = true;
    s1.receiveShadow = true;
    g.add(s1);

    // Step 2 (Left - Matte Ceramic Cream)
    const silverMat = new THREE.MeshStandardMaterial({
      map: this.textures.matteCeramic,
      color: '#ebe4d6',
      roughness: 0.72,
    });
    const s2 = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.75, 2.3), silverMat);
    s2.position.set(-2.9, 0.875, 0.15);
    s2.castShadow = true;
    s2.receiveShadow = true;
    g.add(s2);

    // Step 3 (Right - Moss Olive Bouclé)
    const bronzeMat = new THREE.MeshStandardMaterial({
      map: this.textures.boucleFabric,
      bumpMap: this.textures.boucleBump,
      bumpScale: 0.05,
      color: '#556337',
      roughness: 0.92,
    });
    const s3 = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.2, 2.3), bronzeMat);
    s3.position.set(2.9, 0.6, 0.15);
    s3.castShadow = true;
    s3.receiveShadow = true;
    g.add(s3);

    // Painted numeric emblems on front faces (Barlow Condensed typography)
    const makeNumPlane = (num: string, color: string) => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = color;
      ctx.font = '800 94px "Barlow Condensed", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(num, 64, 68);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return new THREE.Mesh(
        new THREE.PlaneGeometry(1.1, 1.1),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true })
      );
    };

    const p1 = makeNumPlane('1', '#22272a');
    p1.position.set(0, 1.3, 1.22);
    g.add(p1);
    const p2 = makeNumPlane('2', '#22272a');
    p2.position.set(-2.9, 0.92, 1.32);
    g.add(p2);
    const p3 = makeNumPlane('3', '#efeadb');
    p3.position.set(2.9, 0.62, 1.32);
    g.add(p3);

    // Floating Brushed Brass Crown above 1st place
    const crown = new THREE.Group();
    crown.position.set(0, 5.2, 0);
    const cBand = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.45, 0.35, 16), goldMat);
    crown.add(cBand);
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.42, 6), goldMat);
      spike.position.set(Math.cos(a) * 0.42, 0.36, Math.sin(a) * 0.42);
      crown.add(spike);
    }
    g.add(crown);
    this.podiumCrown = crown;

    this.podiumGroup = g;
    this.scene.add(g);
    return g;
  }

  private getPodiumSlotPos(rankIdx: number): THREE.Vector3 {
    const base = this.podiumGroup ? this.podiumGroup.position : new THREE.Vector3(0, 44, -120);
    if (rankIdx === 0) return new THREE.Vector3(base.x, base.y + 2.4, base.z);
    if (rankIdx === 1) return new THREE.Vector3(base.x - 2.9, base.y + 1.75, base.z + 0.15);
    return new THREE.Vector3(base.x + 2.9, base.y + 1.2, base.z + 0.15);
  }

  syncRoom(room: RoomSnapshot, localPlayerId: string | null): void {
    const prevPhase = this.roomPhase;
    this.localPlayerId = localPlayerId;
    this.roomPhase = room.phase;
    this.winnerId = room.winnerId;
    this.loadCourse(room.courseId);

    const localMeta = room.players.find((p) => p.id === localPlayerId);
    this.localEliminated = Boolean(localMeta?.eliminated);
    const isSpectating =
      room.phase === 'racing' && (this.localEliminated || Boolean(localMeta?.qualified));

    // Compute Top 3 podium IDs cleanly
    const rankedForPodium = [...room.players].sort((a, b) => {
      if (a.finalRank !== null && b.finalRank !== null) return a.finalRank - b.finalRank;
      if (a.finalRank !== null) return -1;
      if (b.finalRank !== null) return 1;
      return (a.finishRank ?? 999) - (b.finishRank ?? 999);
    });
    this.podiumTopIds =
      room.phase === 'podium' ? rankedForPodium.slice(0, 3).map((p) => p.id) : [];

    // Toggle 3D stepped podium visibility
    if (room.phase === 'podium') {
      const pg = this.ensurePodiumScene();
      pg.visible = true;
    } else if (this.podiumGroup) {
      this.podiumGroup.visible = false;
    }

    const activeIds = new Set<string>();
    room.players.forEach((meta: PlayerMeta) => {
      // On podium, only render the Top 3 champions on the steps
      if (room.phase === 'podium') {
        if (!this.podiumTopIds.includes(meta.id)) return;
      } else if (meta.eliminated) {
        return;
      }

      activeIds.add(meta.id);
      const isLocal = meta.id === localPlayerId;
      let actor = this.actors.get(meta.id);
      if (!actor) {
        const rig = createCharacterRig(
          this.textures.contactShadow,
          meta.color,
          meta.accent,
          meta.hat,
          meta.name,
          isLocal,
          meta.isBot,
          this.textures.boucleFabric,
          this.textures.boucleBump
        );
        const startY = COURSES[room.courseId].spawnY;
        const startZ = COURSES[room.courseId].spawnZ;
        rig.root.position.set(0, startY, startZ);
        this.scene.add(rig.root);
        actor = {
          rig,
          targetPos: new THREE.Vector3(0, startY, startZ),
          currPos: new THREE.Vector3(0, startY, startZ),
          targetYaw: 0,
          currYaw: 0,
          vx: 0,
          vy: 0,
          vz: 0,
          state: 0,
          emote: 0,
          prog: 0,
          isLocal,
        };
        this.actors.set(meta.id, actor);
      } else {
        actor.isLocal = isLocal;
        actor.rig.setAppearance(meta.color, meta.accent, meta.hat, meta.name, isLocal, meta.isBot);
      }

      // Always show usernames when: podium, spectating, local player, real human, or focused target
      const isSpectateFocus = meta.id === this.spectatePlayerId;
      actor.rig.nameSprite.visible =
        room.phase === 'podium' ||
        isSpectating ||
        isSpectateFocus ||
        isLocal ||
        !meta.isBot ||
        room.players.length <= 16;

      // Place Top 3 cleanly on their podium steps facing forward (+Z -> yaw Math.PI)
      if (room.phase === 'podium') {
        const rankIdx = this.podiumTopIds.indexOf(meta.id);
        const slot = this.getPodiumSlotPos(rankIdx);
        actor.targetPos.copy(slot);
        actor.currPos.copy(slot);
        actor.targetYaw = Math.PI;
        actor.currYaw = Math.PI;
        actor.state = 4; // celebratory dance
        actor.rig.root.position.copy(slot);
        actor.rig.root.rotation.y = Math.PI;
      }
    });

    // Remove inactive/eliminated actors
    for (const [id, actor] of this.actors) {
      if (!activeIds.has(id)) {
        this.scene.remove(actor.rig.root);
        actor.rig.dispose();
        this.actors.delete(id);
      }
    }

    if (room.phase === 'podium' && prevPhase !== 'podium') {
      const top1Pos = this.getPodiumSlotPos(0);
      this.spawnConfettiBurst(top1Pos.x, top1Pos.y + 3.5, top1Pos.z, 70);
    }
  }

  applyTick(tick: StateTickPayload): void {
    this.roomPhase = tick.phase;
    if (tick.phase === 'podium') return;
    this.lastTickRaceTime = tick.raceElapsed;
    this.lastTickWall = performance.now();

    tick.states.forEach((s: PlayerSnapshot) => {
      const actor = this.actors.get(s.id);
      if (!actor) return;
      actor.targetPos.set(s.x, s.y, s.z);
      actor.targetYaw = s.yaw;
      actor.vx = s.vx;
      actor.vy = s.vy;
      actor.vz = s.vz;
      actor.state = s.state;
      actor.emote = s.emote;
      actor.prog = s.prog;
      // Snap on huge jump (e.g. respawn or round restart)
      if (actor.currPos.distanceToSquared(actor.targetPos) > 64) {
        actor.currPos.copy(actor.targetPos);
        actor.rig.root.position.copy(actor.currPos);
      }
    });
  }

  triggerHitEffect(playerId: string, power: number): void {
    if (playerId === this.localPlayerId) {
      this.shakeIntensity = Math.min(0.65, 0.25 + power * 0.015);
    }
    const actor = this.actors.get(playerId);
    if (actor) {
      this.spawnConfettiBurst(actor.currPos.x, actor.currPos.y + 1.0, actor.currPos.z, 10);
    }
  }

  triggerQualifyCelebration(playerId: string): void {
    const actor = this.actors.get(playerId);
    if (actor) {
      this.spawnConfettiBurst(actor.currPos.x, actor.currPos.y + 2.5, actor.currPos.z, 32);
    }
  }

  setSpectateTarget(playerId: string | null): void {
    this.spectatePlayerId = playerId;
    if (playerId && this.actors.has(playerId)) {
      this.actors.get(playerId)!.rig.nameSprite.visible = true;
    }
  }

  cycleSpectateTarget(dir: 1 | -1): string | null {
    const ids = Array.from(this.actors.keys());
    if (ids.length === 0) return null;
    const currentIdx = this.spectatePlayerId ? ids.indexOf(this.spectatePlayerId) : 0;
    const nextIdx = (currentIdx + dir + ids.length) % ids.length;
    this.spectatePlayerId = ids[nextIdx];
    this.actors.get(this.spectatePlayerId)!.rig.nameSprite.visible = true;
    return this.spectatePlayerId;
  }

  rotateCameraYaw(delta: number): void {
    this.cameraYawOffset += delta;
  }

  spawnConfettiBurst(x: number, y: number, z: number, count: number): void {
    for (let i = 0; i < count; i++) {
      if (this.confetti.length > 140) {
        const old = this.confetti.shift()!;
        this.scene.remove(old.mesh);
      }
      const mesh = new THREE.Mesh(
        this.confettiGeo,
        this.confettiMats[i % this.confettiMats.length]
      );
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      this.confetti.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          4 + Math.random() * 8,
          (Math.random() - 0.5) * 9
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14
        ),
        life: 2.2 + Math.random() * 1.4,
      });
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.wallTime += dt;

    // Predict smooth obstacle time between server ticks
    if (this.roomPhase === 'racing') {
      const sinceTick = Math.min(0.2, (now - this.lastTickWall) / 1000);
      this.raceElapsed = this.lastTickRaceTime + sinceTick;
    } else if (this.roomPhase === 'lobby') {
      this.raceElapsed = this.wallTime;
    } else if (this.roomPhase === 'countdown') {
      this.raceElapsed = 0;
    }

    this.builtCourse?.update(this.raceElapsed, this.wallTime);

    // Animate 3D podium crown & festive confetti shower
    if (this.roomPhase === 'podium' && this.podiumGroup?.visible) {
      if (this.podiumCrown) {
        this.podiumCrown.rotation.y = this.wallTime * 1.5;
        this.podiumCrown.position.y = 5.2 + Math.sin(this.wallTime * 2.8) * 0.22;
      }
      this.podiumConfettiTimer -= dt;
      if (this.podiumConfettiTimer <= 0) {
        this.podiumConfettiTimer = 0.85;
        const p = this.podiumGroup.position;
        this.spawnConfettiBurst(p.x + (Math.random() - 0.5) * 6, p.y + 6.5, p.z + (Math.random() - 0.5) * 3, 18);
      }
    }

    // Smoothly interpolate all actors
    const posBlend = 1 - Math.exp(-16 * dt);
    const yawBlend = 1 - Math.exp(-14 * dt);

    for (const [id, actor] of this.actors.entries()) {
      if (this.roomPhase === 'podium') {
        const rankIdx = this.podiumTopIds.indexOf(id);
        if (rankIdx >= 0) {
          const slot = this.getPodiumSlotPos(rankIdx);
          actor.currPos.copy(slot);
          actor.rig.root.position.copy(slot);
          actor.rig.root.rotation.y = Math.PI + Math.sin(this.wallTime * 1.4 + rankIdx) * 0.16;
          actor.rig.nameSprite.visible = true;
          actor.rig.updateAnimation(dt, 0, 4, true, 1);
          continue;
        }
      }
      actor.currPos.lerp(actor.targetPos, posBlend);
      actor.currYaw = lerpAngle(actor.currYaw, actor.targetYaw, yawBlend);
      actor.rig.root.position.copy(actor.currPos);
      actor.rig.root.rotation.y = actor.currYaw;

      const horizSpeed = Math.hypot(actor.vx, actor.vz);
      const isGrounded = actor.state === 0 || actor.state === 4;
      actor.rig.updateAnimation(dt, horizSpeed, actor.state, isGrounded, actor.emote);
    }

    // Update confetti particles
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const p = this.confetti[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.confetti.splice(i, 1);
        continue;
      }
      p.vel.y -= 14 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;
    }

    // Update dynamic camera & shadow target
    this.updateCamera(dt);

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private updateCamera(dt: number): void {
    const camBlend = 1 - Math.exp(-6.5 * dt);
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.1);

    let focusActor: RemoteActor | undefined;
    if (this.roomPhase === 'racing' && this.localEliminated) {
      // Eliminated players actively follow spectated opponent (or first alive actor)
      if (this.spectatePlayerId && this.actors.has(this.spectatePlayerId)) {
        focusActor = this.actors.get(this.spectatePlayerId);
      } else {
        focusActor = this.actors.values().next().value;
      }
    } else if (this.localPlayerId && this.actors.has(this.localPlayerId)) {
      focusActor = this.actors.get(this.localPlayerId);
      // If qualified early, smoothly spectate selected opponent
      if (
        this.roomPhase === 'racing' &&
        focusActor &&
        focusActor.state === 4 &&
        this.spectatePlayerId &&
        this.actors.has(this.spectatePlayerId)
      ) {
        focusActor = this.actors.get(this.spectatePlayerId);
      }
    } else if (this.spectatePlayerId && this.actors.has(this.spectatePlayerId)) {
      focusActor = this.actors.get(this.spectatePlayerId);
    } else if (this.roomPhase === 'racing' && this.actors.size > 0) {
      focusActor = this.actors.values().next().value;
    }

    if (this.roomPhase === 'lobby' && this.actors.size === 0) {
      // Serene editorial view framing the bouclé lounge, pleated curtain, olive grove, and arena
      const angle = Math.sin(this.wallTime * 0.14) * 0.35 + 0.42;
      _camDesired.set(-25 + Math.sin(angle) * 24, 1.5, -24 + Math.cos(angle) * 25);
      _camLookTarget.set(-20, -6.2, -26);
    } else if (this.roomPhase === 'lobby' && focusActor) {
      // Orbit around starting grid crowd so user sees their bean + 15+ friends!
      const angle = this.wallTime * 0.22;
      _camDesired.set(
        focusActor.currPos.x + Math.sin(angle) * 14,
        focusActor.currPos.y + 7.5,
        focusActor.currPos.z + Math.cos(angle) * 15
      );
      _camLookTarget.set(0, 1.5, 4);
    } else if (this.roomPhase === 'podium' && this.podiumGroup) {
      // Centered hero framing showing all Top 3 champions cleanly above the bottom dock
      const p = this.podiumGroup.position;
      const sway = Math.sin(this.wallTime * 0.45) * 1.6;
      _camDesired.set(p.x + sway, p.y + 4.35, p.z + 11.8);
      _camLookTarget.set(p.x, p.y + 2.0, p.z);
    } else if (focusActor) {
      // Crisp Stumble Guys third-person chase camera looking toward the obstacle course (-Z)
      const dist = 12.2;
      const height = 6.9;
      _camDesired.set(
        focusActor.currPos.x + Math.sin(this.cameraYawOffset) * dist,
        focusActor.currPos.y + height,
        focusActor.currPos.z + Math.cos(this.cameraYawOffset) * dist
      );
      _camLookTarget.set(
        focusActor.currPos.x,
        focusActor.currPos.y + 1.4,
        focusActor.currPos.z - 4.0
      );

      // Subtle dynamic FOV kick on dive/sprint
      const speed = Math.hypot(focusActor.vx, focusActor.vz);
      const targetFov = focusActor.state === 2 ? 66 : 58 + Math.min(5, speed * 0.35);
      if (Math.abs(this.camera.fov - targetFov) > 0.1) {
        this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-8 * dt));
        this.camera.updateProjectionMatrix();
      }
    } else {
      // Generic sweeping race view
      _camDesired.set(16, 18, -32);
      _camLookTarget.set(0, 2, -62);
    }

    this.camera.position.lerp(_camDesired, camBlend);

    if (this.shakeIntensity > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
    }

    this.camera.lookAt(_camLookTarget);

    // Keep tight directional shadow frustum centered near camera target
    _tmpVec.copy(_camLookTarget);
    this.keyLight.target.position.copy(_tmpVec);
    this.keyLight.position.set(_tmpVec.x + 28, _tmpVec.y + 46, _tmpVec.z + 24);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResizeBound);
    this.builtCourse?.dispose();
    this.textures.dispose();
    this.actors.forEach((a) => a.rig.dispose());
    this.actors.clear();
    this.confettiGeo.dispose();
    this.confettiMats.forEach((m) => m.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
