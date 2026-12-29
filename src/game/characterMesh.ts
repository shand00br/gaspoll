import * as THREE from 'three';
import type { HatId } from '../shared/types.ts';

export interface CharacterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  hatGroup: THREE.Group;
  nameSprite: THREE.Sprite;
  shadowMesh: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  currentColor: string;
  currentAccent: string;
  currentHat: HatId;
  currentName: string;
  animTime: number;
  setAppearance: (color: string, accent: string, hat: HatId, name: string, isLocal: boolean, isBot: boolean) => void;
  updateAnimation: (dt: number, speed: number, state: number, grounded: boolean, emote: number) => void;
  dispose: () => void;
}

// Shared geometries to minimize GPU memory & draw setup across 32 characters
let sharedBodyGeo: THREE.LatheGeometry | null = null;
let sharedFaceGeo: THREE.SphereGeometry | null = null;
let sharedEyeGeo: THREE.SphereGeometry | null = null;
let sharedArmGeo: THREE.CapsuleGeometry | null = null;
let sharedLegGeo: THREE.CapsuleGeometry | null = null;
let sharedShoeGeo: THREE.CapsuleGeometry | null = null;
let sharedShadowGeo: THREE.PlaneGeometry | null = null;

function ensureSharedGeometries(): void {
  if (sharedBodyGeo) return;
  const pts: THREE.Vector2[] = [];
  const segs = 16;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0 = bottom, 1 = top
    const angle = (t - 0.5) * Math.PI;
    // Soft plush sculptural rounded silhouette echoing the bouclé lounge chairs
    const bellyBoost = 1 + Math.max(0, 0.52 - t) * 0.24;
    const r = Math.max(0.01, Math.cos(angle) * 0.51 * bellyBoost);
    const y = (Math.sin(angle) + 1) * 0.62; // range 0..1.24
    pts.push(new THREE.Vector2(r, y));
  }
  sharedBodyGeo = new THREE.LatheGeometry(pts, 20);
  sharedFaceGeo = new THREE.SphereGeometry(0.32, 14, 12);
  sharedEyeGeo = new THREE.SphereGeometry(0.052, 8, 8);
  sharedArmGeo = new THREE.CapsuleGeometry(0.13, 0.34, 8, 12);
  sharedLegGeo = new THREE.CapsuleGeometry(0.14, 0.24, 8, 12);
  sharedShoeGeo = new THREE.CapsuleGeometry(0.11, 0.14, 6, 10);
  sharedShadowGeo = new THREE.PlaneGeometry(1.5, 1.5);
}

function buildHatMesh(hat: HatId, accentColor: string): THREE.Group {
  const g = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.22, metalness: 0.85 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, metalness: 0.0 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.3, metalness: 0.4 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.35, metalness: 0.15 });

  if (hat === 'crown') {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.23, 0.16, 12), goldMat);
    band.position.y = 0.08;
    band.castShadow = true;
    g.add(band);
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.2, 6), goldMat);
      spike.position.set(Math.cos(a) * 0.2, 0.22, Math.sin(a) * 0.2);
      g.add(spike);
      const gem = new THREE.Mesh(
        new THREE.SphereGeometry(0.04, 8, 8),
        new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? '#ef4444' : '#38bdf8', roughness: 0.15 })
      );
      gem.position.set(Math.cos(a) * 0.24, 0.08, Math.sin(a) * 0.24);
      g.add(gem);
    }
  } else if (hat === 'party') {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.48, 12), accentMat);
    cone.position.y = 0.22;
    cone.rotation.z = -0.18;
    cone.castShadow = true;
    g.add(cone);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), goldMat);
    pom.position.set(0.08, 0.45, 0);
    g.add(pom);
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.045, 8, 16), whiteMat);
    brim.rotation.x = Math.PI / 2;
    brim.position.y = 0.02;
    g.add(brim);
  } else if (hat === 'horns') {
    const hornMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.3, metalness: 0.15 });
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.32, 10), hornMat);
      horn.position.set(side * 0.25, 0.06, -0.02);
      horn.rotation.z = -side * 0.55;
      horn.rotation.x = -0.15;
      g.add(horn);
    }
  } else if (hat === 'bunny') {
    const innerMat = new THREE.MeshStandardMaterial({ color: '#f9a8d4', roughness: 0.7 });
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.36, 6, 10), whiteMat);
      ear.position.set(side * 0.18, 0.22, 0);
      ear.rotation.z = -side * 0.15;
      ear.castShadow = true;
      g.add(ear);
      const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.24, 4, 8), innerMat);
      inner.position.set(side * 0.18, 0.21, -0.055);
      inner.rotation.z = -side * 0.15;
      g.add(inner);
    }
  } else if (hat === 'visor') {
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(0.46, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.48),
      accentMat
    );
    shell.position.y = -0.22;
    g.add(shell);
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.18, 0.26),
      new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.1, metalness: 0.75 })
    );
    glass.position.set(0, -0.26, -0.34);
    g.add(glass);
  } else if (hat === 'shades') {
    // Positioned slightly lower on face
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 0.06), darkMat);
    bar.position.set(0, -0.34, -0.45);
    g.add(bar);
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(
        new THREE.BoxGeometry(0.21, 0.14, 0.05),
        new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.1, metalness: 0.9 })
      );
      lens.position.set(side * 0.14, -0.36, -0.46);
      g.add(lens);
    }
  }
  return g;
}

function createNameTexture(name: string, isLocal: boolean, isBot: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);

  const label = isLocal ? `★ ${name.toUpperCase()}` : name.toUpperCase();
  ctx.font = '800 24px "Barlow Condensed", "Plus Jakarta Sans", system-ui, sans-serif';
  const metrics = ctx.measureText(label);
  const padX = 18;
  const boxW = Math.min(240, Math.max(92, metrics.width + padX * 2));
  const boxX = (256 - boxW) * 0.5;

  // Hard signage shadow matching the Nagi Mart cream/charcoal plaque style
  ctx.fillStyle = '#22272a';
  ctx.fillRect(boxX + 3, 15, boxW, 36);

  ctx.fillStyle = isLocal ? '#c73a2d' : isBot ? 'rgba(239, 234, 219, 0.92)' : '#efeadb';
  ctx.fillRect(boxX, 12, boxW, 36);

  ctx.strokeStyle = '#22272a';
  ctx.lineWidth = 3;
  ctx.strokeRect(boxX, 12, boxW, 36);

  ctx.fillStyle = isLocal ? '#efeadb' : '#22272a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 31, 218);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCharacterRig(
  shadowTex: THREE.CanvasTexture,
  color: string,
  accent: string,
  hat: HatId,
  name: string,
  isLocal: boolean,
  isBot: boolean,
  boucleMap?: THREE.CanvasTexture,
  boucleBump?: THREE.CanvasTexture
): CharacterRig {
  ensureSharedGeometries();

  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const bodyMat = new THREE.MeshStandardMaterial({
    color,
    map: boucleMap ?? null,
    bumpMap: boucleBump ?? null,
    bumpScale: 0.045,
    roughness: 0.92,
    metalness: 0.0,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    color: '#efe6d5',
    roughness: 0.78,
    metalness: 0.0,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accent,
    map: boucleMap ?? null,
    roughness: 0.86,
    metalness: 0.0,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: '#1f2321',
    roughness: 0.28,
    metalness: 0.08,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: '#ede6d8',
    roughness: 0.82,
    metalness: 0.0,
  });

  // Main rounded jelly-bean torso (pivot sits cleanly above shoes)
  const torso = new THREE.Mesh(sharedBodyGeo!, bodyMat);
  torso.position.y = 0.34;
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  // Cute recessed faceplate facing -Z
  const face = new THREE.Mesh(sharedFaceGeo!, faceMat);
  face.scale.set(1.06, 0.84, 0.55);
  face.position.set(0, 1.07, -0.34);
  bodyPivot.add(face);

  // Eyes + tiny sparkle catchlights
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(sharedEyeGeo!, eyeMat);
    eye.scale.set(0.95, 1.35, 0.7);
    eye.position.set(side * 0.135, 1.1, -0.5);
    bodyPivot.add(eye);

    const cheek = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 6, 6),
      new THREE.MeshBasicMaterial({ color: '#fda4af', transparent: true, opacity: 0.65 })
    );
    cheek.scale.set(1.2, 0.65, 0.4);
    cheek.position.set(side * 0.22, 1.0, -0.46);
    bodyPivot.add(cheek);
  }

  // Arms
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.52, 0.96, 0);
  const lArmMesh = new THREE.Mesh(sharedArmGeo!, bodyMat);
  lArmMesh.position.y = -0.18;
  lArmMesh.rotation.z = 0.25;
  lArmMesh.castShadow = true;
  leftArm.add(lArmMesh);
  const lMitten = new THREE.Mesh(new THREE.SphereGeometry(0.115, 8, 8), accentMat);
  lMitten.position.set(-0.06, -0.37, 0);
  leftArm.add(lMitten);
  bodyPivot.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.52, 0.96, 0);
  const rArmMesh = new THREE.Mesh(sharedArmGeo!, bodyMat);
  rArmMesh.position.y = -0.18;
  rArmMesh.rotation.z = -0.25;
  rArmMesh.castShadow = true;
  rightArm.add(rArmMesh);
  const rMitten = new THREE.Mesh(new THREE.SphereGeometry(0.115, 8, 8), accentMat);
  rMitten.position.set(0.06, -0.37, 0);
  rightArm.add(rMitten);
  bodyPivot.add(rightArm);

  // Legs + Chunky sneakers
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.21, 0.4, 0);
  const lLegMesh = new THREE.Mesh(sharedLegGeo!, bodyMat);
  lLegMesh.position.y = -0.14;
  lLegMesh.castShadow = true;
  leftLeg.add(lLegMesh);
  const lShoe = new THREE.Mesh(sharedShoeGeo!, whiteMat);
  lShoe.rotation.x = Math.PI / 2;
  lShoe.position.set(0, -0.32, -0.05);
  lShoe.castShadow = true;
  leftLeg.add(lShoe);
  bodyPivot.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.21, 0.4, 0);
  const rLegMesh = new THREE.Mesh(sharedLegGeo!, bodyMat);
  rLegMesh.position.y = -0.14;
  rLegMesh.castShadow = true;
  rightLeg.add(rLegMesh);
  const rShoe = new THREE.Mesh(sharedShoeGeo!, whiteMat);
  rShoe.rotation.x = Math.PI / 2;
  rShoe.position.set(0, -0.32, -0.05);
  rShoe.castShadow = true;
  rightLeg.add(rShoe);
  bodyPivot.add(rightLeg);

  // Hat mount
  const hatGroup = new THREE.Group();
  hatGroup.position.set(0, 1.5, 0);
  hatGroup.add(buildHatMesh(hat, accent));
  bodyPivot.add(hatGroup);

  // Soft grounded contact shadow
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.46,
  });
  const shadowMesh = new THREE.Mesh(sharedShadowGeo!, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.04;
  root.add(shadowMesh);

  // Floating Nameplate sprite
  const spriteMat = new THREE.SpriteMaterial({
    map: createNameTexture(name, isLocal, isBot),
    transparent: true,
    depthTest: false,
  });
  const nameSprite = new THREE.Sprite(spriteMat);
  nameSprite.position.set(0, 2.38, 0);
  nameSprite.scale.set(2.4, 0.6, 1);
  root.add(nameSprite);

  const rig: CharacterRig = {
    root,
    bodyPivot,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    hatGroup,
    nameSprite,
    shadowMesh,
    bodyMat,
    accentMat,
    currentColor: color,
    currentAccent: accent,
    currentHat: hat,
    currentName: name,
    animTime: Math.random() * 10,

    setAppearance(newColor, newAccent, newHat, newName, localFlag, botFlag) {
      if (rig.currentColor !== newColor) {
        rig.currentColor = newColor;
        bodyMat.color.set(newColor);
      }
      if (rig.currentAccent !== newAccent) {
        rig.currentAccent = newAccent;
        accentMat.color.set(newAccent);
      }
      if (rig.currentHat !== newHat) {
        rig.currentHat = newHat;
        while (hatGroup.children.length > 0) {
          hatGroup.remove(hatGroup.children[0]);
        }
        hatGroup.add(buildHatMesh(newHat, newAccent));
      }
      if (rig.currentName !== newName) {
        rig.currentName = newName;
        spriteMat.map?.dispose();
        spriteMat.map = createNameTexture(newName, localFlag, botFlag);
        spriteMat.needsUpdate = true;
      }
    },

    updateAnimation(dt, speed, state, grounded, emote) {
      rig.animTime += dt;
      const t = rig.animTime;

      // Reset default pose softly
      let targetRotX = 0;
      let targetRotZ = 0;
      let targetY = 0;
      let scaleX = 1;
      let scaleY = 1;

      if (state === 2) {
        // Diving forward lunge!
        targetRotX = -1.28;
        targetY = 0.55;
        leftArm.rotation.x = -2.6;
        rightArm.rotation.x = -2.6;
        leftLeg.rotation.x = 0.35;
        rightLeg.rotation.x = 0.35;
        scaleY = 1.1;
        scaleX = 0.92;
      } else if (state === 3) {
        // Stunned goofy tumble!
        targetRotX = Math.sin(t * 18) * 0.85;
        targetRotZ = t * 14;
        targetY = 0.3;
        leftArm.rotation.x = -1.8;
        rightArm.rotation.x = -1.8;
        leftLeg.rotation.x = Math.sin(t * 20) * 0.7;
        rightLeg.rotation.x = -Math.sin(t * 20) * 0.7;
      } else if (state === 4 || emote > 0) {
        // Victory / Emote celebratory bounce dance!
        targetY = Math.abs(Math.sin(t * 7.5)) * 0.42;
        targetRotZ = Math.sin(t * 7.5) * 0.14;
        leftArm.rotation.x = -2.4 + Math.sin(t * 12) * 0.35;
        rightArm.rotation.x = -2.4 - Math.sin(t * 12) * 0.35;
        leftLeg.rotation.x = Math.sin(t * 7.5) * 0.35;
        rightLeg.rotation.x = -Math.sin(t * 7.5) * 0.35;
      } else if (!grounded) {
        // Airborne jump pose
        leftArm.rotation.x = -1.3;
        rightArm.rotation.x = -1.3;
        leftLeg.rotation.x = 0.45;
        rightLeg.rotation.x = -0.3;
        scaleY = 1.09;
        scaleX = 0.93;
      } else if (speed > 0.7) {
        // Lively waddle run cycle!
        const freq = 9 + Math.min(8, speed * 0.55);
        const phase = t * freq;
        const swing = Math.min(0.95, speed * 0.085);
        leftLeg.rotation.x = Math.sin(phase) * swing;
        rightLeg.rotation.x = -Math.sin(phase) * swing;
        leftArm.rotation.x = -Math.sin(phase) * swing * 0.9;
        rightArm.rotation.x = Math.sin(phase) * swing * 0.9;
        targetY = Math.abs(Math.sin(phase)) * 0.12;
        targetRotZ = Math.sin(phase) * 0.09;
        targetRotX = -Math.min(0.18, speed * 0.014);
      } else {
        // Cheerful idle breathing
        leftArm.rotation.x = Math.sin(t * 2.2) * 0.06;
        rightArm.rotation.x = -Math.sin(t * 2.2) * 0.06;
        leftLeg.rotation.x = 0;
        rightLeg.rotation.x = 0;
        scaleY = 1 + Math.sin(t * 2.6) * 0.025;
        scaleX = 1 - Math.sin(t * 2.6) * 0.018;
      }

      const blend = 1 - Math.exp(-15 * dt);
      bodyPivot.position.y += (targetY - bodyPivot.position.y) * blend;
      bodyPivot.rotation.x += (targetRotX - bodyPivot.rotation.x) * blend;
      if (state === 3) {
        bodyPivot.rotation.z = targetRotZ;
      } else {
        bodyPivot.rotation.z += (targetRotZ - bodyPivot.rotation.z) * blend;
      }
      bodyPivot.scale.set(
        bodyPivot.scale.x + (scaleX - bodyPivot.scale.x) * blend,
        bodyPivot.scale.y + (scaleY - bodyPivot.scale.y) * blend,
        bodyPivot.scale.z + (scaleX - bodyPivot.scale.z) * blend
      );
    },

    dispose() {
      bodyMat.dispose();
      faceMat.dispose();
      accentMat.dispose();
      eyeMat.dispose();
      whiteMat.dispose();
      shadowMat.dispose();
      spriteMat.map?.dispose();
      spriteMat.dispose();
    },
  };

  return rig;
}
