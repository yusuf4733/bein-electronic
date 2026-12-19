/**
 * Shared Three.js r187 WebGPU / WebGL2 + Meshopt + Dark Studio Specular PMREM Engine Factory.
 * - Prefers Three.js r187 WebGPURenderer (automatic WebGPU -> WebGL2 backend selection + TSL shader support).
 * - Uses ACESFilmicToneMapping + high-contrast obsidian studio softbox reflection environment (material-specific intensity).
 * - Procedural brushed dark silver anodized CNC aluminum maps + seamless obsidian radial spotlight studio floor.
 * - Zero CDN: loads MeshoptDecoder strictly from /vendor/three/.
 */
import * as THREE from "three/webgpu";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

let sharedGltfLoader = null;

let sharedBrushedMaps = null;
let sharedGpuDevice = null;
let webgpuProbePromise = null;

async function probeHardwareWebGPU() {
  if (!webgpuProbePromise) {
    webgpuProbePromise = (async () => {
      if (typeof navigator === "undefined" || !navigator.gpu) {
        return { useNativeWebGPU: false, reason: "no-navigator-gpu" };
      }
      try {
        const adapter = await navigator.gpu.requestAdapter({ featureLevel: "compatibility" });
        if (!adapter) return { useNativeWebGPU: false, reason: "no-adapter" };
        const info = adapter.info || {};
        const fingerprint = `${info.vendor || ""} ${info.architecture || ""} ${info.device || ""} ${info.description || ""}`.toLowerCase();
        const isSoftware = Boolean(
          adapter.isFallbackAdapter ||
            info.isFallbackAdapter ||
            /swiftshader|llvmpipe|lavapipe|software|microsoft basic render/.test(fingerprint)
        );
        return {
          useNativeWebGPU: !isSoftware,
          reason: isSoftware ? `software-adapter(${fingerprint.trim() || "fallback"})` : `hardware-gpu(${fingerprint.trim() || "native"})`,
        };
      } catch {
        return { useNativeWebGPU: false, reason: "adapter-probe-failed" };
      }
    })();
  }
  return webgpuProbePromise;
}

export function getGltfLoader() {
  if (!sharedGltfLoader) {
    sharedGltfLoader = new GLTFLoader();
    sharedGltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedGltfLoader;
}

export async function createStudioRenderer(container, opts = {}) {
  const width = Math.max(240, container.clientWidth || window.innerWidth || 1280);
  const height = Math.max(200, container.clientHeight || 560);
  const maxDpr = opts.maxDpr || 1.5;
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  const params = new URLSearchParams(window.location.search);
  const forceWebGL2Param = params.get("backend") === "webgl2";

  let renderer = null;
  let backendType = "webgl2";
  let isNodeRenderer = false;

  if (typeof THREE.WebGPURenderer === "function") {
    try {
      const gpuProbe = forceWebGL2Param
        ? { useNativeWebGPU: false, reason: "query-override" }
        : await probeHardwareWebGPU();

      const forceWebGL = !gpuProbe.useNativeWebGPU && params.get("backend") !== "webgpu";
      const candidate = new THREE.WebGPURenderer({
        antialias: true,
        alpha: Boolean(opts.alpha),
        powerPreference: "high-performance",
        forceWebGL,
        canvas: opts.canvas || undefined,
        ...(!forceWebGL && sharedGpuDevice ? { device: sharedGpuDevice } : {}),
      });
      candidate.setPixelRatio(dpr);
      candidate.setSize(width, height, false);
      candidate.toneMapping = THREE.ACESFilmicToneMapping;
      candidate.toneMappingExposure = opts.exposure ?? 1.22;
      await candidate.init();
      renderer = candidate;
      isNodeRenderer = true;
      if (candidate.backend && candidate.backend.isWebGPUBackend) {
        backendType = "webgpu";
        if (!sharedGpuDevice && candidate.backend.device) {
          sharedGpuDevice = candidate.backend.device;
        }
      } else {
        backendType = "webgl2";
      }
    } catch {
      renderer = null;
    }
  }

  if (!renderer) {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: Boolean(opts.alpha),
      powerPreference: "high-performance",
      canvas: opts.canvas || undefined,
    });
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = opts.exposure ?? 1.22;
    backendType = "webgl2";
    isNodeRenderer = false;
  }

  if (!opts.canvas && renderer.domElement.parentElement !== container) {
    container.innerHTML = "";
    container.appendChild(renderer.domElement);
  }

  return { renderer, backendType, isNodeRenderer };
}

// Use the measured lighting map for both metallic assemblies. PMREM
// targets belong to the initialized renderer that generated them.
export async function applyStudioEnvironment(scene,renderer,hdr){
  const source=await new HDRLoader().loadAsync(hdr);
  source.mapping=THREE.EquirectangularReflectionMapping;
  const pmrem=new THREE.PMREMGenerator(renderer);
  scene.environment=pmrem.fromEquirectangular(source).texture;
  scene.environmentIntensity=.78;
  source.dispose();
  pmrem.dispose();
}

/**
 * Procedural fine linear brushed anodized CNC aluminum bump + roughness texture pair.
 */
function getBrushedAnodizedMaps() {
  if (sharedBrushedMaps) return sharedBrushedMaps;

  const size = 256;
  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext("2d");

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext("2d");

  rctx.fillStyle = "#484848";
  rctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, size, size);

  // Deterministic pseudo-random linear micro-machining grain
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < size; y++) {
    const streak = rand();
    const rv = Math.round(56 + streak * 44);
    const bv = Math.round(112 + streak * 32);
    rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rctx.fillRect(0, y, size, 1);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(0, y, size, 1);
  }

  for (let i = 0; i < 420; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const len = 32 + Math.floor(rand() * 140);
    const bright = rand() > 0.5;
    rctx.fillStyle = bright ? "rgba(110,110,110,0.28)" : "rgba(38,38,38,0.28)";
    rctx.fillRect(x, y, len, 1);
    bctx.fillStyle = bright ? "rgba(170,170,170,0.26)" : "rgba(85,85,85,0.26)";
    bctx.fillRect(x, y, len, 1);
  }

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 3);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 3);

  sharedBrushedMaps = { roughnessMap, bumpMap };
  return sharedBrushedMaps;
}

// A projection fit considers all eight corners, including the near edge.
export function fitCamera(camera,dir,target,boxes){
  const u=new THREE.Vector3().crossVectors(camera.up,dir).normalize();
  const v=new THREE.Vector3().crossVectors(dir,u);
  const half=Math.tan(camera.fov*Math.PI/360)*.913;
  let distance=0;
  const point=new THREE.Vector3();
  for(const {center,size,rise=0} of boxes){
    for(let i=0;i<8;i++){
      point.set(((i&1) ? .5 : -.5)*size.x,((i&2) ? .5 : -.5)*size.y+rise,((i&4) ? .5 : -.5)*size.z);
      point.add(center).sub(target);
      distance=Math.max(distance,point.dot(dir)+Math.max(Math.abs(point.dot(u))/camera.aspect,
        Math.abs(point.dot(v)))/half);
    }
  }
  return distance;
}

/**
 * Calibrate PBR materials for dramatic obsidian-studio specular response (material-specific intensity,
 * brushed dark silver anodized CNC aluminum, rich ENIG gold/copper/solder metallic luster).
 */
export function calibrateCleanroomMaterials(root, opts = {}) {
  const { isBoxBuild = false } = opts;
  const brushed = isBoxBuild ? getBrushedAnodizedMaps() : null;

  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    obj.castShadow = false;
    obj.receiveShadow = false;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial)) continue;
      const nm = mat.name || "";

      // Baseline dramatic studio reflection response (>= 1.5)
      mat.envMapIntensity = 1.65;

      if (isBoxBuild && nm === "Mat_B1_Alum_Brushed") {
        // Brushed dark silver anodized CNC aluminum (gunmetal titanium sheen, zero baby-blue cast)
        mat.color.setHex(0x88909c);
        mat.metalness = 0.90;
        mat.roughness = 0.30;
        mat.envMapIntensity = 2.05;
        if (brushed) {
          mat.roughnessMap = brushed.roughnessMap;
          mat.bumpMap = brushed.bumpMap;
          mat.bumpScale = 0.00035;
        }
        if ("clearcoat" in mat) {
          mat.clearcoat = 0.18;
          mat.clearcoatRoughness = 0.24;
        }
      } else if (isBoxBuild && nm === "Mat_B1_Alum_Dark") {
        // Deep charcoal anodized aluminum inlay & end panels
        mat.color.setHex(0x282f3a);
        mat.metalness = 0.86;
        mat.roughness = 0.32;
        mat.envMapIntensity = 1.85;
        if (brushed) {
          mat.bumpMap = brushed.bumpMap;
          mat.bumpScale = 0.0002;
        }
      } else if (/(Gold|ENIG|Copper|Brass)/i.test(nm)) {
        mat.metalness = Math.max(mat.metalness || 0.92, 0.94);
        mat.roughness = isBoxBuild ? Math.min(mat.roughness || .24, .22) : (/AlumCan/i.test(nm) ? .45 : .32);
        mat.envMapIntensity = 2.15;
      } else if (/(Steel|AlumCan|Alum_Can|Lead_Tin|Solder|Nickel|Xtal_Lid)/i.test(nm)) {
        mat.metalness = Math.max(mat.metalness || 0.88, 0.92);
        mat.roughness = isBoxBuild ? Math.min(mat.roughness || .24, .22) : (/AlumCan/i.test(nm) ? .45 : .32);
        mat.envMapIntensity = 2.0;
      } else if (/(PCB_Top|PCB_Bot)/i.test(nm)) {
        // Attenuate only the mask reflection. Preserve baked color, normals and AO.
        mat.envMapIntensity = 1.65 * .8;
        if ("specularIntensity" in mat) mat.specularIntensity = .8;
        if ("clearcoat" in mat) {
          mat.clearcoat = .45 * .8;
          mat.clearcoatRoughness = .32;
        }
      } else if (/(Epoxy|Polymer|Ferrite)/i.test(nm)) {
        mat.roughness = Math.max(0.28, Math.min(mat.roughness || 0.38, 0.44));
        mat.envMapIntensity = 1.55;
      } else if (mat.roughness < 0.08 && mat.metalness < 0.5) {
        mat.roughness = 0.16;
      }

      mat.needsUpdate = true;
    }
  });
}
