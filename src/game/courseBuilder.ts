import * as THREE from 'three';
import {
  getBallStates,
  getBumperPos,
  getPendulumPose,
  getPlatformTransform,
  getPusherWallPos,
  getSweeperAngle,
  type CourseDef,
  type PlatformDef,
} from '../shared/course.ts';
import type { ProceduralTexturePack } from './textures.ts';
import { createSkyDomeTexture } from './textures.ts';
import { buildWinterScenery } from './winterScenery.ts';

export interface BuiltCourse {
  group: THREE.Group;
  skyMesh: THREE.Mesh;
  crownGroup: THREE.Group | null;
  boostTextures: THREE.CanvasTexture[];
  update: (raceTime: number, wallTime: number) => void;
  dispose: () => void;
}

interface DynamicPlatformEntry {
  def: PlatformDef;
  mesh: THREE.Group;
  spinnerDisc?: THREE.Mesh;
}

interface SweeperEntry {
  idx: number;
  pivot: THREE.Group;
}

interface PendulumEntry {
  idx: number;
  pivot: THREE.Group;
}

interface BumperEntry {
  idx: number;
  group: THREE.Group;
}

interface PusherEntry {
  idx: number;
  group: THREE.Group;
}

interface BallPoolEntry {
  spawnerIdx: number;
  meshes: THREE.Mesh[];
}

export function buildCourse3D(course: CourseDef, textures: ProceduralTexturePack): BuiltCourse {
  const group = new THREE.Group();
  const boostTextures: THREE.CanvasTexture[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableTex: THREE.Texture[] = [];

  // Sky gradient dome
  const skyTex = createSkyDomeTexture(course.skyTop, course.skyBottom);
  disposableTex.push(skyTex);
  const skyGeo = new THREE.SphereGeometry(420, 24, 16);
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false });
  disposableGeos.push(skyGeo);
  disposableMats.push(skyMat);
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.position.set(0, 0, -80);
  group.add(skyMesh);

  // Winter Alpine Cabin Forest Scenery (matching snowy lodge reference!)
  const winterScenery = buildWinterScenery(textures);
  group.add(winterScenery.group);

  // Platforms
  const dynamicPlatforms: DynamicPlatformEntry[] = [];
  const trimMat = new THREE.MeshStandardMaterial({
    map: textures.lightOak,
    color: '#c9a678',
    roughness: 0.72,
    metalness: 0.02,
  });
  disposableMats.push(trimMat);

  for (const pl of course.platforms) {
    const pg = new THREE.Group();
    pg.position.set(pl.x, pl.y, pl.z);

    let topMat: THREE.MeshStandardMaterial;
    if (pl.kind === 'boost') {
      const bTex = textures.boostArrow.clone();
      bTex.needsUpdate = true;
      bTex.repeat.set(Math.max(1, Math.round(pl.w / 6)), Math.max(1, Math.round(pl.d / 7)));
      boostTextures.push(bTex);
      disposableTex.push(bTex);
      topMat = new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.65, metalness: 0.02 });
    } else if (pl.kind === 'spinnerFloor') {
      const pTex = textures.carouselPie.clone();
      pTex.needsUpdate = true;
      disposableTex.push(pTex);
      topMat = new THREE.MeshStandardMaterial({ color: pl.color, map: pTex, roughness: 0.78, metalness: 0.0 });
    } else if (pl.kind === 'slope' || pl.kind === 'moving') {
      const oTex = textures.lightOak.clone();
      oTex.needsUpdate = true;
      oTex.repeat.set(Math.max(1, Math.round(pl.w / 5)), Math.max(1, Math.round(pl.d / 5)));
      disposableTex.push(oTex);
      topMat = new THREE.MeshStandardMaterial({ color: pl.color, map: oTex, roughness: 0.72, metalness: 0.0 });
    } else {
      const dTex = textures.deckTile.clone();
      dTex.needsUpdate = true;
      dTex.repeat.set(Math.max(1, Math.round(pl.w / 4)), Math.max(1, Math.round(pl.d / 4)));
      disposableTex.push(dTex);
      topMat = new THREE.MeshStandardMaterial({ color: pl.color, map: dTex, roughness: 0.84, metalness: 0.0 });
    }
    disposableMats.push(topMat);

    const boxGeo = new THREE.BoxGeometry(pl.w, pl.h, pl.d);
    disposableGeos.push(boxGeo);
    const body = new THREE.Mesh(boxGeo, topMat);
    body.receiveShadow = true;
    body.castShadow = true;
    if (pl.slopeX) {
      body.rotation.x = pl.slopeX;
    }
    pg.add(body);

    // Warm light-oak underside architectural plinth skirt
    const skirtGeo = new THREE.BoxGeometry(pl.w + 0.35, 0.36, pl.d + 0.35);
    disposableGeos.push(skirtGeo);
    const skirt = new THREE.Mesh(skirtGeo, trimMat);
    skirt.position.y = -pl.h * 0.5 + 0.08;
    if (pl.slopeX) {
      skirt.rotation.x = pl.slopeX;
      skirt.position.y = -pl.h * 0.38;
    }
    pg.add(skirt);

    // Muted architectural oak / pine side rails for readability
    if (pl.kind === 'slope' || pl.kind === 'start' || pl.kind === 'finish') {
      const railGeo = new THREE.BoxGeometry(0.45, 0.52, pl.d);
      const railMat = new THREE.MeshStandardMaterial({
        color: pl.kind === 'slope' ? '#b85c48' : '#3f5a4a',
        roughness: 0.72,
      });
      disposableGeos.push(railGeo);
      disposableMats.push(railMat);
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(railGeo, railMat);
        rail.position.set(side * (pl.w * 0.5 + 0.1), pl.h * 0.5 + 0.05, 0);
        if (pl.slopeX) rail.rotation.x = pl.slopeX;
        rail.castShadow = true;
        pg.add(rail);
      }
    }

    // Visual spinning carousel disc indicator
    let spinnerDisc: THREE.Mesh | undefined;
    if (pl.kind === 'spinnerFloor' && pl.spinSpeed) {
      const rad = Math.min(pl.w, pl.d) * 0.46;
      const dGeo = new THREE.CylinderGeometry(rad, rad, 0.14, 28);
      const dMat = new THREE.MeshStandardMaterial({
        color: pl.color,
        map: textures.carouselPie,
        roughness: 0.38,
      });
      disposableGeos.push(dGeo);
      disposableMats.push(dMat);
      spinnerDisc = new THREE.Mesh(dGeo, dMat);
      spinnerDisc.position.y = pl.h * 0.5 + 0.03;
      spinnerDisc.receiveShadow = true;
      pg.add(spinnerDisc);
    }

    group.add(pg);
    dynamicPlatforms.push({ def: pl, mesh: pg, spinnerDisc });
  }

  // Starting Line Tape
  const startLineGeo = new THREE.PlaneGeometry(22, 1.4);
  const startLineMat = new THREE.MeshBasicMaterial({ map: textures.checker });
  disposableGeos.push(startLineGeo);
  disposableMats.push(startLineMat);
  const startTape = new THREE.Mesh(startLineGeo, startLineMat);
  startTape.rotation.x = -Math.PI / 2;
  startTape.position.set(0, 0.84, course.spawnZ - 4.6);
  group.add(startTape);

  // Checkered Finish Archway (for non-crown race rounds) OR Golden Crown Summit
  let crownGroup: THREE.Group | null = null;
  if (course.hasCrown && course.crownPos) {
    crownGroup = new THREE.Group();
    crownGroup.position.set(course.crownPos.x, course.crownPos.y + 1.0, course.crownPos.z);

    const goldMat = new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#d97706',
      emissiveIntensity: 0.25,
      roughness: 0.18,
      metalness: 0.92,
    });
    const gemRed = new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.1, metalness: 0.3 });
    const gemBlue = new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.1, metalness: 0.3 });
    const haloMat = new THREE.MeshBasicMaterial({
      color: '#fef08a',
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    });
    disposableMats.push(goldMat, gemRed, gemBlue, haloMat);

    const baseBand = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.15, 0.85, 20), goldMat);
    crownGroup.add(baseBand);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.15, 8), goldMat);
      sp.position.set(Math.cos(a) * 1.05, 0.95, Math.sin(a) * 1.05);
      crownGroup.add(sp);
      const gm = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), i % 2 === 0 ? gemRed : gemBlue);
      gm.position.set(Math.cos(a) * 1.28, 0.0, Math.sin(a) * 1.28);
      crownGroup.add(gm);
    }
    const halo = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.12, 10, 32), haloMat);
    crownGroup.add(halo);
    group.add(crownGroup);

    // Golden pedestal ring beneath crown
    const pedRing = new THREE.Mesh(
      new THREE.CylinderGeometry(2.8, 3.3, 0.65, 24),
      new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.25, metalness: 0.75 })
    );
    pedRing.position.set(course.crownPos.x, course.finishY + 0.3, course.crownPos.z);
    group.add(pedRing);
  } else {
    // Festive Checkered Finish Archway
    const archGroup = new THREE.Group();
    archGroup.position.set(0, course.finishY, course.finishZ);

    const pillarGeo = new THREE.CylinderGeometry(0.6, 0.88, 9.5, 20);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: '#ebe4d6',
      map: textures.matteCeramic,
      roughness: 0.72,
    });
    const bannerGeo = new THREE.BoxGeometry(21, 2.2, 0.85);
    const bannerMat = new THREE.MeshStandardMaterial({ map: textures.checker, roughness: 0.78 });
    const tapeGeo = new THREE.PlaneGeometry(20, 2.2);
    const tapeMat = new THREE.MeshBasicMaterial({ map: textures.checker });
    disposableGeos.push(pillarGeo, bannerGeo, tapeGeo);
    disposableMats.push(pillarMat, bannerMat, tapeMat);

    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(pillarGeo, pillarMat);
      p.position.set(side * 10.2, 4.75, 0);
      p.castShadow = true;
      archGroup.add(p);
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(1.05, 16, 14),
        new THREE.MeshStandardMaterial({ color: '#c7974d', roughness: 0.42, metalness: 0.45 })
      );
      orb.position.set(side * 10.2, 9.9, 0);
      archGroup.add(orb);
    }
    const beam = new THREE.Mesh(bannerGeo, bannerMat);
    beam.position.set(0, 8.8, 0);
    beam.castShadow = true;
    archGroup.add(beam);

    const finishFloor = new THREE.Mesh(tapeGeo, tapeMat);
    finishFloor.rotation.x = -Math.PI / 2;
    finishFloor.position.set(0, 0.26, 0);
    archGroup.add(finishFloor);
    group.add(archGroup);
  }

  // Checkpoint pennant posts (light oak pole + moss olive flag)
  const cpPoleMat = new THREE.MeshStandardMaterial({ map: textures.lightOak, color: '#cfa97a', roughness: 0.68 });
  const cpFlagMat = new THREE.MeshStandardMaterial({ color: '#3f5a4a', roughness: 0.85, side: THREE.DoubleSide });
  disposableMats.push(cpPoleMat, cpFlagMat);
  for (let i = 1; i < course.checkpoints.length; i++) {
    const cp = course.checkpoints[i];
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 3.8, 10), cpPoleMat);
      pole.position.set(side * (cp.halfWidth + 0.6), cp.respawnY + 1.2, cp.z);
      group.add(pole);
      const flag = new THREE.Mesh(new THREE.ConeGeometry(0.72, 1.45, 4), cpFlagMat);
      flag.rotation.z = -side * Math.PI * 0.5;
      flag.position.set(side * (cp.halfWidth + 0.6 - 0.65), cp.respawnY + 2.6, cp.z);
      group.add(flag);
    }
  }

  // Sweepers (conical oak hub + plush bouclé-wrapped bars!)
  const sweepers: SweeperEntry[] = [];
  const hubMat = new THREE.MeshStandardMaterial({ map: textures.lightOak, color: '#be9565', roughness: 0.65, metalness: 0.05 });
  disposableMats.push(hubMat);
  course.sweepers.forEach((s, idx) => {
    const pivot = new THREE.Group();
    pivot.position.set(s.x, s.y, s.z);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.22, 2.2, 20), hubMat);
    hub.position.y = -0.3;
    hub.castShadow = true;
    pivot.add(hub);
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.82, 14, 12),
      new THREE.MeshStandardMaterial({ map: textures.matteCeramic, color: '#efe8da', roughness: 0.72 })
    );
    cap.position.y = 0.75;
    pivot.add(cap);

    const armMat = new THREE.MeshStandardMaterial({
      color: s.color,
      map: textures.boucleFabric,
      bumpMap: textures.boucleBump,
      bumpScale: 0.05,
      roughness: 0.9,
      metalness: 0.0,
    });
    disposableMats.push(armMat);

    for (let a = 0; a < s.arms; a++) {
      const theta = (a * Math.PI * 2) / s.arms;
      const bar = new THREE.Mesh(
        new THREE.CapsuleGeometry(s.barRadius, Math.max(0.5, s.radius - s.barRadius * 2), 6, 12),
        armMat
      );
      bar.rotation.z = Math.PI / 2;
      const holder = new THREE.Group();
      holder.rotation.y = -theta;
      bar.position.x = s.radius * 0.5;
      bar.castShadow = true;
      holder.add(bar);
      pivot.add(holder);
    }

    group.add(pivot);
    sweepers.push({ idx, pivot });
  });

  // Pendulum Hammers (oak gantry + soft bouclé-cushioned swinging cylinder)
  const pendulums: PendulumEntry[] = [];
  const gantryMat = new THREE.MeshStandardMaterial({ map: textures.lightOak, color: '#b99364', roughness: 0.72, metalness: 0.02 });
  disposableMats.push(gantryMat);
  course.pendulums.forEach((h, idx) => {
    // Overhead beam arch
    const beam = new THREE.Mesh(new THREE.BoxGeometry(16.5, 0.85, 0.85), gantryMat);
    beam.position.set(h.pivotX, h.pivotY + 0.35, h.pivotZ);
    group.add(beam);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 11.5, 12), gantryMat);
      leg.position.set(h.pivotX + side * 7.8, h.pivotY - 5.2, h.pivotZ);
      group.add(leg);
    }

    const pivot = new THREE.Group();
    pivot.position.set(h.pivotX, h.pivotY, h.pivotZ);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, h.length, 10), gantryMat);
    rod.position.y = -h.length * 0.5;
    pivot.add(rod);

    const headMat = new THREE.MeshStandardMaterial({
      color: h.color,
      map: textures.boucleFabric,
      bumpMap: textures.boucleBump,
      bumpScale: 0.06,
      roughness: 0.9,
      metalness: 0.0,
    });
    disposableMats.push(headMat);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(h.headRadius, h.headRadius, h.headRadius * 2.1, 20), headMat);
    head.rotation.x = Math.PI / 2;
    head.position.y = -h.length;
    head.castShadow = true;
    pivot.add(head);

    group.add(pivot);
    pendulums.push({ idx, pivot });
  });

  // Bouncy Bouclé Cushion Bumpers
  const bumpers: BumperEntry[] = [];
  course.bumpers.forEach((b, idx) => {
    const bg = new THREE.Group();
    bg.position.set(b.x, b.y, b.z);
    const baseMat = new THREE.MeshStandardMaterial({
      color: b.color,
      map: textures.boucleFabric,
      bumpMap: textures.boucleBump,
      bumpScale: 0.06,
      roughness: 0.92,
      metalness: 0.0,
    });
    const ringMat = new THREE.MeshStandardMaterial({
      map: textures.lightOak,
      color: '#cfa87a',
      roughness: 0.68,
    });
    disposableMats.push(baseMat, ringMat);
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(b.radius * 0.94, b.radius, b.height, 20), baseMat);
    cyl.castShadow = true;
    bg.add(cyl);
    const topRing = new THREE.Mesh(new THREE.TorusGeometry(b.radius * 0.88, 0.22, 10, 22), ringMat);
    topRing.rotation.x = Math.PI / 2;
    topRing.position.y = b.height * 0.45;
    bg.add(topRing);
    const botRing = new THREE.Mesh(new THREE.TorusGeometry(b.radius * 0.96, 0.2, 10, 22), ringMat);
    botRing.rotation.x = Math.PI / 2;
    botRing.position.y = -b.height * 0.25;
    bg.add(botRing);
    group.add(bg);
    bumpers.push({ idx, group: bg });
  });

  // Pusher Walls (woven stripe matte blocks)
  const pushers: PusherEntry[] = [];
  course.pusherWalls.forEach((w, idx) => {
    const wg = new THREE.Group();
    wg.position.set(w.x, w.y, w.z);
    const mat = new THREE.MeshStandardMaterial({
      color: w.color,
      map: textures.hazardStripe,
      roughness: 0.82,
      metalness: 0.0,
    });
    disposableMats.push(mat);
    const block = new THREE.Mesh(new THREE.BoxGeometry(w.w, w.h, w.d), mat);
    block.castShadow = true;
    block.receiveShadow = true;
    wg.add(block);
    group.add(wg);
    pushers.push({ idx, group: wg });
  });

  // Ball Spawner Pools (matte felted bouclé spheres)
  const ballPools: BallPoolEntry[] = [];
  const ballSphereGeo = new THREE.SphereGeometry(1, 20, 14);
  disposableGeos.push(ballSphereGeo);
  course.ballSpawners.forEach((sp, spawnerIdx) => {
    const mat = new THREE.MeshStandardMaterial({
      color: sp.color,
      map: textures.boucleFabric,
      bumpMap: textures.boucleBump,
      bumpScale: 0.05,
      roughness: 0.9,
      metalness: 0.0,
    });
    disposableMats.push(mat);
    const poolSize = 8;
    const meshes: THREE.Mesh[] = [];
    for (let i = 0; i < poolSize; i++) {
      const m = new THREE.Mesh(ballSphereGeo, mat);
      m.scale.setScalar(sp.radius);
      m.visible = false;
      m.castShadow = true;
      group.add(m);
      meshes.push(m);
    }
    ballPools.push({ spawnerIdx, meshes });
  });

  return {
    group,
    skyMesh,
    crownGroup,
    boostTextures,
    update(raceTime: number, wallTime: number) {
      // Animate falling snow & rising chimney smoke
      winterScenery.update(wallTime);
      for (const bTex of boostTextures) {
        bTex.offset.y = -(wallTime * 1.1) % 1;
      }
      if (crownGroup) {
        crownGroup.rotation.y = wallTime * 1.45;
        crownGroup.position.y = (course.crownPos?.y ?? 12) + 1.0 + Math.sin(wallTime * 2.6) * 0.35;
      }

      // Dynamic platforms
      for (const entry of dynamicPlatforms) {
        const tr = getPlatformTransform(entry.def, raceTime);
        entry.mesh.position.set(tr.x, tr.y, tr.z);
        entry.mesh.visible = tr.visible;
        if (entry.spinnerDisc) {
          entry.spinnerDisc.rotation.y = tr.spinAngle;
        }
      }

      // Sweepers (note: physics uses angle in XZ where theta=0 is +X, cos=+X, sin=+Z -> Y rotation = -angle)
      for (const sw of sweepers) {
        const def = course.sweepers[sw.idx];
        sw.pivot.rotation.y = -getSweeperAngle(def, raceTime);
      }

      // Pendulums
      for (const pd of pendulums) {
        const def = course.pendulums[pd.idx];
        const pose = getPendulumPose(def, raceTime);
        pd.pivot.rotation.z = pose.angle;
      }

      // Bumpers
      for (const bm of bumpers) {
        const def = course.bumpers[bm.idx];
        const pos = getBumperPos(def, raceTime);
        bm.group.position.set(pos.x, pos.y, pos.z);
      }

      // Pusher walls
      for (const pw of pushers) {
        const def = course.pusherWalls[pw.idx];
        const { x } = getPusherWallPos(def, raceTime);
        pw.group.position.x = x;
      }

      // Rolling balls
      for (const pool of ballPools) {
        const sp = course.ballSpawners[pool.spawnerIdx];
        const active = getBallStates(sp, raceTime);
        for (let i = 0; i < pool.meshes.length; i++) {
          const m = pool.meshes[i];
          const b = active[i];
          if (b) {
            m.visible = true;
            m.position.set(b.x, b.y, b.z);
            m.rotation.x = b.rotX;
          } else {
            m.visible = false;
          }
        }
      }
    },
    dispose() {
      winterScenery.dispose();
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTex.forEach((t) => t.dispose());
    },
  };
}
