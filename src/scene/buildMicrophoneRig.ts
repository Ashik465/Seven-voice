import * as THREE from "three";
import type { ProceduralTextureSet } from "./textures";

export interface MicrophoneRigHandles {
  root: THREE.Group;
  micAssembly: THREE.Group;
  capsuleDiaphragm: THREE.Mesh;
  haloMaterial: THREE.MeshStandardMaterial;
  ledMaterial: THREE.MeshStandardMaterial;
  spectrumMesh: THREE.InstancedMesh;
  spectrumCount: number;
  spectrumBasePositions: Float32Array;
  spectrumAngles: Float32Array;
  dustMesh: THREE.InstancedMesh;
  dustCount: number;
  dustSeeds: Float32Array;
  dispose: () => void;
}

/**
 * Builds a composite 11-part procedural Large-Diaphragm Studio Condenser Microphone
 * anchored at bottom-center (y = 0) flush on the studio acoustic plinth, surrounded by
 * a 48-pillar InstancedMesh acoustic spectrum amphitheater and floating studio motes.
 */
export function buildStudioMicrophoneRig(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean
): MicrophoneRigHandles {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // --- Calibrated PBR Materials (varied roughness >= 0.25 across adjacent parts) ---
  const matAnodizedObsidian = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1a1d26,
      metalness: 0.72,
      roughness: 0.44,
      roughnessMap: textures.brushedMetalRoughness,
      bumpMap: textures.brushedMetalBump,
      bumpScale: 0.004,
      clearcoat: 0.2,
      clearcoatRoughness: 0.45,
    })
  );

  const matBrushedSteel = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x8d95a6,
      metalness: 0.92,
      roughness: 0.22,
      roughnessMap: textures.brushedMetalRoughness,
      bumpMap: textures.brushedMetalBump,
      bumpScale: 0.003,
      anisotropy: 0.7,
    })
  );

  const matBrushedBrass = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xdca144,
      metalness: 0.95,
      roughness: 0.16,
      roughnessMap: textures.brushedMetalRoughness,
      anisotropy: 0.8,
    })
  );

  const matElastomerRubber = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x121318,
      metalness: 0.04,
      roughness: 0.88,
    })
  );

  const matGrilleScreen = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xb9bec9,
      metalness: 0.88,
      roughness: 0.26,
      alphaMap: textures.grilleAlpha,
      bumpMap: textures.grilleBump,
      bumpScale: 0.012,
      transparent: true,
      alphaTest: 0.28,
      side: THREE.DoubleSide,
    })
  );

  const matGoldDiaphragm = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xf4b942,
      metalness: 0.98,
      roughness: 0.12,
      emissive: new THREE.Color(0x523109),
      emissiveIntensity: 0.35,
    })
  );

  const matPopMesh = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x171920,
      metalness: 0.1,
      roughness: 0.82,
      alphaMap: textures.grilleAlpha,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );

  const haloMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe09f3e,
      emissive: new THREE.Color(0xe09f3e),
      emissiveIntensity: 1.4,
      roughness: 0.25,
      metalness: 0.2,
    })
  );

  const ledMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe09f3e,
      emissive: new THREE.Color(0xe09f3e),
      emissiveIntensity: 2.0,
      roughness: 0.15,
      metalness: 0.1,
    })
  );

  const root = new THREE.Group();

  // --- Studio Acoustic Pedestal Floor & Contact Shadow ---
  const floorGeo = trackGeo(new THREE.CircleGeometry(9.5, 64));
  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.floorAlbedo,
      roughnessMap: textures.floorRoughness,
      roughness: 0.78,
      metalness: 0.14,
    })
  );
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = 0;
  floorMesh.receiveShadow = !isSoftwareGl;
  root.add(floorMesh);

  // Soft radial contact shadow directly under mic base (offset by 0.004 to prevent Z-fighting)
  const contactGeo = trackGeo(new THREE.PlaneGeometry(2.4, 2.4));
  const contactMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    })
  );
  const contactPlane = new THREE.Mesh(contactGeo, contactMat);
  contactPlane.rotation.x = -Math.PI / 2;
  contactPlane.position.y = 0.005;
  root.add(contactPlane);

  // --- Distant Studio Acoustic Diffuser Baffles (soft perimeter framing) ---
  const baffleGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.6, 0.42));
  const baffleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x131620,
      roughness: 0.85,
      metalness: 0.12,
    })
  );
  const baffleCount = 18;
  const baffleInst = new THREE.InstancedMesh(baffleGeo, baffleMat, baffleCount);
  const bMat4 = new THREE.Matrix4();
  const bPos = new THREE.Vector3();
  const bQuat = new THREE.Quaternion();
  const bScale = new THREE.Vector3();
  const bEuler = new THREE.Euler();
  for (let i = 0; i < baffleCount; i++) {
    const t = i / (baffleCount - 1);
    const angle = Math.PI * 0.18 + t * Math.PI * 0.64; // Back arc
    const radius = 5.6;
    const hScale = 0.75 + Math.sin(t * Math.PI) * 0.55;
    bPos.set(Math.cos(angle) * radius, 1.3 * hScale, -Math.sin(angle) * radius);
    bEuler.set(0, angle + Math.PI / 2, 0);
    bQuat.setFromEuler(bEuler);
    bScale.set(1, hScale, 1);
    bMat4.compose(bPos, bQuat, bScale);
    baffleInst.setMatrixAt(i, bMat4);
  }
  baffleInst.instanceMatrix.needsUpdate = true;
  baffleInst.computeBoundingSphere();
  root.add(baffleInst);

  // =========================================================================
  // COMPOSITE 11-PART STUDIO CONDENSER MICROPHONE RIG (anchored at y = 0)
  // =========================================================================
  const micRig = new THREE.Group();
  root.add(micRig);

  // Part 1: Elastomer isolation base pad flush with ground (y = 0..0.025)
  const padGeo = trackGeo(new THREE.CylinderGeometry(0.68, 0.7, 0.025, 48));
  const padMesh = new THREE.Mesh(padGeo, matElastomerRubber);
  padMesh.position.y = 0.0125;
  padMesh.receiveShadow = !isSoftwareGl;
  micRig.add(padMesh);

  // Part 2: Heavy weighted turned-metal desk plinth (LatheGeometry, y = 0.025..0.16)
  const baseProfile = [
    new THREE.Vector2(0.0, 0.025),
    new THREE.Vector2(0.66, 0.025),
    new THREE.Vector2(0.66, 0.065),
    new THREE.Vector2(0.61, 0.115),
    new THREE.Vector2(0.46, 0.138),
    new THREE.Vector2(0.22, 0.155),
    new THREE.Vector2(0.14, 0.175),
    new THREE.Vector2(0.0, 0.175),
  ];
  const baseGeo = trackGeo(new THREE.LatheGeometry(baseProfile, 56));
  const baseMesh = new THREE.Mesh(baseGeo, matAnodizedObsidian);
  baseMesh.castShadow = !isSoftwareGl;
  baseMesh.receiveShadow = !isSoftwareGl;
  micRig.add(baseMesh);

  // Part 3: Recessed luminous acoustic halo ring embedded in plinth chamfer
  const haloGeo = trackGeo(new THREE.TorusGeometry(0.56, 0.014, 16, 72));
  const haloMesh = new THREE.Mesh(haloGeo, haloMaterial);
  haloMesh.rotation.x = Math.PI / 2;
  haloMesh.position.y = 0.125;
  micRig.add(haloMesh);

  // Part 4: Telescoping brushed-steel vertical boom shaft + brass locking collar
  const shaftProfile = [
    new THREE.Vector2(0.0, 0.17),
    new THREE.Vector2(0.072, 0.17),
    new THREE.Vector2(0.072, 0.24),
    new THREE.Vector2(0.052, 0.26),
    new THREE.Vector2(0.052, 0.62),
    new THREE.Vector2(0.068, 0.635),
    new THREE.Vector2(0.068, 0.72),
    new THREE.Vector2(0.042, 0.74),
    new THREE.Vector2(0.042, 0.96),
    new THREE.Vector2(0.0, 0.96),
  ];
  const shaftGeo = trackGeo(new THREE.LatheGeometry(shaftProfile, 36));
  const shaftMesh = new THREE.Mesh(shaftGeo, matBrushedSteel);
  shaftMesh.castShadow = !isSoftwareGl;
  micRig.add(shaftMesh);

  const collarGeo = trackGeo(new THREE.CylinderGeometry(0.074, 0.074, 0.048, 36));
  const collarMesh = new THREE.Mesh(collarGeo, matBrushedBrass);
  collarMesh.position.y = 0.68;
  collarMesh.castShadow = !isSoftwareGl;
  micRig.add(collarMesh);

  // Part 5: Broadcast yoke mount & knurled brass tension thumbscrews
  const yokeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.34, 1.38, 0),
    new THREE.Vector3(-0.33, 1.06, 0),
    new THREE.Vector3(-0.18, 0.94, 0),
    new THREE.Vector3(0.0, 0.92, 0),
    new THREE.Vector3(0.18, 0.94, 0),
    new THREE.Vector3(0.33, 1.06, 0),
    new THREE.Vector3(0.34, 1.38, 0),
  ]);
  const yokeGeo = trackGeo(new THREE.TubeGeometry(yokeCurve, 44, 0.026, 14, false));
  const yokeMesh = new THREE.Mesh(yokeGeo, matAnodizedObsidian);
  yokeMesh.castShadow = !isSoftwareGl;
  micRig.add(yokeMesh);

  const knobGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.04, 24));
  for (const side of [-1, 1]) {
    const knob = new THREE.Mesh(knobGeo, matBrushedBrass);
    knob.rotation.z = Math.PI / 2;
    knob.position.set(side * 0.375, 1.38, 0);
    knob.castShadow = !isSoftwareGl;
    micRig.add(knob);
  }

  // Sub-group for suspended microphone body (allows subtle breathing pitch/vibration)
  const micAssembly = new THREE.Group();
  micAssembly.position.set(0, 1.38, 0);
  micAssembly.rotation.x = 0.06;
  micRig.add(micAssembly);

  // Part 6: Dual-ring elastic spider shock-mount cradle
  const outerRingGeo = trackGeo(new THREE.TorusGeometry(0.285, 0.018, 16, 48));
  const outerRingTop = new THREE.Mesh(outerRingGeo, matBrushedSteel);
  outerRingTop.rotation.x = Math.PI / 2;
  outerRingTop.position.y = 0.09;
  outerRingTop.castShadow = !isSoftwareGl;
  micAssembly.add(outerRingTop);

  const outerRingBot = new THREE.Mesh(outerRingGeo, matBrushedSteel);
  outerRingBot.rotation.x = Math.PI / 2;
  outerRingBot.position.y = -0.14;
  outerRingBot.castShadow = !isSoftwareGl;
  micAssembly.add(outerRingBot);

  // 4 vertical struts + criss-cross elastomer shock suspension bands
  const strutGeo = trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.25, 12));
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const strut = new THREE.Mesh(strutGeo, matAnodizedObsidian);
    strut.position.set(Math.cos(a) * 0.285, -0.025, Math.sin(a) * 0.285);
    micAssembly.add(strut);

    // Elastic suspension cord linking outer shock ring to inner body clamp
    const cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.285, 0.085, Math.sin(a) * 0.285),
      new THREE.Vector3(Math.cos(a + 0.38) * 0.175, -0.025, Math.sin(a + 0.38) * 0.175),
      new THREE.Vector3(Math.cos(a) * 0.285, -0.135, Math.sin(a) * 0.285),
    ]);
    const cordGeo = trackGeo(new THREE.TubeGeometry(cordCurve, 18, 0.008, 8, false));
    const cordMesh = new THREE.Mesh(cordGeo, matElastomerRubber);
    micAssembly.add(cordMesh);
  }

  // Part 7: Machined tapered studio condenser body (LatheGeometry)
  const bodyProfile = [
    new THREE.Vector2(0.0, -0.42),
    new THREE.Vector2(0.085, -0.42), // XLR collar base
    new THREE.Vector2(0.095, -0.34),
    new THREE.Vector2(0.145, -0.28),
    new THREE.Vector2(0.168, -0.12),
    new THREE.Vector2(0.174, 0.18),
    new THREE.Vector2(0.166, 0.24),
    new THREE.Vector2(0.0, 0.24),
  ];
  const bodyGeo = trackGeo(new THREE.LatheGeometry(bodyProfile, 48));
  const bodyMesh = new THREE.Mesh(bodyGeo, matAnodizedObsidian);
  bodyMesh.castShadow = !isSoftwareGl;
  bodyMesh.receiveShadow = !isSoftwareGl;
  micAssembly.add(bodyMesh);

  // Part 8: Brass collar accent rings, XLR connector detail & active studio status bevel
  const trimRingGeo = trackGeo(new THREE.TorusGeometry(0.173, 0.011, 14, 48));
  const upperTrim = new THREE.Mesh(trimRingGeo, matBrushedBrass);
  upperTrim.rotation.x = Math.PI / 2;
  upperTrim.position.y = 0.235;
  micAssembly.add(upperTrim);

  const lowerTrim = new THREE.Mesh(trimRingGeo, matBrushedBrass);
  lowerTrim.rotation.x = Math.PI / 2;
  lowerTrim.scale.setScalar(0.92);
  lowerTrim.position.y = -0.22;
  micAssembly.add(lowerTrim);

  // Recessed front switch plate & subtle status bar
  const badgePlateGeo = trackGeo(new THREE.BoxGeometry(0.095, 0.11, 0.025));
  const badgePlate = new THREE.Mesh(badgePlateGeo, matBrushedSteel);
  badgePlate.position.set(0, 0.05, 0.168);
  micAssembly.add(badgePlate);

  const ledGeo = trackGeo(new THREE.BoxGeometry(0.052, 0.012, 0.012));
  const ledBar = new THREE.Mesh(ledGeo, ledMaterial);
  ledBar.position.set(0, 0.082, 0.181);
  micAssembly.add(ledBar);

  // Part 9: Internal 34mm Gold-Sputtered Dual Condenser Diaphragm Capsule
  const capsuleGroup = new THREE.Group();
  capsuleGroup.position.y = 0.44;
  micAssembly.add(capsuleGroup);

  const capsulePedestalGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.048, 0.14, 24));
  const capsulePedestal = new THREE.Mesh(capsulePedestalGeo, matBrushedSteel);
  capsulePedestal.position.y = -0.14;
  capsuleGroup.add(capsulePedestal);

  const diaphragmGeo = trackGeo(new THREE.CylinderGeometry(0.098, 0.098, 0.036, 40));
  const capsuleDiaphragm = new THREE.Mesh(diaphragmGeo, matGoldDiaphragm);
  capsuleDiaphragm.rotation.x = Math.PI / 2;
  capsuleGroup.add(capsuleDiaphragm);

  const capsuleRimGeo = trackGeo(new THREE.TorusGeometry(0.102, 0.012, 12, 36));
  const capsuleRim = new THREE.Mesh(capsuleRimGeo, matBrushedBrass);
  capsuleGroup.add(capsuleRim);

  // Part 10: Woven Acoustic Headbasket Grille + Structural Side Ribs
  const grilleProfile = [
    new THREE.Vector2(0.165, 0.24),
    new THREE.Vector2(0.172, 0.34),
    new THREE.Vector2(0.174, 0.50),
    new THREE.Vector2(0.156, 0.61),
    new THREE.Vector2(0.108, 0.68),
    new THREE.Vector2(0.045, 0.715),
    new THREE.Vector2(0.0, 0.722),
  ];
  const grilleGeo = trackGeo(new THREE.LatheGeometry(grilleProfile, 44));
  const grilleMesh = new THREE.Mesh(grilleGeo, matGrilleScreen);
  grilleMesh.renderOrder = 2;
  micAssembly.add(grilleMesh);

  // Structural arched frame ribs over headbasket
  const ribCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.172, 0.24, 0),
    new THREE.Vector3(-0.178, 0.48, 0),
    new THREE.Vector3(-0.125, 0.675, 0),
    new THREE.Vector3(0.0, 0.728, 0),
    new THREE.Vector3(0.125, 0.675, 0),
    new THREE.Vector3(0.178, 0.48, 0),
    new THREE.Vector3(0.172, 0.24, 0),
  ]);
  const ribGeo = trackGeo(new THREE.TubeGeometry(ribCurve, 40, 0.013, 12, false));
  const ribMesh = new THREE.Mesh(ribGeo, matBrushedSteel);
  ribMesh.castShadow = !isSoftwareGl;
  micAssembly.add(ribMesh);

  const equatorRingGeo = trackGeo(new THREE.TorusGeometry(0.176, 0.009, 12, 48));
  const equatorRing = new THREE.Mesh(equatorRingGeo, matBrushedBrass);
  equatorRing.rotation.x = Math.PI / 2;
  equatorRing.position.y = 0.44;
  micAssembly.add(equatorRing);

  // Part 11: Curved Gooseneck Arm + Studio Dual-Layer Pop Filter
  const gooseneckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.045, 0.78, 0.02),
    new THREE.Vector3(-0.34, 0.84, 0.16),
    new THREE.Vector3(-0.46, 1.18, 0.34),
    new THREE.Vector3(-0.28, 1.56, 0.44),
    new THREE.Vector3(-0.16, 1.78, 0.42),
  ]);
  const gooseneckGeo = trackGeo(new THREE.TubeGeometry(gooseneckCurve, 36, 0.014, 12, false));
  const gooseneckMesh = new THREE.Mesh(gooseneckGeo, matElastomerRubber);
  gooseneckMesh.castShadow = !isSoftwareGl;
  micRig.add(gooseneckMesh);

  const popGroup = new THREE.Group();
  popGroup.position.set(0.0, 1.82, 0.46);
  popGroup.rotation.y = -0.14;
  popGroup.rotation.x = 0.06;
  micRig.add(popGroup);

  const popHoopGeo = trackGeo(new THREE.TorusGeometry(0.24, 0.014, 14, 48));
  const popHoop = new THREE.Mesh(popHoopGeo, matAnodizedObsidian);
  popHoop.castShadow = !isSoftwareGl;
  popGroup.add(popHoop);

  const popBrassEdgeGeo = trackGeo(new THREE.TorusGeometry(0.228, 0.005, 10, 48));
  const popBrassEdge = new THREE.Mesh(popBrassEdgeGeo, matBrushedBrass);
  popGroup.add(popBrassEdge);

  const popScreenGeo = trackGeo(new THREE.CircleGeometry(0.226, 40));
  const popScreen = new THREE.Mesh(popScreenGeo, matPopMesh);
  popScreen.renderOrder = 3;
  popGroup.add(popScreen);

  // =========================================================================
  // 48-PILLAR INSTANCED ACOUSTIC SPECTRUM AMPHITHEATER (Audio-Reactive)
  // =========================================================================
  const spectrumCount = 48;
  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.055, 1.0, 0.055));
  // Anchor pillar geometry at bottom-center so scale.y grows upward from floor cleanly
  pillarGeo.translate(0, 0.5, 0);
  const pillarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.3,
      metalness: 0.65,
      emissive: new THREE.Color(0x2d1b06),
      emissiveIntensity: 0.45,
    })
  );

  const spectrumMesh = new THREE.InstancedMesh(pillarGeo, pillarMat, spectrumCount);
  spectrumMesh.frustumCulled = false; // Dynamic per-frame scaling

  const spectrumBasePositions = new Float32Array(spectrumCount * 3);
  const spectrumAngles = new Float32Array(spectrumCount);
  const initMat = new THREE.Matrix4();
  const initPos = new THREE.Vector3();
  const initQuat = new THREE.Quaternion();
  const initScale = new THREE.Vector3(1, 0.14, 1);
  const initEuler = new THREE.Euler();
  const initColor = new THREE.Color();

  for (let i = 0; i < spectrumCount; i++) {
    const angle = (i / spectrumCount) * Math.PI * 2;
    const radius = 1.62;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    spectrumBasePositions[i * 3] = x;
    spectrumBasePositions[i * 3 + 1] = 0.01;
    spectrumBasePositions[i * 3 + 2] = z;
    spectrumAngles[i] = angle;

    initPos.set(x, 0.01, z);
    initEuler.set(0, -angle, 0);
    initQuat.setFromEuler(initEuler);
    initMat.compose(initPos, initQuat, initScale);
    spectrumMesh.setMatrixAt(i, initMat);

    // Subtle tonal variation around the acoustic ring
    const tint = 0.72 + 0.28 * Math.sin(angle * 2);
    initColor.setRGB(0.88 * tint, 0.62 * tint, 0.25 * tint);
    spectrumMesh.setColorAt(i, initColor);
  }
  spectrumMesh.instanceMatrix.needsUpdate = true;
  if (spectrumMesh.instanceColor) spectrumMesh.instanceColor.needsUpdate = true;
  spectrumMesh.computeBoundingSphere();
  root.add(spectrumMesh);

  // =========================================================================
  // 36 INSTANCED FLOATING ACOUSTIC STUDIO MOTES
  // =========================================================================
  const dustCount = 36;
  const dustGeo = trackGeo(new THREE.OctahedronGeometry(0.012, 0));
  const dustMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf4cf8e,
      transparent: true,
      opacity: 0.35,
    })
  );
  const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
  dustMesh.frustumCulled = false;

  const dustSeeds = new Float32Array(dustCount * 4);
  for (let i = 0; i < dustCount; i++) {
    dustSeeds[i * 4] = (Math.random() - 0.5) * 4.4; // x
    dustSeeds[i * 4 + 1] = 0.25 + Math.random() * 2.6; // y
    dustSeeds[i * 4 + 2] = (Math.random() - 0.5) * 4.4; // z
    dustSeeds[i * 4 + 3] = Math.random() * Math.PI * 2; // phase
  }
  root.add(dustMesh);

  return {
    root,
    micAssembly,
    capsuleDiaphragm,
    haloMaterial,
    ledMaterial,
    spectrumMesh,
    spectrumCount,
    spectrumBasePositions,
    spectrumAngles,
    dustMesh,
    dustCount,
    dustSeeds,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
