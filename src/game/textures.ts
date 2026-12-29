import * as THREE from 'three';

export interface ProceduralTexturePack {
  deckTile: THREE.CanvasTexture;
  hazardStripe: THREE.CanvasTexture;
  checker: THREE.CanvasTexture;
  boostArrow: THREE.CanvasTexture;
  carouselPie: THREE.CanvasTexture;
  ballStripe: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  wovenLinen: THREE.CanvasTexture;
  lightOak: THREE.CanvasTexture;
  boucleFabric: THREE.CanvasTexture;
  boucleBump: THREE.CanvasTexture;
  matteCeramic: THREE.CanvasTexture;
  pleatedCurtain: THREE.CanvasTexture;
  oliveLeaf: THREE.CanvasTexture;
  pollenMote: THREE.CanvasTexture;
  dispose: () => void;
}

function finalizeTexture(
  tex: THREE.CanvasTexture,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  isData = false
): THREE.CanvasTexture {
  tex.colorSpace = isData ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(8, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

// Deterministic pseudo-random helper
function seeded(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const rand = seeded(9187);

  // 1. Soft stone/terrazzo deck tile (warm neutral base multiplied by platform color)
  const deckCanvas = document.createElement('canvas');
  deckCanvas.width = 256;
  deckCanvas.height = 256;
  const dctx = deckCanvas.getContext('2d')!;
  dctx.fillStyle = '#f8f5ef';
  dctx.fillRect(0, 0, 256, 256);
  dctx.fillStyle = 'rgba(110, 96, 78, 0.045)';
  dctx.fillRect(0, 0, 128, 128);
  dctx.fillRect(128, 128, 128, 128);
  for (let i = 0; i < 240; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 1 + rand() * 2.2;
    dctx.fillStyle = i % 2 === 0 ? 'rgba(120, 108, 92, 0.07)' : 'rgba(255, 252, 245, 0.2)';
    dctx.beginPath();
    dctx.arc(x, y, r, 0, Math.PI * 2);
    dctx.fill();
  }
  dctx.strokeStyle = 'rgba(92, 82, 68, 0.1)';
  dctx.lineWidth = 3;
  dctx.strokeRect(1.5, 1.5, 125, 125);
  dctx.strokeRect(129.5, 1.5, 125, 125);
  dctx.strokeRect(1.5, 129.5, 125, 125);
  dctx.strokeRect(129.5, 129.5, 125, 125);
  const deckTile = finalizeTexture(new THREE.CanvasTexture(deckCanvas), maxAnisotropy, 1, 1);

  // 2. Refined woven band stripe (replaces garish yellow/white hazard stripes)
  const hazCanvas = document.createElement('canvas');
  hazCanvas.width = 256;
  hazCanvas.height = 256;
  const hctx = hazCanvas.getContext('2d')!;
  hctx.fillStyle = '#f2ece0';
  hctx.fillRect(0, 0, 256, 256);
  hctx.fillStyle = 'rgba(65, 58, 48, 0.22)';
  for (let i = -256; i < 512; i += 64) {
    hctx.beginPath();
    hctx.moveTo(i, 0);
    hctx.lineTo(i + 24, 0);
    hctx.lineTo(i - 232, 256);
    hctx.lineTo(i - 256, 256);
    hctx.closePath();
    hctx.fill();
  }
  // Subtle fabric weave overlay
  for (let y = 0; y < 256; y += 4) {
    hctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(60,50,40,0.04)';
    hctx.fillRect(0, y, 256, 2);
  }
  const hazardStripe = finalizeTexture(new THREE.CanvasTexture(hazCanvas), maxAnisotropy, 2, 1);

  // 3. Soft charcoal & cream linen checkered finish line
  const chkCanvas = document.createElement('canvas');
  chkCanvas.width = 256;
  chkCanvas.height = 256;
  const cctx = chkCanvas.getContext('2d')!;
  const size = 32;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      cctx.fillStyle = (x + y) % 2 === 0 ? '#2f3532' : '#efeae0';
      cctx.fillRect(x * size, y * size, size, size);
    }
  }
  const checker = finalizeTexture(new THREE.CanvasTexture(chkCanvas), maxAnisotropy, 3, 1);

  // 4. Pine-teal & cream boost chevrons
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 256;
  bCanvas.height = 256;
  const bctx = bCanvas.getContext('2d')!;
  bctx.fillStyle = '#3f5a4a';
  bctx.fillRect(0, 0, 256, 256);
  bctx.strokeStyle = '#efe8d8';
  bctx.lineWidth = 20;
  bctx.lineCap = 'round';
  bctx.lineJoin = 'round';
  for (let y = -64; y <= 320; y += 128) {
    bctx.beginPath();
    bctx.moveTo(42, y + 62);
    bctx.lineTo(128, y - 6);
    bctx.lineTo(214, y + 62);
    bctx.stroke();
  }
  const boostArrow = finalizeTexture(new THREE.CanvasTexture(bCanvas), maxAnisotropy, 1, 2);

  // 5. Radial wooden/linen carousel pie wedges
  const pieCanvas = document.createElement('canvas');
  pieCanvas.width = 512;
  pieCanvas.height = 512;
  const pctx = pieCanvas.getContext('2d')!;
  const cx = 256;
  const cy = 256;
  const wedges = 8;
  for (let i = 0; i < wedges; i++) {
    pctx.beginPath();
    pctx.moveTo(cx, cy);
    pctx.arc(cx, cy, 256, (i * Math.PI * 2) / wedges, ((i + 1) * Math.PI * 2) / wedges);
    pctx.closePath();
    pctx.fillStyle = i % 2 === 0 ? 'rgba(255,252,245,0.95)' : 'rgba(232,223,207,0.82)';
    pctx.fill();
  }
  pctx.strokeStyle = 'rgba(84,74,60,0.16)';
  pctx.lineWidth = 8;
  pctx.beginPath();
  pctx.arc(cx, cy, 232, 0, Math.PI * 2);
  pctx.stroke();
  const carouselPie = finalizeTexture(new THREE.CanvasTexture(pieCanvas), maxAnisotropy, 1, 1);

  // 6. Tactile striped sphere skin
  const ballCanvas = document.createElement('canvas');
  ballCanvas.width = 256;
  ballCanvas.height = 256;
  const blctx = ballCanvas.getContext('2d')!;
  blctx.fillStyle = '#f2ece0';
  blctx.fillRect(0, 0, 256, 256);
  blctx.fillStyle = 'rgba(42, 46, 40, 0.28)';
  blctx.fillRect(0, 96, 256, 64);
  blctx.fillStyle = '#e5dcc8';
  blctx.fillRect(0, 118, 256, 20);
  const ballStripe = finalizeTexture(new THREE.CanvasTexture(ballCanvas), maxAnisotropy, 1, 1);

  // 7. Soft warm grounded contact shadow disk
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 128;
  const sctx = shCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(46, 39, 30, 0.45)');
  grad.addColorStop(0.55, 'rgba(46, 39, 30, 0.18)');
  grad.addColorStop(1, 'rgba(46, 39, 30, 0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;

  // 8. Woven oatmeal linen / plush rug ground (matching the floor carpet in the reference!)
  const rugCanvas = document.createElement('canvas');
  rugCanvas.width = 512;
  rugCanvas.height = 512;
  const rctx = rugCanvas.getContext('2d')!;
  rctx.fillStyle = '#dcd3c4';
  rctx.fillRect(0, 0, 512, 512);
  // Cross-hatch looped rug fibers
  for (let i = 0; i < 6500; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const w = 2 + rand() * 5;
    const h = 2 + rand() * 4;
    const v = rand();
    rctx.fillStyle =
      v < 0.35
        ? 'rgba(130, 118, 102, 0.14)'
        : v < 0.7
        ? 'rgba(248, 243, 234, 0.22)'
        : 'rgba(176, 164, 146, 0.15)';
    rctx.fillRect(x, y, w, h);
  }
  const wovenLinen = finalizeTexture(new THREE.CanvasTexture(rugCanvas), maxAnisotropy, 18, 18);

  // 9. Natural light oak woodgrain (matching the conical side table in the reference!)
  const oakCanvas = document.createElement('canvas');
  oakCanvas.width = 512;
  oakCanvas.height = 512;
  const octx = oakCanvas.getContext('2d')!;
  octx.fillStyle = '#caa678';
  octx.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 2) {
    const wave = Math.sin(x * 0.06) * 0.5 + Math.cos(x * 0.19) * 0.5;
    const alpha = 0.04 + Math.abs(wave) * 0.08;
    octx.fillStyle = wave > 0 ? `rgba(116, 78, 42, ${alpha})` : `rgba(245, 224, 192, ${alpha * 0.85})`;
    octx.fillRect(x, 0, 2, 512);
  }
  for (let i = 0; i < 420; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const len = 40 + rand() * 140;
    octx.fillStyle = i % 3 === 0 ? 'rgba(104, 68, 34, 0.12)' : 'rgba(255, 242, 220, 0.1)';
    octx.fillRect(x, y, 1.5, len);
  }
  const lightOak = finalizeTexture(new THREE.CanvasTexture(oakCanvas), maxAnisotropy, 2, 2);

  // 10. Tactile Bouclé / Felted Wool (color + bump maps for the plush chairs & characters!)
  const bColorCanvas = document.createElement('canvas');
  bColorCanvas.width = 256;
  bColorCanvas.height = 256;
  const bcctx = bColorCanvas.getContext('2d')!;
  bcctx.fillStyle = '#f2ede4';
  bcctx.fillRect(0, 0, 256, 256);

  const bBumpCanvas = document.createElement('canvas');
  bBumpCanvas.width = 256;
  bBumpCanvas.height = 256;
  const bbctx = bBumpCanvas.getContext('2d')!;
  bbctx.fillStyle = '#808080';
  bbctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 5200; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 1.1 + rand() * 2.1;
    const light = rand() > 0.45;
    // Soft woven nubby curls
    bcctx.fillStyle = light ? 'rgba(255, 253, 248, 0.28)' : 'rgba(92, 82, 68, 0.16)';
    bcctx.beginPath();
    bcctx.arc(x, y, r, 0, Math.PI * 2);
    bcctx.fill();

    bbctx.fillStyle = light ? 'rgba(235, 235, 235, 0.42)' : 'rgba(40, 40, 40, 0.42)';
    bbctx.beginPath();
    bbctx.arc(x, y, r, 0, Math.PI * 2);
    bbctx.fill();
  }
  const boucleFabric = finalizeTexture(new THREE.CanvasTexture(bColorCanvas), maxAnisotropy, 3, 3, false);
  const boucleBump = finalizeTexture(new THREE.CanvasTexture(bBumpCanvas), maxAnisotropy, 3, 3, true);

  // 11. Matte off-white stoneware ceramic (matching the vase & bowl!)
  const cerCanvas = document.createElement('canvas');
  cerCanvas.width = 256;
  cerCanvas.height = 256;
  const cectx = cerCanvas.getContext('2d')!;
  cectx.fillStyle = '#ede6d8';
  cectx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    cectx.fillStyle = i % 5 === 0 ? 'rgba(130, 114, 96, 0.14)' : 'rgba(255, 252, 244, 0.18)';
    cectx.fillRect(x, y, 2, 2);
  }
  const matteCeramic = finalizeTexture(new THREE.CanvasTexture(cerCanvas), maxAnisotropy, 1, 1);

  // 12. Pleated warm beige linen curtain (matching the dramatic draped wall behind the chairs!)
  const curCanvas = document.createElement('canvas');
  curCanvas.width = 512;
  curCanvas.height = 256;
  const cuctx = curCanvas.getContext('2d')!;
  for (let x = 0; x < 512; x++) {
    const fold = Math.sin((x / 512) * Math.PI * 2 * 10);
    const shade = 216 + fold * 22;
    const r = Math.min(255, Math.round(shade + 12));
    const g = Math.min(255, Math.round(shade + 6));
    const b = Math.min(255, Math.round(shade - 6));
    cuctx.fillStyle = `rgb(${r},${g},${b})`;
    cuctx.fillRect(x, 0, 1, 256);
  }
  // Subtle vertical linen slub lines
  for (let i = 0; i < 160; i++) {
    const x = rand() * 512;
    cuctx.fillStyle = 'rgba(140, 126, 108, 0.06)';
    cuctx.fillRect(x, 0, 1, 256);
  }
  const pleatedCurtain = finalizeTexture(new THREE.CanvasTexture(curCanvas), maxAnisotropy, 6, 1);

  // 13. Delicate Olive / Eucalyptus Leaf Sprig cutout texture (crisp individual oval leaves on slender twig!)
  const leafCanvas = document.createElement('canvas');
  leafCanvas.width = 256;
  leafCanvas.height = 256;
  const lctx = leafCanvas.getContext('2d')!;
  lctx.clearRect(0, 0, 256, 256);

  // Graceful arching main woody stem
  lctx.strokeStyle = '#534535';
  lctx.lineWidth = 4.5;
  lctx.lineCap = 'round';
  lctx.beginPath();
  lctx.moveTo(128, 250);
  lctx.quadraticCurveTo(118, 145, 134, 24);
  lctx.stroke();

  const drawOvalLeaf = (cxL: number, cyL: number, len: number, wid: number, angle: number, tint: string) => {
    lctx.save();
    lctx.translate(cxL, cyL);
    lctx.rotate(angle);
    // Tiny petiole stalk
    lctx.strokeStyle = '#4e4232';
    lctx.lineWidth = 2.5;
    lctx.beginPath();
    lctx.moveTo(0, 0);
    lctx.lineTo(0, -6);
    lctx.stroke();

    // Pointed botanical oval leaf
    lctx.fillStyle = tint;
    lctx.beginPath();
    lctx.moveTo(0, -4);
    lctx.bezierCurveTo(wid, -len * 0.35, wid * 0.9, -len * 0.78, 0, -len);
    lctx.bezierCurveTo(-wid * 0.9, -len * 0.78, -wid, -len * 0.35, 0, -4);
    lctx.closePath();
    lctx.fill();

    // Subtle midrib vein
    lctx.strokeStyle = 'rgba(220, 224, 198, 0.36)';
    lctx.lineWidth = 1.6;
    lctx.beginPath();
    lctx.moveTo(0, -6);
    lctx.lineTo(0, -len * 0.88);
    lctx.stroke();
    lctx.restore();
  };

  // Two delicate forked side twigs
  const subBranches = [
    { startX: 125, startY: 205, endX: 54, endY: 112 },
    { startX: 125, startY: 175, endX: 202, endY: 88 },
  ];
  for (const sb of subBranches) {
    lctx.strokeStyle = '#534535';
    lctx.lineWidth = 3.2;
    lctx.beginPath();
    lctx.moveTo(sb.startX, sb.startY);
    lctx.lineTo(sb.endX, sb.endY);
    lctx.stroke();

    for (let t = 0.25; t <= 1.01; t += 0.25) {
      const px = sb.startX + (sb.endX - sb.startX) * t;
      const py = sb.startY + (sb.endY - sb.startY) * t;
      const side = sb.endX < sb.startX ? -1 : 1;
      const shadeA = t > 0.7 ? '#7f8c58' : '#58663a';
      const shadeB = t > 0.6 ? '#6b7a48' : '#4a5730';
      drawOvalLeaf(px, py, 38 - t * 6, 13, side * 0.45 - 0.55, shadeA);
      if (t < 0.95) {
        drawOvalLeaf(px, py, 35 - t * 6, 12.5, side * 0.95 + 0.35, shadeB);
      }
    }
  }

  // Paired leaves rising cleanly up the central stem
  const pairs: Array<[number, number, number]> = [
    [125, 195, 42],
    [124, 155, 44],
    [126, 116, 42],
    [129, 78, 38],
    [132, 46, 34],
  ];
  pairs.forEach(([px, py, len], idx) => {
    const shadeL = idx % 2 === 0 ? '#5c6b3b' : '#73824d';
    const shadeR = idx % 2 === 0 ? '#4e5c31' : '#657442';
    drawOvalLeaf(px, py, len, 13.5, -0.82 - idx * 0.04, shadeL);
    drawOvalLeaf(px, py, len * 0.95, 13, 0.85 + idx * 0.04, shadeR);
  });
  drawOvalLeaf(134, 26, 34, 12, 0.08, '#818f58');

  const oliveLeaf = new THREE.CanvasTexture(leafCanvas);
  oliveLeaf.colorSpace = THREE.SRGBColorSpace;
  oliveLeaf.anisotropy = Math.min(8, maxAnisotropy);
  oliveLeaf.needsUpdate = true;

  // 14. Soft warm floating sunlit pollen mote
  const pmCanvas = document.createElement('canvas');
  pmCanvas.width = 64;
  pmCanvas.height = 64;
  const pmctx = pmCanvas.getContext('2d')!;
  const pgrad = pmctx.createRadialGradient(32, 32, 2, 32, 32, 28);
  pgrad.addColorStop(0, 'rgba(255, 249, 232, 0.95)');
  pgrad.addColorStop(0.55, 'rgba(244, 234, 210, 0.45)');
  pgrad.addColorStop(1, 'rgba(255, 249, 232, 0)');
  pmctx.fillStyle = pgrad;
  pmctx.fillRect(0, 0, 64, 64);
  const pollenMote = new THREE.CanvasTexture(pmCanvas);
  pollenMote.colorSpace = THREE.SRGBColorSpace;

  return {
    deckTile,
    hazardStripe,
    checker,
    boostArrow,
    carouselPie,
    ballStripe,
    contactShadow,
    wovenLinen,
    lightOak,
    boucleFabric,
    boucleBump,
    matteCeramic,
    pleatedCurtain,
    oliveLeaf,
    pollenMote,
    dispose: () => {
      deckTile.dispose();
      hazardStripe.dispose();
      checker.dispose();
      boostArrow.dispose();
      carouselPie.dispose();
      ballStripe.dispose();
      contactShadow.dispose();
      wovenLinen.dispose();
      lightOak.dispose();
      boucleFabric.dispose();
      boucleBump.dispose();
      matteCeramic.dispose();
      pleatedCurtain.dispose();
      oliveLeaf.dispose();
      pollenMote.dispose();
    },
  };
}

export function createSkyDomeTexture(topHex: string, bottomHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.58, bottomHex);
  grad.addColorStop(1, '#f4efe6');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
