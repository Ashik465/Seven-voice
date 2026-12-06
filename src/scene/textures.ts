import * as THREE from "three";

export interface ProceduralTextureSet {
  brushedMetalRoughness: THREE.CanvasTexture;
  brushedMetalBump: THREE.CanvasTexture;
  grilleAlpha: THREE.CanvasTexture;
  grilleBump: THREE.CanvasTexture;
  floorAlbedo: THREE.CanvasTexture;
  floorRoughness: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

export function createStudioTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Brushed metal roughness & bump maps (linear data textures)
  const metalCanvas = document.createElement("canvas");
  metalCanvas.width = 512;
  metalCanvas.height = 512;
  const mCtx = metalCanvas.getContext("2d")!;
  mCtx.fillStyle = "#888888";
  mCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y++) {
    const shade = 115 + Math.floor(Math.sin(y * 0.7) * 14 + (Math.random() - 0.5) * 34);
    mCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
    mCtx.fillRect(0, y, 512, 1);
  }
  // Fine horizontal micro-streaks
  for (let i = 0; i < 420; i++) {
    const y = Math.random() * 512;
    const x = Math.random() * 512;
    const w = 40 + Math.random() * 140;
    const v = 90 + Math.floor(Math.random() * 90);
    mCtx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    mCtx.fillRect(x, y, w, 1);
  }

  const brushedMetalRoughness = new THREE.CanvasTexture(metalCanvas);
  brushedMetalRoughness.wrapS = THREE.RepeatWrapping;
  brushedMetalRoughness.wrapT = THREE.RepeatWrapping;
  brushedMetalRoughness.repeat.set(2, 2);
  brushedMetalRoughness.anisotropy = maxAnisotropy;

  const brushedMetalBump = new THREE.CanvasTexture(metalCanvas);
  brushedMetalBump.wrapS = THREE.RepeatWrapping;
  brushedMetalBump.wrapT = THREE.RepeatWrapping;
  brushedMetalBump.repeat.set(3, 3);
  brushedMetalBump.anisotropy = maxAnisotropy;

  // 2. Woven condenser microphone grille mesh (alpha + bump)
  const grilleCanvas = document.createElement("canvas");
  grilleCanvas.width = 256;
  grilleCanvas.height = 256;
  const gCtx = grilleCanvas.getContext("2d")!;
  gCtx.fillStyle = "#181818";
  gCtx.fillRect(0, 0, 256, 256);

  const step = 16;
  gCtx.strokeStyle = "#f2f2f2";
  gCtx.lineWidth = 3.2;
  for (let i = -256; i < 512; i += step) {
    gCtx.beginPath();
    gCtx.moveTo(i, 0);
    gCtx.lineTo(i + 256, 256);
    gCtx.stroke();

    gCtx.beginPath();
    gCtx.moveTo(i + 256, 0);
    gCtx.lineTo(i, 256);
    gCtx.stroke();
  }
  // Add weave highlight dots at intersections
  gCtx.fillStyle = "#ffffff";
  for (let x = 0; x < 256; x += step / 2) {
    for (let y = 0; y < 256; y += step / 2) {
      if ((Math.floor(x / (step / 2)) + Math.floor(y / (step / 2))) % 2 === 0) {
        gCtx.beginPath();
        gCtx.arc(x, y, 1.5, 0, Math.PI * 2);
        gCtx.fill();
      }
    }
  }

  const grilleAlpha = new THREE.CanvasTexture(grilleCanvas);
  grilleAlpha.wrapS = THREE.RepeatWrapping;
  grilleAlpha.wrapT = THREE.RepeatWrapping;
  grilleAlpha.repeat.set(6, 4);
  grilleAlpha.anisotropy = maxAnisotropy;

  const grilleBump = new THREE.CanvasTexture(grilleCanvas);
  grilleBump.wrapS = THREE.RepeatWrapping;
  grilleBump.wrapT = THREE.RepeatWrapping;
  grilleBump.repeat.set(6, 4);
  grilleBump.anisotropy = maxAnisotropy;

  // 3. Dark studio acoustic desk slate albedo (SRGB) & roughness
  const floorCanvas = document.createElement("canvas");
  floorCanvas.width = 512;
  floorCanvas.height = 512;
  const fCtx = floorCanvas.getContext("2d")!;
  const radial = fCtx.createRadialGradient(256, 256, 20, 256, 256, 256);
  radial.addColorStop(0, "#191c25");
  radial.addColorStop(0.65, "#11131a");
  radial.addColorStop(1, "#0a0b10");
  fCtx.fillStyle = radial;
  fCtx.fillRect(0, 0, 512, 512);

  // Subtle concentric machined acoustic studio markings
  fCtx.strokeStyle = "rgba(255, 255, 255, 0.045)";
  fCtx.lineWidth = 1;
  for (const r of [64, 120, 176, 224]) {
    fCtx.beginPath();
    fCtx.arc(256, 256, r, 0, Math.PI * 2);
    fCtx.stroke();
  }
  // Fine slate mineral speckle
  for (let i = 0; i < 3500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const a = Math.random() * 0.045;
    fCtx.fillStyle = `rgba(255,255,255,${a})`;
    fCtx.fillRect(x, y, 1.5, 1.5);
  }

  const floorAlbedo = new THREE.CanvasTexture(floorCanvas);
  floorAlbedo.colorSpace = THREE.SRGBColorSpace;
  floorAlbedo.anisotropy = maxAnisotropy;

  const floorRoughCanvas = document.createElement("canvas");
  floorRoughCanvas.width = 512;
  floorRoughCanvas.height = 512;
  const frCtx = floorRoughCanvas.getContext("2d")!;
  frCtx.fillStyle = "#b8b8b8";
  frCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const shade = 140 + Math.floor(Math.random() * 80);
    frCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
    frCtx.fillRect(x, y, 3, 3);
  }
  const floorRoughness = new THREE.CanvasTexture(floorRoughCanvas);
  floorRoughness.anisotropy = maxAnisotropy;

  // 4. Soft radial contact shadow plane
  const shadowCanvas = document.createElement("canvas");
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const sCtx = shadowCanvas.getContext("2d")!;
  const sGrad = sCtx.createRadialGradient(128, 128, 18, 128, 128, 122);
  sGrad.addColorStop(0, "rgba(0, 0, 0, 0.85)");
  sGrad.addColorStop(0.45, "rgba(0, 0, 0, 0.45)");
  sGrad.addColorStop(0.8, "rgba(0, 0, 0, 0.12)");
  sGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 256, 256);

  const contactShadow = new THREE.CanvasTexture(shadowCanvas);

  return {
    brushedMetalRoughness,
    brushedMetalBump,
    grilleAlpha,
    grilleBump,
    floorAlbedo,
    floorRoughness,
    contactShadow,
    dispose: () => {
      brushedMetalRoughness.dispose();
      brushedMetalBump.dispose();
      grilleAlpha.dispose();
      grilleBump.dispose();
      floorAlbedo.dispose();
      floorRoughness.dispose();
      contactShadow.dispose();
    },
  };
}
