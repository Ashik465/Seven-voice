import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";
import { createStudioTextures } from "../scene/textures";
import { buildStudioMicrophoneRig } from "../scene/buildMicrophoneRig";

export type StageCameraPreset = "studio" | "hero" | "capsule" | "wide";

export interface StudioStage3DProps {
  accentHex: string;
  isPlaying: boolean;
  isRecording: boolean;
  isGenerating: boolean;
  zenMode: boolean;
  cameraPreset: StageCameraPreset;
  analyserRef: React.RefObject<AnalyserNode | null>;
}

// Pre-allocated scratch math helpers at module scope (zero GC in render loop)
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _targetColor = new THREE.Color();
const _currentColor = new THREE.Color(0xe09f3e);
const _barColor = new THREE.Color();
const _desiredCamPos = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();

function getPresetPose(preset: StageCameraPreset, zenMode: boolean): {
  pos: [number, number, number];
  target: [number, number, number];
} {
  if (!zenMode && preset === "studio") {
    // Shifts camera target slightly left so the 3D condenser rig frames cleanly in the right open stage pane
    return {
      pos: [-0.85, 1.95, 4.35],
      target: [-1.15, 1.15, 0],
    };
  }
  switch (preset) {
    case "capsule":
      return {
        pos: [0.95, 2.08, 1.55],
        target: [0, 1.72, 0.08],
      };
    case "wide":
      return {
        pos: [2.85, 2.55, 4.65],
        target: [0, 1.05, 0],
      };
    case "hero":
    default:
      return {
        pos: [1.35, 1.95, 3.65],
        target: [0, 1.25, 0],
      };
  }
}

export function StudioStage3D({
  accentHex,
  isPlaying,
  isRecording,
  isGenerating,
  zenMode,
  cameraPreset,
  analyserRef,
}: StudioStage3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglLost, setWebglLost] = useState(false);

  // Store reactive state in ref so WebGL renderer mounts ONCE and never resets on React updates
  const stateRef = useRef({
    accentHex,
    isPlaying,
    isRecording,
    isGenerating,
    zenMode,
    cameraPreset,
    transitionActive: false,
  });

  useEffect(() => {
    const prev = stateRef.current;
    const poseChanged = prev.zenMode !== zenMode || prev.cameraPreset !== cameraPreset;
    stateRef.current = {
      accentHex,
      isPlaying,
      isRecording,
      isGenerating,
      zenMode,
      cameraPreset,
      transitionActive: poseChanged ? true : prev.transitionActive,
    };
  }, [accentHex, isPlaying, isRecording, isGenerating, zenMode, cameraPreset]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL (SwiftShader / llvmpipe / WARP) from GPU renderer string
    const isSoftwareGl = (() => {
      const probeCanvas = document.createElement("canvas");
      const gl = probeCanvas.getContext("webgl2");
      if (!gl) return true;
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const bgHex = 0x090a0e;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.088);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 45);
    const initialPose = getPresetPose(stateRef.current.cameraPreset, stateRef.current.zenMode);
    camera.position.set(...initialPose.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: "high-performance",
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const handleContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener("webglcontextlost", handleContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", handleContextRestored);

    // Procedural Studio IBL via RoomEnvironment + PMREMGenerator (always enabled)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.72;
    pmremGenerator.dispose();

    // --- 3-Point Warm/Cool Studio Lighting Rig ---
    const keyLight = new THREE.DirectionalLight(0xffe4c4, 2.35);
    keyLight.position.set(3.2, 5.4, 3.6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 14;
    keyLight.shadow.camera.left = -3.4;
    keyLight.shadow.camera.right = 3.4;
    keyLight.shadow.camera.top = 3.4;
    keyLight.shadow.camera.bottom = -3.4;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    // Cool sky/ground hemisphere fill for metallic shadow readability
    const hemiFill = new THREE.HemisphereLight(0x7c98be, 0x0f1219, 0.85);
    scene.add(hemiFill);

    // Warm rim/backlight to trace microphone capsule silhouette
    const rimLight = new THREE.DirectionalLight(0xf3b355, 1.35);
    rimLight.position.set(-3.4, 3.1, -3.2);
    scene.add(rimLight);

    // Softbox specular strip light (skipped on software WebGL for smoothness)
    let softboxLight: THREE.RectAreaLight | null = null;
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      softboxLight = new THREE.RectAreaLight(0xfff1dc, 3.2, 2.6, 1.1);
      softboxLight.position.set(-2.2, 2.6, 2.4);
      softboxLight.lookAt(0, 1.35, 0);
      scene.add(softboxLight);
    }

    // Build Procedural Textures & Composite 11-Part Studio Microphone Rig
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textures = createStudioTextures(maxAniso);
    const rig = buildStudioMicrophoneRig(textures, isSoftwareGl);
    scene.add(rig.root);

    // Damped OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialPose.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.minDistance = 1.65;
    controls.maxDistance = 8.2;
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.update();

    // Cancel scripted camera transition immediately when user interacts
    const onControlStart = () => {
      stateRef.current.transitionActive = false;
    };
    controls.addEventListener("start", onControlStart);

    // Pre-warm shaders on hardware GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Reusable buffers for audio spectrum smoothing
    const smoothedBins = new Float32Array(rig.spectrumCount);
    let freqData: Uint8Array<ArrayBuffer> | null = null;

    const clock = new THREE.Clock();
    let elapsed = 0;
    let frameId = 0;
    let disposed = false;

    const handleResize = () => {
      if (!mountRef.current || disposed) return;
      const w = mountRef.current.clientWidth || window.innerWidth;
      const h = mountRef.current.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", handleResize);

    // Software WebGL frame pacing via fenceSync + 80ms cooldown (never setTimeout right after render)
    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;

      const dt = Math.min(clock.getDelta(), 0.05);
      elapsed += dt;

      const s = stateRef.current;

      // 1. Smoothly damp accent color toward active voice / recording hue
      const desiredHex = s.isRecording ? "#ef4444" : s.accentHex || "#e09f3e";
      _targetColor.set(desiredHex);
      const colorAlpha = 1 - Math.exp(-5.5 * dt);
      _currentColor.lerp(_targetColor, colorAlpha);
      rig.haloMaterial.color.copy(_currentColor);
      rig.haloMaterial.emissive.copy(_currentColor);
      rig.ledMaterial.color.copy(_currentColor);
      rig.ledMaterial.emissive.copy(_currentColor);

      // 2. Smooth scripted camera preset transitions (canceled on user orbit)
      if (s.transitionActive) {
        const pose = getPresetPose(s.cameraPreset, s.zenMode);
        _desiredCamPos.set(...pose.pos);
        _desiredTarget.set(...pose.target);

        const camLerp = 1 - Math.exp(-5.2 * dt);
        camera.position.lerp(_desiredCamPos, camLerp);
        controls.target.lerp(_desiredTarget, camLerp);

        if (
          camera.position.distanceToSquared(_desiredCamPos) < 0.0004 &&
          controls.target.distanceToSquared(_desiredTarget) < 0.0004
        ) {
          s.transitionActive = false;
        }
      }

      controls.update();

      // 3. Read live audio FFT bins if playing or recording
      const analyser = analyserRef.current;
      let averageEnergy = 0;

      if (analyser && (s.isPlaying || s.isRecording)) {
        if (!freqData || freqData.length !== analyser.frequencyBinCount) {
          freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        }
        analyser.getByteFrequencyData(freqData);
        const usableBins = Math.min(freqData.length, 96);
        let sum = 0;
        for (let i = 0; i < rig.spectrumCount; i++) {
          // Symmetrical acoustic distribution around the 360° ring
          const mirrorIdx =
            i < rig.spectrumCount / 2 ? i : rig.spectrumCount - 1 - i;
          const binIdx = Math.min(
            usableBins - 1,
            Math.floor((mirrorIdx / (rig.spectrumCount / 2)) * (usableBins * 0.72))
          );
          const raw = freqData[binIdx] / 255;
          sum += raw;
          const targetH = 0.1 + Math.pow(raw, 1.25) * 1.38;
          smoothedBins[i] = THREE.MathUtils.damp(smoothedBins[i], targetH, 12, dt);
        }
        averageEnergy = sum / rig.spectrumCount;
      } else {
        // Calm, organic acoustic breathing when idle or synthesizing
        const speedMult = s.isGenerating ? 3.2 : 1.05;
        const ampMult = s.isGenerating ? 0.34 : 0.095;
        for (let i = 0; i < rig.spectrumCount; i++) {
          const angle = rig.spectrumAngles[i];
          const wave =
            0.5 +
            0.35 * Math.sin(angle * 3 + elapsed * speedMult) +
            0.15 * Math.cos(angle * 5 - elapsed * speedMult * 1.4);
          const targetH = 0.08 + wave * ampMult;
          smoothedBins[i] = THREE.MathUtils.damp(smoothedBins[i], targetH, 6, dt);
        }
        averageEnergy = s.isGenerating ? 0.32 : 0.06;
      }

      // 4. Update 48 InstancedMesh Acoustic Spectrum Pillars
      for (let i = 0; i < rig.spectrumCount; i++) {
        const h = smoothedBins[i];
        const x = rig.spectrumBasePositions[i * 3];
        const y = rig.spectrumBasePositions[i * 3 + 1];
        const z = rig.spectrumBasePositions[i * 3 + 2];
        const angle = rig.spectrumAngles[i];

        _pos.set(x, y, z);
        _euler.set(0, -angle, 0);
        _quat.setFromEuler(_euler);
        _scale.set(1, h, 1);
        _mat4.compose(_pos, _quat, _scale);
        rig.spectrumMesh.setMatrixAt(i, _mat4);

        const intensity = Math.min(1.4, 0.38 + h * 0.78);
        _barColor.copy(_currentColor).multiplyScalar(intensity);
        rig.spectrumMesh.setColorAt(i, _barColor);
      }
      rig.spectrumMesh.instanceMatrix.needsUpdate = true;
      if (rig.spectrumMesh.instanceColor) {
        rig.spectrumMesh.instanceColor.needsUpdate = true;
      }

      // 5. Subtle mechanical response on suspended condenser capsule & halo glow
      rig.haloMaterial.emissiveIntensity = THREE.MathUtils.damp(
        rig.haloMaterial.emissiveIntensity,
        0.95 + averageEnergy * 2.8,
        8,
        dt
      );
      rig.micAssembly.rotation.y = Math.sin(elapsed * 0.45) * 0.04;
      rig.micAssembly.position.y = 1.38 + Math.sin(elapsed * 1.1) * 0.008;
      rig.capsuleDiaphragm.position.z = Math.sin(elapsed * 18) * averageEnergy * 0.006;

      // 6. Gentle atmospheric studio dust motes
      for (let i = 0; i < rig.dustCount; i++) {
        const bx = rig.dustSeeds[i * 4];
        const by = rig.dustSeeds[i * 4 + 1];
        const bz = rig.dustSeeds[i * 4 + 2];
        const ph = rig.dustSeeds[i * 4 + 3];

        _pos.set(
          bx + Math.sin(elapsed * 0.25 + ph) * 0.16,
          by + Math.cos(elapsed * 0.32 + ph * 1.3) * 0.12,
          bz + Math.cos(elapsed * 0.22 + ph) * 0.16
        );
        _euler.set(elapsed * 0.3 + ph, elapsed * 0.4, 0);
        _quat.setFromEuler(_euler);
        const sVal = 0.65 + 0.35 * Math.sin(elapsed * 1.1 + ph);
        _scale.setScalar(sVal);
        _mat4.compose(_pos, _quat, _scale);
        rig.dustMesh.setMatrixAt(i, _mat4);
      }
      rig.dustMesh.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener("resize", handleResize);
      controls.removeEventListener("start", onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener("webglcontextlost", handleContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", handleContextRestored);
      rig.dispose();
      textures.dispose();
      envTarget.dispose();
      if (softboxLight) scene.remove(softboxLight);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [analyserRef]);

  return (
    <div className="fixed inset-0 w-screen h-screen z-0 overflow-hidden bg-[#090a0e]">
      <div ref={mountRef} className="w-full h-full" />
      {webglLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#090a0e] text-sm text-[#9aa0b0]">
          Restoring 3D studio acoustic stage...
        </div>
      )}
    </div>
  );
}
