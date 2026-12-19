import { installStage } from "./stage.js";
import * as THREE from "three/webgpu";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  createStudioRenderer,
  getGltfLoader,
  applyStudioEnvironment,
  calibrateCleanroomMaterials,
  fitCamera,
} from "./three_engine.js";
import { BOX_LAYER_SPECS } from "./data_content.js";

const routingLayers = [
  ["layer_lid", "CNC Top Lid", "The machined lid protects the board and leaves the relay indicators visible."],
  ["layer_lightpipe_gasket", "LED Light-Pipe & Gasket", "A light pipe guides the LED signals through the lid. The gasket seats along the rim."],
  ["layer_harness", "Internal XH4 Harness", "The internal harness mates with the P4 and P5 XH4 connectors."],
  ["layer_pcb_bein", "BE-CC-01-A3 Routing PCB", "The ATMEGA2560 controls four signal relays and five power relays."],
  ["layer_cnc_base", "5-Axis CNC Base", "Four standoffs align the board with the machined connector openings."]
].map(([id, label, note], i) => ({id, label, note, factor: BOX_LAYER_SPECS[i].factor}));

export class BoxAnatomyScene {
  constructor(opts) {
    this.host = opts.host;
    this.staticFallback = opts.staticFallback;
    this.onProgress = opts.onProgress || (() => {});
    this.onLayerHighlight = opts.onLayerHighlight || (() => {});
    this.onLayers = opts.onLayers || (() => {});
    this.onLayerHover = opts.onLayerHover || (() => {});

    this.visible = false;
    this.disposed = false;
    this.rafId = 0;

    this.motion = matchMedia("(prefers-reduced-motion: reduce)");
    this.phaseMs = 0;
    this.lastAutoFrame = null;
    this.manualOverride = false;
    this.hoverZones = new Set();
    this.pressedPointers = new Set();
    this.inputs = new AbortController();
    this.currentExplode = 0.0;
    this.focusedLayer = null;
    this.hoveredLayer = null;
    this.userOrbited = false;
    this.zoomGoal = null;
    this.cameraGoalPos = null;
    this.cameraGoalTarget = null;

    this.layerEntries = [];
    this.pickMeshes = [];
    this.meshToLayerId = new Map();
    this.explodeSpread = 0.044;
    this.span = 0.14;
    this.height = 0.05;

    this._lerpCam = new THREE.Vector3();
    this._lerpTarget = new THREE.Vector3();
    this._panCenter = new THREE.Vector3();
    this._panDelta = new THREE.Vector3();
    this._panShift = new THREE.Vector3();
    this._camRight = new THREE.Vector3();
    this._camUp = new THREE.Vector3();
    this._camForward = new THREE.Vector3();
    this._raycaster = new THREE.Raycaster();
    this._ptr = new THREE.Vector2();
    this._pointerDown = null;
    this._isPointerDragging = false;
    this._bindMotionInputs();
  }

  async init() {
    let engine;
    try {
      engine = await createStudioRenderer(this.host, { alpha: true, maxDpr: 1.5, exposure: 1.04 });
    } catch (err) {
      this._showStatic();
      return { ready: false, backendType: "static", error: String(err) };
    }

    this.renderer = engine.renderer;
    this.backendType = engine.backendType;
    this.isNodeRenderer = engine.isNodeRenderer;

    this.scene = new THREE.Scene();
    this.scene.background = null;

    const w = Math.max(260, this.host.clientWidth || 1440);
    const h = Math.max(240, this.host.clientHeight || 620);
    // Authoritative tighter 32deg CAD lens for 65-72% viewport enclosure fill
    this.camera = new THREE.PerspectiveCamera(32, w / h, 0.002, 12.0);
    this.defaultCamPos = new THREE.Vector3(0.145, 0.105, 0.175);
    this.defaultTarget = new THREE.Vector3(0.0, 0.022, 0.0);
    this.camera.position.copy(this.defaultCamPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.rotateSpeed = 0.92;
    this.controls.panSpeed = 1.15;
    this.controls.screenSpacePanning = true;
    this.controls.enablePan = true;
    // Wheel zoom handled via smooth damped exponential handler in stage.js
    this.controls.enableZoom = false;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.88;
    this.controls.target.copy(this.defaultTarget);
    this.controls.addEventListener("start", () => {
      this._pauseMotion();
      this.userOrbited = true;
      this.cameraGoalPos = null;
      this.cameraGoalTarget = null;
      this.zoomGoal = null;
    });
    this.controls.addEventListener("change", () => {
      if (this.userOrbited && !this.cameraGoalPos && this.layerEntries.length) {
        this._clampPanTarget(this.explodeSpread * this.currentExplode);
      }
    });
    this.controls.update();

    await applyStudioEnvironment(this.scene, this.renderer, this.files.hdr);
    this._setupLights();
    await this._loadBoxModel();
    this._bindCanvasInteractions();

    this._onResize = () => {
      const rw = Math.max(260, this.host.clientWidth || 1200);
      const rh = Math.max(240, this.host.clientHeight || 560);
      this.camera.aspect = rw / rh;
      this.camera.updateProjectionMatrix();
      this.dirty = true;
      this.renderer.setSize(rw, rh, false);
    };
    window.addEventListener("resize", this._onResize, { passive: true });

    installStage(this, (now, dt) => {
      const auto = !this.motion.matches && !this.manualOverride && !this.focusedLayer;
      clearTimeout(this.holdTimer);
      const hold = auto ? this._advanceMotion(now) : 0;
      const tracking = this._applyLayerSeparation(now * 0.001, dt);
      // A settled assembly needs no GPU work while the cycle holds at either end.
      if (hold && !tracking) {
        this.holdTimer = setTimeout(() => { this.dirty = true; }, hold);
        return false;
      }
      return auto || tracking;
    });

    return {
      ready: true,
      backendType: this.backendType,
      namedLayersFound: this.layerEntries.map((e) => e.id),
      cadErgonomics: {
        enablePan: this.controls.enablePan,
        minPolarAngle: this.controls.minPolarAngle,
        maxPolarAngle: this.controls.maxPolarAngle,
        minDistance: this.controls.minDistance,
        maxDistance: this.controls.maxDistance,
        span: this.span,
        fov: this.camera.fov,
      },
    };
  }

  syncVisibility() {
    if (!this.host) return;
    const r = this.host.getBoundingClientRect();
    this.visible = r.bottom > 0 && r.top < innerHeight;
    this.dirty = true;
  }

  _showStatic() {
    this.host.style.display = "none";
    if (this.staticFallback) this.staticFallback.classList.add("is-active");
  }

  _setupLights() {
    // Deep obsidian studio hemisphere fill (never washes out brushed CNC metal)
    this.scene.add(new THREE.HemisphereLight(0x3a4659, 0x10141c, 0.42));

    // 1. High-contrast warm-white key light for gleaming brushed CNC chamfers & anodized ribs
    const key = new THREE.DirectionalLight(0xfff6ea, 3.6);
    key.position.set(0.28, 0.38, 0.24);
    this.scene.add(key);

    // 2. Crisp neutral-titanium architectural rim light (zero baby-blue wash)
    this.edgeRim = new THREE.DirectionalLight(0xe0eaf8, 2.55);
    this.edgeRim.position.set(-0.28, 0.18, -0.24);
    this.scene.add(this.edgeRim);

    // 3. Subtle warm copper-amber side bounce to accentuate internal gold standoffs & copper PCBs
    const bounce = new THREE.DirectionalLight(0xf6dec4, 0.95);
    bounce.position.set(-0.18, 0.10, 0.24);
    this.scene.add(bounce);

    // 4. Soft under-fill so inspecting the underside (polar > PI/2) reveals machined base & rear connectors cleanly
    const underFill = new THREE.DirectionalLight(0xd7e3f4, 1.15);
    underFill.position.set(0.14, -0.34, -0.22);
    this.scene.add(underFill);
  }

  async _loadBoxModel() {
    const loader = getGltfLoader();
    const gltf = await loader.loadAsync(this.files.box);
    this.boxRoot = gltf.scene;
    calibrateCleanroomMaterials(this.boxRoot, { isBoxBuild: true });

    const rawBox = new THREE.Box3().setFromObject(this.boxRoot);
    const rawCenter = rawBox.getCenter(new THREE.Vector3());
    const rawSize = rawBox.getSize(new THREE.Vector3());
    this.boxRoot.position.set(-rawCenter.x, -rawBox.min.y, -rawCenter.z);
    this.scene.add(this.boxRoot);
    this.boxRoot.updateMatrixWorld(true);

    this.span = Math.max(rawSize.x, rawSize.z);
    this.height = rawSize.y;
    this.explodeSpread = this.span * 0.26;

    // Wide CAD zoom range: true macro close-up (0.18*span) to wide pull-back (3.4*span)
    this.controls.minDistance = this.span * 0.18;
    this.controls.maxDistance = this.span * 3.4;

    this.ghost = new THREE.MeshBasicMaterial({
      color: 0x536273,
      opacity: 0.16,
      transparent: true,
      depthWrite: false,
    });
    const legacy = ["layer_lid", "layer_pcb_top", "layer_harness", "layer_pcb_bottom", "layer_base"];
    const routing = routingLayers.every(spec => this.boxRoot.getObjectByName(spec.id));
    const specs = routing ? routingLayers : BOX_LAYER_SPECS;
    this.onLayers(specs, routing);
    this.host.setAttribute("aria-label", routing ? "BE-CC-01-A3 five-layer CNC enclosure" : "Interactive reference enclosure");
    for (const [i, spec] of specs.entries()) {
      const node = this.boxRoot.getObjectByName(spec.id) || this.boxRoot.getObjectByName(legacy[i]);
      if (!node) throw Error("Missing box layer " + spec.id);
      const surfaces = [];
      node.traverse((mesh) => {
        if (mesh.isMesh) {
          surfaces.push([mesh, mesh.material]);
          this.pickMeshes.push(mesh);
          this.meshToLayerId.set(mesh, spec.id);
        }
      });
      const box = new THREE.Box3().setFromObject(node, true);
      this.layerEntries.push({
        ...spec,
        node,
        surfaces,
        hoverLift: 0,
        center: box.getCenter(new THREE.Vector3()),
        size: box.getSize(new THREE.Vector3()),
        base: node.getWorldPosition(new THREE.Vector3()),
      });
    }

    const lid = this.layerEntries[0];
    const mounts = [[], [], [], []];
    for (const [mesh, material] of lid.surfaces) {
      if (!/screw|torx|bolt|steel/i.test(mesh.name + " " + material.name)) continue;
      const attr = mesh.geometry.attributes.position;
      for (let j = 0; j < attr.count; j++) {
        const v = new THREE.Vector3().fromBufferAttribute(attr, j).applyMatrix4(mesh.matrixWorld);
        if (Math.abs(v.x) > 0.32 * lid.size.x && Math.abs(v.z) > 0.30 * lid.size.z) {
          mounts[(v.x > 0 ? 1 : 0) + (v.z > 0 ? 2 : 0)].push(v);
        }
      }
    }
    this.guides = new THREE.Group();
    const line = new THREE.LineBasicMaterial({ color: 0x347aff, transparent: true, opacity: 0.65 });
    mounts.forEach((pts, i) => {
      const centre = pts.length
        ? new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3())
        : new THREE.Vector3((i % 2 ? 1 : -1) * lid.size.x * 0.44, 0, (i > 1 ? 1 : -1) * lid.size.z * 0.42);
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(centre.x, 0, centre.z),
        new THREE.Vector3(centre.x, 1, centre.z),
      ]);
      this.guides.add(new THREE.Line(g, line));
    });
    this.scene.add(this.guides);
    this.mountSamples = mounts.map((m) => m.length);

    this._focus(this.focusedLayer);
    this._applyLayerSeparation(0, 2);
    this.controls.update();
  }

  pickWorldPoint(clientX, clientY) {
    if (!this.layerEntries.length || !this.renderer) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    this._ptr.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this._raycaster.setFromCamera(this._ptr, this.camera);
    const meshes = [];
    for (const l of this.layerEntries) l.node.traverse(c => { if (c.isMesh && c.visible) meshes.push(c); });
    const hits = this._raycaster.intersectObjects(meshes, false);
    return hits.length ? hits[0].point.clone() : null;
  }

  _pickLayerAtClient(clientX, clientY) {
    if (!this.renderer || !this.pickMeshes.length) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this._ptr.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this._ptr.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this._raycaster.setFromCamera(this._ptr, this.camera);
    const hits = this._raycaster.intersectObjects(this.pickMeshes, false);
    if (!hits.length) return null;
    for (const hit of hits) {
      const id = this.meshToLayerId.get(hit.object);
      if (id) return id;
    }
    return null;
  }

  _bindCanvasInteractions() {
    const dom = this.renderer.domElement;

    this._onContextMenu = (e) => e.preventDefault();
    this._onPointerDown = (e) => {
      this._isPointerDragging = true;
      if (e.button === 0) {
        this._pointerDown = { x: e.clientX, y: e.clientY, time: performance.now() };
      } else {
        this._pointerDown = null;
      }
    };

    this._onPointerMove = (e) => {
      if (this._isPointerDragging) {
        if (this.hoveredLayer) {
          this.hoveredLayer = null;
          this.onLayerHover(null);
        }
        dom.style.cursor = "grabbing";
        return;
      }
      const hitId = this._pickLayerAtClient(e.clientX, e.clientY);
      if (hitId !== this.hoveredLayer) {
        this.hoveredLayer = hitId;
        this.onLayerHover(hitId);
        this.dirty = true;
      }
      dom.style.cursor = hitId ? "pointer" : "grab";
    };

    this._onPointerUp = (e) => {
      this._isPointerDragging = false;
      const down = this._pointerDown;
      this._pointerDown = null;
      const panMode = this.navMode === "pan" || this._spacePan;
      if (!panMode && e.button === 0 && down) {
        const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        if (dist < 6) {
          const hitId = this._pickLayerAtClient(e.clientX, e.clientY);
          if (hitId) {
            this.focusLayer(hitId);
          }
        }
      }
      if (panMode) {
        dom.style.cursor = "move";
      } else {
        const hoverAfter = this._pickLayerAtClient(e.clientX, e.clientY);
        dom.style.cursor = hoverAfter ? "pointer" : "grab";
      }
    };

    this._onPointerLeave = () => {
      this._isPointerDragging = false;
      this._pointerDown = null;
      if (this.hoveredLayer) {
        this.hoveredLayer = null;
        this.onLayerHover(null);
        this.dirty = true;
      }
      dom.style.cursor = "grab";
    };

    dom.addEventListener("contextmenu", this._onContextMenu);
    dom.addEventListener("pointerdown", this._onPointerDown);
    dom.addEventListener("pointermove", this._onPointerMove, { passive: true });
    dom.addEventListener("pointerup", this._onPointerUp);
    dom.addEventListener("pointerleave", this._onPointerLeave);
    dom.addEventListener("pointercancel", this._onPointerLeave);
  }

  onStageHidden() {
    clearTimeout(this.holdTimer);
    this.lastAutoFrame = null;
  }

  _advanceMotion(now) {
    // 1.2 s closed, 3.4 s opening, 1.5 s open, 3.4 s closing.
    const delta = Math.max(0, now - (this.lastAutoFrame ?? now));
    this.lastAutoFrame = now;
    this.phaseMs = (this.phaseMs + delta) % 9500;
    const t = this.phaseMs;
    const fraction = t < 1200 ? 0 : t < 4600 ? (t - 1200) / 3400 :
                     t < 6100 ? 1 : (9500 - t) / 3400;
    const value = (1 - Math.cos(Math.PI * fraction)) / 2;
    if (Math.round(value * 100) !== Math.round(this.currentExplode * 100)) this.onProgress(value);
    this.currentExplode = value;
    if (t < 1200) return 1200 - t;
    if (t >= 4600 && t < 6100) return 6100 - t;
    return 0;
  }

  _pauseMotion() {
    clearTimeout(this.holdTimer);
    this.manualOverride = true;
    this.lastAutoFrame = null;
    this._scheduleResume();
  }

  _scheduleResume() {
    clearTimeout(this.resumeTimer);
    if (this.motion.matches || !this.manualOverride || this.hoverZones.size || this.pressedPointers.size || this.focusedLayer) return;
    this.resumeTimer = setTimeout(() => this._resumeMotion(), 4500);
  }

  _resumeMotion() {
    clearTimeout(this.resumeTimer);
    this.manualOverride = false;
    this.lastAutoFrame = null;
    this.userOrbited = false;
    this.zoomGoal = this.cameraGoalPos = this.cameraGoalTarget = null;
    this.dirty = true;
  }

  _bindMotionInputs() {
    const section = this.host.closest("#box-build");
    const options = {signal: this.inputs.signal, capture: true};
    const zones = section.querySelectorAll(".webgl-stage-host, .scene-controls, .box-zoom-controls, .box-layer-rail");
    for (const zone of zones) {
      // Listen on the zone itself so moving between buttons never starts the idle timer.
      const direct = {signal: this.inputs.signal};
      zone.addEventListener("pointerenter", e => {
        if (e.pointerType === "touch") return;
        this.hoverZones.add(zone);
        this._pauseMotion();
      }, direct);
      zone.addEventListener("pointerleave", () => {
        this.hoverZones.delete(zone);
        this._scheduleResume();
      }, direct);
      zone.addEventListener("pointerdown", e => {
        this.pressedPointers.add(e.pointerId);
        this._pauseMotion();
      }, options);
      zone.addEventListener("wheel", () => this._pauseMotion(), {...options, passive:true});
      zone.addEventListener("keydown", () => this._pauseMotion(), options);
      if (matchMedia("(hover: hover)").matches && zone.matches(":hover")) {
        this.hoverZones.add(zone);
        this._pauseMotion();
      }
    }
    // Reset and the slider share a zone. Moving directly from Reset to the
    // slider must reclaim control even without crossing the zone boundary.
    section.querySelector(".scrub").addEventListener("pointerenter", () => this._pauseMotion(), options);
    const release = e => {
      if (this.pressedPointers.delete(e.pointerId)) this._scheduleResume();
    };
    window.addEventListener("pointerup", release, options);
    window.addEventListener("pointercancel", release, options);
    this.motion.addEventListener("change", () => {
      this.lastAutoFrame = null;
      this._scheduleResume();
      this.dirty = true;
    }, options);
  }

  scrub(value) {
    this._pauseMotion();
    this.userOrbited = true;
    this.cameraGoalPos = this.cameraGoalTarget = this.zoomGoal = null;
    this.currentExplode = THREE.MathUtils.clamp(value, 0, 1);
    // Invert the easing curve, keeping the previous direction of travel.
    const offset = Math.acos(1 - 2 * this.currentExplode) * 3400 / Math.PI;
    this.phaseMs = value <= 0 ? 0 : value >= 1 ? 4600 :
                   this.phaseMs >= 6100 ? 9500 - offset : 1200 + offset;
    this.onProgress(this.currentExplode);
    this.dirty = true;
  }

  zoomBy(factor) {
    if (!this.controls || !this.span) return;
    this._pauseMotion();
    const cur = this.zoomGoal ?? this.controls.getDistance();
    const lo = this.controls.minDistance;
    const hi = this.controls.maxDistance;
    this.zoomGoal = THREE.MathUtils.clamp(cur * factor, lo, hi);
    this.cameraGoalPos = null;
    this.cameraGoalTarget = null;
    this.userOrbited = true;
    this.dirty = true;
  }

  _focus(id) {
    this.dirty = true;
    this.focusedLayer = id;
    for (const layer of this.layerEntries) {
      for (const [mesh, original] of layer.surfaces) {
        mesh.material = id && id !== layer.id ? this.ghost : original;
      }
    }
    this.onLayerHighlight(id);
  }

  focusLayer(id) {
    const nextId = this.focusedLayer === id ? null : id;
    this.zoomGoal = null;
    this._focus(nextId);
    this._pauseMotion();

    // Smoothly frame the clicked layer (or full stack) while respecting user's orbit direction
    if (this.controls && this.layerEntries.length) {
      const targetExplode = this.currentExplode;
      const targetH = this.explodeSpread * targetExplode;
      const layer = nextId ? this.layerEntries.find((l) => l.id === nextId) : null;
      const goalTarget = layer
        ? new THREE.Vector3(layer.center.x, layer.center.y + layer.factor * targetH, layer.center.z)
        : new THREE.Vector3(0, this.height * 0.52 + 0.78 * targetH, 0);

      let dir;
      if (this.userOrbited) {
        dir = this.camera.position.clone().sub(this.controls.target);
        if (dir.lengthSq() < 1e-6) dir.set(0.64, layer ? 0.72 : 0.68, 1);
        dir.normalize();
      } else {
        dir = new THREE.Vector3(0.64, layer ? 0.76 : 0.72 - 0.24 * targetExplode, 1).normalize();
      }

      const boxes = (layer ? [layer] : this.layerEntries).map((l) => ({ ...l, rise: l.factor * targetH }));
      const fitDist = fitCamera(this.camera, dir, goalTarget, boxes);
      const stackMul = THREE.MathUtils.lerp(1.04, 1.12, targetExplode);
      const desiredDist = THREE.MathUtils.clamp(
        layer ? Math.max(fitDist * 0.96, this.span * 0.76) : Math.max(fitDist * stackMul, this.span * 1.18),
        this.controls.minDistance,
        this.controls.maxDistance
      );

      this.userOrbited = true;
      this.cameraGoalTarget = goalTarget;
      this.cameraGoalPos = dir.multiplyScalar(desiredDist).add(goalTarget);
      this.dirty = true;
    }
  }

  resetView() {
    if (this.hoveredLayer) {
      this.hoveredLayer = null;
      this.onLayerHover(null);
    }
    this._focus(null);
    this._resumeMotion();
  }

  _clampPanTarget(h) {
    if (!this.controls || !this.span || !this.layerEntries.length) return;

    // Compute exact assembly world-space AABB for current separation h
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (const l of this.layerEntries) {
      const cy = l.center.y + l.factor * h;
      const hx = l.size.x * 0.5;
      const hy = l.size.y * 0.5;
      const hz = l.size.z * 0.5;
      if (l.center.x - hx < minX) minX = l.center.x - hx;
      if (l.center.x + hx > maxX) maxX = l.center.x + hx;
      if (cy - hy < minY) minY = cy - hy;
      if (cy + hy > maxY) maxY = cy + hy;
      if (l.center.z - hz < minZ) minZ = l.center.z - hz;
      if (l.center.z + hz > maxZ) maxZ = l.center.z + hz;
    }

    this._panCenter.set((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5);
    const ex = (maxX - minX) * 0.5;
    const ey = (maxY - minY) * 0.5;
    const ez = (maxZ - minZ) * 0.5;

    // Orthonormal camera basis (right, up, view-back)
    this._camForward.copy(this.camera.position).sub(this.controls.target);
    const dist = this._camForward.length();
    if (dist < 1e-6) return;
    this._camForward.multiplyScalar(1 / dist);
    this._camRight.crossVectors(this.camera.up, this._camForward);
    if (this._camRight.lengthSq() < 1e-8) {
      this._camRight.set(1, 0, 0);
    } else {
      this._camRight.normalize();
    }
    this._camUp.crossVectors(this._camForward, this._camRight).normalize();

    // Support extents of the model AABB along camera right/up/depth axes
    const modelHalfR = Math.abs(this._camRight.x) * ex + Math.abs(this._camRight.y) * ey + Math.abs(this._camRight.z) * ez;
    const modelHalfU = Math.abs(this._camUp.x) * ex + Math.abs(this._camUp.y) * ey + Math.abs(this._camUp.z) * ez;
    const modelHalfW = Math.abs(this._camForward.x) * ex + Math.abs(this._camForward.y) * ey + Math.abs(this._camForward.z) * ez;

    // Zoom & FOV-aware visible viewport half-extents at target depth
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const viewHalfU = dist * tanHalfFov;
    const viewHalfR = viewHalfU * Math.max(0.4, this.camera.aspect || 1);

    // Guarantee a meaningful section of the model remains inside NDC [-1, 1] at all zoom levels
    const maxPanR = modelHalfR * 1.05 + viewHalfR * 0.35;
    const maxPanU = modelHalfU * 1.05 + viewHalfU * 0.35;
    const maxPanW = modelHalfW * 1.15 + this.span * 0.45;

    this._panDelta.copy(this.controls.target).sub(this._panCenter);
    const offR = this._panDelta.dot(this._camRight);
    const offU = this._panDelta.dot(this._camUp);
    const offW = this._panDelta.dot(this._camForward);

    const clampedR = THREE.MathUtils.clamp(offR, -maxPanR, maxPanR);
    const clampedU = THREE.MathUtils.clamp(offU, -maxPanU, maxPanU);
    const clampedW = THREE.MathUtils.clamp(offW, -maxPanW, maxPanW);

    const dR = clampedR - offR;
    const dU = clampedU - offU;
    const dW = clampedW - offW;
    if (Math.abs(dR) > 1e-7 || Math.abs(dU) > 1e-7 || Math.abs(dW) > 1e-7) {
      this._panShift
        .set(0, 0, 0)
        .addScaledVector(this._camRight, dR)
        .addScaledVector(this._camUp, dU)
        .addScaledVector(this._camForward, dW);
      this.controls.target.add(this._panShift);
      this.camera.position.add(this._panShift);
      this.camera.updateMatrixWorld();
    }
  }

  _applyLayerSeparation(sec, dt = 0.016) {
    if (!this.guides) return false;

    const e = this.currentExplode;
    const h = this.explodeSpread * e;
    const focus = this.layerEntries.find((l) => l.id === this.focusedLayer);
    let hoverAnimating = false;
    const hoverAlpha = 1 - Math.exp(-12 * dt);

    for (const layer of this.layerEntries) {
      const targetHover = this.hoveredLayer === layer.id && (!this.focusedLayer || this.focusedLayer === layer.id)
        ? this.span * 0.012
        : 0;
      layer.hoverLift += (targetHover - layer.hoverLift) * hoverAlpha;
      if (Math.abs(targetHover - layer.hoverLift) > 1e-5) {
        hoverAnimating = true;
      } else {
        layer.hoverLift = targetHover;
      }

      const world = layer.base.clone();
      world.y += layer.factor * h + layer.hoverLift;
      layer.node.position.copy(layer.node.parent.worldToLocal(world));
    }

    this.guides.visible = e > 0.02;
    this.guides.position.y = this.height * 0.28;
    this.guides.scale.y = this.height * 0.62 + this.layerEntries[0].factor * h;

    let tracking = false;
    const f = 1 - Math.exp(-8.5 * dt);

    if (this.zoomGoal !== null) {
      this.cameraGoalPos = null;
      this.cameraGoalTarget = null;
    }

    if (this.cameraGoalPos && this.cameraGoalTarget) {
      // Smooth one-shot focus glide (cancelled immediately if user drags/pans/scrolls)
      this.camera.position.lerp(this.cameraGoalPos, f);
      this.controls.target.lerp(this.cameraGoalTarget, f);
      const posDone = this.camera.position.distanceTo(this.cameraGoalPos) <= 2e-4;
      const tgtDone = this.controls.target.distanceTo(this.cameraGoalTarget) <= 2e-4;
      if (posDone && tgtDone) {
        this.camera.position.copy(this.cameraGoalPos);
        this.controls.target.copy(this.cameraGoalTarget);
        this.cameraGoalPos = null;
        this.cameraGoalTarget = null;
      } else {
        tracking = true;
      }
    } else if (!this.userOrbited) {
      // Authoritative initial/auto-framing calibrated to 65-72% canvas height fill without locking maxDistance
      const target = this._lerpTarget.set(0, this.height * 0.52 + 0.78 * h, 0);
      const span = this.span;
      if (focus) {
        target.copy(focus.center);
        target.y += focus.factor * h;
      }
      const dir = this._lerpCam.set(0.64, focus ? 0.76 : 0.72 - 0.24 * e, 1).normalize();
      const boxes = (focus ? [focus] : this.layerEntries).map((l) => ({ ...l, rise: l.factor * h }));
      const fitDist = fitCamera(this.camera, dir, target, boxes);
      const baseMul = THREE.MathUtils.lerp(1.04, 1.12, e);
      const fitMul = this.camera.aspect < 1.15 ? baseMul * 1.06 : baseMul;
      const d = THREE.MathUtils.clamp(
        focus ? Math.max(fitDist * 0.96, span * 0.76) : Math.max(fitDist * fitMul, span * 1.18),
        this.controls.minDistance,
        this.controls.maxDistance
      );
      const dest = dir.multiplyScalar(d).add(target);
      this.camera.position.lerp(dest, f);
      this.controls.target.lerp(target, f);
      tracking =
        this.camera.position.distanceTo(dest) > 1e-4 ||
        this.controls.target.distanceTo(target) > 1e-4;
      if (!tracking) {
        this.camera.position.copy(dest);
        this.controls.target.copy(target);
      }
    } else {
      // User is manually inspecting: softly keep pan target within sphere bounds
      this._clampPanTarget(h);
    }

    this.edgeRim.intensity = 2.35 + 0.65 * e;
    return tracking || hoverAnimating;
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.holdTimer);
    clearTimeout(this.resumeTimer);
    this.inputs.abort();
    cancelAnimationFrame(this.rafId);
    if (this.io) this.io.disconnect();
    document.removeEventListener("visibilitychange", this.syncVisibility);
    window.removeEventListener("resize", this._onResize);
    if (this.renderer?.domElement) {
      const dom = this.renderer.domElement;
      if (this._onContextMenu) dom.removeEventListener("contextmenu", this._onContextMenu);
      if (this._onPointerDown) dom.removeEventListener("pointerdown", this._onPointerDown);
      if (this._onPointerMove) dom.removeEventListener("pointermove", this._onPointerMove);
      if (this._onPointerUp) dom.removeEventListener("pointerup", this._onPointerUp);
      if (this._onPointerLeave) {
        dom.removeEventListener("pointerleave", this._onPointerLeave);
        dom.removeEventListener("pointercancel", this._onPointerLeave);
      }
    }
    if (this.renderer) this.renderer.dispose();
  }
}
