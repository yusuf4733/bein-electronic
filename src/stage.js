import * as THREE from "three";

// One wake-up path for pointer input, cursor-centered zoom, Orbit/Pan switching,
// double-click focus, keyboard pan, intersection, resize and camera damping.
export function installStage(scene, animate) {
  const {controls, camera, host, renderer} = scene;
  const dom = renderer.domElement;
  let previous = 0;
  let pointerInside = false;
  const keysDown = new Set();
  const plane = new THREE.Plane();
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const hitPt = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const moveVec = new THREE.Vector3();

  scene.frames = 0;
  scene.ticks = 0;
  scene.navMode = "orbit";
  scene._spacePan = false;
  scene.targetGoal = null;

  const wake = () => {
    if (scene.visible && !document.hidden && !scene.disposed && !scene.rafId)
      scene.rafId = requestAnimationFrame(tick);
  };
  Object.defineProperty(scene, "dirty", {
    set(value) { if (value) wake(); }, configurable: true
  });

  const applyMouseButtons = () => {
    const panPrimary = scene.navMode === "pan" || scene._spacePan;
    controls.mouseButtons = panPrimary
      ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.ROTATE }
      : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    controls.touches = { ONE: panPrimary ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    dom.style.cursor = panPrimary ? "move" : "grab";
  };

  scene.setNavigationMode = (mode) => {
    scene.navMode = mode === "pan" ? "pan" : "orbit";
    applyMouseButtons();
    scene.onNavModeChange?.(scene.navMode);
    wake();
  };
  applyMouseButtons();

  const resolveCursorPoint = (clientX, clientY) => {
    if (typeof scene.pickWorldPoint === "function") {
      const p = scene.pickWorldPoint(clientX, clientY);
      if (p) return p;
    }
    const r = dom.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    camera.getWorldDirection(camDir);
    plane.setFromNormalAndCoplanarPoint(camDir, controls.target);
    return raycaster.ray.intersectPlane(plane, hitPt) ? hitPt.clone() : null;
  };

  const clampTarget = () => {
    if (typeof scene._clampPanTarget === "function") {
      const h = (scene.explodeSpread || 0) * (scene.currentExplode || 0);
      scene._clampPanTarget(h);
    }
  };

  const tick = (now) => {
    scene.rafId = 0;
    if (!scene.visible || document.hidden || scene.disposed) return;
    const dt = previous ? Math.max(.001, Math.min(.28, (now - previous) * .001)) : 1 / 60;
    previous = now;
    scene.ticks++;

    let kbActive = false;
    if (keysDown.size && pointerInside) {
      const dx = (keysDown.has("ArrowRight") || keysDown.has("KeyD") ? 1 : 0) -
                 (keysDown.has("ArrowLeft") || keysDown.has("KeyA") ? 1 : 0);
      const dy = (keysDown.has("ArrowUp") || keysDown.has("KeyW") ? 1 : 0) -
                 (keysDown.has("ArrowDown") || keysDown.has("KeyS") ? 1 : 0);
      if (dx || dy) {
        const dist = controls.getDistance();
        const speed = Math.max(0.06, dist * 0.95) * dt;
        camera.getWorldDirection(camDir).normalize();
        camRight.crossVectors(camDir, camera.up).normalize();
        camUp.crossVectors(camRight, camDir).normalize();
        moveVec.set(0, 0, 0).addScaledVector(camRight, dx * speed).addScaledVector(camUp, dy * speed);
        controls.target.add(moveVec);
        camera.position.add(moveVec);
        scene.moving = false;
        scene.targetGoal = null;
        scene.cameraGoalPos = null;
        scene.cameraGoalTarget = null;
        scene.userOrbited = true;
        scene._pauseMotion?.();
        clampTarget();
        kbActive = true;
      }
    }

    const active = animate(now, dt);

    const kLerp = 1 - Math.exp(-12 * dt);
    if (scene.targetGoal) {
      const prevT = controls.target.clone();
      controls.target.lerp(scene.targetGoal, kLerp);
      const shift = controls.target.clone().sub(prevT);
      camera.position.add(shift);
      if (controls.target.distanceTo(scene.targetGoal) < 0.00008) {
        const rem = scene.targetGoal.clone().sub(controls.target);
        controls.target.copy(scene.targetGoal);
        camera.position.add(rem);
        scene.targetGoal = null;
      } else {
        wake();
      }
      clampTarget();
    }

    if (scene.zoomGoal != null) {
      const offset = camera.position.sub(controls.target);
      const delta = scene.zoomGoal - offset.length();
      if (Math.abs(delta) < .00002) {
        offset.setLength(scene.zoomGoal);
        scene.zoomGoal = null;
      } else {
        offset.setLength(offset.length() + delta * kLerp);
        wake();
      }
      offset.add(controls.target);
    }

    const damping = controls.update();
    clampTarget();
    renderer.render(scene.scene, camera);
    scene.frames++;
    if (active || damping || kbActive || scene.zoomGoal != null || scene.targetGoal) wake();
    if (!scene.rafId) previous = 0;
  };

  scene.syncVisibility = () => {
    const r = host.getBoundingClientRect();
    scene.visible = r.bottom > 0 && r.top < innerHeight && !document.hidden;
    if (scene.visible) wake();
    else {
      previous = 0;
      keysDown.clear();
      scene.onStageHidden?.();
      cancelAnimationFrame(scene.rafId);
      scene.rafId = 0;
    }
  };
  scene.io = new IntersectionObserver(scene.syncVisibility);
  scene.io.observe(host);
  document.addEventListener("visibilitychange", scene.syncVisibility);
  controls.addEventListener("change", wake);
  controls.addEventListener("start", () => {
    scene.targetGoal = null;
    scene.zoomGoal = null;
    wake();
  });

  // Prevent browser context menu so right-drag pan is frictionless everywhere.
  dom.addEventListener("contextmenu", e => e.preventDefault());
  dom.addEventListener("pointerenter", () => { pointerInside = true; });
  dom.addEventListener("pointerleave", () => {
    pointerInside = false;
    keysDown.clear();
  });

  // Smooth cursor-centered 3D zoom across the stage; ONLY a modest rightmost 12% strip scrolls the page up/down cleanly.
  dom.addEventListener("wheel", e => {
    if (e.ctrlKey || !e.deltaY || !scene.visible) return;
    const r = dom.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const relX = (e.clientX - r.left) / r.width;
    // Rightmost 12% strip (~170px on desktop) passes wheel straight to page scroll; everywhere else controls 3D zoom in & out!
    if (relX > 0.88) return;

    const d = scene.zoomGoal ?? controls.getDistance();
    const {minDistance: lo, maxDistance: hi} = controls;
    e.preventDefault();
    e.stopPropagation();

    const dy = e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? host.clientHeight : 1);
    const factor = Math.exp(Math.max(-0.34, Math.min(0.34, dy * 0.00145)));
    const nextD = Math.min(hi, Math.max(lo, d * factor));

    // When zooming IN, pull the focus target smoothly toward the 3D point under the mouse cursor!
    if (nextD < d - 1e-6) {
      const anchor = resolveCursorPoint(e.clientX, e.clientY);
      if (anchor) {
        const pull = Math.min(0.45, Math.max(0.08, (1 - nextD / d) * 1.15));
        const baseT = scene.targetGoal ? scene.targetGoal.clone() : controls.target.clone();
        scene.targetGoal = baseT.lerp(anchor, pull);
      }
    }

    scene.zoomGoal = nextD;
    scene.moving = false;
    scene.cameraGoalPos = null;
    scene.cameraGoalTarget = null;
    scene.userOrbited = true;
    scene._pauseMotion?.();
    wake();
  }, {passive: false});

  // Double-click anywhere on the 3D model to smoothly center & zoom onto that exact point without lifting parts.
  dom.addEventListener("dblclick", e => {
    if (!scene.visible) return;
    const pt = resolveCursorPoint(e.clientX, e.clientY);
    if (!pt) return;
    if (scene.liftState?.entry && performance.now() - (scene.liftState.startMs || 0) < 420) {
      scene._returnPart?.();
    }
    scene.moving = false;
    scene.cameraGoalPos = null;
    scene.cameraGoalTarget = null;
    scene.userOrbited = true;
    scene._pauseMotion?.();
    scene.targetGoal = pt;
    const curD = scene.zoomGoal ?? controls.getDistance();
    scene.zoomGoal = Math.max(controls.minDistance * 1.15, Math.min(curD * 0.72, (scene.span || 0.16) * 0.52));
    wake();
  });

  // Keyboard navigation while hovered (Space = hold-to-pan, WASD/Arrows = pan, +/- = zoom, R = reset).
  const isFormEl = (el) => el && (/^(INPUT|TEXTAREA|SELECT)$/i.test(el.tagName) || el.isContentEditable);
  window.addEventListener("keydown", e => {
    if (!scene.visible || !pointerInside || isFormEl(document.activeElement)) return;
    if (e.code === "Space") {
      if (!scene._spacePan) {
        scene._spacePan = true;
        applyMouseButtons();
      }
      e.preventDefault();
      return;
    }
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code)) {
      keysDown.add(e.code);
      e.preventDefault();
      wake();
    } else if (e.key === "+" || e.key === "=") {
      scene.zoomBy?.(1 / 1.35);
      e.preventDefault();
    } else if (e.key === "-" || e.key === "_") {
      scene.zoomBy?.(1.35);
      e.preventDefault();
    } else if ((e.key === "r" || e.key === "R") && !e.ctrlKey && !e.metaKey) {
      scene.resetView?.();
      e.preventDefault();
    }
  });
  window.addEventListener("keyup", e => {
    keysDown.delete(e.code);
    if (e.code === "Space" && scene._spacePan) {
      scene._spacePan = false;
      applyMouseButtons();
    }
  });

  scene.syncVisibility();
}
