import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures.ts';

export interface WinterScenery {
  group: THREE.Group;
  update: (wallTime: number) => void;
  dispose: () => void;
}

// Deterministic pseudo-random helper so layout is consistent every load
function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// Lightweight geometry merger for static instanced parts (avoids attribute mismatch issues)
function mergeSimpleGeos(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const p of parts) {
    totalVerts += p.attributes.position.count;
    totalIdx += p.index ? p.index.count : p.attributes.position.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const idx = new Uint32Array(totalIdx);

  let vOffset = 0;
  let iOffset = 0;

  for (const p of parts) {
    const pa = p.attributes.position;
    if (!p.attributes.normal) p.computeVertexNormals();
    const na = p.attributes.normal;
    const ua = p.attributes.uv;
    const count = pa.count;

    for (let i = 0; i < count; i++) {
      pos[(vOffset + i) * 3] = pa.getX(i);
      pos[(vOffset + i) * 3 + 1] = pa.getY(i);
      pos[(vOffset + i) * 3 + 2] = pa.getZ(i);

      norm[(vOffset + i) * 3] = na.getX(i);
      norm[(vOffset + i) * 3 + 1] = na.getY(i);
      norm[(vOffset + i) * 3 + 2] = na.getZ(i);

      if (ua) {
        uv[(vOffset + i) * 2] = ua.getX(i);
        uv[(vOffset + i) * 2 + 1] = ua.getY(i);
      }
    }

    if (p.index) {
      for (let i = 0; i < p.index.count; i++) {
        idx[iOffset + i] = p.index.getX(i) + vOffset;
      }
      iOffset += p.index.count;
    } else {
      for (let i = 0; i < count; i++) {
        idx[iOffset + i] = vOffset + i;
      }
      iOffset += count;
    }

    vOffset += count;
    p.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  return merged;
}

// Helper to create a curved tapered branch segment between two points
function makeBranchGeo(
  from: THREE.Vector3,
  to: THREE.Vector3,
  rBottom: number,
  rTop: number,
  radialSegs = 6
): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(to, from);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(rTop, rBottom, len, radialSegs, 1);
  geo.translate(0, len * 0.5, 0);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.clone().normalize()
  );
  geo.applyQuaternion(quat);
  geo.translate(from.x, from.y, from.z);
  return geo;
}

// Builds the graceful organic multi-branched olive/eucalyptus tree geometry + airy leaf sprig cards
function createOliveTreeGeometries(): {
  trunkGeo: THREE.BufferGeometry;
  foliageGeo: THREE.BufferGeometry;
} {
  const woodParts: THREE.BufferGeometry[] = [];
  const leafParts: THREE.BufferGeometry[] = [];

  // Slightly sinuous main trunk rising from base
  const p0 = new THREE.Vector3(0, 0, 0);
  const p1 = new THREE.Vector3(0.28, 3.2, 0.12);
  const p2 = new THREE.Vector3(-0.18, 6.2, -0.2);
  woodParts.push(makeBranchGeo(p0, p1, 0.42, 0.3, 8));
  woodParts.push(makeBranchGeo(p1, p2, 0.3, 0.19, 7));

  // Primary arching boughs fanning outward cleanly
  const boughDefs: Array<{ start: THREE.Vector3; mid: THREE.Vector3; end: THREE.Vector3; r: number }> = [
    { start: new THREE.Vector3(0.18, 4.4, 0.05), mid: new THREE.Vector3(-1.8, 6.8, 1.35), end: new THREE.Vector3(-3.3, 8.9, 2.1), r: 0.18 },
    { start: new THREE.Vector3(0.05, 5.1, -0.08), mid: new THREE.Vector3(2.05, 7.3, 0.9), end: new THREE.Vector3(3.6, 9.6, 1.5), r: 0.17 },
    { start: new THREE.Vector3(-0.1, 5.5, -0.15), mid: new THREE.Vector3(0.85, 7.9, -2.1), end: new THREE.Vector3(1.5, 10.3, -3.35), r: 0.16 },
    { start: new THREE.Vector3(-0.12, 5.2, -0.18), mid: new THREE.Vector3(-1.7, 7.5, -1.75), end: new THREE.Vector3(-2.9, 9.8, -2.65), r: 0.16 },
    { start: p2, mid: new THREE.Vector3(-0.35, 8.8, 0.45), end: new THREE.Vector3(0.15, 11.4, -0.1), r: 0.15 },
  ];

  const sprigTips: Array<{ pos: THREE.Vector3; dir: THREE.Vector3; scale: number }> = [];

  boughDefs.forEach((b, i) => {
    woodParts.push(makeBranchGeo(b.start, b.mid, b.r, b.r * 0.65, 6));
    woodParts.push(makeBranchGeo(b.mid, b.end, b.r * 0.65, b.r * 0.34, 5));

    // Add 1 slender secondary twig off each midpoint for authentic airy asymmetry
    const sideAngle = i * 1.45 + 0.6;
    const twigEnd = b.mid
      .clone()
      .add(new THREE.Vector3(Math.cos(sideAngle) * 1.9, 1.65, Math.sin(sideAngle) * 1.9));
    woodParts.push(makeBranchGeo(b.mid, twigEnd, b.r * 0.5, 0.04, 5));

    sprigTips.push({ pos: b.end, dir: b.end.clone().sub(b.mid).normalize(), scale: 3.8 });
    sprigTips.push({ pos: twigEnd, dir: twigEnd.clone().sub(b.mid).normalize(), scale: 3.2 });
    sprigTips.push({
      pos: b.mid.clone().lerp(b.end, 0.45).add(new THREE.Vector3(0, 0.4, 0)),
      dir: new THREE.Vector3(Math.cos(sideAngle + 1.2) * 0.5, 0.85, Math.sin(sideAngle + 1.2) * 0.5).normalize(),
      scale: 2.9,
    });
  });

  // Mount crossed, softly fanned botanical leaf sprig planes at each branch tip
  const up = new THREE.Vector3(0, 1, 0);
  sprigTips.forEach((tip, idx) => {
    const blades = 3;
    for (let k = 0; k < blades; k++) {
      const plane = new THREE.PlaneGeometry(tip.scale * 0.92, tip.scale * 1.05);
      // Anchor pivot at stem base
      plane.translate(0, tip.scale * 0.46, 0);
      plane.rotateY((k * Math.PI) / blades + idx * 0.55);
      plane.rotateX(0.18 + (k % 2) * 0.22);
      const q = new THREE.Quaternion().setFromUnitVectors(up, tip.dir.clone().lerp(up, 0.45).normalize());
      plane.applyQuaternion(q);
      plane.translate(tip.pos.x, tip.pos.y - 0.35, tip.pos.z);
      leafParts.push(plane);
    }
  });

  return {
    trunkGeo: mergeSimpleGeos(woodParts),
    foliageGeo: mergeSimpleGeos(leafParts),
  };
}

// Sculptural matte stoneware ceramic vase / planter (LatheGeometry echoing the photo's vase!)
function createCeramicVaseGeo(scale = 1): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.46 * scale, 0),
    new THREE.Vector2(0.68 * scale, 0.28 * scale),
    new THREE.Vector2(0.76 * scale, 0.68 * scale),
    new THREE.Vector2(0.6 * scale, 1.18 * scale),
    new THREE.Vector2(0.32 * scale, 1.56 * scale),
    new THREE.Vector2(0.26 * scale, 1.82 * scale),
    new THREE.Vector2(0.29 * scale, 1.88 * scale),
    new THREE.Vector2(0.22 * scale, 1.88 * scale),
  ];
  return new THREE.LatheGeometry(pts, 20);
}

// Builds one oversized chunky bouclé armchair directly matching the user's reference photo!
function buildBoucleArmchair(
  mat: THREE.MeshStandardMaterial,
  geos: THREE.BufferGeometry[],
  scale = 1
): THREE.Group {
  const chair = new THREE.Group();

  // Four chunky rounded cylindrical/capsule leg-arm supports
  const armLegGeo = new THREE.CapsuleGeometry(0.44, 1.38, 10, 16);
  geos.push(armLegGeo);
  for (const sx of [-1, 1]) {
    const frontLeg = new THREE.Mesh(armLegGeo, mat);
    frontLeg.position.set(sx * 1.12, 1.12, 0.56);
    frontLeg.castShadow = true;
    frontLeg.receiveShadow = true;
    chair.add(frontLeg);

    const backLeg = new THREE.Mesh(armLegGeo, mat);
    backLeg.position.set(sx * 1.06, 1.16, -0.58);
    backLeg.scale.set(0.95, 1.04, 0.95);
    backLeg.castShadow = true;
    backLeg.receiveShadow = true;
    chair.add(backLeg);
  }

  // Deep bulbous plush seat cushion
  const seatGeo = new THREE.CapsuleGeometry(0.72, 1.05, 10, 18);
  geos.push(seatGeo);
  const seat = new THREE.Mesh(seatGeo, mat);
  seat.rotation.z = Math.PI / 2;
  seat.scale.set(1.0, 1.0, 1.28);
  seat.position.set(0, 0.98, 0.08);
  seat.castShadow = true;
  seat.receiveShadow = true;
  chair.add(seat);

  // Curved wrap-around cushioned backrest hugging above the armrests
  const backGeo = new THREE.TorusGeometry(1.12, 0.42, 12, 28, Math.PI * 1.08);
  geos.push(backGeo);
  const backrest = new THREE.Mesh(backGeo, mat);
  backrest.rotation.x = Math.PI / 2;
  backrest.rotation.z = Math.PI * 0.96;
  backrest.scale.set(1.04, 0.88, 1.24);
  backrest.position.set(0, 1.98, -0.05);
  backrest.castShadow = true;
  backrest.receiveShadow = true;
  chair.add(backrest);

  // Rounded end-caps on backrest wrap
  const capGeo = new THREE.SphereGeometry(0.45, 12, 10);
  geos.push(capGeo);
  for (const sx of [-1, 1]) {
    const cap = new THREE.Mesh(capGeo, mat);
    cap.position.set(sx * 1.12, 1.98, 0.22);
    cap.castShadow = true;
    chair.add(cap);
  }

  chair.scale.setScalar(scale);
  return chair;
}

// Builds the minimalist conical oak pedestal table + ceramic vase & olive sprigs from the reference photo!
function buildOakTableVignette(
  oakMat: THREE.MeshStandardMaterial,
  ceramicMat: THREE.MeshStandardMaterial,
  leafMat: THREE.MeshStandardMaterial,
  geos: THREE.BufferGeometry[],
  scale = 1
): THREE.Group {
  const g = new THREE.Group();

  // Conical tapered oak pedestal base
  const pedGeo = new THREE.CylinderGeometry(0.28, 0.68, 2.05, 24);
  const topGeo = new THREE.CylinderGeometry(1.22, 1.18, 0.14, 28);
  geos.push(pedGeo, topGeo);
  const ped = new THREE.Mesh(pedGeo, oakMat);
  ped.position.y = 1.025;
  ped.castShadow = true;
  ped.receiveShadow = true;
  g.add(ped);

  const tabletop = new THREE.Mesh(topGeo, oakMat);
  tabletop.position.y = 2.08;
  tabletop.castShadow = true;
  tabletop.receiveShadow = true;
  g.add(tabletop);

  // Matte off-white ceramic vase + fanning olive sprigs
  const vaseGeo = createCeramicVaseGeo(0.56);
  geos.push(vaseGeo);
  const vase = new THREE.Mesh(vaseGeo, ceramicMat);
  vase.position.set(0.28, 2.15, -0.1);
  vase.castShadow = true;
  g.add(vase);

  const sprigGeo = new THREE.PlaneGeometry(1.65, 2.15);
  sprigGeo.translate(0, 1.02, 0);
  geos.push(sprigGeo);
  const sprigAngles = [
    { ry: 0.2, rx: 0.14, rz: -0.26, s: 1.05 },
    { ry: 1.4, rx: -0.16, rz: 0.2, s: 0.96 },
    { ry: -0.8, rx: 0.18, rz: 0.34, s: 0.92 },
    { ry: 2.3, rx: 0.08, rz: -0.14, s: 1.12 },
  ];
  for (const sa of sprigAngles) {
    const sp = new THREE.Mesh(sprigGeo, leafMat);
    sp.position.set(0.28, 3.0, -0.1);
    sp.rotation.set(sa.rx, sa.ry, sa.rz);
    sp.scale.setScalar(sa.s);
    g.add(sp);
  }

  // Shallow matching matte ceramic bowl beside the vase
  const bowlPts = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.18, 0),
    new THREE.Vector2(0.36, 0.12),
    new THREE.Vector2(0.41, 0.28),
    new THREE.Vector2(0.36, 0.28),
    new THREE.Vector2(0.28, 0.12),
  ];
  const bowlGeo = new THREE.LatheGeometry(bowlPts, 20);
  geos.push(bowlGeo);
  const bowl = new THREE.Mesh(bowlGeo, ceramicMat);
  bowl.position.set(-0.42, 2.15, 0.22);
  bowl.castShadow = true;
  g.add(bowl);

  g.scale.setScalar(scale);
  return g;
}

// Builds a minimalist lounge terrace with pleated warm linen curtain + bouclé armchairs + oak table
function buildLoungeSanctuary(
  textures: ProceduralTexturePack,
  leafMat: THREE.MeshStandardMaterial,
  mats: THREE.Material[],
  geos: THREE.BufferGeometry[],
  scale = 1,
  withCurtain = true
): THREE.Group {
  const lounge = new THREE.Group();

  const oakMat = new THREE.MeshStandardMaterial({
    map: textures.lightOak,
    color: '#d8b98e',
    roughness: 0.68,
    metalness: 0.02,
  });
  const creamBoucleMat = new THREE.MeshStandardMaterial({
    map: textures.boucleFabric,
    bumpMap: textures.boucleBump,
    bumpScale: 0.08,
    color: '#e5ddd0',
    roughness: 0.94,
    metalness: 0.0,
  });
  const mossBoucleMat = new THREE.MeshStandardMaterial({
    map: textures.boucleFabric,
    bumpMap: textures.boucleBump,
    bumpScale: 0.08,
    color: '#536034',
    roughness: 0.95,
    metalness: 0.0,
  });
  const ceramicMat = new THREE.MeshStandardMaterial({
    map: textures.matteCeramic,
    color: '#f0e9dc',
    roughness: 0.72,
    metalness: 0.0,
  });
  const rugMat = new THREE.MeshStandardMaterial({
    map: textures.wovenLinen,
    color: '#e4dbd0',
    roughness: 0.96,
    metalness: 0.0,
  });
  mats.push(oakMat, creamBoucleMat, mossBoucleMat, ceramicMat, rugMat);

  // Soft wide low travertine/oak lounge plinth + woven rug
  const deckGeo = new THREE.CylinderGeometry(8.6, 8.9, 0.55, 36);
  const rugGeo = new THREE.CylinderGeometry(7.2, 7.2, 0.12, 36);
  geos.push(deckGeo, rugGeo);
  const deck = new THREE.Mesh(deckGeo, oakMat);
  deck.position.y = 0.27;
  deck.receiveShadow = true;
  deck.castShadow = true;
  lounge.add(deck);

  const rug = new THREE.Mesh(rugGeo, rugMat);
  rug.position.y = 0.58;
  rug.receiveShadow = true;
  lounge.add(rug);

  // Draped warm pleated linen curtain backdrop framing the chairs (iconic reference detail!)
  if (withCurtain) {
    const curMat = new THREE.MeshStandardMaterial({
      map: textures.pleatedCurtain,
      color: '#eee7da',
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    mats.push(curMat);
    const curGeo = new THREE.CylinderGeometry(7.6, 7.6, 8.2, 32, 1, true, Math.PI * 0.58, Math.PI * 0.84);
    geos.push(curGeo);
    const curtain = new THREE.Mesh(curGeo, curMat);
    curtain.position.y = 4.65;
    curtain.receiveShadow = true;
    curtain.castShadow = true;
    lounge.add(curtain);

    // Delicate oak top curtain rail arc
    const railGeo = new THREE.TorusGeometry(7.62, 0.12, 8, 36, Math.PI * 0.86);
    geos.push(railGeo);
    const rail = new THREE.Mesh(railGeo, oakMat);
    rail.rotation.x = Math.PI / 2;
    rail.rotation.z = Math.PI * 0.07;
    rail.position.y = 8.75;
    lounge.add(rail);
  }

  // Left Cream Oatmeal Bouclé Armchair + Right Deep Olive Moss Bouclé Armchair
  const leftChair = buildBoucleArmchair(creamBoucleMat, geos, 1.38);
  leftChair.position.set(-3.15, 0.62, 0.55);
  leftChair.rotation.y = 0.34;
  lounge.add(leftChair);

  const rightChair = buildBoucleArmchair(mossBoucleMat, geos, 1.38);
  rightChair.position.set(3.15, 0.62, 0.55);
  rightChair.rotation.y = -0.34;
  lounge.add(rightChair);

  // Center conical oak side table with matte ceramic vase & olive sprigs
  const tableSet = buildOakTableVignette(oakMat, ceramicMat, leafMat, geos, 1.42);
  tableSet.position.set(0, 0.62, 0.15);
  lounge.add(tableSet);

  lounge.scale.setScalar(scale);
  return lounge;
}

export function buildWinterScenery(textures: ProceduralTexturePack): WinterScenery {
  const group = new THREE.Group();
  const mats: THREE.Material[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const rand = seededRand(4207);

  // Shared botanical olive leaf alpha-cutout material (zero alpha-blending overdraw!)
  const oliveLeafMat = new THREE.MeshStandardMaterial({
    map: textures.oliveLeaf,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.0,
  });
  const woodBarkMat = new THREE.MeshStandardMaterial({
    color: '#5a4a3a',
    roughness: 0.9,
    metalness: 0.0,
  });
  mats.push(oliveLeafMat, woodBarkMat);

  // 1. Expansive soft woven oatmeal ground terrain fading into warm studio mist
  const groundY = -11.4;
  const groundGeo = new THREE.PlaneGeometry(520, 560, 48, 48);
  groundGeo.rotateX(-Math.PI / 2);
  const posAttr = groundGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const distFromCenter = Math.abs(x);
    const hill = distFromCenter > 32 ? Math.min(18, (distFromCenter - 32) * 0.11) : 0;
    const ripple = Math.sin(x * 0.04) * 0.95 + Math.cos(z * 0.036) * 0.95;
    posAttr.setY(i, hill + ripple * 0.45);
  }
  groundGeo.computeVertexNormals();
  geos.push(groundGeo);

  const groundMat = new THREE.MeshStandardMaterial({
    map: textures.wovenLinen,
    color: '#e3dbcd',
    roughness: 0.96,
    metalness: 0.0,
  });
  mats.push(groundMat);
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.position.set(0, groundY, -88);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // 2. Hero Minimalist Bouclé & Olive Lounge Sanctuary (framing the landing camera!)
  const heroLounge = buildLoungeSanctuary(textures, oliveLeafMat, mats, geos, 1.38, true);
  heroLounge.position.set(-25, groundY + 0.15, -24);
  heroLounge.rotation.y = 0.62;
  group.add(heroLounge);

  // Secondary open sanctuary overlooking the mid/back stretch on the right side
  const eastLounge = buildLoungeSanctuary(textures, oliveLeafMat, mats, geos, 1.18, true);
  eastLounge.position.set(30, groundY + 0.2, -96);
  eastLounge.rotation.y = -0.82;
  group.add(eastLounge);

  // Hero calm stone courtyard pond + light oak viewing deck
  const pondGroup = new THREE.Group();
  pondGroup.position.set(27, groundY + 0.38, -22);
  pondGroup.rotation.y = -0.35;

  const pondGeo = new THREE.CircleGeometry(10.8, 32);
  pondGeo.rotateX(-Math.PI / 2);
  pondGeo.scale(1.18, 1, 0.78);
  geos.push(pondGeo);
  const pondMat = new THREE.MeshPhysicalMaterial({
    color: '#4f5d52',
    roughness: 0.14,
    metalness: 0.15,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
  });
  mats.push(pondMat);
  const pond = new THREE.Mesh(pondGeo, pondMat);
  pond.receiveShadow = true;
  pondGroup.add(pond);

  // Minimalist light-oak pier extending into the calm olive pond
  const pierMat = new THREE.MeshStandardMaterial({ map: textures.lightOak, color: '#d7b98f', roughness: 0.7 });
  mats.push(pierMat);
  const dock = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.32, 6.2), pierMat);
  dock.position.set(-8.2, 0.24, -2.4);
  dock.rotation.y = 0.42;
  dock.castShadow = true;
  dock.receiveShadow = true;
  pondGroup.add(dock);

  // Smooth rounded travertine pebbles ringing pond shoreline
  const pebbleGeo = new THREE.SphereGeometry(0.95, 12, 10);
  const pebbleMat = new THREE.MeshStandardMaterial({ color: '#d6cdc0', roughness: 0.88 });
  geos.push(pebbleGeo);
  mats.push(pebbleMat);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const rx = Math.cos(a) * (12.4 + (i % 3) * 0.55);
    const rz = Math.sin(a) * (8.4 + (i % 2) * 0.45);
    const pebble = new THREE.Mesh(pebbleGeo, pebbleMat);
    pebble.position.set(rx, 0.12, rz);
    pebble.scale.set(0.9 + (i % 3) * 0.38, 0.34 + (i % 2) * 0.16, 0.78 + (i % 4) * 0.22);
    pebble.rotation.y = rand() * Math.PI;
    pebble.receiveShadow = true;
    pondGroup.add(pebble);
  }
  group.add(pondGroup);

  // 3. Minimalist Matte-Black & Warm Paper-Globe Garden Bollards
  const postMat = new THREE.MeshStandardMaterial({ color: '#2b2d2a', roughness: 0.55, metalness: 0.35 });
  const globeMat = new THREE.MeshStandardMaterial({
    color: '#fff6e0',
    emissive: '#f4c77b',
    emissiveIntensity: 0.6,
    roughness: 0.4,
  });
  mats.push(postMat, globeMat);
  const lampCoords: Array<[number, number]> = [
    [-19, -8], [-17, -40], [18, -8], [18, -42],
    [-18, -82], [19, -82], [-19, -132], [19, -132],
    [-20, -172], [20, -172],
  ];
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 5.4, 10);
  const globeGeo = new THREE.SphereGeometry(0.46, 14, 12);
  geos.push(poleGeo, globeGeo);
  for (const [lx, lz] of lampCoords) {
    const lg = new THREE.Group();
    lg.position.set(lx, groundY + 0.1, lz);
    const pole = new THREE.Mesh(poleGeo, postMat);
    pole.position.y = 2.7;
    pole.castShadow = true;
    lg.add(pole);
    const globe = new THREE.Mesh(globeGeo, globeMat);
    globe.position.y = 5.65;
    lg.add(globe);
    group.add(lg);
  }

  // 4. Airy Sculptural Olive / Eucalyptus Grove (ONLY 2 InstancedMesh draw calls!)
  const { trunkGeo, foliageGeo } = createOliveTreeGeometries();
  geos.push(trunkGeo, foliageGeo);

  const treePositions: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
  const totalTrees = 128;
  let attempts = 0;
  while (treePositions.length < totalTrees && attempts < 1400) {
    attempts++;
    const x = (rand() - 0.5) * 255;
    const z = 54 - rand() * 275;
    // Leave clean corridor for the obstacle course itself
    if (Math.abs(x) < 18.8 && z < 26 && z > -204) continue;
    // Clearings around hero lounge, east lounge, and calm pond
    if (Math.hypot(x - -25, z - -24) < 14.5) continue;
    if (Math.hypot(x - 30, z - -96) < 13.5) continue;
    if (Math.hypot(x - 27, z - -22) < 14.5) continue;

    const dist = Math.abs(x);
    const hill = dist > 32 ? Math.min(18, (dist - 32) * 0.11) : 0;
    const ripple = Math.sin(x * 0.04) * 0.95 + Math.cos(z * 0.036) * 0.95;
    const y = groundY + hill + ripple * 0.45 - 0.2;
    const s = 0.85 + rand() * 0.95;
    treePositions.push({ x, y, z, s, rot: rand() * Math.PI * 2 });
  }

  const n = treePositions.length;
  const trunks = new THREE.InstancedMesh(trunkGeo, woodBarkMat, n);
  const foliage = new THREE.InstancedMesh(foliageGeo, oliveLeafMat, n);

  const dummy = new THREE.Object3D();
  const leafTint = new THREE.Color();

  treePositions.forEach((tp, i) => {
    dummy.position.set(tp.x, tp.y, tp.z);
    dummy.rotation.set((rand() - 0.5) * 0.06, tp.rot, (rand() - 0.5) * 0.06);
    dummy.scale.set(tp.s, tp.s * (0.92 + rand() * 0.22), tp.s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    foliage.setMatrixAt(i, dummy.matrix);

    // Subtle olive/sage botanical color variation across the grove
    leafTint.setHSL(0.22 + (rand() - 0.5) * 0.05, 0.24 + rand() * 0.14, 0.48 + rand() * 0.18);
    foliage.setColorAt(i, leafTint);
  });

  trunks.instanceMatrix.needsUpdate = true;
  foliage.instanceMatrix.needsUpdate = true;
  if (foliage.instanceColor) foliage.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  foliage.computeBoundingSphere();
  group.add(trunks);
  group.add(foliage);

  // 5. Matte Off-White Ceramic Urn Planters with delicate olive sprigs bordering the approach
  const urnGeo = createCeramicVaseGeo(1.05);
  const urnSprigGeo = new THREE.PlaneGeometry(2.4, 3.2);
  urnSprigGeo.translate(0, 1.5, 0);
  const urnMat = new THREE.MeshStandardMaterial({
    map: textures.matteCeramic,
    color: '#efe8da',
    roughness: 0.72,
  });
  geos.push(urnGeo, urnSprigGeo);
  mats.push(urnMat);

  const urnSpots: Array<[number, number]> = [
    [-16.5, 6], [16.5, 6], [-16.5, -18], [16.5, -18],
    [-16.5, -56], [16.5, -56], [-16.5, -98], [16.5, -98],
  ];
  for (const [ux, uz] of urnSpots) {
    const ug = new THREE.Group();
    ug.position.set(ux, groundY + 0.1, uz);
    const urn = new THREE.Mesh(urnGeo, urnMat);
    urn.scale.setScalar(1.35);
    urn.castShadow = true;
    urn.receiveShadow = true;
    ug.add(urn);
    for (let k = 0; k < 4; k++) {
      const sp = new THREE.Mesh(urnSprigGeo, oliveLeafMat);
      sp.position.y = 2.4;
      sp.rotation.set(0.18, (k * Math.PI) / 2 + 0.3, (k % 2 === 0 ? -1 : 1) * 0.22);
      sp.scale.setScalar(1.15);
      ug.add(sp);
    }
    group.add(ug);
  }

  // 6. Soft Sunlit Floating Dust / Pollen Motes drifting gently in daylight
  const moteCount = 320;
  const motePositions = new Float32Array(moteCount * 3);
  const motePhases = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    motePositions[i * 3] = (rand() - 0.5) * 120;
    motePositions[i * 3 + 1] = -8 + rand() * 38;
    motePositions[i * 3 + 2] = 28 - rand() * 210;
    motePhases[i] = rand() * Math.PI * 2;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  geos.push(moteGeo);
  const moteMat = new THREE.PointsMaterial({
    map: textures.pollenMote,
    color: '#fff6de',
    size: 0.72,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  mats.push(moteMat);
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.frustumCulled = false;
  group.add(motes);

  let lastT = 0;
  return {
    group,
    update(wallTime: number) {
      const dt = Math.min(0.08, Math.max(0.001, wallTime - lastT));
      lastT = wallTime;

      // Gentle sunlit drifting motes
      const attr = moteGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < moteCount; i++) {
        let y = attr.getY(i) + Math.sin(wallTime * 0.45 + motePhases[i]) * 0.25 * dt;
        const x = attr.getX(i) + Math.cos(wallTime * 0.3 + motePhases[i]) * 0.35 * dt;
        if (y > 30) y = -6;
        if (y < -8) y = 26;
        attr.setXY(i, x, y);
      }
      attr.needsUpdate = true;
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
